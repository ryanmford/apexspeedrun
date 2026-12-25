import React from "react";
import {
  canAttemptChunkErrorReload,
  getLazyRetryEpoch,
} from "./pwa-reload-guard";

export function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return (
    msg.includes("Failed to fetch dynamically imported module") ||
    msg.includes("Importing a module script failed") ||
    msg.includes("error loading dynamically imported module") ||
    msg.includes("ChunkLoadError") ||
    msg.includes("Loading chunk") ||
    msg.includes("Failed to load module script")
  );
}

const RETRY_DELAYS_MS = [300, 800, 1600] as const;

/**
 * Resilient `React.lazy` wrapper that:
 * 1. Retries transient network / dev-server-restart chunk fetch errors up to 3 times (~2.7s window).
 * 2. Rebuilds the inner `React.lazy` instance whenever `bumpLazyRetryEpoch()` fires (evicting React's permanently cached rejected `_payload` promise).
 * 3. Triggers a safe, cooldown-gated page reload only when online and no modal/upload/Video Lab session blocks auto-reload.
 */
export function lazyWithRetry<P extends object>(
  importer: () => Promise<{ default: React.ComponentType<P> }>,
  retries: number = RETRY_DELAYS_MS.length,
): React.FC<P> {
  const buildLazy = () =>
    React.lazy(async () => {
      let lastError: unknown;
      for (let attempt = 0; attempt <= retries; attempt++) {
        try {
          return await importer();
        } catch (err) {
          lastError = err;
          if (!isChunkLoadError(err)) {
            throw err;
          }
          if (attempt < retries) {
            const delayMs =
              RETRY_DELAYS_MS[attempt] ?? 800 * (attempt + 1);
            await new Promise((resolve) => setTimeout(resolve, delayMs));
          }
        }
      }

      if (canAttemptChunkErrorReload()) {
        window.location.reload();
        return await new Promise<never>(() => {});
      }

      throw lastError;
    });

  let activeEpoch = getLazyRetryEpoch();
  let InnerLazy = buildLazy();

  const RetryableLazy: React.FC<P> = (props) => {
    const currentEpoch = getLazyRetryEpoch();
    if (currentEpoch !== activeEpoch) {
      activeEpoch = currentEpoch;
      InnerLazy = buildLazy();
    }
    return React.createElement(InnerLazy as React.ComponentType<P>, props);
  };

  return RetryableLazy;
}
