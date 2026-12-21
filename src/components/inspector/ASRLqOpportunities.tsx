import React, { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  MapPin,
  TrendingUp,
  Target,
  Plus,
} from "lucide-react";
import { ACTIVE_SEASON_LABEL, cn, formatLocation } from "../../lib/asr-utils";
import { computePinnedAthleteCourseRadar } from "../../lib/asr-simulation";
import { useAppStore } from "../../store/useAppStore";
import { useDataStore } from "../../store/useDataStore";
import {
  prefetchCourseDetail,
  cancelPrefetchCourseDetail,
} from "../../hooks/useASRData";
import { ASRDataContext, PlayerPerformance, PlayerProfile } from "../../types";

interface ASRLqOpportunitiesProps {
  player: PlayerProfile;
  performances: PlayerPerformance[];
  mode: "all-time" | "2026";
  dataContext: ASRDataContext;
  theme: "light" | "dark";
  onEntityClick: (type: string, data: Record<string, unknown>) => void;
  onFindUnrunCourses: () => void;
  onFindBoostCourses?: () => void;
  coursesCount?: number;
  isHydrating?: boolean;
  isPinned?: boolean;
}

export const ASRLqOpportunities = React.memo(
  ({
    player,
    performances,
    mode,
    dataContext,
    theme,
    onEntityClick,
    onFindUnrunCourses,
    onFindBoostCourses,
    coursesCount,
    isHydrating = false,
    isPinned = false,
  }: ASRLqOpportunitiesProps) => {
    const [isOpen, setIsOpen] = useState(false);
    const openSubmitModal = useAppStore((s) => s.openSubmitModal);
    const lbSeason26 = useDataStore((s) => s.lbSeason26);
    const gender: "M" | "F" = player.gender === "F" ? "F" : "M";

    const radar = useMemo(() => {
      const boards =
        mode === "2026"
          ? lbSeason26?.[gender] || dataContext.lbAT_Courses?.[gender]
          : dataContext.lbAT_Courses?.[gender];
      return computePinnedAthleteCourseRadar({
        player,
        performances,
        courseLeaderboards: boards,
        mode,
        coursesCountFallback: coursesCount,
      });
    }, [
      player,
      performances,
      mode,
      lbSeason26,
      dataContext.lbAT_Courses,
      gender,
      coursesCount,
    ]);

    // Avoid flashing false "0/N to qualify" before directory-mode player detail hydration finishes
    if (isHydrating && performances.length === 0) {
      return null;
    }

    if (radar.isQualified && radar.sortedBoostTargets.length === 0) {
      return null;
    }

    const topTargets = radar.sortedBoostTargets.slice(0, 4);
    const qualPct = Math.min(
      100,
      Math.round((radar.currentCourses / Math.max(1, radar.requiredCourses)) * 100),
    );
    const isDark = theme === "dark";

    return (
      <div
        className={cn(
          "w-full rounded-2xl border overflow-hidden transition-colors",
          isDark
            ? "bg-zinc-950/70 border-white/[0.08] text-zinc-100"
            : "bg-zinc-50/80 border-black/[0.08] text-zinc-900",
        )}
      >
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-expanded={isOpen}
          className={cn(
            "w-full px-3.5 py-3 min-h-[54px] flex items-center justify-between gap-3 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500 cursor-pointer",
            isDark ? "text-zinc-100" : "text-zinc-900",
          )}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 bg-amber-500/15 text-amber-500">
              {!radar.isQualified ? <Target size={16} /> : <TrendingUp size={16} />}
            </div>
            <div className="flex flex-col text-left min-w-0">
              <span className="font-black tracking-tight text-xs uppercase leading-none truncate">
                LQ Opportunities
              </span>
              <span
                className={cn(
                  "text-[11px] font-medium truncate mt-1 leading-none",
                  isDark ? "text-zinc-400" : "text-zinc-600",
                )}
              >
                {!radar.isQualified
                  ? `${radar.currentCourses}/${radar.requiredCourses} courses to unlock ${mode === "2026" ? ACTIVE_SEASON_LABEL : "All-Time"} rank`
                  : `${radar.sortedBoostTargets.length} course${radar.sortedBoostTargets.length === 1 ? "" : "s"} below ${radar.currentAvgLQ.toFixed(2)} avg LQ`}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {topTargets[0] && (
              <span className="hidden sm:inline-flex font-mono text-[10px] font-black uppercase tracking-wider text-amber-500 tabular-nums">
                +{topTargets[0].realisticLqGain.toFixed(2)} EST
              </span>
            )}
            {isOpen ? (
              <ChevronUp size={18} className={isDark ? "text-zinc-400" : "text-zinc-500"} />
            ) : (
              <ChevronDown size={18} className={isDark ? "text-zinc-400" : "text-zinc-500"} />
            )}
          </div>
        </button>

        {isOpen && (
          <div
            className={cn(
              "px-3.5 pb-4 pt-3 flex flex-col gap-3 border-t",
              isDark ? "border-white/[0.06]" : "border-black/[0.06]",
            )}
          >
            {!radar.isQualified && (
              <div
                className={cn(
                  "rounded-xl border p-3 flex flex-col gap-2.5",
                  isDark
                    ? "bg-amber-500/10 border-amber-500/20"
                    : "bg-amber-50 border-amber-200",
                )}
              >
                <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest">
                  <span className="text-amber-500">
                    RANK QUALIFICATION ({mode === "2026" ? ACTIVE_SEASON_LABEL : "ALL-TIME"})
                  </span>
                  <span
                    className={cn(
                      "font-mono tabular-nums",
                      isDark ? "text-zinc-200" : "text-amber-950/80",
                    )}
                  >
                    {radar.currentCourses} / {radar.requiredCourses}
                  </span>
                </div>
                <div
                  className={cn(
                    "h-2 w-full rounded-full overflow-hidden",
                    isDark ? "bg-black/40" : "bg-amber-200/70",
                  )}
                >
                  <div
                    className="h-full rounded-full bg-amber-500 transition-all duration-300"
                    style={{ width: `${qualPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span
                    className={cn(
                      "text-[11px] font-bold",
                      isDark ? "text-zinc-200" : "text-amber-950/85",
                    )}
                  >
                    Run {radar.remainingToQualify} more unique course
                    {radar.remainingToQualify === 1 ? "" : "s"} to qualify.
                  </span>
                  <button
                    type="button"
                    onClick={onFindUnrunCourses}
                    className="inline-flex items-center gap-1.5 px-3 min-h-[44px] sm:min-h-[36px] rounded-xl bg-amber-500 text-black text-[10px] font-black uppercase tracking-widest hover:bg-amber-400 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap"
                  >
                    <MapPin size={12} />
                    <span>
                      {isPinned ? "FIND UNRUN COURSES" : "PIN & FIND UNRUN COURSES"}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {topTargets.length > 0 && (
              <div className="flex flex-col gap-2">
                <span className="text-[10px] font-black uppercase tracking-[0.18em] text-zinc-500">
                  BEST REALISTIC LQ UPGRADES (MATCH YOUR PACE)
                </span>
                <div
                  className={cn(
                    "rounded-xl border overflow-hidden divide-y",
                    isDark
                      ? "bg-white/[0.02] border-white/[0.08] divide-white/[0.06]"
                      : "bg-white border-black/[0.08] divide-black/[0.06]",
                  )}
                >
                  {topTargets.map((target) => {
                    const courseMeta =
                      dataContext.cMet?.[target.courseKey] ||
                      ({ name: target.courseName } as Record<string, unknown>);
                    const courseLocation =
                      formatLocation(
                        courseMeta as {
                          city?: string;
                          country?: string;
                          continent?: string;
                        },
                      ) || undefined;
                    return (
                      <div
                        key={target.courseKey}
                        className={cn(
                          "flex items-center transition-colors",
                          isDark ? "hover:bg-white/[0.03]" : "hover:bg-black/[0.02]",
                        )}
                      >
                        <button
                          type="button"
                          onMouseEnter={() => prefetchCourseDetail(target.courseName)}
                          onMouseLeave={() => cancelPrefetchCourseDetail(target.courseName)}
                          onFocus={() => prefetchCourseDetail(target.courseName)}
                          onClick={() =>
                            onEntityClick(
                              "course",
                              courseMeta as Record<string, unknown>,
                            )
                          }
                          className={cn(
                            "flex-1 min-w-0 text-left px-3 py-2.5 min-h-[52px] flex items-center justify-between gap-3 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500",
                            isDark ? "text-zinc-100" : "text-zinc-900",
                          )}
                        >
                          <div className="flex flex-col min-w-0">
                            <span className="text-xs font-black uppercase tracking-tight truncate">
                              {target.courseName}
                            </span>
                            <span
                              className={cn(
                                "text-[10px] font-mono font-bold tabular-nums mt-0.5",
                                isDark ? "text-zinc-400" : "text-zinc-600",
                              )}
                            >
                              PR {target.currentTime.toFixed(2)} · Target{" "}
                              {target.realisticTargetTime.toFixed(2)} ·{" "}
                              {target.currentPts.toFixed(2)} LQ
                            </span>
                          </div>
                          <div className="flex flex-col items-end shrink-0 font-mono tabular-nums">
                            <span className="text-xs font-black text-amber-500">
                              +{target.realisticLqGain.toFixed(2)} LQ
                            </span>
                            <span
                              className={cn(
                                "text-[10px] font-bold",
                                isDark ? "text-zinc-400" : "text-zinc-600",
                              )}
                            >
                              -{target.realisticShaveSec.toFixed(2)}{" "}
                              {target.realisticBasis === "cr"
                                ? "to 🥇"
                                : target.realisticBasis === "cap10"
                                  ? "(-10%)"
                                  : "to avg"}
                            </span>
                          </div>
                        </button>
                        {isPinned && (
                          <button
                            type="button"
                            onClick={() =>
                              openSubmitModal({
                                courseName: target.courseName,
                                location: courseLocation,
                              })
                            }
                            aria-label={`Submit improved run for ${target.courseName}`}
                            title="Submit Run"
                            className={cn(
                              "min-w-[44px] min-h-[52px] border-l flex items-center justify-center shrink-0 transition-colors active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500 cursor-pointer",
                              isDark
                                ? "border-white/[0.06] text-white hover:bg-white/10"
                                : "border-black/[0.06] text-zinc-700 hover:text-black hover:bg-black/5",
                            )}
                          >
                            <Plus size={16} strokeWidth={2.5} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
                {onFindBoostCourses && (
                  <button
                    type="button"
                    onClick={onFindBoostCourses}
                    className={cn(
                      "mt-1 w-full min-h-[44px] px-3.5 rounded-xl border inline-flex items-center justify-center gap-2 text-[10px] font-black uppercase tracking-widest transition-colors active:scale-[0.98] outline-none focus-visible:ring-2 focus-visible:ring-orange-500 cursor-pointer whitespace-nowrap",
                      isDark
                        ? "bg-orange-500/12 border-orange-500/30 text-orange-400 hover:bg-orange-500/20"
                        : "bg-orange-50 border-orange-500/25 text-orange-600 hover:bg-orange-100/80",
                    )}
                  >
                    <MapPin size={13} />
                    <span>
                      {isPinned
                        ? "VIEW BOOST COURSES ON MAP"
                        : "PIN & VIEW BOOST COURSES ON MAP"}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  },
);
