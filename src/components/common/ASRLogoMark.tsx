import React, { useId } from "react";
import { cn } from "../../lib/asr-utils";

export interface ASRLogoMarkProps {
  /**
   * Active surface polarity behind the mark (`"dark"` for dark theme or
   * dark hero video overlays; `"light"` for light surfaces).
   */
  surfaceTheme?: "light" | "dark";
  className?: string;
}

/**
 * Vector hollow Flame-Orange Apex Delta brand mark traced 1:1 from `apexspeedrun.png`.
 * Uses a transparent `evenodd` compound path (zero bounding box bleed) and automatically
 * adapts gradient stops and optical halo contrast between light and dark surfaces.
 */
export const ASRLogoMark = React.memo(
  ({ surfaceTheme = "dark", className }: ASRLogoMarkProps) => {
    const rawId = useId();
    const gradId = `asr-delta-grad-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
    const isDark = surfaceTheme === "dark";

    return (
      <svg
        viewBox="0 0 304 231"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        focusable="false"
        data-asr-logo-surface={surfaceTheme}
        className={cn(
          "shrink-0 select-none pointer-events-none transition-[filter] duration-200",
          isDark
            ? "drop-shadow-[0_0_6px_rgba(244,121,47,0.42)]"
            : "drop-shadow-[0_1px_1px_rgba(176,65,16,0.14)]",
          className,
        )}
      >
        <defs>
          <linearGradient
            id={gradId}
            x1="152"
            y1="0"
            x2="152"
            y2="231"
            gradientUnits="userSpaceOnUse"
          >
            {isDark ? (
              <>
                <stop offset="0%" stopColor="#ffb067" />
                <stop offset="48%" stopColor="#f4792f" />
                <stop offset="100%" stopColor="#df5819" />
              </>
            ) : (
              <>
                <stop offset="0%" stopColor="#f4792f" />
                <stop offset="52%" stopColor="#d65317" />
                <stop offset="100%" stopColor="#b04110" />
              </>
            )}
          </linearGradient>
        </defs>
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          fill={`url(#${gradId})`}
          d="M152 0L304 230.5L199 177L152 230.5L105 177L0 230.5L152 0ZM152 30.5L48 187.5L110 156.5L152 205.5L194 156.5L256 187.5L152 30.5Z"
        />
      </svg>
    );
  },
);

ASRLogoMark.displayName = "ASRLogoMark";
