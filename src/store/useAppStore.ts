import { create } from "zustand";
import { isSafeHttpUrl } from "../lib/video-embed";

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

export interface VideoQueueItem {
  url: string;
  title?: string | null;
}

export interface AppState {
  gen: "M" | "F";
  setGen: (gen: "M" | "F") => void;
  teamCategory: "gyms" | "teams";
  setTeamCategory: (cat: "gyms" | "teams") => void;
  playingVideoUrl: string | null;
  playingVideoTitle: string | null;
  videoQueue: VideoQueueItem[];
  videoQueueIndex: number;
  setPlayingVideoUrl: (
    url: string | null,
    title?: string | null,
    queue?: VideoQueueItem[],
    queueIndex?: number,
  ) => void;
  openVideo: (
    url: string,
    title?: string | null,
    queue?: VideoQueueItem[],
    queueIndex?: number,
  ) => void;
  stepVideoQueue: (delta: -1 | 1) => void;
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
  videoQueue: [],
  videoQueueIndex: -1,
  setPlayingVideoUrl: (playingVideoUrl, title = null, queue, queueIndex) => {
    const safeUrl =
      typeof playingVideoUrl === "string" && isSafeHttpUrl(playingVideoUrl)
        ? playingVideoUrl.trim()
        : null;
    if (!safeUrl) {
      set({
        playingVideoUrl: null,
        playingVideoTitle: null,
        videoQueue: [],
        videoQueueIndex: -1,
      });
      return;
    }
    const seenQueueUrls = new Set<string>();
    const cleanQueue =
      Array.isArray(queue) && queue.length > 1
        ? queue.reduce<VideoQueueItem[]>((acc, item) => {
            if (
              !item ||
              typeof item.url !== "string" ||
              !isSafeHttpUrl(item.url)
            ) {
              return acc;
            }
            const trimmedUrl = item.url.trim();
            if (seenQueueUrls.has(trimmedUrl)) return acc;
            seenQueueUrls.add(trimmedUrl);
            acc.push({
              url: trimmedUrl,
              title: item.title ?? null,
            });
            return acc;
          }, [])
        : [];
    const resolvedIdx =
      cleanQueue.length > 1
        ? typeof queueIndex === "number" &&
          queueIndex >= 0 &&
          queueIndex < cleanQueue.length &&
          cleanQueue[queueIndex]?.url === safeUrl
          ? queueIndex
          : Math.max(
              0,
              cleanQueue.findIndex((item) => item.url === safeUrl),
            )
        : -1;
    set({
      playingVideoUrl: safeUrl,
      playingVideoTitle: title,
      videoQueue: cleanQueue.length > 1 ? cleanQueue : [],
      videoQueueIndex: cleanQueue.length > 1 ? resolvedIdx : -1,
    });
  },
  openVideo: (url, title = null, queue, queueIndex) => {
    useAppStore.getState().setPlayingVideoUrl(url, title, queue, queueIndex);
  },
  stepVideoQueue: (delta) =>
    set((prev) => {
      const len = prev.videoQueue.length;
      if (len <= 1 || prev.videoQueueIndex < 0) return prev;
      const nextIdx = (prev.videoQueueIndex + delta + len) % len;
      const nextItem = prev.videoQueue[nextIdx];
      if (!nextItem?.url) return prev;
      return {
        playingVideoUrl: nextItem.url,
        playingVideoTitle: nextItem.title ?? null,
        videoQueueIndex: nextIdx,
      };
    }),
  closeVideo: () =>
    set({
      playingVideoUrl: null,
      playingVideoTitle: null,
      videoQueue: [],
      videoQueueIndex: -1,
    }),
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

  storyCardPreview: null,
  openStoryCardPreview: (storyCardPreview) => set({ storyCardPreview }),
  closeStoryCardPreview: () => set({ storyCardPreview: null }),
}));

export function applyCrossTabAppStorageEvent(
  e: Pick<StorageEvent, "key" | "newValue">,
): void {
  if (!e) return;
  if (e.key === null) {
    useAppStore.setState({
      gen: getInitialGen(),
      teamCategory: getInitialTeamCategory(),
      mapLayerMode: getInitialMapLayerMode(),
      pinnedPlayerKey: getInitialPinnedPlayerKey(),
      recentSearchItems: getInitialRecentSearches(),
      mapFilterMode: "all",
    });
    return;
  }
  if (e.key === PINNED_PLAYER_STORAGE_KEY) {
    const nextPinned =
      typeof e.newValue === "string" && e.newValue.trim()
        ? e.newValue.trim()
        : null;
    useAppStore.setState((prev) => ({
      pinnedPlayerKey: nextPinned,
      mapFilterMode: nextPinned ? prev.mapFilterMode : "all",
    }));
    return;
  }
  if (e.key === "gen") {
    try {
      const parsed = e.newValue ? JSON.parse(e.newValue) : null;
      if (parsed === "M" || parsed === "F") {
        useAppStore.setState({ gen: parsed });
      }
    } catch {
      // ignore malformed cross-tab value
    }
    return;
  }
  if (e.key === "teamCategory") {
    try {
      const parsed = e.newValue ? JSON.parse(e.newValue) : null;
      if (parsed === "gyms" || parsed === "teams") {
        useAppStore.setState({ teamCategory: parsed });
      }
    } catch {
      // ignore malformed cross-tab value
    }
    return;
  }
  if (e.key === MAP_LAYER_STORAGE_KEY) {
    useAppStore.setState({
      mapLayerMode: e.newValue === "satellite" ? "satellite" : "street",
    });
    return;
  }
  if (e.key === RECENT_SEARCHES_STORAGE_KEY) {
    if (!e.newValue) {
      useAppStore.setState({ recentSearchItems: [] });
      return;
    }
    try {
      const parsed = JSON.parse(e.newValue);
      if (Array.isArray(parsed)) {
        useAppStore.setState({ recentSearchItems: parsed.slice(0, 6) });
      }
    } catch {
      // ignore malformed cross-tab value
    }
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", applyCrossTabAppStorageEvent);
}

