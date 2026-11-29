import React, { useMemo } from "react";
import { ChevronRight, ChevronDown } from "lucide-react";
import { motion } from "motion/react";
import { cn } from "../../../lib/asr-utils";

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

const itemVariants = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: { duration: 0.3 } },
};

export const HomeHero = React.memo(
  ({ theme, onGetStarted, onJumpToContent }: HomeHeroProps) => {
    const [failedSources, setFailedSources] = React.useState<string[]>([]);

    const [activeVideoIndex] = React.useState(() => {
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

    const activeMedia = useMemo(() => {
      const preferred =
        HERO_VIDEO_ENTRIES[activeVideoIndex] || HERO_VIDEO_ENTRIES[0];
      const preferredSrc = resolveWorkingSrc(preferred);
      if (preferredSrc) {
        return { src: preferredSrc, posterSrc: preferred.posterSrc };
      }
      for (const entry of HERO_VIDEO_ENTRIES) {
        const working = resolveWorkingSrc(entry);
        if (working) {
          return { src: working, posterSrc: entry.posterSrc };
        }
      }
      return { src: null, posterSrc: preferred.posterSrc };
    }, [activeVideoIndex, resolveWorkingSrc]);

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

    return (
      <motion.div
        ref={heroContainerRef}
        variants={itemVariants}
        className={cn(
          "relative h-[100dvh] md:h-[calc(100dvh-40px)] w-full flex flex-col justify-start overflow-hidden transition-colors duration-500 group z-10",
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
              loop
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
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_0%,rgba(0,0,0,0.6)_100%)] pointer-events-none" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/80 via-black/20 to-black/40 pointer-events-none" />
        </div>

        <div
          className="absolute left-0 right-0 w-full max-w-5xl mx-auto px-4 pointer-events-none z-10 flex flex-col items-center bottom-[240px] md:bottom-[280px]"
          style={{
            marginBottom: "env(safe-area-inset-bottom, 0px)",
            gap: "24px",
          }}
        >
          <div className="flex w-auto mx-auto relative z-30 pointer-events-auto">
            <button
              type="button"
              className="group/btn relative px-8 py-4 sm:py-5 overflow-hidden rounded-full font-medium text-sm sm:text-base tracking-[0.2em] text-white transition-all duration-500 active:scale-[0.98] shadow-2xl bg-black/70 border border-white/25"
              onClick={onGetStarted}
              onTouchStart={() => {}}
            >
              <div className="absolute inset-0 bg-white/5 opacity-0 group-hover/btn:opacity-100 transition-opacity duration-500 z-10" />
              <div className="absolute inset-0 ring-1 ring-inset ring-white/20 rounded-full z-[15]" />
              <span className="relative z-20 flex items-center justify-center gap-2 uppercase font-black tracking-widest text-[#FFF]">
                Get Started
                <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5 group-hover/btn:translate-x-1.5 transition-transform duration-500 opacity-90" />
              </span>
            </button>
          </div>
        </div>

        <div
          className="absolute left-0 right-0 w-full mx-auto px-4 z-20 flex justify-center bottom-[110px] sm:bottom-[125px] md:bottom-[135px] pointer-events-auto select-none"
          style={{
            marginBottom: "env(safe-area-inset-bottom, 0px)",
          }}
        >
          <button
            type="button"
            onClick={onJumpToContent}
            aria-label="Jump to next section"
            className="flex items-center justify-center w-11 h-11 text-zinc-400 hover:text-white dark:text-zinc-400 dark:hover:text-white active:scale-90 transition-all duration-200 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-full"
          >
            <ChevronDown size={24} strokeWidth={2.25} />
          </button>
        </div>
      </motion.div>
    );
  },
);
