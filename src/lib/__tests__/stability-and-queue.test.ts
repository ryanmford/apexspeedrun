import { describe, it, expect, beforeEach } from "vitest";
import {
  Z_LAYERS,
  scrollInstantTo,
  isInAppWebView,
} from "../z-layers";
import { idbGet, idbSet, idbRemove } from "../idb-cache";
import { useAppStore } from "../../store/useAppStore";
import * as asrUtils from "../asr-utils";
import * as videoEmbed from "../video-embed";
import * as courseTiers from "../course-tiers";
import * as ecosystemLinks from "../ecosystem-links";
import {
  buildCourseChallengeUrl,
  computeNextRankUpPlan,
  parseChallengeParams,
} from "../challenge-link";
import {
  computePinnedAthleteCourseRadar,
  MAX_REALISTIC_SESSION_SPEEDUP,
  selectBestOpportunityCourse,
} from "../asr-simulation";
import path from "path";
import type { AddressInfo } from "net";
import type { CourseData, PlayerPerformance, PlayerProfile } from "../../types";
import {
  extractCoordsFromMapsUrl,
  parseAndFormatCoordinates,
} from "../submission-utils";
import * as submitGeo from "../submit-geo";
import { createTokenBucketChecker } from "../../../server/rate-limit";
import { createServerApp } from "../../../server";

const extractZIndex = (cls: string): number => {
  const match = cls.match(/z-\[(\d+)\]/);
  return match ? Number(match[1]) : -1;
};

describe("Z_LAYERS stacking order & cross-browser helpers", () => {
  it("enforces strict stacking hierarchy so modals and confirmations never collide", () => {
    expect(extractZIndex(Z_LAYERS.MAP_CHROME)).toBeLessThan(
      extractZIndex(Z_LAYERS.NAV_DOCK),
    );
    expect(extractZIndex(Z_LAYERS.NAV_DOCK)).toBeLessThan(
      extractZIndex(Z_LAYERS.INSPECTOR_MODAL),
    );
    expect(extractZIndex(Z_LAYERS.INSPECTOR_MODAL)).toBeLessThan(
      extractZIndex(Z_LAYERS.MODAL_SHELL),
    );
    expect(extractZIndex(Z_LAYERS.MODAL_SHELL)).toBeLessThan(
      extractZIndex(Z_LAYERS.GLOBAL_SEARCH),
    );
    expect(extractZIndex(Z_LAYERS.GLOBAL_SEARCH)).toBeLessThan(
      extractZIndex(Z_LAYERS.VIDEO_MODAL),
    );
    expect(extractZIndex(Z_LAYERS.VIDEO_MODAL)).toBeLessThan(
      extractZIndex(Z_LAYERS.CONFIRM_OVERLAY),
    );
    expect(extractZIndex(Z_LAYERS.CONFIRM_OVERLAY)).toBeLessThan(
      extractZIndex(Z_LAYERS.ERROR_BOUNDARY),
    );
  });

  it("scrollInstantTo safely sets scrollTop on element targets without throwing", () => {
    const fakeEl = { scrollTop: 420 } as unknown as HTMLElement;
    scrollInstantTo(fakeEl, 0);
    expect(fakeEl.scrollTop).toBe(0);
    scrollInstantTo(null, 100);
    scrollInstantTo(undefined, 100);
  });

  it("isInAppWebView detects common social/community WebView user agents", () => {
    expect(isInAppWebView("Mozilla/5.0 (iPhone; CPU iPhone OS 17_4) Instagram 320.0")).toBe(true);
    expect(isInAppWebView("Mozilla/5.0 BytedanceWebview TikTok")).toBe(true);
    expect(isInAppWebView("Mozilla/5.0 FBAN/FBIOS; FBAV/450")).toBe(true);
    expect(isInAppWebView("Mozilla/5.0 Skool/2.1")).toBe(true);
    expect(
      isInAppWebView(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
      ),
    ).toBe(false);
  });
});

describe("idb-cache native IndexedDB helper (memory fallback)", () => {
  it("persists, reads, and removes values cleanly when IndexedDB is unavailable", async () => {
    const key = `asr_test_key_${Date.now()}`;
    expect(await idbGet(key)).toBeNull();
    await idbSet(key, { courses: 42, ok: true });
    expect(await idbGet<{ courses: number; ok: boolean }>(key)).toEqual({
      courses: 42,
      ok: true,
    });
    await idbRemove(key);
    expect(await idbGet(key)).toBeNull();
  });
});

describe("useAppStore video clip queue navigation", () => {
  beforeEach(() => {
    useAppStore.getState().closeVideo();
  });

  it("opens a clip queue, steps forward and backward with wrap-around, and clears on close", () => {
    const queue = [
      { url: "https://youtu.be/aaaaaaaaaaa", title: "Run 1" },
      { url: "https://youtu.be/bbbbbbbbbbb", title: "Run 2" },
      { url: "https://youtu.be/ccccccccccc", title: "Run 3" },
    ];

    useAppStore
      .getState()
      .openVideo(queue[1].url, queue[1].title, queue, 1);

    expect(useAppStore.getState().playingVideoUrl).toBe(queue[1].url);
    expect(useAppStore.getState().videoQueueIndex).toBe(1);
    expect(useAppStore.getState().videoQueue).toHaveLength(3);

    useAppStore.getState().stepVideoQueue(1);
    expect(useAppStore.getState().videoQueueIndex).toBe(2);
    expect(useAppStore.getState().playingVideoUrl).toBe(queue[2].url);
    expect(useAppStore.getState().playingVideoTitle).toBe("Run 3");

    // Wrap forward to 0
    useAppStore.getState().stepVideoQueue(1);
    expect(useAppStore.getState().videoQueueIndex).toBe(0);
    expect(useAppStore.getState().playingVideoUrl).toBe(queue[0].url);

    // Wrap backward to 2
    useAppStore.getState().stepVideoQueue(-1);
    expect(useAppStore.getState().videoQueueIndex).toBe(2);
    expect(useAppStore.getState().playingVideoUrl).toBe(queue[2].url);

    useAppStore.getState().closeVideo();
    expect(useAppStore.getState().playingVideoUrl).toBeNull();
    expect(useAppStore.getState().videoQueue).toEqual([]);
    expect(useAppStore.getState().videoQueueIndex).toBe(-1);
  });

  it("auto-matches index from URL when queue is supplied without an explicit index", () => {
    const queue = [
      { url: "https://youtu.be/11111111111", title: "Clip A" },
      { url: "https://youtu.be/22222222222", title: "Clip B" },
    ];
    useAppStore
      .getState()
      .setPlayingVideoUrl(queue[1].url, "Clip B", queue);
    expect(useAppStore.getState().videoQueueIndex).toBe(1);
  });

  it("rejects unsafe video URLs and strips non-http(s) entries from clip queues", () => {
    useAppStore.getState().openVideo("javascript:alert(1)", "Bad");
    expect(useAppStore.getState().playingVideoUrl).toBeNull();

    useAppStore.getState().setPlayingVideoUrl("--", "Placeholder");
    expect(useAppStore.getState().playingVideoUrl).toBeNull();

    useAppStore.getState().openVideo(
      "https://youtu.be/safe1111111",
      "Safe 1",
      [
        { url: "javascript:alert(1)", title: "Unsafe" },
        { url: "https://youtu.be/safe1111111", title: "Safe 1" },
        { url: "--", title: "Dash" },
        { url: "https://youtu.be/safe2222222", title: "Safe 2" },
      ],
    );
    expect(useAppStore.getState().playingVideoUrl).toBe(
      "https://youtu.be/safe1111111",
    );
    expect(useAppStore.getState().videoQueue).toEqual([
      { url: "https://youtu.be/safe1111111", title: "Safe 1" },
      { url: "https://youtu.be/safe2222222", title: "Safe 2" },
    ]);
    expect(useAppStore.getState().videoQueueIndex).toBe(0);

    // Deduplicates repeated URLs while preserving first-seen order
    useAppStore.getState().openVideo(
      "https://youtu.be/safe2222222",
      "Safe 2",
      [
        { url: "https://youtu.be/safe1111111", title: "Safe 1" },
        { url: " https://youtu.be/safe1111111 ", title: "Safe 1 Duplicate" },
        { url: "https://youtu.be/safe2222222", title: "Safe 2" },
      ],
    );
    expect(useAppStore.getState().videoQueue).toEqual([
      { url: "https://youtu.be/safe1111111", title: "Safe 1" },
      { url: "https://youtu.be/safe2222222", title: "Safe 2" },
    ]);
    expect(useAppStore.getState().videoQueueIndex).toBe(1);

    // If all queue items collapse to a single unique URL, disable queue mode
    useAppStore.getState().openVideo(
      "https://youtu.be/safe1111111",
      "Safe 1",
      [
        { url: "https://youtu.be/safe1111111", title: "Safe 1" },
        { url: "https://youtu.be/safe1111111", title: "Safe 1 Copy" },
      ],
    );
    expect(useAppStore.getState().videoQueue).toEqual([]);
    expect(useAppStore.getState().videoQueueIndex).toBe(-1);
  });
});

describe("asr-utils modular re-exports parity", () => {
  it("preserves exact function references for extracted video-embed, course-tiers, and ecosystem-links modules", () => {
    expect(asrUtils.resolveVideoEmbed).toBe(videoEmbed.resolveVideoEmbed);
    expect(asrUtils.isSafeHttpUrl).toBe(videoEmbed.isSafeHttpUrl);
    expect(asrUtils.getCourseRating).toBe(courseTiers.getCourseRating);
    expect(asrUtils.formatCourseDifficulty).toBe(courseTiers.formatCourseDifficulty);
    expect(asrUtils.buildSisterAppUrl).toBe(ecosystemLinks.buildSisterAppUrl);
    expect(asrUtils.forwardStoredUtms).toBe(ecosystemLinks.forwardStoredUtms);
    expect(asrUtils.sanitizeExternalUrl("https://apexspeedrun.com/courses")).toBe(
      "https://apexspeedrun.com/courses",
    );
    expect(asrUtils.sanitizeExternalUrl("javascript:alert(1)")).toBeNull();
  });
});

describe("Challenge a Friend deep links (parseChallengeParams / buildCourseChallengeUrl)", () => {
  it("round-trips valid course challenge URLs with exact 2-decimal times and division", () => {
    const url = buildCourseChallengeUrl("https://apexspeedrun.com", "Tivoli 1", {
      challengerName: "Ben",
      timeSec: 14.2,
      division: "M",
    });
    expect(url).toBe(
      "https://apexspeedrun.com/courses/tivoli-1?challenge=Ben&time=14.20&div=M",
    );

    const parsed = parseChallengeParams(new URL(url).search);
    expect(parsed).toEqual({
      challengerName: "Ben",
      timeSec: 14.2,
      division: "M",
    });
  });

  it("rejects malformed, negative, or missing challenge parameters", () => {
    expect(parseChallengeParams("")).toBeNull();
    expect(parseChallengeParams("?challenge=Ben")).toBeNull();
    expect(parseChallengeParams("?challenge=Ben&time=0")).toBeNull();
    expect(parseChallengeParams("?challenge=Ben&time=-5")).toBeNull();
    expect(parseChallengeParams("?challenge=Ben&time=abc")).toBeNull();
    expect(parseChallengeParams("?challenge=Ben&time=99999")).toBeNull();
  });
});

describe("computeNextRankUpPlan exact seconds-to-shave targeting", () => {
  const pool = [
    { pKey: "A", name: "Alice", currentRank: 1, rating: 98.0 },
    { pKey: "B", name: "Bob", currentRank: 2, rating: 92.5 },
    { pKey: "ME", name: "Me", currentRank: 3, rating: 91.5 },
  ];

  it("computes exact shave time to pass the next rival when gain is within 10%", () => {
    // Gap is 0.50 LQ over 10 courses => need +5.00 course pts (80 -> 85)
    // CR = 10.00s, currentTime = 12.50s (80 LQ), targetTime = 10/0.85 = 11.765s (~5.9% faster)
    const withinCap = computeNextRankUpPlan({
      playerRank: 3,
      playerRating: 92.0,
      currentCourses: 10,
      divisionPool: pool,
      playerKey: "ME",
      boostTarget: {
        courseName: "TIVOLI 1",
        currentTime: 12.5,
        crTime: 10.0,
        currentPts: 80.0,
        lqGainToWr: 2.0,
        timeToShaveForWr: 2.5,
      },
    });
    expect(withinCap).not.toBeNull();
    expect(withinCap!.rivalName).toBe("Bob");
    expect(withinCap!.targetRank).toBe(2);
    expect(withinCap!.clearsRival).toBe(true);
    expect(withinCap!.lqGain).toBeCloseTo(0.5, 2);
    expect(withinCap!.targetTimeSec).toBeCloseTo(11.76, 2);
    expect(withinCap!.shaveSec).toBeCloseTo(0.74, 2);

    // 1.00 LQ gap needs 11.11s (~11.1% cut) -> exceeds 10% cap, falls back to cap10 (11.25s)
    const overCap = computeNextRankUpPlan({
      playerRank: 3,
      playerRating: 91.5,
      currentCourses: 10,
      divisionPool: pool,
      playerKey: "ME",
      boostTarget: {
        courseName: "TIVOLI 1",
        currentTime: 12.5,
        crTime: 10.0,
        currentPts: 80.0,
        lqGainToWr: 2.0,
        timeToShaveForWr: 2.5,
      },
    });
    expect(overCap).not.toBeNull();
    expect(overCap!.clearsRival).toBe(false);
    expect(overCap!.basis).toBe("cap10");
    expect(overCap!.targetTimeSec).toBeCloseTo(11.25, 2);
  });

  it("caps at CR when hitting CR alone does not fully overtake the rival", () => {
    const plan = computeNextRankUpPlan({
      playerRank: 3,
      playerRating: 88.0,
      currentCourses: 10,
      divisionPool: pool,
      playerKey: "ME",
      boostTarget: {
        courseName: "TIVOLI 1",
        currentTime: 11.0,
        crTime: 10.0,
        currentPts: 90.91,
        lqGainToWr: 0.91,
        timeToShaveForWr: 1.0,
      },
    });
    expect(plan).not.toBeNull();
    expect(plan!.clearsRival).toBe(false);
    expect(plan!.basis).toBe("cr");
    expect(plan!.targetTimeSec).toBeCloseTo(10.0, 2);
    expect(plan!.lqGain).toBeCloseTo(0.91, 2);
    expect(plan!.lqNeeded).toBeCloseTo(4.5, 2);
  });

  it("never tells a 50 LQ athlete to hit CR when overtaking a rival requires an unrealistic jump", () => {
    const mkPerf = (
      label: string,
      num: number,
      points: number,
    ): PlayerPerformance => ({
      label,
      num,
      points,
      rank: 10,
      videoUrl: "",
      date: "2026-01-01",
      fireCount: 0,
    });
    const midPool = [
      { pKey: "RIVAL", name: "Rival", currentRank: 49, rating: 55.0 },
      { pKey: "CASUAL", name: "Casual", currentRank: 50, rating: 52.0 },
    ];
    const perfs: PlayerPerformance[] = [
      mkPerf("C1", 25.0, 40.0), // 10.00 CR -> well below avg, first milestone targets avg (~19.23) even though >10% faster
      mkPerf("C2", 21.28, 47.0), // 10.00 CR -> matches avg (~9.6% faster)
      mkPerf("C3", 19.23, 52.0),
      mkPerf("C4", 18.87, 53.0),
      mkPerf("C5", 18.52, 54.0),
      mkPerf("C6", 18.52, 54.0),
      mkPerf("C7", 18.18, 55.0),
      mkPerf("C8", 18.18, 55.0),
      mkPerf("C9", 17.86, 56.0),
      mkPerf("C10", 17.24, 58.0),
    ];
    const boards: Record<string, Record<string, number>> = {};
    for (let i = 1; i <= 10; i++) {
      boards[`C${i}`] = { PRO: 10.0 };
    }
    const player = {
      pKey: "CASUAL",
      name: "Casual",
      gender: "M",
      rating: 52.4,
      courses: 10,
      currentRank: 50,
    } as PlayerProfile;

    const radar = computePinnedAthleteCourseRadar({
      player,
      performances: perfs,
      courseLeaderboards: boards,
    });

    expect(MAX_REALISTIC_SESSION_SPEEDUP).toBeCloseTo(0.1, 4);
    expect(radar.personalCeilingPts).toBeLessThan(60);
    const c1 = radar.boostTargets["C1"];
    const expectedC1AvgTime = 10.0 / (radar.currentAvgLQ / 100);
    expect(c1.realisticBasis).toBe("avg");
    expect(c1.realisticTargetTime).toBeCloseTo(expectedC1AvgTime, 2);
    expect(c1.realisticTargetTime).toBeLessThan(25.0 * (1 - MAX_REALISTIC_SESSION_SPEEDUP));
    expect(c1.realisticLqGain).toBeCloseTo((radar.currentAvgLQ - 40.0) / 10, 2);
    expect(c1.realisticLqGain).toBeLessThan(c1.lqGainToWr);

    const c2 = radar.boostTargets["C2"];
    expect(c2.realisticBasis).toBe("avg");
    expect(c2.realisticTargetTime).toBeCloseTo(10.0 / (radar.currentAvgLQ / 100), 2);

    const plan = computeNextRankUpPlan({
      playerRank: 50,
      playerRating: 52.0,
      currentCourses: radar.currentCourses,
      personalCeilingPts: radar.personalCeilingPts,
      divisionPool: midPool,
      playerKey: "CASUAL",
      boostTarget: c1,
    });
    expect(plan).not.toBeNull();
    expect(plan!.clearsRival).toBe(false);
    expect(plan!.basis).toBe("avg");
    expect(plan!.targetTimeSec).toBeCloseTo(expectedC1AvgTime, 2);
    expect(plan!.lqGain).toBeCloseTo(c1.realisticLqGain, 2);
  });

  it("handles single-course athletes with a realistic 10% speedup target instead of 0 gain", () => {
    const radar = computePinnedAthleteCourseRadar({
      player: { pKey: "NEW", name: "Newbie", gender: "M", rating: 50, courses: 1 } as PlayerProfile,
      performances: [
        {
          label: "C1",
          num: 20.0,
          points: 50.0,
          rank: 2,
          videoUrl: "",
          date: "2026-01-01",
          fireCount: 0,
        },
      ],
      courseLeaderboards: { C1: { PRO: 10.0, NEW: 20.0 } },
    });
    expect(radar.sortedBoostTargets).toHaveLength(1);
    const t = radar.sortedBoostTargets[0];
    expect(t.realisticBasis).toBe("cap10");
    expect(t.realisticTargetTime).toBeCloseTo(18.0, 2);
    expect(t.realisticLqGain).toBeCloseTo(5.56, 2);
  });

  it("returns null for #1 ranked or unranked players", () => {
    expect(
      computeNextRankUpPlan({
        playerRank: 1,
        playerRating: 98.0,
        currentCourses: 10,
        divisionPool: pool,
        playerKey: "A",
        boostTarget: {
          courseName: "TIVOLI 1",
          currentTime: 11.0,
          crTime: 10.0,
          currentPts: 90.91,
          lqGainToWr: 0.91,
          timeToShaveForWr: 1.0,
        },
      }),
    ).toBeNull();
  });
});

describe("selectBestOpportunityCourse location awareness", () => {
  const mkCourse = (
    name: string,
    city: string,
    country: string,
    parsedCoords: [number, number],
  ): CourseData =>
    ({
      name,
      city,
      country,
      parsedCoords,
    }) as CourseData;

  const oahuCourse = mkCourse("HONOLULU WALL", "Honolulu", "USA", [21.3069, -157.8583]);
  const phxCourse = mkCourse("HANCE 1", "Phoenix", "USA", [33.4628, -112.073]);
  const boulderA = mkCourse("BOULDER A", "Boulder", "USA", [40.015, -105.2705]);
  const boulderB = mkCourse("BOULDER B", "Boulder", "USA", [40.02, -105.28]);
  const tokyoCourse = mkCourse("SHIBUYA GAP", "Tokyo", "Japan", [35.6595, 139.7005]);
  const courses = [oahuCourse, phxCourse, boulderA, boulderB, tokyoCourse];
  const courseMap = Object.fromEntries(courses.map((c) => [c.name.toUpperCase(), c]));

  const mkBoost = (courseName: string, realisticLqGain: number) => ({
    courseName,
    courseKey: courseName.toUpperCase(),
    currentTime: 20,
    crTime: 10,
    currentPts: 50,
    targetTimeForAvg: 15,
    timeToShaveForAvg: 5,
    timeToShaveForWr: 10,
    lqGainToAvg: realisticLqGain,
    lqGainToWr: 5,
    realisticTargetTime: 15,
    realisticTargetPts: 66.67,
    realisticShaveSec: 5,
    realisticLqGain,
    realisticBasis: "avg" as const,
  });

  const mkPerf = (label: string): PlayerPerformance =>
    ({
      label,
      num: 15,
      points: 70,
      rank: 2,
      videoUrl: "",
      date: "2026-01-01",
      fireCount: 0,
    }) as PlayerPerformance;

  const sortedBoostTargets = [
    mkBoost("SHIBUYA GAP", 2.5),
    mkBoost("HANCE 1", 1.8),
    mkBoost("BOULDER A", 0.9),
    mkBoost("HONOLULU WALL", 0.4),
  ];
  const boostTargets = Object.fromEntries(sortedBoostTargets.map((b) => [b.courseKey, b]));

  it("prefers a nearby course within 150 km over higher-gain distant courses", () => {
    const res = selectBestOpportunityCourse({
      boostTargets,
      sortedBoostTargets,
      performances: [mkPerf("BOULDER A"), mkPerf("BOULDER B"), mkPerf("HANCE 1")],
      courses,
      courseMap,
      coords: [21.31, -157.86],
    });
    expect(res.source).toBe("nearby");
    expect(res.target?.courseName).toBe("HONOLULU WALL");
    expect(res.distanceKm).toBeLessThan(5);
  });

  it("falls back to most-completed city when no GPS coordinates are available", () => {
    const res = selectBestOpportunityCourse({
      boostTargets,
      sortedBoostTargets,
      performances: [mkPerf("BOULDER A"), mkPerf("BOULDER B"), mkPerf("HANCE 1")],
      courses,
      courseMap,
      coords: null,
    });
    expect(res.source).toBe("home_city");
    expect(res.target?.courseName).toBe("BOULDER A");
    expect(res.regionLabel).toBe("Boulder");
  });

  it("falls back to most-completed country when home city has no boost targets", () => {
    const res = selectBestOpportunityCourse({
      boostTargets: { "SHIBUYA GAP": boostTargets["SHIBUYA GAP"], "HANCE 1": boostTargets["HANCE 1"] },
      sortedBoostTargets: [boostTargets["SHIBUYA GAP"], boostTargets["HANCE 1"]],
      performances: [mkPerf("BOULDER A"), mkPerf("BOULDER B"), mkPerf("SHIBUYA GAP")],
      courses,
      courseMap,
      coords: null,
    });
    expect(res.source).toBe("home_country");
    expect(res.target?.courseName).toBe("HANCE 1");
    expect(res.regionLabel).toBe("USA");
  });

  it("falls back to global top boost when neither GPS nor completed regions match", () => {
    const res = selectBestOpportunityCourse({
      boostTargets,
      sortedBoostTargets,
      performances: [],
      courses,
      courseMap,
      coords: null,
    });
    expect(res.source).toBe("global");
    expect(res.target?.courseName).toBe("SHIBUYA GAP");
    expect(res.regionLabel).toBe("Tokyo");
  });
});

describe("SPEED-150 unified GPS/Maps parser parity, true-LRU rate limiting & cold-boot CSP", () => {
  it("shares a single canonical coordinate & Google Maps URL parser between client and server", () => {
    expect(submitGeo.parseAndFormatCoordinates).toBe(parseAndFormatCoordinates);
    expect(submitGeo.extractCoordsFromMapsUrl).toBe(extractCoordsFromMapsUrl);

    // Rejects Null Island and QuickTime creationdate ocean artifacts
    expect(parseAndFormatCoordinates("0, 0")).toBeNull();
    expect(parseAndFormatCoordinates("0.0000001, -0.0000001")).toBeNull();
    expect(parseAndFormatCoordinates("-12, -25")).toBeNull();
    expect(
      extractCoordsFromMapsUrl("https://www.google.com/maps?q=0,0"),
    ).toBeNull();
    expect(
      extractCoordsFromMapsUrl("https://www.google.com/maps?q=-12,-25"),
    ).toBeNull();

    // Picks the final destination pin (!3d!4d) on multi-pin Google Maps URLs
    const multiPinUrl =
      "https://www.google.com/maps/dir/Boulder/Denver/@39.88,-105.1,10z/data=!4m13!4m12!1m5!1m1!1s0x1!2m2!1d-105.2705!2d40.0150!3d40.0150!4d-105.2705!1m5!1m1!1s0x2!2m2!1d-105.0059!2d39.7441!3d39.744132!4d-105.005912";
    const resolved = extractCoordsFromMapsUrl(multiPinUrl);
    expect(resolved).not.toBeNull();
    expect(resolved!.lat).toBeCloseTo(39.744132, 5);
    expect(resolved!.lng).toBeCloseTo(-105.005912, 5);
  });

  it("promotes active rate-limit keys via true LRU instead of evicting the oldest active client", () => {
    const limiter = createTokenBucketChecker({
      windowMs: 60_000,
      maxRequests: 2,
      maxTrackedKeys: 2,
    });

    // Key A hits limit (2/2)
    expect(limiter.allow("ip-A").allowed).toBe(true);
    expect(limiter.allow("ip-A").allowed).toBe(true);
    expect(limiter.allow("ip-A").allowed).toBe(false);

    // Key B enters (map at capacity: [ip-A, ip-B])
    expect(limiter.allow("ip-B").allowed).toBe(true);

    // Key A makes another blocked attempt -> refreshed as most-recently-used ([ip-B, ip-A])
    expect(limiter.allow("ip-A").allowed).toBe(false);

    // Key C enters -> evicts least-recently-used ip-B, keeping active abuser ip-A rate-limited
    expect(limiter.allow("ip-C").allowed).toBe(true);
    expect(limiter.allow("ip-A").allowed).toBe(false);
  });

  it("primes Content-Security-Policy on cold request #1 and redacts public /api/health degraded reasons", async () => {
    const { app } = createServerApp({
      isProd: true,
      indexHtmlFallbackPath: path.join(process.cwd(), "index.html"),
    });
    const server = await new Promise<import("http").Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    try {
      const port = (server.address() as AddressInfo).port;
      const base = `http://127.0.0.1:${port}`;

      // Cold request #1 to a 301 redirect route already carries Content-Security-Policy
      const redirectRes = await fetch(`${base}/home`, { redirect: "manual" });
      expect(redirectRes.status).toBe(301);
      const csp = redirectRes.headers.get("content-security-policy") || "";
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("script-src 'self'");

      // Unauthenticated /api/health preserves full monitoring schema while redacting lastDegradedReason
      const healthRes = await fetch(`${base}/api/health`);
      expect(healthRes.status).toBe(200);
      const body = (await healthRes.json()) as {
        status: string;
        snapshot: { lastDegradedReason: string | null };
        entityCache: { bytes: number; maxBytes: number };
        ssrHtmlCache: { bytes: number; maxBytes: number };
      };
      expect(body.status).toBe("ok");
      expect(body.snapshot.lastDegradedReason).toBeNull();
      expect(body.entityCache.maxBytes).toBeGreaterThan(0);
      expect(body.ssrHtmlCache.maxBytes).toBeGreaterThan(0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});


