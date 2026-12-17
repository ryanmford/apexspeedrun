import React, { useContext } from "react";
import { ThemeContext } from "../../theme-context";
import { cn } from "../../lib/asr-utils";

export const DetailsSkeleton = () => {
  const theme = useContext(ThemeContext) || "dark";
  const isDark = theme === "dark";

  const barBg = isDark ? "bg-white/[0.06]" : "bg-black/[0.06]";
  const barSubtle = isDark ? "bg-white/[0.04]" : "bg-black/[0.04]";
  const surface = isDark
    ? "bg-zinc-950/70 border-white/[0.08] divide-white/[0.06]"
    : "bg-zinc-50/80 border-black/[0.08] divide-black/[0.06]";

  return (
    <div
      aria-busy="true"
      aria-label="Loading details"
      className={cn(
        "flex flex-col w-full min-h-[70vh] asr-fade-in",
        isDark ? "bg-[#030303] text-zinc-100" : "bg-white text-zinc-900",
      )}
    >
      {/* Compact ProfileHeader Skeleton (matches 52px avatar layout) */}
      <div
        className={cn(
          "px-4 pt-4 pb-3.5 flex items-center gap-3.5 border-b",
          isDark ? "border-white/[0.06]" : "border-black/[0.06]",
        )}
      >
        <div
          className={cn(
            "w-[52px] h-[52px] rounded-full shrink-0 animate-pulse",
            barBg,
          )}
        />
        <div className="flex flex-col gap-2 flex-1 min-w-0">
          <div className={cn("h-5 w-44 rounded-lg animate-pulse", barBg)} />
          <div className={cn("h-3 w-28 rounded-md animate-pulse", barSubtle)} />
        </div>
      </div>

      {/* Inspector Body Skeleton */}
      <div className="px-4 py-4 flex flex-col gap-5">
        {/* 4-cell CompactKpiStrip Skeleton */}
        <div
          className={cn(
            "grid grid-cols-4 border rounded-2xl overflow-hidden divide-x",
            surface,
          )}
        >
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="flex flex-col items-center justify-center py-3 px-2 min-h-[58px] gap-1.5"
            >
              <div
                className={cn("h-2.5 w-10 rounded animate-pulse", barSubtle)}
              />
              <div className={cn("h-4 w-12 rounded animate-pulse", barBg)} />
            </div>
          ))}
        </div>

        {/* Segmented Tab Control Skeleton */}
        <div
          className={cn(
            "grid grid-cols-3 gap-1 p-0.5 rounded-xl border",
            isDark
              ? "bg-zinc-900 border-white/[0.08]"
              : "bg-zinc-100 border-black/[0.08]",
          )}
        >
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className={cn(
                "h-9 rounded-[10px] animate-pulse",
                i === 0 ? barBg : "bg-transparent",
              )}
            />
          ))}
        </div>

        {/* Hairline List Rows Skeleton */}
        <div
          className={cn(
            "rounded-2xl border overflow-hidden divide-y",
            surface,
          )}
        >
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="px-3.5 py-3 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div
                  className={cn("w-6 h-4 rounded animate-pulse shrink-0", barSubtle)}
                />
                <div className="flex flex-col gap-1.5 flex-1 min-w-0">
                  <div
                    className={cn("h-3.5 w-36 rounded animate-pulse", barBg)}
                  />
                  <div
                    className={cn("h-2.5 w-24 rounded animate-pulse", barSubtle)}
                  />
                </div>
              </div>
              <div
                className={cn("h-4 w-14 rounded animate-pulse shrink-0", barBg)}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export const HOFSkeleton = ({ theme }: { theme: "light" | "dark" }) => {
  const isDark = theme === "dark";
  const barBg = isDark ? "bg-white/[0.06]" : "bg-black/[0.06]";
  const barSubtle = isDark ? "bg-white/[0.04]" : "bg-black/[0.04]";
  const surface = isDark
    ? "bg-zinc-950/70 border-white/[0.08] divide-white/[0.06]"
    : "bg-white border-black/[0.08] divide-black/[0.06]";

  return (
    <div
      aria-busy="true"
      aria-label="Loading Hall of Fame"
      className="flex flex-col gap-6 pt-3 pb-24 w-full max-w-6xl mx-auto px-3 sm:px-6 asr-fade-in"
    >
      {/* Compact horizontal quick-jump pill skeleton */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-1.5 overflow-hidden py-1">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <div
              key={i}
              className={cn("h-8 w-20 rounded-full animate-pulse shrink-0", barBg)}
            />
          ))}
        </div>
        <div className={cn("h-2.5 w-36 rounded animate-pulse", barSubtle)} />
      </div>

      {/* 2x2 hairline board skeletons */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {[0, 1, 2, 3].map((card) => (
          <div
            key={card}
            className={cn(
              "rounded-2xl border overflow-hidden divide-y",
              surface,
            )}
          >
            <div className="px-4 py-3.5 flex items-center justify-between gap-2">
              <div className="flex flex-col gap-1.5">
                <div className={cn("h-3.5 w-32 rounded animate-pulse", barBg)} />
                <div
                  className={cn("h-2.5 w-20 rounded animate-pulse", barSubtle)}
                />
              </div>
              <div className={cn("h-8 w-24 rounded-xl animate-pulse", barSubtle)} />
            </div>
            {[0, 1, 2, 3, 4].map((row) => (
              <div
                key={row}
                className="px-4 py-3 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <div className={cn("h-4 w-6 rounded animate-pulse", barSubtle)} />
                  <div className={cn("h-3.5 w-32 rounded animate-pulse", barBg)} />
                </div>
                <div className={cn("h-4 w-12 rounded animate-pulse", barBg)} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
};
