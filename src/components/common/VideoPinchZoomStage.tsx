import React, { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { cn } from "../../lib/asr-utils";

export const VIDEO_ZOOM_MIN = 1;
export const VIDEO_ZOOM_MAX = 4;
export const VIDEO_ZOOM_SNAP_RESET = 1.08;

export interface VideoZoomTransform {
  scale: number;
  x: number;
  y: number;
}

/**
 * Clamps pan offsets so a zoomed video cannot be dragged past its scaled edges,
 * and snaps near-1x scales cleanly back to identity `{ scale: 1, x: 0, y: 0 }`.
 */
export function clampVideoZoomPan(
  scale: number,
  x: number,
  y: number,
  stageWidth: number,
  stageHeight: number,
): VideoZoomTransform {
  const safeScale = Number.isFinite(scale)
    ? Math.min(VIDEO_ZOOM_MAX, Math.max(VIDEO_ZOOM_MIN, scale))
    : VIDEO_ZOOM_MIN;

  if (safeScale <= VIDEO_ZOOM_MIN + 0.001) {
    return { scale: VIDEO_ZOOM_MIN, x: 0, y: 0 };
  }

  const maxPanX = Math.max(0, ((safeScale - 1) * Math.max(0, stageWidth)) / 2);
  const maxPanY = Math.max(0, ((safeScale - 1) * Math.max(0, stageHeight)) / 2);

  const clampedX = Number.isFinite(x)
    ? Math.min(maxPanX, Math.max(-maxPanX, x))
    : 0;
  const clampedY = Number.isFinite(y)
    ? Math.min(maxPanY, Math.max(-maxPanY, y))
    : 0;

  return {
    scale: safeScale,
    x: clampedX,
    y: clampedY,
  };
}

/**
 * Focal-point pinch math around the stage center origin:
 * Keeps the exact pixel initially under the two-finger midpoint locked under
 * the moving two-finger midpoint while zooming and panning simultaneously.
 */
export function computeFocalPinchTransform(params: {
  startScale: number;
  startX: number;
  startY: number;
  startDistance: number;
  currentDistance: number;
  startMidOffsetX: number;
  startMidOffsetY: number;
  currentMidOffsetX: number;
  currentMidOffsetY: number;
  stageWidth: number;
  stageHeight: number;
}): VideoZoomTransform {
  const {
    startScale,
    startX,
    startY,
    startDistance,
    currentDistance,
    startMidOffsetX,
    startMidOffsetY,
    currentMidOffsetX,
    currentMidOffsetY,
    stageWidth,
    stageHeight,
  } = params;

  if (!(startDistance > 0) || !(currentDistance > 0)) {
    return clampVideoZoomPan(startScale, startX, startY, stageWidth, stageHeight);
  }

  const SafeStartScale = Math.max(VIDEO_ZOOM_MIN, startScale);
  const rawNextScale = SafeStartScale * (currentDistance / startDistance);
  const nextScale = Math.min(
    VIDEO_ZOOM_MAX,
    Math.max(VIDEO_ZOOM_MIN, rawNextScale),
  );
  const ratio = nextScale / SafeStartScale;

  // Content local coord from stage center: p = (startMidOffset - startTranslate) / startScale
  // Maintain: currentMidOffset = p * nextScale + nextTranslate
  const nextX = currentMidOffsetX - (startMidOffsetX - startX) * ratio;
  const nextY = currentMidOffsetY - (startMidOffsetY - startY) * ratio;

  return clampVideoZoomPan(nextScale, nextX, nextY, stageWidth, stageHeight);
}

interface VideoPinchZoomStageProps {
  resetKey?: string | number | null;
  className?: string;
  /**
   * When true, single-finger drags at 1x pass through (`touch-pan-y`) so parent
   * surfaces like QuickFrameTimerModal can scrub frames horizontally with 1 finger
   * while 2-finger pinch zooms in and 1-finger drags pan once zoomed.
   */
  passthroughSingleFingerAt1x?: boolean;
  onZoomChange?: (isZoomed: boolean, scale: number) => void;
  children: React.ReactNode;
}

export const VideoPinchZoomStage: React.FC<VideoPinchZoomStageProps> = ({
  resetKey,
  className,
  passthroughSingleFingerAt1x = false,
  onZoomChange,
  children,
}) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const transformRef = useRef<VideoZoomTransform>({
    scale: VIDEO_ZOOM_MIN,
    x: 0,
    y: 0,
  });
  const [badgeScale, setBadgeScale] = useState<number>(VIDEO_ZOOM_MIN);
  const onZoomChangeRef = useRef(onZoomChange);
  onZoomChangeRef.current = onZoomChange;

  const gestureRef = useRef<
    | {
        mode: "pinch";
        startScale: number;
        startX: number;
        startY: number;
        startDistance: number;
        startMidOffsetX: number;
        startMidOffsetY: number;
      }
    | {
        mode: "pan";
        startX: number;
        startY: number;
        touchStartX: number;
        touchStartY: number;
      }
    | null
  >(null);

  const applyTransform = useCallback((next: VideoZoomTransform) => {
    transformRef.current = next;
    const el = contentRef.current;
    if (el) {
      if (next.scale <= VIDEO_ZOOM_MIN + 0.001) {
        el.style.transform = "";
      } else {
        el.style.transform = `translate3d(${next.x.toFixed(2)}px, ${next.y.toFixed(2)}px, 0) scale(${next.scale.toFixed(4)})`;
      }
    }
    const rounded =
      next.scale <= VIDEO_ZOOM_SNAP_RESET
        ? VIDEO_ZOOM_MIN
        : Math.round(next.scale * 10) / 10;
    setBadgeScale((prev) => (prev === rounded ? prev : rounded));
    onZoomChangeRef.current?.(rounded > VIDEO_ZOOM_MIN, next.scale);
  }, []);

  const resetZoom = useCallback(() => {
    gestureRef.current = null;
    applyTransform({ scale: VIDEO_ZOOM_MIN, x: 0, y: 0 });
  }, [applyTransform]);

  useEffect(() => {
    resetZoom();
  }, [resetKey, resetZoom]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const getStageMetrics = () => {
      const rect = stage.getBoundingClientRect();
      return {
        width: rect.width || stage.clientWidth || 320,
        height: rect.height || stage.clientHeight || 240,
        centerX: rect.left + rect.width / 2,
        centerY: rect.top + rect.height / 2,
      };
    };

    const beginPinch = (t0: Touch, t1: Touch) => {
      const { centerX, centerY } = getStageMetrics();
      const dx = t1.clientX - t0.clientX;
      const dy = t1.clientY - t0.clientY;
      const dist = Math.hypot(dx, dy);
      if (dist < 4) return;
      const midX = (t0.clientX + t1.clientX) / 2;
      const midY = (t0.clientY + t1.clientY) / 2;
      const cur = transformRef.current;
      gestureRef.current = {
        mode: "pinch",
        startScale: cur.scale,
        startX: cur.x,
        startY: cur.y,
        startDistance: dist,
        startMidOffsetX: midX - centerX,
        startMidOffsetY: midY - centerY,
      };
    };

    const beginPan = (t0: Touch) => {
      const cur = transformRef.current;
      if (cur.scale <= VIDEO_ZOOM_MIN + 0.01) {
        gestureRef.current = null;
        return;
      }
      gestureRef.current = {
        mode: "pan",
        startX: cur.x,
        startY: cur.y,
        touchStartX: t0.clientX,
        touchStartY: t0.clientY,
      };
    };

    const onTouchStart = (e: TouchEvent) => {
      const target = e.target as Element | null;
      if (target?.closest("[data-zoom-reset-btn='true']")) return;

      if (e.touches.length >= 2) {
        e.preventDefault();
        beginPinch(e.touches[0], e.touches[1]);
      } else if (
        e.touches.length === 1 &&
        transformRef.current.scale > VIDEO_ZOOM_MIN + 0.01
      ) {
        beginPan(e.touches[0]);
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      const g = gestureRef.current;
      if (e.touches.length >= 2) {
        e.preventDefault();
        if (!g || g.mode !== "pinch") {
          beginPinch(e.touches[0], e.touches[1]);
          return;
        }
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.hypot(
          t1.clientX - t0.clientX,
          t1.clientY - t0.clientY,
        );
        const { width, height, centerX, centerY } = getStageMetrics();
        const midX = (t0.clientX + t1.clientX) / 2;
        const midY = (t0.clientY + t1.clientY) / 2;
        const next = computeFocalPinchTransform({
          startScale: g.startScale,
          startX: g.startX,
          startY: g.startY,
          startDistance: g.startDistance,
          currentDistance: dist,
          startMidOffsetX: g.startMidOffsetX,
          startMidOffsetY: g.startMidOffsetY,
          currentMidOffsetX: midX - centerX,
          currentMidOffsetY: midY - centerY,
          stageWidth: width,
          stageHeight: height,
        });
        applyTransform(next);
        return;
      }

      if (e.touches.length === 1 && g?.mode === "pan") {
        const t0 = e.touches[0];
        const dx = t0.clientX - g.touchStartX;
        const dy = t0.clientY - g.touchStartY;
        if (Math.hypot(dx, dy) > 2) {
          e.preventDefault();
        }
        const { width, height } = getStageMetrics();
        const next = clampVideoZoomPan(
          transformRef.current.scale,
          g.startX + dx,
          g.startY + dy,
          width,
          height,
        );
        applyTransform(next);
      }
    };

    const onTouchEndOrCancel = (e: TouchEvent) => {
      if (e.touches.length >= 2) {
        beginPinch(e.touches[0], e.touches[1]);
        return;
      }
      if (transformRef.current.scale <= VIDEO_ZOOM_SNAP_RESET) {
        resetZoom();
        return;
      }
      if (e.touches.length === 1) {
        beginPan(e.touches[0]);
      } else {
        gestureRef.current = null;
      }
    };

    const onWheel = (e: WheelEvent) => {
      const cur = transformRef.current;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const { width, height, centerX, centerY } = getStageMetrics();
        const zoomFactor = Math.exp(-e.deltaY * 0.01);
        const rawScale = cur.scale * zoomFactor;
        const nextScale = Math.min(
          VIDEO_ZOOM_MAX,
          Math.max(VIDEO_ZOOM_MIN, rawScale),
        );
        if (nextScale <= VIDEO_ZOOM_SNAP_RESET && rawScale < cur.scale) {
          resetZoom();
          return;
        }
        const focalX = e.clientX - centerX;
        const focalY = e.clientY - centerY;
        const ratio = nextScale / Math.max(VIDEO_ZOOM_MIN, cur.scale);
        const nextX = focalX - (focalX - cur.x) * ratio;
        const nextY = focalY - (focalY - cur.y) * ratio;
        applyTransform(clampVideoZoomPan(nextScale, nextX, nextY, width, height));
        return;
      }

      if (cur.scale > VIDEO_ZOOM_MIN + 0.01) {
        e.preventDefault();
        const { width, height } = getStageMetrics();
        applyTransform(
          clampVideoZoomPan(
            cur.scale,
            cur.x - e.deltaX,
            cur.y - e.deltaY,
            width,
            height,
          ),
        );
      }
    };

    stage.addEventListener("touchstart", onTouchStart, { passive: false });
    stage.addEventListener("touchmove", onTouchMove, { passive: false });
    stage.addEventListener("touchend", onTouchEndOrCancel);
    stage.addEventListener("touchcancel", onTouchEndOrCancel);
    stage.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      stage.removeEventListener("touchstart", onTouchStart);
      stage.removeEventListener("touchmove", onTouchMove);
      stage.removeEventListener("touchend", onTouchEndOrCancel);
      stage.removeEventListener("touchcancel", onTouchEndOrCancel);
      stage.removeEventListener("wheel", onWheel);
    };
  }, [applyTransform, resetZoom]);

  // Desktop `0` shortcut resets active video zoom cleanly
  useEffect(() => {
    if (badgeScale <= VIDEO_ZOOM_MIN) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "0" || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      resetZoom();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [badgeScale, resetZoom]);

  const isZoomed = badgeScale > VIDEO_ZOOM_MIN;

  return (
    <div
      ref={stageRef}
      data-asr-no-page-zoom="true"
      data-video-zoomed={isZoomed ? "true" : undefined}
      className={cn(
        "relative overflow-hidden select-none",
        passthroughSingleFingerAt1x && !isZoomed ? "touch-pan-y" : "touch-none",
        className,
      )}
    >
      <div
        ref={contentRef}
        data-video-zoom-content="true"
        className="w-full h-full flex items-center justify-center origin-center will-change-transform"
      >
        {children}
      </div>

      {isZoomed && (
        <button
          type="button"
          data-zoom-reset-btn="true"
          onClick={(e) => {
            e.stopPropagation();
            resetZoom();
          }}
          aria-label={`Reset ${badgeScale.toFixed(1)}x video zoom`}
          title="Reset zoom (0)"
          className="absolute top-2.5 right-2.5 z-20 min-h-[44px] min-w-[44px] px-2.5 rounded-xl bg-black/80 hover:bg-orange-600/90 border border-orange-400/45 hover:border-orange-300/60 text-orange-100 hover:text-white font-mono text-[11px] font-black tabular-nums inline-flex items-center justify-center gap-1 shadow-xl transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
        >
          <span>{badgeScale.toFixed(1)}x</span>
          <X size={13} strokeWidth={2.5} />
        </button>
      )}
    </div>
  );
};
