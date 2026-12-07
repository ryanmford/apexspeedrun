import React from "react";
import {
  ChevronDown,
  Download,
  FileJson,
  Image as ImageIcon,
  Upload,
  X,
} from "lucide-react";
import { cn } from "../../../lib/asr-utils";
import type { RulesQaSummary } from "../../../lib/annotator-utils";
import type {
  ExportMaxDimension,
  Mp4ExportProgress,
  Mp4ExportResult,
} from "../../../lib/annotator-export";

export interface AnnotatorExportModalProps {
  isDark: boolean;
  subtleTextCls: string;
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
  isPortraitVideo: boolean;
  verticalSafeHud: boolean;
  setVerticalSafeHud: React.Dispatch<React.SetStateAction<boolean>>;
  exportIncludeAudio: boolean;
  setExportIncludeAudio: React.Dispatch<React.SetStateAction<boolean>>;
  freezeSfx: boolean;
  setFreezeSfx: React.Dispatch<React.SetStateAction<boolean>>;
  showLiveTimer: boolean;
  setShowLiveTimer: React.Dispatch<React.SetStateAction<boolean>>;
  fps: 24 | 30 | 60;
  mp4Progress: Mp4ExportProgress | null;
  mp4Error: string | null;
  mp4Result: { result: Mp4ExportResult; url: string } | null;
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
    isDark,
    subtleTextCls,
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
    isPortraitVideo,
    verticalSafeHud,
    setVerticalSafeHud,
    exportIncludeAudio,
    setExportIncludeAudio,
    freezeSfx,
    setFreezeSfx,
    showLiveTimer,
    setShowLiveTimer,
    fps,
    mp4Progress,
    mp4Error,
    mp4Result,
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
    return (
      <div
        className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center p-4"
        onClick={() => {
          if (!mp4Progress) onClose();
        }}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-xl border shadow-2xl flex flex-col",
            isDark
              ? "bg-zinc-950 border-zinc-800 text-zinc-100"
              : "bg-white border-zinc-200 text-zinc-900",
          )}
        >
          <div
            className={cn(
              "px-5 py-4 border-b flex items-center justify-between",
              isDark ? "border-zinc-800" : "border-zinc-200",
            )}
          >
            <div>
              <h2 className="text-base font-black tracking-tight">
                Export {exportTargetTag} Rules Video
              </h2>
              <p
                className={cn(
                  "text-xs mt-0.5 font-mono tabular-nums",
                  subtleTextCls,
                )}
              >
                {courseName.trim() || videoFilename} · {keyframesCount} freezes ·{" "}
                {qa.outputDurationSec.toFixed(2)}s
                {isTrimmed ? " (trimmed)" : ""}
              </p>
            </div>
            <button
              type="button"
              disabled={Boolean(mp4Progress)}
              onClick={onClose}
              aria-label="Close export modal"
              className="p-2 rounded-lg hover:bg-current/10 disabled:opacity-35 cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>

          <div className="p-5 flex flex-col gap-4">
            {!webCodecsSupported && (
              <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs text-amber-300">
                Hardware MP4 export requires Chrome, Edge, or Safari 16.4+.
              </div>
            )}

            {/* Quality Selector + Broadcast Toggles */}
            <div className="flex flex-col gap-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                {isSourceAbove1080p ? (
                  <div
                    className={cn(
                      "flex rounded-md border overflow-hidden",
                      isDark ? "border-zinc-800" : "border-zinc-300",
                    )}
                  >
                    <button
                      type="button"
                      disabled={Boolean(mp4Progress)}
                      onClick={() => setExportMaxDim(3840)}
                      className={cn(
                        "px-3 py-1.5 font-mono cursor-pointer",
                        exportMaxDim === 3840
                          ? "bg-emerald-600 text-white font-bold"
                          : subtleTextCls,
                      )}
                    >
                      Native {sourceResTag}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(mp4Progress)}
                      onClick={() => setExportMaxDim(1920)}
                      className={cn(
                        "px-3 py-1.5 font-mono cursor-pointer",
                        exportMaxDim === 1920
                          ? "bg-emerald-600 text-white font-bold"
                          : subtleTextCls,
                      )}
                    >
                      1080p
                    </button>
                  </div>
                ) : (
                  <span
                    className={cn("font-mono tabular-nums", subtleTextCls)}
                  >
                    Native {sourceResTag}
                    {sourceWidth > 0 ? ` (${sourceWidth}×${sourceHeight})` : ""}
                  </span>
                )}

                {isPortraitVideo && (
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={Boolean(mp4Progress)}
                      checked={verticalSafeHud}
                      onChange={(e) => setVerticalSafeHud(e.target.checked)}
                      className="w-4 h-4 accent-emerald-600"
                    />
                    <span>9:16 Reels Safe HUD</span>
                  </label>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={Boolean(mp4Progress)}
                    checked={exportIncludeAudio}
                    onChange={(e) => setExportIncludeAudio(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  <span>Keep clip audio</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={Boolean(mp4Progress)}
                    checked={freezeSfx}
                    onChange={(e) => setFreezeSfx(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  <span>Freeze lock SFX</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={Boolean(mp4Progress)}
                    checked={showLiveTimer}
                    onChange={(e) => setShowLiveTimer(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  <span>Live run clock</span>
                </label>
              </div>
            </div>

            {/* Primary 1-Click Render & Download Button or Live Progress */}
            {mp4Progress ? (
              <div className="flex flex-col gap-2.5 p-3.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10">
                <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                  <span className="truncate">{mp4Progress.detail}</span>
                  <span className="font-bold shrink-0 ml-2">
                    {mp4Progress.percent}%
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-zinc-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-150"
                    style={{ width: `${mp4Progress.percent}%` }}
                  />
                </div>
                <button
                  type="button"
                  onClick={onCancelMp4Export}
                  className="self-end px-3 py-1.5 rounded-md border border-red-500/40 text-red-400 hover:bg-red-500/10 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={!webCodecsSupported}
                onClick={() => void onStartMp4Export()}
                className="w-full min-h-[46px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Download size={16} />
                <span>
                  Render &amp; Download {exportTargetTag} MP4 ({fps}fps)
                </span>
              </button>
            )}

            {mp4Error && (
              <p className="text-xs text-red-400 leading-relaxed">{mp4Error}</p>
            )}

            {mp4Result && (
              <div
                className={cn(
                  "flex flex-col gap-3 p-3.5 rounded-lg border",
                  isDark
                    ? "bg-zinc-900 border-zinc-800"
                    : "bg-zinc-50 border-zinc-200",
                )}
              >
                {mp4Result.result.didFallbackTo1080p && (
                  <div className="p-2.5 rounded-md border border-amber-500/30 bg-amber-500/10 text-xs text-amber-300">
                    This browser/GPU rejected 4K H.264 Level 5.2 encoding and
                    exported cleanly at 1080p instead.
                  </div>
                )}
                <video
                  src={mp4Result.url}
                  controls
                  playsInline
                  className="w-full max-h-[260px] rounded bg-black"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span
                    className={cn("font-mono tabular-nums", subtleTextCls)}
                  >
                    {mp4Result.result.width}×{mp4Result.result.height} ·{" "}
                    {mp4Result.result.fps}fps ·{" "}
                    {mp4Result.result.durationSec.toFixed(2)}s ·{" "}
                    {(mp4Result.result.blob.size / (1024 * 1024)).toFixed(2)} MB
                    · {mp4Result.result.renderTimeSec.toFixed(2)}s render
                  </span>
                  <a
                    href={mp4Result.url}
                    download={mp4Result.result.filename}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-zinc-950 font-bold hover:bg-zinc-200"
                  >
                    <Download size={13} /> Download Again
                  </a>
                </div>
              </div>
            )}

            {/* Collapsed-by-default Secondary Utilities (Cover PNG, Guide PNG & Draft Backup) */}
            <div
              className={cn(
                "pt-2 border-t",
                isDark ? "border-zinc-800" : "border-zinc-200",
              )}
            >
              <button
                type="button"
                onClick={() => setShowMoreExportOptions((v) => !v)}
                className={cn(
                  "w-full flex items-center justify-between py-1 text-xs font-medium cursor-pointer",
                  subtleTextCls,
                )}
              >
                <span>
                  More options (Cover PNG, Guide Sheet, Draft backup)
                </span>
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
                    className={cn(
                      "inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg border text-xs font-semibold cursor-pointer",
                      isDark
                        ? "border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200"
                        : "border-zinc-300 bg-zinc-50 hover:border-zinc-500 text-zinc-800",
                    )}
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
                    className={cn(
                      "inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg border text-xs font-semibold cursor-pointer",
                      isDark
                        ? "border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200"
                        : "border-zinc-300 bg-zinc-50 hover:border-zinc-500 text-zinc-800",
                    )}
                  >
                    <ImageIcon size={13} />
                    <span>
                      {isExportingGuide ? "Generating..." : "Guide Sheet PNG"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onExportProjectJson}
                    className={cn(
                      "inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg border text-xs font-semibold cursor-pointer",
                      isDark
                        ? "border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200"
                        : "border-zinc-300 bg-zinc-50 hover:border-zinc-500 text-zinc-800",
                    )}
                  >
                    <FileJson size={13} />
                    <span>Save Draft</span>
                  </button>

                  <button
                    type="button"
                    onClick={onTriggerLoadJson}
                    className={cn(
                      "inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg border text-xs font-semibold cursor-pointer",
                      isDark
                        ? "border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200"
                        : "border-zinc-300 bg-zinc-50 hover:border-zinc-500 text-zinc-800",
                    )}
                  >
                    <Upload size={13} />
                    <span>Load Draft</span>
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
