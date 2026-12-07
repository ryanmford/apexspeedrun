import React, { useMemo, useState } from "react";
import { Pin, Search, X } from "lucide-react";
import { useAppStore } from "../../../store/useAppStore";
import { useDataStore } from "../../../store/useDataStore";
import {
  prefetchPlayerDetail,
  cancelPrefetchPlayerDetail,
} from "../../../hooks/useASRData";
import {
  cn,
  getCombinedFlags,
  normalizeForSearch,
  normalizeName,
  rankSearchMatch,
} from "../../../lib/asr-utils";
import type { PlayerProfile } from "../../../types";

const PIN_PROMPT_DISMISSED_KEY = "asr_pin_prompt_dismissed_v1";

function getInitialDismissed(): boolean {
  try {
    return (
      typeof localStorage !== "undefined" &&
      localStorage.getItem(PIN_PROMPT_DISMISSED_KEY) === "1"
    );
  } catch {
    return false;
  }
}

export const HomePinPromptCard = React.memo(
  ({
    theme,
    compact = false,
  }: {
    theme: "light" | "dark";
    compact?: boolean;
  }) => {
    const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);
    const setPinnedPlayerKey = useAppStore((s) => s.setPinnedPlayerKey);
    const isLoading = useDataStore((s) => s.isLoading);
    const playerList_M_AT = useDataStore((s) => s.playerList_M_AT);
    const playerList_F_AT = useDataStore((s) => s.playerList_F_AT);
    const [dismissed, setDismissed] = useState<boolean>(getInitialDismissed);
    const [isExpanded, setIsExpanded] = useState<boolean>(!compact);
    const [query, setQuery] = useState("");
    const isDark = theme === "dark";

    const allPlayers = useMemo(() => {
      const seen = new Set<string>();
      const out: PlayerProfile[] = [];
      for (const p of [...(playerList_M_AT || []), ...(playerList_F_AT || [])]) {
        if (!p || p.isDivider) continue;
        const key = p.pKey || p.name;
        if (key && !seen.has(key)) {
          seen.add(key);
          out.push(p);
        }
      }
      return out;
    }, [playerList_M_AT, playerList_F_AT]);

    const matches = useMemo(() => {
      const term = normalizeForSearch(query.trim());
      if (!term) return [];
      const tokens = term.split(/[\s,]+/).filter(Boolean);
      if (tokens.length === 0) return [];
      return allPlayers
        .filter((p) => {
          const hay =
            p.searchKey ||
            normalizeForSearch(`${p.name} ${p.countryName || ""} ${p.location || ""}`);
          return tokens.every((t) => hay.includes(t));
        })
        .sort((a, b) => {
          const ra = rankSearchMatch(term, a.name, a.searchKey);
          const rb = rankSearchMatch(term, b.name, b.searchKey);
          if (rb !== ra) return rb - ra;
          return (b.rating || 0) - (a.rating || 0);
        })
        .slice(0, 5);
    }, [allPlayers, query]);

    if (pinnedPlayerKey || isLoading || dismissed || allPlayers.length === 0) {
      return null;
    }

    const handleDismiss = () => {
      setDismissed(true);
      try {
        localStorage.setItem(PIN_PROMPT_DISMISSED_KEY, "1");
      } catch {
        // Ignore storage errors
      }
    };

    const handlePin = (p: PlayerProfile) => {
      const key = p.pKey || normalizeName(p.name);
      if (!key) return;
      setPinnedPlayerKey(key);
      setQuery("");
    };

    if (compact && !isExpanded) {
      return (
        <div
          className={cn(
            "flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl border",
            isDark
              ? "bg-zinc-900/70 border-orange-500/20 text-zinc-200"
              : "bg-orange-50/70 border-orange-500/20 text-zinc-800",
          )}
        >
          <button
            type="button"
            onClick={() => setIsExpanded(true)}
            className="flex items-center gap-1.5 min-h-[36px] text-left text-[11px] font-black uppercase tracking-wider text-orange-500 hover:underline cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded"
          >
            <Pin size={12} className="shrink-0" />
            <span>Pin Your Profile — Unlock LQ Boosts &amp; H2H</span>
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Dismiss pin athlete prompt"
            className={cn(
              "min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center shrink-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
              isDark
                ? "text-zinc-500 hover:text-white hover:bg-white/10"
                : "text-zinc-400 hover:text-zinc-900 hover:bg-black/5",
            )}
          >
            <X size={13} />
          </button>
        </div>
      );
    }

    return (
      <section
        aria-label="Pin your athlete profile"
        className={cn(
          "w-full",
          compact ? "mt-1" : "max-w-4xl mx-auto mt-3 mb-1 px-1",
        )}
      >
        <div
          className={cn(
            "relative rounded-2xl border transition-colors",
            compact ? "p-3" : "p-4 sm:p-5",
            isDark
              ? "bg-zinc-950/80 border-white/[0.08]"
              : "bg-white border-black/[0.08]",
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-orange-500">
                <Pin size={12} className="shrink-0" />
                <span>Track Your LQ &amp; Unrun Courses</span>
              </div>
              <p
                className={cn(
                  "mt-1 text-xs font-medium leading-relaxed",
                  isDark ? "text-zinc-300" : "text-zinc-600",
                )}
              >
                Pin any athlete to unlock personalized LQ boost targets, unrun map
                filters, and instant 1-tap head-to-head matchups.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Dismiss pin athlete prompt"
              className={cn(
                "min-w-[44px] min-h-[44px] -mt-1.5 -mr-1.5 rounded-xl flex items-center justify-center shrink-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                isDark
                  ? "text-zinc-500 hover:text-white hover:bg-white/10"
                  : "text-zinc-400 hover:text-zinc-900 hover:bg-black/5",
              )}
            >
              <X size={15} />
            </button>
          </div>

          <div className="mt-3 relative">
            <div
              className={cn(
                "flex items-center gap-2.5 px-3.5 min-h-[44px] rounded-xl border transition-colors focus-within:border-orange-500/60",
                isDark
                  ? "bg-zinc-900/90 border-white/[0.1]"
                  : "bg-zinc-50 border-black/[0.1]",
              )}
            >
              <Search size={15} className="text-orange-500 shrink-0" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Type your name to pin your profile..."
                aria-label="Search athlete to pin"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                className={cn(
                  "flex-1 min-w-0 bg-transparent outline-none text-[16px] font-medium placeholder:opacity-50",
                  isDark ? "text-white" : "text-zinc-900",
                )}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear athlete search"
                  className={cn(
                    "min-w-[44px] min-h-[44px] -mr-2 rounded-lg flex items-center justify-center cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                    isDark ? "text-zinc-400 hover:text-white" : "text-zinc-500 hover:text-black",
                  )}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {matches.length > 0 && (
              <div
                className={cn(
                  "mt-2 rounded-xl border overflow-hidden divide-y",
                  isDark
                    ? "bg-zinc-950 border-white/[0.08] divide-white/[0.06]"
                    : "bg-white border-black/[0.08] divide-black/[0.06]",
                )}
              >
                {matches.map((p) => {
                  const flag = getCombinedFlags(p).trim();
                  const normKey = normalizeName(p.pKey || p.name);
                  return (
                    <div
                      key={p.pKey || p.name}
                      onMouseEnter={() => prefetchPlayerDetail(normKey)}
                      onMouseLeave={() => cancelPrefetchPlayerDetail(normKey)}
                      className={cn(
                        "flex items-center justify-between gap-2 px-3 py-1.5",
                        isDark ? "hover:bg-white/[0.04]" : "hover:bg-black/[0.02]",
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {flag && <span className="text-xs shrink-0">{flag}</span>}
                          <span className="text-xs font-black uppercase tracking-tight truncate">
                            {p.name}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono tabular-nums opacity-65">
                          {(p.rating || 0).toFixed(2)} LQ · {p.courses || 0} Courses
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handlePin(p)}
                        className="min-h-[44px] sm:min-h-[34px] px-3 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                      >
                        <Pin size={12} />
                        <span>Pin</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>
    );
  },
);
