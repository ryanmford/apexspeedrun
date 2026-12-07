import React from "react";
import { MapPin, User, ChevronRight, Timer, Play } from "lucide-react";
import { cn, getCombinedFlags, normalizeName } from "../../../lib/asr-utils";
import {
  prefetchPlayerDetail,
  cancelPrefetchPlayerDetail,
  prefetchCourseDetail,
  cancelPrefetchCourseDetail,
} from "../../../hooks/useASRData";
import type { CourseData, PlayerProfile } from "../../../types";

export interface DailyRecordFeature {
  athleteName: string;
  athlete?: PlayerProfile;
  time: string;
  pts: string;
  videoUrl: string;
  courseName: string;
  course: CourseData;
}

export interface FeaturedPlayerOfDay extends PlayerProfile {
  _gRank: number;
}

interface OfTheDaySectionProps {
  topPlayer: FeaturedPlayerOfDay | null;
  topCourse: CourseData | null;
  dailyRecord: DailyRecordFeature | null;
  onPlayVideo: (url: string, title?: string) => void;
  onNavigateEntity: (type: string, data: Record<string, unknown>) => void;
}

interface FeaturedMetric {
  label: string;
  value: React.ReactNode;
  onClick?: () => void;
  ariaLabel?: string;
  prefetchCourseName?: string;
}

interface FeaturedCardSpec {
  type: "video" | "player" | "course";
  fallbackType?: string;
  videoUrl?: string;
  videoTitle?: string;
  entityData: Record<string, unknown>;
  displayName: string;
  label: string;
  icon: React.ReactNode;
  color: string;
  bg: string;
  hoverBg: string;
  hoverText: string;
  prefetchPlayerKey?: string;
  prefetchCourseName?: string;
  titleAction?: {
    onClick: () => void;
    ariaLabel: string;
  };
  metrics: FeaturedMetric[];
}

export const OfTheDaySection = React.memo(
  ({
    topPlayer,
    topCourse,
    dailyRecord,
    onPlayVideo,
    onNavigateEntity,
  }: OfTheDaySectionProps) => {
    if (!topPlayer && !topCourse && !dailyRecord) return null;

    const cards: FeaturedCardSpec[] = [];

    if (dailyRecord) {
      const courseEntity = {
        name: dailyRecord.course.name,
        ...dailyRecord.course,
      } as unknown as Record<string, unknown>;
      cards.push({
        type: "video",
        fallbackType: "course",
        videoUrl: dailyRecord.videoUrl,
        videoTitle: `${dailyRecord.athlete?.name || dailyRecord.athleteName} · ${dailyRecord.course.name} (${dailyRecord.time}s)`,
        entityData: courseEntity,
        displayName: dailyRecord.athleteName,
        label: "Run of the Day",
        icon: <Timer className="w-4 h-4" />,
        color: "text-pink-500",
        bg: "bg-pink-500/10",
        hoverBg: "group-hover:bg-pink-500",
        hoverText: "group-hover:text-pink-500 dark:group-hover:text-pink-400",
        prefetchPlayerKey: dailyRecord.athlete
          ? normalizeName(dailyRecord.athlete.pKey || dailyRecord.athlete.name)
          : undefined,
        titleAction: dailyRecord.athlete
          ? {
              onClick: () =>
                onNavigateEntity(
                  "player",
                  dailyRecord.athlete as unknown as Record<string, unknown>,
                ),
              ariaLabel: `View athlete profile for ${dailyRecord.athlete.name}`,
            }
          : undefined,
        metrics: [
          {
            label: "Course",
            value: dailyRecord.courseName,
            onClick: () => onNavigateEntity("course", courseEntity),
            ariaLabel: `Inspect course ${dailyRecord.course.name}`,
            prefetchCourseName: dailyRecord.course.name,
          },
          { label: "Time", value: `${dailyRecord.time}s` },
          { label: "LQ", value: dailyRecord.pts },
        ],
      });
    }

    if (topPlayer) {
      const pFlags = getCombinedFlags(topPlayer).trim();
      cards.push({
        type: "player",
        entityData: topPlayer as unknown as Record<string, unknown>,
        displayName: pFlags ? `${pFlags} ${topPlayer.name}` : topPlayer.name,
        label: "Player of the Day",
        icon: <User className="w-4 h-4" />,
        color: "text-orange-500",
        bg: "bg-orange-500/10",
        hoverBg: "group-hover:bg-orange-500",
        hoverText: "group-hover:text-orange-600 dark:group-hover:text-orange-400",
        prefetchPlayerKey: normalizeName(topPlayer.pKey || topPlayer.name),
        metrics: [
          { label: "Rank", value: topPlayer._gRank ? `#${topPlayer._gRank}` : "UR" },
          { label: "LQ", value: Number(topPlayer.rating || 0).toFixed(2) },
          {
            label: "POINTS",
            value: Number(
              topPlayer.pts || (topPlayer.rating || 0) * (topPlayer.courses || 0),
            ).toFixed(2),
          },
        ],
      });
    }

    if (topCourse) {
      const cFlags = getCombinedFlags(topCourse).trim();
      cards.push({
        type: "course",
        entityData: topCourse as unknown as Record<string, unknown>,
        displayName: cFlags ? `${cFlags} ${topCourse.name}` : topCourse.name,
        label: "Course of the Day",
        icon: <MapPin className="w-4 h-4" />,
        color: "text-emerald-500",
        bg: "bg-emerald-500/10",
        hoverBg: "group-hover:bg-emerald-500",
        hoverText: "group-hover:text-emerald-600 dark:group-hover:text-emerald-400",
        prefetchCourseName: topCourse.name,
        metrics: [
          {
            label: "Runs",
            value: topCourse.totalAllTimeRuns || topCourse.totalRuns || 0,
          },
          {
            label: "CR (M)",
            value: topCourse.mRecord
              ? `${Number(topCourse.mRecord).toFixed(2)}s`
              : "—",
          },
          {
            label: "CR (W)",
            value: topCourse.fRecord
              ? `${Number(topCourse.fRecord).toFixed(2)}s`
              : "—",
          },
        ],
      });
    }

    return (
      <div className="flex flex-col gap-3 mt-4 sm:mt-8 mb-4 sm:mb-8 w-full max-w-4xl mx-auto">
        <div className="flex flex-col gap-4 px-2">
          {cards.map((feat) => {
            const hasVideo = feat.type === "video" && !!feat.videoUrl;
            const handleActivate = () => {
              if (hasVideo && feat.videoUrl) {
                onPlayVideo(feat.videoUrl, feat.videoTitle);
              } else {
                onNavigateEntity(feat.fallbackType || feat.type, feat.entityData);
              }
            };
            const handlePrefetch = () => {
              if (feat.prefetchPlayerKey) {
                prefetchPlayerDetail(feat.prefetchPlayerKey);
              }
              if (feat.prefetchCourseName) {
                prefetchCourseDetail(feat.prefetchCourseName);
              }
            };
            const handleCancelPrefetch = () => {
              if (feat.prefetchPlayerKey) {
                cancelPrefetchPlayerDetail(feat.prefetchPlayerKey);
              }
              if (feat.prefetchCourseName) {
                cancelPrefetchCourseDetail(feat.prefetchCourseName);
              }
            };

            return (
              <div
                key={feat.label}
                onPointerEnter={handlePrefetch}
                onPointerLeave={handleCancelPrefetch}
                className="relative text-left w-full flex flex-col items-start justify-between rounded-2xl p-5 sm:p-7 group overflow-hidden transition-colors border min-h-[152px] bg-white dark:bg-zinc-950/70 border-black/[0.08] dark:border-white/[0.08] hover:border-black/[0.16] dark:hover:border-white/[0.16] hover:bg-zinc-50 dark:hover:bg-white/[0.03]"
              >
                {/* Stretched primary card action (never wraps nested buttons) */}
                <button
                  type="button"
                  onClick={handleActivate}
                  onFocus={handlePrefetch}
                  onBlur={handleCancelPrefetch}
                  aria-label={
                    hasVideo
                      ? `Watch ${feat.label}: ${feat.displayName}`
                      : `Open ${feat.label}: ${feat.displayName}`
                  }
                  className="absolute inset-0 z-10 rounded-2xl cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500"
                />

                <div className="w-full relative flex flex-col gap-2 pointer-events-none">
                  <div
                    className={cn(
                      "text-[10px] sm:text-xs font-bold tracking-widest uppercase flex items-center gap-1.5",
                      feat.color,
                    )}
                  >
                    {feat.icon} {feat.label}
                  </div>
                  {feat.titleAction ? (
                    <button
                      type="button"
                      onClick={feat.titleAction.onClick}
                      onFocus={handlePrefetch}
                      aria-label={feat.titleAction.ariaLabel}
                      className={cn(
                        "relative z-20 pointer-events-auto text-left font-display text-xl sm:text-2xl md:text-3xl font-black transition-colors uppercase tracking-tight leading-tight text-wrap break-words w-fit max-w-full min-h-[44px] sm:min-h-0 flex items-center pr-12 pb-0.5 text-zinc-900 dark:text-white hover:underline decoration-pink-500/60 underline-offset-4 cursor-pointer rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                        feat.hoverText,
                      )}
                    >
                      {feat.displayName}
                    </button>
                  ) : (
                    <div
                      className={cn(
                        "font-display text-xl sm:text-2xl md:text-3xl font-black transition-colors uppercase tracking-tight leading-tight text-wrap break-words w-full pr-12 pb-0.5 text-zinc-900 dark:text-white",
                        feat.hoverText,
                      )}
                    >
                      {feat.displayName}
                    </div>
                  )}
                </div>

                <div className="w-full relative flex items-end justify-between gap-3 mt-6 sm:mt-7 pointer-events-none">
                  <div className="flex items-center flex-wrap gap-4 sm:gap-6 min-w-0 flex-1">
                    {feat.metrics.map((m, i) => {
                      const valStr =
                        typeof m.value === "string" || typeof m.value === "number"
                          ? String(m.value)
                          : "";
                      const len = valStr.length || 5;
                      const valueSizeCls =
                        len > 15
                          ? "text-xs sm:text-sm md:text-base leading-tight"
                          : len > 10
                            ? "text-sm sm:text-base md:text-lg leading-tight"
                            : "text-base sm:text-lg md:text-xl";

                      return (
                        <div key={i} className="flex flex-col min-w-0 flex-shrink">
                          <span className="text-[10px] font-bold uppercase tracking-widest break-words w-full text-zinc-500">
                            {m.label}
                          </span>
                          {m.onClick ? (
                            <button
                              type="button"
                              onClick={m.onClick}
                              onMouseEnter={() => {
                                if (m.prefetchCourseName) {
                                  prefetchCourseDetail(m.prefetchCourseName);
                                }
                              }}
                              onMouseLeave={() => {
                                if (m.prefetchCourseName) {
                                  cancelPrefetchCourseDetail(m.prefetchCourseName);
                                }
                              }}
                              onFocus={() => {
                                if (m.prefetchCourseName) {
                                  prefetchCourseDetail(m.prefetchCourseName);
                                }
                              }}
                              onBlur={() => {
                                if (m.prefetchCourseName) {
                                  cancelPrefetchCourseDetail(m.prefetchCourseName);
                                }
                              }}
                              aria-label={m.ariaLabel || `Open ${valStr}`}
                              className={cn(
                                "relative z-20 pointer-events-auto text-left font-black inline-flex flex-wrap items-center min-h-[44px] sm:min-h-0 -my-2 py-2 sm:my-0 sm:py-0 mt-0.5 leading-none break-words max-w-[160px] sm:max-w-[220px] text-zinc-900 dark:text-white tabular-nums hover:text-pink-500 dark:hover:text-pink-400 underline decoration-current/30 hover:decoration-pink-500 underline-offset-4 transition-colors cursor-pointer rounded-md outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                                valueSizeCls,
                              )}
                            >
                              {m.value}
                            </button>
                          ) : (
                            <span
                              className={cn(
                                "font-black flex flex-wrap items-center mt-0.5 leading-none break-words w-full max-w-[120px] sm:max-w-[180px] text-zinc-900 dark:text-white tabular-nums",
                                valueSizeCls,
                              )}
                            >
                              {m.value}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div
                    aria-hidden="true"
                    className={cn(
                      "w-10 h-10 sm:w-11 sm:h-11 rounded-full flex flex-shrink-0 items-center justify-center transition-colors shrink-0 self-end ml-4",
                      feat.bg,
                      feat.color,
                      feat.hoverBg,
                      "group-hover:text-white",
                    )}
                  >
                    {hasVideo ? (
                      <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current ml-0.5" />
                    ) : (
                      <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6" />
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  },
);
