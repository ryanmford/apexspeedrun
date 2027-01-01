import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { useDataStore } from "../../store/useDataStore";
import { useSettersDerived } from "../../hooks/useDerivedData";
import { calculateWofStats } from "../../lib/asr-simulation";
import {
  cn,
  trackEvent,
  formatFlagsWithSpace,
  getCombinedFlags,
  getSafeScrollBehavior,
  computeActivityStreaks,
  normalizeName,
} from "../../lib/asr-utils";
import {
  prefetchPlayerDetail,
  cancelPrefetchPlayerDetail,
} from "../../hooks/useASRData";
import { ASRSectionHeading } from "../common/ASRSectionHeading";
import { ASREmptyState } from "../common/ASREmptyState";
import { HOFSkeleton } from "../common/Skeletons";
import {
  CompactPromoFooter,
  InspectorSegmentedControl,
} from "../common/ASRPrimitives";
import { ASRRankBadge } from "../ASRListItems";
import { useOnlineStatus } from "../../hooks/useOnlineStatus";
import type { PlayerProfile, SetterProfile } from "../../types";

type HOFStatKey =
  | "rating"
  | "courses"
  | "runs"
  | "reruns"
  | "cities"
  | "countries"
  | "wins"
  | "winPercentage"
  | "contributionScore"
  | "totalFireCount"
  | "impact"
  | "sets";

type MedalSortKey = "gold" | "silver" | "bronze" | "total";

const VALID_MEDAL_KEYS = new Set<MedalSortKey>([
  "gold",
  "silver",
  "bronze",
  "total",
]);

type HOFEntry = (PlayerProfile | SetterProfile) & {
  id?: string;
  reruns?: number;
  cities?: number;
  countries?: number;
  winPercentage?: number;
  impact?: number;
};

const HOF_SECTIONS: ReadonlyArray<{
  l: string;
  pill: string;
  subtitle: React.ReactNode;
  k: HOFStatKey;
  ariaLabel?: string;
}> = [
  {
    l: "TOP LQ",
    pill: "TOP LQ",
    subtitle: "AVERAGE COURSE LQ (100.00 = COURSE RECORD PACE)",
    k: "rating",
  },
  {
    l: "MOST COURSES",
    pill: "COURSES",
    subtitle: "TOTAL COURSES COMPLETED",
    k: "courses",
  },
  {
    l: "MOST RUNS",
    pill: "RUNS",
    subtitle: "TOTAL VERIFIED RUNS",
    k: "runs",
  },
  {
    l: "MOST RERUNS",
    pill: "RERUNS",
    subtitle: "TOTAL VERIFIED RERUNS",
    k: "reruns",
  },
  {
    l: "MOST CITIES",
    pill: "CITIES",
    subtitle: "TOTAL CITIES RUN IN",
    k: "cities",
  },
  {
    l: "MOST COUNTRIES",
    pill: "COUNTRIES",
    subtitle: "TOTAL COUNTRIES RUN IN",
    k: "countries",
  },
  {
    l: "MOST CR",
    pill: "MOST CR",
    subtitle: "TOTAL COURSE RECORDS",
    k: "wins",
    ariaLabel: "Jump to Most Course Records",
  },
  {
    l: "HIGHEST CR %",
    pill: "CR %",
    subtitle: "TOTAL COURSE RECORDS / TOTAL COURSES COMPLETED",
    k: "winPercentage",
    ariaLabel: "Jump to Highest CR %",
  },
  {
    l: "MOST 🪙",
    pill: "MOST 🪙",
    subtitle:
      "CONTRIBUTION COINS (+0.10 COURSE · +0.10 CR · +0.20 LEAD · +0.10 ASSIST)",
    k: "contributionScore",
    ariaLabel: "Jump to Most Contribution Coins",
  },
  {
    l: "MOST 🔥",
    pill: "MOST 🔥",
    subtitle: (
      <>
        <span className="block whitespace-nowrap">
          M: &lt;9.00 🔥, &lt;8.00 🔥🔥, &lt;7.00 🔥🔥🔥
        </span>
        <span className="block mt-0.5 whitespace-nowrap">
          W: &lt;11.00 🔥, &lt;10.00 🔥🔥, &lt;9.00 🔥🔥🔥
        </span>
      </>
    ),
    k: "totalFireCount",
    ariaLabel: "Jump to Most Fire Runs",
  },
  {
    l: "MOST IMPACT",
    pill: "IMPACT",
    subtitle: "TOTAL RUNS ON ALL COURSES SET",
    k: "impact",
  },
  {
    l: "MOST SETS",
    pill: "SETS",
    subtitle: "TOTAL SETS",
    k: "sets",
  },
];

interface ASRHOFProps {
  onEntityClick: (
    type: string,
    data: Record<string, unknown>,
    options?: { initialMode?: string },
  ) => void;
  theme: "light" | "dark";
  embedded?: boolean;
}

interface HOFBoardRow {
  key: string;
  entityType: "player" | "setter";
  entity: HOFEntry;
  name: string;
  flags: string;
  prefetchKey: string;
  rank: number;
  displayVal: React.ReactNode;
}

interface HOFBoardListProps {
  rows: HOFBoardRow[];
  hasMore: boolean;
  onLoadMore: () => void;
  onEntityClick: ASRHOFProps["onEntityClick"];
  theme: "light" | "dark";
  emptyTitle?: string;
  emptyMessage?: string;
}

const HOFBoardList = React.memo(
  ({
    rows,
    hasMore,
    onLoadMore,
    onEntityClick,
    theme,
    emptyTitle = "NO ENTRIES YET",
    emptyMessage = "Verified records appear here once synced.",
  }: HOFBoardListProps) => {
    const isDark = theme === "dark";
    if (rows.length === 0) {
      return (
        <div className="py-8 px-4 flex justify-center">
          <ASREmptyState
            theme={theme}
            title={emptyTitle}
            message={emptyMessage}
          />
        </div>
      );
    }

    return (
      <>
        {rows.map((row) => (
          <button
            key={row.key}
            type="button"
            onMouseEnter={() => {
              if (row.prefetchKey) prefetchPlayerDetail(row.prefetchKey);
            }}
            onMouseLeave={() => {
              if (row.prefetchKey) cancelPrefetchPlayerDetail(row.prefetchKey);
            }}
            onFocus={() => {
              if (row.prefetchKey) prefetchPlayerDetail(row.prefetchKey);
            }}
            onBlur={() => {
              if (row.prefetchKey) cancelPrefetchPlayerDetail(row.prefetchKey);
            }}
            onClick={() =>
              onEntityClick(
                row.entityType,
                row.entity as unknown as Record<string, unknown>,
                { initialMode: "all-time" },
              )
            }
            className={cn(
              "w-full flex items-center justify-between py-3 px-3.5 sm:px-4 transition-colors duration-150 group outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-inset select-none min-h-[52px] cursor-pointer text-left",
              isDark
                ? "hover:bg-white/[0.04] active:bg-white/[0.06]"
                : "hover:bg-black/[0.03] active:bg-black/[0.05]",
              row.rank === 1 &&
                (isDark ? "bg-white/[0.025]" : "bg-black/[0.02]"),
            )}
          >
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 pr-3">
              <ASRRankBadge rank={row.rank} />
              <span
                className={cn(
                  "text-[13px] sm:text-[15px] font-black uppercase truncate leading-tight transition-colors group-hover:text-orange-500",
                  isDark ? "text-zinc-100" : "text-zinc-900",
                )}
              >
                {row.flags ? `${row.flags} ` : ""}
                {row.name}
              </span>
            </div>
            <span
              className={cn(
                "text-[14px] sm:text-[16px] font-mono font-black tracking-tight whitespace-nowrap tabular-nums text-right transition-colors group-hover:text-orange-500 shrink-0",
                row.rank === 1
                  ? "text-orange-500"
                  : isDark
                    ? "text-white"
                    : "text-zinc-900",
              )}
            >
              {row.displayVal}
            </span>
          </button>
        ))}
        {hasMore && (
          <div className="p-2 flex justify-center">
            <button
              type="button"
              className={cn(
                "w-full min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl text-[10px] font-black tracking-[0.14em] uppercase transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                isDark
                  ? "text-zinc-400 hover:text-white hover:bg-white/[0.04]"
                  : "text-zinc-500 hover:text-zinc-950 hover:bg-black/[0.04]",
              )}
              onClick={onLoadMore}
            >
              <ChevronDown className="w-4 h-4" />
              <span>Load More</span>
            </button>
          </div>
        )}
      </>
    );
  },
);

interface MedalHeaderProps {
  label: string;
  ariaLabel: string;
  sortKey: MedalSortKey;
  align?: "left" | "right";
  className?: string;
  medalSort: { key: MedalSortKey; direction: "ascending" | "descending" };
  onMedalSort: (key: MedalSortKey) => void;
  theme: "light" | "dark";
}

const MedalSortableHeader = React.memo(
  ({
    label,
    ariaLabel,
    sortKey,
    align = "right",
    className,
    medalSort,
    onMedalSort,
    theme,
  }: MedalHeaderProps) => {
    const isActive = medalSort.key === sortKey;
    const isDark = theme === "dark";
    return (
      <th
        scope="col"
        aria-sort={isActive ? medalSort.direction : "none"}
        className={cn("p-0 select-none", className)}
      >
        <button
          type="button"
          onClick={() => onMedalSort(sortKey)}
          aria-label={`Sort by ${ariaLabel}`}
          className={cn(
            "w-full min-h-[44px] py-2.5 sm:py-3.5 px-1.5 sm:px-4 flex items-center gap-1 uppercase text-[10px] sm:text-xs font-black tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500",
            align === "right" ? "justify-end" : "justify-start",
            isActive
              ? "text-orange-500"
              : isDark
                ? "text-zinc-400 hover:text-white hover:bg-white/[0.04]"
                : "text-zinc-500 hover:text-zinc-950 hover:bg-black/[0.03]",
          )}
        >
          <span>{label}</span>
          <ChevronDown
            size={12}
            strokeWidth={2.5}
            aria-hidden="true"
            className={cn(
              "shrink-0 transition-transform duration-150",
              isActive ? "opacity-100" : "opacity-25",
              isActive && medalSort.direction === "ascending" && "rotate-180",
            )}
          />
        </button>
      </th>
    );
  },
);

export const ASRHOF = React.memo(
  ({ onEntityClick, theme, embedded = false }: ASRHOFProps) => {
    const data = useDataStore((s) => s.data);
    const atPerfs = useDataStore((s) => s.atPerfs);
    const lbAT = useDataStore((s) => s.lbAT);
    const atMet = useDataStore((s) => s.atMet);
    const cMet = useDataStore((s) => s.cMet);
    const courseRunsHistory = useDataStore((s) => s.courseRunsHistory);
    const snapshotKind = useDataStore((s) => s.snapshotKind);
    const hasError = useDataStore((s) => s.hasError);
    const { settersWithImpact } = useSettersDerived();
    const [searchParams, setSearchParams] = useSearchParams();
    const location = useLocation();

    const [visibleCounts, setVisibleCounts] = useState<Record<string, number>>(
      {},
    );
    const [activeJumpId, setActiveJumpId] = useState<string | null>(null);

    const activeWindow: "30d" | "year" =
      searchParams.get("window") === "30d" ? "30d" : "year";
    const streakMode: "best" | "current" =
      searchParams.get("streak") === "current" ? "current" : "best";

    const handleActiveWindowChange = useCallback(
      (next: "30d" | "year") => {
        setVisibleCounts((prev) => ({ ...prev, active: 10 }));
        setSearchParams(
          (prev) => {
            const params = new URLSearchParams(prev);
            if (next === "30d") params.set("window", "30d");
            else params.delete("window");
            return params;
          },
          { replace: true, preventScrollReset: true },
        );
      },
      [setSearchParams],
    );

    const handleStreakModeChange = useCallback(
      (next: "best" | "current") => {
        setVisibleCounts((prev) => ({ ...prev, streaks: 10 }));
        setSearchParams(
          (prev) => {
            const params = new URLSearchParams(prev);
            if (next === "current") params.set("streak", "current");
            else params.delete("streak");
            return params;
          },
          { replace: true, preventScrollReset: true },
        );
      },
      [setSearchParams],
    );

    const rawSort = (
      searchParams.get("sort") || ""
    ).toLowerCase() as MedalSortKey;
    const rawDir = (searchParams.get("dir") || "").toLowerCase();
    const medalSort = useMemo<{
      key: MedalSortKey;
      direction: "ascending" | "descending";
    }>(
      () => ({
        key: VALID_MEDAL_KEYS.has(rawSort) ? rawSort : "gold",
        direction: rawDir === "asc" ? "ascending" : "descending",
      }),
      [rawSort, rawDir],
    );

    const handleMedalSort = useCallback(
      (key: MedalSortKey) => {
        const nextDir =
          medalSort.key === key && medalSort.direction === "descending"
            ? "asc"
            : "desc";
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            if (key === "gold") next.delete("sort");
            else next.set("sort", key);
            if (nextDir === "desc") next.delete("dir");
            else next.set("dir", nextDir);
            return next;
          },
          { replace: true, preventScrollReset: true },
        );
      },
      [medalSort.key, medalSort.direction, setSearchParams],
    );

    const isOnline = useOnlineStatus();
    const isDirectoryOnly = snapshotKind === "directory";
    const isHydratingFullData = isDirectoryOnly && isOnline && !hasError;

    const stats = useMemo(() => {
      if (isDirectoryOnly || !data || data.length === 0) return null;
      return calculateWofStats(
        data,
        atPerfs,
        lbAT,
        atMet,
        medalSort,
        settersWithImpact,
        cMet,
        courseRunsHistory,
      );
    }, [
      data,
      lbAT,
      atMet,
      atPerfs,
      medalSort,
      settersWithImpact,
      cMet,
      courseRunsHistory,
      isDirectoryOnly,
    ]);

    const activityBoards = useMemo(() => {
      if (isDirectoryOnly) {
        return {
          yearLabel: new Date().getUTCFullYear(),
          by30d: [],
          byYear: [],
          byBestStreak: [],
          byCurrentStreak: [],
        };
      }
      const runsByPlayer = new Map<string, Array<{ date: string }>>();
      const historyEntries = Object.values(courseRunsHistory || {});
      if (historyEntries.length > 0) {
        for (const entries of historyEntries) {
          for (const entry of entries) {
            if (!entry?.pKey || !entry?.date) continue;
            let arr = runsByPlayer.get(entry.pKey);
            if (!arr) {
              arr = [];
              runsByPlayer.set(entry.pKey, arr);
            }
            arr.push({ date: entry.date });
          }
        }
      } else {
        for (const [pKey, perfs] of Object.entries(atPerfs || {})) {
          if (!Array.isArray(perfs)) continue;
          const dated = perfs
            .filter((r) => Boolean(r?.date))
            .map((r) => ({ date: String(r.date) }));
          if (dated.length > 0) runsByPlayer.set(pKey, dated);
        }
      }

      const now = new Date();
      const rows: Array<{
        player: PlayerProfile;
        runs30d: number;
        runsYear: number;
        currentMonthStreak: number;
        bestMonthStreak: number;
        activeMonths: number;
      }> = [];

      for (const [pKey, runs] of runsByPlayer.entries()) {
        const player = atMet?.[pKey];
        if (!player) continue;
        const summary = computeActivityStreaks(runs, now);
        rows.push({
          player,
          ...summary,
        });
      }

      const by30d = [...rows]
        .filter((r) => r.runs30d > 0)
        .sort((a, b) => b.runs30d - a.runs30d || b.runsYear - a.runsYear);
      const byYear = [...rows]
        .filter((r) => r.runsYear > 0)
        .sort((a, b) => b.runsYear - a.runsYear || b.runs30d - a.runs30d);
      const byBestStreak = [...rows]
        .filter((r) => r.bestMonthStreak >= 2)
        .sort(
          (a, b) =>
            b.bestMonthStreak - a.bestMonthStreak ||
            b.currentMonthStreak - a.currentMonthStreak ||
            b.activeMonths - a.activeMonths,
        );
      const byCurrentStreak = [...rows]
        .filter((r) => r.currentMonthStreak >= 1)
        .sort(
          (a, b) =>
            b.currentMonthStreak - a.currentMonthStreak ||
            b.bestMonthStreak - a.bestMonthStreak ||
            b.runs30d - a.runs30d,
        );

      return {
        yearLabel: now.getUTCFullYear(),
        by30d,
        byYear,
        byBestStreak,
        byCurrentStreak,
      };
    }, [courseRunsHistory, atPerfs, atMet, isDirectoryOnly]);

    const scrollToSection = useCallback((id: string) => {
      const el = document.getElementById(id);
      if (!el) return;

      const header = document.querySelector("header");
      const headerHeight = header ? header.getBoundingClientRect().height : 64;
      const stickySubheader = el
        .closest(".max-w-5xl")
        ?.querySelector<HTMLElement>(".sm\\:sticky");
      const subheaderHeight =
        stickySubheader &&
        window.getComputedStyle(stickySubheader).position === "sticky"
          ? stickySubheader.getBoundingClientRect().height
          : 0;
      const extraPadding = 16;

      const elementTop =
        el.getBoundingClientRect().top +
        (window.pageYOffset ||
          window.scrollY ||
          document.documentElement.scrollTop ||
          0);
      const targetScrollY = Math.max(
        0,
        elementTop - headerHeight - subheaderHeight - extraPadding,
      );

      try {
        window.scrollTo({
          top: targetScrollY,
          behavior: getSafeScrollBehavior(),
        });
      } catch {
        window.scrollTo(0, targetScrollY);
      }
    }, []);

    useEffect(() => {
      if (!stats || isHydratingFullData) return;
      const hashId = location.hash ? location.hash.slice(1) : "";
      if (!hashId || !hashId.startsWith("hof-") || hashId === "hof-top") return;
      setActiveJumpId(hashId);
      const raf = requestAnimationFrame(() => {
        scrollToSection(hashId);
      });
      return () => cancelAnimationFrame(raf);
    }, [location.hash, stats, isHydratingFullData, scrollToSection]);

    if (!stats || isHydratingFullData || (isDirectoryOnly && !isOnline)) {
      if (hasError) {
        return (
          <div className="flex flex-col items-center justify-center p-6 sm:p-10 text-center asr-fade-in min-h-[50vh]">
            <ASREmptyState
              theme={theme}
              title="NETWORK ERROR"
              message="Unable to load leaderboard data. Check your connection and retry."
            />
          </div>
        );
      }
      if (!isOnline && isDirectoryOnly) {
        return (
          <div className="flex flex-col items-center justify-center p-6 sm:p-10 text-center asr-fade-in min-h-[50vh]">
            <ASREmptyState
              theme={theme}
              title="OFFLINE — FULL ARCHIVE UNAVAILABLE"
              message="Reconnect to load full Hall of Fame history, streaks, and medal counts."
            />
          </div>
        );
      }
      return <HOFSkeleton theme={theme} />;
    }

    const isDark = theme === "dark";
    const boardContainerCls = cn(
      "rounded-2xl border overflow-hidden divide-y",
      isDark
        ? "bg-zinc-950/70 border-white/[0.08] divide-white/[0.06]"
        : "bg-white border-black/[0.08] divide-black/[0.06]",
    );

    const quickJumpItems: ReadonlyArray<{
      id: string;
      label: string;
      ariaLabel: string;
    }> = [
      ...HOF_SECTIONS.map((sec) => ({
        id: `hof-${sec.k}`,
        label: sec.pill,
        ariaLabel: sec.ariaLabel || `Jump to ${sec.l}`,
      })),
      { id: "hof-active", label: "ACTIVE", ariaLabel: "Jump to Most Active" },
      {
        id: "hof-streaks",
        label: "STREAKS",
        ariaLabel: "Jump to Most Consistent",
      },
      {
        id: "hof-medals",
        label: "MEDALS 🥇",
        ariaLabel: "Jump to Worldwide Medal Count",
      },
    ];

    const activeItems =
      activeWindow === "30d" ? activityBoards.by30d : activityBoards.byYear;
    const activeLimit = visibleCounts.active || 10;
    const activeRows: HOFBoardRow[] = (() => {
      let currentRank = 1;
      let prevVal: number | null = null;
      return activeItems.slice(0, activeLimit).map((row, idx) => {
        const val = activeWindow === "30d" ? row.runs30d : row.runsYear;
        if (val !== prevVal) {
          currentRank = idx + 1;
          prevVal = val;
        }
        return {
          key: row.player.pKey,
          entityType: "player" as const,
          entity: row.player,
          name: row.player.name,
          flags: getCombinedFlags(row.player),
          prefetchKey: normalizeName(row.player.pKey || row.player.name),
          rank: currentRank,
          displayVal: val,
        };
      });
    })();

    const streakItems =
      streakMode === "best"
        ? activityBoards.byBestStreak
        : activityBoards.byCurrentStreak;
    const streakLimit = visibleCounts.streaks || 10;
    const streakRows: HOFBoardRow[] = (() => {
      let currentRank = 1;
      let prevVal: number | null = null;
      return streakItems.slice(0, streakLimit).map((row, idx) => {
        const val =
          streakMode === "best" ? row.bestMonthStreak : row.currentMonthStreak;
        if (val !== prevVal) {
          currentRank = idx + 1;
          prevVal = val;
        }
        return {
          key: row.player.pKey,
          entityType: "player" as const,
          entity: row.player,
          name: row.player.name,
          flags: getCombinedFlags(row.player),
          prefetchKey: normalizeName(row.player.pKey || row.player.name),
          rank: currentRank,
          displayVal: `${val} mo`,
        };
      });
    })();

    return (
      <div
        id="hof-top"
        className={cn(
          "flex flex-col gap-4 sm:gap-6 asr-fade-in w-full mx-auto",
          embedded ? "pb-6 max-w-5xl" : "pb-32 max-w-6xl",
        )}
      >
        {/* Sleek Individual Pill Quick-Jump Rail */}
        <div
          id="hof-toc-bar"
          className={cn(
            "w-full flex flex-col gap-1.5",
            embedded ? "px-3 sm:px-4 pt-0.5" : "px-4 sm:px-6 pt-3",
          )}
        >
          <div className="relative">
            <nav
              aria-label="Hall of Fame quick jumps"
              className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto sm:overflow-visible no-scrollbar overscroll-x-contain py-1.5 pr-8 sm:pr-0"
            >
              {quickJumpItems.map((item) => {
                const isSelected = activeJumpId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={item.ariaLabel}
                    title={item.ariaLabel}
                    onClick={() => {
                      setActiveJumpId(item.id);
                      scrollToSection(item.id);
                    }}
                    className={cn(
                      "relative before:content-[''] before:absolute before:-inset-y-1.5 before:inset-x-0 h-8 px-3.5 rounded-full border text-[10.5px] sm:text-[11px] font-display font-black uppercase tracking-[0.07em] leading-none whitespace-nowrap shrink-0 transition-colors duration-150 active:scale-[0.97] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 select-none",
                      isSelected
                        ? isDark
                          ? "bg-orange-500/15 border-orange-500/50 text-orange-400"
                          : "bg-orange-500 border-orange-500 text-white"
                        : isDark
                          ? "bg-white/[0.035] border-white/[0.08] text-zinc-400 hover:text-white hover:bg-orange-500/10 hover:border-orange-500/40"
                          : "bg-black/[0.025] border-black/[0.08] text-zinc-600 hover:text-zinc-950 hover:bg-orange-500/[0.08] hover:border-orange-500/35",
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>
            <div
              aria-hidden="true"
              className={cn(
                "pointer-events-none sm:hidden absolute right-0 inset-y-0 w-8 bg-gradient-to-l to-transparent",
                isDark ? "from-[#030303]" : "from-[#FAFAFA]",
              )}
            />
          </div>

          <p className="text-[10px] font-bold text-zinc-500 tracking-[0.12em] uppercase select-none">
            * 10+ COURSES TO QUALIFY
          </p>
        </div>

        {/* Leaderboard Grids */}
        <div
          className={cn(
            "grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6",
            embedded ? "px-3 sm:px-4" : "px-4 sm:px-6",
          )}
        >
          {HOF_SECTIONS.map((sec) => {
            const limit = visibleCounts[sec.k] || 10;
            const items = (stats.topStats[sec.k] || []) as HOFEntry[];
            const isSetterBoard = sec.k === "impact" || sec.k === "sets";
            const formatDisplayVal = (a: HOFEntry): string | number => {
              if (sec.k === "rating")
                return ((a as PlayerProfile).rating || 0).toFixed(2);
              if (sec.k === "winPercentage")
                return `${(a.winPercentage || 0).toFixed(2)}%`;
              if (sec.k === "contributionScore")
                return ((a as PlayerProfile).contributionScore || 0).toFixed(2);
              if (sec.k === "totalFireCount")
                return (a as PlayerProfile).allTimeFireCount || 0;
              if (sec.k === "impact") return a.impact || 0;
              if (sec.k === "sets") return a.sets || 0;
              if (sec.k === "reruns") return a.reruns || 0;
              if (sec.k === "cities") return a.cities || 0;
              if (sec.k === "countries") return a.countries || 0;
              return (
                Number((a as unknown as Record<string, unknown>)[sec.k]) || 0
              );
            };

            let currentRank = 1;
            let prevValKey: string | null = null;
            const rows: HOFBoardRow[] = items.slice(0, limit).map((a, i) => {
              const displayVal = formatDisplayVal(a);
              const valKey = String(displayVal);
              if (valKey !== prevValKey) {
                currentRank = i + 1;
                prevValKey = valKey;
              }
              return {
                key: String(a.id || a.pKey || i),
                entityType: isSetterBoard ? "setter" : "player",
                entity: a,
                name: a.name,
                flags: getCombinedFlags(a),
                prefetchKey: normalizeName(String(a.pKey || a.name || "")),
                rank: currentRank,
                displayVal,
              };
            });

            return (
              <div
                key={sec.k}
                id={`hof-${sec.k}`}
                className="scroll-mt-[calc(var(--asr-header-h,64px)+5.5rem)] sm:scroll-mt-24 flex flex-col gap-2"
              >
                <ASRSectionHeading
                  title={sec.l}
                  subtitle={sec.subtitle}
                  theme={theme}
                  className="pt-1 pb-1"
                />
                <div className={boardContainerCls}>
                  <HOFBoardList
                    rows={rows}
                    hasMore={items.length > limit}
                    onLoadMore={() =>
                      setVisibleCounts((prev) => ({
                        ...prev,
                        [sec.k]: limit + 10,
                      }))
                    }
                    onEntityClick={onEntityClick}
                    theme={theme}
                  />
                </div>
              </div>
            );
          })}

          {/* MOST ACTIVE (30D / CURRENT YEAR) */}
          <div
            id="hof-active"
            className="scroll-mt-[calc(var(--asr-header-h,64px)+5.5rem)] sm:scroll-mt-24 flex flex-col gap-2"
          >
              <div className="flex flex-wrap items-end justify-between gap-2 pt-1 pb-1">
                <ASRSectionHeading
                  title="MOST ACTIVE"
                  subtitle={
                    activeWindow === "30d"
                      ? "VERIFIED RUNS IN THE LAST 30 DAYS"
                      : `VERIFIED RUNS LOGGED IN ${activityBoards.yearLabel}`
                  }
                  theme={theme}
                  className="p-0"
                />
                <InspectorSegmentedControl
                  options={[
                    { label: "30D", value: "30d" },
                    { label: String(activityBoards.yearLabel), value: "year" },
                  ]}
                  value={activeWindow}
                  onChange={handleActiveWindowChange}
                  theme={theme}
                  ariaLabel="Activity window"
                  roleVariant="tablist"
                />
              </div>
              <div className={boardContainerCls}>
                <HOFBoardList
                  rows={activeRows}
                  hasMore={activeItems.length > activeLimit}
                  onLoadMore={() =>
                    setVisibleCounts((prev) => ({
                      ...prev,
                      active: activeLimit + 10,
                    }))
                  }
                  onEntityClick={onEntityClick}
                  theme={theme}
                  emptyTitle="NO RECENT RUNS"
                  emptyMessage="No verified runs logged in this window yet."
                />
              </div>
            </div>

          {/* MOST CONSISTENT (MONTHLY STREAKS) */}
          <div
            id="hof-streaks"
            className="scroll-mt-[calc(var(--asr-header-h,64px)+5.5rem)] sm:scroll-mt-24 flex flex-col gap-2"
          >
              <div className="flex flex-wrap items-end justify-between gap-2 pt-1 pb-1">
                <ASRSectionHeading
                  title="MOST CONSISTENT"
                  subtitle={
                    streakMode === "best"
                      ? "LONGEST CONSECUTIVE ACTIVE MONTHS"
                      : "ACTIVE CONSECUTIVE MONTH STREAK"
                  }
                  theme={theme}
                  className="p-0"
                />
                <InspectorSegmentedControl
                  options={[
                    { label: "ALL-TIME", value: "best" },
                    { label: "ACTIVE", value: "current" },
                  ]}
                  value={streakMode}
                  onChange={handleStreakModeChange}
                  theme={theme}
                  ariaLabel="Streak mode"
                  roleVariant="tablist"
                />
              </div>
              <div className={boardContainerCls}>
                <HOFBoardList
                  rows={streakRows}
                  hasMore={streakItems.length > streakLimit}
                  onLoadMore={() =>
                    setVisibleCounts((prev) => ({
                      ...prev,
                      streaks: streakLimit + 10,
                    }))
                  }
                  onEntityClick={onEntityClick}
                  theme={theme}
                  emptyTitle="NO STREAKS YET"
                  emptyMessage="Consecutive active months appear here."
                />
              </div>
            </div>
        </div>

        {/* Medal Table */}
        <div
          id="hof-medals"
          className={cn(
            "scroll-mt-[calc(var(--asr-header-h,64px)+5.5rem)] sm:scroll-mt-24 flex flex-col gap-2",
            embedded ? "px-3 sm:px-4" : "px-4 sm:px-6",
          )}
        >
            <ASRSectionHeading
              title="WORLDWIDE MEDAL COUNT"
              theme={theme}
              className="pt-2 pb-1"
            />
            <div
              className={cn(
                "rounded-2xl border overflow-hidden",
                isDark
                  ? "bg-zinc-950/70 border-white/[0.08]"
                  : "bg-white border-black/[0.08]",
              )}
            >
              <div className="overflow-x-auto overflow-y-hidden overscroll-x-contain no-scrollbar">
                <table className="w-full text-left border-collapse min-w-[356px] table-fixed">
                  <thead
                    className={cn(
                      "border-b",
                      isDark
                        ? "bg-white/[0.02] border-white/[0.08]"
                        : "bg-zinc-50 border-black/[0.08]",
                    )}
                  >
                    <tr>
                      <th
                        scope="col"
                        className="py-3 pl-3 sm:pl-6 w-10 sm:w-20 text-left uppercase text-[10px] font-black tracking-[0.14em] text-zinc-500"
                      >
                        #
                      </th>
                      <th
                        scope="col"
                        className="py-3 px-2 sm:px-4 w-auto min-w-[116px] text-left uppercase text-[10px] font-black tracking-[0.14em] text-zinc-500"
                      >
                        COUNTRY
                      </th>
                      <MedalSortableHeader
                        label="🥇"
                        ariaLabel="gold medals"
                        sortKey="gold"
                        className="w-11 sm:w-20"
                        theme={theme}
                        medalSort={medalSort}
                        onMedalSort={handleMedalSort}
                      />
                      <MedalSortableHeader
                        label="🥈"
                        ariaLabel="silver medals"
                        sortKey="silver"
                        className="w-11 sm:w-20"
                        theme={theme}
                        medalSort={medalSort}
                        onMedalSort={handleMedalSort}
                      />
                      <MedalSortableHeader
                        label="🥉"
                        ariaLabel="bronze medals"
                        sortKey="bronze"
                        className="w-11 sm:w-20"
                        theme={theme}
                        medalSort={medalSort}
                        onMedalSort={handleMedalSort}
                      />
                      <MedalSortableHeader
                        label="TOTAL"
                        ariaLabel="total medals"
                        sortKey="total"
                        className="w-16 min-w-[64px] sm:w-24 pr-1 sm:pr-2"
                        theme={theme}
                        medalSort={medalSort}
                        onMedalSort={handleMedalSort}
                      />
                    </tr>
                  </thead>
                  <tbody
                    className={cn(
                      "divide-y",
                      isDark ? "divide-white/[0.06]" : "divide-black/[0.06]",
                    )}
                  >
                    {stats.medalCount.map((c) => {
                      const handleInspectCountry = () => {
                        trackEvent("select_content", {
                          content_type: "hof_country",
                          item_id: c.name,
                        });
                        onEntityClick("region", { ...c, type: "country" });
                      };
                      return (
                        <tr
                          key={c.name}
                          onClick={handleInspectCountry}
                          className={cn(
                            "transition-colors duration-150 group cursor-pointer focus-within:ring-2 focus-within:ring-orange-500 focus-within:ring-inset",
                            isDark
                              ? "hover:bg-white/[0.04] active:bg-white/[0.06]"
                              : "hover:bg-black/[0.03] active:bg-black/[0.05]",
                          )}
                        >
                          <td className="py-3 sm:py-3.5 pl-3 sm:pl-6 text-left">
                            <div className="flex items-center justify-start">
                              <ASRRankBadge rank={c.displayRank} />
                            </div>
                          </td>
                          <td className="p-0 text-left max-w-[140px] sm:max-w-xs">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleInspectCountry();
                              }}
                              aria-label={`Inspect ${c.name} medal summary`}
                              className="w-full min-h-[48px] py-3 sm:py-3.5 px-2 sm:px-4 flex items-center gap-2 text-left min-w-0 cursor-pointer outline-none"
                            >
                              <span className="emoji-slot text-base sm:text-xl shrink-0">
                                {formatFlagsWithSpace(c.flag)}
                              </span>
                              <span
                                className={cn(
                                  "text-[13px] sm:text-[15px] font-black uppercase truncate leading-tight group-hover:text-orange-500 transition-colors",
                                  isDark ? "text-zinc-100" : "text-zinc-900",
                                )}
                              >
                                {c.name}
                              </span>
                            </button>
                          </td>
                          <td className="py-3 sm:py-3.5 px-1.5 sm:px-4 text-right">
                            <span className="text-[14px] sm:text-[16px] font-mono font-black tabular-nums tracking-tight text-amber-500">
                              {String(c.gold)}
                            </span>
                          </td>
                          <td className="py-3 sm:py-3.5 px-1.5 sm:px-4 text-right">
                            <span className="text-[13px] sm:text-[15px] font-mono font-bold tabular-nums tracking-tight text-zinc-400">
                              {String(c.silver)}
                            </span>
                          </td>
                          <td className="py-3 sm:py-3.5 px-1.5 sm:px-4 text-right">
                            <span className="text-[13px] sm:text-[15px] font-mono font-bold tabular-nums tracking-tight text-[#CE8946]">
                              {String(c.bronze)}
                            </span>
                          </td>
                          <td className="py-3 sm:py-3.5 pr-3.5 sm:pr-6 pl-1.5 sm:pl-4 text-right">
                            <span
                              className={cn(
                                "text-[14px] sm:text-[16px] font-mono font-black tabular-nums tracking-tight",
                                isDark ? "text-white" : "text-zinc-900",
                              )}
                            >
                              {String(c.total)}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

        {!embedded && (
          <div className="px-3 sm:px-6 mt-2">
            <CompactPromoFooter
              scope="page"
              entityKey="page:hof"
              theme={theme}
            />
          </div>
        )}
      </div>
    );
  },
);
