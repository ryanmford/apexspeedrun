/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, {
  useState,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { useLocation, useNavigate, useParams, Routes, Route, Navigate } from "react-router-dom";
import { ASRHeader } from "./components/common/ASRHeader";
import { ASRNavDock } from "./components/common/ASRNavDock";
import { ASRBaseModal } from "./components/common/ASRBaseModal";
import { ASRFooter } from "./components/common/ASRFooter";
import { OfflineIndicator } from "./components/common/OfflineIndicator";
import { NotFoundView } from "./components/views/NotFoundView";

import {
  ModalChunkErrorBoundary,
  ModalChunkLoadingFallback,
} from "./components/common/ModalChunkBoundary";
import {
  flushPendingSwUpdateReload,
  registerAutoReloadBusyCheck,
} from "./lib/pwa-reload-guard";
import { lazyWithRetry } from "./lib/lazy-with-retry";

const ASROnboarding = lazyWithRetry(() => import("./components/common/ASROnboarding").then(m => ({ default: m.ASROnboarding })));
const ASRGlobalSearch = lazyWithRetry(() => import("./components/common/ASRGlobalSearch").then(m => ({ default: m.ASRGlobalSearch })));
const ASRVideoModal = lazyWithRetry(() => import("./components/common/ASRVideoModal").then(m => ({ default: m.ASRVideoModal })));
const ASRSubmitModal = lazyWithRetry(() => import("./components/common/ASRSubmitModal").then(m => ({ default: m.ASRSubmitModal })));
const StoryCardPreviewModal = lazyWithRetry(() => import("./components/common/StoryCardPreviewModal").then(m => ({ default: m.StoryCardPreviewModal })));
const RankingsView = lazyWithRetry(() => import("./components/views/RankingsView").then(m => ({ default: m.RankingsView })));
const HomeView = lazyWithRetry(() => import("./components/views/HomeView").then(m => ({ default: m.HomeView })));
const MapCoursesView = lazyWithRetry(() => import("./components/views/MapCoursesView").then(m => ({ default: m.MapCoursesView })));
const ASRVideoLabView = lazyWithRetry(() => import("./components/views/ASRVideoLabView").then(m => ({ default: m.ASRVideoLabView })));
const InspectorBody = lazyWithRetry(() => import("./components/inspector/InspectorBody").then(m => ({ default: m.InspectorBody })));

import { RouteScrollRestoration } from "./components/common/RouteScrollRestoration";
import { scrollInstantTo } from "./lib/z-layers";
import { useAppStore } from "./store/useAppStore";
import { useDataStore } from "./store/useDataStore";
import {
  getTopModalChrome,
  hasActiveModal,
  hasBlockingModalForSearch,
  subscribeModalStack,
} from "./hooks/useModalBehavior";
import { useTouchZoomPolicy } from "./hooks/useTouchZoomPolicy";
import {
  preloadRouteChunk,
  scheduleIdleCoreChunkWarmup,
} from "./lib/route-preload";
import { prefetchSubmitCapabilities } from "./lib/submission-utils";

import {
  CONFIG,
  cn,
  createSlug,
  getCombinedFlags,
  isSlowConnection,
  normalizeName,
  scrollToTopSmooth,
  trackPageview,
} from "./lib/asr-utils";
import {
  buildCourseJsonLd,
  buildPersonJsonLd,
  buildVideoLabJsonLd,
  buildWebAppJsonLd,
  syncClientJsonLdTag,
} from "./lib/asr-seo";

// --- CONTEXT & UTILS ---
import { ThemeContext } from "./theme-context"; // if needed
import { GlobalErrorBoundary } from "./components/common/GlobalErrorBoundary";
import { ErrorBoundary as RouteErrorBoundary } from "./components/common/ErrorBoundary";

// --- MAIN APP WRAPPER ---

import {
  useURLState,
  useAppNavigation,
  useInspectorData,
  resolveEntityFallbackCloseUrl,
} from "./hooks/useDerivedData";
import { fetchPlayerDetail, useFetchASRData } from "./hooks/useASRData";

function LegacyMapRedirect() {
  const { id } = useParams();
  const location = useLocation();
  const target = id ? `/courses/${encodeURIComponent(id)}` : "/courses";
  return <Navigate to={`${target}${location.search}`} replace />;
}

function LegacyHofRedirect() {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  if (params.get("mode") === "2026" && !params.get("eventType")) {
    params.set("eventType", "2026");
  }
  params.set("mode", "hof");
  const qs = params.toString();
  return (
    <Navigate
      to={`/rankings${qs ? `?${qs}` : ""}${location.hash || ""}`}
      replace
    />
  );
}

function LegacyStatsRedirect() {
  const location = useLocation();
  return (
    <Navigate
      to={`/rankings${location.search}${location.hash || ""}`}
      replace
    />
  );
}

function LegacyVideoLabRedirect() {
  const location = useLocation();
  return (
    <Navigate
      to={`/lab${location.search}${location.hash || ""}`}
      replace
    />
  );
}

function SubmitRouteRedirect() {
  const location = useLocation();
  const openSubmitModal = useAppStore((s) => s.openSubmitModal);
  const rawSearch = location.search;

  useEffect(() => {
    const params = new URLSearchParams(rawSearch);
    const courseName = (
      params.get("course") ||
      params.get("courseName") ||
      ""
    ).trim();
    const loc = (params.get("location") || "").trim();
    openSubmitModal(
      courseName || loc
        ? {
            courseName: courseName || undefined,
            location: loc || undefined,
          }
        : null,
    );
  }, [openSubmitModal, rawSearch]);

  const forwardParams = new URLSearchParams(rawSearch);
  forwardParams.delete("course");
  forwardParams.delete("courseName");
  forwardParams.delete("location");
  const qs = forwardParams.toString();
  return <Navigate to={`/${qs ? `?${qs}` : ""}${location.hash || ""}`} replace />;
}

function EntityRouteBackground({
  theme,
  canonicalMode,
  canonicalTeamType,
}: {
  theme: "light" | "dark";
  canonicalMode?: "players" | "setters" | "teams" | "hof";
  canonicalTeamType?: "teams" | "gyms";
}) {
  const { id } = useParams();
  const location = useLocation();

  if (!id) {
    const params = new URLSearchParams(location.search);
    if (params.get("mode") === "2026" && !params.get("eventType")) {
      params.set("eventType", "2026");
      params.delete("mode");
    } else if (params.get("mode") === "all-time") {
      params.delete("mode");
    }
    if (canonicalMode && canonicalMode !== "players") {
      params.set("mode", canonicalMode);
    }
    if (canonicalTeamType) {
      params.delete("clubType");
      params.set("teamType", canonicalTeamType);
    }
    const qs = params.toString();
    return (
      <Navigate
        to={`/rankings${qs ? `?${qs}` : ""}${location.hash || ""}`}
        replace
      />
    );
  }

  return (
    <div className="flex-1 flex flex-col asr-fade-in">
      <RankingsView theme={theme} />
    </div>
  );
}

function readExplicitStoredTheme(): "light" | "dark" | null {
  try {
    if (typeof localStorage !== "undefined") {
      const p = localStorage.getItem(CONFIG.PREFS_KEY);
      if (p) {
        const prefs = JSON.parse(p);
        if (prefs.theme === "light" || prefs.theme === "dark") {
          return prefs.theme;
        }
      }
    }
  } catch {
    // Ignore restricted storage environments
  }
  return null;
}

function persistExplicitTheme(next: "light" | "dark"): void {
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.dataset.asrTheme = next;
  }
  try {
    if (typeof localStorage === "undefined") return;
    const p = localStorage.getItem(CONFIG.PREFS_KEY);
    const parsed = p ? JSON.parse(p) : {};
    parsed.theme = next;
    localStorage.setItem(CONFIG.PREFS_KEY, JSON.stringify(parsed));
  } catch (e) {
    console.warn("Could not write theme to localStorage:", e);
  }
}

function getInitialTheme(): "light" | "dark" {
  const stored = readExplicitStoredTheme();
  if (stored) return stored;
  if (typeof document !== "undefined" && document.documentElement) {
    const handoff = document.documentElement.dataset.asrTheme;
    if (handoff === "light" || handoff === "dark") return handoff;
    if (document.documentElement.classList.contains("dark")) return "dark";
    if (document.documentElement.style.backgroundColor) return "light";
  }
  if (typeof window !== "undefined" && window.matchMedia) {
    if (window.matchMedia("(prefers-color-scheme: light)").matches) return "light";
  }
  return "dark";
}

export default function App() {
  const [theme, setThemeState] = useState<"light" | "dark">(getInitialTheme);

  const setExplicitTheme = useCallback((next: "light" | "dark") => {
    persistExplicitTheme(next);
    setThemeState(next);
  }, []);

  return (
    <GlobalErrorBoundary theme={theme}>
      <ThemeContext.Provider value={theme}>
        <MainAppContent
          theme={theme}
          setTheme={setExplicitTheme}
          syncThemeFromExternal={setThemeState}
        />
      </ThemeContext.Provider>
    </GlobalErrorBoundary>
  );
}

function MainAppContent({
  theme,
  setTheme,
  syncThemeFromExternal,
}: {
  theme: "light" | "dark";
  setTheme: (theme: "light" | "dark") => void;
  syncThemeFromExternal: (theme: "light" | "dark") => void;
}) {
  // Initiate global data fetching inside GlobalErrorBoundary so boot errors never leave #root empty
  useFetchASRData();
  useTouchZoomPolicy();

  const isLoading = useDataStore((s) => s.isLoading);
  const kpiStats = useDataStore((s) => s.kpiStats);
  const snapshotKind = useDataStore((s) => s.snapshotKind);
  const hydratedPlayers = useDataStore((s) => s.hydratedPlayers);
  const triggerRefresh = useDataStore((s) => s.triggerRefresh);
  const showOnboarding = useAppStore((s) => s.showOnboarding);
  const setShowOnboarding = useAppStore((s) => s.setShowOnboarding);
  const isSearchOpen = useAppStore((s) => s.isSearchOpen);
  const setIsSearchOpen = useAppStore((s) => s.setIsSearchOpen);
  const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);
  const [hasOpenedSearch, setHasOpenedSearch] = useState(isSearchOpen);

  useEffect(() => {
    if (isSearchOpen) {
      setHasOpenedSearch(true);
    }
  }, [isSearchOpen]);

  // Block Service Worker / chunk auto-reloads while any modal is open, and flush once closed
  useEffect(() => {
    const unregisterBusy = registerAutoReloadBusyCheck(() => hasActiveModal());
    const unsubscribeStack = subscribeModalStack(() => {
      if (!hasActiveModal()) {
        flushPendingSwUpdateReload();
      }
    });
    return () => {
      unregisterBusy();
      unsubscribeStack();
    };
  }, []);

  // Warm interactive modal chunks & direct-upload capabilities during post-LCP browser idle time
  // (skipped while actively inside Video Lab so mobile WebKit reserves RAM for 4K video decoding)
  const isBootingInVideoLab =
    typeof window !== "undefined" &&
    /^\/(lab|studio|annotator|admin\/annotator)(\/|$)/i.test(
      window.location.pathname,
    );
  useEffect(() => {
    if (typeof window === "undefined" || isBootingInVideoLab) return;
    const cancelCoreWarmup = scheduleIdleCoreChunkWarmup();
    const warm = () => {
      void prefetchSubmitCapabilities();
      if (!isSlowConnection()) {
        preloadRouteChunk("search");
        preloadRouteChunk("video");
      }
    };
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === "function") {
      const idleId = win.requestIdleCallback(warm, { timeout: 2500 });
      return () => {
        cancelCoreWarmup();
        win.cancelIdleCallback?.(idleId);
      };
    }
    const timer = window.setTimeout(warm, 1800);
    return () => {
      cancelCoreWarmup();
      window.clearTimeout(timer);
    };
  }, [isBootingInVideoLab]);

  // Global keyboard shortcuts: Cmd/Ctrl+K and `/`
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable = Boolean(
        target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.tagName === "SELECT" ||
            target.isContentEditable),
      );

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (isSearchOpen) {
          setIsSearchOpen(false);
        } else if (!hasBlockingModalForSearch()) {
          setIsSearchOpen(true);
        }
        return;
      }

      if (
        e.key === "/" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !isEditable &&
        !isSearchOpen
      ) {
        if (!hasBlockingModalForSearch()) {
          e.preventDefault();
          setIsSearchOpen(true);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    document.documentElement.dataset.asrShortcutsReady = "true";
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      delete document.documentElement.dataset.asrShortcutsReady;
    };
  }, [isSearchOpen, setIsSearchOpen]);

  // Auto-hydrate pinned athlete's course runs when booting in lean directory mode
  useEffect(() => {
    if (snapshotKind !== "directory" || !pinnedPlayerKey) return;
    const normKey = normalizeName(pinnedPlayerKey);
    if (!normKey || hydratedPlayers[normKey]) return;
    void fetchPlayerDetail(normKey);
  }, [snapshotKind, pinnedPlayerKey, hydratedPlayers]);

  const { eventType, setEventType } = useURLState();
  const { navigateToEntity, closeModals, goBackOne, jumpBackSteps, canGoForward, goForwardOne } = useAppNavigation();

  const isPlayingVideoOpen = useAppStore((s) => Boolean(s.playingVideoUrl));
  const activeLocation = useLocation();
  const navigate = useNavigate();

  let backgroundLocation = activeLocation;
  while (
    backgroundLocation.state &&
    (backgroundLocation.state as { backgroundLocation?: typeof activeLocation })
      .backgroundLocation
  ) {
    backgroundLocation = (
      backgroundLocation.state as { backgroundLocation: typeof activeLocation }
    ).backgroundLocation;
  }

  const bgPathClean =
    backgroundLocation.pathname.replace(/\/+$/, "").toLowerCase() || "/";
  const view = backgroundLocation.pathname.split("/")[1] || "home";
  const isVideoLabView =
    view === "lab" ||
    view === "studio" ||
    view === "annotator" ||
    bgPathClean === "/admin/annotator";
  const effectiveSurfaceDark = theme === "dark" || isVideoLabView;

  const [topModalChrome, setTopModalChrome] = useState(() =>
    getTopModalChrome(),
  );
  useEffect(() => {
    return subscribeModalStack(() => {
      setTopModalChrome(getTopModalChrome());
    });
  }, []);

  const effectiveChromeDark =
    theme === "dark" || isVideoLabView || isPlayingVideoOpen || topModalChrome === "dark";

  const prevSurfaceDarkRef = useRef(effectiveSurfaceDark);
  useLayoutEffect(() => {
    const isSurfaceSwitch = prevSurfaceDarkRef.current !== effectiveSurfaceDark;
    prevSurfaceDarkRef.current = effectiveSurfaceDark;
    const root = document.documentElement;
    if (isSurfaceSwitch) {
      root.setAttribute("data-theme-switching", "true");
    }
    const rootSurfaceBg = effectiveChromeDark
      ? "#030303"
      : topModalChrome === "inspector"
        ? "#FFFFFF"
        : "#FAFAFA";
    const fg = effectiveSurfaceDark ? "#f4f4f5" : "#18181b";
    document.documentElement.classList.toggle("dark", effectiveSurfaceDark);
    document.documentElement.style.colorScheme = theme === "dark" || effectiveChromeDark ? "dark" : "light";
    document.documentElement.style.backgroundColor = rootSurfaceBg;
    document.documentElement.style.color = fg;
    document.body.style.backgroundColor = rootSurfaceBg;
    document.body.style.color = fg;

    const effectiveTopChromeBg =
      effectiveChromeDark || topModalChrome === "scrim"
        ? "#030303"
        : topModalChrome === "inspector"
          ? "#FFFFFF"
          : "#FAFAFA";
    const themeColorMeta =
      document.getElementById("asr-theme-color") ||
      document.querySelector('meta[name="theme-color"]');
    if (themeColorMeta) {
      themeColorMeta.setAttribute("content", effectiveTopChromeBg);
    }

    if (isSurfaceSwitch) {
      // Flush style recalculation synchronously before paint so all surfaces cut over atomically in 1 frame
      void root.offsetHeight;
      const rafId = window.requestAnimationFrame(() => {
        root.removeAttribute("data-theme-switching");
      });
      return () => {
        window.cancelAnimationFrame(rafId);
        root.removeAttribute("data-theme-switching");
      };
    }
  }, [
    theme,
    isVideoLabView,
    isPlayingVideoOpen,
    topModalChrome,
    effectiveChromeDark,
    effectiveSurfaceDark,
  ]);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const handleOsThemeChange = (e: MediaQueryListEvent) => {
      if (readExplicitStoredTheme() !== null) return;
      syncThemeFromExternal(e.matches ? "light" : "dark");
    };
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", handleOsThemeChange);
      return () => mq.removeEventListener("change", handleOsThemeChange);
    }
    mq.addListener(handleOsThemeChange);
    return () => mq.removeListener(handleOsThemeChange);
  }, [syncThemeFromExternal]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== CONFIG.PREFS_KEY) return;
      if (!e.newValue) {
        const osLight =
          typeof window !== "undefined" &&
          window.matchMedia?.("(prefers-color-scheme: light)").matches;
        syncThemeFromExternal(osLight ? "light" : "dark");
        return;
      }
      try {
        const parsed = JSON.parse(e.newValue);
        if (parsed.theme === "light" || parsed.theme === "dark") {
          syncThemeFromExternal(parsed.theme);
        }
      } catch {
        // Ignore malformed storage updates
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [syncThemeFromExternal]);

  useEffect(() => {
    trackPageview(activeLocation.pathname);
  }, [activeLocation.pathname]);

  const hasModalBackgroundLocation = backgroundLocation !== activeLocation;
  const activeCourseId = useAppStore((s) => s.activeCourseId);
  const setActiveCourseId = useAppStore((s) => s.setActiveCourseId);
  const triggerMapReset = useAppStore((s) => s.triggerMapReset);
  const inspectorDataObj = useInspectorData() || { current: null, history: [], historyIndex: -1 };
  const inspectorData = inspectorDataObj.current;
  const coldEntryBaseUrl =
    !hasModalBackgroundLocation && inspectorData
      ? resolveEntityFallbackCloseUrl(
          activeLocation.pathname,
          activeLocation.search,
        )
      : null;

  const isCourseInspectorOpen = inspectorData?.type === "course";
  const inspectedCourseName =
    isCourseInspectorOpen && inspectorData?.data?.name && !(inspectorData as { isNotFound?: boolean })?.isNotFound
      ? String(inspectorData.data.name)
      : null;
  const prevCourseInspectorOpenRef = useRef(false);
  useEffect(() => {
    const bgView = backgroundLocation.pathname.split("/")[1] || "home";
    if (inspectedCourseName && bgView === "courses" && activeCourseId !== inspectedCourseName) {
      setActiveCourseId(inspectedCourseName);
    } else if (prevCourseInspectorOpenRef.current && !isCourseInspectorOpen) {
      setActiveCourseId(null);
    }
    prevCourseInspectorOpenRef.current = isCourseInspectorOpen;
  }, [isCourseInspectorOpen, inspectedCourseName, backgroundLocation.pathname, activeCourseId, setActiveCourseId]);

  const activeEntityType = inspectorData?.type || null;
  const activeEntityName = inspectorData?.data?.name
    ? String(inspectorData.data.name)
    : null;
  const activeEntitySlug =
    activeEntityName &&
    (activeEntityType === "player" ||
      activeEntityType === "setter" ||
      activeEntityType === "course" ||
      activeEntityType === "region")
      ? createSlug(activeEntityName)
      : null;
  const activeEntityCountry =
    activeEntityType === "region"
      ? String(
          (inspectorData?.data as { country?: string } | undefined)?.country ||
            activeEntityName ||
            "",
        ) || null
      : null;
  const activeEntityCity =
    activeEntityType === "region"
      ? String(
          (inspectorData?.data as { city?: string } | undefined)?.city || "",
        ) || null
      : null;



  const initialHydrationPathRef = useRef(activeLocation.pathname);
  useEffect(() => {
    if (typeof document === "undefined" || typeof window === "undefined") return;
    if (isLoading && activeLocation.pathname === initialHydrationPathRef.current) {
      return;
    }
    const origin = window.location.origin || "https://apexspeedrun.com";
    const bgSegments = backgroundLocation.pathname.split("/").filter(Boolean);
    const rootSeg = bgSegments[0] || "";
    const isKnownRootView =
      bgSegments.length === 0 ||
      (bgSegments.length === 1 &&
        [
          "home",
          "courses",
          "map",
          "rankings",
          "stats",
          "players",
          "teams",
          "gyms",
          "regions",
          "setters",
          "hof",
          "wof",
          "submit",
          "lab",
          "studio",
          "annotator",
        ].includes(rootSeg)) ||
      (bgSegments.length === 2 &&
        bgSegments[0] === "admin" &&
        bgSegments[1] === "annotator");

    if (!inspectorData && !isKnownRootView) {
      syncClientJsonLdTag(document, null);
      return;
    }

    const preservePrerendered =
      activeLocation.pathname === initialHydrationPathRef.current &&
      snapshotKind === "directory";
    if (activeLocation.pathname !== initialHydrationPathRef.current) {
      initialHydrationPathRef.current = "";
    }

    if (inspectorData) {
      if ((inspectorData as { isNotFound?: boolean }).isNotFound) {
        document.title = "Page Not Found | APEX SPEED RUN";
        syncClientJsonLdTag(document, null);
        return;
      }
      const rawName = String(
        inspectorData.data?.name ||
          inspectorData.data?.courseName ||
          inspectorData.data?.athleteName ||
          "",
      ).trim();
      const upperName = rawName.toUpperCase() || "DETAIL";
      const slug = createSlug(rawName || "detail");
      if (inspectorData.type === "player" || inspectorData.type === "setter") {
        const personData = inspectorData.data as {
          countryName?: string;
          homeGym?: string;
          igHandle?: string;
        };
        const flags = getCombinedFlags(inspectorData.data).trim();
        const flagPrefix = flags ? `${flags} ` : "";
        document.title =
          inspectorData.type === "setter"
            ? `${upperName} — COURSE SETTER — APEX SPEED RUN`
            : `${flagPrefix}${upperName} — APEX SPEED RUN`;
        syncClientJsonLdTag(
          document,
          buildPersonJsonLd(origin, {
            name: rawName || upperName,
            slug,
            role: inspectorData.type,
            countryName: personData?.countryName,
            homeGym: personData?.homeGym,
            igHandle: personData?.igHandle,
          }),
          { preservePrerendered },
        );
        return;
      }
      if (inspectorData.type === "course") {
        const courseData = inspectorData.data as {
          city?: string;
          stateProv?: string;
          country?: string;
          length?: string;
          elevation?: string;
          mRecord?: number | null;
          fRecord?: number | null;
          parsedCoords?: [number, number] | null;
        };
        const flags = getCombinedFlags(inspectorData.data).trim();
        const flagPrefix = flags ? `${flags} ` : "";
        document.title = `${flagPrefix}${upperName} SPEED RUN — APEX SPEED RUN`;
        syncClientJsonLdTag(
          document,
          buildCourseJsonLd(origin, {
            name: rawName || upperName,
            slug,
            city: courseData?.city,
            stateProv: courseData?.stateProv,
            country: courseData?.country,
            length: courseData?.length,
            elevation: courseData?.elevation,
            mRecord:
              typeof courseData?.mRecord === "number" ? courseData.mRecord : null,
            fRecord:
              typeof courseData?.fRecord === "number" ? courseData.fRecord : null,
            parsedCoords: courseData?.parsedCoords ?? null,
          }),
          { preservePrerendered },
        );
        return;
      }
      const kindLabel =
        inspectorData.type === "gym"
          ? "GYM"
          : inspectorData.type === "team"
            ? "TEAM"
            : "REGION";
      document.title = `${upperName} — ${kindLabel} — APEX SPEED RUN`;
      syncClientJsonLdTag(document, buildWebAppJsonLd(origin, kpiStats), {
        preservePrerendered,
      });
      return;
    }

    if (isVideoLabView) {
      document.title = "ASR VIDEO LAB — APEX SPEED RUN";
      syncClientJsonLdTag(document, buildVideoLabJsonLd(origin), {
        preservePrerendered,
      });
      return;
    }

    const searchParams = new URLSearchParams(backgroundLocation.search);
    const searchMode = (searchParams.get("mode") || "").toLowerCase();
    const teamType = (searchParams.get("teamType") || "").toLowerCase();
    const webAppJsonLd = buildWebAppJsonLd(origin, kpiStats);

    if (view === "courses" || view === "map") {
      document.title = "COURSES & MAP — APEX SPEED RUN";
    } else if (
      view === "setters" ||
      (view === "rankings" && searchMode === "setters")
    ) {
      document.title = "COURSE SETTERS — APEX SPEED RUN";
    } else if (
      view === "hof" ||
      view === "wof" ||
      (view === "rankings" && (searchMode === "hof" || searchMode === "records"))
    ) {
      document.title = "HALL OF FAME — APEX SPEED RUN";
    } else if (
      view === "teams" ||
      view === "gyms" ||
      (view === "rankings" && (searchMode === "teams" || searchMode === "clubs"))
    ) {
      document.title =
        view === "gyms" || teamType === "gyms"
          ? "GYMS — APEX SPEED RUN"
          : "TEAMS & GYMS — APEX SPEED RUN";
    } else if (view === "regions") {
      document.title = "REGIONS — APEX SPEED RUN";
    } else if (
      view === "rankings" ||
      view === "stats" ||
      view === "players"
    ) {
      document.title = "GLOBAL RANKINGS — APEX SPEED RUN";
    } else {
      document.title = "APEX SPEED RUN";
    }
    syncClientJsonLdTag(document, webAppJsonLd, { preservePrerendered });
  }, [
    isLoading,
    snapshotKind,
    activeLocation.pathname,
    backgroundLocation.pathname,
    backgroundLocation.search,
    inspectorData,
    view,
    isVideoLabView,
    kpiStats,
  ]);

  const isBlockingSubmitOpen = useAppStore(
    (s) => s.isSubmitModalOpen && !s.isSubmitMinimized,
  );
  const [hasVisitedCourses, setHasVisitedCourses] = useState(view === "courses");
  useLayoutEffect(() => {
    if (typeof document === "undefined") return;
    if (view === "courses") {
      document.documentElement.setAttribute("data-route-lock", "courses");
    } else if (isVideoLabView) {
      document.documentElement.setAttribute("data-route-lock", "lab");
    } else {
      document.documentElement.removeAttribute("data-route-lock");
    }
    return () => {
      document.documentElement.removeAttribute("data-route-lock");
    };
  }, [view, isVideoLabView]);

  useEffect(() => {
    if (view === "courses") {
      if (!hasVisitedCourses) setHasVisitedCourses(true);
      return;
    }
    if (!hasVisitedCourses) return;
    const isMobileViewport =
      typeof window !== "undefined" && window.innerWidth < 768;
    // Immediately free Mapbox WebGL (~150-250MB) when entering ASR Video Lab or opening Submit Modal
    // off-route on mobile (where CoursePinPicker mounts its own Satellite WebGL2 context).
    if (isVideoLabView || (isMobileViewport && isBlockingSubmitOpen)) {
      setHasVisitedCourses(false);
      return;
    }
    // Evict hidden Mapbox WebGL context sooner on memory-constrained mobile devices (90s)
    // vs desktop (5 min); mapViewport in useAppStore restores camera on return.
    const idleMs = isMobileViewport ? 90 * 1000 : 5 * 60 * 1000;
    const idleTimer = window.setTimeout(() => {
      setHasVisitedCourses(false);
    }, idleMs);
    return () => window.clearTimeout(idleTimer);
  }, [view, isVideoLabView, isBlockingSubmitOpen, hasVisitedCourses]);

  const [isOverHero, setIsOverHero] = useState(view === "home");
  useEffect(() => {
    if (view !== "home") {
      setIsOverHero(false);
      return;
    }
    const updateHeroOverlap = () => {
      const heroBottom =
        window.innerWidth >= 768
          ? window.innerHeight - 44
          : Math.max(window.innerHeight * 0.82, 500);
      const threshold = Math.max(heroBottom - 72, 220);
      setIsOverHero(window.scrollY < threshold);
    };
    updateHeroOverlap();
    window.addEventListener("scroll", updateHeroOverlap, { passive: true });
    window.addEventListener("resize", updateHeroOverlap, { passive: true });
    return () => {
      window.removeEventListener("scroll", updateHeroOverlap);
      window.removeEventListener("resize", updateHeroOverlap);
    };
  }, [view]);

  const handleViewChange = useCallback(
    (v: string) => {
      const targetPath = v === "home" ? "/" : `/${v}`;
      const isSameRoot =
        backgroundLocation.pathname === targetPath &&
        !backgroundLocation.search &&
        !inspectorData;
      if (v === "courses" && view === "courses" && !inspectorData) {
        if (backgroundLocation.search) {
          navigate(targetPath, { replace: true });
        }
        triggerMapReset();
        return;
      }
      if (isSameRoot) {
        if (typeof window !== "undefined" && window.scrollY > 40) {
          scrollToTopSmooth();
        } else {
          triggerRefresh();
        }
        return;
      }
      navigate(targetPath);
      scrollInstantTo(window, 0);
    },
    [
      navigate,
      backgroundLocation.pathname,
      backgroundLocation.search,
      inspectorData,
      view,
      triggerMapReset,
      triggerRefresh,
    ],
  );

  return (
    <div
      className={cn(
        "flex flex-col",
        view === "courses" || isVideoLabView
          ? "fixed inset-0 overflow-hidden"
          : "asr-min-h-screen",
        effectiveSurfaceDark
          ? "dark theme-bg-base text-zinc-100 selection:bg-orange-500/30"
          : "theme-bg-base text-zinc-900 selection:bg-orange-500/20",
      )}
    >
      {view !== "courses" && !isVideoLabView && (
        <>
          {/* Background Texture/Gradient */}
          <div
            className={cn(
              "fixed inset-0 pointer-events-none",
              theme === "dark"
                ? "bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,rgba(161,161,170,0.1),rgba(255,255,255,0))] opacity-100"
                : "bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,rgba(161,161,170,0.15),rgba(0,0,0,0))] opacity-100",
            )}
          />

          {/* Global Noise Texture — desktop only to avoid full-viewport mobile compositing overhead */}
          <div
            className={cn(
              "hidden md:block fixed inset-0 pointer-events-none textured-surface",
              theme === "dark" ? "opacity-[0.03]" : "opacity-[0.04]",
            )}
          />
        </>
      )}

      <RouteScrollRestoration />

      {showOnboarding && (
        <ModalChunkErrorBoundary
          title="How It Works"
          onDismiss={() => setShowOnboarding(false)}
        >
          <React.Suspense
            fallback={
              <ModalChunkLoadingFallback
                label="Loading Guide…"
                onCancel={() => setShowOnboarding(false)}
              />
            }
          >
            <ASROnboarding
              isOpen={showOnboarding}
              onClose={() => setShowOnboarding(false)}
            />
          </React.Suspense>
        </ModalChunkErrorBoundary>
      )}

      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:px-4 focus:py-2.5 focus:rounded-xl focus:bg-orange-600 focus:text-white focus:text-xs focus:font-black focus:uppercase focus:tracking-wider focus:shadow-xl"
      >
        Skip to content
      </a>

      <OfflineIndicator
        theme={effectiveSurfaceDark ? "dark" : theme}
        dockHidden={isVideoLabView}
      />

      {!isVideoLabView && (
        <div
          className={cn(
            "w-full flex flex-col pointer-events-auto z-[70]",
            view === "home"
              ? "fixed top-0 inset-x-0 pr-[var(--asr-scrollbar-comp,0px)]"
              : "sticky top-0",
          )}
        >
          <ASRHeader
            theme={theme as "light" | "dark"}
            setTheme={setTheme}
            eventType={eventType}
            setEventType={setEventType}
            currentView={view}
            onNavigateView={handleViewChange}
            hideTabs={
              view === "hof" ||
              view === "setters" ||
              (view === "rankings" &&
                ["setters", "teams", "clubs", "hof", "records"].includes(
                  new URLSearchParams(backgroundLocation.search).get("mode") ||
                    "",
                )) ||
              view === "home"
            }
            isTransparent={view === "home"}
            overHero={view === "home" && isOverHero}
            overDarkHero={view === "home" && theme === "dark" && isOverHero}
            activeEntitySlug={activeEntitySlug}
            activeEntityType={activeEntityType}
            activeEntityName={activeEntityName}
            activeEntityCountry={activeEntityCountry}
            activeEntityCity={activeEntityCity}
          />
        </div>
      )}

      <main
        id="main-content"
        className={cn(
          "flex-1 w-full mx-auto flex flex-col relative",
          view === "courses" || isVideoLabView || view === "home"
            ? "max-w-none pt-0"
            : "max-w-7xl pt-0 sm:pt-4",
        )}
      >
        <div className="flex-1 flex flex-col">
          {hasVisitedCourses && (
            <RouteErrorBoundary resetKey="courses-keep-alive">
              <React.Suspense
                fallback={
                  view === "courses" ? (
                    <div className="flex-1 flex flex-col items-center justify-center min-h-[50vh]">
                      <div className="w-10 h-10 border-4 border-orange-500 border-t-transparent rounded-full animate-spin opacity-70" />
                    </div>
                  ) : null
                }
              >
                <div
                  aria-hidden={view !== "courses"}
                  inert={view !== "courses" ? true : undefined}
                  className={cn(
                    "flex-1 flex flex-col",
                    view === "courses" ? "asr-fade-in" : "hidden",
                  )}
                >
                  <MapCoursesView theme={theme} isActive={view === "courses"} />
                </div>
              </React.Suspense>
            </RouteErrorBoundary>
          )}
            <RouteErrorBoundary resetKey={backgroundLocation.pathname}>
            <React.Suspense fallback={
              <div className="flex-1 flex flex-col items-center justify-center min-h-[50vh]">
                <div className="w-10 h-10 border-4 border-orange-500 border-t-transparent rounded-full animate-spin opacity-70" />
              </div>
            }>
            <Routes location={backgroundLocation}>
                <Route path="/" element={
                  <div className="flex-1 flex flex-col asr-fade-in">
                    <HomeView />
                  </div>
                } />
                <Route path="/rankings" element={
                  <div className="flex-1 flex flex-col asr-fade-in">
                    <RankingsView theme={theme} />
                  </div>
                } />
                <Route
                  path="/players/:id?"
                  element={
                    <EntityRouteBackground
                      theme={theme}
                      canonicalMode="players"
                    />
                  }
                />
                <Route
                  path="/teams/:id?"
                  element={
                    <EntityRouteBackground
                      theme={theme}
                      canonicalMode="teams"
                      canonicalTeamType="teams"
                    />
                  }
                />
                <Route
                  path="/gyms/:id?"
                  element={
                    <EntityRouteBackground
                      theme={theme}
                      canonicalMode="teams"
                      canonicalTeamType="gyms"
                    />
                  }
                />
                <Route
                  path="/regions/:id?"
                  element={
                    <EntityRouteBackground
                      theme={theme}
                      canonicalMode="hof"
                    />
                  }
                />
                <Route
                  path="/setters/:id?"
                  element={
                    <EntityRouteBackground
                      theme={theme}
                      canonicalMode="setters"
                    />
                  }
                />
                <Route path="/home" element={<Navigate to="/" replace />} />
                <Route path="/map/:id?" element={<LegacyMapRedirect />} />
                <Route path="/courses/:id?" element={null} />
                <Route path="/stats" element={<LegacyStatsRedirect />} />
                <Route path="/hof" element={<LegacyHofRedirect />} />
                <Route path="/wof" element={<LegacyHofRedirect />} />
                <Route path="/submit" element={<SubmitRouteRedirect />} />
                <Route path="/lab" element={
                  <div className="flex-1 flex flex-col bg-[#030303] text-zinc-100 [color-scheme:dark] min-h-0 z-50 relative">
                    <ASRVideoLabView />
                  </div>
                } />
                <Route path="/studio" element={<LegacyVideoLabRedirect />} />
                <Route path="/admin/annotator" element={<LegacyVideoLabRedirect />} />
                <Route path="/annotator" element={<LegacyVideoLabRedirect />} />
                <Route
                  path="*"
                  element={
                    !isLoading ? (
                      <NotFoundView
                        requestedPath={backgroundLocation.pathname}
                        theme={theme}
                      />
                    ) : (
                      <div />
                    )
                  }
                />
              </Routes>
          </React.Suspense>
          </RouteErrorBoundary>
        </div>
        {view !== "courses" && !isVideoLabView && <ASRFooter />}
      </main>

      {!isVideoLabView && (
        <ASRNavDock currentView={view} setView={handleViewChange} theme={theme} />
      )}
      {(isSearchOpen || hasOpenedSearch) && (
        <ModalChunkErrorBoundary
          title="Global Search"
          isOpen={isSearchOpen}
          onDismiss={() => setIsSearchOpen(false)}
        >
          <React.Suspense
            fallback={
              isSearchOpen ? (
                <ModalChunkLoadingFallback
                  label="Loading Search…"
                  onCancel={() => setIsSearchOpen(false)}
                />
              ) : null
            }
          >
            <ASRGlobalSearch theme={theme} />
          </React.Suspense>
        </ModalChunkErrorBoundary>
      )}

      {/* Details Modal */}
      <ASRBaseModal
        isOpen={Boolean(inspectorData)}
        onClose={closeModals}
        onBack={goBackOne}
        onForward={goForwardOne}
        canForward={canGoForward}
        coldEntryBaseUrl={coldEntryBaseUrl}
        theme={theme}
        history={inspectorDataObj.history}
        historyIndex={inspectorDataObj.historyIndex}
        onJump={(idx) => {
          const spacesToGoBack = inspectorDataObj.historyIndex - idx;
          if (spacesToGoBack > 0) {
            jumpBackSteps(spacesToGoBack);
          }
        }}
        title={
          inspectorData?.data?.name ||
          inspectorData?.data?.courseName ||
          inspectorData?.data?.athleteName ||
          "Detail"
        }
        titlePrefix={
          inspectorData?.type === "player" || inspectorData?.type === "setter"
            ? getCombinedFlags(inspectorData.data).trim() || undefined
            : undefined
        }
      >
        <RouteErrorBoundary
          resetKey={
            inspectorData
              ? `${inspectorData.type}-${inspectorData.data?.name || inspectorData.data?.pKey}`
              : "closed"
          }
        >
            <React.Suspense fallback={
          <div className="flex-1 flex flex-col items-center justify-center min-h-[50vh]">
            <div className="w-10 h-10 border-4 border-zinc-900 dark:border-zinc-100 border-t-transparent dark:border-t-transparent rounded-full animate-spin opacity-50" />
          </div>
        }>
          <InspectorBody
            key={
              inspectorData
                ? `${inspectorData.type}-${inspectorData.data?.name || inspectorData.data?.pKey}`
                : "empty"
            }
            item={inspectorData?.data}
            type={inspectorData?.type}
            options={(inspectorData as { options?: Record<string, unknown> })?.options}
            onEntityClick={navigateToEntity}
            theme={theme}
            initialMode={(inspectorData as { options?: { initialMode?: "all-time" | "2026" } })?.options?.initialMode}
            isNotFound={(inspectorData as { isNotFound?: boolean })?.isNotFound}
            requestedId={(inspectorData as { requestedId?: string })?.requestedId}
          />
        </React.Suspense>
        </RouteErrorBoundary>
      </ASRBaseModal>

      <LazyGlobalModals theme={theme} />
    </div>
  );
}

function LazyGlobalModals({ theme }: { theme: "light" | "dark" }) {
  const playingVideoUrl = useAppStore((s) => s.playingVideoUrl);
  const closeVideo = useAppStore((s) => s.closeVideo);
  const isSubmitModalOpen = useAppStore((s) => s.isSubmitModalOpen);
  const isSubmitMinimized = useAppStore((s) => s.isSubmitMinimized);
  const setIsSubmitModalOpen = useAppStore((s) => s.setIsSubmitModalOpen);
  const setIsSubmitMinimized = useAppStore((s) => s.setIsSubmitMinimized);
  const closeSubmitModal = React.useCallback(() => {
    setIsSubmitModalOpen(false);
    setIsSubmitMinimized(false);
  }, [setIsSubmitModalOpen, setIsSubmitMinimized]);
  const storyCardPreview = useAppStore((s) => s.storyCardPreview);
  const closeStoryCardPreview = useAppStore((s) => s.closeStoryCardPreview);

  return (
    <>
      {playingVideoUrl && (
        <ModalChunkErrorBoundary
          title="Video Player"
          theme="dark"
          onDismiss={closeVideo}
        >
          <React.Suspense
            fallback={
              <ModalChunkLoadingFallback
                label="Loading Video…"
                theme="dark"
                onCancel={closeVideo}
              />
            }
          >
            <ASRVideoModal />
          </React.Suspense>
        </ModalChunkErrorBoundary>
      )}
      {(isSubmitModalOpen || isSubmitMinimized) && (
        <ModalChunkErrorBoundary
          title="Submit Run or Course"
          isOpen={isSubmitModalOpen && !isSubmitMinimized}
          onDismiss={closeSubmitModal}
        >
          <React.Suspense
            fallback={
              isSubmitModalOpen && !isSubmitMinimized ? (
                <ModalChunkLoadingFallback
                  label="Loading Submit…"
                  onCancel={closeSubmitModal}
                />
              ) : null
            }
          >
            <ASRSubmitModal />
          </React.Suspense>
        </ModalChunkErrorBoundary>
      )}
      {storyCardPreview && (
        <ModalChunkErrorBoundary
          title="Share Card"
          onDismiss={closeStoryCardPreview}
        >
          <React.Suspense
            fallback={
              <ModalChunkLoadingFallback
                label="Loading Share Card…"
                onCancel={closeStoryCardPreview}
              />
            }
          >
            <StoryCardPreviewModal theme={theme} />
          </React.Suspense>
        </ModalChunkErrorBoundary>
      )}
    </>
  );
}
