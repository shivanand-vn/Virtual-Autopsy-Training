import React, { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, BookOpen } from 'lucide-react';
import { DashboardLayout } from '../../components/dashboard/DashboardLayout';
import { useCourse } from '../../context/CourseContext';

export const PaymentPage: React.FC = () => {
  const { courseId } = useParams<{ courseId?: string }>();
  const { myCourses, availableCourses, courses } = useCourse();

  const selectableCourses = useMemo(() => {
    const merged = [...availableCourses, ...courses, ...myCourses];
    const seen = new Set<string>();
    return merged.filter((c) => {
      if (!c?.id || seen.has(c.id)) return false;
      seen.add(c.id);
      return c.status !== 'draft';
    });
  }, [availableCourses, courses, myCourses]);

  const [manualCourseId, setManualCourseId] = useState<string>('');
  const effectiveCourseId =
    courseId || manualCourseId || availableCourses[0]?.id || selectableCourses[0]?.id || '';
  const selectedCourse =
    selectableCourses.find((c) => c.id === effectiveCourseId) || selectableCourses[0] || null;

  const currencyCode = selectedCourse?.currency || 'GBP';
  const currencySymbol = currencyCode === 'USD' ? '$' : currencyCode === 'EUR' ? '€' : '£';
  const courseFee = selectedCourse?.fee !== undefined ? Number(selectedCourse.fee) : 750;
  const formattedFee = Number.isInteger(courseFee)
    ? `${currencySymbol}${courseFee}`
    : `${currencySymbol}${courseFee.toFixed(2)}`;

  const formatLaunchDuration = (raw?: string) => {
    if (!raw || !raw.trim()) return '6 months';
    return raw.trim().toLowerCase();
  };

  return (
    <DashboardLayout headerSubtitle="COURSE PAYMENT">
      <div className="max-w-5xl mx-auto space-y-6 pb-12">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/dashboard"
            className="inline-flex items-center space-x-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 bg-white border border-slate-200 px-3.5 py-2 rounded-xl transition-colors"
          >
            <ArrowLeft className="w-4 h-4 text-amber-600" />
            <span>Back to Student Dashboard</span>
          </Link>
        </div>

        {!selectedCourse ? (
          <div className="bg-white rounded-3xl p-8 border border-slate-200 text-center space-y-3">
            <BookOpen className="w-10 h-10 text-amber-500 mx-auto" />
            <h2 className="text-lg font-extrabold text-[#0A192F]">No Course Selected</h2>
            <p className="text-xs text-slate-500">
              Return to your Dashboard to view available training programs.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
            {/* Left Card: Launching in January 2027 */}
            <div className="bg-white rounded-3xl p-8 sm:p-10 border border-slate-200/80 shadow-xs flex flex-col justify-center space-y-5">
              <span className="inline-block w-fit bg-amber-50 border border-amber-200/80 text-[#8A5A12] px-3.5 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider">
                COURSE LAUNCH
              </span>

              <h1 className="text-3xl sm:text-4xl font-black text-[#0A192F] tracking-tight leading-[1.12]">
                Launching in January 2027
              </h1>

              <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-md">
                We&apos;ll email you with payment instructions when the online course launches in January 2027.
              </p>

              <div className="bg-amber-50/90 border-l-4 border-[#F5A623] rounded-r-xl px-4 py-3.5">
                <p className="text-sm font-bold text-[#6E4911]">
                  No payment is required at this stage.
                </p>
              </div>

              <div className="pt-1">
                <Link
                  to="/help-support"
                  className="text-sm font-semibold text-[#1E3A8A] hover:underline inline-block"
                >
                  Questions? Contact the training team.
                </Link>
              </div>
            </div>

            {/* Right Card: Course Overview Summary */}
            <div className="bg-[#0A192F] text-white rounded-3xl p-8 sm:p-10 shadow-xl border border-slate-800 flex flex-col justify-between space-y-6">
              <div className="space-y-3">
                {selectableCourses.length > 1 && !courseId && (
                  <div className="pb-1">
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Select Course
                    </label>
                    <select
                      value={selectedCourse.id}
                      onChange={(e) => setManualCourseId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                    >
                      {selectableCourses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title || c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <h2 className="text-2xl sm:text-[28px] font-black leading-snug text-white">
                  {selectedCourse.title || selectedCourse.name}
                </h2>
                <p className="text-sm text-slate-300 leading-relaxed">
                  {selectedCourse.shortDescription || selectedCourse.description}
                </p>
              </div>

              <div className="border-t border-slate-800 divide-y divide-slate-800/90 text-sm">
                <div className="py-3.5 flex items-center justify-between gap-4">
                  <span className="text-slate-400 font-medium">Duration</span>
                  <span className="font-bold text-white">
                    {formatLaunchDuration(selectedCourse.duration)}
                  </span>
                </div>
                <div className="py-3.5 flex items-center justify-between gap-4">
                  <span className="text-slate-400 font-medium">Curriculum</span>
                  <span className="font-bold text-white">
                    {selectedCourse.modules?.length || 0} modules
                  </span>
                </div>
                <div className="py-3.5 flex items-center justify-between gap-4">
                  <span className="text-slate-400 font-medium">Certification</span>
                  <span className="font-bold text-white">Included on completion</span>
                </div>
                <div className="pt-3.5 flex items-center justify-between gap-4">
                  <span className="text-slate-400 font-medium">Course fee</span>
                  <span className="font-black text-[#F5A623] text-base font-mono">
                    {formattedFee} {currencyCode}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
};
