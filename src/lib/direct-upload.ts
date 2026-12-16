import crypto from "crypto";

export const MAX_VIDEO_UPLOAD_BYTES = 250 * 1024 * 1024; // 250 MB

const ALLOWED_VIDEO_MIMES: Record<string, string> = {
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "video/3gpp": "3gp",
  "video/3gpp2": "3g2",
  "video/x-m4v": "m4v",
};

const EXT_TO_VIDEO_MIME: Record<string, { mime: string; ext: string }> = {
  mp4: { mime: "video/mp4", ext: "mp4" },
  mov: { mime: "video/quicktime", ext: "mov" },
  m4v: { mime: "video/x-m4v", ext: "m4v" },
  webm: { mime: "video/webm", ext: "webm" },
  "3gp": { mime: "video/3gpp", ext: "3gp" },
  "3g2": { mime: "video/3gpp2", ext: "3g2" },
};

export function resolveVideoMimeAndExt(
  contentType: string,
  fileName?: string,
): { mime: string; ext: string } | null {
  const normalizedMime = String(contentType || "")
    .split(";")[0]
    .trim()
    .toLowerCase();

  const directExt = ALLOWED_VIDEO_MIMES[normalizedMime];
  if (directExt) {
    return { mime: normalizedMime, ext: directExt };
  }

  if (
    (!normalizedMime || normalizedMime === "application/octet-stream") &&
    typeof fileName === "string"
  ) {
    const extMatch = fileName.trim().toLowerCase().match(/\.([a-z0-9]{2,5})$/);
    if (extMatch?.[1] && EXT_TO_VIDEO_MIME[extMatch[1]]) {
      return EXT_TO_VIDEO_MIME[extMatch[1]];
    }
  }

  return null;
}

export interface DirectUploadCapabilities {
  directUpload: boolean;
  provider: "r2" | "gdrive" | null;
  publicOrigin: string | null;
  maxBytes: number;
  maxMb: number;
}

const EPHEMERAL_UPLOAD_SIGNING_KEY = crypto.randomBytes(32).toString("hex");

function getUploadSigningSecret(): string {
  return (
    String(process.env.APPS_SCRIPT_SECRET || "").trim() ||
    String(process.env.R2_SECRET_ACCESS_KEY || "").trim() ||
    String(process.env.GDRIVE_CLIENT_SECRET || "").trim() ||
    EPHEMERAL_UPLOAD_SIGNING_KEY
  );
}

function getR2Config() {
  const accountId = String(process.env.R2_ACCOUNT_ID || "").trim();
  const accessKeyId = String(process.env.R2_ACCESS_KEY_ID || "").trim();
  const secretAccessKey = String(process.env.R2_SECRET_ACCESS_KEY || "").trim();
  const bucket = String(process.env.R2_BUCKET || "").trim();
  const publicUrl = String(process.env.R2_PUBLIC_URL || "").trim().replace(/\/+$/, "");
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicUrl) {
    return null;
  }
  return { accountId, accessKeyId, secretAccessKey, bucket, publicUrl };
}

// Public APEX SPEED RUN Google Drive video upload folder (matches CONFIG.LINKS.DRIVE_UPLOAD)
const DEFAULT_ASR_DRIVE_FOLDER_ID = "1EPR8ZK09w8PtZ9XrC7N7lW7P8nPJ-anN";
let loggedDefaultDriveFolderNotice = false;

function getGoogleDriveConfig() {
  const clientId = String(process.env.GDRIVE_CLIENT_ID || "").trim();
  const clientSecret = String(process.env.GDRIVE_CLIENT_SECRET || "").trim();
  const refreshToken = String(process.env.GDRIVE_REFRESH_TOKEN || "").trim();
  if (!clientId || !clientSecret || !refreshToken) {
    return null;
  }
  const explicitFolderId = String(process.env.GDRIVE_UPLOAD_FOLDER_ID || "").trim();
  if (!explicitFolderId && !loggedDefaultDriveFolderNotice) {
    loggedDefaultDriveFolderNotice = true;
    console.info(
      "[direct-upload] GDRIVE_UPLOAD_FOLDER_ID not set; using built-in APEX SPEED RUN Drive folder default.",
    );
  }
  const folderId = explicitFolderId || DEFAULT_ASR_DRIVE_FOLDER_ID;
  return { clientId, clientSecret, refreshToken, folderId };
}

export function getConfiguredUploadPublicOrigin(): string | null {
  const r2 = getR2Config();
  if (!r2?.publicUrl) return null;
  try {
    const parsed = new URL(r2.publicUrl);
    if (parsed.protocol !== "https:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function getDirectUploadCapabilities(): DirectUploadCapabilities {
  const maxMb = Math.round(MAX_VIDEO_UPLOAD_BYTES / (1024 * 1024));
  // Prefer Google Drive when configured (auto-transcodes iPhone HEVC .mov for universal playback)
  if (getGoogleDriveConfig()) {
    return {
      directUpload: true,
      provider: "gdrive",
      publicOrigin: null,
      maxBytes: MAX_VIDEO_UPLOAD_BYTES,
      maxMb,
    };
  }
  if (getR2Config()) {
    return {
      directUpload: true,
      provider: "r2",
      publicOrigin: getConfiguredUploadPublicOrigin(),
      maxBytes: MAX_VIDEO_UPLOAD_BYTES,
      maxMb,
    };
  }
  return {
    directUpload: false,
    provider: null,
    publicOrigin: null,
    maxBytes: MAX_VIDEO_UPLOAD_BYTES,
    maxMb,
  };
}

export function sanitizeUploadSlug(input: string, fallback: string): string {
  const cleaned = String(input || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  return cleaned || fallback;
}

function sha256Hex(data: string): string {
  return crypto.createHash("sha256").update(data, "utf8").digest("hex");
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data, "utf8").digest();
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * Pure Node crypto AWS Signature V4 presigned PUT URL for Cloudflare R2.
 */
export function createR2PresignedPutUrl(params: {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  objectKey: string;
  contentType: string;
  expiresSec?: number;
  now?: Date;
}): string {
  const expiresSec = Math.max(60, Math.min(900, params.expiresSec ?? 600));
  const now = params.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const region = "auto";
  const service = "s3";
  const host = `${params.accountId}.r2.cloudflarestorage.com`;
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const canonicalUri = `/${encodeRfc3986(params.bucket)}/${params.objectKey
    .split("/")
    .map(encodeRfc3986)
    .join("/")}`;

  const queryParams: Array<[string, string]> = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${params.accessKeyId}/${credentialScope}`],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(expiresSec)],
    ["X-Amz-SignedHeaders", "content-type;host"],
  ];
  queryParams.sort((a, b) => a[0].localeCompare(b[0]));

  const canonicalQuery = queryParams
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join("&");

  const canonicalHeaders = `content-type:${params.contentType}\nhost:${host}\n`;
  const signedHeaders = "content-type;host";

  const canonicalRequest = [
    "PUT",
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");

  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = hmacSha256(kSigning, stringToSign).toString("hex");

  return `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

export function issueDriveUploadToken(uploadSessionId: string): string {
  const exp = Date.now() + 6 * 60 * 60_000;
  const payload = `${uploadSessionId}.${exp}`;
  const sig = crypto
    .createHmac("sha256", getUploadSigningSecret())
    .update(payload)
    .digest("hex");
  return `${payload}.${sig}`;
}

export function parseAndVerifyDriveUploadToken(
  token: string,
): { sessionId: string } | null {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  const [sid, expStr, sig] = parts;
  const exp = Number(expStr);
  if (!sid || !/^[a-zA-Z0-9_-]{4,64}$/.test(sid) || !Number.isFinite(exp) || Date.now() > exp) {
    return null;
  }
  const expected = crypto
    .createHmac("sha256", getUploadSigningSecret())
    .update(`${sid}.${expStr}`)
    .digest("hex");
  const h1 = crypto.createHash("sha256").update(sig).digest();
  const h2 = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(h1, h2) ? { sessionId: sid } : null;
}

export function verifyDriveUploadToken(token: string): boolean {
  return parseAndVerifyDriveUploadToken(token) !== null;
}

interface CachedDriveToken {
  cacheKey: string;
  token: string;
  expiresAt: number;
}

let cachedDriveToken: CachedDriveToken | null = null;
let driveTokenInFlight: Promise<string> | null = null;

function invalidateGoogleDriveAccessToken(): void {
  cachedDriveToken = null;
}

async function fetchGoogleDriveAccessToken(
  cfg: {
    clientId: string;
    clientSecret: string;
    refreshToken: string;
  },
  forceRefresh = false,
): Promise<string> {
  const cacheKey = sha256Hex(`${cfg.clientId}:${cfg.refreshToken}`);
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedDriveToken &&
    cachedDriveToken.cacheKey === cacheKey &&
    cachedDriveToken.expiresAt > now + 30_000
  ) {
    return cachedDriveToken.token;
  }
  if (!forceRefresh && driveTokenInFlight) {
    return driveTokenInFlight;
  }

  const run = (async () => {
    const body = new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      refresh_token: cfg.refreshToken,
      grant_type: "refresh_token",
    });

    const resp = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(10000),
    });

    if (!resp.ok) {
      throw new Error(`Google OAuth token exchange failed (${resp.status})`);
    }
    const json = (await resp.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) {
      throw new Error("Google OAuth response missing access_token");
    }

    cachedDriveToken = {
      cacheKey,
      token: json.access_token,
      expiresAt: Date.now() + Math.max(60, (json.expires_in ?? 3600) - 60) * 1000,
    };
    return json.access_token;
  })().finally(() => {
    driveTokenInFlight = null;
  });

  driveTokenInFlight = run;
  return run;
}

export interface UploadInitSuccess {
  ok: true;
  provider: "r2" | "gdrive";
  uploadUrl: string;
  publicUrl?: string;
  uploadToken?: string;
  relayToken?: string;
  contentType: string;
  method: "PUT";
}

export interface UploadInitFailure {
  ok: false;
  status: number;
  error: string;
}

export async function initiateDirectVideoUpload(params: {
  contentType: string;
  fileName?: string;
  sizeBytes: number;
  course?: string;
  player?: string;
  requestOrigin?: string;
}): Promise<UploadInitSuccess | UploadInitFailure> {
  const resolved = resolveVideoMimeAndExt(params.contentType, params.fileName);
  if (!resolved) {
    return {
      ok: false,
      status: 400,
      error: "Choose a standard phone video (.mp4, .mov, .m4v, or .webm).",
    };
  }
  const { mime: normalizedMime, ext } = resolved;

  const size = Number(params.sizeBytes);
  if (!Number.isFinite(size) || size <= 0) {
    return {
      ok: false,
      status: 400,
      error: "Selected video file looks empty. Choose another clip.",
    };
  }
  if (size > MAX_VIDEO_UPLOAD_BYTES) {
    const maxMb = Math.round(MAX_VIDEO_UPLOAD_BYTES / (1024 * 1024));
    return {
      ok: false,
      status: 413,
      error: `Video is over ${maxMb} MB. Trim the clip to your run or paste a YouTube link.`,
    };
  }

  const courseSlug = sanitizeUploadSlug(params.course || "", "run");
  const playerSlug = sanitizeUploadSlug(params.player || "", "player");
  const randomId = crypto.randomBytes(5).toString("hex");
  const now = new Date();
  const yyyymm = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const fileName = `${courseSlug}_${playerSlug}_${randomId}.${ext}`;

  const gd = getGoogleDriveConfig();
  if (gd) {
    try {
      const makeInitRequest = (token: string) => {
        const initHeaders: Record<string, string> = {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Type": normalizedMime,
          "X-Upload-Content-Length": String(Math.floor(size)),
        };
        if (params.requestOrigin) {
          initHeaders.Origin = params.requestOrigin;
        }
        return fetch(
          "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id",
          {
            method: "POST",
            headers: initHeaders,
            body: JSON.stringify({
              name: fileName,
              parents: [gd.folderId],
              mimeType: normalizedMime,
            }),
            signal: AbortSignal.timeout(10000),
          },
        );
      };

      let accessToken = await fetchGoogleDriveAccessToken(gd);
      let initResp = await makeInitRequest(accessToken);
      if (initResp.status === 401) {
        invalidateGoogleDriveAccessToken();
        accessToken = await fetchGoogleDriveAccessToken(gd, true);
        initResp = await makeInitRequest(accessToken);
      }

      const sessionUri = initResp.headers.get("location");
      if (!initResp.ok || !sessionUri) {
        const errBody = await initResp.text().catch(() => "");
        console.error(
          "Google Drive upload init rejected:",
          initResp.status,
          errBody.slice(0, 400),
        );
        return {
          ok: false,
          status: 502,
          error: "Could not start video upload right now. Try again or paste a link.",
        };
      }

      const uploadToken = issueDriveUploadToken(randomId);
      return {
        ok: true,
        provider: "gdrive",
        uploadUrl: sessionUri,
        uploadToken,
        contentType: normalizedMime,
        method: "PUT",
      };
    } catch (err) {
      console.error("Google Drive upload init error:", err);
      return {
        ok: false,
        status: 502,
        error: "Could not start video upload right now. Try again or paste a link.",
      };
    }
  }

  const r2 = getR2Config();
  if (r2) {
    const objectKey = `submissions/${yyyymm}/${fileName}`;
    const uploadUrl = createR2PresignedPutUrl({
      accountId: r2.accountId,
      accessKeyId: r2.accessKeyId,
      secretAccessKey: r2.secretAccessKey,
      bucket: r2.bucket,
      objectKey,
      contentType: normalizedMime,
      expiresSec: 600,
      now,
    });
    return {
      ok: true,
      provider: "r2",
      uploadUrl,
      publicUrl: `${r2.publicUrl}/${objectKey}`,
      contentType: normalizedMime,
      method: "PUT",
    };
  }

  return {
    ok: false,
    status: 503,
    error: "Direct video upload is not available yet. Paste a video link instead.",
  };
}

export async function finalizeGoogleDriveUpload(params: {
  fileId: string;
  uploadToken: string;
}): Promise<{ ok: true; publicUrl: string } | { ok: false; status: number; error: string }> {
  const gd = getGoogleDriveConfig();
  if (!gd) {
    return { ok: false, status: 503, error: "Google Drive upload is not configured." };
  }
  const verifiedToken = parseAndVerifyDriveUploadToken(params.uploadToken);
  if (!verifiedToken) {
    return { ok: false, status: 403, error: "Upload session expired. Please upload again." };
  }
  const cleanFileId = String(params.fileId || "").trim();
  if (!/^[a-zA-Z0-9_-]{10,120}$/.test(cleanFileId)) {
    return { ok: false, status: 400, error: "Invalid uploaded file ID." };
  }

  try {
    let accessToken = await fetchGoogleDriveAccessToken(gd);

    const fetchMeta = (token: string) =>
      fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanFileId)}?fields=id,name,parents&supportsAllDrives=true`,
        {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(8000),
        },
      );

    let metaResp = await fetchMeta(accessToken);
    if (metaResp.status === 401) {
      invalidateGoogleDriveAccessToken();
      accessToken = await fetchGoogleDriveAccessToken(gd, true);
      metaResp = await fetchMeta(accessToken);
    }

    const meta = (await metaResp.json().catch(() => ({}))) as {
      id?: string;
      name?: string;
      parents?: string[];
    };
    const fileName = String(meta.name || "");
    const expectedSuffixPattern = new RegExp(`_${verifiedToken.sessionId}\\.[a-z0-9]{2,5}$`, "i");
    if (
      !metaResp.ok ||
      !Array.isArray(meta.parents) ||
      !meta.parents.includes(gd.folderId) ||
      !expectedSuffixPattern.test(fileName)
    ) {
      return { ok: false, status: 403, error: "Uploaded file could not be verified." };
    }

    const permResp = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanFileId)}/permissions?supportsAllDrives=true`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ role: "reader", type: "anyone" }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!permResp.ok) {
      const errBody = await permResp.text().catch(() => "");
      console.error("Google Drive permission error:", permResp.status, errBody.slice(0, 200));
      return {
        ok: false,
        status: 502,
        error:
          "Your video uploaded, but sharing could not be enabled. Try again or paste a YouTube link.",
      };
    }

    return {
      ok: true,
      publicUrl: `https://drive.google.com/file/d/${cleanFileId}/view`,
    };
  } catch (err) {
    console.error("Google Drive upload finalize error:", err);
    return {
      ok: false,
      status: 502,
      error: "Uploaded file could not be finalized. Try again or paste a link.",
    };
  }
}

/**
 * Best-effort rename for ASR-uploaded Google Drive clips after the final Run or Course
 * metadata is submitted. Strictly requires a valid HMAC `uploadToken` proving ownership
 * of that exact upload `sessionId` inside the configured Drive upload folder.
 */
export async function renameGoogleDriveUploadedFile(params: {
  fileId: string;
  uploadToken: string;
  course: string;
  player: string;
}): Promise<boolean> {
  const gd = getGoogleDriveConfig();
  if (!gd) return false;
  const verifiedToken = parseAndVerifyDriveUploadToken(params.uploadToken);
  if (!verifiedToken) return false;
  const cleanFileId = String(params.fileId || "").trim();
  if (!/^[a-zA-Z0-9_-]{10,120}$/.test(cleanFileId)) return false;

  try {
    let accessToken = await fetchGoogleDriveAccessToken(gd);
    const fetchRenameMeta = (token: string) =>
      fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanFileId)}?fields=id,name,parents&supportsAllDrives=true`,
        {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(6000),
        },
      );

    let metaResp = await fetchRenameMeta(accessToken);
    if (metaResp.status === 401) {
      invalidateGoogleDriveAccessToken();
      accessToken = await fetchGoogleDriveAccessToken(gd, true);
      metaResp = await fetchRenameMeta(accessToken);
    }
    if (!metaResp.ok) return false;

    const meta = (await metaResp.json().catch(() => ({}))) as {
      id?: string;
      name?: string;
      parents?: string[];
    };
    if (!Array.isArray(meta.parents) || !meta.parents.includes(gd.folderId)) return false;

    const currentName = String(meta.name || "");
    const suffixMatch = currentName.match(/_([a-f0-9]{10})\.([a-z0-9]{2,5})$/i);
    if (!suffixMatch) return false;
    const randomId = suffixMatch[1].toLowerCase();
    if (randomId !== verifiedToken.sessionId.toLowerCase()) return false;
    const ext = suffixMatch[2].toLowerCase();

    const courseSlug = sanitizeUploadSlug(params.course, "run");
    const playerSlug = sanitizeUploadSlug(params.player, "player");
    const nextName = `${courseSlug}_${playerSlug}_${randomId}.${ext}`;
    if (nextName === currentName) return true;

    const patchResp = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanFileId)}?supportsAllDrives=true`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json; charset=UTF-8",
        },
        body: JSON.stringify({ name: nextName }),
        signal: AbortSignal.timeout(6000),
      },
    );
    return patchResp.ok;
  } catch {
    return false;
  }
}
