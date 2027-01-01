import crypto from "crypto";
import zlib from "zlib";
import { promisify } from "util";
import {
  ACTIVE_SEASON_LABEL,
  normalizeName,
  createSlug,
  CONFIG,
  getCombinedFlags,
  formatOgLocation,
  fixCountryEntity,
  normalizeCountryName,
  isPlaceholderPlayer,
  isQualifiedTeam,
  matchesRegionTarget,
  normalizeDivisionParam,
  createTimeoutSignal,
  safeDecodeSegment,
} from "./lib/asr-utils.ts";
import { computeAllState } from "./lib/asr-data-compute.ts";
import {
  dehydrateSnapshot,
  serializeDirectorySnapshot,
  buildPlayerDetailPayload,
  buildCourseDetailPayload,
  isDegradedSnapshotUpdate,
  validateSheetCsvPayload,
  type PlayerDetailPayload,
  type CourseDetailPayload,
} from "./lib/asr-snapshot.ts";
import {
  buildWebAppJsonLd,
  buildVideoLabJsonLd,
  buildPersonJsonLd,
  buildCourseJsonLd,
  buildSitemapXml,
  deriveDatasetLastmod,
  normalizeOrigin,
  buildEntityBackdropLookup,
  computeTieAwareTeamRanks,
  type EntityBackdropLookup,
} from "./lib/asr-seo.ts";
import type { ComputedASRState, CourseData, PlayerProfile } from "./types.ts";

const gzipAsync = promisify(zlib.gzip);
const brotliAsync = promisify(zlib.brotliCompress);

export interface MetaData {
  title: string;
  ogTitle?: string;
  ogHeadline?: string;
  ogSubline?: string;
  ogEyebrow?: string;
  description: string;
  ogType?: "player" | "course";
  ogStats?: { value: string; label: string }[];
  ogMapCoords?: [number, number] | null;
  jsonLd?: Record<string, unknown>;
  notFound?: boolean;
  noIndex?: boolean;
}

export interface SnapshotBundle {
  state: ComputedASRState;
  json: string;
  gzipBuffer: Buffer;
  brotliBuffer: Buffer;
  etag: string;
  directoryJson: string;
  directoryGzipBuffer: Buffer;
  directoryBrotliBuffer: Buffer;
  directoryEtag: string;
  lastUpdated: number;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const KNOWN_STATIC_ROUTES = new Set([
  "",
  "home",
  "rankings",
  "stats",
  "courses",
  "map",
  "submit",
  "hof",
  "wof",
  "lab",
  "studio",
  "annotator",
  "players",
  "setters",
  "teams",
  "gyms",
  "regions",
]);

const KNOWN_ENTITY_SECTIONS = new Set([
  "players",
  "courses",
  "map",
  "setters",
  "teams",
  "gyms",
  "regions",
]);

const MAX_DYNAMIC_ROUTE_SLUG_LENGTH = 160;
// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;

export function isKnownAppRoute(urlPath: string): boolean {
  const cleanedPath = String(urlPath || "").replace(/^\/+|\/+$/g, "");
  if (!cleanedPath) return true;
  if (cleanedPath === "admin/annotator") return true;
  const parts = cleanedPath.split("/");
  const section = parts[0] || "";
  if (parts.length === 1) return KNOWN_STATIC_ROUTES.has(section);
  if (parts.length === 2) {
    if (!KNOWN_ENTITY_SECTIONS.has(section)) return false;
    const rawSlug = parts[1]?.trim() || "";
    if (!rawSlug || rawSlug.length > MAX_DYNAMIC_ROUTE_SLUG_LENGTH) return false;
    let decodedSlug: string;
    try {
      decodedSlug = decodeURIComponent(rawSlug).trim();
    } catch {
      return false;
    }
    if (
      !decodedSlug ||
      decodedSlug.length > MAX_DYNAMIC_ROUTE_SLUG_LENGTH ||
      CONTROL_CHAR_RE.test(decodedSlug) ||
      decodedSlug === "." ||
      decodedSlug === ".." ||
      decodedSlug.includes("..") ||
      decodedSlug.includes("/") ||
      decodedSlug.includes("\\")
    ) {
      return false;
    }
    return true;
  }
  return false;
}

let cachedData: ComputedASRState | null = null;
let cachedBundle: SnapshotBundle | null = null;
let lastFetchTime = 0;
let inflightFetch: Promise<ComputedASRState> | null = null;
let degradedFallbacks = 0;
let lastDegradedReason: string | null = null;
const sitemapCache = new Map<string, { xml: string; etag: string }>();

async function buildSnapshotBundle(state: ComputedASRState): Promise<SnapshotBundle> {
  const json = JSON.stringify(dehydrateSnapshot(state));
  const rawBuf = Buffer.from(json, "utf8");
  const directoryJson = JSON.stringify(serializeDirectorySnapshot(state));
  const dirBuf = Buffer.from(directoryJson, "utf8");

  const [gzipBuffer, brotliBuffer, directoryGzipBuffer, directoryBrotliBuffer] =
    await Promise.all([
      gzipAsync(rawBuf, { level: 6 }),
      brotliAsync(rawBuf, {
        params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
      }),
      gzipAsync(dirBuf, { level: 6 }),
      brotliAsync(dirBuf, {
        params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
      }),
    ]);

  const hash = crypto.createHash("sha1").update(json).digest("hex").slice(0, 16);
  const dirHash = crypto
    .createHash("sha1")
    .update(directoryJson)
    .digest("hex")
    .slice(0, 16);

  sitemapCache.clear();

  return {
    state,
    json,
    gzipBuffer,
    brotliBuffer,
    etag: `"asr-${hash}"`,
    directoryJson,
    directoryGzipBuffer,
    directoryBrotliBuffer,
    directoryEtag: `"asr-${dirHash}-dir"`,
    lastUpdated: Date.now(),
  };
}

async function fetchSheets(): Promise<ComputedASRState> {
  const getProxyUrl = (gid: string) =>
    `https://docs.google.com/spreadsheets/d/${CONFIG.SPREADSHEET_ID}/gviz/tq?tqx=out:csv&gid=${gid}`;

  const fetchWithRetry = async (url: string, label: string) => {
    for (let i = 0; i < 3; i++) {
      try {
        const res = await fetch(url, {
          headers: { "User-Agent": "Mozilla/5.0" },
          signal: createTimeoutSignal(15000),
        });
        if (res.ok) {
          const text = await res.text();
          if (validateSheetCsvPayload(text, label).valid) {
            return text;
          }
        }
      } catch {
        // retry
      }
    }
    return "";
  };

  const [mensCsv, womensCsv, liveCsv, setsCsv] = await Promise.all([
    fetchWithRetry(getProxyUrl(CONFIG.SHEET_GIDS.MENS), "MENS"),
    fetchWithRetry(getProxyUrl(CONFIG.SHEET_GIDS.WOMENS), "WOMENS"),
    fetchWithRetry(getProxyUrl(CONFIG.SHEET_GIDS.LIVE), "LIVE"),
    fetchWithRetry(getProxyUrl(CONFIG.SHEET_GIDS.SETS), "SETS"),
  ]);

  const hasTotalError = !mensCsv && !womensCsv && !liveCsv;
  const hasPartialError = !hasTotalError && (!mensCsv || !womensCsv || !liveCsv || !setsCsv);

  if (hasTotalError && cachedData) {
    degradedFallbacks++;
    lastDegradedReason = "All upstream Google Sheets CSV fetches failed";
    lastFetchTime = Date.now() - CACHE_TTL_MS + 60_000;
    return cachedData;
  }

  const parsedState = computeAllState({
    rM: mensCsv,
    rF: womensCsv,
    rLive: liveCsv,
    rSet: setsCsv,
    hasTotalError,
    hasPartialError,
  }) as unknown as ComputedASRState;

  const guard = isDegradedSnapshotUpdate(cachedData, parsedState);
  if (guard.degraded && cachedData) {
    degradedFallbacks++;
    lastDegradedReason = guard.reason || "Degraded snapshot update rejected";
    console.warn("[meta-injector] Rejected degraded server snapshot refresh:", guard.reason);
    lastFetchTime = Date.now() - CACHE_TTL_MS + 60_000;
    return cachedData;
  }

  cachedData = parsedState;
  lastFetchTime = Date.now();
  cachedBundle = await buildSnapshotBundle(parsedState);
  return cachedData;
}

function triggerRefresh(): Promise<ComputedASRState> {
  if (!inflightFetch) {
    inflightFetch = fetchSheets().finally(() => {
      inflightFetch = null;
    });
  }
  return inflightFetch;
}

async function ensureCachedData(): Promise<ComputedASRState | null> {
  const isStale = Date.now() - lastFetchTime > CACHE_TTL_MS;
  if (!cachedData) {
    try {
      return await triggerRefresh();
    } catch (e) {
      console.error("Meta fetch failed", e);
      return null;
    }
  }
  if (isStale) {
    triggerRefresh().catch((e) => console.error("Background sheet refresh failed", e));
  }
  return cachedData;
}

export function warmSnapshotCache(): void {
  ensureCachedData().catch((e) =>
    console.error("Startup snapshot warm-up failed:", e),
  );
}

export function getSnapshotHealth() {
  return {
    loaded: Boolean(cachedBundle),
    warmed: Boolean(cachedBundle && cachedData),
    players: cachedBundle?.state.data?.length ?? 0,
    courses: cachedBundle?.state.masterCourseList?.length ?? 0,
    etag: cachedBundle?.etag ?? null,
    directoryEtag: cachedBundle?.directoryEtag ?? null,
    degraded: Boolean(lastDegradedReason),
    degradedFallbacks,
    lastDegradedReason,
    lastUpdated: cachedBundle
      ? new Date(cachedBundle.lastUpdated).toISOString()
      : null,
  };
}

export async function getSnapshotBundle(opts?: {
  forceRefresh?: boolean;
}): Promise<SnapshotBundle | null> {
  const data = opts?.forceRefresh
    ? await triggerRefresh().catch((e) => {
        console.error("Forced snapshot refresh failed:", e);
        return cachedData;
      })
    : await ensureCachedData();
  if (!data) return null;
  if (!cachedBundle || cachedBundle.state !== data) {
    cachedBundle = await buildSnapshotBundle(data);
  }
  return cachedBundle;
}

export async function getDynamicSitemap(
  origin = "https://apexspeedrun.com",
): Promise<{ xml: string; etag: string } | null> {
  const bundle = await getSnapshotBundle();
  if (!bundle) return null;
  const base = normalizeOrigin(origin);
  const cacheKey = `${base}|${bundle.etag}`;
  const cached = sitemapCache.get(cacheKey);
  if (cached) return cached;

  const urls: string[] = [
    `${base}/`,
    `${base}/rankings`,
    `${base}/setters`,
    `${base}/courses`,
    `${base}/lab`,
  ];

  const seenPlayers = new Set<string>();
  for (const p of [
    ...(bundle.state.data || []),
    ...(bundle.state.season26Data || []),
    ...Object.values(bundle.state.atMet || {}),
  ]) {
    if (!p?.name || isPlaceholderPlayer(p.name)) continue;
    const slug = createSlug(p.name);
    if (!slug || seenPlayers.has(slug)) continue;
    seenPlayers.add(slug);
    urls.push(`${base}/players/${slug}`);
  }

  for (const courseStr of Object.keys(bundle.state.cMet || {})) {
    const slug = createSlug(courseStr);
    if (slug) urls.push(`${base}/courses/${slug}`);
  }

  const seenSetters = new Set<string>();
  for (const setter of bundle.state.settersWithImpact || []) {
    const slug = createSlug(setter.name || "");
    if (!slug || seenSetters.has(slug)) continue;
    seenSetters.add(slug);
    urls.push(`${base}/setters/${slug}`);
  }

  for (const cat of ["gyms", "teams"] as const) {
    const seen = new Set<string>();
    for (const entity of bundle.state.teamsAggregated?.[cat]?.allTime || []) {
      const slug = createSlug(entity.name || "");
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      urls.push(`${base}/${cat}/${slug}`);
    }
  }

  const seenRegions = new Set<string>();
  for (const course of bundle.state.masterCourseList || []) {
    const rawCountry = String(course.country || "").trim();
    if (!rawCountry || rawCountry.toUpperCase() === "UNKNOWN") continue;
    const fixed = fixCountryEntity(rawCountry, course.flag || "");
    const slug = createSlug((fixed.name || rawCountry).trim());
    if (!slug || seenRegions.has(slug)) continue;
    seenRegions.add(slug);
    urls.push(`${base}/regions/${slug}`);
  }

  const lastmod = deriveDatasetLastmod(bundle.state);
  const xml = buildSitemapXml(urls, lastmod);
  const hash = crypto.createHash("sha1").update(xml).digest("hex").slice(0, 16);
  const entry = { xml, etag: `"asr-sm-${hash}"` };
  if (sitemapCache.size > 16) sitemapCache.clear();
  sitemapCache.set(cacheKey, entry);
  return entry;
}

export async function getPlayerDetailBySlug(slug: string): Promise<PlayerDetailPayload | null> {
  const data = await ensureCachedData();
  if (!data) return null;
  return buildPlayerDetailPayload(data, slug);
}

export async function getCourseDetailBySlug(slug: string): Promise<CourseDetailPayload | null> {
  const data = await ensureCachedData();
  if (!data) return null;
  return buildCourseDetailPayload(data, slug);
}

const backdropLookupCache = new WeakMap<ComputedASRState, EntityBackdropLookup>();

function getBackdropLookup(state: ComputedASRState): EntityBackdropLookup {
  let cached = backdropLookupCache.get(state);
  if (!cached) {
    cached = buildEntityBackdropLookup(state);
    backdropLookupCache.set(state, cached);
  }
  return cached;
}

export function resolvePageMeta(
  state: ComputedASRState | null,
  urlPath: string,
  searchParams: URLSearchParams,
  origin = "https://apexspeedrun.com",
): MetaData {
  const baseTitle = "APEX SPEED RUN";
  const baseDesc = "Open-source global speed parkour leaderboards, Locomotive Quotient (LQ) rankings, and verified outdoor courses.";
  const defaultJsonLd = buildWebAppJsonLd(origin, state?.kpiStats ?? null);

  let title = baseTitle;
  let ogTitle: string | undefined;
  let ogHeadline: string | undefined;
  let ogSubline: string | undefined;
  let ogEyebrow: string | undefined;
  let description = baseDesc;
  let ogType: "player" | "course" | undefined;
  let ogStats: { value: string; label: string }[] | undefined;
  let ogMapCoords: [number, number] | null = null;
  let jsonLd: Record<string, unknown> = defaultJsonLd;
  let notFound = false;

  try {
    const cleanedPath = urlPath.replace(/^\/+|\/+$/g, "");
    const parts = cleanedPath ? cleanedPath.split("/") : [""];
    const section = parts[0] || "";
    const rawEvent = searchParams.get("eventType");
    const eventType: "all-time" | "2026" = normalizeDivisionParam(rawEvent);

    if (cleanedPath === "lab" || (parts.length === 1 && section === "lab")) {
      return {
        title: "ASR VIDEO LAB — APEX SPEED RUN",
        ogTitle: "ASR VIDEO LAB",
        ogHeadline: "ASR VIDEO LAB",
        ogSubline: "STOPWATCH / MULTI-CLIP COMPARE / CHECKPOINTS",
        ogEyebrow: "VIDEO LAB",
        description:
          "Frame-accurate speed parkour run timer, 2-to-4 clip synchronized run comparison, and course checkpoint overlay lab by Apex Speed Run.",
        ogStats: [
          { value: "60FPS", label: "FRAME TIMER" },
          { value: "4-UP", label: "RUN COMPARE" },
        ],
        jsonLd: buildVideoLabJsonLd(origin),
        notFound: false,
        noIndex: false,
      };
    }

    if (
      cleanedPath === "studio" ||
      cleanedPath === "admin/annotator" ||
      (parts.length === 1 && (section === "studio" || section === "annotator"))
    ) {
      return {
        title: "ASR VIDEO LAB — APEX SPEED RUN",
        ogTitle: "ASR VIDEO LAB",
        ogHeadline: "ASR VIDEO LAB",
        ogSubline: "STOPWATCH / MULTI-CLIP COMPARE / CHECKPOINTS",
        ogEyebrow: "VIDEO LAB",
        description:
          "Frame-accurate speed parkour run timer, 2-to-4 clip synchronized run comparison, and course checkpoint overlay lab by Apex Speed Run.",
        jsonLd: buildVideoLabJsonLd(origin),
        notFound: false,
        noIndex: true,
      };
    }

    if (
      !KNOWN_STATIC_ROUTES.has(section) ||
      parts.length > 2 ||
      (parts.length === 2 && !KNOWN_ENTITY_SECTIONS.has(section))
    ) {
      return {
        title: "PAGE NOT FOUND — APEX SPEED RUN",
        ogTitle: "PAGE NOT FOUND",
        ogHeadline: "PAGE NOT FOUND",
        ogSubline: "APEX SPEED RUN",
        description: "The requested page could not be found on Apex Speed Run.",
        jsonLd: defaultJsonLd,
        notFound: true,
        noIndex: true,
      };
    }

    if (parts.length === 1) {
      const kpi = state?.kpiStats;
      const totalPlayers = Number(kpi?.players ?? state?.data?.length ?? 0);
      const totalCourses = Number(kpi?.courses ?? state?.masterCourseList?.length ?? 0);
      const totalRuns = Number(kpi?.runs ?? 0);
      const totalCountries = Number(kpi?.countries ?? 0);
      const globalOgStats =
        totalCourses > 0 || totalPlayers > 0
          ? [
              { value: String(totalCourses), label: "COURSES" },
              { value: String(totalPlayers), label: "PLAYERS" },
              { value: String(totalRuns), label: "RUNS" },
              { value: String(totalCountries), label: "COUNTRIES" },
            ]
          : undefined;

      if (section === "" || section === "home") {
        ogTitle = "APEX SPEED RUN";
        ogHeadline = "APEX SPEED RUN";
        ogEyebrow = "GLOBAL LEAGUE";
        ogSubline = "OPEN-SOURCE SPEED PARKOUR LEAGUE";
        ogStats = globalOgStats;
        if (totalCourses > 0 && totalPlayers > 0) {
          description = `Global speed parkour leaderboards, ${totalCourses} verified courses, and ${totalPlayers} players across ${totalCountries} countries.`;
        }
      } else if (section === "rankings" || section === "stats") {
        title = "GLOBAL RANKINGS — APEX SPEED RUN";
        ogTitle = "GLOBAL RANKINGS";
        ogHeadline = "GLOBAL RANKINGS";
        ogEyebrow = "LEADERBOARDS";
        ogSubline = "PLAYERS / SETTERS / GYMS / TEAMS";
        ogStats = globalOgStats;
        description =
          totalPlayers > 0
            ? `Official Locomotive Quotient (LQ) rankings for ${totalPlayers} speed parkour players, setters, teams, and gyms.`
            : "Global speed parkour leaderboards, Locomotive Quotient (LQ) ratings, setters, teams, and regions.";
      } else if (section === "setters") {
        title = "COURSE SETTERS — APEX SPEED RUN";
        ogTitle = "COURSE SETTERS";
        ogHeadline = "COURSE SETTERS";
        ogEyebrow = "COURSE ARCHITECTS";
        ogSubline = "RANKED BY COMMUNITY IMPACT & VERIFIED SETS";
        ogStats = globalOgStats;
        description =
          totalCourses > 0
            ? `Official course setter leaderboard ranked by verified community impact and total sets across ${totalCourses} courses.`
            : "Verified speed parkour course setters ranked by community impact and total sets.";
      } else if (section === "courses" || section === "map") {
        title = "COURSES & MAP — APEX SPEED RUN";
        ogTitle = "COURSES & MAP";
        ogHeadline = "COURSE MAP & DIRECTORY";
        ogEyebrow = "GLOBAL DIRECTORY";
        ogSubline =
          totalCourses > 0
            ? `${totalCourses} VERIFIED OUTDOOR COURSES / ${totalCountries} COUNTRIES`
            : "VERIFIED OUTDOOR SPEED PARKOUR COURSES";
        ogStats = globalOgStats;
        description =
          totalCourses > 0
            ? `Explore ${totalCourses} verified outdoor speed parkour courses across ${totalCountries} countries with GPS coordinates and course records.`
            : "Explore verified outdoor speed parkour courses worldwide with GPS coordinates and course records.";
      } else if (section === "submit") {
        title = "SUBMIT RUN OR COURSE — APEX SPEED RUN";
        ogTitle = "SUBMIT RUN OR COURSE";
        ogHeadline = "SUBMIT RUN OR COURSE";
        ogEyebrow = "PUBLIC AUDIT";
        ogSubline = "VERIFIED VIDEO PROOF / OPEN GLOBAL AUDIT";
        ogStats = globalOgStats;
        description =
          totalCountries > 0
            ? `Submit verified speed parkour run footage or new outdoor course landmarks across ${totalCountries} countries.`
            : "Log a verified speed parkour run or submit a new outdoor course.";
      } else if (section === "hof" || section === "wof") {
        title = "HALL OF FAME — APEX SPEED RUN";
        ogTitle = "HALL OF FAME";
        ogHeadline = "HALL OF FAME";
        ogEyebrow = "ALL-TIME RECORDS";
        ogSubline = "ALL-TIME RECORDS / MEDAL TABLE / STREAK LEADERS";
        ogStats = globalOgStats;
        description =
          totalRuns > 0
            ? `All-time speed parkour record holders, country medal table, and streak leaders across ${totalRuns} verified runs.`
            : "All-time speed parkour records, country medal table, and streak leaders.";
      } else if (section === "players") {
        title = "PLAYERS — APEX SPEED RUN";
        ogTitle = "GLOBAL PLAYERS";
        ogHeadline = "GLOBAL PLAYERS";
        ogEyebrow = "ATHLETE DIRECTORY";
        ogSubline = "LOCOMOTIVE QUOTIENT (LQ) STANDINGS";
        ogStats = globalOgStats;
        description =
          totalPlayers > 0
            ? `Official Locomotive Quotient (LQ) directory for ${totalPlayers} verified speed parkour players worldwide.`
            : "Official Locomotive Quotient (LQ) directory for verified speed parkour players.";
      } else if (section === "teams" || section === "gyms") {
        const isGymsDir = section === "gyms";
        title = `${isGymsDir ? "GYMS" : "TEAMS"} — APEX SPEED RUN`;
        ogTitle = isGymsDir ? "GYM STANDINGS" : "TEAM STANDINGS";
        ogHeadline = ogTitle;
        ogEyebrow = "TOP-5 SQUAD SCORE";
        ogSubline = "RANKED BY QUALIFIED ACTIVE SQUAD LQ";
        ogStats = globalOgStats;
        description = isGymsDir
          ? "Global speed parkour gym standings ranked by Top-5 active squad Locomotive Quotient (LQ)."
          : "Global speed parkour team standings ranked by Top-5 active squad Locomotive Quotient (LQ).";
      } else if (section === "regions") {
        title = "REGIONS & COUNTRIES — APEX SPEED RUN";
        ogTitle = "GLOBAL REGIONS";
        ogHeadline = "GLOBAL REGIONS";
        ogEyebrow = "WORLD DIRECTORY";
        ogSubline =
          totalCountries > 0
            ? `${totalCountries} COUNTRIES / VERIFIED OUTDOOR COURSES`
            : "COUNTRIES & CITIES DIRECTORY";
        ogStats = globalOgStats;
        description =
          totalCountries > 0
            ? `Explore verified speed parkour courses, players, and medal standings across ${totalCountries} countries.`
            : "Explore verified speed parkour courses, players, and medal standings by country and city.";
      }
      return {
        title,
        ogTitle,
        ogHeadline,
        ogSubline,
        ogEyebrow,
        description,
        ogType,
        ogStats,
        ogMapCoords,
        jsonLd,
        notFound,
      };
    }

    if (!state) {
      return {
        title: baseTitle,
        ogTitle: baseTitle,
        ogHeadline: baseTitle,
        ogSubline: "SPEED PARKOUR LEADERBOARDS & COURSE MAP",
        ogEyebrow: "GLOBAL LEAGUE",
        description: baseDesc,
        jsonLd: defaultJsonLd,
      };
    }

    const backdropLookup = getBackdropLookup(state);

    const decodedSegment = safeDecodeSegment(parts[1]);
    if (!decodedSegment) {
      return {
        title: "PAGE NOT FOUND — APEX SPEED RUN",
        ogTitle: "PAGE NOT FOUND",
        ogHeadline: "PAGE NOT FOUND",
        description: "The requested page could not be found on Apex Speed Run.",
        jsonLd: defaultJsonLd,
        notFound: true,
      };
    }
    const slug = normalizeName(decodedSegment);
    const rawSlug = createSlug(decodedSegment);

    if (section === "players") {
      const isAllTime = eventType === "all-time";
      const rankData = isAllTime
        ? state.data || []
        : state.season26Data || [];
      const matchPlayer = (p: PlayerProfile) =>
        Boolean(slug) &&
        (normalizeName(p.name || "") === slug ||
          (Boolean(rawSlug) && createSlug(p.name || "") === rawSlug));
      const seasonPlayer = !isAllTime ? rankData.find(matchPlayer) : undefined;
      const player =
        seasonPlayer ||
        rankData.find(matchPlayer) ||
        (state.data || []).find(matchPlayer) ||
        (slug ? state.atMet?.[slug] : undefined) ||
        Object.values(state.atMet || {}).find(matchPlayer);

      if (!player) {
        return {
          title: "PLAYER NOT FOUND — APEX SPEED RUN",
          ogTitle: "PLAYER NOT FOUND",
          ogHeadline: "PLAYER NOT FOUND",
          description: "This player profile could not be found on Apex Speed Run.",
          jsonLd: defaultJsonLd,
          notFound: true,
        };
      }

      const flags = getCombinedFlags(player).trim();
      const titlePrefix = flags ? `${flags} ` : "";
      title = `${titlePrefix}${player.name.toUpperCase()}`;
      ogTitle = title;
      ogHeadline = title;
      ogEyebrow = isAllTime ? "PLAYER PROFILE" : `${ACTIVE_SEASON_LABEL} SEASON`;

      const leaderboards = isAllTime
        ? state.playerLB_AT
        : state.playerLB_2026;
      const gender = player.gender || "M";
      const pKey = player.pKey || normalizeName(player.name || "");
      const lbRank = leaderboards?.[gender]?.[pKey]?.rank;
      const rank = lbRank || "UR";
      const effectiveRating = isAllTime
        ? player.rating
        : seasonPlayer?.rating;
      const rating = effectiveRating ? effectiveRating.toFixed(2) : "0.00";
      const gym =
        player.homeGym && player.homeGym !== CONFIG.FALLBACKS.UNAFFILIATED
          ? player.homeGym
          : player.countryName && player.countryName !== CONFIG.FALLBACKS.UNKNOWN_LOCATION
            ? player.countryName
            : "Unknown Location";

      const coursesCount = player.courses || 0;
      const runsCount = player.runs || 0;
      const winsCount = player.wins || 0;
      const firesCount = isAllTime
        ? player.allTimeFireCount || 0
        : player.season26FireCount || 0;

      let newDesc = `Courses: ${coursesCount} | Runs: ${runsCount}`;
      if (winsCount > 0) newDesc += ` | CR: ${winsCount}`;
      if (firesCount > 0) newDesc += ` | 🔥 ${firesCount}`;

      if (isAllTime) {
        description = newDesc;
      } else {
        description = `${ACTIVE_SEASON_LABEL} Season: ${rating} LQ | Rank: ${rank || "UR"} | Gym: ${gym}`;
      }
      ogSubline = description;

      const setterData = (state.settersWithImpact || []).find(
        (s) => normalizeName(s.name) === slug,
      );
      const setsCount = setterData?.sets || 0;
      const impactCount = setterData?.impact || 0;

      ogType = "player";
      ogStats = [
        { value: rating, label: "LQ" },
        { value: rank === "UR" ? "UR" : `#${rank}`, label: "RANK" },
      ];

      if (setsCount > 0) {
        ogStats.push({ value: setsCount.toString(), label: "SETS" });
      }
      if (impactCount > 0) {
        ogStats.push({ value: impactCount.toString(), label: "IMPACT" });
      }

      ogMapCoords =
        backdropLookup.getPlayerCoords(pKey) ||
        backdropLookup.getPlayerCoords(player.name);

      jsonLd = buildPersonJsonLd(origin, {
        name: player.name,
        slug: createSlug(player.name),
        role: "player",
        countryName: player.countryName,
        homeGym: player.homeGym,
        igHandle: player.igHandle,
        description,
      });
    } else if (section === "courses" || section === "map") {
      const masterCourse = (state.masterCourseList || []).find(
        (c) =>
          normalizeName(c.name || "") === slug ||
          (Boolean(rawSlug) && createSlug(c.name || "") === rawSlug),
      );
      const courseStr =
        masterCourse?.name?.toUpperCase() ||
        Object.keys(state.cMet || {}).find(
          (c) =>
            normalizeName(c) === slug ||
            (Boolean(rawSlug) && createSlug(c) === rawSlug),
        );

      if (!courseStr) {
        return {
          title: "COURSE NOT FOUND — APEX SPEED RUN",
          ogTitle: "COURSE NOT FOUND",
          ogHeadline: "COURSE NOT FOUND",
          description: "This speed parkour course could not be found on Apex Speed Run.",
          jsonLd: defaultJsonLd,
          notFound: true,
        };
      }

      const cMetInfo = state.cMet?.[courseStr];
      const courseInfo: CourseData = {
        ...(cMetInfo || {}),
        ...(masterCourse || {}),
        name: masterCourse?.name || cMetInfo?.name || courseStr,
      };
      const flags = getCombinedFlags(courseInfo).trim();
      const titlePrefix = flags ? `${flags} ` : "";
      const pureCourseTitle = `${titlePrefix}${courseStr.toUpperCase()}`;
      title = `${pureCourseTitle} SPEED RUN`;
      ogTitle = pureCourseTitle;
      ogHeadline = pureCourseTitle;

      const isAllTime = eventType === "all-time";
      ogEyebrow = isAllTime ? "SPEED COURSE" : `${ACTIVE_SEASON_LABEL} COURSE`;
      const leaderboards = isAllTime ? state.lbAT : state.lbSeason26;

      let mBest = Infinity;
      let fBest = Infinity;

      if (leaderboards) {
        const mData = leaderboards.M?.[courseStr] || {};
        const fData = leaderboards.F?.[courseStr] || {};

        const mTimes = Object.values(mData);
        const fTimes = Object.values(fData);

        if (mTimes.length) mBest = Math.min(...mTimes);
        if (fTimes.length) fBest = Math.min(...fTimes);
      }

      const locStr = formatOgLocation(courseInfo);
      description = `📍 ${locStr}`;
      ogSubline = description;
      ogType = "course";
      const mLabel = isAllTime ? "MEN'S CR" : `${ACTIVE_SEASON_LABEL} (M)`;
      const fLabel = isAllTime ? "WOMEN'S CR" : `${ACTIVE_SEASON_LABEL} (W)`;
      ogStats = [
        { value: mBest !== Infinity ? mBest.toFixed(2) : "--", label: mLabel },
        { value: fBest !== Infinity ? fBest.toFixed(2) : "--", label: fLabel },
      ];
      ogMapCoords = courseInfo.parsedCoords || null;

      jsonLd = buildCourseJsonLd(origin, {
        name: courseInfo.name,
        slug: createSlug(courseInfo.name),
        city: courseInfo.city,
        stateProv: courseInfo.stateProv,
        country: courseInfo.country,
        length: courseInfo.length,
        elevation: courseInfo.elevation,
        mRecord: mBest !== Infinity ? mBest : null,
        fRecord: fBest !== Infinity ? fBest : null,
        parsedCoords: courseInfo.parsedCoords || null,
        description: `${courseInfo.name} Speed Run in ${locStr}.`,
      });
    } else if (section === "setters") {
      const setter =
        state.setterMet?.[slug] ||
        (state.settersWithImpact || []).find(
          (s) =>
            normalizeName(s.name || "") === slug ||
            (Boolean(rawSlug) && createSlug(s.name || "") === rawSlug),
        );
      if (!setter) {
        return {
          title: "SETTER NOT FOUND — APEX SPEED RUN",
          ogTitle: "SETTER NOT FOUND",
          ogHeadline: "SETTER NOT FOUND",
          description: "This course setter profile could not be found on Apex Speed Run.",
          jsonLd: defaultJsonLd,
          notFound: true,
        };
      }
      const setterFlags = getCombinedFlags(setter).trim();
      const pureSetterTitle = `${setterFlags ? `${setterFlags} ` : ""}${setter.name.toUpperCase()}`;
      const setsCount = Math.round(Number(setter.sets || 0));
      const impactCount = Math.round(Number(setter.impact || 0));
      const leadsCount = Math.round(Number(setter.leads || 0));
      title = `${setter.name.toUpperCase()} — COURSE SETTER`;
      ogTitle = pureSetterTitle;
      ogHeadline = pureSetterTitle;
      ogEyebrow = "COURSE SETTER";
      ogSubline = `SETS: ${setsCount} / IMPACT: ${impactCount} / LEADS: ${leadsCount}`;
      description = `Sets: ${setsCount} | Impact: ${impactCount} verified runs on Apex Speed Run.`;
      ogType = "player";
      ogStats = [
        { value: String(setsCount), label: "SETS" },
        { value: String(impactCount), label: "IMPACT" },
      ];
      ogMapCoords = backdropLookup.getSetterCoords(setter.name);
      jsonLd = buildPersonJsonLd(origin, {
        name: setter.name,
        slug: createSlug(setter.name),
        role: "setter",
        countryName: setter.countryName,
        homeGym: setter.homeGym,
        igHandle: setter.igHandle,
        description,
      });
    } else if (section === "teams" || section === "gyms") {
      const gymsList =
        state.teamsAggregated?.gyms?.allTime || state.teamList_gyms_AT || [];
      const teamsList =
        state.teamsAggregated?.teams?.allTime || state.teamList_teams_AT || [];
      const matchTeam = (t: { name?: string }) =>
        normalizeName(t.name || "") === slug ||
        (Boolean(rawSlug) && createSlug(t.name || "") === rawSlug);

      const primaryList = section === "gyms" ? gymsList : teamsList;
      const secondaryList = section === "gyms" ? teamsList : gymsList;
      let activeList = primaryList;
      let matchedIdx = primaryList.findIndex(matchTeam);
      let isGym = section === "gyms";
      if (matchedIdx < 0) {
        matchedIdx = secondaryList.findIndex(matchTeam);
        activeList = secondaryList;
        isGym = section !== "gyms";
      }
      const team = matchedIdx >= 0 ? activeList[matchedIdx] : undefined;
      if (!team) {
        return {
          title: "TEAM NOT FOUND — APEX SPEED RUN",
          ogTitle: "TEAM NOT FOUND",
          ogHeadline: "TEAM NOT FOUND",
          description: "This team or gym could not be found on Apex Speed Run.",
          jsonLd: defaultJsonLd,
          notFound: true,
        };
      }
      const membersCount = Math.round(
        Number(team.playersCount || team.players?.length || 0),
      );
      const teamQualified = isQualifiedTeam(membersCount);
      const qualifiedTeams = activeList.filter((t) =>
        isQualifiedTeam(Number(t.playersCount || t.players?.length || 0)),
      );
      const qualifiedIdx = teamQualified
        ? qualifiedTeams.findIndex(matchTeam)
        : -1;
      const tieRanks = computeTieAwareTeamRanks(qualifiedTeams);
      const teamRankLabel =
        teamQualified && qualifiedIdx >= 0
          ? `#${tieRanks[qualifiedIdx] || qualifiedIdx + 1}`
          : "UR";
      const teamFlag = String(team.flag || "").trim();
      const pureTeamTitle = `${teamFlag && teamFlag !== "🏳️" ? `${teamFlag} ` : ""}${team.name.toUpperCase()}`;
      const ptsStr = Number(team.pts || 0).toFixed(2);
      const runsCount = Math.round(Number(team.runsCount || 0));

      title = `${team.name.toUpperCase()} — APEX SPEED RUN`;
      ogTitle = pureTeamTitle;
      ogHeadline = pureTeamTitle;
      ogEyebrow = isGym ? "GYM STANDINGS" : "TEAM STANDINGS";
      ogSubline = `MEMBERS: ${membersCount}${runsCount > 0 ? ` / RUNS: ${runsCount}` : ""}${team.location ? ` / ${String(team.location).toUpperCase()}` : ""}`;
      description = `Members: ${membersCount} | Top-5 Squad Score: ${ptsStr} pts on Apex Speed Run.`;
      ogStats = [
        { value: ptsStr, label: "SCORE" },
        { value: teamRankLabel, label: "RANK" },
      ];
      ogMapCoords = backdropLookup.getTeamCoords(team);
    } else if (section === "regions") {
      const regionQuery = decodedSegment.replace(/-/g, " ").trim();
      const slugCountry = normalizeName(normalizeCountryName(regionQuery));
      const matchesCountry = (rawCountry: string, flag?: string) => {
        if (!rawCountry) return false;
        const fixedCountry = fixCountryEntity(rawCountry, flag || "").name;
        const canonicalCountry = normalizeCountryName(rawCountry);
        return (
          normalizeName(rawCountry) === slug ||
          normalizeName(fixedCountry) === slug ||
          (Boolean(slugCountry) && normalizeName(canonicalCountry) === slugCountry)
        );
      };
      const matchingCourses = (state.masterCourseList || []).filter((c) => {
        const rawCountry = String(c.country || "").trim();
        return (
          matchesCountry(rawCountry, c.flag) ||
          normalizeName(c.city || "") === slug ||
          (Boolean(regionQuery) &&
            matchesRegionTarget(
              { name: regionQuery },
              c as unknown as Record<string, unknown>,
            ))
        );
      });
      const matchedCourse = matchingCourses[0];
      const matchedPlayer = (state.data || []).find((p) => {
        const rawCountry = String(p.countryName || "").trim();
        return (
          matchesCountry(rawCountry, p.flag) ||
          (Boolean(regionQuery) &&
            matchesRegionTarget(
              { name: regionQuery },
              p as unknown as Record<string, unknown>,
            ))
        );
      });
      if (!matchedCourse && !matchedPlayer) {
        return {
          title: "REGION NOT FOUND — APEX SPEED RUN",
          ogTitle: "REGION NOT FOUND",
          ogHeadline: "REGION NOT FOUND",
          description: "This region could not be found on Apex Speed Run.",
          jsonLd: defaultJsonLd,
          notFound: true,
        };
      }
      let regionName = decodedSegment;
      let isCityMatch = false;
      let regionFlag = "";
      if (matchedCourse && normalizeName(matchedCourse.city || "") === slug && matchedCourse.city) {
        regionName = matchedCourse.city;
        isCityMatch = true;
        const fixed = fixCountryEntity(matchedCourse.country || "", matchedCourse.flag || "");
        regionFlag = fixed.flag && fixed.flag !== "🏳️" ? fixed.flag : "";
      } else if (matchedCourse?.country) {
        const canonical = normalizeCountryName(matchedCourse.country);
        const fixed = fixCountryEntity(matchedCourse.country, matchedCourse.flag || "");
        regionName = (canonical || fixed.name || matchedCourse.country).trim();
        regionFlag = fixed.flag && fixed.flag !== "🏳️" ? fixed.flag : "";
      } else if (matchedPlayer?.countryName) {
        const canonical = normalizeCountryName(matchedPlayer.countryName);
        const fixed = fixCountryEntity(matchedPlayer.countryName, matchedPlayer.flag || "");
        regionName = (canonical || fixed.name || matchedPlayer.countryName).trim();
        regionFlag = fixed.flag && fixed.flag !== "🏳️" ? fixed.flag : "";
      }
      const regionCoursesCount = matchingCourses.length;
      const regionRunsCount = matchingCourses.reduce(
        (sum, c) => sum + Number(c.totalAllTimeRuns || c.totalRuns || 0),
        0,
      );
      const pureRegionTitle = `${regionFlag ? `${regionFlag} ` : ""}${regionName.toUpperCase()}`;
      title = `${regionName.toUpperCase()} — APEX SPEED RUN`;
      ogTitle = pureRegionTitle;
      ogHeadline = pureRegionTitle;
      ogEyebrow = isCityMatch ? "CITY DIRECTORY" : "REGION";
      ogSubline =
        regionCoursesCount > 0
          ? `COURSES: ${regionCoursesCount} / VERIFIED RUNS: ${Math.round(regionRunsCount)}`
          : "VERIFIED SPEED PARKOUR REGION";
      description = `Explore verified speed parkour courses and players in ${regionName} on Apex Speed Run.`;
      if (regionCoursesCount > 0) {
        ogStats = [
          { value: String(regionCoursesCount), label: "COURSES" },
          { value: String(Math.round(regionRunsCount)), label: "RUNS" },
        ];
      }
      ogMapCoords =
        backdropLookup.getCountryCoords(regionName) ||
        matchedCourse?.parsedCoords ||
        null;
    } else {
      notFound = true;
      title = "PAGE NOT FOUND — APEX SPEED RUN";
      ogTitle = "PAGE NOT FOUND";
      ogHeadline = "PAGE NOT FOUND";
      description = "The requested page could not be found on Apex Speed Run.";
    }
  } catch (e) {
    console.error("Meta evaluation error", e);
  }

  return {
    title,
    ogTitle,
    ogHeadline,
    ogSubline,
    ogEyebrow,
    description,
    ogType,
    ogStats,
    ogMapCoords,
    jsonLd,
    notFound,
  };
}

function isStaticTopLevelPath(urlPath: string): boolean {
  const cleanedPath = urlPath.replace(/^\/+|\/+$/g, "");
  if (
    cleanedPath === "lab" ||
    cleanedPath === "studio" ||
    cleanedPath === "admin/annotator"
  ) {
    return true;
  }
  const parts = cleanedPath ? cleanedPath.split("/") : [""];
  return parts.length === 1;
}

export async function getPageMeta(
  urlPath: string,
  searchParams: URLSearchParams,
  origin = "https://apexspeedrun.com",
  opts?: { nonBlocking?: boolean },
): Promise<MetaData> {
  if (!cachedData && (opts?.nonBlocking || isStaticTopLevelPath(urlPath))) {
    warmSnapshotCache();
    return resolvePageMeta(null, urlPath, searchParams, origin);
  }
  const data = await ensureCachedData();
  return resolvePageMeta(data, urlPath, searchParams, origin);
}
