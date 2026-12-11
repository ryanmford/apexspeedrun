import React, { useCallback, useEffect, useRef } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Pause,
  Play,
  Scissors,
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
  handleAutoTrim: () => void;
  handleResetTrim: () => void;
  jumpRelativeKeyframe: (dir: -1 | 1) => void;
  isMuted: boolean;
  setIsMuted: React.Dispatch<React.SetStateAction<boolean>>;
  playbackRate: 0.5 | 1;
  setPlaybackRate: React.Dispatch<React.SetStateAction<0.5 | 1>>;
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
    handleAutoTrim,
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
      (delta: number, e: React.PointerEvent<HTMLButtonElement>) => {
        if (e.button !== 0) return;
        stopHoldStep();
        pointerHandledRef.current = true;
        stepFramesRef.current(delta);
        holdTimeoutRef.current = window.setTimeout(() => {
          holdIntervalRef.current = window.setInterval(() => {
            stepFramesRef.current(delta);
          }, 65);
        }, 250);
      },
      [stopHoldStep],
    );

    const handleStepClickFallback = useCallback((delta: number) => {
      if (pointerHandledRef.current) {
        pointerHandledRef.current = false;
        return;
      }
      // Keyboard Enter / Space activation fallback
      stepFramesRef.current(delta);
    }, []);

    return (
      <div className="bg-zinc-950 border-t border-zinc-800 px-3 sm:px-4 py-2.5 shrink-0 flex flex-col gap-2 text-zinc-100">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handlePlayPause}
            aria-label={isPlaying ? "Pause video" : "Play video"}
            className="w-10 h-10 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            {isPlaying ? (
              <Pause size={18} />
            ) : (
              <Play size={18} className="ml-0.5" />
            )}
          </button>

          <div className="flex-1 flex flex-col gap-1 min-w-0">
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
                  ? `Clip ${formatAnnotatorTimer(resolvedTrim.startSec)}–${formatAnnotatorTimer(resolvedTrim.endSec)} · Length ${formatAnnotatorTimer(qa.outputDurationSec)}`
                  : `Length ${formatAnnotatorTimer(qa.outputDurationSec)}`}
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
              className="relative flex items-center h-7 select-none"
            >
              {scrubberHoverTime && (
                <div
                  style={{ left: `${scrubberHoverTime.pct}%` }}
                  className="pointer-events-none absolute -top-6 -translate-x-1/2 px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-700 text-xs font-mono tabular-nums text-zinc-200 whitespace-nowrap z-30"
                >
                  {formatAnnotatorTimer(scrubberHoverTime.time)}
                </div>
              )}

              {/* Monochrome Active Trim Window Highlight (reserving Green/Yellow/Red strictly for course checkpoints) */}
              {duration > 0 && isTrimmed && (
                <div
                  style={{
                    left: `${trimInPct}%`,
                    width: `${Math.max(0, trimOutPct - trimInPct)}%`,
                  }}
                  className="pointer-events-none absolute bottom-1.5 h-1.5 bg-white/35 rounded-full z-[1]"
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
                    className="absolute bottom-0.5 -translate-x-1/2 w-1.5 h-4 rounded-sm bg-zinc-200 border border-black z-20 cursor-ew-resize"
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
                    className="absolute bottom-0.5 -translate-x-1/2 w-1.5 h-4 rounded-sm bg-zinc-200 border border-black z-20 cursor-ew-resize"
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
                className="w-full mt-2.5 h-1.5 cursor-pointer appearance-none bg-zinc-800 rounded-full [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:rounded-full relative z-10 text-base"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-900 overflow-hidden h-8 text-xs font-medium select-none">
              <button
                type="button"
                aria-label="Back 10 frames"
                title="Back 10 frames — hold to rewind (Shift+Left)"
                onPointerDown={(e) => startHoldStep(-10, e)}
                onPointerUp={stopHoldStep}
                onPointerLeave={stopHoldStep}
                onPointerCancel={stopHoldStep}
                onClick={() => handleStepClickFallback(-10)}
                className="px-2 h-full text-zinc-300 hover:text-white hover:bg-zinc-800 inline-flex items-center justify-center cursor-pointer"
              >
                <ChevronsLeft size={14} />
              </button>
              <button
                type="button"
                aria-label="Previous frame"
                title="Back 1 frame — hold to scrub smoothly (Left arrow)"
                onPointerDown={(e) => startHoldStep(-1, e)}
                onPointerUp={stopHoldStep}
                onPointerLeave={stopHoldStep}
                onPointerCancel={stopHoldStep}
                onClick={() => handleStepClickFallback(-1)}
                className="px-2.5 h-full text-zinc-300 hover:text-white hover:bg-zinc-800 border-l border-zinc-800 inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
              >
                <ChevronLeft size={13} />
                <span>Frame</span>
              </button>
              <button
                type="button"
                aria-label="Next frame"
                title="Forward 1 frame — hold to scrub smoothly (Right arrow)"
                onPointerDown={(e) => startHoldStep(1, e)}
                onPointerUp={stopHoldStep}
                onPointerLeave={stopHoldStep}
                onPointerCancel={stopHoldStep}
                onClick={() => handleStepClickFallback(1)}
                className="px-2.5 h-full text-zinc-300 hover:text-white hover:bg-zinc-800 border-l border-zinc-800 inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
              >
                <span>Frame</span>
                <ChevronRight size={13} />
              </button>
              <button
                type="button"
                aria-label="Forward 10 frames"
                title="Forward 10 frames — hold to fast-step (Shift+Right)"
                onPointerDown={(e) => startHoldStep(10, e)}
                onPointerUp={stopHoldStep}
                onPointerLeave={stopHoldStep}
                onPointerCancel={stopHoldStep}
                onClick={() => handleStepClickFallback(10)}
                className="px-2 h-full text-zinc-300 hover:text-white hover:bg-zinc-800 border-l border-zinc-800 inline-flex items-center justify-center cursor-pointer"
              >
                <ChevronsRight size={14} />
              </button>
            </div>

            <div className="flex items-center gap-1">
              <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-900 overflow-hidden h-8 text-xs font-medium">
                <button
                  type="button"
                  onClick={handleSetTrimIn}
                  title="Set clip start at current time (Key I)"
                  className={cn(
                    "px-2.5 h-full cursor-pointer transition-colors whitespace-nowrap",
                    resolvedTrim.startSec > 0.05
                      ? "bg-zinc-800 text-white font-semibold"
                      : "text-zinc-300 hover:text-white",
                  )}
                >
                  Trim start
                </button>
                <button
                  type="button"
                  onClick={handleSetTrimOut}
                  title="Set clip end at current time (Key O)"
                  className={cn(
                    "px-2.5 h-full border-l border-zinc-800 cursor-pointer transition-colors whitespace-nowrap",
                    duration > 0 && resolvedTrim.endSec < duration - 0.05
                      ? "bg-zinc-800 text-white font-semibold"
                      : "text-zinc-300 hover:text-white",
                  )}
                >
                  Trim end
                </button>
              </div>

              {keyframes.length > 0 && (
                <button
                  type="button"
                  onClick={handleAutoTrim}
                  title="Trim clip to 2.00s before first checkpoint and 2.00s after last checkpoint"
                  className="px-2.5 h-8 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-300 hover:text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Scissors size={12} />
                  <span className="hidden sm:inline">Auto-trim ±2s</span>
                </button>
              )}
              {isTrimmed && (
                <button
                  type="button"
                  onClick={handleResetTrim}
                  title="Reset trim to full clip"
                  aria-label="Reset trim"
                  className="px-2 h-8 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white text-xs cursor-pointer inline-flex items-center justify-center"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            {keyframes.length > 0 && (
              <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-900 overflow-hidden h-8 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => jumpRelativeKeyframe(-1)}
                  title="Previous checkpoint ([)"
                  aria-label="Previous checkpoint"
                  className="px-2.5 h-full text-zinc-300 hover:text-white hover:bg-zinc-800 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <SkipBack size={12} />
                  <span className="hidden sm:inline">Prev</span>
                </button>
                <button
                  type="button"
                  onClick={() => jumpRelativeKeyframe(1)}
                  title="Next checkpoint (])"
                  aria-label="Next checkpoint"
                  className="px-2.5 h-full text-zinc-300 hover:text-white hover:bg-zinc-800 border-l border-zinc-800 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <span className="hidden sm:inline">Next</span>
                  <SkipForward size={12} />
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              aria-label={isMuted ? "Unmute audio" : "Mute audio"}
              title={isMuted ? "Unmute audio" : "Mute audio"}
              className="w-8 h-8 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-300 hover:text-white inline-flex items-center justify-center cursor-pointer"
            >
              {isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>

            <div className="flex rounded-lg border border-zinc-800 bg-zinc-900 overflow-hidden h-8 text-xs font-mono tabular-nums">
              {([0.5, 1] as const).map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setPlaybackRate(spd)}
                  className={cn(
                    "px-2.5 h-full transition-colors cursor-pointer",
                    playbackRate === spd
                      ? "bg-white text-zinc-950 font-semibold"
                      : "text-zinc-400 hover:text-white",
                  )}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  },
);
