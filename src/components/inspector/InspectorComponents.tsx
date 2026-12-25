import React, { useState } from "react";
import { ArrowUpRight, Play } from "lucide-react";
import {
  cn,
  resolveVideoThumbnailUrl,
  sanitizeExternalUrl,
  trackEvent,
} from "../../lib/asr-utils";
import { FittingHeader } from "../common/FittingHeader";
import type { CourseData } from "../../types";

export {
  CompactKpiStrip,
  StatHintPopout,
  CompactPromoFooter,
  AdoptCourseStrip,
  SectionTitle,
  InspectorSegmentedControl,
  SeasonSegmentedControl,
  DivisionSegmentedControl,
  InspectorSpecGrid,
  InspectorSortMenu,
  InstagramIcon,
  YoutubeIcon,
} from "../common/ASRPrimitives";
export type {
  KpiStripItem,
  CompactPromoFooterProps,
  SegmentedOption,
  InspectorSpecItem,
  InspectorSortOption,
} from "../common/ASRPrimitives";

interface ProfileHeaderProps {
  avatar?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  theme: "light" | "dark";
  extra?: React.ReactNode;
  noBorder?: boolean;
}

export const ProfileHeader = React.memo(
  ({ avatar, title, subtitle, extra, theme, noBorder }: ProfileHeaderProps) => {
    const isDark = theme === "dark";
    return (
      <div
        className={cn(
          "px-4 py-4 flex flex-col gap-3.5 relative overflow-x-clip transition-colors",
          !noBorder &&
            (isDark
              ? "border-b border-white/[0.10]"
              : "border-b border-black/[0.10]"),
          isDark ? "bg-[#030303] text-zinc-100" : "bg-white text-zinc-900",
        )}
      >
        <div className="flex items-center gap-3.5 relative z-10 w-full">
          {avatar && (
            <div
              className={cn(
                "w-[52px] h-[52px] rounded-full p-[2px] shrink-0 overflow-hidden border",
                isDark
                  ? "bg-zinc-900 border-white/10"
                  : "bg-zinc-100 border-black/10",
              )}
            >
              <div
                className={cn(
                  "w-full h-full rounded-full overflow-hidden flex items-center justify-center",
                  isDark ? "bg-[#030303]" : "bg-white",
                )}
              >
                {avatar}
              </div>
            </div>
          )}

          <div className="flex flex-col items-start justify-center flex-1 min-w-0">
            <FittingHeader
              align="left"
              theme={theme}
              className={cn(
                "w-full border-none justify-start m-0 p-0 text-left h-auto min-h-0 bg-transparent flex items-center",
                isDark ? "text-white" : "text-zinc-900",
              )}
            >
              {title}
            </FittingHeader>

            {subtitle && (
              <div className="flex flex-wrap items-center w-full mt-0.5">
                {typeof subtitle === "string" ? (
                  <span
                    className={cn(
                      "text-[11px] font-bold uppercase tracking-wider truncate",
                      isDark ? "text-zinc-400" : "text-zinc-600",
                    )}
                  >
                    {subtitle}
                  </span>
                ) : (
                  subtitle
                )}
              </div>
            )}
          </div>
        </div>

        {extra && <div className="flex flex-col relative z-10 w-full">{extra}</div>}
      </div>
    );
  },
);

export const InspectorVideoStage = React.memo(
  ({
    videoUrl,
    ariaLabel,
    onPlay,
    theme = "dark",
  }: {
    videoUrl: string;
    ariaLabel: string;
    onPlay: () => void;
    theme?: "light" | "dark";
  }) => {
    const posterUrl = resolveVideoThumbnailUrl(videoUrl, "lg");
    const [failedUrl, setFailedUrl] = useState<string | null>(null);
    const imgFailed = Boolean(posterUrl && failedUrl === posterUrl);
    const isDark = theme === "dark";

    return (
      <button
        type="button"
        onClick={onPlay}
        aria-label={ariaLabel}
        className={cn(
          "group/vid relative w-full aspect-video rounded-xl overflow-hidden bg-zinc-950 border flex items-center justify-center cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
          isDark ? "border-white/[0.12]" : "border-black/[0.12]",
        )}
      >
        {posterUrl && !imgFailed ? (
          <img
            src={posterUrl}
            alt={ariaLabel}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setFailedUrl(posterUrl)}
            className="absolute inset-0 w-full h-full object-cover transition-transform duration-300 group-hover/vid:scale-[1.02]"
          />
        ) : (
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(244,121,47,0.22),rgba(9,9,11,0.96))]"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-black/25 group-hover/vid:bg-black/15 transition-colors"
        />
        <span
          aria-hidden="true"
          className="relative z-10 w-14 h-14 rounded-full bg-black/70 group-hover/vid:bg-orange-600 border border-white/25 flex items-center justify-center text-white shadow-2xl transition-[background-color,border-color,transform] duration-150 transform-gpu backface-hidden group-hover/vid:scale-105 group-active/vid:scale-95"
        >
          <Play size={22} className="fill-current ml-0.5" />
        </span>
      </button>
    );
  },
);

export const ASRPatronPill = React.memo(
  ({
    course,
    theme,
    isBanner = false,
  }: {
    course: Partial<CourseData> & { asrPatron?: string };
    theme: "light" | "dark";
    isBanner?: boolean;
  }) => {
    if (!course.sponsorName) return null;
    const sponsorName = course.sponsorName;
    const mailtoFallback = `mailto:apexmovement@gmail.com?subject=${encodeURIComponent(
      `Course Sponsorship Enquiry: ${course.name || ""}`,
    )}`;
    const safeSponsorHref = sanitizeExternalUrl(course.sponsorLink);
    const sponsorLink = safeSponsorHref || mailtoFallback;
    const isMailto = sponsorLink.startsWith("mailto:");
    const isDark = theme === "dark";

    const getInitials = (n: string) => {
      const clean = String(n || "").trim();
      return clean.length > 0 ? clean[0].toUpperCase() : "A";
    };

    return (
      <a
        href={sponsorLink}
        onClick={() => {
          trackEvent("outbound_click", {
            link_url: sponsorLink,
            link_type: "sponsor",
          });
        }}
        target={isMailto ? undefined : "_blank"}
        rel={isMailto ? undefined : "noopener noreferrer"}
        className={cn(
          "w-full py-2 border flex items-center justify-between gap-3 transition-colors group outline-none focus-visible:ring-2 focus-visible:ring-amber-500",
          isBanner
            ? "px-4 min-h-[46px] rounded-none border-x-0 border-t-0"
            : "px-3.5 min-h-[44px] rounded-xl",
          isDark
            ? "bg-amber-500/[0.07] border-amber-500/25 hover:bg-amber-500/[0.12] hover:border-amber-500/40"
            : "bg-amber-50/90 border-amber-500/30 hover:bg-amber-100/70",
        )}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-6 h-6 rounded-full bg-amber-500 text-zinc-950 text-[11px] font-black uppercase flex items-center justify-center shrink-0">
            {getInitials(sponsorName)}
          </span>
          <div className="flex items-baseline gap-1.5 min-w-0 overflow-hidden">
            <span className="text-[10px] font-black uppercase tracking-wider text-amber-500 shrink-0">
              Sponsor
            </span>
            <span
              className={cn(
                "text-xs font-black uppercase tracking-tight truncate",
                isDark ? "text-zinc-100" : "text-zinc-900",
              )}
            >
              {sponsorName}
            </span>
          </div>
        </div>
        <ArrowUpRight
          size={15}
          className="text-amber-500 shrink-0 opacity-80 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform"
        />
      </a>
    );
  },
);

export const InspectorTabContainer = React.memo(
  ({
    children,
    className,
    tight,
  }: {
    children: React.ReactNode;
    className?: string;
    tight?: boolean;
  }) => (
    <div
      className={cn(
        "asr-fade-in flex flex-col px-4",
        tight ? "py-4 gap-5" : "py-5 gap-6",
        className,
      )}
    >
      {children}
    </div>
  ),
);
