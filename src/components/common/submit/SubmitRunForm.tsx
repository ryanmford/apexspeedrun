import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  LocateFixed,
  MapPin,
  SlidersHorizontal,
  Timer,
  X,
} from "lucide-react";
import { computeSimulatedPlacement } from "../../../lib/asr-simulation";
import {
  ACTIVE_SEASON_LABEL,
  CONFIG,
  buildAuditPostTemplate,
  cn,
  copyTextWithFallback,
  createSlug,
  formatLocation,
  forwardStoredUtms,
  normalizeCalendarDateString,
  normalizeCountryKey,
  normalizeForSearch,
  normalizeName,
  rankSearchMatch,
  trackEvent,
} from "../../../lib/asr-utils";
import type { PersonSuggestion } from "../../../lib/submit-geo";
import {
  checkRunTimeAgainstClipDuration,
  computeRunIncentivePreview,
  findNearbyCourses,
  formatLocalIsoDate,
  parseAndValidateRunTime,
  type NearbyCourseMatch,
  type UploadedClipMeta,
} from "../../../lib/submission-utils";
import type { CourseData, CourseRecordEntry } from "../../../types";
import { DivisionSegmentedControl } from "../ASRPrimitives";
import { ASRSearchInput } from "../ASRSearchInput";
import { PersonAutocompleteInput } from "./PersonAutocompleteInput";
import {
  QuickFrameTimerModal,
  type QuickFrameTimerMarks,
} from "./QuickFrameTimerModal";
import { VideoProofField } from "./VideoProofField";
import type { UploadCapabilities } from "./types";
import type { SlotUploadController } from "../../../lib/use-direct-video-upload";
import { useAppStore } from "../../../store/useAppStore";

export interface SubmitRunFormProps {
  formId: string;
  isCourseLocked?: boolean;
  onUnlockCourse?: () => void;
  selectedCourseName: string;
  selectedCourseLocation: string;
  onSelectCourse: (name: string, location?: string) => void;
  onClearCourse: () => void;
  onSwitchToNewCourse: (prefillCourseName?: string, prefillCoords?: string) => void;
  runTimeText: string;
  onRunTimeChange: (val: string) => void;
  playerName: string;
  onPlayerNameChange: (val: string) => void;
  division: "M" | "F" | "";
  onDivisionChange: (div: "M" | "F") => void;
  videoUrl: string;
  onVideoUrlChange: (val: string) => void;
  uploadedClipMeta: UploadedClipMeta | null;
  onUploadedClipMetaChange: (meta: UploadedClipMeta | null) => void;
  startAtText: string;
  onStartAtChange: (val: string) => void;
  runDate: string;
  onRunDateChange: (val: string) => void;
  filmer: string;
  onFilmerChange: (val: string) => void;
  shoes: string;
  onShoesChange: (val: string) => void;
  camera: string;
  onCameraChange: (val: string) => void;
  uploadController: SlotUploadController;
  dateAutoFromClip?: boolean;
  onClearDateAutoFromClip?: () => void;
  timingMarks?: QuickFrameTimerMarks | null;
  onTimingMarksChange?: (marks: QuickFrameTimerMarks | null) => void;
  hasLabDraft: boolean;
  onOpenVideoLab: () => void;
  capabilities: UploadCapabilities;
  capabilitiesLoading: boolean;
  masterCourseList: ReadonlyArray<CourseData>;
  cMet: Record<string, CourseData>;
  courseRecords_M_AT: Record<string, CourseRecordEntry[]>;
  courseRecords_F_AT: Record<string, CourseRecordEntry[]>;
  lbAT?: {
    M?: Record<string, Record<string, number>>;
    F?: Record<string, Record<string, number>>;
  };
  lbSeason26?: {
    M?: Record<string, Record<string, number>>;
    F?: Record<string, Record<string, number>>;
  };
  courseRunsHistory?: Record<
    string,
    Array<{ pKey?: string; time?: number; date?: string | null }>
  >;
  personSuggestions: ReadonlyArray<PersonSuggestion>;
  onPreviewVideo: (url: string, title?: string) => void;
  onPrimaryAction: () => void;
  submitError: string | null;
  webhookFallbackNeeded: boolean;
  theme: "light" | "dark";
  isDark: boolean;
  inputCls: string;
  labelCls: string;
  bodyTextCls: string;
}

export function SubmitRunForm({
  formId,
  isCourseLocked = false,
  onUnlockCourse,
  selectedCourseName,
  selectedCourseLocation,
  onSelectCourse,
  onClearCourse,
  onSwitchToNewCourse,
  runTimeText,
  onRunTimeChange,
  playerName,
  onPlayerNameChange,
  division,
  onDivisionChange,
  videoUrl,
  onVideoUrlChange,
  uploadedClipMeta,
  onUploadedClipMetaChange,
  startAtText,
  onStartAtChange,
  runDate,
  onRunDateChange,
  filmer,
  onFilmerChange,
  shoes,
  onShoesChange,
  camera,
  onCameraChange,
  uploadController,
  dateAutoFromClip = false,
  onClearDateAutoFromClip,
  timingMarks = null,
  onTimingMarksChange,
  hasLabDraft,
  onOpenVideoLab,
  capabilities,
  capabilitiesLoading,
  masterCourseList,
  cMet,
  courseRecords_M_AT,
  courseRecords_F_AT,
  lbAT,
  lbSeason26,
  courseRunsHistory,
  personSuggestions,
  onPreviewVideo,
  onPrimaryAction,
  submitError,
  webhookFallbackNeeded,
  theme,
  isDark,
  inputCls,
  labelCls,
  bodyTextCls,
}: SubmitRunFormProps) {
  const [courseQuery, setCourseQuery] = useState("");
  const [highlightedCourseIdx, setHighlightedCourseIdx] = useState(0);
  const [manualNearbySuggestions, setManualNearbySuggestions] = useState<
    NearbyCourseMatch[]
  >([]);
  const [gpsMatchedDistanceM, setGpsMatchedDistanceM] = useState<number | null>(null);
  const [isLocatingNearMe, setIsLocatingNearMe] = useState(false);
  const [nearMeNote, setNearMeNote] = useState<string | null>(null);
  const [courseMenuOpen, setCourseMenuOpen] = useState(false);
  const [showOptionalDetails, setShowOptionalDetails] = useState(false);
  const [isQuickTimerOpen, setIsQuickTimerOpen] = useState(false);
  const [copiedFallback, setCopiedFallback] = useState(false);
  const autoMatchedCoordsKeyRef = React.useRef<string | null>(null);

  const activeLocalFile = uploadController.state.file;
  const videoDurationSec =
    uploadController.state.durationSec ?? uploadedClipMeta?.durationSec ?? null;
  const clipCoords = uploadController.state.detectedCoords;

  const detectedVideoCoords = useMemo(
    () =>
      clipCoords
        ? `${clipCoords.lat.toFixed(6)}, ${clipCoords.lng.toFixed(6)}`
        : null,
    [clipCoords],
  );

  const clipNearbySuggestions = useMemo<NearbyCourseMatch[]>(() => {
    if (!clipCoords) return [];
    return findNearbyCourses(
      clipCoords.lat,
      clipCoords.lng,
      masterCourseList,
      200,
      4,
    );
  }, [clipCoords, masterCourseList]);

  const userLocation = useAppStore((s) => s.userLocation);
  const lastViewedCourseName = useAppStore((s) => s.lastViewedCourseName);

  const liveGpsNearbySuggestions = useMemo<NearbyCourseMatch[]>(() => {
    if (!userLocation) return [];
    return findNearbyCourses(
      userLocation[0],
      userLocation[1],
      masterCourseList,
      500,
      3,
    );
  }, [userLocation, masterCourseList]);

  const lastViewedCourseSuggestion = useMemo<CourseData | null>(() => {
    if (!lastViewedCourseName || selectedCourseName) return null;
    const upper = lastViewedCourseName.toUpperCase();
    return cMet?.[upper] || masterCourseList.find((c) => c?.name?.toUpperCase() === upper) || null;
  }, [lastViewedCourseName, selectedCourseName, cMet, masterCourseList]);

  const nearbySuggestions =
    manualNearbySuggestions.length > 0
      ? manualNearbySuggestions
      : clipNearbySuggestions.length > 0
        ? clipNearbySuggestions
        : liveGpsNearbySuggestions;

  // Auto-select nearest course once per clip GPS coordinate when within <= 60m
  React.useEffect(() => {
    if (!detectedVideoCoords) {
      autoMatchedCoordsKeyRef.current = null;
      return;
    }
    if (autoMatchedCoordsKeyRef.current === detectedVideoCoords) return;
    autoMatchedCoordsKeyRef.current = detectedVideoCoords;
    if (
      !selectedCourseName &&
      clipNearbySuggestions.length > 0 &&
      clipNearbySuggestions[0].distanceMeters <= 60
    ) {
      onSelectCourse(
        clipNearbySuggestions[0].course.name,
        formatLocation(clipNearbySuggestions[0].course) || undefined,
      );
      setGpsMatchedDistanceM(clipNearbySuggestions[0].distanceMeters);
    }
  }, [
    clipNearbySuggestions,
    detectedVideoCoords,
    onSelectCourse,
    selectedCourseName,
  ]);

  const todayIso = useMemo(() => formatLocalIsoDate(), []);
  const optionalFilledCount = useMemo(
    () => [filmer.trim(), shoes.trim(), camera.trim()].filter(Boolean).length,
    [filmer, shoes, camera],
  );
  const isExternalVideoLink = useMemo(
    () =>
      Boolean(
        videoUrl.trim() &&
          !activeLocalFile &&
          (!uploadedClipMeta || videoUrl.trim() !== uploadedClipMeta.url),
      ),
    [activeLocalFile, uploadedClipMeta, videoUrl],
  );

  const handleFindCoursesNearMe = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setNearMeNote("Geolocation unavailable on this device.");
      return;
    }
    setIsLocatingNearMe(true);
    setNearMeNote(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocatingNearMe(false);
        const matches = findNearbyCourses(
          pos.coords.latitude,
          pos.coords.longitude,
          masterCourseList,
          2500,
          5,
        );
        setManualNearbySuggestions(matches);
        setCourseMenuOpen(true);
        if (matches.length === 0) {
          setNearMeNote("No ASR courses within 2.5 km — set a new course.");
        }
      },
      () => {
        setIsLocatingNearMe(false);
        setCourseMenuOpen(true);
        setNearMeNote("Could not read GPS. Search by course or city.");
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30_000 },
    );
  };

  const matchingCourses = useMemo<CourseData[]>(() => {
    if (selectedCourseName) return [];
    const term = normalizeForSearch(courseQuery.trim());
    if (term.length < 2) return [];
    const tokens = term.split(/[\s,]+/).filter(Boolean);
    const matches: Array<{ course: CourseData; tier: number; runs: number }> = [];
    for (const c of masterCourseList || []) {
      if (!c?.name) continue;
      const hay = normalizeForSearch(`${c.name} ${c.city || ""} ${c.country || ""}`);
      if (tokens.every((t) => hay.includes(t))) {
        matches.push({
          course: c,
          tier: rankSearchMatch(term, c.name, hay),
          runs: Number(c.totalAllTimeRuns || 0),
        });
      }
    }
    matches.sort((a, b) => {
      if (b.tier !== a.tier) return b.tier - a.tier;
      return b.runs - a.runs;
    });
    return matches.slice(0, 5).map((m) => m.course);
  }, [selectedCourseName, courseQuery, masterCourseList]);

  const courseSearchPlaceholder = useMemo(() => {
    const courses = masterCourseList.length;
    if (courses === 0) return "search courses, cities, & countries...";
    const cities = new Set(
      masterCourseList
        .map((c) => c.city)
        .filter((v): v is string => Boolean(v && v !== "UNKNOWN")),
    ).size;
    const countries = new Set(
      masterCourseList
        .map((c) => normalizeCountryKey(c.country))
        .filter(Boolean),
    ).size;
    return `search ${courses} courses, ${cities} cities, & ${countries} countries`;
  }, [masterCourseList]);

  const matchedCourseData = useMemo<CourseData | undefined>(() => {
    if (!selectedCourseName) return undefined;
    const upper = selectedCourseName.toUpperCase();
    if (cMet?.[upper]) return cMet[upper];
    const slug = createSlug(selectedCourseName);
    return masterCourseList.find(
      (c) =>
        c?.name &&
        (c.name.toUpperCase() === upper || (slug && createSlug(c.name) === slug)),
    );
  }, [selectedCourseName, cMet, masterCourseList]);

  const parsedTime = useMemo(() => parseAndValidateRunTime(runTimeText), [runTimeText]);

  const durationSanity = useMemo(
    () =>
      checkRunTimeAgainstClipDuration(
        parsedTime.ok ? parsedTime.seconds : null,
        videoDurationSec ?? uploadedClipMeta?.durationSec ?? null,
      ),
    [parsedTime, videoDurationSec, uploadedClipMeta?.durationSec],
  );

  const projectedRunPreview = useMemo(() => {
    if (!matchedCourseData?.name || !parsedTime.ok || (division !== "M" && division !== "F")) return null;
    const sec = parsedTime.seconds;
    const cKey = matchedCourseData.name.toUpperCase();
    const records =
      (division === "F" ? courseRecords_F_AT?.[cKey] : courseRecords_M_AT?.[cKey]) || [];
    const rawCr =
      division === "F"
        ? matchedCourseData.allTimeFRecord || matchedCourseData.fRecord
        : matchedCourseData.allTimeMRecord || matchedCourseData.mRecord;
    const existingCr =
      typeof rawCr === "number" && Number.isFinite(rawCr) && rawCr > 0
        ? rawCr
        : records[0]?.time && records[0].time > 0
          ? records[0].time
          : undefined;

    const effectiveCr = existingCr ? Math.min(existingCr, sec) : sec;
    const projectedLq = Math.min(100, (effectiveCr / sec) * 100);
    const beatsCr = !existingCr || sec < existingCr;
    const tiesCr =
      Boolean(existingCr) && Math.abs(sec - (existingCr as number)) < 0.0001;
    const projectedRank =
      records.length > 0
        ? computeSimulatedPlacement(sec, records, existingCr)
        : beatsCr || tiesCr
          ? 1
          : null;

    const pKey = playerName.trim() ? normalizeName(playerName.trim()) : "";
    const courseHistory = courseRunsHistory?.[cKey] || [];
    const hadPriorRun = Boolean(
      pKey &&
        (lbAT?.M?.[cKey]?.[pKey] !== undefined ||
          lbAT?.F?.[cKey]?.[pKey] !== undefined ||
          courseHistory.some((h) => h.pKey === pKey) ||
          records.some((r) => normalizeName(r.name || "") === pKey)),
    );
    const prevDivTime = pKey
      ? (division === "F" ? lbAT?.F?.[cKey]?.[pKey] : lbAT?.M?.[cKey]?.[pKey])
      : undefined;
    const prevSeasonTime = pKey
      ? (division === "F"
          ? lbSeason26?.F?.[cKey]?.[pKey]
          : lbSeason26?.M?.[cKey]?.[pKey])
      : undefined;
    const alreadyHeldCr = Boolean(
      typeof prevDivTime === "number" &&
        typeof existingCr === "number" &&
        Math.abs(prevDivTime - existingCr) < 0.0001,
    );

    const normalizedRunDate = normalizeCalendarDateString(runDate) || runDate;
    const sameDayPlayerRuns =
      pKey && normalizedRunDate
        ? courseHistory.filter(
            (h) =>
              h.pKey === pKey &&
              (normalizeCalendarDateString(h.date) || h.date) ===
                normalizedRunDate,
          )
        : [];
    const isExactSameDayDuplicate = sameDayPlayerRuns.some(
      (h) => typeof h.time === "number" && Math.abs(h.time - sec) < 0.005,
    );
    const bestSameDayTime = sameDayPlayerRuns.reduce<number | null>(
      (best, h) =>
        typeof h.time === "number" && Number.isFinite(h.time) && h.time > 0
          ? best === null
            ? h.time
            : Math.min(best, h.time)
          : best,
      null,
    );
    const isSlowerSameDayRepeat =
      !isExactSameDayDuplicate &&
      bestSameDayTime !== null &&
      sec >= bestSameDayTime - 0.0005;

    const hasPrevPb =
      typeof prevDivTime === "number" &&
      Number.isFinite(prevDivTime) &&
      prevDivTime > 0;
    const beatsPb = hasPrevPb && sec < (prevDivTime as number) - 0.0005;
    const pbImprovementSec = beatsPb ? (prevDivTime as number) - sec : 0;
    const isSeasonalRenewal = Boolean(
      hadPriorRun &&
        prevSeasonTime === undefined &&
        normalizedRunDate.startsWith(`${ACTIVE_SEASON_LABEL}-`),
    );
    const isSlowerRepeat =
      hasPrevPb && !beatsPb && !beatsCr && !tiesCr && !isSeasonalRenewal;

    const incentives = computeRunIncentivePreview({
      seconds: sec,
      division,
      hadPriorRun,
      alreadyHeldCr,
      isProjectedCr: beatsCr || tiesCr,
    });

    return {
      projectedLq,
      beatsCr,
      tiesCr,
      projectedRank,
      incentives,
      prevDivTime: hasPrevPb ? (prevDivTime as number) : null,
      beatsPb,
      pbImprovementSec,
      isSeasonalRenewal,
      isSlowerRepeat,
      isExactSameDayDuplicate,
      isSlowerSameDayRepeat,
      bestSameDayTime,
      normalizedRunDate,
    };
  }, [
    matchedCourseData,
    parsedTime,
    division,
    courseRecords_F_AT,
    courseRecords_M_AT,
    playerName,
    lbAT,
    lbSeason26,
    courseRunsHistory,
    runDate,
  ]);

  const skoolAuditUrl = useMemo(() => forwardStoredUtms(CONFIG.LINKS.SKOOL_AUDIT), []);

  const handleCopyFallbackTemplate = async () => {
    const text = buildAuditPostTemplate({
      athleteName: playerName.trim() || undefined,
      courseName: selectedCourseName || undefined,
      location: selectedCourseLocation || undefined,
      runTimeSec: parsedTime.ok ? parsedTime.seconds : undefined,
      division: division === "F" ? "F" : "M",
      videoUrl: videoUrl.trim() || undefined,
    });
    const ok = await copyTextWithFallback(text, { syncFirst: true });
    if (ok) {
      setCopiedFallback(true);
      window.setTimeout(() => setCopiedFallback(false), 2000);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (showOptionalDetails) {
      setShowOptionalDetails(false);
      return;
    }
    onPrimaryAction();
  };

  const timeTargetPlaceholder = useMemo(() => {
    if (!matchedCourseData?.name || (division !== "M" && division !== "F")) {
      return "0.00";
    }
    const cKey = matchedCourseData.name.toUpperCase();
    const records = (
      (division === "F" ? courseRecords_F_AT?.[cKey] : courseRecords_M_AT?.[cKey]) ||
      []
    ).filter((r) => !r.isInterim && r.time > 0);
    const pKey = playerName.trim() ? normalizeName(playerName.trim()) : "";
    const myRec = pKey
      ? records.find((r) => (r.pKey || normalizeName(r.name || "")) === pKey)
      : undefined;
    if (myRec && myRec.rank > 1) {
      let nextBetter: CourseRecordEntry | null = null;
      for (const r of records) {
        const rKey = r.pKey || normalizeName(r.name || "");
        if (rKey !== pKey && r.time < myRec.time) {
          if (!nextBetter || r.time > nextBetter.time) {
            nextBetter = r;
          }
        }
      }
      if (nextBetter) {
        return `Beat ${nextBetter.time.toFixed(2)} (#${nextBetter.rank})`;
      }
    }
    const rawCr =
      division === "F"
        ? matchedCourseData.allTimeFRecord || matchedCourseData.fRecord
        : matchedCourseData.allTimeMRecord || matchedCourseData.mRecord;
    const cr =
      typeof rawCr === "number" && Number.isFinite(rawCr) && rawCr > 0
        ? rawCr
        : records[0]?.time;
    if (typeof cr === "number" && Number.isFinite(cr) && cr > 0) {
      return `0.00 · CR ${cr.toFixed(2)}`;
    }
    return "0.00";
  }, [
    matchedCourseData,
    division,
    courseRecords_F_AT,
    courseRecords_M_AT,
    playerName,
  ]);

  const hasCoursePopoutContent = Boolean(
    !selectedCourseName &&
      courseMenuOpen &&
      (matchingCourses.length > 0 ||
        (courseQuery.trim().length >= 2 && matchingCourses.length === 0) ||
        (nearbySuggestions.length > 0 && !courseQuery.trim()) ||
        (lastViewedCourseSuggestion && !courseQuery.trim()) ||
        nearMeNote),
  );

  return (
    <form id={formId} onSubmit={handleFormSubmit} className="relative space-y-2.5" noValidate>
      {/* Contextual Locked Course Strip (when opened directly from a Course, Map, or Lab) */}
      {isCourseLocked && selectedCourseName && (
        <div
          className={cn(
            "rounded-xl border px-3 py-1.5 flex items-center justify-between gap-2",
            isDark
              ? "bg-zinc-900/80 border-white/[0.08]"
              : "bg-zinc-50 border-black/[0.08]",
          )}
        >
          <div className="min-w-0 flex items-center gap-1.5 text-xs">
            <MapPin size={13} className="text-orange-500 shrink-0" />
            <span className="font-display font-black uppercase tracking-tight truncate">
              {selectedCourseName}
            </span>
            {selectedCourseLocation && (
              <>
                <span aria-hidden="true" className="opacity-35 shrink-0">
                  ·
                </span>
                <span className={cn("truncate", bodyTextCls)}>
                  {selectedCourseLocation}
                </span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setGpsMatchedDistanceM(null);
              onUnlockCourse?.();
            }}
            className={cn(
              "min-h-[34px] px-2 -mr-1 rounded-lg font-mono text-[10px] font-black uppercase tracking-wider hover:underline shrink-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
              isDark ? "text-orange-400" : "text-orange-700",
            )}
          >
            Change
          </button>
        </div>
      )}

      {/* Video Proof */}
      <VideoProofField
        id="asr-submit-run-video"
        label="Video Proof"
        urlValue={videoUrl}
        onUrlChange={onVideoUrlChange}
        startAtText={startAtText}
        onStartAtChange={onStartAtChange}
        capabilities={capabilities}
        capabilitiesLoading={capabilitiesLoading}
        uploadedClipMeta={uploadedClipMeta}
        onUploadedClipMetaChange={(nextMeta) => {
          if (!nextMeta) {
            onTimingMarksChange?.(null);
          }
          onUploadedClipMetaChange(nextMeta);
        }}
        uploadController={uploadController}
        onPreviewVideo={onPreviewVideo}
        courseContext={selectedCourseName}
        playerContext={playerName}
        isDark={isDark}
        inputCls={inputCls}
        labelCls={labelCls}
        bodyTextCls={bodyTextCls}
      />

      {/* Target Course Selector (hidden when locked into a pre-selected course context) */}
      {!(isCourseLocked && selectedCourseName) && (
        <div className="space-y-1">
          <div className="min-h-[22px] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className={labelCls}>Course</span>
              {gpsMatchedDistanceM !== null && selectedCourseName && (
                <span className={cn("text-[11px] truncate tabular-nums", bodyTextCls)}>
                  · Clip GPS · {gpsMatchedDistanceM}m
                </span>
              )}
            </div>
            {!selectedCourseName && (
              <button
                type="button"
                onClick={handleFindCoursesNearMe}
                disabled={isLocatingNearMe}
                className={cn(
                  "min-h-[28px] px-1 text-[11px] font-mono font-bold uppercase tracking-wider hover:underline inline-flex items-center gap-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded",
                  isDark ? "text-orange-400" : "text-orange-700",
                )}
              >
                <LocateFixed
                  size={12}
                  className={cn(isLocatingNearMe && "animate-spin")}
                />
                <span>{isLocatingNearMe ? "Locating..." : "Near Me"}</span>
              </button>
            )}
          </div>

          {selectedCourseName ? (
            <div
              className={cn(
                "min-h-[42px] rounded-xl border px-3 py-1.5 flex items-center justify-between gap-2",
                isDark
                  ? "bg-orange-500/10 border-orange-500/30"
                  : "bg-orange-50 border-orange-200",
              )}
            >
              <div className="min-w-0 flex items-center gap-1.5">
                <span className="font-display text-sm font-black uppercase tracking-tight truncate">
                  {selectedCourseName}
                </span>
                {selectedCourseLocation && (
                  <>
                    <span aria-hidden="true" className="opacity-35 shrink-0">
                      ·
                    </span>
                    <span className={cn("text-[11px] truncate", bodyTextCls)}>
                      {selectedCourseLocation}
                    </span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  onClearCourse();
                  setGpsMatchedDistanceM(null);
                  setCourseQuery("");
                }}
                aria-label="Change selected course"
                className={cn(
                  "min-w-[38px] min-h-[38px] -mr-1.5 rounded-lg flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isDark
                    ? "text-zinc-400 hover:text-white hover:bg-white/10"
                    : "text-zinc-500 hover:text-zinc-900 hover:bg-black/5",
                )}
              >
                <X size={15} />
              </button>
            </div>
          ) : (
            <div
              className="relative"
              onFocusCapture={() => setCourseMenuOpen(true)}
              onBlurCapture={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  window.setTimeout(() => setCourseMenuOpen(false), 150);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape" && courseMenuOpen) {
                  e.stopPropagation();
                  setCourseMenuOpen(false);
                }
              }}
            >
              <ASRSearchInput
                value={courseQuery}
                onChange={(
                  e: React.ChangeEvent<HTMLInputElement> | { target: { value: string } },
                ) => {
                  setCourseQuery(e.target.value);
                  setHighlightedCourseIdx(0);
                  setNearMeNote(null);
                  setCourseMenuOpen(true);
                }}
                onKeyDown={(e) => {
                  if (courseMenuOpen && matchingCourses.length > 0) {
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setHighlightedCourseIdx((i) => (i + 1) % matchingCourses.length);
                      return;
                    }
                    if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setHighlightedCourseIdx(
                        (i) => (i - 1 + matchingCourses.length) % matchingCourses.length,
                      );
                      return;
                    }
                    if (e.key === "Enter") {
                      e.preventDefault();
                      const chosen =
                        matchingCourses[
                          Math.min(highlightedCourseIdx, matchingCourses.length - 1)
                        ];
                      if (chosen) {
                        const loc = formatLocation(chosen);
                        setGpsMatchedDistanceM(null);
                        onSelectCourse(chosen.name, loc || undefined);
                        setCourseQuery("");
                        setCourseMenuOpen(false);
                      }
                      return;
                    }
                  } else if (
                    e.key === "Enter" &&
                    courseQuery.trim().length >= 2 &&
                    matchingCourses.length === 0
                  ) {
                    e.preventDefault();
                  }
                }}
                placeholder={courseSearchPlaceholder}
                ariaLabel="Search ASR courses"
                theme={theme}
              />

              {/* Zero-Layout-Shift Floating Course & GPS Suggestions Overlay */}
              {hasCoursePopoutContent && (
                <div
                  className={cn(
                    "absolute left-0 right-0 top-full mt-1 z-30 max-h-44 overflow-y-auto rounded-xl border divide-y shadow-2xl",
                    isDark
                      ? "bg-zinc-950 border-white/[0.14] divide-white/[0.06]"
                      : "bg-white border-black/[0.14] divide-black/[0.06]",
                  )}
                >
                  {nearbySuggestions.length > 0 &&
                    !courseQuery.trim() &&
                    nearbySuggestions.map((m) => {
                      const loc = formatLocation(m.course);
                      return (
                        <button
                          key={m.course.name}
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            setGpsMatchedDistanceM(null);
                            onSelectCourse(m.course.name, loc || undefined);
                            setCourseMenuOpen(false);
                          }}
                          className={cn(
                            "w-full min-h-[42px] px-3 py-1.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer",
                            isDark ? "hover:bg-white/[0.05]" : "hover:bg-black/[0.03]",
                          )}
                        >
                          <div className="min-w-0 flex items-center gap-1.5">
                            <MapPin size={12} className="text-orange-500 shrink-0" />
                            <span className="text-xs font-black uppercase tracking-tight truncate">
                              {m.course.name}
                            </span>
                          </div>
                          <span className="font-mono text-[10px] font-bold uppercase opacity-65 shrink-0 tabular-nums">
                            {m.distanceMeters >= 1000
                              ? `${(m.distanceMeters / 1000).toFixed(1)}km`
                              : `${m.distanceMeters}m`}
                          </span>
                        </button>
                      );
                    })}

                  {nearbySuggestions.length === 0 &&
                    lastViewedCourseSuggestion &&
                    !courseQuery.trim() && (() => {
                      const loc = formatLocation(lastViewedCourseSuggestion);
                      return (
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            setGpsMatchedDistanceM(null);
                            onSelectCourse(
                              lastViewedCourseSuggestion.name,
                              loc || undefined,
                            );
                            setCourseMenuOpen(false);
                          }}
                          className={cn(
                            "w-full min-h-[42px] px-3 py-1.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer",
                            isDark ? "hover:bg-white/[0.05]" : "hover:bg-black/[0.03]",
                          )}
                        >
                          <div className="min-w-0 flex items-center gap-1.5">
                            <MapPin size={12} className="text-orange-500 shrink-0" />
                            <span className="text-xs font-black uppercase tracking-tight truncate">
                              {lastViewedCourseSuggestion.name}
                            </span>
                          </div>
                          <span className="font-mono text-[10px] font-bold uppercase opacity-65 shrink-0">
                            Last viewed
                          </span>
                        </button>
                      );
                    })()}

                  {nearMeNote && !courseQuery.trim() && (
                    <div className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                      <span className={cn("truncate", bodyTextCls)}>{nearMeNote}</span>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setCourseMenuOpen(false);
                          onSwitchToNewCourse(undefined, detectedVideoCoords || undefined);
                        }}
                        className={cn(
                          "shrink-0 font-mono text-[11px] font-black uppercase tracking-wider hover:underline inline-flex items-center gap-1 cursor-pointer",
                          isDark ? "text-orange-400" : "text-orange-700",
                        )}
                      >
                        <span>Set Course</span>
                        <ArrowRight size={11} strokeWidth={2.5} className="shrink-0" />
                      </button>
                    </div>
                  )}

                  {matchingCourses.map((c, idx) => {
                    const loc = formatLocation(c);
                    const rawDivCr =
                      division === "F"
                        ? c.allTimeFRecord || c.fRecord
                        : c.allTimeMRecord || c.mRecord;
                    const hasDivCr =
                      typeof rawDivCr === "number" &&
                      Number.isFinite(rawDivCr) &&
                      rawDivCr > 0;
                    const isHighlighted = idx === highlightedCourseIdx;
                    return (
                      <button
                        key={c.name}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onMouseEnter={() => setHighlightedCourseIdx(idx)}
                        onClick={() => {
                          setGpsMatchedDistanceM(null);
                          onSelectCourse(c.name, loc || undefined);
                          setCourseQuery("");
                          setCourseMenuOpen(false);
                        }}
                        className={cn(
                          "w-full min-h-[42px] px-3 py-1.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500",
                          isHighlighted
                            ? isDark
                              ? "bg-white/[0.07]"
                              : "bg-black/[0.05]"
                            : isDark
                              ? "hover:bg-white/[0.05]"
                              : "hover:bg-black/[0.03]",
                        )}
                      >
                        <div className="min-w-0 flex items-center gap-1.5">
                          <span className="text-xs font-black uppercase tracking-tight truncate">
                            {c.name}
                          </span>
                          {loc && (
                            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 truncate">
                              · {loc}
                            </span>
                          )}
                        </div>
                        <span
                          className={cn(
                            "shrink-0 font-mono text-[10px] font-black uppercase tracking-wider tabular-nums",
                            hasDivCr
                              ? isDark
                                ? "text-emerald-400"
                                : "text-emerald-700"
                              : isDark
                                ? "text-orange-400"
                                : "text-orange-700",
                          )}
                        >
                          {hasDivCr ? `${rawDivCr!.toFixed(2)} CR` : "UNRUN"}
                        </span>
                      </button>
                    );
                  })}

                  {courseQuery.trim().length >= 2 && matchingCourses.length === 0 && (
                    <div className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                      <span className="opacity-75 truncate">
                        No match for &ldquo;{courseQuery.trim()}&rdquo;.
                      </span>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setCourseMenuOpen(false);
                          onSwitchToNewCourse(
                            courseQuery.trim(),
                            detectedVideoCoords || undefined,
                          );
                        }}
                        className={cn(
                          "min-h-[36px] px-1.5 shrink-0 font-mono text-[11px] font-black uppercase tracking-wider hover:underline inline-flex items-center gap-1 cursor-pointer",
                          isDark ? "text-orange-400" : "text-orange-700",
                        )}
                      >
                        <span>Set New Course</span>
                        <ArrowRight size={11} strokeWidth={2.5} className="shrink-0" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* 1-Tap New-Course Bridge when Clip GPS detects an unmapped spot (>200m from all ASR courses) */}
              {detectedVideoCoords &&
                clipNearbySuggestions.length === 0 &&
                !courseQuery.trim() && (
                  <div
                    className={cn(
                      "mt-1 rounded-xl border px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]",
                      isDark
                        ? "bg-orange-500/[0.08] border-orange-500/30 text-zinc-200"
                        : "bg-orange-50 border-orange-200 text-zinc-800",
                    )}
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <MapPin size={12} className="text-orange-500 shrink-0" />
                      <span className="truncate">No ASR course at clip GPS</span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onSwitchToNewCourse(undefined, detectedVideoCoords)
                      }
                      className={cn(
                        "shrink-0 font-mono text-[10px] font-black uppercase tracking-wider hover:underline inline-flex items-center gap-1 cursor-pointer",
                        isDark ? "text-orange-400" : "text-orange-700",
                      )}
                    >
                      <span>Set New Course Here</span>
                      <ArrowRight size={11} strokeWidth={2.5} className="shrink-0" />
                    </button>
                  </div>
                )}
            </div>
          )}
        </div>
      )}

      {/* Time + Zero-Layout-Shift Header Slot (Lab Stopwatch trigger OR Live Projected LQ / 🔥 / 🪙) */}
      <div className="space-y-1">
        <div className="min-h-[22px] flex items-center justify-between gap-2">
          <label htmlFor="asr-submit-run-time" className={cn(labelCls, "shrink-0")}>
            Time
          </label>

          {projectedRunPreview ? (
            <div
              role="status"
              data-testid="projected-run-preview"
              className={cn(
                "min-w-0 font-mono text-[11px] font-black uppercase tracking-tight tabular-nums truncate",
                projectedRunPreview.isExactSameDayDuplicate ||
                  projectedRunPreview.isSlowerSameDayRepeat ||
                  projectedRunPreview.beatsCr ||
                  projectedRunPreview.tiesCr
                  ? isDark
                    ? "text-amber-400"
                    : "text-amber-700"
                  : projectedRunPreview.isSlowerRepeat
                    ? bodyTextCls
                    : isDark
                      ? "text-emerald-400"
                      : "text-emerald-700",
              )}
            >
              {projectedRunPreview.isExactSameDayDuplicate ? (
                <span>
                  ALREADY LOGGED {projectedRunPreview.normalizedRunDate}
                </span>
              ) : projectedRunPreview.isSlowerSameDayRepeat &&
                projectedRunPreview.bestSameDayTime !== null ? (
                <span>
                  LOGGED {projectedRunPreview.normalizedRunDate} (
                  {projectedRunPreview.bestSameDayTime.toFixed(2)} BEST)
                </span>
              ) : (
                <>
                  <span>
                    {projectedRunPreview.beatsCr
                      ? "NEW CR"
                      : projectedRunPreview.tiesCr
                        ? "CR TIE"
                        : projectedRunPreview.beatsPb
                          ? `NEW PB (-${projectedRunPreview.pbImprovementSec.toFixed(2)})`
                          : projectedRunPreview.isSeasonalRenewal
                            ? `${ACTIVE_SEASON_LABEL} RENEWAL`
                            : projectedRunPreview.isSlowerRepeat &&
                                projectedRunPreview.prevDivTime !== null
                              ? `PB ${projectedRunPreview.prevDivTime.toFixed(2)} · REPEAT`
                              : projectedRunPreview.projectedRank !== null
                                ? `#${projectedRunPreview.projectedRank}`
                                : "SCORE"}
                  </span>
                  <span aria-hidden="true"> · </span>
                  <span>{projectedRunPreview.projectedLq.toFixed(2)} LQ</span>
                  {projectedRunPreview.incentives.fireEmojis && (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span>{projectedRunPreview.incentives.fireEmojis}</span>
                    </>
                  )}
                </>
              )}
            </div>
          ) : !hasLabDraft && !isExternalVideoLink ? (
            <button
              type="button"
              onClick={() => setIsQuickTimerOpen(true)}
              aria-label="Frame-time clip in ASR Video Lab"
              title="Scrub clip frame-by-frame to mark Start and Stop contact"
              className={cn(
                "min-h-[32px] px-1.5 -mr-1 rounded-lg font-mono text-[11px] font-bold uppercase tracking-wider hover:underline inline-flex items-center gap-1 shrink-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                isDark ? "text-orange-400" : "text-orange-700",
              )}
            >
              <Timer size={12} className="shrink-0" />
              <span>{activeLocalFile ? "Time Clip" : "Frame-Time Clip"}</span>
            </button>
          ) : null}
        </div>

        <div className="relative">
          <input
            id="asr-submit-run-time"
            type="text"
            inputMode="decimal"
            value={runTimeText}
            onChange={(e) => onRunTimeChange(e.target.value)}
            onBlur={() => {
              const v = parseAndValidateRunTime(runTimeText);
              if (v.ok) {
                onRunTimeChange(v.formatted);
              }
            }}
            placeholder={timeTargetPlaceholder}
            aria-label="Time in seconds"
            className={cn(
              inputCls.replace(/\bpx-\S+\b/g, ""),
              "pl-3.5 font-mono font-bold tabular-nums",
              activeLocalFile && (projectedRunPreview || Boolean(runTimeText.trim()))
                ? "pr-20"
                : "pr-12",
            )}
          />
          {activeLocalFile && (projectedRunPreview || Boolean(runTimeText.trim())) && (
            <button
              type="button"
              onClick={() => setIsQuickTimerOpen(true)}
              aria-label="Re-open frame-by-frame clip timer"
              title="Frame-time clip"
              className={cn(
                "absolute right-11 top-1/2 -translate-y-1/2 min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center hover:bg-orange-500/10 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                isDark ? "text-orange-400" : "text-orange-700",
              )}
            >
              <Timer size={14} />
            </button>
          )}
          <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-xs font-black uppercase opacity-50">
            SEC
          </span>
        </div>

        {durationSanity.mismatch && (
          <div
            role="status"
            className={cn(
              "rounded-xl border px-3 py-2 text-xs flex items-center justify-between gap-2",
              isDark
                ? "bg-amber-500/12 border-amber-500/35 text-amber-200"
                : "bg-amber-50 border-amber-300 text-amber-950",
            )}
          >
            <span className="leading-snug tabular-nums">
              Time ({parsedTime.ok ? parsedTime.formatted : runTimeText}) exceeds clip length ({durationSanity.clipDurationFormatted}).
            </span>
            {durationSanity.suggestedDecimal && (
              <button
                type="button"
                onClick={() => onRunTimeChange(durationSanity.suggestedDecimal!)}
                className="shrink-0 min-h-[36px] px-2.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white font-mono text-[10px] font-black uppercase tracking-wider tabular-nums cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
              >
                Use {durationSanity.suggestedDecimal}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Player & Division */}
      <div className="space-y-1">
        <label htmlFor="asr-submit-player-name" className={labelCls}>
          Player
        </label>
        <div className="flex items-center gap-2">
          <PersonAutocompleteInput
            id="asr-submit-player-name"
            value={playerName}
            onChange={onPlayerNameChange}
            onSelectPerson={(person) => {
              if (person.gender === "M" || person.gender === "F") {
                onDivisionChange(person.gender);
              }
            }}
            people={personSuggestions}
            placeholder="Player name"
            ariaLabel="Player name"
            dropdownPlacement="top"
            isDark={isDark}
            inputCls={inputCls}
            className="flex-1 min-w-0"
          />
          <DivisionSegmentedControl
            ariaLabel="Division"
            theme={theme}
            value={division}
            onChange={onDivisionChange}
            highlightUnselected
          />
        </div>
      </div>

      {/* Labeled Main-Screen Date + Zero-Scroll Optional Popout Trigger */}
      <div className="space-y-1">
        <div className="min-h-[18px] flex items-center justify-between gap-2">
          <label htmlFor="asr-submit-run-date" className={cn(labelCls, "shrink-0")}>
            Date
            {dateAutoFromClip && (
              <span className="text-emerald-500 font-normal"> · From Clip</span>
            )}
          </label>
        </div>
        <div className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-2 items-stretch">
          <div
            className={cn(
              "relative z-0 flex items-center min-w-0 w-full min-h-[42px] overflow-hidden rounded-xl border transition-colors focus-within:border-orange-500",
              isDark
                ? "bg-zinc-900/90 border-white/[0.1] text-white"
                : "bg-white border-black/[0.12] text-zinc-900",
              dateAutoFromClip && "border-emerald-500/45",
            )}
          >
            <input
              id="asr-submit-run-date"
              type="date"
              value={runDate}
              max={todayIso}
              onChange={(e) => {
                onClearDateAutoFromClip?.();
                onRunDateChange(e.target.value);
              }}
              aria-label="Run date"
              title={
                dateAutoFromClip
                  ? "Run date auto-detected from clip metadata"
                  : "Run date"
              }
              className="asr-date-input w-full min-w-0 max-w-full border-0 bg-transparent px-2.5 text-[16px] font-mono font-medium text-inherit outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowOptionalDetails(true)}
            aria-label="Optional: Camera person, Shoes, & Camera"
            className={cn(
              "relative z-10 min-w-0 min-h-[42px] px-2.5 sm:px-3 rounded-xl border font-mono text-[11px] font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 tabular-nums whitespace-nowrap",
              optionalFilledCount > 0
                ? isDark
                  ? "bg-orange-500/15 border-orange-500/35 text-orange-300"
                  : "bg-orange-50 border-orange-300 text-orange-800"
                : isDark
                  ? "bg-zinc-900/90 border-white/[0.1] text-zinc-300 hover:border-white/[0.2]"
                  : "bg-zinc-50 border-black/[0.1] text-zinc-700 hover:border-black/[0.2]",
            )}
          >
            <SlidersHorizontal size={13} className="text-orange-500 shrink-0" />
            <span>
              {optionalFilledCount > 0
                ? `Optional · +${optionalFilledCount}`
                : "Optional"}
            </span>
          </button>
        </div>
      </div>

      {/* Upward Floating Overlay Popout for Camera person, Shoes, & Camera (0px modal height growth) */}
      {showOptionalDetails && (
        <>
          <div
            className="absolute -inset-2 z-30 rounded-xl bg-black/45"
            onClick={() => setShowOptionalDetails(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-label="Optional info"
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setShowOptionalDetails(false);
              }
            }}
            className={cn(
              "absolute inset-x-0 bottom-0 z-40 rounded-2xl border p-3.5 space-y-2.5 shadow-2xl",
              isDark
                ? "bg-[#09090d] border-white/[0.14]"
                : "bg-white border-black/[0.14]",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className={cn(labelCls, "mb-0")}>Optional info</span>
              <button
                type="button"
                onClick={() => setShowOptionalDetails(false)}
                className="min-h-[36px] px-3 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-mono text-[11px] font-black uppercase tracking-wider cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
              >
                DONE
              </button>
            </div>

            <PersonAutocompleteInput
              id="asr-submit-run-filmer"
              value={filmer}
              onChange={onFilmerChange}
              people={personSuggestions}
              placeholder="Camera person"
              ariaLabel="Camera person"
              dropdownPlacement="top"
              isDark={isDark}
              inputCls={cn(
                inputCls,
                "min-h-[44px]",
                isDark ? "bg-transparent border-white/[0.12]" : "bg-white border-black/[0.12]",
              )}
            />

            <input
              type="text"
              value={shoes}
              onChange={(e) => onShoesChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  setShowOptionalDetails(false);
                }
              }}
              placeholder="Shoes"
              aria-label="Shoes worn"
              className={cn(
                inputCls,
                "min-h-[44px]",
                isDark ? "bg-transparent border-white/[0.12]" : "bg-white border-black/[0.12]",
              )}
            />

            <input
              type="text"
              value={camera}
              onChange={(e) => onCameraChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  setShowOptionalDetails(false);
                }
              }}
              placeholder="Camera"
              aria-label="Camera used"
              className={cn(
                inputCls,
                "min-h-[44px]",
                isDark ? "bg-transparent border-white/[0.12]" : "bg-white border-black/[0.12]",
              )}
            />
          </div>
        </>
      )}

      <QuickFrameTimerModal
        isOpen={isQuickTimerOpen}
        file={activeLocalFile}
        detectedFps={uploadController.state.detectedFps}
        initialMarks={timingMarks}
        onFileSelected={(chosen) => {
          onTimingMarksChange?.(null);
          void uploadController.startFileUpload(chosen, {
            course: selectedCourseName,
            player: playerName,
          });
        }}
        onApplyTime={(formatted, marks) => {
          onRunTimeChange(formatted);
          onTimingMarksChange?.(marks);
        }}
        onOpenFullLab={() => {
          setIsQuickTimerOpen(false);
          onOpenVideoLab();
        }}
        onClose={() => setIsQuickTimerOpen(false)}
      />

      {/* Error & Fallback Banner */}
      {submitError && (
        <div
          role="alert"
          className={cn(
            "rounded-xl border p-3 space-y-2 text-xs",
            isDark
              ? "bg-rose-500/10 border-rose-500/35 text-rose-200"
              : "bg-rose-50 border-rose-300 text-rose-900",
          )}
        >
          <div className="flex items-start gap-2">
            <AlertCircle size={15} className="text-rose-500 shrink-0 mt-0.5" />
            <span className="leading-snug">{submitError}</span>
          </div>

          {webhookFallbackNeeded && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleCopyFallbackTemplate()}
                className={cn(
                  "min-h-[44px] px-2.5 rounded-lg border font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer",
                  isDark
                    ? "bg-zinc-950 border-white/15 text-zinc-100"
                    : "bg-white border-black/15 text-zinc-900",
                )}
              >
                {copiedFallback ? (
                  <Check size={13} className="text-emerald-500" />
                ) : (
                  <Copy size={13} />
                )}
                <span>{copiedFallback ? "Copied" : "Copy Details"}</span>
              </button>
              <a
                href={skoolAuditUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  trackEvent("outbound_click", {
                    link_url: skoolAuditUrl,
                    link_type: "submit_run_skool_fallback",
                  });
                  void handleCopyFallbackTemplate();
                }}
                className="min-h-[44px] px-2.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5"
              >
                <span>Post in Skool</span>
                <ArrowUpRight size={13} />
              </a>
            </div>
          )}
        </div>
      )}
    </form>
  );
}
