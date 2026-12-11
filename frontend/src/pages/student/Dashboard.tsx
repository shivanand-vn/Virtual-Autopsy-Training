import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BookOpen,
  CheckCircle2,
  Clock,
  Award,
  ArrowRight,
  PlayCircle,
  FileCheck,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Activity,
  GraduationCap,
  Sparkles,
  Lock,
  MessageSquare
} from 'lucide-react';
import { DashboardLayout } from '../../components/dashboard/DashboardLayout';
import { useCourse } from '../../context/CourseContext';
import { useFinalExams } from '../../context/FinalExamContext';
import { useAuth } from '../../context/AuthContext';
import { RecentDiscussionsWidget } from '../../components/discussions/RecentDiscussionsWidget';
import { CertificateCard } from '../../components/certificate/CertificateCard';
import { CourseIntroViewer } from '../../components/course/CourseIntroViewer';
import { getModuleDisplayMeta, getCourseStructureSummary, hasStandaloneIntro } from '../../lib/courseHierarchy';

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const {
    activeCourse,
    myCourses,
    availableCourses,
    courses,
    hasEnrolledCourses,
    isLoading: isCoursesLoading,
    activeCourseId,
    setActiveCourseId,
    completedTopicIds,
    isModuleUnlocked,
    isModuleAssessmentUnlocked,
    getModuleStatus,
    isCourseCompleted
  } = useCourse();
  const {
    getPublishedExamByCourseId,
    finalExams,
    getStudentExamHistory,
    studentExamResult
  } = useFinalExams();

  const [selectedIntroCourseId, setSelectedIntroCourseId] = useState<string | null>(null);
  const [expandedModuleId, setExpandedModuleId] = useState<string | null>(
    activeCourse?.modules[0]?.id || null
  );

  // Use /courses/available primarily, falling back to published non-enrolled catalog courses if still hydrating
  const dashboardCourses =
    availableCourses.length > 0
      ? availableCourses
      : courses.filter(
          (c) =>
            c.status === 'published' &&
            c.isPublishedOnLanding !== false &&
            !myCourses.some((mc) => mc.id === c.id)
        );

  const toggleModule = (id: string) => {
    setExpandedModuleId(expandedModuleId === id ? null : id);
  };

  // DYNAMIC COMPUTATION FROM SHARED COURSE & FINAL EXAM STATE
  const modules = activeCourse?.modules || [];
  const allTopics = modules.flatMap((m) => m.topics);
  const completedTopicsCount = allTopics.filter((t) => Boolean(completedTopicIds[t.id])).length;
  const courseProgressPercent =
    allTopics.length > 0 ? Math.round((completedTopicsCount / allTopics.length) * 100) : 0;
  const courseCompleted = isCourseCompleted();

  const completedModulesCount = modules.filter((m) => getModuleStatus(m.id) === 'completed').length;
  const totalModulesCount = modules.length;

  const cmeCreditsEarned = modules
    .filter((m) => getModuleStatus(m.id) === 'completed')
    .reduce((acc, m) => acc + (m.cmeCredits || 0), 0);
  const cmeCreditsTotal = modules.reduce((acc, m) => acc + (m.cmeCredits || 0), 0);

  // Active module is the first unlocked incomplete module or the last one
  const activeModule =
    modules.find((m) => isModuleUnlocked(m.id) && getModuleStatus(m.id) !== 'completed') || modules[0];

  const activeModTopics = activeModule?.topics || [];
  const activeModCompletedCount = activeModTopics.filter((t) => Boolean(completedTopicIds[t.id])).length;
  const activeModProgressPercent =
    activeModTopics.length > 0 ? Math.round((activeModCompletedCount / activeModTopics.length) * 100) : 0;
  const activeModAssessmentUnlocked = activeModule ? isModuleAssessmentUnlocked(activeModule.id) : false;

  const publishedExam = getPublishedExamByCourseId(activeCourse?.id) || finalExams.find(e => e.status === 'published');
  const examHistory = publishedExam ? getStudentExamHistory(publishedExam.id) : null;
  const finalExamUnlocked = hasEnrolledCourses && allTopics.length > 0 && courseProgressPercent === 100;
  const finalExamPassed = Boolean(examHistory?.passed || studentExamResult?.passed);
  const finalExamSubmitted = Boolean((examHistory && examHistory.attemptsUsed > 0) || studentExamResult?.submitted);
  const finalExamScore = examHistory?.bestPercentage || studentExamResult?.scorePercentage || 0;
  const certificateUnlocked = courseCompleted && finalExamPassed;


  return (
    <DashboardLayout headerSubtitle="DASHBOARD">
      <div className="space-y-6 pb-12">
        {!hasEnrolledCourses && (
          <div className="bg-[#0A192F] text-white rounded-3xl p-6 sm:p-8 relative overflow-hidden shadow-xl border border-slate-800">
            <div className="absolute -right-12 -bottom-12 w-64 h-64 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
            <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-2">
                <div className="inline-flex items-center space-x-2 bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 px-3 py-1 rounded-full text-xs font-semibold">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Free Student Portal Access</span>
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                  Welcome, {user?.fullName || 'Scholar'}
                </h1>
                <p className="text-slate-300 text-sm max-w-5xl leading-relaxed">
                  Explore each published course introduction below for free directly inside your dashboard. When you are ready for full video modules, case evaluations, final exams, and CPD certification, complete fee payment for your chosen program.
                </p>
              </div>
              {dashboardCourses[0] && (
                <button
                  type="button"
                  onClick={() => navigate(`/payment/${dashboardCourses[0].id}`)}
                  className="shrink-0 px-5 py-3 bg-[#F5A623] hover:bg-[#E0951C] text-slate-950 font-black text-xs rounded-xl shadow-md transition-all cursor-pointer flex items-center space-x-2"
                >
                  <span>Unlock Full Program</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* AVAILABLE COURSES LIST (LANDING-PAGE CARD DESIGN; CLICKING REVEALS FREE INTRO MODULE) */}
        {(dashboardCourses.length > 0 || (isCoursesLoading && !hasEnrolledCourses)) && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-widest text-amber-600 block">
                  Accredited Certifications
                </span>
                <h2 className="text-xl sm:text-2xl font-extrabold text-[#0A192F] tracking-tight">
                  Online Training Courses
                </h2>
              </div>
              {dashboardCourses.length > 0 && (
                <span className="text-xs font-mono font-semibold text-slate-600 bg-white border border-slate-200 px-3 py-1 rounded-full shadow-2xs">
                  {dashboardCourses.length} Available Program{dashboardCourses.length === 1 ? '' : 's'}
                </span>
              )}
            </div>

            {isCoursesLoading && dashboardCourses.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs font-semibold text-slate-500 animate-pulse">
                Loading available training programs...
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {dashboardCourses.map((ac) => {
                  const fee = ac.fee !== undefined ? Number(ac.fee) : 750.0;
                  const isSelected = selectedIntroCourseId === ac.id;
                  const hasIntro = Boolean(ac.introType && ac.introType !== 'none');

                  return (
                    <div
                      key={ac.id}
                      onClick={() => setSelectedIntroCourseId(isSelected ? null : ac.id)}
                      className={`bg-white rounded-2xl border transition-all duration-200 overflow-hidden shadow-2xs hover:shadow-md cursor-pointer ${
                        isSelected
                          ? 'border-amber-400 ring-2 ring-amber-400/25'
                          : 'border-slate-200/90 hover:border-amber-300'
                      }`}
                    >
                      <div className="p-5 sm:p-6 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-amber-900 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded">
                              {ac.duration || '16 Weeks'}
                            </span>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded">
                              CPD Accredited
                            </span>
                            {hasIntro && (
                              <span className="text-[10px] font-bold uppercase tracking-wider text-sky-800 bg-sky-50 border border-sky-200 px-2.5 py-0.5 rounded">
                                Free Intro Included
                              </span>
                            )}
                          </div>
                          <span className="text-lg font-black text-amber-600 font-mono">
                            £{fee.toFixed(2)} GBP
                          </span>
                        </div>

                        <div>
                          <h3 className="text-base sm:text-lg font-extrabold text-[#0A192F] leading-snug">
                            {ac.title || ac.name}
                          </h3>
                          <p className="text-xs sm:text-sm text-slate-500 leading-relaxed mt-1">
                            {ac.shortDescription || ac.description}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 pt-1">
                          <span className="flex items-center space-x-1.5 font-medium text-slate-700">
                            <BookOpen className="w-3.5 h-3.5 text-amber-600" />
                            <span>{ac.modules?.length || 0} Core Modules</span>
                          </span>
                          <span>•</span>
                          <span className="flex items-center space-x-1.5 font-medium text-slate-700">
                            <Award className="w-3.5 h-3.5 text-amber-600" />
                            <span>Official Certificate</span>
                          </span>
                          <span>•</span>
                          <span className="text-slate-500">
                            Self-Paced 24/7 Access
                          </span>
                        </div>
                      </div>

                      <div className="p-3.5 sm:px-6 bg-slate-50/80 border-t border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                        <p className="text-[11px] text-slate-500">
                          {isSelected
                            ? 'Showing free introductory module below.'
                            : 'Click anywhere on this course to open the free introductory module.'}
                        </p>
                        <div
                          className="flex flex-wrap items-center gap-2.5 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedIntroCourseId(isSelected ? null : ac.id)}
                            className="flex-1 sm:flex-initial py-2 px-4 bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold text-xs rounded-lg transition-colors cursor-pointer flex items-center justify-center space-x-1.5"
                          >
                            <PlayCircle className="w-3.5 h-3.5 text-amber-600" />
                            <span>{isSelected ? 'Hide Free Intro' : 'Watch Free Intro'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveCourseId(ac.id);
                              navigate('/my-course');
                            }}
                            className="flex-1 sm:flex-initial py-2 px-4 bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold text-xs rounded-lg transition-colors cursor-pointer flex items-center justify-center space-x-1.5"
                          >
                            <span>Course Preview</span>
                            <ArrowRight className="w-3.5 h-3.5 text-slate-500" />
                          </button>
                          <button
                            type="button"
                            onClick={() => navigate(`/payment/${ac.id}`)}
                            className="flex-1 sm:flex-initial py-2 px-5 bg-[#F5A623] hover:bg-[#E0951C] text-slate-950 font-extrabold text-xs rounded-lg shadow-2xs transition-all cursor-pointer flex items-center justify-center space-x-1.5"
                          >
                            <span>Enroll &amp; Pay • £{fee.toFixed(2)}</span>
                          </button>
                        </div>
                      </div>

                      {/* FREE INTRO MODULE (REVEALED WHEN COURSE IS CLICKED) */}
                      {isSelected && (
                        <div
                          className="p-4 sm:p-6 bg-slate-50 border-t border-amber-200 space-y-3 cursor-default"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center space-x-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-700">
                              <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Free Introductory Module</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveCourseId(ac.id);
                                navigate('/my-course');
                              }}
                              className="text-xs font-bold text-amber-700 hover:text-amber-800 underline cursor-pointer"
                            >
                              Open Full Course Preview →
                            </button>
                          </div>

                          {hasIntro ? (
                            <CourseIntroViewer
                              course={ac}
                              onEnrollClick={() => navigate(`/payment/${ac.id}`)}
                              enrollLabel={`Pay Fee & Unlock Remaining Modules • £${fee.toFixed(2)}`}
                            />
                          ) : (
                            <div className="p-4 bg-white rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <p className="text-xs text-slate-600">
                                Preview full module curriculum and syllabus details before enrolling.
                              </p>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveCourseId(ac.id);
                                  navigate('/my-course');
                                }}
                                className="px-4 py-2 bg-[#0A192F] text-white text-xs font-bold rounded-lg cursor-pointer shrink-0"
                              >
                                View Course Preview
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {hasEnrolledCourses ? (
          <>
        {/* Welcome Header & Hero Banner */}
        <div className="bg-[#0A192F] text-white rounded-3xl p-6 sm:p-8 relative overflow-hidden shadow-xl border border-slate-800">
          <div className="absolute -right-12 -bottom-12 w-64 h-64 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute right-32 top-0 w-32 h-32 bg-sky-500/10 rounded-full blur-2xl pointer-events-none" />

          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
            <div className="space-y-2">
              <div className="inline-flex items-center space-x-2 bg-amber-500/20 border border-amber-400/30 text-amber-300 px-3 py-1 rounded-full text-xs font-semibold">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span>Virtual Autopsy Global LMS</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                {activeCourse?.name || 'My Learning Dashboard'}
              </h1>
              <p className="text-slate-300 text-sm max-w-2xl leading-relaxed">
                {activeCourse?.shortDescription || 'Welcome to your Virtual Autopsy LMS training portal.'}
              </p>

              {/* Multi-Course Switcher for Enrolled Students */}
              {myCourses.length > 1 && (
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <span className="text-[10px] font-mono font-bold text-slate-400 uppercase tracking-wider">
                    Switch Enrolled Course:
                  </span>
                  {myCourses.map((mc) => (
                    <button
                      key={mc.id}
                      onClick={() => setActiveCourseId(mc.id)}
                      className={`px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        activeCourse?.id === mc.id
                          ? 'bg-amber-500 text-slate-950 shadow-sm'
                          : 'bg-slate-800/80 hover:bg-slate-700 text-slate-300'
                      }`}
                    >
                      {mc.title || mc.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Quick Stat Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div
            onClick={() => navigate('/my-course')}
            className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between cursor-pointer hover:border-amber-400 transition-colors"
          >
            <div>
              <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Course Progress</p>
              <h3 className="text-2xl font-black text-[#0A192F] mt-1">{courseProgressPercent}%</h3>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                {completedTopicsCount} / {allTopics.length} Topics
              </p>
            </div>
            <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <BookOpen className="w-6 h-6" />
            </div>
          </div>

          <div
            onClick={() => navigate('/my-course')}
            className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between cursor-pointer hover:border-emerald-400 transition-colors"
          >
            <div>
              <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Completed Modules</p>
              <h3 className="text-2xl font-black text-[#0A192F] mt-1">
                {completedModulesCount} / {totalModulesCount}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {totalModulesCount - completedModulesCount} Modules Pending
              </p>
            </div>
            <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6" />
            </div>
          </div>

          <div
            onClick={() => navigate('/final-exam')}
            className={`bg-white p-5 rounded-2xl border shadow-xs flex items-center justify-between cursor-pointer transition-colors ${
              finalExamPassed
                ? 'border-emerald-300 hover:border-emerald-500'
                : finalExamUnlocked
                ? 'border-slate-200/80 hover:border-amber-400'
                : 'border-slate-200/80 hover:border-indigo-400'
            }`}
          >
            <div>
              <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Final Exam</p>
              <h3 className="text-xl font-black text-[#0A192F] mt-1">
                {finalExamPassed
                  ? `Passed (${examHistory?.bestPercentage}%)`
                  : examHistory?.attemptsUsed && examHistory.attemptsUsed >= 3
                  ? 'Exhausted (3/3)'
                  : finalExamUnlocked
                  ? `Attempt ${Math.min((examHistory?.attemptsUsed || 0) + 1, 3)} of 3`
                  : 'Locked'}
              </h3>
              <p className={`text-xs font-semibold mt-0.5 ${finalExamPassed ? 'text-emerald-600' : 'text-indigo-600'}`}>
                {finalExamPassed
                  ? 'Accredited • Certified'
                  : examHistory?.attemptsUsed && examHistory.attemptsUsed >= 3
                  ? '3 attempts completed'
                  : finalExamUnlocked
                  ? `Set ${Math.min((examHistory?.attemptsUsed || 0) + 1, 3)} ready to take`
                  : 'Complete learnings to unlock'}
              </p>
            </div>
            <div
              className={`w-12 h-12 rounded-xl flex items-center justify-center ${
                finalExamPassed ? 'bg-emerald-50 text-emerald-600' : 'bg-indigo-50 text-indigo-600'
              }`}
            >
              <GraduationCap className="w-6 h-6" />
            </div>
          </div>

          <div
            onClick={() => navigate('/certificate')}
            className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between cursor-pointer hover:border-amber-400 transition-colors"
          >
            <div>
              <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Certificate Status</p>
              <h3 className={`text-lg font-black mt-1 ${certificateUnlocked ? 'text-emerald-600' : 'text-amber-600'}`}>
                {certificateUnlocked ? 'Unlocked' : 'Locked'}
              </h3>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                {certificateUnlocked
                  ? 'Download Available'
                  : courseProgressPercent < 100
                    ? `Course: ${courseProgressPercent}%`
                    : !finalExamSubmitted
                      ? 'Exam Pending'
                      : `Exam: ${finalExamScore}% (<70%)`}
              </p>
            </div>
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${certificateUnlocked ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600'}`}>
              <Award className="w-6 h-6" />
            </div>
          </div>
        </div>

        {/* Primary Content Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Main Column (2 Spans) */}
          <div className="lg:col-span-2 space-y-6">
            {/* Continue Learning Banner */}
            {activeModule ? (
              (() => {
                const activeModIdx = Math.max(0, modules.findIndex((m) => m.id === activeModule.id));
                const activeMeta = getModuleDisplayMeta(modules, activeModIdx);
                return (
              <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full border ${
                    activeMeta.isIntroModule
                      ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                      : 'text-amber-700 bg-amber-50 border-amber-200/60'
                  }`}>
                    {activeMeta.isIntroModule ? 'Introductory Content' : 'Current Module'}
                  </span>
                  <span className="text-xs text-slate-400 font-medium">
                    Topics: {activeModCompletedCount} of {activeModTopics.length} Completed
                  </span>
                </div>

                <div>
                  <h2 className="text-xl font-extrabold text-[#0A192F]">
                    {activeMeta.heading}
                  </h2>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    {activeModule.description}
                  </p>
                </div>

                {/* Progress Bar */}
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs font-bold text-slate-600">
                    <span>Module Progress</span>
                    <span className="text-amber-600">{activeModProgressPercent}% Completed</span>
                  </div>
                  <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                    <div
                      className="bg-amber-500 h-2.5 rounded-full transition-all duration-500"
                      style={{ width: `${activeModProgressPercent}%` }}
                    />
                  </div>
                </div>

                {/* Assessment Quick Status Bar */}
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div className="flex items-center space-x-2">
                    <span className="font-bold text-[#0A192F]">Assessment:</span>
                    {activeModAssessmentUnlocked ? (
                      <span className="text-emerald-700 font-bold flex items-center space-x-1">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Assessment Available</span>
                      </span>
                    ) : (
                      <span className="text-slate-500 flex items-center space-x-1">
                        <Lock className="w-3.5 h-3.5 text-slate-400" />
                        <span>Assessment Locked (Complete all topics in module first)</span>
                      </span>
                    )}
                  </div>

                  {activeModAssessmentUnlocked ? (
                    <button
                      onClick={() => navigate(`/assessment/${activeModule.id}`)}
                      className="px-3.5 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs rounded-xl shadow-xs transition-all cursor-pointer"
                    >
                      Take Assessment
                    </button>
                  ) : (
                    <button
                      onClick={() => navigate('/my-course')}
                      className="px-3.5 py-1.5 bg-slate-200 text-slate-600 font-bold text-xs rounded-xl cursor-pointer hover:bg-slate-300 transition-colors"
                    >
                      View Topics in My Course
                    </button>
                  )}
                </div>

                <div className="pt-2 flex items-center justify-between">
                  <div className="flex items-center space-x-2 text-xs text-slate-500">
                    <Clock className="w-4 h-4 text-slate-400" />
                    <span>Duration: {activeModule.duration}</span>
                  </div>

                  <button
                    onClick={() => navigate('/my-course')}
                    className="inline-flex items-center space-x-2 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold px-5 py-2.5 rounded-xl shadow-sm transition-all transform active:scale-95 cursor-pointer"
                  >
                    <PlayCircle className="w-5 h-5" />
                    <span>Resume Learning</span>
                  </button>
                </div>
              </div>
                );
              })()
            ) : (
              <div className="bg-white p-8 rounded-3xl border border-slate-200/80 text-center text-slate-400 space-y-2">
                <p className="font-bold text-xs">No active module available.</p>
              </div>
            )}

            {/* Course Modules List Accordion */}
            <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <h3 className="font-extrabold text-base text-[#0A192F]">Course Modules Breakdown</h3>
                <span className="text-xs text-slate-500 font-medium">{getCourseStructureSummary(activeCourse, modules)}</span>
              </div>

              <div className="space-y-3">
                {hasStandaloneIntro(activeCourse, modules) && (
                  <div
                    onClick={() => navigate('/my-course?intro=1')}
                    className="border border-emerald-200 bg-emerald-50/40 hover:bg-emerald-50 rounded-2xl p-3.5 sm:p-4 flex items-center justify-between gap-3 cursor-pointer transition-colors"
                  >
                    <div className="flex items-center space-x-3 min-w-0">
                      <div className="px-2.5 h-9 rounded-xl bg-emerald-700 text-white font-black text-[11px] flex items-center justify-center shrink-0">
                        INTRO
                      </div>
                      <div className="min-w-0">
                        <h4 className="font-bold text-xs sm:text-sm text-[#0A192F] truncate">
                          Introductory Content: {activeCourse?.introTitle || 'Course Introduction'}
                        </h4>
                        <p className="text-[11px] text-emerald-700 font-semibold mt-0.5">
                          Open & Free Introductory Material • Click to Open
                        </p>
                      </div>
                    </div>
                    <span className="text-[10px] sm:text-[11px] px-2.5 py-1 rounded-full font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 whitespace-nowrap shrink-0">
                      Introductory
                    </span>
                  </div>
                )}

                {modules.map((mod, idx) => {
                  const isExpanded = expandedModuleId === mod.id;
                  const modStatus = getModuleStatus(mod.id);
                  const assessmentUnlocked = isModuleAssessmentUnlocked(mod.id);
                  const modTopics = mod.topics || [];
                  const modDoneTopics = modTopics.filter((t) => Boolean(completedTopicIds[t.id])).length;
                  const meta = getModuleDisplayMeta(modules, idx);

                  return (
                    <div
                      key={mod.id}
                      className={`border rounded-2xl transition-all overflow-hidden ${
                        modStatus === 'completed'
                          ? 'border-emerald-300 bg-emerald-50/10'
                          : modStatus === 'waiting_for_assessment'
                          ? 'border-sky-400 bg-sky-50/20'
                          : modStatus === 'in_progress'
                          ? 'border-amber-400 bg-amber-50/20'
                          : 'border-slate-200 bg-slate-50/50'
                      }`}
                    >
                      <div
                        onClick={() => toggleModule(mod.id)}
                        className="p-3.5 sm:p-4 flex items-center justify-between gap-2.5 sm:gap-4 cursor-pointer select-none"
                      >
                        <div className="flex items-center space-x-2.5 sm:space-x-3.5 min-w-0 flex-1">
                          <div
                            className={`h-9 rounded-xl flex items-center justify-center font-bold shrink-0 ${
                              meta.isIntroModule
                                ? 'px-2.5 bg-emerald-700 text-white text-[11px]'
                                : modStatus === 'completed'
                                ? 'w-9 bg-emerald-500 text-white text-sm'
                                : modStatus === 'in_progress' || modStatus === 'waiting_for_assessment'
                                ? 'w-9 bg-amber-500 text-slate-950 font-extrabold text-sm'
                                : 'w-9 bg-slate-200 text-slate-500 text-sm'
                            }`}
                          >
                            {meta.badgeText}
                          </div>
                          <div className="min-w-0 flex-1">
                            <h4 className="font-bold text-xs sm:text-sm text-[#0A192F] truncate">
                              {meta.heading}
                            </h4>
                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] sm:text-xs text-slate-500 mt-0.5">
                              <span className="truncate">{modDoneTopics}/{modTopics.length} <span className="hidden xs:inline">Topics </span>Completed</span>
                              <span>•</span>
                              <span>{mod.duration}</span>
                              <span className="hidden sm:inline">•</span>
                              <span className="text-amber-700 font-medium hidden sm:inline">{mod.cmeCredits} CME Pts</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center space-x-2 sm:space-x-3 shrink-0">
                          {modStatus === 'completed' ? (
                            <span className="text-[10px] sm:text-[11px] px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 whitespace-nowrap">
                              ✓ Completed
                            </span>
                          ) : assessmentUnlocked ? (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                navigate(`/assessment/${mod.id}`);
                              }}
                              className="px-2.5 sm:px-3 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 text-[10px] sm:text-xs font-extrabold rounded-xl shadow-xs transition-all cursor-pointer whitespace-nowrap"
                            >
                              Take <span className="hidden sm:inline">Assessment</span><span className="sm:hidden">Test</span>
                            </button>
                          ) : (
                            <span className="text-[10px] sm:text-[11px] px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full font-bold bg-slate-100 text-slate-500 border border-slate-200 whitespace-nowrap">
                              <span>🔒 </span><span className="hidden sm:inline">Assessment </span>Locked
                            </span>
                          )}

                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                          )}
                        </div>
                      </div>

                      {/* Expanded Topics Drawer */}
                      {isExpanded && (
                        <div className="px-4 pb-4 pt-1 border-t border-slate-100 bg-white space-y-2">
                          <p className="text-xs text-slate-600 mb-3">{mod.description}</p>
                          {modTopics.length === 0 ? (
                            <p className="text-xs text-slate-400 italic">No topics added to this module yet.</p>
                          ) : (
                            modTopics.map((topic, topicIdx) => {
                              const isCompleted = Boolean(completedTopicIds[topic.id]);
                              return (
                                <div
                                  key={topic.id}
                                  onClick={() => navigate('/my-course')}
                                  className="flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50 text-xs transition-colors cursor-pointer"
                                >
                                  <div className="flex items-center space-x-2.5">
                                    <PlayCircle
                                      className={`w-4 h-4 ${isCompleted ? 'text-emerald-500' : 'text-slate-300'
                                        }`}
                                    />
                                    <span
                                      className={`font-medium ${isCompleted ? 'text-slate-700' : 'text-slate-800 font-bold'
                                        }`}
                                    >
                                      {topicIdx + 1}. {topic.title}
                                    </span>
                                  </div>
                                  <span
                                    className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${isCompleted
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-slate-100 text-slate-500'
                                      }`}
                                  >
                                    {isCompleted ? 'Completed' : 'Pending'}
                                  </span>
                                </div>
                              );
                            })
                          )}

                          {/* Direct Access to Available Module Assignment */}
                          {mod.assignment && (
                            <div
                              onClick={() => navigate(`/my-course/${mod.id}/assignment`)}
                              className="flex items-center justify-between p-2.5 rounded-xl bg-amber-50/50 hover:bg-amber-100/60 border border-amber-200/80 text-xs transition-colors cursor-pointer mt-1"
                            >
                              <div className="flex items-center space-x-2.5 min-w-0">
                                <FileCheck className="w-4 h-4 text-amber-600 shrink-0" />
                                <span className="font-bold text-slate-900 truncate">
                                  Assignment: {mod.assignment.title || `Module ${mod.moduleNumber} Assignment`}
                                </span>
                              </div>
                              <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold shrink-0 ml-2 ${
                                mod.assignment.submissionStatus === 'graded'
                                  ? 'bg-purple-100 text-purple-800'
                                  : mod.assignment.submissionStatus === 'submitted'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}>
                                {mod.assignment.submissionStatus === 'graded'
                                  ? '✓ Graded'
                                  : mod.assignment.submissionStatus === 'submitted'
                                  ? '✓ Submitted'
                                  : 'Direct Access'}
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Certificate Progression Widget Section */}
            <div className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <h3 className="font-extrabold text-base text-[#0A192F]">Certificate Progression</h3>
                <button
                  onClick={() => navigate('/certificate')}
                  className="text-xs text-amber-700 font-bold hover:underline"
                >
                  View Full Certificate →
                </button>
              </div>
              <CertificateCard showDetails={false} />
            </div>
          </div>

          {/* Right Sidebar Widgets Column */}
          <div className="space-y-6">
            {/* Active Topic Progress */}
            {activeModule && (
              <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <h3 className="font-extrabold text-base text-[#0A192F]">Current Module Topics</h3>
                  <span className="text-xs text-amber-700 font-bold bg-amber-50 px-2 py-0.5 rounded-full">
                    Module 0{activeModule.moduleNumber}
                  </span>
                </div>

                <div className="space-y-3">
                  <div className="p-3.5 rounded-2xl bg-amber-50/60 border border-amber-200/60 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-amber-900">{activeModule.title}</span>
                      <span className="text-[10px] font-bold bg-amber-200 text-amber-900 px-2 py-0.5 rounded-full">
                        {activeModCompletedCount} / {activeModTopics.length} Done
                      </span>
                    </div>
                    <p className="text-xs text-slate-700">{activeModule.subtitle || activeModule.description}</p>
                    <button
                      onClick={() => navigate('/my-course')}
                      className="w-full text-center text-xs font-bold text-amber-900 bg-amber-400 hover:bg-amber-500 py-1.5 rounded-xl transition-colors mt-1 cursor-pointer"
                    >
                      Open Topics in My Course
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Recent Course Discussions Widget */}
            <RecentDiscussionsWidget />

            {/* Recent Activity Log (Clean Empty State) */}
            <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <h3 className="font-extrabold text-base text-[#0A192F]">Recent Activity</h3>
                <Activity className="w-4 h-4 text-slate-400" />
              </div>

              <div className="p-6 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 text-slate-400">
                <p className="text-xs font-semibold">No recent activity.</p>
              </div>
            </div>
          </div>
        </div>
          </>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white p-6 sm:p-8 rounded-3xl border border-slate-200/80 shadow-xs flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="inline-flex items-center space-x-2 text-amber-700 bg-amber-50 border border-amber-200 px-3 py-1 rounded-full text-xs font-bold">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Full Modules Locked Until Enrollment</span>
                </div>
                <h2 className="text-xl font-extrabold text-[#0A192F]">
                  Ready to Unlock Core Training Modules?
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Your free account includes unrestricted access to the course introduction video/document above. Complete the course fee checkout to unlock all paid curriculum modules, case evaluation assignments, final exam attempts, and your verified CPD diploma.
                </p>
              </div>
              <div className="flex flex-wrap gap-3 pt-2">
                {dashboardCourses[0] && (
                  <button
                    type="button"
                    onClick={() => navigate(`/payment/${dashboardCourses[0].id}`)}
                    className="px-5 py-2.5 bg-[#0A192F] hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition-all cursor-pointer inline-flex items-center space-x-2"
                  >
                    <span>Proceed to Course Payment</span>
                    <ArrowRight className="w-4 h-4 text-amber-400" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigate('/my-course')}
                  className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs rounded-xl transition-all cursor-pointer"
                >
                  Inspect Full Syllabus Preview
                </button>
              </div>
            </div>
            <RecentDiscussionsWidget />
          </div>
        )}
      </div>
    </DashboardLayout>
  );
};
