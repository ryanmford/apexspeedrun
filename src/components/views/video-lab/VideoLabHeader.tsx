import React from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Video } from "lucide-react";
import type { VideoLabToolId } from "../../../lib/video-lab-export";

export interface VideoLabHeaderProps {
  activeTool: VideoLabToolId;
  onSelectTool: (tool: VideoLabToolId) => void;
  secondaryAction?: {
    label: string;
    disabled?: boolean;
    onClick: () => void;
  } | null;
}

export function VideoLabHeader({
  activeTool,
  onSelectTool,
  secondaryAction,
}: VideoLabHeaderProps) {
  return (
    <header className="pt-[var(--safe-top)] border-b border-zinc-800 bg-zinc-950 text-zinc-100 shrink-0">
      <div className="h-14 px-3 sm:px-6 flex items-center justify-between gap-3">
        {/* Zone 1: Back affordance + single-line Brand wordmark */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 overflow-hidden">
          {activeTool === "hub" ? (
            <Link
              to="/"
              aria-label="Back to APEX SPEED RUN"
              title="Back to APEX SPEED RUN"
              className="min-w-[44px] min-h-[44px] -ml-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 inline-flex items-center justify-center transition-colors shrink-0"
            >
              <ArrowLeft size={18} />
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => onSelectTool("hub")}
              aria-label="Back to ASR Video Lab"
              title="Back to ASR Video Lab"
              className="min-w-[44px] min-h-[44px] -ml-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              <ArrowLeft size={18} />
            </button>
          )}

          <button
            type="button"
            onClick={() => onSelectTool("hub")}
            className="font-display text-base font-bold tracking-tight text-white truncate cursor-pointer hover:text-zinc-200 transition-colors"
          >
            ASR Video Lab
          </button>
        </div>

        {/* Zone 2: Single contextual utility action (e.g., Replace clip) */}
        <div className="flex items-center justify-end shrink-0">
          {secondaryAction ? (
            <button
              type="button"
              disabled={secondaryAction.disabled}
              onClick={secondaryAction.onClick}
              aria-label={secondaryAction.label}
              title={secondaryAction.label}
              className="inline-flex items-center justify-center gap-1.5 min-w-[44px] sm:w-auto px-3 min-h-[44px] sm:min-h-[36px] rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 disabled:opacity-35 disabled:cursor-not-allowed text-zinc-200 hover:text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Video size={14} />
              <span>{secondaryAction.label}</span>
            </button>
          ) : null}
        </div>
      </div>
    </header>
  );
}
