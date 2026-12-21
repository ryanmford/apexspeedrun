import type express from "express";
import {
  getPageMeta,
  getSnapshotBundle,
  getSnapshotHealth,
  isKnownAppRoute,
} from "../../src/meta-injector.ts";
import { buildCanonicalQueryString } from "../../src/lib/server-utils.ts";
import {
  type OgImageCache,
  getOgFontData,
  getMapBackground,
  generateOgPngBuffer,
  OG_IMAGE_CACHE_BUST,
  OG_RENDER_TEMPLATE_VERSION,
} from "../../src/lib/asr-og.ts";
import { createSlidingWindowRateLimit } from "../rate-limit.ts";
import { getRequestOrigin } from "../upstream-relay.ts";

const ogRateLimit = createSlidingWindowRateLimit({
  windowMs: 60_000,
  maxRequests: 40,
  message: "Too many OG image requests",
});

const ALLOWED_OG_QUERY_KEYS = new Set(["path", "query", "v"]);

export function registerOgRoutes(
  app: express.Express,
  deps: { ogCache: OgImageCache },
): void {
  const { ogCache } = deps;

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
      const isEntityRoute =
        /^\/(?:players|courses|map|setters|teams|gyms|regions)\/[^/]+$/i.test(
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
}
