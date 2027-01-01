import React, { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { MapPin, Trophy } from "lucide-react";
import { cn } from "../../../lib/asr-utils";
import { preloadRouteChunk } from "../../../lib/route-preload";
import { useAppStore } from "../../../store/useAppStore";
import { useDataStore } from "../../../store/useDataStore";
import { CountUp } from "../../common/CountUp";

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
  localSrc: `/${slug}.mp4?v=2`,
  fallbackSrc: `${RAW_HERO_BASE}/${slug}.mp4?v=2`,
  posterSrc: `/posters/${slug}.webp?v=2`,
}));

const HERO_CROSSFADE_MS = 320;
const HERO_CROSSFADE_LEAD_S = 0.35;

function primeMutedInlineVideo(el: HTMLVideoElement | null): void {
  if (!el) return;
  el.defaultMuted = true;
  el.muted = true;
  el.playsInline = true;
  el.setAttribute("muted", "");
  el.setAttribute("playsinline", "");
  el.setAttribute("webkit-playsinline", "");
}

function computeShouldSuppressHeroVideo(): boolean {
  if (typeof window === "undefined") return false;
  const reduced = Boolean(
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
  );
  const nav = navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  };
  const conn = nav?.connection;
  const isVerySlow2G =
    conn?.effectiveType === "slow-2g" || conn?.effectiveType === "2g";
  return reduced || Boolean(conn?.saveData) || isVerySlow2G;
}

interface HomeHeroProps {
  theme: "light" | "dark";
  onGetStarted: () => void;
}

export const HomeHero = React.memo(
  ({ theme, onGetStarted }: HomeHeroProps) => {
    const navigate = useNavigate();
    const kpiStats = useDataStore((s) => s.kpiStats);
    const isVideoModalOpen = useAppStore((s) => Boolean(s.playingVideoUrl));
    const [failedSources, setFailedSources] = React.useState<string[]>([]);

    const initialIdx = React.useMemo(() => {
      const key = "asr_hero_video_index";
      let nextIndex = 0;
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
      } catch {
        // safe fallback
      }
      return nextIndex;
    }, []);

    React.useEffect(() => {
      try {
        sessionStorage.setItem("asr_hero_video_index", String(initialIdx));
      } catch {
        // safe fallback
      }
    }, [initialIdx]);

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

    const getNextWorkingIdx = React.useCallback(
      (currentIdx: number): number | null => {
        if (workingEntries.length <= 1) return null;
        const pos = workingEntries.findIndex((e) => e.idx === currentIdx);
        const next = workingEntries[(pos + 1) % workingEntries.length];
        return next ? next.idx : null;
      },
      [workingEntries],
    );

    const [activeSlot, setActiveSlot] = React.useState<0 | 1>(0);
    const [slotIndices, setSlotIndices] = React.useState<[number, number | null]>([
      initialIdx,
      null,
    ]);
    const [hasFirstFrame, setHasFirstFrame] = React.useState(false);
    const [videoHydrated, setVideoHydrated] = React.useState(false);
    const [shouldSuppressVideo, setShouldSuppressVideo] = React.useState<boolean>(
      computeShouldSuppressHeroVideo,
    );

    // Defer downloading 2.9–4.5MB hero MP4s until after initial LCP poster & snapshot-directory paint
    React.useEffect(() => {
      if (shouldSuppressVideo) return;
      let cancelled = false;
      const activate = () => {
        if (!cancelled) setVideoHydrated(true);
      };
      const win = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      };
      if (typeof win.requestIdleCallback === "function") {
        const idleId = win.requestIdleCallback(activate, { timeout: 650 });
        return () => {
          cancelled = true;
          win.cancelIdleCallback?.(idleId);
        };
      }
      const timerId = window.setTimeout(activate, 350);
      return () => {
        cancelled = true;
        window.clearTimeout(timerId);
      };
    }, [shouldSuppressVideo]);

    const slot0Ref = React.useRef<HTMLVideoElement | null>(null);
    const slot1Ref = React.useRef<HTMLVideoElement | null>(null);
    const setSlot0Node = React.useCallback((el: HTMLVideoElement | null) => {
      slot0Ref.current = el;
      primeMutedInlineVideo(el);
    }, []);
    const setSlot1Node = React.useCallback((el: HTMLVideoElement | null) => {
      slot1Ref.current = el;
      primeMutedInlineVideo(el);
    }, []);

    const heroContainerRef = React.useRef<HTMLDivElement>(null);
    const isHeroVisibleRef = React.useRef(true);
    const reducedMotionRef = React.useRef(shouldSuppressVideo);
    reducedMotionRef.current = shouldSuppressVideo;
    const isVideoModalOpenRef = React.useRef(isVideoModalOpen);
    isVideoModalOpenRef.current = isVideoModalOpen;
    const isTransitioningRef = React.useRef(false);
    const pendingTimersRef = React.useRef<Set<number>>(new Set());
    const activeSlotRef = React.useRef<0 | 1>(0);
    activeSlotRef.current = activeSlot;

    React.useEffect(() => {
      const timers = pendingTimersRef.current;
      return () => {
        timers.forEach((id) => window.clearTimeout(id));
        timers.clear();
      };
    }, []);

    const getMediaForIdx = React.useCallback(
      (idx: number | null) => {
        if (idx === null) return null;
        const preferred = HERO_VIDEO_ENTRIES[idx] || HERO_VIDEO_ENTRIES[0];
        const preferredSrc = resolveWorkingSrc(preferred);
        if (preferredSrc) {
          return { idx, src: preferredSrc, posterSrc: preferred.posterSrc };
        }
        if (workingEntries.length > 0) return workingEntries[0];
        return { idx, src: null, posterSrc: preferred.posterSrc };
      },
      [resolveWorkingSrc, workingEntries],
    );

    const slot0Media = useMemo(
      () => getMediaForIdx(slotIndices[0]),
      [getMediaForIdx, slotIndices],
    );
    const slot1Media = useMemo(
      () => getMediaForIdx(slotIndices[1]),
      [getMediaForIdx, slotIndices],
    );
    const activeMedia = activeSlot === 0 ? slot0Media : slot1Media;

    const getSlotRef = React.useCallback(
      (slot: 0 | 1) => (slot === 0 ? slot0Ref.current : slot1Ref.current),
      [],
    );

    // Arm standby slot ONLY after active slot paints its first frame (preserves LCP)
    const armStandbySlot = React.useCallback(
      (currentActiveSlot: 0 | 1, currentIdx: number) => {
        const nextIdx = getNextWorkingIdx(currentIdx);
        if (nextIdx === null) return;
        setSlotIndices((prev) => {
          const standby: 0 | 1 = currentActiveSlot === 0 ? 1 : 0;
          if (prev[standby] === nextIdx) return prev;
          const next: [number, number | null] = [...prev] as [number, number | null];
          next[standby] = nextIdx;
          return next;
        });
      },
      [getNextWorkingIdx],
    );

    const triggerCrossfade = React.useCallback(
      (fromSlot: 0 | 1) => {
        if (isTransitioningRef.current || workingEntries.length <= 1) return;
        const toSlot: 0 | 1 = fromSlot === 0 ? 1 : 0;
        const nextVideo = getSlotRef(toSlot);
        const currentVideo = getSlotRef(fromSlot);
        const currentIdx = slotIndices[fromSlot];
        const standbyIdx = slotIndices[toSlot];
        const targetIdx =
          standbyIdx !== null
            ? standbyIdx
            : currentIdx !== null
              ? getNextWorkingIdx(currentIdx)
              : null;

        if (targetIdx === null) return;
        isTransitioningRef.current = true;

        try {
          sessionStorage.setItem("asr_hero_video_index", String(targetIdx));
        } catch {
          // Ignore sessionStorage restrictions
        }

        const commitSwap = () => {
          setActiveSlot(toSlot);
          const swapTimer = window.setTimeout(() => {
            pendingTimersRef.current.delete(swapTimer);
            if (currentVideo) {
              currentVideo.pause();
              try {
                currentVideo.currentTime = 0;
              } catch {
                // ignore seek errors
              }
            }
            const queuedIdx = getNextWorkingIdx(targetIdx);
            setSlotIndices((prev) => {
              const updated: [number, number | null] = [...prev] as [
                number,
                number | null,
              ];
              updated[fromSlot] = queuedIdx;
              return updated;
            });
            isTransitioningRef.current = false;
          }, HERO_CROSSFADE_MS + 40);
          pendingTimersRef.current.add(swapTimer);
        };

        if (
          nextVideo &&
          !reducedMotionRef.current &&
          !isVideoModalOpenRef.current &&
          isHeroVisibleRef.current
        ) {
          primeMutedInlineVideo(nextVideo);
          try {
            if (nextVideo.currentTime > 0.1) nextVideo.currentTime = 0;
          } catch {
            // ignore
          }
          const playPromise = nextVideo.play();
          const onReadyToReveal = () => {
            const vWithRvfc = nextVideo as HTMLVideoElement & {
              requestVideoFrameCallback?: (cb: () => void) => number;
            };
            if (typeof vWithRvfc.requestVideoFrameCallback === "function") {
              let done = false;
              const fallbackTimer = window.setTimeout(() => {
                pendingTimersRef.current.delete(fallbackTimer);
                if (!done) {
                  done = true;
                  commitSwap();
                }
              }, 140);
              pendingTimersRef.current.add(fallbackTimer);
              vWithRvfc.requestVideoFrameCallback(() => {
                if (!done) {
                  done = true;
                  window.clearTimeout(fallbackTimer);
                  pendingTimersRef.current.delete(fallbackTimer);
                  commitSwap();
                }
              });
            } else {
              commitSwap();
            }
          };
          if (playPromise && typeof playPromise.then === "function") {
            playPromise.then(onReadyToReveal).catch(commitSwap);
          } else {
            onReadyToReveal();
          }
        } else {
          commitSwap();
        }
      },
      [workingEntries.length, getSlotRef, slotIndices, getNextWorkingIdx],
    );

    const activeSrc = activeSlot === 0 ? slot0Media?.src : slot1Media?.src;

    // Kick off active video whenever videoHydrated flips true, activeSlot changes, or ASRVideoModal closes
    React.useEffect(() => {
      if (!videoHydrated || shouldSuppressVideo) return;
      const video = getSlotRef(activeSlot);
      if (!video || !activeSrc) return;
      primeMutedInlineVideo(video);
      if (isVideoModalOpen) {
        if (!video.paused) video.pause();
        return;
      }
      if (
        isHeroVisibleRef.current &&
        (typeof document === "undefined" ||
          document.visibilityState === "visible")
      ) {
        if (video.paused) video.play()?.catch(() => {});
      }
    }, [
      videoHydrated,
      shouldSuppressVideo,
      isVideoModalOpen,
      activeSlot,
      activeSrc,
      getSlotRef,
    ]);

    React.useEffect(() => {
      const container = heroContainerRef.current;
      const mq =
        typeof window !== "undefined" && window.matchMedia
          ? window.matchMedia("(prefers-reduced-motion: reduce)")
          : null;
      const nav =
        typeof navigator !== "undefined"
          ? (navigator as Navigator & {
              connection?: {
                saveData?: boolean;
                effectiveType?: string;
                addEventListener?: (type: string, cb: () => void) => void;
                removeEventListener?: (type: string, cb: () => void) => void;
              };
            })
          : null;
      const conn = nav?.connection;

      const syncPlayback = () => {
        const video = getSlotRef(activeSlotRef.current);
        if (!video) return;
        const shouldPlay =
          !reducedMotionRef.current &&
          !isVideoModalOpenRef.current &&
          isHeroVisibleRef.current &&
          (typeof document === "undefined" ||
            document.visibilityState === "visible");
        if (shouldPlay) {
          primeMutedInlineVideo(video);
          if (video.paused) video.play()?.catch(() => {});
        } else if (!video.paused) {
          video.pause();
        }
      };

      const refreshSuppression = () => {
        const suppressed = computeShouldSuppressHeroVideo();
        reducedMotionRef.current = suppressed;
        setShouldSuppressVideo(suppressed);
        if (suppressed) {
          setHasFirstFrame(false);
        }
        syncPlayback();
      };

      mq?.addEventListener?.("change", refreshSuppression);
      conn?.addEventListener?.("change", refreshSuppression);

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

      let resumeTimer: number | null = null;
      const onVisibilityOrResume = () => {
        syncPlayback();
        if (
          typeof document !== "undefined" &&
          document.visibilityState === "visible"
        ) {
          if (resumeTimer !== null) window.clearTimeout(resumeTimer);
          resumeTimer = window.setTimeout(() => {
            resumeTimer = null;
            syncPlayback();
          }, 160);
        }
      };

      // Unlock Low Power Mode / strict in-app WebView autoplay on first user gesture
      let gestureUnlocked = false;
      const detachGestureListeners = () => {
        window.removeEventListener("pointerdown", onFirstGesture);
        window.removeEventListener("touchstart", onFirstGesture);
        window.removeEventListener("keydown", onFirstGesture);
      };
      function onFirstGesture() {
        if (gestureUnlocked) return;
        const video = getSlotRef(activeSlotRef.current);
        if (!video) return;
        if (!video.paused) {
          gestureUnlocked = true;
          detachGestureListeners();
          return;
        }
        syncPlayback();
        if (!video.paused) {
          gestureUnlocked = true;
          detachGestureListeners();
        }
      }

      document.addEventListener("visibilitychange", onVisibilityOrResume);
      window.addEventListener("pageshow", onVisibilityOrResume);
      window.addEventListener("focus", onVisibilityOrResume);
      window.addEventListener("pointerdown", onFirstGesture, { passive: true });
      window.addEventListener("touchstart", onFirstGesture, { passive: true });
      window.addEventListener("keydown", onFirstGesture, { passive: true });

      return () => {
        if (resumeTimer !== null) window.clearTimeout(resumeTimer);
        observer?.disconnect();
        mq?.removeEventListener?.("change", refreshSuppression);
        conn?.removeEventListener?.("change", refreshSuppression);
        document.removeEventListener("visibilitychange", onVisibilityOrResume);
        window.removeEventListener("pageshow", onVisibilityOrResume);
        window.removeEventListener("focus", onVisibilityOrResume);
        detachGestureListeners();
      };
    }, [getSlotRef, videoHydrated]);

    const handleSlotError = React.useCallback((failedSrc: string | null) => {
      if (!failedSrc) return;
      setFailedSources((prev) =>
        prev.includes(failedSrc) ? prev : [...prev, failedSrc],
      );
    }, []);

    const handleSlotPlaying = React.useCallback(
      (slot: 0 | 1, idx: number | null) => {
        if (slot !== activeSlotRef.current) return;
        setHasFirstFrame(true);
        if (idx !== null) {
          armStandbySlot(slot, idx);
        }
      },
      [armStandbySlot],
    );

    const handleSlotTimeUpdate = React.useCallback(
      (slot: 0 | 1, e: React.SyntheticEvent<HTMLVideoElement>) => {
        if (slot !== activeSlotRef.current || workingEntries.length <= 1) return;
        const v = e.currentTarget;
        if (
          Number.isFinite(v.duration) &&
          v.duration > 1.2 &&
          v.duration - v.currentTime <= HERO_CROSSFADE_LEAD_S
        ) {
          triggerCrossfade(slot);
        }
      },
      [workingEntries.length, triggerCrossfade],
    );

    const hasHeroKpi = Boolean(kpiStats && kpiStats.courses > 0);
    const posterSrc = activeMedia?.posterSrc || HERO_VIDEO_ENTRIES[0].posterSrc;
    const isDark = theme === "dark";

    return (
      <div
        ref={heroContainerRef}
        data-hero-theme={theme}
        className={cn(
          "relative h-[82vh] h-[82dvh] min-h-[500px] md:h-[calc(100vh-44px)] md:h-[calc(100dvh-44px)] w-full flex flex-col justify-end overflow-hidden z-10",
          isDark ? "bg-[#0A0A0A]" : "bg-[#FAFAFA]",
        )}
      >
        <div
          className={cn(
            "absolute inset-0 z-0",
            isDark ? "bg-black" : "bg-[#FAFAFA]",
          )}
        >
          {!shouldSuppressVideo &&
            videoHydrated &&
            ([0, 1] as const).map((slot) => {
              const media = slot === 0 ? slot0Media : slot1Media;
              const setNode = slot === 0 ? setSlot0Node : setSlot1Node;
              const isActive = activeSlot === slot;
              if (!media?.src) return null;
              return (
                <video
                  key={`hero-slot-${slot}`}
                  ref={setNode}
                  src={media.src}
                  preload={isActive ? "auto" : "metadata"}
                  autoPlay={isActive}
                  playsInline
                  muted
                  loop={workingEntries.length <= 1}
                  onCanPlay={(e) => {
                    if (
                      isActive &&
                      !reducedMotionRef.current &&
                      !isVideoModalOpenRef.current &&
                      isHeroVisibleRef.current &&
                      e.currentTarget.paused
                    ) {
                      primeMutedInlineVideo(e.currentTarget);
                      e.currentTarget.play()?.catch(() => {});
                    }
                  }}
                  onPlaying={() => handleSlotPlaying(slot, media.idx)}
                  onLoadedData={() => {
                    if (isActive && !reducedMotionRef.current) {
                      setHasFirstFrame(true);
                    }
                  }}
                  onTimeUpdate={(e) => handleSlotTimeUpdate(slot, e)}
                  onEnded={() => {
                    if (isActive && workingEntries.length > 1) {
                      triggerCrossfade(slot);
                    }
                  }}
                  onError={() => handleSlotError(media.src)}
                  style={{ transitionDuration: `${HERO_CROSSFADE_MS}ms` }}
                  className={cn(
                    "absolute inset-0 w-full h-full object-cover transition-opacity ease-out pointer-events-none",
                    // Never use opacity-0 on standby WebKit <video> or iOS throttles frame decode
                    isActive
                      ? isDark
                        ? "opacity-80 z-[2]"
                        : "opacity-[0.70] contrast-[1.05] saturate-[1.04] z-[2]"
                      : "opacity-[0.01] z-[1]",
                  )}
                />
              );
            })}
          {/* Dedicated LCP poster sits ABOVE visible video slots (z-[3]) so iOS WebKit decodes frames immediately, then fades out once first frame paints */}
          <img
            src={posterSrc}
            alt=""
            aria-hidden="true"
            fetchPriority="high"
            className={cn(
              "absolute inset-0 z-[3] w-full h-full object-cover transition-opacity duration-500 pointer-events-none",
              !shouldSuppressVideo && hasFirstFrame && activeMedia?.src
                ? "opacity-0"
                : isDark
                  ? "opacity-80"
                  : "opacity-[0.70] contrast-[1.05] saturate-[1.04]",
            )}
          />
          {isDark ? (
            <>
              <div className="absolute inset-0 z-[4] bg-[radial-gradient(ellipse_at_center,transparent_0%,rgba(0,0,0,0.65)_100%)] pointer-events-none" />
              <div className="absolute inset-0 z-[4] bg-gradient-to-b from-black/75 via-black/25 to-black/85 pointer-events-none" />
            </>
          ) : (
            <>
              {/* 3-Zone Asymmetric Daylight Scrim: seamless borderless top header feather -> clear upper-mid athlete action window -> crisp lower headline/ticker wash */}
              <div className="absolute inset-0 z-[4] bg-[linear-gradient(180deg,rgba(250,250,250,0.78)_0%,rgba(250,250,250,0.26)_18%,rgba(250,250,250,0.16)_44%,rgba(250,250,250,0.84)_70%,rgba(250,250,250,0.98)_100%)] pointer-events-none" />
              <div className="absolute inset-0 z-[4] bg-[radial-gradient(ellipse_85%_55%_at_50%_78%,rgba(250,250,250,0.82)_0%,rgba(250,250,250,0)_100%)] pointer-events-none" />
            </>
          )}
        </div>

        {/* Center-Lower Headline, Live Stats & Dual Action CTAs */}
        <div className="relative z-20 w-full max-w-4xl mx-auto px-4 sm:px-5 pb-8 sm:pb-12 md:pb-[72px] flex flex-col items-center text-center gap-4 sm:gap-6 pointer-events-none">
          <div className="flex flex-col items-center gap-2 sm:gap-2.5 w-full">
            <h1
              className={cn(
                "font-display text-4xl xs:text-5xl sm:text-6xl md:text-7xl font-black uppercase tracking-tight leading-[0.95] max-w-3xl [text-wrap:balance]",
                isDark
                  ? "text-white drop-shadow-[0_4px_24px_rgba(0,0,0,0.65)]"
                  : "text-zinc-950 drop-shadow-[0_1px_12px_rgba(255,255,255,0.85)]",
              )}
            >
              LVL 1-100 SPEED PARKOUR COURSES
            </h1>
            <p
              className={cn(
                "font-mono text-[10px] xs:text-[11px] sm:text-xs font-bold uppercase tracking-[0.08em] xs:tracking-[0.12em] sm:tracking-[0.2em] whitespace-nowrap tabular-nums max-w-full",
                isDark
                  ? "text-zinc-200/90 drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)]"
                  : "text-zinc-700",
              )}
            >
              {hasHeroKpi && kpiStats ? (
                <>
                  <CountUp
                    end={kpiStats.courses}
                    sessionKey="home:hero:courses"
                    reserveSlotWidth
                  />{" "}
                  COURSES{" "}
                  <span
                    aria-hidden="true"
                    className={isDark ? "text-zinc-500" : "text-zinc-400"}
                  >
                    /
                  </span>{" "}
                  <CountUp
                    end={kpiStats.cities}
                    sessionKey="home:hero:cities"
                    reserveSlotWidth
                  />{" "}
                  CITIES{" "}
                  <span
                    aria-hidden="true"
                    className={isDark ? "text-zinc-500" : "text-zinc-400"}
                  >
                    /
                  </span>{" "}
                  <CountUp
                    end={kpiStats.countries}
                    sessionKey="home:hero:countries"
                    reserveSlotWidth
                  />{" "}
                  COUNTRIES
                </>
              ) : (
                "YOU VS. THE COURSE. VERIFIED ON VIDEO."
              )}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 w-full max-w-md sm:max-w-none pointer-events-auto">
            <button
              type="button"
              onPointerEnter={() => preloadRouteChunk("courses")}
              onFocus={() => preloadRouteChunk("courses")}
              onTouchStart={() => preloadRouteChunk("courses")}
              onClick={() => navigate("/courses")}
              className={cn(
                "w-full sm:w-auto min-h-[48px] px-7 py-3.5 rounded-full border bg-orange-600 hover:bg-orange-500 text-white text-xs sm:text-sm font-black uppercase tracking-[0.14em] inline-flex items-center justify-center gap-2 transition-[background-color,border-color,color,transform] duration-150 transform-gpu backface-hidden active:scale-[0.98] outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2 cursor-pointer",
                isDark
                  ? "border-orange-300/25 shadow-[0_10px_28px_rgba(214,83,23,0.32)] focus-visible:ring-offset-black"
                  : "border-orange-700/20 shadow-[0_10px_26px_rgba(214,83,23,0.26)] focus-visible:ring-offset-[#FAFAFA]",
              )}
            >
              <MapPin size={16} strokeWidth={2.5} />
              <span>Explore Map</span>
            </button>

            <button
              type="button"
              onPointerEnter={() => preloadRouteChunk("rankings")}
              onFocus={() => preloadRouteChunk("rankings")}
              onTouchStart={() => preloadRouteChunk("rankings")}
              onClick={() => navigate("/rankings")}
              className={cn(
                "w-full sm:w-auto min-h-[48px] px-7 py-3.5 rounded-full border sm:backdrop-blur-sm text-xs sm:text-sm font-black uppercase tracking-[0.14em] inline-flex items-center justify-center gap-2 transition-[background-color,border-color,color,transform] duration-150 transform-gpu backface-hidden active:scale-[0.98] outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2 cursor-pointer",
                isDark
                  ? "bg-black/70 hover:bg-black/85 border-white/25 hover:border-white/40 text-white shadow-xl focus-visible:ring-offset-black"
                  : "bg-white/92 hover:bg-white border-black/15 hover:border-black/30 text-zinc-950 shadow-[0_8px_24px_rgba(0,0,0,0.08)] focus-visible:ring-offset-[#FAFAFA]",
              )}
            >
              <Trophy size={16} strokeWidth={2.5} />
              <span>See Stats</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onGetStarted}
            className={cn(
              "pointer-events-auto min-h-[44px] px-3 text-[11px] font-black uppercase tracking-[0.18em] underline underline-offset-4 transition-colors transform-gpu backface-hidden outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-lg cursor-pointer",
              isDark
                ? "text-zinc-200/85 hover:text-white decoration-white/40 hover:decoration-white"
                : "text-zinc-700 hover:text-zinc-950 decoration-zinc-400 hover:decoration-zinc-950",
            )}
          >
            How it works
          </button>
        </div>
      </div>
    );
  },
);
