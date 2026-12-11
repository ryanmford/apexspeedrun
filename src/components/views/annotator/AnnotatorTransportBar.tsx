import React from "react";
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
  setFps: React.Dispatch<React.SetStateAction<24 | 30 | 60>>;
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
  handlePreviewCheckpointContext: () => void;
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
    setFps,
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
    handlePreviewCheckpointContext,
    isMuted,
    setIsMuted,
    playbackRate,
    setPlaybackRate,
  }: AnnotatorTransportBarProps) => {
    return (
      <div className="bg-zinc-950 border-t border-zinc-800 px-3 sm:px-4 py-2.5 shrink-0 flex flex-col gap-2.5 text-white">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handlePlayPause}
            aria-label={isPlaying ? "Pause video" : "Play video"}
            className="w-11 h-11 rounded-full bg-white text-zinc-950 hover:bg-zinc-200 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            {isPlaying ? (
              <Pause size={20} />
            ) : (
              <Play size={20} className="ml-0.5" />
            )}
          </button>

          <div className="flex-1 flex flex-col gap-1 min-w-0">
            <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums text-zinc-300">
              <span className="inline-flex items-center gap-2 min-w-0 truncate">
                <span>
                  {formatAnnotatorTimer(currentTime)}s · F
                  {Math.round(currentTime * fps)}
                </span>
                {sourceWidth > 0 && (
                  <span className="hidden sm:inline text-zinc-400">
                    · {sourceResTag} · {fps}fps
                  </span>
                )}
                {isTrimmed && (
                  <span className="hidden md:inline text-emerald-400">
                    · Trim {resolvedTrim.startSec.toFixed(2)}–
                    {resolvedTrim.endSec.toFixed(2)}s
                  </span>
                )}
              </span>
              <span className="text-zinc-400 shrink-0">
                Src {formatAnnotatorTimer(duration)}s · Out{" "}
                {formatAnnotatorTimer(qa.outputDurationSec)}s
              </span>
            </div>

            {/* Interactive Timeline Track */}
            <div
              ref={scrubberTrackRef}
              onPointerMove={(e) => {
                const res = clientXToTimelineSec(e.clientX);
                setScrubberHoverTime(res);
              }}
              onPointerLeave={() => setScrubberHoverTime(null)}
              className="relative flex items-center h-7 select-none"
            >
              {/* Hover timecode tooltip */}
              {scrubberHoverTime && (
                <div
                  style={{ left: `${scrubberHoverTime.pct}%` }}
                  className="pointer-events-none absolute -top-6 -translate-x-1/2 px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-[11px] font-mono tabular-nums text-zinc-200 whitespace-nowrap z-30"
                >
                  {formatAnnotatorTimer(scrubberHoverTime.time)}s · F
                  {Math.round(scrubberHoverTime.time * fps)}
                </div>
              )}

              {/* Active Trim Window Highlight */}
              {duration > 0 && isTrimmed && (
                <div
                  style={{
                    left: `${trimInPct}%`,
                    width: `${Math.max(0, trimOutPct - trimInPct)}%`,
                  }}
                  className="pointer-events-none absolute bottom-1.5 h-1.5 bg-emerald-500/50 rounded-full z-[1]"
                />
              )}

              {/* Draggable Trim In & Out Brackets */}
              {duration > 0 && isTrimmed && (
                <>
                  <button
                    type="button"
                    title={`Trim In (${resolvedTrim.startSec.toFixed(2)}s) — drag to adjust`}
                    aria-label="Drag trim start"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      pushHistory();
                      onStartDragTrim("in");
                    }}
                    style={{ left: `${trimInPct}%` }}
                    className="absolute bottom-0.5 -translate-x-1/2 w-2 h-4 rounded-sm bg-emerald-400 border border-black z-20 cursor-ew-resize"
                  />
                  <button
                    type="button"
                    title={`Trim Out (${resolvedTrim.endSec.toFixed(2)}s) — drag to adjust`}
                    aria-label="Drag trim end"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      pushHistory();
                      onStartDragTrim("out");
                    }}
                    style={{ left: `${trimOutPct}%` }}
                    className="absolute bottom-0.5 -translate-x-1/2 w-2 h-4 rounded-sm bg-emerald-400 border border-black z-20 cursor-ew-resize"
                  />
                </>
              )}

              {/* Draggable Checkpoint Markers */}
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
                      title={`${kf.label} (${kf.time.toFixed(2)}s) — click to jump, drag to re-time`}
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
                className="w-full mt-2.5 h-1.5 cursor-pointer appearance-none bg-zinc-700 rounded-full [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:rounded-full relative z-10 text-base"
              />
            </div>
          </div>
        </div>

        {/* Frame Step, Trim, Prev/Next CP Jump, Context Preview, Speed, Mute & FPS */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => stepFrames(-10)}
              title="Back 10 frames (Shift+Left)"
              className="px-2 min-h-[34px] rounded-md border border-zinc-800 hover:border-zinc-600 text-xs font-mono inline-flex items-center gap-0.5 cursor-pointer"
            >
              <ChevronsLeft size={13} /> 10F
            </button>
            <button
              type="button"
              onClick={() => stepFrames(-1)}
              title="Back 1 frame (Left Arrow)"
              className="px-2 min-h-[34px] rounded-md border border-zinc-800 hover:border-zinc-600 text-xs font-mono inline-flex items-center gap-0.5 cursor-pointer"
            >
              <ChevronLeft size={13} /> 1F
            </button>
            <button
              type="button"
              onClick={() => stepFrames(1)}
              title="Forward 1 frame (Right Arrow)"
              className="px-2 min-h-[34px] rounded-md border border-zinc-800 hover:border-zinc-600 text-xs font-mono inline-flex items-center gap-0.5 cursor-pointer"
            >
              1F <ChevronRight size={13} />
            </button>
            <button
              type="button"
              onClick={() => stepFrames(10)}
              title="Forward 10 frames (Shift+Right)"
              className="px-2 min-h-[34px] rounded-md border border-zinc-800 hover:border-zinc-600 text-xs font-mono inline-flex items-center gap-0.5 cursor-pointer"
            >
              10F <ChevronsRight size={13} />
            </button>

            {/* In / Out / Auto-Trim Controls */}
            <div className="flex items-center gap-1 ml-1 pl-1.5 border-l border-zinc-800">
              <button
                type="button"
                onClick={handleSetTrimIn}
                title="Set clip start In point at playhead (Key I)"
                className={cn(
                  "px-2 min-h-[34px] rounded-md border text-xs font-mono cursor-pointer whitespace-nowrap",
                  resolvedTrim.startSec > 0.05
                    ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-300 font-bold"
                    : "border-zinc-800 text-zinc-300 hover:border-zinc-600",
                )}
              >
                In
              </button>
              <button
                type="button"
                onClick={handleSetTrimOut}
                title="Set clip end Out point at playhead (Key O)"
                className={cn(
                  "px-2 min-h-[34px] rounded-md border text-xs font-mono cursor-pointer whitespace-nowrap",
                  duration > 0 && resolvedTrim.endSec < duration - 0.05
                    ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-300 font-bold"
                    : "border-zinc-800 text-zinc-300 hover:border-zinc-600",
                )}
              >
                Out
              </button>
              {keyframes.length > 0 && (
                <button
                  type="button"
                  onClick={handleAutoTrim}
                  title="Auto-trim clip to 2.00s before first freeze frame and 2.00s after last freeze frame"
                  className="px-2 min-h-[34px] rounded-md border border-zinc-800 hover:border-emerald-500/50 hover:text-emerald-300 text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Scissors size={12} />
                  <span className="hidden sm:inline">Auto-Trim ±2s</span>
                </button>
              )}
              {isTrimmed && (
                <button
                  type="button"
                  onClick={handleResetTrim}
                  title="Reset clip trim to full duration"
                  className="px-1.5 min-h-[34px] rounded-md border border-zinc-800 text-zinc-400 hover:text-white text-xs cursor-pointer"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {keyframes.length > 0 && (
              <div className="flex items-center gap-1 ml-1 pl-1.5 border-l border-zinc-800">
                <button
                  type="button"
                  onClick={() => jumpRelativeKeyframe(-1)}
                  title="Previous freeze frame ([)"
                  aria-label="Previous freeze frame"
                  className="px-2 min-h-[34px] rounded-md border border-zinc-800 hover:border-zinc-600 text-xs font-mono inline-flex items-center gap-1 cursor-pointer"
                >
                  <SkipBack size={12} />
                  <span className="hidden sm:inline">Prev</span>
                </button>
                <button
                  type="button"
                  onClick={() => jumpRelativeKeyframe(1)}
                  title="Next freeze frame (])"
                  aria-label="Next freeze frame"
                  className="px-2 min-h-[34px] rounded-md border border-zinc-800 hover:border-zinc-600 text-xs font-mono inline-flex items-center gap-1 cursor-pointer"
                >
                  <span className="hidden sm:inline">Next</span>
                  <SkipForward size={12} />
                </button>
                <button
                  type="button"
                  onClick={handlePreviewCheckpointContext}
                  title="Play from 1.00s before selected checkpoint (Key P or Shift+Space)"
                  className="px-2 min-h-[34px] rounded-md border border-zinc-800 hover:border-zinc-600 text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Play size={11} />
                  <span className="hidden sm:inline">Preview</span>
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              aria-label={isMuted ? "Unmute preview" : "Mute preview"}
              className="p-2 min-h-[34px] min-w-[34px] rounded-md border border-zinc-800 hover:border-zinc-600 inline-flex items-center justify-center cursor-pointer"
              title={isMuted ? "Unmute preview" : "Mute preview"}
            >
              {isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>

            <div className="flex rounded-md border border-zinc-800 overflow-hidden text-xs font-mono">
              {([0.5, 1] as const).map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setPlaybackRate(spd)}
                  className={cn(
                    "px-2 min-h-[34px] transition-colors cursor-pointer",
                    playbackRate === spd
                      ? "bg-white text-zinc-950 font-bold"
                      : "text-zinc-400 hover:text-white",
                  )}
                >
                  {spd}x
                </button>
              ))}
            </div>

            <div
              className="flex items-center rounded-md border border-zinc-800 overflow-hidden text-xs font-mono"
              title="Timeline & export frame rate (FPS)"
            >
              {([24, 30, 60] as const).map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => setFps(rate)}
                  className={cn(
                    "px-2 min-h-[34px] transition-colors cursor-pointer",
                    fps === rate
                      ? "bg-white text-zinc-950 font-bold"
                      : "text-zinc-400 hover:text-white",
                  )}
                >
                  {rate}
                </button>
              ))}
              <span className="px-1.5 text-[10px] uppercase tracking-wider text-zinc-400 select-none">
                fps
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  },
);
