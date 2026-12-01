import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Search,
  X,
  Check,
  Link2,
  ArrowLeftRight,
  Target,
  ChevronRight,
  Map as MapIcon,
  Pin,
  UploadCloud,
} from "lucide-react";
import { useAppStore } from "../../store/useAppStore";
import { useDataStore } from "../../store/useDataStore";
import { fetchPlayerDetail } from "../../hooks/useASRData";
import {
  cn,
  copyTextWithFallback,
  createSlug,
  formatLocation,
  getCombinedFlags,
  normalizeForSearch,
  normalizeName,
} from "../../lib/asr-utils";
import type { ASRDataContext, PlayerProfile, PlayerPerformance } from "../../types";

export interface ASRCompareDrawerProps {
  basePlayer: PlayerProfile & Record<string, unknown>;
  opponentSlug: string; // "open" when picker only, or slug/pKey of opponent
  onSelectOpponent: (slug: string | null) => void;
  onEntityClick: (type: string, data: Record<string, unknown>) => void;
  dataContext: ASRDataContext;
  theme: "light" | "dark";
}

type MatrixTab = "shared" | "onlyBase" | "onlyOpp";

interface CoursePerfSummary {
  name: string;
  time: number;
  lq: number;
  rank: number;
}

interface SharedCourseRow {
  name: string;
  timeA: number;
  timeB: number;
  lqA: number;
  lqB: number;
  delta: number; // timeA - timeB (negative => A is faster)
  winner: "A" | "B" | "TIE";
}

function buildPlayerCourseMap(
  runs: PlayerPerformance[] | undefined,
): Map<string, CoursePerfSummary> {
  const map = new Map<string, CoursePerfSummary>();
  if (!Array.isArray(runs)) return map;

  for (const r of runs) {
    const rawName = String(r?.label || r?.course || "").trim();
    if (!rawName) continue;
    const upper = rawName.toUpperCase();
    const time = Number(r.num ?? r.time ?? 0);
    const lq = Number(r.points ?? r.pts ?? 0);
    const rank = Number(r.rank || 0);
    if (!upper || !Number.isFinite(time) || time <= 0) continue;

    const existing = map.get(upper);
    if (!existing || time < existing.time) {
      map.set(upper, {
        name: rawName,
        time,
        lq: Number.isFinite(lq) ? lq : 0,
        rank,
      });
    }
  }
  return map;
}

export const ASRCompareDrawer = React.memo(
  ({
    basePlayer,
    opponentSlug,
    onSelectOpponent,
    onEntityClick,
    dataContext,
    theme,
  }: ASRCompareDrawerProps) => {
    const navigate = useNavigate();
    const location = useLocation();
    const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);
    const openSubmitModal = useAppStore((s) => s.openSubmitModal);
    const setActiveCourseId = useAppStore((s) => s.setActiveCourseId);
    const setMapFilterMode = useAppStore((s) => s.setMapFilterMode);
    const setPendingMapFocus = useAppStore((s) => s.setPendingMapFocus);
    const playerList_M_AT = useDataStore((s) => s.playerList_M_AT);
    const playerList_F_AT = useDataStore((s) => s.playerList_F_AT);
    const atPerfs = useDataStore((s) => s.atPerfs);
    const setterMet = useDataStore((s) => s.setterMet);
    const cMet = useDataStore((s) => s.cMet);
    const snapshotKind = useDataStore((s) => s.snapshotKind);
    const hydratedPlayers = useDataStore((s) => s.hydratedPlayers);

    const [searchQuery, setSearchQuery] = useState("");
    const [matrixTab, setMatrixTab] = useState<MatrixTab>("shared");
    const [copiedLink, setCopiedLink] = useState(false);

    const resolveCourseCoords = (courseName: string): [number, number] | null => {
      const meta = cMet?.[courseName.toUpperCase()];
      if (!meta) return null;
      if (Array.isArray(meta.parsedCoords) && meta.parsedCoords.length === 2) {
        return [Number(meta.parsedCoords[0]), Number(meta.parsedCoords[1])];
      }
      const m = String(meta.coordinates || "").match(
        /(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/,
      );
      return m ? [parseFloat(m[1]), parseFloat(m[2])] : null;
    };

    const handleOpenCourseOnMap = (courseName: string) => {
      const coords = resolveCourseCoords(courseName);
      if (!coords) return;
      setMapFilterMode("all");
      setActiveCourseId(courseName);
      setPendingMapFocus({ coords, zoom: 14.5 });
      navigate("/courses");
    };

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

    const baseKey = basePlayer.pKey || basePlayer.name;
    const baseRecord = useMemo(() => {
      return (
        allPlayers.find(
          (p) =>
            p.pKey === baseKey ||
            normalizeForSearch(p.name) === normalizeForSearch(basePlayer.name),
        ) || basePlayer
      );
    }, [allPlayers, baseKey, basePlayer]);

    const baseCourseMap = useMemo(
      () => buildPlayerCourseMap(atPerfs?.[baseRecord.pKey]),
      [atPerfs, baseRecord.pKey],
    );

    const opponent = useMemo(() => {
      if (!opponentSlug || opponentSlug === "open") return null;
      const target = opponentSlug.toLowerCase();
      return (
        allPlayers.find(
          (p) =>
            createSlug(p.name) === target ||
            normalizeForSearch(p.name) === normalizeForSearch(target) ||
            String(p.pKey || "").toLowerCase() === target,
        ) || null
      );
    }, [allPlayers, opponentSlug]);

    const pinnedCandidate = useMemo(() => {
      if (!pinnedPlayerKey) return null;
      const found = allPlayers.find((p) => p.pKey === pinnedPlayerKey);
      if (!found || found.pKey === baseRecord.pKey) return null;
      return found;
    }, [allPlayers, baseRecord.pKey, pinnedPlayerKey]);

    const handleSubmitCourseRun = (courseName: string) => {
      const meta = cMet?.[courseName.toUpperCase()];
      openSubmitModal({
        courseName: meta?.name || courseName,
        location: meta ? formatLocation(meta) || undefined : undefined,
      });
    };

    const handleSwapAthletes = () => {
      if (!opponent) return;
      navigate(
        `/players/${createSlug(opponent.name)}?compare=${encodeURIComponent(
          createSlug(baseRecord.name),
        )}`,
        { state: location.state },
      );
    };

    // Auto-hydrate both athletes' performances when comparing during lean directory-snapshot startup
    useEffect(() => {
      if (snapshotKind !== "directory") return;
      const keysToHydrate = [
        baseRecord?.pKey ? normalizeName(baseRecord.pKey) : "",
        opponent?.pKey ? normalizeName(opponent.pKey) : "",
      ].filter((k) => Boolean(k) && !hydratedPlayers[k]);
      keysToHydrate.forEach((k) => {
        void fetchPlayerDetail(k);
      });
    }, [snapshotKind, baseRecord?.pKey, opponent?.pKey, hydratedPlayers]);

    // Suggest 6 closest-LQ peers (favoring same gender & shared courses) when search is empty
    const candidates = useMemo(() => {
      const pool = allPlayers.filter(
        (p) => p.pKey !== baseRecord.pKey && p.name !== baseRecord.name,
      );
      const countShared = (p: PlayerProfile) => {
        const oppCourses = buildPlayerCourseMap(atPerfs?.[p.pKey]);
        let sharedCount = 0;
        baseCourseMap.forEach((_, courseKey) => {
          if (oppCourses.has(courseKey)) sharedCount += 1;
        });
        return sharedCount;
      };

      const q = normalizeForSearch(searchQuery);
      if (q.length >= 1) {
        return pool
          .filter((p) =>
            normalizeForSearch(
              `${p.name} ${p.location || ""} ${p.homeGym || ""}`,
            ).includes(q),
          )
          .sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0))
          .slice(0, 10)
          .map((player) => ({ player, sharedCount: countShared(player) }));
      }

      const baseRating = Number(baseRecord.rating || 0);
      const baseGen = baseRecord.gender;

      return [...pool]
        .filter((p) => (p.courses || 0) >= 3)
        .map((p) => {
          const sharedCount = countShared(p);
          const lqDiff = Math.abs(Number(p.rating || 0) - baseRating);
          const sameGenderBonus = baseGen && p.gender === baseGen ? 0 : 12;
          const sharedBonus = sharedCount > 0 ? -Math.min(sharedCount, 5) * 1.5 : 4;
          return { player: p, sharedCount, score: lqDiff + sameGenderBonus + sharedBonus };
        })
        .sort((a, b) => a.score - b.score)
        .slice(0, 6)
        .map(({ player, sharedCount }) => ({ player, sharedCount }));
    }, [allPlayers, baseRecord, searchQuery, atPerfs, baseCourseMap]);

    const comparison = useMemo(() => {
      if (!opponent) return null;

      const oppCourseMap = buildPlayerCourseMap(atPerfs?.[opponent.pKey]);

      const shared: SharedCourseRow[] = [];
      const onlyBase: CoursePerfSummary[] = [];
      const onlyOpp: CoursePerfSummary[] = [];

      let winsA = 0;
      let winsB = 0;
      let ties = 0;

      baseCourseMap.forEach((aPerf, key) => {
        const bPerf = oppCourseMap.get(key);
        if (bPerf) {
          const delta = Number((aPerf.time - bPerf.time).toFixed(2));
          let winner: "A" | "B" | "TIE" = "TIE";
          if (delta < 0) {
            winner = "A";
            winsA += 1;
          } else if (delta > 0) {
            winner = "B";
            winsB += 1;
          } else {
            ties += 1;
          }
          shared.push({
            name: aPerf.name,
            timeA: aPerf.time,
            timeB: bPerf.time,
            lqA: aPerf.lq,
            lqB: bPerf.lq,
            delta,
            winner,
          });
        } else {
          onlyBase.push(aPerf);
        }
      });

      oppCourseMap.forEach((bPerf, key) => {
        if (!baseCourseMap.has(key)) {
          onlyOpp.push(bPerf);
        }
      });

      shared.sort(
        (a, b) =>
          Math.abs(a.delta) - Math.abs(b.delta) ||
          a.name.localeCompare(b.name),
      );
      onlyBase.sort((a, b) => b.lq - a.lq || a.name.localeCompare(b.name));
      onlyOpp.sort((a, b) => b.lq - a.lq || a.name.localeCompare(b.name));

      const baseLQ = Number(baseRecord.rating || 0);
      const oppLQ = Number(opponent.rating || 0);
      const lqGap = oppLQ - baseLQ;

      const baseCourses = Math.max(
        Number(baseRecord.courses || 0),
        baseCourseMap.size,
      );
      const oppCourses = Math.max(
        Number(opponent.courses || 0),
        oppCourseMap.size,
      );

      const baseWRs = Number(baseRecord.wins || 0);
      const oppWRs = Number(opponent.wins || 0);

      const baseWRPct = baseCourses > 0 ? (baseWRs / baseCourses) * 100 : 0;
      const oppWRPct = oppCourses > 0 ? (oppWRs / oppCourses) * 100 : 0;

      const baseSetter = setterMet?.[baseRecord.pKey] || {
        impact: 0,
        sets: 0,
      };
      const oppSetter = setterMet?.[opponent.pKey] || { impact: 0, sets: 0 };

      const closestLoss =
        shared
          .filter((r) => r.winner === "B")
          .sort((a, b) => a.delta - b.delta)[0] || null;

      const metrics = [
        {
          label: "LQ Rating",
          a: baseLQ,
          b: oppLQ,
          fmt: (v: number) => v.toFixed(2),
        },
        {
          label: "Total Points",
          a: Number(baseRecord.pts || 0),
          b: Number(opponent.pts || 0),
          fmt: (v: number) => v.toFixed(2),
        },
        {
          label: "World Records",
          a: baseWRs,
          b: oppWRs,
          fmt: (v: number) => String(Math.round(v)),
        },
        {
          label: "WR %",
          a: baseWRPct,
          b: oppWRPct,
          fmt: (v: number) => `${v.toFixed(2)}%`,
        },
        {
          label: "Courses",
          a: baseCourses,
          b: oppCourses,
          fmt: (v: number) => String(Math.round(v)),
        },
        {
          label: "Verified Runs",
          a: Number(baseRecord.runs || baseCourseMap.size),
          b: Number(opponent.runs || oppCourseMap.size),
          fmt: (v: number) => String(Math.round(v)),
        },
        {
          label: "Setter Impact",
          a: Number(baseSetter.impact || 0),
          b: Number(oppSetter.impact || 0),
          fmt: (v: number) => String(Math.round(v)),
        },
      ];

      return {
        metrics,
        shared,
        onlyBase,
        onlyOpp,
        winsA,
        winsB,
        ties,
        lqGap,
        closestLoss,
      };
    }, [opponent, baseRecord, baseCourseMap, atPerfs, setterMet]);

    const handleCopyMatchup = async () => {
      const ok = await copyTextWithFallback(window.location.href);
      if (ok) {
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 2000);
      }
    };

    const openCourseInspector = (courseName: string) => {
      const upper = courseName.toUpperCase();
      const courseObj =
        cMet?.[upper] || dataContext?.cMet?.[upper] || { name: courseName };
      onEntityClick(
        "course",
        courseObj as unknown as Record<string, unknown>,
      );
    };

    return (
      <div
        className={cn(
          "border-b px-4 py-5 space-y-4",
          theme === "dark"
            ? "bg-zinc-950/90 border-blue-500/25"
            : "bg-blue-50/40 border-blue-500/20",
        )}
      >
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <ArrowLeftRight size={15} className="text-blue-500 shrink-0" />
            <span className="text-[11px] font-black uppercase tracking-widest text-blue-500 truncate">
              Head-to-Head
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {opponent && (
              <button
                type="button"
                onClick={handleCopyMatchup}
                className={cn(
                  "min-h-[44px] px-3 rounded-xl border text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                  theme === "dark"
                    ? "border-white/12 text-zinc-200 hover:bg-white/8"
                    : "border-black/10 text-zinc-700 hover:bg-black/5",
                )}
              >
                {copiedLink ? (
                  <Check size={12} className="text-emerald-500" />
                ) : (
                  <Link2 size={12} />
                )}
                <span>{copiedLink ? "Copied" : "Copy Link"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onSelectOpponent(null)}
              aria-label="Close head-to-head comparison"
              className={cn(
                "min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                theme === "dark"
                  ? "text-zinc-400 hover:text-white hover:bg-white/10"
                  : "text-zinc-500 hover:text-black hover:bg-black/5",
              )}
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Picker Mode */}
        {!opponent ? (
          <div className="space-y-3">
            {pinnedCandidate && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  onSelectOpponent(createSlug(pinnedCandidate.name));
                }}
                className={cn(
                  "w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-2 text-left transition-colors active:scale-[0.98] outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer",
                  theme === "dark"
                    ? "bg-blue-500/15 border-blue-500/35 text-blue-200 hover:bg-blue-500/22"
                    : "bg-blue-50 border-blue-500/30 text-blue-900 hover:bg-blue-100",
                )}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Pin size={13} className="text-blue-500 fill-blue-500 shrink-0" />
                  <span className="text-xs font-black uppercase tracking-wide truncate">
                    Compare vs {pinnedCandidate.name}
                  </span>
                </span>
                <span className="font-mono text-[11px] font-black tabular-nums text-blue-500 shrink-0">
                  {Number(pinnedCandidate.rating || 0).toFixed(2)} LQ
                </span>
              </button>
            )}
            <div
              className={cn(
                "flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border",
                theme === "dark"
                  ? "bg-zinc-900/90 border-white/10"
                  : "bg-white border-black/10",
              )}
            >
              <Search size={15} className="opacity-50 shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Compare ${baseRecord.name} against...`}
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                className={cn(
                  "w-full bg-transparent outline-none text-[16px] font-medium placeholder:opacity-50",
                  theme === "dark" ? "text-white" : "text-zinc-900",
                )}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear rival search"
                  className="p-1 opacity-60 hover:opacity-100"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="text-[10px] font-black uppercase tracking-widest opacity-50 px-1">
              {searchQuery.trim()
                ? "Matching Athletes"
                : "Closest LQ Rivals"}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-60 overflow-y-auto overscroll-contain">
              {candidates.map(({ player: cand, sharedCount }) => {
                const flag = getCombinedFlags(cand).trim();
                return (
                  <button
                    key={cand.pKey || cand.name}
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      onSelectOpponent(createSlug(cand.name));
                    }}
                    className={cn(
                      "min-h-[44px] px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-left transition-colors active:scale-[0.98] outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                      theme === "dark"
                        ? "bg-zinc-900/60 border-white/8 hover:border-blue-500/50 hover:bg-blue-500/10"
                        : "bg-white border-black/8 hover:border-blue-500/40 hover:bg-blue-50/70",
                    )}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {flag && <span className="text-sm shrink-0">{flag}</span>}
                      <span className="text-xs font-black uppercase truncate">
                        {cand.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {sharedCount > 0 && (
                        <span
                          className={cn(
                            "px-1.5 py-0.5 rounded-md font-mono text-[9px] font-black uppercase tracking-wider",
                            theme === "dark"
                              ? "bg-blue-500/15 text-blue-400"
                              : "bg-blue-50 text-blue-700",
                          )}
                        >
                          {sharedCount} shared
                        </span>
                      )}
                      <span className="font-mono text-[11px] font-black tabular-nums text-blue-500">
                        {Number(cand.rating || 0).toFixed(2)}
                      </span>
                    </div>
                  </button>
                );
              })}
              {candidates.length === 0 && (
                <div className="col-span-full text-center text-xs opacity-55 py-4">
                  No matching athletes found.
                </div>
              )}
            </div>
          </div>
        ) : (
          comparison && (
            <div className="space-y-4">
              {/* Matchup Header */}
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] font-black uppercase tracking-widest text-blue-500">
                    Athlete A
                  </div>
                  <div className="text-xs font-black uppercase truncate mt-0.5">
                    {baseRecord.name}
                  </div>
                </div>

                <div className="flex flex-col items-center justify-center px-1 gap-1">
                  <button
                    type="button"
                    onClick={handleSwapAthletes}
                    title={`Swap to ${opponent.name} vs ${baseRecord.name}`}
                    aria-label={`Swap matchup to ${opponent.name} vs ${baseRecord.name}`}
                    className={cn(
                      "min-w-[44px] min-h-[44px] sm:min-h-[36px] px-2 rounded-xl border inline-flex items-center justify-center gap-1 text-[10px] font-black uppercase tracking-widest transition-colors active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer",
                      theme === "dark"
                        ? "border-white/12 bg-white/[0.04] text-zinc-300 hover:text-white hover:border-blue-500/40"
                        : "border-black/10 bg-white text-zinc-700 hover:text-zinc-950 hover:border-blue-500/40",
                    )}
                  >
                    <ArrowLeftRight size={12} />
                    <span>VS</span>
                  </button>
                  {comparison.shared.length > 0 && (
                    <span className="font-mono text-[10px] font-black tabular-nums">
                      <span className="text-blue-500">{comparison.winsA}</span>
                      <span className="opacity-40">-</span>
                      <span className="text-emerald-500">
                        {comparison.winsB}
                      </span>
                      {comparison.ties > 0 && (
                        <>
                          <span className="opacity-40">-</span>
                          <span className="opacity-70">{comparison.ties}</span>
                        </>
                      )}
                    </span>
                  )}
                </div>

                <div className="min-w-0 text-right">
                  <button
                    type="button"
                    onClick={() => onSelectOpponent("open")}
                    className="text-[10px] font-black uppercase tracking-widest opacity-55 hover:text-blue-500 transition-colors"
                  >
                    Change
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onEntityClick(
                        "player",
                        opponent as unknown as Record<string, unknown>,
                      )
                    }
                    className="block w-full text-right text-xs font-black uppercase truncate mt-0.5 hover:text-blue-500 transition-colors"
                  >
                    {opponent.name}
                  </button>
                </div>
              </div>

              {/* Pass Target / Gap Readout */}
              <div
                className={cn(
                  "p-3 rounded-xl border text-xs leading-relaxed flex items-start gap-2.5",
                  theme === "dark"
                    ? "bg-blue-500/10 border-blue-500/25 text-zinc-200"
                    : "bg-blue-500/8 border-blue-500/20 text-zinc-800",
                )}
              >
                <Target size={15} className="text-blue-500 shrink-0 mt-0.5" />
                <div>
                  {comparison.lqGap <= 0 ? (
                    <>
                      <strong>{baseRecord.name}</strong> leads{" "}
                      <strong>{opponent.name}</strong> by{" "}
                      <span className="font-mono font-black text-emerald-500 tabular-nums">
                        +{Math.abs(comparison.lqGap).toFixed(2)}
                      </span>{" "}
                      LQ.
                      {comparison.shared.length > 0 && (
                        <>
                          {" "}
                          Shared course H2H:{" "}
                          <span className="font-mono font-black tabular-nums">
                            {comparison.winsA}W–{comparison.winsB}L
                            {comparison.ties > 0 ? `–${comparison.ties}T` : ""}
                          </span>
                          .
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      Gap:{" "}
                      <span className="font-mono font-black tabular-nums">
                        -{comparison.lqGap.toFixed(2)}
                      </span>{" "}
                      LQ.{" "}
                      {comparison.closestLoss ? (
                        <>
                          Closest flip:{" "}
                          <button
                            type="button"
                            onClick={() =>
                              openCourseInspector(comparison.closestLoss!.name)
                            }
                            className="font-bold underline decoration-blue-500/50 hover:text-blue-500 transition-colors"
                          >
                            {comparison.closestLoss.name}
                          </button>{" "}
                          (
                          <span className="font-mono font-black text-blue-500 tabular-nums">
                            +{comparison.closestLoss.delta.toFixed(2)}s
                          </span>
                          ).
                        </>
                      ) : comparison.onlyOpp.length > 0 ? (
                        <>
                          {opponent.name} has{" "}
                          <span className="font-mono font-black text-blue-500">
                            {comparison.onlyOpp.length}
                          </span>{" "}
                          courses {baseRecord.name} hasn&apos;t run yet.
                        </>
                      ) : (
                        <>Improve course times to close the gap.</>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Metric Comparison Bars */}
              <div className="space-y-2.5">
                {comparison.metrics.map((m) => {
                  const maxVal = Math.max(m.a, m.b, 1);
                  const pctA = Math.min(100, (m.a / maxVal) * 100);
                  const pctB = Math.min(100, (m.b / maxVal) * 100);
                  const aWins = m.a > m.b;
                  const bWins = m.b > m.a;
                  return (
                    <div key={m.label} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                        <span
                          className={cn(
                            "font-black",
                            aWins ? "text-blue-500" : "opacity-75",
                          )}
                        >
                          {m.fmt(m.a)}
                        </span>
                        <span className="font-sans text-[10px] font-black uppercase tracking-widest opacity-50">
                          {m.label}
                        </span>
                        <span
                          className={cn(
                            "font-black",
                            bWins ? "text-emerald-500" : "opacity-75",
                          )}
                        >
                          {m.fmt(m.b)}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 h-1.5">
                        <div className="bg-current/10 rounded-full overflow-hidden flex justify-end">
                          <div
                            className={cn(
                              "h-full rounded-full transition-all duration-300",
                              aWins
                                ? "bg-blue-500"
                                : "bg-zinc-400 dark:bg-zinc-600",
                            )}
                            style={{ width: `${pctA}%` }}
                          />
                        </div>
                        <div className="bg-current/10 rounded-full overflow-hidden">
                          <div
                            className={cn(
                              "h-full rounded-full transition-all duration-300",
                              bWins
                                ? "bg-emerald-500"
                                : "bg-zinc-400 dark:bg-zinc-600",
                            )}
                            style={{ width: `${pctB}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Shared vs. Exclusive Course Matrix */}
              <div className="pt-2 space-y-2.5">
                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-current/[0.05]">
                  {[
                    {
                      id: "shared" as MatrixTab,
                      label: `Shared (${comparison.shared.length})`,
                    },
                    {
                      id: "onlyBase" as MatrixTab,
                      label: `Only A (${comparison.onlyBase.length})`,
                    },
                    {
                      id: "onlyOpp" as MatrixTab,
                      label: `Only B (${comparison.onlyOpp.length})`,
                    },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setMatrixTab(tab.id)}
                      className={cn(
                        "min-h-[44px] sm:min-h-[38px] py-2 px-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition-colors truncate outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer",
                        matrixTab === tab.id
                          ? theme === "dark"
                            ? "bg-zinc-800 text-white"
                            : "bg-white text-zinc-950 shadow-xs"
                          : "opacity-60 hover:opacity-100",
                      )}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {matrixTab === "shared" ? (
                  comparison.shared.length > 0 ? (
                    <div className="max-h-56 overflow-y-auto overscroll-contain space-y-1 pr-0.5">
                      {comparison.shared.map((row) => {
                        const hasCoords = Boolean(resolveCourseCoords(row.name));
                        return (
                          <div
                            key={row.name}
                            className="flex items-center gap-1"
                          >
                            <button
                              type="button"
                              onClick={() => openCourseInspector(row.name)}
                              className={cn(
                                "flex-1 min-w-0 min-h-[44px] px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-left transition-colors",
                                theme === "dark"
                                  ? "hover:bg-white/6"
                                  : "hover:bg-black/5",
                              )}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={cn(
                                    "w-2 h-2 rounded-full shrink-0",
                                    row.winner === "A"
                                      ? "bg-blue-500"
                                      : row.winner === "B"
                                        ? "bg-emerald-500"
                                        : "bg-zinc-400",
                                  )}
                                />
                                <span className="text-xs font-bold uppercase truncate">
                                  {row.name}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0 font-mono text-[11px] tabular-nums">
                                <span
                                  className={cn(
                                    "font-black",
                                    row.winner === "A"
                                      ? "text-blue-500"
                                      : "opacity-65",
                                  )}
                                >
                                  {row.timeA.toFixed(2)}s
                                </span>
                                <span className="opacity-30">/</span>
                                <span
                                  className={cn(
                                    "font-black",
                                    row.winner === "B"
                                      ? "text-emerald-500"
                                      : "opacity-65",
                                  )}
                                >
                                  {row.timeB.toFixed(2)}s
                                </span>
                                <span
                                  className={cn(
                                    "text-[10px] font-black px-1.5 py-0.5 rounded-md",
                                    row.winner === "A"
                                      ? "bg-blue-500/15 text-blue-500"
                                      : row.winner === "B"
                                        ? "bg-emerald-500/15 text-emerald-500"
                                        : "bg-current/10 opacity-60",
                                  )}
                                >
                                  {row.delta === 0
                                    ? "0.00s"
                                    : `${row.delta > 0 ? "+" : ""}${row.delta.toFixed(2)}s`}
                                </span>
                                <ChevronRight size={13} className="opacity-35" />
                              </div>
                            </button>
                            {row.winner === "B" && (
                              <button
                                type="button"
                                onClick={() => handleSubmitCourseRun(row.name)}
                                aria-label={`Submit a faster run on ${row.name}`}
                                title="Submit Run"
                                className={cn(
                                  "min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] rounded-xl flex items-center justify-center shrink-0 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                                  theme === "dark"
                                    ? "text-blue-400 hover:bg-blue-500/15"
                                    : "text-blue-600 hover:bg-blue-50",
                                )}
                              >
                                <UploadCloud size={14} />
                              </button>
                            )}
                            {hasCoords && (
                              <button
                                type="button"
                                onClick={() => handleOpenCourseOnMap(row.name)}
                                aria-label={`Show ${row.name} on map`}
                                title="View on Map"
                                className={cn(
                                  "min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] rounded-xl flex items-center justify-center shrink-0 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                                  theme === "dark"
                                    ? "text-zinc-400 hover:text-blue-400 hover:bg-blue-500/10"
                                    : "text-zinc-500 hover:text-blue-600 hover:bg-blue-50",
                                )}
                              >
                                <MapIcon size={14} />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-center text-xs opacity-50 py-4">
                      No shared courses logged yet.
                    </div>
                  )
                ) : (
                  (() => {
                    const rows =
                      matrixTab === "onlyBase"
                        ? comparison.onlyBase
                        : comparison.onlyOpp;
                    const dotColor =
                      matrixTab === "onlyBase"
                        ? "bg-blue-500"
                        : "bg-emerald-500";
                    return rows.length > 0 ? (
                      <div className="max-h-56 overflow-y-auto overscroll-contain space-y-1 pr-0.5">
                        {rows.map((row) => {
                          const hasCoords = Boolean(resolveCourseCoords(row.name));
                          return (
                            <div
                              key={row.name}
                              className="flex items-center gap-1"
                            >
                              <button
                                type="button"
                                onClick={() => openCourseInspector(row.name)}
                                className={cn(
                                  "flex-1 min-w-0 min-h-[44px] px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                                  theme === "dark"
                                    ? "hover:bg-white/6"
                                    : "hover:bg-black/5",
                                )}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={cn(
                                      "w-2 h-2 rounded-full shrink-0",
                                      dotColor,
                                    )}
                                  />
                                  <span className="text-xs font-bold uppercase truncate">
                                    {row.name}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 shrink-0 font-mono text-[11px] tabular-nums">
                                  <span className="font-black opacity-80">
                                    {row.time.toFixed(2)}s
                                  </span>
                                  <span className="text-[10px] opacity-55">
                                    {row.lq.toFixed(2)} LQ
                                  </span>
                                  <ChevronRight size={13} className="opacity-35" />
                                </div>
                              </button>
                              {matrixTab === "onlyOpp" && (
                                <button
                                  type="button"
                                  onClick={() => handleSubmitCourseRun(row.name)}
                                  aria-label={`Submit run for ${row.name}`}
                                  title="Submit Run"
                                  className={cn(
                                    "min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] rounded-xl flex items-center justify-center shrink-0 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                                    theme === "dark"
                                      ? "text-blue-400 hover:bg-blue-500/15"
                                      : "text-blue-600 hover:bg-blue-50",
                                  )}
                                >
                                  <UploadCloud size={14} />
                                </button>
                              )}
                              {hasCoords && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenCourseOnMap(row.name)}
                                  aria-label={`Show ${row.name} on map`}
                                  title="View on Map"
                                  className={cn(
                                    "min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] rounded-xl flex items-center justify-center shrink-0 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                                    theme === "dark"
                                      ? "text-zinc-400 hover:text-blue-400 hover:bg-blue-500/10"
                                      : "text-zinc-500 hover:text-blue-600 hover:bg-blue-50",
                                  )}
                                >
                                  <MapIcon size={14} />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-center text-xs opacity-50 py-4">
                        No courses in this bucket.
                      </div>
                    );
                  })()
                )}
              </div>
            </div>
          )
        )}
      </div>
    );
  },
);

export const ASRRivalryDrawer = ASRCompareDrawer;
