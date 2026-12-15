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
 * Hidden HTMLVideoElement class for background frame decoding.
 * Must stay >= 64x64 (`w-16 h-16`), `opacity-[0.01]` (never `1x1` or `opacity-0`),
 * AND inside the viewport (`left-0 top-0 -z-10`, never `-left-[9999px]`), otherwise
 * iOS WebKit & Chromium classify multi-stream decoders as offscreen and suspend frame decoding (`SPEED-074` / `SPEED-094`).
 */
export const OFFSCREEN_DECODER_VIDEO_CLASS =
  "fixed left-0 top-0 -z-10 w-16 h-16 opacity-[0.01] pointer-events-none";

/**
 * Forces iOS Safari / standalone PWA WebKit to decode Frame 0 immediately after `loadedmetadata`.
 * On iOS WebKit, `preload="auto"` halts at `HAVE_METADATA` (`readyState === 1`) unless `.currentTime`
 * is explicitly nudged while muted. Seeking `0.001s` (1/16th of a 60fps frame) decodes exact frame 0
 * and advances `readyState` to `>= 2` (`HAVE_CURRENT_DATA`) without waiting for user Play.
 */
export function primeVideoFirstFrame(
  video: HTMLVideoElement,
  targetSec = 0,
  durationSec = 0,
): void {
  if (video.readyState >= 2) return;
  const dur =
    durationSec > 0
      ? durationSec
      : Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : 0;
  const desired =
    targetSec > 0.001
      ? dur > 0
        ? Math.min(targetSec, Math.max(0, dur - 0.01))
        : targetSec
      : dur > 0
        ? Math.min(0.001, dur * 0.5)
        : 0.001;
  try {
    if (Math.abs(video.currentTime - desired) > 0.0002) {
      video.currentTime = desired;
    }
  } catch {
    // Ignore transient DOMException if media pipeline is still initializing
  }
}

export interface CompareFileInsertionPlan {
  nextSlotCount: 2 | 3 | 4;
  targetSlots: number[];
  nextActiveSlot: number;
}

/**
 * Computes target slot indices and auto-expanded `slotCount` (`2 -> 3 -> 4`) when loading
 * 1–4 videos via Compare's top-bar `Load videos` / `Add` button or multi-file drop.
 * Never overwrites occupied slots while any of the 4 Compare slots remain empty.
 */
export function planCompareFileInsertion(
  occupied: readonly boolean[],
  currentSlotCount: 2 | 3 | 4,
  incomingCount: number,
  activeSlotIdx: number,
): CompareFileInsertionPlan {
  const count = Math.max(0, Math.min(4, incomingCount));
  if (count === 0) {
    return {
      nextSlotCount: currentSlotCount,
      targetSlots: [],
      nextActiveSlot: activeSlotIdx,
    };
  }

  const anyLoaded = occupied.slice(0, 4).some(Boolean);
  if (!anyLoaded) {
    const nextSlotCount: 2 | 3 | 4 =
      count >= 4 ? 4 : count === 3 ? 3 : currentSlotCount;
    const targetSlots = Array.from({ length: count }, (_, idx) => idx);
    return {
      nextSlotCount,
      targetSlots,
      nextActiveSlot: 0,
    };
  }

  const emptyIndices: number[] = [];
  for (let i = 0; i < 4; i++) {
    if (!occupied[i]) emptyIndices.push(i);
  }

  // All 4 slots occupied: replace active slot for a single clip, or 0..count-1 for a multi-clip batch
  if (emptyIndices.length === 0) {
    if (count === 1) {
      const clampedActive = Math.max(0, Math.min(3, activeSlotIdx));
      return {
        nextSlotCount: 4,
        targetSlots: [clampedActive],
        nextActiveSlot: clampedActive,
      };
    }
    const targetSlots = Array.from({ length: count }, (_, idx) => idx);
    return {
      nextSlotCount: 4,
      targetSlots,
      nextActiveSlot: 0,
    };
  }

  const targetSlots = emptyIndices.slice(0, count);
  if (targetSlots.length < count) {
    const used = new Set(targetSlots);
    for (let i = 0; i < 4 && targetSlots.length < count; i++) {
      if (!used.has(i)) {
        targetSlots.push(i);
        used.add(i);
      }
    }
  }

  const highestSlot = Math.max(...targetSlots);
  const minRequired = Math.max(currentSlotCount, highestSlot + 1);
  const nextSlotCount: 2 | 3 | 4 =
    minRequired >= 4 ? 4 : minRequired === 3 ? 3 : 2;

  return {
    nextSlotCount,
    targetSlots,
    nextActiveSlot: targetSlots[0] ?? activeSlotIdx,
  };
}

export interface CompareSlotCompactionPlan {
  /**
   * Length-4 permutation of previous slot indices `[0..3]`, where `removedOriginalSlot`
   * has been cleared and shifted after remaining slots when compacting `3–4` down toward `2`.
   */
  slotOrder: [number, number, number, number];
  clearedOriginalSlot: number;
  nextSlotCount: 2 | 3 | 4;
  nextActiveSlot: number;
}

/**
 * Computes how Compare slots compact when removing `removeIdx`.
 * - At `currentSlotCount === 2`, clears `removeIdx` in place so Left/Top vs Right/Bottom slot identity stays stable.
 * - At `currentSlotCount > 2`, shifts trailing slots down to eliminate dead empty cells and auto-shrinks `4 -> 3 -> 2`.
 */
export function compactCompareSlotsOnRemove(
  occupied: readonly boolean[],
  currentSlotCount: 2 | 3 | 4,
  removeIdx: number,
  activeSlotIdx: number,
): CompareSlotCompactionPlan {
  const clampedRemove = Math.max(0, Math.min(3, removeIdx));
  if (currentSlotCount <= 2) {
    const nextActive =
      activeSlotIdx === clampedRemove
        ? clampedRemove
        : Math.max(0, Math.min(1, activeSlotIdx));
    return {
      slotOrder: [0, 1, 2, 3],
      clearedOriginalSlot: clampedRemove,
      nextSlotCount: 2,
      nextActiveSlot: nextActive,
    };
  }

  const remaining = [0, 1, 2, 3].filter((idx) => idx !== clampedRemove);
  const slotOrder: [number, number, number, number] = [
    remaining[0],
    remaining[1],
    remaining[2],
    clampedRemove,
  ];

  let highestOccupied = -1;
  for (let newIdx = 0; newIdx < 4; newIdx++) {
    const origIdx = slotOrder[newIdx];
    const isOcc = origIdx === clampedRemove ? false : Boolean(occupied[origIdx]);
    if (isOcc) highestOccupied = newIdx;
  }

  const nextSlotCount: 2 | 3 | 4 =
    highestOccupied >= 3 ? 4 : highestOccupied === 2 ? 3 : 2;
  const nextActiveSlot =
    activeSlotIdx > clampedRemove
      ? Math.min(nextSlotCount - 1, activeSlotIdx - 1)
      : Math.min(nextSlotCount - 1, Math.max(0, activeSlotIdx));

  return {
    slotOrder,
    clearedOriginalSlot: clampedRemove,
    nextSlotCount,
    nextActiveSlot,
  };
}

export interface CompareRaceReadinessSlot {
  hasClip: boolean;
  syncSec: number;
  startMarked: boolean;
  finishSec: number | null;
}

/**
 * Returns true when Compare has >= 2 visible loaded clips, every visible loaded clip
 * has an explicit Start mark, and at least 2 visible loaded clips have valid Start + Stop times.
 */
export function shouldAutoSwitchCompareToRace(
  slots: readonly CompareRaceReadinessSlot[],
  slotCount: 2 | 3 | 4,
): boolean {
  const visibleLoaded = slots.slice(0, slotCount).filter((s) => s.hasClip);
  if (visibleLoaded.length < 2) return false;
  const allHaveStart = visibleLoaded.every(
    (s) => s.startMarked || s.syncSec > 0.005,
  );
  if (!allHaveStart) return false;
  const completedRuns = visibleLoaded.filter(
    (s) =>
      s.finishSec !== null &&
      Number.isFinite(s.finishSec) &&
      s.finishSec > s.syncSec + 0.005,
  );
  return completedRuns.length >= 2;
}

export const VIDEO_LAB_EXPORT_PREFS_KEY = "asr_video_lab_prefs_v1";

export type VideoLabPersistedQuality = "standard" | "master";

export interface VideoLabExportPrefs {
  quality: VideoLabPersistedQuality;
  includeAudio: boolean;
  showWatermark: boolean;
  freezeSfx: boolean;
}

export const DEFAULT_VIDEO_LAB_EXPORT_PREFS: VideoLabExportPrefs = {
  quality: "master",
  includeAudio: true,
  showWatermark: true,
  freezeSfx: true,
};

export function loadVideoLabExportPrefs(): VideoLabExportPrefs {
  try {
    if (typeof localStorage === "undefined") {
      return { ...DEFAULT_VIDEO_LAB_EXPORT_PREFS };
    }
    const raw = localStorage.getItem(VIDEO_LAB_EXPORT_PREFS_KEY);
    if (!raw) return { ...DEFAULT_VIDEO_LAB_EXPORT_PREFS };
    const parsed = JSON.parse(raw) as Partial<VideoLabExportPrefs> | null;
    if (!parsed || typeof parsed !== "object") {
      return { ...DEFAULT_VIDEO_LAB_EXPORT_PREFS };
    }
    const quality: VideoLabPersistedQuality =
      parsed.quality === "master" || parsed.quality === "standard"
        ? parsed.quality
        : DEFAULT_VIDEO_LAB_EXPORT_PREFS.quality;
    return {
      quality,
      includeAudio:
        typeof parsed.includeAudio === "boolean"
          ? parsed.includeAudio
          : DEFAULT_VIDEO_LAB_EXPORT_PREFS.includeAudio,
      showWatermark:
        typeof parsed.showWatermark === "boolean"
          ? parsed.showWatermark
          : DEFAULT_VIDEO_LAB_EXPORT_PREFS.showWatermark,
      freezeSfx:
        typeof parsed.freezeSfx === "boolean"
          ? parsed.freezeSfx
          : DEFAULT_VIDEO_LAB_EXPORT_PREFS.freezeSfx,
    };
  } catch {
    return { ...DEFAULT_VIDEO_LAB_EXPORT_PREFS };
  }
}

export function saveVideoLabExportPrefs(
  patch: Partial<VideoLabExportPrefs>,
): VideoLabExportPrefs {
  const next: VideoLabExportPrefs = {
    ...loadVideoLabExportPrefs(),
    ...patch,
  };
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(VIDEO_LAB_EXPORT_PREFS_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage quota / private mode failures
  }
  return next;
}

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

