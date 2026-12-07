import React, { useState } from "react";
import { cn } from "../../lib/asr-utils";
import { Info } from "lucide-react";

interface ASRSectionHeadingProps {
  title: string;
  count?: number;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  rightElement?: React.ReactNode;
  theme?: "light" | "dark";
  className?: string;
}

export const ASRSectionHeading = React.memo(
  ({
    title,
    count,
    subtitle,
    icon,
    rightElement,
    theme = "dark",
    className,
  }: ASRSectionHeadingProps) => {
    const [showInfo, setShowInfo] = useState(false);
    const isDark = theme === "dark";

    return (
      <div
        className={cn(
          "flex flex-col sm:flex-row sm:items-end justify-between gap-3 px-0 pt-4 sm:pt-6 pb-2",
          className,
        )}
      >
        <div className="flex items-center gap-3 min-w-0">
          {icon && (
            <div
              className={cn(
                "shrink-0 transition-colors",
                isDark ? "text-white" : "text-zinc-900",
              )}
            >
              {icon}
            </div>
          )}
          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-2">
              <div className="flex items-baseline gap-2 min-w-0">
                <h2
                  className={cn(
                    "text-[15px] sm:text-[22px] font-black uppercase tracking-tight leading-none truncate",
                    isDark ? "text-zinc-100" : "text-zinc-900",
                  )}
                >
                  {title}
                </h2>
                {count !== undefined && (
                  <span className="text-[11px] sm:text-sm font-black tabular-nums tracking-tight text-zinc-500 shrink-0">
                    ({count})
                  </span>
                )}
              </div>
              {subtitle && (
                <button
                  type="button"
                  onClick={() => setShowInfo((prev) => !prev)}
                  aria-expanded={showInfo}
                  aria-label={`More info about ${title}`}
                  title="More Info"
                  className={cn(
                    "min-w-[44px] min-h-[44px] -m-2.5 flex items-center justify-center rounded-full transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 shrink-0",
                    showInfo
                      ? isDark
                        ? "text-white"
                        : "text-zinc-950"
                      : isDark
                        ? "text-zinc-500 hover:text-zinc-200"
                        : "text-zinc-400 hover:text-zinc-700",
                  )}
                >
                  <span
                    className={cn(
                      "w-6 h-6 rounded-full flex items-center justify-center transition-colors",
                      showInfo && (isDark ? "bg-white/10" : "bg-black/10"),
                    )}
                  >
                    <Info className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </span>
                </button>
              )}
            </div>

            {subtitle && showInfo && (
              <div className="overflow-hidden asr-fade-in">
                <div className="pt-2">
                  <p
                    className={cn(
                      "text-[10px] sm:text-xs font-bold uppercase tracking-tight leading-relaxed",
                      isDark ? "text-zinc-400" : "text-zinc-600",
                    )}
                  >
                    {subtitle}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
        {rightElement}
      </div>
    );
  },
);
