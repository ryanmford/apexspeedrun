import React from "react";
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { cn } from "../../../lib/asr-utils";
import {
  type AnnotatorKeyframe,
  type RulesQaSummary,
  formatAnnotatorTimer,
  getKeyframeAccentColor,
} from "../../../lib/annotator-utils";
import {
  type VideoLabSpeedRate,
  computeDualGearScrubDeltaSec,
  cycleVideoLabSpeedRate,
  snapTimelineTimeToDetents,
  triggerVideoLabTactileTick,
  usePressHoldRepeat,
} from "../../../lib/video-lab-shared";

export interface AnnotatorTransportBarProps {
  scrubberTrackRef: React.RefObject<HTMLDivElement | null>;
  isPlaying: boolean;
  handlePlayPause: () => void;
  currentTime: number;
  duration: number;
  fps: 24 | 30 | 60;
  sourceWidth: number;
  sourceResTag: string;
  isTrimmed: boolean;
  resolvedTrim: { startSec: number; endSec: number };
  trimInPct: number;
  trimOutPct: number;
  qa: RulesQaSummary;
  scrubberHoverTime: { time: number; pct: number } | null;
  setScrubberHoverTime: React.Dispatch<
    React.SetStateAction<{ time: number; pct: number } | null>
  >;
  clientXToTimelineSec: (
    clientX: number,
  ) => { time: number; pct: number } | null;
  pushHistory: () => void;
  onStartDragTrim: (handle: "in" | "out") => void;
  onStartDragMarker: (kfId: string, time: number) => void;
  onScrubStateChange?: (scrubbing: boolean) => void;
  keyframes: AnnotatorKeyframe[];
  selectedKeyframeId: string | null;
  seekToTime: (
    time: number,
    pauseIfPlaying?: boolean,
    options?: { fast?: boolean },
  ) => void;
  stepFrames: (delta: number) => void;
  handleSetTrimIn: () => void;
  handleSetTrimOut: () => void;
  handleResetTrim: () => void;
  onAutoPadTrim?: () => void;
  referenceStartSec?: number | null;
  referenceStopSec?: number | null;
  jumpRelativeKeyframe: (dir: -1 | 1) => void;
  isMuted: boolean;
  setIsMuted: React.Dispatch<React.SetStateAction<boolean>>;
  playbackRate: VideoLabSpeedRate;
  setPlaybackRate: React.Dispatch<React.SetStateAction<VideoLabSpeedRate>>;
  scrubberClockRef?: React.RefObject<HTMLSpanElement | null>;
  scrubberInputRef?: React.RefObject<HTMLInputElement | null>;
}

export const AnnotatorTransportBar = React.memo(
  ({
    scrubberTrackRef,
    isPlaying,
    handlePlayPause,
    currentTime,
    duration,
    fps,
    isTrimmed,
    resolvedTrim,
    trimInPct,
    trimOutPct,
    qa,
    scrubberHoverTime,
    setScrubberHoverTime,
    clientXToTimelineSec,
    pushHistory,
    onStartDragTrim,
    onStartDragMarker,
    onScrubStateChange,
    keyframes,
    selectedKeyframeId,
    seekToTime,
    stepFrames,
    handleSetTrimIn,
    handleSetTrimOut,
    handleResetTrim,
    onAutoPadTrim,
    referenceStartSec,
    referenceStopSec,
    jumpRelativeKeyframe,
    isMuted,
    setIsMuted,
    playbackRate,
    setPlaybackRate,
    scrubberClockRef,
    scrubberInputRef,
  }: AnnotatorTransportBarProps) => {
    const { startHoldPointerDown, stopHold, handleClickFallback } =
      usePressHoldRepeat(stepFrames);

    const dualGearDragRef = React.useRef<{
      pointerId: number;
      startClientX: number;
      lastClientX: number;
      lastTsMs: number;
      virtualTimeSec: number;
      lastTargetSec: number;
      totalTravelPx: number;
      lastSnappedDetent: number | null;
      lastFrameBucket: number;
    } | null>(null);

    const fineJogDragRef = React.useRef<{
      pointerId: number;
      anchorClientX: number;
      appliedSteps: number;
    } | null>(null);

    const detentTimes = React.useMemo(() => {
      const list: Array<number | null | undefined> = keyframes.map(
        (k) => k.time,
      );
      if (referenceStartSec !== null && referenceStartSec !== undefined) {
        list.push(referenceStartSec);
      }
      if (referenceStopSec !== null && referenceStopSec !== undefined) {
        list.push(referenceStopSec);
      }
      if (isTrimmed) {
        list.push(resolvedTrim.startSec, resolvedTrim.endSec);
      }
      return list;
    }, [
      keyframes,
      referenceStartSec,
      referenceStopSec,
      isTrimmed,
      resolvedTrim.startSec,
      resolvedTrim.endSec,
    ]);

    const hasAutoPadTargets =
      Boolean(onAutoPadTrim) &&
      ((qa.hasStartBlock && qa.hasStopBlock) ||
        (referenceStartSec !== null &&
          referenceStartSec !== undefined &&
          referenceStopSec !== null &&
          referenceStopSec !== undefined));

    return (
      <div className="bg-zinc-950 border-t border-zinc-800 pl-[max(0.625rem,env(safe-area-inset-left,0px))] pr-[max(0.625rem,env(safe-area-inset-right,0px))] sm:px-3.5 pt-1.5 pb-1.5 lg:pb-[max(0.375rem,var(--safe-bottom))] shrink-0 flex flex-col gap-1 text-zinc-100">
        {/* Single-Line Timeline Scrubber Row (matching Stopwatch & Compare) */}
        <div className="flex items-center gap-2 min-w-0">
          <span
            ref={scrubberClockRef}
            role="slider"
            tabIndex={0}
            aria-label="Fine-jog 1 frame strip"
            aria-valuemin={0}
            aria-valuemax={duration || 0}
            aria-valuenow={Number(currentTime.toFixed(2))}
            title="Drag left or right to fine-jog 1 frame at a time"
            onKeyDown={(e) => {
              if (duration <= 0) return;
              if (e.key === "ArrowLeft") {
                e.preventDefault();
                stepFrames(-1);
              } else if (e.key === "ArrowRight") {
                e.preventDefault();
                stepFrames(1);
              }
            }}
            onPointerDown={(e) => {
              if (duration <= 0) return;
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              onScrubStateChange?.(true);
              fineJogDragRef.current = {
                pointerId: e.pointerId,
                anchorClientX: e.clientX,
                appliedSteps: 0,
              };
            }}
            onPointerMove={(e) => {
              const jog = fineJogDragRef.current;
              if (!jog || jog.pointerId !== e.pointerId) return;
              const dx = e.clientX - jog.anchorClientX;
              const desiredSteps = Math.trunc(dx / 10);
              const diff = desiredSteps - jog.appliedSteps;
              if (diff !== 0) {
                jog.appliedSteps = desiredSteps;
                stepFrames(diff);
              }
            }}
            onPointerUp={(e) => {
              if (fineJogDragRef.current?.pointerId === e.pointerId) {
                try {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                } catch {
                  // Ignore
                }
                fineJogDragRef.current = null;
                onScrubStateChange?.(false);
              }
            }}
            onPointerCancel={(e) => {
              if (fineJogDragRef.current?.pointerId === e.pointerId) {
                fineJogDragRef.current = null;
                onScrubStateChange?.(false);
              }
            }}
            className="font-mono tabular-nums text-xs text-zinc-200 hover:text-white w-12 h-7 px-1 rounded-md border border-transparent hover:border-zinc-800 active:border-zinc-600 active:bg-zinc-900 inline-flex items-center justify-center shrink-0 cursor-ew-resize touch-none select-none transition-colors"
          >
            {formatAnnotatorTimer(currentTime)}
          </span>

          <div
            ref={scrubberTrackRef}
            onWheel={(e) => {
              if (duration <= 0) return;
              e.preventDefault();
              const rawDelta =
                Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
              if (Math.abs(rawDelta) < 0.5) return;
              const step = e.shiftKey ? 5 : 1;
              stepFrames(rawDelta > 0 ? step : -step);
            }}
            onPointerMove={(e) => {
              if (e.pointerType === "touch") return;
              const res = clientXToTimelineSec(e.clientX);
              setScrubberHoverTime(res);
            }}
            onPointerLeave={() => setScrubberHoverTime(null)}
            className="relative flex-1 flex items-center h-8 sm:h-6 select-none min-w-0"
          >
            {scrubberHoverTime && (
              <div
                style={{ left: `${scrubberHoverTime.pct}%` }}
                className="pointer-events-none absolute -top-6 -translate-x-1/2 px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-700 text-xs font-mono tabular-nums text-zinc-200 whitespace-nowrap z-30"
              >
                {formatAnnotatorTimer(scrubberHoverTime.time)}
              </div>
            )}

            {duration > 0 && isTrimmed && (
              <div
                style={{
                  left: `${trimInPct}%`,
                  width: `${Math.max(0, trimOutPct - trimInPct)}%`,
                }}
                className="pointer-events-none absolute top-1/2 -translate-y-1/2 h-1.5 bg-white/35 rounded-full z-[1]"
              />
            )}

            {duration > 0 && isTrimmed && (
              <>
                <button
                  type="button"
                  title={`Trim start (${resolvedTrim.startSec.toFixed(2)}) — drag to adjust`}
                  aria-label="Drag trim start"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    pushHistory();
                    onStartDragTrim("in");
                  }}
                  style={{ left: `${trimInPct}%` }}
                  className="absolute bottom-0.5 -translate-x-1/2 w-1.5 h-3 rounded-sm bg-zinc-200 border border-black z-20 cursor-ew-resize after:absolute after:-inset-2 after:content-['']"
                />
                <button
                  type="button"
                  title={`Trim end (${resolvedTrim.endSec.toFixed(2)}) — drag to adjust`}
                  aria-label="Drag trim end"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    pushHistory();
                    onStartDragTrim("out");
                  }}
                  style={{ left: `${trimOutPct}%` }}
                  className="absolute bottom-0.5 -translate-x-1/2 w-1.5 h-3 rounded-sm bg-zinc-200 border border-black z-20 cursor-ew-resize after:absolute after:-inset-2 after:content-['']"
                />
              </>
            )}

            {duration > 0 &&
              !qa.hasStartBlock &&
              referenceStartSec !== null &&
              referenceStartSec !== undefined &&
              referenceStartSec >= 0 &&
              referenceStartSec <= duration && (
                <button
                  type="button"
                  title={`Timed Start reference (${referenceStartSec.toFixed(2)}) — tap to jump`}
                  aria-label="Jump to timed Start reference"
                  onClick={(e) => {
                    e.stopPropagation();
                    seekToTime(referenceStartSec, true);
                  }}
                  style={{
                    left: `${Math.max(0, Math.min(100, (referenceStartSec / duration) * 100))}%`,
                  }}
                  className="absolute bottom-0 -translate-x-1/2 w-2 h-2 rotate-45 bg-emerald-400/80 border border-black z-20 cursor-pointer hover:scale-125 transition-transform after:absolute after:-inset-2 after:content-['']"
                />
              )}

            {duration > 0 &&
              !qa.hasStopBlock &&
              referenceStopSec !== null &&
              referenceStopSec !== undefined &&
              referenceStopSec >= 0 &&
              referenceStopSec <= duration && (
                <button
                  type="button"
                  title={`Timed Stop reference (${referenceStopSec.toFixed(2)}) — tap to jump`}
                  aria-label="Jump to timed Stop reference"
                  onClick={(e) => {
                    e.stopPropagation();
                    seekToTime(referenceStopSec, true);
                  }}
                  style={{
                    left: `${Math.max(0, Math.min(100, (referenceStopSec / duration) * 100))}%`,
                  }}
                  className="absolute bottom-0 -translate-x-1/2 w-2 h-2 rotate-45 bg-red-400/80 border border-black z-20 cursor-pointer hover:scale-125 transition-transform after:absolute after:-inset-2 after:content-['']"
                />
              )}

            {duration > 0 &&
              keyframes.map((kf) => {
                const pct = Math.max(
                  0,
                  Math.min(100, (kf.time / duration) * 100),
                );
                const accent = getKeyframeAccentColor(kf);
                const isSel = selectedKeyframeId === kf.id;
                return (
                  <button
                    key={kf.id}
                    type="button"
                    title={`${kf.label} (${kf.time.toFixed(2)}) — click to jump, drag to move`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      pushHistory();
                      onStartDragMarker(kf.id, kf.time);
                    }}
                    style={{
                      left: `${pct}%`,
                      backgroundColor: accent,
                    }}
                    className={cn(
                      "absolute top-0 -translate-x-1/2 w-2 h-2 rounded-sm z-20 border border-black transition-transform hover:scale-125 cursor-ew-resize after:absolute after:-inset-2 after:content-['']",
                      isSel && "ring-2 ring-white scale-125",
                    )}
                  />
                );
              })}

            <input
              ref={scrubberInputRef}
              type="range"
              aria-label="Video timeline scrubber"
              disabled={duration <= 0}
              min={0}
              max={duration || 0}
              step={Number((1 / fps).toFixed(4))}
              value={currentTime}
              onPointerDown={(e) => {
                onScrubStateChange?.(true);
                if (
                  duration > 0 &&
                  (e.pointerType === "touch" || e.shiftKey)
                ) {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  dualGearDragRef.current = {
                    pointerId: e.pointerId,
                    startClientX: e.clientX,
                    lastClientX: e.clientX,
                    lastTsMs: performance.now(),
                    virtualTimeSec: currentTime,
                    lastTargetSec: currentTime,
                    totalTravelPx: 0,
                    lastSnappedDetent: null,
                    lastFrameBucket: Math.round(currentTime * fps),
                  };
                }
              }}
              onPointerMove={(e) => {
                const drag = dualGearDragRef.current;
                if (!drag || drag.pointerId !== e.pointerId || duration <= 0) {
                  return;
                }
                const nowMs = performance.now();
                const dt = Math.max(1, nowMs - drag.lastTsMs);
                const dx = e.clientX - drag.lastClientX;
                if (Math.abs(dx) < 0.25) return;
                drag.lastClientX = e.clientX;
                drag.lastTsMs = nowMs;
                drag.totalTravelPx += Math.abs(dx);

                const trackW =
                  scrubberTrackRef.current?.getBoundingClientRect().width ||
                  260;
                const velocity = e.shiftKey ? 0.05 : Math.abs(dx) / dt;
                const { deltaSec, gear } = computeDualGearScrubDeltaSec(
                  dx,
                  velocity,
                  fps,
                  trackW,
                  duration,
                );
                drag.virtualTimeSec = Math.max(
                  0,
                  Math.min(duration, drag.virtualTimeSec + deltaSec),
                );

                const snapRadiusPx = gear === "fine" ? 5 : 8;
                const snapped = snapTimelineTimeToDetents(
                  drag.virtualTimeSec,
                  duration,
                  trackW,
                  detentTimes,
                  snapRadiusPx,
                );

                if (
                  snapped.snapped &&
                  snapped.snappedDetentSec !== drag.lastSnappedDetent
                ) {
                  drag.lastSnappedDetent = snapped.snappedDetentSec;
                  triggerVideoLabTactileTick("snap", !isMuted);
                } else if (!snapped.snapped) {
                  drag.lastSnappedDetent = null;
                  const bucket = Math.round(snapped.timeSec * fps);
                  if (gear === "fine" && bucket !== drag.lastFrameBucket) {
                    drag.lastFrameBucket = bucket;
                    triggerVideoLabTactileTick("frame", !isMuted);
                  }
                }

                drag.lastTargetSec = snapped.timeSec;
                seekToTime(snapped.timeSec, false, {
                  fast: gear !== "fine" && !snapped.snapped,
                });
              }}
              onPointerUp={(e) => {
                const drag = dualGearDragRef.current;
                if (drag && drag.pointerId === e.pointerId) {
                  try {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  } catch {
                    // Ignore
                  }
                  if (drag.totalTravelPx < 6 && duration > 0) {
                    const tapped = clientXToTimelineSec(e.clientX);
                    if (tapped) {
                      const trackW =
                        scrubberTrackRef.current?.getBoundingClientRect()
                          .width || 260;
                      const snapped = snapTimelineTimeToDetents(
                        tapped.time,
                        duration,
                        trackW,
                        detentTimes,
                        10,
                      );
                      if (snapped.snapped) {
                        triggerVideoLabTactileTick("snap", !isMuted);
                      }
                      seekToTime(snapped.timeSec, false, { fast: false });
                    }
                  } else {
                    seekToTime(drag.lastTargetSec, false, { fast: false });
                  }
                  dualGearDragRef.current = null;
                }
                onScrubStateChange?.(false);
              }}
              onPointerCancel={() => {
                const drag = dualGearDragRef.current;
                if (drag) {
                  seekToTime(drag.lastTargetSec, false, { fast: false });
                }
                dualGearDragRef.current = null;
                onScrubStateChange?.(false);
              }}
              onChange={(e) => seekToTime(parseFloat(e.target.value), false)}
              className="w-full h-1.5 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 appearance-none bg-zinc-800 rounded-full [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 sm:[&::-webkit-slider-thumb]:w-3.5 sm:[&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:rounded-full relative z-10 text-base touch-none"
            />
          </div>

          <span
            title={
              isTrimmed
                ? `Trimmed ${formatAnnotatorTimer(resolvedTrim.startSec)}–${formatAnnotatorTimer(resolvedTrim.endSec)} · Export with pauses: ${formatAnnotatorTimer(qa.outputDurationSec)}s`
                : qa.outputDurationSec > duration + 0.05
                  ? `Source clip ${formatAnnotatorTimer(duration)}s · Export with pauses: ${formatAnnotatorTimer(qa.outputDurationSec)}s`
                  : undefined
            }
            className="font-mono tabular-nums text-xs text-zinc-500 w-11 text-right shrink-0"
          >
            {formatAnnotatorTimer(duration)}
          </span>
        </div>

        {/* Strictly Single-Line Unified 1f Transport Row (zero multi-row wrapping on mobile) */}
        <div className="flex items-center justify-between gap-1 overflow-x-auto no-scrollbar flex-nowrap">
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={duration <= 0}
              aria-label="Previous frame"
              title="Back 1 frame — hold to scrub (Left arrow)"
              onPointerDown={(e) => startHoldPointerDown(-1, e)}
              onPointerUp={stopHold}
              onPointerLeave={stopHold}
              onPointerCancel={stopHold}
              onClick={() => handleClickFallback(-1)}
              className="min-w-[44px] h-10 sm:h-9 px-2 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 disabled:opacity-35 disabled:cursor-not-allowed text-white text-xs font-mono font-semibold inline-flex items-center justify-center gap-0.5 cursor-pointer select-none whitespace-nowrap"
            >
              <ChevronLeft size={14} />
              <span>1f</span>
            </button>

            <button
              type="button"
              disabled={duration <= 0}
              onClick={handlePlayPause}
              aria-label={isPlaying ? "Pause video" : "Play video"}
              title="Play / Pause (Space)"
              className="min-w-[46px] h-10 sm:h-9 px-3 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 disabled:opacity-35 disabled:cursor-not-allowed inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              {isPlaying ? (
                <Pause size={15} />
              ) : (
                <Play size={15} className="ml-0.5" />
              )}
            </button>

            <button
              type="button"
              disabled={duration <= 0}
              aria-label="Next frame"
              title="Forward 1 frame — hold to scrub (Right arrow)"
              onPointerDown={(e) => startHoldPointerDown(1, e)}
              onPointerUp={stopHold}
              onPointerLeave={stopHold}
              onPointerCancel={stopHold}
              onClick={() => handleClickFallback(1)}
              className="min-w-[44px] h-10 sm:h-9 px-2 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 disabled:opacity-35 disabled:cursor-not-allowed text-white text-xs font-mono font-semibold inline-flex items-center justify-center gap-0.5 cursor-pointer select-none whitespace-nowrap"
            >
              <span>1f</span>
              <ChevronRight size={14} />
            </button>

            {/* Optional Custom Trim In / Out (defaults to untrimmed) */}
            <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-900 overflow-hidden h-10 sm:h-9 text-xs font-medium shrink-0">
              <button
                type="button"
                disabled={duration <= 0}
                onClick={handleSetTrimIn}
                title="Set trim start at current frame (Key I)"
                className={cn(
                  "px-2 h-full cursor-pointer transition-colors whitespace-nowrap disabled:opacity-35 disabled:cursor-not-allowed",
                  resolvedTrim.startSec > 0.05
                    ? "bg-zinc-800 text-white font-semibold"
                    : "text-zinc-300 hover:text-white",
                )}
              >
                In
              </button>
              <button
                type="button"
                disabled={duration <= 0}
                onClick={handleSetTrimOut}
                title="Set trim end at current frame (Key O)"
                className={cn(
                  "px-2 h-full border-l border-zinc-800 cursor-pointer transition-colors whitespace-nowrap disabled:opacity-35 disabled:cursor-not-allowed",
                  duration > 0 && resolvedTrim.endSec < duration - 0.05
                    ? "bg-zinc-800 text-white font-semibold"
                    : "text-zinc-300 hover:text-white",
                )}
              >
                Out
              </button>
              {hasAutoPadTargets && onAutoPadTrim && (
                <button
                  type="button"
                  onClick={onAutoPadTrim}
                  title="Auto-trim to 1.00s before TIME START and 1.00s after TIME STOP"
                  className="px-2 h-full border-l border-zinc-800 text-zinc-300 hover:text-white cursor-pointer whitespace-nowrap"
                >
                  Auto-Trim
                </button>
              )}
              {isTrimmed && (
                <button
                  type="button"
                  onClick={handleResetTrim}
                  title="Clear custom trim"
                  aria-label="Reset trim"
                  className="px-1.5 h-full border-l border-zinc-800 text-zinc-400 hover:text-white cursor-pointer inline-flex items-center justify-center"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {keyframes.length > 0 && (
              <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-900 overflow-hidden h-10 sm:h-9 text-xs font-medium shrink-0">
                <button
                  type="button"
                  onClick={() => jumpRelativeKeyframe(-1)}
                  title="Previous checkpoint ([)"
                  aria-label="Previous checkpoint"
                  className="px-2 h-full text-zinc-300 hover:text-white hover:bg-zinc-800 inline-flex items-center justify-center cursor-pointer"
                >
                  <SkipBack size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => jumpRelativeKeyframe(1)}
                  title="Next checkpoint (])"
                  aria-label="Next checkpoint"
                  className="px-2 h-full text-zinc-300 hover:text-white hover:bg-zinc-800 border-l border-zinc-800 inline-flex items-center justify-center cursor-pointer"
                >
                  <SkipForward size={13} />
                </button>
              </div>
            )}
          </div>

          {/* Unified Speed Cycler + Mute (matching Stopwatch & Compare) */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setPlaybackRate(cycleVideoLabSpeedRate)}
              title="Cycle speed (Key S)"
              className="min-w-[40px] h-10 sm:h-9 px-2 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-xs font-mono tabular-nums text-zinc-200 hover:text-white cursor-pointer whitespace-nowrap"
            >
              {playbackRate}x
            </button>

            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              aria-label={isMuted ? "Unmute audio" : "Mute audio"}
              title={isMuted ? "Unmute audio" : "Mute audio"}
              className="w-10 sm:w-9 h-10 sm:h-9 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-300 hover:text-white inline-flex items-center justify-center cursor-pointer shrink-0"
            >
              {isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
          </div>
        </div>
      </div>
    );
  },
);
