import React, { useState } from 'react';
import { DashboardLayout } from '../../components/dashboard/DashboardLayout';
import { CertificateCard } from '../../components/certificate/CertificateCard';
import { useCourse } from '../../context/CourseContext';

export const CertificatePage: React.FC = () => {
  const { myCourses, activeCourse } = useCourse();
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');

  const effectiveCourse =
    myCourses.find((c) => c.id === selectedCourseId) ||
    myCourses.find((c) => c.id === activeCourse?.id) ||
    myCourses[0] ||
    activeCourse;

  return (
    <DashboardLayout headerTitle="Accreditation & Certificate" headerSubtitle="CERTIFICATE">
      <div className="max-w-4xl mx-auto space-y-6">
        {myCourses.length > 1 && (
          <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 flex flex-wrap items-center gap-2 shadow-2xs print:hidden">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 px-1">
              Select Enrolled Course Certificate:
            </span>
            {myCourses.map((c) => {
              const active = effectiveCourse?.id === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCourseId(c.id)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0A192F] text-amber-400 shadow-xs'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                  }`}
                >
                  {c.title || c.name}
                </button>
              );
            })}
          </div>
        )}

        <CertificateCard course={effectiveCourse} />
      </div>
    </DashboardLayout>
  );
};
