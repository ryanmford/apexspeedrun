import React, { Component, ErrorInfo, ReactNode } from "react";
import { AlertCircle, Home, RefreshCw } from "lucide-react";
import { cn } from "../../lib/asr-utils";
import { isChunkLoadError } from "../../lib/lazy-with-retry";
import { bumpLazyRetryEpoch } from "../../lib/pwa-reload-guard";

interface Props {
  children: ReactNode;
  fallbackMessage?: string;
  resetKey?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
  retryNonce: number;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    retryNonce: 0,
  };

  public static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  public componentDidUpdate(prevProps: Readonly<Props>) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      bumpLazyRetryEpoch();
      this.setState((prev) => ({
        hasError: false,
        error: null,
        retryNonce: prev.retryNonce + 1,
      }));
    }
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    if (isChunkLoadError(error)) {
      console.warn("[ASR] View chunk failed to load:", error?.message || error);
      return;
    }
    console.error("Uncaught error:", error, errorInfo);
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
    if (this.state.hasError) {
      const isModuleError = isChunkLoadError(this.state.error);

      return (
        <div className="flex flex-col items-center justify-center p-6 sm:p-10 text-center min-h-[50vh] w-full h-full">
          <div
            className={cn(
              "p-8 sm:p-10 w-full max-w-sm rounded-2xl border flex flex-col items-center justify-center text-center gap-4",
              "theme-panel",
            )}
          >
            <div className="w-14 h-14 rounded-full flex items-center justify-center mb-1 bg-black/5 dark:bg-white/5">
              <AlertCircle size={24} strokeWidth={1.75} className="theme-text-faint" />
            </div>
            <h3 className="text-lg sm:text-xl font-black uppercase tracking-widest theme-text-base">
              {isModuleError ? "CONNECTION INTERRUPTED" : "DISPLAY ERROR"}
            </h3>
            <p className="text-xs font-medium tracking-wide opacity-65 px-2 theme-text-muted">
              {isModuleError
                ? "This view failed to load. Retry or reload to reconnect."
                : this.props.fallbackMessage || "This section failed to render. Reload or return home."}
            </p>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
              {isModuleError && (
                <button
                  type="button"
                  onClick={this.handleRetry}
                  className="min-h-[44px] flex items-center gap-2 px-4 py-2 rounded-xl bg-orange-600 text-white hover:bg-orange-500 transition-colors text-xs font-black uppercase tracking-wider cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                >
                  <RefreshCw size={14} /> Retry
                </button>
              )}
              {isModuleError && (
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="min-h-[44px] flex items-center gap-2 px-4 py-2 rounded-xl bg-black/10 dark:bg-white/10 hover:bg-black/20 dark:hover:bg-white/20 theme-text-base transition-colors text-xs font-black uppercase tracking-wider cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                >
                  Reload
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  bumpLazyRetryEpoch();
                  this.setState({ hasError: false, error: null });
                  window.location.href = "/";
                }}
                className="min-h-[44px] flex items-center gap-2 px-4 py-2 rounded-xl bg-black/10 dark:bg-white/10 hover:bg-black/20 dark:hover:bg-white/20 theme-text-base transition-colors text-xs font-black uppercase tracking-wider cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
              >
                <Home size={14} /> Return Home
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <React.Fragment key={this.state.retryNonce}>
        {this.props.children}
      </React.Fragment>
    );
  }
}
