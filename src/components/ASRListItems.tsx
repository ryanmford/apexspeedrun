import React, { useContext } from "react";
import { Play, MapPin } from "lucide-react";
import { THEME, cn, trackEvent, formatFlagsWithSpace, ACTIVE_SEASON_LABEL } from "../lib/asr-utils";
import { ThemeContext } from "../theme-context";
import { useAppStore } from "../store/useAppStore";
import { ASRVideoThumb } from "./common/ASRVideoThumb";
import {
  LIST_VIDEO_THUMB_GUTTER_CLS,
  LIST_VIDEO_ICON_GUTTER_CLS,
  getListStatColumnWidthClass,
} from "./list/list-shared";

export const ASRRankBadge = React.memo(
  ({
    rank,
    size = "md",
    scale = 1,
  }: {
    rank?: string | number | null;
    size?: "sm" | "md" | "lg";
    scale?: number;
  }) => {
    const theme = useContext(ThemeContext);
    const isUnranked = String(rank || "").trim() === "UR";
    const rankNum = isUnranked ? "UR" : rank === "-" ? "?" : rank;
    const dim =
      size === "lg"
        ? "w-10 h-10 sm:w-11 sm:h-11"
        : size === "sm"
          ? "w-5 h-5 sm:w-6 sm:h-6"
          : "w-7 h-7 sm:w-8 sm:h-8";
    const textClass =
      size === "lg"
        ? "text-sm sm:text-base"
        : size === "sm"
          ? "text-[10px]"
          : "text-[10px] sm:text-xs";
    const styles: Record<string, { border: string; text: string }> = {
      unranked: {
        border: theme === "dark" ? "border-zinc-700" : "border-zinc-200",
        text: "text-zinc-500",
      },
      default: {
        border: "border-none",
        text: theme === "dark" ? "text-white" : "text-black",
      },
    };
    const current = isUnranked ? styles.unranked : styles.default;
    return (
      <span
        title={
          isUnranked
            ? `Unranked (UR) — complete 8+ courses All-Time (4+ Women) or 5+ in ${ACTIVE_SEASON_LABEL} (3+ Women) to unlock official rank`
            : undefined
        }
        style={scale !== 1 ? { transform: `scale(${scale})` } : undefined}
        className={cn(
          "inline-flex items-center justify-center rounded-full font-black tabular-nums tracking-tighter transition-colors shrink-0 ios-clip-fix",
          dim,
          textClass,
          current.border,
          current.text,
          isUnranked ? "border-2" : "border-0",
        )}
      >
        {rankNum}
      </span>
    );
  },
);

export interface ASRListItemStat {
  value?: React.ReactNode;
  label?: string;
  color?: string;
  width?: string;
  valueClassName?: string;
}

export interface ASRListItemProps {
  rank?: string | number | null;
  hideRank?: boolean;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  variant?: "hairline";
  stats?: ASRListItemStat[];
  statsLayout?: "stacked" | "columns";
  videoUrl?: string | null;
  videoTitle?: string;
  videoQueue?: { url: string; title?: string | null }[];
  videoVariant?: "thumb" | "icon";
  videoThumbAccent?: "orange" | "emerald";
  icon?: React.ReactNode;
  onClick?: (e?: React.MouseEvent | React.KeyboardEvent) => void;
  titleBadge?: React.ReactNode;
  badgeContent?: React.ReactNode;
  shouldFade?: boolean;
  flag?: string | null;
  mapUrl?: string | null;
  showVideoIcon?: boolean;
  isUnclaimed?: boolean;
  isCompact?: boolean;
  onHover?: (isHovering: boolean) => void;
  isHighlighted?: boolean;
  accentRail?: boolean;
  accentRailTitle?: string;
  mutePrimaryStat?: boolean;
}

export const ASRListItem = React.memo(
  ({
    rank,
    hideRank = false,
    title,
    subtitle,
    stats = [],
    statsLayout = "stacked",
    videoUrl,
    videoTitle,
    videoQueue,
    videoVariant = "thumb",
    videoThumbAccent = "orange",
    icon,
    onClick,
    titleBadge,
    badgeContent,
    shouldFade = false,
    flag,
    mapUrl,
    showVideoIcon = false,
    isUnclaimed = false,
    isCompact = false,
    onHover,
    isHighlighted,
    accentRail = false,
    accentRailTitle,
    mutePrimaryStat = false,
  }: ASRListItemProps) => {
    const setPlayingVideoUrl = useAppStore((s) => s.setPlayingVideoUrl);
    const theme = useContext(ThemeContext);
    const isDark = theme === "dark";
    const accentColor = mutePrimaryStat
      ? isDark
        ? "text-zinc-400"
        : "text-zinc-500"
      : isDark
        ? "text-white"
        : "text-zinc-900";
    const isInteractiveRow = Boolean(onClick && !isUnclaimed);
    const accessibleTitle =
      typeof title === "string" && title.trim() ? title.trim() : "View details";

    const handlePlayVideo = (e: React.MouseEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      if (!videoUrl) return;
      trackEvent("outbound_click", {
        link_url: videoUrl,
        link_type: "video",
      });
      const qIdx =
        videoQueue && videoQueue.length > 1
          ? videoQueue.findIndex((q) => q.url === videoUrl)
          : -1;
      setPlayingVideoUrl(
        videoUrl,
        videoTitle || accessibleTitle,
        videoQueue,
        qIdx >= 0 ? qIdx : undefined,
      );
    };

    const showLeadingSlot = Boolean(icon || mapUrl || !hideRank);

    return (
      <div
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse" && onHover) onHover(true);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse" && onHover) onHover(false);
        }}
        className={cn(
          "relative group flex items-center justify-between gap-2.5 transition-colors duration-150 text-left w-full",
          isCompact
            ? "px-3 py-2.5 min-h-[56px]"
            : "px-3 sm:px-4 py-2.5 sm:py-3.5 min-h-[58px] sm:min-h-[64px]",
          isInteractiveRow
            ? theme === "dark"
              ? "hover:bg-white/[0.04] active:bg-white/[0.06]"
              : "hover:bg-black/[0.03] active:bg-black/[0.05]"
            : "cursor-default",
          isHighlighted &&
            (theme === "dark"
              ? "bg-orange-500/[0.12] ring-1 ring-inset ring-orange-500/40"
              : "bg-orange-50 ring-1 ring-inset ring-orange-500/35"),
          shouldFade ? "opacity-40 grayscale" : "opacity-100",
        )}
      >
        {accentRail && (
          <span
            aria-hidden="true"
            title={accentRailTitle}
            className={cn(
              "pointer-events-none absolute left-0 top-3 bottom-3 w-[2px] rounded-r-full",
              isDark ? "bg-orange-500/75" : "bg-orange-600/80",
            )}
          />
        )}
        {isInteractiveRow && (
          <button
            type="button"
            onClick={onClick}
            aria-label={accessibleTitle}
            title={accentRail ? accentRailTitle : undefined}
            className="absolute inset-0 z-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500"
          />
        )}

        <div className="relative z-10 pointer-events-none flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
          {showLeadingSlot &&
            (icon ? (
              <div className="shrink-0">{icon}</div>
            ) : (
              <div
                className={cn(
                  "shrink-0 flex items-center justify-center",
                  isCompact ? "w-7" : "w-7 sm:w-9",
                )}
              >
                {mapUrl ? (
                  <a
                    href={
                      mapUrl.startsWith("http")
                        ? mapUrl
                        : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapUrl)}`
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Open ${typeof title === "string" ? title : "course"} directions`}
                    onClick={(e) => e.stopPropagation()}
                    className={cn(
                      "pointer-events-auto w-11 h-11 -m-2 rounded-xl flex items-center justify-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                      theme === "dark"
                        ? "text-zinc-400 hover:text-white hover:bg-white/10"
                        : "text-zinc-500 hover:text-black hover:bg-black/5",
                    )}
                  >
                    <MapPin className="w-4 h-4" strokeWidth={2.5} />
                  </a>
                ) : (
                  <ASRRankBadge rank={rank} size="md" />
                )}
              </div>
            ))}

          <div className="flex flex-col min-w-0 flex-1 text-left">
            <div className="flex items-center gap-1.5 min-w-0">
              <div
                className={cn(
                  "font-black uppercase leading-tight truncate min-w-0",
                  isCompact ? "text-[13px]" : "text-[13px] sm:text-[15px]",
                  isUnclaimed
                    ? theme === "dark"
                      ? "text-zinc-500"
                      : "text-zinc-400"
                    : theme === "dark"
                      ? "text-zinc-100"
                      : "text-zinc-900",
                )}
              >
                {flag && (
                  <span className="mr-1.5">
                    {formatFlagsWithSpace(flag)}
                  </span>
                )}
                {title}
              </div>
              {titleBadge && (
                <div className="flex items-center shrink-0">{titleBadge}</div>
              )}
              {badgeContent && (
                <div className="flex items-center gap-1 shrink-0 ml-0.5 text-[10px] leading-none">
                  {badgeContent}
                </div>
              )}
            </div>
            {subtitle && (
              <div
                className={cn(
                  "text-[11px] font-bold uppercase mt-0.5 w-fit max-w-full min-w-0",
                  typeof subtitle === "string" && "truncate",
                  isUnclaimed
                    ? theme === "dark"
                      ? "text-zinc-600"
                      : "text-zinc-400"
                    : "text-zinc-500",
                )}
              >
                {subtitle}
              </div>
            )}
          </div>
        </div>

        <div className="relative z-10 pointer-events-none flex items-center shrink-0">
          {statsLayout === "columns" ? (
            <div className="flex items-center shrink-0">
              {(stats || []).map((s, idx: number) => (
                <div
                  key={idx}
                  className={cn(
                    "flex items-center justify-end text-right shrink-0",
                    getListStatColumnWidthClass(s.width, isCompact),
                  )}
                >
                  <span
                    className={cn(
                      THEME.VALUE,
                      "tabular-nums text-right leading-tight",
                      isCompact
                        ? "text-[14px] tracking-tight"
                        : "text-[14px] sm:text-[16px] tracking-tight",
                      s.value !== undefined && s.value !== null && s.value !== ""
                        ? accentColor
                        : "opacity-30",
                      s.valueClassName,
                    )}
                  >
                    {s.value !== undefined && s.value !== null && s.value !== ""
                      ? s.value
                      : "—"}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div
              className={cn(
                "flex flex-col items-end justify-center text-right",
                getListStatColumnWidthClass(undefined, isCompact),
              )}
            >
              {(stats || []).map((s, idx: number) => (
                <span
                  key={idx}
                  className={cn(
                    THEME.VALUE,
                    "tabular-nums text-right leading-tight",
                    idx === 0
                      ? cn(
                          isCompact
                            ? "text-[14px] tracking-tight"
                            : "text-[14px] sm:text-[16px] tracking-tight",
                          s.value !== undefined && s.value !== null && s.value !== ""
                            ? accentColor
                            : "opacity-30",
                        )
                      : cn(
                          "text-[11px] font-bold mt-0.5",
                          theme === "dark" ? "text-zinc-400" : "text-zinc-500",
                        ),
                    s.valueClassName,
                  )}
                >
                  {s.value !== undefined && s.value !== null && s.value !== ""
                    ? s.value
                    : "—"}
                </span>
              ))}
            </div>
          )}

          {showVideoIcon && (
            <div
              className={cn(
                "flex items-center justify-center",
                videoVariant === "icon"
                  ? LIST_VIDEO_ICON_GUTTER_CLS
                  : LIST_VIDEO_THUMB_GUTTER_CLS,
              )}
            >
              {videoUrl ? (
                videoVariant === "icon" ? (
                  <button
                    type="button"
                    aria-label={`Watch ${typeof title === "string" ? title : "run"} video`}
                    onClick={handlePlayVideo}
                    className={cn(
                      "pointer-events-auto w-11 h-11 rounded-xl flex items-center justify-center transition-colors active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                      theme === "dark"
                        ? "text-zinc-300 hover:text-white hover:bg-white/10"
                        : "text-zinc-600 hover:text-black hover:bg-black/5",
                    )}
                  >
                    <Play className="w-[17px] h-[17px]" strokeWidth={2.5} />
                  </button>
                ) : (
                  <ASRVideoThumb
                    videoUrl={videoUrl}
                    size="sm"
                    accent={videoThumbAccent}
                    ariaLabel={`Watch ${typeof title === "string" ? title : "run"} video`}
                    title={videoTitle || accessibleTitle}
                    onPlay={handlePlayVideo}
                  />
                )
              ) : (
                <div
                  className={videoVariant === "icon" ? "w-11 h-11" : "w-16 h-10"}
                  aria-hidden="true"
                />
              )}
            </div>
          )}
        </div>
      </div>
    );
  },
);
