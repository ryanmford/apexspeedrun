import crypto from "crypto";
import express from "express";
import { getSnapshotBundle } from "../../src/meta-injector.ts";
import {
  resolveTrustedRequestOrigin,
  isPrivateOrLoopbackHost,
} from "../../src/lib/server-utils.ts";
import {
  INAUGURAL_SEASON_YEAR,
  fixCountryEntity,
  getCourseRating,
  resolveActiveSeasonYear,
} from "../../src/lib/asr-utils.ts";
import {
  getDirectUploadCapabilities,
  getConfiguredUploadPublicOrigin,
  initiateDirectVideoUpload,
  finalizeGoogleDriveUpload,
  renameGoogleDriveUploadedFile,
} from "../../src/lib/direct-upload.ts";
import {
  createSubmissionId,
  extractCoordsFromMapsUrl,
  extractGoogleDriveFileId,
  formatLocalIsoDate,
  isAllowedAppsScriptWebhookUrl,
  isAllowedGoogleMapsUrl,
  isAllowedSocialRedirectUrl,
  parseAndFormatCoordinates,
  parseAndValidateRunTime,
  sanitizeSheetCell,
  validateAndNormalizeVideoUrl,
} from "../../src/lib/submission-utils.ts";
import {
  constantTimeTokenMatch,
  createTokenBucketChecker,
  getClientIp,
} from "../rate-limit.ts";
import {
  PRIMARY_SITE_ORIGIN,
  getUpstreamSubmitCapabilities,
  parseUpstreamRelayPayload,
  resolveUpstreamSubmitOrigin,
} from "../upstream-relay.ts";

const submitIpRateLimiter = createTokenBucketChecker({
  windowMs: 10 * 60_000,
  maxRequests: 12,
});
const submitActorRateLimiter = createTokenBucketChecker({
  windowMs: 10 * 60_000,
  maxRequests: 6,
});
const uploadInitRateLimiter = createTokenBucketChecker({
  windowMs: 10 * 60_000,
  maxRequests: 15,
});
const uploadChunkRateLimiter = createTokenBucketChecker({
  windowMs: 10 * 60_000,
  maxRequests: 500,
});
const uploadInvalidRelayIpLimiter = createTokenBucketChecker({
  windowMs: 10 * 60_000,
  maxRequests: 40,
});
const uploadCompleteRateLimiter = createTokenBucketChecker({
  windowMs: 10 * 60_000,
  maxRequests: 45,
});
const mapResolveRateLimiter = createTokenBucketChecker({
  windowMs: 60_000,
  maxRequests: 25,
});
const videoExpandRateLimiter = createTokenBucketChecker({
  windowMs: 60_000,
  maxRequests: 25,
});

const CHUNK_RELAY_SECRET = (() => {
  const seed =
    String(process.env.APPS_SCRIPT_SECRET || "").trim() ||
    String(process.env.R2_SECRET_ACCESS_KEY || "").trim() ||
    String(process.env.GDRIVE_CLIENT_SECRET || "").trim();
  return seed
    ? crypto.createHmac("sha256", seed).update("asr-chunk-relay-v1").digest()
    : crypto.randomBytes(32);
})();
const CHUNK_RELAY_TTL_MS = 60 * 60_000;

function resolveEventYear(isoDate: string): string {
  const yearStr = isoDate.slice(0, 4);
  const yearNum = parseInt(yearStr, 10);
  const activeYear = resolveActiveSeasonYear();
  return Number.isFinite(yearNum) &&
    yearNum >= INAUGURAL_SEASON_YEAR &&
    yearNum <= activeYear
    ? yearStr
    : "";
}

function isValidGoogleDriveUploadSessionUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return false;
    if (parsed.hostname.toLowerCase() !== "www.googleapis.com") return false;
    if (!parsed.pathname.startsWith("/upload/drive/v3/files")) return false;
    return Boolean(parsed.searchParams.get("upload_id"));
  } catch {
    return false;
  }
}

function signChunkRelayToken(uploadUrl: string): string {
  const payloadB64 = Buffer.from(
    JSON.stringify({ u: uploadUrl, exp: Date.now() + CHUNK_RELAY_TTL_MS }),
    "utf-8",
  ).toString("base64url");
  const sigB64 = crypto
    .createHmac("sha256", CHUNK_RELAY_SECRET)
    .update(payloadB64)
    .digest("base64url");
  return `${payloadB64}.${sigB64}`;
}

function verifyChunkRelayToken(token: string): string | null {
  const trimmed = token.trim();
  const dotIdx = trimmed.indexOf(".");
  if (dotIdx <= 0 || dotIdx >= trimmed.length - 1) return null;
  const payloadB64 = trimmed.slice(0, dotIdx);
  const providedSig = trimmed.slice(dotIdx + 1);
  const expectedSig = crypto
    .createHmac("sha256", CHUNK_RELAY_SECRET)
    .update(payloadB64)
    .digest("base64url");
  if (!constantTimeTokenMatch(providedSig, expectedSig)) return null;
  try {
    const decoded = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf-8"),
    ) as {
      u?: string;
      exp?: number;
    };
    if (
      !decoded ||
      typeof decoded.u !== "string" ||
      typeof decoded.exp !== "number" ||
      Date.now() > decoded.exp ||
      !isValidGoogleDriveUploadSessionUrl(decoded.u)
    ) {
      return null;
    }
    return decoded.u;
  } catch {
    return null;
  }
}

export function registerSubmitRoutes(
  app: express.Express,
  deps: { isProd: boolean },
): void {
  const { isProd } = deps;
  const submitJsonParser = express.json({ limit: "64kb" });
  const uploadChunkRawParser = express.raw({ type: "*/*", limit: "4mb" });

  const allowedCorsOrigins = new Set<string>([
    "https://apexspeedrun.com",
    "https://www.apexspeedrun.com",
    "https://ryanmford.github.io",
  ]);
  for (const rawEnv of [
    process.env.SITE_ORIGIN,
    process.env.APP_URL,
    ...String(process.env.CORS_ALLOWED_ORIGINS || "")
      .split(",")
      .map((s) => s.trim()),
  ]) {
    if (!rawEnv) continue;
    try {
      const parsed = new URL(rawEnv.trim());
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        allowedCorsOrigins.add(parsed.origin);
      }
    } catch {
      // ignore invalid origin
    }
  }

  const isAllowedSubmitCorsOrigin = (rawOrigin: string): boolean => {
    try {
      const parsed = new URL(rawOrigin.trim());
      if (allowedCorsOrigins.has(parsed.origin)) return true;
      if (
        !isProd &&
        (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
      ) {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const applySubmitCors: express.RequestHandler = (req, res, next) => {
    const reqOrigin =
      typeof req.headers.origin === "string" ? req.headers.origin.trim() : "";
    if (reqOrigin && isAllowedSubmitCorsOrigin(reqOrigin)) {
      res.setHeader("Access-Control-Allow-Origin", reqOrigin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS");
      res.setHeader(
        "Access-Control-Allow-Headers",
        "Content-Type, Content-Range, X-Upload-Relay-Token",
      );
      res.setHeader("Access-Control-Expose-Headers", "Range");
      res.setHeader("Access-Control-Max-Age", "600");
    }
    if (req.method === "OPTIONS") {
      return res.status(204).end();
    }
    return next();
  };

  app.use("/api/submit", applySubmitCors);
  app.use("/api/resolve-map-link", applySubmitCors);

  app.get("/api/submit/capabilities", async (req, res) => {
    const localWebhook = Boolean(
      String(process.env.APPS_SCRIPT_WEBHOOK_URL || "").trim(),
    );
    const localCaps = getDirectUploadCapabilities();
    if (localCaps.directUpload && localWebhook) {
      res.setHeader("Cache-Control", "public, max-age=120");
      return res.json({
        ok: true,
        webhookConfigured: localWebhook,
        ...localCaps,
      });
    }

    const upstreamOrigin = resolveUpstreamSubmitOrigin(req);
    const upstreamCaps = upstreamOrigin
      ? await getUpstreamSubmitCapabilities(upstreamOrigin)
      : null;

    res.setHeader("Cache-Control", "public, max-age=60");
    return res.json({
      ok: true,
      webhookConfigured:
        localWebhook || Boolean(upstreamCaps?.webhookConfigured),
      directUpload:
        localCaps.directUpload || Boolean(upstreamCaps?.directUpload),
      provider: localCaps.provider || upstreamCaps?.provider || null,
      publicOrigin: localCaps.publicOrigin || upstreamCaps?.publicOrigin || null,
      maxBytes: localCaps.directUpload
        ? localCaps.maxBytes
        : (upstreamCaps?.maxBytes ?? localCaps.maxBytes),
      maxMb: localCaps.directUpload
        ? localCaps.maxMb
        : (upstreamCaps?.maxMb ?? localCaps.maxMb),
    });
  });

  const tryCanonicalizeSocialVideoUrl = async (
    rawUrl: string,
  ): Promise<string> => {
    if (!isAllowedSocialRedirectUrl(rawUrl)) return rawUrl;
    let current = rawUrl;
    try {
      for (let hop = 0; hop < 3; hop++) {
        if (!isAllowedSocialRedirectUrl(current)) break;
        const parsedHop = new URL(current);
        if (isPrivateOrLoopbackHost(parsedHop.hostname)) break;
        const resp = await fetch(current, {
          method: "GET",
          redirect: "manual",
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          },
          signal: AbortSignal.timeout(3500),
        });
        const loc = resp.headers.get("location");
        if (!loc) break;
        const nextUrl = new URL(loc, current).toString();
        const rechecked = validateAndNormalizeVideoUrl(nextUrl);
        if (rechecked.ok && !rechecked.needsCanonicalExpand) {
          return rechecked.normalizedUrl;
        }
        current = nextUrl;
      }
    } catch {
      // fail open: keep validated share URL
    }
    return rawUrl;
  };

  app.post("/api/submit/expand-video", submitJsonParser, async (req, res) => {
    const rl = videoExpandRateLimiter.allow(getClientIp(req));
    if (!rl.allowed) {
      res.setHeader("Retry-After", String(rl.retryAfterSec));
      return res
        .status(429)
        .json({ ok: false, error: "Too many preview checks. Wait a moment." });
    }
    const rawUrl = typeof req.body?.url === "string" ? req.body.url.trim() : "";
    if (!rawUrl || rawUrl.length > 1000) {
      return res
        .status(400)
        .json({ ok: false, error: "Provide a video link to preview." });
    }
    const check = validateAndNormalizeVideoUrl(
      rawUrl,
      undefined,
      getConfiguredUploadPublicOrigin(),
    );
    if (check.ok === false) {
      return res.status(400).json({ ok: false, error: check.error });
    }
    const expandedUrl = check.needsCanonicalExpand
      ? await tryCanonicalizeSocialVideoUrl(check.normalizedUrl)
      : check.normalizedUrl;
    return res.json({ ok: true, normalizedUrl: expandedUrl });
  });

  const deriveUploadRequestOrigin = (
    req: express.Request,
  ): string | undefined => {
    const directOrigin =
      typeof req.headers.origin === "string" ? req.headers.origin.trim() : "";
    if (directOrigin && isAllowedSubmitCorsOrigin(directOrigin)) {
      try {
        return new URL(directOrigin).origin;
      } catch {
        // fall through
      }
    }
    const referer =
      typeof req.headers.referer === "string" ? req.headers.referer.trim() : "";
    if (referer) {
      try {
        const parsed = new URL(referer);
        if (isAllowedSubmitCorsOrigin(parsed.origin)) {
          return parsed.origin;
        }
      } catch {
        // ignore malformed referer
      }
    }
    return resolveTrustedRequestOrigin({
      forwardedHost: req.headers["x-forwarded-host"],
      host: req.headers.host,
      envOrigin: process.env.SITE_ORIGIN,
      fallbackOrigin: PRIMARY_SITE_ORIGIN,
    });
  };

  app.post("/api/submit/upload-init", submitJsonParser, async (req, res) => {
    const rl = uploadInitRateLimiter.allow(getClientIp(req));
    if (!rl.allowed) {
      res.setHeader("Retry-After", String(rl.retryAfterSec));
      return res.status(429).json({
        ok: false,
        error:
          "Too many video uploads from this connection. Wait a few minutes.",
      });
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const contentType =
      typeof body.contentType === "string" ? body.contentType : "";
    const fileName =
      typeof body.fileName === "string" ? body.fileName.slice(0, 140) : "";
    const sizeBytes = Number(body.sizeBytes);
    const course =
      typeof body.course === "string"
        ? body.course
        : typeof body.challenge === "string"
          ? body.challenge
          : "";
    const player = typeof body.player === "string" ? body.player : "";

    if (getDirectUploadCapabilities().directUpload) {
      const reqOrigin = deriveUploadRequestOrigin(req);
      const result = await initiateDirectVideoUpload({
        contentType,
        fileName,
        sizeBytes,
        course,
        player,
        requestOrigin: reqOrigin,
      });
      if (result.ok === false) {
        return res
          .status(result.status)
          .json({ ok: false, error: result.error });
      }
      if (
        result.provider === "gdrive" &&
        isValidGoogleDriveUploadSessionUrl(result.uploadUrl)
      ) {
        const browserOrigin =
          typeof req.headers.origin === "string"
            ? req.headers.origin.trim()
            : "";
        const canDirectPut = Boolean(
          reqOrigin && (!browserOrigin || browserOrigin === reqOrigin),
        );
        return res.json({
          ...result,
          chunkRelayUrl: "/api/submit/upload-chunk?envelope=1",
          chunkRelayToken: signChunkRelayToken(result.uploadUrl),
          ...(canDirectPut
            ? { preferDirectFirst: true }
            : { preferDirectFirst: false }),
        });
      }
      return res.json(result);
    }

    const upstreamOrigin = resolveUpstreamSubmitOrigin(req);
    if (!upstreamOrigin) {
      return res.status(503).json({
        ok: false,
        error:
          "Direct video upload is not available right now. Paste a video link instead.",
      });
    }

    try {
      const upstreamResp = await fetch(
        `${upstreamOrigin}/api/submit/upload-init`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: PRIMARY_SITE_ORIGIN,
          },
          body: JSON.stringify({
            contentType,
            fileName,
            sizeBytes,
            course,
            player,
          }),
          signal: AbortSignal.timeout(60_000),
        },
      );
      const upstreamJson = (await upstreamResp.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      if (
        !upstreamResp.ok ||
        upstreamJson.ok !== true ||
        typeof upstreamJson.uploadUrl !== "string"
      ) {
        return res.status(upstreamResp.ok ? 502 : upstreamResp.status).json({
          ok: false,
          error:
            typeof upstreamJson.error === "string"
              ? upstreamJson.error
              : "Could not start upload right now. Paste a video link instead.",
        });
      }
      if (
        upstreamJson.provider === "gdrive" &&
        isValidGoogleDriveUploadSessionUrl(upstreamJson.uploadUrl)
      ) {
        return res.json({
          ...upstreamJson,
          chunkRelayUrl: "/api/submit/upload-chunk?envelope=1",
          chunkRelayToken: signChunkRelayToken(upstreamJson.uploadUrl),
          // Upstream Drive session was initialized with PRIMARY_SITE_ORIGIN; force same-origin
          // chunk relay so preview/dev origins never hit CORS rejection on Drive's final 200 OK.
          preferDirectFirst: false,
        });
      }
      return res.json(upstreamJson);
    } catch {
      return res.status(502).json({
        ok: false,
        error:
          "Could not reach upload service right now. Paste a video link instead.",
      });
    }
  });

  const verifyUploadChunkPreParser: express.RequestHandler = (req, res, next) => {
    const relayToken =
      typeof req.headers["x-upload-relay-token"] === "string"
        ? req.headers["x-upload-relay-token"].trim()
        : "";
    const targetDriveUrl = relayToken
      ? verifyChunkRelayToken(relayToken)
      : null;
    if (!targetDriveUrl) {
      const badRl = uploadInvalidRelayIpLimiter.allow(getClientIp(req));
      if (!badRl.allowed) {
        res.setHeader("Retry-After", String(badRl.retryAfterSec));
        return res
          .status(429)
          .json({ ok: false, error: "Too many invalid upload requests." });
      }
      return res
        .status(403)
        .json({ ok: false, error: "Invalid or expired upload session." });
    }
    const sessionKey = crypto
      .createHash("sha256")
      .update(targetDriveUrl)
      .digest("hex")
      .slice(0, 24);
    const rl = uploadChunkRateLimiter.allow(sessionKey);
    if (!rl.allowed) {
      res.setHeader("Retry-After", String(rl.retryAfterSec));
      return res
        .status(429)
        .json({ ok: false, error: "Too many upload chunks. Wait a moment." });
    }
    const contentRange =
      typeof req.headers["content-range"] === "string"
        ? req.headers["content-range"].trim()
        : "";
    if (!/^bytes (?:\d+-\d+|\*)\/\d+$/i.test(contentRange)) {
      return res
        .status(400)
        .json({ ok: false, error: "Invalid Content-Range header." });
    }
    res.locals.targetDriveUrl = targetDriveUrl;
    res.locals.uploadContentRange = contentRange;
    return next();
  };

  app.put(
    "/api/submit/upload-chunk",
    verifyUploadChunkPreParser,
    uploadChunkRawParser,
    async (req, res) => {
      const targetDriveUrl = String(res.locals.targetDriveUrl || "");
      const contentRange = String(res.locals.uploadContentRange || "");
      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const contentType =
        typeof req.headers["content-type"] === "string"
          ? req.headers["content-type"].trim()
          : "";
      const forwardHeaders: Record<string, string> = {
        Origin: PRIMARY_SITE_ORIGIN,
        "Content-Range": contentRange,
        "Content-Length": String(rawBody.length),
      };
      if (
        rawBody.length > 0 &&
        /^(?:video\/[a-z0-9.+-]+|application\/octet-stream)$/i.test(contentType)
      ) {
        forwardHeaders["Content-Type"] = contentType;
      }
      const useJsonEnvelope =
        req.query?.envelope === "1" || req.query?.envelope === "true";
      try {
        const upstreamResp = await fetch(targetDriveUrl, {
          method: "PUT",
          headers: forwardHeaders,
          body:
            rawBody.length > 0
              ? new Uint8Array(
                  rawBody.buffer,
                  rawBody.byteOffset,
                  rawBody.byteLength,
                )
              : undefined,
          redirect: "manual",
          signal: AbortSignal.timeout(90_000),
        });
        const rangeHeader = upstreamResp.headers.get("range");
        const text = await upstreamResp.text();
        res.setHeader("Cache-Control", "no-store");
        if (useJsonEnvelope) {
          let fileId: string | undefined;
          if (upstreamResp.status === 200 || upstreamResp.status === 201) {
            try {
              const parsed = JSON.parse(text) as { id?: unknown };
              if (typeof parsed?.id === "string" && parsed.id.trim()) {
                fileId = parsed.id.trim();
              }
            } catch {
              // handled by client
            }
          }
          return res.status(200).json({
            ok:
              upstreamResp.status === 200 ||
              upstreamResp.status === 201 ||
              upstreamResp.status === 308,
            driveStatus: upstreamResp.status,
            rangeHeader: rangeHeader || null,
            ...(fileId ? { fileId } : {}),
            ...((upstreamResp.status === 200 || upstreamResp.status === 201) &&
            !fileId &&
            text
              ? { body: text.slice(0, 1000) }
              : {}),
          });
        }
        if (rangeHeader) {
          res.setHeader("Range", rangeHeader);
        }
        const respContentType = upstreamResp.headers.get("content-type") || "";
        res.setHeader(
          "Content-Type",
          /\bjson\b/i.test(respContentType)
            ? "application/json; charset=utf-8"
            : "text/plain; charset=utf-8",
        );
        return res.status(upstreamResp.status).send(text);
      } catch (err) {
        console.error("[upload-chunk] Drive relay fetch failed:", err);
        return res
          .status(502)
          .json({ ok: false, error: "Chunk relay interrupted." });
      }
    },
  );

  app.post(
    "/api/submit/upload-complete",
    submitJsonParser,
    async (req, res) => {
      const rl = uploadCompleteRateLimiter.allow(getClientIp(req));
      if (!rl.allowed) {
        res.setHeader("Retry-After", String(rl.retryAfterSec));
        return res
          .status(429)
          .json({ ok: false, error: "Rate limit exceeded." });
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const fileId = typeof body.fileId === "string" ? body.fileId : "";
      const uploadToken =
        typeof body.uploadToken === "string" ? body.uploadToken : "";

      if (getDirectUploadCapabilities().provider === "gdrive") {
        const result = await finalizeGoogleDriveUpload({ fileId, uploadToken });
        if (result.ok === false) {
          return res
            .status(result.status)
            .json({ ok: false, error: result.error });
        }
        return res.json(result);
      }

      const upstreamOrigin = resolveUpstreamSubmitOrigin(req);
      if (!upstreamOrigin) {
        return res
          .status(503)
          .json({ ok: false, error: "Google Drive upload is not configured." });
      }
      try {
        const upstreamResp = await fetch(
          `${upstreamOrigin}/api/submit/upload-complete`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Origin: PRIMARY_SITE_ORIGIN,
            },
            body: JSON.stringify({ fileId, uploadToken }),
            signal: AbortSignal.timeout(45_000),
          },
        );
        const upstreamJson = await parseUpstreamRelayPayload(
          upstreamResp,
          "Upload server is waking up. Tap Retry below in a moment.",
        );
        return res.status(upstreamResp.status).json(upstreamJson);
      } catch {
        return res.status(502).json({
          ok: false,
          error: "Connection hiccup while finishing upload. Tap Retry below.",
        });
      }
    },
  );

  const verifyYouTubeReachable = async (
    youtubeId: string,
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!/^[a-zA-Z0-9_-]{11}$/.test(youtubeId)) {
      return { ok: false, error: "Invalid YouTube video ID." };
    }
    try {
      const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
        `https://www.youtube.com/watch?v=${youtubeId}`,
      )}&format=json`;
      const resp = await fetch(oembedUrl, {
        method: "GET",
        signal: AbortSignal.timeout(4500),
      });
      if (resp.status === 401 || resp.status === 403 || resp.status === 404) {
        return {
          ok: false,
          error:
            "This YouTube video is private, deleted, or unavailable. Set it to Public or Unlisted and try again.",
        };
      }
      return { ok: true };
    } catch {
      return { ok: true };
    }
  };

  const forwardToAppsScript = async (
    payload: Record<string, unknown>,
  ): Promise<
    | { ok: true; data: Record<string, unknown> }
    | { ok: false; status: number; code?: string; error: string }
  > => {
    const webhookUrl = String(process.env.APPS_SCRIPT_WEBHOOK_URL || "").trim();
    if (!webhookUrl) {
      return {
        ok: false,
        status: 503,
        code: "WEBHOOK_NOT_CONFIGURED",
        error:
          "In-app submissions are temporarily paused. Copy your clip details and post directly in Apex Skool.",
      };
    }
    if (!isAllowedAppsScriptWebhookUrl(webhookUrl)) {
      console.error("Invalid APPS_SCRIPT_WEBHOOK_URL host configured.");
      return {
        ok: false,
        status: 500,
        error:
          "Submission service is temporarily unavailable. Please try again shortly.",
      };
    }

    const secret = String(process.env.APPS_SCRIPT_SECRET || "").trim();
    try {
      const resp = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ ...payload, secret }),
        redirect: "follow",
        signal: AbortSignal.timeout(22000),
      });
      const text = await resp.text();
      let parsed: Record<string, unknown> | null = null;
      try {
        const rawParsed = JSON.parse(text);
        if (
          rawParsed &&
          typeof rawParsed === "object" &&
          !Array.isArray(rawParsed)
        ) {
          parsed = rawParsed as Record<string, unknown>;
        }
      } catch {
        parsed = null;
      }

      if (!parsed) {
        console.error(
          "Apps Script returned non-JSON response:",
          resp.status,
          text.slice(0, 240),
        );
        return {
          ok: false,
          status: 502,
          error:
            "Couldn't save right now. Try again in a moment or share it in Apex Skool.",
        };
      }
      if (!resp.ok || parsed.status !== "ok") {
        const msg =
          typeof parsed.message === "string" && parsed.message.trim()
            ? parsed.message.trim().slice(0, 180)
            : "Could not save your submission right now. Try again shortly.";
        return {
          ok: false,
          status: resp.ok && parsed.status === "error" ? 400 : 502,
          error: msg,
        };
      }
      return { ok: true, data: parsed };
    } catch (err) {
      console.error("Apps Script Relay Error:", err);
      return {
        ok: false,
        status: 504,
        error:
          "Timed out while saving your submission. Try again or share it in Apex Skool.",
      };
    }
  };

  app.post("/api/resolve-map-link", submitJsonParser, async (req, res) => {
    const rl = mapResolveRateLimiter.allow(getClientIp(req));
    if (!rl.allowed) {
      res.setHeader("Retry-After", String(rl.retryAfterSec));
      return res
        .status(429)
        .json({ ok: false, error: "Too many map link checks. Wait a moment." });
    }

    const rawUrl = typeof req.body?.url === "string" ? req.body.url.trim() : "";
    if (!rawUrl || rawUrl.length > 1000) {
      return res
        .status(400)
        .json({ ok: false, error: "Paste a Google Maps link or coordinates." });
    }

    const immediate = extractCoordsFromMapsUrl(rawUrl);
    if (immediate) {
      return res.json({ ok: true, ...immediate });
    }

    if (!isAllowedGoogleMapsUrl(rawUrl)) {
      return res.status(400).json({
        ok: false,
        error:
          "Only Google Maps links (maps.app.goo.gl or google.com/maps) are supported.",
      });
    }

    try {
      let currentUrl = rawUrl;
      for (let hop = 0; hop < 4; hop++) {
        if (!isAllowedGoogleMapsUrl(currentUrl)) {
          return res
            .status(400)
            .json({ ok: false, error: "Redirect left Google Maps." });
        }
        const parsedHop = new URL(currentUrl);
        if (isPrivateOrLoopbackHost(parsedHop.hostname)) {
          return res
            .status(400)
            .json({ ok: false, error: "Invalid Google Maps host." });
        }
        const resp = await fetch(currentUrl, {
          method: "GET",
          redirect: "manual",
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          },
          signal: AbortSignal.timeout(6000),
        });
        const loc = resp.headers.get("location");
        if (!loc) break;
        const resolvedNext = new URL(loc, currentUrl).toString();
        const found = extractCoordsFromMapsUrl(resolvedNext);
        if (found) {
          return res.json({ ok: true, ...found });
        }
        currentUrl = resolvedNext;
      }
      return res.status(422).json({
        ok: false,
        error:
          "Could not read exact coordinates from that Maps link. Drop a pin or use GPS instead.",
      });
    } catch {
      return res.status(502).json({
        ok: false,
        error:
          "Could not expand that Google Maps link right now. Paste coordinates or tap Use GPS.",
      });
    }
  });

  // Timed Run submission -> LIVE FEED (pending "⏳ 14.20" in Col E & "⏳" in Col V)
  app.post("/api/submit/run", submitJsonParser, async (req, res) => {
    const clientIp = getClientIp(req);
    const ipRl = submitIpRateLimiter.allow(clientIp);
    if (!ipRl.allowed) {
      res.setHeader("Retry-After", String(ipRl.retryAfterSec));
      return res.status(429).json({
        ok: false,
        error:
          "Too many submissions from this connection. Please wait a few minutes.",
      });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    if (typeof body.website === "string" && body.website.trim().length > 0) {
      return res.json({ ok: true, runId: createSubmissionId("run") });
    }

    const rawCourse = sanitizeSheetCell(
      body.course || body.courseName,
      100,
    ).toUpperCase();
    const rawPlayer = sanitizeSheetCell(body.player, 80);
    const rawDivision = String(body.division || "").trim().toUpperCase();
    if (rawDivision !== "M" && rawDivision !== "F") {
      return res
        .status(400)
        .json({ ok: false, error: "Select M or F division." });
    }
    const division: "M" | "F" = rawDivision;
    if (!rawCourse || rawCourse.length < 2) {
      return res.status(400).json({ ok: false, error: "Select a course." });
    }
    if (!rawPlayer || rawPlayer.length < 2) {
      return res
        .status(400)
        .json({ ok: false, error: "Enter the player's name." });
    }

    const timeCheck = parseAndValidateRunTime(
      body.runTimeSec as string | number | null | undefined,
    );
    if (timeCheck.ok === false) {
      return res.status(400).json({ ok: false, error: timeCheck.error });
    }

    const actorKey = `${clientIp}:${rawPlayer.toLowerCase()}`;
    const actorRl = submitActorRateLimiter.allow(actorKey);
    if (!actorRl.allowed) {
      res.setHeader("Retry-After", String(actorRl.retryAfterSec));
      return res.status(429).json({
        ok: false,
        error:
          "You submitted several runs recently. Wait a couple minutes before sending more.",
      });
    }

    const rawVideo = typeof body.videoUrl === "string" ? body.videoUrl : "";
    const startSec =
      typeof body.startSeconds === "number" &&
      Number.isFinite(body.startSeconds)
        ? Math.max(0, Math.floor(body.startSeconds))
        : undefined;
    const videoCheck = validateAndNormalizeVideoUrl(
      rawVideo,
      startSec,
      getConfiguredUploadPublicOrigin(),
    );
    if (videoCheck.ok === false) {
      return res.status(400).json({ ok: false, error: videoCheck.error });
    }

    if (videoCheck.youtubeId) {
      const ytReachable = await verifyYouTubeReachable(videoCheck.youtubeId);
      if (!ytReachable.ok) {
        return res.status(400).json({ ok: false, error: ytReachable.error });
      }
    }

    const finalVideoUrl = videoCheck.needsCanonicalExpand
      ? await tryCanonicalizeSocialVideoUrl(videoCheck.normalizedUrl)
      : videoCheck.normalizedUrl;

    const rawDate = typeof body.date === "string" ? body.date.trim() : "";
    const isoDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
      ? rawDate
      : formatLocalIsoDate();
    const countryInput = sanitizeSheetCell(body.country, 60);
    const fixedCountry = countryInput
      ? fixCountryEntity(countryInput, "")
      : { name: "", flag: "" };
    const providedRunId =
      typeof body.runId === "string" &&
      /^RUN-[A-Z0-9]{6}$/.test(body.runId.trim())
        ? body.runId.trim()
        : createSubmissionId("run");

    const uploadToken =
      typeof body.uploadToken === "string" ? body.uploadToken.trim() : "";
    const driveFileId =
      videoCheck.platform === "gdrive"
        ? extractGoogleDriveFileId(finalVideoUrl)
        : null;
    if (driveFileId && uploadToken) {
      void renameGoogleDriveUploadedFile({
        fileId: driveFileId,
        uploadToken,
        course: rawCourse,
        player: rawPlayer,
      });
    }

    const webhookPayload = {
      submissionType: "run",
      runId: providedRunId,
      date: isoDate,
      course: rawCourse,
      courseName: rawCourse,
      player: rawPlayer,
      runTimeSec: timeCheck.seconds,
      division,
      event: resolveEventYear(isoDate),
      videoUrl: finalVideoUrl,
      filmer: sanitizeSheetCell(body.filmer, 80),
      camera: sanitizeSheetCell(body.camera, 60),
      shoes: sanitizeSheetCell(body.shoes, 60),
      country: fixedCountry.name || countryInput,
      flag:
        fixedCountry.flag && fixedCountry.flag !== "🏳️"
          ? fixedCountry.flag
          : "",
    };

    if (!String(process.env.APPS_SCRIPT_WEBHOOK_URL || "").trim()) {
      const upstreamOrigin = resolveUpstreamSubmitOrigin(req);
      if (upstreamOrigin) {
        try {
          const upstreamResp = await fetch(`${upstreamOrigin}/api/submit/run`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Origin: PRIMARY_SITE_ORIGIN,
            },
            body: JSON.stringify({
              runId: providedRunId,
              course: rawCourse,
              courseName: rawCourse,
              player: rawPlayer,
              runTimeSec: timeCheck.seconds,
              division,
              date: isoDate,
              videoUrl: finalVideoUrl,
              filmer: webhookPayload.filmer,
              camera: webhookPayload.camera,
              shoes: webhookPayload.shoes,
              country: webhookPayload.country,
              ...(uploadToken
                ? { uploadToken: uploadToken.slice(0, 512) }
                : {}),
            }),
            signal: AbortSignal.timeout(55_000),
          });
          const upstreamJson = await parseUpstreamRelayPayload(
            upstreamResp,
            "Submission server is waking up. Tap Submit again in a few seconds.",
          );
          return res.status(upstreamResp.status).json(upstreamJson);
        } catch {
          return res.status(502).json({
            ok: false,
            error:
              "Could not reach submission service right now. Try again in a moment.",
          });
        }
      }
    }

    const relay = await forwardToAppsScript(webhookPayload);
    if (relay.ok === false) {
      return res.status(relay.status).json({
        ok: false,
        code: relay.code,
        error: relay.error,
      });
    }

    // Trigger background snapshot refresh so submissionStatuses picks up the new pending RUN-* row
    void getSnapshotBundle({ forceRefresh: true }).catch(() => {});

    return res.json({
      ok: true,
      runId: providedRunId,
      courseName: rawCourse,
      runTimeSec: timeCheck.seconds,
      normalizedVideoUrl: finalVideoUrl,
      notice: videoCheck.notice,
    });
  });

  // New Course submission -> COURSE STATS (pending row preserving R..AC formulas)
  // + optional Official 1st Run row in LIVE FEED (skipped when courseRunMode === "demo")
  app.post("/api/submit/course", submitJsonParser, async (req, res) => {
    const clientIp = getClientIp(req);
    const ipRl = submitIpRateLimiter.allow(clientIp);
    if (!ipRl.allowed) {
      res.setHeader("Retry-After", String(ipRl.retryAfterSec));
      return res.status(429).json({
        ok: false,
        error:
          "Too many submissions from this connection. Please wait a few minutes.",
      });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    if (typeof body.website === "string" && body.website.trim().length > 0) {
      return res.json({
        ok: true,
        runId: createSubmissionId("course"),
        courseName: "PENDING COURSE",
      });
    }

    const courseRunMode: "official" | "demo" =
      String(body.courseRunMode || "official").trim().toLowerCase() === "demo"
        ? "demo"
        : "official";

    const rawCourseName = sanitizeSheetCell(body.courseName || body.course, 100)
      .replace(/\s*\(PENDING\)\s*$/i, "")
      .trim()
      .toUpperCase();
    if (!rawCourseName || rawCourseName.length < 2) {
      return res
        .status(400)
        .json({ ok: false, error: "Enter a name for this course." });
    }

    const coords = parseAndFormatCoordinates(
      typeof body.coordinates === "string" ? body.coordinates : "",
    );
    if (!coords) {
      return res
        .status(400)
        .json({ ok: false, error: "Drop an exact GPS pin for the start block." });
    }

    const city = sanitizeSheetCell(body.city, 60);
    const stateProv = sanitizeSheetCell(body.stateProv, 60);
    const countryInput = sanitizeSheetCell(body.country, 60);
    if (!city || !countryInput) {
      return res
        .status(400)
        .json({ ok: false, error: "City and Country are required." });
    }

    const leadSetters = sanitizeSheetCell(body.leadSetters, 120);
    if (!leadSetters) {
      return res
        .status(400)
        .json({ ok: false, error: "Enter at least one Lead Setter." });
    }

    const firstRunner = sanitizeSheetCell(
      body.firstRunner || body.player || leadSetters,
      80,
    );
    if (
      courseRunMode === "official" &&
      (!firstRunner || firstRunner.length < 2)
    ) {
      return res.status(400).json({
        ok: false,
        error: "Enter the player who ran the official 1st run.",
      });
    }

    let validatedTimeSec: number | undefined;
    const hasTimeInput =
      body.runTimeSec !== undefined &&
      body.runTimeSec !== null &&
      String(body.runTimeSec).trim() !== "";
    if (courseRunMode === "official" || hasTimeInput) {
      const timeCheck = parseAndValidateRunTime(
        body.runTimeSec as string | number | null | undefined,
      );
      if (timeCheck.ok === false) {
        return res.status(400).json({ ok: false, error: timeCheck.error });
      }
      validatedTimeSec = timeCheck.seconds;
    }

    const actorKey = `${clientIp}:${(firstRunner || leadSetters).toLowerCase()}`;
    const actorRl = submitActorRateLimiter.allow(actorKey);
    if (!actorRl.allowed) {
      res.setHeader("Retry-After", String(actorRl.retryAfterSec));
      return res.status(429).json({
        ok: false,
        error: "You submitted several entries recently. Wait a couple minutes.",
      });
    }

    const rawVideo = typeof body.videoUrl === "string" ? body.videoUrl : "";
    const startSec =
      typeof body.startSeconds === "number" &&
      Number.isFinite(body.startSeconds)
        ? Math.max(0, Math.floor(body.startSeconds))
        : undefined;
    const videoCheck = validateAndNormalizeVideoUrl(
      rawVideo,
      startSec,
      getConfiguredUploadPublicOrigin(),
    );
    if (videoCheck.ok === false) {
      return res.status(400).json({ ok: false, error: videoCheck.error });
    }
    if (videoCheck.youtubeId) {
      const ytReachable = await verifyYouTubeReachable(videoCheck.youtubeId);
      if (!ytReachable.ok) {
        return res.status(400).json({ ok: false, error: ytReachable.error });
      }
    }

    const finalVideoUrl = videoCheck.needsCanonicalExpand
      ? await tryCanonicalizeSocialVideoUrl(videoCheck.normalizedUrl)
      : videoCheck.normalizedUrl;

    const rawDivision = String(body.division || "").trim().toUpperCase();
    if (courseRunMode === "official" && rawDivision !== "M" && rawDivision !== "F") {
      return res
        .status(400)
        .json({ ok: false, error: "Select M or F division for the featured player." });
    }
    const division: "M" | "F" | "" =
      rawDivision === "M" || rawDivision === "F" ? rawDivision : "";
    const rawDate = typeof body.date === "string" ? body.date.trim() : "";
    const isoDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
      ? rawDate
      : formatLocalIsoDate();
    const fixedCountry = fixCountryEntity(countryInput, "");
    const countryName = fixedCountry.name || countryInput;
    const flag =
      fixedCountry.flag && fixedCountry.flag !== "🏳️" ? fixedCountry.flag : "";
    const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${coords.lat.toFixed(6)},${coords.lng.toFixed(6)}`;
    const providedRunId =
      typeof body.runId === "string" &&
      /^CRS-[A-Z0-9]{6}$/.test(body.runId.trim())
        ? body.runId.trim()
        : createSubmissionId("course");

    const uploadToken =
      typeof body.uploadToken === "string" ? body.uploadToken.trim() : "";
    const driveFileId =
      videoCheck.platform === "gdrive"
        ? extractGoogleDriveFileId(finalVideoUrl)
        : null;
    if (driveFileId && uploadToken) {
      void renameGoogleDriveUploadedFile({
        fileId: driveFileId,
        uploadToken,
        course: rawCourseName,
        player: firstRunner || leadSetters,
      });
    }

    const startType =
      String(body.startType || "open").trim().toLowerCase() === "closed"
        ? "closed"
        : "open";

    const webhookPayload = {
      submissionType: "new_course",
      courseRunMode,
      runId: providedRunId,
      courseName: rawCourseName,
      date: isoDate,
      player: firstRunner,
      runTimeSec: validatedTimeSec,
      division,
      event: resolveEventYear(isoDate),
      videoUrl: finalVideoUrl,
      filmer: sanitizeSheetCell(body.filmer, 80),
      camera: sanitizeSheetCell(body.camera, 60),
      shoes: sanitizeSheetCell(body.shoes, 60),
      city,
      state: stateProv,
      country: countryName,
      flag,
      coordinates: coords.formatted,
      googleMapsUrl,
      rating: String(getCourseRating(sanitizeSheetCell(body.rating, 16)) || 50),
      type: sanitizeSheetCell(body.courseType || body.type, 40) || "Street",
      startType,
      lengthM: sanitizeSheetCell(body.lengthM, 16),
      elevationM: sanitizeSheetCell(body.elevationM, 16),
      textures: sanitizeSheetCell(body.textures, 160),
      interfaces: sanitizeSheetCell(body.interfaces, 160),
      shape: sanitizeSheetCell(body.shape, 40),
      leadSetters,
      assistantSetters: sanitizeSheetCell(body.assistantSetters, 120),
    };

    if (!String(process.env.APPS_SCRIPT_WEBHOOK_URL || "").trim()) {
      const upstreamOrigin = resolveUpstreamSubmitOrigin(req);
      if (upstreamOrigin) {
        try {
          const upstreamResp = await fetch(
            `${upstreamOrigin}/api/submit/course`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Origin: PRIMARY_SITE_ORIGIN,
              },
              body: JSON.stringify({
                runId: providedRunId,
                courseRunMode,
                courseName: rawCourseName,
                date: isoDate,
                firstRunner,
                player: firstRunner,
                ...(validatedTimeSec !== undefined
                  ? { runTimeSec: validatedTimeSec }
                  : {}),
                division,
                videoUrl: finalVideoUrl,
                filmer: webhookPayload.filmer,
                camera: webhookPayload.camera,
                shoes: webhookPayload.shoes,
                city,
                stateProv,
                country: countryName,
                coordinates: coords.formatted,
                rating: webhookPayload.rating,
                courseType: webhookPayload.type,
                startType,
                lengthM: webhookPayload.lengthM,
                elevationM: webhookPayload.elevationM,
                textures: webhookPayload.textures,
                interfaces: webhookPayload.interfaces,
                shape: webhookPayload.shape,
                leadSetters,
                assistantSetters: webhookPayload.assistantSetters,
                ...(uploadToken
                  ? { uploadToken: uploadToken.slice(0, 512) }
                  : {}),
              }),
              signal: AbortSignal.timeout(55_000),
            },
          );
          const upstreamJson = await parseUpstreamRelayPayload(
            upstreamResp,
            "Submission server is waking up. Tap Submit again in a few seconds.",
          );
          return res.status(upstreamResp.status).json(upstreamJson);
        } catch {
          return res.status(502).json({
            ok: false,
            error:
              "Could not reach submission service right now. Try again in a moment.",
          });
        }
      }
    }

    const relay = await forwardToAppsScript(webhookPayload);
    if (relay.ok === false) {
      return res.status(relay.status).json({
        ok: false,
        code: relay.code,
        error: relay.error,
      });
    }

    void getSnapshotBundle({ forceRefresh: true }).catch(() => {});

    return res.json({
      ok: true,
      runId: providedRunId,
      courseName: rawCourseName,
      courseRunMode,
      runTimeSec: validatedTimeSec ?? null,
      normalizedVideoUrl: finalVideoUrl,
      notice: videoCheck.notice,
    });
  });
}
