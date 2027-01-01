import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import type satoriType from "satori";
import { createTimeoutSignal } from "./asr-utils.ts";

let ogEnginesPromise: Promise<{
  satori: typeof satoriType;
  Resvg: typeof import("@resvg/resvg-js").Resvg;
}> | null = null;

function loadOgEngines() {
  if (!ogEnginesPromise) {
    ogEnginesPromise = Promise.all([
      import("satori").then((m) => m.default),
      import("@resvg/resvg-js").then((m) => m.Resvg),
    ]).then(([satori, Resvg]) => ({ satori, Resvg }));
  }
  return ogEnginesPromise;
}

export const MAPBOX_OG_ZOOM = 13;
export const MAPBOX_OG_WIDTH = 1200;
export const MAPBOX_OG_HEIGHT = 630;

let loggedMissingMapboxToken = false;
let loggedMapboxAuthError = false;
let cachedFontData: Buffer | null = null;
let cachedDisplayFontData: Buffer | null = null;
let cachedMonoFontData: Buffer | null = null;

export async function getOgFontData(rootDir = process.cwd()): Promise<Buffer> {
  if (!cachedFontData) {
    cachedFontData = await fs.readFile(
      path.join(
        rootDir,
        "node_modules",
        "@fontsource",
        "inter",
        "files",
        "inter-latin-700-normal.woff",
      ),
    );
  }
  return cachedFontData;
}

export async function getSpaceGroteskFontData(rootDir = process.cwd()): Promise<Buffer> {
  if (!cachedDisplayFontData) {
    try {
      cachedDisplayFontData = await fs.readFile(
        path.join(
          rootDir,
          "node_modules",
          "@fontsource",
          "space-grotesk",
          "files",
          "space-grotesk-latin-700-normal.woff",
        ),
      );
    } catch {
      cachedDisplayFontData = await getOgFontData(rootDir);
    }
  }
  return cachedDisplayFontData;
}

export async function getJetBrainsMonoFontData(rootDir = process.cwd()): Promise<Buffer> {
  if (!cachedMonoFontData) {
    try {
      cachedMonoFontData = await fs.readFile(
        path.join(
          rootDir,
          "node_modules",
          "@fontsource",
          "jetbrains-mono",
          "files",
          "jetbrains-mono-latin-700-normal.woff",
        ),
      );
    } catch {
      cachedMonoFontData = await getOgFontData(rootDir);
    }
  }
  return cachedMonoFontData;
}

export class OgImageCache {
  private cache = new Map<string, Buffer>();
  private readonly maxKeys: number;
  private readonly maxBytes: number;
  private totalBytes = 0;

  constructor(maxKeys = 500, maxBytes = 24 * 1024 * 1024) {
    this.maxKeys = maxKeys;
    this.maxBytes = maxBytes;
  }

  get(title: string, desc: string): Buffer | null {
    const key = this.hash(title, desc);
    if (this.cache.has(key)) {
      const buffer = this.cache.get(key)!;
      this.cache.delete(key);
      this.cache.set(key, buffer);
      return buffer;
    }
    return null;
  }

  set(title: string, desc: string, buffer: Buffer): void {
    if (buffer.length > this.maxBytes) return;
    const key = this.hash(title, desc);
    const existing = this.cache.get(key);
    if (existing) {
      this.totalBytes -= existing.length;
      this.cache.delete(key);
    }
    while (
      this.cache.size > 0 &&
      (this.cache.size >= this.maxKeys || this.totalBytes + buffer.length > this.maxBytes)
    ) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey === undefined) break;
      const oldestBuf = this.cache.get(oldestKey);
      if (oldestBuf) this.totalBytes -= oldestBuf.length;
      this.cache.delete(oldestKey);
    }
    this.cache.set(key, buffer);
    this.totalBytes += buffer.length;
  }

  stats() {
    return {
      entries: this.cache.size,
      maxEntries: this.maxKeys,
      bytes: this.totalBytes,
      maxBytes: this.maxBytes,
    };
  }

  private hash(title: string, desc: string): string {
    return crypto
      .createHash("sha256")
      .update(`${title}||${desc}`)
      .digest("hex");
  }
}

export function toCodePoint(unicodeSurrogates: string): string {
  const r: string[] = [];
  let c: number;
  let p = 0;
  let i = 0;
  while (i < unicodeSurrogates.length) {
    c = unicodeSurrogates.charCodeAt(i++);
    if (p) {
      r.push((65536 + ((p - 55296) << 10) + (c - 56320)).toString(16));
      p = 0;
    } else if (55296 <= c && c <= 56319) {
      p = c;
    } else {
      r.push(c.toString(16));
    }
  }
  return r.filter((cp) => cp !== "fe0f").join("-");
}

const emojiCache = new Map<string, string>();
const emojiInflight = new Map<string, Promise<string>>();
const SAFE_FLAG_FILENAME = /^[a-f0-9-]{1,64}\.svg$/;

export function isValidSvgMarkup(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  return (
    (lower.startsWith("<svg") || lower.startsWith("<?xml")) &&
    lower.includes("<svg") &&
    lower.includes("</svg>")
  );
}

export function resolveSafeFlagCacheFilePath(
  cacheDir: string,
  filename: string,
): string | null {
  if (!SAFE_FLAG_FILENAME.test(filename)) return null;
  const resolvedRoot = path.resolve(cacheDir);
  const resolvedTarget = path.resolve(resolvedRoot, filename);
  if (
    resolvedTarget !== resolvedRoot &&
    !resolvedTarget.startsWith(`${resolvedRoot}${path.sep}`)
  ) {
    return null;
  }
  return resolvedTarget;
}

export async function fetchEmojiDataUri(
  segment: string,
  options?: { cacheDir?: string; onDiskWrite?: () => void },
): Promise<string> {
  const cp = toCodePoint(segment);
  if (!cp) return "";
  if (emojiCache.has(cp)) return emojiCache.get(cp)!;
  if (emojiInflight.has(cp)) return emojiInflight.get(cp)!;

  const promise = (async () => {
    const filename = `${cp}.svg`;
    const diskPath = options?.cacheDir
      ? resolveSafeFlagCacheFilePath(options.cacheDir, filename)
      : null;

    if (diskPath) {
      try {
        const cachedSvg = await fs.readFile(diskPath, "utf8");
        if (isValidSvgMarkup(cachedSvg)) {
          const uri = `data:image/svg+xml;base64,${Buffer.from(cachedSvg).toString("base64")}`;
          emojiCache.set(cp, uri);
          return uri;
        }
      } catch {
        // Cache miss or unreadable file; fall through to network fetch
      }
    }

    const url = `https://cdnjs.cloudflare.com/ajax/libs/twemoji/14.0.2/svg/${cp}.svg`;
    try {
      const res = await fetch(url, { signal: createTimeoutSignal(5000) });
      if (res.ok) {
        const text = await res.text();
        if (isValidSvgMarkup(text)) {
          if (diskPath && options?.cacheDir) {
            try {
              await fs.mkdir(path.resolve(options.cacheDir), { recursive: true });
              const tmpPath = `${diskPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
              await fs.writeFile(tmpPath, text, "utf8");
              await fs.rename(tmpPath, diskPath);
              options.onDiskWrite?.();
            } catch {
              // Non-fatal disk cache write failure
            }
          }
          const uri = `data:image/svg+xml;base64,${Buffer.from(text).toString("base64")}`;
          emojiCache.set(cp, uri);
          return uri;
        }
      }
    } catch {
      // Ignore failed or timed-out emoji fetch
    }
    emojiCache.set(cp, "");
    return "";
  })();

  emojiInflight.set(cp, promise);
  try {
    return await promise;
  } finally {
    emojiInflight.delete(cp);
  }
}

const staticMapCache = new Map<string, string | null>();
const staticMapInflight = new Map<string, Promise<MapBackdropResult>>();
const MAX_STATIC_MAP_CACHE_ENTRIES = 1000;
const AUTH_CIRCUIT_BREAKER_MS = 10 * 60 * 1000;
let mapboxAuthBlockedUntil = 0;

export type MapBackdropSource = "memory" | "disk" | "network" | "auth-blocked" | "none";

export interface MapBackdropOptions {
  cacheDir?: string;
}

export interface MapBackdropResult {
  dataUri: string | null;
  source: MapBackdropSource;
  cacheFilename: string | null;
}

const SAFE_BACKDROP_FILENAME = /^[a-f0-9]{16}\.(png|jpg|webp)$/;

export function resetMapboxAuthCircuitBreakerForTest(): void {
  mapboxAuthBlockedUntil = 0;
  loggedMapboxAuthError = false;
  staticMapCache.clear();
  staticMapInflight.clear();
}

export function detectImageMimeFromMagicBytes(buf: Buffer): "image/png" | "image/jpeg" | "image/webp" | null {
  if (!buf || buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "image/png";
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

function mimeToExt(mime: "image/png" | "image/jpeg" | "image/webp"): "png" | "jpg" | "webp" {
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/webp") return "webp";
  return "png";
}

export function resolveSafeCacheFilePath(cacheDir: string, filename: string): string | null {
  if (!SAFE_BACKDROP_FILENAME.test(filename)) return null;
  const resolvedRoot = path.resolve(cacheDir);
  const resolvedTarget = path.resolve(resolvedRoot, filename);
  if (
    resolvedTarget !== resolvedRoot &&
    !resolvedTarget.startsWith(`${resolvedRoot}${path.sep}`)
  ) {
    return null;
  }
  return resolvedTarget;
}

function hashBackdropKey(key: string): string {
  return crypto.createHash("sha256").update(key).digest("hex").slice(0, 16);
}

function setBoundedStaticMapCache(key: string, value: string | null) {
  if (staticMapCache.has(key)) {
    staticMapCache.delete(key);
  } else if (staticMapCache.size >= MAX_STATIC_MAP_CACHE_ENTRIES) {
    const oldestKey = staticMapCache.keys().next().value;
    if (oldestKey !== undefined) {
      staticMapCache.delete(oldestKey);
    }
  }
  staticMapCache.set(key, value);
}

export async function pruneOrphanOgBackdrops(
  cacheDir: string,
  activeFilenames: Set<string>,
): Promise<number> {
  let removed = 0;
  const resolvedRoot = path.resolve(cacheDir);
  try {
    const entries = await fs.readdir(resolvedRoot);
    for (const entry of entries) {
      if (!SAFE_BACKDROP_FILENAME.test(entry)) continue;
      if (activeFilenames.has(entry)) continue;
      const target = resolveSafeCacheFilePath(resolvedRoot, entry);
      if (!target) continue;
      try {
        await fs.unlink(target);
        removed++;
      } catch {
        // Ignore race condition on delete
      }
    }
  } catch {
    // Cache directory may not exist yet
  }
  return removed;
}

export async function getMapBackgroundWithMeta(
  coords: [number, number] | null,
  options?: MapBackdropOptions,
): Promise<MapBackdropResult> {
  if (!coords) return { dataUri: null, source: "none", cacheFilename: null };
  const [lat, lon] = coords;
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    Math.abs(lat) > 85.0511 ||
    Math.abs(lon) > 180
  ) {
    return { dataUri: null, source: "none", cacheFilename: null };
  }

  const style = (
    process.env.MAPBOX_OG_STYLE ||
    process.env.VITE_MAPBOX_DARK_STYLE ||
    "mapbox/dark-v11"
  )
    .trim()
    .replace(/^\/+|\/+$/g, "");
  const key = `${style}:${lat.toFixed(4)},${lon.toFixed(4)}:${MAPBOX_OG_ZOOM}:${MAPBOX_OG_WIDTH}x${MAPBOX_OG_HEIGHT}`;
  const hashId = hashBackdropKey(key);
  const cacheDir = options?.cacheDir;

  if (staticMapCache.has(key)) {
    const cached = staticMapCache.get(key) ?? null;
    staticMapCache.delete(key);
    staticMapCache.set(key, cached);
    const ext = cached?.startsWith("data:image/jpeg")
      ? "jpg"
      : cached?.startsWith("data:image/webp")
        ? "webp"
        : "png";
    return {
      dataUri: cached,
      source: cached ? "memory" : "none",
      cacheFilename: cached ? `${hashId}.${ext}` : null,
    };
  }

  if (staticMapInflight.has(key)) {
    return staticMapInflight.get(key)!;
  }

  const promise: Promise<MapBackdropResult> = (async () => {
    // 1. Check persistent disk cache first (works even without a network token!)
    if (cacheDir) {
      for (const ext of ["png", "jpg", "webp"] as const) {
        const candidateName = `${hashId}.${ext}`;
        const candidatePath = resolveSafeCacheFilePath(cacheDir, candidateName);
        if (!candidatePath) continue;
        try {
          const buf = await fs.readFile(candidatePath);
          const detectedMime = detectImageMimeFromMagicBytes(buf);
          if (detectedMime) {
            const dataUri = `data:${detectedMime};base64,${buf.toString("base64")}`;
            setBoundedStaticMapCache(key, dataUri);
            return { dataUri, source: "disk" as const, cacheFilename: candidateName };
          }
          // Corrupted file on disk: remove so it can be cleanly refreshed
          await fs.unlink(candidatePath).catch(() => {});
        } catch {
          // Cache miss for this extension
        }
      }
    }

    // 2. Check auth circuit breaker before hitting Mapbox network
    if (Date.now() < mapboxAuthBlockedUntil) {
      return { dataUri: null, source: "auth-blocked" as const, cacheFilename: null };
    }

    const token = (
      process.env.MAPBOX_SERVER_TOKEN ||
      process.env.VITE_MAPBOX_ACCESS_TOKEN ||
      ""
    ).trim();
    if (!token) {
      if (!loggedMissingMapboxToken) {
        loggedMissingMapboxToken = true;
        console.warn(
          "Mapbox token missing (MAPBOX_SERVER_TOKEN / VITE_MAPBOX_ACCESS_TOKEN); generating OG images without map background.",
        );
      }
      return { dataUri: null, source: "none" as const, cacheFilename: null };
    }

    const url = `https://api.mapbox.com/styles/v1/${style}/static/${lon.toFixed(5)},${lat.toFixed(5)},${MAPBOX_OG_ZOOM},0/${MAPBOX_OG_WIDTH}x${MAPBOX_OG_HEIGHT}?attribution=false&logo=false&access_token=${encodeURIComponent(token)}`;
    try {
      const res = await fetch(url, { signal: createTimeoutSignal(10000) });
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          mapboxAuthBlockedUntil = Date.now() + AUTH_CIRCUIT_BREAKER_MS;
          if (!loggedMapboxAuthError) {
            loggedMapboxAuthError = true;
            console.warn(
              `Mapbox Static Images API returned HTTP ${res.status}. Pausing backdrop fetches for 10m. If VITE_MAPBOX_ACCESS_TOKEN is URL-restricted, set MAPBOX_SERVER_TOKEN.`,
            );
          }
          return { dataUri: null, source: "auth-blocked" as const, cacheFilename: null };
        }
        setBoundedStaticMapCache(key, null);
        return { dataUri: null, source: "none" as const, cacheFilename: null };
      }

      const arrayBuffer = await res.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      const detectedMime = detectImageMimeFromMagicBytes(buffer);
      if (!detectedMime) {
        setBoundedStaticMapCache(key, null);
        return { dataUri: null, source: "none" as const, cacheFilename: null };
      }

      const dataUri = `data:${detectedMime};base64,${buffer.toString("base64")}`;
      setBoundedStaticMapCache(key, dataUri);

      const cacheFilename = `${hashId}.${mimeToExt(detectedMime)}`;
      if (cacheDir) {
        try {
          await fs.mkdir(cacheDir, { recursive: true });
          const targetPath = resolveSafeCacheFilePath(cacheDir, cacheFilename);
          if (targetPath) {
            await fs.writeFile(targetPath, buffer);
          }
        } catch {
          // Non-fatal: disk write failure still preserves in-memory result
        }
      }

      return { dataUri, source: "network" as const, cacheFilename };
    } catch {
      return { dataUri: null, source: "none" as const, cacheFilename: null };
    }
  })();

  staticMapInflight.set(key, promise);
  try {
    return await promise;
  } finally {
    staticMapInflight.delete(key);
  }
}

export async function getMapBackground(
  coords: [number, number] | null,
  options?: MapBackdropOptions,
): Promise<string | null> {
  const result = await getMapBackgroundWithMeta(coords, options);
  return result.dataUri;
}

export interface OgStat {
  value: string;
  label: string;
}

export interface OgCardVisualOptions {
  eyebrow?: string;
  accentHex?: string;
  accentLightHex?: string;
}

/**
 * Maximum Y coordinate (`474px` out of `630px`, leaving `156px` bottom clearance)
 * so iOS iMessage (`LPLinkView`) and Instagram DM link-preview footer bars never
 * occlude headlines, sublines, or stat strips.
 */
export const OG_SAFE_ZONE_MAX_Y = 474;
export const OG_SAFE_ZONE_PADDING_X = 84;
export const OG_RENDER_TEMPLATE_VERSION = "asr-og-v5-safezone-crisp-white";
export const OG_IMAGE_CACHE_BUST = "v5";

export function formatOgStatValue(raw: string, label?: string): string {
  const trimmed = String(raw || "").trim();
  if (/^\d{4,}$/.test(trimmed) && !/YEAR|SEASON|DATE/i.test(String(label || ""))) {
    return Number(trimmed).toLocaleString("en-US");
  }
  return trimmed;
}

export function estimateVisualCharLength(raw: string): number {
  const str = String(raw || "").trim();
  if (!str) return 0;
  const withoutFlags = str.replace(/(?:[\uD83C][\uDDE6-\uDDFF]){2}/g, "@@");
  const withoutEmoji = withoutFlags.replace(
    /\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*/gu,
    "@@",
  );
  return withoutEmoji.length;
}

export function clampOgText(raw: string, maxVisualChars: number): string {
  const trimmed = String(raw || "").replace(/\s+/g, " ").trim();
  if (estimateVisualCharLength(trimmed) <= maxVisualChars) return trimmed;
  const tokens = Array.from(trimmed);
  let out = "";
  let count = 0;
  for (const ch of tokens) {
    if (count + 1 > maxVisualChars - 1) break;
    out += ch;
    count += 1;
  }
  const wordBoundary = out.lastIndexOf(" ");
  if (wordBoundary >= Math.floor(out.length * 0.65)) {
    out = out.slice(0, wordBoundary);
  }
  return `${out.replace(/[\s·/|—–-]+$/g, "")}…`;
}

export function getOgImageSvg(
  title: string,
  desc: string,
  type?: "player" | "course",
  stats?: OgStat[],
  mapImageDataUri?: string | null,
  visualOpts?: OgCardVisualOptions,
) {
  const cleanStats = (stats || [])
    .filter(
      (s) => s && String(s.value || "").trim() && String(s.label || "").trim(),
    )
    .slice(0, 4)
    .map((s) => {
      const label = String(s.label || "").trim();
      return {
        value: formatOgStatValue(String(s.value || ""), label),
        label,
      };
    });
  const hasStats = cleanStats.length > 0;
  const statCount = cleanStats.length;

  const accentHex = visualOpts?.accentHex || "#f4792f";
  const accentLightHex = visualOpts?.accentLightHex || "#f99b52";
  const defaultEyebrow =
    type === "course" ? "SPEED COURSE" : type === "player" ? "PLAYER PROFILE" : "";
  const eyebrowText = String(visualOpts?.eyebrow ?? defaultEyebrow).trim();

  const rawDesc = String(desc || "").trim();
  const hasLocationPin = rawDesc.startsWith("📍");
  const normalizedDesc = rawDesc
    .replace(/^📍\s*/u, "")
    .replace(/\s*(?:\||·)\s*/g, " / ");

  const safeTitle = clampOgText(title, 48);
  const safeDesc = clampOgText(normalizedDesc, 68);
  const titleVisLen = estimateVisualCharLength(safeTitle);
  const descVisLen = estimateVisualCharLength(safeDesc);

  const headlineFontSize = hasStats
    ? titleVisLen <= 16
      ? 80
      : titleVisLen <= 22
        ? 68
        : titleVisLen <= 30
          ? 56
          : titleVisLen <= 40
            ? 48
            : 42
    : titleVisLen <= 18
      ? 86
      : titleVisLen <= 28
        ? 70
        : 56;

  const maxStatValLen = cleanStats.reduce(
    (max, s) => Math.max(max, String(s.value || "").length),
    0,
  );
  const statValueFontSize =
    statCount <= 2
      ? maxStatValLen >= 9
        ? 54
        : maxStatValLen >= 7
          ? 62
          : 68
      : statCount === 3
        ? maxStatValLen >= 8
          ? 48
          : maxStatValLen >= 6
            ? 56
            : 62
        : maxStatValLen >= 8
          ? 42
          : maxStatValLen >= 6
            ? 48
            : 56;

  const statLabelFontSize = statCount <= 2 ? 22 : 20;

  return {
    type: "div",
    props: {
      style: {
        display: "flex",
        width: MAPBOX_OG_WIDTH,
        height: MAPBOX_OG_HEIGHT,
        flexDirection: "column",
        backgroundColor: "#09090b",
        color: "#ffffff",
        fontFamily: "Inter",
        position: "relative",
        overflow: "hidden",
        boxSizing: "border-box",
      },
      children: [
        ...(mapImageDataUri
          ? [
              {
                type: "img",
                props: {
                  src: mapImageDataUri,
                  width: MAPBOX_OG_WIDTH,
                  height: MAPBOX_OG_HEIGHT,
                  style: {
                    position: "absolute",
                    left: 0,
                    top: 0,
                    width: MAPBOX_OG_WIDTH,
                    height: MAPBOX_OG_HEIGHT,
                    objectFit: "cover",
                    opacity: 0.68,
                  },
                },
              },
              {
                type: "div",
                props: {
                  style: {
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: MAPBOX_OG_WIDTH,
                    height: MAPBOX_OG_HEIGHT,
                    backgroundImage:
                      "linear-gradient(90deg, rgba(9, 9, 11, 0.94) 0%, rgba(9, 9, 11, 0.70) 52%, rgba(9, 9, 11, 0.42) 100%)",
                  },
                },
              },
              {
                type: "div",
                props: {
                  style: {
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: MAPBOX_OG_WIDTH,
                    height: MAPBOX_OG_HEIGHT,
                    backgroundImage:
                      "linear-gradient(180deg, rgba(9, 9, 11, 0.72) 0%, rgba(9, 9, 11, 0.22) 45%, rgba(9, 9, 11, 0.92) 100%)",
                  },
                },
              },
            ]
          : [
              {
                type: "div",
                props: {
                  style: {
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: MAPBOX_OG_WIDTH,
                    height: MAPBOX_OG_HEIGHT,
                    backgroundImage:
                      "radial-gradient(circle at 86% 18%, rgba(244, 121, 47, 0.24) 0%, rgba(9, 9, 11, 0) 54%)",
                  },
                },
              },
              {
                type: "div",
                props: {
                  style: {
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: MAPBOX_OG_WIDTH,
                    height: MAPBOX_OG_HEIGHT,
                    backgroundImage:
                      "radial-gradient(circle at 12% 88%, rgba(249, 155, 82, 0.11) 0%, rgba(9, 9, 11, 0) 48%)",
                  },
                },
              },
            ]),
        {
          type: "div",
          props: {
            style: {
              position: "absolute",
              top: 0,
              left: 0,
              width: MAPBOX_OG_WIDTH,
              height: 5,
              backgroundImage: `linear-gradient(90deg, ${accentHex} 0%, ${accentLightHex} 100%)`,
            },
          },
        },
        {
          type: "div",
          props: {
            style: {
              position: "relative",
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              width: MAPBOX_OG_WIDTH,
              height: OG_SAFE_ZONE_MAX_Y,
              padding: `44px ${OG_SAFE_ZONE_PADDING_X}px 0px ${OG_SAFE_ZONE_PADDING_X}px`,
              boxSizing: "border-box",
            },
            children: [
              {
                type: "div",
                props: {
                  style: {
                    display: "flex",
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    width: "100%",
                    boxSizing: "border-box",
                  },
                  children: [
                    {
                      type: "div",
                      props: {
                        style: {
                          display: "flex",
                          alignItems: "center",
                          gap: "14px",
                        },
                        children: [
                          {
                            type: "div",
                            props: {
                              style: {
                                width: 10,
                                height: 26,
                                borderRadius: 3,
                                backgroundColor: accentHex,
                              },
                            },
                          },
                          {
                            type: "div",
                            props: {
                              style: {
                                fontFamily: "Space Grotesk",
                                fontSize: 25,
                                fontWeight: 700,
                                color: "#ffffff",
                                letterSpacing: "0.10em",
                                textTransform: "uppercase",
                              },
                              children: "APEX SPEED RUN",
                            },
                          },
                        ],
                      },
                    },
                    ...(eyebrowText
                      ? [
                          {
                            type: "div",
                            props: {
                              style: {
                                display: "flex",
                                alignItems: "center",
                                gap: "10px",
                                padding: "8px 18px",
                                borderRadius: 999,
                                backgroundColor: "rgba(9, 9, 11, 0.84)",
                                border: "1.5px solid rgba(255, 255, 255, 0.16)",
                                boxSizing: "border-box",
                              },
                              children: [
                                {
                                  type: "div",
                                  props: {
                                    style: {
                                      width: 8,
                                      height: 8,
                                      borderRadius: 999,
                                      backgroundColor: accentHex,
                                    },
                                  },
                                },
                                {
                                  type: "div",
                                  props: {
                                    style: {
                                      fontFamily: "Space Grotesk",
                                      fontSize: 17,
                                      fontWeight: 700,
                                      color: "#ffffff",
                                      letterSpacing: "0.10em",
                                      textTransform: "uppercase",
                                    },
                                    children: eyebrowText,
                                  },
                                },
                              ],
                            },
                          },
                        ]
                      : []),
                  ],
                },
              },
              {
                type: "div",
                props: {
                  style: {
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "center",
                    flex: 1,
                    width: "100%",
                    paddingTop: "10px",
                    paddingBottom: "14px",
                    boxSizing: "border-box",
                  },
                  children: [
                    {
                      type: "div",
                      props: {
                        style: {
                          fontFamily: "Space Grotesk",
                          fontSize: headlineFontSize,
                          fontWeight: 700,
                          lineHeight: 1.04,
                          color: "#ffffff",
                          letterSpacing: "-0.03em",
                          textTransform: "uppercase",
                        },
                        children: safeTitle,
                      },
                    },
                    ...(safeDesc
                      ? [
                          {
                            type: "div",
                            props: {
                              style: {
                                display: "flex",
                                alignItems: "center",
                                gap: "10px",
                                marginTop: "14px",
                              },
                              children: [
                                ...(hasLocationPin
                                  ? [
                                      {
                                        type: "svg",
                                        props: {
                                          width: 22,
                                          height: 22,
                                          viewBox: "0 0 24 24",
                                          fill: "none",
                                          stroke: accentHex,
                                          strokeWidth: 2.6,
                                          strokeLinecap: "round",
                                          strokeLinejoin: "round",
                                          style: {
                                            flexShrink: 0,
                                          },
                                          children: [
                                            {
                                              type: "path",
                                              props: {
                                                d: "M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z",
                                              },
                                            },
                                            {
                                              type: "circle",
                                              props: {
                                                cx: 12,
                                                cy: 10,
                                                r: 3,
                                              },
                                            },
                                          ],
                                        },
                                      },
                                    ]
                                  : []),
                                {
                                  type: "div",
                                  props: {
                                    style: {
                                      fontSize: hasStats
                                        ? descVisLen > 52
                                          ? 23
                                          : 26
                                        : 32,
                                      color: "#e4e4e7",
                                      lineHeight: 1.24,
                                      letterSpacing: "0.03em",
                                      fontWeight: 700,
                                      textTransform: "uppercase",
                                    },
                                    children: safeDesc,
                                  },
                                },
                              ],
                            },
                          },
                        ]
                      : []),
                  ],
                },
              },
              ...(hasStats
                ? [
                    {
                      type: "div",
                      props: {
                        style: {
                          display: "flex",
                          flexDirection: "row",
                          alignItems: "stretch",
                          width: "100%",
                          borderRadius: 18,
                          backgroundColor: "rgba(12, 12, 16, 0.88)",
                          border: "1.5px solid rgba(255, 255, 255, 0.16)",
                          overflow: "hidden",
                          boxSizing: "border-box",
                        },
                        children: cleanStats.map((stat, idx) => ({
                          type: "div",
                          props: {
                            style: {
                              display: "flex",
                              flexDirection: "column",
                              justifyContent: "center",
                              flex: 1,
                              padding:
                                statCount <= 2
                                  ? "20px 30px"
                                  : statCount === 3
                                    ? "18px 26px"
                                    : "18px 24px",
                              borderLeft:
                                idx > 0
                                  ? "1px solid rgba(255, 255, 255, 0.14)"
                                  : "none",
                              boxSizing: "border-box",
                            },
                            children: [
                              {
                                type: "div",
                                props: {
                                  style: {
                                    fontFamily: "JetBrains Mono",
                                    fontSize: statValueFontSize,
                                    fontWeight: 700,
                                    color:
                                      stat.value === "--"
                                        ? "rgba(255, 255, 255, 0.36)"
                                        : "#ffffff",
                                    lineHeight: 1.0,
                                    letterSpacing: "-0.04em",
                                  },
                                  children: stat.value,
                                },
                              },
                              {
                                type: "div",
                                props: {
                                  style: {
                                    fontFamily: "Space Grotesk",
                                    fontSize: statLabelFontSize,
                                    fontWeight: 700,
                                    color: "#ffffff",
                                    textTransform: "uppercase",
                                    letterSpacing: "0.08em",
                                    lineHeight: 1.0,
                                    marginTop: "10px",
                                  },
                                  children: stat.label,
                                },
                              },
                            ],
                          },
                        })),
                      },
                    },
                  ]
                : []),
            ],
          },
        },
        {
          type: "div",
          props: {
            style: {
              position: "absolute",
              left: OG_SAFE_ZONE_PADDING_X,
              right: OG_SAFE_ZONE_PADDING_X,
              bottom: 28,
              width: MAPBOX_OG_WIDTH - OG_SAFE_ZONE_PADDING_X * 2,
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingTop: "14px",
              borderTop: "1px solid rgba(255, 255, 255, 0.08)",
              boxSizing: "border-box",
            },
            children: [
              {
                type: "div",
                props: {
                  style: {
                    fontFamily: "JetBrains Mono",
                    fontSize: 15,
                    fontWeight: 700,
                    color: "rgba(255, 255, 255, 0.44)",
                    letterSpacing: "0.14em",
                    textTransform: "uppercase",
                  },
                  children: "APEXSPEEDRUN.COM",
                },
              },
              ...(mapImageDataUri
                ? [
                    {
                      type: "div",
                      props: {
                        style: {
                          fontSize: 13,
                          fontWeight: 700,
                          color: "rgba(255, 255, 255, 0.38)",
                          letterSpacing: "0.02em",
                        },
                        children: "© Mapbox © OpenStreetMap",
                      },
                    },
                  ]
                : []),
            ],
          },
        },
      ],
    },
  } as Parameters<typeof satoriType>[0];
}

const SAFE_RENDERED_OG_FILENAME = /^[a-f0-9]{32}\.png$/;

export function resolveSafeRenderedOgCacheFilePath(
  cacheDir: string,
  filename: string,
): string | null {
  if (!SAFE_RENDERED_OG_FILENAME.test(filename)) return null;
  const resolvedRoot = path.resolve(cacheDir);
  const resolvedTarget = path.resolve(resolvedRoot, filename);
  if (
    resolvedTarget !== resolvedRoot &&
    !resolvedTarget.startsWith(`${resolvedRoot}${path.sep}`)
  ) {
    return null;
  }
  return resolvedTarget;
}

export function computeOgRenderCacheFilename(opts: {
  title: string;
  desc: string;
  type?: "player" | "course";
  eyebrow?: string;
  accentHex?: string;
  stats?: OgStat[];
  mapImageDataUri?: string | null;
}): string {
  const hash = crypto.createHash("sha256");
  hash.update(OG_RENDER_TEMPLATE_VERSION);
  hash.update("\0");
  hash.update(opts.title);
  hash.update("\0");
  hash.update(opts.desc);
  hash.update("\0");
  hash.update(opts.type || "");
  hash.update("\0");
  hash.update(opts.eyebrow || "");
  hash.update("\0");
  hash.update(opts.accentHex || "");
  hash.update("\0");
  hash.update(JSON.stringify(opts.stats || []));
  hash.update("\0");
  if (opts.mapImageDataUri) {
    const backdropDigest = crypto
      .createHash("sha256")
      .update(opts.mapImageDataUri)
      .digest("hex");
    hash.update(backdropDigest);
  }
  return `${hash.digest("hex").slice(0, 32)}.png`;
}

export async function pruneOrphanRenderedOgPngs(
  cacheDir: string,
  activeFilenames: Set<string>,
): Promise<number> {
  let removed = 0;
  const resolvedRoot = path.resolve(cacheDir);
  try {
    const entries = await fs.readdir(resolvedRoot);
    for (const entry of entries) {
      if (!SAFE_RENDERED_OG_FILENAME.test(entry)) continue;
      if (activeFilenames.has(entry)) continue;
      const target = resolveSafeRenderedOgCacheFilePath(resolvedRoot, entry);
      if (!target) continue;
      try {
        await fs.unlink(target);
        removed++;
      } catch {
        // Ignore race condition on delete
      }
    }
  } catch {
    // Cache directory may not exist yet
  }
  return removed;
}

export async function generateOgPngBuffer(opts: {
  title: string;
  desc: string;
  fontData?: Buffer;
  type?: "player" | "course";
  eyebrow?: string;
  accentHex?: string;
  accentLightHex?: string;
  stats?: OgStat[];
  mapImageDataUri?: string | null;
  flagCacheDir?: string;
  onFlagCacheWrite?: () => void;
  renderedCacheDir?: string;
  activeRenderedFilenames?: Set<string>;
  onRenderedCacheHit?: () => void;
  onRenderedCacheWrite?: () => void;
}): Promise<Buffer> {
  let diskCachePath: string | null = null;
  if (opts.renderedCacheDir) {
    const cacheFilename = computeOgRenderCacheFilename(opts);
    opts.activeRenderedFilenames?.add(cacheFilename);
    diskCachePath = resolveSafeRenderedOgCacheFilePath(
      opts.renderedCacheDir,
      cacheFilename,
    );
    if (diskCachePath) {
      try {
        const cachedBuf = await fs.readFile(diskCachePath);
        if (detectImageMimeFromMagicBytes(cachedBuf) === "image/png") {
          opts.onRenderedCacheHit?.();
          return cachedBuf;
        }
        await fs.unlink(diskCachePath).catch(() => {});
      } catch {
        // Cache miss; proceed to Satori + Resvg render
      }
    }
  }

  const [{ satori, Resvg }, interFont, displayFont, monoFont] = await Promise.all([
    loadOgEngines(),
    opts.fontData ? Promise.resolve(opts.fontData) : getOgFontData(),
    getSpaceGroteskFontData(),
    getJetBrainsMonoFontData(),
  ]);
  const svg = await satori(
    getOgImageSvg(opts.title, opts.desc, opts.type, opts.stats, opts.mapImageDataUri, {
      eyebrow: opts.eyebrow,
      accentHex: opts.accentHex,
      accentLightHex: opts.accentLightHex,
    }),
    {
      width: MAPBOX_OG_WIDTH,
      height: MAPBOX_OG_HEIGHT,
      fonts: [
        {
          name: "Inter",
          data: interFont,
          weight: 700,
          style: "normal",
        },
        {
          name: "Space Grotesk",
          data: displayFont,
          weight: 700,
          style: "normal",
        },
        {
          name: "JetBrains Mono",
          data: monoFont,
          weight: 700,
          style: "normal",
        },
      ],
      loadAdditionalAsset: async (code, segment) => {
        if (code === "emoji") {
          return fetchEmojiDataUri(segment, {
            cacheDir: opts.flagCacheDir,
            onDiskWrite: opts.onFlagCacheWrite,
          });
        }
        return "";
      },
    },
  );

  const resvg = new Resvg(svg, {
    background: "#09090b",
    fitTo: { mode: "width", value: MAPBOX_OG_WIDTH },
  });

  const pngBuffer = Buffer.from(resvg.render().asPng());

  if (diskCachePath && opts.renderedCacheDir) {
    try {
      await fs.mkdir(path.resolve(opts.renderedCacheDir), { recursive: true });
      const tmpPath = `${diskCachePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
      await fs.writeFile(tmpPath, pngBuffer);
      await fs.rename(tmpPath, diskCachePath);
      opts.onRenderedCacheWrite?.();
    } catch {
      // Non-fatal disk cache write failure
    }
  }

  return pngBuffer;
}


