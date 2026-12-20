import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  X,
  ChevronRight,
  MapPin,
  Timer,
  CheckCircle2,
  TrendingUp,
  Navigation,
  Plus,
  Check,
} from "lucide-react";
import type { CourseData } from "../../../types";
import type { CourseBoostTarget } from "../../../lib/asr-simulation";
import { cn, formatLocation, getCombinedFlags } from "../../../lib/asr-utils";
import { useModalBehavior } from "../../../hooks/useModalBehavior";
import { useSwipeSheet } from "../../../hooks/useSwipeSheet";
import {
  prefetchCourseDetail,
  cancelPrefetchCourseDetail,
} from "../../../hooks/useASRData";
import { useSessionQueueStore } from "../../../store/useSessionQueueStore";

export type StackedCourseItem = CourseData & { distanceKm?: number };
type SpotSortMode = "runs" | "boost" | "unrun" | "short";

function parseCourseLengthM(raw?: string): number | null {
  if (!raw) return null;
  const m = String(raw).match(/(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const v = parseFloat(m[1]);
  return Number.isFinite(v) && v > 0 ? v : null;
}

interface StackedSpotPickerProps {
  courses: StackedCourseItem[];
  onSelect: (course: StackedCourseItem) => void;
  onClose: () => void;
  theme: "light" | "dark";
  clearedSet?: Set<string>;
  hasPinnedPlayer?: boolean;
  pinnedBoostMap?: Record<string, CourseBoostTarget>;
}

export const StackedSpotPicker = React.memo(
  ({
    courses,
    onSelect,
    onClose,
    theme,
    clearedSet,
    hasPinnedPlayer = false,
    pinnedBoostMap,
  }: StackedSpotPickerProps) => {
    const isOpen = courses.length > 0;
    const containerRef = useRef<HTMLDivElement>(null);
    const scrollRef = useRef<HTMLDivElement>(null);
    const backdropRef = useRef<HTMLDivElement>(null);
    const queuedCourses = useSessionQueueStore((s) => s.queuedCourses);
    const toggleCourse = useSessionQueueStore((s) => s.toggleCourse);
    const [spotSort, setSpotSort] = useState<SpotSortMode>("runs");
    const [capRejectedUpper, setCapRejectedUpper] = useState<string | null>(null);

    useEffect(() => {
      if (!isOpen) {
        setSpotSort("runs");
        setCapRejectedUpper(null);
      }
    }, [isOpen]);

    useEffect(() => {
      if (!capRejectedUpper) return;
      const timer = window.setTimeout(() => setCapRejectedUpper(null), 2400);
      return () => window.clearTimeout(timer);
    }, [capRejectedUpper]);

    useModalBehavior(isOpen, onClose, containerRef, { enableBackClose: true });

    const swipeHandlers = useSwipeSheet({
      panelRef: containerRef,
      scrollRef,
      backdropRef,
      enabled: isOpen,
      maxWidthPx: 640,
      dismissDistancePx: 85,
      dismissVelocityPxPerMs: 0.45,
      onDismiss: onClose,
    });

    const spotCapabilities = useMemo(() => {
      let hasBoost = false;
      let hasUnrun = false;
      let hasLengths = false;
      for (const c of courses) {
        const upper = (c.name || "").toUpperCase();
        if (hasPinnedPlayer && pinnedBoostMap?.[upper]) hasBoost = true;
        if (hasPinnedPlayer && !clearedSet?.has(upper)) hasUnrun = true;
        if (parseCourseLengthM(c.length) !== null) hasLengths = true;
      }
      return { hasBoost, hasUnrun, hasLengths };
    }, [courses, hasPinnedPlayer, pinnedBoostMap, clearedSet]);

    const displayedCourses = useMemo(() => {
      if (courses.length < 3 || spotSort === "runs") {
        return [...courses].sort(
          (a, b) =>
            Number(b.totalAllTimeRuns || b.totalRuns || 0) -
            Number(a.totalAllTimeRuns || a.totalRuns || 0),
        );
      }
      if (spotSort === "boost") {
        const boosted = courses.filter((c) =>
          Boolean(pinnedBoostMap?.[(c.name || "").toUpperCase()]),
        );
        const pool = boosted.length > 0 ? boosted : courses;
        return [...pool].sort((a, b) => {
          const ga =
            pinnedBoostMap?.[(a.name || "").toUpperCase()]?.realisticLqGain || 0;
          const gb =
            pinnedBoostMap?.[(b.name || "").toUpperCase()]?.realisticLqGain || 0;
          return gb - ga;
        });
      }
      if (spotSort === "unrun") {
        const unrun = courses.filter(
          (c) => !clearedSet?.has((c.name || "").toUpperCase()),
        );
        return unrun.length > 0 ? unrun : courses;
      }
      return [...courses].sort((a, b) => {
        const la = parseCourseLengthM(a.length) ?? Number.POSITIVE_INFINITY;
        const lb = parseCourseLengthM(b.length) ?? Number.POSITIVE_INFINITY;
        return la - lb;
      });
    }, [courses, spotSort, pinnedBoostMap, clearedSet]);

    if (!isOpen) return null;

    const first = courses[0];
    const spotLocation = formatLocation(first);

    const sortButtons: Array<{ id: SpotSortMode; label: string }> = [
      { id: "runs", label: "RUNS" },
      ...(spotCapabilities.hasBoost
        ? [{ id: "boost" as const, label: "BOOST" }]
        : []),
      ...(spotCapabilities.hasUnrun
        ? [{ id: "unrun" as const, label: "UNRUN" }]
        : []),
      ...(spotCapabilities.hasLengths
        ? [{ id: "short" as const, label: "SHORT" }]
        : []),
    ];

    const modalTree = (
      <div
        className="fixed inset-0 z-[125] flex items-end sm:items-center justify-center p-0 sm:p-6 pointer-events-auto"
        role="dialog"
        aria-modal="true"
        aria-label="Co-located courses at this spot"
      >
        <div
          ref={backdropRef}
          className="absolute inset-0 bg-black/55 sm:backdrop-blur-xs asr-backdrop-in touch-none"
          onClick={onClose}
          aria-hidden="true"
        />

        <div
          ref={containerRef}
          tabIndex={-1}
          {...swipeHandlers}
          className={cn(
            "relative w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[75dvh] outline-none asr-sheet-in pb-[env(safe-area-inset-bottom)]",
            theme === "dark"
              ? "bg-zinc-950 text-zinc-100 border-white/[0.08]"
              : "bg-white text-zinc-900 border-black/[0.08]",
          )}
        >
          {/* Swipe Handle + Header */}
          <div data-swipe-handle="true" className="shrink-0 touch-none">
            <div className="sm:hidden flex justify-center pt-2.5 pb-0.5" aria-hidden="true">
              <div
                className={cn(
                  "w-10 h-1 rounded-full",
                  theme === "dark" ? "bg-white/20" : "bg-black/15",
                )}
              />
            </div>
            <div
              className={cn(
                "flex items-center justify-between gap-3 px-5 py-3.5 border-b shrink-0",
                theme === "dark" ? "border-white/[0.08]" : "border-black/[0.08]",
              )}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-orange-500">
                  <MapPin size={12} className="shrink-0" />
                  <span>{courses.length} Courses Here</span>
                </div>
                <div className="text-xs font-bold opacity-65 truncate mt-0.5">
                  {spotLocation}
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close spot picker"
                className={cn(
                  "min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  theme === "dark"
                    ? "text-zinc-400 hover:text-white hover:bg-white/10"
                    : "text-zinc-500 hover:text-zinc-900 hover:bg-black/5",
                )}
              >
                <X size={18} strokeWidth={2.5} />
              </button>
            </div>
          </div>

          {/* Multi-course spot triage bar when 3+ courses share a spot */}
          {courses.length >= 3 && sortButtons.length > 1 && (
            <div
              className={cn(
                "flex items-center gap-1.5 px-4 py-2 border-b shrink-0 overflow-x-auto overflow-y-hidden overscroll-x-contain no-scrollbar",
                theme === "dark" ? "border-white/[0.06]" : "border-black/[0.06]",
              )}
            >
              {sortButtons.map((btn) => {
                const active = spotSort === btn.id;
                return (
                  <button
                    key={btn.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSpotSort(btn.id)}
                    className={cn(
                      "min-h-[44px] sm:min-h-[30px] px-2.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 shrink-0",
                      active
                        ? "bg-orange-600 text-white"
                        : theme === "dark"
                          ? "bg-zinc-900 text-zinc-400 hover:text-white"
                          : "bg-zinc-100 text-zinc-600 hover:text-black",
                    )}
                  >
                    {btn.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Course Rows */}
          <div
            ref={scrollRef}
            className={cn(
              "flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y",
              theme === "dark" ? "divide-white/[0.06]" : "divide-black/[0.06]",
            )}
          >
            {displayedCourses.map((c) => {
              const runs = Number(c.totalAllTimeRuns || c.totalRuns || 0);
              const flag = getCombinedFlags(c).trim();
              const upperName = (c.name || "").toUpperCase();
              const isCleared = Boolean(hasPinnedPlayer && clearedSet?.has(upperName));
              const isQueued = queuedCourses.includes(upperName);
              const boostTarget = hasPinnedPlayer ? pinnedBoostMap?.[upperName] : undefined;
              const lengthM = parseCourseLengthM(c.length);
              const mRec =
                typeof c.allTimeMRecord === "number" && c.allTimeMRecord > 0
                  ? c.allTimeMRecord
                  : typeof c.mRecord === "number" && c.mRecord > 0
                    ? c.mRecord
                    : null;
              const fRec =
                typeof c.allTimeFRecord === "number" && c.allTimeFRecord > 0
                  ? c.allTimeFRecord
                  : typeof c.fRecord === "number" && c.fRecord > 0
                    ? c.fRecord
                    : null;

              const coords = c.parsedCoords;
              const directionsUrl =
                Array.isArray(coords) &&
                coords.length === 2 &&
                Number.isFinite(coords[0]) &&
                Number.isFinite(coords[1])
                  ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${coords[0]},${coords[1]}`)}&travelmode=walking`
                  : null;

              return (
                <div
                  key={c.name}
                  className={cn(
                    "w-full flex items-center transition-colors",
                    theme === "dark"
                      ? "hover:bg-white/[0.04]"
                      : "hover:bg-black/[0.03]",
                  )}
                >
                  <button
                    type="button"
                    onMouseEnter={() => prefetchCourseDetail(c.name)}
                    onMouseLeave={() => cancelPrefetchCourseDetail(c.name)}
                    onFocus={() => prefetchCourseDetail(c.name)}
                    onClick={() => {
                      onClose();
                      onSelect(c);
                    }}
                    className={cn(
                      "flex-1 min-w-0 min-h-[60px] pl-4 pr-2 py-3 flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500",
                      theme === "dark"
                        ? "active:bg-white/[0.07]"
                        : "active:bg-black/[0.06]",
                    )}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={cn(
                          "w-11 h-11 rounded-xl flex flex-col items-center justify-center shrink-0",
                          boostTarget
                            ? "bg-amber-500 text-black"
                            : isCleared
                              ? "bg-emerald-600 text-white"
                              : "bg-orange-600 text-white",
                        )}
                      >
                        <span className="font-mono text-xs font-black leading-none tabular-nums">
                          {runs}
                        </span>
                        <span className="text-[10px] font-black uppercase leading-none opacity-85 mt-0.5">
                          {runs === 1 ? "RUN" : "RUNS"}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {flag && <span className="text-xs leading-none shrink-0">{flag}</span>}
                          <span className="text-sm font-black uppercase tracking-tight truncate">
                            {c.name}
                          </span>
                          {boostTarget ? (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-500 font-mono text-[10px] font-black uppercase tabular-nums shrink-0">
                              <TrendingUp size={10} />
                              +{boostTarget.realisticLqGain.toFixed(2)} LQ
                            </span>
                          ) : isCleared ? (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-500 font-mono text-[10px] font-black uppercase shrink-0">
                              <CheckCircle2 size={10} />
                              RUN
                            </span>
                          ) : null}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums opacity-65 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5">
                          {lengthM !== null && <span>{Math.round(lengthM)}m</span>}
                          {mRec !== null && (
                            <span className="inline-flex items-center gap-1">
                              <Timer size={10} className="text-orange-500" />
                              <span>M {mRec.toFixed(2)}</span>
                            </span>
                          )}
                          {fRec !== null && <span>W {fRec.toFixed(2)}</span>}
                          {typeof c.distanceKm === "number" && (
                            <span className="text-orange-500 font-bold opacity-100">
                              {c.distanceKm.toFixed(2)} KM
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <ChevronRight size={16} className="opacity-40 shrink-0" />
                  </button>

                  <button
                    type="button"
                    aria-pressed={isQueued}
                    aria-label={
                      isQueued
                        ? `Remove ${c.name} from session queue`
                        : `Add ${c.name} to session queue`
                    }
                    title={
                      capRejectedUpper === upperName
                        ? "Queue full (12/12 max)"
                        : isQueued
                          ? "Queued for session"
                          : "Add to session queue"
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      const ok = toggleCourse(c.name);
                      if (!isQueued && !ok) {
                        setCapRejectedUpper(upperName);
                      } else {
                        setCapRejectedUpper(null);
                      }
                    }}
                    className={cn(
                      "min-w-[44px] min-h-[44px] px-1.5 rounded-xl flex items-center justify-center shrink-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                      capRejectedUpper === upperName
                        ? "text-amber-500 bg-amber-500/15 font-mono text-[10px] font-black"
                        : isQueued
                          ? "text-orange-500 bg-orange-500/15"
                          : theme === "dark"
                            ? "text-zinc-400 hover:text-orange-400 hover:bg-orange-500/15"
                            : "text-zinc-500 hover:text-orange-700 hover:bg-orange-500/10",
                    )}
                  >
                    {capRejectedUpper === upperName ? (
                      <span>12/12</span>
                    ) : isQueued ? (
                      <Check size={15} strokeWidth={2.5} />
                    ) : (
                      <Plus size={16} strokeWidth={2.5} />
                    )}
                  </button>

                  {directionsUrl && (
                    <a
                      href={directionsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Walking directions to ${c.name}`}
                      title="Walking directions in Google Maps"
                      className={cn(
                        "min-w-[44px] min-h-[44px] mr-1.5 rounded-xl flex items-center justify-center shrink-0 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                        theme === "dark"
                          ? "text-zinc-400 hover:text-orange-400 hover:bg-orange-500/15"
                          : "text-zinc-500 hover:text-orange-700 hover:bg-orange-500/10",
                      )}
                    >
                      <Navigation size={15} strokeWidth={2.5} />
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );

    return typeof document !== "undefined"
      ? createPortal(modalTree, document.body)
      : modalTree;
  },
);

