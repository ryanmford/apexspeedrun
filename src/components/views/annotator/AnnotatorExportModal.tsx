import React from "react";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  FileJson,
  Image as ImageIcon,
  Link2,
  Upload,
} from "lucide-react";
import { cn } from "../../../lib/asr-utils";
import type { RulesQaSummary } from "../../../lib/annotator-utils";
import type {
  ExportMaxDimension,
  ExportQualityPreset,
  Mp4ExportProgress,
  Mp4ExportResult,
} from "../../../lib/annotator-export";
import { saveVideoLabExportPrefs } from "../../../lib/video-lab-shared";
import { useAppStore } from "../../../store/useAppStore";
import { VideoLabExportModal } from "../video-lab/VideoLabExportModal";

export function openCourseSubmitFromAnnotator(params: {
  courseName: string;
  checkpointCount: number;
  fps: 24 | 30 | 60;
  mp4Result: { result: Mp4ExportResult; url: string } | null;
  sourceFile: File | null;
}): void {
  const exportedFile = params.mp4Result
    ? new File([params.mp4Result.result.blob], params.mp4Result.result.filename, {
        type: params.mp4Result.result.blob.type || "video/mp4",
      })
    : params.sourceFile;
  const store = useAppStore.getState();
  store.setSubmitDraft({
    mode: "course",
    courseRunMode: "demo",
    courseName: params.courseName.trim() || undefined,
    checkpointCount: params.checkpointCount,
    fps: params.fps,
    videoFile: exportedFile,
  });
  store.openSubmitModal({ mode: "course" });
}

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
  showWatermark: boolean;
  setShowWatermark: React.Dispatch<React.SetStateAction<boolean>>;
  fps: 24 | 30 | 60;
  setFps: React.Dispatch<React.SetStateAction<24 | 30 | 60>>;
  nativeFps?: 24 | 30 | 60 | null;
  mp4Progress: Mp4ExportProgress | null;
  mp4Error: string | null;
  mp4Result: { result: Mp4ExportResult; url: string } | null;
  onClearMp4Result: () => void;
  missingCoursesCount: number;
  onNextMissingAfterExport: () => void;
  canSubmitCourse?: boolean;
  onSubmitAsCourse?: () => void;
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
  onCopyDraftLink?: () => void;
}

export const AnnotatorExportModal = React.memo(
  ({
    courseName,
    videoFilename,
    keyframesCount,
    qa,
    isTrimmed,
    webCodecsSupported,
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
    showWatermark,
    setShowWatermark,
    fps,
    setFps,
    nativeFps,
    mp4Progress,
    mp4Error,
    mp4Result,
    onClearMp4Result,
    missingCoursesCount,
    onNextMissingAfterExport,
    canSubmitCourse,
    onSubmitAsCourse,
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
    onCopyDraftLink,
  }: AnnotatorExportModalProps) => {
    const qaWarnings = [
      !qa.hasStartBlock ? "No TIME START" : null,
      !qa.hasStopBlock ? "No TIME STOP" : null,
      qa.checkpointMismatch && qa.expectedCheckpoints
        ? `${qa.checkpointCount}/${qa.expectedCheckpoints} CP marked`
        : null,
      qa.outsideTrimCount > 0 ? `${qa.outsideTrimCount} outside trim` : null,
    ].filter(Boolean);

    const subtitle = `${courseName.trim() || videoFilename} · ${keyframesCount} CP · ${qa.outputDurationSec.toFixed(2)}s${
      isTrimmed ? " (trimmed)" : ""
    }`;

    return (
      <VideoLabExportModal
        subtitle={subtitle}
        shareTitle={courseName.trim() || "APEX SPEED RUN Course"}
        webCodecsSupported={webCodecsSupported}
        canvasWidth={sourceWidth}
        canvasHeight={sourceHeight}
        outputDurationSec={qa.outputDurationSec}
        nativeFps={nativeFps}
        maxDimension={exportMaxDim}
        onChangeMaxDimension={(dim) => setExportMaxDim(dim)}
        fps={fps}
        onChangeFps={(nextFps) => setFps(nextFps)}
        quality={exportQuality}
        onChangeQuality={(q) => {
          setExportQuality(q);
          saveVideoLabExportPrefs({ quality: q });
        }}
        toggles={[
          {
            id: "checkpoints-audio",
            label: "Audio",
            checked: exportIncludeAudio,
            onChange: (next) => {
              setExportIncludeAudio(next);
              saveVideoLabExportPrefs({ includeAudio: next });
            },
          },
          {
            id: "checkpoints-freeze-sfx",
            label: "Freeze sound",
            checked: freezeSfx,
            onChange: (next) => {
              setFreezeSfx(next);
              saveVideoLabExportPrefs({ freezeSfx: next });
            },
          },
          {
            id: "checkpoints-watermark",
            label: "Watermark",
            checked: showWatermark,
            onChange: (next) => {
              setShowWatermark(next);
              saveVideoLabExportPrefs({ showWatermark: next });
            },
          },
        ]}
        noticeBanner={
          qaWarnings.length > 0 ? (
            <div className="p-3 rounded-xl border border-zinc-800 bg-zinc-900 text-xs text-zinc-300 leading-relaxed">
              <span className="font-semibold text-amber-300">Note: </span>
              {qaWarnings.join(" · ")}
            </div>
          ) : null
        }
        progress={mp4Progress}
        error={mp4Error}
        result={mp4Result}
        onClearResult={onClearMp4Result}
        onStartExport={onStartMp4Export}
        onCancelExport={onCancelMp4Export}
        onClose={onClose}
        extraFinishedAction={
          onSubmitAsCourse || missingCoursesCount > 0 ? (
            <>
              {onSubmitAsCourse && (
                <button
                  type="button"
                  onClick={onSubmitAsCourse}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 hover:text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Set Course</span>
                  <ArrowUpRight size={13} />
                </button>
              )}
              {missingCoursesCount > 0 && (
                <button
                  type="button"
                  onClick={onNextMissingAfterExport}
                  className="min-h-[44px] px-3.5 rounded-xl border border-zinc-700 bg-zinc-900 hover:border-zinc-500 text-zinc-100 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <span>Next course</span>
                  <ArrowRight size={13} />
                </button>
              )}
            </>
          ) : null
        }
        footerSlot={
          <div className="pt-2 border-t border-zinc-800 flex flex-col gap-2">
            {!mp4Progress && keyframesCount > 0 && onCopyDraftLink && (
              <button
                type="button"
                onClick={onCopyDraftLink}
                title="Copy instant URL with editable checkpoints to send to a coach or student"
                className="w-full min-h-[40px] px-3.5 rounded-xl border border-zinc-700 bg-zinc-900/90 hover:border-zinc-500 text-zinc-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Link2 size={13} />
                <span>Copy editable proposal link</span>
              </button>
            )}

            {!mp4Result && !mp4Progress && canSubmitCourse && onSubmitAsCourse && (
              <button
                type="button"
                onClick={onSubmitAsCourse}
                className="w-full min-h-[40px] px-3.5 rounded-xl border border-zinc-700 bg-zinc-900/90 hover:border-zinc-500 text-zinc-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>Set Course with Source Clip</span>
                <ArrowUpRight size={13} />
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowMoreExportOptions((v) => !v)}
              className="w-full flex items-center justify-between py-1 text-xs font-medium text-zinc-400 hover:text-zinc-200 cursor-pointer"
            >
              <span>More</span>
              <ChevronDown
                size={14}
                className={cn(
                  "transition-transform",
                  showMoreExportOptions && "rotate-180",
                )}
              />
            </button>

            {showMoreExportOptions && (
              <div className="mt-0.5 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isExportingCover}
                  onClick={() => void onExportCoverPng()}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200 text-xs font-medium cursor-pointer"
                >
                  <ImageIcon size={13} />
                  <span>{isExportingCover ? "Saving..." : "Cover"}</span>
                </button>

                <button
                  type="button"
                  disabled={isExportingGuide}
                  onClick={() => void onExportGuideSheet()}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200 text-xs font-medium cursor-pointer"
                >
                  <ImageIcon size={13} />
                  <span>{isExportingGuide ? "Saving..." : "Guide sheet"}</span>
                </button>

                <button
                  type="button"
                  onClick={onExportProjectJson}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200 text-xs font-medium cursor-pointer"
                >
                  <FileJson size={13} />
                  <span>Save draft</span>
                </button>

                <button
                  type="button"
                  onClick={onTriggerLoadJson}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200 text-xs font-medium cursor-pointer"
                >
                  <Upload size={13} />
                  <span>Load draft</span>
                </button>
              </div>
            )}
          </div>
        }
      />
    );
  },
);
