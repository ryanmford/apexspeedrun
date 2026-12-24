import React, { useMemo, startTransition, useRef } from "react";
import { useSearchParams, useLocation, useNavigate } from "react-router-dom";
import { ASRDataTable, type ASRDataTableRef } from "../list/ASRDataTable";
import { ErrorBoundary } from "../common/ErrorBoundary";
import { ASRBottomSheet } from "../common/ASRBottomSheet";
import { CourseData } from "../../types";
import type { ASRMapHandle } from "../ASRMap";
import { useDataStore } from "../../store/useDataStore";
import {
  useAppNavigation,
  useCourseList,
  useURLState,
} from "../../hooks/useDerivedData";
import { useDebounce } from "../../hooks/useDataHooks";
import { useAppStore } from "../../store/useAppStore";
import {
  ACTIVE_SEASON_LABEL,
  COURSE_LEVEL_TIERS,
  cn,
  createSlug,
  formatLocation,
  getCombinedFlags,
  getCourseRating,
  getCourseTierConfig,
  isSafeHttpUrl,
  normalizeForSearch,
  normalizeName,
  parseCourseRatingRangesList,
  pruneOrphanedDividers,
  resolveVideoThumbnailUrl,
  scrollToTopSmooth,
  toggleCourseTierParam,
} from "../../lib/asr-utils";
import { useLocalReceiptsSummary } from "../../hooks/useLocalReceiptsSummary";
import {
  matchesCourseReceipt,
  resolveReceiptStatus,
} from "../../lib/submission-utils";
import { computeDistanceKm } from "../../lib/geo-utils";
import { ensureMapboxPreconnect } from "../../lib/route-preload";
import { filterCoursesByLocationAndSetter } from "../../lib/asr-snapshot";
import { computePinnedAthleteCourseRadar } from "../../lib/asr-simulation";
import {
  prefetchPlayerDetail,
  cancelPrefetchPlayerDetail,
} from "../../hooks/useASRData";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Banknote,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Navigation,
  Compass,
  Eye,
  MapPin,
  Pin,
  Play,
  Plus,
  Route,
  SlidersHorizontal,
  Waypoints,
  X,
  XCircle,
} from "lucide-react";
import { ASRSearchInput } from "../common/ASRSearchInput";
import { ASREmptyState } from "../common/ASREmptyState";
import {
  InspectorSegmentedControl,
  SeasonSegmentedControl,
} from "../common/ASRPrimitives";
import {
  StackedSpotPicker,
  type StackedCourseItem,
} from "./map/StackedSpotPicker";
import {
  SessionCircuitDrawer,
  SessionQueuePanel,
} from "./map/SessionQueuePanel";
import {
  buildStreetViewPanoUrl,
  courseHasActiveBounty,
  formatCourseMicroSpecs,
  hasActiveCourseDnaFilter,
  matchesCourseDnaFilter,
  type CourseDifficultyTier,
  type CourseDnaFilterState,
  type SessionRouteStop,
} from "./map/map-utils";
import { useSessionQueueStore } from "../../store/useSessionQueueStore";

const ASRMap = React.lazy(() =>
  import("../ASRMap").then((m) => ({ default: m.ASRMap })),
);

type MapCourseItem = CourseData & {
  isDivider?: boolean;
  parsedCoords?: [number, number];
  distanceKm?: number;
  searchKey?: string;
  subtitle?: string;
};

interface MapBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

const DEFAULT_MAP_SHEET_SNAP = 0.32;
const MAP_SHEET_SNAP_POINTS = [0, 0.32, 0.52, 0.86];
const VALID_MAP_FILTERS = new Set(["all", "boost", "unrun", "cleared"]);

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = React.useState<boolean>(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(min-width: 768px)").matches
      : true,
  );
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const mql = window.matchMedia("(min-width: 768px)");
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mql.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);
  return isDesktop;
}

export const MapCoursesView = React.memo(
  ({
    theme,
    isActive = true,
  }: {
    theme: "light" | "dark";
    isActive?: boolean;
  }) => {
    const isLoading = useDataStore((s) => s.isLoading);
    const snapshotKind = useDataStore((s) => s.snapshotKind);
    const hydratedPlayers = useDataStore((s) => s.hydratedPlayers);
    const atPerfs = useDataStore((s) => s.atPerfs);
    const season26Perfs = useDataStore((s) => s.season26Perfs);
    const atMet = useDataStore((s) => s.atMet);
    const cMet = useDataStore((s) => s.cMet);
    const masterCourseList = useDataStore((s) => s.masterCourseList);
    const lbAT = useDataStore((s) => s.lbAT);
    const lbSeason26 = useDataStore((s) => s.lbSeason26);
    const playerLB_2026 = useDataStore((s) => s.playerLB_2026);
    const submissionStatuses = useDataStore((s) => s.submissionStatuses);
    const courseRunsHistory = useDataStore((s) => s.courseRunsHistory);
    const { receipts: localReceipts } = useLocalReceiptsSummary();
    const queuedCourses = useSessionQueueStore((s) => s.queuedCourses);
    const toggleQueueCourse = useSessionQueueStore((s) => s.toggleCourse);
    const setQueueCourses = useSessionQueueStore((s) => s.setQueueCourses);
    const { navigateToEntity } = useAppNavigation();
    const { isAllTimeContext, eventType, setEventType } = useURLState();
    const courseList = useCourseList() as MapCourseItem[];

    const [searchParams, setSearchParams] = useSearchParams();
    const location = useLocation();
    const navigate = useNavigate();
    const searchKey = `q_COURSES`;

    const lastActiveParamsRef = useRef({
      search: "",
      urlCountry: "",
      urlCity: "",
      urlSetter: "",
      rawSort: null as string | null,
      urlFilterRaw: "",
      mode: null as string | null,
      dnaDiff: "all" as CourseDifficultyTier,
      dnaBounty: false,
      rawCircuitView: null as string | null,
    });

    if (isActive) {
      const rawDiff = (
        searchParams.get("diff") ||
        searchParams.get("rating") ||
        searchParams.get("tier") ||
        ""
      )
        .trim()
        .toLowerCase();
      const parsedDiffRanges = parseCourseRatingRangesList(rawDiff);
      lastActiveParamsRef.current = {
        search: searchParams.get("q") || searchParams.get(searchKey) || "",
        urlCountry: (searchParams.get("country") || "").trim(),
        urlCity: (searchParams.get("city") || "").trim(),
        urlSetter: (searchParams.get("setter") || "").trim(),
        rawSort: searchParams.get("sort"),
        urlFilterRaw: (searchParams.get("filter") || "").trim().toLowerCase(),
        mode: searchParams.get("mode"),
        dnaDiff: (parsedDiffRanges.length > 0 ? rawDiff : "all") as CourseDifficultyTier,
        dnaBounty: searchParams.get("bounty") === "1",
        rawCircuitView: searchParams.get("circuitView"),
      };
    }

    const {
      search,
      urlCountry,
      urlCity,
      urlSetter,
      rawSort,
      urlFilterRaw,
      mode: activeUrlMode,
      dnaDiff,
      dnaBounty,
      rawCircuitView,
    } = lastActiveParamsRef.current;

    const dnaFilter = useMemo<CourseDnaFilterState>(
      () => ({
        difficulty: dnaDiff,
        distance: "all",
        hasVideo: false,
        hasBounty: dnaBounty,
      }),
      [dnaDiff, dnaBounty],
    );
    const hasDnaFilter = hasActiveCourseDnaFilter(dnaFilter);

    const activeRatingRanges = useMemo(
      () => parseCourseRatingRangesList(dnaDiff),
      [dnaDiff],
    );

    const updateDnaFilter = React.useCallback(
      (patch: Partial<CourseDnaFilterState>) => {
        startTransition(() => {
          setSearchParams(
            (prev) => {
              const next = new URLSearchParams(prev);
              const nextDiff = patch.difficulty ?? dnaDiff;
              const nextBounty = patch.hasBounty ?? dnaBounty;
              next.delete("dist");
              next.delete("video");
              next.delete("rating");
              next.delete("tier");
              if (!nextDiff || nextDiff === "all") next.delete("diff");
              else next.set("diff", nextDiff);
              if (!nextBounty) next.delete("bounty");
              else next.set("bounty", "1");
              return next;
            },
            { replace: true, state: location.state },
          );
        });
      },
      [setSearchParams, dnaDiff, dnaBounty, location.state],
    );

    const [circuitOnly, setCircuitOnly] = React.useState(false);
    const hydratedCircuitParamRef = useRef<string | null>(null);
    const pushedCircuitHistoryRef = useRef(false);
    const isCircuitDrawerOpen =
      rawCircuitView === "1" && queuedCourses.length > 0;
    const prevCircuitDrawerOpenRef = useRef(isCircuitDrawerOpen);

    const resetFiltersAndSeason = React.useCallback(() => {
      setCircuitOnly(false);
      startTransition(() => {
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            next.delete("diff");
            next.delete("rating");
            next.delete("tier");
            next.delete("dist");
            next.delete("video");
            next.delete("bounty");
            next.delete("eventType");
            next.delete("circuit");
            next.delete("title");
            next.delete("circuitView");
            return next;
          },
          { replace: true, state: location.state },
        );
      });
    }, [setSearchParams, location.state]);

    const [stackedCourses, setStackedCourses] = React.useState<
      StackedCourseItem[]
    >([]);
    const [isSidebarOpen, setIsSidebarOpen] = React.useState(true);
    const [isFiltersOpen, setIsFiltersOpen] = React.useState(false);
    const listRefDesktop = useRef<ASRDataTableRef>(null);
    const listRefMobile = useRef<ASRDataTableRef>(null);
    const scrollContainerRefDesktop = React.useRef<HTMLDivElement>(null);
    const scrollContainerRefMobile = React.useRef<HTMLDivElement>(null);
    const savedScrollTopDesktopRef = React.useRef<number>(0);
    const savedScrollTopMobileRef = React.useRef<number>(0);
    const mapRef = useRef<ASRMapHandle>(null);
    const [visibleBounds, setVisibleBounds] = React.useState<MapBounds | null>(
      null,
    );
    const [snap, setSnap] = React.useState<number>(DEFAULT_MAP_SHEET_SNAP);
    const [snapResetKey, setSnapResetKey] = React.useState<number>(0);
    const containerRef = useRef<HTMLDivElement>(null);
    const activeCourseId = useAppStore((s) => s.activeCourseId);
    const setActiveCourseId = useAppStore((s) => s.setActiveCourseId);
    const setPendingMapFocus = useAppStore((s) => s.setPendingMapFocus);
    const setPlayingVideoUrl = useAppStore((s) => s.setPlayingVideoUrl);
    const openSubmitModal = useAppStore((s) => s.openSubmitModal);
    const mapViewport = useAppStore((s) => s.mapViewport);
    const setIsNavCompact = useAppStore((s) => s.setIsNavCompact);
    const userLocation = useAppStore((s) => s.userLocation);
    const isMapLocating = useAppStore((s) => s.isMapLocating);
    const courseSortMode = useAppStore((s) => s.courseSortMode);
    const setCourseSortMode = useAppStore((s) => s.setCourseSortMode);
    const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);
    const setPinnedPlayerKey = useAppStore((s) => s.setPinnedPlayerKey);
    const storeMapFilterMode = useAppStore((s) => s.mapFilterMode);
    const setStoreMapFilterMode = useAppStore((s) => s.setMapFilterMode);
    const isDesktop = useIsDesktop();
    const [confirmUnpin, setConfirmUnpin] = React.useState(false);
    const [previewCapNotice, setPreviewCapNotice] = React.useState(false);
    const [failedPreviewThumbs, setFailedPreviewThumbs] = React.useState<
      Record<string, boolean>
    >({});
    const framedDirectCourseRef = useRef<string | null>(null);

    React.useEffect(() => {
      if (queuedCourses.length === 0 && circuitOnly) {
        setCircuitOnly(false);
      }
    }, [queuedCourses.length, circuitOnly]);

    const handleOpenCircuitDrawer = React.useCallback(() => {
      if (rawCircuitView !== "1") {
        pushedCircuitHistoryRef.current = true;
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            next.set("circuitView", "1");
            return next;
          },
          { replace: false, state: location.state },
        );
      }
      if (!isDesktop) {
        setActiveCourseId(null);
        setSnap((prev) => (prev < 0.86 ? 0.86 : prev));
      } else {
        setIsSidebarOpen(true);
      }
    }, [
      rawCircuitView,
      setSearchParams,
      location.state,
      isDesktop,
      setActiveCourseId,
    ]);

    const handleCloseCircuitDrawer = React.useCallback(() => {
      if (circuitOnly) {
        setCircuitOnly(false);
      }
      const currentHasCircuitView =
        new URLSearchParams(location.search).get("circuitView") === "1";
      if (
        pushedCircuitHistoryRef.current &&
        location.pathname === "/courses" &&
        currentHasCircuitView
      ) {
        pushedCircuitHistoryRef.current = false;
        navigate(-1);
        return;
      }
      pushedCircuitHistoryRef.current = false;
      if (currentHasCircuitView || rawCircuitView === "1") {
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            next.delete("circuitView");
            return next;
          },
          { replace: true, state: location.state },
        );
      }
    }, [
      circuitOnly,
      location.pathname,
      location.search,
      location.state,
      navigate,
      rawCircuitView,
      setSearchParams,
    ]);

    React.useEffect(() => {
      const wasOpen = prevCircuitDrawerOpenRef.current;
      prevCircuitDrawerOpenRef.current = isCircuitDrawerOpen;
      if (wasOpen && !isCircuitDrawerOpen) {
        pushedCircuitHistoryRef.current = false;
        if (circuitOnly) {
          setCircuitOnly(false);
        }
      }
    }, [isCircuitDrawerOpen, circuitOnly]);

    // Hydrate shareable ?circuit=slug1,slug2&title=... URLs into SessionQueueStore
    React.useEffect(() => {
      if (!isActive) return;
      const circuitRaw = (searchParams.get("circuit") || "").trim();
      if (!circuitRaw) {
        hydratedCircuitParamRef.current = null;
        return;
      }
      if (!masterCourseList || masterCourseList.length === 0) return;
      const titleRaw = searchParams.get("title") || "";
      const hydrationKey = `${circuitRaw}::${titleRaw}`;
      if (hydratedCircuitParamRef.current === hydrationKey) return;
      hydratedCircuitParamRef.current = hydrationKey;

      const bySlug = new Map<string, string>();
      for (const c of masterCourseList) {
        if (!c?.name) continue;
        const slug = createSlug(c.name);
        if (slug && !bySlug.has(slug)) {
          bySlug.set(slug, c.name);
        }
      }
      const matchedNames: string[] = [];
      for (const part of circuitRaw.split(",")) {
        const cleanSlug = createSlug(part);
        const matched = cleanSlug ? bySlug.get(cleanSlug) : undefined;
        if (matched) {
          matchedNames.push(matched);
        }
      }
      if (matchedNames.length > 0) {
        setQueueCourses(matchedNames, titleRaw);
        setCircuitOnly(true);
        if (!isDesktop) {
          setActiveCourseId(null);
          setSnap((prev) => (prev < 0.86 ? 0.86 : prev));
        } else {
          setIsSidebarOpen(true);
        }
        window.requestAnimationFrame(() => {
          mapRef.current?.fitToCourses?.();
        });
      }

      const baseParams = new URLSearchParams(searchParams);
      baseParams.delete("circuit");
      baseParams.delete("title");
      baseParams.delete("circuitView");
      const baseQs = baseParams.toString();

      startTransition(() => {
        navigate(`${location.pathname}${baseQs ? `?${baseQs}` : ""}`, {
          replace: true,
          state: location.state,
        });
        if (matchedNames.length > 0) {
          const drawerParams = new URLSearchParams(baseParams);
          drawerParams.set("circuitView", "1");
          pushedCircuitHistoryRef.current = true;
          window.setTimeout(() => {
            navigate(`${location.pathname}?${drawerParams.toString()}`, {
              replace: false,
              state: location.state,
            });
          }, 0);
        }
      });
    }, [
      isActive,
      isDesktop,
      searchParams,
      masterCourseList,
      setQueueCourses,
      setActiveCourseId,
      navigate,
      location.pathname,
      location.state,
    ]);

    React.useEffect(() => {
      if (!previewCapNotice) return;
      const timer = window.setTimeout(() => setPreviewCapNotice(false), 2600);
      return () => window.clearTimeout(timer);
    }, [previewCapNotice]);

    React.useEffect(() => {
      if (!confirmUnpin) return;
      const timer = window.setTimeout(() => setConfirmUnpin(false), 2600);
      return () => window.clearTimeout(timer);
    }, [confirmUnpin]);

    React.useEffect(() => {
      ensureMapboxPreconnect();
    }, []);

    React.useLayoutEffect(() => {
      if (!isActive) return;
      mapRef.current?.resize();
      const raf = window.requestAnimationFrame(() => {
        mapRef.current?.resize();
      });
      return () => window.cancelAnimationFrame(raf);
    }, [isActive]);

    // Preserve course list scroll position across Circuit Drawer & tab transitions
    React.useLayoutEffect(() => {
      if (!isActive || isCircuitDrawerOpen) return;
      const targetEl = isDesktop
        ? scrollContainerRefDesktop.current
        : scrollContainerRefMobile.current;
      const savedTop = isDesktop
        ? savedScrollTopDesktopRef.current
        : savedScrollTopMobileRef.current;
      if (targetEl && savedTop > 0 && Math.abs(targetEl.scrollTop - savedTop) > 2) {
        targetEl.scrollTop = savedTop;
      }
    }, [isActive, isCircuitDrawerOpen, isDesktop]);

    React.useEffect(() => {
      if (!isActive) {
        setStackedCourses((prev) => (prev.length > 0 ? [] : prev));
        setIsNavCompact(false);
      }
    }, [isActive, setIsNavCompact]);

    const mapFilterMode: "all" | "boost" | "unrun" | "cleared" =
      VALID_MAP_FILTERS.has(urlFilterRaw)
        ? (urlFilterRaw as "all" | "boost" | "unrun" | "cleared")
        : storeMapFilterMode;

    // Keep store synchronized if navigated via URL (?filter=boost|unrun|cleared)
    React.useEffect(() => {
      if (!isActive) return;
      if (
        VALID_MAP_FILTERS.has(urlFilterRaw) &&
        urlFilterRaw !== storeMapFilterMode
      ) {
        setStoreMapFilterMode(
          urlFilterRaw as "all" | "boost" | "unrun" | "cleared",
        );
      }
    }, [isActive, urlFilterRaw, storeMapFilterMode, setStoreMapFilterMode]);

    const setMapFilterMode = React.useCallback(
      (nextMode: "all" | "boost" | "unrun" | "cleared") => {
        setStoreMapFilterMode(nextMode);
        startTransition(() => {
          setSearchParams(
            (prev) => {
              const next = new URLSearchParams(prev);
              if (nextMode === "all") {
                next.delete("filter");
              } else {
                next.set("filter", nextMode);
              }
              return next;
            },
            { replace: true, state: location.state },
          );
        });
      },
      [setStoreMapFilterMode, setSearchParams, location.state],
    );

    type MapSortMode =
      | "runs_desc"
      | "runs_asc"
      | "hardest"
      | "easiest"
      | "nearest";
    const sortMode: MapSortMode =
      (rawSort === "nearest" || (!rawSort && courseSortMode === "nearest")) &&
      userLocation
        ? "nearest"
        : rawSort === "runs_asc"
          ? "runs_asc"
          : rawSort === "hardest"
            ? "hardest"
            : rawSort === "easiest"
              ? "easiest"
              : "runs_desc";

    const setSortMode = React.useCallback(
      (nextSort: MapSortMode) => {
        if (nextSort === "nearest") {
          setCourseSortMode("nearest");
        } else {
          setCourseSortMode("runs");
        }
        startTransition(() => {
          setSearchParams(
            (prev) => {
              const next = new URLSearchParams(prev);
              if (nextSort === "runs_desc") {
                next.delete("sort");
              } else {
                next.set("sort", nextSort);
              }
              return next;
            },
            { replace: true, state: location.state },
          );
        });
      },
      [setCourseSortMode, setSearchParams, location.state],
    );

    const toggleRunsSort = React.useCallback(() => {
      setSortMode(sortMode === "runs_desc" ? "runs_asc" : "runs_desc");
    }, [sortMode, setSortMode]);

    const toggleLvlSort = React.useCallback(() => {
      setSortMode(sortMode === "hardest" ? "easiest" : "hardest");
    }, [sortMode, setSortMode]);

    const runKey = isAllTimeContext
      ? "totalAllTimeRuns"
      : eventType === "2026"
        ? "season26Runs"
        : "totalAllTimeRuns";
    const isRunsSort = sortMode === "runs_desc" || sortMode === "runs_asc";
    const isLvlSort = sortMode === "hardest" || sortMode === "easiest";
    const columns = React.useMemo(
      () => [
        {
          label: (
            <span className="inline-flex items-center gap-0.5">
              <span>LVL</span>
              {isLvlSort &&
                (sortMode === "easiest" ? (
                  <ArrowUp size={11} strokeWidth={2.5} aria-hidden="true" />
                ) : (
                  <ArrowDown size={11} strokeWidth={2.5} aria-hidden="true" />
                ))}
            </span>
          ),
          key: "difficulty",
          width: "w-12 sm:w-14",
          onHeaderClick: toggleLvlSort,
          isActiveSort: isLvlSort,
          headerTitle:
            sortMode === "hardest"
              ? "Sorted by hardest level (click for easiest)"
              : "Sort by course level (1–100)",
          getValue: (c: Record<string, unknown>) => {
            const rating = getCourseRating(c as unknown as CourseData);
            return rating <= 0 ? "—" : rating;
          },
          getValueClassName: (c: Record<string, unknown>) => {
            const rating = getCourseRating(c as unknown as CourseData);
            if (rating <= 0) {
              return "opacity-30 !text-xs font-mono";
            }
            const tier = getCourseTierConfig(rating);
            return cn(
              "font-mono font-black !text-[14px] tabular-nums tracking-tight",
              theme === "dark" ? tier.textDarkCls : tier.textLightCls,
            );
          },
        },
        {
          label: (
            <span className="inline-flex items-center gap-0.5">
              <span>RUNS</span>
              {isRunsSort &&
                (sortMode === "runs_asc" ? (
                  <ArrowUp size={11} strokeWidth={2.5} aria-hidden="true" />
                ) : (
                  <ArrowDown size={11} strokeWidth={2.5} aria-hidden="true" />
                ))}
            </span>
          ),
          key: runKey,
          width: "w-14 sm:w-16",
          onHeaderClick: toggleRunsSort,
          isActiveSort: isRunsSort,
          headerTitle:
            sortMode === "runs_desc"
              ? "Sorted by most runs (click for fewest)"
              : "Sorted by fewest runs (click for most)",
        },
      ],
      [
        runKey,
        isRunsSort,
        isLvlSort,
        sortMode,
        toggleRunsSort,
        toggleLvlSort,
        theme,
      ],
    );

    const radarMode: "all-time" | "2026" =
      activeUrlMode === "2026" || eventType === "2026"
        ? "2026"
        : "all-time";

    // Courses already run by the pinned athlete in the active season (for map emerald rings & Run/Unrun filter)
    const { clearedSet, pinnedBestTimeByCourse } = useMemo(() => {
      const set = new Set<string>();
      const bestMap = new Map<string, number>();
      const perfSource = radarMode === "2026" ? season26Perfs : atPerfs;
      if (!pinnedPlayerKey || !perfSource) {
        return { clearedSet: set, pinnedBestTimeByCourse: bestMap };
      }
      const runs = perfSource[pinnedPlayerKey];
      if (Array.isArray(runs)) {
        for (const r of runs) {
          const courseName = String(r?.label || r?.course || "").trim();
          if (!courseName) continue;
          const upper = courseName.toUpperCase();
          set.add(upper);
          const numTime = Number(r?.num ?? r?.time ?? 0);
          if (Number.isFinite(numTime) && numTime > 0) {
            const existing = bestMap.get(upper);
            if (existing === undefined || numTime < existing) {
              bestMap.set(upper, numTime);
            }
          }
        }
      }
      return { clearedSet: set, pinnedBestTimeByCourse: bestMap };
    }, [pinnedPlayerKey, atPerfs, season26Perfs, radarMode]);

    const isPinnedHydrating = Boolean(
      pinnedPlayerKey &&
        snapshotKind === "directory" &&
        !hydratedPlayers[pinnedPlayerKey],
    );

    // Pinned athlete LQ upgrade & qualification radar
    const pinnedRadar = useMemo(() => {
      if (!pinnedPlayerKey) return null;
      const player = atMet?.[pinnedPlayerKey];
      if (!player) return null;
      const gender: "M" | "F" = player.gender === "F" ? "F" : "M";
      const season26Player =
        playerLB_2026?.[gender]?.[pinnedPlayerKey] ||
        playerLB_2026?.M?.[pinnedPlayerKey] ||
        playerLB_2026?.F?.[pinnedPlayerKey];
      return computePinnedAthleteCourseRadar({
        player,
        performances:
          (radarMode === "2026"
            ? season26Perfs?.[pinnedPlayerKey]
            : atPerfs?.[pinnedPlayerKey]) || [],
        courseLeaderboards:
          radarMode === "2026" ? lbSeason26?.[gender] : lbAT?.[gender],
        mode: radarMode,
        coursesCountFallback:
          radarMode === "2026" ? season26Player?.courses : player.courses,
      });
    }, [
      pinnedPlayerKey,
      atMet,
      atPerfs,
      season26Perfs,
      lbAT,
      lbSeason26,
      playerLB_2026,
      radarMode,
    ]);

    const setSearch = React.useCallback(
      (val: string) => {
        startTransition(() => {
          setSearchParams(
            (prev) => {
              const next = new URLSearchParams(prev);
              if (val) {
                next.set("q", val);
                next.delete(searchKey);
              } else {
                next.delete("q");
                next.delete(searchKey);
              }
              return next;
            },
            { replace: true, state: location.state },
          );
        });
      },
      [setSearchParams, searchKey, location.state],
    );

    const mapResetTrigger = useAppStore((s) => s.mapResetTrigger);
    const prevMapResetTrigger = useRef(mapResetTrigger);

    React.useEffect(() => {
      if (mapResetTrigger > prevMapResetTrigger.current) {
        prevMapResetTrigger.current = mapResetTrigger;
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        setActiveCourseId(null);
        setIsNavCompact(false);
        setStoreMapFilterMode("all");
        setCourseSortMode("runs");
        setCircuitOnly(false);
        setSnap(DEFAULT_MAP_SHEET_SNAP);
        setSnapResetKey((k) => k + 1);
        startTransition(() => {
          setSearchParams(
            (prev) => {
              const next = new URLSearchParams(prev);
              next.delete("q");
              next.delete(searchKey);
              next.delete("country");
              next.delete("city");
              next.delete("setter");
              next.delete("filter");
              next.delete("sort");
              next.delete("diff");
              next.delete("rating");
              next.delete("tier");
              next.delete("dist");
              next.delete("video");
              next.delete("bounty");
              next.delete("circuit");
              next.delete("title");
              next.delete("circuitView");
              return next;
            },
            { replace: true, state: location.state },
          );
        });
        if (mapRef.current?.resetView) {
          mapRef.current.resetView();
        }
        if (scrollContainerRefDesktop.current) {
          scrollToTopSmooth(scrollContainerRefDesktop.current);
        }
        if (scrollContainerRefMobile.current) {
          scrollToTopSmooth(scrollContainerRefMobile.current);
        }
      }
    }, [
      mapResetTrigger,
      setActiveCourseId,
      setIsNavCompact,
      setStoreMapFilterMode,
      setCourseSortMode,
      setSearchParams,
      searchKey,
      location.state,
    ]);

    const debouncedSearchRaw = useDebounce(search, 300);
    const debouncedSearch = search ? debouncedSearchRaw : "";

    const coursesWithDistance = useMemo<MapCourseItem[]>(() => {
      if (!userLocation) return courseList;
      return courseList.map((item) => {
        if (item?.isDivider || !item?.parsedCoords) return item;
        const distKm = computeDistanceKm(userLocation, item.parsedCoords);
        return {
          ...item,
          distanceKm: distKm,
          subtitle: `${distKm.toFixed(2)} KM AWAY`,
        };
      });
    }, [courseList, userLocation]);

    const clearLocationFilter = React.useCallback(() => {
      startTransition(() => {
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            next.delete("country");
            next.delete("city");
            return next;
          },
          { replace: true, state: location.state },
        );
      });
    }, [setSearchParams, location.state]);

    const clearSetterFilter = React.useCallback(() => {
      startTransition(() => {
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            next.delete("setter");
            return next;
          },
          { replace: true, state: location.state },
        );
      });
    }, [setSearchParams, location.state]);

    const clearAllFilters = React.useCallback(() => {
      setStoreMapFilterMode("all");
      setActiveCourseId(null);
      setCircuitOnly(false);
      startTransition(() => {
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            next.delete("country");
            next.delete("city");
            next.delete("setter");
            next.delete("filter");
            next.delete("mode");
            next.delete("eventType");
            next.delete("diff");
            next.delete("rating");
            next.delete("tier");
            next.delete("dist");
            next.delete("video");
            next.delete("bounty");
            next.delete("circuit");
            next.delete("title");
            next.delete("circuitView");
            next.delete("q");
            next.delete(searchKey);
            return next;
          },
          { replace: true, state: location.state },
        );
      });
    }, [setStoreMapFilterMode, setActiveCourseId, setSearchParams, location.state, searchKey]);

    const bountyCourseCount = useMemo(() => {
      let count = 0;
      for (const item of courseList) {
        if (!item?.isDivider && courseHasActiveBounty(item)) {
          count += 1;
        }
      }
      return count;
    }, [courseList]);

    const sessionRouteStops = useMemo<SessionRouteStop[]>(() => {
      if (!queuedCourses || queuedCourses.length === 0) return [];
      const byUpper = new Map<string, CourseData>();
      for (const c of masterCourseList || []) {
        if (c?.name) byUpper.set(c.name.toUpperCase(), c);
      }
      for (const c of courseList || []) {
        if (c && !c.isDivider && c.name && !byUpper.has(c.name.toUpperCase())) {
          byUpper.set(c.name.toUpperCase(), c);
        }
      }
      const stops: SessionRouteStop[] = [];
      queuedCourses.forEach((upperName, idx) => {
        const match = byUpper.get(upperName) || cMet?.[upperName];
        if (
          match?.parsedCoords &&
          Array.isArray(match.parsedCoords) &&
          match.parsedCoords.length === 2 &&
          Number.isFinite(match.parsedCoords[0]) &&
          Number.isFinite(match.parsedCoords[1])
        ) {
          stops.push({
            name: match.name || upperName,
            order: idx + 1,
            coords: match.parsedCoords,
          });
        }
      });
      return stops;
    }, [queuedCourses, masterCourseList, courseList, cMet]);

    const queuedUpperSet = useMemo(
      () => new Set(queuedCourses),
      [queuedCourses],
    );
    const isCircuitOnlyActive = circuitOnly && queuedUpperSet.size > 0;

    const searchedData = useMemo(() => {
      if (
        isPinnedHydrating &&
        (mapFilterMode === "cleared" || mapFilterMode === "boost")
      ) {
        return [];
      }
      const term = normalizeForSearch(String(debouncedSearch || ""));
      const searchTerms = term ? term.split(/[\s,]+/).filter(Boolean) : [];
      const activeClearedFilter =
        pinnedPlayerKey &&
        (clearedSet.size > 0 ||
          (mapFilterMode === "unrun" && Boolean(pinnedRadar)))
          ? mapFilterMode
          : "all";

      const basePool = filterCoursesByLocationAndSetter<MapCourseItem>(
        coursesWithDistance,
        {
          country: urlCountry,
          city: urlCity,
          setter: urlSetter,
        },
      );

      if (
        !searchTerms.length &&
        activeClearedFilter === "all" &&
        !hasDnaFilter &&
        !isCircuitOnlyActive
      ) {
        return basePool;
      }

      const filtered = basePool.filter((item) => {
        if (item?.isDivider) return true;
        const upperName = (item.name || "").toUpperCase();
        if (isCircuitOnlyActive && !queuedUpperSet.has(upperName)) {
          return false;
        }
        if (hasDnaFilter && !matchesCourseDnaFilter(item, dnaFilter)) {
          return false;
        }
        if (activeClearedFilter === "boost") {
          if (!pinnedRadar?.boostTargets[upperName]) return false;
        } else if (activeClearedFilter === "cleared") {
          if (!clearedSet.has(upperName)) return false;
        } else if (activeClearedFilter === "unrun") {
          if (clearedSet.has(upperName)) return false;
        }
        if (searchTerms.length > 0) {
          const lvl = getCourseRating(item);
          const tierStr =
            lvl > 0 ? `lvl ${lvl} ${getCourseTierConfig(lvl).tierName}` : "";
          const baseKey = item?.searchKey || "";
          const key = tierStr
            ? `${baseKey} ${normalizeForSearch(tierStr)}`
            : baseKey;
          return searchTerms.every((t: string) => key.includes(t));
        }
        return true;
      });

      const pruned = pruneOrphanedDividers(filtered);

      if (activeClearedFilter === "boost" && pinnedRadar) {
        return pruned.map((item) => {
          if (item?.isDivider) return item;
          const target = pinnedRadar.boostTargets[(item.name || "").toUpperCase()];
          if (!target) return item;
          const distSuffix =
            typeof item.distanceKm === "number"
              ? ` · ${item.distanceKm.toFixed(2)} KM`
              : "";
          return {
            ...item,
            subtitle: `PR ${target.currentTime.toFixed(2)} · Target ${target.realisticTargetTime.toFixed(2)} · +${target.realisticLqGain.toFixed(2)} LQ${distSuffix}`,
          };
        });
      }

      return pruned;
    }, [
      isPinnedHydrating,
      debouncedSearch,
      urlCountry,
      urlCity,
      urlSetter,
      coursesWithDistance,
      pinnedPlayerKey,
      clearedSet,
      pinnedRadar,
      mapFilterMode,
      hasDnaFilter,
      dnaFilter,
      isCircuitOnlyActive,
      queuedUpperSet,
    ]);

    const nearestOverallCourse = useMemo(() => {
      if (!userLocation) return null;
      const isWithDist = (
        c: MapCourseItem,
      ): c is MapCourseItem & { distanceKm: number } =>
        Boolean(
          c && !c.isDivider && c.parsedCoords && typeof c.distanceKm === "number",
        );
      const pool = searchedData.filter(isWithDist);
      if (pool.length === 0) return null;
      let best = pool[0];
      for (let i = 1; i < pool.length; i++) {
        if (pool[i].distanceKm < best.distanceKm) {
          best = pool[i];
        }
      }
      return best;
    }, [userLocation, searchedData]);

    const lastAutoOpenedQueryRef = useRef("");

    React.useEffect(() => {
      if (!isActive) return;
      if (debouncedSearch && debouncedSearch !== lastAutoOpenedQueryRef.current) {
        const activeCourses = searchedData.filter((c) => c && !c.isDivider);
        if (activeCourses.length === 1) {
          lastAutoOpenedQueryRef.current = debouncedSearch;
          if (!isDesktop) {
            setSnap((prev) =>
              prev > DEFAULT_MAP_SHEET_SNAP ? DEFAULT_MAP_SHEET_SNAP : prev,
            );
          }
          setActiveCourseId(activeCourses[0].name || null);
        }
      } else if (!debouncedSearch) {
        lastAutoOpenedQueryRef.current = "";
      }
    }, [isActive, isDesktop, debouncedSearch, searchedData, setActiveCourseId]);

    const visibleData = useMemo(() => {
      const filtered = !visibleBounds
        ? searchedData
        : searchedData.filter((item) => {
            if (item?.isDivider) return true;
            if (!item?.parsedCoords) return true;
            const [lat, lng] = item.parsedCoords;
            const latOk =
              lat >= visibleBounds.south && lat <= visibleBounds.north;
            let lngOk: boolean;
            if (visibleBounds.west <= visibleBounds.east) {
              lngOk = lng >= visibleBounds.west && lng <= visibleBounds.east;
            } else {
              lngOk = lng >= visibleBounds.west || lng <= visibleBounds.east;
            }
            return latOk && lngOk;
          });

      const realItems = filtered.filter((item) => !item?.isDivider);
      if (userLocation && sortMode === "nearest") {
        return [...realItems].sort((a, b) => {
          const da = typeof a.distanceKm === "number" ? a.distanceKm : Infinity;
          const db = typeof b.distanceKm === "number" ? b.distanceKm : Infinity;
          return da - db;
        });
      }
      if (sortMode === "runs_asc") {
        return [...realItems].sort((a, b) => {
          const ra = Number((a as Record<string, unknown>)[runKey] || 0);
          const rb = Number((b as Record<string, unknown>)[runKey] || 0);
          return ra - rb;
        });
      }
      if (sortMode === "hardest" || sortMode === "easiest") {
        return [...realItems].sort((a, b) => {
          const la = getCourseRating(a);
          const lb = getCourseRating(b);
          if (la <= 0 && lb > 0) return 1;
          if (la > 0 && lb <= 0) return -1;
          if (la !== lb) {
            return sortMode === "hardest" ? lb - la : la - lb;
          }
          const ra = Number((a as Record<string, unknown>)[runKey] || 0);
          const rb = Number((b as Record<string, unknown>)[runKey] || 0);
          return rb - ra;
        });
      }

      return pruneOrphanedDividers(filtered);
    }, [searchedData, visibleBounds, userLocation, sortMode, runKey]);

    const handleJumpToNearest = React.useCallback(() => {
      if (!nearestOverallCourse) return;
      if (debouncedSearch) {
        setSearch("");
      }
      setActiveCourseId(nearestOverallCourse.name || null);
      if (!isDesktop) {
        setSnap((prev) =>
          prev > DEFAULT_MAP_SHEET_SNAP ? DEFAULT_MAP_SHEET_SNAP : prev,
        );
      }
      if (
        nearestOverallCourse.parsedCoords &&
        mapRef.current?.frameCourseAndUser
      ) {
        mapRef.current.frameCourseAndUser(nearestOverallCourse.parsedCoords);
      }
    }, [
      nearestOverallCourse,
      debouncedSearch,
      setSearch,
      setActiveCourseId,
      isDesktop,
    ]);

    const handleItemClick = React.useCallback(
      (c: CourseData) => {
        navigateToEntity("course", c);
      },
      [navigateToEntity],
    );

    const handlePinClick = React.useCallback(
      (c: CourseData) => {
        setStackedCourses([]);
        setActiveCourseId(c.name || null);
        if (!isDesktop) {
          setSnap((prev) =>
            prev > DEFAULT_MAP_SHEET_SNAP ? DEFAULT_MAP_SHEET_SNAP : prev,
          );
        }
      },
      [setActiveCourseId, isDesktop],
    );

    const previewCourse = useMemo<MapCourseItem | null>(() => {
      if (!activeCourseId) return null;
      const targetUpper = activeCourseId.trim().toUpperCase();
      if (!targetUpper) return null;
      const fromWithDist = coursesWithDistance.find(
        (item) => !item?.isDivider && (item.name || "").toUpperCase() === targetUpper,
      );
      if (fromWithDist) return fromWithDist;
      const fromMaster = (masterCourseList || []).find(
        (item) => (item.name || "").toUpperCase() === targetUpper,
      );
      if (!fromMaster) return null;
      if (userLocation && fromMaster.parsedCoords) {
        return {
          ...fromMaster,
          distanceKm: computeDistanceKm(userLocation, fromMaster.parsedCoords),
        };
      }
      return fromMaster;
    }, [activeCourseId, coursesWithDistance, masterCourseList, userLocation]);

    React.useEffect(() => {
      const hasBg = Boolean(
        (location.state as { backgroundLocation?: unknown } | null)
          ?.backgroundLocation,
      );
      const isDirectCourseUrl =
        !hasBg && location.pathname.startsWith("/courses/");
      if (!isDirectCourseUrl) {
        framedDirectCourseRef.current = null;
        return;
      }
      if (
        previewCourse?.name &&
        previewCourse.parsedCoords &&
        framedDirectCourseRef.current !== previewCourse.name
      ) {
        framedDirectCourseRef.current = previewCourse.name;
        setPendingMapFocus({ coords: previewCourse.parsedCoords });
      }
    }, [
      location.pathname,
      location.state,
      previewCourse,
      setPendingMapFocus,
    ]);

    const handleStackedClusterClick = React.useCallback(
      (clusterCourses: CourseData[]) => {
        const enriched: StackedCourseItem[] = clusterCourses.map((c) => {
          if (userLocation && c.parsedCoords) {
            return {
              ...c,
              distanceKm: computeDistanceKm(userLocation, c.parsedCoords),
            };
          }
          return c;
        });
        setStackedCourses(enriched);
      },
      [userLocation],
    );

    const handleMapBackgroundClick = React.useCallback(() => {
      setSnap((prev) =>
        prev > DEFAULT_MAP_SHEET_SNAP ? DEFAULT_MAP_SHEET_SNAP : prev,
      );
      setActiveCourseId(null);
    }, [setActiveCourseId]);

    const handleSheetSnapChange = React.useCallback(
      (nextSnap: number) => {
        setSnap(nextSnap);
        if (nextSnap < 0.8) {
          setIsNavCompact(false);
        }
      },
      [setIsNavCompact],
    );

    // Dynamically lift Mapbox bottom-left wordmark & compact attribution above mobile sheet / pin preview
    React.useLayoutEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      if (isDesktop) {
        el.style.removeProperty("--asr-mapbox-bottom-offset");
        return;
      }
      const hasPreview = Boolean(
        previewCourse && stackedCourses.length === 0 && snap < 0.78,
      );
      if (snap > 0.02) {
        const clampedVh = Math.round(Math.min(snap, 0.56) * 100);
        el.style.setProperty(
          "--asr-mapbox-bottom-offset",
          hasPreview
            ? `calc(${clampedVh}dvh + 9.25rem)`
            : `calc(${clampedVh}dvh + 0.5rem)`,
        );
      } else {
        el.style.setProperty(
          "--asr-mapbox-bottom-offset",
          hasPreview
            ? "calc(13.25rem + var(--safe-bottom))"
            : "calc(5rem + var(--safe-bottom))",
        );
      }
    }, [isDesktop, snap, previewCourse, stackedCourses.length]);

    const handleSetCourseHere = React.useCallback(() => {
      const cityLabel = [urlCity, urlCountry].filter(Boolean).join(", ").trim() || debouncedSearch.trim();
      const coordsSource = userLocation || mapViewport?.center || null;
      const prefillCoords =
        coordsSource &&
        Number.isFinite(coordsSource[0]) &&
        Number.isFinite(coordsSource[1])
          ? `${coordsSource[0].toFixed(5)}, ${coordsSource[1].toFixed(5)}`
          : undefined;
      openSubmitModal({
        mode: "course",
        prefillCity: cityLabel || undefined,
        prefillCoords,
      });
    }, [urlCity, urlCountry, debouncedSearch, userLocation, mapViewport, openSubmitModal]);

    const renderListContent = (
      currentSnap: number,
      scrollRef: React.RefObject<HTMLDivElement | null>,
      dRef: React.RefObject<ASRDataTableRef | null>,
    ) => {
      const courseCount = courseList
        ? courseList.filter((i) => !i.isDivider).length
        : 0;
      const visibleRealCoursesCount = visibleData.filter(
        (i) => i && !i.isDivider,
      ).length;
      const searchedRealCoursesCount = searchedData.filter(
        (i) => i && !i.isDivider,
      ).length;
      const hasPinnedFilter = Boolean(
        pinnedPlayerKey && (clearedSet.size > 0 || pinnedRadar),
      );
      const boostCount = pinnedRadar?.sortedBoostTargets.length || 0;
      const isDark = theme === "dark";

      const filterOptions: Array<{
        value: "all" | "boost" | "unrun" | "cleared";
        label: string;
      }> = [
        { value: "all", label: "ALL" },
        ...(boostCount > 0
          ? [{ value: "boost" as const, label: `BOOST (${boostCount})` }]
          : []),
        { value: "unrun", label: "UNRUN" },
        ...(clearedSet.size > 0
          ? [{ value: "cleared" as const, label: `RUN (${clearedSet.size})` }]
          : []),
      ];

      const activeFilterCount =
        (eventType === "2026" ? 1 : 0) +
        activeRatingRanges.length +
        (dnaBounty ? 1 : 0) +
        (isCircuitOnlyActive ? 1 : 0);

      const wantsNearest =
        rawSort === "nearest" || (!rawSort && courseSortMode === "nearest");
      const isNearestActive = Boolean(userLocation && sortMode === "nearest");
      const isNearestPending = Boolean(
        wantsNearest && !userLocation && isMapLocating,
      );

      const hasAnyResettableFilter =
        activeFilterCount > 0 ||
        Boolean(debouncedSearch) ||
        Boolean(urlCountry || urlCity || urlSetter) ||
        (hasPinnedFilter && mapFilterMode !== "all");

      return (
        <div className="flex flex-col h-full bg-transparent">
          {isCircuitDrawerOpen && (
            <SessionCircuitDrawer
              theme={theme}
              clearedSet={clearedSet}
              hasPinnedPlayer={Boolean(pinnedPlayerKey)}
              pinnedBestTimeByCourse={pinnedBestTimeByCourse}
              currentSnap={currentSnap}
              circuitOnly={isCircuitOnlyActive}
              onToggleCircuitOnly={() => setCircuitOnly((prev) => !prev)}
              onSelectCourse={handleItemClick}
              onClose={handleCloseCircuitDrawer}
            />
          )}
          <div
            aria-hidden={isCircuitDrawerOpen || undefined}
            className={cn(
              "flex flex-col h-full bg-transparent",
              isCircuitDrawerOpen && "hidden",
            )}
          >
          <div className="px-3 sm:px-4 pb-2 pt-2 shrink-0 pointer-events-auto flex flex-col gap-2">
            {/* Compact Top Row: Search + Nearest + Filters Drawer Toggle */}
            <div className="flex items-center gap-1.5 w-full">
              <ASRSearchInput
                value={search}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setSearch(e.target.value)
                }
                onFocus={() => {
                  if (!isDesktop && snap < 0.52) {
                    setSnap(0.52);
                  }
                }}
                theme={theme}
                placeholder={`search ${courseCount} courses...`}
                className="flex-1 min-w-0"
              />

              <button
                type="button"
                onClick={() => {
                  if (!userLocation) {
                    setSortMode("nearest");
                    mapRef.current?.locateUser?.();
                  } else {
                    setSortMode(
                      sortMode === "nearest" ? "runs_desc" : "nearest",
                    );
                  }
                }}
                title={
                  isNearestActive
                    ? "Sorted by Nearest (tap to sort by Most Runs)"
                    : isNearestPending
                      ? "Locating GPS to sort by Nearest..."
                      : "Sort by Nearest"
                }
                aria-pressed={isNearestActive || isNearestPending}
                className={cn(
                  "shrink-0 inline-flex items-center justify-center gap-1.5 px-2.5 min-h-[44px] rounded-xl border text-[10px] font-black uppercase tracking-wider transition-colors active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-orange-500 cursor-pointer",
                  isNearestActive
                    ? "bg-orange-600 border-orange-500 text-white"
                    : isNearestPending
                      ? isDark
                        ? "bg-orange-500/15 border-orange-500/40 text-orange-400"
                        : "bg-orange-50 border-orange-500/40 text-orange-700"
                      : isDark
                        ? "bg-zinc-900/90 border-white/[0.1] text-zinc-300 hover:text-white hover:bg-white/[0.06]"
                        : "bg-white border-black/[0.1] text-zinc-700 hover:text-black hover:bg-zinc-50",
                )}
              >
                <Navigation
                  size={12}
                  strokeWidth={2.5}
                  className={cn(
                    isNearestActive ? "fill-current" : "",
                    isNearestPending ? "animate-pulse" : "",
                  )}
                />
                <span className="sm:hidden">
                  {isNearestPending ? "GPS..." : "Near"}
                </span>
                <span className="hidden sm:inline">
                  {isNearestPending ? "Locating..." : "Nearest"}
                </span>
              </button>

              <button
                type="button"
                aria-expanded={isFiltersOpen}
                aria-label="Toggle course filters"
                onClick={() => {
                  setIsFiltersOpen((prev) => {
                    const next = !prev;
                    if (next && !isDesktop && snap < 0.52) {
                      setSnap(0.52);
                    }
                    return next;
                  });
                }}
                className={cn(
                  "shrink-0 inline-flex items-center justify-center gap-1.5 px-2.5 min-h-[44px] rounded-xl border text-[10px] font-black uppercase tracking-wider transition-colors active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-orange-500 cursor-pointer",
                  isFiltersOpen || activeFilterCount > 0
                    ? isDark
                      ? "bg-orange-500/15 border-orange-500/40 text-orange-400"
                      : "bg-orange-50 border-orange-500/40 text-orange-700"
                    : isDark
                      ? "bg-zinc-900/90 border-white/[0.1] text-zinc-300 hover:text-white hover:bg-white/[0.06]"
                      : "bg-white border-black/[0.1] text-zinc-700 hover:text-black hover:bg-zinc-50",
                )}
              >
                <SlidersHorizontal size={13} strokeWidth={2.5} />
                {activeFilterCount > 0 && (
                  <span className="min-w-[16px] h-4 px-1 rounded-full bg-orange-600 text-white font-mono text-[9px] font-black flex items-center justify-center leading-none">
                    {activeFilterCount}
                  </span>
                )}
              </button>
            </div>

            {/* Collapsible Season + Course DNA & Bounty Drawer */}
            {isFiltersOpen ? (
              <div
                className={cn(
                  "rounded-2xl border p-2.5 flex flex-col gap-2 asr-fade-in",
                  isDark
                    ? "bg-zinc-950/90 border-white/[0.08]"
                    : "bg-zinc-50/90 border-black/[0.08]",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <SeasonSegmentedControl
                      value={eventType}
                      onChange={setEventType}
                      theme={theme}
                      ariaLabel="Course season filter"
                      allTimeAriaLabel="All-Time courses"
                      seasonAriaLabel={`${ACTIVE_SEASON_LABEL} season courses`}
                    />
                    {visibleRealCoursesCount === 0 &&
                    searchedRealCoursesCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => mapRef.current?.fitToCourses?.()}
                        className="min-h-[44px] sm:min-h-0 -my-2 py-2 sm:my-0 sm:py-0 inline-flex items-center text-[10px] font-black uppercase tracking-[0.12em] text-orange-500 hover:underline tabular-nums truncate cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded"
                      >
                        0 IN VIEW · FIT {searchedRealCoursesCount}
                      </button>
                    ) : (
                      <span className="text-[10px] font-black uppercase tracking-[0.14em] text-zinc-500 tabular-nums truncate">
                        {visibleRealCoursesCount} IN VIEW
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {(bountyCourseCount > 0 || dnaBounty) && (
                      <button
                        type="button"
                        aria-pressed={dnaBounty}
                        onClick={() => updateDnaFilter({ hasBounty: !dnaBounty })}
                        className={cn(
                          "shrink-0 inline-flex items-center gap-1 px-2.5 min-h-[44px] sm:min-h-[32px] rounded-lg border text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-amber-500",
                          dnaBounty
                            ? "bg-amber-500 border-amber-400 text-zinc-950"
                            : isDark
                              ? "bg-amber-500/10 border-amber-500/30 text-amber-400 hover:bg-amber-500/18"
                              : "bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100",
                        )}
                      >
                        <Banknote size={11} strokeWidth={2.5} />
                        <span>
                          BOUNTY
                          {bountyCourseCount > 0 ? ` (${bountyCourseCount})` : ""}
                        </span>
                      </button>
                    )}

                    {(hasDnaFilter || eventType === "2026") && (
                      <button
                        type="button"
                        onClick={resetFiltersAndSeason}
                        className={cn(
                          "shrink-0 inline-flex items-center gap-1 px-2.5 min-h-[44px] sm:min-h-[32px] rounded-lg border text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                          isDark
                            ? "bg-white/10 border-white/20 text-white hover:bg-white/15"
                            : "bg-zinc-900 border-zinc-900 text-white hover:bg-zinc-800",
                        )}
                      >
                        <X size={11} strokeWidth={2.5} />
                        <span>Reset</span>
                      </button>
                    )}
                  </div>
                </div>

                <div
                  role="group"
                  aria-label="Filter courses by level (1–100)"
                  className="grid grid-cols-5 gap-1.5 w-full"
                >
                  {COURSE_LEVEL_TIERS.map((tier) => {
                    const isActiveTier = activeRatingRanges.some(
                      (r) => r.min <= tier.min && r.max >= tier.max,
                    );
                    return (
                      <button
                        key={tier.id}
                        type="button"
                        aria-pressed={isActiveTier}
                        aria-label={`${tier.tierName} Level ${tier.label}`}
                        title={`${tier.tierName} (LVL ${tier.label})`}
                        onClick={() =>
                          updateDnaFilter({
                            difficulty: toggleCourseTierParam(dnaDiff, tier.id),
                          })
                        }
                        className={cn(
                          "min-h-[44px] flex flex-col items-center justify-center gap-0.5 py-1 px-1 rounded-xl border transition-all active:scale-95 outline-none select-none cursor-pointer focus-visible:ring-2 focus-visible:ring-orange-500",
                          isActiveTier
                            ? isDark
                              ? tier.activePillDarkCls
                              : tier.activePillLightCls
                            : isDark
                              ? "bg-zinc-900/60 border-white/10 text-zinc-300 hover:bg-white/10 hover:border-white/20"
                              : "bg-zinc-100/80 border-black/10 text-zinc-700 hover:bg-black/5 hover:border-black/20",
                        )}
                      >
                        <span className="flex items-center justify-center gap-1 leading-none">
                          <span
                            className={cn(
                              "w-1.5 h-1.5 rounded-full shrink-0",
                              isActiveTier && !isDark ? "bg-white" : tier.dotCls,
                            )}
                          />
                          <span className="font-display text-[10px] font-black uppercase tracking-wider leading-none">
                            {tier.tierName}
                          </span>
                        </span>
                        <span className="text-[10px] sm:text-[11px] font-mono font-bold tracking-tighter leading-none opacity-80 tabular-nums">
                          {tier.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : !hasPinnedFilter &&
              ((visibleRealCoursesCount === 0 &&
                searchedRealCoursesCount > 0) ||
                hasAnyResettableFilter ||
                eventType === "2026") ? (
              <div className="flex items-center justify-between gap-2 px-0.5">
                {visibleRealCoursesCount === 0 &&
                searchedRealCoursesCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => mapRef.current?.fitToCourses?.()}
                    className="min-h-[44px] sm:min-h-[34px] px-2.5 rounded-xl border border-orange-500/35 bg-orange-500/12 text-orange-500 text-[10px] font-mono font-black uppercase tracking-wider tabular-nums hover:bg-orange-500/20 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                  >
                    0 IN VIEW · FIT {searchedRealCoursesCount}
                    {eventType === "2026" ? ` · ${ACTIVE_SEASON_LABEL}` : ""}
                  </button>
                ) : hasAnyResettableFilter ? (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    title="Reset active map filters"
                    className={cn(
                      "min-h-[44px] sm:min-h-[34px] px-2.5 rounded-xl border inline-flex items-center gap-1 text-[10px] font-mono font-black uppercase tracking-wider tabular-nums transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
                      isDark
                        ? "bg-white/[0.06] border-white/15 text-zinc-200 hover:bg-white/[0.12]"
                        : "bg-black/[0.05] border-black/15 text-zinc-800 hover:bg-black/[0.09]",
                    )}
                  >
                    <span>{visibleRealCoursesCount}</span>
                    <span aria-hidden="true">·</span>
                    <span>RESET</span>
                    <X size={11} strokeWidth={2.5} className="shrink-0" />
                  </button>
                ) : (
                  <span className="text-[10px] font-black uppercase tracking-[0.14em] text-zinc-500 tabular-nums">
                    {visibleRealCoursesCount} IN VIEW
                    {eventType === "2026" ? ` · ${ACTIVE_SEASON_LABEL}` : ""}
                  </span>
                )}
              </div>
            ) : null}

            {(urlCountry || urlCity || urlSetter || isCircuitOnlyActive) && (
              <div className="flex flex-wrap items-center gap-1.5 px-0.5">
                {isCircuitOnlyActive && (
                  <button
                    type="button"
                    onClick={() => setCircuitOnly(false)}
                    className="inline-flex items-center gap-1.5 px-2.5 min-h-[44px] sm:min-h-[34px] rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-[10px] font-black uppercase tracking-wider active:scale-95 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                    title="Show all map courses (disable Circuit Only filter)"
                  >
                    <Route size={11} strokeWidth={2.5} />
                    <span>Circuit only ({queuedUpperSet.size})</span>
                    <X size={11} />
                  </button>
                )}
                {(urlCountry || urlCity) && (
                  <button
                    type="button"
                    onClick={clearLocationFilter}
                    className="inline-flex items-center gap-1.5 px-2.5 min-h-[44px] sm:min-h-[34px] rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-[10px] font-black uppercase tracking-wider active:scale-95 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                    title="Clear location filter"
                  >
                    <MapPin size={10} />
                    <span>
                      {[urlCity, urlCountry].filter(Boolean).join(", ")}
                    </span>
                    <X size={11} />
                  </button>
                )}
                {urlSetter && (
                  <button
                    type="button"
                    onClick={clearSetterFilter}
                    className="inline-flex items-center gap-1.5 px-2.5 min-h-[44px] sm:min-h-[34px] rounded-xl bg-red-600 hover:bg-red-500 text-white text-[10px] font-black uppercase tracking-wider active:scale-95 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                    title="Clear setter filter"
                  >
                    <Waypoints size={11} strokeWidth={2.5} />
                    <span>{urlSetter}</span>
                    <X size={11} />
                  </button>
                )}
                {(urlCountry || urlCity) && urlSetter && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className={cn(
                      "px-2.5 min-h-[44px] sm:min-h-[34px] rounded-xl border text-[10px] font-black uppercase tracking-wider transition-colors active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                      isDark
                        ? "border-white/[0.12] text-zinc-300 hover:text-white hover:bg-white/[0.06]"
                        : "border-black/[0.12] text-zinc-700 hover:text-black hover:bg-black/[0.04]",
                    )}
                  >
                    RESET ALL
                  </button>
                )}
              </div>
            )}

            {/* Compact Pinned Athlete Radar Strip */}
            {hasPinnedFilter &&
              (() => {
                const pinnedProfile = pinnedPlayerKey
                  ? atMet?.[pinnedPlayerKey]
                  : null;
                const pinnedDisplayName =
                  pinnedProfile?.name || pinnedPlayerKey || "";
                return (
                  <div
                    role="group"
                    aria-label={`Filter courses by pinned player ${pinnedDisplayName}`}
                    className={cn(
                      "flex flex-col gap-1 rounded-2xl border p-1.5",
                      isDark
                        ? "bg-zinc-900/70 border-orange-500/20"
                        : "bg-white/90 border-orange-500/20",
                    )}
                  >
                    {pinnedDisplayName && (
                      <div className="flex items-center justify-between gap-1.5 pl-1">
                        <button
                          type="button"
                          onMouseEnter={() => {
                            if (pinnedPlayerKey)
                              prefetchPlayerDetail(pinnedPlayerKey);
                          }}
                          onMouseLeave={() => {
                            if (pinnedPlayerKey)
                              cancelPrefetchPlayerDetail(pinnedPlayerKey);
                          }}
                          onFocus={() => {
                            if (pinnedPlayerKey)
                              prefetchPlayerDetail(pinnedPlayerKey);
                          }}
                          onClick={() =>
                            navigateToEntity(
                              "player",
                              (pinnedProfile || {
                                name: pinnedDisplayName,
                                pKey: pinnedPlayerKey,
                              }) as unknown as Record<string, unknown>,
                            )
                          }
                          title={`Open ${pinnedDisplayName}'s profile`}
                          className={cn(
                            "inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[28px] px-1.5 rounded-xl text-[11px] font-black uppercase tracking-wider transition-colors min-w-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                            isDark
                              ? "text-zinc-100 hover:bg-white/8 hover:text-orange-400"
                              : "text-zinc-900 hover:bg-black/5 hover:text-orange-600",
                          )}
                        >
                          <Pin
                            size={11}
                            className="text-orange-500 fill-orange-500 shrink-0"
                          />
                          <span className="truncate">{pinnedDisplayName}</span>
                          {pinnedRadar && !pinnedRadar.isQualified && (
                            <span className="font-mono text-[10px] text-amber-500 shrink-0">
                              · {pinnedRadar.currentCourses}/
                              {pinnedRadar.requiredCourses} QUAL
                            </span>
                          )}
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {!isFiltersOpen && (
                            <>
                              <span className="text-[10px] font-black uppercase tracking-[0.12em] text-zinc-500 tabular-nums whitespace-nowrap">
                                {visibleRealCoursesCount} IN VIEW
                                {eventType === "2026" ? ` · ${ACTIVE_SEASON_LABEL}` : ""}
                              </span>
                              {activeFilterCount > 0 && (
                                <button
                                  type="button"
                                  onClick={resetFiltersAndSeason}
                                  className="text-[10px] font-black uppercase tracking-wider text-orange-500 hover:underline cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded"
                                >
                                  Clear {activeFilterCount}×
                                </button>
                              )}
                            </>
                          )}
                          {mapFilterMode !== "all" ? (
                            <button
                              type="button"
                              onClick={() => setMapFilterMode("all")}
                              aria-label="Show all courses while keeping player pinned"
                              className={cn(
                                "px-2 min-h-[40px] sm:min-h-[28px] rounded-xl text-[10px] font-black uppercase tracking-wider shrink-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                                isDark
                                  ? "text-orange-400 hover:bg-white/10"
                                  : "text-orange-600 hover:bg-black/5",
                              )}
                            >
                              All
                            </button>
                          ) : confirmUnpin ? (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmUnpin(false);
                                setPinnedPlayerKey(null);
                                setMapFilterMode("all");
                              }}
                              aria-label={`Confirm unpin ${pinnedDisplayName}`}
                              className="px-2.5 min-h-[40px] sm:min-h-[28px] rounded-xl bg-red-600 hover:bg-red-500 text-white text-[10px] font-black uppercase tracking-wider shrink-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                            >
                              Unpin?
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmUnpin(true)}
                              aria-label={`Unpin ${pinnedDisplayName}`}
                              title={`Unpin ${pinnedDisplayName}`}
                              className={cn(
                                "min-w-[40px] min-h-[40px] sm:min-w-[28px] sm:min-h-[28px] rounded-xl flex items-center justify-center shrink-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                                isDark
                                  ? "text-zinc-400 hover:text-white hover:bg-white/10"
                                  : "text-zinc-500 hover:text-zinc-950 hover:bg-black/5",
                              )}
                            >
                              <X size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                    <InspectorSegmentedControl
                      options={filterOptions}
                      value={mapFilterMode}
                      onChange={setMapFilterMode}
                      theme={theme}
                      ariaLabel="Pinned player course filter"
                      size="sm"
                      fullWidth
                    />
                  </div>
                );
              })()}
            {/* Slim 1-Card Session Circuit Summary Bar (opens full-height SessionCircuitDrawer on tap) */}
            <SessionQueuePanel
              theme={theme}
              clearedSet={clearedSet}
              hasPinnedPlayer={Boolean(pinnedPlayerKey)}
              pinnedBestTimeByCourse={pinnedBestTimeByCourse}
              onOpenDrawer={handleOpenCircuitDrawer}
            />
          </div>
          <div
            ref={scrollRef}
            data-sheet-scrollable="true"
            onScroll={(e) => {
              const target = e.target as HTMLDivElement;
              if (scrollRef === scrollContainerRefDesktop) {
                savedScrollTopDesktopRef.current = target.scrollTop;
              } else if (scrollRef === scrollContainerRefMobile) {
                savedScrollTopMobileRef.current = target.scrollTop;
              }
              if (window.innerWidth < 768) {
                window.dispatchEvent(
                  new CustomEvent("asr-scroll", {
                    detail: { scrollTop: target.scrollTop },
                  }),
                );
              }
            }}
            className="flex-1 px-3 sm:px-4 pt-0 overflow-y-auto overscroll-none"
            style={{
              touchAction: currentSnap >= 0.45 ? "pan-y" : "none",
              paddingBottom:
                currentSnap < 1
                  ? `calc(${Math.max(0, (1 - currentSnap) * 100).toFixed(1)}dvh + 5.5rem + var(--safe-bottom, 0px))`
                  : "1rem",
            }}
          >
            <ErrorBoundary fallbackMessage="Failed to render the data list.">
              {!isLoading &&
              !(isPinnedHydrating && mapFilterMode !== "all") &&
              visibleRealCoursesCount === 0 &&
              searchedRealCoursesCount > 0 &&
              nearestOverallCourse ? (
                <div className="mt-2">
                  <ASREmptyState
                    theme={theme}
                    icon={<Compass size={22} strokeWidth={2} />}
                    title={`${nearestOverallCourse.flag ? `${nearestOverallCourse.flag} ` : ""}${nearestOverallCourse.name}`}
                    message={`No courses in this viewport. Nearest matching course is ${nearestOverallCourse.distanceKm.toFixed(2)} km from your location.`}
                    action={
                      <div className="flex flex-col sm:flex-row items-center gap-2 w-full">
                        <button
                          type="button"
                          onClick={handleJumpToNearest}
                          className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-[11px] font-black uppercase tracking-widest transition-colors active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                        >
                          FRAME NEAREST
                        </button>
                        <button
                          type="button"
                          onClick={() => handleItemClick(nearestOverallCourse)}
                          className={cn(
                            "w-full sm:w-auto min-h-[44px] py-2.5 px-4 rounded-xl border text-[11px] font-black uppercase tracking-widest transition-colors active:scale-95 cursor-pointer shrink-0 outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                            isDark
                              ? "bg-zinc-900 border-white/[0.1] text-zinc-200 hover:bg-zinc-800"
                              : "bg-white border-black/[0.1] text-zinc-800 hover:bg-zinc-50",
                          )}
                        >
                          INSPECT
                        </button>
                      </div>
                    }
                  />
                </div>
              ) : !isLoading &&
                !(isPinnedHydrating && mapFilterMode !== "all") &&
                visibleRealCoursesCount === 0 &&
                searchedRealCoursesCount > 0 ? (
                <div className="mt-2">
                  <ASREmptyState
                    theme={theme}
                    icon={<Compass size={22} strokeWidth={2} />}
                    title="NO COURSES IN THIS AREA"
                    message={`${searchedRealCoursesCount} matching courses exist outside the current map view.`}
                    action={
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => mapRef.current?.fitToCourses?.()}
                          className={cn(
                            "min-h-[44px] px-3.5 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-colors active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                            isDark
                              ? "bg-white text-black hover:bg-zinc-200"
                              : "bg-zinc-900 text-white hover:bg-zinc-800",
                          )}
                        >
                          ZOOM TO {searchedRealCoursesCount} MATCHES
                        </button>
                        {mapFilterMode !== "all" && (
                          <button
                            type="button"
                            onClick={() => setMapFilterMode("all")}
                            className={cn(
                              "min-h-[44px] px-3.5 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-colors active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                              isDark
                                ? "border-white/20 text-white hover:bg-white/10"
                                : "border-black/20 text-zinc-900 hover:bg-black/5",
                            )}
                          >
                            SHOW ALL
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleSetCourseHere}
                          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-[10px] font-black uppercase tracking-widest inline-flex items-center gap-1 transition-colors active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                        >
                          <Plus size={12} strokeWidth={2.5} />
                          <span>SET A COURSE HERE</span>
                        </button>
                      </div>
                    }
                  />
                </div>
              ) : !isLoading &&
                !(isPinnedHydrating && mapFilterMode !== "all") &&
                searchedRealCoursesCount === 0 ? (
                <div className="mt-2">
                  {(() => {
                    const emptyPlaceLabel = (
                      urlCity ||
                      urlCountry ||
                      debouncedSearch ||
                      ""
                    ).trim();
                    const compactPlace =
                      emptyPlaceLabel.length > 22
                        ? `${emptyPlaceLabel.slice(0, 21).trimEnd()}…`
                        : emptyPlaceLabel;
                    return (
                      <ASREmptyState
                        theme={theme}
                        icon={<Compass size={22} strokeWidth={2} />}
                        title={
                          compactPlace
                            ? `NO COURSES IN ${compactPlace.toUpperCase()} YET`
                            : "NO MATCHING COURSES"
                        }
                        message={
                          compactPlace
                            ? "You own the map. Set the first verified course here."
                            : "No courses match your active search or filters."
                        }
                        action={
                          <div className="flex flex-wrap items-center justify-center gap-2">
                            <button
                              type="button"
                              onClick={handleSetCourseHere}
                              className="min-h-[44px] px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-[10px] font-black uppercase tracking-widest inline-flex items-center gap-1 transition-colors active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                            >
                              <Plus size={12} strokeWidth={2.5} />
                              <span>
                                {compactPlace
                                  ? `SET 1ST COURSE IN ${compactPlace.toUpperCase()}`
                                  : "SET A COURSE HERE"}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={clearAllFilters}
                              className={cn(
                                "min-h-[44px] px-4 py-2 rounded-xl border text-[10px] font-black uppercase tracking-widest transition-colors active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                                isDark
                                  ? "border-white/20 text-white hover:bg-white/10"
                                  : "border-black/20 text-zinc-900 hover:bg-black/5",
                              )}
                            >
                              RESET FILTERS
                            </button>
                          </div>
                        }
                      />
                    );
                  })()}
                </div>
              ) : (
                <ASRDataTable
                  ref={dRef}
                  scrollElementRef={scrollRef}
                  data={visibleData as unknown as Record<string, unknown>[]}
                  isLoading={
                    isLoading || (isPinnedHydrating && mapFilterMode !== "all")
                  }
                  isCompact={true}
                  hideRankColumn={true}
                  onItemClick={
                    handleItemClick as unknown as (
                      item: Record<string, unknown>,
                    ) => void
                  }
                  middleLabel={
                    userLocation && sortMode === "nearest"
                      ? "COURSE • DISTANCE"
                      : "COURSE"
                  }
                  columns={columns}
                  showVideoColumn={true}
                  enableMapHighlight={true}
                />
              )}
            </ErrorBoundary>
          </div>
          </div>
        </div>
      );
    };

    return (
      <div
        ref={containerRef}
        className="relative flex-1 w-full overflow-hidden bg-zinc-100 dark:bg-zinc-900"
      >
        {/* Map Layer */}
        <div className="absolute inset-0 z-0">
          <React.Suspense
            fallback={
              <div className="w-full h-full flex items-center justify-center text-sm font-bold tracking-widest text-zinc-500 animate-pulse">
                LOADING ASR MAP...
              </div>
            }
          >
            <ASRMap
              ref={mapRef}
              isActive={isActive}
              courses={searchedData}
              totalCourses={courseList.filter((c) => c && !c.isDivider).length}
              searchQuery={debouncedSearch}
              filterKey={
                urlCountry ||
                urlCity ||
                urlSetter ||
                mapFilterMode !== "all" ||
                hasDnaFilter ||
                isCircuitOnlyActive
                  ? `${urlCountry}|${urlCity}|${urlSetter}|${mapFilterMode}|${dnaDiff}|${dnaBounty ? 1 : 0}|${isCircuitOnlyActive ? queuedCourses.join(",") : ""}`
                  : ""
              }
              clearedSet={clearedSet}
              hasPinnedPlayer={Boolean(pinnedPlayerKey)}
              pinnedBoostMap={pinnedRadar?.boostTargets}
              sessionRouteStops={sessionRouteStops}
              isSidebarOpen={isSidebarOpen}
              hasBottomRightOverlay={Boolean(
                isDesktop && previewCourse && stackedCourses.length === 0,
              )}
              theme={theme}
              onCourseClick={handleItemClick}
              onPinClick={handlePinClick}
              onStackedClusterClick={handleStackedClusterClick}
              onMapClick={handleMapBackgroundClick}
              onBoundsChange={setVisibleBounds}
              className="w-full h-full rounded-none border-none"
            />
          </React.Suspense>
        </div>

        {/* Desktop Panel (Collapsible Glass Sidebar — mounted only on desktop) */}
        {isDesktop && (
          <>
            <div
              className={cn(
                "flex flex-col absolute top-4 bottom-4 left-4 z-10 w-[400px] lg:w-[440px] shadow-2xl rounded-2xl overflow-hidden border transition-[transform,opacity] duration-200 ease-out will-change-transform",
                isSidebarOpen
                  ? "translate-x-0 opacity-100"
                  : "-translate-x-[calc(100%+1.5rem)] opacity-0 pointer-events-none",
                theme === "dark"
                  ? "bg-zinc-950/96 text-zinc-100 border-white/[0.1]"
                  : "bg-white/96 text-zinc-900 border-black/[0.1]",
              )}
            >
              <div className="flex-1 overflow-hidden h-full">
                {renderListContent(1, scrollContainerRefDesktop, listRefDesktop)}
              </div>
            </div>

            {/* Desktop Sidebar Toggle Button */}
            <button
              type="button"
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              aria-label={isSidebarOpen ? "Collapse course list" : "Expand course list"}
              className={cn(
                "flex absolute top-6 z-20 items-center justify-center min-w-[44px] h-12 rounded-r-xl border border-l-0 shadow-lg transition-all duration-200 ease-out cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                isSidebarOpen ? "left-[416px] lg:left-[456px]" : "left-0",
                theme === "dark"
                  ? "bg-zinc-950/96 border-white/[0.1] text-white hover:bg-zinc-800"
                  : "bg-white/96 border-black/[0.1] text-zinc-900 hover:bg-zinc-100",
              )}
            >
              {isSidebarOpen ? (
                <ChevronLeft size={20} />
              ) : (
                <ChevronRight size={20} />
              )}
            </button>
          </>
        )}

        {/* Mobile Bottom Sheet (mounted only on mobile) */}
        {!isDesktop && (
          <div className="pointer-events-none absolute inset-0 z-50">
            <ASRBottomSheet
              snapPoints={MAP_SHEET_SNAP_POINTS}
              initialSnap={DEFAULT_MAP_SHEET_SNAP}
              activeSnap={snap}
              onSnapChange={handleSheetSnapChange}
              resetSignal={snapResetKey}
            >
              <div className="flex-1 overflow-hidden h-full pt-2">
                {renderListContent(snap, scrollContainerRefMobile, listRefMobile)}
              </div>
            </ASRBottomSheet>
          </div>
        )}

        {/* Mobile Floating Restore Button when Bottom Sheet is dismissed (snap === 0) */}
        {!isDesktop &&
          snap <= 0.02 &&
          stackedCourses.length === 0 &&
          !previewCourse && (
            <button
              type="button"
              onClick={() => {
                setSnap(DEFAULT_MAP_SHEET_SNAP);
                setSnapResetKey((k) => k + 1);
              }}
              aria-label="Restore course list"
              className={cn(
                "pointer-events-auto absolute bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] left-1/2 -translate-x-1/2 z-30 min-h-[44px] px-4 rounded-2xl border shadow-xl inline-flex items-center gap-2 text-[11px] font-black uppercase tracking-wider transition-transform active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 asr-fade-in",
                theme === "dark"
                  ? "bg-zinc-950/95 border-white/15 text-zinc-100 hover:bg-zinc-900"
                  : "bg-white/95 border-black/10 text-zinc-900 hover:bg-zinc-50",
              )}
            >
              <ChevronUp size={15} strokeWidth={2.5} className="text-orange-500" />
              <span>
                Courses ({searchedData.filter((i) => i && !i.isDivider).length})
              </span>
            </button>
          )}

        {/* Floating Map Pin Preview Card — lets users inspect vital stats, queue a route stop, or watch video before opening the full modal */}
        {previewCourse && stackedCourses.length === 0 && (isDesktop || snap < 0.78) && (() => {
          const previewUpper = (previewCourse.name || "").toUpperCase();
          const isPreviewQueued = Boolean(previewUpper && queuedCourses.includes(previewUpper));
          const previewMeta = cMet?.[previewUpper] || previewCourse;
          const rawPreviewVideo =
            previewMeta.demoVideo ||
            previewCourse.demoVideo ||
            previewCourse.videoUrl ||
            "";
          const previewVideo = isSafeHttpUrl(rawPreviewVideo)
            ? rawPreviewVideo.trim()
            : "";
          const previewRuns = Number(
            (previewCourse as Record<string, unknown>)[runKey] ??
              previewCourse.totalAllTimeRuns ??
              previewCourse.totalRuns ??
              0,
          );
          const previewCrM = Number(previewMeta.allTimeMRecord || previewMeta.mRecord || 0);
          const previewCrF = Number(previewMeta.allTimeFRecord || previewMeta.fRecord || 0);
          const previewLoc = formatLocation(previewMeta);
          const previewFlag = getCombinedFlags(previewMeta).trim();
          const previewLvl = getCourseRating(previewMeta);
          const previewTier = getCourseTierConfig(previewLvl);
          const previewRawThumb = previewVideo
            ? resolveVideoThumbnailUrl(previewVideo, "sm")
            : null;
          const previewThumbUrl =
            previewRawThumb && !failedPreviewThumbs[previewRawThumb]
              ? previewRawThumb
              : null;
          const previewMicroSpecs = formatCourseMicroSpecs({
            length: previewMeta.length,
            elevation: previewMeta.elevation,
            type: previewMeta.type,
            textures: previewMeta.textures,
          });
          const previewStreetViewUrl = buildStreetViewPanoUrl(
            previewMeta.parsedCoords || previewCourse.parsedCoords,
          );
          const previewMatchingReceipt =
            previewUpper && localReceipts.length > 0
              ? localReceipts.find((r) =>
                  matchesCourseReceipt(r, previewUpper, submissionStatuses),
                )
              : undefined;
          const previewReceiptStatus = previewMatchingReceipt
            ? (() => {
                const pKey = normalizeName(previewMatchingReceipt.playerName);
                const history = courseRunsHistory?.[previewUpper] || [];
                const lbM = lbAT?.M?.[previewUpper];
                const lbF = lbAT?.F?.[previewUpper];
                const verifiedByRecords =
                  (previewMatchingReceipt.kind === "course" &&
                    previewMatchingReceipt.courseRunMode === "demo" &&
                    Boolean(cMet?.[previewUpper])) ||
                  history.some((h) => h.pKey === pKey) ||
                  Boolean(lbM && lbM[pKey] !== undefined) ||
                  Boolean(lbF && lbF[pKey] !== undefined);
                const resolved = resolveReceiptStatus(
                  previewMatchingReceipt,
                  submissionStatuses,
                  verifiedByRecords,
                );
                return { receipt: previewMatchingReceipt, ...resolved };
              })()
            : null;

          return (
            <div
              role="region"
              aria-label={`Course preview: ${previewCourse.name}`}
              style={
                !isDesktop
                  ? {
                      bottom: `max(82px, calc(env(safe-area-inset-bottom, 0px) + 60px), calc(${Math.round(Math.min(snap, 0.56) * 100)}dvh + 10px))`,
                    }
                  : undefined
              }
              className={cn(
                "pointer-events-auto absolute z-30 rounded-2xl border shadow-2xl p-3 flex flex-col gap-2.5 asr-fade-in transition-[bottom] duration-200 ease-out motion-reduce:transition-none",
                isDesktop
                  ? "bottom-5 right-5 w-[356px]"
                  : "left-3 right-3",
                theme === "dark"
                  ? "bg-zinc-950/95 border-white/15 text-zinc-100"
                  : "bg-white/95 border-black/10 text-zinc-900",
              )}
            >
              <div className="flex items-start gap-2.5">
                {previewVideo && (
                  <button
                    type="button"
                    onClick={() =>
                      setPlayingVideoUrl(
                        previewVideo,
                        `${previewCourse.name} · Course Rules`,
                      )
                    }
                    aria-label={`Play ${previewCourse.name} video`}
                    className={cn(
                      "group/thumb relative w-[92px] sm:w-[104px] aspect-video rounded-xl overflow-hidden bg-gradient-to-br from-zinc-800 via-zinc-900 to-black border shrink-0 flex items-center justify-center cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                      theme === "dark" ? "border-white/12" : "border-black/10",
                    )}
                  >
                    {previewThumbUrl && (
                      <img
                        src={previewThumbUrl}
                        alt={`${previewCourse.name} preview`}
                        referrerPolicy="no-referrer"
                        loading="eager"
                        onError={() =>
                          setFailedPreviewThumbs((prev) => ({
                            ...prev,
                            [previewThumbUrl]: true,
                          }))
                        }
                        className="absolute inset-0 w-full h-full object-cover transition-transform duration-200 group-hover/thumb:scale-105"
                      />
                    )}
                    <span
                      aria-hidden="true"
                      className="relative z-10 w-7 h-7 rounded-full bg-black/70 group-hover/thumb:bg-orange-600 border border-white/25 text-white flex items-center justify-center transition-colors"
                    >
                      <Play size={11} className="fill-current ml-0.5" />
                    </span>
                  </button>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {previewFlag && (
                      <span className="text-sm leading-none shrink-0">{previewFlag}</span>
                    )}
                    <span className="font-display text-sm font-black uppercase tracking-tight truncate">
                      {previewCourse.name}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                    {previewLvl > 0 && (
                      <>
                        <span
                          className={cn(
                            "font-extrabold uppercase tracking-wider",
                            theme === "dark"
                              ? previewTier.textDarkCls
                              : previewTier.textLightCls,
                          )}
                        >
                          LVL {previewLvl} {previewTier.tierName}
                        </span>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    {previewLoc && <span className="font-sans font-bold uppercase tracking-wider truncate max-w-[160px]">{previewLoc}</span>}
                    {typeof previewCourse.distanceKm === "number" && (
                      <>
                        {previewLoc && <span aria-hidden="true">·</span>}
                        <span className="text-orange-500 font-bold">{previewCourse.distanceKm.toFixed(2)} km</span>
                      </>
                    )}
                    {previewLoc && <span aria-hidden="true">·</span>}
                    <span>{previewRuns} Runs</span>
                    {previewCrM > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>🥇 M {previewCrM.toFixed(2)}</span>
                      </>
                    )}
                    {previewCrF > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>🥇 W {previewCrF.toFixed(2)}</span>
                      </>
                    )}
                  </div>
                  {previewMicroSpecs && (
                    <div className="mt-0.5 text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 truncate tabular-nums">
                      {previewMicroSpecs}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setActiveCourseId(null)}
                  aria-label="Close course preview"
                  className={cn(
                    "min-w-[44px] min-h-[44px] -mt-1.5 -mr-1.5 rounded-xl flex items-center justify-center shrink-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                    theme === "dark"
                      ? "text-zinc-400 hover:text-white hover:bg-white/10"
                      : "text-zinc-500 hover:text-zinc-950 hover:bg-black/5",
                  )}
                >
                  <X size={15} />
                </button>
              </div>

              {previewReceiptStatus && (
                <button
                  type="button"
                  onClick={() => openSubmitModal({ showReceipts: true })}
                  className={cn(
                    "w-full min-h-[36px] px-2.5 py-1.5 rounded-xl border flex items-center justify-between gap-2 text-left text-[10px] font-black uppercase tracking-wider cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                    previewReceiptStatus.state === "rejected"
                      ? theme === "dark"
                        ? "bg-rose-500/12 border-rose-500/35 text-rose-200 hover:bg-rose-500/20"
                        : "bg-rose-50 border-rose-200 text-rose-900 hover:bg-rose-100/80"
                      : previewReceiptStatus.state === "approved"
                        ? theme === "dark"
                          ? "bg-emerald-500/12 border-emerald-500/30 text-emerald-200 hover:bg-emerald-500/18"
                          : "bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100/80"
                        : theme === "dark"
                          ? "bg-amber-500/12 border-amber-500/30 text-amber-200 hover:bg-amber-500/18"
                          : "bg-amber-50 border-amber-200 text-amber-950 hover:bg-amber-100/80",
                  )}
                >
                  <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                    {previewReceiptStatus.state === "rejected" ? (
                      <XCircle size={12} className="text-rose-500 shrink-0" />
                    ) : previewReceiptStatus.state === "approved" ? (
                      <CheckCircle2 size={12} className="text-emerald-500 shrink-0" />
                    ) : (
                      <Clock size={12} className="text-amber-500 shrink-0" />
                    )}
                    <span className="truncate">
                      {previewReceiptStatus.state === "rejected"
                        ? `Needs Fix · ${previewReceiptStatus.receipt.runId}`
                        : previewReceiptStatus.state === "approved"
                          ? `Verified Live · ${previewReceiptStatus.receipt.runId}`
                          : `Pending Audit · ${previewReceiptStatus.receipt.runId}`}
                    </span>
                  </span>
                  <span className="font-mono tabular-nums shrink-0 inline-flex items-center gap-1">
                    <span>
                      {typeof (
                        previewReceiptStatus.timeSec ??
                        previewReceiptStatus.receipt.runTimeSec
                      ) === "number" &&
                      Number(
                        previewReceiptStatus.timeSec ??
                          previewReceiptStatus.receipt.runTimeSec,
                      ) > 0
                        ? Number(
                            previewReceiptStatus.timeSec ??
                              previewReceiptStatus.receipt.runTimeSec,
                          ).toFixed(2)
                        : "Inspect"}
                    </span>
                    <ArrowRight size={11} strokeWidth={2.5} />
                  </span>
                </button>
              )}

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-pressed={isPreviewQueued}
                  onClick={() => {
                    const ok = toggleQueueCourse(previewCourse.name);
                    if (!isPreviewQueued && !ok) {
                      setPreviewCapNotice(true);
                    } else {
                      setPreviewCapNotice(false);
                    }
                  }}
                  className={cn(
                    "min-h-[44px] px-2.5 rounded-xl border text-[10px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 shrink-0 whitespace-nowrap",
                    previewCapNotice
                      ? "bg-amber-500/15 border-amber-500/40 text-amber-500"
                      : isPreviewQueued
                        ? "bg-orange-500/15 border-orange-500/40 text-orange-500"
                        : theme === "dark"
                          ? "bg-zinc-900 border-white/10 text-zinc-200 hover:bg-zinc-800"
                          : "bg-zinc-100 border-black/10 text-zinc-800 hover:bg-zinc-200",
                  )}
                >
                  <Bookmark size={13} className={cn(isPreviewQueued && "fill-current")} />
                  <span>
                    {previewCapNotice
                      ? "12/12 Full"
                      : isPreviewQueued
                        ? "Queued"
                        : "+ Route"}
                  </span>
                </button>

                {previewStreetViewUrl && (
                  <a
                    href={previewStreetViewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Open 360 degree Street View for ${previewCourse.name}`}
                    title="Curb-level 360° Street View"
                    className={cn(
                      "min-w-[40px] min-[390px]:min-w-[44px] min-h-[44px] px-2 min-[390px]:px-2.5 rounded-xl border text-[10px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500 shrink-0 whitespace-nowrap",
                      theme === "dark"
                        ? "bg-zinc-900 border-white/10 text-zinc-200 hover:bg-zinc-800"
                        : "bg-zinc-100 border-black/10 text-zinc-800 hover:bg-zinc-200",
                    )}
                  >
                    <Eye size={12} strokeWidth={2.5} className="text-orange-500 shrink-0" />
                    <span className="hidden min-[380px]:inline">360°</span>
                  </a>
                )}

                {previewVideo && !previewThumbUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      setPlayingVideoUrl(
                        previewVideo,
                        `${previewCourse.name} · Course Rules`,
                      )
                    }
                    className={cn(
                      "min-h-[44px] px-2.5 rounded-xl border text-[10px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 shrink-0 whitespace-nowrap",
                      theme === "dark"
                        ? "bg-zinc-900 border-white/10 text-zinc-200 hover:bg-zinc-800"
                        : "bg-zinc-100 border-black/10 text-zinc-800 hover:bg-zinc-200",
                    )}
                  >
                    <Play size={12} strokeWidth={2.5} />
                    <span>Video</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleItemClick(previewCourse)}
                  className="flex-1 min-h-[44px] px-3 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors active:scale-[0.98] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap"
                >
                  <span>Open</span>
                  <ArrowRight size={13} strokeWidth={2.5} />
                </button>
              </div>
            </div>
          );
        })()}

        <StackedSpotPicker
          courses={stackedCourses}
          onSelect={handlePinClick}
          onClose={() => setStackedCourses([])}
          theme={theme}
          clearedSet={clearedSet}
          hasPinnedPlayer={Boolean(pinnedPlayerKey)}
          pinnedBoostMap={pinnedRadar?.boostTargets}
        />
      </div>
    );
  },
);
