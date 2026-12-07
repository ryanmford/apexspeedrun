import React from "react";
import {
  ArrowLeftRight,
  Brush,
  Check,
  Eraser,
  Hand,
  Pentagon,
  ScanSearch,
  Trash2,
  Undo2,
  X,
  Zap,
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
  COLOR_SWATCHES,
  ERASER_BRUSH_PRESETS,
  getShapeDisplayName,
} from "../../../lib/annotator-utils";

export const ZOOM_LEVELS = [1, 1.5, 2, 3, 4] as const;
export type ZoomLevel = (typeof ZOOM_LEVELS)[number];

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
  drawingState: AnnotatorDrawingState;
  setDrawingState: React.Dispatch<React.SetStateAction<AnnotatorDrawingState>>;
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
    drawingState,
    setDrawingState,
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
    return (
      <div className="bg-zinc-950 border-t border-zinc-800 px-3 sm:px-4 py-2 shrink-0 flex flex-wrap items-center justify-between gap-2 text-white">
        {/* Left/Center Contextual Controls */}
        {drawingState.active ? (
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-100 whitespace-nowrap">
              <span
                className="w-2.5 h-2.5 rounded-sm border border-black/40"
                style={{ backgroundColor: drawingState.color }}
              />
              {activeToolPreset.shortLabel} ({drawingState.points.length})
            </span>

            {/* Live Color Switcher */}
            <div className="flex items-center gap-1 px-2 border-x border-zinc-800">
              {COLOR_SWATCHES.slice(0, 6).map((sw) => (
                <button
                  key={sw.hex}
                  type="button"
                  title={sw.label}
                  aria-label={`Color ${sw.label}`}
                  onClick={() =>
                    setDrawingState((prev) => ({
                      ...prev,
                      color: sw.hex,
                    }))
                  }
                  style={{ backgroundColor: sw.hex }}
                  className={cn(
                    "w-5 h-5 rounded-sm border cursor-pointer transition-transform",
                    drawingState.color.toLowerCase() === sw.hex
                      ? "border-white scale-110 ring-1 ring-white"
                      : "border-black/60 opacity-75 hover:opacity-100",
                  )}
                />
              ))}
              <input
                type="color"
                aria-label="Custom drawing color"
                value={drawingState.color}
                onChange={(e) =>
                  setDrawingState((prev) => ({
                    ...prev,
                    color: e.target.value,
                  }))
                }
                className="w-6 h-6 p-0 border-0 bg-transparent cursor-pointer text-base"
              />
            </div>

            {/* 2-Pt Fast Laser Toggle */}
            {drawingState.shapeType === "laser" && (
              <button
                type="button"
                onClick={() => setFastTwoPointLaser((v) => !v)}
                title="2-Pt Fast auto-finishes straight lasers on drag or 2nd click (Key M)"
                className={cn(
                  "inline-flex items-center gap-1 px-2 min-h-[32px] rounded-md border text-xs font-semibold cursor-pointer whitespace-nowrap",
                  fastTwoPointLaser
                    ? "border-amber-400/50 bg-amber-400/15 text-amber-200"
                    : "border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500",
                )}
              >
                <Zap size={12} />
                <span>{fastTwoPointLaser ? "2-Pt Fast" : "Multi-Pt"}</span>
              </button>
            )}

            {/* 4-Pt Auto Quad Toggle for Start/Stop/No-Go Blocks */}
            {isPolygonDrawing && (
              <button
                type="button"
                onClick={() => setFastFourPointQuad((v) => !v)}
                title="4-Pt Auto closes rectangular blocks automatically on the 4th corner click (Key M)"
                className={cn(
                  "inline-flex items-center gap-1 px-2 min-h-[32px] rounded-md border text-xs font-semibold cursor-pointer whitespace-nowrap",
                  fastFourPointQuad
                    ? "border-emerald-400/50 bg-emerald-400/15 text-emerald-200"
                    : "border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500",
                )}
              >
                <Zap size={12} />
                <span>{fastFourPointQuad ? "4-Pt Auto" : "Free Poly"}</span>
              </button>
            )}

            <button
              type="button"
              onClick={undoLastPoint}
              disabled={drawingState.points.length === 0}
              className="inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-md border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-35 text-xs font-semibold cursor-pointer"
            >
              <Undo2 size={12} /> Undo
            </button>
            {!(fastTwoPointLaser && drawingState.shapeType === "laser") && (
              <button
                type="button"
                onClick={finalizeDraftShape}
                disabled={
                  drawingState.points.length < activeToolPreset.minPoints
                }
                className="inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-md bg-white text-zinc-950 hover:bg-zinc-200 disabled:opacity-35 text-xs font-bold cursor-pointer"
              >
                <Check size={12} /> Finish
              </button>
            )}
            <button
              type="button"
              onClick={cancelDrawing}
              className="inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-md border border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-600 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
          </div>
        ) : eraserActive ? (
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 text-xs font-bold whitespace-nowrap",
                altKeyHeld ? "text-sky-300" : "text-amber-300",
              )}
            >
              <Eraser size={13} />
              {altKeyHeld ? "Restore (Alt)" : "Mask Behind Body"}
            </span>

            {/* Brush vs Polygon Cutout Switch */}
            <div className="flex items-center rounded-md border border-zinc-800 overflow-hidden text-xs">
              <button
                type="button"
                onClick={() => {
                  setEraserMode("brush");
                  setDraftMaskPolyPoints([]);
                }}
                title="Freehand brush mask (Key M to switch)"
                className={cn(
                  "inline-flex items-center gap-1 px-2 min-h-[32px] cursor-pointer",
                  eraserMode === "brush"
                    ? "bg-white text-zinc-950 font-bold"
                    : "text-zinc-400 hover:text-white",
                )}
              >
                <Brush size={12} /> Brush
              </button>
              <button
                type="button"
                onClick={() => setEraserMode("polygon")}
                title="Sharp polygon mask cutout for walls, pillars, or limbs (Key M to switch)"
                className={cn(
                  "inline-flex items-center gap-1 px-2 min-h-[32px] cursor-pointer",
                  eraserMode === "polygon"
                    ? "bg-white text-zinc-950 font-bold"
                    : "text-zinc-400 hover:text-white",
                )}
              >
                <Pentagon size={12} /> Poly
              </button>
            </div>

            {/* Brush Size Presets (when Brush active) */}
            {eraserMode === "brush" ? (
              <div className="flex items-center rounded-md border border-zinc-800 overflow-hidden text-xs font-mono">
                {ERASER_BRUSH_PRESETS.map((b) => (
                  <button
                    key={b.label}
                    type="button"
                    onClick={() => setEraserRadiusScale(b.scale)}
                    className={cn(
                      "px-2.5 min-h-[32px] transition-colors cursor-pointer",
                      eraserRadiusScale === b.scale
                        ? "bg-white text-zinc-950 font-bold"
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
                className="inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-md bg-amber-400 text-zinc-950 disabled:opacity-35 text-xs font-bold cursor-pointer"
              >
                <Check size={12} /> Cut ({draftMaskPolyPoints.length})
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
              className="inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-md border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-35 text-xs font-semibold cursor-pointer"
            >
              <Undo2 size={12} /> Undo
            </button>
            <button
              type="button"
              disabled={!nearbyKeyframe?.masks?.length}
              onClick={() =>
                nearbyKeyframe && clearKeyframeMasks(nearbyKeyframe.id)
              }
              className="inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-md border border-zinc-800 text-zinc-300 hover:text-red-400 hover:border-red-500/40 disabled:opacity-35 text-xs font-semibold cursor-pointer"
            >
              Clear ({nearbyKeyframe?.masks?.length || 0})
            </button>
            <button
              type="button"
              onClick={() => {
                setEraserActive(false);
                setDraftMaskPolyPoints([]);
              }}
              className="inline-flex items-center gap-1 px-3 min-h-[32px] rounded-md bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-bold cursor-pointer"
            >
              <Check size={12} /> Done
            </button>
          </div>
        ) : selectedCanvasShape && nearbyKeyframe ? (
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-100 whitespace-nowrap">
              <span
                className="w-2.5 h-2.5 rounded-sm border border-black/40"
                style={{ backgroundColor: selectedCanvasShape.color }}
              />
              {getShapeDisplayName(selectedCanvasShape)}
            </span>

            {/* Instant Off-Canvas Recolor Bar for Clicked Shape */}
            <div className="flex items-center gap-1 px-2 border-x border-zinc-800">
              {COLOR_SWATCHES.slice(0, 6).map((sw) => (
                <button
                  key={sw.hex}
                  type="button"
                  title={sw.label}
                  aria-label={`Recolor to ${sw.label}`}
                  onClick={() =>
                    updateShape(nearbyKeyframe.id, selectedCanvasShape.id, {
                      color: sw.hex,
                    })
                  }
                  style={{ backgroundColor: sw.hex }}
                  className={cn(
                    "w-5 h-5 rounded-sm border cursor-pointer transition-transform",
                    selectedCanvasShape.color.toLowerCase() === sw.hex
                      ? "border-white scale-110 ring-1 ring-white"
                      : "border-black/60 opacity-75 hover:opacity-100",
                  )}
                />
              ))}
              <input
                type="color"
                aria-label="Custom shape color"
                value={selectedCanvasShape.color}
                onChange={(e) =>
                  updateShape(nearbyKeyframe.id, selectedCanvasShape.id, {
                    color: e.target.value,
                  })
                }
                className="w-6 h-6 p-0 border-0 bg-transparent cursor-pointer text-base"
              />
            </div>

            {/* Quick Flip L <-> R for Lasers */}
            {selectedCanvasShape.type === "laser" && (
              <button
                type="button"
                onClick={handleFlipSelectedLaser}
                title="Flip Yellow (Left) ↔ Red (Right) & caption (Key X)"
                className="inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-md border border-zinc-700 bg-zinc-900 hover:border-amber-400/50 hover:text-amber-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <ArrowLeftRight size={12} /> Flip L/R
              </button>
            )}

            {/* Stroke Width Stepper */}
            <div className="flex items-center gap-1 text-xs font-mono">
              <span className="text-zinc-400">W</span>
              <button
                type="button"
                aria-label="Decrease stroke width"
                onClick={() =>
                  updateShape(nearbyKeyframe.id, selectedCanvasShape.id, {
                    strokeScale: Math.max(
                      1,
                      selectedCanvasShape.strokeScale - 1,
                    ),
                  })
                }
                className="w-6 h-6 rounded border border-zinc-700 hover:bg-zinc-800 cursor-pointer"
              >
                -
              </button>
              <span className="w-4 text-center tabular-nums">
                {selectedCanvasShape.strokeScale}
              </span>
              <button
                type="button"
                aria-label="Increase stroke width"
                onClick={() =>
                  updateShape(nearbyKeyframe.id, selectedCanvasShape.id, {
                    strokeScale: Math.min(
                      10,
                      selectedCanvasShape.strokeScale + 1,
                    ),
                  })
                }
                className="w-6 h-6 rounded border border-zinc-700 hover:bg-zinc-800 cursor-pointer"
              >
                +
              </button>
            </div>

            <button
              type="button"
              onClick={() => startEraser(nearbyKeyframe.id)}
              title="Erase parts of this line behind a runner's body (Key E)"
              className="inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-md border border-zinc-700 bg-zinc-900 hover:border-amber-400/50 hover:text-amber-300 text-xs font-semibold cursor-pointer"
            >
              <Eraser size={12} /> Mask
            </button>

            <button
              type="button"
              onClick={() =>
                deleteShape(nearbyKeyframe.id, selectedCanvasShape.id)
              }
              title="Delete selected shape (Delete / Backspace)"
              className="inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-md border border-red-500/35 text-red-400 hover:bg-red-500/10 text-xs font-semibold cursor-pointer"
            >
              <Trash2 size={12} /> Delete
            </button>

            <button
              type="button"
              aria-label="Deselect shape"
              onClick={() => setSelectedShapeId(null)}
              className="p-1.5 min-h-[32px] rounded-md border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
            >
              <X size={13} />
            </button>
          </div>
        ) : (
          <div className="text-xs text-zinc-400 truncate min-w-0 flex-1">
            {nearbyKeyframe ? (
              <span>
                <strong className="text-zinc-200">
                  {nearbyKeyframe.label}
                </strong>{" "}
                · Dbl-click edge to add corner ·{" "}
                <span className="text-zinc-300 font-mono">X</span> flip L/R ·{" "}
                <span className="text-zinc-300 font-mono">,/.</span> slip 1F ·{" "}
                <span className="text-zinc-300 font-mono">P</span> preview
              </span>
            ) : (
              <span>
                <span className="text-zinc-300 font-mono">1–6</span> draw ·{" "}
                <span className="text-zinc-300 font-mono">I/O</span> trim ·{" "}
                <span className="text-zinc-300 font-mono">J/K/L</span> scrub ·{" "}
                <span className="text-zinc-300 font-mono">Shift</span> snap 45°
              </span>
            )}
          </div>
        )}

        {/* Right Docked Loupe + Pan + Zoom Controls */}
        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
          {zoom === 1 && (
            <button
              type="button"
              onClick={() => setLoupeEnabled((v) => !v)}
              title="3× precision corner loupe while drawing or dragging corners (Key G)"
              className={cn(
                "inline-flex items-center gap-1 px-2 min-h-[32px] rounded-md border text-xs font-semibold cursor-pointer whitespace-nowrap",
                loupeEnabled
                  ? "border-sky-400/45 bg-sky-400/15 text-sky-200"
                  : "border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-600",
              )}
            >
              <ScanSearch size={13} />
              <span className="hidden sm:inline">Loupe</span>
            </button>
          )}
          {zoom > 1 && (
            <button
              type="button"
              onClick={() => setPanMode((v) => !v)}
              title="Pan zoomed video (or hold Alt + Drag)"
              className={cn(
                "inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-md border text-xs font-semibold cursor-pointer",
                panMode
                  ? "bg-white text-zinc-950 border-white"
                  : "border-zinc-800 text-zinc-300 hover:border-zinc-600",
              )}
            >
              <Hand size={13} />
              <span className="hidden sm:inline">Pan</span>
            </button>
          )}
          <div className="flex items-center rounded-md border border-zinc-800 overflow-hidden text-white">
            <button
              type="button"
              aria-label="Zoom out"
              disabled={zoom === 1}
              onClick={() => stepZoom(-1)}
              title="Zoom out (-)"
              className="px-2 min-h-[32px] hover:bg-white/10 disabled:opacity-35 cursor-pointer"
            >
              <ZoomOut size={13} />
            </button>
            <button
              type="button"
              onClick={() => changeZoom(1)}
              className="px-2 min-h-[32px] text-xs font-mono tabular-nums hover:bg-white/10 cursor-pointer"
              title="Fit full video to screen (0)"
            >
              {zoom === 1 ? "FIT" : `${zoom}x`}
            </button>
            <button
              type="button"
              aria-label="Zoom in"
              disabled={zoom === 4}
              onClick={() => stepZoom(1)}
              title="Zoom in (+ or Ctrl+Scroll)"
              className="px-2 min-h-[32px] hover:bg-white/10 disabled:opacity-35 cursor-pointer"
            >
              <ZoomIn size={13} />
            </button>
          </div>
        </div>
      </div>
    );
  },
);
