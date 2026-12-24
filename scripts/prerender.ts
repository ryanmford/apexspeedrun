import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import zlib from "zlib";
import { promisify } from "util";
import { fileURLToPath } from "url";
import {
  normalizeName,
  createSlug,
  CONFIG,
  getCombinedFlags,
  formatOgLocation,
  fixCountryEntity,
  isPlaceholderPlayer,
  createTimeoutSignal,
} from "../src/lib/asr-utils.ts";
import { injectStaticCspMeta } from "../src/lib/server-utils.ts";
import { computeAllState } from "../src/lib/asr-data-compute.ts";
import {
  dehydrateSnapshot,
  hydrateSnapshot,
  serializeDirectorySnapshot,
  buildPlayerDetailPayload,
  buildCourseDetailPayload,
  validateSheetCsvPayload,
  validatePrerenderSnapshot,
  type CompactSnapshotWire,
} from "../src/lib/asr-snapshot.ts";
import { assertSnapshotIntegrity } from "../src/lib/snapshot-integrity.ts";
import {
  injectMetaTags,
  injectHomeHeroPreload,
  buildEntityBackdropLookup,
  computeTieAwareTeamRanks,
  buildWebAppJsonLd,
  buildVideoLabJsonLd,
  buildPersonJsonLd,
  buildCourseJsonLd,
  buildRobotsTxt,
  buildSitemapXml,
  deriveDatasetLastmod,
  escapeHtml,
} from "../src/lib/asr-seo.ts";
import {
  getOgFontData,
  getMapBackground,
  getMapBackgroundWithMeta,
  pruneOrphanOgBackdrops,
  pruneOrphanRenderedOgPngs,
  generateOgPngBuffer,
  OG_IMAGE_CACHE_BUST,
  MAPBOX_OG_WIDTH,
  MAPBOX_OG_HEIGHT,
} from "../src/lib/asr-og.ts";
import type {
  ComputedASRState,
  CourseData,
  PlayerProfile,
  SetterProfile,
  TeamProfile,
} from "../src/types.ts";

const gzipAsync = promisify(zlib.gzip);
const brotliAsync = promisify(zlib.brotliCompress);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.join(__dirname, "..");
const DIST_DIR = path.join(ROOT, "dist");

const SPREADSHEET_ID = CONFIG.SPREADSHEET_ID;
const GIDS = CONFIG.SHEET_GIDS;
const BASE_URL = (process.env.SITE_ORIGIN || process.env.APP_URL || "https://apexspeedrun.com").replace(/\/+$/, "");
const STATIC_CSP_OPTIONS = {
  apiOrigin: process.env.VITE_API_ORIGIN || null,
  uploadPublicOrigin: process.env.VITE_UPLOAD_PUBLIC_ORIGIN || null,
  appsScriptWebhookUrl: process.env.VITE_APPS_SCRIPT_WEBHOOK_URL || null,
};

async function fetchWithRetry(
  url: string,
  label: string,
  retries = 2,
): Promise<string> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { signal: createTimeoutSignal(15000) });
      if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${label} (${url})`);
      const csvText = await res.text();
      const check = validateSheetCsvPayload(csvText, label);
      if (!check.valid) {
        throw new Error(check.reason || `Invalid CSV payload for ${label}`);
      }
      return csvText;
    } catch (err) {
      if (attempt === retries) throw err;
    }
  }
  return "";
}

async function fetchSheets(): Promise<ComputedASRState> {
  const getUrl = (gid: string) =>
    `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&gid=${gid}`;
  console.log("[prerender] Fetching Google Sheets data...");
  const [mensCsv, womensCsv, liveCsv, setsCsv] = await Promise.all([
    fetchWithRetry(getUrl(GIDS.MENS), "MENS"),
    fetchWithRetry(getUrl(GIDS.WOMENS), "WOMENS"),
    fetchWithRetry(getUrl(GIDS.LIVE), "LIVE"),
    fetchWithRetry(getUrl(GIDS.SETS), "SETS"),
  ]);
  return computeAllState({
    rM: mensCsv,
    rF: womensCsv,
    rLive: liveCsv,
    rSet: setsCsv,
    hasTotalError: false,
    hasPartialError: false,
  }) as unknown as ComputedASRState;
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
) {
  let index = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (index < items.length) {
      const current = items[index++];
      await worker(current);
    }
  });
  await Promise.all(runners);
}

async function writeWithSidecars(filePath: string, content: string): Promise<void> {
  const buf = Buffer.from(content, "utf8");
  const [gz, br] = await Promise.all([
    gzipAsync(buf, { level: 6 }),
    brotliAsync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }),
  ]);
  await Promise.all([
    fs.writeFile(filePath, buf),
    fs.writeFile(`${filePath}.gz`, gz),
    fs.writeFile(`${filePath}.br`, br),
  ]);
}

let resolvedRouteChunks: {
  home?: string;
  rankings?: string;
  courses?: string;
  lab?: string;
  inspector?: string;
} = {};

function injectRouteModulePreloads(
  html: string,
  routeSegments: string[],
): string {
  const root = routeSegments[0] || "";
  const isEntity = routeSegments.length >= 2 && root !== "admin";
  const hrefs: string[] = [];

  if (!root || root === "home" || root === "submit") {
    if (resolvedRouteChunks.home) hrefs.push(resolvedRouteChunks.home);
  } else if (root === "courses" || root === "map") {
    if (resolvedRouteChunks.courses) hrefs.push(resolvedRouteChunks.courses);
    if (isEntity && resolvedRouteChunks.inspector) {
      hrefs.push(resolvedRouteChunks.inspector);
    }
  } else if (root === "lab" || root === "studio" || root === "admin") {
    if (resolvedRouteChunks.lab) hrefs.push(resolvedRouteChunks.lab);
  } else if (
    [
      "rankings",
      "setters",
      "players",
      "teams",
      "gyms",
      "regions",
      "stats",
      "hof",
      "wof",
    ].includes(root)
  ) {
    if (resolvedRouteChunks.rankings) hrefs.push(resolvedRouteChunks.rankings);
    if (isEntity && resolvedRouteChunks.inspector) {
      hrefs.push(resolvedRouteChunks.inspector);
    }
  }

  const tags = hrefs
    .filter((href) => !html.includes(href))
    .map(
      (href) =>
        `<link rel="modulepreload" href="${escapeHtml(href)}" crossorigin>`,
    );
  if (tags.length === 0) return html;
  return html.replace(/<\/head>/i, () => `    ${tags.join("\n    ")}\n  </head>`);
}

async function writeStaticPage(
  routeSegments: string[],
  html: string,
): Promise<void> {
  const targetDir = path.join(DIST_DIR, ...routeSegments);
  await fs.mkdir(targetDir, { recursive: true });
  const preloadedHtml = injectRouteModulePreloads(html, routeSegments);
  await fs.writeFile(
    path.join(targetDir, "index.html"),
    injectStaticCspMeta(preloadedHtml, STATIC_CSP_OPTIONS),
    "utf8",
  );
}

async function run() {
  const startTime = Date.now();
  console.log("[prerender] Starting static prerender & snapshot generation...");

  const baseHtmlPath = path.join(DIST_DIR, "index.html");
  const baseHtml = await fs.readFile(baseHtmlPath, "utf8");

  try {
    const assetFiles = await fs.readdir(path.join(DIST_DIR, "assets"));
    const findChunkHref = (prefix: string): string | undefined => {
      const hit = assetFiles.find(
        (f) => f.startsWith(prefix) && f.endsWith(".js"),
      );
      return hit ? `/assets/${hit}` : undefined;
    };
    resolvedRouteChunks = {
      home: findChunkHref("HomeView-"),
      rankings: findChunkHref("RankingsView-"),
      courses: findChunkHref("MapCoursesView-"),
      lab: findChunkHref("ASRVideoLabView-"),
      inspector: findChunkHref("InspectorBody-"),
    };
  } catch {
    resolvedRouteChunks = {};
  }

  const cachedBaselinePath = path.join(ROOT, ".cache", "last-healthy-snapshot.json");
  const { prevSnapshot, baselineSource } = await (async (): Promise<{
    prevSnapshot: ComputedASRState | null;
    baselineSource: "dist" | "live" | "cache" | "none";
  }> => {
    // Tier 1: local dist/snapshot.json (present on incremental local reruns)
    try {
      const prevRaw = await fs.readFile(path.join(DIST_DIR, "snapshot.json"), "utf8");
      return {
        prevSnapshot: hydrateSnapshot(JSON.parse(prevRaw) as CompactSnapshotWire),
        baselineSource: "dist",
      };
    } catch {
      // Fall through to Tier 2
    }

    // Tier 2: live deployed production snapshot.json (survives `npm run clean` in CI)
    try {
      const liveRes = await fetch(`${BASE_URL}/snapshot.json`, {
        headers: { Accept: "application/json" },
        signal: createTimeoutSignal(6000),
      });
      if (liveRes.ok) {
        const liveJson = (await liveRes.json()) as CompactSnapshotWire;
        if (liveJson && typeof liveJson === "object") {
          return {
            prevSnapshot: hydrateSnapshot(liveJson),
            baselineSource: "live",
          };
        }
      }
    } catch {
      // Fall through to Tier 3
    }

    // Tier 3: cached .cache/last-healthy-snapshot.json (fallback if live origin is unreachable)
    try {
      const cachedRaw = await fs.readFile(cachedBaselinePath, "utf8");
      return {
        prevSnapshot: hydrateSnapshot(JSON.parse(cachedRaw) as CompactSnapshotWire),
        baselineSource: "cache",
      };
    } catch {
      return { prevSnapshot: null, baselineSource: "none" };
    }
  })();

  if (prevSnapshot) {
    console.log(
      `[prerender] Loaded baseline snapshot from ${baselineSource} (${prevSnapshot.data?.length ?? 0} players, ${prevSnapshot.masterCourseList?.length ?? 0} courses).`,
    );
  }

  const data = await fetchSheets();
  const snapshotCheck = validatePrerenderSnapshot(data, prevSnapshot);
  if (!snapshotCheck.valid) {
    throw new Error(
      `[prerender] Aborting build before modifying dist/ — ${snapshotCheck.reason}`,
    );
  }
  const integrityReport = assertSnapshotIntegrity(data, "prerender");
  if (integrityReport.warnings.length > 0) {
    console.warn(
      `[prerender] Snapshot integrity warnings (${integrityReport.warnings.length}): ${integrityReport.warnings.slice(0, 5).join(" | ")}${integrityReport.warnings.length > 5 ? ` (+${integrityReport.warnings.length - 5} more)` : ""}`,
    );
  }

  const fontData = await getOgFontData(ROOT);
  await fs.rm(path.join(DIST_DIR, "assets", "aistudio"), {
    recursive: true,
    force: true,
  });
  const ogDir = path.join(DIST_DIR, "og");
  const playersDataDir = path.join(DIST_DIR, "data", "players");
  const coursesDataDir = path.join(DIST_DIR, "data", "courses");
  await Promise.all([
    fs.mkdir(ogDir, { recursive: true }),
    fs.mkdir(playersDataDir, { recursive: true }),
    fs.mkdir(coursesDataDir, { recursive: true }),
  ]);

  // 1. Write static precomputed snapshots (.nojekyll + compact snapshot + lean directory snapshot + .br/.gz sidecars + CI baseline cache)
  const compactSnapshot = dehydrateSnapshot(data);
  const compactSnapshotJson = JSON.stringify(compactSnapshot);
  const directorySnapshot = serializeDirectorySnapshot(data);
  await fs.mkdir(path.dirname(cachedBaselinePath), { recursive: true });
  const normalizeBaselineForDiff = (rawJson: string): string => {
    try {
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      if (parsed && typeof parsed === "object" && "generatedAt" in parsed) {
        const clone = { ...parsed };
        delete clone.generatedAt;
        return JSON.stringify(clone);
      }
      return rawJson;
    } catch {
      return rawJson;
    }
  };
  let existingBaselineRaw: string;
  try {
    existingBaselineRaw = await fs.readFile(cachedBaselinePath, "utf8");
  } catch {
    existingBaselineRaw = "";
  }
  const healthySnapshotDirty =
    !existingBaselineRaw ||
    normalizeBaselineForDiff(existingBaselineRaw) !==
      normalizeBaselineForDiff(compactSnapshotJson);
  await Promise.all([
    fs.writeFile(path.join(DIST_DIR, ".nojekyll"), "", "utf8"),
    ...(healthySnapshotDirty
      ? [fs.writeFile(cachedBaselinePath, compactSnapshotJson, "utf8")]
      : []),
    writeWithSidecars(path.join(DIST_DIR, "snapshot.json"), compactSnapshotJson),
    writeWithSidecars(
      path.join(DIST_DIR, "snapshot-directory.json"),
      JSON.stringify(directorySnapshot),
    ),
  ]);

  const kpi = data.kpiStats;
  const totalPlayers = Number(kpi?.players ?? data.data?.length ?? 0);
  const totalCourses = Number(kpi?.courses ?? data.masterCourseList?.length ?? 0);
  const totalRuns = Number(kpi?.runs ?? 0);
  const totalCountries = Number(kpi?.countries ?? 0);
  const globalStats = [
    { value: String(totalCourses), label: "COURSES" },
    { value: String(totalPlayers), label: "PLAYERS" },
    { value: String(totalRuns), label: "RUNS" },
    { value: String(totalCountries), label: "COUNTRIES" },
  ];

  // 2. Generate true 1200x630 Satori OG cards & static HTML for root + top-level routes + 404.html
  const webAppJsonLd = buildWebAppJsonLd(BASE_URL, kpi ?? null);
  const topLevelRoutes = [
    {
      segments: [] as string[],
      ogFile: "home.png",
      ogHeadline: "APEX SPEED RUN",
      ogTitle: "APEX SPEED RUN",
      ogSubline: "OPEN-SOURCE SPEED PARKOUR LEAGUE",
      ogEyebrow: "GLOBAL LEAGUE",
      title: "APEX SPEED RUN",
      description: `Global speed parkour leaderboards, ${totalCourses} verified courses, and ${totalPlayers} players across ${totalCountries} countries.`,
      canonicalUrl: `${BASE_URL}/`,
    },
    {
      segments: ["rankings"],
      ogFile: "rankings.png",
      ogHeadline: "GLOBAL RANKINGS",
      ogTitle: "GLOBAL RANKINGS",
      ogSubline: "PLAYERS · SETTERS · GYMS · TEAMS",
      ogEyebrow: "LEADERBOARDS",
      title: "GLOBAL RANKINGS — APEX SPEED RUN",
      description: `Official Locomotive Quotient (LQ) rankings for ${totalPlayers} speed parkour players, setters, teams, and gyms.`,
      canonicalUrl: `${BASE_URL}/rankings`,
    },
    {
      segments: ["setters"],
      ogFile: "setters.png",
      ogHeadline: "COURSE SETTERS",
      ogTitle: "COURSE SETTERS",
      ogSubline: "RANKED BY COMMUNITY IMPACT & VERIFIED SETS",
      ogEyebrow: "COURSE ARCHITECTS",
      title: "COURSE SETTERS — APEX SPEED RUN",
      description: `Official course setter leaderboard ranked by verified community impact and total sets across ${totalCourses} courses.`,
      canonicalUrl: `${BASE_URL}/setters`,
    },
    {
      segments: ["courses"],
      ogFile: "courses.png",
      ogHeadline: "COURSE MAP & DIRECTORY",
      ogTitle: "COURSES & MAP",
      ogSubline: `${totalCourses} VERIFIED OUTDOOR COURSES · ${totalCountries} COUNTRIES`,
      ogEyebrow: "GLOBAL DIRECTORY",
      title: "COURSES & MAP — APEX SPEED RUN",
      description: `Explore ${totalCourses} verified outdoor speed parkour courses across ${totalCountries} countries with GPS coordinates and course records.`,
      canonicalUrl: `${BASE_URL}/courses`,
    },
  ];

  const ogBackdropCacheDir = path.join(ROOT, ".cache", "og-backdrops");
  const ogFlagCacheDir = path.join(ROOT, ".cache", "og-flags");
  const ogRenderedCacheDir = path.join(ROOT, ".cache", "og-rendered");
  const ogBackdropsDirtyFile = path.join(ROOT, ".cache", "og-backdrops.dirty");
  const ogFlagsDirtyFile = path.join(ROOT, ".cache", "og-flags.dirty");
  const ogRenderedDirtyFile = path.join(ROOT, ".cache", "og-rendered.dirty");
  const healthySnapshotDirtyFile = path.join(ROOT, ".cache", "healthy-snapshot.dirty");
  const ogAssetsDirtyFile = path.join(ROOT, ".cache", "og-assets.dirty");
  const activeRenderedFilenames = new Set<string>();
  let flagNetworkWrites = 0;
  let ogRenderedHits = 0;
  let ogRenderedWrites = 0;
  const onFlagCacheWrite = () => {
    flagNetworkWrites++;
  };
  const onRenderedCacheHit = () => {
    ogRenderedHits++;
  };
  const onRenderedCacheWrite = () => {
    ogRenderedWrites++;
  };

  await Promise.all(
    topLevelRoutes.map(async (route) => {
      const pngBuffer = await generateOgPngBuffer({
        title: route.ogHeadline,
        desc: route.ogSubline,
        eyebrow: route.ogEyebrow,
        fontData,
        stats: globalStats,
        flagCacheDir: ogFlagCacheDir,
        onFlagCacheWrite,
        renderedCacheDir: ogRenderedCacheDir,
        activeRenderedFilenames,
        onRenderedCacheHit,
        onRenderedCacheWrite,
      });
      await fs.writeFile(path.join(ogDir, route.ogFile), pngBuffer);
      const html = injectMetaTags(baseHtml, {
        title: route.title,
        ogTitle: route.ogTitle,
        description: route.description,
        canonicalUrl: route.canonicalUrl,
        ogImageUrl: `${BASE_URL}/og/${route.ogFile}?v=${OG_IMAGE_CACHE_BUST}`,
        ogImageWidth: MAPBOX_OG_WIDTH,
        ogImageHeight: MAPBOX_OG_HEIGHT,
        jsonLd: webAppJsonLd,
      });
      if (route.segments.length === 0) {
        const homeHtml = injectRouteModulePreloads(
          injectHomeHeroPreload(html),
          [],
        );
        await fs.writeFile(
          baseHtmlPath,
          injectStaticCspMeta(homeHtml, STATIC_CSP_OPTIONS),
          "utf8",
        );
      } else {
        await writeStaticPage(route.segments, html);
      }
    }),
  );

  // Dedicated OG card for /submit
  const submitOgBuffer = await generateOgPngBuffer({
    title: "SUBMIT RUN OR COURSE",
    desc: "VERIFIED VIDEO PROOF · OPEN GLOBAL AUDIT",
    eyebrow: "PUBLIC AUDIT",
    fontData,
    stats: globalStats,
    flagCacheDir: ogFlagCacheDir,
    onFlagCacheWrite,
    renderedCacheDir: ogRenderedCacheDir,
    activeRenderedFilenames,
    onRenderedCacheHit,
    onRenderedCacheWrite,
  });
  await fs.writeFile(path.join(ogDir, "submit.png"), submitOgBuffer);

  // Static alias & index stub pages so GitHub Pages static deploys return HTTP 200 with canonical meta + top-of-head CSP
  const staticAliasRoutes = [
    {
      segments: ["home"],
      title: "APEX SPEED RUN",
      ogTitle: "APEX SPEED RUN",
      description: `Global speed parkour leaderboards, ${totalCourses} verified courses, and ${totalPlayers} players across ${totalCountries} countries.`,
      canonicalUrl: `${BASE_URL}/`,
      ogFile: "home.png",
    },
    {
      segments: ["stats"],
      title: "GLOBAL RANKINGS — APEX SPEED RUN",
      ogTitle: "GLOBAL RANKINGS",
      description: `Official Locomotive Quotient (LQ) rankings for ${totalPlayers} speed parkour players, setters, teams, and gyms.`,
      canonicalUrl: `${BASE_URL}/rankings`,
      ogFile: "rankings.png",
    },
    {
      segments: ["map"],
      title: "COURSES & MAP — APEX SPEED RUN",
      ogTitle: "COURSES & MAP",
      description: `Explore ${totalCourses} verified outdoor speed parkour courses across ${totalCountries} countries with GPS coordinates and course records.`,
      canonicalUrl: `${BASE_URL}/courses`,
      ogFile: "courses.png",
    },
    {
      segments: ["submit"],
      title: "SUBMIT RUN OR COURSE — APEX SPEED RUN",
      ogTitle: "SUBMIT RUN OR COURSE",
      description: `Submit verified speed parkour run footage or new outdoor course landmarks across ${totalCountries} countries.`,
      canonicalUrl: `${BASE_URL}/`,
      ogFile: "submit.png",
    },
    {
      segments: ["teams"],
      title: "TEAMS & GYMS — APEX SPEED RUN",
      ogTitle: "TEAMS & GYMS",
      description: `Official speed parkour team and gym standings across ${totalPlayers} players and ${totalCourses} verified courses.`,
      canonicalUrl: `${BASE_URL}/rankings`,
      ogFile: "rankings.png",
    },
    {
      segments: ["gyms"],
      title: "GYMS — APEX SPEED RUN",
      ogTitle: "GYMS",
      description: `Official speed parkour gym standings across ${totalPlayers} players and ${totalCourses} verified courses.`,
      canonicalUrl: `${BASE_URL}/rankings`,
      ogFile: "rankings.png",
    },
    {
      segments: ["players"],
      title: "GLOBAL RANKINGS — APEX SPEED RUN",
      ogTitle: "GLOBAL RANKINGS",
      description: `Official Locomotive Quotient (LQ) rankings for ${totalPlayers} speed parkour players, setters, teams, and gyms.`,
      canonicalUrl: `${BASE_URL}/rankings`,
      ogFile: "rankings.png",
    },
    {
      segments: ["regions"],
      title: "REGIONS — APEX SPEED RUN",
      ogTitle: "REGIONS",
      description: `Verified speed parkour courses and players across ${totalCountries} countries.`,
      canonicalUrl: `${BASE_URL}/rankings`,
      ogFile: "rankings.png",
    },
    {
      segments: ["hof"],
      title: "HALL OF FAME — APEX SPEED RUN",
      ogTitle: "HALL OF FAME",
      description: `All-time speed parkour record holders, country medal table, and streak leaders across ${totalRuns} verified runs.`,
      canonicalUrl: `${BASE_URL}/rankings`,
      ogFile: "rankings.png",
    },
    {
      segments: ["wof"],
      title: "HALL OF FAME — APEX SPEED RUN",
      ogTitle: "HALL OF FAME",
      description: `All-time speed parkour record holders, country medal table, and streak leaders across ${totalRuns} verified runs.`,
      canonicalUrl: `${BASE_URL}/rankings`,
      ogFile: "rankings.png",
    },
  ];
  await Promise.all(
    staticAliasRoutes.map(async (alias) => {
      const aliasHtml = injectMetaTags(baseHtml, {
        title: alias.title,
        ogTitle: alias.ogTitle,
        description: alias.description,
        canonicalUrl: alias.canonicalUrl,
        ogImageUrl: `${BASE_URL}/og/${alias.ogFile}?v=${OG_IMAGE_CACHE_BUST}`,
        ogImageWidth: MAPBOX_OG_WIDTH,
        ogImageHeight: MAPBOX_OG_HEIGHT,
        jsonLd: webAppJsonLd,
      });
      await writeStaticPage(alias.segments, aliasHtml);
    }),
  );

  // Prerender ASR Video Lab at /lab as an indexable first-class tool page (+ legacy /studio and /admin/annotator as noindex aliases)
  const labDesc =
    "Frame-accurate speed parkour run timer, 2-to-4 clip synchronized run comparison, and course checkpoint overlay lab by Apex Speed Run.";
  const videoLabJsonLd = buildVideoLabJsonLd(BASE_URL);
  const labOgBuffer = await generateOgPngBuffer({
    title: "ASR VIDEO LAB",
    desc: "STOPWATCH · MULTI-CLIP COMPARE · CHECKPOINTS",
    eyebrow: "VIDEO LAB",
    fontData,
    stats: [
      { value: "60FPS", label: "FRAME TIMER" },
      { value: "4-UP", label: "RUN COMPARE" },
    ],
    flagCacheDir: ogFlagCacheDir,
    onFlagCacheWrite,
    renderedCacheDir: ogRenderedCacheDir,
    activeRenderedFilenames,
    onRenderedCacheHit,
    onRenderedCacheWrite,
  });
  await fs.writeFile(path.join(ogDir, "lab.png"), labOgBuffer);

  const labHtml = injectMetaTags(baseHtml, {
    title: "ASR VIDEO LAB — APEX SPEED RUN",
    ogTitle: "ASR VIDEO LAB",
    description: labDesc,
    canonicalUrl: `${BASE_URL}/lab`,
    ogImageUrl: `${BASE_URL}/og/lab.png?v=${OG_IMAGE_CACHE_BUST}`,
    ogImageWidth: MAPBOX_OG_WIDTH,
    ogImageHeight: MAPBOX_OG_HEIGHT,
    noIndex: false,
    jsonLd: videoLabJsonLd,
  });
  await writeStaticPage(["lab"], labHtml);

  const legacyVideoLabHtml = injectMetaTags(baseHtml, {
    title: "ASR VIDEO LAB — APEX SPEED RUN",
    ogTitle: "ASR VIDEO LAB",
    description: labDesc,
    canonicalUrl: `${BASE_URL}/lab`,
    ogImageUrl: `${BASE_URL}/og/lab.png?v=${OG_IMAGE_CACHE_BUST}`,
    ogImageWidth: MAPBOX_OG_WIDTH,
    ogImageHeight: MAPBOX_OG_HEIGHT,
    noIndex: true,
    jsonLd: videoLabJsonLd,
  });
  await writeStaticPage(["studio"], legacyVideoLabHtml);
  await writeStaticPage(["admin", "annotator"], legacyVideoLabHtml);

  // GitHub Pages SPA 404 fallback: keep noindex and omit canonical/og:url so crawlers never see
  // a self-contradictory canonical="/", while still emitting neutral live-count brand OG tags
  // so newly added players/courses shared before the next hourly rebuild never cache "Page Not Found".
  const homeRoute = topLevelRoutes[0];
  const notFoundHtml = injectMetaTags(baseHtml, {
    title: homeRoute.title,
    ogTitle: homeRoute.ogTitle,
    description: homeRoute.description,
    canonicalUrl: null,
    ogImageUrl: `${BASE_URL}/og/home.png?v=${OG_IMAGE_CACHE_BUST}`,
    ogImageWidth: MAPBOX_OG_WIDTH,
    ogImageHeight: MAPBOX_OG_HEIGHT,
    noIndex: true,
    jsonLd: null,
  });
  await fs.writeFile(
    path.join(DIST_DIR, "404.html"),
    injectStaticCspMeta(notFoundHtml, STATIC_CSP_OPTIONS),
    "utf8",
  );

  const allCourses = Object.keys(data.cMet || {});
  const activeBackdropFilenames = new Set<string>();
  let backdropDiskHits = 0;
  let backdropNetworkFetches = 0;
  let backdropAuthBlocked = 0;

  console.log(`[prerender] Pre-warming Mapbox static map backgrounds for ${allCourses.length} courses...`);
  await runWithConcurrency(allCourses, 12, async (courseStr) => {
    const coords = data.cMet?.[courseStr]?.parsedCoords || null;
    const res = await getMapBackgroundWithMeta(coords, { cacheDir: ogBackdropCacheDir });
    if (res.cacheFilename) activeBackdropFilenames.add(res.cacheFilename);
    if (res.source === "disk") backdropDiskHits++;
    else if (res.source === "network") backdropNetworkFetches++;
    else if (res.source === "auth-blocked") backdropAuthBlocked++;
  });

  const prunedBackdrops = await pruneOrphanOgBackdrops(
    ogBackdropCacheDir,
    activeBackdropFilenames,
  );
  const backdropCacheDirty = backdropNetworkFetches > 0 || prunedBackdrops > 0;
  console.log(
    `[prerender] Mapbox OG backdrops: ${backdropDiskHits} disk hits, ${backdropNetworkFetches} fetched, ${prunedBackdrops} pruned${backdropAuthBlocked > 0 ? `, ${backdropAuthBlocked} skipped (auth-blocked)` : ""}.`,
  );

  const backdropLookup = buildEntityBackdropLookup(data);
  const sitemapUrls: string[] = [
    `${BASE_URL}/`,
    `${BASE_URL}/rankings`,
    `${BASE_URL}/setters`,
    `${BASE_URL}/courses`,
    `${BASE_URL}/lab`,
  ];

  // 3. Pre-render Players (HTML + OG PNG + Per-Player Static JSON)
  const players = [
    ...Object.values(data.atMet || {}),
    ...(data.season26Data || []),
    ...(data.data || []),
  ];
  const uniquePlayers = new Map<string, PlayerProfile>();
  players.forEach((p) => {
    if (p?.name && !isPlaceholderPlayer(p.name)) {
      const slug = createSlug(p.name);
      if (slug) uniquePlayers.set(slug, p);
    }
  });

  const playerEntries = Array.from(uniquePlayers.entries());
  const writtenPlayerSlugs = new Set<string>();
  console.log(`[prerender] Pre-rendering ${playerEntries.length} players...`);

  let writtenPlayerDetails = 0;
  await runWithConcurrency(playerEntries, 12, async ([slug, player]) => {
    if (!slug) return;
    const flags = getCombinedFlags(player).trim();
    const titlePrefix = flags ? `${flags} ` : "";
    const title = `${titlePrefix}${player.name.toUpperCase()}`;

    const rating = player.rating ? player.rating.toFixed(2) : "0.00";
    const rank = player.allTimeRank || player.openRank || "UR";
    const coursesCount = player.courses || 0;
    const runsCount = player.runs || 0;
    const winsCount = player.wins || 0;
    const firesCount = player.allTimeFireCount || 0;

    let desc = `Courses: ${coursesCount} | Runs: ${runsCount}`;
    if (winsCount > 0) desc += ` | CR: ${winsCount}`;
    if (firesCount > 0) desc += ` | 🔥 ${firesCount}`;

    const ogFileName = `player-${slug}.png`;
    const ogFilePath = path.join(ogDir, ogFileName);
    const stats = [
      { value: rating, label: "LQ" },
      { value: rank === "UR" ? "UR" : `#${rank}`, label: "RANK" },
    ];

    const pKey = player.pKey || normalizeName(player.name);
    const playerCoords =
      backdropLookup.getPlayerCoords(pKey) ||
      backdropLookup.getPlayerCoords(player.name);
    const mapImageDataUri = await getMapBackground(playerCoords, {
      cacheDir: ogBackdropCacheDir,
    });

    const pngBuffer = await generateOgPngBuffer({
      title,
      desc,
      eyebrow: "PLAYER PROFILE",
      fontData,
      type: "player",
      stats,
      mapImageDataUri,
      flagCacheDir: ogFlagCacheDir,
      onFlagCacheWrite,
      renderedCacheDir: ogRenderedCacheDir,
      activeRenderedFilenames,
      onRenderedCacheHit,
      onRenderedCacheWrite,
    });
    await fs.writeFile(ogFilePath, pngBuffer);

    const detail = buildPlayerDetailPayload(data, slug);
    if (detail) {
      await fs.writeFile(
        path.join(playersDataDir, `${slug}.json`),
        JSON.stringify(detail),
        "utf8",
      );
      writtenPlayerDetails++;
      writtenPlayerSlugs.add(slug);
    }

    const ogImageUrl = `${BASE_URL}/og/${ogFileName}?v=${OG_IMAGE_CACHE_BUST}`;
    const pageUrl = `${BASE_URL}/players/${slug}`;
    sitemapUrls.push(pageUrl);

    const pageHtml = injectMetaTags(baseHtml, {
      title,
      ogTitle: title,
      description: desc,
      canonicalUrl: pageUrl,
      ogImageUrl,
      ogType: "profile",
      ogImageWidth: MAPBOX_OG_WIDTH,
      ogImageHeight: MAPBOX_OG_HEIGHT,
      jsonLd: buildPersonJsonLd(BASE_URL, {
        name: player.name,
        slug,
        role: "player",
        countryName: player.countryName,
        homeGym: player.homeGym,
        igHandle: player.igHandle,
        description: desc,
      }),
    });

    await writeStaticPage(["players", slug], pageHtml);
  });

  // 4. Pre-render Courses (HTML + OG PNG + Per-Course Static JSON)
  console.log(`[prerender] Pre-rendering ${allCourses.length} courses...`);
  let writtenCourseDetails = 0;
  await runWithConcurrency(allCourses, 12, async (courseStr) => {
    const slug = createSlug(courseStr);
    if (!slug) return;
    const courseInfo: CourseData = data.cMet?.[courseStr] || { name: courseStr };
    const flags = getCombinedFlags(courseInfo).trim();
    const titlePrefix = flags ? `${flags} ` : "";
    const pureCourseTitle = `${titlePrefix}${courseStr.toUpperCase()}`;
    const title = `${pureCourseTitle} SPEED RUN`;

    let mBest = Infinity;
    let fBest = Infinity;
    if (data.lbAT) {
      const mData = data.lbAT.M?.[courseStr] || {};
      const fData = data.lbAT.F?.[courseStr] || {};
      const mTimes = Object.values(mData) as number[];
      const fTimes = Object.values(fData) as number[];
      if (mTimes.length) mBest = Math.min(...mTimes);
      if (fTimes.length) fBest = Math.min(...fTimes);
    }

    const locStr = formatOgLocation(courseInfo);
    const desc = `📍 ${locStr}`;

    const ogFileName = `course-${slug}.png`;
    const ogFilePath = path.join(ogDir, ogFileName);
    const stats = [
      { value: mBest !== Infinity ? mBest.toFixed(2) : "--", label: "MEN'S CR" },
      { value: fBest !== Infinity ? fBest.toFixed(2) : "--", label: "WOMEN'S CR" },
    ];

    const mapImageDataUri = await getMapBackground(courseInfo.parsedCoords || null, {
      cacheDir: ogBackdropCacheDir,
    });

    const pngBuffer = await generateOgPngBuffer({
      title: pureCourseTitle,
      desc,
      eyebrow: "SPEED COURSE",
      fontData,
      type: "course",
      stats,
      mapImageDataUri,
      flagCacheDir: ogFlagCacheDir,
      onFlagCacheWrite,
      renderedCacheDir: ogRenderedCacheDir,
      activeRenderedFilenames,
      onRenderedCacheHit,
      onRenderedCacheWrite,
    });
    await fs.writeFile(ogFilePath, pngBuffer);

    const detail = buildCourseDetailPayload(data, slug);
    if (detail) {
      await fs.writeFile(
        path.join(coursesDataDir, `${slug}.json`),
        JSON.stringify(detail),
        "utf8",
      );
      writtenCourseDetails++;
    }

    const ogImageUrl = `${BASE_URL}/og/${ogFileName}?v=${OG_IMAGE_CACHE_BUST}`;
    const pageUrl = `${BASE_URL}/courses/${slug}`;
    sitemapUrls.push(pageUrl);

    const pageHtml = injectMetaTags(baseHtml, {
      title,
      ogTitle: pureCourseTitle,
      description: desc,
      canonicalUrl: pageUrl,
      ogImageUrl,
      ogType: "website",
      ogImageWidth: MAPBOX_OG_WIDTH,
      ogImageHeight: MAPBOX_OG_HEIGHT,
      jsonLd: buildCourseJsonLd(BASE_URL, {
        name: courseInfo.name || courseStr,
        slug,
        city: courseInfo.city,
        stateProv: courseInfo.stateProv,
        country: courseInfo.country,
        length: courseInfo.length,
        elevation: courseInfo.elevation,
        mRecord: mBest !== Infinity ? mBest : null,
        fRecord: fBest !== Infinity ? fBest : null,
        parsedCoords: courseInfo.parsedCoords || null,
        description: `${courseInfo.name || courseStr} Speed Run in ${locStr}.`,
      }),
    });

    await writeStaticPage(["courses", slug], pageHtml);
  });

  // 5. Pre-render Setters (HTML + OG PNG + Setter-only Player JSON)
  const uniqueSetters = new Map<string, SetterProfile>();
  for (const s of data.settersWithImpact || []) {
    const slug = createSlug(s.name || "");
    if (slug && !uniqueSetters.has(slug)) {
      uniqueSetters.set(slug, s);
    }
  }
  const setterEntries = Array.from(uniqueSetters.entries());
  console.log(`[prerender] Pre-rendering ${setterEntries.length} setters...`);
  await runWithConcurrency(setterEntries, 12, async ([slug, setter]) => {
    const flags = getCombinedFlags(setter).trim();
    const pureSetterTitle = `${flags ? `${flags} ` : ""}${setter.name.toUpperCase()}`;
    const title = `${pureSetterTitle} — COURSE SETTER`;
    const impact = Math.round(Number(setter.impact || 0));
    const sets = Math.round(Number(setter.sets || 0));
    const leads = Math.round(Number(setter.leads || 0));
    const ogSubline = `SETS: ${sets} · IMPACT: ${impact} · LEADS: ${leads}`;
    const desc = `Sets: ${sets} | Impact: ${impact} verified runs on Apex Speed Run.`;

    const mapImageDataUri = await getMapBackground(
      backdropLookup.getSetterCoords(setter.name),
      { cacheDir: ogBackdropCacheDir },
    );

    const ogFileName = `setter-${slug}.png`;
    const pngBuffer = await generateOgPngBuffer({
      title: pureSetterTitle,
      desc: ogSubline,
      eyebrow: "COURSE SETTER",
      fontData,
      type: "player",
      stats: [
        { value: String(sets), label: "SETS" },
        { value: String(impact), label: "IMPACT" },
      ],
      mapImageDataUri,
      flagCacheDir: ogFlagCacheDir,
      onFlagCacheWrite,
      renderedCacheDir: ogRenderedCacheDir,
      activeRenderedFilenames,
      onRenderedCacheHit,
      onRenderedCacheWrite,
    });
    await fs.writeFile(path.join(ogDir, ogFileName), pngBuffer);

    if (!writtenPlayerSlugs.has(slug)) {
      const detail = buildPlayerDetailPayload(data, slug);
      if (detail) {
        await fs.writeFile(
          path.join(playersDataDir, `${slug}.json`),
          JSON.stringify(detail),
          "utf8",
        );
        writtenPlayerDetails++;
        writtenPlayerSlugs.add(slug);
      }
    }

    const pageUrl = `${BASE_URL}/setters/${slug}`;
    sitemapUrls.push(pageUrl);
    const pageHtml = injectMetaTags(baseHtml, {
      title,
      ogTitle: pureSetterTitle,
      description: desc,
      canonicalUrl: pageUrl,
      ogImageUrl: `${BASE_URL}/og/${ogFileName}?v=${OG_IMAGE_CACHE_BUST}`,
      ogType: "profile",
      ogImageWidth: MAPBOX_OG_WIDTH,
      ogImageHeight: MAPBOX_OG_HEIGHT,
      jsonLd: buildPersonJsonLd(BASE_URL, {
        name: setter.name,
        slug,
        role: "setter",
        countryName: setter.countryName,
        homeGym: setter.homeGym,
        igHandle: setter.igHandle,
        description: desc,
      }),
    });
    await writeStaticPage(["setters", slug], pageHtml);
  });

  // 6. Pre-render Gyms & Teams
  const teamJobs: Array<{ cat: "gyms" | "teams"; slug: string; entity: TeamProfile; rank: number }> = [];
  for (const cat of ["gyms", "teams"] as const) {
    const list = data.teamsAggregated?.[cat]?.allTime || [];
    const tieRanks = computeTieAwareTeamRanks(list);
    const seen = new Set<string>();
    list.forEach((entity, idx) => {
      const slug = createSlug(entity.name || "");
      if (!slug || seen.has(slug)) return;
      seen.add(slug);
      teamJobs.push({ cat, slug, entity, rank: tieRanks[idx] || idx + 1 });
    });
  }
  console.log(`[prerender] Pre-rendering ${teamJobs.length} gyms & teams...`);
  await runWithConcurrency(teamJobs, 12, async ({ cat, slug, entity, rank }) => {
    const label = cat === "gyms" ? "GYM" : "TEAM";
    const pts = Number(entity.pts || 0).toFixed(2);
    const playersCount = Math.round(Number(entity.playersCount || entity.players?.length || 0));
    const runsCount = Math.round(Number(entity.runsCount || 0));
    const teamFlag = String(entity.flag || "").trim();
    const pureTeamTitle = `${teamFlag && teamFlag !== "🏳️" ? `${teamFlag} ` : ""}${entity.name.toUpperCase()}`;
    const title = `${entity.name.toUpperCase()} — ${label}`;
    const ogSubline = `MEMBERS: ${playersCount}${runsCount > 0 ? ` · RUNS: ${runsCount}` : ""}${entity.location ? ` · ${String(entity.location).toUpperCase()}` : ""}`;
    const desc = `Members: ${playersCount} | Score: ${pts} pts on Apex Speed Run.`;

    const mapImageDataUri = await getMapBackground(
      backdropLookup.getTeamCoords(entity),
      { cacheDir: ogBackdropCacheDir },
    );

    const ogFileName = `${cat}-${slug}.png`;
    const pngBuffer = await generateOgPngBuffer({
      title: pureTeamTitle,
      desc: ogSubline,
      eyebrow: cat === "gyms" ? "GYM STANDINGS" : "TEAM STANDINGS",
      fontData,
      stats: [
        { value: pts, label: "SCORE" },
        { value: `#${rank}`, label: "RANK" },
      ],
      mapImageDataUri,
      flagCacheDir: ogFlagCacheDir,
      onFlagCacheWrite,
      renderedCacheDir: ogRenderedCacheDir,
      activeRenderedFilenames,
      onRenderedCacheHit,
      onRenderedCacheWrite,
    });
    await fs.writeFile(path.join(ogDir, ogFileName), pngBuffer);

    const pageUrl = `${BASE_URL}/${cat}/${slug}`;
    sitemapUrls.push(pageUrl);
    const pageHtml = injectMetaTags(baseHtml, {
      title,
      ogTitle: pureTeamTitle,
      description: desc,
      canonicalUrl: pageUrl,
      ogImageUrl: `${BASE_URL}/og/${ogFileName}?v=${OG_IMAGE_CACHE_BUST}`,
      ogType: "website",
      ogImageWidth: MAPBOX_OG_WIDTH,
      ogImageHeight: MAPBOX_OG_HEIGHT,
      jsonLd: webAppJsonLd,
    });
    await writeStaticPage([cat, slug], pageHtml);
  });

  // 7. Pre-render Regions (unique countries)
  const regionMap = new Map<string, { name: string; courses: number; runs: number; flag: string }>();
  for (const c of data.masterCourseList || []) {
    const rawCountry = String(c.country || "").trim();
    if (!rawCountry || rawCountry.toUpperCase() === "UNKNOWN") continue;
    const fixed = fixCountryEntity(rawCountry, c.flag || "");
    const name = (fixed.name || rawCountry).trim();
    const slug = createSlug(name);
    if (!slug) continue;
    const existing = regionMap.get(slug) || {
      name,
      courses: 0,
      runs: 0,
      flag: fixed.flag && fixed.flag !== "🏳️" ? fixed.flag : "",
    };
    existing.courses += 1;
    existing.runs += Number(c.totalAllTimeRuns || c.totalRuns || 0);
    regionMap.set(slug, existing);
  }
  const regionEntries = Array.from(regionMap.entries());
  console.log(`[prerender] Pre-rendering ${regionEntries.length} regions...`);
  await runWithConcurrency(regionEntries, 12, async ([slug, reg]) => {
    const pureRegionTitle = `${reg.flag ? `${reg.flag} ` : ""}${reg.name.toUpperCase()}`;
    const title = `${pureRegionTitle} — APEX SPEED RUN`;
    const ogSubline = `COURSES: ${reg.courses} · VERIFIED RUNS: ${Math.round(reg.runs)}`;
    const desc = `Explore verified speed parkour courses and players in ${reg.name} on Apex Speed Run.`;
    const mapImageDataUri = await getMapBackground(
      backdropLookup.getCountryCoords(reg.name),
      { cacheDir: ogBackdropCacheDir },
    );

    const ogFileName = `region-${slug}.png`;
    const pngBuffer = await generateOgPngBuffer({
      title: pureRegionTitle,
      desc: ogSubline,
      eyebrow: "REGION",
      fontData,
      stats: [
        { value: String(reg.courses), label: "COURSES" },
        { value: String(Math.round(reg.runs)), label: "RUNS" },
      ],
      mapImageDataUri,
      flagCacheDir: ogFlagCacheDir,
      onFlagCacheWrite,
      renderedCacheDir: ogRenderedCacheDir,
      activeRenderedFilenames,
      onRenderedCacheHit,
      onRenderedCacheWrite,
    });
    await fs.writeFile(path.join(ogDir, ogFileName), pngBuffer);

    const pageUrl = `${BASE_URL}/regions/${slug}`;
    sitemapUrls.push(pageUrl);
    const pageHtml = injectMetaTags(baseHtml, {
      title,
      ogTitle: pureRegionTitle,
      description: desc,
      canonicalUrl: pageUrl,
      ogImageUrl: `${BASE_URL}/og/${ogFileName}?v=${OG_IMAGE_CACHE_BUST}`,
      ogType: "website",
      ogImageWidth: MAPBOX_OG_WIDTH,
      ogImageHeight: MAPBOX_OG_HEIGHT,
      jsonLd: webAppJsonLd,
    });
    await writeStaticPage(["regions", slug], pageHtml);
  });

  // 8. Write sitemap.xml & robots.txt + unified OG asset cache dirty marker
  const lastmod = deriveDatasetLastmod(data);
  const uniqueUrls = Array.from(new Set(sitemapUrls));
  const sitemapXml = buildSitemapXml(uniqueUrls, lastmod);
  const robotsTxt = buildRobotsTxt(BASE_URL);
  await Promise.all([
    fs.writeFile(path.join(DIST_DIR, "sitemap.xml"), sitemapXml, "utf8"),
    fs.writeFile(path.join(DIST_DIR, "robots.txt"), robotsTxt, "utf8"),
  ]);

  const prunedRenderedPngs = await pruneOrphanRenderedOgPngs(
    ogRenderedCacheDir,
    activeRenderedFilenames,
  );

  // Sync post-prerender dist/index.html MD5 revision into Workbox dist/sw.js so installed PWAs
  // immediately detect hourly prerendered KPI/CSP/meta updates instead of keeping the pre-prerender hash.
  try {
    const swPath = path.join(DIST_DIR, "sw.js");
    const [finalIndexBuf, swContent] = await Promise.all([
      fs.readFile(baseHtmlPath),
      fs.readFile(swPath, "utf8"),
    ]);
    const freshRevision = crypto
      .createHash("md5")
      .update(finalIndexBuf)
      .digest("hex");
    const updatedSw = swContent.replace(
      /(\{\s*url:\s*["']index\.html["']\s*,\s*revision:\s*["'])[a-f0-9]+(["']\s*\})/i,
      `$1${freshRevision}$2`,
    );
    if (updatedSw !== swContent) {
      await fs.writeFile(swPath, updatedSw, "utf8");
    }
  } catch {
    // dist/sw.js may be absent in custom non-PWA test invocations
  }

  const renderedDirty = ogRenderedWrites > 0 || prunedRenderedPngs > 0;
  const flagsDirty = flagNetworkWrites > 0;
  const ogAssetsDirty = backdropCacheDirty || flagsDirty || renderedDirty;

  await fs.mkdir(path.join(ROOT, ".cache"), { recursive: true });
  const syncDirtyMarker = async (filePath: string, isDirty: boolean) => {
    if (isDirty) {
      await fs.writeFile(filePath, `${Date.now()}\n`, "utf8");
    } else {
      await fs.unlink(filePath).catch(() => {});
    }
  };
  await Promise.all([
    syncDirtyMarker(ogBackdropsDirtyFile, backdropCacheDirty),
    syncDirtyMarker(ogFlagsDirtyFile, flagsDirty),
    syncDirtyMarker(ogRenderedDirtyFile, renderedDirty),
    syncDirtyMarker(healthySnapshotDirtyFile, healthySnapshotDirty),
    syncDirtyMarker(ogAssetsDirtyFile, ogAssetsDirty),
  ]);

  console.log(
    `[prerender] Done in ${((Date.now() - startTime) / 1000).toFixed(2)}s! Generated ${playerEntries.length} players (${writtenPlayerDetails} JSONs), ${allCourses.length} courses (${writtenCourseDetails} JSONs), ${setterEntries.length} setters, ${teamJobs.length} gyms/teams, ${regionEntries.length} regions, ${topLevelRoutes.length} top-level routes, OG PNG cache (${ogRenderedHits} hits, ${ogRenderedWrites} rendered, ${prunedRenderedPngs} pruned), ${flagNetworkWrites} new OG flags cached, snapshot.json (+br/gz), snapshot-directory.json (+br/gz), robots.txt, and sitemap.xml (${uniqueUrls.length} URLs).`,
  );
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
