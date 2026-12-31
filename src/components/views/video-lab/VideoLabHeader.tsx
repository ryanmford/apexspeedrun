import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  CircleHelp,
  Download,
  Loader2,
  Video,
  X,
} from "lucide-react";
import { cn } from "../../../lib/asr-utils";
import type { VideoLabToolId } from "../../../lib/video-lab-export";

export interface VideoLabHeaderAction {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  onOpenOptions?: () => void;
  optionsAriaLabel?: string;
  progressPercent?: number | null;
  onCancelProgress?: () => void;
}

export interface VideoLabToolSwitchOption {
  id: VideoLabToolId;
  label: string;
}

export interface VideoLabHeaderConfig {
  centerContent?: React.ReactNode;
  secondaryAction?: VideoLabHeaderAction | null;
  primaryAction?: VideoLabHeaderAction | null;
}

export interface VideoLabHeaderProps {
  activeTool: VideoLabToolId;
  onSelectTool: (tool: VideoLabToolId) => void;
  toolSwitchOptions?: readonly VideoLabToolSwitchOption[];
  centerContent?: React.ReactNode;
  secondaryAction?: VideoLabHeaderAction | null;
  primaryAction?: VideoLabHeaderAction | null;
  onOpenGuide?: () => void;
}

export function VideoLabHeader({
  activeTool,
  onSelectTool,
  toolSwitchOptions,
  centerContent,
  secondaryAction,
  primaryAction,
  onOpenGuide,
}: VideoLabHeaderProps) {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSwitcherOpen(false);
  }, [activeTool]);

  useEffect(() => {
    if (!switcherOpen) return;
    const onDocPointerDown = (e: PointerEvent) => {
      if (
        switcherRef.current &&
        !switcherRef.current.contains(e.target as Node)
      ) {
        setSwitcherOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSwitcherOpen(false);
    };
    document.addEventListener("pointerdown", onDocPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDocPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [switcherOpen]);

  const canOpenToolSwitcher =
    activeTool !== "hub" &&
    Boolean(toolSwitchOptions && toolSwitchOptions.length > 0);
  const activeToolLabel =
    activeTool === "hub"
      ? "ASR Video Lab"
      : (toolSwitchOptions?.find((opt) => opt.id === activeTool)?.label ??
        "ASR Video Lab");
  const isExportingInline =
    typeof primaryAction?.progressPercent === "number" &&
    Number.isFinite(primaryAction.progressPercent);

  return (
    <header className="pt-[var(--safe-top)] border-b border-zinc-800 bg-[#030303] text-zinc-100 shrink-0">
      <div className="h-11 pl-[max(0.625rem,env(safe-area-inset-left,0px))] pr-[max(0.625rem,env(safe-area-inset-right,0px))] sm:px-4 flex items-center justify-between gap-2">
        {/* Zone 1: Back affordance + single-line Brand wordmark (1-click tool switcher in editors) */}
        <div
          ref={switcherRef}
          className="relative flex items-center gap-1 sm:gap-2 min-w-0"
        >
          <div className="flex items-center gap-1 sm:gap-2 min-w-0 overflow-hidden">
            {activeTool === "hub" ? (
              <Link
                to="/"
                aria-label="Back to APEX SPEED RUN"
                title="Back to APEX SPEED RUN"
                className="w-9 h-9 -ml-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 inline-flex items-center justify-center transition-colors shrink-0"
              >
                <ArrowLeft size={17} />
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => onSelectTool("hub")}
                aria-label="Back to ASR Video Lab"
                title="Back to ASR Video Lab"
                className="w-9 h-9 -ml-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              >
                <ArrowLeft size={17} />
              </button>
            )}

            <button
              type="button"
              aria-haspopup={canOpenToolSwitcher ? "menu" : undefined}
              aria-expanded={canOpenToolSwitcher ? switcherOpen : undefined}
              onClick={() => {
                if (canOpenToolSwitcher) {
                  setSwitcherOpen((v) => !v);
                } else {
                  onSelectTool("hub");
                }
              }}
              className="inline-flex items-center gap-1 font-display text-sm sm:text-base font-bold tracking-tight text-white min-w-0 overflow-hidden cursor-pointer hover:text-zinc-200 transition-colors"
            >
              <span className="truncate">{activeToolLabel}</span>
              {canOpenToolSwitcher && (
                <ChevronDown
                  size={13}
                  className={cn(
                    "text-zinc-400 shrink-0 transition-transform",
                    switcherOpen && "rotate-180 text-white",
                  )}
                />
              )}
            </button>
          </div>

          {canOpenToolSwitcher && switcherOpen && toolSwitchOptions && (
            <div
              role="menu"
              aria-label="Switch Video Lab tool"
              className="absolute left-0 top-10 z-50 w-48 rounded-xl border border-zinc-800 bg-zinc-950 py-1 shadow-2xl"
            >
              {toolSwitchOptions.map((opt) => {
                const isCurrent = opt.id === activeTool;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setSwitcherOpen(false);
                      if (opt.id !== activeTool) {
                        onSelectTool(opt.id);
                      }
                    }}
                    className={cn(
                      "w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs font-medium transition-colors cursor-pointer",
                      opt.id === "hub" && "border-t border-zinc-900 mt-0.5 pt-2",
                      isCurrent
                        ? "bg-zinc-900 text-white font-semibold"
                        : "text-zinc-300 hover:bg-zinc-900/80 hover:text-white",
                    )}
                  >
                    <span className="truncate">{opt.label}</span>
                    {isCurrent && (
                      <Check size={13} className="text-emerald-400 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Zone 2: Responsive Center Controls (e.g., Compare layout switcher) */}
        {centerContent ? (
          <div className="flex items-center justify-center gap-1.5 min-w-0 shrink-0">
            {centerContent}
          </div>
        ) : null}

        {/* Zone 3: Compact Load/Replace + Top-Right 1-Tap Export Split CTA (or inline progress pill) */}
        <div className="flex items-center justify-end gap-1.5 shrink-0">
          {onOpenGuide && (
            <button
              type="button"
              onClick={onOpenGuide}
              aria-label="Checkpoint guide"
              title="Checkpoint guide & color code"
              className="inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200 hover:text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <CircleHelp size={13} />
              <span className={activeTool === "hub" ? "inline" : "hidden lg:inline"}>
                Guide
              </span>
            </button>
          )}

          {secondaryAction ? (
            <button
              type="button"
              disabled={secondaryAction.disabled}
              onClick={secondaryAction.onClick}
              aria-label={secondaryAction.label}
              title={secondaryAction.label}
              className="inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 disabled:opacity-35 disabled:cursor-not-allowed text-zinc-200 hover:text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Video size={13} />
              <span>{secondaryAction.label}</span>
            </button>
          ) : null}

          {primaryAction ? (
            isExportingInline ? (
              <div className="inline-flex items-stretch h-8 rounded-lg bg-white text-zinc-950 overflow-hidden shrink-0">
                <button
                  type="button"
                  onClick={primaryAction.onOpenOptions || primaryAction.onClick}
                  title="Rendering MP4 — click for details"
                  aria-label={`Exporting ${Math.round(primaryAction.progressPercent ?? 0)}%`}
                  className="inline-flex items-center justify-center gap-1.5 h-full pl-2.5 pr-2 hover:bg-zinc-200 text-zinc-950 text-xs font-mono font-bold tabular-nums transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Loader2 size={12} className="animate-spin shrink-0" />
                  <span>{Math.round(primaryAction.progressPercent ?? 0)}%</span>
                </button>
                {primaryAction.onCancelProgress && (
                  <button
                    type="button"
                    onClick={primaryAction.onCancelProgress}
                    aria-label="Cancel export"
                    title="Cancel export"
                    className="inline-flex items-center justify-center w-7 h-full border-l border-zinc-950/15 hover:bg-zinc-200 text-zinc-950 transition-colors cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            ) : primaryAction.onOpenOptions ? (
              <div className="inline-flex items-stretch h-8 rounded-lg bg-white text-zinc-950 overflow-hidden shrink-0">
                <button
                  type="button"
                  disabled={primaryAction.disabled}
                  onClick={primaryAction.onClick}
                  aria-label={primaryAction.label}
                  title={primaryAction.label}
                  className="inline-flex items-center justify-center gap-1.5 h-full pl-2.5 sm:pl-3 pr-2 hover:bg-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed text-zinc-950 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Download size={13} className="hidden sm:inline" />
                  <span>{primaryAction.label}</span>
                </button>
                <button
                  type="button"
                  disabled={primaryAction.disabled}
                  onClick={primaryAction.onOpenOptions}
                  aria-label={
                    primaryAction.optionsAriaLabel || "Export settings"
                  }
                  title={primaryAction.optionsAriaLabel || "Export settings"}
                  className="inline-flex items-center justify-center w-6 h-full border-l border-zinc-950/15 hover:bg-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed text-zinc-950 transition-colors cursor-pointer"
                >
                  <ChevronDown size={13} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={primaryAction.disabled}
                onClick={primaryAction.onClick}
                aria-label={primaryAction.label}
                title={primaryAction.label}
                className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg bg-white hover:bg-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed text-zinc-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download size={13} className="hidden sm:inline" />
                <span>{primaryAction.label}</span>
              </button>
            )
          ) : null}
        </div>
      </div>
    </header>
  );
}
