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
}

export const SetterDisplay = React.memo(
  ({ text, dataContext, onSetterClick, theme, isLead }: SetterDisplayProps) => {
    if (!text) return null;
    const rawNames = splitNameList(text);
    if (rawNames.length === 0) return null;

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
      <div className="flex flex-col gap-2.5 mt-1 relative w-full">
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
                "group flex items-center justify-between gap-3 px-3.5 py-2.5 min-h-[52px] rounded-2xl border transition-all text-left w-full outline-none hover:scale-[1.01] active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2",
                theme === "dark"
                  ? "bg-zinc-900/60 border-zinc-800 hover:bg-zinc-800/80 focus-visible:ring-offset-[#050505]"
                  : "bg-white border-zinc-200 hover:bg-zinc-50 shadow-xs focus-visible:ring-offset-white",
              )}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl overflow-hidden shrink-0">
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
                        theme === "dark"
                          ? "text-zinc-100 group-hover:text-white"
                          : "text-zinc-900 group-hover:text-black",
                      )}
                    >
                      {name}
                    </span>
                    {hasBadge && (
                      <span className="inline-flex items-center justify-center bg-red-600 text-white rounded-[4px] px-1.5 py-[1px] min-w-[20px] shadow-[0_0_8px_rgba(220,38,38,0.3)] leading-none border border-red-500/50 font-black text-[10px] shrink-0">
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
                  "text-[9px] font-black uppercase tracking-widest shrink-0 opacity-50 group-hover:opacity-100 group-hover:text-blue-500 transition-all",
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
