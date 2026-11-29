import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  cn,
  formatFlagsWithSpace,
  getCombinedFlags,
} from "../../lib/asr-utils";
import { useDataStore } from "../../store/useDataStore";
import type { RecentFeedItem } from "../../types";

interface ASRLiveTickerProps {
  onEntityClick: (
    type: string,
    data: Record<string, unknown> | { name?: string; pKey?: string },
  ) => void;
  theme: "light" | "dark";
  className?: string;
}

const MIN_LOOP_ITEMS = 20;
const SCROLL_SPEED_PX_PER_SEC = 60;

interface TickerEntry {
  key: string;
  item: RecentFeedItem;
  timeString: string;
  courseFlag: string;
  courseName: string;
  athleteFlag: string;
  playerName: string;
  rank: number;
  resultVal: string;
  fires: number;
}

export const ASRLiveTicker = React.memo(
  ({ onEntityClick, theme, className }: ASRLiveTickerProps) => {
    const useDarkSurface = theme === "dark";
    const rawFeed = useDataStore((s) => s.recentFeed);
    const viewportRef = useRef<HTMLDivElement>(null);
    const firstSetRef = useRef<HTMLDivElement>(null);
    const posRef = useRef(0);
    const lastIntScrollRef = useRef(-1);
    const loopWidthRef = useRef(0);
    const isPausedRef = useRef(false);
    const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
      if (typeof window === "undefined" || !window.matchMedia) return false;
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    });

    const entries = useMemo<TickerEntry[]>(() => {
      if (!rawFeed || rawFeed.length === 0) return [];

      // Extend feed to ensure it's wider than any screen for seamless looping
      let extendedFeed = [...rawFeed];
      while (extendedFeed.length > 0 && extendedFeed.length < MIN_LOOP_ITEMS) {
        extendedFeed = [...extendedFeed, ...rawFeed];
      }

      return extendedFeed.map((item, idx) => {
        const fires = Math.max(0, Math.min(3, item.fireCount || 0));
        const rank = item.rank || 0;
        const athleteFlag = getCombinedFlags(item.athlete).trim();
        const courseFlag = formatFlagsWithSpace(
          item.course?.flag || "",
        ).trim();
        const playerName = String(item.name || "")
          .trim()
          .toUpperCase();
        const courseNameRaw = String(
          item.courseName || item.course?.name || "UNKNOWN COURSE",
        )
          .trim()
          .toUpperCase();
        const rawCity = String(item.course?.city || "")
          .trim()
          .toUpperCase();
        const cityName =
          rawCity === "UNKNOWN" || rawCity === "UNDEFINED" ? "" : rawCity;
        const courseName = cityName
          ? `${courseNameRaw}, ${cityName}`
          : courseNameRaw;
        const resultVal =
          item.result ||
          (typeof item.time === "number" ? item.time.toFixed(2) : "--");

        return {
          key: `${item.id}-${idx}`,
          item,
          timeString: item.timeString || "00:00",
          courseFlag,
          courseName,
          athleteFlag,
          playerName,
          rank,
          resultVal,
          fires,
        };
      });
    }, [rawFeed]);

    useEffect(() => {
      if (entries.length === 0) return;

      const viewport = viewportRef.current;
      const firstSet = firstSetRef.current;
      if (!viewport || !firstSet) return;

      const measureLoopWidth = () => {
        const width = firstSet.offsetWidth;
        if (width > 0) {
          loopWidthRef.current = width;
          if (posRef.current >= width) {
            posRef.current = posRef.current % width;
          }
        }
      };

      measureLoopWidth();

      let resizeObserver: ResizeObserver | null = null;
      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(measureLoopWidth);
        resizeObserver.observe(firstSet);
      }

      let cancelled = false;
      if (typeof document !== "undefined" && document.fonts?.ready) {
        document.fonts.ready.then(() => {
          if (!cancelled) measureLoopWidth();
        });
      }

      const reducedMotionQuery =
        typeof window !== "undefined" && window.matchMedia
          ? window.matchMedia("(prefers-reduced-motion: reduce)")
          : null;
      let prefersReducedMotion = Boolean(reducedMotionQuery?.matches);
      setReducedMotion(prefersReducedMotion);
      const handleMotionChange = (e: MediaQueryListEvent) => {
        prefersReducedMotion = e.matches;
        setReducedMotion(e.matches);
      };
      reducedMotionQuery?.addEventListener?.("change", handleMotionChange);

      let rafId = 0;
      let lastTimestamp = performance.now();

      const tick = (now: number) => {
        const dt = Math.min(Math.max((now - lastTimestamp) / 1000, 0), 0.05);
        lastTimestamp = now;

        const isVisible =
          typeof document === "undefined" ||
          document.visibilityState === "visible";

        if (
          isVisible &&
          !prefersReducedMotion &&
          !isPausedRef.current &&
          loopWidthRef.current > 0
        ) {
          posRef.current += SCROLL_SPEED_PX_PER_SEC * dt;
          if (posRef.current >= loopWidthRef.current) {
            posRef.current -= loopWidthRef.current;
          }

          const nextScroll = Math.floor(posRef.current);
          if (nextScroll !== lastIntScrollRef.current) {
            lastIntScrollRef.current = nextScroll;
            viewport.scrollLeft = nextScroll;
          }
        }

        rafId = window.requestAnimationFrame(tick);
      };

      rafId = window.requestAnimationFrame(tick);

      return () => {
        cancelled = true;
        window.cancelAnimationFrame(rafId);
        resizeObserver?.disconnect();
        reducedMotionQuery?.removeEventListener?.("change", handleMotionChange);
      };
    }, [entries]);

    if (entries.length === 0) {
      return (
        <div
          className={cn(
            "relative z-20 w-full h-10 flex items-center justify-center select-none border-y transition-colors duration-300",
            theme === "dark"
              ? "bg-zinc-950 border-white/[0.08] text-zinc-100"
              : "bg-zinc-50 border-black/[0.08] text-zinc-900",
            className,
          )}
        >
          <div className="relative z-10 opacity-40 text-[10px] font-black uppercase tracking-[0.2em] animate-pulse ticker-edge-mask px-6">
            SCANNING LIVE STATS...
          </div>
        </div>
      );
    }

    const renderEntry = (
      entry: TickerEntry,
      copyPrefix: string,
      isDuplicate = false,
    ) => (
      <div
        key={`${copyPrefix}-${entry.key}`}
        className="flex items-center font-black tracking-[0.02em] text-[11px] sm:text-[12px] group transition-colors select-none italic"
      >
        <span
          className={cn(
            "shrink-0 tabular-nums transition-colors",
            useDarkSurface ? "text-white/45" : "text-zinc-400",
          )}
        >
          {entry.timeString}
        </span>
        <span className="whitespace-pre"> </span>

        <div className="flex items-center">
          <button
            type="button"
            tabIndex={isDuplicate ? -1 : undefined}
            onClick={(e) => {
              e.stopPropagation();
              onEntityClick(
                "course",
                entry.item.course || { name: entry.item.courseName },
              );
            }}
            className={cn(
              "transition-all cursor-pointer flex items-center outline-none focus-visible:ring-1 focus-visible:ring-blue-500 rounded-[2px] active:scale-95",
              useDarkSurface
                ? "text-white hover:text-blue-400"
                : "text-zinc-900 hover:text-blue-500",
            )}
          >
            {entry.courseFlag && (
              <span className="shrink-0 whitespace-pre">
                {entry.courseFlag}{" "}
              </span>
            )}
            <span className="shrink-0 font-bold">{entry.courseName}</span>
          </button>
          <span className="whitespace-pre"> </span>
          <button
            type="button"
            tabIndex={isDuplicate ? -1 : undefined}
            onClick={(e) => {
              e.stopPropagation();
              onEntityClick(
                "player",
                entry.item.athlete || { name: entry.item.name },
              );
            }}
            className={cn(
              "transition-all cursor-pointer flex items-center outline-none focus-visible:ring-1 focus-visible:ring-blue-500 rounded-[2px] active:scale-95",
              useDarkSurface
                ? "text-white hover:text-blue-400"
                : "text-zinc-900 hover:text-blue-500",
            )}
          >
            {entry.athleteFlag && (
              <span className="shrink-0 whitespace-pre">
                {entry.athleteFlag}{" "}
              </span>
            )}
            <span className="shrink-0 font-bold">{entry.playerName}</span>
            {entry.rank > 0 && entry.rank <= 3 && (
              <span className="shrink-0 whitespace-pre">
                {" "}
                {entry.rank === 1 ? "🥇" : entry.rank === 2 ? "🥈" : "🥉"}
              </span>
            )}
            <span className="whitespace-pre"> </span>
            <span className="shrink-0 tabular-nums tracking-[0.02em] font-bold">
              ({entry.resultVal})
            </span>
          </button>
          {entry.fires > 0 && (
            <div className="flex items-center shrink-0 opacity-80 group-hover:opacity-100 transition-opacity h-4">
              {Array.from({ length: entry.fires }).map((_, i) => (
                <span key={i} className="animate-pulse whitespace-pre">
                  {" "}
                  🔥
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    );

    return (
      <div
        role="region"
        aria-label="Recent verified speed runs"
        className={cn(
          "relative z-20 w-full h-10 flex items-center select-none border-y transition-colors duration-300",
          theme === "dark"
            ? "bg-zinc-950 border-white/[0.08]"
            : "bg-zinc-50 border-black/[0.08]",
          className,
        )}
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse") {
            isPausedRef.current = true;
          }
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") {
            isPausedRef.current = false;
          }
        }}
        onFocusCapture={() => {
          isPausedRef.current = true;
        }}
        onBlurCapture={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            isPausedRef.current = false;
          }
        }}
      >
        {/* Viewport-sized edge fade mask (never applied to the wide scrolling track) */}
        <div className="relative z-10 w-full h-full flex items-center overflow-hidden ticker-edge-mask">
          <div
            ref={viewportRef}
            className={cn(
              "w-full h-full flex items-center",
              reducedMotion
                ? "overflow-x-auto no-scrollbar touch-pan-x px-4"
                : "overflow-hidden touch-pan-y",
            )}
          >
            <div className="flex items-center w-max whitespace-nowrap">
              <div
                ref={firstSetRef}
                className="flex items-center shrink-0 gap-12 sm:gap-20 pr-12 sm:pr-20"
              >
                {entries.map((entry) => renderEntry(entry, "a", false))}
              </div>
              {!reducedMotion && (
                <div
                  aria-hidden="true"
                  className="flex items-center shrink-0 gap-12 sm:gap-20 pr-12 sm:pr-20"
                >
                  {entries.map((entry) => renderEntry(entry, "b", true))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  },
);
