import React, { useState, useEffect, startTransition } from "react";
import { useLocation } from "react-router-dom";
import { ASRNeonToggle } from "../common/ASRNeonToggle";
import { AnimatedListView } from "../common/AnimatedListView";
import { PlayerProfile, TeamProfile } from "../../types";
import { scrollToTopSmooth } from "../../lib/asr-utils";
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
    const gen = useAppStore((s) => s.gen);
    const setGen = useAppStore((s) => s.setGen);
    const setTeamCategory = useAppStore((s) => s.setTeamCategory);
    const { navigateToEntity, prefetchEntity } = useAppNavigation();
    const { eventType, searchParams, setSearchParams } = useURLState();
    const location = useLocation();

    useEffect(() => {
      const timer = window.setTimeout(() => {
        prefetchEntity();
      }, 150);
      return () => window.clearTimeout(timer);
    }, [prefetchEntity]);

    const queryMode = searchParams.get("mode");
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
    const [uiGen, setUiGen] = useState<"M" | "F">(gen);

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
      (g: string) => {
        const nextGen = g as "M" | "F";
        setUiGen(nextGen);
        startTransition(() => {
          setGen(nextGen);
        });
        if (window.scrollY > 150) {
          scrollToTopSmooth();
        }
      },
      [setGen],
    );

    const handleModeChange = React.useCallback(
      (rawMode: string) => {
        const newMode = rawMode as RankingMode;
        setUiMode(newMode);
        startTransition(() => {
          setContentMode(newMode);
          setSearchParams(
            (prev) => {
              prev.set("mode", newMode);
              return prev;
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

    const listColumns = contentMode === "players" ? playerColumns : teamColumns;
    const itemClick =
      contentMode === "players" ? handlePlayerClick : handleTeamClick;
    const searchPlaceholder =
      uiMode === "players"
        ? "search players..."
        : uiMode === "gyms"
          ? "search gyms..."
          : "search teams...";
    const middleLabel =
      uiMode === "players" ? "PLAYER" : uiMode === "gyms" ? "GYM" : "TEAM";

    const searchSubtext =
      uiMode === "players" ? (
        <div className="flex flex-col gap-1 mt-2 mb-1 w-full">
          {eventType === "2026" ? (
            <p className="text-[10px] sm:text-[11px] font-bold text-zinc-500/80 dark:text-zinc-500/80 tracking-widest uppercase">
              * RUN {uiGen === "F" ? "3+" : "5+"} COURSES TO GET RANKED
            </p>
          ) : eventType === "all-time" ? (
            <p className="text-[10px] sm:text-[11px] font-bold text-zinc-500/80 dark:text-zinc-500/80 tracking-widest uppercase">
              * RUN {uiGen === "F" ? "4+" : "8+"} COURSES TO GET RANKED
            </p>
          ) : null}
        </div>
      ) : undefined;

    return (
      <AnimatedListView
        title="RANKINGS"
        hideTitle={true}
        theme={theme}
        data={listData}
        searchPlaceholder={searchPlaceholder}
        searchSubtext={searchSubtext}
        isLoading={isLoading}
        onItemClick={itemClick}
        middleLabel={middleLabel}
        columns={listColumns}
        categoryName={contentMode === "players" ? "Players" : "Teams"}
        topControls={
          <ASRNeonToggle
            options={[
              { label: "PLAYERS", value: "players" },
              { label: "GYMS", value: "gyms" },
              { label: "TEAMS", value: "teams" },
            ]}
            activeOption={uiMode}
            onChange={handleModeChange}
            layoutId="primary-mode-pill"
            theme={theme}
            className="w-[280px] mb-3"
          />
        }
        headerControls={
          uiMode === "players" ? (
            <ASRNeonToggle
              options={[
                { label: "M", value: "M" },
                { label: "W", value: "F" },
              ]}
              activeOption={uiGen}
              onChange={handleGenChange}
              layoutId="gen-pill"
              theme={theme}
              className="w-[100px] shrink-0"
            />
          ) : undefined
        }
      />
    );
  },
);
