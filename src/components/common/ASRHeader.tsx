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
} from "../../lib/asr-utils";
import { ASRNeonToggle } from "./ASRNeonToggle";
import { PWAInstallButton } from "./PWAInstallButton";
import { useAppStore } from "../../store/useAppStore";
import { preloadRouteChunk } from "../../lib/route-preload";

interface ASRHeaderProps {
  theme: "light" | "dark";
  setTheme: (theme: "light" | "dark") => void;
  eventType: "all-time" | "2026";
  setEventType: (type: "all-time" | "2026") => void;
  currentView: string;
  onNavigateView: (view: string) => void;
  hideTabs?: boolean;
  centerSlot?: React.ReactNode;
  isTransparent?: boolean;
  overDarkHero?: boolean;
  activeEntitySlug?: string | null;
  activeEntityType?: string | null;
  activeEntityName?: string | null;
  activeEntityCountry?: string | null;
  activeEntityCity?: string | null;
}

const DESKTOP_NAV_ITEMS = [
  { id: "home", label: "Home" },
  { id: "courses", label: "Courses" },
  { id: "rankings", label: "Rankings" },
  { id: "hof", label: "HOF" },
] as const;

export const ASRHeader = React.memo(
  ({
    theme,
    setTheme,
    eventType,
    setEventType,
    currentView,
    onNavigateView,
    hideTabs,
    centerSlot,
    isTransparent,
    overDarkHero,
    activeEntitySlug,
    activeEntityType,
    activeEntityName,
    activeEntityCountry,
    activeEntityCity,
  }: ASRHeaderProps) => {
    const setIsSearchOpen = useAppStore((s) => s.setIsSearchOpen);
    const setIsSubmitModalOpen = useAppStore((s) => s.setIsSubmitModalOpen);
    const [isNetworkOpen, setIsNetworkOpen] = useState(false);
    const [internalOverDarkHero, setInternalOverDarkHero] = useState(
      Boolean(isTransparent),
    );
    const switcherRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const focusFirstOnOpenRef = useRef(false);

    const isOverDarkHero =
      typeof overDarkHero === "boolean" ? overDarkHero : internalOverDarkHero;

    const shortcutLabel = getSearchShortcutLabel();
    const isMapOrRankings =
      currentView === "courses" ||
      currentView === "rankings" ||
      ["players", "teams", "gyms", "regions", "setters"].includes(currentView);

    // Fallback scroll tracking if parent does not pass overDarkHero
    useEffect(() => {
      if (typeof overDarkHero === "boolean") return;
      if (!isTransparent) {
        setInternalOverDarkHero(false);
        return;
      }
      const updateHeroOverlap = () => {
        const threshold = Math.max(window.innerHeight - 96, 260);
        setInternalOverDarkHero(window.scrollY < threshold);
      };
      updateHeroOverlap();
      window.addEventListener("scroll", updateHeroOverlap, { passive: true });
      window.addEventListener("resize", updateHeroOverlap, { passive: true });
      return () => {
        window.removeEventListener("scroll", updateHeroOverlap);
        window.removeEventListener("resize", updateHeroOverlap);
      };
    }, [isTransparent, overDarkHero]);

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

    const skillRunPath = buildSkillRunEntityPath(
      activeEntityType,
      activeEntitySlug,
    );
    const apwPath = buildApwEntityPath(activeEntityType, activeEntitySlug, {
      name: activeEntityName,
      country: activeEntityCountry,
      city: activeEntityCity,
    });
    const skillRunHref = buildSisterAppUrl(CONFIG.LINKS.SKILL_RUN, {
      path: skillRunPath,
      theme,
    });
    const apwHref = buildSisterAppUrl(CONFIG.LINKS.APW, {
      path: apwPath,
      theme,
    });
    const hqHref = buildSisterAppUrl(CONFIG.LINKS.HQ, { theme });

    return (
      <header
        className={cn(
          "relative z-[60] w-full px-3 sm:px-5 pb-2.5 sm:pb-3 pt-[max(0.625rem,var(--safe-top))] sm:pt-[max(0.75rem,var(--safe-top))] flex flex-col gap-2 pointer-events-auto transition-[background-color,border-color,box-shadow] duration-300 select-none",
          isOverDarkHero
            ? "bg-gradient-to-b from-black/70 via-black/35 to-transparent bg-no-repeat bg-clip-padding border-b-0 shadow-none"
            : cn(
                "backdrop-blur-xl border-b",
                theme === "dark"
                  ? "bg-zinc-950/90 border-white/[0.06] shadow-[0_4px_24px_rgba(0,0,0,0.2)]"
                  : "bg-white/92 border-black/[0.08] shadow-[0_4px_24px_rgba(0,0,0,0.03)]",
              ),
        )}
      >
        {/* Primary Top Row */}
        <div className="w-full max-w-6xl mx-auto flex items-center justify-between gap-1.5 sm:gap-2">
          {/* Left Zone: Brand + Compact Apex Apps Switcher */}
          <div
            ref={switcherRef}
            className="flex items-center gap-1 sm:gap-2 min-w-0 shrink-0"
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
                "flex items-center gap-1.5 sm:gap-2 min-h-[44px] px-1 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-blue-500 transition-colors cursor-pointer",
                useDarkSurface ? "text-white" : "text-zinc-950",
              )}
            >
              <span className="w-2.5 h-2.5 rounded-full bg-blue-500 shadow-[0_0_10px_rgba(59,130,246,0.85)] shrink-0" />
              <span className="font-display text-[13px] sm:text-base font-black uppercase tracking-tight whitespace-nowrap">
                APEX SPEED RUN
              </span>
            </button>

            <div className="relative">
              <button
                ref={triggerRef}
                type="button"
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
                  "min-h-[44px] min-w-[44px] px-2.5 rounded-xl border text-[10px] font-black uppercase tracking-widest inline-flex items-center justify-center gap-1 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-blue-500 active:scale-[0.98]",
                  isOverDarkHero
                    ? "border-white/20 bg-black/35 text-zinc-100 hover:text-white hover:bg-black/55 hover:border-white/35"
                    : theme === "dark"
                      ? "border-white/10 bg-white/[0.04] text-zinc-300 hover:text-white hover:border-white/20"
                      : "border-black/10 bg-black/[0.04] text-zinc-700 hover:text-zinc-950 hover:border-black/25",
                )}
              >
                <span className="hidden sm:inline">Apps</span>
                <ChevronDown
                  size={14}
                  className={cn(
                    "transition-transform duration-200 shrink-0",
                    isNetworkOpen && "rotate-180",
                  )}
                />
              </button>

              {isNetworkOpen && (
                <div
                  ref={menuRef}
                  role="menu"
                  aria-label="Apex Apps"
                  className={cn(
                    "absolute left-0 top-[calc(100%+8px)] w-60 rounded-2xl border p-1.5 shadow-2xl z-[120] asr-dialog-in",
                    theme === "dark"
                      ? "bg-zinc-950/98 border-white/12 text-zinc-100"
                      : "bg-white border-black/10 text-zinc-900",
                  )}
                >
                  <div className="px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-zinc-500">
                    Apex Apps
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
                      "w-full text-left flex items-center justify-between gap-2 px-3 min-h-[44px] rounded-xl border outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                      theme === "dark"
                        ? "bg-blue-500/12 border-blue-500/30"
                        : "bg-blue-50 border-blue-500/25",
                    )}
                  >
                    <span className="flex items-center gap-2 text-xs font-black uppercase tracking-wide">
                      <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
                      APEX SPEED RUN
                    </span>
                    <Check size={14} className="text-blue-500 shrink-0" />
                  </button>

                  {/* Sister App: APEX SKILL RUN */}
                  <a
                    role="menuitem"
                    href={skillRunHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setIsNetworkOpen(false)}
                    className={cn(
                      "mt-1 flex items-center justify-between gap-2 px-3 py-2 min-h-[44px] rounded-xl transition-colors outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                      theme === "dark"
                        ? "hover:bg-white/5 focus-visible:bg-white/5"
                        : "hover:bg-black/5 focus-visible:bg-black/5",
                    )}
                  >
                    <span className="flex flex-col min-w-0">
                      <span className="flex items-center gap-2 text-xs font-black uppercase tracking-wide">
                        <span className="w-2 h-2 rounded-full bg-purple-500 shrink-0" />
                        APEX SKILL RUN
                      </span>
                      {skillRunPath && activeEntityName && (
                        <span className="pl-4 text-[10px] font-semibold opacity-55 truncate">
                          Opens {activeEntityName}
                        </span>
                      )}
                    </span>
                    <ArrowUpRight size={14} className="opacity-50 shrink-0" />
                  </a>

                  {/* Sister App: APEX PARKOUR WORLD */}
                  <a
                    role="menuitem"
                    href={apwHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setIsNetworkOpen(false)}
                    className={cn(
                      "mt-1 flex items-center justify-between gap-2 px-3 py-2 min-h-[44px] rounded-xl transition-colors outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                      theme === "dark"
                        ? "hover:bg-white/5 focus-visible:bg-white/5"
                        : "hover:bg-black/5 focus-visible:bg-black/5",
                    )}
                  >
                    <span className="flex flex-col min-w-0">
                      <span className="flex items-center gap-2 text-xs font-black uppercase tracking-wide">
                        <span className="w-2 h-2 rounded-full bg-zinc-400 shrink-0" />
                        APEX PARKOUR WORLD
                      </span>
                      {apwPath && activeEntityName && (
                        <span className="pl-4 text-[10px] font-semibold opacity-55 truncate">
                          Opens {activeEntityName}
                        </span>
                      )}
                    </span>
                    <ArrowUpRight size={14} className="opacity-50 shrink-0" />
                  </a>

                  {/* Parent Hub: APEX MOVEMENT */}
                  <a
                    role="menuitem"
                    href={hqHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setIsNetworkOpen(false)}
                    className={cn(
                      "mt-1 flex items-center justify-between gap-2 px-3 min-h-[44px] rounded-xl transition-colors outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                      theme === "dark"
                        ? "hover:bg-white/5 focus-visible:bg-white/5"
                        : "hover:bg-black/5 focus-visible:bg-black/5",
                    )}
                  >
                    <span className="flex items-center gap-2 text-xs font-black uppercase tracking-wide">
                      <span
                        className={cn(
                          "w-2 h-2 rounded-full shrink-0 ring-1",
                          theme === "dark"
                            ? "bg-white ring-white/30"
                            : "bg-zinc-950 ring-black/20",
                        )}
                      />
                      APEX MOVEMENT
                    </span>
                    <ArrowUpRight size={14} className="opacity-50 shrink-0" />
                  </a>
                </div>
              )}
            </div>
          </div>

          {/* Center Zone: Desktop Navigation */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-1"
          >
            {DESKTOP_NAV_ITEMS.map((item) => {
              const isActive =
                currentView === item.id ||
                (item.id === "rankings" &&
                  ["players", "teams", "gyms", "regions", "setters"].includes(
                    currentView,
                  ));
              return (
                <button
                  key={item.id}
                  type="button"
                  onPointerEnter={() => preloadRouteChunk(item.id)}
                  onFocus={() => preloadRouteChunk(item.id)}
                  onClick={() => onNavigateView(item.id)}
                  className={cn(
                    "min-h-[44px] px-3.5 rounded-xl text-xs font-black uppercase tracking-wider transition-colors relative outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer",
                    isActive
                      ? useDarkSurface
                        ? "text-white bg-white/[0.12]"
                        : "text-zinc-950 bg-black/[0.06]"
                      : useDarkSurface
                        ? "text-zinc-200/80 hover:text-white hover:bg-white/[0.08]"
                        : "text-zinc-600 hover:text-zinc-950 hover:bg-black/[0.04]",
                  )}
                >
                  {item.label}
                  {isActive && (
                    <span className="absolute bottom-1 left-3.5 right-3.5 h-0.5 rounded-full bg-blue-500" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Zone: Search Trigger, Desktop Submit, PWA Install, Theme Toggle */}
          <div className="flex items-center justify-end gap-1.5 sm:gap-2 shrink-0">

            <button
              type="button"
              onClick={() => setIsSearchOpen(true)}
              aria-label="Open global search"
              className={cn(
                "w-11 h-11 sm:w-auto sm:min-h-[44px] sm:px-3 rounded-full border flex items-center justify-center gap-2 text-xs font-bold transition-all active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                isOverDarkHero
                  ? "bg-black/40 border-white/20 text-white hover:bg-black/60 hover:border-blue-400/70"
                  : theme === "dark"
                    ? "bg-zinc-900/80 border-white/10 text-zinc-300 hover:text-white hover:border-blue-500/40"
                    : "bg-white border-zinc-200 text-zinc-700 hover:text-zinc-950 hover:border-blue-500/40 shadow-xs",
              )}
            >
              <Search size={15} strokeWidth={2.5} />
              <span className="hidden lg:inline opacity-70 font-medium">
                Search
              </span>
              <kbd
                className={cn(
                  "hidden sm:inline-block px-1.5 py-0.5 rounded text-[10px] font-mono",
                  useDarkSurface
                    ? "bg-white/15 text-zinc-100"
                    : "bg-black/5 text-zinc-600",
                )}
              >
                {shortcutLabel}
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setIsSubmitModalOpen(true)}
              className="hidden md:inline-flex min-h-[44px] px-3.5 rounded-full items-center gap-1.5 text-[11px] font-black uppercase tracking-wider transition-all active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-blue-500 bg-blue-600 hover:bg-blue-500 text-white"
            >
              <Plus size={14} strokeWidth={2.75} />
              <span>Submit</span>
            </button>

            <PWAInstallButton
              theme={theme}
              surfaceTheme={surfaceTheme}
              compact
            />

            <button
              type="button"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
              className={cn(
                "w-11 h-11 sm:w-10 sm:h-10 flex items-center justify-center rounded-full border transition-all active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                isOverDarkHero
                  ? "bg-black/40 border-white/20 text-white hover:bg-black/60"
                  : theme === "dark"
                    ? "bg-zinc-900/80 border-white/10 text-zinc-300 hover:text-white hover:bg-zinc-800"
                    : "bg-white border-zinc-200 text-zinc-700 hover:text-zinc-950 hover:bg-zinc-50 shadow-xs",
              )}
            >
              {theme === "dark" ? (
                <Sun size={16} strokeWidth={2.2} />
              ) : (
                <Moon size={16} strokeWidth={2.2} />
              )}
            </button>
          </div>
        </div>

        {/* Secondary Compact Row: Division Toggle (only on Rankings / Courses) */}
        {!hideTabs && isMapOrRankings && (
          <div className="w-full max-w-6xl mx-auto flex items-center justify-center">
            <ASRNeonToggle
              options={[
                { label: "ALL-TIME", value: "all-time" },
                { label: "2026", value: "2026" },
              ]}
              activeOption={eventType}
              onChange={(t) => setEventType(t as "all-time" | "2026")}
              layoutId="header-pill"
              theme={theme}
              className="w-full max-w-[260px] sm:max-w-[320px]"
            />
          </div>
        )}

        {hideTabs && centerSlot && (
          <div className="w-full max-w-6xl mx-auto flex items-center justify-center">
            {centerSlot}
          </div>
        )}
      </header>
    );
  },
);
