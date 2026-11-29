import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import fs from "fs/promises";
import {
  getPageMeta,
  getSnapshotBundle,
  getPlayerDetailBySlug,
  getCourseDetailBySlug,
} from "./src/meta-injector.ts";
import { getSafeHostFromHeaders, isValidSheetGid } from "./src/lib/server-utils.ts";
import { injectMetaTags } from "./src/lib/asr-seo.ts";
import {
  OgImageCache,
  getOgFontData,
  getMapBackground,
  generateOgPngBuffer,
  MAPBOX_OG_WIDTH,
  MAPBOX_OG_HEIGHT,
} from "./src/lib/asr-og.ts";

const ogCache = new OgImageCache(500);
const SPREADSHEET_ID =
  process.env.SPREADSHEET_ID || "1DcLZyAO2QZij_176vsC7_rWWTVbxwt8X9Jw7YWM_7j4";

const SAFE_SLUG_PATTERN = /^[a-z0-9-]{1,200}$/i;

// Sliding-window in-memory rate limit for CPU-intensive /api/og.png rendering
const OG_RATE_WINDOW_MS = 60_000;
const OG_RATE_MAX_REQUESTS = 40;
const ogRateBuckets = new Map<string, number[]>();

function ogRateLimit(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
) {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const now = Date.now();
  const timestamps = (ogRateBuckets.get(ip) || []).filter(
    (t) => now - t < OG_RATE_WINDOW_MS,
  );
  if (timestamps.length >= OG_RATE_MAX_REQUESTS) {
    res.setHeader("Retry-After", "60");
    return res.status(429).send("Too many OG image requests");
  }
  timestamps.push(now);
  ogRateBuckets.set(ip, timestamps);
  if (ogRateBuckets.size > 2000) {
    const oldestKey = ogRateBuckets.keys().next().value;
    if (oldestKey) ogRateBuckets.delete(oldestKey);
  }
  return next();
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

function getSafeHost(req: express.Request): string {
  return getSafeHostFromHeaders(req.headers["x-forwarded-host"], req.headers.host);
}

function getRequestOrigin(req: express.Request): string {
  const envOrigin = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
  const hostHeader = getSafeHost(req);
  if (hostHeader.includes("localhost") || hostHeader.startsWith("127.0.0.1")) {
    return "http://localhost:3000";
  }
  if (hostHeader) {
    return `https://${hostHeader}`;
  }
  return envOrigin || "https://apexspeedrun.com";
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
        if (req.path.startsWith("/assets/")) {
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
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
  app.set("trust proxy", true);
  const PORT = Number(process.env.PORT) || 3000;

  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    if (req.path.endsWith("service-worker.js") || req.path.endsWith("sw.js")) {
      res.setHeader("Service-Worker-Allowed", "/");
    }
    next();
  });

  app.get("/api/health", (_req, res) => {
    res.status(200).json({
      status: "ok",
      service: "apex-speed-run",
      timestamp: new Date().toISOString(),
    });
  });

  // Precomputed compressed snapshot endpoint with ETag & SWR caching
  app.get("/api/snapshot", async (req, res) => {
    try {
      const bundle = await getSnapshotBundle();
      if (!bundle) {
        return res.status(503).json({ error: "Snapshot temporarily unavailable" });
      }

      res.setHeader("ETag", bundle.etag);
      res.setHeader("Cache-Control", "public, no-cache");
      res.setHeader("Vary", "Accept-Encoding");

      if (req.headers["if-none-match"] === bundle.etag) {
        return res.status(304).end();
      }

      res.setHeader("Content-Type", "application/json; charset=utf-8");
      const acceptEncoding = String(req.headers["accept-encoding"] || "");
      if (acceptEncoding.includes("gzip")) {
        res.setHeader("Content-Encoding", "gzip");
        return res.status(200).send(bundle.gzipBuffer);
      }
      return res.status(200).send(bundle.json);
    } catch (error) {
      console.error("Snapshot endpoint error:", error);
      return res.status(500).json({ error: "Failed to load snapshot" });
    }
  });

  // Per-entity player detail endpoint
  app.get("/api/players/:slug", async (req, res) => {
    const slug = String(req.params.slug || "").trim();
    if (!SAFE_SLUG_PATTERN.test(slug)) {
      return res.status(400).json({ error: "Invalid player slug" });
    }
    try {
      const detail = await getPlayerDetailBySlug(slug);
      if (!detail) {
        return res.status(404).json({ error: "Player not found" });
      }
      res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
      return res.status(200).json(detail);
    } catch (error) {
      console.error("Player detail endpoint error:", error);
      return res.status(500).json({ error: "Failed to load player detail" });
    }
  });

  // Per-entity course detail endpoint
  app.get("/api/courses/:slug", async (req, res) => {
    const slug = String(req.params.slug || "").trim();
    if (!SAFE_SLUG_PATTERN.test(slug)) {
      return res.status(400).json({ error: "Invalid course slug" });
    }
    try {
      const detail = await getCourseDetailBySlug(slug);
      if (!detail) {
        return res.status(404).json({ error: "Course not found" });
      }
      res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
      return res.status(200).json(detail);
    } catch (error) {
      console.error("Course detail endpoint error:", error);
      return res.status(500).json({ error: "Failed to load course detail" });
    }
  });

  // Proxy route for Google Sheets to avoid CORS
  app.get("/api/proxy-sheet", async (req, res) => {
    const gid = typeof req.query.gid === "string" ? req.query.gid.trim() : "";
    const cb = typeof req.query.cb === "string" ? req.query.cb.replace(/[^\d]/g, "") : "";
    if (!isValidSheetGid(gid)) {
      return res.status(400).send("Invalid gid");
    }

    try {
      const url = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&gid=${gid}&cb=${cb || Date.now()}`;

      let response: Response | undefined;
      let retries = 3;
      while (retries > 0) {
        response = await fetch(url, {
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          },
          signal: AbortSignal.timeout(15000),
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

      const data = await response.text();
      res.header("Content-Type", "text/csv; charset=utf-8");
      return res.send(data);
    } catch (error) {
      console.error("Proxy Fetch Error:", error);
      return res.status(500).send("Failed to fetch sheet data");
    }
  });

  // Generate Dynamic OG Images (rate-limited + LRU cached)
  app.get("/api/og.png", ogRateLimit, async (req, res) => {
    try {
      let title =
        (typeof req.query.title === "string" && req.query.title.slice(0, 120)) ||
        "Apex Speed Run";
      let desc =
        (typeof req.query.desc === "string" && req.query.desc.slice(0, 220)) ||
        "Global Parkour Leaderboards and Course Directory";

      const reqPath = typeof req.query.path === "string" ? req.query.path : "";
      const reqQuery = typeof req.query.query === "string" ? req.query.query : "";

      let type: "player" | "course" | undefined;
      let stats: { value: string; label: string }[] | undefined;
      let mapCoords: [number, number] | null = null;
      let mapImageDataUri: string | null = null;

      if (reqPath) {
        const searchParams = new URLSearchParams(reqQuery || "");
        const meta = await getPageMeta(reqPath, searchParams, getRequestOrigin(req));
        title = meta.title?.toUpperCase() || title;
        desc = meta.description || desc;
        type = meta.ogType;
        stats = meta.ogStats?.map((s) => ({
          value: s.value?.toUpperCase(),
          label: s.label?.toUpperCase(),
        }));
        if (meta.ogMapCoords) {
          mapCoords = meta.ogMapCoords;
          mapImageDataUri = await getMapBackground(meta.ogMapCoords);
        }
      }

      const coordsKey = mapCoords
        ? `${mapCoords[0].toFixed(4)},${mapCoords[1].toFixed(4)}`
        : "none";
      const cacheKeyDesc = `${desc}${JSON.stringify(stats || [])}${coordsKey}:${mapImageDataUri ? "1" : "0"}`;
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

  const STATIC_EXT_REGEX = /\.(png|jpe?g|gif|webp|svg|ico|css|js|json|xml|map|woff2?|ttf|eot|mp4|webm)$/i;

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "custom",
    });
    app.use(vite.middlewares);

    app.get("*", async (req, res, next) => {
      if (STATIC_EXT_REGEX.test(req.path)) {
        return res.status(404).end();
      }
      try {
        const url = req.originalUrl;
        let template = await fs.readFile(path.join(process.cwd(), "index.html"), "utf-8");
        template = await vite.transformIndexHtml(url, template);

        const origin = getRequestOrigin(req);
        const searchParams = getRequestSearchParams(req.query);
        const meta = await getPageMeta(req.path, searchParams, origin);
        const currentUrl = `${origin}${req.originalUrl}`;
        const ogImageUrl = `${origin}/api/og.png?path=${encodeURIComponent(req.path)}&query=${encodeURIComponent(searchParams.toString())}`;

        template = injectMetaTags(template, {
          title: meta.title,
          description: meta.description,
          canonicalUrl: currentUrl,
          ogImageUrl,
          ogImageWidth: MAPBOX_OG_WIDTH,
          ogImageHeight: MAPBOX_OG_HEIGHT,
          jsonLd: meta.jsonLd || null,
        });
        return res
          .status(200)
          .set({ "Content-Type": "text/html", "Cache-Control": "no-cache" })
          .end(template);
      } catch (e: unknown) {
        if (e instanceof Error) vite.ssrFixStacktrace(e);
        return next(e);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), "dist");
    const cachedIndexHtml = await fs.readFile(path.join(distPath, "index.html"), "utf-8");

    app.use(createCompressedStaticMiddleware(distPath));
    app.use(
      "/assets",
      express.static(path.join(distPath, "assets"), {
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
        const origin = getRequestOrigin(req);
        const searchParams = getRequestSearchParams(req.query);
        const meta = await getPageMeta(req.path, searchParams, origin);
        const currentUrl = `${origin}${req.originalUrl}`;
        const ogImageUrl = `${origin}/api/og.png?path=${encodeURIComponent(req.path)}&query=${encodeURIComponent(searchParams.toString())}`;

        const template = injectMetaTags(cachedIndexHtml, {
          title: meta.title,
          description: meta.description,
          canonicalUrl: currentUrl,
          ogImageUrl,
          ogImageWidth: MAPBOX_OG_WIDTH,
          ogImageHeight: MAPBOX_OG_HEIGHT,
          jsonLd: meta.jsonLd || null,
        });
        return res
          .status(200)
          .set({ "Content-Type": "text/html", "Cache-Control": "no-cache" })
          .end(template);
      } catch (e) {
        return next(e);
      }
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
