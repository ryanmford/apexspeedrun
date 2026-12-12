import React, { useEffect, useState, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import {
  X,
  ExternalLink,
  Loader2,
  AlertTriangle,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Timer,
  Play,
  Copy,
  Check,
  Repeat,
} from "lucide-react";
import { useAppStore } from "../../store/useAppStore";
import {
  buildTimestampedVideoUrl,
  cn,
  copyTextWithFallback,
  formatMediaTimestamp,
  isSafeHttpUrl,
  resolveVideoEmbed,
  resolveVideoThumbnailUrl,
  shouldBypassVideoIframe,
} from "../../lib/asr-utils";
import { useModalBehavior } from "../../hooks/useModalBehavior";
import { useSwipeSheet } from "../../hooks/useSwipeSheet";

const IFRAME_LOAD_TIMEOUT_MS = 6000;
const FRAME_STEP_SECONDS = 1 / 30;
const PLAYBACK_RATES = [0.25, 0.5, 1, 1.5] as const;

const YOUTUBE_POSTMESSAGE_ORIGINS = new Set([
  "https://www.youtube-nocookie.com",
  "https://www.youtube.com",
]);

type SplitAuditState =
  | { kind: "idle" }
  | { kind: "timeline"; startSec: number; stopSec: number | null }
  | { kind: "wall"; startMs: number; stopMs: number | null };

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
  const [thumbFailed, setThumbFailed] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedTimestampLink, setCopiedTimestampLink] = useState(false);
  const [replayNonce, setReplayNonce] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [playheadSec, setPlayheadSec] = useState<number>(0);
  const [hasYtTelemetry, setHasYtTelemetry] = useState(false);
  const [splitAudit, setSplitAudit] = useState<SplitAuditState>({ kind: "idle" });
  const [loopSegment, setLoopSegment] = useState<{
    startSec: number;
    endSec: number | null;
  } | null>(null);
  const [wallNowMs, setWallNowMs] = useState<number>(0);
  const [isAuditOpen, setIsAuditOpen] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 640 : true,
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const copyTimerRef = useRef<number | null>(null);
  const tsCopyTimerRef = useRef<number | null>(null);
  const ytTimeRef = useRef<number>(0);
  const ytDurationRef = useRef<number>(Infinity);
  const loopSegmentRef = useRef(loopSegment);
  loopSegmentRef.current = loopSegment;

  const isOpen = Boolean(playingVideoUrl);
  const safeExternalUrl = isSafeHttpUrl(internalUrl)
    ? internalUrl!.trim()
    : null;
  const embedSpec = resolveVideoEmbed(safeExternalUrl);
  const bypassIframe = shouldBypassVideoIframe(embedSpec);
  const thumbUrl = resolveVideoThumbnailUrl(safeExternalUrl, "lg");
  const isYouTubeEmbed =
    embedSpec?.kind === "iframe" && embedSpec.provider === "youtube";
  const supportsFrameControls =
    embedSpec?.kind === "video" || isYouTubeEmbed;

  const sendYouTubeCommand = useCallback((func: string, args: unknown[] = []) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    try {
      win.postMessage(
        JSON.stringify({
          event: "command",
          func,
          args,
          id: 1,
          channel: "widget",
        }),
        "*",
      );
    } catch {
      // Ignore cross-origin postMessage errors
    }
  }, []);

  const initiateYouTubeHandshake = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    try {
      win.postMessage(
        JSON.stringify({ event: "listening", id: 1, channel: "widget" }),
        "*",
      );
      sendYouTubeCommand("addEventListener", ["onStateChange"]);
      sendYouTubeCommand("addEventListener", ["onPlaybackRateChange"]);
    } catch {
      // Ignore cross-origin postMessage errors
    }
  }, [sendYouTubeCommand]);

  useEffect(() => {
    if (playingVideoUrl) {
      setInternalUrl(playingVideoUrl);
      setIsLoading(true);
      setTimedOut(false);
      setHasMediaError(false);
      setThumbFailed(false);
      setCopiedLink(false);
      setCopiedTimestampLink(false);
      setReplayNonce(0);
      setPlaybackRate(1);
      setPlayheadSec(0);
      setHasYtTelemetry(false);
      setSplitAudit({ kind: "idle" });
      setLoopSegment(null);
      setIsAuditOpen(
        typeof window !== "undefined" ? window.innerWidth >= 640 : true,
      );
      ytTimeRef.current = 0;
      ytDurationRef.current = Infinity;
    }
  }, [playingVideoUrl]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      if (tsCopyTimerRef.current !== null) {
        window.clearTimeout(tsCopyTimerRef.current);
      }
    };
  }, []);

  // Listen for YouTube IFrame API infoDelivery telemetry
  useEffect(() => {
    if (!isOpen || !isYouTubeEmbed) return;
    const onMessage = (e: MessageEvent) => {
      if (!YOUTUBE_POSTMESSAGE_ORIGINS.has(e.origin)) return;
      if (
        iframeRef.current?.contentWindow &&
        e.source &&
        e.source !== iframeRef.current.contentWindow
      ) {
        return;
      }
      if (typeof e.data !== "string") return;
      try {
        const payload = JSON.parse(e.data) as {
          event?: string;
          info?: {
            currentTime?: number;
            duration?: number;
            playbackRate?: number;
          };
        };
        if (payload.event === "onReady") {
          setHasYtTelemetry(true);
        }
        if (payload.info && typeof payload.info === "object") {
          if (
            typeof payload.info.duration === "number" &&
            Number.isFinite(payload.info.duration) &&
            payload.info.duration > 0
          ) {
            ytDurationRef.current = payload.info.duration;
          }
          if (
            typeof payload.info.currentTime === "number" &&
            Number.isFinite(payload.info.currentTime)
          ) {
            const activeLoop = loopSegmentRef.current;
            if (
              activeLoop &&
              activeLoop.endSec !== null &&
              activeLoop.endSec > activeLoop.startSec + 0.05 &&
              payload.info.currentTime >= activeLoop.endSec
            ) {
              ytTimeRef.current = activeLoop.startSec;
              setPlayheadSec(activeLoop.startSec);
              sendYouTubeCommand("seekTo", [activeLoop.startSec, true]);
              sendYouTubeCommand("playVideo");
            } else {
              ytTimeRef.current = payload.info.currentTime;
              setPlayheadSec(payload.info.currentTime);
            }
            setHasYtTelemetry(true);
          }
          if (
            typeof payload.info.playbackRate === "number" &&
            Number.isFinite(payload.info.playbackRate)
          ) {
            setPlaybackRate(payload.info.playbackRate);
          }
        }
      } catch {
        // Ignore non-JSON postMessage frames
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [isOpen, isYouTubeEmbed, sendYouTubeCommand]);

  // Tick wall-clock split audit timer while active on non-telemetry embeds
  useEffect(() => {
    if (splitAudit.kind !== "wall" || splitAudit.stopMs !== null) return;
    let rafId = 0;
    const tick = () => {
      setWallNowMs(performance.now());
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [splitAudit]);

  useEffect(() => {
    if (
      !isOpen ||
      !embedSpec ||
      bypassIframe ||
      hasMediaError ||
      embedSpec.kind !== "iframe" ||
      !isLoading
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      setTimedOut(true);
    }, IFRAME_LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [isOpen, embedSpec, bypassIframe, hasMediaError, isLoading, replayNonce]);

  const handleClose = useCallback(() => {
    closeVideo();
  }, [closeVideo]);

  const handleReplayFromTimestamp = useCallback(() => {
    if (!embedSpec) return;
    const startAt = embedSpec.startSeconds ?? 0;
    if (embedSpec.kind === "video") {
      const v = videoRef.current;
      if (!v) return;
      v.currentTime = startAt;
      setPlayheadSec(startAt);
      void v.play().catch(() => {});
      return;
    }
    if (isYouTubeEmbed && !isLoading) {
      ytTimeRef.current = startAt;
      setPlayheadSec(startAt);
      sendYouTubeCommand("seekTo", [startAt, true]);
      sendYouTubeCommand("playVideo");
      return;
    }
    setIsLoading(true);
    setTimedOut(false);
    setReplayNonce((n) => n + 1);
  }, [embedSpec, isYouTubeEmbed, isLoading, sendYouTubeCommand]);

  const getCurrentMediaTime = useCallback((): number => {
    if (embedSpec?.kind === "video" && videoRef.current) {
      return videoRef.current.currentTime;
    }
    if (isYouTubeEmbed) {
      return ytTimeRef.current;
    }
    return playheadSec;
  }, [embedSpec?.kind, isYouTubeEmbed, playheadSec]);

  const stepFrame = useCallback(
    (direction: -1 | 1) => {
      if (embedSpec?.kind === "video") {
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
        return;
      }
      if (isYouTubeEmbed) {
        sendYouTubeCommand("pauseVideo");
        const next = Math.max(
          0,
          Math.min(
            ytDurationRef.current,
            ytTimeRef.current + direction * FRAME_STEP_SECONDS,
          ),
        );
        ytTimeRef.current = next;
        setPlayheadSec(next);
        sendYouTubeCommand("seekTo", [next, true]);
      }
    },
    [embedSpec?.kind, isYouTubeEmbed, sendYouTubeCommand],
  );

  const handleSelectRate = useCallback(
    (rate: number) => {
      setPlaybackRate(rate);
      if (videoRef.current) {
        videoRef.current.playbackRate = rate;
      } else if (isYouTubeEmbed) {
        sendYouTubeCommand("setPlaybackRate", [rate]);
      }
    },
    [isYouTubeEmbed, sendYouTubeCommand],
  );

  const useTimelineSplit =
    embedSpec?.kind === "video" || (isYouTubeEmbed && hasYtTelemetry);

  const handleMarkStart = useCallback(() => {
    if (useTimelineSplit) {
      setSplitAudit({
        kind: "timeline",
        startSec: getCurrentMediaTime(),
        stopSec: null,
      });
    } else {
      const now = performance.now();
      setWallNowMs(now);
      setSplitAudit({
        kind: "wall",
        startMs: now,
        stopMs: null,
      });
    }
  }, [useTimelineSplit, getCurrentMediaTime]);

  const handleMarkStop = useCallback(() => {
    setSplitAudit((prev) => {
      if (prev.kind === "timeline") {
        const stop = getCurrentMediaTime();
        return {
          ...prev,
          stopSec: Math.max(prev.startSec, stop),
        };
      }
      if (prev.kind === "wall") {
        const now = performance.now();
        return {
          ...prev,
          stopMs: Math.max(prev.startMs, now),
        };
      }
      return prev;
    });
  }, [getCurrentMediaTime]);

  const handleResetSplit = useCallback(() => {
    setSplitAudit({ kind: "idle" });
  }, []);

  const handleCycleLoop = useCallback(() => {
    if (!useTimelineSplit) return;
    const nowSec = getCurrentMediaTime();
    setLoopSegment((prev) => {
      if (!prev) {
        return { startSec: nowSec, endSec: null };
      }
      if (prev.endSec === null) {
        const start = Math.min(prev.startSec, nowSec);
        const end = Math.max(start + 0.1, Math.max(prev.startSec, nowSec));
        if (embedSpec?.kind === "video" && videoRef.current) {
          videoRef.current.currentTime = start;
          setPlayheadSec(start);
          void videoRef.current.play().catch(() => {});
        } else if (isYouTubeEmbed) {
          ytTimeRef.current = start;
          setPlayheadSec(start);
          sendYouTubeCommand("seekTo", [start, true]);
          sendYouTubeCommand("playVideo");
        }
        return { startSec: start, endSec: end };
      }
      return null;
    });
  }, [
    useTimelineSplit,
    getCurrentMediaTime,
    embedSpec?.kind,
    isYouTubeEmbed,
    sendYouTubeCommand,
  ]);

  useEffect(() => {
    if (!isOpen) return;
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
      if (supportsFrameControls && e.key === ",") {
        e.preventDefault();
        stepFrame(-1);
      } else if (supportsFrameControls && e.key === ".") {
        e.preventDefault();
        stepFrame(1);
      } else if (useTimelineSplit && (e.key === "l" || e.key === "L")) {
        e.preventDefault();
        handleCycleLoop();
      } else if (e.key === "[" || e.key === "s" || e.key === "S") {
        e.preventDefault();
        handleMarkStart();
      } else if (
        (e.key === "]" || e.key === "e" || e.key === "E") &&
        splitAudit.kind !== "idle"
      ) {
        e.preventDefault();
        handleMarkStop();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    isOpen,
    supportsFrameControls,
    useTimelineSplit,
    stepFrame,
    handleCycleLoop,
    handleMarkStart,
    handleMarkStop,
    splitAudit.kind,
  ]);

  useModalBehavior(isOpen, handleClose, containerRef, {
    enableBackClose: true,
    historySlotKind: "video",
  });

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

  const showEmbed = Boolean(embedSpec) && !hasMediaError && !bypassIframe;
  const showThumbPreview = Boolean(thumbUrl) && !thumbFailed;
  const layout = embedSpec?.layout || "landscape";
  const providerLabel = embedSpec
    ? PROVIDER_LABELS[embedSpec.provider] || embedSpec.provider
    : null;
  const isGoogleDriveProvider =
    embedSpec?.provider === "gdrive-file" ||
    embedSpec?.provider === "gdrive-folder";
  const isInstagramProvider = embedSpec?.provider === "instagram";
  const hasTimestampCue =
    Boolean(embedSpec) && embedSpec?.startSeconds !== undefined;

  const timestampedShareUrl = useTimelineSplit
    ? buildTimestampedVideoUrl(safeExternalUrl, playheadSec)
    : null;

  const handleCopyTimestampedLink = async () => {
    const targetUrl =
      buildTimestampedVideoUrl(safeExternalUrl, getCurrentMediaTime()) ||
      timestampedShareUrl;
    if (!targetUrl) return;
    const ok = await copyTextWithFallback(targetUrl);
    if (ok) {
      setCopiedTimestampLink(true);
      if (tsCopyTimerRef.current !== null) {
        window.clearTimeout(tsCopyTimerRef.current);
      }
      tsCopyTimerRef.current = window.setTimeout(() => {
        setCopiedTimestampLink(false);
        tsCopyTimerRef.current = null;
      }, 2000);
    }
  };

  const handleCopyVideoLink = async () => {
    if (!safeExternalUrl) return;
    const ok = await copyTextWithFallback(safeExternalUrl);
    if (ok) {
      setCopiedLink(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedLink(false);
        copyTimerRef.current = null;
      }, 2000);
    }
  };

  let splitElapsedSec = 0;
  let isSplitRunning = false;
  let isSplitLocked = false;
  if (splitAudit.kind === "timeline") {
    const endSec = splitAudit.stopSec ?? playheadSec;
    splitElapsedSec = Math.max(0, endSec - splitAudit.startSec);
    isSplitRunning = splitAudit.stopSec === null;
    isSplitLocked = splitAudit.stopSec !== null;
  } else if (splitAudit.kind === "wall") {
    const endMs = splitAudit.stopMs ?? wallNowMs;
    splitElapsedSec = Math.max(0, (endMs - splitAudit.startMs) / 1000);
    isSplitRunning = splitAudit.stopMs === null;
    isSplitLocked = splitAudit.stopMs !== null;
  }

  const fallbackHeading = !safeExternalUrl
    ? "Invalid Video Link"
    : isInstagramProvider
      ? "Watch on Instagram"
      : isGoogleDriveProvider
        ? "Open in Google Drive"
        : "Open Video Externally";

  const fallbackDescription = !safeExternalUrl
    ? "This video URL is malformed or uses an unsupported protocol."
    : isInstagramProvider
      ? "Instagram blocks external video embeds. Open the original clip directly in Instagram."
      : isGoogleDriveProvider && bypassIframe
        ? "Google Drive blocks inline playback inside nested preview frames. Open the raw video directly in Drive."
        : hasMediaError
          ? "Inline playback was blocked by this host or browser privacy settings. Open the original clip directly."
          : "This host cannot be embedded inline. Open the original clip in a new tab.";

  const fallbackCtaLabel = isInstagramProvider
    ? "Watch on Instagram"
    : isGoogleDriveProvider
      ? "Open in Google Drive"
      : "Open in Browser";

  const frameSizeClass = !showEmbed
    ? showThumbPreview
      ? "w-full max-w-lg"
      : "w-full max-w-md min-h-[300px]"
    : layout === "portrait"
      ? "w-full max-w-[420px] h-[85dvh] max-h-[850px]"
      : layout === "card"
        ? "w-full max-w-[520px] h-[83dvh] max-h-[790px]"
        : "w-full max-w-4xl";

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[260] flex items-center justify-center pointer-events-auto p-3 sm:p-6 lg:p-10"
      role="dialog"
      aria-modal="true"
      aria-label={playingVideoTitle || "Video Proof Player"}
    >
      <div
        ref={backdropRef}
        className="absolute inset-0 touch-none bg-black/88 sm:backdrop-blur-sm asr-backdrop-in"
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
              {showEmbed && timestampedShareUrl && (
                <button
                  type="button"
                  onClick={() => {
                    void handleCopyTimestampedLink();
                  }}
                  title={`Copy video link at ${formatMediaTimestamp(playheadSec)}`}
                  aria-label={`Copy video link at ${formatMediaTimestamp(playheadSec)}`}
                  className="min-h-[44px] px-2.5 sm:px-3 rounded-xl border border-white/15 bg-white/5 hover:bg-white/15 text-zinc-200 hover:text-white text-[11px] font-mono font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500 cursor-pointer"
                >
                  {copiedTimestampLink ? (
                    <Check size={13} className="text-emerald-400 shrink-0" />
                  ) : (
                    <Copy size={13} className="shrink-0" />
                  )}
                  <span>
                    {copiedTimestampLink
                      ? "Copied"
                      : `@ ${formatMediaTimestamp(playheadSec)}`}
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
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 p-6 text-center bg-black/80 overflow-hidden">
                  {showThumbPreview && thumbUrl && (
                    <img
                      src={thumbUrl}
                      alt=""
                      aria-hidden="true"
                      referrerPolicy="no-referrer"
                      onError={() => setThumbFailed(true)}
                      className="absolute inset-0 w-full h-full object-cover opacity-30"
                    />
                  )}
                  <div className="relative z-10 flex flex-col items-center gap-3">
                    <Loader2 className="w-7 h-7 animate-spin text-orange-400" />
                    <span className="text-xs font-bold uppercase tracking-widest text-zinc-300">
                      {timedOut ? "Taking longer than expected" : "Loading video"}
                    </span>
                    {(timedOut || isGoogleDriveProvider) && safeExternalUrl && (
                      <a
                        href={safeExternalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 min-h-[40px] px-4 py-2 rounded-xl bg-white text-black text-xs font-black uppercase tracking-wider hover:bg-zinc-200 transition-colors inline-flex items-center gap-1.5"
                      >
                        <span>
                          {isGoogleDriveProvider ? "Open in Drive" : "Open source directly"}
                        </span>
                        <ExternalLink size={13} />
                      </a>
                    )}
                  </div>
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
                    const current = e.currentTarget.currentTime;
                    const activeLoop = loopSegmentRef.current;
                    if (
                      activeLoop &&
                      activeLoop.endSec !== null &&
                      activeLoop.endSec > activeLoop.startSec + 0.05 &&
                      current >= activeLoop.endSec
                    ) {
                      e.currentTarget.currentTime = activeLoop.startSec;
                      setPlayheadSec(activeLoop.startSec);
                      if (e.currentTarget.paused) {
                        void e.currentTarget.play().catch(() => {});
                      }
                      return;
                    }
                    setPlayheadSec(current);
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
                  ref={iframeRef}
                  key={`${embedSpec.src}#r=${replayNonce}`}
                  onLoad={() => {
                    setIsLoading(false);
                    setTimedOut(false);
                    if (isYouTubeEmbed) {
                      initiateYouTubeHandshake();
                      window.setTimeout(initiateYouTubeHandshake, 350);
                    }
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

            {/* Audit Bay Footer: Collapsible on mobile for clean viewing, honest Timeline vs Manual Stopwatch labels */}
            <div className="shrink-0 flex flex-col border-t border-white/10 bg-zinc-950/95">
              {!isAuditOpen ? (
                <div className="flex items-center justify-between gap-2 px-3 sm:px-4 py-1.5">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 truncate">
                    {useTimelineSplit
                      ? "Frame-step & timeline split available"
                      : "Manual live stopwatch available"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsAuditOpen(true)}
                    aria-expanded={isAuditOpen}
                    className="min-h-[44px] sm:min-h-[38px] px-3 rounded-xl border border-white/12 bg-white/[0.06] hover:bg-white/12 text-zinc-200 hover:text-white text-[10px] font-mono font-black uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 shrink-0"
                  >
                    <Timer size={12} className="text-orange-400 shrink-0" />
                    <span>Audit Tools</span>
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2">
                  {supportsFrameControls ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => stepFrame(-1)}
                        title="Previous frame (,)"
                        aria-label="Step back 1 frame"
                        className="min-h-[44px] sm:min-h-[38px] px-2.5 rounded-lg border border-white/10 bg-white/5 hover:bg-white/15 text-zinc-200 text-[11px] font-mono font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <ChevronLeft size={14} />
                        <span>1F</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => stepFrame(1)}
                        title="Next frame (.)"
                        aria-label="Step forward 1 frame"
                        className="min-h-[44px] sm:min-h-[38px] px-2.5 rounded-lg border border-white/10 bg-white/5 hover:bg-white/15 text-zinc-200 text-[11px] font-mono font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <span>1F</span>
                        <ChevronRight size={14} />
                      </button>
                      <div className="flex items-center gap-1 ml-1">
                        {PLAYBACK_RATES.map((rate) => {
                          const active = playbackRate === rate;
                          return (
                            <button
                              key={rate}
                              type="button"
                              onClick={() => handleSelectRate(rate)}
                              className={cn(
                                "min-h-[44px] sm:min-h-[38px] px-2 rounded-lg text-[11px] font-mono font-bold transition-colors cursor-pointer border",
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
                      {(embedSpec.kind === "video" || hasYtTelemetry) && (
                        <>
                          <button
                            type="button"
                            onClick={handleCycleLoop}
                            title={
                              !loopSegment
                                ? "Mark A/B contact loop start (L)"
                                : loopSegment.endSec === null
                                  ? "Mark A/B contact loop end (L)"
                                  : `Clear A/B loop (${loopSegment.startSec.toFixed(2)}–${loopSegment.endSec.toFixed(2)}) (L)`
                            }
                            className={cn(
                              "min-h-[44px] sm:min-h-[38px] px-2.5 rounded-lg text-[10px] font-mono font-black uppercase tracking-wider inline-flex items-center gap-1 transition-colors cursor-pointer border",
                              loopSegment?.endSec !== null && loopSegment
                                ? "bg-orange-500/20 text-orange-300 border-orange-500/45"
                                : loopSegment
                                  ? "bg-amber-500/20 text-amber-300 border-amber-500/45"
                                  : "bg-white/5 text-zinc-300 border-white/10 hover:bg-white/15",
                            )}
                          >
                            <Repeat size={12} className="shrink-0" />
                            <span>
                              {!loopSegment
                                ? "LOOP A"
                                : loopSegment.endSec === null
                                  ? "SET B"
                                  : "A–B ×"}
                            </span>
                          </button>
                          <span className="ml-1 text-[11px] font-mono font-bold tabular-nums text-zinc-400">
                            {playheadSec.toFixed(2)}
                          </span>
                        </>
                      )}
                    </div>
                  ) : (
                    <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                      Manual real-time stopwatch ({providerLabel || "Embed"} hides frame clock)
                    </span>
                  )}

                  <div className="flex items-center gap-1.5 ml-auto">
                    <div
                      className={cn(
                        "min-h-[44px] sm:min-h-[38px] px-2.5 rounded-lg border inline-flex items-center gap-1.5 text-[11px] font-mono font-black tabular-nums",
                        isSplitLocked
                          ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                          : isSplitRunning
                            ? "bg-orange-500/15 border-orange-500/40 text-orange-300"
                            : "bg-white/[0.03] border-white/10 text-zinc-400",
                      )}
                      title={
                        useTimelineSplit
                          ? "Frame-accurate video timeline split"
                          : "Manual real-time stopwatch — tap Start and Stop in real time while video plays"
                      }
                    >
                      <Timer size={12} className="shrink-0" />
                      <span>{splitElapsedSec.toFixed(2)}</span>
                    </div>

                    {!isSplitRunning ? (
                      <button
                        type="button"
                        onClick={handleMarkStart}
                        title={
                          useTimelineSplit
                            ? "Mark start frame on video timeline (S or [)"
                            : "Start real-time manual stopwatch (S or [)"
                        }
                        className="min-h-[44px] sm:min-h-[38px] px-2.5 rounded-lg border border-white/15 bg-white/8 hover:bg-white/15 text-white text-[10px] font-mono font-black uppercase tracking-wider transition-colors cursor-pointer"
                      >
                        {isSplitLocked
                          ? "RE-START"
                          : useTimelineSplit
                            ? "MARK START"
                            : "START TIMER"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleMarkStop}
                        title={
                          useTimelineSplit
                            ? "Mark stop frame on video timeline (E or ])"
                            : "Stop real-time manual stopwatch (E or ])"
                        }
                        className="min-h-[44px] sm:min-h-[38px] px-2.5 rounded-lg border border-orange-500 bg-orange-600 hover:bg-orange-500 text-white text-[10px] font-mono font-black uppercase tracking-wider transition-colors cursor-pointer"
                      >
                        {useTimelineSplit ? "MARK STOP" : "STOP TIMER"}
                      </button>
                    )}

                    {splitAudit.kind !== "idle" && (
                      <button
                        type="button"
                        onClick={handleResetSplit}
                        title="Reset split timer"
                        aria-label="Reset split timer"
                        className="min-h-[44px] sm:min-h-[38px] px-2 rounded-lg border border-white/10 bg-white/5 hover:bg-white/15 text-zinc-400 hover:text-white text-[10px] font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer"
                      >
                        RESET
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setIsAuditOpen(false)}
                      aria-label="Hide audit tools"
                      title="Hide audit tools"
                      className="sm:hidden min-h-[44px] sm:min-h-[38px] px-2 rounded-lg border border-white/10 bg-white/5 hover:bg-white/15 text-zinc-400 hover:text-white text-[10px] font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer"
                    >
                      HIDE
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col bg-zinc-950">
            {showThumbPreview && thumbUrl && safeExternalUrl && (
              <a
                href={safeExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleClose}
                aria-label={`${fallbackCtaLabel}: ${playingVideoTitle || "Video Proof"}`}
                className="relative w-full aspect-video bg-black overflow-hidden border-b border-white/10 group block outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500"
              >
                <img
                  src={thumbUrl}
                  alt={playingVideoTitle || `${providerLabel || "Video"} thumbnail`}
                  referrerPolicy="no-referrer"
                  onError={() => setThumbFailed(true)}
                  className="w-full h-full object-cover opacity-85 transition-transform duration-300 group-hover:scale-[1.02]"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/20 flex items-center justify-center"
                >
                  <span className="w-14 h-14 rounded-full bg-orange-600 group-hover:bg-orange-500 text-white flex items-center justify-center shadow-xl ring-1 ring-white/25 transition-transform duration-150 group-hover:scale-105">
                    <Play size={22} strokeWidth={2.6} className="fill-current ml-0.5" />
                  </span>
                </div>
              </a>
            )}

            <div className="flex-1 flex flex-col items-center justify-center text-center p-6 sm:p-8">
              {!showThumbPreview && (
                <div className="w-12 h-12 rounded-2xl bg-zinc-900 border border-white/10 flex items-center justify-center text-zinc-300 mb-4">
                  {safeExternalUrl ? (
                    <ExternalLink size={22} />
                  ) : (
                    <AlertTriangle size={22} />
                  )}
                </div>
              )}
              <h3 className="font-display text-base sm:text-lg font-black uppercase tracking-wide text-white mb-1.5">
                {fallbackHeading}
              </h3>
              <p className="text-xs sm:text-sm text-zinc-400 mb-5 max-w-sm leading-relaxed">
                {fallbackDescription}
              </p>
              {safeExternalUrl && (
                <div className="flex flex-wrap items-center justify-center gap-2.5 w-full">
                  <a
                    href={safeExternalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={handleClose}
                    className="min-h-[44px] px-5 py-2.5 bg-orange-600 hover:bg-orange-500 text-white font-black uppercase tracking-wider text-xs rounded-xl transition-colors inline-flex items-center justify-center gap-2 outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
                  >
                    <span>{fallbackCtaLabel}</span>
                    <ExternalLink size={14} />
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      void handleCopyVideoLink();
                    }}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl border border-white/15 bg-white/5 hover:bg-white/12 text-zinc-200 hover:text-white font-mono font-bold uppercase tracking-wider text-xs transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                  >
                    {copiedLink ? (
                      <Check size={14} className="text-emerald-400 shrink-0" />
                    ) : (
                      <Copy size={14} className="shrink-0" />
                    )}
                    <span>{copiedLink ? "Copied" : "Copy Link"}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
};
