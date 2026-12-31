import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  CircleHelp,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Image as ImageIcon,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { cn } from "../../../lib/asr-utils";
import {
  type AnnotatorKeyframe,
  type AnnotatorToolId,
  type RulesQaSummary,
  type ToolPreset,
  QUICK_RULE_CAPTIONS,
  TOOL_ORDER,
  TOOL_PRESETS,
  canonicalizeRuleToken,
  getKeyframeAccentColor,
  getShapeDisplayName,
  isBlueLaserColor,
  isOrangeLaserColor,
  splitRuleCaptionTokens,
} from "../../../lib/annotator-utils";
import { ASRDecimalInput } from "./ASRDecimalInput";
import type { AnnotatorDrawingState } from "./AnnotatorStageToolbar";

export interface AnnotatorSidebarProps {
  videoSrc: string | null;
  currentTime: number;
  duration: number;
  nearbyKeyframe: AnnotatorKeyframe | undefined;
  drawingState: AnnotatorDrawingState;
  activeToolPreset: ToolPreset;
  startTool: (toolId: AnnotatorToolId, targetKfId?: string) => void;
  eraserActive: boolean;
  startEraser: (kfId?: string) => void;
  keyframes: AnnotatorKeyframe[];
  confirmClearAll: boolean;
  setConfirmClearAll: React.Dispatch<React.SetStateAction<boolean>>;
  onClearAllConfirmed: () => void;
  selectedKeyframeId: string | null;
  setSelectedKeyframeId: React.Dispatch<React.SetStateAction<string | null>>;
  selectedShapeId: string | null;
  setSelectedShapeId: React.Dispatch<React.SetStateAction<string | null>>;
  thumbnails: Record<string, string>;
  seekToTime: (time: number, pauseIfPlaying?: boolean) => void;
  pushHistory: () => void;
  updateKeyframe: (
    kfId: string,
    patch: Partial<AnnotatorKeyframe>,
    resort?: boolean,
  ) => void;
  deleteKeyframe: (kfId: string) => void;
  deleteShape: (kfId: string, shapeId: string) => void;
  clearKeyframeMasks: (kfId: string) => void;
  slipKeyframeFrames: (kfId: string, deltaFrames: number) => void;
  handleExportSingleStill: (kf: AnnotatorKeyframe) => Promise<void>;
  onPlayFullPreview: () => void;
  onFlipKeyframeLaser?: (kfId: string, shapeId?: string) => void;
  onOpenGuide?: () => void;
  qa: RulesQaSummary;
}

export const COMPACT_TOOL_LABELS: Record<AnnotatorToolId, string> = {
  "start-block": "START",
  "stop-block": "STOP",
  "laser-yellow": "ON LEFT",
  "laser-red": "ON RIGHT",
  arrow: "ARROW",
  "no-go": "NO-GO",
  "laser-orange": "GO OVER",
  "laser-blue": "GO UNDER",
};

export const AnnotatorSidebar = React.memo(
  ({
    videoSrc,
    currentTime,
    duration,
    drawingState,
    startTool,
    eraserActive,
    startEraser,
    keyframes,
    confirmClearAll,
    setConfirmClearAll,
    onClearAllConfirmed,
    selectedKeyframeId,
    setSelectedKeyframeId,
    selectedShapeId,
    setSelectedShapeId,
    thumbnails,
    seekToTime,
    pushHistory,
    updateKeyframe,
    deleteKeyframe,
    deleteShape,
    clearKeyframeMasks,
    slipKeyframeFrames,
    handleExportSingleStill,
    onPlayFullPreview,
    onFlipKeyframeLaser,
    onOpenGuide,
    qa,
  }: AnnotatorSidebarProps) => {
    const [openNoteIds, setOpenNoteIds] = useState<Record<string, boolean>>({});
    const [editingLabelId, setEditingLabelId] = useState<string | null>(null);
    const [editingTimeId, setEditingTimeId] = useState<string | null>(null);
    const [editingPauseId, setEditingPauseId] = useState<string | null>(null);
    const [mobileDrawerKfId, setMobileDrawerKfId] = useState<string | null>(
      null,
    );

    useEffect(() => {
      if (
        mobileDrawerKfId &&
        !keyframes.some((kf) => kf.id === mobileDrawerKfId)
      ) {
        setMobileDrawerKfId(null);
      }
    }, [keyframes, mobileDrawerKfId]);

    // Press-and-hold auto-repeat for per-card Time [◀] / [▶] frame nudging
    const slipRef = useRef(slipKeyframeFrames);
    slipRef.current = slipKeyframeFrames;
    const holdTimeoutRef = useRef<number | null>(null);
    const holdIntervalRef = useRef<number | null>(null);
    const pointerHandledRef = useRef(false);

    const stopHoldSlip = useCallback(() => {
      if (holdTimeoutRef.current !== null) {
        window.clearTimeout(holdTimeoutRef.current);
        holdTimeoutRef.current = null;
      }
      if (holdIntervalRef.current !== null) {
        window.clearInterval(holdIntervalRef.current);
        holdIntervalRef.current = null;
      }
    }, []);

    useEffect(() => stopHoldSlip, [stopHoldSlip]);

    const startHoldSlip = useCallback(
      (
        kfId: string,
        delta: number,
        e: React.PointerEvent<HTMLButtonElement>,
      ) => {
        if (e.button !== 0) return;
        stopHoldSlip();
        pointerHandledRef.current = true;
        slipRef.current(kfId, delta);
        holdTimeoutRef.current = window.setTimeout(() => {
          holdIntervalRef.current = window.setInterval(() => {
            slipRef.current(kfId, delta);
          }, 65);
        }, 250);
      },
      [stopHoldSlip],
    );

    const handleSlipClickFallback = useCallback(
      (kfId: string, delta: number) => {
        if (pointerHandledRef.current) {
          pointerHandledRef.current = false;
          return;
        }
        slipRef.current(kfId, delta);
      },
      [],
    );

    const renderExpandedCheckpointCard = (
      kf: AnnotatorKeyframe,
      onCloseMobileDrawer?: () => void,
    ) => {
      const accent = getKeyframeAccentColor(kf);
      const thumbUrl = thumbnails[kf.id];
      const isStartOrStop =
        kf.shapes.length > 0 &&
        kf.shapes.every(
          (s) => s.type === "start-block" || s.type === "stop-block",
        );

      const noteTokens = splitRuleCaptionTokens(kf.note);
      const hasBespokeNote = isStartOrStop
        ? noteTokens.some((t) => {
            const c = canonicalizeRuleToken(t);
            return c !== "TIME START" && c !== "TIME STOP";
          })
        : noteTokens.some(
            (t) => !QUICK_RULE_CAPTIONS.includes(canonicalizeRuleToken(t)),
          );
      const showNoteInput = Boolean(openNoteIds[kf.id] || hasBespokeNote);
      const showShapesRow =
        kf.shapes.length > 1 || (kf.masks?.length ?? 0) > 0;
      const primaryLaserShape =
        (selectedShapeId
          ? kf.shapes.find(
              (s) => s.id === selectedShapeId && s.type === "laser",
            )
          : undefined) || kf.shapes.find((s) => s.type === "laser");
      const isOverUnderLaser = Boolean(
        primaryLaserShape &&
          (isOrangeLaserColor(primaryLaserShape.color) ||
            isBlueLaserColor(primaryLaserShape.color)),
      );
      const inlineNotePreview =
        !showNoteInput &&
        kf.note.trim() &&
        canonicalizeRuleToken(kf.note.trim()) !==
          canonicalizeRuleToken(kf.label)
          ? kf.note.trim()
          : "";

      return (
        <div
          key={kf.id}
          onClick={() => {
            setSelectedKeyframeId(kf.id);
            seekToTime(kf.time, false);
          }}
          className="p-2.5 flex flex-col gap-1.5 bg-zinc-900/75 transition-colors cursor-pointer"
        >
          {/* Row 1: Thumbnail + Click-to-Rename Badge + Note Preview/Toggle + PNG + Delete */}
          <div className="flex items-center gap-1.5 min-w-0">
            {thumbUrl ? (
              <img
                src={thumbUrl}
                alt={kf.label}
                className="w-11 h-7 rounded-md object-cover border border-zinc-700 shrink-0 bg-black"
              />
            ) : (
              <span
                className="w-2.5 h-2.5 rounded-sm shrink-0"
                style={{ backgroundColor: accent }}
              />
            )}

            {editingLabelId === kf.id ? (
              <input
                type="text"
                autoFocus
                value={kf.label}
                maxLength={20}
                aria-label="Checkpoint badge label"
                onClick={(e) => e.stopPropagation()}
                onFocus={() => pushHistory()}
                onBlur={() => setEditingLabelId(null)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === "Escape") {
                    e.preventDefault();
                    setEditingLabelId(null);
                  }
                }}
                onChange={(e) =>
                  updateKeyframe(kf.id, { label: e.target.value })
                }
                className="w-28 sm:w-32 h-7 px-2 rounded-lg border border-white bg-zinc-950 text-base font-semibold uppercase tracking-wide text-zinc-100 outline-none"
              />
            ) : (
              <button
                type="button"
                title="Click to rename checkpoint badge"
                aria-label={`Rename ${kf.label}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setEditingLabelId(kf.id);
                }}
                className="h-7 px-2 rounded-lg border border-zinc-800 bg-zinc-950 hover:border-zinc-600 text-xs font-semibold uppercase tracking-wide text-zinc-100 inline-flex items-center gap-1.5 overflow-hidden max-w-[132px] shrink-0 cursor-pointer"
              >
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: accent }}
                />
                <span className="truncate">{kf.label}</span>
              </button>
            )}

            {inlineNotePreview && (
              <span className="text-[11px] text-zinc-400 truncate min-w-0 flex-1">
                {inlineNotePreview}
              </span>
            )}

            <div className="flex items-center gap-0.5 ml-auto shrink-0">
              {!showNoteInput && (
                <button
                  type="button"
                  title="Edit on-screen rule note"
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenNoteIds((prev) => ({
                      ...prev,
                      [kf.id]: true,
                    }));
                  }}
                  className="inline-flex items-center gap-0.5 px-1.5 h-7 rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white hover:border-zinc-600 text-[11px] font-medium cursor-pointer"
                >
                  <Plus size={11} />
                  <span>Note</span>
                </button>
              )}
              <button
                type="button"
                title="Save frame as PNG"
                aria-label="Export frame PNG"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleExportSingleStill(kf);
                }}
                className="w-7 h-7 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 inline-flex items-center justify-center cursor-pointer"
              >
                <ImageIcon size={13} />
              </button>
              <button
                type="button"
                title="Delete checkpoint"
                aria-label="Delete checkpoint"
                onClick={(e) => {
                  e.stopPropagation();
                  deleteKeyframe(kf.id);
                }}
                className="w-7 h-7 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-zinc-800 inline-flex items-center justify-center cursor-pointer"
              >
                <Trash2 size={13} />
              </button>
              {onCloseMobileDrawer && (
                <button
                  type="button"
                  title="Collapse checkpoint card"
                  aria-label="Collapse checkpoint card"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseMobileDrawer();
                  }}
                  className="w-7 h-7 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 inline-flex items-center justify-center cursor-pointer"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          {/* Custom Caption Input (shown only when + Note is clicked or bespoke text exists) */}
          {showNoteInput && (
            <div
              className="flex items-center gap-1.5"
              onClick={(e) => e.stopPropagation()}
            >
              <input
                type="text"
                value={kf.note}
                maxLength={60}
                placeholder="Custom note..."
                aria-label="Checkpoint rule caption"
                onFocus={() => pushHistory()}
                onChange={(e) =>
                  updateKeyframe(kf.id, { note: e.target.value })
                }
                className="flex-1 h-8 px-2.5 rounded-lg border border-zinc-800 bg-zinc-950 text-base text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-500 outline-none"
              />
              <button
                type="button"
                aria-label="Hide custom note input"
                onClick={() =>
                  setOpenNoteIds((prev) => ({
                    ...prev,
                    [kf.id]: false,
                  }))
                }
                className="w-8 h-8 rounded-lg border border-zinc-800 text-zinc-400 hover:text-white inline-flex items-center justify-center cursor-pointer shrink-0"
              >
                <X size={13} />
              </button>
            </div>
          )}

          {/* Compact 1-Line Time (-1f/+1f) & Pause Duration Bar */}
          <div
            className="flex items-center justify-between gap-1.5 select-none"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-950 overflow-hidden h-7">
              <button
                type="button"
                aria-label="Nudge checkpoint 1 frame earlier"
                title="Nudge 1 frame earlier — hold to scrub (,)"
                onPointerDown={(e) => startHoldSlip(kf.id, -1, e)}
                onPointerUp={stopHoldSlip}
                onPointerLeave={stopHoldSlip}
                onPointerCancel={stopHoldSlip}
                onClick={() => handleSlipClickFallback(kf.id, -1)}
                className="px-1.5 h-full text-zinc-400 hover:text-white hover:bg-zinc-800 font-mono text-[11px] inline-flex items-center justify-center cursor-pointer"
              >
                <ChevronLeft size={12} />
              </button>
              {editingTimeId === kf.id ? (
                <div
                  onBlur={() => setEditingTimeId(null)}
                  className="h-full"
                >
                  <ASRDecimalInput
                    autoFocus
                    ariaLabel="Checkpoint time in seconds"
                    value={kf.time}
                    min={0}
                    max={duration || undefined}
                    onBeforeCommit={pushHistory}
                    onChange={(val) => {
                      updateKeyframe(kf.id, { time: val }, true);
                      seekToTime(val, true);
                    }}
                    className="w-[62px] h-full px-1 border-x border-zinc-800 bg-zinc-950 text-zinc-100 text-center outline-none"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  title="Tap to type exact timestamp"
                  onClick={() => setEditingTimeId(kf.id)}
                  className="px-2 h-full border-x border-zinc-800 font-mono tabular-nums text-xs text-zinc-200 hover:text-white hover:bg-zinc-900 cursor-pointer"
                >
                  {kf.time.toFixed(2)}
                </button>
              )}
              <button
                type="button"
                aria-label="Nudge checkpoint 1 frame later"
                title="Nudge 1 frame later — hold to scrub (.)"
                onPointerDown={(e) => startHoldSlip(kf.id, 1, e)}
                onPointerUp={stopHoldSlip}
                onPointerLeave={stopHoldSlip}
                onPointerCancel={stopHoldSlip}
                onClick={() => handleSlipClickFallback(kf.id, 1)}
                className="px-1.5 h-full text-zinc-400 hover:text-white hover:bg-zinc-800 font-mono text-[11px] inline-flex items-center justify-center cursor-pointer"
              >
                <ChevronRight size={12} />
              </button>
            </div>

            {primaryLaserShape && onFlipKeyframeLaser ? (
              <button
                type="button"
                title={
                  isOverUnderLaser
                    ? "Swap GO OVER ↔ GO UNDER color and label (Key X)"
                    : "Swap ON YOUR LEFT ↔ ON YOUR RIGHT color and label (Key X)"
                }
                onClick={() =>
                  onFlipKeyframeLaser(kf.id, primaryLaserShape.id)
                }
                className="px-2 h-7 rounded-lg border border-zinc-800 bg-zinc-950 hover:border-zinc-600 text-zinc-200 hover:text-white text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowLeftRight size={11} />
                <span>{isOverUnderLaser ? "Flip O/U" : "Flip L/R"}</span>
              </button>
            ) : kf.shapes.length === 0 &&
              (kf.label.trim().toUpperCase() === "TIME START" ||
                kf.label.trim().toUpperCase() === "TIME STOP") ? (
              <button
                type="button"
                onClick={() => {
                  const isStop = kf.label.trim().toUpperCase() === "TIME STOP";
                  seekToTime(kf.time, true);
                  startTool(isStop ? "stop-block" : "start-block", kf.id);
                }}
                className={cn(
                  "px-2 h-7 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0",
                  kf.label.trim().toUpperCase() === "TIME STOP"
                    ? "border-red-500/40 bg-red-500/15 text-red-200 hover:bg-red-500/25"
                    : "border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25",
                )}
              >
                <span>
                  {kf.label.trim().toUpperCase() === "TIME STOP"
                    ? "Outline Stop"
                    : "Outline Start"}
                </span>
              </button>
            ) : null}

            <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-950 overflow-hidden h-7">
              <button
                type="button"
                title="Tap to cycle pause hold (0.66s → 1.00s → 1.50s)"
                onClick={() => {
                  pushHistory();
                  const nextFreeze =
                    kf.freezeDuration < 0.85
                      ? 1
                      : kf.freezeDuration < 1.25
                        ? 1.5
                        : 0.66;
                  updateKeyframe(kf.id, {
                    freezeDuration: nextFreeze,
                  });
                }}
                className="px-1.5 h-full text-[11px] text-zinc-400 hover:text-white hover:bg-zinc-900 cursor-pointer"
              >
                Pause
              </button>
              {editingPauseId === kf.id ? (
                <div
                  onBlur={() => setEditingPauseId(null)}
                  className="h-full"
                >
                  <ASRDecimalInput
                    autoFocus
                    ariaLabel="Pause duration in seconds"
                    value={kf.freezeDuration}
                    min={0}
                    max={10}
                    onBeforeCommit={pushHistory}
                    onChange={(val) =>
                      updateKeyframe(kf.id, { freezeDuration: val })
                    }
                    className="w-[54px] h-full px-1 border-l border-zinc-800 bg-zinc-950 text-zinc-100 text-center outline-none"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  title="Tap to enter custom pause duration"
                  onClick={() => setEditingPauseId(kf.id)}
                  className="px-2 h-full border-l border-zinc-800 font-mono tabular-nums text-xs text-zinc-200 hover:text-white hover:bg-zinc-900 cursor-pointer"
                >
                  {kf.freezeDuration.toFixed(2)}s
                </button>
              )}
            </div>
          </div>

          {/* Multi-Shape / Body Mask Controls (shown only when stacked shapes or masks exist) */}
          {showShapesRow && (
            <div
              className="flex flex-wrap items-center gap-1.5"
              onClick={(e) => e.stopPropagation()}
            >
              {kf.shapes.map((sh) => {
                const isCanvasSelected = selectedShapeId === sh.id;
                const displayName = getShapeDisplayName(sh);
                return (
                  <div
                    key={sh.id}
                    className={cn(
                      "inline-flex items-center gap-1.5 px-2 h-7 rounded-md border text-xs transition-colors",
                      isCanvasSelected
                        ? "bg-zinc-800 border-white text-white font-semibold"
                        : "bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-600",
                    )}
                  >
                    <button
                      type="button"
                      title="Edit shape options below video"
                      aria-label={`Select ${displayName}`}
                      onClick={() => {
                        seekToTime(kf.time, true);
                        setSelectedKeyframeId(kf.id);
                        setSelectedShapeId(isCanvasSelected ? null : sh.id);
                      }}
                      className="inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <span
                        className="w-2 h-2 rounded-sm shrink-0 border border-black/40"
                        style={{ backgroundColor: sh.color }}
                      />
                      <span>{displayName}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${displayName}`}
                      onClick={() => deleteShape(kf.id, sh.id)}
                      className="text-zinc-500 hover:text-red-400 cursor-pointer"
                    >
                      <X size={12} />
                    </button>
                  </div>
                );
              })}

              {(kf.masks?.length ?? 0) > 0 && (
                <div className="inline-flex items-center gap-1.5 px-2 h-7 rounded-md border border-zinc-700 bg-zinc-950 text-xs text-zinc-300">
                  <button
                    type="button"
                    onClick={() => startEraser(kf.id)}
                    className="inline-flex items-center gap-1 cursor-pointer hover:text-white"
                    title="Edit Eraser on this pause"
                  >
                    <Eraser size={11} />
                    <span>Eraser ({kf.masks?.length})</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Clear Eraser on this pause"
                    onClick={() => clearKeyframeMasks(kf.id)}
                    className="text-zinc-500 hover:text-red-400 cursor-pointer"
                  >
                    <X size={12} />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      );
    };

    const mobileInspectedKf = mobileDrawerKfId
      ? keyframes.find((k) => k.id === mobileDrawerKfId)
      : undefined;

    return (
      <aside className="w-full flex-none lg:h-full lg:w-[324px] xl:w-[344px] lg:shrink-0 flex flex-col min-h-0 overflow-hidden border-t lg:border-t-0 border-zinc-800 bg-zinc-950 text-zinc-100 pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)] lg:pl-0">
        {/* Compact 4×2 Rule Tool Palette (auto-hides on <lg mobile while drawing/erasing or inspecting a checkpoint deck) */}
        <div
          className={cn(
            "p-2 shrink-0 border-b border-zinc-800",
            (drawingState.active || eraserActive) && "hidden lg:block",
            Boolean(mobileInspectedKf) && "hidden lg:block",
          )}
        >
          <div className="grid grid-cols-4 gap-1">
            {TOOL_ORDER.map((toolId) => {
              const preset = TOOL_PRESETS[toolId];
              const isActive =
                drawingState.active && drawingState.toolId === toolId;
              const isSuggestedNext =
                !drawingState.active &&
                ((!qa.hasStartBlock && toolId === "start-block") ||
                  (qa.hasStartBlock &&
                    !qa.hasStopBlock &&
                    qa.checkpointCount > 0 &&
                    toolId === "stop-block"));
              return (
                <button
                  key={toolId}
                  type="button"
                  disabled={!videoSrc}
                  onClick={() => startTool(toolId)}
                  title={`${preset.fullLabel} (Key ${preset.hotkey})`}
                  className={cn(
                    "px-1 sm:px-1.5 h-10 lg:h-8 rounded-lg border text-[10.5px] sm:text-[11px] font-semibold tracking-tight transition-colors flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap disabled:opacity-35 cursor-pointer min-w-0",
                    isActive
                      ? "bg-zinc-800 border-white text-white"
                      : isSuggestedNext
                        ? "bg-zinc-900 border-zinc-500 text-white hover:border-zinc-300"
                        : "bg-zinc-900/80 border-zinc-800 text-zinc-200 hover:border-zinc-600 hover:text-white",
                  )}
                >
                  <span
                    className="w-2 h-2 rounded-sm shrink-0 border border-black/40"
                    style={{ backgroundColor: preset.color }}
                  />
                  <span className="truncate">{COMPACT_TOOL_LABELS[toolId]}</span>
                  <span className="hidden xl:inline text-[10px] font-mono text-zinc-500 ml-auto shrink-0">
                    {preset.hotkey}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Mobile (<lg) Zero-Crush In-Place Checkpoint Edit Deck (swaps into the exact 4×2 palette slot) */}
        {mobileInspectedKf && !drawingState.active && !eraserActive && (
          <div className="lg:hidden border-b border-zinc-800 shrink-0">
            {renderExpandedCheckpointCard(mobileInspectedKf, () =>
              setMobileDrawerKfId(null),
            )}
          </div>
        )}

        {/* Checkpoints Dock (<lg compact pill strip) & Desktop Sidebar List (lg+) */}
        <div className="flex-none lg:flex-1 flex flex-col min-h-0 overflow-hidden">
          <div
            className={cn(
              "px-2.5 pt-1.5 flex items-center justify-between gap-1.5 shrink-0 lg:pb-1.5 lg:border-b lg:border-zinc-800",
              keyframes.length === 0
                ? "pb-[max(0.5rem,var(--safe-bottom))]"
                : "pb-1.5 border-b border-zinc-800/80",
            )}
          >
            <div className="flex items-center gap-1.5 min-w-0 text-xs">
              <span className="font-semibold text-zinc-200 whitespace-nowrap">
                Checkpoints
              </span>
              <span className="text-zinc-700" aria-hidden="true">
                ·
              </span>
              <span
                title="TIME START block"
                className={cn(
                  "font-mono text-[11px] whitespace-nowrap",
                  qa.hasStartBlock ? "text-emerald-400" : "text-zinc-500",
                )}
              >
                {qa.hasStartBlock ? "✓S" : "○S"}
              </span>
              <span
                title="TIME STOP block"
                className={cn(
                  "font-mono text-[11px] whitespace-nowrap",
                  qa.hasStopBlock ? "text-red-400" : "text-zinc-500",
                )}
              >
                {qa.hasStopBlock ? "✓F" : "○F"}
              </span>
              <span
                title={
                  qa.expectedCheckpoints
                    ? `Course database lists ${qa.expectedCheckpoints} checkpoints`
                    : "Mid-course checkpoints"
                }
                className={cn(
                  "font-mono tabular-nums text-[11px] whitespace-nowrap",
                  qa.checkpointMismatch
                    ? "text-amber-300 font-semibold"
                    : "text-zinc-400",
                )}
              >
                {qa.expectedCheckpoints
                  ? `${qa.checkpointCount}/${qa.expectedCheckpoints} CP`
                  : `${qa.checkpointCount} CP`}
              </span>
            </div>

            {keyframes.length > 0 && (
              <div className="flex items-center gap-1.5 shrink-0">
                {mobileInspectedKf && (
                  <button
                    type="button"
                    onClick={() => setMobileDrawerKfId(null)}
                    className="lg:hidden h-6 px-2 rounded-md bg-white text-zinc-950 text-[11px] font-semibold inline-flex items-center justify-center cursor-pointer whitespace-nowrap"
                  >
                    Tools
                  </button>
                )}
                <button
                  type="button"
                  onClick={onPlayFullPreview}
                  title="Preview full edit with checkpoint pauses"
                  className="h-6 px-2 rounded-md border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-100 text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Play size={10} />
                  <span>Preview</span>
                </button>
                <button
                  type="button"
                  title={
                    confirmClearAll
                      ? "Click again to clear all checkpoints"
                      : "Clear all checkpoints"
                  }
                  onClick={() => {
                    if (!confirmClearAll) {
                      setConfirmClearAll(true);
                      return;
                    }
                    onClearAllConfirmed();
                  }}
                  className={cn(
                    "inline-flex items-center gap-0.5 text-[11px] cursor-pointer font-medium transition-colors whitespace-nowrap",
                    confirmClearAll
                      ? "text-red-400 font-semibold"
                      : "text-zinc-500 hover:text-zinc-200",
                  )}
                >
                  <RotateCcw size={11} />
                  <span>{confirmClearAll ? "Confirm?" : "Clear"}</span>
                </button>
              </div>
            )}
          </div>

          {/* Mobile (<lg): Compact Horizontal Pill Strip (tapping swaps deck above without resizing video stage) */}
          {keyframes.length > 0 && (
            <div className="lg:hidden flex flex-col">
              <div className="px-2 pt-1.5 pb-[max(0.5rem,calc(var(--safe-bottom)+0.25rem))] flex items-center gap-1.5 overflow-x-auto no-scrollbar flex-nowrap">
                {keyframes.map((kf) => {
                  const accent = getKeyframeAccentColor(kf);
                  const isAtPlayhead = Math.abs(currentTime - kf.time) <= 0.05;
                  const isDrawerOpen = mobileDrawerKfId === kf.id;
                  const isHighlighted =
                    isDrawerOpen ||
                    (mobileDrawerKfId === null &&
                      (selectedKeyframeId === kf.id || isAtPlayhead));
                  const compactBadge =
                    kf.label === "TIME START"
                      ? "START"
                      : kf.label === "TIME STOP"
                        ? "STOP"
                        : kf.label;

                  return (
                    <button
                      key={kf.id}
                      type="button"
                      onClick={() => {
                        setSelectedKeyframeId(kf.id);
                        seekToTime(kf.time, true);
                        setMobileDrawerKfId((prev) =>
                          prev === kf.id ? null : kf.id,
                        );
                      }}
                      className={cn(
                        "h-8 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer",
                        isHighlighted
                          ? "border-white bg-zinc-800 text-white font-semibold"
                          : "border-zinc-800 bg-zinc-900/90 text-zinc-300 hover:border-zinc-600 hover:text-white",
                      )}
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: accent }}
                      />
                      <span className="uppercase tracking-wide">
                        {compactBadge}
                      </span>
                      <span className="font-mono tabular-nums text-zinc-400">
                        {kf.time.toFixed(2)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {keyframes.length === 0 && (
            <div className="lg:hidden px-2.5 pb-[max(0.5rem,var(--safe-bottom))] flex items-center justify-between gap-2 text-[11px] text-zinc-400">
              <span className="truncate">
                {videoSrc
                  ? "Pause on 1st touch → tap START, rules, then STOP."
                  : "Load a clip, then mark START, rules, and STOP."}
              </span>
              {onOpenGuide && (
                <button
                  type="button"
                  onClick={onOpenGuide}
                  className="inline-flex items-center gap-1 text-zinc-300 hover:text-white font-medium shrink-0 cursor-pointer whitespace-nowrap"
                >
                  <CircleHelp size={12} />
                  <span>Guide</span>
                </button>
              )}
            </div>
          )}

          {/* Desktop (lg+): Full Scrollable Vertical Checkpoint List */}
          <div className="hidden lg:block lg:flex-1 overflow-y-auto divide-y divide-zinc-800/70 lg:pb-[max(0.625rem,var(--safe-bottom))]">
            {keyframes.length === 0 ? (
              <div className="px-3.5 py-3 text-left text-xs text-zinc-400 leading-relaxed space-y-2">
                <p>
                  Pause on first contact, then mark{" "}
                  <span className="text-zinc-200 font-medium">START</span>,
                  mid-course rules (
                  <span className="text-zinc-200 font-medium">ON LEFT</span> /{" "}
                  <span className="text-zinc-200 font-medium">ON RIGHT</span>{" "}
                  from the runner&apos;s POV), and{" "}
                  <span className="text-zinc-200 font-medium">STOP</span>.
                </p>
                {onOpenGuide && (
                  <button
                    type="button"
                    onClick={onOpenGuide}
                    className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200 hover:text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <CircleHelp size={12} />
                    <span>Checkpoint guide &amp; tips</span>
                  </button>
                )}
              </div>
            ) : (
              keyframes.map((kf) => {
                const accent = getKeyframeAccentColor(kf);
                const isSelected = selectedKeyframeId === kf.id;
                const isAtPlayhead = Math.abs(currentTime - kf.time) <= 0.05;
                const isExpanded = isSelected || isAtPlayhead;
                const thumbUrl = thumbnails[kf.id];

                if (!isExpanded) {
                  const rawSummary =
                    kf.note.trim() ||
                    (kf.shapes.length === 1
                      ? getShapeDisplayName(kf.shapes[0])
                      : `${kf.shapes.length} shapes`);
                  const summaryText =
                    canonicalizeRuleToken(rawSummary) ===
                    canonicalizeRuleToken(kf.label)
                      ? ""
                      : rawSummary;

                  return (
                    <div
                      key={kf.id}
                      onClick={() => {
                        setSelectedKeyframeId(kf.id);
                        seekToTime(kf.time, false);
                      }}
                      className="px-3.5 py-2 flex items-center gap-2.5 hover:bg-zinc-900/60 transition-colors cursor-pointer"
                    >
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={kf.label}
                          className="w-11 h-7 rounded-md object-cover border border-zinc-800 shrink-0 bg-black"
                        />
                      ) : (
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: accent }}
                        />
                      )}
                      <span className="text-xs font-semibold uppercase tracking-wide text-zinc-100 shrink-0">
                        {kf.label}
                      </span>
                      <span className="text-xs text-zinc-400 truncate min-w-0 flex-1">
                        {summaryText}
                      </span>
                      {(kf.masks?.length ?? 0) > 0 && (
                        <span
                          title={`${kf.masks?.length} eraser mask(s)`}
                          className="inline-flex items-center text-zinc-400 shrink-0"
                        >
                          <Eraser size={12} />
                        </span>
                      )}
                      <span className="text-xs font-mono tabular-nums text-zinc-500 shrink-0">
                        {kf.time.toFixed(2)}
                      </span>
                      <button
                        type="button"
                        title="Delete checkpoint"
                        aria-label="Delete checkpoint"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteKeyframe(kf.id);
                        }}
                        className="w-8 h-8 inline-flex items-center justify-center rounded-md text-zinc-500 hover:text-red-400 hover:bg-zinc-800 cursor-pointer shrink-0 -mr-1.5"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  );
                }

                return renderExpandedCheckpointCard(kf);
              })
            )}
          </div>
        </div>
      </aside>
    );
  },
);
