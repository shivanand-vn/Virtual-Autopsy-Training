import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { AdminLayout } from '../../components/admin/AdminLayout';
import { useCourse, mapBackendCourseToFrontend } from '../../context/CourseContext';
import { useQuestionBank } from '../../context/QuestionBankContext';
import { useBusyActivity } from '../../context/ActivityGuardContext';
import { type ContentType, type IntroContentType, type CourseModule, type Topic, type ModuleAssignment, type ModuleTest } from '../../types/course';
import { CourseIntroViewer } from '../../components/course/CourseIntroViewer';
import { BunnyVideoPlayer } from '../../components/course/BunnyVideoPlayer';
import { type BankQuestion, type QuestionType, type QuestionOption } from '../../types/questionBank';
import { api } from '../../lib/api';
import {
  MAX_VIDEO_UPLOAD_BYTES,
  isValidVideoFile,
  uploadVideoViaBunnyTus,
  type UploadedBunnyVideoResult,
} from '../../lib/bunnyTusUpload';
import {
  extractBunnyVideoId,
  isBunnyEmbedUrl,
  isBunnyTokenMissingOrExpired,
  normalizeBunnyStreamUrl,
  normalizeVideoUrl,
} from '../../lib/videoUtils';
import { getModuleDisplayMeta } from '../../lib/courseHierarchy';
import {
  ArrowLeft,
  Plus,
  Trash2,
  Edit,
  ChevronUp,
  ChevronDown,
  FileText,
  Video,
  Layers,
  CheckCircle2,
  X,
  AlertCircle,
  AlertTriangle,
  PlayCircle,
  Upload,
  Loader2,
  Shield,
  Image as ImageIcon,
  FileCheck,
  Paperclip,
  FileQuestion,
  HelpCircle,
  Award,
  Sparkles,
  Globe
} from 'lucide-react';

type CourseDurationUnit = 'Hrs' | 'Days' | 'Months';

function parseCourseDuration(raw?: string): { amount: string; unit: CourseDurationUnit } {
  const clean = (raw || '').trim();
  const match = clean.match(/^(\d+(?:\.\d+)?)\s*(hrs?|hours?|h|days?|d|months?|mo)?/i);
  const amount = match?.[1] ? String(Number(match[1])) : '40';
  const unitRaw = (match?.[2] || '').toLowerCase();
  if (unitRaw.startsWith('d')) return { amount, unit: 'Days' };
  if (unitRaw.startsWith('m')) return { amount, unit: 'Months' };
  return { amount, unit: 'Hrs' };
}

function formatCourseDuration(amount: string, unit: CourseDurationUnit): string {
  const parsed = Number(amount);
  const safeNum = Number.isFinite(parsed) && parsed > 0 ? parsed : 40;
  if (unit === 'Hrs') return `${safeNum}Hrs`;
  if (unit === 'Days') return `${safeNum} ${safeNum === 1 ? 'Day' : 'Days'}`;
  return `${safeNum} ${safeNum === 1 ? 'Month' : 'Months'}`;
}

export const AdminCourseForm: React.FC = () => {
  const navigate = useNavigate();
  const { courseId } = useParams<{ courseId?: string }>();
  const isEditing = Boolean(courseId);
  const { addCourse, updateCourse, getCourse, refreshCourses } = useCourse();
  const { questions: bankQuestions, addQuestion, updateQuestion, deleteQuestion } = useQuestionBank();

  // Course Form State with Dynamic Fees & Landing Page Publication
  const [courseName, setCourseName] = useState('');
  const [shortDescription, setShortDescription] = useState('');
  const [description, setDescription] = useState('');
  const [durationValue, setDurationValue] = useState<string>('40');
  const [durationUnit, setDurationUnit] = useState<CourseDurationUnit>('Hrs');
  const [duration, setDuration] = useState('40Hrs');
  const [courseFee, setCourseFee] = useState<number>(750.0);
  const [isPublishedOnLanding, setIsPublishedOnLanding] = useState<boolean>(true);
  const [order, setOrder] = useState<number>(1);
  const [status, setStatus] = useState<'draft' | 'published'>('published');
  const [courseThumbnailUrl, setCourseThumbnailUrl] = useState<string>('');
  const [isUploadingCourseThumbnail, setIsUploadingCourseThumbnail] = useState(false);

  // Course Introduction (Free Public Preview) State
  const [introType, setIntroType] = useState<IntroContentType>('none');
  const [introTitle, setIntroTitle] = useState('');
  const [introDescription, setIntroDescription] = useState('');
  const [introVideoUrl, setIntroVideoUrl] = useState('');
  const [introStreamUrl, setIntroStreamUrl] = useState('');
  const [introBunnyVideoId, setIntroBunnyVideoId] = useState('');
  const [introVideoFileName, setIntroVideoFileName] = useState<string | null>(null);
  const [isUploadingIntroVideo, setIsUploadingIntroVideo] = useState(false);
  const [introVideoProgress, setIntroVideoProgress] = useState<number>(0);
  const [introVideoError, setIntroVideoError] = useState<string | null>(null);
  const introVideoAbortControllerRef = useRef<AbortController | null>(null);
  const [introDocumentUrl, setIntroDocumentUrl] = useState('');
  const [introDocumentName, setIntroDocumentName] = useState('');
  const [introDocumentMimeType, setIntroDocumentMimeType] = useState('');
  const [introDocumentHtml, setIntroDocumentHtml] = useState('');
  const [isUploadingIntroDoc, setIsUploadingIntroDoc] = useState(false);
  const [introDocProgress, setIntroDocProgress] = useState<number>(0);
  const [introDocError, setIntroDocError] = useState<string | null>(null);

  const [showPublishConfirmModal, setShowPublishConfirmModal] = useState<boolean>(false);
  const [modules, setModules] = useState<CourseModule[]>([]);
  const [initialModules, setInitialModules] = useState<CourseModule[]>([]);
  const [initialCourseMeta, setInitialCourseMeta] = useState<{
    name: string;
    shortDescription: string;
    description: string;
    duration: string;
    thumbnailUrl: string;
    status: 'draft' | 'published';
    fee: number;
    isPublishedOnLanding: boolean;
    order: number;
    introType: IntroContentType;
    introTitle: string;
    introDescription: string;
    introVideoUrl: string;
    introBunnyVideoId: string;
    introDocumentUrl: string;
    introDocumentName: string;
  } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Module Modal / Inline State
  const [showModuleModal, setShowModuleModal] = useState(false);
  const [editingModuleId, setEditingModuleId] = useState<string | null>(null);
  const [moduleTitle, setModuleTitle] = useState('');
  const [moduleDescription, setModuleDescription] = useState('');
  const [moduleIsFreePreview, setModuleIsFreePreview] = useState(false);

  // Module Assignment Modal & State
  const [showAssignmentModal, setShowAssignmentModal] = useState(false);
  const [targetModuleIdForAssignment, setTargetModuleIdForAssignment] = useState<string | null>(null);
  const [assignmentTitle, setAssignmentTitle] = useState('');
  const [assignmentDescription, setAssignmentDescription] = useState('');
  const [assignmentInstructionsInput, setAssignmentInstructionsInput] = useState('');
  const [assignmentDueDate, setAssignmentDueDate] = useState('');
  const [assignmentTotalMarks, setAssignmentTotalMarks] = useState<number>(100);
  const [assignmentPdfUrl, setAssignmentPdfUrl] = useState('');
  const [assignmentPdfFileName, setAssignmentPdfFileName] = useState<string | null>(null);
  const [isUploadingAssignmentPdf, setIsUploadingAssignmentPdf] = useState(false);
  const [assignmentPdfProgress, setAssignmentPdfProgress] = useState<number>(0);
  const [assignmentPdfError, setAssignmentPdfError] = useState<string | null>(null);

  // Module Assessment Modal & State
  const [showAssessmentModal, setShowAssessmentModal] = useState(false);
  const [targetModuleIdForAssessment, setTargetModuleIdForAssessment] = useState<string | null>(null);
  const [assessmentTitle, setAssessmentTitle] = useState('');
  const [assessmentDescription, setAssessmentDescription] = useState('');
  const [assessmentDurationMinutes, setAssessmentDurationMinutes] = useState<number>(20);
  const [assessmentPassingScorePercent, setAssessmentPassingScorePercent] = useState<number>(70);
  const [assessmentError, setAssessmentError] = useState<string | null>(null);
  
  // Assessment Question Builder inside Assessment Modal
  const [activeAssessmentTab, setActiveAssessmentTab] = useState<'settings' | 'questions'>('settings');
  const [isAddingQuestion, setIsAddingQuestion] = useState(false);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [qType, setQType] = useState<QuestionType>('single');
  const [qText, setQText] = useState('');
  const [qMarks, setQMarks] = useState<number>(1);
  const [qExplanation, setQExplanation] = useState('');
  const [qOptions, setQOptions] = useState<QuestionOption[]>([
    { id: 'opt-a', label: 'A', text: '' },
    { id: 'opt-b', label: 'B', text: '' },
    { id: 'opt-c', label: 'C', text: '' },
    { id: 'opt-d', label: 'D', text: '' },
  ]);
  const [qSingleCorrect, setQSingleCorrect] = useState<string>('');
  const [qMultipleCorrect, setQMultipleCorrect] = useState<string[]>([]);
  const [qStatement1, setQStatement1] = useState('');
  const [qStatement2, setQStatement2] = useState('');
  const [qTfCorrect, setQTfCorrect] = useState('');
  const [qFormError, setQFormError] = useState<string | null>(null);

  // Topic Modal State
  const [showTopicModal, setShowTopicModal] = useState(false);
  const [targetModuleIdForTopic, setTargetModuleIdForTopic] = useState<string | null>(null);
  const [editingTopicId, setEditingTopicId] = useState<string | null>(null);
  const [topicTitle, setTopicTitle] = useState('');
  const [topicDescription, setTopicDescription] = useState('');
  const [topicContentType, setTopicContentType] = useState<ContentType>('theory');
  const [topicContent, setTopicContent] = useState('');
  const [topicVideoUrl, setTopicVideoUrl] = useState('');
  const [topicStreamUrl, setTopicStreamUrl] = useState('');
  const [topicBunnyVideoId, setTopicBunnyVideoId] = useState<string | null>(null);
  const [requiredWatchPercentage, setRequiredWatchPercentage] = useState<number>(99);
  const [assignmentInstructions, setAssignmentInstructions] = useState('');
  const [submissionInstructions, setSubmissionInstructions] = useState('');
  const [referenceAttachmentName, setReferenceAttachmentName] = useState('');
  const [topicThumbnail, setTopicThumbnail] = useState('');
  const [topicStatus, setTopicStatus] = useState<'draft' | 'published'>('published');
  
  // Theory Content & PDF Document State
  const [topicTheoryFormat, setTopicTheoryFormat] = useState<'text' | 'pdf'>('text');
  const [topicPdfUrl, setTopicPdfUrl] = useState('');
  const [topicPdfFileName, setTopicPdfFileName] = useState<string | null>(null);
  const [isUploadingPdf, setIsUploadingPdf] = useState(false);
  const [pdfUploadProgress, setPdfUploadProgress] = useState<number>(0);
  const [pdfUploadError, setPdfUploadError] = useState<string | null>(null);

  // Video Upload State (Direct Application Upload Only)
  const [uploadedVideoFileName, setUploadedVideoFileName] = useState<string | null>(null);
  const [isUploadingVideo, setIsUploadingVideo] = useState(false);
  const [videoUploadProgress, setVideoUploadProgress] = useState<number>(0);
  const [videoUploadError, setVideoUploadError] = useState<string | null>(null);
  const videoUploadAbortControllerRef = useRef<AbortController | null>(null);

  // Thumbnail Upload State (Direct Application Upload Only)
  const [uploadedThumbnailFileName, setUploadedThumbnailFileName] = useState<string | null>(null);
  const [thumbnailLocalPreview, setThumbnailLocalPreview] = useState<string | null>(null);
  const [isUploadingThumbnail, setIsUploadingThumbnail] = useState(false);
  const [thumbnailUploadProgress, setThumbnailUploadProgress] = useState<number>(0);
  const [thumbnailUploadError, setThumbnailUploadError] = useState<string | null>(null);
  const thumbnailUploadAbortControllerRef = useRef<AbortController | null>(null);

  const [isDeletingThumbnail, setIsDeletingThumbnail] = useState(false);
  const [isDeletingVideo, setIsDeletingVideo] = useState(false);
  const [isDeletingIntroMedia, setIsDeletingIntroMedia] = useState(false);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [pendingReorder, setPendingReorder] = useState<
    | {
        kind: 'module';
        modId: string;
        title: string;
        direction: 'up' | 'down';
        fromPos: number;
        toPos: number;
        swapWithTitle: string;
      }
    | {
        kind: 'topic';
        modId: string;
        topicId: string;
        title: string;
        direction: 'up' | 'down';
        fromPos: number;
        toPos: number;
        swapWithTitle: string;
        moduleLabel: string;
      }
    | null
  >(null);

  useBusyActivity('course-thumb-upload', isUploadingCourseThumbnail, 'upload', 'Uploading course cover image');
  useBusyActivity('course-intro-video-upload', isUploadingIntroVideo, 'upload', 'Uploading course introduction video');
  useBusyActivity('course-intro-doc-upload', isUploadingIntroDoc, 'upload', 'Uploading course introduction document');
  useBusyActivity('topic-video-upload', isUploadingVideo, 'upload', 'Uploading topic video');
  useBusyActivity('topic-thumb-upload', isUploadingThumbnail, 'upload', 'Uploading topic thumbnail image');
  useBusyActivity('topic-pdf-upload', isUploadingPdf, 'upload', 'Uploading topic PDF document');
  useBusyActivity('assignment-pdf-upload', isUploadingAssignmentPdf, 'upload', 'Uploading assignment document');
  useBusyActivity(
    'course-media-delete',
    isDeletingVideo || isDeletingThumbnail || isDeletingIntroMedia,
    'delete',
    'Deleting course media file'
  );

  // Auto-resolve signed Bunny video & direct HLS stream URLs
  useEffect(() => {
    const vidId = extractBunnyVideoId(topicVideoUrl, topicBunnyVideoId);
    if (vidId && (!topicStreamUrl || (isBunnyEmbedUrl(topicVideoUrl) && isBunnyTokenMissingOrExpired(topicVideoUrl)))) {
      setTopicBunnyVideoId(vidId);
      api.get<{ embedUrl?: string; streamUrl?: string }>(`/courses/stream-token/${vidId}`)
        .then((res) => {
          if (res?.data?.streamUrl) {
            setTopicStreamUrl(normalizeBunnyStreamUrl(res.data.streamUrl));
          }
          if (res?.data?.embedUrl && isBunnyTokenMissingOrExpired(topicVideoUrl)) {
            setTopicVideoUrl(res.data.embedUrl);
          }
        })
        .catch((err) => {
          console.warn('Could not auto-sign stream embed URL:', err);
        });
    }
  }, [topicVideoUrl, topicStreamUrl, topicBunnyVideoId]);

  const runDirectVideoUpload = async ({
    file,
    title,
    source,
    abortRef,
    setFileName,
    setUploading,
    setProgress,
    setError,
    onSuccess,
  }: {
    file: File;
    title: string;
    source: 'course_intro' | 'module_topic';
    abortRef: React.MutableRefObject<AbortController | null>;
    setFileName: React.Dispatch<React.SetStateAction<string | null>>;
    setUploading: React.Dispatch<React.SetStateAction<boolean>>;
    setProgress: React.Dispatch<React.SetStateAction<number>>;
    setError: React.Dispatch<React.SetStateAction<string | null>>;
    onSuccess: (result: UploadedBunnyVideoResult) => void;
  }) => {
    if (!isValidVideoFile(file)) {
      setError('Please select a valid video file (MP4, WebM, MOV, MKV, etc.).');
      return;
    }

    if (file.size > MAX_VIDEO_UPLOAD_BYTES) {
      setError('Video file exceeds maximum allowed size of 10GB.');
      return;
    }

    const abortController = new AbortController();
    abortRef.current = abortController;

    setFileName(file.name);
    setUploading(true);
    setProgress(0);
    setError(null);

    try {
      const uploaded = await uploadVideoViaBunnyTus(file, {
        title,
        source,
        onProgress: (percent) => setProgress(percent),
        signal: abortController.signal,
      });
      onSuccess(uploaded);
      setProgress(100);
    } catch (err: any) {
      if (err?.name === 'AbortError' || err?.message?.includes('aborted')) {
        console.log('Video upload was cancelled by user.');
        return;
      }
      console.error('Video upload failed:', err);
      const rawMsg = err?.data?.message || err?.message || '';
      const msg =
        rawMsg.toLowerCase().includes('fetch failed') || rawMsg.toLowerCase().includes('timeout')
          ? 'Video upload connection timed out or was interrupted. Please check network connection and try again.'
          : rawMsg || 'Failed to upload video. Please check connection and try again.';
      setError(msg);
    } finally {
      setUploading(false);
      abortRef.current = null;
    }
  };

  const handleVideoFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    await runDirectVideoUpload({
      file,
      title: topicTitle.trim() || file.name,
      source: 'module_topic',
      abortRef: videoUploadAbortControllerRef,
      setFileName: setUploadedVideoFileName,
      setUploading: setIsUploadingVideo,
      setProgress: setVideoUploadProgress,
      setError: setVideoUploadError,
      onSuccess: (uploaded) => {
        setTopicVideoUrl(uploaded.url);
        setTopicStreamUrl(uploaded.streamUrl);
        if (uploaded.bunnyVideoId) {
          setTopicBunnyVideoId(uploaded.bunnyVideoId);
        }
      },
    });
  };

  const handleThumbnailFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    e.target.value = '';

    if (!file.type.startsWith('image/')) {
      setThumbnailUploadError('Please select a valid image file (JPG, PNG, WebP, etc.).');
      return;
    }

    const MAX_SIZE = 10 * 1024 * 1024; // 10MB limit
    if (file.size > MAX_SIZE) {
      setThumbnailUploadError('Image file exceeds maximum allowed size of 10MB.');
      return;
    }

    const abortController = new AbortController();
    thumbnailUploadAbortControllerRef.current = abortController;

    const localUrl = URL.createObjectURL(file);
    setThumbnailLocalPreview(localUrl);
    setUploadedThumbnailFileName(file.name);
    setIsUploadingThumbnail(true);
    setThumbnailUploadProgress(0);
    setThumbnailUploadError(null);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const response = await api.upload<{ url: string; fileName: string }>(
        '/courses/upload-media',
        formData,
        (percent) => setThumbnailUploadProgress(percent),
        abortController.signal
      );
      if (response && response.data && response.data.url) {
        setTopicThumbnail(response.data.url);
        setThumbnailUploadProgress(100);
      } else {
        throw new Error(response?.message || 'Failed to upload thumbnail image.');
      }
    } catch (err: any) {
      if (err.name === 'AbortError' || err.message?.includes('aborted')) {
        console.log('Thumbnail upload was cancelled by user.');
        return;
      }
      console.error('Thumbnail upload failed:', err);
      const msg = err.data?.message || err.message || 'Failed to upload thumbnail image. Please try again.';
      setThumbnailUploadError(msg);
    } finally {
      setIsUploadingThumbnail(false);
      thumbnailUploadAbortControllerRef.current = null;
    }
  };

  const handleRemoveThumbnail = async () => {
    // 1. If currently uploading, cancel the upload so it is NOT uploaded
    if (isUploadingThumbnail && thumbnailUploadAbortControllerRef.current) {
      thumbnailUploadAbortControllerRef.current.abort();
      thumbnailUploadAbortControllerRef.current = null;
      setIsUploadingThumbnail(false);
      setThumbnailUploadProgress(0);
      if (thumbnailLocalPreview) {
        URL.revokeObjectURL(thumbnailLocalPreview);
        setThumbnailLocalPreview(null);
      }
      setUploadedThumbnailFileName(null);
      setThumbnailUploadError(null);
      return;
    }

    // 2. If already uploaded, delete it from storage
    if (thumbnailLocalPreview) {
      URL.revokeObjectURL(thumbnailLocalPreview);
      setThumbnailLocalPreview(null);
    }
    const urlToDelete = topicThumbnail;
    setTopicThumbnail('');
    setUploadedThumbnailFileName(null);
    setThumbnailUploadError(null);
    if (urlToDelete && urlToDelete.startsWith('http')) {
      setIsDeletingThumbnail(true);
      try {
        await api.post('/courses/delete-media', { url: urlToDelete, provider: 'cloudinary' });
      } catch (err) {
        console.warn('Failed to delete thumbnail from storage:', err);
      } finally {
        setIsDeletingThumbnail(false);
      }
    }
  };

  const handlePdfFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    if (file.type !== 'application/pdf') {
      setPdfUploadError('Please select a valid PDF file (.pdf).');
      return;
    }

    const MAX_SIZE = 50 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      setPdfUploadError('PDF file exceeds maximum allowed size of 50MB.');
      return;
    }

    setTopicPdfFileName(file.name);
    setIsUploadingPdf(true);
    setPdfUploadProgress(0);
    setPdfUploadError(null);

    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await api.upload<{ url: string; fileName: string }>(
        '/courses/upload-media',
        formData,
        (percent) => setPdfUploadProgress(percent)
      );
      if (res && res.data && res.data.url) {
        setTopicPdfUrl(res.data.url);
        setTopicPdfFileName(res.data.fileName || file.name);
        setPdfUploadProgress(100);
      } else {
        throw new Error(res?.message || 'Failed to upload PDF document.');
      }
    } catch (err: any) {
      console.error('PDF upload failed:', err);
      setPdfUploadError(err.data?.message || err.message || 'Failed to upload PDF.');
    } finally {
      setIsUploadingPdf(false);
    }
  };

  const handleRemovePdf = async () => {
    const urlToDelete = topicPdfUrl;
    setTopicPdfUrl('');
    setTopicPdfFileName(null);
    setPdfUploadError(null);
    if (urlToDelete && urlToDelete.startsWith('http')) {
      try {
        await api.post('/courses/delete-media', { url: urlToDelete, provider: 'cloudinary' });
      } catch (err) {
        console.warn('Failed to delete PDF from storage:', err);
      }
    }
  };

  // Course Cover Thumbnail & Intro Media Upload Handlers
  const handleCourseThumbnailUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    if (!file.type.startsWith('image/')) {
      setValidationError('Please upload a valid cover image (JPG, PNG, WebP).');
      return;
    }
    setIsUploadingCourseThumbnail(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await api.upload<{ url: string }>('/courses/upload-media', formData);
      if (res?.data?.url) setCourseThumbnailUrl(res.data.url);
    } catch (err: any) {
      setValidationError(err?.message || 'Failed to upload course thumbnail image.');
    } finally {
      setIsUploadingCourseThumbnail(false);
    }
  };

  const handleIntroVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    await runDirectVideoUpload({
      file,
      title: introTitle.trim() || `${courseName.trim() || 'Course'} Introduction`,
      source: 'course_intro',
      abortRef: introVideoAbortControllerRef,
      setFileName: setIntroVideoFileName,
      setUploading: setIsUploadingIntroVideo,
      setProgress: setIntroVideoProgress,
      setError: setIntroVideoError,
      onSuccess: (uploaded) => {
        setIntroVideoUrl(uploaded.url);
        setIntroStreamUrl(uploaded.streamUrl);
        if (uploaded.bunnyVideoId) {
          setIntroBunnyVideoId(uploaded.bunnyVideoId);
        }
      },
    });
  };

  const handleRemoveIntroVideo = async () => {
    if (isUploadingIntroVideo && introVideoAbortControllerRef.current) {
      introVideoAbortControllerRef.current.abort();
      introVideoAbortControllerRef.current = null;
      setIsUploadingIntroVideo(false);
      setIntroVideoProgress(0);
      setIntroVideoFileName(null);
      setIntroVideoError(null);
      return;
    }

    const urlToDelete = introVideoUrl;
    const bunnyToDelete = introBunnyVideoId;
    setIntroVideoUrl('');
    setIntroStreamUrl('');
    setIntroBunnyVideoId('');
    setIntroVideoFileName(null);
    setIntroVideoError(null);

    // Do not delete Bunny video if a module topic references the same video
    const usedInModuleTopic = modules.some((m) =>
      m.topics.some(
        (t) =>
          (bunnyToDelete && t.bunnyVideoId === bunnyToDelete) ||
          (urlToDelete && t.videoUrl === urlToDelete)
      )
    );
    if (!usedInModuleTopic && ((urlToDelete && urlToDelete.startsWith('http')) || bunnyToDelete)) {
      setIsDeletingIntroMedia(true);
      try {
        await api.post('/courses/delete-media', {
          url: urlToDelete,
          bunnyVideoId: bunnyToDelete,
          provider: 'bunny',
          source: 'course_intro',
        });
      } catch (err) {
        console.warn('Failed to delete intro video:', err);
      } finally {
        setIsDeletingIntroMedia(false);
      }
    }
  };

  const handleIntroDocUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    const isAllowedDoc =
      file.type === 'application/pdf' ||
      file.type === 'application/msword' ||
      file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      ['pdf', 'doc', 'docx'].includes(ext);

    if (!isAllowedDoc) {
      setIntroDocError('Please upload a valid .doc, .docx, or .pdf document.');
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setIntroDocError('Document exceeds maximum allowed size of 50MB.');
      return;
    }

    setIntroDocumentName(file.name);
    setIsUploadingIntroDoc(true);
    setIntroDocProgress(0);
    setIntroDocError(null);

    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await api.upload<{
        url: string;
        fileName: string;
        mimeType?: string;
        extractedHtml?: string;
      }>('/courses/upload-media', formData, (percent) => setIntroDocProgress(percent));

      if (res?.data?.url) {
        setIntroDocumentUrl(res.data.url);
        setIntroDocumentName(res.data.fileName || file.name);
        setIntroDocumentMimeType(res.data.mimeType || file.type || '');
        setIntroDocumentHtml(res.data.extractedHtml || '');
        setIntroDocProgress(100);
      } else {
        throw new Error(res?.message || 'Failed to upload introduction document.');
      }
    } catch (err: any) {
      setIntroDocError(err?.data?.message || err?.message || 'Failed to upload introduction document.');
    } finally {
      setIsUploadingIntroDoc(false);
    }
  };

  const handleRemoveIntroDoc = async () => {
    const urlToDelete = introDocumentUrl;
    setIntroDocumentUrl('');
    setIntroDocumentName('');
    setIntroDocumentMimeType('');
    setIntroDocumentHtml('');
    setIntroDocError(null);
    if (urlToDelete && urlToDelete.startsWith('http')) {
      try {
        await api.post('/courses/delete-media', { url: urlToDelete, provider: 'cloudinary' });
      } catch (err) {
        console.warn('Failed to delete intro document:', err);
      }
    }
  };

  const handleRemoveVideo = async () => {
    // 1. If currently uploading, abort so it is NOT uploaded
    if (isUploadingVideo && videoUploadAbortControllerRef.current) {
      videoUploadAbortControllerRef.current.abort();
      videoUploadAbortControllerRef.current = null;
      setIsUploadingVideo(false);
      setVideoUploadProgress(0);
      setUploadedVideoFileName(null);
      setVideoUploadError(null);
      return;
    }

    // 2. If already uploaded, delete from storage
    const urlToDelete = topicVideoUrl;
    const bunnyIdToDelete = topicBunnyVideoId;
    setTopicVideoUrl('');
    setTopicStreamUrl('');
    setTopicBunnyVideoId(null);
    setUploadedVideoFileName(null);
    setVideoUploadError(null);
    if ((urlToDelete && urlToDelete.startsWith('http')) || bunnyIdToDelete) {
      setIsDeletingVideo(true);
      try {
        await api.post('/courses/delete-media', {
          url: urlToDelete,
          bunnyVideoId: bunnyIdToDelete,
          provider: 'bunny',
          source: 'module_topic',
        });
      } catch (err) {
        console.warn('Failed to delete video from storage:', err);
      } finally {
        setIsDeletingVideo(false);
      }
    }
  };

  // Pre-populate if editing
  useEffect(() => {
    if (!isEditing || !courseId) return;

    const populateCourse = (existing: any) => {
      const hasModuleFreePreview =
        existing.introSource === 'module_preview' ||
        (Array.isArray(existing.modules) &&
          existing.modules.some((m: any) => Boolean(m.isFreePreview)) &&
          existing.introSource !== 'explicit');

      const resolvedIntroType: IntroContentType = hasModuleFreePreview
        ? 'none'
        : existing.introType === 'video'
        ? 'video'
        : existing.introType === 'document'
        ? 'document'
        : 'none';
      const parsedDuration = parseCourseDuration(existing.duration || '40Hrs');
      const resolvedDuration = existing.duration?.trim() || formatCourseDuration(parsedDuration.amount, parsedDuration.unit);
      const meta = {
        name: existing.name || existing.title || '',
        shortDescription: existing.shortDescription || '',
        description: existing.description || '',
        duration: resolvedDuration,
        thumbnailUrl: existing.thumbnailUrl || existing.thumbnail || '',
        status: (existing.status?.toLowerCase() === 'draft' ? 'draft' : 'published') as 'draft' | 'published',
        fee: existing.fee !== undefined ? Number(existing.fee) : 750.0,
        isPublishedOnLanding: existing.isPublishedOnLanding !== undefined ? Boolean(existing.isPublishedOnLanding) : true,
        order: existing.order !== undefined ? Number(existing.order) : 1,
        introType: resolvedIntroType,
        introTitle: hasModuleFreePreview ? '' : (existing.introTitle || ''),
        introDescription: hasModuleFreePreview ? '' : (existing.introDescription || ''),
        introVideoUrl: hasModuleFreePreview ? '' : (existing.introVideoUrl || ''),
        introBunnyVideoId: hasModuleFreePreview ? '' : (existing.introBunnyVideoId || ''),
        introDocumentUrl: hasModuleFreePreview ? '' : (existing.introDocumentUrl || ''),
        introDocumentName: hasModuleFreePreview ? '' : (existing.introDocumentName || ''),
      };
      setCourseName(meta.name);
      setShortDescription(meta.shortDescription);
      setDescription(meta.description);
      setDurationValue(parsedDuration.amount);
      setDurationUnit(parsedDuration.unit);
      setDuration(meta.duration);
      setCourseThumbnailUrl(meta.thumbnailUrl);
      setStatus(meta.status);
      setCourseFee(meta.fee);
      setIsPublishedOnLanding(meta.isPublishedOnLanding);
      setOrder(meta.order);
      setIntroType(meta.introType);
      setIntroTitle(meta.introTitle);
      setIntroDescription(meta.introDescription);
      setIntroVideoUrl(meta.introVideoUrl);
      setIntroStreamUrl(hasModuleFreePreview ? '' : normalizeBunnyStreamUrl(existing.introStreamUrl));
      setIntroBunnyVideoId(meta.introBunnyVideoId);
      setIntroDocumentUrl(meta.introDocumentUrl);
      setIntroDocumentName(meta.introDocumentName);
      setIntroDocumentMimeType(existing.introDocumentMimeType || '');
      setIntroDocumentHtml(existing.introDocumentHtml || '');
      setInitialCourseMeta(meta);

      const mappedModules = (existing.modules || []).map((m: any, idx: number) => ({
        ...m,
        moduleNumber: m.moduleNumber || m.order || (idx + 1),
        topics: (m.topics || m.resources || []).map((t: any, tIdx: number) => ({
          ...t,
          description: t.description || t.content || '',
          content: t.content || t.description || '',
          contentType: ((t.type === 'VIDEO_STREAM' || t.contentType === 'video') ? 'video' : (t.type === 'DOWNLOADABLE_BRIEF' || t.contentType === 'assignment' ? 'assignment' : 'theory')) as ContentType,
          videoUrl: t.videoUrl || (t.bunnyVideoId?.startsWith('pmct-') ? '/autopsy.mp4' : (t.bunnyVideoId ? `https://iframe.mediadelivery.net/embed/764331/${t.bunnyVideoId}` : (t.contentType === 'video' ? '/autopsy.mp4' : ''))),
          bunnyVideoId: t.bunnyVideoId || (t.videoUrl?.match(/embed\/\d+\/([a-zA-Z0-9-]+)/)?.[1]),
          thumbnail: t.thumbnail || (t.contentType === 'video' || t.type === 'VIDEO_STREAM' ? '/autop.png' : ''),
          order: t.order || (tIdx + 1),
          status: (t.status?.toLowerCase() === 'draft' ? 'draft' : 'published') as 'draft' | 'published',
        }))
      }));

      setModules(mappedModules);
      setInitialModules(JSON.parse(JSON.stringify(mappedModules)));
    };

    const existing = getCourse(courseId);
    if (existing && existing.modules && existing.modules.length > 0) {
      populateCourse(existing);
    } else {
      api.get(`/courses/${courseId}`)
        .then((res) => {
          if (res?.data) {
            const mapped = mapBackendCourseToFrontend(res.data);
            populateCourse(mapped);
          }
        })
        .catch((err) => {
          console.warn('Failed to load course details from API:', err);
        });
    }
  }, [isEditing, courseId, getCourse]);

  // Support deep linking directly to the Introductory Content uploader (#course-intro)
  useEffect(() => {
    if (window.location.hash !== '#course-intro') return;
    const timer = window.setTimeout(() => {
      document.getElementById('course-intro')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [isEditing, courseId]);

  // MODULE HANDLERS
  const openAddModuleModal = () => {
    setEditingModuleId(null);
    setModuleTitle('');
    setModuleDescription('');
    setModuleIsFreePreview(false);
    setShowModuleModal(true);
  };

  const openEditModuleModal = (mod: CourseModule) => {
    setEditingModuleId(mod.id);
    setModuleTitle(mod.title);
    setModuleDescription(mod.description);
    setModuleIsFreePreview(Boolean(mod.isFreePreview));
    setShowModuleModal(true);
  };

  const handleSaveModule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!moduleTitle.trim()) return;

    if (moduleIsFreePreview) {
      // Module serves as the free public intro; clear standalone course-level intro to prevent duplication
      setIntroType('none');
      setIntroTitle('');
      setIntroDescription('');
      setIntroVideoUrl('');
      setIntroStreamUrl('');
      setIntroBunnyVideoId('');
      setIntroVideoFileName(null);
      setIntroDocumentUrl('');
      setIntroDocumentName('');
      setIntroDocumentMimeType('');
      setIntroDocumentHtml('');
    }

    if (editingModuleId) {
      setModules((prev) =>
        prev.map((m) =>
          m.id === editingModuleId
            ? { ...m, title: moduleTitle, description: moduleDescription, isFreePreview: moduleIsFreePreview }
            : moduleIsFreePreview
            ? { ...m, isFreePreview: false }
            : m
        )
      );
    } else {
      const newModuleNum = modules.length + 1;
      const newMod: CourseModule = {
        id: `mod-${Date.now().toString().slice(-4)}`,
        moduleNumber: newModuleNum,
        title: moduleTitle,
        subtitle: `Module ${newModuleNum} Learning Path`,
        description: moduleDescription,
        duration: '2h 00m',
        cmeCredits: 4,
        order: newModuleNum,
        status: 'published',
        isFreePreview: moduleIsFreePreview,
        topics: []
      };
      setModules((prev) =>
        moduleIsFreePreview
          ? [...prev.map((m) => ({ ...m, isFreePreview: false })), newMod]
          : [...prev, newMod]
      );
    }

    setShowModuleModal(false);
  };

  const handleDeleteModule = (modId: string) => {
    setModules((prev) => {
      const filtered = prev.filter((m) => m.id !== modId);
      return filtered.map((m, idx) => ({
        ...m,
        moduleNumber: idx + 1,
        order: idx + 1
      }));
    });
  };

  const requestReorderModule = (modId: string, direction: 'up' | 'down') => {
    const index = modules.findIndex((m) => m.id === modId);
    if (index === -1) return;
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= modules.length) return;

    const currentMod = modules[index];
    const swapMod = modules[targetIndex];
    setPendingReorder({
      kind: 'module',
      modId,
      title: currentMod.title || `Module ${index + 1}`,
      direction,
      fromPos: index + 1,
      toPos: targetIndex + 1,
      swapWithTitle: swapMod.title || `Module ${targetIndex + 1}`,
    });
  };

  const handleReorderModule = (modId: string, direction: 'up' | 'down') => {
    setModules((prev) => {
      const index = prev.findIndex((m) => m.id === modId);
      if (index === -1) return prev;
      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= prev.length) return prev;

      const newArr = [...prev];
      const temp = newArr[index];
      newArr[index] = newArr[targetIndex];
      newArr[targetIndex] = temp;

      return newArr.map((m, idx) => ({
        ...m,
        moduleNumber: idx + 1,
        order: idx + 1
      }));
    });
  };

  // MODULE ASSIGNMENT HANDLERS
  const openEditAssignmentModal = (modId: string) => {
    const mod = modules.find((m) => m.id === modId);
    if (!mod) return;
    setTargetModuleIdForAssignment(modId);
    if (mod.assignment) {
      setAssignmentTitle(mod.assignment.title || `Module ${mod.moduleNumber} Case Assignment`);
      setAssignmentDescription(mod.assignment.description || '');
      setAssignmentInstructionsInput(mod.assignment.instructions || '');
      setAssignmentDueDate(mod.assignment.dueDate || '');
      setAssignmentTotalMarks(mod.assignment.totalMarks || 100);
      setAssignmentPdfUrl(mod.assignment.templateFileUrl || '');
      setAssignmentPdfFileName(mod.assignment.templateFileName || null);
    } else {
      setAssignmentTitle(`Module ${mod.moduleNumber} Case Assignment`);
      setAssignmentDescription('');
      setAssignmentInstructionsInput('');
      setAssignmentDueDate('');
      setAssignmentTotalMarks(100);
      setAssignmentPdfUrl('');
      setAssignmentPdfFileName(null);
    }
    setIsUploadingAssignmentPdf(false);
    setAssignmentPdfProgress(0);
    setAssignmentPdfError(null);
    setShowAssignmentModal(true);
  };

  const handleAssignmentPdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    if (file.type !== 'application/pdf') {
      setAssignmentPdfError('Please select a valid PDF file (.pdf only).');
      return;
    }

    const MAX_SIZE = 50 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      setAssignmentPdfError('PDF file exceeds maximum allowed size of 50MB.');
      return;
    }

    setAssignmentPdfFileName(file.name);
    setIsUploadingAssignmentPdf(true);
    setAssignmentPdfProgress(0);
    setAssignmentPdfError(null);

    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await api.upload<{ url: string; fileName: string }>(
        '/courses/upload-media',
        formData,
        (percent) => setAssignmentPdfProgress(percent)
      );
      if (res && res.data && res.data.url) {
        setAssignmentPdfUrl(res.data.url);
        setAssignmentPdfFileName(res.data.fileName || file.name);
        setAssignmentPdfProgress(100);
      } else {
        throw new Error(res?.message || 'Failed to upload assignment document.');
      }
    } catch (err: any) {
      console.warn('Backend upload failed, converting to Data URL fallback:', err);
      const reader = new FileReader();
      reader.onload = () => {
        setAssignmentPdfUrl(reader.result as string);
        setAssignmentPdfFileName(file.name);
        setAssignmentPdfProgress(100);
        setIsUploadingAssignmentPdf(false);
      };
      reader.onerror = () => {
        setAssignmentPdfError('Failed to read and process PDF file.');
        setIsUploadingAssignmentPdf(false);
      };
      reader.readAsDataURL(file);
      return;
    } finally {
      setIsUploadingAssignmentPdf(false);
    }
  };

  const handleRemoveAssignmentPdf = async () => {
    const urlToDelete = assignmentPdfUrl;
    setAssignmentPdfUrl('');
    setAssignmentPdfFileName(null);
    setAssignmentPdfError(null);
    if (urlToDelete && urlToDelete.startsWith('http')) {
      try {
        await api.post('/courses/delete-media', { url: urlToDelete, provider: 'cloudinary' });
      } catch (err) {
        console.warn('Failed to delete assignment PDF from storage:', err);
      }
    }
  };

  const handleSaveAssignment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetModuleIdForAssignment) return;
    if (!assignmentTitle.trim()) {
      setAssignmentPdfError('Please provide an assignment title.');
      return;
    }

    setModules((prev) =>
      prev.map((m) => {
        if (m.id === targetModuleIdForAssignment) {
          const updatedAssignment: ModuleAssignment = {
            id: m.assignment?.id || `asgn-${m.id}`,
            moduleId: m.id,
            title: assignmentTitle.trim(),
            description: assignmentDescription.trim(),
            instructions: assignmentInstructionsInput.trim(),
            totalMarks: Number(assignmentTotalMarks) || 100,
            dueDate: assignmentDueDate.trim() || undefined,
            templateFileName: assignmentPdfFileName || undefined,
            templateFileUrl: assignmentPdfUrl || undefined,
            submissionStatus: m.assignment?.submissionStatus || 'pending',
          };
          return {
            ...m,
            assignment: updatedAssignment,
          };
        }
        return m;
      })
    );

    setShowAssignmentModal(false);
  };

  // MODULE ASSESSMENT HANDLERS
  const openEditAssessmentModal = (modId: string) => {
    const mod = modules.find((m) => m.id === modId);
    if (!mod) return;
    setTargetModuleIdForAssessment(modId);
    setActiveAssessmentTab('settings');
    setIsAddingQuestion(false);
    setEditingQuestionId(null);
    setAssessmentError(null);
    setQFormError(null);

    if (mod.test) {
      setAssessmentTitle(mod.test.title || `Module ${mod.moduleNumber} Practice Quiz`);
      setAssessmentDescription(mod.test.description || '');
      setAssessmentDurationMinutes(mod.test.durationMinutes || 20);
      setAssessmentPassingScorePercent(mod.test.passingScorePercent || 70);
    } else {
      setAssessmentTitle(`Module ${mod.moduleNumber} Practice Quiz`);
      setAssessmentDescription('Formative assessment testing module core competencies with unlimited practice retakes.');
      setAssessmentDurationMinutes(20);
      setAssessmentPassingScorePercent(70);
    }

    setShowAssessmentModal(true);
  };

  // Question Options Helper
  const updateQOptionLabels = (opts: QuestionOption[]) => {
    return opts.map((opt, idx) => ({
      ...opt,
      label: String.fromCharCode(65 + idx)
    }));
  };

  const handleAddQOption = () => {
    const nextChar = String.fromCharCode(65 + qOptions.length);
    const newOpt: QuestionOption = {
      id: `opt-${Date.now()}-${qOptions.length + 1}`,
      label: nextChar,
      text: ''
    };
    setQOptions(updateQOptionLabels([...qOptions, newOpt]));
  };

  const handleRemoveQOption = (id: string) => {
    if (qOptions.length <= 2) {
      setQFormError('A minimum of 2 options is required.');
      return;
    }
    const filtered = qOptions.filter((o) => o.id !== id);
    setQOptions(updateQOptionLabels(filtered));

    if (qSingleCorrect === id) {
      setQSingleCorrect('');
    }
    setQMultipleCorrect((prev) => prev.filter((oId) => oId !== id));
  };

  const handleQOptionTextChange = (id: string, text: string) => {
    setQOptions((prev) =>
      prev.map((o) => (o.id === id ? { ...o, text } : o))
    );
  };

  const resetQuestionForm = () => {
    setEditingQuestionId(null);
    setQType('single');
    setQText('');
    setQMarks(1);
    setQExplanation('');
    setQOptions([
      { id: 'opt-a', label: 'A', text: '' },
      { id: 'opt-b', label: 'B', text: '' },
      { id: 'opt-c', label: 'C', text: '' },
      { id: 'opt-d', label: 'D', text: '' },
    ]);
    setQSingleCorrect('');
    setQMultipleCorrect([]);
    setQStatement1('');
    setQStatement2('');
    setQTfCorrect('');
    setQFormError(null);
    setIsAddingQuestion(false);
  };

  const openAddQuestionForm = () => {
    resetQuestionForm();
    setIsAddingQuestion(true);
  };

  const openEditQuestionForm = (q: BankQuestion) => {
    setEditingQuestionId(q.id);
    setQType(q.type);
    setQText(q.text);
    setQMarks(q.marks || 1);
    setQExplanation(q.explanation || '');
    if (q.type === 'single') {
      setQOptions(q.options || []);
      setQSingleCorrect(q.correctAnswer || '');
    } else if (q.type === 'multiple') {
      setQOptions(q.options || []);
      setQMultipleCorrect(q.correctAnswers || []);
    } else if (q.type === 'true_false') {
      setQStatement1(q.statements ? q.statements[0] : '');
      setQStatement2(q.statements ? q.statements[1] : '');
      setQTfCorrect(q.correctAnswer || '');
    }
    setQFormError(null);
    setIsAddingQuestion(true);
  };

  const handleSaveQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    setQFormError(null);

    if (!qText.trim()) {
      setQFormError('Please enter the question text.');
      return;
    }

    if (qType === 'single') {
      const emptyOpt = qOptions.find((o) => !o.text.trim());
      if (emptyOpt) {
        setQFormError(`Option ${emptyOpt.label} text cannot be empty.`);
        return;
      }
      if (!qSingleCorrect) {
        setQFormError('Please select a correct answer radio button for Single Choice.');
        return;
      }
    } else if (qType === 'multiple') {
      const emptyOpt = qOptions.find((o) => !o.text.trim());
      if (emptyOpt) {
        setQFormError(`Option ${emptyOpt.label} text cannot be empty.`);
        return;
      }
      if (qMultipleCorrect.length === 0) {
        setQFormError('Please check at least one correct answer for Multiple Response.');
        return;
      }
    } else if (qType === 'true_false') {
      if (!qStatement1.trim() || !qStatement2.trim()) {
        setQFormError('Both Statement 1 and Statement 2 are required for True/False Combination.');
        return;
      }
      if (!qTfCorrect) {
        setQFormError('Please select the correct answer combination (A, B, C, or D).');
        return;
      }
    }

    const targetMod = modules.find((m) => m.id === targetModuleIdForAssessment);
    const questionPayload: Omit<BankQuestion, 'id' | 'createdAt'> = {
      courseId: courseId || 'course-default',
      courseName: courseName.trim() || 'Course Assessment',
      moduleId: targetModuleIdForAssessment || '',
      moduleName: targetMod ? `Module 0${targetMod.moduleNumber}: ${targetMod.title}` : 'Module Assessment',
      type: qType,
      text: qText.trim(),
      marks: Number(qMarks) || 1,
      explanation: qExplanation.trim() ? qExplanation.trim() : undefined,
      status: 'active',
      ...(qType === 'single' && {
        options: qOptions,
        correctAnswer: qSingleCorrect
      }),
      ...(qType === 'multiple' && {
        options: qOptions,
        correctAnswers: qMultipleCorrect
      }),
      ...(qType === 'true_false' && {
        statements: [qStatement1.trim(), qStatement2.trim()],
        correctAnswer: qTfCorrect
      })
    };

    if (editingQuestionId) {
      updateQuestion(editingQuestionId, questionPayload);
    } else {
      addQuestion(questionPayload);
    }

    resetQuestionForm();
  };

  const handleSaveAssessment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetModuleIdForAssessment) return;
    if (!assessmentTitle.trim()) {
      setAssessmentError('Please provide an assessment title.');
      return;
    }

    const currentModuleQuestions = bankQuestions.filter(
      (q) => q.moduleId === targetModuleIdForAssessment
    );
    const questionsCount = currentModuleQuestions.length > 0 ? currentModuleQuestions.length : 5;

    setModules((prev) =>
      prev.map((m) => {
        if (m.id === targetModuleIdForAssessment) {
          const updatedTest: ModuleTest = {
            id: m.test?.id || `test-${m.id}`,
            moduleId: m.id,
            title: assessmentTitle.trim(),
            description: assessmentDescription.trim(),
            durationMinutes: Number(assessmentDurationMinutes) || 20,
            totalQuestions: questionsCount,
            passingScorePercent: Number(assessmentPassingScorePercent) || 70,
            unlimitedRetakes: true,
            status: m.test?.status || 'not_attempted'
          };
          return {
            ...m,
            test: updatedTest,
          };
        }
        return m;
      })
    );

    setShowAssessmentModal(false);
  };

  // TOPIC HANDLERS
  const openAddTopicModal = (modId: string) => {
    setTargetModuleIdForTopic(modId);
    setEditingTopicId(null);
    setTopicTitle('');
    setTopicDescription('');
    setTopicContentType('theory');
    setTopicContent('');
    setTopicVideoUrl('');
    setTopicStreamUrl('');
    setTopicBunnyVideoId(null);
    setRequiredWatchPercentage(99);
    setAssignmentInstructions('');
    setSubmissionInstructions('');
    setReferenceAttachmentName('');
    setTopicThumbnail('');
    setTopicStatus('published');
    setUploadedVideoFileName(null);
    setIsUploadingVideo(false);
    setVideoUploadProgress(0);
    setVideoUploadError(null);
    if (thumbnailLocalPreview) {
      URL.revokeObjectURL(thumbnailLocalPreview);
      setThumbnailLocalPreview(null);
    }
    setUploadedThumbnailFileName(null);
    setIsUploadingThumbnail(false);
    setThumbnailUploadProgress(0);
    setThumbnailUploadError(null);
    setTopicTheoryFormat('text');
    setTopicPdfUrl('');
    setTopicPdfFileName(null);
    setIsUploadingPdf(false);
    setPdfUploadProgress(0);
    setPdfUploadError(null);
    setTopicBunnyVideoId(null);
    setIsPreviewPlaying(false);
    setShowTopicModal(true);
  };

  const openEditTopicModal = (modId: string, top: Topic) => {
    if (thumbnailLocalPreview) {
      URL.revokeObjectURL(thumbnailLocalPreview);
      setThumbnailLocalPreview(null);
    }
    setTargetModuleIdForTopic(modId);
    setEditingTopicId(top.id);
    setTopicTitle(top.title || '');
    setTopicDescription(top.description || top.content || '');
    const normalizedType = ((top.contentType as string) === 'description' || top.contentType === 'theory') ? 'theory' : top.contentType;
    setTopicContentType(normalizedType);
    setTopicContent(top.content || top.description || '');
    setTopicPdfUrl(top.pdfUrl || '');
    setTopicPdfFileName(top.pdfFileName || (top.pdfUrl ? top.pdfUrl.split('/').pop()?.split('?')[0] || 'Document.pdf' : null));
    setTopicTheoryFormat(top.pdfUrl ? 'pdf' : 'text');
    setIsUploadingPdf(false);
    setPdfUploadProgress(0);
    setPdfUploadError(null);
    setIsPreviewPlaying(false);

    // Resolve existing video URL & Bunny ID
    const rawVideoUrl = top.videoUrl || (top.bunnyVideoId?.startsWith('pmct-') ? '/autopsy.mp4' : (top.bunnyVideoId ? `https://iframe.mediadelivery.net/embed/764331/${top.bunnyVideoId}` : (normalizedType === 'video' ? '/autopsy.mp4' : '')));
    const norm = normalizeVideoUrl(rawVideoUrl);
    const resolvedVideoUrl = norm.url || rawVideoUrl;
    const resolvedBunnyId = top.bunnyVideoId || norm.bunnyVideoId || (resolvedVideoUrl?.match(/embed\/\d+\/([a-zA-Z0-9-]+)/)?.[1]) || null;
    setTopicVideoUrl(resolvedVideoUrl);
    setTopicStreamUrl(normalizeBunnyStreamUrl(top.streamUrl));
    setTopicBunnyVideoId(resolvedBunnyId);

    setRequiredWatchPercentage(99);
    setAssignmentInstructions(top.assignmentInstructions || '');
    setSubmissionInstructions(top.submissionInstructions || '');
    setReferenceAttachmentName(top.referenceAttachmentName || '');

    // Resolve existing thumbnail
    const resolvedThumbnail = top.thumbnail || (normalizedType === 'video' ? '/autop.png' : '');
    setTopicThumbnail(resolvedThumbnail);
    setTopicStatus(top.status || 'published');

    // Always reset in-flight/stuck upload states
    setIsUploadingVideo(false);
    setVideoUploadProgress(0);
    setVideoUploadError(null);
    setIsUploadingThumbnail(false);
    setThumbnailUploadProgress(0);
    setThumbnailUploadError(null);

    // Set display file name for uploaded video asset
    if (resolvedBunnyId) {
      setUploadedVideoFileName(`Bunny Stream DRM Video (${resolvedBunnyId.slice(0, 8)}...)`);
    } else if (resolvedVideoUrl) {
      setUploadedVideoFileName(resolvedVideoUrl.split('/').pop()?.split('?')[0] || 'Uploaded Video');
    } else {
      setUploadedVideoFileName(null);
    }

    // Set display file name for uploaded thumbnail asset
    if (resolvedThumbnail) {
      setUploadedThumbnailFileName(resolvedThumbnail.split('/').pop()?.split('?')[0] || 'Uploaded Thumbnail');
    } else {
      setUploadedThumbnailFileName(null);
    }

    setShowTopicModal(true);
  };

  const handleSaveTopic = (e: React.FormEvent) => {
    e.preventDefault();
    if (!topicTitle.trim() || !targetModuleIdForTopic) return;
    if (isUploadingVideo || isUploadingThumbnail || isUploadingPdf) return;

    let finalVideoUrl: string | undefined = undefined;
    let extractedBunnyId: string | undefined = undefined;

    if (topicContentType === 'video' && topicVideoUrl.trim()) {
      const norm = normalizeVideoUrl(topicVideoUrl.trim());
      finalVideoUrl = norm.url;
      extractedBunnyId = topicBunnyVideoId || norm.bunnyVideoId || (finalVideoUrl.match(/embed\/\d+\/([a-zA-Z0-9-]+)/)?.[1]) || undefined;
    }

    setModules((prev) =>
      prev.map((m) => {
        if (m.id === targetModuleIdForTopic) {
          if (editingTopicId) {
            const updatedTopics = m.topics.map((t) =>
              t.id === editingTopicId
                ? {
                  ...t,
                  title: topicTitle,
                  description: topicDescription,
                  contentType: topicContentType,
                  content: topicContentType === 'theory' ? (topicContent.trim() || undefined) : (topicContent.trim() || topicDescription || undefined),
                  pdfUrl: topicPdfUrl || undefined,
                  pdfFileName: topicPdfFileName || undefined,
                  videoUrl: finalVideoUrl,
                  bunnyVideoId: extractedBunnyId,
                  requiredWatchPercentage: topicContentType === 'video' ? 99 : undefined,
                  assignmentInstructions: topicContentType === 'assignment' ? (assignmentInstructions.trim() || undefined) : undefined,
                  submissionInstructions: topicContentType === 'assignment' ? (submissionInstructions.trim() || undefined) : undefined,
                  referenceAttachmentName: topicContentType === 'assignment' ? (referenceAttachmentName.trim() || undefined) : undefined,
                  thumbnail: topicThumbnail || undefined,
                  status: topicStatus
                }
                : t
            );
            return { ...m, topics: updatedTopics };
          } else {
            const nextOrder = m.topics.length + 1;
            const newTopic: Topic = {
              id: `t-${Date.now().toString().slice(-4)}`,
              title: topicTitle,
              description: topicDescription,
              contentType: topicContentType,
              content: topicContentType === 'theory' ? (topicContent.trim() || undefined) : (topicContent.trim() || topicDescription || undefined),
              pdfUrl: topicPdfUrl || undefined,
              pdfFileName: topicPdfFileName || undefined,
              videoUrl: finalVideoUrl,
              bunnyVideoId: extractedBunnyId,
              requiredWatchPercentage: topicContentType === 'video' ? 99 : undefined,
              assignmentInstructions: topicContentType === 'assignment' ? (assignmentInstructions.trim() || undefined) : undefined,
              submissionInstructions: topicContentType === 'assignment' ? (submissionInstructions.trim() || undefined) : undefined,
              referenceAttachmentName: topicContentType === 'assignment' ? (referenceAttachmentName.trim() || undefined) : undefined,
              thumbnail: topicThumbnail || undefined,
              order: nextOrder,
              status: topicStatus
            };
            return { ...m, topics: [...m.topics, newTopic] };
          }
        }
        return m;
      })
    );

    setShowTopicModal(false);
  };

  const handleDeleteTopic = (modId: string, topicId: string) => {
    // Delete associated media from cloud storage if uploaded
    const targetModule = modules.find((m) => m.id === modId);
    const targetTopic = targetModule?.topics.find((t) => t.id === topicId);
    if (targetTopic) {
      if (targetTopic.videoUrl || targetTopic.bunnyVideoId) {
        api.post('/courses/delete-media', {
          url: targetTopic.videoUrl,
          bunnyVideoId: targetTopic.bunnyVideoId,
          provider: 'bunny',
        }).catch((err) => console.warn('Failed to delete video on topic delete:', err));
      }
      if (targetTopic.thumbnail && targetTopic.thumbnail.includes('cloudinary')) {
        api.post('/courses/delete-media', {
          url: targetTopic.thumbnail,
          provider: 'cloudinary',
        }).catch((err) => console.warn('Failed to delete thumbnail on topic delete:', err));
      }
    }

    setModules((prev) =>
      prev.map((m) => {
        if (m.id === modId) {
          const filtered = m.topics.filter((t) => t.id !== topicId);
          const reindexed = filtered.map((t, idx) => ({ ...t, order: idx + 1 }));
          return { ...m, topics: reindexed };
        }
        return m;
      })
    );
  };

  const requestReorderTopic = (modId: string, topicId: string, direction: 'up' | 'down') => {
    const modIndex = modules.findIndex((m) => m.id === modId);
    const mod = modIndex >= 0 ? modules[modIndex] : null;
    if (!mod) return;

    const index = mod.topics.findIndex((t) => t.id === topicId);
    if (index === -1) return;
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= mod.topics.length) return;

    const currentTopic = mod.topics[index];
    const swapTopic = mod.topics[targetIndex];
    setPendingReorder({
      kind: 'topic',
      modId,
      topicId,
      title: currentTopic.title || `Topic ${index + 1}`,
      direction,
      fromPos: index + 1,
      toPos: targetIndex + 1,
      swapWithTitle: swapTopic.title || `Topic ${targetIndex + 1}`,
      moduleLabel: `${getModuleDisplayMeta(modules, modIndex).shortLabel}: ${mod.title}`,
    });
  };

  const confirmPendingReorder = () => {
    if (!pendingReorder) return;
    if (pendingReorder.kind === 'module') {
      handleReorderModule(pendingReorder.modId, pendingReorder.direction);
    } else {
      handleReorderTopic(pendingReorder.modId, pendingReorder.topicId, pendingReorder.direction);
    }
    setPendingReorder(null);
  };

  const handleReorderTopic = (modId: string, topicId: string, direction: 'up' | 'down') => {
    setModules((prev) =>
      prev.map((m) => {
        if (m.id === modId) {
          const index = m.topics.findIndex((t) => t.id === topicId);
          if (index === -1) return m;
          const targetIndex = direction === 'up' ? index - 1 : index + 1;
          if (targetIndex < 0 || targetIndex >= m.topics.length) return m;

          const newTopics = [...m.topics];
          const temp = newTopics[index];
          newTopics[index] = newTopics[targetIndex];
          newTopics[targetIndex] = temp;

          const reindexed = newTopics.map((t, idx) => ({ ...t, order: idx + 1 }));
          return { ...m, topics: reindexed };
        }
        return m;
      })
    );
  };

  // SAVE COURSE
  const onFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    if (!courseName.trim()) {
      setValidationError('Please enter a Course Name.');
      return;
    }

    if (!description.trim()) {
      setValidationError('Please enter a Course Description.');
      return;
    }

    const parsedDurNum = Number(durationValue);
    if (!durationValue.trim() || !Number.isFinite(parsedDurNum) || parsedDurNum <= 0) {
      setValidationError('Please enter a valid Course Duration greater than 0.');
      return;
    }

    if (modules.length === 0) {
      setValidationError('Please add at least 1 module to the course curriculum.');
      return;
    }

    // Prompt admin confirmation only when newly publishing to Landing Page
    const wasAlreadyLiveOnLanding =
      isEditing &&
      initialCourseMeta?.status === 'published' &&
      initialCourseMeta?.isPublishedOnLanding === true;
    if (isPublishedOnLanding && status === 'published' && !wasAlreadyLiveOnLanding) {
      setShowPublishConfirmModal(true);
    } else {
      executeSaveCourse(isPublishedOnLanding);
    }
  };

  const executeSaveCourse = async (publishOnLanding: boolean = isPublishedOnLanding) => {
    setShowPublishConfirmModal(false);
    setIsSaving(true);
    setValidationError(null);

    const activeFreePreviewMod = modules.find((m) => Boolean(m.isFreePreview));
    const effectiveIntroType: IntroContentType = activeFreePreviewMod ? 'none' : introType;
    const effectiveIntroTitle = activeFreePreviewMod ? '' : introTitle;
    const effectiveIntroDescription = activeFreePreviewMod ? '' : introDescription;
    const effectiveIntroVideoUrl = effectiveIntroType === 'video' ? introVideoUrl : '';
    const effectiveIntroBunnyVideoId = effectiveIntroType === 'video' ? introBunnyVideoId : '';
    const effectiveIntroDocumentUrl = effectiveIntroType === 'document' ? introDocumentUrl : '';
    const effectiveIntroDocumentName = effectiveIntroType === 'document' ? introDocumentName : '';
    const effectiveIntroDocumentMimeType = effectiveIntroType === 'document' ? introDocumentMimeType : '';
    const effectiveIntroDocumentHtml = effectiveIntroType === 'document' ? introDocumentHtml : '';

    try {
      if (isEditing && courseId) {
        // 1. Update Course metadata ONLY IF CHANGED
        const isCourseMetaChanged = !initialCourseMeta ||
          courseName.trim() !== initialCourseMeta.name.trim() ||
          (shortDescription || '').trim() !== (initialCourseMeta.shortDescription || '').trim() ||
          description.trim() !== initialCourseMeta.description.trim() ||
          duration.trim() !== initialCourseMeta.duration.trim() ||
          (courseThumbnailUrl || '') !== (initialCourseMeta.thumbnailUrl || '') ||
          status !== initialCourseMeta.status ||
          courseFee !== initialCourseMeta.fee ||
          publishOnLanding !== initialCourseMeta.isPublishedOnLanding ||
          order !== initialCourseMeta.order ||
          effectiveIntroType !== initialCourseMeta.introType ||
          (effectiveIntroTitle || '').trim() !== (initialCourseMeta.introTitle || '').trim() ||
          (effectiveIntroDescription || '').trim() !== (initialCourseMeta.introDescription || '').trim() ||
          (effectiveIntroVideoUrl || '') !== (initialCourseMeta.introVideoUrl || '') ||
          (effectiveIntroBunnyVideoId || '') !== (initialCourseMeta.introBunnyVideoId || '') ||
          (effectiveIntroDocumentUrl || '') !== (initialCourseMeta.introDocumentUrl || '') ||
          (effectiveIntroDocumentName || '') !== (initialCourseMeta.introDocumentName || '');

        if (isCourseMetaChanged) {
          await api.put(`/courses/${courseId}`, {
            title: courseName,
            shortDescription: shortDescription || null,
            description,
            duration,
            thumbnailUrl: courseThumbnailUrl || null,
            status: status === 'draft' ? 'DRAFT' : 'PUBLISHED',
            fee: courseFee,
            currency: 'GBP',
            isPublishedOnLanding: publishOnLanding,
            order,
            introType: effectiveIntroType.toUpperCase(),
            introTitle: effectiveIntroTitle || null,
            introDescription: effectiveIntroDescription || null,
            introVideoUrl: effectiveIntroType === 'video' ? (effectiveIntroVideoUrl || null) : null,
            introBunnyVideoId: effectiveIntroType === 'video' ? (effectiveIntroBunnyVideoId || null) : null,
            introDocumentUrl: effectiveIntroType === 'document' ? (effectiveIntroDocumentUrl || null) : null,
            introDocumentName: effectiveIntroType === 'document' ? (effectiveIntroDocumentName || null) : null,
            introDocumentMimeType: effectiveIntroType === 'document' ? (effectiveIntroDocumentMimeType || null) : null,
            introDocumentHtml: effectiveIntroType === 'document' ? (effectiveIntroDocumentHtml || null) : null,
          });
        }

        // 2. Identify deleted modules and delete them from DB
        const currentModuleIds = new Set(modules.map((m) => m.id));
        for (const initialMod of initialModules) {
          if (!currentModuleIds.has(initialMod.id) && !initialMod.id.startsWith('mod-')) {
            try {
              await api.delete(`/courses/modules/${initialMod.id}`);
            } catch (err) {
              console.warn(`Could not delete module ${initialMod.id}:`, err);
            }
          }
        }

        // 3. Process current modules (Create new ones, update existing ones ONLY IF CHANGED)
        for (let modIdx = 0; modIdx < modules.length; modIdx++) {
          const mod = modules[modIdx];
          let activeModId = mod.id;

          if (mod.id.startsWith('mod-')) {
            // New Module -> Create in DB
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
            activeModId = modRes.data.id;
          } else {
            // Check if existing module has actually changed
            const initialMod = initialModules.find((im) => im.id === mod.id);
            const isModuleChanged = !initialMod ||
              initialMod.title !== mod.title ||
              (initialMod.subtitle || '') !== (mod.subtitle || '') ||
              (initialMod.description || '') !== (mod.description || '') ||
              initialMod.order !== (modIdx + 1) ||
              initialMod.status !== mod.status ||
              initialMod.duration !== mod.duration ||
              initialMod.cmeCredits !== mod.cmeCredits ||
              Boolean(initialMod.isFreePreview) !== Boolean(mod.isFreePreview);

            if (isModuleChanged) {
              await api.put(`/courses/modules/${mod.id}`, {
                title: mod.title,
                subtitle: mod.subtitle || null,
                description: mod.description || null,
                duration: mod.duration || '2h 00m',
                cmeCredits: mod.cmeCredits ?? 4,
                order: modIdx + 1,
                status: mod.status === 'draft' ? 'DRAFT' : 'PUBLISHED',
                isFreePreview: Boolean(mod.isFreePreview),
              });
            }
          }

          // Handle deleted topics within this module
          const initialMod = initialModules.find((im) => im.id === mod.id);
          if (initialMod) {
            const currentTopicIds = new Set(mod.topics.map((t) => t.id));
            for (const initTop of initialMod.topics) {
              if (!currentTopicIds.has(initTop.id) && !initTop.id.startsWith('t-')) {
                try {
                  await api.delete(`/courses/topics/${initTop.id}`);
                } catch (topDelErr) {
                  console.warn(`Could not delete topic ${initTop.id}:`, topDelErr);
                }
              }
            }
          }

          // Create or update topics ONLY IF CHANGED
          for (let topIdx = 0; topIdx < mod.topics.length; topIdx++) {
            const top = mod.topics[topIdx];
            const extractedBunnyId = top.bunnyVideoId || (top.videoUrl?.match(/embed\/\d+\/([a-zA-Z0-9-]+)/)?.[1]) || null;
            const newType = top.contentType === 'video' ? 'VIDEO_STREAM' : (top.contentType === 'assignment' ? 'DOWNLOADABLE_BRIEF' : 'PROTECTED_DOCUMENT');

            if (top.id.startsWith('t-')) {
              // New Topic -> Create in DB
              await api.post(`/courses/modules/${activeModId}/topics`, {
                title: top.title,
                description: top.description || null,
                type: newType,
                videoUrl: top.videoUrl || null,
                bunnyVideoId: extractedBunnyId,
                content: top.content || null,
                fileUrl: top.pdfUrl || null,
                status: top.status === 'draft' ? 'DRAFT' : 'PUBLISHED',
              });
            } else {
              // Check if topic actually changed compared to initial state
              const initTop = initialMod?.topics.find((it) => it.id === top.id);
              const isTopicChanged = !initTop ||
                initTop.title !== top.title ||
                (initTop.description || '') !== (top.description || '') ||
                initTop.contentType !== top.contentType ||
                (initTop.content || '') !== (top.content || '') ||
                (initTop.pdfUrl || '') !== (top.pdfUrl || '') ||
                (initTop.videoUrl || '') !== (top.videoUrl || '') ||
                (initTop.bunnyVideoId || '') !== (extractedBunnyId || '') ||
                initTop.order !== (topIdx + 1) ||
                initTop.status !== top.status;

              if (isTopicChanged) {
                await api.put(`/courses/topics/${top.id}`, {
                  title: top.title,
                  description: top.description || null,
                  type: newType,
                  videoUrl: top.videoUrl || null,
                  bunnyVideoId: extractedBunnyId,
                  content: top.content || null,
                  fileUrl: top.pdfUrl || null,
                  order: topIdx + 1,
                  status: top.status === 'draft' ? 'DRAFT' : 'PUBLISHED',
                });
              }
            }
          }

          // Save or update Module Assignment ONLY IF CHANGED or new
          if (mod.assignment) {
            const initialMod = initialModules.find((im) => im.id === mod.id);
            const initAsgn = initialMod?.assignment;
            const curAsgn = mod.assignment;

            const isAssignmentChanged = !initAsgn ||
              (initAsgn.title || '') !== (curAsgn.title || '') ||
              (initAsgn.description || '') !== (curAsgn.description || '') ||
              (initAsgn.instructions || '') !== (curAsgn.instructions || '') ||
              (initAsgn.totalMarks || 100) !== (curAsgn.totalMarks || 100) ||
              (initAsgn.dueDate || '') !== (curAsgn.dueDate || '') ||
              (initAsgn.templateFileName || '') !== (curAsgn.templateFileName || '') ||
              (initAsgn.templateFileUrl || '') !== (curAsgn.templateFileUrl || '');

            if (isAssignmentChanged || mod.id.startsWith('mod-')) {
              try {
                await api.put(`/courses/modules/${activeModId}/assignment`, {
                  title: curAsgn.title,
                  description: curAsgn.description || null,
                  instructions: curAsgn.instructions || '',
                  maxScore: curAsgn.totalMarks || 100,
                  dueDate: curAsgn.dueDate || null,
                  templateFileName: curAsgn.templateFileName || null,
                  templateFileUrl: curAsgn.templateFileUrl || null,
                });
              } catch (asgnErr) {
                console.warn(`Could not save assignment for module ${activeModId}:`, asgnErr);
              }
            }
          }
        }

        // Sync modules with client context and local cache without duplicate backend PUT
        await updateCourse(courseId, {
          name: courseName,
          title: courseName,
          shortDescription,
          description,
          duration,
          thumbnailUrl: courseThumbnailUrl || undefined,
          thumbnail: courseThumbnailUrl || undefined,
          status,
          fee: courseFee,
          currency: 'GBP',
          isPublishedOnLanding: publishOnLanding,
          order,
          introType: effectiveIntroType,
          introTitle: effectiveIntroTitle || undefined,
          introDescription: effectiveIntroDescription || undefined,
          introVideoUrl: effectiveIntroType === 'video' ? effectiveIntroVideoUrl : undefined,
          introBunnyVideoId: effectiveIntroType === 'video' ? effectiveIntroBunnyVideoId : undefined,
          introDocumentUrl: effectiveIntroType === 'document' ? effectiveIntroDocumentUrl : undefined,
          introDocumentName: effectiveIntroType === 'document' ? effectiveIntroDocumentName : undefined,
          introDocumentMimeType: effectiveIntroType === 'document' ? effectiveIntroDocumentMimeType : undefined,
          introDocumentHtml: effectiveIntroType === 'document' ? effectiveIntroDocumentHtml : undefined,
          modules,
        }, false);

        await refreshCourses();
        navigate(`/admin/courses/${courseId}`);
      } else {
        // Create new course with modules and topics through CourseContext.addCourse
        const coursePayload = {
          name: courseName,
          title: courseName,
          shortDescription,
          description,
          duration,
          thumbnailUrl: courseThumbnailUrl || undefined,
          thumbnail: courseThumbnailUrl || undefined,
          status,
          fee: courseFee,
          currency: 'GBP',
          isPublishedOnLanding: publishOnLanding,
          order,
          introType: effectiveIntroType,
          introTitle: effectiveIntroTitle || undefined,
          introDescription: effectiveIntroDescription || undefined,
          introVideoUrl: effectiveIntroType === 'video' ? effectiveIntroVideoUrl : undefined,
          introBunnyVideoId: effectiveIntroType === 'video' ? effectiveIntroBunnyVideoId : undefined,
          introDocumentUrl: effectiveIntroType === 'document' ? effectiveIntroDocumentUrl : undefined,
          introDocumentName: effectiveIntroType === 'document' ? effectiveIntroDocumentName : undefined,
          introDocumentMimeType: effectiveIntroType === 'document' ? effectiveIntroDocumentMimeType : undefined,
          introDocumentHtml: effectiveIntroType === 'document' ? effectiveIntroDocumentHtml : undefined,
          modules,
        };

        const created = await addCourse(coursePayload);
        await refreshCourses();
        navigate(`/admin/courses/${created.id}`);
      }
    } catch (err: any) {
      console.error('Failed to save course:', err);
      const msg = err.data?.message || err.message || 'An error occurred while saving the course to the database.';
      setValidationError(msg);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <AdminLayout
      title={isEditing ? 'Edit Course' : 'Add New Course'}
      subtitle={
        isEditing
          ? 'Modify course settings and curriculum hierarchy.'
          : 'Create a new course and build its modules and topic content structure.'
      }
    >
      <div className="space-y-6 pb-16">
        {/* Back Button */}
        <div className="flex items-center justify-between">
          <Link
            to="/admin/courses"
            className="inline-flex items-center space-x-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 bg-white border border-slate-200 px-3.5 py-2 rounded-xl transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Courses</span>
          </Link>
        </div>

        {/* Validation Error Notice */}
        {validationError && (
          <div className="bg-rose-50 border border-rose-200 text-rose-800 p-4 rounded-2xl flex items-center justify-between text-xs font-bold animate-fade-in">
            <div className="flex items-center space-x-2">
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
              <span>{validationError}</span>
            </div>
            <button onClick={() => setValidationError(null)} className="text-rose-500 hover:text-rose-800">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <form onSubmit={onFormSubmit} className="space-y-6">
          {/* COURSE GENERAL INFORMATION CARD */}
          <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200/80 shadow-xs space-y-6">
            <h3 className="text-base font-extrabold text-[#0A192F] pb-3 border-b border-slate-100 flex items-center justify-between">
              <span>Course Information</span>
              <span className="text-xs font-normal text-slate-500">
                Configure curriculum details, tuition pricing, and landing page visibility.
              </span>
            </h3>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#0A192F] mb-1.5">Course Name *</label>
                <input
                  type="text"
                  value={courseName}
                  onChange={(e) => setCourseName(e.target.value)}
                  placeholder="e.g. Virtual Autopsy – An Online Introduction"
                  className="w-full text-xs p-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-400 font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#0A192F] mb-1.5">Short Description</label>
                <input
                  type="text"
                  value={shortDescription}
                  onChange={(e) => setShortDescription(e.target.value)}
                  placeholder="Brief 1-line overview of the course scope..."
                  className="w-full text-xs p-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-400 text-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#0A192F] mb-1.5">Full Description</label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={4}
                  placeholder="Detailed course description, prerequisites, and learning objectives..."
                  className="w-full text-xs p-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-400 text-slate-800 leading-relaxed"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#0A192F] mb-1.5">Course Duration *</label>
                  <div className="flex items-stretch rounded-xl bg-slate-50 border border-slate-200 focus-within:ring-2 focus-within:ring-amber-400 overflow-hidden">
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={durationValue}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setDurationValue(raw);
                        const num = Number(raw);
                        if (raw.trim() && Number.isFinite(num) && num > 0) {
                          setDuration(formatCourseDuration(raw, durationUnit));
                        }
                      }}
                      placeholder="40"
                      className="w-full text-xs px-3 py-3 bg-transparent focus:outline-none text-slate-800 font-semibold min-w-0"
                    />
                    <select
                      aria-label="Course duration unit"
                      value={durationUnit}
                      onChange={(e) => {
                        const nextUnit = e.target.value as CourseDurationUnit;
                        setDurationUnit(nextUnit);
                        setDuration(formatCourseDuration(durationValue, nextUnit));
                      }}
                      className="bg-white border-l border-slate-200 px-3 py-3 text-xs font-bold text-[#0A192F] focus:outline-none cursor-pointer shrink-0"
                    >
                      <option value="Hrs">Hrs</option>
                      <option value="Days">Days</option>
                      <option value="Months">Months</option>
                    </select>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1">
                    Preview: <span className="font-semibold text-slate-700">{duration || '40Hrs'}</span> (Hrs, Days, Months)
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0A192F] mb-1.5">Course Fee (£ GBP) *</label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">£</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={courseFee}
                      onChange={(e) => setCourseFee(parseFloat(e.target.value) || 0)}
                      placeholder="750.00"
                      className="w-full text-xs pl-8 pr-3 py-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-400 text-slate-900 font-bold"
                    />
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1">Default is £750.00. Set to £1.00 for testing.</p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0A192F] mb-1.5">Landing Display Order</label>
                  <input
                    type="number"
                    min="1"
                    value={order}
                    onChange={(e) => setOrder(parseInt(e.target.value, 10) || 1)}
                    placeholder="1"
                    className="w-full text-xs p-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-400 text-slate-800 font-semibold"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">Order on Landing page (1 = first).</p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0A192F] mb-1.5">Publish Status</label>
                  <select
                    value={status}
                    onChange={(e) => {
                      const nextStatus = e.target.value as 'draft' | 'published';
                      setStatus(nextStatus);
                      if (nextStatus === 'published' && status === 'draft') {
                        setIsPublishedOnLanding(true);
                      }
                    }}
                    className="w-full text-xs p-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-400 text-slate-800 font-bold"
                  >
                    <option value="published">Published</option>
                    <option value="draft">Draft</option>
                  </select>
                </div>
              </div>

              {/* Publish to Landing Page Toggle Box */}
              <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 flex items-start space-x-3.5">
                <input
                  type="checkbox"
                  id="landingPageToggle"
                  checked={isPublishedOnLanding}
                  onChange={(e) => setIsPublishedOnLanding(e.target.checked)}
                  className="mt-0.5 w-4 h-4 text-amber-600 rounded border-slate-300 focus:ring-amber-500 cursor-pointer"
                />
                <div>
                  <label htmlFor="landingPageToggle" className="text-xs font-extrabold text-[#0A192F] cursor-pointer flex items-center space-x-1.5">
                    <Globe className="w-3.5 h-3.5 text-amber-600" />
                    <span>Publish Course on Public Landing Page & Student Catalog</span>
                  </label>
                  <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                    When checked, this course and its tuition fee (£{courseFee.toFixed(2)} GBP) will be featured on the public Landing Page and shown to existing students on their Dashboard under Available Courses.
                  </p>
                </div>
              </div>

              {/* COURSE COVER IMAGE (OPTIONAL) */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-2.5">
                <label className="block text-xs font-extrabold text-[#0A192F]">
                  Course Cover Image (Optional)
                </label>
                {courseThumbnailUrl ? (
                  <div className="flex items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200">
                    <div className="flex items-center space-x-3 min-w-0">
                      <img src={courseThumbnailUrl} alt="Course thumbnail" className="w-16 h-10 object-cover rounded-lg border border-slate-200 shrink-0" />
                      <span className="text-xs font-semibold text-slate-700 truncate">Cover image uploaded</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCourseThumbnailUrl('')}
                      className="text-xs font-bold text-rose-600 hover:text-rose-700 px-3 py-1 rounded-lg border border-rose-200 cursor-pointer shrink-0"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <label className="p-3 bg-white border border-dashed border-slate-300 hover:border-amber-500 rounded-xl flex items-center justify-center space-x-2 text-xs font-bold text-slate-600 cursor-pointer transition-colors">
                    {isUploadingCourseThumbnail ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
                        <span>Uploading Cover Image...</span>
                      </>
                    ) : (
                      <>
                        <ImageIcon className="w-4 h-4 text-amber-600" />
                        <span>+ Upload Course Thumbnail Image (JPG, PNG, WebP)</span>
                      </>
                    )}
                    <input type="file" accept="image/*" onChange={handleCourseThumbnailUpload} className="hidden" />
                  </label>
                )}
              </div>

              {/* FREE PUBLIC COURSE INTRODUCTION (UNIFIED: FIRST MODULE OR STANDALONE VIDEO/DOC) */}
              {(() => {
                const freePreviewMod = modules.find((m) => Boolean(m.isFreePreview));
                const previewVideoTopic = freePreviewMod?.topics?.find(
                  (t) => t.contentType === 'video' && ((t.videoUrl && t.videoUrl !== '/autopsy.mp4') || t.bunnyVideoId)
                );
                const previewDocTopic = freePreviewMod?.topics?.find(
                  (t) => t.pdfUrl || t.content || t.description
                );

                return (
                  <div id="course-intro" className="p-5 rounded-2xl bg-gradient-to-br from-emerald-50/60 to-slate-50 border border-emerald-200/90 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-emerald-200/70 pb-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Sparkles className="w-4 h-4 text-emerald-600" />
                          <h4 className="text-xs font-black uppercase tracking-wider text-[#0A192F]">
                            Introductory Content (Open & Free to Everyone)
                          </h4>
                          <span className="text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300 px-2 py-0.5 rounded-full">
                            Starts Course Before Module 01
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 mt-0.5">
                          Every course starts with Introductory Content (Video or .doc/.docx/.pdf Document) displayed free on the Landing Page, Overview, and Student Portal before Module 01. All modules below require payment.
                        </p>
                      </div>
                    </div>

                    {/* Unified Mode Selector (No Intro | Introduction Video | Introduction Document) */}
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setModules((prev) => prev.map((m) => ({ ...m, isFreePreview: false })));
                          setIntroType('none');
                        }}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all cursor-pointer border ${
                          !freePreviewMod && introType === 'none'
                            ? 'bg-[#0A192F] text-white border-[#0A192F] shadow-xs'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <X className={`w-3.5 h-3.5 ${!freePreviewMod && introType === 'none' ? 'text-amber-400' : 'text-slate-500'}`} />
                        <span>No Intro Media</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setModules((prev) => prev.map((m) => ({ ...m, isFreePreview: false })));
                          setIntroType('video');
                        }}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all cursor-pointer border ${
                          !freePreviewMod && introType === 'video'
                            ? 'bg-[#0A192F] text-white border-[#0A192F] shadow-xs'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <Video className={`w-3.5 h-3.5 ${!freePreviewMod && introType === 'video' ? 'text-amber-400' : 'text-slate-500'}`} />
                        <span>Introduction Video (.mp4 / .webm)</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setModules((prev) => prev.map((m) => ({ ...m, isFreePreview: false })));
                          setIntroType('document');
                        }}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all cursor-pointer border ${
                          !freePreviewMod && introType === 'document'
                            ? 'bg-[#0A192F] text-white border-[#0A192F] shadow-xs'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <FileText className={`w-3.5 h-3.5 ${!freePreviewMod && introType === 'document' ? 'text-amber-400' : 'text-slate-500'}`} />
                        <span>Introduction Document (.doc / .docx / .pdf)</span>
                      </button>
                    </div>

                    {freePreviewMod ? (
                      <div className="p-4 rounded-xl bg-white border border-emerald-200 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center space-x-2">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span className="text-xs font-extrabold text-[#0A192F]">
                              Public Intro linked to Module {freePreviewMod.moduleNumber}: {freePreviewMod.title}
                            </span>
                          </div>
                          <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                            Synced with Module {freePreviewMod.moduleNumber}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 leading-relaxed">
                          Module {freePreviewMod.moduleNumber} is already marked <strong className="text-emerald-800">Free Public Intro</strong> in the curriculum below. Its intro content is shown automatically on the Landing Page & Course Overview — no separate upload is needed here.
                        </p>
                        {previewVideoTopic ? (
                          <CourseIntroViewer
                            course={{
                              id: courseId,
                              title: courseName,
                              thumbnailUrl: courseThumbnailUrl,
                              introType: 'video',
                              introTitle: freePreviewMod.title || previewVideoTopic.title,
                              introDescription: freePreviewMod.description || previewVideoTopic.description,
                              introVideoUrl: previewVideoTopic.videoUrl,
                              introStreamUrl: previewVideoTopic.streamUrl,
                              introBunnyVideoId: previewVideoTopic.bunnyVideoId,
                            }}
                            compact
                          />
                        ) : previewDocTopic ? (
                          <CourseIntroViewer
                            course={{
                              id: courseId,
                              title: courseName,
                              introType: 'document',
                              introTitle: freePreviewMod.title || previewDocTopic.title,
                              introDescription: previewDocTopic.content || freePreviewMod.description || previewDocTopic.description,
                              introDocumentUrl: previewDocTopic.pdfUrl,
                              introDocumentName: previewDocTopic.pdfFileName,
                            }}
                            compact
                          />
                        ) : (
                          <p className="text-[11px] text-amber-700 font-semibold bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                            Add a Video or Document topic inside Module {freePreviewMod.moduleNumber} below to preview it publicly.
                          </p>
                        )}
                      </div>
                    ) : introType !== 'none' ? (
                      <div className="space-y-4 pt-1">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-bold text-[#0A192F] mb-1">
                              Introduction Title
                            </label>
                            <input
                              type="text"
                              value={introTitle}
                              onChange={(e) => setIntroTitle(e.target.value)}
                              placeholder="e.g. Course Welcome & Overview"
                              className="w-full text-xs p-3 rounded-xl bg-white border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-400 font-semibold"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-[#0A192F] mb-1">
                              Brief Intro Summary (Optional)
                            </label>
                            <input
                              type="text"
                              value={introDescription}
                              onChange={(e) => setIntroDescription(e.target.value)}
                              placeholder="What learners will discover in this free preview..."
                              className="w-full text-xs p-3 rounded-xl bg-white border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-400"
                            />
                          </div>
                        </div>

                        {introType === 'video' ? (
                          <div className="space-y-2">
                            {introVideoError && (
                              <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl flex items-center space-x-2">
                                <AlertCircle className="w-4 h-4 shrink-0" />
                                <span>{introVideoError}</span>
                              </div>
                            )}
                            {isUploadingIntroVideo ? (
                              <div className="p-4 bg-white rounded-xl border border-amber-300 space-y-2">
                                <div className="flex items-center justify-between text-xs font-bold text-amber-900">
                                  <span className="flex items-center space-x-2">
                                    <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
                                    <span>
                                      {introVideoProgress < 100
                                        ? `Uploading Introduction Video (${introVideoProgress}%)...`
                                        : 'Finalizing Introduction Video...'}
                                    </span>
                                  </span>
                                  <div className="flex items-center space-x-3">
                                    <span className="font-mono">{introVideoProgress}%</span>
                                    <button
                                      type="button"
                                      onClick={handleRemoveIntroVideo}
                                      className="text-xs font-bold text-rose-600 hover:text-rose-700 hover:underline cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                                <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                                  <div className="bg-amber-500 h-2 rounded-full transition-all" style={{ width: `${Math.max(5, introVideoProgress)}%` }} />
                                </div>
                              </div>
                            ) : introVideoUrl ? (
                              <div className="space-y-3">
                                <div className="p-3 bg-white rounded-xl border border-emerald-200 flex items-center justify-between">
                                  <div className="flex items-center space-x-2.5 min-w-0">
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                    <span className="text-xs font-bold text-slate-800 truncate">
                                      {introVideoFileName || 'Course Introduction Video Ready'}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={handleRemoveIntroVideo}
                                    className="text-xs font-bold text-rose-600 hover:text-rose-700 cursor-pointer shrink-0 ml-2"
                                  >
                                    Remove Video
                                  </button>
                                </div>
                                <CourseIntroViewer
                                  course={{
                                    id: isEditing ? courseId : undefined,
                                    title: courseName,
                                    thumbnailUrl: courseThumbnailUrl,
                                    introType: 'video',
                                    introTitle,
                                    introDescription,
                                    introVideoUrl,
                                    introStreamUrl,
                                    introBunnyVideoId,
                                  }}
                                  compact
                                />
                              </div>
                            ) : (
                              <label className="w-full p-5 bg-white border border-dashed border-slate-300 hover:border-amber-500 rounded-xl flex flex-col items-center justify-center cursor-pointer transition-colors space-y-1 text-center">
                                <Upload className="w-6 h-6 text-amber-600" />
                                <span className="text-xs font-bold text-slate-800">+ Upload Course Introduction Video (MP4, WEBM, MOV)</span>
                                <span className="text-[10px] text-slate-400">Will be displayed publicly on the Landing Page for this course (up to 10GB, resumable upload)</span>
                                <input type="file" accept="video/*" onChange={handleIntroVideoUpload} className="hidden" />
                              </label>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {introDocError && (
                              <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl flex items-center space-x-2">
                                <AlertCircle className="w-4 h-4 shrink-0" />
                                <span>{introDocError}</span>
                              </div>
                            )}
                            {isUploadingIntroDoc ? (
                              <div className="p-4 bg-white rounded-xl border border-amber-300 space-y-2">
                                <div className="flex items-center justify-between text-xs font-bold text-amber-900">
                                  <span className="flex items-center space-x-2">
                                    <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
                                    <span>Uploading Intro Document ({introDocProgress}%)...</span>
                                  </span>
                                  <span className="font-mono">{introDocProgress}%</span>
                                </div>
                                <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                                  <div className="bg-amber-500 h-2 rounded-full transition-all" style={{ width: `${Math.max(5, introDocProgress)}%` }} />
                                </div>
                              </div>
                            ) : introDocumentUrl ? (
                              <div className="space-y-3">
                                <div className="p-3 bg-white rounded-xl border border-emerald-200 flex items-center justify-between">
                                  <div className="flex items-center space-x-2.5 min-w-0">
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                    <span className="text-xs font-bold text-slate-800 truncate">
                                      {introDocumentName || 'Introduction Document Ready'}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={handleRemoveIntroDoc}
                                    className="text-xs font-bold text-rose-600 hover:text-rose-700 cursor-pointer shrink-0 ml-2"
                                  >
                                    Remove Document
                                  </button>
                                </div>
                                <CourseIntroViewer
                                  course={{
                                    title: courseName,
                                    introType: 'document',
                                    introTitle,
                                    introDescription,
                                    introDocumentUrl,
                                    introDocumentName,
                                    introDocumentMimeType,
                                    introDocumentHtml,
                                  }}
                                  compact
                                />
                              </div>
                            ) : (
                              <label className="w-full p-5 bg-white border border-dashed border-slate-300 hover:border-amber-500 rounded-xl flex flex-col items-center justify-center cursor-pointer transition-colors space-y-1 text-center">
                                <Upload className="w-6 h-6 text-amber-600" />
                                <span className="text-xs font-bold text-slate-800">+ Upload Course Introduction Document (.doc, .docx, .pdf)</span>
                                <span className="text-[10px] text-slate-400">Word documents (.doc/.docx) or PDFs up to 50MB. Viewable publicly on Landing & Course Overview pages.</span>
                                <input
                                  type="file"
                                  accept=".doc,.docx,.pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/pdf"
                                  onChange={handleIntroDocUpload}
                                  className="hidden"
                                />
                              </label>
                            )}
                          </div>
                        )}
                      </div>
                    ) : null}
                  </div>
                );
              })()}
            </div>
          </div>

          {/* COURSE CURRICULUM BUILDER CARD */}
          <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200/80 shadow-xs space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-extrabold text-[#0A192F] flex items-center space-x-2">
                  <Layers className="w-5 h-5 text-amber-500" />
                  <span>Course Curriculum Architecture</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Hierarchy: Course → Modules → Topics. Topics support Description/Text or Video lessons.
                </p>
              </div>

              <button
                type="button"
                onClick={openAddModuleModal}
                className="inline-flex items-center space-x-1.5 px-4 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs rounded-xl shadow-md transition-all cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Add Module</span>
              </button>
            </div>

            {/* Modules & Topics Tree */}
            <div className="space-y-6">
              {modules.length === 0 ? (
                <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-300 text-slate-400 space-y-2">
                  <p className="font-bold text-xs">No modules added yet.</p>
                  <p className="text-[11px]">Click "+ Add Module" to start building your course modules and topics.</p>
                </div>
              ) : (
                modules.map((mod, modIdx) => {
                  const meta = getModuleDisplayMeta(modules, modIdx);

                  return (
                    <div
                      key={mod.id}
                      className="border border-slate-200 rounded-2xl bg-white overflow-hidden shadow-2xs space-y-4 p-5"
                    >
                      {/* Module Bar */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                        <div className="flex items-center space-x-3">
                          <div className="relative flex flex-col items-center shrink-0">
                            <div
                              className={`h-8 rounded-xl font-black flex items-center justify-center shrink-0 shadow-xs z-10 ${
                                meta.isIntroModule
                                  ? 'px-2.5 bg-emerald-700 text-white text-[10px] tracking-wider'
                                  : 'w-8 bg-[#0A192F] text-amber-400 text-xs'
                              }`}
                            >
                              {meta.badgeText}
                            </div>
                            {/* Subtle connector stem from badge bottom to header border */}
                            <div className="absolute top-8 bottom-[-13px] w-0 border-l-2 border-dotted border-amber-400/80 pointer-events-none" />
                          </div>
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="font-extrabold text-sm text-[#0A192F]">
                                {meta.heading}
                              </h4>
                              {mod.isFreePreview && (
                                <span className="text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300 px-2 py-0.5 rounded-full">
                                  Free Public Intro
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500">{mod.topics.length} Topic{mod.topics.length === 1 ? '' : 's'}</p>
                          </div>
                        </div>

                        {/* Module Action Controls & Reorder */}
                        <div className="flex items-center space-x-2 shrink-0">
                          <div className="flex items-center space-x-1 border-r border-slate-200 pr-2">
                            <button
                              type="button"
                              onClick={() => requestReorderModule(mod.id, 'up')}
                              disabled={modIdx === 0}
                              className="p-1 text-slate-400 hover:text-slate-800 disabled:opacity-30 cursor-pointer"
                              title="Move Module Up"
                            >
                              <ChevronUp className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => requestReorderModule(mod.id, 'down')}
                              disabled={modIdx === modules.length - 1}
                              className="p-1 text-slate-400 hover:text-slate-800 disabled:opacity-30 cursor-pointer"
                              title="Move Module Down"
                            >
                              <ChevronDown className="w-4 h-4" />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => openEditModuleModal(mod)}
                            className="p-1.5 text-amber-700 bg-amber-50 hover:bg-amber-100 rounded-lg text-xs font-bold cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteModule(mod.id)}
                            className="p-1.5 text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-lg text-xs font-bold cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </div>

                      {/* Module Body Content: Topics -> Module Assignment -> Module Test */}
                      <div className="relative pl-8 sm:pl-10 space-y-4">
                        {/* Subtle vertical dotted connector extending from module badge downward */}
                        <div 
                          className="absolute left-[15px] top-0 bottom-6 w-0 border-l-2 border-dotted border-amber-400/80 pointer-events-none" 
                          aria-hidden="true" 
                        />

                        {/* 1. Topics List within Module */}
                        <div className="space-y-3">
                          {mod.topics.length === 0 ? (
                            <div className="p-4 bg-slate-50 border border-dashed border-slate-300 rounded-xl text-center space-y-2">
                              <p className="text-xs font-semibold text-slate-500">No topics added to Module {mod.moduleNumber} yet.</p>
                              <button
                                type="button"
                                onClick={() => openAddTopicModal(mod.id)}
                                className="inline-flex items-center space-x-1 text-xs font-bold text-amber-800 hover:text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-3 py-1.5 rounded-xl transition-colors cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5 text-amber-600" />
                                <span>Add Topic</span>
                              </button>
                            </div>
                          ) : (
                            <>
                              <div className="space-y-2">
                                {mod.topics.map((top, topIdx) => (
                                  <div
                                    key={top.id}
                                    className="p-3 bg-slate-50/80 rounded-xl border border-slate-200 flex items-center justify-between text-xs transition-all hover:bg-slate-100/80"
                                  >
                                    <div className="flex items-center space-x-3 min-w-0">
                                      <div className="w-5 h-5 rounded-md bg-amber-100 text-amber-900 font-bold text-[10px] flex items-center justify-center shrink-0">
                                        {topIdx + 1}
                                      </div>

                                      <div className="min-w-0">
                                        <div className="flex items-center space-x-2">
                                          <span className="font-extrabold text-slate-900 truncate">{top.title}</span>
                                          <span className="inline-flex items-center space-x-1 text-[10px] px-2 py-0.5 rounded-full font-bold bg-slate-200 text-slate-700">
                                            {top.contentType === 'video' ? (
                                              <>
                                                <Video className="w-3 h-3 text-amber-600" />
                                                <span>Video</span>
                                              </>
                                            ) : (
                                              <>
                                                <FileText className="w-3 h-3 text-slate-500" />
                                                <span>Theory</span>
                                              </>
                                            )}
                                          </span>
                                          {top.status === 'draft' && (
                                            <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-100 text-amber-800 border border-amber-300">
                                              Draft
                                            </span>
                                          )}
                                        </div>
                                        <p className="text-[11px] text-slate-500 truncate mt-0.5">{top.description}</p>
                                      </div>
                                    </div>

                                    {/* Topic Actions & Reordering */}
                                    <div className="flex items-center space-x-2 shrink-0 ml-2">
                                      <button
                                        type="button"
                                        onClick={() => requestReorderTopic(mod.id, top.id, 'up')}
                                        disabled={topIdx === 0}
                                        className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                                        title="Move Topic Up"
                                      >
                                        <ChevronUp className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => requestReorderTopic(mod.id, top.id, 'down')}
                                        disabled={topIdx === mod.topics.length - 1}
                                        className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                                        title="Move Topic Down"
                                      >
                                        <ChevronDown className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => openEditTopicModal(mod.id, top)}
                                        className="text-amber-800 hover:underline font-bold text-[11px] cursor-pointer"
                                      >
                                        Edit
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteTopic(mod.id, top.id)}
                                        className="text-rose-600 hover:underline font-bold text-[11px] cursor-pointer"
                                      >
                                        Delete
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                              <div className="pt-1">
                                <button
                                  type="button"
                                  onClick={() => openAddTopicModal(mod.id)}
                                  className="inline-flex items-center space-x-1 text-xs font-bold text-amber-800 hover:text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-3 py-1.5 rounded-xl transition-colors cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5 text-amber-600" />
                                  <span>Add Topic</span>
                                </button>
                              </div>
                            </>
                          )}
                        </div>

                        {/* 2. Module Assignment Card */}
                        <div className="pt-3 border-t border-slate-100 space-y-2 relative">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="flex items-center space-x-2">
                              {/* Horizontal connector branch from vertical dotted line */}
                              <div className="flex items-center -ml-5 mr-1 sm:-ml-6 sm:mr-1.5 pointer-events-none">
                                <div className="w-2.5 sm:w-3.5 border-t-2 border-dotted border-amber-400/80" />
                                <div className="w-1.5 h-1.5 rounded-full bg-amber-400 -ml-0.5 shrink-0" />
                              </div>
                              <span className="text-xs font-black uppercase tracking-wider text-[#0A192F]">
                                MODULE ASSIGNMENT (CASE EVALUATION)
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => openEditAssignmentModal(mod.id)}
                              className="inline-flex items-center space-x-1 text-xs font-bold text-amber-800 hover:text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-3 py-1.5 rounded-xl transition-colors cursor-pointer"
                            >
                              <FileCheck className="w-3.5 h-3.5 text-amber-600" />
                              <span>Configure Assignment</span>
                            </button>
                          </div>

                          <div className="p-3.5 bg-amber-50/50 rounded-xl border border-amber-200/80 space-y-2 text-xs">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div className="flex items-center space-x-2 min-w-0">
                                <FileCheck className="w-4 h-4 text-amber-600 shrink-0" />
                                <span className="font-extrabold text-slate-900 truncate">
                                  {mod.assignment?.title || `Module ${mod.moduleNumber} Case Assignment`}
                                </span>
                              </div>
                              <div className="flex items-center space-x-2 shrink-0">
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white border border-amber-300 text-amber-900">
                                  Case Evaluation
                                </span>
                              </div>
                            </div>

                            {mod.assignment?.description && (
                              <p className="text-[11px] text-slate-600 line-clamp-2">
                                <strong className="text-slate-700">Scenario:</strong> {mod.assignment.description}
                              </p>
                            )}

                            {mod.assignment?.instructions && (
                              <p className="text-[11px] text-slate-600 line-clamp-2">
                                <strong className="text-slate-700">Instructions:</strong> {mod.assignment.instructions}
                              </p>
                            )}

                            <div className="pt-2 border-t border-amber-200/60 flex items-center justify-between text-[11px]">
                              {mod.assignment?.templateFileUrl ? (
                                <div className="flex items-center space-x-1.5 text-emerald-800 font-bold">
                                  <Paperclip className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                  <span className="truncate max-w-[260px]">
                                    {mod.assignment.templateFileName || 'Assignment_Document.pdf'}
                                  </span>
                                  <span className="text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded font-mono">
                                    PDF Attached
                                  </span>
                                </div>
                              ) : (
                                <span className="text-slate-400 italic">
                                  No PDF document attached (Optional — students will read text instructions)
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
{/* 3. Module Test / Assessment Card */}
                        <div className="pt-3 border-t border-slate-100 space-y-2 relative">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="flex items-center space-x-2">
                              {/* Horizontal connector branch from vertical dotted line */}
                              <div className="flex items-center -ml-5 mr-1 sm:-ml-6 sm:mr-1.5 pointer-events-none">
                                <div className="w-2.5 sm:w-3.5 border-t-2 border-dotted border-amber-400/80" />
                                <div className="w-1.5 h-1.5 rounded-full bg-amber-400 -ml-0.5 shrink-0" />
                              </div>
                              <span className="text-xs font-black uppercase tracking-wider text-[#0A192F]">
                                MODULE TEST
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => openEditAssessmentModal(mod.id)}
                              className="inline-flex items-center space-x-1 text-xs font-bold text-emerald-800 hover:text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 px-3 py-1.5 rounded-xl transition-colors cursor-pointer"
                            >
                              <FileQuestion className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Configure Assessment</span>
                            </button>
                          </div>

                          <div className="p-3.5 bg-emerald-50/40 rounded-xl border border-emerald-200/80 space-y-2 text-xs">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div className="flex items-center space-x-2 min-w-0">
                                <Award className="w-4 h-4 text-emerald-600 shrink-0" />
                                <span className="font-extrabold text-slate-900 truncate">
                                  {mod.test?.title || `Module ${mod.moduleNumber} Practice Quiz`}
                                </span>
                              </div>
                              <div className="flex items-center space-x-2 shrink-0">
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white border border-emerald-300 text-emerald-900">
                                  {bankQuestions.filter((q) => q.moduleId === mod.id).length || mod.test?.totalQuestions || 5} Questions
                                </span>
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-300">
                                  Unlimited Retakes
                                </span>
                              </div>
                            </div>

                            <p className="text-[11px] text-slate-600 leading-relaxed">
                              {mod.test?.description || 'Formative assessment testing module core competencies with unlimited practice retakes.'}
                            </p>

                            <div className="pt-2 border-t border-emerald-200/60 flex items-center justify-between text-[11px] text-emerald-800 font-medium">
                              <span>✓ Formative Mastery • Unlimited practice attempts for student reinforcement</span>
                              <span className="text-[10px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded font-bold">
                                {bankQuestions.filter((q) => q.moduleId === mod.id).length > 0
                                  ? `${bankQuestions.filter((q) => q.moduleId === mod.id).length} Custom Questions in Bank`
                                  : 'Default Assessment Pool Active'}
                              </span>
                            </div>
                          </div>
                        </div>

                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Form Actions */}
          <div className="flex items-center justify-end space-x-3 pt-2">
            <Link
              to="/admin/courses"
              className="px-5 py-3 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
            >
              Cancel
            </Link>
            <button
              type="submit"
              disabled={isSaving || isUploadingIntroVideo || isUploadingIntroDoc || isUploadingCourseThumbnail}
              className="px-6 py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs rounded-xl shadow-md transition-all cursor-pointer disabled:opacity-50 flex items-center space-x-2"
            >
              {isSaving && <Loader2 className="w-4 h-4 animate-spin text-slate-950" />}
              <span>
                {isSaving
                  ? 'Saving to Database...'
                  : isUploadingIntroVideo || isUploadingIntroDoc || isUploadingCourseThumbnail
                  ? 'Uploading Course Media...'
                  : isEditing
                  ? 'Update Course & Curriculum'
                  : 'Save Course'}
              </span>
            </button>
          </div>
        </form>

        {/* MODULE MODAL */}
        {showModuleModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in">
            <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <h3 className="text-base font-extrabold text-[#0A192F]">
                  {editingModuleId ? 'Edit Module' : 'Add Module'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowModuleModal(false)}
                  className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveModule} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-[#0A192F] mb-1">Module Title *</label>
                  <input
                    type="text"
                    required
                    value={moduleTitle}
                    onChange={(e) => setModuleTitle(e.target.value)}
                    placeholder="e.g. Introduction to Virtual Autopsy"
                    className="w-full text-xs p-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-400 font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0A192F] mb-1">Module Description</label>
                  <textarea
                    value={moduleDescription}
                    onChange={(e) => setModuleDescription(e.target.value)}
                    rows={3}
                    placeholder="Overview of topics covered in this module..."
                    className="w-full text-xs p-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-400"
                  />
                </div>

                {moduleIsFreePreview && (
                  <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-start space-x-2.5">
                    <input
                      type="checkbox"
                      id="moduleFreePreviewToggle"
                      checked={moduleIsFreePreview}
                      onChange={(e) => setModuleIsFreePreview(e.target.checked)}
                      className="mt-0.5 w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500 cursor-pointer"
                    />
                    <label htmlFor="moduleFreePreviewToggle" className="text-xs text-slate-700 cursor-pointer leading-snug">
                      <span className="font-extrabold text-[#0A192F] block">Legacy Free Public Intro Module</span>
                      <span className="text-[11px] text-slate-500">Uncheck to convert this to a paid curriculum module and configure Introductory Content in the Course Introductory Content section above.</span>
                    </label>
                  </div>
                )}

                <div className="pt-2 flex justify-end space-x-2">
                  <button
                    type="button"
                    onClick={() => setShowModuleModal(false)}
                    className="px-4 py-2 bg-slate-100 text-slate-700 text-xs font-bold rounded-xl"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 bg-amber-500 text-slate-950 text-xs font-black rounded-xl shadow-md cursor-pointer"
                  >
                    Save Module
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* TOPIC MODAL */}
        {showTopicModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in">
            <div className="bg-white rounded-3xl max-w-xl w-full shadow-2xl border border-slate-200 flex flex-col max-h-[88vh] overflow-hidden">
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-white shrink-0">
                <div className="flex items-center space-x-2">
                  <div className="w-7 h-7 rounded-lg bg-amber-100 flex items-center justify-center text-amber-700">
                    <Edit className="w-4 h-4" />
                  </div>
                  <h3 className="text-base font-extrabold text-[#0A192F]">
                    {editingTopicId ? 'Edit Topic' : 'Add Topic'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTopicModal(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                  title="Close modal"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveTopic} className="flex flex-col flex-1 min-h-0 overflow-hidden">
                <div className="px-6 py-5 overflow-y-auto flex-1 space-y-4 custom-scrollbar">
                <div>
                  <label className="block text-xs font-bold text-[#0A192F] mb-1">Topic Title *</label>
                  <input
                    type="text"
                    required
                    value={topicTitle}
                    onChange={(e) => setTopicTitle(e.target.value)}
                    placeholder="e.g. Basic Principles of PMCT Scanning"
                    className="w-full text-xs p-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-400 font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0A192F] mb-1">Topic Description</label>
                  <textarea
                    rows={2}
                    value={topicDescription}
                    onChange={(e) => setTopicDescription(e.target.value)}
                    placeholder="Short summary of lesson..."
                    className="w-full text-xs p-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-400 resize-y"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0A192F] mb-1">Content Type *</label>
                  <select
                    value={topicContentType}
                    onChange={(e) => setTopicContentType(e.target.value as ContentType)}
                    className="w-full text-xs p-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-400 font-bold"
                  >
                    <option value="video">Video</option>
                    <option value="theory">Theory</option>
                  </select>
                </div>

                {/* CONDITIONALLY RENDER CONTENT INPUT BASED ON TYPE */}
                {topicContentType === 'theory' ? (
                  <div className="space-y-4 p-4 bg-slate-50 rounded-2xl border border-slate-200">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                      <div>
                        <label className="text-xs font-extrabold text-[#0A192F] uppercase tracking-wider flex items-center space-x-1.5">
                          <FileText className="w-4 h-4 text-amber-500" />
                          <span>Theory & Reading Content *</span>
                        </label>
                        <p className="text-[11px] text-slate-500 mt-0.5">Provide reading materials as rich text notes or upload a PDF document.</p>
                      </div>

                      {/* Format Selector: Text vs PDF */}
                      <div className="flex items-center space-x-1 bg-slate-200 p-0.5 rounded-xl">
                        <button
                          type="button"
                          onClick={() => setTopicTheoryFormat('text')}
                          className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5 ${
                            topicTheoryFormat === 'text'
                              ? 'bg-amber-500 text-slate-950 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <FileText className="w-3 h-3" />
                          <span>Text Format</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setTopicTheoryFormat('pdf')}
                          className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5 ${
                            topicTheoryFormat === 'pdf'
                              ? 'bg-amber-500 text-slate-950 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <Upload className="w-3 h-3" />
                          <span>PDF Document</span>
                        </button>
                      </div>
                    </div>

                    {topicTheoryFormat === 'text' ? (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-bold text-slate-700">Lesson Text & Reading Notes *</label>
                          <span className="text-[11px] text-slate-400 font-medium">{topicContent.length} characters</span>
                        </div>
                        <textarea
                          value={topicContent}
                          onChange={(e) => setTopicContent(e.target.value)}
                          rows={8}
                          placeholder="Type or paste the complete theory lesson, educational notes, key takeaways, and references for students to read..."
                          className="w-full text-xs p-3.5 rounded-xl bg-white border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-400 text-slate-800 leading-relaxed font-normal shadow-xs resize-y"
                        />
                        <p className="text-[11px] text-slate-400">Students will read through this structured text dossier directly in their course dashboard.</p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <label className="block text-xs font-bold text-slate-700">PDF Document File (.pdf) *</label>
                        
                        {pdfUploadError && (
                          <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-600 text-xs flex items-center space-x-2">
                            <AlertCircle className="w-4 h-4 shrink-0" />
                            <span>{pdfUploadError}</span>
                          </div>
                        )}

                        {topicPdfUrl ? (
                          <div className="p-4 bg-white rounded-xl border border-slate-200 flex items-center justify-between shadow-xs">
                            <div className="flex items-center space-x-3 min-w-0">
                              <div className="w-10 h-10 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0 text-amber-600 font-bold">
                                PDF
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-slate-800 truncate">{topicPdfFileName || 'Uploaded Document.pdf'}</p>
                                <a
                                  href={topicPdfUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[11px] text-amber-600 hover:text-amber-700 underline font-medium block truncate"
                                >
                                  View / Preview Document
                                </a>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={handleRemovePdf}
                              className="px-3 py-1.5 text-xs font-bold text-red-600 hover:text-red-700 hover:bg-red-50 border border-red-200 rounded-lg transition-colors cursor-pointer shrink-0 ml-3"
                            >
                              Remove PDF
                            </button>
                          </div>
                        ) : isUploadingPdf ? (
                          <div className="p-5 bg-white rounded-xl border border-amber-200 space-y-3">
                            <div className="flex items-center justify-between text-xs">
                              <div className="flex items-center space-x-2 text-amber-700 font-semibold">
                                <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
                                <span>Uploading PDF: {topicPdfFileName}</span>
                              </div>
                              <span className="font-mono font-bold text-amber-600">{pdfUploadProgress}%</span>
                            </div>
                            <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                              <div
                                className="bg-amber-500 h-2 rounded-full transition-all duration-200"
                                style={{ width: `${pdfUploadProgress}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <label className="w-full p-6 bg-white border border-dashed border-slate-300 hover:border-amber-500 rounded-xl flex flex-col items-center justify-center cursor-pointer transition-colors space-y-2 text-center group">
                            <div className="w-10 h-10 rounded-full bg-amber-50 flex items-center justify-center group-hover:scale-105 transition-transform">
                              <Upload className="w-5 h-5 text-amber-600" />
                            </div>
                            <div>
                              <span className="text-xs font-bold text-slate-800 block">+ Select PDF Document (.pdf)</span>
                              <span className="text-[11px] text-slate-400">Up to 50MB. Uploads securely to course repository.</span>
                            </div>
                            <input
                              type="file"
                              accept="application/pdf"
                              onChange={handlePdfFileUpload}
                              className="hidden"
                            />
                          </label>
                        )}

                        {/* Optional companion overview notes */}
                        <div className="pt-2">
                          <label className="block text-xs font-semibold text-slate-600 mb-1">Companion Lesson Overview (Optional)</label>
                          <textarea
                            value={topicContent}
                            onChange={(e) => setTopicContent(e.target.value)}
                            rows={3}
                            placeholder="Optional intro or instructions to accompany the PDF reading..."
                            className="w-full text-xs p-3 rounded-xl bg-white border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-400 text-slate-800 leading-relaxed font-normal shadow-xs"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                ) : topicContentType === 'video' ? (
                  <div className="space-y-3 p-4 bg-slate-50 rounded-2xl border border-slate-200">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                      <label className="text-xs font-extrabold text-[#0A192F] uppercase tracking-wider flex items-center space-x-1.5">
                        <Video className="w-4 h-4 text-amber-500" />
                        <span>Video Lesson File *</span>
                      </label>
                      <span className="text-[10px] text-slate-400 font-semibold">Direct upload only (DRM Protected)</span>
                    </div>

                    {videoUploadError && (
                      <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl flex items-center space-x-2">
                        <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                        <span>{videoUploadError}</span>
                      </div>
                    )}

                    <div>
                      {isUploadingVideo ? (
                        <div className="p-5 bg-white rounded-xl border border-amber-300 space-y-3.5">
                          <div className="flex items-center justify-between text-xs font-bold text-amber-900">
                            <div className="flex items-center space-x-2">
                              <Loader2 className="w-4 h-4 animate-spin text-amber-600 shrink-0" />
                              <span>
                                {videoUploadProgress < 100
                                  ? `Uploading video file (${videoUploadProgress}%)...`
                                  : 'Processing video...'}
                              </span>
                            </div>
                            <div className="flex items-center space-x-3">
                              <span className="font-mono text-xs font-black text-amber-700">
                                {videoUploadProgress < 100 ? `${videoUploadProgress}%` : 'Processing...'}
                              </span>
                              <button
                                type="button"
                                onClick={handleRemoveVideo}
                                className="text-xs font-bold text-rose-600 hover:text-rose-700 hover:underline cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>

                          <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden border border-slate-200">
                            {videoUploadProgress < 100 ? (
                              <div
                                className="bg-gradient-to-r from-amber-500 to-amber-400 h-2.5 rounded-full transition-all duration-200 ease-out"
                                style={{ width: `${Math.max(5, videoUploadProgress)}%` }}
                              />
                            ) : (
                              <div className="bg-gradient-to-r from-amber-500 via-amber-300 to-amber-500 h-2.5 rounded-full animate-pulse w-full" />
                            )}
                          </div>

                          <div className="flex items-center justify-between text-[11px] text-slate-500 pt-0.5 border-t border-slate-100">
                            <span>
                              {videoUploadProgress < 100
                                ? 'Transferring video file. Click Cancel anytime to abort.'
                                : 'Finalizing secure upload. Almost done...'}
                            </span>
                          </div>
                        </div>
                      ) : topicVideoUrl ? (
                        <div className="p-3 bg-white rounded-xl border border-slate-200 flex items-center justify-between">
                          <div className="flex items-center space-x-2.5 min-w-0">
                            <Video className="w-5 h-5 text-amber-600 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-800 truncate">{uploadedVideoFileName || 'Video Lesson'}</p>
                              <p className="text-[10px] text-emerald-600 font-semibold flex items-center">
                                <CheckCircle2 className="w-3 h-3 mr-1" />
                                Video uploaded successfully (DRM Protected)
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={isDeletingVideo}
                            onClick={handleRemoveVideo}
                            className="text-xs font-bold text-rose-600 hover:text-rose-700 ml-2 cursor-pointer disabled:opacity-50"
                          >
                            {isDeletingVideo ? 'Removing...' : 'Remove'}
                          </button>
                        </div>
                      ) : (
                        <label className="w-full p-4 bg-white border border-dashed border-slate-300 hover:border-amber-500 rounded-xl flex flex-col items-center justify-center cursor-pointer transition-colors space-y-1.5 text-center">
                          <Upload className="w-6 h-6 text-amber-600" />
                          <span className="text-xs font-bold text-slate-800">+ Select Video File (MP4, WEBM, MOV)</span>
                          <span className="text-[10px] text-slate-400">Direct resumable upload to Bunny Stream with DRM protection (up to 10GB)</span>
                          <input
                            type="file"
                            accept="video/*"
                            onChange={handleVideoFileUpload}
                            className="hidden"
                          />
                        </label>
                      )}
                    </div>

                    {/* FIXED 99% WATCH REQUIREMENT (SYSTEM FIXED, NOT EDITABLE) */}
                    <div className="p-3.5 bg-amber-500/10 border border-amber-300/80 rounded-2xl flex items-center justify-between gap-3">
                      <div className="flex items-center space-x-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-amber-500/20 flex items-center justify-center shrink-0">
                          <Shield className="w-4 h-4 text-amber-700" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-[#0A192F]">Fixed Completion Threshold</p>
                          <p className="text-[11px] text-slate-600 font-medium">Students must watch at least 99% of this video lesson before the next topic unlocks.</p>
                        </div>
                      </div>
                      <div className="shrink-0 font-mono font-black text-xs text-amber-950 bg-amber-400/80 px-3 py-1.5 rounded-xl border border-amber-400">
                        99% Required
                      </div>
                    </div>

                    {/* VIDEO PREVIEW PLAYER (MATCHING STUDENT PLAYER EXPERIENCE & UPLOADED THUMBNAIL) */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <label className="text-[11px] font-bold text-slate-700">Video Player Preview</label>
                          {(thumbnailLocalPreview || topicThumbnail) && (
                            <span className="text-[10px] font-bold text-amber-800 bg-amber-100/90 border border-amber-300 px-2 py-0.5 rounded-full flex items-center gap-1">
                              <ImageIcon className="w-2.5 h-2.5 text-amber-600" />
                              Poster Matched
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          {topicVideoUrl && (thumbnailLocalPreview || topicThumbnail) && (
                            <button
                              type="button"
                              onClick={() => setIsPreviewPlaying((prev) => !prev)}
                              className="text-[10px] font-bold text-slate-700 hover:text-navy-950 bg-slate-100 hover:bg-slate-200 px-2.5 py-1 rounded-lg border border-slate-300 cursor-pointer transition-colors flex items-center gap-1 shadow-xs"
                            >
                              {isPreviewPlaying ? (
                                <>
                                  <ImageIcon className="w-3 h-3 text-amber-600" />
                                  <span>View Poster</span>
                                </>
                              ) : (
                                <>
                                  <PlayCircle className="w-3 h-3 text-emerald-600" />
                                  <span>Test Player</span>
                                </>
                              )}
                            </button>
                          )}
                          {topicVideoUrl && (
                            <span className="text-[10px] font-semibold text-emerald-600 flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                              Live DRM Stream
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="bg-slate-950 rounded-2xl overflow-hidden shadow-xl border border-slate-800 relative group space-y-0">
                        {/* DRM Status Chrome Bar matching MyCourse */}
                        <div className="bg-slate-900/95 text-[10px] uppercase font-mono tracking-widest text-slate-400 px-4 py-2 border-b border-slate-800 flex items-center justify-between">
                          <div className="flex items-center space-x-2 text-emerald-400 font-bold truncate">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse mr-1 shrink-0" />
                            <span>SECURE DRM STREAM (99% WATCH REQUIRED)</span>
                            <span className="text-slate-500 hidden sm:inline">• 256-BIT DICOM-RT ENCRYPTED</span>
                          </div>
                          <div className="flex items-center space-x-1.5 text-slate-400 shrink-0">
                            <Shield className="w-3 h-3 text-amber-400" />
                            <span>PREVIEW MODE</span>
                          </div>
                        </div>

                        {/* Responsive 16:9 Screen Container */}
                        <div className="relative aspect-video bg-black flex items-center justify-center overflow-hidden">
                          {topicVideoUrl ? (
                            <>
                              {/* Show Thumbnail Poster overlay when preview is not actively playing */}
                              {(thumbnailLocalPreview || topicThumbnail) && !isPreviewPlaying ? (
                                <div className="relative w-full h-full flex items-center justify-center bg-black">
                                  <img
                                    src={thumbnailLocalPreview || topicThumbnail}
                                    alt="Video Lesson Thumbnail Preview"
                                    className="w-full h-full object-cover opacity-90 transition-transform duration-300 group-hover:scale-105"
                                    onError={(e) => {
                                      (e.target as HTMLElement).style.display = 'none';
                                    }}
                                  />
                                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/25 to-transparent flex flex-col items-center justify-center p-4">
                                    <button
                                      type="button"
                                      onClick={() => setIsPreviewPlaying(true)}
                                      className="w-16 h-16 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center justify-center shadow-2xl hover:scale-110 active:scale-95 transition-all cursor-pointer group/btn"
                                      title="Click to test playback"
                                    >
                                      <PlayCircle className="w-9 h-9 fill-slate-950 text-amber-500 ml-0.5 group-hover/btn:scale-105 transition-transform" />
                                    </button>
                                    <p className="mt-3 text-xs font-bold text-white tracking-wide bg-slate-900/80 px-3.5 py-1 rounded-full border border-slate-700/80">
                                      Click to Test Playback
                                    </p>
                                  </div>
                                </div>
                              ) : (
                                /* Live HLS / MP4 / Embed Video Player */
                                <BunnyVideoPlayer
                                  streamUrl={topicStreamUrl}
                                  embedUrl={topicVideoUrl}
                                  bunnyVideoId={extractBunnyVideoId(topicVideoUrl, topicBunnyVideoId) || undefined}
                                  poster={thumbnailLocalPreview || topicThumbnail || undefined}
                                  title={topicTitle || 'Topic Video Preview'}
                                  autoPlay={isPreviewPlaying}
                                />
                              )}
                            </>
                          ) : (
                            /* No video linked yet */
                            (thumbnailLocalPreview || topicThumbnail) ? (
                              <div className="relative w-full h-full flex items-center justify-center bg-black">
                                <img
                                  src={thumbnailLocalPreview || topicThumbnail}
                                  alt="Uploaded Thumbnail Preview"
                                  className="w-full h-full object-cover opacity-85"
                                  onError={(e) => {
                                    (e.target as HTMLElement).style.display = 'none';
                                  }}
                                />
                                <div className="absolute inset-0 bg-slate-950/60 flex flex-col items-center justify-center p-4 text-center space-y-2">
                                  <div className="w-12 h-12 rounded-full bg-white/10 backdrop-blur-md flex items-center justify-center text-amber-400 border border-white/20">
                                    <ImageIcon className="w-6 h-6" />
                                  </div>
                                  <span className="text-white font-sans text-xs font-bold">Thumbnail Poster Active</span>
                                  <span className="text-[11px] text-slate-300 font-sans max-w-xs">
                                    Upload a video file above to preview live playback with this thumbnail
                                  </span>
                                </div>
                              </div>
                            ) : (
                              <div className="aspect-video bg-slate-950 flex flex-col items-center justify-center text-slate-500 text-xs font-mono p-6 text-center space-y-2">
                                <PlayCircle className="w-10 h-10 text-slate-700" />
                                <span className="text-slate-300 font-sans text-xs font-semibold">No video linked yet</span>
                                <span className="text-[11px] text-slate-500 font-sans">Upload a video file above to preview the secure player</span>
                              </div>
                            )
                          )}
                        </div>
                      </div>

                      {topicVideoUrl && (
                        <p className="text-[11px] text-slate-500 flex items-center gap-1.5 pt-0.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>
                            <strong>Stream ready:</strong> Video is linked securely. You can save and publish your topic right away.
                          </span>
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  /* ASSIGNMENT TOPIC INPUTS */
                  <div className="space-y-3.5 p-4 bg-amber-50/50 rounded-2xl border border-amber-200">
                    <div className="text-xs font-extrabold text-amber-900 uppercase tracking-wider border-b border-amber-200/80 pb-2">
                      Assignment Details & Instructions
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#0A192F] mb-1">Assignment Instructions / Question *</label>
                      <textarea
                        rows={4}
                        required
                        value={assignmentInstructions}
                        onChange={(e) => setAssignmentInstructions(e.target.value)}
                        placeholder="Detail the case analysis task or exercise questions student must answer..."
                        className="w-full text-xs p-3 rounded-xl bg-white border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-500 text-slate-800 font-medium"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#0A192F] mb-1">Submission Guidelines / Instructions</label>
                      <input
                        type="text"
                        value={submissionInstructions}
                        onChange={(e) => setSubmissionInstructions(e.target.value)}
                        placeholder="e.g. Upload your findings PDF or type summary text below..."
                        className="w-full text-xs p-3 rounded-xl bg-white border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-500 text-slate-800 font-medium"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#0A192F] mb-1">Optional Reference Attachment File Name</label>
                      <input
                        type="text"
                        value={referenceAttachmentName}
                        onChange={(e) => setReferenceAttachmentName(e.target.value)}
                        placeholder="e.g. Case_Dataset_Reference.pdf"
                        className="w-full text-xs p-2.5 rounded-xl bg-white border border-slate-200 text-slate-800 font-mono"
                      />
                    </div>

                    {/* Optional Reference Worksheet / Guidelines PDF */}
                    <div className="pt-2 border-t border-amber-200/80 space-y-2">
                      <label className="block text-xs font-bold text-[#0A192F]">Reference Document / Worksheet (.pdf) (Optional)</label>
                      {topicPdfUrl ? (
                        <div className="p-3 bg-white rounded-xl border border-slate-200 flex items-center justify-between shadow-xs">
                          <div className="flex items-center space-x-2.5 min-w-0">
                            <span className="text-xs font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded">PDF</span>
                            <span className="text-xs font-medium text-slate-800 truncate">{topicPdfFileName || 'Reference_Document.pdf'}</span>
                          </div>
                          <button
                            type="button"
                            onClick={handleRemovePdf}
                            className="text-xs font-bold text-red-600 hover:text-red-700 cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      ) : isUploadingPdf ? (
                        <div className="p-3 bg-white rounded-xl border border-amber-200 text-xs text-amber-700 font-semibold flex items-center space-x-2">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Uploading Reference Document ({pdfUploadProgress}%)...</span>
                        </div>
                      ) : (
                        <label className="p-3 bg-white border border-dashed border-slate-300 hover:border-amber-500 rounded-xl flex items-center justify-center cursor-pointer space-x-2 text-xs text-slate-600 transition-colors">
                          <Upload className="w-4 h-4 text-amber-600" />
                          <span>+ Upload Reference Worksheet / Guide (.pdf)</span>
                          <input
                            type="file"
                            accept="application/pdf"
                            onChange={handlePdfFileUpload}
                            className="hidden"
                          />
                        </label>
                      )}
                    </div>
                  </div>
                )}

                </div>

                {/* FIXED MODAL FOOTER */}
                <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end space-x-2 shrink-0 rounded-b-3xl">
                  <button
                    type="button"
                    disabled={isUploadingVideo || isUploadingThumbnail}
                    onClick={() => setShowTopicModal(false)}
                    className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold rounded-xl border border-slate-200 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isUploadingVideo || isUploadingThumbnail}
                    className="px-5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black rounded-xl shadow-xs transition-colors cursor-pointer disabled:opacity-50 flex items-center"
                  >
                    {(isUploadingVideo || isUploadingThumbnail) && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                    )}
                    {isUploadingVideo || isUploadingThumbnail
                      ? 'Uploading Media...'
                      : editingTopicId
                      ? 'Save Changes'
                      : 'Save Topic'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODULE ASSIGNMENT MODAL */}
        {showAssignmentModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in overflow-y-auto">
            <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4 my-8">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <div className="flex items-center space-x-2">
                  <FileCheck className="w-5 h-5 text-amber-500" />
                  <h3 className="text-base font-extrabold text-[#0A192F]">
                    Configure Module Assignment
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAssignmentModal(false)}
                  className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {assignmentPdfError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 font-bold flex items-center space-x-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{assignmentPdfError}</span>
                </div>
              )}

              <form onSubmit={handleSaveAssignment} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-[#0A192F] mb-1">Assignment Title *</label>
                  <input
                    type="text"
                    required
                    value={assignmentTitle}
                    onChange={(e) => setAssignmentTitle(e.target.value)}
                    placeholder="e.g. Forensic PMCT Case Study Analysis"
                    className="w-full text-xs p-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-400 font-bold text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0A192F] mb-1">Case Briefing / Scenario (Optional)</label>
                  <textarea
                    rows={3}
                    value={assignmentDescription}
                    onChange={(e) => setAssignmentDescription(e.target.value)}
                    placeholder="Provide the case context or medical briefing scenario..."
                    className="w-full text-xs p-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-400 text-slate-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0A192F] mb-1">Guidelines & Instructions *</label>
                  <textarea
                    rows={4}
                    required
                    value={assignmentInstructionsInput}
                    onChange={(e) => setAssignmentInstructionsInput(e.target.value)}
                    placeholder="Detail the analysis required, steps to complete, and submission criteria..."
                    className="w-full text-xs p-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-400 text-slate-800 font-medium"
                  />
                </div>

                {/* OPTIONAL ASSIGNMENT DOCUMENT UPLOAD (PDF ONLY) */}
                <div className="p-4 bg-amber-50/60 rounded-2xl border border-amber-200/80 space-y-2">
                  <label className="block text-xs font-bold text-[#0A192F]">
                    Assignment Document / Worksheet (.pdf only) (Optional)
                  </label>
                  <p className="text-[11px] text-slate-500">
                    If attached, students can download this PDF directly from their assignment page. If omitted, no download prompt is displayed.
                  </p>

                  {assignmentPdfUrl ? (
                    <div className="p-3 bg-white rounded-xl border border-slate-200 flex items-center justify-between shadow-xs">
                      <div className="flex items-center space-x-2.5 min-w-0">
                        <span className="text-xs font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded">PDF</span>
                        <span className="text-xs font-medium text-slate-800 truncate">
                          {assignmentPdfFileName || 'Assignment_Document.pdf'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={handleRemoveAssignmentPdf}
                        className="text-xs font-bold text-red-600 hover:text-red-700 cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  ) : isUploadingAssignmentPdf ? (
                    <div className="p-3 bg-white rounded-xl border border-amber-200 text-xs text-amber-700 font-semibold flex items-center space-x-2">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Uploading Assignment PDF ({assignmentPdfProgress}%)...</span>
                    </div>
                  ) : (
                    <label className="p-3 bg-white border border-dashed border-slate-300 hover:border-amber-500 rounded-xl flex items-center justify-center cursor-pointer space-x-2 text-xs text-slate-600 transition-colors">
                      <Upload className="w-4 h-4 text-amber-600" />
                      <span>+ Upload Assignment PDF (.pdf)</span>
                      <input
                        type="file"
                        accept="application/pdf"
                        onChange={handleAssignmentPdfUpload}
                        className="hidden"
                      />
                    </label>
                  )}
                </div>

                <div className="pt-2 flex justify-end space-x-2">
                  <button
                    type="button"
                    onClick={() => setShowAssignmentModal(false)}
                    className="px-4 py-2 bg-slate-100 text-slate-700 text-xs font-bold rounded-xl cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isUploadingAssignmentPdf}
                    className="px-5 py-2 bg-amber-500 text-slate-950 text-xs font-black rounded-xl shadow-md cursor-pointer disabled:opacity-50"
                  >
                    Save Assignment
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODULE ASSESSMENT MODAL */}
        {showAssessmentModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in overflow-y-auto">
            <div className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-7 shadow-2xl border border-slate-200 space-y-4 my-8">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center space-x-2.5">
                  <div className="w-8 h-8 rounded-xl bg-emerald-100 flex items-center justify-center">
                    <FileQuestion className="w-4 h-4 text-emerald-700" />
                  </div>
                  <div>
                    <h3 className="text-base font-extrabold text-[#0A192F]">
                      Configure Module Assessment
                    </h3>
                    <p className="text-[11px] text-slate-500 font-medium">
                      {modules.find((m) => m.id === targetModuleIdForAssessment)
                        ? `Module 0${modules.find((m) => m.id === targetModuleIdForAssessment)?.moduleNumber}: ${modules.find((m) => m.id === targetModuleIdForAssessment)?.title}`
                        : 'Module Practice Assessment'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAssessmentModal(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Navigation Tabs: Parameters vs Questions */}
              <div className="flex items-center space-x-2 border-b border-slate-100 pb-2">
                <button
                  type="button"
                  onClick={() => { setActiveAssessmentTab('settings'); setIsAddingQuestion(false); }}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    activeAssessmentTab === 'settings'
                      ? 'bg-[#0A192F] text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Assessment Parameters
                </button>
                <button
                  type="button"
                  onClick={() => setActiveAssessmentTab('questions')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5 ${
                    activeAssessmentTab === 'questions'
                      ? 'bg-[#0A192F] text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <span>Questions in Pool</span>
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                    activeAssessmentTab === 'questions' ? 'bg-amber-400 text-slate-950' : 'bg-slate-200 text-slate-700'
                  }`}>
                    {bankQuestions.filter((q) => q.moduleId === targetModuleIdForAssessment).length}
                  </span>
                </button>
              </div>

              {assessmentError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 font-bold flex items-center space-x-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{assessmentError}</span>
                </div>
              )}

              {activeAssessmentTab === 'settings' ? (
                <form onSubmit={handleSaveAssessment} className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-[#0A192F] mb-1">Assessment Title *</label>
                    <input
                      type="text"
                      required
                      value={assessmentTitle}
                      onChange={(e) => setAssessmentTitle(e.target.value)}
                      placeholder="e.g. Module Foundational Practice Quiz"
                      className="w-full text-xs p-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-400 font-bold text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#0A192F] mb-1">Description / Competency Scope</label>
                    <textarea
                      rows={3}
                      value={assessmentDescription}
                      onChange={(e) => setAssessmentDescription(e.target.value)}
                      placeholder="State the core competencies or diagnostic skills evaluated..."
                      className="w-full text-xs p-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-400 text-slate-800"
                    />
                  </div>

                  <div className="p-3.5 bg-emerald-50/60 rounded-2xl border border-emerald-200/80 text-xs space-y-1">
                    <div className="font-bold text-emerald-900 flex items-center space-x-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Formative Practice Test Rules</span>
                    </div>
                    <p className="text-[11px] text-emerald-800 leading-relaxed">
                      Module assessments allow <strong>unlimited practice retakes</strong> for students to achieve mastery before proceeding. Questions can be managed in the "Questions in Pool" tab above.
                    </p>
                  </div>

                  <div className="pt-2 flex justify-end space-x-2">
                    <button
                      type="button"
                      onClick={() => setShowAssessmentModal(false)}
                      className="px-4 py-2 bg-slate-100 text-slate-700 text-xs font-bold rounded-xl cursor-pointer hover:bg-slate-200 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black rounded-xl shadow-md cursor-pointer transition-colors"
                    >
                      Save Assessment Configuration
                    </button>
                  </div>
                </form>
              ) : (
                /* Questions Management Tab */
                <div className="space-y-4">
                  {isAddingQuestion ? (
                    /* Inline Question Form */
                    <form onSubmit={handleSaveQuestion} className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3.5">
                      <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                        <span className="text-xs font-extrabold text-[#0A192F]">
                          {editingQuestionId ? 'Edit Question' : 'Add New Question to Module'}
                        </span>
                        <button
                          type="button"
                          onClick={resetQuestionForm}
                          className="text-xs text-slate-500 hover:text-slate-800 font-bold cursor-pointer"
                        >
                          Back to List
                        </button>
                      </div>

                      {qFormError && (
                        <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 font-bold flex items-center space-x-2">
                          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                          <span>{qFormError}</span>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-[#0A192F] mb-1">Question Type *</label>
                          <select
                            value={qType}
                            onChange={(e) => {
                              setQType(e.target.value as QuestionType);
                              setQSingleCorrect('');
                              setQMultipleCorrect([]);
                              setQTfCorrect('');
                            }}
                            className="w-full text-xs p-2.5 rounded-xl bg-white border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-400 font-bold"
                          >
                            <option value="single">Single Choice (One Correct)</option>
                            <option value="multiple">Multiple Response (Multi Correct)</option>
                            <option value="true_false">True / False Combination</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-[#0A192F] mb-1">Marks</label>
                          <input
                            type="number"
                            min={1}
                            max={10}
                            value={qMarks}
                            onChange={(e) => setQMarks(Number(e.target.value))}
                            className="w-full text-xs p-2.5 rounded-xl bg-white border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-400 font-bold"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-[#0A192F] mb-1">Question Prompt *</label>
                        <textarea
                          rows={2}
                          required
                          value={qText}
                          onChange={(e) => setQText(e.target.value)}
                          placeholder="Type question prompt..."
                          className="w-full text-xs p-2.5 rounded-xl bg-white border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-400 text-slate-900"
                        />
                      </div>

                      {/* Choice Options for Single or Multiple */}
                      {(qType === 'single' || qType === 'multiple') && (
                        <div className="space-y-2">
                          <label className="block text-[11px] font-bold text-[#0A192F]">
                            Options ({qType === 'single' ? 'Select radio for correct answer' : 'Check boxes for correct answers'})
                          </label>
                          <div className="space-y-2">
                            {qOptions.map((opt) => (
                              <div key={opt.id} className="flex items-center space-x-2">
                                <div className="shrink-0 flex items-center justify-center">
                                  {qType === 'single' ? (
                                    <input
                                      type="radio"
                                      name="qSingleCorrectOption"
                                      checked={qSingleCorrect === opt.id}
                                      onChange={() => setQSingleCorrect(opt.id)}
                                      className="w-4 h-4 text-emerald-600 cursor-pointer"
                                    />
                                  ) : (
                                    <input
                                      type="checkbox"
                                      checked={qMultipleCorrect.includes(opt.id)}
                                      onChange={(e) => {
                                        if (e.target.checked) {
                                          setQMultipleCorrect((prev) => [...prev, opt.id]);
                                        } else {
                                          setQMultipleCorrect((prev) => prev.filter((id) => id !== opt.id));
                                        }
                                      }}
                                      className="w-4 h-4 text-emerald-600 rounded cursor-pointer"
                                    />
                                  )}
                                </div>
                                <span className="w-5 text-center font-bold text-xs text-slate-700">{opt.label}.</span>
                                <input
                                  type="text"
                                  value={opt.text}
                                  onChange={(e) => handleQOptionTextChange(opt.id, e.target.value)}
                                  placeholder={`Option ${opt.label} text`}
                                  className="w-full text-xs p-2 rounded-xl bg-white border border-slate-200 focus:outline-none focus:ring-1 focus:ring-emerald-400"
                                />
                                {qOptions.length > 2 && (
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveQOption(opt.id)}
                                    className="p-1 text-slate-400 hover:text-rose-600"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                          {qOptions.length < 6 && (
                            <button
                              type="button"
                              onClick={handleAddQOption}
                              className="text-xs font-bold text-emerald-700 hover:underline cursor-pointer flex items-center space-x-1 pt-1"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Add Option</span>
                            </button>
                          )}
                        </div>
                      )}

                      {/* True/False Statements */}
                      {qType === 'true_false' && (
                        <div className="space-y-2">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">Statement 1 *</label>
                            <input
                              type="text"
                              value={qStatement1}
                              onChange={(e) => setQStatement1(e.target.value)}
                              placeholder="Statement 1 text..."
                              className="w-full text-xs p-2 rounded-xl bg-white border border-slate-200"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">Statement 2 *</label>
                            <input
                              type="text"
                              value={qStatement2}
                              onChange={(e) => setQStatement2(e.target.value)}
                              placeholder="Statement 2 text..."
                              className="w-full text-xs p-2 rounded-xl bg-white border border-slate-200"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">Correct Combination *</label>
                            <select
                              value={qTfCorrect}
                              onChange={(e) => setQTfCorrect(e.target.value)}
                              className="w-full text-xs p-2 rounded-xl bg-white border border-slate-200 font-bold"
                            >
                              <option value="">Select correct answer...</option>
                              <option value="A">A: Statement 1 is TRUE, Statement 2 is FALSE</option>
                              <option value="B">B: Statement 1 is FALSE, Statement 2 is TRUE</option>
                              <option value="C">C: Both Statement 1 and Statement 2 are TRUE</option>
                              <option value="D">D: Both Statement 1 and Statement 2 are FALSE</option>
                            </select>
                          </div>
                        </div>
                      )}

                      <div>
                        <label className="block text-[11px] font-bold text-[#0A192F] mb-1">Explanation (Optional)</label>
                        <input
                          type="text"
                          value={qExplanation}
                          onChange={(e) => setQExplanation(e.target.value)}
                          placeholder="Provide forensic explanation shown after student practice attempt..."
                          className="w-full text-xs p-2 rounded-xl bg-white border border-slate-200"
                        />
                      </div>

                      <div className="pt-1 flex justify-end space-x-2">
                        <button
                          type="button"
                          onClick={resetQuestionForm}
                          className="px-3.5 py-1.5 bg-slate-200 text-slate-700 text-xs font-bold rounded-xl cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl cursor-pointer"
                        >
                          {editingQuestionId ? 'Update Question' : 'Save Question to Bank'}
                        </button>
                      </div>
                    </form>
                  ) : (
                    /* Questions List */
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-600">
                          {bankQuestions.filter((q) => q.moduleId === targetModuleIdForAssessment).length} questions associated with this module
                        </span>
                        {bankQuestions.filter((q) => q.moduleId === targetModuleIdForAssessment).length > 0 && (
                          <button
                            type="button"
                            onClick={openAddQuestionForm}
                            className="inline-flex items-center space-x-1.5 text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 px-3 py-1.5 rounded-xl transition-colors cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Add Question</span>
                          </button>
                        )}
                      </div>

                      {bankQuestions.filter((q) => q.moduleId === targetModuleIdForAssessment).length === 0 ? (
                        <div className="p-6 bg-slate-50 border border-dashed border-slate-200 rounded-2xl text-center space-y-2">
                          <HelpCircle className="w-8 h-8 text-slate-400 mx-auto" />
                          <p className="text-xs font-bold text-slate-700">No custom questions added yet</p>
                          <p className="text-[11px] text-slate-500 max-w-sm mx-auto">
                            The student assessment uses default curriculum practice questions for this module. You can add custom questions anytime by clicking below.
                          </p>
                          <button
                            type="button"
                            onClick={openAddQuestionForm}
                            className="inline-flex items-center space-x-1 text-xs font-bold text-emerald-800 bg-emerald-100 hover:bg-emerald-200 px-3.5 py-1.5 rounded-xl transition-colors cursor-pointer mt-1"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Create First Question</span>
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                          {bankQuestions
                            .filter((q) => q.moduleId === targetModuleIdForAssessment)
                            .map((q, idx) => (
                              <div
                                key={q.id}
                                className="p-3 bg-slate-50 hover:bg-slate-100/80 rounded-xl border border-slate-200 transition-colors flex items-center justify-between gap-3 text-xs"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex items-center space-x-2">
                                    <span className="font-extrabold text-slate-900">Q{idx + 1}.</span>
                                    <span className="text-[10px] uppercase font-bold px-1.5 py-0.2 bg-slate-200 rounded text-slate-700">
                                      {q.type.replace('_', ' ')}
                                    </span>
                                    <span className="text-[10px] font-bold text-emerald-700">
                                      {q.marks} Mark{q.marks === 1 ? '' : 's'}
                                    </span>
                                  </div>
                                  <p className="text-slate-800 font-medium truncate max-w-[420px]">{q.text}</p>
                                </div>
                                <div className="flex items-center space-x-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => openEditQuestionForm(q)}
                                    className="p-1.5 text-slate-500 hover:text-emerald-700 bg-white border border-slate-200 rounded-lg cursor-pointer"
                                    title="Edit Question"
                                  >
                                    <Edit className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => deleteQuestion(q.id)}
                                    className="p-1.5 text-slate-500 hover:text-rose-600 bg-white border border-slate-200 rounded-lg cursor-pointer"
                                    title="Delete Question"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            ))}
                        </div>
                      )}

                      <div className="pt-2 border-t border-slate-100 flex justify-end">
                        <button
                          type="button"
                          onClick={() => setActiveAssessmentTab('settings')}
                          className="px-4 py-2 bg-[#0A192F] text-white text-xs font-bold rounded-xl cursor-pointer"
                        >
                          Return to Parameters
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
        {/* Landing Page Publication Confirmation Modal */}
        {showPublishConfirmModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in">
            <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-100 space-y-5 animate-scale-in">
              <div className="flex items-center space-x-3">
                <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                  <Globe className="w-6 h-6 text-amber-600" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-[#0A192F]">Publish to Landing Page?</h3>
                  <p className="text-xs text-slate-500 font-medium">Confirm course visibility & pricing</p>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2 text-xs text-slate-700">
                <p>
                  You are publishing <strong className="text-slate-900 font-bold">{courseName}</strong> on the public Landing Page.
                </p>
                <div className="flex items-center justify-between pt-2 border-t border-slate-200 font-mono">
                  <span className="text-slate-500">Configured Fee:</span>
                  <span className="text-sm font-extrabold text-amber-600">£{courseFee.toFixed(2)} GBP</span>
                </div>
                <div className="flex items-center justify-between font-mono">
                  <span className="text-slate-500">Landing Order:</span>
                  <span className="font-bold text-slate-800">#{order}</span>
                </div>
                <p className="text-[11px] text-slate-500 pt-1 leading-snug">
                  Prospective students can review the curriculum and register for £{courseFee.toFixed(2)}. Existing enrolled students will see it in their Dashboard under Available Courses.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => executeSaveCourse(true)}
                  disabled={isSaving}
                  className="flex-1 py-3 px-4 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs rounded-xl shadow-md transition-all cursor-pointer flex items-center justify-center space-x-1.5"
                >
                  {isSaving && <Loader2 className="w-4 h-4 animate-spin text-slate-950" />}
                  <span>Confirm & Publish</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowPublishConfirmModal(false)}
                  disabled={isSaving}
                  className="py-3 px-4 bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 font-bold text-xs rounded-xl transition-all cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Custom Repositioning Warning Modal for Module / Topic Up & Down */}
        {pendingReorder && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in">
            <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-scale-in">
              <div className="flex items-start space-x-3">
                <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-6 h-6 text-amber-600" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold text-[#0A192F]">
                    Reposition {pendingReorder.kind === 'module' ? 'Module' : 'Topic'}?
                  </h3>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    Confirm {pendingReorder.direction === 'up' ? 'moving up' : 'moving down'} in curriculum sequence
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200/80 space-y-2.5 text-xs text-slate-700">
                {pendingReorder.kind === 'topic' && (
                  <p className="text-[11px] font-bold text-amber-900">
                    {pendingReorder.moduleLabel}
                  </p>
                )}
                <p>
                  Move <strong className="text-slate-900 font-bold">"{pendingReorder.title}"</strong>{' '}
                  <strong className="text-amber-800">{pendingReorder.direction.toUpperCase()}</strong> from position{' '}
                  <span className="font-mono font-bold text-slate-900">#{pendingReorder.fromPos}</span> to{' '}
                  <span className="font-mono font-bold text-amber-800">#{pendingReorder.toPos}</span>.
                </p>
                <p className="text-[11px] text-slate-600 pt-1.5 border-t border-amber-200/70 leading-relaxed">
                  It will swap places with <strong className="text-slate-900">"{pendingReorder.swapWithTitle}"</strong>.{' '}
                  {pendingReorder.kind === 'module'
                    ? 'Changing module order updates module numbering and the sequential unlock progression for students.'
                    : 'Changing topic order updates the lesson sequence and completion unlock order inside this module.'}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingReorder(null)}
                  className="py-2.5 px-4 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs rounded-xl transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmPendingReorder}
                  className="flex-1 py-2.5 px-4 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs rounded-xl shadow-md transition-all cursor-pointer inline-flex items-center justify-center space-x-1.5"
                >
                  {pendingReorder.direction === 'up' ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                  <span>
                    Confirm Move {pendingReorder.direction === 'up' ? 'Up' : 'Down'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AdminLayout>
  );
};
