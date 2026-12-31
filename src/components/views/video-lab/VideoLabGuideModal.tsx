import React, { useEffect } from "react";
import { X } from "lucide-react";

export interface VideoLabGuideModalProps {
  open: boolean;
  onClose: () => void;
  onStartCheckpoints?: () => void;
}

const COLOR_CODE_ROWS: ReadonlyArray<{
  swatch: string;
  name: string;
  ruleCaption: string;
  detail: string;
}> = [
  {
    swatch: "#22c55e",
    name: "START",
    ruleCaption: "TIME START",
    detail:
      "First contact surface. Perspective or partially blocked ledges often look like irregular 4-corner wedges (4-pt) or 5+ pt shapes—trace the visible contact area.",
  },
  {
    swatch: "#ef4444",
    name: "STOP",
    ruleCaption: "TIME STOP",
    detail:
      "Final contact surface. Clock stops on initial touch of any part of the designated block or wall.",
  },
  {
    swatch: "#facc15",
    name: "ON LEFT",
    ruleCaption: "ON YOUR LEFT",
    detail:
      "Runner's 1st-person POV: keep this vertical landmark on your LEFT as you pass. Click 1 base point to shoot straight up.",
  },
  {
    swatch: "#ef4444",
    name: "ON RIGHT",
    ruleCaption: "ON YOUR RIGHT",
    detail:
      "Runner's 1st-person POV: keep this vertical landmark on your RIGHT as you pass. Add both Yellow + Red on 1 pause for a 2-line gate.",
  },
  {
    swatch: "#f97316",
    name: "GO OVER",
    ruleCaption: "GO OVER",
    detail:
      "Pass above this rail, wall, or bar. Drag across the top edge (2-pt or Multi).",
  },
  {
    swatch: "#38bdf8",
    name: "GO UNDER",
    ruleCaption: "GO UNDER",
    detail:
      "Pass beneath this bar or rail. Swap any orange/blue line in 1 tap with Flip O/U.",
  },
  {
    swatch: "#ef4444",
    name: "NO-GO",
    ruleCaption: "NO-GO",
    detail:
      "Binary off-limits surface (stairs, lower ground, shortcut pads). Any touch disqualifies the run.",
  },
  {
    swatch: "#ffffff",
    name: "ARROW",
    ruleCaption: "Route cue",
    detail:
      "Optional line-of-travel pointer. Drag the center diamond handle to bend a smooth curve.",
  },
];

const QUICK_PRO_TIPS: ReadonlyArray<{
  title: string;
  body: string;
}> = [
  {
    title: "01. Mixed up Red and Yellow? Tap Flip L/R",
    body: "Do not delete and redraw. Select the checkpoint card or line and tap Flip L/R (or press X) to swap color and rule text immediately.",
  },
  {
    title: "02. Angled or partially blocked pads",
    body: "Tap + Stamp (fastest on mobile) or click visible corners, then pull handles with the 3× magnifier. Toggle 4-pt to 5+ pt when a foreground rail clips a corner.",
  },
  {
    title: "03. Eraser creates 3D depth on side angles",
    body: "When the runner passes in front of a post or corner (between camera and landmark), brush Eraser over their body so the laser tucks cleanly behind them.",
  },
  {
    title: "04. Cut dead air in 1 click with Auto-Trim",
    body: "Once START and STOP are placed, tap Auto-Trim on the transport bar to cut standing intros and walk-offs to 1.00s before start and 1.00s after stop.",
  },
  {
    title: "05. Slower follow-cam demo clips are clean",
    body: "Using a steady follow-cam take never overwrites your Official 1st Run time—just keep Run timer set to Off in Settings. Use Copy proposal link to send editable checkpoints to a coach.",
  },
];

export function VideoLabGuideModal({
  open,
  onClose,
  onStartCheckpoints,
}: VideoLabGuideModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="asr-video-lab-guide-title"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/80 flex items-end sm:items-center justify-center sm:p-4 pt-[var(--safe-top)]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl max-h-[88dvh] rounded-t-2xl sm:rounded-2xl border border-zinc-800 bg-zinc-950 text-zinc-100 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2
              id="asr-video-lab-guide-title"
              className="font-display text-base sm:text-lg font-bold tracking-tight text-white truncate"
            >
              Checkpoint Guide &amp; Rules
            </h2>
            <p className="text-xs text-zinc-400 truncate">
              Runner-POV color code · 50% slalom rule · fast editing tips
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            className="min-w-[40px] min-h-[40px] rounded-xl border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-300 hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-6 pb-[max(1.25rem,var(--safe-bottom))]">
          {/* Section 1: Visual Runner-POV Diagram + 50% Slalom Flag Rule */}
          <section className="space-y-3">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-white">
                Left &amp; Right Are Always the Runner&apos;s 1st-Person POV
              </h3>
              <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
                Never judge Left or Right from the camera&apos;s screen side.
                When a runner sprints{" "}
                <span className="text-zinc-200 font-medium">
                  toward the camera
                </span>
                , camera-left is the runner&apos;s{" "}
                <span className="text-red-400 font-semibold">
                  ON YOUR RIGHT (Red)
                </span>{" "}
                and camera-right is the runner&apos;s{" "}
                <span className="text-yellow-300 font-semibold">
                  ON YOUR LEFT (Yellow)
                </span>
                .
              </p>
            </div>

            {/* Minimalist Vector Diagram: Toward-Camera POV vs Slalom Clearance */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-0.5">
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-zinc-200">
                    Running Toward Camera
                  </span>
                  <span className="text-zinc-500">2-Line Gate</span>
                </div>
                <svg
                  viewBox="0 0 260 108"
                  className="w-full h-24 rounded-lg bg-[#050507] border border-zinc-800/80"
                  aria-label="Diagram showing Red ON YOUR RIGHT on camera-left and Yellow ON YOUR LEFT on camera-right when running toward camera"
                >
                  {/* Ground perspective lines */}
                  <line
                    x1="28"
                    y1="96"
                    x2="95"
                    y2="46"
                    stroke="rgba(255,255,255,0.12)"
                    strokeWidth="1"
                  />
                  <line
                    x1="232"
                    y1="96"
                    x2="165"
                    y2="46"
                    stroke="rgba(255,255,255,0.12)"
                    strokeWidth="1"
                  />

                  {/* Camera-left Red vertical sky laser (Runner's RIGHT) */}
                  <line
                    x1="68"
                    y1="90"
                    x2="68"
                    y2="8"
                    stroke="rgba(239,68,68,0.3)"
                    strokeWidth="7"
                    strokeLinecap="round"
                  />
                  <line
                    x1="68"
                    y1="90"
                    x2="68"
                    y2="8"
                    stroke="#ef4444"
                    strokeWidth="2.75"
                    strokeLinecap="round"
                  />
                  <circle cx="68" cy="90" r="3" fill="#fff" stroke="#ef4444" strokeWidth="1.5" />

                  {/* Camera-right Yellow vertical sky laser (Runner's LEFT) */}
                  <line
                    x1="192"
                    y1="90"
                    x2="192"
                    y2="8"
                    stroke="rgba(250,204,21,0.28)"
                    strokeWidth="7"
                    strokeLinecap="round"
                  />
                  <line
                    x1="192"
                    y1="90"
                    x2="192"
                    y2="8"
                    stroke="#facc15"
                    strokeWidth="2.75"
                    strokeLinecap="round"
                  />
                  <circle cx="192" cy="90" r="3" fill="#fff" stroke="#facc15" strokeWidth="1.5" />

                  {/* Runner silhouette & forward arrow toward viewer */}
                  <circle cx="130" cy="46" r="6.5" fill="#e4e4e7" />
                  <rect x="121" y="55" width="18" height="22" rx="4" fill="#e4e4e7" />
                  <path
                    d="M130 82 L130 98 M124 92 L130 99 L136 92"
                    stroke="#ffffff"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                  />

                  {/* Labels */}
                  <text
                    x="14"
                    y="22"
                    fill="#f87171"
                    fontFamily="JetBrains Mono, ui-monospace, monospace"
                    fontSize="9.5"
                    fontWeight="700"
                  >
                    ON RIGHT
                  </text>
                  <text
                    x="14"
                    y="33"
                    fill="#a1a1aa"
                    fontFamily="ui-sans-serif, system-ui, sans-serif"
                    fontSize="8.5"
                  >
                    Runner&apos;s right arm
                  </text>

                  <text
                    x="202"
                    y="22"
                    fill="#fde047"
                    fontFamily="JetBrains Mono, ui-monospace, monospace"
                    fontSize="9.5"
                    fontWeight="700"
                  >
                    ON LEFT
                  </text>
                  <text
                    x="200"
                    y="33"
                    fill="#a1a1aa"
                    fontFamily="ui-sans-serif, system-ui, sans-serif"
                    fontSize="8.5"
                  >
                    Runner&apos;s left arm
                  </text>
                </svg>
              </div>

              <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 space-y-2 flex flex-col justify-between">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-zinc-200">
                      The 50% Slalom Rule
                    </span>
                    <span className="font-mono tabular-nums text-emerald-400">
                      ≥ 50.00% body
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    At least{" "}
                    <span className="text-zinc-100 font-medium">
                      50% of your body—judged by your hips and torso
                    </span>
                    —must clear on the legal side of a Yellow or Red checkpoint
                    plane.
                  </p>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Leaning an inside hand, shoulder, or trailing leg across a
                    wall corner is legal—just like ski racers brushing past a
                    slalom gate flag.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Section 2: 8-Tool Color Reference (Hairline rows, zero cards-in-cards) */}
          <section className="space-y-2.5 pt-2 border-t border-zinc-800/80">
            <h3 className="text-sm font-semibold text-white">
              8-Tool Reference
            </h3>
            <div className="divide-y divide-zinc-800/70 border-y border-zinc-800/70">
              {COLOR_CODE_ROWS.map((row) => (
                <div
                  key={row.name}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3 text-xs"
                >
                  <div className="flex items-center gap-2 sm:w-44 shrink-0">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0 border border-black/40"
                      style={{ backgroundColor: row.swatch }}
                    />
                    <span className="font-semibold text-white whitespace-nowrap">
                      {row.name}
                    </span>
                    <span className="text-zinc-600" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-[11px] text-zinc-400 whitespace-nowrap">
                      {row.ruleCaption}
                    </span>
                  </div>
                  <p className="text-zinc-400 leading-relaxed flex-1">
                    {row.detail}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Section 3: 5 Quick Setter Pro-Tips */}
          <section className="space-y-2.5 pt-1">
            <h3 className="text-sm font-semibold text-white">
              Fast Editing Tips
            </h3>
            <div className="divide-y divide-zinc-800/70 border-y border-zinc-800/70">
              {QUICK_PRO_TIPS.map((tip) => (
                <div key={tip.title} className="py-2.5 space-y-0.5 text-xs">
                  <div className="font-semibold text-zinc-100">{tip.title}</div>
                  <p className="text-zinc-400 leading-relaxed">{tip.body}</p>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Footer Action */}
        <div className="px-4 sm:px-5 py-3 border-t border-zinc-800 bg-zinc-950 flex items-center justify-end gap-2 shrink-0">
          {onStartCheckpoints && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onStartCheckpoints();
              }}
              className="min-h-[40px] px-4 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold inline-flex items-center justify-center transition-colors cursor-pointer whitespace-nowrap"
            >
              Open Checkpoint Annotator
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className={
              onStartCheckpoints
                ? "min-h-[40px] px-3.5 rounded-xl border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200 hover:text-white text-xs font-medium inline-flex items-center justify-center transition-colors cursor-pointer whitespace-nowrap"
                : "min-h-[40px] px-4 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold inline-flex items-center justify-center transition-colors cursor-pointer whitespace-nowrap"
            }
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
