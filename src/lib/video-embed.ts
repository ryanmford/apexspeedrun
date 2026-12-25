/**
 * Self-contained video URL safety, provider parsing, thumbnail resolution,
 * timestamp deep-linking, and iframe embed policy (shared contract across
 * APEX SPEED RUN, Apex Skill Run, and Apex Parkour World).
 */

export const parseSafeHttpUrl = (raw: string | null | undefined): URL | null => {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

export const isSafeHttpUrl = (raw: string | null | undefined): boolean =>
  parseSafeHttpUrl(raw) !== null;

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "www.youtu.be",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

const YOUTUBE_THUMB_HOSTS = new Set([
  "i.ytimg.com",
  "img.youtube.com",
  "i1.ytimg.com",
  "i2.ytimg.com",
  "i3.ytimg.com",
  "i4.ytimg.com",
]);

const GDRIVE_HOSTS = new Set(["drive.google.com", "docs.google.com"]);

const INSTAGRAM_HOSTS = new Set([
  "instagram.com",
  "www.instagram.com",
  "m.instagram.com",
  "instagr.am",
]);

const VIMEO_HOSTS = new Set(["vimeo.com", "www.vimeo.com", "player.vimeo.com"]);

const TIKTOK_HOSTS = new Set([
  "tiktok.com",
  "www.tiktok.com",
  "m.tiktok.com",
  "vm.tiktok.com",
  "vt.tiktok.com",
]);

const SKOOL_HOSTS = new Set(["skool.com", "www.skool.com"]);
const ICLOUD_HOSTS = new Set([
  "icloud.com",
  "www.icloud.com",
  "share.icloud.com",
]);
const LOOM_HOSTS = new Set(["loom.com", "www.loom.com"]);
const STREAMABLE_HOSTS = new Set(["streamable.com", "www.streamable.com"]);

export const extractYouTubeId = (
  url: string | null | undefined,
): string | null => {
  const parsed = parseSafeHttpUrl(url);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase();

  if (YOUTUBE_THUMB_HOSTS.has(host)) {
    const thumbMatch = parsed.pathname.match(
      /^\/vi(?:_webp)?\/([A-Za-z0-9_-]{11})(?:\/|$)/i,
    );
    return thumbMatch && /^[A-Za-z0-9_-]{11}$/.test(thumbMatch[1])
      ? thumbMatch[1]
      : null;
  }

  if (!YOUTUBE_HOSTS.has(host)) return null;

  let candidate: string | null;
  if (host === "youtu.be" || host === "www.youtu.be") {
    candidate = parsed.pathname.split("/").filter(Boolean)[0] || null;
  } else {
    const vParam = parsed.searchParams.get("v");
    if (vParam) {
      candidate = vParam;
    } else {
      const m = parsed.pathname.match(
        /^\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{11})(?:\/|$)/i,
      );
      candidate = m ? m[1] : null;
    }
  }

  return candidate && /^[A-Za-z0-9_-]{11}$/.test(candidate) ? candidate : null;
};

export const extractGoogleDriveFileId = (
  url: string | null | undefined,
): string | null => {
  const parsed = parseSafeHttpUrl(url);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase();
  if (!GDRIVE_HOSTS.has(host)) return null;

  const pathname = parsed.pathname;
  if (/^\/drive\/(?:u\/\d+\/)?folders\//i.test(pathname)) return null;
  if (/^\/embeddedfolderview(?:\/|$)/i.test(pathname)) return null;

  const filePathMatch = pathname.match(
    /^\/file\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,})(?:\/|$)/i,
  );
  if (filePathMatch?.[1]) return filePathMatch[1];

  if (/^\/(?:open|uc|thumbnail)(?:\/|$)/i.test(pathname)) {
    const idParam = parsed.searchParams.get("id")?.trim();
    if (idParam && /^[A-Za-z0-9_-]{10,}$/.test(idParam)) {
      return idParam;
    }
  }

  return null;
};

export const extractGoogleDriveResourceKey = (
  url: string | null | undefined,
): string | null => {
  const parsed = parseSafeHttpUrl(url);
  if (!parsed) return null;
  if (!GDRIVE_HOSTS.has(parsed.hostname.toLowerCase())) return null;
  const rk = parsed.searchParams.get("resourcekey")?.trim();
  return rk && /^[A-Za-z0-9_-]{4,64}$/.test(rk) ? rk : null;
};

export const extractInstagramShortcode = (
  url: string | null | undefined,
): string | null => {
  const parsed = parseSafeHttpUrl(url);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase();
  if (!INSTAGRAM_HOSTS.has(host)) return null;
  if (/^\/share\//i.test(parsed.pathname)) return null;

  const igMatch = parsed.pathname.match(
    /^\/(?:[^/]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)(?:\/|$)/i,
  );
  return igMatch?.[1] || null;
};

export const isInstagramUrl = (url: string | null | undefined): boolean => {
  const parsed = parseSafeHttpUrl(url);
  if (!parsed) return false;
  return INSTAGRAM_HOSTS.has(parsed.hostname.toLowerCase());
};

/**
 * Resolves a static image preview URL for YouTube, public Google Drive files,
 * and Instagram Posts/Reels without requiring a backend proxy.
 * Note: YouTube `mqdefault.jpg` is native 16:9 (no baked 4:3 letterbox bars);
 * Instagram's `/media/` endpoint 404s on `/reel/<code>/media/`, so all
 * shortcodes are intentionally normalized to `/p/<code>/media/`.
 */
export const resolveVideoThumbnailUrl = (
  url: string | null | undefined,
  size: "sm" | "lg" = "lg",
): string | null => {
  const ytId = extractYouTubeId(url);
  if (ytId) {
    return `https://i.ytimg.com/vi/${ytId}/mqdefault.jpg`;
  }

  const gdId = extractGoogleDriveFileId(url);
  if (gdId) {
    const rk = extractGoogleDriveResourceKey(url);
    const rkQuery = rk ? `?resourcekey=${encodeURIComponent(rk)}` : "";
    return `https://lh3.googleusercontent.com/d/${gdId}=${size === "sm" ? "w400" : "w800"}${rkQuery}`;
  }

  const igCode = extractInstagramShortcode(url);
  if (igCode) {
    return `https://www.instagram.com/p/${igCode}/media/?size=${size === "sm" ? "m" : "l"}`;
  }

  return null;
};

export const parseMediaTimestampSeconds = (
  raw?: string | null,
): number | null => {
  if (!raw || typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s) return null;

  const plainMatch = s.match(/^(\d+(?:\.\d+)?)s?$/i);
  if (plainMatch) {
    const val = Math.floor(Number(plainMatch[1]));
    return Number.isFinite(val) && val >= 0 ? val : null;
  }

  if (/[hms]/i.test(s)) {
    const hmsMatch = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i);
    if (hmsMatch && (hmsMatch[1] || hmsMatch[2] || hmsMatch[3])) {
      const hours = Number(hmsMatch[1] || 0);
      const mins = Number(hmsMatch[2] || 0);
      const secs = Number(hmsMatch[3] || 0);
      const total = hours * 3600 + mins * 60 + secs;
      return Number.isFinite(total) && total >= 0 ? total : null;
    }
  }

  const colonMatch = s.match(/^(\d+):([0-5]?\d)(?::([0-5]?\d))?$/);
  if (colonMatch) {
    const total =
      colonMatch[3] !== undefined
        ? Number(colonMatch[1]) * 3600 +
          Number(colonMatch[2]) * 60 +
          Number(colonMatch[3])
        : Number(colonMatch[1]) * 60 + Number(colonMatch[2]);
    return Number.isFinite(total) && total >= 0 ? total : null;
  }

  return null;
};

export const formatMediaTimestamp = (totalSeconds: number): string => {
  const secs = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
};

const extractHashParam = (hash: string, key: string): string | null => {
  if (!hash) return null;
  const cleaned = hash.replace(/^#/, "");
  if (!cleaned) return null;
  const target = key.toLowerCase();
  for (const part of cleaned.split("&")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const k = part.slice(0, eqIdx).trim().toLowerCase();
    if (k === target) {
      try {
        return decodeURIComponent(part.slice(eqIdx + 1));
      } catch {
        return part.slice(eqIdx + 1);
      }
    }
  }
  return null;
};

export type VideoEmbedProvider =
  | "youtube"
  | "instagram"
  | "gdrive-file"
  | "gdrive-folder"
  | "vimeo"
  | "tiktok"
  | "direct"
  | "skool"
  | "icloud"
  | "gdocs"
  | "loom"
  | "streamable";

export interface VideoEmbedSpec {
  kind: "iframe" | "video" | "external";
  src: string;
  provider: VideoEmbedProvider;
  layout: "landscape" | "portrait" | "card";
  startSeconds?: number;
  endSeconds?: number;
  carouselSlide?: number;
}

export const resolveVideoEmbed = (
  url: string | null | undefined,
): VideoEmbedSpec | null => {
  const parsed = parseSafeHttpUrl(url);
  if (!parsed) return null;

  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname;

  // 1. YouTube (watch, youtu.be, shorts, embed, live)
  const ytId = extractYouTubeId(parsed.href);
  if (ytId) {
    const isShort = YOUTUBE_HOSTS.has(host) && /^\/shorts\//i.test(pathname);
    const startRaw =
      parsed.searchParams.get("start") ??
      parsed.searchParams.get("t") ??
      extractHashParam(parsed.hash, "t") ??
      extractHashParam(parsed.hash, "start");
    const endRaw =
      parsed.searchParams.get("end") ?? extractHashParam(parsed.hash, "end");
    const startSeconds = parseMediaTimestampSeconds(startRaw);
    const endSeconds = parseMediaTimestampSeconds(endRaw);
    const validStart =
      startSeconds !== null && startSeconds > 0 ? startSeconds : undefined;
    const validEnd =
      endSeconds !== null && endSeconds > (validStart ?? 0)
        ? endSeconds
        : undefined;

    const embedParams = new URLSearchParams({
      autoplay: "1",
      rel: "0",
      modestbranding: "1",
      playsinline: "1",
      enablejsapi: "1",
    });
    if (typeof window !== "undefined" && window.location?.origin) {
      embedParams.set("origin", window.location.origin);
    }
    if (validStart !== undefined) embedParams.set("start", String(validStart));
    if (validEnd !== undefined) embedParams.set("end", String(validEnd));

    return {
      kind: "iframe",
      src: `https://www.youtube-nocookie.com/embed/${ytId}?${embedParams.toString()}`,
      provider: "youtube",
      layout: isShort ? "portrait" : "landscape",
      ...(validStart !== undefined ? { startSeconds: validStart } : {}),
      ...(validEnd !== undefined ? { endSeconds: validEnd } : {}),
    };
  }

  // 2. Instagram (/p/, /reel/, /reels/, /tv/, and mobile /share/ links, plus ?img_index=N)
  if (INSTAGRAM_HOSTS.has(host)) {
    const rawSlide = parsed.searchParams.get("img_index")?.trim();
    const parsedSlide =
      rawSlide && /^\d+$/.test(rawSlide) && Number(rawSlide) >= 1
        ? Number(rawSlide)
        : undefined;

    const igShareMatch = pathname.match(
      /^\/share\/(?:(?:p|reel|reels|tv)\/)?([A-Za-z0-9_-]+)(?:\/|$)/i,
    );
    if (igShareMatch && igShareMatch[1]) {
      return {
        kind: "external",
        src: parsed.href,
        provider: "instagram",
        layout: "card",
        ...(parsedSlide !== undefined ? { carouselSlide: parsedSlide } : {}),
      };
    }

    const igMatch = pathname.match(
      /^\/(?:[^/]+\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]+)(?:\/|$)/i,
    );
    if (igMatch && igMatch[2]) {
      const rawType = igMatch[1].toLowerCase();
      const normType = rawType === "reels" ? "reel" : rawType;
      return {
        kind: "iframe",
        src: `https://www.instagram.com/${normType}/${igMatch[2]}/embed/`,
        provider: "instagram",
        layout: "card",
        ...(parsedSlide !== undefined ? { carouselSlide: parsedSlide } : {}),
      };
    }
  }

  // 3. Google Drive file preview & folder grid (preserving ?resourcekey=) + Google Docs/Sheets
  const gdFileId = extractGoogleDriveFileId(parsed.href);
  if (gdFileId) {
    const rk = extractGoogleDriveResourceKey(parsed.href);
    const rkQuery = rk ? `?resourcekey=${encodeURIComponent(rk)}` : "";
    return {
      kind: "iframe",
      src: `https://drive.google.com/file/d/${gdFileId}/preview${rkQuery}`,
      provider: "gdrive-file",
      layout: "landscape",
    };
  }
  if (host === "drive.google.com") {
    const gdFolderMatch = pathname.match(
      /^\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]+)(?:\/|$)/i,
    );
    if (gdFolderMatch && gdFolderMatch[1]) {
      const rk = extractGoogleDriveResourceKey(parsed.href);
      const rkParam = rk ? `&resourcekey=${encodeURIComponent(rk)}` : "";
      return {
        kind: "iframe",
        src: `https://drive.google.com/embeddedfolderview?id=${gdFolderMatch[1]}${rkParam}#grid`,
        provider: "gdrive-folder",
        layout: "card",
      };
    }
  }
  if (
    host === "docs.google.com" &&
    /^\/(?:document|spreadsheets|presentation|forms)\//i.test(pathname)
  ) {
    return {
      kind: "external",
      src: parsed.href,
      provider: "gdocs",
      layout: "card",
    };
  }

  // 4. Vimeo (including unlisted privacy hashes: vimeo.com/<id>/<hash> or ?h=<hash>)
  if (VIMEO_HOSTS.has(host)) {
    const vimeoMatch = pathname.match(
      /^\/(?:(?:video|manage\/videos)\/)?(\d+)(?:\/([A-Za-z0-9]+))?(?:\/|$)/i,
    );
    if (vimeoMatch && vimeoMatch[1]) {
      const rawHash =
        vimeoMatch[2] || parsed.searchParams.get("h")?.trim() || null;
      const vimeoHash =
        rawHash && /^[A-Za-z0-9]{6,32}$/.test(rawHash) ? rawHash : null;
      const startRaw =
        parsed.searchParams.get("t") ??
        parsed.searchParams.get("start") ??
        extractHashParam(parsed.hash, "t");
      const startSeconds = parseMediaTimestampSeconds(startRaw);
      const validStart =
        startSeconds !== null && startSeconds > 0 ? startSeconds : undefined;
      const hashParam = vimeoHash ? `h=${encodeURIComponent(vimeoHash)}&` : "";
      return {
        kind: "iframe",
        src: `https://player.vimeo.com/video/${vimeoMatch[1]}?${hashParam}autoplay=1&playsinline=1${validStart !== undefined ? `#t=${validStart}s` : ""}`,
        provider: "vimeo",
        layout: "landscape",
        ...(validStart !== undefined ? { startSeconds: validStart } : {}),
      };
    }
  }

  // 5. TikTok (full /video/<id> embeds + vm.tiktok.com / vt.tiktok.com / /t/ short links)
  if (TIKTOK_HOSTS.has(host)) {
    const ttMatch = pathname.match(/\/video\/(\d+)(?:\/|$)/i);
    if (ttMatch && ttMatch[1]) {
      return {
        kind: "iframe",
        src: `https://www.tiktok.com/embed/v2/${ttMatch[1]}`,
        provider: "tiktok",
        layout: "portrait",
      };
    }
    if (
      host === "vm.tiktok.com" ||
      host === "vt.tiktok.com" ||
      /^\/t\/[A-Za-z0-9_-]+(?:\/|$)/i.test(pathname)
    ) {
      return {
        kind: "external",
        src: parsed.href,
        provider: "tiktok",
        layout: "portrait",
      };
    }
  }

  // 6. Recognized external proof hosts (Skool, iCloud, Loom, Streamable)
  if (SKOOL_HOSTS.has(host)) {
    return {
      kind: "external",
      src: parsed.href,
      provider: "skool",
      layout: "card",
    };
  }
  if (ICLOUD_HOSTS.has(host)) {
    return {
      kind: "external",
      src: parsed.href,
      provider: "icloud",
      layout: "card",
    };
  }
  if (LOOM_HOSTS.has(host)) {
    return {
      kind: "external",
      src: parsed.href,
      provider: "loom",
      layout: "landscape",
    };
  }
  if (STREAMABLE_HOSTS.has(host)) {
    return {
      kind: "external",
      src: parsed.href,
      provider: "streamable",
      layout: "landscape",
    };
  }

  // 7. Direct video file (.mp4, .webm, .mov, .m4v, .ogg)
  if (/\.(mp4|webm|mov|m4v|ogg)$/i.test(pathname)) {
    return {
      kind: "video",
      src: parsed.href,
      provider: "direct",
      layout: "landscape",
    };
  }

  return null;
};

/**
 * Builds a shareable deep-linked video URL anchored at `Math.floor(seconds)` for
 * providers that support URL timestamp cues (YouTube, Vimeo, and direct HTML5 media).
 */
export const buildTimestampedVideoUrl = (
  rawUrl: string | null | undefined,
  seconds: number,
): string | null => {
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  const parsed = parseSafeHttpUrl(rawUrl);
  if (!parsed) return null;

  const secFloor = Math.max(0, Math.floor(seconds));
  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname;

  const ytId = extractYouTubeId(parsed.href);
  if (ytId) {
    return `https://www.youtube.com/watch?v=${encodeURIComponent(ytId)}&t=${secFloor}s`;
  }

  if (VIMEO_HOSTS.has(host)) {
    const vimeoMatch = pathname.match(
      /^\/(?:(?:video|manage\/videos)\/)?(\d+)(?:\/|$)/i,
    );
    if (vimeoMatch && vimeoMatch[1]) {
      const out = new URL(parsed.href);
      out.searchParams.delete("t");
      out.searchParams.delete("start");
      out.hash = `t=${secFloor}s`;
      return out.toString();
    }
  }

  if (/\.(mp4|webm|mov|m4v|ogg)$/i.test(pathname)) {
    const out = new URL(parsed.href);
    out.hash = `t=${secFloor}`;
    return out.toString();
  }

  return null;
};

export const isCrossOriginFramed = (): boolean => {
  if (typeof window === "undefined") return false;
  try {
    if (window.self === window.top) return false;
    void window.top?.location?.origin;
    return false;
  } catch {
    return true;
  }
};

/**
 * Returns true when an embed provider blocks inline iframe playback via HTTP headers
 * (Instagram `/embed/` sends `X-Frame-Options: DENY`), is an external-only host
 * (`kind === "external"`), or fails inside nested cross-origin iframes
 * (Google Drive `/preview` nested player cookie/frame rejection).
 */
export const shouldBypassVideoIframe = (
  spec?: VideoEmbedSpec | null,
  crossOriginFramed: boolean = isCrossOriginFramed(),
): boolean => {
  if (!spec) return false;
  if (spec.kind === "external") return true;
  if (spec.kind !== "iframe") return false;
  if (spec.provider === "instagram") return true;
  if (
    (spec.provider === "gdrive-file" || spec.provider === "gdrive-folder") &&
    crossOriginFramed
  ) {
    return true;
  }
  return false;
};

export type DriveVideoAspect = "portrait" | "landscape";

const DRIVE_VIDEO_ASPECT_MAX = 512;
const driveVideoAspectCache = new Map<string, DriveVideoAspect>();
const driveVideoAspectInflight = new Set<string>();

const resolveDriveAspectKey = (url: string | null | undefined): string | null => {
  const fileId = extractGoogleDriveFileId(url);
  if (fileId) return `gd:${fileId}`;
  if (!url) return null;
  const lh3Match = String(url).match(
    /^https:\/\/lh3\.googleusercontent\.com\/d\/([A-Za-z0-9_-]{10,})(?:[=/?#]|$)/i,
  );
  return lh3Match?.[1] ? `gd:${lh3Match[1]}` : null;
};

export const getCachedDriveVideoAspect = (
  url: string | null | undefined,
): DriveVideoAspect | null => {
  const key = resolveDriveAspectKey(url);
  if (!key) return null;
  const hit = driveVideoAspectCache.get(key) ?? null;
  if (hit) {
    driveVideoAspectCache.delete(key);
    driveVideoAspectCache.set(key, hit);
  }
  return hit;
};

export const recordDriveVideoAspect = (
  url: string | null | undefined,
  naturalWidth: number,
  naturalHeight: number,
): DriveVideoAspect | null => {
  const key = resolveDriveAspectKey(url);
  if (
    !key ||
    !Number.isFinite(naturalWidth) ||
    !Number.isFinite(naturalHeight) ||
    naturalWidth <= 0 ||
    naturalHeight <= 0
  ) {
    return null;
  }
  const aspect: DriveVideoAspect =
    naturalHeight > naturalWidth ? "portrait" : "landscape";
  driveVideoAspectCache.delete(key);
  driveVideoAspectCache.set(key, aspect);
  if (driveVideoAspectCache.size > DRIVE_VIDEO_ASPECT_MAX) {
    const oldest = driveVideoAspectCache.keys().next().value;
    if (oldest) driveVideoAspectCache.delete(oldest);
  }
  return aspect;
};

export const prefetchDriveVideoAspect = (
  url: string | null | undefined,
): void => {
  if (typeof Image === "undefined") return;
  const key = resolveDriveAspectKey(url);
  if (!key || driveVideoAspectCache.has(key) || driveVideoAspectInflight.has(key)) {
    return;
  }
  const thumbUrl = resolveVideoThumbnailUrl(url, "sm");
  if (!thumbUrl) return;
  driveVideoAspectInflight.add(key);
  const img = new Image();
  img.referrerPolicy = "no-referrer";
  img.onload = () => {
    driveVideoAspectInflight.delete(key);
    recordDriveVideoAspect(url, img.naturalWidth, img.naturalHeight);
  };
  img.onerror = () => {
    driveVideoAspectInflight.delete(key);
  };
  img.src = thumbUrl;
};

