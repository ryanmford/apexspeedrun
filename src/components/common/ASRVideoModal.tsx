import React, { useEffect, useState, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import {
  X,
  ArrowUpRight,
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
const YT_HANDSHAKE_RETRY_DELAYS_MS = [150, 400, 900, 1800] as const;
const YT_STEP_LOCK_MS = 450;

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
  skool: "Skool",
  icloud: "iCloud",
  gdocs: "Google Docs",
  loom: "Loom",
  streamable: "Streamable",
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
  const [detectedDriveLayout, setDetectedDriveLayout] = useState<
    "portrait" | "landscape" | null
  >(null);
  const [layoutOverride, setLayoutOverride] = useState<
    "auto" | "portrait" | "landscape"
  >("auto");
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
  const ytHandshakeTimersRef = useRef<number[]>([]);
  const hasYtTelemetryRef = useRef<boolean>(false);
  const ytTimeRef = useRef<number>(0);
  const ytDurationRef = useRef<number>(Infinity);
  const ytStepLockUntilRef = useRef<number>(0);
  const loopSegmentRef = useRef(loopSegment);
  loopSegmentRef.current = loopSegment;

  const isOpen = Boolean(playingVideoUrl);
  const safeExternalUrl = isSafeHttpUrl(internalUrl)
    ? internalUrl!.trim()
    : null;
  const embedSpec = resolveVideoEmbed(safeExternalUrl);
  const bypassIframe = shouldBypassVideoIframe(embedSpec);
  const thumbUrl = resolveVideoThumbnailUrl(safeExternalUrl, "lg");
  const driveProbeThumbUrl =
    embedSpec?.provider === "gdrive-file"
      ? resolveVideoThumbnailUrl(safeExternalUrl, "sm")
      : null;
  const isYouTubeEmbed =
    embedSpec?.kind === "iframe" && embedSpec.provider === "youtube";
  const isGoogleDriveFile = embedSpec?.provider === "gdrive-file";
  const supportsFrameControls =
    embedSpec?.kind === "video" || isYouTubeEmbed;

  const clearYouTubeHandshakeTimers = useCallback(() => {
    for (const timerId of ytHandshakeTimersRef.current) {
      window.clearTimeout(timerId);
    }
    ytHandshakeTimersRef.current = [];
  }, []);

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
    if (hasYtTelemetryRef.current) return;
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

  const scheduleYouTubeHandshake = useCallback(() => {
    clearYouTubeHandshakeTimers();
    initiateYouTubeHandshake();
    for (const delay of YT_HANDSHAKE_RETRY_DELAYS_MS) {
      const id = window.setTimeout(() => {
        if (hasYtTelemetryRef.current) {
          clearYouTubeHandshakeTimers();
          return;
        }
        initiateYouTubeHandshake();
      }, delay);
      ytHandshakeTimersRef.current.push(id);
    }
  }, [clearYouTubeHandshakeTimers, initiateYouTubeHandshake]);

  useEffect(() => {
    if (playingVideoUrl) {
      clearYouTubeHandshakeTimers();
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
      setDetectedDriveLayout(null);
      setLayoutOverride("auto");
      setSplitAudit({ kind: "idle" });
      setLoopSegment(null);
      setIsAuditOpen(
        typeof window !== "undefined" ? window.innerWidth >= 640 : true,
      );
      hasYtTelemetryRef.current = false;
      ytTimeRef.current = 0;
      ytDurationRef.current = Infinity;
      ytStepLockUntilRef.current = 0;
    }
  }, [playingVideoUrl, clearYouTubeHandshakeTimers]);

  useEffect(() => {
    return () => {
      clearYouTubeHandshakeTimers();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      if (tsCopyTimerRef.current !== null) {
        window.clearTimeout(tsCopyTimerRef.current);
      }
    };
  }, [clearYouTubeHandshakeTimers]);

  // Probe Google Drive lh3 thumbnail dimensions (zero API key, preserves native aspect ratio)
  // so 9:16 portrait Drive clips switch to portrait layout instead of getting crushed into 16:9.
  useEffect(() => {
    if (!isOpen || !isGoogleDriveFile || bypassIframe || !driveProbeThumbUrl) {
      return;
    }
    let cancelled = false;
    const probe = new Image();
    probe.referrerPolicy = "no-referrer";
    probe.onload = () => {
      if (cancelled) return;
      if (probe.naturalWidth > 0 && probe.naturalHeight > 0) {
        setDetectedDriveLayout(
          probe.naturalHeight > probe.naturalWidth ? "portrait" : "landscape",
        );
      }
    };
    probe.src = driveProbeThumbUrl;
    return () => {
      cancelled = true;
    };
  }, [isOpen, isGoogleDriveFile, bypassIframe, driveProbeThumbUrl]);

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
          hasYtTelemetryRef.current = true;
          clearYouTubeHandshakeTimers();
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
            const incomingTime = payload.info.currentTime;
            const stepLocked = performance.now() < ytStepLockUntilRef.current;
            const activeLoop = loopSegmentRef.current;

            if (
              activeLoop &&
              activeLoop.endSec !== null &&
              activeLoop.endSec > activeLoop.startSec + 0.05 &&
              incomingTime >= activeLoop.endSec &&
              !stepLocked
            ) {
              ytTimeRef.current = activeLoop.startSec;
              ytStepLockUntilRef.current = performance.now() + YT_STEP_LOCK_MS;
              setPlayheadSec(activeLoop.startSec);
              sendYouTubeCommand("seekTo", [activeLoop.startSec, true]);
              sendYouTubeCommand("playVideo");
            } else if (
              !stepLocked ||
              Math.abs(incomingTime - ytTimeRef.current) <= 0.08
            ) {
              ytTimeRef.current = incomingTime;
              setPlayheadSec(incomingTime);
            }
            if (!hasYtTelemetryRef.current) {
              hasYtTelemetryRef.current = true;
              clearYouTubeHandshakeTimers();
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
  }, [isOpen, isYouTubeEmbed, sendYouTubeCommand, clearYouTubeHandshakeTimers]);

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

  const handleRetryMedia = useCallback(() => {
    clearYouTubeHandshakeTimers();
    hasYtTelemetryRef.current = false;
    setHasYtTelemetry(false);
    setHasMediaError(false);
    setTimedOut(false);
    setIsLoading(true);
    setReplayNonce((n) => n + 1);
  }, [clearYouTubeHandshakeTimers]);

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
      ytStepLockUntilRef.current = performance.now() + YT_STEP_LOCK_MS;
      setPlayheadSec(startAt);
      sendYouTubeCommand("seekTo", [startAt, true]);
      sendYouTubeCommand("playVideo");
      return;
    }
    clearYouTubeHandshakeTimers();
    hasYtTelemetryRef.current = false;
    setHasYtTelemetry(false);
    setIsLoading(true);
    setTimedOut(false);
    setReplayNonce((n) => n + 1);
  }, [
    embedSpec,
    isYouTubeEmbed,
    isLoading,
    sendYouTubeCommand,
    clearYouTubeHandshakeTimers,
  ]);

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
        ytStepLockUntilRef.current = performance.now() + YT_STEP_LOCK_MS;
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
          ytStepLockUntilRef.current = performance.now() + YT_STEP_LOCK_MS;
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

  // Restrict swipe-to-dismiss strictly to the top drag handle so touch gestures
  // on <video> scrubbers, iframes, margins, and Audit Bay buttons are never hijacked.
  const swipeHandlers = useSwipeSheet({
    panelRef: containerRef,
    backdropRef,
    enabled: isOpen,
    handleOnly: true,
    maxWidthPx: 768,
    dismissDistancePx: 85,
    dismissVelocityPxPerMs: 0.45,
    onDismiss: handleClose,
  });

  if (!isOpen) return null;

  const showEmbed = Boolean(embedSpec) && !hasMediaError && !bypassIframe;
  const showThumbPreview = Boolean(thumbUrl) && !thumbFailed;
  const autoLayout =
    isGoogleDriveFile && detectedDriveLayout
      ? detectedDriveLayout
      : embedSpec?.layout || "landscape";
  const layout = layoutOverride === "auto" ? autoLayout : layoutOverride;
  const canToggleAspect =
    showEmbed &&
    Boolean(embedSpec) &&
    (layout === "landscape" || layout === "portrait") &&
    embedSpec?.provider !== "gdrive-folder";

  const handleToggleAspect = () => {
    if (layoutOverride === "auto") {
      setLayoutOverride(layout === "portrait" ? "landscape" : "portrait");
    } else {
      setLayoutOverride("auto");
    }
  };

  const providerLabel = embedSpec
    ? PROVIDER_LABELS[embedSpec.provider] || embedSpec.provider
    : null;
  const isGoogleDriveProvider =
    embedSpec?.provider === "gdrive-file" ||
    embedSpec?.provider === "gdrive-folder";
  const isInstagramProvider = embedSpec?.provider === "instagram";
  const carouselSlide = embedSpec?.carouselSlide;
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
        : embedSpec?.provider === "gdocs"
          ? "Open Google Document"
          : embedSpec?.provider === "skool"
            ? "Open Post on Skool"
            : embedSpec?.provider === "icloud"
              ? "Open Video in iCloud"
              : embedSpec?.provider === "tiktok"
                ? "Watch on TikTok"
                : embedSpec?.provider === "loom"
                  ? "Watch on Loom"
                  : embedSpec?.provider === "streamable"
                    ? "Watch on Streamable"
                    : "Open Video Externally";

  const fallbackDescription = !safeExternalUrl
    ? "This video URL is malformed or uses an unsupported protocol."
    : isInstagramProvider
      ? carouselSlide
        ? `Instagram blocks external video embeds. Open the post directly in Instagram and jump to Slide ${carouselSlide}.`
        : "Instagram blocks external video embeds. Open the original clip directly in Instagram."
      : isGoogleDriveProvider && bypassIframe
        ? "Google Drive blocks inline playback inside nested preview frames. Open the raw video directly in Drive."
        : embedSpec?.provider === "gdocs"
          ? "This proof is a Google document or sheet. Open it directly in Google Docs."
          : embedSpec?.provider === "skool"
            ? "Skool community posts require opening directly in Skool."
            : embedSpec?.provider === "icloud"
              ? "iCloud shared videos cannot be embedded inline. Open the original clip directly in iCloud."
              : embedSpec?.provider === "tiktok"
                ? "TikTok short links open directly in TikTok."
                : embedSpec?.provider === "loom" || embedSpec?.provider === "streamable"
                  ? `Open the original clip directly on ${providerLabel}.`
                  : hasMediaError
                    ? "Inline playback failed or was blocked by this host. Retry or open the original clip directly."
                    : "This host cannot be embedded inline. Open the original clip in a new tab.";

  const fallbackCtaLabel = isInstagramProvider
    ? carouselSlide
      ? `Open Slide ${carouselSlide} on Instagram`
      : "Watch on Instagram"
    : isGoogleDriveProvider
      ? "Open in Google Drive"
      : embedSpec?.provider === "gdocs"
        ? "Open in Google Docs"
        : embedSpec?.provider === "skool"
          ? "Open on Skool"
          : embedSpec?.provider === "icloud"
            ? "Open in iCloud"
            : embedSpec?.provider === "tiktok"
              ? "Watch on TikTok"
              : embedSpec?.provider === "loom"
                ? "Watch on Loom"
                : embedSpec?.provider === "streamable"
                  ? "Watch on Streamable"
                  : "Open in Browser";

  const frameSizeClass = !showEmbed
    ? showThumbPreview
      ? "w-full max-w-lg max-h-[92dvh]"
      : "w-full max-w-md min-h-[300px] max-h-[92dvh]"
    : layout === "portrait"
      ? "w-full max-w-[420px] h-[min(86dvh,850px)] max-h-[92dvh]"
      : layout === "card"
        ? "w-full max-w-[520px] h-[min(84dvh,790px)] max-h-[92dvh]"
        : "w-full max-w-4xl max-h-[92dvh]";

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
        className={cn(
          "relative mx-auto overflow-hidden flex flex-col pointer-events-auto bg-zinc-950 text-white rounded-2xl border border-white/10 shadow-[0_25px_80px_rgba(0,0,0,0.75)] outline-none asr-dialog-in",
          frameSizeClass,
        )}
      >
        {/* Top Controls Bar — dedicated mobile swipe-to-dismiss handle */}
        <div
          data-swipe-handle="true"
          {...swipeHandlers}
          className="shrink-0 touch-none border-b border-white/10 bg-zinc-950/95"
        >
          <div
            className="md:hidden flex justify-center pt-2 pb-0.5"
            aria-hidden="true"
          >
            <div className="w-10 h-1 rounded-full bg-white/20" />
          </div>
          <div className="flex items-center justify-between gap-2 sm:gap-3 px-3 sm:px-4 py-2 sm:py-3">
            <div className="min-w-0">
              <div className="font-display text-xs sm:text-sm font-black uppercase tracking-wider truncate text-white">
                {playingVideoTitle || "Video Proof"}
              </div>
              {providerLabel && embedSpec && (
                <div className="text-[10px] font-mono uppercase tracking-widest text-zinc-400 truncate">
                  {providerLabel}
                  {carouselSlide ? ` · SLIDE ${carouselSlide}` : ""}
                  {embedSpec.startSeconds !== undefined
                    ? embedSpec.endSeconds !== undefined
                      ? ` · ${formatMediaTimestamp(embedSpec.startSeconds)}–${formatMediaTimestamp(embedSpec.endSeconds)}`
                      : ` · STARTS AT ${formatMediaTimestamp(embedSpec.startSeconds)}`
                    : ""}
                </div>
              )}
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {canToggleAspect && (
                <button
                  type="button"
                  onClick={handleToggleAspect}
                  title={
                    layout === "portrait"
                      ? "Switch player frame to 16:9 landscape"
                      : "Switch player frame to 9:16 portrait"
                  }
                  aria-label={
                    layout === "portrait"
                      ? "Switch player aspect ratio to 16:9"
                      : "Switch player aspect ratio to 9:16"
                  }
                  className={cn(
                    "min-h-[44px] sm:min-h-[38px] px-2.5 rounded-xl border text-[10px] font-mono font-black uppercase tracking-wider inline-flex items-center justify-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500 cursor-pointer",
                    layoutOverride !== "auto"
                      ? "border-orange-500/45 bg-orange-500/15 text-orange-300 hover:bg-orange-500/25"
                      : "border-white/15 bg-white/5 hover:bg-white/15 text-zinc-300 hover:text-white",
                  )}
                >
                  {layout === "portrait" ? "9:16" : "16:9"}
                </button>
              )}
              {showEmbed && hasTimestampCue && embedSpec?.startSeconds !== undefined && (
                <button
                  type="button"
                  onClick={handleReplayFromTimestamp}
                  title={`Replay clip from ${formatMediaTimestamp(embedSpec.startSeconds)}`}
                  className="min-h-[44px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-xl border border-orange-500/35 bg-orange-500/15 hover:bg-orange-500/25 text-orange-300 hover:text-white text-[11px] font-mono font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500 cursor-pointer"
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
                  className="min-h-[44px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-xl border border-white/15 bg-white/5 hover:bg-white/15 text-zinc-200 hover:text-white text-[11px] font-mono font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500 cursor-pointer"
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
                  aria-label="Open video source in new tab"
                  className="min-h-[44px] sm:min-h-[38px] min-w-[44px] px-2.5 sm:px-3 rounded-xl border border-white/15 bg-white/5 hover:bg-white/15 text-zinc-200 hover:text-white text-[11px] font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                >
                  <span className="hidden sm:inline">Open source</span>
                  <ArrowUpRight size={14} />
                </a>
              )}
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close video"
                className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] rounded-xl flex items-center justify-center bg-white/5 text-zinc-200 hover:bg-white/15 hover:text-white transition-colors border border-white/10 outline-none focus-visible:ring-2 focus-visible:ring-orange-500 cursor-pointer"
              >
                <X size={18} strokeWidth={2.5} />
              </button>
            </div>
          </div>
        </div>

        {/* Media Viewport — flex-auto/flex-1 + min-h-0 guarantees clean shrinking inside max-h-[92dvh] */}
        {showEmbed && embedSpec ? (
          <>
            <div
              className={cn(
                "relative w-full bg-black flex items-center justify-center overflow-hidden",
                layout === "landscape"
                  ? isGoogleDriveFile
                    ? "flex-auto min-h-[min(300px,55dvh)] sm:min-h-[min(360px,62dvh)] aspect-video"
                    : "flex-auto min-h-0 aspect-video"
                  : isGoogleDriveFile
                    ? "flex-1 min-h-[min(380px,56dvh)]"
                    : "flex-1 min-h-0",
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
                      onLoad={(e) => {
                        if (
                          isGoogleDriveFile &&
                          !detectedDriveLayout &&
                          e.currentTarget.naturalWidth > 0 &&
                          e.currentTarget.naturalHeight > 0
                        ) {
                          setDetectedDriveLayout(
                            e.currentTarget.naturalHeight >
                              e.currentTarget.naturalWidth
                              ? "portrait"
                              : "landscape",
                          );
                        }
                      }}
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
                        <ArrowUpRight size={13} />
                      </a>
                    )}
                  </div>
                </div>
              )}

              {embedSpec.kind === "video" ? (
                <video
                  key={`${embedSpec.src}#r=${replayNonce}`}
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
                      scheduleYouTubeHandshake();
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
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              )}
            </div>

            {/* Always-visible Drive escape strip (Drive returns 200 OK even on quota/private error pages) */}
            {isGoogleDriveProvider && safeExternalUrl && (
              <div className="shrink-0 flex items-center justify-between gap-2 px-3 sm:px-4 py-1.5 border-t border-white/10 bg-zinc-900/75 text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                <span className="truncate">Drive stuck or private?</span>
                <a
                  href={safeExternalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 inline-flex items-center gap-1 font-bold text-orange-300 hover:text-white transition-colors py-1"
                >
                  <span>Open in Drive</span>
                  <ArrowUpRight size={12} />
                </a>
              </div>
            )}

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
                    <div className="flex flex-wrap items-center gap-1.5">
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
          <div className="flex-1 min-h-0 overflow-y-auto flex flex-col bg-zinc-950">
            {showThumbPreview && thumbUrl && safeExternalUrl && (
              <a
                href={safeExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleClose}
                aria-label={`${fallbackCtaLabel}: ${playingVideoTitle || "Video Proof"}`}
                className="relative w-full aspect-video bg-black overflow-hidden border-b border-white/10 group block shrink-0 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500"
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
                    <Play size={22} strokeWidth={2.5} className="fill-current ml-0.5" />
                  </span>
                </div>
                {carouselSlide && (
                  <span className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-black/80 border border-white/15 text-[10px] font-mono font-black uppercase tracking-wider text-orange-300">
                    Slide {carouselSlide}
                  </span>
                )}
              </a>
            )}

            <div className="flex-1 flex flex-col items-center justify-center text-center p-6 sm:p-8">
              {!showThumbPreview && (
                <div className="w-12 h-12 rounded-2xl bg-zinc-900 border border-white/10 flex items-center justify-center text-zinc-300 mb-4">
                  {safeExternalUrl ? (
                    <ArrowUpRight size={22} />
                  ) : (
                    <AlertTriangle size={22} />
                  )}
                </div>
              )}
              {!showThumbPreview && carouselSlide && (
                <span className="mb-2 px-2.5 py-0.5 rounded-md bg-orange-500/15 border border-orange-500/35 text-[10px] font-mono font-black uppercase tracking-wider text-orange-300">
                  Slide {carouselSlide}
                </span>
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
                    <ArrowUpRight size={14} />
                  </a>
                  {hasMediaError && embedSpec && !bypassIframe && (
                    <button
                      type="button"
                      onClick={handleRetryMedia}
                      className="min-h-[44px] px-4 py-2.5 rounded-xl border border-white/15 bg-white/5 hover:bg-white/12 text-zinc-200 hover:text-white font-mono font-bold uppercase tracking-wider text-xs transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                    >
                      <RotateCcw size={14} className="shrink-0" />
                      <span>Retry</span>
                    </button>
                  )}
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
