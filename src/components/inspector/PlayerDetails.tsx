import React, { useMemo, useState, useCallback, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useSearchParams, useLocation, useNavigate } from "react-router-dom";
import { ASRWeeklyActivityChart } from "./ASRWeeklyActivityChart";
import { ASRLocationsCard } from "./ASRLocationsCard";
import { ASRLqOpportunities } from "./ASRLqOpportunities";
import { InspectorDisclosure } from "./InspectorDisclosure";
import {
  Building2,
  Users,
  MapPin,
  Pin,
  ArrowLeftRight,
  Footprints,
  Map as MapIcon,
  Zap,
  Globe,
} from "lucide-react";
import {
  ACTIVE_SEASON_LABEL,
  cn,
  CONFIG,
  createSlug,
  buildSisterAppUrl,
  buildApwEntityPath,
  buildSkillRunEntityPath,
  expandPerfActivityItems,
  formatLocation,
  getCombinedFlags,
  getSetterLevel,
  formatYYYYMMDD,
  isSafeHttpUrl,
  parseCalendarDate,
  prefersReducedMotion,
  normalizeCountryKey,
  normalizeSocialUrl,
  resolveCountryEntities,
  scrollToTopSmooth,
  trackEvent,
} from "../../lib/asr-utils";
import { appendEcosystemUtm } from "../../lib/promo-policy";
import { BioRow } from "./BioComponents";
import { FallbackAvatar } from "../common/FallbackAvatar";
import {
  ProfileHeader,
  InspectorVideoStage,
  CompactKpiStrip,
  CompactPromoFooter,
  SectionTitle,
  InstagramIcon,
  InspectorTabContainer,
  InspectorSegmentedControl,
  SeasonSegmentedControl,
  InspectorSpecGrid,
  InspectorSortMenu,
  type InspectorSpecItem,
} from "./InspectorComponents";
import { STAT_DEFINITIONS } from "../../lib/stat-definitions";
import { ASRCompareDrawer } from "./ASRRivalryDrawer";
import { ASRRankList } from "../list/ASRRankList";
import { ASREmptyState } from "../common/ASREmptyState";
import {
  ModalHeaderActionsContext,
  ModalScrollContext,
  ModalStoryActionContext,
} from "../common/ASRBaseModal";
import { PlayerProfile, ASRDataContext } from "../../types";
import { usePlayerDetailsData } from "../../hooks/useInspectorFormatting";
import { useAppStore } from "../../store/useAppStore";
import { useDataStore } from "../../store/useDataStore";
import {
  shareOrDownloadSetterStoryCard,
  shareOrDownloadStoryCard,
} from "../../lib/asr-story-card";

interface PlayerDetailsProps {
  player: PlayerProfile & Record<string, unknown>;
  dataContext: ASRDataContext;
  onEntityClick: (type: string, data: Record<string, unknown>) => void;
  theme: "light" | "dark";
  initialTab?: string;
}

const VALID_PLAYER_TABS = ["runs", "sets", "bio"] as const;
const VALID_PLAYER_MODES = ["all-time", "2026"] as const;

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
    const isDark = theme === "dark";

    const [runLocFilter, setRunLocFilter] = useState<{
      country: string | null;
      city: string | null;
    }>({ country: null, city: null });
    const [showRunLocFilter, setShowRunLocFilter] = useState(false);
    const [setLocFilter, setSetLocFilter] = useState<{
      country: string | null;
      city: string | null;
    }>({ country: null, city: null });
    const [showSetLocFilter, setShowSetLocFilter] = useState(false);

    const urlTab = searchParams.get("tab");

    const initialTabSafe = (VALID_PLAYER_TABS as readonly string[]).includes(
      urlTab as string,
    )
      ? (urlTab as string)
      : initialTab || "runs";
    const [uiTab, setUiTab] = useState<string>(initialTabSafe);
    const [contentTab, setContentTab] = useState<string>(initialTabSafe);

    const urlMode = searchParams.get("mode");
    const eventTypeMode = searchParams.get("eventType");

    let initialModeSafe: "all-time" | "2026" = "all-time";
    if ((VALID_PLAYER_MODES as readonly string[]).includes(urlMode as string)) {
      initialModeSafe = urlMode as "all-time" | "2026";
    } else if (
      (VALID_PLAYER_MODES as readonly string[]).includes(
        eventTypeMode as string,
      )
    ) {
      initialModeSafe = eventTypeMode as "all-time" | "2026";
    }
    const defaultTab = initialTab || "runs";
    const [uiMode, setUiMode] = useState<"all-time" | "2026">(initialModeSafe);
    const [contentMode, setContentMode] = useState<"all-time" | "2026">(initialModeSafe);

    useEffect(() => {
      const nextTab = (VALID_PLAYER_TABS as readonly string[]).includes(
        urlTab as string,
      )
        ? (urlTab as string)
        : defaultTab;
      setUiTab((prev) => (prev === nextTab ? prev : nextTab));
      React.startTransition(() => {
        setContentTab((prev) => (prev === nextTab ? prev : nextTab));
      });

      const nextMode: "all-time" | "2026" =
        urlMode === "2026"
          ? "2026"
          : urlMode === "all-time"
            ? "all-time"
            : eventTypeMode === "2026"
              ? "2026"
              : "all-time";
      setUiMode((prev) => (prev === nextMode ? prev : nextMode));
      React.startTransition(() => {
        setContentMode((prev) => (prev === nextMode ? prev : nextMode));
      });
    }, [urlTab, urlMode, eventTypeMode, defaultTab]);

    const syncUrlParams = useCallback(
      (next: { tab?: string; mode?: "all-time" | "2026" }) => {
        setSearchParams(
          (prev) => {
            const params = new URLSearchParams(prev);
            const effTab = next.tab ?? uiTab;
            const effMode = next.mode ?? uiMode;

            if (effTab && effTab !== defaultTab) {
              params.set("tab", effTab);
            } else {
              params.delete("tab");
            }

            if (params.get("mode") === "2026" || params.get("mode") === "all-time") {
              params.delete("mode");
            }
            if (effMode === "2026") {
              params.set("eventType", "2026");
            } else {
              params.delete("eventType");
            }
            return params;
          },
          { replace: true, state: location.state, preventScrollReset: true },
        );
      },
      [setSearchParams, location.state, uiTab, uiMode, defaultTab],
    );

    const urlSort = searchParams.get("sort");
    const urlDir = searchParams.get("dir");
    const validSorts = ["points", "date", "time", "name"];
    const validDirs = ["desc", "asc"];
    const sortCategory = validSorts.includes(urlSort as string)
      ? (urlSort as "points" | "date" | "time" | "name")
      : "points";
    const sortDirection = validDirs.includes(urlDir as string)
      ? (urlDir as "desc" | "asc")
      : "desc";

    const setSortState = (cat: string, dir: string) => {
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          if (cat === "points" && dir === "desc") {
            params.delete("sort");
            params.delete("dir");
          } else {
            params.set("sort", cat);
            params.set("dir", dir);
          }
          return params;
        },
        { replace: true, state: location.state, preventScrollReset: true },
      );
    };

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

    const [setSort, setSetSort] = useState<"impact" | "date" | "name">("impact");
    const [setSortDir, setSetSortDir] = useState<"asc" | "desc">("desc");

    useEffect(() => {
      setRunLocFilter({ country: null, city: null });
      setShowRunLocFilter(false);
      setSetLocFilter({ country: null, city: null });
      setShowSetLocFilter(false);
      setSetSort("impact");
      setSetSortDir("desc");
    }, [player.pKey, player.name]);

    useEffect(() => {
      setRunLocFilter({ country: null, city: null });
      setShowRunLocFilter(false);
    }, [contentMode]);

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

    const scrollRef = React.useContext(ModalScrollContext);
    const stickyTabBarRef = useRef<HTMLDivElement>(null);
    const runsToolbarRef = useRef<HTMLDivElement>(null);
    const setsToolbarRef = useRef<HTMLDivElement>(null);
    const headerActionsSlot = React.useContext(ModalHeaderActionsContext);
    const setModalStoryAction = React.useContext(ModalStoryActionContext);
    const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);
    const setPinnedPlayerKey = useAppStore((s) => s.setPinnedPlayerKey);
    const setMapFilterMode = useAppStore((s) => s.setMapFilterMode);
    const setPlayingVideoUrl = useAppStore((s) => s.setPlayingVideoUrl);

    const scrollToTop = () => {
      if (scrollRef?.current && scrollRef.current.scrollTop > 150) {
        scrollToTopSmooth(scrollRef.current);
      }
    };

    const scrollToolbarIntoView = useCallback(
      (toolbarEl: HTMLDivElement | null) => {
        const scroller = scrollRef?.current;
        if (!scroller || !toolbarEl) return;
        const scrollerRect = scroller.getBoundingClientRect();
        const toolbarRect = toolbarEl.getBoundingClientRect();
        const stickyHeight =
          stickyTabBarRef.current?.getBoundingClientRect().height || 0;
        const delta = toolbarRect.top - scrollerRect.top - (stickyHeight + 12);
        if (Math.abs(delta) > 8) {
          scroller.scrollTo({
            top: Math.max(0, scroller.scrollTop + delta),
            behavior: prefersReducedMotion() ? "auto" : "smooth",
          });
        }
      },
      [scrollRef],
    );

    const {
      meta,
      pKey,
      stats,
      allTimeStats,
      runs,
      allRuns,
      setterInfo,
      coursesSet,
      rankListSets,
      mappedSetsChartData,
      calculatedAvgLength,
      vitals,
      rankListRuns,
    } = usePlayerDetailsData(player, contentMode, dataContext);

    const snapshotKind = useDataStore((s) => s.snapshotKind);
    const isPlayerHydrated = useDataStore((s) => Boolean(s.hydratedPlayers[pKey]));
    const isPlayerHydrating = snapshotKind === "directory" && !isPlayerHydrated;

    const targetKey = String(meta?.pKey || player.pKey || meta?.name || player.name || "");
    const isPinned = Boolean(targetKey && pinnedPlayerKey === targetKey);
    const isCompareOpen = Boolean(compareParam);

    const targetGender: "M" | "F" =
      (meta?.gender || player.gender) === "F" ? "F" : "M";
    const handleTogglePin = () => {
      if (!targetKey) return;
      setPinnedPlayerKey(isPinned ? null : targetKey, targetGender);
    };

    const handleToggleCompare = () => {
      if (isCompareOpen) {
        setCompareOpponent(null);
        return;
      }
      let defaultCompare = "open";
      if (pinnedPlayerKey && !isPinned) {
        const pinnedObj = useDataStore.getState().atMet?.[pinnedPlayerKey];
        if (pinnedObj?.name) {
          defaultCompare = createSlug(pinnedObj.name);
        }
      }
      setCompareOpponent(defaultCompare);
    };

    const [storyStatus, setStoryStatus] = useState<
      "idle" | "busy" | "shared" | "saved"
    >("idle");
    const storyTimerRef = React.useRef<number | null>(null);

    useEffect(() => {
      return () => {
        if (storyTimerRef.current !== null) {
          window.clearTimeout(storyTimerRef.current);
        }
      };
    }, []);

    const computedSetterLevel = getSetterLevel(
      setterInfo?.impact || 0,
      setterInfo?.sets || coursesSet.length || 0,
    );

    const leadCount =
      setterInfo?.leads || coursesSet.filter((c) => c.role === "LEAD").length;
    const assistCount =
      setterInfo?.assists || coursesSet.filter((c) => c.role === "ASSIST").length;

    const isSetterStoryContext =
      (uiTab === "sets" && coursesSet.length > 0) ||
      (coursesSet.length > 0 && allRuns.length === 0);

    const handleExportStoryCard = async () => {
      if (storyStatus === "busy") return;
      setStoryStatus("busy");
      try {
        let outcome:
          | "previewed"
          | "shared"
          | "downloaded"
          | "cancelled"
          | "failed";
        if (isSetterStoryContext) {
          const cMet = dataContext?.cMet || {};
          const setterRankIndex = (dataContext?.settersWithImpact || []).findIndex(
            (s) =>
              (s.pKey && s.pKey === pKey) ||
              createSlug(s.name || "") === createSlug(meta?.name || player.name || ""),
          );
          const topSets = [...rankListSets]
            .sort((a, b) => {
              const aRec = a as Record<string, unknown>;
              const bRec = b as Record<string, unknown>;
              return (
                Number(bRec.runs ?? bRec.impact ?? bRec.value ?? 0) -
                Number(aRec.runs ?? aRec.impact ?? aRec.value ?? 0)
              );
            })
            .slice(0, 4)
            .map((s) => {
              const sRec = s as Record<string, unknown>;
              const cNameKey = String(s.name || s.pKey || "").toUpperCase();
              const courseMeta = cMet[cNameKey];
              const rawLen = String(courseMeta?.length ?? sRec.length ?? "")
                .trim()
                .replace(/[^0-9.+-]/g, "");
              const parsedLen = rawLen ? Number(rawLen) : null;
              return {
                courseName: String(
                  s.name || (typeof sRec.label === "string" ? sRec.label : ""),
                ),
                location: courseMeta ? formatLocation(courseMeta) : undefined,
                role: String(sRec.role || "LEAD"),
                runs: Number(sRec.runs ?? sRec.impact ?? sRec.value ?? 0),
                lengthMeters:
                  parsedLen !== null && Number.isFinite(parsedLen) && parsedLen > 0
                    ? parsedLen
                    : null,
              };
            });

          outcome = await shareOrDownloadSetterStoryCard({
            player: (meta || player) as PlayerProfile,
            setterRank: setterRankIndex >= 0 ? setterRankIndex + 1 : null,
            setterLevelLabel: computedSetterLevel
              ? `SETTER LVL ${computedSetterLevel}`
              : "COURSE SETTER",
            isCertified: Boolean(
              computedSetterLevel ||
                (meta?.certLevel && meta.certLevel !== "NONE"),
            ),
            sets: setterInfo?.sets || coursesSet.length,
            leads: leadCount,
            assists: assistCount,
            impact:
              setterInfo?.impact ||
              topSets.reduce((acc, item) => acc + item.runs, 0),
            avgLengthMeters: calculatedAvgLength,
            coins: Number(meta?.contributionScore || 0),
            topSets,
          });
        } else {
          const topRuns = [...rankListRuns]
            .sort((a, b) => (b._sortPts || 0) - (a._sortPts || 0))
            .slice(0, 4)
            .map((r) => ({
              courseName: String(r.course || r.label || r.name || ""),
              timeSec: Number(r._sortTime || r.num || r.time || 0),
              lq: Number(r._sortPts || r.points || r.pts || 0),
              rank: r.rank as number | string | undefined,
            }));
          outcome = await shareOrDownloadStoryCard({
            player: (meta || player) as PlayerProfile,
            mode: contentMode,
            rank: stats.rank,
            lq: stats.rating,
            courses: stats.courses,
            runs: stats.runs,
            wins: stats.wins,
            topRuns,
          });
        }
        if (
          outcome === "previewed" ||
          outcome === "cancelled" ||
          outcome === "failed"
        ) {
          setStoryStatus("idle");
          return;
        }
        setStoryStatus(outcome === "shared" ? "shared" : "saved");
        if (storyTimerRef.current !== null) {
          window.clearTimeout(storyTimerRef.current);
        }
        storyTimerRef.current = window.setTimeout(() => {
          setStoryStatus("idle");
          storyTimerRef.current = null;
        }, 2200);
      } catch {
        setStoryStatus("idle");
      }
    };

    const exportStoryRef = React.useRef(handleExportStoryCard);
    exportStoryRef.current = handleExportStoryCard;

    const hasActiveCompareOpponent = Boolean(
      compareParam && compareParam !== "open",
    );

    useEffect(() => {
      if (!setModalStoryAction || hasActiveCompareOpponent) return;
      setModalStoryAction({
        label: isSetterStoryContext
          ? "9:16 Setter Story"
          : "9:16 Player Story",
        status: storyStatus,
        onTrigger: () => {
          void exportStoryRef.current();
        },
      });
      return () => setModalStoryAction(null);
    }, [
      setModalStoryAction,
      hasActiveCompareOpponent,
      isSetterStoryContext,
      storyStatus,
    ]);

    const hasSetterActivity =
      coursesSet.length > 0 ||
      Boolean(computedSetterLevel) ||
      Boolean(setterInfo?.sets) ||
      Boolean(meta?.certLevel && meta.certLevel !== "NONE");
    const showSetsTab =
      hasSetterActivity ||
      ((urlTab === "sets" || initialTab === "sets") && isPlayerHydrating);
    const effectiveUiTab = !showSetsTab && uiTab === "sets" ? "runs" : uiTab;
    const effectiveContentTab =
      !showSetsTab && contentTab === "sets" ? "runs" : contentTab;

    const playerTabs = useMemo(
      () =>
        showSetsTab
          ? [
              { label: "RUNS", value: "runs" },
              { label: "SETS", value: "sets" },
              { label: "BIO", value: "bio" },
            ]
          : [
              { label: "RUNS", value: "runs" },
              { label: "BIO", value: "bio" },
            ],
      [showSetsTab],
    );

    const playerSlug = createSlug(meta?.name || player.name || "");
    const apwEntityKind =
      effectiveUiTab === "sets" || (coursesSet.length > 0 && allRuns.length === 0)
        ? "setter"
        : "player";
    const skillRunProfileUrl = appendEcosystemUtm(
      buildSisterAppUrl(CONFIG.LINKS.SKILL_RUN, {
        path: buildSkillRunEntityPath(apwEntityKind, playerSlug),
        theme,
        forwardUtms: false,
      }),
      "bio_row",
      "skill-run",
      "player",
    );
    const apwProfileUrl = appendEcosystemUtm(
      buildSisterAppUrl(CONFIG.LINKS.APW, {
        path: buildApwEntityPath(apwEntityKind, playerSlug),
        theme,
        forwardUtms: false,
      }),
      "bio_row",
      "apw",
      "player",
    );

    const handleFindUnrunCourses = useCallback(() => {
      if (targetKey && pinnedPlayerKey !== targetKey) {
        setPinnedPlayerKey(targetKey, targetGender);
      }
      setMapFilterMode("unrun");
      navigate(
        contentMode === "2026"
          ? "/courses?filter=unrun&eventType=2026"
          : "/courses?filter=unrun",
      );
    }, [pinnedPlayerKey, setPinnedPlayerKey, targetKey, targetGender, setMapFilterMode, navigate, contentMode]);

    const handleFindBoostCourses = useCallback(() => {
      if (targetKey && pinnedPlayerKey !== targetKey) {
        setPinnedPlayerKey(targetKey, targetGender);
      }
      setMapFilterMode("boost");
      navigate(
        contentMode === "2026"
          ? "/courses?filter=boost&eventType=2026"
          : "/courses?filter=boost",
      );
    }, [pinnedPlayerKey, setPinnedPlayerKey, targetKey, targetGender, setMapFilterMode, navigate, contentMode]);

    const hasMultiRunLocations = useMemo(() => {
      const cMet = dataContext?.cMet || {};
      const countries = new Set<string>();
      const cities = new Set<string>();
      for (const item of rankListRuns) {
        const itemRec = item as Record<string, unknown>;
        const lookupKey = String(
          item.course || item.label || item.name || "",
        ).toUpperCase();
        const courseMeta = (lookupKey && cMet[lookupKey]) || item.courseMeta;
        const rawCountry = String(
          courseMeta?.country || item.country || "",
        ).trim();
        const rawFlag = String(courseMeta?.flag || itemRec.flag || "").trim();
        const country = resolveCountryEntities(rawCountry, rawFlag)[0]?.key || "";
        const rawCity = String(courseMeta?.city || item.city || "").trim();
        const city =
          rawCity && rawCity.toUpperCase() !== "UNKNOWN"
            ? rawCity.toUpperCase()
            : "";
        if (country) countries.add(country);
        if (city) cities.add(`${city}||${country}`);
        if (countries.size > 1 || cities.size > 1) return true;
      }
      return false;
    }, [rankListRuns, dataContext?.cMet]);

    const hasMultiSetLocations = useMemo(() => {
      const cMet = dataContext?.cMet || {};
      const countries = new Set<string>();
      const cities = new Set<string>();
      for (const item of rankListSets) {
        const itemRec = item as Record<string, unknown>;
        const lookupKey = String(
          itemRec.course || itemRec.label || item.name || "",
        ).toUpperCase();
        const courseMeta = (lookupKey && cMet[lookupKey]) || undefined;
        const rawCountry = String(
          courseMeta?.country || itemRec.country || "",
        ).trim();
        const rawFlag = String(courseMeta?.flag || itemRec.flag || "").trim();
        const country = resolveCountryEntities(rawCountry, rawFlag)[0]?.key || "";
        const rawCity = String(courseMeta?.city || itemRec.city || "").trim();
        const city =
          rawCity && rawCity.toUpperCase() !== "UNKNOWN"
            ? rawCity.toUpperCase()
            : "";
        if (country) countries.add(country);
        if (city) cities.add(`${city}||${country}`);
        if (countries.size > 1 || cities.size > 1) return true;
      }
      return false;
    }, [rankListSets, dataContext?.cMet]);

    const sortedRankListRuns = useMemo(() => {
      const cMet = dataContext?.cMet || {};
      const targetCountryKey = runLocFilter.country
        ? normalizeCountryKey(runLocFilter.country)
        : "";
      const filtered =
        targetCountryKey || runLocFilter.city
          ? rankListRuns.filter((item) => {
              const key = String(
                item.course || item.label || item.name || "",
              ).toUpperCase();
              const courseMeta = cMet[key];
              const itemCountryKey = normalizeCountryKey(
                String(courseMeta?.country || item.country || "").trim(),
              );
              const itemCity = String(
                courseMeta?.city || item.city || "",
              ).trim();
              if (targetCountryKey && itemCountryKey !== targetCountryKey) {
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
        const aDate = a._sortDate || 0;
        const bDate = b._sortDate || 0;
        if (sortCategory === "date") {
          if (!aDate && !bDate) return (a._sortTime || 0) - (b._sortTime || 0);
          if (!aDate) return 1;
          if (!bDate) return -1;
          const primary = aDate - bDate;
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
          if (!aDate && !bDate) return 0;
          if (!aDate) return 1;
          if (!bDate) return -1;
          return bDate - aDate;
        } else {
          const primary = (a._sortPts || 0) - (b._sortPts || 0);
          if (primary !== 0) return sortDirection === "desc" ? -primary : primary;
          return (a._sortTime || 0) - (b._sortTime || 0);
        }
      });
      return result;
    }, [rankListRuns, sortCategory, sortDirection, runLocFilter, dataContext?.cMet]);

    const filteredRankListSets = useMemo(() => {
      const cMet = dataContext?.cMet || {};
      const ranked = rankListSets.map((item, idx) => ({
        ...item,
        rank: (item as Record<string, unknown>).rank ?? idx + 1,
      }));
      const targetSetCountryKey = setLocFilter.country
        ? normalizeCountryKey(setLocFilter.country)
        : "";
      const filtered =
        !targetSetCountryKey && !setLocFilter.city
          ? ranked
          : ranked.filter((item) => {
              const key = String(item.name || item.pKey || "").toUpperCase();
              const courseMeta = cMet[key];
              const itemCountryKey = normalizeCountryKey(
                String(
                  courseMeta?.country ||
                    (item as Record<string, unknown>).country ||
                    "",
                ).trim(),
              );
              const itemCity = String(
                courseMeta?.city || (item as Record<string, unknown>).city || "",
              ).trim();
              if (targetSetCountryKey && itemCountryKey !== targetSetCountryKey) {
                return false;
              }
              if (setLocFilter.city && itemCity !== setLocFilter.city) {
                return false;
              }
              return true;
            });

      const dir = setSortDir === "asc" ? 1 : -1;
      return [...filtered].sort((a, b) => {
        const aRec = a as Record<string, unknown>;
        const bRec = b as Record<string, unknown>;
        const aImpact = Number(aRec.runs ?? aRec.impact ?? aRec.value ?? 0);
        const bImpact = Number(bRec.runs ?? bRec.impact ?? bRec.value ?? 0);
        if (setSort === "date") {
          const aMeta = cMet[String(a.name || a.pKey || "").toUpperCase()];
          const bMeta = cMet[String(b.name || b.pKey || "").toUpperCase()];
          const aMs =
            parseCalendarDate(
              (aRec.dateSet || aRec.date || aMeta?.dateSet) as
                | string
                | number
                | Date
                | null
                | undefined,
            )?.getTime() ?? null;
          const bMs =
            parseCalendarDate(
              (bRec.dateSet || bRec.date || bMeta?.dateSet) as
                | string
                | number
                | Date
                | null
                | undefined,
            )?.getTime() ?? null;
          if (aMs === null && bMs === null) return bImpact - aImpact;
          if (aMs === null) return 1;
          if (bMs === null) return -1;
          if (aMs !== bMs) return (aMs - bMs) * dir;
          return bImpact - aImpact;
        }
        if (setSort === "name") {
          const cmp = String(a.name || a.pKey || "").localeCompare(
            String(b.name || b.pKey || ""),
          );
          if (cmp !== 0) return cmp * dir;
          return bImpact - aImpact;
        }
        if (aImpact !== bImpact) return (aImpact - bImpact) * dir;
        return String(a.name || "").localeCompare(String(b.name || ""));
      });
    }, [rankListSets, setLocFilter, dataContext?.cMet, setSort, setSortDir]);

    const assignedShoe = useMemo(() => {
      const rawShoe = vitals.shoe;
      const hasShoe = rawShoe && rawShoe !== "-";
      return hasShoe ? rawShoe : "Unknown";
    }, [vitals.shoe]);

    const isBioActive =
      effectiveContentTab === "bio" || effectiveUiTab === "bio";

    // Lazy-subscribe to courseRunsHistory only when BIO tab is active (avoids re-renders on RUNS/SETS)
    const bioCourseRunsHistory = useDataStore((s) =>
      isBioActive ? s.courseRunsHistory : null,
    );

    // Lazy-compute Joined date only when BIO tab is active (avoids full courseRunsHistory scan on mount)
    const memberSince = useMemo(() => {
      if (!isBioActive) return "";
      const dates: Date[] = [];
      const playerCoursesUpper = new Set<string>();
      allRuns.forEach((r: Record<string, unknown>) => {
        const d = parseCalendarDate(r.date as string | number | Date | null | undefined);
        if (d) dates.push(d);
        const courseUpper = String(r.course || r.courseName || "")
          .trim()
          .toUpperCase();
        if (courseUpper) playerCoursesUpper.add(courseUpper);
      });
      const playerKey = meta?.pKey || player.pKey;
      const historyMap = bioCourseRunsHistory || dataContext.courseRunsHistory;
      if (playerKey && historyMap) {
        const historyBuckets =
          playerCoursesUpper.size > 0
            ? Array.from(playerCoursesUpper)
                .map((c) => historyMap[c])
                .filter(Boolean)
            : Object.values(historyMap);
        historyBuckets.forEach((entries) => {
          entries.forEach((entry) => {
            if (entry.pKey === playerKey && entry.date) {
              const d = parseCalendarDate(entry.date);
              if (d) dates.push(d);
            }
          });
        });
      }
      rankListSets.forEach((s: Record<string, unknown>) => {
        const d = parseCalendarDate(
          (s.dateSet || s.date) as string | number | Date | null | undefined,
        );
        if (d) dates.push(d);
      });

      if (dates.length === 0) return "";
      dates.sort((a, b) => a.getTime() - b.getTime());
      return formatYYYYMMDD(dates[0]);
    }, [isBioActive, allRuns, rankListSets, bioCourseRunsHistory, dataContext.courseRunsHistory, meta?.pKey, player.pKey]);

    const bioFootprint = useMemo(() => {
      const baseCities = Math.round(Number(meta.cities || 0));
      const baseCountries = Math.round(Number(meta.countries || 0));
      if (!isBioActive) {
        return { cities: baseCities, countries: baseCountries };
      }
      const cMet = dataContext?.cMet || {};
      const citySet = new Set<string>();
      const countrySet = new Set<string>();
      for (const entry of [...allRuns, ...rankListSets]) {
        const rec = entry as Record<string, unknown>;
        const lookupKey = String(
          rec.course || rec.label || rec.name || "",
        ).toUpperCase();
        const courseMeta = (lookupKey && cMet[lookupKey]) || undefined;
        const rawCountry = String(
          courseMeta?.country || rec.country || "",
        ).trim();
        const rawFlag = String(courseMeta?.flag || rec.flag || "").trim();
        const country = resolveCountryEntities(rawCountry, rawFlag)[0]?.key || "";
        const rawCity = String(courseMeta?.city || rec.city || "").trim();
        const city =
          rawCity && rawCity.toUpperCase() !== "UNKNOWN"
            ? rawCity.toUpperCase()
            : "";
        if (country) countrySet.add(country);
        if (city) citySet.add(`${city}||${country}`);
      }
      return {
        cities: Math.max(baseCities, citySet.size),
        countries: Math.max(baseCountries, countrySet.size),
      };
    }, [isBioActive, meta.cities, meta.countries, allRuns, rankListSets, dataContext?.cMet]);

    const wrPct =
      (stats.courses || stats.runs) > 0
        ? `${((stats.wins / (stats.courses || stats.runs)) * 100).toFixed(2)}%`
        : "0.00%";

    const allTimeWrPct =
      (allTimeStats.courses || allTimeStats.runs) > 0
        ? `${((allTimeStats.wins / (allTimeStats.courses || allTimeStats.runs)) * 100).toFixed(2)}%`
        : "0.00%";

    const verifiedRunsCount =
      allTimeStats.runs || Math.round(Number(meta.runs || allRuns.length || 0));

    const careerSpecs = useMemo<InspectorSpecItem[]>(() => {
      const rows: InspectorSpecItem[] = [
        {
          label: "Total Points",
          value: allTimeStats.pts.toFixed(2),
          hintTitle: STAT_DEFINITIONS.totalPoints.title,
          hint: STAT_DEFINITIONS.totalPoints.description,
        },
        {
          label: "Verified Runs",
          value: String(verifiedRunsCount),
          hintTitle: STAT_DEFINITIONS.verifiedRuns.title,
          hint: STAT_DEFINITIONS.verifiedRuns.description,
        },
        {
          label: "CR %",
          value: allTimeWrPct,
          hintTitle: STAT_DEFINITIONS.crRate.title,
          hint: STAT_DEFINITIONS.crRate.description,
        },
        {
          label: "🔥",
          value: String(allTimeStats.fires),
          hintTitle: STAT_DEFINITIONS.fires.title,
          hint: STAT_DEFINITIONS.fires.description,
        },
      ];
      if (coursesSet.length > 0 || (meta.films || 0) > 0) {
        rows.push(
          {
            label: "Lead / Assist Sets",
            value: `${leadCount} / ${assistCount}`,
            hintTitle: STAT_DEFINITIONS.leadAssistSets.title,
            hint: STAT_DEFINITIONS.leadAssistSets.description,
          },
          {
            label: "Films",
            value: String(meta.films || 0),
            hintTitle: STAT_DEFINITIONS.films.title,
            hint: STAT_DEFINITIONS.films.description,
          },
          {
            label: "Avg Set Length",
            value: `${calculatedAvgLength.toFixed(2)}m`,
            hintTitle: STAT_DEFINITIONS.avgSetLength.title,
            hint: STAT_DEFINITIONS.avgSetLength.description,
          },
          {
            label: "🪙",
            value: (meta.contributionScore || 0).toFixed(2),
            hintTitle: STAT_DEFINITIONS.coins.title,
            hint: STAT_DEFINITIONS.coins.description,
          },
        );
      }
      if (memberSince) {
        rows.push({
          label: "Joined",
          value: memberSince,
          hintTitle: STAT_DEFINITIONS.joined.title,
          hint: STAT_DEFINITIONS.joined.description,
        });
      }
      return rows;
    }, [
      allTimeStats.pts,
      verifiedRunsCount,
      allTimeStats.fires,
      allTimeWrPct,
      coursesSet.length,
      meta.films,
      meta.contributionScore,
      leadCount,
      assistCount,
      calculatedAvgLength,
      memberSince,
    ]);

    const expandedActivityRuns = useMemo(
      () =>
        expandPerfActivityItems(allRuns, {
          pKey: meta?.pKey || player.pKey || player.name,
          courseRunsHistory:
            bioCourseRunsHistory || dataContext.courseRunsHistory,
        }),
      [
        allRuns,
        meta?.pKey,
        player.pKey,
        player.name,
        bioCourseRunsHistory,
        dataContext.courseRunsHistory,
      ],
    );

    const combinedActivity = useMemo(
      () => [...expandedActivityRuns, ...mappedSetsChartData],
      [expandedActivityRuns, mappedSetsChartData],
    );

    const { featuredVideoRun, bioFeaturedVideoRun, runsVideoQueue } = useMemo(() => {
      const pool = rankListRuns.length > 0 ? rankListRuns : allRuns;
      const candidates = pool.filter((item) => {
        const rec = item as Record<string, unknown>;
        return (
          isSafeHttpUrl(rec.videoUrl as string | undefined) &&
          Number(rec._sortTime ?? rec.time ?? 0) > 0
        );
      });
      if (candidates.length === 0) {
        return {
          featuredVideoRun: null,
          bioFeaturedVideoRun: null,
          runsVideoQueue: undefined as
            | Array<{ url: string; title?: string | null }>
            | undefined,
        };
      }

      const sorted = [...candidates].sort((a, b) => {
        const aRec = a as Record<string, unknown>;
        const bRec = b as Record<string, unknown>;
        const aPts = Number(aRec._sortPts ?? aRec.pts ?? aRec.value ?? 0);
        const bPts = Number(bRec._sortPts ?? bRec.pts ?? bRec.value ?? 0);
        if (bPts !== aPts) return bPts - aPts;
        const aRank = Number(aRec.rank || 999);
        const bRank = Number(bRec.rank || 999);
        if (aRank !== bRank) return aRank - bRank;
        return (
          Number(aRec._sortTime ?? aRec.time ?? 0) -
          Number(bRec._sortTime ?? bRec.time ?? 0)
        );
      });

      const toHighlight = (rec: Record<string, unknown>) => {
        const courseName = String(
          rec.course || rec.label || rec.name || "Course",
        ).trim();
        const timeSec = Number(rec._sortTime ?? rec.time ?? 0);
        const lq = Number(rec._sortPts ?? rec.pts ?? rec.value ?? 0);
        const rank = Number(rec.rank || 0);
        const videoUrl = String(rec.videoUrl || "").trim();
        const parsedDate = parseCalendarDate(
          rec.date as string | number | Date | null | undefined,
        );
        return {
          courseName,
          timeSec,
          lq,
          rank,
          isCR: rank === 1,
          videoUrl,
          dateStr: parsedDate ? formatYYYYMMDD(parsedDate) : "",
        };
      };

      const primary = toHighlight(sorted[0] as Record<string, unknown>);
      const secondaryRaw = sorted.find(
        (c) => String((c as Record<string, unknown>).videoUrl || "").trim() !== primary.videoUrl,
      ) as Record<string, unknown> | undefined;
      const bioHighlight = secondaryRaw ? toHighlight(secondaryRaw) : primary;

      const queueSource = sortedRankListRuns.length > 0 ? sortedRankListRuns : sorted;
      const displayName = String(meta?.name || player.name || "Run").trim();
      const queue: Array<{ url: string; title?: string | null }> = [];
      for (const item of queueSource) {
        const rec = item as Record<string, unknown>;
        const url = String(rec.videoUrl || "").trim();
        if (!isSafeHttpUrl(url)) continue;
        const label = String(rec.course || rec.label || rec.name || "Course").trim();
        const t = Number(rec._sortTime ?? rec.time ?? 0);
        queue.push({
          url,
          title:
            Number.isFinite(t) && t > 0
              ? `${displayName} · ${label} (${t.toFixed(2)})`
              : `${displayName} · ${label}`,
        });
      }

      return {
        featuredVideoRun: primary,
        bioFeaturedVideoRun: bioHighlight,
        runsVideoQueue: queue.length > 1 ? queue : undefined,
      };
    }, [rankListRuns, allRuns, sortedRankListRuns, meta?.name, player.name]);

    const { featuredSetVideo, setsVideoQueue } = useMemo(() => {
      if (rankListSets.length === 0) {
        return {
          featuredSetVideo: null,
          setsVideoQueue: undefined as
            | Array<{ url: string; title?: string | null }>
            | undefined,
        };
      }
      const resolveSetVideoUrl = (rec: Record<string, unknown>): string => {
        const candidates = [
          rec.videoUrl,
          rec.demoVideo,
          (rec.allTimeAthletesM as [string, number, string?][] | undefined)?.[0]?.[2],
          (rec.allTimeAthletesF as [string, number, string?][] | undefined)?.[0]?.[2],
        ];
        for (const c of candidates) {
          if (typeof c === "string" && isSafeHttpUrl(c.trim())) {
            return c.trim();
          }
        }
        return "";
      };

      const withVideo: Array<{
        courseName: string;
        videoUrl: string;
        runs: number;
        role: string;
        dateStr: string;
      }> = [];
      for (const item of rankListSets) {
        const rec = item as Record<string, unknown>;
        const videoUrl = resolveSetVideoUrl(rec);
        if (!videoUrl) continue;
        const courseName = String(rec.name || rec.label || rec.pKey || "Course").trim();
        const runsCount = Math.round(Number(rec.runs ?? rec.impact ?? 0));
        const role = String(rec.role || "SET").toUpperCase();
        const parsedDate = parseCalendarDate(
          (rec.dateSet || rec.date) as string | number | Date | null | undefined,
        );
        withVideo.push({
          courseName,
          videoUrl,
          runs: runsCount,
          role,
          dateStr: parsedDate ? formatYYYYMMDD(parsedDate) : "",
        });
      }

      if (withVideo.length === 0) {
        return { featuredSetVideo: null, setsVideoQueue: undefined };
      }

      const setterDisplay = String(meta?.name || player.name || "Setter").trim();
      const queue =
        withVideo.length > 1
          ? withVideo.map((v) => ({
              url: v.videoUrl,
              title: `${v.courseName} · Set by ${setterDisplay}`,
            }))
          : undefined;

      return {
        featuredSetVideo: withVideo[0],
        setsVideoQueue: queue,
      };
    }, [rankListSets, meta?.name, player.name]);

    const headerUtilityActions = (
      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          onClick={handleTogglePin}
          aria-pressed={isPinned}
          aria-label={isPinned ? "Unpin profile" : "Pin profile"}
          title={
            isPinned
              ? "Pinned Profile across Home & Course Map (click to unpin)"
              : "Pin profile to track across Home & Course Map"
          }
          className={cn(
            "p-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl active:scale-95 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
            isPinned
              ? "text-orange-500 bg-orange-500/12"
              : isDark
                ? "text-zinc-400 hover:text-white hover:bg-zinc-800/40"
                : "text-zinc-500 hover:text-black hover:bg-zinc-100",
          )}
        >
          <Pin
            size={18}
            strokeWidth={2.5}
            className={cn(isPinned && "fill-current")}
          />
        </button>

        <button
          type="button"
          onClick={handleToggleCompare}
          aria-pressed={isCompareOpen}
          aria-label={
            isCompareOpen
              ? "Close head-to-head comparison"
              : "Head-to-head comparison"
          }
          title={
            isCompareOpen
              ? "Close head-to-head comparison"
              : "Head-to-head comparison (H2H)"
          }
          className={cn(
            "p-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl active:scale-95 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
            isCompareOpen
              ? "text-orange-500 bg-orange-500/12"
              : isDark
                ? "text-zinc-400 hover:text-white hover:bg-zinc-800/40"
                : "text-zinc-500 hover:text-black hover:bg-zinc-100",
          )}
        >
          <ArrowLeftRight size={18} strokeWidth={2.5} />
        </button>
      </div>
    );

    const rawRankStr = String(stats.rank);
    const displayRank =
      rawRankStr === "UR" || rawRankStr.startsWith("#")
        ? rawRankStr
        : `#${rawRankStr}`;

    const showHeaderKpis = !compareParam;
    const isSetterKpiActive =
      effectiveUiTab === "sets" && coursesSet.length > 0;
    const isBioKpiActive = effectiveUiTab === "bio";
    const displayName = String(meta?.name || player.name || "Player");

    const renderRunHeroStage = (
      clip: NonNullable<typeof featuredVideoRun> | null,
      isPrimaryBest: boolean,
    ) => {
      if (!clip) return null;
      const prefix = clip.isCR
        ? "🥇 Record"
        : isPrimaryBest
          ? "Best Run"
          : "Verified Run";
      return (
        <div className="flex flex-col gap-1.5">
          <InspectorVideoStage
            videoUrl={clip.videoUrl}
            ariaLabel={`Watch ${displayName} run on ${clip.courseName}`}
            theme={theme}
            onPlay={() =>
              setPlayingVideoUrl(
                clip.videoUrl,
                `${displayName} · ${clip.courseName} (${clip.timeSec.toFixed(2)})`,
                runsVideoQueue,
              )
            }
          />
          <div className="flex items-center justify-between gap-2 px-0.5 text-[10px] font-mono font-bold uppercase tracking-wider min-w-0 tabular-nums">
            <span className="opacity-70 truncate">
              {[prefix, clip.courseName, clip.dateStr].filter(Boolean).join(" · ")}
            </span>
            <span
              className={cn(
                "font-black shrink-0",
                isDark ? "text-orange-400" : "text-orange-700",
              )}
            >
              {clip.lq > 0
                ? `${clip.timeSec.toFixed(2)} · ${clip.lq.toFixed(2)} LQ`
                : clip.timeSec.toFixed(2)}
            </span>
          </div>
        </div>
      );
    };

    const renderSetterHeroStage = () => {
      if (!featuredSetVideo) {
        return renderRunHeroStage(featuredVideoRun, true);
      }
      return (
        <div className="flex flex-col gap-1.5">
          <InspectorVideoStage
            videoUrl={featuredSetVideo.videoUrl}
            ariaLabel={`Watch course set by ${displayName}: ${featuredSetVideo.courseName}`}
            theme={theme}
            onPlay={() =>
              setPlayingVideoUrl(
                featuredSetVideo.videoUrl,
                `${featuredSetVideo.courseName} · Set by ${displayName}`,
                setsVideoQueue,
              )
            }
          />
          <div className="flex items-center justify-between gap-2 px-0.5 text-[10px] font-mono font-bold uppercase tracking-wider min-w-0 tabular-nums">
            <span className="opacity-70 truncate">
              {["TOP SET", featuredSetVideo.courseName, featuredSetVideo.dateStr]
                .filter(Boolean)
                .join(" · ")}
            </span>
            <span
              className={cn(
                "font-black shrink-0",
                isDark ? "text-emerald-400" : "text-emerald-700",
              )}
            >
              {featuredSetVideo.runs} {featuredSetVideo.runs === 1 ? "RUN" : "RUNS"}
            </span>
          </div>
        </div>
      );
    };

    return (
      <div
        className={cn(
          "flex flex-col relative pb-16 transition-colors",
          isDark ? "bg-[#030303] text-zinc-100" : "bg-white text-zinc-900",
        )}
      >
        {headerActionsSlot
          ? createPortal(headerUtilityActions, headerActionsSlot)
          : null}

        <ProfileHeader
          theme={theme}
          avatar={<FallbackAvatar name={meta?.name || player.name} sizeCls="text-xl" />}
          title={
            <span className="flex items-center gap-2">
              <span className="shrink-0 leading-none">{getCombinedFlags(meta || player)}</span>
              <span>{meta?.name || player.name}</span>
            </span>
          }
          subtitle={
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-500 w-full min-w-0">
              <MapPin size={12} className="shrink-0 opacity-75" />
              <span className="truncate">{formatLocation(meta || player)}</span>
            </div>
          }
          extra={
            !headerActionsSlot || showHeaderKpis ? (
              <div className="flex flex-col gap-3">
                {/* Standalone fallback utility bar when rendered outside ASRBaseModal */}
                {!headerActionsSlot && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleTogglePin}
                      aria-pressed={isPinned}
                      className={cn(
                        "min-h-[44px] px-2.5 rounded-xl border text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors active:scale-[0.98] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
                        isPinned
                          ? "bg-orange-600/15 border-orange-500/40 text-orange-500"
                          : isDark
                            ? "bg-zinc-900/90 border-white/10 text-zinc-200 hover:bg-zinc-800"
                            : "bg-zinc-100 border-black/10 text-zinc-800 hover:bg-zinc-200",
                      )}
                    >
                      <Pin
                        size={14}
                        strokeWidth={2.5}
                        className={cn("shrink-0", isPinned ? "fill-orange-500" : "")}
                      />
                      <span className="truncate">{isPinned ? "Pinned" : "Pin"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleCompare}
                      aria-pressed={isCompareOpen}
                      className={cn(
                        "min-h-[44px] px-2.5 rounded-xl border text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors active:scale-[0.98] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
                        isCompareOpen
                          ? "bg-orange-600 text-white border-orange-500"
                          : isDark
                            ? "bg-zinc-900/90 border-white/10 text-zinc-200 hover:bg-zinc-800"
                            : "bg-zinc-100 border-black/10 text-zinc-800 hover:bg-zinc-200",
                      )}
                    >
                      <ArrowLeftRight size={14} strokeWidth={2.5} className="shrink-0" />
                      <span className="truncate">{isCompareOpen ? "Close H2H" : "H2H"}</span>
                    </button>
                  </div>
                )}

                {showHeaderKpis && (
                  <>
                    {isSetterKpiActive
                      ? renderSetterHeroStage()
                      : isBioKpiActive
                        ? renderRunHeroStage(
                            bioFeaturedVideoRun,
                            bioFeaturedVideoRun?.videoUrl === featuredVideoRun?.videoUrl,
                          )
                        : renderRunHeroStage(featuredVideoRun, true)}

                    <CompactKpiStrip
                      theme={theme}
                      statContext={isSetterKpiActive ? "setter" : "player"}
                      items={
                        isSetterKpiActive
                          ? [
                              {
                                label: "Level",
                                value: computedSetterLevel ? (
                                  <span className="inline-flex items-center justify-center bg-red-600 text-white rounded-md px-1.5 py-0.5 text-xs leading-none">
                                    {computedSetterLevel}
                                  </span>
                                ) : (
                                  "—"
                                ),
                                hintTitle: STAT_DEFINITIONS.setterLevel.title,
                                hint: STAT_DEFINITIONS.setterLevel.description,
                              },
                              {
                                label: "Impact",
                                value: setterInfo?.impact || 0,
                                hintTitle: STAT_DEFINITIONS.setterImpact.title,
                                hint: STAT_DEFINITIONS.setterImpact.description,
                                accentClass: "text-orange-500",
                              },
                              {
                                label: "Sets",
                                value: coursesSet.length,
                                hintTitle: STAT_DEFINITIONS.sets.title,
                                hint: `${leadCount} lead sets · ${assistCount} assist sets. ${STAT_DEFINITIONS.sets.description}`,
                              },
                              {
                                label: "🪙",
                                value: (meta.contributionScore || 0).toFixed(2),
                                hintTitle: STAT_DEFINITIONS.coins.title,
                                hint: STAT_DEFINITIONS.coins.description,
                              },
                            ]
                          : isBioKpiActive
                            ? [
                                {
                                  label: "Joined",
                                  value: memberSince ? memberSince.slice(0, 4) : "—",
                                  hintTitle: STAT_DEFINITIONS.joined.title,
                                  hint: memberSince
                                    ? `Earliest verified run or set: ${memberSince}. ${STAT_DEFINITIONS.joined.description}`
                                    : STAT_DEFINITIONS.joined.description,
                                },
                                {
                                  label: "Runs",
                                  value: verifiedRunsCount,
                                  hintTitle: STAT_DEFINITIONS.verifiedRuns.title,
                                  hint: STAT_DEFINITIONS.verifiedRuns.description,
                                },
                                {
                                  label: "Cities",
                                  value: bioFootprint.cities,
                                  hintTitle: "Cities Active",
                                  hint: "Unique cities with verified runs or course sets all-time.",
                                },
                                {
                                  label: "Countries",
                                  value: bioFootprint.countries,
                                  hintTitle: "Countries Active",
                                  hint: "Unique countries with verified runs or course sets all-time.",
                                },
                              ]
                            : [
                                {
                                  label: "Rank",
                                  value: displayRank,
                                  hintTitle:
                                    rawRankStr === "UR"
                                      ? STAT_DEFINITIONS.rankUnqualified.title
                                      : contentMode === "2026"
                                        ? `${ACTIVE_SEASON_LABEL} Division Rank`
                                        : STAT_DEFINITIONS.rank.title,
                                  hint:
                                    rawRankStr === "UR"
                                      ? STAT_DEFINITIONS.rankUnqualified.description
                                      : STAT_DEFINITIONS.rank.description,
                                },
                                {
                                  label: "LQ",
                                  value: stats.rating.toFixed(2),
                                  hintTitle: STAT_DEFINITIONS.lq.title,
                                  hint: STAT_DEFINITIONS.lq.description,
                                  accentClass: "text-orange-500",
                                },
                                {
                                  label: "CR",
                                  value: stats.wins,
                                  hintTitle: STAT_DEFINITIONS.cr.title,
                                  hint:
                                    contentMode === "2026"
                                      ? `${ACTIVE_SEASON_LABEL} course records held (${wrPct} CR rate). ${STAT_DEFINITIONS.cr.description}`
                                      : `All-Time course records held (${wrPct} CR rate). ${STAT_DEFINITIONS.cr.description}`,
                                },
                                {
                                  label: "Courses",
                                  value: stats.courses,
                                  hintTitle: STAT_DEFINITIONS.courses.title,
                                  hint: STAT_DEFINITIONS.courses.description,
                                },
                              ]
                      }
                    />
                  </>
                )}
              </div>
            ) : undefined
          }
        />

        {/* When Head-to-Head is open, let it cleanly own the modal body */}
        {compareParam ? (
          <ASRCompareDrawer
            basePlayer={meta || player}
            opponentSlug={compareParam}
            onSelectOpponent={setCompareOpponent}
            onEntityClick={onEntityClick}
            dataContext={dataContext}
            theme={theme}
          />
        ) : (
          <>
            {/* Single Sticky Tab Bar */}
            <div
              ref={stickyTabBarRef}
              className={cn(
                "flex items-center justify-center border-b sticky -top-px z-30 transition-colors py-2 px-4",
                isDark
                  ? "border-white/[0.08] bg-[#030303]"
                  : "border-black/[0.08] bg-white",
              )}
            >
              <InspectorSegmentedControl
                options={playerTabs}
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
                ariaLabel="Player sections"
              />
            </div>

            <div
              className={cn(
                "flex flex-col flex-1 transition-colors",
                isDark ? "bg-[#030303]" : "bg-white",
              )}
            >
              {effectiveContentTab === "runs" && (
                <InspectorTabContainer tight>
                  {/* Inline Season + Location Filter + Sort Bar */}
                  <div
                    ref={runsToolbarRef}
                    className="flex items-center justify-between gap-2 w-full"
                  >
                    <SeasonSegmentedControl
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
                    />

                    <div className="flex items-center gap-1.5 shrink-0">
                      {(hasMultiRunLocations ||
                        Boolean(runLocFilter.country || runLocFilter.city)) && (
                        <button
                          type="button"
                          aria-expanded={showRunLocFilter}
                          aria-label="Filter runs by country or city"
                          title="Filter by location"
                          onClick={() => {
                            setShowRunLocFilter((prev) => {
                              const next = !prev;
                              if (next) {
                                requestAnimationFrame(() =>
                                  scrollToolbarIntoView(runsToolbarRef.current),
                                );
                              }
                              return next;
                            });
                          }}
                          className={cn(
                            "h-[44px] sm:h-[36px] min-w-[44px] sm:min-w-[36px] px-2.5 rounded-xl border text-[10px] font-display font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
                            showRunLocFilter ||
                              Boolean(runLocFilter.country || runLocFilter.city)
                              ? "bg-orange-600 border-orange-500 text-white"
                              : isDark
                                ? "bg-zinc-900/80 border-white/10 text-zinc-300 hover:text-white"
                                : "bg-zinc-100/90 border-black/10 text-zinc-700 hover:text-black",
                          )}
                        >
                          <Globe size={13} strokeWidth={2.5} className="shrink-0" />
                          {(runLocFilter.city || runLocFilter.country) && (
                            <span className="truncate max-w-[96px]">
                              {runLocFilter.city || runLocFilter.country}
                            </span>
                          )}
                        </button>
                      )}

                      <InspectorSortMenu
                        ariaLabel="Sort player runs"
                        theme={theme}
                        value={sortCategory}
                        direction={sortDirection}
                        options={[
                          { value: "points", label: "LQ", desc: "Locomotive Quotient" },
                          { value: "date", label: "Date", desc: "Most recent verified" },
                          { value: "time", label: "Time", desc: "Fastest clock time" },
                          { value: "name", label: "Course", desc: "Alphabetical" },
                        ]}
                        onSelect={(next) => {
                          const nextDir =
                            next === "time" || next === "name" ? "asc" : "desc";
                          setSortState(next, nextDir);
                        }}
                        onToggleDirection={() =>
                          setSortState(
                            sortCategory,
                            sortDirection === "desc" ? "asc" : "desc",
                          )
                        }
                      />
                    </div>
                  </div>

                  {showRunLocFilter && rankListRuns.length > 0 && (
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
                      onClose={() => setShowRunLocFilter(false)}
                      theme={theme}
                    />
                  )}

                  {/* Qualification progress (UR) & personal LQ boost targets (pinned athlete only) */}
                  {(isPinned || String(stats.rank) === "UR") && (
                    <ASRLqOpportunities
                      player={meta || player}
                      performances={runs}
                      mode={contentMode}
                      coursesCount={stats.courses}
                      isHydrating={isPlayerHydrating}
                      isPinned={isPinned}
                      dataContext={dataContext}
                      theme={theme}
                      onEntityClick={onEntityClick}
                      onFindUnrunCourses={handleFindUnrunCourses}
                      onFindBoostCourses={handleFindBoostCourses}
                    />
                  )}

                  {sortedRankListRuns.length > 0 ? (
                    <ASRRankList
                      athletes={sortedRankListRuns}
                      valueLabel="LQ"
                      onEntityClick={onEntityClick}
                      dataContext={dataContext}
                      hideSubtitle={false}
                      showDateSubtitle={true}
                      entityType="course"
                      rowVariant="hairline"
                      hideMapPin
                      strictRunVideo={true}
                    />
                  ) : isPlayerHydrating && !runLocFilter.country && !runLocFilter.city ? (
                    <div
                      className={cn(
                        "rounded-2xl border overflow-hidden divide-y",
                        isDark
                          ? "bg-zinc-950/70 border-white/[0.08] divide-white/[0.06]"
                          : "bg-zinc-50 border-black/[0.08] divide-black/[0.06]",
                      )}
                      aria-label="Loading player runs"
                    >
                      {[0, 1, 2, 3].map((row) => (
                        <div
                          key={row}
                          className="px-3.5 py-3 flex items-center justify-between gap-3 animate-pulse"
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div
                              className={cn(
                                "w-7 h-5 rounded",
                                isDark ? "bg-white/10" : "bg-black/10",
                              )}
                            />
                            <div className="flex flex-col gap-1.5 flex-1">
                              <div
                                className={cn(
                                  "h-3.5 w-36 rounded",
                                  isDark ? "bg-white/10" : "bg-black/10",
                                )}
                              />
                              <div
                                className={cn(
                                  "h-2.5 w-20 rounded",
                                  isDark ? "bg-white/5" : "bg-black/5",
                                )}
                              />
                            </div>
                          </div>
                          <div
                            className={cn(
                              "h-4 w-16 rounded",
                              isDark ? "bg-white/10" : "bg-black/10",
                            )}
                          />
                        </div>
                      ))}
                    </div>
                  ) : runLocFilter.country || runLocFilter.city ? (
                    <ASREmptyState
                      theme={theme}
                      title="No runs in this filter"
                      message="No verified runs match the selected location."
                      action={
                        <button
                          type="button"
                          onClick={() => setRunLocFilter({ country: null, city: null })}
                          className="min-h-[44px] px-4 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-[11px] font-black uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                        >
                          Clear Filter
                        </button>
                      }
                    />
                  ) : (
                    <ASREmptyState
                      theme={theme}
                      title={
                        contentMode === "2026"
                          ? `No ${ACTIVE_SEASON_LABEL} runs yet`
                          : "No verified runs"
                      }
                      message={
                        contentMode === "2026"
                          ? `No verified runs logged in the ${ACTIVE_SEASON_LABEL} season.`
                          : "No official runs on the board yet."
                      }
                    />
                  )}

                </InspectorTabContainer>
              )}

              {effectiveContentTab === "sets" && (
                <InspectorTabContainer tight>
                  {(rankListSets.length > 1 || coursesSet.length > 0) && (
                    <div
                      ref={setsToolbarRef}
                      className={cn(
                        "flex items-center gap-2 w-full",
                        coursesSet.length > 0 ? "justify-between" : "justify-end",
                      )}
                    >
                      {coursesSet.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            handleOpenFilteredMap(
                              setLocFilter.country,
                              setLocFilter.city,
                              meta?.name || player.name,
                            )
                          }
                          className={cn(
                            "inline-flex items-center gap-1.5 px-3 min-h-[44px] sm:min-h-[36px] rounded-xl border text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 shrink-0",
                            isDark
                              ? "bg-zinc-900 border-white/[0.08] text-zinc-200 hover:bg-zinc-800"
                              : "bg-zinc-100 border-black/[0.08] text-zinc-800 hover:bg-zinc-200",
                          )}
                        >
                          <MapIcon size={12} />
                          <span>Map ({filteredRankListSets.length})</span>
                        </button>
                      )}
                      <div className="flex items-center gap-1.5 shrink-0">
                        {(hasMultiSetLocations ||
                          Boolean(setLocFilter.country || setLocFilter.city)) && (
                          <button
                            type="button"
                            aria-expanded={showSetLocFilter}
                            aria-label="Filter sets by country or city"
                            title="Filter by location"
                            onClick={() => {
                              setShowSetLocFilter((prev) => {
                                const next = !prev;
                                if (next) {
                                  requestAnimationFrame(() =>
                                    scrollToolbarIntoView(setsToolbarRef.current),
                                  );
                                }
                                return next;
                              });
                            }}
                            className={cn(
                              "h-[44px] sm:h-[36px] min-w-[44px] sm:min-w-[36px] px-2.5 rounded-xl border text-[10px] font-display font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
                              showSetLocFilter ||
                                Boolean(setLocFilter.country || setLocFilter.city)
                                ? "bg-orange-600 border-orange-500 text-white"
                                : isDark
                                  ? "bg-zinc-900/80 border-white/10 text-zinc-300 hover:text-white"
                                  : "bg-zinc-100/90 border-black/10 text-zinc-700 hover:text-black",
                            )}
                          >
                            <Globe size={13} strokeWidth={2.5} className="shrink-0" />
                            {(setLocFilter.city || setLocFilter.country) && (
                              <span className="truncate max-w-[96px]">
                                {setLocFilter.city || setLocFilter.country}
                              </span>
                            )}
                          </button>
                        )}

                        {rankListSets.length > 1 && (
                          <InspectorSortMenu
                            theme={theme}
                            ariaLabel="Sort verified sets"
                            value={setSort}
                            direction={setSortDir}
                            options={[
                              { value: "impact", label: "Impact", desc: "Most verified runs" },
                              { value: "date", label: "Date", desc: "Date course was set" },
                              { value: "name", label: "Name", desc: "Alphabetical" },
                            ]}
                            onSelect={(next) => {
                              setSetSort(next);
                              setSetSortDir(next === "name" ? "asc" : "desc");
                            }}
                            onToggleDirection={() =>
                              setSetSortDir((d) => (d === "desc" ? "asc" : "desc"))
                            }
                          />
                        )}
                      </div>
                    </div>
                  )}

                  {showSetLocFilter && rankListSets.length > 0 && (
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
                        handleOpenFilteredMap(
                          country,
                          city,
                          meta?.name || player.name,
                        )
                      }
                      onClose={() => setShowSetLocFilter(false)}
                      theme={theme}
                    />
                  )}

                  {filteredRankListSets.length > 0 ? (
                    <ASRRankList
                      athletes={filteredRankListSets}
                      valueLabel="RUNS"
                      onEntityClick={onEntityClick}
                      dataContext={dataContext}
                      hideSubtitle={false}
                      showDateSubtitle={true}
                      entityType="course"
                      rowVariant="hairline"
                      hideMapPin
                      hideRank={true}
                      videoThumbAccent="emerald"
                    />
                  ) : setLocFilter.country || setLocFilter.city ? (
                    <ASREmptyState
                      theme={theme}
                      title="No sets in this filter"
                      message="No official courses set in the selected location."
                      action={
                        <button
                          type="button"
                          onClick={() => setSetLocFilter({ country: null, city: null })}
                          className="min-h-[44px] px-4 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-[11px] font-black uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                        >
                          Clear Filter
                        </button>
                      }
                    />
                  ) : (
                    <ASREmptyState
                      theme={theme}
                      title="No verified sets"
                      message="No official courses set by this player yet."
                    />
                  )}
                </InspectorTabContainer>
              )}

              {effectiveContentTab === "bio" && (
                <InspectorTabContainer tight>
                  {/* Secondary Career Stats */}
                  <div className="flex flex-col gap-2.5">
                    <SectionTitle noPadding>Career Details</SectionTitle>
                    <InspectorSpecGrid
                      items={careerSpecs}
                      theme={theme}
                      statContext="player"
                    />
                  </div>

                  {/* Socials & Affiliations */}
                  <div className="flex flex-col gap-2.5">
                    <SectionTitle noPadding>Affiliations &amp; Gear</SectionTitle>
                    <div className="flex flex-col gap-2">
                      {meta.igHandle && (() => {
                        const igUrl = normalizeSocialUrl("instagram", meta.igHandle);
                        const igDisplay = String(meta.igHandle)
                          .trim()
                          .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
                          .replace(/^@+/, "")
                          .replace(/\/+$/, "");
                        return igUrl ? (
                          <BioRow
                            theme={theme}
                            icon={<InstagramIcon size={16} />}
                            label="Instagram"
                            value={`@${igDisplay || meta.igHandle}`}
                            href={igUrl}
                          />
                        ) : null;
                      })()}
                      {meta.homeGym && meta.homeGym !== "UNAFFILIATED" && (
                        <BioRow
                          theme={theme}
                          icon={<Building2 size={16} />}
                          label="Home Gym"
                          value={String(meta.homeGym)}
                          onClick={() =>
                            onEntityClick("team", {
                              name: String(meta.homeGym),
                              category: "gyms",
                            })
                          }
                        />
                      )}
                      {meta.teams && meta.teams.length > 0
                        ? meta.teams.map((t, i: number) => {
                            const teamName = typeof t === "string" ? t : t?.name;
                            return (
                              <BioRow
                                key={i}
                                theme={theme}
                                icon={<Users size={16} />}
                                label={
                                  meta.teams && meta.teams.length > 1
                                    ? `Team ${i + 1}`
                                    : "Team"
                                }
                                value={String(teamName)}
                                onClick={() =>
                                  onEntityClick("team", {
                                    name: String(teamName),
                                    category: "teams",
                                  })
                                }
                              />
                            );
                          })
                        : (!meta.homeGym || meta.homeGym === "UNAFFILIATED") && (
                            <BioRow
                              theme={theme}
                              icon={<Users size={16} className="opacity-45" />}
                              label="Affiliation"
                              value="Unaffiliated"
                            />
                          )}
                      <BioRow
                        theme={theme}
                        icon={<Footprints size={16} />}
                        label="Footwear"
                        value={assignedShoe}
                      />
                      <BioRow
                        theme={theme}
                        icon={
                          <Zap
                            size={16}
                            className="text-[#1d4ed8] dark:text-[#60a5fa]"
                          />
                        }
                        label="Apex Skill Run"
                        value="View Skill Profile"
                        href={skillRunProfileUrl}
                        onClick={() =>
                          trackEvent("outbound_click", {
                            link_url: skillRunProfileUrl,
                            link_type: "bio_skill_run",
                            promo_scope: "player",
                          })
                        }
                      />
                      <BioRow
                        theme={theme}
                        icon={<Globe size={16} />}
                        label="Apex Parkour World"
                        value="View Level-Up Passport"
                        href={apwProfileUrl}
                        onClick={() =>
                          trackEvent("outbound_click", {
                            link_url: apwProfileUrl,
                            link_type: "bio_apw",
                            promo_scope: "player",
                          })
                        }
                      />
                    </div>
                  </div>

                  {/* 52-Week Activity (collapsed by default to keep Bio compact) */}
                  {combinedActivity.length > 0 && (
                    <InspectorDisclosure
                      title="52-Week Activity"
                      subtitle="Weekly runs & sets logged over the past year"
                      badge={combinedActivity.length}
                      theme={theme}
                    >
                      <ASRWeeklyActivityChart
                        runs={combinedActivity}
                        type="activity"
                        themeColor="orange"
                        hideWhenEmpty
                      />
                    </InspectorDisclosure>
                  )}

                </InspectorTabContainer>
              )}

              {/* Single Rotating Free-Only Bottom Promo (Personal Profile Policy) */}
              <div className="px-4 pt-1">
                <CompactPromoFooter
                  scope="player"
                  entityKey={`player:${targetKey || playerSlug}`}
                  entityKind={apwEntityKind}
                  entityName={meta?.name || player.name}
                  entitySlug={playerSlug}
                  theme={theme}
                />
              </div>
            </div>
          </>
        )}
      </div>
    );
  },
);
