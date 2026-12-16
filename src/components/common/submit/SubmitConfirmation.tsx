import { useMemo, useState } from "react";
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Play,
  Plus,
} from "lucide-react";
import {
  CONFIG,
  buildAuditPostTemplate,
  buildCourseSetAuditTemplate,
  cn,
  copyTextWithFallback,
  forwardStoredUtms,
} from "../../../lib/asr-utils";
import type { LocalSubmissionReceipt } from "../../../lib/submission-utils";

export interface SubmitConfirmationProps {
  receipt: LocalSubmissionReceipt;
  canOpenCourse?: boolean;
  onOpenCourse?: (courseName: string) => void;
  isDark: boolean;
  bodyTextCls: string;
  onPreviewVideo: (url: string, title?: string) => void;
  onSubmitAnother: () => void;
  onClose: () => void;
}

export function SubmitConfirmation({
  receipt,
  canOpenCourse = false,
  onOpenCourse,
  isDark,
  bodyTextCls,
  onPreviewVideo,
  onSubmitAnother,
  onClose,
}: SubmitConfirmationProps) {
  const [copiedId, setCopiedId] = useState(false);
  const [copiedSkool, setCopiedSkool] = useState(false);

  const isCourse = receipt.kind === "course";
  const isDemoCourse = isCourse && receipt.courseRunMode === "demo";
  const hasTime =
    typeof receipt.runTimeSec === "number" &&
    Number.isFinite(receipt.runTimeSec) &&
    receipt.runTimeSec > 0;

  const skoolAuditUrl = useMemo(
    () => forwardStoredUtms(CONFIG.LINKS.SKOOL_AUDIT),
    [],
  );

  const handleCopyId = async () => {
    const ok = await copyTextWithFallback(receipt.runId);
    if (ok) {
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    }
  };

  const handleCopySkoolPost = async () => {
    const location = [receipt.city, receipt.stateProv, receipt.country]
      .filter(Boolean)
      .join(", ");
    const text = isCourse
      ? buildCourseSetAuditTemplate({
          setterName: receipt.leadSetters || receipt.playerName,
          courseName: receipt.courseName,
          location: location || undefined,
          coordinates: receipt.coordinates,
          lengthMeters: receipt.lengthM,
          elevationMeters: receipt.elevationM,
        })
      : buildAuditPostTemplate({
          athleteName: receipt.playerName,
          courseName: receipt.courseName,
          location: location || undefined,
          runTimeSec: hasTime ? (receipt.runTimeSec as number) : undefined,
          division: receipt.division,
          videoUrl: receipt.videoUrl || undefined,
        });
    const ok = await copyTextWithFallback(text);
    if (ok) {
      setCopiedSkool(true);
      window.setTimeout(() => setCopiedSkool(false), 2000);
    }
  };

  return (
    <div className="space-y-3">
      <div
        className={cn(
          "rounded-2xl border p-4 space-y-3",
          isDark
            ? "bg-emerald-500/[0.08] border-emerald-500/30"
            : "bg-emerald-50 border-emerald-200",
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 flex items-center justify-center shrink-0">
              <CheckCircle2 size={20} />
            </div>
            <div className="min-w-0">
              <div className="font-display text-base font-black uppercase tracking-tight">
                {isCourse
                  ? isDemoCourse
                    ? "Walkthrough Demo Queued"
                    : "Course & 1st Run Queued"
                  : "Run Queued For Audit"}
              </div>
              <div className={cn("text-xs", bodyTextCls)}>
                Saved to the ASR master ledger as pending.
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleCopyId()}
            aria-label="Copy submission ID"
            className={cn(
              "shrink-0 min-h-[40px] px-2.5 rounded-lg border font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
              isDark
                ? "bg-zinc-950 border-white/15 text-zinc-100 hover:bg-zinc-900"
                : "bg-white border-black/15 text-zinc-900 hover:bg-zinc-100",
            )}
          >
            {copiedId ? (
              <Check size={12} className="text-emerald-500" />
            ) : (
              <Copy size={12} className="opacity-70" />
            )}
            <span>{receipt.runId}</span>
          </button>
        </div>

        <div
          className={cn(
            "rounded-xl border p-3 space-y-2",
            isDark
              ? "bg-zinc-950/75 border-white/[0.08]"
              : "bg-white border-black/[0.08]",
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-sm font-black uppercase tracking-tight truncate">
              {receipt.courseName}
            </span>
            {isDemoCourse ? (
              <span className="font-mono text-[11px] font-black uppercase tracking-wider text-orange-500 shrink-0 tabular-nums">
                WALKTHROUGH{hasTime ? ` · ${receipt.runTimeSec!.toFixed(2)}` : " · UNRUN"}
              </span>
            ) : hasTime ? (
              <span className="font-mono text-sm font-black tabular-nums text-emerald-500 shrink-0">
                {receipt.runTimeSec!.toFixed(2)}
              </span>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-2 text-xs">
            <span className={cn("truncate font-semibold", bodyTextCls)}>
              {receipt.playerName}
              {!isDemoCourse
                ? ` · ${receipt.division === "F" ? "Women" : "Men"}`
                : " · Lead Setter"}
            </span>
            <span className="font-mono text-[11px] opacity-65 shrink-0 tabular-nums">
              {receipt.date}
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
            {receipt.videoUrl && (
              <button
                type="button"
                onClick={() =>
                  onPreviewVideo(
                    receipt.videoUrl,
                    `${receipt.courseName} · ${receipt.playerName}`,
                  )
                }
                className={cn(
                  "min-h-[40px] px-2.5 rounded-lg border font-mono text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isDark
                    ? "bg-zinc-900 border-white/12 text-zinc-200 hover:bg-zinc-800"
                    : "bg-zinc-100 border-black/12 text-zinc-800 hover:bg-zinc-200",
                )}
              >
                <Play size={11} className="text-orange-500" />
                <span>Preview Clip</span>
              </button>
            )}

            {canOpenCourse && onOpenCourse && (
              <button
                type="button"
                onClick={() => onOpenCourse(receipt.courseName)}
                className={cn(
                  "min-h-[40px] px-2.5 rounded-lg border font-mono text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isDark
                    ? "bg-zinc-900 border-white/12 text-zinc-200 hover:bg-zinc-800"
                    : "bg-zinc-100 border-black/12 text-zinc-800 hover:bg-zinc-200",
                )}
              >
                <span>View Course</span>
                <ArrowUpRight size={12} className="text-orange-500" />
              </button>
            )}
          </div>
        </div>

        {/* Community Audit Flywheel Actions */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void handleCopySkoolPost()}
            className={cn(
              "min-h-[44px] px-2.5 rounded-xl border font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
              isDark
                ? "bg-zinc-950 border-white/12 text-zinc-100 hover:bg-zinc-900"
                : "bg-white border-black/12 text-zinc-900 hover:bg-zinc-100",
            )}
          >
            {copiedSkool ? (
              <Check size={13} className="text-emerald-500 shrink-0" />
            ) : (
              <Copy size={13} className="opacity-75 shrink-0" />
            )}
            <span className="truncate">
              {copiedSkool ? "Copied Post" : "Copy Skool Post"}
            </span>
          </button>

          <a
            href={skoolAuditUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => void handleCopySkoolPost()}
            className={cn(
              "min-h-[44px] px-2.5 rounded-xl border font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
              isDark
                ? "bg-zinc-950 border-white/12 text-orange-400 hover:bg-zinc-900"
                : "bg-white border-black/12 text-orange-600 hover:bg-zinc-100",
            )}
          >
            <span className="truncate">Audit Feed</span>
            <ExternalLink size={12} className="shrink-0" />
          </a>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <Clock size={13} className="text-amber-500 shrink-0" />
          <p className={cn("leading-snug", bodyTextCls)}>
            {isDemoCourse
              ? "Goes live as UNRUN once audited — zero LQ impact."
              : "Isolated from live leaderboards until audited. Track status on Home."}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onSubmitAnother}
          className={cn(
            "min-h-[46px] px-3 rounded-xl border font-mono text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
            isDark
              ? "bg-zinc-900 border-white/12 text-zinc-100 hover:bg-zinc-800"
              : "bg-zinc-100 border-black/12 text-zinc-900 hover:bg-zinc-200",
          )}
        >
          <Plus size={14} />
          <span>Submit Another</span>
        </button>

        <button
          type="button"
          onClick={onClose}
          className="min-h-[46px] px-3 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-mono text-xs font-black uppercase tracking-wider inline-flex items-center justify-center cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
        >
          Done
        </button>
      </div>
    </div>
  );
}
