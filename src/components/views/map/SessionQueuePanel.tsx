import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Route,
  X,
  Navigation,
  Pencil,
  Play,
  Plus,
  Trash2,
  CheckCircle2,
  Link2,
  Check,
  SlidersHorizontal,
  ClipboardCheck,
  List,
} from "lucide-react";
import {
  MAX_CIRCUIT_TITLE_LENGTH,
  MAX_SESSION_QUEUE_COURSES,
  useSessionQueueStore,
} from "../../../store/useSessionQueueStore";
import { useDataStore } from "../../../store/useDataStore";
import { useAppStore } from "../../../store/useAppStore";
import {
  prefetchCourseDetail,
  cancelPrefetchCourseDetail,
} from "../../../hooks/useASRData";
import {
  buildMultiStopWalkingUrl,
  computeCircuitDistanceKm,
  computeDistanceKm,
  optimizeNearestNeighborCircuit,
} from "../../../lib/geo-utils";
import {
  cn,
  copyTextWithFallback,
  createSlug,
  formatLocation,
  getCombinedFlags,
  isSafeHttpUrl,
} from "../../../lib/asr-utils";
import type { VideoQueueItem } from "../../../store/useAppStore";
import type { CourseData } from "../../../types";

const FIELD_DONE_STORAGE_KEY = "asr_field_session_done_v1";

function loadFieldDoneStops(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(FIELD_DONE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string")
      : [];
  } catch {
    return [];
  }
}

function saveFieldDoneStops(stops: string[]): void {
  if (typeof window === "undefined") return;
  try {
    if (stops.length === 0) {
      window.localStorage.removeItem(FIELD_DONE_STORAGE_KEY);
    } else {
      window.localStorage.setItem(FIELD_DONE_STORAGE_KEY, JSON.stringify(stops));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function parseMeters(raw?: string): number {
  if (!raw) return 0;
  const match = String(raw).match(/(\d+(?:\.\d+)?)/);
  if (!match) return 0;
  const val = parseFloat(match[1]);
  return Number.isFinite(val) && val > 0 ? val : 0;
}

interface ResolvedQueueCourseItem {
  upperName: string;
  course: CourseData;
  distanceKm: number | null;
  meters: number;
  isCleared: boolean;
  personalBestSec: number | null;
}

function useResolvedSessionCircuit(
  clearedSet?: Set<string>,
  hasPinnedPlayer = false,
  pinnedBestTimeByCourse?: Map<string, number>,
) {
  const queuedCourses = useSessionQueueStore((s) => s.queuedCourses);
  const circuitTitle = useSessionQueueStore((s) => s.circuitTitle);
  const setCircuitTitle = useSessionQueueStore((s) => s.setCircuitTitle);
  const lastCapRejectedAt = useSessionQueueStore((s) => s.lastCapRejectedAt);
  const removeCourse = useSessionQueueStore((s) => s.removeCourse);
  const moveCourse = useSessionQueueStore((s) => s.moveCourse);
  const reorderQueue = useSessionQueueStore((s) => s.reorderQueue);
  const clearQueue = useSessionQueueStore((s) => s.clearQueue);
  const cMet = useDataStore((s) => s.cMet);
  const masterCourseList = useDataStore((s) => s.masterCourseList);
  const userLocation = useAppStore((s) => s.userLocation);
  const circuitElevation = useAppStore((s) => s.circuitElevation);

  const resolvedItems = useMemo<ResolvedQueueCourseItem[]>(() => {
    if (queuedCourses.length === 0) return [];
    const byUpper = new Map<string, CourseData>();
    for (const c of masterCourseList || []) {
      if (c?.name) byUpper.set(c.name.toUpperCase(), c);
    }
    return queuedCourses.map((upperName) => {
      const course =
        byUpper.get(upperName) ||
        cMet?.[upperName] ||
        ({ name: upperName } as CourseData);
      const distanceKm =
        userLocation && course.parsedCoords
          ? computeDistanceKm(userLocation, course.parsedCoords)
          : null;
      const meters = parseMeters(course.length);
      const isCleared = Boolean(hasPinnedPlayer && clearedSet?.has(upperName));
      const pbRaw = pinnedBestTimeByCourse?.get(upperName);
      const personalBestSec =
        typeof pbRaw === "number" && Number.isFinite(pbRaw) && pbRaw > 0
          ? pbRaw
          : null;
      return {
        upperName,
        course,
        distanceKm,
        meters,
        isCleared,
        personalBestSec,
      };
    });
  }, [
    queuedCourses,
    masterCourseList,
    cMet,
    userLocation,
    hasPinnedPlayer,
    clearedSet,
    pinnedBestTimeByCourse,
  ]);

  const summary = useMemo(() => {
    let totalMeters = 0;
    let clearedCount = 0;
    const validCoords: Array<[number, number]> = [];
    for (const item of resolvedItems) {
      totalMeters += item.meters;
      if (item.isCleared) clearedCount += 1;
      if (
        Array.isArray(item.course.parsedCoords) &&
        item.course.parsedCoords.length === 2
      ) {
        validCoords.push(item.course.parsedCoords);
      }
    }

    const routeUrl = buildMultiStopWalkingUrl(userLocation, validCoords);

    const circuitKm =
      validCoords.length >= 2 || (userLocation && validCoords.length >= 1)
        ? computeCircuitDistanceKm(validCoords, userLocation)
        : 0;

    const optimizedNames =
      validCoords.length >= 2
        ? optimizeNearestNeighborCircuit(
            resolvedItems,
            (item) => item.course.parsedCoords,
            userLocation,
          ).map((item) => item.upperName)
        : [];

    const canOptimize =
      optimizedNames.length >= 2 &&
      optimizedNames.some((name, idx) => name !== queuedCourses[idx]);

    const hasTerrainStats = Boolean(
      circuitElevation &&
        validCoords.length >= 2 &&
        (circuitElevation.gainMeters > 0 || circuitElevation.lossMeters > 0),
    );

    return {
      totalMeters,
      clearedCount,
      routeUrl,
      circuitKm,
      validCoordCount: validCoords.length,
      optimizedNames,
      canOptimize,
      terrainGainMeters: hasTerrainStats ? circuitElevation!.gainMeters : 0,
      terrainLossMeters: hasTerrainStats ? circuitElevation!.lossMeters : 0,
      hasTerrainStats,
    };
  }, [resolvedItems, userLocation, queuedCourses, circuitElevation]);

  const buildShareUrl = () => {
    if (typeof window === "undefined" || resolvedItems.length === 0) return "";
    const slugs = resolvedItems
      .map((item) => createSlug(item.course.name || item.upperName))
      .filter(Boolean);
    if (slugs.length === 0) return "";
    const params = new URLSearchParams();
    params.set("circuit", slugs.join(","));
    const trimmedTitle = circuitTitle.trim();
    if (trimmedTitle) {
      params.set("title", trimmedTitle);
    }
    return `${window.location.origin}/courses?${params.toString()}`;
  };

  return {
    queuedCourses,
    circuitTitle,
    setCircuitTitle,
    lastCapRejectedAt,
    removeCourse,
    moveCourse,
    reorderQueue,
    clearQueue,
    resolvedItems,
    summary,
    buildShareUrl,
  };
}

export interface SessionQueuePanelProps {
  theme: "light" | "dark";
  clearedSet?: Set<string>;
  hasPinnedPlayer?: boolean;
  pinnedBestTimeByCourse?: Map<string, number>;
  onOpenDrawer: () => void;
}

/**
 * Slim 1-card summary bar rendered above the Map table when 1+ courses are queued.
 * Tapping opens the full-height SessionCircuitDrawer takeover.
 */
export const SessionQueuePanel = React.memo(
  ({
    theme,
    clearedSet,
    hasPinnedPlayer = false,
    pinnedBestTimeByCourse,
    onOpenDrawer,
  }: SessionQueuePanelProps) => {
    const {
      circuitTitle,
      lastCapRejectedAt,
      resolvedItems,
      summary,
      buildShareUrl,
    } = useResolvedSessionCircuit(
      clearedSet,
      hasPinnedPlayer,
      pinnedBestTimeByCourse,
    );
    const [showCapNotice, setShowCapNotice] = useState(false);
    const [copiedCircuit, setCopiedCircuit] = useState(false);
    const isDark = theme === "dark";

    useEffect(() => {
      if (!lastCapRejectedAt) {
        setShowCapNotice(false);
        return;
      }
      setShowCapNotice(true);
      const timer = window.setTimeout(() => setShowCapNotice(false), 3800);
      return () => window.clearTimeout(timer);
    }, [lastCapRejectedAt]);

    useEffect(() => {
      if (!copiedCircuit) return;
      const timer = window.setTimeout(() => setCopiedCircuit(false), 2200);
      return () => window.clearTimeout(timer);
    }, [copiedCircuit]);

    if (resolvedItems.length === 0) return null;

    const handleShare = async () => {
      const url = buildShareUrl();
      if (!url) return;
      const ok = await copyTextWithFallback(url);
      if (ok) setCopiedCircuit(true);
    };

    const trimmedTitle = circuitTitle.trim();
    const countLabel = `${resolvedItems.length} ${resolvedItems.length === 1 ? "COURSE" : "COURSES"}`;
    const metaParts: string[] = [countLabel];
    if (hasPinnedPlayer) {
      metaParts.push(`${summary.clearedCount} OF ${resolvedItems.length} RUN`);
    }
    if (summary.totalMeters > 0) {
      metaParts.push(`${Math.round(summary.totalMeters)}M`);
    }
    if (summary.circuitKm > 0) {
      metaParts.push(`${summary.circuitKm.toFixed(2)} KM`);
    }
    if (summary.hasTerrainStats) {
      metaParts.push(
        `↑${summary.terrainGainMeters}M ↓${summary.terrainLossMeters}M`,
      );
    }

    const progressPct =
      hasPinnedPlayer && resolvedItems.length > 0
        ? Math.round((summary.clearedCount / resolvedItems.length) * 100)
        : 0;

    return (
      <div
        className={cn(
          "rounded-2xl border overflow-hidden transition-colors shrink-0",
          isDark
            ? "bg-zinc-950/90 border-orange-500/30"
            : "bg-orange-50/60 border-orange-500/30",
        )}
      >
        <div className="flex items-center justify-between gap-1.5 px-2.5 py-1">
          <button
            type="button"
            onClick={onOpenDrawer}
            aria-label={`Open ${trimmedTitle || "Session Circuit"} (${countLabel})`}
            className="flex-1 min-w-0 min-h-[44px] sm:min-h-[38px] flex items-center justify-between gap-2 text-left cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-xl px-0.5"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-7 h-7 rounded-xl bg-orange-600 text-white font-mono text-xs font-black flex items-center justify-center shrink-0 tabular-nums">
                {resolvedItems.length}
              </span>
              <div className="min-w-0">
                <div
                  className={cn(
                    "flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest",
                    isDark ? "text-orange-400" : "text-orange-700",
                  )}
                >
                  <span className="truncate">
                    {trimmedTitle || "SESSION CIRCUIT"}
                  </span>
                </div>
                <div className="text-[11px] font-mono tabular-nums opacity-75 truncate">
                  {metaParts.join(" / ")}
                </div>
              </div>
            </div>
            <span
              className={cn(
                "inline-flex items-center gap-0.5 text-[10px] font-black uppercase tracking-wider shrink-0 whitespace-nowrap",
                isDark ? "text-orange-400" : "text-orange-700",
              )}
            >
              <span className="hidden sm:inline">OPEN</span>
              <ChevronRight size={14} strokeWidth={2.5} />
            </span>
          </button>

          <button
            type="button"
            onClick={handleShare}
            aria-label="Copy shareable circuit URL"
            title="Copy shareable circuit link"
            className={cn(
              "min-h-[44px] sm:min-h-[34px] px-2.5 rounded-xl border text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 shrink-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
              copiedCircuit
                ? "bg-emerald-600 border-emerald-500 text-white"
                : isDark
                  ? "bg-zinc-900 border-white/[0.1] text-zinc-200 hover:bg-white/[0.08]"
                  : "bg-white border-black/[0.1] text-zinc-800 hover:bg-black/[0.04]",
            )}
          >
            {copiedCircuit ? (
              <>
                <Check size={11} strokeWidth={2.5} className="shrink-0" />
                <span>COPIED</span>
              </>
            ) : (
              <>
                <Link2 size={11} strokeWidth={2.5} className="shrink-0" />
                <span>SHARE</span>
              </>
            )}
          </button>
        </div>

        {hasPinnedPlayer && summary.clearedCount > 0 && (
          <div
            className={cn(
              "w-full h-1",
              isDark ? "bg-white/10" : "bg-black/10",
            )}
          >
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${Math.max(8, progressPct)}%` }}
            />
          </div>
        )}

        {showCapNotice && (
          <div
            role="status"
            className={cn(
              "px-3 py-1.5 border-t text-[11px] font-mono font-bold",
              isDark
                ? "bg-amber-500/12 border-amber-500/25 text-amber-300"
                : "bg-amber-50 border-amber-500/25 text-amber-800",
            )}
          >
            Circuit full ({MAX_SESSION_QUEUE_COURSES} OF{" "}
            {MAX_SESSION_QUEUE_COURSES}) — remove a stop first
          </div>
        )}
      </div>
    );
  },
);

export interface SessionCircuitDrawerProps {
  theme: "light" | "dark";
  clearedSet?: Set<string>;
  hasPinnedPlayer?: boolean;
  pinnedBestTimeByCourse?: Map<string, number>;
  currentSnap?: number;
  circuitOnly: boolean;
  onToggleCircuitOnly: () => void;
  onSelectCourse: (course: CourseData) => void;
  onClose: () => void;
}

/**
 * Full-height dedicated Circuit Drawer replacing the Map filter stack and table
 * while active so 100% of the sidebar / bottom-sheet height belongs to the circuit.
 */
export const SessionCircuitDrawer = React.memo(
  ({
    theme,
    clearedSet,
    hasPinnedPlayer = false,
    pinnedBestTimeByCourse,
    currentSnap = 1,
    circuitOnly,
    onToggleCircuitOnly,
    onSelectCourse,
    onClose,
  }: SessionCircuitDrawerProps) => {
    const {
      circuitTitle,
      setCircuitTitle,
      lastCapRejectedAt,
      removeCourse,
      moveCourse,
      reorderQueue,
      clearQueue,
      resolvedItems,
      summary,
      buildShareUrl,
    } = useResolvedSessionCircuit(
      clearedSet,
      hasPinnedPlayer,
      pinnedBestTimeByCourse,
    );
    const gen = useAppStore((s) => s.gen);
    const userLocation = useAppStore((s) => s.userLocation);
    const openSubmitModal = useAppStore((s) => s.openSubmitModal);
    const openVideo = useAppStore((s) => s.openVideo);
    const isDark = theme === "dark";

    const [isEditingTitle, setIsEditingTitle] = useState(false);
    const [draftTitle, setDraftTitle] = useState(circuitTitle);
    const [confirmClear, setConfirmClear] = useState(false);
    const [copiedCircuit, setCopiedCircuit] = useState(false);
    const [justOptimized, setJustOptimized] = useState(false);
    const [showCapNotice, setShowCapNotice] = useState(false);
    const [fieldMode, setFieldMode] = useState(false);
    const [fieldStopIdx, setFieldStopIdx] = useState(0);
    const [fieldDoneStops, setFieldDoneStops] = useState<string[]>(() =>
      loadFieldDoneStops(),
    );
    const titleInputRef = useRef<HTMLInputElement>(null);

    const fieldDoneSet = useMemo(() => new Set(fieldDoneStops), [fieldDoneStops]);

    const { stopVideoByUpper, circuitVideoQueue } = useMemo(() => {
      const byUpper = new Map<
        string,
        { url: string; title: string; queueIdx: number }
      >();
      const queue: VideoQueueItem[] = [];
      resolvedItems.forEach(({ upperName, course }, idx) => {
        const activeRunsTuple =
          gen === "F" ? course.allTimeAthletesF : course.allTimeAthletesM;
        const firstRunVideo = activeRunsTuple?.find(
          (r) => typeof r?.[2] === "string" && isSafeHttpUrl(r[2]),
        )?.[2];
        const rawCourseVideo = course.demoVideo || course.videoUrl || "";
        const url =
          (rawCourseVideo && isSafeHttpUrl(rawCourseVideo)
            ? rawCourseVideo.trim()
            : null) || (firstRunVideo ? firstRunVideo.trim() : null);
        if (!url) return;
        const title = `${idx + 1}. ${course.name} / Reference`;
        const queueIdx = queue.length;
        queue.push({ url, title });
        byUpper.set(upperName, { url, title, queueIdx });
      });
      return { stopVideoByUpper: byUpper, circuitVideoQueue: queue };
    }, [resolvedItems, gen]);

    useEffect(() => {
      if (resolvedItems.length === 0) {
        setFieldStopIdx(0);
        return;
      }
      if (fieldStopIdx >= resolvedItems.length) {
        setFieldStopIdx(resolvedItems.length - 1);
      }
    }, [resolvedItems.length, fieldStopIdx]);

    const toggleFieldStopDone = (upperName: string, advanceOnDone = false) => {
      setFieldDoneStops((prev) => {
        const exists = prev.includes(upperName);
        const next = exists
          ? prev.filter((k) => k !== upperName)
          : [...prev, upperName];
        saveFieldDoneStops(next);
        if (!exists && advanceOnDone && resolvedItems.length > 1) {
          const nextDone = new Set(next);
          const nextUndoneIdx = resolvedItems.findIndex(
            (item, idx) => idx > fieldStopIdx && !nextDone.has(item.upperName),
          );
          if (nextUndoneIdx !== -1) {
            setFieldStopIdx(nextUndoneIdx);
          } else {
            const firstUndoneIdx = resolvedItems.findIndex(
              (item) => !nextDone.has(item.upperName),
            );
            if (firstUndoneIdx !== -1) setFieldStopIdx(firstUndoneIdx);
          }
        }
        return next;
      });
    };

    useEffect(() => {
      if (!isEditingTitle) {
        setDraftTitle(circuitTitle);
      }
    }, [circuitTitle, isEditingTitle]);

    useEffect(() => {
      if (isEditingTitle) {
        titleInputRef.current?.focus();
        titleInputRef.current?.select();
      }
    }, [isEditingTitle]);

    useEffect(() => {
      if (!confirmClear) return;
      const timer = window.setTimeout(() => setConfirmClear(false), 2600);
      return () => window.clearTimeout(timer);
    }, [confirmClear]);

    useEffect(() => {
      if (!copiedCircuit) return;
      const timer = window.setTimeout(() => setCopiedCircuit(false), 2200);
      return () => window.clearTimeout(timer);
    }, [copiedCircuit]);

    useEffect(() => {
      if (!justOptimized) return;
      const timer = window.setTimeout(() => setJustOptimized(false), 1800);
      return () => window.clearTimeout(timer);
    }, [justOptimized]);

    useEffect(() => {
      if (!lastCapRejectedAt) {
        setShowCapNotice(false);
        return;
      }
      setShowCapNotice(true);
      const timer = window.setTimeout(() => setShowCapNotice(false), 3800);
      return () => window.clearTimeout(timer);
    }, [lastCapRejectedAt]);

    const commitTitle = () => {
      setCircuitTitle(draftTitle.trim());
      setIsEditingTitle(false);
    };

    const handleShareCircuit = async () => {
      const url = buildShareUrl();
      if (!url) return;
      const ok = await copyTextWithFallback(url);
      if (ok) setCopiedCircuit(true);
    };

    const handleOptimizeRoute = () => {
      if (summary.optimizedNames.length >= 2) {
        reorderQueue(summary.optimizedNames);
        setJustOptimized(true);
      }
    };

    const handleClearClick = () => {
      if (!confirmClear) {
        setConfirmClear(true);
        return;
      }
      setConfirmClear(false);
      setFieldDoneStops([]);
      saveFieldDoneStops([]);
      clearQueue();
      onClose();
    };

    const trimmedTitle = circuitTitle.trim();

    return (
      <div className="flex flex-col h-full bg-transparent pointer-events-auto asr-fade-in">
        {/* Top Drawer Nav: Back to All Courses + 2-Tap Clear */}
        <div className="px-3 sm:px-4 pt-2 pb-1.5 shrink-0 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className={cn(
              "min-h-[44px] sm:min-h-[36px] px-2.5 -ml-1 rounded-xl inline-flex items-center gap-1.5 text-[11px] font-display font-black uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
              isDark
                ? "text-zinc-200 hover:text-white hover:bg-white/[0.06]"
                : "text-zinc-800 hover:text-black hover:bg-black/[0.05]",
            )}
          >
            <ArrowLeft size={14} strokeWidth={2.5} className="text-orange-500" />
            <span>ALL COURSES</span>
          </button>

          <button
            type="button"
            onClick={handleClearClick}
            className={cn(
              "min-h-[44px] sm:min-h-[34px] px-2.5 rounded-xl border inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-red-500 whitespace-nowrap",
              confirmClear
                ? "bg-red-600 border-red-500 text-white"
                : isDark
                  ? "border-white/10 text-zinc-400 hover:text-red-400 hover:border-red-500/30 hover:bg-red-500/10"
                  : "border-black/10 text-zinc-600 hover:text-red-600 hover:border-red-500/30 hover:bg-red-50",
            )}
          >
            <Trash2 size={11} strokeWidth={2.5} />
            <span>{confirmClear ? "TAP TO CLEAR" : "CLEAR"}</span>
          </button>
        </div>

        {/* Circuit Header: Inline Title Rename + Rollup Stats + Share & Google Maps Actions */}
        <div className="px-3 sm:px-4 pb-2.5 shrink-0 flex flex-col gap-2">
          {isEditingTitle ? (
            <div className="flex items-center gap-1.5">
              <input
                ref={titleInputRef}
                type="text"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                onBlur={commitTitle}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitTitle();
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    setDraftTitle(circuitTitle);
                    setIsEditingTitle(false);
                  }
                }}
                maxLength={MAX_CIRCUIT_TITLE_LENGTH}
                placeholder="Name this circuit..."
                aria-label="Circuit name"
                className={cn(
                  "flex-1 min-w-0 min-h-[42px] px-3 rounded-xl border text-[16px] font-bold tracking-tight outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isDark
                    ? "bg-zinc-900 border-white/15 text-zinc-100 placeholder:text-zinc-500"
                    : "bg-white border-black/15 text-zinc-900 placeholder:text-zinc-400",
                )}
              />
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={commitTitle}
                aria-label="Save circuit name"
                className="min-h-[42px] px-3 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-[10px] font-black uppercase tracking-wider cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
              >
                SAVE
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setIsEditingTitle(true)}
                title="Rename circuit"
                className="group min-w-0 flex-1 flex items-center gap-2 text-left rounded-xl py-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
              >
                <h2 className="font-display text-base sm:text-lg font-black uppercase tracking-tight truncate">
                  {trimmedTitle || "SESSION CIRCUIT"}
                </h2>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold uppercase tracking-wider shrink-0 transition-colors",
                    isDark
                      ? "bg-white/[0.05] text-zinc-400 group-hover:text-white group-hover:bg-white/[0.1]"
                      : "bg-black/[0.04] text-zinc-500 group-hover:text-zinc-900 group-hover:bg-black/[0.08]",
                  )}
                >
                  <Pencil size={10} strokeWidth={2.5} />
                  <span>RENAME</span>
                </span>
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
            <span
              className={cn(
                "font-bold",
                isDark ? "text-orange-400" : "text-orange-700",
              )}
            >
              {resolvedItems.length}{" "}
              {resolvedItems.length === 1 ? "COURSE" : "COURSES"}
            </span>
            {summary.totalMeters > 0 && (
              <>
                <span aria-hidden="true">/</span>
                <span>{Math.round(summary.totalMeters)}M SPRINT</span>
              </>
            )}
            {summary.circuitKm > 0 && (
              <>
                <span aria-hidden="true">/</span>
                <span>{summary.circuitKm.toFixed(2)} KM CIRCUIT</span>
              </>
            )}
            {summary.hasTerrainStats && (
              <>
                <span aria-hidden="true">/</span>
                <span title="Terrain elevation gain & descent along circuit">
                  ↑{summary.terrainGainMeters}M ↓{summary.terrainLossMeters}M
                </span>
              </>
            )}
            {hasPinnedPlayer && (
              <>
                <span aria-hidden="true">/</span>
                <span
                  className={cn(
                    summary.clearedCount > 0 &&
                      (isDark
                        ? "text-emerald-400 font-bold"
                        : "text-emerald-700 font-bold"),
                  )}
                >
                  {summary.clearedCount} OF {resolvedItems.length} RUN
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleShareCircuit}
              className={cn(
                "flex-1 min-h-[44px] sm:min-h-[38px] px-3 rounded-xl font-display font-black text-[11px] uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
                copiedCircuit
                  ? "bg-emerald-600 text-white"
                  : "bg-orange-600 hover:bg-orange-500 text-white",
              )}
            >
              {copiedCircuit ? (
                <>
                  <Check size={13} strokeWidth={2.5} className="shrink-0" />
                  <span>LINK COPIED</span>
                </>
              ) : (
                <>
                  <Link2 size={13} strokeWidth={2.5} className="shrink-0" />
                  <span>COPY SHARE LINK</span>
                </>
              )}
            </button>

            {summary.routeUrl && (
              <a
                href={summary.routeUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open multi-stop walking route in Google Maps"
                className={cn(
                  "flex-1 min-h-[44px] sm:min-h-[38px] px-3 rounded-xl border font-display font-black text-[11px] uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
                  isDark
                    ? "bg-white/[0.04] border-white/12 text-zinc-100 hover:bg-white/[0.08]"
                    : "bg-zinc-100/80 border-black/12 text-zinc-900 hover:bg-zinc-200/70",
                )}
              >
                <Navigation
                  size={13}
                  className="text-orange-500 fill-orange-500 shrink-0"
                />
                <span>GOOGLE MAPS</span>
              </a>
            )}
          </div>
        </div>

        {showCapNotice && (
          <div
            role="status"
            className={cn(
              "mx-3 sm:mx-4 mb-2 px-3 py-1.5 rounded-xl border text-[11px] font-mono font-bold shrink-0",
              isDark
                ? "bg-amber-500/12 border-amber-500/25 text-amber-300"
                : "bg-amber-50 border-amber-500/25 text-amber-800",
            )}
          >
            Circuit full ({MAX_SESSION_QUEUE_COURSES} OF{" "}
            {MAX_SESSION_QUEUE_COURSES}) — remove a stop first
          </div>
        )}

        {/* Quiet Hairline Sub-Bar Directly Above the Stop List */}
        <div
          className={cn(
            "px-3 sm:px-4 py-1 border-y shrink-0 flex flex-wrap items-center justify-between gap-x-2 gap-y-1",
            isDark
              ? "border-white/[0.08] bg-white/[0.02]"
              : "border-black/[0.08] bg-black/[0.015]",
          )}
        >
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider opacity-60 tabular-nums whitespace-nowrap">
            STOPS ({resolvedItems.length} OF {MAX_SESSION_QUEUE_COURSES})
          </span>
          <div className="flex flex-wrap items-center gap-1 -my-0.5 sm:my-0">
            <button
              type="button"
              aria-pressed={fieldMode}
              onClick={() => setFieldMode((v) => !v)}
              title={
                fieldMode
                  ? "Return to full stop list"
                  : "Switch to step-by-step Field Session Checklist"
              }
              className={cn(
                "min-h-[44px] sm:min-h-[34px] px-2 rounded-lg border inline-flex items-center gap-1 text-[10px] font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
                fieldMode
                  ? "bg-orange-600 border-orange-500 text-white"
                  : isDark
                    ? "border-white/10 text-zinc-300 hover:text-white hover:bg-white/[0.06]"
                    : "border-black/10 text-zinc-700 hover:text-zinc-950 hover:bg-black/[0.05]",
              )}
            >
              {fieldMode ? (
                <>
                  <List size={11} strokeWidth={2.5} />
                  <span>LIST</span>
                </>
              ) : (
                <>
                  <ClipboardCheck size={11} strokeWidth={2.5} className="text-orange-500" />
                  <span>FIELD MODE</span>
                </>
              )}
            </button>

            {summary.validCoordCount >= 2 && !fieldMode && (
              <button
                type="button"
                onClick={handleOptimizeRoute}
                disabled={!summary.canOptimize && !justOptimized}
                title={
                  summary.canOptimize
                    ? "Reorder stops into shortest walking route"
                    : "Stops are already in shortest walking order"
                }
                className={cn(
                  "min-h-[44px] sm:min-h-[34px] px-2 rounded-lg inline-flex items-center gap-1 text-[10px] font-mono font-bold uppercase tracking-wider transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
                  justOptimized || !summary.canOptimize
                    ? cn(
                        "cursor-default",
                        isDark ? "text-emerald-400" : "text-emerald-700",
                      )
                    : isDark
                      ? "text-zinc-300 hover:text-white hover:bg-white/[0.06] cursor-pointer"
                      : "text-zinc-700 hover:text-zinc-950 hover:bg-black/[0.05] cursor-pointer",
                )}
              >
                {justOptimized || !summary.canOptimize ? (
                  <>
                    <Check size={11} strokeWidth={2.5} />
                    <span>SHORTEST</span>
                  </>
                ) : (
                  <>
                    <Route size={11} className="text-orange-500" />
                    <span>SHORTEST ORDER</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              aria-pressed={circuitOnly}
              onClick={onToggleCircuitOnly}
              title="Isolate map pins to stops in this circuit"
              className={cn(
                "min-h-[44px] sm:min-h-[34px] px-2 rounded-lg border inline-flex items-center gap-1 text-[10px] font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
                circuitOnly
                  ? isDark
                    ? "bg-orange-500/15 border-orange-500/40 text-orange-300"
                    : "bg-orange-50 border-orange-500/40 text-orange-700"
                  : isDark
                    ? "border-transparent text-zinc-400 hover:text-white hover:bg-white/[0.06]"
                    : "border-transparent text-zinc-600 hover:text-zinc-950 hover:bg-black/[0.05]",
              )}
            >
              <SlidersHorizontal size={11} />
              <span>{circuitOnly ? "MAP: CIRCUIT" : "MAP: ALL"}</span>
              {circuitOnly && <Check size={11} strokeWidth={2.5} className="shrink-0" />}
            </button>
          </div>
        </div>

        {/* Field Session Checklist Takeover OR Full-Height Scrollable Stop List */}
        {fieldMode && resolvedItems.length > 0 ? (
          (() => {
            const safeIdx = Math.min(fieldStopIdx, resolvedItems.length - 1);
            const activeItem = resolvedItems[safeIdx];
            const { upperName, course, distanceKm, meters, isCleared, personalBestSec } =
              activeItem;
            const flag = getCombinedFlags(course).trim();
            const mRec = Number(course.allTimeMRecord || course.mRecord || 0);
            const fRec = Number(course.allTimeFRecord || course.fRecord || 0);
            const activeRec =
              gen === "F" && fRec > 0 ? fRec : mRec > 0 ? mRec : fRec;
            const isStopDone = fieldDoneSet.has(upperName);
            const doneCount = resolvedItems.filter((it) =>
              fieldDoneSet.has(it.upperName),
            ).length;
            const stopDirectionsUrl =
              Array.isArray(course.parsedCoords) && course.parsedCoords.length === 2
                ? buildMultiStopWalkingUrl(userLocation, [course.parsedCoords])
                : null;
            const stopVideoMeta = stopVideoByUpper.get(upperName);
            const demoOrCrVideo = stopVideoMeta?.url ?? null;

            return (
              <div
                data-sheet-scrollable={currentSnap >= 0.45 ? "true" : undefined}
                data-asr-allow-page-zoom="true"
                className="flex-1 overflow-y-auto overscroll-contain px-3 sm:px-4 py-3 flex flex-col gap-3"
                style={{
                  touchAction: currentSnap >= 0.45 ? "pan-y" : "none",
                  paddingBottom:
                    currentSnap < 1
                      ? `calc(${Math.max(0, (1 - currentSnap) * 100).toFixed(1)}dvh + 5.5rem + var(--safe-bottom, 0px))`
                      : "1.5rem",
                }}
              >
                {/* Stop Progress Header & Prev/Next */}
                <div className="flex items-center justify-between gap-2">
                  <div
                    className={cn(
                      "font-mono text-[11px] font-black uppercase tracking-widest tabular-nums",
                      isDark ? "text-orange-400" : "text-orange-700",
                    )}
                  >
                    STOP {safeIdx + 1} OF {resolvedItems.length} / {doneCount} DONE
                  </div>
                  {resolvedItems.length > 1 && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setFieldStopIdx(
                            (safeIdx - 1 + resolvedItems.length) %
                              resolvedItems.length,
                          )
                        }
                        aria-label="Previous stop"
                        className={cn(
                          "min-w-[40px] min-h-[36px] rounded-lg border flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                          isDark
                            ? "border-white/12 bg-white/[0.04] text-zinc-200 hover:bg-white/10"
                            : "border-black/12 bg-black/[0.03] text-zinc-800 hover:bg-black/10",
                        )}
                      >
                        <ChevronLeft size={15} strokeWidth={2.5} />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setFieldStopIdx((safeIdx + 1) % resolvedItems.length)
                        }
                        aria-label="Next stop"
                        className={cn(
                          "min-w-[40px] min-h-[36px] rounded-lg border flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                          isDark
                            ? "border-white/12 bg-white/[0.04] text-zinc-200 hover:bg-white/10"
                            : "border-black/12 bg-black/[0.03] text-zinc-800 hover:bg-black/10",
                        )}
                      >
                        <ChevronRight size={15} strokeWidth={2.5} />
                      </button>
                    </div>
                  )}
                </div>

                {/* Focused Active Stop Card */}
                <div
                  className={cn(
                    "rounded-2xl border p-4 flex flex-col gap-3",
                    isStopDone
                      ? isDark
                        ? "bg-emerald-500/[0.08] border-emerald-500/35"
                        : "bg-emerald-50/70 border-emerald-500/35"
                      : isDark
                        ? "bg-zinc-950/90 border-white/12"
                        : "bg-white border-black/12",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onSelectCourse(course)}
                    className="text-left group cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-xl"
                  >
                    <div className="flex items-center gap-2">
                      {flag && <span className="text-base">{flag}</span>}
                      <h3
                        className={cn(
                          "font-display text-lg font-black uppercase tracking-tight truncate group-hover:text-orange-500 transition-colors",
                          isDark ? "text-white" : "text-zinc-950",
                        )}
                      >
                        {course.name}
                      </h3>
                      {(isStopDone || isCleared) && (
                        <CheckCircle2
                          size={15}
                          className="text-emerald-500 shrink-0"
                        />
                      )}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums opacity-75 flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-1">
                      {formatLocation(course) && (
                        <span className="uppercase">{formatLocation(course)}</span>
                      )}
                      {meters > 0 && <span>{Math.round(meters)}m</span>}
                      {activeRec > 0 && <span>🥇 {activeRec.toFixed(2)}</span>}
                      {personalBestSec !== null && (
                        <span
                          className={cn(
                            "font-bold opacity-100",
                            isDark ? "text-emerald-400" : "text-emerald-700",
                          )}
                        >
                          PR {personalBestSec.toFixed(2)}
                        </span>
                      )}
                      {typeof distanceKm === "number" && (
                        <span
                          className={cn(
                            "font-bold opacity-100",
                            isDark ? "text-orange-400" : "text-orange-700",
                          )}
                        >
                          {distanceKm.toFixed(2)} KM
                        </span>
                      )}
                    </div>
                  </button>

                  {/* Primary Outdoor Actions */}
                  <div className="grid grid-cols-1 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        openSubmitModal({
                          courseName: course.name,
                          location: formatLocation(course) || undefined,
                        })
                      }
                      className="w-full min-h-[48px] px-4 rounded-xl bg-orange-600 hover:bg-orange-500 active:scale-[0.98] text-white font-display font-black text-xs uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                    >
                      <Plus size={16} strokeWidth={2.5} />
                      <span>LOG RUN ON THIS COURSE</span>
                    </button>

                    <div
                      className={cn(
                        "grid gap-2",
                        stopDirectionsUrl && demoOrCrVideo
                          ? "grid-cols-2"
                          : "grid-cols-1",
                      )}
                    >
                      {stopDirectionsUrl && (
                        <a
                          href={stopDirectionsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={cn(
                            "min-h-[44px] px-3 rounded-xl border font-display font-black text-[11px] uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                            isDark
                              ? "bg-white/[0.04] border-white/12 text-zinc-100 hover:bg-white/[0.08]"
                              : "bg-zinc-100 border-black/12 text-zinc-900 hover:bg-zinc-200",
                          )}
                        >
                          <Navigation
                            size={13}
                            className="text-orange-500 fill-orange-500 shrink-0"
                          />
                          <span>DIRECTIONS</span>
                        </a>
                      )}
                      {demoOrCrVideo && stopVideoMeta && (
                        <button
                          type="button"
                          onClick={() =>
                            openVideo(
                              demoOrCrVideo,
                              stopVideoMeta.title,
                              circuitVideoQueue.length > 1
                                ? circuitVideoQueue
                                : undefined,
                              stopVideoMeta.queueIdx,
                            )
                          }
                          className={cn(
                            "min-h-[44px] px-3 rounded-xl border font-display font-black text-[11px] uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                            isDark
                              ? "bg-white/[0.04] border-white/12 text-zinc-100 hover:bg-white/[0.08]"
                              : "bg-zinc-100 border-black/12 text-zinc-900 hover:bg-zinc-200",
                          )}
                        >
                          <Play
                            size={13}
                            strokeWidth={2.5}
                            className="text-orange-500 fill-current shrink-0"
                          />
                          <span>WATCH DEMO</span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleFieldStopDone(upperName, true)}
                      className={cn(
                        "w-full min-h-[44px] px-3 rounded-xl border font-mono font-black text-[11px] uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-emerald-500",
                        isStopDone
                          ? "bg-emerald-600 border-emerald-500 text-white"
                          : isDark
                            ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
                            : "border-emerald-600/35 bg-emerald-50 text-emerald-700 hover:bg-emerald-100",
                      )}
                    >
                      <Check size={14} strokeWidth={2.5} />
                      <span>
                        {isStopDone
                          ? "DONE / TAP TO UNDO"
                          : resolvedItems.length > 1
                            ? "MARK DONE / NEXT STOP"
                            : "MARK STOP DONE"}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Numbered Stop Quick-Jump Rail */}
                {resolvedItems.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {resolvedItems.map((item, idx) => {
                      const isCurrent = idx === safeIdx;
                      const isDone = fieldDoneSet.has(item.upperName);
                      return (
                        <button
                          key={item.upperName}
                          type="button"
                          aria-current={isCurrent ? "step" : undefined}
                          onClick={() => setFieldStopIdx(idx)}
                          aria-label={`Jump to stop ${idx + 1}: ${item.course.name}`}
                          className={cn(
                            "min-w-[40px] min-h-[40px] px-2.5 rounded-xl border font-mono text-xs font-black tabular-nums inline-flex items-center justify-center gap-1 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                            isCurrent
                              ? "bg-orange-600 border-orange-500 text-white"
                              : isDone
                                ? isDark
                                  ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-400"
                                  : "bg-emerald-50 border-emerald-500/35 text-emerald-700"
                                : isDark
                                  ? "bg-white/[0.04] border-white/10 text-zinc-400 hover:text-white"
                                  : "bg-black/[0.03] border-black/10 text-zinc-600 hover:text-black",
                          )}
                        >
                          <span>{idx + 1}</span>
                          {isDone && <Check size={11} strokeWidth={3} />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()
        ) : (
        <div
          data-sheet-scrollable={currentSnap >= 0.45 ? "true" : undefined}
          data-asr-allow-page-zoom="true"
          className="flex-1 overflow-y-auto overscroll-contain divide-y divide-black/[0.06] dark:divide-white/[0.06]"
          style={{
            touchAction: currentSnap >= 0.45 ? "pan-y" : "none",
            paddingBottom:
              currentSnap < 1
                ? `calc(${Math.max(0, (1 - currentSnap) * 100).toFixed(1)}dvh + 5.5rem + var(--safe-bottom, 0px))`
                : "1.5rem",
          }}
        >
          {resolvedItems.map(
            (
              {
                upperName,
                course,
                distanceKm,
                meters,
                isCleared,
                personalBestSec,
              },
              idx,
            ) => {
              const flag = getCombinedFlags(course).trim();
              const mRec = Number(course.allTimeMRecord || course.mRecord || 0);
              const fRec = Number(course.allTimeFRecord || course.fRecord || 0);
              const activeRec =
                gen === "F" && fRec > 0 ? fRec : mRec > 0 ? mRec : fRec;
              const isFirst = idx === 0;
              const isLast = idx === resolvedItems.length - 1;

              return (
                <div
                  key={upperName}
                  className="flex items-center justify-between gap-1.5 px-3 sm:px-4 py-2"
                >
                  <button
                    type="button"
                    onMouseEnter={() => prefetchCourseDetail(course.name)}
                    onMouseLeave={() => cancelPrefetchCourseDetail(course.name)}
                    onFocus={() => prefetchCourseDetail(course.name)}
                    onClick={() => onSelectCourse(course)}
                    className="flex-1 min-w-0 min-h-[44px] flex items-center gap-2.5 text-left cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-xl"
                  >
                    <span
                      className={cn(
                        "w-6 h-6 rounded-lg font-mono text-[11px] font-black flex items-center justify-center shrink-0 tabular-nums",
                        isCleared
                          ? isDark
                            ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/35"
                            : "bg-emerald-50 text-emerald-700 border border-emerald-500/35"
                          : isDark
                            ? "bg-orange-500/15 text-orange-400 border border-orange-500/30"
                            : "bg-orange-50 text-orange-700 border border-orange-500/30",
                      )}
                    >
                      {idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {flag && (
                          <span className="text-xs shrink-0">{flag}</span>
                        )}
                        <span className="text-xs font-black uppercase tracking-tight truncate">
                          {course.name}
                        </span>
                        {isCleared && (
                          <CheckCircle2
                            size={12}
                            className="text-emerald-500 shrink-0"
                          />
                        )}
                      </div>
                      <div className="text-[10px] font-mono tabular-nums opacity-70 flex flex-wrap items-center gap-x-2 mt-0.5">
                        {meters > 0 && <span>{Math.round(meters)}m</span>}
                        {activeRec > 0 && (
                          <span>🥇 {activeRec.toFixed(2)}</span>
                        )}
                        {personalBestSec !== null && (
                          <span
                            className={cn(
                              "font-bold opacity-100",
                              isDark ? "text-emerald-400" : "text-emerald-700",
                            )}
                          >
                            PR {personalBestSec.toFixed(2)}
                          </span>
                        )}
                        {typeof distanceKm === "number" && (
                          <span
                            className={cn(
                              "font-bold opacity-100",
                              isDark ? "text-orange-400" : "text-orange-700",
                            )}
                          >
                            {distanceKm.toFixed(2)} KM
                          </span>
                        )}
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-0.5 shrink-0">
                    {(() => {
                      const stopVideo = stopVideoByUpper.get(upperName);
                      if (!stopVideo) return null;
                      return (
                        <button
                          type="button"
                          onClick={() =>
                            openVideo(
                              stopVideo.url,
                              stopVideo.title,
                              circuitVideoQueue.length > 1
                                ? circuitVideoQueue
                                : undefined,
                              stopVideo.queueIdx,
                            )
                          }
                          aria-label={`Play ${course.name} reference video`}
                          title="Watch reference video"
                          className={cn(
                            "min-w-[38px] min-h-[44px] sm:min-w-[32px] sm:min-h-[34px] rounded-lg flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                            isDark
                              ? "text-orange-400 hover:text-orange-300 hover:bg-orange-500/15"
                              : "text-orange-600 hover:text-orange-700 hover:bg-orange-50",
                          )}
                        >
                          <Play
                            size={13}
                            strokeWidth={2.5}
                            className="fill-current"
                          />
                        </button>
                      );
                    })()}
                    {resolvedItems.length > 1 && (
                      <>
                        <button
                          type="button"
                          disabled={isFirst}
                          onClick={() => moveCourse(idx, -1)}
                          aria-label={`Move ${course.name} earlier in circuit`}
                          title="Move stop up"
                          className={cn(
                            "min-w-[36px] min-h-[44px] sm:min-w-[30px] sm:min-h-[34px] rounded-lg flex items-center justify-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                            isFirst
                              ? "opacity-25 cursor-not-allowed"
                              : isDark
                                ? "text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
                                : "text-zinc-500 hover:text-black hover:bg-black/5 cursor-pointer",
                          )}
                        >
                          <ChevronUp size={14} strokeWidth={2.5} />
                        </button>
                        <button
                          type="button"
                          disabled={isLast}
                          onClick={() => moveCourse(idx, 1)}
                          aria-label={`Move ${course.name} later in circuit`}
                          title="Move stop down"
                          className={cn(
                            "min-w-[36px] min-h-[44px] sm:min-w-[30px] sm:min-h-[34px] rounded-lg flex items-center justify-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                            isLast
                              ? "opacity-25 cursor-not-allowed"
                              : isDark
                                ? "text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
                                : "text-zinc-500 hover:text-black hover:bg-black/5 cursor-pointer",
                          )}
                        >
                          <ChevronDown size={14} strokeWidth={2.5} />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        openSubmitModal({
                          courseName: course.name,
                          location: formatLocation(course) || undefined,
                        })
                      }
                      aria-label={`Submit run on ${course.name}`}
                      title="Submit run"
                      className={cn(
                        "min-w-[40px] min-h-[44px] sm:min-w-[34px] sm:min-h-[34px] rounded-lg flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                        isDark
                          ? "text-white hover:bg-white/10"
                          : "text-zinc-700 hover:text-black hover:bg-black/5",
                      )}
                    >
                      <Plus size={15} strokeWidth={2.5} />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeCourse(upperName)}
                      aria-label={`Remove ${course.name} from session circuit`}
                      className={cn(
                        "min-w-[40px] min-h-[44px] sm:min-w-[34px] sm:min-h-[34px] rounded-lg flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                        isDark
                          ? "text-zinc-400 hover:text-white hover:bg-white/10"
                          : "text-zinc-500 hover:text-black hover:bg-black/5",
                      )}
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>
              );
            },
          )}

          {resolvedItems.length < MAX_SESSION_QUEUE_COURSES && (
            <div className="px-3 sm:px-4 pt-3 pb-2 border-t-0">
              <button
                type="button"
                onClick={onClose}
                className={cn(
                  "w-full min-h-[44px] px-4 rounded-xl border border-dashed inline-flex items-center justify-center gap-1.5 text-[11px] font-display font-black uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isDark
                    ? "border-white/15 text-zinc-400 hover:text-white hover:border-white/30 hover:bg-white/[0.03]"
                    : "border-black/15 text-zinc-600 hover:text-zinc-950 hover:border-black/30 hover:bg-black/[0.03]",
                )}
              >
                <Plus size={14} strokeWidth={2.5} />
                <span>ADD MORE COURSES</span>
              </button>
            </div>
          )}
        </div>
        )}
      </div>
    );
  },
);
