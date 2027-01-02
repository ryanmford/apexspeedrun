import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams, useLocation, useNavigate } from "react-router-dom";
import {
  MapPin,
  Play,
  Check,
  Copy,
  Plus,
  Pin,
  TrendingUp,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  Heart,
  Bookmark,
  Clock,
  CheckCircle2,
  XCircle,
  Globe,
  Eye,
  Film,
  SlidersHorizontal,
  Swords,
  X,
} from "lucide-react";
import {
  ACTIVE_SEASON_LABEL,
  CONFIG,
  buildApwEntityPath,
  buildSisterAppUrl,
  cn,
  createSlug,
  formatCourseDifficulty,
  formatLocation,
  formatYYYYMMDD,
  getCombinedFlags,
  getCourseRating,
  getCourseTierConfig,
  isSafeHttpUrl,
  normalizeDivisionParam,
  normalizeName,
  parseCalendarDate,
  prefersReducedMotion,
  resolveVideoThumbnailUrl,
  sanitizeExternalUrl,
  scrollToTopSmooth,
  copyTextWithFallback,
  trackEvent,
  type CourseRatingTierId,
} from "../../lib/asr-utils";
import { appendEcosystemUtm } from "../../lib/promo-policy";
import {
  MAX_REALISTIC_SESSION_SPEEDUP,
  computePinnedAthleteCourseRadar,
} from "../../lib/asr-simulation";
import {
  buildCourseChallengeUrl,
  parseChallengeParams,
} from "../../lib/challenge-link";
import { buildStreetViewPanoUrl, computeDistanceKm } from "../../lib/geo-utils";
import { useAppStore } from "../../store/useAppStore";
import { useDataStore } from "../../store/useDataStore";
import {
  MAX_SESSION_QUEUE_COURSES,
  useSessionQueueStore,
} from "../../store/useSessionQueueStore";
import {
  ProfileHeader,
  ASRPatronPill,
  CompactKpiStrip,
  CompactPromoFooter,
  AdoptCourseStrip,
  SectionTitle,
  InspectorTabContainer,
  InspectorSegmentedControl,
  SeasonSegmentedControl,
  DivisionSegmentedControl,
  InspectorSpecGrid,
  InspectorSortMenu,
  type InspectorSpecItem,
} from "./InspectorComponents";
import { STAT_DEFINITIONS } from "../../lib/stat-definitions";
import { ASRRankList } from "../list/ASRRankList";
import { ASREmptyState } from "../common/ASREmptyState";
import { CourseChampions } from "./CourseChampions";
import { ASRTimeSimulator } from "./ASRTimeSimulator";
import { ASRWeeklyActivityChart } from "./ASRWeeklyActivityChart";
import { InspectorDisclosure } from "./InspectorDisclosure";
import {
  ModalHeaderActionsContext,
  ModalScrollContext,
  ModalStoryActionContext,
} from "../common/ASRBaseModal";
import { CourseData, ASRDataContext } from "../../types";
import { SetterDisplay } from "./SetterDisplay";
import { shareOrDownloadCourseStoryCard } from "../../lib/asr-story-card";
import { useLocalReceiptsSummary } from "../../hooks/useLocalReceiptsSummary";
import {
  matchesCourseReceipt,
  resolveReceiptStatus,
} from "../../lib/submission-utils";

interface CourseDetailsProps {
  course: CourseData;
  dataContext: ASRDataContext;
  onEntityClick: (type: string, data: Record<string, unknown>) => void;
  theme: "light" | "dark";
}

export interface PioneerVideoRunCandidate {
  pKey?: string;
  name?: string;
  athlete?: string;
  gender?: string;
  time?: number | string;
  num?: number | string;
  videoUrl?: string;
  date?: string | number | Date | null;
  isInterim?: boolean;
  feedOrder?: number;
}

export interface ResolvedPioneerVideoRun {
  pKey?: string;
  athleteName: string;
  timeSec: number;
  videoUrl: string;
  dateStr: string;
  isTrueFirstRun: boolean;
  kindLabel: "1st Run" | "1st Video";
}

export function resolveCoursePioneerVideoRun(
  runs: PioneerVideoRunCandidate[],
  atMet: Record<string, { name?: string }> = {},
): ResolvedPioneerVideoRun | null {
  const verified = (runs || [])
    .filter((r) => {
      if (!r || r.isInterim) return false;
      const rawTime = Number(r.time ?? r.num ?? 0);
      return Number.isFinite(rawTime) && rawTime > 0;
    })
    .map((r) => {
      const timeSec = Number(r.time ?? r.num ?? 0);
      const parsedDate = parseCalendarDate(r.date ?? undefined);
      return {
        raw: r,
        timeSec,
        parsedDate,
        dateMs: parsedDate ? parsedDate.getTime() : null,
      };
    });

  if (verified.length === 0) return null;

  const hasUndatedRun = verified.some((entry) => entry.dateMs === null);
  const datedRuns = verified
    .filter((entry): entry is typeof entry & { parsedDate: Date; dateMs: number } =>
      entry.dateMs !== null && entry.parsedDate !== null,
    )
    .sort((a, b) => {
      if (a.dateMs !== b.dateMs) return a.dateMs - b.dateMs;
      const aOrder = typeof a.raw.feedOrder === "number" ? a.raw.feedOrder : -1;
      const bOrder = typeof b.raw.feedOrder === "number" ? b.raw.feedOrder : -1;
      if (aOrder >= 0 && bOrder >= 0 && aOrder !== bOrder) {
        return bOrder - aOrder;
      }
      return b.timeSec - a.timeSec;
    });

  if (datedRuns.length === 0) return null;

  const earliestDated = datedRuns[0];
  const earliestWithVideo = datedRuns.find((entry) =>
    isSafeHttpUrl(entry.raw.videoUrl),
  );
  if (!earliestWithVideo || !earliestWithVideo.raw.videoUrl) return null;

  const cleanUrl = earliestWithVideo.raw.videoUrl.trim();
  const pKey = earliestWithVideo.raw.pKey;
  const athleteName =
    String(
      (pKey && atMet[pKey]?.name) ||
        earliestWithVideo.raw.name ||
        earliestWithVideo.raw.athlete ||
        pKey ||
        "Pioneer Run",
    ).trim() || "Pioneer Run";
  const isTrueFirstRun = !hasUndatedRun && earliestDated === earliestWithVideo;

  return {
    pKey,
    athleteName,
    timeSec: earliestWithVideo.timeSec,
    videoUrl: cleanUrl,
    dateStr: formatYYYYMMDD(earliestWithVideo.parsedDate),
    isTrueFirstRun,
    kindLabel: isTrueFirstRun ? "1st Run" : "1st Video",
  };
}

export const CourseDetails = React.memo(
  ({ course, dataContext, onEntityClick, theme }: CourseDetailsProps) => {
    const {
      cMet = {},
      atMet = {},
      dnMap: ctxDnMap,
      atPerfs = {},
      pRaw = {},
      courseRunsHistory = {},
    } = dataContext || {};
    const navigate = useNavigate();
    const location = useLocation();
    const setPlayingVideoUrl = useAppStore((s) => s.setPlayingVideoUrl);
    const userLocation = useAppStore((s) => s.userLocation);
    const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);
    const globalGen = useAppStore((s) => s.gen);
    const setLastViewedCourseName = useAppStore((s) => s.setLastViewedCourseName);
    const openSubmitModal = useAppStore((s) => s.openSubmitModal);
    const setActiveCourseId = useAppStore((s) => s.setActiveCourseId);
    const setMapFilterMode = useAppStore((s) => s.setMapFilterMode);
    const setPendingMapFocus = useAppStore((s) => s.setPendingMapFocus);
    const cName = (course?.name || "").toUpperCase();
    const snapshotKind = useDataStore((s) => s.snapshotKind);
    const isCourseHydrated = useDataStore((s) =>
      Boolean(cName && s.hydratedCourses[cName]),
    );
    const storeDnMap = useDataStore((s) => s.dnMap);
    const resolvedDnMap = useMemo(
      () => ctxDnMap || storeDnMap || {},
      [ctxDnMap, storeDnMap],
    );
    const storeLbSeason26 = useDataStore((s) => s.lbSeason26);
    const [copiedGps, setCopiedGps] = useState(false);
    const [challengeCopied, setChallengeCopied] = useState(false);
    const [dismissedChallengeKey, setDismissedChallengeKey] = useState<string | null>(
      null,
    );
    const [queueFeedback, setQueueFeedback] = useState<
      "queued" | "removed" | "full" | null
    >(null);
    const [storyStatus, setStoryStatus] = useState<
      "idle" | "busy" | "shared" | "saved"
    >("idle");
    const copiedTimerRef = useRef<number | null>(null);
    const challengeTimerRef = useRef<number | null>(null);
    const queueTimerRef = useRef<number | null>(null);
    const storyTimerRef = useRef<number | null>(null);

    useEffect(() => {
      return () => {
        if (copiedTimerRef.current !== null) {
          window.clearTimeout(copiedTimerRef.current);
        }
        if (challengeTimerRef.current !== null) {
          window.clearTimeout(challengeTimerRef.current);
        }
        if (queueTimerRef.current !== null) {
          window.clearTimeout(queueTimerRef.current);
        }
        if (storyTimerRef.current !== null) {
          window.clearTimeout(storyTimerRef.current);
        }
      };
    }, []);

    const queuedCourses = useSessionQueueStore((s) => s.queuedCourses);
    const toggleQueueCourse = useSessionQueueStore((s) => s.toggleCourse);
    const isQueued = Boolean(cName && queuedCourses.includes(cName));
    const isCourseHydrating =
      snapshotKind === "directory" && !isCourseHydrated;
    const resolveCanonicalAthleteName = useCallback(
      (
        entry: {
          pKey?: string | null;
          athlete?: string | null;
          name?: string | null;
        },
        fallback: string,
      ): string => {
        const normKey =
          (entry.pKey && normalizeName(entry.pKey)) ||
          normalizeName(entry.athlete || entry.name || "");
        const fromDirectory =
          (entry.pKey && (atMet[entry.pKey]?.name || resolvedDnMap[entry.pKey])) ||
          (normKey && (atMet[normKey]?.name || resolvedDnMap[normKey]));
        if (fromDirectory && String(fromDirectory).trim()) {
          return String(fromDirectory).trim();
        }
        const rawAthlete = String(entry.athlete || "").trim();
        const rawName = String(entry.name || "").trim();
        // Prefer human-formatted name over lowercase/underscore normalized pKey
        if (rawAthlete && rawAthlete !== entry.pKey) return rawAthlete;
        if (rawName && rawName !== entry.pKey) return rawName;
        return rawAthlete || rawName || String(entry.pKey || "").trim() || fallback;
      },
      [atMet, resolvedDnMap],
    );

    const parsedChallengeParam = useMemo(
      () => parseChallengeParams(location.search),
      [location.search],
    );
    const meta = useMemo<Partial<CourseData>>(
      () => cMet[cName] || course || {},
      [cMet, cName, course],
    );
    const isDark = theme === "dark";

    const scrollRef = React.useContext(ModalScrollContext);
    const stickyTabBarRef = useRef<HTMLDivElement>(null);
    const leaderboardToolbarRef = useRef<HTMLDivElement>(null);
    const [showTimeSimulator, setShowTimeSimulator] = useState(false);
    const headerActionsSlot = React.useContext(ModalHeaderActionsContext);
    const setModalStoryAction = React.useContext(ModalStoryActionContext);

    useEffect(() => {
      setShowTimeSimulator(false);
    }, [cName]);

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

    const scrollToTop = useCallback(() => {
      if (scrollRef?.current && scrollRef.current.scrollTop > 150) {
        scrollToTopSmooth(scrollRef.current);
      }
    }, [scrollRef]);

    const atRecordsM = useMemo(
      () => dataContext.courseRecords_M_AT?.[cName] || [],
      [dataContext.courseRecords_M_AT, cName],
    );
    const atRecordsF = useMemo(
      () => dataContext.courseRecords_F_AT?.[cName] || [],
      [dataContext.courseRecords_F_AT, cName],
    );

    const [searchParams, setSearchParams] = useSearchParams();
    const urlTab = searchParams.get("tab");
    const rawCalloutParam = (searchParams.get("callout") || "").trim();

    const resolvedCalloutChallenge = useMemo(() => {
      if (!rawCalloutParam) return null;
      const targetSlug = createSlug(rawCalloutParam);
      const targetNorm = normalizeName(rawCalloutParam);
      if (!targetSlug && !targetNorm) return null;

      const matchesCandidate = (candidate?: string | null) => {
        if (!candidate) return false;
        return (
          (targetSlug && createSlug(candidate) === targetSlug) ||
          (targetNorm && normalizeName(candidate) === targetNorm)
        );
      };

      const searchDivision = (
        list: typeof atRecordsM,
        div: "M" | "F",
      ) => {
        for (const r of list) {
          if (!r || r.isInterim || !(Number(r.time) > 0)) continue;
          const candidates = [
            r.name,
            r.athlete,
            r.pKey,
            r.pKey ? atMet?.[r.pKey]?.name : "",
            r.pKey ? resolvedDnMap[r.pKey] : "",
          ];
          if (candidates.some(matchesCandidate)) {
            return {
              challengerName: resolveCanonicalAthleteName(r, rawCalloutParam),
              timeSec: Number(r.time),
              division: div,
            };
          }
        }
        return null;
      };

      return (
        searchDivision(atRecordsM, "M") || searchDivision(atRecordsF, "F")
      );
    }, [
      rawCalloutParam,
      atRecordsM,
      atRecordsF,
      atMet,
      resolvedDnMap,
      resolveCanonicalAthleteName,
    ]);

    const incomingChallenge = parsedChallengeParam || resolvedCalloutChallenge;
    const incomingChallengeKey = incomingChallenge
      ? `${cName}:${incomingChallenge.challengerName}:${incomingChallenge.timeSec.toFixed(2)}`
      : null;
    const activeIncomingChallenge =
      incomingChallenge && incomingChallengeKey !== dismissedChallengeKey
        ? incomingChallenge
        : null;

    useEffect(() => {
      const canonical = meta?.name || course?.name;
      if (canonical) {
        setLastViewedCourseName(canonical);
      }
    }, [meta?.name, course?.name, setLastViewedCourseName]);

    const defaultDivision: "M" | "F" =
      incomingChallenge?.division === "F" && atRecordsF.length > 0
        ? "F"
        : incomingChallenge?.division === "M" && atRecordsM.length > 0
          ? "M"
          : atRecordsM.length === 0 && atRecordsF.length > 0
            ? "F"
            : globalGen === "F" && atRecordsF.length > 0
              ? "F"
              : "M";

    const initialTabSafe: "leaderboard" | "info" =
      urlTab === "stats" || urlTab === "info" || urlTab === "bio"
        ? "info"
        : "leaderboard";
    const initialDivisionSafe: "M" | "F" =
      urlTab === "women"
        ? "F"
        : urlTab === "men"
          ? "M"
          : defaultDivision;

    const [uiTab, setUiTab] = useState<"leaderboard" | "info">(initialTabSafe);
    const [contentTab, setContentTab] = useState<"leaderboard" | "info">(initialTabSafe);
    const [division, setDivision] = useState<"M" | "F">(initialDivisionSafe);

    const urlMode = searchParams.get("mode");
    const eventTypeMode = searchParams.get("eventType");

    const initialModeSafe: "all-time" | "2026" =
      urlMode === "all-time"
        ? "all-time"
        : normalizeDivisionParam(urlMode || eventTypeMode);
    const [uiMode, setUiMode] = useState<"all-time" | "2026">(initialModeSafe);
    const [contentMode, setContentMode] = useState<"all-time" | "2026">(initialModeSafe);

    // Keep local tab/division/season state synced with browser Back/Forward URL changes
    useEffect(() => {
      const nextTab: "leaderboard" | "info" =
        urlTab === "stats" || urlTab === "info" || urlTab === "bio"
          ? "info"
          : "leaderboard";
      setUiTab((prev) => (prev === nextTab ? prev : nextTab));
      React.startTransition(() => {
        setContentTab((prev) => (prev === nextTab ? prev : nextTab));
      });

      const nextDiv: "M" | "F" | null =
        urlTab === "women"
          ? "F"
          : urlTab === "men"
            ? "M"
            : urlTab === null
              ? defaultDivision
              : null;
      if (nextDiv) {
        setDivision((prev) => (prev === nextDiv ? prev : nextDiv));
      }

      const nextMode: "all-time" | "2026" =
        urlMode === "all-time"
          ? "all-time"
          : normalizeDivisionParam(urlMode || eventTypeMode);
      setUiMode((prev) => (prev === nextMode ? prev : nextMode));
      React.startTransition(() => {
        setContentMode((prev) => (prev === nextMode ? prev : nextMode));
      });
    }, [urlTab, urlMode, eventTypeMode, defaultDivision]);

    const syncUrlParams = useCallback(
      (next: { tab?: "leaderboard" | "info"; div?: "M" | "F"; mode?: "all-time" | "2026" }) => {
        setSearchParams(
          (prev) => {
            const params = new URLSearchParams(prev);
            const effTab = next.tab ?? uiTab;
            const effDiv = next.div ?? division;
            const effMode = next.mode ?? uiMode;

            if (effTab === "info") {
              params.set("tab", "info");
            } else if (effDiv !== defaultDivision) {
              params.set("tab", effDiv === "F" ? "women" : "men");
            } else {
              params.delete("tab");
            }

            const prevMode = params.get("mode");
            if (
              prevMode === "all-time" ||
              normalizeDivisionParam(prevMode) === "2026"
            ) {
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
      [setSearchParams, location.state, uiTab, division, uiMode, defaultDivision],
    );

    const handleTabSelect = useCallback(
      (next: "leaderboard" | "info") => {
        setUiTab(next);
        React.startTransition(() => {
          setContentTab(next);
        });
        syncUrlParams({ tab: next });
        scrollToTop();
      },
      [syncUrlParams, scrollToTop],
    );

    const handleDivisionSelect = useCallback(
      (nextDiv: "M" | "F", jumpToBoard = false) => {
        setDivision(nextDiv);
        if (jumpToBoard && uiTab !== "leaderboard") {
          setUiTab("leaderboard");
          React.startTransition(() => {
            setContentTab("leaderboard");
          });
          syncUrlParams({ tab: "leaderboard", div: nextDiv });
        } else {
          syncUrlParams({ div: nextDiv });
        }
      },
      [uiTab, syncUrlParams],
    );

    const handleModeSelect = useCallback(
      (nextMode: "all-time" | "2026") => {
        setUiMode(nextMode);
        React.startTransition(() => {
          setContentMode(nextMode);
        });
        syncUrlParams({ mode: nextMode });
      },
      [syncUrlParams],
    );

    // Lazy-compute full run history only when INFO tab (Record History) is active
    const allCourseRuns = useMemo(() => {
      if (contentTab !== "info") return [];
      let runList: Record<string, unknown>[] = [];
      const historyRuns = courseRunsHistory[cName];
      if (Array.isArray(historyRuns) && historyRuns.length > 0) {
        runList = historyRuns.map((r) => {
          const pMeta = atMet[r.pKey];
          return {
            ...r,
            athlete: pMeta?.name || r.athlete || r.pKey,
            gender: pMeta?.gender || r.gender || "M",
            country: pMeta?.countryName || "",
            flag: pMeta?.region || pMeta?.flag || "",
          };
        });
      } else {
        const rawAllTime = pRaw["all-time"];
        const allTimePlayers =
          rawAllTime && Object.keys(rawAllTime).length > 0
            ? rawAllTime
            : atPerfs;
        Object.entries(allTimePlayers || {}).forEach(
          ([pKey, playerRuns]: [string, unknown]) => {
            if (Array.isArray(playerRuns)) {
              const filtered = (playerRuns as Record<string, unknown>[]).filter(
                (r) => String(r.course || r.label || "").toUpperCase() === cName,
              );
              filtered.forEach((r) => {
                const pMeta = atMet[pKey];
                runList.push({
                  ...r,
                  pKey,
                  athlete: pMeta?.name || pKey,
                  gender: pMeta?.gender || "M",
                  country: pMeta?.countryName || "",
                  flag: pMeta?.region || pMeta?.flag || "",
                });
              });
            }
          },
        );
      }

      // If chronological run history is empty after hydration, ensure verified leaderboard records still surface
      if (!isCourseHydrating) {
        const hasVerifiedM = runList.some(
          (r) => r.gender === "M" && !r.isInterim,
        );
        if (!hasVerifiedM) {
          (dataContext.courseRecords_M_AT?.[cName] || [])
            .filter((r) => !r.isInterim && r.time > 0)
            .forEach((r) => {
              const pMeta = atMet[r.pKey];
              runList.push({
                ...r,
                pKey: r.pKey,
                athlete: pMeta?.name || r.name || r.athlete || r.pKey,
                gender: "M",
                num: r.time,
                time: r.time,
                date: r.date || undefined,
                videoUrl: r.videoUrl,
                country: pMeta?.countryName || "",
                flag: pMeta?.region || pMeta?.flag || "",
              });
            });
        }

        const hasVerifiedF = runList.some(
          (r) => r.gender === "F" && !r.isInterim,
        );
        if (!hasVerifiedF) {
          (dataContext.courseRecords_F_AT?.[cName] || [])
            .filter((r) => !r.isInterim && r.time > 0)
            .forEach((r) => {
              const pMeta = atMet[r.pKey];
              runList.push({
                ...r,
                pKey: r.pKey,
                athlete: pMeta?.name || r.name || r.athlete || r.pKey,
                gender: "F",
                num: r.time,
                time: r.time,
                date: r.date || undefined,
                videoUrl: r.videoUrl,
                country: pMeta?.countryName || "",
                flag: pMeta?.region || pMeta?.flag || "",
              });
            });
        }
      }

      const mInterims = (dataContext.courseRecords_M_AT?.[cName] || []).filter((r) => r.isInterim);
      mInterims.forEach((r) => {
        runList.push({
          ...r,
          athlete: "INTERIM TOP TIME",
          date: r.date || undefined,
          gender: "M",
          num: r.time,
          isInterim: true,
        });
      });
      const fInterims = (dataContext.courseRecords_F_AT?.[cName] || []).filter((r) => r.isInterim);
      fInterims.forEach((r) => {
        runList.push({
          ...r,
          athlete: "INTERIM TOP TIME",
          date: r.date || undefined,
          gender: "F",
          num: r.time,
          isInterim: true,
        });
      });

      return runList;
    }, [
      contentTab,
      pRaw,
      atPerfs,
      cName,
      atMet,
      courseRunsHistory,
      isCourseHydrating,
      dataContext.courseRecords_M_AT,
      dataContext.courseRecords_F_AT,
    ]);

    const urlSort = searchParams.get("sort");
    const urlDir = searchParams.get("dir");
    const validSorts = ["points", "date", "time", "player"];
    const validDirs = ["desc", "asc"];
    const sortCategory = validSorts.includes(urlSort as string)
      ? (urlSort as "points" | "date" | "time" | "player")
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

    const recordsM = useMemo(
      () =>
        contentMode === "all-time"
          ? dataContext.courseRecords_M_AT?.[cName] || []
          : dataContext.courseRecords_M_2026?.[cName] || [],
      [contentMode, dataContext.courseRecords_M_AT, dataContext.courseRecords_M_2026, cName],
    );

    const recordsF = useMemo(
      () =>
        contentMode === "all-time"
          ? dataContext.courseRecords_F_AT?.[cName] || []
          : dataContext.courseRecords_F_2026?.[cName] || [],
      [contentMode, dataContext.courseRecords_F_AT, dataContext.courseRecords_F_2026, cName],
    );

    const sortRecords = useCallback(
      (records: typeof recordsM) => {
        const decorated = records.map((rec) => {
          const parsedDate = parseCalendarDate(rec.date);
          return {
            rec,
            dateMs: parsedDate ? parsedDate.getTime() : null,
            nameUpper: String(rec.pKey || rec.name || "").toUpperCase(),
            timeNum: Number(rec.time ?? Infinity),
            ptsNum: Number(rec.pts ?? 0),
          };
        });
        decorated.sort((a, b) => {
          if (a.rec.isInterim && !b.rec.isInterim) return -1;
          if (!a.rec.isInterim && b.rec.isInterim) return 1;

          if (sortCategory === "date") {
            if (a.dateMs === null && b.dateMs !== null) return 1;
            if (a.dateMs !== null && b.dateMs === null) return -1;
            if (a.dateMs !== null && b.dateMs !== null && a.dateMs !== b.dateMs) {
              return sortDirection === "desc"
                ? b.dateMs - a.dateMs
                : a.dateMs - b.dateMs;
            }
            return a.timeNum - b.timeNum;
          }
          if (sortCategory === "player") {
            const primary = a.nameUpper.localeCompare(b.nameUpper);
            if (primary !== 0) return sortDirection === "desc" ? -primary : primary;
            return a.timeNum - b.timeNum;
          }
          if (sortCategory === "time") {
            const primary = a.timeNum - b.timeNum;
            if (primary !== 0) return sortDirection === "desc" ? -primary : primary;
            if (a.dateMs === null && b.dateMs !== null) return 1;
            if (a.dateMs !== null && b.dateMs === null) return -1;
            return (a.dateMs ?? 0) - (b.dateMs ?? 0);
          }
          const primary = a.ptsNum - b.ptsNum;
          if (Math.abs(primary) > 1e-6) {
            return sortDirection === "desc" ? -primary : primary;
          }
          if (a.timeNum !== b.timeNum) return a.timeNum - b.timeNum;
          if (a.dateMs === null && b.dateMs !== null) return 1;
          if (a.dateMs !== null && b.dateMs === null) return -1;
          return (a.dateMs ?? 0) - (b.dateMs ?? 0);
        });
        return decorated.map((entry) => entry.rec);
      },
      [sortCategory, sortDirection],
    );

    const sortedRecords = useMemo(
      () => sortRecords(division === "M" ? recordsM : recordsF),
      [division, recordsM, recordsF, sortRecords],
    );

    const crTimeM = useMemo(() => {
      const times = atRecordsM.map((r) => r.time).filter((t) => t > 0);
      if (times.length > 0) return Math.min(...times);
      const fallback = Number(meta.allTimeMRecord || meta.mRecord || 0);
      return Number.isFinite(fallback) && fallback > 0 ? fallback : 0;
    }, [atRecordsM, meta.allTimeMRecord, meta.mRecord]);

    const crTimeF = useMemo(() => {
      const times = atRecordsF.map((r) => r.time).filter((t) => t > 0);
      if (times.length > 0) return Math.min(...times);
      const fallback = Number(meta.allTimeFRecord || meta.fRecord || 0);
      return Number.isFinite(fallback) && fallback > 0 ? fallback : 0;
    }, [atRecordsF, meta.allTimeFRecord, meta.fRecord]);

    const activeCrTimeM = useMemo(() => {
      const times = recordsM.map((r) => r.time).filter((t) => t > 0);
      if (times.length > 0) return Math.min(...times);
      return contentMode === "all-time" ? crTimeM : 0;
    }, [recordsM, contentMode, crTimeM]);

    const activeCrTimeF = useMemo(() => {
      const times = recordsF.map((r) => r.time).filter((t) => t > 0);
      if (times.length > 0) return Math.min(...times);
      return contentMode === "all-time" ? crTimeF : 0;
    }, [recordsF, contentMode, crTimeF]);

    const nonInterimRecordsM = useMemo(
      () => atRecordsM.filter((r) => !r.isInterim),
      [atRecordsM],
    );
    const nonInterimRecordsF = useMemo(
      () => atRecordsF.filter((r) => !r.isInterim),
      [atRecordsF],
    );

    const activeTotalPlayers = useMemo(() => {
      const activeCount =
        recordsM.filter((r) => !r.isInterim).length +
        recordsF.filter((r) => !r.isInterim).length;
      if (activeCount > 0) return activeCount;
      if (isCourseHydrating && contentMode === "all-time") {
        const metaCount = Number(meta.totalAllTimeAthletes || 0);
        if (Number.isFinite(metaCount) && metaCount > 0) return metaCount;
      }
      return activeCount;
    }, [recordsM, recordsF, isCourseHydrating, contentMode, meta.totalAllTimeAthletes]);

    const safeSetterTipUrl = sanitizeExternalUrl(meta.setterTipUrl);
    const safeBountyUrl = sanitizeExternalUrl(meta.bountyUrl);

    const resolvedCoords: [number, number] | null = useMemo(() => {
      if (Array.isArray(meta.parsedCoords) && meta.parsedCoords.length === 2) {
        return [Number(meta.parsedCoords[0]), Number(meta.parsedCoords[1])];
      }
      if (Array.isArray(course?.parsedCoords) && course.parsedCoords.length === 2) {
        return [Number(course.parsedCoords[0]), Number(course.parsedCoords[1])];
      }
      const match = String(meta.coordinates || "").match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
      return match ? [parseFloat(match[1]), parseFloat(match[2])] : null;
    }, [meta.parsedCoords, meta.coordinates, course?.parsedCoords]);

    const distanceFromUserKm = useMemo(() => {
      if (!userLocation || !resolvedCoords) return null;
      return computeDistanceKm(userLocation, resolvedCoords);
    }, [userLocation, resolvedCoords]);

    const destinationParam = resolvedCoords
      ? `${resolvedCoords[0]},${resolvedCoords[1]}`
      : meta.coordinates
        ? String(meta.coordinates).trim()
        : null;
    const streetViewUrl = buildStreetViewPanoUrl(resolvedCoords);

    const handleCopyGps = useCallback(async () => {
      if (!destinationParam) return;
      const ok = await copyTextWithFallback(destinationParam);
      if (ok) {
        setCopiedGps(true);
        if (copiedTimerRef.current !== null) {
          window.clearTimeout(copiedTimerRef.current);
        }
        copiedTimerRef.current = window.setTimeout(() => {
          setCopiedGps(false);
          copiedTimerRef.current = null;
        }, 2000);
      }
    }, [destinationParam]);

    const parsedCourseMetrics = useMemo(() => {
      const parseMetricNum = (raw: unknown): number | null => {
        if (raw === null || raw === undefined) return null;
        const cleaned = String(raw).trim().replace(/[^0-9.+-]/g, "");
        if (!cleaned) return null;
        const parsed = Number(cleaned);
        return Number.isFinite(parsed) ? parsed : null;
      };
      const parsedLength = parseMetricNum(meta.length);
      const parsedElevation = parseMetricNum(meta.elevation);
      const elevRawStr = String(meta.elevation ?? "").trim();
      const isSignedDelta =
        elevRawStr.startsWith("+") || elevRawStr.startsWith("-");
      const hasExplicitPlus = elevRawStr.startsWith("+");
      const parsedDateSet = meta.dateSet ? parseCalendarDate(meta.dateSet) : null;
      const cleanDateSet = parsedDateSet
        ? formatYYYYMMDD(parsedDateSet)
        : meta.dateSet
          ? String(meta.dateSet).trim().replace(/T00:00:00(?:\.000)?Z$/i, "")
          : "";

      const courseLvl = getCourseRating(meta);
      const courseTier = getCourseTierConfig(courseLvl);

      return {
        parsedLength:
          parsedLength !== null && parsedLength > 0 ? parsedLength : null,
        parsedElevation,
        isSignedDelta,
        hasExplicitPlus,
        cleanDateSet,
        courseLvl,
        courseTier,
      };
    }, [meta]);

    const activeTotalRuns = useMemo(() => {
      if (contentMode === "2026") {
        const s26Meta = Number(meta.season26Runs || 0);
        return Math.max(activeTotalPlayers, Number.isFinite(s26Meta) ? s26Meta : 0);
      }
      const atMeta = Number(meta.totalAllTimeRuns || meta.totalRuns || 0);
      const historyCount = Array.isArray(courseRunsHistory[cName])
        ? courseRunsHistory[cName].length
        : 0;
      return Math.max(
        activeTotalPlayers,
        historyCount,
        Number.isFinite(atMeta) ? atMeta : 0,
      );
    }, [
      contentMode,
      meta.season26Runs,
      meta.totalAllTimeRuns,
      meta.totalRuns,
      activeTotalPlayers,
      courseRunsHistory,
      cName,
    ]);

    const scoutingMetaParts = useMemo(() => {
      const parts: string[] = [];
      const rawType = String(meta.type || "").trim();
      if (rawType && rawType.toUpperCase() !== "STANDARD") {
        parts.push(rawType.toUpperCase());
      }
      const rawStart = String(meta.startType || "").trim();
      if (rawStart) {
        parts.push(
          rawStart.toUpperCase().endsWith("START")
            ? rawStart.toUpperCase()
            : `${rawStart.toUpperCase()} START`,
        );
      }
      const rawLeads = Array.isArray(meta.leadSetters)
        ? meta.leadSetters.join(", ").trim()
        : String(meta.leadSetters || meta.setter || "").trim();
      if (rawLeads) {
        parts.push(`SET BY ${rawLeads.toUpperCase()}`);
      }
      return parts;
    }, [meta.type, meta.startType, meta.leadSetters, meta.setter]);

    const courseSpecs = useMemo<InspectorSpecItem[]>(() => {
      const formatMeters = (val: number, preservePlus = false) => {
        const prefix = preservePlus && val > 0 ? "+" : "";
        const formatted = Number.isInteger(val)
          ? val.toLocaleString()
          : val.toLocaleString(undefined, { maximumFractionDigits: 2 });
        return (
          <span className="normal-case">
            {prefix}
            {formatted}m
          </span>
        );
      };
      const items: InspectorSpecItem[] = [];
      const formattedDiff = formatCourseDifficulty(meta.difficulty);
      if (formattedDiff) {
        items.push({
          label: "Level",
          value: <span className="normal-case">{formattedDiff}</span>,
          hintTitle: STAT_DEFINITIONS.courseDifficulty.title,
          hint: STAT_DEFINITIONS.courseDifficulty.description,
        });
      }
      if (parsedCourseMetrics.parsedLength !== null) {
        items.push({
          label: "Length",
          value: formatMeters(parsedCourseMetrics.parsedLength),
          hintTitle: STAT_DEFINITIONS.courseLength.title,
          hint: STAT_DEFINITIONS.courseLength.description,
        });
      }
      if (parsedCourseMetrics.parsedElevation !== null) {
        items.push({
          label: parsedCourseMetrics.isSignedDelta ? "Elevation" : "Altitude",
          value: formatMeters(
            parsedCourseMetrics.parsedElevation,
            parsedCourseMetrics.hasExplicitPlus,
          ),
          hintTitle: parsedCourseMetrics.isSignedDelta
            ? STAT_DEFINITIONS.courseElevation.title
            : STAT_DEFINITIONS.courseAltitude.title,
          hint: parsedCourseMetrics.isSignedDelta
            ? STAT_DEFINITIONS.courseElevation.description
            : STAT_DEFINITIONS.courseAltitude.description,
        });
      }
      if (meta.checkpoints) {
        items.push({
          label: "Checkpoints",
          value: String(meta.checkpoints),
          hintTitle: STAT_DEFINITIONS.courseCheckpoints.title,
          hint: STAT_DEFINITIONS.courseCheckpoints.description,
        });
      }
      if (meta.type) {
        items.push({
          label: "Type",
          value: String(meta.type),
          hintTitle: STAT_DEFINITIONS.courseType.title,
          hint: STAT_DEFINITIONS.courseType.description,
        });
      }
      if (meta.startType) {
        items.push({
          label: "Start",
          value: String(meta.startType),
          hintTitle: STAT_DEFINITIONS.courseStart.title,
          hint: STAT_DEFINITIONS.courseStart.description,
        });
      }
      if (meta.shape) {
        items.push({
          label: "Shape",
          value: String(meta.shape),
          hintTitle: STAT_DEFINITIONS.courseShape.title,
          hint: STAT_DEFINITIONS.courseShape.description,
        });
      }
      if (parsedCourseMetrics.cleanDateSet) {
        items.push({
          label: "Date Set",
          value: parsedCourseMetrics.cleanDateSet,
          hintTitle: STAT_DEFINITIONS.courseDateSet.title,
          hint: STAT_DEFINITIONS.courseDateSet.description,
        });
      }
      if (meta.textures) {
        items.push({
          label: "Textures",
          value: String(meta.textures),
          fullWidth: true,
          hintTitle: STAT_DEFINITIONS.courseTextures.title,
          hint: STAT_DEFINITIONS.courseTextures.description,
        });
      }
      if (meta.interfaces) {
        items.push({
          label: "Interfaces",
          value: String(meta.interfaces),
          fullWidth: true,
          hintTitle: STAT_DEFINITIONS.courseInterfaces.title,
          hint: STAT_DEFINITIONS.courseInterfaces.description,
        });
      }
      if (destinationParam) {
        items.push({
          label: "Coordinates",
          fullWidth: true,
          value: (
            <div className="flex items-center justify-between gap-2 w-full">
              <span className="font-mono tabular-nums truncate">
                {destinationParam}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                {streetViewUrl && (
                  <a
                    href={streetViewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Open 360 degree Street View for ${cName}`}
                    title="Curb-level 360° Street View"
                    className={cn(
                      "min-h-[44px] sm:min-h-[32px] px-2.5 rounded-lg border text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500 shrink-0",
                      isDark
                        ? "bg-white/[0.04] border-white/10 text-zinc-300 hover:text-white hover:bg-white/[0.08]"
                        : "bg-black/[0.04] border-black/10 text-zinc-700 hover:text-zinc-950 hover:bg-black/[0.07]",
                    )}
                  >
                    <Eye size={11} className="text-orange-500" />
                    <span>360°</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={handleCopyGps}
                  aria-label="Copy course GPS coordinates"
                  className={cn(
                    "min-h-[44px] sm:min-h-[32px] px-2.5 rounded-lg border text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 shrink-0",
                    copiedGps
                      ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-500"
                      : isDark
                        ? "bg-white/[0.04] border-white/10 text-zinc-300 hover:text-white hover:bg-white/[0.08]"
                        : "bg-black/[0.04] border-black/10 text-zinc-700 hover:text-zinc-950 hover:bg-black/[0.07]",
                  )}
                >
                  {copiedGps ? (
                    <Check size={11} className="text-emerald-500" />
                  ) : (
                    <Copy size={11} />
                  )}
                  <span>{copiedGps ? "Copied" : "Copy GPS"}</span>
                </button>
              </div>
            </div>
          ),
        });
      }
      return items;
    }, [meta, parsedCourseMetrics, destinationParam, streetViewUrl, cName, handleCopyGps, copiedGps, isDark]);

    const directionsUrl = destinationParam
      ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destinationParam)}`
      : null;
    const rulesUrl = meta.demoVideo;
    const locationLabel = formatLocation(meta);

    const availableVideos = useMemo(() => {
      const items: Array<{
        id: string;
        tabLabel: string;
        title: string;
        nameLabel?: string;
        scoreLabel?: string;
        subtitle: string;
        caption: string;
        url: string;
        modalTitle: string;
      }> = [];
      const seenUrls = new Set<string>();
      const historyList = Array.isArray(courseRunsHistory[cName])
        ? courseRunsHistory[cName]
        : [];

      const resolveRunDateLabel = (
        rawDate: unknown,
        videoUrl: string,
        pKey?: string,
      ): string => {
        const directParsed = rawDate
          ? parseCalendarDate(rawDate as string | number | Date)
          : null;
        if (directParsed) return formatYYYYMMDD(directParsed);
        const matched = historyList.find(
          (h) =>
            (h.videoUrl && h.videoUrl.trim() === videoUrl) ||
            (pKey && h.pKey === pKey && h.date),
        );
        const matchedParsed = matched?.date
          ? parseCalendarDate(matched.date)
          : null;
        return matchedParsed ? formatYYYYMMDD(matchedParsed) : "";
      };

      if (isSafeHttpUrl(rulesUrl)) {
        const cleanUrl = rulesUrl!.trim();
        seenUrls.add(cleanUrl);
        const lengthPart = parsedCourseMetrics.parsedLength
          ? `${parsedCourseMetrics.parsedLength}m`
          : null;
        const cpPart = meta.checkpoints ? `${meta.checkpoints} CPs` : null;
        items.push({
          id: "rules",
          tabLabel: "Rules",
          title: "Course Rules & Checkpoints",
          subtitle: [lengthPart, cpPart, locationLabel || null]
            .filter(Boolean)
            .join(" · "),
          caption: "Course Rules & Checkpoints",
          url: cleanUrl,
          modalTitle: `${cName} · Course Rules`,
        });
      }

      const resolveShowcaseBadge = (
        runTime: number,
        pool: typeof nonInterimRecordsM,
      ): string => {
        const distinctFasterCount = new Set(
          pool
            .map((r) => Number(r.time))
            .filter((t) => t > 0 && t < runTime - 1e-6)
            .map((t) => t.toFixed(3)),
        ).size;
        const rank = distinctFasterCount + 1;
        if (rank === 1) return "🥇";
        if (rank === 2) return "🥈";
        if (rank === 3) return "🥉";
        return `#${rank}`;
      };

      const fastestMenWithVid = [...nonInterimRecordsM]
        .filter((r) => Number(r.time) > 0 && isSafeHttpUrl(r.videoUrl))
        .sort((a, b) => Number(a.time) - Number(b.time))[0];
      if (fastestMenWithVid?.videoUrl) {
        const cleanUrl = fastestMenWithVid.videoUrl.trim();
        if (!seenUrls.has(cleanUrl)) {
          seenUrls.add(cleanUrl);
          const holderName = resolveCanonicalAthleteName(
            fastestMenWithVid,
            "Men's Record",
          );
          const runTime = Number(fastestMenWithVid.time);
          const timeStr = runTime.toFixed(2);
          const badge = resolveShowcaseBadge(runTime, nonInterimRecordsM);
          const runDateStr = resolveRunDateLabel(
            fastestMenWithVid.date,
            cleanUrl,
            fastestMenWithVid.pKey,
          );
          items.push({
            id: "men-cr",
            tabLabel: `Men · ${timeStr} ${badge}`,
            title: `${holderName} · ${timeStr} ${badge}`,
            nameLabel: holderName,
            scoreLabel: `${timeStr} ${badge}`,
            subtitle: "",
            caption: [holderName, `${timeStr} ${badge}`, runDateStr || null]
              .filter(Boolean)
              .join(" · "),
            url: cleanUrl,
            modalTitle: `${holderName} · ${cName} (${timeStr} ${badge})`,
          });
        }
      }

      const fastestWomenWithVid = [...nonInterimRecordsF]
        .filter((r) => Number(r.time) > 0 && isSafeHttpUrl(r.videoUrl))
        .sort((a, b) => Number(a.time) - Number(b.time))[0];
      if (fastestWomenWithVid?.videoUrl) {
        const cleanUrl = fastestWomenWithVid.videoUrl.trim();
        if (!seenUrls.has(cleanUrl)) {
          seenUrls.add(cleanUrl);
          const holderName = resolveCanonicalAthleteName(
            fastestWomenWithVid,
            "Women's Record",
          );
          const runTime = Number(fastestWomenWithVid.time);
          const timeStr = runTime.toFixed(2);
          const badge = resolveShowcaseBadge(runTime, nonInterimRecordsF);
          const runDateStr = resolveRunDateLabel(
            fastestWomenWithVid.date,
            cleanUrl,
            fastestWomenWithVid.pKey,
          );
          items.push({
            id: "women-cr",
            tabLabel: `Women · ${timeStr} ${badge}`,
            title: `${holderName} · ${timeStr} ${badge}`,
            nameLabel: holderName,
            scoreLabel: `${timeStr} ${badge}`,
            subtitle: "",
            caption: [holderName, `${timeStr} ${badge}`, runDateStr || null]
              .filter(Boolean)
              .join(" · "),
            url: cleanUrl,
            modalTitle: `${holderName} · ${cName} (${timeStr} ${badge})`,
          });
        }
      }

      return items;
    }, [
      rulesUrl,
      parsedCourseMetrics.parsedLength,
      meta.checkpoints,
      locationLabel,
      cName,
      courseRunsHistory,
      nonInterimRecordsM,
      nonInterimRecordsF,
      resolveCanonicalAthleteName,
    ]);

    const courseVideoQueue = useMemo(() => {
      const seen = new Set<string>();
      const queue: Array<{ url: string; title: string }> = [];
      const pushClip = (rawUrl: string | null | undefined, title: string) => {
        if (!isSafeHttpUrl(rawUrl)) return;
        const cleanUrl = String(rawUrl).trim();
        if (!cleanUrl || seen.has(cleanUrl)) return;
        seen.add(cleanUrl);
        queue.push({ url: cleanUrl, title });
      };

      for (const vid of availableVideos) {
        pushClip(vid.url, vid.modalTitle);
      }

      const appendRecordList = (list: typeof sortedRecords) => {
        for (const rec of list) {
          if (!rec || rec.isInterim || !rec.videoUrl) continue;
          const athleteName = resolveCanonicalAthleteName(rec, "Run");
          const t = Number(rec.time);
          const title =
            Number.isFinite(t) && t > 0
              ? `${athleteName} · ${cName} (${t.toFixed(2)})`
              : `${athleteName} · ${cName}`;
          pushClip(rec.videoUrl, title);
        }
      };

      appendRecordList(sortedRecords);
      appendRecordList(division === "M" ? recordsF : recordsM);

      const historyList = Array.isArray(courseRunsHistory[cName])
        ? courseRunsHistory[cName]
        : [];
      for (const h of historyList) {
        if (!h?.videoUrl) continue;
        const athleteName = resolveCanonicalAthleteName(h, "Run");
        const t = Number(h.time);
        const title =
          Number.isFinite(t) && t > 0
            ? `${athleteName} · ${cName} (${t.toFixed(2)})`
            : `${athleteName} · ${cName}`;
        pushClip(h.videoUrl, title);
      }

      return queue;
    }, [
      availableVideos,
      sortedRecords,
      division,
      recordsF,
      recordsM,
      courseRunsHistory,
      cName,
      resolveCanonicalAthleteName,
    ]);

    const [selectedVideoId, setSelectedVideoId] = useState<string>("rules");
    const [failedVideoThumbs, setFailedVideoThumbs] = useState<Record<string, boolean>>({});
    const activeShowcaseVideo =
      availableVideos.find((v) => v.id === selectedVideoId) || availableVideos[0] || null;
    const rawVideoThumbUrl = activeShowcaseVideo
      ? resolveVideoThumbnailUrl(activeShowcaseVideo.url, "lg")
      : null;
    const safeCoverUrl = isSafeHttpUrl(meta.coverImage)
      ? String(meta.coverImage).trim()
      : null;
    const activeShowcaseThumbUrl =
      rawVideoThumbUrl && !failedVideoThumbs[rawVideoThumbUrl]
        ? rawVideoThumbUrl
        : safeCoverUrl && !failedVideoThumbs[safeCoverUrl]
          ? safeCoverUrl
          : null;

    const pinnedCourseStatus = useMemo(() => {
      if (!pinnedPlayerKey || isCourseHydrating) return null;
      const player = atMet[pinnedPlayerKey];
      if (!player) return null;
      const gender: "M" | "F" = player.gender === "F" ? "F" : "M";
      const genderRecords = (gender === "F" ? recordsF : recordsM).filter(
        (r) => !r.isInterim,
      );
      const match = genderRecords.find((r) => r.pKey === pinnedPlayerKey);
      const seasonPerfs =
        contentMode === "2026"
          ? dataContext.season26Perfs?.[pinnedPlayerKey] || []
          : atPerfs?.[pinnedPlayerKey] || [];
      const seasonBoards =
        contentMode === "2026"
          ? storeLbSeason26?.[gender]
          : dataContext.lbAT_Courses?.[gender];
      const season26PlayerLb = dataContext.lbSeason26 ?? dataContext.playerLB_2026;
      const coursesCountFallback =
        contentMode === "2026"
          ? season26PlayerLb?.[gender]?.[pinnedPlayerKey]?.courses
          : player.courses;
      const radar = computePinnedAthleteCourseRadar({
        player,
        performances: seasonPerfs,
        courseLeaderboards: seasonBoards,
        mode: contentMode,
        coursesCountFallback,
      });
      const boostTarget = radar.boostTargets[cName];

      const validTimes = genderRecords.map((r) => r.time).filter((t) => t > 0);
      const crTime = validTimes.length > 0 ? Math.min(...validTimes) : null;

      if (match) {
        const myTime = Number(match.time || 0);
        const myRank = Number(match.rank || 0);
        let nextRankTime: number | null = null;
        let nextRank: number | null = null;
        if (myRank > 1 && myTime > 0) {
          for (const r of genderRecords) {
            if (r.pKey !== pinnedPlayerKey && r.time > 0 && r.time < myTime) {
              if (nextRankTime === null || r.time > nextRankTime) {
                nextRankTime = r.time;
                nextRank = Number(r.rank || 0) || null;
              }
            }
          }
        }
        const resolvedCr = boostTarget?.crTime || crTime || 0;
        const myPts =
          Number(match.pts || 0) ||
          (resolvedCr > 0 && myTime > 0
            ? Math.min(100, (resolvedCr / myTime) * 100)
            : 0);
        let nextRankLqGain = 0;
        let isNextRankRealistic = false;
        if (nextRankTime !== null && myTime > 0 && resolvedCr > 0) {
          const nextRankPts = Math.min(100, (resolvedCr / nextRankTime) * 100);
          nextRankLqGain =
            radar.currentCourses > 0
              ? Math.max(0, (nextRankPts - myPts) / radar.currentCourses)
              : 0;
          isNextRankRealistic =
            nextRankTime >= myTime * (1 - MAX_REALISTIC_SESSION_SPEEDUP) - 1e-4 &&
            nextRankPts <= radar.personalCeilingPts + 0.5;
        }
        return {
          athleteName: player.name,
          cleared: true as const,
          rank: myRank,
          time: myTime,
          pts: myPts,
          boostTarget,
          nextRankTime,
          nextRank,
          nextRankLqGain,
          isNextRankRealistic,
        };
      }
      return {
        athleteName: player.name,
        cleared: false as const,
        remainingToQualify: radar.remainingToQualify,
        crTime,
      };
    }, [
      pinnedPlayerKey,
      isCourseHydrating,
      atMet,
      atPerfs,
      dataContext.season26Perfs,
      dataContext.lbAT_Courses,
      dataContext.lbSeason26,
      dataContext.playerLB_2026,
      storeLbSeason26,
      recordsM,
      recordsF,
      contentMode,
      cName,
    ]);

    const { receipts: localReceipts } = useLocalReceiptsSummary();
    const courseLocalReceiptStatus = useMemo(() => {
      if (!cName || localReceipts.length === 0) return null;
      const matching = localReceipts.find((r) =>
        matchesCourseReceipt(r, cName, dataContext.submissionStatuses),
      );
      if (!matching) return null;
      const pKey = normalizeName(matching.playerName);
      const history = courseRunsHistory?.[cName] || [];
      const lbM = dataContext.lbAT_Courses?.M?.[cName];
      const lbF = dataContext.lbAT_Courses?.F?.[cName];
      const verifiedByRecords =
        (matching.kind === "course" &&
          matching.courseRunMode === "demo" &&
          Boolean(cMet?.[cName])) ||
        history.some((h) => h.pKey === pKey) ||
        Boolean(lbM && lbM[pKey] !== undefined) ||
        Boolean(lbF && lbF[pKey] !== undefined);
      const resolved = resolveReceiptStatus(
        matching,
        dataContext.submissionStatuses,
        verifiedByRecords,
      );
      return {
        receipt: matching,
        ...resolved,
      };
    }, [
      cName,
      localReceipts,
      courseRunsHistory,
      dataContext.lbAT_Courses,
      dataContext.submissionStatuses,
      cMet,
    ]);

    const handleViewOnMap = () => {
      setMapFilterMode("all");
      setActiveCourseId(meta.name || course.name || cName);
      if (resolvedCoords) {
        setPendingMapFocus({ coords: resolvedCoords, zoom: 14.5 });
      }
      navigate("/courses");
    };

    const handleToggleSessionQueue = () => {
      const targetCourseName = meta.name || course.name || cName;
      if (isQueued) {
        toggleQueueCourse(targetCourseName);
        setQueueFeedback("removed");
      } else {
        const added = toggleQueueCourse(targetCourseName);
        setQueueFeedback(added ? "queued" : "full");
      }
      if (queueTimerRef.current !== null) {
        window.clearTimeout(queueTimerRef.current);
      }
      queueTimerRef.current = window.setTimeout(() => {
        setQueueFeedback(null);
        queueTimerRef.current = null;
      }, 2200);
    };

    const handleExportCourseStory = async () => {
      if (storyStatus === "busy") return;
      setStoryStatus("busy");
      try {
        const topM = [...recordsM]
          .filter((r) => !r.isInterim && Number(r.time) > 0)
          .sort((a, b) => Number(a.time) - Number(b.time))[0];
        const topF = [...recordsF]
          .filter((r) => !r.isInterim && Number(r.time) > 0)
          .sort((a, b) => Number(a.time) - Number(b.time))[0];

        const mensHolder = topM
          ? String(
              (topM.pKey && atMet[topM.pKey]?.name) ||
                topM.name ||
                topM.athlete ||
                "",
            ).trim() || undefined
          : undefined;
        const womensHolder = topF
          ? String(
              (topF.pKey && atMet[topF.pKey]?.name) ||
                topF.name ||
                topF.athlete ||
                "",
            ).trim() || undefined
          : undefined;

        const activeSource = division === "F" ? recordsF : recordsM;
        const topLeaders = [...activeSource]
          .filter((r) => !r.isInterim && Number(r.time) > 0)
          .sort((a, b) => Number(a.time) - Number(b.time))
          .slice(0, 4)
          .map((rec, idx) => {
            const athleteProfile = rec.pKey ? atMet[rec.pKey] : undefined;
            return {
              athleteName: String(
                athleteProfile?.name || rec.name || rec.athlete || "Player",
              ),
              flags: athleteProfile ? getCombinedFlags(athleteProfile) : "",
              timeSec: Number(rec.time || 0),
              lq: Number(rec.pts || 0),
              rank: Number(rec.rank || idx + 1),
              division,
            };
          });

        const totalRuns =
          contentMode === "2026"
            ? recordsM.filter((r) => !r.isInterim).length +
              recordsF.filter((r) => !r.isInterim).length
            : Number(
                meta.totalAllTimeRuns ||
                  meta.totalRuns ||
                  allCourseRuns.length ||
                  activeTotalPlayers,
              );

        const setterRaw = Array.isArray(meta.leadSetters)
          ? meta.leadSetters.join(", ")
          : String(meta.leadSetters || meta.setter || "").trim();

        const outcome = await shareOrDownloadCourseStoryCard({
          course: { ...course, ...meta, name: meta.name || course.name || cName },
          mode: contentMode,
          division,
          mensRecordSec: activeCrTimeM,
          mensHolder,
          womensRecordSec: activeCrTimeF,
          womensHolder,
          totalPlayers: activeTotalPlayers,
          totalRuns,
          setterLabel: setterRaw || undefined,
          topLeaders,
        });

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

    const handleOpenSubmit = () => {
      openSubmitModal({
        courseName: meta.name || course.name || cName,
        location: locationLabel || undefined,
      });
    };

    const exportStoryRef = useRef(handleExportCourseStory);
    exportStoryRef.current = handleExportCourseStory;

    useEffect(() => {
      if (!setModalStoryAction) return;
      setModalStoryAction({
        label: "9:16 Course Story",
        status: storyStatus,
        onTrigger: () => {
          void exportStoryRef.current();
        },
      });
      return () => setModalStoryAction(null);
    }, [setModalStoryAction, storyStatus]);

    const hasPaidSponsor = Boolean(meta.sponsorName);
    const activeToastText =
      queueFeedback === "queued"
        ? "Added to Queue"
        : queueFeedback === "removed"
          ? "Removed from Queue"
          : queueFeedback === "full"
            ? `Queue Full (${MAX_SESSION_QUEUE_COURSES}/${MAX_SESSION_QUEUE_COURSES})`
            : challengeCopied
              ? "Challenge Link Copied"
              : null;

    const challengeSource = useMemo(() => {
      if (pinnedCourseStatus?.cleared && pinnedCourseStatus.time > 0) {
        const player = pinnedPlayerKey ? atMet[pinnedPlayerKey] : undefined;
        return {
          challengerName: pinnedCourseStatus.athleteName,
          timeSec: pinnedCourseStatus.time,
          division: (player?.gender === "F" ? "F" : "M") as "M" | "F",
          isOwnPr: true,
        };
      }
      const activeRecs = globalGen === "F" ? recordsF : recordsM;
      const topRec = [...activeRecs]
        .filter((r) => !r.isInterim && Number(r.time) > 0)
        .sort((a, b) => Number(a.time) - Number(b.time))[0];
      if (!topRec) return null;
      const holderName = resolveCanonicalAthleteName(topRec, "CR");
      return {
        challengerName: holderName,
        timeSec: Number(topRec.time),
        division: globalGen as "M" | "F",
        isOwnPr: false,
      };
    }, [
      pinnedCourseStatus,
      pinnedPlayerKey,
      atMet,
      globalGen,
      recordsM,
      recordsF,
      resolveCanonicalAthleteName,
    ]);

    const handleShareChallengeLink = async () => {
      if (!challengeSource) return;
      const origin =
        typeof window !== "undefined" && window.location?.origin
          ? window.location.origin
          : "https://apexspeedrun.com";
      const displayName = meta.name || course.name || cName;
      const url = buildCourseChallengeUrl(origin, displayName, {
        challengerName: challengeSource.challengerName,
        timeSec: challengeSource.timeSec,
        division: challengeSource.division,
      });
      const text = challengeSource.isOwnPr
        ? `Beat my ${challengeSource.timeSec.toFixed(2)} on ${displayName} — APEX SPEED RUN`
        : `Beat ${challengeSource.challengerName}'s ${challengeSource.timeSec.toFixed(2)} on ${displayName} — APEX SPEED RUN`;

      if (
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function"
      ) {
        try {
          await navigator.share({
            title: `${displayName} Challenge — APEX SPEED RUN`,
            text,
            url,
          });
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") return;
        }
      }
      const ok = await copyTextWithFallback(url, { syncFirst: true });
      if (ok) {
        setChallengeCopied(true);
        if (challengeTimerRef.current !== null) {
          window.clearTimeout(challengeTimerRef.current);
        }
        challengeTimerRef.current = window.setTimeout(() => {
          setChallengeCopied(false);
          challengeTimerRef.current = null;
        }, 2200);
      }
    };

    const headerUtilityActions = (
      <div className="flex items-center gap-0.5 shrink-0 relative">
        {activeToastText && (
          <div className="absolute -bottom-9 right-0 px-2.5 py-1 bg-orange-600 text-white text-[10px] font-black uppercase tracking-widest rounded-lg shadow-xl pointer-events-none whitespace-nowrap z-50">
            {activeToastText}
          </div>
        )}
        {challengeSource && (
          <button
            type="button"
            onClick={() => {
              void handleShareChallengeLink();
            }}
            aria-label={`Send a ${challengeSource.timeSec.toFixed(2)} challenge link for ${meta.name || course.name || cName}`}
            title={
              challengeSource.isOwnPr
                ? `Challenge a friend to beat your ${challengeSource.timeSec.toFixed(2)}`
                : `Share ${challengeSource.timeSec.toFixed(2)} course challenge link`
            }
            className={cn(
              "p-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl active:scale-95 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
              challengeCopied
                ? "text-emerald-500 bg-emerald-500/12"
                : isDark
                  ? "text-zinc-400 hover:text-orange-400 hover:bg-zinc-800/40"
                  : "text-zinc-500 hover:text-orange-600 hover:bg-zinc-100",
            )}
          >
            {challengeCopied ? (
              <Check size={18} strokeWidth={2.5} />
            ) : (
              <Swords size={18} strokeWidth={2.25} />
            )}
          </button>
        )}
        <button
          type="button"
          aria-pressed={isQueued}
          onClick={handleToggleSessionQueue}
          aria-label={
            isQueued
              ? "Remove course from session queue"
              : "Add course to session queue"
          }
          title={
            isQueued
              ? "Queued in your outdoor session (click to remove)"
              : "Bookmark into today's session queue"
          }
          className={cn(
            "p-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl active:scale-95 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
            isQueued
              ? "text-orange-500 bg-orange-500/12"
              : isDark
                ? "text-zinc-400 hover:text-white hover:bg-zinc-800/40"
                : "text-zinc-500 hover:text-black hover:bg-zinc-100",
          )}
        >
          <Bookmark
            size={18}
            strokeWidth={2.5}
            className={cn(isQueued && "fill-current")}
          />
        </button>
      </div>
    );

    const showStandaloneRulesBtn = Boolean(rulesUrl && !activeShowcaseVideo);
    const actionCount =
      1 + (showStandaloneRulesBtn ? 1 : 0) + (directionsUrl ? 1 : 0);
    const courseDisplayName = meta.name || course.name || cName;
    const courseSlug = createSlug(courseDisplayName);
    const cleanCourseNotes =
      typeof (meta as Record<string, unknown>).notes === "string"
        ? String((meta as Record<string, unknown>).notes).trim()
        : "";

    const formatCompactMeters = (val: number, preservePlus = false) => {
      const prefix = preservePlus && val > 0 ? "+" : "";
      const formatted = Number.isInteger(val)
        ? val.toLocaleString()
        : val.toLocaleString(undefined, { maximumFractionDigits: 2 });
      return `${prefix}${formatted}m`;
    };

    const handleFilterMapByDifficultyTier = (tierId: CourseRatingTierId) => {
      setMapFilterMode("all");
      navigate(`/courses?diff=${encodeURIComponent(tierId)}`);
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
          title={
            <span className="flex items-center gap-2">
              <span className="shrink-0 leading-none">{getCombinedFlags(meta)}</span>
              <span>{cName}</span>
            </span>
          }
          subtitle={
            <div className="flex items-center justify-between gap-2 w-full min-w-0">
              {resolvedCoords ? (
                <button
                  type="button"
                  onClick={handleViewOnMap}
                  aria-label={`View ${cName} on Course Map`}
                  title="View course on Map"
                  className={cn(
                    "group relative inline-flex items-center gap-1.5 py-0.5 text-left text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-md min-w-0 after:content-[''] after:absolute after:-inset-y-2.5 after:-inset-x-1",
                    isDark
                      ? "text-zinc-400 hover:text-white"
                      : "text-zinc-500 hover:text-zinc-950",
                  )}
                >
                  <MapPin
                    size={12}
                    className={cn(
                      "shrink-0 opacity-80 group-hover:text-orange-500 transition-colors",
                      isDark ? "text-zinc-400" : "text-zinc-500",
                    )}
                  />
                  <span className="truncate group-hover:underline underline-offset-4">
                    {locationLabel}
                  </span>
                  {distanceFromUserKm !== null && (
                    <>
                      <span aria-hidden="true" className="opacity-40 shrink-0">
                        ·
                      </span>
                      <span className="font-mono tabular-nums shrink-0 text-orange-500">
                        {distanceFromUserKm.toFixed(2)} km
                      </span>
                    </>
                  )}
                  <ArrowUpRight
                    size={12}
                    className="shrink-0 opacity-50 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-[opacity,transform] duration-150"
                  />
                </button>
              ) : (
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-500 min-w-0">
                  <MapPin size={12} className="shrink-0 opacity-75" />
                  <span className="truncate">{locationLabel}</span>
                </div>
              )}

              {!headerActionsSlot && headerUtilityActions}
            </div>
          }
          extra={
            <div className="flex flex-col gap-3">
              {/* 1. Hero 16:9 Video Stage immediately below Course Name & Location */}
              {activeShowcaseVideo && (
                <div className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const qIdx = courseVideoQueue.findIndex(
                        (v) => v.url === activeShowcaseVideo.url,
                      );
                      setPlayingVideoUrl(
                        activeShowcaseVideo.url,
                        activeShowcaseVideo.modalTitle,
                        courseVideoQueue,
                        qIdx >= 0 ? qIdx : 0,
                      );
                    }}
                    aria-label={`Play ${activeShowcaseVideo.title}`}
                    className={cn(
                      "group/vid relative w-full aspect-video rounded-xl overflow-hidden bg-zinc-950 border flex items-center justify-center cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                      isDark ? "border-white/[0.08]" : "border-black/[0.1]",
                    )}
                  >
                    {activeShowcaseThumbUrl ? (
                      <img
                        src={activeShowcaseThumbUrl}
                        alt={`${cName} — ${activeShowcaseVideo.title}`}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        onError={() =>
                          setFailedVideoThumbs((prev) => ({
                            ...prev,
                            [activeShowcaseThumbUrl]: true,
                          }))
                        }
                        className="absolute inset-0 w-full h-full object-cover transition-transform duration-300 group-hover/vid:scale-[1.02]"
                      />
                    ) : (
                      <div
                        aria-hidden="true"
                        className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(249,115,22,0.22),rgba(9,9,11,0.96))]"
                      />
                    )}
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-black/25 group-hover/vid:bg-black/15 transition-colors"
                    />
                    <span
                      aria-hidden="true"
                      className="relative z-10 w-14 h-14 rounded-full bg-black/70 group-hover/vid:bg-orange-600 border border-white/25 flex items-center justify-center text-white shadow-2xl transition-[background-color,border-color,transform] duration-150 transform-gpu backface-hidden group-hover/vid:scale-105 group-active/vid:scale-95"
                    >
                      <Play size={22} className="fill-current ml-0.5" />
                    </span>
                  </button>

                  {activeShowcaseVideo.caption && (
                    <div className="text-[10px] font-mono font-bold uppercase tracking-wider opacity-70 truncate px-0.5 tabular-nums">
                      {activeShowcaseVideo.caption}
                    </div>
                  )}

                  {availableVideos.length > 1 && (
                    <div
                      role="tablist"
                      aria-label="Course video source"
                      className={cn(
                        "flex items-center rounded-xl p-0.5 border overflow-x-auto overflow-y-hidden overscroll-x-contain no-scrollbar",
                        isDark
                          ? "bg-zinc-900 border-white/[0.08]"
                          : "bg-zinc-100 border-black/[0.08]",
                      )}
                    >
                      {availableVideos.map((vid) => {
                        const isSelected = vid.id === activeShowcaseVideo.id;
                        return (
                          <button
                            key={vid.id}
                            type="button"
                            role="tab"
                            aria-selected={isSelected}
                            onClick={() => setSelectedVideoId(vid.id)}
                            className={cn(
                              "flex-1 px-2.5 min-h-[44px] sm:min-h-[30px] rounded-[9px] text-[10px] font-black uppercase tracking-wider whitespace-nowrap shrink-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                              isSelected
                                ? isDark
                                  ? "bg-orange-500/20 text-orange-200 ring-1 ring-inset ring-orange-500/40"
                                  : "bg-orange-500/12 text-orange-800 ring-1 ring-inset ring-orange-500/30"
                                : isDark
                                  ? "text-zinc-400 hover:text-white"
                                  : "text-zinc-600 hover:text-zinc-950",
                            )}
                          >
                            {vid.tabLabel}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* 2. Primary Action Row (Submit + Map + optional unstaged Rules) */}
              <div
                className={cn(
                  "grid gap-2",
                  actionCount === 3
                    ? "grid-cols-3"
                    : actionCount === 2
                      ? "grid-cols-2"
                      : "grid-cols-1",
                )}
              >
                <button
                  type="button"
                  onClick={handleOpenSubmit}
                  className="min-h-[44px] px-3 rounded-xl bg-orange-600 hover:bg-orange-500 active:scale-[0.98] text-white text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-1 whitespace-nowrap"
                >
                  <Plus size={14} strokeWidth={2.5} className="shrink-0" />
                  <span>Submit</span>
                </button>

                {showStandaloneRulesBtn && rulesUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      const cleanRules = rulesUrl.trim();
                      const qIdx = courseVideoQueue.findIndex(
                        (v) => v.url === cleanRules,
                      );
                      setPlayingVideoUrl(
                        cleanRules,
                        `${cName} · Course Rules`,
                        courseVideoQueue,
                        qIdx >= 0 ? qIdx : 0,
                      );
                    }}
                    className={cn(
                      "min-h-[44px] px-3 rounded-xl border text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors active:scale-[0.98] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
                      isDark
                        ? "bg-zinc-900/90 border-white/12 text-zinc-100 hover:bg-zinc-800"
                        : "bg-zinc-100 border-black/10 text-zinc-900 hover:bg-zinc-200",
                    )}
                  >
                    <Play size={14} strokeWidth={2.5} className="shrink-0" />
                    <span>Rules</span>
                  </button>
                )}

                {directionsUrl && (
                  <a
                    href={directionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Open ${cName} in Google Maps`}
                    className={cn(
                      "min-h-[44px] px-3 rounded-xl border text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors active:scale-[0.98] outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
                      isDark
                        ? "bg-zinc-900/90 border-white/12 text-zinc-100 hover:bg-zinc-800"
                        : "bg-zinc-100 border-black/10 text-zinc-900 hover:bg-zinc-200",
                    )}
                  >
                    <MapPin size={14} strokeWidth={2.5} className="shrink-0" />
                    <span>Map</span>
                  </a>
                )}
              </div>

              {/* 3. Above-the-Fold 4-Cell Course DNA Strip (mirrors Apex Skill Run) */}
              <CompactKpiStrip
                theme={theme}
                statContext="course"
                items={[
                  {
                    label: "LEVEL",
                    value:
                      parsedCourseMetrics.courseLvl > 0 ? (
                        <span className="inline-flex items-baseline gap-1">
                          <span>{parsedCourseMetrics.courseLvl}</span>
                          <span className="text-[10px] font-mono font-extrabold tracking-wider opacity-90">
                            {parsedCourseMetrics.courseTier.tierName}
                          </span>
                        </span>
                      ) : (
                        "-"
                      ),
                    accentClass:
                      parsedCourseMetrics.courseLvl > 0
                        ? isDark
                          ? parsedCourseMetrics.courseTier.textDarkCls
                          : parsedCourseMetrics.courseTier.textLightCls
                        : undefined,
                    onClick:
                      parsedCourseMetrics.courseLvl > 0
                        ? () =>
                            handleFilterMapByDifficultyTier(
                              parsedCourseMetrics.courseTier.id,
                            )
                        : undefined,
                    hintTitle: STAT_DEFINITIONS.courseDifficulty.title,
                    hint: STAT_DEFINITIONS.courseDifficulty.description,
                  },
                  {
                    label: "LENGTH",
                    value:
                      parsedCourseMetrics.parsedLength !== null
                        ? formatCompactMeters(parsedCourseMetrics.parsedLength)
                        : "-",
                    hintTitle: STAT_DEFINITIONS.courseLength.title,
                    hint: STAT_DEFINITIONS.courseLength.description,
                  },
                  {
                    label: parsedCourseMetrics.isSignedDelta
                      ? "ELEV"
                      : parsedCourseMetrics.parsedElevation !== null
                        ? "ALT"
                        : "ELEV",
                    value:
                      parsedCourseMetrics.parsedElevation !== null
                        ? formatCompactMeters(
                            parsedCourseMetrics.parsedElevation,
                            parsedCourseMetrics.hasExplicitPlus,
                          )
                        : "-",
                    hintTitle: parsedCourseMetrics.isSignedDelta
                      ? STAT_DEFINITIONS.courseElevation.title
                      : parsedCourseMetrics.parsedElevation !== null
                        ? STAT_DEFINITIONS.courseAltitude.title
                        : STAT_DEFINITIONS.courseElevation.title,
                    hint: parsedCourseMetrics.isSignedDelta
                      ? STAT_DEFINITIONS.courseElevation.description
                      : parsedCourseMetrics.parsedElevation !== null
                        ? STAT_DEFINITIONS.courseAltitude.description
                        : STAT_DEFINITIONS.courseElevation.description,
                  },
                  {
                    label: "RUNS",
                    value: activeTotalRuns,
                    hintTitle: STAT_DEFINITIONS.verifiedRuns.title,
                    hint: `${activeTotalRuns} verified runs across ${activeTotalPlayers} players (${contentMode === "2026" ? `${ACTIVE_SEASON_LABEL} season` : "All-Time"}).`,
                  },
                ]}
              />
            </div>
          }
        />

        {/* Flush Contextual Hairline Banners (Challenge, Sponsor, Bounty, Pinned Status, Local Receipt) */}
        {activeIncomingChallenge && (
          <div
            role="region"
            aria-label="Course time challenge"
            className={cn(
              "px-4 py-2.5 border-b flex items-center justify-between gap-2.5",
              isDark
                ? "bg-orange-500/[0.11] border-orange-500/35"
                : "bg-orange-50 border-orange-500/35",
            )}
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-orange-500/20 text-orange-500 flex items-center justify-center shrink-0">
                <Swords size={14} strokeWidth={2.5} />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-mono font-black uppercase tracking-widest text-orange-500">
                  Challenge
                </div>
                <div className="text-xs font-black tracking-tight truncate tabular-nums">
                  {activeIncomingChallenge.challengerName} ran{" "}
                  <span className="font-mono text-orange-500">
                    {activeIncomingChallenge.timeSec.toFixed(2)}
                  </span>{" "}
                  — beat it.
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleOpenSubmit}
                className="min-h-[38px] sm:min-h-[34px] px-2.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-400 whitespace-nowrap"
              >
                <Plus size={12} strokeWidth={2.5} />
                <span>Log Time</span>
              </button>
              <button
                type="button"
                onClick={() => setDismissedChallengeKey(incomingChallengeKey)}
                aria-label="Dismiss challenge banner"
                className={cn(
                  "min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isDark
                    ? "text-zinc-400 hover:text-white hover:bg-white/10"
                    : "text-zinc-500 hover:text-black hover:bg-black/5",
                )}
              >
                <X size={13} />
              </button>
            </div>
          </div>
        )}

        {hasPaidSponsor && (
          <ASRPatronPill course={meta} theme={theme} isBanner={true} />
        )}

        {meta.bountyAmount && (
          <div
            className={cn(
              "px-4 py-2 border-b flex items-center justify-between gap-3",
              isDark
                ? "bg-amber-500/[0.08] border-amber-500/25"
                : "bg-amber-50 border-amber-500/30",
            )}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
                <Banknote size={14} strokeWidth={2.5} />
              </div>
              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                <span className="text-[10px] font-black uppercase tracking-wider text-amber-500 shrink-0">
                  Active Bounty
                </span>
                <span className="text-xs font-black tracking-tight tabular-nums theme-text-base truncate">
                  {meta.bountyAmount}
                </span>
              </div>
            </div>
            {safeBountyUrl && (
              <a
                href={safeBountyUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() =>
                  trackEvent("outbound_click", {
                    link_url: safeBountyUrl,
                    link_type: "bounty_pool",
                  })
                }
                className="min-h-[44px] sm:min-h-[36px] px-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-amber-400 shrink-0"
              >
                <span>Bounty Pool</span>
                <ArrowUpRight size={12} strokeWidth={2.5} />
              </a>
            )}
          </div>
        )}

        {pinnedCourseStatus && (
          <div
            className={cn(
              "px-4 py-2.5 border-b flex items-center justify-between gap-2 text-[11px]",
              pinnedCourseStatus.cleared
                ? pinnedCourseStatus.boostTarget
                  ? isDark
                    ? "bg-amber-500/[0.08] border-amber-500/25"
                    : "bg-amber-50 border-amber-200"
                  : isDark
                    ? "bg-emerald-500/[0.08] border-emerald-500/25"
                    : "bg-emerald-50 border-emerald-200"
                : isDark
                  ? "bg-white/[0.02] border-white/[0.06]"
                  : "bg-black/[0.02] border-black/[0.06]",
            )}
          >
            <div className="flex items-center gap-2 min-w-0">
              {pinnedCourseStatus.cleared && pinnedCourseStatus.boostTarget ? (
                <TrendingUp size={13} className="text-amber-500 shrink-0" />
              ) : (
                <Pin
                  size={12}
                  className={cn(
                    "shrink-0",
                    pinnedCourseStatus.cleared
                      ? "text-emerald-500 fill-emerald-500"
                      : "text-orange-500 fill-orange-500",
                  )}
                />
              )}
              <div className="flex items-center gap-1.5 min-w-0 font-black uppercase tracking-tight">
                <span className="truncate">{pinnedCourseStatus.athleteName}</span>
                <span aria-hidden="true" className="opacity-40 shrink-0">·</span>
                {pinnedCourseStatus.cleared ? (
                  <span className="font-mono tabular-nums text-emerald-500 shrink-0 whitespace-nowrap">
                    {pinnedCourseStatus.rank === 1
                      ? `🥇 ${pinnedCourseStatus.time.toFixed(2)}`
                      : `#${pinnedCourseStatus.rank} · ${pinnedCourseStatus.time.toFixed(2)} · ${pinnedCourseStatus.pts.toFixed(2)} LQ`}
                  </span>
                ) : (
                  <span className="text-orange-500 shrink-0 whitespace-nowrap">Unrun</span>
                )}
              </div>
            </div>
            {pinnedCourseStatus.cleared && pinnedCourseStatus.boostTarget ? (
              <span className="font-mono text-[10px] font-black uppercase text-amber-500 tabular-nums shrink-0 whitespace-nowrap">
                {pinnedCourseStatus.nextRankTime &&
                pinnedCourseStatus.isNextRankRealistic &&
                pinnedCourseStatus.nextRankLqGain > 0.004
                  ? `Beat ${pinnedCourseStatus.nextRankTime.toFixed(2)} · +${pinnedCourseStatus.nextRankLqGain.toFixed(2)} LQ`
                  : pinnedCourseStatus.boostTarget.realisticBasis === "cap10"
                    ? `Trim 10% (${pinnedCourseStatus.boostTarget.realisticTargetTime.toFixed(2)}) · +${pinnedCourseStatus.boostTarget.realisticLqGain.toFixed(2)} LQ`
                    : pinnedCourseStatus.boostTarget.realisticBasis === "cr"
                      ? `CR ${pinnedCourseStatus.boostTarget.realisticTargetTime.toFixed(2)} · +${pinnedCourseStatus.boostTarget.realisticLqGain.toFixed(2)} LQ`
                      : `Avg ${pinnedCourseStatus.boostTarget.realisticTargetTime.toFixed(2)} · +${pinnedCourseStatus.boostTarget.realisticLqGain.toFixed(2)} LQ`}
              </span>
            ) : pinnedCourseStatus.cleared && pinnedCourseStatus.nextRankTime ? (
              <span className="font-mono text-[10px] font-bold uppercase opacity-75 tabular-nums shrink-0 whitespace-nowrap">
                Beat {pinnedCourseStatus.nextRankTime.toFixed(2)}
                {pinnedCourseStatus.nextRank ? ` (#${pinnedCourseStatus.nextRank})` : ""}
              </span>
            ) : !pinnedCourseStatus.cleared && pinnedCourseStatus.crTime ? (
              <span className="font-mono text-[10px] font-bold uppercase opacity-60 tabular-nums shrink-0 whitespace-nowrap">
                🥇 {pinnedCourseStatus.crTime.toFixed(2)}
              </span>
            ) : null}
          </div>
        )}

        {courseLocalReceiptStatus && (
          <button
            type="button"
            onClick={() => openSubmitModal({ showReceipts: true })}
            className={cn(
              "w-full px-4 py-2.5 border-b flex items-center justify-between gap-2 text-left text-[11px] cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
              courseLocalReceiptStatus.state === "rejected"
                ? isDark
                  ? "bg-rose-500/[0.09] border-rose-500/30 text-rose-200 hover:bg-rose-500/[0.14]"
                  : "bg-rose-50 border-rose-200 text-rose-900 hover:bg-rose-100/70"
                : courseLocalReceiptStatus.state === "approved"
                  ? isDark
                    ? "bg-emerald-500/[0.08] border-emerald-500/25 text-emerald-200 hover:bg-emerald-500/[0.13]"
                    : "bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100/70"
                  : isDark
                    ? "bg-amber-500/[0.08] border-amber-500/25 text-amber-200 hover:bg-amber-500/[0.13]"
                    : "bg-amber-50 border-amber-200 text-amber-950 hover:bg-amber-100/70",
            )}
          >
            <div className="flex items-center gap-2 min-w-0">
              {courseLocalReceiptStatus.state === "rejected" ? (
                <XCircle size={13} className="text-rose-500 shrink-0" />
              ) : courseLocalReceiptStatus.state === "approved" ? (
                <CheckCircle2 size={13} className="text-emerald-500 shrink-0" />
              ) : (
                <Clock size={13} className="text-amber-500 shrink-0" />
              )}
              <span className="font-black uppercase tracking-tight truncate">
                {courseLocalReceiptStatus.state === "rejected"
                  ? `Needs Fix · ${courseLocalReceiptStatus.receipt.runId}`
                  : courseLocalReceiptStatus.state === "approved"
                    ? `Verified Live · ${courseLocalReceiptStatus.receipt.runId}`
                    : `Pending Audit · ${courseLocalReceiptStatus.receipt.runId}`}
              </span>
            </div>
            <span className="font-mono text-[10px] font-black uppercase tracking-wider shrink-0 tabular-nums inline-flex items-center gap-1">
              <span>
                {typeof (
                  courseLocalReceiptStatus.timeSec ??
                  courseLocalReceiptStatus.receipt.runTimeSec
                ) === "number" &&
                Number(
                  courseLocalReceiptStatus.timeSec ??
                    courseLocalReceiptStatus.receipt.runTimeSec,
                ) > 0
                  ? Number(
                      courseLocalReceiptStatus.timeSec ??
                        courseLocalReceiptStatus.receipt.runTimeSec,
                    ).toFixed(2)
                  : "Inspect"}
              </span>
              <ArrowRight size={11} strokeWidth={2.5} className="shrink-0" />
            </span>
          </button>
        )}

        {/* Single Full-Width Sticky Primary Tab Bar */}
        <div
          ref={stickyTabBarRef}
          className={cn(
            "flex items-center justify-center border-b sticky -top-px z-30 transition-colors py-2 px-4",
            isDark
              ? "border-white/[0.08] bg-[#030303]"
              : "border-black/[0.08] bg-white",
          )}
        >
          <InspectorSegmentedControl<"leaderboard" | "info">
            options={[
              { label: "LEADERBOARDS", value: "leaderboard" },
              { label: "INFO", value: "info" },
            ]}
            value={uiTab}
            onChange={(t) => handleTabSelect(t)}
            theme={theme}
            fullWidth
            roleVariant="tablist"
            ariaLabel="Course sections"
          />
        </div>

        <div
          className={cn(
            "flex flex-col flex-1 transition-colors",
            isDark ? "bg-[#030303]" : "bg-white",
          )}
        >
          {contentTab === "leaderboard" && (
            <InspectorTabContainer tight>
              {(scoutingMetaParts.length > 0 || cleanCourseNotes) && (
                <div
                  className={cn(
                    "pb-2.5 border-b flex flex-col gap-1.5",
                    isDark ? "border-white/[0.07]" : "border-black/[0.07]",
                  )}
                >
                  {scoutingMetaParts.length > 0 && (
                    <p className="text-[11px] font-mono font-bold uppercase tracking-wider opacity-70 min-w-0 truncate">
                      {scoutingMetaParts.join(" · ")}
                    </p>
                  )}
                  {cleanCourseNotes && (
                    <p
                      className={cn(
                        "text-xs leading-relaxed line-clamp-2",
                        isDark ? "text-zinc-300" : "text-zinc-700",
                      )}
                    >
                      {cleanCourseNotes}
                    </p>
                  )}
                </div>
              )}

              {/* Single-Row Season, Division, Time Simulator & Sort Sub-Toolbar */}
              <div
                ref={leaderboardToolbarRef}
                className="flex items-center justify-between gap-1.5 w-full"
              >
                <div className="flex items-center gap-1.5 shrink-0">
                  <SeasonSegmentedControl
                    ariaLabel="Season"
                    theme={theme}
                    value={uiMode}
                    onChange={handleModeSelect}
                  />

                  <DivisionSegmentedControl
                    ariaLabel="Division"
                    theme={theme}
                    value={division}
                    onChange={(next) => handleDivisionSelect(next)}
                  />
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {(crTimeM > 0 || crTimeF > 0) && (
                    <button
                      type="button"
                      aria-expanded={showTimeSimulator}
                      aria-label={
                        showTimeSimulator
                          ? "Close Stat Simulator"
                          : "Test a time in Stat Simulator"
                      }
                      title="Test a Time · Stat Simulator"
                      onClick={() => {
                        setShowTimeSimulator((prev) => {
                          const next = !prev;
                          if (next) {
                            requestAnimationFrame(() =>
                              scrollToolbarIntoView(leaderboardToolbarRef.current),
                            );
                          }
                          return next;
                        });
                      }}
                      className={cn(
                        "h-[44px] sm:h-[36px] min-w-[44px] sm:min-w-[36px] px-2.5 rounded-xl border text-[10px] font-display font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
                        showTimeSimulator
                          ? "bg-orange-600 border-orange-500 text-white"
                          : isDark
                            ? "bg-zinc-900/80 border-white/10 text-zinc-300 hover:text-white"
                            : "bg-zinc-100/90 border-black/10 text-zinc-700 hover:text-black",
                      )}
                    >
                      <SlidersHorizontal
                        size={13}
                        strokeWidth={2.5}
                        className="shrink-0"
                      />
                    </button>
                  )}

                  <InspectorSortMenu
                    ariaLabel="Sort course runs"
                    theme={theme}
                    value={sortCategory}
                    direction={sortDirection}
                    options={[
                      { value: "points", label: "LQ", desc: "Locomotive Quotient" },
                      { value: "date", label: "Date", desc: "Most recent verified" },
                      { value: "time", label: "Time", desc: "Fastest clock time" },
                      { value: "player", label: "Player", desc: "Alphabetical" },
                    ]}
                    onSelect={(next) => {
                      const nextDir =
                        next === "time" || next === "player" ? "asc" : "desc";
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

              {showTimeSimulator && (crTimeM > 0 || crTimeF > 0) && (
                <ASRTimeSimulator
                  theme={theme}
                  courseRecordM={crTimeM}
                  courseRecordF={crTimeF}
                  recordsM={nonInterimRecordsM}
                  recordsF={nonInterimRecordsF}
                  dataContext={dataContext}
                  cName={cName}
                  activeDivision={division}
                  contentMode={contentMode}
                  defaultOpen
                  onClose={() => setShowTimeSimulator(false)}
                />
              )}

              {sortedRecords.length > 0 ? (
                <ASRRankList
                  athletes={sortedRecords}
                  dataContext={dataContext}
                  onEntityClick={onEntityClick}
                  entityType="player"
                  showDateSubtitle={true}
                  rowVariant="hairline"
                  strictRunVideo={true}
                  videoQueueOverride={courseVideoQueue}
                />
              ) : isCourseHydrating ? (
                <div
                  className={cn(
                    "rounded-2xl border overflow-hidden divide-y",
                    isDark
                      ? "bg-zinc-950/70 border-white/[0.08] divide-white/[0.06]"
                      : "bg-zinc-50 border-black/[0.08] divide-black/[0.06]",
                  )}
                  aria-label="Loading course leaderboard"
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
                              "h-3.5 w-32 rounded",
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
              ) : (
                <ASREmptyState
                  theme={theme}
                  title={
                    contentMode === "2026"
                      ? `NO ${ACTIVE_SEASON_LABEL} ${division === "M" ? "MEN'S" : "WOMEN'S"} RUNS YET`
                      : `NO ${division === "M" ? "MEN'S" : "WOMEN'S"} RUNS YET`
                  }
                  message="Clock is open. Set the benchmark on this course."
                  action={
                    <button
                      type="button"
                      onClick={handleOpenSubmit}
                      className="min-h-[44px] px-4 rounded-xl bg-orange-600 hover:bg-orange-500 active:scale-[0.98] text-white text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                    >
                      <Plus size={14} strokeWidth={2.5} />
                      <span>
                        {contentMode === "2026"
                          ? `Submit First ${ACTIVE_SEASON_LABEL} Run`
                          : "Submit First Run"}
                      </span>
                    </button>
                  }
                />
              )}
            </InspectorTabContainer>
          )}

          {contentTab === "info" && (
            <InspectorTabContainer tight>
              {cleanCourseNotes && (
                <div className="flex flex-col gap-2.5">
                  <SectionTitle noPadding>Notes</SectionTitle>
                  <div
                    className={cn(
                      "rounded-2xl border p-3.5 text-sm leading-relaxed whitespace-pre-wrap",
                      isDark
                        ? "bg-zinc-950/70 border-white/[0.08] text-zinc-200"
                        : "bg-zinc-50/80 border-black/[0.08] text-zinc-800",
                    )}
                  >
                    {cleanCourseNotes}
                  </div>
                </div>
              )}

              {/* Unified Course Specs & Surface Literacy Table */}
              {courseSpecs.length > 0 && (
                <div className="flex flex-col gap-2.5">
                  <SectionTitle noPadding>Course Specs</SectionTitle>
                  <InspectorSpecGrid
                    items={courseSpecs}
                    theme={theme}
                    statContext="course"
                  />
                </div>
              )}

              {/* 52-Week Course Run Activity (collapsed by default to keep Info compact) */}
              {allCourseRuns.length > 0 && (
                <InspectorDisclosure
                  title="52-Week Run Activity"
                  subtitle="Weekly run volume over the last year"
                  badge={allCourseRuns.length}
                  theme={theme}
                >
                  <ASRWeeklyActivityChart
                    runs={allCourseRuns as { date?: string | null; count?: number }[]}
                    type="run"
                    themeColor="orange"
                    hideWhenEmpty={true}
                  />
                </InspectorDisclosure>
              )}

              {/* Setters & Tip (flat hairline rows, zero card-in-card nesting) */}
              {(meta.leadSetters || meta.assistantsetters || meta.setter) && (
                <div className="flex flex-col gap-2.5 text-left w-full">
                  <SectionTitle noPadding>Setters</SectionTitle>
                  <div
                    className={cn(
                      "rounded-2xl border overflow-hidden divide-y",
                      isDark
                        ? "bg-zinc-950/70 border-white/[0.08] divide-white/[0.06]"
                        : "bg-zinc-50/80 border-black/[0.08] divide-black/[0.06]",
                    )}
                  >
                    {(meta.leadSetters || meta.setter) && (
                      <SetterDisplay
                        flat
                        text={
                          Array.isArray(meta.leadSetters)
                            ? meta.leadSetters.join(", ")
                            : meta.leadSetters || meta.setter || ""
                        }
                        dataContext={dataContext}
                        onSetterClick={onEntityClick}
                        theme={theme}
                        isLead={true}
                      />
                    )}
                    {meta.assistantsetters && (
                      <SetterDisplay
                        flat
                        text={
                          Array.isArray(meta.assistantsetters)
                            ? meta.assistantsetters.join(", ")
                            : meta.assistantsetters
                        }
                        dataContext={dataContext}
                        onSetterClick={onEntityClick}
                        theme={theme}
                      />
                    )}
                    {safeSetterTipUrl && (
                      <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                        <span className="text-[11px] font-bold uppercase tracking-wider opacity-60">
                          Direct Setter Support
                        </span>
                        <a
                          href={safeSetterTipUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() =>
                            trackEvent("outbound_click", {
                              link_url: safeSetterTipUrl,
                              link_type: "tip_setter",
                            })
                          }
                          className={cn(
                            "min-h-[44px] px-3.5 rounded-xl border text-[11px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                            isDark
                              ? "bg-emerald-500/12 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20"
                              : "bg-emerald-50 border-emerald-500/30 text-emerald-700 hover:bg-emerald-100",
                          )}
                        >
                          <Heart size={13} strokeWidth={2.5} />
                          <span>Tip Setter</span>
                          <ArrowUpRight size={13} strokeWidth={2.5} />
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Record Progression Timeline (progressive disclosure) */}
              <InspectorDisclosure
                title="Record History"
                subtitle="All-time Men's & Women's record progression"
                theme={theme}
              >
                {isCourseHydrating && !courseRunsHistory[cName]?.length ? (
                  <div
                    className={cn(
                      "rounded-xl border overflow-hidden divide-y",
                      isDark
                        ? "bg-zinc-950/70 border-white/[0.08] divide-white/[0.06]"
                        : "bg-zinc-50 border-black/[0.08] divide-black/[0.06]",
                    )}
                    aria-label="Loading record history"
                  >
                    {[0, 1, 2].map((row) => (
                      <div
                        key={row}
                        className="px-3.5 py-3 flex items-center justify-between gap-3 animate-pulse"
                      >
                        <div
                          className={cn(
                            "h-3.5 w-36 rounded",
                            isDark ? "bg-white/10" : "bg-black/10",
                          )}
                        />
                        <div
                          className={cn(
                            "h-3.5 w-14 rounded",
                            isDark ? "bg-white/10" : "bg-black/10",
                          )}
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <CourseChampions runs={allCourseRuns} theme={theme} />
                )}
              </InspectorDisclosure>

              {!isSafeHttpUrl(rulesUrl) && (
                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      `/lab?tool=checkpoints&course=${encodeURIComponent(courseDisplayName)}`,
                    )
                  }
                  className={cn(
                    "min-h-[44px] px-3.5 rounded-xl border flex items-center justify-between gap-2 text-[11px] font-black uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 text-left",
                    isDark
                      ? "bg-zinc-950/70 border-white/[0.08] text-zinc-200 hover:border-orange-500/40 hover:text-white"
                      : "bg-zinc-50/80 border-black/[0.08] text-zinc-800 hover:border-orange-500/40 hover:text-zinc-950",
                  )}
                >
                  <span className="inline-flex items-center gap-2 min-w-0 overflow-hidden">
                    <Film size={14} className="shrink-0 text-orange-500" />
                    <span className="truncate">
                      No checkpoint video · Build in Video Lab
                    </span>
                  </span>
                  <ArrowRight
                    size={14}
                    className="opacity-70 shrink-0 text-orange-500"
                  />
                </button>
              )}

              {/* Cross-Ecosystem Spot Deep-Link (mirrors Apex Skill Run) */}
              {(() => {
                const courseApwUrl = appendEcosystemUtm(
                  buildSisterAppUrl(CONFIG.LINKS.APW, {
                    path: buildApwEntityPath("course", courseSlug, {
                      name: courseDisplayName,
                    }),
                    theme,
                    forwardUtms: false,
                  }),
                  "course_apw_card",
                  "apw",
                  "course",
                );
                return (
                  <a
                    href={courseApwUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      trackEvent("outbound_click", {
                        link_url: courseApwUrl,
                        link_type: "course_apw_card",
                        promo_scope: "course",
                      })
                    }
                    className={cn(
                      "min-h-[44px] px-3.5 rounded-xl border flex items-center justify-between gap-2 text-[11px] font-black uppercase tracking-wider transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                      isDark
                        ? "bg-zinc-950/70 border-white/[0.08] text-zinc-200 hover:border-white/30 hover:text-white"
                        : "bg-zinc-50/80 border-black/[0.08] text-zinc-800 hover:border-zinc-900/30 hover:text-zinc-950",
                    )}
                  >
                    <span className="inline-flex items-center gap-2 min-w-0 overflow-hidden">
                      <Globe
                        size={14}
                        className={cn(
                          "shrink-0",
                          isDark ? "text-zinc-300" : "text-zinc-700",
                        )}
                      />
                      <span className="truncate">
                        Open Spot on Apex Parkour World
                      </span>
                    </span>
                    <ArrowUpRight size={14} className="opacity-60 shrink-0" />
                  </a>
                );
              })()}

            </InspectorTabContainer>
          )}

          {/* Bottom Course Inventory: slim Adopt strip (unsponsored only) + 1 rotating promo */}
          <div className="px-4 pt-1 flex flex-col gap-2">
            {!hasPaidSponsor && (
              <AdoptCourseStrip
                courseName={courseDisplayName}
                locationLabel={locationLabel}
                theme={theme}
              />
            )}
            <CompactPromoFooter
              scope="course"
              entityKey={`course:${cName}`}
              entityKind="course"
              entityName={courseDisplayName}
              entitySlug={courseSlug}
              entityCountry={meta.country}
              entityState={meta.stateProv}
              entityLocation={locationLabel}
              hasPaidSponsor={hasPaidSponsor}
              runCount={allCourseRuns.length}
              theme={theme}
            />
          </div>
        </div>
      </div>
    );
  },
);
