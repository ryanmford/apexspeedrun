import express from "express";
import path from "path";
import fsSync from "fs";
import fs from "fs/promises";
import { fileURLToPath } from "url";
import {
  getPageMeta,
  getSnapshotHealth,
  warmSnapshotCache,
} from "./src/meta-injector.ts";
import {
  buildCanonicalQueryString,
  buildProductionCsp,
  extractInlineScriptHashes,
  shouldIncludeFrameAncestorsForHost,
  isHttpsForwardedProto,
} from "./src/lib/server-utils.ts";
import { injectMetaTags } from "./src/lib/asr-seo.ts";
import { normalizeDivisionParam } from "./src/lib/asr-utils.ts";
import {
  OgImageCache,
  OG_IMAGE_CACHE_BUST,
  MAPBOX_OG_WIDTH,
  MAPBOX_OG_HEIGHT,
} from "./src/lib/asr-og.ts";
import { getConfiguredUploadPublicOrigin } from "./src/lib/direct-upload.ts";
import {
  getRequestOrigin,
  getRequestSearchParams,
} from "./server/upstream-relay.ts";
import {
  createCompressedStaticMiddleware,
  getOrBuildSsrHtml,
  sendCompressedPayload,
} from "./server/compression.ts";
import { registerDataRoutes } from "./server/routes/data-routes.ts";
import { registerOgRoutes } from "./server/routes/og-routes.ts";
import { registerSubmitRoutes } from "./server/routes/submit-routes.ts";

const ogCache = new OgImageCache(500, 24 * 1024 * 1024);
const SAFE_SLUG_PATTERN = /^[a-z0-9-]{1,200}$/i;
const STATIC_EXT_REGEX =
  /\.(png|jpe?g|gif|webp|svg|ico|css|js|json|xml|txt|map|woff2?|ttf|eot|mp4|webm)$/i;

export interface CreateServerAppOptions {
  isProd?: boolean;
  indexHtmlFallbackPath?: string;
}

export function createServerApp(options?: CreateServerAppOptions) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  const isProd = options?.isProd ?? process.env.NODE_ENV === "production";

  const distPath = path.join(process.cwd(), "dist");
  const fallbackTemplatePath = options?.indexHtmlFallbackPath || null;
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

  const applyProductionIndexHtml = (html: string): string => {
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
  };

  const ensureProductionIndexHtml = (): Promise<string> => {
    if (!isProd) return Promise.resolve("");
    if (cachedIndexHtml) return Promise.resolve(cachedIndexHtml);
    if (!indexHtmlPromise) {
      indexHtmlPromise = fs
        .readFile(path.join(distPath, "index.html"), "utf-8")
        .catch(async (primaryErr) => {
          if (fallbackTemplatePath) {
            return fs.readFile(fallbackTemplatePath, "utf-8");
          }
          throw primaryErr;
        })
        .then(applyProductionIndexHtml)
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
    const primaryIndexPath = path.join(distPath, "index.html");
    try {
      if (fsSync.existsSync(primaryIndexPath)) {
        applyProductionIndexHtml(fsSync.readFileSync(primaryIndexPath, "utf-8"));
      } else if (
        fallbackTemplatePath &&
        fsSync.existsSync(fallbackTemplatePath)
      ) {
        applyProductionIndexHtml(
          fsSync.readFileSync(fallbackTemplatePath, "utf-8"),
        );
      } else {
        void ensureProductionIndexHtml();
      }
    } catch {
      void ensureProductionIndexHtml();
    }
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
    if (
      isProd &&
      (req.secure || isHttpsForwardedProto(req.headers["x-forwarded-proto"]))
    ) {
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

  // Canonicalize legacy /home, /stats, /hof, /wof, /map, and /studio URLs with HTTP 301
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
    if (normalizeDivisionParam(params.get("mode")) === "2026" && !params.get("eventType")) {
      params.set("eventType", "2026");
    }
    params.set("mode", "hof");
    const qs = params.toString();
    return res.redirect(301, `/rankings${qs ? `?${qs}` : ""}`);
  });

  app.get(["/map", "/map/:id"], (req, res) => {
    const queryIdx = req.originalUrl.indexOf("?");
    const search = queryIdx >= 0 ? req.originalUrl.slice(queryIdx) : "";
    const rawId =
      typeof req.params.id === "string" ? req.params.id.trim() : "";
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

  // Modular API routes
  registerDataRoutes(app, { ogCache });
  registerOgRoutes(app, { ogCache });
  registerSubmitRoutes(app, { isProd });

  if (!isProd) {
    const vitePromise = import("vite").then(
      ({ createServer: createViteServer }) =>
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
        let template = await fs.readFile(
          path.join(process.cwd(), "index.html"),
          "utf-8",
        );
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
        const baseTemplate =
          cachedIndexHtml || (await ensureProductionIndexHtml());
        if (!baseTemplate) {
          return res
            .status(503)
            .send("Application build temporarily unavailable");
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

          const html = injectMetaTags(baseTemplate, {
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

  return { app, ensureProductionIndexHtml };
}

export async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;
  const { app, ensureProductionIndexHtml } = createServerApp();
  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
    void ensureProductionIndexHtml();
    warmSnapshotCache();
  });
  // Prevent Node's 5s default keep-alive timeout from racing reverse proxies (Cloud Run/Render/Cloudflare)
  // during multi-chunk resumable video uploads.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  return server;
}

const isMainEntry =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainEntry && !process.env.VITEST) {
  void startServer();
}
