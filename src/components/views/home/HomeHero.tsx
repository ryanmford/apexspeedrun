import React, { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, MapPin, Trophy } from "lucide-react";
import { cn } from "../../../lib/asr-utils";
import { preloadRouteChunk } from "../../../lib/route-preload";
import { useDataStore } from "../../../store/useDataStore";

interface HeroVideoEntry {
  localSrc: string;
  fallbackSrc: string;
  posterSrc: string;
}

const RAW_HERO_BASE =
  "https://raw.githubusercontent.com/ryanmford/apexspeedrun/main/public";

const HERO_VIDEO_ENTRIES: HeroVideoEntry[] = [
  "ben-tivoli",
  "joey-harbourfront1",
  "leon-iron-works",
  "olof-c4c",
  "taylor-navfac",
].map((slug) => ({
  localSrc: `/${slug}.mp4`,
  fallbackSrc: `${RAW_HERO_BASE}/${slug}.mp4`,
  posterSrc: `/posters/${slug}.webp`,
}));

interface HomeHeroProps {
  theme: "light" | "dark";
  onGetStarted: () => void;
  onJumpToContent: () => void;
}

export const HomeHero = React.memo(
  ({ theme, onGetStarted, onJumpToContent }: HomeHeroProps) => {
    const navigate = useNavigate();
    const kpiStats = useDataStore((s) => s.kpiStats);
    const [failedSources, setFailedSources] = React.useState<string[]>([]);

    const [activeVideoIndex, setActiveVideoIndex] = React.useState(() => {
      const key = "asr_hero_video_index";
      let nextIndex = Math.floor(Math.random() * HERO_VIDEO_ENTRIES.length);
      try {
        const saved = sessionStorage.getItem(key);
        if (saved !== null) {
          const parsed = parseInt(saved, 10);
          if (
            !isNaN(parsed) &&
            parsed >= 0 &&
            parsed < HERO_VIDEO_ENTRIES.length
          ) {
            nextIndex = (parsed + 1) % HERO_VIDEO_ENTRIES.length;
          }
        }
        sessionStorage.setItem(key, String(nextIndex));
      } catch {
        // safe fallback
      }
      return nextIndex;
    });

    const resolveWorkingSrc = React.useCallback(
      (entry: HeroVideoEntry): string | null => {
        if (!failedSources.includes(entry.localSrc)) return entry.localSrc;
        if (!failedSources.includes(entry.fallbackSrc)) return entry.fallbackSrc;
        return null;
      },
      [failedSources],
    );

    const workingEntries = useMemo(() => {
      return HERO_VIDEO_ENTRIES.map((entry, idx) => ({
        idx,
        src: resolveWorkingSrc(entry),
        posterSrc: entry.posterSrc,
      })).filter(
        (item): item is { idx: number; src: string; posterSrc: string } =>
          item.src !== null,
      );
    }, [resolveWorkingSrc]);

    const activeMedia = useMemo(() => {
      const preferred =
        HERO_VIDEO_ENTRIES[activeVideoIndex] || HERO_VIDEO_ENTRIES[0];
      const preferredSrc = resolveWorkingSrc(preferred);
      if (preferredSrc) {
        return {
          idx: activeVideoIndex,
          src: preferredSrc,
          posterSrc: preferred.posterSrc,
        };
      }
      if (workingEntries.length > 0) {
        return workingEntries[0];
      }
      return {
        idx: activeVideoIndex,
        src: null,
        posterSrc: preferred.posterSrc,
      };
    }, [activeVideoIndex, resolveWorkingSrc, workingEntries]);

    const videoRef = React.useRef<HTMLVideoElement>(null);
    const heroContainerRef = React.useRef<HTMLDivElement>(null);
    const isHeroVisibleRef = React.useRef(true);
    const reducedMotionRef = React.useRef(false);

    React.useEffect(() => {
      const mq =
        typeof window !== "undefined" && window.matchMedia
          ? window.matchMedia("(prefers-reduced-motion: reduce)")
          : null;
      reducedMotionRef.current = Boolean(mq?.matches);

      const video = videoRef.current;
      if (!video || !activeMedia.src) return;
      video.defaultMuted = true;
      video.muted = true;
      video.load();
      if (reducedMotionRef.current) {
        video.pause();
        return;
      }
      if (isHeroVisibleRef.current && document.visibilityState === "visible") {
        video.play()?.catch(() => {});
      }
    }, [activeMedia.src]);

    React.useEffect(() => {
      const container = heroContainerRef.current;
      const mq =
        typeof window !== "undefined" && window.matchMedia
          ? window.matchMedia("(prefers-reduced-motion: reduce)")
          : null;
      reducedMotionRef.current = Boolean(mq?.matches);

      const syncPlayback = () => {
        const video = videoRef.current;
        if (!video) return;
        const shouldPlay =
          !reducedMotionRef.current &&
          isHeroVisibleRef.current &&
          (typeof document === "undefined" ||
            document.visibilityState === "visible");
        if (shouldPlay) {
          video.defaultMuted = true;
          video.muted = true;
          if (video.paused) video.play()?.catch(() => {});
        } else if (!video.paused) {
          video.pause();
        }
      };

      const onMotionChange = (e: MediaQueryListEvent) => {
        reducedMotionRef.current = e.matches;
        syncPlayback();
      };
      mq?.addEventListener?.("change", onMotionChange);

      let observer: IntersectionObserver | null = null;
      if (container && typeof IntersectionObserver !== "undefined") {
        observer = new IntersectionObserver(
          (entries) => {
            isHeroVisibleRef.current = Boolean(entries[0]?.isIntersecting);
            syncPlayback();
          },
          { threshold: 0.05 },
        );
        observer.observe(container);
      }

      document.addEventListener("visibilitychange", syncPlayback);
      return () => {
        observer?.disconnect();
        mq?.removeEventListener?.("change", onMotionChange);
        document.removeEventListener("visibilitychange", syncPlayback);
      };
    }, []);

    const handleVideoError = React.useCallback(() => {
      if (!activeMedia.src) return;
      const failed = activeMedia.src;
      setFailedSources((prev) =>
        prev.includes(failed) ? prev : [...prev, failed],
      );
    }, [activeMedia.src]);

    const handleVideoEnded = React.useCallback(() => {
      if (workingEntries.length <= 1) return;
      const currentPos = workingEntries.findIndex(
        (entry) => entry.idx === activeMedia.idx,
      );
      const nextEntry =
        workingEntries[(currentPos + 1) % workingEntries.length];
      if (!nextEntry) return;
      try {
        sessionStorage.setItem("asr_hero_video_index", String(nextEntry.idx));
      } catch {
        // Ignore sessionStorage restrictions
      }
      setActiveVideoIndex(nextEntry.idx);
    }, [workingEntries, activeMedia.idx]);

    const subtitleText =
      kpiStats && kpiStats.courses > 0
        ? `${kpiStats.courses.toLocaleString()} COURSES · ${kpiStats.runs.toLocaleString()} RUNS · ${kpiStats.countries.toLocaleString()} COUNTRIES`
        : "YOU VS. THE COURSE. VERIFIED ON VIDEO.";

    return (
      <div
        ref={heroContainerRef}
        className={cn(
          "relative h-[100dvh] md:h-[calc(100dvh-40px)] w-full flex flex-col justify-end overflow-hidden transition-colors duration-500 group z-10",
          theme === "dark" ? "bg-[#0A0A0A]" : "bg-black",
        )}
      >
        <div className="absolute inset-0 z-0 bg-black">
          {activeMedia.src ? (
            <video
              ref={videoRef}
              src={activeMedia.src}
              poster={activeMedia.posterSrc}
              preload="metadata"
              autoPlay
              playsInline
              muted
              loop={workingEntries.length <= 1}
              onEnded={handleVideoEnded}
              onError={handleVideoError}
              className="w-full h-full object-cover opacity-80"
            />
          ) : (
            <img
              src={activeMedia.posterSrc}
              alt=""
              aria-hidden="true"
              className="w-full h-full object-cover opacity-80"
            />
          )}
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_0%,rgba(0,0,0,0.65)_100%)] pointer-events-none" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/75 via-black/25 to-black/85 pointer-events-none" />
        </div>

        {/* Center-Lower Headline, Live Stats & Dual Action CTAs */}
        <div
          className="relative z-20 w-full max-w-4xl mx-auto px-5 pb-[148px] sm:pb-[160px] md:pb-[92px] flex flex-col items-center text-center gap-5 sm:gap-6 pointer-events-none"
          style={{
            marginBottom: "env(safe-area-inset-bottom, 0px)",
          }}
        >
          <div className="flex flex-col items-center gap-2.5 sm:gap-3">
            <h1 className="font-display text-4xl xs:text-5xl sm:text-6xl md:text-7xl font-black uppercase tracking-tight leading-[0.95] text-white drop-shadow-[0_4px_24px_rgba(0,0,0,0.65)] max-w-3xl">
              FINDING THE FASTEST HUMANS IRL.
            </h1>
            <p className="font-mono text-[11px] sm:text-xs font-bold uppercase tracking-[0.2em] text-zinc-200/90 tabular-nums drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)]">
              {subtitleText}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 w-full max-w-md sm:max-w-none pointer-events-auto">
            <button
              type="button"
              onPointerEnter={() => preloadRouteChunk("courses")}
              onFocus={() => preloadRouteChunk("courses")}
              onTouchStart={() => preloadRouteChunk("courses")}
              onClick={() => navigate("/courses")}
              className="w-full sm:w-auto min-h-[48px] px-7 py-3.5 rounded-full bg-blue-600 hover:bg-blue-500 text-white text-xs sm:text-sm font-black uppercase tracking-[0.14em] inline-flex items-center justify-center gap-2 shadow-[0_12px_32px_rgba(37,99,235,0.45)] transition-all active:scale-[0.98] outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-black cursor-pointer"
            >
              <MapPin size={16} strokeWidth={2.5} />
              <span>Explore Course Map</span>
            </button>

            <button
              type="button"
              onPointerEnter={() => preloadRouteChunk("rankings")}
              onFocus={() => preloadRouteChunk("rankings")}
              onTouchStart={() => preloadRouteChunk("rankings")}
              onClick={() => navigate("/rankings")}
              className="w-full sm:w-auto min-h-[48px] px-7 py-3.5 rounded-full bg-black/55 hover:bg-black/75 border border-white/25 hover:border-white/40 text-white backdrop-blur-md text-xs sm:text-sm font-black uppercase tracking-[0.14em] inline-flex items-center justify-center gap-2 shadow-xl transition-all active:scale-[0.98] outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-black cursor-pointer"
            >
              <Trophy size={16} strokeWidth={2.5} />
              <span>Global Rankings</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onGetStarted}
            className="pointer-events-auto min-h-[44px] px-3 text-[11px] font-black uppercase tracking-[0.18em] text-zinc-200/85 hover:text-white underline underline-offset-4 decoration-white/40 hover:decoration-white transition-colors outline-none focus-visible:ring-2 focus-visible:ring-blue-400 rounded-lg cursor-pointer"
          >
            How it works
          </button>
        </div>

        {/* Bottom Scroll Indicator (static, zero animate-bounce) */}
        <div
          className="absolute left-0 right-0 w-full mx-auto px-4 z-20 flex justify-center bottom-[88px] sm:bottom-[96px] md:bottom-5 pointer-events-auto select-none"
          style={{
            marginBottom: "env(safe-area-inset-bottom, 0px)",
          }}
        >
          <button
            type="button"
            onClick={onJumpToContent}
            aria-label="Jump to next section"
            className="flex items-center justify-center w-11 h-11 text-zinc-300/80 hover:text-white active:scale-90 transition-all duration-200 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-full"
          >
            <ChevronDown size={24} strokeWidth={2.25} />
          </button>
        </div>
      </div>
    );
  },
);
