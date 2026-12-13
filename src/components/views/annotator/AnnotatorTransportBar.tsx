import React, { useCallback, useEffect, useRef } from "react";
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
  keyframes: AnnotatorKeyframe[];
  selectedKeyframeId: string | null;
  seekToTime: (time: number, pauseIfPlaying?: boolean) => void;
  stepFrames: (delta: number) => void;
  handleSetTrimIn: () => void;
  handleSetTrimOut: () => void;
  handleResetTrim: () => void;
  jumpRelativeKeyframe: (dir: -1 | 1) => void;
  isMuted: boolean;
  setIsMuted: React.Dispatch<React.SetStateAction<boolean>>;
  playbackRate: 0.25 | 0.5 | 1 | 1.5;
  setPlaybackRate: React.Dispatch<React.SetStateAction<0.25 | 0.5 | 1 | 1.5>>;
}

function cycleAnnotatorSpeed(
  curr: 0.25 | 0.5 | 1 | 1.5,
): 0.25 | 0.5 | 1 | 1.5 {
  if (curr === 1) return 0.5;
  if (curr === 0.5) return 0.25;
  if (curr === 0.25) return 1.5;
  return 1;
}

export const AnnotatorTransportBar = React.memo(
  ({
    scrubberTrackRef,
    isPlaying,
    handlePlayPause,
    currentTime,
    duration,
    fps,
    sourceWidth,
    sourceResTag,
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
    keyframes,
    selectedKeyframeId,
    seekToTime,
    stepFrames,
    handleSetTrimIn,
    handleSetTrimOut,
    handleResetTrim,
    jumpRelativeKeyframe,
    isMuted,
    setIsMuted,
    playbackRate,
    setPlaybackRate,
  }: AnnotatorTransportBarProps) => {
    const stepFramesRef = useRef(stepFrames);
    stepFramesRef.current = stepFrames;

    const holdTimeoutRef = useRef<number | null>(null);
    const holdIntervalRef = useRef<number | null>(null);
    const holdStartedAtRef = useRef<number>(0);
    const pointerHandledRef = useRef(false);

    const stopHoldStep = useCallback(() => {
      if (holdTimeoutRef.current !== null) {
        window.clearTimeout(holdTimeoutRef.current);
        holdTimeoutRef.current = null;
      }
      if (holdIntervalRef.current !== null) {
        window.clearInterval(holdIntervalRef.current);
        holdIntervalRef.current = null;
      }
    }, []);

    useEffect(() => stopHoldStep, [stopHoldStep]);

    const startHoldStep = useCallback(
      (dir: -1 | 1, e: React.PointerEvent<HTMLButtonElement>) => {
        if (e.button !== 0) return;
        stopHoldStep();
        pointerHandledRef.current = true;
        holdStartedAtRef.current = performance.now();
        stepFramesRef.current(dir);
        holdTimeoutRef.current = window.setTimeout(() => {
          holdIntervalRef.current = window.setInterval(() => {
            const heldMs = performance.now() - holdStartedAtRef.current;
            const mult = heldMs > 1200 ? 3 : 1;
            stepFramesRef.current(dir * mult);
          }, 55);
        }, 260);
      },
      [stopHoldStep],
    );

    const handleStepClickFallback = useCallback((delta: number) => {
      if (pointerHandledRef.current) {
        pointerHandledRef.current = false;
        return;
      }
      stepFramesRef.current(delta);
    }, []);

    return (
      <div className="bg-zinc-950 border-t border-zinc-800 px-3 sm:px-4 py-2 shrink-0 flex flex-col gap-1.5 text-zinc-100">
        {/* Compact Timeline Scrubber Row */}
        <div className="flex flex-col gap-0.5 min-w-0">
          <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums text-zinc-300">
            <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
              <span className="text-zinc-100">
                {formatAnnotatorTimer(currentTime)}
              </span>
              <span className="text-zinc-500">/</span>
              <span className="text-zinc-400">
                {formatAnnotatorTimer(duration)}
              </span>
              {sourceWidth > 0 && (
                <span className="hidden sm:inline text-zinc-500">
                  · {sourceResTag} · {fps}fps
                </span>
              )}
            </span>
            <span className="text-zinc-400 shrink-0">
              {isTrimmed
                ? `${formatAnnotatorTimer(resolvedTrim.startSec)}–${formatAnnotatorTimer(resolvedTrim.endSec)} · ${formatAnnotatorTimer(qa.outputDurationSec)}`
                : formatAnnotatorTimer(qa.outputDurationSec)}
            </span>
          </div>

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
              const res = clientXToTimelineSec(e.clientX);
              setScrubberHoverTime(res);
            }}
            onPointerLeave={() => setScrubberHoverTime(null)}
            className="relative flex items-center h-6 select-none"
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
                className="pointer-events-none absolute bottom-1 h-1.5 bg-white/35 rounded-full z-[1]"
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
                  className="absolute bottom-0 -translate-x-1/2 w-1.5 h-3.5 rounded-sm bg-zinc-200 border border-black z-20 cursor-ew-resize"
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
                  className="absolute bottom-0 -translate-x-1/2 w-1.5 h-3.5 rounded-sm bg-zinc-200 border border-black z-20 cursor-ew-resize"
                />
              </>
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
                      "absolute top-0 -translate-x-1/2 w-2.5 h-2.5 rounded-sm z-20 border border-black transition-transform hover:scale-125 cursor-ew-resize",
                      isSel && "ring-2 ring-white scale-125",
                    )}
                  />
                );
              })}

            <input
              type="range"
              aria-label="Video timeline scrubber"
              min={0}
              max={duration || 0}
              step={Number((1 / fps).toFixed(4))}
              value={currentTime}
              onChange={(e) => seekToTime(parseFloat(e.target.value), true)}
              className="w-full mt-2 h-1.5 cursor-pointer appearance-none bg-zinc-800 rounded-full [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:rounded-full relative z-10 text-base"
            />
          </div>
        </div>

        {/* Strictly Single-Line Unified 1f Transport Row (zero multi-row wrapping on mobile) */}
        <div className="flex items-center justify-between gap-1.5 overflow-x-auto no-scrollbar flex-nowrap">
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              aria-label="Previous frame"
              title="Back 1 frame — hold to scrub (Left arrow)"
              onPointerDown={(e) => startHoldStep(-1, e)}
              onPointerUp={stopHoldStep}
              onPointerLeave={stopHoldStep}
              onPointerCancel={stopHoldStep}
              onClick={() => handleStepClickFallback(-1)}
              className="min-w-[48px] h-9 px-2.5 rounded-xl border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-white text-xs font-mono font-semibold inline-flex items-center justify-center gap-0.5 cursor-pointer select-none whitespace-nowrap"
            >
              <ChevronLeft size={14} />
              <span>1f</span>
            </button>

            <button
              type="button"
              onClick={handlePlayPause}
              aria-label={isPlaying ? "Pause video" : "Play video"}
              title="Play / Pause (Space)"
              className="min-w-[48px] h-9 px-3.5 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              {isPlaying ? (
                <Pause size={16} />
              ) : (
                <Play size={16} className="ml-0.5" />
              )}
            </button>

            <button
              type="button"
              aria-label="Next frame"
              title="Forward 1 frame — hold to scrub (Right arrow)"
              onPointerDown={(e) => startHoldStep(1, e)}
              onPointerUp={stopHoldStep}
              onPointerLeave={stopHoldStep}
              onPointerCancel={stopHoldStep}
              onClick={() => handleStepClickFallback(1)}
              className="min-w-[48px] h-9 px-2.5 rounded-xl border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-white text-xs font-mono font-semibold inline-flex items-center justify-center gap-0.5 cursor-pointer select-none whitespace-nowrap"
            >
              <span>1f</span>
              <ChevronRight size={14} />
            </button>

            {/* Optional Custom Trim In / Out (defaults to untrimmed) */}
            <div className="flex items-center rounded-xl border border-zinc-800 bg-zinc-900 overflow-hidden h-9 text-xs font-medium shrink-0">
              <button
                type="button"
                onClick={handleSetTrimIn}
                title="Set trim start at current frame (Key I)"
                className={cn(
                  "px-2.5 h-full cursor-pointer transition-colors whitespace-nowrap",
                  resolvedTrim.startSec > 0.05
                    ? "bg-zinc-800 text-white font-semibold"
                    : "text-zinc-300 hover:text-white",
                )}
              >
                In
              </button>
              <button
                type="button"
                onClick={handleSetTrimOut}
                title="Set trim end at current frame (Key O)"
                className={cn(
                  "px-2.5 h-full border-l border-zinc-800 cursor-pointer transition-colors whitespace-nowrap",
                  duration > 0 && resolvedTrim.endSec < duration - 0.05
                    ? "bg-zinc-800 text-white font-semibold"
                    : "text-zinc-300 hover:text-white",
                )}
              >
                Out
              </button>
              {isTrimmed && (
                <button
                  type="button"
                  onClick={handleResetTrim}
                  title="Clear custom trim"
                  aria-label="Reset trim"
                  className="px-2 h-full border-l border-zinc-800 text-zinc-400 hover:text-white cursor-pointer inline-flex items-center justify-center"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {keyframes.length > 0 && (
              <div className="hidden sm:flex items-center rounded-xl border border-zinc-800 bg-zinc-900 overflow-hidden h-9 text-xs font-medium shrink-0">
                <button
                  type="button"
                  onClick={() => jumpRelativeKeyframe(-1)}
                  title="Previous checkpoint ([)"
                  aria-label="Previous checkpoint"
                  className="px-2.5 h-full text-zinc-300 hover:text-white hover:bg-zinc-800 inline-flex items-center justify-center cursor-pointer"
                >
                  <SkipBack size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => jumpRelativeKeyframe(1)}
                  title="Next checkpoint (])"
                  aria-label="Next checkpoint"
                  className="px-2.5 h-full text-zinc-300 hover:text-white hover:bg-zinc-800 border-l border-zinc-800 inline-flex items-center justify-center cursor-pointer"
                >
                  <SkipForward size={13} />
                </button>
              </div>
            )}
          </div>

          {/* Unified Speed Cycler + Mute (matching Stopwatch & Compare) */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setPlaybackRate(cycleAnnotatorSpeed)}
              title="Cycle speed (Key S)"
              className="min-w-[44px] h-9 px-2.5 rounded-xl border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-xs font-mono tabular-nums text-zinc-200 hover:text-white cursor-pointer whitespace-nowrap"
            >
              {playbackRate}x
            </button>

            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              aria-label={isMuted ? "Unmute audio" : "Mute audio"}
              title={isMuted ? "Unmute audio" : "Mute audio"}
              className="w-9 h-9 rounded-xl border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-300 hover:text-white inline-flex items-center justify-center cursor-pointer shrink-0"
            >
              {isMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>
          </div>
        </div>
      </div>
    );
  },
);
