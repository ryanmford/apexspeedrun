import React, { useMemo, useState } from "react";
import { ArrowRight, ChevronUp, Pin, Plus, Search, X } from "lucide-react";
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
const HOME_PIN_COLLAPSED_KEY = "asr_home_pin_prompt_collapsed_v1";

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

function getInitialHomeCollapsed(): boolean {
  try {
    return (
      typeof localStorage !== "undefined" &&
      localStorage.getItem(HOME_PIN_COLLAPSED_KEY) === "1"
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
    const setIsSubmitModalOpen = useAppStore((s) => s.setIsSubmitModalOpen);
    const isLoading = useDataStore((s) => s.isLoading);
    const kpiStats = useDataStore((s) => s.kpiStats);
    const playerList_M_AT = useDataStore((s) => s.playerList_M_AT);
    const playerList_F_AT = useDataStore((s) => s.playerList_F_AT);
    const [dismissed, setDismissed] = useState<boolean>(getInitialDismissed);
    const [isHomeCollapsed, setIsHomeCollapsed] = useState<boolean>(
      getInitialHomeCollapsed,
    );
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

    const totalPlayerCount = Number(kpiStats?.players || allPlayers.length || 0);

    const topAthlete = useMemo(() => {
      if (allPlayers.length === 0) return null;
      return [...allPlayers].sort((a, b) => (b.rating || 0) - (a.rating || 0))[0] || allPlayers[0];
    }, [allPlayers]);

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

    if (
      pinnedPlayerKey ||
      (compact && (isLoading || dismissed || allPlayers.length === 0))
    ) {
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

    const handleToggleHomeCollapsed = (next: boolean) => {
      setIsHomeCollapsed(next);
      try {
        if (next) {
          localStorage.setItem(HOME_PIN_COLLAPSED_KEY, "1");
        } else {
          localStorage.removeItem(HOME_PIN_COLLAPSED_KEY);
        }
      } catch {
        // Ignore storage errors
      }
    };

    const handlePin = (p: PlayerProfile) => {
      const key = p.pKey || normalizeName(p.name);
      if (!key) return;
      setPinnedPlayerKey(key, p.gender === "F" ? "F" : "M");
      setQuery("");
    };

    if (!compact && isHomeCollapsed) {
      return (
        <div
          className={cn(
            "w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-2xl border transition-colors",
            isDark
              ? "bg-[#0a0a0c] border-white/[0.12] text-zinc-200"
              : "bg-white border-black/[0.12] text-zinc-800",
          )}
        >
          <button
            type="button"
            onClick={() => handleToggleHomeCollapsed(false)}
            className={cn(
              "flex-1 min-w-0 flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] text-left text-[10px] font-black uppercase tracking-widest hover:underline cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded",
              isDark ? "text-orange-400" : "text-orange-700",
            )}
          >
            <Pin size={12} className="shrink-0" />
            <span className="truncate">PIN YOUR PROFILE</span>
          </button>
          <button
            type="button"
            onClick={() => setIsSubmitModalOpen(true)}
            className="min-h-[44px] sm:min-h-[34px] px-3 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 shrink-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap"
          >
            <Plus size={12} strokeWidth={2.5} />
            <span>Submit 1st Run</span>
          </button>
        </div>
      );
    }

    if (compact && !isExpanded) {
      return (
        <div
          className={cn(
            "flex items-center justify-between gap-2 px-3 py-1 rounded-xl border",
            isDark
              ? "bg-zinc-900/70 border-orange-500/20 text-zinc-200"
              : "bg-orange-50/70 border-orange-500/20 text-zinc-800",
          )}
        >
          <button
            type="button"
            onClick={() => setIsExpanded(true)}
            className={cn(
              "flex-1 min-w-0 flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] text-left text-[11px] font-black uppercase tracking-wider hover:underline cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded",
              isDark ? "text-orange-400" : "text-orange-700",
            )}
          >
            <Pin size={12} className="shrink-0" />
            <span className="truncate">Pin Player — Unlock LQ Boosts &amp; H2H</span>
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Dismiss pin player prompt"
            className={cn(
              "min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] -mr-1.5 sm:mr-0 rounded-lg flex items-center justify-center shrink-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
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

    const isDirectoryHydrating = isLoading && allPlayers.length === 0;
    const trimmedQuery = query.trim();
    const showZeroMatchGuidance =
      !isDirectoryHydrating && trimmedQuery.length >= 2 && matches.length === 0;

    return (
      <section
        aria-label="Pin your player profile"
        className={cn("w-full", compact && "mt-1")}
      >
        <div
          className={cn(
            "relative rounded-2xl border transition-colors",
            compact ? "p-3" : "p-4 sm:p-5",
            isDark
              ? "bg-[#0a0a0c] border-white/[0.12]"
              : "bg-white border-black/[0.12]",
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div
                className={cn(
                  "flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest",
                  isDark ? "text-orange-400" : "text-orange-700",
                )}
              >
                <Pin size={12} className="shrink-0" />
                <span>PIN YOUR PROFILE</span>
              </div>
              <p
                className={cn(
                  "mt-1 text-xs font-medium leading-relaxed",
                  isDark ? "text-zinc-300" : "text-zinc-600",
                )}
              >
                Unlock personalized training tools, tips, and head-to-head matchups.
              </p>
            </div>
            {compact ? (
              <button
                type="button"
                onClick={handleDismiss}
                aria-label="Dismiss pin player prompt"
                className={cn(
                  "min-w-[44px] min-h-[44px] -mt-1.5 -mr-1.5 rounded-xl flex items-center justify-center shrink-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isDark
                    ? "text-zinc-500 hover:text-white hover:bg-white/10"
                    : "text-zinc-400 hover:text-zinc-900 hover:bg-black/5",
                )}
              >
                <X size={15} />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleToggleHomeCollapsed(true)}
                aria-label="Minimize pin profile card"
                title="Minimize"
                className={cn(
                  "min-w-[44px] min-h-[44px] -mt-1.5 -mr-1.5 rounded-xl flex items-center justify-center shrink-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isDark
                    ? "text-zinc-500 hover:text-white hover:bg-white/10"
                    : "text-zinc-400 hover:text-zinc-900 hover:bg-black/5",
                )}
              >
                <ChevronUp size={15} />
              </button>
            )}
          </div>

          <div className="mt-3 relative">
            <div
              className={cn(
                "flex items-center gap-2.5 px-3.5 min-h-[44px] rounded-xl border transition-colors focus-within:border-orange-500/60",
                isDark
                  ? "bg-zinc-900/90 border-white/[0.14]"
                  : "bg-zinc-100/70 border-black/[0.12]",
              )}
            >
              <Search
                size={15}
                className={cn(
                  "shrink-0",
                  isDark ? "text-orange-400" : "text-orange-600",
                )}
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && matches[0]) {
                    e.preventDefault();
                    handlePin(matches[0]);
                  }
                }}
                placeholder={
                  totalPlayerCount > 0
                    ? `search ${totalPlayerCount.toLocaleString()} players...`
                    : "search players..."
                }
                aria-label="Search player to pin"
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
                  aria-label="Clear player search"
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
                    ? "bg-zinc-950 border-white/[0.12] divide-white/[0.08]"
                    : "bg-white border-black/[0.12] divide-black/[0.08]",
                )}
              >
                {matches.map((p) => {
                  const flag = getCombinedFlags(p).trim();
                  const normKey = normalizeName(p.pKey || p.name);
                  return (
                    <button
                      key={p.pKey || p.name}
                      type="button"
                      onClick={() => handlePin(p)}
                      onMouseEnter={() => prefetchPlayerDetail(normKey)}
                      onMouseLeave={() => cancelPrefetchPlayerDetail(normKey)}
                      onFocus={() => prefetchPlayerDetail(normKey)}
                      aria-label={`Pin ${p.name}`}
                      className={cn(
                        "group w-full text-left flex items-center justify-between gap-2 px-3 py-2 min-h-[52px] transition-colors active:scale-[0.99] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500",
                        isDark ? "hover:bg-white/[0.05]" : "hover:bg-black/[0.03]",
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {flag && <span className="text-xs shrink-0">{flag}</span>}
                          <span
                            className={cn(
                              "text-xs font-black uppercase tracking-tight truncate group-hover:text-orange-600 dark:group-hover:text-orange-400 transition-colors",
                              isDark ? "text-zinc-100" : "text-zinc-900",
                            )}
                          >
                            {p.name}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono tabular-nums opacity-65">
                          {(p.rating || 0).toFixed(2)} LQ · {p.courses || 0} courses
                        </div>
                      </div>
                      <span
                        aria-hidden="true"
                        className="min-h-[36px] sm:min-h-[34px] px-3 rounded-xl bg-orange-600 group-hover:bg-orange-500 text-white text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 shrink-0 transition-colors"
                      >
                        <Pin size={12} />
                        <span>Pin</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {isDirectoryHydrating && trimmedQuery.length >= 2 && (
              <div
                className={cn(
                  "mt-2 rounded-xl border px-3.5 py-3 text-xs font-medium animate-pulse",
                  isDark
                    ? "bg-zinc-900/60 border-white/[0.08] text-zinc-400"
                    : "bg-zinc-50 border-black/[0.08] text-zinc-600",
                )}
              >
                Syncing verified player directory…
              </div>
            )}

            {showZeroMatchGuidance && (
              <div
                className={cn(
                  "mt-2 rounded-xl border p-3 space-y-2.5",
                  isDark
                    ? "bg-zinc-900/60 border-white/[0.08]"
                    : "bg-zinc-50 border-black/[0.08]",
                )}
              >
                <p
                  className={cn(
                    "text-xs leading-snug",
                    isDark ? "text-zinc-300" : "text-zinc-700",
                  )}
                >
                  No verified profile for &ldquo;{query.trim()}&rdquo; yet. Profiles
                  are created automatically after your first verified run.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsSubmitModalOpen(true)}
                    className="min-h-[44px] px-3.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-[11px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap"
                  >
                    <Plus size={14} strokeWidth={2.5} />
                    <span>Submit First Run</span>
                    <ArrowRight size={12} strokeWidth={2.5} className="shrink-0" />
                  </button>
                  {topAthlete && (
                    <button
                      type="button"
                      onClick={() => handlePin(topAthlete)}
                      className={cn(
                        "min-h-[44px] px-3.5 rounded-xl border text-[11px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
                        isDark
                          ? "bg-zinc-950 border-white/[0.1] text-zinc-200 hover:bg-zinc-800"
                          : "bg-white border-black/[0.1] text-zinc-800 hover:bg-zinc-100",
                      )}
                    >
                      <Pin
                        size={12}
                        className={isDark ? "text-orange-400" : "text-orange-600"}
                      />
                      <span>Pin #{1} {topAthlete.name}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    );
  },
);
