import {
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Clock,
  Play,
  RotateCcw,
  Trash2,
  XCircle,
} from "lucide-react";
import { cn, normalizeName } from "../../../lib/asr-utils";
import {
  resolveReceiptStatus,
  type LocalSubmissionReceipt,
} from "../../../lib/submission-utils";
import type { CourseData, SubmissionStatusEntry } from "../../../types";

export interface SubmitReceiptsSectionProps {
  receipts: LocalSubmissionReceipt[];
  submissionStatuses?: Record<string, SubmissionStatusEntry>;
  courseRunsHistory?: Record<string, Array<{ pKey?: string; time?: number }>>;
  lbAT_Courses?: {
    M?: Record<string, Record<string, number>>;
    F?: Record<string, Record<string, number>>;
  };
  cMet?: Record<string, CourseData>;
  showReceipts: boolean;
  onToggleShow: () => void;
  fullPage?: boolean;
  onBackToForm?: () => void;
  onPreviewVideo: (url: string, title?: string) => void;
  onOpenCourse?: (courseName: string) => void;
  onEditRejected: (receipt: LocalSubmissionReceipt) => void;
  onRemoveReceipt: (runId: string) => void;
  isDark: boolean;
  bodyTextCls: string;
}

export function SubmitReceiptsSection({
  receipts,
  submissionStatuses,
  courseRunsHistory,
  lbAT_Courses,
  cMet,
  showReceipts,
  onToggleShow,
  fullPage = false,
  onBackToForm,
  onPreviewVideo,
  onOpenCourse,
  onEditRejected,
  onRemoveReceipt,
  isDark,
  bodyTextCls,
}: SubmitReceiptsSectionProps) {
  if (receipts.length === 0 && !fullPage) return null;

  const renderCards = () => {
    if (receipts.length === 0) {
      return (
        <p className={cn("text-xs py-4 text-center", bodyTextCls)}>
          No recent submissions saved on this device.
        </p>
      );
    }

    return (
      <div className="space-y-2">
        {receipts.map((r) => {
          const pre = resolveReceiptStatus(r, submissionStatuses, false);
          const cleanCourseName = (pre.courseName || r.courseName)
            .replace(/\s*\(PENDING\)\s*$/i, "")
            .trim();
          const upperC = cleanCourseName.toUpperCase();
          const pKey = normalizeName(r.playerName);
          const history = courseRunsHistory?.[upperC] || [];
          const lbM = lbAT_Courses?.M?.[upperC];
          const lbF = lbAT_Courses?.F?.[upperC];
          const verifiedByCatalog =
            r.kind === "course" && r.courseRunMode === "demo" && Boolean(cMet?.[upperC]);
          const verifiedByRecords =
            verifiedByCatalog ||
            history.some((h) => h.pKey === pKey) ||
            Boolean(lbM && lbM[pKey] !== undefined) ||
            Boolean(lbF && lbF[pKey] !== undefined);
          const status = resolveReceiptStatus(r, submissionStatuses, verifiedByRecords);
          const displayCourse = status.courseName || cleanCourseName;
          const displayTime =
            typeof status.timeSec === "number" && status.timeSec > 0
              ? status.timeSec
              : typeof r.runTimeSec === "number" && r.runTimeSec > 0
                ? r.runTimeSec
                : null;
          const isDemo = r.kind === "course" && r.courseRunMode === "demo";
          const courseExistsInDirectory = Boolean(cMet?.[upperC]);

          return (
            <div
              key={r.runId}
              className={cn(
                "rounded-xl border p-3 space-y-2",
                status.state === "rejected"
                  ? isDark
                    ? "bg-rose-500/[0.08] border-rose-500/30"
                    : "bg-rose-50 border-rose-200"
                  : status.state === "approved"
                    ? isDark
                      ? "bg-emerald-500/[0.07] border-emerald-500/25"
                      : "bg-emerald-50/70 border-emerald-200"
                    : isDark
                      ? "bg-zinc-900/80 border-white/[0.08]"
                      : "bg-zinc-50 border-black/[0.08]",
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-mono text-[10px] font-black uppercase tracking-wider opacity-65">
                      {r.runId}
                    </span>
                    <span aria-hidden="true" className="opacity-35">·</span>
                    {status.state === "approved" ? (
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] font-black uppercase tracking-wider text-emerald-500">
                        <CheckCircle2 size={12} />
                        <span>Verified Live</span>
                      </span>
                    ) : status.state === "rejected" ? (
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] font-black uppercase tracking-wider text-rose-500">
                        <XCircle size={12} />
                        <span>Needs Fix</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] font-black uppercase tracking-wider text-amber-500">
                        <Clock size={12} />
                        <span>Pending Audit</span>
                      </span>
                    )}
                    {r.kind === "course" && (
                      <span
                        className={cn(
                          "px-1.5 py-0.5 rounded font-mono text-[9px] font-black uppercase tracking-wider",
                          isDemo
                            ? "bg-orange-500/15 text-orange-500"
                            : "bg-emerald-500/15 text-emerald-500",
                        )}
                      >
                        {isDemo ? "UNOFFICIAL DEMO" : "OFFICIAL 1ST RUN"}
                      </span>
                    )}
                  </div>

                  <div className="font-display text-sm font-black uppercase tracking-tight truncate mt-0.5">
                    {displayCourse}
                  </div>
                  <div className={cn("text-[11px] truncate", bodyTextCls)}>
                    {r.playerName}
                    {!isDemo ? ` · ${r.division === "F" ? "Women" : "Men"}` : " · Setter"}
                    {` · ${r.date}`}
                  </div>
                </div>

                <div className="flex flex-col items-end gap-1 shrink-0">
                  {displayTime !== null ? (
                    <span className="font-mono text-sm font-black tabular-nums text-orange-500">
                      {displayTime.toFixed(2)}
                    </span>
                  ) : isDemo ? (
                    <span className="font-mono text-[10px] font-black uppercase tracking-wider text-orange-500">
                      UNRUN
                    </span>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => onRemoveReceipt(r.runId)}
                    aria-label={`Remove ${r.runId} from local history`}
                    className="min-w-[34px] min-h-[34px] -mr-1.5 rounded-lg flex items-center justify-center opacity-50 hover:opacity-100 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

              {status.note && (
                <div
                  className={cn(
                    "rounded-lg border px-2.5 py-1.5 text-xs leading-snug",
                    status.state === "rejected"
                      ? isDark
                        ? "bg-rose-950/50 border-rose-500/30 text-rose-200"
                        : "bg-white border-rose-200 text-rose-900"
                      : isDark
                        ? "bg-zinc-950/70 border-white/10 text-zinc-300"
                        : "bg-white border-black/10 text-zinc-700",
                  )}
                >
                  <span className="font-mono text-[10px] font-black uppercase tracking-wider opacity-75 mr-1.5">
                    Official Note:
                  </span>
                  <span>{status.note}</span>
                </div>
              )}

              <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                {r.videoUrl && (
                  <button
                    type="button"
                    onClick={() => onPreviewVideo(r.videoUrl, `${displayCourse} · ${r.playerName}`)}
                    className={cn(
                      "min-h-[38px] px-2.5 rounded-lg border font-mono text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                      isDark
                        ? "bg-zinc-950 border-white/12 text-zinc-200 hover:bg-zinc-800"
                        : "bg-white border-black/12 text-zinc-800 hover:bg-zinc-100",
                    )}
                  >
                    <Play size={11} className="text-orange-500" />
                    <span>Clip</span>
                  </button>
                )}

                {courseExistsInDirectory && onOpenCourse && (
                  <button
                    type="button"
                    onClick={() => onOpenCourse(displayCourse)}
                    className={cn(
                      "min-h-[38px] px-2.5 rounded-lg border font-mono text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                      isDark
                        ? "bg-zinc-950 border-white/12 text-zinc-200 hover:bg-zinc-800"
                        : "bg-white border-black/12 text-zinc-800 hover:bg-zinc-100",
                    )}
                  >
                    <span>Open Course</span>
                    <ArrowUpRight size={11} />
                  </button>
                )}

                {status.state === "rejected" && (
                  <button
                    type="button"
                    onClick={() => onEditRejected(r)}
                    className="min-h-[38px] px-3 rounded-lg bg-orange-600 hover:bg-orange-500 text-white font-mono text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                  >
                    <RotateCcw size={11} />
                    <span>Edit &amp; Resubmit</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  if (fullPage) {
    return (
      <div className="space-y-3">
        {renderCards()}
        {onBackToForm && (
          <button
            type="button"
            onClick={onBackToForm}
            className={cn(
              "w-full min-h-[44px] rounded-xl border font-mono text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
              isDark
                ? "bg-zinc-900 border-white/12 text-zinc-100 hover:bg-zinc-800"
                : "bg-zinc-100 border-black/12 text-zinc-900 hover:bg-zinc-200",
            )}
          >
            <ArrowLeft size={14} />
            <span>Submit Run or Course</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "pt-3 border-t",
        isDark ? "border-white/[0.08]" : "border-black/[0.08]",
      )}
    >
      <button
        type="button"
        onClick={onToggleShow}
        className="w-full min-h-[44px] flex items-center justify-between text-xs font-mono font-bold uppercase tracking-wider opacity-85 hover:opacity-100 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-lg px-1"
      >
        <span className="inline-flex items-center gap-1.5">
          <Clock size={14} className="text-orange-500" />
          <span>YOUR SUBMISSIONS ({receipts.length})</span>
        </span>
        <ChevronDown
          size={16}
          className={cn("transition-transform", showReceipts && "rotate-180")}
        />
      </button>
      {showReceipts && <div className="mt-2">{renderCards()}</div>}
    </div>
  );
}
