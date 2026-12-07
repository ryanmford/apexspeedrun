import React, { useState, useEffect, useMemo, useRef, startTransition } from "react";
import { useLocation } from "react-router-dom";
import { Crosshair, Globe, X } from "lucide-react";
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
  normalizeCountryKey,
  normalizeForSearch,
  pruneOrphanedDividers,
  resolvePlayerCountries,
  scrollToTopSmooth,
} from "../../lib/asr-utils";
import { useDataStore } from "../../store/useDataStore";
import { useAppStore } from "../../store/useAppStore";
import {
  useAppNavigation,
  usePlayerList,
  useTeamList,
  useURLState,
} from "../../hooks/useDerivedData";

type RankingMode = "players" | "setters" | "gyms" | "teams";
type PlayerSortKey = "rating" | "pts" | "courses" | "runs" | "wins";
type SetterSortKey = "impact" | "sets";
type TeamSortKey = "pts" | "ptsPerPlayer" | "playersCount" | "runsCount";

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

const TEAM_SORT_OPTIONS: ReadonlyArray<InspectorSortOption<TeamSortKey>> = [
  {
    value: "pts",
    label: "POINTS",
    desc: "Cumulative roster points",
  },
  {
    value: "ptsPerPlayer",
    label: "PTS / PLAYER",
    desc: "Average points per contributing athlete",
  },
  {
    value: "playersCount",
    label: "PLAYERS",
    desc: "Active contributing athletes",
  },
  {
    value: "runsCount",
    label: "RUNS",
    desc: "Total verified roster runs",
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

function isValidTeamSort(val: string | null): val is TeamSortKey {
  return (
    val === "pts" ||
    val === "ptsPerPlayer" ||
    val === "playersCount" ||
    val === "runsCount"
  );
}

function getTeamPlayerCount(t: TeamProfile): number {
  return t.playersCount ?? t.players?.length ?? 0;
}

function getTeamPtsPerPlayer(t: TeamProfile): number {
  const count = getTeamPlayerCount(t);
  return count > 0 ? (t.pts || 0) / count : 0;
}

function resolveRankingItemCountries(
  item: PlayerProfile | SetterProfile | TeamProfile,
  mode: RankingMode,
  atMet?: Record<string, PlayerProfile>,
) {
  if (mode === "players") {
    return resolvePlayerCountries(item as PlayerProfile);
  }
  if (mode === "setters") {
    const s = item as SetterProfile;
    const direct = resolvePlayerCountries(s);
    if (direct.length > 0) return direct;
    const athlete = s.pKey ? atMet?.[s.pKey] : undefined;
    return resolvePlayerCountries(athlete);
  }
  const t = item as TeamProfile;
  const direct = resolvePlayerCountries(t);
  if (direct.length > 0) return direct;
  const locTail = t.location ? t.location.split(",").pop()?.trim() : "";
  if (locTail) {
    return resolvePlayerCountries({ countryName: locTail, flag: t.flag });
  }
  return [];
}

export const RankingsView = React.memo(
  ({ theme }: { theme: "light" | "dark" }) => {
    const isLoading = useDataStore((s) => s.isLoading);
    const atMet = useDataStore((s) => s.atMet);
    const settersList = useDataStore((s) => s.settersList);
    const gen = useAppStore((s) => s.gen);
    const setGen = useAppStore((s) => s.setGen);
    const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);
    const setTeamCategory = useAppStore((s) => s.setTeamCategory);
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
    const selectedCountry = (searchParams.get("country") || "").trim();
    const rawSort = searchParams.get("sort");
    const playerSort: PlayerSortKey = isValidPlayerSort(rawSort)
      ? rawSort
      : "rating";
    const setterSort: SetterSortKey = rawSort === "sets" ? "sets" : "impact";
    const teamSort: TeamSortKey = isValidTeamSort(rawSort) ? rawSort : "pts";
    const sortDir: "asc" | "desc" =
      searchParams.get("dir") === "asc" ? "asc" : "desc";

    const pathMode: RankingMode | null = location.pathname.includes("/setters")
      ? "setters"
      : location.pathname.includes("/teams")
        ? "teams"
        : location.pathname.includes("/gyms")
          ? "gyms"
          : location.pathname.includes("/players")
            ? "players"
            : null;
    const initialMode: RankingMode =
      queryMode === "setters" ||
      queryMode === "teams" ||
      queryMode === "gyms" ||
      queryMode === "players"
        ? queryMode
        : pathMode || "players";

    // Separate immediate active-pill highlight from heavy list re-render via React.startTransition
    const [uiMode, setUiMode] = useState<RankingMode>(initialMode);
    const [contentMode, setContentMode] = useState<RankingMode>(initialMode);
    const [uiGen, setUiGen] = useState<"M" | "F">(
      queryGen === "F" || queryGen === "W" ? "F" : queryGen === "M" ? "M" : gen,
    );

    // Sync initial/shared ?gen= URL param into store
    useEffect(() => {
      if (queryGen === "F" || queryGen === "W") {
        if (gen !== "F") setGen("F");
      } else if (queryGen === "M") {
        if (gen !== "M") setGen("M");
      }
    }, [queryGen, gen, setGen]);

    useEffect(() => {
      setUiGen(gen);
    }, [gen]);

    useEffect(() => {
      const nextMode: RankingMode | null =
        queryMode === "setters" ||
        queryMode === "teams" ||
        queryMode === "gyms" ||
        queryMode === "players"
          ? queryMode
          : pathMode;
      if (nextMode) {
        setUiMode(nextMode);
        startTransition(() => {
          setContentMode(nextMode);
        });
      }
    }, [queryMode, pathMode]);

    useEffect(() => {
      if (contentMode === "gyms") setTeamCategory("gyms");
      if (contentMode === "teams") setTeamCategory("teams");
    }, [contentMode, setTeamCategory]);

    const rawPlayerList = usePlayerList();
    const rawTeamList = useTeamList();

    // Available countries in current active tab (players, setters, gyms, or teams)
    const countryOptions = useMemo(() => {
      const counts = new Map<
        string,
        { key: string; name: string; count: number; flag: string }
      >();
      const sourcePool: ReadonlyArray<PlayerProfile | SetterProfile | TeamProfile> =
        contentMode === "setters"
          ? settersList || []
          : contentMode === "gyms" || contentMode === "teams"
            ? rawTeamList
            : rawPlayerList;

      for (const item of sourcePool) {
        if ((item as { isDivider?: boolean }).isDivider) continue;
        const countries = resolveRankingItemCountries(item, contentMode, atMet);
        for (const c of countries) {
          const existing = counts.get(c.key);
          if (existing) {
            existing.count += 1;
            if (!existing.flag && c.flag) existing.flag = c.flag;
          } else {
            counts.set(c.key, {
              key: c.key,
              name: c.name,
              count: 1,
              flag: c.flag,
            });
          }
        }
      }
      return Array.from(counts.values()).sort(
        (a, b) => b.count - a.count || a.name.localeCompare(b.name),
      );
    }, [rawPlayerList, rawTeamList, settersList, contentMode, atMet]);

    const activeCountryKey = useMemo(
      () => normalizeCountryKey(selectedCountry),
      [selectedCountry],
    );

    const selectedCountryValue = useMemo(() => {
      if (!activeCountryKey) return "";
      return countryOptions.find((c) => c.key === activeCountryKey)?.name || "";
    }, [activeCountryKey, countryOptions]);

    // Clear ?country= only when division/gender switch leaves zero matches AFTER data has loaded
    useEffect(() => {
      if (!selectedCountry || countryOptions.length === 0) return;
      const stillExists = Boolean(
        activeCountryKey && countryOptions.some((c) => c.key === activeCountryKey),
      );
      if (!stillExists) {
        setSearchParams(
          (prev) => {
            if (!prev.has("country")) return prev;
            const next = new URLSearchParams(prev);
            next.delete("country");
            return next;
          },
          { replace: true, preventScrollReset: true },
        );
      }
    }, [activeCountryKey, countryOptions, selectedCountry, setSearchParams]);

    const playerList = useMemo(() => {
      let working = rawPlayerList;
      if (activeCountryKey) {
        working = pruneOrphanedDividers(
          working.filter((item) => {
            if ((item as { isDivider?: boolean }).isDivider) return true;
            return resolvePlayerCountries(item).some(
              (c) => c.key === activeCountryKey,
            );
          }),
        );
      }

      const isDefaultOrder = playerSort === "rating" && sortDir === "desc";
      if (isDefaultOrder) return working;

      const athletesOnly = working.filter(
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

      return [...athletesOnly].sort((a, b) => {
        const diff = getMetric(b) - getMetric(a);
        if (Math.abs(diff) > 0.000001) {
          return sortDir === "asc" ? -diff : diff;
        }
        const ratingDiff = (b.rating || 0) - (a.rating || 0);
        if (Math.abs(ratingDiff) > 0.000001) return ratingDiff;
        return (b.runs || 0) - (a.runs || 0);
      });
    }, [rawPlayerList, activeCountryKey, playerSort, sortDir]);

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

      let filteredBase = base;
      if (activeCountryKey) {
        filteredBase = base.filter((s) =>
          resolveRankingItemCountries(s, "setters", atMet).some(
            (c) => c.key === activeCountryKey,
          ),
        );
      }

      if (setterSort === "impact" && sortDir === "desc" && !activeCountryKey) {
        return filteredBase;
      }

      const sorted = [...filteredBase].sort((a, b) => {
        const valA = setterSort === "sets" ? a.sets || 0 : a.impact || 0;
        const valB = setterSort === "sets" ? b.sets || 0 : b.impact || 0;
        const diff = valB - valA;
        if (diff !== 0) return sortDir === "asc" ? -diff : diff;
        return (b.impact || 0) - (a.impact || 0);
      });

      return sorted.map((s, idx) => ({
        ...s,
        currentRank: sortDir === "desc" ? idx + 1 : s.currentRank,
      }));
    }, [settersList, setterSort, sortDir, atMet, activeCountryKey]);

    const teamList = useMemo(() => {
      let working = rawTeamList;
      if (activeCountryKey) {
        working = working.filter((t) =>
          resolveRankingItemCountries(t, contentMode, atMet).some(
            (c) => c.key === activeCountryKey,
          ),
        );
      }

      const isDefaultOrder = teamSort === "pts" && sortDir === "desc" && !activeCountryKey;
      if (isDefaultOrder) return working;

      const getTeamMetric = (t: TeamProfile): number => {
        switch (teamSort) {
          case "ptsPerPlayer":
            return getTeamPtsPerPlayer(t);
          case "playersCount":
            return getTeamPlayerCount(t);
          case "runsCount":
            return t.runsCount || 0;
          case "pts":
          default:
            return t.pts || 0;
        }
      };

      const sorted = [...working].sort((a, b) => {
        const diff = getTeamMetric(b) - getTeamMetric(a);
        if (Math.abs(diff) > 0.000001) {
          return sortDir === "asc" ? -diff : diff;
        }
        return (b.pts || 0) - (a.pts || 0);
      });

      return sorted.map((t, idx) => ({
        ...t,
        currentRank: sortDir === "desc" ? idx + 1 : t.currentRank,
      }));
    }, [rawTeamList, activeCountryKey, contentMode, atMet, teamSort, sortDir]);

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

    const handleTeamClick = React.useCallback(
      (t: TeamProfile) => {
        const entityType =
          t.category === "gyms" || contentMode === "gyms" ? "gym" : "team";
        navigateToEntity(entityType, t);
      },
      [navigateToEntity, contentMode],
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

    const handleTeamSortSelect = React.useCallback(
      (nextSort: TeamSortKey) => {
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

    const handleCountryChange = React.useCallback(
      (nextCountry: string) => {
        startTransition(() => {
          setSearchParams(
            (prev) => {
              const next = new URLSearchParams(prev);
              if (nextCountry) next.set("country", nextCountry);
              else next.delete("country");
              return next;
            },
            { replace: true, preventScrollReset: true },
          );
        });
      },
      [setSearchParams],
    );

    const playerColumns = React.useMemo(() => {
      const dirArrow = sortDir === "asc" ? " ↑" : " ↓";
      if (playerSort === "pts") {
        return [
          {
            label: `POINTS${dirArrow}`,
            key: "pts",
            isActiveSort: true,
            onHeaderClick: handleToggleSortDir,
            headerTitle: "Toggle Points sort direction",
            getValue: (p: PlayerProfile) => (p.pts || 0).toFixed(2),
          },
        ];
      }
      if (playerSort === "courses") {
        return [
          {
            label: `COURSES${dirArrow}`,
            key: "courses",
            isActiveSort: true,
            onHeaderClick: handleToggleSortDir,
            headerTitle: "Toggle Courses sort direction",
            getValue: (p: PlayerProfile) => String(p.courses || 0),
          },
        ];
      }
      if (playerSort === "runs") {
        return [
          {
            label: `RUNS${dirArrow}`,
            key: "runs",
            isActiveSort: true,
            onHeaderClick: handleToggleSortDir,
            headerTitle: "Toggle Runs sort direction",
            getValue: (p: PlayerProfile) => String(p.runs || 0),
          },
        ];
      }
      if (playerSort === "wins") {
        return [
          {
            label: `WRs${dirArrow}`,
            key: "wins",
            isActiveSort: true,
            onHeaderClick: handleToggleSortDir,
            headerTitle: "Toggle World Records sort direction",
            getValue: (p: PlayerProfile) => String(p.wins || 0),
          },
        ];
      }
      return [
        {
          label: sortDir === "asc" ? "LQ ↑" : "LQ",
          key: "rating",
          isActiveSort: sortDir === "asc",
          onHeaderClick: handleToggleSortDir,
          headerTitle: "Toggle LQ sort direction",
          getValue: (p: PlayerProfile) => (p.rating || 0).toFixed(2),
        },
      ];
    }, [playerSort, sortDir, handleToggleSortDir]);

    const setterColumns = React.useMemo(() => {
      const dirArrow = sortDir === "asc" ? " ↑" : "";
      if (setterSort === "sets") {
        return [
          {
            label: `SETS${sortDir === "asc" ? " ↑" : " ↓"}`,
            key: "sets",
            isActiveSort: true,
            onHeaderClick: handleToggleSortDir,
            headerTitle: "Toggle Courses Set sort direction",
            getValue: (s: SetterProfile) => String(s.sets || 0),
          },
        ];
      }
      return [
        {
          label: `IMPACT${dirArrow}`,
          key: "impact",
          isActiveSort: sortDir === "asc",
          onHeaderClick: handleToggleSortDir,
          headerTitle: "Total runs logged across courses set by this setter",
          getValue: (s: SetterProfile) => String(s.impact || 0),
        },
      ];
    }, [setterSort, sortDir, handleToggleSortDir]);

    const teamColumns = React.useMemo(() => {
      const dirArrow = sortDir === "asc" ? " ↑" : " ↓";
      if (teamSort === "ptsPerPlayer") {
        return [
          {
            label: `PTS/PLAYER${dirArrow}`,
            key: "ptsPerPlayer",
            isActiveSort: true,
            onHeaderClick: handleToggleSortDir,
            headerTitle: "Toggle Points per Player sort direction",
            getValue: (t: TeamProfile) => getTeamPtsPerPlayer(t).toFixed(2),
          },
        ];
      }
      if (teamSort === "playersCount") {
        return [
          {
            label: `PLAYERS${dirArrow}`,
            key: "playersCount",
            isActiveSort: true,
            onHeaderClick: handleToggleSortDir,
            headerTitle: "Toggle Roster Size sort direction",
            getValue: (t: TeamProfile) => String(getTeamPlayerCount(t)),
          },
        ];
      }
      if (teamSort === "runsCount") {
        return [
          {
            label: `RUNS${dirArrow}`,
            key: "runsCount",
            isActiveSort: true,
            onHeaderClick: handleToggleSortDir,
            headerTitle: "Toggle Total Runs sort direction",
            getValue: (t: TeamProfile) => String(t.runsCount || 0),
          },
        ];
      }
      return [
        {
          label: sortDir === "asc" ? "POINTS ↑" : "POINTS",
          key: "pts",
          isActiveSort: sortDir === "asc",
          onHeaderClick: handleToggleSortDir,
          headerTitle: "Toggle Points sort direction",
          getValue: (t: TeamProfile) => (t.pts || 0).toFixed(2),
        },
      ];
    }, [teamSort, sortDir, handleToggleSortDir]);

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
      if (contentMode === "teams" || contentMode === "gyms") return teamList;
      return playerList;
    }, [contentMode, formattedSetters, playerList, teamList]);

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

    const activeQuery = searchParams.get("q") || "";

    useEffect(() => {
      const targetKey = pendingJumpKeyRef.current;
      if (!targetKey || contentMode !== "players" || activeQuery || selectedCountry) {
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
    }, [playerList, contentMode, activeQuery, selectedCountry, triggerPinnedFlash]);

    const listColumns =
      contentMode === "players"
        ? playerColumns
        : contentMode === "setters"
          ? setterColumns
          : teamColumns;

    const itemClick = React.useCallback(
      (item: PlayerProfile | SetterProfile | TeamProfile) => {
        if (contentMode === "players") {
          handlePlayerClick(item as PlayerProfile);
        } else if (contentMode === "setters") {
          handleSetterClick(item as SetterProfile);
        } else {
          handleTeamClick(item as TeamProfile);
        }
      },
      [contentMode, handlePlayerClick, handleSetterClick, handleTeamClick],
    );

    const searchPlaceholder =
      uiMode === "players"
        ? "Search players..."
        : uiMode === "setters"
          ? "Search course setters..."
          : uiMode === "gyms"
            ? "Search gyms..."
            : "Search teams...";

    const middleLabel =
      uiMode === "players"
        ? "PLAYER"
        : uiMode === "setters"
          ? "SETTER"
          : uiMode === "gyms"
            ? "GYM"
            : "TEAM";

    const renderCountrySelect = () => {
      if (countryOptions.length <= 1) return null;
      return (
        <div className="inline-flex items-center gap-1">
          <div
            className={cn(
              "relative inline-flex items-center rounded-lg border transition-colors",
              selectedCountryValue
                ? isDark
                  ? "bg-orange-500/12 border-orange-500/35 text-orange-300"
                  : "bg-orange-50 border-orange-500/35 text-orange-700"
                : isDark
                  ? "bg-zinc-900 border-white/[0.08] text-zinc-300"
                  : "bg-zinc-100 border-black/[0.08] text-zinc-700",
            )}
          >
            <Globe
              size={12}
              className="ml-2.5 shrink-0 opacity-70 pointer-events-none"
            />
            <select
              aria-label={`Filter ${uiMode} by country`}
              value={selectedCountryValue}
              onChange={(e) => handleCountryChange(e.target.value)}
              className={cn(
                "appearance-none bg-transparent pl-1.5 pr-6 min-h-[44px] sm:min-h-[32px] text-[16px] font-bold tracking-tight cursor-pointer outline-none max-w-[185px] truncate",
                isDark ? "text-zinc-100" : "text-zinc-900",
              )}
            >
              <option
                value=""
                className={isDark ? "bg-zinc-950 text-zinc-100" : "bg-white text-zinc-900"}
              >
                All Countries ({countryOptions.length})
              </option>
              {countryOptions.map((c) => (
                <option
                  key={c.key}
                  value={c.name}
                  className={isDark ? "bg-zinc-950 text-zinc-100" : "bg-white text-zinc-900"}
                >
                  {c.flag ? `${c.flag} ` : ""}
                  {c.name} ({c.count})
                </option>
              ))}
            </select>
          </div>
          {selectedCountryValue && (
            <button
              type="button"
              onClick={() => handleCountryChange("")}
              aria-label="Clear country filter"
              className={cn(
                "min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] rounded-lg border inline-flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                isDark
                  ? "bg-zinc-900 border-white/[0.08] text-zinc-400 hover:text-white"
                  : "bg-zinc-100 border-black/[0.08] text-zinc-600 hover:text-black",
              )}
            >
              <X size={13} />
            </button>
          )}
        </div>
      );
    };

    const searchSubtext = ({
      searchedData,
      search,
      clearSearch,
    }: {
      searchedData: (PlayerProfile | SetterProfile | TeamProfile)[];
      search: string;
      clearSearch: () => void;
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
          if (search) clearSearch();
          if (selectedCountry) handleCountryChange("");
          handleGenChange(pinnedEntry.targetGen);
          return;
        }
        if (filteredIdx !== -1) {
          tableRef.current?.scrollToIndex(filteredIdx, "center");
          triggerPinnedFlash(pinnedPlayerKey);
        } else {
          pendingJumpKeyRef.current = pinnedPlayerKey;
          if (search) clearSearch();
          if (selectedCountry) handleCountryChange("");
        }
      };

      return (
        <div className="flex flex-col gap-2 pt-0.5 w-full">
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              {uiMode === "players" ? (
                <p className="text-[10px] sm:text-[11px] font-bold text-zinc-500 tracking-wider uppercase">
                  {eventType === "2026"
                    ? `Run ${uiGen === "F" ? "3+" : "5+"} courses to qualify`
                    : `Run ${uiGen === "F" ? "4+" : "8+"} courses to qualify`}
                </p>
              ) : uiMode === "setters" ? (
                <p className="text-[10px] sm:text-[11px] font-bold text-zinc-500 tracking-wider uppercase">
                  Ranked by verified runs across courses set
                </p>
              ) : (
                <p className="text-[10px] sm:text-[11px] font-bold text-zinc-500 tracking-wider uppercase">
                  {eventType === "2026" ? "2026 season roster points" : "All-time cumulative roster points"}
                </p>
              )}

              {renderCountrySelect()}
            </div>

            {uiMode === "players" && pinnedEntry && (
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
                <span className="truncate max-w-[180px]">
                  {pinnedEntry.name}
                  {pinnedEntry.rank && pinnedEntry.rank !== "UR"
                    ? ` (#${pinnedEntry.rank})`
                    : !pinnedEntry.inCurrentDiv
                      ? ` (${pinnedEntry.targetGen === "F" ? "W" : "M"})`
                      : ""}
                </span>
              </button>
            )}
          </div>
          {uiMode === "players" && !pinnedPlayerKey && (
            <HomePinPromptCard theme={theme} compact />
          )}
        </div>
      );
    };

    const seasonToggle = uiMode !== "setters" && (
      <InspectorSegmentedControl
        options={[
          { label: "AT", value: "all-time", ariaLabel: "All-Time rankings" },
          { label: "2026", value: "2026", ariaLabel: "2026 season rankings" },
        ]}
        value={eventType}
        onChange={setEventType}
        theme={theme}
        ariaLabel="Season filter"
        roleVariant="tablist"
        className="shrink-0"
      />
    );

    return (
      <AnimatedListView
        title="RANKINGS"
        hideTitle={true}
        theme={theme}
        viewType="hairline"
        tableRef={tableRef}
        data={listData}
        highlightedKey={highlightedKey}
        searchPlaceholder={searchPlaceholder}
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
            onHeaderClick?: () => void;
            isActiveSort?: boolean;
            headerTitle?: string;
          }>
        }
        categoryName={contentMode === "players" ? "Players" : "Teams"}
        topControls={
          <InspectorSegmentedControl
            options={[
              { label: "PLAYERS", value: "players" },
              { label: "SETTERS", value: "setters" },
              { label: "GYMS", value: "gyms" },
              { label: "TEAMS", value: "teams" },
            ]}
            value={uiMode}
            onChange={handleModeChange}
            theme={theme}
            ariaLabel="Ranking category"
            roleVariant="tablist"
            fullWidth
            className="w-full max-w-[360px] md:w-[330px]"
          />
        }
        headerControls={
          uiMode === "players" ? (
            <div className="flex items-center gap-1.5 shrink-0">
              {seasonToggle}
              <InspectorSegmentedControl
                options={[
                  { label: "M", value: "M", ariaLabel: "Men's division" },
                  { label: "W", value: "F", ariaLabel: "Women's division" },
                ]}
                value={uiGen}
                onChange={handleGenChange}
                theme={theme}
                ariaLabel="Gender division"
                roleVariant="tablist"
                className="shrink-0"
              />
              <InspectorSortMenu
                options={PLAYER_SORT_OPTIONS}
                value={playerSort}
                direction={sortDir}
                onSelect={handlePlayerSortSelect}
                onToggleDirection={handleToggleSortDir}
                theme={theme}
                ariaLabel="Sort players by"
              />
            </div>
          ) : uiMode === "setters" ? (
            <InspectorSortMenu
              options={SETTER_SORT_OPTIONS}
              value={setterSort}
              direction={sortDir}
              onSelect={handleSetterSortSelect}
              onToggleDirection={handleToggleSortDir}
              theme={theme}
              ariaLabel="Sort setters by"
            />
          ) : (
            <div className="flex items-center gap-1.5 shrink-0">
              {seasonToggle}
              <InspectorSortMenu
                options={TEAM_SORT_OPTIONS}
                value={teamSort}
                direction={sortDir}
                onSelect={handleTeamSortSelect}
                onToggleDirection={handleToggleSortDir}
                theme={theme}
                ariaLabel={`Sort ${uiMode} by`}
              />
            </div>
          )
        }
        footer={
          <CompactPromoFooter
            scope="page"
            entityKey={`page:rankings:${uiMode}`}
            theme={theme}
          />
        }
      />
    );
  },
);

