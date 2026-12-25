import React from "react";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { cn } from "../../lib/asr-utils";

interface BioRowProps {
  icon: React.ReactNode;
  label: string;
  value: string;
  href?: string;
  onClick?: () => void;
  theme?: "light" | "dark";
}

export const BioRow = React.memo(
  ({ icon, label, value, href, onClick, theme }: BioRowProps) => {
    const isDark = theme === "dark";
    const isInteractive = Boolean(href || onClick);

    const content = (
      <div
        className={cn(
          "rounded-xl border px-3.5 py-3 min-h-[52px] flex items-center justify-between gap-3 transition-colors group",
          isDark
            ? "bg-zinc-950/70 border-white/[0.08]"
            : "bg-zinc-50/80 border-black/[0.08]",
          isInteractive &&
            (isDark
              ? "hover:border-white/20 hover:bg-white/[0.03]"
              : "hover:border-black/20 hover:bg-zinc-100/80"),
        )}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={cn(
              "shrink-0 transition-colors",
              isDark ? "text-zinc-400" : "text-zinc-500",
              isInteractive && "group-hover:text-orange-500",
            )}
          >
            {icon}
          </div>
          <div className="flex flex-col min-w-0">
            {label && (
              <span className="text-[10px] font-black uppercase tracking-wider text-zinc-500 leading-none mb-1">
                {label}
              </span>
            )}
            <span
              className={cn(
                "text-sm font-black uppercase tracking-tight truncate leading-tight transition-colors",
                isDark ? "text-zinc-100" : "text-zinc-900",
                isInteractive && "group-hover:text-orange-500",
              )}
            >
              {value}
            </span>
          </div>
        </div>
        {href ? (
          <ArrowUpRight
            size={15}
            className={cn(
              "shrink-0 opacity-45 group-hover:opacity-100 group-hover:text-orange-500 transition-[color,opacity] duration-150",
              isDark ? "text-zinc-400" : "text-zinc-500",
            )}
          />
        ) : onClick ? (
          <ChevronRight
            size={15}
            className={cn(
              "shrink-0 opacity-45 group-hover:opacity-100 group-hover:text-orange-500 transition-[color,opacity] duration-150",
              isDark ? "text-zinc-400" : "text-zinc-500",
            )}
          />
        ) : null}
      </div>
    );

    if (href) {
      return (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onClick}
          className="block h-full transition-transform active:scale-[0.99] outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-xl"
        >
          {content}
        </a>
      );
    }

    if (onClick) {
      return (
        <button
          type="button"
          onClick={onClick}
          className="block w-full text-left h-full transition-transform active:scale-[0.99] outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-xl cursor-pointer"
        >
          {content}
        </button>
      );
    }

    return content;
  },
);
