import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ClipboardPaste,
  Clock,
  Film,
  Link2,
  Loader2,
  Play,
  RotateCcw,
  Upload,
  X,
} from "lucide-react";
import { CONFIG, cn } from "../../../lib/asr-utils";
import {
  createTimeoutSignal,
  extractFirstUrlFromText,
  getSubmitApiUrl,
  parseMediaTimestampSeconds,
  validateAndNormalizeVideoUrl,
  type UploadedClipMeta,
} from "../../../lib/submission-utils";
import {
  formatUploadFileSizeMb,
  type SlotUploadController,
} from "../../../lib/use-direct-video-upload";
import type { UploadCapabilities } from "./types";

export interface VideoProofFieldProps {
  id: string;
  label: string;
  urlValue: string;
  onUrlChange: (next: string) => void;
  startAtText: string;
  onStartAtChange: (next: string) => void;
  capabilities: UploadCapabilities;
  capabilitiesLoading?: boolean;
  uploadedClipMeta?: UploadedClipMeta | null;
  onUploadedClipMetaChange?: (next: UploadedClipMeta | null) => void;
  uploadController: SlotUploadController;
  onPreviewVideo?: (url: string, title?: string) => void;
  courseContext?: string;
  playerContext?: string;
  filmingHint?: string;
  isDark: boolean;
  inputCls: string;
  labelCls: string;
  bodyTextCls: string;
}

function formatDurationShort(sec?: number | null): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return "";
  const rounded = Math.round(sec);
  const mins = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return mins > 0 ? `${mins}:${String(rem).padStart(2, "0")}` : `${rem}s`;
}

export function VideoProofField({
  id,
  label,
  urlValue,
  onUrlChange,
  startAtText,
  onStartAtChange,
  capabilities,
  capabilitiesLoading = false,
  uploadedClipMeta,
  onUploadedClipMetaChange,
  uploadController,
  onPreviewVideo,
  courseContext,
  playerContext,
  isDark,
  inputCls,
  labelCls,
  bodyTextCls,
}: VideoProofFieldProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showInlinePreview, setShowInlinePreview] = useState(false);
  const [editingTimestamp, setEditingTimestamp] = useState(false);
  const [isExpandingPreview, setIsExpandingPreview] = useState(false);

  const {
    uploadPhase,
    uploadProgress,
    uploadedBytes,
    fileName: uploadedFileName,
    fileSize: uploadedFileSize,
    durationSec: videoDurationSec,
    localPreviewUrl,
    statusNote: uploadStatusNote,
    error: uploadError,
    pendingFinalize,
  } = uploadController.state;

  const isUploading = uploadPhase !== null;

  useEffect(() => {
    if (!localPreviewUrl) {
      setShowInlinePreview(false);
    }
  }, [localPreviewUrl]);

  const parsedStartSec = useMemo(
    () => parseMediaTimestampSeconds(startAtText),
    [startAtText],
  );

  const validation = useMemo(() => {
    if (!urlValue.trim()) return null;
    return validateAndNormalizeVideoUrl(
      urlValue,
      parsedStartSec,
      capabilities.publicOrigin,
    );
  }, [urlValue, parsedStartSec, capabilities.publicOrigin]);

  const isUploadedClip = Boolean(
    uploadedClipMeta &&
      urlValue.trim() &&
      urlValue.trim() === uploadedClipMeta.url,
  );

  // Auto-expand Instagram /share/... links in background when pasted
  useEffect(() => {
    if (!validation?.ok || !validation.needsCanonicalExpand) return;
    let cancelled = false;
    (async () => {
      try {
        const resp = await fetch(getSubmitApiUrl("/api/submit/expand-video"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: validation.normalizedUrl }),
          signal: createTimeoutSignal(8000),
        });
        const json = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          normalizedUrl?: string;
        } | null;
        if (!cancelled && resp.ok && json?.ok && json.normalizedUrl) {
          onUrlChange(json.normalizedUrl);
        }
      } catch {
        // keep original share URL if offline/static
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [validation, onUrlChange]);

  const handleFileChosen = (file: File | undefined) => {
    if (!file) return;
    setShowInlinePreview(false);
    void uploadController.startFileUpload(file, {
      course: courseContext,
      player: playerContext,
    });
  };

  const handleClearUploadedClip = () => {
    setShowInlinePreview(false);
    uploadController.clearClip();
    onUploadedClipMetaChange?.(null);
    onUrlChange("");
  };

  const handlePasteFromClipboard = async () => {
    try {
      if (!navigator.clipboard?.readText) return;
      const text = await navigator.clipboard.readText();
      const extracted = extractFirstUrlFromText(text) || text.trim();
      if (extracted) {
        uploadController.clearError();
        onUrlChange(extracted);
      }
    } catch {
      // clipboard permission denied — user can paste manually
    }
  };

  const handleTestPreview = async () => {
    if (!validation?.ok) return;
    if (localPreviewUrl) {
      setShowInlinePreview((v) => !v);
      return;
    }
    if (validation.needsCanonicalExpand) {
      setIsExpandingPreview(true);
      try {
        const resp = await fetch(getSubmitApiUrl("/api/submit/expand-video"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: validation.normalizedUrl }),
          signal: createTimeoutSignal(8000),
        });
        const json = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          normalizedUrl?: string;
        } | null;
        if (resp.ok && json?.ok && json.normalizedUrl) {
          onUrlChange(json.normalizedUrl);
          onPreviewVideo?.(json.normalizedUrl, label);
          return;
        }
      } catch {
        // fall through
      } finally {
        setIsExpandingPreview(false);
      }
    }
    onPreviewVideo?.(validation.normalizedUrl, label);
  };

  const hasValidLink = Boolean(validation?.ok);
  const canDirectUpload = capabilities.directUpload || capabilitiesLoading;
  const showIdleDualInputs = !isUploading && !isUploadedClip && !hasValidLink;
  const supportsTimestamp =
    validation?.ok &&
    (validation.platform === "youtube" || validation.platform === "vimeo");

  const localPreviewModal =
    showInlinePreview && localPreviewUrl && typeof document !== "undefined"
      ? createPortal(
          <div
            className="fixed inset-0 z-[260] flex items-center justify-center p-4 bg-black/85"
            role="dialog"
            aria-modal="true"
            aria-label="Preview uploaded video"
            onClick={() => setShowInlinePreview(false)}
          >
            <div
              className="relative w-full max-w-lg rounded-2xl overflow-hidden bg-zinc-950 border border-white/15 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-white/10">
                <span className="font-mono text-xs font-black uppercase tracking-wider text-zinc-200 truncate">
                  {uploadedFileName || uploadedClipMeta?.fileName || "Raw Video Preview"}
                </span>
                <button
                  type="button"
                  onClick={() => setShowInlinePreview(false)}
                  aria-label="Close video preview"
                  className="min-w-[40px] min-h-[40px] -mr-1.5 rounded-xl flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                >
                  <X size={16} />
                </button>
              </div>
              <video
                src={localPreviewUrl}
                controls
                autoPlay
                playsInline
                className="w-full max-h-[70dvh] bg-black object-contain"
              />
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <div className="space-y-1.5">
      {localPreviewModal}

      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className={labelCls}>
          {label}
        </label>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="video/mp4,video/quicktime,video/webm,video/x-m4v,video/3gpp,video/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFileChosen(f);
          e.target.value = "";
        }}
      />

      {/* IDLE STATE: #1 Raw Video Upload Primary CTA + #2 Video Link Secondary Input */}
      {showIdleDualInputs && (
        <div className="space-y-1.5">
          {canDirectUpload ? (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={cn(
                "w-full min-h-[56px] rounded-xl border-2 border-dashed px-3 py-2 flex items-center gap-2.5 text-left transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                isDark
                  ? "bg-orange-500/[0.08] border-orange-500/40 hover:bg-orange-500/[0.14] hover:border-orange-500/65"
                  : "bg-orange-50/90 border-orange-500/40 hover:bg-orange-100/75 hover:border-orange-500/65",
              )}
            >
              <div className="w-9 h-9 rounded-lg bg-orange-600 text-white flex items-center justify-center shrink-0">
                <Upload size={18} />
              </div>
              <div className="flex-1 min-w-0 space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <span className="font-display text-xs sm:text-sm font-black uppercase tracking-tight">
                      Upload Raw Video
                    </span>
                    <span className="font-mono text-[10px] font-black uppercase tracking-wider text-orange-500 shrink-0">
                      · Best
                    </span>
                  </div>
                  <span className="font-mono text-[11px] font-black uppercase text-orange-500 inline-flex items-center gap-1 shrink-0 whitespace-nowrap">
                    <span>Choose</span>
                    <ArrowRight size={11} strokeWidth={2.5} className="shrink-0" />
                  </span>
                </div>
                <div className={cn("text-[11px] leading-snug", bodyTextCls)}>
                  Camera roll MP4/MOV · Frame-accurate · {capabilities.maxMb}MB
                </div>
              </div>
            </button>
          ) : (
            <a
              href={CONFIG.LINKS.DRIVE_UPLOAD}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                "w-full min-h-[54px] rounded-xl border-2 border-dashed px-3 py-2 flex items-center gap-2.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                isDark
                  ? "bg-orange-500/[0.08] border-orange-500/40 hover:bg-orange-500/[0.14]"
                  : "bg-orange-50/90 border-orange-500/40 hover:bg-orange-100/75",
              )}
            >
              <div className="w-9 h-9 rounded-lg bg-orange-600 text-white flex items-center justify-center shrink-0">
                <Upload size={18} />
              </div>
              <div className="flex-1 min-w-0 space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-display text-xs sm:text-sm font-black uppercase tracking-tight">
                    Upload Raw Video to ASR Drive
                  </div>
                  <ArrowUpRight size={14} className="text-orange-500 shrink-0" />
                </div>
                <div className={cn("text-[11px] leading-snug", bodyTextCls)}>
                  {localPreviewUrl && uploadedFileName ? (
                    <span className="inline-flex items-center gap-1 flex-wrap">
                      <Film size={11} className="text-orange-500 shrink-0" />
                      <span>Drop {uploadedFileName} → paste link below</span>
                    </span>
                  ) : (
                    "Drop raw MP4/MOV → paste share link below"
                  )}
                </div>
              </div>
            </a>
          )}

          {/* #2 Priority: Slim Video Link Row */}
          <div className="relative flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Link2
                size={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 opacity-45"
              />
              <input
                id={id}
                type="url"
                value={urlValue}
                onChange={(e) => {
                  if (uploadError) uploadController.clearError();
                  onUrlChange(e.target.value);
                }}
                onPaste={(e) => {
                  const pasted = e.clipboardData?.getData("text");
                  const extracted = pasted ? extractFirstUrlFromText(pasted) : "";
                  if (extracted && extracted !== pasted?.trim()) {
                    e.preventDefault();
                    if (uploadError) uploadController.clearError();
                    onUrlChange(extracted);
                  }
                }}
                placeholder="or paste YouTube, IG, etc..."
                aria-label={label}
                className={cn(inputCls, "min-h-[42px] pl-8", urlValue && "pr-9")}
              />
              {urlValue && (
                <button
                  type="button"
                  onClick={() => onUrlChange("")}
                  aria-label="Clear video link"
                  className="absolute right-0 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center opacity-60 hover:opacity-100 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-lg"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {!urlValue && (
              <button
                type="button"
                onClick={() => void handlePasteFromClipboard()}
                aria-label="Paste video link from clipboard"
                className={cn(
                  "min-h-[42px] px-2.5 rounded-xl border font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center gap-1 shrink-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isDark
                    ? "bg-zinc-900 border-white/12 text-zinc-200 hover:bg-zinc-800"
                    : "bg-zinc-100 border-black/12 text-zinc-800 hover:bg-zinc-200",
                )}
              >
                <ClipboardPaste size={13} className="text-orange-500" />
                <span>Paste</span>
              </button>
            )}
          </div>

          {validation && validation.ok === false && (
            <div
              role="alert"
              className={cn(
                "rounded-xl border px-2.5 py-1.5 text-[11px] flex items-center gap-2",
                isDark
                  ? "bg-rose-500/10 border-rose-500/35 text-rose-200"
                  : "bg-rose-50 border-rose-300 text-rose-900",
              )}
            >
              <AlertCircle size={13} className="text-rose-500 shrink-0" />
              <span className="leading-tight line-clamp-2">{validation.error}</span>
            </div>
          )}
        </div>
      )}

      {/* ACTIVE UPLOAD STATE: Compact Single-Row Progress Card */}
      {isUploading && (
        <div
          className={cn(
            "rounded-xl border px-3 py-2 space-y-1.5",
            isDark
              ? "bg-orange-500/[0.08] border-orange-500/35"
              : "bg-orange-50 border-orange-300",
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Loader2 size={15} className="animate-spin text-orange-500 shrink-0" />
              <div className="min-w-0">
                <div className="font-mono text-xs font-black uppercase tracking-wider truncate tabular-nums">
                  {uploadStatusNote ||
                    (uploadPhase === "finalizing"
                      ? "Finalizing raw video..."
                      : `Uploading raw video · ${uploadProgress ?? 0}%`)}
                </div>
                <div className={cn("text-[11px] truncate tabular-nums", bodyTextCls)}>
                  {uploadedFileName || "run.mp4"}
                  {uploadedFileSize
                    ? ` · ${formatUploadFileSizeMb(uploadedBytes)} / ${formatUploadFileSizeMb(uploadedFileSize)}`
                    : ""}
                  {videoDurationSec ? ` · ${formatDurationShort(videoDurationSec)}` : ""}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {localPreviewUrl && (
                <button
                  type="button"
                  onClick={() => setShowInlinePreview(true)}
                  aria-label="Preview local video clip while uploading"
                  className={cn(
                    "min-h-[38px] px-2.5 rounded-lg font-mono text-[10px] font-black uppercase inline-flex items-center gap-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                    isDark
                      ? "bg-white/[0.08] hover:bg-white/[0.14] text-zinc-100"
                      : "bg-black/[0.06] hover:bg-black/[0.1] text-zinc-900",
                  )}
                >
                  <Play size={11} />
                  <span>Play</span>
                </button>
              )}
              <button
                type="button"
                onClick={uploadController.cancelUpload}
                aria-label="Cancel video upload"
                className={cn(
                  "min-h-[38px] px-2.5 rounded-lg border font-mono text-[10px] font-black uppercase tracking-wider shrink-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isDark
                    ? "bg-zinc-900 border-white/15 text-zinc-200 hover:bg-zinc-800"
                    : "bg-white border-black/15 text-zinc-800 hover:bg-zinc-100",
                )}
              >
                Cancel
              </button>
            </div>
          </div>
          <div
            className={cn(
              "h-1 w-full rounded-full overflow-hidden",
              isDark ? "bg-zinc-900" : "bg-orange-200/60",
            )}
          >
            <div
              className="h-full bg-orange-500 transition-all duration-200 rounded-full"
              style={{ width: `${Math.max(4, uploadProgress ?? 4)}%` }}
            />
          </div>
        </div>
      )}

      {/* COMPLETED RAW UPLOAD STATE: Single Compact Bar */}
      {!isUploading && isUploadedClip && (
        <div
          className={cn(
            "rounded-xl border px-3 py-2 flex items-center justify-between gap-2",
            isDark
              ? "bg-emerald-500/10 border-emerald-500/30"
              : "bg-emerald-50 border-emerald-200",
          )}
        >
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 size={16} className="text-emerald-500 shrink-0" />
            <div className="min-w-0">
              <div className="font-mono text-[11px] font-black uppercase tracking-wider text-emerald-500 truncate">
                Raw Video Ready
              </div>
              <div className={cn("text-[11px] truncate tabular-nums", bodyTextCls)}>
                {uploadedFileName || uploadedClipMeta?.fileName || "Uploaded video"}
                {uploadedFileSize || uploadedClipMeta?.sizeBytes
                  ? ` · ${formatUploadFileSizeMb(uploadedFileSize ?? uploadedClipMeta?.sizeBytes)}`
                  : ""}
                {videoDurationSec || uploadedClipMeta?.durationSec
                  ? ` · ${formatDurationShort(videoDurationSec ?? uploadedClipMeta?.durationSec)}`
                  : ""}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {(localPreviewUrl || onPreviewVideo) && (
              <button
                type="button"
                onClick={() => {
                  if (localPreviewUrl) {
                    setShowInlinePreview(true);
                  } else if (uploadedClipMeta?.url) {
                    onPreviewVideo?.(uploadedClipMeta.url, label);
                  }
                }}
                className={cn(
                  "min-h-[38px] px-2.5 rounded-lg font-mono text-[10px] font-black uppercase inline-flex items-center gap-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isDark
                    ? "bg-white/[0.1] hover:bg-white/[0.16] text-zinc-100"
                    : "bg-black/[0.07] hover:bg-black/[0.12] text-zinc-900",
                )}
              >
                <Play size={11} />
                <span>Play</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleClearUploadedClip}
              aria-label="Remove uploaded video"
              className="min-w-[38px] min-h-[38px] rounded-lg flex items-center justify-center opacity-70 hover:opacity-100 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      {/* VALID LINK STATE: Single Compact Bar (with zero-shift inline timestamp swap & raw upgrade action) */}
      {!isUploading && !isUploadedClip && validation?.ok && (
        <div
          className={cn(
            "rounded-xl border px-3 py-1.5 min-h-[48px] flex items-center justify-between gap-2",
            isDark
              ? "bg-emerald-500/10 border-emerald-500/25"
              : "bg-emerald-50 border-emerald-200",
          )}
        >
          {editingTimestamp && supportsTimestamp ? (
            <>
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <Clock size={14} className="text-orange-500 shrink-0" />
                <label
                  htmlFor={`${id}-start`}
                  className="font-mono text-[11px] font-bold uppercase tracking-wider whitespace-nowrap"
                >
                  Start:
                </label>
                <input
                  id={`${id}-start`}
                  type="text"
                  value={startAtText}
                  onChange={(e) => onStartAtChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      setEditingTimestamp(false);
                    }
                  }}
                  placeholder="1:24"
                  autoFocus
                  className={cn(inputCls, "min-h-[36px] py-1 px-2.5 w-24 font-mono")}
                />
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {startAtText && (
                  <button
                    type="button"
                    onClick={() => {
                      onStartAtChange("");
                      setEditingTimestamp(false);
                    }}
                    className="min-h-[36px] px-2 rounded-lg font-mono text-[10px] font-bold uppercase opacity-75 hover:opacity-100 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditingTimestamp(false)}
                  className="min-h-[36px] px-2.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white font-mono text-[10px] font-black uppercase cursor-pointer"
                >
                  Done
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 size={16} className="text-emerald-500 shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono text-[11px] font-black uppercase tracking-wider text-emerald-500 truncate">
                      {validation.platform === "youtube"
                        ? "YouTube Ready"
                        : validation.platform === "gdrive"
                          ? "Drive Link Ready"
                          : validation.platform === "vimeo"
                            ? "Vimeo Ready"
                            : validation.platform === "instagram"
                              ? "Instagram Ready"
                              : "Video Link Ready"}
                    </span>
                    {startAtText.trim() && supportsTimestamp && (
                      <span className="font-mono text-[10px] font-bold opacity-75 shrink-0 tabular-nums">
                        · @{startAtText.trim()}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 min-w-0 text-[11px]">
                    {canDirectUpload ? (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="text-orange-500 hover:underline font-semibold inline-flex items-center gap-1 max-w-full cursor-pointer text-left"
                      >
                        <span className="truncate">Have the raw file? Upload instead</span>
                        <ArrowRight size={11} strokeWidth={2.5} className="shrink-0" />
                      </button>
                    ) : (
                      <span className={cn("break-all line-clamp-1", bodyTextCls)}>
                        {validation.notice || validation.normalizedUrl}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {supportsTimestamp && (
                  <button
                    type="button"
                    onClick={() => setEditingTimestamp(true)}
                    aria-label="Set video start timestamp"
                    className={cn(
                      "min-h-[38px] px-2 rounded-lg font-mono text-[10px] font-black uppercase inline-flex items-center gap-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
                      isDark
                        ? "bg-white/[0.08] hover:bg-white/[0.14] text-zinc-200"
                        : "bg-black/[0.06] hover:bg-black/[0.1] text-zinc-800",
                    )}
                  >
                    <Clock size={11} />
                    <span>{startAtText.trim() ? "Time" : "+ Start"}</span>
                  </button>
                )}

                {onPreviewVideo && (
                  <button
                    type="button"
                    onClick={() => void handleTestPreview()}
                    disabled={isExpandingPreview}
                    className={cn(
                      "min-h-[38px] px-2.5 rounded-lg font-mono text-[10px] font-black uppercase inline-flex items-center gap-1 cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                      isDark
                        ? "bg-white/[0.1] hover:bg-white/[0.16] text-zinc-100"
                        : "bg-black/[0.07] hover:bg-black/[0.12] text-zinc-800",
                    )}
                  >
                    {isExpandingPreview ? (
                      <Loader2 size={11} className="animate-spin" />
                    ) : (
                      <Play size={11} />
                    )}
                    <span>Play</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onUrlChange("");
                    onStartAtChange("");
                    setEditingTimestamp(false);
                  }}
                  aria-label="Clear video link"
                  className="min-w-[38px] min-h-[38px] rounded-lg flex items-center justify-center opacity-70 hover:opacity-100 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                >
                  <X size={15} />
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {uploadError && (
        <div
          role="alert"
          className={cn(
            "rounded-xl border px-2.5 py-2 text-xs flex items-center justify-between gap-2",
            isDark
              ? "bg-rose-500/10 border-rose-500/35 text-rose-200"
              : "bg-rose-50 border-rose-500/35 text-rose-800",
          )}
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle size={14} className="shrink-0 mt-0.5 text-rose-500" />
            <span className="leading-tight line-clamp-2">{uploadError}</span>
          </div>
          {pendingFinalize && (
            <button
              type="button"
              onClick={() => void uploadController.retryFinalize()}
              className="shrink-0 min-h-[38px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-mono text-[10px] font-black uppercase inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw size={12} />
              <span>Retry</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
