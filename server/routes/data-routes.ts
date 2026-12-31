import crypto from "crypto";
import type express from "express";
import {
  getSnapshotBundle,
  getSnapshotHealth,
  getDynamicSitemap,
  getPlayerDetailBySlug,
  getCourseDetailBySlug,
} from "../../src/meta-injector.ts";
import { isValidSheetGid } from "../../src/lib/server-utils.ts";
import { createTimeoutSignal } from "../../src/lib/asr-utils.ts";
import { validateSheetCsvPayload } from "../../src/lib/asr-snapshot.ts";
import { buildRobotsTxt } from "../../src/lib/asr-seo.ts";
import type { OgImageCache } from "../../src/lib/asr-og.ts";
import {
  constantTimeTokenMatch,
  createSlidingWindowRateLimit,
  createTokenBucketChecker,
  getClientIp,
} from "../rate-limit.ts";
import { getRequestOrigin } from "../upstream-relay.ts";
import {
  brotliAsync,
  etagMatches,
  getEntityCacheStats,
  getOrCompressEntity,
  getSsrHtmlCacheStats,
  gzipAsync,
  recordEntityDetailNotFound,
  sendCompressedPayload,
} from "../compression.ts";

const SPREADSHEET_ID =
  process.env.SPREADSHEET_ID || "1DcLZyAO2QZij_176vsC7_rWWTVbxwt8X9Jw7YWM_7j4";
const SAFE_SLUG_PATTERN = /^[a-z0-9-]{1,200}$/i;

const sheetProxyRateLimit = createSlidingWindowRateLimit({
  windowMs: 60_000,
  maxRequests: 60,
  message: "Too many sheet proxy requests",
});
const adminRefreshRateLimiter = createTokenBucketChecker({
  windowMs: 60_000,
  maxRequests: 25,
});

function hasValidAdminRefreshToken(req: express.Request): boolean {
  const expectedToken = String(process.env.ADMIN_REFRESH_TOKEN || "").trim();
  if (!expectedToken) return false;
  const authHeader = String(req.headers.authorization || "");
  const bearer = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const providedToken =
    String(req.headers["x-admin-token"] || "").trim() || bearer;
  return constantTimeTokenMatch(providedToken, expectedToken);
}

export function registerDataRoutes(
  app: express.Express,
  deps: { ogCache: OgImageCache },
): void {
  const { ogCache } = deps;

  app.get("/api/health", (req, res) => {
    const rawSnapshot = getSnapshotHealth();
    const isAuthorizedAdmin = hasValidAdminRefreshToken(req);
    res.status(200).json({
      status: "ok",
      service: "apex-speed-run",
      uptimeSec: Math.round(process.uptime()),
      snapshot: isAuthorizedAdmin
        ? rawSnapshot
        : { ...rawSnapshot, lastDegradedReason: null },
      ogCache: ogCache.stats(),
      entityCache: getEntityCacheStats(),
      ssrHtmlCache: getSsrHtmlCacheStats(),
      timestamp: new Date().toISOString(),
    });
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
      const wantRefresh =
        req.query.refresh === "1" || req.query.refresh === "true";
      if (wantRefresh) {
        if (!hasValidAdminRefreshToken(req)) {
          return res.status(403).json({ error: "Forbidden" });
        }
        const rl = adminRefreshRateLimiter.allow(getClientIp(req));
        if (!rl.allowed) {
          res.setHeader("Retry-After", String(rl.retryAfterSec));
          return res.status(429).json({ error: "Rate limit exceeded" });
        }
      }

      const bundle = await getSnapshotBundle({ forceRefresh: wantRefresh });
      if (!bundle) {
        return res
          .status(503)
          .json({ error: "Snapshot temporarily unavailable" });
      }

      const isDirectory = req.query.mode === "directory";
      return await sendCompressedPayload(req, res, {
        raw: isDirectory ? bundle.directoryJson : bundle.json,
        gzip: isDirectory ? bundle.directoryGzipBuffer : bundle.gzipBuffer,
        brotli: isDirectory
          ? bundle.directoryBrotliBuffer
          : bundle.brotliBuffer,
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
        recordEntityDetailNotFound();
        return res.status(404).json({ error: "Player not found" });
      }
      const snapTag = (health.etag || "v1").replace(/"/g, "");
      const etag = `W/"p-${slug}-${snapTag}"`;
      if (etagMatches(req, etag)) {
        res.setHeader("ETag", etag);
        res.setHeader(
          "Cache-Control",
          "public, max-age=300, stale-while-revalidate=600",
        );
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
        recordEntityDetailNotFound();
        return res.status(404).json({ error: "Course not found" });
      }
      const snapTag = (health.etag || "v1").replace(/"/g, "");
      const etag = `W/"c-${slug}-${snapTag}"`;
      if (etagMatches(req, etag)) {
        res.setHeader("ETag", etag);
        res.setHeader(
          "Cache-Control",
          "public, max-age=300, stale-while-revalidate=600",
        );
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

  // Proxy route for Google Sheets to avoid CORS (rate-limited + coalesced 30s TTL cache per gid with ETag/Brotli/Gzip)
  interface CachedSheetPayload {
    raw: Buffer;
    gzip: Buffer;
    brotli: Buffer;
    etag: string;
    expiresAt: number;
  }
  const SHEET_PROXY_TTL_MS = 30_000;
  const SHEET_PROXY_MAX_KEYS = 64;
  const sheetProxyCache = new Map<string, CachedSheetPayload>();
  const sheetProxyInflight = new Map<string, Promise<CachedSheetPayload>>();

  app.get("/api/proxy-sheet", sheetProxyRateLimit, async (req, res) => {
    const gid = typeof req.query.gid === "string" ? req.query.gid.trim() : "";
    if (!isValidSheetGid(gid)) {
      return res.status(400).send("Invalid gid");
    }

    const now = Date.now();
    const cached = sheetProxyCache.get(gid);
    if (cached && cached.expiresAt > now) {
      sheetProxyCache.delete(gid);
      sheetProxyCache.set(gid, cached);
      return await sendCompressedPayload(req, res, {
        raw: cached.raw,
        gzip: cached.gzip,
        brotli: cached.brotli,
        contentType: "text/csv; charset=utf-8",
        etag: cached.etag,
        cacheControl: "public, max-age=30, stale-while-revalidate=60",
      });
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
          const raw = Buffer.from(csv, "utf8");
          const digest = crypto
            .createHash("sha256")
            .update(raw)
            .digest("hex")
            .slice(0, 16);
          const etag = `"sheet-${gid}-${digest}"`;
          const [gzip, brotli] = await Promise.all([
            gzipAsync(raw, 6),
            brotliAsync(raw, 4),
          ]);
          const entry: CachedSheetPayload = {
            raw,
            gzip,
            brotli,
            etag,
            expiresAt: Date.now() + SHEET_PROXY_TTL_MS,
          };
          sheetProxyCache.set(gid, entry);
          if (sheetProxyCache.size > SHEET_PROXY_MAX_KEYS) {
            const oldestKey = sheetProxyCache.keys().next().value;
            if (oldestKey) sheetProxyCache.delete(oldestKey);
          }
          return entry;
        })().finally(() => {
          sheetProxyInflight.delete(gid);
        });
        sheetProxyInflight.set(gid, pending);
      }

      const entry = await pending;
      return await sendCompressedPayload(req, res, {
        raw: entry.raw,
        gzip: entry.gzip,
        brotli: entry.brotli,
        contentType: "text/csv; charset=utf-8",
        etag: entry.etag,
        cacheControl: "public, max-age=30, stale-while-revalidate=60",
      });
    } catch (error) {
      console.error("Proxy Fetch Error:", error);
      return res.status(500).send("Failed to fetch sheet data");
    }
  });
}
