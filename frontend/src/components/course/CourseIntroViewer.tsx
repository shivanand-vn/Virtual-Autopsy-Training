import React, { useState, useEffect } from 'react';
import {
  PlayCircle,
  FileText,
  Download,
  ExternalLink,
  Sparkles,
  BookOpen,
  Maximize2,
  X,
} from 'lucide-react';
import { api } from '../../lib/api';
import {
  extractBunnyVideoId,
  isBunnyTokenMissingOrExpired,
  normalizeBunnyStreamUrl,
  normalizeVideoUrl,
} from '../../lib/videoUtils';
import { BunnyVideoPlayer } from './BunnyVideoPlayer';
import type { IntroContentType } from '../../types/course';

export interface IntroCoursePayload {
  id?: string;
  title?: string;
  name?: string;
  thumbnailUrl?: string;
  thumbnail?: string;
  introType?: IntroContentType;
  introTitle?: string;
  introDescription?: string;
  introVideoUrl?: string;
  introStreamUrl?: string;
  introBunnyVideoId?: string;
  introDocumentUrl?: string;
  introDocumentName?: string;
  introDocumentMimeType?: string;
  introDocumentHtml?: string;
}

interface CourseIntroViewerProps {
  course: IntroCoursePayload;
  compact?: boolean;
  onEnrollClick?: () => void;
  enrollLabel?: string;
}

export const CourseIntroViewer: React.FC<CourseIntroViewerProps> = ({
  course,
  compact = false,
  onEnrollClick,
  enrollLabel,
}) => {
  const [resolvedVideoUrl, setResolvedVideoUrl] = useState<string>('');
  const [resolvedStreamUrl, setResolvedStreamUrl] = useState<string>('');
  const [docViewMode, setDocViewMode] = useState<'html' | 'office'>('html');
  const [isDocModalOpen, setIsDocModalOpen] = useState(false);

  const normalizedIntroType: IntroContentType =
    course.introType === 'video'
      ? 'video'
      : course.introType === 'document'
      ? 'document'
      : 'none';

  useEffect(() => {
    if (normalizedIntroType !== 'video') {
      setResolvedVideoUrl('');
      setResolvedStreamUrl('');
      return;
    }

    let cancelled = false;
    let raw = course.introVideoUrl || '';
    const norm = normalizeVideoUrl(raw);
    if (norm.url) raw = norm.url;

    const bunnyId = extractBunnyVideoId(raw, course.introBunnyVideoId || norm.bunnyVideoId);
    const existingStreamUrl = normalizeBunnyStreamUrl(course.introStreamUrl);

    if (bunnyId && (!existingStreamUrl || isBunnyTokenMissingOrExpired(existingStreamUrl))) {
      setResolvedStreamUrl('');
      setResolvedVideoUrl(raw);

      const endpoint = course.id
        ? `/courses/public/${course.id}/intro-stream`
        : `/courses/stream-token/${bunnyId}`;

      api
        .get<{ embedUrl?: string; streamUrl?: string }>(endpoint)
        .then((res) => {
          if (cancelled) return;
          if (res?.data?.streamUrl) {
            setResolvedStreamUrl(normalizeBunnyStreamUrl(res.data.streamUrl));
          }
          if (res?.data?.embedUrl) {
            setResolvedVideoUrl(res.data.embedUrl);
          } else {
            setResolvedVideoUrl(raw);
          }
        })
        .catch(() => {
          if (!cancelled) setResolvedVideoUrl(raw);
        });

      return () => {
        cancelled = true;
      };
    }

    setResolvedStreamUrl(existingStreamUrl);
    setResolvedVideoUrl(raw);
  }, [normalizedIntroType, course.id, course.introVideoUrl, course.introStreamUrl, course.introBunnyVideoId]);

  if (normalizedIntroType === 'none') {
    return null;
  }

  const docUrl = course.introDocumentUrl || '';
  const docName = course.introDocumentName || (docUrl ? docUrl.split('/').pop()?.split('?')[0] : '') || 'Course_Introduction';
  const isPdfDoc =
    course.introDocumentMimeType === 'application/pdf' ||
    docName.toLowerCase().endsWith('.pdf') ||
    docUrl.toLowerCase().includes('.pdf');
  const isWordDoc =
    !isPdfDoc &&
    (Boolean(course.introDocumentHtml) ||
      /\.(docx?)$/i.test(docName) ||
      /\.(docx?)(\?|$)/i.test(docUrl) ||
      Boolean(course.introDocumentMimeType?.includes('word') || course.introDocumentMimeType?.includes('msword')));

  const officeViewerUrl = docUrl
    ? `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(docUrl)}`
    : '';

  // Render Video Player
  if (normalizedIntroType === 'video') {
    const activeBunnyId = extractBunnyVideoId(resolvedVideoUrl, course.introBunnyVideoId);

    return (
      <div className="rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 shadow-lg text-white">
        <div className="px-4 py-2.5 bg-slate-900/95 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center space-x-2 min-w-0">
            <PlayCircle className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="text-xs font-extrabold tracking-tight text-white truncate">
              {course.introTitle || 'Free Course Introduction Video'}
            </span>
          </div>
        </div>

        <div className="relative aspect-video bg-black w-full">
          {resolvedStreamUrl || resolvedVideoUrl ? (
            <BunnyVideoPlayer
              streamUrl={resolvedStreamUrl}
              embedUrl={resolvedVideoUrl}
              bunnyVideoId={activeBunnyId || undefined}
              poster={course.thumbnailUrl || course.thumbnail || undefined}
              title={course.introTitle || `${course.title || 'Course'} Introduction`}
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 text-xs space-y-2 p-6">
              <PlayCircle className="w-10 h-10 text-amber-400/70" />
              <span>Introduction video preview is preparing...</span>
            </div>
          )}
        </div>

        {!compact && (course.introDescription || onEnrollClick) && (
          <div className="p-4 bg-slate-900/80 border-t border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            {course.introDescription && (
              <p className="text-xs text-slate-300 leading-relaxed flex-1">
                {course.introDescription}
              </p>
            )}
            {onEnrollClick && (
              <button
                type="button"
                onClick={onEnrollClick}
                className="px-4 py-2 bg-[#F5A623] hover:bg-[#E0951C] text-slate-950 font-black text-xs rounded-xl transition-all cursor-pointer shrink-0"
              >
                {enrollLabel || 'Enroll to Unlock Full Course'}
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  // Render Document Viewer (.doc, .docx, .pdf, or intro notes)
  const renderDocumentSurface = (tall: boolean) => {
    const heightClass = tall ? 'h-[520px]' : compact ? 'h-[260px]' : 'h-[420px]';

    if (isPdfDoc && docUrl) {
      return (
        <div className="w-full bg-slate-100 rounded-xl overflow-hidden border border-slate-200">
          <iframe
            src={`${docUrl}#toolbar=1`}
            className={`w-full ${heightClass} border-0`}
            title={course.introTitle || docName}
          />
        </div>
      );
    }

    if (course.introDocumentHtml && docViewMode === 'html') {
      return (
        <div
          className={`w-full ${compact ? 'max-h-[260px]' : 'max-h-[460px]'} overflow-y-auto bg-white p-5 sm:p-6 rounded-xl border border-slate-200 text-slate-800 text-xs sm:text-sm leading-relaxed space-y-3 [&_h1]:text-lg [&_h1]:font-black [&_h1]:text-[#0A192F] [&_h2]:text-base [&_h2]:font-extrabold [&_h2]:text-[#0A192F] [&_h3]:text-sm [&_h3]:font-bold [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:mb-2`}
          dangerouslySetInnerHTML={{ __html: course.introDocumentHtml }}
        />
      );
    }

    if (isWordDoc && officeViewerUrl) {
      return (
        <div className="w-full bg-slate-100 rounded-xl overflow-hidden border border-slate-200">
          <iframe
            src={officeViewerUrl}
            className={`w-full ${heightClass} border-0`}
            title={course.introTitle || docName}
          />
        </div>
      );
    }

    if (course.introDescription) {
      return (
        <div className="p-5 bg-white rounded-xl border border-slate-200 text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line max-h-[360px] overflow-y-auto">
          {course.introDescription}
        </div>
      );
    }

    return null;
  };

  return (
    <>
      <div className="rounded-2xl overflow-hidden bg-slate-50 border border-slate-200 shadow-xs">
        <div className="px-4 py-3 bg-[#0A192F] text-white flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center space-x-2 min-w-0">
            <FileText className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="text-xs font-extrabold tracking-tight truncate">
              {course.introTitle || 'Free Course Introduction Document'}
            </span>
          </div>
          <div className="flex items-center space-x-2">
            <span className="inline-flex items-center space-x-1 text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 shrink-0">
              <Sparkles className="w-2.5 h-2.5 text-emerald-300" />
              <span>Free Public Preview</span>
            </span>
            {compact && docUrl && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsDocModalOpen(true);
                }}
                className="inline-flex items-center space-x-1 text-[10px] font-bold px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
              >
                <Maximize2 className="w-3 h-3" />
                <span>Read Fullscreen</span>
              </button>
            )}
          </div>
        </div>

        <div className="p-4 space-y-3">
          {course.introDescription && docUrl && (
            <p className="text-xs text-slate-600 leading-relaxed">{course.introDescription}</p>
          )}

          {renderDocumentSurface(false)}

          {docUrl && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
              <div className="flex items-center space-x-2 text-slate-600 min-w-0">
                <BookOpen className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span className="font-semibold truncate">{docName}</span>
              </div>
              <div className="flex items-center space-x-2">
                {course.introDocumentHtml && officeViewerUrl && (
                  <button
                    type="button"
                    onClick={() => setDocViewMode((prev) => (prev === 'html' ? 'office' : 'html'))}
                    className="px-2.5 py-1.5 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold text-[11px] rounded-lg transition-colors cursor-pointer"
                  >
                    {docViewMode === 'html' ? 'Office Layout View' : 'Inline Reader View'}
                  </button>
                )}
                <a
                  href={docUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold text-[11px] rounded-lg transition-colors"
                >
                  <Download className="w-3.5 h-3.5 text-amber-700" />
                  <span>Open / Download</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Fullscreen Document Modal */}
      {isDocModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
          onClick={() => setIsDocModalOpen(false)}
        >
          <div
            className="bg-white rounded-3xl max-w-4xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                  Free Public Course Introduction
                </span>
                <h3 className="text-lg font-black text-[#0A192F] mt-1">
                  {course.introTitle || course.title || course.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsDocModalOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderDocumentSurface(true)}
          </div>
        </div>
      )}
    </>
  );
};
