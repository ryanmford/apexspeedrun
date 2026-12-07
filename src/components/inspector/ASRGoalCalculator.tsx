import React, { useEffect, useId, useMemo, useState } from "react";
import { cn } from "../../lib/asr-utils";
import { computeSimulatedPlacement } from "../../lib/asr-data-compute";

interface ASRGoalCalculatorProps {
  theme: "light" | "dark";
  courseRecord: number;
  records: Array<{
    time: number;
    rank: number | string;
    pKey: string;
    pts: number;
  }>;
  gender: "M" | "F";
  targetPts: number;
  setTargetPts: (v: number) => void;
  pinnedAvgLq?: number | null;
}

export const ASRGoalCalculator = ({
  theme,
  courseRecord,
  records,
  gender,
  targetPts,
  setTargetPts,
  pinnedAvgLq,
}: ASRGoalCalculatorProps) => {
  const inputId = useId();
  const [draft, setDraft] = useState<string>(() =>
    targetPts > 0 ? String(targetPts) : "",
  );

  useEffect(() => {
    const parsed = parseFloat(draft);
    if (
      (draft === "" && targetPts > 0) ||
      (draft !== "" && !Number.isNaN(parsed) && Math.abs(parsed - targetPts) > 1e-6)
    ) {
      setDraft(targetPts > 0 ? String(targetPts) : "");
    }
  }, [targetPts, draft]);

  const isValidTarget = courseRecord > 0 && targetPts > 0 && targetPts <= 100;

  const requiredTimeForPts = useMemo(() => {
    if (isValidTarget) {
      return (courseRecord / targetPts) * 100;
    }
    return 0;
  }, [courseRecord, targetPts, isValidTarget]);

  const presets = useMemo(() => {
    const items: Array<{ label: string; value: number }> = [
      { label: "90.00", value: 90 },
      { label: "95.00", value: 95 },
      { label: "100.00 CR", value: 100 },
    ];
    if (
      typeof pinnedAvgLq === "number" &&
      Number.isFinite(pinnedAvgLq) &&
      pinnedAvgLq > 0 &&
      pinnedAvgLq <= 100
    ) {
      const rounded = Number(pinnedAvgLq.toFixed(2));
      items.unshift({ label: `My Avg (${rounded.toFixed(2)})`, value: rounded });
    }
    return items;
  }, [pinnedAvgLq]);

  const isDark = theme === "dark";

  return (
    <div className="flex flex-col gap-5">
      <div className="text-sm font-medium leading-relaxed opacity-80 mt-1">
        Find the time you need to hit a target{" "}
        <strong className="font-black">Locomotive Quotient (LQ)</strong> on this
        course.
      </div>

      <div className="flex flex-col gap-2">
        <label
          htmlFor={inputId}
          className="text-[10px] font-bold uppercase tracking-widest opacity-55"
        >
          Target LQ
        </label>
        <div className="flex items-center gap-3">
          <input
            id={inputId}
            type="number"
            inputMode="decimal"
            step="0.01"
            value={draft}
            placeholder="90.00"
            min={0.01}
            max={100}
            onChange={(e) => {
              const raw = e.target.value;
              setDraft(raw);
              if (raw.trim() === "") {
                setTargetPts(0);
                return;
              }
              const parsed = parseFloat(raw);
              if (Number.isNaN(parsed)) return;
              const clamped = Math.min(100, Math.max(0, parsed));
              if (clamped !== parsed) {
                setDraft(String(clamped));
              }
              setTargetPts(clamped);
            }}
            className={cn(
              "w-full text-[16px] sm:text-2xl font-mono font-black bg-transparent border-b-2 outline-none pb-1 tabular-nums",
              isDark
                ? "border-white/15 focus:border-orange-500"
                : "border-black/15 focus:border-orange-500",
            )}
          />
          <span className="text-lg font-mono font-black opacity-35 shrink-0">
            LQ
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {presets.map((preset) => {
            const isSelected = Math.abs(targetPts - preset.value) < 0.005;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setTargetPts(preset.value);
                  setDraft(String(preset.value));
                }}
                className={cn(
                  "min-h-[44px] sm:min-h-[32px] px-2.5 rounded-lg border font-mono text-[11px] font-black uppercase tracking-wider tabular-nums transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isSelected
                    ? "bg-orange-600 border-orange-500 text-white"
                    : isDark
                      ? "bg-white/[0.04] border-white/10 text-zinc-300 hover:border-white/25"
                      : "bg-zinc-100 border-black/10 text-zinc-700 hover:border-black/25",
                )}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      <div
        className={cn(
          "p-5 rounded-2xl border flex flex-col items-center justify-center text-center",
          isDark
            ? "bg-white/[0.02] border-white/[0.08]"
            : "bg-white border-black/[0.08]",
        )}
      >
        <span className="text-[10px] font-bold uppercase tracking-widest text-zinc-500 mb-1">
          Required Time
        </span>
        <div
          className={cn(
            "text-4xl font-mono font-black tabular-nums tracking-tighter",
            isValidTarget ? "text-orange-500" : "opacity-35",
          )}
        >
          {isValidTarget ? `${requiredTimeForPts.toFixed(2)}s` : "—"}
        </div>
        <div className="text-xs font-bold mt-2 opacity-75">
          {!isValidTarget
            ? "Enter a target LQ between 0.01 and 100."
            : targetPts >= 100
              ? "Ties or breaks the Course Record."
              : `Places you approx #${computeSimulatedPlacement(
                  requiredTimeForPts,
                  records,
                  courseRecord,
                )} in ${gender === "M" ? "Men's" : "Women's"}`}
        </div>
      </div>
    </div>
  );
};

