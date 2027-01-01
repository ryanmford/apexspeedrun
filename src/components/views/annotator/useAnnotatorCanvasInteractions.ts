import type React from "react";
import { useRef } from "react";
import {
  type AnnotatorKeyframe,
  type AnnotatorMask,
  type AnnotatorShapeType,
  type AnnotatorToolId,
  type Point2D,
  type VertexHit,
  SHAPE_PRESETS,
  applyDraggedShapeVertex,
  applyTranslatedShapePoints,
  buildAxisAlignedQuad,
  buildSkyLaserPoints,
  buildVerticalSkyLaserPoints,
  clampPoint,
  clientToClampedPoint,
  clientToNormalizedPoint,
  computeTouchOffsetNormalizedPoint,
  hitTestArrowCurveMidpoint,
  hitTestKeyframeShapeBody,
  hitTestKeyframeVertex,
  hitTestPolygonEdgeForInsert,
  insertShapeVertex,
  isNearFirstPoint,
  isSkyLaserShape,
  isVerticalSkyLaserTool,
  makeId,
  resolveShapeHandleNormalizedPoint,
  snapPointToAngle,
  stepFrameTime,
} from "../../../lib/annotator-utils";
import { triggerVideoLabTactileTick } from "../../../lib/video-lab-shared";
import {
  ZOOM_LEVELS,
  type AnnotatorDrawingState,
  type ZoomLevel,
} from "./AnnotatorStageToolbar";

export interface UseAnnotatorCanvasInteractionsParams {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  stageScrollRef: React.RefObject<HTMLDivElement | null>;
  videoSrc: string | null;
  isPlaying: boolean;
  setIsPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  isMuted: boolean;
  isTouchInput: boolean;
  setIsTouchInput: React.Dispatch<React.SetStateAction<boolean>>;
  currentTime: number;
  setCurrentTime: React.Dispatch<React.SetStateAction<number>>;
  duration: number;
  fps: 24 | 30 | 60;
  zoom: ZoomLevel;
  changeZoom: (nextZoom: ZoomLevel) => void;
  stepZoom: (dir: -1 | 1) => void;
  panMode: boolean;
  drawingState: AnnotatorDrawingState;
  setDrawingState: React.Dispatch<React.SetStateAction<AnnotatorDrawingState>>;
  fastTwoPointLaser: boolean;
  fastFourPointQuad: boolean;
  eraserActive: boolean;
  eraserMode: "brush" | "polygon";
  eraserRadiusScale: number;
  setEraserRadiusScale: React.Dispatch<React.SetStateAction<number>>;
  setActiveEraserStroke: React.Dispatch<React.SetStateAction<AnnotatorMask | null>>;
  draftMaskPolyPoints: Point2D[];
  setDraftMaskPolyPoints: React.Dispatch<React.SetStateAction<Point2D[]>>;
  nearbyKeyframe: AnnotatorKeyframe | undefined;
  selectedShapeId: string | null;
  setSelectedKeyframeId: React.Dispatch<React.SetStateAction<string | null>>;
  setSelectedShapeId: React.Dispatch<React.SetStateAction<string | null>>;
  setCursorPoint: React.Dispatch<React.SetStateAction<Point2D | null>>;
  hoveredVertex: VertexHit | null;
  setHoveredVertex: React.Dispatch<React.SetStateAction<VertexHit | null>>;
  hoveredArrowMidId: string | null;
  setHoveredArrowMidId: React.Dispatch<React.SetStateAction<string | null>>;
  hoveredShapeId: string | null;
  setHoveredShapeId: React.Dispatch<React.SetStateAction<string | null>>;
  setKeyframes: React.Dispatch<React.SetStateAction<AnnotatorKeyframe[]>>;
  clearFreezeTimer: () => void;
  pushHistory: () => void;
  showToast: (msg: string) => void;
  seekToTime: (
    targetSec: number,
    pausePlayback?: boolean,
    opts?: { fast?: boolean },
  ) => void;
  handlePlayPause: () => void;
  pauseAndAnchorToPresentedFrame?: () => number;
  finalizeDraftShape: () => void;
  commitPolygonMask: (
    keyframeId: string,
    points: Point2D[],
    restore: boolean,
  ) => void;
  commitShapePoints: (
    points: Point2D[],
    toolId: AnnotatorToolId,
    shapeType: AnnotatorShapeType,
    color: string,
    strokeScale: number,
    targetKeyframeId: string | null,
    selectCommittedShape?: boolean,
  ) => void;
  draggingVertexRef: React.MutableRefObject<{
    keyframeId: string;
    shapeId: string;
    pointIndex: number;
  } | null>;
  draggingShapeRef: React.MutableRefObject<{
    keyframeId: string;
    shapeId: string;
    startPt: Point2D;
    origPoints: Point2D[];
  } | null>;
  dragDrawAnchorRef: React.MutableRefObject<{
    clientX: number;
    clientY: number;
    point: Point2D;
    hasDragged: boolean;
  } | null>;
  activeEraserRef: React.MutableRefObject<{
    keyframeId: string;
    stroke: AnnotatorMask;
  } | null>;
  lastPointerTypeRef: React.MutableRefObject<string>;
}

export function useAnnotatorCanvasInteractions(
  params: UseAnnotatorCanvasInteractionsParams,
) {
  const {
    canvasRef,
    videoRef,
    stageScrollRef,
    videoSrc,
    isPlaying,
    setIsPlaying,
    isMuted,
    isTouchInput,
    setIsTouchInput,
    currentTime,
    setCurrentTime,
    duration,
    fps,
    zoom,
    changeZoom,
    stepZoom,
    panMode,
    drawingState,
    setDrawingState,
    fastTwoPointLaser,
    fastFourPointQuad,
    eraserActive,
    eraserMode,
    eraserRadiusScale,
    setEraserRadiusScale,
    setActiveEraserStroke,
    draftMaskPolyPoints,
    setDraftMaskPolyPoints,
    nearbyKeyframe,
    selectedShapeId,
    setSelectedKeyframeId,
    setSelectedShapeId,
    setCursorPoint,
    hoveredVertex,
    setHoveredVertex,
    hoveredArrowMidId,
    setHoveredArrowMidId,
    hoveredShapeId,
    setHoveredShapeId,
    setKeyframes,
    clearFreezeTimer,
    pushHistory,
    showToast,
    seekToTime,
    handlePlayPause,
    finalizeDraftShape,
    commitPolygonMask,
    commitShapePoints,
    draggingVertexRef,
    draggingShapeRef,
    dragDrawAnchorRef,
    activeEraserRef,
    lastPointerTypeRef,
  } = params;

  const panningRef = useRef<{
    startClientX: number;
    startClientY: number;
    startScrollLeft: number;
    startScrollTop: number;
  } | null>(null);
  const emptyCanvasClickRef = useRef<{
    pointerId: number;
    clientX: number;
    clientY: number;
    startTimeSec: number;
    isScrubbingFrames: boolean;
    hadSelectedShape: boolean;
    startedOnKeyframe: boolean;
  } | null>(null);
  const stageTouchesRef = useRef<Map<number, { x: number; y: number }>>(
    new Map(),
  );
  const stagePinchRef = useRef<{
    startDist: number;
    startZoomIdx: number;
  } | null>(null);
  const touchAimRef = useRef<{
    pointerId: number;
    mode: "draw" | "mask-poly";
  } | null>(null);
  const draggingVertexOffsetRef = useRef<{
    dxNorm: number;
    dyNorm: number;
  } | null>(null);

  const getNormalizedPointer = (
    e:
      | React.PointerEvent<HTMLCanvasElement>
      | React.MouseEvent<HTMLCanvasElement>,
  ): Point2D | null => {
    const c = canvasRef.current;
    return c && c.width > 0 && c.height > 0
      ? clientToNormalizedPoint(
          e.clientX,
          e.clientY,
          c.getBoundingClientRect(),
          c.width,
          c.height,
        )
      : null;
  };

  const getClampedPointer = (
    e: React.PointerEvent<HTMLCanvasElement>,
    c: HTMLCanvasElement,
  ): Point2D =>
    clientToClampedPoint(
      e.clientX,
      e.clientY,
      c.getBoundingClientRect(),
      c.width,
      c.height,
    );

  const maybeSnapPoint = (
    pt: Point2D,
    shiftKey: boolean,
    canvas: HTMLCanvasElement,
    anchorOverride?: Point2D,
  ): Point2D => {
    if (!shiftKey) return pt;
    const anchor =
      anchorOverride ||
      (drawingState.points.length > 0
        ? drawingState.points[drawingState.points.length - 1]
        : null);
    if (!anchor) return pt;
    return snapPointToAngle(anchor, pt, canvas.width, canvas.height);
  };

  const handleCanvasPointerDown = (
    e: React.PointerEvent<HTMLCanvasElement>,
  ) => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video || !videoSrc) return;

    lastPointerTypeRef.current = e.pointerType || "mouse";
    const nextTouch = e.pointerType === "touch";
    if (nextTouch !== isTouchInput) {
      setIsTouchInput(nextTouch);
    }

    if (e.pointerType === "touch") {
      stageTouchesRef.current.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
      });
      if (stageTouchesRef.current.size === 2) {
        dragDrawAnchorRef.current = null;
        touchAimRef.current = null;
        panningRef.current = null;
        draggingVertexRef.current = null;
        draggingVertexOffsetRef.current = null;
        draggingShapeRef.current = null;
        emptyCanvasClickRef.current = null;
        const pts = Array.from(stageTouchesRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (dist > 8) {
          stagePinchRef.current = {
            startDist: dist,
            startZoomIdx: Math.max(0, ZOOM_LEVELS.indexOf(zoom)),
          };
        }
        return;
      }
    }

    // Mode 0: Hand-pan while zoomed (Pan toggle, Alt+Drag when not erasing, or Middle Mouse)
    if (
      zoom > 1 &&
      (panMode || (!eraserActive && e.altKey) || e.button === 1)
    ) {
      const scroller = stageScrollRef.current;
      if (scroller) {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        panningRef.current = {
          startClientX: e.clientX,
          startClientY: e.clientY,
          startScrollLeft: scroller.scrollLeft,
          startScrollTop: scroller.scrollTop,
        };
      }
      return;
    }

    if (e.button !== 0 && e.pointerType === "mouse") return;

    const rawPt =
      e.pointerType === "touch" &&
      (drawingState.active || (eraserActive && eraserMode === "polygon"))
        ? computeTouchOffsetNormalizedPoint(
            e.clientX,
            e.clientY,
            canvas.getBoundingClientRect(),
            canvas.width,
            canvas.height,
            -38,
            true,
          )
        : getNormalizedPointer(e);
    if (!rawPt) return;

    // Mode A: Non-destructive Occlusion Eraser (Brush OR Polygon Cutout; Alt restores)
    if (eraserActive) {
      if (!nearbyKeyframe) {
        showToast("Jump to a freeze frame first to paint an occlusion mask.");
        return;
      }
      if (!video.paused) {
        clearFreezeTimer();
        video.pause();
        setIsPlaying(false);
      }

      if (eraserMode === "polygon") {
        if (e.pointerType === "touch") {
          e.currentTarget.setPointerCapture(e.pointerId);
          touchAimRef.current = { pointerId: e.pointerId, mode: "mask-poly" };
          setCursorPoint(rawPt);
          return;
        }
        const snapRadiusPx = Math.max(
          14,
          Math.min(canvas.width, canvas.height) * 0.025,
        );
        if (
          isNearFirstPoint(
            rawPt,
            draftMaskPolyPoints,
            canvas.width,
            canvas.height,
            snapRadiusPx,
          )
        ) {
          commitPolygonMask(nearbyKeyframe.id, draftMaskPolyPoints, e.altKey);
          return;
        }
        setDraftMaskPolyPoints((prev) => [...prev, rawPt]);
        return;
      }

      e.currentTarget.setPointerCapture(e.pointerId);
      const stroke: AnnotatorMask = {
        id: makeId("mk"),
        points: [rawPt],
        radiusScale: eraserRadiusScale,
        mode: "brush",
        ...(e.altKey ? { restore: true } : {}),
      };
      activeEraserRef.current = {
        keyframeId: nearbyKeyframe.id,
        stroke,
      };
      setActiveEraserStroke(stroke);
      return;
    }

    // Mode B: Active shape drawing (Hold-Slide-Release reticle on touch; Click-Click & Press-Drag-Release on mouse)
    if (drawingState.active) {
      if (!video.paused) {
        clearFreezeTimer();
        video.pause();
        setIsPlaying(false);
      }

      const pt = maybeSnapPoint(rawPt, e.shiftKey, canvas);

      if (e.pointerType === "touch") {
        e.currentTarget.setPointerCapture(e.pointerId);
        touchAimRef.current = { pointerId: e.pointerId, mode: "draw" };
        setCursorPoint(pt);
        return;
      }

      const preset = SHAPE_PRESETS[drawingState.shapeType];
      const snapRadiusPx = Math.max(
        14,
        Math.min(canvas.width, canvas.height) * 0.025,
      );

      // Click near first vertex to auto-close polygon
      if (
        preset.isPolygon &&
        isNearFirstPoint(
          pt,
          drawingState.points,
          canvas.width,
          canvas.height,
          snapRadiusPx,
        )
      ) {
        commitShapePoints(
          drawingState.points,
          drawingState.toolId,
          drawingState.shapeType,
          drawingState.color,
          drawingState.strokeScale,
          drawingState.targetKeyframeId,
        );
        return;
      }

      const supportsFirstGestureDrag =
        drawingState.shapeType === "arrow" ||
        (fastTwoPointLaser && drawingState.shapeType === "laser") ||
        preset.isPolygon;

      // Start press-drag-release tracking on 1st point (2-pt line/arrow OR 1-drag rectangular block)
      if (supportsFirstGestureDrag && drawingState.points.length === 0) {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragDrawAnchorRef.current = {
          clientX: e.clientX,
          clientY: e.clientY,
          point: pt,
          hasDragged: false,
        };
        setDrawingState((prev) => ({ ...prev, points: [pt] }));
        setCursorPoint(pt);
        return;
      }

      const nextPoints = [...drawingState.points, pt];
      const autoFinishFastLaser =
        fastTwoPointLaser &&
        drawingState.shapeType === "laser" &&
        nextPoints.length >= 2;
      const autoFinishQuad =
        fastFourPointQuad && preset.isPolygon && nextPoints.length >= 4;

      if (
        (preset.maxPoints && nextPoints.length >= preset.maxPoints) ||
        autoFinishFastLaser ||
        autoFinishQuad
      ) {
        commitShapePoints(
          nextPoints,
          drawingState.toolId,
          drawingState.shapeType,
          drawingState.color,
          drawingState.strokeScale,
          drawingState.targetKeyframeId,
        );
        return;
      }

      setDrawingState((prev) => ({ ...prev, points: nextPoints }));
      return;
    }

    // Clicking anywhere on the video while playing pauses immediately on that exact painted frame
    if (!video.paused || isPlaying) {
      if (params.pauseAndAnchorToPresentedFrame) {
        params.pauseAndAnchorToPresentedFrame();
      } else {
        clearFreezeTimer();
        video.pause();
        setCurrentTime(video.currentTime);
        setIsPlaying(false);
      }
      return;
    }

    // Mode C: Drag existing vertices, bend straight arrow midpoint, drag whole shapes, or click empty video to play
    if (nearbyKeyframe) {
      const rect = canvas.getBoundingClientRect();
      const cssToCanvas = rect.width > 0 ? canvas.width / rect.width : 1;
      const minHitCanvasPx =
        e.pointerType === "touch" ? Math.max(28, 28 * cssToCanvas) : 16;
      const hitRadiusPx = Math.max(
        minHitCanvasPx,
        Math.min(canvas.width, canvas.height) * 0.028,
      );

      // C1. Existing vertex handle
      const hit = hitTestKeyframeVertex(
        rawPt,
        nearbyKeyframe,
        canvas.width,
        canvas.height,
        hitRadiusPx,
      );
      if (hit) {
        pushHistory();
        e.currentTarget.setPointerCapture(e.pointerId);
        const hitShape = nearbyKeyframe.shapes.find((s) => s.id === hit.shapeId);
        const hitVertexPt = hitShape
          ? resolveShapeHandleNormalizedPoint(
              hitShape,
              hit.pointIndex,
              canvas.width,
              canvas.height,
            )
          : undefined;
        if (e.pointerType === "touch" && hitVertexPt) {
          const startClamped = getClampedPointer(e, canvas);
          draggingVertexOffsetRef.current = {
            dxNorm: hitVertexPt.x - startClamped.x,
            dyNorm: hitVertexPt.y - startClamped.y,
          };
          setCursorPoint(hitVertexPt);
        } else {
          draggingVertexOffsetRef.current = null;
        }
        draggingVertexRef.current = {
          keyframeId: nearbyKeyframe.id,
          shapeId: hit.shapeId,
          pointIndex: hit.pointIndex,
        };
        setSelectedKeyframeId(nearbyKeyframe.id);
        setSelectedShapeId(hit.shapeId);
        setHoveredVertex(hit);
        return;
      }

      // C2. Virtual midpoint diamond on 2-pt straight arrow -> upgrades to 3-pt curved Bezier arrow
      const arrowMid = hitTestArrowCurveMidpoint(
        rawPt,
        nearbyKeyframe,
        canvas.width,
        canvas.height,
        hitRadiusPx,
      );
      if (arrowMid) {
        pushHistory();
        e.currentTarget.setPointerCapture(e.pointerId);
        if (e.pointerType === "touch") {
          const startClamped = getClampedPointer(e, canvas);
          draggingVertexOffsetRef.current = {
            dxNorm: arrowMid.midpoint.x - startClamped.x,
            dyNorm: arrowMid.midpoint.y - startClamped.y,
          };
          setCursorPoint(arrowMid.midpoint);
        } else {
          draggingVertexOffsetRef.current = null;
        }
        setKeyframes((prev) =>
          prev.map((kf) =>
            kf.id !== nearbyKeyframe.id
              ? kf
              : {
                  ...kf,
                  shapes: kf.shapes.map((sh) =>
                    sh.id === arrowMid.shapeId && sh.points.length === 2
                      ? {
                          ...sh,
                          points: [
                            sh.points[0],
                            arrowMid.midpoint,
                            sh.points[1],
                          ],
                        }
                      : sh,
                  ),
                },
          ),
        );
        draggingVertexRef.current = {
          keyframeId: nearbyKeyframe.id,
          shapeId: arrowMid.shapeId,
          pointIndex: 1,
        };
        setSelectedKeyframeId(nearbyKeyframe.id);
        setSelectedShapeId(arrowMid.shapeId);
        return;
      }

      // C3. Whole-shape body drag
      const bodyHitId = hitTestKeyframeShapeBody(
        rawPt,
        nearbyKeyframe,
        canvas.width,
        canvas.height,
        hitRadiusPx * 0.85,
      );
      if (bodyHitId) {
        const shape = nearbyKeyframe.shapes.find((s) => s.id === bodyHitId);
        if (shape) {
          pushHistory();
          e.currentTarget.setPointerCapture(e.pointerId);
          draggingShapeRef.current = {
            keyframeId: nearbyKeyframe.id,
            shapeId: shape.id,
            startPt: rawPt,
            origPoints: shape.points.map((p) => ({ ...p })),
          };
          setSelectedKeyframeId(nearbyKeyframe.id);
          setSelectedShapeId(shape.id);
          setHoveredShapeId(shape.id);
          return;
        }
      }
    }

    const hadSelectedShape = Boolean(selectedShapeId);
    if (hadSelectedShape) {
      setSelectedShapeId(null);
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    emptyCanvasClickRef.current = {
      pointerId: e.pointerId,
      clientX: e.clientX,
      clientY: e.clientY,
      startTimeSec: video.currentTime,
      isScrubbingFrames: false,
      hadSelectedShape,
      startedOnKeyframe: Boolean(nearbyKeyframe),
    };
  };

  const handleCanvasPointerMove = (
    e: React.PointerEvent<HTMLCanvasElement>,
  ) => {
    const canvas = canvasRef.current;
    if (!canvas || canvas.width === 0 || canvas.height === 0) return;

    if (e.pointerType) {
      lastPointerTypeRef.current = e.pointerType;
    }

    if (e.pointerType === "touch" && stageTouchesRef.current.has(e.pointerId)) {
      stageTouchesRef.current.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
      });
      if (stageTouchesRef.current.size >= 2 && stagePinchRef.current) {
        const pts = Array.from(stageTouchesRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (dist > 8 && stagePinchRef.current.startDist > 8) {
          const ratio = dist / stagePinchRef.current.startDist;
          const stepDelta = Math.round(Math.log(ratio) / Math.log(1.32));
          const nextIdx = Math.max(
            0,
            Math.min(
              ZOOM_LEVELS.length - 1,
              stagePinchRef.current.startZoomIdx + stepDelta,
            ),
          );
          const nextZoom = ZOOM_LEVELS[nextIdx];
          if (nextZoom !== zoom) {
            changeZoom(nextZoom);
          }
        }
        return;
      }
    }

    // Active touch Hold-Slide-Release reticle aiming (-38px finger clearance)
    if (
      touchAimRef.current &&
      touchAimRef.current.pointerId === e.pointerId
    ) {
      const aimed =
        computeTouchOffsetNormalizedPoint(
          e.clientX,
          e.clientY,
          canvas.getBoundingClientRect(),
          canvas.width,
          canvas.height,
          -38,
          true,
        ) ?? getClampedPointer(e, canvas);
      setCursorPoint(
        touchAimRef.current.mode === "draw"
          ? maybeSnapPoint(aimed, e.shiftKey, canvas)
          : aimed,
      );
      return;
    }

    // Active zoomed panning
    if (panningRef.current && stageScrollRef.current) {
      const p = panningRef.current;
      stageScrollRef.current.scrollLeft =
        p.startScrollLeft - (e.clientX - p.startClientX);
      stageScrollRef.current.scrollTop =
        p.startScrollTop - (e.clientY - p.startClientY);
      return;
    }

    // Paused empty-canvas horizontal drag frame-scrubbing (1 frame per 12px)
    if (
      emptyCanvasClickRef.current &&
      emptyCanvasClickRef.current.pointerId === e.pointerId &&
      stageTouchesRef.current.size < 2
    ) {
      const scrub = emptyCanvasClickRef.current;
      const dx = e.clientX - scrub.clientX;
      const dy = e.clientY - scrub.clientY;
      const scrubThresholdPx = scrub.startedOnKeyframe ? 22 : 8;
      if (
        !scrub.isScrubbingFrames &&
        Math.abs(dx) >= scrubThresholdPx &&
        Math.abs(dx) > Math.abs(dy)
      ) {
        scrub.isScrubbingFrames = true;
      }
      if (scrub.isScrubbingFrames) {
        const frameDelta = Math.trunc(dx / 12);
        const target = stepFrameTime(
          scrub.startTimeSec,
          frameDelta,
          fps,
          duration || videoRef.current?.duration || 0,
        );
        if (Math.abs(target - currentTime) > 0.0005) {
          triggerVideoLabTactileTick("frame", !isMuted);
          seekToTime(target, true);
        }
        return;
      }
    }

    const rawPt = getNormalizedPointer(e);

    // Press-drag-release live preview for Sky Laser (click=0°, drag=tilt), 2-pt laser/arrow, or 1-drag polygon box
    if (dragDrawAnchorRef.current && drawingState.active) {
      const clamped = getClampedPointer(e, canvas);
      const anchor = dragDrawAnchorRef.current;
      const isPoly = SHAPE_PRESETS[drawingState.shapeType].isPolygon;
      const isSkyDraw =
        fastTwoPointLaser && isVerticalSkyLaserTool(drawingState.toolId);
      const dragThresh = isSkyDraw ? 8 : (isPoly ? 16 : 12);
      if (
        Math.hypot(e.clientX - anchor.clientX, e.clientY - anchor.clientY) >
        dragThresh
      ) {
        anchor.hasDragged = true;
      }
      setCursorPoint(
        isPoly || isSkyDraw
          ? clamped
          : maybeSnapPoint(clamped, e.shiftKey, canvas, anchor.point),
      );
      return;
    }

    // Active occlusion eraser painting
    if (activeEraserRef.current) {
      const clamped = getClampedPointer(e, canvas);
      setCursorPoint(clamped);
      const current = activeEraserRef.current;
      const last = current.stroke.points[current.stroke.points.length - 1];
      const distPx = Math.hypot(
        (clamped.x - last.x) * canvas.width,
        (clamped.y - last.y) * canvas.height,
      );
      if (distPx >= 2.5) {
        const nextStroke: AnnotatorMask = {
          ...current.stroke,
          points: [...current.stroke.points, clamped],
        };
        current.stroke = nextStroke;
        setActiveEraserStroke(nextStroke);
      }
      return;
    }

    // Active single-vertex drag (Shift snaps 45° on standard shapes or bypasses 0° magnet on sky lasers; touch preserves grab delta)
    if (draggingVertexRef.current) {
      const rawClamped = getClampedPointer(e, canvas);
      const off = draggingVertexOffsetRef.current;
      const clamped = off
        ? clampPoint({
            x: rawClamped.x + off.dxNorm,
            y: rawClamped.y + off.dyNorm,
          })
        : rawClamped;
      setCursorPoint(clamped);
      const drag = draggingVertexRef.current;
      setKeyframes((prev) =>
        prev.map((kf) =>
          kf.id !== drag.keyframeId
            ? kf
            : {
                ...kf,
                shapes: kf.shapes.map((sh) => {
                  if (sh.id !== drag.shapeId) return sh;
                  let nextPt = clamped;
                  const skyShape = isSkyLaserShape(sh);
                  if (e.shiftKey && sh.points.length >= 2 && !skyShape) {
                    const anchorIdx =
                      drag.pointIndex > 0 ? drag.pointIndex - 1 : 1;
                    nextPt = snapPointToAngle(
                      sh.points[anchorIdx],
                      clamped,
                      canvas.width,
                      canvas.height,
                    );
                  }
                  return {
                    ...sh,
                    points: applyDraggedShapeVertex(
                      sh,
                      drag.pointIndex,
                      nextPt,
                      canvas.width,
                      canvas.height,
                      e.shiftKey,
                    ),
                  };
                }),
              },
        ),
      );
      return;
    }

    // Active whole-shape drag
    if (draggingShapeRef.current) {
      const clamped = getClampedPointer(e, canvas);
      const drag = draggingShapeRef.current;

      setKeyframes((prev) =>
        prev.map((kf) =>
          kf.id !== drag.keyframeId
            ? kf
            : {
                ...kf,
                shapes: kf.shapes.map((sh) =>
                  sh.id !== drag.shapeId
                    ? sh
                    : {
                        ...sh,
                        points: applyTranslatedShapePoints(
                          drag.origPoints,
                          drag.startPt,
                          clamped,
                          sh.type,
                        ),
                      },
                ),
              },
        ),
      );
      return;
    }

    if (eraserActive) {
      setCursorPoint(rawPt);
      return;
    }

    if (drawingState.active) {
      setCursorPoint(rawPt ? maybeSnapPoint(rawPt, e.shiftKey, canvas) : null);
      return;
    }

    if (!isPlaying && nearbyKeyframe && rawPt) {
      const hitRadiusPx = Math.max(
        16,
        Math.min(canvas.width, canvas.height) * 0.028,
      );
      const hit = hitTestKeyframeVertex(
        rawPt,
        nearbyKeyframe,
        canvas.width,
        canvas.height,
        hitRadiusPx,
      );
      setHoveredVertex(hit);
      if (hit) {
        setHoveredArrowMidId(null);
        setHoveredShapeId(null);
      } else {
        const midHit = hitTestArrowCurveMidpoint(
          rawPt,
          nearbyKeyframe,
          canvas.width,
          canvas.height,
          hitRadiusPx,
        );
        setHoveredArrowMidId(midHit?.shapeId ?? null);
        if (midHit) {
          setHoveredShapeId(null);
        } else {
          const bodyId = hitTestKeyframeShapeBody(
            rawPt,
            nearbyKeyframe,
            canvas.width,
            canvas.height,
            hitRadiusPx * 0.85,
          );
          setHoveredShapeId(bodyId);
        }
      }
    } else {
      if (hoveredVertex) setHoveredVertex(null);
      if (hoveredArrowMidId) setHoveredArrowMidId(null);
      if (hoveredShapeId) setHoveredShapeId(null);
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const releaseCapture = () => {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    };

    if (e.pointerType === "touch") {
      stageTouchesRef.current.delete(e.pointerId);
      if (stageTouchesRef.current.size < 2 && stagePinchRef.current) {
        releaseCapture();
        stagePinchRef.current = null;
        return;
      }
    }

    // Complete touch Hold-Slide-Release vertex placement (-38px offset reticle)
    if (
      touchAimRef.current &&
      touchAimRef.current.pointerId === e.pointerId
    ) {
      releaseCapture();
      const aimMode = touchAimRef.current.mode;
      touchAimRef.current = null;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const aimed =
        computeTouchOffsetNormalizedPoint(
          e.clientX,
          e.clientY,
          canvas.getBoundingClientRect(),
          canvas.width,
          canvas.height,
          -38,
          true,
        ) ?? getClampedPointer(e, canvas);

      if (aimMode === "mask-poly" && eraserActive && nearbyKeyframe) {
        const snapRadiusPx = Math.max(
          18,
          Math.min(canvas.width, canvas.height) * 0.032,
        );
        if (
          isNearFirstPoint(
            aimed,
            draftMaskPolyPoints,
            canvas.width,
            canvas.height,
            snapRadiusPx,
          )
        ) {
          triggerVideoLabTactileTick("snap", !isMuted);
          commitPolygonMask(nearbyKeyframe.id, draftMaskPolyPoints, e.altKey);
          setCursorPoint(null);
        } else {
          triggerVideoLabTactileTick("frame", !isMuted);
          setDraftMaskPolyPoints((prev) => [...prev, aimed]);
          setCursorPoint(aimed);
        }
        return;
      }

      if (aimMode === "draw" && drawingState.active) {
        const pt = maybeSnapPoint(aimed, e.shiftKey, canvas);

        if (
          fastTwoPointLaser &&
          isVerticalSkyLaserTool(drawingState.toolId) &&
          drawingState.points.length === 0
        ) {
          triggerVideoLabTactileTick("snap", !isMuted);
          commitShapePoints(
            buildVerticalSkyLaserPoints(pt),
            drawingState.toolId,
            drawingState.shapeType,
            drawingState.color,
            drawingState.strokeScale,
            drawingState.targetKeyframeId,
            true,
          );
          return;
        }

        const preset = SHAPE_PRESETS[drawingState.shapeType];
        const snapRadiusPx = Math.max(
          18,
          Math.min(canvas.width, canvas.height) * 0.032,
        );

        if (
          preset.isPolygon &&
          isNearFirstPoint(
            pt,
            drawingState.points,
            canvas.width,
            canvas.height,
            snapRadiusPx,
          )
        ) {
          triggerVideoLabTactileTick("snap", !isMuted);
          commitShapePoints(
            drawingState.points,
            drawingState.toolId,
            drawingState.shapeType,
            drawingState.color,
            drawingState.strokeScale,
            drawingState.targetKeyframeId,
            true,
          );
          return;
        }

        const nextPoints = [...drawingState.points, pt];
        const autoFinishFastLaser =
          fastTwoPointLaser &&
          drawingState.shapeType === "laser" &&
          nextPoints.length >= 2;
        const autoFinishQuad =
          fastFourPointQuad && preset.isPolygon && nextPoints.length >= 4;

        if (
          (preset.maxPoints && nextPoints.length >= preset.maxPoints) ||
          autoFinishFastLaser ||
          autoFinishQuad
        ) {
          triggerVideoLabTactileTick("snap", !isMuted);
          commitShapePoints(
            nextPoints,
            drawingState.toolId,
            drawingState.shapeType,
            drawingState.color,
            drawingState.strokeScale,
            drawingState.targetKeyframeId,
            true,
          );
        } else {
          triggerVideoLabTactileTick("frame", !isMuted);
          setDrawingState((prev) => ({ ...prev, points: nextPoints }));
          setCursorPoint(pt);
        }
      }
      return;
    }

    if (panningRef.current) {
      releaseCapture();
      panningRef.current = null;
      return;
    }

    // Complete Press-Drag-Release on Sky Laser (1-click=0°, drag=tilted ray), 2-pt laser/arrow, OR 1-drag polygon block
    if (dragDrawAnchorRef.current) {
      releaseCapture();
      const anchor = dragDrawAnchorRef.current;
      dragDrawAnchorRef.current = null;
      const canvas = canvasRef.current;
      if (canvas && drawingState.active) {
        const isSkyDraw =
          fastTwoPointLaser && isVerticalSkyLaserTool(drawingState.toolId);
        if (isSkyDraw) {
          triggerVideoLabTactileTick("snap", !isMuted);
          const clampedEnd = getClampedPointer(e, canvas);
          const skyPts = anchor.hasDragged
            ? buildSkyLaserPoints(anchor.point, clampedEnd, {
                canvasW: canvas.width,
                canvasH: canvas.height,
                snapVerticalDeg: e.shiftKey ? 0 : 1.4,
                allowInvertAnchor: true,
              })
            : buildVerticalSkyLaserPoints(anchor.point);
          commitShapePoints(
            skyPts,
            drawingState.toolId,
            drawingState.shapeType,
            drawingState.color,
            drawingState.strokeScale,
            drawingState.targetKeyframeId,
            true,
          );
          return;
        }
        if (anchor.hasDragged) {
          const isPoly = SHAPE_PRESETS[drawingState.shapeType].isPolygon;
          const clampedEnd = getClampedPointer(e, canvas);
          const endPt = isPoly
            ? clampedEnd
            : maybeSnapPoint(clampedEnd, e.shiftKey, canvas, anchor.point);
          const pointsToCommit = isPoly
            ? buildAxisAlignedQuad(anchor.point, endPt)
            : [anchor.point, endPt];
          commitShapePoints(
            pointsToCommit,
            drawingState.toolId,
            drawingState.shapeType,
            drawingState.color,
            drawingState.strokeScale,
            drawingState.targetKeyframeId,
          );
        }
      }
      return;
    }

    if (activeEraserRef.current) {
      releaseCapture();
      const finished = activeEraserRef.current;
      activeEraserRef.current = null;
      setActiveEraserStroke(null);
      pushHistory();
      setKeyframes((prev) =>
        prev.map((kf) =>
          kf.id === finished.keyframeId
            ? { ...kf, masks: [...(kf.masks || []), finished.stroke] }
            : kf,
        ),
      );
      return;
    }

    if (draggingVertexRef.current) {
      releaseCapture();
      draggingVertexRef.current = null;
      draggingVertexOffsetRef.current = null;
      setCursorPoint(null);
      return;
    }

    if (draggingShapeRef.current) {
      releaseCapture();
      draggingShapeRef.current = null;
      return;
    }

    if (emptyCanvasClickRef.current) {
      releaseCapture();
      const click = emptyCanvasClickRef.current;
      emptyCanvasClickRef.current = null;
      if (
        !click.isScrubbingFrames &&
        !click.hadSelectedShape &&
        !click.startedOnKeyframe &&
        Math.hypot(e.clientX - click.clientX, e.clientY - click.clientY) < 8
      ) {
        handlePlayPause();
      }
    }
  };

  const handleCanvasPointerCancel = (
    e: React.PointerEvent<HTMLCanvasElement>,
  ) => {
    stageTouchesRef.current.delete(e.pointerId);
    stagePinchRef.current = null;
    touchAimRef.current = null;
    draggingVertexOffsetRef.current = null;
    emptyCanvasClickRef.current = null;
  };

  const handleCanvasPointerLeave = () => {
    setCursorPoint(null);
    setHoveredVertex(null);
    setHoveredArrowMidId(null);
    setHoveredShapeId(null);
  };

  // Right-click vertex to remove corner (or flatten a curved arrow back to straight)
  const handleCanvasContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (
      !canvas ||
      !video ||
      !video.paused ||
      drawingState.active ||
      eraserActive
    ) {
      return;
    }
    if (!nearbyKeyframe) return;

    const rawPt = getNormalizedPointer(e);
    if (!rawPt) return;

    const hitRadiusPx = Math.max(
      16,
      Math.min(canvas.width, canvas.height) * 0.028,
    );
    const hit = hitTestKeyframeVertex(
      rawPt,
      nearbyKeyframe,
      canvas.width,
      canvas.height,
      hitRadiusPx,
    );
    if (!hit) return;

    const targetShape = nearbyKeyframe.shapes.find((s) => s.id === hit.shapeId);
    if (!targetShape) return;

    // Right-clicking control point (index 1) of a curved arrow straightens it; on a tilted Sky Laser it resets to 0° vertical
    if (
      (targetShape.type === "arrow" &&
        targetShape.points.length === 3 &&
        hit.pointIndex === 1) ||
      (isSkyLaserShape(targetShape) && hit.pointIndex === 1)
    ) {
      e.preventDefault();
      pushHistory();
      setKeyframes((prev) =>
        prev.map((kf) =>
          kf.id !== nearbyKeyframe.id
            ? kf
            : {
                ...kf,
                shapes: kf.shapes.map((sh) =>
                  sh.id === hit.shapeId
                    ? {
                        ...sh,
                        points:
                          sh.type === "arrow"
                            ? [sh.points[0], sh.points[2]]
                            : buildVerticalSkyLaserPoints(sh.points[0]),
                      }
                    : sh,
                ),
              },
        ),
      );
      setHoveredVertex(null);
      showToast("Straightened arrow.");
      return;
    }

    const minPts = SHAPE_PRESETS[targetShape.type].minPoints;
    if (targetShape.points.length <= minPts) return;

    e.preventDefault();
    pushHistory();
    setKeyframes((prev) =>
      prev.map((kf) =>
        kf.id !== nearbyKeyframe.id
          ? kf
          : {
              ...kf,
              shapes: kf.shapes.map((sh) =>
                sh.id !== hit.shapeId
                  ? sh
                  : {
                      ...sh,
                      points: sh.points.filter(
                        (_, idx) => idx !== hit.pointIndex,
                      ),
                    },
              ),
            },
      ),
    );
    setHoveredVertex(null);
    showToast("Removed corner vertex.");
  };

  // Double-click finishes draft shape/mask OR inserts a new corner vertex on an existing polygon/laser edge
  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    emptyCanvasClickRef.current = null;
    if (drawingState.active) {
      const minPts = SHAPE_PRESETS[drawingState.shapeType].minPoints;
      if (drawingState.points.length >= minPts) {
        finalizeDraftShape();
      }
      return;
    }

    if (
      eraserActive &&
      eraserMode === "polygon" &&
      nearbyKeyframe &&
      draftMaskPolyPoints.length >= 3
    ) {
      commitPolygonMask(nearbyKeyframe.id, draftMaskPolyPoints, e.altKey);
      return;
    }

    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video || !video.paused || !nearbyKeyframe) return;

    const rawPt = getNormalizedPointer(e);
    if (!rawPt) return;

    const edgeHit = hitTestPolygonEdgeForInsert(
      rawPt,
      nearbyKeyframe,
      canvas.width,
      canvas.height,
      Math.max(14, Math.min(canvas.width, canvas.height) * 0.022),
    );
    if (!edgeHit) return;

    pushHistory();
    setKeyframes((prev) =>
      prev.map((kf) =>
        kf.id !== nearbyKeyframe.id
          ? kf
          : {
              ...kf,
              shapes: kf.shapes.map((sh) =>
                sh.id === edgeHit.shapeId
                  ? insertShapeVertex(sh, edgeHit.insertIndex, edgeHit.point)
                  : sh,
              ),
            },
      ),
    );
    setSelectedShapeId(edgeHit.shapeId);
    showToast("Inserted new corner vertex.");
  };

  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!videoSrc) return;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      stepZoom(e.deltaY < 0 ? 1 : -1);
    } else if (eraserActive && eraserMode === "brush") {
      e.preventDefault();
      setEraserRadiusScale((r) =>
        Math.max(1, Math.min(14, r + (e.deltaY < 0 ? 1 : -1))),
      );
    }
  };

  return {
    draggingVertexRef,
    draggingShapeRef,
    dragDrawAnchorRef,
    activeEraserRef,
    lastPointerTypeRef,
    stagePinchRef,
    handleCanvasPointerDown,
    handleCanvasPointerMove,
    handleCanvasPointerUp,
    handleCanvasPointerCancel,
    handleCanvasPointerLeave,
    handleCanvasContextMenu,
    handleCanvasDoubleClick,
    handleStageWheel,
  };
}
