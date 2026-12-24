import React, { useState, useEffect, useRef } from "react";
import { Calculator, ChevronDown, ChevronUp, X } from "lucide-react";
import { cn, prefersReducedMotion } from "../../lib/asr-utils";
import { ASRDataContext, type PlayerProfile } from "../../types";
import { useDataStore } from "../../store/useDataStore";
import { useAppStore } from "../../store/useAppStore";
import { promoteToFullSnapshot } from "../../hooks/useASRData";
import { ASRWhatIfSlider } from "./ASRWhatIfSlider";
import { ASRGoalCalculator } from "./ASRGoalCalculator";
import {
  DivisionSegmentedControl,
  InspectorSegmentedControl,
} from "./InspectorComponents";

const RollingNumber = React.memo(
  ({ value, decimals = 2 }: { value: number; decimals?: number }) => {
    const ref = useRef<HTMLSpanElement>(null);
    useEffect(() => {
      const node = ref.current;
      if (!node) return;
      const formatVal = (v: number) =>
        v.toLocaleString(undefined, {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        });

      const fromVal =
        parseFloat((node.textContent || "0").replace(/,/g, "")) || 0;
      if (prefersReducedMotion() || Math.abs(value - fromVal) < 1e-6) {
        node.textContent = formatVal(value);
        return;
      }

      let rafId = 0;
      const startTime = performance.now();
      const durationMs = 150;
      const step = (now: number) => {
        const progress = Math.min(1, (now - startTime) / durationMs);
        const eased = 1 - Math.pow(1 - progress, 3);
        const current = fromVal + (value - fromVal) * eased;
        node.textContent = formatVal(progress >= 1 ? value : current);
        if (progress < 1) {
          rafId = window.requestAnimationFrame(step);
        }
      };
      rafId = window.requestAnimationFrame(step);
      return () => window.cancelAnimationFrame(rafId);
    }, [value, decimals]);

    return (
      <span ref={ref} className="tabular-nums">
        {value.toLocaleString(undefined, {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        })}
      </span>
    );
  },
);

interface ASRTimeSimulatorProps {
  theme: "light" | "dark";
  courseRecordM: number;
  courseRecordF: number;
  recordsM: Array<{
    pKey: string;
    time: number;
    pts: number;
    rank: number | string;
  }>;
  recordsF: Array<{
    pKey: string;
    time: number;
    pts: number;
    rank: number | string;
  }>;
  dataContext?: ASRDataContext;
  cName?: string;
  openSignal?: number;
  defaultOpen?: boolean;
  onClose?: () => void;
  activeDivision?: "M" | "F";
  contentMode?: "all-time" | "2026";
}

const EMPTY_PLAYERS: PlayerProfile[] = [];

export const ASRTimeSimulator = ({
  theme,
  courseRecordM,
  courseRecordF,
  recordsM,
  recordsF,
  dataContext,
  cName,
  openSignal = 0,
  defaultOpen = false,
  onClose,
  activeDivision,
  contentMode = "all-time",
}: ASRTimeSimulatorProps) => {
  const [isOpen, setIsOpen] = useState(Boolean(defaultOpen || onClose || openSignal > 0));
  useEffect(() => {
    if (openSignal > 0 || defaultOpen || onClose) setIsOpen(true);
  }, [openSignal, defaultOpen, onClose]);
  const [mode, setMode] = useState<"slider" | "goal">("slider");
  const [targetPts, setTargetPts] = useState<number>(90);
  const rawPlayerListM = useDataStore((s) => s.playerList_M_AT);
  const rawPlayerListF = useDataStore((s) => s.playerList_F_AT);
  const rawPlayerListM26 = useDataStore((s) => s.playerList_M_2026);
  const rawPlayerListF26 = useDataStore((s) => s.playerList_F_2026);
  const playerList_M_AT = rawPlayerListM ?? EMPTY_PLAYERS;
  const playerList_F_AT = rawPlayerListF ?? EMPTY_PLAYERS;
  const playerList_M_2026 = rawPlayerListM26 ?? EMPTY_PLAYERS;
  const playerList_F_2026 = rawPlayerListF26 ?? EMPTY_PLAYERS;
  const snapshotKind = useDataStore((s) => s.snapshotKind);
  const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);

  const isSimulatorActive = Boolean(onClose ? true : isOpen);
  useEffect(() => {
    if (isSimulatorActive && snapshotKind === "directory") {
      void promoteToFullSnapshot();
    }
  }, [isSimulatorActive, snapshotKind]);

  const [simGender, setSimGender] = useState<"M" | "F">(() => {
    if (pinnedPlayerKey) {
      if (
        courseRecordF > 0 &&
        playerList_F_AT.some((p) => !p.isDivider && p.pKey === pinnedPlayerKey)
      ) {
        return "F";
      }
      if (
        courseRecordM > 0 &&
        playerList_M_AT.some((p) => !p.isDivider && p.pKey === pinnedPlayerKey)
      ) {
        return "M";
      }
    }
    if (courseRecordM > 0 && recordsM.length > 0) return "M";
    if (courseRecordF > 0 && recordsF.length > 0) return "F";
    return courseRecordM > 0 ? "M" : "F";
  });

  useEffect(() => {
    if (activeDivision === "M" && courseRecordM > 0) {
      setSimGender("M");
    } else if (activeDivision === "F" && courseRecordF > 0) {
      setSimGender("F");
    }
  }, [activeDivision, courseRecordM, courseRecordF]);

  useEffect(() => {
    if (simGender === "M" && !courseRecordM && courseRecordF > 0) {
      setSimGender("F");
    } else if (simGender === "F" && !courseRecordF && courseRecordM > 0) {
      setSimGender("M");
    }
  }, [simGender, courseRecordM, courseRecordF]);

  const gender = simGender;
  const courseRecord = gender === "M" ? courseRecordM : courseRecordF;
  const records = gender === "M" ? recordsM : recordsF;

  const athletePool = React.useMemo(() => {
    const atList = (
      gender === "M" ? playerList_M_AT : playerList_F_AT
    ).filter((p) => !p.isDivider);
    if (contentMode !== "2026") {
      return atList;
    }
    const s26List = (
      gender === "M" ? playerList_M_2026 : playerList_F_2026
    ).filter((p) => !p.isDivider);
    const seen = new Set(s26List.map((p) => p.pKey));
    const unrunSeasonStubs: PlayerProfile[] = [];
    for (const p of atList) {
      if (p.pKey && !seen.has(p.pKey)) {
        seen.add(p.pKey);
        unrunSeasonStubs.push({
          ...p,
          rating: 0,
          pts: 0,
          courses: 0,
          runs: 0,
          wins: 0,
          rank: "UR",
          currentRank: "UR",
          isQualified: false,
        });
      }
    }
    return [...s26List, ...unrunSeasonStubs];
  }, [
    gender,
    contentMode,
    playerList_M_AT,
    playerList_F_AT,
    playerList_M_2026,
    playerList_F_2026,
  ]);

  const pinnedAvgLq = React.useMemo(() => {
    if (!pinnedPlayerKey) return null;
    const match = athletePool.find((p) => p.pKey === pinnedPlayerKey);
    return match && typeof match.rating === "number" && match.rating > 0
      ? match.rating
      : null;
  }, [pinnedPlayerKey, athletePool]);

  const hasBothDivisions = courseRecordM > 0 && courseRecordF > 0;

  if (!courseRecordM && !courseRecordF) return null;

  return (
    <div
      className={cn(
        "w-full transition-colors rounded-2xl border overflow-hidden",
        theme === "dark"
          ? "bg-zinc-950/70 border-white/[0.08]"
          : "bg-zinc-50/80 border-black/[0.08]",
      )}
    >
      <button
        type="button"
        onClick={() => {
          if (onClose) {
            onClose();
          } else {
            setIsOpen(!isOpen);
          }
        }}
        aria-expanded={onClose ? true : isOpen}
        aria-label={onClose ? "Close Stat Simulator" : "Toggle Stat Simulator"}
        className="w-full px-3.5 py-3 min-h-[54px] flex items-center justify-between gap-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500 cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={cn(
              "w-8 h-8 rounded-xl flex items-center justify-center shrink-0",
              theme === "dark"
                ? "bg-white/[0.07] text-zinc-200"
                : "bg-black/[0.05] text-zinc-800",
            )}
          >
            <Calculator size={16} />
          </div>
          <div className="flex flex-col text-left justify-center min-w-0">
            <span className="font-black tracking-tight text-xs uppercase leading-none theme-text-base truncate">
              Test a Time · Stat Simulator
            </span>
            <span className="text-[11px] font-medium opacity-60 leading-none mt-1 truncate">
              See where a stopwatch time ranks &amp; shifts career LQ
            </span>
          </div>
        </div>
        {onClose ? (
          <X size={16} className="opacity-55 shrink-0" />
        ) : isOpen ? (
          <ChevronUp size={18} className="opacity-50 shrink-0" />
        ) : (
          <ChevronDown size={18} className="opacity-50 shrink-0" />
        )}
      </button>

      {(onClose ? true : isOpen) && (
        <div
          className={cn(
            "px-3.5 pb-4 pt-3 border-t asr-fade-in",
            theme === "dark" ? "border-white/[0.06]" : "border-black/[0.06]",
          )}
        >
          <div className="flex items-center gap-2 mb-4">
            <InspectorSegmentedControl<"slider" | "goal">
              ariaLabel="Simulator mode"
              roleVariant="tablist"
              theme={theme}
              fullWidth
              className="flex-1"
              value={mode}
              onChange={setMode}
              options={[
                { value: "slider", label: "WHAT-IF" },
                { value: "goal", label: "GOAL" },
              ]}
            />
            {hasBothDivisions ? (
              <DivisionSegmentedControl
                ariaLabel="Simulator division"
                theme={theme}
                value={simGender}
                onChange={setSimGender}
              />
            ) : (
              <span
                aria-label={gender === "M" ? "Men's division" : "Women's division"}
                className={cn(
                  "shrink-0 min-w-[44px] sm:min-w-[36px] h-[44px] sm:h-[36px] px-2 sm:px-3 rounded-xl border inline-flex items-center justify-center text-[10px] font-black uppercase tracking-wider",
                  theme === "dark"
                    ? "bg-white/[0.04] border-white/[0.08] text-zinc-400"
                    : "bg-white border-black/[0.08] text-zinc-600",
                )}
              >
                {gender === "M" ? "M" : "F"}
              </span>
            )}
          </div>

          {mode === "slider" && (
            <ASRWhatIfSlider
              theme={theme}
              courseRecord={courseRecord}
              records={records}
              gender={gender}
              dataContext={dataContext}
              cName={cName}
              athletePool={athletePool}
              RollingNumber={RollingNumber}
              pinnedPlayerKey={pinnedPlayerKey}
              contentMode={contentMode}
            />
          )}

          {mode === "goal" && (
            <ASRGoalCalculator
              theme={theme}
              courseRecord={courseRecord}
              records={records}
              gender={gender}
              targetPts={targetPts}
              setTargetPts={setTargetPts}
              pinnedAvgLq={pinnedAvgLq}
            />
          )}
        </div>
      )}
    </div>
  );
};
