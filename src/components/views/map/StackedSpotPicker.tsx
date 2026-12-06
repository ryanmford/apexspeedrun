import React, { useRef } from "react";
import { X, ChevronRight, MapPin, Timer, CheckCircle2, TrendingUp, Navigation } from "lucide-react";
import type { CourseData } from "../../../types";
import type { CourseBoostTarget } from "../../../lib/asr-data-compute";
import { cn, formatLocation, getCombinedFlags } from "../../../lib/asr-utils";
import { useModalBehavior } from "../../../hooks/useModalBehavior";
import { useSwipeSheet } from "../../../hooks/useSwipeSheet";
import {
  prefetchCourseDetail,
  cancelPrefetchCourseDetail,
} from "../../../hooks/useASRData";

export type StackedCourseItem = CourseData & { distanceKm?: number };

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

    if (!isOpen) return null;

    const first = courses[0];
    const spotLocation = formatLocation(first);

    return (
      <div
        className="fixed inset-0 z-[125] flex items-end sm:items-center justify-center p-0 sm:p-6 pointer-events-auto"
        role="dialog"
        aria-modal="true"
        aria-label="Co-located courses at this spot"
      >
        <div
          ref={backdropRef}
          className="absolute inset-0 bg-black/55 sm:backdrop-blur-xs asr-backdrop-in"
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
                <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-blue-500">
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
                  "min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                  theme === "dark"
                    ? "text-zinc-400 hover:text-white hover:bg-white/10"
                    : "text-zinc-500 hover:text-zinc-900 hover:bg-black/5",
                )}
              >
                <X size={18} strokeWidth={2.5} />
              </button>
            </div>
          </div>

          {/* Course Rows */}
          <div
            ref={scrollRef}
            className={cn(
              "flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y",
              theme === "dark" ? "divide-white/[0.06]" : "divide-black/[0.06]",
            )}
          >
            {courses.map((c) => {
              const runs = Number(c.totalAllTimeRuns || c.totalRuns || 0);
              const flag = getCombinedFlags(c).trim();
              const upperName = (c.name || "").toUpperCase();
              const isCleared = Boolean(hasPinnedPlayer && clearedSet?.has(upperName));
              const boostTarget = hasPinnedPlayer ? pinnedBoostMap?.[upperName] : undefined;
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
                      "flex-1 min-w-0 min-h-[60px] pl-4 pr-2 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500",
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
                              : "bg-blue-600 text-white",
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
                              +{boostTarget.lqGainToWr.toFixed(2)} LQ
                            </span>
                          ) : isCleared ? (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-500 font-mono text-[10px] font-black uppercase shrink-0">
                              <CheckCircle2 size={10} />
                              RUN
                            </span>
                          ) : null}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums opacity-65 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5">
                          {mRec !== null && (
                            <span className="inline-flex items-center gap-1">
                              <Timer size={10} className="text-blue-500" />
                              <span>M {mRec.toFixed(2)}s</span>
                            </span>
                          )}
                          {fRec !== null && (
                            <span>W {fRec.toFixed(2)}s</span>
                          )}
                          {typeof c.distanceKm === "number" && (
                            <span className="text-blue-500 font-bold opacity-100">
                              {c.distanceKm.toFixed(2)} KM
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <ChevronRight size={16} className="opacity-40 shrink-0" />
                  </button>
                  {directionsUrl && (
                    <a
                      href={directionsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Walking directions to ${c.name}`}
                      title="Walking directions in Google Maps"
                      className={cn(
                        "min-w-[44px] min-h-[44px] mr-2 rounded-xl flex items-center justify-center shrink-0 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                        theme === "dark"
                          ? "text-zinc-400 hover:text-blue-400 hover:bg-blue-500/15"
                          : "text-zinc-500 hover:text-blue-700 hover:bg-blue-500/10",
                      )}
                    >
                      <Navigation size={15} strokeWidth={2.3} />
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  },
);
