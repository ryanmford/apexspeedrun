import React, { useEffect, useState, useCallback, useRef } from "react";
import {
  X,
  ExternalLink,
  Loader2,
  AlertTriangle,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAppStore } from "../../store/useAppStore";
import {
  cn,
  formatMediaTimestamp,
  isSafeHttpUrl,
  resolveVideoEmbed,
} from "../../lib/asr-utils";
import { useModalBehavior } from "../../hooks/useModalBehavior";
import { useSwipeSheet } from "../../hooks/useSwipeSheet";

const IFRAME_LOAD_TIMEOUT_MS = 6000;
const FRAME_STEP_SECONDS = 1 / 30;
const PLAYBACK_RATES = [0.25, 0.5, 1] as const;

const PROVIDER_LABELS: Record<string, string> = {
  youtube: "YouTube",
  instagram: "Instagram",
  "gdrive-file": "Google Drive",
  "gdrive-folder": "Google Drive",
  vimeo: "Vimeo",
  tiktok: "TikTok",
  direct: "Direct Video",
};

export const ASRVideoModal = () => {
  const playingVideoUrl = useAppStore((s) => s.playingVideoUrl);
  const playingVideoTitle = useAppStore((s) => s.playingVideoTitle);
  const closeVideo = useAppStore((s) => s.closeVideo);
  const [internalUrl, setInternalUrl] = useState(playingVideoUrl);
  const [isLoading, setIsLoading] = useState(true);
  const [timedOut, setTimedOut] = useState(false);
  const [hasMediaError, setHasMediaError] = useState(false);
  const [replayNonce, setReplayNonce] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [playheadSec, setPlayheadSec] = useState<number>(0);
  const location = useLocation();
  const navigate = useNavigate();

  const containerRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const closingExplicitlyRef = useRef(false);
  const lastState = useRef(
    Boolean((location.state as Record<string, unknown>)?.videoModal),
  );

  const isOpen = Boolean(playingVideoUrl);
  const safeExternalUrl = isSafeHttpUrl(internalUrl)
    ? internalUrl!.trim()
    : null;
  const embedSpec = resolveVideoEmbed(safeExternalUrl);

  useEffect(() => {
    if (playingVideoUrl) {
      setInternalUrl(playingVideoUrl);
      setIsLoading(true);
      setTimedOut(false);
      setHasMediaError(false);
      setReplayNonce(0);
      setPlaybackRate(1);
      setPlayheadSec(0);
    }
  }, [playingVideoUrl]);

  useEffect(() => {
    if (!isOpen || !embedSpec || embedSpec.kind !== "iframe" || !isLoading) {
      return;
    }
    const timer = window.setTimeout(() => {
      setTimedOut(true);
    }, IFRAME_LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [isOpen, embedSpec, isLoading, replayNonce]);

  useEffect(() => {
    if (!isOpen) {
      closingExplicitlyRef.current = false;
    }
  }, [isOpen]);

  useEffect(() => {
    const isVideoModalInHistory = Boolean(
      (location.state as Record<string, unknown>)?.videoModal,
    );

    if (isOpen && !isVideoModalInHistory && !closingExplicitlyRef.current) {
      if (lastState.current) {
        closeVideo();
      } else {
        navigate(location.pathname + location.search, {
          state: {
            ...((location.state as Record<string, unknown>) || {}),
            videoModal: true,
          },
          replace: false,
        });
      }
    }

    lastState.current = isVideoModalInHistory;
  }, [
    isOpen,
    location.state,
    location.pathname,
    location.search,
    navigate,
    closeVideo,
  ]);

  const handleClose = useCallback(() => {
    closingExplicitlyRef.current = true;
    closeVideo();

    const stateObj = (location.state as Record<string, unknown>) || {};
    if (stateObj.videoModal) {
      const restState = { ...stateObj };
      delete restState.videoModal;
      navigate(location.pathname + location.search, {
        state: restState,
        replace: true,
      });
    }
  }, [location.pathname, location.search, location.state, navigate, closeVideo]);

  const handleReplayFromTimestamp = useCallback(() => {
    if (!embedSpec) return;
    if (embedSpec.kind === "video") {
      const v = videoRef.current;
      if (!v) return;
      const startAt = embedSpec.startSeconds ?? 0;
      v.currentTime = startAt;
      setPlayheadSec(startAt);
      void v.play().catch(() => {});
      return;
    }
    setIsLoading(true);
    setTimedOut(false);
    setReplayNonce((n) => n + 1);
  }, [embedSpec]);

  const stepFrame = useCallback((direction: -1 | 1) => {
    const v = videoRef.current;
    if (!v) return;
    v.pause();
    const duration = Number.isFinite(v.duration) ? v.duration : Infinity;
    const next = Math.max(
      0,
      Math.min(duration, v.currentTime + direction * FRAME_STEP_SECONDS),
    );
    v.currentTime = next;
    setPlayheadSec(next);
  }, []);

  const handleSelectRate = useCallback((rate: number) => {
    setPlaybackRate(rate);
    if (videoRef.current) {
      videoRef.current.playbackRate = rate;
    }
  }, []);

  useEffect(() => {
    if (!isOpen || embedSpec?.kind !== "video") return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === ",") {
        e.preventDefault();
        stepFrame(-1);
      } else if (e.key === ".") {
        e.preventDefault();
        stepFrame(1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, embedSpec?.kind, stepFrame]);

  useModalBehavior(isOpen, handleClose, containerRef);

  const swipeHandlers = useSwipeSheet({
    panelRef: containerRef,
    backdropRef,
    enabled: isOpen,
    maxWidthPx: 768,
    dismissDistancePx: 85,
    dismissVelocityPxPerMs: 0.45,
    onDismiss: handleClose,
  });

  if (!isOpen) return null;

  const showEmbed = Boolean(embedSpec) && !hasMediaError;
  const layout = embedSpec?.layout || "landscape";
  const providerLabel = embedSpec
    ? PROVIDER_LABELS[embedSpec.provider] || embedSpec.provider
    : null;
  const hasTimestampCue =
    Boolean(embedSpec) && embedSpec?.startSeconds !== undefined;

  const frameSizeClass = !showEmbed
    ? "w-full max-w-md min-h-[320px]"
    : layout === "portrait"
      ? "w-full max-w-[420px] h-[82dvh] max-h-[820px]"
      : layout === "card"
        ? "w-full max-w-[520px] h-[80dvh] max-h-[760px]"
        : "w-full max-w-4xl";

  return (
    <div
      className="fixed inset-0 z-[260] flex items-center justify-center pointer-events-auto p-3 sm:p-6 lg:p-10"
      role="dialog"
      aria-modal="true"
      aria-label={playingVideoTitle || "Video Proof Player"}
    >
      <div
        ref={backdropRef}
        className="absolute inset-0 bg-black/88 sm:backdrop-blur-sm asr-backdrop-in"
        onClick={handleClose}
        aria-hidden="true"
      />

      <div
        ref={containerRef}
        tabIndex={-1}
        {...swipeHandlers}
        className={cn(
          "relative mx-auto overflow-hidden flex flex-col pointer-events-auto bg-zinc-950 text-white rounded-2xl border border-white/10 shadow-[0_25px_80px_rgba(0,0,0,0.75)] outline-none asr-dialog-in",
          frameSizeClass,
        )}
      >
        {/* Top Controls Bar (also serves as mobile swipe-to-dismiss handle) */}
        <div
          data-swipe-handle="true"
          className="shrink-0 touch-none border-b border-white/10 bg-zinc-950/95"
        >
          <div
            className="md:hidden flex justify-center pt-2 pb-0.5"
            aria-hidden="true"
          >
            <div className="w-10 h-1 rounded-full bg-white/20" />
          </div>
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 sm:py-3">
            <div className="min-w-0">
              <div className="font-display text-xs sm:text-sm font-black uppercase tracking-wider truncate text-white">
                {playingVideoTitle || "Video Proof"}
              </div>
              {providerLabel && embedSpec && (
                <div className="text-[10px] font-mono uppercase tracking-widest text-zinc-400">
                  {providerLabel}
                  {embedSpec.startSeconds !== undefined
                    ? embedSpec.endSeconds !== undefined
                      ? ` · ${formatMediaTimestamp(embedSpec.startSeconds)}–${formatMediaTimestamp(embedSpec.endSeconds)}`
                      : ` · STARTS AT ${formatMediaTimestamp(embedSpec.startSeconds)}`
                    : ""}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {showEmbed && hasTimestampCue && embedSpec?.startSeconds !== undefined && (
                <button
                  type="button"
                  onClick={handleReplayFromTimestamp}
                  title={`Replay clip from ${formatMediaTimestamp(embedSpec.startSeconds)}`}
                  className="min-h-[44px] px-3 rounded-xl border border-orange-500/35 bg-orange-500/15 hover:bg-orange-500/25 text-orange-300 hover:text-white text-[11px] font-mono font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500 cursor-pointer"
                >
                  <RotateCcw size={13} />
                  <span>
                    {formatMediaTimestamp(embedSpec.startSeconds)}
                  </span>
                </button>
              )}
              {safeExternalUrl && (
                <a
                  href={safeExternalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-white/15 bg-white/5 hover:bg-white/15 text-zinc-200 hover:text-white text-[11px] font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                >
                  <span className="hidden sm:inline">Open source</span>
                  <ExternalLink size={14} />
                </a>
              )}
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close video"
                className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center bg-white/5 text-zinc-200 hover:bg-white/15 hover:text-white transition-colors border border-white/10 outline-none focus-visible:ring-2 focus-visible:ring-orange-500 cursor-pointer"
              >
                <X size={18} strokeWidth={2.5} />
              </button>
            </div>
          </div>
        </div>

        {/* Media Viewport */}
        {showEmbed && embedSpec ? (
          <>
            <div
              className={cn(
                "relative w-full bg-black flex items-center justify-center overflow-hidden",
                layout === "landscape" ? "aspect-video" : "flex-1 min-h-0",
              )}
            >
              {isLoading && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 p-6 text-center bg-black/80">
                  <Loader2 className="w-7 h-7 animate-spin text-orange-400" />
                  <span className="text-xs font-bold uppercase tracking-widest text-zinc-300">
                    {timedOut ? "Taking longer than expected" : "Loading video"}
                  </span>
                  {timedOut && safeExternalUrl && (
                    <a
                      href={safeExternalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 px-4 py-2 rounded-xl bg-white text-black text-xs font-black uppercase tracking-wider hover:bg-zinc-200 transition-colors inline-flex items-center gap-1.5"
                    >
                      Open source directly <ExternalLink size={13} />
                    </a>
                  )}
                </div>
              )}

              {embedSpec.kind === "video" ? (
                <video
                  key={embedSpec.src}
                  ref={videoRef}
                  src={embedSpec.src}
                  controls
                  autoPlay
                  playsInline
                  preload="metadata"
                  onLoadedData={(e) => {
                    setIsLoading(false);
                    e.currentTarget.playbackRate = playbackRate;
                  }}
                  onCanPlay={() => setIsLoading(false)}
                  onTimeUpdate={(e) => {
                    setPlayheadSec(e.currentTarget.currentTime);
                  }}
                  onError={() => {
                    setIsLoading(false);
                    setHasMediaError(true);
                  }}
                  className={cn(
                    "w-full h-full object-contain bg-black transition-opacity duration-300",
                    isLoading ? "opacity-0" : "opacity-100",
                  )}
                />
              ) : (
                <iframe
                  key={`${embedSpec.src}#r=${replayNonce}`}
                  onLoad={() => {
                    setIsLoading(false);
                    setTimedOut(false);
                  }}
                  onError={() => {
                    setIsLoading(false);
                    setHasMediaError(true);
                  }}
                  className={cn(
                    "w-full h-full border-0 transition-opacity duration-300",
                    isLoading ? "opacity-0" : "opacity-100",
                  )}
                  src={embedSpec.src}
                  title={playingVideoTitle || `${providerLabel || "Video"} player`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              )}
            </div>

            {embedSpec.kind === "video" && (
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-t border-white/10 bg-zinc-950/95">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => stepFrame(-1)}
                    title="Previous frame (,)"
                    aria-label="Step back 1 frame"
                    className="min-h-[36px] px-2.5 rounded-lg border border-white/10 bg-white/5 hover:bg-white/15 text-zinc-200 text-[11px] font-mono font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <ChevronLeft size={14} />
                    <span>1F</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => stepFrame(1)}
                    title="Next frame (.)"
                    aria-label="Step forward 1 frame"
                    className="min-h-[36px] px-2.5 rounded-lg border border-white/10 bg-white/5 hover:bg-white/15 text-zinc-200 text-[11px] font-mono font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <span>1F</span>
                    <ChevronRight size={14} />
                  </button>
                  <span className="ml-1.5 text-[11px] font-mono font-bold tabular-nums text-zinc-400">
                    {playheadSec.toFixed(2)}s
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  {PLAYBACK_RATES.map((rate) => {
                    const active = playbackRate === rate;
                    return (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => handleSelectRate(rate)}
                        className={cn(
                          "min-h-[36px] px-2.5 rounded-lg text-[11px] font-mono font-bold transition-colors cursor-pointer border",
                          active
                            ? "bg-orange-600 text-white border-orange-500"
                            : "bg-white/5 text-zinc-300 border-white/10 hover:bg-white/15",
                        )}
                      >
                        {rate}x
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-8 sm:p-10 bg-zinc-950">
            <div className="w-14 h-14 rounded-2xl bg-zinc-900 border border-white/10 flex items-center justify-center text-zinc-300 mb-5">
              {safeExternalUrl ? (
                <ExternalLink size={24} />
              ) : (
                <AlertTriangle size={24} />
              )}
            </div>
            <h3 className="font-display text-lg font-black uppercase tracking-wide text-white mb-2">
              {safeExternalUrl ? "Open Video Externally" : "Invalid Video Link"}
            </h3>
            <p className="text-sm text-zinc-400 mb-6 max-w-xs leading-relaxed">
              {safeExternalUrl
                ? "This host cannot be embedded inline. Open the original clip in a new tab."
                : "This video URL is malformed or uses an unsupported protocol."}
            </p>
            {safeExternalUrl && (
              <a
                href={safeExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleClose}
                className="px-6 py-3 bg-white text-black font-black uppercase tracking-wider text-xs rounded-xl hover:bg-zinc-200 transition-colors inline-flex items-center gap-2"
              >
                Open in Browser <ExternalLink size={14} />
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
