import React, { useMemo } from "react";
import { Minimize2, Upload } from "lucide-react";
import { cn } from "../../../lib/asr-utils";
import {
  COMPARE_LAYOUT_GROUPS,
  type CompareAspectPreset,
  type CompareLayoutId,
  clampCompareBorderPx,
  DEFAULT_COMPARE_BORDER_PX,
  findCompareLayoutMeta,
  getCompareLayoutsForCount,
  MAX_COMPARE_BORDER_PX,
  MIN_COMPARE_BORDER_PX,
} from "../../../lib/video-lab-export";

const ASPECT_PRESETS: readonly { id: CompareAspectPreset; label: string }[] = [
  { id: "9:16", label: "9:16" },
  { id: "16:9", label: "16:9" },
  { id: "1:1", label: "1:1" },
];

export interface CompareDividerSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Computes single-line interior seam segments inside a single outer perimeter
 * `[inset, inset, boxW - inset*2, boxH - inset*2]` so every grid choice renders
 * with 1 bold perimeter border and 1 clean divider line between adjacent frames.
 */
export function computeCompareDividerLines(
  boxW: number,
  boxH: number,
  count: 2 | 3 | 4,
  layoutId: CompareLayoutId,
  inset = 1,
): CompareDividerSegment[] {
  const left = inset;
  const right = Math.max(left + 1, boxW - inset);
  const top = inset;
  const bottom = Math.max(top + 1, boxH - inset);
  const w = right - left;
  const h = bottom - top;

  if (count === 2) {
    if (layoutId === "2-stack") {
      const midY = top + h / 2;
      return [{ x1: left, y1: midY, x2: right, y2: midY }];
    }
    const midX = left + w / 2;
    return [{ x1: midX, y1: top, x2: midX, y2: bottom }];
  }

  if (count === 3) {
    if (layoutId === "3-stack") {
      const y1 = top + h / 3;
      const y2 = top + (2 * h) / 3;
      return [
        { x1: left, y1, x2: right, y2: y1 },
        { x1: left, y1: y2, x2: right, y2 },
      ];
    }
    const x1 = left + w / 3;
    const x2 = left + (2 * w) / 3;
    return [
      { x1, y1: top, x2: x1, y2: bottom },
      { x1: x2, y1: top, x2, y2: bottom },
    ];
  }

  // count === 4
  if (layoutId === "4-side") {
    const x1 = left + w / 4;
    const x2 = left + w / 2;
    const x3 = left + (3 * w) / 4;
    return [
      { x1, y1: top, x2: x1, y2: bottom },
      { x1: x2, y1: top, x2, y2: bottom },
      { x1: x3, y1: top, x2: x3, y2: bottom },
    ];
  }
  if (layoutId === "4-stack") {
    const y1 = top + h / 4;
    const y2 = top + h / 2;
    const y3 = top + (3 * h) / 4;
    return [
      { x1: left, y1, x2: right, y2: y1 },
      { x1: left, y1: y2, x2: right, y2 },
      { x1: left, y1: y3, x2: right, y2: y3 },
    ];
  }

  // Default 2x2 grid
  const midX = left + w / 2;
  const midY = top + h / 2;
  return [
    { x1: midX, y1: top, x2: midX, y2: bottom },
    { x1: left, y1: midY, x2: right, y2: midY },
  ];
}

export interface CompareLayoutThumbProps {
  aspect: CompareAspectPreset;
  count: 2 | 3 | 4;
  layoutId: CompareLayoutId;
  active?: boolean;
  size?: "xs" | "md";
}

/**
 * Bold single-line wireframe glyph: 1 crisp outer perimeter + single shared
 * divider lines between frames (never doubled cell boxes).
 */
export function CompareLayoutThumb({
  aspect,
  count,
  layoutId,
  active = false,
  size = "md",
}: CompareLayoutThumbProps) {
  const { boxW, boxH, strokeW, rx } = useMemo(() => {
    if (size === "xs") {
      if (aspect === "9:16") return { boxW: 13, boxH: 19, strokeW: 1.5, rx: 1.8 };
      if (aspect === "16:9") return { boxW: 20, boxH: 13, strokeW: 1.5, rx: 1.8 };
      return { boxW: 16, boxH: 16, strokeW: 1.5, rx: 1.8 };
    }
    const sw = active ? 2.15 : 1.9;
    if (aspect === "9:16") return { boxW: 24, boxH: 36, strokeW: sw, rx: 2.8 };
    if (aspect === "16:9") return { boxW: 38, boxH: 24, strokeW: sw, rx: 2.8 };
    return { boxW: 30, boxH: 30, strokeW: sw, rx: 2.8 };
  }, [aspect, size, active]);

  const inset = strokeW / 2;
  const lines = useMemo(
    () => computeCompareDividerLines(boxW, boxH, count, layoutId, inset),
    [boxW, boxH, count, layoutId, inset],
  );

  const strokeColor = active ? "#09090b" : "#ffffff";

  return (
    <svg
      width={boxW}
      height={boxH}
      viewBox={`0 0 ${boxW} ${boxH}`}
      aria-hidden="true"
      className="shrink-0 overflow-visible"
    >
      <rect
        x={inset}
        y={inset}
        width={Math.max(2, boxW - strokeW)}
        height={Math.max(2, boxH - strokeW)}
        rx={rx}
        fill={active ? "rgba(9, 9, 11, 0.08)" : "rgba(255, 255, 255, 0.04)"}
        stroke={strokeColor}
        strokeWidth={strokeW}
      />
      {lines.map((seg, idx) => (
        <line
          key={idx}
          x1={seg.x1}
          y1={seg.y1}
          x2={seg.x2}
          y2={seg.y2}
          stroke={strokeColor}
          strokeWidth={strokeW}
          strokeLinecap="butt"
        />
      ))}
    </svg>
  );
}

export interface CompareBorderControlProps {
  borderPx: number;
  onChangeBorderPx: (nextPx: number) => void;
  compact?: boolean;
}

/**
 * Adjustable divider borderline thickness control (`0px` frameless up to `12px` at 1080p baseline).
 * Tapping the numeric badge toggles cleanly between `0px` (`None`) and `2px` default.
 */
export function CompareBorderControl({
  borderPx,
  onChangeBorderPx,
  compact = false,
}: CompareBorderControlProps) {
  const clean = clampCompareBorderPx(borderPx);

  return (
    <div className="flex items-center gap-2.5 w-full">
      <span
        className={cn(
          "shrink-0 select-none",
          compact ? "text-[11px] font-medium text-zinc-400" : "text-xs text-zinc-300",
        )}
      >
        Border
      </span>
      <input
        type="range"
        aria-label="Border line size in pixels"
        min={MIN_COMPARE_BORDER_PX}
        max={MAX_COMPARE_BORDER_PX}
        step={1}
        value={clean}
        onChange={(e) =>
          onChangeBorderPx(clampCompareBorderPx(Number(e.target.value)))
        }
        className="flex-1 min-w-0 accent-white text-base cursor-pointer"
      />
      <button
        type="button"
        title={
          clean === 0
            ? `Restore ${DEFAULT_COMPARE_BORDER_PX}px border`
            : "Set border to None (0px)"
        }
        onClick={() =>
          onChangeBorderPx(clean === 0 ? DEFAULT_COMPARE_BORDER_PX : 0)
        }
        className={cn(
          "h-6 min-w-[46px] px-1.5 rounded border font-mono tabular-nums text-[11px] transition-colors cursor-pointer shrink-0",
          clean === 0
            ? "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white hover:border-zinc-600"
            : "border-zinc-700 bg-zinc-900 text-zinc-100 hover:text-white hover:border-zinc-500",
        )}
      >
        {clean === 0 ? "None" : `${clean}px`}
      </button>
    </div>
  );
}

export interface CompareGridMatrixProps {
  aspect: CompareAspectPreset;
  activeCount: 2 | 3 | 4;
  activeLayout: CompareLayoutId;
  totalLoadedCount: number;
  maxSlots?: 2 | 4;
  compact?: boolean;
  onSelectTemplate: (count: 2 | 3 | 4, layoutId: CompareLayoutId) => void;
}

export function CompareGridMatrix({
  aspect,
  activeCount,
  activeLayout,
  totalLoadedCount,
  maxSlots = 4,
  compact = false,
  onSelectTemplate,
}: CompareGridMatrixProps) {
  return (
    <div className="flex flex-col gap-2 w-full">
      {COMPARE_LAYOUT_GROUPS.map((group) => {
        const lockedByLoadedClips = totalLoadedCount > group.count;
        const lockedByMobileLimit = group.count > maxSlots;
        const isDisabled = lockedByLoadedClips || lockedByMobileLimit;
        const visibleOptions = getCompareLayoutsForCount(group.count, aspect);

        return (
          <div key={group.count} className="flex items-center gap-2.5 w-full">
            <span
              title={`${group.count} frames`}
              className={cn(
                "w-3.5 shrink-0 font-mono tabular-nums text-xs font-bold text-right select-none",
                activeCount === group.count ? "text-white" : "text-zinc-500",
              )}
            >
              {group.count}
            </span>

            <div
              role="group"
              aria-label={`${group.heading} layouts`}
              className={cn(
                "grid gap-1.5 flex-1 min-w-0",
                visibleOptions.length === 1 ? "grid-cols-1" : "grid-cols-2",
              )}
            >
              {visibleOptions.map((opt) => {
                const isSelected =
                  activeCount === group.count && activeLayout === opt.id;
                const labelText = `${group.heading} · ${opt.label}`;

                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isDisabled}
                    aria-pressed={isSelected}
                    aria-label={labelText}
                    title={
                      lockedByMobileLimit
                        ? "3–4 clip grids require tablet or desktop (phone decoder limit)"
                        : lockedByLoadedClips
                          ? `Remove a clip first to use a ${group.count}-frame layout`
                          : labelText
                    }
                    onClick={() => onSelectTemplate(group.count, opt.id)}
                    className={cn(
                      "rounded-xl border flex items-center justify-center transition-colors cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-30 disabled:cursor-not-allowed",
                      compact ? "min-h-[46px] p-1.5" : "min-h-[54px] p-2",
                      isSelected
                        ? "border-white bg-white text-zinc-950 shadow-sm"
                        : "border-zinc-800 bg-zinc-900/90 text-white hover:border-zinc-500 hover:bg-zinc-800/90",
                    )}
                  >
                    <CompareLayoutThumb
                      aspect={aspect}
                      count={group.count}
                      layoutId={opt.id}
                      active={isSelected}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
      {maxSlots < 4 && (
        <p className="text-[11px] text-zinc-400 leading-snug pt-0.5">
          Phone limit: 2-clip head-to-head. Open on tablet or desktop for 3–4 grids.
        </p>
      )}
    </div>
  );
}

export interface CompareEmptyStagePickerProps {
  aspect: CompareAspectPreset;
  slotCount: 2 | 3 | 4;
  maxSlots?: 2 | 4;
  layout: CompareLayoutId;
  borderPx: number;
  minimized: boolean;
  onToggleMinimized: (next: boolean) => void;
  onChangeAspect: (aspect: CompareAspectPreset) => void;
  onSelectTemplate: (count: 2 | 3 | 4, layoutId: CompareLayoutId) => void;
  onChangeBorderPx: (nextPx: number) => void;
  onTriggerMultiLoad: () => void;
  sessionClipFilename?: string | null;
  onUseSessionClip?: () => void;
}

export function CompareEmptyStagePicker({
  aspect,
  slotCount,
  maxSlots = 4,
  layout,
  borderPx,
  minimized,
  onToggleMinimized,
  onChangeAspect,
  onSelectTemplate,
  onChangeBorderPx,
  onTriggerMultiLoad,
  sessionClipFilename,
  onUseSessionClip,
}: CompareEmptyStagePickerProps) {
  const activeMeta = findCompareLayoutMeta(layout);
  const activeBadge = activeMeta?.option.badgeLabel ?? `${slotCount} Grid`;

  if (minimized) {
    return (
      <div className="pointer-events-none absolute inset-x-0 top-2.5 z-10 flex items-center justify-center px-3">
        <div className="pointer-events-auto inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/94 p-1.5 shadow-xl">
          <button
            type="button"
            onClick={() => onToggleMinimized(false)}
            className="min-h-[38px] px-3 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-xs font-semibold text-zinc-100 inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <CompareLayoutThumb
              aspect={aspect}
              count={slotCount}
              layoutId={layout}
              size="xs"
            />
            <span className="font-mono">{aspect}</span>
            <span aria-hidden="true" className="text-zinc-500">
              ·
            </span>
            <span>{activeBadge}</span>
          </button>

          <button
            type="button"
            onClick={onTriggerMultiLoad}
            className="min-h-[38px] px-3.5 rounded-lg bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Upload size={13} />
            <span>Add {slotCount} videos</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-3 sm:p-4">
      <div className="pointer-events-auto w-full max-w-[336px] max-h-full overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-950/94 p-3.5 shadow-2xl flex flex-col gap-3">
        {/* Aspect ratio switch + minimize */}
        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="Canvas aspect ratio"
            className="grid grid-cols-3 flex-1 rounded-xl border border-zinc-800 bg-zinc-900 p-0.5"
          >
            {ASPECT_PRESETS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeAspect(opt.id)}
                className={cn(
                  "min-h-[34px] px-2.5 rounded-lg font-mono text-xs transition-colors cursor-pointer whitespace-nowrap",
                  aspect === opt.id
                    ? "bg-white text-zinc-950 font-bold"
                    : "text-zinc-400 hover:text-white font-semibold",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onToggleMinimized(true)}
            aria-label="Minimize grid picker to tap slots directly"
            title="Minimize to tap individual slots"
            className="w-9 h-9 rounded-xl border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-400 hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <Minimize2 size={14} />
          </button>
        </div>

        {/* Pure single-line visual grid matrix (2, 3, and 4 frames) */}
        <CompareGridMatrix
          aspect={aspect}
          activeCount={slotCount}
          activeLayout={layout}
          totalLoadedCount={0}
          maxSlots={maxSlots}
          onSelectTemplate={onSelectTemplate}
        />

        {/* Adjustable border line thickness (0–12px, default 2px) */}
        <div className="pt-1 border-t border-zinc-800/80">
          <CompareBorderControl
            borderPx={borderPx}
            onChangeBorderPx={onChangeBorderPx}
            compact
          />
        </div>

        {/* Primary upload CTA */}
        <div className="flex flex-col items-center gap-1.5">
          <button
            type="button"
            onClick={onTriggerMultiLoad}
            className="min-h-[46px] w-full px-4 rounded-xl bg-white hover:bg-zinc-200 active:scale-[0.99] text-zinc-950 text-sm font-bold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap"
          >
            <Upload size={15} />
            <span>Add {slotCount} videos</span>
          </button>

          {sessionClipFilename && onUseSessionClip && (
            <button
              type="button"
              onClick={onUseSessionClip}
              className="min-h-[36px] w-full px-3 rounded-xl border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-xs font-medium text-zinc-200 hover:text-white inline-flex items-center justify-center gap-1.5 min-w-0 overflow-hidden cursor-pointer"
            >
              <span className="truncate">Use {sessionClipFilename}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
