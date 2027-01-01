import React, { useLayoutEffect, useRef } from "react";
import { cn } from "../../lib/asr-utils";

const playedSessionKeys = new Set<string>();
const lastValuesByKey = new Map<string, number>();

export function resetCountUpSessionKeysForTest(): void {
  playedSessionKeys.clear();
  lastValuesByKey.clear();
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function formatCountValue(
  value: number,
  decimals: number,
  prefix: string,
  suffix: string,
  useGrouping: boolean,
): string {
  const safe = Number.isFinite(value) ? value : 0;
  const numeric =
    decimals > 0
      ? safe.toLocaleString("en-US", {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
          useGrouping,
        })
      : Math.round(safe).toLocaleString("en-US", { useGrouping });
  return `${prefix}${numeric}${suffix}`;
}

export interface CountUpProps {
  end: number;
  duration?: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  useGrouping?: boolean;
  sessionKey?: string;
  reserveSlotWidth?: boolean;
  ariaHidden?: boolean;
  className?: string;
}

const SLOT_WIDTH_CLASSES: Record<number, string> = {
  1: "min-w-[1ch]",
  2: "min-w-[2ch]",
  3: "min-w-[3ch]",
  4: "min-w-[4ch]",
  5: "min-w-[5ch]",
  6: "min-w-[6ch]",
  7: "min-w-[7ch]",
  8: "min-w-[8ch]",
};

export const CountUp = React.memo(
  ({
    end,
    duration = 520,
    decimals = 0,
    prefix = "",
    suffix = "",
    useGrouping = true,
    sessionKey,
    reserveSlotWidth = false,
    ariaHidden = false,
    className,
  }: CountUpProps) => {
    const safeEnd = Number.isFinite(end) ? end : 0;
    const nodeRef = useRef<HTMLSpanElement | null>(null);
    const prevEndRef = useRef<number | null>(
      sessionKey && lastValuesByKey.has(sessionKey)
        ? (lastValuesByKey.get(sessionKey) ?? null)
        : null,
    );

    const finalDisplay = formatCountValue(
      safeEnd,
      decimals,
      prefix,
      suffix,
      useGrouping,
    );

    const alreadyPlayedOnRender = Boolean(
      sessionKey && playedSessionKeys.has(sessionKey),
    );
    const initialDisplay =
      alreadyPlayedOnRender || safeEnd <= 0 || prefersReducedMotion()
        ? finalDisplay
        : formatCountValue(
            prevEndRef.current ?? 0,
            decimals,
            prefix,
            suffix,
            useGrouping,
          );

    useLayoutEffect(() => {
      const el = nodeRef.current;
      if (!el) return;

      const reduced = prefersReducedMotion();
      const hasSessionPlayed = Boolean(
        sessionKey && playedSessionKeys.has(sessionKey),
      );
      const prevValue =
        prevEndRef.current !== null
          ? prevEndRef.current
          : hasSessionPlayed
            ? safeEnd
            : 0;

      prevEndRef.current = safeEnd;
      if (sessionKey && safeEnd > 0) {
        playedSessionKeys.add(sessionKey);
        lastValuesByKey.set(sessionKey, safeEnd);
      }

      if (reduced || duration <= 0 || safeEnd <= 0 || prevValue === safeEnd) {
        el.textContent = finalDisplay;
        return;
      }

      let rafId = 0;
      let startTs: number | null = null;
      const from = prevValue;
      const delta = safeEnd - from;

      el.textContent = formatCountValue(
        from,
        decimals,
        prefix,
        suffix,
        useGrouping,
      );

      const tick = (now: number) => {
        if (startTs === null) startTs = now;
        const elapsed = Math.max(0, now - startTs);
        const progress = Math.min(1, elapsed / duration);
        const eased = 1 - Math.pow(1 - progress, 4);
        const current = from + delta * eased;
        if (nodeRef.current) {
          nodeRef.current.textContent =
            progress >= 1
              ? finalDisplay
              : formatCountValue(
                  current,
                  decimals,
                  prefix,
                  suffix,
                  useGrouping,
                );
        }
        if (progress < 1) {
          rafId = window.requestAnimationFrame(tick);
        }
      };

      rafId = window.requestAnimationFrame(tick);
      return () => {
        if (rafId) window.cancelAnimationFrame(rafId);
      };
    }, [safeEnd, duration, decimals, prefix, suffix, useGrouping, sessionKey, finalDisplay]);

    const slotChars = Math.min(8, Math.max(1, finalDisplay.length));
    const slotWidthCls = reserveSlotWidth
      ? SLOT_WIDTH_CLASSES[slotChars]
      : undefined;

    const slotCls = cn(
      "tabular-nums",
      reserveSlotWidth && "inline-block text-right",
      slotWidthCls,
      className,
    );

    if (ariaHidden) {
      return (
        <span ref={nodeRef} aria-hidden="true" className={slotCls}>
          {initialDisplay}
        </span>
      );
    }

    return (
      <span aria-label={finalDisplay} className={slotCls}>
        <span ref={nodeRef} aria-hidden="true">
          {initialDisplay}
        </span>
      </span>
    );
  },
);
