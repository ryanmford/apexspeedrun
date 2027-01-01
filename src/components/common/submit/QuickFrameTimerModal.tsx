import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Film,
  Pause,
  Play,
  Timer,
  Upload,
  X,
} from "lucide-react";
import { useModalBehavior } from "../../../hooks/useModalBehavior";
import { cn } from "../../../lib/asr-utils";
import {
  primeVideoFirstFrame,
  subscribeVideoFrames,
  useCoalescedVideoSeek,
  usePressHoldRepeat,
  validateLocalVideoFile,
} from "../../../lib/video-lab-shared";
import {
  extractVideoFileMetadata,
  snapDetectedVideoFps,
} from "../../../lib/video-metadata";
import { VideoPinchZoomStage } from "../VideoPinchZoomStage";

export interface QuickFrameTimerMarks {
  startSec: number;
  stopSec: number;
}

export interface QuickFrameTimerModalProps {
  isOpen: boolean;
  file: File | null;
  detectedFps?: number | null;
  initialMarks?: QuickFrameTimerMarks | null;
  onFileSelected?: (file: File) => void;
  onApplyTime: (formattedSeconds: string, marks: QuickFrameTimerMarks) => void;
  onOpenFullLab?: () => void;
  onClose: () => void;
}

const FALLBACK_FPS = 30;
const STAGE_DRAG_DEADZONE_PX = 6;

function formatPreciseSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0.00";
  return sec.toFixed(2);
}

export function QuickFrameTimerModal({
  isOpen,
  file,
  detectedFps = null,
  initialMarks = null,
  onFileSelected,
  onApplyTime,
  onOpenFullLab,
  onClose,
}: QuickFrameTimerModalProps) {
  const modalPanelRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const timeReadoutRef = useRef<HTMLDivElement | null>(null);
  const rangeInputRef = useRef<HTMLInputElement | null>(null);
  const liveTimeSecRef = useRef<number>(0);
  const isRangeScrubbingRef = useRef<boolean>(false);
  const coalescedSeek = useCoalescedVideoSeek();
  const initialMarksRef = useRef(initialMarks);
  initialMarksRef.current = initialMarks;

  useModalBehavior(isOpen, onClose, modalPanelRef, {
    enableBackClose: true,
    historySlotKind: "lightbox",
    topChrome: "dark",
  });

  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const effectiveFile = file || pickedFile;

  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [startSec, setStartSec] = useState<number | null>(null);
  const [stopSec, setStopSec] = useState<number | null>(null);
  const [probedFps, setProbedFps] = useState<number | null>(null);
  const [isStageScrubbing, setIsStageScrubbing] = useState(false);
  const [isVideoZoomed, setIsVideoZoomed] = useState(false);

  const stageDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    baseSec: number;
    lastTargetSec: number;
    didScrub: boolean;
  } | null>(null);

  const syncLiveTimeDom = useCallback(
    (timeSec: number, durOverride?: number) => {
      liveTimeSecRef.current = timeSec;
      const dur = durOverride ?? duration;
      if (timeReadoutRef.current) {
        timeReadoutRef.current.textContent =
          `${formatPreciseSeconds(timeSec)}s` +
          (dur > 0 ? ` / ${formatPreciseSeconds(dur)}s` : "");
      }
      if (rangeInputRef.current) {
        rangeInputRef.current.value = String(
          Math.min(timeSec, dur > 0 ? dur : 1),
        );
      }
    },
    [duration],
  );

  const effectiveFps = useMemo(() => {
    const candidate = pickedFile ? probedFps : probedFps ?? detectedFps;
    return candidate && Number.isFinite(candidate) && candidate >= 12 && candidate <= 240
      ? candidate
      : FALLBACK_FPS;
  }, [detectedFps, pickedFile, probedFps]);

  const frameStepSec = 1 / effectiveFps;

  const releaseVideoDecoder = useCallback(() => {
    const vid = videoRef.current;
    coalescedSeek.clear(vid);
    if (vid) {
      try {
        vid.pause();
        vid.removeAttribute("src");
        vid.load();
      } catch {
        // Ignore teardown errors
      }
    }
  }, [coalescedSeek]);

  // Sync local pickedFile reset & decoder release when modal closes or unmounts
  useEffect(() => {
    if (!isOpen) {
      releaseVideoDecoder();
      setPickedFile(null);
      setFileError(null);
      setIsPlaying(false);
      setIsStageScrubbing(false);
      setIsVideoZoomed(false);
      stageDragRef.current = null;
      isRangeScrubbingRef.current = false;
    }
  }, [isOpen, releaseVideoDecoder]);

  useEffect(() => {
    return () => {
      releaseVideoDecoder();
    };
  }, [releaseVideoDecoder]);

  // Probe native MP4/MOV `stts` frame rate whenever effectiveFile changes
  useEffect(() => {
    if (!isOpen || !effectiveFile) {
      setProbedFps(null);
      return;
    }
    if (!pickedFile && detectedFps && detectedFps >= 12) {
      setProbedFps(detectedFps);
      return;
    }
    let cancelled = false;
    void extractVideoFileMetadata(effectiveFile).then((meta) => {
      if (!cancelled && meta.fps) {
        setProbedFps(meta.fps);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [detectedFps, effectiveFile, isOpen, pickedFile]);

  // Manage object URL lifecycle for the active local clip (with input safety check)
  useEffect(() => {
    if (!isOpen || !effectiveFile) {
      setBlobUrl(null);
      setDuration(0);
      setCurrentTime(0);
      liveTimeSecRef.current = 0;
      setStartSec(null);
      setStopSec(null);
      setIsPlaying(false);
      return;
    }
    const validation = validateLocalVideoFile(effectiveFile);
    if (!validation.valid) {
      setFileError(validation.reason);
      setBlobUrl(null);
      setDuration(0);
      setCurrentTime(0);
      liveTimeSecRef.current = 0;
      setIsPlaying(false);
      return;
    }
    setFileError(null);
    const url = URL.createObjectURL(effectiveFile);
    const seeded = pickedFile ? null : initialMarksRef.current;
    const initialSec = seeded?.startSec ?? 0;
    setBlobUrl(url);
    liveTimeSecRef.current = initialSec;
    setCurrentTime(initialSec);
    setStartSec(seeded ? seeded.startSec : null);
    setStopSec(seeded ? seeded.stopSec : null);
    setIsPlaying(false);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [isOpen, effectiveFile, pickedFile]);

  // Drive live playback time readout & slider at native frame cadence without React re-renders
  useEffect(() => {
    if (!isOpen || !isPlaying || !videoRef.current) return;
    const vid = videoRef.current;
    return subscribeVideoFrames(vid, () => {
      if (!vid.paused) {
        syncLiveTimeDom(vid.currentTime);
      }
    });
  }, [isOpen, isPlaying, syncLiveTimeDom]);

  // Fallback runtime FPS estimator via requestVideoFrameCallback for non-MP4 (e.g. WebM) clips
  useEffect(() => {
    if (!isOpen || !blobUrl || probedFps || (detectedFps && !pickedFile)) return;
    const vid = videoRef.current as
      | (HTMLVideoElement & {
          requestVideoFrameCallback?: (
            cb: (now: number, meta: { mediaTime: number; presentedFrames: number }) => void,
          ) => number;
          cancelVideoFrameCallback?: (handle: number) => void;
        })
      | null;
    if (!vid?.requestVideoFrameCallback) return;

    let handle: number | null = null;
    let firstMediaTime: number | null = null;
    let samples = 0;
    let lastMediaTime = -1;

    const onFrame = (_now: number, meta: { mediaTime: number }) => {
      if (lastMediaTime >= 0) {
        const dt = meta.mediaTime - lastMediaTime;
        if (dt > 0.002 && dt < 0.12) {
          if (firstMediaTime === null) firstMediaTime = lastMediaTime;
          samples++;
          if (samples >= 10 && firstMediaTime !== null) {
            const avgFps = samples / (meta.mediaTime - firstMediaTime);
            const snapped = snapDetectedVideoFps(avgFps);
            if (snapped) {
              setProbedFps(snapped);
              return;
            }
          }
        }
      }
      lastMediaTime = meta.mediaTime;
      handle = vid.requestVideoFrameCallback!(onFrame);
    };

    handle = vid.requestVideoFrameCallback(onFrame);
    return () => {
      if (handle !== null && vid.cancelVideoFrameCallback) {
        vid.cancelVideoFrameCallback(handle);
      }
    };
  }, [blobUrl, detectedFps, isOpen, pickedFile, probedFps]);

  const seekTo = useCallback(
    (
      targetSec: number,
      pauseFirst = true,
      options?: { fast?: boolean; commitState?: boolean },
    ) => {
      const vid = videoRef.current;
      if (!vid) return;
      if (pauseFirst && !vid.paused) {
        vid.pause();
        setIsPlaying(false);
      }
      const maxDur =
        Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : duration;
      const clamped = Math.max(0, maxDur > 0 ? Math.min(maxDur, targetSec) : targetSec);
      coalescedSeek.seek(
        vid,
        clamped,
        options?.fast ? { fast: true, minIntervalMs: 28 } : { fast: false },
      );
      syncLiveTimeDom(clamped, maxDur);
      if (options?.commitState !== false) {
        setCurrentTime(clamped);
      }
    },
    [coalescedSeek, duration, syncLiveTimeDom],
  );

  const stepFrames = useCallback(
    (frames: number) => {
      const vid = videoRef.current;
      const base = vid ? liveTimeSecRef.current || vid.currentTime : currentTime;
      // Add a micro-epsilon in the step direction when landing on frame boundaries so decoders never round down into the prior frame
      const epsilon = frames > 0 ? 0.0001 : -0.0001;
      seekTo(base + frames * frameStepSec + epsilon, true);
    },
    [currentTime, frameStepSec, seekTo],
  );

  const stepFiveFrames = useCallback(
    (dir: number) => {
      stepFrames(dir * 5);
    },
    [stepFrames],
  );

  const singleFrameHold = usePressHoldRepeat(stepFrames);
  const fiveFrameHold = usePressHoldRepeat(stepFiveFrames);

  const togglePlay = useCallback(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      void vid
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    } else {
      vid.pause();
      syncLiveTimeDom(vid.currentTime);
      setCurrentTime(vid.currentTime);
      setIsPlaying(false);
    }
  }, [syncLiveTimeDom]);

  const nudgeStart = useCallback(
    (frames: number) => {
      if (startSec === null) return;
      const delta = frames * frameStepSec;
      const next = Math.max(
        0,
        duration > 0 ? Math.min(duration, startSec + delta) : startSec + delta,
      );
      setStartSec(next);
      seekTo(next, true);
    },
    [duration, frameStepSec, seekTo, startSec],
  );

  const nudgeStop = useCallback(
    (frames: number) => {
      if (stopSec === null) return;
      const delta = frames * frameStepSec;
      const next = Math.max(
        0,
        duration > 0 ? Math.min(duration, stopSec + delta) : stopSec + delta,
      );
      setStopSec(next);
      seekTo(next, true);
    },
    [duration, frameStepSec, seekTo, stopSec],
  );

  // Horizontal drag-to-scrub directly on the video stage at 1x (yields cleanly to 2-finger pinch & zoomed pan)
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.isPrimary || isVideoZoomed) return;
    const target = e.target as Element | null;
    if (target?.closest("[data-zoom-reset-btn='true']")) return;
    const vid = videoRef.current;
    const base = vid ? vid.currentTime : currentTime;
    stageDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      baseSec: base,
      lastTargetSec: base,
      didScrub: false,
    };
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isVideoZoomed || !e.isPrimary) {
      if (stageDragRef.current) {
        stageDragRef.current = null;
        setIsStageScrubbing(false);
      }
      return;
    }
    const drag = stageDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.didScrub) {
      if (Math.abs(dx) < STAGE_DRAG_DEADZONE_PX) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        stageDragRef.current = null;
        return;
      }
      drag.didScrub = true;
      setIsStageScrubbing(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore pointer capture race
      }
    }
    const stageWidth = Math.max(180, stageRef.current?.clientWidth || 320);
    const scrubSpanSec = Math.min(Math.max(duration > 0 ? duration : 6, 2), 6);
    const deltaSec = (dx / stageWidth) * scrubSpanSec;
    drag.lastTargetSec = drag.baseSec + deltaSec;
    seekTo(drag.lastTargetSec, true, { fast: true, commitState: false });
  };

  const finishStagePointer = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const drag = stageDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    stageDragRef.current = null;
    setIsStageScrubbing(false);
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
    if (drag.didScrub) {
      seekTo(drag.lastTargetSec, true, { fast: false, commitState: true });
    } else if (!cancelled && !isVideoZoomed) {
      togglePlay();
    }
  };

  // Capture Escape & frame-step shortcuts without closing parent ASRSubmitModal
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (!effectiveFile) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT")
      ) {
        return;
      }
      if (e.key === " ") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepFrames(e.shiftKey ? -5 : -1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        stepFrames(e.shiftKey ? 5 : 1);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [effectiveFile, isOpen, onClose, stepFrames, togglePlay]);

  const netSec = useMemo(() => {
    if (startSec === null || stopSec === null) return null;
    const diff = stopSec - startSec;
    return diff > 0 ? diff : null;
  }, [startSec, stopSec]);

  const isValidRunTime = netSec !== null && netSec >= 0.5 && netSec <= 600;

  if (!isOpen || typeof document === "undefined") return null;

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0];
    e.target.value = "";
    if (!chosen) return;
    const validation = validateLocalVideoFile(chosen);
    if (!validation.valid) {
      setFileError(validation.reason);
      return;
    }
    setFileError(null);
    setPickedFile(chosen);
    onFileSelected?.(chosen);
  };

  return createPortal(
    <div
      data-asr-no-page-zoom="true"
      role="dialog"
      aria-modal="true"
      aria-label="Frame-by-frame clip timer"
      className="fixed inset-0 z-[265] bg-black/85 flex items-center justify-center px-3 pt-[max(0.75rem,calc(var(--safe-top)+0.5rem))] pb-[max(0.75rem,calc(var(--safe-bottom)+0.5rem))] sm:p-4 [color-scheme:dark]"
      onClick={() => {
        if (startSec === null && stopSec === null) {
          onClose();
        }
      }}
    >
      <div
        ref={modalPanelRef}
        tabIndex={-1}
        className="w-full max-w-md max-h-full rounded-2xl border border-white/15 bg-zinc-950 text-zinc-100 shadow-2xl flex flex-col overflow-hidden outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-3.5 py-2 border-b border-white/10 flex items-center justify-between gap-2 shrink-0 touch-none">
          <div className="flex items-center gap-2 min-w-0">
            <Timer size={15} className="text-orange-500 shrink-0" />
            <span className="font-display text-sm font-black uppercase tracking-tight">
              Frame-Time Clip
            </span>
            {effectiveFile && (
              <span className="px-1.5 py-0.5 rounded bg-white/[0.07] border border-white/10 font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-300 tabular-nums">
                {effectiveFps} FPS
              </span>
            )}
            {netSec !== null && (
              <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 font-mono text-xs font-black tabular-nums">
                {formatPreciseSeconds(netSec)}s
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close frame timer and return to form"
            className="min-w-[44px] min-h-[44px] -mr-1.5 rounded-xl flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
          >
            <X size={16} strokeWidth={2.5} />
          </button>
        </div>

        {/* Body */}
        <div className="p-3 space-y-2.5 overflow-y-auto">
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,.mp4,.mov,.m4v,.webm"
            onChange={handleFileInputChange}
            className="sr-only text-[16px]"
            tabIndex={-1}
          />

          {fileError && (
            <p
              role="alert"
              className="rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-300"
            >
              {fileError}
            </p>
          )}

          {!effectiveFile || !blobUrl ? (
            <div className="space-y-2.5 py-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full rounded-2xl border-2 border-dashed border-orange-500/45 bg-orange-500/[0.08] hover:bg-orange-500/[0.14] px-4 py-6 flex flex-col items-center justify-center gap-2 text-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
              >
                <div className="w-10 h-10 rounded-xl bg-orange-600 text-white flex items-center justify-center">
                  <Upload size={18} />
                </div>
                <div className="font-display text-sm font-black uppercase tracking-tight text-white">
                  Choose Raw Video To Time
                </div>
                <div className="text-xs text-zinc-400 max-w-xs leading-snug">
                  Scrub frame-by-frame to mark exact Start &amp; Stop contact—and
                  start uploading your clip automatically.
                </div>
              </button>

              {onOpenFullLab && (
                <button
                  type="button"
                  onClick={onOpenFullLab}
                  aria-label="Frame-time clip in ASR Video Lab"
                  className="w-full min-h-[38px] px-3 rounded-xl border border-white/10 bg-zinc-900/80 hover:bg-zinc-900 font-mono text-[11px] font-bold uppercase tracking-wider text-zinc-300 hover:text-white inline-flex items-center justify-center gap-1.5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                >
                  <Film size={13} className="text-orange-500 shrink-0" />
                  <span>Open Full ASR Video Lab Editor</span>
                  <ArrowRight size={12} strokeWidth={2.5} className="shrink-0" />
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Video Viewport (tap to play/pause, 1-finger drag horizontally to scrub at 1x, 2-finger pinch to zoom contact) */}
              <div
                ref={stageRef}
                onPointerDown={handleStagePointerDown}
                onPointerMove={handleStagePointerMove}
                onPointerUp={(e) => finishStagePointer(e, false)}
                onPointerCancel={(e) => finishStagePointer(e, true)}
                className={cn(
                  "relative rounded-xl overflow-hidden bg-black border border-white/10 select-none",
                  isVideoZoomed
                    ? "touch-none cursor-grab active:cursor-grabbing"
                    : cn(
                        "touch-pan-y",
                        isStageScrubbing ? "cursor-ew-resize" : "cursor-pointer",
                      ),
                )}
              >
                <VideoPinchZoomStage
                  resetKey={blobUrl}
                  passthroughSingleFingerAt1x
                  onZoomChange={(zoomed) => {
                    setIsVideoZoomed(zoomed);
                    if (zoomed && stageDragRef.current) {
                      stageDragRef.current = null;
                      setIsStageScrubbing(false);
                    }
                  }}
                  className="w-full flex items-center justify-center"
                >
                  <video
                    ref={videoRef}
                    src={blobUrl}
                    playsInline
                    muted
                    preload="metadata"
                    onLoadedMetadata={(e) => {
                      const dur = e.currentTarget.duration;
                      const seedStart =
                        initialMarksRef.current &&
                        !pickedFile &&
                        Number.isFinite(dur) &&
                        initialMarksRef.current.startSec < dur
                          ? initialMarksRef.current.startSec
                          : 0;
                      if (Number.isFinite(dur) && dur > 0) {
                        setDuration(dur);
                        if (seedStart > 0) {
                          e.currentTarget.currentTime = seedStart;
                          syncLiveTimeDom(seedStart, dur);
                          setCurrentTime(seedStart);
                        } else {
                          syncLiveTimeDom(0, dur);
                        }
                      }
                      primeVideoFirstFrame(e.currentTarget, seedStart, dur);
                    }}
                    onSeeked={(e) => {
                      const v = e.currentTarget;
                      if (coalescedSeek.flush(v)) return;
                      syncLiveTimeDom(v.currentTime);
                      if (!isRangeScrubbingRef.current && !stageDragRef.current) {
                        setCurrentTime(v.currentTime);
                      }
                    }}
                    onPlay={() => setIsPlaying(true)}
                    onPause={(e) => {
                      setIsPlaying(false);
                      syncLiveTimeDom(e.currentTarget.currentTime);
                      setCurrentTime(e.currentTarget.currentTime);
                    }}
                    onEnded={(e) => {
                      setIsPlaying(false);
                      syncLiveTimeDom(e.currentTarget.currentTime);
                      setCurrentTime(e.currentTarget.currentTime);
                    }}
                    className="w-full max-h-[36dvh] sm:max-h-[42dvh] object-contain bg-black pointer-events-none"
                  />
                </VideoPinchZoomStage>
                <div
                  ref={timeReadoutRef}
                  className="absolute left-2 bottom-2 px-2 py-0.5 rounded-md bg-black/75 border border-white/15 font-mono text-[11px] font-bold tabular-nums text-white pointer-events-none"
                >
                  {formatPreciseSeconds(currentTime)}s
                  {duration > 0 ? ` / ${formatPreciseSeconds(duration)}s` : ""}
                </div>
                {!isPlaying && (
                  <div className="absolute right-2 bottom-2 px-2 py-0.5 rounded-md bg-black/70 border border-white/10 font-mono text-[10px] font-semibold text-zinc-300 pointer-events-none">
                    {isVideoZoomed
                      ? "Zoomed · Drag to pan"
                      : isStageScrubbing
                        ? "Scrubbing"
                        : "Drag to scrub · Pinch to zoom"}
                  </div>
                )}
              </div>

              {/* Scrubber */}
              <input
                ref={rangeInputRef}
                type="range"
                min={0}
                max={duration > 0 ? duration : 1}
                step={0.001}
                defaultValue={Math.min(currentTime, duration > 0 ? duration : 1)}
                onPointerDown={() => {
                  isRangeScrubbingRef.current = true;
                }}
                onPointerUp={(e) => {
                  isRangeScrubbingRef.current = false;
                  seekTo(Number(e.currentTarget.value), true, {
                    fast: false,
                    commitState: true,
                  });
                }}
                onPointerCancel={(e) => {
                  isRangeScrubbingRef.current = false;
                  seekTo(Number(e.currentTarget.value), true, {
                    fast: false,
                    commitState: true,
                  });
                }}
                onChange={(e) =>
                  seekTo(Number(e.target.value), true, {
                    fast: isRangeScrubbingRef.current,
                    commitState: !isRangeScrubbingRef.current,
                  })
                }
                aria-label="Scrub clip timeline"
                className="w-full h-6 accent-orange-500 cursor-pointer text-[16px]"
              />

              {/* Frame-Step Transport (tap for exact 1f/5f, press & hold to accelerate) */}
              <div className="grid grid-cols-5 gap-1.5">
                <button
                  type="button"
                  onPointerDown={(e) => fiveFrameHold.startHoldPointerDown(-1, e)}
                  onPointerUp={fiveFrameHold.stopHold}
                  onPointerLeave={fiveFrameHold.stopHold}
                  onPointerCancel={fiveFrameHold.stopHold}
                  onClick={() => fiveFrameHold.handleClickFallback(-1)}
                  aria-label="Back 5 frames"
                  title="Back 5 frames — hold to scrub (Shift + Left)"
                  className="min-h-[40px] rounded-xl border border-white/10 bg-zinc-900 hover:bg-zinc-800 font-mono text-xs font-bold text-zinc-200 inline-flex items-center justify-center cursor-pointer select-none outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                >
                  <ChevronLeft size={13} />
                  <span>5f</span>
                </button>
                <button
                  type="button"
                  onPointerDown={(e) => singleFrameHold.startHoldPointerDown(-1, e)}
                  onPointerUp={singleFrameHold.stopHold}
                  onPointerLeave={singleFrameHold.stopHold}
                  onPointerCancel={singleFrameHold.stopHold}
                  onClick={() => singleFrameHold.handleClickFallback(-1)}
                  aria-label="Back 1 frame"
                  title="Back 1 frame — hold to scrub (Left arrow)"
                  className="min-h-[40px] rounded-xl border border-white/10 bg-zinc-900 hover:bg-zinc-800 font-mono text-xs font-bold text-white inline-flex items-center justify-center cursor-pointer select-none outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                >
                  <ChevronLeft size={13} />
                  <span>1f</span>
                </button>
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? "Pause video" : "Play video"}
                  className="min-h-[40px] rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 font-mono text-xs font-black uppercase inline-flex items-center justify-center gap-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                >
                  {isPlaying ? <Pause size={14} /> : <Play size={14} />}
                </button>
                <button
                  type="button"
                  onPointerDown={(e) => singleFrameHold.startHoldPointerDown(1, e)}
                  onPointerUp={singleFrameHold.stopHold}
                  onPointerLeave={singleFrameHold.stopHold}
                  onPointerCancel={singleFrameHold.stopHold}
                  onClick={() => singleFrameHold.handleClickFallback(1)}
                  aria-label="Forward 1 frame"
                  title="Forward 1 frame — hold to scrub (Right arrow)"
                  className="min-h-[40px] rounded-xl border border-white/10 bg-zinc-900 hover:bg-zinc-800 font-mono text-xs font-bold text-white inline-flex items-center justify-center cursor-pointer select-none outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                >
                  <span>1f</span>
                  <ChevronRight size={13} />
                </button>
                <button
                  type="button"
                  onPointerDown={(e) => fiveFrameHold.startHoldPointerDown(1, e)}
                  onPointerUp={fiveFrameHold.stopHold}
                  onPointerLeave={fiveFrameHold.stopHold}
                  onPointerCancel={fiveFrameHold.stopHold}
                  onClick={() => fiveFrameHold.handleClickFallback(1)}
                  aria-label="Forward 5 frames"
                  title="Forward 5 frames — hold to scrub (Shift + Right)"
                  className="min-h-[40px] rounded-xl border border-white/10 bg-zinc-900 hover:bg-zinc-800 font-mono text-xs font-bold text-zinc-200 inline-flex items-center justify-center cursor-pointer select-none outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                >
                  <span>5f</span>
                  <ChevronRight size={13} />
                </button>
              </div>

              {/* Start & Stop Contact Markers with ±1f Micro-Nudge */}
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.08] p-1.5 space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      const vid = videoRef.current;
                      if (vid && !vid.paused) {
                        vid.pause();
                        setIsPlaying(false);
                      }
                      const t = vid ? vid.currentTime : currentTime;
                      setStartSec(t);
                    }}
                    className="w-full min-h-[38px] px-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 tabular-nums"
                  >
                    <span>
                      {startSec === null
                        ? "Mark Start"
                        : `Start · ${formatPreciseSeconds(startSec)}`}
                    </span>
                  </button>
                  {startSec !== null && (
                    <div className="grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        onClick={() => nudgeStart(-1)}
                        className="min-h-[30px] rounded-md bg-zinc-900/90 hover:bg-zinc-800 border border-white/10 font-mono text-[10px] font-bold text-zinc-200 cursor-pointer"
                      >
                        -1f
                      </button>
                      <button
                        type="button"
                        onClick={() => seekTo(startSec, true)}
                        className="min-h-[30px] rounded-md bg-zinc-900/90 hover:bg-zinc-800 border border-white/10 font-mono text-[10px] font-bold text-emerald-300 cursor-pointer"
                      >
                        Jump
                      </button>
                      <button
                        type="button"
                        onClick={() => nudgeStart(1)}
                        className="min-h-[30px] rounded-md bg-zinc-900/90 hover:bg-zinc-800 border border-white/10 font-mono text-[10px] font-bold text-zinc-200 cursor-pointer"
                      >
                        +1f
                      </button>
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-orange-500/30 bg-orange-500/[0.08] p-1.5 space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      const vid = videoRef.current;
                      if (vid && !vid.paused) {
                        vid.pause();
                        setIsPlaying(false);
                      }
                      const t = vid ? vid.currentTime : currentTime;
                      setStopSec(t);
                    }}
                    className="w-full min-h-[38px] px-2 rounded-lg bg-orange-600 hover:bg-orange-500 text-white font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 tabular-nums"
                  >
                    <span>
                      {stopSec === null
                        ? "Mark Stop"
                        : `Stop · ${formatPreciseSeconds(stopSec)}`}
                    </span>
                  </button>
                  {stopSec !== null && (
                    <div className="grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        onClick={() => nudgeStop(-1)}
                        className="min-h-[30px] rounded-md bg-zinc-900/90 hover:bg-zinc-800 border border-white/10 font-mono text-[10px] font-bold text-zinc-200 cursor-pointer"
                      >
                        -1f
                      </button>
                      <button
                        type="button"
                        onClick={() => seekTo(stopSec, true)}
                        className="min-h-[30px] rounded-md bg-zinc-900/90 hover:bg-zinc-800 border border-white/10 font-mono text-[10px] font-bold text-orange-300 cursor-pointer"
                      >
                        Jump
                      </button>
                      <button
                        type="button"
                        onClick={() => nudgeStop(1)}
                        className="min-h-[30px] rounded-md bg-zinc-900/90 hover:bg-zinc-800 border border-white/10 font-mono text-[10px] font-bold text-zinc-200 cursor-pointer"
                      >
                        +1f
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {startSec !== null && stopSec !== null && stopSec <= startSec && (
                <p className="text-[11px] text-amber-400 font-medium text-center">
                  Stop contact must be after Start contact.
                </p>
              )}

              {/* Primary Apply CTA */}
              <button
                type="button"
                disabled={!isValidRunTime}
                onClick={() => {
                  if (
                    !isValidRunTime ||
                    netSec === null ||
                    startSec === null ||
                    stopSec === null
                  ) {
                    return;
                  }
                  onApplyTime(netSec.toFixed(2), { startSec, stopSec });
                  onClose();
                }}
                className={cn(
                  "w-full min-h-[44px] px-4 rounded-xl font-mono text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 tabular-nums",
                  isValidRunTime
                    ? "bg-orange-600 hover:bg-orange-500 text-white"
                    : "bg-zinc-900 border border-white/10 text-zinc-500 cursor-not-allowed",
                )}
              >
                <Check size={14} />
                <span>
                  {isValidRunTime && netSec !== null
                    ? `Use ${netSec.toFixed(2)} SEC`
                    : "Mark Start & Stop Contacts"}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
