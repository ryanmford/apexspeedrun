import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Loader2,
} from "lucide-react";
import {
  CONFIG,
  buildCourseSetAuditTemplate,
  cn,
  copyTextWithFallback,
  createSlug,
  forwardStoredUtms,
} from "../../../lib/asr-utils";
import type { NearbyCoursePin, PersonSuggestion } from "../../../lib/submit-geo";
import {
  formatLocalIsoDate,
  formatLocalYesterdayIsoDate,
  parseAndFormatCoordinates,
  parseAndValidateRunTime,
  type CourseRunMode,
  type UploadedClipMeta,
} from "../../../lib/submission-utils";
import type { CourseData } from "../../../types";
import { InspectorSegmentedControl } from "../ASRPrimitives";
import { CoursePinPicker } from "./CoursePinPicker";
import { PersonAutocompleteInput } from "./PersonAutocompleteInput";
import { VideoProofField } from "./VideoProofField";
import {
  COURSE_RATING_TIERS,
  COURSE_TYPES,
  START_TYPES,
  type UploadCapabilities,
  type VideoMetaDetected,
} from "./types";

export interface SubmitCourseFormProps {
  step: 1 | 2 | 3;
  onStepChange: (next: 1 | 2 | 3) => void;
  courseRunMode: CourseRunMode;
  onCourseRunModeChange: (mode: CourseRunMode) => void;
  courseVideoUrl: string;
  onCourseVideoUrlChange: (val: string) => void;
  courseUploadedMeta: UploadedClipMeta | null;
  onCourseUploadedMetaChange: (meta: UploadedClipMeta | null) => void;
  courseStartAtText: string;
  onCourseStartAtChange: (val: string) => void;
  firstRunner: string;
  onFirstRunnerChange: (val: string) => void;
  firstRunnerDivision: "M" | "F";
  onFirstRunnerDivisionChange: (div: "M" | "F") => void;
  courseRunTimeText: string;
  onCourseRunTimeChange: (val: string) => void;
  newCourseName: string;
  onNewCourseNameChange: (val: string) => void;
  coordsInput: string;
  onCoordsInputChange: (val: string) => void;
  locationInput: string;
  onLocationInputChange: (val: string) => void;
  courseType: string;
  onCourseTypeChange: (val: string) => void;
  startType: "open" | "closed";
  onStartTypeChange: (val: "open" | "closed") => void;
  rating: string;
  onRatingChange: (val: string) => void;
  leadSetters: string;
  onLeadSettersChange: (val: string) => void;
  assistantSetters: string;
  onAssistantSettersChange: (val: string) => void;
  dateSet: string;
  onDateSetChange: (val: string) => void;
  courseFilmer: string;
  onCourseFilmerChange: (val: string) => void;
  lengthM: string;
  onLengthMChange: (val: string) => void;
  elevationM: string;
  onElevationMChange: (val: string) => void;
  textures: string;
  onTexturesChange: (val: string) => void;
  interfaces: string;
  onInterfacesChange: (val: string) => void;
  shape: string;
  onShapeChange: (val: string) => void;
  capabilities: UploadCapabilities;
  capabilitiesLoading: boolean;
  masterCourseList: ReadonlyArray<CourseData>;
  existingCoursePins: ReadonlyArray<NearbyCoursePin>;
  personSuggestions: ReadonlyArray<PersonSuggestion>;
  onSwitchToExistingCourse: (courseName: string) => void;
  onPreviewVideo: (url: string, title?: string) => void;
  onSubmit: () => Promise<void>;
  isSubmitting: boolean;
  submitError: string | null;
  webhookFallbackNeeded: boolean;
  theme: "light" | "dark";
  isDark: boolean;
  inputCls: string;
  labelCls: string;
  bodyTextCls: string;
}

export function SubmitCourseForm({
  step,
  onStepChange,
  courseRunMode,
  onCourseRunModeChange,
  courseVideoUrl,
  onCourseVideoUrlChange,
  courseUploadedMeta,
  onCourseUploadedMetaChange,
  courseStartAtText,
  onCourseStartAtChange,
  firstRunner,
  onFirstRunnerChange,
  firstRunnerDivision,
  onFirstRunnerDivisionChange,
  courseRunTimeText,
  onCourseRunTimeChange,
  newCourseName,
  onNewCourseNameChange,
  coordsInput,
  onCoordsInputChange,
  locationInput,
  onLocationInputChange,
  courseType,
  onCourseTypeChange,
  startType,
  onStartTypeChange,
  rating,
  onRatingChange,
  leadSetters,
  onLeadSettersChange,
  assistantSetters,
  onAssistantSettersChange,
  dateSet,
  onDateSetChange,
  courseFilmer,
  onCourseFilmerChange,
  lengthM,
  onLengthMChange,
  elevationM,
  onElevationMChange,
  textures,
  onTexturesChange,
  interfaces,
  onInterfacesChange,
  shape,
  onShapeChange,
  capabilities,
  capabilitiesLoading,
  masterCourseList,
  existingCoursePins,
  personSuggestions,
  onSwitchToExistingCourse,
  onPreviewVideo,
  onSubmit,
  isSubmitting,
  submitError,
  webhookFallbackNeeded,
  theme,
  isDark,
  inputCls,
  labelCls,
  bodyTextCls,
}: SubmitCourseFormProps) {
  const [stepError, setStepError] = useState<string | null>(null);
  const [isVideoUploading, setIsVideoUploading] = useState(false);
  const [queuedAutoSubmit, setQueuedAutoSubmit] = useState(false);
  const [showOptionalDna, setShowOptionalDna] = useState<boolean>(
    () => Boolean(lengthM || elevationM || textures || interfaces || shape),
  );
  const [copiedFallback, setCopiedFallback] = useState(false);

  const todayIso = useMemo(() => formatLocalIsoDate(), []);
  const yesterdayIso = useMemo(() => formatLocalYesterdayIsoDate(), []);
  const isOfficialMode = courseRunMode === "official";

  useEffect(() => {
    setStepError(null);
  }, [
    step,
    courseRunMode,
    courseVideoUrl,
    firstRunner,
    courseRunTimeText,
    newCourseName,
    coordsInput,
    locationInput,
    leadSetters,
  ]);

  useEffect(() => {
    if (queuedAutoSubmit && !isVideoUploading && courseVideoUrl.trim()) {
      setQueuedAutoSubmit(false);
      void onSubmit();
    }
  }, [queuedAutoSubmit, isVideoUploading, courseVideoUrl, onSubmit]);

  const handleVideoMetaDetected = (meta: VideoMetaDetected) => {
    if (meta.recordedDate && (!dateSet || dateSet === todayIso)) {
      onDateSetChange(meta.recordedDate);
    }
    if (meta.coords && !coordsInput.trim()) {
      onCoordsInputChange(`${meta.coords.lat.toFixed(6)}, ${meta.coords.lng.toFixed(6)}`);
    }
  };

  const duplicateNameMatch = useMemo(() => {
    const trimmed = newCourseName.trim();
    if (trimmed.length < 2) return null;
    const upper = trimmed.toUpperCase();
    const slug = createSlug(trimmed);
    return (
      masterCourseList.find(
        (c) =>
          c?.name &&
          (c.name.toUpperCase() === upper || (slug && createSlug(c.name) === slug)),
      ) || null
    );
  }, [newCourseName, masterCourseList]);

  const parsedCoords = useMemo(
    () => parseAndFormatCoordinates(coordsInput),
    [coordsInput],
  );

  const validateStep1 = (): boolean => {
    if (!courseVideoUrl.trim() && !isVideoUploading) {
      setStepError(
        isOfficialMode
          ? "Upload or paste your 1st run video clip to continue."
          : "Upload or paste your walkthrough demo clip to continue.",
      );
      return false;
    }
    if (!firstRunner.trim()) {
      setStepError(
        isOfficialMode
          ? "Enter the 1st runner's name."
          : "Enter the lead setter's name.",
      );
      return false;
    }
    if (isOfficialMode) {
      const parsed = parseAndValidateRunTime(courseRunTimeText);
      if (parsed.ok === false) {
        setStepError(parsed.error);
        return false;
      }
    } else if (courseRunTimeText.trim()) {
      const parsed = parseAndValidateRunTime(courseRunTimeText);
      if (parsed.ok === false) {
        setStepError(parsed.error);
        return false;
      }
    }
    // Seed Lead Setters from Step 1 name if empty
    if (!leadSetters.trim() && firstRunner.trim()) {
      onLeadSettersChange(firstRunner.trim());
    }
    return true;
  };

  const validateStep2 = (): boolean => {
    if (newCourseName.trim().length < 2) {
      setStepError("Give this course a clear name (at least 2 characters).");
      return false;
    }
    if (!parsedCoords) {
      setStepError("Pin the start block on the satellite map or use Current GPS.");
      return false;
    }
    if (!locationInput.trim()) {
      setStepError("Enter the City, Country for this course.");
      return false;
    }
    return true;
  };

  const handleNextStep = () => {
    if (step === 1 && validateStep1()) {
      onStepChange(2);
    } else if (step === 2 && validateStep2()) {
      onStepChange(3);
    }
  };

  const canQueueWhileUploading =
    isVideoUploading &&
    newCourseName.trim().length >= 2 &&
    Boolean(parsedCoords) &&
    Boolean(locationInput.trim()) &&
    Boolean((leadSetters || firstRunner).trim()) &&
    (!isOfficialMode || parseAndValidateRunTime(courseRunTimeText).ok);

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (step < 3) {
      handleNextStep();
      return;
    }
    if (isVideoUploading) {
      if (canQueueWhileUploading) {
        setQueuedAutoSubmit((v) => !v);
      }
      return;
    }
    void onSubmit();
  };

  const skoolAuditUrl = useMemo(() => forwardStoredUtms(CONFIG.LINKS.SKOOL_AUDIT), []);

  const handleCopyFallbackTemplate = async () => {
    const text = buildCourseSetAuditTemplate({
      setterName: (leadSetters || firstRunner).trim() || undefined,
      courseName: newCourseName.trim() || undefined,
      location: locationInput.trim() || undefined,
      coordinates: coordsInput.trim() || undefined,
      lengthMeters: lengthM.trim() || undefined,
      elevationMeters: elevationM.trim() || undefined,
    });
    const ok = await copyTextWithFallback(text);
    if (ok) {
      setCopiedFallback(true);
      window.setTimeout(() => setCopiedFallback(false), 2000);
    }
  };

  return (
    <form onSubmit={handleFormSubmit} className="space-y-3.5" noValidate>
      {/* Compact 3-Step Progress Bar */}
      <div className="flex items-center justify-between gap-1.5">
        {(
          [
            { num: 1 as const, title: "1. Video & Mode" },
            { num: 2 as const, title: "2. Name & Pin" },
            { num: 3 as const, title: "3. Course DNA" },
          ] as const
        ).map((item) => {
          const active = step === item.num;
          const completed = step > item.num;
          return (
            <button
              key={item.num}
              type="button"
              onClick={() => {
                if (item.num < step) {
                  onStepChange(item.num);
                } else if (item.num === 2 && step === 1 && validateStep1()) {
                  onStepChange(2);
                } else if (item.num === 3 && step === 2 && validateStep2()) {
                  onStepChange(3);
                }
              }}
              className={cn(
                "flex-1 min-h-[38px] px-2 rounded-xl border font-mono text-[10px] sm:text-[11px] font-black uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                active
                  ? "bg-orange-600 border-orange-500 text-white"
                  : completed
                    ? isDark
                      ? "bg-orange-500/12 border-orange-500/35 text-orange-300"
                      : "bg-orange-50 border-orange-300 text-orange-900"
                    : isDark
                      ? "bg-zinc-900/70 border-white/[0.08] text-zinc-400"
                      : "bg-zinc-100 border-black/[0.08] text-zinc-500",
              )}
            >
              {item.title}
            </button>
          );
        })}
      </div>

      {isVideoUploading && step > 1 && (
        <div
          className={cn(
            "rounded-xl border px-3 py-2 flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-wider",
            isDark
              ? "bg-orange-500/10 border-orange-500/30 text-orange-300"
              : "bg-orange-50 border-orange-200 text-orange-900",
          )}
        >
          <Loader2 size={13} className="animate-spin text-orange-500 shrink-0" />
          <span className="truncate">Video uploading in background — keep filling course info</span>
        </div>
      )}

      {/* STEP 1: Video Proof & Run Mode (kept mounted via hidden so active XHR upload never unmounts) */}
      <div className={cn("space-y-3.5", step !== 1 && "hidden")}>
        <div className="space-y-1.5">
          <span className={labelCls}>Course Video Mode</span>
          <InspectorSegmentedControl<CourseRunMode>
            ariaLabel="Course video mode"
            roleVariant="tablist"
            fullWidth
            theme={theme}
            value={courseRunMode}
            onChange={onCourseRunModeChange}
            options={[
              { value: "official", label: "OFFICIAL 1ST RUN" },
              { value: "demo", label: "UNOFFICIAL DEMO" },
            ]}
          />
          <p className={cn("text-xs leading-snug", bodyTextCls)}>
            {isOfficialMode
              ? "100% effort timed run. Sets the initial Course Record on the leaderboard."
              : "50% speed jog-through. Puts the course and demo clip on the map as UNRUN — never affects your athlete LQ."}
          </p>
        </div>

        <VideoProofField
          id="asr-submit-course-video"
          label={isOfficialMode ? "1st Run Video Proof" : "Course Walkthrough / Demo Video"}
          urlValue={courseVideoUrl}
          onUrlChange={onCourseVideoUrlChange}
          startAtText={courseStartAtText}
          onStartAtChange={onCourseStartAtChange}
          capabilities={capabilities}
          capabilitiesLoading={capabilitiesLoading}
          uploadedClipMeta={courseUploadedMeta}
          onUploadedClipMetaChange={onCourseUploadedMetaChange}
          onVideoMetaDetected={handleVideoMetaDetected}
          onUploadingChange={(u) => {
            setIsVideoUploading(u);
            if (!u && !courseVideoUrl.trim()) {
              setQueuedAutoSubmit(false);
            }
          }}
          onPreviewVideo={onPreviewVideo}
          courseContext={newCourseName || "new-course"}
          playerContext={firstRunner || leadSetters}
          filmingHint={
            isOfficialMode
              ? "Show clear start contact, all checkpoints in one uncut take, and stop contact."
              : "Jog or walk the full line in one uncut take showing the start block, checkpoints, and finish block."
          }
          isDark={isDark}
          inputCls={inputCls}
          labelCls={labelCls}
          bodyTextCls={bodyTextCls}
        />

        <div className="space-y-1.5">
          <label htmlFor="asr-submit-course-runner" className={labelCls}>
            {isOfficialMode ? "1st Runner & Division" : "Lead Setter"}
          </label>
          <div className="flex items-center gap-2">
            <PersonAutocompleteInput
              id="asr-submit-course-runner"
              value={firstRunner}
              onChange={(val) => {
                onFirstRunnerChange(val);
              }}
              onSelectPerson={(person) => {
                if (person.gender === "M" || person.gender === "F") {
                  onFirstRunnerDivisionChange(person.gender);
                }
              }}
              people={personSuggestions}
              placeholder={isOfficialMode ? "Athlete name" : "Lead setter name"}
              ariaLabel={isOfficialMode ? "First runner name" : "Lead setter name"}
              isDark={isDark}
              inputCls={inputCls}
              className="flex-1 min-w-0"
            />
            {isOfficialMode && (
              <InspectorSegmentedControl<"M" | "F">
                ariaLabel="First runner division"
                roleVariant="tablist"
                theme={theme}
                value={firstRunnerDivision}
                onChange={onFirstRunnerDivisionChange}
                className="shrink-0"
                options={[
                  { value: "M", label: "MEN" },
                  { value: "F", label: "WOMEN" },
                ]}
              />
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="asr-submit-course-time" className={labelCls}>
            {isOfficialMode
              ? "Official 1st Run Time (Seconds)"
              : "Demo Jog Time (Optional — Unranked)"}
          </label>
          <div className="relative">
            <input
              id="asr-submit-course-time"
              type="text"
              inputMode="decimal"
              value={courseRunTimeText}
              onChange={(e) => onCourseRunTimeChange(e.target.value)}
              onBlur={() => {
                if (!courseRunTimeText.trim()) return;
                const v = parseAndValidateRunTime(courseRunTimeText);
                if (v.ok) onCourseRunTimeChange(v.formatted);
              }}
              placeholder={isOfficialMode ? "e.g. 16.45" : "Optional (leave blank for UNRUN)"}
              aria-label="Course run time in seconds"
              className={cn(inputCls, "font-mono font-bold pr-12 tabular-nums")}
            />
            <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-xs font-black uppercase opacity-50">
              SEC
            </span>
          </div>
        </div>
      </div>

      {/* STEP 2: Course Name & Start-Block Satellite Pin */}
      {step === 2 && (
        <div className="space-y-3.5">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="asr-submit-new-course-name" className={labelCls}>
                Course Name
              </label>
              {newCourseName.trim() && (
                <span className="font-display text-[11px] font-black uppercase tracking-tight text-orange-500 truncate max-w-[200px]">
                  {newCourseName.trim().toUpperCase()}
                </span>
              )}
            </div>
            <input
              id="asr-submit-new-course-name"
              type="text"
              value={newCourseName}
              onChange={(e) => onNewCourseNameChange(e.target.value)}
              placeholder="e.g. RED ROCKS SPRINT"
              aria-label="New course name"
              className={inputCls}
            />

            {duplicateNameMatch && (
              <div
                role="alert"
                className={cn(
                  "rounded-xl border px-3 py-2 text-xs flex items-center justify-between gap-2",
                  isDark
                    ? "bg-amber-500/12 border-amber-500/35 text-amber-200"
                    : "bg-amber-50 border-amber-300 text-amber-950",
                )}
              >
                <span className="leading-snug">
                  <strong>{duplicateNameMatch.name}</strong> already exists on the map.
                </span>
                <button
                  type="button"
                  onClick={() => onSwitchToExistingCourse(duplicateNameMatch.name)}
                  className="shrink-0 min-h-[36px] px-2.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white font-mono text-[10px] font-black uppercase tracking-wider cursor-pointer"
                >
                  Log Run There →
                </button>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <span className={labelCls}>Exact Start-Block Pin &amp; City</span>
            <CoursePinPicker
              coordsInput={coordsInput}
              onCoordsChange={onCoordsInputChange}
              locationInput={locationInput}
              onLocationChange={onLocationInputChange}
              existingCoursePins={existingCoursePins}
              isDark={isDark}
              inputCls={inputCls}
              bodyTextCls={bodyTextCls}
            />
          </div>
        </div>
      )}

      {/* STEP 3: Course DNA, Difficulty Rating & Setter Credits */}
      {step === 3 && (
        <div className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <span className={labelCls}>Environment Type</span>
              <InspectorSegmentedControl<string>
                ariaLabel="Course environment type"
                roleVariant="tablist"
                fullWidth
                theme={theme}
                value={courseType}
                onChange={onCourseTypeChange}
                options={COURSE_TYPES.map((t) => ({
                  value: t,
                  label: t.toUpperCase(),
                }))}
              />
            </div>

            <div className="space-y-1">
              <span className={labelCls}>Start Format</span>
              <InspectorSegmentedControl<"open" | "closed">
                ariaLabel="Course start format"
                roleVariant="tablist"
                fullWidth
                theme={theme}
                value={startType}
                onChange={onStartTypeChange}
                options={START_TYPES.map((s) => ({
                  value: s.value,
                  label: s.value.toUpperCase(),
                }))}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className={labelCls}>Difficulty Rating</span>
              <span className="font-mono text-[11px] font-bold opacity-75">
                {COURSE_RATING_TIERS.find((r) => r.value === rating)?.tierLabel || "Medium"}
              </span>
            </div>
            <div className="grid grid-cols-9 gap-1">
              {COURSE_RATING_TIERS.map((tier) => {
                const selected = rating === tier.value;
                return (
                  <button
                    key={tier.value}
                    type="button"
                    onClick={() => onRatingChange(tier.value)}
                    aria-label={`Rating ${tier.tierLabel}`}
                    aria-pressed={selected}
                    className={cn(
                      "min-h-[42px] rounded-xl border text-xs font-bold flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                      selected
                        ? "bg-orange-600 border-orange-500 text-white"
                        : isDark
                          ? "bg-zinc-900 border-white/[0.1] hover:bg-zinc-800"
                          : "bg-zinc-50 border-black/[0.1] hover:bg-zinc-100",
                    )}
                  >
                    {tier.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="space-y-1">
              <label htmlFor="asr-course-lead-setters" className={labelCls}>
                Lead Setter(s)
              </label>
              <PersonAutocompleteInput
                id="asr-course-lead-setters"
                value={leadSetters}
                onChange={onLeadSettersChange}
                people={personSuggestions}
                multi
                placeholder="Lead setter(s)"
                ariaLabel="Lead setters"
                isDark={isDark}
                inputCls={inputCls}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="asr-course-asst-setters" className={labelCls}>
                Assistant Setter(s)
              </label>
              <PersonAutocompleteInput
                id="asr-course-asst-setters"
                value={assistantSetters}
                onChange={onAssistantSettersChange}
                people={personSuggestions}
                multi
                placeholder="Optional (comma-separated)"
                ariaLabel="Assistant setters"
                isDark={isDark}
                inputCls={inputCls}
              />
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => onDateSetChange(todayIso)}
              className={cn(
                "min-h-[40px] px-3 rounded-lg border font-mono text-[11px] font-black uppercase cursor-pointer",
                dateSet === todayIso
                  ? "bg-orange-600 border-orange-500 text-white"
                  : isDark
                    ? "bg-zinc-900 border-white/12 text-zinc-300"
                    : "bg-white border-black/12 text-zinc-700",
              )}
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => onDateSetChange(yesterdayIso)}
              className={cn(
                "min-h-[40px] px-3 rounded-lg border font-mono text-[11px] font-black uppercase cursor-pointer",
                dateSet === yesterdayIso
                  ? "bg-orange-600 border-orange-500 text-white"
                  : isDark
                    ? "bg-zinc-900 border-white/12 text-zinc-300"
                    : "bg-white border-black/12 text-zinc-700",
              )}
            >
              Yesterday
            </button>
            <input
              type="date"
              value={dateSet}
              max={todayIso}
              onChange={(e) => onDateSetChange(e.target.value)}
              aria-label="Date course was set"
              className={cn(inputCls, "flex-1 min-w-[140px] font-mono")}
            />
          </div>

          {/* Collapsible Optional Surface & Distance DNA (No Checkpoints per spec) */}
          <div
            className={cn(
              "rounded-xl border px-3 py-2",
              isDark
                ? "bg-zinc-900/50 border-white/[0.08]"
                : "bg-zinc-50 border-black/[0.08]",
            )}
          >
            <button
              type="button"
              onClick={() => setShowOptionalDna((v) => !v)}
              className="w-full min-h-[38px] flex items-center justify-between gap-2 text-left cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded"
            >
              <span className="font-mono text-[11px] font-bold uppercase tracking-wider opacity-85">
                Optional Distance, Surface &amp; Filmer DNA
              </span>
              <ChevronDown
                size={15}
                className={cn(
                  "opacity-70 transition-transform",
                  showOptionalDna && "rotate-180",
                )}
              />
            </button>

            {showOptionalDna && (
              <div className="pt-2.5 pb-1 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={lengthM}
                    onChange={(e) => onLengthMChange(e.target.value)}
                    placeholder="Length (m)"
                    aria-label="Course length in meters"
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={elevationM}
                    onChange={(e) => onElevationMChange(e.target.value)}
                    placeholder="Elev (+/-m)"
                    aria-label="Elevation change in meters"
                    className={inputCls}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={textures}
                    onChange={(e) => onTexturesChange(e.target.value)}
                    placeholder="Textures (brick, steel)"
                    aria-label="Surface textures"
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={interfaces}
                    onChange={(e) => onInterfacesChange(e.target.value)}
                    placeholder="Interfaces (rail, wall)"
                    aria-label="Tactile interfaces"
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={shape}
                    onChange={(e) => onShapeChange(e.target.value)}
                    placeholder="Shape (loop, A-to-B)"
                    aria-label="Course shape"
                    className={inputCls}
                  />
                </div>
                <PersonAutocompleteInput
                  id="asr-course-filmer"
                  value={courseFilmer}
                  onChange={onCourseFilmerChange}
                  people={personSuggestions}
                  placeholder="Filmer (optional)"
                  ariaLabel="Course filmer"
                  isDark={isDark}
                  inputCls={inputCls}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {(stepError || submitError) && (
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
            <span className="leading-snug">{stepError || submitError}</span>
          </div>

          {webhookFallbackNeeded && step === 3 && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleCopyFallbackTemplate()}
                className={cn(
                  "min-h-[42px] px-2.5 rounded-lg border font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer",
                  isDark
                    ? "bg-zinc-950 border-white/15 text-zinc-100"
                    : "bg-white border-black/15 text-zinc-900",
                )}
              >
                {copiedFallback ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
                <span>{copiedFallback ? "Copied" : "Copy Details"}</span>
              </button>
              <a
                href={skoolAuditUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void handleCopyFallbackTemplate()}
                className="min-h-[42px] px-2.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5"
              >
                <span>Post in Skool</span>
                <ExternalLink size={13} />
              </a>
            </div>
          )}
        </div>
      )}

      {/* Navigation & Submit Footer */}
      <div className="flex items-center gap-2">
        {step > 1 && (
          <button
            type="button"
            onClick={() => onStepChange((step - 1) as 1 | 2)}
            className={cn(
              "min-h-[48px] px-3.5 rounded-xl border font-mono text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
              isDark
                ? "bg-zinc-900 border-white/12 text-zinc-200 hover:bg-zinc-800"
                : "bg-zinc-100 border-black/12 text-zinc-800 hover:bg-zinc-200",
            )}
          >
            <ArrowLeft size={14} />
            <span>Back</span>
          </button>
        )}

        {step < 3 ? (
          <button
            type="button"
            onClick={handleNextStep}
            className="flex-1 min-h-[48px] px-4 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-mono text-xs sm:text-sm font-black uppercase tracking-wider inline-flex items-center justify-center cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
          >
            <span>{step === 1 ? "Next: Name & Pin →" : "Next: Course DNA →"}</span>
          </button>
        ) : (
          <button
            type="submit"
            disabled={isSubmitting || (isVideoUploading && !canQueueWhileUploading)}
            className={cn(
              "flex-1 min-h-[48px] px-4 rounded-xl font-mono text-xs sm:text-sm font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:opacity-55 disabled:cursor-not-allowed",
              queuedAutoSubmit
                ? "bg-emerald-600 hover:bg-emerald-500 text-white"
                : "bg-orange-600 hover:bg-orange-500 text-white",
            )}
          >
            {isSubmitting ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>Submitting Course...</span>
              </>
            ) : isVideoUploading ? (
              queuedAutoSubmit ? (
                <>
                  <Loader2 size={15} className="animate-spin" />
                  <span>Auto-Submit Queued (Tap to Cancel)</span>
                </>
              ) : (
                <span>Queue Auto-Submit When Upload Finishes →</span>
              )
            ) : (
              <span>
                {isOfficialMode
                  ? "Submit Course & 1st Run →"
                  : "Submit Course Demo →"}
              </span>
            )}
          </button>
        )}
      </div>
    </form>
  );
}
