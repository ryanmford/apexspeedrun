/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, {
  useState,
  useCallback,
  useEffect,
  useRef,
} from "react";
import { useLocation, useNavigate, useParams, Routes, Route, Navigate } from "react-router-dom";
import {
  ArrowLeftRight,
  Pin,
} from "lucide-react";
import { ASRHeader } from "./components/common/ASRHeader";
import { ASRGlobalSearch } from "./components/common/ASRGlobalSearch";
import { ASRNavDock } from "./components/common/ASRNavDock";
import { ASRBaseModal } from "./components/common/ASRBaseModal";
import { ASRFooter } from "./components/common/ASRFooter";
import { OfflineIndicator } from "./components/common/OfflineIndicator";
import { NotFoundView } from "./components/views/NotFoundView";

const CHUNK_RELOAD_KEY = "asr_chunk_reload_ts";

const isChunkLoadError = (err: unknown): boolean => {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return (
    msg.includes("Failed to fetch dynamically imported module") ||
    msg.includes("Importing a module script failed") ||
    msg.includes("error loading dynamically imported module") ||
    msg.includes("ChunkLoadError") ||
    msg.includes("Loading chunk")
  );
};

function lazyWithRetry<T extends React.ComponentType<never>>(
  importer: () => Promise<{ default: T }>,
  retries = 2,
): React.LazyExoticComponent<T> {
  return React.lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (!isChunkLoadError(err)) throw err;
        if (attempt < retries) {
          await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
        }
      }
    }

    if (typeof window !== "undefined") {
      try {
        const lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || "0");
        const now = Date.now();
        if (!lastReload || now - lastReload > 15000) {
          sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
          window.location.reload();
          return await new Promise<never>(() => {});
        }
      } catch {
        // Ignore sessionStorage errors in restricted frames
      }
    }

    throw lastError;
  });
}

const ASROnboarding = lazyWithRetry(() => import("./components/common/ASROnboarding").then(m => ({ default: m.ASROnboarding })));
const ASRVideoModal = lazyWithRetry(() => import("./components/common/ASRVideoModal").then(m => ({ default: m.ASRVideoModal })));
const ASRSubmitModal = lazyWithRetry(() => import("./components/common/ASRSubmitModal").then(m => ({ default: m.ASRSubmitModal })));
const RankingsView = lazyWithRetry(() => import("./components/views/RankingsView").then(m => ({ default: m.RankingsView })));
const HomeView = lazyWithRetry(() => import("./components/views/HomeView").then(m => ({ default: m.HomeView })));
const MapCoursesView = lazyWithRetry(() => import("./components/views/MapCoursesView").then(m => ({ default: m.MapCoursesView })));
const ASRHOF = lazyWithRetry(() => import("./components/views/ASRHOF").then(m => ({ default: m.ASRHOF })));
const ASRVideoAnnotator = lazyWithRetry(() => import("./components/views/ASRVideoAnnotator").then(m => ({ default: m.ASRVideoAnnotator })));
const InspectorBody = lazyWithRetry(() => import("./components/inspector/InspectorBody").then(m => ({ default: m.InspectorBody })));

import { RouteScrollRestoration } from "./components/common/RouteScrollRestoration";
import { useAppStore } from "./store/useAppStore";
import { useDataStore } from "./store/useDataStore";

import {
  CONFIG,
  cn,
  createSlug,
  normalizeName,
  scrollToTopSmooth,
  trackPageview,
} from "./lib/asr-utils";

// --- CONTEXT & UTILS ---
import { ThemeContext } from "./theme-context"; // if needed
import { GlobalErrorBoundary } from "./components/common/GlobalErrorBoundary";
import { ErrorBoundary as RouteErrorBoundary } from "./components/common/ErrorBoundary";

// --- MAIN APP WRAPPER ---

import {
  useURLState,
  useAppNavigation,
  useInspectorData,
} from "./hooks/useDerivedData";
import { fetchPlayerDetail, useFetchASRData } from "./hooks/useASRData";

function LegacyMapRedirect() {
  const { id } = useParams();
  const location = useLocation();
  const target = id ? `/courses/${encodeURIComponent(id)}` : "/courses";
  return <Navigate to={`${target}${location.search}`} replace />;
}

function getInitialTheme(): "light" | "dark" {
  if (typeof window !== "undefined") {
    try {
      const url = new URL(window.location.href);
      const handoff = url.searchParams.get("theme");
      if (handoff === "light" || handoff === "dark") {
        url.searchParams.delete("theme");
        window.history.replaceState(
          window.history.state,
          "",
          `${url.pathname}${url.search}${url.hash}`,
        );
        return handoff;
      }
    } catch {
      // Ignore malformed URLs in restricted iframes
    }
  }
  try {
    if (typeof localStorage !== "undefined") {
      const p = localStorage.getItem(CONFIG.PREFS_KEY);
      if (p) {
        const prefs = JSON.parse(p);
        if (prefs.theme === "light" || prefs.theme === "dark") return prefs.theme;
      }
    }
  } catch (e) {
    console.warn("localStorage not available in current environment", e);
  }
  if (typeof window !== "undefined" && window.matchMedia) {
    if (window.matchMedia("(prefers-color-scheme: light)").matches) return "light";
  }
  return "dark";
}

export default function App() {
  const [theme, setTheme] = useState<"light" | "dark">(getInitialTheme);
  
  // Initiate global data fetching
  useFetchASRData();

  return (
    <GlobalErrorBoundary theme={theme}>
      <ThemeContext.Provider value={theme}>
        <MainAppContent theme={theme} setTheme={setTheme} />
      </ThemeContext.Provider>
    </GlobalErrorBoundary>
  );
}

function MainAppContent({ theme, setTheme }: { theme: "light" | "dark", setTheme: (theme: "light" | "dark") => void }) {
  const isLoading = useDataStore((s) => s.isLoading);
  const snapshotKind = useDataStore((s) => s.snapshotKind);
  const hydratedPlayers = useDataStore((s) => s.hydratedPlayers);
  const showOnboarding = useAppStore((s) => s.showOnboarding);
  const setShowOnboarding = useAppStore((s) => s.setShowOnboarding);
  const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);
  const setPinnedPlayerKey = useAppStore((s) => s.setPinnedPlayerKey);

  // Auto-hydrate pinned athlete's course runs when booting in lean directory mode
  useEffect(() => {
    if (snapshotKind !== "directory" || !pinnedPlayerKey) return;
    const normKey = normalizeName(pinnedPlayerKey);
    if (!normKey || hydratedPlayers[normKey]) return;
    void fetchPlayerDetail(normKey);
  }, [snapshotKind, pinnedPlayerKey, hydratedPlayers]);

  const { eventType, setEventType } = useURLState();
  const { navigateToEntity, closeModals, goBackOne, canGoForward, goForwardOne } = useAppNavigation();

  useEffect(() => {
    try {
      const p = localStorage.getItem(CONFIG.PREFS_KEY);
      const parsed = p ? JSON.parse(p) : {};
      parsed.theme = theme;
      localStorage.setItem(CONFIG.PREFS_KEY, JSON.stringify(parsed));
    } catch (e) {
      console.warn("Could not write theme to localStorage:", e);
    }

    const bg = theme === "dark" ? "#030303" : "#FAFAFA";
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.documentElement.style.backgroundColor = bg;
    document.body.style.backgroundColor = bg;

    const themeColorMeta =
      document.getElementById("asr-theme-color") ||
      document.querySelector('meta[name="theme-color"]');
    if (themeColorMeta) {
      themeColorMeta.setAttribute("content", bg);
    }
  }, [theme]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== CONFIG.PREFS_KEY || !e.newValue) return;
      try {
        const parsed = JSON.parse(e.newValue);
        if (parsed.theme === "light" || parsed.theme === "dark") {
          setTheme(parsed.theme);
        }
      } catch {
        // Ignore malformed storage updates
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [setTheme]);

  const [medalSort, setMedalSort] = useState<{ key: string; direction: "ascending" | "descending" }>({ key: "gold", direction: "descending" });

  const handleReqSort = useCallback((key: string) => {
    setMedalSort((p) => ({
      key,
      direction: p.key === key && p.direction === "descending" ? "ascending" : "descending",
    }));
  }, []);

  const activeLocation = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    trackPageview(activeLocation.pathname);
  }, [activeLocation.pathname]);

  let backgroundLocation = activeLocation;
  while (backgroundLocation.state && (backgroundLocation.state as { backgroundLocation?: typeof activeLocation }).backgroundLocation) {
    backgroundLocation = (backgroundLocation.state as { backgroundLocation: typeof activeLocation }).backgroundLocation;
  }

  const setActiveCourseId = useAppStore((s) => s.setActiveCourseId);
  const inspectorDataObj = useInspectorData() || { current: null, history: [], historyIndex: -1 };
  const inspectorData = inspectorDataObj.current;

  const isCourseInspectorOpen = inspectorData?.type === "course";
  const prevCourseInspectorOpenRef = useRef(false);
  useEffect(() => {
    if (prevCourseInspectorOpenRef.current && !isCourseInspectorOpen) {
      setActiveCourseId(null);
    }
    prevCourseInspectorOpenRef.current = isCourseInspectorOpen;
  }, [isCourseInspectorOpen, setActiveCourseId]);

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

  const view = backgroundLocation.pathname.split("/")[1] || "home";

  const [isOverDarkHero, setIsOverDarkHero] = useState(view === "home");
  useEffect(() => {
    if (view !== "home") {
      setIsOverDarkHero(false);
      return;
    }
    const updateHeroOverlap = () => {
      const heroBottom =
        window.innerWidth >= 768
          ? window.innerHeight - 44
          : window.innerHeight;
      const threshold = Math.max(heroBottom - 72, 240);
      setIsOverDarkHero(window.scrollY < threshold);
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
      if (isSameRoot) {
        scrollToTopSmooth();
        return;
      }
      navigate(targetPath);
      window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    },
    [navigate, backgroundLocation.pathname, backgroundLocation.search, inspectorData],
  );

  return (
    <div
      className={cn(
        "flex flex-col transition-colors duration-500",
        view === "courses" ? "fixed inset-0 overflow-hidden" : "min-h-[100dvh]",
        theme === "dark" 
          ? "dark theme-bg-base text-zinc-100 selection:bg-blue-500/30" 
          : "theme-bg-base text-zinc-900 selection:bg-blue-500/20",
      )}
    >
      {/* Background Texture/Gradient */}
      <div
        className={cn(
          "fixed inset-0 pointer-events-none transition-opacity duration-1000",
          theme === "dark"
            ? "bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,rgba(161,161,170,0.1),rgba(255,255,255,0))] opacity-100" // zinc-400
            : "bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,rgba(161,161,170,0.15),rgba(0,0,0,0))] opacity-100",
        )}
      />
      
      {/* Global Noise Texture */}
      <div 
        className={cn(
          "fixed inset-0 pointer-events-none textured-surface transition-opacity duration-500",
          theme === "dark" ? "opacity-[0.03] mix-blend-screen" : "opacity-[0.04] mix-blend-multiply"
        )} 
      />

      <RouteScrollRestoration />

      {showOnboarding && (
        <React.Suspense fallback={null}>
          <ASROnboarding
            isOpen={showOnboarding}
            onClose={() => setShowOnboarding(false)}
          />
        </React.Suspense>
      )}

      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:px-4 focus:py-2.5 focus:rounded-xl focus:bg-blue-600 focus:text-white focus:text-xs focus:font-black focus:uppercase focus:tracking-wider focus:shadow-xl"
      >
        Skip to content
      </a>

      <div
        className={cn(
          "w-full flex flex-col pointer-events-auto z-[70]",
          view === "home" ? "fixed top-0 inset-x-0" : "sticky top-0",
        )}
      >
        <OfflineIndicator theme={theme} />
        <ASRHeader
          theme={theme as "light" | "dark"}
          setTheme={setTheme}
          eventType={eventType}
          setEventType={setEventType}
          currentView={view}
          onNavigateView={handleViewChange}
          hideTabs={view === "hof" || view === "setters" || view === "home" || view === "admin"}
          isTransparent={view === "home"}
          overDarkHero={view === "home" && isOverDarkHero}
          activeEntitySlug={activeEntitySlug}
          activeEntityType={activeEntityType}
          activeEntityName={activeEntityName}
          activeEntityCountry={activeEntityCountry}
          activeEntityCity={activeEntityCity}
        />
      </div>

      <main
        id="main-content"
        className={cn(
          "flex-1 w-full mx-auto flex flex-col relative",
          view === "courses" || view === "admin"
            ? "max-w-none pt-0"
            : view === "home"
              ? "max-w-7xl pt-0"
              : "max-w-7xl pt-0 sm:pt-4",
        )}
      >
        <div className="flex-1 flex flex-col">
            <RouteErrorBoundary resetKey={backgroundLocation.pathname}>
            <React.Suspense fallback={
              <div className="flex-1 flex flex-col items-center justify-center min-h-[50vh]">
                <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin opacity-70" />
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
                <Route path="/players/:id?" element={
                  <div className="flex-1 flex flex-col asr-fade-in">
                    <RankingsView theme={theme} />
                  </div>
                } />
                <Route path="/teams/:id?" element={
                  <div className="flex-1 flex flex-col asr-fade-in">
                    <RankingsView theme={theme} />
                  </div>
                } />
                <Route path="/gyms/:id?" element={
                  <div className="flex-1 flex flex-col asr-fade-in">
                    <RankingsView theme={theme} />
                  </div>
                } />
                <Route path="/regions/:id?" element={
                  <div className="flex-1 flex flex-col asr-fade-in">
                    <RankingsView theme={theme} />
                  </div>
                } />
                <Route path="/setters/:id?" element={
                  <div className="flex-1 flex flex-col asr-fade-in">
                    <RankingsView theme={theme} />
                  </div>
                } />
                <Route path="/home" element={<Navigate to="/" replace />} />
                <Route path="/map/:id?" element={<LegacyMapRedirect />} />
                <Route path="/courses/:id?" element={
                  <div className="flex-1 flex flex-col asr-fade-in">
                    <MapCoursesView theme={theme} />
                  </div>
                } />
                <Route path="/hof" element={
                  <div className="flex flex-col asr-fade-in">
                    <ASRHOF
                      theme={theme}
                      onEntityClick={navigateToEntity}
                      medalSort={medalSort}
                      onMedalSort={handleReqSort}
                    />
                  </div>
                } />
                <Route path="/admin/annotator" element={
                  <div className="flex-1 flex flex-col bg-black min-h-0 z-50 relative asr-fade-in">
                    <ASRVideoAnnotator theme={theme} />
                  </div>
                } />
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
        {view !== "courses" && view !== "admin" && <ASRFooter />}
      </main>

      {view !== "admin" && (
        <ASRNavDock currentView={view} setView={handleViewChange} theme={theme} />
      )}
      <ASRGlobalSearch theme={theme} />

      {/* Details Modal */}
      <ASRBaseModal
        isOpen={Boolean(inspectorData)}
        onClose={closeModals}
        onBack={goBackOne}
        onForward={goForwardOne}
        canForward={canGoForward}
        theme={theme}
        history={inspectorDataObj.history}
        historyIndex={inspectorDataObj.historyIndex}
        onJump={(idx) => {
            const spacesToGoBack = inspectorDataObj.historyIndex - idx;
            if (spacesToGoBack > 0) {
                let targetLoc = activeLocation;
                for (let i = 0; i < spacesToGoBack; i++) {
                    if (targetLoc.state?.backgroundLocation) {
                        targetLoc = targetLoc.state.backgroundLocation;
                    }
                }
                navigate(`${targetLoc.pathname}${targetLoc.search}`, {
                    state: targetLoc.state,
                    replace: true
                });
            }
        }}
        title={
          inspectorData?.data?.name ||
          inspectorData?.data?.courseName ||
          inspectorData?.data?.athleteName ||
          "Detail"
        }
        headerActions={
          (inspectorData?.type === "player" || inspectorData?.type === "setter") &&
          (inspectorData.data?.pKey || inspectorData.data?.name) ? (
            (() => {
              const targetKey = String(
                inspectorData.data?.pKey || inspectorData.data?.name || "",
              );
              const isPinned = pinnedPlayerKey === targetKey;
              const currentParams = new URLSearchParams(activeLocation.search);
              const isCompareOpen = Boolean(currentParams.get("compare"));
              const toggleCompare = () => {
                const next = new URLSearchParams(activeLocation.search);
                if (next.get("compare")) {
                  next.delete("compare");
                } else {
                  let defaultCompare = "open";
                  if (pinnedPlayerKey && !isPinned) {
                    const pinnedObj = useDataStore.getState().atMet?.[pinnedPlayerKey];
                    if (pinnedObj?.name) {
                      defaultCompare = createSlug(pinnedObj.name);
                    }
                  }
                  next.set("compare", defaultCompare);
                }
                const qs = next.toString();
                navigate(`${activeLocation.pathname}${qs ? `?${qs}` : ""}`, {
                  state: activeLocation.state,
                  replace: true,
                });
              };
              return (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setPinnedPlayerKey(isPinned ? null : targetKey)
                    }
                    className={cn(
                      "p-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl active:scale-95 transition-all outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                      isPinned
                        ? "text-blue-500 bg-blue-500/15"
                        : theme === "dark"
                          ? "text-zinc-400 hover:text-white hover:bg-zinc-800/40"
                          : "text-zinc-500 hover:text-black hover:bg-slate-100",
                    )}
                    title={isPinned ? "Unpin athlete from Home" : "Pin athlete to Home"}
                    aria-label={isPinned ? "Unpin athlete from Home" : "Pin athlete to Home"}
                    aria-pressed={isPinned}
                  >
                    <Pin
                      size={17}
                      strokeWidth={2.5}
                      className={isPinned ? "fill-blue-500" : ""}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={toggleCompare}
                    className={cn(
                      "p-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl active:scale-95 transition-all outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                      isCompareOpen
                        ? "text-blue-500 bg-blue-500/15"
                        : theme === "dark"
                          ? "text-zinc-400 hover:text-white hover:bg-zinc-800/40"
                          : "text-zinc-500 hover:text-black hover:bg-slate-100",
                    )}
                    title={isCompareOpen ? "Close Head-to-Head" : "Compare head-to-head"}
                    aria-label={isCompareOpen ? "Close Head-to-Head" : "Compare head-to-head"}
                    aria-pressed={isCompareOpen}
                  >
                    <ArrowLeftRight size={17} strokeWidth={2.5} />
                  </button>
                </>
              );
            })()
          ) : undefined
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

      <LazyGlobalModals />
    </div>
  );
}

function LazyGlobalModals() {
  const playingVideoUrl = useAppStore((s) => s.playingVideoUrl);
  const isSubmitModalOpen = useAppStore((s) => s.isSubmitModalOpen);

  return (
    <React.Suspense fallback={null}>
      {playingVideoUrl && <ASRVideoModal />}
      {isSubmitModalOpen && <ASRSubmitModal />}
    </React.Suspense>
  );
}
