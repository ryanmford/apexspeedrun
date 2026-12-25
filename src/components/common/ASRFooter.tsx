import React, { useContext, useState } from "react";
import { Link as RouterLink } from "react-router-dom";
import {
  BookOpen,
  ArrowUpRight,
} from "lucide-react";
import { CONFIG, buildSisterAppUrl, cn, trackEvent } from "../../lib/asr-utils";
import { appendEcosystemUtm } from "../../lib/promo-policy";
import { preloadRouteChunk } from "../../lib/route-preload";
import { ThemeContext } from "../../theme-context";
import { useDataStore } from "../../store/useDataStore";
import { ASRModalShell } from "./ASRModalShell";
import { InstagramIcon, YoutubeIcon } from "./SocialIcons";

export const ASRFooter = React.memo(() => {
  const theme = (useContext(ThemeContext) || "dark") as "light" | "dark";
  const [activeModal, setActiveModal] = useState<
    "about" | "privacy" | "terms" | null
  >(null);
  const kpiStats = useDataStore((s) => s.kpiStats);

  const liveCountries = Number(kpiStats?.countries || 0);
  const livePlayers = Number(kpiStats?.players || 0);
  const liveCourses = Number(kpiStats?.courses || 0);
  const liveRuns = Number(kpiStats?.runs || 0);

  const modalContent = {
    about: {
      title: "About",
      content: (
        <div className="space-y-4 text-sm leading-relaxed">
          <p>
            <strong>APEX SPEED RUN</strong> is an open-source, permissionless
            speed parkour league. Everybody owns the map. Anyone can start
            anytime.
          </p>
          <p>
            You versus the course. You against the clock. Time starts and stops
            upon initial contact of designated start and stop landmarks on
            permanent outdoor urban geometry. Never tape. Never paint.
          </p>
          <p>
            Current network:{" "}
            <strong className="font-mono tabular-nums">
              {liveCountries.toLocaleString()}
            </strong>{" "}
            countries,{" "}
            <strong className="font-mono tabular-nums">
              {livePlayers.toLocaleString()}
            </strong>{" "}
            players,{" "}
            <strong className="font-mono tabular-nums">
              {liveCourses.toLocaleString()}
            </strong>{" "}
            courses, and{" "}
            <strong className="font-mono tabular-nums">
              {liveRuns.toLocaleString()}
            </strong>{" "}
            runs.
            <br />
            The mission: <strong>100</strong> countries, <strong>1K</strong>{" "}
            players, <strong>1K</strong> courses, and <strong>10K</strong> runs.
          </p>
        </div>
      ),
    },
    privacy: {
      title: "Privacy Policy",
      content: (
        <div className="space-y-4 text-sm leading-relaxed">
          <p>
            Your privacy matters. APEX SPEED RUN collects only basic analytics
            and verification records required to compute public leaderboards.
          </p>
          <p>
            Your data is never sold. Raw videos submitted to APEX SPEED RUN for
            verification are public record. Contact the league administrators to
            request profile removal.
          </p>
        </div>
      ),
    },
    terms: {
      title: "Terms of Service & Assumption of Risk",
      content: (
        <div className="space-y-4 text-sm leading-relaxed">
          <p className="font-bold text-red-500/90 dark:text-red-400">
            WARNING: PARKOUR IS AN INHERENTLY DANGEROUS ACTIVITY.
          </p>
          <p>
            By participating in Apex Speed Run (&ldquo;ASR&rdquo;) or attempting
            any courses listed on this platform, you acknowledge and agree to
            the following:
          </p>
          <ul className="list-disc pl-5 space-y-2 opacity-85">
            <li>
              <strong>Dynamic Environments:</strong> Courses are located in
              outdoor, public spaces. These are chaotic, uncontrolled
              environments that change constantly due to weather, maintenance,
              public use, and wear-and-tear.
            </li>
            <li>
              <strong>No Safety Guarantee:</strong> ASR does not monitor,
              maintain, or guarantee the safety, legality, or structural
              integrity of any course or spot. A spot that was safe yesterday
              may be dangerous today.
            </li>
            <li>
              <strong>100% Personal Responsibility:</strong> It is entirely your
              responsibility to check surfaces, test structures, assess weather
              conditions, and ensure your own physical capability before
              running.
            </li>
            <li>
              <strong>Assumption of Risk:</strong> You assume all risks of
              injury, paralysis, or death associated with training. ASR, its
              creators, and course submitters are NOT liable for any injuries,
              damages, or legal consequences resulting from your attempts.
            </li>
            <li>
              <strong>Respect the Space:</strong> Do not trespass on private
              property. Be respectful of pedestrians and public infrastructure.
              If a spot is closed or crowded, come back later.
            </li>
          </ul>
          <p className="pt-3 font-bold">
            Know your limits. Check your surfaces. Train safe.
          </p>
        </div>
      ),
    },
  };

  return (
    <>
      <footer
        className={cn(
          "w-full py-14 px-6 mt-14 border-t flex flex-col items-center gap-7 pb-[calc(7rem+env(safe-area-inset-bottom,0px))] md:pb-[calc(3.5rem+env(safe-area-inset-bottom,0px))]",
          theme === "dark"
            ? "bg-zinc-950 text-zinc-400 border-white/[0.08]"
            : "bg-zinc-50 text-zinc-500 border-black/[0.08]",
        )}
      >
        <div className="flex flex-col md:flex-row items-center justify-between w-full max-w-7xl gap-6">
          <div className="flex items-center gap-1.5 text-zinc-400">
            <a
              href={CONFIG.LINKS.INSTAGRAM}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Apex Speed Run Instagram"
              onClick={() =>
                trackEvent("outbound_click", {
                  link_url: CONFIG.LINKS.INSTAGRAM,
                  link_type: "footer_instagram",
                })
              }
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
            >
              <InstagramIcon size={20} className="w-5 h-5" />
            </a>
            <a
              href={CONFIG.LINKS.YOUTUBE}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Apex Movement YouTube"
              onClick={() =>
                trackEvent("outbound_click", {
                  link_url: CONFIG.LINKS.YOUTUBE,
                  link_type: "footer_youtube",
                })
              }
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
            >
              <YoutubeIcon size={20} className="w-5 h-5" />
            </a>
            {(() => {
              const substackUrl = appendEcosystemUtm(
                CONFIG.LINKS.SUBSTACK,
                "footer",
                "apex-blog",
              );
              return (
                <a
                  href={substackUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Apex Movement Substack"
                  onClick={() =>
                    trackEvent("outbound_click", {
                      link_url: substackUrl,
                      link_type: "footer_substack",
                    })
                  }
                  className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                >
                  <BookOpen className="w-5 h-5" />
                </a>
              );
            })()}
          </div>

          {/* Apex Network Ecosystem Cross-Links */}
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] font-bold tracking-widest uppercase">
            {(() => {
              const skillRunUrl = appendEcosystemUtm(
                buildSisterAppUrl(CONFIG.LINKS.SKILL_RUN, {
                  theme,
                  forwardUtms: false,
                }),
                "footer",
                "skill-run",
              );
              const apwUrl = appendEcosystemUtm(
                buildSisterAppUrl(CONFIG.LINKS.APW, {
                  theme,
                  forwardUtms: false,
                }),
                "footer",
                "apw",
              );
              const hqUrl = appendEcosystemUtm(
                buildSisterAppUrl(CONFIG.LINKS.HQ, {
                  theme,
                  forwardUtms: false,
                }),
                "footer",
                "apex-co",
              );
              const shopUrl = appendEcosystemUtm(
                CONFIG.LINKS.SHOP,
                "footer",
                "apex-merch",
              );
              return (
                <>
                  <a
                    href={skillRunUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      trackEvent("outbound_click", {
                        link_url: skillRunUrl,
                        link_type: "footer_skill_run",
                      })
                    }
                    className="min-h-[44px] sm:min-h-[32px] px-1.5 inline-flex items-center gap-1 rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                  >
                    Apex Skill Run <ArrowUpRight className="w-3 h-3 opacity-60" />
                  </a>
                  <a
                    href={apwUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      trackEvent("outbound_click", {
                        link_url: apwUrl,
                        link_type: "footer_apw",
                      })
                    }
                    className="min-h-[44px] sm:min-h-[32px] px-1.5 inline-flex items-center gap-1 rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                  >
                    Apex Parkour World <ArrowUpRight className="w-3 h-3 opacity-60" />
                  </a>
                  <a
                    href={hqUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      trackEvent("outbound_click", {
                        link_url: hqUrl,
                        link_type: "footer_hq",
                      })
                    }
                    className="min-h-[44px] sm:min-h-[32px] px-1.5 inline-flex items-center gap-1 rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                  >
                    Apex Movement CO <ArrowUpRight className="w-3 h-3 opacity-60" />
                  </a>
                  <a
                    href={shopUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      trackEvent("outbound_click", {
                        link_url: shopUrl,
                        link_type: "footer_shop",
                      })
                    }
                    className="min-h-[44px] sm:min-h-[32px] px-1.5 inline-flex items-center gap-1 rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                  >
                    Shop <ArrowUpRight className="w-3 h-3 opacity-60" />
                  </a>
                </>
              );
            })()}
          </div>

          <div className="flex items-center justify-center gap-2 sm:gap-4 text-[10px] sm:text-[11px] font-bold tracking-widest uppercase shrink-0 whitespace-nowrap">
            <RouterLink
              to="/lab"
              onMouseEnter={() => preloadRouteChunk("lab")}
              onFocus={() => preloadRouteChunk("lab")}
              className="min-h-[44px] sm:min-h-[32px] px-2 inline-flex items-center rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors uppercase tracking-widest outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
            >
              ASR Video Lab
            </RouterLink>
            <button
              type="button"
              onClick={() => setActiveModal("about")}
              className="min-h-[44px] sm:min-h-[32px] px-2 rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors uppercase tracking-widest cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
            >
              About
            </button>
            <button
              type="button"
              onClick={() => setActiveModal("privacy")}
              className="min-h-[44px] sm:min-h-[32px] px-2 rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors uppercase tracking-widest cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => setActiveModal("terms")}
              className="min-h-[44px] sm:min-h-[32px] px-2 rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors uppercase tracking-widest cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
            >
              Terms
            </button>
          </div>
        </div>

        <div className="w-full max-w-7xl flex items-center justify-center md:justify-between pt-6 border-t border-current/10 text-[10px] font-bold uppercase tracking-widest opacity-50 gap-4">
          <div className="flex items-center gap-2">
            <span>© {new Date().getFullYear()} APEX SPEED RUN</span>
          </div>
        </div>
      </footer>

      <ASRModalShell
        isOpen={Boolean(activeModal)}
        onClose={() => setActiveModal(null)}
        title={activeModal ? modalContent[activeModal].title : ""}
        theme={theme}
        maxWidthClass="max-w-lg"
      >
        <div className="p-6">
          {activeModal ? modalContent[activeModal].content : null}
        </div>
      </ASRModalShell>
    </>
  );
});
