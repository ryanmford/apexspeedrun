import React, { useState, useRef, useCallback } from "react";
import { ChevronRight, Play, Trophy } from "lucide-react";
import {
  cn,
  getCombinedFlags,
  isSafeHttpUrl,
  normalizeName,
  recordDriveVideoAspect,
  resolveVideoThumbnailUrl,
} from "../../../lib/asr-utils";
import type { VideoQueueItem } from "../../../store/useAppStore";
import { InspectorSegmentedControl } from "../../common/ASRPrimitives";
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
  rank?: number;
  isCR?: boolean;
  videoUrl: string;
  courseName: string;
  course: CourseData;
}

export interface FeaturedPlayerOfDay extends PlayerProfile {
  _gRank: number;
  bestVideoUrl: string;
  bestVideoCourseName: string;
  bestVideoRawCourseName: string;
  bestVideoCourse?: CourseData;
  bestVideoTime: string;
  bestVideoLq: string;
  bestVideoRank: number;
}

interface OfTheDaySectionProps {
  theme?: "light" | "dark";
  topPlayer: FeaturedPlayerOfDay | null;
  topCourse: CourseData | null;
  dailyRecord: DailyRecordFeature | null;
  onPlayVideo: (
    url: string,
    title?: string,
    queue?: VideoQueueItem[],
    startIndex?: number,
  ) => void;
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
  id: "run" | "player" | "course";
  shortLabel: string;
  type: "video" | "player" | "course";
  fallbackType?: string;
  videoUrl?: string;
  videoTitle?: string;
  previewVideoUrl?: string;
  previewVideoTitle?: string;
  entityData: Record<string, unknown>;
  displayName: string;
  label: string;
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
  videoCredit?: {
    courseLabel: string;
    detailLabel: string;
    onClick?: () => void;
    ariaLabel?: string;
    prefetchCourseName?: string;
  };
  metrics: FeaturedMetric[];
}

export const OfTheDaySection = React.memo(
  ({
    theme = "dark",
    topPlayer,
    topCourse,
    dailyRecord,
    onPlayVideo,
    onNavigateEntity,
  }: OfTheDaySectionProps) => {
    const [activeIdx, setActiveIdx] = useState(0);
    const [failedThumbs, setFailedThumbs] = useState<Record<string, boolean>>(
      {},
    );
    const touchStartRef = useRef<{ x: number; y: number } | null>(null);

    const cards: FeaturedCardSpec[] = [];

    if (dailyRecord) {
      const courseEntity = {
        name: dailyRecord.course.name,
        ...dailyRecord.course,
      } as unknown as Record<string, unknown>;
      const athleteEntity = dailyRecord.athlete
        ? (dailyRecord.athlete as unknown as Record<string, unknown>)
        : null;
      cards.push({
        id: "run",
        shortLabel: "RUN",
        type: athleteEntity ? "player" : "course",
        previewVideoUrl: dailyRecord.videoUrl,
        previewVideoTitle: `${dailyRecord.athlete?.name || dailyRecord.athleteName} · ${dailyRecord.course.name} (${dailyRecord.time})`,
        entityData: athleteEntity || courseEntity,
        displayName: dailyRecord.athleteName,
        label: dailyRecord.isCR
          ? "Run of the Day · 🥇"
          : dailyRecord.rank === 2
            ? "Run of the Day · 🥈"
            : dailyRecord.rank === 3
              ? "Run of the Day · 🥉"
              : dailyRecord.rank
                ? `Run of the Day · #${dailyRecord.rank}`
                : "Run of the Day",
        color: "text-orange-700 dark:text-orange-400",
        bg: "bg-orange-500/10",
        hoverBg: "group-hover:bg-orange-600 dark:group-hover:bg-orange-500",
        hoverText:
          "group-hover:text-orange-600 dark:group-hover:text-orange-400",
        prefetchPlayerKey: dailyRecord.athlete
          ? normalizeName(dailyRecord.athlete.pKey || dailyRecord.athlete.name)
          : undefined,
        prefetchCourseName: !athleteEntity ? dailyRecord.course.name : undefined,
        metrics: [
          {
            label: "Course",
            value: dailyRecord.courseName,
            onClick: () => onNavigateEntity("course", courseEntity),
            ariaLabel: `Inspect course ${dailyRecord.course.name}`,
            prefetchCourseName: dailyRecord.course.name,
          },
          { label: "Time", value: `${dailyRecord.time}` },
          { label: "LQ", value: dailyRecord.pts },
        ],
      });
    }

    if (topPlayer && isSafeHttpUrl(topPlayer.bestVideoUrl)) {
      const pFlags = getCombinedFlags(topPlayer).trim();
      const rawCourseLabel =
        topPlayer.bestVideoRawCourseName || topPlayer.bestVideoCourseName;
      const bestCourseEntity = topPlayer.bestVideoCourse
        ? ({
            name: topPlayer.bestVideoCourse.name,
            ...topPlayer.bestVideoCourse,
          } as unknown as Record<string, unknown>)
        : null;
      const rankTag =
        topPlayer.bestVideoRank === 1
          ? "🥇"
          : topPlayer.bestVideoRank === 2
            ? "🥈"
            : topPlayer.bestVideoRank === 3
              ? "🥉"
              : topPlayer.bestVideoRank > 1
                ? `#${topPlayer.bestVideoRank}`
                : null;
      cards.push({
        id: "player",
        shortLabel: "PLAYER",
        type: "player",
        previewVideoUrl: topPlayer.bestVideoUrl,
        previewVideoTitle: `${topPlayer.name} · ${rawCourseLabel} (${topPlayer.bestVideoTime})`,
        entityData: topPlayer as unknown as Record<string, unknown>,
        displayName: pFlags ? `${pFlags} ${topPlayer.name}` : topPlayer.name,
        label: "Player of the Day",
        color: "text-orange-700 dark:text-orange-400",
        bg: "bg-orange-500/10",
        hoverBg: "group-hover:bg-orange-600 dark:group-hover:bg-orange-500",
        hoverText:
          "group-hover:text-orange-600 dark:group-hover:text-orange-400",
        prefetchPlayerKey: normalizeName(topPlayer.pKey || topPlayer.name),
        videoCredit: {
          courseLabel: topPlayer.bestVideoCourseName,
          detailLabel: `${topPlayer.bestVideoTime}${rankTag ? ` · ${rankTag}` : ""}`,
          onClick: bestCourseEntity
            ? () => onNavigateEntity("course", bestCourseEntity)
            : undefined,
          ariaLabel: rawCourseLabel
            ? `Inspect course ${rawCourseLabel}`
            : undefined,
          prefetchCourseName: rawCourseLabel || undefined,
        },
        metrics: [
          {
            label: "Rank",
            value: topPlayer._gRank ? `#${topPlayer._gRank}` : "UR",
          },
          { label: "LQ", value: Number(topPlayer.rating || 0).toFixed(2) },
          {
            label: "Points",
            value: Number(
              topPlayer.pts ||
                (topPlayer.rating || 0) * (topPlayer.courses || 0),
            ).toFixed(2),
          },
        ],
      });
    }

    if (topCourse) {
      const cFlags = getCombinedFlags(topCourse).trim();
      const rawWalkthrough = (
        topCourse.demoVideo ||
        topCourse.videoUrl ||
        ""
      ).trim();
      const hasWalkthrough = isSafeHttpUrl(rawWalkthrough);
      const fallbackCrRun = !hasWalkthrough
        ? [...(topCourse.allTimeAthletesM || []), ...(topCourse.allTimeAthletesF || [])]
            .filter(
              (r) =>
                r &&
                Number(r[1]) > 0 &&
                typeof r[2] === "string" &&
                isSafeHttpUrl(r[2].trim()),
            )
            .sort((a, b) => Number(a[1]) - Number(b[1]))[0]
        : undefined;
      const resolvedCourseVideo = hasWalkthrough
        ? rawWalkthrough
        : fallbackCrRun?.[2]?.trim();

      cards.push({
        id: "course",
        shortLabel: "COURSE",
        type: "course",
        previewVideoUrl: resolvedCourseVideo || undefined,
        previewVideoTitle: resolvedCourseVideo
          ? hasWalkthrough
            ? `${topCourse.name} · Course Rules`
            : `${topCourse.name} · Verified Run (${Number(fallbackCrRun?.[1] || 0).toFixed(2)})`
          : undefined,
        entityData: topCourse as unknown as Record<string, unknown>,
        displayName: cFlags ? `${cFlags} ${topCourse.name}` : topCourse.name,
        label: "Course of the Day",
        color: "text-emerald-700 dark:text-emerald-400",
        bg: "bg-emerald-500/10",
        hoverBg: "group-hover:bg-emerald-600 dark:group-hover:bg-emerald-500",
        hoverText:
          "group-hover:text-emerald-700 dark:group-hover:text-emerald-400",
        prefetchCourseName: topCourse.name,
        metrics: [
          {
            label: "Runs",
            value: topCourse.totalAllTimeRuns || topCourse.totalRuns || 0,
          },
          {
            label: "🥇 M",
            value: topCourse.mRecord
              ? Number(topCourse.mRecord).toFixed(2)
              : "—",
          },
          {
            label: "🥇 W",
            value: topCourse.fRecord
              ? Number(topCourse.fRecord).toFixed(2)
              : "—",
          },
        ],
      });
    }

    const totalCards = cards.length;
    const safeIdx = totalCards > 0 ? Math.min(activeIdx, totalCards - 1) : 0;

    const handleStep = useCallback(
      (delta: number) => {
        if (totalCards <= 1) return;
        setActiveIdx((prev) => (prev + delta + totalCards) % totalCards);
      },
      [totalCards],
    );

    if (totalCards === 0) return null;

    const spotlightQueue: VideoQueueItem[] = [];
    for (const c of cards) {
      const clipUrl = (c.videoUrl || c.previewVideoUrl || "").trim();
      if (!clipUrl || !isSafeHttpUrl(clipUrl)) continue;
      if (spotlightQueue.some((q) => q.url === clipUrl)) continue;
      spotlightQueue.push({
        url: clipUrl,
        title: c.videoTitle || c.previewVideoTitle || c.displayName,
      });
    }

    const feat = cards[safeIdx];
    const hasVideo = feat.type === "video" && !!feat.videoUrl;
    const activePreviewUrl = feat.videoUrl || feat.previewVideoUrl;
    const activePreviewTitle =
      feat.videoTitle || feat.previewVideoTitle || feat.displayName;
    const previewThumbUrl = activePreviewUrl
      ? resolveVideoThumbnailUrl(activePreviewUrl, "lg")
      : null;

    const playSpotlightClip = (url: string, title?: string) => {
      const clean = url.trim();
      const qIdx = spotlightQueue.findIndex((q) => q.url === clean);
      onPlayVideo(
        clean,
        title,
        spotlightQueue.length > 1 ? spotlightQueue : undefined,
        qIdx >= 0 ? qIdx : 0,
      );
    };

    const handleActivate = () => {
      if (hasVideo && feat.videoUrl) {
        playSpotlightClip(feat.videoUrl, feat.videoTitle);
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
      <div className="w-full">
        <div
          onTouchStart={(e) => {
            const t = e.touches[0];
            if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
          }}
          onTouchEnd={(e) => {
            const start = touchStartRef.current;
            touchStartRef.current = null;
            const t = e.changedTouches[0];
            if (!start || !t || totalCards <= 1) return;
            const dx = t.clientX - start.x;
            const dy = t.clientY - start.y;
            if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.2) {
              handleStep(dx < 0 ? 1 : -1);
            }
          }}
          className="rounded-2xl border overflow-hidden bg-white dark:bg-[#0a0a0c] border-black/[0.12] dark:border-white/[0.12] transition-colors"
        >
          {/* Unified Header + Segmented Spotlight Tab Strip */}
          <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-2.5 border-b border-black/[0.09] dark:border-white/[0.09] bg-zinc-100/75 dark:bg-white/[0.035]">
            <div className="flex items-center gap-2 min-w-0">
              <Trophy
                className={cn("w-4 h-4 shrink-0", feat.color)}
                aria-hidden="true"
              />
              <span className="text-[11px] sm:text-xs font-display font-black uppercase tracking-widest text-zinc-900 dark:text-white truncate">
                <span className="sm:hidden">Daily</span>
                <span className="hidden sm:inline">Daily Spotlight</span>
              </span>
            </div>

            {totalCards > 1 && (
              <InspectorSegmentedControl<"run" | "player" | "course">
                ariaLabel="Daily spotlights"
                roleVariant="tablist"
                size="sm"
                theme={theme}
                className="shrink-0"
                value={feat.id}
                onChange={(nextId) => {
                  const idx = cards.findIndex((c) => c.id === nextId);
                  if (idx !== -1) setActiveIdx(idx);
                }}
                options={cards.map((c) => ({
                  value: c.id,
                  label: c.shortLabel,
                }))}
              />
            )}
          </div>

          {/* Active Spotlight Body */}
          <div
            key={feat.id}
            onPointerEnter={handlePrefetch}
            onPointerLeave={handleCancelPrefetch}
            className="relative text-left w-full flex flex-col items-start justify-between p-4 sm:p-6 group transition-colors min-h-[138px] hover:bg-zinc-50/80 dark:hover:bg-white/[0.025] asr-fade-in"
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
              className="absolute inset-0 z-10 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500"
            />

            {activePreviewUrl && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  playSpotlightClip(activePreviewUrl, activePreviewTitle);
                }}
                aria-label={`Play video: ${activePreviewTitle}`}
                className="relative z-20 pointer-events-auto w-full h-40 sm:h-52 mb-3.5 rounded-xl overflow-hidden border border-black/[0.12] dark:border-white/[0.12] bg-zinc-950 group/media cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
              >
                {previewThumbUrl && !failedThumbs[previewThumbUrl] ? (
                  <img
                    src={previewThumbUrl}
                    alt={`${feat.displayName} video preview`}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onLoad={(e) =>
                      recordDriveVideoAspect(
                        activePreviewUrl,
                        e.currentTarget.naturalWidth,
                        e.currentTarget.naturalHeight,
                      )
                    }
                    onError={() =>
                      setFailedThumbs((prev) => ({
                        ...prev,
                        [previewThumbUrl]: true,
                      }))
                    }
                    className="w-full h-full object-cover transition-transform duration-300 group-hover/media:scale-[1.02]"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-zinc-900 via-zinc-950 to-black" />
                )}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-black/20 group-hover/media:bg-black/30 transition-colors flex items-center justify-center"
                >
                  <span
                    className={cn(
                      "w-12 h-12 rounded-full flex items-center justify-center text-white shadow-lg ring-1 ring-white/25 transition-transform duration-150 group-hover/media:scale-105",
                      feat.id === "course" ? "bg-emerald-600/95" : "bg-orange-600/95",
                    )}
                  >
                    <Play className="w-5 h-5 fill-current ml-0.5" />
                  </span>
                </div>
              </button>
            )}

            <div className="w-full relative flex flex-col gap-1.5 pointer-events-none">
              <div
                className={cn(
                  "text-[10px] font-bold tracking-widest uppercase flex items-center gap-1.5",
                  feat.color,
                )}
              >
                {feat.label}
              </div>
              {feat.titleAction ? (
                <button
                  type="button"
                  onClick={feat.titleAction.onClick}
                  onFocus={handlePrefetch}
                  aria-label={feat.titleAction.ariaLabel}
                  className={cn(
                    "relative z-20 pointer-events-auto text-left font-display text-xl sm:text-2xl md:text-3xl font-black transition-colors uppercase tracking-tight leading-tight text-wrap break-words w-fit max-w-full min-h-[44px] sm:min-h-0 flex items-center pr-12 pb-0.5 text-zinc-900 dark:text-white hover:underline decoration-orange-500/60 underline-offset-4 cursor-pointer rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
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

              {feat.videoCredit && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                  <span className="uppercase tracking-wider text-[10px] font-bold opacity-75">
                    Tape:
                  </span>
                  {feat.videoCredit.onClick ? (
                    <button
                      type="button"
                      onClick={feat.videoCredit.onClick}
                      onMouseEnter={() => {
                        if (feat.videoCredit?.prefetchCourseName) {
                          prefetchCourseDetail(
                            feat.videoCredit.prefetchCourseName,
                          );
                        }
                      }}
                      onMouseLeave={() => {
                        if (feat.videoCredit?.prefetchCourseName) {
                          cancelPrefetchCourseDetail(
                            feat.videoCredit.prefetchCourseName,
                          );
                        }
                      }}
                      onFocus={() => {
                        if (feat.videoCredit?.prefetchCourseName) {
                          prefetchCourseDetail(
                            feat.videoCredit.prefetchCourseName,
                          );
                        }
                      }}
                      aria-label={feat.videoCredit.ariaLabel}
                      className="relative z-20 pointer-events-auto font-bold text-zinc-800 dark:text-zinc-200 hover:text-orange-600 dark:hover:text-orange-400 underline decoration-current/30 hover:decoration-orange-500 underline-offset-4 transition-colors cursor-pointer rounded outline-none focus-visible:ring-2 focus-visible:ring-orange-500 after:content-[''] after:absolute after:-inset-y-2.5 after:-inset-x-1"
                    >
                      {feat.videoCredit.courseLabel}
                    </button>
                  ) : (
                    <span className="font-bold text-zinc-800 dark:text-zinc-200">
                      {feat.videoCredit.courseLabel}
                    </span>
                  )}
                  <span className="tabular-nums">
                    · {feat.videoCredit.detailLabel}
                  </span>
                </div>
              )}
            </div>

            <div className="w-full relative flex items-end justify-between gap-3 mt-5 sm:mt-6 pointer-events-none">
              <div className="flex items-start flex-wrap gap-4 sm:gap-6 min-w-0 flex-1">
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
                        : "text-base sm:text-lg md:text-xl leading-tight";

                  return (
                    <div key={i} className="flex flex-col min-w-0 flex-shrink">
                      <span className="text-[10px] leading-none font-bold uppercase tracking-widest break-words w-full text-zinc-500">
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
                            "relative z-20 pointer-events-auto text-left font-black inline-flex flex-wrap items-center mt-1.5 min-h-[24px] sm:min-h-[28px] after:content-[''] after:absolute after:-inset-y-2.5 after:-inset-x-1.5 break-words max-w-[160px] sm:max-w-[220px] text-zinc-900 dark:text-white tabular-nums hover:text-orange-600 dark:hover:text-orange-400 underline decoration-current/30 hover:decoration-orange-500 underline-offset-4 transition-colors cursor-pointer rounded-md outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                            valueSizeCls,
                          )}
                        >
                          {m.value}
                        </button>
                      ) : (
                        <span
                          className={cn(
                            "font-black inline-flex flex-wrap items-center mt-1.5 min-h-[24px] sm:min-h-[28px] break-words w-full max-w-[120px] sm:max-w-[180px] text-zinc-900 dark:text-white tabular-nums",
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

              {hasVideo ? (
                <div
                  aria-hidden="true"
                  className={cn(
                    "min-h-[40px] sm:min-h-[44px] px-3.5 rounded-full flex flex-shrink-0 items-center justify-center gap-1.5 transition-colors shrink-0 self-end ml-3 text-[10px] sm:text-[11px] font-black uppercase tracking-wider",
                    feat.bg,
                    feat.color,
                    feat.hoverBg,
                    "group-hover:text-white",
                  )}
                >
                  <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-current" />
                  <span>Watch</span>
                </div>
              ) : (
                <div
                  aria-hidden="true"
                  className={cn(
                    "w-10 h-10 sm:w-11 sm:h-11 rounded-full flex flex-shrink-0 items-center justify-center transition-colors shrink-0 self-end ml-3",
                    feat.bg,
                    feat.color,
                    feat.hoverBg,
                    "group-hover:text-white",
                  )}
                >
                  <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6" />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  },
);
