import React, { useMemo, useContext, useState, useRef } from "react";
import {
  cn,
  computeActivityStreaks,
  expandPerfActivityItems,
  parseCalendarDate,
  type ExpandableActivityItem,
} from "../../lib/asr-utils";
import { ThemeContext } from "../../theme-context";
import { ASREmptyState } from "../common/ASREmptyState";

interface ActivityChartProps {
  runs: ReadonlyArray<ExpandableActivityItem>;
  type?: "run" | "set" | "course" | "activity";
  themeColor?: "orange" | "blue" | "emerald";
  isLoading?: boolean;
  hideWhenEmpty?: boolean;
}

export const ASRWeeklyActivityChart = ({
  runs,
  type = "run",
  themeColor = "orange",
  isLoading = false,
  hideWhenEmpty = false,
}: ActivityChartProps) => {
  const theme = useContext(ThemeContext);
  const rootRef = useRef<HTMLDivElement>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);

  React.useEffect(() => {
    if (pinnedIdx === null) return;
    const handleGlobalPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setPinnedIdx(null);
      }
    };
    document.addEventListener("pointerdown", handleGlobalPointerDown);
    return () => {
      document.removeEventListener("pointerdown", handleGlobalPointerDown);
    };
  }, [pinnedIdx]);

  const expandedRuns = useMemo(() => expandPerfActivityItems(runs), [runs]);

  const { weeks, totalRuns, t1, t2 } = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const finalTotalWeeks = 52;

    const weekCounts = new Array(finalTotalWeeks).fill(0).map((_, i) => {
      const diffWeeks = finalTotalWeeks - 1 - i;
      const wStart = new Date(today);
      wStart.setDate(today.getDate() - today.getDay() - diffWeeks * 7);
      const formattedStart = wStart.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
      return {
        count: 0,
        shortDateStr: formattedStart,
        dateStr: `week of ${formattedStart}`,
      };
    });

    let runCount = 0;

    expandedRuns.forEach((r) => {
      if (!r.date) return;
      const d = parseCalendarDate(r.date);
      if (!d) return;
      d.setHours(0, 0, 0, 0);

      const runStartOfWeek = new Date(d);
      runStartOfWeek.setDate(d.getDate() - d.getDay());

      const todayStartOfWeek = new Date(today);
      todayStartOfWeek.setDate(today.getDate() - today.getDay());

      const diffTime = todayStartOfWeek.getTime() - runStartOfWeek.getTime();
      if (diffTime >= 0) {
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        const diffWeeks = Math.round(diffDays / 7);

        if (diffWeeks >= 0 && diffWeeks < finalTotalWeeks) {
          const weight =
            typeof r.count === "number" && r.count > 0 ? r.count : 1;
          weekCounts[finalTotalWeeks - 1 - diffWeeks].count += weight;
          runCount += weight;
        }
      }
    });

    const nonZero = weekCounts
      .map((w) => w.count)
      .filter((c) => c > 0)
      .sort((a, b) => a - b);
    let t1Val = 1;
    let t2Val = 2;
    if (nonZero.length > 0) {
      t1Val = nonZero[Math.max(0, Math.ceil(nonZero.length * 0.25) - 1)];
      t2Val = nonZero[Math.max(0, Math.ceil(nonZero.length * 0.5) - 1)];
      if (t2Val <= t1Val) t2Val = t1Val + 1;
    }

    return { weeks: weekCounts, totalRuns: runCount, t1: t1Val, t2: t2Val };
  }, [expandedRuns]);

  const streaks = useMemo(
    () => computeActivityStreaks(expandedRuns),
    [expandedRuns],
  );
  const currentYearLabel = new Date().getFullYear();

  const unitMap = {
    run: "run",
    set: "set",
    course: "course",
    activity: "entry",
  };

  const pluralMap = {
    run: "runs",
    set: "sets",
    course: "courses",
    activity: "entries",
  };

  const unit = unitMap[type as keyof typeof unitMap] || "run";
  const unitPlural = pluralMap[type as keyof typeof pluralMap] || "runs";

  const cssColors = {
    orange: {
      dark: [
        "bg-black/5 dark:bg-white/5",
        "bg-orange-900/60",
        "bg-orange-700/80",
        "bg-orange-500",
      ],
      light: [
        "bg-black/5 dark:bg-white/5",
        "bg-orange-200",
        "bg-orange-400",
        "bg-orange-500",
      ],
      text: "text-orange-500",
      ring: "ring-orange-500",
      hoverRing: "md:hover:ring-orange-500",
    },
    blue: {
      dark: [
        "bg-black/5 dark:bg-white/5",
        "bg-blue-900/60",
        "bg-blue-700/80",
        "bg-blue-500",
      ],
      light: [
        "bg-black/5 dark:bg-white/5",
        "bg-blue-200",
        "bg-blue-400",
        "bg-blue-500",
      ],
      text: "text-blue-500",
      ring: "ring-blue-500",
      hoverRing: "md:hover:ring-blue-500",
    },
    emerald: {
      dark: [
        "bg-black/5 dark:bg-white/5",
        "bg-emerald-900/60",
        "bg-emerald-700/80",
        "bg-emerald-500",
      ],
      light: [
        "bg-black/5 dark:bg-white/5",
        "bg-emerald-200",
        "bg-emerald-400",
        "bg-emerald-500",
      ],
      text: "text-emerald-500",
      ring: "ring-emerald-500",
      hoverRing: "md:hover:ring-emerald-500",
    },
  };

  const currentColors = cssColors[themeColor] || cssColors.orange;
  const activeColorSet =
    theme === "dark" ? currentColors.dark : currentColors.light;

  const activeWeekIdx = hoveredIdx !== null ? hoveredIdx : pinnedIdx;
  const activeWeek =
    activeWeekIdx !== null && weeks[activeWeekIdx]
      ? weeks[activeWeekIdx]
      : null;

  if (isLoading) {
    return (
      <div className="flex flex-col gap-2 relative">
        <div className="flex justify-between items-center h-5">
          <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest pl-1">
            52-WEEK ACTIVITY
          </span>
          <div className="w-16 h-3 bg-black/10 dark:bg-white/10 rounded animate-pulse" />
        </div>
        <div className="w-full relative pb-1">
          <div
            className="grid gap-[2px] sm:gap-1 relative w-full"
            style={{ gridTemplateColumns: `repeat(13, minmax(0, 1fr))` }}
          >
            {Array.from({ length: 52 }).map((_, i) => (
              <div
                key={i}
                className="w-full aspect-square rounded-[2px] bg-black/5 dark:bg-white/5 animate-pulse"
                style={{ animationDelay: `${i * 0.02}s` }}
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (totalRuns === 0) {
    if (streaks.activeMonths > 0) {
      return (
        <div className="flex flex-col gap-2">
          <div className="flex justify-between items-center h-5">
            <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest pl-1">
              CAREER ACTIVITY
            </span>
            <span className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400">
              0 in last 52w
            </span>
          </div>
          <div
            className={cn(
              "grid grid-cols-4 gap-1.5 pt-2.5 border-t text-center",
              theme === "dark" ? "border-white/[0.06]" : "border-black/[0.06]",
            )}
          >
            <div className="flex flex-col">
              <span className="text-[10px] font-black uppercase tracking-wider opacity-50">
                30D
              </span>
              <span className="font-mono text-xs font-black tabular-nums">
                {streaks.runs30d}
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] font-black uppercase tracking-wider opacity-50">
                {currentYearLabel}
              </span>
              <span className="font-mono text-xs font-black tabular-nums">
                {streaks.runsYear}
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] font-black uppercase tracking-wider opacity-50">
                STREAK
              </span>
              <span className="font-mono text-xs font-black tabular-nums">
                {streaks.currentMonthStreak}m
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] font-black uppercase tracking-wider opacity-50">
                BEST
              </span>
              <span className="font-mono text-xs font-black tabular-nums">
                {streaks.bestMonthStreak}m
              </span>
            </div>
          </div>
        </div>
      );
    }
    if (hideWhenEmpty) return null;
    return (
      <div>
        <ASREmptyState
          theme={theme || "light"}
          title="No Activity"
          message={`No ${unitPlural} recorded in this 52-week period.`}
        />
      </div>
    );
  }

  return (
    <div ref={rootRef} className="flex flex-col gap-2 relative">
      {/* Zero-shift single-line header (SKILL-056 / APW-032 parity) */}
      <div className="flex items-center justify-between gap-2 h-5 min-w-0">
        <div className="flex items-center min-w-0 pl-1">
          {activeWeek ? (
            <span className="text-[10px] font-mono font-bold tabular-nums truncate">
              <span className={currentColors.text}>
                {activeWeek.count} {activeWeek.count === 1 ? unit : unitPlural}
              </span>
              <span className="text-zinc-500 dark:text-zinc-400">
                {" "}
                · wk of {activeWeek.shortDateStr}
              </span>
            </span>
          ) : (
            <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest truncate">
              52-WEEK ACTIVITY
            </span>
          )}
        </div>
        <span className="text-[10px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 shrink-0 whitespace-nowrap">
          {totalRuns} {totalRuns === 1 ? unit : unitPlural}
        </span>
      </div>

      <div className="w-full relative pb-1 no-scrollbar">
        <div
          className="grid gap-[2px] sm:gap-1 relative w-full"
          style={{
            gridTemplateColumns: `repeat(13, minmax(0, 1fr))`,
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") setHoveredIdx(null);
          }}
        >
          {weeks.map((week, i) => {
            let levelIdx = 0;
            if (week.count > 0 && week.count <= t1) levelIdx = 1;
            else if (week.count > t1 && week.count <= t2) levelIdx = 2;
            else if (week.count > t2) levelIdx = 3;

            const isActive = activeWeekIdx === i;
            const isPinned = pinnedIdx === i;

            return (
              <button
                key={i}
                type="button"
                aria-label={`${week.count} ${week.count === 1 ? unit : unitPlural}, ${week.dateStr}`}
                title={`${week.count} ${week.count === 1 ? unit : unitPlural} (${week.dateStr})`}
                className={cn(
                  "w-full aspect-square rounded-[2px] transition-all duration-150 cursor-pointer z-10 outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:z-20",
                  "md:hover:ring-2 md:hover:ring-opacity-60 md:hover:scale-125 md:hover:z-20",
                  currentColors.hoverRing,
                  isActive &&
                    `ring-2 ring-opacity-80 scale-125 z-20 ${currentColors.ring}`,
                  isPinned && "ring-offset-1 ring-offset-transparent",
                  activeColorSet[levelIdx],
                )}
                onClick={() => {
                  setPinnedIdx((prev) => (prev === i ? null : i));
                }}
                onFocus={() => setHoveredIdx(i)}
                onBlur={() => setHoveredIdx(null)}
                onPointerEnter={(e) => {
                  if (e.pointerType === "mouse") {
                    setHoveredIdx(i);
                  }
                }}
              />
            );
          })}
        </div>
      </div>

      {streaks.activeMonths > 0 && (
        <div
          className={cn(
            "grid grid-cols-4 gap-1.5 pt-2.5 mt-1 border-t text-center",
            theme === "dark" ? "border-white/[0.06]" : "border-black/[0.06]",
          )}
        >
          <div className="flex flex-col">
            <span className="text-[10px] font-black uppercase tracking-wider opacity-50">
              30D
            </span>
            <span className="font-mono text-xs font-black tabular-nums">
              {streaks.runs30d}
            </span>
          </div>
          <div className="flex flex-col">
            <span className="text-[10px] font-black uppercase tracking-wider opacity-50">
              {currentYearLabel}
            </span>
            <span className="font-mono text-xs font-black tabular-nums">
              {streaks.runsYear}
            </span>
          </div>
          <div className="flex flex-col">
            <span className="text-[10px] font-black uppercase tracking-wider opacity-50">
              STREAK
            </span>
            <span
              className={cn(
                "font-mono text-xs font-black tabular-nums",
                streaks.currentMonthStreak > 0 && currentColors.text,
              )}
            >
              {streaks.currentMonthStreak}m
            </span>
          </div>
          <div className="flex flex-col">
            <span className="text-[10px] font-black uppercase tracking-wider opacity-50">
              BEST
            </span>
            <span className="font-mono text-xs font-black tabular-nums">
              {streaks.bestMonthStreak}m
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

