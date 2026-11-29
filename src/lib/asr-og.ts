import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import satori from "satori";
import { Resvg } from "@resvg/resvg-js";

export const MAPBOX_OG_ZOOM = 13;
export const MAPBOX_OG_WIDTH = 1200;
export const MAPBOX_OG_HEIGHT = 630;

let loggedMissingMapboxToken = false;
let loggedMapboxAuthError = false;
let cachedFontData: Buffer | null = null;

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

async function fetchEmojiDataUri(segment: string): Promise<string> {
  const cp = toCodePoint(segment);
  if (!cp) return "";
  if (emojiCache.has(cp)) return emojiCache.get(cp)!;
  if (emojiInflight.has(cp)) return emojiInflight.get(cp)!;

  const promise = (async () => {
    const url = `https://cdnjs.cloudflare.com/ajax/libs/twemoji/14.0.2/svg/${cp}.svg`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        const text = await res.text();
        const uri = `data:image/svg+xml;base64,${Buffer.from(text).toString("base64")}`;
        emojiCache.set(cp, uri);
        return uri;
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
const staticMapInflight = new Map<string, Promise<string | null>>();
const MAX_STATIC_MAP_CACHE_ENTRIES = 250;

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

export async function getMapBackground(
  coords: [number, number] | null,
): Promise<string | null> {
  if (!coords) return null;
  const [lat, lon] = coords;
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    Math.abs(lat) > 85.0511 ||
    Math.abs(lon) > 180
  ) {
    return null;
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
    return null;
  }

  const style = (
    process.env.MAPBOX_OG_STYLE ||
    process.env.VITE_MAPBOX_DARK_STYLE ||
    "mapbox/dark-v11"
  )
    .trim()
    .replace(/^\/+|\/+$/g, "");
  const key = `${style}:${lat.toFixed(4)},${lon.toFixed(4)}`;

  if (staticMapCache.has(key)) {
    const cached = staticMapCache.get(key) ?? null;
    staticMapCache.delete(key);
    staticMapCache.set(key, cached);
    return cached;
  }
  if (staticMapInflight.has(key)) {
    return staticMapInflight.get(key)!;
  }

  const promise = (async () => {
    const url = `https://api.mapbox.com/styles/v1/${style}/static/${lon.toFixed(5)},${lat.toFixed(5)},${MAPBOX_OG_ZOOM},0/${MAPBOX_OG_WIDTH}x${MAPBOX_OG_HEIGHT}?attribution=false&logo=false&access_token=${encodeURIComponent(token)}`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (!res.ok) {
        if ((res.status === 401 || res.status === 403) && !loggedMapboxAuthError) {
          loggedMapboxAuthError = true;
          console.warn(
            `Mapbox Static Images API returned HTTP ${res.status}. If VITE_MAPBOX_ACCESS_TOKEN is URL-restricted, set MAPBOX_SERVER_TOKEN.`,
          );
        }
        setBoundedStaticMapCache(key, null);
        return null;
      }
      const contentType = (res.headers.get("content-type") || "image/png")
        .split(";")[0]
        .trim()
        .toLowerCase();
      if (!contentType.startsWith("image/")) {
        setBoundedStaticMapCache(key, null);
        return null;
      }
      const arrayBuffer = await res.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      const dataUri = `data:${contentType};base64,${buffer.toString("base64")}`;
      setBoundedStaticMapCache(key, dataUri);
      return dataUri;
    } catch {
      return null;
    }
  })();

  staticMapInflight.set(key, promise);
  try {
    return await promise;
  } finally {
    staticMapInflight.delete(key);
  }
}

export function getOgImageSvg(
  title: string,
  desc: string,
  _type?: "player" | "course",
  stats?: { value: string; label: string }[],
  mapImageDataUri?: string | null,
) {
  return {
    type: "div",
    props: {
      style: {
        display: "flex",
        height: "100%",
        width: "100%",
        flexDirection: "column",
        backgroundColor: "#09090b",
        color: "#ffffff",
        fontFamily: "Inter",
        padding: "60px 80px",
        border: "12px solid #27272a",
        position: "relative",
        overflow: "hidden",
      },
      children: [
        ...(mapImageDataUri
          ? [
              {
                type: "div",
                props: {
                  style: {
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    display: "flex",
                    opacity: 0.9,
                  },
                  children: [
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
                          width: "100%",
                          height: "100%",
                          objectFit: "cover",
                        },
                      },
                    },
                  ],
                },
              },
              {
                type: "div",
                props: {
                  style: {
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    backgroundImage:
                      "linear-gradient(to right, rgba(9, 9, 11, 0.94) 0%, rgba(9, 9, 11, 0.62) 44%, rgba(9, 9, 11, 0.28) 72%, rgba(9, 9, 11, 0.68) 100%)",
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
                    width: "100%",
                    height: "100%",
                    backgroundImage:
                      "linear-gradient(to bottom, rgba(9, 9, 11, 0.35) 0%, rgba(9, 9, 11, 0) 30%, rgba(9, 9, 11, 0) 65%, rgba(9, 9, 11, 0.55) 100%)",
                  },
                },
              },
              {
                type: "div",
                props: {
                  style: {
                    position: "absolute",
                    bottom: 16,
                    right: 24,
                    fontSize: 13,
                    fontWeight: 700,
                    color: "rgba(161, 161, 170, 0.55)",
                    letterSpacing: "0.02em",
                  },
                  children: "© Mapbox © OpenStreetMap",
                },
              },
            ]
          : []),
        {
          type: "div",
          props: {
            style: {
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              height: "100%",
            },
            children: [
              {
                type: "div",
                props: {
                  style: {
                    display: "flex",
                    alignItems: "center",
                    gap: "16px",
                  },
                  children: [
                    {
                      type: "div",
                      props: {
                        style: {
                          width: "14px",
                          height: "36px",
                          backgroundColor: "#3b82f6",
                          borderRadius: "4px",
                        },
                      },
                    },
                    {
                      type: "div",
                      props: {
                        style: {
                          fontSize: 36,
                          fontWeight: 700,
                          color: "#ffffff",
                          letterSpacing: "0.05em",
                          textTransform: "uppercase",
                        },
                        children: "APEX SPEED RUN",
                      },
                    },
                  ],
                },
              },
              {
                type: "div",
                props: {
                  style: {
                    display: "flex",
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "flex-end",
                    gap: "32px",
                    width: "100%",
                  },
                  children: [
                    {
                      type: "div",
                      props: {
                        style: {
                          display: "flex",
                          flexDirection: "column",
                          maxWidth:
                            stats && stats.length > 2
                              ? "580px"
                              : stats && stats.length > 0
                                ? "680px"
                                : "1050px",
                        },
                        children: [
                          {
                            type: "div",
                            props: {
                              style: {
                                fontSize: stats && stats.length > 0 ? 72 : 96,
                                fontWeight: 700,
                                marginBottom: "24px",
                                lineHeight: 1.08,
                                color: "#ffffff",
                                letterSpacing: "-0.04em",
                                textTransform: "uppercase",
                              },
                              children: title,
                            },
                          },
                          {
                            type: "div",
                            props: {
                              style: {
                                display: "flex",
                                alignItems: "center",
                              },
                              children: [
                                {
                                  type: "div",
                                  props: {
                                    style: {
                                      fontSize: stats && stats.length > 0 ? 32 : 40,
                                      color: "#d4d4d8",
                                      lineHeight: 1.2,
                                      letterSpacing: "-0.02em",
                                      fontWeight: 700,
                                    },
                                    children: desc,
                                  },
                                },
                              ],
                            },
                          },
                        ],
                      },
                    },
                    stats && stats.length > 0
                      ? {
                          type: "div",
                          props: {
                            style: {
                              display: "flex",
                              flexDirection: stats.length > 2 ? "row" : "column",
                              flexWrap: stats.length > 2 ? "wrap" : "nowrap",
                              alignItems: "flex-end",
                              justifyContent: "flex-end",
                              gap: stats.length > 2 ? "0px" : "40px",
                              width: stats.length > 2 ? "400px" : "auto",
                            },
                            children: stats.map((stat, i) => ({
                              type: "div",
                              props: {
                                style: {
                                  display: "flex",
                                  flexDirection: "column",
                                  alignItems: stats.length > 2 ? "flex-start" : "flex-end",
                                  textAlign: stats.length > 2 ? "left" : "right",
                                  width: stats.length > 2 ? "50%" : "auto",
                                  marginBottom: stats.length > 2 && i < 2 ? "32px" : "0px",
                                },
                                children: [
                                  {
                                    type: "div",
                                    props: {
                                      style: {
                                        fontSize: stats.length > 2 ? 64 : 100,
                                        fontWeight: 700,
                                        color: "#ffffff",
                                        lineHeight: 1,
                                        letterSpacing: "-0.05em",
                                      },
                                      children: stat.value,
                                    },
                                  },
                                  {
                                    type: "div",
                                    props: {
                                      style: {
                                        fontSize: stats.length > 2 ? 20 : 24,
                                        fontWeight: 700,
                                        color: "#d4d4d8",
                                        textTransform: "uppercase",
                                        letterSpacing: "0.05em",
                                        marginTop: stats.length > 2 ? "8px" : "16px",
                                      },
                                      children: stat.label,
                                    },
                                  },
                                ],
                              },
                            })),
                          },
                        }
                      : null,
                  ].filter(Boolean),
                },
              },
            ],
          },
        },
      ],
    },
  } as Parameters<typeof satori>[0];
}

export async function generateOgPngBuffer(opts: {
  title: string;
  desc: string;
  fontData: Buffer;
  type?: "player" | "course";
  stats?: { value: string; label: string }[];
  mapImageDataUri?: string | null;
}): Promise<Buffer> {
  const svg = await satori(
    getOgImageSvg(opts.title, opts.desc, opts.type, opts.stats, opts.mapImageDataUri),
    {
      width: MAPBOX_OG_WIDTH,
      height: MAPBOX_OG_HEIGHT,
      fonts: [
        {
          name: "Inter",
          data: opts.fontData,
          weight: 700,
          style: "normal",
        },
      ],
      loadAdditionalAsset: async (code, segment) => {
        if (code === "emoji") {
          return fetchEmojiDataUri(segment);
        }
        return "";
      },
    },
  );

  const resvg = new Resvg(svg, {
    background: "#09090b",
    fitTo: { mode: "width", value: MAPBOX_OG_WIDTH },
  });

  return Buffer.from(resvg.render().asPng());
}
