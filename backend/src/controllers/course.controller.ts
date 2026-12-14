import { Request, Response } from 'express';
import mammoth from 'mammoth';
import { prisma } from '../config/prisma.js';
import { sendSuccess, sendError } from '../utils/response.js';
import { generateBunnyStreamToken, createBunnyVideo, uploadBunnyVideoBuffer, deleteBunnyVideo, resolveBunnyPullZoneHost, buildBunnyMediaUrls, createBunnyTusUploadSession } from '../services/bunny.service.js';
import { uploadToCloudinary, deleteFromCloudinary } from '../services/cloudinary.service.js';
import { env } from '../config/env.js';
import { CourseStatus, EnrollmentStatus, IntroContentType, Role } from '@prisma/client';
import { cacheGet, cacheSet, cacheDelByPrefix } from '../services/redis.service.js';

export async function invalidateCourseCache(): Promise<void> {
  try {
    await cacheDelByPrefix('cache:course');
  } catch (err: any) {
    console.warn('[Cache Invalidation] Notice:', err?.message || err);
  }
}

/**
 * Basic HTML sanitizer for Mammoth-converted .docx introduction content
 */
function sanitizeExtractedHtml(html: string): string {
  if (!html) return '';
  return html
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son\w+=(["']).*?\1/gi, '')
    .replace(/javascript:/gi, '');
}

/**
 * Resolves the effective free public introduction media for a course.
 * Supports explicit course-level intro (Video or .doc/.docx/.pdf Document)
 * AND preserves backward compatibility for existing courses where Module 1 is marked isFreePreview.
 */
export function resolveCourseIntro(course: any) {
  const modules = (course.modules || []) as any[];
  const hasExplicitVideo = course.introType === IntroContentType.VIDEO && (course.introVideoUrl || course.introBunnyVideoId);
  const hasExplicitDoc = course.introType === IntroContentType.DOCUMENT && (course.introDocumentUrl || course.introDocumentHtml || course.introDescription);

  if (hasExplicitVideo) {
    return {
      introSource: 'explicit' as const,
      introType: 'VIDEO' as const,
      introTitle: course.introTitle || 'Course Introduction',
      introDescription: course.introDescription || course.shortDescription || null,
      introVideoUrl: signBunnyEmbedUrlIfNeeded(course.introVideoUrl, course.introBunnyVideoId),
      introStreamUrl: resolveBunnyHlsStreamUrl(course.introVideoUrl, course.introBunnyVideoId),
      introBunnyVideoId: course.introBunnyVideoId || null,
      introDocumentUrl: null,
      introDocumentName: null,
      introDocumentMimeType: null,
      introDocumentHtml: null,
    };
  }

  if (hasExplicitDoc) {
    return {
      introSource: 'explicit' as const,
      introType: 'DOCUMENT' as const,
      introTitle: course.introTitle || 'Course Introduction',
      introDescription: course.introDescription || course.shortDescription || null,
      introVideoUrl: null,
      introBunnyVideoId: null,
      introDocumentUrl: course.introDocumentUrl || null,
      introDocumentName: course.introDocumentName || null,
      introDocumentMimeType: course.introDocumentMimeType || null,
      introDocumentHtml: course.introDocumentHtml || null,
    };
  }

  // Fallback for courses whose first module itself is marked as free preview (do not alter original modules)
  const previewMod = modules.find((m: any) => Boolean(m.isFreePreview));
  if (previewMod) {
    const resList = previewMod.resources || [];
    const videoRes = resList.find((r: any) => r.type === 'VIDEO_STREAM' && (r.videoUrl || r.bunnyVideoId));
    const docOrTextRes = resList.find((r: any) => r.fileUrl || r.content || r.description);
    const chosenRes = videoRes || docOrTextRes || resList[0];

    if (videoRes) {
      return {
        introSource: 'module_preview' as const,
        introType: 'VIDEO' as const,
        introTitle: previewMod.title || videoRes.title || 'Course Introduction',
        introDescription: previewMod.description || videoRes.description || course.shortDescription || null,
        introVideoUrl: signBunnyEmbedUrlIfNeeded(videoRes.videoUrl, videoRes.bunnyVideoId),
        introStreamUrl: resolveBunnyHlsStreamUrl(videoRes.videoUrl, videoRes.bunnyVideoId),
        introBunnyVideoId: videoRes.bunnyVideoId || null,
        introDocumentUrl: null,
        introDocumentName: null,
        introDocumentMimeType: null,
        introDocumentHtml: null,
      };
    }

    if (chosenRes && (chosenRes.fileUrl || chosenRes.content || chosenRes.description)) {
      return {
        introSource: 'module_preview' as const,
        introType: 'DOCUMENT' as const,
        introTitle: previewMod.title || chosenRes.title || 'Course Introduction',
        introDescription: chosenRes.content || previewMod.description || chosenRes.description || null,
        introVideoUrl: null,
        introBunnyVideoId: null,
        introDocumentUrl: chosenRes.fileUrl || null,
        introDocumentName: chosenRes.fileUrl ? chosenRes.fileUrl.split('/').pop()?.split('?')[0] : null,
        introDocumentMimeType: chosenRes.fileUrl?.toLowerCase().endsWith('.pdf') ? 'application/pdf' : null,
        introDocumentHtml: null,
      };
    }

    return {
      introSource: 'module_preview' as const,
      introType: 'NONE' as const,
      introTitle: previewMod.title || null,
      introDescription: previewMod.description || null,
      introVideoUrl: null,
      introBunnyVideoId: null,
      introDocumentUrl: null,
      introDocumentName: null,
      introDocumentMimeType: null,
      introDocumentHtml: null,
    };
  }

  return {
    introSource: 'none' as const,
    introType: 'NONE' as const,
    introTitle: course.introTitle || null,
    introDescription: course.introDescription || null,
    introVideoUrl: null,
    introBunnyVideoId: null,
    introDocumentUrl: null,
    introDocumentName: null,
    introDocumentMimeType: null,
    introDocumentHtml: null,
  };
}

/**
 * Fetch set of courseIds for which a student holds an ACTIVE or COMPLETED enrollment
 */
export async function getEnrolledCourseIds(userId: string): Promise<Set<string>> {
  const enrollments = await prisma.enrollment.findMany({
    where: {
      userId,
      status: { in: [EnrollmentStatus.ACTIVE, EnrollmentStatus.COMPLETED] },
    },
    select: { courseId: true },
  });
  return new Set(enrollments.map((e) => e.courseId));
}

/**
 * Strips paid resource media URLs/content for un-enrolled callers while preserving
 * free course introduction media and locked syllabus outline.
 */
function redactPaidModulesForUnenrolled(modules: any[]) {
  return (modules || []).map((m: any) => {
    const isModPreview = Boolean(m.isFreePreview);
    return {
      ...m,
      isLocked: !isModPreview,
      assignments: [],
      resources: (m.resources || []).map((r: any) =>
        isModPreview
          ? {
              ...r,
              description: r.description || r.content || null,
              content: r.content || r.description || null,
              videoUrl: signBunnyEmbedUrlIfNeeded(r.videoUrl, r.bunnyVideoId),
              isLocked: false,
            }
          : {
              id: r.id,
              moduleId: r.moduleId,
              title: r.title,
              description: r.description ? String(r.description).slice(0, 160) : null,
              type: r.type,
              durationSeconds: r.durationSeconds,
              order: r.order,
              status: r.status,
              isLocked: true,
              videoUrl: null,
              bunnyVideoId: null,
              fileUrl: null,
              content: null,
            }
      ),
    };
  });
}

export function resolveBunnyHlsStreamUrl(url: string | null | undefined, videoId?: string | null): string | null {
  if (url?.includes('abdaf5ab-4983-4101-927d-35d02d2f44d4') || videoId === 'abdaf5ab-4983-4101-927d-35d02d2f44d4') {
    return null;
  }

  const embedMatch = url?.match(/embed\/\d+\/([a-zA-Z0-9-]+)/);
  const cdnMatch = url?.match(/b-cdn\.net\/([a-zA-Z0-9-]+)\/playlist\.m3u8/i);
  const resolvedId = embedMatch?.[1] || cdnMatch?.[1] || videoId || null;
  if (!resolvedId || resolvedId.startsWith('pmct-')) {
    return null;
  }

  try {
    return generateBunnyStreamToken(resolvedId, 365 * 24 * 3600).streamUrl;
  } catch (err) {
    console.warn('Failed to resolve Bunny HLS stream URL:', err);
    return null;
  }
}

export function signBunnyEmbedUrlIfNeeded(url: string | null | undefined, videoId?: string | null): string {
  // If a topic has a known dummy/broken Bunny ID, fallback to sample autopsy video
  if (url?.includes('abdaf5ab-4983-4101-927d-35d02d2f44d4') || videoId === 'abdaf5ab-4983-4101-927d-35d02d2f44d4') {
    return '/autopsy.mp4';
  }

  const effectiveUrl = url || (videoId && !videoId.startsWith('pmct-') ? `https://iframe.mediadelivery.net/embed/${env.BUNNY_STREAM_LIBRARY_ID || '764331'}/${videoId}` : (videoId?.startsWith('pmct-') ? '/autopsy.mp4' : ''));
  if (!effectiveUrl) return url || '';

  if (effectiveUrl.includes('iframe.mediadelivery.net')) {
    const expiresMatch = effectiveUrl.match(/[?&]expires=(\d+)/);
    const isMissingOrExpiring =
      !effectiveUrl.includes('token=') ||
      !expiresMatch ||
      Number(expiresMatch[1]) <= Math.floor(Date.now() / 1000) + 60;

    if (isMissingOrExpiring) {
      const match = effectiveUrl.match(/embed\/\d+\/([a-zA-Z0-9-]+)/);
      const id = match ? match[1] : videoId;
      if (id && !id.startsWith('pmct-')) {
        try {
          const streamToken = generateBunnyStreamToken(id, 365 * 24 * 3600);
          return streamToken.embedUrl;
        } catch (err) {
          console.warn('Failed to sign Bunny embed URL:', err);
        }
      }
    }
  }
  return effectiveUrl;
}

export async function getAllCourses(req: Request, res: Response): Promise<void> {
  try {
    const user = (req as any).user;
    if (!user) {
      sendError(res, 'Authentication required. Please log in.', 401);
      return;
    }
    const userRole = user.role;
    const isAdmin = userRole === Role.ADMIN;

    const cacheKey = `cache:course:list:${isAdmin ? 'admin' : 'published'}`;
    let courses = await cacheGet<any[]>(cacheKey);

    if (!courses || !Array.isArray(courses) || courses.length === 0) {
      courses = await prisma.course.findMany({
        where: isAdmin ? {} : { status: CourseStatus.PUBLISHED },
        orderBy: { order: 'asc' },
        include: {
          modules: {
            orderBy: { order: 'asc' },
            include: {
              resources: {
                orderBy: { order: 'asc' },
              },
              assignments: true,
            },
          },
        },
      });
      if (courses && Array.isArray(courses) && courses.length > 0) {
        await cacheSet(cacheKey, courses, 3600);
      }
    }

    const userId = (req as any).user?.userId;
    const enrolledIds = !isAdmin && userId ? await getEnrolledCourseIds(userId) : new Set<string>();
    const userSubmissions = userId
      ? await prisma.submission.findMany({
          where: { userId },
          orderBy: { submittedAt: 'desc' },
        })
      : [];
    const subMap = new Map<string, any>(userSubmissions.map((s) => [s.assignmentId, s]));

    const mappedCourses = (courses as any[]).map((c: any) => {
      const isEnrolled = isAdmin || enrolledIds.has(c.id);
      const resolvedIntro = resolveCourseIntro(c);

      if (!isEnrolled) {
        return {
          ...c,
          ...resolvedIntro,
          isEnrolled: false,
          modules: redactPaidModulesForUnenrolled(c.modules || []),
        };
      }

      return {
        ...c,
        ...resolvedIntro,
        isEnrolled: true,
        modules: ((c.modules || []) as any[]).map((m: any) => ({
          ...m,
          isLocked: false,
          resources: ((m.resources || []) as any[]).map((r: any) => ({
            ...r,
            description: r.description || r.content || null,
            content: r.content || r.description || null,
            videoUrl: signBunnyEmbedUrlIfNeeded(r.videoUrl, r.bunnyVideoId),
            streamUrl: resolveBunnyHlsStreamUrl(r.videoUrl, r.bunnyVideoId),
            isLocked: false,
          })),
          assignments: ((m as any).assignments || []).map((asgn: any) => {
            const userSub = subMap.get(asgn.id);
            return {
              ...asgn,
              submissionStatus: userSub
                ? userSub.status === 'GRADED'
                  ? 'graded'
                  : userSub.status === 'RESUBMISSION_REQUESTED'
                  ? 'rejected'
                  : 'submitted'
                : 'pending',
              submittedFileUrl: userSub?.fileUrl || null,
              submittedFileName: userSub
                ? (() => {
                    const raw = (userSub.fileUrl.split('/').pop()?.split('?')[0] || '').replace(/^[a-f0-9-]+_\d+_/, '');
                    return raw.toLowerCase().endsWith('.pdf') ? raw : `${raw}.pdf`;
                  })()
                : null,
              submittedAt: userSub?.submittedAt ? new Date(userSub.submittedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) : null,
              score: userSub?.score ?? null,
              feedback: userSub?.feedback ?? null,
              studentResponseText: (userSub as any)?.responseText ?? null,
            };
          }),
        })),
      };
    });

    sendSuccess(res, mappedCourses, 'Courses retrieved successfully');
  } catch (error: any) {
    sendError(res, error.message || 'Failed to fetch courses', 500);
  }
}

export async function getCourseById(req: Request, res: Response): Promise<void> {
  try {
    const user = (req as any).user;
    if (!user) {
      sendError(res, 'Authentication required. Please log in.', 401);
      return;
    }
    const courseId = req.params.id as string;
    const userId = user.userId;
    const userRole = user.role;
    const isAdmin = userRole === Role.ADMIN;

    const cacheKey = `cache:course:detail:${courseId}`;
    let course = await cacheGet<any>(cacheKey);

    if (!course) {
      course = await prisma.course.findUnique({
        where: { id: courseId },
        include: {
          modules: {
            orderBy: { order: 'asc' },
            include: {
              resources: {
                orderBy: { order: 'asc' },
              },
              assignments: true,
            },
          },
        },
      });
      if (course) {
        await cacheSet(cacheKey, course, 3600);
      }
    }

    if (!course) {
      sendError(res, 'Course not found', 404);
      return;
    }

    if (!isAdmin && course.status !== CourseStatus.PUBLISHED) {
      sendError(res, 'Course is not published', 403);
      return;
    }

    const enrolledIds = !isAdmin && userId ? await getEnrolledCourseIds(userId) : new Set<string>();
    const isEnrolled = isAdmin || enrolledIds.has(courseId);
    const resolvedIntro = resolveCourseIntro(course);

    if (!isEnrolled) {
      sendSuccess(
        res,
        {
          ...course,
          ...resolvedIntro,
          isEnrolled: false,
          modules: redactPaidModulesForUnenrolled((course as any).modules || []),
        },
        'Course details retrieved (preview only)'
      );
      return;
    }

    // If student is logged in, attach progress and sequential locking status
    let userProgress: Record<string, { isCompleted: boolean; lastVideoTimestamp: number }> = {};
    if (userId) {
      const progressRecords = await prisma.courseProgress.findMany({
        where: { userId },
      });
      progressRecords.forEach((pr) => {
        userProgress[pr.moduleId] = {
          isCompleted: pr.isCompleted,
          lastVideoTimestamp: pr.lastVideoTimestamp,
        };
      });
    }

    const userSubmissions = userId
      ? await prisma.submission.findMany({
          where: { userId },
          orderBy: { submittedAt: 'desc' },
        })
      : [];
    const subMap = new Map<string, any>(userSubmissions.map((s) => [s.assignmentId, s]));

    let previousModuleCompleted = true;
    const modulesWithLockStatus = (((course as any).modules || []) as any[]).map((mod: any, index: number) => {
      const progress = userProgress[mod.id] || { isCompleted: false, lastVideoTimestamp: 0 };
      const isLocked = isAdmin ? false : (index === 0 ? false : !previousModuleCompleted);
      
      // Update completion tracker for next iteration
      if (!progress.isCompleted) {
        previousModuleCompleted = false;
      }

      return {
        ...mod,
        resources: ((mod.resources || []) as any[]).map((r: any) => ({
          ...r,
          description: r.description || r.content || null,
          content: r.content || r.description || null,
          videoUrl: signBunnyEmbedUrlIfNeeded(r.videoUrl, r.bunnyVideoId),
          streamUrl: resolveBunnyHlsStreamUrl(r.videoUrl, r.bunnyVideoId),
        })),
        isCompleted: progress.isCompleted,
        lastVideoTimestamp: progress.lastVideoTimestamp,
        isLocked,
        assignments: ((mod as any).assignments || []).map((asgn: any) => {
          const userSub = subMap.get(asgn.id);
          return {
            ...asgn,
            submissionStatus: userSub
              ? userSub.status === 'GRADED'
                ? 'graded'
                : userSub.status === 'RESUBMISSION_REQUESTED'
                ? 'rejected'
                : 'submitted'
              : 'pending',
            submittedFileUrl: userSub?.fileUrl || null,
            submittedFileName: userSub ? (userSub.fileUrl.split('/').pop()?.split('?')[0] || '').replace(/^[a-f0-9-]+_\d+_/, '') : null,
            submittedAt: userSub?.submittedAt ? new Date(userSub.submittedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) : null,
            score: userSub?.score ?? null,
            feedback: userSub?.feedback ?? null,
            studentResponseText: (userSub as any)?.responseText ?? null,
          };
        }),
      };
    });

    sendSuccess(
      res,
      {
        ...course,
        ...resolvedIntro,
        isEnrolled: true,
        modules: modulesWithLockStatus,
      },
      'Course details retrieved'
    );
  } catch (error: any) {
    sendError(res, error.message || 'Failed to fetch course', 500);
  }
}

// Helper validation functions: enforce direct application upload only (no external links)
function isDisallowedExternalVideoLink(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim().toLowerCase();
  if (!trimmed) return false;

  // Allowed: Bunny Stream embeds / pull zone, local static files, data URIs
  const isBunny = trimmed.includes('iframe.mediadelivery.net') || trimmed.includes('.b-cdn.net');
  const isLocalOrInternal = trimmed.startsWith('/') || trimmed.startsWith('data:video');
  if (isBunny || isLocalOrInternal) {
    return false;
  }

  // If it starts with http:// or https:// and is not Bunny, it is an external link
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return true;
  }

  return false;
}

function isDisallowedExternalThumbnailLink(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim().toLowerCase();
  if (!trimmed) return false;

  // Allowed: Cloudinary uploads, local static files, data URIs
  const isCloudinary = trimmed.includes('cloudinary.com');
  const isLocalOrInternal = trimmed.startsWith('/') || trimmed.startsWith('data:image');
  if (isCloudinary || isLocalOrInternal) {
    return false;
  }

  // If it starts with http:// or https:// and is not Cloudinary, it is an external link
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return true;
  }

  return false;
}

export async function createCourse(req: Request, res: Response): Promise<void> {
  try {
    const {
      title,
      shortDescription,
      description,
      duration,
      thumbnailUrl,
      status,
      fee,
      currency,
      isPublishedOnLanding,
      order,
      introType,
      introTitle,
      introDescription,
      introVideoUrl,
      introBunnyVideoId,
      introDocumentUrl,
      introDocumentName,
      introDocumentMimeType,
      introDocumentHtml,
    } = req.body;

    if (!title || !description) {
      sendError(res, 'Course title and description are required', 400);
      return;
    }

    if (thumbnailUrl && isDisallowedExternalThumbnailLink(thumbnailUrl)) {
      sendError(res, 'Direct linking to external images is not permitted. Please upload the course thumbnail directly through the application.', 400);
      return;
    }

    if (introVideoUrl && isDisallowedExternalVideoLink(introVideoUrl)) {
      sendError(res, 'Direct linking to external video platforms is not permitted. Please upload the introduction video directly through the application.', 400);
      return;
    }

    const normalizedIntroType =
      introType === 'VIDEO' || introType === 'video'
        ? IntroContentType.VIDEO
        : introType === 'DOCUMENT' || introType === 'document'
        ? IntroContentType.DOCUMENT
        : IntroContentType.NONE;

    const effectiveIntroBunnyId =
      introBunnyVideoId || (introVideoUrl?.match(/embed\/\d+\/([a-zA-Z0-9-]+)/)?.[1]) || null;
    const signedIntroVideoUrl =
      normalizedIntroType === IntroContentType.VIDEO && introVideoUrl
        ? signBunnyEmbedUrlIfNeeded(introVideoUrl, effectiveIntroBunnyId)
        : null;

    const courseCount = await prisma.course.count();
    const newCourse = await prisma.course.create({
      data: {
        title,
        shortDescription: shortDescription || null,
        description,
        duration: duration || '40Hrs',
        thumbnailUrl: thumbnailUrl || null,
        status: status === 'DRAFT' ? CourseStatus.DRAFT : CourseStatus.PUBLISHED,
        fee: fee !== undefined && !isNaN(Number(fee)) ? Number(fee) : 750.0,
        currency: currency || 'GBP',
        isPublishedOnLanding: isPublishedOnLanding !== undefined ? Boolean(isPublishedOnLanding) : true,
        order: order !== undefined && !isNaN(Number(order)) ? Number(order) : courseCount + 1,
        introType: normalizedIntroType,
        introTitle: introTitle || null,
        introDescription: introDescription || null,
        introVideoUrl: signedIntroVideoUrl,
        introBunnyVideoId: normalizedIntroType === IntroContentType.VIDEO ? effectiveIntroBunnyId : null,
        introDocumentUrl: normalizedIntroType === IntroContentType.DOCUMENT ? (introDocumentUrl || null) : null,
        introDocumentName: normalizedIntroType === IntroContentType.DOCUMENT ? (introDocumentName || null) : null,
        introDocumentMimeType: normalizedIntroType === IntroContentType.DOCUMENT ? (introDocumentMimeType || null) : null,
        introDocumentHtml:
          normalizedIntroType === IntroContentType.DOCUMENT && introDocumentHtml
            ? sanitizeExtractedHtml(introDocumentHtml)
            : null,
      },
      include: {
        modules: true,
      },
    });

    await invalidateCourseCache();
    sendSuccess(res, newCourse, 'Course created successfully', 201);
  } catch (error: any) {
    sendError(res, error.message || 'Failed to create course', 500);
  }
}

export async function updateCourse(req: Request, res: Response): Promise<void> {
  try {
    const courseId = req.params.id as string;
    const {
      title,
      shortDescription,
      description,
      duration,
      thumbnailUrl,
      status,
      fee,
      currency,
      isPublishedOnLanding,
      order,
      introType,
      introTitle,
      introDescription,
      introVideoUrl,
      introBunnyVideoId,
      introDocumentUrl,
      introDocumentName,
      introDocumentMimeType,
      introDocumentHtml,
    } = req.body;

    const existing = await prisma.course.findUnique({ where: { id: courseId } });
    if (!existing) {
      sendError(res, 'Course not found', 404);
      return;
    }

    if (thumbnailUrl && isDisallowedExternalThumbnailLink(thumbnailUrl)) {
      sendError(res, 'Direct linking to external images is not permitted. Please upload the course thumbnail directly through the application.', 400);
      return;
    }

    if (introVideoUrl && isDisallowedExternalVideoLink(introVideoUrl)) {
      sendError(res, 'Direct linking to external video platforms is not permitted. Please upload the introduction video directly through the application.', 400);
      return;
    }

    const normalizedIntroType =
      introType !== undefined
        ? introType === 'VIDEO' || introType === 'video'
          ? IntroContentType.VIDEO
          : introType === 'DOCUMENT' || introType === 'document'
          ? IntroContentType.DOCUMENT
          : IntroContentType.NONE
        : undefined;

    const effectiveIntroBunnyId =
      introBunnyVideoId !== undefined
        ? introBunnyVideoId
        : introVideoUrl?.match(/embed\/\d+\/([a-zA-Z0-9-]+)/)?.[1] || existing.introBunnyVideoId;

    const signedIntroVideoUrl =
      introVideoUrl !== undefined
        ? introVideoUrl
          ? signBunnyEmbedUrlIfNeeded(introVideoUrl, effectiveIntroBunnyId)
          : null
        : undefined;

    const updated = await prisma.course.update({
      where: { id: courseId },
      data: {
        ...(title && { title }),
        ...(shortDescription !== undefined && { shortDescription }),
        ...(description && { description }),
        ...(duration !== undefined && { duration }),
        ...(thumbnailUrl !== undefined && { thumbnailUrl }),
        ...(status && { status }),
        ...(fee !== undefined && !isNaN(Number(fee)) && { fee: Number(fee) }),
        ...(currency !== undefined && { currency }),
        ...(isPublishedOnLanding !== undefined && { isPublishedOnLanding: Boolean(isPublishedOnLanding) }),
        ...(order !== undefined && !isNaN(Number(order)) && { order: Number(order) }),
        ...(normalizedIntroType !== undefined && { introType: normalizedIntroType }),
        ...(introTitle !== undefined && { introTitle }),
        ...(introDescription !== undefined && { introDescription }),
        ...(signedIntroVideoUrl !== undefined && { introVideoUrl: signedIntroVideoUrl }),
        ...(effectiveIntroBunnyId !== undefined && { introBunnyVideoId: effectiveIntroBunnyId }),
        ...(introDocumentUrl !== undefined && { introDocumentUrl }),
        ...(introDocumentName !== undefined && { introDocumentName }),
        ...(introDocumentMimeType !== undefined && { introDocumentMimeType }),
        ...(introDocumentHtml !== undefined && {
          introDocumentHtml: introDocumentHtml ? sanitizeExtractedHtml(introDocumentHtml) : null,
        }),
      },
    });

    await invalidateCourseCache();
    sendSuccess(res, updated, 'Course updated successfully');
  } catch (error: any) {
    sendError(res, error.message || 'Failed to update course', 500);
  }
}

export async function deleteCourse(req: Request, res: Response): Promise<void> {
  try {
    const courseId = req.params.id as string;
    await prisma.course.delete({ where: { id: courseId } });
    await invalidateCourseCache();
    sendSuccess(res, { deleted: true }, 'Course deleted successfully');
  } catch (error: any) {
    sendError(res, error.message || 'Failed to delete course', 500);
  }
}

// ==========================================
// Module Operations
// ==========================================

export async function createModule(req: Request, res: Response): Promise<void> {
  try {
    const courseId = req.params.courseId as string;
    const { title, subtitle, description, duration, durationMinutes, cmeCredits, status, isFreePreview } = req.body;

    if (!title) {
      sendError(res, 'Module title is required', 400);
      return;
    }

    const moduleCount = await prisma.module.count({ where: { courseId } });
    const newModule = await prisma.module.create({
      data: {
        courseId,
        title,
        subtitle: subtitle || null,
        description: description || null,
        duration: duration || '2h 00m',
        durationMinutes: durationMinutes || 120,
        cmeCredits: cmeCredits || 4,
        order: moduleCount + 1,
        status: status === 'DRAFT' ? CourseStatus.DRAFT : CourseStatus.PUBLISHED,
        ...(isFreePreview !== undefined && { isFreePreview: Boolean(isFreePreview) }),
      },
      include: {
        resources: true,
      },
    });

    await invalidateCourseCache();
    sendSuccess(res, newModule, 'Module created successfully', 201);
  } catch (error: any) {
    sendError(res, error.message || 'Failed to create module', 500);
  }
}

export async function updateModule(req: Request, res: Response): Promise<void> {
  try {
    const moduleId = req.params.moduleId as string;
    const { title, subtitle, description, duration, durationMinutes, cmeCredits, status, order, isFreePreview } = req.body;

    const existing = await prisma.module.findUnique({ where: { id: moduleId } });
    if (!existing) {
      sendError(res, 'Module not found', 404);
      return;
    }

    const updated = await prisma.module.update({
      where: { id: moduleId },
      data: {
        ...(title && { title }),
        ...(subtitle !== undefined && { subtitle }),
        ...(description !== undefined && { description }),
        ...(duration !== undefined && { duration }),
        ...(durationMinutes !== undefined && { durationMinutes: Number(durationMinutes) }),
        ...(cmeCredits !== undefined && { cmeCredits: Number(cmeCredits) }),
        ...(status && { status }),
        ...(order !== undefined && { order: Number(order) }),
        ...(isFreePreview !== undefined && { isFreePreview: Boolean(isFreePreview) }),
      },
    });

    await invalidateCourseCache();
    sendSuccess(res, updated, 'Module updated successfully');
  } catch (error: any) {
    sendError(res, error.message || 'Failed to update module', 500);
  }
}

export async function deleteModule(req: Request, res: Response): Promise<void> {
  try {
    const moduleId = req.params.moduleId as string;
    await prisma.module.delete({ where: { id: moduleId } });
    await invalidateCourseCache();
    sendSuccess(res, { deleted: true }, 'Module deleted successfully');
  } catch (error: any) {
    sendError(res, error.message || 'Failed to delete module', 500);
  }
}

// ==========================================
// Topic / Resource Operations
// ==========================================

export async function createTopic(req: Request, res: Response): Promise<void> {
  try {
    const moduleId = req.params.moduleId as string;
    const { title, description, type, bunnyVideoId, videoUrl, content, durationSeconds, isDownloadable, status, fileUrl, thumbnail, thumbnailUrl } = req.body;

    if (!title) {
      sendError(res, 'Topic title is required', 400);
      return;
    }

    if (type === 'DOWNLOADABLE_BRIEF' || type === 'assignment') {
      sendError(res, 'Assignment content type is not supported for topics. Use Assignment Creation for module assignments.', 400);
      return;
    }

    if (videoUrl && isDisallowedExternalVideoLink(videoUrl)) {
      sendError(res, 'Direct linking to external video platforms (e.g. YouTube, Vimeo, Google Drive, Dropbox) is not permitted. Please upload the video file directly through the application.', 400);
      return;
    }

    const topicThumb = thumbnail || thumbnailUrl;
    if (topicThumb && isDisallowedExternalThumbnailLink(topicThumb)) {
      sendError(res, 'Direct linking to external thumbnail images is not permitted. Please upload the thumbnail image directly through the application.', 400);
      return;
    }

    const effectiveVideoId = bunnyVideoId || (videoUrl?.match(/embed\/\d+\/([a-zA-Z0-9-]+)/)?.[1]) || null;
    const signedVideoUrl = videoUrl ? signBunnyEmbedUrlIfNeeded(videoUrl, effectiveVideoId) : null;

    const count = await prisma.resource.count({ where: { moduleId } });
    const newTopic = await prisma.resource.create({
      data: {
        moduleId,
        title,
        description: description || content || null,
        type: type || 'VIDEO_STREAM',
        bunnyVideoId: effectiveVideoId,
        videoUrl: signedVideoUrl,
        content: content || description || null,
        fileUrl: fileUrl || null,
        durationSeconds: durationSeconds ? Number(durationSeconds) : null,
        isDownloadable: Boolean(isDownloadable),
        order: count + 1,
        status: status === 'DRAFT' ? CourseStatus.DRAFT : CourseStatus.PUBLISHED,
      },
    });

    await invalidateCourseCache();
    sendSuccess(res, {
      ...newTopic,
      videoUrl: signBunnyEmbedUrlIfNeeded(newTopic.videoUrl, newTopic.bunnyVideoId),
    }, 'Topic created successfully', 201);
  } catch (error: any) {
    sendError(res, error.message || 'Failed to create topic', 500);
  }
}

export async function updateTopic(req: Request, res: Response): Promise<void> {
  try {
    const topicId = req.params.topicId as string;
    const { title, description, type, bunnyVideoId, videoUrl, content, durationSeconds, isDownloadable, status, order, fileUrl, thumbnail, thumbnailUrl } = req.body;

    const existing = await prisma.resource.findUnique({ where: { id: topicId } });
    if (!existing) {
      sendError(res, 'Topic not found', 404);
      return;
    }

    if (videoUrl && isDisallowedExternalVideoLink(videoUrl)) {
      sendError(res, 'Direct linking to external video platforms (e.g. YouTube, Vimeo, Google Drive, Dropbox) is not permitted. Please upload the video file directly through the application.', 400);
      return;
    }

    const topicThumb = thumbnail || thumbnailUrl;
    if (topicThumb && isDisallowedExternalThumbnailLink(topicThumb)) {
      sendError(res, 'Direct linking to external thumbnail images is not permitted. Please upload the thumbnail image directly through the application.', 400);
      return;
    }

    const effectiveVideoId = bunnyVideoId !== undefined ? bunnyVideoId : (videoUrl?.match(/embed\/\d+\/([a-zA-Z0-9-]+)/)?.[1] || existing.bunnyVideoId);
    const signedVideoUrl = videoUrl !== undefined ? (videoUrl ? signBunnyEmbedUrlIfNeeded(videoUrl, effectiveVideoId) : null) : undefined;

    const updated = await prisma.resource.update({
      where: { id: topicId },
      data: {
        ...(title && { title }),
        ...(description !== undefined && { description: description || content || null }),
        ...(type && { type }),
        ...(effectiveVideoId !== undefined && { bunnyVideoId: effectiveVideoId }),
        ...(signedVideoUrl !== undefined && { videoUrl: signedVideoUrl }),
        ...(content !== undefined && { content: content || description || null }),
        ...(fileUrl !== undefined && { fileUrl }),
        ...(durationSeconds !== undefined && { durationSeconds: Number(durationSeconds) }),
        ...(isDownloadable !== undefined && { isDownloadable: Boolean(isDownloadable) }),
        ...(status && { status }),
        ...(order !== undefined && { order: Number(order) }),
      },
    });

    await invalidateCourseCache();
    sendSuccess(res, {
      ...updated,
      videoUrl: signBunnyEmbedUrlIfNeeded(updated.videoUrl, updated.bunnyVideoId),
    }, 'Topic updated successfully');
  } catch (error: any) {
    sendError(res, error.message || 'Failed to update topic', 500);
  }
}

export async function deleteTopic(req: Request, res: Response): Promise<void> {
  try {
    const topicId = req.params.topicId as string;
    await prisma.resource.delete({ where: { id: topicId } });
    await invalidateCourseCache();
    sendSuccess(res, { deleted: true }, 'Topic deleted successfully');
  } catch (error: any) {
    sendError(res, error.message || 'Failed to delete topic', 500);
  }
}

// ==========================================
// Student Video Token & Progress Tracking
// ==========================================

export async function getVideoStreamToken(req: Request, res: Response): Promise<void> {
  try {
    const moduleId = req.params.moduleId as string;
    const user = (req as any).user;
    const isAdmin = user?.role === Role.ADMIN;

    const targetModule = await prisma.module.findUnique({
      where: { id: moduleId },
      include: {
        course: {
          include: {
            modules: {
              orderBy: { order: 'asc' },
            },
          },
        },
        resources: {
          where: { type: 'VIDEO_STREAM' },
          orderBy: { order: 'asc' },
        },
      },
    });

    if (!targetModule) {
      sendError(res, 'Module not found', 404);
      return;
    }

    // Enforce paid enrollment gating unless admin or module is marked free intro preview
    if (!isAdmin && !targetModule.isFreePreview) {
      const enrolledIds = await getEnrolledCourseIds(user.userId);
      if (!enrolledIds.has(targetModule.courseId)) {
        sendError(res, 'Enrollment and tuition payment required to access paid module content.', 403);
        return;
      }
    }

    // Enforce sequential gating if student (on paid modules)
    if (!isAdmin && !targetModule.isFreePreview && targetModule.order > 1) {
      const priorModules = targetModule.course.modules.filter((m) => m.order < targetModule.order);
      const priorModuleIds = priorModules.map((m) => m.id);

      const completedCount = await prisma.courseProgress.count({
        where: {
          userId: user.userId,
          moduleId: { in: priorModuleIds },
          isCompleted: true,
        },
      });

      if (completedCount < priorModules.length) {
        sendError(res, 'Module is locked. Prior modules must be completed sequentially.', 403);
        return;
      }
    }

    const videoResource = targetModule.resources[0];
    const videoId = videoResource?.bunnyVideoId || 'sample-pmct-video';

    // Generate signed Bunny DRM token valid for 2 hours
    const streamToken = generateBunnyStreamToken(videoId, 7200);

    sendSuccess(
      res,
      {
        videoId,
        streamUrl: streamToken.streamUrl,
        embedUrl: streamToken.embedUrl,
        expiresAt: streamToken.expiresAt,
        token: streamToken.token,
      },
      'Signed DRM stream token generated'
    );
  } catch (error: any) {
    sendError(res, error.message || 'Failed to generate video stream token', 500);
  }
}

export async function updateProgress(req: Request, res: Response): Promise<void> {
  try {
    const moduleId = req.params.moduleId as string;
    const userId = (req as any).user.userId;
    const { lastVideoTimestamp, isCompleted } = req.body;

    const progress = await prisma.courseProgress.upsert({
      where: {
        userId_moduleId: {
          userId,
          moduleId,
        },
      },
      update: {
        ...(lastVideoTimestamp !== undefined && { lastVideoTimestamp: Number(lastVideoTimestamp) }),
        ...(isCompleted !== undefined && {
          isCompleted: Boolean(isCompleted),
          completedAt: isCompleted ? new Date() : null,
        }),
        lastAccessedAt: new Date(),
      },
      create: {
        userId,
        moduleId,
        lastVideoTimestamp: lastVideoTimestamp ? Number(lastVideoTimestamp) : 0,
        isCompleted: Boolean(isCompleted),
        completedAt: isCompleted ? new Date() : null,
      },
    });

    sendSuccess(res, progress, 'Progress updated successfully');
  } catch (error: any) {
    sendError(res, error.message || 'Failed to update progress', 500);
  }
}

export async function uploadCourseMediaHandler(req: Request, res: Response): Promise<void> {
  // Prevent socket timeout during large video uploads (30 minutes)
  req.setTimeout(30 * 60 * 1000);
  res.setTimeout(30 * 60 * 1000);

  try {
    if (!req.file) {
      sendError(res, 'No media file provided for upload', 400);
      return;
    }

    const ext = req.file.originalname?.split('.').pop()?.toLowerCase() || '';
    const isVideo = req.file.mimetype.startsWith('video/');
    const isPdf = req.file.mimetype === 'application/pdf' || ext === 'pdf';
    const isWordDoc =
      req.file.mimetype === 'application/msword' ||
      req.file.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      ext === 'doc' ||
      ext === 'docx';

    if (isVideo) {
      // 1. VIDEOS ARE UPLOADED TO SECURE STREAMING STORAGE
      console.log(`[Media Upload] Uploading video to streaming storage: ${req.file.originalname} (${(req.file.size / 1024 / 1024).toFixed(2)} MB)...`);

      const videoTitle = req.file.originalname.replace(/\.[^/.]+$/, '');
      let bunnyGuid: string | null = null;

      try {
        bunnyGuid = await createBunnyVideo(videoTitle);
        await uploadBunnyVideoBuffer(bunnyGuid, req.file.buffer);

        const { embedUrl, streamUrl } = buildBunnyMediaUrls(bunnyGuid);

        console.log(`[Media Upload] Video successfully uploaded to secure storage! GUID: ${bunnyGuid}`);

        sendSuccess(
          res,
          {
            url: embedUrl,
            streamUrl,
            bunnyVideoId: bunnyGuid,
            provider: 'bunny',
            fileName: req.file.originalname,
            mimeType: req.file.mimetype,
            size: req.file.size,
          },
          'Video uploaded successfully'
        );
      } catch (uploadErr: any) {
        if (bunnyGuid) {
          try {
            await deleteBunnyVideo(bunnyGuid);
          } catch (delErr) {
            console.warn('[Media Upload] Could not clean up failed video GUID:', bunnyGuid);
          }
        }
        throw uploadErr;
      }
    } else if (isPdf || isWordDoc) {
      const sanitizedName = req.file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_');
      const fileName = `${Date.now()}-${sanitizedName}`;

      console.log(`[Media Upload] Uploading course document (${ext.toUpperCase()}): ${req.file.originalname}...`);

      const mediaUrl = await uploadToCloudinary(
        req.file.buffer,
        'course-documents',
        fileName,
        true,
        'raw'
      );

      let extractedHtml: string | undefined;
      if (ext === 'docx' || req.file.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
        try {
          const result = await mammoth.convertToHtml({ buffer: req.file.buffer });
          if (result?.value) {
            extractedHtml = sanitizeExtractedHtml(result.value);
          }
        } catch (parseErr) {
          console.warn('[Media Upload] Mammoth .docx HTML preview extraction warning:', parseErr);
        }
      }

      console.log(`[Media Upload] Document successfully uploaded to storage: ${mediaUrl}`);

      sendSuccess(
        res,
        {
          url: mediaUrl,
          provider: 'cloudinary',
          fileName: req.file.originalname,
          mimeType: req.file.mimetype || (ext === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : ext === 'doc' ? 'application/msword' : 'application/pdf'),
          size: req.file.size,
          ...(extractedHtml ? { extractedHtml } : {}),
        },
        `${isWordDoc ? 'Word' : 'PDF'} document uploaded successfully`
      );
    } else {
      // 2. THUMBNAILS AND IMAGES ARE UPLOADED TO CLOUD STORAGE
      const sanitizedName = req.file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_');
      const fileName = `${Date.now()}-${sanitizedName}`;

      console.log(`[Media Upload] Uploading thumbnail image: ${req.file.originalname}...`);

      const mediaUrl = await uploadToCloudinary(
        req.file.buffer,
        'course-thumbnails',
        fileName,
        false,
        'image'
      );

      console.log(`[Media Upload] Image successfully uploaded to storage: ${mediaUrl}`);

      sendSuccess(
        res,
        {
          url: mediaUrl,
          provider: 'cloudinary',
          fileName: req.file.originalname,
          mimeType: req.file.mimetype,
          size: req.file.size,
        },
        'Thumbnail image uploaded successfully'
      );
    }
  } catch (error: any) {
    console.error('Course media upload failed:', error);
    sendError(res, error.message || 'Failed to upload media', 500);
  }
}

/**
 * Initialize a pre-signed direct Bunny Stream TUS resumable upload session.
 * Allows admins to upload >100 MB (multi-GB) videos straight from the browser to Bunny Stream
 * without passing huge binary payloads through Express memory or reverse-proxy body caps.
 */
export async function initVideoUploadHandler(req: Request, res: Response): Promise<void> {
  try {
    if (!env.BUNNY_STREAM_LIBRARY_ID || !env.BUNNY_STREAM_API_KEY) {
      sendError(res, 'Bunny Stream credentials are not configured on the server.', 503);
      return;
    }

    const rawTitle =
      (typeof req.body?.title === 'string' && req.body.title.trim()) ||
      (typeof req.body?.fileName === 'string' && req.body.fileName.trim()) ||
      'Course Video';

    const cleanTitle = rawTitle.replace(/\.[^/.]+$/, '').trim().slice(0, 200) || 'Course Video';
    const session = await createBunnyTusUploadSession(cleanTitle);

    sendSuccess(
      res,
      {
        ...session,
        bunnyVideoId: session.videoId,
        url: session.embedUrl,
        provider: 'bunny',
      },
      'Direct Bunny TUS upload session initialized'
    );
  } catch (error: any) {
    console.error('Failed to initialize Bunny video upload:', error);
    sendError(res, error.message || 'Failed to initialize video upload session', 500);
  }
}

export async function deleteCourseMediaHandler(req: Request, res: Response): Promise<void> {
  try {
    const { url, bunnyVideoId, provider, source } = req.body;

    if (!url && !bunnyVideoId) {
      sendError(res, 'Media URL or video ID is required for deletion', 400);
      return;
    }

    let deleted = false;

    // 1. Delete from Bunny Stream if it is a Bunny video (skip remote delete if still referenced by another topic/course)
    if (bunnyVideoId || provider === 'bunny' || (url && (url.includes('mediadelivery.net') || url.includes('bunny')))) {
      const vidId = bunnyVideoId || url?.split('/').filter(Boolean).pop()?.split('?')[0];
      if (vidId) {
        const refInResources = await prisma.resource.count({
          where: {
            OR: [
              { bunnyVideoId: vidId },
              { videoUrl: { contains: vidId } },
            ],
          },
        });
        const refInCourses = await prisma.course.count({
          where: {
            OR: [
              { introBunnyVideoId: vidId },
              { introVideoUrl: { contains: vidId } },
            ],
          },
        });
        const shouldSkip =
          (source === 'course_intro' && refInResources > 0) ||
          (source === 'module_topic' && refInCourses > 0) ||
          refInResources + refInCourses > 1;

        if (shouldSkip) {
          console.log(`[Media Delete] Skipped remote Bunny delete for shared video ${vidId} (resources=${refInResources}, courses=${refInCourses})`);
        } else {
          deleted = await deleteBunnyVideo(vidId);
          console.log(`[Media Delete] Deleted Bunny video ${vidId}: ${deleted}`);
        }
      }
    }

    // 2. Delete from Cloudinary if it is a Cloudinary asset
    if (provider === 'cloudinary' || (url && url.includes('cloudinary.com'))) {
      const isVideo = url?.includes('/video/');
      const isRaw = url?.includes('/raw/upload/') || /\.(pdf|docx?)(\?|$)/i.test(url || '');
      deleted = await deleteFromCloudinary(url, isVideo ? 'video' : isRaw ? 'raw' : 'image');
      console.log(`[Media Delete] Deleted Cloudinary asset: ${deleted}`);
    }

    sendSuccess(res, { deleted: true }, 'Media deleted successfully');
  } catch (error: any) {
    console.error('Course media deletion failed:', error);
    sendError(res, error.message || 'Failed to delete media', 500);
  }
}

export async function getVideoStreamTokenByVideoId(req: Request, res: Response): Promise<void> {
  try {
    const videoId = req.params.videoId as string;
    const user = (req as any).user;
    if (!videoId) {
      sendError(res, 'Video ID is required', 400);
      return;
    }

    const isAdmin = user?.role === Role.ADMIN;
    if (!isAdmin) {
      // Allow if it is a free course intro or belongs to a free preview module or enrolled course
      const publicIntroCourse = await prisma.course.findFirst({
        where: {
          status: CourseStatus.PUBLISHED,
          OR: [
            { introBunnyVideoId: videoId },
            { modules: { some: { isFreePreview: true, resources: { some: { bunnyVideoId: videoId } } } } },
          ],
        },
        select: { id: true },
      });

      if (!publicIntroCourse) {
        const resourceMatch = await prisma.resource.findFirst({
          where: { bunnyVideoId: videoId },
          select: { module: { select: { courseId: true, isFreePreview: true } } },
        });
        const courseIdForVideo = resourceMatch?.module?.courseId;
        if (!courseIdForVideo) {
          sendError(res, 'Access denied to stream video.', 403);
          return;
        }
        const enrolledIds = user?.userId ? await getEnrolledCourseIds(user.userId) : new Set<string>();
        if (!enrolledIds.has(courseIdForVideo)) {
          sendError(res, 'Enrollment and payment required to watch this video.', 403);
          return;
        }
      }
    }

    const tokenData = generateBunnyStreamToken(videoId, 365 * 24 * 3600);
    sendSuccess(res, tokenData, 'Stream token generated successfully');
  } catch (error: any) {
    sendError(res, error.message || 'Failed to generate stream token', 500);
  }
}

export async function getPublicCourses(req: Request, res: Response): Promise<void> {
  try {
    const cacheKey = 'cache:course:public:list:v4';
    let courses = await cacheGet<any[]>(cacheKey);

    if (!courses || !Array.isArray(courses) || courses.length === 0) {
      const rawCourses = await prisma.course.findMany({
        where: {
          status: CourseStatus.PUBLISHED,
          isPublishedOnLanding: true,
        },
        orderBy: [
          { order: 'asc' },
          { createdAt: 'desc' },
        ],
        include: {
          modules: {
            where: { status: CourseStatus.PUBLISHED },
            orderBy: { order: 'asc' },
            include: {
              resources: {
                where: { status: CourseStatus.PUBLISHED },
                orderBy: { order: 'asc' },
              },
            },
          },
        },
      });

      courses = rawCourses.map((c) => {
        return {
          ...c,
          // Keep public catalog free of playable intro media; intros unlock inside Student Dashboard
          introSource: 'none' as const,
          introType: 'NONE' as const,
          introTitle: null,
          introDescription: null,
          introVideoUrl: null,
          introStreamUrl: null,
          introBunnyVideoId: null,
          introDocumentUrl: null,
          introDocumentName: null,
          introDocumentMimeType: null,
          introDocumentHtml: null,
          isEnrolled: false,
          modules: redactPaidModulesForUnenrolled(c.modules),
        };
      });

      if (courses.length > 0) {
        await cacheSet(cacheKey, courses, 3600);
      }
    }

    sendSuccess(res, courses || []);
  } catch (error: any) {
    sendError(res, error.message || 'Failed to retrieve public courses', 500);
  }
}

export async function getPublicCourseById(req: Request, res: Response): Promise<void> {
  try {
    const courseId = req.params.id as string;
    const cacheKey = `cache:course:public:detail:v4:${courseId}`;
    let course = await cacheGet<any>(cacheKey);

    if (!course) {
      const rawCourse = await prisma.course.findFirst({
        where: {
          id: courseId,
          status: CourseStatus.PUBLISHED,
          isPublishedOnLanding: true,
        },
        include: {
          modules: {
            where: { status: CourseStatus.PUBLISHED },
            orderBy: { order: 'asc' },
            include: {
              resources: {
                where: { status: CourseStatus.PUBLISHED },
                orderBy: { order: 'asc' },
              },
            },
          },
        },
      });

      if (rawCourse) {
        course = {
          ...rawCourse,
          introSource: 'none' as const,
          introType: 'NONE' as const,
          introTitle: null,
          introDescription: null,
          introVideoUrl: null,
          introStreamUrl: null,
          introBunnyVideoId: null,
          introDocumentUrl: null,
          introDocumentName: null,
          introDocumentMimeType: null,
          introDocumentHtml: null,
          isEnrolled: false,
          modules: redactPaidModulesForUnenrolled(rawCourse.modules),
        };
        await cacheSet(cacheKey, course, 3600);
      }
    }

    if (!course) {
      sendError(res, 'Course not found or is not currently available to the public', 404);
      return;
    }

    sendSuccess(res, course);
  } catch (error: any) {
    sendError(res, error.message || 'Failed to retrieve course details', 500);
  }
}

export async function getPublicIntroStream(req: Request, res: Response): Promise<void> {
  try {
    const courseId = req.params.id as string;
    const rawCourse = await prisma.course.findFirst({
      where: {
        id: courseId,
        status: CourseStatus.PUBLISHED,
        isPublishedOnLanding: true,
      },
      include: {
        modules: {
          where: { status: CourseStatus.PUBLISHED },
          orderBy: { order: 'asc' },
          include: {
            resources: {
              where: { status: CourseStatus.PUBLISHED },
              orderBy: { order: 'asc' },
            },
          },
        },
      },
    });

    if (!rawCourse) {
      sendError(res, 'Course not found or not available publicly', 404);
      return;
    }

    const intro = resolveCourseIntro(rawCourse);
    if (intro.introType !== 'VIDEO' || !intro.introBunnyVideoId) {
      sendError(res, 'No public introduction video is configured for this course', 404);
      return;
    }

    const streamToken = generateBunnyStreamToken(intro.introBunnyVideoId, 7200);
    sendSuccess(res, {
      videoId: intro.introBunnyVideoId,
      streamUrl: streamToken.streamUrl,
      embedUrl: streamToken.embedUrl,
      expiresAt: streamToken.expiresAt,
    });
  } catch (error: any) {
    sendError(res, error.message || 'Failed to retrieve public introduction stream', 500);
  }
}

export async function getMyCourses(req: Request, res: Response): Promise<void> {
  try {
    const user = (req as any).user;
    if (!user || !user.userId) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const enrollments = await prisma.enrollment.findMany({
      where: {
        userId: user.userId,
        status: { in: [EnrollmentStatus.ACTIVE, EnrollmentStatus.COMPLETED] },
      },
      include: {
        course: {
          include: {
            modules: {
              where: { status: CourseStatus.PUBLISHED },
              orderBy: { order: 'asc' },
              include: {
                resources: {
                  where: { status: CourseStatus.PUBLISHED },
                  orderBy: { order: 'asc' },
                },
                assignments: true,
              },
            },
          },
        },
      },
      orderBy: { enrolledAt: 'desc' },
    });

    const progressRecords = await prisma.courseProgress.findMany({
      where: { userId: user.userId },
    });
    const progressMap = new Map(progressRecords.map((p) => [p.moduleId, p]));

    const enrolledCourses = enrollments.map((enr) => {
      const c = enr.course;
      const totalModules = c.modules.length;
      let completedModules = 0;

      const modulesWithProgress = c.modules.map((m) => {
        const prog = progressMap.get(m.id);
        const isCompleted = prog?.isCompleted || false;
        if (isCompleted) completedModules++;

        return {
          ...m,
          isCompleted,
          isLocked: false,
          lastVideoTimestamp: prog?.lastVideoTimestamp || 0,
          resources: m.resources.map((r) => ({
            ...r,
            videoUrl: signBunnyEmbedUrlIfNeeded(r.videoUrl, r.bunnyVideoId),
            streamUrl: resolveBunnyHlsStreamUrl(r.videoUrl, r.bunnyVideoId),
            isLocked: false,
          })),
        };
      });

      const progressPercent = totalModules > 0 ? Math.round((completedModules / totalModules) * 100) : 0;
      const resolvedIntro = resolveCourseIntro(c);

      return {
        ...c,
        ...resolvedIntro,
        isEnrolled: true,
        enrolledAt: enr.enrolledAt,
        enrollmentStatus: enr.status,
        progressPercent,
        completedModules,
        totalModules,
        modules: modulesWithProgress,
      };
    });

    sendSuccess(res, enrolledCourses);
  } catch (error: any) {
    sendError(res, error.message || 'Failed to retrieve enrolled courses', 500);
  }
}

export async function getAvailableCourses(req: Request, res: Response): Promise<void> {
  try {
    const user = (req as any).user;
    if (!user || !user.userId) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const enrolledIds = await getEnrolledCourseIds(user.userId);

    const available = await prisma.course.findMany({
      where: {
        status: CourseStatus.PUBLISHED,
        isPublishedOnLanding: true,
        id: { notIn: Array.from(enrolledIds) },
      },
      orderBy: [
        { order: 'asc' },
        { createdAt: 'desc' },
      ],
      include: {
        modules: {
          where: { status: CourseStatus.PUBLISHED },
          orderBy: { order: 'asc' },
          include: {
            resources: {
              where: { status: CourseStatus.PUBLISHED },
              orderBy: { order: 'asc' },
            },
          },
        },
      },
    });

    const formattedAvailable = available.map((c) => {
      const resolvedIntro = resolveCourseIntro(c);
      return {
        ...c,
        ...resolvedIntro,
        isEnrolled: false,
        modules: redactPaidModulesForUnenrolled(c.modules),
      };
    });

    sendSuccess(res, formattedAvailable);
  } catch (error: any) {
    sendError(res, error.message || 'Failed to retrieve available courses', 500);
  }
}


