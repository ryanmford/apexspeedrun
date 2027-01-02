import type {
  ComputedASRState,
  CourseData,
  GenderedCourseBoards,
  GenderedPlayerMap,
  PlayerProfile,
  RecentFeedItem,
  SetterProfile,
  TeamProfile,
  TeamsAggregated,
  WeeklyActivityPoint,
} from "../types.ts";
import {
  isPlaceholderPlayer,
  isQualifiedAthlete,
  isQualifiedTeam,
  normalizeCalendarDateString,
  normalizeCountryKey,
  normalizeName,
  parseCanonicalDayMs,
  resolveActiveSeasonYear,
  UNRANKED_TEAM_DIVIDER_LABEL,
} from "./asr-utils.ts";

export const sortAthletesWithTiebreakers = (a: PlayerProfile, b: PlayerProfile): number => {
  if (Math.abs((b.rating || 0) - (a.rating || 0)) > 0.000001) {
    return (b.rating || 0) - (a.rating || 0);
  }
  if ((b.runs || 0) !== (a.runs || 0)) {
    return (b.runs || 0) - (a.runs || 0);
  }
  return parseCanonicalDayMs(a.latestRunDate) - parseCanonicalDayMs(b.latestRunDate);
};

export function buildPlayerLeaderboardMap(
  sourceData: PlayerProfile[],
  atMet: Record<string, PlayerProfile>,
  mode: boolean | string,
): GenderedPlayerMap {
  const qualifiedM = (sourceData || [])
    .filter((p) => p.gender === "M" && isQualifiedAthlete(p, mode, "M"))
    .sort(sortAthletesWithTiebreakers);
  const qualifiedF = (sourceData || [])
    .filter((p) => p.gender === "F" && isQualifiedAthlete(p, mode, "F"))
    .sort(sortAthletesWithTiebreakers);

  const buildRankMap = (qualified: PlayerProfile[]) => {
    const rm = new Map<string, number>();
    let currRank = 1;
    let prevRating = -1;
    let prevRuns = -1;
    let prevDate = -1;

    qualified.forEach((q, i) => {
      const r = q.rating || 0;
      const runs = q.runs || 0;
      const dt = parseCanonicalDayMs(q.latestRunDate);
      if (i > 0) {
        const sameRating = Math.abs(r - prevRating) <= 0.000001;
        const sameRuns = runs === prevRuns;
        const sameDate = dt === prevDate;
        if (!sameRating || !sameRuns || !sameDate) {
          currRank = i + 1;
        }
      }
      rm.set(q.pKey, currRank);
      prevRating = r;
      prevRuns = runs;
      prevDate = dt;
    });
    return rm;
  };

  const rankMapM = buildRankMap(qualifiedM);
  const rankMapF = buildRankMap(qualifiedF);

  const mapM: Record<string, PlayerProfile> = {};
  const mapF: Record<string, PlayerProfile> = {};
  (sourceData || []).forEach((p) => {
    const rank: number | "UR" =
      p.gender === "M" ? rankMapM.get(p.pKey) || "UR" : rankMapF.get(p.pKey) || "UR";

    const metadata = atMet?.[p.pKey];
    const stats: PlayerProfile = {
      ...p,
      rank,
      allTimeFireCount: metadata?.allTimeFireCount ?? p.allTimeFireCount,
      openFireCount: metadata?.openFireCount ?? p.openFireCount,
    };
    if (p.gender === "M") mapM[p.pKey] = stats;
    else mapF[p.pKey] = stats;
  });

  return { M: mapM, F: mapF };
}

export function buildPlayerList(
  data: PlayerProfile[],
  season26Data: PlayerProfile[],
  mode: boolean | string,
  gen: "M" | "F",
): PlayerProfile[] {
  const isAllTime = mode === true || mode === "all-time";
  const athletePool = isAllTime ? data : season26Data;
  const filtered = (athletePool || []).filter(
    (p) =>
      p &&
      p.gender === gen &&
      !isPlaceholderPlayer(p.name) &&
      ((p.runs || 0) > 0 || (isAllTime && ((p.sets || 0) > 0 || (p.contributionScore || 0) > 0))),
  );

  filtered.sort(sortAthletesWithTiebreakers);

  const qual: PlayerProfile[] = [];
  const unranked: PlayerProfile[] = [];
  filtered.forEach((p) => {
    if (isQualifiedAthlete(p, mode, gen)) {
      qual.push(p);
    } else {
      unranked.push(p);
    }
  });

  let currRank = 1;
  let prevRating = -1;
  let prevRuns = -1;
  let prevDate = -1;
  const fQual: PlayerProfile[] = qual.map((p, i) => {
    const r = p.rating || 0;
    const runs = p.runs || 0;
    const dt = parseCanonicalDayMs(p.latestRunDate);
    if (i > 0) {
      const sameRating = Math.abs(r - prevRating) <= 0.000001;
      const sameRuns = runs === prevRuns;
      const sameDate = dt === prevDate;
      if (!sameRating || !sameRuns || !sameDate) {
        currRank = i + 1;
      }
    }
    prevRating = r;
    prevRuns = runs;
    prevDate = dt;
    return {
      ...p,
      currentRank: currRank,
      isQualified: true,
      shouldFade: false,
    };
  });
  const fUnranked: PlayerProfile[] = unranked.map((p) => ({
    ...p,
    currentRank: "UR",
    isQualified: false,
    shouldFade: true,
  }));

  const dividerLabel =
    mode === "2026"
      ? gen === "F"
        ? "RUN 3+ COURSES TO GET RANKED"
        : "RUN 5+ COURSES TO GET RANKED"
      : gen === "F"
        ? "RUN 4+ COURSES TO GET RANKED"
        : "RUN 8+ COURSES TO GET RANKED";

  const dividerRow: PlayerProfile = {
    pKey: `divider-${String(mode)}-${gen}`,
    name: dividerLabel,
    gender: gen,
    rating: 0,
    runs: 0,
    isDivider: true,
    label: dividerLabel,
  };

  if (mode === "2026" && fQual.length === 0) {
    return [dividerRow, ...fUnranked];
  }
  return fQual.length && fUnranked.length
    ? [...fQual, dividerRow, ...fUnranked]
    : [...fQual, ...fUnranked];
}

export const sortTeamsWithTiebreakers = (a: TeamProfile, b: TeamProfile): number => {
  if (Math.abs((b.pts || 0) - (a.pts || 0)) > 1e-6) {
    return (b.pts || 0) - (a.pts || 0);
  }
  if (Math.abs((b.squadRating || 0) - (a.squadRating || 0)) > 1e-6) {
    return (b.squadRating || 0) - (a.squadRating || 0);
  }
  const aRoster = a.totalRosterPts ?? a.pts ?? 0;
  const bRoster = b.totalRosterPts ?? b.pts ?? 0;
  if (Math.abs(bRoster - aRoster) > 1e-6) {
    return bRoster - aRoster;
  }
  return (b.runsCount || 0) - (a.runsCount || 0);
};

export function buildTeamList(
  teamsAggregated: TeamsAggregated,
  cat: "gyms" | "teams",
  mode: boolean | string,
): TeamProfile[] {
  const contextStr = mode === "2026" ? "season26" : "allTime";
  const arr = [...(teamsAggregated?.[cat]?.[contextStr] || [])]
    .filter((t) => t && !t.isDivider)
    .sort(sortTeamsWithTiebreakers);

  const qual: TeamProfile[] = [];
  const unranked: TeamProfile[] = [];
  arr.forEach((t) => {
    if (isQualifiedTeam(t)) {
      qual.push(t);
    } else {
      unranked.push(t);
    }
  });

  let currRank = 1;
  const fQual: TeamProfile[] = qual.map((t, i) => {
    if (i > 0) {
      const prev = qual[i - 1];
      const samePts = Math.abs((prev.pts || 0) - (t.pts || 0)) < 1e-6;
      const sameSquad =
        Math.abs((prev.squadRating || 0) - (t.squadRating || 0)) < 1e-6;
      const sameRoster =
        Math.abs(
          (prev.totalRosterPts ?? prev.pts ?? 0) -
            (t.totalRosterPts ?? t.pts ?? 0),
        ) < 1e-6;
      const sameRuns = (prev.runsCount || 0) === (t.runsCount || 0);
      if (!samePts || !sameSquad || !sameRoster || !sameRuns) {
        currRank = i + 1;
      }
    }
    return {
      ...t,
      category: cat,
      rank: currRank,
      currentRank: currRank,
      isQualified: true,
      shouldFade: false,
    };
  });

  const fUnranked: TeamProfile[] = unranked.map((t) => ({
    ...t,
    category: cat,
    rank: "UR" as const,
    currentRank: "UR" as const,
    isQualified: false,
    shouldFade: true,
  }));

  const dividerRow: TeamProfile = {
    category: cat,
    name: UNRANKED_TEAM_DIVIDER_LABEL,
    flag: "",
    pts: 0,
    players: [],
    playersCount: 0,
    bestPlayers: [],
    runsCount: 0,
    isDivider: true,
    label: UNRANKED_TEAM_DIVIDER_LABEL,
  };

  return fQual.length > 0 && fUnranked.length > 0
    ? [...fQual, dividerRow, ...fUnranked]
    : [...fQual, ...fUnranked];
}

export function buildCourseLists(
  masterCourseList: CourseData[],
  lbSeason26?: GenderedCourseBoards,
): {
  courseList_AT: CourseData[];
  courseList_2026: CourseData[];
} {
  const list = masterCourseList || [];

  const courseList_AT: CourseData[] = [...list]
    .filter((c) => c.isAllTimeCourse)
    .sort((a, b) => (b.totalAllTimeRuns || 0) - (a.totalAllTimeRuns || 0))
    .map((c, i) => ({ ...c, currentRank: i + 1 }));

  const courseList_2026: CourseData[] = list
    .filter((c) => c.is2026Course)
    .map((c) => {
      if (typeof c.season26Runs === "number") return c;
      const mCount = Object.keys(lbSeason26?.M?.[String(c.name).toUpperCase()] || {}).filter(
        (k) => !isPlaceholderPlayer(k),
      ).length;
      const fCount = Object.keys(lbSeason26?.F?.[String(c.name).toUpperCase()] || {}).filter(
        (k) => !isPlaceholderPlayer(k),
      ).length;
      return { ...c, season26Runs: mCount + fCount };
    })
    .sort((a, b) => (b.season26Runs || 0) - (a.season26Runs || 0))
    .map((c, i) => ({ ...c, currentRank: i + 1 }));

  return { courseList_AT, courseList_2026 };
}

export interface CompactFeedItem extends Omit<RecentFeedItem, "athlete" | "course"> {
  pKey?: string;
  courseKey?: string;
}

export interface CompactSnapshotWire
  extends Omit<
    ComputedASRState,
    | "recentFeed"
    | "setterMet"
    | "playerLB_AT"
    | "playerLB_2026"
    | "playerList_M_AT"
    | "playerList_F_AT"
    | "playerList_M_2026"
    | "playerList_F_2026"
    | "courseList_AT"
    | "courseList_2026"
    | "settersList"
    | "teamList_gyms_AT"
    | "teamList_teams_AT"
    | "teamList_gyms_2026"
    | "teamList_teams_2026"
  > {
  __compact: 1;
  recentFeed: CompactFeedItem[];
}

/**
 * Extracts compact daily run counts over the last 55 weeks so the Home 52-week
 * activity heatmap paints immediately during lean directory-snapshot startup.
 */
export function extractWeeklyRunActivity(
  state: Pick<ComputedASRState, "courseRunsHistory" | "weeklyRunActivity">,
): WeeklyActivityPoint[] {
  if (
    Array.isArray(state.weeklyRunActivity) &&
    state.weeklyRunActivity.length > 0
  ) {
    return state.weeklyRunActivity;
  }
  const history = state.courseRunsHistory;
  if (!history) return [];

  const countsByDay = new Map<string, number>();
  const cutoffMs = Date.now() - 390 * 24 * 60 * 60 * 1000;

  for (const runs of Object.values(history)) {
    if (!Array.isArray(runs)) continue;
    for (const r of runs) {
      if (!r?.date) continue;
      const dayKey = normalizeCalendarDateString(r.date);
      if (!dayKey) continue;
      const d = new Date(`${dayKey}T12:00:00Z`);
      const ts = d.getTime();
      if (Number.isNaN(ts) || ts < cutoffMs) continue;
      countsByDay.set(dayKey, (countsByDay.get(dayKey) || 0) + 1);
    }
  }

  return Array.from(countsByDay.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, count]) => ({ date, count }));
}

/**
 * Rejects degraded upstream refreshes where core entity counts are empty
 * or drop by >50% compared to the previous healthy snapshot.
 */
export function isDegradedSnapshotUpdate(
  prev: Partial<ComputedASRState> | null | undefined,
  next: Partial<ComputedASRState> | null | undefined,
): { degraded: boolean; reason?: string } {
  if (!next) {
    return { degraded: true, reason: "Next snapshot is empty" };
  }
  const nextPlayers = Array.isArray(next.data) ? next.data.length : 0;
  const nextCourses = Array.isArray(next.masterCourseList)
    ? next.masterCourseList.length
    : 0;
  const nextRuns = Number(next.kpiStats?.runs || 0);
  const nextSetters = Array.isArray(next.settersWithImpact)
    ? next.settersWithImpact.length
    : 0;

  if (nextPlayers === 0 || nextCourses === 0) {
    return {
      degraded: true,
      reason: `Incomplete core datasets (players=${nextPlayers}, courses=${nextCourses})`,
    };
  }

  if (!prev) {
    return { degraded: false };
  }

  const prevPlayers = Array.isArray(prev.data) ? prev.data.length : 0;
  const prevCourses = Array.isArray(prev.masterCourseList)
    ? prev.masterCourseList.length
    : 0;
  const prevRuns = Number(prev.kpiStats?.runs || 0);
  const prevSetters = Array.isArray(prev.settersWithImpact)
    ? prev.settersWithImpact.length
    : 0;

  if (prevPlayers >= 10 && nextPlayers < Math.floor(prevPlayers * 0.5)) {
    return {
      degraded: true,
      reason: `Player count dropped sharply (${prevPlayers} -> ${nextPlayers})`,
    };
  }
  if (prevCourses >= 10 && nextCourses < Math.floor(prevCourses * 0.5)) {
    return {
      degraded: true,
      reason: `Course count dropped sharply (${prevCourses} -> ${nextCourses})`,
    };
  }
  if (prevRuns >= 20 && nextRuns < Math.floor(prevRuns * 0.5)) {
    return {
      degraded: true,
      reason: `Run count dropped sharply (${prevRuns} -> ${nextRuns})`,
    };
  }
  if (prevSetters >= 10 && nextSetters < Math.floor(prevSetters * 0.5)) {
    return {
      degraded: true,
      reason: `Setter count dropped sharply (${prevSetters} -> ${nextSetters})`,
    };
  }

  return { degraded: false };
}

/**
 * Guards CSV ingestion against HTTP 200 HTML login/CAPTCHA interstitials,
 * gateway error pages, and empty/truncated sheet responses.
 */
export function validateSheetCsvPayload(
  csvText: string | null | undefined,
  label?: string,
): { valid: boolean; reason?: string } {
  const prefix = label ? `[${label}] ` : "";
  const trimmed = typeof csvText === "string" ? csvText.trim() : "";
  if (!trimmed) {
    return { valid: false, reason: `${prefix}CSV payload is empty` };
  }
  const head = trimmed.slice(0, 512);
  if (/<(?:!doctype\s+html|html|head|body)\b/i.test(head)) {
    return {
      valid: false,
      reason: `${prefix}Received HTML interstitial instead of CSV`,
    };
  }
  if (!trimmed.includes("\n")) {
    return {
      valid: false,
      reason: `${prefix}CSV payload contains fewer than 2 lines`,
    };
  }
  return { valid: true };
}

export interface PrerenderSnapshotThresholds {
  minPlayers?: number;
  minCourses?: number;
  minRuns?: number;
}

/**
 * Enforces minimum global entity counts and non-degraded deltas against any
 * previous snapshot before CI prerender overwrites `dist/`.
 */
export function validatePrerenderSnapshot(
  next: Partial<ComputedASRState> | null | undefined,
  prev?: Partial<ComputedASRState> | null,
  thresholds?: PrerenderSnapshotThresholds,
): { valid: boolean; reason?: string } {
  const minPlayers = thresholds?.minPlayers ?? 50;
  const minCourses = thresholds?.minCourses ?? 50;
  const minRuns = thresholds?.minRuns ?? 200;

  const degradedGuard = isDegradedSnapshotUpdate(prev ?? null, next);
  if (degradedGuard.degraded) {
    return {
      valid: false,
      reason: degradedGuard.reason || "Snapshot failed degraded-update check",
    };
  }

  const players = Array.isArray(next?.data) ? next.data.length : 0;
  const courses = Array.isArray(next?.masterCourseList)
    ? next.masterCourseList.length
    : 0;
  const runs = Number(next?.kpiStats?.runs ?? 0);

  if (players < minPlayers) {
    return {
      valid: false,
      reason: `Player count (${players}) is below minimum threshold (${minPlayers})`,
    };
  }
  if (courses < minCourses) {
    return {
      valid: false,
      reason: `Course count (${courses}) is below minimum threshold (${minCourses})`,
    };
  }
  if (runs < minRuns) {
    return {
      valid: false,
      reason: `Verified run count (${runs}) is below minimum threshold (${minRuns})`,
    };
  }

  return { valid: true };
}

/**
 * Strips 100%-redundant derived arrays/maps and embedded recentFeed objects before
 * serializing `/api/snapshot` or saving to IndexedDB.
 */
export function dehydrateSnapshot(state: ComputedASRState): CompactSnapshotWire {
  const {
    setterMet: _setterMet,
    playerLB_AT: _pLBAT,
    playerLB_2026: _pLB26,
    playerList_M_AT: _pMAT,
    playerList_F_AT: _pFAT,
    playerList_M_2026: _pM26,
    playerList_F_2026: _pF26,
    courseList_AT: _cAT,
    courseList_2026: _c26,
    settersList: _sList,
    teamList_gyms_AT: _tgAT,
    teamList_teams_AT: _ttAT,
    teamList_gyms_2026: _tg26,
    teamList_teams_2026: _tt26,
    recentFeed,
    ...core
  } = state;

  void _setterMet;
  void _pLBAT;
  void _pLB26;
  void _pMAT;
  void _pFAT;
  void _pM26;
  void _pF26;
  void _cAT;
  void _c26;
  void _sList;
  void _tgAT;
  void _ttAT;
  void _tg26;
  void _tt26;

  // Strip any legacy Open-season keys if hydrating/dehydrating an older cached object
  const cleanCore = { ...(core as Record<string, unknown>) };
  delete cleanCore.openData;
  delete cleanCore.opPerfs;
  delete cleanCore.lbOpen;
  delete cleanCore.opRawBest;
  delete cleanCore.playerLB_OP;
  delete cleanCore.courseRecords_M_OP;
  delete cleanCore.courseRecords_F_OP;
  delete cleanCore.playerList_M_OP;
  delete cleanCore.playerList_F_OP;
  delete cleanCore.courseList_OP;
  delete cleanCore.teamList_gyms_OP;
  delete cleanCore.teamList_teams_OP;

  const compactFeed: CompactFeedItem[] = (recentFeed || []).map((item) => {
    const { athlete, course, ...rest } = item;
    return {
      ...rest,
      pKey: athlete?.pKey || normalizeName(item.name || ""),
      courseKey: String(course?.name || item.courseName || "").toUpperCase(),
    };
  });

  const weeklyRunActivity = extractWeeklyRunActivity(state);

  return {
    ...(cleanCore as Omit<CompactSnapshotWire, "__compact" | "recentFeed" | "weeklyRunActivity">),
    __compact: 1,
    weeklyRunActivity,
    recentFeed: compactFeed,
  };
}

/**
 * Reconstructs all derived UI arrays, leaderboards, setter maps, and recentFeed
 * references from a compact snapshot payload in ~2-4ms. Safe to call on already-hydrated payloads.
 */
export function hydrateSnapshot(
  raw: CompactSnapshotWire | ComputedASRState,
): ComputedASRState {
  if (!("__compact" in raw) || raw.__compact !== 1) {
    return raw as ComputedASRState;
  }

  const { __compact: _flag, recentFeed: compactFeed, ...core } = raw;
  void _flag;

  const data = core.data || [];
  const season26Data = core.season26Data || [];
  const atMet = core.atMet || {};
  const cMet = core.cMet || {};
  const masterCourseList = core.masterCourseList || [];
  const settersWithImpact = core.settersWithImpact || [];
  const teamsAggregated: TeamsAggregated = {
    gyms: {
      allTime: core.teamsAggregated?.gyms?.allTime || [],
      season26: core.teamsAggregated?.gyms?.season26 || [],
    },
    teams: {
      allTime: core.teamsAggregated?.teams?.allTime || [],
      season26: core.teamsAggregated?.teams?.season26 || [],
    },
  };

  const setterMet: Record<string, SetterProfile> = {};
  settersWithImpact.forEach((s) => {
    setterMet[normalizeName(s.name)] = s;
  });

  const settersList: SetterProfile[] = [...settersWithImpact]
    .sort((a, b) => (b.impact || 0) - (a.impact || 0))
    .map((s, i) => ({ ...s, currentRank: i + 1 }));

  const { courseList_AT, courseList_2026 } = buildCourseLists(
    masterCourseList,
    core.lbSeason26,
  );

  const recentFeed: RecentFeedItem[] = (compactFeed || []).map((item) => {
    const { pKey, courseKey, ...rest } = item;
    const normPKey = pKey || normalizeName(item.name || "");
    const normCKey = courseKey || String(item.courseName || "").toUpperCase();
    return {
      ...rest,
      athlete: atMet[normPKey],
      course: { ...(cMet[normCKey] || {}), name: item.courseName },
    };
  });

  return {
    ...core,
    activeSeasonYear: core.activeSeasonYear || resolveActiveSeasonYear(),
    teamsAggregated,
    weeklyRunActivity: extractWeeklyRunActivity(core),
    recentFeed,
    setterMet,
    settersList,
    playerLB_AT: buildPlayerLeaderboardMap(data, atMet, true),
    playerLB_2026: buildPlayerLeaderboardMap(season26Data, atMet, "2026"),
    playerList_M_AT: buildPlayerList(data, season26Data, true, "M"),
    playerList_F_AT: buildPlayerList(data, season26Data, true, "F"),
    playerList_M_2026: buildPlayerList(data, season26Data, "2026", "M"),
    playerList_F_2026: buildPlayerList(data, season26Data, "2026", "F"),
    courseList_AT,
    courseList_2026,
    teamList_gyms_AT: buildTeamList(teamsAggregated, "gyms", true),
    teamList_teams_AT: buildTeamList(teamsAggregated, "teams", true),
    teamList_gyms_2026: buildTeamList(teamsAggregated, "gyms", "2026"),
    teamList_teams_2026: buildTeamList(teamsAggregated, "teams", "2026"),
  };
}

export interface DirectorySnapshotWire {
  __directory: 1;
  generatedAt: number;
  activeSeasonYear?: number;
  kpiStats: ComputedASRState["kpiStats"];
  kpiTrends: ComputedASRState["kpiTrends"];
  data: PlayerProfile[];
  season26Data: PlayerProfile[];
  masterCourseList: CourseData[];
  settersWithImpact: SetterProfile[];
  teamsAggregated: TeamsAggregated;
  searchLocations: ComputedASRState["searchLocations"];
  weeklyRunActivity: WeeklyActivityPoint[];
  recentFeed: CompactFeedItem[];
  submissionStatuses?: ComputedASRState["submissionStatuses"];
}

/**
 * Produces a lightweight directory payload for ultra-fast initial paint on static deploys
 * before the full compact snapshot finishes downloading in the background.
 */
export function serializeDirectorySnapshot(
  state: ComputedASRState,
): DirectorySnapshotWire {
  const compact = dehydrateSnapshot(state);
  return {
    __directory: 1,
    generatedAt: Date.now(),
    activeSeasonYear: compact.activeSeasonYear || resolveActiveSeasonYear(),
    kpiStats: compact.kpiStats ?? null,
    kpiTrends: compact.kpiTrends ?? null,
    data: compact.data || [],
    season26Data: compact.season26Data || [],
    masterCourseList: compact.masterCourseList || [],
    settersWithImpact: compact.settersWithImpact || [],
    teamsAggregated: {
      gyms: {
        allTime: compact.teamsAggregated?.gyms?.allTime || [],
        season26: compact.teamsAggregated?.gyms?.season26 || [],
      },
      teams: {
        allTime: compact.teamsAggregated?.teams?.allTime || [],
        season26: compact.teamsAggregated?.teams?.season26 || [],
      },
    },
    searchLocations: compact.searchLocations || [],
    weeklyRunActivity: extractWeeklyRunActivity(state),
    recentFeed: (compact.recentFeed || []).slice(0, 60),
    submissionStatuses: compact.submissionStatuses || {},
  };
}

export interface PlayerDetailPayload {
  slug: string;
  pKey: string;
  player: PlayerProfile;
  setter: SetterProfile | null;
  atPerfs: NonNullable<ComputedASRState["atPerfs"]>[string];
  season26Perfs: NonNullable<ComputedASRState["season26Perfs"]>[string];
}

export function buildPlayerDetailPayload(
  state: ComputedASRState,
  slugOrKey: string,
): PlayerDetailPayload | null {
  const target = normalizeName(slugOrKey);
  if (!target) return null;

  const pool = [...(state.data || []), ...(state.season26Data || [])];
  const matchedSetter =
    (state.settersWithImpact || []).find(
      (s) => normalizeName(s.name) === target || s.pKey === target,
    ) || null;
  const player =
    state.atMet?.[target] ||
    pool.find((p) => normalizeName(p.name) === target || p.pKey === target) ||
    (matchedSetter
      ? ({
          pKey: matchedSetter.pKey || normalizeName(matchedSetter.name),
          name: matchedSetter.name,
          gender: "M",
          rating: 0,
          runs: 0,
          sets: matchedSetter.sets,
          countryName: matchedSetter.countryName,
          homeGym: matchedSetter.homeGym,
          townFlag: matchedSetter.townFlag,
          gymFlag: matchedSetter.gymFlag,
          region: matchedSetter.region,
          location: matchedSetter.location,
          igHandle: matchedSetter.igHandle,
        } satisfies PlayerProfile)
      : null);
  if (!player) return null;

  const pKey = player.pKey || normalizeName(player.name);
  const setter =
    matchedSetter ||
    (state.settersWithImpact || []).find(
      (s) => normalizeName(s.name) === pKey,
    ) || null;

  return {
    slug: slugOrKey,
    pKey,
    player,
    setter,
    atPerfs: state.atPerfs?.[pKey] || [],
    season26Perfs: state.season26Perfs?.[pKey] || [],
  };
}

export interface CourseDetailPayload {
  slug: string;
  courseName: string;
  course: CourseData;
  runsHistory: NonNullable<ComputedASRState["courseRunsHistory"]>[string];
  recordsM_AT: NonNullable<ComputedASRState["courseRecords_M_AT"]>[string];
  recordsF_AT: NonNullable<ComputedASRState["courseRecords_F_AT"]>[string];
  recordsM_2026: NonNullable<ComputedASRState["courseRecords_M_2026"]>[string];
  recordsF_2026: NonNullable<ComputedASRState["courseRecords_F_2026"]>[string];
}

export function buildCourseDetailPayload(
  state: ComputedASRState,
  slugOrName: string,
): CourseDetailPayload | null {
  const target = normalizeName(slugOrName);
  if (!target) return null;

  const masterCourse = (state.masterCourseList || []).find(
    (c) => normalizeName(c.name) === target,
  );
  const cKey =
    masterCourse?.name?.toUpperCase() ||
    Object.keys(state.cMet || {}).find((k) => normalizeName(k) === target);
  if (!cKey) return null;

  const course: CourseData = {
    ...(state.cMet?.[cKey] || {}),
    ...(masterCourse || {}),
    name: masterCourse?.name || state.cMet?.[cKey]?.name || cKey,
  };

  return {
    slug: slugOrName,
    courseName: cKey,
    course,
    runsHistory: state.courseRunsHistory?.[cKey] || [],
    recordsM_AT: state.courseRecords_M_AT?.[cKey] || [],
    recordsF_AT: state.courseRecords_F_AT?.[cKey] || [],
    recordsM_2026: state.courseRecords_M_2026?.[cKey] || [],
    recordsF_2026: state.courseRecords_F_2026?.[cKey] || [],
  };
}

export function isDirectorySnapshotWire(
  raw: unknown,
): raw is DirectorySnapshotWire {
  return Boolean(
    raw &&
      typeof raw === "object" &&
      (raw as DirectorySnapshotWire).__directory === 1 &&
      Array.isArray((raw as DirectorySnapshotWire).masterCourseList),
  );
}

/**
 * Hydrates a lightweight DirectorySnapshotWire into a render-ready ComputedASRState
 * (with empty per-entity perf/run history maps that hydrate lazily on demand).
 */
export function hydrateDirectorySnapshot(
  raw: DirectorySnapshotWire,
): ComputedASRState {
  const data = raw.data || [];
  const season26Data = raw.season26Data || [];
  const masterCourseList = raw.masterCourseList || [];
  const settersWithImpact = raw.settersWithImpact || [];
  const teamsAggregated: TeamsAggregated = {
    gyms: {
      allTime: raw.teamsAggregated?.gyms?.allTime || [],
      season26: raw.teamsAggregated?.gyms?.season26 || [],
    },
    teams: {
      allTime: raw.teamsAggregated?.teams?.allTime || [],
      season26: raw.teamsAggregated?.teams?.season26 || [],
    },
  };

  const atMet: Record<string, PlayerProfile> = {};
  const dnMap: Record<string, string> = {};
  for (const p of [...season26Data, ...data]) {
    if (!p?.name) continue;
    const pKey = p.pKey || normalizeName(p.name);
    if (!atMet[pKey]) atMet[pKey] = p;
    if (!dnMap[pKey]) dnMap[pKey] = p.name;
  }

  const cMet: Record<string, CourseData> = {};
  for (const c of masterCourseList) {
    if (!c?.name) continue;
    cMet[c.name.toUpperCase()] = c;
  }

  const setterMet: Record<string, SetterProfile> = {};
  for (const s of settersWithImpact) {
    if (!s?.name) continue;
    setterMet[normalizeName(s.name)] = s;
  }

  const settersList: SetterProfile[] = [...settersWithImpact]
    .sort((a, b) => (b.impact || 0) - (a.impact || 0))
    .map((s, i) => ({ ...s, currentRank: i + 1 }));

  const { courseList_AT, courseList_2026 } =
    buildCourseLists(masterCourseList);

  const recentFeed: RecentFeedItem[] = (raw.recentFeed || []).map((item) => {
    const { pKey, courseKey, ...rest } = item;
    const normPKey = pKey || normalizeName(item.name || "");
    const normCKey = courseKey || String(item.courseName || "").toUpperCase();
    return {
      ...rest,
      athlete: atMet[normPKey],
      course: { ...(cMet[normCKey] || {}), name: item.courseName },
    };
  });

  return {
    data,
    season26Data,
    activeSeasonYear: raw.activeSeasonYear || resolveActiveSeasonYear(),
    atPerfs: {},
    season26Perfs: {},
    lbAT: { M: {}, F: {} },
    lbSeason26: { M: {}, F: {} },
    atMet,
    dnMap,
    cMet,
    atRawBest: {},
    season26RawBest: {},
    recentFeed,
    courseRunsHistory: {},
    weeklyRunActivity: raw.weeklyRunActivity || [],
    submissionStatuses: raw.submissionStatuses || {},
    masterCourseList,
    searchLocations: raw.searchLocations || [],
    kpiStats: raw.kpiStats ?? null,
    kpiTrends: raw.kpiTrends ?? null,
    settersWithImpact,
    setterMet,
    teamsAggregated,
    playerLB_AT: buildPlayerLeaderboardMap(data, atMet, true),
    playerLB_2026: buildPlayerLeaderboardMap(season26Data, atMet, "2026"),
    courseRecords_M_AT: {},
    courseRecords_F_AT: {},
    courseRecords_M_2026: {},
    courseRecords_F_2026: {},
    playerList_M_AT: buildPlayerList(data, season26Data, true, "M"),
    playerList_F_AT: buildPlayerList(data, season26Data, true, "F"),
    playerList_M_2026: buildPlayerList(data, season26Data, "2026", "M"),
    playerList_F_2026: buildPlayerList(data, season26Data, "2026", "F"),
    courseList_AT,
    courseList_2026,
    settersList,
    teamList_gyms_AT: buildTeamList(teamsAggregated, "gyms", true),
    teamList_teams_AT: buildTeamList(teamsAggregated, "teams", true),
    teamList_gyms_2026: buildTeamList(teamsAggregated, "gyms", "2026"),
    teamList_teams_2026: buildTeamList(teamsAggregated, "teams", "2026"),
  };
}

export function filterCoursesByLocationAndSetter<
  T extends Partial<
    Pick<
      CourseData,
      | "country"
      | "city"
      | "setter"
      | "leadSetters"
      | "assistantsetters"
      | "leadSettersNormalized"
      | "assistantSettersNormalized"
    >
  > & {
    isDivider?: boolean;
  },
>(
  courses: readonly T[],
  filters: { country?: string; city?: string; setter?: string },
): T[] {
  const normCountry = normalizeName(filters.country || "");
  const targetCountryKey = normalizeCountryKey(filters.country || "");
  const normCity = normalizeName(filters.city || "");
  const normSetter = normalizeName(filters.setter || "");
  if (!normCountry && !normCity && !normSetter) return [...courses];

  const toStringList = (val?: string | string[]): string[] => {
    if (!val) return [];
    return Array.isArray(val) ? val : [val];
  };

  return courses.filter((item) => {
    if (item?.isDivider) return true;
    if (normCountry) {
      const itemCountry = normalizeName(String(item.country || ""));
      const itemCountryKey = normalizeCountryKey(String(item.country || ""));
      const matchesCanonical =
        Boolean(targetCountryKey) && itemCountryKey === targetCountryKey;
      if (
        !matchesCanonical &&
        itemCountry !== normCountry &&
        !itemCountry.includes(normCountry)
      ) {
        return false;
      }
    }
    if (normCity) {
      const itemCity = normalizeName(String(item.city || ""));
      if (itemCity !== normCity && !itemCity.includes(normCity)) {
        return false;
      }
    }
    if (normSetter) {
      const preNormalized = [
        ...(item.leadSettersNormalized || []),
        ...(item.assistantSettersNormalized || []),
      ]
        .map((n) => normalizeName(n))
        .filter(Boolean);

      const rawCombined = [
        ...toStringList(item.leadSetters),
        ...toStringList(item.assistantsetters),
        ...toStringList(item.setter),
      ]
        .filter(Boolean)
        .join(", ");

      const parsedNames = rawCombined
        .split(/[,&+/]|\band\b/i)
        .map((n) => normalizeName(n))
        .filter(Boolean);

      const allNames = [...preNormalized, ...parsedNames];
      const exactOrPartial = allNames.some(
        (n) => n === normSetter || n.includes(normSetter),
      );
      if (!exactOrPartial) return false;
    }
    return true;
  });
}


