import { createSlug } from "./asr-utils";
import {
  MAX_REALISTIC_SESSION_SPEEDUP,
  type RealisticBoostBasis,
} from "./asr-simulation";

export interface CourseChallengeTarget {
  challengerName: string;
  timeSec: number;
  division?: "M" | "F";
}

const MAX_CHALLENGER_NAME_LEN = 48;
const MAX_CHALLENGE_TIME_SEC = 9999;

/**
 * Safely parses `?challenge=<player>&time=<sec>&div=<M|F>` query parameters
 * from a Course deep-link URL. Returns null if malformed or missing valid time/name.
 */
export function parseChallengeParams(
  search: string | null | undefined,
): CourseChallengeTarget | null {
  if (!search) return null;
  const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  const rawName = (params.get("challenge") || "").trim();
  const rawTime = (params.get("time") || "").trim();
  if (!rawName || !rawTime) return null;

  const cleanName = rawName
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, MAX_CHALLENGER_NAME_LEN);
  if (!cleanName) return null;

  const parsedTime = Number(rawTime);
  if (
    !Number.isFinite(parsedTime) ||
    parsedTime <= 0 ||
    parsedTime > MAX_CHALLENGE_TIME_SEC
  ) {
    return null;
  }

  const rawDiv = (params.get("div") || "").trim().toUpperCase();
  const division = rawDiv === "M" || rawDiv === "F" ? rawDiv : undefined;

  return {
    challengerName: cleanName,
    timeSec: parsedTime,
    division,
  };
}

/**
 * Builds a shareable 1-tap "Challenge a Friend" Course URL that renders a live
 * beat-this-time banner when opened on APEX SPEED RUN.
 */
export function buildCourseChallengeUrl(
  origin: string,
  courseName: string,
  target: CourseChallengeTarget,
): string {
  const safeOrigin = (origin || "https://apexspeedrun.com").replace(/\/+$/, "");
  const slug = createSlug(courseName);
  const basePath = slug ? `/courses/${encodeURIComponent(slug)}` : "/courses";
  const params = new URLSearchParams();
  params.set(
    "challenge",
    target.challengerName.trim().slice(0, MAX_CHALLENGER_NAME_LEN),
  );
  params.set("time", target.timeSec.toFixed(2));
  if (target.division === "M" || target.division === "F") {
    params.set("div", target.division);
  }
  return `${safeOrigin}${basePath}?${params.toString()}`;
}

export type NextRankUpBasis = "rival" | RealisticBoostBasis;

export interface NextRankUpTarget {
  targetRank: number;
  rivalName: string;
  lqNeeded: number;
  courseName: string;
  shaveSec: number;
  targetTimeSec: number;
  lqGain: number;
  clearsRival: boolean;
  basis: NextRankUpBasis;
}

/**
 * Computes a realistic time-to-shave target on a boost course to overtake the next
 * player ahead on the global leaderboard. Overtaking the rival is only marked
 * achievable in one session when it stays within both the 10% single-session speedup
 * cap and the athlete's proven personal LQ ceiling; otherwise it returns their
 * realistic next step (match own avg, trim 10%, or hit CR only when within reach).
 */
export function computeNextRankUpPlan(params: {
  playerRank: number | string | undefined;
  playerRating: number;
  currentCourses: number;
  personalCeilingPts?: number;
  divisionPool: Array<{
    pKey?: string;
    name: string;
    currentRank?: number | string;
    rating?: number;
    isDivider?: boolean;
  }>;
  playerKey: string;
  boostTarget: {
    courseName: string;
    currentTime: number;
    crTime: number;
    currentPts: number;
    lqGainToWr: number;
    timeToShaveForWr: number;
    realisticTargetTime?: number;
    realisticTargetPts?: number;
    realisticShaveSec?: number;
    realisticLqGain?: number;
    realisticBasis?: RealisticBoostBasis;
  } | null;
}): NextRankUpTarget | null {
  const {
    playerRank,
    playerRating,
    currentCourses,
    personalCeilingPts,
    divisionPool,
    playerKey,
    boostTarget,
  } = params;
  if (
    typeof playerRank !== "number" ||
    playerRank <= 1 ||
    !boostTarget ||
    currentCourses <= 0 ||
    !(boostTarget.crTime > 0) ||
    !(boostTarget.currentTime > boostTarget.crTime)
  ) {
    return null;
  }

  let nextAhead: { name: string; rank: number; rating: number } | null = null;
  for (const cand of divisionPool) {
    if (!cand || cand.isDivider || cand.pKey === playerKey) continue;
    if (typeof cand.currentRank !== "number" || cand.currentRank >= playerRank) {
      continue;
    }
    const candRating = Number(cand.rating || 0);
    if (!(candRating > 0)) continue;
    if (
      !nextAhead ||
      cand.currentRank > nextAhead.rank ||
      (cand.currentRank === nextAhead.rank && candRating < nextAhead.rating)
    ) {
      nextAhead = {
        name: cand.name,
        rank: cand.currentRank,
        rating: candRating,
      };
    }
  }
  if (!nextAhead) return null;

  const rawLqGap = Math.max(0.01, nextAhead.rating - playerRating);
  const minSessionTime =
    boostTarget.currentTime * (1 - MAX_REALISTIC_SESSION_SPEEDUP);
  const ceilingTime =
    typeof personalCeilingPts === "number" &&
    Number.isFinite(personalCeilingPts) &&
    personalCeilingPts > 0
      ? boostTarget.crTime / Math.min(1, Math.max(0.01, personalCeilingPts / 100))
      : boostTarget.crTime;
  const maxReachableTime = Math.max(
    boostTarget.crTime,
    minSessionTime,
    ceilingTime,
  );
  const maxReachablePts = Math.min(
    100,
    (boostTarget.crTime / maxReachableTime) * 100,
  );
  const maxReachableLqGain = Math.max(
    0,
    (maxReachablePts - boostTarget.currentPts) / currentCourses,
  );

  const neededCoursePts = boostTarget.currentPts + rawLqGap * currentCourses;
  const clearsRival =
    neededCoursePts <= 100 + 1e-6 &&
    maxReachableLqGain + 1e-6 >= rawLqGap;

  if (clearsRival) {
    const targetTimeSec = Math.max(
      boostTarget.crTime,
      boostTarget.crTime / Math.max(0.01, Math.min(100, neededCoursePts) / 100),
    );
    const shaveSec = Math.max(0.01, boostTarget.currentTime - targetTimeSec);
    return {
      targetRank: nextAhead.rank,
      rivalName: nextAhead.name,
      lqNeeded: rawLqGap,
      courseName: boostTarget.courseName,
      shaveSec,
      targetTimeSec,
      lqGain: rawLqGap,
      clearsRival: true,
      basis: "rival",
    };
  }

  if (
    typeof boostTarget.realisticTargetTime === "number" &&
    Number.isFinite(boostTarget.realisticTargetTime) &&
    typeof boostTarget.realisticLqGain === "number" &&
    Number.isFinite(boostTarget.realisticLqGain) &&
    boostTarget.realisticBasis
  ) {
    const targetTimeSec = boostTarget.realisticTargetTime;
    const shaveSec = Math.max(
      0.01,
      boostTarget.realisticShaveSec ?? boostTarget.currentTime - targetTimeSec,
    );
    return {
      targetRank: nextAhead.rank,
      rivalName: nextAhead.name,
      lqNeeded: rawLqGap,
      courseName: boostTarget.courseName,
      shaveSec,
      targetTimeSec,
      lqGain: boostTarget.realisticLqGain,
      clearsRival: false,
      basis: boostTarget.realisticBasis,
    };
  }

  const fallbackTargetTime = Math.min(boostTarget.currentTime, maxReachableTime);
  const fallbackShaveSec = Math.max(
    0.01,
    boostTarget.currentTime - fallbackTargetTime,
  );
  const fallbackBasis: RealisticBoostBasis =
    fallbackTargetTime <= boostTarget.crTime + 1e-4 ? "cr" : "cap10";

  return {
    targetRank: nextAhead.rank,
    rivalName: nextAhead.name,
    lqNeeded: rawLqGap,
    courseName: boostTarget.courseName,
    shaveSec: fallbackShaveSec,
    targetTimeSec: fallbackTargetTime,
    lqGain: maxReachableLqGain,
    clearsRival: false,
    basis: fallbackBasis,
  };
}
