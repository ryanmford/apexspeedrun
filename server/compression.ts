import crypto from "crypto";
import path from "path";
import fs from "fs/promises";
import zlib from "zlib";
import { promisify } from "util";
import type express from "express";

const gzipRawAsync = promisify(zlib.gzip);
const brotliRawAsync = promisify(zlib.brotliCompress);

export function gzipAsync(buf: Buffer, level = 6): Promise<Buffer> {
  return gzipRawAsync(buf, { level });
}

export function brotliAsync(buf: Buffer, quality = 4): Promise<Buffer> {
  return brotliRawAsync(buf, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: quality },
  });
}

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
  byteSize: number;
}

export const ENTITY_LRU_MAX = 200;
export const ENTITY_LRU_MAX_BYTES = 24 * 1024 * 1024;
let entityMaxBytesLimit = ENTITY_LRU_MAX_BYTES;
let entityCacheSnapTag = "";
let entityCacheBytes = 0;
let entityCacheHits = 0;
let entityCacheMisses = 0;
let entityCacheNotFound = 0;
const entityCompressedCache = new Map<string, CompressedEntityEntry>();

function clearEntityCache() {
  entityCompressedCache.clear();
  entityCacheBytes = 0;
}

export function recordEntityDetailNotFound() {
  entityCacheNotFound++;
}

export function getEntityCacheStats() {
  return {
    entries: entityCompressedCache.size,
    maxEntries: ENTITY_LRU_MAX,
    bytes: entityCacheBytes,
    maxBytes: entityMaxBytesLimit,
    hits: entityCacheHits,
    misses: entityCacheMisses,
    notFound: entityCacheNotFound,
  };
}

export async function getOrCompressEntity(
  snapTag: string,
  key: string,
  buildRaw: () => string,
): Promise<CompressedEntityEntry> {
  if (entityCacheSnapTag !== snapTag) {
    clearEntityCache();
    entityCacheSnapTag = snapTag;
  }
  const existing = entityCompressedCache.get(key);
  if (existing) {
    entityCacheHits++;
    entityCompressedCache.delete(key);
    entityCompressedCache.set(key, existing);
    return existing;
  }
  entityCacheMisses++;
  const raw = buildRaw();
  const buf = Buffer.from(raw, "utf8");
  const [gzip, brotli] = await Promise.all([
    gzipAsync(buf, 6),
    brotliAsync(buf, 4),
  ]);
  const byteSize = buf.byteLength + gzip.byteLength + brotli.byteLength;
  const entry: CompressedEntityEntry = { raw, gzip, brotli, byteSize };
  if (byteSize > entityMaxBytesLimit) {
    return entry;
  }
  while (
    entityCompressedCache.size >= ENTITY_LRU_MAX ||
    (entityCompressedCache.size > 0 &&
      entityCacheBytes + byteSize > entityMaxBytesLimit)
  ) {
    const oldestKey = entityCompressedCache.keys().next().value;
    if (oldestKey === undefined) break;
    const evicted = entityCompressedCache.get(oldestKey);
    entityCompressedCache.delete(oldestKey);
    if (evicted) {
      entityCacheBytes = Math.max(0, entityCacheBytes - evicted.byteSize);
    }
  }
  entityCompressedCache.set(key, entry);
  entityCacheBytes += byteSize;
  return entry;
}

export interface CachedSsrHtmlEntry extends CompressedEntityEntry {
  statusCode: number;
  etag: string;
}

export const SSR_HTML_LRU_MAX = 256;
export const SSR_HTML_LRU_MAX_BYTES = 32 * 1024 * 1024;
let ssrHtmlMaxBytesLimit = SSR_HTML_LRU_MAX_BYTES;
let ssrHtmlCacheSnapTag = "";
let ssrHtmlCacheBytes = 0;
let ssrHtmlCacheHits = 0;
let ssrHtmlCacheMisses = 0;
const ssrHtmlCache = new Map<string, CachedSsrHtmlEntry>();

function clearSsrHtmlCache() {
  ssrHtmlCache.clear();
  ssrHtmlCacheBytes = 0;
}

export function getSsrHtmlCacheStats() {
  return {
    entries: ssrHtmlCache.size,
    maxEntries: SSR_HTML_LRU_MAX,
    bytes: ssrHtmlCacheBytes,
    maxBytes: ssrHtmlMaxBytesLimit,
    hits: ssrHtmlCacheHits,
    misses: ssrHtmlCacheMisses,
  };
}

export function __resetServerCompressionCachesForTests(limits?: {
  entityMaxBytes?: number;
  ssrHtmlMaxBytes?: number;
}) {
  clearEntityCache();
  clearSsrHtmlCache();
  entityCacheSnapTag = "";
  ssrHtmlCacheSnapTag = "";
  entityCacheHits = 0;
  entityCacheMisses = 0;
  entityCacheNotFound = 0;
  ssrHtmlCacheHits = 0;
  ssrHtmlCacheMisses = 0;
  entityMaxBytesLimit = limits?.entityMaxBytes ?? ENTITY_LRU_MAX_BYTES;
  ssrHtmlMaxBytesLimit = limits?.ssrHtmlMaxBytes ?? SSR_HTML_LRU_MAX_BYTES;
}

export async function getOrBuildSsrHtml(
  snapTag: string,
  cacheKey: string,
  buildHtml: () => Promise<{ html: string; statusCode: number }>,
): Promise<CachedSsrHtmlEntry> {
  if (ssrHtmlCacheSnapTag !== snapTag) {
    clearSsrHtmlCache();
    ssrHtmlCacheSnapTag = snapTag;
  }
  const existing = ssrHtmlCache.get(cacheKey);
  if (existing) {
    ssrHtmlCacheHits++;
    ssrHtmlCache.delete(cacheKey);
    ssrHtmlCache.set(cacheKey, existing);
    return existing;
  }
  ssrHtmlCacheMisses++;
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
    gzipAsync(buf, 6),
    brotliAsync(buf, 4),
  ]);
  const byteSize = buf.byteLength + gzip.byteLength + brotli.byteLength;
  const entry: CachedSsrHtmlEntry = {
    raw: html,
    gzip,
    brotli,
    byteSize,
    statusCode,
    etag,
  };
  if (byteSize > ssrHtmlMaxBytesLimit) {
    return entry;
  }
  while (
    ssrHtmlCache.size >= SSR_HTML_LRU_MAX ||
    (ssrHtmlCache.size > 0 && ssrHtmlCacheBytes + byteSize > ssrHtmlMaxBytesLimit)
  ) {
    const oldestKey = ssrHtmlCache.keys().next().value;
    if (oldestKey === undefined) break;
    const evicted = ssrHtmlCache.get(oldestKey);
    ssrHtmlCache.delete(oldestKey);
    if (evicted) {
      ssrHtmlCacheBytes = Math.max(0, ssrHtmlCacheBytes - evicted.byteSize);
    }
  }
  ssrHtmlCache.set(cacheKey, entry);
  ssrHtmlCacheBytes += byteSize;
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
        4,
      ));
    res.setHeader("Content-Encoding", "br");
    return res.status(status).send(compressed);
  }
  if (acceptEncoding.includes("gzip")) {
    const compressed =
      opts.gzip ||
      (await gzipAsync(
        typeof opts.raw === "string" ? Buffer.from(opts.raw, "utf8") : opts.raw,
        6,
      ));
    res.setHeader("Content-Encoding", "gzip");
    return res.status(status).send(compressed);
  }
  return res.status(status).send(opts.raw);
}

interface DynamicStaticCacheEntry {
  mtimeMs: number;
  size: number;
  raw: Buffer;
  gzip: Buffer;
  brotli: Buffer;
  etag: string;
  byteSize: number;
}

const STATIC_MEM_LRU_MAX = 64;
const STATIC_MEM_MAX_FILE_BYTES = 2 * 1024 * 1024;
const STATIC_MEM_MAX_TOTAL_BYTES = 16 * 1024 * 1024;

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
  const compressibleWithoutSidecar = new Set([
    ".js",
    ".css",
    ".json",
    ".svg",
    ".xml",
  ]);
  const dynamicStaticCache = new Map<string, DynamicStaticCacheEntry>();
  const inflightStatic = new Map<string, Promise<DynamicStaticCacheEntry>>();
  let dynamicStaticBytes = 0;

  const isImmutableAssetPath = (reqPath: string): boolean =>
    reqPath.startsWith("/assets/") || reqPath.startsWith("/fonts/");

  const resolveStaticCacheControl = (reqPath: string, ext: string): string => {
    if (
      reqPath.endsWith("service-worker.js") ||
      reqPath.endsWith("sw.js") ||
      reqPath.endsWith("manifest.json")
    ) {
      return "no-store";
    }
    if (isImmutableAssetPath(reqPath)) {
      return "public, max-age=31536000, immutable";
    }
    if (ext === ".json") {
      return "public, max-age=300, stale-while-revalidate=600";
    }
    return "public, max-age=3600";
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

    const cacheControl = resolveStaticCacheControl(req.path, ext);
    const immutableRequest = isImmutableAssetPath(req.path);

    // Zero-syscall fast-path for already-cached hashed immutable bundles (/assets/*, /fonts/*)
    if (
      immutableRequest &&
      candidates.length > 0 &&
      compressibleWithoutSidecar.has(ext)
    ) {
      const warmImmutable = dynamicStaticCache.get(resolvedFile);
      if (warmImmutable) {
        dynamicStaticCache.delete(resolvedFile);
        dynamicStaticCache.set(resolvedFile, warmImmutable);
        return await sendCompressedPayload(req, res, {
          raw: warmImmutable.raw,
          gzip: warmImmutable.gzip,
          brotli: warmImmutable.brotli,
          contentType: mime,
          etag: warmImmutable.etag,
          cacheControl,
        });
      }
    }

    for (const candidate of candidates) {
      const encodedPath = `${resolvedFile}${candidate.suffix}`;
      if (!encodedPath.startsWith(resolvedBase + path.sep)) continue;
      try {
        await fs.access(encodedPath);
        res.setHeader("Content-Encoding", candidate.encoding);
        res.setHeader("Content-Type", mime);
        res.setHeader("Vary", "Accept-Encoding");
        res.setHeader("Cache-Control", cacheControl);
        return res.sendFile(encodedPath);
      } catch {
        // precompressed sidecar not present
      }
    }

    if (candidates.length > 0 && compressibleWithoutSidecar.has(ext)) {
      try {
        const pendingInflight = inflightStatic.get(resolvedFile);
        if (pendingInflight) {
          const entry = await pendingInflight;
          return await sendCompressedPayload(req, res, {
            raw: entry.raw,
            gzip: entry.gzip,
            brotli: entry.brotli,
            contentType: mime,
            etag: entry.etag,
            cacheControl,
          });
        }

        const stat = await fs.stat(resolvedFile);
        if (stat.isFile() && stat.size > 0 && stat.size <= STATIC_MEM_MAX_FILE_BYTES) {
          let cached = dynamicStaticCache.get(resolvedFile);
          if (
            !cached ||
            cached.mtimeMs !== stat.mtimeMs ||
            cached.size !== stat.size
          ) {
            let pending = inflightStatic.get(resolvedFile);
            if (!pending) {
              pending = (async () => {
                if (cached) {
                  dynamicStaticCache.delete(resolvedFile);
                  dynamicStaticBytes = Math.max(
                    0,
                    dynamicStaticBytes - cached.byteSize,
                  );
                }
                const raw = await fs.readFile(resolvedFile);
                const [gzip, brotli] = await Promise.all([
                  gzipAsync(raw, 6),
                  brotliAsync(raw, 4),
                ]);
                const etag = `W/"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
                const byteSize =
                  raw.byteLength + gzip.byteLength + brotli.byteLength;
                const built: DynamicStaticCacheEntry = {
                  mtimeMs: stat.mtimeMs,
                  size: stat.size,
                  raw,
                  gzip,
                  brotli,
                  etag,
                  byteSize,
                };
                if (byteSize <= STATIC_MEM_MAX_TOTAL_BYTES) {
                  while (
                    dynamicStaticCache.size >= STATIC_MEM_LRU_MAX ||
                    (dynamicStaticCache.size > 0 &&
                      dynamicStaticBytes + byteSize >
                        STATIC_MEM_MAX_TOTAL_BYTES)
                  ) {
                    const oldestKey = dynamicStaticCache.keys().next().value;
                    if (!oldestKey) break;
                    const evicted = dynamicStaticCache.get(oldestKey);
                    dynamicStaticCache.delete(oldestKey);
                    if (evicted) {
                      dynamicStaticBytes = Math.max(
                        0,
                        dynamicStaticBytes - evicted.byteSize,
                      );
                    }
                  }
                  dynamicStaticCache.set(resolvedFile, built);
                  dynamicStaticBytes += byteSize;
                }
                return built;
              })().finally(() => {
                inflightStatic.delete(resolvedFile);
              });
              inflightStatic.set(resolvedFile, pending);
            }
            cached = await pending;
          } else {
            dynamicStaticCache.delete(resolvedFile);
            dynamicStaticCache.set(resolvedFile, cached);
          }

          return await sendCompressedPayload(req, res, {
            raw: cached.raw,
            gzip: cached.gzip,
            brotli: cached.brotli,
            contentType: mime,
            etag: cached.etag,
            cacheControl,
          });
        }
      } catch {
        // file missing or unreadable; fall through to express.static / 404
      }
    }

    return next();
  };
}
