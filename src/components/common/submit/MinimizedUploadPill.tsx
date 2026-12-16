import { createPortal } from "react-dom";
import { CheckCircle2, Loader2, Maximize2, X } from "lucide-react";
import { cn } from "../../../lib/asr-utils";

export interface MinimizedUploadPillProps {
  isOpen: boolean;
  isDark: boolean;
  hasCompletedReceipt: boolean;
  isSubmitting: boolean;
  isUploading: boolean;
  uploadPctText: string;
  queuedAutoSubmit: boolean;
  onExpand: () => void;
  onDismissReceipt: () => void;
}

export function MinimizedUploadPill({
  isOpen,
  isDark,
  hasCompletedReceipt,
  isSubmitting,
  isUploading,
  uploadPctText,
  queuedAutoSubmit,
  onExpand,
  onDismissReceipt,
}: MinimizedUploadPillProps) {
  if (!isOpen || typeof document === "undefined") return null;

  return createPortal(
    <div
      className={cn(
        "fixed right-3 sm:right-6 bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] sm:bottom-6 z-[190] flex items-center gap-1 rounded-2xl border shadow-2xl p-1",
        isDark
          ? "bg-zinc-950/95 border-white/15 text-zinc-100"
          : "bg-white/95 border-black/15 text-zinc-900",
      )}
    >
      <button
        type="button"
        onClick={onExpand}
        className="min-h-[44px] px-3 rounded-xl flex items-center gap-2 font-mono text-xs font-black uppercase tracking-wider tabular-nums cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
      >
        {hasCompletedReceipt ? (
          <>
            <CheckCircle2 size={15} className="text-emerald-500 shrink-0" />
            <span>Submitted · View Receipt</span>
          </>
        ) : isSubmitting ? (
          <>
            <Loader2 size={15} className="animate-spin text-orange-500 shrink-0" />
            <span>Submitting...</span>
          </>
        ) : isUploading ? (
          <>
            <Loader2 size={15} className="animate-spin text-orange-500 shrink-0" />
            <span>
              Uploading {uploadPctText}
              {queuedAutoSubmit ? " · Auto-Submit" : ""}
            </span>
          </>
        ) : (
          <>
            <CheckCircle2 size={15} className="text-emerald-500 shrink-0" />
            <span>Clip Ready · Tap to Submit</span>
          </>
        )}
        <Maximize2 size={13} className="opacity-65 shrink-0 ml-0.5" />
      </button>

      {hasCompletedReceipt && (
        <button
          type="button"
          onClick={onDismissReceipt}
          aria-label="Dismiss submission notification"
          className={cn(
            "min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
            isDark
              ? "text-zinc-400 hover:text-white hover:bg-white/10"
              : "text-zinc-500 hover:text-zinc-900 hover:bg-black/5",
          )}
        >
          <X size={15} />
        </button>
      )}
    </div>,
    document.body,
  );
}
