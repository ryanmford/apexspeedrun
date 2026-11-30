import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import {
  normalizeName,
  createSlug,
  CONFIG,
  getCombinedFlags,
  formatOgLocation,
} from "../src/lib/asr-utils.ts";
import { computeAllState } from "../src/lib/asr-data-compute.ts";
import {
  dehydrateSnapshot,
  serializeDirectorySnapshot,
  buildPlayerDetailPayload,
  buildCourseDetailPayload,
} from "../src/lib/asr-snapshot.ts";
import {
  injectMetaTags,
  buildWebAppJsonLd,
  buildPersonJsonLd,
  buildCourseJsonLd,
  buildRobotsTxt,
  buildSitemapXml,
} from "../src/lib/asr-seo.ts";
import {
  getOgFontData,
  getMapBackground,
  getMapBackgroundWithMeta,
  pruneOrphanOgBackdrops,
  generateOgPngBuffer,
  MAPBOX_OG_WIDTH,
  MAPBOX_OG_HEIGHT,
} from "../src/lib/asr-og.ts";
import type { ComputedASRState, CourseData, PlayerProfile } from "../src/types.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.join(__dirname, "..");
const DIST_DIR = path.join(ROOT, "dist");

const SPREADSHEET_ID = CONFIG.SPREADSHEET_ID;
const GIDS = CONFIG.SHEET_GIDS;
const BASE_URL = (process.env.APP_URL || "https://apexspeedrun.com").replace(/\/+$/, "");

async function fetchWithRetry(url: string, retries = 2): Promise<string> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
      return await res.text();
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
    fetchWithRetry(getUrl(GIDS.MENS)),
    fetchWithRetry(getUrl(GIDS.WOMENS)),
    fetchWithRetry(getUrl(GIDS.LIVE)),
    fetchWithRetry(getUrl(GIDS.SETS)),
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

async function run() {
  const startTime = Date.now();
  console.log("[prerender] Starting static prerender & snapshot generation...");

  const fontData = await getOgFontData(ROOT);
  await fs.rm(path.join(DIST_DIR, "assets", "aistudio"), {
    recursive: true,
    force: true,
  });
  const baseHtmlPath = path.join(DIST_DIR, "index.html");
  const baseHtml = await fs.readFile(baseHtmlPath, "utf8");

  const data = await fetchSheets();

  const ogDir = path.join(DIST_DIR, "og");
  const playersDataDir = path.join(DIST_DIR, "data", "players");
  const coursesDataDir = path.join(DIST_DIR, "data", "courses");
  await Promise.all([
    fs.mkdir(ogDir, { recursive: true }),
    fs.mkdir(playersDataDir, { recursive: true }),
    fs.mkdir(coursesDataDir, { recursive: true }),
  ]);

  // 1. Write static precomputed snapshots (.nojekyll + compact snapshot + lean directory snapshot)
  const compactSnapshot = dehydrateSnapshot(data);
  const directorySnapshot = serializeDirectorySnapshot(data);
  await Promise.all([
    fs.writeFile(path.join(DIST_DIR, ".nojekyll"), "", "utf8"),
    fs.writeFile(path.join(DIST_DIR, "snapshot.json"), JSON.stringify(compactSnapshot), "utf8"),
    fs.writeFile(
      path.join(DIST_DIR, "snapshot-directory.json"),
      JSON.stringify(directorySnapshot),
      "utf8",
    ),
  ]);

  // 2. Inject WebApplication JSON-LD into root index.html & 404.html
  const webAppJsonLd = buildWebAppJsonLd(BASE_URL, data.kpiStats ?? null);
  const rootHtml = injectMetaTags(baseHtml, {
    title: "APEX SPEED RUN",
    description: "FINDING THE FASTEST HUMANS IRL 🌎 🌍 🌏",
    canonicalUrl: `${BASE_URL}/`,
    ogImageUrl: `${BASE_URL}/apexspeedrun.png`,
    ogImageWidth: MAPBOX_OG_WIDTH,
    ogImageHeight: MAPBOX_OG_HEIGHT,
    jsonLd: webAppJsonLd,
  });
  const notFoundHtml = injectMetaTags(baseHtml, {
    title: "PAGE NOT FOUND — APEX SPEED RUN",
    description: "THE REQUESTED PAGE COULD NOT BE FOUND ON APEX SPEED RUN.",
    canonicalUrl: `${BASE_URL}/404.html`,
    ogImageUrl: `${BASE_URL}/apexspeedrun.png`,
    ogImageWidth: MAPBOX_OG_WIDTH,
    ogImageHeight: MAPBOX_OG_HEIGHT,
    noIndex: true,
    jsonLd: webAppJsonLd,
  });
  await Promise.all([
    fs.writeFile(baseHtmlPath, rootHtml, "utf8"),
    fs.writeFile(path.join(DIST_DIR, "404.html"), notFoundHtml, "utf8"),
  ]);

  const allCourses = Object.keys(data.cMet || {});
  const ogBackdropCacheDir = path.join(ROOT, ".cache", "og-backdrops");
  const ogBackdropDirtyFile = path.join(ROOT, ".cache", "og-backdrops.dirty");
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
  if (backdropCacheDirty) {
    await fs.mkdir(path.dirname(ogBackdropDirtyFile), { recursive: true });
    await fs.writeFile(ogBackdropDirtyFile, `${Date.now()}\n`, "utf8");
  } else {
    await fs.unlink(ogBackdropDirtyFile).catch(() => {});
  }
  console.log(
    `[prerender] Mapbox OG backdrops: ${backdropDiskHits} disk hits, ${backdropNetworkFetches} fetched, ${prunedBackdrops} pruned${backdropAuthBlocked > 0 ? `, ${backdropAuthBlocked} skipped (auth-blocked)` : ""}.`,
  );

  // 3. Pre-render Players (HTML + OG PNG + Per-Player Static JSON)
  const players = [...(data.openData || []), ...(data.season26Data || []), ...(data.data || [])];
  const uniquePlayers = new Map<string, PlayerProfile>();
  players.forEach((p) => {
    if (p.name) uniquePlayers.set(createSlug(p.name), p);
  });

  const playerEntries = Array.from(uniquePlayers.entries());
  const sitemapUrls: string[] = [
    `${BASE_URL}/`,
    `${BASE_URL}/home`,
    `${BASE_URL}/rankings`,
    `${BASE_URL}/courses`,
    `${BASE_URL}/hof`,
  ];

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
    if (winsCount > 0) desc += ` | Wins: ${winsCount}`;
    if (firesCount > 0) desc += ` | 🔥 ${firesCount}`;

    const ogFileName = `player-${slug}.png`;
    const ogFilePath = path.join(ogDir, ogFileName);

    const stats = [
      { value: rating, label: "LQ" },
      { value: rank === "UR" ? "UR" : `#${rank}`, label: "RANK" },
    ];

    const pKey = player.pKey || normalizeName(player.name);
    const completedCourses: string[] = [];
    for (const c of allCourses) {
      if (
        data.lbAT?.M?.[c]?.[pKey] ||
        data.lbAT?.F?.[c]?.[pKey] ||
        data.lbSeason26?.M?.[c]?.[pKey] ||
        data.lbSeason26?.F?.[c]?.[pKey]
      ) {
        completedCourses.push(c);
      }
    }
    const representativeCourse =
      completedCourses.find((c) => data.cMet?.[c]?.parsedCoords) ||
      (completedCourses.length > 0 ? completedCourses[0] : null);
    const mapImageDataUri = await getMapBackground(
      representativeCourse && data.cMet?.[representativeCourse]
        ? data.cMet[representativeCourse].parsedCoords || null
        : null,
      { cacheDir: ogBackdropCacheDir },
    );

    const pngBuffer = await generateOgPngBuffer({
      title,
      desc,
      fontData,
      type: "player",
      stats,
      mapImageDataUri,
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
    }

    const ogImageUrl = `${BASE_URL}/og/${ogFileName}`;
    const pageUrl = `${BASE_URL}/players/${slug}`;
    sitemapUrls.push(pageUrl);

    const pageHtml = injectMetaTags(baseHtml, {
      title,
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

    const playerDir = path.join(DIST_DIR, "players", slug);
    await fs.mkdir(playerDir, { recursive: true });
    await fs.writeFile(path.join(playerDir, "index.html"), pageHtml, "utf8");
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
    const title = `${titlePrefix}${courseStr.toUpperCase()} SPEED RUN`;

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
      { value: mBest !== Infinity ? mBest.toFixed(2) : "--", label: "MEN'S WR" },
      { value: fBest !== Infinity ? fBest.toFixed(2) : "--", label: "WOMEN'S WR" },
    ];

    const mapImageDataUri = await getMapBackground(courseInfo.parsedCoords || null, {
      cacheDir: ogBackdropCacheDir,
    });
    const pngBuffer = await generateOgPngBuffer({
      title,
      desc,
      fontData,
      type: "course",
      stats,
      mapImageDataUri,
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

    const ogImageUrl = `${BASE_URL}/og/${ogFileName}`;
    const pageUrl = `${BASE_URL}/courses/${slug}`;
    sitemapUrls.push(pageUrl);

    const pageHtml = injectMetaTags(baseHtml, {
      title,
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

    const courseDir = path.join(DIST_DIR, "courses", slug);
    await fs.mkdir(courseDir, { recursive: true });
    await fs.writeFile(path.join(courseDir, "index.html"), pageHtml, "utf8");
  });

  // 5. Write sitemap.xml & robots.txt
  const lastmod = new Date().toISOString().split("T")[0];
  const uniqueUrls = Array.from(new Set(sitemapUrls));
  const sitemapXml = buildSitemapXml(uniqueUrls, lastmod);
  const robotsTxt = buildRobotsTxt(BASE_URL);
  await Promise.all([
    fs.writeFile(path.join(DIST_DIR, "sitemap.xml"), sitemapXml, "utf8"),
    fs.writeFile(path.join(DIST_DIR, "robots.txt"), robotsTxt, "utf8"),
  ]);

  console.log(
    `[prerender] Done in ${((Date.now() - startTime) / 1000).toFixed(2)}s! Generated ${playerEntries.length} players (${writtenPlayerDetails} JSONs), ${allCourses.length} courses (${writtenCourseDetails} JSONs), snapshot.json, snapshot-directory.json, robots.txt, and sitemap.xml (${uniqueUrls.length} URLs).`,
  );
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
