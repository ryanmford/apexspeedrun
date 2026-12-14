import type React from "react";
import { useCallback, useEffect, useRef } from "react";

export type VideoLabSpeedRate = 0.25 | 0.5 | 1 | 1.5;

export const VIDEO_LAB_SPEED_RATES: readonly VideoLabSpeedRate[] = [
  1, 0.5, 0.25, 1.5,
] as const;

export function cycleVideoLabSpeedRate(
  rate: VideoLabSpeedRate,
): VideoLabSpeedRate {
  const idx = VIDEO_LAB_SPEED_RATES.indexOf(rate);
  if (idx === -1) return 1;
  return VIDEO_LAB_SPEED_RATES[(idx + 1) % VIDEO_LAB_SPEED_RATES.length];
}

/**
 * Hidden offscreen HTMLVideoElement class for background frame decoding.
 * Must stay >= 64x64 (`w-16 h-16`) and `opacity-[0.01]` (never `1x1` or `opacity-0`),
 * otherwise Chromium & WebKit suspend background hardware video decoding (`SPEED-074`).
 */
export const OFFSCREEN_DECODER_VIDEO_CLASS =
  "fixed -left-[9999px] top-0 w-16 h-16 opacity-[0.01] pointer-events-none";

/**
 * Shared single-frame tap + press-and-hold acceleration hook for Video Lab transport bars
 * (Stopwatch, Side-by-Side Compare, and Course Checkpoints Annotator).
 * Deduplicates pointerdown + click while preserving keyboard Enter/Space activation.
 */
export function usePressHoldRepeat(onStep: (deltaFrames: number) => void): {
  startHoldPointerDown: (
    dir: -1 | 1,
    e: React.PointerEvent<HTMLElement>,
  ) => void;
  stopHold: () => void;
  handleClickFallback: (dir: -1 | 1) => void;
} {
  const onStepRef = useRef(onStep);
  onStepRef.current = onStep;

  const holdDelayTimerRef = useRef<number | null>(null);
  const holdIntervalTimerRef = useRef<number | null>(null);
  const holdStartedAtRef = useRef<number>(0);
  const pointerSteppedRef = useRef(false);

  const stopHold = useCallback(() => {
    if (holdDelayTimerRef.current !== null) {
      window.clearTimeout(holdDelayTimerRef.current);
      holdDelayTimerRef.current = null;
    }
    if (holdIntervalTimerRef.current !== null) {
      window.clearInterval(holdIntervalTimerRef.current);
      holdIntervalTimerRef.current = null;
    }
  }, []);

  const startHoldPointerDown = useCallback(
    (dir: -1 | 1, e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      pointerSteppedRef.current = true;
      stopHold();
      holdStartedAtRef.current = performance.now();
      onStepRef.current(dir);
      holdDelayTimerRef.current = window.setTimeout(() => {
        holdIntervalTimerRef.current = window.setInterval(() => {
          const heldMs = performance.now() - holdStartedAtRef.current;
          const mult = heldMs > 1200 ? 3 : 1;
          onStepRef.current(dir * mult);
        }, 55);
      }, 260);
    },
    [stopHold],
  );

  const handleClickFallback = useCallback((dir: -1 | 1) => {
    if (pointerSteppedRef.current) {
      pointerSteppedRef.current = false;
      return;
    }
    onStepRef.current(dir);
  }, []);

  useEffect(() => stopHold, [stopHold]);

  return { startHoldPointerDown, stopHold, handleClickFallback };
}

export interface VideoLabAttributionWatermarkOptions {
  courseName?: string;
  enabled?: boolean;
  avoidCorner?: "bottom-right" | "bottom-left";
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

/**
 * Renders a subtle, crisp attribution badge (`APEXSPEEDRUN.COM` or `APEXSPEEDRUN.COM · <COURSE>`)
 * on exported ASR Video Lab MP4 frames so shared clips attribute the league organically.
 */
export function renderVideoLabAttributionWatermark(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  options?: VideoLabAttributionWatermarkOptions,
): void {
  if (options?.enabled === false) return;
  if (!(canvasW > 0 && canvasH > 0)) return;

  const shortSide = Math.min(canvasW, canvasH);
  const unit = Math.max(0.65, shortSide / 1080);

  const rawCourse = (options?.courseName || "").trim().toUpperCase();
  const cleanCourse =
    rawCourse.length > 26 ? `${rawCourse.slice(0, 25).trim()}…` : rawCourse;
  const text = cleanCourse
    ? `APEXSPEEDRUN.COM · ${cleanCourse}`
    : "APEXSPEEDRUN.COM";

  const fontSize = Math.max(11, Math.round(16 * unit));
  const padX = Math.max(8, Math.round(12 * unit));
  const padY = Math.max(5, Math.round(7 * unit));
  const margin = Math.max(12, Math.round(22 * unit));
  const dotRadius = Math.max(2.5, 3.5 * unit);
  const dotGap = Math.max(6, Math.round(8 * unit));

  ctx.save();
  ctx.font = `800 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  const textWidth = ctx.measureText(text).width;
  const boxW = Math.round(padX * 2 + dotRadius * 2 + dotGap + textWidth);
  const boxH = Math.round(fontSize + padY * 2);

  const placeLeft = options?.avoidCorner === "bottom-right";
  const x = placeLeft
    ? margin
    : Math.max(margin, Math.round(canvasW - margin - boxW));
  const y = Math.max(margin, Math.round(canvasH - margin - boxH));
  const radius = Math.max(5, Math.round(7 * unit));

  drawRoundedRectPath(ctx, x, y, boxW, boxH, radius);
  ctx.fillStyle = "rgba(9, 9, 11, 0.68)";
  ctx.fill();

  ctx.lineWidth = Math.max(1, 1.25 * unit);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
  ctx.stroke();

  const centerY = y + boxH / 2;
  const dotCenterX = x + padX + dotRadius;
  ctx.beginPath();
  ctx.arc(dotCenterX, centerY, dotRadius, 0, Math.PI * 2);
  ctx.fillStyle = "#f97316";
  ctx.fill();

  ctx.fillStyle = "rgba(244, 244, 245, 0.9)";
  ctx.fillText(text, dotCenterX + dotRadius + dotGap, centerY + 0.5 * unit);
  ctx.restore();
}

export interface StopwatchCourseBenchmarkCourse {
  allTimeMRecord?: number | null;
  allTimeFRecord?: number | null;
  mRecord?: number | null;
  fRecord?: number | null;
}

export interface StopwatchCourseBenchmarkResult {
  courseRecordSec: number | null;
  predictedLq: number | null;
  beatsCr: boolean;
  crDeltaSec: number | null;
}

/**
 * Resolves the division-specific All-Time Course Record and clamps predicted LQ to <= 100.00
 * per ASR Leaderboard Math (`(Effective CR / Your Time) * 100`, max 100.00 baseline).
 */
export function computeStopwatchCourseBenchmark(
  course: StopwatchCourseBenchmarkCourse | null | undefined,
  division: "M" | "F",
  finalSec: number | null,
): StopwatchCourseBenchmarkResult {
  if (!course) {
    return {
      courseRecordSec: null,
      predictedLq: null,
      beatsCr: false,
      crDeltaSec: null,
    };
  }

  const candidates =
    division === "F"
      ? [course.allTimeFRecord, course.fRecord]
      : [course.allTimeMRecord, course.mRecord];
  const validRecords = candidates.filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0,
  );
  const courseRecordSec =
    validRecords.length > 0 ? Math.min(...validRecords) : null;

  if (finalSec === null || !Number.isFinite(finalSec) || finalSec <= 0) {
    return {
      courseRecordSec,
      predictedLq: null,
      beatsCr: false,
      crDeltaSec: null,
    };
  }

  if (courseRecordSec === null) {
    return {
      courseRecordSec: null,
      predictedLq: 100,
      beatsCr: true,
      crDeltaSec: null,
    };
  }

  const effectiveCr = Math.min(courseRecordSec, finalSec);
  const predictedLq = Math.min(100, (effectiveCr / finalSec) * 100);
  const beatsCr = finalSec < courseRecordSec - 1e-6;
  const crDeltaSec = finalSec - courseRecordSec;

  return {
    courseRecordSec,
    predictedLq,
    beatsCr,
    crDeltaSec,
  };
}

