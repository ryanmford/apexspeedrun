import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { THEME } from "../asr-utils";
import { computeStopwatchCourseBenchmark } from "../video-lab-shared";
import { canShareMediaBlob, shareMediaBlob } from "../annotator-export";
import { validatePrerenderSnapshot } from "../asr-snapshot";
import {
  injectMetaTags,
  injectHomeHeroPreload,
  computeTieAwareTeamRanks,
  buildEntityBackdropLookup,
} from "../asr-seo";
import { resolvePageMeta } from "../../meta-injector";
import {
  WORKER_IDLE_TERMINATE_MS,
  STATIC_SNAPSHOT_FRESH_MS,
  LIVE_CSV_COOLDOWN_MS,
} from "../../hooks/useASRData";
import {
  buildProductionCsp,
  injectStaticCspMeta,
  shouldIncludeFrameAncestorsForHost,
} from "../server-utils";
import {
  parseAndFormatCoordinates,
  extractCoordsFromMapsUrl,
  parseMapboxReverseFeatures,
  extractCoursePins,
  findClosestCourseWithinMeters,
  buildPersonSuggestions,
} from "../submit-geo";
import { useDataStore } from "../../store/useDataStore";
import { resolveVideoLabToolFromParams } from "../../components/views/ASRVideoLabView";
import { resolveCoursePioneerVideoRun } from "../../components/inspector/CourseDetails";
import type { ComputedASRState, CourseData, PlayerProfile } from "../../types";

describe("Stopwatch LQ benchmark math & division Course Record resolution", () => {
  const sampleCourse = {
    allTimeMRecord: 10.0,
    mRecord: 10.4,
    allTimeFRecord: 12.5,
    fRecord: 12.8,
  };

  it("clamps predicted LQ to 100.00 and flags NEW CR when a run beats the Course Record", () => {
    const res = computeStopwatchCourseBenchmark(sampleCourse, "M", 9.5);
    expect(res.courseRecordSec).toBe(10.0);
    expect(res.predictedLq).toBe(100);
    expect(res.beatsCr).toBe(true);
    expect(res.crDeltaSec).toBeCloseTo(-0.5, 5);
  });

  it("grades Women's runs against the Women's Course Record rather than Men's CR", () => {
    const crBeaten = computeStopwatchCourseBenchmark(sampleCourse, "F", 12.0);
    expect(crBeaten.courseRecordSec).toBe(12.5);
    expect(crBeaten.predictedLq).toBe(100);
    expect(crBeaten.beatsCr).toBe(true);
    expect(crBeaten.crDeltaSec).toBeCloseTo(-0.5, 5);

    const standardRun = computeStopwatchCourseBenchmark(sampleCourse, "F", 15.625);
    expect(standardRun.courseRecordSec).toBe(12.5);
    expect(standardRun.predictedLq).toBeCloseTo(80.0, 5);
    expect(standardRun.beatsCr).toBe(false);
    expect(standardRun.crDeltaSec).toBeCloseTo(3.125, 5);
  });

  it("awards 100.00 LQ and NEW CR for the inaugural run in an unrun division", () => {
    const unrunWomen = computeStopwatchCourseBenchmark(
      { allTimeMRecord: 11.2, allTimeFRecord: null, fRecord: null },
      "F",
      14.75,
    );
    expect(unrunWomen.courseRecordSec).toBeNull();
    expect(unrunWomen.predictedLq).toBe(100);
    expect(unrunWomen.beatsCr).toBe(true);
    expect(unrunWomen.crDeltaSec).toBeNull();
  });

  it("returns null predictedLq when no course is matched or timer has not stopped", () => {
    expect(computeStopwatchCourseBenchmark(null, "M", 10.5).predictedLq).toBeNull();
    expect(computeStopwatchCourseBenchmark(sampleCourse, "M", null).predictedLq).toBeNull();
  });
});

describe("Native mobile Web Share MP4 helpers", () => {
  const originalNavigator = globalThis.navigator;

  afterEach(() => {
    Object.defineProperty(globalThis, "navigator", {
      value: originalNavigator,
      configurable: true,
      writable: true,
    });
  });

  it("returns false / unsupported when Web Share file sharing is unavailable", async () => {
    Object.defineProperty(globalThis, "navigator", {
      value: {},
      configurable: true,
      writable: true,
    });
    const blob = new Blob(["mp4"], { type: "video/mp4" });
    expect(canShareMediaBlob(blob, "run.mp4")).toBe(false);
    await expect(shareMediaBlob(blob, "run.mp4", "APEX SPEED RUN")).resolves.toBe(
      "unsupported",
    );
  });

  it("invokes navigator.share with MP4 File and handles user AbortError cleanly", async () => {
    const shareMock = vi.fn().mockResolvedValue(undefined);
    const canShareMock = vi.fn().mockReturnValue(true);
    Object.defineProperty(globalThis, "navigator", {
      value: { share: shareMock, canShare: canShareMock },
      configurable: true,
      writable: true,
    });

    const blob = new Blob(["mp4-bytes"], { type: "video/mp4" });
    expect(canShareMediaBlob(blob, "tivoli_run.mp4")).toBe(true);
    await expect(
      shareMediaBlob(blob, "tivoli_run.mp4", "Tivoli"),
    ).resolves.toBe("shared");
    expect(shareMock).toHaveBeenCalledTimes(1);
    expect(shareMock.mock.calls[0]?.[0]?.title).toBe("Tivoli");
    expect(shareMock.mock.calls[0]?.[0]?.files?.[0]?.name).toBe("tivoli_run.mp4");

    shareMock.mockRejectedValueOnce(Object.assign(new Error("aborted"), { name: "AbortError" }));
    await expect(
      shareMediaBlob(blob, "tivoli_run.mp4", "Tivoli"),
    ).resolves.toBe("cancelled");
  });
});

describe("Two-phase useDataStore directory hydration & full-catalog downgrade protection", () => {
  it("preserves primed per-course and per-player detail slices when directory snapshot arrives and blocks full->directory downgrade", () => {
    useDataStore.setState({
      snapshotKind: "none",
      data: [],
      masterCourseList: [],
      atMet: {},
      cMet: {},
      setterMet: {},
      atPerfs: {},
      season26Perfs: {},
      courseRunsHistory: {},
      courseRecords_M_AT: {},
      courseRecords_F_AT: {},
      hydratedPlayers: {},
      hydratedCourses: {},
    });

    // 1. Prime entity detail slices before snapshot-directory.json resolves
    useDataStore.getState().hydrateCourseDetail({
      slug: "tivoli",
      courseName: "TIVOLI",
      course: { name: "Tivoli", city: "Denver", allTimeMRecord: 14.2 } as CourseData,
      recordsM_AT: [
        { pKey: "alice", name: "Alice", time: 14.2, pts: 100, rank: 1 },
      ],
      recordsF_AT: [],
      recordsM_2026: [],
      recordsF_2026: [],
      runsHistory: [],
    });
    useDataStore.getState().hydratePlayerDetail({
      slug: "alice",
      pKey: "alice",
      setter: null,
      player: {
        pKey: "alice",
        name: "Alice",
        gender: "M",
        rating: 99.5,
        runs: 10,
      } as PlayerProfile,
      atPerfs: [
        {
          label: "TIVOLI",
          course: "TIVOLI",
          num: 14.2,
          time: 14.2,
          rank: 1,
          points: 100,
          pts: 100,
          videoUrl: "",
          date: "2026-05-01",
          fireCount: 0,
        },
      ],
      season26Perfs: [],
    });

    // 2. Apply lightweight directory snapshot (which carries empty records/perfs)
    useDataStore.getState().setData({
      snapshotKind: "directory",
      cMet: {
        TIVOLI: { name: "Tivoli" } as CourseData,
        BOULDER: { name: "Boulder" } as CourseData,
      },
      atMet: {
        alice: {
          pKey: "alice",
          name: "Alice",
          gender: "M",
          rating: 99.5,
          runs: 10,
        } as PlayerProfile,
      },
      courseRecords_M_AT: {},
      atPerfs: {},
    });

    const afterDir = useDataStore.getState();
    expect(afterDir.snapshotKind).toBe("directory");
    expect(afterDir.courseRecords_M_AT.TIVOLI).toHaveLength(1);
    expect(afterDir.atPerfs.alice).toHaveLength(1);
    expect(afterDir.cMet.TIVOLI?.city).toBe("Denver");
    expect(afterDir.cMet.BOULDER?.name).toBe("Boulder");

    // 3. Upgrade to full snapshot, then verify a late directory response cannot downgrade it
    useDataStore.getState().setData({
      snapshotKind: "full",
      data: [
        {
          pKey: "alice",
          name: "Alice",
          gender: "M",
          rating: 99.5,
          runs: 10,
        } as PlayerProfile,
      ],
      masterCourseList: [
        { name: "Tivoli" } as CourseData,
        { name: "Boulder" } as CourseData,
      ],
    });
    expect(useDataStore.getState().snapshotKind).toBe("full");

    useDataStore.getState().setData({
      snapshotKind: "directory",
      masterCourseList: [{ name: "Truncated" } as CourseData],
    });
    expect(useDataStore.getState().snapshotKind).toBe("full");
    expect(useDataStore.getState().masterCourseList).toHaveLength(2);
  });
});

describe("ASRVideoLabView URL deep-link tool resolution & prerender prevSnapshot delta guard", () => {
  it("resolves /lab query parameters cleanly across tool aliases and direct ?course= deep links", () => {
    expect(resolveVideoLabToolFromParams(new URLSearchParams())).toBe("hub");
    expect(resolveVideoLabToolFromParams(new URLSearchParams("tool=timer"))).toBe("timer");
    expect(resolveVideoLabToolFromParams(new URLSearchParams("tool=stopwatch"))).toBe("timer");
    expect(resolveVideoLabToolFromParams(new URLSearchParams("tool=compare"))).toBe("compare");
    expect(resolveVideoLabToolFromParams(new URLSearchParams("tool=checkpoints"))).toBe(
      "checkpoints",
    );
    expect(resolveVideoLabToolFromParams(new URLSearchParams("tool=annotator"))).toBe(
      "checkpoints",
    );
    expect(resolveVideoLabToolFromParams(new URLSearchParams("course=tivoli"))).toBe(
      "checkpoints",
    );
  });

  it("rejects >50% entity drops against prevSnapshot even when absolute minimum floors pass", () => {
    const prevSnapshot = {
      data: Array.from({ length: 240 }, (_, i) => ({
        pKey: `p${i}`,
        name: `P${i}`,
        gender: "M" as const,
        rating: 95,
        runs: 10,
      })),
      masterCourseList: Array.from({ length: 220 }, (_, i) => ({
        name: `C${i}`,
      })),
      kpiStats: {
        runs: 2500,
        players: 240,
        courses: 220,
        cities: 60,
        countries: 30,
      },
    };
    const truncatedNext = {
      data: Array.from({ length: 200 }, (_, i) => ({
        pKey: `p${i}`,
        name: `P${i}`,
        gender: "M" as const,
        rating: 95,
        runs: 10,
      })),
      // 80 courses passes the static floor (>= 50) but dropped >50% from 220!
      masterCourseList: Array.from({ length: 80 }, (_, i) => ({
        name: `C${i}`,
      })),
      kpiStats: {
        runs: 2000,
        players: 200,
        courses: 80,
        cities: 35,
        countries: 25,
      },
    };

    expect(validatePrerenderSnapshot(truncatedNext, null).valid).toBe(true);
    const withPrev = validatePrerenderSnapshot(truncatedNext, prevSnapshot);
    expect(withPrev.valid).toBe(false);
    expect(withPrev.reason).toMatch(/Course count dropped sharply/i);
  });
});

describe("Light/dark theme inheritance, portal text contrast & color-scheme guards", () => {
  const repoRoot = path.resolve(__dirname, "../../..");
  const readRepoFile = (relPath: string) =>
    fs.readFileSync(path.join(repoRoot, relPath), "utf8");

  it("defines base color and color-scheme on html/body for both light and dark modes", () => {
    const css = readRepoFile("src/index.css");
    expect(css).toMatch(
      /html,\s*body\s*\{[\s\S]*?background-color:\s*#FAFAFA;[\s\S]*?color:\s*#18181b;[\s\S]*?color-scheme:\s*light;/,
    );
    expect(css).toMatch(
      /html\.dark,\s*html\.dark body\s*\{[\s\S]*?background-color:\s*#030303;[\s\S]*?color:\s*#f4f4f5;[\s\S]*?color-scheme:\s*dark;/,
    );

    const indexHtml = readRepoFile("index.html");
    expect(indexHtml).toContain("document.documentElement.style.colorScheme");
    expect(indexHtml).toContain("document.documentElement.style.color = fg");

    const appTsx = readRepoFile("src/App.tsx");
    expect(appTsx).toContain("document.documentElement.style.colorScheme = theme");
    expect(appTsx).toContain("document.body.style.color = fg");
  });

  it("binds explicit foreground text colors on THEME.BENTO_CARD, body portals, and inspector surfaces", () => {
    expect(THEME.BENTO_CARD("dark")).toContain("text-zinc-100");
    expect(THEME.BENTO_CARD("light")).toContain("text-zinc-900");

    const surfaceFiles = [
      "src/components/common/ASRBaseModal.tsx",
      "src/components/common/ASRBottomSheet.tsx",
      "src/components/common/Skeletons.tsx",
      "src/components/inspector/PlayerDetails.tsx",
      "src/components/inspector/CourseDetails.tsx",
      "src/components/inspector/TeamDetails.tsx",
      "src/components/inspector/RegionDetails.tsx",
      "src/components/inspector/ASRLqOpportunities.tsx",
      "src/components/views/MapCoursesView.tsx",
    ];

    for (const rel of surfaceFiles) {
      const src = readRepoFile(rel);
      expect(src, `${rel} missing dark foreground text-zinc-100`).toContain(
        "text-zinc-100",
      );
      expect(src, `${rel} missing light foreground text-zinc-900`).toContain(
        "text-zinc-900",
      );
    }

    const lqSrc = readRepoFile(
      "src/components/inspector/ASRLqOpportunities.tsx",
    );
    expect(lqSrc).not.toContain("dark:hover:");
  });

  it("switches desktop map cluster tooltip badges and Video Lab native selects safely across light/dark themes", () => {
    const mapSrc = readRepoFile("src/components/ASRMap.tsx");
    expect(mapSrc).toContain("bg-amber-100 text-amber-800 border-amber-300");
    expect(mapSrc).toContain(
      "bg-emerald-100 text-emerald-700 border-emerald-300",
    );

    for (const rel of [
      "src/components/views/ASRVideoLabView.tsx",
      "src/components/views/ASRVideoAnnotator.tsx",
      "src/components/views/video-lab/ASRStopwatchTool.tsx",
      "src/components/views/video-lab/VideoLabExportModal.tsx",
    ]) {
      const src = readRepoFile(rel);
      expect(src, `${rel} missing [color-scheme:dark]`).toContain(
        "[color-scheme:dark]",
      );
    }
  });
});

describe("[SPEED-090] Server hardening, crash-screen contrast, hero preload deduplication, idle worker release, entity OG backdrops & Pioneer 1st Run showcase", () => {
  const repoRoot = path.resolve(__dirname, "../../..");
  const readRepoFile = (relPath: string) =>
    fs.readFileSync(path.join(repoRoot, relPath), "utf8");

  it("enforces workspace hygiene, single-hop trust proxy, canonical-route /api/og.png, and mutually exclusive GlobalErrorBoundary theme classes", () => {
    expect(fs.existsSync(path.join(repoRoot, "bun.lock"))).toBe(false);
    expect(fs.existsSync(path.join(repoRoot, "bun.lockb"))).toBe(false);
    expect(fs.existsSync(path.join(repoRoot, "public", "assets", "aistudio"))).toBe(
      false,
    );

    const serverSrc = readRepoFile("server.ts");
    expect(serverSrc).toContain('app.set("trust proxy", 1)');
    expect(serverSrc).not.toContain('app.set("trust proxy", true)');
    expect(serverSrc).toContain("resolveTrustedRequestOrigin(");
    expect(serverSrc).not.toContain("req.query.title");
    expect(serverSrc).not.toContain("req.query.desc");

    const boundarySrc = readRepoFile(
      "src/components/common/GlobalErrorBoundary.tsx",
    );
    expect(boundarySrc).toContain("bg-zinc-50 text-zinc-900");
    expect(boundarySrc).toContain("bg-black text-zinc-100");
    expect(boundarySrc).not.toContain(
      '"min-h-dvh bg-black text-white flex flex-col items-center justify-center p-6 text-center select-none"',
    );
  });

  it("injects the Home Hero LCP preload tag BEFORE the inline session-rotation script without duplication and sets 30s idle worker release", () => {
    expect(WORKER_IDLE_TERMINATE_MS).toBe(30_000);

    const indexHtml = readRepoFile("index.html");
    const injectedOnce = injectHomeHeroPreload(indexHtml);
    const injectedTwice = injectHomeHeroPreload(injectedOnce);

    const preloadMatches = injectedTwice.match(
      /<link\b[^>]*\bdata-asr-hero-preload="1"[^>]*>/gi,
    );
    expect(preloadMatches).toHaveLength(1);

    const preloadIdx = injectedTwice.indexOf('data-asr-hero-preload="1"');
    const scriptIdx = injectedTwice.indexOf("asr_hero_video_index");
    expect(preloadIdx).toBeGreaterThan(-1);
    expect(scriptIdx).toBeGreaterThan(-1);
    expect(preloadIdx).toBeLessThan(scriptIdx);
  });

  it("decouples pure-entity ogTitle from <title>, computes tie-aware Gym/Team ranks, and resolves O(N) entity Mapbox coordinates", () => {
    const html = injectMetaTags(
      '<!doctype html><html><head><title>OLD</title><meta name="title" content="OLD"><meta property="og:title" content="OLD"><meta name="twitter:title" content="OLD"></head><body></body></html>',
      {
        title: "TIVOLI SPEED RUN",
        ogTitle: "🇺🇸 TIVOLI",
        description: "📍 Denver, CO, USA",
        canonicalUrl: "https://apexspeedrun.com/courses/tivoli",
        ogImageUrl: "https://apexspeedrun.com/og/course-tivoli.png?v=v4",
      },
    );
    expect(html).toContain("<title>TIVOLI SPEED RUN</title>");
    expect(html).toContain('<meta name="title" content="TIVOLI SPEED RUN">');
    expect(html).toContain('<meta property="og:title" content="🇺🇸 TIVOLI">');
    expect(html).toContain('<meta name="twitter:title" content="🇺🇸 TIVOLI">');
    expect(html).toContain('<meta property="og:image:alt" content="🇺🇸 TIVOLI">');

    expect(
      computeTieAwareTeamRanks([
        { pts: 410.25 },
        { pts: 355.5 },
        { pts: 355.5 },
        { pts: 290.0 },
      ]),
    ).toEqual([1, 2, 2, 4]);

    const denverCoords: [number, number] = [39.7452, -105.0059];
    const boulderCoords: [number, number] = [40.015, -105.2705];
    const stockholmCoords: [number, number] = [59.3293, 18.0686];

    const state: Partial<ComputedASRState> = {
      data: [
        {
          pKey: "benmelick",
          name: "Ben Melick",
          gender: "M",
          rating: 99.4,
          runs: 30,
          countryName: "USA",
        } as PlayerProfile,
      ],
      atMet: {
        benmelick: {
          pKey: "benmelick",
          name: "Ben Melick",
          gender: "M",
          rating: 99.4,
          runs: 30,
          countryName: "USA",
        } as PlayerProfile,
      },
      playerLB_AT: {
        M: {
          benmelick: { rank: 1 } as unknown as PlayerProfile,
        },
        F: {},
      },
      masterCourseList: [
        {
          name: "TIVOLI",
          city: "Denver",
          stateProv: "CO",
          country: "USA",
          flag: "🇺🇸",
          parsedCoords: denverCoords,
          totalAllTimeRuns: 85,
          leadSetters: ["Ryan Ford"],
        },
        {
          name: "IRON WORKS",
          city: "Boulder",
          stateProv: "CO",
          country: "USA",
          flag: "🇺🇸",
          parsedCoords: boulderCoords,
          totalAllTimeRuns: 24,
          leadSetters: ["Ben Melick"],
        },
        {
          name: "C4C",
          city: "Stockholm",
          country: "Sweden",
          flag: "🇸🇪",
          parsedCoords: stockholmCoords,
          totalAllTimeRuns: 40,
          leadSetters: ["Olof Wood"],
        },
      ],
      cMet: {
        TIVOLI: {
          name: "TIVOLI",
          city: "Denver",
          stateProv: "CO",
          country: "USA",
          flag: "🇺🇸",
          parsedCoords: denverCoords,
          totalAllTimeRuns: 85,
          leadSetters: ["Ryan Ford"],
        },
        "IRON WORKS": {
          name: "IRON WORKS",
          city: "Boulder",
          stateProv: "CO",
          country: "USA",
          flag: "🇺🇸",
          parsedCoords: boulderCoords,
          totalAllTimeRuns: 24,
          leadSetters: ["Ben Melick"],
        },
        C4C: {
          name: "C4C",
          city: "Stockholm",
          country: "Sweden",
          flag: "🇸🇪",
          parsedCoords: stockholmCoords,
          totalAllTimeRuns: 40,
          leadSetters: ["Olof Wood"],
        },
      },
      lbAT: {
        M: {
          TIVOLI: { benmelick: 13.85 },
          "IRON WORKS": { benmelick: 11.4 },
        },
        F: {},
      },
      settersWithImpact: [
        { name: "Ryan Ford", sets: 14, impact: 310, leads: 12, assists: 2 },
      ],
      teamsAggregated: {
        gyms: {
          allTime: [
            {
              name: "Apex Denver",
              flag: "🇺🇸",
              pts: 500,
              playersCount: 12,
              runsCount: 140,
              players: [],
              bestPlayers: [
                {
                  pKey: "benmelick",
                  name: "Ben Melick",
                  gender: "M",
                  rating: 99.4,
                  runs: 30,
                } as PlayerProfile,
              ],
            },
            {
              name: "Apex Boulder",
              flag: "🇺🇸",
              pts: 500,
              playersCount: 9,
              runsCount: 95,
              players: [],
              bestPlayers: [],
              location: "Boulder",
            },
          ],
          season26: [],
        },
        teams: { allTime: [], season26: [] },
      },
    };

    const lookup = buildEntityBackdropLookup(state);
    // Player selects highest-traffic completed course (Tivoli 85 runs > Iron Works 24 runs)
    expect(lookup.getPlayerCoords("benmelick")).toEqual(denverCoords);
    expect(lookup.getSetterCoords("Ryan Ford")).toEqual(denverCoords);
    expect(lookup.getSetterCoords("Olof Wood")).toEqual(stockholmCoords);
    expect(lookup.getCountryCoords("United States")).toEqual(denverCoords);
    expect(lookup.getCountryCoords("Boulder")).toEqual(boulderCoords);

    const setterMeta = resolvePageMeta(
      state as ComputedASRState,
      "/setters/ryan-ford",
      new URLSearchParams(),
    );
    expect(setterMeta.ogTitle).toBe("RYAN FORD");
    expect(setterMeta.ogEyebrow).toBe("COURSE SETTER");
    expect(setterMeta.ogMapCoords).toEqual(denverCoords);

    const tiedGymMeta = resolvePageMeta(
      state as ComputedASRState,
      "/gyms/apex-boulder",
      new URLSearchParams(),
    );
    expect(tiedGymMeta.ogTitle).toBe("🇺🇸 APEX BOULDER");
    expect(tiedGymMeta.ogEyebrow).toBe("GYM STANDINGS");
    expect(tiedGymMeta.ogStats).toEqual([
      { value: "500.00", label: "SCORE" },
      { value: "#1", label: "RANK" },
    ]);
    expect(tiedGymMeta.ogMapCoords).toEqual(boulderCoords);

    const regionMeta = resolvePageMeta(
      state as ComputedASRState,
      "/regions/sweden",
      new URLSearchParams(),
    );
    expect(regionMeta.title).toBe("SWEDEN — APEX SPEED RUN");
    expect(regionMeta.ogTitle).toBe("🇸🇪 SWEDEN");
    expect(regionMeta.ogEyebrow).toBe("REGION");
    expect(regionMeta.ogMapCoords).toEqual(stockholmCoords);
  });

  it("resolves Pioneer 1st Run vs 1st Video accurately with same-day feedOrder tie-breaking", () => {
    const cleanFirst = resolveCoursePioneerVideoRun(
      [
        {
          pKey: "later",
          athlete: "Later Fast Runner",
          time: 12.1,
          date: "2025-07-10",
          videoUrl: "https://youtu.be/laterFast123",
          feedOrder: 2,
        },
        {
          pKey: "sameDaySecond",
          athlete: "Same Day Second",
          time: 15.2,
          date: "2024-06-01",
          videoUrl: "https://youtu.be/secondRun456",
          feedOrder: 10,
        },
        {
          pKey: "pioneer",
          athlete: "True Pioneer",
          time: 16.45,
          date: "2024-06-01",
          videoUrl: "https://youtu.be/pioneerRun789",
          feedOrder: 25, // larger feedOrder = further down newest-first LIVE sheet = earlier run
        },
      ],
      { pioneer: { name: "Ryan Ford" } },
    );
    expect(cleanFirst).toMatchObject({
      athleteName: "Ryan Ford",
      timeSec: 16.45,
      videoUrl: "https://youtu.be/pioneerRun789",
      dateStr: "2024-06-01",
      isTrueFirstRun: true,
      kindLabel: "1st Run",
    });

    // When an older undated legacy run exists, downgrade label to "1st Video" so we never overclaim "1st Run"
    const withLegacyUndated = resolveCoursePioneerVideoRun([
      {
        pKey: "legacy",
        athlete: "Legacy Undated",
        time: 18.0,
        date: null,
        videoUrl: "",
      },
      {
        pKey: "dated",
        athlete: "First Filmed",
        time: 15.5,
        date: "2025-04-12",
        videoUrl: "https://youtu.be/firstFilmed11",
      },
    ]);
    expect(withLegacyUndated?.isTrueFirstRun).toBe(false);
    expect(withLegacyUndated?.kindLabel).toBe("1st Video");
  });
});

describe("[SPEED-091] Cross-ecosystem audit parity: frame-ancestors HTTP CSP, 5m live sync, weekly chart blue theme & inline readout, split CI OG caches, CoursePinPicker + PersonAutocompleteInput, and Frame-0 hero posters", () => {
  const repoRoot = path.resolve(__dirname, "../../..");
  const readRepoFile = (relPath: string) =>
    fs.readFileSync(path.join(repoRoot, relPath), "utf8");

  it("emits frame-ancestors 'self' only on production custom-domain HTTP headers and never inside <meta> CSP or preview iframe hosts", () => {
    expect(shouldIncludeFrameAncestorsForHost("apexspeedrun.com")).toBe(true);
    expect(shouldIncludeFrameAncestorsForHost("www.apexspeedrun.com")).toBe(true);
    expect(shouldIncludeFrameAncestorsForHost("localhost:3000")).toBe(false);
    expect(shouldIncludeFrameAncestorsForHost("127.0.0.1:3000")).toBe(false);
    expect(shouldIncludeFrameAncestorsForHost("ais-dev-demo.us-west2.run.app")).toBe(false);
    expect(shouldIncludeFrameAncestorsForHost("preview.googleusercontent.com")).toBe(false);
    expect(shouldIncludeFrameAncestorsForHost("foo.aistudio.google.com")).toBe(false);
    expect(shouldIncludeFrameAncestorsForHost("")).toBe(true);

    const lockedHeaderCsp = buildProductionCsp(["'sha256-abc='"], {
      includeFrameAncestors: true,
    });
    const previewHeaderCsp = buildProductionCsp(["'sha256-abc='"], {
      includeFrameAncestors: false,
    });
    expect(lockedHeaderCsp).toContain("frame-ancestors 'self'");
    expect(previewHeaderCsp).not.toContain("frame-ancestors");

    const staticHtml = injectStaticCspMeta(
      "<!doctype html><html><head><meta charset=\"UTF-8\" /><script>window.__x=1;</script></head><body></body></html>",
      { includeFrameAncestors: true },
    );
    expect(staticHtml).toContain('http-equiv="Content-Security-Policy"');
    expect(staticHtml).not.toContain("frame-ancestors");
  });

  it("aligns static snapshot freshness and live CSV delta cooldown to 5 minutes", () => {
    expect(STATIC_SNAPSHOT_FRESH_MS).toBe(5 * 60 * 1000);
    expect(LIVE_CSV_COOLDOWN_MS).toBe(5 * 60 * 1000);
  });

  it("uses true blue Tailwind tokens in ASRWeeklyActivityChart and zero-shift inline h-5 header readout", () => {
    const chartSrc = readRepoFile(
      "src/components/inspector/ASRWeeklyActivityChart.tsx",
    );
    const blueBranchMatch = chartSrc.match(/blue:\s*\{[\s\S]*?\}/);
    expect(blueBranchMatch).not.toBeNull();
    expect(blueBranchMatch![0]).toContain("bg-blue-500");
    expect(blueBranchMatch![0]).toContain("text-blue-500");
    expect(blueBranchMatch![0]).toContain("ring-blue-500");
    expect(blueBranchMatch![0]).not.toContain("orange");
    expect(chartSrc).not.toContain("getBoundingClientRect");
    expect(chartSrc).toContain("pinnedIdx");
  });

  it("gates deploy.yml with fail-fast typecheck/lint/test and splits OG cache keys with per-bucket .dirty markers", () => {
    const deployYml = readRepoFile(".github/workflows/deploy.yml");
    const qualityIdx = deployYml.indexOf("npm run typecheck");
    const buildIdx = deployYml.indexOf("npm run build");
    expect(qualityIdx).toBeGreaterThan(-1);
    expect(buildIdx).toBeGreaterThan(-1);
    expect(qualityIdx).toBeLessThan(buildIdx);
    expect(deployYml).toContain("asr-og-backdrops-");
    expect(deployYml).toContain("asr-og-flags-");
    expect(deployYml).toContain("asr-og-rendered-");

    const prerenderSrc = readRepoFile("scripts/prerender.ts");
    expect(prerenderSrc).toContain("og-backdrops.dirty");
    expect(prerenderSrc).toContain("og-flags.dirty");
    expect(prerenderSrc).toContain("og-rendered.dirty");
  });

  it("parses coordinates, Google Maps URLs, reverse-geocode hierarchies, 25m course duplicates, and canonical athlete/setter autocomplete suggestions cleanly", () => {
    expect(parseAndFormatCoordinates("39.7452, -105.0059")).toEqual({
      lat: 39.7452,
      lng: -105.0059,
      formatted: "39.745200, -105.005900",
    });
    expect(parseAndFormatCoordinates("95.0, -105.0")).toBeNull();

    // Prefers !3d!4d pin over @lat,lng viewport center
    const gmaps = extractCoordsFromMapsUrl(
      "https://www.google.com/maps/place/Tivoli/@39.740000,-105.010000,17z/data=!4m5!3m4!1s0x0:0x0!8m2!3d39.745218!4d-105.005891",
    );
    expect(gmaps?.formatted).toBe("39.745218, -105.005891");

    const qUrl = extractCoordsFromMapsUrl(
      "https://maps.google.com/?q=40.015,-105.2705",
    );
    expect(qUrl?.formatted).toBe("40.015000, -105.270500");

    const rev = parseMapboxReverseFeatures([
      {
        place_type: ["locality"],
        text: "LoDo",
        context: [
          { id: "place.1", text: "Denver" },
          { id: "region.1", text: "Colorado" },
          { id: "country.1", text: "United States" },
        ],
      },
    ]);
    expect(rev).toEqual({
      city: "Denver",
      state: "Colorado",
      country: "USA",
      formatted: "Denver, Colorado, USA",
    });

    const pins = extractCoursePins([
      {
        name: "TIVOLI",
        parsedCoords: [39.7452, -105.0059],
        length: "62m",
      } as CourseData,
    ]);
    expect(pins).toHaveLength(1);
    const dup = findClosestCourseWithinMeters(39.74525, -105.0059, pins, 25);
    expect(dup?.name).toBe("TIVOLI");
    expect(dup?.meters).toBeLessThanOrEqual(25);
    expect(
      findClosestCourseWithinMeters(39.747, -105.0059, pins, 25),
    ).toBeNull();

    const suggestions = buildPersonSuggestions(
      {
        taylor: {
          pKey: "taylor",
          name: "Taylor Carpenter",
          gender: "F",
          runs: 18,
          townFlag: "🇺🇸",
          countryName: "USA",
        } as PlayerProfile,
      },
      {
        ryan: {
          name: "Ryan Ford",
          sets: 14,
          leads: 12,
          assists: 2,
          impact: 310,
          townFlag: "🇺🇸",
          countryName: "USA",
        },
      },
      "course",
    );
    expect(suggestions.map((s) => s.name)).toEqual(
      expect.arrayContaining(["Taylor Carpenter", "Ryan Ford"]),
    );
    expect(
      suggestions.find((s) => s.name === "Taylor Carpenter")?.gender,
    ).toBe("F");

    // Verify modular in-app submission architecture (SPEED-091 + SPEED-097)
    const submitSrc = [
      readRepoFile("src/components/common/ASRSubmitModal.tsx"),
      readRepoFile("src/components/common/submit/SubmitRunForm.tsx"),
      readRepoFile("src/components/common/submit/SubmitCourseForm.tsx"),
    ].join("\n");
    expect(submitSrc).toContain("CoursePinPicker");
    expect(submitSrc).toContain("PersonAutocompleteInput");
    expect(submitSrc).toContain("VideoProofField");
    expect(submitSrc).toContain("/api/submit/run");
    expect(submitSrc).toContain("/api/submit/course");
  });

  it("synchronizes ?v=2 Frame-0 hero poster URLs across HomeHero, index.html, and injectHomeHeroPreload", () => {
    const heroSrc = readRepoFile("src/components/views/home/HomeHero.tsx");
    const indexHtml = readRepoFile("index.html");
    expect(heroSrc).toContain("posterSrc: `/posters/${slug}.webp?v=2`");
    expect(indexHtml).toContain("'.webp?v=2'");
    expect(injectHomeHeroPreload(indexHtml)).toContain(
      'href="/posters/ben-tivoli.webp?v=2"',
    );
    for (const slug of [
      "ben-tivoli",
      "joey-harbourfront1",
      "leon-iron-works",
      "olof-c4c",
      "taylor-navfac",
      "lab-checkpoints",
    ]) {
      const p = path.join(repoRoot, "public", "posters", `${slug}.webp`);
      expect(fs.existsSync(p)).toBe(true);
      expect(fs.statSync(p).size).toBeGreaterThan(10_000);
    }
  });
});



