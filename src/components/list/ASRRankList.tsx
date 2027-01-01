import React, { useContext } from "react";
import { Calendar, ChevronDown, Timer } from "lucide-react";
import {
  cn,
  isPlaceholderPlayer,
  isSafeHttpUrl,
  cleanNumeric,
  getCombinedFlags,
  formatYYYYMMDD,
  normalizeName,
  parseCalendarDate,
} from "../../lib/asr-utils";
import {
  prefetchPlayerDetail,
  cancelPrefetchPlayerDetail,
  prefetchCourseDetail,
  cancelPrefetchCourseDetail,
} from "../../hooks/useASRData";
import { ThemeContext } from "../../theme-context";
import { ModalScrollContext } from "../common/ASRBaseModal";
import { ASRSectionHeading } from "../common/ASRSectionHeading";
import { ASREmptyState } from "../common/ASREmptyState";
import { ASRListItem } from "../ASRListItems";

import { ASRDataContext, CourseData, PlayerProfile } from "../../types";

type RankListTuple = [string, number | string, string?];

interface RankListItemObject {
  pKey?: string;
  label?: string;
  id?: string;
  name?: string;
  pts?: number;
  points?: number;
  time?: number | string;
  timeDisplay?: string;
  value?: number | string;
  num?: number | string;
  impact?: number;
  runs?: number;
  runCount?: number;
  rank?: number | string;
  currentRank?: number | string;
  videoUrl?: string;
  demoVideo?: string;
  mapUrl?: string;
  coordinates?: string;
  city?: string;
  location?: string;
  countryName?: string;
  flag?: string;
  region?: string;
  date?: string | number | Date;
  dateSet?: string | number | Date;
  isUnclaimed?: boolean;
  isInterim?: boolean;
  shouldFade?: boolean;
  isDivider?: boolean;
  dividerValue?: string;
  dividerMeta?: string;
  dividerAriaLabel?: string;
  accentRail?: boolean;
  accentRailTitle?: string;
  mutePrimaryStat?: boolean;
  sets?: number;
  leads?: number;
  rating?: number;
  crCount?: number;
  allTimeFireCount?: number;
  fireCount?: number;
  totalAllTimeRuns?: number;
  totalRuns?: number;
  rawCourse?: Partial<CourseData> & { mapUrl?: string };
  [key: string]: unknown;
}

type RankListEntry = RankListTuple | RankListItemObject;

const RANK_LIST_BATCH_SIZE = 36;

export function resolveRankListObjectMetric(
  item: RankListItemObject,
  valueLabel: string | undefined,
): number | string | undefined {
  const normalizedLabel = String(valueLabel || "")
    .trim()
    .toUpperCase();
  const points = item.pts ?? item.points;

  if (normalizedLabel === "RUNS") {
    return (
      item.value ??
      item.runs ??
      item.totalAllTimeRuns ??
      item.totalRuns ??
      item.runCount ??
      item.num
    );
  }
  if (normalizedLabel === "SETS") {
    return item.value ?? item.sets ?? item.num;
  }
  if (normalizedLabel === "LEADS") {
    return item.value ?? item.leads ?? item.num;
  }
  if (normalizedLabel === "IMPACT") {
    return item.value ?? item.impact ?? item.runs ?? item.num;
  }
  if (
    normalizedLabel === "CR" ||
    normalizedLabel === "CRS" ||
    normalizedLabel === "RECORDS" ||
    normalizedLabel === "WR"
  ) {
    return item.value ?? item.crCount ?? item.allTimeFireCount ?? item.num;
  }
  if (normalizedLabel === "🔥" || normalizedLabel === "FIRE") {
    return item.value ?? item.allTimeFireCount ?? item.fireCount ?? item.num;
  }
  if (normalizedLabel === "LQ") {
    const isRunPerformanceRow =
      points !== undefined &&
      item.rating === undefined &&
      (item.time !== undefined ||
        item.timeDisplay !== undefined ||
        (item.label !== undefined && item.num !== undefined));
    if (isRunPerformanceRow) {
      return points;
    }
    return item.rating ?? item.value ?? points ?? item.num;
  }
  if (normalizedLabel === "PTS" || normalizedLabel === "POINTS") {
    return item.value ?? points ?? item.impact ?? item.runs ?? item.num;
  }
  if (item.time !== undefined && points !== undefined) {
    return cleanNumeric(points) || 0;
  }
  return (
    item.value ??
    points ??
    item.rating ??
    item.impact ??
    item.runs ??
    item.sets ??
    item.leads ??
    item.num
  );
}

interface ASRRankListProps {
  title?: string;
  athletes: unknown[];
  valueLabel?: string;
  dataContext?: ASRDataContext;
  onPlayerClick?: (meta: Record<string, unknown>) => void;
  onEntityClick: (
    type: string,
    data: Record<string, unknown> | string | { name?: string; pKey?: string },
  ) => void;
  limit?: number | null;
  className?: string;
  hideSubtitle?: boolean;
  showDateSubtitle?: boolean;
  entityType?: "player" | "setter" | "course" | "team" | "region";
  isCompact?: boolean;
  scrollElementRef?: React.RefObject<HTMLElement | null>;
  rowVariant?: "hairline";
  hideMapPin?: boolean;
  showVideoIcon?: boolean;
  strictRunVideo?: boolean;
  hideRank?: boolean;
  videoThumbAccent?: "orange" | "emerald";
  videoQueueOverride?: { url: string; title?: string | null }[];
}

export const ASRRankList = ({
  title,
  athletes,
  valueLabel = "TIME",
  dataContext = {},
  onPlayerClick,
  onEntityClick,
  limit = 0,
  className,
  hideSubtitle,
  showDateSubtitle,
  entityType,
  isCompact = true,
  scrollElementRef,
  hideMapPin = false,
  showVideoIcon,
  strictRunVideo = false,
  hideRank = false,
  videoThumbAccent = "orange",
  videoQueueOverride,
}: ASRRankListProps) => {
  const theme = useContext(ThemeContext);
  const modalScrollRef = useContext(ModalScrollContext);
  const { atMet = {}, cMet = {} } = dataContext;

  const { finalAthletes, hasAnyVideo } = React.useMemo(() => {
    const displayAthletes = athletes;

    const _finalAthletes = limit
      ? displayAthletes.slice(0, limit)
      : displayAthletes;

    const _hasAnyVideo = _finalAthletes.some((entry) => {
      if (Array.isArray(entry)) return isSafeHttpUrl(entry[2]);
      if (entry && typeof entry === "object") {
        const obj = entry as RankListItemObject;
        if (obj.isDivider) return false;
        return isSafeHttpUrl(
          strictRunVideo ? obj.videoUrl : obj.videoUrl || obj.demoVideo,
        );
      }
      return false;
    });

    return {
      finalAthletes: _finalAthletes,
      hasAnyVideo: _hasAnyVideo,
    };
  }, [athletes, limit, strictRunVideo]);

  const listVideoQueue = React.useMemo(() => {
    if (!hasAnyVideo) return undefined;
    const seen = new Set<string>();
    const queue: { url: string; title?: string | null }[] = [];
    for (const entry of finalAthletes) {
      if (Array.isArray(entry)) {
        const rawUrl = typeof entry[2] === "string" ? entry[2].trim() : "";
        if (!isSafeHttpUrl(rawUrl) || seen.has(rawUrl)) continue;
        seen.add(rawUrl);
        const pKey = String(entry[0] ?? "");
        const meta = atMet[pKey];
        const name = String(meta?.name || pKey || "Run").trim();
        const t = Number(entry[1]);
        queue.push({
          url: rawUrl,
          title: Number.isFinite(t) && t > 0 ? `${name} / ${t.toFixed(2)}` : name,
        });
      } else if (entry && typeof entry === "object") {
        const obj = entry as RankListItemObject;
        if (obj.isDivider) continue;
        const rawUrl = strictRunVideo
          ? obj.videoUrl
          : obj.videoUrl || obj.demoVideo;
        const url = String(rawUrl || "").trim();
        if (!isSafeHttpUrl(url) || seen.has(url)) continue;
        seen.add(url);
        const label = String(obj.label || obj.name || obj.pKey || "Video").trim();
        const t = Number(
          obj.time ??
            ((obj.pts !== undefined || obj.points !== undefined) &&
            obj.rating === undefined
              ? obj.num
              : NaN),
        );
        queue.push({
          url,
          title: Number.isFinite(t) && t > 0 ? `${label} / ${t.toFixed(2)}` : label,
        });
      }
    }
    return queue.length > 1 ? queue : undefined;
  }, [finalAthletes, hasAnyVideo, atMet, strictRunVideo]);

  const resolvedShowVideoIcon =
    showVideoIcon !== undefined ? showVideoIcon : hasAnyVideo;

  const listResetKey = React.useMemo(() => {
    if (!finalAthletes || finalAthletes.length === 0) {
      return `${entityType || ""}|${valueLabel}|empty`;
    }
    const getEntryId = (entry: RankListEntry) =>
      Array.isArray(entry)
        ? String(entry[0] ?? "")
        : String(entry?.pKey || entry?.label || entry?.name || entry?.id || "");
    const first = getEntryId(finalAthletes[0] as RankListEntry);
    const last = getEntryId(
      finalAthletes[finalAthletes.length - 1] as RankListEntry,
    );
    return `${entityType || ""}|${valueLabel}|${first}|${last}`;
  }, [finalAthletes, entityType, valueLabel]);

  const [visibleCount, setVisibleCount] = React.useState(RANK_LIST_BATCH_SIZE);
  const loaderRef = React.useRef<HTMLDivElement>(null);
  const isBusyRef = React.useRef(false);

  React.useEffect(() => {
    setVisibleCount(RANK_LIST_BATCH_SIZE);
    isBusyRef.current = false;
  }, [listResetKey]);

  const loadMore = React.useCallback(() => {
    if (isBusyRef.current) return;
    setVisibleCount((prev) => {
      if (prev >= finalAthletes.length) return prev;
      isBusyRef.current = true;
      requestAnimationFrame(() => {
        isBusyRef.current = false;
      });
      return Math.min(prev + RANK_LIST_BATCH_SIZE, finalAthletes.length);
    });
  }, [finalAthletes.length]);

  React.useEffect(() => {
    if (visibleCount >= finalAthletes.length) return;

    // Dynamically resolve the scroll container from refs or DOM hierarchy
    const getScrollContainer = (): HTMLElement | Window => {
      if (scrollElementRef?.current) return scrollElementRef.current;
      if (modalScrollRef?.current) return modalScrollRef.current;
      let el: HTMLElement | null = loaderRef.current;
      while (
        el &&
        el.parentElement &&
        el !== document.body &&
        el !== document.documentElement
      ) {
        el = el.parentElement;
        const style = window.getComputedStyle(el);
        const overflowY = style.overflowY;
        if (
          overflowY === "auto" ||
          overflowY === "scroll" ||
          overflowY === "overlay"
        ) {
          return el;
        }
      }
      return window;
    };

    const container = getScrollContainer();
    const isElement = container instanceof HTMLElement;

    const checkVisibility = () => {
      if (!loaderRef.current || isBusyRef.current) return;
      const loaderRect = loaderRef.current.getBoundingClientRect();

      const isNear = isElement
        ? (() => {
            const containerRect = (container as HTMLElement).getBoundingClientRect();
            return (
              loaderRect.top <= containerRect.bottom + 600 &&
              loaderRect.bottom >= containerRect.top - 100
            );
          })()
        : loaderRect.top <= window.innerHeight + 600 &&
          loaderRect.bottom >= -100;

      if (isNear) {
        loadMore();
      }
    };

    // 1. Setup IntersectionObserver
    let observer: IntersectionObserver | null = null;
    try {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries[0]?.isIntersecting) {
            loadMore();
          }
        },
        {
          root: isElement ? (container as HTMLElement) : null,
          rootMargin: "640px 0px 640px 0px",
          threshold: 0,
        },
      );
      if (loaderRef.current) {
        observer.observe(loaderRef.current);
      }
    } catch {
      // Fallback to scroll/timer if IntersectionObserver fails
    }

    // 2. Setup scroll & touch event listeners with a single trailing post-scroll check
    let rafId: number | null = null;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    const onScrollOrTouch = () => {
      if (settleTimer !== null) clearTimeout(settleTimer);
      settleTimer = setTimeout(() => {
        settleTimer = null;
        checkVisibility();
      }, 300);

      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        checkVisibility();
      });
    };

    container.addEventListener("scroll", onScrollOrTouch, { passive: true });
    if (isElement) {
      window.addEventListener("scroll", onScrollOrTouch, { passive: true });
    }
    window.addEventListener("resize", onScrollOrTouch, { passive: true });
    container.addEventListener("touchmove", onScrollOrTouch, { passive: true });
    container.addEventListener("touchend", onScrollOrTouch, { passive: true });

    // 3. Initial check right after mount / visibleCount increment
    checkVisibility();

    return () => {
      if (observer) observer.disconnect();
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (settleTimer !== null) clearTimeout(settleTimer);
      container.removeEventListener("scroll", onScrollOrTouch);
      if (isElement) {
        window.removeEventListener("scroll", onScrollOrTouch);
      }
      window.removeEventListener("resize", onScrollOrTouch);
      container.removeEventListener("touchmove", onScrollOrTouch);
      container.removeEventListener("touchend", onScrollOrTouch);
    };
  }, [
    finalAthletes.length,
    visibleCount,
    loadMore,
    modalScrollRef,
    scrollElementRef,
  ]);

  return (
    <div className={cn("space-y-6 text-left overflow-visible", className)}>
      {title && (
        <ASRSectionHeading title={title} theme={theme as "dark" | "light"} />
      )}
      <div className="flex flex-col gap-3 overflow-visible">
        {finalAthletes && finalAthletes.length > 0 ? (
          <div
            className={cn(
              "flex flex-col rounded-2xl border overflow-hidden divide-y",
              theme === "dark"
                ? "bg-zinc-950/70 border-white/[0.08] divide-white/[0.06]"
                : "bg-zinc-50/80 border-black/[0.08] divide-black/[0.06]",
            )}
          >
            {finalAthletes.slice(0, visibleCount).map((rawEntry, i) => {
              const entry = rawEntry as RankListEntry;
              const isArray = Array.isArray(entry);
              const item: RankListItemObject = isArray ? {} : entry;

              if (!isArray && item.isDivider) {
                const isDarkTheme = theme === "dark";
                return (
                  <div
                    key={`divider-${item.id || i}`}
                    data-index={i}
                    role="separator"
                    aria-label={String(
                      item.dividerAriaLabel || item.label || "Section divider",
                    )}
                    className={cn(
                      "flex items-center gap-3 px-4 py-2 select-none",
                      isDarkTheme ? "bg-white/[0.02]" : "bg-black/[0.02]",
                    )}
                  >
                    <div
                      className={cn(
                        "h-[1px] flex-1 min-w-[16px]",
                        isDarkTheme ? "bg-orange-500/25" : "bg-orange-600/20",
                      )}
                    />
                    <div className="flex flex-col sm:flex-row items-center justify-center gap-y-0.5 sm:gap-x-2 text-[10px] font-mono font-black uppercase tracking-[0.13em] text-center">
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                        <span
                          className={cn(
                            isDarkTheme
                              ? "text-orange-400/90"
                              : "text-orange-700/90",
                          )}
                        >
                          {String(item.label || "")}
                        </span>
                        {item.dividerValue && (
                          <span
                            className={cn(
                              "tabular-nums",
                              isDarkTheme ? "text-zinc-100" : "text-zinc-900",
                            )}
                          >
                            {String(item.dividerValue)}
                          </span>
                        )}
                      </span>
                      {item.dividerMeta && (
                        <>
                          <span
                            aria-hidden="true"
                            className={cn(
                              "hidden sm:inline",
                              isDarkTheme ? "text-zinc-600" : "text-zinc-400",
                            )}
                          >
                            /
                          </span>
                          <span
                            className={cn(
                              "tabular-nums whitespace-nowrap",
                              isDarkTheme ? "text-zinc-400" : "text-zinc-500",
                            )}
                          >
                            {String(item.dividerMeta)}
                          </span>
                        </>
                      )}
                    </div>
                    <div
                      className={cn(
                        "h-[1px] flex-1 min-w-[16px]",
                        isDarkTheme ? "bg-orange-500/25" : "bg-orange-600/20",
                      )}
                    />
                  </div>
                );
              }

              const pKey = isArray
                ? String(entry[0] ?? "")
                : item.pKey || item.label || item.id || "";
              const points = isArray ? undefined : (item.pts ?? item.points);
              const inferredRunTime =
                !isArray &&
                item.time === undefined &&
                points !== undefined &&
                item.rating === undefined &&
                item.label !== undefined &&
                typeof item.num === "number" &&
                Number.isFinite(item.num) &&
                item.num > 0
                  ? item.num
                  : undefined;
              const resolvedItemTime = !isArray
                ? (item.time ?? inferredRunTime)
                : undefined;
              const hasExplicitRunTime =
                !isArray &&
                (resolvedItemTime !== undefined ||
                  (item.timeDisplay !== undefined &&
                    item.timeDisplay !== null &&
                    item.timeDisplay !== ""));
              const time = isArray ? entry[1] : resolvedItemTime;
              const explicitVideoUrl = isArray ? entry[2] : item.videoUrl;

              const meta: Partial<Omit<PlayerProfile, "currentRank">> &
                Partial<Omit<CourseData, "currentRank">> &
                RankListItemObject =
                atMet[pKey] ||
                cMet[String(pKey).toUpperCase()] ||
                (isArray ? { name: pKey } : item);
              if (
                isPlaceholderPlayer(meta.name) &&
                pKey !== "UNCLAIMED RANK" &&
                !item.isInterim
              )
                return null;

              const stats = [];
              const isUnclaimedItem = Boolean(item.isUnclaimed);

              const formattedTimeStr =
                item.timeDisplay !== undefined &&
                item.timeDisplay !== null &&
                item.timeDisplay !== ""
                  ? Number.isFinite(Number(item.timeDisplay))
                    ? Number(item.timeDisplay).toFixed(2)
                    : String(item.timeDisplay)
                  : typeof time === "number"
                    ? time.toFixed(2)
                    : typeof time === "string" &&
                        time.trim() !== "" &&
                        Number.isFinite(Number(time))
                      ? Number(time).toFixed(2)
                      : time
                        ? String(time)
                        : "--:--";

              if (isUnclaimedItem) {
                stats.push({ value: "---", label: "LQ" });
                stats.push({
                  value: (
                    <span className="inline-flex items-center justify-end gap-[0.2em] baseline-normal">
                      <Timer
                        className="w-[0.9em] h-[0.9em] opacity-70"
                        strokeWidth={2.5}
                      />
                      ---
                    </span>
                  ),
                  label: "TIME",
                });
              } else if (
                !isArray &&
                points !== undefined &&
                hasExplicitRunTime
              ) {
                stats.push({
                  value: (cleanNumeric(points) || 0).toFixed(2),
                  label: "LQ",
                });
                stats.push({
                  value: (
                    <span className="inline-flex items-center justify-end gap-[0.2em] baseline-normal">
                      <Timer
                        className="w-[0.9em] h-[0.9em] opacity-70"
                        strokeWidth={2.5}
                      />
                      {formattedTimeStr}
                    </span>
                  ),
                  label: "TIME",
                });
              } else {
                const normalizedValueLabel = String(valueLabel || "")
                  .trim()
                  .toUpperCase();
                const isTimeMetric =
                  normalizedValueLabel === "TIME" ||
                  (isArray && !valueLabel);
                const rawValue = isArray
                  ? entry[1]
                  : resolveRankListObjectMetric(item, normalizedValueLabel);
                const numericVal =
                  typeof rawValue === "number"
                    ? rawValue
                    : typeof rawValue === "string" &&
                        rawValue.trim() !== "" &&
                        Number.isFinite(Number(rawValue))
                      ? Number(rawValue)
                      : null;
                const isWholeNumber = [
                  "IMPACT",
                  "🔥",
                  "FIRE",
                  "WR",
                  "CR",
                  "CRS",
                  "RECORDS",
                  "SETS",
                  "LEADS",
                  "RANK",
                  "RUNS",
                ].includes(normalizedValueLabel);
                stats.push({
                  value: isTimeMetric ? (
                    <span className="inline-flex items-center justify-end gap-[0.2em] baseline-normal">
                      <Timer
                        className="w-[0.9em] h-[0.9em] opacity-70"
                        strokeWidth={2.5}
                      />
                      {formattedTimeStr}
                    </span>
                  ) : numericVal !== null ? (
                    isWholeNumber
                      ? Math.round(numericVal).toLocaleString()
                      : numericVal.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })
                  ) : rawValue !== undefined &&
                    rawValue !== null &&
                    rawValue !== "" ? (
                    String(rawValue)
                  ) : (
                    "--"
                  ),
                  label: valueLabel,
                });
              }

              const courseMeta: Partial<CourseData> & { mapUrl?: string } =
                cMet[String(pKey).toUpperCase()] || item.rawCourse || {};

              const titleStr = isUnclaimedItem
                ? "--"
                : item.isInterim
                  ? "INTERIM TOP TIME"
                  : String(
                      isArray
                        ? meta.name || pKey
                        : item.label ||
                            item.name ||
                            meta.name ||
                            pKey ||
                            "UNKNOWN",
                    ).toUpperCase();
              const repeatRunCount =
                !isArray && typeof item.runCount === "number" && item.runCount > 1
                  ? Math.round(item.runCount)
                  : 0;
              const repeatRunBadge =
                repeatRunCount > 1 ? (
                  <span
                    title={`${repeatRunCount} verified runs on this course`}
                    className={cn(
                      "shrink-0 px-1.5 py-0.5 rounded font-mono text-[9px] font-black tabular-nums leading-none border",
                      theme === "dark"
                        ? "bg-white/[0.06] border-white/[0.12] text-zinc-300"
                        : "bg-black/[0.04] border-black/[0.1] text-zinc-600",
                    )}
                  >
                    ×{repeatRunCount}
                  </span>
                ) : undefined;

              const resolvedKind =
                entityType ||
                (!isArray && item.label
                  ? "course"
                  : !isArray && item.name && valueLabel === "IMPACT"
                    ? "course"
                    : "player");
              const prefetchKey =
                resolvedKind === "course"
                  ? String(
                      (!isArray && (item.label || item.name)) ||
                        meta.name ||
                        pKey ||
                        "",
                    ).trim()
                  : resolvedKind === "player" || resolvedKind === "setter"
                    ? normalizeName(String(meta.pKey || meta.name || pKey || ""))
                    : "";

              const handlePrefetchRow = () => {
                if (!prefetchKey || isUnclaimedItem || item.isInterim) return;
                if (resolvedKind === "course") {
                  prefetchCourseDetail(prefetchKey);
                } else if (
                  resolvedKind === "player" ||
                  resolvedKind === "setter"
                ) {
                  prefetchPlayerDetail(prefetchKey);
                }
              };
              const handleCancelPrefetchRow = () => {
                if (!prefetchKey || isUnclaimedItem || item.isInterim) return;
                if (resolvedKind === "course") {
                  cancelPrefetchCourseDetail(prefetchKey);
                } else if (
                  resolvedKind === "player" ||
                  resolvedKind === "setter"
                ) {
                  cancelPrefetchPlayerDetail(prefetchKey);
                }
              };

              return (
                <div
                  key={`${pKey}-${i}`}
                  data-index={i}
                  onMouseEnter={handlePrefetchRow}
                  onMouseLeave={handleCancelPrefetchRow}
                  onFocus={handlePrefetchRow}
                  onBlur={handleCancelPrefetchRow}
                  className={
                    item.isInterim
                      ? "opacity-60 grayscale pointer-events-none"
                      : ""
                  }
                >
                  <ASRListItem
                    variant="hairline"
                    isCompact={isCompact}
                    hideRank={hideRank}
                    rank={
                      isArray
                        ? i + 1
                        : item.rank ||
                          item.currentRank ||
                          (isUnclaimedItem ? i + 1 : "UR")
                    }
                    title={titleStr}
                    titleBadge={repeatRunBadge}
                    isUnclaimed={isUnclaimedItem || Boolean(item.isInterim)}
                    shouldFade={isUnclaimedItem || Boolean(item.shouldFade)}
                    accentRail={!isArray && Boolean(item.accentRail)}
                    accentRailTitle={!isArray ? item.accentRailTitle : undefined}
                    mutePrimaryStat={!isArray && Boolean(item.mutePrimaryStat)}
                    subtitle={
                      isUnclaimedItem ? (
                        "--"
                      ) : !isArray &&
                        typeof item.customSubtitle === "string" &&
                        item.customSubtitle ? (
                        <span>{item.customSubtitle}</span>
                      ) : hideSubtitle ? null : showDateSubtitle ? (
                        (() => {
                          const parsedDate = parseCalendarDate(
                            item.date ??
                              item.dateSet ??
                              courseMeta.dateSet ??
                              meta.dateSet,
                          );
                          return parsedDate ? (
                            <span className="flex items-center gap-1">
                              <Calendar size={10} className="opacity-70" />{" "}
                              {formatYYYYMMDD(parsedDate)}
                            </span>
                          ) : null;
                        })()
                      ) : (
                          (() => {
                            const resolvedCity = !isArray
                              ? (item.city || meta.city || courseMeta.city)
                              : meta.city;
                            const resolvedState =
                              meta.stateProv || courseMeta.stateProv;
                            const resolvedCountry =
                              meta.country ||
                              meta.countryName ||
                              courseMeta.country;
                            const locText = isArray
                              ? meta.location || meta.countryName || null
                              : item.city ||
                                item.location ||
                                meta.location ||
                                meta.city;
                            if (!locText || locText === "UNKNOWN") return null;
                            const fullRegionName = [
                              resolvedCity,
                              resolvedState,
                              resolvedCountry,
                            ]
                              .filter(
                                (v): v is string =>
                                  typeof v === "string" &&
                                  v.trim().length > 0 &&
                                  v.toUpperCase() !== "UNKNOWN",
                              )
                              .join(", ");
                            return (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onEntityClick("region", {
                                    name: fullRegionName || String(locText),
                                    city: resolvedCity,
                                    stateProv: resolvedState,
                                    country: resolvedCountry,
                                    flag: getCombinedFlags(item, meta),
                                  });
                                }}
                                className="relative pointer-events-auto inline-block max-w-full truncate hover:underline active:opacity-50 transition-opacity duration-150 text-left cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded after:content-[''] after:absolute after:-inset-y-2 after:-inset-x-1.5"
                              >
                                {locText}
                              </button>
                            );
                          })()
                        )
                      }
                      flag={getCombinedFlags(item, meta)}
                      stats={stats}
                      videoUrl={(() => {
                        const rawRowVideo = strictRunVideo
                          ? explicitVideoUrl || item.videoUrl
                          : explicitVideoUrl || item.videoUrl || item.demoVideo;
                        return isSafeHttpUrl(rawRowVideo)
                          ? String(rawRowVideo).trim()
                          : undefined;
                      })()}
                      videoTitle={
                        (isArray || hasExplicitRunTime) &&
                        formattedTimeStr !== "--:--"
                          ? `${titleStr} · ${formattedTimeStr}`
                          : titleStr
                      }
                      videoQueue={
                        videoQueueOverride && videoQueueOverride.length > 1
                          ? videoQueueOverride
                          : listVideoQueue
                      }
                      videoThumbAccent={videoThumbAccent}
                      mapUrl={
                        hideMapPin
                          ? undefined
                          : item.mapUrl ||
                            item.coordinates ||
                            meta.coordinates ||
                            meta.mapUrl ||
                            courseMeta.coordinates ||
                            courseMeta.mapUrl
                      }
                      onClick={() => {
                        const entityPayload = meta as Record<string, unknown>;
                        if (entityType) onEntityClick(entityType, entityPayload);
                        else if (!isArray && item.label)
                          onEntityClick("course", { name: item.label });
                        else if (
                          !isArray &&
                          item.name &&
                          valueLabel === "IMPACT"
                        )
                          onEntityClick("course", { name: item.name });
                        else if (onPlayerClick) onPlayerClick(entityPayload);
                        else onEntityClick("player", entityPayload);
                      }}
                    showVideoIcon={resolvedShowVideoIcon}
                  />
                </div>
              );
            })}
            {visibleCount < finalAthletes.length && (
              <div ref={loaderRef} className="p-2 flex justify-center">
                <button
                  type="button"
                  onClick={loadMore}
                  className={cn(
                    "w-full min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl text-[10px] font-black tracking-[0.14em] uppercase transition-colors cursor-pointer select-none outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                    theme === "dark"
                      ? "text-zinc-400 hover:text-white hover:bg-white/[0.04]"
                      : "text-zinc-500 hover:text-zinc-950 hover:bg-black/[0.04]",
                  )}
                  aria-label="Load more records"
                >
                  <ChevronDown className="w-4 h-4" />
                  <span>Load More</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="py-4 px-2 flex justify-center">
            <ASREmptyState
              theme={(theme || "dark") as "light" | "dark"}
              title="NO ENTRIES FOUND"
              message="NO VERIFIED RECORDS MATCH THIS VIEW."
            />
          </div>
        )}
      </div>
    </div>
  );
};
