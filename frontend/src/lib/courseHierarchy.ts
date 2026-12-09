import type { Course, CourseModule } from '../types/course';

export interface ModuleDisplayMeta {
  isIntroModule: boolean;
  badgeText: string;
  shortLabel: string;
  heading: string;
  displayNumber: number | null;
}

/**
 * Returns true when a course uses a standalone course-level intro (Video or Document)
 * rather than marking its first curriculum module as free preview.
 */
export function hasStandaloneIntro(
  course?: Pick<Course, 'introType' | 'introSource'> | null,
  modules: CourseModule[] = []
): boolean {
  if (!course) return false;
  if (modules.some((m) => Boolean(m.isFreePreview))) return false;
  return Boolean(course.introType && course.introType !== 'none' && course.introSource !== 'module_preview');
}

/**
 * Computes consistent display labels so introductory modules appear as "INTRO / Introductory Content"
 * and paid modules start sequentially from 01 / Module 1 without altering DB module IDs or order.
 */
export function getModuleDisplayMeta(modules: CourseModule[], moduleIndex: number): ModuleDisplayMeta {
  const mod = modules[moduleIndex];
  if (!mod) {
    return {
      isIntroModule: false,
      badgeText: '01',
      shortLabel: 'Module 01',
      heading: 'Module 1',
      displayNumber: 1,
    };
  }

  if (mod.isFreePreview) {
    return {
      isIntroModule: true,
      badgeText: 'INTRO',
      shortLabel: 'Introductory Content',
      heading: `Introductory Content: ${mod.title}`,
      displayNumber: null,
    };
  }

  let paidCount = 0;
  for (let i = 0; i <= moduleIndex; i++) {
    if (!modules[i]?.isFreePreview) {
      paidCount++;
    }
  }
  const padded = paidCount < 10 ? `0${paidCount}` : `${paidCount}`;
  return {
    isIntroModule: false,
    badgeText: padded,
    shortLabel: `Module ${padded}`,
    heading: `Module ${paidCount}: ${mod.title}`,
    displayNumber: paidCount,
  };
}

/**
 * Formats a concise curriculum summary reflecting introductory content + paid module count.
 */
export function getCourseStructureSummary(
  course?: Pick<Course, 'introType' | 'introSource'> | null,
  modules: CourseModule[] = []
): string {
  const hasFreeMod = modules.some((m) => Boolean(m.isFreePreview));
  const standaloneIntro = hasStandaloneIntro(course, modules);
  const paidCount = modules.filter((m) => !m.isFreePreview).length;

  if (hasFreeMod || standaloneIntro) {
    return `Intro + ${paidCount} Module${paidCount === 1 ? '' : 's'}`;
  }
  return `${modules.length} Module${modules.length === 1 ? '' : 's'}`;
}
