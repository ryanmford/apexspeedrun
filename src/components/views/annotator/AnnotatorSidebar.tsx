import React from "react";
import {
  Crosshair,
  Eraser,
  Eye,
  EyeOff,
  Image as ImageIcon,
  RotateCcw,
  Timer,
  Trash2,
  X,
} from "lucide-react";
import { cn } from "../../../lib/asr-utils";
import {
  type AnnotatorKeyframe,
  type AnnotatorToolId,
  type Point2D,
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
  toggleRuleCaptionChip,
} from "../../../lib/annotator-utils";
import { ASRDecimalInput } from "./ASRDecimalInput";
import type { AnnotatorDrawingState } from "./AnnotatorStageToolbar";

export interface AnnotatorSidebarProps {
  isDark: boolean;
  panelCls: string;
  subtleTextCls: string;
  videoSrc: string | null;
  currentTime: number;
  duration: number;
  nearbyKeyframe: AnnotatorKeyframe | undefined;
  drawingState: AnnotatorDrawingState;
  setDrawingState: React.Dispatch<React.SetStateAction<AnnotatorDrawingState>>;
  activeToolPreset: ToolPreset;
  startTool: (toolId: AnnotatorToolId, targetKfId?: string) => void;
  eraserActive: boolean;
  setEraserActive: React.Dispatch<React.SetStateAction<boolean>>;
  setDraftMaskPolyPoints: React.Dispatch<React.SetStateAction<Point2D[]>>;
  startEraser: (kfId?: string) => void;
  defaultFreezeDuration: number;
  applyDefaultFreezeToAll: (val: number) => void;
  showHudOverlay: boolean;
  setShowHudOverlay: React.Dispatch<React.SetStateAction<boolean>>;
  showLiveTimer: boolean;
  setShowLiveTimer: React.Dispatch<React.SetStateAction<boolean>>;
  isPortraitVideo: boolean;
  verticalSafeHud: boolean;
  setVerticalSafeHud: React.Dispatch<React.SetStateAction<boolean>>;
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
  qa: RulesQaSummary;
}

export const AnnotatorSidebar = React.memo(
  ({
    isDark,
    panelCls,
    subtleTextCls,
    videoSrc,
    currentTime,
    duration,
    nearbyKeyframe,
    drawingState,
    setDrawingState,
    activeToolPreset,
    startTool,
    eraserActive,
    setEraserActive,
    setDraftMaskPolyPoints,
    startEraser,
    defaultFreezeDuration,
    applyDefaultFreezeToAll,
    showHudOverlay,
    setShowHudOverlay,
    showLiveTimer,
    setShowLiveTimer,
    isPortraitVideo,
    verticalSafeHud,
    setVerticalSafeHud,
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
    qa,
  }: AnnotatorSidebarProps) => {
    const getActiveChipStyle = (cap: string): string => {
      const accent = getRuleTokenAccentColor(cap);
      if (accent === "#facc15") {
        return "bg-yellow-400 text-zinc-950 border-yellow-300 font-bold";
      }
      if (accent === "#22c55e") {
        return "bg-emerald-500 text-zinc-950 border-emerald-400 font-bold";
      }
      if (accent === "#ef4444") {
        return "bg-red-500 text-white border-red-400 font-bold";
      }
      return "bg-white text-zinc-950 border-white font-bold";
    };

    return (
      <div
        className={cn(
          "w-full lg:w-[400px] xl:w-[420px] shrink-0 flex flex-col min-h-0 border-t lg:border-t-0",
          panelCls,
        )}
      >
        {/* Tool Palette — 2-Column Spatial Pairing: [TIME START | TIME STOP], [ON YOUR LEFT | ON YOUR RIGHT], [ARROW | NO-GO] */}
        <div
          className={cn(
            "p-4 flex flex-col gap-3 shrink-0 border-b",
            isDark ? "border-zinc-800" : "border-zinc-200",
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold tracking-wide">
              {nearbyKeyframe
                ? `Add to ${nearbyKeyframe.label}`
                : "New Checkpoint"}
            </h2>
            <span
              className={cn(
                "text-xs font-mono tabular-nums",
                nearbyKeyframe ? "text-emerald-400 font-semibold" : subtleTextCls,
              )}
            >
              {nearbyKeyframe
                ? `Same frame · ${nearbyKeyframe.time.toFixed(2)}s`
                : `at ${currentTime.toFixed(2)}s`}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {TOOL_ORDER.map((toolId) => {
              const preset = TOOL_PRESETS[toolId];
              const isActive =
                drawingState.active && drawingState.toolId === toolId;
              return (
                <button
                  key={toolId}
                  type="button"
                  disabled={!videoSrc}
                  onClick={() => startTool(toolId)}
                  title={`${preset.fullLabel} (Key ${preset.hotkey})`}
                  className={cn(
                    "px-2.5 min-h-[42px] rounded-lg border text-xs font-bold tracking-tight transition-colors flex items-center gap-2 whitespace-nowrap disabled:opacity-40 cursor-pointer relative",
                    isActive
                      ? isDark
                        ? "bg-zinc-800 border-white text-white"
                        : "bg-zinc-900 border-zinc-900 text-white"
                      : isDark
                        ? "bg-zinc-900/70 border-zinc-800 text-zinc-200 hover:border-zinc-600"
                        : "bg-zinc-50 border-zinc-200 text-zinc-800 hover:border-zinc-400",
                  )}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0 border border-black/30"
                    style={{ backgroundColor: preset.color }}
                  />
                  <span className="truncate">{preset.shortLabel}</span>
                  <span className="text-[10px] font-mono opacity-45 ml-auto shrink-0">
                    {preset.hotkey}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Non-destructive Occlusion Eraser Trigger */}
          <button
            type="button"
            disabled={
              !videoSrc ||
              !nearbyKeyframe ||
              nearbyKeyframe.shapes.length === 0
            }
            onClick={() => {
              if (eraserActive) {
                setEraserActive(false);
                setDraftMaskPolyPoints([]);
              } else {
                startEraser();
              }
            }}
            title="Mask behind an athlete's body with Brush or Polygon cutout. Hold Alt to restore. (Key E)"
            className={cn(
              "w-full px-3 min-h-[38px] rounded-lg border text-xs font-semibold transition-colors flex items-center justify-between gap-2 disabled:opacity-40 cursor-pointer",
              eraserActive
                ? "bg-amber-400 text-zinc-950 border-amber-300 font-bold"
                : isDark
                  ? "bg-zinc-900/70 border-zinc-800 text-zinc-200 hover:border-zinc-600"
                  : "bg-zinc-50 border-zinc-200 text-zinc-800 hover:border-zinc-400",
            )}
          >
            <span className="inline-flex items-center gap-2">
              <Eraser size={14} />
              <span>
                {eraserActive
                  ? "Masking Behind Body (Click Done or Esc)"
                  : "Mask Behind Body"}
              </span>
            </span>
            <span className="text-[11px] font-mono opacity-60">E</span>
          </button>

          {drawingState.active ? (
            <p className={cn("text-xs leading-snug", subtleTextCls)}>
              {activeToolPreset.hint}
            </p>
          ) : eraserActive ? (
            <p className={cn("text-xs leading-snug", subtleTextCls)}>
              Brush or switch to Poly cutout (M) for sharp wall/limb edges.
              Scroll wheel resizes brush. Hold Alt to restore erased pixels.
            </p>
          ) : (
            <div className="flex flex-col gap-2 pt-0.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs">
                  <span className={subtleTextCls}>Stroke</span>
                  <input
                    type="range"
                    min={2}
                    max={8}
                    value={drawingState.strokeScale}
                    onChange={(e) =>
                      setDrawingState((prev) => ({
                        ...prev,
                        strokeScale: parseInt(e.target.value, 10),
                      }))
                    }
                    className="w-16 accent-emerald-500 text-base"
                  />
                  <span className="font-mono tabular-nums w-3">
                    {drawingState.strokeScale}
                  </span>
                </label>

                <label className="flex items-center gap-1.5 text-xs">
                  <span className={subtleTextCls}>Freeze</span>
                  <select
                    aria-label="Default freeze duration"
                    value={defaultFreezeDuration}
                    onChange={(e) =>
                      applyDefaultFreezeToAll(parseFloat(e.target.value))
                    }
                    className={cn(
                      "min-h-[34px] px-2 rounded-md border text-base font-mono cursor-pointer",
                      isDark
                        ? "bg-zinc-900 border-zinc-800 text-zinc-200"
                        : "bg-white border-zinc-300 text-zinc-800",
                    )}
                    title="Set freeze duration for all checkpoints (default 0.66s)"
                  >
                    <option value={0.5}>0.50s</option>
                    <option value={0.66}>0.66s</option>
                    <option value={0.85}>0.85s</option>
                    <option value={1.0}>1.00s</option>
                    <option value={1.25}>1.25s</option>
                    <option value={1.5}>1.50s</option>
                  </select>
                </label>
              </div>

              {/* Compact Studio Overlay Toggles */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowHudOverlay((v) => !v)}
                  title="Show checkpoint HUD banner & progress rail"
                  className={cn(
                    "inline-flex items-center gap-1 px-2 min-h-[30px] rounded-md border text-xs font-medium cursor-pointer whitespace-nowrap",
                    showHudOverlay
                      ? isDark
                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                        : "border-emerald-600/30 bg-emerald-50 text-emerald-800"
                      : isDark
                        ? "border-zinc-800 text-zinc-400"
                        : "border-zinc-200 text-zinc-500",
                  )}
                >
                  {showHudOverlay ? <Eye size={12} /> : <EyeOff size={12} />}
                  <span>HUD</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowLiveTimer((v) => !v)}
                  title="Burn in live running split clock from TIME START to TIME STOP"
                  className={cn(
                    "inline-flex items-center gap-1 px-2 min-h-[30px] rounded-md border text-xs font-medium cursor-pointer whitespace-nowrap",
                    showLiveTimer
                      ? isDark
                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                        : "border-emerald-600/30 bg-emerald-50 text-emerald-800"
                      : isDark
                        ? "border-zinc-800 text-zinc-400"
                        : "border-zinc-200 text-zinc-500",
                  )}
                >
                  <Timer size={12} />
                  <span>Run Clock</span>
                </button>

                {isPortraitVideo && (
                  <button
                    type="button"
                    onClick={() => setVerticalSafeHud((v) => !v)}
                    title="Lift HUD into 9:16 Reels / TikTok / Shorts safe zone"
                    className={cn(
                      "inline-flex items-center gap-1 px-2 min-h-[30px] rounded-md border text-xs font-medium cursor-pointer whitespace-nowrap",
                      verticalSafeHud
                        ? isDark
                          ? "border-sky-500/40 bg-sky-500/10 text-sky-300"
                          : "border-sky-600/30 bg-sky-50 text-sky-800"
                        : isDark
                          ? "border-zinc-800 text-zinc-400"
                          : "border-zinc-200 text-zinc-500",
                    )}
                  >
                    <span>9:16 Safe</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Freeze Frames List with Visual Thumbnails */}
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <div
            className={cn(
              "px-4 py-2.5 border-b flex items-center justify-between shrink-0",
              isDark ? "border-zinc-800" : "border-zinc-200",
            )}
          >
            <span className="text-xs font-bold">
              Freeze Frames ({keyframes.length})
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
                  "inline-flex items-center gap-1 text-xs cursor-pointer font-medium",
                  confirmClearAll
                    ? "text-red-400 font-bold"
                    : cn(subtleTextCls, "hover:text-red-400"),
                )}
              >
                <RotateCcw size={12} />{" "}
                {confirmClearAll ? "Confirm Clear?" : "Clear All"}
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-zinc-800/40">
            {keyframes.length === 0 ? (
              <div className={cn("p-5 space-y-3 text-left", subtleTextCls)}>
                <p className="text-xs font-bold text-zinc-200">
                  Quick Workflow
                </p>
                <ol className="text-xs space-y-2 leading-relaxed list-decimal list-inside">
                  <li>
                    <strong className="text-zinc-200">Scrub &amp; Draw:</strong>{" "}
                    Pause on a touch or checkpoint and click{" "}
                    <span className="font-mono">1–6</span> above.
                  </li>
                  <li>
                    <strong className="text-zinc-200">Gate Checkpoints:</strong>{" "}
                    Draw <span className="text-yellow-300">ON YOUR LEFT</span>{" "}
                    and <span className="text-red-400">ON YOUR RIGHT</span> on
                    the same frame to show both labels together.
                  </li>
                  <li>
                    <strong className="text-zinc-200">
                      Auto-Trim &amp; Export:
                    </strong>{" "}
                    Click <span className="font-mono">Auto-Trim ±2s</span> on
                    the timeline, then export your MP4.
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
                      className={cn(
                        "px-3.5 py-2 flex items-center gap-2.5 transition-colors cursor-pointer",
                        isDark ? "hover:bg-zinc-900/50" : "hover:bg-zinc-50",
                      )}
                    >
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={kf.label}
                          className="w-11 h-7 rounded object-cover border border-white/10 shrink-0 bg-black"
                        />
                      ) : (
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: accent }}
                        />
                      )}
                      <span className="text-xs font-bold uppercase tracking-wide shrink-0">
                        {kf.label}
                      </span>
                      <span
                        className={cn(
                          "text-xs truncate min-w-0 flex-1",
                          subtleTextCls,
                        )}
                      >
                        {summaryText}
                      </span>
                      {(kf.masks?.length ?? 0) > 0 && (
                        <span
                          title={`${kf.masks?.length} occlusion mask(s)`}
                          className="inline-flex items-center text-amber-400 shrink-0"
                        >
                          <Eraser size={11} />
                        </span>
                      )}
                      <span
                        className={cn(
                          "text-xs font-mono tabular-nums shrink-0",
                          subtleTextCls,
                        )}
                      >
                        {kf.time.toFixed(2)}s
                      </span>
                      <button
                        type="button"
                        title="Delete freeze frame"
                        aria-label="Delete freeze frame"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteKeyframe(kf.id);
                        }}
                        className="p-1 rounded text-zinc-500 hover:text-red-400 hover:bg-red-500/10 cursor-pointer shrink-0"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  );
                }

                return (
                  <div
                    key={kf.id}
                    onClick={() => {
                      setSelectedKeyframeId(kf.id);
                      seekToTime(kf.time, true);
                    }}
                    className={cn(
                      "p-3.5 flex flex-col gap-2.5 transition-colors cursor-pointer",
                      isDark ? "bg-zinc-900/90" : "bg-zinc-100/90",
                    )}
                  >
                    {/* Row 1: Thumb + Badge + Label + Quick Actions */}
                    <div className="flex items-center gap-2">
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={kf.label}
                          className="w-12 h-8 rounded object-cover border border-white/15 shrink-0 bg-black"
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
                        onChange={(e) =>
                          updateKeyframe(kf.id, { label: e.target.value })
                        }
                        className={cn(
                          "w-32 px-2 py-1 rounded border text-base font-bold uppercase tracking-wide outline-none",
                          isDark
                            ? "bg-zinc-950 border-zinc-800 text-white focus:border-zinc-500"
                            : "bg-white border-zinc-300 text-zinc-900 focus:border-zinc-600",
                        )}
                      />
                      <span
                        className={cn(
                          "text-xs font-mono tabular-nums ml-auto",
                          subtleTextCls,
                        )}
                      >
                        {kf.time.toFixed(2)}s
                      </span>

                      <button
                        type="button"
                        title="Export this frame as PNG"
                        aria-label="Export frame PNG"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleExportSingleStill(kf);
                        }}
                        className={cn(
                          "p-1.5 rounded hover:bg-current/10 cursor-pointer",
                          subtleTextCls,
                        )}
                      >
                        <ImageIcon size={14} />
                      </button>
                      <button
                        type="button"
                        title="Delete freeze frame"
                        aria-label="Delete freeze frame"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteKeyframe(kf.id);
                        }}
                        className="p-1.5 rounded text-red-500/75 hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>

                    {/* Row 2: Rule Caption Input + Multi-Select Chips (supports Gate ON YOUR LEFT + ON YOUR RIGHT simultaneously) */}
                    <div
                      className="flex flex-col gap-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="text"
                        value={kf.note}
                        maxLength={60}
                        placeholder="Rule label (e.g. ON YOUR LEFT · ON YOUR RIGHT)"
                        aria-label="Checkpoint rule caption"
                        onChange={(e) =>
                          updateKeyframe(kf.id, { note: e.target.value })
                        }
                        className={cn(
                          "w-full px-2.5 py-1.5 rounded border text-base outline-none",
                          isDark
                            ? "bg-zinc-950 border-zinc-800 text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-500"
                            : "bg-white border-zinc-300 text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-600",
                        )}
                      />
                      <div className="flex flex-wrap gap-1">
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
                              title="Click to toggle label (combine ON YOUR LEFT + ON YOUR RIGHT for gates)"
                              className={cn(
                                "px-2 py-0.5 rounded border text-[11px] font-medium transition-colors cursor-pointer",
                                isChipActive
                                  ? getActiveChipStyle(cap)
                                  : isDark
                                    ? "border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-600"
                                    : "border-zinc-300 text-zinc-600 hover:text-zinc-900",
                              )}
                            >
                              {cap}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Row 3: Timing (±1F Slip & Playhead) + Freeze Duration */}
                    <div
                      className="grid grid-cols-2 gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className={subtleTextCls}>Frame (s)</span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => slipKeyframeFrames(kf.id, -1)}
                              title="Slip freeze frame earlier by 1 frame (,)"
                              className="px-1.5 py-0.5 rounded border border-zinc-700 hover:border-zinc-500 text-[11px] font-mono cursor-pointer"
                            >
                              -1F
                            </button>
                            <button
                              type="button"
                              onClick={() => slipKeyframeFrames(kf.id, 1)}
                              title="Slip freeze frame later by 1 frame (.)"
                              className="px-1.5 py-0.5 rounded border border-zinc-700 hover:border-zinc-500 text-[11px] font-mono cursor-pointer"
                            >
                              +1F
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                pushHistory();
                                updateKeyframe(
                                  kf.id,
                                  { time: Number(currentTime.toFixed(4)) },
                                  true,
                                );
                              }}
                              title="Move freeze frame to current playhead"
                              className="inline-flex items-center text-orange-400 hover:text-orange-300 cursor-pointer p-0.5"
                            >
                              <Crosshair size={12} />
                            </button>
                          </div>
                        </div>
                        <ASRDecimalInput
                          ariaLabel="Keyframe time in seconds"
                          value={kf.time}
                          min={0}
                          max={duration || undefined}
                          onChange={(val) =>
                            updateKeyframe(kf.id, { time: val }, true)
                          }
                          className={cn(
                            "w-full px-2 py-1 rounded border outline-none",
                            isDark
                              ? "bg-zinc-950 border-zinc-800 text-zinc-100 focus:border-zinc-500"
                              : "bg-white border-zinc-300 text-zinc-900 focus:border-zinc-600",
                          )}
                        />
                      </div>

                      <div className="flex flex-col gap-1">
                        <span className={cn("text-xs", subtleTextCls)}>
                          Freeze (s)
                        </span>
                        <ASRDecimalInput
                          ariaLabel="Freeze duration in seconds"
                          value={kf.freezeDuration}
                          min={0}
                          max={10}
                          onChange={(val) =>
                            updateKeyframe(kf.id, { freezeDuration: val })
                          }
                          className={cn(
                            "w-full px-2 py-1 rounded border outline-none",
                            isDark
                              ? "bg-zinc-950 border-zinc-800 text-zinc-100 focus:border-zinc-500"
                              : "bg-white border-zinc-300 text-zinc-900 focus:border-zinc-600",
                          )}
                        />
                      </div>
                    </div>

                    {/* Row 4: Attached Shapes (click pill to select on canvas & edit in bottom stage bar) */}
                    <div
                      className="flex flex-wrap items-center gap-1.5 pt-0.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {kf.shapes.map((sh) => {
                        const isCanvasSelected = selectedShapeId === sh.id;
                        const displayName = getShapeDisplayName(sh);
                        return (
                          <div
                            key={sh.id}
                            className={cn(
                              "inline-flex items-center gap-1.5 px-2 py-1 rounded border text-xs transition-colors",
                              isCanvasSelected
                                ? isDark
                                  ? "bg-zinc-800 border-white text-white font-semibold"
                                  : "bg-zinc-200 border-zinc-900 text-zinc-900 font-semibold"
                                : isDark
                                  ? "bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-600"
                                  : "bg-white border-zinc-200 text-zinc-700 hover:border-zinc-400",
                            )}
                          >
                            <button
                              type="button"
                              title="Select on canvas to edit color, stroke, or flip L/R"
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
                                className="w-3 h-3 rounded-sm shrink-0 border border-black/40"
                                style={{ backgroundColor: sh.color }}
                              />
                              <span>{displayName}</span>
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove ${displayName}`}
                              onClick={() => deleteShape(kf.id, sh.id)}
                              className="text-zinc-500 hover:text-red-400 cursor-pointer ml-0.5"
                            >
                              <X size={12} />
                            </button>
                          </div>
                        );
                      })}

                      {(kf.masks?.length ?? 0) > 0 && (
                        <div
                          className={cn(
                            "inline-flex items-center gap-1.5 px-2 py-1 rounded border text-xs",
                            isDark
                              ? "bg-amber-500/10 border-amber-500/30 text-amber-300"
                              : "bg-amber-50 border-amber-300 text-amber-900",
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => startEraser(kf.id)}
                            className="inline-flex items-center gap-1 cursor-pointer"
                            title="Continue masking on this frame"
                          >
                            <Eraser size={11} />
                            <span>Mask ({kf.masks?.length})</span>
                          </button>
                          <button
                            type="button"
                            aria-label="Clear all occlusion masks on this frame"
                            onClick={() => clearKeyframeMasks(kf.id)}
                            className="opacity-70 hover:opacity-100 hover:text-red-400 cursor-pointer"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Pre-Flight QA Strip (Unified Naming: Time Start / Time Stop / CP) */}
        <div
          className={cn(
            "px-4 py-3 border-t shrink-0 flex flex-wrap items-center justify-between gap-2 text-xs",
            isDark
              ? "border-zinc-800 bg-zinc-950"
              : "border-zinc-200 bg-zinc-50",
          )}
        >
          <div className="flex flex-wrap items-center gap-3 font-medium">
            <span
              className={qa.hasStartBlock ? "text-emerald-500" : subtleTextCls}
            >
              {qa.hasStartBlock ? "✓" : "○"} Time Start
            </span>
            <span
              className={qa.hasStopBlock ? "text-emerald-500" : subtleTextCls}
            >
              {qa.hasStopBlock ? "✓" : "○"} Time Stop
            </span>
            <span
              className={cn(
                "font-mono tabular-nums",
                qa.checkpointMismatch
                  ? "text-amber-500 font-bold"
                  : subtleTextCls,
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
              <span className="text-amber-500">
                {qa.outsideTrimCount} outside trim
              </span>
            )}
            {qa.shortFreezes.length > 0 && (
              <span className="text-amber-500">
                {qa.shortFreezes.length} freeze &lt;0.30s
              </span>
            )}
          </div>
          <span className={cn("font-mono tabular-nums", subtleTextCls)}>
            Out {qa.outputDurationSec.toFixed(2)}s
          </span>
        </div>
      </div>
    );
  },
);
