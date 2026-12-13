import React, { useMemo, useState } from "react";
import { ArrowRight, Columns2, Crosshair, Timer } from "lucide-react";
import { cn } from "../../../lib/asr-utils";
import {
  type AnnotatorProjectV2,
  parseAnnotatorProject,
} from "../../../lib/annotator-utils";
import type { StudioToolId } from "../../../lib/studio-export";

const CHECKPOINT_DRAFT_KEY = "asr_annotator_draft_v2";

export interface StudioHubLandingProps {
  onSelectTool: (tool: StudioToolId) => void;
  onQuickLoadStopwatchFile: (file: File) => void;
  onQuickLoadCompareFiles: (files: File[]) => void;
  onQuickLoadCheckpointFile: (file: File) => void;
}

export function StudioHubLanding({
  onSelectTool,
  onQuickLoadStopwatchFile,
  onQuickLoadCompareFiles,
  onQuickLoadCheckpointFile,
}: StudioHubLandingProps) {
  const [dragTarget, setDragTarget] = useState<StudioToolId | null>(null);

  const savedCheckpointDraft = useMemo<AnnotatorProjectV2 | null>(() => {
    try {
      const raw = localStorage.getItem(CHECKPOINT_DRAFT_KEY);
      if (!raw) return null;
      const parsed = parseAnnotatorProject(JSON.parse(raw));
      return parsed && parsed.keyframes.length > 0 ? parsed : null;
    } catch {
      return null;
    }
  }, []);

  const cards: {
    id: Exclude<StudioToolId, "hub">;
    index: string;
    title: string;
    meta: string;
    summary: string;
    icon: React.ReactNode;
    draftNote?: string | null;
    onDropFiles: (files: File[]) => void;
  }[] = [
    {
      id: "timer",
      index: "01",
      title: "Stopwatch",
      meta: "1 clip",
      summary: "Mark start and stop frames for exact run time and live clock.",
      icon: <Timer size={18} />,
      onDropFiles: (files) => {
        if (files[0]) onQuickLoadStopwatchFile(files[0]);
      },
    },
    {
      id: "compare",
      index: "02",
      title: "Compare",
      meta: "2–4 clips",
      summary: "Sync 2 to 4 runs to 0.00 across stacked, split, or 2×2 layouts.",
      icon: <Columns2 size={18} />,
      onDropFiles: (files) => {
        if (files.length > 0) onQuickLoadCompareFiles(files.slice(0, 4));
      },
    },
    {
      id: "checkpoints",
      index: "03",
      title: "Checkpoints",
      meta: "Course rules",
      summary: "Draw start and stop blocks, lines, no-go zones, and eraser cutouts.",
      icon: <Crosshair size={18} />,
      draftNote: savedCheckpointDraft
        ? `Draft · ${savedCheckpointDraft.courseName || savedCheckpointDraft.sourceFilename} (${savedCheckpointDraft.keyframes.length} CP)`
        : null,
      onDropFiles: (files) => {
        if (files[0]) onQuickLoadCheckpointFile(files[0]);
      },
    },
  ];

  return (
    <main className="flex-1 min-h-0 overflow-y-auto bg-zinc-950 text-zinc-100 flex flex-col">
      <div className="flex-1 min-h-0 w-full max-w-6xl mx-auto px-4 sm:px-8 py-3.5 sm:py-8 flex flex-col justify-between gap-3.5 sm:gap-8">
        {/* Compact left-aligned header */}
        <section className="max-w-2xl space-y-1 sm:space-y-2 text-left shrink-0">
          <p className="text-xs font-medium text-zinc-400">APEX SPEED RUN</p>
          <h1
            className="font-display text-2xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white"
            style={{ textWrap: "balance" }}
          >
            Cut speed runs in seconds.
          </h1>
          <p className="text-xs sm:text-base text-zinc-400 leading-snug sm:leading-relaxed max-w-xl">
            Time a run, compare athletes, or mark official course rules.
          </p>
        </section>

        {/* 3 Whole-Card 1-Click Tool Launchers (fits 100% on 1 mobile & desktop screen) */}
        <section
          aria-label="Studio tools"
          className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 sm:gap-4 lg:gap-5 my-auto"
        >
          {cards.map((card) => {
            const isDragging = dragTarget === card.id;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => onSelectTool(card.id)}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragTarget(card.id);
                }}
                onDragLeave={() =>
                  setDragTarget((curr) => (curr === card.id ? null : curr))
                }
                onDrop={(e) => {
                  e.preventDefault();
                  setDragTarget(null);
                  const files = Array.from(e.dataTransfer.files || []);
                  if (files.length > 0) {
                    card.onDropFiles(files);
                  } else {
                    onSelectTool(card.id);
                  }
                }}
                className={cn(
                  "group w-full rounded-2xl border p-3.5 sm:p-5 lg:p-6 text-left transition-colors cursor-pointer",
                  "flex lg:flex-col items-center lg:items-stretch justify-between gap-3.5 lg:gap-6",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white",
                  isDragging
                    ? "border-white bg-zinc-900"
                    : "border-zinc-800 bg-zinc-900/50 hover:bg-zinc-900 hover:border-zinc-600",
                )}
              >
                <div className="flex lg:flex-col items-start gap-3.5 lg:gap-4 min-w-0 flex-1">
                  <div className="lg:w-full flex items-center justify-between gap-3 shrink-0">
                    <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl border border-zinc-800 bg-zinc-950 flex items-center justify-center text-white group-hover:border-zinc-600 transition-colors">
                      {card.icon}
                    </div>
                    <span className="hidden lg:inline font-mono tabular-nums text-xs text-zinc-400">
                      {card.index} · {card.meta}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1 space-y-1 sm:space-y-1.5">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span className="lg:hidden font-mono tabular-nums text-xs text-zinc-500">
                        {card.index}
                      </span>
                      <h2 className="font-display text-base sm:text-xl font-bold text-white leading-tight">
                        {card.title}
                      </h2>
                      <span className="lg:hidden text-xs text-zinc-500 truncate">
                        · {card.meta}
                      </span>
                    </div>

                    <p className="text-xs sm:text-sm text-zinc-400 leading-snug sm:leading-relaxed line-clamp-2 lg:line-clamp-none">
                      {card.summary}
                    </p>

                    {card.draftNote && (
                      <p className="text-xs font-medium text-emerald-400 truncate pt-0.5">
                        {card.draftNote}
                      </p>
                    )}
                  </div>
                </div>

                <div className="shrink-0 lg:pt-3 lg:border-t lg:border-zinc-800/80 flex items-center justify-between text-xs sm:text-sm font-semibold text-white">
                  <span className="hidden lg:inline">Open</span>
                  <span className="w-9 h-9 lg:w-8 lg:h-8 rounded-xl border border-zinc-800 bg-zinc-950 group-hover:bg-white group-hover:text-zinc-950 group-hover:border-white inline-flex items-center justify-center transition-colors">
                    <ArrowRight size={15} />
                  </span>
                </div>
              </button>
            );
          })}
        </section>

        {/* Single-line quiet footer */}
        <footer className="pt-2 border-t border-zinc-900 flex items-center justify-between gap-3 text-xs text-zinc-500 text-left shrink-0">
          <span className="truncate">Local browser editing · 16:9 &amp; 9:16</span>
          <span className="hidden sm:inline shrink-0 font-mono tabular-nums">
            0.00
          </span>
        </footer>
      </div>
    </main>
  );
}
