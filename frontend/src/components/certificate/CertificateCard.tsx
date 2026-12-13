import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Award, Download, CheckCircle2, ArrowRight, RotateCcw, PartyPopper, X, ShieldCheck, Clock, BookOpen } from 'lucide-react';
import { useCourse } from '../../context/CourseContext';
import { useFinalExams } from '../../context/FinalExamContext';
import { useRegistrationFlow } from '../../context/RegistrationFlowContext';
import { useAuth } from '../../context/AuthContext';
import type { Course } from '../../types/course';

interface CertificateCardProps {
  course?: Course;
  className?: string;
  showDetails?: boolean;
}

function buildVerificationCode(seedInput: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seedInput.length; i++) {
    hash ^= seedInput.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const suffix = Math.abs(hash).toString(36).toUpperCase().slice(0, 6).padStart(6, '0');
  return `VA-CERT-${suffix}`;
}

export const CertificateCard: React.FC<CertificateCardProps> = ({
  course,
  className = '',
  showDetails = true,
}) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { activeCourse, myCourses, hasEnrolledCourses, completedTopicIds } = useCourse();
  const { getPublishedExamByCourseId, getStudentExamHistory, studentExamResult } = useFinalExams();
  const { registrationData } = useRegistrationFlow();

  const [showSuccessCard, setShowSuccessCard] = useState<boolean>(false);

  const targetCourse =
    course || myCourses.find((c) => c.id === activeCourse?.id) || myCourses[0] || activeCourse;

  const isEnrolledInTargetCourse = Boolean(
    hasEnrolledCourses && targetCourse && myCourses.some((mc) => mc.id === targetCourse.id)
  );

  const handleDownloadPdf = () => {
    try {
      const storageKey = `vat_certificate_download_congrats_${targetCourse?.id || 'default'}`;
      const alreadyShown = sessionStorage.getItem(storageKey) === 'true';

      if (!alreadyShown) {
        const onAfterPrint = () => {
          setShowSuccessCard(true);
          sessionStorage.setItem(storageKey, 'true');
          window.removeEventListener('afterprint', onAfterPrint);
        };
        window.addEventListener('afterprint', onAfterPrint);

        // Fallback in case afterprint does not fire in specific browser environments
        setTimeout(() => {
          if (!sessionStorage.getItem(storageKey)) {
            setShowSuccessCard(true);
            sessionStorage.setItem(storageKey, 'true');
          }
        }, 1200);
      }

      window.print();
    } catch (err) {
      console.error('Failed to trigger certificate download/print:', err);
    }
  };

  const modules = targetCourse?.modules || [];
  const allTopics = modules.flatMap((m) => m.topics || []);
  const completedTopicsCount = allTopics.filter((t) => Boolean(completedTopicIds[t.id])).length;
  const courseProgressPercent =
    isEnrolledInTargetCourse && allTopics.length > 0
      ? Math.round((completedTopicsCount / allTopics.length) * 100)
      : 0;
  const courseCompleted =
    isEnrolledInTargetCourse && allTopics.length > 0 && completedTopicsCount === allTopics.length;

  // Resolve exam results per course cleanly
  const publishedExam = targetCourse?.id ? getPublishedExamByCourseId(targetCourse.id) : undefined;
  const examHistory = publishedExam ? getStudentExamHistory(publishedExam.id) : null;
  const hasHistoryForCourse = Boolean(examHistory && examHistory.attemptsUsed > 0);
  const useSingleCourseFallback = !hasHistoryForCourse && myCourses.length <= 1;

  const finalExamSubmitted = hasHistoryForCourse
    ? true
    : useSingleCourseFallback && Boolean(studentExamResult?.submitted);
  const finalExamScore = hasHistoryForCourse
    ? examHistory?.bestPercentage ?? 0
    : useSingleCourseFallback
    ? studentExamResult?.scorePercentage ?? 0
    : 0;
  const finalExamPassed = hasHistoryForCourse
    ? Boolean(examHistory?.passed)
    : useSingleCourseFallback && Boolean(studentExamResult?.passed);

  // Core Certificate Unlock Formula:
  // certificateUnlocked = enrolled && courseCompleted && finalExamSubmitted && finalExamPassed
  const certificateUnlocked =
    isEnrolledInTargetCourse && courseCompleted && finalExamSubmitted && finalExamPassed;

  const recipientName = user?.fullName || registrationData.fullName || 'Fellow Scholar';
  const recipientAffiliation = user?.organization || user?.title || '';
  const courseTitle = targetCourse?.title || targetCourse?.name || 'Online Training Course';
  const courseDuration = targetCourse?.duration || '40Hrs';
  const cmeCreditsTotal = modules.reduce((acc, m) => acc + (m.cmeCredits || 0), 0);

  const issueDateText = useMemo(() => {
    const rawDate =
      (hasHistoryForCourse && examHistory?.attempts?.[examHistory.attempts.length - 1]?.timestamp) ||
      (useSingleCourseFallback ? studentExamResult?.submittedAt : undefined);
    const dt = rawDate ? new Date(rawDate) : new Date();
    return Number.isNaN(dt.getTime())
      ? new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
      : dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }, [hasHistoryForCourse, examHistory, useSingleCourseFallback, studentExamResult?.submittedAt]);

  const verificationCode = useMemo(
    () => buildVerificationCode(`${user?.id || recipientName}:${targetCourse?.id || courseTitle}`),
    [user?.id, recipientName, targetCourse?.id, courseTitle]
  );

  // Determine Exact Certificate State
  let stateBadgeText = '';
  let stateInstructionText = '';
  let stateBadgeStyle = '';
  let actionButton: React.ReactNode = null;

  if (!isEnrolledInTargetCourse) {
    stateBadgeText = 'Certificate Locked';
    stateInstructionText = 'Enroll and complete all course requirements to unlock your certificate';
    stateBadgeStyle = 'bg-slate-800 text-slate-200 border border-slate-700';
  } else if (courseProgressPercent === 0) {
    // STATE 1 — COURSE NOT STARTED
    stateBadgeText = 'Certificate Locked';
    stateInstructionText = 'Complete the course to unlock your certificate';
    stateBadgeStyle = 'bg-slate-800 text-slate-200 border border-slate-700';
  } else if (courseProgressPercent < 100) {
    // STATE 2 — COURSE IN PROGRESS
    stateBadgeText = `Course Progress: ${courseProgressPercent}%`;
    stateInstructionText = 'Complete all course modules to unlock your certificate';
    stateBadgeStyle = 'bg-amber-500/20 text-amber-300 border border-amber-500/40';
  } else if (courseProgressPercent === 100 && !finalExamSubmitted) {
    // STATE 3 — COURSE 100% COMPLETED, FINAL EXAM NOT SUBMITTED
    stateBadgeText = 'Course Completed';
    stateInstructionText = 'Complete the Final Exam to unlock your certificate';
    stateBadgeStyle = 'bg-sky-500/20 text-sky-300 border border-sky-500/40';
    actionButton = (
      <button
        onClick={() => navigate('/final-exam')}
        className="mt-3 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs rounded-xl shadow-md transition-all cursor-pointer inline-flex items-center space-x-1.5"
      >
        <span>Go to Final Exam</span>
        <ArrowRight className="w-4 h-4" />
      </button>
    );
  } else if (courseProgressPercent === 100 && finalExamSubmitted && !finalExamPassed) {
    // STATE 4 — FINAL EXAM SUBMITTED, SCORE < 70%
    stateBadgeText = `Final Exam Result: ${finalExamScore}%`;
    stateInstructionText = 'A minimum score of 70% is required to receive the certificate';
    stateBadgeStyle = 'bg-rose-500/20 text-rose-300 border border-rose-500/40';
    actionButton = (
      <button
        onClick={() => navigate('/final-exam')}
        className="mt-3 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs rounded-xl shadow-md transition-all cursor-pointer inline-flex items-center space-x-1.5"
      >
        <RotateCcw className="w-3.5 h-3.5" />
        <span>Retake Final Exam</span>
      </button>
    );
  } else if (certificateUnlocked) {
    // STATE 5 & 6 — FINAL EXAM SUBMITTED & PASSED (>= 70%)
    stateBadgeText = 'Certificate Unlocked';
    stateInstructionText = `Final Exam Score: ${finalExamScore}%`;
    stateBadgeStyle = 'bg-emerald-100 text-emerald-800 border border-emerald-300';
  }

  return (
    <div className={`relative overflow-hidden bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-10 shadow-lg print:shadow-none print:border-2 print:border-amber-400 print:p-10 ${className}`}>
      {/* Background Certificate Preview Container (Blurred underneath when locked) */}
      <div className={`space-y-6 text-center transition-all duration-300 ${!certificateUnlocked ? 'filter blur-md select-none opacity-40 pointer-events-none' : ''}`}>
        <div className="w-20 h-20 bg-amber-100 border border-amber-300 text-amber-800 rounded-3xl flex items-center justify-center mx-auto shadow-sm">
          <Award className="w-10 h-10 text-amber-600" />
        </div>

        <div className="space-y-2">
          <span className="inline-block px-3.5 py-1 bg-amber-50 text-amber-900 border border-amber-300 font-extrabold text-[11px] rounded-full uppercase tracking-wider">
            Official Certificate of Academic Accreditation
          </span>
          <h2 className="text-2xl sm:text-3xl font-black text-[#0A192F]">
            {courseTitle}
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 max-w-lg mx-auto leading-relaxed">
            This certifies that <strong className="text-slate-950 font-bold">{recipientName}</strong>
            {recipientAffiliation ? ` (${recipientAffiliation})` : ''} has successfully completed all required training modules, coursework assessments, and the proctored final examination for:
          </p>
        </div>

        <div className="p-5 sm:p-6 bg-slate-50 border border-slate-200 rounded-2xl max-w-xl mx-auto text-center space-y-3">
          <p className="text-base sm:text-lg font-extrabold text-[#0A192F]">{courseTitle}</p>

          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-slate-600">
            <span className="inline-flex items-center space-x-1.5 font-semibold text-slate-700">
              <Clock className="w-3.5 h-3.5 text-amber-600" />
              <span>Duration: <strong className="text-[#0A192F]">{courseDuration}</strong></span>
            </span>
            <span className="text-slate-300">•</span>
            <span className="inline-flex items-center space-x-1.5 font-semibold text-slate-700">
              <BookOpen className="w-3.5 h-3.5 text-amber-600" />
              <span>
                <strong className="text-[#0A192F]">{modules.length}</strong> Modules
                {cmeCreditsTotal > 0 ? ` (${cmeCreditsTotal} CME Pts)` : ''}
              </span>
            </span>
            {finalExamScore > 0 && (
              <>
                <span className="text-slate-300">•</span>
                <span className="font-bold text-emerald-700">
                  Final Score: {finalExamScore}%
                </span>
              </>
            )}
          </div>

          <p className="text-xs text-amber-800 font-bold pt-1">
            Virtual Autopsy Global Solutions • Accredited Training Standard
          </p>
        </div>

        {showDetails && (
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-slate-500 pt-3 border-t border-slate-100">
            <div>
              <span className="font-bold text-slate-700">Issued to:</span> {recipientName}
            </div>
            <div>
              <span className="font-bold text-slate-700">Course Duration:</span> {courseDuration}
            </div>
            <div>
              <span className="font-bold text-slate-700">Issue Date:</span> {issueDateText}
            </div>
            <div>
              <span className="font-bold text-slate-700">Verification ID:</span> {verificationCode}
            </div>
          </div>
        )}
      </div>

      {/* OVERLAY LOCKED SCREEN FOR LOCKED STATES */}
      {!certificateUnlocked && (
        <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-[2px] flex flex-col items-center justify-center p-6 text-center z-10 rounded-3xl print:hidden">
          <div className="px-5 py-2.5 bg-slate-900/90 border border-amber-500/40 rounded-2xl flex items-center justify-center shadow-xl mb-3">
            <img
              src="/logo.png"
              alt="Virtual Autopsy Global Solutions"
              className="h-10 sm:h-12 w-auto object-contain"
            />
          </div>

          <span className={`inline-block px-3.5 py-1 font-extrabold text-xs rounded-full uppercase tracking-wider mb-2 shadow-sm ${stateBadgeStyle}`}>
            {stateBadgeText}
          </span>

          <p className="text-sm font-bold text-white max-w-sm drop-shadow-md leading-relaxed">
            {stateInstructionText}
          </p>

          {actionButton}
        </div>
      )}

      {/* PROMINENT DOWNLOAD CERTIFICATE PDF BUTTON (RENDERED ONLY WHEN UNLOCKED) */}
      {certificateUnlocked && (
        <div className="pt-6 mt-6 flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-slate-100 print:hidden">
          <div className="flex items-center space-x-2 text-xs text-emerald-800 font-extrabold bg-emerald-50 border border-emerald-300 px-3.5 py-2 rounded-xl">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
            <span>{stateBadgeText} — {stateInstructionText}</span>
          </div>

          <button
            onClick={handleDownloadPdf}
            className="w-full sm:w-auto inline-flex items-center justify-center space-x-2 px-6 py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs rounded-xl shadow-md transition-all cursor-pointer transform active:scale-95"
          >
            <Download className="w-4 h-4" />
            <span>Download Certificate PDF</span>
          </button>
        </div>
      )}

      {/* CERTIFICATE DOWNLOAD SUCCESS CONGRATULATIONS MODAL */}
      {showSuccessCard && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-sm animate-in fade-in duration-200 print:hidden"
          role="dialog"
          aria-modal="true"
        >
          <div className="relative w-full max-w-md bg-white rounded-3xl border border-slate-200/90 shadow-2xl p-6 sm:p-8 space-y-5 animate-in zoom-in-95 duration-200">
            {/* Top Close Dismiss Button */}
            <button
              type="button"
              onClick={() => setShowSuccessCard(false)}
              className="absolute top-4 right-4 sm:top-5 sm:right-5 text-slate-400 hover:text-slate-700 p-1.5 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
              aria-label="Close message"
            >
              <X className="w-5 h-5" />
            </button>

            {/* Header Icon & Congratulations */}
            <div className="text-center space-y-3 pt-1">
              <div className="w-14 h-14 sm:w-16 sm:h-16 mx-auto rounded-3xl bg-amber-100 border border-amber-300 text-amber-800 flex items-center justify-center shadow-xs">
                <PartyPopper className="w-7 h-7 sm:w-8 sm:h-8 text-amber-600" />
              </div>

              <div className="space-y-1">
                <h3 className="text-xl sm:text-2xl font-black text-[#0A192F] flex items-center justify-center gap-1.5">
                  <span>Congratulations!</span>
                </h3>
              </div>

              <p className="text-xs sm:text-sm text-slate-700 font-medium leading-relaxed">
                You have successfully completed <strong>{courseTitle}</strong> ({courseDuration}). Congratulations on your achievement!
              </p>
            </div>

            {/* Permanent Account & Record Retention Notice (No 15-day deactivation) */}
            <div className="p-4 rounded-2xl bg-emerald-50/80 border border-emerald-200 space-y-1.5">
              <div className="flex items-center space-x-2 text-emerald-900 font-extrabold text-xs uppercase tracking-wider">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Portal Access &amp; Records Retained</span>
              </div>
              <p className="text-xs text-emerald-950 font-medium leading-relaxed">
                Your student account, completed course records, and official certificate remain permanently active and accessible in your Student Portal.
              </p>
            </div>

            {/* Dismiss Button */}
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowSuccessCard(false)}
                className="w-full inline-flex items-center justify-center space-x-2 px-6 py-3 bg-amber-500 hover:bg-amber-400 active:scale-98 text-slate-950 font-black text-xs sm:text-sm rounded-xl shadow-md transition-all cursor-pointer"
              >
                <span>Continue</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
