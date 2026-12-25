import React from "react";
import {
  cn,
  normalizeName,
  getSetterLevel,
  splitNameList,
} from "../../lib/asr-utils";
import { FallbackAvatar } from "../common/FallbackAvatar";
import type { ASRDataContext } from "../../types";

export interface SetterDisplayProps {
  text: string;
  dataContext: ASRDataContext;
  onSetterClick?: (type: string, data: Record<string, unknown>) => void;
  theme: "light" | "dark";
  isLead?: boolean;
  flat?: boolean;
}

export const SetterDisplay = React.memo(
  ({
    text,
    dataContext,
    onSetterClick,
    theme,
    isLead,
    flat = false,
  }: SetterDisplayProps) => {
    if (!text) return null;
    const rawNames = splitNameList(text);
    if (rawNames.length === 0) return null;

    const isDark = theme === "dark";

    const names = [...rawNames].sort((a, b) => {
      const aKey = normalizeName(a);
      const bKey = normalizeName(b);

      const aImpact = dataContext?.setterMet?.[aKey]?.impact || 0;
      const bImpact = dataContext?.setterMet?.[bKey]?.impact || 0;

      const aSets = dataContext?.setterMet?.[aKey]?.sets || 0;
      const bSets = dataContext?.setterMet?.[bKey]?.sets || 0;

      const aLevel = Number(getSetterLevel(aImpact, aSets) || 0);
      const bLevel = Number(getSetterLevel(bImpact, bSets) || 0);

      if (aLevel !== bLevel) return bLevel - aLevel;
      return bImpact - aImpact;
    });

    return (
      <div
        className={cn(
          "flex flex-col relative w-full",
          flat
            ? cn(
                "divide-y",
                isDark ? "divide-white/[0.06]" : "divide-black/[0.06]",
              )
            : "gap-2.5 mt-1",
        )}
      >
        {names.map((name, i) => {
          const pKey = normalizeName(name);
          const setterProfile = dataContext?.setterMet?.[pKey];
          const pImpact = setterProfile?.impact || 0;
          const pSets = setterProfile?.sets || 0;
          const certLevel = getSetterLevel(pImpact, pSets);
          const hasBadge = Boolean(certLevel);

          return (
            <button
              key={`${name}-${i}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSetterClick?.("setter", { name });
              }}
              className={cn(
                "group flex items-center justify-between gap-3 text-left w-full outline-none cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-orange-500",
                flat
                  ? cn(
                      "px-3.5 py-2.5 min-h-[50px] focus-visible:ring-inset",
                      isDark
                        ? "hover:bg-white/[0.04]"
                        : "hover:bg-black/[0.03]",
                    )
                  : cn(
                      "px-3.5 py-2.5 min-h-[52px] rounded-2xl border focus-visible:ring-offset-2",
                      isDark
                        ? "bg-zinc-950/70 border-white/[0.08] hover:bg-white/[0.04] focus-visible:ring-offset-[#050505]"
                        : "bg-zinc-50/80 border-black/[0.08] hover:bg-zinc-100/80 focus-visible:ring-offset-white",
                    ),
              )}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={cn(
                    "overflow-hidden shrink-0",
                    flat ? "w-8 h-8 rounded-full" : "w-9 h-9 rounded-xl",
                  )}
                >
                  <FallbackAvatar
                    name={name}
                    sizeCls="text-xs"
                    className={cn(isLead ? "opacity-100" : "opacity-80")}
                  />
                </div>
                <div className="flex flex-col min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={cn(
                        "font-black text-sm uppercase tracking-tight truncate",
                        isDark
                          ? "text-zinc-100 group-hover:text-white"
                          : "text-zinc-900 group-hover:text-black",
                      )}
                    >
                      {name}
                    </span>
                    {hasBadge && (
                      <span className="inline-flex items-center justify-center bg-red-600 text-white rounded-[4px] px-1.5 py-[1px] min-w-[20px] leading-none font-black text-[10px] shrink-0">
                        {certLevel}
                      </span>
                    )}
                  </div>
                  {(pSets > 0 || pImpact > 0) && (
                    <span className="text-[10px] font-mono tabular-nums uppercase tracking-wider opacity-55">
                      {pSets} {pSets === 1 ? "SET" : "SETS"}
                      {pImpact > 0 ? ` · ${pImpact} RUNS` : ""}
                    </span>
                  )}
                </div>
              </div>
              <span
                className={cn(
                  "text-[10px] font-black uppercase tracking-widest shrink-0 opacity-50 group-hover:opacity-100 group-hover:text-orange-500 transition-[color,opacity] duration-150",
                  isDark ? "text-zinc-400" : "text-zinc-500",
                )}
              >
                {isLead ? "LEAD" : "ASSIST"}
              </span>
            </button>
          );
        })}
      </div>
    );
  },
);
