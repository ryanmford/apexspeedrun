import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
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
  Plus,
  Share,
  Loader2,
} from "lucide-react";
import { useAppStore } from "../../store/useAppStore";
import { useDataStore } from "../../store/useDataStore";
import {
  fetchPlayerDetail,
  promoteToFullSnapshot,
} from "../../hooks/useASRData";
import {
  ACTIVE_SEASON_LABEL,
  cn,
  createSlug,
  formatLocation,
  getCombinedFlags,
  isQualifiedAthlete,
  normalizeDivisionParam,
  normalizeForSearch,
  normalizeName,
  rankSearchMatch,
} from "../../lib/asr-utils";
import { useShareAction } from "../../hooks/useShareAction";
import { isInsideStatPopout } from "../common/ASRPrimitives";
import {
  InspectorSegmentedControl,
  SeasonSegmentedControl,
  StatHintPopout,
} from "./InspectorComponents";
import { STAT_DEFINITIONS } from "../../lib/stat-definitions";
import { ASREmptyState } from "../common/ASREmptyState";
import { ModalStoryActionContext } from "../common/ASRBaseModal";
import { shareOrDownloadRivalryStoryCard } from "../../lib/asr-story-card";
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

interface ExclusiveCourseRow extends CoursePerfSummary {
  hasCoords: boolean;
}

interface SharedCourseRow {
  name: string;
  timeA: number;
  timeB: number;
  lqA: number;
  lqB: number;
  delta: number; // timeA - timeB (negative => A is faster)
  winner: "A" | "B" | "TIE";
  hasCoords: boolean;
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
    const [searchParams, setSearchParams] = useSearchParams();
    const setModalStoryAction = React.useContext(ModalStoryActionContext);
    const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);
    const openSubmitModal = useAppStore((s) => s.openSubmitModal);
    const setActiveCourseId = useAppStore((s) => s.setActiveCourseId);
    const setMapFilterMode = useAppStore((s) => s.setMapFilterMode);
    const setPendingMapFocus = useAppStore((s) => s.setPendingMapFocus);
    const playerList_M_AT = useDataStore((s) => s.playerList_M_AT);
    const playerList_F_AT = useDataStore((s) => s.playerList_F_AT);
    const playerList_M_2026 = useDataStore((s) => s.playerList_M_2026);
    const playerList_F_2026 = useDataStore((s) => s.playerList_F_2026);
    const atPerfs = useDataStore((s) => s.atPerfs);
    const season26Perfs = useDataStore((s) => s.season26Perfs);
    const [pinnedMetricHint, setPinnedMetricHint] = useState<string | null>(null);
    const [hoveredMetricHint, setHoveredMetricHint] = useState<string | null>(null);
    const metricsRootRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
      if (!pinnedMetricHint) return;
      const onDown = (e: PointerEvent) => {
        if (isInsideStatPopout(e.target)) return;
        if (
          metricsRootRef.current &&
          !metricsRootRef.current.contains(e.target as Node)
        ) {
          setPinnedMetricHint(null);
        }
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setPinnedMetricHint(null);
          setHoveredMetricHint(null);
        }
      };
      document.addEventListener("pointerdown", onDown);
      window.addEventListener("keydown", onKey, true);
      return () => {
        document.removeEventListener("pointerdown", onDown);
        window.removeEventListener("keydown", onKey, true);
      };
    }, [pinnedMetricHint]);
    const setterMet = useDataStore((s) => s.setterMet);
    const cMet = useDataStore((s) => s.cMet);
    const snapshotKind = useDataStore((s) => s.snapshotKind);
    const hydratedPlayers = useDataStore((s) => s.hydratedPlayers);

    const rawEventType =
      searchParams.get("eventType") || searchParams.get("mode");
    const h2hMode: "all-time" | "2026" = normalizeDivisionParam(rawEventType);

    const handleSetH2hMode = useCallback(
      (nextMode: "all-time" | "2026") => {
        React.startTransition(() => {
          setSearchParams(
            (prev) => {
              const next = new URLSearchParams(prev);
              if (nextMode === "2026") {
                next.set("eventType", "2026");
              } else {
                next.delete("eventType");
              }
              const prevMode = next.get("mode");
              if (
                prevMode === "all-time" ||
                normalizeDivisionParam(prevMode) === "2026"
              ) {
                next.delete("mode");
              }
              return next;
            },
            { replace: true, preventScrollReset: true, state: location.state },
          );
        });
      },
      [setSearchParams, location.state],
    );

    const [searchQuery, setSearchQuery] = useState("");
    const [matrixTab, setMatrixTab] = useState<MatrixTab>("shared");
    const { status: copyMatchupStatus, triggerCopy: copyMatchupUrl } =
      useShareAction(2000);
    const copiedLink = copyMatchupStatus === "copied";
    const copyFailed = copyMatchupStatus === "failed";
    const [storyStatus, setStoryStatus] = useState<
      "idle" | "busy" | "shared" | "saved" | "failed"
    >("idle");
    const isGeneratingCard = storyStatus === "busy";
    const storyTimerRef = useRef<number | null>(null);

    useEffect(() => {
      setMatrixTab("shared");
    }, [opponentSlug]);

    useEffect(() => {
      return () => {
        if (storyTimerRef.current !== null) {
          window.clearTimeout(storyTimerRef.current);
        }
      };
    }, []);

    const resolveCourseCoords = useCallback(
      (courseName: string): [number, number] | null => {
        const meta = cMet?.[courseName.toUpperCase()];
        if (!meta) return null;
        if (Array.isArray(meta.parsedCoords) && meta.parsedCoords.length === 2) {
          return [Number(meta.parsedCoords[0]), Number(meta.parsedCoords[1])];
        }
        const m = String(meta.coordinates || "").match(
          /(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/,
        );
        return m ? [parseFloat(m[1]), parseFloat(m[2])] : null;
      },
      [cMet],
    );

    const handleOpenCourseOnMap = (courseName: string) => {
      const coords = resolveCourseCoords(courseName);
      if (!coords) return;
      setMapFilterMode("all");
      setActiveCourseId(courseName);
      setPendingMapFocus({ coords, zoom: 14.5 });
      navigate("/courses");
    };

    const allTimePlayers = useMemo(() => {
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

    const season26PlayerMap = useMemo(() => {
      const map = new Map<string, PlayerProfile>();
      for (const p of [
        ...(playerList_M_2026 || []),
        ...(playerList_F_2026 || []),
      ]) {
        if (!p || p.isDivider) continue;
        const key = p.pKey || normalizeName(p.name);
        if (key && !map.has(key)) {
          map.set(key, p);
        }
      }
      return map;
    }, [playerList_M_2026, playerList_F_2026]);

    const resolveScopedProfile = useCallback(
      (profile: PlayerProfile): PlayerProfile => {
        if (h2hMode !== "2026") return profile;
        const key = profile.pKey || normalizeName(profile.name);
        const s26 = key ? season26PlayerMap.get(key) : undefined;
        if (s26) {
          return {
            ...profile,
            ...s26,
            pKey: profile.pKey || s26.pKey,
          };
        }
        return {
          ...profile,
          rating: 0,
          courses: 0,
          runs: 0,
          wins: 0,
          pts: 0,
          currentRank: "UR",
          rank: "UR",
        };
      },
      [h2hMode, season26PlayerMap],
    );

    const activePerfs = h2hMode === "2026" ? season26Perfs : atPerfs;

    const baseKey = basePlayer.pKey || basePlayer.name;
    const baseRecord = useMemo(() => {
      const found =
        allTimePlayers.find(
          (p) =>
            p.pKey === baseKey ||
            normalizeForSearch(p.name) === normalizeForSearch(basePlayer.name),
        ) || (basePlayer as PlayerProfile);
      return resolveScopedProfile(found);
    }, [allTimePlayers, baseKey, basePlayer, resolveScopedProfile]);

    const baseCourseMap = useMemo(
      () => buildPlayerCourseMap(activePerfs?.[baseRecord.pKey]),
      [activePerfs, baseRecord.pKey],
    );

    const opponent = useMemo(() => {
      if (!opponentSlug || opponentSlug === "open") return null;
      const target = opponentSlug.toLowerCase();
      const found =
        allTimePlayers.find(
          (p) =>
            createSlug(p.name) === target ||
            normalizeForSearch(p.name) === normalizeForSearch(target) ||
            String(p.pKey || "").toLowerCase() === target,
        ) || null;
      return found ? resolveScopedProfile(found) : null;
    }, [allTimePlayers, opponentSlug, resolveScopedProfile]);

    const pinnedCandidate = useMemo(() => {
      if (!pinnedPlayerKey) return null;
      const found = allTimePlayers.find((p) => p.pKey === pinnedPlayerKey);
      if (!found || found.pKey === baseRecord.pKey) return null;
      return resolveScopedProfile(found);
    }, [allTimePlayers, baseRecord.pKey, pinnedPlayerKey, resolveScopedProfile]);

    const isBasePinned = useMemo(
      () =>
        Boolean(
          pinnedPlayerKey &&
            normalizeName(pinnedPlayerKey) ===
              normalizeName(baseRecord.pKey || baseRecord.name || ""),
        ),
      [pinnedPlayerKey, baseRecord.pKey, baseRecord.name],
    );

    const handleSubmitCourseRun = (courseName: string) => {
      const meta = cMet?.[courseName.toUpperCase()];
      openSubmitModal({
        courseName: meta?.name || courseName,
        location: meta ? formatLocation(meta) || undefined : undefined,
      });
    };

    const handleSwapAthletes = () => {
      if (!opponent) return;
      const params = new URLSearchParams();
      params.set("compare", createSlug(baseRecord.name));
      if (h2hMode === "2026") {
        params.set("eventType", "2026");
      }
      navigate(`/players/${createSlug(opponent.name)}?${params.toString()}`, {
        replace: true,
        state: location.state,
      });
    };

    // Auto-hydrate both athletes' performances when comparing during lean directory-snapshot startup
    useEffect(() => {
      if (snapshotKind !== "directory") return;
      if (h2hMode === "2026") {
        void promoteToFullSnapshot();
      }
      const keysToHydrate = [
        baseRecord?.pKey ? normalizeName(baseRecord.pKey) : "",
        opponent?.pKey ? normalizeName(opponent.pKey) : "",
      ].filter((k) => Boolean(k) && !hydratedPlayers[k]);
      keysToHydrate.forEach((k) => {
        void fetchPlayerDetail(k);
      });
    }, [snapshotKind, h2hMode, baseRecord?.pKey, opponent?.pKey, hydratedPlayers]);

    // Suggest 6 closest-LQ peers (favoring same gender & shared courses) when search is empty
    const candidates = useMemo(() => {
      const rawPool = allTimePlayers
        .filter((p) => p.pKey !== baseRecord.pKey && p.name !== baseRecord.name)
        .map(resolveScopedProfile);

      // Fast shared-course counter reusing a single Set across candidates to avoid per-player allocations
      const matched = new Set<string>();
      const countSharedFast = (p: PlayerProfile): number => {
        if (baseCourseMap.size === 0) return 0;
        const runs = activePerfs?.[p.pKey];
        if (!Array.isArray(runs) || runs.length === 0) return 0;
        matched.clear();
        for (let i = 0; i < runs.length; i++) {
          const rawName = String(runs[i]?.label || runs[i]?.course || "").trim();
          if (!rawName) continue;
          const upper = rawName.toUpperCase();
          if (baseCourseMap.has(upper)) matched.add(upper);
        }
        return matched.size;
      };

      const q = normalizeForSearch(searchQuery).trim();
      if (q.length >= 1) {
        return rawPool
          .map((p) => {
            const secondary = `${p.location || ""} ${p.homeGym || ""}`;
            const tier = rankSearchMatch(q, p.name, secondary);
            const matches =
              q.length === 1
                ? tier >= 2
                : tier > 0 || normalizeForSearch(secondary).includes(q);
            return matches ? { player: p, tier } : null;
          })
          .filter(
            (entry): entry is { player: PlayerProfile; tier: number } =>
              entry !== null,
          )
          .sort(
            (a, b) =>
              b.tier - a.tier ||
              Number(b.player.rating || 0) - Number(a.player.rating || 0) ||
              (a.player.name || "").localeCompare(b.player.name || ""),
          )
          .slice(0, 10)
          .map(({ player }) => ({
            player,
            sharedCount: countSharedFast(player),
          }));
      }

      const minCourses = h2hMode === "2026" ? 1 : 3;
      const scopedPool = rawPool.filter((p) => (p.courses || 0) >= minCourses);
      const effectivePool = scopedPool.length > 0 ? scopedPool : rawPool;
      const baseRating = Number(baseRecord.rating || 0);
      const baseGen = baseRecord.gender;

      return effectivePool
        .map((p) => {
          const sharedCount = countSharedFast(p);
          const lqDiff = Math.abs(Number(p.rating || 0) - baseRating);
          const sameGenderBonus = baseGen && p.gender === baseGen ? 0 : 12;
          const sharedBonus = sharedCount > 0 ? -Math.min(sharedCount, 5) * 1.5 : 4;
          return {
            player: p,
            sharedCount,
            score: lqDiff + sameGenderBonus + sharedBonus,
          };
        })
        .sort((a, b) => a.score - b.score)
        .slice(0, 6)
        .map(({ player, sharedCount }) => ({ player, sharedCount }));
    }, [
      allTimePlayers,
      resolveScopedProfile,
      baseRecord,
      searchQuery,
      activePerfs,
      baseCourseMap,
      h2hMode,
    ]);

    const comparison = useMemo(() => {
      if (!opponent) return null;

      const oppCourseMap = buildPlayerCourseMap(activePerfs?.[opponent.pKey]);

      const shared: SharedCourseRow[] = [];
      const onlyBase: ExclusiveCourseRow[] = [];
      const onlyOpp: ExclusiveCourseRow[] = [];

      let winsA = 0;
      let winsB = 0;
      let ties = 0;

      baseCourseMap.forEach((aPerf, key) => {
        const bPerf = oppCourseMap.get(key);
        const hasCoords = Boolean(resolveCourseCoords(aPerf.name));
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
            hasCoords,
          });
        } else {
          onlyBase.push({ ...aPerf, hasCoords });
        }
      });

      oppCourseMap.forEach((bPerf, key) => {
        if (!baseCourseMap.has(key)) {
          onlyOpp.push({
            ...bPerf,
            hasCoords: Boolean(resolveCourseCoords(bPerf.name)),
          });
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
          hintTitle: STAT_DEFINITIONS.lq.title,
          hint: STAT_DEFINITIONS.lq.description,
        },
        {
          label: "Course Records",
          a: baseWRs,
          b: oppWRs,
          fmt: (v: number) => String(Math.round(v)),
          hintTitle: STAT_DEFINITIONS.cr.title,
          hint: STAT_DEFINITIONS.cr.description,
        },
        {
          label: "CR %",
          a: baseWRPct,
          b: oppWRPct,
          fmt: (v: number) => `${v.toFixed(2)}%`,
          hintTitle: STAT_DEFINITIONS.crRate.title,
          hint: STAT_DEFINITIONS.crRate.description,
        },
        {
          label: "Courses",
          a: baseCourses,
          b: oppCourses,
          fmt: (v: number) => String(Math.round(v)),
          hintTitle: STAT_DEFINITIONS.courses.title,
          hint: STAT_DEFINITIONS.courses.description,
        },
        ...(h2hMode === "all-time"
          ? [
              {
                label: "Setter Impact",
                a: Number(baseSetter.impact || 0),
                b: Number(oppSetter.impact || 0),
                fmt: (v: number) => String(Math.round(v)),
                hintTitle: STAT_DEFINITIONS.setterImpact.title,
                hint: STAT_DEFINITIONS.setterImpact.description,
              },
            ]
          : []),
      ];

      const baseQualified = isQualifiedAthlete(
        baseRecord,
        h2hMode === "2026" ? "2026" : true,
        baseRecord.gender,
      );
      const oppQualified = isQualifiedAthlete(
        opponent,
        h2hMode === "2026" ? "2026" : true,
        opponent.gender,
      );

      return {
        metrics,
        shared,
        onlyBase,
        onlyOpp,
        winsA,
        winsB,
        ties,
        lqGap,
        baseQualified,
        oppQualified,
        closestLoss,
      };
    }, [
      opponent,
      baseRecord,
      baseCourseMap,
      activePerfs,
      setterMet,
      resolveCourseCoords,
      h2hMode,
    ]);

    const handleCopyMatchup = async () => {
      await copyMatchupUrl(window.location.href);
    };

    const handleShareRivalryCard = async () => {
      if (!opponent || !comparison || storyStatus === "busy") return;
      setStoryStatus("busy");
      try {
        const outcome = await shareOrDownloadRivalryStoryCard({
          playerA: baseRecord,
          playerB: opponent,
          mode: h2hMode,
          lqA: comparison.metrics[0]?.a ?? Number(baseRecord.rating || 0),
          lqB: comparison.metrics[0]?.b ?? Number(opponent.rating || 0),
          wrsA: comparison.metrics[1]?.a ?? Number(baseRecord.wins || 0),
          wrsB: comparison.metrics[1]?.b ?? Number(opponent.wins || 0),
          wrPctA: comparison.metrics[2]?.a ?? 0,
          wrPctB: comparison.metrics[2]?.b ?? 0,
          coursesA: comparison.metrics[3]?.a ?? Number(baseRecord.courses || 0),
          coursesB: comparison.metrics[3]?.b ?? Number(opponent.courses || 0),
          winsA: comparison.winsA,
          winsB: comparison.winsB,
          ties: comparison.ties,
          totalShared: comparison.shared.length,
          sharedCourses: comparison.shared.slice(0, 4).map((s) => ({
            name: s.name,
            timeA: s.timeA,
            timeB: s.timeB,
            delta: s.delta,
            winner: s.winner,
          })),
        });
        if (outcome === "previewed" || outcome === "cancelled") {
          setStoryStatus("idle");
          return;
        }
        setStoryStatus(
          outcome === "failed"
            ? "failed"
            : outcome === "shared"
              ? "shared"
              : "saved",
        );
        if (storyTimerRef.current !== null) {
          window.clearTimeout(storyTimerRef.current);
        }
        storyTimerRef.current = window.setTimeout(() => {
          setStoryStatus("idle");
          storyTimerRef.current = null;
        }, 2200);
      } catch (err) {
        console.error("Failed to generate VS story card:", err);
        setStoryStatus("failed");
        if (storyTimerRef.current !== null) {
          window.clearTimeout(storyTimerRef.current);
        }
        storyTimerRef.current = window.setTimeout(() => {
          setStoryStatus("idle");
          storyTimerRef.current = null;
        }, 2200);
      }
    };

    const shareCardRef = useRef(handleShareRivalryCard);
    shareCardRef.current = handleShareRivalryCard;

    useEffect(() => {
      if (!setModalStoryAction || !opponent || !comparison) return;
      setModalStoryAction({
        label:
          h2hMode === "2026"
            ? `9:16 ${ACTIVE_SEASON_LABEL} H2H Story`
            : "9:16 H2H Story",
        status: storyStatus,
        onTrigger: () => {
          void shareCardRef.current();
        },
      });
      return () => setModalStoryAction(null);
    }, [setModalStoryAction, opponent, comparison, h2hMode, storyStatus]);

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
          "border-t px-4 py-4 space-y-4 flex-1",
          theme === "dark"
            ? "bg-[#030303] border-white/[0.06]"
            : "bg-white border-black/[0.06]",
        )}
      >
        {/* Picker Mode */}
        {!opponent ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-black uppercase tracking-widest opacity-55">
                Head-to-Head Scope
              </span>
              <SeasonSegmentedControl
                ariaLabel="Head-to-head season"
                theme={theme}
                value={h2hMode}
                onChange={handleSetH2hMode}
              />
            </div>
            {pinnedCandidate && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  onSelectOpponent(createSlug(pinnedCandidate.name));
                }}
                className={cn(
                  "w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-2 text-left transition-colors active:scale-[0.98] outline-none focus-visible:ring-2 focus-visible:ring-orange-500 cursor-pointer",
                  theme === "dark"
                    ? "bg-orange-500/15 border-orange-500/35 text-orange-200 hover:bg-orange-500/22"
                    : "bg-orange-50 border-orange-500/30 text-orange-900 hover:bg-orange-100",
                )}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Pin size={13} className="text-orange-500 fill-orange-500 shrink-0" />
                  <span className="text-xs font-black uppercase tracking-wide truncate">
                    H2H vs {pinnedCandidate.name}
                  </span>
                </span>
                <span
                  className={cn(
                    "font-mono text-[11px] font-black tabular-nums shrink-0",
                    theme === "dark" ? "text-orange-400" : "text-orange-700",
                  )}
                >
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
                placeholder={`search rival for ${baseRecord.name}...`}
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
                  className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center opacity-60 hover:opacity-100 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-lg"
                >
                  <X size={15} />
                </button>
              )}
            </div>

            <div className="text-[10px] font-black uppercase tracking-widest opacity-50 px-1">
              {searchQuery.trim()
                ? "Matching Players"
                : "Closest LQ Rivals"}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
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
                      "min-h-[44px] px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-left transition-colors active:scale-[0.98] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                      theme === "dark"
                        ? "bg-zinc-900/60 border-white/8 hover:border-orange-500/50 hover:bg-orange-500/10"
                        : "bg-white border-black/8 hover:border-orange-500/40 hover:bg-orange-50/70",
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
                            "px-1.5 py-0.5 rounded-md font-mono text-[10px] font-black uppercase tracking-wider",
                            theme === "dark"
                              ? "bg-orange-500/15 text-orange-400"
                              : "bg-orange-50 text-orange-700",
                          )}
                        >
                          {sharedCount} shared
                        </span>
                      )}
                      <span className="font-mono text-[11px] font-black tabular-nums text-orange-500">
                        {Number(cand.rating || 0).toFixed(2)}
                      </span>
                    </div>
                  </button>
                );
              })}
              {candidates.length === 0 && (
                <div className="col-span-full">
                  <ASREmptyState
                    theme={theme}
                    title="No matching players"
                    message="Try another name or clear your search."
                  />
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
                  <div className="text-[10px] font-black uppercase tracking-widest text-orange-500">
                    Player A
                  </div>
                  <div
                    className={cn(
                      "text-xs font-black uppercase truncate mt-0.5",
                      theme === "dark" ? "text-zinc-100" : "text-zinc-900",
                    )}
                  >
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
                      "min-w-[44px] min-h-[44px] sm:min-h-[34px] px-2.5 rounded-xl border inline-flex items-center justify-center gap-1 text-[10px] font-black uppercase tracking-widest transition-colors active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-orange-500 cursor-pointer",
                      theme === "dark"
                        ? "border-white/12 bg-white/[0.04] text-zinc-300 hover:text-white hover:border-orange-500/40"
                        : "border-black/10 bg-white text-zinc-700 hover:text-zinc-950 hover:border-orange-500/40",
                    )}
                  >
                    <ArrowLeftRight size={12} />
                    <span>VS</span>
                  </button>
                  {comparison.shared.length > 0 && (
                    <span className="font-mono text-[10px] font-black tabular-nums">
                      <span className="text-orange-500">{comparison.winsA}</span>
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
                  <div className="text-[10px] font-black uppercase tracking-widest text-emerald-500">
                    Player B
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onEntityClick(
                        "player",
                        opponent as unknown as Record<string, unknown>,
                      )
                    }
                    className={cn(
                      "min-h-[44px] sm:min-h-[34px] w-full flex items-center justify-end text-right text-xs font-black uppercase hover:text-orange-500 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-lg",
                      theme === "dark" ? "text-zinc-100" : "text-zinc-900",
                    )}
                  >
                    <span className="truncate">{opponent.name}</span>
                  </button>
                </div>
              </div>

              {/* Matchup Quick Actions & Season Toggle */}
              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2">
                <div className="flex items-center justify-between sm:justify-start gap-2">
                  <SeasonSegmentedControl
                    ariaLabel="Head-to-head season"
                    theme={theme}
                    value={h2hMode}
                    onChange={handleSetH2hMode}
                  />
                  <button
                    type="button"
                    onClick={() => onSelectOpponent("open")}
                    className={cn(
                      "sm:hidden min-h-[44px] px-3 rounded-xl border text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 shrink-0 whitespace-nowrap",
                      theme === "dark"
                        ? "border-white/10 bg-zinc-900/70 text-zinc-200 hover:bg-zinc-800"
                        : "border-black/10 bg-zinc-100 text-zinc-700 hover:bg-zinc-200",
                    )}
                  >
                    <span>Change Rival</span>
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:flex sm:items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleShareRivalryCard}
                    disabled={isGeneratingCard}
                    className={cn(
                      "min-h-[44px] sm:min-h-[34px] px-3 rounded-xl border disabled:opacity-60 text-white text-[10px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
                      storyStatus === "failed"
                        ? "border-rose-500/50 bg-rose-600 hover:bg-rose-500"
                        : "border-orange-500/40 bg-orange-600 hover:bg-orange-500",
                    )}
                  >
                    {isGeneratingCard ? (
                      <Loader2 size={12} className="animate-spin shrink-0" />
                    ) : (
                      <Share size={12} className="shrink-0" />
                    )}
                    <span>
                      {isGeneratingCard
                        ? "Rendering..."
                        : storyStatus === "shared"
                          ? "Shared"
                          : storyStatus === "saved"
                            ? "Saved"
                            : storyStatus === "failed"
                              ? "Export Failed"
                              : "Share VS Card"}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyMatchup}
                    className={cn(
                      "min-h-[44px] sm:min-h-[34px] px-3 rounded-xl border text-[10px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
                      copyFailed
                        ? "border-rose-500/50 bg-rose-600 text-white hover:bg-rose-500"
                        : theme === "dark"
                          ? "border-white/10 bg-zinc-900/70 text-zinc-200 hover:bg-zinc-800"
                          : "border-black/10 bg-zinc-100 text-zinc-700 hover:bg-zinc-200",
                    )}
                  >
                    {copiedLink ? (
                      <Check size={12} className="text-emerald-500 shrink-0" />
                    ) : (
                      <Link2 size={12} className="shrink-0" />
                    )}
                    <span>
                      {copiedLink
                        ? "Link Copied"
                        : copyFailed
                          ? "Copy Failed"
                          : "Copy Matchup"}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectOpponent("open")}
                    className={cn(
                      "hidden sm:inline-flex min-h-[34px] px-3 rounded-xl border text-[10px] font-black uppercase tracking-wider items-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
                      theme === "dark"
                        ? "border-white/10 bg-zinc-900/70 text-zinc-200 hover:bg-zinc-800"
                        : "border-black/10 bg-zinc-100 text-zinc-700 hover:bg-zinc-200",
                    )}
                  >
                    <span>Change Rival</span>
                  </button>
                </div>
              </div>

              {/* Pass Target / Gap Readout */}
              <div
                className={cn(
                  "p-3 rounded-xl border text-xs leading-relaxed flex items-start gap-2.5",
                  theme === "dark"
                    ? "bg-orange-500/10 border-orange-500/25 text-zinc-200"
                    : "bg-orange-500/8 border-orange-500/20 text-zinc-800",
                )}
              >
                <Target size={15} className="text-orange-500 shrink-0 mt-0.5" />
                <div>
                  {Math.abs(comparison.lqGap) < 0.005 ? (
                    <>
                      Dead heat at{" "}
                      <span className="font-mono font-black tabular-nums">
                        {Number(baseRecord.rating || 0).toFixed(2)}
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
                  ) : comparison.lqGap < 0 ? (
                    <>
                      <strong>{baseRecord.name}</strong> leads{" "}
                      <strong>{opponent.name}</strong> by{" "}
                      <span className="font-mono font-black text-emerald-500 tabular-nums">
                        +{Math.abs(comparison.lqGap).toFixed(2)}
                      </span>{" "}
                      LQ
                      {!comparison.baseQualified && comparison.oppQualified
                        ? " (UR — unranked)"
                        : ""}
                      .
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
                            className="inline-flex items-center min-h-[44px] sm:min-h-0 px-1 sm:px-0.5 font-bold underline decoration-orange-500/50 hover:text-orange-500 transition-colors cursor-pointer rounded outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                          >
                            {comparison.closestLoss.name}
                          </button>{" "}
                          (
                          <span className="font-mono font-black text-orange-500 tabular-nums">
                            +{comparison.closestLoss.delta.toFixed(2)}
                          </span>
                          ).
                        </>
                      ) : comparison.onlyOpp.length > 0 ? (
                        <>
                          {opponent.name} has{" "}
                          <span className="font-mono font-black text-orange-500">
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
              <div
                ref={metricsRootRef}
                onPointerLeave={(e) => {
                  if (e.pointerType === "mouse") {
                    setHoveredMetricHint(null);
                  }
                }}
                className="space-y-2.5"
              >
                {comparison.metrics.map((m) => {
                  const maxVal = Math.max(m.a, m.b, 1);
                  const pctA = Math.min(100, (m.a / maxVal) * 100);
                  const pctB = Math.min(100, (m.b / maxVal) * 100);
                  const isDisplayTie =
                    Math.abs(m.a - m.b) < 0.005 || m.fmt(m.a) === m.fmt(m.b);
                  const isLqRow = m.label === "LQ Rating";
                  const aQualBlocksOpp =
                    isLqRow && comparison.baseQualified && !comparison.oppQualified;
                  const bQualBlocksBase =
                    isLqRow && comparison.oppQualified && !comparison.baseQualified;
                  const aWins =
                    aQualBlocksOpp || (!bQualBlocksBase && !isDisplayTie && m.a > m.b);
                  const bWins =
                    bQualBlocksBase || (!aQualBlocksOpp && !isDisplayTie && m.b > m.a);
                  const activeMetric = pinnedMetricHint ?? hoveredMetricHint;
                  const isHintOpen = activeMetric === m.label;
                  return (
                    <div key={m.label} className="relative space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                        <span
                          className={cn(
                            "font-black",
                            aWins ? "text-orange-500" : "opacity-75",
                          )}
                        >
                          {m.fmt(m.a)}
                        </span>
                        <button
                          type="button"
                          aria-expanded={isHintOpen}
                          onPointerEnter={(e) => {
                            if (e.pointerType === "mouse") {
                              setHoveredMetricHint(m.label);
                            }
                          }}
                          onPointerLeave={(e) => {
                            if (e.pointerType === "mouse") {
                              setHoveredMetricHint((prev) =>
                                prev === m.label ? null : prev,
                              );
                            }
                          }}
                          onClick={() =>
                            setPinnedMetricHint((prev) =>
                              prev === m.label ? null : m.label,
                            )
                          }
                          className={cn(
                            "font-sans text-[10px] font-black uppercase tracking-widest pb-0.5 border-b border-dotted transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-xs",
                            theme === "dark"
                              ? "text-zinc-400 border-zinc-600 hover:text-zinc-200 hover:border-zinc-400"
                              : "text-zinc-500 border-zinc-400 hover:text-zinc-900 hover:border-zinc-600",
                          )}
                        >
                          {m.label}
                        </button>
                        <span
                          className={cn(
                            "font-black",
                            bWins ? "text-emerald-500" : "opacity-75",
                          )}
                        >
                          {m.fmt(m.b)}
                        </span>
                      </div>
                      {isHintOpen && (
                        <StatHintPopout
                          title={m.hintTitle}
                          description={m.hint}
                          theme={theme}
                          align="center"
                          widthClass="w-64 sm:w-72 max-w-[calc(100vw-1.5rem)]"
                          interactive={Boolean(pinnedMetricHint)}
                          onDismiss={() => {
                            setPinnedMetricHint(null);
                            setHoveredMetricHint(null);
                          }}
                        />
                      )}
                      <div className="grid grid-cols-2 gap-1.5 h-1.5">
                        <div className="bg-current/10 rounded-full overflow-hidden flex justify-end">
                          <div
                            className={cn(
                              "h-full rounded-full transition-all duration-300",
                              aWins
                                ? "bg-orange-500"
                                : theme === "dark"
                                  ? "bg-zinc-600"
                                  : "bg-zinc-400",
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
                                : theme === "dark"
                                  ? "bg-zinc-600"
                                  : "bg-zinc-400",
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
                {(() => {
                  const formatShortName = (
                    fullName: string,
                    otherName: string,
                    fallback: string,
                  ) => {
                    const parts = String(fullName || "")
                      .trim()
                      .toUpperCase()
                      .split(/\s+/)
                      .filter(Boolean);
                    const otherParts = String(otherName || "")
                      .trim()
                      .toUpperCase()
                      .split(/\s+/)
                      .filter(Boolean);
                    const raw =
                      parts[0] &&
                      parts[0] === otherParts[0] &&
                      parts[1]
                        ? `${parts[0]} ${parts[1][0]}.`
                        : parts[0] || fallback;
                    return raw.length > 9 ? `${raw.slice(0, 8)}…` : raw;
                  };
                  const shortA = formatShortName(
                    baseRecord.name,
                    opponent.name,
                    "A",
                  );
                  const shortB = formatShortName(
                    opponent.name,
                    baseRecord.name,
                    "B",
                  );
                  return (
                    <InspectorSegmentedControl<MatrixTab>
                      ariaLabel="Course comparison buckets"
                      roleVariant="tablist"
                      theme={theme}
                      fullWidth
                      value={matrixTab}
                      onChange={setMatrixTab}
                      options={[
                        {
                          value: "shared" as MatrixTab,
                          label: `SHARED (${comparison.shared.length})`,
                        },
                        {
                          value: "onlyBase" as MatrixTab,
                          label: `ONLY ${shortA} (${comparison.onlyBase.length})`,
                        },
                        {
                          value: "onlyOpp" as MatrixTab,
                          label: `ONLY ${shortB} (${comparison.onlyOpp.length})`,
                        },
                      ]}
                    />
                  );
                })()}

                {matrixTab === "shared" ? (
                  comparison.shared.length > 0 ? (
                    <div
                      className={cn(
                        "rounded-2xl border overflow-hidden divide-y",
                        theme === "dark"
                          ? "bg-zinc-950/70 border-white/[0.08] divide-white/[0.06]"
                          : "bg-zinc-50/80 border-black/[0.08] divide-black/[0.06]",
                      )}
                    >
                      {comparison.shared.map((row) => (
                        <div
                          key={row.name}
                          className="flex items-center transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
                        >
                          <button
                            type="button"
                            onClick={() => openCourseInspector(row.name)}
                            className="flex-1 min-w-0 min-h-[48px] px-3 py-2 sm:py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-2 text-left cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500"
                          >
                            <div className="flex items-center gap-2 min-w-0 w-full sm:w-auto">
                              <span
                                className={cn(
                                  "w-2 h-2 rounded-full shrink-0",
                                  row.winner === "A"
                                    ? "bg-orange-500"
                                    : row.winner === "B"
                                      ? "bg-emerald-500"
                                      : "bg-zinc-400",
                                )}
                              />
                              <span className="text-xs font-bold uppercase truncate">
                                {row.name}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 pl-4 sm:pl-0 font-mono text-[11px] tabular-nums">
                              <span
                                className={cn(
                                  "font-black",
                                  row.winner === "A"
                                    ? "text-orange-500"
                                    : "opacity-65",
                                )}
                              >
                                {row.timeA.toFixed(2)}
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
                                {row.timeB.toFixed(2)}
                              </span>
                              <span
                                className={cn(
                                  "text-[10px] font-black px-1.5 py-0.5 rounded-md",
                                  row.winner === "A"
                                    ? "bg-orange-500/15 text-orange-500"
                                    : row.winner === "B"
                                      ? "bg-emerald-500/15 text-emerald-500"
                                      : "bg-current/10 opacity-60",
                                )}
                              >
                                {row.delta === 0
                                  ? "0.00"
                                  : `${row.delta > 0 ? "+" : ""}${row.delta.toFixed(2)}`}
                              </span>
                              <ChevronRight size={13} className="opacity-35 hidden sm:inline" />
                            </div>
                          </button>
                          {isBasePinned && row.winner === "B" && (
                            <button
                              type="button"
                              onClick={() => handleSubmitCourseRun(row.name)}
                              aria-label={`Submit a faster run on ${row.name}`}
                              title="Submit Run"
                              className={cn(
                                "min-w-[44px] min-h-[48px] border-l flex items-center justify-center shrink-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500",
                                theme === "dark"
                                  ? "border-white/[0.06] text-white hover:bg-white/10"
                                  : "border-black/[0.06] text-zinc-700 hover:text-black hover:bg-black/5",
                              )}
                            >
                              <Plus size={15} strokeWidth={2.5} />
                            </button>
                          )}
                          {row.hasCoords && (
                            <button
                              type="button"
                              onClick={() => handleOpenCourseOnMap(row.name)}
                              aria-label={`Show ${row.name} on map`}
                              title="View on Map"
                              className={cn(
                                "min-w-[44px] min-h-[48px] border-l flex items-center justify-center shrink-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500",
                                theme === "dark"
                                  ? "border-white/[0.06] text-zinc-400 hover:text-orange-400 hover:bg-orange-500/10"
                                  : "border-black/[0.06] text-zinc-500 hover:text-orange-600 hover:bg-orange-50",
                              )}
                            >
                              <MapIcon size={14} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <ASREmptyState
                      theme={theme}
                      title="No shared courses"
                      message="No overlapping courses logged between these two players yet."
                    />
                  )
                ) : (
                  (() => {
                    const rows =
                      matrixTab === "onlyBase"
                        ? comparison.onlyBase
                        : comparison.onlyOpp;
                    const dotColor =
                      matrixTab === "onlyBase"
                        ? "bg-orange-500"
                        : "bg-emerald-500";
                    return rows.length > 0 ? (
                      <div
                        className={cn(
                          "rounded-2xl border overflow-hidden divide-y",
                          theme === "dark"
                            ? "bg-zinc-950/70 border-white/[0.08] divide-white/[0.06]"
                            : "bg-zinc-50/80 border-black/[0.08] divide-black/[0.06]",
                        )}
                      >
                        {rows.map((row) => (
                          <div
                            key={row.name}
                            className="flex items-center transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
                          >
                            <button
                              type="button"
                              onClick={() => openCourseInspector(row.name)}
                              className="flex-1 min-w-0 min-h-[48px] px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500"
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
                                <span className="font-black opacity-85">
                                  {row.lq.toFixed(2)} LQ
                                </span>
                                <span className="text-[10px] opacity-55">
                                  {row.time.toFixed(2)}
                                </span>
                                <ChevronRight size={13} className="opacity-35" />
                              </div>
                            </button>
                            {isBasePinned && matrixTab === "onlyOpp" && (
                              <button
                                type="button"
                                onClick={() => handleSubmitCourseRun(row.name)}
                                aria-label={`Submit run for ${row.name}`}
                                title="Submit Run"
                                className={cn(
                                  "min-w-[44px] min-h-[48px] border-l flex items-center justify-center shrink-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500",
                                  theme === "dark"
                                    ? "border-white/[0.06] text-white hover:bg-white/10"
                                    : "border-black/[0.06] text-zinc-700 hover:text-black hover:bg-black/5",
                                )}
                              >
                                <Plus size={15} strokeWidth={2.5} />
                              </button>
                            )}
                            {row.hasCoords && (
                              <button
                                type="button"
                                onClick={() => handleOpenCourseOnMap(row.name)}
                                aria-label={`Show ${row.name} on map`}
                                title="View on Map"
                                className={cn(
                                  "min-w-[44px] min-h-[48px] border-l flex items-center justify-center shrink-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500",
                                  theme === "dark"
                                    ? "border-white/[0.06] text-zinc-400 hover:text-orange-400 hover:bg-orange-500/10"
                                    : "border-black/[0.06] text-zinc-500 hover:text-orange-600 hover:bg-orange-50",
                                )}
                              >
                                <MapIcon size={14} />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <ASREmptyState
                        theme={theme}
                        title="No courses here"
                        message="No exclusive courses logged in this bucket."
                      />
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
