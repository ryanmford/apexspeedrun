export function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function getSafeHostFromHeaders(
  forwardedHost?: string | string[],
  host?: string | string[],
  fallback = "apexspeedrun.com",
): string {
  const rawHeader = forwardedHost || host || fallback;
  const first = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const cleaned = String(first || fallback)
    .split(",")[0]
    .trim();
  return /^[a-z0-9.-]+(?::\d{1,5})?$/i.test(cleaned) ? cleaned : fallback;
}

export function isValidSheetGid(gid: unknown): gid is string {
  return typeof gid === "string" && /^\d+$/.test(gid);
}

/**
 * Strips tracking and ephemeral query parameters (utm_*, fbclid, theme, cb, etc.)
 * from SSR canonical URLs and OG image URLs, keeping only canonical SEO state.
 */
export function buildCanonicalQueryString(params: URLSearchParams): string {
  const clean = new URLSearchParams();
  const eventType = params.get("eventType")?.trim().toLowerCase();
  if (eventType === "2026" || eventType === "open") {
    clean.set("eventType", eventType);
  }
  return clean.toString();
}

export function buildProductionCsp(inlineScriptHashes: string[]): string {
  const scriptTokens = [
    "'self'",
    "'wasm-unsafe-eval'",
    ...inlineScriptHashes,
    "https://www.googletagmanager.com",
    "https://api.mapbox.com",
    "blob:",
  ].join(" ");
  const connectOrigins = [
    "'self'",
    "https://docs.google.com",
    "https://*.googleusercontent.com",
    "https://api.mapbox.com",
    "https://*.tiles.mapbox.com",
    "https://events.mapbox.com",
    "https://cdnjs.cloudflare.com",
    "https://www.google-analytics.com",
    "https://analytics.google.com",
    "https://region1.google-analytics.com",
    "https://raw.githubusercontent.com",
  ].join(" ");
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    `script-src ${scriptTokens}`,
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://api.mapbox.com",
    "font-src 'self' data: https://fonts.gstatic.com https://api.mapbox.com",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    `connect-src ${connectOrigins}`,
    "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com https://www.instagram.com https://www.tiktok.com https://drive.google.com",
  ].join("; ");
}

