import React, { useEffect, useMemo, useState } from "react";
import {
  ListChecks,
  ChevronDown,
  ChevronUp,
  Route,
  X,
  Navigation,
  Plus,
  Trash2,
  CheckCircle2,
} from "lucide-react";
import {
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
  computeCircuitDistanceKm,
  computeDistanceKm,
  optimizeNearestNeighborCircuit,
} from "../../../lib/geo-utils";
import { cn, formatLocation, getCombinedFlags } from "../../../lib/asr-utils";
import type { CourseData } from "../../../types";

function parseMeters(raw?: string): number {
  if (!raw) return 0;
  const match = String(raw).match(/(\d+(?:\.\d+)?)/);
  if (!match) return 0;
  const val = parseFloat(match[1]);
  return Number.isFinite(val) && val > 0 ? val : 0;
}

interface SessionQueuePanelProps {
  theme: "light" | "dark";
  clearedSet?: Set<string>;
  hasPinnedPlayer?: boolean;
  onSelectCourse: (course: CourseData) => void;
}

export const SessionQueuePanel = React.memo(
  ({
    theme,
    clearedSet,
    hasPinnedPlayer = false,
    onSelectCourse,
  }: SessionQueuePanelProps) => {
    const queuedCourses = useSessionQueueStore((s) => s.queuedCourses);
    const lastCapRejectedAt = useSessionQueueStore((s) => s.lastCapRejectedAt);
    const removeCourse = useSessionQueueStore((s) => s.removeCourse);
    const reorderQueue = useSessionQueueStore((s) => s.reorderQueue);
    const clearQueue = useSessionQueueStore((s) => s.clearQueue);
    const cMet = useDataStore((s) => s.cMet);
    const masterCourseList = useDataStore((s) => s.masterCourseList);
    const userLocation = useAppStore((s) => s.userLocation);
    const openSubmitModal = useAppStore((s) => s.openSubmitModal);
    const [expanded, setExpanded] = useState(false);
    const [showCapNotice, setShowCapNotice] = useState(false);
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

    const resolvedItems = useMemo(() => {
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
        return {
          upperName,
          course,
          distanceKm,
          meters,
          isCleared,
        };
      });
    }, [queuedCourses, masterCourseList, cMet, userLocation, hasPinnedPlayer, clearedSet]);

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

      let routeUrl: string | null = null;
      if (validCoords.length === 1) {
        const [lat, lng] = validCoords[0];
        routeUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}&travelmode=walking`;
      } else if (validCoords.length >= 2) {
        const dest = validCoords[validCoords.length - 1];
        const waypoints = validCoords
          .slice(0, -1)
          .map(([lat, lng]) => `${lat},${lng}`)
          .join("|");
        routeUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${dest[0]},${dest[1]}`)}&waypoints=${encodeURIComponent(waypoints)}&travelmode=walking`;
      }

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

      return {
        totalMeters,
        clearedCount,
        routeUrl,
        circuitKm,
        validCoordCount: validCoords.length,
        optimizedNames,
        canOptimize,
      };
    }, [resolvedItems, userLocation, queuedCourses]);

    if (resolvedItems.length === 0) return null;

    const subtitleParts: string[] = [];
    if (summary.totalMeters > 0) {
      subtitleParts.push(`${Math.round(summary.totalMeters)}m sprint`);
    }
    if (summary.circuitKm > 0) {
      subtitleParts.push(`${summary.circuitKm.toFixed(2)} km circuit`);
    }

    return (
      <div
        className={cn(
          "mb-2 rounded-2xl border overflow-hidden transition-colors",
          isDark
            ? "bg-zinc-950/90 border-orange-500/30"
            : "bg-orange-50/50 border-orange-500/30",
        )}
      >
        <div className="flex items-center justify-between gap-1.5 px-3 py-1.5">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="flex-1 min-w-0 min-h-[44px] sm:min-h-[36px] flex items-center justify-between gap-2 text-left cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-xl"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-6 h-6 rounded-lg bg-orange-600 text-white flex items-center justify-center shrink-0">
                <ListChecks size={13} strokeWidth={2.5} />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-orange-500">
                  <span>
                    Session Queue · {resolvedItems.length}/{MAX_SESSION_QUEUE_COURSES}
                  </span>
                  {hasPinnedPlayer && (
                    <span className="opacity-75 font-mono tabular-nums">
                      ({summary.clearedCount}/{resolvedItems.length} RUN)
                    </span>
                  )}
                </div>
                <div
                  className={cn(
                    "text-[11px] font-mono tabular-nums truncate",
                    showCapNotice ? "text-amber-500 font-bold opacity-100" : "opacity-70",
                  )}
                  role={showCapNotice ? "status" : undefined}
                >
                  {showCapNotice
                    ? `Queue full (${MAX_SESSION_QUEUE_COURSES}/${MAX_SESSION_QUEUE_COURSES} max) — remove a stop first`
                    : subtitleParts.length > 0
                      ? subtitleParts.join(" · ")
                      : "Tap to plan your course route"}
                </div>
              </div>
            </div>
            {expanded ? (
              <ChevronUp size={15} className="opacity-60 shrink-0" />
            ) : (
              <ChevronDown size={15} className="opacity-60 shrink-0" />
            )}
          </button>

          {summary.canOptimize && (
            <button
              type="button"
              onClick={() => reorderQueue(summary.optimizedNames)}
              aria-label="Optimize walking route order across queued courses"
              title="Reorder stops into shortest nearest-neighbor circuit"
              className={cn(
                "min-h-[44px] sm:min-h-[34px] px-2.5 rounded-xl border text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 shrink-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                isDark
                  ? "bg-zinc-900 border-orange-500/35 text-orange-400 hover:bg-orange-500/15"
                  : "bg-white border-orange-500/35 text-orange-600 hover:bg-orange-50",
              )}
            >
              <Route size={11} strokeWidth={2.5} />
              <span>Optimize</span>
            </button>
          )}

          {summary.routeUrl && (
            <a
              href={summary.routeUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open walking route for queued courses in Google Maps"
              title="Open multi-stop walking route"
              className="min-h-[44px] sm:min-h-[34px] px-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 shrink-0 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
            >
              <Navigation size={11} strokeWidth={2.5} />
              <span>Route</span>
            </a>
          )}
        </div>

        {expanded && (
          <div
            className={cn(
              "border-t divide-y",
              isDark
                ? "border-white/[0.08] divide-white/[0.06]"
                : "border-black/[0.08] divide-black/[0.06]",
            )}
          >
            {resolvedItems.map(({ upperName, course, distanceKm, meters, isCleared }, idx) => {
              const flag = getCombinedFlags(course).trim();
              const mRec = course.allTimeMRecord || course.mRecord || null;
              return (
                <div
                  key={upperName}
                  className="flex items-center justify-between gap-1.5 px-3 py-2"
                >
                  <button
                    type="button"
                    onMouseEnter={() => prefetchCourseDetail(course.name)}
                    onMouseLeave={() => cancelPrefetchCourseDetail(course.name)}
                    onFocus={() => prefetchCourseDetail(course.name)}
                    onClick={() => onSelectCourse(course)}
                    className="flex-1 min-w-0 min-h-[44px] flex items-center gap-2.5 text-left cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-lg"
                  >
                    <span className="font-mono text-[11px] font-black text-orange-500 w-4 shrink-0 tabular-nums">
                      {idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {flag && <span className="text-xs shrink-0">{flag}</span>}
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
                      <div className="text-[10px] font-mono tabular-nums opacity-65 flex flex-wrap items-center gap-x-2">
                        {meters > 0 && <span>{Math.round(meters)}m</span>}
                        {typeof mRec === "number" && mRec > 0 && (
                          <span>CR {mRec.toFixed(2)}s</span>
                        )}
                        {typeof distanceKm === "number" && (
                          <span className="text-orange-500 font-bold opacity-100">
                            {distanceKm.toFixed(2)} KM
                          </span>
                        )}
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-0.5 shrink-0">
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
                        "min-w-[44px] min-h-[44px] sm:min-w-[34px] sm:min-h-[34px] rounded-lg flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                        isDark
                          ? "text-orange-400 hover:bg-orange-500/15"
                          : "text-orange-600 hover:bg-orange-500/10",
                      )}
                    >
                      <Plus size={15} strokeWidth={2.5} />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeCourse(upperName)}
                      aria-label={`Remove ${course.name} from session queue`}
                      className={cn(
                        "min-w-[44px] min-h-[44px] sm:min-w-[34px] sm:min-h-[34px] rounded-lg flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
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
            })}

            <div className="px-3 py-2 flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                {summary.validCoordCount >= 2 && !summary.canOptimize
                  ? "Shortest circuit active · up to 12 stops"
                  : "Up to 12 courses saved locally"}
              </span>
              <button
                type="button"
                onClick={clearQueue}
                className={cn(
                  "min-h-[44px] sm:min-h-[30px] px-2.5 rounded-lg inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isDark
                    ? "text-zinc-400 hover:text-red-400 hover:bg-red-500/10"
                    : "text-zinc-600 hover:text-red-600 hover:bg-red-50",
                )}
              >
                <Trash2 size={11} />
                <span>Clear Queue</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  },
);

