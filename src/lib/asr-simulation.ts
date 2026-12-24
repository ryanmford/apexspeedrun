import type {
  CourseData,
  CourseRunEntry,
  GenderedCourseBoards,
  PlayerPerformance,
  PlayerProfile,
  SetterProfile,
} from "../types.ts";
import { sortAthletesWithTiebreakers } from "./asr-snapshot.ts";
import {
  CONFIG,
  isPlaceholderPlayer,
  isQualifiedAthlete,
  normalizeCountryKey,
  parseCalendarDate,
  resolvePlayerCountries,
  robustSort,
} from "./asr-utils.ts";
import { computeDistanceKm } from "./geo-utils.ts";

const toTimestamp = (d?: Date | string): number => {
  if (!d) return Infinity;
  const parsed = parseCalendarDate(d);
  const t = parsed ? parsed.getTime() : NaN;
  return isNaN(t) ? Infinity : t;
};

export function computeSimulatedPlacement(
  targetTime: number,
  records: Array<{ time: number; rank: number | string }>,
  courseRecord?: number,
) {
  const hasFasterUnlistedCR =
    courseRecord !== undefined &&
    courseRecord > 0 &&
    targetTime > courseRecord &&
    !records.some((r) => r.time > 0 && r.time <= courseRecord);

  let rank = hasFasterUnlistedCR ? 2 : 1;
  for (let i = 0; i < records.length; i++) {
    if (targetTime < records[i].time) {
      break;
    }
    if (targetTime === records[i].time) {
      rank = Number(records[i].rank);
      break;
    }
    rank++;
  }
  return rank;
}

export function computeOriginalRanks(athletePool: PlayerProfile[]) {
  const ranks: Record<string, number> = {};
  const sorted = [...athletePool]
    .filter((a) => a.currentRank !== "UR" && a.rating !== undefined)
    .sort(sortAthletesWithTiebreakers);
  let currRank = 1;
  let prevRating = -1;
  let prevRuns = -1;
  let prevDate = -1;
  sorted.forEach((a, idx) => {
    const r = a.rating || 0;
    const runs = a.runs || 0;
    const date = toTimestamp(a.latestRunDate);
    if (
      Math.abs(r - prevRating) > 0.000001 ||
      runs !== prevRuns ||
      date !== prevDate
    ) {
      currRank = idx + 1;
      prevRating = r;
      prevRuns = runs;
      prevDate = date;
    }
    ranks[a.pKey] = currRank;
  });
  return ranks;
}

export function computeLiveLadderWindow(
  records: Array<{ pKey: string; time: number; pts: number; rank: number | string }>,
  myKey: string,
  myName: string,
  targetTime: number,
  simulatedPts: number,
  athletePool: PlayerProfile[],
  courseRecord?: number,
) {
  const recordsWithMe = [...records];
  const myIndex = recordsWithMe.findIndex((r) => r.pKey === myKey);

  if (myIndex !== -1) {
    recordsWithMe[myIndex] = { ...recordsWithMe[myIndex], time: targetTime, pts: simulatedPts };
  } else {
    recordsWithMe.push({ pKey: myKey, time: targetTime, pts: simulatedPts, rank: 0 });
  }

  const nameByKey = new Map<string, string>();
  for (let i = 0; i < athletePool.length; i++) {
    const a = athletePool[i];
    if (a?.pKey) nameByKey.set(a.pKey, a.name);
  }

  const namedRecords = recordsWithMe.map((r) => ({
    ...r,
    name: r.pKey === myKey ? myName : nameByKey.get(r.pKey) || "Unknown",
    isMe: r.pKey === myKey,
  }));

  namedRecords.sort((a, b) => a.time - b.time);

  const hasFasterUnlistedCR =
    courseRecord !== undefined &&
    courseRecord > 0 &&
    targetTime > courseRecord &&
    !records.some((r) => r.time > 0 && r.time <= courseRecord);
  const rankOffset = hasFasterUnlistedCR ? 1 : 0;

  let curRank = 1 + rankOffset;
  for (let i = 0; i < namedRecords.length; i++) {
    if (i > 0 && namedRecords[i].time > namedRecords[i - 1].time) {
      curRank = i + 1 + rankOffset;
    }
    namedRecords[i].rank = curRank;
  }

  const myLiveRankIndex = namedRecords.findIndex((r) => r.isMe);
  const startIdx = Math.max(0, myLiveRankIndex - 1);
  const endIdx = Math.min(namedRecords.length, startIdx + 3);

  let finalStart = startIdx;
  if (endIdx - startIdx < 3) {
    finalStart = Math.max(0, endIdx - 3);
  }

  return namedRecords.slice(finalStart, endIdx);
}

export interface SimulatorContext {
  courseName: string;
  records: Array<{ pKey: string; time: number; pts: number; rank: number | string }>;
  athletePool: PlayerProfile[];
  athleteByKey: Map<string, PlayerProfile>;
  existingTimesList: Record<string, number>;
  otherCoursePts: Record<string, number>;
  otherCourseCount: Record<string, number>;
  originalRanks: Record<string, number>;
}

export function buildSimulatorContext(
  courseName: string,
  records: Array<{ pKey: string; time: number; pts: number; rank: number | string }>,
  fullLeaderboards: Record<string, Record<string, number>>,
  athletePool: PlayerProfile[],
  originalRanks: Record<string, number>,
): SimulatorContext {
  const existingTimesList = fullLeaderboards[courseName] || {};
  const otherCourseRecords: Record<string, number> = {};
  const otherCourseNames: string[] = [];

  for (const cName of Object.keys(fullLeaderboards)) {
    if (cName === courseName) continue;
    const board = fullLeaderboards[cName];
    if (!board) continue;
    let minTime = Infinity;
    for (const pKey in board) {
      const t = board[pKey];
      if (typeof t === "number" && t > 0 && t < minTime) {
        minTime = t;
      }
    }
    if (minTime !== Infinity) {
      otherCourseRecords[cName] = minTime;
      otherCourseNames.push(cName);
    }
  }

  const athleteByKey = new Map<string, PlayerProfile>();
  const otherCoursePts: Record<string, number> = {};
  const otherCourseCount: Record<string, number> = {};

  for (let i = 0; i < athletePool.length; i++) {
    const pt = athletePool[i];
    athleteByKey.set(pt.pKey, pt);
    let pts = 0;
    let count = 0;
    for (let j = 0; j < otherCourseNames.length; j++) {
      const cName = otherCourseNames[j];
      const time = fullLeaderboards[cName]?.[pt.pKey];
      const cr = otherCourseRecords[cName];
      if (typeof time === "number" && time > 0 && cr > 0) {
        pts += Math.min(100, (cr / time) * 100);
        count++;
      }
    }
    otherCoursePts[pt.pKey] = pts;
    otherCourseCount[pt.pKey] = count;
  }

  return {
    courseName,
    records,
    athletePool,
    athleteByKey,
    existingTimesList,
    otherCoursePts,
    otherCourseCount,
    originalRanks,
  };
}

export function computeSimulatedGlobalImpactFromContext(
  ctx: SimulatorContext,
  selectedAthlete: PlayerProfile,
  targetTime: number,
  courseRecord: number,
) {
  const { existingTimesList, athletePool, otherCoursePts, otherCourseCount, originalRanks } = ctx;

  let minOtherTime = Infinity;
  for (const pKey in existingTimesList) {
    const t = existingTimesList[pKey];
    if (pKey !== selectedAthlete.pKey && typeof t === "number" && t > 0 && t < minOtherTime) {
      minOtherTime = t;
    }
  }

  const baselineCR = minOtherTime !== Infinity ? minOtherTime : courseRecord;
  const simulatedCR =
    targetTime > 0
      ? baselineCR > 0
        ? Math.min(baselineCR, targetTime)
        : targetTime
      : baselineCR;
  const oldCR = courseRecord || 1;

  const simulatedRatings: Record<string, number> = {};
  const simulatedCoursesCount: Record<string, number> = {};
  let totalPointsDestroyed = 0;

  for (let i = 0; i < athletePool.length; i++) {
    const pt = athletePool[i];
    const key = pt.pKey;
    let totalPts = otherCoursePts[key] || 0;
    let totalRuns = otherCourseCount[key] || 0;

    const time = key === selectedAthlete.pKey ? targetTime : existingTimesList[key];
    if (typeof time === "number" && time > 0 && simulatedCR > 0) {
      totalPts += Math.min(100, (simulatedCR / time) * 100);
      totalRuns++;
    }

    simulatedRatings[key] = totalRuns > 0 ? totalPts / totalRuns : 0;
    simulatedCoursesCount[key] = totalRuns;

    if (key !== selectedAthlete.pKey) {
      const ptOriginalTime = existingTimesList[key];
      if (typeof ptOriginalTime === "number" && ptOriginalTime > 0) {
        const oldCoursePts = Math.min(100, (oldCR / ptOriginalTime) * 100);
        const newCoursePts = Math.min(100, (simulatedCR / ptOriginalTime) * 100);
        const pointsDelta = newCoursePts - oldCoursePts;
        if (pointsDelta < 0) {
          totalPointsDestroyed += Math.abs(pointsDelta);
        }
      }
    }
  }

  const mySimRating = Math.round(simulatedRatings[selectedAthlete.pKey] * 1000000) / 1000000;
  const currentRating = Math.round((selectedAthlete.rating || 0) * 1000000) / 1000000;
  const myQualifies =
    Boolean(selectedAthlete.currentRank && selectedAthlete.currentRank !== "UR") ||
    isQualifiedAthlete(
      {
        courses: simulatedCoursesCount[selectedAthlete.pKey] || 0,
        gender: selectedAthlete.gender || "M",
        name: selectedAthlete.name,
      },
      "all-time",
      selectedAthlete.gender || "M",
    );

  const existingMyTime = existingTimesList[selectedAthlete.pKey];
  const hasExistingMyTime =
    typeof existingMyTime === "number" && existingMyTime > 0;
  const isSimulatedFutureRun =
    targetTime > 0 &&
    (!hasExistingMyTime || Math.abs(targetTime - existingMyTime) >= 0.000001);
  const getSimulatedRunsCount = (a: PlayerProfile): number => {
    const baseRuns = a.runs || 0;
    if (a.pKey === selectedAthlete.pKey && isSimulatedFutureRun) {
      return baseRuns + 1;
    }
    return baseRuns;
  };
  const getSimulatedTimestamp = (a: PlayerProfile): number => {
    if (a.pKey === selectedAthlete.pKey && isSimulatedFutureRun) {
      return Number.POSITIVE_INFINITY;
    }
    return toTimestamp(a.latestRunDate);
  };

  const newRanks: Record<string, number> = {};
  const sortedNew = [...athletePool]
    .filter(
      (a) =>
        (a.currentRank !== "UR" && a.rating !== undefined) ||
        (a.pKey === selectedAthlete.pKey && myQualifies),
    )
    .sort((a, b) => {
      const rA = simulatedRatings[a.pKey] || 0;
      const rB = simulatedRatings[b.pKey] || 0;
      if (Math.abs(rB - rA) > 0.000001) return rB - rA;
      const runsDiff = getSimulatedRunsCount(b) - getSimulatedRunsCount(a);
      if (runsDiff !== 0) return runsDiff;
      return getSimulatedTimestamp(a) - getSimulatedTimestamp(b);
    });

  let currRank = 1;
  let prevRating = -1;
  let prevRuns = -1;
  let prevDate = -1;
  sortedNew.forEach((a, idx) => {
    const r = simulatedRatings[a.pKey] || 0;
    const runs = getSimulatedRunsCount(a);
    const date = getSimulatedTimestamp(a);
    if (
      Math.abs(r - prevRating) > 0.000001 ||
      runs !== prevRuns ||
      date !== prevDate
    ) {
      currRank = idx + 1;
      prevRating = r;
      prevRuns = runs;
      prevDate = date;
    }
    newRanks[a.pKey] = currRank;
  });

  const simulatedGlobalRank = newRanks[selectedAthlete.pKey] || 1;

  let athletesDemoted = 0;
  for (const pKey of Object.keys(originalRanks)) {
    if (pKey === selectedAthlete.pKey) continue;
    if ((newRanks[pKey] || 0) > (originalRanks[pKey] || 0)) {
      athletesDemoted++;
    }
  }

  return {
    originalRating: selectedAthlete.rating || 0,
    newRating: mySimRating,
    originalRank: selectedAthlete.currentRank || "UR",
    newRank: myQualifies ? simulatedGlobalRank : ("UR" as const),
    isImprovement: mySimRating > currentRating,
    pointsDestroyed: totalPointsDestroyed,
    athletesDemoted,
    beatsCR: targetTime < courseRecord,
    simulatedCR,
  };
}

export function computeSimulatedGlobalImpact(
  selectedAthlete: PlayerProfile,
  targetTime: number,
  courseName: string,
  fullLeaderboards: Record<string, Record<string, number>>,
  athletePool: PlayerProfile[],
  courseRecord: number,
  originalRanks: Record<string, number>,
) {
  const ctx = buildSimulatorContext(
    courseName,
    [],
    fullLeaderboards,
    athletePool,
    originalRanks,
  );
  return computeSimulatedGlobalImpactFromContext(
    ctx,
    selectedAthlete,
    targetTime,
    courseRecord,
  );
}

export const MAX_REALISTIC_SESSION_SPEEDUP = 0.1;

export type RealisticBoostBasis = "avg" | "cap10" | "cr";

export interface CourseBoostTarget {
  courseName: string;
  courseKey: string;
  currentTime: number;
  crTime: number;
  currentPts: number;
  targetTimeForAvg: number;
  timeToShaveForAvg: number;
  timeToShaveForWr: number;
  lqGainToAvg: number;
  lqGainToWr: number;
  realisticTargetTime: number;
  realisticTargetPts: number;
  realisticShaveSec: number;
  realisticLqGain: number;
  realisticBasis: RealisticBoostBasis;
}

export interface PinnedAthleteRadar {
  requiredCourses: number;
  currentCourses: number;
  isQualified: boolean;
  remainingToQualify: number;
  currentAvgLQ: number;
  personalCeilingPts: number;
  boostTargets: Record<string, CourseBoostTarget>;
  sortedBoostTargets: CourseBoostTarget[];
}

export function getRequiredCoursesForDivision(
  gender: "M" | "F",
  mode: "all-time" | "2026" = "all-time",
): number {
  return mode === "2026" ? (gender === "F" ? 3 : 5) : gender === "F" ? 4 : 8;
}

export function computePinnedAthleteCourseRadar(params: {
  player: PlayerProfile | null | undefined;
  performances: PlayerPerformance[] | undefined;
  courseLeaderboards?: Record<string, Record<string, number>>;
  mode?: "all-time" | "2026";
  coursesCountFallback?: number;
}): PinnedAthleteRadar {
  const {
    player,
    performances = [],
    courseLeaderboards = {},
    mode = "all-time",
    coursesCountFallback,
  } = params;

  const gender: "M" | "F" = player?.gender === "F" ? "F" : "M";
  const requiredCourses = getRequiredCoursesForDivision(gender, mode);

  const bestByCourse = new Map<
    string,
    { courseName: string; time: number; pts: number }
  >();
  for (const perf of performances) {
    const rawName = String(perf?.label || perf?.course || "").trim();
    if (!rawName) continue;
    const key = rawName.toUpperCase();
    const time =
      typeof perf?.num === "number" && Number.isFinite(perf.num) && perf.num > 0
        ? perf.num
        : typeof perf?.time === "number" &&
            Number.isFinite(perf.time) &&
            perf.time > 0
          ? perf.time
          : 0;
    if (time <= 0) continue;
    const rawPts =
      typeof perf?.points === "number" && Number.isFinite(perf.points)
        ? perf.points
        : typeof perf?.pts === "number" && Number.isFinite(perf.pts)
          ? perf.pts
          : 0;
    const pts = Math.min(100, Math.max(0, rawPts));
    const prev = bestByCourse.get(key);
    if (!prev || pts > prev.pts || (pts === prev.pts && time < prev.time)) {
      bestByCourse.set(key, { courseName: rawName, time, pts });
    }
  }

  const fallbackCourses =
    typeof coursesCountFallback === "number" &&
    Number.isFinite(coursesCountFallback) &&
    coursesCountFallback > 0
      ? Math.floor(coursesCountFallback)
      : 0;
  const currentCourses = Math.max(bestByCourse.size, fallbackCourses);
  const isQualified = currentCourses >= requiredCourses;
  const remainingToQualify = Math.max(0, requiredCourses - currentCourses);

  const crByUpperCourse = new Map<string, number>();
  for (const [cName, board] of Object.entries(courseLeaderboards)) {
    if (!board || typeof board !== "object") continue;
    const validTimes = Object.values(board).filter(
      (t): t is number => typeof t === "number" && Number.isFinite(t) && t > 0,
    );
    if (validTimes.length > 0) {
      crByUpperCourse.set(cName.trim().toUpperCase(), Math.min(...validTimes));
    }
  }

  const resolvedEntries: Array<{
    courseKey: string;
    courseName: string;
    time: number;
    crTime: number;
    currentPts: number;
  }> = [];
  let totalPts = 0;
  for (const [courseKey, entry] of bestByCourse.entries()) {
    const crFromBoard = crByUpperCourse.get(courseKey);
    const derivedCr =
      crFromBoard && crFromBoard > 0
        ? crFromBoard
        : entry.pts > 0
          ? entry.time * (entry.pts / 100)
          : entry.time;
    const crTime = Math.min(entry.time, derivedCr);
    const computedPts =
      crTime > 0 ? Math.min(100, (crTime / entry.time) * 100) : entry.pts;
    const currentPts = entry.pts > 0 ? entry.pts : computedPts;
    totalPts += currentPts;
    resolvedEntries.push({
      courseKey,
      courseName: entry.courseName,
      time: entry.time,
      crTime,
      currentPts,
    });
  }

  const currentAvgLQ =
    resolvedEntries.length > 0
      ? totalPts / resolvedEntries.length
      : typeof player?.rating === "number" && Number.isFinite(player.rating)
        ? player.rating
        : 0;

  const sortedPts = resolvedEntries
    .map((e) => e.currentPts)
    .sort((a, b) => a - b);
  const p80Pts =
    sortedPts.length > 0
      ? sortedPts[Math.min(sortedPts.length - 1, Math.floor(sortedPts.length * 0.8))]
      : currentAvgLQ;
  const personalCeilingPts = Math.min(
    100,
    Math.max(0, currentAvgLQ, p80Pts),
  );

  const boostTargets: Record<string, CourseBoostTarget> = {};
  for (const entry of resolvedEntries) {
    const { courseKey, courseName, time, crTime, currentPts } = entry;

    const isBelowAvg =
      currentCourses > 1
        ? currentPts < currentAvgLQ - 0.05
        : currentPts < 99.95;
    if (!isBelowAvg) continue;

    const avgRatio = currentAvgLQ > 0 ? currentAvgLQ / 100 : 1;
    const targetTimeForAvg = Math.max(crTime, crTime / Math.min(1, avgRatio));
    const timeToShaveForAvg = Math.max(0, time - targetTimeForAvg);
    const timeToShaveForWr = Math.max(0, time - crTime);
    const lqGainToAvg =
      currentCourses > 0
        ? Math.max(0, (currentAvgLQ - currentPts) / currentCourses)
        : 0;
    const lqGainToWr =
      currentCourses > 0
        ? Math.max(0, (100 - currentPts) / currentCourses)
        : 0;

    // Personal-pace realistic target:
    // - Multi-course athletes below their average target getting back to their own
    //   proven average LQ as the first milestone (even if that requires >10% faster).
    // - Single-course athletes (where avg === their only run) cap at -10%.
    const minSessionTime = time * (1 - MAX_REALISTIC_SESSION_SPEEDUP);
    const realisticTargetTime =
      currentCourses > 1
        ? Math.max(crTime, targetTimeForAvg)
        : Math.max(crTime, minSessionTime);
    const realisticTargetPts =
      crTime > 0
        ? Math.min(100, (crTime / realisticTargetTime) * 100)
        : currentPts;
    const realisticShaveSec = Math.max(0, time - realisticTargetTime);
    const realisticLqGain =
      currentCourses > 0
        ? Math.max(0, (realisticTargetPts - currentPts) / currentCourses)
        : 0;
    const realisticBasis: RealisticBoostBasis =
      realisticTargetTime <= crTime + 1e-4
        ? "cr"
        : currentCourses <= 1
          ? "cap10"
          : "avg";

    boostTargets[courseKey] = {
      courseName,
      courseKey,
      currentTime: time,
      crTime,
      currentPts,
      targetTimeForAvg,
      timeToShaveForAvg,
      timeToShaveForWr,
      lqGainToAvg,
      lqGainToWr,
      realisticTargetTime,
      realisticTargetPts,
      realisticShaveSec,
      realisticLqGain,
      realisticBasis,
    };
  }

  const sortedBoostTargets = Object.values(boostTargets).sort((a, b) => {
    if (Math.abs(b.realisticLqGain - a.realisticLqGain) > 0.0001) {
      return b.realisticLqGain - a.realisticLqGain;
    }
    if (Math.abs(b.lqGainToAvg - a.lqGainToAvg) > 0.0001) {
      return b.lqGainToAvg - a.lqGainToAvg;
    }
    return a.currentPts - b.currentPts;
  });

  return {
    requiredCourses,
    currentCourses,
    isQualified,
    remainingToQualify,
    currentAvgLQ,
    personalCeilingPts,
    boostTargets,
    sortedBoostTargets,
  };
}

export type OpportunityLocationSource =
  | "nearby"
  | "home_city"
  | "home_country"
  | "global";

export interface OpportunitySelection {
  target: CourseBoostTarget | null;
  source: OpportunityLocationSource;
  course?: CourseData;
  distanceKm?: number;
  approximate?: boolean;
  regionLabel?: string;
}

const DEFAULT_LOCAL_OPPORTUNITY_RADIUS_KM = 150;

function resolveCourseCityAndCountry(course?: CourseData): {
  cityKey: string;
  cityLabel: string;
  countryKey: string;
  countryLabel: string;
} {
  const rawCity = String(course?.city || "").trim();
  const rawCountry = String(course?.country || "").trim();
  const countryKey = rawCountry ? normalizeCountryKey(rawCountry) : "";
  const cityKey =
    rawCity && rawCity.toUpperCase() !== "UNKNOWN"
      ? `${rawCity.toLowerCase()}|${countryKey}`
      : "";
  return {
    cityKey,
    cityLabel: rawCity && rawCity.toUpperCase() !== "UNKNOWN" ? rawCity : "",
    countryKey:
      countryKey && countryKey !== "UNKNOWN" ? countryKey : "",
    countryLabel:
      rawCountry && rawCountry.toUpperCase() !== "UNKNOWN" ? rawCountry : "",
  };
}

export function selectBestOpportunityCourse(params: {
  boostTargets: Record<string, CourseBoostTarget>;
  sortedBoostTargets: CourseBoostTarget[];
  performances: PlayerPerformance[];
  courses?: CourseData[];
  courseMap?: Record<string, CourseData>;
  coords?: [number, number] | null;
  approximateCoords?: boolean;
  localRadiusKm?: number;
}): OpportunitySelection {
  const {
    boostTargets,
    sortedBoostTargets,
    performances,
    courses = [],
    courseMap = {},
    coords = null,
    approximateCoords = false,
    localRadiusKm = DEFAULT_LOCAL_OPPORTUNITY_RADIUS_KM,
  } = params;

  if (sortedBoostTargets.length === 0) {
    return { target: null, source: "global" };
  }

  const lookupCourse = (name: string): CourseData | undefined => {
    const upper = String(name || "").trim().toUpperCase();
    if (!upper) return undefined;
    return (
      courseMap[upper] ||
      courses.find((c) => c?.name?.trim().toUpperCase() === upper)
    );
  };

  // Tier 1: Live GPS or cached anchor — best realistic LQ gain within local radius
  if (
    Array.isArray(coords) &&
    coords.length === 2 &&
    Number.isFinite(coords[0]) &&
    Number.isFinite(coords[1])
  ) {
    const localCandidates: Array<{
      target: CourseBoostTarget;
      course: CourseData;
      distanceKm: number;
    }> = [];
    for (const target of sortedBoostTargets) {
      const course = lookupCourse(target.courseName);
      if (!course?.parsedCoords) continue;
      const dist = computeDistanceKm(coords, course.parsedCoords);
      if (Number.isFinite(dist) && dist <= localRadiusKm) {
        localCandidates.push({ target, course, distanceKm: dist });
      }
    }
    if (localCandidates.length > 0) {
      localCandidates.sort((a, b) => {
        if (Math.abs(b.target.realisticLqGain - a.target.realisticLqGain) > 0.0001) {
          return b.target.realisticLqGain - a.target.realisticLqGain;
        }
        return a.distanceKm - b.distanceKm;
      });
      const best = localCandidates[0];
      const geo = resolveCourseCityAndCountry(best.course);
      return {
        target: best.target,
        source: "nearby",
        course: best.course,
        distanceKm: best.distanceKm,
        approximate: approximateCoords,
        regionLabel: geo.cityLabel || geo.countryLabel || undefined,
      };
    }
  }

  // Tier 2: Most-completed region fallback (city first, then country)
  const cityCounts = new Map<string, { count: number; label: string }>();
  const countryCounts = new Map<string, { count: number; label: string }>();
  const seenCompleted = new Set<string>();
  for (const perf of performances || []) {
    const upper = String(perf?.label || perf?.course || "")
      .trim()
      .toUpperCase();
    if (!upper || seenCompleted.has(upper)) continue;
    seenCompleted.add(upper);
    const course = lookupCourse(upper);
    if (!course) continue;
    const geo = resolveCourseCityAndCountry(course);
    if (geo.cityKey) {
      const prev = cityCounts.get(geo.cityKey);
      cityCounts.set(geo.cityKey, {
        count: (prev?.count || 0) + 1,
        label: prev?.label || geo.cityLabel,
      });
    }
    if (geo.countryKey) {
      const prev = countryCounts.get(geo.countryKey);
      countryCounts.set(geo.countryKey, {
        count: (prev?.count || 0) + 1,
        label: prev?.label || geo.countryLabel,
      });
    }
  }

  const boostByCity = new Map<string, CourseBoostTarget[]>();
  const boostByCountry = new Map<string, CourseBoostTarget[]>();
  for (const target of sortedBoostTargets) {
    const course = lookupCourse(target.courseName);
    if (!course) continue;
    const geo = resolveCourseCityAndCountry(course);
    if (geo.cityKey) {
      const list = boostByCity.get(geo.cityKey) || [];
      list.push(target);
      boostByCity.set(geo.cityKey, list);
    }
    if (geo.countryKey) {
      const list = boostByCountry.get(geo.countryKey) || [];
      list.push(target);
      boostByCountry.set(geo.countryKey, list);
    }
  }

  const rankedCities = Array.from(cityCounts.entries()).sort(
    (a, b) => b[1].count - a[1].count,
  );
  for (const [cityKey, meta] of rankedCities) {
    if (meta.count < 2 && rankedCities[0][1].count >= 2) break;
    const list = boostByCity.get(cityKey);
    if (list && list.length > 0) {
      const best = list[0];
      return {
        target: best,
        source: "home_city",
        course: lookupCourse(best.courseName),
        regionLabel: meta.label,
      };
    }
  }

  const rankedCountries = Array.from(countryCounts.entries()).sort(
    (a, b) => b[1].count - a[1].count,
  );
  for (const [countryKey, meta] of rankedCountries) {
    const list = boostByCountry.get(countryKey);
    if (list && list.length > 0) {
      const best = list[0];
      return {
        target: best,
        source: "home_country",
        course: lookupCourse(best.courseName),
        regionLabel: meta.label,
      };
    }
  }

  // Tier 3: Global top realistic boost target
  const top = sortedBoostTargets[0];
  const topCourse = lookupCourse(top.courseName) || lookupCourse(boostTargets[top.courseKey]?.courseName || "");
  const topGeo = resolveCourseCityAndCountry(topCourse);
  return {
    target: top,
    source: "global",
    course: topCourse,
    regionLabel: topGeo.cityLabel || topGeo.countryLabel || undefined,
  };
}

export interface MedalRow extends Record<string, unknown> {
  name: string;
  flag: string;
  gold: number;
  silver: number;
  bronze: number;
  total: number;
  displayRank?: number;
}

export const calculateWofStats = (
  data: PlayerProfile[],
  atPerfs: Record<string, PlayerPerformance[]>,
  lbAT: GenderedCourseBoards,
  atMet: Record<string, PlayerProfile>,
  medalSort: { key: string; direction: "ascending" | "descending" } | null,
  settersWithImpact: SetterProfile[],
  cMet?: Record<string, CourseData>,
  courseRunsHistory?: Record<string, CourseRunEntry[]>,
  divisionFilter: "ALL" | "M" | "F" = "ALL",
) => {
  try {
    if (!data || !data.length) return null;
    const courseHistoryRerunsMap: Record<string, number> = {};
    if (courseRunsHistory) {
      Object.values(courseRunsHistory).forEach((runs) => {
        const courseAthleteRuns: Record<string, number> = {};
        runs.forEach((r) => {
          if (r.pKey) {
            courseAthleteRuns[r.pKey] = (courseAthleteRuns[r.pKey] || 0) + 1;
          }
        });
        Object.entries(courseAthleteRuns).forEach(([pKey, count]) => {
          if (count > 1) {
            courseHistoryRerunsMap[pKey] = (courseHistoryRerunsMap[pKey] || 0) + (count - 1);
          }
        });
      });
    }

    const minCourses = divisionFilter === "F" ? 4 : 10;
    const matchesDivision = (gender?: string) => {
      if (divisionFilter === "ALL") return true;
      if (divisionFilter === "F") return gender === "F";
      return gender !== "F";
    };

    const qualifiedAthletes = data
      .filter(
        (p) =>
          !isPlaceholderPlayer(p.name) &&
          matchesDivision(p.gender) &&
          (p.courses || 0) >= minCourses,
      )
      .map((p) => {
        const performances = atPerfs?.[p.pKey] || [];
        const calculatedFires = performances.reduce((sum, run) => sum + (run.fireCount || 0), 0);
        const uniqueCities = new Set<string>();
        const uniqueCountries = new Set<string>();
        performances.forEach((run) => {
          const courseKey = String(run.label || run.name || run.course || "").toUpperCase();
          const courseMeta = (cMet && courseKey && cMet[courseKey]) || undefined;
          const city = String(run.city || courseMeta?.city || "").trim().toUpperCase();
          const country = normalizeCountryKey(String(run.country || courseMeta?.country || ""));
          if (city && city !== "UNKNOWN" && city !== "N/A" && city !== "NONE") {
            uniqueCities.add(city);
          }
          if (country) {
            uniqueCountries.add(country);
          }
        });

        const reruns = courseRunsHistory
          ? (courseHistoryRerunsMap[p.pKey] ?? Math.max(0, (p.runs || 0) - (p.courses || 0)))
          : Math.max(0, (p.runs || 0) - (p.courses || 0));

        const denom = p.courses || p.runs || 0;
        const hasPerfList = performances.length > 0;
        return {
          ...p,
          allTimeFireCount: hasPerfList
            ? calculatedFires
            : p.allTimeFireCount || 0,
          cities: hasPerfList ? uniqueCities.size : p.cities || 0,
          countries: hasPerfList ? uniqueCountries.size : p.countries || 0,
          reruns,
          winPercentage: denom > 0 ? ((p.wins || 0) / denom) * 100 : 0,
        };
      });

    const medalsBase: Record<string, MedalRow> = {};
    const processMedals = (lb: Record<string, Record<string, number>> | undefined) => {
      if (!lb) return;
      Object.entries(lb).forEach(([, athletesRec]) => {
        if (!athletesRec) return;
        const sorted = Object.entries(athletesRec).sort((a, b) => a[1] - b[1]);
        let currentRank = 1;
        let prevTime = -1;
        sorted.forEach(([pKey, time], idx) => {
          if (time !== prevTime) {
            currentRank = idx + 1;
            prevTime = time;
          }
          if (currentRank > 3) return;
          const name = atMet[pKey]?.name || pKey;
          if (isPlaceholderPlayer(pKey) || isPlaceholderPlayer(name)) return;

          const athlete = atMet[pKey];
          const primaryCountry = resolvePlayerCountries(athlete)[0];
          const medalKey = primaryCountry?.key || CONFIG.FALLBACKS.UNKNOWN_LOCATION;
          const medalFlag = primaryCountry?.flag || CONFIG.FALLBACKS.UNKNOWN_FLAG;

          if (!medalsBase[medalKey]) {
            medalsBase[medalKey] = {
              name: medalKey,
              flag: medalFlag,
              gold: 0,
              silver: 0,
              bronze: 0,
              total: 0,
            };
          }
          if (currentRank === 1) medalsBase[medalKey].gold++;
          else if (currentRank === 2) medalsBase[medalKey].silver++;
          else medalsBase[medalKey].bronze++;
          medalsBase[medalKey].total++;
        });
      });
    };
    if (divisionFilter !== "F") processMedals(lbAT?.M);
    if (divisionFilter !== "M") processMedals(lbAT?.F);

    const sortedMedalCount = Object.values(medalsBase)
      .sort((a, b) => b.gold - a.gold || b.silver - a.silver || b.bronze - a.bronze)
      .map((c, i) => ({ ...c, displayRank: i + 1 }));

    if (medalSort && medalSort.key) {
      const dir = medalSort.direction === "ascending" ? 1 : -1;
      sortedMedalCount.sort((a, b) => robustSort(a, b, medalSort.key, dir));
    }

    return {
      medalCount: sortedMedalCount,
      topStats: {
        rating: [...qualifiedAthletes]
          .filter((a) => (a.rating || 0) > 0)
          .sort(sortAthletesWithTiebreakers)
          .slice(0, 20),
        courses: [...qualifiedAthletes]
          .filter((a) => (a.courses || 0) > 0)
          .sort((a, b) => (b.courses || 0) - (a.courses || 0) || b.runs - a.runs)
          .slice(0, 20),
        runs: [...qualifiedAthletes]
          .filter((a) => (a.runs || 0) > 0)
          .sort((a, b) => b.runs - a.runs)
          .slice(0, 20),
        reruns: [...qualifiedAthletes]
          .filter((a) => (a.reruns || 0) > 0)
          .sort(
            (a, b) =>
              (b.reruns || 0) - (a.reruns || 0) ||
              (b.runs || 0) - (a.runs || 0) ||
              (b.courses || 0) - (a.courses || 0),
          )
          .slice(0, 20),
        cities: [...qualifiedAthletes]
          .filter((a) => (a.cities || 0) > 0)
          .sort(
            (a, b) =>
              (b.cities || 0) - (a.cities || 0) ||
              (b.courses || 0) - (a.courses || 0) ||
              b.runs - a.runs,
          )
          .slice(0, 20),
        countries: [...qualifiedAthletes]
          .filter((a) => (a.countries || 0) > 0)
          .sort(
            (a, b) =>
              (b.countries || 0) - (a.countries || 0) ||
              (b.courses || 0) - (a.courses || 0) ||
              b.runs - a.runs,
          )
          .slice(0, 20),
        winPercentage: [...qualifiedAthletes]
          .filter((a) => (a.winPercentage || 0) > 0)
          .sort((a, b) => b.winPercentage - a.winPercentage || b.runs - a.runs)
          .slice(0, 20),
        wins: [...qualifiedAthletes]
          .filter((a) => (a.wins || 0) > 0)
          .sort((a, b) => (b.wins || 0) - (a.wins || 0))
          .slice(0, 20),
        impact: [...(settersWithImpact || [])]
          .filter((a) => {
            if ((a.impact || 0) <= 0) return false;
            if (divisionFilter === "ALL") return true;
            const g = (a.pKey && atMet?.[a.pKey]?.gender) || undefined;
            return divisionFilter === "F" ? g === "F" : g !== "F";
          })
          .sort((a, b) => (b.impact || 0) - (a.impact || 0))
          .slice(0, 20),
        sets: [...(settersWithImpact || [])]
          .filter((a) => {
            if ((a.sets || 0) <= 0) return false;
            if (divisionFilter === "ALL") return true;
            const g = (a.pKey && atMet?.[a.pKey]?.gender) || undefined;
            return divisionFilter === "F" ? g === "F" : g !== "F";
          })
          .sort((a, b) => b.sets - a.sets)
          .slice(0, 20),
        contributionScore: [...qualifiedAthletes]
          .filter((a) => (a.contributionScore || 0) > 0)
          .sort((a, b) => (b.contributionScore || 0) - (a.contributionScore || 0))
          .slice(0, 20),
        totalFireCount: [...qualifiedAthletes]
          .filter((a) => (a.allTimeFireCount || 0) > 0)
          .sort((a, b) => (b.allTimeFireCount || 0) - (a.allTimeFireCount || 0))
          .slice(0, 20),
      },
    };
  } catch (e) {
    console.error("HOF stats calculation failed", e);
    return null;
  }
};
