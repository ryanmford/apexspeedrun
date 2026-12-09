import React, { useState, useEffect, useMemo, useRef, startTransition } from "react";
import { useLocation } from "react-router-dom";
import { Crosshair } from "lucide-react";
import {
  CompactPromoFooter,
  InspectorSegmentedControl,
  InspectorSortMenu,
  type InspectorSortOption,
} from "../common/ASRPrimitives";
import { AnimatedListView } from "../common/AnimatedListView";
import { HomePinPromptCard } from "./home/HomePinPromptCard";
import type { ASRDataTableRef } from "../list/ASRDataTable";
import { PlayerProfile, SetterProfile, TeamProfile } from "../../types";
import {
  CONFIG,
  cn,
  getCombinedFlags,
  normalizeForSearch,
  resolvePlayerCountries,
  scrollToTopSmooth,
} from "../../lib/asr-utils";
import { useDataStore } from "../../store/useDataStore";
import { useAppStore } from "../../store/useAppStore";
import { HOFSkeleton } from "../common/Skeletons";
import { preloadRouteChunk } from "../../lib/route-preload";
import {
  useAppNavigation,
  usePlayerList,
  useTeamList,
  useURLState,
} from "../../hooks/useDerivedData";

const LazyASRHOF = React.lazy(() =>
  import("./ASRHOF").then((m) => ({ default: m.ASRHOF })),
);

type RankingMode = "players" | "setters" | "clubs" | "hof";
type PlayerSortKey = "rating" | "pts" | "courses" | "runs" | "wins";
type SetterSortKey = "impact" | "sets";
type ClubSortKey = "pts" | "runs" | "players";

const PLAYER_SORT_OPTIONS: ReadonlyArray<InspectorSortOption<PlayerSortKey>> = [
  {
    value: "rating",
    label: "LQ",
    desc: "Locomotive Quotient (official rank)",
  },
  {
    value: "pts",
    label: "POINTS",
    desc: "Cumulative course points",
  },
  {
    value: "courses",
    label: "COURSES",
    desc: "Unique courses completed",
  },
  {
    value: "runs",
    label: "RUNS",
    desc: "Total verified runs",
  },
  {
    value: "wins",
    label: "WRs",
    desc: "Course records held",
  },
];

const SETTER_SORT_OPTIONS: ReadonlyArray<InspectorSortOption<SetterSortKey>> = [
  {
    value: "impact",
    label: "IMPACT",
    desc: "Total runs on set courses",
  },
  {
    value: "sets",
    label: "SETS",
    desc: "Total courses set (lead + assist)",
  },
];

const CLUB_SORT_OPTIONS: ReadonlyArray<InspectorSortOption<ClubSortKey>> = [
  {
    value: "pts",
    label: "POINTS",
    desc: "Cumulative roster points",
  },
  {
    value: "runs",
    label: "RUNS",
    desc: "Total verified roster runs",
  },
  {
    value: "players",
    label: "ROSTER",
    desc: "Active athletes on roster",
  },
];

function isValidPlayerSort(val: string | null): val is PlayerSortKey {
  return (
    val === "rating" ||
    val === "pts" ||
    val === "courses" ||
    val === "runs" ||
    val === "wins"
  );
}

export const RankingsView = React.memo(
  ({ theme }: { theme: "light" | "dark" }) => {
    const isLoading = useDataStore((s) => s.isLoading);
    const atMet = useDataStore((s) => s.atMet);
    const settersList = useDataStore((s) => s.settersList);
    const gen = useAppStore((s) => s.gen);
    const setGen = useAppStore((s) => s.setGen);
    const teamCategory = useAppStore((s) => s.teamCategory);
    const setTeamCategory = useAppStore((s) => s.setTeamCategory);
    const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);
    const { navigateToEntity, prefetchEntity } = useAppNavigation();
    const { eventType, setEventType, searchParams, setSearchParams } = useURLState();
    const location = useLocation();
    const tableRef = useRef<ASRDataTableRef | null>(null);
    const highlightTimerRef = useRef<number | null>(null);
    const [highlightedKey, setHighlightedKey] = useState<string | null>(null);
    const isDark = theme === "dark";

    const triggerPinnedFlash = React.useCallback((key: string) => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
      setHighlightedKey(key);
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightedKey(null);
        highlightTimerRef.current = null;
      }, 2200);
    }, []);

    useEffect(() => {
      return () => {
        if (highlightTimerRef.current !== null) {
          window.clearTimeout(highlightTimerRef.current);
        }
      };
    }, []);

    useEffect(() => {
      const timer = window.setTimeout(() => {
        prefetchEntity();
      }, 150);
      return () => window.clearTimeout(timer);
    }, [prefetchEntity]);

    const queryMode = searchParams.get("mode");
    const queryGen = searchParams.get("gen");
    const queryClubType = searchParams.get("clubType");
    const rawSort = searchParams.get("sort");
    const playerSort: PlayerSortKey = isValidPlayerSort(rawSort)
      ? rawSort
      : "rating";
    const setterSort: SetterSortKey = rawSort === "sets" ? "sets" : "impact";
    const clubSort: ClubSortKey =
      rawSort === "runs" || rawSort === "players" ? rawSort : "pts";
    const sortDir: "asc" | "desc" =
      searchParams.get("dir") === "asc" ? "asc" : "desc";

    const pathClubType: "gyms" | "teams" | null = location.pathname.includes(
      "/teams",
    )
      ? "teams"
      : location.pathname.includes("/gyms")
        ? "gyms"
        : null;

    const pathMode: RankingMode | null = location.pathname.includes("/setters")
      ? "setters"
      : pathClubType
        ? "clubs"
        : location.pathname.includes("/players")
          ? "players"
          : null;
    const normalizedQueryMode: RankingMode | null =
      queryMode === "hof" || queryMode === "records"
        ? "hof"
        : queryMode === "setters" ||
            queryMode === "clubs" ||
            queryMode === "players"
          ? queryMode
          : null;
    const initialMode: RankingMode =
      normalizedQueryMode || pathMode || "players";

    // Separate immediate active-pill highlight from heavy list re-render via React.startTransition
    const [uiMode, setUiMode] = useState<RankingMode>(initialMode);
    const [contentMode, setContentMode] = useState<RankingMode>(initialMode);
    const [uiGen, setUiGen] = useState<"M" | "F">(
      queryGen === "F" || queryGen === "W" ? "F" : queryGen === "M" ? "M" : gen,
    );
    const [uiClubType, setUiClubType] = useState<"gyms" | "teams">(
      queryClubType === "teams" || queryClubType === "gyms"
        ? queryClubType
        : pathClubType || teamCategory,
    );

    // Sync initial/shared ?gen= URL param into store
    useEffect(() => {
      if (queryGen === "F" || queryGen === "W") {
        if (gen !== "F") setGen("F");
      } else if (queryGen === "M") {
        if (gen !== "M") setGen("M");
      }
    }, [queryGen, gen, setGen]);

    // Sync initial/shared ?clubType= or /teams | /gyms path into store
    useEffect(() => {
      const targetClub =
        queryClubType === "teams" || queryClubType === "gyms"
          ? queryClubType
          : pathClubType;
      if (targetClub && teamCategory !== targetClub) {
        setTeamCategory(targetClub);
      }
    }, [queryClubType, pathClubType, teamCategory, setTeamCategory]);

    useEffect(() => {
      setUiGen(gen);
    }, [gen]);

    useEffect(() => {
      setUiClubType(teamCategory);
    }, [teamCategory]);

    useEffect(() => {
      const nextMode: RankingMode = normalizedQueryMode || pathMode || "players";
      setUiMode(nextMode);
      startTransition(() => {
        setContentMode(nextMode);
      });
    }, [normalizedQueryMode, pathMode]);

    // Warm lazy ASRHOF chunk shortly after Rankings mounts so tapping HOF is instant
    useEffect(() => {
      const t = window.setTimeout(() => {
        preloadRouteChunk("hof");
      }, 300);
      return () => window.clearTimeout(t);
    }, []);

    const rawPlayerList = usePlayerList();

    const enrichedPlayerList = useMemo(() => {
      return rawPlayerList.map((item) => {
        if ((item as { isDivider?: boolean }).isDivider) return item;
        const countryTerms = resolvePlayerCountries(item)
          .map((c) => `${c.key} ${c.name}`)
          .join(" ");
        const teamTerms = item.teams?.map((t) => t.name).join(" ") || "";
        return {
          ...item,
          searchKey: normalizeForSearch(
            `${item.searchKey || ""} ${item.name || ""} ${item.igHandle || ""} ${item.location || ""} ${item.countryName || ""} ${item.homeGym || ""} ${teamTerms} ${countryTerms}`,
          ),
        };
      });
    }, [rawPlayerList]);

    const playerList = useMemo(() => {
      const isDefaultOrder = playerSort === "rating" && sortDir === "desc";
      if (isDefaultOrder) return enrichedPlayerList;

      const athletesOnly = enrichedPlayerList.filter(
        (item) => !(item as { isDivider?: boolean }).isDivider,
      );
      const getMetric = (p: PlayerProfile): number => {
        switch (playerSort) {
          case "pts":
            return p.pts || 0;
          case "courses":
            return p.courses || 0;
          case "runs":
            return p.runs || 0;
          case "wins":
            return p.wins || 0;
          case "rating":
          default:
            return p.rating || 0;
        }
      };

      const sorted = [...athletesOnly].sort((a, b) => {
        const diff = getMetric(b) - getMetric(a);
        if (Math.abs(diff) > 0.000001) {
          return sortDir === "asc" ? -diff : diff;
        }
        const ratingDiff = (b.rating || 0) - (a.rating || 0);
        if (Math.abs(ratingDiff) > 0.000001) return ratingDiff;
        return (b.runs || 0) - (a.runs || 0);
      });

      return sorted.map((p, idx) => {
        const positionalRank =
          sortDir === "desc" ? idx + 1 : sorted.length - idx;
        const lqLabel =
          p.currentRank && p.currentRank !== "UR"
            ? `LQ #${p.currentRank}`
            : "LQ UR";
        const nextSubtitle = p.subtitle
          ? `${lqLabel} · ${p.subtitle}`
          : lqLabel;
        return {
          ...p,
          currentRank: positionalRank,
          subtitle: nextSubtitle,
        };
      });
    }, [enrichedPlayerList, playerSort, sortDir]);

    const formattedSetters = useMemo(() => {
      const base = (settersList || []).map((s) => {
        const athlete = s.pKey ? atMet?.[s.pKey] : undefined;
        const sets = s.sets || 0;
        const leads = s.leads || 0;
        const assists = s.assists || 0;
        const loc =
          s.location &&
          s.location !== "UNKNOWN" &&
          s.location !== CONFIG.FALLBACKS.UNKNOWN_LOCATION
            ? s.location
            : s.countryName || "";
        const subtitleParts = [
          `${sets} ${sets === 1 ? "SET" : "SETS"} (${leads}L · ${assists}A)`,
          s.certLevel || "",
          loc,
        ].filter(Boolean);
        const countryTerms = resolvePlayerCountries(athlete || s)
          .map((c) => `${c.key} ${c.name}`)
          .join(" ");
        return {
          ...s,
          region: getCombinedFlags(s, athlete) || s.region,
          subtitle: subtitleParts.join(" · "),
          searchKey: normalizeForSearch(
            `${s.searchKey || ""} ${s.name || ""} ${loc} ${athlete?.countryName || ""} ${countryTerms}`,
          ),
        };
      });

      if (setterSort === "impact" && sortDir === "desc") {
        return base;
      }

      const sorted = [...base].sort((a, b) => {
        const valA = setterSort === "sets" ? a.sets || 0 : a.impact || 0;
        const valB = setterSort === "sets" ? b.sets || 0 : b.impact || 0;
        const diff = valB - valA;
        if (diff !== 0) return sortDir === "asc" ? -diff : diff;
        return (b.impact || 0) - (a.impact || 0);
      });

      return sorted.map((s, idx) => ({
        ...s,
        currentRank: sortDir === "desc" ? idx + 1 : sorted.length - idx,
      }));
    }, [settersList, setterSort, sortDir, atMet]);

    const rawTeamList = useTeamList();

    const formattedClubs = useMemo(() => {
      const base = (rawTeamList || []).map((t, idx) => {
        const rosterCount = t.playersCount || t.players?.length || 0;
        const runsCount = t.runsCount || 0;
        const loc =
          t.location &&
          t.location !== "UNKNOWN" &&
          t.location !== CONFIG.FALLBACKS.UNKNOWN_LOCATION
            ? t.location
            : "";
        const subtitleParts = [
          `${rosterCount} ${rosterCount === 1 ? "ATHLETE" : "ATHLETES"}`,
          `${runsCount} ${runsCount === 1 ? "RUN" : "RUNS"}`,
          loc,
        ].filter(Boolean);
        const topNames = (t.bestPlayers || [])
          .map((bp) => bp.name)
          .join(" ");
        return {
          ...t,
          category: teamCategory,
          currentRank: t.currentRank ?? idx + 1,
          subtitle: subtitleParts.join(" · "),
          searchKey: normalizeForSearch(
            `${t.searchKey || ""} ${t.name || ""} ${loc} ${topNames}`,
          ),
        };
      });

      if (clubSort === "pts" && sortDir === "desc") {
        return base;
      }

      const sorted = [...base].sort((a, b) => {
        const getVal = (item: TeamProfile) =>
          clubSort === "runs"
            ? item.runsCount || 0
            : clubSort === "players"
              ? item.playersCount || item.players?.length || 0
              : item.pts || 0;
        const diff = getVal(b) - getVal(a);
        if (Math.abs(diff) > 0.000001) {
          return sortDir === "asc" ? -diff : diff;
        }
        return (b.pts || 0) - (a.pts || 0);
      });

      return sorted.map((c, idx) => ({
        ...c,
        currentRank: sortDir === "desc" ? idx + 1 : sorted.length - idx,
      }));
    }, [rawTeamList, teamCategory, clubSort, sortDir]);

    const handlePlayerClick = React.useCallback(
      (p: PlayerProfile) => {
        navigateToEntity("player", p);
      },
      [navigateToEntity],
    );

    const handleSetterClick = React.useCallback(
      (s: SetterProfile) => {
        navigateToEntity("setter", s as unknown as Record<string, unknown>);
      },
      [navigateToEntity],
    );

    const handleClubClick = React.useCallback(
      (club: TeamProfile) => {
        navigateToEntity(
          club.category === "teams" || teamCategory === "teams"
            ? "team"
            : "gym",
          club as unknown as Record<string, unknown>,
        );
      },
      [navigateToEntity, teamCategory],
    );

    const handleToggleSortDir = React.useCallback(() => {
      startTransition(() => {
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            const curr = next.get("dir") === "asc" ? "asc" : "desc";
            if (curr === "desc") next.set("dir", "asc");
            else next.delete("dir");
            return next;
          },
          { replace: true, preventScrollReset: true },
        );
      });
    }, [setSearchParams]);

    const handlePlayerSortSelect = React.useCallback(
      (nextSort: PlayerSortKey) => {
        startTransition(() => {
          setSearchParams(
            (prev) => {
              const next = new URLSearchParams(prev);
              if (nextSort === "rating") next.delete("sort");
              else next.set("sort", nextSort);
              next.delete("dir");
              return next;
            },
            { replace: true, preventScrollReset: true },
          );
        });
      },
      [setSearchParams],
    );

    const handleSetterSortSelect = React.useCallback(
      (nextSort: SetterSortKey) => {
        startTransition(() => {
          setSearchParams(
            (prev) => {
              const next = new URLSearchParams(prev);
              if (nextSort === "impact") next.delete("sort");
              else next.set("sort", nextSort);
              next.delete("dir");
              return next;
            },
            { replace: true, preventScrollReset: true },
          );
        });
      },
      [setSearchParams],
    );

    const handleClubSortSelect = React.useCallback(
      (nextSort: ClubSortKey) => {
        startTransition(() => {
          setSearchParams(
            (prev) => {
              const next = new URLSearchParams(prev);
              if (nextSort === "pts") next.delete("sort");
              else next.set("sort", nextSort);
              next.delete("dir");
              return next;
            },
            { replace: true, preventScrollReset: true },
          );
        });
      },
      [setSearchParams],
    );

    const playerColumns = React.useMemo(() => {
      const sortControl = (
        <InspectorSortMenu
          size="sm"
          options={PLAYER_SORT_OPTIONS}
          value={playerSort}
          direction={sortDir}
          onSelect={handlePlayerSortSelect}
          onToggleDirection={handleToggleSortDir}
          theme={theme}
          ariaLabel="Sort players by"
        />
      );

      if (playerSort === "pts") {
        return [
          {
            label: "POINTS",
            key: "pts",
            headerControl: sortControl,
            getValue: (p: PlayerProfile) => (p.pts || 0).toFixed(2),
          },
        ];
      }
      if (playerSort === "courses") {
        return [
          {
            label: "COURSES",
            key: "courses",
            headerControl: sortControl,
            getValue: (p: PlayerProfile) => String(p.courses || 0),
          },
        ];
      }
      if (playerSort === "runs") {
        return [
          {
            label: "RUNS",
            key: "runs",
            headerControl: sortControl,
            getValue: (p: PlayerProfile) => String(p.runs || 0),
          },
        ];
      }
      if (playerSort === "wins") {
        return [
          {
            label: "WRs",
            key: "wins",
            headerControl: sortControl,
            getValue: (p: PlayerProfile) => String(p.wins || 0),
          },
        ];
      }
      return [
        {
          label: "LQ",
          key: "rating",
          headerControl: sortControl,
          getValue: (p: PlayerProfile) => (p.rating || 0).toFixed(2),
        },
      ];
    }, [playerSort, sortDir, handlePlayerSortSelect, handleToggleSortDir, theme]);

    const setterColumns = React.useMemo(() => {
      const sortControl = (
        <InspectorSortMenu
          size="sm"
          options={SETTER_SORT_OPTIONS}
          value={setterSort}
          direction={sortDir}
          onSelect={handleSetterSortSelect}
          onToggleDirection={handleToggleSortDir}
          theme={theme}
          ariaLabel="Sort setters by"
        />
      );

      if (setterSort === "sets") {
        return [
          {
            label: "SETS",
            key: "sets",
            headerControl: sortControl,
            getValue: (s: SetterProfile) => String(s.sets || 0),
          },
        ];
      }
      return [
        {
          label: "IMPACT",
          key: "impact",
          headerControl: sortControl,
          getValue: (s: SetterProfile) => String(s.impact || 0),
        },
      ];
    }, [setterSort, sortDir, handleSetterSortSelect, handleToggleSortDir, theme]);

    const clubColumns = React.useMemo(() => {
      const sortControl = (
        <InspectorSortMenu
          size="sm"
          options={CLUB_SORT_OPTIONS}
          value={clubSort}
          direction={sortDir}
          onSelect={handleClubSortSelect}
          onToggleDirection={handleToggleSortDir}
          theme={theme}
          ariaLabel="Sort clubs by"
        />
      );

      if (clubSort === "runs") {
        return [
          {
            label: "RUNS",
            key: "runsCount",
            headerControl: sortControl,
            getValue: (t: TeamProfile) => String(t.runsCount || 0),
          },
        ];
      }
      if (clubSort === "players") {
        return [
          {
            label: "ROSTER",
            key: "playersCount",
            headerControl: sortControl,
            getValue: (t: TeamProfile) =>
              String(t.playersCount || t.players?.length || 0),
          },
        ];
      }
      return [
        {
          label: "POINTS",
          key: "pts",
          headerControl: sortControl,
          getValue: (t: TeamProfile) => (t.pts || 0).toFixed(2),
        },
      ];
    }, [clubSort, sortDir, handleClubSortSelect, handleToggleSortDir, theme]);

    const handleGenChange = React.useCallback(
      (nextGen: "M" | "F") => {
        setUiGen(nextGen);
        startTransition(() => {
          setGen(nextGen);
          setSearchParams(
            (prev) => {
              const next = new URLSearchParams(prev);
              if (nextGen === "F") next.set("gen", "F");
              else next.delete("gen");
              return next;
            },
            { replace: true, preventScrollReset: true },
          );
        });
        if (window.scrollY > 150) {
          scrollToTopSmooth();
        }
      },
      [setGen, setSearchParams],
    );

    const handleClubTypeChange = React.useCallback(
      (nextClubType: "gyms" | "teams") => {
        setUiClubType(nextClubType);
        startTransition(() => {
          setTeamCategory(nextClubType);
          setSearchParams(
            (prev) => {
              const next = new URLSearchParams(prev);
              if (nextClubType === "teams") next.set("clubType", "teams");
              else next.delete("clubType");
              return next;
            },
            { replace: true, preventScrollReset: true },
          );
        });
        if (window.scrollY > 150) {
          scrollToTopSmooth();
        }
      },
      [setTeamCategory, setSearchParams],
    );

    const handleModeChange = React.useCallback(
      (newMode: RankingMode) => {
        setUiMode(newMode);
        startTransition(() => {
          setContentMode(newMode);
          setSearchParams(
            (prev) => {
              const next = new URLSearchParams(prev);
              next.delete("sort");
              next.delete("dir");
              next.delete("country");
              if (newMode !== "clubs") {
                next.delete("clubType");
              }
              if (newMode === "hof") {
                next.delete("q");
              } else {
                next.delete("cat");
                next.delete("div");
                next.delete("window");
                next.delete("streak");
              }
              if (newMode === "players" && (!pathMode || pathMode === "players")) {
                next.delete("mode");
              } else {
                next.set("mode", newMode);
              }
              return next;
            },
            { replace: true, preventScrollReset: true },
          );
        });
        if (window.scrollY > 150) {
          scrollToTopSmooth();
        }
      },
      [setSearchParams, pathMode],
    );

    const listData = React.useMemo<
      (PlayerProfile | SetterProfile | TeamProfile)[]
    >(() => {
      if (contentMode === "setters") return formattedSetters;
      if (contentMode === "clubs") return formattedClubs;
      return playerList;
    }, [contentMode, formattedSetters, formattedClubs, playerList]);

    const pendingJumpKeyRef = useRef<string | null>(null);

    const pinnedEntry = useMemo(() => {
      if (contentMode !== "players" || !pinnedPlayerKey) return null;
      const fullDivIndex = rawPlayerList.findIndex(
        (item) =>
          !(item as { isDivider?: boolean }).isDivider &&
          item.pKey === pinnedPlayerKey,
      );
      if (fullDivIndex !== -1) {
        const item = rawPlayerList[fullDivIndex] as PlayerProfile & {
          currentRank?: string | number;
        };
        return {
          inCurrentDiv: true as const,
          targetGen: gen,
          name: item.name,
          rank: item.currentRank,
        };
      }
      const meta = atMet?.[pinnedPlayerKey];
      if (!meta) return null;
      const targetGen: "M" | "F" = meta.gender === "F" ? "F" : "M";
      if (targetGen === gen) return null;
      return {
        inCurrentDiv: false as const,
        targetGen,
        name: meta.name,
        rank: undefined,
      };
    }, [contentMode, pinnedPlayerKey, rawPlayerList, atMet, gen]);

    useEffect(() => {
      const targetKey = pendingJumpKeyRef.current;
      if (!targetKey || contentMode !== "players") {
        return;
      }
      const idx = playerList.findIndex(
        (item) =>
          !(item as { isDivider?: boolean }).isDivider &&
          item.pKey === targetKey,
      );
      if (idx === -1) return;
      pendingJumpKeyRef.current = null;
      const raf = requestAnimationFrame(() => {
        tableRef.current?.scrollToIndex(idx, "center");
        triggerPinnedFlash(targetKey);
      });
      return () => cancelAnimationFrame(raf);
    }, [playerList, contentMode, triggerPinnedFlash]);

    const listColumns =
      contentMode === "setters"
        ? setterColumns
        : contentMode === "clubs"
          ? clubColumns
          : playerColumns;

    const itemClick = React.useCallback(
      (item: PlayerProfile | SetterProfile | TeamProfile) => {
        if (contentMode === "setters") {
          handleSetterClick(item as SetterProfile);
        } else if (contentMode === "clubs") {
          handleClubClick(item as TeamProfile);
        } else {
          handlePlayerClick(item as PlayerProfile);
        }
      },
      [contentMode, handlePlayerClick, handleSetterClick, handleClubClick],
    );

    const middleLabel =
      uiMode === "setters"
        ? "SETTER"
        : uiMode === "clubs"
          ? uiClubType === "teams"
            ? "TEAM / CREW"
            : "GYM / HUB"
          : "PLAYER";

    const searchSubtext = ({
      searchedData,
    }: {
      searchedData: (PlayerProfile | SetterProfile | TeamProfile)[];
    }) => {
      const filteredIdx =
        uiMode === "players" && pinnedEntry?.inCurrentDiv && pinnedPlayerKey
          ? searchedData.findIndex(
              (item) =>
                !(item as { isDivider?: boolean }).isDivider &&
                (item as PlayerProfile).pKey === pinnedPlayerKey,
            )
          : -1;

      const handleJumpToPinned = () => {
        if (!pinnedEntry || !pinnedPlayerKey) return;
        if (!pinnedEntry.inCurrentDiv) {
          pendingJumpKeyRef.current = pinnedPlayerKey;
          handleGenChange(pinnedEntry.targetGen);
          return;
        }
        if (filteredIdx !== -1) {
          tableRef.current?.scrollToIndex(filteredIdx, "center");
          triggerPinnedFlash(pinnedPlayerKey);
        } else {
          pendingJumpKeyRef.current = pinnedPlayerKey;
        }
      };

      if (uiMode === "hof") {
        return (
          <p className="text-[10px] sm:text-[11px] font-bold text-zinc-500 tracking-wider uppercase pt-0.5">
            Career milestones, streaks &amp; country medals · 10+ courses min.
            for Men&apos;s Top LQ &amp; CR % (4+ Women&apos;s)
          </p>
        );
      }

      return (
        <div className="flex flex-col gap-2 pt-0.5 w-full">
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            {uiMode === "players" ? (
              <p className="text-[10px] sm:text-[11px] font-bold text-zinc-500 tracking-wider uppercase">
                LQ = (Course Record ÷ Time) × 100 ·{" "}
                {eventType === "2026"
                  ? `Run ${uiGen === "F" ? "3+" : "5+"} courses to rank (else UR)`
                  : `Run ${uiGen === "F" ? "4+" : "8+"} courses to rank (else UR)`}
              </p>
            ) : uiMode === "clubs" ? (
              <p className="text-[10px] sm:text-[11px] font-bold text-zinc-500 tracking-wider uppercase">
                {uiClubType === "teams"
                  ? "Teams & crews ranked by cumulative verified roster points"
                  : "Home gyms & training hubs ranked by cumulative verified roster points"}
              </p>
            ) : (
              <p className="text-[10px] sm:text-[11px] font-bold text-zinc-500 tracking-wider uppercase">
                Impact = total verified runs logged on courses you set
              </p>
            )}

            {uiMode === "players" && pinnedEntry && (
              <div className="flex items-center gap-1.5 ml-auto">
                <button
                  type="button"
                  onClick={handleJumpToPinned}
                  className={cn(
                    "inline-flex items-center gap-1.5 px-2.5 min-h-[44px] sm:min-h-[32px] rounded-lg border text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                    isDark
                      ? "bg-orange-500/10 border-orange-500/25 text-orange-400 hover:bg-orange-500/20"
                      : "bg-orange-50 border-orange-500/25 text-orange-600 hover:bg-orange-100/80",
                  )}
                >
                  <Crosshair size={12} />
                  <span className="truncate max-w-[160px]">
                    {pinnedEntry.name}
                    {pinnedEntry.rank && pinnedEntry.rank !== "UR"
                      ? ` (#${pinnedEntry.rank})`
                      : !pinnedEntry.inCurrentDiv
                        ? ` (${pinnedEntry.targetGen === "F" ? "W" : "M"})`
                        : ""}
                  </span>
                </button>
              </div>
            )}
          </div>
          {uiMode === "players" && !pinnedPlayerKey && (
            <HomePinPromptCard theme={theme} compact />
          )}
        </div>
      );
    };

    return (
      <AnimatedListView
        title="RANKINGS"
        hideTitle={true}
        theme={theme}
        viewType="hairline"
        tableRef={tableRef}
        data={listData}
        highlightedKey={highlightedKey}
        searchPlaceholder={
          uiMode === "hof"
            ? undefined
            : uiMode === "setters"
              ? "Search setters, cities, countries..."
              : uiMode === "clubs"
                ? uiClubType === "teams"
                  ? "Search teams, crews, athletes..."
                  : "Search gyms, cities, athletes..."
                : "Search athletes, cities, clubs..."
        }
        searchSubtext={searchSubtext}
        isLoading={isLoading}
        onItemClick={itemClick}
        middleLabel={middleLabel}
        columns={
          listColumns as unknown as Array<{
            key: string;
            label: React.ReactNode;
            getValue?: (
              item: PlayerProfile | SetterProfile | TeamProfile,
            ) => React.ReactNode;
            headerControl?: React.ReactNode;
          }>
        }
        categoryName={uiMode === "clubs" ? "Teams" : "Players"}
        topControls={
          <InspectorSegmentedControl
            options={[
              { label: "PLAYERS", value: "players" },
              { label: "SETTERS", value: "setters" },
              { label: "CLUBS", value: "clubs" },
              { label: "HOF", value: "hof" },
            ]}
            value={uiMode}
            onChange={handleModeChange}
            theme={theme}
            ariaLabel="Ranking category"
            roleVariant="tablist"
            fullWidth
            className="w-full md:w-[324px]"
          />
        }
        headerControls={
          uiMode === "players" ? (
            <div className="flex items-center justify-between md:justify-end gap-1.5 w-full md:w-auto shrink-0">
              <InspectorSegmentedControl
                options={[
                  { label: "ALL-TIME", value: "all-time", ariaLabel: "All-Time rankings" },
                  { label: "2026", value: "2026", ariaLabel: "2026 season rankings" },
                ]}
                value={eventType}
                onChange={setEventType}
                theme={theme}
                ariaLabel="Season filter"
                roleVariant="tablist"
                className="shrink-0"
              />
              <InspectorSegmentedControl
                options={[
                  { label: "MEN", value: "M", ariaLabel: "Men's division" },
                  { label: "WOMEN", value: "F", ariaLabel: "Women's division" },
                ]}
                value={uiGen}
                onChange={handleGenChange}
                theme={theme}
                ariaLabel="Gender division"
                roleVariant="tablist"
                className="shrink-0"
              />
            </div>
          ) : uiMode === "clubs" ? (
            <div className="flex items-center justify-between md:justify-end gap-1.5 w-full md:w-auto shrink-0">
              <InspectorSegmentedControl
                options={[
                  { label: "ALL-TIME", value: "all-time", ariaLabel: "All-Time club rankings" },
                  { label: "2026", value: "2026", ariaLabel: "2026 season club rankings" },
                ]}
                value={eventType}
                onChange={setEventType}
                theme={theme}
                ariaLabel="Club season filter"
                roleVariant="tablist"
                className="shrink-0"
              />
              <InspectorSegmentedControl
                options={[
                  { label: "GYMS", value: "gyms", ariaLabel: "Gyms leaderboard" },
                  { label: "TEAMS", value: "teams", ariaLabel: "Teams leaderboard" },
                ]}
                value={uiClubType}
                onChange={handleClubTypeChange}
                theme={theme}
                ariaLabel="Club type"
                roleVariant="tablist"
                className="shrink-0"
              />
            </div>
          ) : undefined
        }
        footer={
          <CompactPromoFooter
            scope="page"
            entityKey={`page:rankings:${uiMode}`}
            theme={theme}
          />
        }
      >
        {contentMode === "hof" ? (
          <React.Suspense fallback={<HOFSkeleton theme={theme} />}>
            <LazyASRHOF
              embedded
              theme={theme}
              onEntityClick={navigateToEntity}
            />
          </React.Suspense>
        ) : undefined}
      </AnimatedListView>
    );
  },
);
