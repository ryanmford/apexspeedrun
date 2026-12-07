import React, { useMemo } from "react";
import { MapPin, User, ArrowRight, Trophy, Users, Globe, Target, Timer } from "lucide-react";
import { CountUp } from "../../common/CountUp";
import { cn } from "../../../lib/asr-utils";
import type { KpiStats } from "../../../types";

const MISSION_TARGETS = {
  countries: 100,
  players: 1000,
  courses: 1000,
  runs: 10000,
} as const;

interface HomeKpiGridProps {
  isLoading: boolean;
  isHydratingDetails?: boolean;
  kpi: KpiStats | null;
  totalGyms: number;
  totalTeams: number;
  totalMedals: number;
  playerCountries: number;
  teamCountries: number;
  totalFires: number;
  totalCoins: number;
  onNavigatePlayers: () => void;
  onNavigateCourses: () => void;
  onNavigateTeams: () => void;
  onNavigateHof: () => void;
  onNavigateRegions: () => void;
}

const KPI_CARD_BASE =
  "col-span-12 sm:col-span-6 relative overflow-hidden bg-white dark:bg-zinc-950/70 border border-black/[0.08] dark:border-white/[0.08] rounded-2xl p-4 sm:p-5 flex flex-col items-start text-left cursor-pointer transition-colors duration-200 group hover:bg-zinc-50 dark:hover:bg-white/[0.03] hover:border-black/[0.16] dark:hover:border-white/[0.16] min-h-[164px] outline-none focus-visible:ring-2 focus-visible:ring-orange-500 appearance-none";

export const HomeKpiGrid = React.memo(
  ({
    isLoading,
    isHydratingDetails = false,
    kpi,
    totalGyms,
    totalTeams,
    totalMedals,
    playerCountries,
    teamCountries,
    totalFires,
    totalCoins,
    onNavigatePlayers,
    onNavigateCourses,
    onNavigateTeams,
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
          barClass: "bg-indigo-500",
          textClass: "text-indigo-500",
          icon: <Globe className="w-3.5 h-3.5 text-indigo-500" />,
          onClick: onNavigateRegions,
        },
        {
          label: "PLAYERS",
          current: playersCount,
          target: MISSION_TARGETS.players,
          barClass: "bg-orange-500",
          textClass: "text-orange-500",
          icon: <User className="w-3.5 h-3.5 text-orange-500" />,
          onClick: onNavigatePlayers,
        },
        {
          label: "COURSES",
          current: coursesCount,
          target: MISSION_TARGETS.courses,
          barClass: "bg-emerald-500",
          textClass: "text-emerald-500",
          icon: <MapPin className="w-3.5 h-3.5 text-emerald-500" />,
          onClick: onNavigateCourses,
        },
        {
          label: "RUNS",
          current: runsCount,
          target: MISSION_TARGETS.runs,
          barClass: "bg-amber-500",
          textClass: "text-amber-500",
          icon: <Timer className="w-3.5 h-3.5 text-amber-500" />,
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
        <div className="grid grid-cols-12 gap-4 w-full max-w-4xl mx-auto px-2">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="col-span-12 sm:col-span-6 bg-black/[0.03] dark:bg-white/[0.03] border border-black/[0.06] dark:border-white/[0.06] rounded-2xl p-5 h-[168px] flex flex-col items-start justify-between gap-3 animate-pulse"
            >
              <div className="space-y-2 w-full">
                <div className="w-28 h-7 bg-black/10 dark:bg-white/10 rounded-lg" />
                <div className="w-36 h-3.5 bg-black/10 dark:bg-white/10 rounded" />
              </div>
              <div className="space-y-2 w-full">
                <div className="w-24 h-3.5 bg-black/10 dark:bg-white/10 rounded" />
                <div className="w-20 h-3.5 bg-black/10 dark:bg-white/10 rounded" />
                <div className="w-28 h-3.5 bg-black/10 dark:bg-white/10 rounded" />
              </div>
            </div>
          ))}
        </div>
      );
    }

    return (
      <div className="grid grid-cols-12 gap-4 w-full max-w-4xl mx-auto px-2">
        {/* Card 1: PLAYERS & RUNS */}
        <button type="button" className={KPI_CARD_BASE} onClick={onNavigatePlayers}>
          <div className="flex flex-col items-start gap-1 z-10 w-full relative">
            <div className="flex items-center gap-2">
              <User className="w-4 h-4 text-orange-500 shrink-0" aria-hidden="true" />
              <h2 className="text-2xl sm:text-3xl font-black tracking-tighter text-zinc-900 dark:text-white uppercase leading-none">
                Players
              </h2>
            </div>
            <p className="text-xs sm:text-sm font-medium text-zinc-500">View leaderboards</p>
          </div>

          <div className="mt-auto pt-4 w-full flex items-end justify-between z-10 text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 group-hover:text-zinc-700 dark:group-hover:text-zinc-300 transition-colors">
            <div className="flex flex-col items-start gap-1 font-mono font-medium">
              <span className="flex items-baseline gap-1">
                <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base">
                  <CountUp end={kpi?.players || 0} />
                </strong>{" "}
                PLAYERS
              </span>
              <span className="flex items-baseline gap-1">
                <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base">
                  <CountUp end={kpi?.runs || 0} />
                </strong>{" "}
                RUNS
              </span>
              <span className="flex items-baseline gap-1">
                <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base">
                  <CountUp end={playerCountries || 0} />
                </strong>{" "}
                COUNTRIES
              </span>
            </div>
            <ArrowRight className="w-5 h-5 text-orange-500 opacity-50 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all duration-200 shrink-0" />
          </div>
        </button>

        {/* Card 2: COURSES */}
        <button type="button" className={KPI_CARD_BASE} onClick={onNavigateCourses}>
          <div className="flex flex-col items-start gap-1 z-10 w-full relative">
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
              <h2 className="text-2xl sm:text-3xl font-black tracking-tighter text-zinc-900 dark:text-white uppercase leading-none">
                Courses
              </h2>
            </div>
            <p className="text-xs sm:text-sm font-medium text-zinc-500">Explore courses</p>
          </div>

          <div className="mt-auto pt-4 w-full flex items-end justify-between z-10 text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 group-hover:text-zinc-700 dark:group-hover:text-zinc-300 transition-colors">
            <div className="flex flex-col items-start gap-1 font-mono font-medium">
              <span className="flex items-baseline gap-1">
                <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base">
                  <CountUp end={kpi?.courses || 0} />
                </strong>{" "}
                COURSES
              </span>
              <span className="flex items-baseline gap-1">
                <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base">
                  <CountUp end={kpi?.cities || 0} />
                </strong>{" "}
                CITIES
              </span>
              <span className="flex items-baseline gap-1">
                <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base">
                  <CountUp end={kpi?.countries || 0} />
                </strong>{" "}
                COUNTRIES
              </span>
            </div>
            <ArrowRight className="w-5 h-5 text-emerald-500 opacity-50 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all duration-200 shrink-0" />
          </div>
        </button>

        {/* Card 3: GYMS & TEAMS */}
        <button type="button" className={KPI_CARD_BASE} onClick={onNavigateTeams}>
          <div className="flex flex-col items-start gap-1 z-10 w-full relative">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-indigo-500 shrink-0" aria-hidden="true" />
              <h2 className="text-2xl sm:text-3xl font-black tracking-tighter text-zinc-900 dark:text-white uppercase leading-none">
                Teams
              </h2>
            </div>
            <p className="text-xs sm:text-sm font-medium text-zinc-500">Find gyms & teams</p>
          </div>

          <div className="mt-auto pt-4 w-full flex items-end justify-between z-10 text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 group-hover:text-zinc-700 dark:group-hover:text-zinc-300 transition-colors">
            <div className="flex flex-col items-start gap-1 font-mono font-medium">
              <span className="flex items-baseline gap-1">
                <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base">
                  <CountUp end={totalGyms || 0} />
                </strong>{" "}
                GYMS
              </span>
              <span className="flex items-baseline gap-1">
                <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base">
                  <CountUp end={totalTeams || 0} />
                </strong>{" "}
                TEAMS
              </span>
              <span className="flex items-baseline gap-1">
                <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base">
                  <CountUp end={teamCountries || 0} />
                </strong>{" "}
                COUNTRIES
              </span>
            </div>
            <ArrowRight className="w-5 h-5 text-indigo-500 opacity-50 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all duration-200 shrink-0" />
          </div>
        </button>

        {/* Card 4: HALL OF FAME */}
        <button type="button" className={KPI_CARD_BASE} onClick={onNavigateHof}>
          <div className="flex flex-col items-start gap-1 z-10 w-full relative">
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
              <h2 className="text-2xl sm:text-3xl font-black tracking-tighter text-zinc-900 dark:text-white uppercase leading-none">
                HOF
              </h2>
            </div>
            <p className="text-xs sm:text-sm font-medium text-zinc-500">See ASR legends</p>
          </div>

          <div className="mt-auto pt-4 w-full flex items-end justify-between z-10 text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 group-hover:text-zinc-700 dark:group-hover:text-zinc-300 transition-colors">
            <div className="flex flex-col items-start gap-1 font-mono font-medium">
              <span className="flex items-baseline gap-1">
                <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base">
                  {isHydratingDetails && totalMedals === 0 ? (
                    "—"
                  ) : (
                    <CountUp end={totalMedals || 0} />
                  )}
                </strong>{" "}
                MEDALS
              </span>
              <span className="flex items-baseline gap-1">
                <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base">
                  {isHydratingDetails && totalFires === 0 ? (
                    "—"
                  ) : (
                    <CountUp end={totalFires || 0} />
                  )}
                </strong>{" "}
                FIRES
              </span>
              <span className="flex items-baseline gap-1">
                <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base">
                  <CountUp end={Number((totalCoins || 0).toFixed(2))} decimals={2} />
                </strong>{" "}
                COINS
              </span>
            </div>
            <ArrowRight className="w-5 h-5 text-amber-500 opacity-50 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all duration-200 shrink-0" />
          </div>
        </button>

        {/* Mission Progress Strip: 100 Countries · 1K Players · 1K Courses · 10K Runs */}
        <div className="col-span-12 rounded-2xl p-5 sm:p-6 border bg-white dark:bg-zinc-950/70 border-black/[0.08] dark:border-white/[0.08] transition-colors">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <Target className="w-4 h-4 text-orange-500 shrink-0" />
              <span className="text-[11px] font-display font-black uppercase tracking-widest text-zinc-900 dark:text-white">
                Network Mission
              </span>
            </div>
            <span className="text-[10px] font-mono tabular-nums uppercase tracking-widest text-zinc-500">
              100 · 1K · 1K · 10K
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {missionItems.map((m) => (
              <button
                key={m.label}
                type="button"
                onClick={m.onClick}
                aria-label={`Explore ${m.label.toLowerCase()} (${m.current.toLocaleString()} of ${m.target.toLocaleString()})`}
                className="flex flex-col gap-1.5 text-left rounded-xl p-3 min-h-[44px] justify-center border border-black/[0.06] dark:border-white/[0.06] bg-zinc-50/70 dark:bg-white/[0.02] hover:bg-zinc-100/80 dark:hover:bg-white/[0.05] hover:border-black/[0.12] dark:hover:border-white/[0.12] transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
              >
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums w-full">
                  <span className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-300">
                    {m.icon}
                    {m.label}
                  </span>
                  <span className={cn("font-black", m.textClass)}>
                    {m.current.toLocaleString()} / {m.target.toLocaleString()}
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
    );
  },
);
