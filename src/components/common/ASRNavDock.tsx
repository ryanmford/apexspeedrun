import React, { startTransition, useEffect, useState } from "react";
import { MapPin, Trophy, Plus, Home, Users } from "lucide-react";
import { cn, scrollToTopSmooth } from "../../lib/asr-utils";
import { useDataStore } from "../../store/useDataStore";
import { useAppStore } from "../../store/useAppStore";

interface ASRNavDockProps {
  currentView: string;
  setView: (view: string) => void;
  theme: "light" | "dark";
}

const NAV_ITEMS = [
  { id: "home", icon: Home, label: "HOME" },
  { id: "courses", icon: MapPin, label: "COURSES" },
  { id: "submit", icon: Plus, label: "SUBMIT" },
  { id: "rankings", icon: Users, label: "RANKINGS" },
  { id: "hof", icon: Trophy, label: "HOF" },
] as const;

function preloadRouteChunk(itemId: string) {
  if (itemId === "courses") void import("../views/MapCoursesView");
  else if (itemId === "rankings") void import("../views/RankingsView");
  else if (itemId === "hof") void import("../views/ASRHOF");
}

function resolveNavIndex(view: string): number {
  if (view === "home") return 0;
  if (view === "courses" || view === "map") return 1;
  if (
    view === "rankings" ||
    ["players", "teams", "gyms", "regions", "setters"].includes(view)
  ) {
    return 3;
  }
  if (view === "hof") return 4;
  return -1;
}

export const ASRNavDock = React.memo(
  ({ currentView, setView, theme }: ASRNavDockProps) => {
    const isCompact = useAppStore((s) => s.isNavCompact);
    const setIsCompact = useAppStore((s) => s.setIsNavCompact);
    const isKeyboardOpen = useAppStore((s) => s.isKeyboardOpen);
    const setIsKeyboardOpen = useAppStore((s) => s.setIsKeyboardOpen);
    const isMapInspectorOpen = useAppStore((s) => s.isMapInspectorOpen);
    const triggerRefresh = useDataStore((s) => s.triggerRefresh);
    const setIsSubmitModalOpen = useAppStore((s) => s.setIsSubmitModalOpen);

    // Optimistic active tab so the sliding GPU pill responds on frame 0
    const [optimisticView, setOptimisticView] = useState<string | null>(null);

    useEffect(() => {
      setOptimisticView(null);
    }, [currentView]);

    useEffect(() => {
      const isMobileDevice = () =>
        window.innerWidth < 768 ||
        window.matchMedia("(pointer: coarse)").matches;

      const isEditableElement = (el: Element | null) =>
        Boolean(
          el &&
            (el.tagName === "INPUT" ||
              el.tagName === "TEXTAREA" ||
              el.tagName === "SELECT" ||
              (el as HTMLElement).isContentEditable),
        );

      const syncKeyboardState = () => {
        if (!isMobileDevice()) {
          setIsKeyboardOpen(false);
          return;
        }
        const active = document.activeElement;
        if (!isEditableElement(active)) {
          setIsKeyboardOpen(false);
          return;
        }
        if (window.visualViewport) {
          const heightRatio =
            window.visualViewport.height / window.innerHeight;
          setIsKeyboardOpen(heightRatio < 0.85 || isEditableElement(active));
        } else {
          setIsKeyboardOpen(true);
        }
      };

      const handleFocusIn = (e: Event) => {
        if (!isMobileDevice()) {
          setIsKeyboardOpen(false);
          return;
        }
        const target = e.target as Element | null;
        if (isEditableElement(target)) {
          setIsKeyboardOpen(true);
        }
      };

      const handleFocusOut = () => {
        window.requestAnimationFrame(() => {
          if (
            !isEditableElement(document.activeElement) ||
            !isMobileDevice()
          ) {
            setIsKeyboardOpen(false);
          }
        });
      };

      window.addEventListener("focusin", handleFocusIn);
      window.addEventListener("focusout", handleFocusOut);
      window.addEventListener("resize", syncKeyboardState, { passive: true });
      window.visualViewport?.addEventListener("resize", syncKeyboardState);

      return () => {
        window.removeEventListener("focusin", handleFocusIn);
        window.removeEventListener("focusout", handleFocusOut);
        window.removeEventListener("resize", syncKeyboardState);
        window.visualViewport?.removeEventListener("resize", syncKeyboardState);
      };
    }, [setIsKeyboardOpen]);

    useEffect(() => {
      if (
        !document.activeElement ||
        !["INPUT", "TEXTAREA", "SELECT"].includes(
          document.activeElement.tagName,
        )
      ) {
        setIsKeyboardOpen(false);
      }
    }, [currentView, setIsKeyboardOpen]);

    useEffect(() => {
      let lastScrollY = window.scrollY;
      let ticking = false;

      const performScrollCheck = (currentScrollY: number) => {
        if (!ticking) {
          window.requestAnimationFrame(() => {
            if (currentScrollY > lastScrollY && currentScrollY > 150) {
              setIsCompact(true);
            } else if (
              currentScrollY < lastScrollY - 10 ||
              currentScrollY < 150
            ) {
              setIsCompact(false);
            }
            lastScrollY = currentScrollY;
            ticking = false;
          });
          ticking = true;
        }
      };

      const handleScroll = () => performScrollCheck(window.scrollY);
      const handleCustomScroll = (e: Event) => {
        const ce = e as CustomEvent<{ scrollTop: number }>;
        if (ce.detail && typeof ce.detail.scrollTop === "number") {
          performScrollCheck(ce.detail.scrollTop);
        }
      };

      window.addEventListener("scroll", handleScroll, { passive: true });
      window.addEventListener("asr-scroll", handleCustomScroll, {
        passive: true,
      });
      return () => {
        window.removeEventListener("scroll", handleScroll);
        window.removeEventListener("asr-scroll", handleCustomScroll);
      };
    }, [setIsCompact]);

    const effectiveView = optimisticView ?? currentView;
    const activeIndex = resolveNavIndex(effectiveView);
    const isHidden = isKeyboardOpen || isMapInspectorOpen;

    return (
      <div
        className={cn(
          "md:hidden fixed left-1/2 -translate-x-1/2 z-[100] px-4 w-full max-w-[392px] pointer-events-none transition-[transform,opacity] duration-200 ease-out flex justify-center items-center",
          isHidden
            ? "translate-y-24 opacity-0 pointer-events-none"
            : "translate-y-0 opacity-100",
        )}
        style={{
          bottom: "max(16px, calc(env(safe-area-inset-bottom, 0px) - 6px))",
          height: "58px",
        }}
      >
        <div
          data-compact={isCompact ? "true" : "false"}
          className="asr-dock-shell relative group pointer-events-auto w-full"
        >
          <nav
            aria-label="Mobile navigation"
            className={cn(
              "relative grid grid-cols-5 items-center rounded-full border backdrop-blur-2xl p-1",
              theme === "dark"
                ? "bg-zinc-900/75 border-white/10 shadow-[0_20px_40px_rgba(0,0,0,0.55)]"
                : "bg-white/85 border-black/[0.06] shadow-[0_20px_40px_rgba(0,0,0,0.12)]",
            )}
          >
            {/* Single GPU-composited sliding spring pill (zero motion layoutId) */}
            <div
              aria-hidden="true"
              className={cn(
                "asr-dock-pill pointer-events-none absolute top-1 bottom-1 left-1 rounded-full",
                theme === "dark" ? "bg-blue-500/18" : "bg-blue-500/12",
                activeIndex < 0 ? "opacity-0" : "opacity-100",
              )}
              style={{
                width: "calc((100% - 8px) / 5)",
                transform: `translate3d(${Math.max(0, activeIndex) * 100}%, 0, 0)`,
              }}
            />

            {NAV_ITEMS.map((item, idx) => {
              const isActive = idx === activeIndex;
              const Icon = item.icon;

              return (
                <button
                  key={item.id}
                  type="button"
                  aria-label={`View ${item.label}`}
                  aria-current={isActive ? "page" : undefined}
                  onMouseEnter={() => preloadRouteChunk(item.id)}
                  onFocus={() => preloadRouteChunk(item.id)}
                  onTouchStart={() => preloadRouteChunk(item.id)}
                  onClick={() => {
                    if (item.id === "submit") {
                      setIsSubmitModalOpen(true);
                      return;
                    }
                    if (isActive || (item.id === "hof" && currentView === "hof")) {
                      if (item.id === "courses") {
                        setIsCompact(false);
                        triggerRefresh();
                        return;
                      }
                      scrollToTopSmooth();
                      if (window.scrollY < 40) {
                        triggerRefresh();
                      }
                    } else {
                      setOptimisticView(item.id);
                      startTransition(() => {
                        setView(item.id);
                      });
                    }
                  }}
                  style={{ WebkitTapHighlightColor: "transparent" }}
                  className={cn(
                    "relative z-10 flex flex-col items-center justify-center h-12 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 cursor-pointer active:scale-90 transition-transform duration-150",
                  )}
                >
                  <div
                    className={cn(
                      "flex flex-col items-center justify-center transition-transform duration-200 pointer-events-none",
                      isActive ? "-translate-y-[1px] text-blue-500" : theme === "dark" ? "text-zinc-400" : "text-zinc-500",
                    )}
                  >
                    <Icon
                      size={item.id === "submit" ? 24 : 21}
                      strokeWidth={
                        item.id === "submit" && !isActive
                          ? 2.5
                          : isActive
                            ? 2.5
                            : 2
                      }
                      className={cn(
                        "transition-shadow duration-200",
                        isActive && theme === "dark"
                          ? "drop-shadow-[0_0_8px_rgba(59,130,246,0.65)]"
                          : "",
                      )}
                    />
                  </div>
                </button>
              );
            })}
          </nav>
        </div>
      </div>
    );
  },
);
