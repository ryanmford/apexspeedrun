import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  Film,
  Play,
  Plus,
  Share,
  X,
} from "lucide-react";
import {
  CONFIG,
  cn,
  copyTextWithFallback,
  createSlug,
  formatCourseDifficulty,
  forwardStoredUtms,
  trackEvent,
} from "../../../lib/asr-utils";
import { buildCourseChallengeUrl } from "../../../lib/challenge-link";
import { Z_LAYERS } from "../../../lib/z-layers";
import type { LocalSubmissionReceipt } from "../../../lib/submission-utils";

export interface ReceiptImpactPreview {
  placementLabel?: string | null;
  isRecord?: boolean;
  projectedLqFormatted?: string | null;
  fireEmojis?: string | null;
  coinDeltaFormatted?: string | null;
}

export interface SubmitConfirmationProps {
  receipt: LocalSubmissionReceipt;
  impactPreview?: ReceiptImpactPreview | null;
  localVideoFile?: File | null;
  onOpenInVideoLab?: (tool: "timer" | "checkpoints") => void;
  canOpenCourse?: boolean;
  onOpenCourse?: (courseName: string) => void;
  isDark: boolean;
  bodyTextCls: string;
  onPreviewVideo: (url: string, title?: string) => void;
  onSubmitAnother: () => void;
  onClose: () => void;
}

function buildSkoolReceiptUrl(isCourse: boolean): string {
  const base = forwardStoredUtms(CONFIG.SKOOL_LINK);
  try {
    const parsed = new URL(base);
    if (!parsed.searchParams.has("utm_source")) {
      parsed.searchParams.set("utm_source", "apexspeedrun");
    }
    parsed.searchParams.set("utm_medium", "submit_receipt");
    parsed.searchParams.set(
      "utm_campaign",
      isCourse ? "setter-community" : "parkour-skool",
    );
    return parsed.toString();
  } catch {
    return base;
  }
}

export function SubmitConfirmation({
  receipt,
  impactPreview = null,
  localVideoFile = null,
  onOpenInVideoLab,
  canOpenCourse = false,
  onOpenCourse,
  isDark,
  bodyTextCls,
  onPreviewVideo,
  onSubmitAnother,
  onClose,
}: SubmitConfirmationProps) {
  const [copiedId, setCopiedId] = useState(false);
  const [sharedStatus, setSharedStatus] = useState<"idle" | "copied" | "shared">(
    "idle",
  );
  const [localBlobUrl, setLocalBlobUrl] = useState<string | null>(null);
  const [showLocalPreview, setShowLocalPreview] = useState(false);

  // Instant 0ms local Blob playback so athletes never hit Google Drive's post-upload transcoding delay
  useEffect(() => {
    if (!localVideoFile) {
      setLocalBlobUrl(null);
      setShowLocalPreview(false);
      return;
    }
    const url = URL.createObjectURL(localVideoFile);
    setLocalBlobUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [localVideoFile]);

  const isCourse = receipt.kind === "course";
  const isDemoCourse = isCourse && receipt.courseRunMode === "demo";
  const hasTime =
    typeof receipt.runTimeSec === "number" &&
    Number.isFinite(receipt.runTimeSec) &&
    receipt.runTimeSec > 0;

  const cleanCourseName = useMemo(
    () => receipt.courseName.replace(/\s*\(PENDING\)\s*$/i, "").trim(),
    [receipt.courseName],
  );

  const heroAthleteName = useMemo(
    () =>
      (isDemoCourse
        ? receipt.leadSetters || receipt.playerName
        : receipt.playerName
      ).trim(),
    [isDemoCourse, receipt.leadSetters, receipt.playerName],
  );

  const formattedLocation = useMemo(
    () => [receipt.city, receipt.country].filter(Boolean).join(", "),
    [receipt.city, receipt.country],
  );

  const courseDnaSummary = useMemo(() => {
    if (!isCourse) return "";
    const parts: string[] = [];
    const formattedLvl = receipt.rating
      ? formatCourseDifficulty(receipt.rating, { compact: true }) || receipt.rating
      : "";
    if (formattedLvl) parts.push(formattedLvl);
    if (receipt.courseType) parts.push(receipt.courseType);
    if (receipt.startType) {
      parts.push(
        receipt.startType === "closed" ? "Closed Start" : "Open Start",
      );
    }
    if (receipt.lengthM) parts.push(`${receipt.lengthM}m`);
    if (receipt.elevationM) parts.push(`${receipt.elevationM}m elev`);
    return parts.join(" · ");
  }, [
    isCourse,
    receipt.courseType,
    receipt.elevationM,
    receipt.lengthM,
    receipt.rating,
    receipt.startType,
  ]);

  const secondaryCredits = useMemo(() => {
    const parts: string[] = [];
    if (
      isCourse &&
      !isDemoCourse &&
      receipt.leadSetters &&
      receipt.leadSetters.trim().toLowerCase() !==
        receipt.playerName.trim().toLowerCase()
    ) {
      parts.push(`Set: ${receipt.leadSetters}`);
    }
    if (isCourse && receipt.assistantSetters) {
      parts.push(`Asst: ${receipt.assistantSetters}`);
    }
    if (receipt.filmer) {
      parts.push(`Film: ${receipt.filmer}`);
    }
    return parts.join(" · ");
  }, [
    isCourse,
    isDemoCourse,
    receipt.assistantSetters,
    receipt.filmer,
    receipt.leadSetters,
    receipt.playerName,
  ]);

  const skoolCommunityUrl = useMemo(
    () => buildSkoolReceiptUrl(isCourse),
    [isCourse],
  );

  const handleCopyId = async () => {
    const ok = await copyTextWithFallback(receipt.runId);
    if (ok) {
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    }
  };

  const handleShareReceipt = async () => {
    const origin =
      typeof window !== "undefined" && window.location?.origin
        ? window.location.origin
        : "https://apexspeedrun.com";
    const slug = createSlug(cleanCourseName);

    let shareUrl: string;
    if (canOpenCourse && slug) {
      shareUrl =
        hasTime && !isDemoCourse && receipt.runTimeSec
          ? buildCourseChallengeUrl(origin, cleanCourseName, {
              challengerName: receipt.playerName,
              timeSec: receipt.runTimeSec,
              division: receipt.division === "F" ? "F" : "M",
            })
          : `${origin}/courses/${encodeURIComponent(slug)}`;
    } else {
      const mapParams = new URLSearchParams();
      if (receipt.city) mapParams.set("city", receipt.city);
      if (receipt.country) mapParams.set("country", receipt.country);
      const qs = mapParams.toString();
      shareUrl = qs ? `${origin}/map?${qs}` : `${origin}/map`;
    }

    const recordTag =
      !isCourse && impactPreview?.isRecord ? " (Projected CR)" : "";
    const locSuffix = formattedLocation ? ` (${formattedLocation})` : "";
    const pinSuffix =
      isCourse && !canOpenCourse && receipt.coordinates
        ? ` · 📍 ${receipt.coordinates}`
        : "";

    const shareText = isCourse
      ? hasTime && !isDemoCourse
        ? `${receipt.playerName} set ${cleanCourseName}${locSuffix} (${receipt.runTimeSec!.toFixed(2)}s 1st run)${pinSuffix} — APEX SPEED RUN`
        : `${receipt.leadSetters || receipt.playerName} put ${cleanCourseName}${locSuffix} on the map${pinSuffix} — APEX SPEED RUN`
      : hasTime
        ? `${receipt.playerName} clocked ${receipt.runTimeSec!.toFixed(2)}s${recordTag} on ${cleanCourseName} — APEX SPEED RUN`
        : `${receipt.playerName} logged a run on ${cleanCourseName} — APEX SPEED RUN`;

    if (
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function"
    ) {
      try {
        await navigator.share({
          title: `${cleanCourseName} — APEX SPEED RUN`,
          text: shareText,
          url: shareUrl,
        });
        setSharedStatus("shared");
        window.setTimeout(() => setSharedStatus("idle"), 2000);
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
      }
    }

    const ok = await copyTextWithFallback(`${shareText}\n${shareUrl}`);
    if (ok) {
      setSharedStatus("copied");
      window.setTimeout(() => setSharedStatus("idle"), 2000);
    }
  };

  const handlePreviewClip = () => {
    if (localBlobUrl) {
      setShowLocalPreview(true);
      return;
    }
    if (receipt.videoUrl) {
      onPreviewVideo(
        receipt.videoUrl,
        `${heroAthleteName} · ${cleanCourseName}`,
      );
    }
  };

  const secondaryChipCls = cn(
    "flex-1 min-h-[36px] px-2.5 py-1 rounded-lg border font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500 text-center leading-tight",
    isDark
      ? "bg-zinc-900/90 border-white/12 text-zinc-200 hover:bg-zinc-800"
      : "bg-zinc-100 border-black/12 text-zinc-800 hover:bg-zinc-200",
  );

  const divisionLabel = receipt.division === "F" ? "Women" : "Men";

  const localPreviewModal =
    showLocalPreview && localBlobUrl && typeof document !== "undefined"
      ? createPortal(
          <div
            className={cn(
              "fixed inset-0 flex items-center justify-center p-4 bg-black/85",
              Z_LAYERS.CONFIRM_OVERLAY,
            )}
            role="dialog"
            aria-modal="true"
            aria-label="Preview submitted video clip"
            onClick={() => setShowLocalPreview(false)}
          >
            <div
              className="relative w-full max-w-lg rounded-2xl overflow-hidden bg-zinc-950 border border-white/15 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-white/10">
                <span className="font-mono text-xs font-black uppercase tracking-wider text-zinc-200 break-words">
                  {heroAthleteName} · {cleanCourseName}
                </span>
                <button
                  type="button"
                  onClick={() => setShowLocalPreview(false)}
                  aria-label="Close video preview"
                  className="min-w-[40px] min-h-[40px] -mr-1.5 rounded-xl flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 shrink-0"
                >
                  <X size={16} />
                </button>
              </div>
              <video
                src={localBlobUrl}
                controls
                autoPlay
                playsInline
                className="w-full max-h-[70dvh] bg-black object-contain"
              />
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <div className="space-y-2.5">
      {localPreviewModal}

      {/* CARD 1: Official Receipt & Athlete-First Performance Card */}
      <div
        className={cn(
          "rounded-2xl border p-3 space-y-2.5",
          isDark
            ? "bg-emerald-500/[0.08] border-emerald-500/30"
            : "bg-emerald-50 border-emerald-200",
        )}
      >
        {/* Unified Verification Header + Master-Ledger Isolation Copy */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 flex items-center justify-center shrink-0">
                <CheckCircle2 size={15} />
              </div>
              <span className="font-display text-sm sm:text-base font-black uppercase tracking-tight leading-tight break-words">
                {isCourse
                  ? isDemoCourse
                    ? "Walkthrough Demo Pending"
                    : "Course & 1st Run Pending"
                  : "Pending Verification"}
              </span>
            </div>

            <button
              type="button"
              onClick={() => void handleCopyId()}
              aria-label="Copy submission ID"
              title="Copy submission ID"
              className={cn(
                "shrink-0 min-h-[32px] px-2.5 py-1 rounded-lg border font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                isDark
                  ? "bg-zinc-950 border-white/15 text-zinc-100 hover:bg-zinc-900"
                  : "bg-white border-black/15 text-zinc-900 hover:bg-zinc-100",
              )}
            >
              {copiedId ? (
                <Check size={12} className="text-emerald-500 shrink-0" />
              ) : (
                <Copy size={12} className="opacity-70 shrink-0" />
              )}
              <span>{copiedId ? "Copied" : receipt.runId}</span>
            </button>
          </div>

          <p className={cn("text-[11px] leading-snug break-words", bodyTextCls)}>
            {isDemoCourse
              ? "Saved to the ASR master ledger, goes live as UNRUN once verified (0.00 LQ impact). Track status on Home."
              : isCourse
                ? "Saved to the ASR master ledger, isolated from live leaderboards until verified. Track status on Home."
                : "Saved to the ASR master ledger, isolated from live leaderboards until verified. Track run status on Home."}
          </p>
        </div>

        {/* Sleek Athlete-First Performance Ticket */}
        <div
          className={cn(
            "rounded-xl border p-3 space-y-2.5",
            isDark
              ? "bg-zinc-950/95 border-white/[0.08]"
              : "bg-white border-black/[0.08]",
          )}
        >
          {/* Top Zone: Athlete Name + Performance Time & Projected Impact */}
          <div className="space-y-1">
            <div className="flex items-baseline justify-between gap-3 flex-wrap">
              <div className="font-display text-lg sm:text-xl font-black uppercase tracking-tight leading-tight break-words min-w-0">
                {heroAthleteName}
              </div>

              {isDemoCourse ? (
                <span className="font-mono text-xs font-black uppercase tracking-wider text-orange-400 shrink-0 tabular-nums">
                  {hasTime ? `DEMO · ${receipt.runTimeSec!.toFixed(2)}s` : "WALKTHROUGH"}
                </span>
              ) : hasTime ? (
                <div
                  className={cn(
                    "font-mono text-xl sm:text-2xl font-black tabular-nums leading-none shrink-0",
                    impactPreview?.isRecord ? "text-amber-400" : "text-emerald-400",
                  )}
                >
                  <span>{receipt.runTimeSec!.toFixed(2)}</span>
                  <span className="ml-1 text-[10px] font-bold uppercase opacity-60">
                    sec
                  </span>
                </div>
              ) : null}
            </div>

            {/* Clean Single-Line Typographic Performance Readout (Zero Pill Clutter) */}
            <div className="flex items-center gap-x-1.5 gap-y-0.5 flex-wrap font-mono text-[11px] font-bold uppercase tracking-wider tabular-nums leading-snug">
              {isCourse ? (
                isDemoCourse ? (
                  <>
                    <span className={bodyTextCls}>Lead Setter</span>
                    <span aria-hidden="true" className="opacity-35">
                      ·
                    </span>
                    <span className="text-orange-400 font-black">
                      Open For 1st CR
                    </span>
                  </>
                ) : (
                  <>
                    <span className={bodyTextCls}>{divisionLabel}</span>
                    <span aria-hidden="true" className="opacity-35">
                      ·
                    </span>
                    <span className="text-amber-400 font-black">1st Run CR</span>
                    <span aria-hidden="true" className="opacity-35">
                      ·
                    </span>
                    <span
                      className={cn(
                        "font-black",
                        isDark ? "text-zinc-100" : "text-zinc-900",
                      )}
                    >
                      100.00 LQ
                    </span>
                    {impactPreview?.fireEmojis && (
                      <>
                        <span aria-hidden="true" className="opacity-35">
                          ·
                        </span>
                        <span>{impactPreview.fireEmojis}</span>
                      </>
                    )}
                  </>
                )
              ) : (
                <>
                  <span className={bodyTextCls}>{divisionLabel}</span>
                  {impactPreview?.placementLabel && (
                    <>
                      <span aria-hidden="true" className="opacity-35">
                        ·
                      </span>
                      <span
                        className={cn(
                          "font-black",
                          impactPreview.isRecord
                            ? "text-amber-400"
                            : "text-emerald-400",
                        )}
                      >
                        {impactPreview.placementLabel}
                      </span>
                    </>
                  )}
                  {impactPreview?.projectedLqFormatted && (
                    <>
                      <span aria-hidden="true" className="opacity-35">
                        ·
                      </span>
                      <span
                        className={cn(
                          "font-black",
                          isDark ? "text-zinc-100" : "text-zinc-900",
                        )}
                      >
                        {impactPreview.projectedLqFormatted}
                      </span>
                    </>
                  )}
                  {impactPreview?.fireEmojis && (
                    <>
                      <span aria-hidden="true" className="opacity-35">
                        ·
                      </span>
                      <span>{impactPreview.fireEmojis}</span>
                    </>
                  )}
                  {impactPreview?.coinDeltaFormatted && (
                    <>
                      <span aria-hidden="true" className="opacity-35">
                        ·
                      </span>
                      <span
                        className={cn(
                          "font-black",
                          isDark ? "text-amber-300" : "text-amber-700",
                        )}
                      >
                        {impactPreview.coinDeltaFormatted}
                      </span>
                    </>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Secondary Context Row: Course, Location, DNA, Credits & Date */}
          <div
            className={cn(
              "pt-2 border-t flex items-baseline justify-between gap-2 flex-wrap text-xs",
              isDark ? "border-white/[0.07]" : "border-black/[0.07]",
            )}
          >
            <div className="min-w-0 leading-snug break-words">
              <span
                className={cn(
                  "font-display font-black uppercase tracking-tight",
                  isDark ? "text-zinc-200" : "text-zinc-800",
                )}
              >
                {cleanCourseName}
              </span>
              {formattedLocation && (
                <span className={bodyTextCls}>{` · ${formattedLocation}`}</span>
              )}
              {courseDnaSummary && (
                <span className={bodyTextCls}>{` · ${courseDnaSummary}`}</span>
              )}
              {secondaryCredits && (
                <span className={bodyTextCls}>{` · ${secondaryCredits}`}</span>
              )}
            </div>

            <span className="font-mono text-[11px] opacity-60 tabular-nums shrink-0">
              {receipt.date}
            </span>
          </div>

          {/* Actions Block */}
          <div className="space-y-1.5">
            {localVideoFile && onOpenInVideoLab && (
              <button
                type="button"
                onClick={() =>
                  onOpenInVideoLab(isCourse ? "checkpoints" : "timer")
                }
                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500 text-center leading-tight"
              >
                <Film size={13} className="shrink-0" />
                <span>
                  {isCourse
                    ? "Draw Checkpoints in Lab"
                    : "Export Timed Clip in Lab"}
                </span>
                <ArrowRight size={12} strokeWidth={2.5} className="shrink-0" />
              </button>
            )}

            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => void handleShareReceipt()}
                className={secondaryChipCls}
              >
                {sharedStatus !== "idle" ? (
                  <Check size={12} className="text-emerald-500 shrink-0" />
                ) : (
                  <Share size={12} className="text-orange-500 shrink-0" />
                )}
                <span>
                  {sharedStatus === "copied"
                    ? "Copied Link"
                    : sharedStatus === "shared"
                      ? "Shared"
                      : isCourse
                        ? "Share Course"
                        : "Share Run"}
                </span>
              </button>

              {(localBlobUrl || receipt.videoUrl) && (
                <button
                  type="button"
                  onClick={handlePreviewClip}
                  className={secondaryChipCls}
                >
                  <Play size={11} className="text-orange-500 shrink-0" />
                  <span>Preview Clip</span>
                </button>
              )}

              {canOpenCourse && onOpenCourse && (
                <button
                  type="button"
                  onClick={() => onOpenCourse(cleanCourseName)}
                  className={secondaryChipCls}
                >
                  <span>View Course</span>
                  <ArrowRight size={12} className="text-orange-500 shrink-0" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* CARD 2: Separate Condensed Apex Parkour Skool App Community Card */}
      <a
        href={skoolCommunityUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() =>
          trackEvent("outbound_click", {
            link_url: skoolCommunityUrl,
            link_type: "submit_receipt_skool_community",
          })
        }
        className={cn(
          "block rounded-xl border px-3 py-2 space-y-0.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
          isDark
            ? "bg-zinc-900/55 border-white/[0.08] hover:border-orange-500/45"
            : "bg-zinc-50 border-black/[0.08] hover:border-orange-500/45",
        )}
      >
        <div className="font-mono text-[11px] font-black uppercase tracking-wider text-orange-500 inline-flex items-center gap-1.5 leading-tight break-words">
          <span>JOIN APEX PARKOUR SKOOL APP</span>
          <ArrowUpRight size={12} className="shrink-0" />
        </div>
        <p className={cn("text-xs leading-snug break-words", bodyTextCls)}>
          ASR worldwide community forums, training programs, live calls, and more!
        </p>
      </a>

      {/* Bottom Primary Exit / Loop Controls */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onSubmitAnother}
          className={cn(
            "min-h-[42px] px-3 py-2 rounded-xl border font-mono text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500 text-center leading-tight",
            isDark
              ? "bg-zinc-900 border-white/12 text-zinc-100 hover:bg-zinc-800"
              : "bg-zinc-100 border-black/12 text-zinc-900 hover:bg-zinc-200",
          )}
        >
          <Plus size={14} className="shrink-0" />
          <span>Log Another</span>
        </button>

        <button
          type="button"
          onClick={onClose}
          className="min-h-[42px] px-3 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-mono text-xs font-black uppercase tracking-wider inline-flex items-center justify-center cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500 text-center leading-tight"
        >
          Done
        </button>
      </div>
    </div>
  );
}
