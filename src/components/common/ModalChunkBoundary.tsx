import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, RefreshCw, WifiOff, X } from "lucide-react";
import { bumpLazyRetryEpoch } from "../../lib/pwa-reload-guard";
import { Z_LAYERS } from "../../lib/z-layers";

/**
 * Delayed translucent spinner shown only when a lazy modal chunk takes >120ms to load
 * (e.g. cold 4G/cellular tap), giving instant feedback + cancel escape instead of a dead tap.
 */
export function ModalChunkLoadingFallback({
  label = "Loading…",
  onCancel,
}: {
  label?: string;
  onCancel?: () => void;
}) {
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
      className={`fixed inset-0 ${Z_LAYERS.MODAL_SHELL} flex items-center justify-center bg-black/60 p-4`}
      onClick={() => onCancel?.()}
    >
      <div
        className="flex items-center gap-3 rounded-2xl border border-white/15 bg-zinc-950 px-4 py-3 text-zinc-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <Loader2 size={18} className="animate-spin text-orange-500 shrink-0" />
        <span className="font-mono text-xs font-bold uppercase tracking-wider">
          {label}
        </span>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel loading"
            className="ml-1 min-w-[44px] min-h-[44px] -my-2 -mr-2 rounded-xl flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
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
    const isOffline =
      typeof navigator !== "undefined" && navigator.onLine === false;

    return createPortal(
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={this.props.title || "Could not load view"}
        className={`fixed inset-0 ${Z_LAYERS.MODAL_SHELL} flex items-center justify-center bg-black/75 p-4`}
        onClick={this.props.onDismiss}
      >
        <div
          className="w-full max-w-sm rounded-2xl border border-white/15 bg-zinc-950 p-5 text-zinc-100 shadow-2xl space-y-4"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                <WifiOff size={18} />
              </div>
              <div>
                <h3 className="font-display text-base font-black uppercase tracking-tight">
                  {isOffline ? "You’re Offline" : "Connection Interrupted"}
                </h3>
                <p className="text-xs text-zinc-400 leading-snug mt-0.5">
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
              className="min-w-[44px] min-h-[44px] -mt-1.5 -mr-1.5 rounded-xl flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={this.props.onDismiss}
              className="min-h-[44px] px-4 rounded-xl border border-white/15 bg-zinc-900 hover:bg-zinc-800 font-mono text-xs font-bold uppercase tracking-wider text-zinc-200 transition-colors cursor-pointer"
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
