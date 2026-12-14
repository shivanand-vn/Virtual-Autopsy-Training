import { Router } from 'express';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import {
  getAllCourses,
  getCourseById,
  createCourse,
  updateCourse,
  deleteCourse,
  createModule,
  updateModule,
  deleteModule,
  createTopic,
  updateTopic,
  deleteTopic,
  getVideoStreamToken,
  getVideoStreamTokenByVideoId,
  updateProgress,
  uploadCourseMediaHandler,
  initVideoUploadHandler,
  deleteCourseMediaHandler,
  getPublicCourses,
  getPublicCourseById,
  getPublicIntroStream,
  getMyCourses,
  getAvailableCourses,
} from '../controllers/course.controller.js';
import { getModuleAssignment, upsertModuleAssignment, submitAssignment } from '../controllers/assignment.controller.js';
import { uploadCourseMedia, uploadFileOrImage } from '../middlewares/upload.middleware.js';

const router = Router();

// Public Routes (Accessible without authentication)
router.get('/public', getPublicCourses);
router.get('/public/:id/intro-stream', requireAuth, getPublicIntroStream);
router.get('/public/:id', getPublicCourseById);

// Student Enrolled & Available Course Hub (Authenticated)
router.get('/my-courses', requireAuth, getMyCourses);
router.get('/available', requireAuth, getAvailableCourses);

// Protected Course Access (Authenticated Users Only)
router.get('/', requireAuth, getAllCourses);
router.get('/:id', requireAuth, getCourseById);
router.get('/stream-token/:videoId', requireAuth, getVideoStreamTokenByVideoId);

// Admin Course CRUD
router.post('/', requireAuth, requireRole('ADMIN'), createCourse);
router.put('/:id', requireAuth, requireRole('ADMIN'), updateCourse);
router.delete('/:id', requireAuth, requireRole('ADMIN'), deleteCourse);

// Admin Module CRUD
router.post('/:courseId/modules', requireAuth, requireRole('ADMIN'), createModule);
router.put('/modules/:moduleId', requireAuth, requireRole('ADMIN'), updateModule);
router.delete('/modules/:moduleId', requireAuth, requireRole('ADMIN'), deleteModule);
router.get('/modules/:moduleId/assignment', requireAuth, getModuleAssignment);
router.put('/modules/:moduleId/assignment', requireAuth, requireRole('ADMIN'), upsertModuleAssignment);
router.post('/modules/:moduleId/assignment', requireAuth, requireRole('ADMIN'), upsertModuleAssignment);
router.post('/modules/:moduleId/assignment/submit', requireAuth, uploadFileOrImage.single('file'), submitAssignment);

// Admin Topic / Resource CRUD
router.post('/init-video-upload', requireAuth, requireRole('ADMIN'), initVideoUploadHandler);
router.post('/upload-media', requireAuth, requireRole('ADMIN'), uploadCourseMedia.single('file'), uploadCourseMediaHandler);
router.post('/delete-media', requireAuth, requireRole('ADMIN'), deleteCourseMediaHandler);
router.delete('/delete-media', requireAuth, requireRole('ADMIN'), deleteCourseMediaHandler);
router.post('/modules/:moduleId/topics', requireAuth, requireRole('ADMIN'), createTopic);
router.put('/topics/:topicId', requireAuth, requireRole('ADMIN'), updateTopic);
router.delete('/topics/:topicId', requireAuth, requireRole('ADMIN'), deleteTopic);

// Student Protected Streaming & Progress Tracking
router.get('/modules/:moduleId/video-token', requireAuth, getVideoStreamToken);
router.post('/modules/:moduleId/progress', requireAuth, updateProgress);

export default router;
