import { useCallback, useEffect, useRef, useState } from "react";
import {
  copyTextWithFallback,
  shareOrCopyUrl,
  type ShareOrCopyOutcome,
} from "../lib/asr-utils";

export type ShareActionStatus = "idle" | "copied" | "shared" | "failed";

/**
 * Shared transient feedback state (`"idle" | "copied" | "shared" | "failed"`)
 * for Web Share + Clipboard actions with automatic unmount timer cleanup.
 */
export function useShareAction(resetDelayMs = 2000) {
  const [status, setStatus] = useState<ShareActionStatus>("idle");
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null && typeof window !== "undefined") {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const setFeedback = useCallback(
    (next: ShareActionStatus) => {
      clearTimer();
      setStatus(next);
      if (next !== "idle" && typeof window !== "undefined") {
        timerRef.current = window.setTimeout(() => {
          setStatus("idle");
          timerRef.current = null;
        }, resetDelayMs);
      }
    },
    [clearTimer, resetDelayMs],
  );

  const reset = useCallback(() => {
    clearTimer();
    setStatus("idle");
  }, [clearTimer]);

  const triggerCopy = useCallback(
    async (
      text: string,
      options?: { syncFirst?: boolean },
    ): Promise<boolean> => {
      const ok = await copyTextWithFallback(text, options);
      setFeedback(ok ? "copied" : "failed");
      return ok;
    },
    [setFeedback],
  );

  const triggerShare = useCallback(
    async (params: {
      url: string;
      title?: string;
      text?: string;
      copyText?: string;
      coarsePointerOnly?: boolean;
    }): Promise<ShareOrCopyOutcome> => {
      const outcome = await shareOrCopyUrl(params);
      if (outcome === "shared") {
        setFeedback("shared");
      } else if (outcome === "copied") {
        setFeedback("copied");
      } else if (outcome === "failed") {
        setFeedback("failed");
      }
      return outcome;
    },
    [setFeedback],
  );

  return {
    status,
    setFeedback,
    reset,
    triggerCopy,
    triggerShare,
  };
}
