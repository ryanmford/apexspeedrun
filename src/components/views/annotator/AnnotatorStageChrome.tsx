import React from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Hand,
  ScanSearch,
  Upload,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { cn } from "../../../lib/asr-utils";
import type { AnnotatorProjectV2, Point2D } from "../../../lib/annotator-utils";
import type { VideoLabSharedClip } from "../../../lib/video-lab-export";
import type { ZoomLevel } from "./AnnotatorStageToolbar";

export function AnnotatorEmptyStageOverlay(props: {
  videoSrc: string | null;
  videoError: string | null;
  isDraggingFile: boolean;
  dropzoneHint: string;
  handleFileInputChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  sessionClip?: VideoLabSharedClip | null;
  onUseSessionClip: () => void;
  keyframesCount: number;
  courseName: string;
  savedDraftAvailable: AnnotatorProjectV2 | null;
  handleDismissDraft: () => void;
}) {
  const {
    videoSrc,
    videoError,
    isDraggingFile,
    dropzoneHint,
    handleFileInputChange,
    sessionClip,
    onUseSessionClip,
    keyframesCount,
    courseName,
    savedDraftAvailable,
    handleDismissDraft,
  } = props;

  return (
    <>
      {!videoSrc && (
        <div className="absolute inset-0 p-2.5 sm:p-4 flex flex-col items-center justify-center gap-2.5 select-none">
          <label
            className={cn(
              "group w-full flex-1 min-h-[120px] rounded-xl border border-dashed flex flex-col items-center justify-center gap-2 p-4 text-center transition-colors cursor-pointer",
              "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-white",
              isDraggingFile
                ? "border-white bg-zinc-900/80"
                : "border-zinc-800 bg-zinc-950/60 hover:border-zinc-600 hover:bg-zinc-900/40",
            )}
          >
            <input
              type="file"
              accept="video/mp4,video/quicktime,video/webm,video/*"
              className="sr-only"
              onChange={handleFileInputChange}
            />
            <span className="w-10 h-10 rounded-xl border border-zinc-800 bg-zinc-900 group-hover:border-zinc-600 text-zinc-200 group-hover:text-white inline-flex items-center justify-center transition-colors">
              <Upload size={18} />
            </span>
            <span className="text-sm font-semibold text-white">Add video</span>
            <span className="text-xs text-zinc-500 group-hover:text-zinc-300 transition-colors">
              {dropzoneHint}
            </span>
          </label>

          {sessionClip?.file && (
            <button
              type="button"
              onClick={onUseSessionClip}
              className="min-h-[38px] px-3.5 rounded-xl border border-zinc-800 bg-zinc-900/80 hover:border-zinc-600 text-xs font-medium text-zinc-200 hover:text-white inline-flex items-center gap-2 transition-colors min-w-0 overflow-hidden max-w-full cursor-pointer shrink-0"
            >
              <span className="truncate">Use {sessionClip.filename}</span>
            </button>
          )}

          {keyframesCount > 0 && (
            <div className="w-full max-w-lg flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-lg border border-zinc-700 bg-zinc-900/90 text-xs text-zinc-200 text-left shrink-0">
              <span className="min-w-0 truncate">
                Proposal ready:{" "}
                <strong className="font-semibold text-white">
                  {courseName.trim() || `${keyframesCount} checkpoints`}
                </strong>{" "}
                ({keyframesCount} checkpoints) — add matching video clip above
              </span>
            </div>
          )}

          {savedDraftAvailable && keyframesCount === 0 && (
            <div className="w-full max-w-lg flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-lg border border-zinc-800 bg-zinc-900/80 text-xs text-zinc-300 text-left shrink-0">
              <span className="min-w-0 truncate">
                Saved draft:{" "}
                <strong className="font-semibold text-white">
                  {savedDraftAvailable.courseName ||
                    savedDraftAvailable.sourceFilename}
                </strong>{" "}
                ({savedDraftAvailable.keyframes.length} checkpoints)
              </span>
              <button
                type="button"
                onClick={handleDismissDraft}
                className="px-2.5 h-7 rounded-lg border border-zinc-700 text-zinc-400 hover:text-white cursor-pointer shrink-0"
              >
                Discard
              </button>
            </div>
          )}
        </div>
      )}

      {videoError && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/90 p-6 text-center text-white">
          <AlertTriangle size={26} className="text-red-400" />
          <p className="text-sm font-semibold text-red-300">
            Unable to decode this video file
          </p>
          <p className="text-xs text-zinc-300 max-w-md leading-relaxed">
            {videoError}
          </p>
          <p className="text-xs text-zinc-400 max-w-md">
            iPhone HEVC (.MOV) tip: open this page in Safari on Mac/iPhone, or
            re-export the clip as H.264 MP4.
          </p>
        </div>
      )}
    </>
  );
}

export function AnnotatorStageHudBadges(props: {
  videoSrc: string | null;
  isPlaying: boolean;
  activeFreezeLabel: string | null;
  drawingActive: boolean;
  eraserActive: boolean;
  cursorPoint: Point2D | null;
  zoom: ZoomLevel;
  loupeEnabled: boolean;
  setLoupeEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  panMode: boolean;
  setPanMode: React.Dispatch<React.SetStateAction<boolean>>;
  stepZoom: (dir: -1 | 1) => void;
  changeZoom: (nextZoom: ZoomLevel) => void;
  toastMessage: string | null;
  hasMp4Result: boolean;
  isAlreadySubmittedCourse?: boolean;
  onSetCourseFromAnnotator: () => void;
}) {
  const {
    videoSrc,
    isPlaying,
    activeFreezeLabel,
    drawingActive,
    eraserActive,
    cursorPoint,
    zoom,
    loupeEnabled,
    setLoupeEnabled,
    panMode,
    setPanMode,
    stepZoom,
    changeZoom,
    toastMessage,
    hasMp4Result,
    isAlreadySubmittedCourse = false,
    onSetCourseFromAnnotator,
  } = props;

  return (
    <>
      {videoSrc && !isPlaying && !activeFreezeLabel && (
        <div
          className={cn(
            "absolute top-2 right-2 z-20 flex items-center gap-1 transition-opacity",
            (drawingActive || eraserActive) &&
              cursorPoint &&
              cursorPoint.x > 0.65 &&
              cursorPoint.y < 0.22 &&
              "opacity-20 pointer-events-none",
          )}
        >
          {zoom === 1 ? (
            <button
              type="button"
              aria-label="Toggle 3x corner magnifier"
              onClick={() => setLoupeEnabled((v) => !v)}
              title="3× corner magnifier while placing points (Key G)"
              className={cn(
                "inline-flex items-center justify-center w-7 h-7 rounded-lg border text-xs transition-colors cursor-pointer shadow-md",
                loupeEnabled
                  ? "border-white bg-zinc-800 text-white"
                  : "border-zinc-700/80 bg-zinc-950/85 text-zinc-300 hover:text-white hover:border-zinc-500",
              )}
            >
              <ScanSearch size={13} />
            </button>
          ) : (
            <button
              type="button"
              aria-label="Toggle pan mode"
              onClick={() => setPanMode((v) => !v)}
              title="Pan zoomed video (or hold Alt + drag)"
              className={cn(
                "inline-flex items-center justify-center w-7 h-7 rounded-lg border text-xs transition-colors cursor-pointer shadow-md",
                panMode
                  ? "bg-white text-zinc-950 border-white font-semibold"
                  : "border-zinc-700/80 bg-zinc-950/85 text-zinc-200 hover:border-zinc-500",
              )}
            >
              <Hand size={13} />
            </button>
          )}

          <div className="flex items-center h-7 rounded-lg border border-zinc-700/80 bg-zinc-950/85 text-zinc-200 overflow-hidden shadow-md">
            <button
              type="button"
              aria-label="Zoom out"
              disabled={zoom === 1}
              onClick={() => stepZoom(-1)}
              title="Zoom out (-)"
              className="px-1.5 h-full hover:bg-zinc-800 disabled:opacity-30 cursor-pointer inline-flex items-center"
            >
              <ZoomOut size={12} />
            </button>
            <button
              type="button"
              onClick={() => changeZoom(1)}
              title="Fit video to screen (0)"
              className="px-1.5 h-full text-[11px] font-mono tabular-nums hover:bg-zinc-800 cursor-pointer"
            >
              {zoom === 1 ? "Fit" : `${zoom}x`}
            </button>
            <button
              type="button"
              aria-label="Zoom in"
              disabled={zoom === 4}
              onClick={() => stepZoom(1)}
              title="Zoom in (+ or Ctrl+scroll)"
              className="px-1.5 h-full hover:bg-zinc-800 disabled:opacity-30 cursor-pointer inline-flex items-center"
            >
              <ZoomIn size={12} />
            </button>
          </div>
        </div>
      )}

      {videoSrc && activeFreezeLabel && (
        <div className="pointer-events-none absolute top-3 right-3 z-10 px-2.5 py-1.5 rounded-lg bg-zinc-950/90 border border-white/25 text-zinc-100 text-xs font-mono font-semibold tabular-nums">
          {activeFreezeLabel}
        </div>
      )}

      {toastMessage && (
        <div className="absolute top-3 left-3 z-30 px-3 py-2 rounded-lg bg-zinc-950/95 border border-zinc-700 text-zinc-100 text-xs font-medium shadow-lg inline-flex items-center gap-2">
          <span className="pointer-events-none">{toastMessage}</span>
          {hasMp4Result && !isAlreadySubmittedCourse && (
            <button
              type="button"
              onClick={onSetCourseFromAnnotator}
              className="pointer-events-auto pl-2 border-l border-zinc-700 text-emerald-300 hover:text-white font-semibold inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
            >
              <span>Set Course</span>
              <ArrowUpRight size={12} />
            </button>
          )}
        </div>
      )}
    </>
  );
}
