import React, { useMemo, useState, useCallback } from "react";
import { useSearchParams, useLocation, useNavigate } from "react-router-dom";
import { ASRWeeklyActivityChart } from "./ASRWeeklyActivityChart";
import { ASRLocationsCard } from "./ASRLocationsCard";
import { ASRLqOpportunities } from "./ASRLqOpportunities";
import {
  Calendar,
  Instagram,
  ShieldAlert,
  Building2,
  Users,
  MapPin,
  ArrowDown,
  Check,
  ExternalLink,
} from "lucide-react";
import {
  cn,
  CONFIG,
  createSlug,
  buildSisterAppUrl,
  buildApwEntityPath,
  formatLocation,
  getCombinedFlags,
  getSetterLevel,
  formatYYYYMMDD,
  scrollToTopSmooth,
} from "../../lib/asr-utils";
import { ASRStatCard } from "../common/ASRStatCard";
import { BioRow } from "./BioComponents";
import { ASRNeonToggle } from "../common/ASRNeonToggle";
import { FallbackAvatar } from "../common/FallbackAvatar";
import {
  ProfileHeader,
  SectionTitle,
  InspectorTabContainer,
} from "./InspectorComponents";
import { ASRCompareDrawer } from "./ASRRivalryDrawer";
import { ASRPromotionBanner, PromoType } from "../common/ASRPromotionBanner";
import { ASRRankList } from "../list/ASRRankList";

import { ASREmptyState } from "../common/ASREmptyState";
import { ModalScrollContext } from "../common/ASRBaseModal";
import { ASRBottomSheet } from "../common/ASRBottomSheet";

import { PlayerProfile, ASRDataContext } from "../../types";
import { usePlayerDetailsData } from "../../hooks/useInspectorFormatting";
import { useAppStore } from "../../store/useAppStore";

interface PlayerDetailsProps {
  player: PlayerProfile & Record<string, unknown>;
  dataContext: ASRDataContext;
  onEntityClick: (type: string, data: Record<string, unknown>) => void;
  theme: "light" | "dark";
  initialTab?: string;
}

export const PlayerDetails = React.memo(
  ({
    player,
    dataContext,
    onEntityClick,
    theme,
    initialTab = "runs",
  }: PlayerDetailsProps) => {
    const [searchParams, setSearchParams] = useSearchParams();
    const location = useLocation();
    const navigate = useNavigate();

    const [runLocFilter, setRunLocFilter] = useState<{
      country: string | null;
      city: string | null;
    }>({ country: null, city: null });
    const [setLocFilter, setSetLocFilter] = useState<{
      country: string | null;
      city: string | null;
    }>({ country: null, city: null });

    const urlTab = searchParams.get("tab");
    const validTabs = ["runs", "sets", "bio"];
    
    // Use local state so modal updates don't trigger global tree re-renders
    const initialTabSafe = validTabs.includes(urlTab as string) ? (urlTab as string) : initialTab || "runs";
    const [uiTab, setUiTab] = useState<string>(initialTabSafe);
    const [contentTab, setContentTab] = useState<string>(initialTabSafe);

    const urlMode = searchParams.get("mode");
    const eventTypeMode = searchParams.get("eventType");
    const validModes = ["all-time", "2026"];
    
    let initialModeSafe: "all-time" | "2026" = "all-time";
    if (validModes.includes(urlMode as string)) {
      initialModeSafe = urlMode as "all-time" | "2026";
    } else if (validModes.includes(eventTypeMode as string)) {
      initialModeSafe = eventTypeMode as "all-time" | "2026";
    }
    const [uiMode, setUiMode] = useState<"all-time" | "2026">(initialModeSafe);
    const [contentMode, setContentMode] = useState<"all-time" | "2026">(initialModeSafe);

    const urlSort = searchParams.get("sort");
    const urlDir = searchParams.get("dir");
    const validSorts = ["points", "date", "time", "name"];
    const validDirs = ["desc", "asc"];
    const sortCategory = validSorts.includes(urlSort as string) ? (urlSort as "points" | "date" | "time" | "name") : "points";
    const sortDirection = validDirs.includes(urlDir as string) ? (urlDir as "desc" | "asc") : "desc";

    const setSortState = (cat: string, dir: string) => {
      setSearchParams(prev => {
        prev.set("sort", cat);
        prev.set("dir", dir);
        return prev;
      }, { replace: true, state: location.state, preventScrollReset: true });
    };

    const [isSortOpen, setIsSortOpen] = useState(false);

    const compareParam = searchParams.get("compare");
    const setCompareOpponent = useCallback(
      (slug: string | null) => {
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            if (slug) {
              next.set("compare", slug);
            } else {
              next.delete("compare");
            }
            return next;
          },
          { replace: true, state: location.state, preventScrollReset: true },
        );
      },
      [setSearchParams, location.state],
    );

    React.useEffect(() => {
      setRunLocFilter({ country: null, city: null });
      setSetLocFilter({ country: null, city: null });
    }, [player.pKey, player.name]);

    const handleOpenFilteredMap = useCallback(
      (country: string | null, city: string | null, setterName?: string | null) => {
        const params = new URLSearchParams();
        if (country) params.set("country", country);
        if (city) params.set("city", city);
        if (setterName) params.set("setter", setterName);
        const qs = params.toString();
        navigate(qs ? `/courses?${qs}` : "/courses");
      },
      [navigate],
    );

    const randomRunsPromo = useMemo(() => {
      const types: PromoType[] = ["skool"];
      return types[Math.floor(Math.random() * types.length)];
    }, []);

    const scrollRef = React.useContext(ModalScrollContext);
    const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);
    const setPinnedPlayerKey = useAppStore((s) => s.setPinnedPlayerKey);
    const setMapFilterMode = useAppStore((s) => s.setMapFilterMode);

    const scrollToTop = () => {
      if (scrollRef?.current && scrollRef.current.scrollTop > 150) {
        scrollToTopSmooth(scrollRef.current);
      }
    };

    const {
      meta,
      stats,
      allRuns,
      setterInfo,
      coursesSet,
      rankListSets,
      mappedSetsChartData,
      calculatedAvgLength,
      vitals,
      rankListRuns,
    } = usePlayerDetailsData(player, contentMode, dataContext);

    const playerSlug = createSlug(meta?.name || player.name || "");
    const skillRunProfileUrl = playerSlug
      ? buildSisterAppUrl(CONFIG.LINKS.SKILL_RUN, {
          path: `/players/${playerSlug}`,
          theme,
        })
      : buildSisterAppUrl(CONFIG.LINKS.SKILL_RUN, { theme });
    const apwEntityKind =
      uiTab === "sets" || (coursesSet.length > 0 && allRuns.length === 0)
        ? "setter"
        : "player";
    const apwProfileUrl = playerSlug
      ? buildSisterAppUrl(CONFIG.LINKS.APW, {
          path: buildApwEntityPath(apwEntityKind, playerSlug),
          theme,
        })
      : buildSisterAppUrl(CONFIG.LINKS.APW, { theme });

    const handleFindUnrunCourses = useCallback(() => {
      const targetKey = meta?.pKey || player.pKey;
      if (targetKey && pinnedPlayerKey !== targetKey) {
        setPinnedPlayerKey(targetKey);
      }
      setMapFilterMode("unrun");
      navigate("/courses?filter=unrun");
    }, [pinnedPlayerKey, setPinnedPlayerKey, meta?.pKey, player.pKey, setMapFilterMode, navigate]);

    const handleFindBoostCourses = useCallback(() => {
      const targetKey = meta?.pKey || player.pKey;
      if (targetKey && pinnedPlayerKey !== targetKey) {
        setPinnedPlayerKey(targetKey);
      }
      setMapFilterMode("boost");
      navigate("/courses?filter=boost");
    }, [pinnedPlayerKey, setPinnedPlayerKey, meta?.pKey, player.pKey, setMapFilterMode, navigate]);

    const sortedRankListRuns = useMemo(() => {
      const cMet = dataContext?.cMet || {};
      const filtered =
        runLocFilter.country || runLocFilter.city
          ? rankListRuns.filter((item) => {
              const key = String(
                item.course || item.label || item.name || "",
              ).toUpperCase();
              const courseMeta = cMet[key];
              const itemCountry = String(
                courseMeta?.country || item.country || "",
              ).trim();
              const itemCity = String(
                courseMeta?.city || item.city || "",
              ).trim();
              if (
                runLocFilter.country &&
                itemCountry !== runLocFilter.country
              ) {
                return false;
              }
              if (runLocFilter.city && itemCity !== runLocFilter.city) {
                return false;
              }
              return true;
            })
          : rankListRuns;

      const result = [...filtered];
      result.sort((a, b) => {
        if (sortCategory === "date") {
          const primary = (a._sortDate || 0) - (b._sortDate || 0);
          if (primary !== 0) return sortDirection === "desc" ? -primary : primary;
          return (a._sortTime || 0) - (b._sortTime || 0);
        } else if (sortCategory === "name") {
          const aName = a._sortName || "";
          const bName = b._sortName || "";
          const primary = aName.localeCompare(bName);
          if (primary !== 0) return sortDirection === "desc" ? -primary : primary;
          return (a._sortTime || 0) - (b._sortTime || 0);
        } else if (sortCategory === "time") {
          const primary = (a._sortTime || 0) - (b._sortTime || 0);
          if (primary !== 0) return sortDirection === "desc" ? -primary : primary;
          return (a._sortDate || 0) - (b._sortDate || 0);
        } else {
          const primary = (a._sortPts || 0) - (b._sortPts || 0);
          if (primary !== 0) return sortDirection === "desc" ? -primary : primary;
          return (a._sortTime || 0) - (b._sortTime || 0);
        }
      });
      return result;
    }, [rankListRuns, sortCategory, sortDirection, runLocFilter, dataContext?.cMet]);

    const filteredRankListSets = useMemo(() => {
      if (!setLocFilter.country && !setLocFilter.city) return rankListSets;
      const cMet = dataContext?.cMet || {};
      return rankListSets.filter((item) => {
        const key = String(item.label || item.name || "").toUpperCase();
        const courseMeta = cMet[key];
        const itemCountry = String(
          courseMeta?.country || (item as Record<string, unknown>).country || "",
        ).trim();
        const itemCity = String(
          courseMeta?.city || (item as Record<string, unknown>).city || "",
        ).trim();
        if (setLocFilter.country && itemCountry !== setLocFilter.country) {
          return false;
        }
        if (setLocFilter.city && itemCity !== setLocFilter.city) {
          return false;
        }
        return true;
      });
    }, [rankListSets, setLocFilter, dataContext?.cMet]);

    const assignedShoe = useMemo(() => {
      const rawShoe = vitals.shoe;
      const hasShoe = rawShoe && rawShoe !== "-";
      
      if (hasShoe) {
        return {
          model: rawShoe,
          hasDetails: true
        };
      }

      return {
        model: "SHOES UNKNOWN",
        hasDetails: false
      };
    }, [vitals.shoe]);

    const affiliateLink = useMemo(() => {
      const modelLower = (assignedShoe.model || "").toLowerCase();
      if (modelLower.includes("strike movement") || modelLower.includes("strike mvmnt")) {
        return "https://strike-mvmnt.com/";
      }
      return `https://www.amazon.com/s?k=${encodeURIComponent(assignedShoe.model)}&tag=apexspeedrun-20`;
    }, [assignedShoe.model]);

    const memberSince = useMemo(() => {
      const parseLocalDate = (raw: unknown): Date | null => {
        if (!raw) return null;
        if (raw instanceof Date) return isNaN(raw.getTime()) ? null : raw;
        const s = String(raw).trim();
        const d = /^\d{4}-\d{1,2}-\d{1,2}$/.test(s)
          ? new Date(s.replace(/-/g, "/"))
          : new Date(s);
        return isNaN(d.getTime()) ? null : d;
      };

      const dates: Date[] = [];
      allRuns.forEach((r: Record<string, unknown>) => {
        const d = parseLocalDate(r.date);
        if (d) dates.push(d);
      });
      const playerKey = meta?.pKey || player.pKey;
      const historyMap = dataContext.courseRunsHistory;
      if (playerKey && historyMap) {
        Object.values(historyMap).forEach((entries) => {
          entries.forEach((entry) => {
            if (entry.pKey === playerKey && entry.date) {
              const d = parseLocalDate(entry.date);
              if (d) dates.push(d);
            }
          });
        });
      }
      rankListSets.forEach((s: Record<string, unknown>) => {
        const d = parseLocalDate(s.dateSet || s.date);
        if (d) dates.push(d);
      });

      if (dates.length === 0) {
        return "2024-03-01"; // fallback for default members
      }

      dates.sort((a, b) => a.getTime() - b.getTime());
      const earliestDate = dates[0];
      return formatYYYYMMDD(earliestDate);
    }, [allRuns, rankListSets, dataContext.courseRunsHistory, meta?.pKey, player.pKey]);

    return (
      <div
        className={cn(
          "flex flex-col relative pb-32 transition-colors",
          theme === "dark" ? "bg-[#030303]" : "bg-white",
        )}
      >
        <ProfileHeader
          theme={theme}
          avatar={<FallbackAvatar name={meta?.name || player.name} sizeCls="text-3xl" />}
          title={
            <span className="flex items-center gap-2">
              <span className="shrink-0 leading-none">{getCombinedFlags(meta || player)}</span>
              <span className="truncate">{meta?.name || player.name}</span>
            </span>
          }
          subtitle={
            <div className="flex flex-col gap-2 mt-1 w-full min-w-0">
              <div className="flex items-center gap-1.5 opacity-60 font-black text-[11px] uppercase tracking-widest w-full min-w-0">
                <MapPin size={12} className="shrink-0" />
                <span className="truncate">{formatLocation(meta || player)}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <a
                  href={apwProfileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(
                    "inline-flex items-center gap-1 min-h-[44px] sm:min-h-[28px] px-2.5 sm:px-2 py-1 sm:py-0.5 rounded-lg sm:rounded-md border text-[9px] font-black uppercase tracking-widest transition-colors outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                    theme === "dark"
                      ? "bg-zinc-900 border-white/15 text-zinc-200 hover:bg-zinc-800 hover:border-white/30"
                      : "bg-zinc-100 border-black/15 text-zinc-900 hover:bg-zinc-200 hover:border-black/30",
                  )}
                >
                  <span>APW PASSPORT</span>
                  <ExternalLink size={10} className="opacity-70" />
                </a>
                <a
                  href={skillRunProfileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(
                    "inline-flex items-center gap-1 min-h-[44px] sm:min-h-[28px] px-2.5 sm:px-2 py-1 sm:py-0.5 rounded-lg sm:rounded-md border text-[9px] font-black uppercase tracking-widest transition-colors outline-none focus-visible:ring-2 focus-visible:ring-purple-500",
                    theme === "dark"
                      ? "bg-purple-500/12 border-purple-500/35 text-purple-400 hover:bg-purple-500/20"
                      : "bg-purple-50 border-purple-500/30 text-purple-700 hover:bg-purple-100",
                  )}
                >
                  <span>SKILL RUN</span>
                  <ExternalLink size={10} className="opacity-80" />
                </a>
              </div>
            </div>
          }
        />

        {compareParam && (
          <ASRCompareDrawer
            basePlayer={meta || player}
            opponentSlug={compareParam}
            onSelectOpponent={setCompareOpponent}
            onEntityClick={onEntityClick}
            dataContext={dataContext}
            theme={theme}
          />
        )}

        <div
          className={cn(
            "flex items-center justify-center border-b sticky top-0 z-40 transition-colors py-2",
            theme === "dark"
              ? "border-white/5 bg-zinc-950/95 shadow-[0_4px_30px_rgba(0,0,0,0.1)]"
              : "border-black/5 bg-white/95 shadow-[0_4px_30px_rgba(0,0,0,0.03)]",
          )}
        >
          <div className="flex w-full max-w-2xl px-4">
            <ASRNeonToggle
              options={[
                { label: "RUNS", value: "runs" },
                { label: "SETS", value: "sets" },
                { label: "BIO", value: "bio" },
              ]}
              activeOption={uiTab}
              onChange={(t) => {
                setUiTab(t);
                React.startTransition(() => {
                  setContentTab(t);
                });
                scrollToTop();
              }}
              layoutId="profile-tabs"
              theme={theme}
              className="w-full"
            />
          </div>
        </div>

        <div
          className={cn(
            "flex flex-col flex-1 transition-colors",
            theme === "dark" ? "bg-[#050505]" : "bg-[#FAFAFA]",
          )}
        >
          {contentTab === "runs" && (
            <div className="animate-in fade-in duration-300 flex flex-col h-full overflow-visible">
              <div
                className={cn(
                  "flex justify-center border-b transition-colors overflow-visible sticky top-[46px] z-30 py-3",
                  theme === "dark"
                    ? "border-white/[0.05] bg-zinc-950/95"
                    : "border-black/[0.05] bg-white/95",
                )}
              >
                <ASRNeonToggle
                  options={[
                    { label: "ALL-TIME", value: "all-time" },
                    { label: "2026", value: "2026" },
                  ]}
                  activeOption={uiMode}
                  onChange={(m) => {
                    const nextMode = m as "all-time" | "2026";
                    setUiMode(nextMode);
                    React.startTransition(() => {
                      setContentMode(nextMode);
                    });
                    scrollToTop();
                  }}
                  layoutId="player-mode-pill"
                  theme={theme}
                  className="w-full max-w-[200px]"
                />
              </div>

              <div
                className={cn(
                  "flex flex-col border-b transition-colors overflow-visible",
                  theme === "dark"
                    ? "border-white/[0.05]"
                    : "border-black/[0.05]",
                )}
              >
                <div className="grid grid-cols-2 gap-2.5 px-4 pt-6 pb-4 overflow-visible">
                  {[
                    {
                      label: "RANK",
                      value: stats.rank,
                      glow: "",
                    },
                    { label: "LQ", value: stats.rating.toFixed(2) },
                    { label: "COURSES", value: stats.courses },
                    { label: "RUNS", value: stats.runs },
                    { label: "POINTS", value: stats.pts.toFixed(2) },
                    { label: "🔥", value: stats.fires },
                    { label: "WR", value: stats.wins },
                    {
                      label: "WR %",
                      value:
                        (stats.courses || stats.runs) > 0
                          ? `${((stats.wins / (stats.courses || stats.runs)) * 100).toFixed(2)}%`
                          : "0.00%",
                    },
                  ].map((s) => (
                    <div key={s.label} className="flex">
                      <ASRStatCard
                        label={s.label}
                        value={s.value}
                        glowClass={s.glow}
                      />
                    </div>
                  ))}
                </div>
              </div>

              {contentMode === "all-time" && (
                <div className="px-6 pb-2">
                  <ASRWeeklyActivityChart runs={allRuns} themeColor="pink" />
                </div>
              )}

              {rankListRuns.length > 0 && (
                <div className="px-6 pt-4">
                  <ASRLocationsCard
                    items={rankListRuns}
                    cMet={dataContext?.cMet}
                    mode="runs"
                    selectedCountry={runLocFilter.country}
                    selectedCity={runLocFilter.city}
                    onSelectFilter={(country, city) =>
                      setRunLocFilter({ country, city })
                    }
                    onOpenMap={handleOpenFilteredMap}
                    theme={theme}
                  />
                </div>
              )}

              <div className="px-6 pt-4">
                <ASRLqOpportunities
                  player={meta || player}
                  performances={
                    contentMode === "2026"
                      ? dataContext.season26Perfs?.[meta?.pKey || player.pKey] || []
                      : allRuns
                  }
                  mode={contentMode}
                  dataContext={dataContext}
                  theme={theme}
                  onEntityClick={onEntityClick}
                  onFindUnrunCourses={handleFindUnrunCourses}
                  onFindBoostCourses={handleFindBoostCourses}
                />
              </div>

              <div className="p-6 flex flex-col gap-6 pt-6 relative min-h-[300px]">
                <div className="flex items-center justify-between">
                  <SectionTitle noPadding>VERIFIED RUNS</SectionTitle>
                  <div 
                    className={cn(
                      "flex items-center rounded-full border text-[10px] font-black uppercase tracking-widest",
                      theme === "dark" ? "border-white/10 bg-zinc-900/50" : "border-black/10 bg-zinc-100/50"
                    )}
                  >
                    <button
                      type="button"
                      aria-label={`Sort runs by ${sortCategory}`}
                      onClick={() => setIsSortOpen(true)}
                      className="min-h-[44px] sm:min-h-[32px] px-3.5 sm:px-3 hover:opacity-70 transition-opacity uppercase cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-l-full"
                    >
                      {sortCategory}
                    </button>
                    <div className={cn("w-px h-3", theme === "dark" ? "bg-white/20" : "bg-black/20")} />
                    <button
                      type="button"
                      aria-label={sortDirection === "desc" ? "Sort ascending" : "Sort descending"}
                      onClick={() => setSortState(sortCategory, sortDirection === "desc" ? "asc" : "desc")}
                      className="min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] px-2 hover:opacity-70 transition-opacity flex items-center justify-center cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-r-full"
                    >
                      <ArrowDown size={14} className={cn("transition-transform duration-200", sortDirection === "asc" ? "rotate-180" : "")} />
                    </button>
                  </div>
                </div>
                {sortedRankListRuns.length > 0 ? (
                  <ASRRankList
                    athletes={sortedRankListRuns}
                    valueLabel="LQ"
                    onEntityClick={onEntityClick}
                    dataContext={dataContext}
                    hideSubtitle={false}
                    showDateSubtitle={true}
                    entityType="course"
                  />
                ) : (
                  <ASREmptyState 
                    theme={theme}
                    title="NO VERIFIED RUNS"
                    message="THIS PLAYER HAS NOT LOGGED ANY OFFICIAL RUNS IN THIS DIVISION."
                  />
                )}
                <div className="pt-8 relative z-10">
                  <ASRPromotionBanner type={randomRunsPromo} theme={theme} />
                </div>
              </div>
            </div>
          )}

          {contentTab === "sets" && (
            <div className="animate-in fade-in duration-300 flex flex-col h-full overflow-visible">
              <div
                className={cn(
                  "flex flex-col border-b transition-colors overflow-visible",
                  theme === "dark"
                    ? "border-white/[0.05] bg-zinc-950/50"
                    : "border-black/[0.05] bg-white",
                )}
              >
                <div className="grid grid-cols-2 gap-3 px-4 py-6 overflow-visible">
                  {[
                    (() => {
                      const computedLevel = getSetterLevel(setterInfo?.impact || 0, setterInfo?.sets || 0);
                      return { 
                        label: "LEVEL", 
                        value: computedLevel ? (
                          <span className="inline-flex items-center justify-center bg-red-600 text-white rounded-[4px] px-1.5 py-0.5 min-w-[24px] shadow-[0_0_8px_rgba(220,38,38,0.3)] leading-none border border-red-500/50">
                            {computedLevel}
                          </span>
                        ) : "-"
                      };
                    })(),
                    {
                      label: "IMPACT",
                      value: setterInfo?.impact || 0,
                    },
                    { label: "SETS", value: coursesSet.length },
                    {
                      label: "LEADS",
                      value:
                        setterInfo?.leads ||
                        coursesSet.filter((c) => c.role === "LEAD").length,
                    },
                    {
                      label: "ASSISTS",
                      value:
                        setterInfo?.assists ||
                        coursesSet.filter((c) => c.role === "ASSIST").length,
                    },
                    { label: "FILMS", value: meta.films || 0 },
                    {
                      label: "AVG LENGTH",
                      value: calculatedAvgLength.toFixed(2),
                    },
                    {
                      label: "🪙",
                      value: (meta.contributionScore || 0).toFixed(2),
                    },
                  ].map((s) => (
                    <div key={s.label} className="flex">
                      <ASRStatCard label={s.label} value={s.value} />
                    </div>
                  ))}
                </div>
              </div>

              <div className="px-6 pb-2">
                <ASRWeeklyActivityChart runs={mappedSetsChartData} type="set" themeColor="emerald" />
              </div>

              {rankListSets.length > 0 && (
                <div className="px-6 pt-4">
                  <ASRLocationsCard
                    items={rankListSets}
                    cMet={dataContext?.cMet}
                    mode="sets"
                    selectedCountry={setLocFilter.country}
                    selectedCity={setLocFilter.city}
                    onSelectFilter={(country, city) =>
                      setSetLocFilter({ country, city })
                    }
                    onOpenMap={(country, city) =>
                      handleOpenFilteredMap(country, city, player.name)
                    }
                    theme={theme}
                  />
                </div>
              )}

              <div className="p-6 flex flex-col gap-6 pt-6 relative min-h-[300px]">
                <div className="flex items-center justify-between gap-3">
                  <SectionTitle>VERIFIED SETS</SectionTitle>
                  {coursesSet.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        handleOpenFilteredMap(
                          setLocFilter.country,
                          setLocFilter.city,
                          player.name,
                        )
                      }
                      className={cn(
                        "inline-flex items-center gap-1.5 px-3 min-h-[44px] sm:min-h-[36px] rounded-[4px] border text-[10px] font-black uppercase tracking-widest transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                        theme === "dark"
                          ? "bg-zinc-900 border-white/15 text-zinc-200 hover:bg-zinc-800 hover:border-blue-500/40"
                          : "bg-zinc-100 border-black/15 text-zinc-800 hover:bg-zinc-200 hover:border-blue-500/40",
                      )}
                    >
                      <span>VIEW ON MAP</span>
                      <span className="text-blue-500">({filteredRankListSets.length})</span>
                    </button>
                  )}
                </div>
                {filteredRankListSets.length > 0 ? (
                  <ASRRankList
                    athletes={filteredRankListSets}
                    valueLabel="RUNS"
                    onEntityClick={onEntityClick}
                    dataContext={dataContext}
                    hideSubtitle={true}
                    entityType="course"
                  />
                ) : (
                  <ASREmptyState 
                    theme={theme}
                    title="NO VERIFIED SETS"
                    message={
                      setLocFilter.country || setLocFilter.city
                        ? "NO COURSES SET IN THIS SELECTED LOCATION."
                        : "THIS PLAYER HAS NOT SET ANY OFFICIAL COURSES YET."
                    }
                  />
                )}
                <div className="pt-8 relative z-10">
                  <ASRPromotionBanner type="setter" theme={theme} />
                </div>
              </div>
            </div>
          )}

          {contentTab === "bio" && (
            <InspectorTabContainer>
              {/* Profile Channels / Networks */}
              {meta.igHandle ? (
                <div className="flex flex-col gap-4">
                  <SectionTitle>SOCIALS</SectionTitle>
                  <div className="grid grid-cols-1 gap-4">
                    <BioRow
                      theme={theme}
                      icon={<Instagram size={18} />}
                      label="INSTAGRAM"
                      value={`@${meta.igHandle}`}
                      href={`https://instagram.com/${meta.igHandle}`}
                    />
                  </div>
                </div>
              ) : null}

              {/* Gym and team affiliations (AFFILIATIONS) */}
              <div className="flex flex-col gap-4">
                <SectionTitle>AFFILIATIONS</SectionTitle>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {meta.homeGym && meta.homeGym !== "UNAFFILIATED" && (
                    <BioRow
                      theme={theme}
                      icon={<Building2 size={18} />}
                      label="GYM"
                      value={String(meta.homeGym)}
                      onClick={() => onEntityClick("team", { name: String(meta.homeGym), category: "gyms" })}
                    />
                  )}
                  {meta.teams && meta.teams.length > 0
                    ? meta.teams.map((t, i: number) => {
                        const teamName = typeof t === "string" ? t : t?.name;
                        return (
                          <BioRow
                            key={i}
                            theme={theme}
                            icon={<Users size={18} />}
                            label={meta.teams && meta.teams.length > 1 ? `TEAM ${i + 1}` : "TEAM"}
                            value={String(teamName)}
                            onClick={() => onEntityClick("team", { name: String(teamName), category: "teams" })}
                          />
                        );
                      })
                    : (!meta.homeGym || meta.homeGym === "UNAFFILIATED") && (
                        <BioRow
                          theme={theme}
                          icon={<ShieldAlert size={18} />}
                          label="STATUS"
                          value="UNAFFILIATED"
                        />
                      )}
                </div>
              </div>

              {/* Official Footwear Spec Section */}
              <div className="flex flex-col gap-4">
                <SectionTitle>FOOTWEAR</SectionTitle>
                {assignedShoe.hasDetails ? (
                  <a
                    href={affiliateLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn(
                      "p-[1.5rem] rounded-[1.5rem] border relative overflow-hidden transition-all flex flex-col justify-center shadow-sm group hover:scale-[1.01] duration-300 pointer-events-auto",
                      theme === "dark"
                        ? "bg-zinc-950/40 border-white/5 hover:border-white/10 hover:bg-zinc-950/60"
                        : "bg-zinc-50/60 border-black/5 hover:border-black/10 hover:bg-zinc-50/80"
                    )}
                  >
                    <span className={cn(
                      "text-base font-black uppercase tracking-tight truncate group-hover:text-blue-500 transition-colors",
                      theme === "dark" ? "text-white" : "text-zinc-900"
                    )}>
                      {assignedShoe.model}
                    </span>
                  </a>
                ) : (
                  <div
                    className={cn(
                      "p-[1.5rem] rounded-[1.5rem] border relative overflow-hidden flex flex-col justify-center shadow-sm",
                      theme === "dark"
                        ? "bg-zinc-950/10 border-white/5"
                        : "bg-zinc-50/20 border-black/5"
                    )}
                  >
                    <span className="text-sm font-black uppercase tracking-tight text-zinc-400 dark:text-zinc-600">
                      {assignedShoe.model}
                    </span>
                  </div>
                )}
              </div>

              {/* Membership Registration */}
              <div className="flex flex-col gap-4">
                <SectionTitle>JOINED</SectionTitle>
                <BioRow
                  theme={theme}
                  icon={<Calendar size={18} />}
                  label=""
                  value={memberSince}
                />
              </div>

              {/* Cross-App Apex Passport */}
              <div className="flex flex-col gap-4">
                <SectionTitle>APEX PASSPORT</SectionTitle>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <a
                    href={skillRunProfileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn(
                      "flex items-center justify-between gap-3 px-4 py-3.5 min-h-[56px] rounded-[1.25rem] border transition-colors",
                      theme === "dark"
                        ? "bg-zinc-950/60 border-white/10 hover:border-purple-500/45 hover:bg-purple-500/[0.06]"
                        : "bg-zinc-50 border-black/10 hover:border-purple-500/45 hover:bg-purple-50/40",
                    )}
                  >
                    <div className="flex flex-col min-w-0">
                      <span className="text-[10px] font-black uppercase tracking-widest text-purple-500">
                        APEX SKILL RUN
                      </span>
                      <span className="text-xs font-bold opacity-75 truncate mt-0.5">
                        View Skill Profile
                      </span>
                    </div>
                    <ExternalLink size={15} className="text-purple-500/70 shrink-0" />
                  </a>
                  <a
                    href={apwProfileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn(
                      "flex items-center justify-between gap-3 px-4 py-3.5 min-h-[56px] rounded-[1.25rem] border transition-colors",
                      theme === "dark"
                        ? "bg-zinc-950/60 border-white/15 hover:border-white/35 hover:bg-white/[0.06]"
                        : "bg-zinc-50 border-black/15 hover:border-black/35 hover:bg-zinc-100",
                    )}
                  >
                    <div className="flex flex-col min-w-0">
                      <span
                        className={cn(
                          "text-[10px] font-black uppercase tracking-widest",
                          theme === "dark" ? "text-zinc-200" : "text-zinc-900",
                        )}
                      >
                        APEX PARKOUR WORLD
                      </span>
                      <span className="text-xs font-bold opacity-75 truncate mt-0.5">
                        View Unified Profile
                      </span>
                    </div>
                    <ExternalLink size={15} className="opacity-60 shrink-0" />
                  </a>
                </div>
              </div>
            </InspectorTabContainer>
          )}
        </div>
        
        {isSortOpen && (
          <ASRBottomSheet
            snapPoints={[0, 0.55]}
            activeSnap={isSortOpen ? 0.55 : 0}
            onSnapChange={(snap) => {
              if (snap === 0) setIsSortOpen(false);
            }}
          >
            <div className="flex flex-col px-6 py-4 pb-12 gap-1.5">
              <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-zinc-500 mb-3 pl-1">
                SORT RUNS
              </h3>
              {[
                { id: "points", label: "POINTS" },
                { id: "date", label: "DATE" },
                { id: "time", label: "TIME" },
                { id: "name", label: "COURSE" },
              ].map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => {
                    const nextDir = (opt.id === "time" || opt.id === "name") ? "asc" : "desc";
                    setSortState(opt.id, nextDir);
                    setIsSortOpen(false);
                  }}
                  className={cn(
                    "flex items-center justify-between w-full p-4 rounded-xl transition-all outline-none focus-visible:ring-2",
                    sortCategory === opt.id
                      ? (theme === "dark" ? "bg-white/10" : "bg-black/5")
                      : "hover:bg-zinc-500/10"
                  )}
                >
                  <span className={cn(
                    "text-sm font-black uppercase tracking-widest",
                    sortCategory === opt.id
                      ? (theme === "dark" ? "text-white" : "text-black")
                      : "text-zinc-500"
                  )}>
                    {opt.label}
                  </span>
                  {sortCategory === opt.id && (
                    <Check size={18} className={theme === "dark" ? "text-white" : "text-black"} />
                  )}
                </button>
              ))}
            </div>
          </ASRBottomSheet>
        )}
      </div>
    );
  },
);
