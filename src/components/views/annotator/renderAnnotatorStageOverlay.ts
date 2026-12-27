import type React from "react";
import {
  type AnnotatorKeyframe,
  type AnnotatorMask,
  type Point2D,
  type VertexHit,
  SHAPE_PRESETS,
  computeFreezeAnimState,
  computeLiveRunClock,
  findNearbyKeyframe,
  isNearFirstPoint,
  isVerticalSkyLaserTool,
  renderDraftPolygonMaskToCanvas,
  renderDraftShapeToCanvas,
  renderEraserCursorToCanvas,
  renderKeyframeOverlay,
  renderLiveRunTimerToCanvas,
  renderMagnifierLoupeToCanvas,
  renderSkyLaserAimPreviewToCanvas,
  renderTopCourseBadgeToCanvas,
} from "../../../lib/annotator-utils";
import type { AnnotatorDrawingState, ZoomLevel } from "./AnnotatorStageToolbar";

export interface AnnotatorStageOverlayRenderParams {
  video: HTMLVideoElement;
  canvas: HTMLCanvasElement;
  time: number;
  keyframes: AnnotatorKeyframe[];
  activeLiveFreeze: {
    kf: AnnotatorKeyframe;
    startedAtMs: number;
    durationMs: number;
  } | null;
  lastFrozenId: string | null;
  showHudOverlay: boolean;
  courseName: string;
  showLiveTimer: boolean;
  showWatermark: boolean;
  verticalSafeHud: boolean;
  isPlaying: boolean;
  panMode: boolean;
  zoom: ZoomLevel;
  loupeEnabled: boolean;
  cursorPoint: Point2D | null;
  drawingState: AnnotatorDrawingState;
  fastTwoPointLaser: boolean;
  hasDraggedDrawAnchor: boolean;
  isDraggingVertex: boolean;
  eraserActive: boolean;
  eraserMode: "brush" | "polygon";
  eraserRadiusScale: number;
  activeEraserStroke: AnnotatorMask | null;
  draftMaskPolyPoints: Point2D[];
  altKeyHeld: boolean;
  selectedShapeId: string | null;
  hoveredVertex: VertexHit | null;
  hoveredArrowMidId: string | null;
  isTouchPointer: boolean;
  lastOverlaySigRef: React.MutableRefObject<string>;
  cleanLoupeCanvasRef: React.MutableRefObject<HTMLCanvasElement | null>;
  cleanLoupeCacheKeyRef: React.MutableRefObject<string>;
  renderWatermark: (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
  ) => void;
}

/**
 * Draws the vector-only checkpoint shapes, HUD timer/course pill, watermark, eraser cursor,
 * and cached 3x magnifier loupe over the hardware-composited `<video>` stage.
 * Dirty-checks static HUD signatures during normal motion so unchanged frames execute 0 canvas calls.
 */
export function renderAnnotatorVectorOverlay(
  params: AnnotatorStageOverlayRenderParams,
): void {
  const {
    video,
    canvas,
    time,
    keyframes,
    activeLiveFreeze,
    lastFrozenId,
    showHudOverlay,
    courseName,
    showLiveTimer,
    showWatermark,
    verticalSafeHud,
    isPlaying,
    panMode,
    zoom,
    loupeEnabled,
    cursorPoint,
    drawingState,
    fastTwoPointLaser,
    hasDraggedDrawAnchor,
    isDraggingVertex,
    eraserActive,
    eraserMode,
    eraserRadiusScale,
    activeEraserStroke,
    draftMaskPolyPoints,
    altKeyHeld,
    selectedShapeId,
    hoveredVertex,
    hoveredArrowMidId,
    isTouchPointer,
    lastOverlaySigRef,
    cleanLoupeCanvasRef,
    cleanLoupeCacheKeyRef,
    renderWatermark,
  } = params;

  const activeKf =
    (activeLiveFreeze ? activeLiveFreeze.kf : undefined) ||
    (lastFrozenId && video.paused
      ? keyframes.find((k) => k.id === lastFrozenId)
      : undefined) ||
    (video.paused ? findNearbyKeyframe(keyframes, time, 0.05) : undefined);

  const shouldShowLoupe =
    loupeEnabled &&
    zoom === 1 &&
    !isPlaying &&
    !panMode &&
    cursorPoint !== null &&
    (drawingState.active ||
      isDraggingVertex ||
      (eraserActive && eraserMode === "polygon"));

  const liveClock =
    showLiveTimer && keyframes.length > 0
      ? computeLiveRunClock(time, keyframes, Boolean(activeKf))
      : null;

  const hasDynamicVectorStage =
    Boolean(activeKf) ||
    shouldShowLoupe ||
    drawingState.active ||
    (eraserActive && !panMode && !isPlaying);

  if (!hasDynamicVectorStage) {
    const staticHudSig = `${canvas.width}x${canvas.height}|${
      liveClock
        ? `${liveClock.visible ? 1 : 0}:${liveClock.state}:${liveClock.elapsedSec.toFixed(2)}:${courseName}:${verticalSafeHud ? 1 : 0}`
        : `${showHudOverlay ? 1 : 0}:${courseName}:${verticalSafeHud ? 1 : 0}`
    }|${showWatermark ? 1 : 0}`;
    if (staticHudSig === lastOverlaySigRef.current) {
      return;
    }
    lastOverlaySigRef.current = staticHudSig;
  } else {
    lastOverlaySigRef.current = "";
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (shouldShowLoupe && typeof document !== "undefined") {
    if (!cleanLoupeCanvasRef.current) {
      cleanLoupeCanvasRef.current = document.createElement("canvas");
    }
    const cleanCanvas = cleanLoupeCanvasRef.current;
    if (
      cleanCanvas.width !== canvas.width ||
      cleanCanvas.height !== canvas.height
    ) {
      cleanCanvas.width = canvas.width;
      cleanCanvas.height = canvas.height;
      cleanLoupeCacheKeyRef.current = "";
    }
    const loupeKey =
      isDraggingVertex || activeEraserStroke
        ? ""
        : `${canvas.width}x${canvas.height}|${time.toFixed(4)}|${activeKf?.id ?? "none"}|${activeKf?.shapes.length ?? 0}|${activeKf?.masks?.length ?? 0}`;
    if (!loupeKey || cleanLoupeCacheKeyRef.current !== loupeKey) {
      const cleanCtx = cleanCanvas.getContext("2d");
      if (cleanCtx) {
        cleanCtx.drawImage(video, 0, 0, canvas.width, canvas.height);
        if (activeKf) {
          renderKeyframeOverlay(
            cleanCtx,
            activeKf,
            canvas.width,
            canvas.height,
            {
              showHudOverlay: false,
              courseName,
              allKeyframes: keyframes,
              showHandles: false,
              activeEraserStroke,
              verticalSafeHud,
              hideTopCoursePill: true,
            },
          );
        }
        cleanLoupeCacheKeyRef.current = loupeKey;
      }
    }
  }

  if (activeKf) {
    let animProgress = 1;
    let opacity = 1;
    if (activeLiveFreeze && activeLiveFreeze.kf.id === activeKf.id) {
      const elapsedSec =
        (performance.now() - activeLiveFreeze.startedAtMs) / 1000;
      const anim = computeFreezeAnimState(elapsedSec, activeKf.freezeDuration);
      animProgress = anim.intro;
      opacity = anim.outro;
    }

    renderKeyframeOverlay(ctx, activeKf, canvas.width, canvas.height, {
      showHudOverlay,
      courseName,
      allKeyframes: keyframes,
      showHandles:
        video.paused && !isPlaying && !drawingState.active && !eraserActive,
      selectedShapeId,
      hoveredVertex,
      hoveredArrowMidId,
      activeEraserStroke,
      animProgress,
      opacity,
      verticalSafeHud,
      hideTopCoursePill: true,
    });
  }

  if (liveClock) {
    if (liveClock.visible) {
      renderLiveRunTimerToCanvas(ctx, canvas.width, canvas.height, {
        courseName,
        elapsedSec: liveClock.elapsedSec,
        state: liveClock.state,
        verticalSafeHud,
      });
    }
  } else if (showHudOverlay && courseName.trim()) {
    renderTopCourseBadgeToCanvas(
      ctx,
      canvas.width,
      canvas.height,
      courseName,
      { verticalSafeHud },
    );
  }

  if (showWatermark) {
    renderWatermark(ctx, canvas.width, canvas.height);
  }

  if (eraserActive && !panMode && !isPlaying) {
    if (eraserMode === "polygon" && draftMaskPolyPoints.length > 0) {
      const snapRadiusPx = Math.max(
        14,
        Math.min(canvas.width, canvas.height) * 0.025,
      );
      const snapClose =
        cursorPoint !== null &&
        isNearFirstPoint(
          cursorPoint,
          draftMaskPolyPoints,
          canvas.width,
          canvas.height,
          snapRadiusPx,
        );
      renderDraftPolygonMaskToCanvas(
        ctx,
        draftMaskPolyPoints,
        cursorPoint,
        canvas.width,
        canvas.height,
        snapClose,
        altKeyHeld,
      );
    } else if (eraserMode === "brush" && cursorPoint) {
      renderEraserCursorToCanvas(
        ctx,
        cursorPoint,
        eraserRadiusScale,
        canvas.width,
        canvas.height,
        altKeyHeld,
      );
    }
  }

  if (
    drawingState.active &&
    fastTwoPointLaser &&
    isVerticalSkyLaserTool(drawingState.toolId)
  ) {
    const skyAnchor = drawingState.points[0] ?? cursorPoint;
    const skyAim =
      drawingState.points.length >= 1 && hasDraggedDrawAnchor
        ? cursorPoint
        : null;
    if (skyAnchor) {
      renderSkyLaserAimPreviewToCanvas(
        ctx,
        skyAnchor,
        drawingState.color,
        drawingState.strokeScale,
        canvas.width,
        canvas.height,
        skyAim,
      );
    }
  } else if (drawingState.active && drawingState.points.length > 0) {
    const preset = SHAPE_PRESETS[drawingState.shapeType];
    const snapRadiusPx = Math.max(
      14,
      Math.min(canvas.width, canvas.height) * 0.025,
    );
    const snapToClose =
      preset.isPolygon &&
      cursorPoint !== null &&
      isNearFirstPoint(
        cursorPoint,
        drawingState.points,
        canvas.width,
        canvas.height,
        snapRadiusPx,
      );

    renderDraftShapeToCanvas(
      ctx,
      drawingState.points,
      cursorPoint,
      drawingState.shapeType,
      drawingState.color,
      drawingState.strokeScale,
      canvas.width,
      canvas.height,
      snapToClose,
      hasDraggedDrawAnchor,
    );
  }

  if (shouldShowLoupe && cursorPoint) {
    renderMagnifierLoupeToCanvas(
      ctx,
      canvas,
      cursorPoint,
      canvas.width,
      canvas.height,
      drawingState.active
        ? drawingState.color
        : eraserActive
          ? altKeyHeld
            ? "#38bdf8"
            : "#fbbf24"
          : "#ffffff",
      {
        isTouch: isTouchPointer,
        cleanSource: cleanLoupeCanvasRef.current ?? undefined,
        drawTargetReticle:
          isTouchPointer &&
          (drawingState.active || (eraserActive && eraserMode === "polygon")),
      },
    );
  }
}
