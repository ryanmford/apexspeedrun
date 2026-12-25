import React, { useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, RefreshCw, WifiOff, X } from "lucide-react";
import { cn } from "../../lib/asr-utils";
import { bumpLazyRetryEpoch } from "../../lib/pwa-reload-guard";
import { Z_LAYERS } from "../../lib/z-layers";
import { ThemeContext } from "../../theme-context";

/**
 * Delayed translucent spinner shown only when a lazy modal chunk takes >120ms to load
 * (e.g. cold 4G/cellular tap), giving instant feedback + cancel escape instead of a dead tap.
 */
export function ModalChunkLoadingFallback({
  label = "Loading…",
  theme,
  onCancel,
}: {
  label?: string;
  theme?: "light" | "dark";
  onCancel?: () => void;
}) {
  const ctxTheme = useContext(ThemeContext);
  const resolvedTheme = theme || ctxTheme || "dark";
  const isDark = resolvedTheme === "dark";
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), 120);
    return () => window.clearTimeout(timer);
  }, []);

  if (!visible || typeof document === "undefined") return null;

  return createPortal(
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "fixed inset-0 flex items-center justify-center p-4",
        Z_LAYERS.MODAL_SHELL,
        isDark ? "bg-black/60" : "bg-black/40",
      )}
      onClick={() => onCancel?.()}
    >
      <div
        data-modal-chunk-theme={resolvedTheme}
        className={cn(
          "flex items-center gap-3 rounded-2xl border px-4 py-3 shadow-2xl",
          isDark
            ? "border-white/15 bg-zinc-950 text-zinc-100"
            : "border-black/[0.12] bg-white text-zinc-900",
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <Loader2
          size={18}
          className={cn(
            "animate-spin shrink-0",
            isDark ? "text-orange-400" : "text-orange-600",
          )}
        />
        <span className="font-mono text-xs font-bold uppercase tracking-wider">
          {label}
        </span>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel loading"
            className={cn(
              "ml-1 min-w-[44px] min-h-[44px] -my-2 -mr-2 rounded-xl flex items-center justify-center transition-colors cursor-pointer",
              isDark
                ? "text-zinc-400 hover:text-white hover:bg-white/10"
                : "text-zinc-500 hover:text-zinc-900 hover:bg-black/5",
            )}
          >
            <X size={15} />
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}

interface ModalChunkErrorBoundaryProps {
  children: React.ReactNode;
  title?: string;
  theme?: "light" | "dark";
  onDismiss: () => void;
}

interface ModalChunkErrorBoundaryState {
  hasError: boolean;
  retryNonce: number;
}

/**
 * Isolates dynamic-import chunk failures on portaled modals (Submit, Video, Search,
 * Story Card, Onboarding) so a dropped mobile connection never crashes the underlying
 * map or leaderboard via `GlobalErrorBoundary`.
 */
export class ModalChunkErrorBoundary extends React.Component<
  ModalChunkErrorBoundaryProps,
  ModalChunkErrorBoundaryState
> {
  public static contextType = ThemeContext;
  declare context: React.ContextType<typeof ThemeContext>;

  public state: ModalChunkErrorBoundaryState = {
    hasError: false,
    retryNonce: 0,
  };

  public static getDerivedStateFromError(): Partial<ModalChunkErrorBoundaryState> {
    return { hasError: true };
  }

  public componentDidCatch(error: Error) {
    console.warn("[ASR] Modal chunk failed to load:", error?.message || error);
  }

  private handleRetry = () => {
    bumpLazyRetryEpoch();
    this.setState((prev) => ({
      hasError: false,
      retryNonce: prev.retryNonce + 1,
    }));
  };

  public render() {
    if (!this.state.hasError) {
      return (
        <React.Fragment key={this.state.retryNonce}>
          {this.props.children}
        </React.Fragment>
      );
    }

    if (typeof document === "undefined") return null;
    const resolvedTheme = this.props.theme || this.context || "dark";
    const isDark = resolvedTheme === "dark";
    const isOffline =
      typeof navigator !== "undefined" && navigator.onLine === false;

    return createPortal(
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={this.props.title || "Could not load view"}
        className={cn(
          "fixed inset-0 flex items-center justify-center p-4",
          Z_LAYERS.MODAL_SHELL,
          isDark ? "bg-black/75" : "bg-black/50",
        )}
        onClick={this.props.onDismiss}
      >
        <div
          data-modal-chunk-theme={resolvedTheme}
          className={cn(
            "w-full max-w-sm rounded-2xl border p-5 shadow-2xl space-y-4",
            isDark
              ? "border-white/15 bg-zinc-950 text-zinc-100"
              : "border-black/[0.12] bg-white text-zinc-900",
          )}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div
                className={cn(
                  "w-9 h-9 rounded-xl border flex items-center justify-center shrink-0",
                  isDark
                    ? "bg-amber-500/15 border-amber-500/30 text-amber-400"
                    : "bg-amber-50 border-amber-300 text-amber-700",
                )}
              >
                <WifiOff size={18} />
              </div>
              <div>
                <h3 className="font-display text-base font-black uppercase tracking-tight">
                  {isOffline ? "You’re Offline" : "Connection Interrupted"}
                </h3>
                <p
                  className={cn(
                    "text-xs leading-snug mt-0.5",
                    isDark ? "text-zinc-400" : "text-zinc-600",
                  )}
                >
                  {isOffline
                    ? "Reconnect to load this panel. Your current view is still intact."
                    : "Could not load this panel over your current connection."}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={this.props.onDismiss}
              aria-label="Close dialog"
              className={cn(
                "min-w-[44px] min-h-[44px] -mt-1.5 -mr-1.5 rounded-xl flex items-center justify-center transition-colors cursor-pointer",
                isDark
                  ? "text-zinc-400 hover:text-white hover:bg-white/10"
                  : "text-zinc-500 hover:text-zinc-900 hover:bg-black/5",
              )}
            >
              <X size={16} />
            </button>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={this.props.onDismiss}
              className={cn(
                "min-h-[44px] px-4 rounded-xl border font-mono text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer",
                isDark
                  ? "border-white/15 bg-zinc-900 hover:bg-zinc-800 text-zinc-200"
                  : "border-black/15 bg-zinc-100 hover:bg-zinc-200 text-zinc-800",
              )}
            >
              Close
            </button>
            <button
              type="button"
              onClick={this.handleRetry}
              className="min-h-[44px] px-4 rounded-xl bg-orange-600 hover:bg-orange-500 font-mono text-xs font-black uppercase tracking-wider text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RefreshCw size={13} />
              <span>Retry</span>
            </button>
          </div>
        </div>
      </div>,
      document.body,
    );
  }
}
