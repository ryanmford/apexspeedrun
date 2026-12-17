import React, { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { Play } from "lucide-react";
import {
  cn,
  getCombinedFlags,
  isPlaceholderPlayer,
  isSafeHttpUrl,
  normalizeCalendarDateString,
  normalizeName,
  parseCalendarDate,
} from "../../lib/asr-utils";
import {
  prefetchCourseDetail,
  cancelPrefetchCourseDetail,
  prefetchPlayerDetail,
  cancelPrefetchPlayerDetail,
} from "../../hooks/useASRData";
import { useAppStore } from "../../store/useAppStore";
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
  onPlayVideo?: (url: string, title?: string) => void;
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
const SCROLL_SPEED_PX_PER_SEC = 54;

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

function mapRunToTickerEntry(
  item: RecentFeedItem,
  idx: number,
  courseLookup: Map<string, CourseData>,
  cMet?: Record<string, CourseData>,
  atMet?: Record<string, PlayerProfile>,
): TickerEntry {
  const rawPlayerName = String(item.name || "").trim();
  const playerName = (rawPlayerName || "UNKNOWN PLAYER").toUpperCase();
  const normPKey = normalizeName(
    item.athlete?.pKey || item.athlete?.name || rawPlayerName,
  );
  const resolvedAthlete =
    item.athlete || (normPKey ? atMet?.[normPKey] : undefined);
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
  const isRealPlayer = !isPlaceholderPlayer(rawPlayerName);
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
      name: rawPlayerName,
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
  const hasLeadArray =
    Array.isArray(course.leadSetters) && course.leadSetters.length > 0;
  const rawSetters = hasLeadArray
    ? (course.leadSetters as string[])
    : String(
        (!Array.isArray(course.leadSetters) ? course.leadSetters : "") ||
          course.setter ||
          "",
      ).split(",");
  const setterNames = rawSetters
    .map((s) => String(s || "").trim())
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

export const ASRLiveTicker = React.memo(
  ({ onEntityClick, onPlayVideo, theme, className }: ASRLiveTickerProps) => {
    const isDark = theme === "dark";
    const location = useLocation();
    const hasInspectorOverlay = Boolean(
      (location.state as { backgroundLocation?: unknown } | null)
        ?.backgroundLocation,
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
    const trackRef = useRef<HTMLDivElement>(null);
    const firstSetRef = useRef<HTMLDivElement>(null);
    const lastMeasuredWidthRef = useRef<number>(0);

    const [isPageHidden, setIsPageHidden] = useState<boolean>(
      () =>
        typeof document !== "undefined" &&
        document.visibilityState !== "visible",
    );
    const [isOffscreen, setIsOffscreen] = useState<boolean>(false);
    const [isTouchPaused, setIsTouchPaused] = useState<boolean>(false);
    const touchResumeTimerRef = useRef<number | null>(null);
    const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
      if (typeof window === "undefined" || !window.matchMedia) return false;
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    });

    const triggerTouchPause = React.useCallback(() => {
      setIsTouchPaused(true);
      if (touchResumeTimerRef.current !== null) {
        window.clearTimeout(touchResumeTimerRef.current);
      }
      touchResumeTimerRef.current = window.setTimeout(() => {
        touchResumeTimerRef.current = null;
        setIsTouchPaused(false);
      }, 4500);
    }, []);

    useEffect(() => {
      return () => {
        if (touchResumeTimerRef.current !== null) {
          window.clearTimeout(touchResumeTimerRef.current);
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

    useEffect(() => {
      const reducedMotionQuery =
        typeof window !== "undefined" && window.matchMedia
          ? window.matchMedia("(prefers-reduced-motion: reduce)")
          : null;
      const handleMotionChange = (e: MediaQueryListEvent) => {
        setReducedMotion(e.matches);
      };
      reducedMotionQuery?.addEventListener?.("change", handleMotionChange);

      const handleVisibility = () => {
        setIsPageHidden(document.visibilityState !== "visible");
      };
      document.addEventListener("visibilitychange", handleVisibility);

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
        document.removeEventListener("visibilitychange", handleVisibility);
        intersectionObserver?.disconnect();
      };
    }, []);

    useEffect(() => {
      lastMeasuredWidthRef.current = 0;
    }, [entriesSignature]);

    useEffect(() => {
      if (reducedMotion || !entriesSignature) return;

      const track = trackRef.current;
      const firstSet = firstSetRef.current;
      if (!track || !firstSet) return;

      const syncDuration = () => {
        const width = firstSet.offsetWidth;
        if (width <= 0) return;
        // Ignore sub-4px font/emoji jitter so running CSS @keyframes never phase-jump mid-scroll
        if (
          lastMeasuredWidthRef.current > 0 &&
          Math.abs(width - lastMeasuredWidthRef.current) < 4
        ) {
          return;
        }
        lastMeasuredWidthRef.current = width;
        const durationSec = Math.max(12, width / SCROLL_SPEED_PX_PER_SEC);
        track.style.setProperty(
          "--asr-marquee-duration",
          `${durationSec.toFixed(2)}s`,
        );
      };

      syncDuration();

      let resizeObserver: ResizeObserver | null = null;
      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(syncDuration);
        resizeObserver.observe(firstSet);
      }

      let cancelled = false;
      if (typeof document !== "undefined" && document.fonts?.ready) {
        document.fonts.ready.then(() => {
          if (!cancelled) syncDuration();
        });
      }

      return () => {
        cancelled = true;
        resizeObserver?.disconnect();
      };
    }, [entriesSignature, reducedMotion]);

    const shellClass = cn(
      "asr-marquee-region relative z-20 w-full h-11 flex items-center select-none border-y transition-colors duration-300",
      isDark
        ? "bg-[#08080a] border-white/[0.08] text-zinc-100"
        : "bg-white border-black/[0.08] text-zinc-900",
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

    const isOverlayOpen =
      isVideoModalOpen ||
      isSearchOpen ||
      isBlockingSubmitOpen ||
      hasInspectorOverlay;
    const isMarqueePaused =
      isPageHidden || isOffscreen || isTouchPaused || isOverlayOpen;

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
              isDark ? "text-zinc-600" : "text-zinc-300",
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
                    "shrink-0 h-5 px-1.5 inline-flex items-center font-mono tabular-nums text-[10px] font-black leading-none rounded-md border transition-all group-hover/course:brightness-115",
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
                  handlePlayVideo(entry.videoUrl, entry.videoModalTitle);
                }}
                className="group/pill h-11 pl-0.5 pr-1 inline-flex items-center shrink-0 cursor-pointer outline-none"
              >
                <span
                  className={cn(
                    "h-5 px-1.5 inline-flex items-center font-mono tabular-nums text-[10px] font-black leading-none rounded-md border transition-all group-hover/pill:brightness-115 group-active/pill:scale-95 group-focus-visible/pill:ring-2",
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
        onTouchStart={triggerTouchPause}
        onPointerDown={(e) => {
          if (e.pointerType === "touch") triggerTouchPause();
        }}
        className={shellClass}
      >
        <div className="relative z-10 w-full h-full flex items-center overflow-clip ticker-edge-mask">
          {reducedMotion ? (
            <div className="w-full h-full flex items-center overflow-x-auto overflow-y-hidden overscroll-x-contain no-scrollbar touch-pan-x px-6">
              <div className="flex items-center w-max whitespace-nowrap gap-10 sm:gap-14">
                {singleEntries.map((entry) => renderEntry(entry, "rm", false))}
              </div>
            </div>
          ) : (
            <div className="w-full h-full flex items-center overflow-clip touch-pan-y">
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
