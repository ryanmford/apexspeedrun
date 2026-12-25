import React, { useContext } from "react";
import { cn, isSafeHttpUrl } from "../../lib/asr-utils";
import { ThemeContext } from "../../theme-context";
import { ASRListItem } from "../ASRListItems";
import { ASREmptyState } from "../common/ASREmptyState";
import { useVirtualizer, useWindowVirtualizer } from "@tanstack/react-virtual";
import { useDataStore } from "../../store/useDataStore";
import { useAppStore } from "../../store/useAppStore";
import { useAppNavigation } from "../../hooks/useDerivedData";
import {
  ASRListDividerRow,
  LIST_VIDEO_THUMB_GUTTER_CLS,
  LIST_VIDEO_ICON_GUTTER_CLS,
  getListFrameClass,
  getListStatColumnWidthClass,
  triggerEntityRowPrefetch,
} from "./list-shared";

interface ColumnDef<T> {
  key: keyof T | string;
  label: React.ReactNode;
  type?: string;
  isRank?: boolean;
  color?: string;
  width?: string;
  getValue?: (item: T) => React.ReactNode;
  getValueClassName?: (item: T) => string | undefined;
  onHeaderClick?: () => void;
  isActiveSort?: boolean;
  headerTitle?: string;
  headerControl?: React.ReactNode;
}

interface ASRDataTableProps<T = Record<string, unknown>> {
  data: T[];
  columns: ColumnDef<T>[];
  viewType?: "hairline" | "card" | "table";
  isCompact?: boolean;
  onItemClick?: (item: T) => void;
  isLoading?: boolean;
  scrollElementRef?: React.RefObject<HTMLElement | null>;
  showRankings?: boolean;
  hideRankColumn?: boolean;
  hideSubtitle?: boolean;
  middleLabel?: string;
  headerRightControl?: React.ReactNode;
  showVideoColumn?: boolean;
  videoVariant?: "thumb" | "icon";
  enableMapHighlight?: boolean;
  highlightedKey?: string | null;
}

interface VirtualTableRowItem extends Record<string, unknown> {
  isDivider?: boolean;
  label?: string;
  rank?: number | string;
  currentRank?: number | string;
  name?: string;
  displayName?: string;
  subtitle?: React.ReactNode;
  pKey?: string;
  id?: string;
  region?: string;
  flag?: string;
  country?: string;
  videoUrl?: string;
  demoVideo?: string;
  mapUrl?: string;
  shouldFade?: boolean;
  badgeContent?: React.ReactNode;
}

interface MemoizedVirtualRowProps<T> {
  virtualRow: import("@tanstack/react-virtual").VirtualItem;
  item: T & VirtualTableRowItem;
  isLast: boolean;
  theme: "light" | "dark";
  isCompact?: boolean;
  hideRankColumn?: boolean;
  hideSubtitle?: boolean;
  statColumns: ColumnDef<T>[];
  showVideoColumn: boolean;
  videoVariant: "thumb" | "icon";
  videoQueue?: { url: string; title?: string | null }[];
  onItemClick?: (item: T) => void;
  onItemHover?: (item: T, isHovering: boolean) => void;
  activeCourseId?: string | null;
  hoveredCourseId?: string | null;
  highlightedKey?: string | null;
  measureElement: (node: Element | null) => void;
  scrollMargin: number;
}

const MemoizedVirtualRow = React.memo(
  ({
    virtualRow,
    item,
    isLast,
    theme,
    isCompact,
    hideRankColumn,
    hideSubtitle,
    statColumns,
    showVideoColumn,
    videoVariant,
    videoQueue,
    onItemClick,
    onItemHover,
    activeCourseId,
    hoveredCourseId,
    highlightedKey,
    measureElement,
    scrollMargin,
  }: MemoizedVirtualRowProps<Record<string, unknown>>) => {
    const absoluteTransform = `translateY(${virtualRow.start - scrollMargin}px)`;
    const isDark = theme === "dark";

    const stats = React.useMemo(() => {
      if (!item) return [];
      return statColumns.map((c) => ({
        value: (typeof c.getValue === "function"
          ? c.getValue(item)
          : item[c.key as keyof typeof item]) as React.ReactNode,
        color: c.color,
        width: c.width,
        valueClassName:
          typeof c.getValueClassName === "function"
            ? c.getValueClassName(item)
            : undefined,
        label: typeof c.label === "string" ? c.label : String(c.key),
      }));
    }, [statColumns, item]);

    const handleClick = React.useCallback(() => {
      if (onItemClick) onItemClick(item);
    }, [onItemClick, item]);

    if (!item) return null;

    if (item.isDivider) {
      return (
        <ASRListDividerRow
          isDark={isDark}
          label={String(item.label || "")}
          dataIndex={virtualRow.index}
          measureRef={measureElement}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: "100%",
            transform: absoluteTransform,
          }}
        />
      );
    }

    return (
      <div
        data-index={virtualRow.index}
        ref={measureElement}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: "100%",
          transform: absoluteTransform,
        }}
        className={cn(
          "w-full",
          !isLast &&
            (isDark
              ? "border-b border-white/[0.08]"
              : "border-b border-black/[0.08]"),
        )}
      >
        <ASRListItem
          variant="hairline"
          isCompact={isCompact}
          rank={item.currentRank}
          hideRank={hideRankColumn}
          title={item.displayName || item.name}
          subtitle={hideSubtitle ? null : (item.subtitle as React.ReactNode) || null}
          flag={item.region || item.flag || item.country}
          stats={stats}
          statsLayout="columns"
          videoUrl={(() => {
            const raw = item.videoUrl || item.demoVideo;
            return isSafeHttpUrl(raw as string | undefined)
              ? String(raw).trim()
              : undefined;
          })()}
          videoTitle={String(item.displayName || item.name || "").trim() || undefined}
          videoQueue={videoQueue}
          videoVariant={videoVariant}
          mapUrl={item.mapUrl}
          shouldFade={item.shouldFade}
          badgeContent={item.badgeContent}
          onClick={handleClick}
          onHover={(isHovering) => onItemHover && onItemHover(item, isHovering)}
          isHighlighted={
            Boolean(
              (activeCourseId &&
                (item.id === activeCourseId ||
                  item.pKey === activeCourseId ||
                  item.name === activeCourseId)) ||
                (hoveredCourseId &&
                  (item.id === hoveredCourseId ||
                    item.pKey === hoveredCourseId ||
                    item.name === hoveredCourseId)) ||
                (highlightedKey &&
                  (item.pKey === highlightedKey ||
                    item.id === highlightedKey ||
                    item.name === highlightedKey)),
            )
          }
          showVideoIcon={showVideoColumn}
        />
      </div>
    );
  },
);

export interface ASRDataTableRef {
  scrollToIndex: (
    index: number,
    align?: "start" | "center" | "end" | "auto",
  ) => void;
}

export const ASRDataTable = React.memo(
  React.forwardRef<ASRDataTableRef, ASRDataTableProps>(
    (
      {
        data,
        columns = [],
        isCompact = false,
        onItemClick,
        isLoading = false,
        showRankings = true,
        hideRankColumn = false,
        hideSubtitle = false,
        middleLabel = "PLAYER / DATA",
        headerRightControl,
        showVideoColumn = false,
        videoVariant = "thumb",
        enableMapHighlight = false,
        highlightedKey = null,
        scrollElementRef,
      },
      ref,
    ) => {
      const theme = (useContext(ThemeContext) || "dark") as "light" | "dark";
      const isDark = theme === "dark";
      const hasError = useDataStore((s) => s.hasError);
      const { prefetchEntity } = useAppNavigation();
      const activeCourseId = useAppStore((s) =>
        enableMapHighlight ? s.activeCourseId : null,
      );
      const hoveredCourseId = useAppStore((s) =>
        enableMapHighlight ? s.hoveredCourseId : null,
      );
      const setHoveredCourseId = useAppStore((s) => s.setHoveredCourseId);

      React.useEffect(() => {
        if (!enableMapHighlight) return;
        return () => {
          setHoveredCourseId(null);
        };
      }, [enableMapHighlight, setHoveredCourseId]);

      const handleItemHover = React.useCallback(
        (item: Record<string, unknown>, isHovering: boolean) => {
          const itemName = String(item?.name || "");
          const itemPKey = String(item?.pKey || "");
          const isCourseItem =
            enableMapHighlight ||
            Boolean(item?.parsedCoords) ||
            "totalAllTimeRuns" in item;
          const isPlayerItem =
            !isCourseItem &&
            Boolean(itemPKey || ("rating" in item && itemName));

          if (isHovering) {
            prefetchEntity(item);
          }
          triggerEntityRowPrefetch({
            isHovering,
            isCourse: isCourseItem,
            isPlayerOrSetter: isPlayerItem,
            courseName: itemName || undefined,
            playerKey: (itemPKey || itemName) || undefined,
          });
          if (enableMapHighlight) {
            setHoveredCourseId(
              isHovering
                ? (item?.id as string) ||
                    (item?.pKey as string) ||
                    itemName ||
                    null
                : null,
            );
          }
        },
        [prefetchEntity, setHoveredCourseId, enableMapHighlight],
      );

      const tableVideoQueue = React.useMemo(() => {
        if (!showVideoColumn || !data || data.length === 0) return undefined;
        const queue: { url: string; title?: string | null }[] = [];
        const seen = new Set<string>();
        for (const raw of data) {
          const item = raw as VirtualTableRowItem;
          if (!item || item.isDivider) continue;
          const url = String(item.videoUrl || item.demoVideo || "").trim();
          if (!url || !isSafeHttpUrl(url) || seen.has(url)) continue;
          seen.add(url);
          queue.push({
            url,
            title: String(item.displayName || item.name || "Video").trim(),
          });
        }
        return queue.length > 1 ? queue : undefined;
      }, [showVideoColumn, data]);

      const estimateSize = React.useCallback(() => {
        if (isCompact) return 58;
        const isWide = typeof window !== "undefined" && window.innerWidth >= 640;
        return isWide ? 66 : 58;
      }, [isCompact]);

      const stableKeys = React.useMemo(() => {
        const seen = new Map<string, number>();
        return (data || []).map((row, index) => {
          const item = row as VirtualTableRowItem;
          const base = item?.isDivider
            ? `div_${String(item.label || index)}`
            : String(item?.id || item?.pKey || item?.name || `row_${index}`);
          const count = seen.get(base) || 0;
          seen.set(base, count + 1);
          return count === 0 ? base : `${base}#${count}`;
        });
      }, [data]);

      const getItemKey = React.useCallback(
        (index: number) => stableKeys[index] ?? `item_${index}`,
        [stableKeys],
      );

      const listContainerRef = React.useRef<HTMLDivElement | null>(null);
      const headerRowRef = React.useRef<HTMLDivElement | null>(null);
      const pendingCenterRafRef = React.useRef<number | null>(null);
      const [scrollMargin, setScrollMargin] = React.useState(0);

      React.useLayoutEffect(() => {
        if (scrollElementRef) {
          setScrollMargin(0);
          return;
        }
        const updateMargin = () => {
          const el = listContainerRef.current;
          if (!el || typeof window === "undefined") return;
          const next = Math.round(el.getBoundingClientRect().top + window.scrollY);
          setScrollMargin((prev) => (Math.abs(prev - next) > 1 ? next : prev));
        };
        updateMargin();
        const raf = requestAnimationFrame(updateMargin);
        window.addEventListener("resize", updateMargin);
        return () => {
          cancelAnimationFrame(raf);
          window.removeEventListener("resize", updateMargin);
        };
      }, [scrollElementRef, data?.length, isLoading]);

      React.useEffect(() => {
        return () => {
          if (pendingCenterRafRef.current !== null) {
            cancelAnimationFrame(pendingCenterRafRef.current);
          }
        };
      }, []);

      const windowVirtualizer = useWindowVirtualizer({
        count: !scrollElementRef ? data?.length || 0 : 0,
        estimateSize,
        overscan: 6,
        scrollMargin,
        initialRect: { width: 400, height: 640 },
        getItemKey,
      });

      const [isElementReady, setIsElementReady] = React.useState(false);
      React.useEffect(() => {
        if (scrollElementRef?.current) {
          setIsElementReady(true);
        }
      }, [scrollElementRef]);

      const elementVirtualizer = useVirtualizer({
        count: scrollElementRef && isElementReady ? data?.length || 0 : 0,
        getScrollElement: () => scrollElementRef?.current || null,
        estimateSize,
        overscan: 6,
        initialRect: { width: 400, height: 640 },
        getItemKey,
      });

      const virtualizer = scrollElementRef
        ? elementVirtualizer
        : windowVirtualizer;

      const activeScrollMargin = scrollElementRef ? 0 : scrollMargin;

      React.useImperativeHandle(
        ref,
        () => ({
          scrollToIndex: (
            index: number,
            align: "start" | "center" | "end" | "auto" = "center",
          ) => {
            if (scrollElementRef || typeof window === "undefined") {
              virtualizer.scrollToIndex(index, { align });
              return;
            }
            const el = listContainerRef.current;
            const liveMargin = el
              ? el.getBoundingClientRect().top + window.scrollY
              : scrollMargin;
            setScrollMargin((prev) =>
              Math.abs(prev - liveMargin) > 1 ? Math.round(liveMargin) : prev,
            );
            const vh = window.innerHeight;
            const headerEl = document.querySelector("header");
            const headerRect = headerEl?.getBoundingClientRect();
            const topInset =
              headerRect && headerRect.bottom > 0 && headerRect.top <= 4
                ? headerRect.bottom
                : 0;
            const stickyHeaderHeight =
              showRankings && !scrollElementRef
                ? headerRowRef.current?.getBoundingClientRect().height || 0
                : 0;
            const topObstruction = topInset + stickyHeaderHeight;
            const mobileNavEl = document.querySelector(
              'nav[aria-label="Mobile navigation"]',
            );
            const navRect = mobileNavEl?.getBoundingClientRect();
            const bottomInset =
              navRect && navRect.height > 0 && navRect.top < vh
                ? vh - navRect.top
                : 0;
            const visibleCenterY =
              topObstruction + (vh - topObstruction - bottomInset) / 2;

            const offsetResult = windowVirtualizer.getOffsetForIndex(index, "start");
            const relOffset = offsetResult
              ? Math.max(0, offsetResult[0] - windowVirtualizer.options.scrollMargin)
              : index * estimateSize();
            const estHeight = estimateSize();

            let targetTop = liveMargin + relOffset;
            if (align === "center") {
              targetTop = liveMargin + relOffset + estHeight / 2 - visibleCenterY;
            } else if (align === "start") {
              targetTop = liveMargin + relOffset - topObstruction - 8;
            } else if (align === "end") {
              targetTop = liveMargin + relOffset + estHeight - (vh - bottomInset) + 8;
            }

            window.scrollTo({
              top: Math.max(0, Math.round(targetTop)),
              behavior: "auto",
            });

            if (pendingCenterRafRef.current !== null) {
              cancelAnimationFrame(pendingCenterRafRef.current);
            }
            pendingCenterRafRef.current = requestAnimationFrame(() => {
              pendingCenterRafRef.current = null;
              const rowEl = listContainerRef.current?.querySelector(
                `[data-index="${index}"]`,
              );
              if (!rowEl) return;
              const rect = rowEl.getBoundingClientRect();
              let delta = 0;
              if (align === "center") {
                delta = rect.top + rect.height / 2 - visibleCenterY;
              } else if (align === "start") {
                delta = rect.top - topObstruction - 8;
              } else if (align === "end") {
                delta = rect.bottom - (vh - bottomInset) + 8;
              }
              if (Math.abs(delta) > 4) {
                window.scrollBy({ top: Math.round(delta), behavior: "auto" });
              }
            });
          },
        }),
        [
          virtualizer,
          windowVirtualizer,
          scrollElementRef,
          scrollMargin,
          estimateSize,
          showRankings,
        ],
      );

      const statColumns = React.useMemo(
        () => columns.filter((c) => !c.isRank && c.type !== "profile"),
        [columns],
      );

      const outerSpacingCls = isCompact
        ? "px-0 pb-24 md:pb-4"
        : "px-3 sm:px-4 pb-32";

      if (isLoading) {
        const barBg = isDark ? "bg-white/[0.06]" : "bg-black/[0.06]";
        const barSubtle = isDark ? "bg-white/[0.04]" : "bg-black/[0.04]";
        return (
          <div
            aria-busy="true"
            aria-label="Loading records"
            className={cn("flex flex-col w-full pt-2 asr-fade-in", outerSpacingCls)}
          >
            <div className={cn(getListFrameClass(isDark, { divide: true }), "w-full")}>
              {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                <div
                  key={i}
                  className={cn(
                    "flex items-center justify-between gap-3",
                    isCompact ? "px-3 py-3" : "px-3 sm:px-4 py-3 sm:py-3.5",
                  )}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {!hideRankColumn && (
                      <div
                        className={cn(
                          "w-7 h-4 rounded animate-pulse shrink-0",
                          barSubtle,
                        )}
                      />
                    )}
                    <div className="flex flex-col gap-1.5 min-w-0 flex-1">
                      <div
                        className={cn("h-3.5 w-36 rounded animate-pulse", barBg)}
                      />
                      <div
                        className={cn(
                          "h-2.5 w-24 rounded animate-pulse",
                          barSubtle,
                        )}
                      />
                    </div>
                  </div>
                  <div
                    className={cn(
                      "h-4 w-14 rounded animate-pulse shrink-0",
                      barBg,
                    )}
                  />
                </div>
              ))}
            </div>
          </div>
        );
      }

      const hasRealRows = Boolean(
        data && data.some((d) => !(d as VirtualTableRowItem)?.isDivider),
      );

      if (!hasRealRows) {
        if (hasError) {
          return (
            <div className="flex flex-col items-center justify-center p-6 sm:p-10 text-center asr-fade-in min-h-[45vh]">
              <ASREmptyState
                theme={theme}
                title="NETWORK ERROR"
                message="Unable to load leaderboard data. Check your connection and retry."
              />
            </div>
          );
        }
        return (
          <div className="flex flex-col items-center justify-center p-6 sm:p-10 text-center asr-fade-in min-h-[45vh]">
            <ASREmptyState
              theme={theme}
              title="NO RECORDS FOUND"
              message="Try adjusting your filters or search term."
            />
          </div>
        );
      }

      const hasHeaderControl =
        Boolean(headerRightControl) ||
        statColumns.some((c) => Boolean(c.headerControl));

      const isWindowScrolledRankings = showRankings && !scrollElementRef;

      const headerRow = showRankings ? (
        <div
          ref={headerRowRef}
          className={cn(
            "z-20 rounded-t-2xl flex items-center text-[10px] font-black uppercase tracking-[0.14em] select-none text-zinc-600 dark:text-zinc-400 border-b",
            isWindowScrolledRankings
              ? "sticky top-[var(--asr-header-h,56px)]"
              : "relative",
            isWindowScrolledRankings
              ? isDark
                ? "bg-[#101013] border-white/[0.11]"
                : "bg-zinc-100/95 border-black/[0.10]"
              : isDark
                ? "bg-white/[0.035] border-white/[0.09]"
                : "bg-zinc-100/80 border-black/[0.09]",
            hasHeaderControl
              ? "px-3 sm:px-4 py-1 sm:py-1.5"
              : isCompact
                ? "px-3 py-1.5 sm:py-2"
                : "px-3 sm:px-4 py-2.5",
          )}
        >
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            {!hideRankColumn && (
              <div
                className={cn(
                  "shrink-0 flex items-center justify-center text-center",
                  isCompact ? "w-7" : "w-7 sm:w-9",
                )}
              >
                #
              </div>
            )}
            <div className="flex flex-col min-w-0 flex-1 text-left">
              {middleLabel}
            </div>
          </div>

          <div className="flex items-center shrink-0">
            {statColumns.map((c, i: number) => (
              <div
                key={i}
                className={cn(
                  "flex justify-end text-right shrink-0",
                  getListStatColumnWidthClass(c.width, isCompact),
                )}
              >
                {c.headerControl ? (
                  c.headerControl
                ) : c.onHeaderClick ? (
                  <button
                    type="button"
                    onClick={c.onHeaderClick}
                    title={c.headerTitle}
                    className={cn(
                      "inline-flex items-center justify-end gap-1 uppercase tracking-[0.14em] transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded px-1.5 -mr-1.5 min-h-[44px] sm:min-h-[28px]",
                      c.isActiveSort
                        ? isDark
                          ? "text-orange-400"
                          : "text-orange-600"
                        : isDark
                          ? "hover:text-zinc-200"
                          : "hover:text-zinc-900",
                    )}
                  >
                    {c.label}
                  </button>
                ) : (
                  c.label
                )}
              </div>
            ))}
            {headerRightControl && (
              <div className="ml-2 shrink-0 flex items-center">
                {headerRightControl}
              </div>
            )}
            {showVideoColumn && (
              <div
                className={
                  videoVariant === "icon"
                    ? LIST_VIDEO_ICON_GUTTER_CLS
                    : LIST_VIDEO_THUMB_GUTTER_CLS
                }
              />
            )}
          </div>
        </div>
      ) : null;

      return (
        <div className={cn("flex flex-col w-full", outerSpacingCls)}>
          <div className={cn(getListFrameClass(isDark, { overflowVisible: true }), "w-full")}>
            {headerRow}
            <div
              ref={listContainerRef}
              className={cn(
                "overflow-hidden",
                showRankings ? "rounded-b-2xl" : "rounded-2xl",
              )}
              style={{
                width: "100%",
                position: "relative",
                height: virtualizer.getTotalSize(),
              }}
            >
              {virtualizer.getVirtualItems().map((virtualRow) => {
                const item = data[virtualRow.index];
                return (
                  <MemoizedVirtualRow
                    key={virtualRow.key}
                    virtualRow={virtualRow}
                    item={item}
                    isLast={virtualRow.index === data.length - 1}
                    theme={theme}
                    isCompact={isCompact}
                    hideRankColumn={hideRankColumn}
                    hideSubtitle={hideSubtitle}
                    statColumns={statColumns}
                    showVideoColumn={showVideoColumn}
                    videoVariant={videoVariant}
                    videoQueue={tableVideoQueue}
                    onItemClick={onItemClick}
                    onItemHover={handleItemHover}
                    activeCourseId={activeCourseId}
                    hoveredCourseId={hoveredCourseId}
                    highlightedKey={highlightedKey}
                    measureElement={virtualizer.measureElement}
                    scrollMargin={activeScrollMargin}
                  />
                );
              })}
            </div>
          </div>
        </div>
      );
    },
  ),
);
