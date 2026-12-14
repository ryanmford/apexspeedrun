import React, { useCallback, useMemo, useRef, useState } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import { cn } from "../../../lib/asr-utils";
import {
  type AnnotatorProjectV2,
  formatAnnotatorTimer,
  parseAnnotatorProject,
} from "../../../lib/annotator-utils";
import type {
  VideoLabSharedClip,
  VideoLabToolId,
} from "../../../lib/video-lab-export";

const CHECKPOINT_DRAFT_KEY = "asr_annotator_draft_v2";
const RAW_SAMPLE_BASE =
  "https://raw.githubusercontent.com/ryanmford/apexspeedrun/main/public";

type SampleActionId = "timer" | "compare" | "checkpoints";

const sampleClipCache = new Map<string, File>();

export async function fetchVideoLabSampleClipFile(
  slug: string,
  signal?: AbortSignal,
): Promise<File> {
  const cached = sampleClipCache.get(slug);
  if (cached) return cached;

  const filename = `${slug}.mp4`;
  const candidates = [`/${filename}`, `${RAW_SAMPLE_BASE}/${filename}`];

  let lastErr: Error | null = null;
  for (const url of candidates) {
    try {
      const res = await fetch(url, { signal });
      if (!res.ok) {
        lastErr = new Error(`HTTP ${res.status}`);
        continue;
      }
      const contentType = (res.headers.get("content-type") || "").toLowerCase();
      if (contentType.includes("text/html")) {
        lastErr = new Error("Unexpected HTML fallback");
        continue;
      }
      const blob = await res.blob();
      if (blob.size < 1024) {
        lastErr = new Error("Empty media payload");
        continue;
      }
      const file = new File([blob], filename, {
        type: blob.type && blob.type.startsWith("video/") ? blob.type : "video/mp4",
      });
      sampleClipCache.set(slug, file);
      return file;
    } catch (err) {
      if (signal?.aborted) throw err;
      lastErr = err instanceof Error ? err : new Error("Sample load failed");
    }
  }

  throw lastErr || new Error("Unable to load sample run");
}

function ResilientPosterImage({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div
        aria-hidden="true"
        className={cn(
          "bg-gradient-to-br from-zinc-800 via-zinc-900 to-zinc-950",
          className,
        )}
      />
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      decoding="async"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

function ToolStagePreview({
  toolId,
}: {
  toolId: Exclude<VideoLabToolId, "hub">;
}) {
  if (toolId === "timer") {
    return (
      <div className="relative w-[108px] h-[74px] sm:w-[148px] sm:h-[92px] lg:w-full lg:h-auto lg:aspect-video rounded-xl overflow-hidden bg-zinc-950 shrink-0 select-none">
        <ResilientPosterImage
          src="/posters/lab-stopwatch.webp"
          alt="Speed parkour sprint frame at 04.82 with live stopwatch HUD"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-90 group-hover:scale-[1.03] transition-transform duration-200 ease-out motion-reduce:transform-none"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/10 to-black/70"
        />
        <svg
          aria-hidden="true"
          viewBox="0 0 320 180"
          className="absolute inset-0 w-full h-full"
        >
          {/* Top-center authentic obsidian Stopwatch HUD with running green stripe */}
          <g transform="translate(88, 16)">
            <rect
              x="0"
              y="0"
              width="144"
              height="44"
              rx="10"
              fill="rgba(6, 7, 10, 0.92)"
              stroke="rgba(34, 197, 94, 0.55)"
              strokeWidth="1.5"
            />
            <clipPath id="asr-hub-timer-hud-clip">
              <rect x="0" y="0" width="144" height="44" rx="10" />
            </clipPath>
            <rect
              x="0"
              y="0"
              width="6"
              height="44"
              fill="#22c55e"
              clipPath="url(#asr-hub-timer-hud-clip)"
            />
            <text
              x="75"
              y="30"
              textAnchor="middle"
              fill="#ffffff"
              fontFamily="JetBrains Mono, ui-monospace, SFMono-Regular, monospace"
              fontWeight="700"
              fontSize="25"
              letterSpacing="-0.5"
            >
              04.82
            </text>
          </g>

          {/* Bottom frame-accurate Start -> Stop timeline rail */}
          <g transform="translate(22, 148)">
            <rect
              x="0"
              y="6"
              width="276"
              height="5"
              rx="2.5"
              fill="rgba(255, 255, 255, 0.2)"
            />
            <rect
              x="40"
              y="6"
              width="184"
              height="5"
              rx="2"
              fill="rgba(34, 197, 94, 0.78)"
            />
            {/* Start frame marker (Green) */}
            <rect x="38" y="0" width="4" height="17" rx="1.5" fill="#22c55e" />
            {/* Current playhead */}
            <rect x="176" y="-2" width="3" height="21" rx="1.5" fill="#ffffff" />
            {/* Stop frame marker (Red) */}
            <rect x="222" y="0" width="4" height="17" rx="1.5" fill="#ef4444" />
          </g>
        </svg>
      </div>
    );
  }

  if (toolId === "compare") {
    return (
      <div className="relative w-[108px] h-[74px] sm:w-[148px] sm:h-[92px] lg:w-full lg:h-auto lg:aspect-video rounded-xl overflow-hidden bg-black shrink-0 select-none">
        {/* Same-athlete 2-run split (4 frames apart) separated by a bold black barrier */}
        <div className="absolute inset-0 grid grid-cols-2 gap-[4px] sm:gap-[5px] lg:gap-[7px] bg-black">
          <div className="relative overflow-hidden ring-1 ring-inset ring-white/10">
            <ResilientPosterImage
              src="/posters/lab-compare-a.webp"
              alt="Faster athlete run frame in side-by-side comparison"
              className="w-full h-full object-cover object-center opacity-95 group-hover:scale-[1.03] transition-transform duration-200 ease-out motion-reduce:transform-none"
            />
          </div>
          <div className="relative overflow-hidden ring-1 ring-inset ring-white/10">
            <ResilientPosterImage
              src="/posters/lab-compare-b.webp"
              alt="Trailing athlete run frame 4 frames behind in side-by-side comparison"
              className="w-full h-full object-cover object-center opacity-95 group-hover:scale-[1.03] transition-transform duration-200 ease-out motion-reduce:transform-none"
            />
          </div>
        </div>
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none bg-gradient-to-b from-black/5 via-transparent to-black/20"
        />
      </div>
    );
  }

  // toolId === "checkpoints"
  return (
    <div className="relative w-[108px] h-[74px] sm:w-[148px] sm:h-[92px] lg:w-full lg:h-auto lg:aspect-video rounded-xl overflow-hidden bg-zinc-950 shrink-0 select-none">
      <ResilientPosterImage
        src="/posters/lab-checkpoints.webp"
        alt="Iron Works left handrail corner marked with vertical red ON YOUR RIGHT laser checkpoint"
        className="absolute inset-0 w-full h-full object-cover object-center opacity-90 group-hover:scale-[1.03] transition-transform duration-200 ease-out motion-reduce:transform-none"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-b from-black/15 via-transparent to-black/65"
      />
      <svg
        aria-hidden="true"
        viewBox="0 0 320 180"
        className="absolute inset-0 w-full h-full overflow-visible"
      >
        {/* Vertical red ON YOUR RIGHT laser checkpoint extending from left blue rail corner (34, 92.5) all the way to the top frame edge */}
        <line
          x1="34"
          y1="92.5"
          x2="34"
          y2="-30"
          stroke="rgba(0, 0, 0, 0.72)"
          strokeWidth="7"
          strokeLinecap="round"
        />
        <line
          x1="34"
          y1="92.5"
          x2="34"
          y2="-30"
          stroke="rgba(239, 68, 68, 0.36)"
          strokeWidth="10"
          strokeLinecap="round"
        />
        <line
          x1="34"
          y1="92.5"
          x2="34"
          y2="-30"
          stroke="#ef4444"
          strokeWidth="3.75"
          strokeLinecap="round"
        />
        <line
          x1="34"
          y1="92.5"
          x2="34"
          y2="-30"
          stroke="rgba(255, 255, 255, 0.85)"
          strokeWidth="1.25"
          strokeLinecap="round"
        />
        <circle
          cx="34"
          cy="92.5"
          r="3"
          fill="#ffffff"
          stroke="#ef4444"
          strokeWidth="1.5"
        />

        {/* Bottom-left obsidian Rule HUD card matching real Checkpoints banner placement */}
        <g transform="translate(12, 130)">
          <rect
            x="0"
            y="0"
            width="158"
            height="36"
            rx="8"
            fill="rgba(6, 7, 10, 0.93)"
            stroke="rgba(239, 68, 68, 0.48)"
            strokeWidth="1.25"
          />
          <clipPath id="asr-hub-cp-clip">
            <rect x="0" y="0" width="158" height="36" rx="8" />
          </clipPath>
          <rect
            x="0"
            y="0"
            width="5"
            height="36"
            fill="#ef4444"
            clipPath="url(#asr-hub-cp-clip)"
          />
          <text
            x="16"
            y="23.5"
            fill="#ffffff"
            fontFamily="JetBrains Mono, ui-monospace, SFMono-Regular, monospace"
            fontWeight="700"
            fontSize="15.5"
          >
            ON YOUR RIGHT
          </text>
        </g>
      </svg>
    </div>
  );
}

export interface VideoLabHubLandingProps {
  onSelectTool: (tool: VideoLabToolId) => void;
  onQuickLoadStopwatchFile: (file: File) => void;
  onQuickLoadCompareFiles: (files: File[]) => void;
  onQuickLoadCheckpointFile: (file: File) => void;
  sessionClip?: VideoLabSharedClip | null;
  onOpenSessionClipInTool?: (
    tool: Exclude<VideoLabToolId, "hub">,
    clip: VideoLabSharedClip,
  ) => void;
}

export function VideoLabHubLanding({
  onSelectTool,
  onQuickLoadStopwatchFile,
  onQuickLoadCompareFiles,
  onQuickLoadCheckpointFile,
  sessionClip,
  onOpenSessionClipInTool,
}: VideoLabHubLandingProps) {
  const [dragTarget, setDragTarget] = useState<VideoLabToolId | null>(null);
  const [loadingSample, setLoadingSample] = useState<SampleActionId | null>(
    null,
  );
  const [sampleError, setSampleError] = useState<string | null>(null);
  const timerInputRef = useRef<HTMLInputElement>(null);
  const compareInputRef = useRef<HTMLInputElement>(null);
  const checkpointsInputRef = useRef<HTMLInputElement>(null);

  const handleLaunchToolPicker = useCallback(
    (toolId: Exclude<VideoLabToolId, "hub">) => {
      if (toolId === "timer") {
        void import("./ASRStopwatchTool");
        if (timerInputRef.current) {
          timerInputRef.current.click();
          return;
        }
      } else if (toolId === "compare") {
        void import("./ASRCompareTool");
        if (compareInputRef.current) {
          compareInputRef.current.click();
          return;
        }
      } else {
        void import("../ASRVideoAnnotator");
        if (checkpointsInputRef.current) {
          checkpointsInputRef.current.click();
          return;
        }
      }
      onSelectTool(toolId);
    },
    [onSelectTool],
  );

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

  const handleLoadSample = useCallback(
    async (action: SampleActionId) => {
      if (loadingSample) return;
      setLoadingSample(action);
      setSampleError(null);
      try {
        if (action === "timer") {
          const file = await fetchVideoLabSampleClipFile("leon-iron-works");
          onQuickLoadStopwatchFile(file);
        } else if (action === "compare") {
          const [runA, runB] = await Promise.all([
            fetchVideoLabSampleClipFile("ben-tivoli"),
            fetchVideoLabSampleClipFile("olof-c4c"),
          ]);
          onQuickLoadCompareFiles([runA, runB]);
        } else {
          const file = await fetchVideoLabSampleClipFile("taylor-navfac");
          onQuickLoadCheckpointFile(file);
        }
      } catch {
        setSampleError("Sample clip unavailable offline. Drop a local video instead.");
      } finally {
        setLoadingSample(null);
      }
    },
    [
      loadingSample,
      onQuickLoadStopwatchFile,
      onQuickLoadCompareFiles,
      onQuickLoadCheckpointFile,
    ],
  );

  const cards: {
    id: Exclude<VideoLabToolId, "hub">;
    index: string;
    title: string;
    meta: string;
    summary: string;
    draftNote?: string | null;
    onDropFiles: (files: File[]) => void;
  }[] = [
    {
      id: "timer",
      index: "01",
      title: "Stopwatch",
      meta: "1 clip",
      summary: "Mark start and stop frames for exact run time and live clock.",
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
      draftNote: savedCheckpointDraft
        ? `Draft · ${savedCheckpointDraft.courseName || savedCheckpointDraft.sourceFilename} (${savedCheckpointDraft.keyframes.length} CP)`
        : null,
      onDropFiles: (files) => {
        if (files[0]) onQuickLoadCheckpointFile(files[0]);
      },
    },
  ];

  const sessionDurationLabel =
    sessionClip && Number.isFinite(sessionClip.durationSec) && sessionClip.durationSec > 0
      ? `${formatAnnotatorTimer(sessionClip.durationSec)}s`
      : null;

  return (
    <main className="flex-1 min-h-0 overflow-y-auto bg-zinc-950 text-zinc-100 flex flex-col">
      {/* Hidden sr-only native file pickers triggered synchronously on 1st Hub card tap */}
      <input
        ref={timerInputRef}
        type="file"
        tabIndex={-1}
        aria-hidden="true"
        accept="video/mp4,video/quicktime,video/webm,video/*"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onQuickLoadStopwatchFile(f);
          e.target.value = "";
        }}
      />
      <input
        ref={compareInputRef}
        type="file"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        accept="video/mp4,video/quicktime,video/webm,video/*"
        className="sr-only"
        onChange={(e) => {
          const files = Array.from(e.target.files || []).slice(0, 4);
          if (files.length > 0) onQuickLoadCompareFiles(files);
          e.target.value = "";
        }}
      />
      <input
        ref={checkpointsInputRef}
        type="file"
        tabIndex={-1}
        aria-hidden="true"
        accept="video/mp4,video/quicktime,video/webm,video/*"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onQuickLoadCheckpointFile(f);
          e.target.value = "";
        }}
      />

      <div className="w-full max-w-6xl mx-auto my-auto px-4 sm:px-8 py-4 sm:py-8 flex flex-col justify-start gap-4 sm:gap-6 lg:gap-7">
        {/* Compact left-aligned header */}
        <section className="max-w-2xl space-y-1 sm:space-y-1.5 text-left shrink-0">
          <h1 className="font-display text-2xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white text-balance">
            Cut speed runs in seconds.
          </h1>
          <p className="text-xs sm:text-base text-zinc-400 leading-snug sm:leading-relaxed max-w-xl">
            Time a run, compare athletes, or mark official course rules.
          </p>
        </section>

        {/* 3 Visual 1-Click Tool Launchers */}
        <section
          aria-label="ASR Video Lab tools"
          className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 sm:gap-4 lg:gap-5"
        >
          {cards.map((card) => {
            const isDragging = dragTarget === card.id;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => handleLaunchToolPicker(card.id)}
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
                  "group w-full rounded-2xl border p-3 sm:p-4 lg:p-5 text-left transition-colors duration-150 cursor-pointer",
                  "flex lg:flex-col items-center lg:items-stretch justify-between gap-3.5 lg:gap-4",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white active:scale-[0.99]",
                  isDragging
                    ? "border-white bg-zinc-900"
                    : "border-zinc-800 bg-zinc-900/50 hover:bg-zinc-900 hover:border-zinc-600",
                )}
              >
                <div className="flex lg:flex-col items-center lg:items-stretch gap-3.5 lg:gap-4 min-w-0 flex-1">
                  <ToolStagePreview toolId={card.id} />

                  <div className="min-w-0 flex-1 space-y-1 sm:space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="flex items-baseline gap-2 min-w-0 flex-wrap">
                        <span className="font-mono tabular-nums text-xs text-zinc-500">
                          {card.index}
                        </span>
                        <h2 className="font-display text-base sm:text-xl font-bold text-white leading-tight">
                          {card.title}
                        </h2>
                        <span className="text-xs text-zinc-500 truncate">
                          · {card.meta}
                        </span>
                      </div>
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

                <div className="shrink-0 lg:pt-3 lg:border-t lg:border-zinc-800/80 flex items-center justify-between text-xs sm:text-sm font-semibold text-zinc-300 group-hover:text-white transition-colors">
                  <span className="hidden lg:inline">
                    {card.id === "compare" ? "Load videos" : "Load video"}
                  </span>
                  <ArrowRight
                    size={17}
                    className="text-zinc-500 group-hover:text-white group-hover:translate-x-0.5 transition-all duration-150 shrink-0"
                  />
                </div>
              </button>
            );
          })}
        </section>

        {/* Thumb-zone interactive continuity or 1-tap sample run sandbox */}
        <section
          aria-label="Quick start runs"
          className="pt-2.5 sm:pt-3.5 border-t border-zinc-800/80 flex flex-col gap-2"
        >
          {sessionClip && onOpenSessionClipInTool ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 text-zinc-400 min-w-0">
                <span className="text-zinc-500 shrink-0">Loaded clip</span>
                <span aria-hidden="true" className="text-zinc-600">
                  ·
                </span>
                <span className="font-medium text-zinc-200 truncate">
                  {sessionClip.courseName || sessionClip.filename}
                </span>
                {sessionDurationLabel && (
                  <>
                    <span aria-hidden="true" className="text-zinc-600">
                      ·
                    </span>
                    <span className="font-mono tabular-nums text-zinc-400 shrink-0">
                      {sessionDurationLabel}
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: "timer", label: "Open in Stopwatch" },
                    { id: "compare", label: "Send to Compare" },
                    { id: "checkpoints", label: "Mark Checkpoints" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onOpenSessionClipInTool(item.id, sessionClip)}
                    className="min-h-[44px] sm:min-h-[36px] px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-600 text-xs font-medium text-zinc-200 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="text-xs text-zinc-400">
                No clip handy? Test with an athlete run:
              </span>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar -mx-1 px-1">
                {(
                  [
                    {
                      id: "timer",
                      label: "Iron Works · Stopwatch",
                    },
                    {
                      id: "compare",
                      label: "2-Run Race · Compare",
                    },
                    {
                      id: "checkpoints",
                      label: "Navfac · Checkpoints",
                    },
                  ] as const
                ).map((sample) => {
                  const isBusy = loadingSample === sample.id;
                  return (
                    <button
                      key={sample.id}
                      type="button"
                      disabled={loadingSample !== null}
                      onClick={() => {
                        void handleLoadSample(sample.id);
                      }}
                      className={cn(
                        "min-h-[44px] sm:min-h-[36px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white",
                        isBusy
                          ? "border-zinc-600 bg-zinc-800 text-white"
                          : "border-zinc-800 bg-zinc-900/70 hover:bg-zinc-900 hover:border-zinc-600 text-zinc-200 hover:text-white disabled:opacity-45 disabled:cursor-not-allowed",
                      )}
                    >
                      {isBusy && (
                        <Loader2 size={13} className="animate-spin shrink-0" />
                      )}
                      <span>{sample.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {sampleError && (
            <p role="alert" className="text-xs text-amber-400">
              {sampleError}
            </p>
          )}
        </section>
      </div>
    </main>
  );
}
