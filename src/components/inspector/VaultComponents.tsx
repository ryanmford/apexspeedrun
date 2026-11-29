import React from "react";
import { cn } from "../../lib/asr-utils";

export const TokenChip = React.memo(
  ({
    token,
    onClick,
    theme = "dark",
  }: {
    token: { count: number | string; title: string; icon: React.ReactNode };
    onClick?: () => void;
    theme?: "light" | "dark";
  }) => {
    const countNum = Number(token.count) || 0;
    const maxVisual = Math.floor(countNum);
    const visuals = Array.from({ length: maxVisual });

    return (
      <button
        type="button"
        onClick={Number(token.count) > 0 ? onClick : undefined}
        className={cn(
          "flex flex-row items-center justify-between p-4 px-5 rounded-3xl border transition-all group relative outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 overflow-hidden w-full min-h-[72px] gap-4",
          "theme-focus",
          Number(token.count) > 0 && onClick
            ? theme === "dark"
              ? "bg-white/5 border-white/10 shadow-md cursor-pointer hover:border-blue-500/50 hover:bg-white/10 active:scale-95"
              : "bg-black/5 border-black/10 shadow-sm cursor-pointer hover:border-blue-500/50 hover:bg-black/10 active:scale-95"
            : Number(token.count) > 0
              ? theme === "dark"
                ? "bg-white/5 border-white/10 shadow-md cursor-default"
                : "bg-black/5 border-black/10 shadow-sm cursor-default"
              : theme === "dark"
                ? "bg-transparent opacity-30 grayscale border-zinc-800 cursor-default"
                : "bg-transparent opacity-30 grayscale border-slate-200 cursor-default",
        )}
      >
        <div className="flex flex-col items-start min-w-[60px] shrink-0 z-10">
          <span
            className={cn(
              "text-2xl font-black tabular-nums tracking-tighter leading-none",
              "theme-text-base",
            )}
          >
            {token.count}
          </span>
          <span
            className={cn(
              "text-[9px] font-black uppercase tracking-widest mt-1",
              "theme-text-faint",
            )}
          >
            {token.title}
          </span>
        </div>

        <div
          className={cn(
            "flex-1 flex flex-col items-end gap-1 z-10 transition-transform text-2xl justify-center",
            Number(token.count) > 0 && onClick
              ? "group-hover:scale-[1.02]"
              : "",
          )}
        >
          {maxVisual === 0 ? (
            <div className="text-2xl opacity-20 drop-shadow-none">
              {token.icon}
            </div>
          ) : (
            Array.from({ length: Math.ceil(maxVisual / 10) }).map(
              (_, rIndex) => (
                <div key={rIndex} className="flex items-center justify-end">
                  {visuals
                    .slice(rIndex * 10, rIndex * 10 + 10)
                    .map((_, cIndex) => {
                      const i = rIndex * 10 + cIndex;
                      return (
                        <div
                          key={i}
                          className="text-xl leading-none -ml-1 drop-shadow-md"
                          style={{ zIndex: i }}
                        >
                          {token.icon}
                        </div>
                      );
                    })}
                </div>
              ),
            )
          )}
        </div>
      </button>
    );
  },
);
