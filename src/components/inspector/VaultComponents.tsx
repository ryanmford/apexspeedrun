import React from "react";
import { cn } from "../../lib/asr-utils";

export const TokenChip = React.memo(
  ({
    token,
    onClick,
    theme = "dark",
  }: {
    token: { id?: string; count: number | string; title: string; icon: React.ReactNode };
    onClick?: () => void;
    theme?: "light" | "dark";
  }) => {
    const countNum = Number(token.count) || 0;
    const isInteractive = Boolean(countNum > 0 && onClick);
    const visualCount = Math.min(3, Math.max(0, Math.floor(countNum)));
    const isDark = theme === "dark";

    const containerClass = cn(
      "flex flex-col items-start justify-between p-3.5 rounded-2xl border transition-colors group relative overflow-hidden w-full min-h-[82px] gap-2 text-left",
      isInteractive
        ? isDark
          ? "bg-zinc-950/70 border-white/10 cursor-pointer hover:border-orange-500/45 hover:bg-white/[0.04] active:scale-[0.98] outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
          : "bg-zinc-50 border-black/10 cursor-pointer hover:border-orange-500/45 hover:bg-white active:scale-[0.98] outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
        : countNum > 0
          ? isDark
            ? "bg-zinc-950/70 border-white/[0.08]"
            : "bg-zinc-50/80 border-black/[0.08]"
          : isDark
            ? "bg-transparent opacity-35 grayscale border-white/[0.06]"
            : "bg-transparent opacity-35 grayscale border-black/[0.06]",
    );

    const content = (
      <>
        <div className="w-full flex items-center justify-between gap-2">
          <span className="text-[10px] font-black uppercase tracking-[0.14em] text-zinc-500 truncate">
            {token.title}
          </span>
          <div className="flex items-center shrink-0" aria-hidden="true">
            {visualCount === 0 ? (
              <span className="text-base leading-none opacity-25">{token.icon}</span>
            ) : (
              Array.from({ length: visualCount }).map((_, idx) => (
                <span
                  key={idx}
                  className={cn(
                    "text-base leading-none",
                    idx > 0 && "-ml-1.5",
                  )}
                >
                  {token.icon}
                </span>
              ))
            )}
          </div>
        </div>
        <span
          className={cn(
            "text-xl sm:text-2xl font-black tabular-nums tracking-tight leading-none",
            isDark ? "text-white" : "text-zinc-950",
          )}
        >
          {token.count}
        </span>
      </>
    );

    if (isInteractive) {
      return (
        <button type="button" onClick={onClick} className={containerClass}>
          {content}
        </button>
      );
    }

    return <div className={containerClass}>{content}</div>;
  },
);
