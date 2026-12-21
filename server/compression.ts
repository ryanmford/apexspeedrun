import crypto from "crypto";
import path from "path";
import fs from "fs/promises";
import zlib from "zlib";
import { promisify } from "util";
import type express from "express";

const gzipAsync = promisify(zlib.gzip);
const brotliAsync = promisify(zlib.brotliCompress);

export function etagMatches(req: express.Request, etag: string): boolean {
  const raw = req.headers["if-none-match"];
  if (!raw || typeof raw !== "string") return false;
  const cleanTarget = etag.replace(/^W\//, "").trim();
  return raw.split(",").some((candidate) => {
    const trimmed = candidate.trim();
    return trimmed === "*" || trimmed.replace(/^W\//, "") === cleanTarget;
  });
}

export interface CompressedEntityEntry {
  raw: string;
  gzip: Buffer;
  brotli: Buffer;
}

export const ENTITY_LRU_MAX = 200;
let entityCacheSnapTag = "";
const entityCompressedCache = new Map<string, CompressedEntityEntry>();

export function getEntityCacheStats() {
  return {
    entries: entityCompressedCache.size,
    maxEntries: ENTITY_LRU_MAX,
  };
}

export async function getOrCompressEntity(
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

export interface CachedSsrHtmlEntry extends CompressedEntityEntry {
  statusCode: number;
  etag: string;
}

export const SSR_HTML_LRU_MAX = 256;
let ssrHtmlCacheSnapTag = "";
const ssrHtmlCache = new Map<string, CachedSsrHtmlEntry>();

export function getSsrHtmlCacheStats() {
  return {
    entries: ssrHtmlCache.size,
    maxEntries: SSR_HTML_LRU_MAX,
  };
}

export async function getOrBuildSsrHtml(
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
  const entry: CachedSsrHtmlEntry = {
    raw: html,
    gzip,
    brotli,
    statusCode,
    etag,
  };
  if (ssrHtmlCache.size >= SSR_HTML_LRU_MAX) {
    const oldestKey = ssrHtmlCache.keys().next().value;
    if (oldestKey) ssrHtmlCache.delete(oldestKey);
  }
  ssrHtmlCache.set(cacheKey, entry);
  return entry;
}

export async function sendCompressedPayload(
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

export function createCompressedStaticMiddleware(distPath: string) {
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
        } else if (
          req.path.startsWith("/assets/") ||
          req.path.startsWith("/fonts/")
        ) {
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
