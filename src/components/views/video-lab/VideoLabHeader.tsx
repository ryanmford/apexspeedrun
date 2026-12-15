import React from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ChevronDown, Download, Video } from "lucide-react";
import type { VideoLabToolId } from "../../../lib/video-lab-export";

export interface VideoLabHeaderAction {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  onOpenOptions?: () => void;
  optionsAriaLabel?: string;
}

export interface VideoLabHeaderConfig {
  centerContent?: React.ReactNode;
  secondaryAction?: VideoLabHeaderAction | null;
  primaryAction?: VideoLabHeaderAction | null;
}

export interface VideoLabHeaderProps {
  activeTool: VideoLabToolId;
  onSelectTool: (tool: VideoLabToolId) => void;
  centerContent?: React.ReactNode;
  secondaryAction?: VideoLabHeaderAction | null;
  primaryAction?: VideoLabHeaderAction | null;
}

export function VideoLabHeader({
  activeTool,
  onSelectTool,
  centerContent,
  secondaryAction,
  primaryAction,
}: VideoLabHeaderProps) {
  return (
    <header className="pt-[var(--safe-top)] border-b border-zinc-800 bg-zinc-950 text-zinc-100 shrink-0">
      <div className="h-11 pl-[max(0.625rem,env(safe-area-inset-left,0px))] pr-[max(0.625rem,env(safe-area-inset-right,0px))] sm:px-4 flex items-center justify-between gap-2">
        {/* Zone 1: Back affordance + single-line Brand wordmark */}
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
            onClick={() => onSelectTool("hub")}
            className="font-display text-sm sm:text-base font-bold tracking-tight text-white truncate cursor-pointer hover:text-zinc-200 transition-colors"
          >
            ASR Video Lab
          </button>
        </div>

        {/* Zone 2: Optional Desktop/Tablet Center Controls (e.g., Compare layout switcher) */}
        {centerContent ? (
          <div className="hidden md:flex items-center justify-center gap-1.5 min-w-0 shrink-0">
            {centerContent}
          </div>
        ) : null}

        {/* Zone 3: Compact Load/Replace + Top-Right 1-Tap Export Split CTA */}
        <div className="flex items-center justify-end gap-1.5 shrink-0">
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
            primaryAction.onOpenOptions ? (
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
