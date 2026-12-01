import React, { useState, useEffect, useRef } from "react";
import { Calculator, ChevronDown, ChevronUp } from "lucide-react";
import { cn, prefersReducedMotion, THEME } from "../../lib/asr-utils";
import { ASRDataContext, type PlayerProfile } from "../../types";
import { useDataStore } from "../../store/useDataStore";
import { useAppStore } from "../../store/useAppStore";
import { ASRWhatIfSlider } from "./ASRWhatIfSlider";
import { ASRGoalCalculator } from "./ASRGoalCalculator";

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
}: ASRTimeSimulatorProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<"slider" | "goal">("slider");
  const [targetPts, setTargetPts] = useState<number>(90);
  const rawPlayerListM = useDataStore((s) => s.playerList_M_AT);
  const rawPlayerListF = useDataStore((s) => s.playerList_F_AT);
  const playerList_M_AT = rawPlayerListM ?? EMPTY_PLAYERS;
  const playerList_F_AT = rawPlayerListF ?? EMPTY_PLAYERS;
  const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);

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
    return gender === "M"
      ? playerList_M_AT.filter((p) => !p.isDivider)
      : playerList_F_AT.filter((p) => !p.isDivider);
  }, [gender, playerList_M_AT, playerList_F_AT]);

  if (!courseRecordM && !courseRecordF) return null;

  return (
    <div
      className={cn(
        "w-full transition-all duration-300 rounded-[1.5rem] border overflow-hidden mt-4",
        THEME.BENTO_CARD(theme),
      )}
    >
      <div className="w-full px-4 py-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          aria-expanded={isOpen}
          className="flex-1 min-w-0 flex items-center justify-between gap-3 text-left rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={cn(
                "w-10 h-10 rounded-full flex items-center justify-center shrink-0",
                theme === "dark"
                  ? "bg-white/10 text-white"
                  : "bg-black/5 text-black",
              )}
            >
              <Calculator size={18} />
            </div>
            <div className="flex flex-col text-left justify-center min-w-0">
              <span
                className={cn(
                  "font-black tracking-tight text-[15px] leading-[1]",
                  "theme-text-base",
                )}
              >
                STAT SIMULATOR
              </span>
              <span
                className={cn(
                  "text-[11px] uppercase tracking-wider font-semibold opacity-60 leading-[1] mt-1",
                  "theme-text-faint",
                )}
              >
                Predict your stats
              </span>
            </div>
          </div>
        </button>
        <div className="flex items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="Simulator division"
            className="flex bg-black/10 dark:bg-white/10 rounded-lg p-0.5"
          >
            <button
              type="button"
              aria-pressed={simGender === "M"}
              aria-label="Men's division"
              onClick={() => setSimGender("M")}
              className={cn(
                "min-w-[36px] min-h-[36px] sm:min-w-[28px] sm:min-h-[28px] px-2 text-[10px] font-black rounded-md transition-all cursor-pointer flex items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                simGender === "M"
                  ? "bg-white dark:bg-zinc-800 shadow-sm text-black dark:text-white"
                  : "text-black/50 dark:text-white/50 hover:text-black dark:hover:text-white",
              )}
            >
              M
            </button>
            <button
              type="button"
              aria-pressed={simGender === "F"}
              aria-label="Women's division"
              onClick={() => setSimGender("F")}
              className={cn(
                "min-w-[36px] min-h-[36px] sm:min-w-[28px] sm:min-h-[28px] px-2 text-[10px] font-black rounded-md transition-all cursor-pointer flex items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                simGender === "F"
                  ? "bg-white dark:bg-zinc-800 shadow-sm text-black dark:text-white"
                  : "text-black/50 dark:text-white/50 hover:text-black dark:hover:text-white",
              )}
            >
              W
            </button>
          </div>
          <button
            type="button"
            onClick={() => setIsOpen(!isOpen)}
            aria-expanded={isOpen}
            aria-label={isOpen ? "Collapse stat simulator" : "Expand stat simulator"}
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            {isOpen ? (
              <ChevronUp size={20} className="opacity-50" />
            ) : (
              <ChevronDown size={20} className="opacity-50" />
            )}
          </button>
        </div>
      </div>

      {isOpen && (
        <div className="px-4 pb-4 pt-1 animate-in slide-in-from-top-4 fade-in duration-300">
          <div className="flex bg-black/5 dark:bg-white/5 rounded-xl p-1 mb-4">
            <button
              type="button"
              onClick={() => setMode("slider")}
              className={cn(
                "flex-1 py-1.5 text-xs font-black rounded-lg transition-all",
                mode === "slider"
                  ? "bg-white dark:bg-zinc-800 shadow-sm text-black dark:text-white"
                  : "text-black/50 dark:text-white/50 hover:text-black dark:hover:text-white",
              )}
            >
              WHAT-IF SLIDER
            </button>
            <button
              type="button"
              onClick={() => setMode("goal")}
              className={cn(
                "flex-1 py-1.5 text-xs font-black rounded-lg transition-all",
                mode === "goal"
                  ? "bg-white dark:bg-zinc-800 shadow-sm text-black dark:text-white"
                  : "text-black/50 dark:text-white/50 hover:text-black dark:hover:text-white",
              )}
            >
              GOAL CALCULATOR
            </button>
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
              isOpen={isOpen}
              pinnedPlayerKey={pinnedPlayerKey}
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
            />
          )}
        </div>
      )}
    </div>
  );
};
