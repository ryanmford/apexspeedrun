import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams, useLocation, useNavigate } from "react-router-dom";
import {
  MapPin,
  Play,
  Check,
  Copy,
  UploadCloud,
  Pin,
  TrendingUp,
  ArrowUpRight,
  Coins,
  Heart,
  Calculator,
  Bookmark,
  ImageDown,
  Loader2,
  Ruler,
  Video,
} from "lucide-react";
import {
  cn,
  createSlug,
  formatLocation,
  getCombinedFlags,
  parseCalendarDate,
  sanitizeExternalUrl,
  scrollToTopSmooth,
  copyTextWithFallback,
} from "../../lib/asr-utils";
import { computePinnedAthleteCourseRadar } from "../../lib/asr-data-compute";
import { computeDistanceKm } from "../../lib/geo-utils";
import { useAppStore } from "../../store/useAppStore";
import { useDataStore } from "../../store/useDataStore";
import { useSessionQueueStore } from "../../store/useSessionQueueStore";
import {
  ProfileHeader,
  ASRPatronPill,
  CompactKpiStrip,
  CompactPromoFooter,
  AdoptCourseStrip,
  SectionTitle,
  InspectorTabContainer,
  InspectorSegmentedControl,
  InspectorSpecGrid,
  InspectorSortMenu,
  type InspectorSpecItem,
} from "./InspectorComponents";
import { ASRRankList } from "../list/ASRRankList";
import { ASREmptyState } from "../common/ASREmptyState";
import { CourseChampions } from "./CourseChampions";
import { ASRTimeSimulator } from "./ASRTimeSimulator";
import { ASRNeonToggle } from "../common/ASRNeonToggle";
import {
  ModalHeaderActionsContext,
  ModalScrollContext,
} from "../common/ASRBaseModal";
import { CourseData, ASRDataContext } from "../../types";
import { SetterDisplay } from "./SetterDisplay";
import { shareOrDownloadCourseStoryCard } from "../../lib/asr-story-card";

interface CourseDetailsProps {
  course: CourseData;
  dataContext: ASRDataContext;
  onEntityClick: (type: string, data: Record<string, unknown>) => void;
  theme: "light" | "dark";
}

export const CourseDetails = React.memo(
  ({ course, dataContext, onEntityClick, theme }: CourseDetailsProps) => {
    const {
      cMet = {},
      atMet = {},
      atPerfs = {},
      pRaw = {},
      courseRunsHistory = {},
    } = dataContext || {};
    const navigate = useNavigate();
    const setPlayingVideoUrl = useAppStore((s) => s.setPlayingVideoUrl);
    const userLocation = useAppStore((s) => s.userLocation);
    const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);
    const openSubmitModal = useAppStore((s) => s.openSubmitModal);
    const setActiveCourseId = useAppStore((s) => s.setActiveCourseId);
    const setMapFilterMode = useAppStore((s) => s.setMapFilterMode);
    const setPendingMapFocus = useAppStore((s) => s.setPendingMapFocus);
    const snapshotKind = useDataStore((s) => s.snapshotKind);
    const hydratedCourses = useDataStore((s) => s.hydratedCourses);
    const storeLbSeason26 = useDataStore((s) => s.lbSeason26);
    const [copiedGps, setCopiedGps] = useState(false);
    const [queueFeedback, setQueueFeedback] = useState<
      "queued" | "removed" | null
    >(null);
    const [storyStatus, setStoryStatus] = useState<
      "idle" | "busy" | "shared" | "saved"
    >("idle");
    const [simOpenSignal, setSimOpenSignal] = useState(0);
    const copiedTimerRef = useRef<number | null>(null);
    const queueTimerRef = useRef<number | null>(null);
    const storyTimerRef = useRef<number | null>(null);
    const simContainerRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
      return () => {
        if (copiedTimerRef.current !== null) {
          window.clearTimeout(copiedTimerRef.current);
        }
        if (queueTimerRef.current !== null) {
          window.clearTimeout(queueTimerRef.current);
        }
        if (storyTimerRef.current !== null) {
          window.clearTimeout(storyTimerRef.current);
        }
      };
    }, []);

    const cName = (course?.name || "").toUpperCase();
    const queuedCourses = useSessionQueueStore((s) => s.queuedCourses);
    const toggleQueueCourse = useSessionQueueStore((s) => s.toggleCourse);
    const isQueued = Boolean(cName && queuedCourses.includes(cName));
    const isCourseHydrating =
      snapshotKind === "directory" && !hydratedCourses[cName];
    const meta = useMemo<Partial<CourseData>>(
      () => cMet[cName] || course || {},
      [cMet, cName, course],
    );
    const isDark = theme === "dark";

    const scrollRef = React.useContext(ModalScrollContext);
    const headerActionsSlot = React.useContext(ModalHeaderActionsContext);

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
    const location = useLocation();
    const urlTab = searchParams.get("tab");

    const defaultDivision: "M" | "F" =
      atRecordsM.length === 0 && atRecordsF.length > 0 ? "F" : "M";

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
    const validModes = ["all-time", "2026"];

    let initialModeSafe: "all-time" | "2026" = "all-time";
    if (validModes.includes(urlMode as string)) {
      initialModeSafe = urlMode as "all-time" | "2026";
    } else if (validModes.includes(eventTypeMode as string)) {
      initialModeSafe = eventTypeMode as "all-time" | "2026";
    }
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

            if (effMode === "2026") {
              params.set("mode", "2026");
            } else if (params.get("eventType") === "2026") {
              params.set("mode", "all-time");
            } else {
              params.delete("mode");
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
      if (courseRunsHistory[cName]) {
        runList = courseRunsHistory[cName].map((r) => {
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
        const allTimePlayers = pRaw["all-time"] || {};
        Object.entries(allTimePlayers).forEach(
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

      const mInterims = (dataContext.courseRecords_M_AT?.[cName] || []).filter((r) => r.isInterim);
      mInterims.forEach((r) => {
        runList.push({
          ...r,
          athlete: "INTERIM TOP TIME",
          date: "2026-03-01",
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
          date: "2026-03-01",
          gender: "F",
          num: r.time,
          isInterim: true,
        });
      });

      return runList;
    }, [
      contentTab,
      pRaw,
      cName,
      atMet,
      courseRunsHistory,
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
        const decorated = records.map((rec) => ({
          rec,
          dateMs: parseCalendarDate(rec.date)?.getTime() || 0,
          nameUpper: String(rec.pKey || rec.name || "").toUpperCase(),
          timeNum: Number(rec.time ?? Infinity),
          ptsNum: Number(rec.pts ?? 0),
        }));
        decorated.sort((a, b) => {
          if (a.rec.isInterim && !b.rec.isInterim) return -1;
          if (!a.rec.isInterim && b.rec.isInterim) return 1;

          if (sortCategory === "date") {
            const primary = a.dateMs - b.dateMs;
            if (primary !== 0) return sortDirection === "desc" ? -primary : primary;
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
            return a.dateMs - b.dateMs;
          }
          const primary = a.ptsNum - b.ptsNum;
          if (primary !== 0) return sortDirection === "desc" ? -primary : primary;
          return a.timeNum - b.timeNum;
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

    const courseSpecs = useMemo<InspectorSpecItem[]>(() => {
      const parseMetricNum = (raw: unknown): number | null => {
        if (raw === null || raw === undefined) return null;
        const cleaned = String(raw).trim().replace(/[^0-9.+-]/g, "");
        if (!cleaned) return null;
        const parsed = Number(cleaned);
        return Number.isFinite(parsed) ? parsed : null;
      };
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
      if (meta.difficulty) items.push({ label: "Difficulty", value: String(meta.difficulty) });
      const parsedLength = parseMetricNum(meta.length);
      if (parsedLength !== null && parsedLength > 0) {
        items.push({ label: "Length", value: formatMeters(parsedLength) });
      }
      const parsedElevation = parseMetricNum(meta.elevation);
      if (parsedElevation !== null) {
        const hasExplicitPlus = String(meta.elevation ?? "").trim().startsWith("+");
        items.push({
          label: "Elevation",
          value: formatMeters(parsedElevation, hasExplicitPlus),
        });
      }
      if (meta.checkpoints) items.push({ label: "Checkpoints", value: String(meta.checkpoints) });
      if (meta.type) items.push({ label: "Type", value: String(meta.type) });
      if (meta.dateSet) items.push({ label: "Date Set", value: String(meta.dateSet) });
      if (meta.startType) items.push({ label: "Start", value: String(meta.startType) });
      if (meta.shape) items.push({ label: "Shape", value: String(meta.shape) });
      if (meta.textures) items.push({ label: "Textures", value: String(meta.textures), fullWidth: true });
      if (meta.interfaces) items.push({ label: "Interfaces", value: String(meta.interfaces), fullWidth: true });
      if (destinationParam) {
        items.push({
          label: "Coordinates",
          fullWidth: true,
          value: (
            <div className="flex items-center justify-between gap-2 w-full">
              <span className="font-mono tabular-nums truncate">
                {destinationParam}
              </span>
              <button
                type="button"
                onClick={handleCopyGps}
                aria-label="Copy course GPS coordinates"
                className={cn(
                  "min-h-[44px] sm:min-h-[30px] -my-1.5 px-2.5 rounded-lg border text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 shrink-0",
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
          ),
        });
      }
      return items;
    }, [meta, destinationParam, handleCopyGps, copiedGps, isDark]);

    const directionsUrl = destinationParam
      ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destinationParam)}`
      : null;
    const rulesUrl = meta.demoVideo;
    const locationLabel = formatLocation(meta);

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

      if (match) {
        return {
          athleteName: player.name,
          cleared: true as const,
          rank: Number(match.rank || 0),
          time: Number(match.time || 0),
          pts: Number(match.pts || 0),
          boostTarget,
        };
      }
      const validTimes = genderRecords.map((r) => r.time).filter((t) => t > 0);
      return {
        athleteName: player.name,
        cleared: false as const,
        remainingToQualify: radar.remainingToQualify,
        crTime: validTimes.length > 0 ? Math.min(...validTimes) : null,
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

    const handleViewOnMap = () => {
      setMapFilterMode("all");
      setActiveCourseId(meta.name || course.name || cName);
      if (resolvedCoords) {
        setPendingMapFocus({ coords: resolvedCoords, zoom: 14.5 });
      }
      navigate("/courses");
    };

    const handleToggleSessionQueue = () => {
      const nextState = isQueued ? "removed" : "queued";
      toggleQueueCourse(meta.name || course.name || cName);
      setQueueFeedback(nextState);
      if (queueTimerRef.current !== null) {
        window.clearTimeout(queueTimerRef.current);
      }
      queueTimerRef.current = window.setTimeout(() => {
        setQueueFeedback(null);
        queueTimerRef.current = null;
      }, 1800);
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
                athleteProfile?.name || rec.name || rec.athlete || "Athlete",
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

        if (outcome === "cancelled") {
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

    const handleOpenSimulator = () => {
      setUiTab("info");
      setContentTab("info");
      syncUrlParams({ tab: "info" });
      setSimOpenSignal((prev) => prev + 1);
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          simContainerRef.current?.scrollIntoView({
            behavior: "smooth",
            block: "center",
          });
        });
      });
    };

    const hasPaidSponsor = Boolean(meta.sponsorName);
    const activeToastText =
      storyStatus === "shared"
        ? "Story Shared"
        : storyStatus === "saved"
          ? "Story Saved"
          : queueFeedback === "queued"
            ? "Added to Queue"
            : queueFeedback === "removed"
              ? "Removed from Queue"
              : null;

    const headerUtilityActions = (
      <div className="flex items-center gap-0.5 shrink-0 relative">
        {activeToastText && (
          <div className="absolute -bottom-9 right-0 px-2.5 py-1 bg-orange-600 text-white text-[10px] font-black uppercase tracking-widest rounded-lg shadow-xl pointer-events-none whitespace-nowrap z-50">
            {activeToastText}
          </div>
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
        <button
          type="button"
          onClick={handleExportCourseStory}
          disabled={storyStatus === "busy"}
          title="Export 9:16 Course Story Card PNG"
          aria-label="Export 9:16 Course Story Card PNG"
          className={cn(
            "p-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl active:scale-95 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:opacity-60",
            storyStatus === "shared" || storyStatus === "saved"
              ? "text-emerald-500"
              : isDark
                ? "text-zinc-400 hover:text-white hover:bg-zinc-800/40"
                : "text-zinc-500 hover:text-black hover:bg-zinc-100",
          )}
        >
          {storyStatus === "busy" ? (
            <Loader2 size={18} className="animate-spin text-orange-500" />
          ) : storyStatus === "shared" || storyStatus === "saved" ? (
            <Check size={18} strokeWidth={2.5} />
          ) : (
            <ImageDown size={18} strokeWidth={2.5} />
          )}
        </button>
      </div>
    );

    const actionCount = 1 + (rulesUrl ? 1 : 0) + (directionsUrl ? 1 : 0);

    return (
      <div
        className={cn(
          "flex flex-col relative pb-16 transition-colors",
          isDark ? "bg-[#030303]" : "bg-white",
        )}
      >
        {headerActionsSlot
          ? createPortal(headerUtilityActions, headerActionsSlot)
          : null}

        <ProfileHeader
          theme={theme}
          noBorder
          title={
            <span className="flex items-center gap-2">
              <span className="shrink-0 leading-none">{getCombinedFlags(meta)}</span>
              <span className="truncate">{cName}</span>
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
                    "group inline-flex items-center gap-1.5 min-h-[44px] -my-2 text-left text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-md min-w-0",
                    isDark
                      ? "text-zinc-400 hover:text-white"
                      : "text-zinc-500 hover:text-zinc-950",
                  )}
                >
                  <MapPin
                    size={12}
                    className="shrink-0 opacity-80 group-hover:text-orange-500 transition-colors"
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
                    className="shrink-0 opacity-50 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all"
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
        />

        {/* Quick Vitals Strip — CR cells jump straight to Men's / Women's leaderboard */}
        <div className="px-4 pb-3">
          <CompactKpiStrip
            theme={theme}
            items={[
              {
                label: uiMode === "2026" ? "26 Best (M)" : "CR (M)",
                value: activeCrTimeM > 0 ? `${activeCrTimeM.toFixed(2)}s` : "—",
                hint:
                  uiMode === "2026"
                    ? "View 2026 Men's Leaderboard"
                    : "View Men's Leaderboard (100.00 LQ baseline)",
                active: uiTab === "leaderboard" && division === "M",
                onClick: () => handleDivisionSelect("M", true),
              },
              {
                label: uiMode === "2026" ? "26 Best (W)" : "CR (W)",
                value: activeCrTimeF > 0 ? `${activeCrTimeF.toFixed(2)}s` : "—",
                hint:
                  uiMode === "2026"
                    ? "View 2026 Women's Leaderboard"
                    : "View Women's Leaderboard (100.00 LQ baseline)",
                active: uiTab === "leaderboard" && division === "F",
                onClick: () => handleDivisionSelect("F", true),
              },
              {
                label: "Players",
                value: activeTotalPlayers,
              },
            ]}
          />
        </div>

        {/* Single-Row Dynamic Action Bar — hides unavailable links instead of dead disabled buttons */}
        <div
          className={cn(
            "px-4 pb-3 grid gap-2",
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
            className="min-h-[44px] px-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 active:scale-[0.98] text-white text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-1 whitespace-nowrap"
          >
            <UploadCloud size={14} strokeWidth={2.5} className="shrink-0" />
            <span className="truncate">Submit</span>
          </button>

          {rulesUrl && (
            <button
              type="button"
              onClick={() => setPlayingVideoUrl(rulesUrl, `${cName} · Course Rules`)}
              className={cn(
                "min-h-[44px] px-2.5 rounded-xl border text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors active:scale-[0.98] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
                isDark
                  ? "bg-zinc-900/90 border-white/12 text-zinc-100 hover:bg-zinc-800"
                  : "bg-zinc-100 border-black/10 text-zinc-900 hover:bg-zinc-200",
              )}
            >
              <Play size={14} strokeWidth={2.5} className="shrink-0" />
              <span className="truncate">Rules</span>
            </button>
          )}

          {directionsUrl && (
            <a
              href={directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                "min-h-[44px] px-2.5 rounded-xl border text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors active:scale-[0.98] outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
                isDark
                  ? "bg-zinc-900/90 border-white/12 text-zinc-100 hover:bg-zinc-800"
                  : "bg-zinc-100 border-black/10 text-zinc-900 hover:bg-zinc-200",
              )}
            >
              <MapPin size={14} strokeWidth={2.5} className="shrink-0" />
              <span className="truncate">Directions</span>
            </a>
          )}
        </div>

        {/* Slim Contextual Strips (only when applicable: pinned status or paid sponsor) */}
        {(pinnedCourseStatus || hasPaidSponsor) && (
          <div className="px-4 pb-3 flex flex-col gap-2">
            {pinnedCourseStatus && (
              <div
                className={cn(
                  "rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-[11px]",
                  pinnedCourseStatus.cleared
                    ? pinnedCourseStatus.boostTarget
                      ? isDark
                        ? "bg-amber-500/[0.08] border-amber-500/25"
                        : "bg-amber-50 border-amber-200"
                      : isDark
                        ? "bg-emerald-500/[0.08] border-emerald-500/25"
                        : "bg-emerald-50 border-emerald-200"
                    : isDark
                      ? "bg-zinc-950/70 border-white/[0.08]"
                      : "bg-zinc-50 border-black/[0.08]",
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
                        #{pinnedCourseStatus.rank} · {pinnedCourseStatus.time.toFixed(2)}s · {pinnedCourseStatus.pts.toFixed(2)} LQ
                      </span>
                    ) : (
                      <span className="text-orange-500 shrink-0 whitespace-nowrap">Unrun</span>
                    )}
                  </div>
                </div>
                {pinnedCourseStatus.cleared && pinnedCourseStatus.boostTarget ? (
                  <span className="font-mono text-[10px] font-black uppercase text-amber-500 tabular-nums shrink-0">
                    +{pinnedCourseStatus.boostTarget.lqGainToWr.toFixed(2)} LQ
                  </span>
                ) : !pinnedCourseStatus.cleared && pinnedCourseStatus.crTime ? (
                  <span className="font-mono text-[10px] font-bold uppercase opacity-60 tabular-nums shrink-0">
                    CR {pinnedCourseStatus.crTime.toFixed(2)}s
                  </span>
                ) : null}
              </div>
            )}

            {hasPaidSponsor && <ASRPatronPill course={meta} theme={theme} />}
          </div>
        )}

        {/* Single Sticky Primary Tab Bar paired with inline Season Toggle on LEADERBOARDS */}
        <div
          className={cn(
            "flex items-center gap-2 border-y sticky top-0 z-30 transition-colors py-2 px-4",
            isDark
              ? "border-white/[0.06] bg-zinc-950/95"
              : "border-black/[0.06] bg-white/95",
          )}
        >
          <ASRNeonToggle
            options={[
              { label: "LEADERBOARDS", value: "leaderboard" },
              { label: "INFO", value: "info" },
            ]}
            activeOption={uiTab}
            onChange={(t) => handleTabSelect(t as "leaderboard" | "info")}
            theme={theme}
            className="flex-1 min-w-0"
            roleVariant="tablist"
            ariaLabel="Course sections"
          />
          {uiTab === "leaderboard" && (
            <InspectorSegmentedControl
              ariaLabel="Season"
              theme={theme}
              tone="subtle"
              className="shrink-0"
              value={uiMode}
              onChange={handleModeSelect}
              options={[
                { value: "all-time", label: "ALL-TIME" },
                { value: "2026", label: "2026" },
              ]}
            />
          )}
        </div>

        <div
          className={cn(
            "flex flex-col flex-1 transition-colors",
            isDark ? "bg-[#030303]" : "bg-white",
          )}
        >
          {contentTab === "leaderboard" && (
            <div className="asr-fade-in flex flex-col px-4 py-4 gap-3.5">
              {/* Compact Course DNA Scouting Strip */}
              {(() => {
                const cleanVal = (v?: string) => {
                  const s = String(v || "").trim();
                  return s && s !== "-" && s.toUpperCase() !== "N/A" ? s : "";
                };
                const len = cleanVal(meta.length);
                const elev = cleanVal(meta.elevation);
                const cps = cleanVal(meta.checkpoints);
                const diff = cleanVal(meta.difficulty);
                const tex = cleanVal(meta.textures);
                const pills = [
                  len ? `${len}${/m$/i.test(len) ? "" : "m"}` : "",
                  elev ? `Δ ${elev}` : "",
                  cps ? `${cps} CP` : "",
                  diff,
                  !len && !cps && tex ? tex : "",
                ].filter(Boolean);
                if (pills.length === 0) return null;
                return (
                  <div
                    className={cn(
                      "rounded-xl border px-3 py-1.5 flex items-center justify-between gap-2",
                      isDark
                        ? "bg-zinc-950/70 border-white/[0.08]"
                        : "bg-zinc-50 border-black/[0.08]",
                    )}
                  >
                    <div className="flex items-center gap-1.5 min-w-0 text-[11px] font-mono font-bold uppercase tracking-tight truncate">
                      <Ruler size={12} className="text-orange-500 shrink-0" />
                      <span className="truncate">{pills.join("  ·  ")}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleTabSelect("info")}
                      className="min-h-[44px] sm:min-h-[30px] -my-1 -mr-1.5 px-2.5 rounded-lg text-[10px] font-black uppercase tracking-wider text-orange-500 hover:underline shrink-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                    >
                      Specs →
                    </button>
                  </div>
                );
              })()}

              {/* Responsive Division & Sort Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <InspectorSegmentedControl
                  ariaLabel="Division"
                  theme={theme}
                  value={division}
                  onChange={(next) => handleDivisionSelect(next)}
                  options={[
                    { value: "M", label: "Men" },
                    { value: "F", label: "Women" },
                  ]}
                />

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

              {sortedRecords.length > 0 ? (
                <ASRRankList
                  athletes={sortedRecords}
                  dataContext={dataContext}
                  onEntityClick={onEntityClick}
                  entityType="player"
                  showDateSubtitle={true}
                  rowVariant="hairline"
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
                      ? `NO 2026 ${division === "M" ? "MEN'S" : "WOMEN'S"} RUNS YET`
                      : `NO ${division === "M" ? "MEN'S" : "WOMEN'S"} RUNS YET`
                  }
                  message="Clock is open. Set the benchmark on this course."
                  action={
                    <button
                      type="button"
                      onClick={handleOpenSubmit}
                      className="min-h-[44px] px-4 rounded-xl bg-orange-600 hover:bg-orange-500 active:scale-[0.98] text-white text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                    >
                      <UploadCloud size={14} strokeWidth={2.5} />
                      <span>
                        {contentMode === "2026"
                          ? "Submit First 2026 Run"
                          : "Submit First Run"}
                      </span>
                    </button>
                  }
                />
              )}

              {(crTimeM > 0 || crTimeF > 0) && (
                <button
                  type="button"
                  onClick={handleOpenSimulator}
                  className={cn(
                    "w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-2 text-left transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                    isDark
                      ? "bg-zinc-950/70 border-white/[0.08] hover:border-orange-500/35 hover:bg-orange-500/[0.05]"
                      : "bg-zinc-50 border-black/[0.08] hover:border-orange-500/35 hover:bg-orange-50/50",
                  )}
                >
                  <span className="flex items-center gap-2 text-[11px] font-black uppercase tracking-wider min-w-0">
                    <Calculator size={14} className="text-orange-500 shrink-0" />
                    <span className="truncate">Simulate your time on this course</span>
                  </span>
                  <ArrowUpRight size={14} className="text-orange-500 shrink-0" />
                </button>
              )}

            </div>
          )}

          {contentTab === "info" && (
            <InspectorTabContainer tight>
              {/* Unified Course Specs & Surface Literacy Table */}
              {courseSpecs.length > 0 && (
                <div className="flex flex-col gap-2.5">
                  <SectionTitle>Course Specs &amp; DNA</SectionTitle>
                  <InspectorSpecGrid items={courseSpecs} theme={theme} />
                </div>
              )}

              {/* Active Course Bounty */}
              {meta.bountyAmount && (
                <div
                  className={cn(
                    "rounded-2xl border px-3.5 py-3 flex flex-wrap items-center justify-between gap-3",
                    isDark
                      ? "bg-amber-500/[0.08] border-amber-500/25"
                      : "bg-amber-50 border-amber-500/30",
                  )}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
                      <Coins size={17} strokeWidth={2.4} />
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="text-[10px] font-black uppercase tracking-wider text-amber-500">
                        Active Course Bounty
                      </span>
                      <span className="text-base font-black tracking-tight tabular-nums theme-text-base">
                        {meta.bountyAmount}
                      </span>
                    </div>
                  </div>
                  {safeBountyUrl && (
                    <a
                      href={safeBountyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] px-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-[11px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-amber-400 shrink-0"
                    >
                      <span>Bounty Pool</span>
                      <ArrowUpRight size={14} strokeWidth={2.5} />
                    </a>
                  )}
                </div>
              )}

              {/* Setters & Tip (flat hairline rows, zero card-in-card nesting) */}
              {(meta.leadSetters || meta.assistantsetters || meta.setter) && (
                <div className="flex flex-col gap-2.5 text-left w-full">
                  <SectionTitle>Setters</SectionTitle>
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

              {/* Collapsed Stat Simulator */}
              <div ref={simContainerRef}>
                <ASRTimeSimulator
                  theme={theme}
                  courseRecordM={crTimeM}
                  courseRecordF={crTimeF}
                  recordsM={nonInterimRecordsM}
                  recordsF={nonInterimRecordsF}
                  dataContext={dataContext}
                  cName={cName}
                  openSignal={simOpenSignal}
                />
              </div>

              {/* Setter & Official Timing / 4K Rules Video Studio Entry */}
              <button
                type="button"
                onClick={() => {
                  navigate(
                    `/admin/annotator?course=${encodeURIComponent(
                      meta.name || course.name || cName,
                    )}`,
                  );
                }}
                className={cn(
                  "w-full min-h-[44px] px-3.5 py-2.5 rounded-2xl border flex items-center justify-between gap-2 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isDark
                    ? "bg-zinc-950/70 border-white/[0.08] text-zinc-300 hover:text-white hover:border-white/20"
                    : "bg-zinc-50/80 border-black/[0.08] text-zinc-700 hover:text-zinc-950 hover:border-black/20",
                )}
              >
                <span className="flex items-center gap-2 text-[11px] font-black uppercase tracking-wider min-w-0">
                  <Video size={14} className="text-orange-500 shrink-0" />
                  <span className="truncate">
                    {rulesUrl
                      ? "Open Rules Video & Timing Studio"
                      : "Build Course Rules Video in Studio"}
                  </span>
                </span>
                <ArrowUpRight size={14} className="text-orange-500 shrink-0" />
              </button>

              {/* Record Progression Timeline */}
              <div className="flex flex-col gap-2.5 text-left w-full">
                <SectionTitle>Record History</SectionTitle>
                {isCourseHydrating && allCourseRuns.length === 0 ? (
                  <div
                    className={cn(
                      "rounded-2xl border overflow-hidden divide-y",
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
              </div>

            </InspectorTabContainer>
          )}

          {/* Bottom Course Inventory: slim Adopt strip (unsponsored only) + 1 rotating promo */}
          <div className="px-4 pt-1 flex flex-col gap-2">
            {!hasPaidSponsor && (
              <AdoptCourseStrip
                courseName={meta.name || course.name || cName}
                theme={theme}
              />
            )}
            <CompactPromoFooter
              scope="course"
              entityKey={`course:${cName}`}
              entityKind="course"
              entityName={meta.name || course.name || cName}
              entitySlug={createSlug(meta.name || course.name || cName)}
              entityCountry={meta.country}
              entityState={meta.stateProv}
              entityLocation={locationLabel}
              hasPaidSponsor={hasPaidSponsor}
              theme={theme}
            />
          </div>
        </div>
      </div>
    );
  },
);
