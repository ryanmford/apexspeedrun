import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Play } from "lucide-react";
import {
  cn,
  getCombinedFlags,
  isPlaceholderPlayer,
  isSafeHttpUrl,
  normalizeCalendarDateString,
  normalizeName,
  parseCalendarDate,
  splitNameList,
} from "../../lib/asr-utils";
import {
  prefetchCourseDetail,
  cancelPrefetchCourseDetail,
  prefetchPlayerDetail,
  cancelPrefetchPlayerDetail,
} from "../../hooks/useASRData";
import {
  hasActiveModal,
  subscribeModalStack,
} from "../../hooks/useModalBehavior";
import { useAppStore, type VideoQueueItem } from "../../store/useAppStore";
import { useDataStore } from "../../store/useDataStore";
import type {
  CourseData,
  PlayerProfile,
  RecentFeedItem,
  SetterProfile,
} from "../../types";

interface ASRLiveTickerProps {
  onEntityClick: (
    type: string,
    data: Record<string, unknown> | { name?: string; pKey?: string },
  ) => void;
  onPlayVideo?: (
    url: string,
    title?: string,
    queue?: VideoQueueItem[],
  ) => void;
  theme: "light" | "dark";
  className?: string;
}

const MIN_LOOP_ITEMS = 20;
const MAX_UNIQUE_TICKER_ITEMS = 28;
const MAX_TICKER_COURSES = 5;
const MAX_RUNS_PER_COURSE_DAY = 3;
// Match directory-snapshot feed cap (60) so Phase-1 directory hydration and Phase-2 full hydration produce identical ticker items
const DIRECTORY_FEED_HORIZON = 60;
const JAM_CAP_FEED_THRESHOLD = 12;
export const SCROLL_SPEED_PX_PER_SEC = 54;
export const DRAG_THRESHOLD_PX = 7;
const FLICK_SAMPLE_WINDOW_MS = 180;
const FLICK_STALE_GAP_MS = 220;
const FLICK_PEAK_RECENCY_MS = 90;
const FLICK_RECOIL_HYSTERESIS_PX = 8;
const FLICK_MIN_VELOCITY_PX_PER_MS = 0.08;
const FLICK_MAX_VELOCITY_PX_PER_MS = 4.5;
const FLICK_RELEASE_BOOST = 1.25;
const FLICK_STOP_VELOCITY_PX_PER_MS = 0.016;
export const FLICK_DECAY_TAU_MS = 520;

const TOUCH_FLICK_SAMPLE_WINDOW_MS = 105;
const TOUCH_FLICK_STALE_GAP_MS = 90;
export const TOUCH_FLICK_MAX_VELOCITY_PX_PER_MS = 1.65;
export const TOUCH_FLICK_DECAY_TAU_MS = 400;

const POST_FLICK_SETTLE_MS = 240;
const TOUCH_POST_DRAG_HOLD_MS = 380;
const WHEEL_POST_SCRUB_HOLD_MS = 320;
const CRUISE_RAMP_DURATION_MS = 360;

export interface PointerVelocitySample {
  x: number;
  t: number;
}

export function wrapMarqueeOffsetPx(
  offsetPx: number,
  singleSetWidthPx: number,
): number {
  if (!Number.isFinite(singleSetWidthPx) || singleSetWidthPx <= 0) return 0;
  if (!Number.isFinite(offsetPx)) return 0;
  return ((offsetPx % singleSetWidthPx) + singleSetWidthPx) % singleSetWidthPx;
}

export function scrubMarqueeOffsetPx(
  currentOffsetPx: number,
  pixelDeltaX: number,
  singleSetWidthPx: number,
): number {
  if (!Number.isFinite(singleSetWidthPx) || singleSetWidthPx <= 0) return 0;
  const base = wrapMarqueeOffsetPx(currentOffsetPx, singleSetWidthPx);
  if (!Number.isFinite(pixelDeltaX) || pixelDeltaX === 0) return base;
  return wrapMarqueeOffsetPx(base - pixelDeltaX, singleSetWidthPx);
}

export function wrapMarqueeTime(timeMs: number, durationMs: number): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 0;
  if (!Number.isFinite(timeMs)) return 0;
  return ((timeMs % durationMs) + durationMs) % durationMs;
}

export function computeMarqueeDurationMs(singleSetWidthPx: number): number {
  if (!Number.isFinite(singleSetWidthPx) || singleSetWidthPx <= 0) {
    return 45_000;
  }
  return Math.max(
    12_000,
    Math.round((singleSetWidthPx / SCROLL_SPEED_PX_PER_SEC) * 1000),
  );
}

/**
 * Converts a horizontal pointer delta (`pixelDeltaX > 0` = dragged right / rewind,
 * `pixelDeltaX < 0` = dragged left / fast-forward) into a seamlessly modulo-wrapped
 * time in `[0, durationMs)`.
 */
export function scrubMarqueeTimeByPixels(
  currentTimeMs: number,
  pixelDeltaX: number,
  singleSetWidthPx: number,
  durationMs: number,
): number {
  if (
    !Number.isFinite(singleSetWidthPx) ||
    singleSetWidthPx <= 0 ||
    !Number.isFinite(durationMs) ||
    durationMs <= 0
  ) {
    return 0;
  }
  const base = wrapMarqueeTime(currentTimeMs, durationMs);
  if (!Number.isFinite(pixelDeltaX) || pixelDeltaX === 0) return base;
  const deltaTimeMs = -(pixelDeltaX / singleSetWidthPx) * durationMs;
  return wrapMarqueeTime(base + deltaTimeMs, durationMs);
}

export function classifyTickerDragStep(
  totalDx: number,
  totalDy: number,
  thresholdPx: number = DRAG_THRESHOLD_PX,
): "pending" | "horizontal" | "vertical" {
  const absX = Math.abs(totalDx);
  const absY = Math.abs(totalDy);
  if (absY >= thresholdPx && absY > absX) return "vertical";
  if (absX >= thresholdPx && absX >= absY) return "horizontal";
  return "pending";
}

function recordVelocitySample(
  samples: PointerVelocitySample[],
  x: number,
  t: number,
  windowMs: number,
): void {
  const prev = samples[samples.length - 1];
  const safeT = prev ? Math.max(prev.t, t) : t;
  // Coalesce sub-frame batched events (< 6ms apart on 120Hz iOS touch flush) so dx/dt never explodes
  if (prev && safeT - prev.t < 6) {
    prev.x = x;
    prev.t = safeT;
  } else {
    samples.push({ x, t: safeT });
  }
  while (samples.length > 16 && safeT - samples[0].t > windowMs) {
    samples.shift();
  }
}

export function computePointerFlickVelocity(
  samples: ReadonlyArray<PointerVelocitySample>,
  releaseTimeMs: number,
  pointerType: string = "mouse",
): number {
  if (samples.length < 2 || !Number.isFinite(releaseTimeMs)) return 0;
  const isTouch = pointerType === "touch";
  const staleGapMs = isTouch ? TOUCH_FLICK_STALE_GAP_MS : FLICK_STALE_GAP_MS;
  const windowMs = isTouch
    ? TOUCH_FLICK_SAMPLE_WINDOW_MS
    : FLICK_SAMPLE_WINDOW_MS;

  const valid = samples.filter((s) => releaseTimeMs >= s.t);
  if (valid.length < 2) return 0;
  const last = valid[valid.length - 1];
  if (releaseTimeMs - last.t > staleGapMs) return 0;
  const recent = valid.filter((s) => last.t - s.t <= windowMs);
  if (recent.length < 2) return 0;

  // Hysteresis turning-point filter:
  // - Strips 1-7px physical mouse-switch / Force-Touch unclick micro-recoil or lift tremor
  // - Still respects genuine >= 8px direction reversals before release
  let segmentStartIdx = 0;
  let extremumIdx = 0;
  let dir: -1 | 0 | 1 = 0;

  for (let i = 1; i < recent.length; i++) {
    const x = recent[i].x;
    if (dir === 0) {
      const dx0 = x - recent[segmentStartIdx].x;
      if (Math.abs(dx0) >= 2) {
        dir = dx0 > 0 ? 1 : -1;
        extremumIdx = i;
      }
    } else if (dir === 1) {
      if (x >= recent[extremumIdx].x) {
        extremumIdx = i;
      } else if (recent[extremumIdx].x - x >= FLICK_RECOIL_HYSTERESIS_PX) {
        segmentStartIdx = extremumIdx;
        extremumIdx = i;
        dir = -1;
      }
    } else {
      if (x <= recent[extremumIdx].x) {
        extremumIdx = i;
      } else if (x - recent[extremumIdx].x >= FLICK_RECOIL_HYSTERESIS_PX) {
        segmentStartIdx = extremumIdx;
        extremumIdx = i;
        dir = 1;
      }
    }
  }

  if (dir === 0 || extremumIdx <= segmentStartIdx) return 0;

  const active = recent.slice(segmentStartIdx, extremumIdx + 1);
  const firstActive = active[0];
  const lastActive = active[active.length - 1];
  if (releaseTimeMs - lastActive.t > staleGapMs) return 0;
  const activeDt = lastActive.t - firstActive.t;

  if (isTouch) {
    // Capacitive touch has zero mechanical switch unclick delay: use strict tail finger velocity
    // over the last ~30-80ms (never O(N^2) peak-hunting or 1.25x boost, which turn coalesced iOS
    // touch frames into uncontrollable 4,500 px/s launches on a 390px phone screen).
    if (activeDt < 12) return 0;
    let tailAnchor = firstActive;
    for (let i = active.length - 2; i >= 0; i--) {
      const dt = lastActive.t - active[i].t;
      if (dt >= 28) {
        tailAnchor = active[i];
        if (dt >= 55) break;
      }
    }
    const tailDt = Math.max(16, lastActive.t - tailAnchor.t);
    const tailVx = (lastActive.x - tailAnchor.x) / tailDt;
    if (Math.sign(tailVx) !== dir) return 0;
    if (activeDt > 50 && Math.abs(tailVx) < 0.08) return 0;
    const clampedTouch = Math.max(
      -TOUCH_FLICK_MAX_VELOCITY_PX_PER_MS,
      Math.min(TOUCH_FLICK_MAX_VELOCITY_PX_PER_MS, tailVx),
    );
    return Math.abs(clampedTouch) >= FLICK_MIN_VELOCITY_PX_PER_MS
      ? clampedTouch
      : 0;
  }

  if (activeDt < 4) return 0;

  const overallVx = (lastActive.x - firstActive.x) / activeDt;
  let bestAbsVx = Math.abs(overallVx);

  // Desktop mouse / trackpad click-drag: preserve peak sweep speed across physical microswitch
  // unclick deceleration for recent (>= 12ms) sub-windows ending within FLICK_PEAK_RECENCY_MS.
  for (let i = 0; i < active.length - 1; i++) {
    for (let j = i + 1; j < active.length; j++) {
      if (lastActive.t - active[j].t > FLICK_PEAK_RECENCY_MS) continue;
      const subDt = active[j].t - active[i].t;
      if (subDt < 12) continue;
      const subVx = (active[j].x - active[i].x) / subDt;
      if (Math.sign(subVx) === dir) {
        bestAbsVx = Math.max(bestAbsVx, Math.abs(subVx) * 0.88);
      }
    }
  }

  // If the user dragged fast and then parked their hand (>= 85ms at < 0.04 px/ms, even with a 1-3px lift tremor),
  // drop cleanly in place instead of launching an accidental throw from the earlier sweep.
  const candidateTail = active.find(
    (s, idx) =>
      idx < active.length - 1 &&
      lastActive.t - s.t <= 100 &&
      lastActive.t - s.t >= 85,
  );
  const tailWindowStart =
    candidateTail ??
    active.find((s, idx) => idx < active.length - 1 && lastActive.t - s.t <= 85) ??
    active[active.length - 2];
  const tailDt = lastActive.t - tailWindowStart.t;
  if (
    activeDt > 95 &&
    tailDt >= 85 &&
    Math.abs((lastActive.x - tailWindowStart.x) / tailDt) < 0.04
  ) {
    return 0;
  }

  const boosted = dir * bestAbsVx * FLICK_RELEASE_BOOST;
  const clamped = Math.max(
    -FLICK_MAX_VELOCITY_PX_PER_MS,
    Math.min(FLICK_MAX_VELOCITY_PX_PER_MS, boosted),
  );
  return Math.abs(clamped) >= FLICK_MIN_VELOCITY_PX_PER_MS ? clamped : 0;
}

function supportsFineHover(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return true;
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

function regionHasKeyboardFocusVisible(el: HTMLElement | null): boolean {
  if (!el) return false;
  try {
    return el.querySelector(":focus-visible") !== null;
  } catch {
    return false;
  }
}

export type TickerBadgeTier =
  | "cr"
  | "podium"
  | "top5"
  | "top10"
  | "finish"
  | "course";

export interface TickerBadgeStyle {
  tier: TickerBadgeTier;
  darkCls: string;
  lightCls: string;
}

const BADGE_STYLES: Record<TickerBadgeTier, TickerBadgeStyle> = {
  cr: {
    tier: "cr",
    darkCls: "bg-amber-500/15 text-amber-300 border-amber-500/40",
    lightCls: "bg-amber-500/12 text-amber-700 border-amber-500/35",
  },
  podium: {
    tier: "podium",
    darkCls: "bg-orange-500/15 text-orange-300 border-orange-500/40",
    lightCls: "bg-orange-500/12 text-orange-700 border-orange-500/35",
  },
  top5: {
    tier: "top5",
    darkCls: "bg-sky-500/15 text-sky-300 border-sky-500/35",
    lightCls: "bg-sky-500/10 text-sky-700 border-sky-500/30",
  },
  top10: {
    tier: "top10",
    darkCls: "bg-violet-500/15 text-violet-300 border-violet-500/35",
    lightCls: "bg-violet-500/10 text-violet-700 border-violet-500/30",
  },
  finish: {
    tier: "finish",
    darkCls: "bg-white/[0.06] text-zinc-300 border-white/15",
    lightCls: "bg-zinc-900/[0.05] text-zinc-700 border-black/15",
  },
  course: {
    tier: "course",
    darkCls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
    lightCls: "bg-emerald-500/10 text-emerald-700 border-emerald-500/35",
  },
};

export function resolveRunTickerBadgeStyle(
  isCR: boolean,
  rank: number,
): TickerBadgeStyle {
  if (isCR || rank === 1) return BADGE_STYLES.cr;
  if (rank === 2 || rank === 3) return BADGE_STYLES.podium;
  if (rank >= 4 && rank <= 5) return BADGE_STYLES.top5;
  if (rank >= 6 && rank <= 10) return BADGE_STYLES.top10;
  return BADGE_STYLES.finish;
}

export interface TickerEntry {
  key: string;
  kind: "run" | "set";
  timestamp: number;
  timeString: string;
  personEntityType: "player" | "setter" | null;
  personPayload: Record<string, unknown> | null;
  personPrefetchKey: string;
  personFlag: string;
  personName: string;
  extraPersonCount: number;
  personTitle?: string;
  coursePayload: Record<string, unknown>;
  coursePrefetchKey: string;
  courseFlag: string;
  courseName: string;
  badgeText: string;
  badgeTitle: string;
  badgeStyle: TickerBadgeStyle;
  videoUrl: string;
  videoModalTitle: string;
}

export interface BuildTickerEntriesInput {
  recentFeed: RecentFeedItem[];
  masterCourseList?: CourseData[];
  cMet?: Record<string, CourseData>;
  atMet?: Record<string, PlayerProfile>;
  setterMet?: Record<string, SetterProfile>;
}

function parseNumericRunTime(item: RecentFeedItem): number | null {
  if (
    typeof item.time === "number" &&
    Number.isFinite(item.time) &&
    item.time > 0
  ) {
    return item.time;
  }
  const cleaned = String(item.result || "")
    .trim()
    .replace(/s$/i, "");
  if (!cleaned || !/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function compareRunPriority(
  a: { item: RecentFeedItem; originalIdx: number },
  b: { item: RecentFeedItem; originalIdx: number },
): number {
  const aCr = a.item.isCR || a.item.rank === 1 ? 1 : 0;
  const bCr = b.item.isCR || b.item.rank === 1 ? 1 : 0;
  if (bCr !== aCr) return bCr - aCr;

  const aPod = a.item.rank > 0 && a.item.rank <= 3 ? 1 : 0;
  const bPod = b.item.rank > 0 && b.item.rank <= 3 ? 1 : 0;
  if (bPod !== aPod) return bPod - aPod;

  const aVid = isSafeHttpUrl(a.item.videoUrl) ? 1 : 0;
  const bVid = isSafeHttpUrl(b.item.videoUrl) ? 1 : 0;
  if (bVid !== aVid) return bVid - aVid;

  const aRank = a.item.rank > 0 ? a.item.rank : 9999;
  const bRank = b.item.rank > 0 ? b.item.rank : 9999;
  if (aRank !== bRank) return aRank - bRank;

  const aTime = parseNumericRunTime(a.item) ?? Infinity;
  const bTime = parseNumericRunTime(b.item) ?? Infinity;
  if (aTime !== bTime) return aTime - bTime;

  return a.originalIdx - b.originalIdx;
}

function curateFeedRunsForTicker(recentFeed: RecentFeedItem[]): RecentFeedItem[] {
  if (recentFeed.length === 0) return [];

  const boundedFeed = recentFeed.slice(0, DIRECTORY_FEED_HORIZON);

  // 1. Deduplicate same-(day, player, course) warm-up/rerun attempts, keeping the best run
  const bestBySession = new Map<
    string,
    { item: RecentFeedItem; originalIdx: number }
  >();
  boundedFeed.forEach((item, originalIdx) => {
    const dayKey = item.timeString || "LATEST";
    const playerKey = normalizeName(
      item.athlete?.pKey || item.athlete?.name || item.name || "",
    );
    const courseKey = String(item.courseName || item.course?.name || "")
      .trim()
      .toUpperCase();
    const sessionKey = `${dayKey}::${playerKey}::${courseKey}`;
    const prev = bestBySession.get(sessionKey);
    const candidate = { item, originalIdx };
    if (!prev || compareRunPriority(candidate, prev) < 0) {
      bestBySession.set(sessionKey, candidate);
    }
  });

  const deduped = Array.from(bestBySession.values())
    .sort((a, b) => a.originalIdx - b.originalIdx)
    .map((e) => e.item);

  if (deduped.length <= JAM_CAP_FEED_THRESHOLD) {
    return deduped;
  }

  // 2. Cap single-(day, course) jam bursts to top 3 highlights so one 25-run jam doesn't bury global courses
  const groups = new Map<
    string,
    { item: RecentFeedItem; originalIdx: number }[]
  >();
  deduped.forEach((item, originalIdx) => {
    const dayKey = item.timeString || "LATEST";
    const courseKey = String(item.courseName || item.course?.name || "")
      .trim()
      .toUpperCase();
    const bucketKey = `${dayKey}::${courseKey}`;
    const existing = groups.get(bucketKey);
    if (existing) {
      existing.push({ item, originalIdx });
    } else {
      groups.set(bucketKey, [{ item, originalIdx }]);
    }
  });

  const keptIndices = new Set<number>();
  const overflowIndices: number[] = [];

  for (const entries of groups.values()) {
    if (entries.length <= MAX_RUNS_PER_COURSE_DAY) {
      entries.forEach((e) => keptIndices.add(e.originalIdx));
      continue;
    }

    const ranked = [...entries].sort(compareRunPriority);
    ranked.forEach((entry, idx) => {
      if (idx < MAX_RUNS_PER_COURSE_DAY) {
        keptIndices.add(entry.originalIdx);
      } else {
        overflowIndices.push(entry.originalIdx);
      }
    });
  }

  if (keptIndices.size < 16) {
    overflowIndices.sort((a, b) => a - b);
    for (const idx of overflowIndices) {
      keptIndices.add(idx);
      if (keptIndices.size >= 16) break;
    }
  }

  return deduped.filter((_, idx) => keptIndices.has(idx));
}

function resolveDisplayPersonName(
  rawToken: string,
  atMet?: Record<string, PlayerProfile>,
  setterMet?: Record<string, SetterProfile>,
): string {
  const trimmed = String(rawToken || "").trim();
  if (!trimmed) return "";
  if (trimmed.includes(" ")) return trimmed;
  const norm = normalizeName(trimmed);
  if (!norm) return trimmed;
  const candidate =
    atMet?.[norm]?.name || setterMet?.[norm]?.name || "";
  const cleanCandidate = String(candidate).trim();
  if (cleanCandidate && cleanCandidate.includes(" ")) {
    return cleanCandidate;
  }
  return trimmed;
}

function mapRunToTickerEntry(
  item: RecentFeedItem,
  idx: number,
  courseLookup: Map<string, CourseData>,
  cMet?: Record<string, CourseData>,
  atMet?: Record<string, PlayerProfile>,
): TickerEntry {
  const rawPlayerName = String(item.name || "").trim();
  const normPKey = normalizeName(
    item.athlete?.pKey || item.athlete?.name || rawPlayerName,
  );
  const resolvedAthlete =
    item.athlete || (normPKey ? atMet?.[normPKey] : undefined);
  const displayPlayerName =
    (resolvedAthlete?.name && resolvedAthlete.name.includes(" ")
      ? resolvedAthlete.name.trim()
      : resolveDisplayPersonName(rawPlayerName, atMet)) || rawPlayerName;
  const playerName = (displayPlayerName || "UNKNOWN PLAYER").toUpperCase();
  const athleteFlag = getCombinedFlags(resolvedAthlete).trim();

  const rawCourseName = String(
    item.courseName || item.course?.name || "UNKNOWN COURSE",
  ).trim();
  const normCourseKey = rawCourseName.toUpperCase();
  const resolvedCourse: CourseData = {
    ...(cMet?.[normCourseKey] || {}),
    ...(courseLookup.get(normCourseKey) || {}),
    ...(item.course || {}),
    name: rawCourseName,
  };

  // getCombinedFlags extracts valid regional-indicator emoji flags and never leaks fallback "🏳️"
  const courseFlag = getCombinedFlags(resolvedCourse).trim();
  const courseName = normCourseKey;

  const runTime = parseNumericRunTime(item);
  const cleanedFallback = String(item.result || "--")
    .trim()
    .replace(/s$/i, "");
  const resultVal =
    runTime !== null
      ? runTime.toFixed(2)
      : /^\d+(\.\d+)?$/.test(cleanedFallback)
        ? Number(cleanedFallback).toFixed(2)
        : cleanedFallback || "--";

  const rank = item.rank || 0;
  const isRealPlayer = !isPlaceholderPlayer(displayPlayerName || rawPlayerName);
  const isCR = Boolean((item.isCR || rank === 1) && isRealPlayer);

  const fires = Math.max(0, Math.min(3, item.fireCount || 0));
  const rankPrefix =
    isCR || rank === 1
      ? "🥇 · "
      : rank === 2
        ? "🥈 · "
        : rank === 3
          ? "🥉 · "
          : rank >= 4
            ? `#${rank} · `
            : "";
  const firePart = fires > 0 ? ` ${"🔥".repeat(fires)}` : "";
  const badgeText = `${rankPrefix}${resultVal}${firePart}`;

  const badgeStyle = resolveRunTickerBadgeStyle(isCR, rank);
  const rankTooltip = isCR
    ? "Course Record (#1)"
    : rank > 0
      ? `Course Rank #${rank}`
      : "Verified Run";
  const fireTooltip =
    fires > 0
      ? " · Fast sprint badge (Sub-9/8/7 Men · Sub-11/10/9 Women)"
      : "";
  const videoUrl = isSafeHttpUrl(item.videoUrl) ? item.videoUrl.trim() : "";
  const badgeTitle = `${playerName} on ${courseName}: ${resultVal} (${rankTooltip})${fireTooltip}${videoUrl ? " · Click to watch video proof" : ""}`;

  const parsedDate =
    item.timeString && item.timeString !== "LATEST"
      ? parseCalendarDate(item.timeString)
      : null;
  const timestamp =
    parsedDate && !Number.isNaN(parsedDate.getTime())
      ? parsedDate.getTime()
      : 0;
  const timeString =
    (parsedDate && normalizeCalendarDateString(parsedDate)) ||
    item.timeString ||
    "LATEST";

  return {
    key: `run-${item.id || idx}-${idx}`,
    kind: "run",
    timestamp,
    timeString,
    personEntityType: "player",
    personPayload: (resolvedAthlete || {
      name: displayPlayerName || rawPlayerName,
    }) as unknown as Record<string, unknown>,
    personPrefetchKey: normPKey,
    personFlag: athleteFlag,
    personName: playerName,
    extraPersonCount: 0,
    coursePayload: resolvedCourse as unknown as Record<string, unknown>,
    coursePrefetchKey: rawCourseName,
    courseFlag,
    courseName,
    badgeText,
    badgeTitle,
    badgeStyle,
    videoUrl,
    videoModalTitle: `${playerName} · ${courseName} (${resultVal})`,
  };
}

function mapCourseSetToTickerEntry(
  course: CourseData,
  timestamp: number,
  idx: number,
  atMet?: Record<string, PlayerProfile>,
  setterMet?: Record<string, SetterProfile>,
): TickerEntry {
  const humanLeadSource =
    Array.isArray(course.leadSetters) && course.leadSetters.length > 0
      ? course.leadSetters
      : (!Array.isArray(course.leadSetters) ? course.leadSetters : "") ||
        course.setter ||
        course.leadSettersNormalized ||
        "";
  const rawSetters = splitNameList(humanLeadSource);
  const setterNames = rawSetters
    .map((s) => resolveDisplayPersonName(s, atMet, setterMet))
    .filter((s) => Boolean(s) && s.toUpperCase() !== "UNKNOWN");

  const primarySetterRaw = setterNames[0] || "";
  const isNamedSetter =
    Boolean(primarySetterRaw) &&
    primarySetterRaw.toLowerCase() !== "local community";
  const normSetterKey = isNamedSetter ? normalizeName(primarySetterRaw) : "";
  const setterProfile = normSetterKey
    ? atMet?.[normSetterKey] || setterMet?.[normSetterKey]
    : undefined;
  const setterFlag = setterProfile
    ? getCombinedFlags(setterProfile).trim()
    : "";

  const courseFlag = getCombinedFlags(course).trim();
  const rawCourseName = String(course.name || "UNKNOWN COURSE").trim();
  const courseName = rawCourseName.toUpperCase();

  const badgeText = "NEW COURSE";
  const rawVideoUrl = course.demoVideo || course.videoUrl || "";
  const videoUrl = isSafeHttpUrl(rawVideoUrl) ? rawVideoUrl.trim() : "";

  const fullSetterCredits =
    setterNames.length > 0 ? setterNames.join(", ") : "Local Community";
  const locBits = [course.city, course.country]
    .filter((v): v is string => Boolean(v) && v.toUpperCase() !== "UNKNOWN")
    .join(", ");
  const badgeTitle = `New course${locBits ? ` in ${locBits}` : ""} set by ${fullSetterCredits}${videoUrl ? " · Click to watch course video" : ""}`;

  return {
    key: `set-${courseName}-${idx}`,
    kind: "set",
    timestamp,
    timeString:
      normalizeCalendarDateString(course.dateSet) ||
      String(course.dateSet || "LATEST"),
    personEntityType: isNamedSetter ? "setter" : null,
    personPayload: isNamedSetter ? { name: primarySetterRaw } : null,
    personPrefetchKey: normSetterKey,
    personFlag: setterFlag,
    personName: (primarySetterRaw || "LOCAL SETTER").toUpperCase(),
    extraPersonCount: isNamedSetter ? Math.max(0, setterNames.length - 1) : 0,
    personTitle:
      setterNames.length > 1 ? `Set by ${fullSetterCredits}` : undefined,
    coursePayload: course as unknown as Record<string, unknown>,
    coursePrefetchKey: rawCourseName,
    courseFlag,
    courseName,
    badgeText,
    badgeTitle,
    badgeStyle: BADGE_STYLES.course,
    videoUrl,
    videoModalTitle: `${courseName} · Course Rules`,
  };
}

export function buildLiveTickerEntries({
  recentFeed,
  masterCourseList = [],
  cMet,
  atMet,
  setterMet,
}: BuildTickerEntriesInput): {
  entries: TickerEntry[];
  singleEntries: TickerEntry[];
} {
  const courseLookup = new Map<string, CourseData>();
  for (const c of masterCourseList) {
    if (c?.name) {
      courseLookup.set(c.name.trim().toUpperCase(), c);
    }
  }

  const curatedRuns = curateFeedRunsForTicker(recentFeed || []).slice(
    0,
    MAX_UNIQUE_TICKER_ITEMS,
  );
  const runEntries = curatedRuns.map((item, idx) =>
    mapRunToTickerEntry(item, idx, courseLookup, cMet, atMet),
  );

  const validDatedSets = masterCourseList
    .reduce<{ course: CourseData; timestamp: number }[]>((acc, course) => {
      if (!course?.name || !course.dateSet) return acc;
      const parsed = parseCalendarDate(course.dateSet);
      const ts = parsed ? parsed.getTime() : NaN;
      if (!Number.isNaN(ts) && ts > 0) {
        acc.push({ course, timestamp: ts });
      }
      return acc;
    }, [])
    .sort(
      (a, b) =>
        b.timestamp - a.timestamp ||
        a.course.name.localeCompare(b.course.name),
    );

  const datedRunTimestamps = runEntries
    .map((r) => r.timestamp)
    .filter((ts) => ts > 0);
  const horizonTs =
    datedRunTimestamps.length > 0 ? Math.min(...datedRunTimestamps) : 0;

  const eligibleSets = (
    runEntries.length === 0
      ? validDatedSets.slice(0, MAX_UNIQUE_TICKER_ITEMS)
      : horizonTs === 0
        ? validDatedSets.slice(0, MAX_TICKER_COURSES)
        : validDatedSets
            .filter((s) => s.timestamp >= horizonTs)
            .slice(0, MAX_TICKER_COURSES)
  ).map((s, idx) =>
    mapCourseSetToTickerEntry(s.course, s.timestamp, idx, atMet, setterMet),
  );

  const combined: { entry: TickerEntry; order: number }[] = [
    ...eligibleSets.map((entry, i) => ({ entry, order: i })),
    ...runEntries.map((entry, i) => ({
      entry,
      order: eligibleSets.length + i,
    })),
  ];

  combined.sort((a, b) => {
    if (b.entry.timestamp !== a.entry.timestamp) {
      return b.entry.timestamp - a.entry.timestamp;
    }
    // On identical calendar day, introduce a newly set course immediately ahead of runs from that day
    if (a.entry.kind !== b.entry.kind) {
      return a.entry.kind === "set" ? -1 : 1;
    }
    return a.order - b.order;
  });

  const single = combined
    .slice(0, MAX_UNIQUE_TICKER_ITEMS)
    .map((item) => item.entry);

  if (single.length === 0) {
    return { entries: [], singleEntries: [] };
  }

  let extended = [...single];
  let loopRound = 1;
  while (extended.length < MIN_LOOP_ITEMS) {
    const roundPrefix = loopRound++;
    extended = [
      ...extended,
      ...single.map((e) => ({ ...e, key: `${e.key}-r${roundPrefix}` })),
    ];
  }

  return {
    entries: extended,
    singleEntries: single,
  };
}

interface DragSession {
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  lastX: number;
  mode: "pending" | "horizontal" | "vertical";
  samples: PointerVelocitySample[];
}

const getServerModalSnapshot = () => false;

export const ASRLiveTicker = React.memo(
  ({ onEntityClick, onPlayVideo, theme, className }: ASRLiveTickerProps) => {
    const isDark = theme === "dark";
    const isModalStackActive = useSyncExternalStore(
      subscribeModalStack,
      hasActiveModal,
      getServerModalSnapshot,
    );

    const rawFeed = useDataStore((s) => s.recentFeed);
    const masterCourseList = useDataStore((s) => s.masterCourseList);
    const cMet = useDataStore((s) => s.cMet);
    const atMet = useDataStore((s) => s.atMet);
    const setterMet = useDataStore((s) => s.setterMet);

    const storeSetPlayingVideoUrl = useAppStore((s) => s.setPlayingVideoUrl);
    const isVideoModalOpen = useAppStore((s) => Boolean(s.playingVideoUrl));
    const isSearchOpen = useAppStore((s) => s.isSearchOpen);
    const isBlockingSubmitOpen = useAppStore(
      (s) => s.isSubmitModalOpen && !s.isSubmitMinimized,
    );
    const handlePlayVideo = onPlayVideo || storeSetPlayingVideoUrl;

    const regionRef = useRef<HTMLDivElement>(null);
    const viewportRef = useRef<HTMLDivElement>(null);
    const reducedScrollRef = useRef<HTMLDivElement>(null);
    const trackRef = useRef<HTMLDivElement>(null);
    const firstSetRef = useRef<HTMLDivElement>(null);
    const singleSetWidthRef = useRef<number>(0);
    const offsetPxRef = useRef<number>(0);

    const dragSessionRef = useRef<DragSession | null>(null);
    const cruiseRafRef = useRef<number | null>(null);
    const inertiaRafRef = useRef<number | null>(null);
    const rampStartTsRef = useRef<number | null>(null);
    const postHoldTimerRef = useRef<number | null>(null);
    const suppressClickRef = useRef<boolean>(false);
    const suppressClickTimerRef = useRef<number | null>(null);
    const lastPointerDownTypeRef = useRef<string | null>(null);
    const suppressHoverUntilMoveRef = useRef<boolean>(false);
    const hoverResumeAnchorRef = useRef<{ x: number; y: number } | null>(null);
    const resumeFromStopRef = useRef<boolean>(false);

    const [isPageHidden, setIsPageHidden] = useState<boolean>(
      () =>
        typeof document !== "undefined" &&
        document.visibilityState !== "visible",
    );
    const [isOffscreen, setIsOffscreen] = useState<boolean>(false);
    const [isPointerHovering, setIsPointerHovering] = useState<boolean>(false);
    const [hasKeyboardFocusVisible, setHasKeyboardFocusVisible] =
      useState<boolean>(false);
    const [isDragging, setIsDragging] = useState<boolean>(false);
    const [isInertiaActive, setIsInertiaActive] = useState<boolean>(false);
    const [isPostInteractHold, setIsPostInteractHold] =
      useState<boolean>(false);
    const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
      if (typeof window === "undefined" || !window.matchMedia) return false;
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    });

    const applyTrackTransform = useCallback((offsetPx: number) => {
      const track = trackRef.current;
      if (!track) return;
      track.style.transform = `translate3d(${-offsetPx.toFixed(2)}px, 0, 0)`;
    }, []);

    const cancelCruiseRamp = useCallback(() => {
      rampStartTsRef.current = null;
    }, []);

    const cancelInertia = useCallback(() => {
      if (inertiaRafRef.current !== null) {
        window.cancelAnimationFrame(inertiaRafRef.current);
        inertiaRafRef.current = null;
      }
      setIsInertiaActive(false);
    }, []);

    const clearPostHoldTimer = useCallback(() => {
      if (postHoldTimerRef.current !== null) {
        window.clearTimeout(postHoldTimerRef.current);
        postHoldTimerRef.current = null;
      }
      setIsPostInteractHold(false);
    }, []);

    const schedulePostInteractHold = useCallback((holdMs: number) => {
      if (postHoldTimerRef.current !== null) {
        window.clearTimeout(postHoldTimerRef.current);
      }
      resumeFromStopRef.current = true;
      setIsPostInteractHold(true);
      postHoldTimerRef.current = window.setTimeout(() => {
        postHoldTimerRef.current = null;
        setIsPostInteractHold(false);
      }, holdMs);
    }, []);

    const scrubTrackByPixels = useCallback(
      (pixelDeltaX: number) => {
        if (!Number.isFinite(pixelDeltaX) || pixelDeltaX === 0) return;
        if (cruiseRafRef.current !== null) {
          window.cancelAnimationFrame(cruiseRafRef.current);
          cruiseRafRef.current = null;
        }
        if (reducedMotion) {
          if (reducedScrollRef.current) {
            reducedScrollRef.current.scrollLeft -= pixelDeltaX;
          }
          return;
        }
        const width =
          singleSetWidthRef.current || firstSetRef.current?.offsetWidth || 0;
        if (width <= 0) return;
        if (singleSetWidthRef.current <= 0) {
          singleSetWidthRef.current = width;
        }
        offsetPxRef.current = scrubMarqueeOffsetPx(
          offsetPxRef.current,
          pixelDeltaX,
          width,
        );
        applyTrackTransform(offsetPxRef.current);
      },
      [reducedMotion, applyTrackTransform],
    );

    const startFlickInertia = useCallback(
      (initialVelocityPxPerMs: number, pointerType: string) => {
        cancelInertia();
        cancelCruiseRamp();
        const width =
          singleSetWidthRef.current || firstSetRef.current?.offsetWidth || 0;
        if (
          Math.abs(initialVelocityPxPerMs) < FLICK_MIN_VELOCITY_PX_PER_MS ||
          (!reducedMotion && width <= 0)
        ) {
          resumeFromStopRef.current = true;
          if (pointerType === "touch") {
            schedulePostInteractHold(TOUCH_POST_DRAG_HOLD_MS);
          }
          return;
        }

        const decayTauMs =
          pointerType === "touch" ? TOUCH_FLICK_DECAY_TAU_MS : FLICK_DECAY_TAU_MS;
        setIsInertiaActive(true);
        resumeFromStopRef.current = true;
        let vx = initialVelocityPxPerMs;
        let lastFrameTs = performance.now();

        const step = (now: number) => {
          const dt = Math.min(34, Math.max(1, now - lastFrameTs));
          lastFrameTs = now;
          scrubTrackByPixels(vx * dt);
          vx *= Math.exp(-dt / decayTauMs);

          if (Math.abs(vx) < FLICK_STOP_VELOCITY_PX_PER_MS) {
            inertiaRafRef.current = null;
            setIsInertiaActive(false);
            schedulePostInteractHold(
              pointerType === "touch"
                ? TOUCH_POST_DRAG_HOLD_MS
                : POST_FLICK_SETTLE_MS,
            );
            return;
          }
          inertiaRafRef.current = window.requestAnimationFrame(step);
        };

        inertiaRafRef.current = window.requestAnimationFrame(step);
      },
      [
        cancelInertia,
        cancelCruiseRamp,
        reducedMotion,
        schedulePostInteractHold,
        scrubTrackByPixels,
      ],
    );

    useEffect(() => {
      return () => {
        if (cruiseRafRef.current !== null) {
          window.cancelAnimationFrame(cruiseRafRef.current);
        }
        if (inertiaRafRef.current !== null) {
          window.cancelAnimationFrame(inertiaRafRef.current);
        }
        if (postHoldTimerRef.current !== null) {
          window.clearTimeout(postHoldTimerRef.current);
        }
        if (suppressClickTimerRef.current !== null) {
          window.clearTimeout(suppressClickTimerRef.current);
        }
      };
    }, []);

    const { entries, singleEntries } = useMemo(
      () =>
        buildLiveTickerEntries({
          recentFeed: rawFeed,
          masterCourseList,
          cMet,
          atMet,
          setterMet,
        }),
      [rawFeed, masterCourseList, cMet, atMet, setterMet],
    );

    // Stable content signature so Phase-1 directory -> Phase-2 full snapshot background hydration
    // never tears down ResizeObserver or resets marquee animation phase when visible entries match.
    const entriesSignature = useMemo(
      () =>
        singleEntries
          .map((e) => `${e.key}:${e.badgeText}:${Boolean(e.videoUrl)}`)
          .join("|"),
      [singleEntries],
    );

    const tickerVideoQueue = useMemo<VideoQueueItem[]>(() => {
      const seen = new Set<string>();
      const queue: VideoQueueItem[] = [];
      for (const item of singleEntries) {
        const url = item.videoUrl?.trim();
        if (!url || seen.has(url)) continue;
        seen.add(url);
        queue.push({ url, title: item.videoModalTitle });
      }
      return queue;
    }, [singleEntries]);

    const isOverlayOpen =
      isModalStackActive ||
      isVideoModalOpen ||
      isSearchOpen ||
      isBlockingSubmitOpen;

    // Clear transient pointer/focus/drag states whenever a modal overlay opens or tab hides
    // so closing an inspector sheet or returning to the tab always resumes cleanly.
    useEffect(() => {
      if (!isOverlayOpen && !isPageHidden) return;
      dragSessionRef.current = null;
      setIsDragging(false);
      setIsPointerHovering(false);
      setHasKeyboardFocusVisible(false);
      cancelInertia();
      clearPostHoldTimer();
    }, [isOverlayOpen, isPageHidden, cancelInertia, clearPostHoldTimer]);

    useEffect(() => {
      const reducedMotionQuery =
        typeof window !== "undefined" && window.matchMedia
          ? window.matchMedia("(prefers-reduced-motion: reduce)")
          : null;
      const handleMotionChange = (e: MediaQueryListEvent) => {
        setReducedMotion(e.matches);
      };
      reducedMotionQuery?.addEventListener?.("change", handleMotionChange);

      const syncVisibility = () => {
        setIsPageHidden(document.visibilityState !== "visible");
      };
      const handleWindowBlur = () => {
        // If user dragged & released across the preview iframe edge, preserve throw inertia instead of dropping dead
        const activeSession = dragSessionRef.current;
        dragSessionRef.current = null;
        setIsDragging(false);
        setIsPointerHovering(false);
        if (activeSession && activeSession.mode === "horizontal") {
          const now = performance.now();
          const vx = computePointerFlickVelocity(
            activeSession.samples,
            now,
            activeSession.pointerType,
          );
          if (Math.abs(vx) >= FLICK_MIN_VELOCITY_PX_PER_MS) {
            startFlickInertia(vx, activeSession.pointerType);
          }
        }
      };
      document.addEventListener("visibilitychange", syncVisibility);
      window.addEventListener("pageshow", syncVisibility);
      window.addEventListener("blur", handleWindowBlur);

      let intersectionObserver: IntersectionObserver | null = null;
      const regionEl = regionRef.current;
      if (regionEl && typeof IntersectionObserver !== "undefined") {
        intersectionObserver = new IntersectionObserver(
          (obsEntries) => {
            const entry = obsEntries[0];
            if (entry) {
              setIsOffscreen(!entry.isIntersecting);
            }
          },
          { threshold: 0 },
        );
        intersectionObserver.observe(regionEl);
      }

      return () => {
        reducedMotionQuery?.removeEventListener?.("change", handleMotionChange);
        document.removeEventListener("visibilitychange", syncVisibility);
        window.removeEventListener("pageshow", syncVisibility);
        window.removeEventListener("blur", handleWindowBlur);
        intersectionObserver?.disconnect();
      };
    }, [startFlickInertia]);

    const isMarqueePaused =
      isPageHidden ||
      isOffscreen ||
      isOverlayOpen ||
      isPointerHovering ||
      hasKeyboardFocusVisible ||
      isDragging ||
      isInertiaActive ||
      isPostInteractHold;

    const shouldAutoPlay =
      !reducedMotion && entries.length > 0 && !isMarqueePaused;

    useEffect(() => {
      singleSetWidthRef.current = 0;
      offsetPxRef.current = 0;
      applyTrackTransform(0);
    }, [entriesSignature, applyTrackTransform]);

    // Measure single-set pixel width via ResizeObserver with proportional phase preservation (zero WAAPI desync)
    useEffect(() => {
      if (reducedMotion || !entriesSignature) return;

      const track = trackRef.current;
      const firstSet = firstSetRef.current;
      if (!track || !firstSet) return;

      const syncWidth = () => {
        const width = firstSet.offsetWidth;
        if (width <= 0) return;
        const prevWidth = singleSetWidthRef.current;
        // Ignore sub-4px font/emoji jitter so running marquee never phase-jumps mid-scroll
        if (prevWidth > 0 && Math.abs(width - prevWidth) < 4) {
          return;
        }
        const progress =
          prevWidth > 0
            ? wrapMarqueeOffsetPx(offsetPxRef.current, prevWidth) / prevWidth
            : 0;
        singleSetWidthRef.current = width;
        offsetPxRef.current = wrapMarqueeOffsetPx(progress * width, width);
        const durationMs = computeMarqueeDurationMs(width);
        track.style.setProperty(
          "--asr-marquee-duration",
          `${(durationMs / 1000).toFixed(2)}s`,
        );
        applyTrackTransform(offsetPxRef.current);
      };

      syncWidth();

      let resizeObserver: ResizeObserver | null = null;
      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(syncWidth);
        resizeObserver.observe(firstSet);
      }

      let cancelled = false;
      if (typeof document !== "undefined" && document.fonts?.ready) {
        document.fonts.ready.then(() => {
          if (!cancelled) syncWidth();
        });
      }

      return () => {
        cancelled = true;
        resizeObserver?.disconnect();
      };
    }, [entriesSignature, reducedMotion, applyTrackTransform]);

    // Authoritative 1:1 pixel-accurate GPU translate3d cruise loop (completely idle at 0% CPU when paused)
    useEffect(() => {
      if (!shouldAutoPlay || !entriesSignature) {
        if (cruiseRafRef.current !== null) {
          window.cancelAnimationFrame(cruiseRafRef.current);
          cruiseRafRef.current = null;
        }
        rampStartTsRef.current = null;
        return;
      }

      const startWithRamp = resumeFromStopRef.current;
      resumeFromStopRef.current = false;
      rampStartTsRef.current = startWithRamp ? performance.now() : null;

      let lastTs = performance.now();
      const tick = (now: number) => {
        const dtSec = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
        lastTs = now;

        const width =
          singleSetWidthRef.current || firstSetRef.current?.offsetWidth || 0;
        if (width > 0) {
          if (singleSetWidthRef.current <= 0) {
            singleSetWidthRef.current = width;
          }
          let speedFactor = 1;
          if (rampStartTsRef.current !== null) {
            const p = Math.min(
              1,
              Math.max(0, (now - rampStartTsRef.current) / CRUISE_RAMP_DURATION_MS),
            );
            speedFactor = 0.08 + 0.92 * (1 - (1 - p) * (1 - p));
            if (p >= 1) {
              rampStartTsRef.current = null;
            }
          }
          offsetPxRef.current = wrapMarqueeOffsetPx(
            offsetPxRef.current + SCROLL_SPEED_PX_PER_SEC * speedFactor * dtSec,
            width,
          );
          applyTrackTransform(offsetPxRef.current);
        }

        cruiseRafRef.current = window.requestAnimationFrame(tick);
      };

      cruiseRafRef.current = window.requestAnimationFrame(tick);
      return () => {
        if (cruiseRafRef.current !== null) {
          window.cancelAnimationFrame(cruiseRafRef.current);
          cruiseRafRef.current = null;
        }
        rampStartTsRef.current = null;
      };
    }, [shouldAutoPlay, entriesSignature, applyTrackTransform]);

    // Horizontal trackpad/Shift+Wheel scrubbing + iOS PWA horizontal touch-drag scroll lock
    useEffect(() => {
      if (reducedMotion || !entriesSignature) return;
      const el = viewportRef.current;
      if (!el) return;

      const handleWheel = (e: WheelEvent) => {
        const modeScale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 320 : 1;
        const dx = e.deltaX * modeScale;
        const dy = e.deltaY * modeScale;
        const effectiveDx =
          Math.abs(dx) >= 0.2 ? dx : e.shiftKey && Math.abs(dy) >= 0.2 ? dy : 0;
        const compareDy = Math.abs(dx) >= 0.2 ? Math.abs(dy) : 0;
        if (Math.abs(effectiveDx) < 0.2 || Math.abs(effectiveDx) <= compareDy * 1.1) {
          return;
        }
        const width =
          singleSetWidthRef.current || firstSetRef.current?.offsetWidth || 0;
        if (width <= 0) return;

        e.preventDefault();
        cancelInertia();
        cancelCruiseRamp();
        // Allow post-wheel auto-resume even if stationary cursor sits inside the ticker
        suppressHoverUntilMoveRef.current = true;
        hoverResumeAnchorRef.current = { x: e.clientX, y: e.clientY };
        setIsPointerHovering(false);
        scrubTrackByPixels(-effectiveDx);
        schedulePostInteractHold(WHEEL_POST_SCRUB_HOLD_MS);
      };

      // Once a horizontal touch drag engages on iOS Safari / Standalone PWA, lock out UIScrollView
      // vertical takeover for the remainder of that gesture while leaving vertical swipes 100% native.
      const handleTouchMove = (e: TouchEvent) => {
        if (dragSessionRef.current?.mode === "horizontal" && e.cancelable) {
          e.preventDefault();
        }
      };

      el.addEventListener("wheel", handleWheel, { passive: false });
      el.addEventListener("touchmove", handleTouchMove, { passive: false });
      return () => {
        el.removeEventListener("wheel", handleWheel);
        el.removeEventListener("touchmove", handleTouchMove);
      };
    }, [
      reducedMotion,
      entriesSignature,
      cancelInertia,
      cancelCruiseRamp,
      scrubTrackByPixels,
      schedulePostInteractHold,
    ]);

    const processDragMove = useCallback(
      (
        pointerId: number,
        pointerType: string,
        buttons: number,
        clientX: number,
        clientY: number,
        captureTarget: HTMLElement | null,
      ) => {
        const session = dragSessionRef.current;
        if (!session || session.pointerId !== pointerId) return;

        if (pointerType === "mouse" && (buttons & 1) === 0) {
          // Mouse button was released outside without firing element pointerup: finalize throw cleanly
          dragSessionRef.current = null;
          if (session.mode === "horizontal") {
            setIsDragging(false);
            const now = performance.now();
            const vx = computePointerFlickVelocity(
              session.samples,
              now,
              session.pointerType,
            );
            startFlickInertia(vx, session.pointerType);
          }
          return;
        }

        const totalDx = clientX - session.startX;
        const totalDy = clientY - session.startY;

        if (session.mode === "pending") {
          // Touch pointers must yield to vertical page scrolling when |dy| > |dx|;
          // desktop mouse/pen click-drags never scroll the page vertically, so any >= 7px
          // horizontal drag engages even if the user's wrist arcs vertically out of the 44px strip.
          const decision =
            pointerType === "touch"
              ? classifyTickerDragStep(totalDx, totalDy)
              : Math.abs(totalDx) >= DRAG_THRESHOLD_PX
                ? "horizontal"
                : "pending";
          if (decision === "vertical") {
            dragSessionRef.current = null;
            return;
          }
          if (decision === "pending") {
            return;
          }
          session.mode = "horizontal";
          session.lastX = clientX;
          suppressClickRef.current = true;
          if (suppressClickTimerRef.current !== null) {
            window.clearTimeout(suppressClickTimerRef.current);
            suppressClickTimerRef.current = null;
          }
          clearPostHoldTimer();
          setIsDragging(true);
          // Touch already has native W3C/WebKit implicit target capture; calling setPointerCapture
          // on iOS Safari touch triggers spurious lostpointercapture events.
          if (pointerType !== "touch") {
            try {
              captureTarget?.setPointerCapture?.(pointerId);
            } catch {
              // Ignore synthetic events without active pointerId
            }
          }
          scrubTrackByPixels(totalDx);
          const now = performance.now();
          const anchorStart = session.samples[0];
          const clampedStartT = anchorStart
            ? Math.max(anchorStart.t, now - 40)
            : now - 16;
          session.samples = [{ x: session.startX, t: clampedStartT }];
          recordVelocitySample(
            session.samples,
            clientX,
            now,
            pointerType === "touch"
              ? TOUCH_FLICK_SAMPLE_WINDOW_MS
              : FLICK_SAMPLE_WINDOW_MS,
          );
          return;
        }

        if (session.mode === "horizontal") {
          const stepDx = clientX - session.lastX;
          session.lastX = clientX;
          if (stepDx !== 0) {
            scrubTrackByPixels(stepDx);
            const now = performance.now();
            recordVelocitySample(
              session.samples,
              clientX,
              now,
              pointerType === "touch"
                ? TOUCH_FLICK_SAMPLE_WINDOW_MS
                : FLICK_SAMPLE_WINDOW_MS,
            );
          }
        }
      },
      [clearPostHoldTimer, scrubTrackByPixels, startFlickInertia],
    );

    const finalizeDragSession = useCallback(
      (
        pointerId: number,
        pointerType: string,
        clientX: number,
        clientY: number,
        allowFlick: boolean,
        captureTarget: HTMLElement | null,
      ) => {
        const session = dragSessionRef.current;
        if (!session || session.pointerId !== pointerId) return;
        dragSessionRef.current = null;

        if (session.mode === "horizontal") {
          if (pointerType !== "touch") {
            try {
              if (captureTarget?.hasPointerCapture?.(pointerId)) {
                captureTarget.releasePointerCapture(pointerId);
              }
            } catch {
              // Ignore if pointer capture already released
            }
          }
          setIsDragging(false);

          const now = performance.now();
          const vx = allowFlick
            ? computePointerFlickVelocity(
                session.samples,
                now,
                session.pointerType,
              )
            : 0;
          const isThrow = Math.abs(vx) >= FLICK_MIN_VELOCITY_PX_PER_MS;

          if (pointerType === "mouse" && regionRef.current) {
            const rect = regionRef.current.getBoundingClientRect();
            const inside =
              clientX >= rect.left &&
              clientX <= rect.right &&
              clientY >= rect.top &&
              clientY <= rect.bottom;
            if (isThrow) {
              // Keep hover suppressed across post-throw cursor follow-through so the ticker
              // glides to a stop and smoothly resumes normal cruise on desktop just like mobile.
              suppressHoverUntilMoveRef.current = true;
              hoverResumeAnchorRef.current = { x: clientX, y: clientY };
              setIsPointerHovering(false);
            } else {
              suppressHoverUntilMoveRef.current = false;
              hoverResumeAnchorRef.current = null;
              setIsPointerHovering(inside && supportsFineHover());
            }
          }

          suppressClickRef.current = true;
          if (suppressClickTimerRef.current !== null) {
            window.clearTimeout(suppressClickTimerRef.current);
          }
          suppressClickTimerRef.current = window.setTimeout(() => {
            suppressClickRef.current = false;
            suppressClickTimerRef.current = null;
          }, 80);

          if (allowFlick) {
            startFlickInertia(vx, session.pointerType);
          } else if (session.pointerType === "touch") {
            schedulePostInteractHold(TOUCH_POST_DRAG_HOLD_MS);
          }
        }
      },
      [startFlickInertia, schedulePostInteractHold],
    );

    const windowDragCleanupRef = useRef<(() => void) | null>(null);
    useEffect(() => {
      return () => {
        windowDragCleanupRef.current?.();
      };
    }, []);

    const handlePointerDown = useCallback(
      (e: React.PointerEvent<HTMLDivElement>) => {
        if (!e.isPrimary) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;
        // Let native iOS/Android overflow-x scroll handle touch when prefers-reduced-motion is active
        if (reducedMotion && e.pointerType === "touch") return;
        // Ignore secondary touch contacts if a primary touch drag session is already active
        if (
          e.pointerType === "touch" &&
          dragSessionRef.current &&
          dragSessionRef.current.pointerType === "touch"
        ) {
          return;
        }

        lastPointerDownTypeRef.current = e.pointerType;
        suppressHoverUntilMoveRef.current = false;
        hoverResumeAnchorRef.current = null;

        // If user catches an active flick glide mid-flight, stop inertia immediately
        if (inertiaRafRef.current !== null) {
          cancelInertia();
        }
        cancelCruiseRamp();
        windowDragCleanupRef.current?.();

        const captureEl = e.currentTarget;
        const trackedPointerId = e.pointerId;
        const now = performance.now();
        dragSessionRef.current = {
          pointerId: trackedPointerId,
          pointerType: e.pointerType,
          startX: e.clientX,
          startY: e.clientY,
          lastX: e.clientX,
          mode: "pending",
          samples: [{ x: e.clientX, t: now }],
        };

        // Full-viewport window listeners are strictly for desktop mouse/pen pointers (which lack
        // mobile touch's native implicit target capture when whipped outside the narrow 44px bar).
        if (typeof window !== "undefined" && e.pointerType !== "touch") {
          const cleanup = () => {
            window.removeEventListener("pointermove", onWinMove);
            window.removeEventListener("pointerup", onWinUp);
            window.removeEventListener("pointercancel", onWinCancel);
            if (windowDragCleanupRef.current === cleanup) {
              windowDragCleanupRef.current = null;
            }
          };
          const onWinMove = (ev: PointerEvent) => {
            if (ev.pointerId !== trackedPointerId) return;
            if (!dragSessionRef.current) {
              cleanup();
              return;
            }
            processDragMove(
              ev.pointerId,
              ev.pointerType,
              ev.buttons,
              ev.clientX,
              ev.clientY,
              captureEl,
            );
          };
          const onWinUp = (ev: PointerEvent) => {
            if (ev.pointerId !== trackedPointerId) return;
            cleanup();
            finalizeDragSession(
              ev.pointerId,
              ev.pointerType,
              ev.clientX,
              ev.clientY,
              true,
              captureEl,
            );
          };
          const onWinCancel = (ev: PointerEvent) => {
            if (ev.pointerId !== trackedPointerId) return;
            cleanup();
            finalizeDragSession(
              ev.pointerId,
              ev.pointerType,
              ev.clientX,
              ev.clientY,
              false,
              captureEl,
            );
          };
          windowDragCleanupRef.current = cleanup;
          window.addEventListener("pointermove", onWinMove);
          window.addEventListener("pointerup", onWinUp);
          window.addEventListener("pointercancel", onWinCancel);
        }
      },
      [
        reducedMotion,
        cancelInertia,
        cancelCruiseRamp,
        processDragMove,
        finalizeDragSession,
      ],
    );

    const handlePointerMove = useCallback(
      (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.pointerType === "mouse" && !dragSessionRef.current) {
          if (suppressHoverUntilMoveRef.current) {
            // While throw inertia, post-stop settle, or cruise ramp-up is running, absorb
            // natural hand follow-through so desktop throws glide to a stop and resume cruising.
            if (
              inertiaRafRef.current !== null ||
              postHoldTimerRef.current !== null ||
              rampStartTsRef.current !== null ||
              resumeFromStopRef.current
            ) {
              hoverResumeAnchorRef.current = { x: e.clientX, y: e.clientY };
              return;
            }
            const anchor = hoverResumeAnchorRef.current;
            if (
              !anchor ||
              Math.hypot(e.clientX - anchor.x, e.clientY - anchor.y) >= 4
            ) {
              suppressHoverUntilMoveRef.current = false;
              hoverResumeAnchorRef.current = null;
              if (!isPointerHovering && supportsFineHover()) {
                setIsPointerHovering(true);
              }
            }
          } else if (!isPointerHovering && supportsFineHover()) {
            setIsPointerHovering(true);
          }
          return;
        }

        processDragMove(
          e.pointerId,
          e.pointerType,
          e.buttons,
          e.clientX,
          e.clientY,
          e.currentTarget,
        );
      },
      [isPointerHovering, processDragMove],
    );

    const finishPointerGesture = useCallback(
      (e: React.PointerEvent<HTMLDivElement>, allowFlick: boolean) => {
        windowDragCleanupRef.current?.();
        finalizeDragSession(
          e.pointerId,
          e.pointerType,
          e.clientX,
          e.clientY,
          allowFlick,
          e.currentTarget,
        );
      },
      [finalizeDragSession],
    );

    const handleRegionClickCapture = useCallback(
      (e: React.MouseEvent<HTMLDivElement>) => {
        if (!suppressClickRef.current) return;
        suppressClickRef.current = false;
        if (suppressClickTimerRef.current !== null) {
          window.clearTimeout(suppressClickTimerRef.current);
          suppressClickTimerRef.current = null;
        }
        e.preventDefault();
        e.stopPropagation();
      },
      [],
    );

    const blurOnPointerActivation = useCallback(
      (e: React.MouseEvent<HTMLButtonElement>) => {
        if (e.detail > 0 || lastPointerDownTypeRef.current !== null) {
          e.currentTarget.blur();
        }
        lastPointerDownTypeRef.current = null;
      },
      [],
    );

    const shellClass = cn(
      "asr-marquee-region relative z-20 w-full h-11 flex items-center select-none border-y transition-colors duration-300",
      isDark
        ? "bg-[#09090b] border-white/[0.12] text-zinc-100"
        : "bg-white border-black/[0.12] text-zinc-900",
      className,
    );

    if (entries.length === 0) {
      return (
        <div ref={regionRef} className={cn(shellClass, "justify-center")}>
          <div className="relative z-10 opacity-40 text-[10px] font-display font-black uppercase tracking-[0.2em] animate-pulse px-6">
            Scanning live runs...
          </div>
        </div>
      );
    }

    const renderEntry = (
      entry: TickerEntry,
      copyPrefix: string,
      isDuplicate = false,
    ) => {
      const isSet = entry.kind === "set";
      const hasVideo = Boolean(entry.videoUrl);
      const badgeToneCls = isDark
        ? entry.badgeStyle.darkCls
        : entry.badgeStyle.lightCls;

      return (
        <div
          key={`${copyPrefix}-${entry.key}`}
          className="flex items-center gap-1.5 h-11 text-[11px] sm:text-xs leading-none select-none"
        >
          <span
            className={cn(
              "shrink-0 font-mono tabular-nums text-[10px] font-bold pr-0.5",
              isDark ? "text-zinc-500" : "text-zinc-400",
            )}
          >
            {entry.timeString}
          </span>

          {entry.personEntityType && entry.personPayload ? (
            <button
              type="button"
              tabIndex={isDuplicate ? -1 : undefined}
              title={entry.personTitle}
              onMouseEnter={() => {
                if (entry.personPrefetchKey) {
                  prefetchPlayerDetail(entry.personPrefetchKey);
                }
              }}
              onMouseLeave={() => {
                if (entry.personPrefetchKey) {
                  cancelPrefetchPlayerDetail(entry.personPrefetchKey);
                }
              }}
              onFocus={() => {
                if (entry.personPrefetchKey) {
                  prefetchPlayerDetail(entry.personPrefetchKey);
                }
              }}
              onBlur={() => {
                if (entry.personPrefetchKey) {
                  cancelPrefetchPlayerDetail(entry.personPrefetchKey);
                }
              }}
              onClick={(e) => {
                e.stopPropagation();
                blurOnPointerActivation(e);
                onEntityClick(entry.personEntityType!, entry.personPayload!);
              }}
              className={cn(
                "h-11 px-1 transition-colors cursor-pointer inline-flex items-center gap-1 outline-none focus-visible:ring-2 focus-visible:ring-inset rounded active:scale-95",
                isSet
                  ? isDark
                    ? "text-white hover:text-emerald-400 focus-visible:ring-emerald-500"
                    : "text-zinc-950 hover:text-emerald-600 focus-visible:ring-emerald-500"
                  : isDark
                    ? "text-white hover:text-orange-400 focus-visible:ring-orange-500"
                    : "text-zinc-950 hover:text-orange-600 focus-visible:ring-orange-500",
              )}
            >
              {entry.personFlag && (
                <span className="shrink-0 leading-none">{entry.personFlag}</span>
              )}
              <span className="shrink-0 font-display font-black uppercase tracking-tight">
                {entry.personName}
              </span>
              {entry.extraPersonCount > 0 && (
                <span
                  className={cn(
                    "shrink-0 font-mono tabular-nums text-[10px] font-bold",
                    isDark ? "text-zinc-400" : "text-zinc-500",
                  )}
                >
                  +{entry.extraPersonCount}
                </span>
              )}
            </button>
          ) : (
            <span
              className={cn(
                "inline-flex items-center h-11 gap-1 px-1 font-display font-black uppercase tracking-tight",
                isDark ? "text-zinc-200" : "text-zinc-800",
              )}
            >
              {entry.personName}
            </span>
          )}

          <span
            aria-hidden="true"
            className={cn(
              "text-[10px] font-mono select-none",
              isDark ? "text-zinc-600" : "text-zinc-400",
            )}
          >
            /
          </span>

          {/* Course + Pill sub-group locks course-to-pill visual spacing to an exact 6px whether hasVideo is true or false */}
          <div className="flex items-center h-11">
            <button
              type="button"
              tabIndex={isDuplicate ? -1 : undefined}
              title={!hasVideo ? entry.badgeTitle : undefined}
              onMouseEnter={() => {
                if (entry.coursePrefetchKey) {
                  prefetchCourseDetail(entry.coursePrefetchKey);
                }
              }}
              onMouseLeave={() => {
                if (entry.coursePrefetchKey) {
                  cancelPrefetchCourseDetail(entry.coursePrefetchKey);
                }
              }}
              onFocus={() => {
                if (entry.coursePrefetchKey) {
                  prefetchCourseDetail(entry.coursePrefetchKey);
                }
              }}
              onBlur={() => {
                if (entry.coursePrefetchKey) {
                  cancelPrefetchCourseDetail(entry.coursePrefetchKey);
                }
              }}
              onClick={(e) => {
                e.stopPropagation();
                blurOnPointerActivation(e);
                onEntityClick("course", entry.coursePayload);
              }}
              className={cn(
                "group/course h-11 px-1 transition-colors cursor-pointer inline-flex items-center gap-1.5 outline-none focus-visible:ring-2 focus-visible:ring-inset rounded active:scale-95",
                isSet
                  ? isDark
                    ? "text-zinc-300 hover:text-emerald-300 focus-visible:ring-emerald-500"
                    : "text-zinc-700 hover:text-emerald-600 focus-visible:ring-emerald-500"
                  : isDark
                    ? "text-zinc-300 hover:text-orange-300 focus-visible:ring-orange-500"
                    : "text-zinc-700 hover:text-orange-600 focus-visible:ring-orange-500",
              )}
            >
              <span className="inline-flex items-center gap-1 shrink-0">
                {entry.courseFlag && (
                  <span className="shrink-0 leading-none">
                    {entry.courseFlag}
                  </span>
                )}
                <span className="shrink-0 font-display font-bold uppercase tracking-tight">
                  {entry.courseName}
                </span>
              </span>

              {/* Non-video pill folds inside Course button with fixed h-5 height so it matches video pills to the pixel */}
              {!hasVideo && (
                <span
                  className={cn(
                    "shrink-0 h-5 px-1.5 inline-flex items-center font-mono tabular-nums text-[10px] font-black leading-none rounded-md border transition-[filter,background-color,border-color,color] duration-150 group-hover/course:brightness-115",
                    badgeToneCls,
                  )}
                >
                  {entry.badgeText}
                </span>
              )}
            </button>

            {hasVideo && (
              <button
                type="button"
                tabIndex={isDuplicate ? -1 : undefined}
                title={entry.badgeTitle}
                aria-label={
                  isSet
                    ? `Watch course video for ${entry.courseName}`
                    : `Watch run video by ${entry.personName} on ${entry.courseName}`
                }
                onClick={(e) => {
                  e.stopPropagation();
                  blurOnPointerActivation(e);
                  handlePlayVideo(
                    entry.videoUrl,
                    entry.videoModalTitle,
                    tickerVideoQueue,
                  );
                }}
                className="group/pill h-11 pl-0.5 pr-1 inline-flex items-center shrink-0 cursor-pointer outline-none"
              >
                <span
                  className={cn(
                    "h-5 px-1.5 inline-flex items-center font-mono tabular-nums text-[10px] font-black leading-none rounded-md border transition-[filter,transform,background-color,border-color,color] duration-150 group-hover/pill:brightness-115 group-active/pill:scale-95 group-focus-visible/pill:ring-2",
                    isSet
                      ? "group-focus-visible/pill:ring-emerald-500"
                      : "group-focus-visible/pill:ring-orange-500",
                    badgeToneCls,
                  )}
                >
                  <span>{entry.badgeText}</span>
                  <span aria-hidden="true" className="whitespace-pre">
                    {" · "}
                  </span>
                  <Play className="w-[9px] h-[9px] fill-current shrink-0 opacity-90 group-hover/pill:opacity-100" />
                </span>
              </button>
            )}
          </div>
        </div>
      );
    };

    return (
      <div
        ref={regionRef}
        role="region"
        aria-label="Recent verified speed runs & new courses"
        data-paused={isMarqueePaused ? "true" : "false"}
        data-dragging={isDragging ? "true" : "false"}
        onClickCapture={handleRegionClickCapture}
        onKeyDownCapture={() => {
          lastPointerDownTypeRef.current = null;
        }}
        onDragStart={(e) => {
          e.preventDefault();
        }}
        onPointerEnter={(e) => {
          if (
            e.pointerType === "mouse" &&
            !suppressHoverUntilMoveRef.current &&
            inertiaRafRef.current === null &&
            postHoldTimerRef.current === null &&
            rampStartTsRef.current === null &&
            supportsFineHover()
          ) {
            setIsPointerHovering(true);
          }
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") {
            if (
              inertiaRafRef.current === null &&
              postHoldTimerRef.current === null &&
              rampStartTsRef.current === null
            ) {
              suppressHoverUntilMoveRef.current = false;
              hoverResumeAnchorRef.current = null;
            }
            setIsPointerHovering(false);
          }
        }}
        onFocus={() => {
          setHasKeyboardFocusVisible(
            regionHasKeyboardFocusVisible(regionRef.current),
          );
        }}
        onBlur={() => {
          queueMicrotask(() => {
            setHasKeyboardFocusVisible(
              regionHasKeyboardFocusVisible(regionRef.current),
            );
          });
        }}
        className={shellClass}
      >
        <div className="relative z-10 w-full h-full flex items-center overflow-clip ticker-edge-mask">
          {reducedMotion ? (
            <div
              ref={reducedScrollRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={(e) => finishPointerGesture(e, true)}
              onPointerCancel={(e) => finishPointerGesture(e, false)}
              onLostPointerCapture={(e) => {
                if (e.pointerType === "mouse" && (e.buttons & 1) === 1) return;
                finishPointerGesture(e, e.pointerType !== "touch");
              }}
              className="asr-marquee-viewport w-full h-full flex items-center overflow-x-auto overflow-y-hidden overscroll-x-contain no-scrollbar touch-pan-x px-6"
            >
              <div className="flex items-center w-max whitespace-nowrap gap-10 sm:gap-14">
                {singleEntries.map((entry) => renderEntry(entry, "rm", false))}
              </div>
            </div>
          ) : (
            <div
              ref={viewportRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={(e) => finishPointerGesture(e, true)}
              onPointerCancel={(e) => finishPointerGesture(e, false)}
              onLostPointerCapture={(e) => {
                if (e.pointerType === "mouse" && (e.buttons & 1) === 1) return;
                finishPointerGesture(e, e.pointerType !== "touch");
              }}
              className="asr-marquee-viewport w-full h-full flex items-center overflow-clip touch-pan-y"
            >
              <div ref={trackRef} className="asr-marquee-track">
                <div
                  ref={firstSetRef}
                  className="flex items-center shrink-0 gap-10 sm:gap-14 pr-10 sm:pr-14"
                >
                  {entries.map((entry) => renderEntry(entry, "a", false))}
                </div>
                <div
                  aria-hidden="true"
                  className="flex items-center shrink-0 gap-10 sm:gap-14 pr-10 sm:pr-14"
                >
                  {entries.map((entry) => renderEntry(entry, "b", true))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  },
);

