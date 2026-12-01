import React, { useContext } from "react";
import { Activity, Calendar, Timer } from "lucide-react";
import {
  cn,
  isPlaceholderPlayer,
  cleanNumeric,
  getCombinedFlags,
  formatYYYYMMDD,
  normalizeName,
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
  isUnclaimed?: boolean;
  isInterim?: boolean;
  shouldFade?: boolean;
  rawCourse?: Partial<CourseData> & { mapUrl?: string };
}

type RankListEntry = RankListTuple | RankListItemObject;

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
  padTo?: number;
  isCompact?: boolean;
  scrollElementRef?: React.RefObject<HTMLElement | null>;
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
  padTo = 0,
  isCompact = true,
  scrollElementRef,
}: ASRRankListProps) => {
  const theme = useContext(ThemeContext);
  const modalScrollRef = useContext(ModalScrollContext);
  const { atMet = {}, cMet = {} } = dataContext;

  const { finalAthletes, listRenderKey } = React.useMemo(() => {
    const displayAthletes = [...athletes];
    if (padTo > 0 && displayAthletes.length < padTo) {
      const padCount = padTo - displayAthletes.length;
      for (let i = 0; i < padCount; i++) {
        displayAthletes.push({
          pKey: "UNCLAIMED RANK",
          isUnclaimed: true,
        } as unknown);
      }
    }

    const _finalAthletes = limit
      ? displayAthletes.slice(0, limit)
      : displayAthletes;

    let _listRenderKey = "empty";
    if (displayAthletes && displayAthletes.length > 0) {
      const firstItem = displayAthletes[0] as
        Record<string, unknown> | unknown[];
      const topKey = Array.isArray(firstItem)
        ? firstItem[0]
        : (firstItem as Record<string, unknown>).pKey ||
          (firstItem as Record<string, unknown>).label ||
          "unknown";
      _listRenderKey = `${topKey}`;
    }

    return { finalAthletes: _finalAthletes, listRenderKey: _listRenderKey };
  }, [athletes, limit, padTo]);

  const [visibleCount, setVisibleCount] = React.useState(20);
  const loaderRef = React.useRef<HTMLDivElement>(null);
  const isBusyRef = React.useRef(false);

  React.useEffect(() => {
    setVisibleCount(20);
    isBusyRef.current = false;
  }, [finalAthletes]);

  const loadMore = React.useCallback(() => {
    if (isBusyRef.current) return;
    setVisibleCount((prev) => {
      if (prev >= finalAthletes.length) return prev;
      isBusyRef.current = true;
      requestAnimationFrame(() => {
        setTimeout(() => {
          isBusyRef.current = false;
        }, 50);
      });
      return Math.min(prev + 20, finalAthletes.length);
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
              loaderRect.top <= containerRect.bottom + 350 &&
              loaderRect.bottom >= containerRect.top - 100
            );
          })()
        : loaderRect.top <= window.innerHeight + 350 &&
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
          rootMargin: "350px 0px 350px 0px",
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
      <div
        key={listRenderKey}
        className="flex flex-col gap-3 overflow-visible"
      >
        {finalAthletes && finalAthletes.length > 0 ? (
          <div className="flex flex-col">
            {finalAthletes.slice(0, visibleCount).map((rawEntry, i) => {
              const entry = rawEntry as RankListEntry;
              const isArray = Array.isArray(entry);
              const item: RankListItemObject = isArray ? {} : entry;
              const pKey = isArray
                ? String(entry[0] ?? "")
                : item.pKey || item.label || item.id || "";
              const points = isArray ? undefined : (item.pts ?? item.points);
              const time = isArray
                ? entry[1]
                : (item.time ?? item.value ?? item.num);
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

              if (isUnclaimedItem) {
                stats.push({ value: "---", label: "PTS" });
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
                time !== undefined
              ) {
                stats.push({
                  value: (cleanNumeric(points) || 0).toFixed(2),
                  label: "PTS",
                });
                stats.push({
                  value: (
                    <span className="inline-flex items-center justify-end gap-[0.2em] baseline-normal">
                      <Timer
                        className="w-[0.9em] h-[0.9em] opacity-70"
                        strokeWidth={2.5}
                      />
                      {item.timeDisplay ||
                        (typeof time === "number" ? time.toFixed(2) : time) ||
                        "--:--"}
                    </span>
                  ),
                  label: "TIME",
                });
              } else {
                const value = isArray
                  ? entry[1]
                  : (item.pts ??
                    item.points ??
                    item.value ??
                    item.impact ??
                    item.runs ??
                    item.num);
                const isWholeNumber = [
                  "IMPACT",
                  "🔥",
                  "FIRE",
                  "WR",
                  "RECORDS",
                  "SETS",
                  "RANK",
                  "RUNS",
                ].includes(String(valueLabel || "").toUpperCase());
                stats.push({
                  value:
                    typeof value === "number"
                      ? isWholeNumber
                        ? Math.round(value).toLocaleString()
                        : value.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })
                      : value || "--",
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
                  <div className="pb-3">
                    <ASRListItem
                      variant="card"
                      isCompact={isCompact}
                      rank={
                        isArray
                          ? i + 1
                          : item.rank ||
                            item.currentRank ||
                            (isUnclaimedItem ? i + 1 : "UR")
                      }
                      title={titleStr}
                      isUnclaimed={isUnclaimedItem || Boolean(item.isInterim)}
                      shouldFade={isUnclaimedItem || Boolean(item.shouldFade)}
                      subtitle={
                        isUnclaimedItem ? (
                          "--"
                        ) : hideSubtitle ? null : showDateSubtitle ? (
                          item.date ? (
                            <span className="flex items-center gap-1">
                              <Calendar size={10} className="opacity-70" />{" "}
                              {formatYYYYMMDD(new Date(item.date))}
                            </span>
                          ) : null
                        ) : (
                          (() => {
                            const locText = isArray
                              ? meta.location || meta.countryName || null
                              : item.city ||
                                item.location ||
                                meta.location ||
                                meta.city;
                            if (!locText || locText === "UNKNOWN") return null;
                            return (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onEntityClick("region", {
                                    name: String(locText),
                                  });
                                }}
                                className="hover:underline active:opacity-50 transition-all text-left truncate"
                              >
                                {locText}
                              </button>
                            );
                          })()
                        )
                      }
                      flag={getCombinedFlags(item, meta)}
                      stats={stats}
                      videoUrl={
                        explicitVideoUrl || item.videoUrl || item.demoVideo
                      }
                      mapUrl={
                        item.mapUrl ||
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
                      showVideoIcon={true}
                    />
                  </div>
                </div>
              );
            })}
            {visibleCount < finalAthletes.length && (
              <div ref={loaderRef} className="w-full py-2">
                <button
                  type="button"
                  onClick={loadMore}
                  className="h-16 min-h-[44px] w-full flex flex-col items-center justify-center cursor-pointer select-none py-2 group active:scale-95 transition-transform rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  aria-label="Load more records"
                  title="Tap to load more records"
                >
                  <div className="w-8 h-8 rounded-full border-2 border-zinc-600/30 border-t-zinc-400 dark:border-zinc-700/40 dark:border-t-zinc-200 animate-spin" />
                </button>
              </div>
            )}
          </div>
        ) : (
          <div
            className={cn(
              "p-8 sm:p-12 w-full max-w-sm mx-auto mt-4 rounded-[2rem] border border-dashed flex flex-col items-center justify-center text-center gap-4 transition-colors",
              "theme-panel",
            )}
          >
            <div
              className={cn(
                "w-14 h-14 rounded-full flex items-center justify-center mb-1",
                "bg-black/5 dark:bg-white/5",
              )}
            >
              <Activity size={24} className={"theme-text-faint"} />
            </div>
            <h2
              className={cn(
                "text-sm sm:text-base font-black uppercase tracking-widest",
                "theme-text-base",
              )}
            >
              NO ENTRIES FOUND
            </h2>
          </div>
        )}
      </div>
    </div>
  );
};
