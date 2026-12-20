import React, { useState } from "react";
import {
  MapPin,
  ChevronDown,
  Activity,
  Play,
  Timer,
  Waypoints,
} from "lucide-react";
import {
  cn,
  fixCountryEntity,
  getCombinedFlags,
  normalizeName,
  parseCalendarDate,
  resolveVideoThumbnailUrl,
} from "../../../lib/asr-utils";
import {
  prefetchPlayerDetail,
  cancelPrefetchPlayerDetail,
  prefetchCourseDetail,
  cancelPrefetchCourseDetail,
} from "../../../hooks/useASRData";
import { ASREmptyState } from "../../common/ASREmptyState";
import { InspectorSegmentedControl } from "../../common/ASRPrimitives";
import type { CourseData, RecentFeedItem } from "../../../types";

export interface RecentSetItem extends CourseData {
  timestamp: number;
}

interface RecentActivitySectionProps {
  isLoading: boolean;
  theme?: "light" | "dark";
  recentSets: RecentSetItem[];
  recentFeed: RecentFeedItem[];
  homeVisibleSets: number;
  homeVisibleRuns: number;
  onShowMoreSets: () => void;
  onShowMoreRuns: () => void;
  onPlayVideo: (
    url: string,
    title?: string,
    queue?: { url: string; title?: string | null }[],
    queueIndex?: number,
  ) => void;
  onNavigateEntity: (type: string, data: Record<string, unknown>) => void;
}

function formatRunTimeResult(result?: string, time?: number | null): string {
  if (typeof time === "number" && Number.isFinite(time) && time > 0) {
    return time.toFixed(2);
  }
  const raw = String(result || "").trim();
  if (!raw || raw === "--" || raw === "-") return "—";
  const numeric = Number(raw.replace(/s$/i, ""));
  if (Number.isFinite(numeric) && numeric > 0) {
    return numeric.toFixed(2);
  }
  return raw;
}

function computeRunLq(item: RecentFeedItem): string | null {
  const runTime =
    typeof item.time === "number" && Number.isFinite(item.time) && item.time > 0
      ? item.time
      : (() => {
          const parsed = Number(
            String(item.result || "")
              .replace(/s$/i, "")
              .trim(),
          );
          return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
        })();
  if (!runTime || !item.course) return null;
  const isFemale = item.athlete?.gender === "F";
  const cr = isFemale
    ? item.course.allTimeFRecord || item.course.fRecord || null
    : item.course.allTimeMRecord || item.course.mRecord || null;
  if (!cr || cr <= 0) return null;
  const lq = Math.min(100, (cr / runTime) * 100);
  if (!Number.isFinite(lq) || lq <= 0) return null;
  return `${lq.toFixed(2)} LQ`;
}

function buildLocationLabel(
  city?: string,
  stateProv?: string,
  country?: string,
): string {
  return [city, stateProv, country]
    .filter((v): v is string => Boolean(v) && v.toUpperCase() !== "UNKNOWN")
    .join(", ");
}

export const RecentActivitySection = React.memo(
  ({
    isLoading,
    theme = "dark",
    recentSets,
    recentFeed,
    homeVisibleSets,
    homeVisibleRuns,
    onShowMoreSets,
    onShowMoreRuns,
    onPlayVideo,
    onNavigateEntity,
  }: RecentActivitySectionProps) => {
    const [activeTab, setActiveTab] = useState<"runs" | "sets">("runs");
    const [failedThumbs, setFailedThumbs] = useState<Record<string, boolean>>(
      {},
    );

    const isRunsTab = activeTab === "runs";
    const isEmpty = isRunsTab
      ? recentFeed.length === 0
      : recentSets.length === 0;
    const hasMore = isRunsTab
      ? recentFeed.length > homeVisibleRuns
      : recentSets.length > homeVisibleSets;

    const visibleRunsQueue = React.useMemo(() => {
      return recentFeed
        .slice(0, homeVisibleRuns)
        .filter((item) => Boolean(item.videoUrl))
        .map((item) => {
          const pName = String(item.name || "").trim();
          const cName = String(
            item.courseName || item.course?.name || "UNKNOWN COURSE",
          ).trim();
          const res = formatRunTimeResult(item.result, item.time);
          return {
            url: item.videoUrl!,
            title: `${pName} · ${cName} (${res})`,
          };
        });
    }, [recentFeed, homeVisibleRuns]);

    const visibleSetsQueue = React.useMemo(() => {
      return recentSets
        .slice(0, homeVisibleSets)
        .map((item) => {
          const url = item.rulesVideo || item.allTimeMVideo || item.allTimeFVideo;
          if (!url) return null;
          return {
            url,
            title: `${item.name} · Course Rules`,
          };
        })
        .filter((x): x is { url: string; title: string } => Boolean(x));
    }, [recentSets, homeVisibleSets]);

    return (
      <div className="w-full">
        <div className="flex flex-col bg-white dark:bg-zinc-950/70 border border-black/[0.08] dark:border-white/[0.08] rounded-2xl overflow-hidden">
          {/* Unified Header + Segmented Activity Tab Toggle */}
          <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-2.5 border-b border-black/[0.06] dark:border-white/[0.06] bg-zinc-50/60 dark:bg-white/[0.015]">
            <div className="flex items-center gap-2 min-w-0">
              <Activity
                className={cn(
                  "w-4 h-4 shrink-0",
                  isRunsTab ? "text-orange-500" : "text-emerald-500",
                )}
              />
              <span className="text-[11px] sm:text-xs font-display font-black uppercase tracking-widest text-zinc-900 dark:text-white truncate">
                Recent Activity
              </span>
            </div>

            <InspectorSegmentedControl<"runs" | "sets">
              ariaLabel="Recent activity feed"
              roleVariant="tablist"
              size="sm"
              theme={theme}
              className="shrink-0"
              value={activeTab}
              onChange={setActiveTab}
              options={[
                { value: "runs", label: "RUNS", ariaLabel: "Recent Runs" },
                { value: "sets", label: "SETS", ariaLabel: "Recent Sets" },
              ]}
            />
          </div>

          {/* Feed Body (Real Athlete Runs & Course Sets First) */}
          {!isLoading && isEmpty ? (
            <div className="p-6">
              <ASREmptyState
                theme={theme}
                title={isRunsTab ? "NO RECENT RUNS" : "NO RECENT SETS"}
                message={
                  isRunsTab
                    ? "Verified runs will appear here once synced."
                    : "Newly added courses will appear here once synced."
                }
              />
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-black/[0.06] dark:divide-white/[0.06]">
              {isLoading
                ? Array.from({ length: 4 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="flex items-center gap-3 px-4 sm:px-6 py-3.5 animate-pulse"
                    >
                      <div className="w-8 h-8 rounded-lg bg-black/[0.05] dark:bg-white/[0.06] shrink-0" />
                      <div className="flex-1 flex flex-col gap-1.5">
                        <div className="h-3.5 w-40 rounded bg-black/[0.06] dark:bg-white/[0.08]" />
                        <div className="h-2.5 w-28 rounded bg-black/[0.04] dark:bg-white/[0.05]" />
                      </div>
                      <div className="w-10 h-10 rounded-xl bg-black/[0.04] dark:bg-white/[0.05] shrink-0" />
                    </div>
                  ))
                : isRunsTab
                  ? (() => {
                      let currentMonth = "";
                      return recentFeed
                        .slice(0, homeVisibleRuns)
                        .map((item, idx) => {
                          const fires = item.fireCount || 0;
                          const rank = item.rank || 0;
                          const playerName = String(item.name || "").trim();
                          const courseName = String(
                            item.courseName ||
                              item.course?.name ||
                              "UNKNOWN COURSE",
                          ).trim();
                          const resultVal = formatRunTimeResult(
                            item.result,
                            item.time,
                          );
                          const lqVal = computeRunLq(item);

                          const athleteFlag = item.athlete
                            ? getCombinedFlags(item.athlete).trim()
                            : "";

                          const rankBadge =
                            item.isCR || rank === 1
                              ? {
                                  icon: "🥇",
                                  label: "",
                                  cls: "",
                                }
                              : rank === 2
                                ? {
                                    icon: "🥈",
                                    label: "",
                                    cls: "",
                                  }
                                : rank === 3
                                  ? {
                                      icon: "🥉",
                                      label: "",
                                      cls: "",
                                    }
                                  : rank > 3
                                    ? {
                                        icon: "",
                                        label: `#${rank}`,
                                        cls: "text-zinc-500 dark:text-zinc-400 font-bold",
                                      }
                                    : null;

                          const dateObj =
                            item.timeString && item.timeString !== "LATEST"
                              ? parseCalendarDate(item.timeString)
                              : null;
                          const dayStr =
                            dateObj && !isNaN(dateObj.getTime())
                              ? dateObj.getDate().toString()
                              : "";
                          const monthStr =
                            dateObj && !isNaN(dateObj.getTime())
                              ? `${dateObj.toLocaleString("default", {
                                  month: "short",
                                })} ${dateObj.getFullYear()}`
                              : "";

                          const isNewMonth =
                            Boolean(monthStr) && monthStr !== currentMonth;
                          if (isNewMonth) {
                            currentMonth = monthStr;
                          }

                          const videoLink = item.videoUrl;
                          const runPlayerKey = normalizeName(
                            item.athlete?.pKey ||
                              item.athlete?.name ||
                              item.name ||
                              "",
                          );
                          const runCourseName =
                            item.course?.name || item.courseName || "";
                          const courseCity = item.course?.city
                            ? `, ${item.course.city}`
                            : "";

                          return (
                            <React.Fragment key={`${item.id}-${idx}`}>
                              {isNewMonth && (
                                <div className="px-4 sm:px-6 py-1.5 bg-black/[0.02] dark:bg-white/[0.02]">
                                  <span className="text-[10px] font-black uppercase tracking-[0.18em] text-zinc-500">
                                    {monthStr}
                                  </span>
                                </div>
                              )}
                              <div
                                className="relative group/card flex items-center justify-between gap-3 px-4 sm:px-6 py-3 sm:py-3.5 hover:bg-black/[0.025] dark:hover:bg-white/[0.03] active:bg-black/[0.04] dark:active:bg-white/[0.05] transition-colors min-w-0 focus-within:ring-2 focus-within:ring-inset focus-within:ring-orange-500"
                                onMouseEnter={() => {
                                  if (runPlayerKey)
                                    prefetchPlayerDetail(runPlayerKey);
                                  if (runCourseName)
                                    prefetchCourseDetail(runCourseName);
                                }}
                                onMouseLeave={() => {
                                  if (runPlayerKey)
                                    cancelPrefetchPlayerDetail(runPlayerKey);
                                  if (runCourseName)
                                    cancelPrefetchCourseDetail(runCourseName);
                                }}
                              >
                                <button
                                  type="button"
                                  aria-label={`View player profile for ${playerName}`}
                                  onFocus={() => {
                                    if (runPlayerKey)
                                      prefetchPlayerDetail(runPlayerKey);
                                  }}
                                  onBlur={() => {
                                    if (runPlayerKey)
                                      cancelPrefetchPlayerDetail(runPlayerKey);
                                  }}
                                  onClick={() =>
                                    onNavigateEntity(
                                      "player",
                                      (item.athlete || {
                                        name: item.name,
                                      }) as unknown as Record<string, unknown>,
                                    )
                                  }
                                  className="absolute inset-0 z-10 cursor-pointer outline-none"
                                />

                                <div className="relative z-10 pointer-events-none flex items-center gap-3 sm:gap-3.5 min-w-0 flex-1">
                                  <div className="w-8 h-8 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-black/[0.08] dark:border-white/[0.08] flex items-center justify-center shrink-0 transition-colors group-hover/card:border-orange-500/40">
                                    {dayStr ? (
                                      <span className="text-xs font-mono font-black tabular-nums text-zinc-900 dark:text-white">
                                        {dayStr}
                                      </span>
                                    ) : (
                                      <Activity className="w-3.5 h-3.5 text-orange-500/70" />
                                    )}
                                  </div>

                                  <div className="flex flex-col items-start text-left gap-0.5 min-w-0 flex-1">
                                    <span className="text-sm sm:text-[15px] font-black text-zinc-900 dark:text-white uppercase transition-colors flex items-center gap-1.5 min-w-0 max-w-full group-hover/card:text-orange-500">
                                      {athleteFlag && (
                                        <span className="text-[12px] opacity-90 shrink-0">
                                          {athleteFlag}
                                        </span>
                                      )}
                                      <span className="truncate">
                                        {playerName}
                                      </span>
                                    </span>

                                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 max-w-full min-w-0">
                                      {runCourseName ? (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onNavigateEntity(
                                              "course",
                                              (item.course || {
                                                name: runCourseName,
                                              }) as unknown as Record<
                                                string,
                                                unknown
                                              >,
                                            )
                                          }
                                          aria-label={`Inspect course ${courseName}`}
                                          className="relative z-20 pointer-events-auto inline-flex items-center gap-1 truncate max-w-full hover:text-orange-600 dark:hover:text-orange-400 hover:underline underline-offset-2 transition-colors cursor-pointer rounded outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                                        >
                                          <MapPin className="w-3 h-3 shrink-0 opacity-75" />
                                          <span className="truncate">
                                            {courseName}
                                            {courseCity}
                                          </span>
                                        </button>
                                      ) : (
                                        <span className="inline-flex items-center gap-1 truncate max-w-full">
                                          <MapPin className="w-3 h-3 shrink-0 opacity-75" />
                                          <span className="truncate">
                                            {courseName}
                                            {courseCity}
                                          </span>
                                        </span>
                                      )}

                                      <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-zinc-700 dark:text-zinc-300 shrink-0">
                                        <Timer className="w-3 h-3 shrink-0 opacity-75" />
                                        <span>{resultVal}</span>
                                        {lqVal && (
                                          <span className="text-zinc-500 dark:text-zinc-400">
                                            · {lqVal}
                                          </span>
                                        )}
                                        {rankBadge && (
                                          <span className="inline-flex items-center gap-1">
                                            <span
                                              aria-hidden="true"
                                              className="text-zinc-400 dark:text-zinc-600"
                                            >
                                              ·
                                            </span>
                                            {rankBadge.label && (
                                              <span className={rankBadge.cls}>
                                                {rankBadge.label}
                                              </span>
                                            )}
                                            {rankBadge.icon && (
                                              <span className="text-[13px] leading-none">
                                                {rankBadge.icon}
                                              </span>
                                            )}
                                          </span>
                                        )}
                                        {fires > 0 && (
                                          <span className="text-[11px] leading-none tracking-[0.15em]">
                                            {"🔥".repeat(Math.min(3, fires))}
                                          </span>
                                        )}
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                {videoLink && (() => {
                                  const thumbUrl = resolveVideoThumbnailUrl(videoLink, "sm");
                                  const showThumb = Boolean(thumbUrl && !failedThumbs[thumbUrl]);
                                  return (
                                    <div className="relative z-20 flex items-center justify-center shrink-0">
                                      <button
                                        type="button"
                                        aria-label={`Watch run video by ${playerName} on ${courseName}`}
                                        className={cn(
                                          "group/vid relative w-16 sm:w-[72px] h-11 rounded-xl overflow-hidden border flex items-center justify-center transition-all active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                                          showThumb
                                            ? "border-black/15 dark:border-white/15 bg-zinc-950"
                                            : "border-orange-500/25 bg-orange-500/10 text-orange-500 hover:bg-orange-500/20",
                                        )}
                                        onClick={() => {
                                          const title = `${playerName} · ${courseName} (${resultVal})`;
                                          const qIdx = visibleRunsQueue.findIndex(
                                            (q) => q.url === videoLink,
                                          );
                                          onPlayVideo(
                                            videoLink,
                                            title,
                                            visibleRunsQueue,
                                            qIdx >= 0 ? qIdx : 0,
                                          );
                                        }}
                                      >
                                        {showThumb && thumbUrl ? (
                                          <>
                                            <img
                                              src={thumbUrl}
                                              alt={`${playerName} run preview`}
                                              loading="lazy"
                                              referrerPolicy="no-referrer"
                                              onError={() =>
                                                setFailedThumbs((prev) => ({
                                                  ...prev,
                                                  [thumbUrl]: true,
                                                }))
                                              }
                                              className="w-full h-full object-cover transition-transform duration-200 group-hover/vid:scale-105"
                                            />
                                            <span
                                              aria-hidden="true"
                                              className="absolute inset-0 bg-black/35 group-hover/vid:bg-black/20 transition-colors flex items-center justify-center"
                                            >
                                              <span className="w-6 h-6 rounded-full bg-black/75 text-white flex items-center justify-center">
                                                <Play className="w-3 h-3 fill-current ml-0.5" />
                                              </span>
                                            </span>
                                          </>
                                        ) : (
                                          <Play
                                            className="w-4 h-4 fill-current"
                                            strokeWidth={2.5}
                                          />
                                        )}
                                      </button>
                                    </div>
                                  );
                                })()}
                              </div>
                            </React.Fragment>
                          );
                        });
                    })()
                  : (() => {
                      let currentMonth = "";
                      return recentSets
                        .slice(0, homeVisibleSets)
                        .map((item, idx) => {
                          const dateObj = new Date(item.timestamp);
                          const dayStr = dateObj.getDate().toString();
                          const monthStr = `${dateObj.toLocaleString(
                            "default",
                            {
                              month: "short",
                            },
                          )} ${dateObj.getFullYear()}`;
                          const isNewMonth =
                            Boolean(monthStr) && monthStr !== currentMonth;
                          if (isNewMonth) {
                            currentMonth = monthStr;
                          }
                          const courseFlag = fixCountryEntity(
                            item.country || "",
                            item.flag || "",
                          ).flag;

                          const setterNames: string[] = (
                            Array.isArray(item.leadSetters)
                              ? item.leadSetters
                              : String(
                                  item.leadSetters ||
                                    item.setter ||
                                    "Local Community",
                                ).split(",")
                          )
                            .map((s) => s.trim())
                            .filter(Boolean);
                          const setterLabel = setterNames.join(", ");

                          const videoLink = item.videoUrl || item.demoVideo;
                          const locLabel = buildLocationLabel(
                            item.city,
                            item.stateProv,
                            item.country,
                          );

                          return (
                            <React.Fragment key={`set-${item.name}-${idx}`}>
                              {isNewMonth && (
                                <div className="px-4 sm:px-6 py-1.5 bg-black/[0.02] dark:bg-white/[0.02]">
                                  <span className="text-[10px] font-black uppercase tracking-[0.18em] text-zinc-500">
                                    {monthStr}
                                  </span>
                                </div>
                              )}
                              <div
                                className="relative group/card flex items-center justify-between gap-3 px-4 sm:px-6 py-3 sm:py-3.5 hover:bg-black/[0.025] dark:hover:bg-white/[0.03] active:bg-black/[0.04] dark:active:bg-white/[0.05] transition-colors min-w-0 focus-within:ring-2 focus-within:ring-inset focus-within:ring-emerald-500"
                                onMouseEnter={() => {
                                  if (item.name)
                                    prefetchCourseDetail(item.name);
                                }}
                                onMouseLeave={() => {
                                  if (item.name)
                                    cancelPrefetchCourseDetail(item.name);
                                }}
                              >
                                <button
                                  type="button"
                                  aria-label={`Inspect course ${item.name}`}
                                  onFocus={() => {
                                    if (item.name)
                                      prefetchCourseDetail(item.name);
                                  }}
                                  onBlur={() => {
                                    if (item.name)
                                      cancelPrefetchCourseDetail(item.name);
                                  }}
                                  onClick={() =>
                                    onNavigateEntity(
                                      "course",
                                      item as unknown as Record<
                                        string,
                                        unknown
                                      >,
                                    )
                                  }
                                  className="absolute inset-0 z-10 cursor-pointer outline-none"
                                />

                                <div className="relative z-10 pointer-events-none flex items-center gap-3 sm:gap-3.5 min-w-0 flex-1">
                                  <div className="w-8 h-8 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-black/[0.08] dark:border-white/[0.08] flex items-center justify-center shrink-0 transition-colors group-hover/card:border-emerald-500/40">
                                    <span className="text-xs font-mono font-black tabular-nums text-zinc-900 dark:text-white">
                                      {dayStr}
                                    </span>
                                  </div>

                                  <div className="flex flex-col items-start text-left gap-0.5 min-w-0 flex-1">
                                    <span className="text-sm sm:text-[15px] font-black text-zinc-900 dark:text-white uppercase transition-colors flex items-center gap-1.5 min-w-0 max-w-full group-hover/card:text-emerald-500">
                                      {courseFlag && (
                                        <span className="text-[12px] opacity-90 shrink-0">
                                          {courseFlag}
                                        </span>
                                      )}
                                      <span className="truncate">
                                        {item.name}
                                      </span>
                                    </span>

                                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 max-w-full min-w-0">
                                      {locLabel && (
                                        <span className="inline-flex items-center gap-1 truncate max-w-full">
                                          <MapPin className="w-3 h-3 shrink-0 opacity-75" />
                                          <span className="truncate">
                                            {locLabel}
                                          </span>
                                        </span>
                                      )}
                                      {setterLabel &&
                                        (setterNames.length > 0 &&
                                        setterLabel.toLowerCase() !==
                                          "local community" ? (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              onNavigateEntity("setter", {
                                                name: setterNames[0],
                                              })
                                            }
                                            aria-label={`View setter profile for ${setterNames[0]}`}
                                            className="relative z-20 pointer-events-auto inline-flex items-center gap-1 truncate max-w-full text-zinc-600 dark:text-zinc-300 hover:text-emerald-500 dark:hover:text-emerald-400 hover:underline underline-offset-2 transition-colors cursor-pointer rounded outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                                          >
                                            <Waypoints className="w-3 h-3 shrink-0 opacity-75" />
                                            <span className="truncate">
                                              {setterLabel}
                                            </span>
                                          </button>
                                        ) : (
                                          <span className="inline-flex items-center gap-1 truncate max-w-full text-zinc-600 dark:text-zinc-300">
                                            <Waypoints className="w-3 h-3 shrink-0 opacity-75" />
                                            <span className="truncate">
                                              {setterLabel}
                                            </span>
                                          </span>
                                        ))}
                                    </div>
                                  </div>
                                </div>

                                {videoLink && (() => {
                                  const thumbUrl = resolveVideoThumbnailUrl(videoLink, "sm");
                                  const showThumb = Boolean(thumbUrl && !failedThumbs[thumbUrl]);
                                  return (
                                    <div className="relative z-20 flex items-center justify-center shrink-0">
                                      <button
                                        type="button"
                                        aria-label={`Watch rules video for ${item.name}`}
                                        className={cn(
                                          "group/vid relative w-16 sm:w-[72px] h-11 rounded-xl overflow-hidden border flex items-center justify-center transition-all active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-emerald-500",
                                          showThumb
                                            ? "border-black/15 dark:border-white/15 bg-zinc-950"
                                            : "border-emerald-500/25 bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20",
                                        )}
                                        onClick={() => {
                                          const title = `${item.name} · Course Rules`;
                                          const qIdx = visibleSetsQueue.findIndex(
                                            (q) => q.url === videoLink,
                                          );
                                          onPlayVideo(
                                            videoLink,
                                            title,
                                            visibleSetsQueue,
                                            qIdx >= 0 ? qIdx : 0,
                                          );
                                        }}
                                      >
                                        {showThumb && thumbUrl ? (
                                          <>
                                            <img
                                              src={thumbUrl}
                                              alt={`${item.name} course video preview`}
                                              loading="lazy"
                                              referrerPolicy="no-referrer"
                                              onError={() =>
                                                setFailedThumbs((prev) => ({
                                                  ...prev,
                                                  [thumbUrl]: true,
                                                }))
                                              }
                                              className="w-full h-full object-cover transition-transform duration-200 group-hover/vid:scale-105"
                                            />
                                            <span
                                              aria-hidden="true"
                                              className="absolute inset-0 bg-black/35 group-hover/vid:bg-black/20 transition-colors flex items-center justify-center"
                                            >
                                              <span className="w-6 h-6 rounded-full bg-black/75 text-white flex items-center justify-center">
                                                <Play className="w-3 h-3 fill-current ml-0.5" />
                                              </span>
                                            </span>
                                          </>
                                        ) : (
                                          <Play
                                            className="w-4 h-4 fill-current"
                                            strokeWidth={2.5}
                                          />
                                        )}
                                      </button>
                                    </div>
                                  );
                                })()}
                              </div>
                            </React.Fragment>
                          );
                        });
                    })()}

              {!isLoading && hasMore && (
                <div className="p-2.5 sm:p-3 flex justify-center">
                  <button
                    type="button"
                    className={cn(
                      "group w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl hover:bg-black/[0.03] dark:hover:bg-white/[0.04] active:scale-[0.99] text-[11px] font-black tracking-[0.14em] uppercase text-zinc-600 dark:text-zinc-400 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                      isRunsTab
                        ? "hover:text-orange-500"
                        : "hover:text-emerald-500",
                    )}
                    onClick={isRunsTab ? onShowMoreRuns : onShowMoreSets}
                  >
                    <ChevronDown className="w-4 h-4 group-hover:translate-y-0.5 transition-transform" />
                    <span>Load More</span>
                  </button>
                </div>
              )}
            </div>
          )}

        </div>
      </div>
    );
  },
);
