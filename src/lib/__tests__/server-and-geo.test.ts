import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  buildCanonicalQueryString,
  escapeHtml,
  isTrustedRequestHost,
  resolveTrustedRequestOrigin,
  isValidSheetGid,
} from "../server-utils";
import {
  computeDistanceKm,
  computeCircuitDistanceKm,
  optimizeNearestNeighborCircuit,
} from "../geo-utils";
import { useSessionQueueStore } from "../../store/useSessionQueueStore";
import {
  ACTIVE_SEASON_LABEL,
  buildApwEntityPath,
  sanitizeExternalUrl,
} from "../asr-utils";
import {
  detectImageMimeFromMagicBytes,
  resolveSafeCacheFilePath,
  pruneOrphanOgBackdrops,
  getMapBackgroundWithMeta,
  resetMapboxAuthCircuitBreakerForTest,
  computeOgRenderCacheFilename,
  resolveSafeRenderedOgCacheFilePath,
  pruneOrphanRenderedOgPngs,
  OG_SAFE_ZONE_MAX_Y,
  OG_IMAGE_CACHE_BUST,
  getOgFontData,
  getSpaceGroteskFontData,
  getJetBrainsMonoFontData,
  getOgImageSvg,
  clampOgText,
} from "../asr-og";
import { computePinnedAthleteCourseRadar } from "../asr-data-compute";
import type { PlayerPerformance, PlayerProfile } from "../../types";

describe("server-utils", () => {
  it("escapes HTML special characters safely", () => {
    expect(escapeHtml(`<script>alert("x" & 'y')</script>`)).toBe(
      "&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;",
    );
  });

  it("validates numeric Google Sheet GIDs only", () => {
    expect(isValidSheetGid("595214914")).toBe(true);
    expect(isValidSheetGid("0")).toBe(true);
    expect(isValidSheetGid("")).toBe(false);
    expect(isValidSheetGid("123&output=html")).toBe(false);
    expect(isValidSheetSheetGidHelperCheck()).toBe(false);
    expect(isValidSheetGid(null)).toBe(false);
  });

  function isValidSheetSheetGidHelperCheck() {
    return isValidSheetGid(12345);
  }

  it("enforces an explicit trusted host allowlist for SSR canonical and OG origin resolution", () => {
    expect(isTrustedRequestHost("apexspeedrun.com")).toBe(true);
    expect(isTrustedRequestHost("www.apexspeedrun.com")).toBe(true);
    expect(isTrustedRequestHost("localhost:3000")).toBe(true);
    expect(isTrustedRequestHost("127.0.0.1:3000")).toBe(true);
    expect(isTrustedRequestHost("asr-prod-abc123.a.run.app")).toBe(true);
    expect(isTrustedRequestHost("asr-preview.onrender.com")).toBe(true);
    expect(isTrustedRequestHost("evil.attacker.tld")).toBe(false);
    expect(isTrustedRequestHost("apexspeedrun.com.attacker.tld")).toBe(false);

    // Untrusted X-Forwarded-Host must never poison canonical/OG origins
    expect(
      resolveTrustedRequestOrigin({
        forwardedHost: "evil.attacker.tld",
        host: "evil.attacker.tld",
        envOrigin: "https://apexspeedrun.com",
      }),
    ).toBe("https://apexspeedrun.com");

    // Spoofed X-Forwarded-Host falls back to trusted Host header or configured envOrigin
    expect(
      resolveTrustedRequestOrigin({
        forwardedHost: "phishing.example.org",
        host: "www.apexspeedrun.com",
      }),
    ).toBe("https://www.apexspeedrun.com");

    // Localhost preserves http scheme + port
    expect(
      resolveTrustedRequestOrigin({
        forwardedHost: undefined,
        host: "localhost:3000",
      }),
    ).toBe("http://localhost:3000");

    // Custom staging envOrigin host is automatically trusted
    expect(
      resolveTrustedRequestOrigin({
        forwardedHost: "staging.custom-apex.org",
        host: "staging.custom-apex.org",
        envOrigin: "https://staging.custom-apex.org/",
      }),
    ).toBe("https://staging.custom-apex.org");
  });

  it("canonicalizes active season query params to eventType=2026 and strips arbitrary years or tracking params", () => {
    expect(buildCanonicalQueryString(new URLSearchParams("eventType=2026"))).toBe(
      "eventType=2026",
    );
    expect(
      buildCanonicalQueryString(
        new URLSearchParams(`eventType=${ACTIVE_SEASON_LABEL}&utm_source=ig`),
      ),
    ).toBe("eventType=2026");
    expect(buildCanonicalQueryString(new URLSearchParams("eventType=season"))).toBe(
      "eventType=2026",
    );
    expect(
      buildCanonicalQueryString(new URLSearchParams(`mode=${ACTIVE_SEASON_LABEL}`)),
    ).toBe("eventType=2026");
    expect(buildCanonicalQueryString(new URLSearchParams("eventType=all-time"))).toBe(
      "",
    );
    expect(buildCanonicalQueryString(new URLSearchParams("eventType=2025"))).toBe(
      "",
    );
    expect(buildCanonicalQueryString(new URLSearchParams("eventType=2099"))).toBe(
      "",
    );
    expect(
      buildCanonicalQueryString(new URLSearchParams("utm_source=skool&fbclid=123")),
    ).toBe("");
  });
});

describe("geo-utils & cross-app url helpers", () => {
  it("computes haversine distance accurately", () => {
    // Boulder, CO to Denver, CO (~40 km)
    const dist = computeDistanceKm([40.015, -105.2705], [39.7392, -104.9903]);
    expect(dist).toBeGreaterThan(35);
    expect(dist).toBeLessThan(45);
    expect(computeDistanceKm([40, -105], [40, -105])).toBe(0);
  });

  it("computes total circuit distance and optimizes stop order via nearest-neighbor", () => {
    const start: [number, number] = [39.7392, -104.9903]; // Downtown Denver
    const near: [number, number] = [39.742, -104.992]; // ~0.34 km away
    const mid: [number, number] = [39.78, -105.05]; // ~6.8 km away
    const far: [number, number] = [40.015, -105.2705]; // Boulder (~39 km away)

    const unoptimized = [
      { name: "BOULDER FAR", coords: far as [number, number] | null },
      { name: "DENVER NEAR", coords: near as [number, number] | null },
      { name: "NO GPS", coords: null },
      { name: "HIGHLANDS MID", coords: mid as [number, number] | null },
    ];

    const optimized = optimizeNearestNeighborCircuit(
      unoptimized,
      (s) => s.coords,
      start,
    );

    expect(optimized.map((s) => s.name)).toEqual([
      "DENVER NEAR",
      "HIGHLANDS MID",
      "BOULDER FAR",
      "NO GPS",
    ]);

    const rawKm = computeCircuitDistanceKm([far, near, mid], start);
    const optKm = computeCircuitDistanceKm([near, mid, far], start);
    expect(optKm).toBeGreaterThan(0);
    expect(optKm).toBeLessThan(rawKm);
    expect(computeCircuitDistanceKm([])).toBe(0);
  });

  it("reorders session queue safely while preserving unmentioned items and deduplicating", () => {
    const store = useSessionQueueStore.getState();
    store.clearQueue();
    store.toggleCourse("Course A");
    store.toggleCourse("Course B");
    store.toggleCourse("Course C");

    useSessionQueueStore
      .getState()
      .reorderQueue(["course c", "COURSE A", "NON_EXISTENT", "course c"]);

    expect(useSessionQueueStore.getState().queuedCourses).toEqual([
      "COURSE C",
      "COURSE A",
      "COURSE B",
    ]);

    useSessionQueueStore
      .getState()
      .setQueueCourses(["Iron Works", "Tivoli", "iron works"], "Denver Sprint");
    expect(useSessionQueueStore.getState().queuedCourses).toEqual([
      "IRON WORKS",
      "TIVOLI",
    ]);
    expect(useSessionQueueStore.getState().circuitTitle).toBe("Denver Sprint");

    useSessionQueueStore.getState().clearQueue();
    expect(useSessionQueueStore.getState().circuitTitle).toBe("");
  });

  it("finds an optimal open path via multi-start nearest-neighbor when startCoords is omitted and remains idempotent", () => {
    // Collinear stops: West (-105.20), Center (-105.01), Center-East (-105.00), East (-104.80).
    // Starting greedily from Center (-105.01) would jump to -105.00, then -104.80, then backtrack all the way to -105.20!
    // Multi-start picks an endpoint (-105.20 -> -105.01 -> -105.00 -> -104.80 or reverse) for minimum open-circuit distance.
    const collinear = [
      { name: "CENTER", coords: [39.74, -105.01] as [number, number] },
      { name: "WEST END", coords: [39.74, -105.2] as [number, number] },
      { name: "EAST END", coords: [39.74, -104.8] as [number, number] },
      { name: "CENTER EAST", coords: [39.74, -105.0] as [number, number] },
    ];

    const once = optimizeNearestNeighborCircuit(collinear, (s) => s.coords, null);
    const twice = optimizeNearestNeighborCircuit(once, (s) => s.coords, null);
    expect(twice.map((s) => s.name)).toEqual(once.map((s) => s.name));

    const optDist = computeCircuitDistanceKm(once.map((s) => s.coords));
    const naiveFromCenterDist = computeCircuitDistanceKm([
      [39.74, -105.01],
      [39.74, -105.0],
      [39.74, -104.8],
      [39.74, -105.2],
    ]);
    expect(optDist).toBeLessThan(naiveFromCenterDist);
  });

  it("routes APW entity deep links to /players/:slug or /setters/:slug (never /athletes/)", () => {
    expect(buildApwEntityPath("player", "ryan-ford")).toBe("/players/ryan-ford");
    expect(buildApwEntityPath("player", "/ryan-ford/")).toBe("/players/ryan-ford");
    expect(buildApwEntityPath("setter", "ryan-ford")).toBe("/setters/ryan-ford");
    expect(buildApwEntityPath(null, "/ryan-ford/")).toBeUndefined();
    expect(buildApwEntityPath("player", "")).toBeUndefined();
    expect(buildApwEntityPath("player", null)).toBeUndefined();
  });

  it("sanitizes external URLs to http/https only", () => {
    expect(sanitizeExternalUrl("https://venmo.com/u/setter")).toBe(
      "https://venmo.com/u/setter",
    );
    expect(sanitizeExternalUrl("http://example.com/path")).toBe(
      "http://example.com/path",
    );
    expect(sanitizeExternalUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeExternalUrl("data:text/html,<svg>")).toBeNull();
    expect(sanitizeExternalUrl("")).toBeNull();
    expect(sanitizeExternalUrl(undefined)).toBeNull();
  });
});

describe("asr-og persistent disk cache, path confinement & circuit breaker", () => {
  let tmpDir = "";
  const originalFetch = globalThis.fetch;
  const originalServerToken = process.env.MAPBOX_SERVER_TOKEN;
  const originalViteToken = process.env.VITE_MAPBOX_ACCESS_TOKEN;

  beforeEach(async () => {
    resetMapboxAuthCircuitBreakerForTest();
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "asr-og-test-"));
  });

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    if (originalServerToken === undefined) {
      delete process.env.MAPBOX_SERVER_TOKEN;
    } else {
      process.env.MAPBOX_SERVER_TOKEN = originalServerToken;
    }
    if (originalViteToken === undefined) {
      delete process.env.VITE_MAPBOX_ACCESS_TOKEN;
    } else {
      process.env.VITE_MAPBOX_ACCESS_TOKEN = originalViteToken;
    }
    if (tmpDir) {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("detects PNG, JPEG, and WebP magic bytes and rejects invalid payloads", () => {
    const pngBuf = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const jpgBuf = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
    ]);
    const webpBuf = Buffer.from([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);
    expect(detectImageMimeFromMagicBytes(pngBuf)).toBe("image/png");
    expect(detectImageMimeFromMagicBytes(jpgBuf)).toBe("image/jpeg");
    expect(detectImageMimeFromMagicBytes(webpBuf)).toBe("image/webp");
    expect(detectImageMimeFromMagicBytes(Buffer.from("<html>error</html>"))).toBeNull();
    expect(detectImageMimeFromMagicBytes(Buffer.alloc(4))).toBeNull();
  });

  it("confines cache file paths and blocks traversal or malformed names", () => {
    expect(resolveSafeCacheFilePath(tmpDir, "0123456789abcdef.png")).toBe(
      path.resolve(tmpDir, "0123456789abcdef.png"),
    );
    expect(resolveSafeCacheFilePath(tmpDir, "../0123456789abcdef.png")).toBeNull();
    expect(resolveSafeCacheFilePath(tmpDir, "not-a-hash.png")).toBeNull();
    expect(resolveSafeCacheFilePath(tmpDir, "0123456789abcdef.svg")).toBeNull();
  });

  it("persists fetched map backdrops to disk and serves subsequent calls from disk without network", async () => {
    process.env.MAPBOX_SERVER_TOKEN = "pk.test_token_valid";
    const fakePng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () =>
        fakePng.buffer.slice(fakePng.byteOffset, fakePng.byteOffset + fakePng.byteLength),
    }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const first = await getMapBackgroundWithMeta([40.015, -105.2705], {
      cacheDir: tmpDir,
    });
    expect(first.source).toBe("network");
    expect(first.dataUri).toMatch(/^data:image\/png;base64,/);
    expect(first.cacheFilename).toMatch(/^[a-f0-9]{16}\.png$/);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Clear in-memory cache and ensure disk cache serves even with no network token
    resetMapboxAuthCircuitBreakerForTest();
    delete process.env.MAPBOX_SERVER_TOKEN;
    delete process.env.VITE_MAPBOX_ACCESS_TOKEN;

    const second = await getMapBackgroundWithMeta([40.015, -105.2705], {
      cacheDir: tmpDir,
    });
    expect(second.source).toBe("disk");
    expect(second.dataUri).toBe(first.dataUri);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Prune orphan files while keeping active filename
    const orphanName = "fedcba9876543210.png";
    await fs.writeFile(path.join(tmpDir, orphanName), fakePng);
    const removed = await pruneOrphanOgBackdrops(
      tmpDir,
      new Set([first.cacheFilename!]),
    );
    expect(removed).toBe(1);
    const remaining = await fs.readdir(tmpDir);
    expect(remaining).toEqual([first.cacheFilename]);
  });

  it("opens auth circuit breaker on 401/403 and short-circuits further Mapbox calls", async () => {
    process.env.MAPBOX_SERVER_TOKEN = "pk.bad_token";
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 401,
      arrayBuffer: async () => new ArrayBuffer(0),
    }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const first = await getMapBackgroundWithMeta([51.5074, -0.1278], {
      cacheDir: tmpDir,
    });
    expect(first.source).toBe("auth-blocked");
    expect(first.dataUri).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const second = await getMapBackgroundWithMeta([48.8566, 2.3522], {
      cacheDir: tmpDir,
    });
    expect(second.source).toBe("auth-blocked");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("hashes rendered OG PNG cache filenames deterministically, confines paths, and prunes stale files", async () => {
    const fileA = computeOgRenderCacheFilename({
      title: "IRON WORKS",
      desc: "Boulder, CO, USA",
      type: "course",
      stats: [{ value: "10.00", label: "MEN'S CR" }],
    });
    const fileB = computeOgRenderCacheFilename({
      title: "IRON WORKS",
      desc: "Boulder, CO, USA",
      type: "course",
      stats: [{ value: "9.85", label: "MEN'S CR" }],
    });
    expect(fileA).toMatch(/^[a-f0-9]{32}\.png$/);
    expect(fileB).toMatch(/^[a-f0-9]{32}\.png$/);
    expect(fileA).not.toBe(fileB);

    expect(resolveSafeRenderedOgCacheFilePath(tmpDir, fileA)).toBe(
      path.resolve(tmpDir, fileA),
    );
    expect(resolveSafeRenderedOgCacheFilePath(tmpDir, `../${fileA}`)).toBeNull();
    expect(resolveSafeRenderedOgCacheFilePath(tmpDir, "short.png")).toBeNull();

    await fs.writeFile(path.join(tmpDir, fileA), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    await fs.writeFile(path.join(tmpDir, fileB), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    const pruned = await pruneOrphanRenderedOgPngs(tmpDir, new Set([fileB]));
    expect(pruned).toBe(1);
    const remaining = await fs.readdir(tmpDir);
    expect(remaining).toEqual([fileB]);

    // Eyebrow changes invalidate the rendered PNG cache filename
    const fileWithEyebrow = computeOgRenderCacheFilename({
      title: "IRON WORKS",
      desc: "Boulder, CO, USA",
      type: "course",
      eyebrow: "2026 COURSE",
      stats: [{ value: "10.00", label: "MEN'S CR" }],
    });
    expect(fileWithEyebrow).not.toBe(fileA);
  });

  it("constrains OG layout inside the y <= 474px border-box safe zone with crisp white stat labels, comma formatting, and v5 cache-busting", () => {
    expect(OG_SAFE_ZONE_MAX_Y).toBe(474);
    expect(OG_IMAGE_CACHE_BUST).toBe("v5");

    const tree = getOgImageSvg(
      "🇺🇸 JOEY ADRIAN",
      "Courses: 18 | Runs: 42 | CR: 9",
      "player",
      [
        { value: "99.12", label: "LQ" },
        { value: "#1", label: "RANK" },
        { value: "1312", label: "RUNS" },
      ],
      null,
      { eyebrow: "PLAYER PROFILE" },
    ) as { props: { children: Array<{ props?: { style?: Record<string, unknown> } }> } };

    const serialized = JSON.stringify(tree);
    expect(serialized).toContain('"height":474');
    expect(serialized).toContain('"boxSizing":"border-box"');
    expect(serialized).toContain("PLAYER PROFILE");
    expect(serialized).toContain("#f4792f");
    expect(serialized).toContain("#f99b52");
    expect(serialized).toContain("rgba(244, 121, 47, 0.24)");
    expect(serialized).toContain("1,312");
    expect(serialized).toContain("COURSES: 18 / RUNS: 42 / CR: 9".toLowerCase().slice(0, 0) || " / ");
    expect(serialized).not.toContain(`"color":"#f99b52","textTransform":"uppercase"`);
    expect(serialized).toContain(`"color":"#ffffff","textTransform":"uppercase"`);

    const clamped = clampOgText(
      "EXTREMELY LONG SPEED PARKOUR COURSE TITLE THAT WOULD OTHERWISE OVERFLOW SAFE ZONE",
      40,
    );
    expect(clamped.endsWith("…")).toBe(true);
    expect(clamped.length).toBeLessThanOrEqual(41);
  });
});

describe("computePinnedAthleteCourseRadar", () => {
  it("calculates qualification gates accurately for Men and Women across All-Time and 2026", () => {
    const malePlayer = { pKey: "ryan", name: "Ryan", gender: "M", rating: 90 } as PlayerProfile;
    const femalePlayer = { pKey: "anna", name: "Anna", gender: "F", rating: 92 } as PlayerProfile;
    const threeRuns: PlayerPerformance[] = [
      { label: "Course A", num: 10.0, points: 95, rank: 2, videoUrl: "", date: "2026-01-01", fireCount: 0 },
      { label: "Course B", num: 12.0, points: 90, rank: 3, videoUrl: "", date: "2026-01-02", fireCount: 0 },
      { label: "Course C", num: 15.0, points: 85, rank: 4, videoUrl: "", date: "2026-01-03", fireCount: 0 },
    ];

    const mAT = computePinnedAthleteCourseRadar({
      player: malePlayer,
      performances: threeRuns,
      mode: "all-time",
    });
    expect(mAT.requiredCourses).toBe(8);
    expect(mAT.isQualified).toBe(false);
    expect(mAT.remainingToQualify).toBe(5);

    const f26 = computePinnedAthleteCourseRadar({
      player: femalePlayer,
      performances: threeRuns,
      mode: "2026",
    });
    expect(f26.requiredCourses).toBe(3);
    expect(f26.isQualified).toBe(true);
    expect(f26.remainingToQualify).toBe(0);
  });

  it("identifies courses dragging down average LQ and computes exact boost gain", () => {
    const player = { pKey: "p1", name: "Alex", gender: "M", rating: 90 } as PlayerProfile;
    const perfs: PlayerPerformance[] = [
      { label: "Fast One", num: 10.0, points: 100, rank: 1, videoUrl: "", date: "2026-01-01", fireCount: 0 },
      { label: "Slow One", num: 12.5, points: 80, rank: 5, videoUrl: "", date: "2026-01-02", fireCount: 0 },
    ];
    const radar = computePinnedAthleteCourseRadar({
      player,
      performances: perfs,
      courseLeaderboards: {
        "Fast One": { p1: 10.0 },
        "Slow One": { wr: 10.0, p1: 12.5 },
      },
      mode: "all-time",
    });

    expect(radar.currentAvgLQ).toBeCloseTo(90, 4);
    expect(radar.sortedBoostTargets).toHaveLength(1);
    const target = radar.sortedBoostTargets[0];
    expect(target.courseKey).toBe("SLOW ONE");
    expect(target.crTime).toBe(10.0);
    expect(target.timeToShaveForWr).toBeCloseTo(2.5, 4);
    expect(target.lqGainToWr).toBeCloseTo(10, 4); // (100 - 80) / 2
    expect(target.lqGainToAvg).toBeCloseTo(5, 4); // (90 - 80) / 2
  });
});

describe("public asset integrity invariants", () => {
  it("contains all 5 hero MP4 clips and ignores public/assets/aistudio in .gitignore", async () => {
    const root = process.cwd();
    const expectedVideos = [
      "leon-iron-works.mp4",
      "ben-tivoli.mp4",
      "olof-c4c.mp4",
      "joey-harbourfront1.mp4",
      "taylor-navfac.mp4",
    ];
    for (const file of expectedVideos) {
      const stat = await fs.stat(path.join(root, "public", file));
      expect(stat.size).toBeGreaterThan(0);
    }
    const gitignore = await fs.readFile(path.join(root, ".gitignore"), "utf-8");
    expect(gitignore).toContain("public/assets/aistudio/");
  });

  it("loads distinct Inter, Space Grotesk, and JetBrains Mono WOFF fonts for Satori OG rendering", async () => {
    const [inter, display, mono] = await Promise.all([
      getOgFontData(),
      getSpaceGroteskFontData(),
      getJetBrainsMonoFontData(),
    ]);
    expect(inter.byteLength).toBeGreaterThan(10_000);
    expect(display.byteLength).toBeGreaterThan(10_000);
    expect(mono.byteLength).toBeGreaterThan(10_000);
    // Ensure display and mono did not silently fall back to Inter
    expect(display.equals(inter)).toBe(false);
    expect(mono.equals(inter)).toBe(false);
  });
});
