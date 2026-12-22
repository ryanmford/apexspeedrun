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

export interface CompareTemplateSwitchPlan {
  canApply: boolean;
  nextSlotCount: 2 | 3 | 4;
  slotOrder: [number, number, number, number];
  didReorder: boolean;
  nextActiveSlot: number;
}

/**
 * Plans a lossless switch to a `2`-, `3`-, or `4`-frame grid template.
 * - Rejects shrinking (`canApply: false`) when more clips are currently loaded than `targetCount`,
 *   preventing accidental loss of loaded videos.
 * - When shrinking with sparse occupied slots (e.g., clips in A & C while B is empty and switching to 2 frames),
 *   compacts occupied slots into `[0..targetCount-1]` so every loaded clip stays visible.
 */
export function planCompareTemplateSwitch(
  occupied: readonly boolean[],
  targetCount: 2 | 3 | 4,
  activeSlotIdx: number,
): CompareTemplateSwitchPlan {
  const occupiedIndices: number[] = [];
  const emptyIndices: number[] = [];
  for (let i = 0; i < 4; i++) {
    if (occupied[i]) {
      occupiedIndices.push(i);
    } else {
      emptyIndices.push(i);
    }
  }

  if (occupiedIndices.length > targetCount) {
    const safeCount: 2 | 3 | 4 =
      occupiedIndices.length >= 4 ? 4 : occupiedIndices.length === 3 ? 3 : 2;
    return {
      canApply: false,
      nextSlotCount: safeCount,
      slotOrder: [0, 1, 2, 3],
      didReorder: false,
      nextActiveSlot: Math.max(0, Math.min(safeCount - 1, activeSlotIdx)),
    };
  }

  const hasClipOutsideTarget = occupiedIndices.some((idx) => idx >= targetCount);
  if (!hasClipOutsideTarget) {
    return {
      canApply: true,
      nextSlotCount: targetCount,
      slotOrder: [0, 1, 2, 3],
      didReorder: false,
      nextActiveSlot: Math.max(0, Math.min(targetCount - 1, activeSlotIdx)),
    };
  }

  const merged = [...occupiedIndices, ...emptyIndices];
  const slotOrder: [number, number, number, number] = [
    merged[0],
    merged[1],
    merged[2],
    merged[3],
  ];
  const movedActiveIdx = slotOrder.indexOf(activeSlotIdx);
  const nextActiveSlot =
    movedActiveIdx >= 0 && movedActiveIdx < targetCount
      ? movedActiveIdx
      : Math.max(0, Math.min(targetCount - 1, activeSlotIdx));

  return {
    canApply: true,
    nextSlotCount: targetCount,
    slotOrder,
    didReorder: true,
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

export const COMPARE_BORDER_PX_STORAGE_KEY = "asr_compare_border_px_v1";

export function loadCompareBorderPx(fallback = 2): number {
  try {
    if (typeof localStorage === "undefined") return fallback;
    const raw = localStorage.getItem(COMPARE_BORDER_PX_STORAGE_KEY);
    if (raw === null || raw.trim() === "") return fallback;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(0, Math.min(12, Math.round(parsed)));
  } catch {
    return fallback;
  }
}

export function saveCompareBorderPx(borderPx: number): number {
  const clean = Number.isFinite(borderPx)
    ? Math.max(0, Math.min(12, Math.round(borderPx)))
    : 2;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(COMPARE_BORDER_PX_STORAGE_KEY, String(clean));
    }
  } catch {
    // Ignore storage quota / private mode failures
  }
  return clean;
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

export interface PreviewCanvasDimensions {
  width: number;
  height: number;
  scale: number;
}

/**
 * Picks a GPU-friendly live preview max edge based on viewport width so 4K (`3840x2160`)
 * phone clips stay locked at 60fps during touch scrubbing while MP4 exports remain native 4K.
 */
export function getRecommendedPreviewMaxEdge(
  viewportWidthPx?: number,
): number {
  const vw =
    typeof viewportWidthPx === "number" && viewportWidthPx > 0
      ? viewportWidthPx
      : typeof window !== "undefined" && window.innerWidth > 0
        ? window.innerWidth
        : 1280;
  if (vw < 768) return 1080;
  if (vw < 1280) return 1440;
  return 1920;
}

/**
 * Computes proportional live preview `<canvas>` pixel dimensions capped to `maxPreviewEdge`.
 * Because all Video Lab coordinates are normalized (`0..1`), downscaling the interactive preview
 * buffer cuts mobile per-frame canvas bandwidth by up to 4x-6x without affecting 4K MP4 exports.
 */
export function computePreviewCanvasDimensions(
  sourceWidth: number,
  sourceHeight: number,
  maxPreviewEdge = 1280,
): PreviewCanvasDimensions {
  if (
    !(Number.isFinite(sourceWidth) && sourceWidth > 0) ||
    !(Number.isFinite(sourceHeight) && sourceHeight > 0)
  ) {
    return { width: 1280, height: 720, scale: 1 };
  }
  const maxSide = Math.max(sourceWidth, sourceHeight);
  if (!(maxPreviewEdge > 0) || maxSide <= maxPreviewEdge) {
    return {
      width: Math.max(2, Math.round(sourceWidth)),
      height: Math.max(2, Math.round(sourceHeight)),
      scale: 1,
    };
  }
  const scale = maxPreviewEdge / maxSide;
  const width = Math.max(2, Math.round((sourceWidth * scale) / 2) * 2);
  const height = Math.max(2, Math.round((sourceHeight * scale) / 2) * 2);
  return { width, height, scale };
}

export interface TimelineDetentSnapResult {
  timeSec: number;
  snapped: boolean;
  snappedDetentSec: number | null;
}

/**
 * Magnetically snaps a raw timeline scrub timestamp to the closest checkpoint, Start/Stop mark,
 * trim handle, or reference anchor within `snapRadiusPx` pixels on the scrubber track.
 */
export function snapTimelineTimeToDetents(
  rawTimeSec: number,
  durationSec: number,
  trackWidthPx: number,
  detentsSec: readonly (number | null | undefined)[],
  snapRadiusPx = 8,
): TimelineDetentSnapResult {
  if (!(Number.isFinite(durationSec) && durationSec > 0)) {
    return { timeSec: 0, snapped: false, snappedDetentSec: null };
  }
  const clamped = Math.max(0, Math.min(durationSec, rawTimeSec));
  if (!(trackWidthPx > 0) || !(snapRadiusPx > 0) || detentsSec.length === 0) {
    return { timeSec: clamped, snapped: false, snappedDetentSec: null };
  }

  const snapWindowSec = (snapRadiusPx / trackWidthPx) * durationSec;
  let bestDetent: number | null = null;
  let bestDist = Infinity;

  for (const candidate of detentsSec) {
    if (
      typeof candidate !== "number" ||
      !Number.isFinite(candidate) ||
      candidate < -0.0005 ||
      candidate > durationSec + 0.0005
    ) {
      continue;
    }
    const target = Math.max(0, Math.min(durationSec, candidate));
    const dist = Math.abs(target - clamped);
    if (dist <= snapWindowSec && dist < bestDist) {
      bestDist = dist;
      bestDetent = target;
    }
  }

  if (bestDetent !== null) {
    return {
      timeSec: bestDetent,
      snapped: true,
      snappedDetentSec: bestDetent,
    };
  }
  return { timeSec: clamped, snapped: false, snappedDetentSec: null };
}

export interface DualGearScrubResult {
  deltaSec: number;
  gear: "fine" | "glide" | "coarse";
}

/**
 * Velocity-sensitive scrub gearing inspired by CapCut / Instagram Edits:
 * - Slow thumb drag (`< 0.16 px/ms`): gears down to frame-accurate `1f` (`1 / fps` per `11px`).
 * - Medium glide (`0.16..0.55 px/ms`): smoothly blends fine frame rate toward track span.
 * - Fast swipe (`>= 0.55 px/ms`): traverses full clip duration effortlessly.
 */
export function computeDualGearScrubDeltaSec(
  deltaXPx: number,
  velocityPxPerMs: number,
  fps: number,
  trackWidthPx: number,
  durationSec: number,
): DualGearScrubResult {
  if (
    !Number.isFinite(deltaXPx) ||
    deltaXPx === 0 ||
    !(durationSec > 0) ||
    !(trackWidthPx > 0)
  ) {
    return { deltaSec: 0, gear: "fine" };
  }
  const safeFps = fps > 0 && Number.isFinite(fps) ? fps : 30;
  const coarseRateSecPerPx = durationSec / trackWidthPx;
  const fineRateSecPerPx = Math.min(coarseRateSecPerPx, 1 / safeFps / 11);
  const speed = Math.abs(Number.isFinite(velocityPxPerMs) ? velocityPxPerMs : 0);

  if (speed < 0.16) {
    return { deltaSec: deltaXPx * fineRateSecPerPx, gear: "fine" };
  }
  if (speed < 0.55) {
    const t = (speed - 0.16) / (0.55 - 0.16);
    const blended = fineRateSecPerPx + (coarseRateSecPerPx - fineRateSecPerPx) * t;
    return { deltaSec: deltaXPx * blended, gear: "glide" };
  }
  return { deltaSec: deltaXPx * coarseRateSecPerPx, gear: "coarse" };
}

let lastTactileTickAtMs = 0;
let sharedTickAudioCtx: AudioContext | null = null;

/**
 * Emits a throttled micro-haptic pulse (`navigator.vibrate`) on frame steps and magnetic
 * timeline detent snaps, with an optional subdued 1.8ms mechanical click when unmuted.
 */
export function triggerVideoLabTactileTick(
  kind: "frame" | "snap" = "frame",
  allowAudio = false,
): void {
  const now =
    typeof performance !== "undefined" ? performance.now() : Date.now();
  const minGapMs = kind === "snap" ? 18 : 28;
  if (now - lastTactileTickAtMs < minGapMs) return;
  lastTactileTickAtMs = now;

  try {
    if (
      typeof navigator !== "undefined" &&
      typeof navigator.vibrate === "function"
    ) {
      navigator.vibrate(kind === "snap" ? 8 : 3);
    }
  } catch {
    // Ignore unsupported / blocked vibrate calls
  }

  if (!allowAudio || typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedTickAudioCtx) {
      sharedTickAudioCtx = new AudioCtx();
    }
    if (sharedTickAudioCtx.state !== "running") return;
    const osc = sharedTickAudioCtx.createOscillator();
    const gain = sharedTickAudioCtx.createGain();
    const t0 = sharedTickAudioCtx.currentTime;
    osc.type = "triangle";
    osc.frequency.setValueAtTime(kind === "snap" ? 920 : 640, t0);
    gain.gain.setValueAtTime(kind === "snap" ? 0.025 : 0.012, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.004);
    osc.connect(gain);
    gain.connect(sharedTickAudioCtx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.0045);
  } catch {
    // Ignore AudioContext policy failures
  }
}

export interface SeekableMediaLike {
  currentTime: number;
  readonly seeking: boolean;
}

export interface CoalescedSeekController {
  seek: (media: SeekableMediaLike | null | undefined, targetSec: number) => boolean;
  flush: (media: SeekableMediaLike | null | undefined) => boolean;
  clear: (media: SeekableMediaLike | null | undefined) => void;
  hasPending: (media: SeekableMediaLike | null | undefined) => boolean;
}

/**
 * Coalesces rapid `<video>` seeks while the hardware H.264/H.265 decoder has an in-flight seek
 * (`video.seeking === true`), storing only the latest target timestamp and flushing it immediately
 * on `onSeeked`. Eliminates mobile Safari decoder queue freezes during fast touch scrubbing.
 */
export function createCoalescedSeekController(): CoalescedSeekController {
  const pendingTargets = new WeakMap<SeekableMediaLike, number>();

  const seek = (
    media: SeekableMediaLike | null | undefined,
    targetSec: number,
  ): boolean => {
    if (!media || !Number.isFinite(targetSec)) return false;
    const clamped = Math.max(0, targetSec);
    if (media.seeking) {
      pendingTargets.set(media, clamped);
      return false;
    }
    pendingTargets.delete(media);
    try {
      if (Math.abs(media.currentTime - clamped) > 0.0002) {
        media.currentTime = clamped;
      }
      return true;
    } catch {
      return false;
    }
  };

  const flush = (media: SeekableMediaLike | null | undefined): boolean => {
    if (!media) return false;
    const next = pendingTargets.get(media);
    if (next === undefined) return false;
    if (media.seeking) return false;
    pendingTargets.delete(media);
    try {
      if (Math.abs(media.currentTime - next) > 0.0003) {
        media.currentTime = next;
        return true;
      }
    } catch {
      // Ignore transient media pipeline errors
    }
    return false;
  };

  const clear = (media: SeekableMediaLike | null | undefined): void => {
    if (!media) return;
    pendingTargets.delete(media);
  };

  const hasPending = (media: SeekableMediaLike | null | undefined): boolean => {
    if (!media) return false;
    return pendingTargets.has(media);
  };

  return { seek, flush, clear, hasPending };
}

/**
 * React hook wrapper around `createCoalescedSeekController` for single- or multi-video components.
 */
export function useCoalescedVideoSeek(): CoalescedSeekController {
  const controllerRef = useRef<CoalescedSeekController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = createCoalescedSeekController();
  }
  return controllerRef.current;
}


