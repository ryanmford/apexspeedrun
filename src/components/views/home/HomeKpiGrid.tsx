import React, { useMemo } from "react";
import { MapPin, User, Globe, Target, Timer } from "lucide-react";
import { cn } from "../../../lib/asr-utils";
import type { KpiStats } from "../../../types";
import { CountUp } from "../../common/CountUp";

const MISSION_TARGETS = {
  countries: 100,
  players: 1000,
  courses: 1000,
  runs: 10000,
} as const;

interface HomeKpiGridProps {
  isLoading: boolean;
  kpi: KpiStats | null;
  onNavigatePlayers: () => void;
  onNavigateCourses: () => void;
  onNavigateHof: () => void;
  onNavigateRegions: () => void;
}

export const HomeKpiGrid = React.memo(
  ({
    isLoading,
    kpi,
    onNavigatePlayers,
    onNavigateCourses,
    onNavigateHof,
    onNavigateRegions,
  }: HomeKpiGridProps) => {
    const missionItems = useMemo(() => {
      const countriesCount = Number(kpi?.countries || 0);
      const playersCount = Number(kpi?.players || 0);
      const coursesCount = Number(kpi?.courses || 0);
      const runsCount = Number(kpi?.runs || 0);
      return [
        {
          label: "COUNTRIES",
          current: countriesCount,
          target: MISSION_TARGETS.countries,
          targetCompact: "100",
          barClass: "bg-indigo-500",
          textClass: "text-indigo-500",
          icon: <Globe className="w-3.5 h-3.5 text-indigo-500 shrink-0" />,
          onClick: onNavigateRegions,
        },
        {
          label: "PLAYERS",
          current: playersCount,
          target: MISSION_TARGETS.players,
          targetCompact: "1K",
          barClass: "bg-orange-500",
          textClass: "text-orange-500",
          icon: <User className="w-3.5 h-3.5 text-orange-500 shrink-0" />,
          onClick: onNavigatePlayers,
        },
        {
          label: "COURSES",
          current: coursesCount,
          target: MISSION_TARGETS.courses,
          targetCompact: "1K",
          barClass: "bg-emerald-500",
          textClass: "text-emerald-500",
          icon: <MapPin className="w-3.5 h-3.5 text-emerald-500 shrink-0" />,
          onClick: onNavigateCourses,
        },
        {
          label: "RUNS",
          current: runsCount,
          target: MISSION_TARGETS.runs,
          targetCompact: "10K",
          barClass: "bg-amber-500",
          textClass: "text-amber-500",
          icon: <Timer className="w-3.5 h-3.5 text-amber-500 shrink-0" />,
          onClick: onNavigateHof,
        },
      ].map((m) => ({
        ...m,
        pct: Math.min(100, Math.max(0, (m.current / m.target) * 100)),
      }));
    }, [
      kpi?.countries,
      kpi?.players,
      kpi?.courses,
      kpi?.runs,
      onNavigateRegions,
      onNavigatePlayers,
      onNavigateCourses,
      onNavigateHof,
    ]);

    if (isLoading) {
      return (
        <div className="w-full">
          <div className="bg-black/[0.03] dark:bg-white/[0.03] border border-black/[0.06] dark:border-white/[0.06] rounded-2xl p-5 h-[132px] flex flex-col justify-between gap-4 animate-pulse">
            <div className="flex items-center justify-between">
              <div className="w-36 h-5 bg-black/10 dark:bg-white/10 rounded" />
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-14 rounded-xl bg-black/[0.06] dark:bg-white/[0.06]"
                />
              ))}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="w-full">
        <div className="rounded-2xl border overflow-hidden bg-white dark:bg-[#0a0a0c] border-black/[0.12] dark:border-white/[0.12] transition-colors">
          <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-2.5 border-b border-black/[0.09] dark:border-white/[0.09] bg-zinc-100/75 dark:bg-white/[0.035]">
            <div className="flex items-center gap-2 min-w-0">
              <Target className="w-4 h-4 text-orange-500 shrink-0" />
              <span className="text-[11px] sm:text-xs font-display font-black uppercase tracking-widest text-zinc-900 dark:text-white truncate">
                Global Network
              </span>
              <span className="hidden sm:inline text-[10px] font-mono tabular-nums uppercase tracking-wider text-zinc-500 truncate">
                / GOAL: 100 COUNTRIES / 1K PLAYERS / 1K COURSES / 10K RUNS
              </span>
            </div>
          </div>

          <div className="p-3.5 sm:p-5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
              {missionItems.map((m) => (
                <button
                  key={m.label}
                  type="button"
                  onClick={m.onClick}
                  aria-label={`Explore ${m.label.toLowerCase()} (${m.current.toLocaleString()} of ${m.target.toLocaleString()})`}
                  className="flex flex-col gap-2 text-left rounded-xl p-3 min-h-[56px] justify-center border border-black/[0.09] dark:border-white/[0.09] bg-zinc-50/90 dark:bg-white/[0.03] hover:bg-zinc-100 dark:hover:bg-white/[0.06] hover:border-black/[0.16] dark:hover:border-white/[0.16] transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                >
                  <div className="flex items-center justify-between gap-1.5 text-[10px] font-mono tabular-nums w-full">
                    <span className="flex items-center gap-1 min-w-0 overflow-hidden font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-300">
                      {m.icon}
                      <span className="truncate">{m.label}</span>
                    </span>
                    <span className={cn("font-black shrink-0", m.textClass)}>
                      <CountUp
                        end={m.current}
                        sessionKey={`home:kpi:${m.label.toLowerCase()}`}
                        reserveSlotWidth
                      />{" "}
                      <span className="text-zinc-400 dark:text-zinc-500 font-bold">
                        OF
                      </span>{" "}
                      {m.targetCompact}
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full overflow-hidden bg-black/10 dark:bg-white/10">
                    <div
                      className={cn(
                        "h-full rounded-full transition-all duration-700",
                        m.barClass,
                      )}
                      style={{
                        width: `${Math.max(m.pct, m.current > 0 ? 2 : 0)}%`,
                      }}
                    />
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  },
);
