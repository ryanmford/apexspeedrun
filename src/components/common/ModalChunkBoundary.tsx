import React, { useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Loader2, RefreshCw, WifiOff, X } from "lucide-react";
import { useModalBehavior } from "../../hooks/useModalBehavior";
import { cn } from "../../lib/asr-utils";
import { isChunkLoadError } from "../../lib/lazy-with-retry";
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
      data-asr-no-page-zoom="true"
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

function ModalChunkErrorDialog({
  title,
  resolvedTheme,
  error,
  onDismiss,
  onRetry,
}: {
  title?: string;
  resolvedTheme: "light" | "dark";
  error: Error | null;
  onDismiss: () => void;
  onRetry: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalBehavior(true, onDismiss, dialogRef, {
    topChrome: resolvedTheme === "dark" ? "dark" : "scrim",
  });

  if (typeof document === "undefined") return null;
  const isDark = resolvedTheme === "dark";
  const isOffline =
    typeof navigator !== "undefined" && navigator.onLine === false;
  const isChunkErr = !error || isChunkLoadError(error);

  const heading = !isChunkErr
    ? "Could Not Open Panel"
    : isOffline
      ? "You’re Offline"
      : "Connection Interrupted";
  const bodyCopy = !isChunkErr
    ? "This panel hit an unexpected error. Retry or close without losing your current view."
    : isOffline
      ? "Reconnect to load this panel. Your current view is still intact."
      : "Could not load this panel over your current connection.";

  return createPortal(
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label={title || "Could not load view"}
      data-asr-no-page-zoom="true"
      className={cn(
        "fixed inset-0 flex items-center justify-center px-4 pt-[max(1rem,calc(var(--safe-top)+0.5rem))] pb-[max(1rem,calc(var(--safe-bottom)+0.5rem))]",
        Z_LAYERS.MODAL_SHELL,
        isDark ? "bg-black/75" : "bg-black/50",
      )}
      onClick={onDismiss}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        data-modal-chunk-theme={resolvedTheme}
        className={cn(
          "w-full max-w-sm rounded-2xl border p-5 shadow-2xl space-y-4 outline-none",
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
              {isChunkErr ? <WifiOff size={18} /> : <AlertTriangle size={18} />}
            </div>
            <div>
              <h3 className="font-display text-base font-black uppercase tracking-tight">
                {heading}
              </h3>
              <p
                className={cn(
                  "text-xs leading-snug mt-0.5",
                  isDark ? "text-zinc-400" : "text-zinc-600",
                )}
              >
                {bodyCopy}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close dialog"
            className={cn(
              "min-w-[44px] min-h-[44px] -mt-1.5 -mr-1.5 rounded-xl flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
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
            onClick={onDismiss}
            className={cn(
              "min-h-[44px] px-4 rounded-xl border font-mono text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
              isDark
                ? "border-white/15 bg-zinc-900 hover:bg-zinc-800 text-zinc-200"
                : "border-black/15 bg-zinc-100 hover:bg-zinc-200 text-zinc-800",
            )}
          >
            Close
          </button>
          <button
            type="button"
            onClick={onRetry}
            className="min-h-[44px] px-4 rounded-xl bg-orange-600 hover:bg-orange-500 font-mono text-xs font-black uppercase tracking-wider text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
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

interface ModalChunkErrorBoundaryProps {
  children: React.ReactNode;
  title?: string;
  theme?: "light" | "dark";
  isOpen?: boolean;
  onDismiss: () => void;
}

interface ModalChunkErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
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
    error: null,
    retryNonce: 0,
  };

  public static getDerivedStateFromError(
    error: Error,
  ): Partial<ModalChunkErrorBoundaryState> {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error) {
    console.warn("[ASR] Modal chunk failed to load:", error?.message || error);
  }

  private handleRetry = () => {
    bumpLazyRetryEpoch();
    this.setState((prev) => ({
      hasError: false,
      error: null,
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

    if (this.props.isOpen === false) {
      return null;
    }

    const resolvedTheme = this.props.theme || this.context || "dark";
    return (
      <ModalChunkErrorDialog
        title={this.props.title}
        resolvedTheme={resolvedTheme}
        error={this.state.error}
        onDismiss={this.props.onDismiss}
        onRetry={this.handleRetry}
      />
    );
  }
}

interface InlineChunkErrorBoundaryProps {
  children: React.ReactNode;
  label?: string;
  isDark?: boolean;
  resetKey?: string;
}

interface InlineChunkErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  retryNonce: number;
}

/**
 * Protects nested lazy sub-views inside an already-open modal (e.g. `SubmitCourseForm`,
 * `SubmitConfirmation`, `SubmitReceiptsSection` inside `ASRSubmitModal`) so a transient
 * cellular drop while switching tabs never unmounts the parent modal or wipes draft state.
 */
export class InlineChunkErrorBoundary extends React.Component<
  InlineChunkErrorBoundaryProps,
  InlineChunkErrorBoundaryState
> {
  public static contextType = ThemeContext;
  declare context: React.ContextType<typeof ThemeContext>;

  public state: InlineChunkErrorBoundaryState = {
    hasError: false,
    error: null,
    retryNonce: 0,
  };

  public static getDerivedStateFromError(
    error: Error,
  ): Partial<InlineChunkErrorBoundaryState> {
    return { hasError: true, error };
  }

  public componentDidUpdate(prevProps: InlineChunkErrorBoundaryProps) {
    if (
      this.state.hasError &&
      this.props.resetKey !== undefined &&
      prevProps.resetKey !== this.props.resetKey
    ) {
      this.setState({ hasError: false, error: null });
    }
  }

  public componentDidCatch(error: Error) {
    console.warn("[ASR] Inline sub-chunk failed to load:", error?.message || error);
  }

  private handleRetry = () => {
    bumpLazyRetryEpoch();
    this.setState((prev) => ({
      hasError: false,
      error: null,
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

    const isDark =
      this.props.isDark ?? (this.context ? this.context === "dark" : true);
    const isOffline =
      typeof navigator !== "undefined" && navigator.onLine === false;
    const isChunkErr = !this.state.error || isChunkLoadError(this.state.error);

    return (
      <div
        role="alert"
        className={cn(
          "rounded-2xl border p-4 space-y-3 my-2",
          isDark
            ? "border-white/15 bg-zinc-900/80 text-zinc-100"
            : "border-black/[0.12] bg-zinc-50 text-zinc-900",
        )}
      >
        <div className="flex items-start gap-2.5">
          <div
            className={cn(
              "w-8 h-8 rounded-xl border flex items-center justify-center shrink-0",
              isDark
                ? "bg-amber-500/15 border-amber-500/30 text-amber-400"
                : "bg-amber-50 border-amber-300 text-amber-700",
            )}
          >
            {isChunkErr ? <WifiOff size={16} /> : <AlertTriangle size={16} />}
          </div>
          <div className="min-w-0 flex-1">
            <h4 className="font-display text-sm font-black uppercase tracking-tight">
              {!isChunkErr
                ? `Could Not Load ${this.props.label || "Tab"}`
                : isOffline
                  ? "Offline — Draft Preserved"
                  : "Connection Interrupted"}
            </h4>
            <p
              className={cn(
                "text-xs leading-snug mt-0.5",
                isDark ? "text-zinc-400" : "text-zinc-600",
              )}
            >
              {isChunkErr
                ? "Your entries in this window are still safe. Reconnect and tap Retry."
                : "An unexpected error occurred in this view. Tap Retry to reload it."}
            </p>
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            onClick={this.handleRetry}
            className="min-h-[44px] px-4 rounded-xl bg-orange-600 hover:bg-orange-500 font-mono text-xs font-black uppercase tracking-wider text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
          >
            <RefreshCw size={13} />
            <span>Retry</span>
          </button>
        </div>
      </div>
    );
  }
}
