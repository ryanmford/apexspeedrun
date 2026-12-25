import type { CourseData, SubmissionStatusEntry } from "../types.ts";
import {
  cleanNumeric,
  createTimeoutSignal,
  isIsoDateArtifactOceanCoords,
  normalizeName,
} from "./asr-utils.ts";

export { createTimeoutSignal };

export type VideoPlatform = "youtube" | "vimeo" | "instagram" | "gdrive" | "upload";
export type CourseRunMode = "official" | "demo";

export interface NormalizedVideoProof {
  ok: true;
  platform: VideoPlatform;
  tier: "recommended" | "supported" | "drive";
  normalizedUrl: string;
  youtubeId?: string;
  startSeconds?: number;
  notice?: string;
  needsCanonicalExpand?: boolean;
}

export interface VideoProofError {
  ok: false;
  error: string;
}

export type VideoProofValidationResult = NormalizedVideoProof | VideoProofError;

export function parseMediaTimestampSeconds(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  const s = String(raw).trim().toLowerCase();
  if (!s) return undefined;

  if (/^\d+$/.test(s)) {
    const sec = parseInt(s, 10);
    return sec > 0 ? sec : undefined;
  }

  const colonMatch = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})$/);
  if (colonMatch) {
    const h = colonMatch[1] ? parseInt(colonMatch[1], 10) : 0;
    const m = parseInt(colonMatch[2], 10);
    const sec = parseInt(colonMatch[3], 10);
    const total = h * 3600 + m * 60 + sec;
    return total > 0 ? total : undefined;
  }

  const hmsMatch = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
  if (hmsMatch && (hmsMatch[1] || hmsMatch[2] || hmsMatch[3])) {
    const h = hmsMatch[1] ? parseInt(hmsMatch[1], 10) : 0;
    const m = hmsMatch[2] ? parseInt(hmsMatch[2], 10) : 0;
    const sec = hmsMatch[3] ? parseInt(hmsMatch[3], 10) : 0;
    const total = h * 3600 + m * 60 + sec;
    return total > 0 ? total : undefined;
  }

  return undefined;
}

export function getSubmitApiOrigin(): string {
  try {
    const raw = String(import.meta.env.VITE_API_ORIGIN || "").trim();
    if (!raw) return "";
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    return parsed.origin;
  } catch {
    return "";
  }
}

export function getSubmitApiUrl(apiPath: string): string {
  const cleanPath = apiPath.startsWith("/") ? apiPath : `/${apiPath}`;
  const origin = getSubmitApiOrigin();
  return origin ? `${origin}${cleanPath}` : cleanPath;
}

export function getSubmitRequestTimeoutMs(
  sameOriginMs = 55_000,
  externalOriginMs = 60_000,
): number {
  return getSubmitApiOrigin() ? externalOriginMs : Math.max(sameOriginMs, 55_000);
}

export function isStaticDeployWithoutApi(): boolean {
  try {
    return (
      String(import.meta.env.VITE_STATIC_DEPLOY || "").toLowerCase() === "true" &&
      !getSubmitApiOrigin()
    );
  } catch {
    return false;
  }
}

export function isAllowedAppsScriptWebhookUrl(raw: string): boolean {
  try {
    const parsed = new URL(String(raw || "").trim());
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return host === "script.google.com" || host === "script.googleusercontent.com";
  } catch {
    return false;
  }
}

export function getDirectAppsScriptUrl(): string {
  try {
    const raw = String(import.meta.env.VITE_APPS_SCRIPT_WEBHOOK_URL || "").trim();
    if (!raw || !isAllowedAppsScriptWebhookUrl(raw)) return "";
    return raw;
  } catch {
    return "";
  }
}

export function isDirectWebhookMode(): boolean {
  return Boolean(isStaticDeployWithoutApi() && getDirectAppsScriptUrl());
}

export function getClientUploadPublicOrigin(): string | null {
  try {
    const raw = String(import.meta.env.VITE_UPLOAD_PUBLIC_ORIGIN || "").trim();
    if (!raw) return null;
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function extractFirstUrlFromText(raw: string): string {
  const text = String(raw || "").trim();
  if (!text) return "";
  const stripTrailing = (candidate: string) =>
    candidate.replace(/[.,!?;:'")\]}>]+$/g, "").trim();

  const httpMatch = text.match(/https?:\/\/[^\s<>"']+/i);
  if (httpMatch?.[0]) {
    return stripTrailing(httpMatch[0]);
  }

  const bareMatch = text.match(
    /\b(?:(?:www|m)\.)?(?:youtu\.be|youtube\.com|vimeo\.com|instagram\.com|drive\.google\.com|maps\.app\.goo\.gl|goo\.gl|maps\.google\.com|google\.com\/maps)[^\s<>"']*/i,
  );
  if (bareMatch?.[0]) {
    return stripTrailing(bareMatch[0]);
  }

  return "";
}

export interface SubmitCapabilities {
  directUpload: boolean;
  provider: "r2" | "gdrive" | null;
  publicOrigin: string | null;
  webhookConfigured: boolean | null;
  maxBytes: number;
  maxMb: number;
}

export const DEFAULT_SUBMIT_CAPABILITIES: SubmitCapabilities = {
  directUpload: false,
  provider: null,
  maxBytes: 250 * 1024 * 1024,
  maxMb: 250,
  publicOrigin: null,
  webhookConfigured: null,
};

const SUBMIT_CAPABILITIES_STORAGE_KEY = "asr_speed_submit_capabilities_v1";
const SUBMIT_CAPABILITIES_TTL_MS = 24 * 60 * 60 * 1000;

interface StoredCapabilitiesEntry {
  origin: string;
  savedAt: number;
  data: SubmitCapabilities;
}

let memoryCapabilities: SubmitCapabilities | null = null;
let capabilitiesInFlight: Promise<SubmitCapabilities | null> | null = null;

function getCapabilitiesScopeOrigin(): string {
  const apiOrigin = getSubmitApiOrigin();
  if (apiOrigin) return apiOrigin;
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin;
  }
  return "default";
}

export function __resetSubmitCapabilitiesCacheForTests(): void {
  memoryCapabilities = null;
  capabilitiesInFlight = null;
}

export function getCachedSubmitCapabilities(): {
  capabilities: SubmitCapabilities;
  isHydrated: boolean;
} {
  if (isStaticDeployWithoutApi()) {
    const staticCaps: SubmitCapabilities = {
      ...DEFAULT_SUBMIT_CAPABILITIES,
      webhookConfigured: isDirectWebhookMode(),
    };
    memoryCapabilities = staticCaps;
    return { capabilities: staticCaps, isHydrated: true };
  }
  if (memoryCapabilities) {
    return { capabilities: memoryCapabilities, isHydrated: true };
  }
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(SUBMIT_CAPABILITIES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as StoredCapabilitiesEntry;
        if (
          parsed &&
          parsed.origin === getCapabilitiesScopeOrigin() &&
          parsed.data &&
          typeof parsed.data.directUpload === "boolean" &&
          (!parsed.savedAt || Date.now() - parsed.savedAt < SUBMIT_CAPABILITIES_TTL_MS)
        ) {
          return { capabilities: parsed.data, isHydrated: true };
        }
      }
    } catch {
      // ignore storage errors
    }
  }
  return {
    capabilities: {
      ...DEFAULT_SUBMIT_CAPABILITIES,
      directUpload: true,
    },
    isHydrated: false,
  };
}

export function prefetchSubmitCapabilities(
  forceRefresh = false,
): Promise<SubmitCapabilities | null> {
  if (isStaticDeployWithoutApi()) {
    const staticCaps: SubmitCapabilities = {
      ...DEFAULT_SUBMIT_CAPABILITIES,
      webhookConfigured: isDirectWebhookMode(),
    };
    memoryCapabilities = staticCaps;
    return Promise.resolve(staticCaps);
  }
  if (!forceRefresh && memoryCapabilities) {
    return Promise.resolve(memoryCapabilities);
  }
  if (capabilitiesInFlight) {
    return capabilitiesInFlight;
  }

  const run = (async (): Promise<SubmitCapabilities | null> => {
    try {
      const timeoutMs = 60_000;
      const maxAttempts = 2;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          const resp = await fetch(getSubmitApiUrl("/api/submit/capabilities"), {
            method: "GET",
            signal: createTimeoutSignal(timeoutMs),
          });
          if (!resp.ok) {
            if (
              attempt < maxAttempts &&
              (resp.status === 502 ||
                resp.status === 503 ||
                resp.status === 504 ||
                resp.status === 408)
            ) {
              await new Promise((r) => setTimeout(r, 1500));
              continue;
            }
            return null;
          }
          const json = (await resp.json().catch(() => null)) as Partial<SubmitCapabilities> | null;
          if (!json || typeof json.directUpload !== "boolean") return null;

          const next: SubmitCapabilities = {
            directUpload: json.directUpload,
            provider: json.provider ?? null,
            maxBytes:
              typeof json.maxBytes === "number"
                ? json.maxBytes
                : DEFAULT_SUBMIT_CAPABILITIES.maxBytes,
            maxMb: typeof json.maxMb === "number" ? json.maxMb : DEFAULT_SUBMIT_CAPABILITIES.maxMb,
            publicOrigin: typeof json.publicOrigin === "string" ? json.publicOrigin : null,
            webhookConfigured:
              typeof json.webhookConfigured === "boolean" ? json.webhookConfigured : null,
          };
          memoryCapabilities = next;
          if (typeof window !== "undefined") {
            try {
              if (next.directUpload) {
                const entry: StoredCapabilitiesEntry = {
                  origin: getCapabilitiesScopeOrigin(),
                  savedAt: Date.now(),
                  data: next,
                };
                window.localStorage.setItem(
                  SUBMIT_CAPABILITIES_STORAGE_KEY,
                  JSON.stringify(entry),
                );
              } else {
                window.localStorage.removeItem(SUBMIT_CAPABILITIES_STORAGE_KEY);
              }
            } catch {
              // ignore storage quota errors
            }
          }
          return next;
        } catch {
          if (attempt < maxAttempts) {
            await new Promise((r) => setTimeout(r, 1500));
            continue;
          }
          return null;
        }
      }
      return null;
    } finally {
      capabilitiesInFlight = null;
    }
  })();

  capabilitiesInFlight = run;
  return run;
}

export function extractGoogleDriveFileId(rawUrl: string): string | null {
  try {
    const parsed = new URL(String(rawUrl || "").trim());
    if (parsed.hostname.toLowerCase() !== "drive.google.com") return null;
    const fileMatch = parsed.pathname.match(/^\/file\/d\/([a-zA-Z0-9_-]{10,120})/i);
    if (fileMatch?.[1]) return fileMatch[1];
    const idParam = parsed.searchParams.get("id");
    if (idParam && /^[a-zA-Z0-9_-]{10,120}$/.test(idParam)) return idParam;
    return null;
  } catch {
    return null;
  }
}

export interface UploadedClipMeta {
  url: string;
  fileName?: string;
  sizeBytes?: number;
  durationSec?: number;
  uploadToken?: string;
}

export interface LocalSubmissionReceipt {
  runId: string;
  kind: "run" | "course";
  courseRunMode?: CourseRunMode;
  courseName: string;
  playerName: string;
  division: "M" | "F";
  runTimeSec?: number | null;
  date: string;
  videoUrl: string;
  submittedAt: number;
  provisional?: boolean;
  hadPriorRun?: boolean;
  city?: string;
  stateProv?: string;
  country?: string;
  coordinates?: string;
  rating?: string;
  courseType?: string;
  startType?: string;
  leadSetters?: string;
  assistantSetters?: string;
  filmer?: string;
  shoes?: string;
  camera?: string;
  lengthM?: string;
  elevationM?: string;
  textures?: string;
  interfaces?: string;
  shape?: string;
}

export const PENDING_SUBMISSIONS_STORAGE_KEY = "asr_speed_pending_submissions_v1";
export const LAST_SUBMITTER_STORAGE_KEY = "asr_speed_last_submitter_v1";
export const SUBMIT_DRAFT_STORAGE_KEY = "asr_speed_submit_draft_v1";

const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const SHORT_MAP_HOSTS = new Set(["maps.app.goo.gl", "goo.gl"]);
const FULL_MAP_HOSTS = new Set([
  "google.com",
  "www.google.com",
  "maps.google.com",
  "m.google.com",
]);
const SOCIAL_REDIRECT_HOSTS = new Set([
  "instagram.com",
  "www.instagram.com",
  "m.instagram.com",
]);

export function formatLocalIsoDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Generates a short human-readable submission reference ID (e.g. RUN-4K92F1 or CRS-8M2P7X).
 */
export function createSubmissionId(kind: "run" | "course"): string {
  const prefix = kind === "course" ? "CRS" : "RUN";
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  let code = "";
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length; i++) {
      code += alphabet[bytes[i] % alphabet.length];
    }
  } else {
    for (let i = 0; i < 6; i++) {
      code += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
  }
  return `${prefix}-${code}`;
}

export function sanitizeSheetCell(
  value: unknown,
  maxLength: number = 300,
): string {
  if (value === null || value === undefined) return "";
  const cleaned = String(value)
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, maxLength);
  if (!cleaned) return "";
  if (/^[=+\-@]/.test(cleaned)) {
    return `'${cleaned}`;
  }
  return cleaned;
}

/**
 * Parses and validates a speed parkour run time in seconds (0.50s – 600.00s),
 * returning exact 2-decimal precision per AGENTS.md decimal precision rules.
 */
export function parseAndValidateRunTime(
  raw: string | number | null | undefined,
): { ok: true; seconds: number; formatted: string } | { ok: false; error: string } {
  if (raw === null || raw === undefined || String(raw).trim() === "") {
    return { ok: false, error: "Enter your time in seconds (e.g. 14.20)." };
  }
  const num = cleanNumeric(raw);
  if (num === null || !Number.isFinite(num) || num <= 0) {
    return { ok: false, error: "Enter a valid time in seconds (e.g. 14.20)." };
  }
  if (num < 0.5 || num > 600) {
    return { ok: false, error: "Time must be between 0.50s and 600.00s." };
  }
  const rounded = Number(num.toFixed(2));
  return {
    ok: true,
    seconds: rounded,
    formatted: rounded.toFixed(2),
  };
}

export interface RunIncentivePreview {
  fireCount: 0 | 1 | 2 | 3;
  fireEmojis: string;
  coinDelta: number;
  formattedCoinDelta: string | null;
}

/**
 * Computes speed Fire badges (🔥) and projected Contribution Coin delta (🪙)
 * for a prospective run per STAT_DEFINITIONS.fires and STAT_DEFINITIONS.coins.
 */
export function computeRunIncentivePreview(params: {
  seconds: number;
  division: "M" | "F";
  hadPriorRun: boolean;
  alreadyHeldCr?: boolean;
  isProjectedCr: boolean;
}): RunIncentivePreview {
  const { seconds, division, hadPriorRun, alreadyHeldCr = false, isProjectedCr } = params;
  let fireCount: 0 | 1 | 2 | 3 = 0;
  if (Number.isFinite(seconds) && seconds > 0) {
    if (division === "F") {
      if (seconds < 9) fireCount = 3;
      else if (seconds < 10) fireCount = 2;
      else if (seconds < 11) fireCount = 1;
    } else {
      if (seconds < 7) fireCount = 3;
      else if (seconds < 8) fireCount = 2;
      else if (seconds < 9) fireCount = 1;
    }
  }

  let coinDelta = 0;
  if (!hadPriorRun) {
    coinDelta += 0.1;
  }
  if (isProjectedCr && !alreadyHeldCr) {
    coinDelta += 0.1;
  }
  const roundedCoins = Number(coinDelta.toFixed(2));

  return {
    fireCount,
    fireEmojis: fireCount > 0 ? "🔥".repeat(fireCount) : "",
    coinDelta: roundedCoins,
    formattedCoinDelta: roundedCoins > 0 ? `+${roundedCoins.toFixed(2)}` : null,
  };
}

/**
 * Flags probable decimal-point omissions when a run time exceeds the raw local video clip duration.
 */
export function checkRunTimeAgainstClipDuration(
  runTimeSec: number | null | undefined,
  videoDurationSec: number | null | undefined,
  graceSec: number = 0.5,
): { mismatch: boolean; clipDurationFormatted?: string; suggestedDecimal?: string } {
  if (
    typeof runTimeSec !== "number" ||
    !Number.isFinite(runTimeSec) ||
    runTimeSec <= 0 ||
    typeof videoDurationSec !== "number" ||
    !Number.isFinite(videoDurationSec) ||
    videoDurationSec <= 0
  ) {
    return { mismatch: false };
  }
  if (runTimeSec <= videoDurationSec + graceSec) {
    return { mismatch: false };
  }
  // Check if dividing by 10 or 100 produces a plausible sub-clip run time (e.g. 142 -> 14.20 or 1420 -> 14.20)
  let suggestedDecimal: string | undefined;
  for (const divisor of [10, 100]) {
    const candidate = Number((runTimeSec / divisor).toFixed(2));
    if (candidate >= 0.5 && candidate <= videoDurationSec + graceSec) {
      suggestedDecimal = candidate.toFixed(2);
      break;
    }
  }
  return {
    mismatch: true,
    clipDurationFormatted: videoDurationSec.toFixed(2),
    suggestedDecimal,
  };
}

/**
 * Toggles a canonical token inside a comma-separated input field while preserving custom user entries.
 */
export function toggleCommaSeparatedToken(current: string, token: string): string {
  const cleanToken = token.trim();
  if (!cleanToken) return current;
  const parts = current
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const targetLower = cleanToken.toLowerCase();
  const exists = parts.some((p) => p.toLowerCase() === targetLower);
  const next = exists
    ? parts.filter((p) => p.toLowerCase() !== targetLower)
    : [...parts, cleanToken];
  return next.join(", ");
}

export function hasCommaSeparatedToken(current: string, token: string): boolean {
  const targetLower = token.trim().toLowerCase();
  if (!targetLower) return false;
  return current
    .split(",")
    .some((p) => p.trim().toLowerCase() === targetLower);
}

export interface ParsedCoordinates {
  lat: number;
  lng: number;
  formatted: string;
}

export function parseAndFormatCoordinates(
  raw: string | null | undefined,
): ParsedCoordinates | null {
  if (!raw) return null;
  const cleaned = String(raw).trim();
  const match = cleaned.match(
    /^(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/,
  );
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180 ||
    (Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6) ||
    isIsoDateArtifactOceanCoords(lat, lng)
  ) {
    return null;
  }
  return {
    lat,
    lng,
    formatted: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
  };
}

export function extractCoordsFromMapsUrl(
  rawUrl: string | null | undefined,
): ParsedCoordinates | null {
  if (!rawUrl) return null;
  const s = String(rawUrl).trim();
  if (!s) return null;

  const direct = parseAndFormatCoordinates(s);
  if (direct) return direct;

  // Prefer the final exact pin (!3dLAT!4dLNG) over earlier route waypoints or viewport center (@LAT,LNG)
  const bangMatches = Array.from(
    s.matchAll(/!3d(-?\d{1,2}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/g),
  );
  if (bangMatches.length > 0) {
    const last = bangMatches[bangMatches.length - 1];
    const parsed = parseAndFormatCoordinates(`${last[1]}, ${last[2]}`);
    if (parsed) return parsed;
  }

  const candidateUrl = extractFirstUrlFromText(s) || s;
  try {
    const parsedUrl = new URL(candidateUrl);
    for (const key of ["q", "ll", "query", "destination", "center"]) {
      const val = parsedUrl.searchParams.get(key);
      if (val) {
        const parsed = parseAndFormatCoordinates(val);
        if (parsed) return parsed;
      }
    }
  } catch {
    // ignore URL parse error and fall through to @lat,lng pattern
  }

  const atMatch = s.match(/@(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/);
  if (atMatch) {
    const parsed = parseAndFormatCoordinates(`${atMatch[1]}, ${atMatch[2]}`);
    if (parsed) return parsed;
  }

  return null;
}

export function isAllowedGoogleMapsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (SHORT_MAP_HOSTS.has(host)) return true;
    if (FULL_MAP_HOSTS.has(host)) {
      return (
        host === "maps.google.com" ||
        parsed.pathname.toLowerCase().startsWith("/maps")
      );
    }
    return false;
  } catch {
    return false;
  }
}

export function isAllowedSocialRedirectUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return false;
    return SOCIAL_REDIRECT_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Validates and canonicalizes video proof URLs across YouTube, Vimeo, Instagram,
 * Google Drive, and optional Cloudflare R2 direct-upload storage origin.
 */
export function validateAndNormalizeVideoUrl(
  rawUrl: string,
  optionalStartSeconds?: number,
  allowedUploadOrigin?: string | null,
): VideoProofValidationResult {
  const extracted = extractFirstUrlFromText(rawUrl) || (rawUrl || "").trim();
  if (!extracted) {
    return { ok: false, error: "Paste a video link or upload a clip from your phone." };
  }

  if (/^(?:javascript|data|vbscript|file):/i.test(extracted)) {
    return {
      ok: false,
      error: "Only standard web links (https://) are allowed.",
    };
  }

  const withProtocol = /^https?:\/\//i.test(extracted)
    ? extracted
    : `https://${extracted}`;

  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    return {
      ok: false,
      error: "Paste a valid link from YouTube, Instagram, Vimeo, or Google Drive.",
    };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return {
      ok: false,
      error: "Only standard web links (https://) are allowed.",
    };
  }

  const host = parsed.hostname.toLowerCase().replace(/^m\./, "");
  const pathname = parsed.pathname.replace(/\/+$/, "");

  // 1. YouTube (Recommended)
  if (
    host === "youtu.be" ||
    host === "youtube.com" ||
    host === "www.youtube.com" ||
    host === "youtube-nocookie.com" ||
    host === "www.youtube-nocookie.com"
  ) {
    let ytId: string | null;
    let isShorts = false;

    if (host === "youtu.be") {
      ytId = pathname.split("/").filter(Boolean)[0] || null;
    } else if (pathname.startsWith("/shorts/")) {
      ytId = pathname.split("/")[2] || null;
      isShorts = true;
    } else if (pathname.startsWith("/embed/") || pathname.startsWith("/live/")) {
      ytId = pathname.split("/")[2] || null;
    } else {
      ytId = parsed.searchParams.get("v");
    }

    if (!ytId || !YOUTUBE_ID_REGEX.test(ytId)) {
      return {
        ok: false,
        error: "Could not read a YouTube video ID from that link.",
      };
    }

    const urlStart =
      parseMediaTimestampSeconds(parsed.searchParams.get("t")) ??
      parseMediaTimestampSeconds(parsed.searchParams.get("start"));
    const finalStart =
      optionalStartSeconds && optionalStartSeconds > 0
        ? Math.floor(optionalStartSeconds)
        : urlStart;

    let normalizedUrl = isShorts
      ? `https://www.youtube.com/shorts/${ytId}`
      : `https://youtu.be/${ytId}`;
    if (finalStart && finalStart > 0) {
      normalizedUrl += `?t=${finalStart}`;
    }

    return {
      ok: true,
      platform: "youtube",
      tier: "recommended",
      normalizedUrl,
      youtubeId: ytId,
      startSeconds: finalStart,
    };
  }

  // 2. Vimeo (Recommended)
  if (host === "vimeo.com" || host === "www.vimeo.com" || host === "player.vimeo.com") {
    const segments = pathname.split("/").filter(Boolean);
    const vimeoId = segments.find((seg) => /^\d{6,12}$/.test(seg));
    if (!vimeoId) {
      return {
        ok: false,
        error: "Paste a direct Vimeo video link (e.g. vimeo.com/123456789).",
      };
    }
    const finalStart =
      optionalStartSeconds && optionalStartSeconds > 0
        ? Math.floor(optionalStartSeconds)
        : undefined;
    const normalizedUrl = finalStart
      ? `https://vimeo.com/${vimeoId}#t=${finalStart}s`
      : `https://vimeo.com/${vimeoId}`;
    return {
      ok: true,
      platform: "vimeo",
      tier: "recommended",
      normalizedUrl,
      startSeconds: finalStart,
    };
  }

  // 3. Instagram Reel / Post / TV / Share
  if (host === "instagram.com" || host === "www.instagram.com") {
    const igMatch = pathname.match(/^\/(reel|reels|p|tv)\/([A-Za-z0-9_-]{5,40})/i);
    const shareMatch = pathname.match(/^\/share\/(?:(reel|reels|p|tv)\/)?([A-Za-z0-9_-]{5,40})/i);
    if (!igMatch && !shareMatch) {
      if (/^\/stories\//i.test(pathname)) {
        return {
          ok: false,
          error:
            "Instagram Stories expire in 24 hours. Upload the clip directly or use a Reel or YouTube link.",
        };
      }
      return {
        ok: false,
        error: "Paste a direct Instagram Reel or Post link (instagram.com/reel/...).",
      };
    }

    let normalizedUrl: string;
    let needsCanonicalExpand = false;
    if (igMatch) {
      const kind = igMatch[1].toLowerCase() === "reels" ? "reel" : igMatch[1].toLowerCase();
      const shortcode = igMatch[2];
      normalizedUrl = `https://www.instagram.com/${kind}/${shortcode}/`;
    } else {
      const subKind = shareMatch![1]
        ? shareMatch![1].toLowerCase() === "reels"
          ? "reel"
          : shareMatch![1].toLowerCase()
        : null;
      const code = shareMatch![2];
      normalizedUrl = subKind
        ? `https://www.instagram.com/share/${subKind}/${code}/`
        : `https://www.instagram.com/share/${code}/`;
      needsCanonicalExpand = true;
    }

    return {
      ok: true,
      platform: "instagram",
      tier: "supported",
      normalizedUrl,
      needsCanonicalExpand,
      notice:
        "Instagram links work, though YouTube or Camera Roll uploads give officials cleaner frame-by-frame start/stop timing.",
    };
  }

  // 4. Google Drive
  if (host === "drive.google.com") {
    const fileMatch = pathname.match(/^\/file\/d\/([a-zA-Z0-9_-]{10,120})/i);
    const idParam = parsed.searchParams.get("id");
    const fileId = fileMatch ? fileMatch[1] : idParam;
    if (!fileId || !/^[a-zA-Z0-9_-]{10,120}$/.test(fileId)) {
      return {
        ok: false,
        error:
          "Paste a direct Google Drive file link (drive.google.com/file/d/...), not a folder link.",
      };
    }
    return {
      ok: true,
      platform: "gdrive",
      tier: "drive",
      normalizedUrl: `https://drive.google.com/file/d/${fileId}/view`,
      notice:
        'Make sure Drive sharing is set to "Anyone with the link → Viewer" so officials can audit your run.',
    };
  }

  // 5. Direct camera-roll upload (strictly allowlisted public R2 bucket origin)
  const effectiveUploadOrigin = allowedUploadOrigin || getClientUploadPublicOrigin();
  if (effectiveUploadOrigin) {
    try {
      const allowedOrigin = new URL(effectiveUploadOrigin).origin;
      if (
        parsed.origin === allowedOrigin &&
        /^\/submissions\/\d{4}-\d{2}\/[a-z0-9._-]+\.(mp4|mov|m4v|webm|3gp|3g2)$/i.test(pathname)
      ) {
        return {
          ok: true,
          platform: "upload",
          tier: "recommended",
          normalizedUrl: `${allowedOrigin}${pathname}`,
        };
      }
    } catch {
      // ignore invalid configured upload origin
    }
  }

  // Explicit helpful rejections
  if (host.includes("tiktok.com")) {
    return {
      ok: false,
      error:
        "TikTok links break in our frame audit player. Upload the clip from your Camera Roll or use YouTube Unlisted.",
    };
  }
  if (SHORT_MAP_HOSTS.has(host) || host === "maps.google.com") {
    return {
      ok: false,
      error: "That looks like a Google Maps link. Paste your video clip link here instead.",
    };
  }

  return {
    ok: false,
    error: "Upload from your phone or paste a YouTube, Instagram Reel, Vimeo, or Google Drive link.",
  };
}

/**
 * Haversine distance in meters between two GPS points.
 */
export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6_371_000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export interface NearbyCourseMatch {
  course: CourseData;
  distanceMeters: number;
}

export function findNearbyCourses(
  lat: number,
  lng: number,
  courses: readonly CourseData[],
  radiusMeters: number = 150,
  limit: number = 5,
): NearbyCourseMatch[] {
  const matches: NearbyCourseMatch[] = [];
  for (const c of courses) {
    const coords = c.parsedCoords;
    if (!coords || coords.length !== 2) continue;
    const [cLat, cLng] = coords;
    if (!Number.isFinite(cLat) || !Number.isFinite(cLng)) continue;
    const dist = haversineDistanceMeters(lat, lng, cLat, cLng);
    if (dist <= radiusMeters) {
      matches.push({ course: c, distanceMeters: Math.round(dist) });
    }
  }
  matches.sort((a, b) => a.distanceMeters - b.distanceMeters);
  return matches.slice(0, limit);
}

export function loadLocalReceipts(): LocalSubmissionReceipt[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PENDING_SUBMISSIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    return parsed
      .filter(
        (r): r is LocalSubmissionReceipt =>
          Boolean(r && typeof r.runId === "string" && typeof r.courseName === "string") &&
          (!r.submittedAt || r.submittedAt >= cutoff),
      )
      .slice(0, 20);
  } catch {
    return [];
  }
}

export function saveLocalReceipt(receipt: LocalSubmissionReceipt): LocalSubmissionReceipt[] {
  const existing = loadLocalReceipts().filter((r) => r.runId !== receipt.runId);
  const next = [receipt, ...existing].slice(0, 20);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(PENDING_SUBMISSIONS_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent("asr:receipts-updated"));
    } catch {
      // ignore storage errors
    }
  }
  return next;
}

export function removeLocalReceipt(runId: string): LocalSubmissionReceipt[] {
  const next = loadLocalReceipts().filter((r) => r.runId !== runId);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(PENDING_SUBMISSIONS_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent("asr:receipts-updated"));
    } catch {
      // ignore storage errors
    }
  }
  return next;
}

export const SESSION_FILMER_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours (same-day training / jam buddy)

export interface LastSubmitterPrefs {
  playerName: string;
  division: "M" | "F";
  country?: string;
  shoes?: string;
  camera?: string;
  filmer?: string;
  filmerSavedAt?: number;
}

export function loadLastSubmitter(
  nowMs: number = Date.now(),
): LastSubmitterPrefs | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LAST_SUBMITTER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.playerName === "string" && parsed.playerName.trim()) {
      const cleanShoes =
        typeof parsed.shoes === "string" && parsed.shoes.trim()
          ? parsed.shoes.trim()
          : undefined;
      const cleanCamera =
        typeof parsed.camera === "string" && parsed.camera.trim()
          ? parsed.camera.trim()
          : undefined;
      const rawFilmer =
        typeof parsed.filmer === "string" && parsed.filmer.trim()
          ? parsed.filmer.trim()
          : undefined;
      const filmerSavedAt =
        typeof parsed.filmerSavedAt === "number" &&
        Number.isFinite(parsed.filmerSavedAt)
          ? parsed.filmerSavedAt
          : undefined;
      const filmerFresh =
        Boolean(rawFilmer) &&
        typeof filmerSavedAt === "number" &&
        nowMs - filmerSavedAt >= 0 &&
        nowMs - filmerSavedAt <= SESSION_FILMER_TTL_MS;

      return {
        playerName: parsed.playerName.trim(),
        division: parsed.division === "F" ? "F" : "M",
        country: typeof parsed.country === "string" ? parsed.country : undefined,
        ...(cleanShoes ? { shoes: cleanShoes } : {}),
        ...(cleanCamera ? { camera: cleanCamera } : {}),
        ...(filmerFresh && rawFilmer ? { filmer: rawFilmer, filmerSavedAt } : {}),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLastSubmitter(prefs: LastSubmitterPrefs): void {
  if (typeof window === "undefined") return;
  try {
    const prev = loadLastSubmitter();
    const shoes =
      prefs.shoes !== undefined
        ? prefs.shoes.trim() || undefined
        : prev?.shoes;
    const camera =
      prefs.camera !== undefined
        ? prefs.camera.trim() || undefined
        : prev?.camera;
    const nextFilmer =
      prefs.filmer !== undefined
        ? prefs.filmer.trim() || undefined
        : prev?.filmer;
    const nextFilmerSavedAt = nextFilmer
      ? prefs.filmer !== undefined
        ? (prefs.filmerSavedAt ?? Date.now())
        : prev?.filmerSavedAt
      : undefined;

    const merged: LastSubmitterPrefs = {
      playerName: prefs.playerName.trim(),
      division: prefs.division === "F" ? "F" : "M",
      ...(prefs.country ? { country: prefs.country } : {}),
      ...(shoes ? { shoes } : {}),
      ...(camera ? { camera } : {}),
      ...(nextFilmer && nextFilmerSavedAt
        ? { filmer: nextFilmer, filmerSavedAt: nextFilmerSavedAt }
        : {}),
    };
    window.localStorage.setItem(LAST_SUBMITTER_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage errors
  }
}

export function resolveReceiptStatus(
  receipt: LocalSubmissionReceipt,
  submissionStatuses?: Record<string, SubmissionStatusEntry>,
  isVerifiedInCourseRecords?: boolean,
): {
  state: "pending" | "approved" | "rejected";
  note?: string;
  courseName?: string;
  timeSec?: number;
} {
  const entry = submissionStatuses?.[receipt.runId];
  const cleanedEntryCourse = entry?.course
    ? entry.course.replace(/\s*\(PENDING\)\s*$/i, "").trim()
    : "";
  const resolvedCourse = cleanedEntryCourse || undefined;

  if (entry?.status === "rejected") {
    return {
      state: "rejected",
      note: entry.note,
      ...(resolvedCourse ? { courseName: resolvedCourse } : {}),
      ...(typeof entry.timeSec === "number" ? { timeSec: entry.timeSec } : {}),
    };
  }
  if (entry?.status === "approved") {
    return {
      state: "approved",
      note: entry.note,
      ...(resolvedCourse ? { courseName: resolvedCourse } : {}),
      ...(typeof entry.timeSec === "number" ? { timeSec: entry.timeSec } : {}),
    };
  }
  if (entry?.status === "pending") {
    return {
      state: "pending",
      note: entry.note,
      ...(resolvedCourse ? { courseName: resolvedCourse } : {}),
      ...(typeof entry.timeSec === "number" ? { timeSec: entry.timeSec } : {}),
    };
  }
  if (!receipt.hadPriorRun && isVerifiedInCourseRecords) {
    return { state: "approved" };
  }
  return { state: "pending" };
}

export function matchesCourseReceipt(
  receipt: LocalSubmissionReceipt,
  courseName: string,
  submissionStatuses?: Record<string, SubmissionStatusEntry>,
): boolean {
  const target = normalizeName(courseName.replace(/\s*\(PENDING\)\s*$/i, "").trim());
  if (!target) return false;
  const cleanReceiptName = receipt.courseName.replace(/\s*\(PENDING\)\s*$/i, "").trim();
  if (normalizeName(cleanReceiptName) === target) return true;
  const statusCourse = submissionStatuses?.[receipt.runId]?.course;
  if (statusCourse) {
    const cleanStatusCourse = statusCourse.replace(/\s*\(PENDING\)\s*$/i, "").trim();
    if (normalizeName(cleanStatusCourse) === target) return true;
  }
  return false;
}

export interface ReceiptSummaryCounts {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  latestDisplayName?: string;
  latestApprovedName?: string;
  latestPendingName?: string;
}

export function summarizeReceipts(
  receipts: LocalSubmissionReceipt[],
  submissionStatuses?: Record<string, SubmissionStatusEntry>,
  courseRunsHistory?: Record<string, Array<{ pKey?: string; time?: number }>>,
  lbAT?: { M?: Record<string, Record<string, number>>; F?: Record<string, Record<string, number>> },
  cMet?: Record<string, CourseData>,
): ReceiptSummaryCounts {
  let pending = 0;
  let approved = 0;
  let rejected = 0;
  let latestDisplayName: string | undefined;
  let latestApprovedName: string | undefined;
  let latestPendingName: string | undefined;

  for (const r of receipts) {
    const preStatus = resolveReceiptStatus(r, submissionStatuses, false);
    const effectiveName = (preStatus.courseName || r.courseName)
      .replace(/\s*\(PENDING\)\s*$/i, "")
      .trim();
    const upperC = effectiveName.toUpperCase();
    const pKey = normalizeName(r.playerName);
    const history = courseRunsHistory?.[upperC] || [];
    const lbM = lbAT?.M?.[upperC];
    const lbF = lbAT?.F?.[upperC];
    const verifiedByCourseCatalog =
      r.kind === "course" && r.courseRunMode === "demo" && Boolean(cMet?.[upperC]);
    const verifiedByHistory =
      verifiedByCourseCatalog ||
      history.some((h) => h.pKey === pKey) ||
      Boolean(lbM && lbM[pKey] !== undefined) ||
      Boolean(lbF && lbF[pKey] !== undefined);
    const status = resolveReceiptStatus(r, submissionStatuses, verifiedByHistory);
    const displayName = status.courseName || effectiveName;
    if (!latestDisplayName) latestDisplayName = displayName;
    if (status.state === "approved") {
      approved++;
      if (!latestApprovedName) latestApprovedName = displayName;
    } else if (status.state === "rejected") {
      rejected++;
    } else {
      pending++;
      if (!latestPendingName) latestPendingName = displayName;
    }
  }

  return {
    total: receipts.length,
    pending,
    approved,
    rejected,
    latestDisplayName,
    latestApprovedName,
    latestPendingName,
  };
}

export interface SubmitFormDraft {
  savedAt: number;
  mode: "run" | "course";
  courseStep?: 1 | 2 | 3;
  // Run fields
  selectedCourseName?: string;
  selectedCourseLocation?: string;
  runTimeText?: string;
  playerName?: string;
  division?: "M" | "F" | "";
  playerCountry?: string;
  videoUrl?: string;
  runUploadedMeta?: UploadedClipMeta | null;
  startAtText?: string;
  runDate?: string;
  filmer?: string;
  shoes?: string;
  camera?: string;
  // Course fields
  courseRunMode?: CourseRunMode;
  newCourseName?: string;
  coordsInput?: string;
  city?: string;
  stateProv?: string;
  country?: string;
  courseType?: string;
  startType?: "open" | "closed";
  rating?: string;
  lengthM?: string;
  elevationM?: string;
  textures?: string;
  interfaces?: string;
  shape?: string;
  leadSetters?: string;
  assistantSetters?: string;
  firstRunner?: string;
  firstRunnerDivision?: "M" | "F" | "";
  courseRunTimeText?: string;
  courseVideoUrl?: string;
  courseUploadedMeta?: UploadedClipMeta | null;
  courseStartAtText?: string;
  dateSet?: string;
  courseFilmer?: string;
}

export function loadSubmitDraft(): SubmitFormDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw =
      window.localStorage.getItem(SUBMIT_DRAFT_STORAGE_KEY) ||
      window.sessionStorage.getItem(SUBMIT_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SubmitFormDraft;
    if (!parsed || typeof parsed !== "object") return null;
    if (parsed.savedAt && Date.now() - parsed.savedAt > 6 * 60 * 60 * 1000) {
      window.localStorage.removeItem(SUBMIT_DRAFT_STORAGE_KEY);
      window.sessionStorage.removeItem(SUBMIT_DRAFT_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveSubmitDraft(draft: SubmitFormDraft): void {
  if (typeof window === "undefined") return;
  try {
    const serialized = JSON.stringify(draft);
    window.localStorage.setItem(SUBMIT_DRAFT_STORAGE_KEY, serialized);
  } catch {
    try {
      window.sessionStorage.setItem(SUBMIT_DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch {
      // ignore storage errors
    }
  }
}

export function clearSubmitDraft(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(SUBMIT_DRAFT_STORAGE_KEY);
    window.sessionStorage.removeItem(SUBMIT_DRAFT_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}
