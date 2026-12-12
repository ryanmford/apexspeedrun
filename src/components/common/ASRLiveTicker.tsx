import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  cn,
  formatFlagsWithSpace,
  getCombinedFlags,
  normalizeName,
} from "../../lib/asr-utils";
import {
  prefetchCourseDetail,
  cancelPrefetchCourseDetail,
  prefetchPlayerDetail,
  cancelPrefetchPlayerDetail,
} from "../../hooks/useASRData";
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

function mapFeedItemToEntry(item: RecentFeedItem, idx: number): TickerEntry {
  const fires = Math.max(0, Math.min(3, item.fireCount || 0));
  const rank = item.rank || 0;
  const athleteFlag = getCombinedFlags(item.athlete).trim();
  const courseFlag = formatFlagsWithSpace(item.course?.flag || "").trim();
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
  const courseName = cityName ? `${courseNameRaw}, ${cityName}` : courseNameRaw;
  const rawResultVal =
    item.result ||
    (typeof item.time === "number" ? item.time.toFixed(2) : "--");
  const cleanedResultVal = String(rawResultVal).trim().replace(/s$/i, "");
  const resultVal = /^\d+(\.\d+)?$/.test(cleanedResultVal)
    ? Number(cleanedResultVal).toFixed(2)
    : String(rawResultVal);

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
}

export const ASRLiveTicker = React.memo(
  ({ onEntityClick, theme, className }: ASRLiveTickerProps) => {
    const useDarkSurface = theme === "dark";
    const rawFeed = useDataStore((s) => s.recentFeed);
    const trackRef = useRef<HTMLDivElement>(null);
    const firstSetRef = useRef<HTMLDivElement>(null);
    const [isPageHidden, setIsPageHidden] = useState<boolean>(
      () => typeof document !== "undefined" && document.visibilityState !== "visible",
    );
    const [isTouchPaused, setIsTouchPaused] = useState<boolean>(false);
    const touchResumeTimerRef = useRef<number | null>(null);
    const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
      if (typeof window === "undefined" || !window.matchMedia) return false;
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    });

    const triggerTouchPause = React.useCallback(() => {
      setIsTouchPaused(true);
      if (touchResumeTimerRef.current !== null) {
        window.clearTimeout(touchResumeTimerRef.current);
      }
      touchResumeTimerRef.current = window.setTimeout(() => {
        touchResumeTimerRef.current = null;
        setIsTouchPaused(false);
      }, 4500);
    }, []);

    useEffect(() => {
      return () => {
        if (touchResumeTimerRef.current !== null) {
          window.clearTimeout(touchResumeTimerRef.current);
        }
      };
    }, []);

    const { entries, singleEntries } = useMemo<{
      entries: TickerEntry[];
      singleEntries: TickerEntry[];
    }>(() => {
      if (!rawFeed || rawFeed.length === 0) {
        return { entries: [], singleEntries: [] };
      }

      const single = rawFeed.map(mapFeedItemToEntry);

      // Extend feed so one half of the GPU marquee track is always wider than any viewport
      let extendedFeed = [...rawFeed];
      while (extendedFeed.length > 0 && extendedFeed.length < MIN_LOOP_ITEMS) {
        extendedFeed = [...extendedFeed, ...rawFeed];
      }

      return {
        entries: extendedFeed.map(mapFeedItemToEntry),
        singleEntries: single,
      };
    }, [rawFeed]);

    useEffect(() => {
      const reducedMotionQuery =
        typeof window !== "undefined" && window.matchMedia
          ? window.matchMedia("(prefers-reduced-motion: reduce)")
          : null;
      const handleMotionChange = (e: MediaQueryListEvent) => {
        setReducedMotion(e.matches);
      };
      reducedMotionQuery?.addEventListener?.("change", handleMotionChange);

      const handleVisibility = () => {
        setIsPageHidden(document.visibilityState !== "visible");
      };
      document.addEventListener("visibilitychange", handleVisibility);

      return () => {
        reducedMotionQuery?.removeEventListener?.("change", handleMotionChange);
        document.removeEventListener("visibilitychange", handleVisibility);
      };
    }, []);

    useEffect(() => {
      if (reducedMotion || entries.length === 0) return;

      const track = trackRef.current;
      const firstSet = firstSetRef.current;
      if (!track || !firstSet) return;

      const syncDuration = () => {
        const width = firstSet.offsetWidth;
        if (width > 0) {
          const durationSec = Math.max(12, width / SCROLL_SPEED_PX_PER_SEC);
          track.style.setProperty(
            "--asr-marquee-duration",
            `${durationSec.toFixed(2)}s`,
          );
        }
      };

      syncDuration();

      let resizeObserver: ResizeObserver | null = null;
      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(syncDuration);
        resizeObserver.observe(firstSet);
      }

      let cancelled = false;
      if (typeof document !== "undefined" && document.fonts?.ready) {
        document.fonts.ready.then(() => {
          if (!cancelled) syncDuration();
        });
      }

      return () => {
        cancelled = true;
        resizeObserver?.disconnect();
      };
    }, [entries, reducedMotion]);

    if (entries.length === 0) {
      return (
        <div
          className={cn(
            "relative z-20 w-full h-11 flex items-center justify-center select-none border-y transition-colors duration-300",
            theme === "dark"
              ? "bg-zinc-950 border-white/[0.08] text-zinc-100"
              : "bg-zinc-50 border-black/[0.08] text-zinc-900",
            className,
          )}
        >
          <div className="relative z-10 opacity-40 text-[10px] font-black uppercase tracking-[0.2em] animate-pulse ticker-edge-mask px-6">
            Loading recent runs...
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
        className="flex items-center h-11 leading-none font-black tracking-[0.02em] text-[11px] sm:text-[12px] group transition-colors select-none"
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

        <div className="flex items-center h-full">
          <button
            type="button"
            tabIndex={isDuplicate ? -1 : undefined}
            onMouseEnter={() => {
              const cKey = entry.item.course?.name || entry.item.courseName || "";
              if (cKey) prefetchCourseDetail(cKey);
            }}
            onMouseLeave={() => {
              const cKey = entry.item.course?.name || entry.item.courseName || "";
              if (cKey) cancelPrefetchCourseDetail(cKey);
            }}
            onFocus={() => {
              const cKey = entry.item.course?.name || entry.item.courseName || "";
              if (cKey) prefetchCourseDetail(cKey);
            }}
            onBlur={() => {
              const cKey = entry.item.course?.name || entry.item.courseName || "";
              if (cKey) cancelPrefetchCourseDetail(cKey);
            }}
            onClick={(e) => {
              e.stopPropagation();
              onEntityClick(
                "course",
                entry.item.course || { name: entry.item.courseName },
              );
            }}
            className={cn(
              "h-full px-2 transition-all cursor-pointer inline-flex items-center outline-none focus-visible:ring-1 focus-visible:ring-orange-500 rounded-[4px] active:scale-95",
              useDarkSurface
                ? "text-white hover:text-orange-400"
                : "text-zinc-900 hover:text-orange-600",
            )}
          >
            {entry.courseFlag && (
              <span className="shrink-0 whitespace-pre">
                {entry.courseFlag}{" "}
              </span>
            )}
            <span className="shrink-0 font-bold">{entry.courseName}</span>
          </button>
          <span
            aria-hidden="true"
            className={cn(
              "px-0.5 select-none",
              useDarkSurface ? "text-white/30" : "text-zinc-400",
            )}
          >
            ·
          </span>
          <button
            type="button"
            tabIndex={isDuplicate ? -1 : undefined}
            onMouseEnter={() => {
              const pKey = normalizeName(
                entry.item.athlete?.pKey || entry.item.athlete?.name || entry.item.name || "",
              );
              if (pKey) prefetchPlayerDetail(pKey);
            }}
            onMouseLeave={() => {
              const pKey = normalizeName(
                entry.item.athlete?.pKey || entry.item.athlete?.name || entry.item.name || "",
              );
              if (pKey) cancelPrefetchPlayerDetail(pKey);
            }}
            onFocus={() => {
              const pKey = normalizeName(
                entry.item.athlete?.pKey || entry.item.athlete?.name || entry.item.name || "",
              );
              if (pKey) prefetchPlayerDetail(pKey);
            }}
            onBlur={() => {
              const pKey = normalizeName(
                entry.item.athlete?.pKey || entry.item.athlete?.name || entry.item.name || "",
              );
              if (pKey) cancelPrefetchPlayerDetail(pKey);
            }}
            onClick={(e) => {
              e.stopPropagation();
              onEntityClick(
                "player",
                entry.item.athlete || { name: entry.item.name },
              );
            }}
            className={cn(
              "h-full px-2 transition-all cursor-pointer inline-flex items-center outline-none focus-visible:ring-1 focus-visible:ring-orange-500 rounded-[4px] active:scale-95",
              useDarkSurface
                ? "text-white hover:text-orange-400"
                : "text-zinc-900 hover:text-orange-600",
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
            <div
              title="Fast sprint badge: Sub-9s / 8s / 7s Men · Sub-11s / 10s / 9s Women"
              className="flex items-center shrink-0 opacity-80 group-hover:opacity-100 transition-opacity h-4"
            >
              {Array.from({ length: entry.fires }).map((_, i) => (
                <span key={i} className="whitespace-pre">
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
        data-paused={isPageHidden || isTouchPaused ? "true" : "false"}
        onTouchStart={triggerTouchPause}
        onPointerDown={(e) => {
          if (e.pointerType === "touch") triggerTouchPause();
        }}
        className={cn(
          "asr-marquee-region relative z-20 w-full h-11 flex items-center select-none border-y transition-colors duration-300",
          theme === "dark"
            ? "bg-zinc-950 border-white/[0.08]"
            : "bg-zinc-50 border-black/[0.08]",
          className,
        )}
      >
        <div className="relative z-10 w-full h-full flex items-center overflow-hidden ticker-edge-mask">
          {reducedMotion ? (
            <div className="w-full h-full flex items-center overflow-x-auto overflow-y-hidden overscroll-x-contain no-scrollbar touch-pan-x px-4">
              <div className="flex items-center w-max whitespace-nowrap gap-12 sm:gap-20">
                {singleEntries.map((entry) => renderEntry(entry, "rm", false))}
              </div>
            </div>
          ) : (
            <div className="w-full h-full flex items-center overflow-hidden touch-pan-y">
              <div ref={trackRef} className="asr-marquee-track">
                <div
                  ref={firstSetRef}
                  className="flex items-center shrink-0 gap-12 sm:gap-20 pr-12 sm:pr-20"
                >
                  {entries.map((entry) => renderEntry(entry, "a", false))}
                </div>
                <div
                  aria-hidden="true"
                  className="flex items-center shrink-0 gap-12 sm:gap-20 pr-12 sm:pr-20"
                >
                  {entries.map((entry) => renderEntry(entry, "b", true))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  },
);
