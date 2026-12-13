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

export const AnnotatorSidebar = React.memo(
  ({
    videoSrc,
    currentTime,
    duration,
    nearbyKeyframe,
    drawingState,
    activeToolPreset,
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

    const nextStepPrompt = !qa.hasStartBlock
      ? "Pause on first contact and pick TIME START (1)."
      : !qa.hasStopBlock && qa.checkpointCount === 0
        ? "Mark checkpoints (3, 4, 7, 8), then TIME STOP (2)."
        : !qa.hasStopBlock
          ? "Pause on final contact and pick TIME STOP (2)."
          : null;

    return (
      <aside className="w-full lg:w-[390px] xl:w-[410px] shrink-0 flex flex-col min-h-0 border-t lg:border-t-0 border-zinc-800 bg-zinc-950 text-zinc-100">
        {/* Tool Palette — 2-Column Spatial Pairing */}
        <div className="p-3.5 flex flex-col gap-2.5 shrink-0 border-b border-zinc-800">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-zinc-200">
              {nearbyKeyframe
                ? `Add to ${nearbyKeyframe.label}`
                : "Add checkpoint"}
            </h2>
            <span
              className={cn(
                "text-xs font-mono tabular-nums",
                nearbyKeyframe ? "text-zinc-200 font-medium" : "text-zinc-500",
              )}
            >
              {nearbyKeyframe
                ? `Same pause · ${nearbyKeyframe.time.toFixed(2)}`
                : `New pause · ${currentTime.toFixed(2)}`}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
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
                    "px-2.5 h-10 rounded-lg border text-xs font-semibold tracking-tight transition-colors flex items-center gap-2 whitespace-nowrap disabled:opacity-35 cursor-pointer",
                    isActive
                      ? "bg-zinc-800 border-white text-white"
                      : isSuggestedNext
                        ? "bg-zinc-900 border-zinc-500 text-white hover:border-zinc-300"
                        : "bg-zinc-900/80 border-zinc-800 text-zinc-200 hover:border-zinc-600 hover:text-white",
                  )}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0 border border-black/40"
                    style={{ backgroundColor: preset.color }}
                  />
                  <span className="truncate">{preset.shortLabel}</span>
                  <span className="text-xs font-mono text-zinc-500 ml-auto shrink-0">
                    {preset.hotkey}
                  </span>
                </button>
              );
            })}
          </div>

          {drawingState.active ? (
            <p className="text-xs leading-snug text-zinc-400">
              {activeToolPreset.hint}
            </p>
          ) : eraserActive ? (
            <p className="text-xs leading-snug text-zinc-400">
              Paint over the runner&apos;s body with Eraser, or switch to Cutout
              (M). Hold Alt to restore.
            </p>
          ) : nextStepPrompt ? (
            <p className="text-xs leading-snug text-zinc-400">
              {nextStepPrompt}
            </p>
          ) : null}
        </div>

        {/* Checkpoints List */}
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <div className="px-3.5 py-2 border-b border-zinc-800 flex items-center justify-between shrink-0">
            <span className="text-xs font-semibold text-zinc-200">
              Checkpoints ({keyframes.length})
            </span>
            {keyframes.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (!confirmClearAll) {
                    setConfirmClearAll(true);
                    return;
                  }
                  onClearAllConfirmed();
                }}
                className={cn(
                  "inline-flex items-center gap-1 text-xs cursor-pointer font-medium transition-colors",
                  confirmClearAll
                    ? "text-red-400 font-semibold"
                    : "text-zinc-500 hover:text-zinc-200",
                )}
              >
                <RotateCcw size={12} />
                <span>{confirmClearAll ? "Confirm clear?" : "Clear all"}</span>
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-zinc-800/70">
            {keyframes.length === 0 ? (
              <div className="p-4 space-y-2.5 text-left text-zinc-400">
                <p className="text-xs font-semibold text-zinc-200">
                  3-step workflow
                </p>
                <ol className="text-xs space-y-2 leading-relaxed list-decimal list-inside">
                  <li>
                    <span className="font-semibold text-zinc-200">
                      TIME START:
                    </span>{" "}
                    Pause on first contact, press{" "}
                    <span className="font-mono text-zinc-200">1</span>, and
                    click 4 corners (or drag a box).
                  </li>
                  <li>
                    <span className="font-semibold text-zinc-200">
                      Checkpoints:
                    </span>{" "}
                    Draw <span className="text-zinc-200">ON YOUR LEFT</span> (
                    <span className="font-mono">3</span>),{" "}
                    <span className="text-zinc-200">ON YOUR RIGHT</span> (
                    <span className="font-mono">4</span>),{" "}
                    <span className="text-zinc-200">GO OVER</span> (
                    <span className="font-mono">7</span>), or{" "}
                    <span className="text-zinc-200">GO UNDER</span> (
                    <span className="font-mono">8</span>). Combine on one pause
                    for gates.
                  </li>
                  <li>
                    <span className="font-semibold text-zinc-200">
                      TIME STOP:
                    </span>{" "}
                    Mark final contact (<span className="font-mono">2</span>),
                    then hit Export.
                  </li>
                </ol>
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
                        seekToTime(kf.time, true);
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
                        className="p-1 rounded-md text-zinc-500 hover:text-red-400 hover:bg-zinc-800 cursor-pointer shrink-0"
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
                      seekToTime(kf.time, true);
                    }}
                    className="p-3 flex flex-col gap-2 bg-zinc-900/75 transition-colors cursor-pointer"
                  >
                    {/* Row 1: Thumbnail + Badge + Optional Note Toggle + PNG + Delete */}
                    <div className="flex items-center gap-2">
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={kf.label}
                          className="w-12 h-8 rounded-md object-cover border border-zinc-700 shrink-0 bg-black"
                        />
                      ) : (
                        <span
                          className="w-3 h-3 rounded-sm shrink-0"
                          style={{ backgroundColor: accent }}
                        />
                      )}

                      <input
                        type="text"
                        value={kf.label}
                        maxLength={20}
                        aria-label="Checkpoint badge label"
                        onClick={(e) => e.stopPropagation()}
                        onFocus={() => pushHistory()}
                        onChange={(e) =>
                          updateKeyframe(kf.id, { label: e.target.value })
                        }
                        className="w-32 h-8 px-2 rounded-lg border border-zinc-800 bg-zinc-950 text-base font-semibold uppercase tracking-wide text-zinc-100 focus:border-zinc-500 outline-none"
                      />

                      <div className="flex items-center gap-1 ml-auto">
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
                            className="inline-flex items-center gap-0.5 px-2 h-8 rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white hover:border-zinc-600 text-xs font-medium cursor-pointer"
                          >
                            <Plus size={12} />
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
                          className="w-8 h-8 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 inline-flex items-center justify-center cursor-pointer"
                        >
                          <ImageIcon size={14} />
                        </button>
                        <button
                          type="button"
                          title="Delete checkpoint"
                          aria-label="Delete checkpoint"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteKeyframe(kf.id);
                          }}
                          className="w-8 h-8 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-zinc-800 inline-flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    {/* Mid-Course CP Rule Chips (hidden on pure TIME START / TIME STOP blocks) */}
                    {!isStartOrStop && (
                      <div
                        className="flex flex-wrap gap-1"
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
                              title="Toggle rule label (combine ON YOUR LEFT + ON YOUR RIGHT for gates)"
                              className={cn(
                                "px-2 h-7 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5",
                                isChipActive
                                  ? getActiveChipBorderStyle(cap)
                                  : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200 hover:border-zinc-600",
                              )}
                            >
                              <span
                                className={cn(
                                  "w-1 h-3 rounded-full shrink-0 transition-opacity",
                                  getChipAccentBarClass(cap),
                                  isChipActive ? "opacity-100" : "opacity-45",
                                )}
                              />
                              <span>{cap}</span>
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

                    {/* Compact 1-Line Time & Pause Duration Bar */}
                    <div
                      className="flex flex-wrap items-center justify-between gap-1.5 select-none"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs text-zinc-500">Time</span>
                        <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-950 overflow-hidden h-8">
                          <button
                            type="button"
                            aria-label="Nudge checkpoint 1 frame earlier"
                            title="Nudge 1 frame earlier — hold to scrub (,)"
                            onPointerDown={(e) => startHoldSlip(kf.id, -1, e)}
                            onPointerUp={stopHoldSlip}
                            onPointerLeave={stopHoldSlip}
                            onPointerCancel={stopHoldSlip}
                            onClick={() => handleSlipClickFallback(kf.id, -1)}
                            className="px-2 h-full text-zinc-400 hover:text-white hover:bg-zinc-800 inline-flex items-center justify-center cursor-pointer"
                          >
                            <ChevronLeft size={13} />
                          </button>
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
                            className="w-[66px] h-full px-1.5 border-x border-zinc-800 bg-zinc-950 text-zinc-100 text-center outline-none"
                          />
                          <button
                            type="button"
                            aria-label="Nudge checkpoint 1 frame later"
                            title="Nudge 1 frame later — hold to scrub (.)"
                            onPointerDown={(e) => startHoldSlip(kf.id, 1, e)}
                            onPointerUp={stopHoldSlip}
                            onPointerLeave={stopHoldSlip}
                            onPointerCancel={stopHoldSlip}
                            onClick={() => handleSlipClickFallback(kf.id, 1)}
                            className="px-2 h-full text-zinc-400 hover:text-white hover:bg-zinc-800 inline-flex items-center justify-center cursor-pointer"
                          >
                            <ChevronRight size={13} />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="text-xs text-zinc-500">Pause</span>
                        <ASRDecimalInput
                          ariaLabel="Pause duration in seconds"
                          value={kf.freezeDuration}
                          min={0}
                          max={10}
                          onBeforeCommit={pushHistory}
                          onChange={(val) =>
                            updateKeyframe(kf.id, { freezeDuration: val })
                          }
                          className="w-[58px] h-8 px-1.5 rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-100 text-center outline-none"
                        />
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

        {/* Pre-Flight QA + Single Preview Full Edit Footer (Export lives solely in top-right header) */}
        <div className="px-3.5 py-3 border-t border-zinc-800 bg-zinc-950 shrink-0 flex flex-col gap-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2.5 font-medium">
              <span
                className={
                  qa.hasStartBlock ? "text-zinc-100" : "text-zinc-500"
                }
              >
                {qa.hasStartBlock ? "✓" : "○"} TIME START
              </span>
              <span
                className={qa.hasStopBlock ? "text-zinc-100" : "text-zinc-500"}
              >
                {qa.hasStopBlock ? "✓" : "○"} TIME STOP
              </span>
              <span
                className={cn(
                  "font-mono tabular-nums",
                  qa.checkpointMismatch
                    ? "text-amber-300 font-semibold"
                    : "text-zinc-400",
                )}
                title={
                  qa.expectedCheckpoints
                    ? `Course database lists ${qa.expectedCheckpoints} checkpoints`
                    : undefined
                }
              >
                {qa.expectedCheckpoints
                  ? `${qa.checkpointCount}/${qa.expectedCheckpoints} CP`
                  : `${qa.checkpointCount} CP`}
              </span>
              {qa.outsideTrimCount > 0 && (
                <span className="text-amber-300">
                  {qa.outsideTrimCount} outside trim
                </span>
              )}
              {qa.shortFreezes.length > 0 && (
                <span className="text-amber-300">
                  {qa.shortFreezes.length} pause &lt;0.30
                </span>
              )}
            </div>
            <span className="font-mono tabular-nums text-zinc-400">
              Length {qa.outputDurationSec.toFixed(2)}
            </span>
          </div>

          {keyframes.length > 0 && (
            <button
              type="button"
              onClick={onPlayFullPreview}
              title="Preview full edit with checkpoint pauses"
              className="w-full h-9 px-3 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-100 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Play size={12} />
              <span>Preview</span>
            </button>
          )}
        </div>
      </aside>
    );
  },
);
