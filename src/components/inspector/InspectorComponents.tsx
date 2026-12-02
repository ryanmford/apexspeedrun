import React from "react";
import { ArrowUpRight, Building2 } from "lucide-react";
import { cn, sanitizeExternalUrl, trackEvent } from "../../lib/asr-utils";
import { FittingHeader } from "../common/FittingHeader";
import type { CourseData } from "../../types";

export {
  CompactKpiStrip,
  CompactPromoFooter,
  AdoptCourseStrip,
  SectionTitle,
  InspectorSegmentedControl,
  InspectorSpecGrid,
  InspectorSortMenu,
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
  ({ avatar, title, subtitle, extra, theme, noBorder }: ProfileHeaderProps) => (
    <div
      className={cn(
        "px-4 pt-4 pb-3.5 flex flex-col gap-3 relative overflow-hidden transition-colors",
        !noBorder &&
          (theme === "dark"
            ? "border-b border-white/[0.06]"
            : "border-b border-black/[0.06]"),
        theme === "dark" ? "bg-[#030303]" : "bg-white",
      )}
    >
      <div className="flex items-center gap-3.5 relative z-10 w-full">
        {avatar && (
          <div
            className={cn(
              "w-[52px] h-[52px] rounded-full p-[2px] shrink-0 overflow-hidden border",
              theme === "dark"
                ? "bg-zinc-900 border-white/10"
                : "bg-zinc-100 border-black/10",
            )}
          >
            <div
              className={cn(
                "w-full h-full rounded-full overflow-hidden flex items-center justify-center",
                theme === "dark" ? "bg-[#030303]" : "bg-white",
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
              theme === "dark" ? "text-white" : "text-zinc-900",
            )}
          >
            {title}
          </FittingHeader>

          {subtitle && (
            <div className="flex flex-wrap items-center w-full mt-1">
              {typeof subtitle === "string" ? (
                <span
                  className={cn(
                    "text-[11px] font-bold uppercase tracking-wider truncate",
                    theme === "dark" ? "text-zinc-400" : "text-zinc-600",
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

      {extra && <div className="w-full relative z-10">{extra}</div>}
    </div>
  ),
);

export const ASRPatronPill = React.memo(
  ({
    course,
    theme,
  }: {
    course: Partial<CourseData> & { asrPatron?: string };
    theme: "light" | "dark";
  }) => {
    const hasSponsor = Boolean(course.sponsorName);
    const sponsorName = course.sponsorName || "";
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

    if (hasSponsor) {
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
            "w-full min-h-[44px] px-3.5 py-2 rounded-xl border flex items-center justify-between gap-3 transition-colors group outline-none focus-visible:ring-2 focus-visible:ring-amber-500",
            isDark
              ? "bg-amber-500/[0.07] border-amber-500/25 hover:bg-amber-500/[0.12] hover:border-amber-500/40"
              : "bg-amber-50/90 border-amber-500/30 hover:bg-amber-100/70",
          )}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-6 h-6 rounded-full bg-amber-500 text-zinc-950 text-[11px] font-black uppercase flex items-center justify-center shrink-0">
              {getInitials(sponsorName)}
            </span>
            <div className="flex items-baseline gap-1.5 min-w-0 truncate">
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
    }

    return (
      <a
        href={sponsorLink}
        target={isMailto ? undefined : "_blank"}
        rel={isMailto ? undefined : "noopener noreferrer"}
        className={cn(
          "w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 transition-colors group outline-none focus-visible:ring-2 focus-visible:ring-amber-500",
          isDark
            ? "bg-zinc-950/70 border-white/[0.08] hover:border-amber-500/35 hover:bg-amber-500/[0.05]"
            : "bg-zinc-50 border-black/[0.08] hover:border-amber-500/40 hover:bg-amber-50/60",
        )}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Building2 size={15} className="text-amber-500 shrink-0" />
          <div className="flex flex-col min-w-0">
            <span
              className={cn(
                "text-xs font-black uppercase tracking-tight truncate",
                isDark ? "text-zinc-100" : "text-zinc-900",
              )}
            >
              Adopt this course
            </span>
            <span className="text-[11px] opacity-60 truncate">
              Fund upkeep &amp; showcase your brand
            </span>
          </div>
        </div>
        <span className="text-[11px] font-black uppercase tracking-wider text-amber-500 inline-flex items-center gap-1 shrink-0">
          <span>Inquire</span>
          <ArrowUpRight size={13} />
        </span>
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
