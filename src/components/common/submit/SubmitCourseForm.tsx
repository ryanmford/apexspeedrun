import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  Loader2,
  Minus,
  Plus,
  SlidersHorizontal,
  Timer,
  X,
} from "lucide-react";
import {
  CONFIG,
  buildCourseSetAuditTemplate,
  cn,
  copyTextWithFallback,
  createSlug,
  forwardStoredUtms,
  getCourseTierConfig,
  splitNameList,
  trackEvent,
} from "../../../lib/asr-utils";
import type {
  NearbyCoursePin,
  PersonSuggestion,
} from "../../../lib/submit-geo";
import {
  checkRunTimeAgainstClipDuration,
  formatLocalIsoDate,
  hasCommaSeparatedToken,
  parseAndFormatCoordinates,
  parseAndValidateRunTime,
  toggleCommaSeparatedToken,
  type CourseRunMode,
  type UploadedClipMeta,
} from "../../../lib/submission-utils";
import type { CourseData } from "../../../types";
import {
  DivisionSegmentedControl,
  InspectorSegmentedControl,
} from "../ASRPrimitives";
import { lazyWithRetry } from "../../../lib/lazy-with-retry";
import { InlineChunkErrorBoundary } from "../ModalChunkBoundary";
import { PersonAutocompleteInput } from "./PersonAutocompleteInput";
import {
  QuickFrameTimerModal,
  type QuickFrameTimerMarks,
} from "./QuickFrameTimerModal";
import { VideoProofField } from "./VideoProofField";
import type { SlotUploadController } from "../../../lib/use-direct-video-upload";
import {
  COURSE_INTERFACE_CHIPS,
  COURSE_SHAPE_CHIPS,
  COURSE_TEXTURE_CHIPS,
  COURSE_TYPES,
  LEVEL_TIER_PRESETS,
  START_TYPES,
  normalizeProposedCourseLevel,
  type UploadCapabilities,
} from "./types";

const CoursePinPicker = lazyWithRetry(() =>
  import("./CoursePinPicker").then((m) => ({ default: m.CoursePinPicker })),
);

export interface SubmitCourseFormProps {
  formId: string;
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
  firstRunnerDivision: "M" | "F" | "";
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
  uploadController: SlotUploadController;
  gpsAutoFromClip?: boolean;
  onClearGpsAutoFromClip?: () => void;
  dateAutoFromClip?: boolean;
  onClearDateAutoFromClip?: () => void;
  timingMarks?: QuickFrameTimerMarks | null;
  onTimingMarksChange?: (marks: QuickFrameTimerMarks | null) => void;
  capabilities: UploadCapabilities;
  capabilitiesLoading: boolean;
  masterCourseList: ReadonlyArray<CourseData>;
  existingCoursePins: ReadonlyArray<NearbyCoursePin>;
  sessionAnchorCoords?: [number, number] | null;
  personSuggestions: ReadonlyArray<PersonSuggestion>;
  onSwitchToExistingCourse: (courseName: string) => void;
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

export function SubmitCourseForm({
  formId,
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
  uploadController,
  gpsAutoFromClip = false,
  onClearGpsAutoFromClip,
  dateAutoFromClip = false,
  onClearDateAutoFromClip,
  timingMarks = null,
  onTimingMarksChange,
  capabilities,
  capabilitiesLoading,
  masterCourseList,
  existingCoursePins,
  sessionAnchorCoords = null,
  personSuggestions,
  onSwitchToExistingCourse,
  onPreviewVideo,
  onPrimaryAction,
  submitError,
  webhookFallbackNeeded,
  theme,
  isDark,
  inputCls,
  labelCls,
  bodyTextCls,
}: SubmitCourseFormProps) {
  const [stepError, setStepError] = useState<string | null>(null);
  const [isPinMapOpen, setIsPinMapOpen] = useState(false);
  const [showOptionalDna, setShowOptionalDna] = useState(false);
  const [customDnaField, setCustomDnaField] = useState<
    "shape" | "textures" | "interfaces" | null
  >(null);
  const [customDnaDraft, setCustomDnaDraft] = useState("");
  const [isQuickTimerOpen, setIsQuickTimerOpen] = useState(false);
  const [copiedFallback, setCopiedFallback] = useState(false);

  const firstRunnerTouchedRef = useRef(false);

  const activeLocalFile = uploadController.state.file;
  const isVideoUploading = uploadController.state.uploadPhase !== null;
  const uploadProgressPct = uploadController.state.uploadProgress;
  const videoDurationSec =
    uploadController.state.durationSec ?? courseUploadedMeta?.durationSec ?? null;

  const todayIso = useMemo(() => formatLocalIsoDate(), []);
  const isOfficialMode = courseRunMode === "official";
  const isExternalCourseVideoLink = useMemo(
    () =>
      Boolean(
        courseVideoUrl.trim() &&
          !activeLocalFile &&
          (!courseUploadedMeta || courseVideoUrl.trim() !== courseUploadedMeta.url),
      ),
    [activeLocalFile, courseUploadedMeta, courseVideoUrl],
  );

  useEffect(() => {
    import("./CoursePinPicker").catch(() => {});
  }, []);

  useEffect(() => {
    setIsPinMapOpen(false);
    setShowOptionalDna(false);
    setCustomDnaField(null);
    setCustomDnaDraft("");
  }, [step]);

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

  const parsedCourseTime = useMemo(
    () => (courseRunTimeText.trim() ? parseAndValidateRunTime(courseRunTimeText) : null),
    [courseRunTimeText],
  );

  const durationSanity = useMemo(
    () =>
      checkRunTimeAgainstClipDuration(
        parsedCourseTime?.ok ? parsedCourseTime.seconds : null,
        videoDurationSec ?? courseUploadedMeta?.durationSec ?? null,
      ),
    [parsedCourseTime, videoDurationSec, courseUploadedMeta?.durationSec],
  );

  const optionalDnaCount = useMemo(
    () =>
      [lengthM, elevationM, shape, textures, interfaces, courseFilmer].filter((v) =>
        Boolean(v.trim()),
      ).length,
    [lengthM, elevationM, shape, textures, interfaces, courseFilmer],
  );

  const customTextureTokens = useMemo(() => {
    const canonical = new Set(COURSE_TEXTURE_CHIPS.map((c) => c.toLowerCase()));
    return textures
      .split(",")
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && !canonical.has(t.toLowerCase()));
  }, [textures]);

  const customInterfaceTokens = useMemo(() => {
    const canonical = new Set(COURSE_INTERFACE_CHIPS.map((c) => c.toLowerCase()));
    return interfaces
      .split(",")
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && !canonical.has(t.toLowerCase()));
  }, [interfaces]);

  const customShapeToken = useMemo(() => {
    const s = shape.trim();
    if (!s) return "";
    const isPreset = COURSE_SHAPE_CHIPS.some(
      (c) => c.toLowerCase() === s.toLowerCase(),
    );
    return isPreset ? "" : s;
  }, [shape]);

  const commitCustomDnaDraft = () => {
    const val = customDnaDraft.trim();
    if (val && customDnaField) {
      if (customDnaField === "shape") {
        onShapeChange(val);
      } else if (customDnaField === "textures") {
        if (!hasCommaSeparatedToken(textures, val)) {
          onTexturesChange(toggleCommaSeparatedToken(textures, val));
        }
      } else if (customDnaField === "interfaces") {
        if (!hasCommaSeparatedToken(interfaces, val)) {
          onInterfacesChange(toggleCommaSeparatedToken(interfaces, val));
        }
      }
    }
    setCustomDnaDraft("");
    setCustomDnaField(null);
  };

  const validateStep1 = (): boolean => {
    if (!courseVideoUrl.trim() && !isVideoUploading) {
      setStepError("Upload or paste your course video clip to continue.");
      return false;
    }
    const effectiveSetter = leadSetters.trim() || firstRunner.trim();
    if (!effectiveSetter) {
      setStepError("Enter at least one Lead Setter.");
      return false;
    }
    if (!leadSetters.trim()) {
      onLeadSettersChange(effectiveSetter);
    }
    if (isOfficialMode) {
      const effectiveRunner =
        firstRunner.trim() || effectiveSetter.split(",")[0]?.trim() || "";
      if (!effectiveRunner) {
        setStepError("Enter the featured player's name.");
        return false;
      }
      if (!firstRunner.trim()) {
        onFirstRunnerChange(effectiveRunner);
      }
      if (firstRunnerDivision !== "M" && firstRunnerDivision !== "F") {
        setStepError("Select MEN or WOMEN division for the featured player.");
        return false;
      }
      const parsed = parseAndValidateRunTime(courseRunTimeText);
      if (parsed.ok === false) {
        setStepError(parsed.error);
        return false;
      }
    } else if (!firstRunner.trim()) {
      onFirstRunnerChange(effectiveSetter.split(",")[0]?.trim() || effectiveSetter);
    }
    return true;
  };

  const validateStep2 = (): boolean => {
    if (newCourseName.trim().length < 2) {
      setIsPinMapOpen(false);
      setStepError("Give this course a clear name (at least 2 characters).");
      return false;
    }
    if (!parsedCoords) {
      setStepError("Pin the start block on the satellite map or use Current GPS.");
      return false;
    }
    if (!locationInput.trim()) {
      setIsPinMapOpen(false);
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

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (customDnaField) {
      commitCustomDnaDraft();
      return;
    }
    if (step === 3 && showOptionalDna) {
      setShowOptionalDna(false);
      return;
    }
    if (step < 3) {
      handleNextStep();
      return;
    }
    onPrimaryAction();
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
    const ok = await copyTextWithFallback(text, { syncFirst: true });
    if (ok) {
      setCopiedFallback(true);
      window.setTimeout(() => setCopiedFallback(false), 2000);
    }
  };

  const proposedLvl = useMemo(
    () => normalizeProposedCourseLevel(rating),
    [rating],
  );
  const proposedTier = useMemo(
    () => getCourseTierConfig(proposedLvl),
    [proposedLvl],
  );

  const chipBtnCls = (active: boolean) =>
    cn(
      "min-h-[30px] px-2 rounded-lg border font-mono text-[10px] font-bold uppercase tracking-tight transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 inline-flex items-center gap-1",
      active
        ? "bg-orange-600 border-orange-500 text-white"
        : isDark
          ? "bg-zinc-900 border-white/[0.1] text-zinc-300 hover:border-white/[0.2]"
          : "bg-white border-black/[0.1] text-zinc-700 hover:border-black/[0.2]",
    );

  return (
    <form id={formId} onSubmit={handleFormSubmit} className="space-y-2.5" noValidate>
      {/* 3-Step Progress Bar */}
      <div className="flex items-center justify-between gap-1.5">
        {(
          [
            { num: 1 as const, title: "1. Video" },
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
                "flex-1 min-h-[38px] px-2 rounded-xl border font-mono text-[10px] sm:text-[11px] font-black uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap truncate",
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
            "rounded-xl border px-2.5 py-1.5 flex items-center justify-between gap-2 font-mono text-[11px] font-bold uppercase tracking-wider tabular-nums",
            isDark
              ? "bg-orange-500/10 border-orange-500/30 text-orange-300"
              : "bg-orange-50 border-orange-200 text-orange-900",
          )}
        >
          <span className="inline-flex items-center gap-1.5 min-w-0 overflow-hidden">
            <Loader2 size={12} className="animate-spin text-orange-500 shrink-0" />
            <span className="truncate">
              Uploading{uploadProgressPct !== null ? ` · ${uploadProgressPct}%` : ""}
            </span>
          </span>
          <button
            type="button"
            onClick={() => onStepChange(1)}
            className="text-[10px] underline shrink-0 cursor-pointer"
          >
            View
          </button>
        </div>
      )}

      {!isVideoUploading && !courseVideoUrl.trim() && step > 1 && (
        <div
          role="status"
          className={cn(
            "rounded-xl border px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs",
            isDark
              ? "bg-amber-500/12 border-amber-500/35 text-amber-200"
              : "bg-amber-50 border-amber-300 text-amber-950",
          )}
        >
          <span className="inline-flex items-center gap-1.5 min-w-0 overflow-hidden">
            <AlertCircle size={13} className="text-amber-500 shrink-0" />
            <span className="truncate font-medium">
              Step 1 video needed — re-attach your clip
            </span>
          </span>
          <button
            type="button"
            onClick={() => onStepChange(1)}
            className="shrink-0 min-h-[30px] px-2.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white font-mono text-[10px] font-black uppercase tracking-wider cursor-pointer"
          >
            Step 1
          </button>
        </div>
      )}

      {/* STEP 1: Video Proof, Lead Setter(s), & Optional Official Timed Run (kept mounted via hidden so active XHR upload never unmounts) */}
      <div className={cn("space-y-2.5", step !== 1 && "hidden")}>
        <VideoProofField
          id="asr-submit-course-video"
          label="Video Proof"
          urlValue={courseVideoUrl}
          onUrlChange={onCourseVideoUrlChange}
          startAtText={courseStartAtText}
          onStartAtChange={onCourseStartAtChange}
          capabilities={capabilities}
          capabilitiesLoading={capabilitiesLoading}
          uploadedClipMeta={courseUploadedMeta}
          onUploadedClipMetaChange={(nextMeta) => {
            if (!nextMeta) {
              onTimingMarksChange?.(null);
            }
            onCourseUploadedMetaChange(nextMeta);
          }}
          uploadController={uploadController}
          onPreviewVideo={onPreviewVideo}
          courseContext={newCourseName || "new-course"}
          playerContext={isOfficialMode ? firstRunner || leadSetters : leadSetters}
          filmingHint={
            isOfficialMode
              ? "Show start contact, checkpoints, and stop contact in one uncut take."
              : "Show start block, checkpoints, and stop block clearly so anyone can run it."
          }
          isDark={isDark}
          inputCls={inputCls}
          labelCls={labelCls}
          bodyTextCls={bodyTextCls}
        />

        <div className="space-y-1">
          <label htmlFor="asr-submit-course-lead-setters" className={labelCls}>
            Lead Setter(s)
          </label>
          <PersonAutocompleteInput
            id="asr-submit-course-lead-setters"
            value={leadSetters}
            onChange={(val) => {
              onLeadSettersChange(val);
              if (!firstRunnerTouchedRef.current) {
                const primary = splitNameList(val)[0] || "";
                onFirstRunnerChange(primary);
              }
            }}
            onSelectPerson={(person) => {
              if (!firstRunnerTouchedRef.current) {
                onFirstRunnerChange(person.name);
                if (
                  !firstRunnerDivision &&
                  (person.gender === "M" || person.gender === "F")
                ) {
                  onFirstRunnerDivisionChange(person.gender);
                }
              }
            }}
            people={personSuggestions}
            multi
            placeholder="Lead setter name(s)"
            ariaLabel="Lead setters"
            dropdownPlacement="top"
            isDark={isDark}
            inputCls={inputCls}
          />
        </div>

        {/* Single opt-in checkbox: Demo/Rules course listing vs. Official Timed 1st Run */}
        <button
          type="button"
          role="checkbox"
          aria-checked={isOfficialMode}
          onClick={() => {
            const nextOfficial = !isOfficialMode;
            if (nextOfficial && !firstRunner.trim() && leadSetters.trim()) {
              onFirstRunnerChange(splitNameList(leadSetters)[0] || "");
            }
            onCourseRunModeChange(nextOfficial ? "official" : "demo");
          }}
          className={cn(
            "w-full min-h-[52px] px-3 py-2.5 rounded-xl border text-left flex items-start gap-2.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
            isOfficialMode
              ? isDark
                ? "bg-orange-500/[0.10] border-orange-500/45"
                : "bg-orange-50/90 border-orange-500/45"
              : isDark
                ? "bg-zinc-900/60 border-white/[0.10] hover:border-white/[0.18]"
                : "bg-zinc-100/80 border-black/[0.10] hover:border-black/[0.18]",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors",
              isOfficialMode
                ? "bg-orange-600 border-orange-500 text-white"
                : isDark
                  ? "bg-zinc-950 border-white/25"
                  : "bg-white border-black/25",
            )}
          >
            {isOfficialMode && <Check size={13} strokeWidth={3} />}
          </span>
          <span className="min-w-0 flex-1 space-y-0.5">
            <span className="block font-mono text-[11px] font-black uppercase tracking-wider leading-tight">
              Official Timed Run
            </span>
            <span className={cn("block text-[11px] leading-snug", bodyTextCls)}>
              Counts as original course record on leaderboards.
            </span>
          </span>
        </button>

        {isOfficialMode && (
          <>
            <div className="space-y-1">
              <label htmlFor="asr-submit-course-runner" className={labelCls}>
                Featured Player
              </label>
              <div className="flex items-center gap-2">
                <PersonAutocompleteInput
                  id="asr-submit-course-runner"
                  value={firstRunner}
                  onChange={(val) => {
                    firstRunnerTouchedRef.current = true;
                    onFirstRunnerChange(val);
                  }}
                  onSelectPerson={(person) => {
                    firstRunnerTouchedRef.current = true;
                    if (person.gender === "M" || person.gender === "F") {
                      onFirstRunnerDivisionChange(person.gender);
                    }
                  }}
                  people={personSuggestions}
                  placeholder="Player name"
                  ariaLabel="Featured player name"
                  dropdownPlacement="top"
                  isDark={isDark}
                  inputCls={inputCls}
                  className="flex-1 min-w-0"
                />
                <DivisionSegmentedControl
                  ariaLabel="Featured player division"
                  theme={theme}
                  value={firstRunnerDivision}
                  onChange={onFirstRunnerDivisionChange}
                  highlightUnselected
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="min-h-[22px] flex items-center justify-between gap-2">
                <label htmlFor="asr-submit-course-time" className={labelCls}>
                  Time
                </label>
                {durationSanity.mismatch && durationSanity.suggestedDecimal ? (
                  <button
                    type="button"
                    onClick={() =>
                      onCourseRunTimeChange(durationSanity.suggestedDecimal!)
                    }
                    className="font-mono text-[10px] font-black uppercase tracking-wider text-amber-500 hover:text-amber-400 underline cursor-pointer tabular-nums"
                  >
                    Clip is {durationSanity.clipDurationFormatted}s · Use{" "}
                    {durationSanity.suggestedDecimal}?
                  </button>
                ) : !isExternalCourseVideoLink ? (
                  <button
                    type="button"
                    onClick={() => setIsQuickTimerOpen(true)}
                    aria-label="Frame-time 1st run clip"
                    className="min-h-[28px] px-1.5 -mr-1 rounded-lg font-mono text-[11px] font-bold uppercase tracking-wider text-orange-500 hover:underline inline-flex items-center gap-1 shrink-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                  >
                    <Timer size={12} className="shrink-0" />
                    <span>{activeLocalFile ? "Time Clip" : "Frame-Time Clip"}</span>
                  </button>
                ) : null}
              </div>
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
                  placeholder="0.00"
                  aria-label="Time in seconds"
                  className={cn(
                    inputCls.replace(/\bpx-\S+\b/g, ""),
                    "pl-3.5 font-mono font-bold tabular-nums",
                    activeLocalFile && Boolean(courseRunTimeText.trim())
                      ? "pr-20"
                      : "pr-12",
                  )}
                />
                {activeLocalFile && Boolean(courseRunTimeText.trim()) && (
                  <button
                    type="button"
                    onClick={() => setIsQuickTimerOpen(true)}
                    aria-label="Re-open frame-by-frame clip timer"
                    title="Frame-time 1st run clip"
                    className="absolute right-11 top-1/2 -translate-y-1/2 min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center text-orange-500 hover:bg-orange-500/10 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                  >
                    <Timer size={14} />
                  </button>
                )}
                <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-xs font-black uppercase opacity-50">
                  SEC
                </span>
              </div>
            </div>
          </>
        )}
      </div>

      {/* STEP 2: Course Name & Start-Block Satellite Pin */}
      {step === 2 && (
        <div className="space-y-2.5">
          {/* Temporarily hidden while satellite pin map is active so map stays 100% single-screen */}
          <div className={cn("space-y-1", isPinMapOpen && "hidden")}>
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
              onBlur={() => {
                const cleaned = newCourseName
                  .replace(/\s*\(PENDING\)\s*$/i, "")
                  .trim();
                if (cleaned && cleaned !== newCourseName) {
                  onNewCourseNameChange(cleaned);
                }
              }}
              placeholder="e.g. RED ROCKS SPRINT"
              aria-label="New course name"
              className={inputCls}
            />

            {duplicateNameMatch && (
              <div
                role="alert"
                className={cn(
                  "rounded-xl border px-2.5 py-1.5 text-xs flex items-center justify-between gap-2",
                  isDark
                    ? "bg-amber-500/12 border-amber-500/35 text-amber-200"
                    : "bg-amber-50 border-amber-300 text-amber-950",
                )}
              >
                <span className="leading-snug truncate">
                  <strong>{duplicateNameMatch.name}</strong> exists on map.
                </span>
                <button
                  type="button"
                  onClick={() => onSwitchToExistingCourse(duplicateNameMatch.name)}
                  className="shrink-0 min-h-[32px] px-2.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white font-mono text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Log Run</span>
                  <ArrowRight size={11} strokeWidth={2.5} className="shrink-0" />
                </button>
              </div>
            )}
          </div>

          <div className="space-y-1">
            {!isPinMapOpen && (
              <div className="flex items-center justify-between gap-2">
                <span className={labelCls}>Start-Block Pin &amp; City</span>
                {gpsAutoFromClip && parsedCoords && (
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-emerald-500 inline-flex items-center gap-1 min-w-0 overflow-hidden">
                    <Check size={11} strokeWidth={2.5} className="shrink-0" />
                    <span className="truncate">Auto-pinned from clip GPS</span>
                  </span>
                )}
              </div>
            )}
            <InlineChunkErrorBoundary
              label="Pin Picker"
              isDark={isDark}
              resetKey={`step-${step}`}
            >
              <React.Suspense
                fallback={
                  <div className="min-h-[120px] rounded-xl border border-dashed border-zinc-500/25 flex items-center justify-center font-mono text-[11px] uppercase tracking-wider opacity-60">
                    Loading pin picker…
                  </div>
                }
              >
                <CoursePinPicker
                  coordsInput={coordsInput}
                  onCoordsChange={(next) => {
                    onClearGpsAutoFromClip?.();
                    onCoordsInputChange(next);
                  }}
                  locationInput={locationInput}
                  onLocationChange={onLocationInputChange}
                  existingCoursePins={existingCoursePins}
                  sessionAnchorCoords={sessionAnchorCoords}
                  onInteractiveMapOpenChange={setIsPinMapOpen}
                  isDark={isDark}
                  inputCls={inputCls}
                  bodyTextCls={bodyTextCls}
                />
              </React.Suspense>
            </InlineChunkErrorBoundary>
          </div>
        </div>
      )}

      {/* STEP 3: Course DNA, Difficulty Rating & Setter Credits */}
      {step === 3 && !showOptionalDna && (
        <div className="space-y-2.5">
          {/* Terrain + Start Contact on a single horizontal row across all breakpoints */}
          <div className="flex items-end gap-2">
            <div className="flex-[3] min-w-0 space-y-1">
              <span className={labelCls}>Terrain</span>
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

            <div className="flex-[2] min-w-0 space-y-1">
              <span className={labelCls}>Start</span>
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

          {/* 5-Tier Proposed Level (1–100) + Fine-Tune Stepper (mirrors Apex Skill Run) */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span id="asr-course-lvl-label" className={labelCls}>
                Proposed Level
              </span>
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    onRatingChange(String(Math.max(1, proposedLvl - 1)))
                  }
                  disabled={proposedLvl <= 1}
                  aria-label="Decrease level by 1"
                  className={cn(
                    "min-w-[30px] min-h-[30px] rounded-lg border flex items-center justify-center cursor-pointer disabled:opacity-35 outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                    isDark
                      ? "border-white/[0.14] text-zinc-200 hover:bg-white/[0.07]"
                      : "border-black/[0.14] text-zinc-800 hover:bg-black/[0.05]",
                  )}
                >
                  <Minus size={12} strokeWidth={2.5} />
                </button>
                <span
                  className={cn(
                    "font-mono text-xs font-black tabular-nums px-1.5",
                    isDark ? proposedTier.textDarkCls : proposedTier.textLightCls,
                  )}
                >
                  LVL {proposedLvl} · {proposedTier.tierName}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onRatingChange(String(Math.min(100, proposedLvl + 1)))
                  }
                  disabled={proposedLvl >= 100}
                  aria-label="Increase level by 1"
                  className={cn(
                    "min-w-[30px] min-h-[30px] rounded-lg border flex items-center justify-center cursor-pointer disabled:opacity-35 outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                    isDark
                      ? "border-white/[0.14] text-zinc-200 hover:bg-white/[0.07]"
                      : "border-black/[0.14] text-zinc-800 hover:bg-black/[0.05]",
                  )}
                >
                  <Plus size={12} strokeWidth={2.5} />
                </button>
              </div>
            </div>

            <div
              role="radiogroup"
              aria-labelledby="asr-course-lvl-label"
              className="grid grid-cols-5 gap-1"
            >
              {LEVEL_TIER_PRESETS.map((tier) => {
                const isSelected = proposedTier.tierName === tier.label;
                return (
                  <button
                    key={tier.label}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => onRatingChange(String(tier.midpoint))}
                    className={cn(
                      "min-h-[42px] rounded-lg border px-1 py-1 flex flex-col items-center justify-center leading-tight cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                      isSelected
                        ? tier.activeCls
                        : isDark
                          ? "border-white/[0.12] text-zinc-300 hover:bg-white/[0.06]"
                          : "border-black/[0.12] text-zinc-700 hover:bg-black/[0.04]",
                    )}
                  >
                    <span className="font-display text-[11px] font-black uppercase">
                      {tier.label}
                    </span>
                    <span className="font-mono text-[10px] opacity-80 tabular-nums">
                      {tier.range}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="asr-course-asst-setters" className={labelCls}>
                Assistant Setter(s)
              </label>
              {leadSetters.trim() && (
                <span className={cn("text-[11px] truncate", bodyTextCls)}>
                  Lead: {leadSetters}
                </span>
              )}
            </div>
            <PersonAutocompleteInput
              id="asr-course-asst-setters"
              value={assistantSetters}
              onChange={onAssistantSettersChange}
              people={personSuggestions}
              multi
              placeholder="Optional co-setters (comma-separated)"
              ariaLabel="Assistant setters"
              dropdownPlacement="top"
              isDark={isDark}
              inputCls={inputCls}
            />
          </div>

          {/* Labeled 2-Column Date Set + Zero-Scroll Optional DNA Trigger */}
          <div className="space-y-1">
            <div className="min-h-[18px] flex items-center justify-between gap-2">
              <label htmlFor="asr-course-date-set" className={cn(labelCls, "shrink-0")}>
                Date Set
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
                  id="asr-course-date-set"
                  type="date"
                  value={dateSet}
                  max={todayIso}
                  onChange={(e) => {
                    onClearDateAutoFromClip?.();
                    onDateSetChange(e.target.value);
                  }}
                  aria-label="Date course was set"
                  className="asr-date-input w-full min-w-0 max-w-full border-0 bg-transparent px-2.5 text-[16px] font-mono font-medium text-inherit outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowOptionalDna(true)}
                aria-label="Optional: Distance, Surface, & Camera person"
                className={cn(
                  "relative z-10 min-w-0 min-h-[42px] px-2.5 sm:px-3 rounded-xl border font-mono text-[11px] font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 tabular-nums whitespace-nowrap",
                  optionalDnaCount > 0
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
                  {optionalDnaCount > 0
                    ? `Optional · +${optionalDnaCount}`
                    : "Optional"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 3 POPOUT: Single-Screen Distance, Surface, & Camera person DNA Editor (swaps cleanly in-place with zero scroll) */}
      {step === 3 && showOptionalDna && (
        <div
          className="space-y-2.5"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              if (customDnaField) commitCustomDnaDraft();
              setShowOptionalDna(false);
            }
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className={cn(labelCls, "mb-0")}>Optional info</span>
            <button
              type="button"
              onClick={() => {
                if (customDnaField) commitCustomDnaDraft();
                setShowOptionalDna(false);
              }}
              className="shrink-0 min-h-[36px] px-3 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-mono text-[11px] font-black uppercase tracking-wider cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
            >
              DONE
            </button>
          </div>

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

          <PersonAutocompleteInput
            id="asr-course-filmer"
            value={courseFilmer}
            onChange={onCourseFilmerChange}
            people={personSuggestions}
            placeholder="Camera person"
            ariaLabel="Course camera person"
            dropdownPlacement="bottom"
            isDark={isDark}
            inputCls={inputCls}
          />

          {/* 1-Tap Line Shape Chips */}
          <div className="space-y-1">
            <span className={labelCls}>Line Shape</span>
            <div className="flex items-center gap-1 flex-wrap">
              {COURSE_SHAPE_CHIPS.map((chip) => {
                const active = shape.trim().toLowerCase() === chip.toLowerCase();
                return (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => onShapeChange(active ? "" : chip)}
                    aria-pressed={active}
                    className={chipBtnCls(active)}
                  >
                    {chip}
                  </button>
                );
              })}
              {customShapeToken && (
                <button
                  type="button"
                  onClick={() => onShapeChange("")}
                  className={chipBtnCls(true)}
                >
                  <span>{customShapeToken}</span>
                  <X size={10} />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setCustomDnaField((f) => (f === "shape" ? null : "shape"));
                  setCustomDnaDraft(customShapeToken);
                }}
                className={chipBtnCls(customDnaField === "shape")}
              >
                <Plus size={10} />
                <span>Custom</span>
              </button>
            </div>
          </div>

          {/* 1-Tap Surface Texture Chips */}
          <div className="space-y-1">
            <span className={labelCls}>Surface Textures</span>
            <div className="flex items-center gap-1 flex-wrap">
              {COURSE_TEXTURE_CHIPS.map((chip) => {
                const active = hasCommaSeparatedToken(textures, chip);
                return (
                  <button
                    key={chip}
                    type="button"
                    onClick={() =>
                      onTexturesChange(toggleCommaSeparatedToken(textures, chip))
                    }
                    aria-pressed={active}
                    className={chipBtnCls(active)}
                  >
                    {chip}
                  </button>
                );
              })}
              {customTextureTokens.map((tok) => (
                <button
                  key={tok}
                  type="button"
                  onClick={() =>
                    onTexturesChange(toggleCommaSeparatedToken(textures, tok))
                  }
                  className={chipBtnCls(true)}
                >
                  <span>{tok}</span>
                  <X size={10} />
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setCustomDnaField((f) =>
                    f === "textures" ? null : "textures",
                  );
                  setCustomDnaDraft("");
                }}
                className={chipBtnCls(customDnaField === "textures")}
              >
                <Plus size={10} />
                <span>Custom</span>
              </button>
            </div>
          </div>

          {/* 1-Tap Tactile Interface Chips */}
          <div className="space-y-1">
            <span className={labelCls}>Tactile Interfaces</span>
            <div className="flex items-center gap-1 flex-wrap">
              {COURSE_INTERFACE_CHIPS.map((chip) => {
                const active = hasCommaSeparatedToken(interfaces, chip);
                return (
                  <button
                    key={chip}
                    type="button"
                    onClick={() =>
                      onInterfacesChange(toggleCommaSeparatedToken(interfaces, chip))
                    }
                    aria-pressed={active}
                    className={chipBtnCls(active)}
                  >
                    {chip}
                  </button>
                );
              })}
              {customInterfaceTokens.map((tok) => (
                <button
                  key={tok}
                  type="button"
                  onClick={() =>
                    onInterfacesChange(toggleCommaSeparatedToken(interfaces, tok))
                  }
                  className={chipBtnCls(true)}
                >
                  <span>{tok}</span>
                  <X size={10} />
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setCustomDnaField((f) =>
                    f === "interfaces" ? null : "interfaces",
                  );
                  setCustomDnaDraft("");
                }}
                className={chipBtnCls(customDnaField === "interfaces")}
              >
                <Plus size={10} />
                <span>Custom</span>
              </button>
            </div>
          </div>

          {/* On-demand single custom DNA input (only mounted while adding a custom token) */}
          {customDnaField && (
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={customDnaDraft}
                onChange={(e) => setCustomDnaDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitCustomDnaDraft();
                  } else if (e.key === "Escape") {
                    setCustomDnaField(null);
                    setCustomDnaDraft("");
                  }
                }}
                placeholder={`Custom ${customDnaField} token...`}
                aria-label={`Custom ${customDnaField}`}
                className={cn(inputCls, "flex-1 min-w-0")}
              />
              <button
                type="button"
                onClick={commitCustomDnaDraft}
                className="shrink-0 min-h-[42px] px-3 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-mono text-[11px] font-black uppercase tracking-wider cursor-pointer"
              >
                Add
              </button>
            </div>
          )}
        </div>
      )}

      {(stepError || submitError) && (
        <div
          role="alert"
          className={cn(
            "rounded-xl border px-3 py-2 space-y-2 text-xs",
            isDark
              ? "bg-rose-500/10 border-rose-500/35 text-rose-200"
              : "bg-rose-50 border-rose-300 text-rose-900",
          )}
        >
          <div className="flex items-start gap-2">
            <AlertCircle size={14} className="text-rose-500 shrink-0 mt-0.5" />
            <span className="leading-snug">{stepError || submitError}</span>
          </div>

          {webhookFallbackNeeded && step === 3 && (
            <div className="grid grid-cols-2 gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => void handleCopyFallbackTemplate()}
                className={cn(
                  "min-h-[40px] px-2.5 rounded-lg border font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer",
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
                    link_type: "submit_course_skool_fallback",
                  });
                  void handleCopyFallbackTemplate();
                }}
                className="min-h-[40px] px-2.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5"
              >
                <span>Post in Skool</span>
                <ArrowUpRight size={13} />
              </a>
            </div>
          )}
        </div>
      )}
      <QuickFrameTimerModal
        isOpen={isQuickTimerOpen}
        file={activeLocalFile}
        detectedFps={uploadController.state.detectedFps}
        initialMarks={timingMarks}
        onFileSelected={(chosen) => {
          onTimingMarksChange?.(null);
          void uploadController.startFileUpload(chosen, {
            course: newCourseName || "new-course",
            player: isOfficialMode ? firstRunner : leadSetters,
          });
        }}
        onApplyTime={(formatted, marks) => {
          onCourseRunTimeChange(formatted);
          onTimingMarksChange?.(marks);
        }}
        onClose={() => setIsQuickTimerOpen(false)}
      />
    </form>
  );
}
