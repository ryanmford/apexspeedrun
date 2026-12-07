import React, { useMemo, useContext, useState, useRef } from "react";
import { cn, computeActivityStreaks, parseCalendarDate } from "../../lib/asr-utils";
import { ThemeContext } from "../../theme-context";
import { ASREmptyState } from "../common/ASREmptyState";

interface ActivityChartProps {
  runs: { date?: string | null; count?: number }[];
  type?: "run" | "set" | "course" | "activity";
  themeColor?: "orange" | "blue" | "emerald" | "pink";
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
  const wrapperRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [hoverData, setHoverData] = useState<{
    count: number;
    weekIdx: number;
    dateStr: string;
    x: number;
    y: number;
  } | null>(null);

  const hasHover = Boolean(hoverData);

  React.useEffect(() => {
    if (!hasHover) return;
    const handleGlobalClick = (e: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setHoverData(null);
      }
    };

    document.addEventListener("pointerdown", handleGlobalClick);

    return () => {
      document.removeEventListener("pointerdown", handleGlobalClick);
    };
  }, [hasHover]);

  const { weeks, totalRuns, t1, t2 } = useMemo(() => {
    const today = new Date();
    // Reset today to midnight for precise math
    today.setHours(0, 0, 0, 0);

    const finalTotalWeeks = 52;

    const weekCounts = new Array(finalTotalWeeks).fill(0).map((_, i) => {
      const diffWeeks = (finalTotalWeeks - 1) - i;
      const wStart = new Date(today);
      wStart.setDate(today.getDate() - today.getDay() - diffWeeks * 7);
      return {
        count: 0,
        dateStr: `week of ${wStart.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`,
      };
    });

    let runCount = 0;

    runs.forEach((r) => {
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
          weekCounts[(finalTotalWeeks - 1) - diffWeeks].count += weight;
          runCount += weight;
        }
      }
    });

    const nonZero = weekCounts.map((w) => w.count).filter((c) => c > 0).sort((a, b) => a - b);
    let t1Val = 1, t2Val = 2;
    if (nonZero.length > 0) {
      t1Val = nonZero[Math.max(0, Math.ceil(nonZero.length * 0.25) - 1)];
      t2Val = nonZero[Math.max(0, Math.ceil(nonZero.length * 0.5) - 1)];
      
      if (t2Val <= t1Val) t2Val = t1Val + 1;
    }

    return { weeks: weekCounts, totalRuns: runCount, t1: t1Val, t2: t2Val };
  }, [runs]);

  const streaks = useMemo(() => computeActivityStreaks(runs), [runs]);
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
      dark: ["bg-black/5 dark:bg-white/5", "bg-orange-900/60", "bg-orange-700/80", "bg-orange-500"],
      light: ["bg-black/5 dark:bg-white/5", "bg-orange-200", "bg-orange-400", "bg-orange-500"],
      text: "text-orange-500",
      ring: "ring-orange-500",
      hoverRing: "md:hover:ring-orange-500"
    },
    blue: {
      dark: ["bg-black/5 dark:bg-white/5", "bg-orange-900/60", "bg-orange-700/80", "bg-orange-500"],
      light: ["bg-black/5 dark:bg-white/5", "bg-orange-200", "bg-orange-400", "bg-orange-500"],
      text: "text-orange-500",
      ring: "ring-orange-500",
      hoverRing: "md:hover:ring-orange-500"
    },
    emerald: {
      dark: ["bg-black/5 dark:bg-white/5", "bg-emerald-900/60", "bg-emerald-700/80", "bg-emerald-500"],
      light: ["bg-black/5 dark:bg-white/5", "bg-emerald-200", "bg-emerald-400", "bg-emerald-500"],
      text: "text-emerald-500",
      ring: "ring-emerald-500",
      hoverRing: "md:hover:ring-emerald-500"
    },
    pink: {
      dark: ["bg-black/5 dark:bg-white/5", "bg-pink-900/60", "bg-pink-700/80", "bg-pink-500"],
      light: ["bg-black/5 dark:bg-white/5", "bg-pink-200", "bg-pink-400", "bg-pink-500"],
      text: "text-pink-500",
      ring: "ring-pink-500",
      hoverRing: "md:hover:ring-pink-500"
    }
  };

  const currentColors = cssColors[themeColor] || cssColors.orange;
  const activeColorSet = theme === "dark" ? currentColors.dark : currentColors.light;

  if (isLoading) {
    return (
      <div className="flex flex-col gap-2 relative">
        <div className="flex justify-between items-end mb-1">
          <div className="flex items-center gap-3">
            <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest pl-1">
              52-WEEK ACTIVITY
            </span>
          </div>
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
          <div className="flex justify-between items-end">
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
    <div ref={wrapperRef} className="flex flex-col gap-2 relative">
      <div className="flex justify-between items-end mb-1">
        <div className="flex items-center gap-3">
          <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest pl-1">
            52-WEEK ACTIVITY
          </span>
        </div>
        <span className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400">
          {totalRuns} {totalRuns === 1 ? unit : unitPlural}
        </span>
      </div>

      <div 
        ref={scrollContainerRef}
        className="w-full relative pb-1 no-scrollbar"
      >
        <div
          ref={containerRef}
          className="grid gap-[2px] sm:gap-1 relative w-full"
          style={{
            gridTemplateColumns: `repeat(13, minmax(0, 1fr))`,
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") setHoverData(null);
          }}
        >
          {weeks.map((week, i) => {
            let levelIdx = 0;
            if (week.count > 0 && week.count <= t1) levelIdx = 1;
            else if (week.count > t1 && week.count <= t2) levelIdx = 2;
            else if (week.count > t2) levelIdx = 3;

            const showTooltip = (el: HTMLButtonElement) => {
              if (!wrapperRef.current) return;
              const outerRect = wrapperRef.current.getBoundingClientRect();
              const rect = el.getBoundingClientRect();
              const rawX = rect.left - outerRect.left + rect.width / 2;
              const clampedX = Math.max(
                75,
                Math.min(outerRect.width - 75, rawX),
              );
              setHoverData({
                count: week.count,
                weekIdx: i,
                dateStr: week.dateStr,
                x: clampedX,
                y: rect.top - outerRect.top - 8,
              });
            };

            return (
              <button
                key={i}
                type="button"
                aria-label={`${week.count} ${week.count === 1 ? unit : unitPlural}, ${week.dateStr}`}
                className={cn(
                  "w-full aspect-square rounded-[2px] transition-all duration-200 cursor-crosshair z-10 outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:z-20",
                  "md:hover:ring-2 md:hover:ring-opacity-50 md:hover:scale-125 md:hover:z-20",
                  currentColors.hoverRing,
                  hoverData?.weekIdx === i && `ring-2 ring-opacity-50 scale-125 z-20 ${currentColors.ring}`,
                  activeColorSet[levelIdx],
                )}
                onClick={(e) => showTooltip(e.currentTarget)}
                onFocus={(e) => showTooltip(e.currentTarget)}
                onBlur={() => setHoverData(null)}
                onPointerEnter={(e) => {
                  if (e.pointerType !== "mouse") return;
                  showTooltip(e.currentTarget);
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
            <span className={cn("font-mono text-xs font-black tabular-nums", streaks.currentMonthStreak > 0 && currentColors.text)}>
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

      {hoverData && (
        <div
          className={cn(
            "absolute z-50 pointer-events-none transform -translate-x-1/2 -translate-y-full px-2.5 py-1.5 rounded-lg text-xs shadow-xl border asr-fade-in",
            theme === "dark"
              ? "bg-zinc-950 border-white/[0.12] text-zinc-100"
              : "bg-white border-black/[0.12] text-zinc-900",
          )}
          style={{
            left: hoverData.x,
            top: hoverData.y,
            minWidth: "max-content",
          }}
        >
          <div className="font-bold flex items-center gap-1.5 leading-none mb-1">
            <span className={currentColors.text}>
              {hoverData.count} {hoverData.count === 1 ? unit : unitPlural}
            </span>
          </div>
          <div className={cn("text-[10px] leading-none", "theme-text-muted")}>
            {hoverData.dateStr}
          </div>
        </div>
      )}
    </div>
  );
};

