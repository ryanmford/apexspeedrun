import type express from "express";
import {
  resolveTrustedRequestOrigin,
  isPrivateOrLoopbackHost,
} from "../src/lib/server-utils.ts";
import { normalizeOrigin } from "../src/lib/asr-seo.ts";
import { getDirectUploadCapabilities } from "../src/lib/direct-upload.ts";

export const PRIMARY_SITE_ORIGIN = "https://apexspeedrun.com";
export const DEFAULT_UPSTREAM_SUBMIT_ORIGIN = "https://apexspeedrun.onrender.com";

export interface UpstreamCapabilitiesSnapshot {
  origin: string;
  fetchedAt: number;
  data: {
    webhookConfigured: boolean;
    directUpload: boolean;
    provider: "r2" | "gdrive" | null;
    publicOrigin: string | null;
    maxBytes: number;
    maxMb: number;
  };
}

const UPSTREAM_CAPABILITIES_TTL_MS = 5 * 60_000;
let upstreamCapabilitiesCache: UpstreamCapabilitiesSnapshot | null = null;
let upstreamCapabilitiesInFlight: Promise<
  UpstreamCapabilitiesSnapshot["data"] | null
> | null = null;

export function resolveUpstreamSubmitOrigin(
  req?: express.Request,
): string | null {
  if (
    process.env.DISABLE_UPSTREAM_SUBMIT_RELAY === "1" ||
    Boolean(process.env.RENDER) ||
    Boolean(process.env.VITEST)
  ) {
    return null;
  }
  const rawCandidate = String(
    process.env.UPSTREAM_SUBMIT_ORIGIN || DEFAULT_UPSTREAM_SUBMIT_ORIGIN,
  ).trim();
  if (!rawCandidate) return null;
  const candidate = normalizeOrigin(rawCandidate);
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:") return null;
    if (isPrivateOrLoopbackHost(parsed.hostname)) return null;
    const upstreamHost = parsed.host.toLowerCase();
    if (req) {
      const reqOrigin = resolveTrustedRequestOrigin({
        forwardedHost: req.headers["x-forwarded-host"],
        host: req.headers.host,
        envOrigin: process.env.SITE_ORIGIN || null,
        fallbackOrigin: PRIMARY_SITE_ORIGIN,
      });
      if (new URL(reqOrigin).host.toLowerCase() === upstreamHost) return null;
    }
    const appUrlOrigin = normalizeOrigin(String(process.env.APP_URL || "").trim());
    if (appUrlOrigin && new URL(appUrlOrigin).host.toLowerCase() === upstreamHost) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export async function parseUpstreamRelayPayload(
  upstreamResp: Response,
  fallbackError: string,
): Promise<Record<string, unknown>> {
  const text = await upstreamResp.text().catch(() => "");
  if (text.trim()) {
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        if (!upstreamResp.ok && typeof record.error !== "string") {
          return { ...record, ok: false, error: fallbackError };
        }
        return record;
      }
    } catch {
      // ignore non-JSON gateway HTML error pages
    }
  }
  return upstreamResp.ok ? { ok: true } : { ok: false, error: fallbackError };
}

export async function getUpstreamSubmitCapabilities(
  upstreamOrigin: string,
): Promise<UpstreamCapabilitiesSnapshot["data"] | null> {
  const now = Date.now();
  if (
    upstreamCapabilitiesCache &&
    upstreamCapabilitiesCache.origin === upstreamOrigin &&
    now - upstreamCapabilitiesCache.fetchedAt < UPSTREAM_CAPABILITIES_TTL_MS
  ) {
    return upstreamCapabilitiesCache.data;
  }
  if (upstreamCapabilitiesInFlight) return upstreamCapabilitiesInFlight;
  const run = (async () => {
    try {
      const resp = await fetch(`${upstreamOrigin}/api/submit/capabilities`, {
        method: "GET",
        headers: { Origin: PRIMARY_SITE_ORIGIN },
        signal: AbortSignal.timeout(60_000),
      });
      if (!resp.ok) return upstreamCapabilitiesCache?.data ?? null;
      const json = (await resp.json().catch(() => null)) as Record<
        string,
        unknown
      > | null;
      if (!json || typeof json.directUpload !== "boolean") {
        return upstreamCapabilitiesCache?.data ?? null;
      }
      const fallbackCaps = getDirectUploadCapabilities();
      const data: UpstreamCapabilitiesSnapshot["data"] = {
        webhookConfigured: Boolean(json.webhookConfigured),
        directUpload: json.directUpload,
        provider:
          json.provider === "gdrive" || json.provider === "r2"
            ? json.provider
            : null,
        publicOrigin:
          typeof json.publicOrigin === "string" ? json.publicOrigin : null,
        maxBytes:
          typeof json.maxBytes === "number"
            ? json.maxBytes
            : fallbackCaps.maxBytes,
        maxMb:
          typeof json.maxMb === "number" ? json.maxMb : fallbackCaps.maxMb,
      };
      upstreamCapabilitiesCache = {
        origin: upstreamOrigin,
        fetchedAt: Date.now(),
        data,
      };
      return data;
    } catch {
      return upstreamCapabilitiesCache?.data ?? null;
    } finally {
      upstreamCapabilitiesInFlight = null;
    }
  })();
  upstreamCapabilitiesInFlight = run;
  return run;
}

export function getRequestSearchParams(
  query: express.Request["query"],
): URLSearchParams {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([k, v]) => {
    if (typeof v === "string") params.set(k, v);
    else if (Array.isArray(v) && typeof v[0] === "string") params.set(k, v[0]);
  });
  return params;
}

export function getRequestOrigin(req: express.Request): string {
  return resolveTrustedRequestOrigin({
    forwardedHost: req.headers["x-forwarded-host"],
    host: req.headers.host,
    envOrigin: process.env.SITE_ORIGIN || process.env.APP_URL,
    fallbackOrigin: PRIMARY_SITE_ORIGIN,
  });
}
