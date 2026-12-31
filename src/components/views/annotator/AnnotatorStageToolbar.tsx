import React from "react";
import {
  ArrowLeftRight,
  Brush,
  Check,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Pentagon,
  Plus,
  RotateCcw,
  Trash2,
  Undo2,
  X,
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
  isVerticalSkyLaserTool,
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
  onStampDefaultShape?: () => void;
  onSlipKeyframeFrames?: (kfId: string, deltaFrames: number) => void;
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
  isTouchInput?: boolean;
}

export const AnnotatorStageToolbar = React.memo(
  ({
    isPlaying,
    onPreviewCheckpoint,
    drawingState,
    activeToolPreset,
    isPolygonDrawing,
    fastTwoPointLaser,
    setFastTwoPointLaser,
    fastFourPointQuad,
    setFastFourPointQuad,
    onStampDefaultShape,
    onSlipKeyframeFrames,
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
    isTouchInput = false,
  }: AnnotatorStageToolbarProps) => {
    const ptCount = drawingState.points.length;
    const isSkyLaser = isVerticalSkyLaserTool(drawingState.toolId);
    const skyPovPrefix =
      drawingState.toolId === "laser-yellow"
        ? "Runner's LEFT"
        : "Runner's RIGHT";

    const drawingProgressText = isPolygonDrawing
      ? fastFourPointQuad
        ? ptCount === 0
          ? isTouchInput
            ? "Tap Stamp or aim 4 corners"
            : "Click 4 corners or Stamp"
          : `Corner ${Math.min(4, ptCount + 1)}/4`
        : ptCount === 0
          ? "Aim corners, then Finish"
          : `${ptCount} corners`
      : drawingState.shapeType === "laser"
        ? fastTwoPointLaser
          ? isSkyLaser
            ? isTouchInput
              ? `${skyPovPrefix} · Aim base & lift`
              : `${skyPovPrefix} · Click base (drag tilts)`
            : ptCount === 0
              ? isTouchInput
                ? "Tap Stamp or aim 2 pts"
                : "Drag line or Stamp"
              : "Aim end point"
          : ptCount === 0
            ? "Aim pts, then Finish"
            : `${ptCount} pts`
        : ptCount === 0
          ? isTouchInput
            ? "Tap Stamp or aim start"
            : "Drag arrow or Stamp"
          : "Aim tip";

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

    const renderInlineSlipControl = (kf: AnnotatorKeyframe) => {
      if (!onSlipKeyframeFrames) return null;
      return (
        <div className="flex items-center rounded-md border border-zinc-800 bg-zinc-900 overflow-hidden h-7 shrink-0 font-mono tabular-nums text-xs">
          <button
            type="button"
            aria-label="Slip checkpoint 1 frame earlier"
            title="Slip checkpoint 1 frame earlier (,)"
            onClick={() => onSlipKeyframeFrames(kf.id, -1)}
            className="px-1.5 h-full text-zinc-400 hover:text-white hover:bg-zinc-800 inline-flex items-center justify-center cursor-pointer"
          >
            <ChevronLeft size={12} />
          </button>
          <span
            title="Checkpoint timestamp"
            className="px-1.5 text-[11px] text-zinc-200 select-none"
          >
            {kf.time.toFixed(2)}
          </span>
          <button
            type="button"
            aria-label="Slip checkpoint 1 frame later"
            title="Slip checkpoint 1 frame later (.)"
            onClick={() => onSlipKeyframeFrames(kf.id, 1)}
            className="px-1.5 h-full text-zinc-400 hover:text-white hover:bg-zinc-800 border-l border-zinc-800 inline-flex items-center justify-center cursor-pointer"
          >
            <ChevronRight size={12} />
          </button>
        </div>
      );
    };

    return (
      <div className="rounded-xl border border-zinc-800 bg-zinc-950/95 px-2.5 sm:px-3 py-1 shadow-2xl flex items-center gap-1.5 overflow-x-auto no-scrollbar flex-nowrap text-zinc-100 max-w-full">
        {drawingState.active ? (
          <>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-100 whitespace-nowrap shrink-0">
              <span
                className="w-2 h-2 rounded-sm border border-black/40"
                style={{ backgroundColor: drawingState.color }}
              />
              <span>{activeToolPreset.shortLabel}</span>
            </span>

            <span className="text-xs text-zinc-300 whitespace-nowrap shrink-0">
              {drawingProgressText}
            </span>

            <div className="flex items-center gap-1 ml-auto shrink-0">
              {ptCount === 0 && onStampDefaultShape && (
                <button
                  type="button"
                  onClick={onStampDefaultShape}
                  title="Drop ready-to-drag shape onto frame, then pull corners"
                  className="inline-flex items-center gap-1 px-2.5 h-7 rounded-md bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors"
                >
                  <Plus size={12} />
                  <span>Stamp</span>
                </button>
              )}

              {drawingState.shapeType === "laser" && (
                <button
                  type="button"
                  onClick={() => setFastTwoPointLaser((v) => !v)}
                  title={
                    isSkyLaser
                      ? "Switch between 1-click vertical sky laser and multi-point line (Key M)"
                      : "Switch between straight 2-point line and multi-segment line (Key M)"
                  }
                  className={cn(
                    "inline-flex items-center px-2 h-7 rounded-md border text-xs font-medium cursor-pointer whitespace-nowrap transition-colors",
                    fastTwoPointLaser
                      ? "border-zinc-500 bg-zinc-800 text-white"
                      : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200",
                  )}
                >
                  {fastTwoPointLaser ? (isSkyLaser ? "Sky ↑" : "2-pt") : "Multi"}
                </button>
              )}

              {isPolygonDrawing && (
                <button
                  type="button"
                  onClick={() => setFastFourPointQuad((v) => !v)}
                  title="Switch between 4-corner perspective surface and 5+ corner shape (Key M)"
                  className={cn(
                    "inline-flex items-center px-2 h-7 rounded-md border text-xs font-medium cursor-pointer whitespace-nowrap transition-colors",
                    fastFourPointQuad
                      ? "border-zinc-500 bg-zinc-800 text-white"
                      : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200",
                  )}
                >
                  {fastFourPointQuad ? "4-pt" : "5+ pt"}
                </button>
              )}

              {ptCount > 0 && (
                <button
                  type="button"
                  onClick={undoLastPoint}
                  className="inline-flex items-center gap-1 px-2 h-7 rounded-md border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  <Undo2 size={11} />
                  <span>Undo</span>
                </button>
              )}

              {!(fastTwoPointLaser && drawingState.shapeType === "laser") &&
                !(fastFourPointQuad && isPolygonDrawing) && (
                  <button
                    type="button"
                    onClick={finalizeDraftShape}
                    disabled={ptCount < activeToolPreset.minPoints}
                    className="inline-flex items-center gap-1 px-2.5 h-7 rounded-md bg-white text-zinc-950 hover:bg-zinc-200 disabled:opacity-30 text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <Check size={11} />
                    <span>Finish</span>
                  </button>
                )}

              <button
                type="button"
                onClick={cancelDrawing}
                className="inline-flex items-center px-2 h-7 rounded-md border border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-600 text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          </>
        ) : eraserActive ? (
          <>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-white whitespace-nowrap shrink-0">
              <Eraser size={12} />
              <span>{altKeyHeld ? "Restore" : "Eraser"}</span>
            </span>

            <div className="flex items-center rounded-md border border-zinc-800 bg-zinc-900 overflow-hidden text-xs h-7 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setEraserMode("brush");
                  setDraftMaskPolyPoints([]);
                }}
                title="Paint over runner's body with brush (Key M)"
                className={cn(
                  "inline-flex items-center gap-1 px-2 h-full cursor-pointer font-medium whitespace-nowrap",
                  eraserMode === "brush"
                    ? "bg-white text-zinc-950 font-semibold"
                    : "text-zinc-400 hover:text-white",
                )}
              >
                <Brush size={11} />
                <span>Brush</span>
              </button>
              <button
                type="button"
                onClick={() => setEraserMode("polygon")}
                title="Click corners for a sharp body cutout (Key M)"
                className={cn(
                  "inline-flex items-center gap-1 px-2 h-full cursor-pointer font-medium border-l border-zinc-800 whitespace-nowrap",
                  eraserMode === "polygon"
                    ? "bg-white text-zinc-950 font-semibold"
                    : "text-zinc-400 hover:text-white",
                )}
              >
                <Pentagon size={11} />
                <span>Cutout</span>
              </button>
            </div>

            {eraserMode === "brush" ? (
              <div className="flex items-center rounded-md border border-zinc-800 bg-zinc-900 overflow-hidden text-xs font-mono h-7 shrink-0">
                {ERASER_BRUSH_PRESETS.map((b) => (
                  <button
                    key={b.label}
                    type="button"
                    onClick={() => setEraserRadiusScale(b.scale)}
                    className={cn(
                      "px-2 h-full transition-colors cursor-pointer",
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
                className="inline-flex items-center gap-1 px-2 h-7 rounded-md bg-white text-zinc-950 disabled:opacity-30 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                <Check size={11} />
                <span>Apply ({draftMaskPolyPoints.length})</span>
              </button>
            )}

            <div className="flex items-center gap-1 ml-auto shrink-0">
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
                className="inline-flex items-center gap-1 px-2 h-7 rounded-md border border-zinc-800 bg-zinc-900 hover:border-zinc-600 disabled:opacity-30 text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                <Undo2 size={11} />
                <span>Undo</span>
              </button>
              <button
                type="button"
                disabled={!nearbyKeyframe?.masks?.length}
                onClick={() =>
                  nearbyKeyframe && clearKeyframeMasks(nearbyKeyframe.id)
                }
                className="inline-flex items-center gap-1 px-2 h-7 rounded-md border border-zinc-800 text-zinc-300 hover:text-white hover:border-zinc-600 disabled:opacity-30 text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                Clear ({nearbyKeyframe?.masks?.length || 0})
              </button>
              <button
                type="button"
                onClick={() => {
                  setEraserActive(false);
                  setDraftMaskPolyPoints([]);
                }}
                className="inline-flex items-center gap-1 px-2.5 h-7 rounded-md bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Check size={11} />
                <span>Done</span>
              </button>
            </div>
          </>
        ) : selectedCanvasShape && nearbyKeyframe ? (
          <>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-100 whitespace-nowrap shrink-0">
              <span
                className="w-2 h-2 rounded-sm border border-black/40"
                style={{ backgroundColor: selectedCanvasShape.color }}
              />
              <span>{getShapeDisplayName(selectedCanvasShape)}</span>
            </span>

            {renderInlineSlipControl(nearbyKeyframe)}

            {selectedCanvasShape.type === "laser" && (
              <button
                type="button"
                onClick={handleFlipSelectedLaser}
                title={flipTitle}
                className="inline-flex items-center gap-1 px-2 h-7 rounded-md border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200 hover:text-white text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowLeftRight size={11} />
                <span>{flipLabel}</span>
              </button>
            )}

            <div className="flex items-center rounded-md border border-zinc-800 bg-zinc-900 overflow-hidden text-xs h-7 shrink-0">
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
                    "px-2 h-full cursor-pointer transition-colors whitespace-nowrap",
                    selectedCanvasShape.strokeScale === opt.value
                      ? "bg-white text-zinc-950 font-semibold"
                      : "text-zinc-400 hover:text-white",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 ml-auto shrink-0">
              <button
                type="button"
                onClick={() => startEraser(nearbyKeyframe.id)}
                title="Erase overlay behind runner's body (Key E)"
                className="inline-flex items-center gap-1 px-2 h-7 rounded-md border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200 hover:text-white text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                <Eraser size={11} />
                <span>Eraser</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  deleteShape(nearbyKeyframe.id, selectedCanvasShape.id)
                }
                title="Delete selected shape (Delete / Backspace)"
                className="inline-flex items-center gap-1 px-2 h-7 rounded-md border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-red-400 hover:border-red-500/40 text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                <Trash2 size={11} />
                <span>Delete</span>
              </button>

              <button
                type="button"
                aria-label="Done editing shape"
                title="Done editing shape"
                onClick={() => setSelectedShapeId(null)}
                className="w-7 h-7 rounded-md border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer inline-flex items-center justify-center"
              >
                <X size={12} />
              </button>
            </div>
          </>
        ) : nearbyKeyframe && !isPlaying ? (
          <>
            <button
              type="button"
              onClick={onPreviewCheckpoint}
              title="Replay 1s before this checkpoint with pause & sound (Key P)"
              className="inline-flex items-center gap-1 px-2 h-7 rounded-md border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:border-zinc-600 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw size={11} />
              <span>Replay</span>
            </button>

            {renderInlineSlipControl(nearbyKeyframe)}

            {hasLaserOnPause && (
              <button
                type="button"
                onClick={handleFlipSelectedLaser}
                title={flipTitle}
                className="inline-flex items-center gap-1 px-2 h-7 rounded-md border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:border-zinc-600 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowLeftRight size={11} />
                <span>{flipLabel}</span>
              </button>
            )}

            {nearbyKeyframe.shapes.length > 0 && (
              <button
                type="button"
                onClick={() => startEraser(nearbyKeyframe.id)}
                title="Erase overlays behind runner's body (Key E)"
                className="inline-flex items-center gap-1 px-2 h-7 rounded-md border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:border-zinc-600 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
              >
                <Eraser size={11} />
                <span>Eraser</span>
              </button>
            )}

            <span className="text-xs text-zinc-400 whitespace-nowrap pl-1 shrink-0">
              <span className="font-semibold text-zinc-200">
                {nearbyKeyframe.label}
              </span>{" "}
              · Pull corners
            </span>
          </>
        ) : null}
      </div>
    );
  },
);

