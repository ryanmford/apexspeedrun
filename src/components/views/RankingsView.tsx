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
import { PlayerProfile, SetterProfile } from "../../types";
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
  useURLState,
} from "../../hooks/useDerivedData";

const LazyASRHOF = React.lazy(() =>
  import("./ASRHOF").then((m) => ({ default: m.ASRHOF })),
);

type RankingMode = "players" | "setters" | "hof";
type PlayerSortKey = "rating" | "pts" | "courses" | "runs" | "wins";
type SetterSortKey = "impact" | "sets";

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
    const rawSort = searchParams.get("sort");
    const playerSort: PlayerSortKey = isValidPlayerSort(rawSort)
      ? rawSort
      : "rating";
    const setterSort: SetterSortKey = rawSort === "sets" ? "sets" : "impact";
    const sortDir: "asc" | "desc" =
      searchParams.get("dir") === "asc" ? "asc" : "desc";

    const pathMode: RankingMode | null = location.pathname.includes("/setters")
      ? "setters"
      : location.pathname.includes("/players")
        ? "players"
        : null;
    const normalizedQueryMode: RankingMode | null =
      queryMode === "hof" || queryMode === "records"
        ? "hof"
        : queryMode === "setters" || queryMode === "players"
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

    const playerList = useMemo(() => {
      const isDefaultOrder = playerSort === "rating" && sortDir === "desc";
      if (isDefaultOrder) return rawPlayerList;

      const athletesOnly = rawPlayerList.filter(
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
    }, [rawPlayerList, playerSort, sortDir]);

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
        currentRank: sortDir === "desc" ? idx + 1 : s.currentRank,
      }));
    }, [settersList, setterSort, sortDir, atMet]);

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
              next.delete("country");
              if (newMode !== "hof") {
                next.delete("cat");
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

    const listData = React.useMemo<(PlayerProfile | SetterProfile)[]>(() => {
      if (contentMode === "setters") return formattedSetters;
      return playerList;
    }, [contentMode, formattedSetters, playerList]);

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
      contentMode === "setters" ? setterColumns : playerColumns;

    const itemClick = React.useCallback(
      (item: PlayerProfile | SetterProfile) => {
        if (contentMode === "setters") {
          handleSetterClick(item as SetterProfile);
        } else {
          handlePlayerClick(item as PlayerProfile);
        }
      },
      [contentMode, handlePlayerClick, handleSetterClick],
    );

    const middleLabel = uiMode === "setters" ? "SETTER" : "PLAYER";

    const searchSubtext = ({
      searchedData,
    }: {
      searchedData: (PlayerProfile | SetterProfile)[];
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
            for Top LQ &amp; WR %
          </p>
        );
      }

      return (
        <div className="flex flex-col gap-2 pt-0.5 w-full">
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            {uiMode === "players" ? (
              <p className="text-[10px] sm:text-[11px] font-bold text-zinc-500 tracking-wider uppercase">
                {eventType === "2026"
                  ? `Run ${uiGen === "F" ? "3+" : "5+"} courses to qualify`
                  : `Run ${uiGen === "F" ? "4+" : "8+"} courses to qualify`}
              </p>
            ) : (
              <p className="text-[10px] sm:text-[11px] font-bold text-zinc-500 tracking-wider uppercase">
                Ranked by verified runs across courses set
              </p>
            )}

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

    return (
      <AnimatedListView
        title="RANKINGS"
        hideTitle={true}
        theme={theme}
        viewType="hairline"
        tableRef={tableRef}
        data={listData}
        highlightedKey={highlightedKey}
        searchSubtext={searchSubtext}
        isLoading={isLoading}
        onItemClick={itemClick}
        middleLabel={middleLabel}
        columns={
          listColumns as unknown as Array<{
            key: string;
            label: React.ReactNode;
            getValue?: (item: PlayerProfile | SetterProfile) => React.ReactNode;
            headerControl?: React.ReactNode;
          }>
        }
        categoryName="Players"
        topControls={
          <InspectorSegmentedControl
            options={[
              { label: "PLAYERS", value: "players" },
              { label: "SETTERS", value: "setters" },
              { label: "HOF", value: "hof" },
            ]}
            value={uiMode}
            onChange={handleModeChange}
            theme={theme}
            ariaLabel="Ranking category"
            roleVariant="tablist"
            fullWidth
            className="w-full md:w-[290px]"
          />
        }
        headerControls={
          uiMode === "players" ? (
            <div className="flex items-center md:justify-end gap-1.5 w-full md:w-auto shrink-0">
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
