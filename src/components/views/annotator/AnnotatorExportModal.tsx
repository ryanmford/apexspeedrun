import React from "react";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  FileJson,
  Image as ImageIcon,
  Link2,
  Scissors,
  Upload,
} from "lucide-react";
import { CONFIG, cn } from "../../../lib/asr-utils";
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
  setCourseName?: (name: string) => void;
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
  isAlreadySubmittedCourse?: boolean;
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
  untrimmedDeadAirSec?: number;
  onAutoPadTrim?: () => void;
  showLiveTimer?: boolean;
  onDisableLiveTimer?: () => void;
}

export const AnnotatorExportModal = React.memo(
  ({
    courseName,
    setCourseName,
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
    isAlreadySubmittedCourse = false,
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
    untrimmedDeadAirSec = 0,
    onAutoPadTrim,
    showLiveTimer = false,
    onDisableLiveTimer,
  }: AnnotatorExportModalProps) => {
    const qaWarnings = [
      !qa.hasStartBlock ? "No TIME START" : null,
      !qa.hasStopBlock ? "No TIME STOP" : null,
      qa.checkpointMismatch && qa.expectedCheckpoints
        ? `${qa.checkpointCount}/${qa.expectedCheckpoints} CP marked`
        : null,
      qa.outsideTrimCount > 0 ? `${qa.outsideTrimCount} outside trim` : null,
    ].filter(Boolean);

    const showDeadAirPrompt =
      !isTrimmed &&
      untrimmedDeadAirSec >= 2.5 &&
      Boolean(onAutoPadTrim) &&
      !mp4Progress &&
      !mp4Result;
    const showMissingCourseInput =
      !courseName.trim() &&
      Boolean(setCourseName) &&
      !mp4Progress &&
      !mp4Result;
    const showTimerWarning =
      showLiveTimer &&
      Boolean(onDisableLiveTimer) &&
      !mp4Progress &&
      !mp4Result;
    const hasNoticeContent =
      qaWarnings.length > 0 ||
      showDeadAirPrompt ||
      showMissingCourseInput ||
      showTimerWarning;

    const cpLabel =
      qa.checkpointCount > 0 || keyframesCount === 0
        ? `${qa.checkpointCount} CP`
        : `${keyframesCount} freezes`;
    const subtitle = `${courseName.trim() || videoFilename} · ${cpLabel} · ${qa.outputDurationSec.toFixed(2)}s${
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
          hasNoticeContent ? (
            <div className="flex flex-col gap-2">
              {showMissingCourseInput && setCourseName && (
                <div className="p-2.5 rounded-xl border border-zinc-800 bg-zinc-900/90 flex flex-col gap-1.5">
                  <label
                    htmlFor="asr-export-course-title-input"
                    className="text-xs text-zinc-300 font-medium"
                  >
                    Course title (burns top-left onto video)
                  </label>
                  <input
                    id="asr-export-course-title-input"
                    type="text"
                    value={courseName}
                    onChange={(e) => setCourseName(e.target.value)}
                    placeholder="Type course name..."
                    className="w-full h-9 px-2.5 rounded-lg border border-zinc-800 bg-zinc-950 text-base text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-500 outline-none"
                  />
                </div>
              )}

              {showDeadAirPrompt && onAutoPadTrim && (
                <div className="p-2.5 rounded-xl border border-zinc-800 bg-zinc-900/90 flex items-center justify-between gap-2.5 text-xs">
                  <span className="text-zinc-300 leading-snug">
                    <span className="font-mono tabular-nums font-semibold text-amber-300">
                      {untrimmedDeadAirSec.toFixed(2)}s
                    </span>{" "}
                    of extra intro/outro outside your run.
                  </span>
                  <button
                    type="button"
                    onClick={onAutoPadTrim}
                    className="h-8 px-2.5 rounded-lg bg-white hover:bg-zinc-200 text-zinc-950 font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <Scissors size={12} />
                    <span>Auto-Trim</span>
                  </button>
                </div>
              )}

              {showTimerWarning && onDisableLiveTimer && (
                <div className="p-2.5 rounded-xl border border-zinc-800 bg-zinc-900/90 flex items-center justify-between gap-2.5 text-xs">
                  <span className="text-zinc-300 leading-snug">
                    Run timer is <span className="text-white font-semibold">On</span> (turn Off for slower walkthrough clips).
                  </span>
                  <button
                    type="button"
                    onClick={onDisableLiveTimer}
                    className="h-8 px-2.5 rounded-lg border border-zinc-700 bg-zinc-950 hover:border-zinc-500 text-zinc-100 font-medium shrink-0 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    Turn Off
                  </button>
                </div>
              )}

              {qaWarnings.length > 0 && (
                <div className="p-3 rounded-xl border border-zinc-800 bg-zinc-900 text-xs text-zinc-300 leading-relaxed">
                  <span className="font-semibold text-amber-300">Note: </span>
                  {qaWarnings.join(" · ")}
                </div>
              )}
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
          isAlreadySubmittedCourse || onSubmitAsCourse || missingCoursesCount > 0 ? (
            <div className="flex flex-col gap-2 w-full">
              {isAlreadySubmittedCourse ? (
                <>
                  <a
                    href={CONFIG.LINKS.SKOOL_AUDIT}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-zinc-700 bg-zinc-900 hover:border-zinc-500 text-zinc-100 hover:text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>Share Rules MP4 in Skool Audit</span>
                    <ArrowUpRight size={13} />
                  </a>
                  <p className="text-[11px] text-zinc-500 text-center leading-snug">
                    This course is already submitted—save or share the rules MP4 above without re-submitting the course.
                  </p>
                </>
              ) : (
                onSubmitAsCourse && (
                  <>
                    <button
                      type="button"
                      onClick={onSubmitAsCourse}
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 hover:text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span>Set New Course</span>
                      <ArrowUpRight size={13} />
                    </button>
                    <p className="text-[11px] text-zinc-500 text-center leading-snug">
                      Already submitted this course? Save the MP4 above for course review—no need to submit twice.
                    </p>
                  </>
                )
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
            </div>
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

            {!mp4Result &&
              !mp4Progress &&
              !isAlreadySubmittedCourse &&
              canSubmitCourse &&
              onSubmitAsCourse && (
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
