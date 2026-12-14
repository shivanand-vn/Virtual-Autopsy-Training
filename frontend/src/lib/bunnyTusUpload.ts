import { DetailedError, Upload } from 'tus-js-client';
import { api, sanitizeErrorMessage } from './api';
import { normalizeBunnyStreamUrl } from './videoUtils';

export const MAX_VIDEO_UPLOAD_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB via direct Bunny TUS upload
const TUS_CHUNK_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB chunks bypass gateway/proxy body limits cleanly

const VIDEO_FILE_EXTENSIONS = new Set([
  'mp4',
  'webm',
  'mov',
  'mkv',
  'm4v',
  'avi',
  'mpeg',
  'mpg',
  'ogv',
  '3gp',
]);

interface InitBunnyUploadResponse {
  endpoint: string;
  libraryId: string;
  videoId: string;
  bunnyVideoId?: string;
  expirationTime: number;
  signature: string;
  url: string;
  streamUrl?: string;
  provider?: string;
}

export interface UploadedBunnyVideoResult {
  url: string;
  streamUrl: string;
  bunnyVideoId: string;
  fileName: string;
}

export interface BunnyTusUploadOptions {
  title?: string;
  source?: 'course_intro' | 'module_topic';
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}

export function isValidVideoFile(file: File): boolean {
  if (file.type && file.type.startsWith('video/')) return true;
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  return VIDEO_FILE_EXTENSIONS.has(ext);
}

export function formatUploadFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function cleanupOrphanedBunnyVideo(videoId: string, source?: string): Promise<void> {
  if (!videoId) return;
  try {
    await api.post('/courses/delete-media', {
      bunnyVideoId: videoId,
      provider: 'bunny',
      ...(source ? { source } : {}),
    });
  } catch (cleanupErr) {
    console.warn('[Bunny TUS] Failed to clean up incomplete video GUID:', videoId, cleanupErr);
  }
}

function extractTusErrorMessage(error: Error | DetailedError): string {
  const originalResponse = (error as DetailedError).originalResponse;
  const status = originalResponse ? originalResponse.getStatus() : undefined;
  const body = originalResponse ? originalResponse.getBody() : '';

  if (status === 401 || status === 403) {
    return 'Video upload authorization expired or was rejected by Bunny Stream. Please try again.';
  }
  if (status === 413) {
    return 'Video upload rejected due to storage quota or chunk size limit.';
  }

  const raw = body || error.message || 'Video upload failed. Please check your connection and try again.';
  return sanitizeErrorMessage(
    raw,
    'Video upload connection interrupted. Please check your network connection and try again.'
  );
}

/**
 * Upload a course video directly from the browser to Bunny Stream using the
 * resumable TUS 1.0.0 protocol in 5 MB chunks (supports videos >100 MB up to 10 GB+).
 */
export async function uploadVideoViaBunnyTus(
  file: File,
  options: BunnyTusUploadOptions = {}
): Promise<UploadedBunnyVideoResult> {
  const { title, source, onProgress, signal } = options;

  if (signal?.aborted) {
    throw new DOMException('Upload aborted by user', 'AbortError');
  }

  const cleanTitle = (title || file.name).replace(/\.[^/.]+$/, '').trim() || 'Course Video';

  const initRes = await api.post<InitBunnyUploadResponse>('/courses/init-video-upload', {
    title: cleanTitle,
    fileName: file.name,
  });

  const session = initRes?.data;
  if (!session?.videoId || !session?.signature || !session?.libraryId) {
    throw new Error(initRes?.message || 'Could not initialize Bunny Stream direct upload session.');
  }

  if (signal?.aborted) {
    void cleanupOrphanedBunnyVideo(session.videoId, source);
    throw new DOMException('Upload aborted by user', 'AbortError');
  }

  return new Promise<UploadedBunnyVideoResult>((resolve, reject) => {
    let settled = false;
    let wasAborted = false;

    const cleanupSignal = () => {
      if (signal) {
        signal.removeEventListener('abort', handleAbort);
      }
    };

    const tusUpload = new Upload(file, {
      endpoint: session.endpoint || 'https://video.bunnycdn.com/tusupload',
      chunkSize: TUS_CHUNK_SIZE_BYTES,
      retryDelays: [0, 1000, 3000, 5000, 10000],
      storeFingerprintForResuming: false,
      headers: {
        AuthorizationSignature: session.signature,
        AuthorizationExpire: String(session.expirationTime),
        LibraryId: String(session.libraryId),
        VideoId: session.videoId,
      },
      metadata: {
        filetype: file.type || 'video/mp4',
        title: cleanTitle.slice(0, 200),
      },
      onProgress: (bytesUploaded, bytesTotal) => {
        if (wasAborted || settled || !onProgress) return;
        if (bytesTotal > 0) {
          const pct = Math.min(99, Math.round((bytesUploaded / bytesTotal) * 100));
          onProgress(pct);
        }
      },
      onError: (err) => {
        if (settled) return;
        settled = true;
        cleanupSignal();

        if (wasAborted || signal?.aborted) {
          reject(new DOMException('Upload aborted by user', 'AbortError'));
          return;
        }

        void cleanupOrphanedBunnyVideo(session.videoId, source);
        reject(new Error(extractTusErrorMessage(err)));
      },
      onSuccess: () => {
        if (settled) return;
        settled = true;
        cleanupSignal();

        if (wasAborted || signal?.aborted) {
          void cleanupOrphanedBunnyVideo(session.videoId, source);
          reject(new DOMException('Upload aborted by user', 'AbortError'));
          return;
        }

        onProgress?.(100);
        resolve({
          url: session.url,
          streamUrl: session.streamUrl ? normalizeBunnyStreamUrl(session.streamUrl) : '',
          bunnyVideoId: session.bunnyVideoId || session.videoId,
          fileName: file.name,
        });
      },
    });

    function handleAbort() {
      if (settled || wasAborted) return;
      wasAborted = true;
      settled = true;
      cleanupSignal();

      void tusUpload.abort(true).catch(() => undefined);
      void cleanupOrphanedBunnyVideo(session.videoId, source);
      reject(new DOMException('Upload aborted by user', 'AbortError'));
    }

    if (signal) {
      signal.addEventListener('abort', handleAbort, { once: true });
    }

    tusUpload.start();
  });
}
