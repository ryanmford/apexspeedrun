import { create } from "zustand";
import type {
  CourseData,
  CourseRecordEntry,
  CourseRunEntry,
  GenderedCourseBoards,
  GenderedPlayerMap,
  KpiStats,
  KpiTrends,
  PlayerPerformance,
  PlayerProfile,
  RawBestRun,
  RecentFeedItem,
  SearchLocationItem,
  SetterProfile,
  SubmissionStatusEntry,
  TeamProfile,
  TeamsAggregated,
  WeeklyActivityPoint,
} from "../types";
import type {
  CourseDetailPayload,
  PlayerDetailPayload,
} from "../lib/asr-snapshot";
import { resolveActiveSeasonYear } from "../lib/asr-utils";

export type SnapshotKind = "none" | "directory" | "full";

export interface ASRDataState {
  data: PlayerProfile[];
  season26Data: PlayerProfile[];
  atPerfs: Record<string, PlayerPerformance[]>;
  season26Perfs: Record<string, PlayerPerformance[]>;
  lbAT: GenderedCourseBoards;
  lbSeason26: GenderedCourseBoards;
  atMet: Record<string, PlayerProfile>;
  dnMap: Record<string, string>;
  cMet: Record<string, CourseData>;
  atRawBest: Record<string, Record<string, RawBestRun>>;
  season26RawBest: Record<string, Record<string, RawBestRun>>;
  recentFeed: RecentFeedItem[];
  courseRunsHistory: Record<string, CourseRunEntry[]>;
  weeklyRunActivity: WeeklyActivityPoint[];
  submissionStatuses: Record<string, SubmissionStatusEntry>;

  // Computed Data
  masterCourseList: CourseData[];
  searchLocations: SearchLocationItem[];
  kpiStats: KpiStats | null;
  kpiTrends: KpiTrends | null;
  settersWithImpact: SetterProfile[];
  setterMet: Record<string, SetterProfile>;
  teamsAggregated: TeamsAggregated;
  playerLB_AT: GenderedPlayerMap;
  playerLB_2026: GenderedPlayerMap;

  // Pre-computed lists
  courseRecords_M_AT: Record<string, CourseRecordEntry[]>;
  courseRecords_F_AT: Record<string, CourseRecordEntry[]>;
  courseRecords_M_2026: Record<string, CourseRecordEntry[]>;
  courseRecords_F_2026: Record<string, CourseRecordEntry[]>;
  playerList_M_AT: PlayerProfile[];
  playerList_F_AT: PlayerProfile[];
  playerList_M_2026: PlayerProfile[];
  playerList_F_2026: PlayerProfile[];
  courseList_AT: CourseData[];
  courseList_2026: CourseData[];
  settersList: SetterProfile[];
  teamList_gyms_AT: TeamProfile[];
  teamList_teams_AT: TeamProfile[];
  teamList_gyms_2026: TeamProfile[];
  teamList_teams_2026: TeamProfile[];

  // Two-phase hydration tracking
  snapshotKind: SnapshotKind;
  hydratedPlayers: Record<string, boolean>;
  hydratedCourses: Record<string, boolean>;

  isLoading: boolean;
  isSyncing: boolean;
  hasError: boolean;
  hasPartialError: boolean;
  lastUpdated: number | null;
  activeSeasonYear: number;
  refreshTrigger: number;
  triggerRefresh: () => void;

  setData: (payload: Partial<ASRDataState>) => void;
  hydratePlayerDetail: (detail: PlayerDetailPayload) => void;
  hydrateCourseDetail: (detail: CourseDetailPayload) => void;
  setFetchStatus: (status: {
    isLoading?: boolean;
    isSyncing?: boolean;
    hasError?: boolean;
    hasPartialError?: boolean;
  }) => void;
}

const EMPTY_TEAMS_AGGREGATED: TeamsAggregated = {
  gyms: { allTime: [], season26: [] },
  teams: { allTime: [], season26: [] },
};

export const useDataStore = create<ASRDataState>((set) => ({
  data: [],
  season26Data: [],
  atPerfs: {},
  season26Perfs: {},
  lbAT: { M: {}, F: {} },
  lbSeason26: { M: {}, F: {} },
  atMet: {},
  dnMap: {},
  cMet: {},
  atRawBest: {},
  season26RawBest: {},
  recentFeed: [],
  courseRunsHistory: {},
  weeklyRunActivity: [],
  submissionStatuses: {},

  masterCourseList: [],
  searchLocations: [],
  kpiStats: null,
  kpiTrends: null,
  settersWithImpact: [],
  setterMet: {},
  teamsAggregated: EMPTY_TEAMS_AGGREGATED,
  playerLB_AT: { M: {}, F: {} },
  playerLB_2026: { M: {}, F: {} },

  courseRecords_M_AT: {},
  courseRecords_F_AT: {},
  courseRecords_M_2026: {},
  courseRecords_F_2026: {},

  playerList_M_AT: [],
  playerList_F_AT: [],
  playerList_M_2026: [],
  playerList_F_2026: [],
  courseList_AT: [],
  courseList_2026: [],
  settersList: [],
  teamList_gyms_AT: [],
  teamList_teams_AT: [],
  teamList_gyms_2026: [],
  teamList_teams_2026: [],

  snapshotKind: "none",
  hydratedPlayers: {},
  hydratedCourses: {},

  isLoading: true,
  isSyncing: false,
  hasError: false,
  hasPartialError: false,
  lastUpdated: null,
  activeSeasonYear: resolveActiveSeasonYear(),
  refreshTrigger: 0,

  triggerRefresh: () =>
    set((state) => ({ refreshTrigger: state.refreshTrigger + 1 })),

  setData: (payload) =>
    set((state) => {
      const nextKind = payload.snapshotKind ?? state.snapshotKind;
      const hasLoadedFullCatalog =
        state.snapshotKind === "full" &&
        (state.data.length > 0 || state.masterCourseList.length > 0);

      // Never downgrade an already-hydrated full snapshot back to a directory snapshot
      if (hasLoadedFullCatalog && nextKind === "directory") {
        return state;
      }

      // When applying or refreshing a directory snapshot, preserve any already-hydrated per-entity slices
      // (including entity details primed in main.tsx before snapshot-directory.json resolves)
      if (nextKind === "directory" && !hasLoadedFullCatalog) {
        const mergedAtMet = payload.atMet ? { ...payload.atMet } : { ...state.atMet };
        for (const pKey of Object.keys(state.hydratedPlayers)) {
          if (state.atMet[pKey]) {
            mergedAtMet[pKey] = { ...(mergedAtMet[pKey] || {}), ...state.atMet[pKey] };
          }
        }
        const mergedCMet = payload.cMet ? { ...payload.cMet } : { ...state.cMet };
        for (const cKey of Object.keys(state.hydratedCourses)) {
          if (state.cMet[cKey]) {
            mergedCMet[cKey] = { ...(mergedCMet[cKey] || {}), ...state.cMet[cKey] };
          }
        }
        const mergedSetterMet = payload.setterMet
          ? { ...payload.setterMet }
          : { ...state.setterMet };
        for (const pKey of Object.keys(state.hydratedPlayers)) {
          if (state.setterMet[pKey]) {
            mergedSetterMet[pKey] = {
              ...(mergedSetterMet[pKey] || {}),
              ...state.setterMet[pKey],
            };
          }
        }
        return {
          ...state,
          ...payload,
          snapshotKind: "directory",
          atMet: mergedAtMet,
          cMet: mergedCMet,
          setterMet: mergedSetterMet,
          atPerfs: { ...(payload.atPerfs || {}), ...state.atPerfs },
          season26Perfs: {
            ...(payload.season26Perfs || {}),
            ...state.season26Perfs,
          },
          courseRunsHistory: {
            ...(payload.courseRunsHistory || {}),
            ...state.courseRunsHistory,
          },
          submissionStatuses: {
            ...state.submissionStatuses,
            ...(payload.submissionStatuses || {}),
          },
          courseRecords_M_AT: {
            ...(payload.courseRecords_M_AT || {}),
            ...state.courseRecords_M_AT,
          },
          courseRecords_F_AT: {
            ...(payload.courseRecords_F_AT || {}),
            ...state.courseRecords_F_AT,
          },
          courseRecords_M_2026: {
            ...(payload.courseRecords_M_2026 || {}),
            ...state.courseRecords_M_2026,
          },
          courseRecords_F_2026: {
            ...(payload.courseRecords_F_2026 || {}),
            ...state.courseRecords_F_2026,
          },
          hydratedPlayers: state.hydratedPlayers,
          hydratedCourses: state.hydratedCourses,
        };
      }

      return {
        ...state,
        ...payload,
        snapshotKind: nextKind,
      };
    }),

  hydratePlayerDetail: (detail) =>
    set((state) => {
      if (!detail?.pKey) return state;
      const pKey = detail.pKey;
      return {
        atMet: detail.player
          ? { ...state.atMet, [pKey]: { ...(state.atMet[pKey] || {}), ...detail.player } }
          : state.atMet,
        setterMet: detail.setter
          ? { ...state.setterMet, [pKey]: detail.setter }
          : state.setterMet,
        atPerfs: { ...state.atPerfs, [pKey]: detail.atPerfs || [] },
        season26Perfs: {
          ...state.season26Perfs,
          [pKey]: detail.season26Perfs || [],
        },
        hydratedPlayers: { ...state.hydratedPlayers, [pKey]: true },
      };
    }),

  hydrateCourseDetail: (detail) =>
    set((state) => {
      if (!detail?.courseName) return state;
      const cKey = detail.courseName.toUpperCase();
      return {
        cMet: detail.course
          ? { ...state.cMet, [cKey]: { ...(state.cMet[cKey] || {}), ...detail.course } }
          : state.cMet,
        courseRunsHistory: {
          ...state.courseRunsHistory,
          [cKey]: detail.runsHistory || [],
        },
        courseRecords_M_AT: {
          ...state.courseRecords_M_AT,
          [cKey]: detail.recordsM_AT || [],
        },
        courseRecords_F_AT: {
          ...state.courseRecords_F_AT,
          [cKey]: detail.recordsF_AT || [],
        },
        courseRecords_M_2026: {
          ...state.courseRecords_M_2026,
          [cKey]: detail.recordsM_2026 || [],
        },
        courseRecords_F_2026: {
          ...state.courseRecords_F_2026,
          [cKey]: detail.recordsF_2026 || [],
        },
        hydratedCourses: { ...state.hydratedCourses, [cKey]: true },
      };
    }),

  setFetchStatus: (status) => set((state) => ({ ...state, ...status })),
}));
