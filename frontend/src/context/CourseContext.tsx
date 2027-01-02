import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import type { AssessmentResult } from '../types/assessment';
import {
  type Course,
  type CourseModule,
  type Topic,
  type ContentType,
  type IntroContentType,
  type AssignmentSubmission,
  type SubmissionStatus,
  INITIAL_COURSES
} from '../types/course';
import { api, getAuthToken } from '../lib/api';

export interface CourseContextType {
  courses: Course[];
  myCourses: Course[];
  availableCourses: Course[];
  publicCourses: Course[];
  hasEnrolledCourses: boolean;
  hasCompletedCourseLearnings: boolean;
  activeCourse: Course;
  activeCourseId: string;
  setActiveCourseId: (courseId: string) => void;
  startStripeCheckout: (
    courseId: string,
    couponCode?: string | null
  ) => Promise<{
    freeUnlock?: boolean;
    checkoutUrl?: string;
    sessionId?: string;
    payment?: any;
  }>;
  isLoading: boolean;
  isPublicLoading: boolean;
  publicCoursesError: string | null;
  refreshCourses: () => Promise<void>;
  getCourse: (courseId: string) => Course | undefined;
  addCourse: (course: Partial<Course> & { name: string; description: string; modules?: CourseModule[] }) => Promise<Course>;
  updateCourse: (courseId: string, updated: Partial<Course>, syncToBackend?: boolean) => Promise<void>;
  deleteCourse: (courseId: string) => Promise<void>;

  // Module Operations
  addModule: (courseId: string, moduleData: { title: string; description: string; subtitle?: string; duration?: string; cmeCredits?: number; status?: 'draft' | 'published' }) => Promise<CourseModule>;
  updateModule: (courseId: string, moduleId: string, updatedData: Partial<CourseModule>) => Promise<void>;
  deleteModule: (courseId: string, moduleId: string) => Promise<void>;
  reorderModules: (courseId: string, moduleId: string, direction: 'up' | 'down') => void;

  // Topic Operations
  addTopic: (courseId: string, moduleId: string, topicData: Omit<Topic, 'id' | 'order' | 'status'> & { status?: 'draft' | 'published' }) => Promise<Topic>;
  updateTopic: (courseId: string, moduleId: string, topicId: string, updatedData: Partial<Topic>) => Promise<void>;
  deleteTopic: (courseId: string, moduleId: string, topicId: string) => Promise<void>;
  reorderTopics: (courseId: string, moduleId: string, topicId: string, direction: 'up' | 'down') => void;

  // Module Assignment & Test Operations
  updateModuleAssignment: (courseId: string, moduleId: string, assignmentData: Partial<import('../types/course').ModuleAssignment>) => void;
  updateModuleTest: (courseId: string, moduleId: string, testData: Partial<import('../types/course').ModuleTest>) => void;

  // Assignment Submissions Operations
  assignmentSubmissions: AssignmentSubmission[];
  refreshAssignmentSubmissions: () => Promise<void>;
  submitAssignment: (submissionData: Omit<AssignmentSubmission, 'id' | 'submittedAt' | 'status'>) => void;
  updateSubmissionStatus: (submissionId: string, status: SubmissionStatus, adminFeedback?: string, score?: number) => Promise<void>;
  getSubmissionForTopic: (topicId: string, studentId?: string) => AssignmentSubmission | undefined;
  getPendingSubmissionsCount: () => number;

  // Student Progress Operations
  completedTopicIds: Record<string, boolean>; // topicId -> boolean
  assessmentResults: Record<string, AssessmentResult>; // moduleId -> AssessmentResult
  markTopicCompleted: (topicId: string) => void;
  toggleTopicCompletion: (topicId: string) => void;
  resetAllStudentProgress: () => void;
  saveAssessmentResult: (result: AssessmentResult) => void;
  getAssessmentResult: (moduleId: string) => AssessmentResult | undefined;
  isTopicCompleted: (topicId: string) => boolean;
  isModuleTopicsCompleted: (moduleId: string) => boolean;
  isModuleAssessmentCompleted: (moduleId: string) => boolean;
  isModuleCompletedByStudent: (moduleId: string) => boolean;
  isModuleUnlocked: (moduleId: string) => boolean;
  isTopicUnlocked: (moduleId: string, topicId: string) => boolean;
  isModuleAssessmentUnlocked: (moduleId: string) => boolean;
  getModuleStatus: (moduleId: string) => 'locked' | 'in_progress' | 'waiting_for_assessment' | 'completed';
  isCourseCompleted: () => boolean;
}

const CourseContext = createContext<CourseContextType | undefined>(undefined);

const LOCAL_STORAGE_KEY = 'va_lms_courses_v5';
const TOPICS_LOCAL_STORAGE_KEY = 'va_lms_completed_topic_ids_v3';
const ASSESSMENTS_LOCAL_STORAGE_KEY = 'va_lms_assessment_results';
const ASSIGNMENTS_LOCAL_STORAGE_KEY = 'va_lms_assignment_submissions_v2';

const INITIAL_SUBMISSIONS: AssignmentSubmission[] = [];

// Sanitize courses to guarantee huge base64 data URIs never choke localStorage
const sanitizeCoursesForStorage = (courseList: Course[]): Course[] => {
  if (!Array.isArray(courseList)) return [];
  return courseList.map((course) => ({
    ...course,
    modules: (course.modules || []).map((mod) => ({
      ...mod,
      topics: (mod.topics || []).map((top) => ({
        ...top,
        videoUrl: top.videoUrl?.startsWith('data:') ? '' : top.videoUrl,
        thumbnail: top.thumbnail?.startsWith('data:') ? '' : top.thumbnail,
      })),
    })),
  }));
};

const PUBLIC_COURSES_CACHE_KEY = 'vat_public_courses_cache_v5';

export const getInitialPublicCourses = (): Course[] => {
  try {
    // Purge legacy public course caches
    localStorage.removeItem('vat_public_courses_cache_v1');
    localStorage.removeItem('vat_public_courses_cache_v2');
    localStorage.removeItem('vat_public_courses_cache_v3');
    localStorage.removeItem('vat_public_courses_cache_v4');
    const cached = localStorage.getItem(PUBLIC_COURSES_CACHE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.filter(
          (c) => c && c.id && c.status === 'published' && c.isPublishedOnLanding !== false
        );
      }
    }
  } catch (e) {
    console.warn('Failed to parse public courses from cache:', e);
  }
  return [];
};

const getInitialCourses = (): Course[] => {
  const token = getAuthToken();
  if (!token) {
    return getInitialPublicCourses();
  }

  try {
    localStorage.removeItem('va_lms_courses_v4');
    localStorage.removeItem('va_lms_assignment_submissions');
    const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const sanitized = sanitizeCoursesForStorage(parsed);
        return sanitized.map((course: Course) => ({
          ...course,
          modules: (course.modules || []).map((mod: CourseModule) => ({
              ...mod,
              assignment: mod.assignment,
              test: mod.test,
              // Strictly keep only true educational lessons (filter out any legacy quiz/assessment topics)
              topics: (mod.topics || [])
                .filter((t: Topic) => !t.title.toLowerCase().includes('quiz') && !t.title.toLowerCase().includes('competency quiz') && !t.title.toLowerCase().includes('assessment:'))
                .map((t: Topic) => ({
                  ...t,
                  contentType: (t.contentType === 'video' ? 'video' : (t.contentType === 'assignment' ? 'assignment' : 'theory')) as ContentType
                }))
            })),
        }));
      }
    }
  } catch (e) {
    console.warn('Failed to parse courses from localStorage. Resetting cache:', e);
    try {
      localStorage.removeItem(LOCAL_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
  return [];
};

// Maps backend Prisma Course model (with modules and resources) to frontend Course format
export const mapBackendCourseToFrontend = (bCourse: any): Course => {
  return {
    id: bCourse.id,
    name: bCourse.title || bCourse.name || '',
    title: bCourse.title || bCourse.name || '',
    shortDescription: bCourse.shortDescription || '',
    description: bCourse.description || '',
    duration: bCourse.duration || '40Hrs',
    thumbnail: bCourse.thumbnailUrl || bCourse.thumbnail || '',
    thumbnailUrl: bCourse.thumbnailUrl || bCourse.thumbnail || '',
    status: (bCourse.status?.toLowerCase() === 'draft' ? 'draft' : 'published'),
    fee: (bCourse.fee !== undefined && Number(bCourse.fee) !== 499) ? Number(bCourse.fee) : 750.0,
    currency: bCourse.currency || 'GBP',
    isPublishedOnLanding: bCourse.isPublishedOnLanding !== undefined ? Boolean(bCourse.isPublishedOnLanding) : true,
    order: bCourse.order !== undefined ? Number(bCourse.order) : 1,
    isEnrolled: bCourse.isEnrolled !== undefined ? Boolean(bCourse.isEnrolled) : undefined,
    introSource: bCourse.introSource,
    introType: (
      bCourse.introType?.toLowerCase() === 'video'
        ? 'video'
        : bCourse.introType?.toLowerCase() === 'document'
        ? 'document'
        : 'none'
    ) as IntroContentType,
    introTitle: bCourse.introTitle || '',
    introDescription: bCourse.introDescription || '',
    introVideoUrl: bCourse.introVideoUrl || '',
    introStreamUrl: bCourse.introStreamUrl || '',
    introBunnyVideoId: bCourse.introBunnyVideoId || '',
    introDocumentUrl: bCourse.introDocumentUrl || '',
    introDocumentName: bCourse.introDocumentName || '',
    introDocumentMimeType: bCourse.introDocumentMimeType || '',
    introDocumentHtml: bCourse.introDocumentHtml || '',
    progressPercent: bCourse.progressPercent,
    enrolledAt: bCourse.enrolledAt,
    enrollmentStatus: bCourse.enrollmentStatus,
    createdAt: bCourse.createdAt ? new Date(bCourse.createdAt).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
    modules: (bCourse.modules || []).map((m: any, idx: number) => {
      const bAssignment = m.assignment || (m.assignments && m.assignments[0]);
      const resolvedAssignment = bAssignment
        ? {
            id: bAssignment.id || `asgn-${m.id}`,
            moduleId: m.id,
            title: bAssignment.title || `Module ${m.order || (idx + 1)} Assignment`,
            description: bAssignment.description || '',
            instructions: bAssignment.instructions || '',
            totalMarks: bAssignment.totalMarks || bAssignment.maxScore || 100,
            dueDate: bAssignment.dueDate
              ? (typeof bAssignment.dueDate === 'string'
                  ? bAssignment.dueDate.split('T')[0]
                  : new Date(bAssignment.dueDate).toISOString().split('T')[0])
              : undefined,
            templateFileName: bAssignment.templateFileName || bAssignment.fileName || undefined,
            templateFileUrl: bAssignment.templateFileUrl || bAssignment.fileUrl || undefined,
            submissionStatus: (bAssignment.submissionStatus || 'pending') as 'pending' | 'submitted' | 'graded',
            submittedFileName: bAssignment.submittedFileName || undefined,
            submittedFileUrl: bAssignment.submittedFileUrl || undefined,
            submittedAt: bAssignment.submittedAt || undefined,
            studentResponseText: bAssignment.studentResponseText || bAssignment.responseText || undefined,
            score: bAssignment.score !== undefined ? bAssignment.score : undefined,
            feedback: bAssignment.feedback || undefined,
          }
        : undefined;

      const modIsLocked = Boolean(m.isLocked);
      return {
        id: m.id,
        moduleNumber: m.order || (idx + 1),
        title: m.title || '',
        subtitle: m.subtitle || '',
        description: m.description || '',
        duration: m.duration || '2h 00m',
        cmeCredits: m.cmeCredits ?? 4,
        order: m.order || (idx + 1),
        status: (m.status?.toLowerCase() === 'draft' ? 'draft' : 'published'),
        isFreePreview: Boolean(m.isFreePreview),
        isLocked: modIsLocked,
        topics: (m.resources || m.topics || []).map((r: any, rIdx: number) => {
          const topIsLocked = Boolean(r.isLocked) || (bCourse.isEnrolled === false && !m.isFreePreview);
          return {
            id: r.id,
            title: r.title || '',
            description: r.description || r.content || '',
            contentType: ((r.type === 'VIDEO_STREAM' || r.contentType === 'video') ? 'video' : (r.type === 'DOWNLOADABLE_BRIEF' || r.contentType === 'assignment' ? 'assignment' : 'theory')) as ContentType,
            content: topIsLocked ? '' : (r.content || r.description || ''),
            pdfUrl: topIsLocked ? '' : (r.fileUrl || r.pdfUrl || ''),
            pdfFileName: topIsLocked ? '' : (r.pdfFileName || (r.fileUrl ? r.fileUrl.split('/').pop()?.split('?')[0] : '')),
            videoUrl: topIsLocked
              ? ''
              : (r.videoUrl || (r.bunnyVideoId?.startsWith('pmct-') ? '/autopsy.mp4' : (r.bunnyVideoId ? `https://iframe.mediadelivery.net/embed/820490/${r.bunnyVideoId}` : ((r.type === 'VIDEO_STREAM' || r.contentType === 'video') ? '/autopsy.mp4' : '')))),
            streamUrl: topIsLocked ? '' : (r.streamUrl || ''),
            bunnyVideoId: topIsLocked ? '' : (r.bunnyVideoId || (r.videoUrl?.match(/embed\/\d+\/([a-zA-Z0-9-]+)/)?.[1])),
            thumbnail: r.thumbnail || ((r.type === 'VIDEO_STREAM' || r.contentType === 'video') ? '/autop.png' : ''),
            requiredWatchPercentage: 99,
            assignmentInstructions: r.assignmentInstructions || '',
            submissionInstructions: r.submissionInstructions || '',
            referenceAttachmentName: r.referenceAttachmentName || '',
            order: r.order || (rIdx + 1),
            status: (r.status?.toLowerCase() === 'draft' ? 'draft' : 'published'),
            isLocked: topIsLocked,
          };
        }),
        assignment: resolvedAssignment,
      };
    }),
  };
};

export const CourseProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [courses, setCourses] = useState<Course[]>(getInitialCourses);
  const [myCourses, setMyCourses] = useState<Course[]>([]);
  const [availableCourses, setAvailableCourses] = useState<Course[]>([]);
  const [publicCourses, setPublicCourses] = useState<Course[]>(getInitialPublicCourses);
  const [activeCourseId, setActiveCourseId] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isPublicLoading, setIsPublicLoading] = useState<boolean>(() => getInitialPublicCourses().length === 0);
  const [publicCoursesError, setPublicCoursesError] = useState<string | null>(null);

  // Persistent student completed topics (by topic id)
  const [completedTopicIds, setCompletedTopicIds] = useState<Record<string, boolean>>(() => {
    if (!getAuthToken()) return {};
    try {
      // Purge all old readings so every student starts fresh from the beginning
      localStorage.removeItem('va_lms_completed_topic_ids');
      localStorage.removeItem('va_lms_completed_topic_ids_v2');
      const saved = localStorage.getItem(TOPICS_LOCAL_STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.error('Failed to parse completedTopicIds from localStorage', e);
    }
    return {};
  });

  // Persistent student module assessment results (by module id)
  const [assessmentResults, setAssessmentResults] = useState<Record<string, AssessmentResult>>(() => {
    if (!getAuthToken()) return {};
    try {
      const saved = localStorage.getItem(ASSESSMENTS_LOCAL_STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.error('Failed to parse assessmentResults from localStorage', e);
    }
    return {};
  });

  // Persistent student assignment submissions
  const [assignmentSubmissions, setAssignmentSubmissions] = useState<AssignmentSubmission[]>(() => {
    if (!getAuthToken()) return INITIAL_SUBMISSIONS;
    try {
      const saved = localStorage.getItem(ASSIGNMENTS_LOCAL_STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.error('Failed to parse assignmentSubmissions from localStorage', e);
    }
    return INITIAL_SUBMISSIONS;
  });

  // Sync to localStorage as client-side backup cache (only when authenticated)
  useEffect(() => {
    if (!getAuthToken()) return;
    try {
      const sanitized = sanitizeCoursesForStorage(courses);
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(sanitized));
    } catch (err) {
      console.warn('LocalStorage quota exceeded or write failed for courses:', err);
      try {
        localStorage.removeItem(LOCAL_STORAGE_KEY);
      } catch {
        // Ignore
      }
    }
  }, [courses]);

  useEffect(() => {
    if (!getAuthToken()) return;
    localStorage.setItem(TOPICS_LOCAL_STORAGE_KEY, JSON.stringify(completedTopicIds));
  }, [completedTopicIds]);

  useEffect(() => {
    if (!getAuthToken()) return;
    localStorage.setItem(ASSESSMENTS_LOCAL_STORAGE_KEY, JSON.stringify(assessmentResults));
  }, [assessmentResults]);

  useEffect(() => {
    if (!getAuthToken()) return;
    localStorage.setItem(ASSIGNMENTS_LOCAL_STORAGE_KEY, JSON.stringify(assignmentSubmissions));
  }, [assignmentSubmissions]);

  // Fetch assignment submissions directly from Backend API (only if user is authenticated)
  const refreshAssignmentSubmissions = useCallback(async () => {
    const token = getAuthToken();
    if (!token) return;

    try {
      const res = await api.get<AssignmentSubmission[]>('/assignments/submissions');
      if (res && res.data && Array.isArray(res.data)) {
        setAssignmentSubmissions(res.data);
      }
    } catch (err: any) {
      if (err?.message && !err.message.includes('Authentication required')) {
        console.warn('Failed to fetch assignment submissions from backend API, using cached data:', err);
      }
    }
  }, []);

  // Fetch courses directly from Supabase / Backend API on mount with parallel execution
  const refreshCourses = useCallback(async () => {
    const token = getAuthToken();

    const fetchPublicCoursesList = async () => {
      let mappedPub: Course[] | null = null;
      let lastPubErr: any = null;
      const maxAttempts = 3;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          const pubRes = await api.get('/courses/public', undefined, { timeoutMs: 45000 });
          const rawList = Array.isArray(pubRes)
            ? pubRes
            : Array.isArray(pubRes?.data)
            ? pubRes.data
            : Array.isArray((pubRes as any)?.data?.data)
            ? (pubRes as any).data.data
            : [];

          if (Array.isArray(rawList)) {
            mappedPub = rawList.map(mapBackendCourseToFrontend);
            break;
          }
        } catch (pubErr: any) {
          lastPubErr = pubErr;
          console.warn(
            `[CourseContext] Attempt ${attempt}/${maxAttempts} fetching public courses failed:`,
            pubErr?.message || pubErr
          );
          if (attempt < maxAttempts) {
            await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
          }
        }
      }

      if (mappedPub !== null) {
        setPublicCourses(mappedPub);
        setPublicCoursesError(null);
        try {
          if (mappedPub.length > 0) {
            localStorage.setItem(PUBLIC_COURSES_CACHE_KEY, JSON.stringify(mappedPub));
          } else {
            localStorage.removeItem(PUBLIC_COURSES_CACHE_KEY);
          }
        } catch {}
        if (!token) {
          setCourses(mappedPub);
        }
      } else {
        const errMsg = lastPubErr?.message || 'Failed to load public courses from server.';
        setPublicCoursesError(errMsg);
      }
      setIsPublicLoading(false);
    };

    try {
      setIsLoading(true);
      setIsPublicLoading(true);
      setPublicCoursesError(null);

      if (!token) {
        await fetchPublicCoursesList();
        return;
      }

      // Run public catalog + authenticated endpoints concurrently to eliminate waterfall delays
      const [, allResult, myResult, availResult] = await Promise.allSettled([
        fetchPublicCoursesList(),
        api.get('/courses'),
        api.get('/courses/my-courses'),
        api.get('/courses/available'),
      ]);

      if (allResult.status === 'fulfilled' && allResult.value?.data && Array.isArray(allResult.value.data)) {
        setCourses(allResult.value.data.map(mapBackendCourseToFrontend));
      }

      if (myResult.status === 'fulfilled' && myResult.value?.data && Array.isArray(myResult.value.data)) {
        setMyCourses(myResult.value.data.map(mapBackendCourseToFrontend));
      }

      if (availResult.status === 'fulfilled' && availResult.value?.data && Array.isArray(availResult.value.data)) {
        setAvailableCourses(availResult.value.data.map(mapBackendCourseToFrontend));
      }

      refreshAssignmentSubmissions().catch(() => {});
    } catch (err: any) {
      if (err?.status !== 401 && err?.status !== 403) {
        console.warn('Failed to fetch courses from backend API, using cached data:', err);
      }
    } finally {
      setIsLoading(false);
    }
  }, [refreshAssignmentSubmissions]);

  useEffect(() => {
    const isPaymentReturn =
      typeof window !== 'undefined' && window.location.pathname.startsWith('/payment/success');

    if (isPaymentReturn) {
      // Allow /payment/success verify-session call exclusive DB/network priority; PaymentSuccess triggers refreshCourses() right after unlock
      setIsLoading(false);
      setIsPublicLoading(false);
    } else {
      refreshCourses();
    }

    const handleAuthLogin = () => {
      try {
        const savedTopics = localStorage.getItem(TOPICS_LOCAL_STORAGE_KEY);
        if (savedTopics) setCompletedTopicIds(JSON.parse(savedTopics));
        const savedAssessments = localStorage.getItem(ASSESSMENTS_LOCAL_STORAGE_KEY);
        if (savedAssessments) setAssessmentResults(JSON.parse(savedAssessments));
      } catch (e) {
        console.warn('Error reading stored progress on auth-login', e);
      }
      refreshCourses();
      refreshAssignmentSubmissions();
    };

    const handleAuthLogout = () => {
      setCourses([]);
      setMyCourses([]);
      setAvailableCourses([]);
      setActiveCourseId('');
      setAssignmentSubmissions([]);
      setCompletedTopicIds({});
      setAssessmentResults({});
      try {
        localStorage.removeItem(LOCAL_STORAGE_KEY);
      } catch {}
    };

    window.addEventListener('auth-login', handleAuthLogin);
    window.addEventListener('auth-logout', handleAuthLogout);

    return () => {
      window.removeEventListener('auth-login', handleAuthLogin);
      window.removeEventListener('auth-logout', handleAuthLogout);
    };
  }, [refreshCourses, refreshAssignmentSubmissions]);

  const hasEnrolledCourses = myCourses.length > 0;

  const enrolledCourseForProgress = myCourses.find((c) => c.id === activeCourseId) || myCourses[0];
  const enrolledLearningTopics = enrolledCourseForProgress?.modules?.flatMap((m) => m.topics || []) || [];
  const hasCompletedCourseLearnings = Boolean(
    enrolledCourseForProgress &&
      enrolledLearningTopics.length > 0 &&
      enrolledLearningTopics.every((t) => Boolean(completedTopicIds[t.id]))
  );

  const activeCourse =
    myCourses.find((c) => c.id === activeCourseId) ||
    courses.find((c) => c.id === activeCourseId) ||
    myCourses[0] ||
    availableCourses[0] ||
    courses[0] ||
    publicCourses[0] ||
    INITIAL_COURSES[0];

  const startStripeCheckout = async (courseId: string, couponCode?: string | null) => {
    const res = await api.post('/payments/checkout-session', {
      courseId,
      ...(couponCode ? { couponCode } : {}),
    });
    if (res.data?.freeUnlock) {
      await refreshCourses();
      setActiveCourseId(courseId);
    }
    return res.data;
  };

  const getCourse = (courseId: string) => {
    return courses.find((c) => c.id === courseId);
  };

  // ADD COURSE (persists course + modules + topics to backend DB)
  const addCourse = async (
    courseData: Partial<Course> & { name: string; description: string; modules?: CourseModule[] }
  ): Promise<Course> => {
    const payload = {
      title: courseData.name || courseData.title || '',
      shortDescription: courseData.shortDescription || null,
      description: courseData.description,
      duration: courseData.duration || '40Hrs',
      thumbnailUrl: courseData.thumbnailUrl || courseData.thumbnail || null,
      status: courseData.status === 'draft' ? 'DRAFT' : 'PUBLISHED',
      fee: courseData.fee !== undefined ? Number(courseData.fee) : 750.0,
      currency: courseData.currency || 'GBP',
      isPublishedOnLanding: courseData.isPublishedOnLanding !== undefined ? Boolean(courseData.isPublishedOnLanding) : true,
      order: courseData.order !== undefined ? Number(courseData.order) : 1,
      introType: (courseData.introType || 'none').toUpperCase(),
      introTitle: courseData.introTitle || null,
      introDescription: courseData.introDescription || null,
      introVideoUrl: courseData.introVideoUrl || null,
      introBunnyVideoId: courseData.introBunnyVideoId || null,
      introDocumentUrl: courseData.introDocumentUrl || null,
      introDocumentName: courseData.introDocumentName || null,
      introDocumentMimeType: courseData.introDocumentMimeType || null,
      introDocumentHtml: courseData.introDocumentHtml || null,
    };

    let createdCourse: Course;

    try {
      const res = await api.post('/courses', payload);
      const bCourse = res.data;
      const courseId = bCourse.id;

      const createdModules: CourseModule[] = [];

      // If modules were constructed in the form, persist each module and its topics to DB
      if (courseData.modules && courseData.modules.length > 0) {
        for (const mod of courseData.modules) {
          try {
            const modRes = await api.post(`/courses/${courseId}/modules`, {
              title: mod.title,
              subtitle: mod.subtitle || null,
              description: mod.description || null,
              duration: mod.duration || '2h 00m',
              durationMinutes: 120,
              cmeCredits: mod.cmeCredits ?? 4,
              status: mod.status === 'draft' ? 'DRAFT' : 'PUBLISHED',
              isFreePreview: Boolean(mod.isFreePreview),
            });
            const bMod = modRes.data;
            const createdTopics: Topic[] = [];

            // Persist topics inside this module
            if (mod.topics && mod.topics.length > 0) {
              for (const top of mod.topics) {
                try {
                  const topRes = await api.post(`/courses/modules/${bMod.id}/topics`, {
                    title: top.title,
                    description: top.description || null,
                    type: top.contentType === 'video' ? 'VIDEO_STREAM' : 'PROTECTED_DOCUMENT',
                    videoUrl: top.videoUrl || null,
                    bunnyVideoId: top.bunnyVideoId || null,
                    content: top.content || null,
                    fileUrl: top.pdfUrl || null,
                    status: top.status === 'draft' ? 'DRAFT' : 'PUBLISHED',
                  });
                  const bTop = topRes.data;
                  createdTopics.push({
                    id: bTop.id,
                    title: bTop.title,
                    description: bTop.description || '',
                    contentType: (bTop.type === 'VIDEO_STREAM' ? 'video' : 'description') as ContentType,
                    content: bTop.content || '',
                    videoUrl: bTop.videoUrl || '',
                    thumbnail: top.thumbnail || '',
                    order: bTop.order || 1,
                    status: bTop.status?.toLowerCase() === 'draft' ? 'draft' : 'published',
                  });
                } catch (topErr) {
                  console.error('Failed to persist topic to DB:', topErr);
                }
              }
            }

            let createdAssignment = mod.assignment;
            if (mod.assignment) {
              try {
                const asgnRes = await api.put(`/courses/modules/${bMod.id}/assignment`, {
                  title: mod.assignment.title,
                  description: mod.assignment.description || null,
                  instructions: mod.assignment.instructions || '',
                  maxScore: mod.assignment.totalMarks || 100,
                  dueDate: mod.assignment.dueDate || null,
                  templateFileName: mod.assignment.templateFileName || null,
                  templateFileUrl: mod.assignment.templateFileUrl || null,
                });
                if (asgnRes?.data) {
                  createdAssignment = {
                    ...mod.assignment,
                    id: asgnRes.data.id,
                    moduleId: bMod.id,
                  };
                }
              } catch (asgnErr) {
                console.error('Failed to persist assignment to DB:', asgnErr);
              }
            }

            createdModules.push({
              id: bMod.id,
              moduleNumber: bMod.order || (createdModules.length + 1),
              title: bMod.title,
              subtitle: bMod.subtitle || '',
              description: bMod.description || '',
              duration: bMod.duration || '2h 00m',
              cmeCredits: bMod.cmeCredits ?? 4,
              order: bMod.order || (createdModules.length + 1),
              status: bMod.status?.toLowerCase() === 'draft' ? 'draft' : 'published',
              topics: createdTopics,
              assignment: createdAssignment,
            });
          } catch (modErr) {
            console.error('Failed to persist module to DB:', modErr);
          }
        }
      }

      createdCourse = {
        ...mapBackendCourseToFrontend(bCourse),
        modules: createdModules,
      };

      const nextCourses = [...courses, createdCourse];
      setCourses(nextCourses);
      if (createdCourse.status === 'published' && createdCourse.isPublishedOnLanding !== false) {
        const nextPub = [...publicCourses.filter((c) => c.id !== createdCourse.id), createdCourse];
        setPublicCourses(nextPub);
        try {
          localStorage.setItem(PUBLIC_COURSES_CACHE_KEY, JSON.stringify(nextPub));
        } catch {}
      }
      return createdCourse;
    } catch (err: any) {
      console.error('API addCourse failed:', err);
      throw err;
    }
  };

  // UPDATE COURSE (persists metadata and optionally syncs modules)
  const updateCourse = async (courseId: string, updatedData: Partial<Course>, syncToBackend: boolean = true): Promise<void> => {
    if (syncToBackend) {
      const payload: any = {};
      if (updatedData.name !== undefined || updatedData.title !== undefined) {
        payload.title = updatedData.name || updatedData.title;
      }
      if (updatedData.shortDescription !== undefined) payload.shortDescription = updatedData.shortDescription;
      if (updatedData.description !== undefined) payload.description = updatedData.description;
      if (updatedData.duration !== undefined) payload.duration = updatedData.duration;
      if (updatedData.thumbnailUrl !== undefined || updatedData.thumbnail !== undefined) {
        payload.thumbnailUrl = updatedData.thumbnailUrl || updatedData.thumbnail;
      }
      if (updatedData.status !== undefined) {
        payload.status = updatedData.status.toUpperCase();
      }
      if (updatedData.fee !== undefined) payload.fee = Number(updatedData.fee);
      if (updatedData.currency !== undefined) payload.currency = updatedData.currency;
      if (updatedData.isPublishedOnLanding !== undefined) payload.isPublishedOnLanding = Boolean(updatedData.isPublishedOnLanding);
      if (updatedData.order !== undefined) payload.order = Number(updatedData.order);
      if (updatedData.introType !== undefined) payload.introType = updatedData.introType.toUpperCase();
      if (updatedData.introTitle !== undefined) payload.introTitle = updatedData.introTitle;
      if (updatedData.introDescription !== undefined) payload.introDescription = updatedData.introDescription;
      if (updatedData.introVideoUrl !== undefined) payload.introVideoUrl = updatedData.introVideoUrl;
      if (updatedData.introBunnyVideoId !== undefined) payload.introBunnyVideoId = updatedData.introBunnyVideoId;
      if (updatedData.introDocumentUrl !== undefined) payload.introDocumentUrl = updatedData.introDocumentUrl;
      if (updatedData.introDocumentName !== undefined) payload.introDocumentName = updatedData.introDocumentName;
      if (updatedData.introDocumentMimeType !== undefined) payload.introDocumentMimeType = updatedData.introDocumentMimeType;
      if (updatedData.introDocumentHtml !== undefined) payload.introDocumentHtml = updatedData.introDocumentHtml;

      try {
        await api.put(`/courses/${courseId}`, payload);
      } catch (e: any) {
        console.error('API updateCourse failed:', e);
        throw e;
      }
    }

    const nextCourses = courses.map((c) => (c.id === courseId ? { ...c, ...updatedData } : c));
    const nextPub = nextCourses.filter((c) => c.status === 'published' && c.isPublishedOnLanding !== false);
    setCourses(nextCourses);
    setPublicCourses(nextPub);
    try {
      if (nextPub.length > 0) {
        localStorage.setItem(PUBLIC_COURSES_CACHE_KEY, JSON.stringify(nextPub));
      } else {
        localStorage.removeItem(PUBLIC_COURSES_CACHE_KEY);
      }
    } catch {}
  };

  // DELETE COURSE
  const deleteCourse = async (courseId: string): Promise<void> => {
    try {
      await api.delete(`/courses/${courseId}`);
    } catch (e) {
      console.error('API deleteCourse failed:', e);
      throw e;
    }
    const nextCourses = courses.filter((c) => c.id !== courseId);
    const nextPub = publicCourses.filter((c) => c.id !== courseId);
    setCourses(nextCourses);
    setPublicCourses(nextPub);
    try {
      if (nextPub.length > 0) {
        localStorage.setItem(PUBLIC_COURSES_CACHE_KEY, JSON.stringify(nextPub));
      } else {
        localStorage.removeItem(PUBLIC_COURSES_CACHE_KEY);
      }
    } catch {}
  };

  // MODULE OPERATIONS
  const addModule = async (
    courseId: string,
    moduleData: { title: string; description: string; subtitle?: string; duration?: string; cmeCredits?: number; status?: 'draft' | 'published' }
  ): Promise<CourseModule> => {
    const payload = {
      title: moduleData.title,
      subtitle: moduleData.subtitle || null,
      description: moduleData.description || null,
      duration: moduleData.duration || '2h 00m',
      durationMinutes: 120,
      cmeCredits: moduleData.cmeCredits ?? 4,
      status: moduleData.status === 'draft' ? 'DRAFT' : 'PUBLISHED',
    };

    let newModule: CourseModule;

    try {
      const res = await api.post(`/courses/${courseId}/modules`, payload);
      const bMod = res.data;
      newModule = {
        id: bMod.id,
        moduleNumber: bMod.order || 1,
        title: bMod.title,
        subtitle: bMod.subtitle || '',
        description: bMod.description || '',
        duration: bMod.duration || '2h 00m',
        cmeCredits: bMod.cmeCredits ?? 4,
        order: bMod.order || 1,
        status: bMod.status?.toLowerCase() === 'draft' ? 'draft' : 'published',
        topics: [],
      };
    } catch (err) {
      console.warn('API addModule failed, falling back to local ID:', err);
      newModule = {
        id: `mod-${Date.now().toString().slice(-4)}`,
        moduleNumber: 1,
        title: moduleData.title,
        subtitle: moduleData.subtitle || '',
        description: moduleData.description,
        duration: moduleData.duration || '2h 00m',
        cmeCredits: moduleData.cmeCredits ?? 4,
        order: 1,
        status: moduleData.status || 'published',
        topics: []
      };
    }

    setCourses((prev) =>
      prev.map((c) => {
        if (c.id === courseId) {
          const newOrder = c.modules.length + 1;
          const finalizedMod = { ...newModule, moduleNumber: newOrder, order: newOrder };
          return {
            ...c,
            modules: [...c.modules, finalizedMod]
          };
        }
        return c;
      })
    );

    return newModule;
  };

  const updateModule = async (
    courseId: string,
    moduleId: string,
    updatedData: Partial<CourseModule>
  ): Promise<void> => {
    const payload: any = {};
    if (updatedData.title !== undefined) payload.title = updatedData.title;
    if (updatedData.subtitle !== undefined) payload.subtitle = updatedData.subtitle;
    if (updatedData.description !== undefined) payload.description = updatedData.description;
    if (updatedData.duration !== undefined) payload.duration = updatedData.duration;
    if (updatedData.cmeCredits !== undefined) payload.cmeCredits = updatedData.cmeCredits;
    if (updatedData.order !== undefined) payload.order = updatedData.order;
    if (updatedData.status !== undefined) payload.status = updatedData.status.toUpperCase();
    if (updatedData.isFreePreview !== undefined) payload.isFreePreview = Boolean(updatedData.isFreePreview);

    try {
      await api.put(`/courses/modules/${moduleId}`, payload);
    } catch (e) {
      console.warn('API updateModule failed:', e);
    }

    setCourses((prev) =>
      prev.map((c) => {
        if (c.id === courseId) {
          const updatedModules = c.modules.map((m) =>
            m.id === moduleId ? { ...m, ...updatedData } : m
          );
          return { ...c, modules: updatedModules };
        }
        return c;
      })
    );
  };

  const deleteModule = async (courseId: string, moduleId: string): Promise<void> => {
    try {
      await api.delete(`/courses/modules/${moduleId}`);
    } catch (e) {
      console.warn('API deleteModule failed:', e);
    }

    setCourses((prev) =>
      prev.map((c) => {
        if (c.id === courseId) {
          const filtered = c.modules.filter((m) => m.id !== moduleId);
          const reindexed = filtered.map((m, idx) => ({
            ...m,
            moduleNumber: idx + 1,
            order: idx + 1
          }));
          return { ...c, modules: reindexed };
        }
        return c;
      })
    );
  };

  const reorderModules = (courseId: string, moduleId: string, direction: 'up' | 'down') => {
    setCourses((prev) =>
      prev.map((c) => {
        if (c.id === courseId) {
          const index = c.modules.findIndex((m) => m.id === moduleId);
          if (index === -1) return c;
          const targetIndex = direction === 'up' ? index - 1 : index + 1;
          if (targetIndex < 0 || targetIndex >= c.modules.length) return c;

          const newModules = [...c.modules];
          const temp = newModules[index];
          newModules[index] = newModules[targetIndex];
          newModules[targetIndex] = temp;

          const reindexed = newModules.map((m, idx) => ({
            ...m,
            moduleNumber: idx + 1,
            order: idx + 1
          }));

          // Sync order to backend in background
          reindexed.forEach((m) => {
            api.put(`/courses/modules/${m.id}`, { order: m.order }).catch(() => {});
          });

          return { ...c, modules: reindexed };
        }
        return c;
      })
    );
  };

  // TOPIC OPERATIONS
  const addTopic = async (
    courseId: string,
    moduleId: string,
    topicData: Omit<Topic, 'id' | 'order' | 'status'> & { status?: 'draft' | 'published' }
  ): Promise<Topic> => {
    const payload = {
      title: topicData.title,
      description: topicData.description || null,
      type: topicData.contentType === 'video' ? 'VIDEO_STREAM' : 'PROTECTED_DOCUMENT',
      videoUrl: topicData.videoUrl || null,
      bunnyVideoId: topicData.bunnyVideoId || (topicData.videoUrl?.match(/embed\/\d+\/([a-zA-Z0-9-]+)/)?.[1]) || null,
      content: topicData.content || null,
      fileUrl: topicData.pdfUrl || null,
      status: topicData.status === 'draft' ? 'DRAFT' : 'PUBLISHED',
    };

    let newTopic: Topic;

    try {
      const res = await api.post(`/courses/modules/${moduleId}/topics`, payload);
      const bRes = res.data;
      newTopic = {
        id: bRes.id,
        title: bRes.title,
        description: bRes.description || '',
        contentType: (bRes.type === 'VIDEO_STREAM' ? 'video' : 'theory') as ContentType,
        content: bRes.content || '',
        pdfUrl: bRes.fileUrl || topicData.pdfUrl || undefined,
        pdfFileName: topicData.pdfFileName || undefined,
        videoUrl: bRes.videoUrl || '',
        bunnyVideoId: bRes.bunnyVideoId || payload.bunnyVideoId || undefined,
        thumbnail: topicData.thumbnail || '',
        order: bRes.order || 1,
        status: bRes.status?.toLowerCase() === 'draft' ? 'draft' : 'published',
      };
    } catch (err) {
      console.warn('API addTopic failed, falling back to local ID:', err);
      newTopic = {
        ...topicData,
        id: `t-${Date.now().toString().slice(-4)}`,
        order: 1,
        status: topicData.status || 'published'
      };
    }

    setCourses((prev) =>
      prev.map((c) => {
        if (c.id === courseId) {
          const updatedModules = c.modules.map((m) => {
            if (m.id === moduleId) {
              const newOrder = m.topics.length + 1;
              const finalizedTopic = { ...newTopic, order: newOrder };
              return {
                ...m,
                topics: [...m.topics, finalizedTopic]
              };
            }
            return m;
          });
          return { ...c, modules: updatedModules };
        }
        return c;
      })
    );

    refreshCourses().catch(() => {});
    return newTopic;
  };

  const updateTopic = async (
    courseId: string,
    moduleId: string,
    topicId: string,
    updatedData: Partial<Topic>
  ): Promise<void> => {
    const payload: any = {};
    if (updatedData.title !== undefined) payload.title = updatedData.title;
    if (updatedData.description !== undefined) payload.description = updatedData.description;
    if (updatedData.contentType !== undefined) {
      payload.type = updatedData.contentType === 'video' ? 'VIDEO_STREAM' : 'PROTECTED_DOCUMENT';
    }
    if (updatedData.videoUrl !== undefined) payload.videoUrl = updatedData.videoUrl;
    if (updatedData.bunnyVideoId !== undefined) {
      payload.bunnyVideoId = updatedData.bunnyVideoId;
    } else if (updatedData.videoUrl) {
      payload.bunnyVideoId = updatedData.videoUrl.match(/embed\/\d+\/([a-zA-Z0-9-]+)/)?.[1] || null;
    }
    if (updatedData.content !== undefined) payload.content = updatedData.content;
    if (updatedData.pdfUrl !== undefined) payload.fileUrl = updatedData.pdfUrl;
    if (updatedData.order !== undefined) payload.order = updatedData.order;
    if (updatedData.status !== undefined) payload.status = updatedData.status.toUpperCase();

    try {
      await api.put(`/courses/topics/${topicId}`, payload);
    } catch (e) {
      console.warn('API updateTopic failed:', e);
    }

    setCourses((prev) =>
      prev.map((c) => {
        if (c.id === courseId) {
          const updatedModules = c.modules.map((m) => {
            if (m.id === moduleId) {
              const updatedTopics = m.topics.map((t) =>
                t.id === topicId ? { ...t, ...updatedData } : t
              );
              return { ...m, topics: updatedTopics };
            }
            return m;
          });
          return { ...c, modules: updatedModules };
        }
        return c;
      })
    );
    refreshCourses().catch(() => {});
  };

  const deleteTopic = async (courseId: string, moduleId: string, topicId: string): Promise<void> => {
    try {
      await api.delete(`/courses/topics/${topicId}`);
    } catch (e) {
      console.warn('API deleteTopic failed:', e);
    }

    setCourses((prev) =>
      prev.map((c) => {
        if (c.id === courseId) {
          const updatedModules = c.modules.map((m) => {
            if (m.id === moduleId) {
              const filtered = m.topics.filter((t) => t.id !== topicId);
              const reindexed = filtered.map((t, idx) => ({ ...t, order: idx + 1 }));
              return { ...m, topics: reindexed };
            }
            return m;
          });
          return { ...c, modules: updatedModules };
        }
        return c;
      })
    );
    refreshCourses().catch(() => {});
  };

  const reorderTopics = (
    courseId: string,
    moduleId: string,
    topicId: string,
    direction: 'up' | 'down'
  ) => {
    setCourses((prev) =>
      prev.map((c) => {
        if (c.id === courseId) {
          const updatedModules = c.modules.map((m) => {
            if (m.id === moduleId) {
              const index = m.topics.findIndex((t) => t.id === topicId);
              if (index === -1) return m;
              const targetIndex = direction === 'up' ? index - 1 : index + 1;
              if (targetIndex < 0 || targetIndex >= m.topics.length) return m;

              const newTopics = [...m.topics];
              const temp = newTopics[index];
              newTopics[index] = newTopics[targetIndex];
              newTopics[targetIndex] = temp;

              const reindexed = newTopics.map((t, idx) => ({ ...t, order: idx + 1 }));

              reindexed.forEach((t) => {
                api.put(`/courses/topics/${t.id}`, { order: t.order }).catch(() => {});
              });

              return { ...m, topics: reindexed };
            }
            return m;
          });
          return { ...c, modules: updatedModules };
        }
        return c;
      })
    );
  };

  // MODULE ASSIGNMENT & TEST OPERATIONS
  const updateModuleAssignment = (
    courseId: string,
    moduleId: string,
    assignmentData: Partial<import('../types/course').ModuleAssignment>
  ) => {
    // Sync with backend if updating assignment content
    if (assignmentData.title || assignmentData.description !== undefined || assignmentData.instructions !== undefined || assignmentData.templateFileUrl !== undefined) {
      api.put(`/courses/modules/${moduleId}/assignment`, {
        title: assignmentData.title,
        description: assignmentData.description || null,
        instructions: assignmentData.instructions || '',
        maxScore: assignmentData.totalMarks,
        dueDate: assignmentData.dueDate || null,
        templateFileName: assignmentData.templateFileName || null,
        templateFileUrl: assignmentData.templateFileUrl || null,
      }).catch((e) => console.warn('Failed to sync assignment to backend:', e));
    }

    setCourses((prev) =>
      prev.map((c) => {
        if (c.id === courseId) {
          const updatedModules = c.modules.map((m) => {
            if (m.id === moduleId) {
              const currentAssignment = m.assignment || {
                id: `asgn-${moduleId}`,
                moduleId,
                title: 'Module Assignment',
                description: '',
                instructions: '',
                totalMarks: 100,
                submissionStatus: 'pending' as const
              };
              return {
                ...m,
                assignment: {
                  ...currentAssignment,
                  ...assignmentData
                }
              };
            }
            return m;
          });
          return { ...c, modules: updatedModules };
        }
        return c;
      })
    );
  };

  const updateModuleTest = (
    courseId: string,
    moduleId: string,
    testData: Partial<import('../types/course').ModuleTest>
  ) => {
    setCourses((prev) =>
      prev.map((c) => {
        if (c.id === courseId) {
          const updatedModules = c.modules.map((m) => {
            if (m.id === moduleId) {
              const currentTest = m.test || {
                id: `test-${moduleId}`,
                moduleId,
                title: 'Module Practice Quiz',
                description: '',
                durationMinutes: 20,
                totalQuestions: 10,
                passingScorePercent: 70,
                unlimitedRetakes: true
              };
              return {
                ...m,
                test: {
                  ...currentTest,
                  ...testData
                }
              };
            }
            return m;
          });
          return { ...c, modules: updatedModules };
        }
        return c;
      })
    );
  };

  // STUDENT PROGRESS OPERATIONS
  const markTopicCompleted = (topicId: string) => {
    setCompletedTopicIds((prev) => ({
      ...prev,
      [topicId]: true
    }));
  };

  const toggleTopicCompletion = (topicId: string) => {
    setCompletedTopicIds((prev) => ({
      ...prev,
      [topicId]: !prev[topicId]
    }));
  };

  const resetAllStudentProgress = () => {
    setCompletedTopicIds({});
    setAssessmentResults({});
    try {
      localStorage.removeItem(TOPICS_LOCAL_STORAGE_KEY);
      localStorage.removeItem('va_lms_completed_topic_ids');
      localStorage.removeItem(ASSESSMENTS_LOCAL_STORAGE_KEY);
    } catch {}
  };

  const saveAssessmentResult = (result: AssessmentResult) => {
    setAssessmentResults((prev) => ({
      ...prev,
      [result.moduleId]: result
    }));
  };

  const getAssessmentResult = (moduleId: string): AssessmentResult | undefined => {
    return assessmentResults[moduleId];
  };

  const isTopicCompleted = (topicId: string): boolean => {
    return Boolean(completedTopicIds[topicId]);
  };

  const isModuleTopicsCompleted = (moduleId: string): boolean => {
    const targetMod = activeCourse.modules.find((m) => m.id === moduleId);
    if (!targetMod || targetMod.topics.length === 0) return false;
    return targetMod.topics.every((t) => Boolean(completedTopicIds[t.id]));
  };

  const isModuleAssessmentCompleted = (moduleId: string): boolean => {
    return Boolean(assessmentResults[moduleId]?.passed);
  };

  const isModuleCompletedByStudent = (moduleId: string): boolean => {
    return isModuleTopicsCompleted(moduleId) && isModuleAssessmentCompleted(moduleId);
  };

  // Rule: Module 1 is unlocked. Module N unlocks ONLY after ALL topics of Module N-1 are completed!
  const isModuleUnlocked = (moduleId: string): boolean => {
    const modules = activeCourse.modules || [];
    const index = modules.findIndex((m) => m.id === moduleId);
    if (index <= 0) return true; // Module 1 is always unlocked

    const prevMod = modules[index - 1];
    if (!prevMod) return true;
    return isModuleTopicsCompleted(prevMod.id);
  };

  // Rule: Inside an unlocked module, Topic 1 is unlocked. Topic N unlocks ONLY after Topic N-1 is completed!
  const isTopicUnlocked = (moduleId: string, topicId: string): boolean => {
    if (!isModuleUnlocked(moduleId)) return false;

    const targetMod = activeCourse.modules.find((m) => m.id === moduleId);
    if (!targetMod) return false;

    const topicIndex = targetMod.topics.findIndex((t) => t.id === topicId);
    if (topicIndex <= 0) return true; // First topic in unlocked module is unlocked

    const prevTopic = targetMod.topics[topicIndex - 1];
    return Boolean(completedTopicIds[prevTopic.id]);
  };

  // Rule: Module Assessment unlocks ONLY after ALL topics in that module are completed and assignment is submitted (if present)!
  const isModuleAssessmentUnlocked = (moduleId: string): boolean => {
    if (!isModuleUnlocked(moduleId)) return false;
    if (!isModuleTopicsCompleted(moduleId)) return false;
    const targetMod = activeCourse.modules.find((m) => m.id === moduleId);
    if (targetMod?.assignment) {
      const status = targetMod.assignment.submissionStatus;
      const isSubmitted = status === 'submitted' || status === 'graded';
      const hasSubmission =
        isSubmitted ||
        assignmentSubmissions.some(
          (s) => (s.topicId === targetMod.assignment?.id || s.topicId === moduleId) && s.status !== 'REJECTED'
        );
      if (!hasSubmission) {
        return false;
      }
    }
    return true;
  };

  const getModuleStatus = (
    moduleId: string
  ): 'locked' | 'in_progress' | 'waiting_for_assessment' | 'completed' => {
    if (!isModuleUnlocked(moduleId)) return 'locked';
    if (!isModuleTopicsCompleted(moduleId)) return 'in_progress';
    if (!isModuleAssessmentCompleted(moduleId)) return 'waiting_for_assessment';
    return 'completed';
  };

  const isCourseCompleted = (): boolean => {
    const modules = activeCourse.modules || [];
    if (modules.length === 0) return false;
    return modules.every((m) => isModuleCompletedByStudent(m.id));
  };

  // ASSIGNMENT SUBMISSIONS IMPLEMENTATION
  const submitAssignment = (
    submissionData: Omit<AssignmentSubmission, 'id' | 'submittedAt' | 'status'>
  ) => {
    setAssignmentSubmissions((prev) => {
      const existingIndex = prev.findIndex(
        (s) => s.topicId === submissionData.topicId && s.studentId === submissionData.studentId
      );
      const now = new Date();
      const formattedDate = `${now.toISOString().split('T')[0]} ${now.toTimeString().slice(0, 5)}`;

      if (existingIndex !== -1) {
        const updated = [...prev];
        updated[existingIndex] = {
          ...updated[existingIndex],
          ...submissionData,
          submittedAt: formattedDate,
          status: 'PENDING',
          adminFeedback: undefined
        };
        return updated;
      }

      const newSubmission: AssignmentSubmission = {
        ...submissionData,
        id: `sub-${Date.now().toString().slice(-4)}`,
        submittedAt: formattedDate,
        status: 'PENDING'
      };
      return [newSubmission, ...prev];
    });
  };

  const updateSubmissionStatus = async (
    submissionId: string,
    status: SubmissionStatus,
    adminFeedback?: string,
    score?: number
  ) => {
    const targetSub = assignmentSubmissions.find((s) => s.id === submissionId);
    if (targetSub) {
      if (status === 'APPROVED') {
        markTopicCompleted(targetSub.topicId);
      } else if (status === 'REJECTED') {
        setCompletedTopicIds((prev) => {
          const next = { ...prev };
          delete next[targetSub.topicId];
          return next;
        });
      }
    }

    setAssignmentSubmissions((prev) =>
      prev.map((s) =>
        s.id === submissionId
          ? {
              ...s,
              status,
              adminFeedback,
              score: score !== undefined ? score : s.score,
              reviewedAt: new Date().toISOString().split('T')[0]
            }
          : s
      )
    );

    try {
      await api.put(`/assignments/submissions/${submissionId}/grade`, {
        status,
        feedback: adminFeedback,
        score,
      });
      await refreshAssignmentSubmissions();
      await refreshCourses();
    } catch (err) {
      console.error('Failed to update submission status on backend:', err);
    }
  };

  const getSubmissionForTopic = (
    topicId: string,
    studentId = 'std-001'
  ): AssignmentSubmission | undefined => {
    return assignmentSubmissions.find(
      (s) => s.topicId === topicId && s.studentId === studentId
    );
  };

  const getPendingSubmissionsCount = (): number => {
    return assignmentSubmissions.filter((s) => s.status === 'PENDING').length;
  };

  return (
    <CourseContext.Provider
      value={{
        courses,
        myCourses,
        availableCourses,
        publicCourses,
        hasEnrolledCourses,
        hasCompletedCourseLearnings,
        activeCourse,
        activeCourseId,
        setActiveCourseId,
        startStripeCheckout,
        isLoading,
        isPublicLoading,
        publicCoursesError,
        refreshCourses,
        getCourse,
        addCourse,
        updateCourse,
        deleteCourse,

        addModule,
        updateModule,
        deleteModule,
        reorderModules,

        addTopic,
        updateTopic,
        deleteTopic,
        reorderTopics,

        updateModuleAssignment,
        updateModuleTest,

        assignmentSubmissions,
        refreshAssignmentSubmissions,
        submitAssignment,
        updateSubmissionStatus,
        getSubmissionForTopic,
        getPendingSubmissionsCount,

        completedTopicIds,
        assessmentResults,
        markTopicCompleted,
        toggleTopicCompletion,
        resetAllStudentProgress,
        saveAssessmentResult,
        getAssessmentResult,
        isTopicCompleted,
        isModuleTopicsCompleted,
        isModuleAssessmentCompleted,
        isModuleCompletedByStudent,
        isModuleUnlocked,
        isTopicUnlocked,
        isModuleAssessmentUnlocked,
        getModuleStatus,
        isCourseCompleted
      }}
    >
      {children}
    </CourseContext.Provider>
  );
};

export const useCourse = () => {
  const context = useContext(CourseContext);
  if (!context) {
    throw new Error('useCourse must be used within a CourseProvider');
  }
  return context;
};

export const useCourses = useCourse;
