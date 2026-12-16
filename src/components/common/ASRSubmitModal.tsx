import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchCourseDetail } from "../../hooks/useASRData";
import { useLocalReceiptsSummary } from "../../hooks/useLocalReceiptsSummary";
import { consumeModalHistorySlotForNavigation } from "../../hooks/useModalBehavior";
import {
  cn,
  createSlug,
  formatLocation,
  normalizeName,
} from "../../lib/asr-utils";
import {
  buildPersonSuggestions,
  extractCoursePins,
} from "../../lib/submit-geo";
import {
  clearSubmitDraft,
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
import { useAppStore } from "../../store/useAppStore";
import { useDataStore } from "../../store/useDataStore";
import { ThemeContext } from "../../theme-context";
import { ASRModalShell } from "./ASRModalShell";
import { InspectorSegmentedControl } from "./ASRPrimitives";
import { SubmitConfirmation } from "./submit/SubmitConfirmation";
import { SubmitCourseForm } from "./submit/SubmitCourseForm";
import { SubmitReceiptsSection } from "./submit/SubmitReceiptsSection";
import { SubmitRunForm } from "./submit/SubmitRunForm";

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

export function ASRSubmitModal() {
  const navigate = useNavigate();
  const isOpen = useAppStore((s) => s.isSubmitModalOpen);
  const setIsOpen = useAppStore((s) => s.setIsSubmitModalOpen);
  const submitDraft = useAppStore((s) => s.submitDraft);
  const setSubmitDraft = useAppStore((s) => s.setSubmitDraft);
  const submitContext = useAppStore((s) => s.submitContext);
  const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);
  const openVideo = useAppStore((s) => s.openVideo);

  const atMet = useDataStore((s) => s.atMet);
  const setterMet = useDataStore((s) => s.setterMet);
  const cMet = useDataStore((s) => s.cMet);
  const masterCourseList = useDataStore((s) => s.masterCourseList);
  const courseRecords_M_AT = useDataStore((s) => s.courseRecords_M_AT);
  const courseRecords_F_AT = useDataStore((s) => s.courseRecords_F_AT);
  const courseRunsHistory = useDataStore((s) => s.courseRunsHistory);
  const lbAT = useDataStore((s) => s.lbAT);
  const submissionStatuses = useDataStore((s) => s.submissionStatuses);
  const snapshotKind = useDataStore((s) => s.snapshotKind);
  const hydratedCourses = useDataStore((s) => s.hydratedCourses);
  const triggerRefresh = useDataStore((s) => s.triggerRefresh);

  const theme = (useContext(ThemeContext) || "dark") as "light" | "dark";
  const isDark = theme === "dark";

  const { receipts } = useLocalReceiptsSummary();

  // Capabilities state (SWR from cache + live background refresh)
  const [capabilities, setCapabilities] = useState<SubmitCapabilities>(
    () => getCachedSubmitCapabilities().capabilities,
  );
  const [capabilitiesLoading, setCapabilitiesLoading] = useState<boolean>(
    () => !getCachedSubmitCapabilities().isHydrated,
  );

  // Modal orchestration state
  const [submitMode, setSubmitMode] = useState<"run" | "course">("run");
  const [receiptsOnlyView, setReceiptsOnlyView] = useState(false);
  const [showReceiptsDrawer, setShowReceiptsDrawer] = useState(false);
  const [completedReceipt, setCompletedReceipt] =
    useState<LocalSubmissionReceipt | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [webhookFallbackNeeded, setWebhookFallbackNeeded] = useState(false);

  // Run form state
  const [selectedCourseName, setSelectedCourseName] = useState("");
  const [selectedCourseLocation, setSelectedCourseLocation] = useState("");
  const [runTimeText, setRunTimeText] = useState("");
  const [playerName, setPlayerName] = useState("");
  const [division, setDivision] = useState<"M" | "F">("M");
  const [videoUrl, setVideoUrl] = useState("");
  const [uploadedClipMeta, setUploadedClipMeta] =
    useState<UploadedClipMeta | null>(null);
  const [startAtText, setStartAtText] = useState("");
  const [runDate, setRunDate] = useState(() => formatLocalIsoDate());
  const [filmer, setFilmer] = useState("");
  const [shoes, setShoes] = useState("");
  const [camera, setCamera] = useState("");
  const [pendingLabVideoFile, setPendingLabVideoFile] = useState<File | null>(
    null,
  );

  // New Course form state
  const [courseStep, setCourseStep] = useState<1 | 2 | 3>(1);
  const [courseRunMode, setCourseRunMode] = useState<CourseRunMode>("official");
  const [courseVideoUrl, setCourseVideoUrl] = useState("");
  const [courseUploadedMeta, setCourseUploadedMeta] =
    useState<UploadedClipMeta | null>(null);
  const [courseStartAtText, setCourseStartAtText] = useState("");
  const [firstRunner, setFirstRunner] = useState("");
  const [firstRunnerDivision, setFirstRunnerDivision] = useState<"M" | "F">("M");
  const [courseRunTimeText, setCourseRunTimeText] = useState("");
  const [newCourseName, setNewCourseName] = useState("");
  const [coordsInput, setCoordsInput] = useState("");
  const [locationInput, setLocationInput] = useState("");
  const [courseType, setCourseType] = useState("Street");
  const [startType, setStartType] = useState<"open" | "closed">("open");
  const [rating, setRating] = useState("🔵");
  const [leadSetters, setLeadSetters] = useState("");
  const [assistantSetters, setAssistantSetters] = useState("");
  const [dateSet, setDateSet] = useState(() => formatLocalIsoDate());
  const [courseFilmer, setCourseFilmer] = useState("");
  const [lengthM, setLengthM] = useState("");
  const [elevationM, setElevationM] = useState("");
  const [textures, setTextures] = useState("");
  const [interfaces, setInterfaces] = useState("");
  const [shape, setShape] = useState("");

  const pinnedAthleteProfile = useMemo(() => {
    if (!pinnedPlayerKey) return undefined;
    return atMet?.[pinnedPlayerKey];
  }, [pinnedPlayerKey, atMet]);

  // Prefetch direct-upload capabilities on mount & modal open
  useEffect(() => {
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

  // Hydrate form state when modal opens
  useEffect(() => {
    if (!isOpen) {
      setConfirmDiscard(false);
      setSubmitError(null);
      setWebhookFallbackNeeded(false);
      setCompletedReceipt(null);
      setReceiptsOnlyView(false);
      setPendingLabVideoFile(null);
      return;
    }

    const lastSub = loadLastSubmitter();
    const savedDraft = loadSubmitDraft();
    const defaultName =
      pinnedAthleteProfile?.name ||
      pinnedPlayerKey ||
      lastSub?.playerName ||
      "";
    const defaultDiv: "M" | "F" =
      submitDraft?.division === "M" || submitDraft?.division === "F"
        ? submitDraft.division
        : pinnedAthleteProfile?.gender === "F"
          ? "F"
          : pinnedAthleteProfile?.gender === "M"
            ? "M"
            : lastSub?.division || "M";
    const today = formatLocalIsoDate();

    setCompletedReceipt(null);
    setSubmitError(null);
    setWebhookFallbackNeeded(false);
    setConfirmDiscard(false);

    if (submitContext?.showReceipts) {
      setReceiptsOnlyView(true);
      setShowReceiptsDrawer(true);
    } else {
      setReceiptsOnlyView(false);
    }

    // Priority 1: Handoff from `/lab` Stopwatch (`submitDraft`)
    if (submitDraft) {
      setSubmitMode("run");
      const resolved = resolveCanonicalCourse(
        submitDraft.courseName || submitContext?.courseName,
        submitDraft.location || submitContext?.location,
      );
      setSelectedCourseName(resolved.name);
      setSelectedCourseLocation(resolved.location);
      if (
        typeof submitDraft.runTimeSec === "number" &&
        Number.isFinite(submitDraft.runTimeSec) &&
        submitDraft.runTimeSec > 0
      ) {
        setRunTimeText(submitDraft.runTimeSec.toFixed(2));
      } else {
        setRunTimeText("");
      }
      setPlayerName(defaultName);
      setDivision(defaultDiv);
      setVideoUrl("");
      setUploadedClipMeta(null);
      setStartAtText("");
      setRunDate(today);
      setFilmer("");
      setShoes("");
      setCamera("");
      setPendingLabVideoFile(submitDraft.videoFile || null);
      return;
    }

    // Priority 2: Contextual open (e.g. from CourseDetails or Map)
    if (
      submitContext?.courseName ||
      submitContext?.mode ||
      submitContext?.prefillCoords ||
      submitContext?.prefillCity
    ) {
      const targetMode = submitContext.mode || "run";
      setSubmitMode(targetMode);
      const resolved = resolveCanonicalCourse(
        submitContext.courseName,
        submitContext.location,
      );
      setSelectedCourseName(resolved.name);
      setSelectedCourseLocation(resolved.location);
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
      setCourseStep(savedDraft.courseStep || 1);
      setSelectedCourseName(savedDraft.selectedCourseName || "");
      setSelectedCourseLocation(savedDraft.selectedCourseLocation || "");
      setRunTimeText(savedDraft.runTimeText || "");
      setPlayerName(savedDraft.playerName || defaultName);
      setDivision(savedDraft.division === "F" ? "F" : defaultDiv);
      setVideoUrl(savedDraft.videoUrl || "");
      setUploadedClipMeta(savedDraft.runUploadedMeta || null);
      setStartAtText(savedDraft.startAtText || "");
      setRunDate(savedDraft.runDate || today);
      setFilmer(savedDraft.filmer || "");
      setShoes(savedDraft.shoes || "");
      setCamera(savedDraft.camera || "");

      setCourseRunMode(savedDraft.courseRunMode || "official");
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
      setRating(savedDraft.rating || "🔵");
      setLengthM(savedDraft.lengthM || "");
      setElevationM(savedDraft.elevationM || "");
      setTextures(savedDraft.textures || "");
      setInterfaces(savedDraft.interfaces || "");
      setShape(savedDraft.shape || "");
      setLeadSetters(savedDraft.leadSetters || defaultName);
      setAssistantSetters(savedDraft.assistantSetters || "");
      setFirstRunner(savedDraft.firstRunner || defaultName);
      setFirstRunnerDivision(
        savedDraft.firstRunnerDivision === "F" ? "F" : defaultDiv,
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
    setCourseStep(1);
    setCourseRunMode("official");
    setSelectedCourseName("");
    setSelectedCourseLocation("");
    setRunTimeText("");
    setPlayerName(defaultName);
    setDivision(defaultDiv);
    setVideoUrl("");
    setUploadedClipMeta(null);
    setStartAtText("");
    setRunDate(today);
    setFilmer("");
    setShoes("");
    setCamera("");
    setNewCourseName("");
    setCoordsInput("");
    setLocationInput("");
    setCourseType("Street");
    setStartType("open");
    setRating("🔵");
    setLeadSetters(defaultName);
    setAssistantSetters("");
    setFirstRunner(defaultName);
    setFirstRunnerDivision(defaultDiv);
    setCourseRunTimeText("");
    setCourseVideoUrl("");
    setCourseUploadedMeta(null);
    setCourseStartAtText("");
    setDateSet(today);
    setCourseFilmer("");
    setLengthM("");
    setElevationM("");
    setTextures("");
    setInterfaces("");
    setShape("");
  }, [
    isOpen,
    pinnedAthleteProfile,
    pinnedPlayerKey,
    resolveCanonicalCourse,
    submitContext,
    submitDraft,
  ]);

  // Hydrate course detail records on demand so Projected LQ has full leaderboard data
  useEffect(() => {
    if (!isOpen || submitMode !== "run" || !selectedCourseName) return;
    const cKey = selectedCourseName.toUpperCase();
    if (snapshotKind !== "full" && !hydratedCourses[cKey]) {
      void fetchCourseDetail(selectedCourseName);
    }
  }, [isOpen, submitMode, selectedCourseName, snapshotKind, hydratedCourses]);

  // Auto-persist 6-hour draft while editing
  useEffect(() => {
    if (!isOpen || completedReceipt || receiptsOnlyView || submitDraft) return;
    const hasMeaningfulInput = Boolean(
      videoUrl.trim() ||
        runTimeText.trim() ||
        courseVideoUrl.trim() ||
        newCourseName.trim() ||
        coordsInput.trim() ||
        courseRunTimeText.trim(),
    );
    if (!hasMeaningfulInput) return;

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
      rating,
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
    isOpen,
    completedReceipt,
    receiptsOnlyView,
    submitDraft,
    submitMode,
    courseStep,
    selectedCourseName,
    selectedCourseLocation,
    runTimeText,
    playerName,
    division,
    videoUrl,
    uploadedClipMeta,
    startAtText,
    runDate,
    filmer,
    shoes,
    camera,
    courseRunMode,
    newCourseName,
    coordsInput,
    locationInput,
    courseType,
    startType,
    rating,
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
    "w-full min-h-[44px] px-3 rounded-xl border text-[16px] font-medium outline-none transition-colors focus:border-orange-500/70 placeholder:opacity-45",
    isDark
      ? "bg-zinc-900/90 border-white/[0.1] text-white"
      : "bg-zinc-50 border-black/[0.1] text-zinc-900",
  );

  const handleOpenVideoLab = useCallback(() => {
    const targetLabUrl = selectedCourseName
      ? `/lab?tool=timer&course=${encodeURIComponent(selectedCourseName)}`
      : "/lab?tool=timer";
    const replaceSlot = consumeModalHistorySlotForNavigation("shell");
    setConfirmDiscard(false);
    setIsOpen(false);
    navigate(targetLabUrl, { replace: replaceSlot });
  }, [navigate, selectedCourseName, setIsOpen]);

  const handleConsumeLabFile = useCallback(() => {
    setPendingLabVideoFile(null);
    if (submitDraft?.videoFile) {
      setSubmitDraft({ ...submitDraft, videoFile: null });
    }
  }, [setSubmitDraft, submitDraft]);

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
    if (!selectedCourseName.trim()) {
      setSubmitError("Select an existing ASR course or switch to Set a Course.");
      return;
    }
    const timeCheck = parseAndValidateRunTime(runTimeText);
    if (timeCheck.ok === false) {
      setSubmitError(timeCheck.error);
      return;
    }
    if (playerName.trim().length < 2) {
      setSubmitError("Enter the athlete's name.");
      return;
    }

    const runId = createSubmissionId("run");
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
            division,
            event: (runDate || "").startsWith("2026") ? "2026" : "",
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
              "Could not save your run right now. Copy details below and post in Apex Skool.",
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
              "Could not submit your run right now. Try again or post in Apex Skool.",
          );
          return;
        }
        if (json.runId) finalRunId = json.runId;
        if (json.normalizedVideoUrl) finalVideoUrl = json.normalizedVideoUrl;
      }

      const receipt: LocalSubmissionReceipt = {
        runId: finalRunId,
        kind: "run",
        courseName: upperCourse,
        playerName: cleanPlayer,
        division,
        runTimeSec: timeCheck.seconds,
        date: runDate || formatLocalIsoDate(),
        videoUrl: finalVideoUrl,
        submittedAt: Date.now(),
        hadPriorRun,
        filmer: filmer.trim() || undefined,
        shoes: shoes.trim() || undefined,
        camera: camera.trim() || undefined,
      };
      saveLocalReceipt(receipt);
      saveLastSubmitter({
        playerName: cleanPlayer,
        division,
        country: playerCountry || undefined,
      });
      clearSubmitDraft();
      setSubmitDraft(null);
      setCompletedReceipt(receipt);
      triggerRefresh();
    } catch {
      setWebhookFallbackNeeded(true);
      setSubmitError(
        "Network timeout while saving your run. Try again or copy details to Apex Skool.",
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
    selectedCourseName,
    setSubmitDraft,
    shoes,
    startAtText,
    triggerRefresh,
    uploadedClipMeta?.uploadToken,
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

    const cleanCourseName = newCourseName
      .replace(/\s*\(PENDING\)\s*$/i, "")
      .trim()
      .toUpperCase();
    if (cleanCourseName.length < 2) {
      setSubmitError("Enter a course name.");
      return;
    }

    const coords = parseAndFormatCoordinates(coordsInput);
    if (!coords) {
      setSubmitError("Drop a start-block GPS pin on Step 2.");
      return;
    }

    const loc = splitLocationParts(locationInput);
    if (!loc.city || !loc.country) {
      setSubmitError(
        "Include both City and Country on Step 2 (e.g. Denver, USA or Paris, France).",
      );
      return;
    }

    const effectiveLeadSetters = (leadSetters.trim() || firstRunner.trim());
    if (effectiveLeadSetters.length < 2) {
      setSubmitError("Enter at least one Lead Setter.");
      return;
    }

    const effectiveRunner = (firstRunner.trim() || effectiveLeadSetters);
    let validatedTimeSec: number | undefined;
    if (courseRunMode === "official" || courseRunTimeText.trim()) {
      const timeCheck = parseAndValidateRunTime(courseRunTimeText);
      if (timeCheck.ok === false) {
        setSubmitError(timeCheck.error);
        return;
      }
      validatedTimeSec = timeCheck.seconds;
    }

    const runId = createSubmissionId("course");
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
            submissionType: "new_course",
            courseRunMode,
            runId,
            courseName: cleanCourseName,
            date: dateSet || formatLocalIsoDate(),
            player: effectiveRunner,
            runTimeSec: validatedTimeSec,
            division: firstRunnerDivision,
            event: (dateSet || "").startsWith("2026") ? "2026" : "",
            videoUrl: videoCheck.normalizedUrl,
            filmer: courseFilmer.trim(),
            city: loc.city,
            state: loc.stateProv,
            country: loc.country,
            coordinates: coords.formatted,
            googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${coords.lat.toFixed(6)},${coords.lng.toFixed(6)}`,
            rating,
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
              "Could not save this course right now. Copy details below and post in Apex Skool.",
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
            rating,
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
              "Could not submit this course right now. Try again or post in Apex Skool.",
          );
          return;
        }
        if (json.runId) finalRunId = json.runId;
        if (json.normalizedVideoUrl) finalVideoUrl = json.normalizedVideoUrl;
      }

      const receipt: LocalSubmissionReceipt = {
        runId: finalRunId,
        kind: "course",
        courseRunMode,
        courseName: cleanCourseName,
        playerName: effectiveRunner,
        division: firstRunnerDivision,
        runTimeSec: validatedTimeSec ?? null,
        date: dateSet || formatLocalIsoDate(),
        videoUrl: finalVideoUrl,
        submittedAt: Date.now(),
        provisional: true,
        city: loc.city,
        stateProv: loc.stateProv || undefined,
        country: loc.country,
        coordinates: coords.formatted,
        rating,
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
        division: firstRunnerDivision,
        country: loc.country || undefined,
      });
      clearSubmitDraft();
      setCompletedReceipt(receipt);
      triggerRefresh();
    } catch {
      setWebhookFallbackNeeded(true);
      setSubmitError(
        "Network timeout while saving this course. Try again or copy details to Apex Skool.",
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
  ]);

  const handleEditRejectedReceipt = useCallback(
    (r: LocalSubmissionReceipt) => {
      setReceiptsOnlyView(false);
      setShowReceiptsDrawer(false);
      setCompletedReceipt(null);
      setSubmitError(null);
      setWebhookFallbackNeeded(false);

      if (r.kind === "course") {
        setSubmitMode("course");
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
        setRating(r.rating || "🔵");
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
    [resolveCanonicalCourse],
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
    setCompletedReceipt(null);
    setSubmitError(null);
    setWebhookFallbackNeeded(false);
    setVideoUrl("");
    setUploadedClipMeta(null);
    setStartAtText("");
    setRunTimeText("");
    setCourseVideoUrl("");
    setCourseUploadedMeta(null);
    setCourseStartAtText("");
    setCourseRunTimeText("");
    setNewCourseName("");
    setCourseStep(1);
  };

  const isDirty = useMemo(() => {
    if (completedReceipt || receiptsOnlyView) return false;
    if (submitMode === "course") {
      return Boolean(
        courseVideoUrl.trim() ||
          newCourseName.trim() ||
          coordsInput.trim() ||
          courseRunTimeText.trim(),
      );
    }
    return Boolean(videoUrl.trim() || runTimeText.trim());
  }, [
    completedReceipt,
    coordsInput,
    courseRunTimeText,
    courseVideoUrl,
    newCourseName,
    receiptsOnlyView,
    runTimeText,
    submitMode,
    videoUrl,
  ]);

  const handleRequestClose = () => {
    if (isSubmitting) return;
    if (isDirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    setIsOpen(false);
  };

  const modalTitle = completedReceipt
    ? "Submission Queued"
    : receiptsOnlyView
      ? "Your Submissions"
      : submitMode === "course"
        ? "Set a New Course"
        : selectedCourseName
          ? `Submit Run — ${selectedCourseName}`
          : "Submit Timed Run";

  const modalSubtitle = completedReceipt
    ? "Community-audited. Raw video proof."
    : receiptsOnlyView
      ? "Live status synced from the ASR master ledger."
      : submitMode === "course"
        ? "Everybody owns the map. Permanent urban geometry."
        : "You against the clock. Time starts and stops on initial contact.";

  return (
    <ASRModalShell
      isOpen={isOpen}
      onClose={handleRequestClose}
      title={modalTitle}
      subtitle={modalSubtitle}
      theme={theme}
      maxWidthClass="max-w-md"
    >
      <div className="p-3.5 sm:p-5 space-y-3.5">
        {confirmDiscard && (
          <div
            role="alert"
            className={cn(
              "rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2",
              isDark
                ? "bg-amber-500/12 border-amber-500/35 text-amber-200"
                : "bg-amber-50 border-amber-300 text-amber-950",
            )}
          >
            <span className="text-xs font-bold leading-snug">
              Close form? Your draft stays saved for 6 hours.
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmDiscard(false)}
                className={cn(
                  "min-h-[38px] px-3 rounded-lg border text-[11px] font-black uppercase tracking-wider cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isDark
                    ? "bg-zinc-900 border-white/15 text-zinc-100 hover:bg-zinc-800"
                    : "bg-white border-black/15 text-zinc-900 hover:bg-zinc-100",
                )}
              >
                Stay
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDiscard(false);
                  setIsOpen(false);
                }}
                className="min-h-[38px] px-3 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-[11px] font-black uppercase tracking-wider cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
              >
                Close
              </button>
            </div>
          </div>
        )}

        {completedReceipt ? (
          <SubmitConfirmation
            receipt={completedReceipt}
            isDark={isDark}
            bodyTextCls={bodyTextCls}
            onPreviewVideo={(url, title) => openVideo(url, title || null)}
            onSubmitAnother={handleSubmitAnother}
            onClose={() => setIsOpen(false)}
          />
        ) : receiptsOnlyView ? (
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
        ) : (
          <>
            <InspectorSegmentedControl<"run" | "course">
              ariaLabel="Submission type"
              roleVariant="tablist"
              fullWidth
              theme={theme}
              value={submitMode}
              onChange={(nextMode) => {
                setSubmitMode(nextMode);
                setSubmitError(null);
                setWebhookFallbackNeeded(false);
              }}
              options={[
                { value: "run", label: "LOG A RUN" },
                { value: "course", label: "SET A COURSE" },
              ]}
            />

            {submitMode === "run" ? (
              <SubmitRunForm
                selectedCourseName={selectedCourseName}
                selectedCourseLocation={selectedCourseLocation}
                onSelectCourse={(name, loc) => {
                  setSelectedCourseName(name);
                  setSelectedCourseLocation(loc || "");
                }}
                onClearCourse={() => {
                  setSelectedCourseName("");
                  setSelectedCourseLocation("");
                }}
                onSwitchToNewCourse={(prefillName, prefillGps) => {
                  if (prefillName) setNewCourseName(prefillName);
                  if (prefillGps && !coordsInput) setCoordsInput(prefillGps);
                  if (videoUrl && !courseVideoUrl) {
                    setCourseVideoUrl(videoUrl);
                    setCourseUploadedMeta(uploadedClipMeta);
                  }
                  if (runTimeText && !courseRunTimeText) {
                    setCourseRunTimeText(runTimeText);
                  }
                  if (playerName && !firstRunner) {
                    setFirstRunner(playerName);
                    setFirstRunnerDivision(division);
                  }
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
                initialVideoFile={pendingLabVideoFile}
                onInitialVideoFileConsumed={handleConsumeLabFile}
                hasLabDraft={Boolean(submitDraft?.runTimeSec)}
                onOpenVideoLab={handleOpenVideoLab}
                capabilities={capabilities}
                capabilitiesLoading={capabilitiesLoading}
                masterCourseList={masterCourseList || []}
                cMet={cMet || {}}
                courseRecords_M_AT={courseRecords_M_AT || {}}
                courseRecords_F_AT={courseRecords_F_AT || {}}
                personSuggestions={personSuggestions}
                onPreviewVideo={(url, title) => openVideo(url, title || null)}
                onSubmit={handleSubmitRun}
                isSubmitting={isSubmitting}
                submitError={submitError}
                webhookFallbackNeeded={webhookFallbackNeeded}
                theme={theme}
                isDark={isDark}
                inputCls={inputCls}
                labelCls={labelCls}
                bodyTextCls={bodyTextCls}
              />
            ) : (
              <SubmitCourseForm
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
                capabilities={capabilities}
                capabilitiesLoading={capabilitiesLoading}
                masterCourseList={masterCourseList || []}
                existingCoursePins={existingCoursePins}
                personSuggestions={personSuggestions}
                onSwitchToExistingCourse={(existingName) => {
                  const resolved = resolveCanonicalCourse(existingName, undefined);
                  setSelectedCourseName(resolved.name);
                  setSelectedCourseLocation(resolved.location);
                  if (courseVideoUrl && !videoUrl) {
                    setVideoUrl(courseVideoUrl);
                    setUploadedClipMeta(courseUploadedMeta);
                  }
                  if (courseRunTimeText && !runTimeText) {
                    setRunTimeText(courseRunTimeText);
                  }
                  setSubmitMode("run");
                }}
                onPreviewVideo={(url, title) => openVideo(url, title || null)}
                onSubmit={handleSubmitCourse}
                isSubmitting={isSubmitting}
                submitError={submitError}
                webhookFallbackNeeded={webhookFallbackNeeded}
                theme={theme}
                isDark={isDark}
                inputCls={inputCls}
                labelCls={labelCls}
                bodyTextCls={bodyTextCls}
              />
            )}

            <SubmitReceiptsSection
              receipts={receipts}
              submissionStatuses={submissionStatuses}
              courseRunsHistory={courseRunsHistory}
              lbAT_Courses={lbAT}
              cMet={cMet}
              showReceipts={showReceiptsDrawer}
              onToggleShow={() => setShowReceiptsDrawer((v) => !v)}
              onPreviewVideo={(url, title) => openVideo(url, title || null)}
              onOpenCourse={handleOpenCourseFromReceipt}
              onEditRejected={handleEditRejectedReceipt}
              onRemoveReceipt={(id) => removeLocalReceipt(id)}
              isDark={isDark}
              bodyTextCls={bodyTextCls}
            />
          </>
        )}
      </div>
    </ASRModalShell>
  );
}
