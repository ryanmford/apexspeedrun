import React, { useContext, useMemo, useState } from "react";
import {
  MapPin,
  User,
  ArrowRight,
  Trophy,
  Users,
  Globe,
  Target,
  Timer,
} from "lucide-react";
import { CountUp } from "../../common/CountUp";
import { InspectorSegmentedControl } from "../../common/ASRPrimitives";
import { ThemeContext } from "../../../theme-context";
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

const DIRECTORY_CARD_BASE =
  "relative overflow-hidden bg-zinc-50/70 dark:bg-white/[0.02] border border-black/[0.06] dark:border-white/[0.06] rounded-xl p-3.5 sm:p-4 flex flex-col items-start text-left cursor-pointer transition-colors duration-200 group hover:bg-zinc-100/80 dark:hover:bg-white/[0.05] hover:border-black/[0.14] dark:hover:border-white/[0.14] outline-none focus-visible:ring-2 focus-visible:ring-orange-500 appearance-none";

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
    const theme = useContext(ThemeContext) as "light" | "dark";
    const [activeTab, setActiveTab] = useState<"mission" | "stats">("mission");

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
          icon: <Globe className="w-3.5 h-3.5 text-indigo-500 shrink-0" />,
          onClick: onNavigateRegions,
        },
        {
          label: "PLAYERS",
          current: playersCount,
          target: MISSION_TARGETS.players,
          barClass: "bg-orange-500",
          textClass: "text-orange-500",
          icon: <User className="w-3.5 h-3.5 text-orange-500 shrink-0" />,
          onClick: onNavigatePlayers,
        },
        {
          label: "COURSES",
          current: coursesCount,
          target: MISSION_TARGETS.courses,
          barClass: "bg-emerald-500",
          textClass: "text-emerald-500",
          icon: <MapPin className="w-3.5 h-3.5 text-emerald-500 shrink-0" />,
          onClick: onNavigateCourses,
        },
        {
          label: "RUNS",
          current: runsCount,
          target: MISSION_TARGETS.runs,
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
          <div className="bg-black/[0.03] dark:bg-white/[0.03] border border-black/[0.06] dark:border-white/[0.06] rounded-2xl p-5 h-[136px] flex flex-col justify-between gap-4 animate-pulse">
            <div className="flex items-center justify-between">
              <div className="w-36 h-5 bg-black/10 dark:bg-white/10 rounded" />
              <div className="w-32 h-8 bg-black/10 dark:bg-white/10 rounded-xl" />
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
        <div className="rounded-2xl border overflow-hidden bg-white dark:bg-zinc-950/70 border-black/[0.08] dark:border-white/[0.08] transition-colors">
          {/* Header + Tab Toggle */}
          <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-2.5 border-b border-black/[0.06] dark:border-white/[0.06] bg-zinc-50/60 dark:bg-white/[0.015]">
            <div className="flex items-center gap-2 min-w-0">
              <Target className="w-4 h-4 text-orange-500 shrink-0" />
              <span className="text-[11px] sm:text-xs font-display font-black uppercase tracking-widest text-zinc-900 dark:text-white truncate">
                Global Network
              </span>
              <span className="hidden md:inline text-[10px] font-mono tabular-nums uppercase tracking-wider text-zinc-500 truncate">
                · GOAL: 100 COUNTRIES · 1K PLAYERS · 1K COURSES · 10K RUNS
              </span>
            </div>

            <InspectorSegmentedControl<"mission" | "stats">
              ariaLabel="Global Network view"
              roleVariant="tablist"
              size="sm"
              theme={theme}
              className="shrink-0"
              value={activeTab}
              onChange={setActiveTab}
              options={[
                { value: "mission", label: "MISSION" },
                { value: "stats", label: "ALL STATS" },
              ]}
            />
          </div>

          {activeTab === "mission" ? (
            <div className="p-3.5 sm:p-5 asr-fade-in">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                {missionItems.map((m) => (
                  <button
                    key={m.label}
                    type="button"
                    onClick={m.onClick}
                    aria-label={`Explore ${m.label.toLowerCase()} (${m.current.toLocaleString()} of ${m.target.toLocaleString()})`}
                    className="flex flex-col gap-2 text-left rounded-xl p-3 min-h-[56px] justify-center border border-black/[0.06] dark:border-white/[0.06] bg-zinc-50/70 dark:bg-white/[0.02] hover:bg-zinc-100/80 dark:hover:bg-white/[0.05] hover:border-black/[0.14] dark:hover:border-white/[0.14] transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                  >
                    <div className="flex items-center justify-between gap-1.5 text-[10px] font-mono tabular-nums w-full">
                      <span className="flex items-center gap-1 font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-300 truncate">
                        {m.icon}
                        <span className="truncate">{m.label}</span>
                      </span>
                      <span className={cn("font-black shrink-0", m.textClass)}>
                        {m.current.toLocaleString()}/{m.target.toLocaleString()}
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
          ) : (
            /* All 12 Network Counters & 4 Directory Cards */
            <div className="p-3.5 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 asr-fade-in">
              {/* Card 1: PLAYERS & RUNS */}
              <button
                type="button"
                className={DIRECTORY_CARD_BASE}
                onClick={onNavigatePlayers}
              >
                <div className="flex items-center justify-between w-full">
                  <div className="flex items-center gap-2">
                    <User
                      className="w-4 h-4 text-orange-500 shrink-0"
                      aria-hidden="true"
                    />
                    <h2 className="text-lg sm:text-xl font-black tracking-tight text-zinc-900 dark:text-white uppercase leading-none">
                      Players
                    </h2>
                  </div>
                  <ArrowRight className="w-4 h-4 text-orange-500 opacity-60 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all shrink-0" />
                </div>

                <div className="mt-3 w-full grid grid-cols-3 gap-2 font-mono text-[10px] sm:text-xs text-zinc-500 dark:text-zinc-400">
                  <div className="flex flex-col">
                    <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base font-black">
                      <CountUp end={kpi?.players || 0} />
                    </strong>
                    <span>PLAYERS</span>
                  </div>
                  <div className="flex flex-col">
                    <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base font-black">
                      <CountUp end={kpi?.runs || 0} />
                    </strong>
                    <span>RUNS</span>
                  </div>
                  <div className="flex flex-col">
                    <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base font-black">
                      <CountUp end={playerCountries || 0} />
                    </strong>
                    <span>COUNTRIES</span>
                  </div>
                </div>
              </button>

              {/* Card 2: COURSES */}
              <button
                type="button"
                className={DIRECTORY_CARD_BASE}
                onClick={onNavigateCourses}
              >
                <div className="flex items-center justify-between w-full">
                  <div className="flex items-center gap-2">
                    <MapPin
                      className="w-4 h-4 text-emerald-500 shrink-0"
                      aria-hidden="true"
                    />
                    <h2 className="text-lg sm:text-xl font-black tracking-tight text-zinc-900 dark:text-white uppercase leading-none">
                      Courses
                    </h2>
                  </div>
                  <ArrowRight className="w-4 h-4 text-emerald-500 opacity-60 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all shrink-0" />
                </div>

                <div className="mt-3 w-full grid grid-cols-3 gap-2 font-mono text-[10px] sm:text-xs text-zinc-500 dark:text-zinc-400">
                  <div className="flex flex-col">
                    <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base font-black">
                      <CountUp end={kpi?.courses || 0} />
                    </strong>
                    <span>COURSES</span>
                  </div>
                  <div className="flex flex-col">
                    <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base font-black">
                      <CountUp end={kpi?.cities || 0} />
                    </strong>
                    <span>CITIES</span>
                  </div>
                  <div className="flex flex-col">
                    <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base font-black">
                      <CountUp end={kpi?.countries || 0} />
                    </strong>
                    <span>COUNTRIES</span>
                  </div>
                </div>
              </button>

              {/* Card 3: TEAMS */}
              <button
                type="button"
                className={DIRECTORY_CARD_BASE}
                onClick={onNavigateTeams}
              >
                <div className="flex items-center justify-between w-full">
                  <div className="flex items-center gap-2">
                    <Users
                      className="w-4 h-4 text-indigo-500 shrink-0"
                      aria-hidden="true"
                    />
                    <h2 className="text-lg sm:text-xl font-black tracking-tight text-zinc-900 dark:text-white uppercase leading-none">
                      Teams
                    </h2>
                  </div>
                  <ArrowRight className="w-4 h-4 text-indigo-500 opacity-60 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all shrink-0" />
                </div>

                <div className="mt-3 w-full grid grid-cols-3 gap-2 font-mono text-[10px] sm:text-xs text-zinc-500 dark:text-zinc-400">
                  <div className="flex flex-col">
                    <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base font-black">
                      <CountUp end={totalTeams || 0} />
                    </strong>
                    <span>TEAMS</span>
                  </div>
                  <div className="flex flex-col">
                    <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base font-black">
                      <CountUp end={totalGyms || 0} />
                    </strong>
                    <span>GYMS</span>
                  </div>
                  <div className="flex flex-col">
                    <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base font-black">
                      <CountUp end={teamCountries || 0} />
                    </strong>
                    <span>COUNTRIES</span>
                  </div>
                </div>
              </button>

              {/* Card 4: HOF & MEDALS */}
              <button
                type="button"
                className={DIRECTORY_CARD_BASE}
                onClick={onNavigateHof}
              >
                <div className="flex items-center justify-between w-full">
                  <div className="flex items-center gap-2">
                    <Trophy
                      className="w-4 h-4 text-amber-500 shrink-0"
                      aria-hidden="true"
                    />
                    <h2 className="text-lg sm:text-xl font-black tracking-tight text-zinc-900 dark:text-white uppercase leading-none">
                      HOF
                    </h2>
                  </div>
                  <ArrowRight className="w-4 h-4 text-amber-500 opacity-60 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all shrink-0" />
                </div>

                <div className="mt-3 w-full grid grid-cols-3 gap-2 font-mono text-[10px] sm:text-xs text-zinc-500 dark:text-zinc-400">
                  <div
                    className="flex flex-col"
                    title="Top-3 course podium medals earned across all countries"
                  >
                    <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base font-black">
                      {isHydratingDetails && totalMedals === 0 ? (
                        "—"
                      ) : (
                        <CountUp end={totalMedals || 0} />
                      )}
                    </strong>
                    <span>MEDALS</span>
                  </div>
                  <div
                    className="flex flex-col"
                    title="Fast sprint badges: Sub-9s/8s/7s Men · Sub-11s/10s/9s Women"
                  >
                    <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base font-black">
                      {isHydratingDetails && totalFires === 0 ? (
                        "—"
                      ) : (
                        <CountUp end={totalFires || 0} />
                      )}
                    </strong>
                    <span>FIRES</span>
                  </div>
                  <div
                    className="flex flex-col"
                    title="Contribution coins earned from courses run, course records, and courses set"
                  >
                    <strong className="text-zinc-900 dark:text-white tabular-nums text-sm sm:text-base font-black">
                      <CountUp
                        end={Number((totalCoins || 0).toFixed(2))}
                        decimals={2}
                      />
                    </strong>
                    <span>COINS</span>
                  </div>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  },
);
