import React, { useState, useEffect, useMemo, useContext, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  Compass,
  Map,
  MapPin,
  Video,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
  Plus,
} from "lucide-react";
import { ThemeContext } from "../../theme-context";
import {
  ACTIVE_SEASON_LABEL,
  CONFIG,
  forwardStoredUtms,
  trackEvent,
  cn,
} from "../../lib/asr-utils";
import { useAppStore } from "../../store/useAppStore";
import { ASRModalShell } from "./ASRModalShell";

interface ASROnboardingProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ASROnboarding = ({ isOpen, onClose }: ASROnboardingProps) => {
  const theme = (useContext(ThemeContext) || "dark") as "light" | "dark";
  const navigate = useNavigate();
  const setIsSubmitModalOpen = useAppStore((s) => s.setIsSubmitModalOpen);
  const [step, setStep] = useState(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (isOpen) {
      setStep(0);
      trackEvent("view_item", {
        item_name: "onboarding_modal",
        item_category: "modal",
      });
    }
  }, [isOpen]);

  const skoolUrl = useMemo(
    () => (isOpen ? forwardStoredUtms(CONFIG.SKOOL_LINK) : CONFIG.SKOOL_LINK),
    [isOpen],
  );

  const steps = useMemo(
    () => [
      {
        title: "HOW TO START",
        desc: "Open-source speed parkour. Courses live outdoors on permanent urban geometry. No tape. No paint. Everybody owns the map. Anyone can start anytime.",
        icon: <Compass />,
      },
      {
        title: "1. Find or set",
        desc: "Open the ASR map to locate a course near you. Study the start/stop blocks, checkpoints, and surface textures. Empty map in your city? Set the 1st permanent outdoor course.",
        icon: <MapPin />,
      },
      {
        title: "2. Film your run",
        desc: "You versus the course. You against the clock. Film raw, uncut video (4K, 24–60fps preferred) with clean start/stop touches or it doesn't count. Your Locomotive Quotient (LQ) scales against the all-time course record (100.00).",
        icon: <Video />,
      },
      {
        title: "3. Get verified",
        desc: (
          <>
            Upload your raw video proof directly in the app. Run 3+ courses
            (Women) or 5+ (Men) in {ACTIVE_SEASON_LABEL} — or 4+ / 8+ All-Time
            — to earn your official global LQ rank. Filming standards, coaching,
            &amp; community verification live in{" "}
            <a
              href={skoolUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline text-inherit hover:text-orange-500 transition-colors"
              onClick={() =>
                trackEvent("outbound_click", {
                  link_url: skoolUrl,
                  link_type: "onboarding_skool",
                })
              }
            >
              Apex Parkour Skool
            </a>
            .
          </>
        ),
        icon: <ShieldCheck />,
        action: "SUBMIT A RUN",
      },
    ],
    [skoolUrl],
  );

  const current = steps[step];
  const isDark = theme === "dark";

  const nextStep = () => {
    if (step < steps.length - 1) {
      setStep(step + 1);
      trackEvent("tutorial_next", { step: step + 1 });
    }
  };

  const prevStep = () => {
    if (step > 0) {
      setStep(step - 1);
    }
  };

  return (
    <ASRModalShell
      isOpen={isOpen}
      onClose={onClose}
      title="Getting Started"
      subtitle={`Step ${step + 1} of ${steps.length}`}
      theme={theme}
      maxWidthClass="max-w-lg"
    >
      <div className="p-5 sm:p-7 flex flex-col gap-6">
        {/* Icon + Step Copy */}
        <div className="flex flex-col items-start gap-4">
          <div
            key={step}
            className={cn(
              "w-14 h-14 rounded-2xl border flex items-center justify-center shrink-0",
              isDark
                ? "bg-orange-500/12 border-orange-500/25 text-orange-400"
                : "bg-orange-50 border-orange-500/20 text-orange-600",
            )}
          >
            {React.cloneElement(
              current.icon as React.ReactElement<{
                className?: string;
                strokeWidth?: number;
              }>,
              {
                className: "w-7 h-7",
                strokeWidth: 2.25,
              },
            )}
          </div>

          <div className="space-y-2.5 w-full min-h-[124px]">
            <h3 className="font-display text-2xl sm:text-3xl font-black uppercase tracking-tight leading-none">
              {current.title}
            </h3>
            <div
              className={cn(
                "text-sm sm:text-base font-medium leading-relaxed break-words",
                isDark ? "text-zinc-300" : "text-zinc-600",
              )}
            >
              {current.desc}
            </div>
          </div>
        </div>

        {/* Clickable Step Indicators */}
        <div
          className="flex items-center gap-1.5"
          role="tablist"
          aria-label="Onboarding steps"
        >
          {steps.map((s, i) => {
            const isActive = i === step;
            return (
              <button
                key={s.title}
                ref={(el) => {
                  tabRefs.current[i] = el;
                }}
                type="button"
                role="tab"
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                aria-label={`Step ${i + 1}: ${s.title}`}
                onClick={() => setStep(i)}
                onKeyDown={(e) => {
                  let nextIdx = -1;
                  if (e.key === "ArrowRight") nextIdx = (i + 1) % steps.length;
                  else if (e.key === "ArrowLeft")
                    nextIdx = (i - 1 + steps.length) % steps.length;
                  else if (e.key === "Home") nextIdx = 0;
                  else if (e.key === "End") nextIdx = steps.length - 1;
                  if (nextIdx !== -1) {
                    e.preventDefault();
                    setStep(nextIdx);
                    tabRefs.current[nextIdx]?.focus();
                  }
                }}
                className="min-h-[44px] py-3 px-1 flex items-center cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-lg"
              >
                <span
                  className={cn(
                    "block h-1.5 rounded-full transition-all duration-200",
                    isActive
                      ? "w-10 bg-orange-500"
                      : isDark
                        ? "w-4 bg-white/20 hover:bg-white/40"
                        : "w-4 bg-black/15 hover:bg-black/35",
                  )}
                />
              </button>
            );
          })}
        </div>

        {/* Footer Controls */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2.5 w-full">
            {step > 0 && (
              <button
                type="button"
                onClick={prevStep}
                className={cn(
                  "min-h-[44px] px-4 rounded-xl border font-mono text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isDark
                    ? "border-white/12 text-zinc-200 hover:bg-white/8"
                    : "border-black/12 text-zinc-800 hover:bg-black/5",
                )}
              >
                <ChevronLeft className="w-4 h-4 shrink-0" strokeWidth={2.5} />
                <span>Back</span>
              </button>
            )}

            {current.action ? (
              <div className="flex-1 flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    trackEvent("select_content", {
                      content_type: "onboarding_map_cta",
                    });
                    onClose();
                    navigate("/courses");
                  }}
                  className={cn(
                    "min-h-[44px] px-3.5 py-3 rounded-xl border font-mono text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 shrink-0",
                    isDark
                      ? "border-white/12 text-zinc-200 hover:bg-white/8"
                      : "border-black/12 text-zinc-800 hover:bg-black/5",
                  )}
                >
                  <Map className="w-4 h-4 shrink-0" strokeWidth={2.5} />
                  <span>Map</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    trackEvent("select_content", {
                      content_type: "onboarding_submit_cta",
                    });
                    onClose();
                    setIsSubmitModalOpen(true);
                  }}
                  className="flex-1 min-h-[44px] px-4 py-3 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-mono text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-colors active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 min-w-0"
                >
                  <Plus className="w-4 h-4 shrink-0" strokeWidth={2.5} />
                  <span className="truncate">{current.action}</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={nextStep}
                className="flex-1 min-h-[44px] px-4 py-3 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-mono text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
              >
                <span>Next</span>
                <ChevronRight className="w-4 h-4 shrink-0" strokeWidth={2.5} />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              if (step < steps.length - 1) {
                trackEvent("tutorial_skip", { step });
              }
              onClose();
            }}
            className="min-h-[44px] w-full text-[10px] font-black uppercase tracking-[0.25em] text-zinc-500 hover:text-zinc-900 dark:hover:text-white transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-xl active:scale-95"
          >
            {step === steps.length - 1 ? "Done" : "Skip"}
          </button>
        </div>
      </div>
    </ASRModalShell>
  );
};
