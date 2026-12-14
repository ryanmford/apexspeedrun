import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Plus,
  Eye,
  Network,
  ExternalLink,
  Copy,
  Check,
  LocateFixed,
  MapPin,
  Timer,
  X,
} from "lucide-react";
import { useAppStore } from "../../store/useAppStore";
import { useDataStore } from "../../store/useDataStore";
import { fetchCourseDetail } from "../../hooks/useASRData";
import { ThemeContext } from "../../theme-context";
import { consumeModalHistorySlotForNavigation } from "../../hooks/useModalBehavior";
import { computeSimulatedPlacement } from "../../lib/asr-simulation";
import {
  CONFIG,
  cn,
  copyTextWithFallback,
  createSlug,
  buildAuditPostTemplate,
  buildCourseSetAuditTemplate,
  formatLocation,
  forwardStoredUtms,
  isInstagramUrl,
  normalizeForSearch,
  rankSearchMatch,
} from "../../lib/asr-utils";
import { ASRModalShell } from "./ASRModalShell";
import { ASRSearchInput } from "./ASRSearchInput";
import { InspectorSegmentedControl } from "./ASRPrimitives";
import type { CourseData } from "../../types";

export function ASRSubmitModal() {
  const navigate = useNavigate();
  const isOpen = useAppStore((s) => s.isSubmitModalOpen);
  const setIsOpen = useAppStore((s) => s.setIsSubmitModalOpen);
  const submitDraft = useAppStore((s) => s.submitDraft);
  const submitContext = useAppStore((s) => s.submitContext);
  const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);
  const atMet = useDataStore((s) => s.atMet);
  const cMet = useDataStore((s) => s.cMet);
  const masterCourseList = useDataStore((s) => s.masterCourseList);
  const courseRecords_M_AT = useDataStore((s) => s.courseRecords_M_AT);
  const courseRecords_F_AT = useDataStore((s) => s.courseRecords_F_AT);
  const snapshotKind = useDataStore((s) => s.snapshotKind);
  const hydratedCourses = useDataStore((s) => s.hydratedCourses);
  const theme = (useContext(ThemeContext) || "dark") as "light" | "dark";
  const isDark = theme === "dark";
  const [submitMode, setSubmitMode] = useState<"run" | "course">("run");
  const [copiedTemplate, setCopiedTemplate] = useState(false);
  const [courseQuery, setCourseQuery] = useState("");
  const [pickedCourse, setPickedCourse] = useState<{
    name: string;
    location?: string;
  } | null>(null);
  const [newCourseName, setNewCourseName] = useState("");
  const [newCourseLocation, setNewCourseLocation] = useState("");
  const [newCourseCoords, setNewCourseCoords] = useState("");
  const [newCourseLength, setNewCourseLength] = useState("");
  const [newCourseElevation, setNewCourseElevation] = useState("");
  const [newCourseCheckpoints, setNewCourseCheckpoints] = useState("");
  const [athleteNameInput, setAthleteNameInput] = useState("");
  const [runTimeInput, setRunTimeInput] = useState("");
  const [runDivision, setRunDivision] = useState<"M" | "F">("M");
  const [videoLinkInput, setVideoLinkInput] = useState("");
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [hasSubmittedOrCopied, setHasSubmittedOrCopied] = useState(false);
  const [isLocatingGps, setIsLocatingGps] = useState(false);
  const [gpsStatusMessage, setGpsStatusMessage] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const pinnedAthleteProfile = useMemo(() => {
    if (!pinnedPlayerKey) return undefined;
    return atMet?.[pinnedPlayerKey];
  }, [pinnedPlayerKey, atMet]);

  const pinnedAthleteName = useMemo(() => {
    if (!pinnedPlayerKey) return undefined;
    return pinnedAthleteProfile?.name || pinnedPlayerKey;
  }, [pinnedPlayerKey, pinnedAthleteProfile]);

  useEffect(() => {
    if (isOpen) {
      setAthleteNameInput(pinnedAthleteName || "");
      setRunDivision(
        submitDraft?.division === "M" || submitDraft?.division === "F"
          ? submitDraft.division
          : pinnedAthleteProfile?.gender === "F"
            ? "F"
            : "M",
      );
      if (
        typeof submitDraft?.runTimeSec === "number" &&
        Number.isFinite(submitDraft.runTimeSec) &&
        submitDraft.runTimeSec > 0
      ) {
        setRunTimeInput(submitDraft.runTimeSec.toFixed(2));
      }
      setConfirmDiscard(false);
      setHasSubmittedOrCopied(false);
      setIsLocatingGps(false);
      setGpsStatusMessage(null);
    } else {
      setSubmitMode("run");
      setCourseQuery("");
      setPickedCourse(null);
      setNewCourseName("");
      setNewCourseLocation("");
      setNewCourseCoords("");
      setNewCourseLength("");
      setNewCourseElevation("");
      setNewCourseCheckpoints("");
      setAthleteNameInput("");
      setRunTimeInput("");
      setVideoLinkInput("");
      setConfirmDiscard(false);
      setHasSubmittedOrCopied(false);
      setIsLocatingGps(false);
      setGpsStatusMessage(null);
    }
  }, [
    isOpen,
    pinnedAthleteName,
    pinnedAthleteProfile?.gender,
    submitDraft?.division,
    submitDraft?.runTimeSec,
  ]);

  useEffect(() => {
    if (isOpen && (submitDraft || submitContext?.courseName)) {
      setSubmitMode("run");
    }
  }, [isOpen, submitDraft, submitContext?.courseName]);

  useEffect(() => {
    setConfirmDiscard(false);
    setHasSubmittedOrCopied(false);
  }, [
    submitMode,
    courseQuery,
    pickedCourse,
    newCourseName,
    newCourseLocation,
    newCourseCoords,
    newCourseLength,
    newCourseElevation,
    newCourseCheckpoints,
    athleteNameInput,
    runTimeInput,
    runDivision,
    videoLinkInput,
  ]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const bodyTextCls = isDark ? "text-zinc-400" : "text-zinc-600";
  const inputCls = cn(
    "w-full min-h-[44px] px-3 rounded-xl border text-[16px] font-medium outline-none transition-colors focus:border-orange-500/70 placeholder:opacity-45",
    isDark
      ? "bg-zinc-900/90 border-white/[0.1] text-white"
      : "bg-zinc-50 border-black/[0.1] text-zinc-900",
  );

  const rawContextCourseName =
    submitDraft?.courseName?.trim() || submitContext?.courseName?.trim() || undefined;
  const rawContextLocation =
    submitDraft?.location?.trim() || submitContext?.location?.trim() || undefined;

  const matchedContextCourse = useMemo(() => {
    if (!rawContextCourseName || !masterCourseList?.length) return undefined;
    const targetUpper = rawContextCourseName.toUpperCase();
    const targetSlug = createSlug(rawContextCourseName);
    return masterCourseList.find(
      (c) =>
        c?.name &&
        (c.name.toUpperCase() === targetUpper ||
          (targetSlug.length > 0 && createSlug(c.name) === targetSlug)),
    );
  }, [rawContextCourseName, masterCourseList]);

  const contextCourseName = matchedContextCourse?.name || rawContextCourseName;
  const contextLocation =
    rawContextLocation ||
    (matchedContextCourse ? formatLocation(matchedContextCourse) || undefined : undefined);

  const resolvedCourseName = contextCourseName || pickedCourse?.name;
  const resolvedLocation = contextLocation || pickedCourse?.location;
  const isCourseSetMode = submitMode === "course";

  const matchedSelectedCourse = useMemo<CourseData | undefined>(() => {
    if (!resolvedCourseName) return undefined;
    const upper = resolvedCourseName.toUpperCase();
    if (cMet?.[upper]) return cMet[upper];
    if (matchedContextCourse) return matchedContextCourse;
    const targetSlug = createSlug(resolvedCourseName);
    return masterCourseList?.find(
      (c) =>
        c?.name &&
        (c.name.toUpperCase() === upper ||
          (targetSlug.length > 0 && createSlug(c.name) === targetSlug)),
    );
  }, [resolvedCourseName, cMet, matchedContextCourse, masterCourseList]);

  const matchingCourses = useMemo<CourseData[]>(() => {
    if (isCourseSetMode || contextCourseName || pickedCourse) return [];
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
  }, [isCourseSetMode, contextCourseName, pickedCourse, courseQuery, masterCourseList]);

  useEffect(() => {
    if (!isOpen || isCourseSetMode || !matchedSelectedCourse?.name) return;
    const cKey = matchedSelectedCourse.name.toUpperCase();
    if (snapshotKind !== "full" && !hydratedCourses[cKey]) {
      void fetchCourseDetail(matchedSelectedCourse.name);
    }
  }, [
    isOpen,
    isCourseSetMode,
    matchedSelectedCourse?.name,
    snapshotKind,
    hydratedCourses,
  ]);

  const resolvedRunTimeSec = useMemo(() => {
    const cleaned = runTimeInput.trim().replace(/s$/i, "");
    if (cleaned) {
      const parsed = Number(cleaned);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    if (
      typeof submitDraft?.runTimeSec === "number" &&
      Number.isFinite(submitDraft.runTimeSec) &&
      submitDraft.runTimeSec > 0
    ) {
      return submitDraft.runTimeSec;
    }
    return undefined;
  }, [submitDraft?.runTimeSec, runTimeInput]);

  const projectedRunPreview = useMemo(() => {
    if (
      isCourseSetMode ||
      !matchedSelectedCourse?.name ||
      !resolvedRunTimeSec ||
      resolvedRunTimeSec <= 0
    ) {
      return null;
    }
    const cKey = matchedSelectedCourse.name.toUpperCase();
    const records =
      (runDivision === "F"
        ? courseRecords_F_AT?.[cKey]
        : courseRecords_M_AT?.[cKey]) || [];
    const rawCr =
      runDivision === "F"
        ? matchedSelectedCourse.allTimeFRecord || matchedSelectedCourse.fRecord
        : matchedSelectedCourse.allTimeMRecord || matchedSelectedCourse.mRecord;
    const existingCr =
      typeof rawCr === "number" && Number.isFinite(rawCr) && rawCr > 0
        ? rawCr
        : records[0]?.time && records[0].time > 0
          ? records[0].time
          : undefined;

    const effectiveCr = existingCr
      ? Math.min(existingCr, resolvedRunTimeSec)
      : resolvedRunTimeSec;
    const projectedLq = Math.min(100, (effectiveCr / resolvedRunTimeSec) * 100);
    const beatsCr = !existingCr || resolvedRunTimeSec < existingCr;
    const tiesCr =
      Boolean(existingCr) &&
      Math.abs(resolvedRunTimeSec - (existingCr as number)) < 0.0001;
    const projectedRank =
      records.length > 0
        ? computeSimulatedPlacement(resolvedRunTimeSec, records, existingCr)
        : beatsCr || tiesCr
          ? 1
          : null;

    return {
      projectedLq,
      beatsCr,
      tiesCr,
      projectedRank,
      divisionLabel: runDivision === "F" ? "Women's All-Time" : "Men's All-Time",
    };
  }, [
    isCourseSetMode,
    matchedSelectedCourse,
    resolvedRunTimeSec,
    runDivision,
    courseRecords_F_AT,
    courseRecords_M_AT,
  ]);

  const effectivePersonName = athleteNameInput.trim() || pinnedAthleteName;

  const auditTemplateText = useMemo(() => {
    if (isCourseSetMode) {
      return buildCourseSetAuditTemplate({
        setterName: effectivePersonName,
        courseName: newCourseName,
        location: newCourseLocation,
        coordinates: newCourseCoords,
        lengthMeters: newCourseLength,
        elevationMeters: newCourseElevation,
        checkpoints: newCourseCheckpoints,
      });
    }
    return buildAuditPostTemplate({
      athleteName: effectivePersonName,
      courseName: resolvedCourseName,
      location: resolvedLocation,
      runTimeSec: resolvedRunTimeSec,
      division: runDivision,
      videoUrl: videoLinkInput.trim() || undefined,
      filename: submitDraft?.filename,
      fps: submitDraft?.fps,
      checkpointCount: submitDraft?.checkpointCount,
    });
  }, [
    isCourseSetMode,
    effectivePersonName,
    newCourseName,
    newCourseLocation,
    newCourseCoords,
    newCourseLength,
    newCourseElevation,
    newCourseCheckpoints,
    resolvedCourseName,
    resolvedLocation,
    resolvedRunTimeSec,
    runDivision,
    videoLinkInput,
    submitDraft?.filename,
    submitDraft?.fps,
    submitDraft?.checkpointCount,
  ]);

  const skoolAuditUrl = useMemo(
    () => forwardStoredUtms(CONFIG.LINKS.SKOOL_AUDIT),
    [],
  );

  const handleCopyTemplate = async () => {
    const ok = await copyTextWithFallback(auditTemplateText);
    if (ok) {
      setHasSubmittedOrCopied(true);
      setConfirmDiscard(false);
      setCopiedTemplate(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedTemplate(false);
        copyTimerRef.current = null;
      }, 2000);
    }
  };

  const handleCaptureCurrentGps = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsStatusMessage("Geolocation unavailable on this device.");
      return;
    }
    setIsLocatingGps(true);
    setGpsStatusMessage(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const formatted = `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`;
        setNewCourseCoords(formatted);
        setIsLocatingGps(false);
        setGpsStatusMessage("Pinned exact start-block coordinates.");
      },
      (err) => {
        setIsLocatingGps(false);
        if (err.code === 1) {
          setGpsStatusMessage("Location permission denied. Enter coordinates manually.");
        } else {
          setGpsStatusMessage("Could not lock GPS signal. Try outdoors or paste coordinates.");
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 30000,
      },
    );
  };

  const handleOpenInVideoLab = () => {
    const targetLabUrl = resolvedCourseName
      ? `/lab?tool=timer&course=${encodeURIComponent(resolvedCourseName)}`
      : "/lab?tool=timer";
    const replaceSlot = consumeModalHistorySlotForNavigation("shell");
    setConfirmDiscard(false);
    setIsOpen(false);
    navigate(targetLabUrl, { replace: replaceSlot });
  };

  const defaultAthleteName = pinnedAthleteName || "";
  const isDirty = useMemo(() => {
    if (hasSubmittedOrCopied) return false;
    const athleteEdited = athleteNameInput.trim() !== defaultAthleteName.trim();
    if (isCourseSetMode) {
      return Boolean(
        athleteEdited ||
          newCourseName.trim() ||
          newCourseLocation.trim() ||
          newCourseCoords.trim() ||
          newCourseLength.trim() ||
          newCourseElevation.trim() ||
          newCourseCheckpoints.trim(),
      );
    }
    return Boolean(
      athleteEdited ||
        pickedCourse !== null ||
        courseQuery.trim() ||
        runTimeInput.trim() ||
        videoLinkInput.trim(),
    );
  }, [
    hasSubmittedOrCopied,
    athleteNameInput,
    defaultAthleteName,
    isCourseSetMode,
    newCourseName,
    newCourseLocation,
    newCourseCoords,
    newCourseLength,
    newCourseElevation,
    newCourseCheckpoints,
    pickedCourse,
    courseQuery,
    runTimeInput,
    videoLinkInput,
  ]);

  const handleRequestClose = () => {
    if (isDirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    setIsOpen(false);
  };

  return (
    <ASRModalShell
      isOpen={isOpen}
      onClose={handleRequestClose}
      title={
        isCourseSetMode
          ? "Set a New Course"
          : resolvedCourseName
            ? `Verify Run — ${resolvedCourseName}`
            : "Verify Your Run"
      }
      subtitle={
        isCourseSetMode
          ? "Everybody owns the map. Permanent urban geometry."
          : "You against the clock. Raw video audited in public."
      }
      theme={theme}
      maxWidthClass="max-w-md"
    >
      <div className="p-3.5 sm:p-5 space-y-3">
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
              Discard unsaved draft?
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmDiscard(false)}
                className={cn(
                  "min-h-[44px] sm:min-h-[38px] px-3 rounded-lg border text-[11px] font-black uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isDark
                    ? "bg-zinc-900 border-white/15 text-zinc-100 hover:bg-zinc-800"
                    : "bg-white border-black/15 text-zinc-900 hover:bg-zinc-100",
                )}
              >
                Keep
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDiscard(false);
                  setIsOpen(false);
                }}
                className="min-h-[44px] sm:min-h-[38px] px-3 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-[11px] font-black uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {!submitDraft && (
          <InspectorSegmentedControl<"run" | "course">
            ariaLabel="Submission type"
            roleVariant="tablist"
            fullWidth
            theme={theme}
            value={submitMode}
            onChange={setSubmitMode}
            options={[
              { value: "run", label: "LOG A RUN" },
              { value: "course", label: "SET A COURSE" },
            ]}
          />
        )}

        <p className={cn("text-[11px] leading-snug", bodyTextCls)}>
          Free public audit via Google Drive + Apex Skool. Your first verified post creates your ASR profile automatically.
        </p>

        {isCourseSetMode ? (
          <div className="space-y-2">
            <input
              type="text"
              value={athleteNameInput}
              onChange={(e) => setAthleteNameInput(e.target.value)}
              placeholder="Lead setter name"
              aria-label="Lead setter name"
              className={inputCls}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={newCourseName}
                onChange={(e) => setNewCourseName(e.target.value)}
                placeholder="Course name"
                aria-label="New course name"
                className={inputCls}
              />
              <input
                type="text"
                value={newCourseLocation}
                onChange={(e) => setNewCourseLocation(e.target.value)}
                placeholder="City, Country"
                aria-label="City and country"
                className={inputCls}
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newCourseCoords}
                onChange={(e) => setNewCourseCoords(e.target.value)}
                placeholder="GPS coordinates (e.g. 39.7392, -104.9903)"
                aria-label="GPS coordinates"
                className={cn(inputCls, "flex-1 min-w-0")}
              />
              <button
                type="button"
                disabled={isLocatingGps}
                onClick={handleCaptureCurrentGps}
                aria-label="Use current GPS coordinates"
                className={cn(
                  "min-h-[44px] px-3 rounded-xl border font-mono text-[10px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:opacity-50",
                  isDark
                    ? "bg-zinc-900 border-white/[0.12] text-zinc-100 hover:bg-zinc-800"
                    : "bg-zinc-100 border-black/[0.12] text-zinc-900 hover:bg-zinc-200",
                )}
              >
                <LocateFixed
                  size={13}
                  className={cn(
                    "shrink-0 text-orange-500",
                    isLocatingGps && "animate-spin",
                  )}
                />
                <span>{isLocatingGps ? "Locating" : "Use Current GPS"}</span>
              </button>
            </div>
            {gpsStatusMessage && (
              <p
                role="status"
                className={cn("text-[11px] leading-snug px-1", bodyTextCls)}
              >
                {gpsStatusMessage}
              </p>
            )}
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                inputMode="decimal"
                value={newCourseLength}
                onChange={(e) => setNewCourseLength(e.target.value)}
                placeholder="Length (m)"
                aria-label="Course length in meters"
                className={inputCls}
              />
              <input
                type="text"
                value={newCourseElevation}
                onChange={(e) => setNewCourseElevation(e.target.value)}
                placeholder="Elev (+/-m)"
                aria-label="Course elevation change in meters"
                className={inputCls}
              />
              <input
                type="text"
                inputMode="numeric"
                value={newCourseCheckpoints}
                onChange={(e) => setNewCourseCheckpoints(e.target.value)}
                placeholder="CPs"
                aria-label="Checkpoint count"
                className={inputCls}
              />
            </div>
          </div>
        ) : resolvedCourseName ? (
          <div
            className={cn(
              "rounded-xl border px-3 py-2 flex items-center justify-between gap-2",
              isDark
                ? "bg-orange-500/10 border-orange-500/25"
                : "bg-orange-50 border-orange-200",
            )}
          >
            <div className="min-w-0">
              <div className="text-[10px] font-black uppercase tracking-widest text-orange-500">
                TARGET COURSE
              </div>
              <div className="font-display text-sm font-black uppercase tracking-tight truncate">
                {resolvedCourseName}
              </div>
              {resolvedLocation && (
                <div className="mt-0.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider opacity-65 truncate">
                  <MapPin size={10} className="shrink-0" />
                  <span className="truncate">{resolvedLocation}</span>
                </div>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {typeof submitDraft?.runTimeSec === "number" && (
                <span className="font-mono text-sm font-black tabular-nums text-emerald-500">
                  {submitDraft.runTimeSec.toFixed(2)}
                </span>
              )}
              {!contextCourseName && pickedCourse && (
                <button
                  type="button"
                  onClick={() => {
                    setPickedCourse(null);
                    setCourseQuery("");
                  }}
                  aria-label="Clear selected course"
                  className={cn(
                    "min-w-[44px] min-h-[44px] -mr-1.5 rounded-lg flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                    isDark
                      ? "text-zinc-400 hover:text-white hover:bg-white/10"
                      : "text-zinc-500 hover:text-zinc-900 hover:bg-black/5",
                  )}
                >
                  <X size={15} />
                </button>
              )}
            </div>
          </div>
        ) : (
          (masterCourseList?.length || 0) > 0 && (
            <div className="space-y-1.5">
              <ASRSearchInput
                value={courseQuery}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setCourseQuery(e.target.value)
                }
                placeholder="search courses to prefill template..."
                ariaLabel="Pick a course to prefill audit template"
                theme={theme}
              />
              {matchingCourses.length > 0 && (
                <div
                  className={cn(
                    "rounded-xl border overflow-hidden divide-y",
                    isDark
                      ? "bg-zinc-950/80 border-white/[0.08] divide-white/[0.06]"
                      : "bg-white border-black/[0.08] divide-black/[0.06]",
                  )}
                >
                  {matchingCourses.map((c) => {
                    const loc = formatLocation(c);
                    return (
                      <button
                        key={c.name}
                        type="button"
                        onClick={() => {
                          setPickedCourse({ name: c.name, location: loc || undefined });
                          setCourseQuery("");
                        }}
                        className={cn(
                          "w-full min-h-[44px] px-3 py-2 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500",
                          isDark ? "hover:bg-white/[0.05]" : "hover:bg-black/[0.03]",
                        )}
                      >
                        <span className="text-xs font-black uppercase tracking-tight truncate">
                          {c.name}
                        </span>
                        {loc && (
                          <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 truncate max-w-[140px] shrink-0">
                            {loc}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
              {courseQuery.trim().length >= 2 && matchingCourses.length === 0 && (
                <div className="px-1 flex items-center justify-between gap-2 text-[11px]">
                  <span className="opacity-65 truncate">
                    No existing match for &ldquo;{courseQuery.trim()}&rdquo;.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setNewCourseName(courseQuery.trim());
                      setSubmitMode("course");
                    }}
                    className="min-h-[44px] sm:min-h-[36px] px-2 shrink-0 font-black uppercase tracking-wider text-orange-500 hover:underline cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded"
                  >
                    Set New Course →
                  </button>
                </div>
              )}
            </div>
          )
        )}

        {!isCourseSetMode && (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={athleteNameInput}
                onChange={(e) => setAthleteNameInput(e.target.value)}
                placeholder="Athlete name"
                aria-label="Athlete name"
                className={cn(inputCls, "flex-1 min-w-0")}
              />
              <InspectorSegmentedControl<"M" | "F">
                ariaLabel="Division"
                roleVariant="tablist"
                theme={theme}
                value={runDivision}
                onChange={setRunDivision}
                className="shrink-0"
                options={[
                  { value: "M", label: "MEN" },
                  { value: "F", label: "WOMEN" },
                ]}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                inputMode="decimal"
                value={runTimeInput}
                onChange={(e) => setRunTimeInput(e.target.value)}
                placeholder="Time (e.g. 14.20)"
                aria-label="Run time in seconds"
                className={inputCls}
              />
              <input
                type="url"
                value={videoLinkInput}
                onChange={(e) => setVideoLinkInput(e.target.value)}
                placeholder="Drive / YouTube URL (optional)"
                aria-label="Google Drive or raw video URL"
                className={inputCls}
              />
            </div>

            {projectedRunPreview && (
              <div
                role="status"
                className={cn(
                  "rounded-xl border px-3 py-2 flex items-center justify-between gap-2 font-mono text-xs font-black tabular-nums",
                  projectedRunPreview.beatsCr
                    ? isDark
                      ? "bg-amber-500/12 border-amber-500/35 text-amber-300"
                      : "bg-amber-50 border-amber-300 text-amber-900"
                    : isDark
                      ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-300"
                      : "bg-emerald-50 border-emerald-200 text-emerald-900",
                )}
              >
                <span className="truncate">
                  {projectedRunPreview.beatsCr
                    ? "Projected New Course Record"
                    : projectedRunPreview.tiesCr
                      ? "Projected Course Record Tie"
                      : projectedRunPreview.projectedRank !== null
                        ? `Projected #${projectedRunPreview.projectedRank} ${projectedRunPreview.divisionLabel}`
                        : "Projected Run Score"}
                </span>
                <span className="shrink-0">
                  {projectedRunPreview.projectedLq.toFixed(2)} LQ
                </span>
              </div>
            )}

            {!submitDraft && (
              <button
                type="button"
                onClick={handleOpenInVideoLab}
                className={cn(
                  "w-full min-h-[44px] sm:min-h-[38px] px-3 rounded-xl border font-mono text-[10px] sm:text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-between gap-2 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isDark
                    ? "bg-zinc-900/70 border-white/[0.08] text-zinc-200 hover:bg-zinc-900 hover:border-white/[0.16]"
                    : "bg-zinc-100/80 border-black/[0.08] text-zinc-800 hover:bg-zinc-200/80",
                )}
              >
                <span className="inline-flex items-center gap-1.5 truncate">
                  <Timer size={13} className="text-orange-500 shrink-0" />
                  <span className="truncate">Frame-time clip in ASR Video Lab</span>
                </span>
                <span className="text-orange-500 shrink-0">→</span>
              </button>
            )}

            {isInstagramUrl(videoLinkInput) && (
              <p
                role="status"
                className={cn(
                  "text-[11px] leading-snug rounded-lg border px-2.5 py-1.5",
                  isDark
                    ? "bg-amber-500/10 border-amber-500/30 text-amber-300"
                    : "bg-amber-50 border-amber-200 text-amber-900",
                )}
              >
                Instagram blocks inline playback and frame-step auditing. Upload raw video to Google Drive or YouTube when possible.
              </p>
            )}
          </div>
        )}

        <div
          className={cn(
            "rounded-xl border p-3 space-y-1.5",
            submitDraft
              ? isDark
                ? "bg-emerald-500/10 border-emerald-500/25"
                : "bg-emerald-50 border-emerald-200"
              : isDark
                ? "bg-zinc-900/70 border-white/[0.08]"
                : "bg-zinc-50/80 border-black/[0.08]",
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={cn(
                  "text-[10px] font-black uppercase tracking-widest truncate",
                  submitDraft ? "text-emerald-500" : "text-orange-500",
                )}
              >
                {submitDraft
                  ? "ANNOTATOR AUDIT TEMPLATE"
                  : isCourseSetMode
                    ? "COURSE SET TEMPLATE"
                    : "RUN AUDIT TEMPLATE"}
              </span>
              {!isCourseSetMode &&
                typeof submitDraft?.runTimeSec === "number" &&
                !resolvedCourseName && (
                  <span className="font-mono text-xs font-black tabular-nums text-emerald-500 shrink-0">
                    {submitDraft.runTimeSec.toFixed(2)}
                  </span>
                )}
            </div>

            <button
              type="button"
              onClick={handleCopyTemplate}
              aria-label="Copy audit template"
              className={cn(
                "shrink-0 inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-2.5 rounded-lg border font-mono text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                isDark
                  ? "bg-zinc-950 border-white/[0.12] text-zinc-100 hover:bg-zinc-800"
                  : "bg-white border-black/[0.12] text-zinc-900 hover:bg-zinc-100",
              )}
            >
              {copiedTemplate ? (
                <Check size={12} className="text-emerald-500 shrink-0" />
              ) : (
                <Copy size={12} className="shrink-0" />
              )}
              <span>{copiedTemplate ? "COPIED" : "COPY"}</span>
            </button>
          </div>
          <pre className="font-mono text-[11px] leading-snug whitespace-pre-wrap break-words opacity-85 m-0">
            {auditTemplateText}
          </pre>
        </div>

        <div className="space-y-2">
          {/* Step 1 */}
          <div className="flex gap-2.5 items-start">
            <div
              className={cn(
                "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full",
                isDark
                  ? "bg-orange-500/15 text-orange-400"
                  : "bg-orange-500/10 text-orange-600",
              )}
            >
              <Eye size={13} />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-[11px] font-black uppercase tracking-wide">
                {isCourseSetMode
                  ? "1. Film Walkthrough & Shunt Test"
                  : "1. Film Clean Proof"}
              </h3>
              <p className={cn("text-xs leading-snug", bodyTextCls)}>
                {isCourseSetMode
                  ? "Show permanent start block, exact urban checkpoints, structural integrity, and stop block."
                  : "Raw, uncut video (4K, 24–60fps). Keep start, checkpoints, and stop touches in frame."}
              </p>
            </div>
          </div>

          {/* Step 2 */}
          <div className="flex gap-2.5 items-start">
            <div
              className={cn(
                "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full",
                isDark
                  ? "bg-white/10 text-white"
                  : "bg-black/[0.06] text-zinc-900",
              )}
            >
              <Plus size={14} strokeWidth={2.5} />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-[11px] font-black uppercase tracking-wide">
                {isCourseSetMode ? "2. Upload Walkthrough" : "2. Upload Raw Video"}
              </h3>
              <p className={cn("text-xs leading-snug", bodyTextCls)}>
                Drop your uncut clip in the public ASR Google Drive folder.
              </p>
            </div>
          </div>

          {/* Step 3 */}
          <div className="flex gap-2.5 items-start">
            <div
              className={cn(
                "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full",
                isDark
                  ? "bg-emerald-500/15 text-emerald-400"
                  : "bg-emerald-500/10 text-emerald-600",
              )}
            >
              <Network size={13} />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-[11px] font-black uppercase tracking-wide">
                {isCourseSetMode ? "3. Post Course For Audit" : "3. Post For Audit"}
              </h3>
              <p className={cn("text-xs leading-snug", bodyTextCls)}>
                Paste the template and your Drive link in Apex Skool.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-0.5">
          <a
            href={CONFIG.LINKS.DRIVE_UPLOAD}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              "min-h-[44px] flex w-full items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 font-mono text-[10px] sm:text-[11px] font-black uppercase tracking-wider whitespace-nowrap transition-colors active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
              isDark
                ? "bg-zinc-900 border-white/[0.08] text-zinc-100 hover:bg-zinc-800"
                : "bg-zinc-100 border-black/[0.08] text-zinc-900 hover:bg-zinc-200",
            )}
          >
            <Plus size={14} strokeWidth={2.5} className="shrink-0" />
            <span>1. Upload Drive</span>
          </a>
          <a
            href={skoolAuditUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              void handleCopyTemplate();
            }}
            className="min-h-[44px] flex w-full items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 bg-orange-600 hover:bg-orange-500 text-white font-mono text-[10px] sm:text-[11px] font-black uppercase tracking-wider whitespace-nowrap transition-colors active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
          >
            <span>2. Copy &amp; Skool</span>
            <ExternalLink size={13} className="shrink-0" />
          </a>
        </div>
      </div>
    </ASRModalShell>
  );
}
