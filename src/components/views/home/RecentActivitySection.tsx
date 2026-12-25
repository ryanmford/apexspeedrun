import React, { useState } from "react";
import {
  MapPin,
  ChevronDown,
  Activity,
  Timer,
  Waypoints,
} from "lucide-react";
import {
  cn,
  fixCountryEntity,
  getCombinedFlags,
  isSafeHttpUrl,
  normalizeName,
  parseCalendarDate,
  splitNameList,
} from "../../../lib/asr-utils";
import {
  prefetchPlayerDetail,
  cancelPrefetchPlayerDetail,
  prefetchCourseDetail,
  cancelPrefetchCourseDetail,
} from "../../../hooks/useASRData";
import { ASREmptyState } from "../../common/ASREmptyState";
import { InspectorSegmentedControl } from "../../common/ASRPrimitives";
import { ASRVideoThumb } from "../../common/ASRVideoThumb";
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

    const isRunsTab = activeTab === "runs";
    const isEmpty = isRunsTab
      ? recentFeed.length === 0
      : recentSets.length === 0;
    const hasMore = isRunsTab
      ? recentFeed.length > homeVisibleRuns
      : recentSets.length > homeVisibleSets;

    const visibleRunsQueue = React.useMemo(() => {
      const seen = new Set<string>();
      const queue: { url: string; title: string }[] = [];
      for (const item of recentFeed.slice(0, homeVisibleRuns)) {
        if (!isSafeHttpUrl(item.videoUrl)) continue;
        const url = item.videoUrl!.trim();
        if (!url || seen.has(url)) continue;
        seen.add(url);
        const pName = String(item.name || "").trim();
        const cName = String(
          item.courseName || item.course?.name || "UNKNOWN COURSE",
        ).trim();
        const res = formatRunTimeResult(item.result, item.time);
        queue.push({
          url,
          title: `${pName} · ${cName} (${res})`,
        });
      }
      return queue;
    }, [recentFeed, homeVisibleRuns]);

    const visibleSetsQueue = React.useMemo(() => {
      const seen = new Set<string>();
      const queue: { url: string; title: string }[] = [];
      for (const item of recentSets.slice(0, homeVisibleSets)) {
        const rawUrl = item.videoUrl || item.demoVideo;
        if (!isSafeHttpUrl(rawUrl)) continue;
        const url = rawUrl!.trim();
        if (!url || seen.has(url)) continue;
        seen.add(url);
        queue.push({
          url,
          title: `${item.name} · Course Rules`,
        });
      }
      return queue;
    }, [recentSets, homeVisibleSets]);

    return (
      <div className="w-full">
        <div className="flex flex-col bg-white dark:bg-[#0a0a0c] border border-black/[0.12] dark:border-white/[0.12] rounded-2xl overflow-hidden">
          {/* Unified Header + Segmented Activity Tab Toggle */}
          <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-2.5 border-b border-black/[0.09] dark:border-white/[0.09] bg-zinc-100/75 dark:bg-white/[0.035]">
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
            <div className="flex flex-col divide-y divide-black/[0.08] dark:divide-white/[0.08]">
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

                          const videoLink = isSafeHttpUrl(item.videoUrl)
                            ? item.videoUrl!.trim()
                            : "";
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
                                <div className="px-4 sm:px-6 py-1.5 bg-zinc-100/85 dark:bg-white/[0.045]">
                                  <span className="text-[10px] font-black uppercase tracking-[0.18em] text-zinc-600 dark:text-zinc-400">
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
                                  <div className="w-8 h-8 rounded-lg bg-zinc-100/80 dark:bg-zinc-900 border border-black/[0.10] dark:border-white/[0.10] flex items-center justify-center shrink-0 transition-colors group-hover/card:border-orange-500/40">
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
                                          className="relative z-20 pointer-events-auto inline-flex items-center gap-1 min-w-0 overflow-hidden max-w-full text-zinc-500 dark:text-zinc-400 hover:text-orange-600 dark:hover:text-orange-400 hover:underline underline-offset-2 transition-colors cursor-pointer rounded outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                                        >
                                          <MapPin className="w-3 h-3 shrink-0 opacity-75" />
                                          <span className="truncate">
                                            {courseName}
                                            {courseCity}
                                          </span>
                                        </button>
                                      ) : (
                                        <span className="inline-flex items-center gap-1 min-w-0 overflow-hidden max-w-full">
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

                                {videoLink && (
                                  <div className="relative z-20 flex items-center justify-center shrink-0">
                                    <ASRVideoThumb
                                      videoUrl={videoLink}
                                      size="md"
                                      accent="orange"
                                      ariaLabel={`Watch run video by ${playerName} on ${courseName}`}
                                      title={`${playerName} · ${courseName} (${resultVal})`}
                                      onPlay={() => {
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
                                    />
                                  </div>
                                )}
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

                          const setterNames: string[] = splitNameList(
                            item.leadSetters ||
                              item.setter ||
                              "Local Community",
                          );
                          const setterLabel = setterNames.join(", ");

                          const rawVideoLink = item.videoUrl || item.demoVideo;
                          const videoLink = isSafeHttpUrl(rawVideoLink)
                            ? rawVideoLink.trim()
                            : "";
                          const locLabel = buildLocationLabel(
                            item.city,
                            item.stateProv,
                            item.country,
                          );

                          return (
                            <React.Fragment key={`set-${item.name}-${idx}`}>
                              {isNewMonth && (
                                <div className="px-4 sm:px-6 py-1.5 bg-zinc-100/85 dark:bg-white/[0.045]">
                                  <span className="text-[10px] font-black uppercase tracking-[0.18em] text-zinc-600 dark:text-zinc-400">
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
                                  <div className="w-8 h-8 rounded-lg bg-zinc-100/80 dark:bg-zinc-900 border border-black/[0.10] dark:border-white/[0.10] flex items-center justify-center shrink-0 transition-colors group-hover/card:border-emerald-500/40">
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
                                        <span className="inline-flex items-center gap-1 min-w-0 overflow-hidden max-w-full">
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
                                          <span className="relative z-20 pointer-events-auto inline-flex flex-wrap items-center gap-x-1 gap-y-0.5 min-w-0 max-w-full text-zinc-600 dark:text-zinc-300">
                                            <Waypoints className="w-3 h-3 shrink-0 opacity-75" />
                                            {setterNames.map((sName, sIdx) => {
                                              const setterKey =
                                                normalizeName(sName);
                                              return (
                                                <React.Fragment
                                                  key={`${sName}-${sIdx}`}
                                                >
                                                  <button
                                                    type="button"
                                                    onMouseEnter={() => {
                                                      if (setterKey)
                                                        prefetchPlayerDetail(
                                                          setterKey,
                                                        );
                                                    }}
                                                    onMouseLeave={() => {
                                                      if (setterKey)
                                                        cancelPrefetchPlayerDetail(
                                                          setterKey,
                                                        );
                                                    }}
                                                    onFocus={() => {
                                                      if (setterKey)
                                                        prefetchPlayerDetail(
                                                          setterKey,
                                                        );
                                                    }}
                                                    onBlur={() => {
                                                      if (setterKey)
                                                        cancelPrefetchPlayerDetail(
                                                          setterKey,
                                                        );
                                                    }}
                                                    onClick={() =>
                                                      onNavigateEntity(
                                                        "setter",
                                                        {
                                                          name: sName,
                                                        },
                                                      )
                                                    }
                                                    aria-label={`View setter profile for ${sName}`}
                                                    className="inline-flex items-center min-w-0 max-w-full overflow-hidden text-zinc-600 dark:text-zinc-300 hover:text-emerald-600 dark:hover:text-emerald-400 hover:underline underline-offset-2 transition-colors cursor-pointer rounded outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                                                  >
                                                    <span className="truncate">
                                                      {sName}
                                                    </span>
                                                  </button>
                                                  {sIdx <
                                                    setterNames.length - 1 && (
                                                    <span aria-hidden="true">
                                                      ,
                                                    </span>
                                                  )}
                                                </React.Fragment>
                                              );
                                            })}
                                          </span>
                                        ) : (
                                          <span className="inline-flex items-center gap-1 min-w-0 overflow-hidden max-w-full text-zinc-600 dark:text-zinc-300">
                                            <Waypoints className="w-3 h-3 shrink-0 opacity-75" />
                                            <span className="truncate">
                                              {setterLabel}
                                            </span>
                                          </span>
                                        ))}
                                    </div>
                                  </div>
                                </div>

                                {videoLink && (
                                  <div className="relative z-20 flex items-center justify-center shrink-0">
                                    <ASRVideoThumb
                                      videoUrl={videoLink}
                                      size="md"
                                      accent="emerald"
                                      ariaLabel={`Watch rules video for ${item.name}`}
                                      title={`${item.name} · Course Rules`}
                                      onPlay={() => {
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
                                    />
                                  </div>
                                )}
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
