import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { Globe } from "lucide-react";
import {
  ACTIVE_SEASON_LABEL,
  cn,
  formatLocation,
  getCombinedFlags,
  normalizeDivisionParam,
  normalizeName,
  normalizeSocialUrl,
  sanitizeExternalUrl,
  scrollToTopSmooth,
  TEAM_QUALIFICATION_PLAYERS_REQUIRED,
  TEAM_SQUAD_SCORING_LIMIT,
} from "../../lib/asr-utils";
import { BioRow } from "./BioComponents";
import { FallbackAvatar } from "../common/FallbackAvatar";
import {
  ProfileHeader,
  CompactKpiStrip,
  CompactPromoFooter,
  InspectorTabContainer,
  InspectorSegmentedControl,
  InspectorSortMenu,
  InspectorSpecGrid,
  SectionTitle,
  InstagramIcon,
  YoutubeIcon,
} from "./InspectorComponents";
import { ASRRankList } from "../list/ASRRankList";
import { ASREmptyState } from "../common/ASREmptyState";
import { ModalScrollContext } from "../common/ASRBaseModal";
import { TokenChip } from "./VaultComponents";
import { STAT_DEFINITIONS } from "../../lib/stat-definitions";
import { TeamProfile, ASRDataContext } from "../../types";
import { useTeamDetailsData } from "../../hooks/useInspectorFormatting";
import { useOnlineStatus } from "../../hooks/useOnlineStatus";
import { useDataStore } from "../../store/useDataStore";

interface TeamDetailsProps {
  team: TeamProfile & Record<string, unknown>;
  dataContext: ASRDataContext;
  onEntityClick: (type: string, data: Record<string, unknown>) => void;
  theme: "light" | "dark";
  initialMode?: "all-time" | "2026";
}

const VALID_TEAM_TABS = [
  "players",
  "athletes",
  "setters",
  "vault",
  "bio",
  "info",
] as const;

function normalizeTeamTab(raw: string | null): string {
  if (!raw || !(VALID_TEAM_TABS as readonly string[]).includes(raw)) {
    return "players";
  }
  if (raw === "athletes") return "players";
  if (raw === "vault" || raw === "bio" || raw === "info") return "info";
  return raw;
}

export const TeamDetails = React.memo(
  ({
    team,
    dataContext,
    onEntityClick,
    theme,
    initialMode,
  }: TeamDetailsProps) => {
    const [searchParams, setSearchParams] = useSearchParams();
    const location = useLocation();
    const isDark = theme === "dark";

    const urlTab = searchParams.get("tab");

    const initialTabSafe = normalizeTeamTab(urlTab);
    const [uiTab, setUiTab] = useState<string>(initialTabSafe);
    const [contentTab, setContentTab] = useState<string>(initialTabSafe);

    const urlMode = searchParams.get("mode");
    const eventTypeMode = searchParams.get("eventType");

    const rawInitial = urlMode || eventTypeMode || initialMode || null;
    const initialModeSafe: "all-time" | "2026" = normalizeDivisionParam(rawInitial);
    const [uiMode, setUiMode] = useState<"all-time" | "2026">(initialModeSafe);
    const [contentMode, setContentMode] = useState<"all-time" | "2026">(initialModeSafe);

    const urlSort = searchParams.get("sort");
    const urlDir = searchParams.get("dir");
    const initialSortSafe: "points" | "lq" | "runs" =
      urlSort === "lq" || urlSort === "runs" ? urlSort : "points";
    const initialDirSafe: "asc" | "desc" =
      urlDir === "asc" || urlDir === "desc" ? urlDir : "desc";

    const [playerSort, setPlayerSort] = useState<"points" | "lq" | "runs">(
      initialSortSafe,
    );
    const [playerSortDir, setPlayerSortDir] = useState<"asc" | "desc">(
      initialDirSafe,
    );

    useEffect(() => {
      const nextTab = normalizeTeamTab(urlTab);
      setUiTab((prev) => (prev === nextTab ? prev : nextTab));
      React.startTransition(() => {
        setContentTab((prev) => (prev === nextTab ? prev : nextTab));
      });

      const nextMode: "all-time" | "2026" = normalizeDivisionParam(
        urlMode || eventTypeMode || initialMode || null,
      );
      setUiMode((prev) => (prev === nextMode ? prev : nextMode));
      React.startTransition(() => {
        setContentMode((prev) => (prev === nextMode ? prev : nextMode));
      });

      const nextSort: "points" | "lq" | "runs" =
        urlSort === "lq" || urlSort === "runs" ? urlSort : "points";
      const nextDir: "asc" | "desc" =
        urlDir === "asc" || urlDir === "desc" ? urlDir : "desc";
      setPlayerSort((prev) => (prev === nextSort ? prev : nextSort));
      setPlayerSortDir((prev) => (prev === nextDir ? prev : nextDir));
    }, [urlTab, urlMode, eventTypeMode, initialMode, urlSort, urlDir]);

    const syncUrlParams = useCallback(
      (next: {
        tab?: string;
        mode?: "all-time" | "2026";
        sort?: "points" | "lq" | "runs";
        dir?: "asc" | "desc";
      }) => {
        setSearchParams(
          (prev) => {
            const params = new URLSearchParams(prev);
            const effTab = next.tab ?? uiTab;
            const effMode = next.mode ?? uiMode;
            const effSort = next.sort ?? playerSort;
            const effDir = next.dir ?? playerSortDir;

            if (effTab && effTab !== "players") {
              params.set("tab", effTab);
            } else {
              params.delete("tab");
            }

            if (
              params.get("mode") === "2026" ||
              params.get("mode") === "all-time"
            ) {
              params.delete("mode");
            }
            if (effMode === "2026") {
              params.set("eventType", "2026");
            } else if (initialMode === "2026") {
              params.set("eventType", "all-time");
            } else {
              params.delete("eventType");
            }

            if (effTab === "players") {
              if (effSort === "points") params.delete("sort");
              else params.set("sort", effSort);
              if (effDir === "desc") params.delete("dir");
              else params.set("dir", effDir);
            } else {
              params.delete("sort");
              params.delete("dir");
            }
            return params;
          },
          { replace: true, state: location.state, preventScrollReset: true },
        );
      },
      [
        setSearchParams,
        location.state,
        uiTab,
        uiMode,
        playerSort,
        playerSortDir,
        initialMode,
      ],
    );

    const {
      tMeta,
      players,
      setters,
      playerStats,
      allTimePlayerStats,
      setterStats,
      setterTuples,
      vaultItems,
    } = useTeamDetailsData(team, contentMode, dataContext, contentTab === "info");

    const hasTeamSetters = setters.length > 0;
    const effectiveUiTab =
      !hasTeamSetters && uiTab === "setters" ? "players" : uiTab;
    const effectiveContentTab =
      !hasTeamSetters && contentTab === "setters" ? "players" : contentTab;

    const sortedPlayerRows = useMemo(() => {
      const atMet = dataContext.atMet || {};
      const season26Lb = dataContext.lbSeason26;
      const enriched = players.map((p) => {
        const key = p.pKey || normalizeName(p.name);
        const seasonProfile =
          contentMode === "2026"
            ? season26Lb?.M?.[key] || season26Lb?.F?.[key]
            : atMet[key];
        const ptsVal = Number(p.contribution ?? p.pts ?? 0);
        const lqVal = Number(p.rating ?? seasonProfile?.rating ?? 0);
        const runsVal =
          contentMode === "2026"
            ? Number(p.runs ?? seasonProfile?.runs ?? 0)
            : Number(
                p.runs ??
                  p.totalAllTimeRuns ??
                  seasonProfile?.runs ??
                  seasonProfile?.totalAllTimeRuns ??
                  0,
              );
        return { key, name: p.name, ptsVal, lqVal, runsVal };
      });
      // Establish canonical team rank & Top-5 scoring squad by contribution/points desc
      const byPoints = [...enriched].sort(
        (a, b) =>
          b.ptsVal - a.ptsVal ||
          b.lqVal - a.lqVal ||
          b.runsVal - a.runsVal ||
          a.name.localeCompare(b.name),
      );
      const canonicalRankMap = new Map<string, number>();
      byPoints.forEach((entry, idx) => {
        canonicalRankMap.set(entry.key, idx + 1);
      });
      const hasOverflowSquad = enriched.length > TEAM_SQUAD_SCORING_LIMIT;
      const topSquadSlice = hasOverflowSquad
        ? byPoints.slice(0, TEAM_SQUAD_SCORING_LIMIT)
        : [];
      const topSquadKeys = new Set(topSquadSlice.map((entry) => entry.key));
      const topSquadPts = topSquadSlice.reduce(
        (sum, entry) => sum + entry.ptsVal,
        0,
      );

      const dir = playerSortDir === "asc" ? 1 : -1;
      enriched.sort((a, b) => {
        const aVal =
          playerSort === "lq"
            ? a.lqVal
            : playerSort === "runs"
              ? a.runsVal
              : a.ptsVal;
        const bVal =
          playerSort === "lq"
            ? b.lqVal
            : playerSort === "runs"
              ? b.runsVal
              : b.ptsVal;
        if (aVal !== bVal) return (aVal - bVal) * dir;
        return b.ptsVal - a.ptsVal || b.lqVal - a.lqVal;
      });
      const rows: Array<Record<string, unknown>> = enriched.map((e) => {
        const inTopSquad = hasOverflowSquad && topSquadKeys.has(e.key);
        return {
          pKey: e.key,
          name: e.name,
          rank: canonicalRankMap.get(e.key) ?? 1,
          value:
            playerSort === "lq"
              ? e.lqVal
              : playerSort === "runs"
                ? e.runsVal
                : e.ptsVal,
          accentRail: inTopSquad,
          accentRailTitle: inTopSquad
            ? `Counts toward Top ${TEAM_SQUAD_SCORING_LIMIT} squad points`
            : undefined,
          mutePrimaryStat: hasOverflowSquad && !inTopSquad,
        };
      });

      if (
        hasOverflowSquad &&
        playerSort === "points" &&
        playerSortDir === "desc" &&
        rows.length > TEAM_SQUAD_SCORING_LIMIT
      ) {
        const remainingCount = enriched.length - TEAM_SQUAD_SCORING_LIMIT;
        rows.splice(TEAM_SQUAD_SCORING_LIMIT, 0, {
          id: "top-5-squad-divider",
          isDivider: true,
          label: `TOP ${TEAM_SQUAD_SCORING_LIMIT} SQUAD`,
          dividerValue: `${topSquadPts.toFixed(2)} PTS`,
          dividerMeta: `${remainingCount} MORE`,
          dividerAriaLabel: `Top ${TEAM_SQUAD_SCORING_LIMIT} squad cutoff: ${topSquadPts.toFixed(2)} points, ${remainingCount} more on roster`,
        });
      }

      return rows;
    }, [players, contentMode, dataContext.atMet, dataContext.lbSeason26, playerSort, playerSortDir]);

    const playerValueLabel =
      playerSort === "lq" ? "LQ" : playerSort === "runs" ? "RUNS" : "PTS";

    const snapshotKind = useDataStore((s) => s.snapshotKind);
    const hasError = useDataStore((s) => s.hasError);
    const isOnline = useOnlineStatus();
    const isVaultHydrating =
      snapshotKind === "directory" && isOnline && !hasError;

    const scrollRef = React.useContext(ModalScrollContext);

    const scrollToTop = useCallback(() => {
      if (scrollRef?.current && scrollRef.current.scrollTop > 150) {
        scrollToTopSmooth(scrollRef.current);
      }
    }, [scrollRef]);

    const teamFlag = getCombinedFlags(tMeta || team);
    const teamLocation = formatLocation(tMeta || team);

    const rawWebsite = tMeta?.website || team?.website;
    const safeWebsiteUrl = sanitizeExternalUrl(
      rawWebsite
        ? String(rawWebsite).trim().startsWith("http")
          ? String(rawWebsite).trim()
          : `https://${String(rawWebsite).trim()}`
        : undefined,
    );
    const rawInstagram = tMeta?.instagram || team?.instagram;
    const safeInstagramUrl = normalizeSocialUrl("instagram", rawInstagram);
    const igDisplay = rawInstagram
      ? String(rawInstagram)
          .trim()
          .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
          .replace(/^@+/, "")
          .replace(/\/+$/, "")
      : "";
    const rawYoutube = tMeta?.youtube || team?.youtube;
    const safeYoutubeUrl = normalizeSocialUrl("youtube", rawYoutube);
    const ytDisplay = rawYoutube
      ? String(rawYoutube)
          .trim()
          .replace(/^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//i, "")
          .replace(/\/+$/, "")
      : "";
    const hasBioLinks = Boolean(safeWebsiteUrl || safeInstagramUrl || safeYoutubeUrl);

    return (
      <div
        className={cn(
          "flex flex-col relative pb-16 transition-colors",
          isDark ? "bg-[#030303] text-zinc-100" : "bg-white text-zinc-900",
        )}
      >
        <ProfileHeader
          theme={theme}
          avatar={<FallbackAvatar name={tMeta?.name || team.name} sizeCls="text-xl" />}
          title={
            <span className="flex items-center gap-2">
              {teamFlag && (
                <span className="shrink-0 leading-none">{teamFlag}</span>
              )}
              <span>{tMeta?.name || team.name}</span>
            </span>
          }
          subtitle={
            teamLocation ? (
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-500 w-full min-w-0">
                <Globe size={12} className="shrink-0 opacity-75" />
                <span className="truncate">{teamLocation}</span>
              </div>
            ) : undefined
          }
          extra={
            <CompactKpiStrip
              theme={theme}
              statContext={effectiveUiTab === "setters" ? "setter" : "team"}
              items={
                effectiveUiTab === "setters"
                  ? [
                      {
                        label: "Impact",
                        value: setterStats.impact,
                        hintTitle: STAT_DEFINITIONS.teamImpact.title,
                        hint: STAT_DEFINITIONS.teamImpact.description,
                      },
                      {
                        label: "Sets",
                        value: setterStats.sets,
                        hintTitle: STAT_DEFINITIONS.sets.title,
                        hint: STAT_DEFINITIONS.sets.description,
                      },
                      {
                        label: "Setters",
                        value: setters.length,
                        hintTitle: STAT_DEFINITIONS.teamSetters.title,
                        hint: STAT_DEFINITIONS.teamSetters.description,
                      },
                    ]
                  : [
                      {
                        label: "Points",
                        value: playerStats.points.toFixed(2),
                        accentClass: "text-orange-500",
                        hintTitle: STAT_DEFINITIONS.teamPoints.title,
                        hint: STAT_DEFINITIONS.teamPoints.description,
                      },
                      {
                        label: "Runs",
                        value: playerStats.runs,
                        hintTitle: STAT_DEFINITIONS.teamRuns.title,
                        hint: STAT_DEFINITIONS.teamRuns.description,
                      },
                      {
                        label: "Players",
                        value: players.length,
                        hintTitle: STAT_DEFINITIONS.teamPlayers.title,
                        hint: STAT_DEFINITIONS.teamPlayers.description,
                      },
                    ]
              }
            />
          }
        />

        {/* Single Sticky Tab Bar (hides 0-state SETTERS; folds VAULT into INFO) */}
        <div
          className={cn(
            "flex items-center justify-center border-b sticky -top-px z-30 transition-colors py-2 px-4",
            isDark
              ? "border-white/[0.08] bg-[#030303]"
              : "border-black/[0.08] bg-white",
          )}
        >
          <InspectorSegmentedControl
            options={[
              { label: "PLAYERS", value: "players" },
              ...(hasTeamSetters
                ? [{ label: "SETTERS", value: "setters" }]
                : []),
              { label: "INFO", value: "info" },
            ]}
            value={effectiveUiTab}
            onChange={(t) => {
              setUiTab(t);
              React.startTransition(() => {
                setContentTab(t);
              });
              syncUrlParams({ tab: t });
              scrollToTop();
            }}
            theme={theme}
            fullWidth
            roleVariant="tablist"
            ariaLabel="Team sections"
          />
        </div>

        <div
          className={cn(
            "flex flex-col flex-1 transition-colors",
            isDark ? "bg-[#030303]" : "bg-white",
          )}
        >
          {effectiveContentTab === "players" && (
            <InspectorTabContainer tight>
              {/* Inline Season Switcher & Sort */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <InspectorSegmentedControl
                  ariaLabel="Season"
                  theme={theme}
                  value={uiMode}
                  onChange={(nextMode) => {
                    setUiMode(nextMode);
                    React.startTransition(() => {
                      setContentMode(nextMode);
                    });
                    syncUrlParams({ mode: nextMode });
                  }}
                  options={[
                    { value: "all-time", label: "ALL-TIME" },
                    { value: "2026", label: ACTIVE_SEASON_LABEL },
                  ]}
                />
                {players.length > 1 && (
                  <InspectorSortMenu
                    theme={theme}
                    ariaLabel="Sort roster"
                    value={playerSort}
                    direction={playerSortDir}
                    options={[
                      { value: "points", label: "Points" },
                      { value: "lq", label: "LQ" },
                      { value: "runs", label: "Runs" },
                    ]}
                    onSelect={(next) => {
                      setPlayerSort(next);
                      setPlayerSortDir("desc");
                      syncUrlParams({ sort: next, dir: "desc" });
                    }}
                    onToggleDirection={() => {
                      const nextDir = playerSortDir === "desc" ? "asc" : "desc";
                      setPlayerSortDir(nextDir);
                      syncUrlParams({ dir: nextDir });
                    }}
                  />
                )}
              </div>

              {sortedPlayerRows.length > 0 ? (
                <ASRRankList
                  athletes={sortedPlayerRows}
                  valueLabel={playerValueLabel}
                  dataContext={dataContext}
                  onEntityClick={onEntityClick}
                  entityType="player"
                  hideSubtitle={true}
                  rowVariant="hairline"
                  showVideoIcon={false}
                />
              ) : (
                <ASREmptyState
                  theme={theme}
                  title={
                    contentMode === "2026"
                      ? `No ${ACTIVE_SEASON_LABEL} players yet`
                      : "No verified players"
                  }
                  message={
                    contentMode === "2026"
                      ? `No affiliated players have logged verified ${ACTIVE_SEASON_LABEL} runs yet.`
                      : "No affiliated players have verified runs on the board yet."
                  }
                />
              )}

            </InspectorTabContainer>
          )}

          {effectiveContentTab === "setters" && (
            <InspectorTabContainer tight>
              {setterTuples.length > 0 ? (
                <ASRRankList
                  athletes={setterTuples}
                  valueLabel="IMPACT"
                  dataContext={dataContext}
                  onEntityClick={onEntityClick}
                  entityType="setter"
                  hideSubtitle={true}
                  rowVariant="hairline"
                  showVideoIcon={false}
                />
              ) : (
                <ASREmptyState
                  theme={theme}
                  title="No verified setters"
                  message="No official courses set by affiliated members yet."
                />
              )}
            </InspectorTabContainer>
          )}

          {effectiveContentTab === "info" && (
            <InspectorTabContainer tight>
              <div className="flex flex-col gap-2">
                <SectionTitle noPadding>Summary</SectionTitle>
                <InspectorSpecGrid
                  theme={theme}
                  statContext="team"
                  items={[
                    ...(teamLocation
                      ? [
                          {
                            label: "Location",
                            value: teamLocation,
                            fullWidth: true,
                          },
                        ]
                      : []),
                    {
                      label: "Players",
                      value: allTimePlayerStats.count,
                      hintTitle: STAT_DEFINITIONS.teamPlayers.title,
                      hint: STAT_DEFINITIONS.teamPlayers.description,
                    },
                    {
                      label: "Setters",
                      value: setters.length,
                      hintTitle: STAT_DEFINITIONS.teamSetters.title,
                      hint: STAT_DEFINITIONS.teamSetters.description,
                    },
                    {
                      label: "Total Runs",
                      value: allTimePlayerStats.runs,
                      hintTitle: STAT_DEFINITIONS.teamRuns.title,
                      hint: STAT_DEFINITIONS.teamRuns.description,
                    },
                    {
                      label: "Squad Points",
                      value: allTimePlayerStats.points.toFixed(2),
                      hintTitle: STAT_DEFINITIONS.teamPoints.title,
                      hint: STAT_DEFINITIONS.teamPoints.description,
                    },
                    ...(allTimePlayerStats.count > 5
                      ? [
                          {
                            label: "Full Roster",
                            value: allTimePlayerStats.totalRosterPts.toFixed(2),
                            hintTitle: "Full Roster Points",
                            hint: "Combined LQ points across every affiliated player on the roster (standings rank by Top-5 Active Squad Points).",
                          },
                        ]
                      : []),
                    ...(!allTimePlayerStats.isQualified
                      ? [
                          {
                            label: "Status",
                            value: `UR (${allTimePlayerStats.count}/${TEAM_QUALIFICATION_PLAYERS_REQUIRED} active)`,
                            fullWidth: true,
                            hintTitle: "Unranked Roster (UR)",
                            hint: `Requires at least ${TEAM_QUALIFICATION_PLAYERS_REQUIRED} active players with verified runs to earn an official team or gym rank.`,
                          },
                        ]
                      : []),
                  ]}
                />
              </div>

              <div className="flex flex-col gap-2.5 text-center">
                <SectionTitle noPadding className="text-left">
                  Medals
                </SectionTitle>
                {isVaultHydrating ? (
                  <div
                    className="grid grid-cols-3 gap-2.5"
                    aria-label="Loading team medals"
                  >
                    {[0, 1, 2].map((i) => (
                      <div
                        key={i}
                        className={cn(
                          "h-[86px] rounded-2xl border animate-pulse",
                          isDark
                            ? "bg-zinc-900/70 border-white/[0.06]"
                            : "bg-zinc-100 border-black/[0.06]",
                        )}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2.5">
                    <TokenChip
                      theme={theme}
                      popoutAlign="left"
                      popoutWidthClass="w-60 sm:w-64 max-w-[calc(300%+1.25rem)]"
                      token={{
                        id: "gold",
                        title: "GOLD",
                        count: vaultItems.podium.gold,
                        icon: "🥇",
                        hintTitle: STAT_DEFINITIONS.medalGold.title,
                        hint: STAT_DEFINITIONS.medalGold.description,
                      }}
                    />
                    <TokenChip
                      theme={theme}
                      popoutAlign="center"
                      popoutWidthClass="w-60 sm:w-64 max-w-[calc(300%+1.25rem)]"
                      token={{
                        id: "silver",
                        title: "SILVER",
                        count: vaultItems.podium.silver,
                        icon: "🥈",
                        hintTitle: STAT_DEFINITIONS.medalSilver.title,
                        hint: STAT_DEFINITIONS.medalSilver.description,
                      }}
                    />
                    <TokenChip
                      theme={theme}
                      popoutAlign="right"
                      popoutWidthClass="w-60 sm:w-64 max-w-[calc(300%+1.25rem)]"
                      token={{
                        id: "bronze",
                        title: "BRONZE",
                        count: vaultItems.podium.bronze,
                        icon: "🥉",
                        hintTitle: STAT_DEFINITIONS.medalBronze.title,
                        hint: STAT_DEFINITIONS.medalBronze.description,
                      }}
                    />
                  </div>
                )}
              </div>

              {vaultItems.tokens.length > 0 && (
                <div className="flex flex-col gap-2.5 text-center">
                  <SectionTitle noPadding className="text-left">
                    Bonuses
                  </SectionTitle>
                  <div className="grid grid-cols-2 gap-2.5">
                    {vaultItems.tokens.map((token, idx) => (
                      <TokenChip
                        key={token.id}
                        token={token}
                        theme={theme}
                        popoutAlign={idx % 2 === 0 ? "left" : "right"}
                        popoutWidthClass="w-64 sm:w-72 max-w-[calc(200%+0.5rem)]"
                      />
                    ))}
                  </div>
                </div>
              )}

              {hasBioLinks && (
                <div className="flex flex-col gap-2.5">
                  <SectionTitle noPadding>Links</SectionTitle>
                  <div className="flex flex-col gap-2">
                    {safeWebsiteUrl && (
                      <BioRow
                        theme={theme}
                        icon={<Globe size={16} />}
                        label="Website"
                        value={String(rawWebsite).replace(/^https?:\/\//i, "")}
                        href={safeWebsiteUrl}
                      />
                    )}
                    {safeInstagramUrl && (
                      <BioRow
                        theme={theme}
                        icon={<InstagramIcon size={16} />}
                        label="Instagram"
                        value={`@${igDisplay || rawInstagram}`}
                        href={safeInstagramUrl}
                      />
                    )}
                    {safeYoutubeUrl && (
                      <BioRow
                        theme={theme}
                        icon={<YoutubeIcon size={16} />}
                        label="YouTube"
                        value={ytDisplay || String(rawYoutube)}
                        href={safeYoutubeUrl}
                      />
                    )}
                  </div>
                </div>
              )}
            </InspectorTabContainer>
          )}

          <div className="px-4 pt-1">
            <CompactPromoFooter
              scope="page"
              entityKey={`team:${tMeta?.name || team?.name || ""}`}
              entityKind={
                team?.category === "gyms" || location.pathname.includes("/gyms")
                  ? "gym"
                  : "team"
              }
              entityName={tMeta?.name || team?.name}
              entityLocation={teamLocation}
              entityCountry={
                tMeta?.country || team?.country
                  ? String(tMeta?.country || team?.country)
                  : undefined
              }
              theme={theme}
            />
          </div>
        </div>
      </div>
    );
  },
);
