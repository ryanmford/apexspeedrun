import { useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  UploadCloud,
  Eye,
  Network,
  ExternalLink,
  Copy,
  Check,
  MapPin,
  X,
} from "lucide-react";
import { useAppStore } from "../../store/useAppStore";
import { useDataStore } from "../../store/useDataStore";
import { ThemeContext } from "../../theme-context";
import {
  CONFIG,
  cn,
  copyTextWithFallback,
  buildAuditPostTemplate,
  formatLocation,
  forwardStoredUtms,
  normalizeForSearch,
  rankSearchMatch,
} from "../../lib/asr-utils";
import { ASRModalShell } from "./ASRModalShell";
import { ASRSearchInput } from "./ASRSearchInput";
import type { CourseData } from "../../types";

export function ASRSubmitModal() {
  const isOpen = useAppStore((s) => s.isSubmitModalOpen);
  const setIsOpen = useAppStore((s) => s.setIsSubmitModalOpen);
  const submitDraft = useAppStore((s) => s.submitDraft);
  const submitContext = useAppStore((s) => s.submitContext);
  const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);
  const atMet = useDataStore((s) => s.atMet);
  const masterCourseList = useDataStore((s) => s.masterCourseList);
  const theme = (useContext(ThemeContext) || "dark") as "light" | "dark";
  const isDark = theme === "dark";
  const [copiedTemplate, setCopiedTemplate] = useState(false);
  const [courseQuery, setCourseQuery] = useState("");
  const [pickedCourse, setPickedCourse] = useState<{
    name: string;
    location?: string;
  } | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setCourseQuery("");
      setPickedCourse(null);
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const bodyTextCls = isDark ? "text-zinc-400" : "text-zinc-600";

  const pinnedAthleteName = useMemo(() => {
    if (!pinnedPlayerKey) return undefined;
    return atMet?.[pinnedPlayerKey]?.name || pinnedPlayerKey;
  }, [pinnedPlayerKey, atMet]);

  const contextCourseName =
    submitDraft?.courseName?.trim() || submitContext?.courseName?.trim() || undefined;
  const contextLocation =
    submitDraft?.location?.trim() || submitContext?.location?.trim() || undefined;

  const resolvedCourseName = contextCourseName || pickedCourse?.name;
  const resolvedLocation = contextLocation || pickedCourse?.location;

  const matchingCourses = useMemo<CourseData[]>(() => {
    if (contextCourseName || pickedCourse) return [];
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
  }, [contextCourseName, pickedCourse, courseQuery, masterCourseList]);

  const auditTemplateText = useMemo(
    () =>
      buildAuditPostTemplate({
        athleteName: pinnedAthleteName,
        courseName: resolvedCourseName,
        location: resolvedLocation,
        runTimeSec: submitDraft?.runTimeSec,
        filename: submitDraft?.filename,
        fps: submitDraft?.fps,
        checkpointCount: submitDraft?.checkpointCount,
      }),
    [
      pinnedAthleteName,
      resolvedCourseName,
      resolvedLocation,
      submitDraft?.runTimeSec,
      submitDraft?.filename,
      submitDraft?.fps,
      submitDraft?.checkpointCount,
    ],
  );

  const skoolAuditUrl = useMemo(
    () => forwardStoredUtms(CONFIG.LINKS.SKOOL_AUDIT),
    [],
  );

  const handleCopyTemplate = async () => {
    const ok = await copyTextWithFallback(auditTemplateText);
    if (ok) {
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

  return (
    <ASRModalShell
      isOpen={isOpen}
      onClose={() => setIsOpen(false)}
      title={resolvedCourseName ? `Verify Run — ${resolvedCourseName}` : "Verify Your Run"}
      subtitle="You against the clock. Raw video audited in public."
      theme={theme}
      maxWidthClass="max-w-md"
    >
      <div className="p-4 sm:p-5 space-y-4">
        {resolvedCourseName ? (
          <div
            className={cn(
              "rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-2",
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
                <div className="mt-0.5 flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider opacity-65 truncate">
                  <MapPin size={11} className="shrink-0" />
                  <span className="truncate">{resolvedLocation}</span>
                </div>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {typeof submitDraft?.runTimeSec === "number" && (
                <span className="font-mono text-sm font-black tabular-nums text-emerald-500">
                  {submitDraft.runTimeSec.toFixed(2)}s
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
                placeholder="Pick a course to prefill template..."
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
                <p className="px-1 text-[11px] opacity-60">
                  No matching courses — you can still enter a new course name in your audit post.
                </p>
              )}
            </div>
          )
        )}

        <div
          className={cn(
            "rounded-xl border p-3.5 space-y-2.5",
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
            <span
              className={cn(
                "text-[10px] font-black uppercase tracking-widest",
                submitDraft ? "text-emerald-500" : "text-orange-500",
              )}
            >
              {submitDraft ? "ANNOTATOR AUDIT TEMPLATE" : "SKOOL AUDIT POST TEMPLATE"}
            </span>
            {typeof submitDraft?.runTimeSec === "number" && !resolvedCourseName && (
              <span className="font-mono text-xs font-black tabular-nums text-emerald-500">
                {submitDraft.runTimeSec.toFixed(2)}s
              </span>
            )}
          </div>
          <pre className="font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words opacity-85 m-0">
            {auditTemplateText}
          </pre>
          <button
            type="button"
            onClick={handleCopyTemplate}
            className={cn(
              "w-full flex items-center justify-center gap-2 min-h-[44px] rounded-xl border font-mono text-[10px] font-black uppercase tracking-widest transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
              isDark
                ? "bg-zinc-950 border-white/[0.12] text-white hover:bg-zinc-800"
                : "bg-white border-black/[0.12] text-zinc-900 hover:bg-zinc-100",
            )}
          >
            {copiedTemplate ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
            <span>{copiedTemplate ? "TEMPLATE COPIED" : "COPY AUDIT TEMPLATE"}</span>
          </button>
        </div>
        <div className="space-y-3.5">
          {/* Step 1 */}
          <div className="flex gap-3 items-start">
            <div
              className={cn(
                "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                isDark
                  ? "bg-orange-500/15 text-orange-400"
                  : "bg-orange-500/10 text-orange-600",
              )}
            >
              <Eye size={15} />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-xs font-black uppercase tracking-wide">
                1. Film Clean Proof
              </h3>
              <p className={cn("mt-0.5 text-[13px] leading-snug", bodyTextCls)}>
                Raw, uncut video (4K, 24–60fps preferred). Keep start/stop
                touches and every mid-course checkpoint clearly in frame.
              </p>
            </div>
          </div>

          {/* Step 2 */}
          <div className="flex gap-3 items-start">
            <div
              className={cn(
                "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                isDark
                  ? "bg-amber-500/15 text-amber-400"
                  : "bg-amber-500/10 text-amber-600",
              )}
            >
              <UploadCloud size={15} />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-xs font-black uppercase tracking-wide">
                2. Upload Raw Video
              </h3>
              <p className={cn("mt-0.5 text-[13px] leading-snug", bodyTextCls)}>
                Drop your uncut clip in the public{" "}
                <a
                  href={CONFIG.LINKS.DRIVE_UPLOAD}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-orange-500 hover:text-orange-400 hover:underline focus-visible:underline outline-none"
                >
                  Apex Speed Run Google Drive
                </a>
                .
              </p>
            </div>
          </div>

          {/* Step 3 */}
          <div className="flex gap-3 items-start">
            <div
              className={cn(
                "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                isDark
                  ? "bg-emerald-500/15 text-emerald-400"
                  : "bg-emerald-500/10 text-emerald-600",
              )}
            >
              <Network size={15} />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-xs font-black uppercase tracking-wide">
                3. Post For Audit
              </h3>
              <p className={cn("mt-0.5 text-[13px] leading-snug", bodyTextCls)}>
                Share your run time and video link in the{" "}
                <a
                  href={skoolAuditUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-orange-500 hover:text-orange-400 hover:underline focus-visible:underline outline-none"
                >
                  Apex Skool
                </a>{" "}
                audit thread to land on the leaderboard.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <a
            href={CONFIG.LINKS.DRIVE_UPLOAD}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              "min-h-[44px] flex w-full items-center justify-center gap-2 rounded-xl border px-3.5 py-2.5 font-mono text-[11px] font-black uppercase tracking-wider transition-colors active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
              isDark
                ? "bg-zinc-900 border-white/[0.08] text-zinc-100 hover:bg-zinc-800"
                : "bg-zinc-100 border-black/[0.08] text-zinc-900 hover:bg-zinc-200",
            )}
          >
            <UploadCloud size={14} />
            <span>Open Google Drive</span>
          </a>
          <a
            href={skoolAuditUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              void handleCopyTemplate();
            }}
            className="min-h-[44px] flex w-full items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 bg-orange-600 hover:bg-orange-500 text-white font-mono text-[11px] font-black uppercase tracking-wider transition-colors active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
          >
            <span>Copy &amp; Open Skool</span>
            <ExternalLink size={14} />
          </a>
        </div>
      </div>
    </ASRModalShell>
  );
}
