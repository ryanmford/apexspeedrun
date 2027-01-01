import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Clock,
  Eye,
  Play,
  X,
  XCircle,
} from "lucide-react";
import type { CourseData } from "../../../types";
import { useDataStore } from "../../../store/useDataStore";
import { useLocalReceiptsSummary } from "../../../hooks/useLocalReceiptsSummary";
import { prefetchCourseDetail } from "../../../hooks/useASRData";
import {
  cn,
  formatLocation,
  getCombinedFlags,
  getCourseRating,
  getCourseTierConfig,
  isSafeHttpUrl,
  normalizeName,
  recordDriveVideoAspect,
  resolveVideoThumbnailUrl,
} from "../../../lib/asr-utils";
import {
  matchesCourseReceipt,
  resolveReceiptStatus,
} from "../../../lib/submission-utils";
import {
  buildStreetViewPanoUrl,
  formatCourseMicroSpecs,
} from "./map-utils";

export type MapPreviewCourseItem = CourseData & {
  parsedCoords?: [number, number];
  distanceKm?: number;
};

export interface MobilePinPreviewCardProps {
  course: MapPreviewCourseItem;
  isDesktop: boolean;
  snap: number;
  theme: "light" | "dark";
  runKey: string;
  queuedCourses: string[];
  onToggleQueueCourse: (courseName: string) => boolean;
  onPlayVideo: (url: string, title: string) => void;
  onOpenCourse: (course: MapPreviewCourseItem) => void;
  onOpenReceipts: () => void;
  onClose: () => void;
}

export const MobilePinPreviewCard = React.memo(
  ({
    course,
    isDesktop,
    snap,
    theme,
    runKey,
    queuedCourses,
    onToggleQueueCourse,
    onPlayVideo,
    onOpenCourse,
    onOpenReceipts,
    onClose,
  }: MobilePinPreviewCardProps) => {
    const cMet = useDataStore((s) => s.cMet);
    const lbAT = useDataStore((s) => s.lbAT);
    const submissionStatuses = useDataStore((s) => s.submissionStatuses);
    const courseRunsHistory = useDataStore((s) => s.courseRunsHistory);
    const { receipts: localReceipts } = useLocalReceiptsSummary();

    const [previewCapNotice, setPreviewCapNotice] = useState(false);
    const [failedPreviewThumbs, setFailedPreviewThumbs] = useState<
      Record<string, boolean>
    >({});

    useEffect(() => {
      setPreviewCapNotice(false);
      if (course.name) {
        prefetchCourseDetail(course.name);
      }
    }, [course.name]);

    useEffect(() => {
      if (!previewCapNotice) return;
      const timer = window.setTimeout(() => setPreviewCapNotice(false), 2600);
      return () => window.clearTimeout(timer);
    }, [previewCapNotice]);

    const previewUpper = (course.name || "").toUpperCase();
    const isPreviewQueued = Boolean(
      previewUpper && queuedCourses.includes(previewUpper),
    );
    const previewMeta = cMet?.[previewUpper] || course;
    const rawPreviewVideo =
      previewMeta.demoVideo || course.demoVideo || course.videoUrl || "";
    const previewVideo = isSafeHttpUrl(rawPreviewVideo)
      ? rawPreviewVideo.trim()
      : "";
    const previewRuns = Number(
      (course as Record<string, unknown>)[runKey] ??
        course.totalAllTimeRuns ??
        course.totalRuns ??
        0,
    );
    const previewCrM = Number(
      previewMeta.allTimeMRecord || previewMeta.mRecord || 0,
    );
    const previewCrF = Number(
      previewMeta.allTimeFRecord || previewMeta.fRecord || 0,
    );
    const previewLoc = formatLocation(previewMeta);
    const previewFlag = getCombinedFlags(previewMeta).trim();
    const previewLvl = getCourseRating(previewMeta);
    const previewTier = getCourseTierConfig(previewLvl);
    const previewRawThumb = previewVideo
      ? resolveVideoThumbnailUrl(previewVideo, "sm")
      : null;
    const previewThumbUrl =
      previewRawThumb && !failedPreviewThumbs[previewRawThumb]
        ? previewRawThumb
        : null;
    const previewMicroSpecs = formatCourseMicroSpecs({
      length: previewMeta.length,
      elevation: previewMeta.elevation,
      type: previewMeta.type,
      textures: previewMeta.textures,
    });
    const previewStreetViewUrl = buildStreetViewPanoUrl(
      previewMeta.parsedCoords || course.parsedCoords,
    );
    const previewMatchingReceipt =
      previewUpper && localReceipts.length > 0
        ? localReceipts.find((r) =>
            matchesCourseReceipt(r, previewUpper, submissionStatuses),
          )
        : undefined;
    const previewReceiptStatus = previewMatchingReceipt
      ? (() => {
          const pKey = normalizeName(previewMatchingReceipt.playerName);
          const history = courseRunsHistory?.[previewUpper] || [];
          const lbM = lbAT?.M?.[previewUpper];
          const lbF = lbAT?.F?.[previewUpper];
          const verifiedByRecords =
            (previewMatchingReceipt.kind === "course" &&
              previewMatchingReceipt.courseRunMode === "demo" &&
              Boolean(cMet?.[previewUpper])) ||
            history.some((h) => h.pKey === pKey) ||
            Boolean(lbM && lbM[pKey] !== undefined) ||
            Boolean(lbF && lbF[pKey] !== undefined);
          const resolved = resolveReceiptStatus(
            previewMatchingReceipt,
            submissionStatuses,
            verifiedByRecords,
          );
          return { receipt: previewMatchingReceipt, ...resolved };
        })()
      : null;

    return (
      <div
        role="region"
        aria-label={`Course preview: ${course.name}`}
        data-asr-no-page-zoom="true"
        style={
          !isDesktop
            ? {
                bottom: `max(82px, calc(env(safe-area-inset-bottom, 0px) + 60px), calc(${Math.round(Math.min(snap, 0.56) * 100)}dvh + 10px))`,
              }
            : undefined
        }
        className={cn(
          "pointer-events-auto absolute z-30 rounded-2xl border shadow-2xl p-3 flex flex-col gap-2.5 asr-fade-in transition-[bottom] duration-200 ease-out motion-reduce:transition-none",
          isDesktop ? "bottom-5 right-5 w-[356px]" : "left-3 right-3",
          theme === "dark"
            ? "bg-zinc-950/95 border-white/15 text-zinc-100"
            : "bg-white/95 border-black/10 text-zinc-900",
        )}
      >
        <div className="flex items-start gap-2.5">
          {previewVideo && (
            <button
              type="button"
              onClick={() =>
                onPlayVideo(previewVideo, `${course.name} · Course Rules`)
              }
              aria-label={`Play ${course.name} video`}
              className={cn(
                "group/thumb relative w-[92px] sm:w-[104px] aspect-video rounded-xl overflow-hidden bg-gradient-to-br from-zinc-800 via-zinc-900 to-black border shrink-0 flex items-center justify-center cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                theme === "dark" ? "border-white/12" : "border-black/10",
              )}
            >
              {previewThumbUrl && (
                <img
                  src={previewThumbUrl}
                  alt={`${course.name} preview`}
                  referrerPolicy="no-referrer"
                  loading="eager"
                  onLoad={(e) => {
                    recordDriveVideoAspect(
                      previewVideo,
                      e.currentTarget.naturalWidth,
                      e.currentTarget.naturalHeight,
                    );
                  }}
                  onError={() =>
                    setFailedPreviewThumbs((prev) => ({
                      ...prev,
                      [previewThumbUrl]: true,
                    }))
                  }
                  className="absolute inset-0 w-full h-full object-cover transition-transform duration-200 group-hover/thumb:scale-105"
                />
              )}
              <span
                aria-hidden="true"
                className="relative z-10 w-7 h-7 rounded-full bg-black/70 group-hover/thumb:bg-orange-600 border border-white/25 text-white flex items-center justify-center transition-colors"
              >
                <Play size={11} className="fill-current ml-0.5" />
              </span>
            </button>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              {previewFlag && (
                <span className="text-sm leading-none shrink-0">
                  {previewFlag}
                </span>
              )}
              <span className="font-display text-sm font-black uppercase tracking-tight truncate">
                {course.name}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
              {previewLvl > 0 && (
                <>
                  <span
                    className={cn(
                      "font-extrabold uppercase tracking-wider",
                      theme === "dark"
                        ? previewTier.textDarkCls
                        : previewTier.textLightCls,
                    )}
                  >
                    LVL {previewLvl} {previewTier.tierName}
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              {previewLoc && (
                <span className="font-sans font-bold uppercase tracking-wider truncate max-w-[160px]">
                  {previewLoc}
                </span>
              )}
              {typeof course.distanceKm === "number" && (
                <>
                  {previewLoc && <span aria-hidden="true">·</span>}
                  <span
                    className={cn(
                      "font-bold",
                      theme === "dark" ? "text-orange-400" : "text-orange-700",
                    )}
                  >
                    {course.distanceKm.toFixed(2)} km
                  </span>
                </>
              )}
              {previewLoc && <span aria-hidden="true">·</span>}
              <span>{previewRuns} Runs</span>
              {previewCrM > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>🥇 M {previewCrM.toFixed(2)}</span>
                </>
              )}
              {previewCrF > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>🥇 W {previewCrF.toFixed(2)}</span>
                </>
              )}
            </div>
            {previewMicroSpecs && (
              <div className="mt-0.5 text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 truncate tabular-nums">
                {previewMicroSpecs}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close course preview"
            className={cn(
              "min-w-[44px] min-h-[44px] -mt-1.5 -mr-1.5 rounded-xl flex items-center justify-center shrink-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
              theme === "dark"
                ? "text-zinc-400 hover:text-white hover:bg-white/10"
                : "text-zinc-500 hover:text-zinc-950 hover:bg-black/5",
            )}
          >
            <X size={15} />
          </button>
        </div>

        {previewReceiptStatus && (
          <button
            type="button"
            onClick={onOpenReceipts}
            className={cn(
              "w-full min-h-[36px] px-2.5 py-1.5 rounded-xl border flex items-center justify-between gap-2 text-left text-[10px] font-black uppercase tracking-wider cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
              previewReceiptStatus.state === "rejected"
                ? theme === "dark"
                  ? "bg-rose-500/12 border-rose-500/35 text-rose-200 hover:bg-rose-500/20"
                  : "bg-rose-50 border-rose-200 text-rose-900 hover:bg-rose-100/80"
                : previewReceiptStatus.state === "approved"
                  ? theme === "dark"
                    ? "bg-emerald-500/12 border-emerald-500/30 text-emerald-200 hover:bg-emerald-500/18"
                    : "bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100/80"
                  : theme === "dark"
                    ? "bg-amber-500/12 border-amber-500/30 text-amber-200 hover:bg-amber-500/18"
                    : "bg-amber-50 border-amber-200 text-amber-950 hover:bg-amber-100/80",
            )}
          >
            <span className="inline-flex items-center gap-1.5 min-w-0 overflow-hidden">
              {previewReceiptStatus.state === "rejected" ? (
                <XCircle size={12} className="text-rose-500 shrink-0" />
              ) : previewReceiptStatus.state === "approved" ? (
                <CheckCircle2 size={12} className="text-emerald-500 shrink-0" />
              ) : (
                <Clock size={12} className="text-amber-500 shrink-0" />
              )}
              <span className="truncate">
                {previewReceiptStatus.state === "rejected"
                  ? `Needs Fix / ${previewReceiptStatus.receipt.runId}`
                  : previewReceiptStatus.state === "approved"
                    ? `Verified Live / ${previewReceiptStatus.receipt.runId}`
                    : `Pending Audit / ${previewReceiptStatus.receipt.runId}`}
              </span>
            </span>
            <span className="font-mono tabular-nums shrink-0 inline-flex items-center gap-1">
              <span>
                {typeof (
                  previewReceiptStatus.timeSec ??
                  previewReceiptStatus.receipt.runTimeSec
                ) === "number" &&
                Number(
                  previewReceiptStatus.timeSec ??
                    previewReceiptStatus.receipt.runTimeSec,
                ) > 0
                  ? Number(
                      previewReceiptStatus.timeSec ??
                        previewReceiptStatus.receipt.runTimeSec,
                    ).toFixed(2)
                  : "Inspect"}
              </span>
              <ArrowRight size={11} strokeWidth={2.5} />
            </span>
          </button>
        )}

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-pressed={isPreviewQueued}
            onClick={() => {
              const ok = onToggleQueueCourse(course.name);
              if (!isPreviewQueued && !ok) {
                setPreviewCapNotice(true);
              } else {
                setPreviewCapNotice(false);
              }
            }}
            className={cn(
              "min-h-[44px] px-2.5 rounded-xl border text-[10px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 shrink-0 whitespace-nowrap",
              previewCapNotice
                ? theme === "dark"
                  ? "bg-amber-500/15 border-amber-500/40 text-amber-400"
                  : "bg-amber-50 border-amber-500/40 text-amber-800"
                : isPreviewQueued
                  ? theme === "dark"
                    ? "bg-orange-500/15 border-orange-500/40 text-orange-400"
                    : "bg-orange-50 border-orange-500/40 text-orange-700"
                  : theme === "dark"
                    ? "bg-zinc-900 border-white/10 text-zinc-200 hover:bg-zinc-800"
                    : "bg-zinc-100 border-black/10 text-zinc-800 hover:bg-zinc-200",
            )}
          >
            <Bookmark
              size={13}
              className={cn(isPreviewQueued && "fill-current")}
            />
            <span>
              {previewCapNotice
                ? "12 OF 12 Full"
                : isPreviewQueued
                  ? "Queued"
                  : "+ Route"}
            </span>
          </button>

          {previewStreetViewUrl && (
            <a
              href={previewStreetViewUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open 360 degree Street View for ${course.name}`}
              title="Curb-level 360° Street View"
              className={cn(
                "min-w-[40px] min-[390px]:min-w-[44px] min-h-[44px] px-2 min-[390px]:px-2.5 rounded-xl border text-[10px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500 shrink-0 whitespace-nowrap",
                theme === "dark"
                  ? "bg-zinc-900 border-white/10 text-zinc-200 hover:bg-zinc-800"
                  : "bg-zinc-100 border-black/10 text-zinc-800 hover:bg-zinc-200",
              )}
            >
              <Eye
                size={12}
                strokeWidth={2.5}
                className="text-orange-500 shrink-0"
              />
              <span className="hidden min-[380px]:inline">360°</span>
            </a>
          )}

          {previewVideo && !previewThumbUrl && (
            <button
              type="button"
              onClick={() =>
                onPlayVideo(previewVideo, `${course.name} / Course Rules`)
              }
              className={cn(
                "min-h-[44px] px-2.5 rounded-xl border text-[10px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 shrink-0 whitespace-nowrap",
                theme === "dark"
                  ? "bg-zinc-900 border-white/10 text-zinc-200 hover:bg-zinc-800"
                  : "bg-zinc-100 border-black/10 text-zinc-800 hover:bg-zinc-200",
              )}
            >
              <Play size={12} strokeWidth={2.5} />
              <span>Video</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenCourse(course)}
            className="flex-1 min-h-[44px] px-3 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors active:scale-[0.98] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap"
          >
            <span>Open</span>
            <ArrowRight size={13} strokeWidth={2.5} />
          </button>
        </div>
      </div>
    );
  },
);
