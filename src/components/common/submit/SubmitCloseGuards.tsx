import React from "react";
import { Minimize2, RotateCcw, WifiOff } from "lucide-react";
import { cn } from "../../../lib/asr-utils";

export interface SubmitCloseGuardsProps {
  confirmDiscard: boolean;
  isDark: boolean;
  isAnyUploading: boolean;
  pillUploadPctText: string;
  onStay: () => void;
  onMinimize: () => void;
  onCancelUploadAndClose: () => void;
  onConfirmClose: () => void;
  isOnline: boolean;
  networkRetryMode: "run" | "course" | null;
  hasCompletedReceipt: boolean;
  isSubmitting: boolean;
  onRetryNetworkSubmit: () => void;
}

export const SubmitCloseGuards = React.memo(
  ({
    confirmDiscard,
    isDark,
    isAnyUploading,
    pillUploadPctText,
    onStay,
    onMinimize,
    onCancelUploadAndClose,
    onConfirmClose,
    isOnline,
    networkRetryMode,
    hasCompletedReceipt,
    isSubmitting,
    onRetryNetworkSubmit,
  }: SubmitCloseGuardsProps) => {
    return (
      <>
        {confirmDiscard && (
          <>
            <div
              className="absolute inset-0 z-40 bg-black/45"
              onClick={onStay}
              aria-hidden="true"
            />
            <div
              role="alert"
              className={cn(
                "absolute inset-x-3 top-3 z-50 rounded-xl border p-3 space-y-2.5 shadow-2xl",
                isDark
                  ? "bg-zinc-950 border-amber-500/45 text-amber-200"
                  : "bg-amber-50 border-amber-400 text-amber-950",
              )}
            >
              <p className="text-xs font-bold leading-snug">
                {isAnyUploading
                  ? `Video upload in progress (${pillUploadPctText}). Minimize to keep uploading while you browse, or cancel the upload?`
                  : "Close form? Your draft stays saved for 6 hours."}
              </p>
              <div className="flex items-center justify-end gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={onStay}
                  className={cn(
                    "min-h-[40px] px-3 rounded-lg border font-mono text-[11px] font-black uppercase tracking-wider cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                    isDark
                      ? "bg-zinc-900 border-white/15 text-zinc-100 hover:bg-zinc-800"
                      : "bg-white border-black/15 text-zinc-900 hover:bg-zinc-100",
                  )}
                >
                  Stay
                </button>

                {isAnyUploading ? (
                  <>
                    <button
                      type="button"
                      onClick={onMinimize}
                      className="min-h-[40px] px-3 rounded-lg bg-orange-600 hover:bg-orange-500 text-white font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                    >
                      <Minimize2 size={13} />
                      <span>Minimize</span>
                    </button>
                    <button
                      type="button"
                      onClick={onCancelUploadAndClose}
                      className="min-h-[40px] px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-mono text-[11px] font-black uppercase tracking-wider cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                    >
                      Cancel Upload
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={onConfirmClose}
                    className="min-h-[40px] px-3 rounded-lg bg-orange-600 hover:bg-orange-500 text-white font-mono text-[11px] font-black uppercase tracking-wider cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                  >
                    Close
                  </button>
                )}
              </div>
            </div>
          </>
        )}

        {(!isOnline || networkRetryMode !== null) && !hasCompletedReceipt && (
          <div
            role="status"
            className={cn(
              "rounded-xl border px-3 py-2 flex items-center justify-between gap-2.5 text-xs",
              !isOnline
                ? isDark
                  ? "bg-amber-500/10 border-amber-500/35 text-amber-200"
                  : "bg-amber-50 border-amber-300 text-amber-950"
                : isDark
                  ? "bg-orange-500/10 border-orange-500/35 text-orange-100"
                  : "bg-orange-50 border-orange-300 text-orange-950",
            )}
          >
            <div className="flex items-center gap-2 min-w-0">
              <WifiOff
                size={14}
                className={cn(
                  "shrink-0",
                  !isOnline ? "text-amber-500" : "text-orange-500",
                )}
              />
              <span className="font-medium leading-snug">
                {!isOnline
                  ? "Offline — your clip & details stay saved here until signal returns."
                  : "Back online — tap Retry Now to finish submitting with your saved ID."}
              </span>
            </div>
            {isOnline && networkRetryMode !== null && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onRetryNetworkSubmit}
                className="shrink-0 min-h-[38px] px-3 rounded-lg bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white font-mono text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
              >
                <RotateCcw size={12} />
                <span>Retry Now</span>
              </button>
            )}
          </div>
        )}
      </>
    );
  },
);
