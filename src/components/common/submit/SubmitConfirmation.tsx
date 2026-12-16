import { useState } from "react";
import { Check, CheckCircle2, Clock, Copy, Play, Plus } from "lucide-react";
import { cn, copyTextWithFallback } from "../../../lib/asr-utils";
import type { LocalSubmissionReceipt } from "../../../lib/submission-utils";

export interface SubmitConfirmationProps {
  receipt: LocalSubmissionReceipt;
  isDark: boolean;
  bodyTextCls: string;
  onPreviewVideo: (url: string, title?: string) => void;
  onSubmitAnother: () => void;
  onClose: () => void;
}

export function SubmitConfirmation({
  receipt,
  isDark,
  bodyTextCls,
  onPreviewVideo,
  onSubmitAnother,
  onClose,
}: SubmitConfirmationProps) {
  const [copiedId, setCopiedId] = useState(false);

  const handleCopyId = async () => {
    const ok = await copyTextWithFallback(receipt.runId);
    if (ok) {
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    }
  };

  const isCourse = receipt.kind === "course";
  const isDemoCourse = isCourse && receipt.courseRunMode === "demo";
  const hasTime =
    typeof receipt.runTimeSec === "number" &&
    Number.isFinite(receipt.runTimeSec) &&
    receipt.runTimeSec > 0;

  return (
    <div className="space-y-3.5">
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
                    ? "Course Demo Queued For Audit"
                    : "Course & 1st Run Queued"
                  : "Run Queued For Audit"}
              </div>
              <div className={cn("text-xs", bodyTextCls)}>
                Saved to the official ASR master ledger as pending (⏳).
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleCopyId()}
            aria-label="Copy submission ID"
            className={cn(
              "shrink-0 min-h-[38px] px-2.5 rounded-lg border font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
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
            "rounded-xl border p-3 space-y-1.5",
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
              <span className="font-mono text-[11px] font-black uppercase tracking-wider text-orange-500 shrink-0">
                UNOFFICIAL DEMO{hasTime ? ` · ${receipt.runTimeSec!.toFixed(2)}` : " · UNRUN"}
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
              {!isDemoCourse ? ` · ${receipt.division === "F" ? "Women" : "Men"}` : " · Lead Setter"}
            </span>
            <span className="font-mono text-[11px] opacity-65 shrink-0 tabular-nums">
              {receipt.date}
            </span>
          </div>

          {receipt.videoUrl && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() =>
                  onPreviewVideo(
                    receipt.videoUrl,
                    `${receipt.courseName} · ${receipt.playerName}`,
                  )
                }
                className={cn(
                  "min-h-[38px] px-3 rounded-lg border font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isDark
                    ? "bg-zinc-900 border-white/12 text-zinc-200 hover:bg-zinc-800"
                    : "bg-zinc-100 border-black/12 text-zinc-800 hover:bg-zinc-200",
                )}
              >
                <Play size={12} className="text-orange-500" />
                <span>Preview Submitted Clip</span>
              </button>
            </div>
          )}
        </div>

        <div className="flex items-start gap-2 text-xs">
          <Clock size={14} className="text-amber-500 shrink-0 mt-0.5" />
          <p className={cn("leading-snug", bodyTextCls)}>
            {isDemoCourse
              ? "Once audited, this course goes live on the global map as UNRUN with your walkthrough video attached. Your athlete LQ stays untouched."
              : "Pending times stay isolated from live leaderboards until audited. Track your status right from the Home screen."}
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
