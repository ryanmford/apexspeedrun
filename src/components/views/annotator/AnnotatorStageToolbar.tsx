import React from "react";
import {
  ArrowLeftRight,
  Brush,
  Check,
  Eraser,
  Hand,
  Pentagon,
  Play,
  RotateCcw,
  ScanSearch,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { cn } from "../../../lib/asr-utils";
import {
  type AnnotatorKeyframe,
  type AnnotatorShape,
  type AnnotatorShapeType,
  type AnnotatorToolId,
  type Point2D,
  type ToolPreset,
  ERASER_BRUSH_PRESETS,
  getShapeDisplayName,
  isBlueLaserColor,
  isOrangeLaserColor,
} from "../../../lib/annotator-utils";

export const ZOOM_LEVELS = [1, 1.5, 2, 3, 4] as const;
export type ZoomLevel = (typeof ZOOM_LEVELS)[number];

const SHAPE_THICKNESS_OPTIONS = [
  { label: "Thin", value: 2 },
  { label: "Medium", value: 4 },
  { label: "Bold", value: 6 },
] as const;

export interface AnnotatorDrawingState {
  active: boolean;
  toolId: AnnotatorToolId;
  shapeType: AnnotatorShapeType;
  points: Point2D[];
  color: string;
  strokeScale: number;
  targetKeyframeId: string | null;
}

export interface AnnotatorStageToolbarProps {
  isPlaying: boolean;
  onResumePlayback: () => void;
  onPreviewCheckpoint: () => void;
  drawingState: AnnotatorDrawingState;
  activeToolPreset: ToolPreset;
  isPolygonDrawing: boolean;
  fastTwoPointLaser: boolean;
  setFastTwoPointLaser: React.Dispatch<React.SetStateAction<boolean>>;
  fastFourPointQuad: boolean;
  setFastFourPointQuad: React.Dispatch<React.SetStateAction<boolean>>;
  undoLastPoint: () => void;
  finalizeDraftShape: () => void;
  cancelDrawing: () => void;
  eraserActive: boolean;
  setEraserActive: React.Dispatch<React.SetStateAction<boolean>>;
  eraserMode: "brush" | "polygon";
  setEraserMode: React.Dispatch<React.SetStateAction<"brush" | "polygon">>;
  eraserRadiusScale: number;
  setEraserRadiusScale: React.Dispatch<React.SetStateAction<number>>;
  altKeyHeld: boolean;
  draftMaskPolyPoints: Point2D[];
  setDraftMaskPolyPoints: React.Dispatch<React.SetStateAction<Point2D[]>>;
  nearbyKeyframe: AnnotatorKeyframe | undefined;
  commitPolygonMask: (
    kfId: string,
    points: Point2D[],
    isRestore: boolean,
  ) => void;
  undoLastMask: (kfId: string) => void;
  clearKeyframeMasks: (kfId: string) => void;
  selectedCanvasShape: AnnotatorShape | null;
  setSelectedShapeId: React.Dispatch<React.SetStateAction<string | null>>;
  updateShape: (
    kfId: string,
    shapeId: string,
    patch: Partial<AnnotatorShape>,
  ) => void;
  handleFlipSelectedLaser: () => void;
  startEraser: (kfId?: string) => void;
  deleteShape: (kfId: string, shapeId: string) => void;
  zoom: ZoomLevel;
  loupeEnabled: boolean;
  setLoupeEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  panMode: boolean;
  setPanMode: React.Dispatch<React.SetStateAction<boolean>>;
  stepZoom: (dir: -1 | 1) => void;
  changeZoom: (nextZoom: ZoomLevel) => void;
}

export const AnnotatorStageToolbar = React.memo(
  ({
    isPlaying,
    onResumePlayback,
    onPreviewCheckpoint,
    drawingState,
    activeToolPreset,
    isPolygonDrawing,
    fastTwoPointLaser,
    setFastTwoPointLaser,
    fastFourPointQuad,
    setFastFourPointQuad,
    undoLastPoint,
    finalizeDraftShape,
    cancelDrawing,
    eraserActive,
    setEraserActive,
    eraserMode,
    setEraserMode,
    eraserRadiusScale,
    setEraserRadiusScale,
    altKeyHeld,
    draftMaskPolyPoints,
    setDraftMaskPolyPoints,
    nearbyKeyframe,
    commitPolygonMask,
    undoLastMask,
    clearKeyframeMasks,
    selectedCanvasShape,
    setSelectedShapeId,
    updateShape,
    handleFlipSelectedLaser,
    startEraser,
    deleteShape,
    zoom,
    loupeEnabled,
    setLoupeEnabled,
    panMode,
    setPanMode,
    stepZoom,
    changeZoom,
  }: AnnotatorStageToolbarProps) => {
    const ptCount = drawingState.points.length;

    const drawingProgressText = isPolygonDrawing
      ? fastFourPointQuad
        ? ptCount === 0
          ? "Click 4 corners or drag a box"
          : `Corner ${Math.min(4, ptCount + 1)} of 4`
        : ptCount === 0
          ? "Click corners, then Finish"
          : `${ptCount} corners`
      : drawingState.shapeType === "laser"
        ? fastTwoPointLaser
          ? ptCount === 0
            ? "Drag line or click 2 points"
            : "Click end point"
          : ptCount === 0
            ? "Click points, then Finish"
            : `${ptCount} points`
        : ptCount === 0
          ? "Drag or click 2 points"
          : "Click end point";

    const laserOnPause = nearbyKeyframe?.shapes.find((s) => s.type === "laser");
    const hasLaserOnPause = Boolean(laserOnPause);
    const activeLaserForFlip =
      selectedCanvasShape?.type === "laser"
        ? selectedCanvasShape
        : laserOnPause;
    const isOverUnderLaser = Boolean(
      activeLaserForFlip &&
      (isOrangeLaserColor(activeLaserForFlip.color) ||
        isBlueLaserColor(activeLaserForFlip.color)),
    );
    const flipLabel = isOverUnderLaser ? "Flip Over/Under" : "Flip L/R";
    const flipTitle = isOverUnderLaser
      ? "Swap GO OVER ↔ GO UNDER color and label (Key X)"
      : "Swap ON YOUR LEFT ↔ ON YOUR RIGHT color and label (Key X)";

    return (
      <div className="bg-zinc-950 border-t border-zinc-800 px-3 sm:px-4 py-2 shrink-0 flex flex-wrap items-center justify-between gap-2 text-zinc-100">
        {drawingState.active ? (
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-100 whitespace-nowrap">
              <span
                className="w-2.5 h-2.5 rounded-sm border border-black/40"
                style={{ backgroundColor: drawingState.color }}
              />
              <span>{activeToolPreset.shortLabel}</span>
            </span>

            <span className="text-xs text-zinc-300 truncate">
              {drawingProgressText}
            </span>

            {drawingState.shapeType === "laser" && (
              <button
                type="button"
                onClick={() => setFastTwoPointLaser((v) => !v)}
                title="Switch between straight 2-point line and multi-segment line (Key M)"
                className={cn(
                  "inline-flex items-center px-2.5 h-8 rounded-lg border text-xs font-medium cursor-pointer whitespace-nowrap transition-colors",
                  fastTwoPointLaser
                    ? "border-zinc-500 bg-zinc-800 text-white"
                    : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200",
                )}
              >
                {fastTwoPointLaser ? "Straight line" : "Multi-segment"}
              </button>
            )}

            {isPolygonDrawing && (
              <button
                type="button"
                onClick={() => setFastFourPointQuad((v) => !v)}
                title="Switch between 4-corner perspective surface and 5+ corner shape (Key M)"
                className={cn(
                  "inline-flex items-center px-2.5 h-8 rounded-lg border text-xs font-medium cursor-pointer whitespace-nowrap transition-colors",
                  fastFourPointQuad
                    ? "border-zinc-500 bg-zinc-800 text-white"
                    : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200",
                )}
              >
                {fastFourPointQuad ? "4 corners" : "5+ corners"}
              </button>
            )}

            {ptCount > 0 && (
              <button
                type="button"
                onClick={undoLastPoint}
                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                <Undo2 size={12} />
                <span>Undo</span>
              </button>
            )}

            {!(fastTwoPointLaser && drawingState.shapeType === "laser") &&
              !(fastFourPointQuad && isPolygonDrawing) && (
                <button
                  type="button"
                  onClick={finalizeDraftShape}
                  disabled={ptCount < activeToolPreset.minPoints}
                  className="inline-flex items-center gap-1 px-3 h-8 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 disabled:opacity-30 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Check size={12} />
                  <span>Finish</span>
                </button>
              )}

            <button
              type="button"
              onClick={cancelDrawing}
              className="inline-flex items-center px-2.5 h-8 rounded-lg border border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-600 text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              Cancel
            </button>
          </div>
        ) : eraserActive ? (
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white whitespace-nowrap">
              <Eraser size={13} />
              <span>{altKeyHeld ? "Restore (Alt)" : "Eraser"}</span>
            </span>

            <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-900 overflow-hidden text-xs h-8">
              <button
                type="button"
                onClick={() => {
                  setEraserMode("brush");
                  setDraftMaskPolyPoints([]);
                }}
                title="Paint over runner's body with brush (Key M)"
                className={cn(
                  "inline-flex items-center gap-1 px-2.5 h-full cursor-pointer font-medium whitespace-nowrap",
                  eraserMode === "brush"
                    ? "bg-white text-zinc-950 font-semibold"
                    : "text-zinc-400 hover:text-white",
                )}
              >
                <Brush size={12} />
                <span>Brush</span>
              </button>
              <button
                type="button"
                onClick={() => setEraserMode("polygon")}
                title="Click corners for a sharp body cutout (Key M)"
                className={cn(
                  "inline-flex items-center gap-1 px-2.5 h-full cursor-pointer font-medium border-l border-zinc-800 whitespace-nowrap",
                  eraserMode === "polygon"
                    ? "bg-white text-zinc-950 font-semibold"
                    : "text-zinc-400 hover:text-white",
                )}
              >
                <Pentagon size={12} />
                <span>Cutout</span>
              </button>
            </div>

            {eraserMode === "brush" ? (
              <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-900 overflow-hidden text-xs font-mono h-8">
                {ERASER_BRUSH_PRESETS.map((b) => (
                  <button
                    key={b.label}
                    type="button"
                    onClick={() => setEraserRadiusScale(b.scale)}
                    className={cn(
                      "px-2.5 h-full transition-colors cursor-pointer",
                      eraserRadiusScale === b.scale
                        ? "bg-white text-zinc-950 font-semibold"
                        : "text-zinc-400 hover:text-white",
                    )}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            ) : (
              <button
                type="button"
                disabled={draftMaskPolyPoints.length < 3 || !nearbyKeyframe}
                onClick={() =>
                  nearbyKeyframe &&
                  commitPolygonMask(
                    nearbyKeyframe.id,
                    draftMaskPolyPoints,
                    altKeyHeld,
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-white text-zinc-950 disabled:opacity-30 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Check size={12} />
                <span>Apply ({draftMaskPolyPoints.length})</span>
              </button>
            )}

            <button
              type="button"
              disabled={
                eraserMode === "polygon" && draftMaskPolyPoints.length > 0
                  ? false
                  : !nearbyKeyframe?.masks?.length
              }
              onClick={() => {
                if (
                  eraserMode === "polygon" &&
                  draftMaskPolyPoints.length > 0
                ) {
                  setDraftMaskPolyPoints((pts) => pts.slice(0, -1));
                } else if (nearbyKeyframe) {
                  undoLastMask(nearbyKeyframe.id);
                }
              }}
              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 disabled:opacity-30 text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <Undo2 size={12} />
              <span>Undo</span>
            </button>
            <button
              type="button"
              disabled={!nearbyKeyframe?.masks?.length}
              onClick={() =>
                nearbyKeyframe && clearKeyframeMasks(nearbyKeyframe.id)
              }
              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-zinc-800 text-zinc-300 hover:text-white hover:border-zinc-600 disabled:opacity-30 text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              Clear ({nearbyKeyframe?.masks?.length || 0})
            </button>
            <button
              type="button"
              onClick={() => {
                setEraserActive(false);
                setDraftMaskPolyPoints([]);
              }}
              className="inline-flex items-center gap-1 px-3 h-8 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Check size={12} />
              <span>Done</span>
            </button>
          </div>
        ) : selectedCanvasShape && nearbyKeyframe ? (
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-100 whitespace-nowrap">
              <span
                className="w-2.5 h-2.5 rounded-sm border border-black/40"
                style={{ backgroundColor: selectedCanvasShape.color }}
              />
              <span>{getShapeDisplayName(selectedCanvasShape)}</span>
            </span>

            {selectedCanvasShape.type === "laser" && (
              <button
                type="button"
                onClick={handleFlipSelectedLaser}
                title={flipTitle}
                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200 hover:text-white text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                <ArrowLeftRight size={12} />
                <span>{flipLabel}</span>
              </button>
            )}

            <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-900 overflow-hidden text-xs h-8">
              {SHAPE_THICKNESS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() =>
                    updateShape(nearbyKeyframe.id, selectedCanvasShape.id, {
                      strokeScale: opt.value,
                    })
                  }
                  className={cn(
                    "px-2.5 h-full cursor-pointer transition-colors whitespace-nowrap",
                    selectedCanvasShape.strokeScale === opt.value
                      ? "bg-white text-zinc-950 font-semibold"
                      : "text-zinc-400 hover:text-white",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => startEraser(nearbyKeyframe.id)}
              title="Erase overlay behind runner's body (Key E)"
              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200 hover:text-white text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <Eraser size={12} />
              <span>Eraser</span>
            </button>

            <button
              type="button"
              onClick={() =>
                deleteShape(nearbyKeyframe.id, selectedCanvasShape.id)
              }
              title="Delete selected shape (Delete / Backspace)"
              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-red-400 hover:border-red-500/40 text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <Trash2 size={12} />
              <span>Delete</span>
            </button>

            <button
              type="button"
              aria-label="Done editing shape"
              title="Done editing shape"
              onClick={() => setSelectedShapeId(null)}
              className="px-2 h-8 rounded-lg border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer inline-flex items-center justify-center"
            >
              <X size={13} />
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            {nearbyKeyframe && !isPlaying && (
              <>
                <button
                  type="button"
                  onClick={onResumePlayback}
                  title="Resume playback to find next checkpoint (Space)"
                  className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                >
                  <Play size={12} />
                  <span>Resume</span>
                </button>
                <button
                  type="button"
                  onClick={onPreviewCheckpoint}
                  title="Replay 1s before this checkpoint with pause & sound (Key P)"
                  className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:border-zinc-600 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RotateCcw size={12} />
                  <span>Replay</span>
                </button>
              </>
            )}

            {nearbyKeyframe && !isPlaying && hasLaserOnPause && (
              <button
                type="button"
                onClick={handleFlipSelectedLaser}
                title={flipTitle}
                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:border-zinc-600 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowLeftRight size={12} />
                <span>{flipLabel}</span>
              </button>
            )}

            {nearbyKeyframe &&
              !isPlaying &&
              nearbyKeyframe.shapes.length > 0 && (
                <button
                  type="button"
                  onClick={() => startEraser(nearbyKeyframe.id)}
                  title="Erase overlays behind runner's body (Key E)"
                  className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:border-zinc-600 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Eraser size={12} />
                  <span>Eraser</span>
                </button>
              )}

            <p className="text-xs text-zinc-400 truncate min-w-0">
              {nearbyKeyframe && !isPlaying ? (
                <span>
                  <span className="font-semibold text-zinc-200">
                    {nearbyKeyframe.label}
                  </span>{" "}
                  · Drag points to adjust
                </span>
              ) : (
                <span>Pause on contact, then pick a rule</span>
              )}
            </p>
          </div>
        )}

        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
          {zoom === 1 && (
            <button
              type="button"
              onClick={() => setLoupeEnabled((v) => !v)}
              title="3× corner magnifier while placing points (Key G)"
              className={cn(
                "inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg border text-xs font-medium cursor-pointer whitespace-nowrap transition-colors",
                loupeEnabled
                  ? "border-zinc-500 bg-zinc-800 text-white"
                  : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white hover:border-zinc-600",
              )}
            >
              <ScanSearch size={13} />
              <span className="hidden sm:inline">Magnifier</span>
            </button>
          )}
          {zoom > 1 && (
            <button
              type="button"
              onClick={() => setPanMode((v) => !v)}
              title="Pan zoomed video (or hold Alt + drag)"
              className={cn(
                "inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg border text-xs font-medium cursor-pointer transition-colors whitespace-nowrap",
                panMode
                  ? "bg-white text-zinc-950 border-white font-semibold"
                  : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-600",
              )}
            >
              <Hand size={13} />
              <span className="hidden sm:inline">Pan</span>
            </button>
          )}
          <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-900 overflow-hidden text-zinc-200 h-8">
            <button
              type="button"
              aria-label="Zoom out"
              disabled={zoom === 1}
              onClick={() => stepZoom(-1)}
              title="Zoom out (-)"
              className="px-2 h-full hover:bg-zinc-800 disabled:opacity-30 cursor-pointer inline-flex items-center"
            >
              <ZoomOut size={13} />
            </button>
            <button
              type="button"
              onClick={() => changeZoom(1)}
              className="px-2 h-full text-xs font-mono tabular-nums hover:bg-zinc-800 cursor-pointer"
              title="Fit video to screen (0)"
            >
              {zoom === 1 ? "Fit" : `${zoom}x`}
            </button>
            <button
              type="button"
              aria-label="Zoom in"
              disabled={zoom === 4}
              onClick={() => stepZoom(1)}
              title="Zoom in (+ or Ctrl+scroll)"
              className="px-2 h-full hover:bg-zinc-800 disabled:opacity-30 cursor-pointer inline-flex items-center"
            >
              <ZoomIn size={13} />
            </button>
          </div>
        </div>
      </div>
    );
  },
);
