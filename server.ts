import express from "express";
import crypto from "crypto";
import path from "path";
import fs from "fs/promises";
import zlib from "zlib";
import { promisify } from "util";
import {
  getPageMeta,
  getSnapshotBundle,
  getSnapshotHealth,
  getDynamicSitemap,
  isKnownAppRoute,
  warmSnapshotCache,
  getPlayerDetailBySlug,
  getCourseDetailBySlug,
} from "./src/meta-injector.ts";
import {
  resolveTrustedRequestOrigin,
  isValidSheetGid,
  buildCanonicalQueryString,
  buildProductionCsp,
  extractInlineScriptHashes,
  shouldIncludeFrameAncestorsForHost,
  isHttpsForwardedProto,
  isPrivateOrLoopbackHost,
} from "./src/lib/server-utils.ts";
import {
  createTimeoutSignal,
  fixCountryEntity,
  getCourseRating,
} from "./src/lib/asr-utils.ts";
import { validateSheetCsvPayload } from "./src/lib/asr-snapshot.ts";
import {
  injectMetaTags,
  injectHomeHeroPreload,
  buildRobotsTxt,
  normalizeOrigin,
} from "./src/lib/asr-seo.ts";
import {
  OgImageCache,
  getOgFontData,
  getMapBackground,
  generateOgPngBuffer,
  OG_IMAGE_CACHE_BUST,
  OG_RENDER_TEMPLATE_VERSION,
  MAPBOX_OG_WIDTH,
  MAPBOX_OG_HEIGHT,
} from "./src/lib/asr-og.ts";
import {
  getDirectUploadCapabilities,
  getConfiguredUploadPublicOrigin,
  initiateDirectVideoUpload,
  finalizeGoogleDriveUpload,
  renameGoogleDriveUploadedFile,
} from "./src/lib/direct-upload.ts";
import {
  createSubmissionId,
  extractCoordsFromMapsUrl,
  extractGoogleDriveFileId,
  formatLocalIsoDate,
  isAllowedAppsScriptWebhookUrl,
  isAllowedGoogleMapsUrl,
  isAllowedSocialRedirectUrl,
  parseAndFormatCoordinates,
  parseAndValidateRunTime,
  sanitizeSheetCell,
  validateAndNormalizeVideoUrl,
} from "./src/lib/submission-utils.ts";

const gzipAsync = promisify(zlib.gzip);
const brotliAsync = promisify(zlib.brotliCompress);

const ogCache = new OgImageCache(500, 24 * 1024 * 1024);
const SPREADSHEET_ID =
  process.env.SPREADSHEET_ID || "1DcLZyAO2QZij_176vsC7_rWWTVbxwt8X9Jw7YWM_7j4";

const SAFE_SLUG_PATTERN = /^[a-z0-9-]{1,200}$/i;

function createSlidingWindowRateLimit(opts: {
  windowMs: number;
  maxRequests: number;
  message: string;
  maxTrackedIps?: number;
}) {
  const buckets = new Map<string, number[]>();
  const maxTracked = opts.maxTrackedIps ?? 10_000;
  const retryAfterSec = String(Math.max(1, Math.ceil(opts.windowMs / 1000)));

  return (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const now = Date.now();
    const timestamps = (buckets.get(ip) || []).filter(
      (t) => now - t < opts.windowMs,
    );
    if (timestamps.length >= opts.maxRequests) {
      res.setHeader("Retry-After", retryAfterSec);
      return res.status(429).send(opts.message);
    }
    timestamps.push(now);
    buckets.set(ip, timestamps);
    if (buckets.size > maxTracked) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey) buckets.delete(oldestKey);
    }
    return next();
  };
}

// Sliding-window in-memory rate limits
const ogRateLimit = createSlidingWindowRateLimit({
  windowMs: 60_000,
  maxRequests: 40,
  message: "Too many OG image requests",
});

const sheetProxyRateLimit = createSlidingWindowRateLimit({
  windowMs: 60_000,
  maxRequests: 60,
  message: "Too many sheet proxy requests",
});

function createTokenBucketChecker(opts: { windowMs: number; maxRequests: number }) {
  const buckets = new Map<string, number[]>();
  const retryAfterSec = Math.max(1, Math.ceil(opts.windowMs / 1000));
  return {
    allow(key: string): { allowed: boolean; retryAfterSec: number } {
      const now = Date.now();
      const timestamps = (buckets.get(key) || []).filter((t) => now - t < opts.windowMs);
      if (timestamps.length >= opts.maxRequests) {
        return { allowed: false, retryAfterSec };
      }
      timestamps.push(now);
      buckets.set(key, timestamps);
      if (buckets.size > 10_000) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey) buckets.delete(oldestKey);
      }
      return { allowed: true, retryAfterSec };
    },
  };
}

const snapshotRefreshRateLimiter = createTokenBucketChecker({ windowMs: 60_000, maxRequests: 3 });
const adminRefreshRateLimiter = createTokenBucketChecker({ windowMs: 60_000, maxRequests: 25 });
const submitIpRateLimiter = createTokenBucketChecker({ windowMs: 10 * 60_000, maxRequests: 30 });
const submitActorRateLimiter = createTokenBucketChecker({ windowMs: 10 * 60_000, maxRequests: 6 });
const uploadInitRateLimiter = createTokenBucketChecker({ windowMs: 10 * 60_000, maxRequests: 15 });
const uploadChunkRateLimiter = createTokenBucketChecker({ windowMs: 10 * 60_000, maxRequests: 360 });
const uploadInvalidRelayIpLimiter = createTokenBucketChecker({ windowMs: 10 * 60_000, maxRequests: 40 });
const uploadCompleteRateLimiter = createTokenBucketChecker({ windowMs: 10 * 60_000, maxRequests: 45 });
const mapResolveRateLimiter = createTokenBucketChecker({ windowMs: 60_000, maxRequests: 25 });
const videoExpandRateLimiter = createTokenBucketChecker({ windowMs: 60_000, maxRequests: 25 });

const PRIMARY_SITE_ORIGIN = "https://apexspeedrun.com";
const CHUNK_RELAY_SECRET = (() => {
  const seed =
    String(process.env.APPS_SCRIPT_SECRET || "").trim() ||
    String(process.env.R2_SECRET_ACCESS_KEY || "").trim() ||
    String(process.env.GDRIVE_CLIENT_SECRET || "").trim();
  return seed
    ? crypto.createHmac("sha256", seed).update("asr-chunk-relay-v1").digest()
    : crypto.randomBytes(32);
})();
const CHUNK_RELAY_TTL_MS = 60 * 60_000;

function constantTimeTokenMatch(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const h1 = crypto.createHash("sha256").update(provided).digest();
  const h2 = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(h1, h2);
}

function getClientIp(req: express.Request): string {
  return req.ip || req.socket?.remoteAddress || "unknown";
}

function isValidGoogleDriveUploadSessionUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return false;
    if (parsed.hostname.toLowerCase() !== "www.googleapis.com") return false;
    if (!parsed.pathname.startsWith("/upload/drive/v3/files")) return false;
    return Boolean(parsed.searchParams.get("upload_id"));
  } catch {
    return false;
  }
}

function signChunkRelayToken(uploadUrl: string): string {
  const payloadB64 = Buffer.from(
    JSON.stringify({ u: uploadUrl, exp: Date.now() + CHUNK_RELAY_TTL_MS }),
    "utf-8",
  ).toString("base64url");
  const sigB64 = crypto
    .createHmac("sha256", CHUNK_RELAY_SECRET)
    .update(payloadB64)
    .digest("base64url");
  return `${payloadB64}.${sigB64}`;
}

function verifyChunkRelayToken(token: string): string | null {
  const trimmed = token.trim();
  const dotIdx = trimmed.indexOf(".");
  if (dotIdx <= 0 || dotIdx >= trimmed.length - 1) return null;
  const payloadB64 = trimmed.slice(0, dotIdx);
  const providedSig = trimmed.slice(dotIdx + 1);
  const expectedSig = crypto
    .createHmac("sha256", CHUNK_RELAY_SECRET)
    .update(payloadB64)
    .digest("base64url");
  if (!constantTimeTokenMatch(providedSig, expectedSig)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf-8")) as {
      u?: string;
      exp?: number;
    };
    if (
      !decoded ||
      typeof decoded.u !== "string" ||
      typeof decoded.exp !== "number" ||
      Date.now() > decoded.exp ||
      !isValidGoogleDriveUploadSessionUrl(decoded.u)
    ) {
      return null;
    }
    return decoded.u;
  } catch {
    return null;
  }
}

interface UpstreamCapabilitiesSnapshot {
  origin: string;
  fetchedAt: number;
  data: {
    webhookConfigured: boolean;
    directUpload: boolean;
    provider: "r2" | "gdrive" | null;
    publicOrigin: string | null;
    maxBytes: number;
    maxMb: number;
  };
}

const DEFAULT_UPSTREAM_SUBMIT_ORIGIN = "https://apexspeedrun.onrender.com";
const UPSTREAM_CAPABILITIES_TTL_MS = 5 * 60_000;
let upstreamCapabilitiesCache: UpstreamCapabilitiesSnapshot | null = null;
let upstreamCapabilitiesInFlight: Promise<UpstreamCapabilitiesSnapshot["data"] | null> | null =
  null;

function resolveUpstreamSubmitOrigin(req?: express.Request): string | null {
  if (
    process.env.DISABLE_UPSTREAM_SUBMIT_RELAY === "1" ||
    Boolean(process.env.RENDER) ||
    Boolean(process.env.VITEST)
  ) {
    return null;
  }
  const rawCandidate = String(
    process.env.UPSTREAM_SUBMIT_ORIGIN || DEFAULT_UPSTREAM_SUBMIT_ORIGIN,
  ).trim();
  if (!rawCandidate) return null;
  const candidate = normalizeOrigin(rawCandidate);
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:") return null;
    if (isPrivateOrLoopbackHost(parsed.hostname)) return null;
    const upstreamHost = parsed.host.toLowerCase();
    if (req) {
      const reqOrigin = resolveTrustedRequestOrigin({
        forwardedHost: req.headers["x-forwarded-host"],
        host: req.headers.host,
        envOrigin: process.env.SITE_ORIGIN || null,
        fallbackOrigin: PRIMARY_SITE_ORIGIN,
      });
      if (new URL(reqOrigin).host.toLowerCase() === upstreamHost) return null;
    }
    const appUrlOrigin = normalizeOrigin(String(process.env.APP_URL || "").trim());
    if (appUrlOrigin && new URL(appUrlOrigin).host.toLowerCase() === upstreamHost) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

async function parseUpstreamRelayPayload(
  upstreamResp: Response,
  fallbackError: string,
): Promise<Record<string, unknown>> {
  const text = await upstreamResp.text().catch(() => "");
  if (text.trim()) {
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        if (!upstreamResp.ok && typeof record.error !== "string") {
          return { ...record, ok: false, error: fallbackError };
        }
        return record;
      }
    } catch {
      // ignore non-JSON gateway HTML error pages
    }
  }
  return upstreamResp.ok ? { ok: true } : { ok: false, error: fallbackError };
}

async function getUpstreamSubmitCapabilities(
  upstreamOrigin: string,
): Promise<UpstreamCapabilitiesSnapshot["data"] | null> {
  const now = Date.now();
  if (
    upstreamCapabilitiesCache &&
    upstreamCapabilitiesCache.origin === upstreamOrigin &&
    now - upstreamCapabilitiesCache.fetchedAt < UPSTREAM_CAPABILITIES_TTL_MS
  ) {
    return upstreamCapabilitiesCache.data;
  }
  if (upstreamCapabilitiesInFlight) return upstreamCapabilitiesInFlight;
  const run = (async () => {
    try {
      const resp = await fetch(`${upstreamOrigin}/api/submit/capabilities`, {
        method: "GET",
        headers: { Origin: PRIMARY_SITE_ORIGIN },
        signal: AbortSignal.timeout(60_000),
      });
      if (!resp.ok) return upstreamCapabilitiesCache?.data ?? null;
      const json = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
      if (!json || typeof json.directUpload !== "boolean") {
        return upstreamCapabilitiesCache?.data ?? null;
      }
      const fallbackCaps = getDirectUploadCapabilities();
      const data: UpstreamCapabilitiesSnapshot["data"] = {
        webhookConfigured: Boolean(json.webhookConfigured),
        directUpload: json.directUpload,
        provider: json.provider === "gdrive" || json.provider === "r2" ? json.provider : null,
        publicOrigin: typeof json.publicOrigin === "string" ? json.publicOrigin : null,
        maxBytes: typeof json.maxBytes === "number" ? json.maxBytes : fallbackCaps.maxBytes,
        maxMb: typeof json.maxMb === "number" ? json.maxMb : fallbackCaps.maxMb,
      };
      upstreamCapabilitiesCache = {
        origin: upstreamOrigin,
        fetchedAt: Date.now(),
        data,
      };
      return data;
    } catch {
      return upstreamCapabilitiesCache?.data ?? null;
    } finally {
      upstreamCapabilitiesInFlight = null;
    }
  })();
  upstreamCapabilitiesInFlight = run;
  return run;
}

function getRequestSearchParams(
  query: express.Request["query"],
): URLSearchParams {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([k, v]) => {
    if (typeof v === "string") params.set(k, v);
    else if (Array.isArray(v) && typeof v[0] === "string") params.set(k, v[0]);
  });
  return params;
}

function getRequestOrigin(req: express.Request): string {
  return resolveTrustedRequestOrigin({
    forwardedHost: req.headers["x-forwarded-host"],
    host: req.headers.host,
    envOrigin: process.env.SITE_ORIGIN || process.env.APP_URL,
    fallbackOrigin: "https://apexspeedrun.com",
  });
}

function etagMatches(req: express.Request, etag: string): boolean {
  const raw = req.headers["if-none-match"];
  if (!raw || typeof raw !== "string") return false;
  const cleanTarget = etag.replace(/^W\//, "").trim();
  return raw.split(",").some((candidate) => {
    const trimmed = candidate.trim();
    return trimmed === "*" || trimmed.replace(/^W\//, "") === cleanTarget;
  });
}

interface CompressedEntityEntry {
  raw: string;
  gzip: Buffer;
  brotli: Buffer;
}

const ENTITY_LRU_MAX = 200;
let entityCacheSnapTag = "";
const entityCompressedCache = new Map<string, CompressedEntityEntry>();

async function getOrCompressEntity(
  snapTag: string,
  key: string,
  buildRaw: () => string,
): Promise<CompressedEntityEntry> {
  if (entityCacheSnapTag !== snapTag) {
    entityCompressedCache.clear();
    entityCacheSnapTag = snapTag;
  }
  const existing = entityCompressedCache.get(key);
  if (existing) {
    entityCompressedCache.delete(key);
    entityCompressedCache.set(key, existing);
    return existing;
  }
  const raw = buildRaw();
  const buf = Buffer.from(raw, "utf8");
  const [gzip, brotli] = await Promise.all([
    gzipAsync(buf, { level: 6 }),
    brotliAsync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }),
  ]);
  const entry: CompressedEntityEntry = { raw, gzip, brotli };
  if (entityCompressedCache.size >= ENTITY_LRU_MAX) {
    const oldestKey = entityCompressedCache.keys().next().value;
    if (oldestKey) entityCompressedCache.delete(oldestKey);
  }
  entityCompressedCache.set(key, entry);
  return entry;
}

interface CachedSsrHtmlEntry extends CompressedEntityEntry {
  statusCode: number;
  etag: string;
}

const SSR_HTML_LRU_MAX = 256;
let ssrHtmlCacheSnapTag = "";
const ssrHtmlCache = new Map<string, CachedSsrHtmlEntry>();

async function getOrBuildSsrHtml(
  snapTag: string,
  cacheKey: string,
  buildHtml: () => Promise<{ html: string; statusCode: number }>,
): Promise<CachedSsrHtmlEntry> {
  if (ssrHtmlCacheSnapTag !== snapTag) {
    ssrHtmlCache.clear();
    ssrHtmlCacheSnapTag = snapTag;
  }
  const existing = ssrHtmlCache.get(cacheKey);
  if (existing) {
    ssrHtmlCache.delete(cacheKey);
    ssrHtmlCache.set(cacheKey, existing);
    return existing;
  }
  const { html, statusCode } = await buildHtml();
  const buf = Buffer.from(html, "utf8");
  const digest = crypto
    .createHash("sha1")
    .update(`${snapTag}|${cacheKey}`)
    .update(buf)
    .digest("base64url")
    .slice(0, 24);
  const etag = `W/"ssr-${digest}"`;
  const [gzip, brotli] = await Promise.all([
    gzipAsync(buf, { level: 6 }),
    brotliAsync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }),
  ]);
  const entry: CachedSsrHtmlEntry = { raw: html, gzip, brotli, statusCode, etag };
  if (ssrHtmlCache.size >= SSR_HTML_LRU_MAX) {
    const oldestKey = ssrHtmlCache.keys().next().value;
    if (oldestKey) ssrHtmlCache.delete(oldestKey);
  }
  ssrHtmlCache.set(cacheKey, entry);
  return entry;
}

async function sendCompressedPayload(
  req: express.Request,
  res: express.Response,
  opts: {
    raw: string | Buffer;
    gzip?: Buffer;
    brotli?: Buffer;
    contentType: string;
    etag?: string;
    cacheControl: string;
    statusCode?: number;
  },
) {
  if (opts.etag) {
    res.setHeader("ETag", opts.etag);
  }
  res.setHeader("Cache-Control", opts.cacheControl);
  res.setHeader("Vary", "Accept-Encoding");

  if (opts.etag && etagMatches(req, opts.etag)) {
    return res.status(304).end();
  }

  const status = opts.statusCode ?? 200;
  res.setHeader("Content-Type", opts.contentType);
  const acceptEncoding = String(req.headers["accept-encoding"] || "");
  if (acceptEncoding.includes("br")) {
    const compressed =
      opts.brotli ||
      (await brotliAsync(
        typeof opts.raw === "string" ? Buffer.from(opts.raw, "utf8") : opts.raw,
        { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } },
      ));
    res.setHeader("Content-Encoding", "br");
    return res.status(status).send(compressed);
  }
  if (acceptEncoding.includes("gzip")) {
    const compressed =
      opts.gzip ||
      (await gzipAsync(
        typeof opts.raw === "string" ? Buffer.from(opts.raw, "utf8") : opts.raw,
        { level: 6 },
      ));
    res.setHeader("Content-Encoding", "gzip");
    return res.status(status).send(compressed);
  }
  return res.status(status).send(opts.raw);
}

function createCompressedStaticMiddleware(distPath: string) {
  const resolvedBase = path.resolve(distPath);
  const contentTypes: Record<string, string> = {
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".html": "text/html; charset=utf-8",
    ".xml": "application/xml; charset=utf-8",
    ".woff2": "font/woff2",
  };

  return async (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const ext = path.extname(req.path).toLowerCase();
    const mime = contentTypes[ext];
    if (!mime) return next();

    const acceptEncoding = String(req.headers["accept-encoding"] || "");
    const relPath = req.path.replace(/^\/+/, "");
    const resolvedFile = path.resolve(resolvedBase, relPath);
    if (!resolvedFile.startsWith(resolvedBase + path.sep)) {
      return next();
    }

    const candidates: Array<{ suffix: string; encoding: string }> = [];
    if (acceptEncoding.includes("br")) {
      candidates.push({ suffix: ".br", encoding: "br" });
    }
    if (acceptEncoding.includes("gzip")) {
      candidates.push({ suffix: ".gz", encoding: "gzip" });
    }

    for (const candidate of candidates) {
      const encodedPath = `${resolvedFile}${candidate.suffix}`;
      if (!encodedPath.startsWith(resolvedBase + path.sep)) continue;
      try {
        await fs.access(encodedPath);
        res.setHeader("Content-Encoding", candidate.encoding);
        res.setHeader("Content-Type", mime);
        res.setHeader("Vary", "Accept-Encoding");
        if (
          req.path.endsWith("service-worker.js") ||
          req.path.endsWith("sw.js") ||
          req.path.endsWith("manifest.json")
        ) {
          res.setHeader("Cache-Control", "no-store");
        } else if (req.path.startsWith("/assets/") || req.path.startsWith("/fonts/")) {
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        } else if (ext === ".json") {
          res.setHeader(
            "Cache-Control",
            "public, max-age=300, stale-while-revalidate=600",
          );
        } else {
          res.setHeader("Cache-Control", "public, max-age=3600");
        }
        return res.sendFile(encodedPath);
      } catch {
        // precompressed sidecar not present
      }
    }

    return next();
  };
}

async function startServer() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  const PORT = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === "production";

  const distPath = path.join(process.cwd(), "dist");
  let cachedIndexHtml = "";
  let productionCsp = "";
  let productionFrameLockedCsp = "";
  let indexHtmlPromise: Promise<string> | null = null;

  const resolveRequestProductionCsp = (req: express.Request): string => {
    if (!productionCsp) return "";
    return shouldIncludeFrameAncestorsForHost(
      req.headers.host,
      req.headers["x-forwarded-host"],
    )
      ? productionFrameLockedCsp || productionCsp
      : productionCsp;
  };

  const ensureProductionIndexHtml = (): Promise<string> => {
    if (!isProd) return Promise.resolve("");
    if (cachedIndexHtml) return Promise.resolve(cachedIndexHtml);
    if (!indexHtmlPromise) {
      indexHtmlPromise = fs
        .readFile(path.join(distPath, "index.html"), "utf-8")
        .then((html) => {
          cachedIndexHtml = html;
          const hashes = extractInlineScriptHashes(html);
          productionCsp = buildProductionCsp(hashes, {
            uploadPublicOrigin: getConfiguredUploadPublicOrigin(),
            includeFrameAncestors: false,
          });
          productionFrameLockedCsp = buildProductionCsp(hashes, {
            uploadPublicOrigin: getConfiguredUploadPublicOrigin(),
            includeFrameAncestors: true,
          });
          return html;
        })
        .catch((err) => {
          console.error("Failed to load dist/index.html:", err);
          return "";
        })
        .finally(() => {
          indexHtmlPromise = null;
        });
    }
    return indexHtmlPromise;
  };

  if (isProd) {
    void ensureProductionIndexHtml();
  }

  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=(self), payment=(), usb=()",
    );
    const activeCsp = isProd ? resolveRequestProductionCsp(req) : "";
    if (activeCsp) {
      res.setHeader("Content-Security-Policy", activeCsp);
    }
    if (isProd && (req.secure || isHttpsForwardedProto(req.headers["x-forwarded-proto"]))) {
      res.setHeader(
        "Strict-Transport-Security",
        "max-age=31536000; includeSubDomains",
      );
    }
    if (
      req.path.endsWith("service-worker.js") ||
      req.path.endsWith("sw.js") ||
      req.path.endsWith("manifest.json")
    ) {
      res.setHeader("Cache-Control", "no-store");
      if (req.path.endsWith("service-worker.js") || req.path.endsWith("sw.js")) {
        res.setHeader("Service-Worker-Allowed", "/");
      }
    }
    next();
  });

  app.get("/api/health", (_req, res) => {
    res.status(200).json({
      status: "ok",
      service: "apex-speed-run",
      uptimeSec: Math.round(process.uptime()),
      snapshot: getSnapshotHealth(),
      ogCache: ogCache.stats(),
      entityCache: {
        entries: entityCompressedCache.size,
        maxEntries: ENTITY_LRU_MAX,
      },
      ssrHtmlCache: {
        entries: ssrHtmlCache.size,
        maxEntries: SSR_HTML_LRU_MAX,
      },
      timestamp: new Date().toISOString(),
    });
  });

  // Canonicalize legacy /home, /stats, and /map URLs with real HTTP 301 redirects preserving query params
  app.get("/home", (req, res) => {
    const queryIdx = req.originalUrl.indexOf("?");
    const search = queryIdx >= 0 ? req.originalUrl.slice(queryIdx) : "";
    return res.redirect(301, `/${search}`);
  });

  app.get("/stats", (req, res) => {
    const queryIdx = req.originalUrl.indexOf("?");
    const search = queryIdx >= 0 ? req.originalUrl.slice(queryIdx) : "";
    return res.redirect(301, `/rankings${search}`);
  });

  app.get(["/hof", "/wof"], (req, res) => {
    const params = getRequestSearchParams(req.query);
    if (params.get("mode") === "2026" && !params.get("eventType")) {
      params.set("eventType", "2026");
    }
    params.set("mode", "hof");
    const qs = params.toString();
    return res.redirect(301, `/rankings${qs ? `?${qs}` : ""}`);
  });

  app.get(["/map", "/map/:id"], (req, res) => {
    const queryIdx = req.originalUrl.indexOf("?");
    const search = queryIdx >= 0 ? req.originalUrl.slice(queryIdx) : "";
    const rawId = typeof req.params.id === "string" ? req.params.id.trim() : "";
    if (rawId && !SAFE_SLUG_PATTERN.test(rawId)) {
      return res.redirect(301, `/courses${search}`);
    }
    const target = rawId ? `/courses/${encodeURIComponent(rawId)}` : "/courses";
    return res.redirect(301, `${target}${search}`);
  });

  app.get(["/studio", "/admin/annotator", "/annotator"], (req, res) => {
    const queryIdx = req.originalUrl.indexOf("?");
    const search = queryIdx >= 0 ? req.originalUrl.slice(queryIdx) : "";
    return res.redirect(301, `/lab${search}`);
  });

  // Dynamic robots.txt and sitemap.xml
  app.get("/robots.txt", (req, res) => {
    const body = buildRobotsTxt(getRequestOrigin(req));
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=86400");
    return res.status(200).send(body);
  });

  app.get("/sitemap.xml", async (req, res) => {
    try {
      const sitemap = await getDynamicSitemap(getRequestOrigin(req));
      if (!sitemap) {
        return res.status(503).send("Sitemap temporarily unavailable");
      }
      return await sendCompressedPayload(req, res, {
        raw: sitemap.xml,
        contentType: "application/xml; charset=utf-8",
        etag: sitemap.etag,
        cacheControl: "public, max-age=3600, stale-while-revalidate=86400",
      });
    } catch (error) {
      console.error("Sitemap endpoint error:", error);
      return res.status(500).send("Failed to generate sitemap");
    }
  });

  // Precomputed compressed snapshot endpoint (full or lean directory mode) with ETag, Brotli/Gzip & optional ?refresh=1
  app.get("/api/snapshot", async (req, res) => {
    try {
      const wantRefresh = req.query.refresh === "1" || req.query.refresh === "true";
      if (wantRefresh) {
        const expectedToken = String(process.env.ADMIN_REFRESH_TOKEN || "").trim();
        let isAdminAuthed = false;
        if (expectedToken) {
          const authHeader = String(req.headers.authorization || "");
          const bearer = authHeader.toLowerCase().startsWith("bearer ")
            ? authHeader.slice(7).trim()
            : "";
          const providedToken = String(req.headers["x-admin-token"] || "").trim() || bearer;
          if (!constantTimeTokenMatch(providedToken, expectedToken)) {
            return res.status(403).json({ error: "Forbidden" });
          }
          isAdminAuthed = true;
        }
        const limiter = isAdminAuthed ? adminRefreshRateLimiter : snapshotRefreshRateLimiter;
        const rl = limiter.allow(getClientIp(req));
        if (!rl.allowed) {
          res.setHeader("Retry-After", String(rl.retryAfterSec));
          return res.status(429).json({ error: "Rate limit exceeded" });
        }
      }

      const bundle = await getSnapshotBundle({ forceRefresh: wantRefresh });
      if (!bundle) {
        return res.status(503).json({ error: "Snapshot temporarily unavailable" });
      }

      const isDirectory = req.query.mode === "directory";
      return await sendCompressedPayload(req, res, {
        raw: isDirectory ? bundle.directoryJson : bundle.json,
        gzip: isDirectory ? bundle.directoryGzipBuffer : bundle.gzipBuffer,
        brotli: isDirectory ? bundle.directoryBrotliBuffer : bundle.brotliBuffer,
        contentType: "application/json; charset=utf-8",
        etag: isDirectory ? bundle.directoryEtag : bundle.etag,
        cacheControl: "public, no-cache",
      });
    } catch (error) {
      console.error("Snapshot endpoint error:", error);
      return res.status(500).json({ error: "Failed to load snapshot" });
    }
  });

  // Per-entity player detail endpoint with ETag & async LRU compression
  app.get("/api/players/:slug", async (req, res) => {
    const slug = String(req.params.slug || "").trim();
    if (!SAFE_SLUG_PATTERN.test(slug)) {
      return res.status(400).json({ error: "Invalid player slug" });
    }
    try {
      const [detail, health] = await Promise.all([
        getPlayerDetailBySlug(slug),
        Promise.resolve(getSnapshotHealth()),
      ]);
      if (!detail) {
        return res.status(404).json({ error: "Player not found" });
      }
      const snapTag = (health.etag || "v1").replace(/"/g, "");
      const etag = `W/"p-${slug}-${snapTag}"`;
      if (etagMatches(req, etag)) {
        res.setHeader("ETag", etag);
        res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
        res.setHeader("Vary", "Accept-Encoding");
        return res.status(304).end();
      }
      const cached = await getOrCompressEntity(snapTag, `p:${slug}`, () =>
        JSON.stringify(detail),
      );
      return await sendCompressedPayload(req, res, {
        raw: cached.raw,
        gzip: cached.gzip,
        brotli: cached.brotli,
        contentType: "application/json; charset=utf-8",
        etag,
        cacheControl: "public, max-age=300, stale-while-revalidate=600",
      });
    } catch (error) {
      console.error("Player detail endpoint error:", error);
      return res.status(500).json({ error: "Failed to load player detail" });
    }
  });

  // Per-entity course detail endpoint with ETag & async LRU compression
  app.get("/api/courses/:slug", async (req, res) => {
    const slug = String(req.params.slug || "").trim();
    if (!SAFE_SLUG_PATTERN.test(slug)) {
      return res.status(400).json({ error: "Invalid course slug" });
    }
    try {
      const [detail, health] = await Promise.all([
        getCourseDetailBySlug(slug),
        Promise.resolve(getSnapshotHealth()),
      ]);
      if (!detail) {
        return res.status(404).json({ error: "Course not found" });
      }
      const snapTag = (health.etag || "v1").replace(/"/g, "");
      const etag = `W/"c-${slug}-${snapTag}"`;
      if (etagMatches(req, etag)) {
        res.setHeader("ETag", etag);
        res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
        res.setHeader("Vary", "Accept-Encoding");
        return res.status(304).end();
      }
      const cached = await getOrCompressEntity(snapTag, `c:${slug}`, () =>
        JSON.stringify(detail),
      );
      return await sendCompressedPayload(req, res, {
        raw: cached.raw,
        gzip: cached.gzip,
        brotli: cached.brotli,
        contentType: "application/json; charset=utf-8",
        etag,
        cacheControl: "public, max-age=300, stale-while-revalidate=600",
      });
    } catch (error) {
      console.error("Course detail endpoint error:", error);
      return res.status(500).json({ error: "Failed to load course detail" });
    }
  });

  // Proxy route for Google Sheets to avoid CORS (rate-limited + coalesced 30s TTL cache per gid)
  const SHEET_PROXY_TTL_MS = 30_000;
  const SHEET_PROXY_MAX_KEYS = 64;
  const sheetProxyCache = new Map<string, { csv: string; expiresAt: number }>();
  const sheetProxyInflight = new Map<string, Promise<string>>();

  app.get("/api/proxy-sheet", sheetProxyRateLimit, async (req, res) => {
    const gid = typeof req.query.gid === "string" ? req.query.gid.trim() : "";
    if (!isValidSheetGid(gid)) {
      return res.status(400).send("Invalid gid");
    }

    const now = Date.now();
    const cached = sheetProxyCache.get(gid);
    if (cached && cached.expiresAt > now) {
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
      return res.send(cached.csv);
    }

    try {
      let pending = sheetProxyInflight.get(gid);
      if (!pending) {
        pending = (async () => {
          const url = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&gid=${gid}&cb=${Math.floor(Date.now() / SHEET_PROXY_TTL_MS)}`;
          let response: Response | undefined;
          let retries = 3;
          while (retries > 0) {
            response = await fetch(url, {
              headers: {
                "User-Agent":
                  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
              },
              signal: createTimeoutSignal(15000),
            });
            if (response.ok) break;
            retries--;
            if (retries > 0) await new Promise((r) => setTimeout(r, 1000));
          }

          if (!response || !response.ok) {
            const status = response ? response.status : "Unknown";
            console.error(`Google Sheets final response: ${status}`);
            throw new Error(`Google Sheets responded with ${status}`);
          }

          const csv = await response.text();
          const csvCheck = validateSheetCsvPayload(csv, `gid=${gid}`);
          if (!csvCheck.valid) {
            throw new Error(csvCheck.reason || "Invalid sheet CSV response");
          }
          sheetProxyCache.set(gid, {
            csv,
            expiresAt: Date.now() + SHEET_PROXY_TTL_MS,
          });
          if (sheetProxyCache.size > SHEET_PROXY_MAX_KEYS) {
            const oldestKey = sheetProxyCache.keys().next().value;
            if (oldestKey) sheetProxyCache.delete(oldestKey);
          }
          return csv;
        })().finally(() => {
          sheetProxyInflight.delete(gid);
        });
        sheetProxyInflight.set(gid, pending);
      }

      const data = await pending;
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
      return res.send(data);
    } catch (error) {
      console.error("Proxy Fetch Error:", error);
      return res.status(500).send("Failed to fetch sheet data");
    }
  });

  const ALLOWED_OG_QUERY_KEYS = new Set(["path", "query", "v"]);

  // Generate Dynamic OG Images (canonical-route-only, query-allowlisted, cold-guarded, rate-limited, byte-bounded LRU)
  app.get("/api/og.png", ogRateLimit, async (req, res) => {
    try {
      for (const [key, val] of Object.entries(req.query)) {
        if (!ALLOWED_OG_QUERY_KEYS.has(key) || typeof val !== "string") {
          res.setHeader("Cache-Control", "no-store, max-age=0");
          res.setHeader("X-Robots-Tag", "noindex, nofollow");
          return res.status(404).send("Invalid OpenGraph query parameter");
        }
      }

      const rawPath =
        typeof req.query.path === "string" ? req.query.path.trim() : "/";
      const hasControlOrBackslash = Array.from(rawPath).some((ch) => {
        const code = ch.charCodeAt(0);
        return code <= 0x1f || code === 0x7f || code === 0x5c;
      });
      if (
        rawPath.length > 200 ||
        rawPath.includes("..") ||
        hasControlOrBackslash
      ) {
        res.setHeader("Cache-Control", "no-store, max-age=0");
        res.setHeader("X-Robots-Tag", "noindex, nofollow");
        return res.status(404).send("Invalid OpenGraph route path");
      }

      const targetPath = rawPath
        ? rawPath.startsWith("/")
          ? rawPath
          : `/${rawPath}`
        : "/";
      if (!isKnownAppRoute(targetPath)) {
        res.setHeader("Cache-Control", "no-store, max-age=0");
        res.setHeader("X-Robots-Tag", "noindex, nofollow");
        return res.status(404).send("Unknown OpenGraph route");
      }

      const reqQuery =
        typeof req.query.query === "string" ? req.query.query.slice(0, 200) : "";

      if (!getSnapshotHealth().warmed) {
        await Promise.race([
          getSnapshotBundle().catch(() => null),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
        ]);
      }

      const isSnapshotWarm = getSnapshotHealth().warmed;
      const isEntityRoute = /^\/(?:players|courses|map|setters|teams|gyms|regions)\/[^/]+$/i.test(
        targetPath,
      );
      if (!isSnapshotWarm && isEntityRoute) {
        res.setHeader("Cache-Control", "no-store, max-age=0");
        res.setHeader("Retry-After", "3");
        return res.status(503).send("Snapshot warming up");
      }

      const cleanQuery = buildCanonicalQueryString(new URLSearchParams(reqQuery));
      const searchParams = new URLSearchParams(cleanQuery);
      const origin = getRequestOrigin(req);
      const rawMeta = await getPageMeta(targetPath, searchParams, origin);
      const isNotFoundFallback = Boolean(rawMeta.notFound);
      const meta = isNotFoundFallback
        ? await getPageMeta("/", new URLSearchParams(), origin)
        : rawMeta;
      const cacheControlHeader = !isSnapshotWarm
        ? "no-store, max-age=0"
        : isNotFoundFallback
          ? "public, max-age=300"
          : "public, max-age=86400";
      if (isNotFoundFallback) {
        res.setHeader("X-Robots-Tag", "noindex, nofollow");
      }

      const title = (
        meta.ogHeadline ||
        meta.ogTitle ||
        meta.title ||
        "APEX SPEED RUN"
      ).toUpperCase();
      const desc =
        meta.ogSubline ??
        meta.description ??
        "Global Parkour Leaderboards and Course Directory";
      const type = meta.ogType;
      const eyebrow = meta.ogEyebrow;
      const stats = meta.ogStats?.map((s) => ({
        value: String(s.value || "").toUpperCase(),
        label: String(s.label || "").toUpperCase(),
      }));
      let mapCoords: [number, number] | null = null;
      let mapImageDataUri: string | null = null;
      if (meta.ogMapCoords) {
        mapCoords = meta.ogMapCoords;
        mapImageDataUri = await getMapBackground(meta.ogMapCoords);
      }

      const snapshotTag = getSnapshotHealth().etag || OG_IMAGE_CACHE_BUST;
      const coordsKey = mapCoords
        ? `${mapCoords[0].toFixed(4)},${mapCoords[1].toFixed(4)}`
        : "none";
      const cacheKeyDesc = `${OG_RENDER_TEMPLATE_VERSION}|${snapshotTag}|${eyebrow || ""}|${desc}|${JSON.stringify(stats || [])}|${coordsKey}:${mapImageDataUri ? "1" : "0"}`;
      if (isSnapshotWarm) {
        const cachedBuffer = ogCache.get(title, cacheKeyDesc);
        if (cachedBuffer) {
          res.setHeader("Content-Type", "image/png");
          res.setHeader("Cache-Control", cacheControlHeader);
          return res.send(cachedBuffer);
        }
      }

      const fontData = await getOgFontData();
      const pngBuffer = await generateOgPngBuffer({
        title,
        desc,
        fontData,
        type,
        eyebrow,
        stats,
        mapImageDataUri,
      });
      if (isSnapshotWarm) {
        ogCache.set(title, cacheKeyDesc, pngBuffer);
      }

      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", cacheControlHeader);
      return res.send(pngBuffer);
    } catch (error) {
      console.error("OG Image Error:", error);
      return res.status(500).send("Failed to generate OG image");
    }
  });

  // =========================================================================
  // IN-APP VIDEO SUBMISSIONS & DIRECT CAMERA-ROLL UPLOAD RELAY
  // =========================================================================
  const submitJsonParser = express.json({ limit: "64kb" });
  const uploadChunkRawParser = express.raw({ type: "*/*", limit: "12mb" });

  const allowedCorsOrigins = new Set<string>([
    "https://apexspeedrun.com",
    "https://www.apexspeedrun.com",
    "https://ryanmford.github.io",
  ]);
  for (const rawEnv of [
    process.env.SITE_ORIGIN,
    process.env.APP_URL,
    ...(String(process.env.CORS_ALLOWED_ORIGINS || "")
      .split(",")
      .map((s) => s.trim())),
  ]) {
    if (!rawEnv) continue;
    try {
      const parsed = new URL(rawEnv.trim());
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        allowedCorsOrigins.add(parsed.origin);
      }
    } catch {
      // ignore invalid origin
    }
  }

  const isAllowedSubmitCorsOrigin = (rawOrigin: string): boolean => {
    try {
      const parsed = new URL(rawOrigin.trim());
      if (allowedCorsOrigins.has(parsed.origin)) return true;
      if (
        !isProd &&
        (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
      ) {
        return true;
      }
      if (
        parsed.protocol === "https:" &&
        (parsed.hostname.endsWith(".run.app") ||
          parsed.hostname.endsWith(".googleusercontent.com"))
      ) {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const applySubmitCors: express.RequestHandler = (req, res, next) => {
    const reqOrigin = typeof req.headers.origin === "string" ? req.headers.origin.trim() : "";
    if (reqOrigin && isAllowedSubmitCorsOrigin(reqOrigin)) {
      res.setHeader("Access-Control-Allow-Origin", reqOrigin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS");
      res.setHeader(
        "Access-Control-Allow-Headers",
        "Content-Type, Content-Range, X-Upload-Relay-Token",
      );
      res.setHeader("Access-Control-Expose-Headers", "Range");
      res.setHeader("Access-Control-Max-Age", "600");
    }
    if (req.method === "OPTIONS") {
      return res.status(204).end();
    }
    return next();
  };

  app.use("/api/submit", applySubmitCors);
  app.use("/api/resolve-map-link", applySubmitCors);

  app.get("/api/submit/capabilities", async (req, res) => {
    const localWebhook = Boolean(String(process.env.APPS_SCRIPT_WEBHOOK_URL || "").trim());
    const localCaps = getDirectUploadCapabilities();
    if (localCaps.directUpload && localWebhook) {
      res.setHeader("Cache-Control", "public, max-age=120");
      return res.json({
        ok: true,
        webhookConfigured: localWebhook,
        ...localCaps,
      });
    }

    const upstreamOrigin = resolveUpstreamSubmitOrigin(req);
    const upstreamCaps = upstreamOrigin
      ? await getUpstreamSubmitCapabilities(upstreamOrigin)
      : null;

    res.setHeader("Cache-Control", "public, max-age=60");
    return res.json({
      ok: true,
      webhookConfigured: localWebhook || Boolean(upstreamCaps?.webhookConfigured),
      directUpload: localCaps.directUpload || Boolean(upstreamCaps?.directUpload),
      provider: localCaps.provider || upstreamCaps?.provider || null,
      publicOrigin: localCaps.publicOrigin || upstreamCaps?.publicOrigin || null,
      maxBytes: localCaps.directUpload
        ? localCaps.maxBytes
        : (upstreamCaps?.maxBytes ?? localCaps.maxBytes),
      maxMb: localCaps.directUpload ? localCaps.maxMb : (upstreamCaps?.maxMb ?? localCaps.maxMb),
    });
  });

  const tryCanonicalizeSocialVideoUrl = async (rawUrl: string): Promise<string> => {
    if (!isAllowedSocialRedirectUrl(rawUrl)) return rawUrl;
    let current = rawUrl;
    try {
      for (let hop = 0; hop < 3; hop++) {
        if (!isAllowedSocialRedirectUrl(current)) break;
        const parsedHop = new URL(current);
        if (isPrivateOrLoopbackHost(parsedHop.hostname)) break;
        const resp = await fetch(current, {
          method: "GET",
          redirect: "manual",
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          },
          signal: AbortSignal.timeout(3500),
        });
        const loc = resp.headers.get("location");
        if (!loc) break;
        const nextUrl = new URL(loc, current).toString();
        const rechecked = validateAndNormalizeVideoUrl(nextUrl);
        if (rechecked.ok && !rechecked.needsCanonicalExpand) {
          return rechecked.normalizedUrl;
        }
        current = nextUrl;
      }
    } catch {
      // fail open: keep validated share URL
    }
    return rawUrl;
  };

  app.post("/api/submit/expand-video", submitJsonParser, async (req, res) => {
    const rl = videoExpandRateLimiter.allow(getClientIp(req));
    if (!rl.allowed) {
      res.setHeader("Retry-After", String(rl.retryAfterSec));
      return res.status(429).json({ ok: false, error: "Too many preview checks. Wait a moment." });
    }
    const rawUrl = typeof req.body?.url === "string" ? req.body.url.trim() : "";
    if (!rawUrl || rawUrl.length > 1000) {
      return res.status(400).json({ ok: false, error: "Provide a video link to preview." });
    }
    const check = validateAndNormalizeVideoUrl(
      rawUrl,
      undefined,
      getConfiguredUploadPublicOrigin(),
    );
    if (check.ok === false) {
      return res.status(400).json({ ok: false, error: check.error });
    }
    const expandedUrl = check.needsCanonicalExpand
      ? await tryCanonicalizeSocialVideoUrl(check.normalizedUrl)
      : check.normalizedUrl;
    return res.json({ ok: true, normalizedUrl: expandedUrl });
  });

  const deriveUploadRequestOrigin = (req: express.Request): string | undefined => {
    const directOrigin = typeof req.headers.origin === "string" ? req.headers.origin.trim() : "";
    if (directOrigin && isAllowedSubmitCorsOrigin(directOrigin)) {
      try {
        return new URL(directOrigin).origin;
      } catch {
        // fall through
      }
    }
    const referer = typeof req.headers.referer === "string" ? req.headers.referer.trim() : "";
    if (referer) {
      try {
        const parsed = new URL(referer);
        if (isAllowedSubmitCorsOrigin(parsed.origin)) {
          return parsed.origin;
        }
      } catch {
        // ignore malformed referer
      }
    }
    return resolveTrustedRequestOrigin({
      forwardedHost: req.headers["x-forwarded-host"],
      host: req.headers.host,
      envOrigin: process.env.SITE_ORIGIN,
      fallbackOrigin: PRIMARY_SITE_ORIGIN,
    });
  };

  app.post("/api/submit/upload-init", submitJsonParser, async (req, res) => {
    const rl = uploadInitRateLimiter.allow(getClientIp(req));
    if (!rl.allowed) {
      res.setHeader("Retry-After", String(rl.retryAfterSec));
      return res.status(429).json({
        ok: false,
        error: "Too many video uploads from this connection. Wait a few minutes.",
      });
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const contentType = typeof body.contentType === "string" ? body.contentType : "";
    const fileName = typeof body.fileName === "string" ? body.fileName.slice(0, 140) : "";
    const sizeBytes = Number(body.sizeBytes);
    const course =
      typeof body.course === "string"
        ? body.course
        : typeof body.challenge === "string"
          ? body.challenge
          : "";
    const player = typeof body.player === "string" ? body.player : "";

    if (getDirectUploadCapabilities().directUpload) {
      const reqOrigin = deriveUploadRequestOrigin(req);
      const result = await initiateDirectVideoUpload({
        contentType,
        fileName,
        sizeBytes,
        course,
        player,
        requestOrigin: reqOrigin,
      });
      if (result.ok === false) {
        return res.status(result.status).json({ ok: false, error: result.error });
      }
      if (
        result.provider === "gdrive" &&
        isValidGoogleDriveUploadSessionUrl(result.uploadUrl)
      ) {
        return res.json({
          ...result,
          chunkRelayUrl: "/api/submit/upload-chunk",
          chunkRelayToken: signChunkRelayToken(result.uploadUrl),
          preferDirectFirst: true,
        });
      }
      return res.json(result);
    }

    const upstreamOrigin = resolveUpstreamSubmitOrigin(req);
    if (!upstreamOrigin) {
      return res.status(503).json({
        ok: false,
        error: "Direct video upload is not available right now. Paste a video link instead.",
      });
    }

    try {
      const upstreamResp = await fetch(`${upstreamOrigin}/api/submit/upload-init`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: PRIMARY_SITE_ORIGIN,
        },
        body: JSON.stringify({ contentType, fileName, sizeBytes, course, player }),
        signal: AbortSignal.timeout(60_000),
      });
      const upstreamJson = (await upstreamResp.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      if (
        !upstreamResp.ok ||
        upstreamJson.ok !== true ||
        typeof upstreamJson.uploadUrl !== "string"
      ) {
        return res.status(upstreamResp.ok ? 502 : upstreamResp.status).json({
          ok: false,
          error:
            typeof upstreamJson.error === "string"
              ? upstreamJson.error
              : "Could not start upload right now. Paste a video link instead.",
        });
      }
      if (
        upstreamJson.provider === "gdrive" &&
        isValidGoogleDriveUploadSessionUrl(upstreamJson.uploadUrl)
      ) {
        return res.json({
          ...upstreamJson,
          chunkRelayUrl: "/api/submit/upload-chunk",
          chunkRelayToken: signChunkRelayToken(upstreamJson.uploadUrl),
          // Upstream Drive session was initialized with PRIMARY_SITE_ORIGIN; force same-origin
          // chunk relay so preview/dev origins never hit CORS rejection on Drive's final 200 OK.
          preferDirectFirst: false,
        });
      }
      return res.json(upstreamJson);
    } catch {
      return res.status(502).json({
        ok: false,
        error: "Could not reach upload service right now. Paste a video link instead.",
      });
    }
  });

  app.put("/api/submit/upload-chunk", uploadChunkRawParser, async (req, res) => {
    const relayToken =
      typeof req.headers["x-upload-relay-token"] === "string"
        ? req.headers["x-upload-relay-token"].trim()
        : "";
    const targetDriveUrl = relayToken ? verifyChunkRelayToken(relayToken) : null;
    if (!targetDriveUrl) {
      const badRl = uploadInvalidRelayIpLimiter.allow(getClientIp(req));
      if (!badRl.allowed) {
        res.setHeader("Retry-After", String(badRl.retryAfterSec));
        return res.status(429).json({ ok: false, error: "Too many invalid upload requests." });
      }
      return res.status(403).json({ ok: false, error: "Invalid or expired upload session." });
    }
    const sessionKey = crypto
      .createHash("sha256")
      .update(targetDriveUrl)
      .digest("hex")
      .slice(0, 24);
    const rl = uploadChunkRateLimiter.allow(sessionKey);
    if (!rl.allowed) {
      res.setHeader("Retry-After", String(rl.retryAfterSec));
      return res.status(429).json({ ok: false, error: "Too many upload chunks. Wait a moment." });
    }
    const contentRange =
      typeof req.headers["content-range"] === "string" ? req.headers["content-range"].trim() : "";
    if (!/^bytes (?:\d+-\d+|\*)\/\d+$/i.test(contentRange)) {
      return res.status(400).json({ ok: false, error: "Invalid Content-Range header." });
    }
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const contentType =
      typeof req.headers["content-type"] === "string" ? req.headers["content-type"].trim() : "";
    const forwardHeaders: Record<string, string> = {
      Origin: PRIMARY_SITE_ORIGIN,
      "Content-Range": contentRange,
      "Content-Length": String(rawBody.length),
    };
    if (contentType && rawBody.length > 0) {
      forwardHeaders["Content-Type"] = contentType;
    }
    try {
      const upstreamResp = await fetch(targetDriveUrl, {
        method: "PUT",
        headers: forwardHeaders,
        body: rawBody.length > 0 ? new Uint8Array(rawBody) : undefined,
        redirect: "manual",
        signal: AbortSignal.timeout(50_000),
      });
      const rangeHeader = upstreamResp.headers.get("range");
      if (rangeHeader) {
        res.setHeader("Range", rangeHeader);
      }
      const respContentType = upstreamResp.headers.get("content-type");
      if (respContentType) {
        res.setHeader("Content-Type", respContentType);
      }
      const text = await upstreamResp.text();
      return res.status(upstreamResp.status).send(text);
    } catch (err) {
      console.error("[upload-chunk] Drive relay fetch failed:", err);
      return res.status(502).json({ ok: false, error: "Chunk relay interrupted." });
    }
  });

  app.post("/api/submit/upload-complete", submitJsonParser, async (req, res) => {
    const rl = uploadCompleteRateLimiter.allow(getClientIp(req));
    if (!rl.allowed) {
      res.setHeader("Retry-After", String(rl.retryAfterSec));
      return res.status(429).json({ ok: false, error: "Rate limit exceeded." });
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const fileId = typeof body.fileId === "string" ? body.fileId : "";
    const uploadToken = typeof body.uploadToken === "string" ? body.uploadToken : "";

    if (getDirectUploadCapabilities().provider === "gdrive") {
      const result = await finalizeGoogleDriveUpload({ fileId, uploadToken });
      if (result.ok === false) {
        return res.status(result.status).json({ ok: false, error: result.error });
      }
      return res.json(result);
    }

    const upstreamOrigin = resolveUpstreamSubmitOrigin(req);
    if (!upstreamOrigin) {
      return res.status(503).json({ ok: false, error: "Google Drive upload is not configured." });
    }
    try {
      const upstreamResp = await fetch(`${upstreamOrigin}/api/submit/upload-complete`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: PRIMARY_SITE_ORIGIN,
        },
        body: JSON.stringify({ fileId, uploadToken }),
        signal: AbortSignal.timeout(45_000),
      });
      const upstreamJson = await parseUpstreamRelayPayload(
        upstreamResp,
        "Upload server is waking up. Tap Retry below in a moment.",
      );
      return res.status(upstreamResp.status).json(upstreamJson);
    } catch {
      return res.status(502).json({
        ok: false,
        error: "Connection hiccup while finishing upload. Tap Retry below.",
      });
    }
  });

  const verifyYouTubeReachable = async (
    youtubeId: string,
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!/^[a-zA-Z0-9_-]{11}$/.test(youtubeId)) {
      return { ok: false, error: "Invalid YouTube video ID." };
    }
    try {
      const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
        `https://www.youtube.com/watch?v=${youtubeId}`,
      )}&format=json`;
      const resp = await fetch(oembedUrl, {
        method: "GET",
        signal: AbortSignal.timeout(4500),
      });
      if (resp.status === 401 || resp.status === 403 || resp.status === 404) {
        return {
          ok: false,
          error:
            "This YouTube video is private, deleted, or unavailable. Set it to Public or Unlisted and try again.",
        };
      }
      return { ok: true };
    } catch {
      return { ok: true };
    }
  };

  const forwardToAppsScript = async (
    payload: Record<string, unknown>,
  ): Promise<
    | { ok: true; data: Record<string, unknown> }
    | { ok: false; status: number; code?: string; error: string }
  > => {
    const webhookUrl = String(process.env.APPS_SCRIPT_WEBHOOK_URL || "").trim();
    if (!webhookUrl) {
      return {
        ok: false,
        status: 503,
        code: "WEBHOOK_NOT_CONFIGURED",
        error:
          "In-app submissions are temporarily paused. Copy your clip details and post directly in Apex Skool.",
      };
    }
    if (!isAllowedAppsScriptWebhookUrl(webhookUrl)) {
      console.error("Invalid APPS_SCRIPT_WEBHOOK_URL host configured.");
      return {
        ok: false,
        status: 500,
        error: "Submission service is temporarily unavailable. Please try again shortly.",
      };
    }

    const secret = String(process.env.APPS_SCRIPT_SECRET || "").trim();
    try {
      const resp = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ ...payload, secret }),
        redirect: "follow",
        signal: AbortSignal.timeout(22000),
      });
      const text = await resp.text();
      let parsed: Record<string, unknown> | null = null;
      try {
        const rawParsed = JSON.parse(text);
        if (rawParsed && typeof rawParsed === "object" && !Array.isArray(rawParsed)) {
          parsed = rawParsed as Record<string, unknown>;
        }
      } catch {
        parsed = null;
      }

      if (!parsed) {
        console.error("Apps Script returned non-JSON response:", resp.status, text.slice(0, 240));
        return {
          ok: false,
          status: 502,
          error: "Couldn't save right now. Try again in a moment or share it in Apex Skool.",
        };
      }
      if (!resp.ok || parsed.status !== "ok") {
        const msg =
          typeof parsed.message === "string" && parsed.message.trim()
            ? parsed.message.trim().slice(0, 180)
            : "Could not save your submission right now. Try again shortly.";
        return { ok: false, status: resp.ok && parsed.status === "error" ? 400 : 502, error: msg };
      }
      return { ok: true, data: parsed };
    } catch (err) {
      console.error("Apps Script Relay Error:", err);
      return {
        ok: false,
        status: 504,
        error: "Timed out while saving your submission. Try again or share it in Apex Skool.",
      };
    }
  };

  app.post("/api/resolve-map-link", submitJsonParser, async (req, res) => {
    const rl = mapResolveRateLimiter.allow(getClientIp(req));
    if (!rl.allowed) {
      res.setHeader("Retry-After", String(rl.retryAfterSec));
      return res.status(429).json({ ok: false, error: "Too many map link checks. Wait a moment." });
    }

    const rawUrl = typeof req.body?.url === "string" ? req.body.url.trim() : "";
    if (!rawUrl || rawUrl.length > 1000) {
      return res.status(400).json({ ok: false, error: "Paste a Google Maps link or coordinates." });
    }

    const immediate = extractCoordsFromMapsUrl(rawUrl);
    if (immediate) {
      return res.json({ ok: true, ...immediate });
    }

    if (!isAllowedGoogleMapsUrl(rawUrl)) {
      return res.status(400).json({
        ok: false,
        error: "Only Google Maps links (maps.app.goo.gl or google.com/maps) are supported.",
      });
    }

    try {
      let currentUrl = rawUrl;
      for (let hop = 0; hop < 4; hop++) {
        if (!isAllowedGoogleMapsUrl(currentUrl)) {
          return res.status(400).json({ ok: false, error: "Redirect left Google Maps." });
        }
        const parsedHop = new URL(currentUrl);
        if (isPrivateOrLoopbackHost(parsedHop.hostname)) {
          return res.status(400).json({ ok: false, error: "Invalid Google Maps host." });
        }
        const resp = await fetch(currentUrl, {
          method: "GET",
          redirect: "manual",
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          },
          signal: AbortSignal.timeout(6000),
        });
        const loc = resp.headers.get("location");
        if (!loc) break;
        const resolvedNext = new URL(loc, currentUrl).toString();
        const found = extractCoordsFromMapsUrl(resolvedNext);
        if (found) {
          return res.json({ ok: true, ...found });
        }
        currentUrl = resolvedNext;
      }
      return res.status(422).json({
        ok: false,
        error:
          "Could not read exact coordinates from that Maps link. Drop a pin or use GPS instead.",
      });
    } catch {
      return res.status(502).json({
        ok: false,
        error:
          "Could not expand that Google Maps link right now. Paste coordinates or tap Use GPS.",
      });
    }
  });

  // Timed Run submission -> LIVE FEED (pending "⏳ 14.20" in Col E & "⏳" in Col V)
  app.post("/api/submit/run", submitJsonParser, async (req, res) => {
    const clientIp = getClientIp(req);
    const ipRl = submitIpRateLimiter.allow(clientIp);
    if (!ipRl.allowed) {
      res.setHeader("Retry-After", String(ipRl.retryAfterSec));
      return res.status(429).json({
        ok: false,
        error: "Too many submissions from this connection. Please wait a few minutes.",
      });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    if (typeof body.website === "string" && body.website.trim().length > 0) {
      return res.json({ ok: true, runId: createSubmissionId("run") });
    }

    const rawCourse = sanitizeSheetCell(body.course || body.courseName, 100).toUpperCase();
    const rawPlayer = sanitizeSheetCell(body.player, 80);
    const rawDivision = String(body.division || "").trim().toUpperCase();
    const division: "M" | "F" = rawDivision === "F" ? "F" : "M";
    if (!rawCourse || rawCourse.length < 2) {
      return res.status(400).json({ ok: false, error: "Select a course." });
    }
    if (!rawPlayer || rawPlayer.length < 2) {
      return res.status(400).json({ ok: false, error: "Enter the player's name." });
    }

    const timeCheck = parseAndValidateRunTime(
      body.runTimeSec as string | number | null | undefined,
    );
    if (timeCheck.ok === false) {
      return res.status(400).json({ ok: false, error: timeCheck.error });
    }

    const actorKey = `${clientIp}:${rawPlayer.toLowerCase()}`;
    const actorRl = submitActorRateLimiter.allow(actorKey);
    if (!actorRl.allowed) {
      res.setHeader("Retry-After", String(actorRl.retryAfterSec));
      return res.status(429).json({
        ok: false,
        error: "You submitted several runs recently. Wait a couple minutes before sending more.",
      });
    }

    const rawVideo = typeof body.videoUrl === "string" ? body.videoUrl : "";
    const startSec =
      typeof body.startSeconds === "number" && Number.isFinite(body.startSeconds)
        ? Math.max(0, Math.floor(body.startSeconds))
        : undefined;
    const videoCheck = validateAndNormalizeVideoUrl(
      rawVideo,
      startSec,
      getConfiguredUploadPublicOrigin(),
    );
    if (videoCheck.ok === false) {
      return res.status(400).json({ ok: false, error: videoCheck.error });
    }

    if (videoCheck.youtubeId) {
      const ytReachable = await verifyYouTubeReachable(videoCheck.youtubeId);
      if (!ytReachable.ok) {
        return res.status(400).json({ ok: false, error: ytReachable.error });
      }
    }

    const finalVideoUrl = videoCheck.needsCanonicalExpand
      ? await tryCanonicalizeSocialVideoUrl(videoCheck.normalizedUrl)
      : videoCheck.normalizedUrl;

    const rawDate = typeof body.date === "string" ? body.date.trim() : "";
    const isoDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : formatLocalIsoDate();
    const countryInput = sanitizeSheetCell(body.country, 60);
    const fixedCountry = countryInput
      ? fixCountryEntity(countryInput, "")
      : { name: "", flag: "" };
    const providedRunId =
      typeof body.runId === "string" && /^RUN-[A-Z0-9]{6}$/.test(body.runId.trim())
        ? body.runId.trim()
        : createSubmissionId("run");

    const uploadToken = typeof body.uploadToken === "string" ? body.uploadToken.trim() : "";
    const driveFileId =
      videoCheck.platform === "gdrive" ? extractGoogleDriveFileId(finalVideoUrl) : null;
    if (driveFileId && uploadToken) {
      void renameGoogleDriveUploadedFile({
        fileId: driveFileId,
        uploadToken,
        course: rawCourse,
        player: rawPlayer,
      });
    }

    const webhookPayload = {
      submissionType: "run",
      runId: providedRunId,
      date: isoDate,
      course: rawCourse,
      courseName: rawCourse,
      player: rawPlayer,
      runTimeSec: timeCheck.seconds,
      division,
      event: isoDate.startsWith("2026") ? "2026" : "",
      videoUrl: finalVideoUrl,
      filmer: sanitizeSheetCell(body.filmer, 80),
      camera: sanitizeSheetCell(body.camera, 60),
      shoes: sanitizeSheetCell(body.shoes, 60),
      country: fixedCountry.name || countryInput,
      flag: fixedCountry.flag && fixedCountry.flag !== "🏳️" ? fixedCountry.flag : "",
    };

    if (!String(process.env.APPS_SCRIPT_WEBHOOK_URL || "").trim()) {
      const upstreamOrigin = resolveUpstreamSubmitOrigin(req);
      if (upstreamOrigin) {
        try {
          const upstreamResp = await fetch(`${upstreamOrigin}/api/submit/run`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Origin: PRIMARY_SITE_ORIGIN,
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(55_000),
          });
          const upstreamJson = await parseUpstreamRelayPayload(
            upstreamResp,
            "Submission server is waking up. Tap Submit again in a few seconds.",
          );
          return res.status(upstreamResp.status).json(upstreamJson);
        } catch {
          return res.status(502).json({
            ok: false,
            error: "Could not reach submission service right now. Try again in a moment.",
          });
        }
      }
    }

    const relay = await forwardToAppsScript(webhookPayload);
    if (relay.ok === false) {
      return res.status(relay.status).json({
        ok: false,
        code: relay.code,
        error: relay.error,
      });
    }

    // Trigger background snapshot refresh so submissionStatuses picks up the new pending RUN-* row
    void getSnapshotBundle({ forceRefresh: true }).catch(() => {});

    return res.json({
      ok: true,
      runId: providedRunId,
      courseName: rawCourse,
      runTimeSec: timeCheck.seconds,
      normalizedVideoUrl: finalVideoUrl,
      notice: videoCheck.notice,
    });
  });

  // New Course submission -> COURSE STATS (pending row preserving R..AC formulas)
  // + optional Official 1st Run row in LIVE FEED (skipped when courseRunMode === "demo")
  app.post("/api/submit/course", submitJsonParser, async (req, res) => {
    const clientIp = getClientIp(req);
    const ipRl = submitIpRateLimiter.allow(clientIp);
    if (!ipRl.allowed) {
      res.setHeader("Retry-After", String(ipRl.retryAfterSec));
      return res.status(429).json({
        ok: false,
        error: "Too many submissions from this connection. Please wait a few minutes.",
      });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    if (typeof body.website === "string" && body.website.trim().length > 0) {
      return res.json({
        ok: true,
        runId: createSubmissionId("course"),
        courseName: "PENDING COURSE",
      });
    }

    const courseRunMode: "official" | "demo" =
      String(body.courseRunMode || "official").trim().toLowerCase() === "demo"
        ? "demo"
        : "official";

    const rawCourseName = sanitizeSheetCell(body.courseName || body.course, 100)
      .replace(/\s*\(PENDING\)\s*$/i, "")
      .trim()
      .toUpperCase();
    if (!rawCourseName || rawCourseName.length < 2) {
      return res.status(400).json({ ok: false, error: "Enter a name for this course." });
    }

    const coords = parseAndFormatCoordinates(
      typeof body.coordinates === "string" ? body.coordinates : "",
    );
    if (!coords) {
      return res
        .status(400)
        .json({ ok: false, error: "Drop an exact GPS pin for the start block." });
    }

    const city = sanitizeSheetCell(body.city, 60);
    const stateProv = sanitizeSheetCell(body.stateProv, 60);
    const countryInput = sanitizeSheetCell(body.country, 60);
    if (!city || !countryInput) {
      return res.status(400).json({ ok: false, error: "City and Country are required." });
    }

    const leadSetters = sanitizeSheetCell(body.leadSetters, 120);
    if (!leadSetters) {
      return res.status(400).json({ ok: false, error: "Enter at least one Lead Setter." });
    }

    const firstRunner = sanitizeSheetCell(body.firstRunner || body.player || leadSetters, 80);
    if (courseRunMode === "official" && (!firstRunner || firstRunner.length < 2)) {
      return res
        .status(400)
        .json({ ok: false, error: "Enter the player who ran the official 1st run." });
    }

    let validatedTimeSec: number | undefined;
    const hasTimeInput =
      body.runTimeSec !== undefined &&
      body.runTimeSec !== null &&
      String(body.runTimeSec).trim() !== "";
    if (courseRunMode === "official" || hasTimeInput) {
      const timeCheck = parseAndValidateRunTime(
        body.runTimeSec as string | number | null | undefined,
      );
      if (timeCheck.ok === false) {
        return res.status(400).json({ ok: false, error: timeCheck.error });
      }
      validatedTimeSec = timeCheck.seconds;
    }

    const actorKey = `${clientIp}:${(firstRunner || leadSetters).toLowerCase()}`;
    const actorRl = submitActorRateLimiter.allow(actorKey);
    if (!actorRl.allowed) {
      res.setHeader("Retry-After", String(actorRl.retryAfterSec));
      return res.status(429).json({
        ok: false,
        error: "You submitted several entries recently. Wait a couple minutes.",
      });
    }

    const rawVideo = typeof body.videoUrl === "string" ? body.videoUrl : "";
    const startSec =
      typeof body.startSeconds === "number" && Number.isFinite(body.startSeconds)
        ? Math.max(0, Math.floor(body.startSeconds))
        : undefined;
    const videoCheck = validateAndNormalizeVideoUrl(
      rawVideo,
      startSec,
      getConfiguredUploadPublicOrigin(),
    );
    if (videoCheck.ok === false) {
      return res.status(400).json({ ok: false, error: videoCheck.error });
    }
    if (videoCheck.youtubeId) {
      const ytReachable = await verifyYouTubeReachable(videoCheck.youtubeId);
      if (!ytReachable.ok) {
        return res.status(400).json({ ok: false, error: ytReachable.error });
      }
    }

    const finalVideoUrl = videoCheck.needsCanonicalExpand
      ? await tryCanonicalizeSocialVideoUrl(videoCheck.normalizedUrl)
      : videoCheck.normalizedUrl;

    const rawDivision = String(body.division || "").trim().toUpperCase();
    const division: "M" | "F" = rawDivision === "F" ? "F" : "M";
    const rawDate = typeof body.date === "string" ? body.date.trim() : "";
    const isoDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : formatLocalIsoDate();
    const fixedCountry = fixCountryEntity(countryInput, "");
    const countryName = fixedCountry.name || countryInput;
    const flag = fixedCountry.flag && fixedCountry.flag !== "🏳️" ? fixedCountry.flag : "";
    const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${coords.lat.toFixed(6)},${coords.lng.toFixed(6)}`;
    const providedRunId =
      typeof body.runId === "string" && /^CRS-[A-Z0-9]{6}$/.test(body.runId.trim())
        ? body.runId.trim()
        : createSubmissionId("course");

    const uploadToken = typeof body.uploadToken === "string" ? body.uploadToken.trim() : "";
    const driveFileId =
      videoCheck.platform === "gdrive" ? extractGoogleDriveFileId(finalVideoUrl) : null;
    if (driveFileId && uploadToken) {
      void renameGoogleDriveUploadedFile({
        fileId: driveFileId,
        uploadToken,
        course: rawCourseName,
        player: firstRunner || leadSetters,
      });
    }

    const startType =
      String(body.startType || "open").trim().toLowerCase() === "closed" ? "closed" : "open";

    const webhookPayload = {
      submissionType: "new_course",
      courseRunMode,
      runId: providedRunId,
      courseName: rawCourseName,
      date: isoDate,
      player: firstRunner,
      runTimeSec: validatedTimeSec,
      division,
      event: isoDate.startsWith("2026") ? "2026" : "",
      videoUrl: finalVideoUrl,
      filmer: sanitizeSheetCell(body.filmer, 80),
      camera: sanitizeSheetCell(body.camera, 60),
      shoes: sanitizeSheetCell(body.shoes, 60),
      city,
      state: stateProv,
      country: countryName,
      flag,
      coordinates: coords.formatted,
      googleMapsUrl,
      rating: String(getCourseRating(sanitizeSheetCell(body.rating, 16)) || 50),
      type: sanitizeSheetCell(body.courseType || body.type, 40) || "Street",
      startType,
      lengthM: sanitizeSheetCell(body.lengthM, 16),
      elevationM: sanitizeSheetCell(body.elevationM, 16),
      textures: sanitizeSheetCell(body.textures, 160),
      interfaces: sanitizeSheetCell(body.interfaces, 160),
      shape: sanitizeSheetCell(body.shape, 40),
      leadSetters,
      assistantSetters: sanitizeSheetCell(body.assistantSetters, 120),
    };

    if (!String(process.env.APPS_SCRIPT_WEBHOOK_URL || "").trim()) {
      const upstreamOrigin = resolveUpstreamSubmitOrigin(req);
      if (upstreamOrigin) {
        try {
          const upstreamResp = await fetch(`${upstreamOrigin}/api/submit/course`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Origin: PRIMARY_SITE_ORIGIN,
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(55_000),
          });
          const upstreamJson = await parseUpstreamRelayPayload(
            upstreamResp,
            "Submission server is waking up. Tap Submit again in a few seconds.",
          );
          return res.status(upstreamResp.status).json(upstreamJson);
        } catch {
          return res.status(502).json({
            ok: false,
            error: "Could not reach submission service right now. Try again in a moment.",
          });
        }
      }
    }

    const relay = await forwardToAppsScript(webhookPayload);
    if (relay.ok === false) {
      return res.status(relay.status).json({
        ok: false,
        code: relay.code,
        error: relay.error,
      });
    }

    void getSnapshotBundle({ forceRefresh: true }).catch(() => {});

    return res.json({
      ok: true,
      runId: providedRunId,
      courseName: rawCourseName,
      courseRunMode,
      runTimeSec: validatedTimeSec ?? null,
      normalizedVideoUrl: finalVideoUrl,
      notice: videoCheck.notice,
    });
  });

  const STATIC_EXT_REGEX = /\.(png|jpe?g|gif|webp|svg|ico|css|js|json|xml|txt|map|woff2?|ttf|eot|mp4|webm)$/i;

  if (!isProd) {
    const vitePromise = import("vite").then(({ createServer: createViteServer }) =>
      createViteServer({
        server: { middlewareMode: true },
        appType: "custom",
      }),
    );

    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        return vite.middlewares(req, res, next);
      } catch (err) {
        return next(err);
      }
    });

    app.get("*", async (req, res, next) => {
      if (STATIC_EXT_REGEX.test(req.path)) {
        return res.status(404).end();
      }
      let vite: Awaited<typeof vitePromise> | null = null;
      try {
        vite = await vitePromise;
        const url = req.originalUrl;
        let template = await fs.readFile(path.join(process.cwd(), "index.html"), "utf-8");
        template = await vite.transformIndexHtml(url, template);

        const origin = getRequestOrigin(req);
        const searchParams = getRequestSearchParams(req.query);
        const canonQuery = buildCanonicalQueryString(searchParams);
        const canonicalParams = new URLSearchParams(canonQuery);
        const meta = await getPageMeta(req.path, canonicalParams, origin, {
          nonBlocking: true,
        });
        const canonicalUrl = meta.notFound
          ? null
          : `${origin}${req.path}${canonQuery ? `?${canonQuery}` : ""}`;
        const ogImageUrl = meta.notFound
          ? `${origin}/api/og.png?path=%2F&v=${OG_IMAGE_CACHE_BUST}`
          : `${origin}/api/og.png?path=${encodeURIComponent(req.path)}${canonQuery ? `&query=${encodeURIComponent(canonQuery)}` : ""}&v=${OG_IMAGE_CACHE_BUST}`;

        template = injectMetaTags(template, {
          title: meta.title,
          ogTitle: meta.notFound ? "APEX SPEED RUN" : meta.ogTitle,
          description: meta.notFound
            ? "Global speed parkour leaderboards, course maps, and verified run archives."
            : meta.description,
          canonicalUrl,
          ogImageUrl,
          ogImageWidth: MAPBOX_OG_WIDTH,
          ogImageHeight: MAPBOX_OG_HEIGHT,
          noIndex: Boolean(meta.notFound || meta.noIndex),
          jsonLd: meta.notFound ? null : meta.jsonLd || null,
        });
        if (req.path === "/") {
          template = injectHomeHeroPreload(template);
        }
        return res
          .status(meta.notFound ? 404 : 200)
          .set({ "Content-Type": "text/html", "Cache-Control": "no-cache" })
          .end(template);
      } catch (e: unknown) {
        if (vite && e instanceof Error) vite.ssrFixStacktrace(e);
        return next(e);
      }
    });
  } else {
    app.use(createCompressedStaticMiddleware(distPath));
    app.use(
      "/assets",
      express.static(path.join(distPath, "assets"), {
        index: false,
        maxAge: "1y",
        immutable: true,
      }),
    );
    app.use(
      "/fonts",
      express.static(path.join(distPath, "fonts"), {
        index: false,
        maxAge: "1y",
        immutable: true,
      }),
    );
    app.use(express.static(distPath, { index: false, maxAge: "1h" }));

    app.get("*", async (req, res, next) => {
      if (STATIC_EXT_REGEX.test(req.path)) {
        return res.status(404).end();
      }
      try {
        const baseTemplate = cachedIndexHtml || (await ensureProductionIndexHtml());
        if (!baseTemplate) {
          return res.status(503).send("Application build temporarily unavailable");
        }
        const activeCsp = resolveRequestProductionCsp(req);
        if (activeCsp && !res.getHeader("Content-Security-Policy")) {
          res.setHeader("Content-Security-Policy", activeCsp);
        }

        const origin = getRequestOrigin(req);
        const searchParams = getRequestSearchParams(req.query);
        const canonQuery = buildCanonicalQueryString(searchParams);
        const snapTag = getSnapshotHealth().etag || "cold";
        const ssrKey = `${OG_IMAGE_CACHE_BUST}|${origin}|${req.path}|${canonQuery}`;

        const cachedSsr = await getOrBuildSsrHtml(snapTag, ssrKey, async () => {
          const canonicalParams = new URLSearchParams(canonQuery);
          const meta = await getPageMeta(req.path, canonicalParams, origin);
          const canonicalUrl = meta.notFound
            ? null
            : `${origin}${req.path}${canonQuery ? `?${canonQuery}` : ""}`;
          const ogImageUrl = meta.notFound
            ? `${origin}/api/og.png?path=%2F&v=${OG_IMAGE_CACHE_BUST}`
            : `${origin}/api/og.png?path=${encodeURIComponent(req.path)}${canonQuery ? `&query=${encodeURIComponent(canonQuery)}` : ""}&v=${OG_IMAGE_CACHE_BUST}`;

          let html = injectMetaTags(baseTemplate, {
            title: meta.title,
            ogTitle: meta.notFound ? "APEX SPEED RUN" : meta.ogTitle,
            description: meta.notFound
              ? "Global speed parkour leaderboards, course maps, and verified run archives."
              : meta.description,
            canonicalUrl,
            ogImageUrl,
            ogImageWidth: MAPBOX_OG_WIDTH,
            ogImageHeight: MAPBOX_OG_HEIGHT,
            noIndex: Boolean(meta.notFound || meta.noIndex),
            jsonLd: meta.notFound ? null : meta.jsonLd || null,
          });
          if (req.path === "/") {
            html = injectHomeHeroPreload(html);
          }
          return { html, statusCode: meta.notFound ? 404 : 200 };
        });

        return await sendCompressedPayload(req, res, {
          raw: cachedSsr.raw,
          gzip: cachedSsr.gzip,
          brotli: cachedSsr.brotli,
          contentType: "text/html; charset=utf-8",
          etag: cachedSsr.etag,
          cacheControl: "no-cache",
          statusCode: cachedSsr.statusCode,
        });
      } catch (e) {
        return next(e);
      }
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
    void ensureProductionIndexHtml();
    warmSnapshotCache();
  });
}

startServer();
