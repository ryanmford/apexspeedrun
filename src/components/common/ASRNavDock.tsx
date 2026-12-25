import React, { startTransition, useEffect, useState } from "react";
import { MapPin, Trophy, Plus, Home, Search } from "lucide-react";
import { cn, scrollToTopSmooth } from "../../lib/asr-utils";
import { useDataStore } from "../../store/useDataStore";
import { useAppStore } from "../../store/useAppStore";
import { preloadRouteChunk } from "../../lib/route-preload";
import { useLocalReceiptsSummary } from "../../hooks/useLocalReceiptsSummary";

interface ASRNavDockProps {
  currentView: string;
  setView: (view: string) => void;
  theme: "light" | "dark";
}

const NAV_ITEMS = [
  { id: "home", icon: Home, label: "Home" },
  { id: "courses", icon: MapPin, label: "Map" },
  { id: "submit", icon: Plus, label: "Submit" },
  { id: "rankings", icon: Trophy, label: "Stats" },
  { id: "search", icon: Search, label: "Search" },
] as const;

function resolveNavIndex(view: string, isSearchOpen: boolean): number {
  if (isSearchOpen) return 4;
  if (view === "home") return 0;
  if (view === "courses" || view === "map") return 1;
  if (
    view === "rankings" ||
    view === "stats" ||
    view === "hof" ||
    ["players", "teams", "gyms", "regions", "setters"].includes(view)
  ) {
    return 3;
  }
  return -1;
}

export const ASRNavDock = React.memo(
  ({ currentView, setView, theme }: ASRNavDockProps) => {
    const isCompact = useAppStore((s) => s.isNavCompact);
    const setIsCompact = useAppStore((s) => s.setIsNavCompact);
    const isKeyboardOpen = useAppStore((s) => s.isKeyboardOpen);
    const setIsKeyboardOpen = useAppStore((s) => s.setIsKeyboardOpen);
    const isSearchOpen = useAppStore((s) => s.isSearchOpen);
    const setIsSearchOpen = useAppStore((s) => s.setIsSearchOpen);
    const triggerRefresh = useDataStore((s) => s.triggerRefresh);
    const triggerMapReset = useAppStore((s) => s.triggerMapReset);
    const openSubmitModal = useAppStore((s) => s.openSubmitModal);
    const { indicatorTone, summary } = useLocalReceiptsSummary();
    const submitAriaLabel =
      summary.rejected > 0
        ? "Submit Run or Course — action needed on submission"
        : summary.pending > 0
          ? "Submit Run or Course — submission pending audit"
          : summary.approved > 0
            ? "Submit Run or Course — submission verified live"
            : "Submit Run or Course";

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
    const activeIndex = resolveNavIndex(effectiveView, isSearchOpen);
    const isHidden = isKeyboardOpen && !isSearchOpen;

    return (
      <div
        data-asr-no-page-zoom="true"
        className={cn(
          "md:hidden fixed left-1/2 -translate-x-1/2 z-[100] px-4 w-full max-w-[360px] pointer-events-none transition-[transform,opacity] duration-200 ease-out flex justify-center items-center",
          isHidden
            ? "translate-y-24 opacity-0 pointer-events-none"
            : "translate-y-0 opacity-100",
        )}
        style={{
          bottom: "max(16px, calc(env(safe-area-inset-bottom, 0px) - 6px))",
          height: "54px",
        }}
      >
        <div
          data-compact={isCompact ? "true" : "false"}
          className="asr-dock-shell relative group pointer-events-auto w-full"
        >
          <nav
            aria-label="Mobile navigation"
            className={cn(
              "relative grid grid-cols-5 items-center rounded-full border p-1 touch-none",
              theme === "dark"
                ? "bg-zinc-950/95 border-white/12 shadow-[0_16px_32px_rgba(0,0,0,0.55)]"
                : "bg-white/95 border-black/[0.12] shadow-[0_16px_32px_rgba(0,0,0,0.12)]",
            )}
          >
            {/* Single GPU-composited sliding spring pill (zero motion layoutId) */}
            <div
              aria-hidden="true"
              className={cn(
                "asr-dock-pill pointer-events-none absolute top-1 bottom-1 left-1 rounded-full",
                theme === "dark"
                  ? "bg-orange-500/[0.13] ring-1 ring-inset ring-orange-400/22"
                  : "bg-orange-500/[0.10] ring-1 ring-inset ring-orange-500/20",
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
              const isActionTrigger = item.id === "submit" || item.id === "search";

              return (
                <button
                  key={item.id}
                  type="button"
                  aria-label={
                    item.id === "search"
                      ? "Open Global Search"
                      : item.id === "submit"
                        ? submitAriaLabel
                        : `View ${item.label}`
                  }
                  aria-current={!isActionTrigger && isActive ? "page" : undefined}
                  aria-expanded={item.id === "search" ? isSearchOpen : undefined}
                  onMouseEnter={() => {
                    if (!isActionTrigger) preloadRouteChunk(item.id);
                  }}
                  onFocus={() => {
                    if (!isActionTrigger) preloadRouteChunk(item.id);
                  }}
                  onTouchStart={() => {
                    if (!isActionTrigger) preloadRouteChunk(item.id);
                  }}
                  onClick={() => {
                    if (item.id === "submit") {
                      setIsSearchOpen(false);
                      openSubmitModal(
                        summary.rejected > 0 ? { showReceipts: true } : null,
                      );
                      return;
                    }
                    if (item.id === "search") {
                      setIsSearchOpen(!isSearchOpen);
                      return;
                    }
                    if (isSearchOpen) {
                      setIsSearchOpen(false);
                    }
                    if (isActive && !isSearchOpen) {
                      if (item.id === "courses") {
                        setIsCompact(false);
                        triggerMapReset();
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
                    "relative z-10 flex items-center justify-center h-11 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500 cursor-pointer active:scale-90 transition-transform duration-150",
                  )}
                >
                  <div
                    className={cn(
                      "flex items-center justify-center transition-transform duration-200 pointer-events-none",
                      item.id === "submit"
                        ? "relative w-9 h-9 rounded-full bg-orange-600 text-white shadow-[0_4px_12px_rgba(244,121,47,0.32)]"
                        : isActive
                          ? theme === "dark"
                            ? "text-orange-400"
                            : "text-orange-600"
                          : theme === "dark"
                            ? "text-zinc-300"
                            : "text-zinc-600",
                    )}
                  >
                    <Icon
                      size={item.id === "submit" ? 20 : 20}
                      strokeWidth={
                        item.id === "submit" || isActive ? 2.5 : 2
                      }
                      className={cn(
                        "transition-shadow duration-200",
                        item.id !== "submit" && isActive && theme === "dark"
                          ? "drop-shadow-[0_0_6px_rgba(244,121,47,0.38)]"
                          : "",
                      )}
                    />
                    {item.id === "submit" && indicatorTone && (
                      <span
                        aria-hidden="true"
                        className={cn(
                          "absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full ring-2",
                          theme === "dark" ? "ring-zinc-950" : "ring-white",
                          indicatorTone === "rose"
                            ? "bg-rose-500"
                            : indicatorTone === "emerald"
                              ? "bg-emerald-500"
                              : "bg-amber-400",
                        )}
                      />
                    )}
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
