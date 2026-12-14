import React, {
  useMemo,
  useState,
  useEffect,
  useRef,
  useDeferredValue,
} from "react";
import { Trophy, ArrowRight, X } from "lucide-react";
import { cn, normalizeForSearch } from "../../lib/asr-utils";
import { PlayerProfile, ASRDataContext } from "../../types";
import {
  getDataWorker,
  retainDataWorker,
  releaseDataWorker,
} from "../../hooks/useASRData";
import { useDataStore } from "../../store/useDataStore";
import { ASRSearchInput } from "../common/ASRSearchInput";
import {
  buildSimulatorContext,
  computeSimulatedPlacement,
  computeOriginalRanks,
  computeSimulatedGlobalImpactFromContext,
  computeLiveLadderWindow,
} from "../../lib/asr-simulation";

type SimulatedGlobalImpact = ReturnType<typeof computeSimulatedGlobalImpactFromContext>;

const simContextKeyCache = new WeakMap<object, string>();
let nextSimContextSeq = 1;

interface LiveLadderEntry {
  pKey: string;
  name: string;
  time: number;
  rank: number | string;
  isMe?: boolean;
}

interface ASRWhatIfSliderProps {
  theme: "light" | "dark";
  courseRecord: number;
  records: Array<{
    pKey: string;
    time: number;
    pts: number;
    rank: number | string;
  }>;
  gender: "M" | "F";
  dataContext?: ASRDataContext;
  cName?: string;
  athletePool: PlayerProfile[];
  RollingNumber: React.FC<{ value: number; decimals?: number }>;
  pinnedPlayerKey?: string | null;
  contentMode?: "all-time" | "2026";
}

export const ASRWhatIfSlider = ({
  theme,
  courseRecord,
  records,
  gender,
  dataContext,
  cName,
  athletePool,
  RollingNumber,
  pinnedPlayerKey,
  contentMode = "all-time",
}: ASRWhatIfSliderProps) => {
  const storeLbSeason26 = useDataStore((s) => s.lbSeason26);
  const [rawTargetTime, setRawTargetTime] = useState<number>(() => {
    if (records.length > 0) {
      const times = records.map((r) => r.time).filter((t) => t > 0);
      times.sort((a, b) => a - b);
      return Number((times[Math.floor(times.length / 2)] || courseRecord).toFixed(2));
    }
    return courseRecord || 10;
  });
  const [selectedAthlete, setSelectedAthlete] = useState<PlayerProfile | null>(
    null,
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const prevGenderRef = useRef(gender);
  const userDismissedPinnedRef = useRef(false);

  useEffect(() => {
    const handleClickOutside = (e: PointerEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setIsSearching(false);
      }
    };
    document.addEventListener("pointerdown", handleClickOutside);
    return () => document.removeEventListener("pointerdown", handleClickOutside);
  }, []);

  const filteredAthletes = useMemo(() => {
    const poolToSort = [...athletePool].sort(
      (a, b) => (b.runs || 0) - (a.runs || 0),
    );
    if (!searchQuery) return poolToSort.slice(0, 5);
    const q = normalizeForSearch(searchQuery);
    return poolToSort
      .filter((p) => {
        if (!p.name) return false;
        const target = p.searchKey || normalizeForSearch(p.name);
        return target.includes(q);
      })
      .slice(0, 10);
  }, [athletePool, searchQuery]);

  const existingTime = useMemo(() => {
    if (!selectedAthlete || !records) return null;
    const rec = records.find((r) => r.pKey === selectedAthlete.pKey);
    return rec ? rec.time : null;
  }, [selectedAthlete, records]);

  useEffect(() => {
    const isGenderChange = prevGenderRef.current !== gender;
    if (isGenderChange) {
      if (records.length > 0) {
        const times = records.map((r) => r.time).filter((t) => t > 0);
        times.sort((a, b) => a - b);
        const median = times[Math.floor(times.length / 2)] || courseRecord;
        setRawTargetTime(Number(median.toFixed(2)));
      } else if (courseRecord > 0) {
        setRawTargetTime(Number(courseRecord.toFixed(2)));
      }
      setSelectedAthlete(null);
      userDismissedPinnedRef.current = false;
    }
    prevGenderRef.current = gender;
  }, [records, courseRecord, gender]);

  const activeModeLeaderboards = useMemo(
    () =>
      (contentMode === "2026"
        ? dataContext?.lbSeason26_Courses?.[gender] ||
          storeLbSeason26?.[gender] ||
          {}
        : dataContext?.lbAT_Courses?.[gender] || {}) as Record<
        string,
        Record<string, number>
      >,
    [
      contentMode,
      dataContext?.lbSeason26_Courses,
      dataContext?.lbAT_Courses,
      storeLbSeason26,
      gender,
    ],
  );

  // Keep selectedAthlete profile stats synchronized when switching All-Time <-> 2026
  const prevContentModeRef = useRef(contentMode);
  useEffect(() => {
    if (prevContentModeRef.current === contentMode) return;
    prevContentModeRef.current = contentMode;
    if (!selectedAthlete) return;
    const updated = athletePool.find((p) => p.pKey === selectedAthlete.pKey);
    if (updated) {
      setSelectedAthlete(updated);
      const lbExisting = (activeModeLeaderboards[cName || ""] || {})[
        updated.pKey
      ] as number | undefined;
      const recExisting = records.find((r) => r.pKey === updated.pKey)?.time;
      const existingT =
        typeof lbExisting === "number" && lbExisting > 0
          ? lbExisting
          : typeof recExisting === "number" && recExisting > 0
            ? recExisting
            : undefined;
      if (typeof existingT === "number" && existingT > 0) {
        setRawTargetTime(Number(existingT.toFixed(2)));
      }
    } else {
      setSelectedAthlete(null);
    }
  }, [
    contentMode,
    selectedAthlete,
    athletePool,
    activeModeLeaderboards,
    cName,
    records,
  ]);

  // Auto-hydrate pinned athlete when opening simulator in their division
  useEffect(() => {
    if (!pinnedPlayerKey || selectedAthlete || userDismissedPinnedRef.current) {
      return;
    }
    const pinnedMatch = athletePool.find((p) => p.pKey === pinnedPlayerKey);
    if (!pinnedMatch) return;
    setSelectedAthlete(pinnedMatch);
    const lbExisting = (activeModeLeaderboards[cName || ""] || {})[
      pinnedMatch.pKey
    ] as number | undefined;
    const recExisting = records.find((r) => r.pKey === pinnedMatch.pKey)?.time;
    const existingT =
      typeof lbExisting === "number" && lbExisting > 0
        ? lbExisting
        : typeof recExisting === "number" && recExisting > 0
          ? recExisting
          : undefined;
    if (typeof existingT === "number" && existingT > 0) {
      setRawTargetTime(Number(existingT.toFixed(2)));
    }
  }, [
    pinnedPlayerKey,
    selectedAthlete,
    athletePool,
    activeModeLeaderboards,
    cName,
    records,
  ]);

  const { minTime, maxTime } = useMemo(() => {
    if (!courseRecord) return { minTime: 0, maxTime: 0 };
    const minT = courseRecord * 0.8;
    const floorMax = courseRecord * 1.6;
    let maxT = courseRecord * 3;
    if (records.length > 0) {
      const absoluteMax = Math.max(...records.map((r) => r.time));
      maxT = Math.max(floorMax, Math.min(maxT, absoluteMax * 1.1));
    } else {
      maxT = courseRecord * 2.5;
    }
    if (existingTime && existingTime > 0) {
      maxT = Math.max(maxT, existingTime * 1.2);
    }
    return { minTime: minT, maxTime: maxT };
  }, [courseRecord, records, existingTime]);

  const computedTargetTime = useMemo(() => {
    const range = maxTime - minTime;
    const snapDist = range * 0.005;

    if (Math.abs(rawTargetTime - courseRecord) < snapDist) {
      if (
        existingTime &&
        Math.abs(rawTargetTime - existingTime) <
          Math.abs(rawTargetTime - courseRecord)
      ) {
        return existingTime;
      }
      return courseRecord;
    } else if (
      existingTime &&
      Math.abs(rawTargetTime - existingTime) < snapDist
    ) {
      return existingTime;
    }
    return rawTargetTime;
  }, [rawTargetTime, courseRecord, existingTime, maxTime, minTime]);

  const targetTime = computedTargetTime;
  const deferredTargetTime = useDeferredValue(targetTime);

  const simulatedPts =
    courseRecord && deferredTargetTime > 0
      ? Math.min(100, (courseRecord / deferredTargetTime) * 100)
      : 0;

  const simulatedPlacement = useMemo(() => {
    return computeSimulatedPlacement(deferredTargetTime, records, courseRecord);
  }, [deferredTargetTime, records, courseRecord]);

  const originalRanks = useMemo(() => {
    return computeOriginalRanks(athletePool);
  }, [athletePool]);

  const fullLeaderboards = activeModeLeaderboards;
  const hasFullLeaderboards = useMemo(
    () => Object.keys(fullLeaderboards).length > 0,
    [fullLeaderboards],
  );

  const simContextPayload = useMemo(
    () => ({
      courseName: cName || "",
      records,
      fullLeaderboards,
      athletePool,
      originalRanks,
    }),
    [cName, records, fullLeaderboards, athletePool, originalRanks],
  );

  let simContextKey = simContextKeyCache.get(simContextPayload);
  if (!simContextKey) {
    simContextKey = `sim-${nextSimContextSeq++}-${cName || ""}-${gender}`;
    simContextKeyCache.set(simContextPayload, simContextKey);
  }

  const [worker] = useState<Worker | null>(() => getDataWorker());

  useEffect(() => {
    if (!worker) return;
    retainDataWorker();
    return () => {
      releaseDataWorker();
    };
  }, [worker]);

  const localSimContext = useMemo(() => {
    if (worker) return null;
    return buildSimulatorContext(
      simContextPayload.courseName,
      simContextPayload.records,
      simContextPayload.fullLeaderboards,
      simContextPayload.athletePool,
      simContextPayload.originalRanks,
    );
  }, [simContextPayload, worker]);

  const recordTickPercents = useMemo(() => {
    const range = maxTime - minTime;
    if (range <= 0 || records.length === 0) return [];
    const seen = new Set<number>();
    const out: number[] = [];
    for (let i = 0; i < records.length; i++) {
      const raw = Math.min(
        100,
        Math.max(0, ((maxTime - records[i].time) / range) * 100),
      );
      const bucket = Math.round(raw * 2) / 2;
      if (!seen.has(bucket)) {
        seen.add(bucket);
        out.push(bucket);
      }
    }
    return out;
  }, [records, minTime, maxTime]);

  const [liveLadderWindow, setLiveLadderWindow] = useState<LiveLadderEntry[]>([]);
  const [globalImpact, setGlobalImpact] = useState<SimulatedGlobalImpact | null>(
    null,
  );

  // Pre-index course/division context once in the worker so slider ticks send ~120 bytes
  useEffect(() => {
    if (!worker) return;
    worker.postMessage({
      type: "INIT_SIM_CONTEXT",
      payload: {
        contextKey: simContextKey,
        ...simContextPayload,
      },
    });
  }, [simContextKey, simContextPayload, worker]);

  useEffect(() => {
    const myKey = selectedAthlete ? selectedAthlete.pKey : "SIMULATED_USER";
    const myName = selectedAthlete ? selectedAthlete.name : "YOU";

    if (!selectedAthlete || !hasFullLeaderboards) {
      setGlobalImpact(null);
    }

    if (!worker) {
      setLiveLadderWindow(
        computeLiveLadderWindow(
          records,
          myKey,
          myName,
          deferredTargetTime,
          simulatedPts,
          athletePool,
          courseRecord,
        ),
      );
      setGlobalImpact(
        selectedAthlete && cName && hasFullLeaderboards && localSimContext
          ? computeSimulatedGlobalImpactFromContext(
              localSimContext,
              selectedAthlete,
              deferredTargetTime,
              courseRecord,
            )
          : null,
      );
      return;
    }

    const reqId = Date.now() + Math.random().toString();
    const handleMessage = (e: MessageEvent) => {
      if (
        e.data?.type === "LIVE_LADDER_READY" &&
        e.data?.payload?.requestId === reqId
      ) {
        setLiveLadderWindow(e.data.payload.result);
        setGlobalImpact(hasFullLeaderboards ? (e.data.payload.globalImpact ?? null) : null);
        worker.removeEventListener("message", handleMessage);
      } else if (
        e.data?.type === "LIVE_LADDER_ERROR" &&
        e.data?.payload?.requestId === reqId
      ) {
        worker.removeEventListener("message", handleMessage);
      }
    };

    worker.addEventListener("message", handleMessage);
    worker.postMessage({
      type: "COMPUTE_LIVE_LADDER",
      payload: {
        requestId: reqId,
        contextKey: simContextKey,
        myKey,
        myName,
        deferredTargetTime,
        simulatedPts,
        courseRecord,
        selectedAthleteKey:
          selectedAthlete && cName && hasFullLeaderboards
            ? selectedAthlete.pKey
            : null,
      },
    });

    return () => {
      worker.removeEventListener("message", handleMessage);
    };
  }, [
    worker,
    simContextKey,
    localSimContext,
    records,
    selectedAthlete,
    deferredTargetTime,
    simulatedPts,
    athletePool,
    courseRecord,
    cName,
    hasFullLeaderboards,
  ]);

  const [popEffect, setPopEffect] = useState<"cr" | "pr" | null>(null);
  const prevBeatsCR = useRef(false);
  const prevBeatsPR = useRef(false);
  const popTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (popTimerRef.current !== null) clearTimeout(popTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const beatsCR = deferredTargetTime <= courseRecord;
    const beatsPR = !!existingTime && deferredTargetTime < existingTime;

    let shouldPop = false;
    let effectType: "cr" | "pr" | null = null;

    if (beatsCR && !prevBeatsCR.current) {
      shouldPop = true;
      effectType = "cr";
    } else if (beatsPR && !prevBeatsPR.current && !beatsCR) {
      shouldPop = true;
      effectType = "pr";
    }

    if (shouldPop && effectType) {
      if (typeof navigator !== "undefined" && navigator.vibrate)
        navigator.vibrate(15);
      setPopEffect(effectType);
      if (popTimerRef.current !== null) clearTimeout(popTimerRef.current);
      popTimerRef.current = setTimeout(() => {
        popTimerRef.current = null;
        setPopEffect(null);
      }, 500);
    }

    prevBeatsCR.current = beatsCR;
    prevBeatsPR.current = beatsPR;
  }, [deferredTargetTime, courseRecord, existingTime]);



  if (!courseRecord) return null;

  const isDark = theme === "dark";
  const isWR = targetTime <= courseRecord;
  const isPR = Boolean(existingTime && targetTime < existingTime);
  const timeSpan = Math.max(0.0001, maxTime - minTime);
  const progressPct = Math.min(
    100,
    Math.max(0, ((maxTime - targetTime) / timeSpan) * 100),
  );
  const crPct = Math.min(
    100,
    Math.max(0, ((maxTime - courseRecord) / timeSpan) * 100),
  );
  const prPct = existingTime
    ? Math.min(
        100,
        Math.max(0, ((maxTime - existingTime) / timeSpan) * 100),
      )
    : null;
  const sliderInputValue = Number(
    Math.min(maxTime, Math.max(minTime, maxTime + minTime - rawTargetTime)).toFixed(2),
  );

  return (
    <div className="flex flex-col gap-4">
      {dataContext && (
        <div className="flex flex-col gap-1.5 relative z-50">
          <span className="text-[10px] font-black uppercase tracking-widest text-zinc-500 px-0.5">
            Simulate Career LQ Impact For
          </span>
          {selectedAthlete ? (
            <div
              className={cn(
                "flex items-center justify-between px-3.5 py-2.5 rounded-xl border transition-colors",
                isDark
                  ? "bg-white/[0.02] border-white/[0.08]"
                  : "bg-white border-black/[0.08]",
              )}
            >
              <div className="flex flex-col min-w-0">
                <span className="text-sm font-black text-orange-500 uppercase truncate">
                  {selectedAthlete.name}
                </span>
                <span className="text-[10px] opacity-60 font-mono font-bold uppercase tracking-wider flex items-center gap-1.5 flex-wrap mt-0.5 tabular-nums">
                  <span>
                    {selectedAthlete.currentRank === "UR" ||
                    !selectedAthlete.currentRank
                      ? "UR"
                      : `#${selectedAthlete.currentRank}`}
                  </span>
                  <span className="opacity-40">·</span>
                  <span>LQ {(selectedAthlete.rating || 0).toFixed(2)}</span>
                  <span className="opacity-40">·</span>
                  <span>PTS {(selectedAthlete.pts || 0).toFixed(2)}</span>
                </span>
              </div>
              <button
                type="button"
                aria-label="Clear simulated athlete"
                onClick={() => {
                  userDismissedPinnedRef.current = true;
                  setSelectedAthlete(null);
                }}
                className="min-w-[44px] min-h-[44px] -mr-2 rounded-xl flex items-center justify-center opacity-60 hover:opacity-100 transition-opacity cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
              >
                <span className="w-6 h-6 rounded-lg bg-black/10 dark:bg-white/10 flex items-center justify-center">
                  <X size={12} className="text-black dark:text-white" />
                </span>
              </button>
            </div>
          ) : (
            <div ref={searchRef} className="relative">
              <ASRSearchInput
                value={searchQuery}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setSearchQuery(e.target.value)
                }
                onFocus={() => setIsSearching(true)}
                theme={theme}
                placeholder="search players..."
              />

              {isSearching && (
                <div
                  className={cn(
                    "absolute top-full left-0 right-0 mt-2 max-h-48 overflow-y-auto overscroll-none rounded-xl border shadow-xl flex flex-col divide-y asr-fade-in",
                    isDark
                      ? "bg-zinc-950 border-white/[0.1] divide-white/[0.06]"
                      : "bg-white border-black/[0.1] divide-black/[0.06]",
                  )}
                >
                  {filteredAthletes.length > 0 ? (
                    filteredAthletes.map((athlete) => (
                      <button
                        key={athlete.pKey}
                        type="button"
                        onClick={() => {
                          setSelectedAthlete(athlete);
                          setIsSearching(false);
                          setSearchQuery("");
                          const lbExisting = (activeModeLeaderboards[
                            cName || ""
                          ] || {})[athlete.pKey] as number | undefined;
                          const recExisting = records.find(
                            (r) => r.pKey === athlete.pKey,
                          )?.time;
                          const existingT =
                            typeof lbExisting === "number" && lbExisting > 0
                              ? lbExisting
                              : typeof recExisting === "number" && recExisting > 0
                                ? recExisting
                                : undefined;
                          if (typeof existingT === "number" && existingT > 0) {
                            setRawTargetTime(Number(existingT.toFixed(2)));
                          }
                        }}
                        className="flex items-center justify-between px-3 py-2 min-h-[44px] hover:bg-black/[0.04] dark:hover:bg-white/[0.04] text-left cursor-pointer"
                      >
                        <span className="text-sm font-bold truncate">
                          {athlete.name}
                        </span>
                        <span className="text-xs font-mono opacity-60 font-bold shrink-0">
                          {athlete.runs || 0} run
                          {(athlete.runs || 0) === 1 ? "" : "s"}
                        </span>
                      </button>
                    ))
                  ) : (
                    <div className="p-3 text-xs opacity-50 text-center font-medium">
                      No athletes found.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col gap-3">
        <div
          className={cn(
            "grid grid-cols-3 rounded-xl border divide-x overflow-hidden",
            isDark
              ? "bg-white/[0.02] border-white/[0.08] divide-white/[0.06]"
              : "bg-white border-black/[0.08] divide-black/[0.06]",
          )}
        >
          <div className="flex flex-col px-2.5 py-2.5 min-w-0">
            <span className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">
              Time
            </span>
            <div className="text-xl sm:text-2xl font-mono font-black tabular-nums tracking-tight leading-tight mt-0.5 truncate">
              <RollingNumber value={targetTime} decimals={2} />
            </div>
            {isPR && existingTime ? (
              <span className="text-[10px] font-mono font-black text-emerald-500 uppercase tracking-wider mt-0.5 tabular-nums truncate">
                -{(existingTime - targetTime).toFixed(2)} PR
              </span>
            ) : null}
          </div>

          <div className="flex flex-col items-center px-2.5 py-2.5 min-w-0">
            <span className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">
              LQ
            </span>
            <div className="text-xl sm:text-2xl font-mono font-black tabular-nums tracking-tight leading-tight mt-0.5">
              <RollingNumber value={simulatedPts} decimals={2} />
            </div>
          </div>

          <div className="flex flex-col items-end px-2.5 py-2.5 min-w-0">
            <span className="text-[10px] font-bold uppercase tracking-widest text-zinc-500 truncate">
              Est. {gender === "M" ? "M" : "W"} Rank
            </span>
            <div
              className={cn(
                "text-xl sm:text-2xl font-mono font-black tabular-nums tracking-tight leading-tight mt-0.5",
                isWR
                  ? "text-amber-500"
                  : isPR
                    ? "text-emerald-500"
                    : "text-orange-500",
              )}
            >
              #<RollingNumber value={simulatedPlacement} decimals={0} />
            </div>
          </div>
        </div>

        {liveLadderWindow.length > 0 && (
          <div
            className={cn(
              "flex flex-col w-full rounded-xl border overflow-hidden divide-y",
              isDark
                ? "bg-white/[0.02] border-white/[0.08] divide-white/[0.06]"
                : "bg-white border-black/[0.08] divide-black/[0.06]",
            )}
          >
            {liveLadderWindow.map((r) => (
              <div
                key={r.pKey}
                className={cn(
                  "flex items-center justify-between px-3 py-2 text-xs transition-colors",
                  r.isMe
                    ? isWR
                      ? "bg-amber-500/12 text-amber-600 dark:text-amber-400 font-bold"
                      : isPR
                        ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 font-bold"
                        : "bg-orange-500/10 text-orange-600 dark:text-orange-400 font-bold"
                    : "opacity-65",
                )}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-mono text-xs w-6 shrink-0 tabular-nums">
                    #{r.rank}
                  </span>
                  <span className="truncate">{r.name}</span>
                </div>
                <span className="font-mono tabular-nums shrink-0 ml-2">
                  {r.time.toFixed(2)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-col pt-3">
        <div className="h-10 w-full relative group">
          <div
            className={cn(
              "absolute top-1/2 -translate-y-1/2 w-full h-2 rounded-full overflow-hidden",
              isDark ? "bg-white/10" : "bg-black/10",
            )}
          >
            <div
              className={cn(
                "absolute top-0 bottom-0 left-0 transition-colors duration-150 rounded-full",
                isWR
                  ? "bg-amber-500"
                  : isPR
                    ? "bg-emerald-500"
                    : "bg-orange-500",
              )}
              style={{ width: `${progressPct}%` }}
            />
          </div>

          {recordTickPercents.map((percent) => (
            <div
              key={percent}
              className="absolute top-1/2 -translate-y-1/2 w-[1.5px] h-2.5 bg-black/20 dark:bg-white/20 pointer-events-none"
              style={{ left: `${percent}%` }}
            />
          ))}

          <div
            className="absolute top-1/2 -translate-y-1/2 w-[2px] h-4 bg-amber-500 z-10 pointer-events-none"
            style={{ left: `${crPct}%` }}
          >
            <div className="absolute -top-5 left-1/2 -translate-x-1/2 text-[10px] font-mono font-black text-amber-600 dark:text-amber-500 whitespace-nowrap">
              CR
            </div>
          </div>

          {prPct !== null && (
            <div
              className="absolute top-1/2 -translate-y-1/2 w-[2px] h-4 bg-emerald-500 z-10 pointer-events-none"
              style={{ left: `${prPct}%` }}
            >
              <div className="absolute top-5 left-1/2 -translate-x-1/2 text-[10px] font-mono font-black text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                PR
              </div>
            </div>
          )}

          <input
            type="range"
            min={minTime}
            max={maxTime}
            step={0.01}
            value={sliderInputValue}
            aria-label="Simulate course time (drag right for faster time)"
            aria-valuetext={`${targetTime.toFixed(2)} seconds`}
            onChange={(e) => {
              const val = parseFloat(e.target.value);
              if (Number.isFinite(val)) {
                setRawTargetTime(
                  Number(
                    Math.min(maxTime, Math.max(minTime, maxTime + minTime - val)).toFixed(2),
                  ),
                );
              }
            }}
            className="absolute top-1/2 -translate-y-1/2 w-full h-[56px] opacity-0 cursor-ew-resize z-30 touch-none focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-full"
            style={{ WebkitAppearance: "none" }}
          />

          <div
            style={{ left: `${progressPct}%` }}
            className={cn(
              "absolute top-1/2 -translate-y-1/2 -ml-[3px] w-[6px] h-7 rounded-full shadow-md pointer-events-none z-20 transition-[left,transform,background-color] duration-75 ease-out",
              isWR
                ? "bg-amber-500 scale-110"
                : isPR
                  ? "bg-emerald-500 scale-110"
                  : isDark
                    ? "bg-white"
                    : "bg-zinc-900",
            )}
          >
            {popEffect === "cr" && (
              <div className="absolute inset-[-4px] bg-amber-400 rounded-full asr-pop-ring" />
            )}
            {popEffect === "pr" && (
              <div className="absolute inset-[-4px] bg-emerald-400 rounded-full asr-pop-ring" />
            )}
          </div>
        </div>

        <div
          className={cn(
            "flex justify-between text-[11px] font-mono font-bold uppercase text-zinc-500 tabular-nums",
            prPct !== null ? "mt-4" : "mt-1.5",
          )}
        >
          <span>{maxTime.toFixed(2)} · Slower</span>
          <span>Faster · {minTime.toFixed(2)}</span>
        </div>
      </div>

      {selectedAthlete && globalImpact && (
        <div
          className={cn(
            "flex flex-col gap-2.5 p-3.5 rounded-xl border relative overflow-hidden asr-fade-in",
            isDark
              ? "bg-orange-500/8 border-orange-500/20"
              : "bg-orange-50/80 border-orange-500/20",
          )}
        >
          <div className="text-[10px] font-black uppercase text-orange-500 tracking-widest">
            All-Time Delta
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-0.5">
              <span className="text-[10px] font-bold uppercase tracking-widest opacity-60">
                LQ
              </span>
              <div className="flex items-center gap-1.5 font-mono">
                <span className="text-xs font-bold opacity-50 line-through tabular-nums">
                  {globalImpact.originalRating.toFixed(3)}
                </span>
                <ArrowRight
                  size={12}
                  className={
                    globalImpact.isImprovement
                      ? "text-orange-500"
                      : "text-zinc-500"
                  }
                />
                <div
                  className={cn(
                    "text-base sm:text-lg font-black tabular-nums",
                    globalImpact.isImprovement ? "text-orange-500" : "",
                  )}
                >
                  <RollingNumber value={globalImpact.newRating} decimals={3} />
                </div>
              </div>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-[10px] font-bold uppercase tracking-widest opacity-60">
                {gender === "M" ? "M " : "W "}Rank
              </span>
              <div className="flex items-center gap-1.5 font-mono">
                <span className="text-xs font-bold opacity-50 line-through tabular-nums">
                  {globalImpact.originalRank === "UR"
                    ? "UR"
                    : `#${globalImpact.originalRank}`}
                </span>
                <ArrowRight
                  size={12}
                  className={
                    globalImpact.isImprovement
                      ? "text-orange-500"
                      : "text-zinc-500"
                  }
                />
                <div
                  className={cn(
                    "text-base sm:text-lg font-black tabular-nums",
                    globalImpact.isImprovement ? "text-orange-500" : "",
                  )}
                >
                  {globalImpact.newRank === "UR" ? (
                    "UR"
                  ) : (
                    <>
                      #<RollingNumber value={globalImpact.newRank} decimals={0} />
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          {globalImpact.beatsCR && globalImpact.pointsDestroyed > 0.1 && (
            <div
              className={cn(
                "p-3 rounded-xl border flex flex-col gap-1.5 mt-1 asr-fade-in",
                isDark
                  ? "bg-red-500/10 border-red-500/20"
                  : "bg-red-50 border-red-200",
              )}
            >
              <div className="text-[10px] font-black uppercase text-red-500 tracking-wider flex items-center gap-1.5">
                <Trophy size={11} />
                <span>Collateral Damage</span>
              </div>
              <div className="flex justify-between items-end gap-2">
                <div className="flex flex-col">
                  <span
                    className={cn(
                      "text-[10px] font-bold uppercase opacity-65",
                      isDark ? "text-red-100" : "text-red-900",
                    )}
                  >
                    LQ Lost Across Field
                  </span>
                  <span className="text-lg font-mono font-black text-red-500 tabular-nums">
                    -
                    <RollingNumber
                      value={globalImpact.pointsDestroyed}
                      decimals={2}
                    />{" "}
                    LQ
                  </span>
                </div>
                {globalImpact.athletesDemoted > 0 && (
                  <div className="flex flex-col text-right">
                    <span
                      className={cn(
                        "text-[10px] font-bold uppercase opacity-65",
                        isDark ? "text-red-100" : "text-red-900",
                      )}
                    >
                      Players Demoted
                    </span>
                    <span className="text-lg font-mono font-black text-red-500 tabular-nums">
                      {globalImpact.athletesDemoted}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
