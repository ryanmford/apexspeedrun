import React, { useRef } from "react";
import { X, ChevronRight, MapPin, Timer } from "lucide-react";
import type { CourseData } from "../../../types";
import { cn, formatLocation, getCombinedFlags } from "../../../lib/asr-utils";
import { useModalBehavior } from "../../../hooks/useModalBehavior";

export type StackedCourseItem = CourseData & { distanceKm?: number };

interface StackedSpotPickerProps {
  courses: StackedCourseItem[];
  onSelect: (course: StackedCourseItem) => void;
  onClose: () => void;
  theme: "light" | "dark";
}

export const StackedSpotPicker = React.memo(
  ({ courses, onSelect, onClose, theme }: StackedSpotPickerProps) => {
    const isOpen = courses.length > 0;
    const containerRef = useRef<HTMLDivElement>(null);

    useModalBehavior(isOpen, onClose, containerRef);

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
          className="absolute inset-0 bg-black/55 backdrop-blur-xs asr-backdrop-in"
          onClick={onClose}
          aria-hidden="true"
        />

        <div
          ref={containerRef}
          tabIndex={-1}
          className={cn(
            "relative w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border shadow-2xl overflow-hidden flex flex-col max-h-[75dvh] outline-none asr-sheet-in pb-[env(safe-area-inset-bottom)]",
            theme === "dark"
              ? "bg-zinc-950 text-zinc-100 border-white/12"
              : "bg-white text-zinc-900 border-black/10",
          )}
        >
          {/* Header */}
          <div
            className={cn(
              "flex items-center justify-between gap-3 px-5 py-4 border-b shrink-0",
              theme === "dark" ? "border-white/10" : "border-black/8",
            )}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-blue-500">
                <MapPin size={12} className="shrink-0" />
                <span>{courses.length} Courses At This Spot</span>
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
                "min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                theme === "dark"
                  ? "text-zinc-400 hover:text-white hover:bg-white/10"
                  : "text-zinc-500 hover:text-zinc-900 hover:bg-black/5",
              )}
            >
              <X size={18} strokeWidth={2.5} />
            </button>
          </div>

          {/* Course Rows */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-1.5">
            {courses.map((c) => {
              const runs = Number(c.totalAllTimeRuns || c.totalRuns || 0);
              const flag = getCombinedFlags(c).trim();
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

              return (
                <button
                  key={c.name}
                  type="button"
                  onClick={() => {
                    onClose();
                    onSelect(c);
                  }}
                  className={cn(
                    "w-full min-h-[56px] px-3.5 py-2.5 rounded-2xl border flex items-center justify-between gap-3 text-left transition-all active:scale-[0.98] outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                    theme === "dark"
                      ? "bg-white/[0.03] border-white/8 hover:bg-white/[0.07]"
                      : "bg-zinc-50 border-black/6 hover:bg-zinc-100",
                  )}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl flex flex-col items-center justify-center bg-blue-600 text-white shrink-0 shadow-xs">
                      <span className="font-mono text-xs font-black leading-none tabular-nums">
                        {runs}
                      </span>
                      <span className="text-[7px] font-black uppercase tracking-wider opacity-85 mt-0.5">
                        {runs === 1 ? "RUN" : "RUNS"}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {flag && <span className="text-xs leading-none shrink-0">{flag}</span>}
                        <span className="text-sm font-black uppercase tracking-tight truncate">
                          {c.name}
                        </span>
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
              );
            })}
          </div>
        </div>
      </div>
    );
  },
);
