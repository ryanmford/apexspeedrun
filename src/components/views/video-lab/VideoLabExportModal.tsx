import React, { useEffect } from "react";
import { Download, RotateCcw, Share, X } from "lucide-react";
import { cn } from "../../../lib/asr-utils";
import {
  canShareMediaBlob,
  computeTargetDimensions,
  estimateMp4SizeMb,
  type ExportMaxDimension,
  type ExportQualityPreset,
  isIosMediaDevice,
  type Mp4ExportProgress,
  type Mp4ExportResult,
  shareMediaBlob,
} from "../../../lib/annotator-export";

export interface VideoLabExportModalToggle {
  id: string;
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

export interface VideoLabExportModalProps {
  subtitle: string;
  shareTitle: string;
  webCodecsSupported: boolean;
  /** Dimensions used for target resolution readout & file size estimate */
  canvasWidth: number;
  canvasHeight: number;
  /** True when output canvas scales directly to 4K/1080p regardless of single source dimensions (e.g. Compare) */
  forceExactMaxDimension?: boolean;
  outputDurationSec: number;
  nativeFps?: 24 | 30 | 60 | null;
  maxDimension: ExportMaxDimension;
  onChangeMaxDimension: (dim: ExportMaxDimension) => void;
  fps: 24 | 30 | 60;
  onChangeFps: (fps: 24 | 30 | 60) => void;
  quality: ExportQualityPreset;
  onChangeQuality: (quality: ExportQualityPreset) => void;
  toggles?: VideoLabExportModalToggle[];
  audioSelect?: {
    id: string;
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onChange: (value: string) => void;
  };
  noticeBanner?: React.ReactNode;
  progress: Mp4ExportProgress | null;
  error: string | null;
  result: { result: Mp4ExportResult; url: string } | null;
  onClearResult: () => void;
  onStartExport: () => void | Promise<void>;
  onCancelExport: () => void;
  onClose: () => void;
  extraFinishedAction?: React.ReactNode;
  footerSlot?: React.ReactNode;
}

export const VideoLabExportModal = React.memo(function VideoLabExportModal({
  subtitle,
  shareTitle,
  webCodecsSupported,
  canvasWidth,
  canvasHeight,
  forceExactMaxDimension = false,
  outputDurationSec,
  nativeFps,
  maxDimension,
  onChangeMaxDimension,
  fps,
  onChangeFps,
  quality,
  onChangeQuality,
  toggles,
  audioSelect,
  noticeBanner,
  progress,
  error,
  result,
  onClearResult,
  onStartExport,
  onCancelExport,
  onClose,
  extraFinishedAction,
  footerSlot,
}: VideoLabExportModalProps) {
  const isBusy = Boolean(progress);
  const isFinished = Boolean(result && !progress);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isBusy) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isBusy, onClose]);

  const effectiveSrcW =
    forceExactMaxDimension || canvasWidth <= 0
      ? canvasHeight > canvasWidth
        ? 2160
        : canvasWidth === canvasHeight && canvasWidth > 0
          ? 2160
          : 3840
      : canvasWidth;
  const effectiveSrcH =
    forceExactMaxDimension || canvasHeight <= 0
      ? canvasHeight > canvasWidth
        ? 3840
        : canvasWidth === canvasHeight && canvasHeight > 0
          ? 2160
          : 2160
      : canvasHeight;

  const targetDims = computeTargetDimensions(
    effectiveSrcW,
    effectiveSrcH,
    maxDimension,
  );

  const estimatedMb = estimateMp4SizeMb(
    effectiveSrcW,
    effectiveSrcH,
    maxDimension,
    fps,
    outputDurationSec,
    quality,
  );

  const sourceLongest = Math.max(canvasWidth, canvasHeight);
  const isSourceBelow4k =
    !forceExactMaxDimension && sourceLongest > 0 && sourceLongest <= 1920;
  const preferIosShare = Boolean(
    result &&
      isIosMediaDevice() &&
      canShareMediaBlob(result.result.blob, result.result.filename),
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Export video settings"
      className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center pt-[max(0.75rem,calc(var(--safe-top)+0.5rem))] px-3 pb-[max(0.75rem,calc(var(--safe-bottom)+0.25rem))] sm:p-4"
      onClick={() => {
        if (!isBusy) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-full sm:max-h-[92dvh] overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 text-zinc-100 [color-scheme:dark] shadow-2xl flex flex-col text-left"
      >
        {/* Pinned Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between gap-3 shrink-0 bg-zinc-950">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
              {isFinished ? (preferIosShare ? "Ready" : "Saved") : "Export"}
            </h2>
            <p className="text-xs mt-0.5 font-mono tabular-nums text-zinc-400 truncate">
              {subtitle}
            </p>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            aria-label="Close export modal"
            className="w-9 h-9 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-900 disabled:opacity-30 inline-flex items-center justify-center cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 flex flex-col gap-3.5">
          {!webCodecsSupported && (
            <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200 leading-relaxed">
              Video export requires Chrome, Edge, or Safari 16.4+.
            </div>
          )}

          {isFinished && result ? (
            <div className="flex flex-col gap-3.5">
              {result.result.didFallbackTo1080p && (
                <div className="p-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200">
                  Browser capped export at 1080p.
                </div>
              )}

              <video
                src={result.url}
                controls
                playsInline
                className="w-full max-h-[38dvh] object-contain rounded-xl bg-black border border-zinc-800"
              />

              <p className="text-xs font-mono tabular-nums text-zinc-400">
                {result.result.width}×{result.result.height} ·{" "}
                {result.result.fps}fps · {result.result.durationSec.toFixed(2)}s
                {" · "}
                {(result.result.blob.size / (1024 * 1024)).toFixed(2)} MB
              </p>

              <div className="flex flex-wrap items-center gap-2">
                {preferIosShare ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        void shareMediaBlob(
                          result.result.blob,
                          result.result.filename,
                          shareTitle,
                        ).then((outcome) => {
                          if (outcome === "shared") onClose();
                        });
                      }}
                      className="flex-1 min-w-[140px] min-h-[44px] px-4 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Share size={14} />
                      <span>Save Video</span>
                    </button>

                    <a
                      href={result.url}
                      download={result.result.filename}
                      className="min-h-[44px] px-4 rounded-xl border border-zinc-700 bg-zinc-900 hover:border-zinc-500 text-zinc-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Download size={13} />
                      <span>Save to Files</span>
                    </a>
                  </>
                ) : (
                  <>
                    <a
                      href={result.url}
                      download={result.result.filename}
                      className="flex-1 min-w-[140px] min-h-[44px] px-4 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                    >
                      <Download size={14} />
                      <span>Download</span>
                    </a>

                    {canShareMediaBlob(
                      result.result.blob,
                      result.result.filename,
                    ) && (
                      <button
                        type="button"
                        onClick={() => {
                          void shareMediaBlob(
                            result.result.blob,
                            result.result.filename,
                            shareTitle,
                          );
                        }}
                        className="min-h-[44px] px-4 rounded-xl border border-zinc-700 bg-zinc-900 hover:border-zinc-500 text-zinc-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <Share size={13} />
                        <span>Share</span>
                      </button>
                    )}
                  </>
                )}

                {extraFinishedAction}
              </div>

              <button
                type="button"
                onClick={onClearResult}
                className="self-start inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
              >
                <RotateCcw size={12} />
                <span>Edit settings</span>
              </button>
            </div>
          ) : (
            <>
              {noticeBanner}

              {/* Unified Video Quality Settings: Resolution (4K default), Native FPS, Quality */}
              <div className="flex flex-col gap-3 text-xs">
                {/* 1. Resolution: 4K (default) | 1080p */}
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="text-zinc-200 font-medium block">
                      Resolution
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-zinc-500">
                      {targetDims.width}×{targetDims.height}
                      {maxDimension === 3840 && isSourceBelow4k
                        ? " (native)"
                        : ""}
                    </span>
                  </div>

                  <div
                    role="group"
                    aria-label="Export resolution"
                    className="flex rounded-xl border border-zinc-800 bg-zinc-900 overflow-hidden min-h-[40px] font-mono tabular-nums shrink-0"
                  >
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onChangeMaxDimension(3840)}
                      className={cn(
                        "px-3.5 min-h-[40px] cursor-pointer transition-colors whitespace-nowrap",
                        maxDimension === 3840
                          ? "bg-white text-zinc-950 font-semibold"
                          : "text-zinc-400 hover:text-white",
                      )}
                    >
                      4K
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onChangeMaxDimension(1920)}
                      className={cn(
                        "px-3.5 min-h-[40px] border-l border-zinc-800 cursor-pointer transition-colors whitespace-nowrap",
                        maxDimension === 1920
                          ? "bg-white text-zinc-950 font-semibold"
                          : "text-zinc-400 hover:text-white",
                      )}
                    >
                      1080p
                    </button>
                  </div>
                </div>

                {/* 2. Frame Rate: 24 | 30 | 60 (defaults to source video FPS) */}
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="text-zinc-200 font-medium block">
                      Frame rate
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-zinc-500">
                      {nativeFps
                        ? fps === nativeFps
                          ? `${nativeFps}fps source`
                          : `Source ${nativeFps}fps`
                        : `${fps}fps`}
                    </span>
                  </div>

                  <div
                    role="group"
                    aria-label="Export frame rate"
                    className="flex rounded-xl border border-zinc-800 bg-zinc-900 overflow-hidden min-h-[40px] font-mono tabular-nums shrink-0"
                  >
                    {([24, 30, 60] as const).map((rate, idx) => (
                      <button
                        key={rate}
                        type="button"
                        disabled={isBusy}
                        onClick={() => onChangeFps(rate)}
                        className={cn(
                          "px-3 min-h-[40px] cursor-pointer transition-colors whitespace-nowrap",
                          idx > 0 && "border-l border-zinc-800",
                          fps === rate
                            ? "bg-white text-zinc-950 font-semibold"
                            : "text-zinc-400 hover:text-white",
                        )}
                      >
                        {rate}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 3. Bitrate / File Size: High (default) | Standard */}
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="text-zinc-200 font-medium block">
                      Quality
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-zinc-500">
                      {estimatedMb > 0
                        ? `~${estimatedMb} MB`
                        : quality === "master"
                          ? "Max clarity"
                          : "Smaller file"}
                    </span>
                  </div>

                  <div
                    role="group"
                    aria-label="Export bitrate quality"
                    className="flex rounded-xl border border-zinc-800 bg-zinc-900 overflow-hidden min-h-[40px] shrink-0"
                  >
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onChangeQuality("master")}
                      className={cn(
                        "px-3.5 min-h-[40px] cursor-pointer transition-colors whitespace-nowrap",
                        quality === "master"
                          ? "bg-white text-zinc-950 font-semibold"
                          : "text-zinc-400 hover:text-white",
                      )}
                    >
                      High
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onChangeQuality("standard")}
                      className={cn(
                        "px-3 min-h-[40px] border-l border-zinc-800 cursor-pointer transition-colors whitespace-nowrap",
                        quality === "standard"
                          ? "bg-white text-zinc-950 font-semibold"
                          : "text-zinc-400 hover:text-white",
                      )}
                    >
                      Standard
                    </button>
                  </div>
                </div>

                {/* Optional Audio Source Select (Compare) */}
                {audioSelect && (
                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-zinc-800/80">
                    <label
                      htmlFor={audioSelect.id}
                      className="text-zinc-200 font-medium shrink-0"
                    >
                      {audioSelect.label}
                    </label>
                    <select
                      id={audioSelect.id}
                      disabled={isBusy}
                      value={audioSelect.value}
                      onChange={(e) => audioSelect.onChange(e.target.value)}
                      className="h-10 px-3 rounded-xl border border-zinc-800 bg-zinc-900 text-base text-white [color-scheme:dark] outline-none focus:border-zinc-500 cursor-pointer min-w-[140px]"
                    >
                      {audioSelect.options.map((opt) => (
                        <option
                          key={opt.value}
                          value={opt.value}
                          className="bg-zinc-900 text-zinc-100"
                        >
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Audio / Watermark / Freeze-sound Toggles */}
                {toggles && toggles.length > 0 && (
                  <div
                    className={cn(
                      "grid gap-2 pt-2 border-t border-zinc-800/80",
                      toggles.length === 1 ? "grid-cols-1" : "grid-cols-2",
                    )}
                  >
                    {toggles.map((item) => (
                      <label
                        key={item.id}
                        className="min-h-[40px] px-3 rounded-xl border border-zinc-800 bg-zinc-900/60 hover:border-zinc-700 inline-flex items-center justify-between gap-2 cursor-pointer text-zinc-200 select-none"
                      >
                        <span className="truncate">{item.label}</span>
                        <input
                          type="checkbox"
                          disabled={isBusy}
                          checked={item.checked}
                          onChange={(e) => item.onChange(e.target.checked)}
                          className="w-4 h-4 accent-white rounded shrink-0"
                        />
                      </label>
                    ))}
                  </div>
                )}
              </div>

              {/* Render Progress or Primary Export CTA */}
              {progress ? (
                <div className="flex flex-col gap-2.5 p-3.5 rounded-xl border border-zinc-800 bg-zinc-900">
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums text-zinc-200">
                    <span className="truncate">{progress.detail}</span>
                    <span className="font-semibold shrink-0 ml-2">
                      {progress.percent}%
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full bg-white transition-all duration-150"
                      style={{ width: `${progress.percent}%` }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={onCancelExport}
                    className="self-end px-3.5 min-h-[36px] rounded-lg border border-zinc-700 text-zinc-300 hover:text-white text-xs font-medium cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={!webCodecsSupported}
                  onClick={() => {
                    void onStartExport();
                  }}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-white hover:bg-zinc-200 disabled:opacity-35 text-zinc-950 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download size={15} />
                  <span>Export</span>
                </button>
              )}

              {error && (
                <p className="text-xs text-red-400 leading-relaxed">{error}</p>
              )}
            </>
          )}

          {footerSlot}
        </div>
      </div>
    </div>
  );
});
