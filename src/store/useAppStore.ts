import { create } from "zustand";

export interface RecentSearchItem {
  type: "player" | "course" | "setter" | "gym" | "team" | "location";
  name: string;
  pKey?: string;
  flag?: string;
}

export interface SubmitDraft {
  mode?: "run" | "course";
  courseRunMode?: "official" | "demo";
  courseName?: string;
  location?: string;
  runTimeSec?: number;
  division?: "M" | "F";
  filename?: string;
  fps?: number;
  checkpointCount?: number;
  notes?: string;
  videoFile?: File | null;
}

export interface PendingLabHandoff {
  file: File;
  tool: "timer" | "checkpoints";
  courseName?: string;
  label?: string;
  startSec?: number | null;
  stopSec?: number | null;
}

export interface SubmitContext {
  courseName?: string;
  location?: string;
  mode?: "run" | "course";
  showReceipts?: boolean;
  prefillCity?: string;
  prefillCoords?: string;
}

export interface PendingMapFocus {
  coords: [number, number];
  zoom?: number;
}

export interface CircuitElevationStats {
  gainMeters: number;
  lossMeters: number;
  minMeters: number;
  maxMeters: number;
  sampledStops: number;
}

export interface StoryCardPreviewPayload {
  blob: Blob;
  filename: string;
  shareTitle: string;
  shareText?: string;
  shareUrl?: string;
}

export interface AppState {
  gen: "M" | "F";
  setGen: (gen: "M" | "F") => void;
  teamCategory: "gyms" | "teams";
  setTeamCategory: (cat: "gyms" | "teams") => void;
  playingVideoUrl: string | null;
  playingVideoTitle: string | null;
  setPlayingVideoUrl: (url: string | null, title?: string | null) => void;
  openVideo: (url: string, title?: string | null) => void;
  closeVideo: () => void;
  showOnboarding: boolean;
  setShowOnboarding: (show: boolean) => void;
  isSubmitModalOpen: boolean;
  setIsSubmitModalOpen: (val: boolean) => void;
  isSubmitMinimized: boolean;
  setIsSubmitMinimized: (val: boolean) => void;
  submitDraft: SubmitDraft | null;
  setSubmitDraft: (draft: SubmitDraft | null) => void;
  pendingLabHandoff: PendingLabHandoff | null;
  setPendingLabHandoff: (handoff: PendingLabHandoff | null) => void;
  submitContext: SubmitContext | null;
  openSubmitModal: (context?: SubmitContext | null) => void;
  isSearchOpen: boolean;
  setIsSearchOpen: (val: boolean) => void;
  openSearch: () => void;
  activeCourseId: string | null;
  setActiveCourseId: (id: string | null) => void;
  pendingMapFocus: PendingMapFocus | null;
  setPendingMapFocus: (focus: PendingMapFocus | null) => void;

  // Global UI Toggles & States
  isNavCompact: boolean;
  setIsNavCompact: (val: boolean) => void;
  isKeyboardOpen: boolean;
  setIsKeyboardOpen: (val: boolean) => void;
  hoveredCourseId: string | null;
  setHoveredCourseId: (id: string | null) => void;
  isMapLocating: boolean;
  setIsMapLocating: (val: boolean) => void;
  isMapReady: boolean;
  setIsMapReady: (val: boolean) => void;
  userLocation: [number, number] | null;
  setUserLocation: (loc: [number, number] | null) => void;
  userLocationAccuracy: number | null;
  setUserLocationAccuracy: (acc: number | null) => void;
  mapViewport: { center: [number, number]; zoom: number } | null;
  setMapViewport: (vp: { center: [number, number]; zoom: number } | null) => void;
  mapResetTrigger: number;
  triggerMapReset: () => void;
  mapLayerMode: "street" | "satellite";
  setMapLayerMode: (mode: "street" | "satellite") => void;
  mapFilterMode: "all" | "boost" | "cleared" | "unrun";
  setMapFilterMode: (mode: "all" | "boost" | "cleared" | "unrun") => void;
  courseSortMode: "runs" | "nearest";
  setCourseSortMode: (mode: "runs" | "nearest") => void;
  circuitElevation: CircuitElevationStats | null;
  setCircuitElevation: (stats: CircuitElevationStats | null) => void;

  // Pinned Athlete (persisted in localStorage)
  pinnedPlayerKey: string | null;
  setPinnedPlayerKey: (key: string | null, gender?: "M" | "F") => void;

  // Most recently inspected course (in-memory session cue for Submit quick-pick)
  lastViewedCourseName: string | null;
  setLastViewedCourseName: (name: string | null) => void;

  // Recent Command-Palette Searches (persisted in localStorage)
  recentSearchItems: RecentSearchItem[];
  addRecentSearchItem: (item: RecentSearchItem) => void;
  clearRecentSearches: () => void;

  // HomeView Caching & State
  homeVisibleRuns: number;
  setHomeVisibleRuns: (val: number) => void;
  homeVisibleSets: number;
  setHomeVisibleSets: (val: number) => void;

  // Legacy Rivalry Drawer State (kept for compatibility)
  isRivalryOpen: boolean;
  setIsRivalryOpen: (val: boolean) => void;
  rivalryOpponentKey: string | null;
  setRivalryOpponentKey: (key: string | null) => void;

  // 9:16 Story Card Preview Modal
  storyCardPreview: StoryCardPreviewPayload | null;
  openStoryCardPreview: (payload: StoryCardPreviewPayload) => void;
  closeStoryCardPreview: () => void;
}

const PINNED_PLAYER_STORAGE_KEY = "asr_pinned_player_key";
const RECENT_SEARCHES_STORAGE_KEY = "asr_recent_searches_v1";
const MAP_LAYER_STORAGE_KEY = "asr_map_layer_mode";

const getInitialGen = (): "M" | "F" => {
  try {
    return JSON.parse(localStorage.getItem("gen") || "null") || "M";
  } catch {
    return "M";
  }
};

const getInitialTeamCategory = (): "gyms" | "teams" => {
  try {
    const val = JSON.parse(localStorage.getItem("teamCategory") || "null");
    if (val === "countries") return "teams";
    return val || "teams";
  } catch {
    return "teams";
  }
};

const getInitialMapLayerMode = (): "street" | "satellite" => {
  try {
    const val = localStorage.getItem(MAP_LAYER_STORAGE_KEY);
    return val === "satellite" ? "satellite" : "street";
  } catch {
    return "street";
  }
};

const getInitialPinnedPlayerKey = (): string | null => {
  try {
    const val = localStorage.getItem(PINNED_PLAYER_STORAGE_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
};

const getInitialRecentSearches = (): RecentSearchItem[] => {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 6) : [];
  } catch {
    return [];
  }
};

export const useAppStore = create<AppState>((set) => ({
  gen: getInitialGen(),
  setGen: (gen) => {
    try {
      localStorage.setItem("gen", JSON.stringify(gen));
    } catch {
      // ignore storage errors
    }
    set({ gen });
  },
  teamCategory: getInitialTeamCategory(),
  setTeamCategory: (teamCategory) => {
    try {
      localStorage.setItem("teamCategory", JSON.stringify(teamCategory));
    } catch {
      // ignore storage errors
    }
    set({ teamCategory });
  },
  playingVideoUrl: null,
  playingVideoTitle: null,
  setPlayingVideoUrl: (playingVideoUrl, title = null) =>
    set({ playingVideoUrl, playingVideoTitle: playingVideoUrl ? title : null }),
  openVideo: (url, title = null) =>
    set({ playingVideoUrl: url, playingVideoTitle: title }),
  closeVideo: () => set({ playingVideoUrl: null, playingVideoTitle: null }),
  showOnboarding: false,
  setShowOnboarding: (showOnboarding) => set({ showOnboarding }),
  isSubmitModalOpen: false,
  setIsSubmitModalOpen: (isSubmitModalOpen) =>
    set((prev) => ({
      isSubmitModalOpen,
      isSubmitMinimized: false,
      submitDraft: isSubmitModalOpen ? prev.submitDraft : null,
      submitContext: isSubmitModalOpen ? prev.submitContext : null,
    })),
  isSubmitMinimized: false,
  setIsSubmitMinimized: (isSubmitMinimized) =>
    set((prev) => ({
      isSubmitMinimized,
      isSubmitModalOpen: isSubmitMinimized ? true : prev.isSubmitModalOpen,
    })),
  submitDraft: null,
  setSubmitDraft: (submitDraft) => set({ submitDraft }),
  pendingLabHandoff: null,
  setPendingLabHandoff: (pendingLabHandoff) => set({ pendingLabHandoff }),
  submitContext: null,
  openSubmitModal: (context = null) =>
    set((prev) => ({
      isSubmitModalOpen: true,
      isSubmitMinimized: false,
      submitContext: context ?? prev.submitContext,
    })),
  isSearchOpen: false,
  setIsSearchOpen: (isSearchOpen) => set({ isSearchOpen }),
  openSearch: () => set({ isSearchOpen: true }),
  activeCourseId: null,
  setActiveCourseId: (activeCourseId) => set({ activeCourseId }),
  pendingMapFocus: null,
  setPendingMapFocus: (pendingMapFocus) => set({ pendingMapFocus }),

  isNavCompact: false,
  setIsNavCompact: (isNavCompact) => set({ isNavCompact }),
  isKeyboardOpen: false,
  setIsKeyboardOpen: (isKeyboardOpen) => set({ isKeyboardOpen }),
  hoveredCourseId: null,
  setHoveredCourseId: (hoveredCourseId) => set({ hoveredCourseId }),
  isMapLocating: false,
  setIsMapLocating: (isMapLocating) => set({ isMapLocating }),
  isMapReady: false,
  setIsMapReady: (isMapReady) => set({ isMapReady }),
  userLocation: null,
  setUserLocation: (userLocation) => set({ userLocation }),
  userLocationAccuracy: null,
  setUserLocationAccuracy: (userLocationAccuracy) =>
    set({ userLocationAccuracy }),
  mapViewport: null,
  setMapViewport: (mapViewport) => set({ mapViewport }),
  mapResetTrigger: 0,
  triggerMapReset: () => set((s) => ({ mapResetTrigger: s.mapResetTrigger + 1 })),
  mapLayerMode: getInitialMapLayerMode(),
  setMapLayerMode: (mapLayerMode) => {
    try {
      localStorage.setItem(MAP_LAYER_STORAGE_KEY, mapLayerMode);
    } catch {
      // ignore storage errors
    }
    set({ mapLayerMode });
  },
  mapFilterMode: "all",
  setMapFilterMode: (mapFilterMode) => set({ mapFilterMode }),
  courseSortMode: "runs",
  setCourseSortMode: (courseSortMode) => set({ courseSortMode }),
  circuitElevation: null,
  setCircuitElevation: (circuitElevation) => set({ circuitElevation }),

  pinnedPlayerKey: getInitialPinnedPlayerKey(),
  setPinnedPlayerKey: (pinnedPlayerKey, gender) => {
    const syncGen: "M" | "F" | null =
      pinnedPlayerKey && (gender === "M" || gender === "F") ? gender : null;
    try {
      if (pinnedPlayerKey) {
        localStorage.setItem(PINNED_PLAYER_STORAGE_KEY, pinnedPlayerKey);
      } else {
        localStorage.removeItem(PINNED_PLAYER_STORAGE_KEY);
      }
      if (syncGen) {
        localStorage.setItem("gen", JSON.stringify(syncGen));
      }
    } catch {
      // ignore storage errors
    }
    set((prev) => ({
      pinnedPlayerKey,
      ...(syncGen ? { gen: syncGen } : {}),
      mapFilterMode: pinnedPlayerKey ? prev.mapFilterMode : "all",
    }));
  },

  lastViewedCourseName: null,
  setLastViewedCourseName: (lastViewedCourseName) => set({ lastViewedCourseName }),

  recentSearchItems: getInitialRecentSearches(),
  addRecentSearchItem: (item) =>
    set((prev) => {
      const key = `${item.type}:${(item.pKey || item.name).toLowerCase()}`;
      const next = [
        item,
        ...prev.recentSearchItems.filter(
          (existing) =>
            `${existing.type}:${(existing.pKey || existing.name).toLowerCase()}` !==
            key,
        ),
      ].slice(0, 6);
      try {
        localStorage.setItem(RECENT_SEARCHES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return { recentSearchItems: next };
    }),
  clearRecentSearches: () => {
    try {
      localStorage.removeItem(RECENT_SEARCHES_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    set({ recentSearchItems: [] });
  },

  homeVisibleRuns: 10,
  setHomeVisibleRuns: (homeVisibleRuns) => set({ homeVisibleRuns }),
  homeVisibleSets: 10,
  setHomeVisibleSets: (homeVisibleSets) => set({ homeVisibleSets }),

  isRivalryOpen: false,
  setIsRivalryOpen: (isRivalryOpen) => set({ isRivalryOpen }),
  rivalryOpponentKey: null,
  setRivalryOpponentKey: (rivalryOpponentKey) => set({ rivalryOpponentKey }),

  storyCardPreview: null,
  openStoryCardPreview: (storyCardPreview) => set({ storyCardPreview }),
  closeStoryCardPreview: () => set({ storyCardPreview: null }),
}));
