import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Loader2,
  LocateFixed,
  MapPin,
  Timer,
  X,
} from "lucide-react";
import { computeSimulatedPlacement } from "../../../lib/asr-simulation";
import {
  CONFIG,
   buildAuditPostTemplate,
  cn,
  copyTextWithFallback,
  createSlug,
  formatLocation,
  forwardStoredUtms,
  normalizeForSearch,
  rankSearchMatch,
} from "../../../lib/asr-utils";
import type { PersonSuggestion } from "../../../lib/submit-geo";
import {
  findNearbyCourses,
  formatLocalIsoDate,
  formatLocalYesterdayIsoDate,
  parseAndValidateRunTime,
  type NearbyCourseMatch,
  type UploadedClipMeta,
} from "../../../lib/submission-utils";
import type { CourseData, CourseRecordEntry } from "../../../types";
import { InspectorSegmentedControl } from "../ASRPrimitives";
import { ASRSearchInput } from "../ASRSearchInput";
import { PersonAutocompleteInput } from "./PersonAutocompleteInput";
import { VideoProofField } from "./VideoProofField";
import type { UploadCapabilities, VideoMetaDetected } from "./types";

export interface SubmitRunFormProps {
  selectedCourseName: string;
  selectedCourseLocation: string;
  onSelectCourse: (name: string, location?: string) => void;
  onClearCourse: () => void;
  onSwitchToNewCourse: (prefillCourseName?: string, prefillCoords?: string) => void;
  runTimeText: string;
  onRunTimeChange: (val: string) => void;
  playerName: string;
  onPlayerNameChange: (val: string) => void;
  division: "M" | "F";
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
  initialVideoFile?: File | null;
  onInitialVideoFileConsumed?: () => void;
  hasLabDraft: boolean;
  onOpenVideoLab: () => void;
  capabilities: UploadCapabilities;
  capabilitiesLoading: boolean;
  masterCourseList: ReadonlyArray<CourseData>;
  cMet: Record<string, CourseData>;
  courseRecords_M_AT: Record<string, CourseRecordEntry[]>;
  courseRecords_F_AT: Record<string, CourseRecordEntry[]>;
  personSuggestions: ReadonlyArray<PersonSuggestion>;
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

export function SubmitRunForm({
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
  initialVideoFile,
  onInitialVideoFileConsumed,
  hasLabDraft,
  onOpenVideoLab,
  capabilities,
  capabilitiesLoading,
  masterCourseList,
  cMet,
  courseRecords_M_AT,
  courseRecords_F_AT,
  personSuggestions,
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
}: SubmitRunFormProps) {
  const [courseQuery, setCourseQuery] = useState("");
  const [nearbySuggestions, setNearbySuggestions] = useState<NearbyCourseMatch[]>([]);
  const [detectedVideoCoords, setDetectedVideoCoords] = useState<string | null>(null);
  const [isLocatingNearMe, setIsLocatingNearMe] = useState(false);
  const [nearMeNote, setNearMeNote] = useState<string | null>(null);
  const [showOptionalDetails, setShowOptionalDetails] = useState<boolean>(
    () => Boolean(filmer || shoes || camera),
  );
  const [isVideoUploading, setIsVideoUploading] = useState(false);
  const [queuedAutoSubmit, setQueuedAutoSubmit] = useState(false);
  const [copiedFallback, setCopiedFallback] = useState(false);

  const todayIso = useMemo(() => formatLocalIsoDate(), []);
  const yesterdayIso = useMemo(() => formatLocalYesterdayIsoDate(), []);

  // Auto-fire queued submission as soon as background upload finishes
  useEffect(() => {
    if (queuedAutoSubmit && !isVideoUploading && videoUrl.trim()) {
      setQueuedAutoSubmit(false);
      void onSubmit();
    }
  }, [queuedAutoSubmit, isVideoUploading, videoUrl, onSubmit]);

  const handleVideoMetaDetected = (meta: VideoMetaDetected) => {
    if (meta.recordedDate && (!runDate || runDate === todayIso)) {
      onRunDateChange(meta.recordedDate);
    }
    if (meta.coords) {
      const formatted = `${meta.coords.lat.toFixed(6)}, ${meta.coords.lng.toFixed(6)}`;
      setDetectedVideoCoords(formatted);
      const matches = findNearbyCourses(
        meta.coords.lat,
        meta.coords.lng,
        masterCourseList,
        200,
        4,
      );
      if (matches.length > 0) {
        setNearbySuggestions(matches);
        if (!selectedCourseName && matches[0].distanceMeters <= 60) {
          onSelectCourse(
            matches[0].course.name,
            formatLocation(matches[0].course) || undefined,
          );
        }
      }
    }
  };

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
        setNearbySuggestions(matches);
        if (matches.length === 0) {
          setNearMeNote("No existing ASR courses within 2.5 km — set a new course!");
        }
      },
      () => {
        setIsLocatingNearMe(false);
        setNearMeNote("Could not read GPS location. Search by course or city.");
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

  const projectedRunPreview = useMemo(() => {
    if (!matchedCourseData?.name || !parsedTime.ok) return null;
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

    return {
      projectedLq,
      beatsCr,
      tiesCr,
      projectedRank,
      divisionLabel: division === "F" ? "Women's All-Time" : "Men's All-Time",
    };
  }, [matchedCourseData, parsedTime, division, courseRecords_F_AT, courseRecords_M_AT]);

  const skoolAuditUrl = useMemo(() => forwardStoredUtms(CONFIG.LINKS.SKOOL_AUDIT), []);

  const handleCopyFallbackTemplate = async () => {
    const text = buildAuditPostTemplate({
      athleteName: playerName.trim() || undefined,
      courseName: selectedCourseName || undefined,
      location: selectedCourseLocation || undefined,
      runTimeSec: parsedTime.ok ? parsedTime.seconds : undefined,
      division,
      videoUrl: videoUrl.trim() || undefined,
    });
    const ok = await copyTextWithFallback(text);
    if (ok) {
      setCopiedFallback(true);
      window.setTimeout(() => setCopiedFallback(false), 2000);
    }
  };

  const canQueueWhileUploading =
    isVideoUploading &&
    Boolean(selectedCourseName.trim()) &&
    parsedTime.ok &&
    Boolean(playerName.trim());

  const handlePrimarySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isVideoUploading) {
      if (canQueueWhileUploading) {
        setQueuedAutoSubmit((v) => !v);
      }
      return;
    }
    void onSubmit();
  };

  return (
    <form onSubmit={handlePrimarySubmit} className="space-y-3.5" noValidate>
      {/* 1. Video Proof First */}
      <VideoProofField
        id="asr-submit-run-video"
        label="1. Run Video Proof"
        urlValue={videoUrl}
        onUrlChange={onVideoUrlChange}
        startAtText={startAtText}
        onStartAtChange={onStartAtChange}
        capabilities={capabilities}
        capabilitiesLoading={capabilitiesLoading}
        uploadedClipMeta={uploadedClipMeta}
        onUploadedClipMetaChange={onUploadedClipMetaChange}
        onVideoMetaDetected={handleVideoMetaDetected}
        onUploadingChange={(u) => {
          setIsVideoUploading(u);
          if (!u && !videoUrl.trim()) {
            setQueuedAutoSubmit(false);
          }
        }}
        onPreviewVideo={onPreviewVideo}
        courseContext={selectedCourseName}
        playerContext={playerName}
        initialFile={initialVideoFile}
        onInitialFileConsumed={onInitialVideoFileConsumed}
        isDark={isDark}
        inputCls={inputCls}
        labelCls={labelCls}
        bodyTextCls={bodyTextCls}
      />

      {!hasLabDraft && (
        <button
          type="button"
          onClick={onOpenVideoLab}
          className={cn(
            "w-full min-h-[42px] px-3 rounded-xl border font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-between gap-2 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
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

      {/* 2. Target Course Selector */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className={labelCls}>2. Course</span>
          {!selectedCourseName && (
            <button
              type="button"
              onClick={handleFindCoursesNearMe}
              disabled={isLocatingNearMe}
              className="min-h-[34px] px-1 text-[11px] font-mono font-bold uppercase tracking-wider text-orange-500 hover:underline inline-flex items-center gap-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded"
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
              "rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2",
              isDark
                ? "bg-orange-500/10 border-orange-500/30"
                : "bg-orange-50 border-orange-200",
            )}
          >
            <div className="min-w-0">
              <div className="font-display text-sm font-black uppercase tracking-tight truncate">
                {selectedCourseName}
              </div>
              {selectedCourseLocation && (
                <div className="mt-0.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider opacity-70 truncate">
                  <MapPin size={10} className="shrink-0 text-orange-500" />
                  <span className="truncate">{selectedCourseLocation}</span>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                onClearCourse();
                setCourseQuery("");
              }}
              aria-label="Change selected course"
              className={cn(
                "min-w-[40px] min-h-[40px] -mr-1 rounded-lg flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                isDark
                  ? "text-zinc-400 hover:text-white hover:bg-white/10"
                  : "text-zinc-500 hover:text-zinc-900 hover:bg-black/5",
              )}
            >
              <X size={15} />
            </button>
          </div>
        ) : (
          <div className="space-y-1.5">
            <ASRSearchInput
              value={courseQuery}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                setCourseQuery(e.target.value)
              }
              placeholder="Search course name or city..."
              ariaLabel="Search ASR courses"
              theme={theme}
            />

            {nearbySuggestions.length > 0 && !courseQuery.trim() && (
              <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                {nearbySuggestions.map((m) => (
                  <button
                    key={m.course.name}
                    type="button"
                    onClick={() =>
                      onSelectCourse(
                        m.course.name,
                        formatLocation(m.course) || undefined,
                      )
                    }
                    className={cn(
                      "min-h-[38px] px-2.5 rounded-lg border font-mono text-[11px] font-bold uppercase tracking-tight inline-flex items-center gap-1.5 cursor-pointer transition-colors",
                      isDark
                        ? "bg-zinc-900 border-white/12 text-zinc-100 hover:border-orange-500/50"
                        : "bg-zinc-100 border-black/12 text-zinc-900 hover:border-orange-500/50",
                    )}
                  >
                    <MapPin size={11} className="text-orange-500 shrink-0" />
                    <span className="truncate max-w-[180px]">{m.course.name}</span>
                    <span className="opacity-60 tabular-nums">
                      {m.distanceMeters >= 1000
                        ? `${(m.distanceMeters / 1000).toFixed(1)}km`
                        : `${m.distanceMeters}m`}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {nearMeNote && (
              <p className={cn("text-[11px] px-0.5", bodyTextCls)}>{nearMeNote}</p>
            )}

            {matchingCourses.length > 0 && (
              <div
                className={cn(
                  "rounded-xl border overflow-hidden divide-y",
                  isDark
                    ? "bg-zinc-950/90 border-white/[0.1] divide-white/[0.06]"
                    : "bg-white border-black/[0.1] divide-black/[0.06]",
                )}
              >
                {matchingCourses.map((c) => {
                  const loc = formatLocation(c);
                  return (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() => {
                        onSelectCourse(c.name, loc || undefined);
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
              <div className="px-1 flex items-center justify-between gap-2 text-xs">
                <span className="opacity-70 truncate">
                  No existing match for &ldquo;{courseQuery.trim()}&rdquo;.
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onSwitchToNewCourse(
                      courseQuery.trim(),
                      detectedVideoCoords || undefined,
                    )
                  }
                  className="min-h-[38px] px-2 shrink-0 font-mono text-[11px] font-black uppercase tracking-wider text-orange-500 hover:underline cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded"
                >
                  Set New Course →
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3. Exact Run Time (0.00s) + Live Projected LQ */}
      <div className="space-y-1.5">
        <label htmlFor="asr-submit-run-time" className={labelCls}>
          3. Run Time (Seconds)
        </label>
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
            placeholder="e.g. 14.20"
            aria-label="Run time in seconds"
            className={cn(inputCls, "font-mono font-bold pr-12 tabular-nums")}
          />
          <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-xs font-black uppercase opacity-50">
            SEC
          </span>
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
      </div>

      {/* 4. Athlete Name & Division */}
      <div className="space-y-1.5">
        <label htmlFor="asr-submit-athlete-name" className={labelCls}>
          4. Athlete &amp; Division
        </label>
        <div className="flex items-center gap-2">
          <PersonAutocompleteInput
            id="asr-submit-athlete-name"
            value={playerName}
            onChange={onPlayerNameChange}
            onSelectPerson={(person) => {
              if (person.gender === "M" || person.gender === "F") {
                onDivisionChange(person.gender);
              }
            }}
            people={personSuggestions}
            placeholder="Athlete name"
            ariaLabel="Athlete name"
            isDark={isDark}
            inputCls={inputCls}
            className="flex-1 min-w-0"
          />
          <InspectorSegmentedControl<"M" | "F">
            ariaLabel="Division"
            roleVariant="tablist"
            theme={theme}
            value={division}
            onChange={onDivisionChange}
            className="shrink-0"
            options={[
              { value: "M", label: "MEN" },
              { value: "F", label: "WOMEN" },
            ]}
          />
        </div>
      </div>

      {/* 5. Collapsible Date & Credits */}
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
          onClick={() => setShowOptionalDetails((v) => !v)}
          className="w-full min-h-[38px] flex items-center justify-between gap-2 text-left cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded"
        >
          <span className="font-mono text-[11px] font-bold uppercase tracking-wider opacity-85">
            Date, Filmer &amp; Gear{" "}
            <span className="opacity-60 font-normal">({runDate || todayIso})</span>
          </span>
          <ChevronDown
            size={15}
            className={cn(
              "opacity-70 transition-transform",
              showOptionalDetails && "rotate-180",
            )}
          />
        </button>

        {showOptionalDetails && (
          <div className="pt-2.5 pb-1 space-y-2.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => onRunDateChange(todayIso)}
                className={cn(
                  "min-h-[38px] px-3 rounded-lg border font-mono text-[11px] font-black uppercase cursor-pointer",
                  runDate === todayIso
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
                onClick={() => onRunDateChange(yesterdayIso)}
                className={cn(
                  "min-h-[38px] px-3 rounded-lg border font-mono text-[11px] font-black uppercase cursor-pointer",
                  runDate === yesterdayIso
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
                value={runDate}
                max={todayIso}
                onChange={(e) => onRunDateChange(e.target.value)}
                aria-label="Run date"
                className={cn(inputCls, "flex-1 min-w-[140px] font-mono")}
              />
            </div>

            <PersonAutocompleteInput
              id="asr-submit-run-filmer"
              value={filmer}
              onChange={onFilmerChange}
              people={personSuggestions}
              placeholder="Filmer (optional — elevate the camera crew)"
              ariaLabel="Filmer name"
              isDark={isDark}
              inputCls={inputCls}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={shoes}
                onChange={(e) => onShoesChange(e.target.value)}
                placeholder="Shoes (optional)"
                aria-label="Shoes worn"
                className={inputCls}
              />
              <input
                type="text"
                value={camera}
                onChange={(e) => onCameraChange(e.target.value)}
                placeholder="Camera (optional)"
                aria-label="Camera used"
                className={inputCls}
              />
            </div>
          </div>
        )}
      </div>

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

      {/* Primary Submit / Queue Auto-Submit CTA */}
      <button
        type="submit"
        disabled={isSubmitting || (isVideoUploading && !canQueueWhileUploading)}
        className={cn(
          "w-full min-h-[48px] px-4 rounded-xl font-mono text-xs sm:text-sm font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:opacity-55 disabled:cursor-not-allowed",
          queuedAutoSubmit
            ? "bg-emerald-600 hover:bg-emerald-500 text-white"
            : "bg-orange-600 hover:bg-orange-500 text-white",
        )}
      >
        {isSubmitting ? (
          <>
            <Loader2 size={16} className="animate-spin" />
            <span>Submitting Run...</span>
          </>
        ) : isVideoUploading ? (
          queuedAutoSubmit ? (
            <>
              <Loader2 size={15} className="animate-spin" />
              <span>Auto-Submit Queued (Tap to Cancel)</span>
            </>
          ) : canQueueWhileUploading ? (
            <span>Queue Auto-Submit When Upload Finishes →</span>
          ) : (
            <>
              <Loader2 size={15} className="animate-spin" />
              <span>Finish Form While Clip Uploads...</span>
            </>
          )
        ) : (
          <span>Submit Run For Audit →</span>
        )}
      </button>
    </form>
  );
}
