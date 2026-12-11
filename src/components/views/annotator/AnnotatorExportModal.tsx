import React from "react";
import {
  ArrowRight,
  ChevronDown,
  Download,
  FileJson,
  Image as ImageIcon,
  RotateCcw,
  Upload,
  X,
} from "lucide-react";
import { cn } from "../../../lib/asr-utils";
import type { RulesQaSummary } from "../../../lib/annotator-utils";
import {
  type ExportMaxDimension,
  type ExportQualityPreset,
  type Mp4ExportProgress,
  type Mp4ExportResult,
  estimateMp4SizeMb,
} from "../../../lib/annotator-export";

export interface AnnotatorExportModalProps {
  exportTargetTag: string;
  courseName: string;
  videoFilename: string;
  keyframesCount: number;
  qa: RulesQaSummary;
  isTrimmed: boolean;
  webCodecsSupported: boolean;
  isSourceAbove1080p: boolean;
  sourceResTag: string;
  sourceWidth: number;
  sourceHeight: number;
  exportMaxDim: ExportMaxDimension;
  setExportMaxDim: React.Dispatch<React.SetStateAction<ExportMaxDimension>>;
  exportQuality: ExportQualityPreset;
  setExportQuality: React.Dispatch<React.SetStateAction<ExportQualityPreset>>;
  exportIncludeAudio: boolean;
  setExportIncludeAudio: React.Dispatch<React.SetStateAction<boolean>>;
  freezeSfx: boolean;
  setFreezeSfx: React.Dispatch<React.SetStateAction<boolean>>;
  fps: 24 | 30 | 60;
  mp4Progress: Mp4ExportProgress | null;
  mp4Error: string | null;
  mp4Result: { result: Mp4ExportResult; url: string } | null;
  onClearMp4Result: () => void;
  missingCoursesCount: number;
  onNextMissingAfterExport: () => void;
  showMoreExportOptions: boolean;
  setShowMoreExportOptions: React.Dispatch<React.SetStateAction<boolean>>;
  isExportingCover: boolean;
  isExportingGuide: boolean;
  onClose: () => void;
  onStartMp4Export: () => Promise<void>;
  onCancelMp4Export: () => void;
  onExportCoverPng: () => Promise<void>;
  onExportGuideSheet: () => Promise<void>;
  onExportProjectJson: () => void;
  onTriggerLoadJson: () => void;
}

export const AnnotatorExportModal = React.memo(
  ({
    exportTargetTag,
    courseName,
    videoFilename,
    keyframesCount,
    qa,
    isTrimmed,
    webCodecsSupported,
    isSourceAbove1080p,
    sourceResTag,
    sourceWidth,
    sourceHeight,
    exportMaxDim,
    setExportMaxDim,
    exportQuality,
    setExportQuality,
    exportIncludeAudio,
    setExportIncludeAudio,
    freezeSfx,
    setFreezeSfx,
    fps,
    mp4Progress,
    mp4Error,
    mp4Result,
    onClearMp4Result,
    missingCoursesCount,
    onNextMissingAfterExport,
    showMoreExportOptions,
    setShowMoreExportOptions,
    isExportingCover,
    isExportingGuide,
    onClose,
    onStartMp4Export,
    onCancelMp4Export,
    onExportCoverPng,
    onExportGuideSheet,
    onExportProjectJson,
    onTriggerLoadJson,
  }: AnnotatorExportModalProps) => {
    const standardMb = estimateMp4SizeMb(
      sourceWidth,
      sourceHeight,
      exportMaxDim,
      fps,
      qa.outputDurationSec,
      "standard",
    );
    const masterMb = estimateMp4SizeMb(
      sourceWidth,
      sourceHeight,
      exportMaxDim,
      fps,
      qa.outputDurationSec,
      "master",
    );

    const isFinished = Boolean(mp4Result && !mp4Progress);

    return (
      <div
        className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center p-4"
        onClick={() => {
          if (!mp4Progress) onClose();
        }}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-lg max-h-[90dvh] overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 text-zinc-100 shadow-2xl flex flex-col"
        >
          {/* Pinned Non-Scrolling Header */}
          <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between shrink-0 bg-zinc-950">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
                {isFinished
                  ? "Rules video ready"
                  : `Export ${exportTargetTag} rules video`}
              </h2>
              <p className="text-xs mt-0.5 font-mono tabular-nums text-zinc-400 truncate">
                {courseName.trim() || videoFilename} · {keyframesCount}{" "}
                checkpoints · {qa.outputDurationSec.toFixed(2)}
                {isTrimmed ? " (trimmed)" : ""}
              </p>
            </div>
            <button
              type="button"
              disabled={Boolean(mp4Progress)}
              onClick={onClose}
              aria-label="Close export modal"
              className="w-8 h-8 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 disabled:opacity-30 inline-flex items-center justify-center cursor-pointer shrink-0"
            >
              <X size={16} />
            </button>
          </div>

          {/* Independently Scrollable Modal Body */}
          <div className="p-5 overflow-y-auto flex-1 flex flex-col gap-4">
            {!webCodecsSupported && (
              <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200">
                Hardware MP4 export requires Chrome, Edge, or Safari 16.4+.
              </div>
            )}

            {isFinished && mp4Result ? (
              <div className="flex flex-col gap-3.5">
                {mp4Result.result.didFallbackTo1080p && (
                  <div className="p-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200">
                    Your browser rejected 4K H.264 Level 5.2 encoding and
                    exported at 1080p instead.
                  </div>
                )}

                <video
                  src={mp4Result.url}
                  controls
                  playsInline
                  className="w-full max-h-[38dvh] object-contain rounded-lg bg-black border border-zinc-800"
                />

                <p className="text-xs font-mono tabular-nums text-zinc-400">
                  {mp4Result.result.width}×{mp4Result.result.height} ·{" "}
                  {mp4Result.result.fps}fps ·{" "}
                  {mp4Result.result.durationSec.toFixed(2)} ·{" "}
                  {(mp4Result.result.blob.size / (1024 * 1024)).toFixed(2)} MB ·
                  rendered in {mp4Result.result.renderTimeSec.toFixed(2)}s
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={mp4Result.url}
                    download={mp4Result.result.filename}
                    className="flex-1 min-w-[160px] h-10 px-4 rounded-lg bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <Download size={14} />
                    <span>Download MP4</span>
                  </a>

                  {missingCoursesCount > 0 && (
                    <button
                      type="button"
                      onClick={onNextMissingAfterExport}
                      className="h-10 px-3.5 rounded-lg border border-zinc-700 bg-zinc-900 hover:border-zinc-500 text-zinc-100 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <span>Next missing course</span>
                      <ArrowRight size={13} />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onClearMp4Result}
                  className="self-start inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
                >
                  <RotateCcw size={12} />
                  <span>Change settings &amp; re-render</span>
                </button>
              </div>
            ) : (
              <>
                {(!qa.hasStartBlock ||
                  !qa.hasStopBlock ||
                  qa.checkpointMismatch ||
                  qa.outsideTrimCount > 0) && (
                  <div className="p-3 rounded-lg border border-zinc-800 bg-zinc-900 text-xs text-zinc-300 leading-relaxed">
                    <span className="font-semibold text-amber-300">
                      Pre-flight check:{" "}
                    </span>
                    {[
                      !qa.hasStartBlock ? "No TIME START marked" : null,
                      !qa.hasStopBlock ? "No TIME STOP marked" : null,
                      qa.checkpointMismatch && qa.expectedCheckpoints
                        ? `${qa.checkpointCount} of ${qa.expectedCheckpoints} expected checkpoints marked`
                        : null,
                      qa.outsideTrimCount > 0
                        ? `${qa.outsideTrimCount} checkpoint(s) outside trim window`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    . You can still export as-is.
                  </div>
                )}

                {/* File Size / Bitrate Preset, Resolution & Audio */}
                <div className="flex flex-col gap-3 text-xs">
                  <div className="flex flex-col gap-1.5">
                    <span className="text-zinc-400 font-medium">
                      Quality &amp; file size
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={Boolean(mp4Progress)}
                        onClick={() => setExportQuality("standard")}
                        className={cn(
                          "px-3 py-2.5 rounded-lg border text-left transition-colors cursor-pointer flex flex-col gap-0.5",
                          exportQuality === "standard"
                            ? "border-white bg-zinc-900 text-white"
                            : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200",
                        )}
                      >
                        <span className="font-semibold text-zinc-100">
                          Fast share
                        </span>
                        <span className="font-mono tabular-nums text-zinc-400">
                          {standardMb > 0
                            ? `~${standardMb} MB · Drive, Reels & YouTube`
                            : "Crisp web file"}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={Boolean(mp4Progress)}
                        onClick={() => setExportQuality("master")}
                        className={cn(
                          "px-3 py-2.5 rounded-lg border text-left transition-colors cursor-pointer flex flex-col gap-0.5",
                          exportQuality === "master"
                            ? "border-white bg-zinc-900 text-white"
                            : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200",
                        )}
                      >
                        <span className="font-semibold text-zinc-100">
                          Max quality
                        </span>
                        <span className="font-mono tabular-nums text-zinc-400">
                          {masterMb > 0
                            ? `~${masterMb} MB · archive master`
                            : "Archive master"}
                        </span>
                      </button>
                    </div>
                  </div>

                  {isSourceAbove1080p && (
                    <div className="flex items-center justify-between gap-3 pt-0.5">
                      <span className="text-zinc-400 font-medium">
                        Resolution
                      </span>
                      <div className="flex rounded-lg border border-zinc-800 bg-zinc-900 overflow-hidden h-8 font-mono tabular-nums">
                        <button
                          type="button"
                          disabled={Boolean(mp4Progress)}
                          onClick={() => setExportMaxDim(3840)}
                          className={cn(
                            "px-3 h-full cursor-pointer transition-colors",
                            exportMaxDim === 3840
                              ? "bg-white text-zinc-950 font-semibold"
                              : "text-zinc-400 hover:text-white",
                          )}
                        >
                          Native {sourceResTag}
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(mp4Progress)}
                          onClick={() => setExportMaxDim(1920)}
                          className={cn(
                            "px-3 h-full border-l border-zinc-800 cursor-pointer transition-colors",
                            exportMaxDim === 1920
                              ? "bg-white text-zinc-950 font-semibold"
                              : "text-zinc-400 hover:text-white",
                          )}
                        >
                          1080p
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2.5 pt-1 text-zinc-300">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={Boolean(mp4Progress)}
                        checked={exportIncludeAudio}
                        onChange={(e) =>
                          setExportIncludeAudio(e.target.checked)
                        }
                        className="w-4 h-4 accent-white rounded"
                      />
                      <span>Keep clip audio</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={Boolean(mp4Progress)}
                        checked={freezeSfx}
                        onChange={(e) => setFreezeSfx(e.target.checked)}
                        className="w-4 h-4 accent-white rounded"
                      />
                      <span>Checkpoint sound</span>
                    </label>
                  </div>
                </div>

                {mp4Progress ? (
                  <div className="flex flex-col gap-2.5 p-3.5 rounded-lg border border-zinc-800 bg-zinc-900">
                    <div className="flex items-center justify-between text-xs font-mono tabular-nums text-zinc-200">
                      <span className="truncate">{mp4Progress.detail}</span>
                      <span className="font-semibold shrink-0 ml-2">
                        {mp4Progress.percent}%
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                      <div
                        className="h-full bg-white transition-all duration-150"
                        style={{ width: `${mp4Progress.percent}%` }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={onCancelMp4Export}
                      className="self-end px-3 h-8 rounded-lg border border-zinc-700 text-zinc-300 hover:text-white text-xs font-medium cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={!webCodecsSupported}
                    onClick={() => void onStartMp4Export()}
                    className="w-full h-10 px-4 rounded-lg bg-white hover:bg-zinc-200 disabled:opacity-35 text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Download size={15} />
                    <span>
                      Render &amp; download {exportTargetTag} MP4 ({fps}fps)
                    </span>
                  </button>
                )}

                {mp4Error && (
                  <p className="text-xs text-red-400 leading-relaxed">
                    {mp4Error}
                  </p>
                )}
              </>
            )}

            {/* Collapsed-by-default Secondary Utilities */}
            <div className="pt-2 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => setShowMoreExportOptions((v) => !v)}
                className="w-full flex items-center justify-between py-1 text-xs font-medium text-zinc-400 hover:text-zinc-200 cursor-pointer"
              >
                <span>More exports &amp; project backup</span>
                <ChevronDown
                  size={14}
                  className={cn(
                    "transition-transform",
                    showMoreExportOptions && "rotate-180",
                  )}
                />
              </button>

              {showMoreExportOptions && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isExportingCover}
                    onClick={() => void onExportCoverPng()}
                    className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200 text-xs font-medium cursor-pointer"
                  >
                    <ImageIcon size={13} />
                    <span>
                      {isExportingCover ? "Generating..." : "Cover PNG"}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={isExportingGuide}
                    onClick={() => void onExportGuideSheet()}
                    className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200 text-xs font-medium cursor-pointer"
                  >
                    <ImageIcon size={13} />
                    <span>
                      {isExportingGuide ? "Generating..." : "Guide sheet PNG"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onExportProjectJson}
                    className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200 text-xs font-medium cursor-pointer"
                  >
                    <FileJson size={13} />
                    <span>Save draft JSON</span>
                  </button>

                  <button
                    type="button"
                    onClick={onTriggerLoadJson}
                    className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200 text-xs font-medium cursor-pointer"
                  >
                    <Upload size={13} />
                    <span>Load draft JSON</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  },
);
