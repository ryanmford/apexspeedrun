import {
  Suspense,
  lazy,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Loader2,
  Minimize2,
  RotateCcw,
  WifiOff,
} from "lucide-react";
import { fetchCourseDetail } from "../../hooks/useASRData";
import { useLocalReceiptsSummary } from "../../hooks/useLocalReceiptsSummary";
import { consumeModalHistorySlotForNavigation } from "../../hooks/useModalBehavior";
import { useOnlineStatus } from "../../hooks/useOnlineStatus";
import { computeSimulatedPlacement } from "../../lib/asr-simulation";
import {
  ACTIVE_SEASON_LABEL,
  cn,
  createSlug,
  formatLocation,
  normalizeName,
} from "../../lib/asr-utils";
import {
  buildPersonSuggestions,
  extractCoursePins,
  reverseGeocodeMapbox,
} from "../../lib/submit-geo";
import {
  clearSubmitDraft,
  computeRunIncentivePreview,
  createSubmissionId,
  createTimeoutSignal,
  formatLocalIsoDate,
  getCachedSubmitCapabilities,
  getDirectAppsScriptUrl,
  getSubmitApiUrl,
  getSubmitRequestTimeoutMs,
  isDirectWebhookMode,
  loadLastSubmitter,
  loadSubmitDraft,
  parseAndFormatCoordinates,
  parseAndValidateRunTime,
  parseMediaTimestampSeconds,
  prefetchSubmitCapabilities,
  removeLocalReceipt,
  saveLastSubmitter,
  saveLocalReceipt,
  saveSubmitDraft,
  validateAndNormalizeVideoUrl,
  type CourseRunMode,
  type LocalSubmissionReceipt,
  type SubmitCapabilities,
  type UploadedClipMeta,
} from "../../lib/submission-utils";
import { setSubmitSessionReloadLock } from "../../lib/pwa-reload-guard";
import {
  useModalVideoUploads,
  type UploadSlotKey,
} from "../../lib/use-direct-video-upload";
import { isIsoDateArtifactOceanCoords } from "../../lib/video-metadata";
import { useAppStore } from "../../store/useAppStore";
import { useDataStore } from "../../store/useDataStore";
import { ThemeContext } from "../../theme-context";
import { saveCoarseHomeAnchor } from "../views/map/map-utils";
import { ASRModalShell } from "./ASRModalShell";
import { InspectorSegmentedControl } from "./ASRPrimitives";
import { MinimizedUploadPill } from "./submit/MinimizedUploadPill";
import type { QuickFrameTimerMarks } from "./submit/QuickFrameTimerModal";
import type { ReceiptImpactPreview } from "./submit/SubmitConfirmation";
import { SubmitRunForm } from "./submit/SubmitRunForm";
import {
  DEFAULT_PROPOSED_COURSE_LEVEL,
  normalizeProposedCourseRatingString,
  type VideoMetaDetected,
} from "./submit/types";

const SubmitCourseForm = lazy(() =>
  import("./submit/SubmitCourseForm").then((m) => ({ default: m.SubmitCourseForm })),
);
const SubmitConfirmation = lazy(() =>
  import("./submit/SubmitConfirmation").then((m) => ({
    default: m.SubmitConfirmation,
  })),
);
const SubmitReceiptsSection = lazy(() =>
  import("./submit/SubmitReceiptsSection").then((m) => ({
    default: m.SubmitReceiptsSection,
  })),
);

export function splitLocationParts(raw: string): {
  city: string;
  stateProv: string;
  country: string;
} {
  const parts = raw
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 3) {
    return {
      city: parts[0],
      stateProv: parts.slice(1, -1).join(", "),
      country: parts[parts.length - 1],
    };
  }
  if (parts.length === 2) {
    return {
      city: parts[0],
      stateProv: "",
      country: parts[1],
    };
  }
  return {
    city: parts[0] || "",
    stateProv: "",
    country: "",
  };
}

const EMPTY_SUBMIT_RECORD: Record<string, never> = {};
const EMPTY_SUBMIT_COURSES: never[] = [];
const EMPTY_SUBMIT_BOARDS = { M: {}, F: {} } as const;

export function ASRSubmitModal() {
  const navigate = useNavigate();
  const isOpen = useAppStore((s) => s.isSubmitModalOpen);
  const setIsOpen = useAppStore((s) => s.setIsSubmitModalOpen);
  const isMinimized = useAppStore((s) => s.isSubmitMinimized);
  const setIsMinimized = useAppStore((s) => s.setIsSubmitMinimized);
  const submitDraft = useAppStore((s) => s.submitDraft);
  const setSubmitDraft = useAppStore((s) => s.setSubmitDraft);
  const setPendingLabHandoff = useAppStore((s) => s.setPendingLabHandoff);
  const submitContext = useAppStore((s) => s.submitContext);
  const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);
  const openVideo = useAppStore((s) => s.openVideo);

  // When minimized for background XHR uploads (!isOpen), return stable empty refs so
  // unrelated background sheet/course hydrations do not re-render the hidden form tree.
  const atMet = useDataStore((s) => (isOpen ? s.atMet : EMPTY_SUBMIT_RECORD));
  const setterMet = useDataStore((s) =>
    isOpen ? s.setterMet : EMPTY_SUBMIT_RECORD,
  );
  const cMet = useDataStore((s) => (isOpen ? s.cMet : EMPTY_SUBMIT_RECORD));
  const masterCourseList = useDataStore((s) =>
    isOpen ? s.masterCourseList : EMPTY_SUBMIT_COURSES,
  );
  const courseRecords_M_AT = useDataStore((s) =>
    isOpen ? s.courseRecords_M_AT : EMPTY_SUBMIT_RECORD,
  );
  const courseRecords_F_AT = useDataStore((s) =>
    isOpen ? s.courseRecords_F_AT : EMPTY_SUBMIT_RECORD,
  );
  const courseRunsHistory = useDataStore((s) =>
    isOpen ? s.courseRunsHistory : EMPTY_SUBMIT_RECORD,
  );
  const lbAT = useDataStore((s) => (isOpen ? s.lbAT : EMPTY_SUBMIT_BOARDS));
  const lbSeason26 = useDataStore((s) =>
    isOpen ? s.lbSeason26 : EMPTY_SUBMIT_BOARDS,
  );
  const submissionStatuses = useDataStore((s) =>
    isOpen ? s.submissionStatuses : EMPTY_SUBMIT_RECORD,
  );
  const snapshotKind = useDataStore((s) => s.snapshotKind);
  const hydratedCourses = useDataStore((s) =>
    isOpen ? s.hydratedCourses : EMPTY_SUBMIT_RECORD,
  );
  const triggerRefresh = useDataStore((s) => s.triggerRefresh);

  const theme = (useContext(ThemeContext) || "dark") as "light" | "dark";
  const isDark = theme === "dark";

  const { receipts, summary: receiptCounts } = useLocalReceiptsSummary();

  // Capabilities state (SWR from cache + live background refresh)
  const [capabilities, setCapabilities] = useState<SubmitCapabilities>(
    () => getCachedSubmitCapabilities().capabilities,
  );
  const [capabilitiesLoading, setCapabilitiesLoading] = useState<boolean>(
    () => !getCachedSubmitCapabilities().isHydrated,
  );

  // Modal orchestration state
  const [submitMode, setSubmitMode] = useState<"run" | "course">("run");
  const [isCourseContextLocked, setIsCourseContextLocked] = useState(false);
  const [hasLabRunTimeOrigin, setHasLabRunTimeOrigin] = useState(false);
  const [receiptsOnlyView, setReceiptsOnlyView] = useState(false);
  const [completedReceipt, setCompletedReceipt] =
    useState<LocalSubmissionReceipt | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [webhookFallbackNeeded, setWebhookFallbackNeeded] = useState(false);
  const [queuedAutoSubmit, setQueuedAutoSubmit] = useState(false);
  const [networkRetryMode, setNetworkRetryMode] = useState<"run" | "course" | null>(
    null,
  );
  const pendingRunIdRef = useRef<string | null>(null);
  const pendingCourseIdRef = useRef<string | null>(null);
  const isOnline = useOnlineStatus();

  const [runTimingMarks, setRunTimingMarks] =
    useState<QuickFrameTimerMarks | null>(null);
  const [courseTimingMarks, setCourseTimingMarks] =
    useState<QuickFrameTimerMarks | null>(null);
  const [runDateAutoFromClip, setRunDateAutoFromClip] = useState(false);
  const [courseDateAutoFromClip, setCourseDateAutoFromClip] = useState(false);
  const [courseGpsAutoFromClip, setCourseGpsAutoFromClip] = useState(false);

  // Run form state
  const [selectedCourseName, setSelectedCourseName] = useState("");
  const [selectedCourseLocation, setSelectedCourseLocation] = useState("");
  const [runTimeText, setRunTimeText] = useState("");
  const [playerName, setPlayerName] = useState("");
  const [division, setDivision] = useState<"M" | "F" | "">("");
  const [videoUrl, setVideoUrl] = useState("");
  const [uploadedClipMeta, setUploadedClipMeta] =
    useState<UploadedClipMeta | null>(null);
  const [startAtText, setStartAtText] = useState("");
  const [runDate, setRunDate] = useState(() => formatLocalIsoDate());
  const [filmer, setFilmer] = useState("");
  const [shoes, setShoes] = useState("");
  const [camera, setCamera] = useState("");

  // New Course form state
  const [courseStep, setCourseStep] = useState<1 | 2 | 3>(1);
  const [courseRunMode, setCourseRunMode] = useState<CourseRunMode>("demo");
  const [courseVideoUrl, setCourseVideoUrl] = useState("");
  const [courseUploadedMeta, setCourseUploadedMeta] =
    useState<UploadedClipMeta | null>(null);
  const [courseStartAtText, setCourseStartAtText] = useState("");
  const [firstRunner, setFirstRunner] = useState("");
  const [firstRunnerDivision, setFirstRunnerDivision] = useState<"M" | "F" | "">("");
  const [courseRunTimeText, setCourseRunTimeText] = useState("");
  const [newCourseName, setNewCourseName] = useState("");
  const [coordsInput, setCoordsInput] = useState("");
  const [locationInput, setLocationInput] = useState("");
  const [courseType, setCourseType] = useState("Street");
  const [startType, setStartType] = useState<"open" | "closed">("open");
  const [rating, setRating] = useState(DEFAULT_PROPOSED_COURSE_LEVEL);
  const [leadSetters, setLeadSetters] = useState("");
  const [assistantSetters, setAssistantSetters] = useState("");
  const [dateSet, setDateSet] = useState(() => formatLocalIsoDate());
  const [courseFilmer, setCourseFilmer] = useState("");
  const [lengthM, setLengthM] = useState("");
  const [elevationM, setElevationM] = useState("");
  const [textures, setTextures] = useState("");
  const [interfaces, setInterfaces] = useState("");
  const [shape, setShape] = useState("");
  const [sessionAnchorCoords, setSessionAnchorCoords] = useState<
    [number, number] | null
  >(null);

  const wasSessionOpenRef = useRef(false);
  const lastConsumedDraftRef = useRef<unknown>(null);
  const lastConsumedContextRef = useRef<unknown>(null);

  // Live refs for async clip-metadata auto-fill callbacks
  const runDateRef = useRef(runDate);
  runDateRef.current = runDate;
  const dateSetRef = useRef(dateSet);
  dateSetRef.current = dateSet;
  const coordsInputRef = useRef(coordsInput);
  coordsInputRef.current = coordsInput;
  const locationInputRef = useRef(locationInput);
  locationInputRef.current = locationInput;

  const hydrateClipCoordsAndReverseGeocode = useCallback(
    (lat: number, lng: number) => {
      if (coordsInputRef.current.trim()) return;
      const formatted = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
      setCoordsInput(formatted);
      setCourseGpsAutoFromClip(true);
      if (!locationInputRef.current.trim()) {
        void reverseGeocodeMapbox(lat, lng).then((geo) => {
          if (geo?.formatted && !locationInputRef.current.trim()) {
            setLocationInput(geo.formatted);
          }
        });
      }
    },
    [],
  );

  const handleUploadMetaDetected = useCallback(
    (slot: UploadSlotKey, meta: VideoMetaDetected) => {
      const today = formatLocalIsoDate();
      if (meta.coords) {
        saveCoarseHomeAnchor([meta.coords.lat, meta.coords.lng]);
      }
      if (slot === "run") {
        if (
          meta.recordedDate &&
          (!runDateRef.current || runDateRef.current === today)
        ) {
          setRunDate(meta.recordedDate);
          if (meta.recordedDate !== today) {
            setRunDateAutoFromClip(true);
          }
        }
        return;
      }

      if (
        meta.recordedDate &&
        (!dateSetRef.current || dateSetRef.current === today)
      ) {
        setDateSet(meta.recordedDate);
        if (meta.recordedDate !== today) {
          setCourseDateAutoFromClip(true);
        }
      }
      if (meta.coords) {
        hydrateClipCoordsAndReverseGeocode(meta.coords.lat, meta.coords.lng);
      }
    },
    [hydrateClipCoordsAndReverseGeocode],
  );

  const handleUploadComplete = useCallback(
    (slot: UploadSlotKey, meta: UploadedClipMeta) => {
      if (slot === "run") {
        setUploadedClipMeta(meta);
        setVideoUrl(meta.url);
      } else {
        setCourseUploadedMeta(meta);
        setCourseVideoUrl(meta.url);
      }
    },
    [],
  );

  const {
    runController,
    courseController,
    runSnap,
    courseSnap,
    promoteSlot,
    resetAllUploads,
  } = useModalVideoUploads({
    capabilities,
    capabilitiesLoading,
    onMetaDetected: handleUploadMetaDetected,
    onUploadComplete: handleUploadComplete,
  });

  const pinnedAthleteProfile = useMemo(() => {
    if (!pinnedPlayerKey) return undefined;
    return atMet?.[pinnedPlayerKey];
  }, [pinnedPlayerKey, atMet]);

  const activeUploadSnap = submitMode === "course" ? courseSnap : runSnap;
  const displayUploadSnap = activeUploadSnap.isUploading
    ? activeUploadSnap
    : submitMode === "course"
      ? runSnap
      : courseSnap;
  const activeUploadError =
    submitMode === "course"
      ? courseController.state.error
      : runController.state.error;

  // Auto-expand minimized background pill if an upload or submit error happens
  useEffect(() => {
    if (
      isMinimized &&
      (submitError ||
        runController.state.error ||
        courseController.state.error)
    ) {
      setIsMinimized(false);
    }
  }, [
    isMinimized,
    submitError,
    runController.state.error,
    courseController.state.error,
    setIsMinimized,
  ]);

  // Prefetch direct-upload capabilities & lazy submit sub-flows on mount / modal open
  useEffect(() => {
    if (isOpen) {
      void import("./submit/SubmitCourseForm");
      void import("./submit/SubmitConfirmation");
    }
    let active = true;
    const cached = getCachedSubmitCapabilities();
    setCapabilities(cached.capabilities);
    setCapabilitiesLoading(!cached.isHydrated);

    void prefetchSubmitCapabilities(isOpen).then((fresh) => {
      if (!active) return;
      if (fresh) setCapabilities(fresh);
      setCapabilitiesLoading(false);
    });
    return () => {
      active = false;
    };
  }, [isOpen]);

  const resolveCanonicalCourse = useCallback(
    (rawName?: string | null, rawLoc?: string | null) => {
      const trimmed = (rawName || "").trim();
      if (!trimmed) return { name: "", location: (rawLoc || "").trim() };
      const upper = trimmed.toUpperCase();
      const slug = createSlug(trimmed);
      const match = (masterCourseList || []).find(
        (c) =>
          c?.name &&
          (c.name.toUpperCase() === upper ||
            (slug.length > 0 && createSlug(c.name) === slug)),
      );
      return {
        name: match?.name || trimmed,
        location:
          (rawLoc || "").trim() || (match ? formatLocation(match) || "" : ""),
      };
    },
    [masterCourseList],
  );

  // Hydrate form state when modal session starts (or when a fresh submitDraft arrives from /lab)
  useEffect(() => {
    if (!isOpen) {
      const hadOpenSession = wasSessionOpenRef.current;
      wasSessionOpenRef.current = false;
      lastConsumedDraftRef.current = null;
      lastConsumedContextRef.current = null;
      if (hadOpenSession) {
        resetAllUploads();
        setConfirmDiscard(false);
        setSubmitError(null);
        setWebhookFallbackNeeded(false);
        setCompletedReceipt(null);
        setReceiptsOnlyView(false);
        setRunTimingMarks(null);
        setCourseTimingMarks(null);
        setRunDateAutoFromClip(false);
        setCourseDateAutoFromClip(false);
        setCourseGpsAutoFromClip(false);
        setQueuedAutoSubmit(false);
        setSessionAnchorCoords(null);
      }
      return;
    }

    const hasFreshDraft =
      Boolean(submitDraft) && submitDraft !== lastConsumedDraftRef.current;
    const hasFreshContext =
      submitContext !== lastConsumedContextRef.current;

    if (wasSessionOpenRef.current && !hasFreshDraft) {
      // Non-destructively handle re-opening from minimized upload or receipt badge taps
      // without ever calling resetAllUploads() or aborting an in-flight XHR!
      if (hasFreshContext) {
        lastConsumedContextRef.current = submitContext;
        if (submitContext?.showReceipts) {
          setReceiptsOnlyView(true);
        } else if (submitContext) {
          setReceiptsOnlyView(false);
          const hasLiveUploadOrDraft =
            runSnap.isUploading ||
            courseSnap.isUploading ||
            Boolean(videoUrl.trim()) ||
            Boolean(courseVideoUrl.trim()) ||
            Boolean(runTimeText.trim()) ||
            Boolean(newCourseName.trim());
          if (!hasLiveUploadOrDraft) {
            if (submitContext.mode) setSubmitMode(submitContext.mode);
            if (submitContext.courseName) {
              const resolved = resolveCanonicalCourse(
                submitContext.courseName,
                submitContext.location,
              );
              setSelectedCourseName(resolved.name);
              setSelectedCourseLocation(resolved.location);
              setIsCourseContextLocked(
                (submitContext.mode || "run") === "run" &&
                  Boolean(resolved.name),
              );
            }
            if (submitContext.prefillCoords) {
              setCoordsInput(submitContext.prefillCoords);
            }
            if (submitContext.prefillCity) {
              setLocationInput(submitContext.prefillCity);
            }
          }
        }
      }
      return;
    }
    wasSessionOpenRef.current = true;
    lastConsumedContextRef.current = submitContext;

    const lastSub = loadLastSubmitter();
    const savedDraft = loadSubmitDraft();
    const defaultName =
      pinnedAthleteProfile?.name ||
      pinnedPlayerKey ||
      lastSub?.playerName ||
      "";
    const defaultDiv: "M" | "F" | "" =
      submitDraft?.division === "M" || submitDraft?.division === "F"
        ? submitDraft.division
        : pinnedAthleteProfile?.gender === "F"
          ? "F"
          : pinnedAthleteProfile?.gender === "M"
            ? "M"
            : lastSub?.division === "M" || lastSub?.division === "F"
              ? lastSub.division
              : "";
    const today = formatLocalIsoDate();

    setCompletedReceipt(null);
    setSubmitError(null);
    setWebhookFallbackNeeded(false);
    setConfirmDiscard(false);
    setQueuedAutoSubmit(false);
    setRunDateAutoFromClip(false);
    setCourseDateAutoFromClip(false);
    setCourseGpsAutoFromClip(false);

    if (submitContext?.showReceipts) {
      setReceiptsOnlyView(true);
    } else {
      setReceiptsOnlyView(false);
    }

    // Priority 1: Handoff from `/lab` Stopwatch (`mode: "run"`) or Checkpoints (`mode: "course"`)
    // Merge onto any existing 6-hour savedDraft so date, filmer, gear, and already-uploaded URLs are never wiped.
    if (submitDraft) {
      lastConsumedDraftRef.current = submitDraft;
      if (submitDraft.mode === "course") {
        setSubmitMode("course");
        setIsCourseContextLocked(false);
        setHasLabRunTimeOrigin(false);
        setCourseStep(savedDraft?.courseStep || 1);
        setCourseRunMode(
          submitDraft.courseRunMode || savedDraft?.courseRunMode || "demo",
        );
        const targetCourseName =
          submitDraft.courseName || savedDraft?.newCourseName || "";
        const targetRunner = savedDraft?.firstRunner || defaultName;
        setNewCourseName(targetCourseName);
        setFirstRunner(targetRunner);
        setFirstRunnerDivision(
          savedDraft?.firstRunnerDivision === "M" || savedDraft?.firstRunnerDivision === "F"
            ? savedDraft.firstRunnerDivision
            : defaultDiv,
        );
        setLeadSetters(savedDraft?.leadSetters || defaultName);
        setAssistantSetters(savedDraft?.assistantSetters || "");
        setCourseRunTimeText(savedDraft?.courseRunTimeText || "");
        setCoordsInput(savedDraft?.coordsInput || "");
        const combinedLoc = [
          savedDraft?.city,
          savedDraft?.stateProv,
          savedDraft?.country,
        ]
          .filter(Boolean)
          .join(", ");
        setLocationInput(combinedLoc);
        setCourseType(savedDraft?.courseType || "Street");
        setStartType(savedDraft?.startType || "open");
        setRating(normalizeProposedCourseRatingString(savedDraft?.rating));
        setLengthM(savedDraft?.lengthM || "");
        setElevationM(savedDraft?.elevationM || "");
        setTextures(savedDraft?.textures || "");
        setInterfaces(savedDraft?.interfaces || "");
        setShape(savedDraft?.shape || "");
        setCourseFilmer(savedDraft?.courseFilmer || "");
        setDateSet(savedDraft?.dateSet || today);
        if (submitDraft.videoFile) {
          const matchesSavedCourseUpload = Boolean(
            savedDraft?.courseVideoUrl &&
              savedDraft?.courseUploadedMeta &&
              savedDraft.courseUploadedMeta.fileName ===
                submitDraft.videoFile.name &&
              savedDraft.courseUploadedMeta.sizeBytes ===
                submitDraft.videoFile.size,
          );
          if (matchesSavedCourseUpload) {
            setCourseVideoUrl(savedDraft!.courseVideoUrl);
            setCourseUploadedMeta(savedDraft!.courseUploadedMeta || null);
            setCourseStartAtText(savedDraft?.courseStartAtText || "");
            courseController.adoptHydratedFile(submitDraft.videoFile);
          } else {
            setCourseVideoUrl("");
            setCourseUploadedMeta(null);
            setCourseStartAtText("");
            void courseController.startFileUpload(submitDraft.videoFile, {
              course: targetCourseName || "new-course",
              player: targetRunner,
            });
          }
        } else {
          setCourseVideoUrl(savedDraft?.courseVideoUrl || "");
          setCourseUploadedMeta(savedDraft?.courseUploadedMeta || null);
          setCourseStartAtText(savedDraft?.courseStartAtText || "");
        }
        setSubmitDraft(null);
        return;
      }

      setSubmitMode("run");
      const resolved = resolveCanonicalCourse(
        submitDraft.courseName ||
          submitContext?.courseName ||
          savedDraft?.selectedCourseName,
        submitDraft.location ||
          submitContext?.location ||
          savedDraft?.selectedCourseLocation,
      );
      setSelectedCourseName(resolved.name);
      setSelectedCourseLocation(resolved.location);
      setIsCourseContextLocked(Boolean(resolved.name));
      if (
        typeof submitDraft.runTimeSec === "number" &&
        Number.isFinite(submitDraft.runTimeSec) &&
        submitDraft.runTimeSec > 0
      ) {
        setRunTimeText(submitDraft.runTimeSec.toFixed(2));
        setHasLabRunTimeOrigin(true);
      } else {
        setRunTimeText(savedDraft?.runTimeText || "");
        setHasLabRunTimeOrigin(false);
      }
      const targetPlayer = savedDraft?.playerName || defaultName;
      setPlayerName(targetPlayer);
      setDivision(
        savedDraft?.division === "M" || savedDraft?.division === "F"
          ? savedDraft.division
          : defaultDiv,
      );
      setRunDate(savedDraft?.runDate || today);
      setFilmer(savedDraft?.filmer || "");
      setShoes(savedDraft?.shoes || "");
      setCamera(savedDraft?.camera || "");
      if (submitDraft.videoFile) {
        // Keep an already-completed upload if the exact same local file is returning from /lab
        const matchesSavedUpload = Boolean(
          savedDraft?.videoUrl &&
            savedDraft?.runUploadedMeta &&
            savedDraft.runUploadedMeta.fileName === submitDraft.videoFile.name &&
            savedDraft.runUploadedMeta.sizeBytes === submitDraft.videoFile.size,
        );
        if (matchesSavedUpload) {
          setVideoUrl(savedDraft!.videoUrl);
          setUploadedClipMeta(savedDraft!.runUploadedMeta || null);
          runController.adoptHydratedFile(submitDraft.videoFile);
        } else {
          setVideoUrl("");
          setUploadedClipMeta(null);
          void runController.startFileUpload(submitDraft.videoFile, {
            course: resolved.name,
            player: targetPlayer,
          });
        }
      } else {
        setVideoUrl(savedDraft?.videoUrl || "");
        setUploadedClipMeta(savedDraft?.runUploadedMeta || null);
      }
      setStartAtText(savedDraft?.startAtText || "");
      setSubmitDraft(null);
      return;
    }

    // Priority 2: Contextual open (e.g. from CourseDetails, Map, Opportunities, Rivalry)
    if (
      submitContext?.courseName ||
      submitContext?.mode ||
      submitContext?.prefillCoords ||
      submitContext?.prefillCity
    ) {
      const targetMode = submitContext.mode || "run";
      setSubmitMode(targetMode);
      setHasLabRunTimeOrigin(false);
      const resolved = resolveCanonicalCourse(
        submitContext.courseName,
        submitContext.location,
      );
      setSelectedCourseName(resolved.name);
      setSelectedCourseLocation(resolved.location);
      setIsCourseContextLocked(targetMode === "run" && Boolean(resolved.name));
      setCourseRunMode("demo");
      setPlayerName(defaultName);
      setDivision(defaultDiv);
      setFirstRunner(defaultName);
      setFirstRunnerDivision(defaultDiv);
      setLeadSetters(defaultName);
      setRunTimeText("");
      setVideoUrl("");
      setUploadedClipMeta(null);
      setRunDate(today);
      setDateSet(today);
      setFilmer(lastSub?.filmer || "");
      setCourseFilmer(lastSub?.filmer || "");
      setShoes(lastSub?.shoes || "");
      setCamera(lastSub?.camera || "");
      if (submitContext.prefillCoords) {
        setCoordsInput(submitContext.prefillCoords);
      }
      if (submitContext.prefillCity) {
        setLocationInput(submitContext.prefillCity);
      }
      return;
    }

    // Priority 3: Restore 6-hour form draft if present
    if (savedDraft) {
      setSubmitMode(savedDraft.mode || "run");
      setIsCourseContextLocked(false);
      setHasLabRunTimeOrigin(false);
      setCourseStep(savedDraft.courseStep || 1);
      setSelectedCourseName(savedDraft.selectedCourseName || "");
      setSelectedCourseLocation(savedDraft.selectedCourseLocation || "");
      setRunTimeText(savedDraft.runTimeText || "");
      setPlayerName(savedDraft.playerName || defaultName);
      setDivision(
        savedDraft.division === "M" || savedDraft.division === "F"
          ? savedDraft.division
          : defaultDiv,
      );
      setVideoUrl(savedDraft.videoUrl || "");
      setUploadedClipMeta(savedDraft.runUploadedMeta || null);
      setStartAtText(savedDraft.startAtText || "");
      setRunDate(savedDraft.runDate || today);
      setFilmer(savedDraft.filmer || "");
      setShoes(savedDraft.shoes || "");
      setCamera(savedDraft.camera || "");

      setCourseRunMode(savedDraft.courseRunMode || "demo");
      setNewCourseName(savedDraft.newCourseName || "");
      setCoordsInput(savedDraft.coordsInput || "");
      const combinedLoc = [
        savedDraft.city,
        savedDraft.stateProv,
        savedDraft.country,
      ]
        .filter(Boolean)
        .join(", ");
      setLocationInput(combinedLoc);
      setCourseType(savedDraft.courseType || "Street");
      setStartType(savedDraft.startType || "open");
      setRating(normalizeProposedCourseRatingString(savedDraft.rating));
      setLengthM(savedDraft.lengthM || "");
      setElevationM(savedDraft.elevationM || "");
      setTextures(savedDraft.textures || "");
      setInterfaces(savedDraft.interfaces || "");
      setShape(savedDraft.shape || "");
      setLeadSetters(savedDraft.leadSetters || defaultName);
      setAssistantSetters(savedDraft.assistantSetters || "");
      setFirstRunner(savedDraft.firstRunner || defaultName);
      setFirstRunnerDivision(
        savedDraft.firstRunnerDivision === "M" || savedDraft.firstRunnerDivision === "F"
          ? savedDraft.firstRunnerDivision
          : defaultDiv,
      );
      setCourseRunTimeText(savedDraft.courseRunTimeText || "");
      setCourseVideoUrl(savedDraft.courseVideoUrl || "");
      setCourseUploadedMeta(savedDraft.courseUploadedMeta || null);
      setCourseStartAtText(savedDraft.courseStartAtText || "");
      setDateSet(savedDraft.dateSet || today);
      setCourseFilmer(savedDraft.courseFilmer || "");
      return;
    }

    // Default clean slate
    setSubmitMode("run");
    setIsCourseContextLocked(false);
    setHasLabRunTimeOrigin(false);
    setCourseStep(1);
    setCourseRunMode("demo");
    setSelectedCourseName("");
    setSelectedCourseLocation("");
    setRunTimeText("");
    setPlayerName(defaultName);
    setDivision(defaultDiv);
    setVideoUrl("");
    setUploadedClipMeta(null);
    setStartAtText("");
    setRunDate(today);
    setFilmer(lastSub?.filmer || "");
    setShoes(lastSub?.shoes || "");
    setCamera(lastSub?.camera || "");
    setNewCourseName("");
    setCoordsInput("");
    setLocationInput("");
    setCourseType("Street");
    setStartType("open");
    setRating(DEFAULT_PROPOSED_COURSE_LEVEL);
    setLeadSetters(defaultName);
    setAssistantSetters("");
    setFirstRunner(defaultName);
    setFirstRunnerDivision(defaultDiv);
    setCourseRunTimeText("");
    setCourseVideoUrl("");
    setCourseUploadedMeta(null);
    setCourseStartAtText("");
    setDateSet(today);
    setCourseFilmer(lastSub?.filmer || "");
    setLengthM("");
    setElevationM("");
    setTextures("");
    setInterfaces("");
    setShape("");
  }, [
    courseController,
    courseSnap.isUploading,
    courseVideoUrl,
    isOpen,
    newCourseName,
    pinnedAthleteProfile,
    pinnedPlayerKey,
    resetAllUploads,
    resolveCanonicalCourse,
    runController,
    runSnap.isUploading,
    runTimeText,
    setSubmitDraft,
    submitContext,
    submitDraft,
    videoUrl,
  ]);

  // Hydrate course detail records on demand so Projected LQ has full leaderboard data
  useEffect(() => {
    if (!isOpen || submitMode !== "run" || !selectedCourseName) return;
    const cKey = selectedCourseName.toUpperCase();
    if (snapshotKind !== "full" && !hydratedCourses[cKey]) {
      void fetchCourseDetail(selectedCourseName);
    }
  }, [isOpen, submitMode, selectedCourseName, snapshotKind, hydratedCourses]);

  const persistCurrentSubmitDraft = useCallback(() => {
    const loc = splitLocationParts(locationInput);
    saveSubmitDraft({
      savedAt: Date.now(),
      mode: submitMode,
      courseStep,
      selectedCourseName,
      selectedCourseLocation,
      runTimeText,
      playerName,
      division,
      videoUrl,
      runUploadedMeta: uploadedClipMeta,
      startAtText,
      runDate,
      filmer,
      shoes,
      camera,
      courseRunMode,
      newCourseName,
      coordsInput,
      city: loc.city,
      stateProv: loc.stateProv,
      country: loc.country,
      courseType,
      startType,
      rating: normalizeProposedCourseRatingString(rating),
      lengthM,
      elevationM,
      textures,
      interfaces,
      shape,
      leadSetters,
      assistantSetters,
      firstRunner,
      firstRunnerDivision,
      courseRunTimeText,
      courseVideoUrl,
      courseUploadedMeta,
      courseStartAtText,
      dateSet,
      courseFilmer,
    });
  }, [
    assistantSetters,
    camera,
    coordsInput,
    courseFilmer,
    courseRunMode,
    courseRunTimeText,
    courseStartAtText,
    courseStep,
    courseType,
    courseUploadedMeta,
    courseVideoUrl,
    dateSet,
    division,
    elevationM,
    filmer,
    firstRunner,
    firstRunnerDivision,
    interfaces,
    leadSetters,
    lengthM,
    locationInput,
    newCourseName,
    playerName,
    rating,
    runDate,
    runTimeText,
    selectedCourseLocation,
    selectedCourseName,
    shape,
    shoes,
    startAtText,
    startType,
    submitMode,
    textures,
    uploadedClipMeta,
    videoUrl,
  ]);

  // Auto-persist 6-hour draft while editing (including course, date, filmer, gear, or active upload)
  useEffect(() => {
    if (!isOpen || completedReceipt || receiptsOnlyView) return;
    const today = formatLocalIsoDate();
    const hasMeaningfulInput = Boolean(
      videoUrl.trim() ||
        runTimeText.trim() ||
        selectedCourseName.trim() ||
        filmer.trim() ||
        shoes.trim() ||
        camera.trim() ||
        (runDate && runDate !== today) ||
        runController.state.file ||
        runSnap.isUploading ||
        courseVideoUrl.trim() ||
        newCourseName.trim() ||
        coordsInput.trim() ||
        locationInput.trim() ||
        courseRunTimeText.trim() ||
        assistantSetters.trim() ||
        courseFilmer.trim() ||
        lengthM.trim() ||
        elevationM.trim() ||
        textures.trim() ||
        interfaces.trim() ||
        shape.trim() ||
        (dateSet && dateSet !== today) ||
        courseController.state.file ||
        courseSnap.isUploading,
    );
    if (!hasMeaningfulInput) return;

    persistCurrentSubmitDraft();
  }, [
    assistantSetters,
    camera,
    completedReceipt,
    coordsInput,
    courseController.state.file,
    courseFilmer,
    courseRunTimeText,
    courseSnap.isUploading,
    courseVideoUrl,
    dateSet,
    elevationM,
    filmer,
    interfaces,
    isOpen,
    lengthM,
    locationInput,
    newCourseName,
    persistCurrentSubmitDraft,
    receiptsOnlyView,
    runController.state.file,
    runDate,
    runTimeText,
    runSnap.isUploading,
    selectedCourseName,
    shape,
    shoes,
    textures,
    videoUrl,
  ]);

  const personSuggestions = useMemo(
    () =>
      buildPersonSuggestions(
        atMet,
        setterMet,
        submitMode === "course" ? "course" : "run",
      ),
    [atMet, setterMet, submitMode],
  );

  const existingCoursePins = useMemo(
    () => extractCoursePins(masterCourseList),
    [masterCourseList],
  );

  const bodyTextCls = isDark ? "text-zinc-400" : "text-zinc-600";
  const labelCls = cn(
    "block font-mono text-[11px] font-black uppercase tracking-wider",
    isDark ? "text-zinc-300" : "text-zinc-700",
  );
  const inputCls = cn(
    "w-full min-h-[42px] px-3 rounded-xl border text-[16px] font-medium outline-none transition-colors focus:border-orange-500/70 placeholder:opacity-45",
    isDark
      ? "bg-zinc-900/90 border-white/[0.1] text-white"
      : "bg-zinc-50 border-black/[0.1] text-zinc-900",
  );

  const handleOpenVideoLab = useCallback(() => {
    persistCurrentSubmitDraft();
    const localRunFile = runController.state.file;
    if (localRunFile) {
      setPendingLabHandoff({
        file: localRunFile,
        tool: "timer",
        courseName: selectedCourseName || undefined,
        label: playerName.trim() || undefined,
        startSec: runTimingMarks?.startSec ?? null,
        stopSec: runTimingMarks?.stopSec ?? null,
      });
    }
    if (runSnap.isUploading) {
      runController.cancelUpload();
    }
    const targetLabUrl = selectedCourseName
      ? `/lab?tool=timer&course=${encodeURIComponent(selectedCourseName)}`
      : "/lab?tool=timer";
    const replaceSlot = consumeModalHistorySlotForNavigation("shell");
    setConfirmDiscard(false);
    setIsOpen(false);
    navigate(targetLabUrl, { replace: replaceSlot });
  }, [
    navigate,
    persistCurrentSubmitDraft,
    playerName,
    runController,
    runSnap.isUploading,
    runTimingMarks,
    selectedCourseName,
    setIsOpen,
    setPendingLabHandoff,
  ]);

  const handleOpenReceiptInVideoLab = useCallback(
    (tool: "timer" | "checkpoints") => {
      if (!completedReceipt) return;
      const isCourseReceipt = completedReceipt.kind === "course";
      const receiptFile = isCourseReceipt
        ? courseController.state.file
        : runController.state.file;
      const receiptMarks = isCourseReceipt ? courseTimingMarks : runTimingMarks;
      const cleanName = completedReceipt.courseName
        .replace(/\s*\(PENDING\)\s*$/i, "")
        .trim();
      if (receiptFile) {
        setPendingLabHandoff({
          file: receiptFile,
          tool,
          courseName: cleanName || undefined,
          label: completedReceipt.playerName || undefined,
          startSec: receiptMarks?.startSec ?? null,
          stopSec: receiptMarks?.stopSec ?? null,
        });
      }
      const targetLabUrl = cleanName
        ? `/lab?tool=${tool}&course=${encodeURIComponent(cleanName)}`
        : `/lab?tool=${tool}`;
      const replaceSlot = consumeModalHistorySlotForNavigation("shell");
      setConfirmDiscard(false);
      setIsOpen(false);
      navigate(targetLabUrl, { replace: replaceSlot });
    },
    [
      completedReceipt,
      courseController.state.file,
      courseTimingMarks,
      navigate,
      runController.state.file,
      runTimingMarks,
      setIsOpen,
      setPendingLabHandoff,
    ],
  );

  const validateRunNonVideoFields = useCallback((): string | null => {
    if (!selectedCourseName.trim()) {
      return "Select an existing ASR course or switch to Set Course.";
    }
    const timeCheck = parseAndValidateRunTime(runTimeText);
    if (timeCheck.ok === false) {
      return timeCheck.error;
    }
    if (playerName.trim().length < 2) {
      return "Enter the player's name.";
    }
    if (division !== "M" && division !== "F") {
      return "Select MEN or WOMEN division.";
    }
    return null;
  }, [division, playerName, runTimeText, selectedCourseName]);

  const validateCourseNonVideoFields = useCallback((): string | null => {
    const cleanCourseName = newCourseName
      .replace(/\s*\(PENDING\)\s*$/i, "")
      .trim()
      .toUpperCase();
    if (cleanCourseName.length < 2) {
      return "Enter a course name.";
    }
    const coords = parseAndFormatCoordinates(coordsInput);
    if (!coords) {
      return "Drop a start-block GPS pin on Step 2.";
    }
    const loc = splitLocationParts(locationInput);
    if (!loc.city || !loc.country) {
      return "Include both City and Country on Step 2 (e.g. Denver, USA or Paris, France).";
    }
    const effectiveLeadSetters = leadSetters.trim() || firstRunner.trim();
    if (effectiveLeadSetters.length < 2) {
      return "Enter at least one Lead Setter.";
    }
    if (courseRunMode === "official") {
      if (firstRunnerDivision !== "M" && firstRunnerDivision !== "F") {
        return "Select MEN or WOMEN division for the 1st runner on Step 1.";
      }
      const timeCheck = parseAndValidateRunTime(courseRunTimeText);
      if (timeCheck.ok === false) {
        return timeCheck.error;
      }
    }
    return null;
  }, [
    coordsInput,
    courseRunMode,
    courseRunTimeText,
    firstRunner,
    firstRunnerDivision,
    leadSetters,
    locationInput,
    newCourseName,
  ]);

  const handleSubmitRun = useCallback(async () => {
    setSubmitError(null);
    setWebhookFallbackNeeded(false);

    const startSec = parseMediaTimestampSeconds(startAtText);
    const videoCheck = validateAndNormalizeVideoUrl(
      videoUrl,
      startSec,
      capabilities.publicOrigin,
    );
    if (videoCheck.ok === false) {
      setSubmitError(videoCheck.error);
      return;
    }
    const fieldError = validateRunNonVideoFields();
    if (fieldError) {
      setSubmitError(fieldError);
      return;
    }
    const timeCheck = parseAndValidateRunTime(runTimeText);
    if (timeCheck.ok === false) {
      setSubmitError(timeCheck.error);
      return;
    }

    const runId = pendingRunIdRef.current || createSubmissionId("run");
    pendingRunIdRef.current = runId;
    setNetworkRetryMode(null);
    const upperCourse = selectedCourseName.trim().toUpperCase();
    const cleanPlayer = playerName.trim();
    const pKey = normalizeName(cleanPlayer);
    const existingProfile = atMet?.[pKey];
    const playerCountry =
      typeof existingProfile?.countryName === "string"
        ? existingProfile.countryName
        : typeof existingProfile?.country === "string"
          ? existingProfile.country
          : "";
    const hadPriorRun = Boolean(
      lbAT?.M?.[upperCourse]?.[pKey] !== undefined ||
        lbAT?.F?.[upperCourse]?.[pKey] !== undefined ||
        (courseRunsHistory?.[upperCourse] || []).some((h) => h.pKey === pKey),
    );

    setIsSubmitting(true);
    try {
      let finalRunId = runId;
      let finalVideoUrl = videoCheck.normalizedUrl;

      if (isDirectWebhookMode()) {
        const directUrl = getDirectAppsScriptUrl();
        const resp = await fetch(directUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            submissionType: "run",
            runId,
            date: runDate || formatLocalIsoDate(),
            course: upperCourse,
            courseName: upperCourse,
            player: cleanPlayer,
            runTimeSec: timeCheck.seconds,
            division: division === "F" ? "F" : "M",
            event: (runDate || "").startsWith(ACTIVE_SEASON_LABEL)
              ? ACTIVE_SEASON_LABEL
              : "",
            videoUrl: videoCheck.normalizedUrl,
            filmer: filmer.trim(),
            shoes: shoes.trim(),
            camera: camera.trim(),
            country: playerCountry,
          }),
          signal: createTimeoutSignal(25_000),
        });
        const json = (await resp.json().catch(() => null)) as {
          status?: string;
          message?: string;
        } | null;
        if (!resp.ok || !json || json.status !== "ok") {
          setSubmitError(
            json?.message ||
              "Could not save your run right now. Please try again or copy your run backup below.",
          );
          setWebhookFallbackNeeded(true);
          return;
        }
      } else {
        const resp = await fetch(getSubmitApiUrl("/api/submit/run"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            runId,
            course: upperCourse,
            player: cleanPlayer,
            division,
            runTimeSec: timeCheck.seconds,
            videoUrl: videoCheck.normalizedUrl,
            startSeconds: startSec,
            date: runDate || formatLocalIsoDate(),
            filmer: filmer.trim(),
            shoes: shoes.trim(),
            camera: camera.trim(),
            country: playerCountry,
            uploadToken: uploadedClipMeta?.uploadToken,
          }),
          signal: createTimeoutSignal(getSubmitRequestTimeoutMs(25_000, 55_000)),
        });
        const json = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          runId?: string;
          normalizedVideoUrl?: string;
          code?: string;
          error?: string;
        } | null;
        if (!resp.ok || !json?.ok) {
          if (resp.status === 503 || json?.code === "WEBHOOK_NOT_CONFIGURED") {
            setWebhookFallbackNeeded(true);
          }
          setSubmitError(
            json?.error ||
              "Could not submit your run right now. Tap Submit Run to try again.",
          );
          return;
        }
        if (json.runId) finalRunId = json.runId;
        if (json.normalizedVideoUrl) finalVideoUrl = json.normalizedVideoUrl;
      }

      const validatedDivision: "M" | "F" = division === "F" ? "F" : "M";
      const locParts = splitLocationParts(selectedCourseLocation);
      const receipt: LocalSubmissionReceipt = {
        runId: finalRunId,
        kind: "run",
        courseName: upperCourse,
        playerName: cleanPlayer,
        division: validatedDivision,
        runTimeSec: timeCheck.seconds,
        date: runDate || formatLocalIsoDate(),
        videoUrl: finalVideoUrl,
        submittedAt: Date.now(),
        hadPriorRun,
        city: locParts.city || undefined,
        stateProv: locParts.stateProv || undefined,
        country: locParts.country || undefined,
        filmer: filmer.trim() || undefined,
        shoes: shoes.trim() || undefined,
        camera: camera.trim() || undefined,
      };
      saveLocalReceipt(receipt);
      saveLastSubmitter({
        playerName: cleanPlayer,
        division: validatedDivision,
        country: playerCountry || undefined,
        shoes: shoes.trim(),
        camera: camera.trim(),
        ...(filmer.trim() ? { filmer: filmer.trim() } : {}),
      });
      pendingRunIdRef.current = null;
      setNetworkRetryMode(null);
      clearSubmitDraft();
      setSubmitDraft(null);
      setCompletedReceipt(receipt);
      triggerRefresh();
    } catch {
      setWebhookFallbackNeeded(true);
      setNetworkRetryMode("run");
      setSubmitError(
        "Signal dropped while saving your run. Tap Retry Now when signal returns — your clip & ID are preserved.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }, [
    atMet,
    camera,
    capabilities.publicOrigin,
    courseRunsHistory,
    division,
    filmer,
    lbAT,
    playerName,
    runDate,
    runTimeText,
    selectedCourseLocation,
    selectedCourseName,
    setSubmitDraft,
    shoes,
    startAtText,
    triggerRefresh,
    uploadedClipMeta?.uploadToken,
    validateRunNonVideoFields,
    videoUrl,
  ]);

  const handleSubmitCourse = useCallback(async () => {
    setSubmitError(null);
    setWebhookFallbackNeeded(false);

    const startSec = parseMediaTimestampSeconds(courseStartAtText);
    const videoCheck = validateAndNormalizeVideoUrl(
      courseVideoUrl,
      startSec,
      capabilities.publicOrigin,
    );
    if (videoCheck.ok === false) {
      setSubmitError(videoCheck.error);
      return;
    }

    const fieldError = validateCourseNonVideoFields();
    if (fieldError) {
      setSubmitError(fieldError);
      return;
    }

    const cleanCourseName = newCourseName
      .replace(/\s*\(PENDING\)\s*$/i, "")
      .trim()
      .toUpperCase();
    const coords = parseAndFormatCoordinates(coordsInput)!;
    const loc = splitLocationParts(locationInput);
    const effectiveLeadSetters = leadSetters.trim() || firstRunner.trim();
    const effectiveRunner =
      courseRunMode === "official"
        ? firstRunner.trim() || effectiveLeadSetters
        : effectiveLeadSetters.split(",")[0]?.trim() || effectiveLeadSetters;

    let validatedTimeSec: number | undefined;
    if (courseRunMode === "official") {
      const timeCheck = parseAndValidateRunTime(courseRunTimeText);
      if (timeCheck.ok === false) {
        setSubmitError(timeCheck.error);
        return;
      }
      validatedTimeSec = timeCheck.seconds;
    }

    const runId = pendingCourseIdRef.current || createSubmissionId("course");
    pendingCourseIdRef.current = runId;
    setNetworkRetryMode(null);
    setIsSubmitting(true);
    try {
      let finalRunId = runId;
      let finalVideoUrl = videoCheck.normalizedUrl;
      const normalizedCourseRating = normalizeProposedCourseRatingString(rating);

      if (isDirectWebhookMode()) {
        const directUrl = getDirectAppsScriptUrl();
        const resp = await fetch(directUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            submissionType: "new_course",
            courseRunMode,
            runId,
            courseName: cleanCourseName,
            date: dateSet || formatLocalIsoDate(),
            player: effectiveRunner,
            runTimeSec: validatedTimeSec,
            division: firstRunnerDivision === "F" ? "F" : "M",
            event: (dateSet || "").startsWith(ACTIVE_SEASON_LABEL)
              ? ACTIVE_SEASON_LABEL
              : "",
            videoUrl: videoCheck.normalizedUrl,
            filmer: courseFilmer.trim(),
            city: loc.city,
            state: loc.stateProv,
            country: loc.country,
            coordinates: coords.formatted,
            googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${coords.lat.toFixed(6)},${coords.lng.toFixed(6)}`,
            rating: normalizedCourseRating,
            type: courseType,
            startType,
            lengthM: lengthM.trim(),
            elevationM: elevationM.trim(),
            textures: textures.trim(),
            interfaces: interfaces.trim(),
            shape: shape.trim(),
            leadSetters: effectiveLeadSetters,
            assistantSetters: assistantSetters.trim(),
          }),
          signal: createTimeoutSignal(28_000),
        });
        const json = (await resp.json().catch(() => null)) as {
          status?: string;
          message?: string;
        } | null;
        if (!resp.ok || !json || json.status !== "ok") {
          setWebhookFallbackNeeded(true);
          setSubmitError(
            json?.message ||
              "Could not save this course right now. Please try again or copy a backup below.",
          );
          return;
        }
      } else {
        const resp = await fetch(getSubmitApiUrl("/api/submit/course"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            runId,
            courseRunMode,
            courseName: cleanCourseName,
            coordinates: coords.formatted,
            city: loc.city,
            stateProv: loc.stateProv,
            country: loc.country,
            courseType,
            startType,
            rating: normalizedCourseRating,
            lengthM: lengthM.trim(),
            elevationM: elevationM.trim(),
            textures: textures.trim(),
            interfaces: interfaces.trim(),
            shape: shape.trim(),
            leadSetters: effectiveLeadSetters,
            assistantSetters: assistantSetters.trim(),
            firstRunner: effectiveRunner,
            division: firstRunnerDivision,
            runTimeSec: validatedTimeSec,
            videoUrl: videoCheck.normalizedUrl,
            startSeconds: startSec,
            date: dateSet || formatLocalIsoDate(),
            filmer: courseFilmer.trim(),
            uploadToken: courseUploadedMeta?.uploadToken,
          }),
          signal: createTimeoutSignal(getSubmitRequestTimeoutMs(28_000, 58_000)),
        });
        const json = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          runId?: string;
          normalizedVideoUrl?: string;
          code?: string;
          error?: string;
        } | null;
        if (!resp.ok || !json?.ok) {
          if (resp.status === 503 || json?.code === "WEBHOOK_NOT_CONFIGURED") {
            setWebhookFallbackNeeded(true);
          }
          setSubmitError(
            json?.error ||
              "Could not submit this course right now. Tap Submit to try again.",
          );
          return;
        }
        if (json.runId) finalRunId = json.runId;
        if (json.normalizedVideoUrl) finalVideoUrl = json.normalizedVideoUrl;
      }

      const validatedCourseDivision: "M" | "F" =
        firstRunnerDivision === "F" ? "F" : "M";
      const receipt: LocalSubmissionReceipt = {
        runId: finalRunId,
        kind: "course",
        courseRunMode,
        courseName: cleanCourseName,
        playerName: effectiveRunner,
        division: validatedCourseDivision,
        runTimeSec: validatedTimeSec ?? null,
        date: dateSet || formatLocalIsoDate(),
        videoUrl: finalVideoUrl,
        submittedAt: Date.now(),
        provisional: true,
        city: loc.city,
        stateProv: loc.stateProv || undefined,
        country: loc.country,
        coordinates: coords.formatted,
        rating: normalizedCourseRating,
        courseType,
        startType,
        leadSetters: effectiveLeadSetters,
        assistantSetters: assistantSetters.trim() || undefined,
        filmer: courseFilmer.trim() || undefined,
        lengthM: lengthM.trim() || undefined,
        elevationM: elevationM.trim() || undefined,
        textures: textures.trim() || undefined,
        interfaces: interfaces.trim() || undefined,
        shape: shape.trim() || undefined,
      };
      saveLocalReceipt(receipt);
      saveLastSubmitter({
        playerName: effectiveRunner,
        division: validatedCourseDivision,
        country: loc.country || undefined,
        ...(courseFilmer.trim() ? { filmer: courseFilmer.trim() } : {}),
      });
      pendingCourseIdRef.current = null;
      setNetworkRetryMode(null);
      clearSubmitDraft();
      setCompletedReceipt(receipt);
      triggerRefresh();
    } catch {
      setWebhookFallbackNeeded(true);
      setNetworkRetryMode("course");
      setSubmitError(
        "Signal dropped while saving this course. Tap Retry Now when signal returns — your clip & ID are preserved.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }, [
    assistantSetters,
    capabilities.publicOrigin,
    coordsInput,
    courseFilmer,
    courseRunMode,
    courseRunTimeText,
    courseStartAtText,
    courseType,
    courseUploadedMeta?.uploadToken,
    courseVideoUrl,
    dateSet,
    elevationM,
    firstRunner,
    firstRunnerDivision,
    interfaces,
    leadSetters,
    lengthM,
    locationInput,
    newCourseName,
    rating,
    shape,
    startType,
    textures,
    triggerRefresh,
    validateCourseNonVideoFields,
  ]);

  // Auto-fire queued submission as soon as active background upload completes
  useEffect(() => {
    if (!queuedAutoSubmit) return;
    if (submitMode === "run") {
      if (!runSnap.isUploading && videoUrl.trim()) {
        setQueuedAutoSubmit(false);
        void handleSubmitRun();
      }
    } else if (!courseSnap.isUploading && courseVideoUrl.trim()) {
      setQueuedAutoSubmit(false);
      void handleSubmitCourse();
    }
  }, [
    queuedAutoSubmit,
    submitMode,
    runSnap.isUploading,
    videoUrl,
    handleSubmitRun,
    courseSnap.isUploading,
    courseVideoUrl,
    handleSubmitCourse,
  ]);

  // Clear queuedAutoSubmit if upload was cancelled/failed with no URL
  useEffect(() => {
    if (!queuedAutoSubmit) return;
    if (submitMode === "run" && !runSnap.isUploading && !videoUrl.trim()) {
      setQueuedAutoSubmit(false);
    } else if (
      submitMode === "course" &&
      !courseSnap.isUploading &&
      !courseVideoUrl.trim()
    ) {
      setQueuedAutoSubmit(false);
    }
  }, [
    queuedAutoSubmit,
    submitMode,
    runSnap.isUploading,
    videoUrl,
    courseSnap.isUploading,
    courseVideoUrl,
  ]);

  const handleRunPrimaryAction = useCallback(() => {
    setSubmitError(null);
    if (runSnap.isUploading) {
      const fieldError = validateRunNonVideoFields();
      if (fieldError) {
        setSubmitError(fieldError);
        return;
      }
      // Keep armed on double-tap; explicit "Cancel Auto" button disarms if needed
      setQueuedAutoSubmit(true);
      return;
    }
    void handleSubmitRun();
  }, [handleSubmitRun, runSnap.isUploading, validateRunNonVideoFields]);

  const handleCoursePrimaryAction = useCallback(() => {
    setSubmitError(null);
    if (!courseSnap.isUploading && !courseVideoUrl.trim()) {
      setCourseStep(1);
      setSubmitError(
        "Re-attach your Step 1 course video clip before submitting.",
      );
      return;
    }
    if (courseSnap.isUploading) {
      const fieldError = validateCourseNonVideoFields();
      if (fieldError) {
        setSubmitError(fieldError);
        return;
      }
      // Keep armed on double-tap; explicit "Cancel Auto" button disarms if needed
      setQueuedAutoSubmit(true);
      return;
    }
    void handleSubmitCourse();
  }, [
    courseSnap.isUploading,
    courseVideoUrl,
    handleSubmitCourse,
    validateCourseNonVideoFields,
  ]);

  const handleEditRejectedReceipt = useCallback(
    (r: LocalSubmissionReceipt) => {
      resetAllUploads();
      setReceiptsOnlyView(false);
      setCompletedReceipt(null);
      setSubmitError(null);
      setWebhookFallbackNeeded(false);
      setRunDateAutoFromClip(false);
      setCourseDateAutoFromClip(false);
      setCourseGpsAutoFromClip(false);

      if (r.kind === "course") {
        setSubmitMode("course");
        setIsCourseContextLocked(false);
        setCourseStep(1);
        setCourseRunMode(r.courseRunMode || "official");
        setNewCourseName(r.courseName.replace(/\s*\(PENDING\)\s*$/i, ""));
        setCourseVideoUrl(r.videoUrl || "");
        setCourseUploadedMeta(null);
        setFirstRunner(r.playerName || "");
        setFirstRunnerDivision(r.division === "F" ? "F" : "M");
        setCourseRunTimeText(
          typeof r.runTimeSec === "number" && r.runTimeSec > 0
            ? r.runTimeSec.toFixed(2)
            : "",
        );
        setCoordsInput(r.coordinates || "");
        setLocationInput(
          [r.city, r.stateProv, r.country].filter(Boolean).join(", "),
        );
        setCourseType(r.courseType || "Street");
        setStartType(r.startType === "closed" ? "closed" : "open");
        setRating(normalizeProposedCourseRatingString(r.rating));
        setLeadSetters(r.leadSetters || r.playerName || "");
        setAssistantSetters(r.assistantSetters || "");
        setDateSet(r.date || formatLocalIsoDate());
        setCourseFilmer(r.filmer || "");
        setLengthM(r.lengthM || "");
        setElevationM(r.elevationM || "");
        setTextures(r.textures || "");
        setInterfaces(r.interfaces || "");
        setShape(r.shape || "");
      } else {
        setSubmitMode("run");
        const resolved = resolveCanonicalCourse(r.courseName, undefined);
        setSelectedCourseName(resolved.name);
        setSelectedCourseLocation(resolved.location);
        setIsCourseContextLocked(false);
        setPlayerName(r.playerName || "");
        setDivision(r.division === "F" ? "F" : "M");
        setRunTimeText(
          typeof r.runTimeSec === "number" && r.runTimeSec > 0
            ? r.runTimeSec.toFixed(2)
            : "",
        );
        setVideoUrl(r.videoUrl || "");
        setUploadedClipMeta(null);
        setRunDate(r.date || formatLocalIsoDate());
        setFilmer(r.filmer || "");
        setShoes(r.shoes || "");
        setCamera(r.camera || "");
      }
    },
    [resetAllUploads, resolveCanonicalCourse],
  );

  const handleOpenCourseFromReceipt = useCallback(
    (courseName: string) => {
      const slug = createSlug(courseName);
      if (!slug) return;
      const replaceSlot = consumeModalHistorySlotForNavigation("shell");
      setIsOpen(false);
      navigate(`/courses/${encodeURIComponent(slug)}`, { replace: replaceSlot });
    },
    [navigate, setIsOpen],
  );

  const handleSubmitAnother = () => {
    const priorCoords = parseAndFormatCoordinates(coordsInput);
    if (
      priorCoords &&
      !isIsoDateArtifactOceanCoords(priorCoords.lat, priorCoords.lng)
    ) {
      setSessionAnchorCoords([priorCoords.lat, priorCoords.lng]);
    }
    resetAllUploads();
    pendingRunIdRef.current = null;
    pendingCourseIdRef.current = null;
    setNetworkRetryMode(null);
    setCompletedReceipt(null);
    setSubmitError(null);
    setWebhookFallbackNeeded(false);
    setQueuedAutoSubmit(false);
    setHasLabRunTimeOrigin(false);
    setVideoUrl("");
    setUploadedClipMeta(null);
    setStartAtText("");
    setRunTimeText("");
    setCourseVideoUrl("");
    setCourseUploadedMeta(null);
    setCourseStartAtText("");
    setCourseRunTimeText("");
    setNewCourseName("");
    setCoordsInput("");
    setCourseStep(1);
    setRunTimingMarks(null);
    setCourseTimingMarks(null);
    setRunDateAutoFromClip(false);
    setCourseDateAutoFromClip(false);
    setCourseGpsAutoFromClip(false);
  };

  const isAnyUploading = runSnap.isUploading || courseSnap.isUploading;

  const isDirty = useMemo(() => {
    if (completedReceipt || receiptsOnlyView) return false;
    if (isAnyUploading) return true;
    if (submitMode === "course") {
      return Boolean(
        courseVideoUrl.trim() ||
          newCourseName.trim() ||
          coordsInput.trim() ||
          (courseRunMode === "official" && courseRunTimeText.trim()),
      );
    }
    return Boolean(videoUrl.trim() || runTimeText.trim());
  }, [
    completedReceipt,
    coordsInput,
    courseRunMode,
    courseRunTimeText,
    courseVideoUrl,
    isAnyUploading,
    newCourseName,
    receiptsOnlyView,
    runTimeText,
    submitMode,
    videoUrl,
  ]);

  // Prevent PWA Service Worker or chunk-recovery auto-reloads while an upload or draft session is active
  useEffect(() => {
    const lockReload = Boolean(
      (isOpen || isMinimized) && (isAnyUploading || isSubmitting || isDirty),
    );
    setSubmitSessionReloadLock(lockReload);
    return () => {
      setSubmitSessionReloadLock(false);
    };
  }, [isAnyUploading, isDirty, isMinimized, isOpen, isSubmitting]);

  const handleBlockedDismiss = useCallback(() => {
    if (isSubmitting) return;
    setConfirmDiscard(true);
  }, [isSubmitting]);

  const handleRequestClose = useCallback(() => {
    if (isSubmitting) return;
    if (isDirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    setIsOpen(false);
  }, [confirmDiscard, isDirty, isSubmitting, setIsOpen]);

  const handleCancelUploadAndClose = () => {
    setQueuedAutoSubmit(false);
    resetAllUploads();
    setConfirmDiscard(false);
    setIsOpen(false);
  };

  const modalTitle = completedReceipt
    ? completedReceipt.kind === "course"
      ? completedReceipt.courseRunMode === "demo"
        ? "Walkthrough Submitted"
        : "Course Submitted"
      : "Run Submitted"
    : receiptsOnlyView
      ? "Your Submissions"
      : submitMode === "course"
        ? "Set Course"
        : "Submit Run";

  const activeFormId =
    submitMode === "course" ? "asr-submit-course-form" : "asr-submit-run-form";

  const uploadPctText =
    activeUploadSnap.progress !== null ? `${activeUploadSnap.progress}%` : "...";
  const pillUploadPctText =
    displayUploadSnap.progress !== null ? `${displayUploadSnap.progress}%` : "...";

  const showModeSwitcherInHeader =
    !completedReceipt &&
    !receiptsOnlyView &&
    !(submitMode === "run" && isCourseContextLocked && selectedCourseName);

  const headerLeftNode = useMemo(() => {
    if (!showModeSwitcherInHeader) return undefined;
    const runTabPct =
      runSnap.isUploading && submitMode !== "run"
        ? ` · ${Math.max(1, Math.round(runSnap.progress ?? 1))}%`
        : "";
    const courseTabPct =
      courseSnap.isUploading && submitMode !== "course"
        ? ` · ${Math.max(1, Math.round(courseSnap.progress ?? 1))}%`
        : "";
    return (
      <InspectorSegmentedControl<"run" | "course">
        ariaLabel="Submission type"
        roleVariant="tablist"
        tone="brand"
        fullWidth
        theme={theme}
        value={submitMode}
        onChange={(nextMode) => {
          setSubmitMode(nextMode);
          setQueuedAutoSubmit(false);
          setSubmitError(null);
          setWebhookFallbackNeeded(false);
        }}
        options={[
          { value: "run", label: `SUBMIT RUN${runTabPct}` },
          { value: "course", label: `SET COURSE${courseTabPct}` },
        ]}
      />
    );
  }, [
    showModeSwitcherInHeader,
    submitMode,
    theme,
    runSnap.isUploading,
    runSnap.progress,
    courseSnap.isUploading,
    courseSnap.progress,
  ]);

  const headerRightNode = useMemo(() => {
    if (completedReceipt || receiptsOnlyView || receipts.length === 0) {
      return null;
    }
    const hasRejected = receiptCounts.rejected > 0;
    const hasPending = receiptCounts.pending > 0;
    return (
      <button
        type="button"
        onClick={() => setReceiptsOnlyView(true)}
        aria-label={`View your ${receipts.length} recent submissions`}
        className={cn(
          "min-h-[40px] px-2.5 rounded-xl border font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 tabular-nums",
          hasRejected
            ? isDark
              ? "bg-rose-500/15 border-rose-500/35 text-rose-300 hover:bg-rose-500/20"
              : "bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100"
            : hasPending
              ? isDark
                ? "bg-amber-500/12 border-amber-500/30 text-amber-300 hover:bg-amber-500/20"
                : "bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100"
              : isDark
                ? "bg-zinc-900 border-white/[0.1] text-zinc-200 hover:bg-zinc-800"
                : "bg-zinc-100 border-black/[0.1] text-zinc-800 hover:bg-zinc-200",
        )}
      >
        {hasRejected ? (
          <AlertCircle size={13} className="text-rose-500 shrink-0" />
        ) : hasPending ? (
          <Clock size={13} className="text-amber-500 shrink-0" />
        ) : (
          <CheckCircle2 size={13} className="text-emerald-500 shrink-0" />
        )}
        <span>{receipts.length}</span>
      </button>
    );
  }, [
    completedReceipt,
    isDark,
    receiptCounts.pending,
    receiptCounts.rejected,
    receipts.length,
    receiptsOnlyView,
  ]);

  const stickyFooterNode = useMemo(() => {
    if (completedReceipt || receiptsOnlyView) return undefined;

    const isCourseIntermediateStep = submitMode === "course" && courseStep < 3;
    const showArmedAutoHelper =
      !isCourseIntermediateStep &&
      activeUploadSnap.isUploading &&
      queuedAutoSubmit;

    return (
      <div className="space-y-1.5">
        {showArmedAutoHelper && (
          <div className="flex items-center justify-between gap-2 px-0.5">
            <span
              className={cn(
                "font-mono text-[10px] font-bold uppercase tracking-wider",
                isDark ? "text-emerald-300" : "text-emerald-700",
              )}
            >
              Auto-submits at 100% — safe to minimize
            </span>
            <button
              type="button"
              onClick={() => setQueuedAutoSubmit(false)}
              className={cn(
                "px-2 py-0.5 rounded-md border font-mono text-[10px] font-black uppercase tracking-wider cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                isDark
                  ? "bg-zinc-900 border-white/15 text-zinc-300 hover:text-white hover:bg-zinc-800"
                  : "bg-zinc-100 border-black/15 text-zinc-700 hover:text-zinc-950 hover:bg-zinc-200",
              )}
            >
              Cancel Auto
            </button>
          </div>
        )}

        <div className="flex items-center gap-2">
          {submitMode === "course" && courseStep > 1 && (
            <button
              type="button"
              onClick={() => setCourseStep((courseStep - 1) as 1 | 2)}
              className={cn(
                "min-h-[46px] px-3.5 rounded-xl border font-mono text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                isDark
                  ? "bg-zinc-900 border-white/12 text-zinc-200 hover:bg-zinc-800"
                  : "bg-zinc-100 border-black/12 text-zinc-800 hover:bg-zinc-200",
              )}
            >
              <ArrowLeft size={14} />
              <span>Back</span>
            </button>
          )}

          <button
            type="submit"
            form={activeFormId}
            disabled={isSubmitting}
            className={cn(
              "flex-1 min-h-[46px] px-4 rounded-xl font-mono text-xs sm:text-sm font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:opacity-55 disabled:cursor-not-allowed whitespace-nowrap truncate tabular-nums",
              !isCourseIntermediateStep && queuedAutoSubmit
                ? "bg-emerald-600 hover:bg-emerald-500 text-white"
                : "bg-orange-600 hover:bg-orange-500 text-white",
            )}
          >
            {isCourseIntermediateStep ? (
              activeUploadSnap.isUploading ? (
                <>
                  <Loader2 size={15} className="animate-spin shrink-0" />
                  <span className="truncate">
                    {courseStep === 1
                      ? `Uploading ${uploadPctText} · Next: Name & Pin`
                      : `Uploading ${uploadPctText} · Next: Course DNA`}
                  </span>
                  <ArrowRight size={14} strokeWidth={2.5} className="shrink-0" />
                </>
              ) : (
                <>
                  <span>
                    {courseStep === 1 ? "Next: Name & Pin" : "Next: Course DNA"}
                  </span>
                  <ArrowRight size={14} strokeWidth={2.5} className="shrink-0" />
                </>
              )
            ) : isSubmitting ? (
              <>
                <Loader2 size={16} className="animate-spin shrink-0" />
                <span>Submitting...</span>
              </>
            ) : activeUploadSnap.isUploading ? (
              queuedAutoSubmit ? (
                <>
                  <Loader2 size={15} className="animate-spin shrink-0" />
                  <span className="truncate">
                    Uploading {uploadPctText} · Will Auto-Submit
                  </span>
                </>
              ) : (
                <>
                  <span className="truncate">
                    {submitMode === "course"
                      ? `Submit Course (${uploadPctText})`
                      : `Submit Run (${uploadPctText})`}
                  </span>
                  <ArrowRight size={14} strokeWidth={2.5} className="shrink-0" />
                </>
              )
            ) : submitMode === "course" ? (
              <>
                <span>
                  {courseRunMode === "official"
                    ? "Submit Course & 1st Run"
                    : "Submit Course"}
                </span>
                <ArrowRight size={14} strokeWidth={2.5} className="shrink-0" />
              </>
            ) : (
              <>
                <span>Submit Run</span>
                <ArrowRight size={14} strokeWidth={2.5} className="shrink-0" />
              </>
            )}
          </button>

          {isAnyUploading && (
            <button
              type="button"
              onClick={() => {
                setConfirmDiscard(false);
                setIsMinimized(true);
              }}
              aria-label="Minimize upload to background"
              title="Minimize upload to background"
              className={cn(
                "min-w-[48px] min-h-[48px] px-3 rounded-xl border font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                isDark
                  ? "bg-zinc-900 border-white/15 text-zinc-200 hover:bg-zinc-800"
                  : "bg-zinc-100 border-black/15 text-zinc-800 hover:bg-zinc-200",
              )}
            >
              <Minimize2 size={15} />
            </button>
          )}
        </div>
      </div>
    );
  }, [
    activeFormId,
    activeUploadSnap.isUploading,
    completedReceipt,
    courseRunMode,
    courseStep,
    isAnyUploading,
    isDark,
    isSubmitting,
    queuedAutoSubmit,
    receiptsOnlyView,
    setIsMinimized,
    submitMode,
    uploadPctText,
  ]);

  const canOpenReceiptCourse = Boolean(
    completedReceipt &&
      cMet?.[
        completedReceipt.courseName
          .replace(/\s*\(PENDING\)\s*$/i, "")
          .trim()
          .toUpperCase()
      ],
  );

  const completedReceiptImpact = useMemo<ReceiptImpactPreview | null>(() => {
    if (!completedReceipt) return null;
    const sec = completedReceipt.runTimeSec;
    if (typeof sec !== "number" || !Number.isFinite(sec) || sec <= 0) {
      return null;
    }

    if (completedReceipt.kind === "course") {
      if (completedReceipt.courseRunMode === "demo") return null;
      const incentives = computeRunIncentivePreview({
        seconds: sec,
        division: completedReceipt.division,
        hadPriorRun: false,
        alreadyHeldCr: false,
        isProjectedCr: true,
      });
      return {
        isRecord: true,
        fireEmojis: incentives.fireEmojis || null,
      };
    }

    const cKey = completedReceipt.courseName
      .replace(/\s*\(PENDING\)\s*$/i, "")
      .trim()
      .toUpperCase();
    const matchedCourse =
      cMet?.[cKey] ||
      (masterCourseList || []).find((c) => c?.name?.toUpperCase() === cKey);
    const records =
      (completedReceipt.division === "F"
        ? courseRecords_F_AT?.[cKey]
        : courseRecords_M_AT?.[cKey]) || [];
    const rawCr = matchedCourse
      ? completedReceipt.division === "F"
        ? matchedCourse.allTimeFRecord || matchedCourse.fRecord
        : matchedCourse.allTimeMRecord || matchedCourse.mRecord
      : undefined;
    const existingCr =
      typeof rawCr === "number" && Number.isFinite(rawCr) && rawCr > 0
        ? rawCr
        : records[0]?.time && records[0].time > 0
          ? records[0].time
          : undefined;

    const beatsCr = Boolean(matchedCourse && (!existingCr || sec < existingCr));
    const tiesCr = Boolean(
      matchedCourse && existingCr && Math.abs(sec - existingCr) < 0.0001,
    );
    const effectiveCr = existingCr ? Math.min(existingCr, sec) : sec;
    const projectedLq = Math.min(100, (effectiveCr / sec) * 100);
    const projectedRank =
      records.length > 0
        ? computeSimulatedPlacement(sec, records, existingCr)
        : beatsCr || tiesCr
          ? 1
          : null;

    const pKey = completedReceipt.playerName
      ? normalizeName(completedReceipt.playerName)
      : "";
    const prevDivTime = pKey
      ? completedReceipt.division === "F"
        ? lbAT?.F?.[cKey]?.[pKey]
        : lbAT?.M?.[cKey]?.[pKey]
      : undefined;
    const alreadyHeldCr = Boolean(
      typeof prevDivTime === "number" &&
        typeof existingCr === "number" &&
        Math.abs(prevDivTime - existingCr) < 0.0001,
    );
    const incentives = computeRunIncentivePreview({
      seconds: sec,
      division: completedReceipt.division,
      hadPriorRun: Boolean(completedReceipt.hadPriorRun),
      alreadyHeldCr,
      isProjectedCr: beatsCr || tiesCr,
    });

    const placementLabel = matchedCourse
      ? beatsCr
        ? "PROJECTED NEW CR"
        : tiesCr
          ? "PROJECTED CR TIE"
          : projectedRank !== null
            ? `PROJECTED #${projectedRank}`
            : null
      : null;

    return {
      placementLabel,
      isRecord: beatsCr || tiesCr,
      projectedLqFormatted: matchedCourse
        ? `${projectedLq.toFixed(2)} LQ`
        : null,
      fireEmojis: incentives.fireEmojis || null,
      coinDeltaFormatted: incentives.formattedCoinDelta
        ? `${incentives.formattedCoinDelta} 🪙`
        : null,
    };
  }, [
    cMet,
    completedReceipt,
    courseRecords_F_AT,
    courseRecords_M_AT,
    lbAT,
    masterCourseList,
  ]);

  return (
    <>
      <MinimizedUploadPill
        isOpen={isMinimized}
        isDark={isDark}
        hasCompletedReceipt={Boolean(completedReceipt)}
        isSubmitting={isSubmitting}
        isUploading={displayUploadSnap.isUploading}
        uploadPctText={pillUploadPctText}
        queuedAutoSubmit={queuedAutoSubmit}
        onExpand={() => setIsMinimized(false)}
        onDismissReceipt={() => setIsOpen(false)}
      />

      <ASRModalShell
        isOpen={isOpen}
        isMinimized={isMinimized}
        onClose={handleRequestClose}
        title={modalTitle}
        headerLeft={headerLeftNode}
        headerRight={headerRightNode}
        hideCloseButton
        footer={stickyFooterNode}
        preventDismiss={
          isSubmitting ||
          ((isDirty || isAnyUploading || Boolean(activeUploadError)) &&
            !confirmDiscard)
        }
        onBlockedDismiss={handleBlockedDismiss}
        scrollResetKey={`${submitMode}:${courseStep}:${Boolean(completedReceipt)}:${receiptsOnlyView}`}
        theme={theme}
        maxWidthClass="max-w-md"
        panelClassName={!completedReceipt ? "asr-submit-modal-h" : undefined}
      >
        <div className="relative p-3 sm:p-4 space-y-2.5">
          {confirmDiscard && (
            <>
              <div
                className="absolute inset-0 z-40 bg-black/45"
                onClick={() => setConfirmDiscard(false)}
                aria-hidden="true"
              />
              <div
                role="alert"
                className={cn(
                  "absolute inset-x-3 top-3 z-50 rounded-xl border p-3 space-y-2.5 shadow-2xl",
                  isDark
                    ? "bg-zinc-950 border-amber-500/45 text-amber-200"
                    : "bg-amber-50 border-amber-400 text-amber-950",
                )}
              >
                <p className="text-xs font-bold leading-snug">
                  {isAnyUploading
                    ? `Video upload in progress (${pillUploadPctText}). Minimize to keep uploading while you browse, or cancel the upload?`
                    : "Close form? Your draft stays saved for 6 hours."}
                </p>
                <div className="flex items-center justify-end gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setConfirmDiscard(false)}
                    className={cn(
                      "min-h-[40px] px-3 rounded-lg border font-mono text-[11px] font-black uppercase tracking-wider cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                      isDark
                        ? "bg-zinc-900 border-white/15 text-zinc-100 hover:bg-zinc-800"
                        : "bg-white border-black/15 text-zinc-900 hover:bg-zinc-100",
                    )}
                  >
                    Stay
                  </button>

                  {isAnyUploading ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDiscard(false);
                          setIsMinimized(true);
                        }}
                        className="min-h-[40px] px-3 rounded-lg bg-orange-600 hover:bg-orange-500 text-white font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                      >
                        <Minimize2 size={13} />
                        <span>Minimize</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleCancelUploadAndClose}
                        className="min-h-[40px] px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-mono text-[11px] font-black uppercase tracking-wider cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                      >
                        Cancel Upload
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDiscard(false);
                        setIsOpen(false);
                      }}
                      className="min-h-[40px] px-3 rounded-lg bg-orange-600 hover:bg-orange-500 text-white font-mono text-[11px] font-black uppercase tracking-wider cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                    >
                      Close
                    </button>
                  )}
                </div>
              </div>
            </>
          )}

          {(!isOnline || networkRetryMode !== null) && !completedReceipt && (
            <div
              role="status"
              className={cn(
                "rounded-xl border px-3 py-2 flex items-center justify-between gap-2.5 text-xs",
                !isOnline
                  ? isDark
                    ? "bg-amber-500/10 border-amber-500/35 text-amber-200"
                    : "bg-amber-50 border-amber-300 text-amber-950"
                  : isDark
                    ? "bg-orange-500/10 border-orange-500/35 text-orange-100"
                    : "bg-orange-50 border-orange-300 text-orange-950",
              )}
            >
              <div className="flex items-center gap-2 min-w-0">
                <WifiOff
                  size={14}
                  className={cn(
                    "shrink-0",
                    !isOnline ? "text-amber-500" : "text-orange-500",
                  )}
                />
                <span className="font-medium leading-snug">
                  {!isOnline
                    ? "Offline — your clip & details stay saved here until signal returns."
                    : "Back online — tap Retry Now to finish submitting with your saved ID."}
                </span>
              </div>
              {isOnline && networkRetryMode !== null && (
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => {
                    if (networkRetryMode === "course") {
                      void handleSubmitCourse();
                    } else {
                      void handleSubmitRun();
                    }
                  }}
                  className="shrink-0 min-h-[38px] px-3 rounded-lg bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white font-mono text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                >
                  <RotateCcw size={12} />
                  <span>Retry Now</span>
                </button>
              )}
            </div>
          )}

          {completedReceipt ? (
            <Suspense
              fallback={
                <div className="py-12 flex items-center justify-center">
                  <Loader2 size={20} className="animate-spin text-orange-500" />
                </div>
              }
            >
              <SubmitConfirmation
                receipt={completedReceipt}
                impactPreview={completedReceiptImpact}
                localVideoFile={
                  completedReceipt.kind === "course"
                    ? courseController.state.file
                    : runController.state.file
                }
                onOpenInVideoLab={handleOpenReceiptInVideoLab}
                canOpenCourse={canOpenReceiptCourse}
                onOpenCourse={handleOpenCourseFromReceipt}
                isDark={isDark}
                bodyTextCls={bodyTextCls}
                onPreviewVideo={(url, title) => openVideo(url, title || null)}
                onSubmitAnother={handleSubmitAnother}
                onClose={() => setIsOpen(false)}
              />
            </Suspense>
          ) : receiptsOnlyView ? (
            <Suspense
              fallback={
                <div className="py-12 flex items-center justify-center">
                  <Loader2 size={20} className="animate-spin text-orange-500" />
                </div>
              }
            >
              <SubmitReceiptsSection
                receipts={receipts}
                submissionStatuses={submissionStatuses}
                courseRunsHistory={courseRunsHistory}
                lbAT_Courses={lbAT}
                cMet={cMet}
                showReceipts
                onToggleShow={() => {}}
                fullPage
                onBackToForm={() => setReceiptsOnlyView(false)}
                onPreviewVideo={(url, title) => openVideo(url, title || null)}
                onOpenCourse={handleOpenCourseFromReceipt}
                onEditRejected={handleEditRejectedReceipt}
                onRemoveReceipt={(id) => removeLocalReceipt(id)}
                isDark={isDark}
                bodyTextCls={bodyTextCls}
              />
            </Suspense>
          ) : (
            <>
              {submitMode === "run" ? (
                <SubmitRunForm
                  formId="asr-submit-run-form"
                  isCourseLocked={isCourseContextLocked}
                  onUnlockCourse={() => setIsCourseContextLocked(false)}
                  selectedCourseName={selectedCourseName}
                  selectedCourseLocation={selectedCourseLocation}
                  onSelectCourse={(name, loc) => {
                    setSelectedCourseName(name);
                    setSelectedCourseLocation(loc || "");
                  }}
                  onClearCourse={() => {
                    setSelectedCourseName("");
                    setSelectedCourseLocation("");
                    setIsCourseContextLocked(false);
                  }}
                  onSwitchToNewCourse={(prefillName, prefillGps) => {
                    if (prefillName) setNewCourseName(prefillName);
                    if (prefillGps && !coordsInput.trim()) {
                      const parsed = parseAndFormatCoordinates(prefillGps);
                      if (parsed) {
                        hydrateClipCoordsAndReverseGeocode(
                          parsed.lat,
                          parsed.lng,
                        );
                      } else {
                        setCoordsInput(prefillGps);
                      }
                    }
                    if (
                      (videoUrl ||
                        runController.state.file ||
                        runSnap.isUploading) &&
                      !courseVideoUrl &&
                      !courseSnap.isUploading
                    ) {
                      if (videoUrl) {
                        setCourseVideoUrl(videoUrl);
                        setCourseUploadedMeta(uploadedClipMeta);
                        setVideoUrl("");
                        setUploadedClipMeta(null);
                      }
                      if (startAtText && !courseStartAtText) {
                        setCourseStartAtText(startAtText);
                        setStartAtText("");
                      }
                      promoteSlot("run", "course");
                    }
                    if (runTimeText && !courseRunTimeText) {
                      setCourseRunTimeText(runTimeText);
                      setCourseRunMode("official");
                      if (runTimingMarks && !courseTimingMarks) {
                        setCourseTimingMarks(runTimingMarks);
                      }
                    }
                    if (playerName && !firstRunner) {
                      setFirstRunner(playerName);
                      setFirstRunnerDivision(division);
                    }
                    if (playerName && !leadSetters) {
                      setLeadSetters(playerName);
                    }
                    setIsCourseContextLocked(false);
                    setQueuedAutoSubmit(false);
                    setCourseStep(1);
                    setSubmitMode("course");
                  }}
                  runTimeText={runTimeText}
                  onRunTimeChange={setRunTimeText}
                  playerName={playerName}
                  onPlayerNameChange={setPlayerName}
                  division={division}
                  onDivisionChange={setDivision}
                  videoUrl={videoUrl}
                  onVideoUrlChange={setVideoUrl}
                  uploadedClipMeta={uploadedClipMeta}
                  onUploadedClipMetaChange={setUploadedClipMeta}
                  startAtText={startAtText}
                  onStartAtChange={setStartAtText}
                  runDate={runDate}
                  onRunDateChange={setRunDate}
                  filmer={filmer}
                  onFilmerChange={setFilmer}
                  shoes={shoes}
                  onShoesChange={setShoes}
                  camera={camera}
                  onCameraChange={setCamera}
                  uploadController={runController}
                  dateAutoFromClip={runDateAutoFromClip}
                  onClearDateAutoFromClip={() => setRunDateAutoFromClip(false)}
                  timingMarks={runTimingMarks}
                  onTimingMarksChange={setRunTimingMarks}
                  hasLabDraft={hasLabRunTimeOrigin}
                  onOpenVideoLab={handleOpenVideoLab}
                  capabilities={capabilities}
                  capabilitiesLoading={capabilitiesLoading}
                  masterCourseList={masterCourseList || []}
                  cMet={cMet || {}}
                  courseRecords_M_AT={courseRecords_M_AT || {}}
                  courseRecords_F_AT={courseRecords_F_AT || {}}
                  lbAT={lbAT}
                  lbSeason26={lbSeason26}
                  courseRunsHistory={courseRunsHistory}
                  personSuggestions={personSuggestions}
                  onPreviewVideo={(url, title) => openVideo(url, title || null)}
                  onPrimaryAction={handleRunPrimaryAction}
                  submitError={submitError}
                  webhookFallbackNeeded={webhookFallbackNeeded}
                  theme={theme}
                  isDark={isDark}
                  inputCls={inputCls}
                  labelCls={labelCls}
                  bodyTextCls={bodyTextCls}
                />
              ) : (
                <Suspense
                  fallback={
                    <div className="py-12 flex items-center justify-center">
                      <Loader2 size={20} className="animate-spin text-orange-500" />
                    </div>
                  }
                >
                  <SubmitCourseForm
                  formId="asr-submit-course-form"
                  step={courseStep}
                  onStepChange={setCourseStep}
                  courseRunMode={courseRunMode}
                  onCourseRunModeChange={setCourseRunMode}
                  courseVideoUrl={courseVideoUrl}
                  onCourseVideoUrlChange={setCourseVideoUrl}
                  courseUploadedMeta={courseUploadedMeta}
                  onCourseUploadedMetaChange={setCourseUploadedMeta}
                  courseStartAtText={courseStartAtText}
                  onCourseStartAtChange={setCourseStartAtText}
                  firstRunner={firstRunner}
                  onFirstRunnerChange={setFirstRunner}
                  firstRunnerDivision={firstRunnerDivision}
                  onFirstRunnerDivisionChange={setFirstRunnerDivision}
                  courseRunTimeText={courseRunTimeText}
                  onCourseRunTimeChange={setCourseRunTimeText}
                  newCourseName={newCourseName}
                  onNewCourseNameChange={setNewCourseName}
                  coordsInput={coordsInput}
                  onCoordsInputChange={setCoordsInput}
                  locationInput={locationInput}
                  onLocationInputChange={setLocationInput}
                  courseType={courseType}
                  onCourseTypeChange={setCourseType}
                  startType={startType}
                  onStartTypeChange={setStartType}
                  rating={rating}
                  onRatingChange={setRating}
                  leadSetters={leadSetters}
                  onLeadSettersChange={setLeadSetters}
                  assistantSetters={assistantSetters}
                  onAssistantSettersChange={setAssistantSetters}
                  dateSet={dateSet}
                  onDateSetChange={setDateSet}
                  courseFilmer={courseFilmer}
                  onCourseFilmerChange={setCourseFilmer}
                  lengthM={lengthM}
                  onLengthMChange={setLengthM}
                  elevationM={elevationM}
                  onElevationMChange={setElevationM}
                  textures={textures}
                  onTexturesChange={setTextures}
                  interfaces={interfaces}
                  onInterfacesChange={setInterfaces}
                  shape={shape}
                  onShapeChange={setShape}
                  uploadController={courseController}
                  gpsAutoFromClip={courseGpsAutoFromClip}
                  onClearGpsAutoFromClip={() => setCourseGpsAutoFromClip(false)}
                  dateAutoFromClip={courseDateAutoFromClip}
                  onClearDateAutoFromClip={() =>
                    setCourseDateAutoFromClip(false)
                  }
                  timingMarks={courseTimingMarks}
                  onTimingMarksChange={setCourseTimingMarks}
                  capabilities={capabilities}
                  capabilitiesLoading={capabilitiesLoading}
                  masterCourseList={masterCourseList || []}
                  existingCoursePins={existingCoursePins}
                  sessionAnchorCoords={sessionAnchorCoords}
                  personSuggestions={personSuggestions}
                  onSwitchToExistingCourse={(existingName) => {
                    const resolved = resolveCanonicalCourse(
                      existingName,
                      undefined,
                    );
                    setSelectedCourseName(resolved.name);
                    setSelectedCourseLocation(resolved.location);
                    if (
                      (courseVideoUrl ||
                        courseController.state.file ||
                        courseSnap.isUploading) &&
                      !videoUrl &&
                      !runSnap.isUploading
                    ) {
                      if (courseVideoUrl) {
                        setVideoUrl(courseVideoUrl);
                        setUploadedClipMeta(courseUploadedMeta);
                        setCourseVideoUrl("");
                        setCourseUploadedMeta(null);
                      }
                      if (courseStartAtText && !startAtText) {
                        setStartAtText(courseStartAtText);
                        setCourseStartAtText("");
                      }
                      promoteSlot("course", "run");
                    }
                    if (courseRunTimeText && !runTimeText) {
                      setRunTimeText(courseRunTimeText);
                      if (courseTimingMarks && !runTimingMarks) {
                        setRunTimingMarks(courseTimingMarks);
                      }
                    }
                    setQueuedAutoSubmit(false);
                    setSubmitMode("run");
                  }}
                  onPreviewVideo={(url, title) => openVideo(url, title || null)}
                  onPrimaryAction={handleCoursePrimaryAction}
                  submitError={submitError}
                  webhookFallbackNeeded={webhookFallbackNeeded}
                  theme={theme}
                  isDark={isDark}
                  inputCls={inputCls}
                  labelCls={labelCls}
                  bodyTextCls={bodyTextCls}
                />
                </Suspense>
              )}
            </>
          )}
        </div>
      </ASRModalShell>
    </>
  );
}
