import React, { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  buildBunnyMp4FallbackUrls,
  buildEmbedIframeSrc,
  deriveBunnyPosterUrl,
  isBunnyEmbedUrl,
  isEmbedVideoUrl,
  normalizeBunnyStreamUrl,
} from '../../lib/videoUtils';

interface BunnyVideoPlayerProps {
  streamUrl?: string;
  embedUrl?: string;
  bunnyVideoId?: string;
  poster?: string;
  title?: string;
  autoPlay?: boolean;
  className?: string;
  iframeRef?: React.RefObject<HTMLIFrameElement | null>;
  onTimeUpdate?: React.ReactEventHandler<HTMLVideoElement>;
  onEnded?: React.ReactEventHandler<HTMLVideoElement>;
}

/**
 * Plays Bunny Stream videos via direct HLS (<video> + hls.js) with MP4 fallback,
 * avoiding domain-allowlist 403 blocks from iframe.mediadelivery.net on local/preview hosts.
 * Falls back cleanly to standard <video> or <iframe> for non-Bunny video URLs.
 */
export const BunnyVideoPlayer: React.FC<BunnyVideoPlayerProps> = ({
  streamUrl,
  embedUrl,
  bunnyVideoId,
  poster,
  title,
  autoPlay = false,
  className = 'w-full h-full object-contain bg-black',
  iframeRef,
  onTimeUpdate,
  onEnded,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const normalizedStreamUrl = useMemo(() => normalizeBunnyStreamUrl(streamUrl), [streamUrl]);
  const mp4Fallbacks = useMemo(
    () => buildBunnyMp4FallbackUrls(normalizedStreamUrl, bunnyVideoId),
    [normalizedStreamUrl, bunnyVideoId]
  );
  const effectivePoster = useMemo(() => {
    const bunnyPoster = deriveBunnyPosterUrl(normalizedStreamUrl, bunnyVideoId);
    if (poster && poster !== '/autop.png') return poster;
    return bunnyPoster || poster;
  }, [normalizedStreamUrl, bunnyVideoId, poster]);

  const [mode, setMode] = useState<'hls' | 'mp4' | 'iframe'>(() =>
    normalizedStreamUrl ? 'hls' : isEmbedVideoUrl(embedUrl) ? 'iframe' : 'mp4'
  );
  const [mp4Index, setMp4Index] = useState(0);

  useEffect(() => {
    setMode(normalizedStreamUrl ? 'hls' : isEmbedVideoUrl(embedUrl) ? 'iframe' : 'mp4');
    setMp4Index(0);
  }, [normalizedStreamUrl, embedUrl]);

  useEffect(() => {
    if (mode !== 'hls' || !normalizedStreamUrl) return;
    const videoEl = videoRef.current;
    if (!videoEl) return;

    const advanceToFallback = () => {
      if (mp4Fallbacks.length > 0) {
        setMode('mp4');
        setMp4Index(0);
      } else if (isEmbedVideoUrl(embedUrl)) {
        setMode('iframe');
      }
    };

    if (Hls.isSupported()) {
      let querySuffix = '';
      let streamOrigin = '';
      try {
        const parsed = new URL(normalizedStreamUrl);
        querySuffix = parsed.search;
        streamOrigin = parsed.origin;
      } catch {
        // Ignore malformed URL
      }

      const hls = new Hls({
        enableWorker: true,
        xhrSetup: (xhr, reqUrl) => {
          if (querySuffix && streamOrigin && reqUrl.startsWith(streamOrigin) && !reqUrl.includes('token=')) {
            const sep = reqUrl.includes('?') ? '&' : '?';
            const rawParams = querySuffix.replace(/^\?/, '');
            xhr.open('GET', `${reqUrl}${sep}${rawParams}`, true);
          }
        },
      });

      hls.loadSource(normalizedStreamUrl);
      hls.attachMedia(videoEl);

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (autoPlay) {
          videoEl.play().catch(() => {
            // Browser autoplay policy may require user interaction
          });
        }
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          hls.destroy();
          advanceToFallback();
        }
      });

      return () => {
        hls.destroy();
      };
    }

    if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
      videoEl.src = normalizedStreamUrl;
      return;
    }

    advanceToFallback();
  }, [mode, normalizedStreamUrl, embedUrl, mp4Fallbacks, autoPlay]);

  if (mode === 'iframe' && embedUrl && isEmbedVideoUrl(embedUrl)) {
    return (
      <iframe
        ref={iframeRef}
        src={buildEmbedIframeSrc(embedUrl, autoPlay)}
        loading="lazy"
        referrerPolicy={isBunnyEmbedUrl(embedUrl) ? 'no-referrer' : undefined}
        className="w-full h-full border-0"
        allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture;"
        allowFullScreen
        title={title || 'Course Video'}
      />
    );
  }

  const directVideoSrc =
    mode === 'mp4'
      ? (normalizedStreamUrl ? mp4Fallbacks[mp4Index] : embedUrl) || undefined
      : undefined;

  return (
    <video
      ref={videoRef}
      src={directVideoSrc}
      controls
      playsInline
      autoPlay={autoPlay}
      poster={effectivePoster}
      preload="metadata"
      onTimeUpdate={onTimeUpdate}
      onEnded={onEnded}
      onError={() => {
        if (mode === 'mp4' && normalizedStreamUrl) {
          if (mp4Index + 1 < mp4Fallbacks.length) {
            setMp4Index((i) => i + 1);
          } else if (isEmbedVideoUrl(embedUrl)) {
            setMode('iframe');
          }
        }
      }}
      className={className}
    >
      Your browser does not support HTML5 video playback.
    </video>
  );
};
