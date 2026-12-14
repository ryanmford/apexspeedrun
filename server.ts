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
} from "./src/lib/server-utils.ts";
import { createTimeoutSignal } from "./src/lib/asr-utils.ts";
import { validateSheetCsvPayload } from "./src/lib/asr-snapshot.ts";
import {
  injectMetaTags,
  injectHomeHeroPreload,
  buildRobotsTxt,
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
    const hostHeader = req.headers["x-forwarded-host"] || req.headers.host;
    return shouldIncludeFrameAncestorsForHost(hostHeader)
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
            includeFrameAncestors: false,
          });
          productionFrameLockedCsp = buildProductionCsp(hashes, {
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
      "camera=(), microphone=(), geolocation=(self), payment=()",
    );
    const activeCsp = isProd ? resolveRequestProductionCsp(req) : "";
    if (activeCsp) {
      res.setHeader("Content-Security-Policy", activeCsp);
    }
    if (isProd && (req.secure || req.headers["x-forwarded-proto"] === "https")) {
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

  // Precomputed compressed snapshot endpoint (full or lean directory mode) with ETag & Brotli/Gzip
  app.get("/api/snapshot", async (req, res) => {
    try {
      const bundle = await getSnapshotBundle();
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

  // Generate Dynamic OG Images (locked to canonical routes + rate-limited + byte-bounded LRU)
  app.get("/api/og.png", ogRateLimit, async (req, res) => {
    try {
      const rawPath = typeof req.query.path === "string" ? req.query.path.trim() : "";
      const targetPath =
        rawPath.startsWith("/") && rawPath.length <= 240 ? rawPath : "/";
      const reqQuery =
        typeof req.query.query === "string" ? req.query.query.slice(0, 240) : "";

      const cleanQuery = buildCanonicalQueryString(new URLSearchParams(reqQuery));
      const searchParams = new URLSearchParams(cleanQuery);
      const meta = await getPageMeta(targetPath, searchParams, getRequestOrigin(req));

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

      const snapshotTag = getSnapshotHealth().etag || "cold";
      const coordsKey = mapCoords
        ? `${mapCoords[0].toFixed(4)},${mapCoords[1].toFixed(4)}`
        : "none";
      const cacheKeyDesc = `${OG_RENDER_TEMPLATE_VERSION}|${snapshotTag}|${eyebrow || ""}|${desc}|${JSON.stringify(stats || [])}|${coordsKey}:${mapImageDataUri ? "1" : "0"}`;
      const cachedBuffer = ogCache.get(title, cacheKeyDesc);
      if (cachedBuffer) {
        res.setHeader("Content-Type", "image/png");
        res.setHeader("Cache-Control", "public, max-age=86400");
        return res.send(cachedBuffer);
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
      ogCache.set(title, cacheKeyDesc, pngBuffer);

      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "public, max-age=86400");
      return res.send(pngBuffer);
    } catch (error) {
      console.error("OG Image Error:", error);
      return res.status(500).send("Failed to generate OG image");
    }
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
        const ogImageUrl = `${origin}/api/og.png?path=${encodeURIComponent(req.path)}${canonQuery ? `&query=${encodeURIComponent(canonQuery)}` : ""}&v=${OG_IMAGE_CACHE_BUST}`;

        template = injectMetaTags(template, {
          title: meta.title,
          ogTitle: meta.ogTitle,
          description: meta.description,
          canonicalUrl,
          ogImageUrl,
          ogImageWidth: MAPBOX_OG_WIDTH,
          ogImageHeight: MAPBOX_OG_HEIGHT,
          noIndex: Boolean(meta.notFound || meta.noIndex),
          jsonLd: meta.jsonLd || null,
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
          const ogImageUrl = `${origin}/api/og.png?path=${encodeURIComponent(req.path)}${canonQuery ? `&query=${encodeURIComponent(canonQuery)}` : ""}&v=${OG_IMAGE_CACHE_BUST}`;

          let html = injectMetaTags(baseTemplate, {
            title: meta.title,
            ogTitle: meta.ogTitle,
            description: meta.description,
            canonicalUrl,
            ogImageUrl,
            ogImageWidth: MAPBOX_OG_WIDTH,
            ogImageHeight: MAPBOX_OG_HEIGHT,
            noIndex: Boolean(meta.notFound || meta.noIndex),
            jsonLd: meta.jsonLd || null,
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
