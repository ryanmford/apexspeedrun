import React, { useEffect } from "react";
import {
  type AnnotatorKeyframe,
  type AnnotatorShape,
  type AnnotatorToolId,
  type Point2D,
  SHAPE_PRESETS,
  TOOL_ORDER,
  TOOL_PRESETS,
  getShapeDisplayName,
} from "../../../lib/annotator-utils";
import {
  type VideoLabSpeedRate,
  cycleVideoLabSpeedRate,
} from "../../../lib/video-lab-shared";
import type {
  AnnotatorDrawingState,
  ZoomLevel,
} from "./AnnotatorStageToolbar";

export interface UseAnnotatorHotkeysOptions {
  videoSrc: string | null;
  playbackRate: VideoLabSpeedRate;
  setPlaybackRate: React.Dispatch<React.SetStateAction<VideoLabSpeedRate>>;
  setShortcutsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setLoupeEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  setFastTwoPointLaser: React.Dispatch<React.SetStateAction<boolean>>;
  setFastFourPointQuad: React.Dispatch<React.SetStateAction<boolean>>;
  setEraserActive: React.Dispatch<React.SetStateAction<boolean>>;
  setEraserMode: React.Dispatch<React.SetStateAction<"brush" | "polygon">>;
  setEraserRadiusScale: React.Dispatch<React.SetStateAction<number>>;
  setDraftMaskPolyPoints: React.Dispatch<React.SetStateAction<Point2D[]>>;
  setSelectedShapeId: React.Dispatch<React.SetStateAction<string | null>>;
  drawingState: AnnotatorDrawingState;
  eraserActive: boolean;
  eraserMode: "brush" | "polygon";
  draftMaskPolyPoints: Point2D[];
  panMode: boolean;
  nearbyKeyframe: AnnotatorKeyframe | undefined;
  selectedCanvasShape: AnnotatorShape | null;
  selectedShapeId: string | null;
  handleGlobalUndo: () => void;
  handleGlobalRedo: () => void;
  handlePlayPause: () => void;
  handlePreviewCheckpointContext: () => void;
  handleSetTrimIn: () => void;
  handleSetTrimOut: () => void;
  handleFlipSelectedLaser: () => void;
  slipKeyframeFrames: (kfId: string, deltaFrames: number) => void;
  stepFrames: (deltaFrames: number) => void;
  jumpRelativeKeyframe: (dir: -1 | 1) => void;
  stepZoom: (dir: -1 | 1) => void;
  changeZoom: (nextZoom: ZoomLevel) => void;
  commitPolygonMask: (kfId: string, points: Point2D[], isRestore: boolean) => void;
  deleteShape: (kfId: string, shapeId: string) => void;
  showToast: (msg: string) => void;
  undoLastPoint: () => void;
  undoLastMask: (kfId: string) => void;
  finalizeDraftShape: () => void;
  exitActiveMode: () => void;
  startTool: (toolId: AnnotatorToolId) => void;
  startEraser: (kfId?: string) => void;
}

export function useAnnotatorHotkeys({
  videoSrc,
  playbackRate,
  setPlaybackRate,
  setShortcutsOpen,
  setLoupeEnabled,
  setFastTwoPointLaser,
  setFastFourPointQuad,
  setEraserActive,
  setEraserMode,
  setEraserRadiusScale,
  setDraftMaskPolyPoints,
  setSelectedShapeId,
  drawingState,
  eraserActive,
  eraserMode,
  draftMaskPolyPoints,
  panMode,
  nearbyKeyframe,
  selectedCanvasShape,
  selectedShapeId,
  handleGlobalUndo,
  handleGlobalRedo,
  handlePlayPause,
  handlePreviewCheckpointContext,
  handleSetTrimIn,
  handleSetTrimOut,
  handleFlipSelectedLaser,
  slipKeyframeFrames,
  stepFrames,
  jumpRelativeKeyframe,
  stepZoom,
  changeZoom,
  commitPolygonMask,
  deleteShape,
  showToast,
  undoLastPoint,
  undoLastMask,
  finalizeDraftShape,
  exitActiveMode,
  startTool,
  startEraser,
}: UseAnnotatorHotkeysOptions): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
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

      if (e.key === "?" && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }

      if (!videoSrc) return;

      // Global Cmd/Ctrl + Z / Shift+Z / Y
      if ((e.metaKey || e.ctrlKey) && (e.key === "z" || e.key === "Z")) {
        e.preventDefault();
        if (e.shiftKey) {
          handleGlobalRedo();
        } else {
          handleGlobalUndo();
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && (e.key === "y" || e.key === "Y")) {
        e.preventDefault();
        handleGlobalRedo();
        return;
      }

      if (e.code === "Space") {
        e.preventDefault();
        if (e.shiftKey) {
          handlePreviewCheckpointContext();
        } else {
          handlePlayPause();
        }
      } else if ((e.key === "p" || e.key === "P") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handlePreviewCheckpointContext();
      } else if ((e.key === "s" || e.key === "S") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        const nextSpd = cycleVideoLabSpeedRate(playbackRate);
        setPlaybackRate(nextSpd);
        showToast(`Playback speed ${nextSpd}x.`);
      } else if ((e.key === "k" || e.key === "K") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handlePlayPause();
      } else if ((e.key === "j" || e.key === "J") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        stepFrames(-5);
      } else if ((e.key === "l" || e.key === "L") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        stepFrames(5);
      } else if ((e.key === "i" || e.key === "I") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handleSetTrimIn();
      } else if ((e.key === "o" || e.key === "O") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handleSetTrimOut();
      } else if ((e.key === "x" || e.key === "X") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handleFlipSelectedLaser();
      } else if ((e.key === "g" || e.key === "G") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setLoupeEnabled((v) => !v);
      } else if (e.key === "," && nearbyKeyframe) {
        e.preventDefault();
        slipKeyframeFrames(nearbyKeyframe.id, -1);
      } else if (e.key === "." && nearbyKeyframe) {
        e.preventDefault();
        slipKeyframeFrames(nearbyKeyframe.id, 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepFrames(e.shiftKey ? -5 : -1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        stepFrames(e.shiftKey ? 5 : 1);
      } else if (e.key === "[") {
        e.preventDefault();
        if (eraserActive && eraserMode === "brush") {
          setEraserRadiusScale((r) => Math.max(1, r - 1));
        } else {
          jumpRelativeKeyframe(-1);
        }
      } else if (e.key === "]") {
        e.preventDefault();
        if (eraserActive && eraserMode === "brush") {
          setEraserRadiusScale((r) => Math.min(14, r + 1));
        } else {
          jumpRelativeKeyframe(1);
        }
      } else if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        stepZoom(1);
      } else if (e.key === "-") {
        e.preventDefault();
        stepZoom(-1);
      } else if (e.key === "0") {
        e.preventDefault();
        changeZoom(1);
      } else if ((e.key === "e" || e.key === "E") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        if (eraserActive) {
          setEraserActive(false);
          setDraftMaskPolyPoints([]);
        } else {
          startEraser();
        }
      } else if ((e.key === "v" || e.key === "V") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        exitActiveMode();
      } else if ((e.key === "m" || e.key === "M") && !e.metaKey && !e.ctrlKey) {
        if (drawingState.active && drawingState.shapeType === "laser") {
          e.preventDefault();
          setFastTwoPointLaser((v) => !v);
        } else if (
          drawingState.active &&
          SHAPE_PRESETS[drawingState.shapeType].isPolygon
        ) {
          e.preventDefault();
          setFastFourPointQuad((v) => !v);
        } else if (eraserActive) {
          e.preventDefault();
          setDraftMaskPolyPoints([]);
          setEraserMode((m) => (m === "brush" ? "polygon" : "brush"));
        }
      } else if (
        (e.key === "Delete" || e.key === "Backspace") &&
        !drawingState.active &&
        !eraserActive &&
        nearbyKeyframe &&
        selectedCanvasShape
      ) {
        e.preventDefault();
        deleteShape(nearbyKeyframe.id, selectedCanvasShape.id);
        showToast(`Deleted ${getShapeDisplayName(selectedCanvasShape)}.`);
      } else if (e.key === "z" || e.key === "Z") {
        if (drawingState.active && drawingState.points.length > 0) {
          e.preventDefault();
          undoLastPoint();
        } else if (eraserActive && draftMaskPolyPoints.length > 0) {
          e.preventDefault();
          setDraftMaskPolyPoints((pts) => pts.slice(0, -1));
        } else if (eraserActive && nearbyKeyframe?.masks?.length) {
          e.preventDefault();
          undoLastMask(nearbyKeyframe.id);
        }
      } else if (e.key === "Enter") {
        if (drawingState.active) {
          const minPts = SHAPE_PRESETS[drawingState.shapeType].minPoints;
          if (drawingState.points.length >= minPts) {
            e.preventDefault();
            finalizeDraftShape();
          }
        } else if (
          eraserActive &&
          eraserMode === "polygon" &&
          nearbyKeyframe &&
          draftMaskPolyPoints.length >= 3
        ) {
          e.preventDefault();
          commitPolygonMask(nearbyKeyframe.id, draftMaskPolyPoints, e.altKey);
        }
      } else if (e.key === "Escape") {
        if (drawingState.active || eraserActive || panMode) {
          e.preventDefault();
          exitActiveMode();
        } else if (selectedShapeId) {
          e.preventDefault();
          setSelectedShapeId(null);
        }
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const matchedTool = TOOL_ORDER.find(
          (id) => TOOL_PRESETS[id].hotkey === e.key,
        );
        if (matchedTool) {
          e.preventDefault();
          startTool(matchedTool);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    videoSrc,
    playbackRate,
    setPlaybackRate,
    setShortcutsOpen,
    setLoupeEnabled,
    setFastTwoPointLaser,
    setFastFourPointQuad,
    setEraserActive,
    setEraserMode,
    setEraserRadiusScale,
    setDraftMaskPolyPoints,
    setSelectedShapeId,
    handleGlobalUndo,
    handleGlobalRedo,
    handlePlayPause,
    handlePreviewCheckpointContext,
    handleSetTrimIn,
    handleSetTrimOut,
    handleFlipSelectedLaser,
    slipKeyframeFrames,
    stepFrames,
    jumpRelativeKeyframe,
    stepZoom,
    changeZoom,
    drawingState.active,
    drawingState.points.length,
    drawingState.shapeType,
    eraserActive,
    eraserMode,
    draftMaskPolyPoints,
    commitPolygonMask,
    panMode,
    nearbyKeyframe,
    selectedCanvasShape,
    selectedShapeId,
    deleteShape,
    showToast,
    undoLastPoint,
    undoLastMask,
    finalizeDraftShape,
    exitActiveMode,
    startTool,
    startEraser,
  ]);
}
