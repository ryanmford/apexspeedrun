import React, { useCallback, useEffect, useRef, useState } from "react";
import {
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
  getRuleTokenAccentColor,
  getShapeDisplayName,
  hasRuleCaptionToken,
  splitRuleCaptionTokens,
  toggleRuleCaptionChip,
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
  qa: RulesQaSummary;
}

const COMPACT_TOOL_LABELS: Record<AnnotatorToolId, string> = {
  "start-block": "START",
  "stop-block": "STOP",
  "laser-yellow": "LEFT",
  "laser-red": "RIGHT",
  arrow: "ARROW",
  "no-go": "NO-GO",
  "laser-orange": "OVER",
  "laser-blue": "UNDER",
};

const COMPACT_RULE_CHIP_LABELS: Record<string, string> = {
  "ON YOUR LEFT": "LEFT",
  "ON YOUR RIGHT": "RIGHT",
  "GO OVER": "OVER",
  "GO UNDER": "UNDER",
  "NO-GO": "NO-GO",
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
    qa,
  }: AnnotatorSidebarProps) => {
    const [openNoteIds, setOpenNoteIds] = useState<Record<string, boolean>>({});
    const [editingLabelId, setEditingLabelId] = useState<string | null>(null);
    const [editingTimeId, setEditingTimeId] = useState<string | null>(null);
    const [editingPauseId, setEditingPauseId] = useState<string | null>(null);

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

    const getActiveChipBorderStyle = (cap: string): string => {
      const accent = getRuleTokenAccentColor(cap);
      if (accent === "#facc15") {
        return "bg-zinc-950 text-white border-yellow-400 font-semibold";
      }
      if (accent === "#f97316") {
        return "bg-zinc-950 text-white border-orange-500 font-semibold";
      }
      if (accent === "#38bdf8") {
        return "bg-zinc-950 text-white border-sky-400 font-semibold";
      }
      if (accent === "#22c55e") {
        return "bg-zinc-950 text-white border-emerald-500 font-semibold";
      }
      if (accent === "#ef4444") {
        return "bg-zinc-950 text-white border-red-500 font-semibold";
      }
      return "bg-zinc-950 text-white border-white font-semibold";
    };

    const getChipAccentBarClass = (cap: string): string => {
      const accent = getRuleTokenAccentColor(cap);
      if (accent === "#facc15") return "bg-yellow-400";
      if (accent === "#f97316") return "bg-orange-500";
      if (accent === "#38bdf8") return "bg-sky-400";
      if (accent === "#22c55e") return "bg-emerald-500";
      if (accent === "#ef4444") return "bg-red-500";
      return "bg-white";
    };

    return (
      <aside className="w-full flex-1 lg:flex-none lg:w-[324px] xl:w-[344px] lg:shrink-0 flex flex-col min-h-0 overflow-hidden border-t lg:border-t-0 border-zinc-800 bg-zinc-950 text-zinc-100 pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)] lg:pl-0">
        {/* Compact 4×2 Rule Tool Palette (auto-hides on <lg mobile while drawing/erasing on stage) */}
        <div
          className={cn(
            "p-2 shrink-0 border-b border-zinc-800",
            (drawingState.active || eraserActive) && "hidden lg:block",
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
                    "px-1.5 h-8 rounded-lg border text-[11px] font-semibold tracking-tight transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-35 cursor-pointer min-w-0",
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

        {/* Checkpoints List + Inline Pre-Flight QA & Preview Header */}
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <div className="px-2.5 py-1.5 border-b border-zinc-800 flex items-center justify-between gap-1.5 shrink-0">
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

          <div className="flex-1 overflow-y-auto divide-y divide-zinc-800/70 pb-[max(0.75rem,calc(var(--safe-bottom)+0.5rem))] lg:pb-[max(0.625rem,var(--safe-bottom))]">
            {keyframes.length === 0 ? (
              <div className="px-3.5 py-3 text-left text-xs text-zinc-500 leading-relaxed">
                Pause on contact, then pick START, mid-course rules, and STOP.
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
                      (t) =>
                        !QUICK_RULE_CAPTIONS.includes(canonicalizeRuleToken(t)),
                    );
                const showNoteInput = Boolean(
                  openNoteIds[kf.id] || hasBespokeNote,
                );
                const showShapesRow =
                  kf.shapes.length > 1 || (kf.masks?.length ?? 0) > 0;

                return (
                  <div
                    key={kf.id}
                    onClick={() => {
                      setSelectedKeyframeId(kf.id);
                      seekToTime(kf.time, false);
                    }}
                    className="p-2.5 flex flex-col gap-1.5 bg-zinc-900/75 transition-colors cursor-pointer"
                  >
                    {/* Row 1: Thumbnail + Click-to-Rename Badge + Optional Note Toggle + PNG + Delete */}
                    <div className="flex items-center gap-1.5">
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
                          className="h-7 px-2 rounded-lg border border-zinc-800 bg-zinc-950 hover:border-zinc-600 text-xs font-semibold uppercase tracking-wide text-zinc-100 inline-flex items-center gap-1.5 truncate max-w-[140px] cursor-pointer"
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: accent }}
                          />
                          <span className="truncate">{kf.label}</span>
                        </button>
                      )}

                      <div className="flex items-center gap-0.5 ml-auto shrink-0">
                        {!showNoteInput && (
                          <button
                            type="button"
                            title="Add custom on-screen note"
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
                      </div>
                    </div>

                    {/* Mid-Course CP Rule Chips — Single-Line Compact Row */}
                    {!isStartOrStop && (
                      <div
                        className="flex items-center gap-1 overflow-x-auto no-scrollbar flex-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {QUICK_RULE_CAPTIONS.map((cap) => {
                          const isChipActive = hasRuleCaptionToken(
                            kf.note,
                            cap,
                          );
                          return (
                            <button
                              key={cap}
                              type="button"
                              onClick={() => {
                                pushHistory();
                                updateKeyframe(kf.id, {
                                  note: toggleRuleCaptionChip(kf.note, cap),
                                });
                              }}
                              title={`Toggle ${cap} (combine LEFT + RIGHT for gates)`}
                              className={cn(
                                "px-1.5 h-6 rounded-md border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1 shrink-0",
                                isChipActive
                                  ? getActiveChipBorderStyle(cap)
                                  : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200 hover:border-zinc-600",
                              )}
                            >
                              <span
                                className={cn(
                                  "w-1 h-2.5 rounded-full shrink-0 transition-opacity",
                                  getChipAccentBarClass(cap),
                                  isChipActive ? "opacity-100" : "opacity-45",
                                )}
                              />
                              <span>{COMPACT_RULE_CHIP_LABELS[cap] || cap}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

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
                        {!hasBespokeNote && (
                          <button
                            type="button"
                            aria-label="Hide custom note input"
                            onClick={() =>
                              setOpenNoteIds((prev) => ({
                                ...prev,
                                [kf.id]: false,
                              }))
                            }
                            className="w-8 h-8 rounded-lg border border-zinc-800 text-zinc-400 hover:text-white inline-flex items-center justify-center cursor-pointer"
                          >
                            <X size={13} />
                          </button>
                        )}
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
                                  setSelectedShapeId(
                                    isCanvasSelected ? null : sh.id,
                                  );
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
              })
            )}
          </div>
        </div>
      </aside>
    );
  },
);
