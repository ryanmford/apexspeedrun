import React, { useEffect, useRef, useState } from "react";
import {
  Moon,
  Sun,
  Search,
  Plus,
  ChevronDown,
  ArrowUpRight,
  Check,
} from "lucide-react";
import {
  CONFIG,
  buildApwEntityPath,
  buildSisterAppUrl,
  buildSkillRunEntityPath,
  cn,
  getSearchShortcutLabel,
  trackEvent,
} from "../../lib/asr-utils";
import { appendEcosystemUtm } from "../../lib/promo-policy";
import { ASRLogoMark } from "./ASRLogoMark";
import { PWAInstallButton } from "./PWAInstallButton";
import { useAppStore } from "../../store/useAppStore";
import { preloadRouteChunk } from "../../lib/route-preload";
import { useLocalReceiptsSummary } from "../../hooks/useLocalReceiptsSummary";

interface ASRHeaderProps {
  theme: "light" | "dark";
  setTheme: (theme: "light" | "dark") => void;
  eventType?: "all-time" | "2026";
  setEventType?: (type: "all-time" | "2026") => void;
  currentView: string;
  onNavigateView: (view: string) => void;
  hideTabs?: boolean;
  centerSlot?: React.ReactNode;
  isTransparent?: boolean;
  overHero?: boolean;
  overDarkHero?: boolean;
  activeEntitySlug?: string | null;
  activeEntityType?: string | null;
  activeEntityName?: string | null;
  activeEntityCountry?: string | null;
  activeEntityCity?: string | null;
}

const DESKTOP_NAV_ITEMS = [
  { id: "home", label: "Home" },
  { id: "courses", label: "Map" },
  { id: "rankings", label: "Stats" },
] as const;

export const ASRHeader = React.memo(
  ({
    theme,
    setTheme,
    currentView,
    onNavigateView,
    hideTabs,
    centerSlot,
    isTransparent,
    overHero,
    overDarkHero,
    activeEntitySlug,
    activeEntityType,
    activeEntityName,
    activeEntityCountry,
    activeEntityCity,
  }: ASRHeaderProps) => {
    const setIsSearchOpen = useAppStore((s) => s.setIsSearchOpen);
    const openSubmitModal = useAppStore((s) => s.openSubmitModal);
    const { indicatorTone, summary } = useLocalReceiptsSummary();
    const submitLabel =
      summary.rejected > 0
        ? "Submit run or course — action needed on submission"
        : summary.pending > 0
          ? "Submit run or course — submission pending audit"
          : summary.approved > 0
            ? "Submit run or course — submission verified live"
            : "Submit run or course";
    const handleHeaderSubmitClick = () => {
      openSubmitModal(summary.rejected > 0 ? { showReceipts: true } : null);
    };
    const [isNetworkOpen, setIsNetworkOpen] = useState(false);
    const [internalOverHero, setInternalOverHero] = useState(
      Boolean(isTransparent),
    );
    const headerRef = useRef<HTMLElement>(null);
    const switcherRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const focusFirstOnOpenRef = useRef(false);

    useEffect(() => {
      const el = headerRef.current;
      if (!el || typeof document === "undefined") return;
      const updateHeight = () => {
        const h = Math.round(el.getBoundingClientRect().height);
        if (h > 0) {
          document.documentElement.style.setProperty("--asr-header-h", `${h}px`);
        }
      };
      updateHeight();
      if (typeof ResizeObserver === "undefined") return;
      const ro = new ResizeObserver(updateHeight);
      ro.observe(el);
      return () => ro.disconnect();
    }, []);

    const effectiveOverHero =
      typeof overHero === "boolean"
        ? overHero
        : typeof overDarkHero === "boolean"
          ? overDarkHero
          : internalOverHero;
    const isOverDarkHero =
      typeof overDarkHero === "boolean"
        ? overDarkHero
        : Boolean(effectiveOverHero && theme === "dark");
    const isOverLightHero = Boolean(
      effectiveOverHero && !isOverDarkHero && theme === "light",
    );

    const shortcutLabel = getSearchShortcutLabel();

    // Fallback scroll tracking if parent does not pass overHero / overDarkHero
    useEffect(() => {
      if (typeof overHero === "boolean" || typeof overDarkHero === "boolean") {
        return;
      }
      if (!isTransparent) {
        setInternalOverHero(false);
        return;
      }
      const updateHeroOverlap = () => {
        const threshold = Math.max(window.innerHeight - 96, 260);
        setInternalOverHero(window.scrollY < threshold);
      };
      updateHeroOverlap();
      window.addEventListener("scroll", updateHeroOverlap, { passive: true });
      window.addEventListener("resize", updateHeroOverlap, { passive: true });
      return () => {
        window.removeEventListener("scroll", updateHeroOverlap);
        window.removeEventListener("resize", updateHeroOverlap);
      };
    }, [isTransparent, overHero, overDarkHero]);

    useEffect(() => {
      if (!isNetworkOpen) return;

      const getMenuItems = (): HTMLElement[] =>
        menuRef.current
          ? Array.from(
              menuRef.current.querySelectorAll<HTMLElement>('[role="menuitem"]'),
            )
          : [];

      if (focusFirstOnOpenRef.current) {
        focusFirstOnOpenRef.current = false;
        requestAnimationFrame(() => {
          getMenuItems()[0]?.focus();
        });
      }

      const onPointerDown = (e: PointerEvent) => {
        if (
          switcherRef.current &&
          !switcherRef.current.contains(e.target as Node)
        ) {
          setIsNetworkOpen(false);
        }
      };

      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          e.preventDefault();
          setIsNetworkOpen(false);
          triggerRef.current?.focus();
          return;
        }
        const items = getMenuItems();
        if (items.length === 0) return;
        const activeIdx = items.indexOf(document.activeElement as HTMLElement);
        if (e.key === "ArrowDown") {
          e.preventDefault();
          items[(activeIdx + 1 + items.length) % items.length]?.focus();
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          items[(activeIdx - 1 + items.length) % items.length]?.focus();
        } else if (e.key === "Home") {
          e.preventDefault();
          items[0]?.focus();
        } else if (e.key === "End") {
          e.preventDefault();
          items[items.length - 1]?.focus();
        }
      };

      document.addEventListener("pointerdown", onPointerDown);
      document.addEventListener("keydown", onKey);
      return () => {
        document.removeEventListener("pointerdown", onPointerDown);
        document.removeEventListener("keydown", onKey);
      };
    }, [isNetworkOpen]);

    const useDarkSurface = theme === "dark" || isOverDarkHero;
    const surfaceTheme: "light" | "dark" = useDarkSurface ? "dark" : "light";
    const prevViewRef = useRef(currentView);
    const isRouteSwitch = prevViewRef.current !== currentView;

    useEffect(() => {
      prevViewRef.current = currentView;
    }, [currentView]);

    const skillRunPath = buildSkillRunEntityPath(
      activeEntityType,
      activeEntitySlug,
      {
        country: activeEntityCountry,
        city: activeEntityCity,
      },
    );
    const apwPath = buildApwEntityPath(activeEntityType, activeEntitySlug, {
      name: activeEntityName,
      country: activeEntityCountry,
      city: activeEntityCity,
    });
    const skillRunHref = appendEcosystemUtm(
      buildSisterAppUrl(CONFIG.LINKS.SKILL_RUN, {
        path: skillRunPath,
        theme,
        forwardUtms: false,
      }),
      "header_switcher",
      "skill-run",
    );
    const apwHref = appendEcosystemUtm(
      buildSisterAppUrl(CONFIG.LINKS.APW, {
        path: apwPath,
        theme,
        forwardUtms: false,
      }),
      "header_switcher",
      "apw",
    );
    const hqHref = appendEcosystemUtm(
      buildSisterAppUrl(CONFIG.LINKS.HQ, { theme, forwardUtms: false }),
      "header_switcher",
      "apex-co",
    );

    return (
      <header
        ref={headerRef}
        data-asr-fixed-chrome="true"
        data-asr-no-page-zoom="true"
        className={cn(
          "relative z-[60] w-full px-2.5 min-[360px]:px-3 sm:px-5 pb-2.5 sm:pb-3 pt-[max(0.625rem,var(--safe-top))] sm:pt-[max(0.75rem,var(--safe-top))] flex flex-col gap-2 pointer-events-auto border-b select-none",
          isRouteSwitch
            ? "transition-none"
            : "transition-[background-color,border-color,box-shadow] duration-200",
          isOverDarkHero
            ? "bg-gradient-to-b from-black/70 via-black/35 to-transparent bg-no-repeat bg-clip-padding border-transparent shadow-none"
            : isOverLightHero
              ? "bg-gradient-to-b from-[#FAFAFA]/85 via-[#FAFAFA]/45 to-transparent bg-no-repeat bg-clip-padding border-transparent shadow-none"
              : cn(
                  "sm:backdrop-blur-md",
                  theme === "dark"
                    ? "bg-[#030303] sm:bg-zinc-950/92 border-white/[0.10]"
                    : "bg-[#FAFAFA] sm:bg-white/94 border-black/[0.10]",
                ),
        )}
      >
        {/* Primary Top Row */}
        <div className="w-full max-w-6xl mx-auto flex items-center justify-between gap-1.5 sm:gap-4">
          {/* Left Zone: Brand + Subtle Apex Apps Chevron Switcher */}
          <div
            ref={switcherRef}
            className="relative flex items-center gap-0.5 sm:gap-1 min-w-0 shrink-0"
          >
            <button
              type="button"
              onPointerEnter={() => preloadRouteChunk("home")}
              onFocus={() => preloadRouteChunk("home")}
              onClick={() => {
                setIsNetworkOpen(false);
                onNavigateView("home");
              }}
              aria-label="Apex Speed Run Home"
              className={cn(
                "flex items-center gap-2 sm:gap-2.5 min-h-[44px] px-1 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-orange-500 transition-colors cursor-pointer shrink-0",
                useDarkSurface ? "text-white" : "text-zinc-950",
              )}
            >
              <ASRLogoMark
                surfaceTheme={surfaceTheme}
                className="max-[359px]:hidden h-5 sm:h-6 w-auto"
              />
              <span className="font-display text-[13px] min-[375px]:text-sm sm:text-base font-black uppercase tracking-tight whitespace-nowrap">
                APEX SPEED RUN
              </span>
            </button>

            <button
              ref={triggerRef}
              type="button"
              title="Apex Apps"
              onClick={() => setIsNetworkOpen((v) => !v)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" && !isNetworkOpen) {
                  e.preventDefault();
                  focusFirstOnOpenRef.current = true;
                  setIsNetworkOpen(true);
                }
              }}
              aria-expanded={isNetworkOpen}
              aria-haspopup="menu"
              aria-label="Switch Apex app"
              className={cn(
                "min-h-[44px] min-w-[44px] rounded-xl inline-flex items-center justify-center transition-colors cursor-pointer shrink-0 outline-none focus-visible:ring-2 focus-visible:ring-orange-500 active:scale-[0.98]",
                isNetworkOpen
                  ? useDarkSurface
                    ? "bg-white/10 text-white"
                    : "bg-black/[0.07] text-zinc-950"
                  : isOverDarkHero
                    ? "text-white/70 hover:text-white hover:bg-white/10"
                    : isOverLightHero
                      ? "text-zinc-700 hover:text-zinc-950 hover:bg-black/[0.06]"
                      : theme === "dark"
                        ? "text-zinc-400 hover:text-white hover:bg-white/10"
                        : "text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100",
              )}
            >
              <ChevronDown
                className={cn(
                  "w-4 h-4 transition-transform duration-150 shrink-0",
                  isNetworkOpen && "rotate-180",
                )}
                aria-hidden="true"
              />
            </button>

            {isNetworkOpen && (
              <div
                ref={menuRef}
                role="menu"
                aria-label="Apex Apps"
                className={cn(
                  "absolute left-0 top-full mt-2 w-64 rounded-2xl border p-1.5 shadow-2xl z-[120] asr-dialog-in",
                  theme === "dark"
                    ? "bg-zinc-950/98 border-white/12 text-zinc-100"
                    : "bg-white border-zinc-200 text-zinc-900",
                )}
              >
                <div
                  className={cn(
                    "px-2.5 pt-1 pb-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em]",
                    theme === "dark" ? "text-zinc-400" : "text-zinc-500",
                  )}
                >
                  APEX APPS
                </div>

                {/* Current App: APEX SPEED RUN */}
                <button
                  type="button"
                  role="menuitem"
                  aria-current="page"
                  onClick={() => {
                    setIsNetworkOpen(false);
                    triggerRef.current?.focus();
                  }}
                  className={cn(
                    "w-full text-left flex items-center justify-between gap-2.5 px-2.5 py-2 min-h-[44px] rounded-xl border outline-none focus-visible:ring-2 focus-visible:ring-orange-500 cursor-pointer",
                    theme === "dark"
                      ? "bg-orange-500/10 border-orange-400/25"
                      : "bg-orange-50 border-orange-500/25",
                  )}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={cn(
                        "w-1 h-4 rounded-full shrink-0",
                        theme === "dark" ? "bg-orange-400" : "bg-orange-600",
                      )}
                      aria-hidden="true"
                    />
                    <span className="font-display text-xs font-bold uppercase tracking-tight truncate">
                      APEX SPEED RUN
                    </span>
                  </span>
                  <Check
                    className={cn(
                      "w-4 h-4 shrink-0",
                      theme === "dark" ? "text-orange-400" : "text-orange-600",
                    )}
                    aria-hidden="true"
                  />
                </button>

                {/* Sister App: APEX SKILL RUN */}
                <a
                  role="menuitem"
                  href={skillRunHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    trackEvent("outbound_click", {
                      link_url: skillRunHref,
                      link_type: "header_skill_run",
                    });
                    setIsNetworkOpen(false);
                  }}
                  className={cn(
                    "mt-0.5 flex items-center justify-between gap-2.5 px-2.5 py-2 min-h-[44px] rounded-xl transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                    theme === "dark"
                      ? "hover:bg-white/[0.06] focus-visible:bg-white/[0.06]"
                      : "hover:bg-zinc-100/80 focus-visible:bg-zinc-100/80",
                  )}
                >
                  <span className="flex flex-col min-w-0">
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-1 h-4 rounded-full bg-[#3b82f6] shrink-0"
                        aria-hidden="true"
                      />
                      <span className="font-display text-xs font-bold uppercase tracking-tight truncate">
                        APEX SKILL RUN
                      </span>
                    </span>
                    {skillRunPath && activeEntityName && (
                      <span className="pl-3.5 text-[10px] font-semibold opacity-55 truncate">
                        Opens {activeEntityName}
                      </span>
                    )}
                  </span>
                  <ArrowUpRight
                    className="w-3.5 h-3.5 text-zinc-400 shrink-0"
                    aria-hidden="true"
                  />
                </a>

                {/* Sister App: APEX PARKOUR WORLD */}
                <a
                  role="menuitem"
                  href={apwHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    trackEvent("outbound_click", {
                      link_url: apwHref,
                      link_type: "header_apw",
                    });
                    setIsNetworkOpen(false);
                  }}
                  className={cn(
                    "mt-0.5 flex items-center justify-between gap-2.5 px-2.5 py-2 min-h-[44px] rounded-xl transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                    theme === "dark"
                      ? "hover:bg-white/[0.06] focus-visible:bg-white/[0.06]"
                      : "hover:bg-zinc-100/80 focus-visible:bg-zinc-100/80",
                  )}
                >
                  <span className="flex flex-col min-w-0">
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={cn(
                          "w-1 h-4 rounded-full shrink-0",
                          theme === "dark" ? "bg-white" : "bg-zinc-950",
                        )}
                        aria-hidden="true"
                      />
                      <span className="font-display text-xs font-bold uppercase tracking-tight truncate">
                        APEX PARKOUR WORLD
                      </span>
                    </span>
                    {apwPath && activeEntityName && (
                      <span className="pl-3.5 text-[10px] font-semibold opacity-55 truncate">
                        Opens {activeEntityName}
                      </span>
                    )}
                  </span>
                  <ArrowUpRight
                    className="w-3.5 h-3.5 text-zinc-400 shrink-0"
                    aria-hidden="true"
                  />
                </a>

                {/* Parent Hub: APEX MOVEMENT */}
                <a
                  role="menuitem"
                  href={hqHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    trackEvent("outbound_click", {
                      link_url: hqHref,
                      link_type: "header_hq",
                    });
                    setIsNetworkOpen(false);
                  }}
                  className={cn(
                    "mt-0.5 flex items-center justify-between gap-2.5 px-2.5 py-2 min-h-[44px] rounded-xl transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                    theme === "dark"
                      ? "hover:bg-white/[0.06] focus-visible:bg-white/[0.06]"
                      : "hover:bg-zinc-100/80 focus-visible:bg-zinc-100/80",
                  )}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={cn(
                        "w-1 h-4 rounded-full shrink-0",
                        theme === "dark" ? "bg-zinc-500" : "bg-zinc-400",
                      )}
                      aria-hidden="true"
                    />
                    <span className="font-display text-xs font-bold uppercase tracking-tight truncate">
                      APEX MOVEMENT CO
                    </span>
                  </span>
                  <ArrowUpRight
                    className="w-3.5 h-3.5 text-zinc-400 shrink-0"
                    aria-hidden="true"
                  />
                </a>
              </div>
            )}
          </div>

          {/* Center Zone: Desktop Navigation */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-1"
          >
            {DESKTOP_NAV_ITEMS.map((item) => {
              const isActive =
                currentView === item.id ||
                (item.id === "courses" && currentView === "map") ||
                (item.id === "rankings" &&
                  [
                    "stats",
                    "hof",
                    "players",
                    "teams",
                    "gyms",
                    "regions",
                    "setters",
                  ].includes(currentView));
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={isActive ? "page" : undefined}
                  onPointerEnter={() => preloadRouteChunk(item.id)}
                  onFocus={() => preloadRouteChunk(item.id)}
                  onClick={() => onNavigateView(item.id)}
                  className={cn(
                    "min-h-[44px] px-3.5 rounded-xl text-xs font-black uppercase tracking-wider transition-colors relative outline-none focus-visible:ring-2 focus-visible:ring-orange-500 cursor-pointer whitespace-nowrap shrink-0",
                    isActive
                      ? useDarkSurface
                        ? "text-white bg-white/[0.10]"
                        : "text-zinc-950 bg-black/[0.06]"
                      : useDarkSurface
                        ? "text-zinc-200/80 hover:text-white hover:bg-white/[0.08]"
                        : "text-zinc-600 hover:text-zinc-950 hover:bg-black/[0.04]",
                  )}
                >
                  {item.label}
                  {isActive && (
                    <span className="absolute bottom-1 left-3.5 right-3.5 h-0.5 rounded-full bg-orange-400/90" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Zone: Search Trigger, Desktop Submit, PWA Install, Theme Toggle */}
          <div className="flex items-center justify-end gap-1 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsSearchOpen(true)}
              aria-label="Open global search"
              className={cn(
                "hidden md:inline-flex min-h-[44px] px-3 rounded-xl border items-center justify-center gap-2 text-xs font-bold transition-[background-color,border-color,color,transform] duration-150 transform-gpu backface-hidden active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap shrink-0",
                isOverDarkHero
                  ? "bg-black/40 border-white/20 text-white hover:bg-black/60 hover:border-orange-400/60"
                  : isOverLightHero
                    ? "bg-white/75 border-black/[0.12] text-zinc-800 hover:bg-white/95 hover:text-zinc-950 hover:border-orange-500/45"
                    : theme === "dark"
                      ? "bg-zinc-900/85 border-white/[0.12] text-zinc-300 hover:text-white hover:border-orange-400/40"
                      : "bg-white border-black/[0.12] text-zinc-700 hover:text-zinc-950 hover:border-orange-500/40",
              )}
            >
              <Search size={15} strokeWidth={2.5} />
              <span className="hidden lg:inline opacity-70 font-medium">
                search
              </span>
              <kbd
                className={cn(
                  "hidden sm:inline-block px-1.5 py-0.5 rounded text-[10px] font-mono",
                  useDarkSurface
                    ? "bg-white/15 text-zinc-100"
                    : "bg-black/[0.06] text-zinc-600",
                )}
              >
                {shortcutLabel}
              </kbd>
            </button>

            <button
              type="button"
              onClick={handleHeaderSubmitClick}
              aria-label="Submit run or course"
              title={submitLabel}
              className={cn(
                "md:hidden w-11 h-11 flex items-center justify-center rounded-xl border transition-[background-color,border-color,color,transform] duration-150 transform-gpu backface-hidden active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 shrink-0 relative",
                isOverDarkHero
                  ? "bg-black/40 border-white/20 text-white hover:bg-black/60"
                  : isOverLightHero
                    ? "bg-white/75 border-black/[0.12] text-zinc-800 hover:bg-white/95 hover:text-zinc-950"
                    : theme === "dark"
                      ? "bg-zinc-900/85 border-white/[0.12] text-zinc-200 hover:text-white hover:bg-zinc-800"
                      : "bg-white border-black/[0.12] text-zinc-700 hover:text-zinc-950 hover:bg-zinc-50",
              )}
            >
              <Plus size={18} strokeWidth={2.5} />
              {indicatorTone && (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute top-1.5 right-1.5 w-2 h-2 rounded-full ring-2",
                    isOverDarkHero || theme === "dark"
                      ? "ring-zinc-950"
                      : "ring-white",
                    indicatorTone === "rose"
                      ? "bg-rose-500"
                      : indicatorTone === "emerald"
                        ? "bg-emerald-500"
                        : "bg-amber-400",
                  )}
                />
              )}
            </button>

            <button
              type="button"
              onClick={handleHeaderSubmitClick}
              aria-label={submitLabel}
              title={submitLabel}
              className="relative hidden md:inline-flex min-h-[44px] px-3.5 rounded-xl border border-orange-400/20 items-center gap-1.5 text-[11px] font-black uppercase tracking-wider transition-[background-color,border-color,color,transform] duration-150 transform-gpu backface-hidden active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 bg-orange-600 hover:bg-orange-500 text-white whitespace-nowrap shrink-0"
            >
              <Plus size={14} strokeWidth={2.5} />
              <span>Submit</span>
              {indicatorTone && (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full ring-2",
                    isOverDarkHero || theme === "dark"
                      ? "ring-zinc-950"
                      : "ring-white",
                    indicatorTone === "rose"
                      ? "bg-rose-500"
                      : indicatorTone === "emerald"
                        ? "bg-emerald-500"
                        : "bg-amber-400",
                  )}
                />
              )}
            </button>

            <PWAInstallButton
              theme={theme}
              surfaceTheme={surfaceTheme}
              overDarkHero={isOverDarkHero}
              overLightHero={isOverLightHero}
              compact
            />

            <button
              type="button"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
              className={cn(
                "w-11 h-11 flex items-center justify-center rounded-xl border transition-[background-color,border-color,color,transform] duration-150 transform-gpu backface-hidden active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 shrink-0",
                isOverDarkHero
                  ? "bg-black/40 border-white/20 text-white hover:bg-black/60"
                  : isOverLightHero
                    ? "bg-white/75 border-black/[0.12] text-zinc-800 hover:bg-white/95 hover:text-zinc-950"
                    : theme === "dark"
                      ? "bg-zinc-900/85 border-white/[0.12] text-zinc-300 hover:text-white hover:bg-zinc-800"
                      : "bg-white border-black/[0.12] text-zinc-700 hover:text-zinc-950 hover:bg-zinc-50",
              )}
            >
              {theme === "dark" ? (
                <Sun size={16} strokeWidth={2} />
              ) : (
                <Moon size={16} strokeWidth={2} />
              )}
            </button>
          </div>
        </div>

        {hideTabs && centerSlot && (
          <div className="w-full max-w-6xl mx-auto flex items-center justify-center">
            {centerSlot}
          </div>
        )}
      </header>
    );
  },
);
