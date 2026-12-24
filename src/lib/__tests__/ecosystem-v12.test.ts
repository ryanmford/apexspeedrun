import fs from "fs";
import path from "path";
import type { AddressInfo } from "net";
import { afterEach, describe, expect, it } from "vitest";
import {
  extractVideoFileMetadata,
  isIsoDateArtifactOceanCoords,
  parseIso6709Coords,
  parseMp4MoovMetadata,
} from "../video-metadata";
import {
  assertSnapshotIntegrity,
  auditSnapshotIntegrity,
} from "../snapshot-integrity";
import {
  matchesCourseReceipt,
  resolveReceiptStatus,
  type LocalSubmissionReceipt,
} from "../submission-utils";
import {
  applyCrossTabAppStorageEvent,
  useAppStore,
} from "../../store/useAppStore";
import {
  SESSION_QUEUE_STORAGE_KEY,
  SESSION_QUEUE_TITLE_STORAGE_KEY,
  applyCrossTabSessionQueueStorageEvent,
  useSessionQueueStore,
} from "../../store/useSessionQueueStore";
import {
  __resetServerCompressionCachesForTests,
  getEntityCacheStats,
  getOrBuildSsrHtml,
  getOrCompressEntity,
  getSsrHtmlCacheStats,
} from "../../../server/compression";
import { createServerApp } from "../../../server";
import { expandPerfActivityItems, splitNameList } from "../asr-utils";
import {
  buildSimulatorContext,
  computeSimulatedGlobalImpactFromContext,
} from "../asr-simulation";
import { buildLiveTickerEntries } from "../../components/common/ASRLiveTicker";
import type { ComputedASRState, PlayerProfile } from "../../types";

function makeAtom(type: string, payload: Uint8Array): Uint8Array {
  const size = 8 + payload.byteLength;
  const out = new Uint8Array(size);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, size, false);
  for (let i = 0; i < 4; i++) {
    out[4 + i] = type.charCodeAt(i);
  }
  out.set(payload, 8);
  return out;
}

function makeIndexedAtom(index1Based: number, payload: Uint8Array): Uint8Array {
  const size = 8 + payload.byteLength;
  const out = new Uint8Array(size);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, size, false);
  dv.setUint32(4, index1Based, false);
  out.set(payload, 8);
  return out;
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

function makeQuickTimeDataAtom(text: string, typeIndicator = 1): Uint8Array {
  const textBytes = new TextEncoder().encode(text);
  const payload = new Uint8Array(8 + textBytes.byteLength);
  const dv = new DataView(payload.buffer);
  dv.setUint32(0, typeIndicator, false);
  dv.setUint32(4, 0, false);
  payload.set(textBytes, 8);
  return makeAtom("data", payload);
}

function makeKeysAtom(keyNames: string[]): Uint8Array {
  const entries = keyNames.map((name) => {
    const strBytes = new TextEncoder().encode(name);
    const entry = new Uint8Array(8 + strBytes.byteLength);
    const dv = new DataView(entry.buffer);
    dv.setUint32(0, entry.byteLength, false);
    // namespace 'mdta'
    entry[4] = 0x6d;
    entry[5] = 0x64;
    entry[6] = 0x74;
    entry[7] = 0x61;
    entry.set(strBytes, 8);
    return entry;
  });
  const body = concatBytes(...entries);
  const fullPayload = new Uint8Array(8 + body.byteLength);
  const dv = new DataView(fullPayload.buffer);
  dv.setUint32(0, 0, false); // version/flags
  dv.setUint32(4, keyNames.length, false);
  fullPayload.set(body, 8);
  return makeAtom("keys", fullPayload);
}

describe("QuickTime / ISO-BMFF GPS & Video Metadata Hardening (SPEED-143)", () => {
  it("rejects QuickTime creationdate ISO-8601 strings ('2026-12-23T...') that previously parsed as -12, -23 South Atlantic Ocean", () => {
    expect(isIsoDateArtifactOceanCoords(-12, -23)).toBe(true);
    expect(isIsoDateArtifactOceanCoords(-6, -18)).toBe(true);
    // Real coastal Brazil & Denver coords are never flagged as ocean artifacts
    expect(isIsoDateArtifactOceanCoords(-22.9068, -43.1729)).toBe(false);
    expect(isIsoDateArtifactOceanCoords(39.7392, -104.9903)).toBe(false);

    expect(parseIso6709Coords("2026-12-23T15:04:05-0700")).toBeNull();
    expect(parseIso6709Coords("2025-07-19T09:30:00Z")).toBeNull();
    expect(parseIso6709Coords("+39.7392-104.9903+1609.000/")).toEqual({
      lat: 39.7392,
      lng: -104.9903,
    });

    // Build a QuickTime `moov -> meta -> keys + ilst` box where key #1 is creationdate and NO location key exists
    const keysOnlyCreationDate = makeKeysAtom([
      "com.apple.quicktime.creationdate",
      "com.apple.quicktime.make",
    ]);
    const ilstOnlyCreationDate = makeAtom(
      "ilst",
      concatBytes(
        makeIndexedAtom(1, makeQuickTimeDataAtom("2026-12-23T15:04:05-0700")),
        makeIndexedAtom(2, makeQuickTimeDataAtom("Apple")),
      ),
    );
    const metaNoGps = makeAtom(
      "meta",
      concatBytes(keysOnlyCreationDate, ilstOnlyCreationDate),
    );
    const moovNoGps = makeAtom("moov", metaNoGps);
    const parsedNoGps = parseMp4MoovMetadata(moovNoGps.buffer);
    expect(parsedNoGps.coords).toBeUndefined();

    // Now add key #3 = com.apple.quicktime.location.ISO6709 alongside key #1 = creationdate (including FullBox 4-byte meta header)
    const keysWithLocation = makeKeysAtom([
      "com.apple.quicktime.creationdate",
      "com.apple.quicktime.make",
      "com.apple.quicktime.location.ISO6709",
    ]);
    const ilstWithLocation = makeAtom(
      "ilst",
      concatBytes(
        makeIndexedAtom(1, makeQuickTimeDataAtom("2026-12-23T15:04:05-0700")),
        makeIndexedAtom(2, makeQuickTimeDataAtom("Apple")),
        makeIndexedAtom(
          3,
          makeQuickTimeDataAtom("+39.7392-104.9903+1609.34/"),
        ),
      ),
    );
    const fullBoxHeader = new Uint8Array(4); // ISO-BMFF FullBox version=0, flags=0
    const metaWithGps = makeAtom(
      "meta",
      concatBytes(fullBoxHeader, keysWithLocation, ilstWithLocation),
    );
    const moovWithGps = makeAtom("moov", metaWithGps);
    const parsedWithGps = parseMp4MoovMetadata(moovWithGps.buffer);
    expect(parsedWithGps.coords).toEqual({ lat: 39.7392, lng: -104.9903 });
  });

  it("parses UTF-16BE ©xyz, 3GPP binary loci, VFR mdhd+stsz FPS, and >2 MB tail moov atoms via top-level box hops", async () => {
    // 1. UTF-16BE ©xyz inside udta
    const coordText = "+40.0150-105.2705/";
    const utf16BeBytes = new Uint8Array(coordText.length * 2);
    for (let i = 0; i < coordText.length; i++) {
      const code = coordText.charCodeAt(i);
      utf16BeBytes[i * 2] = (code >> 8) & 0xff;
      utf16BeBytes[i * 2 + 1] = code & 0xff;
    }
    const xyzPayload = new Uint8Array(4 + utf16BeBytes.byteLength);
    const xyzDv = new DataView(xyzPayload.buffer);
    xyzDv.setUint16(0, utf16BeBytes.byteLength, false);
    xyzDv.setUint16(2, 0x15c7, false);
    xyzPayload.set(utf16BeBytes, 4);
    const xyzAtom = makeAtom("\u00a9xyz", xyzPayload);
    const parsedUtf16 = parseMp4MoovMetadata(
      makeAtom("moov", makeAtom("udta", xyzAtom)).buffer,
    );
    expect(parsedUtf16.coords?.lat).toBeCloseTo(40.015, 4);
    expect(parsedUtf16.coords?.lng).toBeCloseTo(-105.2705, 4);

    // 2. 3GPP TS 26.244 binary `loci` + VFR `mdhd + stsz` (119.88fps -> snaps to 120fps)
    const lociPayload = new Uint8Array(22);
    const lociDv = new DataView(lociPayload.buffer);
    lociDv.setUint32(0, 0, false); // version + flags
    lociDv.setUint16(4, 0x15c7, false); // language
    lociPayload[6] = 0; // empty name NUL
    lociPayload[7] = 0; // role
    lociDv.setInt32(8, Math.round(-104.9903 * 65536), false); // longitude fixed-point 16.16
    lociDv.setInt32(12, Math.round(39.7392 * 65536), false); // latitude fixed-point 16.16
    lociDv.setInt32(16, Math.round(1609 * 65536), false); // altitude
    lociPayload[20] = 0; // astronomical body NUL
    lociPayload[21] = 0; // notes NUL
    const lociAtom = makeAtom("loci", lociPayload);

    // Video track: mdhd (timescale=60000, duration=600600 -> 10.01s) + hdlr('vide') + stsz (sampleCount=1200 -> 119.88fps -> 120)
    const mdhdPayload = new Uint8Array(24);
    const mdhdDv = new DataView(mdhdPayload.buffer);
    mdhdDv.setUint32(0, 0, false); // v0
    mdhdDv.setUint32(12, 60000, false); // timescale
    mdhdDv.setUint32(16, 600600, false); // duration
    const hdlrPayload = new Uint8Array(24);
    hdlrPayload[8] = 0x76; // 'v'
    hdlrPayload[9] = 0x69; // 'i'
    hdlrPayload[10] = 0x64; // 'd'
    hdlrPayload[11] = 0x65; // 'e'
    const stszPayload = new Uint8Array(12);
    const stszDv = new DataView(stszPayload.buffer);
    stszDv.setUint32(4, 4096, false); // uniform sample size
    stszDv.setUint32(8, 1200, false); // 1200 frames over 10.01s = 119.88fps -> 120fps

    const trakAtom = makeAtom(
      "trak",
      makeAtom(
        "mdia",
        concatBytes(
          makeAtom("mdhd", mdhdPayload),
          makeAtom("hdlr", hdlrPayload),
          makeAtom("minf", makeAtom("stbl", makeAtom("stsz", stszPayload))),
        ),
      ),
    );
    // Pad tail `moov` with a `free` atom > 2.2 MB so `moov` header sits outside a naive 2 MB tail read!
    const largeFreeInMoov = makeAtom("free", new Uint8Array(2_300_000));
    const tailMoov = makeAtom(
      "moov",
      concatBytes(makeAtom("udta", lociAtom), trakAtom, largeFreeInMoov),
    );

    const ftyp = makeAtom("ftyp", new Uint8Array(16));
    const mdatSize = 35_000_000; // 35 MB virtual mdat (not allocated in memory)
    const totalVirtualSize = ftyp.byteLength + mdatSize + tailMoov.byteLength;

    const virtualLarge4kFile = {
      size: totalVirtualSize,
      slice(start = 0, end = totalVirtualSize): Blob {
        const s = Math.max(0, Math.min(totalVirtualSize, start));
        const e = Math.max(s, Math.min(totalVirtualSize, end));
        const len = e - s;
        const out = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          const pos = s + i;
          if (pos < ftyp.byteLength) {
            out[i] = ftyp[pos];
          } else if (pos < ftyp.byteLength + 8) {
            const mdatHdr = new Uint8Array(8);
            new DataView(mdatHdr.buffer).setUint32(0, mdatSize, false);
            mdatHdr[4] = 0x6d;
            mdatHdr[5] = 0x64;
            mdatHdr[6] = 0x61;
            mdatHdr[7] = 0x74;
            out[i] = mdatHdr[pos - ftyp.byteLength];
          } else if (pos >= ftyp.byteLength + mdatSize) {
            out[i] = tailMoov[pos - ftyp.byteLength - mdatSize];
          }
        }
        return new Blob([out]);
      },
    } as unknown as Blob;

    const extracted = await extractVideoFileMetadata(virtualLarge4kFile);
    expect(extracted.fps).toBe(120);
    expect(extracted.coords?.lat).toBeCloseTo(39.7392, 3);
    expect(extracted.coords?.lng).toBeCloseTo(-104.9903, 3);
  });
});

describe("Snapshot Integrity Auditor & Receipt Normalization (SPEED-143)", () => {
  function buildValidSnapshot(): ComputedASRState {
    return {
      atMet: {
        dante_grazioli: {
          pKey: "dante_grazioli",
          name: "Dante Grazioli",
          gender: "M",
          rating: 98.45,
          runs: 12,
        },
      },
      masterCourseList: [
        {
          name: "CIVIC CENTER SPRINT",
          difficulty: "55",
          totalAllTimeRuns: 8,
          parsedCoords: [39.7392, -104.9903],
          demoVideo: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
          sponsorLink: "mailto:sponsor@apexmovement.com",
          leadSetters: ["Dante Grazioli"],
        },
      ],
      lbAT: {
        M: {
          "CIVIC CENTER SPRINT": {
            dante_grazioli: 14.28,
          },
        },
        F: {},
      },
      courseRunsHistory: {
        "CIVIC CENTER SPRINT": [
          {
            pKey: "dante_grazioli",
            athlete: "Dante Grazioli",
            gender: "M",
            course: "CIVIC CENTER SPRINT",
            num: 14.28,
            time: 14.28,
            videoUrl: "https://youtu.be/dQw4w9WgXcQ",
            date: "2026-06-15",
          },
        ],
      },
      kpiStats: {
        players: 1,
        courses: 1,
        cities: 1,
        countries: 1,
        runs: 1,
      },
    };
  }

  it("passes clean snapshots and catches LQ division-by-zero times, ocean/Null-Island coords, slug collisions, out-of-range LVL, and unsafe URLs", () => {
    const clean = buildValidSnapshot();
    const okReport = assertSnapshotIntegrity(clean, "unit-test");
    expect(okReport.ok).toBe(true);
    expect(okReport.errors).toEqual([]);

    const corrupt = buildValidSnapshot();
    corrupt.masterCourseList!.push(
      {
        // Collides with CIVIC CENTER SPRINT slug!
        name: "Civic-Center Sprint!",
        difficulty: "145",
        parsedCoords: [-12, -23], // QuickTime ISO-date ocean artifact
        demoVideo: "javascript:alert(1)",
        leadSetters: ["Ghost Unregistered Setter"],
      },
      {
        name: "NULL ISLAND RUN",
        parsedCoords: [0, 0],
      },
    );
    corrupt.lbAT!.M["CIVIC CENTER SPRINT"].dante_grazioli = 0; // division-by-zero LQ trap

    const badReport = auditSnapshotIntegrity(corrupt);
    expect(badReport.ok).toBe(false);
    expect(badReport.errors.some((e) => e.includes("Duplicate course slug"))).toBe(true);
    expect(badReport.errors.some((e) => e.includes("out-of-range numeric LVL"))).toBe(true);
    expect(badReport.errors.some((e) => e.includes("South Atlantic Ocean"))).toBe(true);
    expect(badReport.errors.some((e) => e.includes("Null Island"))).toBe(true);
    expect(badReport.errors.some((e) => e.includes("Unsafe or invalid URL"))).toBe(true);
    expect(badReport.errors.some((e) => e.includes("would corrupt LQ math"))).toBe(true);
    expect(badReport.warnings.some((w) => w.includes("Ghost Unregistered Setter"))).toBe(true);
    expect(() => assertSnapshotIntegrity(corrupt, "bad-snap")).toThrow(
      /Snapshot integrity audit failed/,
    );
  });

  it("normalizes trailing (PENDING) suffixes and moderator course renames in resolveReceiptStatus & matchesCourseReceipt", () => {
    const receipt: LocalSubmissionReceipt = {
      runId: "ASR-2026-9912",
      kind: "course",
      courseName: "RED ROCKS DASH (PENDING)",
      playerName: "Ryan Ford",
      division: "M",
      date: "2026-12-23",
      videoUrl: "https://youtu.be/dQw4w9WgXcQ",
      submittedAt: Date.now(),
      hadPriorRun: false,
      runTimeSec: 18.42,
    };
    const statuses = {
      "ASR-2026-9912": {
        status: "pending" as const,
        note: "Verifying start block contact angle",
        course: "RED ROCKS SPRINT (PENDING)",
        timeSec: 18.52,
      },
    };
    const resolved = resolveReceiptStatus(receipt, statuses, false);
    expect(resolved.state).toBe("pending");
    expect(resolved.note).toBe("Verifying start block contact angle");
    expect(resolved.courseName).toBe("RED ROCKS SPRINT");
    expect(resolved.timeSec).toBe(18.52);

    expect(matchesCourseReceipt(receipt, "RED ROCKS DASH", statuses)).toBe(true);
    expect(matchesCourseReceipt(receipt, "RED ROCKS SPRINT", statuses)).toBe(true);
    expect(matchesCourseReceipt(receipt, "OTHER COURSE", statuses)).toBe(false);
  });
});

describe("Cross-Tab Store Sync, Byte-Bounded Server Caches & Express HTTP Integration", () => {
  afterEach(() => {
    __resetServerCompressionCachesForTests();
  });

  it("synchronizes pinned athlete, division, map layer, and session queue across browser tabs via StorageEvent helpers", () => {
    applyCrossTabAppStorageEvent({
      key: "asr_pinned_player_key",
      newValue: "dante_grazioli",
    });
    expect(useAppStore.getState().pinnedPlayerKey).toBe("dante_grazioli");

    applyCrossTabAppStorageEvent({
      key: "gen",
      newValue: JSON.stringify("F"),
    });
    expect(useAppStore.getState().gen).toBe("F");

    applyCrossTabAppStorageEvent({
      key: "asr_map_layer_mode",
      newValue: "satellite",
    });
    expect(useAppStore.getState().mapLayerMode).toBe("satellite");

    applyCrossTabSessionQueueStorageEvent({
      key: SESSION_QUEUE_STORAGE_KEY,
      newValue: JSON.stringify(["civic center sprint", "RED ROCKS SPRINT"]),
    });
    applyCrossTabSessionQueueStorageEvent({
      key: SESSION_QUEUE_TITLE_STORAGE_KEY,
      newValue: "Denver Morning Loop",
    });
    expect(useSessionQueueStore.getState().queuedCourses).toEqual([
      "CIVIC CENTER SPRINT",
      "RED ROCKS SPRINT",
    ]);
    expect(useSessionQueueStore.getState().circuitTitle).toBe(
      "Denver Morning Loop",
    );
  });

  it("enforces hard byte ceilings on entityCompressedCache and ssrHtmlCache via LRU eviction", async () => {
    __resetServerCompressionCachesForTests({
      entityMaxBytes: 1200,
      ssrHtmlMaxBytes: 1600,
    });

    for (let i = 0; i < 8; i++) {
      await getOrCompressEntity("snap-1", `player:${i}`, () =>
        JSON.stringify({ slug: `player-${i}`, bio: `payload-${i}-`.repeat(35) }),
      );
    }
    const entityStats = getEntityCacheStats();
    expect(entityStats.bytes).toBeLessThanOrEqual(1200);
    expect(entityStats.entries).toBeGreaterThan(0);
    expect(entityStats.entries).toBeLessThan(8);

    for (let i = 0; i < 8; i++) {
      await getOrBuildSsrHtml("snap-1", `route:/courses/c-${i}`, async () => ({
        html: `<!doctype html><html><body><h1>Course ${i}</h1><p>${`detail-${i}-`.repeat(45)}</p></body></html>`,
        statusCode: 200,
      }));
    }
    const ssrStats = getSsrHtmlCacheStats();
    expect(ssrStats.bytes).toBeLessThanOrEqual(1600);
    expect(ssrStats.entries).toBeGreaterThan(0);
    expect(ssrStats.entries).toBeLessThan(8);
  });

  it("serves /api/health (with byte telemetry), /robots.txt, legacy 301s, /api/og.png query validation, and 404 noindex SSR over loopback HTTP", async () => {
    const { app } = createServerApp({
      isProd: true,
      indexHtmlFallbackPath: path.join(process.cwd(), "index.html"),
    });
    const server = await new Promise<ReturnType<typeof app.listen>>(
      (resolve) => {
        const s = app.listen(0, "127.0.0.1", () => resolve(s));
      },
    );

    try {
      const { port } = server.address() as AddressInfo;
      const base = `http://127.0.0.1:${port}`;

      // 1. /api/health includes byte-bounded entityCache & ssrHtmlCache telemetry
      const healthRes = await fetch(`${base}/api/health`);
      expect(healthRes.status).toBe(200);
      expect(healthRes.headers.get("x-content-type-options")).toBe("nosniff");
      const healthJson = (await healthRes.json()) as {
        status: string;
        entityCache: { bytes: number; maxBytes: number };
        ssrHtmlCache: { bytes: number; maxBytes: number };
      };
      expect(healthJson.status).toBe("ok");
      expect(typeof healthJson.entityCache.bytes).toBe("number");
      expect(healthJson.entityCache.maxBytes).toBeGreaterThan(0);
      expect(typeof healthJson.ssrHtmlCache.bytes).toBe("number");
      expect(healthJson.ssrHtmlCache.maxBytes).toBeGreaterThan(0);

      // 2. /robots.txt returns plain-text crawl rules + Sitemap pointer
      const robotsRes = await fetch(`${base}/robots.txt`);
      expect(robotsRes.status).toBe(200);
      const robotsText = await robotsRes.text();
      expect(robotsText).toContain("User-agent: *");
      expect(robotsText).toContain("Sitemap:");

      // 3. Legacy /studio redirects 301 -> /lab preserving query params
      const studioRes = await fetch(`${base}/studio?tool=compare`, {
        redirect: "manual",
      });
      expect(studioRes.status).toBe(301);
      expect(studioRes.headers.get("location")).toBe("/lab?tool=compare");

      // 4. /api/og.png rejects unallowlisted query parameters with 404 + X-Robots-Tag: noindex, nofollow
      const badOgRes = await fetch(`${base}/api/og.png?path=%2F&evil=1`);
      expect(badOgRes.status).toBe(404);
      expect(badOgRes.headers.get("x-robots-tag")).toContain("noindex");

      // 5. Unknown route returns real HTTP 404 with noindex and zero canonical self-contradiction
      const notFoundRes = await fetch(
        `${base}/totally-nonexistent-route-xyz`,
      );
      expect(notFoundRes.status).toBe(404);
      const notFoundHtml = await notFoundRes.text();
      expect(notFoundHtml).toContain("noindex");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("Ecosystem v13 Convergence & Timed-Sport Guards (SPEED-144)", () => {
  it("keeps iOS WebKit RenderThemeIOS .asr-date-input intrinsic width reset rules active in src/index.css", () => {
    const css = fs.readFileSync(
      path.join(process.cwd(), "src/index.css"),
      "utf8",
    );
    expect(css).toContain('input.asr-date-input[type="date"]');
    expect(css).toContain("-webkit-appearance: none;");
    expect(css).toContain("::-webkit-date-and-time-value");
    expect(css).toContain("::-webkit-datetime-edit");
  });

  it("resolves spaceless normalized person keys to canonical spaced names and splits &, /, and 'and' co-setters in ASRLiveTicker", () => {
    expect(
      splitNameList("Taylor Carpenter & Ryan Ford / Dante Grazioli and Bob Reese"),
    ).toEqual([
      "Taylor Carpenter",
      "Ryan Ford",
      "Dante Grazioli",
      "Bob Reese",
    ]);

    const { entries } = buildLiveTickerEntries({
      recentFeed: [
        {
          id: "r1",
          name: "TAYLORCARPENTER",
          courseName: "RED ROCKS SPRINT",
          course: { name: "RED ROCKS SPRINT" },
          result: "14.25",
          time: 14.25,
          videoUrl: "",
          fireCount: 0,
          rank: 1,
          isCR: true,
          timeString: "2026-12-20",
        },
      ],
      masterCourseList: [
        {
          name: "PLAZA GAP SPRINT",
          leadSetters: "TAYLORCARPENTER & Ryan Ford and Dante Grazioli",
          dateSet: "2026-12-21",
          city: "Denver",
          country: "United States",
        },
      ],
      atMet: {
        taylorcarpenter: {
          pKey: "taylorcarpenter",
          name: "Taylor Carpenter",
          gender: "M",
          flag: "🇺🇸",
          rating: 96.5,
          runs: 12,
        },
      },
      setterMet: {
        ryanford: {
          name: "Ryan Ford",
          sets: 10,
          leads: 8,
          assists: 2,
          impact: 85,
        },
      },
    });

    const setEntry = entries.find((e) => e.kind === "set");
    const runEntry = entries.find((e) => e.kind === "run");
    expect(setEntry).toBeDefined();
    expect(setEntry!.personName).toBe("TAYLOR CARPENTER");
    expect(setEntry!.extraPersonCount).toBe(2);
    expect(setEntry!.personTitle).toBe(
      "Set by Taylor Carpenter, Ryan Ford, Dante Grazioli",
    );

    expect(runEntry).toBeDefined();
    expect(runEntry!.personName).toBe("TAYLOR CARPENTER");
  });

  it("expands deduplicated multi-run PlayerPerformance rows via courseRunsHistory for 52-week BIO activity while remaining idempotent", () => {
    const dedupedPerfs = [
      {
        label: "CIVIC CENTER SPRINT",
        date: "2026-12-10",
        firstDate: "2026-06-01",
        runCount: 3,
      },
      {
        label: "SOLO COURSE",
        date: "2026-11-15",
        runCount: 1,
      },
    ];
    const courseRunsHistory = {
      "CIVIC CENTER SPRINT": [
        { pKey: "ryanford", athlete: "Ryan Ford", date: "2026-06-01" },
        { pKey: "ryanford", athlete: "Ryan Ford", date: "2026-09-14" },
        { pKey: "ryanford", athlete: "Ryan Ford", date: "2026-12-10" },
        { pKey: "otherathlete", athlete: "Other Athlete", date: "2026-07-01" },
      ],
    };

    const expanded = expandPerfActivityItems(dedupedPerfs, {
      pKey: "Ryan Ford",
      courseRunsHistory,
    });
    expect(expanded).toEqual([
      { date: "2026-06-01", count: 1 },
      { date: "2026-09-14", count: 1 },
      { date: "2026-12-10", count: 1 },
      { date: "2026-11-15", count: 1 },
    ]);

    // Idempotent when re-passed into ASRWeeklyActivityChart's defensive floor
    expect(expandPerfActivityItems(expanded)).toEqual(expanded);
  });

  it("applies +1 simulated run count and Infinity chronological tiebreaker #4 in computeSimulatedGlobalImpactFromContext", () => {
    const peer: PlayerProfile = {
      pKey: "existing_peer",
      name: "Existing Peer",
      gender: "M",
      rating: 100,
      courses: 8,
      runs: 9,
      currentRank: 1,
      latestRunDate: "2026-05-01",
    };
    const challenger: PlayerProfile = {
      pKey: "challenger",
      name: "Challenger",
      gender: "M",
      rating: 95,
      courses: 8,
      runs: 8, // +1 future simulated run -> 9 runs (ties peer's 9 runs!)
      currentRank: 2,
      latestRunDate: "2026-01-01", // Earlier historical date, but future simulated run must use Infinity!
    };

    const fullLeaderboards: Record<string, Record<string, number>> = {
      "TARGET SPRINT": {
        existing_peer: 10.0,
        challenger: 11.0,
      },
    };
    for (let i = 1; i <= 7; i++) {
      fullLeaderboards[`OTHER ${i}`] = {
        existing_peer: 10.0,
        challenger: 10.0,
      };
    }

    const ctx = buildSimulatorContext(
      "TARGET SPRINT",
      [
        { pKey: "existing_peer", time: 10.0, pts: 100, rank: 1 },
        { pKey: "challenger", time: 11.0, pts: 90.91, rank: 2 },
      ],
      fullLeaderboards,
      [peer, challenger],
      { existing_peer: 1, challenger: 2 },
    );

    // Challenger simulates matching 10.00s on TARGET SPRINT -> 100.00 LQ & 9 runs (identical LQ and runs to Existing Peer)
    // Because Challenger's simulated run happens in the future (Infinity > 2026-05-01), Existing Peer wins chronological tiebreaker #4 (#1 vs #2)
    const impact = computeSimulatedGlobalImpactFromContext(
      ctx,
      challenger,
      10.0,
      10.0,
    );
    expect(impact.newRating).toBeCloseTo(100, 5);
    expect(impact.newRank).toBe(2);
    expect(impact.athletesDemoted).toBe(0);
  });
});

