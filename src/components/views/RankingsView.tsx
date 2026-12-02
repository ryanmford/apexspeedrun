import React, { useState, useEffect, useMemo, useRef, startTransition } from "react";
import { useLocation } from "react-router-dom";
import { Crosshair } from "lucide-react";
import {
  CompactPromoFooter,
  InspectorSegmentedControl,
} from "../common/ASRPrimitives";
import { AnimatedListView } from "../common/AnimatedListView";
import type { ASRDataTableRef } from "../list/ASRDataTable";
import { PlayerProfile, TeamProfile } from "../../types";
import { cn, scrollToTopSmooth } from "../../lib/asr-utils";
import { useDataStore } from "../../store/useDataStore";
import { useAppStore } from "../../store/useAppStore";
import {
  useAppNavigation,
  usePlayerList,
  useTeamList,
  useURLState,
} from "../../hooks/useDerivedData";

type RankingMode = "players" | "gyms" | "teams";

export const RankingsView = React.memo(
  ({ theme }: { theme: "light" | "dark" }) => {
    const isLoading = useDataStore((s) => s.isLoading);
    const atMet = useDataStore((s) => s.atMet);
    const gen = useAppStore((s) => s.gen);
    const setGen = useAppStore((s) => s.setGen);
    const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);
    const setTeamCategory = useAppStore((s) => s.setTeamCategory);
    const { navigateToEntity, prefetchEntity } = useAppNavigation();
    const { eventType, searchParams, setSearchParams } = useURLState();
    const location = useLocation();
    const tableRef = useRef<ASRDataTableRef | null>(null);
    const isDark = theme === "dark";

    useEffect(() => {
      const timer = window.setTimeout(() => {
        prefetchEntity();
      }, 150);
      return () => window.clearTimeout(timer);
    }, [prefetchEntity]);

    const queryMode = searchParams.get("mode");
    const queryGen = searchParams.get("gen");
    const pathMode: RankingMode | null = location.pathname.includes("/teams")
      ? "teams"
      : location.pathname.includes("/gyms")
        ? "gyms"
        : location.pathname.includes("/players")
          ? "players"
          : null;
    const initialMode: RankingMode =
      pathMode ||
      (queryMode === "teams"
        ? "teams"
        : queryMode === "gyms"
          ? "gyms"
          : "players");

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
        queryMode === "teams" || queryMode === "gyms" || queryMode === "players"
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

    const playerList = usePlayerList();
    const teamList = useTeamList();

    const handlePlayerClick = React.useCallback(
      (p: PlayerProfile) => {
        navigateToEntity("player", p);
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

    const playerColumns = React.useMemo(
      () => [
        {
          label: "LQ",
          key: "rating",
          getValue: (p: PlayerProfile) => (p.rating || 0).toFixed(2),
        },
      ],
      [],
    );

    const teamColumns = React.useMemo(
      () => [
        {
          label: "POINTS",
          key: "pts",
          getValue: (t: TeamProfile) => (t.pts || 0).toFixed(2),
        },
      ],
      [],
    );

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
              if (newMode === "players") next.delete("mode");
              else next.set("mode", newMode);
              return next;
            },
            { replace: true, preventScrollReset: true },
          );
        });
        if (window.scrollY > 150) {
          scrollToTopSmooth();
        }
      },
      [setSearchParams],
    );

    const listData = React.useMemo(() => {
      if (contentMode === "teams" || contentMode === "gyms") return teamList;
      return playerList;
    }, [contentMode, playerList, teamList]);

    const pendingJumpKeyRef = useRef<string | null>(null);

    const pinnedEntry = useMemo(() => {
      if (contentMode !== "players" || !pinnedPlayerKey) return null;
      const index = playerList.findIndex(
        (item) =>
          !(item as { isDivider?: boolean }).isDivider &&
          item.pKey === pinnedPlayerKey,
      );
      if (index !== -1) {
        const item = playerList[index] as PlayerProfile & {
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
    }, [contentMode, pinnedPlayerKey, playerList, atMet, gen]);

    const activeQuery = searchParams.get("q") || "";

    useEffect(() => {
      const targetKey = pendingJumpKeyRef.current;
      if (!targetKey || contentMode !== "players" || activeQuery) return;
      const idx = playerList.findIndex(
        (item) =>
          !(item as { isDivider?: boolean }).isDivider &&
          item.pKey === targetKey,
      );
      if (idx === -1) return;
      pendingJumpKeyRef.current = null;
      const raf = requestAnimationFrame(() => {
        tableRef.current?.scrollToIndex(idx, "center");
      });
      return () => cancelAnimationFrame(raf);
    }, [playerList, contentMode, activeQuery]);

    const listColumns = contentMode === "players" ? playerColumns : teamColumns;
    const itemClick =
      contentMode === "players" ? handlePlayerClick : handleTeamClick;
    const searchPlaceholder =
      uiMode === "players"
        ? "Search players..."
        : uiMode === "gyms"
          ? "Search gyms..."
          : "Search teams...";
    const middleLabel =
      uiMode === "players" ? "PLAYER" : uiMode === "gyms" ? "GYM" : "TEAM";

    const searchSubtext =
      uiMode === "players"
        ? ({
            searchedData,
            search,
            clearSearch,
          }: {
            searchedData: (PlayerProfile | TeamProfile)[];
            search: string;
            clearSearch: () => void;
          }) => {
            const filteredIdx =
              pinnedEntry?.inCurrentDiv && pinnedPlayerKey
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
                handleGenChange(pinnedEntry.targetGen);
                return;
              }
              if (filteredIdx !== -1) {
                tableRef.current?.scrollToIndex(filteredIdx, "center");
              } else {
                pendingJumpKeyRef.current = pinnedPlayerKey;
                clearSearch();
              }
            };

            return (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 w-full">
                {eventType === "2026" ? (
                  <p className="text-[10px] sm:text-[11px] font-bold text-zinc-500 tracking-wider uppercase">
                    Run {uiGen === "F" ? "3+" : "5+"} courses to qualify
                  </p>
                ) : eventType === "all-time" ? (
                  <p className="text-[10px] sm:text-[11px] font-bold text-zinc-500 tracking-wider uppercase">
                    Run {uiGen === "F" ? "4+" : "8+"} courses to qualify
                  </p>
                ) : (
                  <span />
                )}
                {pinnedEntry && (
                  <button
                    type="button"
                    onClick={handleJumpToPinned}
                    className={cn(
                      "inline-flex items-center gap-1.5 px-2.5 min-h-[44px] sm:min-h-[32px] rounded-lg border text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                      isDark
                        ? "bg-blue-500/10 border-blue-500/25 text-blue-400 hover:bg-blue-500/20"
                        : "bg-blue-50 border-blue-500/25 text-blue-600 hover:bg-blue-100/80",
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
            );
          }
        : undefined;

    return (
      <AnimatedListView
        title="RANKINGS"
        hideTitle={true}
        theme={theme}
        viewType="hairline"
        tableRef={tableRef}
        data={listData}
        searchPlaceholder={searchPlaceholder}
        searchSubtext={searchSubtext}
        isLoading={isLoading}
        onItemClick={itemClick}
        middleLabel={middleLabel}
        columns={listColumns}
        categoryName={contentMode === "players" ? "Players" : "Teams"}
        topControls={
          <InspectorSegmentedControl
            options={[
              { label: "PLAYERS", value: "players" },
              { label: "GYMS", value: "gyms" },
              { label: "TEAMS", value: "teams" },
            ]}
            value={uiMode}
            onChange={handleModeChange}
            theme={theme}
            ariaLabel="Ranking category"
            roleVariant="tablist"
            fullWidth
            className="w-full max-w-[280px] md:w-[250px]"
          />
        }
        headerControls={
          uiMode === "players" ? (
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
          ) : undefined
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
