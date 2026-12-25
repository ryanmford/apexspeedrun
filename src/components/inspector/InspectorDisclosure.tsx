import React, { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "../../lib/asr-utils";

interface InspectorDisclosureProps {
  title: string;
  subtitle?: string;
  badge?: string | number | null;
  icon?: React.ReactNode;
  theme: "light" | "dark";
  defaultOpen?: boolean;
  children: React.ReactNode;
}

/**
 * Compact progressive-disclosure panel for secondary inspector analytics
 * (activity charts, record progression, etc.) so primary video & leaderboard
 * surfaces remain uncluttered and skip offscreen chart work until expanded.
 */
export const InspectorDisclosure: React.FC<InspectorDisclosureProps> = ({
  title,
  subtitle,
  badge,
  icon,
  theme,
  defaultOpen = false,
  children,
}) => {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const isDark = theme === "dark";

  return (
    <div
      className={cn(
        "w-full rounded-2xl border overflow-hidden transition-colors",
        isDark
          ? "bg-zinc-900/50 border-white/[0.11]"
          : "bg-zinc-100/65 border-black/[0.11]",
      )}
    >
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        aria-expanded={isOpen}
        className="w-full px-3.5 py-2.5 min-h-[48px] flex items-center justify-between gap-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500 cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {icon && (
            <span
              className={cn(
                "w-7 h-7 rounded-lg flex items-center justify-center shrink-0",
                isDark
                  ? "bg-white/[0.06] text-zinc-300"
                  : "bg-black/[0.05] text-zinc-700",
              )}
            >
              {icon}
            </span>
          )}
          <div className="min-w-0 flex flex-col">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-display font-black text-xs uppercase tracking-wider truncate theme-text-base">
                {title}
              </span>
              {badge !== undefined && badge !== null && badge !== "" && (
                <span
                  className={cn(
                    "font-mono tabular-nums text-[10px] font-bold px-1.5 py-0.5 rounded-md shrink-0",
                    isDark
                      ? "bg-white/[0.07] text-zinc-300"
                      : "bg-black/[0.06] text-zinc-600",
                  )}
                >
                  {badge}
                </span>
              )}
            </div>
            {subtitle && (
              <span className="text-[11px] opacity-60 truncate leading-tight mt-0.5">
                {subtitle}
              </span>
            )}
          </div>
        </div>
        {isOpen ? (
          <ChevronUp size={16} className="opacity-55 shrink-0" />
        ) : (
          <ChevronDown size={16} className="opacity-55 shrink-0" />
        )}
      </button>

      {isOpen && (
        <div
          className={cn(
            "px-3.5 pb-3.5 pt-2.5 border-t asr-fade-in",
            isDark ? "border-white/[0.09]" : "border-black/[0.09]",
          )}
        >
          {children}
        </div>
      )}
    </div>
  );
};
