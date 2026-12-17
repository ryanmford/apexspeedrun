import crypto from "crypto";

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

const TRUSTED_EXACT_HOSTNAMES = new Set([
  "apexspeedrun.com",
  "www.apexspeedrun.com",
  "ryanmford.github.io",
  "localhost",
  "127.0.0.1",
]);

const TRUSTED_HOST_SUFFIXES = [".run.app", ".onrender.com"];

export function isTrustedRequestHost(
  hostWithOptionalPort: string,
  configuredOrigin?: string | null,
): boolean {
  const cleaned = String(hostWithOptionalPort || "").trim().toLowerCase();
  if (!/^[a-z0-9.-]+(?::\d{1,5})?$/.test(cleaned)) return false;
  const hostname = cleaned.split(":")[0];
  if (!hostname) return false;
  if (TRUSTED_EXACT_HOSTNAMES.has(hostname)) return true;
  if (
    TRUSTED_HOST_SUFFIXES.some(
      (suffix) => hostname.length > suffix.length && hostname.endsWith(suffix),
    )
  ) {
    return true;
  }
  if (configuredOrigin) {
    try {
      const parsed = new URL(configuredOrigin);
      if (parsed.hostname.toLowerCase() === hostname) return true;
    } catch {
      // Ignore malformed configured origin
    }
  }
  return false;
}

export function resolveTrustedRequestOrigin(opts: {
  forwardedHost?: string | string[];
  host?: string | string[];
  envOrigin?: string | null;
  fallbackOrigin?: string;
}): string {
  const fallback =
    String(opts.fallbackOrigin || "https://apexspeedrun.com")
      .trim()
      .replace(/\/+$/, "") || "https://apexspeedrun.com";
  const cleanEnv = String(opts.envOrigin || "")
    .trim()
    .replace(/\/+$/, "");
  let validEnvOrigin = "";
  if (cleanEnv) {
    try {
      const parsed = new URL(cleanEnv);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        validEnvOrigin = parsed.origin;
      }
    } catch {
      validEnvOrigin = "";
    }
  }

  const toTrustedOrigin = (rawHeader?: string | string[]): string | null => {
    const first = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    const candidate = String(first || "")
      .split(",")[0]
      .trim();
    if (!candidate || !isTrustedRequestHost(candidate, validEnvOrigin)) {
      return null;
    }
    const lower = candidate.toLowerCase();
    const hostname = lower.split(":")[0];
    if (hostname === "localhost" || hostname === "127.0.0.1") {
      const port = lower.includes(":") ? lower.split(":")[1] : "3000";
      return `http://${hostname}:${port}`;
    }
    return `https://${lower}`;
  };

  return (
    toTrustedOrigin(opts.forwardedHost) ||
    toTrustedOrigin(opts.host) ||
    validEnvOrigin ||
    fallback
  );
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
  if (eventType === "2026" || eventType === "season" || /^20\d{2}$/.test(eventType || "")) {
    clean.set("eventType", eventType === "season" ? "2026" : eventType!);
  }
  return clean.toString();
}

export function extractInlineScriptHashes(html: string): string[] {
  const hashes = new Set<string>();
  const scriptRegex = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = scriptRegex.exec(html)) !== null) {
    const attrs = match[1] || "";
    const body = match[2] || "";
    if (/\bsrc\s*=/i.test(attrs)) continue;
    if (/\btype\s*=\s*["']application\/(?:ld\+)?json["']/i.test(attrs)) continue;
    if (!body.trim()) continue;
    const digest = crypto.createHash("sha256").update(body, "utf8").digest("base64");
    hashes.add(`'sha256-${digest}'`);
  }
  return Array.from(hashes);
}

export function normalizeCspConnectOrigin(raw?: string | null): string | null {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") return parsed.origin;
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

export function isPrivateOrLoopbackHost(rawHostname: string): boolean {
  const host = String(rawHostname || "")
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "::" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  if (/^::ffff:/i.test(host)) {
    return isPrivateOrLoopbackHost(host.replace(/^::ffff:/i, ""));
  }
  if (/^(?:fe80:|f[cd][0-9a-f]{2}:)/i.test(host)) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

export interface StaticCspOptions {
  apiOrigin?: string | null;
  uploadPublicOrigin?: string | null;
  appsScriptWebhookUrl?: string | null;
  /**
   * Only valid in HTTP `Content-Security-Policy` response headers.
   * Always omit (`false`) inside `<meta http-equiv="Content-Security-Policy">`.
   */
  includeFrameAncestors?: boolean;
}

const PREVIEW_IFRAME_HOST_SUFFIXES = [
  ".run.app",
  ".googleusercontent.com",
  ".aistudio.google.com",
];

function isLocalOrPreviewHostHeader(rawHost?: string | string[] | null): boolean {
  const first = Array.isArray(rawHost) ? rawHost[0] : rawHost;
  const candidate = String(first || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const hostname = candidate.split(":")[0];
  if (!hostname) return false;
  if (hostname === "localhost" || hostname === "127.0.0.1") return true;
  return PREVIEW_IFRAME_HOST_SUFFIXES.some(
    (suffix) => hostname.length > suffix.length && hostname.endsWith(suffix),
  );
}

export interface FrameAncestorsHostOptions {
  host?: string | string[] | null;
  forwardedHost?: string | string[] | null;
}

/**
 * Emits `frame-ancestors 'self'` on production custom-domain origins (e.g. apexspeedrun.com)
 * while allowing framing on local dev and cloud preview hosts (e.g. AI Studio `.run.app` preview iframe).
 * Dual-header validation resists forged `X-Forwarded-Host: *.run.app` clickjacking downgrades.
 */
export function shouldIncludeFrameAncestorsForHost(
  hostOrOpts?: string | string[] | null | FrameAncestorsHostOptions,
  forwardedHostArg?: string | string[] | null,
): boolean {
  const isOptsObj =
    typeof hostOrOpts === "object" &&
    hostOrOpts !== null &&
    !Array.isArray(hostOrOpts);
  const hostVal: string | string[] | null | undefined = isOptsObj
    ? hostOrOpts.host
    : (hostOrOpts as string | string[] | null | undefined);
  const forwardedVal: string | string[] | null | undefined = isOptsObj
    ? hostOrOpts.forwardedHost
    : forwardedHostArg;

  const hasHost = Boolean(
    Array.isArray(hostVal) ? hostVal[0]?.trim() : String(hostVal || "").trim(),
  );
  const hasForwarded = Boolean(
    Array.isArray(forwardedVal)
      ? forwardedVal[0]?.trim()
      : String(forwardedVal || "").trim(),
  );

  if (!hasHost && !hasForwarded) return true;
  if (hasHost && !isLocalOrPreviewHostHeader(hostVal)) return true;
  if (hasForwarded && !isLocalOrPreviewHostHeader(forwardedVal)) return true;
  return false;
}

export function isHttpsForwardedProto(rawProto?: string | string[] | null): boolean {
  const first = Array.isArray(rawProto) ? rawProto[0] : rawProto;
  const proto = String(first || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  return proto === "https";
}

export function buildProductionCsp(
  inlineScriptHashes: string[],
  options?: StaticCspOptions,
): string {
  const scriptTokens = [
    "'self'",
    "'wasm-unsafe-eval'",
    ...inlineScriptHashes,
    "https://www.googletagmanager.com",
    "https://api.mapbox.com",
    "blob:",
  ].join(" ");
  const resolvedApiOrigin = normalizeCspConnectOrigin(
    options?.apiOrigin !== undefined
      ? options.apiOrigin
      : process.env.VITE_API_ORIGIN,
  );
  const resolvedUploadOrigin = normalizeCspConnectOrigin(
    options?.uploadPublicOrigin !== undefined
      ? options.uploadPublicOrigin
      : process.env.VITE_UPLOAD_PUBLIC_ORIGIN,
  );
  const rawAppsScript =
    options?.appsScriptWebhookUrl !== undefined
      ? options.appsScriptWebhookUrl
      : process.env.VITE_APPS_SCRIPT_WEBHOOK_URL;
  let hasAppsScriptDirect = false;
  if (rawAppsScript) {
    try {
      const parsed = new URL(String(rawAppsScript).trim());
      hasAppsScriptDirect =
        parsed.protocol === "https:" &&
        (parsed.hostname === "script.google.com" ||
          parsed.hostname === "script.googleusercontent.com");
    } catch {
      hasAppsScriptDirect = false;
    }
  }
  const connectOrigins = Array.from(
    new Set([
      "'self'",
      "https://docs.google.com",
      "https://*.googleusercontent.com",
      "https://www.googleapis.com",
      "https://*.r2.cloudflarestorage.com",
      "https://api.mapbox.com",
      "https://*.tiles.mapbox.com",
      "https://events.mapbox.com",
      "https://cdnjs.cloudflare.com",
      "https://www.google-analytics.com",
      "https://analytics.google.com",
      "https://region1.google-analytics.com",
      "https://raw.githubusercontent.com",
      ...(resolvedApiOrigin ? [resolvedApiOrigin] : []),
      ...(resolvedUploadOrigin ? [resolvedUploadOrigin] : []),
      ...(hasAppsScriptDirect
        ? ["https://script.google.com", "https://script.googleusercontent.com"]
        : []),
    ]),
  ).join(" ");
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    ...(options?.includeFrameAncestors ? ["frame-ancestors 'self'"] : []),
    `script-src ${scriptTokens}`,
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline' https://api.mapbox.com",
    "font-src 'self' data: https://api.mapbox.com",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    `connect-src ${connectOrigins}`,
    "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com https://www.instagram.com https://www.tiktok.com https://drive.google.com",
  ].join("; ");
}

/**
 * Computes SHA-256 hashes of all executable inline scripts in a final static HTML document
 * and injects an iframe-compatible <meta http-equiv="Content-Security-Policy"> tag.
 */
export function injectStaticCspMeta(
  html: string,
  options?: StaticCspOptions,
): string {
  const stripped = html.replace(
    /\s*<meta\s+http-equiv=["']Content-Security-Policy["'][^>]*>/gi,
    "",
  );
  const hashes = extractInlineScriptHashes(stripped);
  const csp = buildProductionCsp(hashes, {
    ...options,
    includeFrameAncestors: false,
  });
  const metaTag = `<meta http-equiv="Content-Security-Policy" content="${escapeHtml(csp)}">`;
  if (/<meta\s+charset=["']UTF-8["']\s*\/?>/i.test(stripped)) {
    return stripped.replace(
      /(<meta\s+charset=["']UTF-8["']\s*\/?>)/i,
      `$1\n    ${metaTag}`,
    );
  }
  return stripped.replace(/<head>/i, `<head>\n    ${metaTag}`);
}

