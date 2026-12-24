import { useCallback, useEffect, useRef, useState } from "react";
import type {
  UploadCapabilities,
  UploadProgressSnapshot,
  VideoMetaDetected,
} from "../components/common/submit/types";
import {
  createTimeoutSignal,
  getSubmitApiUrl,
  getSubmitRequestTimeoutMs,
  type UploadedClipMeta,
} from "./submission-utils";
import { extractVideoFileMetadata } from "./video-metadata";

export type UploadSlotKey = "run" | "course";
export type UploadPhase = "init" | "uploading" | "finalizing" | null;

const RELAY_GDRIVE_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MiB relay chunks (multiple of 256 KiB, safely under 4 MB proxy ceilings)
const DIRECT_GDRIVE_SMALL_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MiB direct chunks (multiple of 256 KiB)
const DIRECT_GDRIVE_LARGE_CHUNK_BYTES = 8 * 1024 * 1024; // 8 MiB direct chunks (multiple of 256 KiB)
const GDRIVE_LARGE_FILE_THRESHOLD = 40 * 1024 * 1024;
const CHUNK_TIMEOUT_MS = 120_000;
const MAX_CHUNK_RETRIES = 5;
const CHUNK_RETRY_DELAYS_MS = [1200, 2500, 4500, 6500, 8500];
const RESUMABLE_SESSION_MAX_AGE_MS = 45 * 60_000;
const R2_MAX_RETRIES = 3;
const R2_STALL_TIMEOUT_MS = 45_000;
const R2_MAX_CEILING_MS = 10 * 60_000;

export interface PendingDriveFinalize {
  fileId: string;
  uploadToken: string;
}

export interface SlotUploadState {
  file: File | null;
  localPreviewUrl: string | null;
  uploadPhase: UploadPhase;
  uploadProgress: number | null;
  uploadedBytes: number;
  fileName: string | null;
  fileSize: number | null;
  durationSec: number | null;
  detectedFps: number | null;
  detectedCoords: { lat: number; lng: number } | null;
  detectedRecordedDate: string | null;
  statusNote: string | null;
  error: string | null;
  pendingFinalize: PendingDriveFinalize | null;
}

export const EMPTY_SLOT_UPLOAD_STATE: SlotUploadState = {
  file: null,
  localPreviewUrl: null,
  uploadPhase: null,
  uploadProgress: null,
  uploadedBytes: 0,
  fileName: null,
  fileSize: null,
  durationSec: null,
  detectedFps: null,
  detectedCoords: null,
  detectedRecordedDate: null,
  statusNote: null,
  error: null,
  pendingFinalize: null,
};

interface ActiveUploadTask {
  id: number;
  slot: UploadSlotKey;
  aborted: boolean;
  xhr: XMLHttpRequest | null;
  durationSec: number | null;
}

interface CachedResumableSession {
  fileKey: string;
  createdAt: number;
  uploadUrl: string;
  uploadToken: string;
  contentType: string;
  relayUrl?: string;
  relayToken?: string;
  preferDirectFirst: boolean;
  context?: { course?: string; player?: string };
}

export interface ParsedDriveChunkResponse {
  status: number;
  rangeHeader: string | null;
  fileId: string;
  responseText: string;
}

function getFileFingerprint(file: File): string {
  return `${file.name}|${file.size}|${file.lastModified}|${file.type || ""}`;
}

function isBackgroundedOrOffline(): boolean {
  const hidden =
    typeof document !== "undefined" && document.visibilityState === "hidden";
  const offline =
    typeof navigator !== "undefined" && navigator.onLine === false;
  return hidden || offline;
}

/**
 * Waits while the mobile tab is backgrounded (e.g., iOS lock-screen socket suspension)
 * or offline, giving cellular/Wi-Fi radios 1.1s to wake upon returning to foreground
 * so in-flight uploads never burn retry budgets while suspended.
 */
async function waitForForegroundAndOnline(
  task: { aborted: boolean },
  onPauseNote?: (note: string) => void,
  maxWaitMs = 5 * 60_000,
): Promise<boolean> {
  if (!isBackgroundedOrOffline() || typeof window === "undefined") {
    return false;
  }
  const hidden =
    typeof document !== "undefined" && document.visibilityState === "hidden";
  onPauseNote?.(
    hidden
      ? "Paused in background — resumes when open..."
      : "Waiting for signal...",
  );

  await new Promise<void>((resolve) => {
    let settled = false;
    let pollTimer: number | null = null;
    let maxTimer: number | null = null;

    const cleanup = () => {
      if (settled) return;
      settled = true;
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (maxTimer !== null) window.clearTimeout(maxTimer);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", checkReady);
      }
      window.removeEventListener("online", checkReady);
      window.removeEventListener("focus", checkReady);
      resolve();
    };

    const checkReady = () => {
      if (task.aborted || !isBackgroundedOrOffline()) {
        cleanup();
      }
    };

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", checkReady);
    }
    window.addEventListener("online", checkReady);
    window.addEventListener("focus", checkReady);
    pollTimer = window.setInterval(checkReady, 1000);
    maxTimer = window.setTimeout(cleanup, maxWaitMs);
  });

  if (task.aborted) return true;
  // Allow 1.1s for iOS cellular/Wi-Fi radio wake after returning to foreground
  await new Promise((r) => window.setTimeout(r, 1100));
  return true;
}

export function parseCommittedOffsetFromRange(
  rangeHeader: string | null | undefined,
): number | null {
  if (!rangeHeader) return null;
  const match =
    rangeHeader.match(/bytes\s*=\s*0-(\d+)/i) ||
    rangeHeader.match(/bytes\s+0-(\d+)/i);
  if (!match?.[1]) return null;
  const endByte = Number(match[1]);
  return Number.isFinite(endByte) && endByte >= 0 ? endByte + 1 : null;
}

/**
 * Unwraps either a raw Google Drive PUT response (200/201/308/4xx/5xx) or an
 * Express `?envelope=1` HTTP-200 JSON relay envelope (`{ ok, driveStatus, rangeHeader, fileId, body }`).
 */
export function parseDriveChunkResponse(raw: {
  status: number;
  responseText: string;
  rangeHeader: string | null;
}): ParsedDriveChunkResponse {
  const trimmed = (raw.responseText || "").trim();
  if (raw.status === 200 && trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as {
        driveStatus?: unknown;
        rangeHeader?: unknown;
        fileId?: unknown;
        id?: unknown;
        body?: unknown;
      };
      if (typeof parsed.driveStatus === "number") {
        const fileId =
          typeof parsed.fileId === "string" && parsed.fileId.trim()
            ? parsed.fileId.trim()
            : "";
        const rangeHeader =
          typeof parsed.rangeHeader === "string" && parsed.rangeHeader.trim()
            ? parsed.rangeHeader.trim()
            : raw.rangeHeader;
        const bodyText =
          typeof parsed.body === "string"
            ? parsed.body
            : fileId
              ? JSON.stringify({ id: fileId })
              : raw.responseText;
        return {
          status: parsed.driveStatus,
          rangeHeader: rangeHeader || null,
          fileId,
          responseText: bodyText,
        };
      }
      if (typeof parsed.id === "string" && parsed.id.trim()) {
        return {
          status: raw.status,
          rangeHeader: raw.rangeHeader,
          fileId: parsed.id.trim(),
          responseText: raw.responseText,
        };
      }
    } catch {
      // fall through to raw status handling
    }
  }

  let fileId = "";
  if (raw.status >= 200 && raw.status < 300 && trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as { id?: unknown };
      if (typeof parsed.id === "string" && parsed.id.trim()) {
        fileId = parsed.id.trim();
      }
    } catch {
      // ignore parse errors
    }
  }

  return {
    status: raw.status,
    rangeHeader: raw.rangeHeader,
    fileId,
    responseText: raw.responseText,
  };
}

export function formatUploadFileSizeMb(bytes?: number | null): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  return mb >= 10 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
}

export function isLikelyVideoFile(file: File): boolean {
  const mime = (file.type || "").toLowerCase();
  if (mime.startsWith("video/")) return true;
  if (!mime || mime === "application/octet-stream") {
    return /\.(mp4|mov|m4v|webm|3gp|3g2)$/i.test(file.name || "");
  }
  return false;
}

export type VideoContainerSniffResult = "valid" | "unreadable" | "invalid";

export async function sniffVideoContainerDetailed(
  file: Blob,
): Promise<VideoContainerSniffResult> {
  if (!file || file.size < 12) return "invalid";
  try {
    const buf = await file.slice(0, 16).arrayBuffer();
    const b = new Uint8Array(buf);
    const fourcc = String.fromCharCode(b[4], b[5], b[6], b[7]);
    if (
      fourcc === "ftyp" ||
      fourcc === "moov" ||
      fourcc === "mdat" ||
      fourcc === "wide" ||
      fourcc === "free" ||
      fourcc === "skip"
    ) {
      return "valid";
    }
    if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
      return "valid";
    }
    return "invalid";
  } catch {
    return "unreadable";
  }
}

export async function sniffVideoContainer(file: Blob): Promise<boolean> {
  return (await sniffVideoContainerDetailed(file)) === "valid";
}

export function toUploadProgressSnapshot(state: SlotUploadState): UploadProgressSnapshot {
  return {
    isUploading: state.uploadPhase !== null,
    progress: state.uploadProgress,
    phase: state.uploadPhase,
    fileName: state.fileName,
  };
}

export interface UseModalVideoUploadsOptions {
  capabilities: UploadCapabilities;
  capabilitiesLoading: boolean;
  onMetaDetected?: (slot: UploadSlotKey, meta: VideoMetaDetected) => void;
  onUploadComplete?: (slot: UploadSlotKey, meta: UploadedClipMeta) => void;
}

export interface SlotUploadController {
  state: SlotUploadState;
  startFileUpload: (
    file: File,
    context?: { course?: string; player?: string },
  ) => Promise<void>;
  adoptHydratedFile: (file: File) => void;
  cancelUpload: () => void;
  clearClip: () => void;
  clearError: () => void;
  retryUpload: () => Promise<void>;
  retryFinalize: () => Promise<boolean>;
}

/**
 * Modal-root video upload & metadata engine shared across `Log a Run` and `Set a Course`.
 *
 * Key guarantees:
 * 1. Switching between `LOG A RUN` and `SET A COURSE` tabs never unmounts or aborts an in-flight upload.
 * 2. `promoteSlot("run", "course")` or `promoteSlot("course", "run")` seamlessly transfers an active
 *    XHR upload (`0%..99%` or completed `100%`), resumable session, local preview Blob URL, GPS, date,
 *    and native FPS between tabs without restarting from `0%`.
 * 3. Direct Google Drive uploads fail over to `/api/submit/upload-chunk?envelope=1` at ANY offset
 *    (protecting against chunk-0 shields/CORS and final-chunk 200 OK CORS drops), using 2 MiB relay
 *    chunks with HTTP-200 JSON envelopes and 45m resumable session recovery on `Retry`.
 * 4. Screen Wake Lock automatically re-acquires on `visibilitychange` after brief mobile app switches.
 */
export function useModalVideoUploads({
  capabilities,
  capabilitiesLoading,
  onMetaDetected,
  onUploadComplete,
}: UseModalVideoUploadsOptions) {
  const [slots, setSlots] = useState<Record<UploadSlotKey, SlotUploadState>>({
    run: EMPTY_SLOT_UPLOAD_STATE,
    course: EMPTY_SLOT_UPLOAD_STATE,
  });

  const slotsRef = useRef(slots);
  slotsRef.current = slots;

  const capabilitiesRef = useRef(capabilities);
  capabilitiesRef.current = capabilities;
  const capabilitiesLoadingRef = useRef(capabilitiesLoading);
  capabilitiesLoadingRef.current = capabilitiesLoading;

  const onMetaDetectedRef = useRef(onMetaDetected);
  onMetaDetectedRef.current = onMetaDetected;
  const onUploadCompleteRef = useRef(onUploadComplete);
  onUploadCompleteRef.current = onUploadComplete;

  const nextTaskIdRef = useRef(1);
  const slotStartSeqRef = useRef<Record<UploadSlotKey, number>>({
    run: 0,
    course: 0,
  });
  const tasksRef = useRef<Record<UploadSlotKey, ActiveUploadTask | null>>({
    run: null,
    course: null,
  });
  const resumableSessionsRef = useRef<
    Record<UploadSlotKey, CachedResumableSession | null>
  >({
    run: null,
    course: null,
  });
  const lastContextRef = useRef<
    Record<UploadSlotKey, { course?: string; player?: string } | undefined>
  >({
    run: undefined,
    course: undefined,
  });
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  const hasAnyActiveUpload =
    slots.run.uploadPhase !== null || slots.course.uploadPhase !== null;

  const releaseWakeLock = useCallback(async () => {
    const lock = wakeLockRef.current;
    wakeLockRef.current = null;
    if (lock) {
      try {
        await lock.release();
      } catch {
        // ignore wakeLock release errors
      }
    }
  }, []);

  const acquireWakeLock = useCallback(async () => {
    if (wakeLockRef.current) return;
    try {
      const nav = navigator as Navigator & {
        wakeLock?: {
          request: (type: "screen") => Promise<{
            release: () => Promise<void>;
            addEventListener?: (type: string, listener: () => void) => void;
          }>;
        };
      };
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "visible" &&
        nav.wakeLock?.request
      ) {
        const sentinel = await nav.wakeLock.request("screen");
        sentinel.addEventListener?.("release", () => {
          if (wakeLockRef.current === sentinel) {
            wakeLockRef.current = null;
          }
        });
        wakeLockRef.current = sentinel;
      }
    } catch {
      // ignore unsupported or denied wakeLock
    }
  }, []);

  // Re-acquire Wake Lock whenever user switches back to browser tab while an upload is active
  useEffect(() => {
    if (!hasAnyActiveUpload) {
      void releaseWakeLock();
      return;
    }
    void acquireWakeLock();
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void acquireWakeLock();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [acquireWakeLock, hasAnyActiveUpload, releaseWakeLock]);

  const revokeUrlSafe = (url: string | null | undefined) => {
    if (!url) return;
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  };

  const abortTaskForSlot = useCallback((slot: UploadSlotKey) => {
    const existing = tasksRef.current[slot];
    if (!existing) return;
    existing.aborted = true;
    tasksRef.current[slot] = null;
    if (existing.xhr) {
      try {
        existing.xhr.abort();
      } catch {
        // ignore
      }
      existing.xhr = null;
    }
  }, []);

  // Clean up on modal unmount
  useEffect(() => {
    return () => {
      abortTaskForSlot("run");
      abortTaskForSlot("course");
      resumableSessionsRef.current = { run: null, course: null };
      revokeUrlSafe(slotsRef.current.run.localPreviewUrl);
      if (
        slotsRef.current.course.localPreviewUrl &&
        slotsRef.current.course.localPreviewUrl !== slotsRef.current.run.localPreviewUrl
      ) {
        revokeUrlSafe(slotsRef.current.course.localPreviewUrl);
      }
      void releaseWakeLock();
    };
  }, [abortTaskForSlot, releaseWakeLock]);

  const patchTaskSlot = useCallback(
    (task: ActiveUploadTask, patch: Partial<SlotUploadState>) => {
      if (task.aborted) return;
      const targetSlot = task.slot;
      if (tasksRef.current[targetSlot] !== task) return;
      setSlots((prev) => ({
        ...prev,
        [targetSlot]: {
          ...prev[targetSlot],
          ...patch,
        },
      }));
    },
    [],
  );

  const sendXhrPut = useCallback(
    (
      task: ActiveUploadTask,
      params: {
        url: string;
        body: Blob | null;
        contentType?: string;
        contentRange?: string;
        relayToken?: string;
        timeoutMs?: number;
        stallTimeoutMs?: number;
        onChunkProgress?: (loaded: number) => void;
      },
    ): Promise<{
      status: number;
      responseText: string;
      rangeHeader: string | null;
    }> => {
      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        task.xhr = xhr;
        let stallTimer: number | null = null;
        let timedOutByStall = false;

        const clearStallTimer = () => {
          if (stallTimer !== null) {
            window.clearTimeout(stallTimer);
            stallTimer = null;
          }
        };

        const resetStallTimer = () => {
          if (!params.stallTimeoutMs) return;
          clearStallTimer();
          stallTimer = window.setTimeout(() => {
            timedOutByStall = true;
            xhr.abort();
          }, params.stallTimeoutMs);
        };

        xhr.open("PUT", params.url, true);
        xhr.timeout = params.timeoutMs ?? CHUNK_TIMEOUT_MS;
        if (params.contentType) {
          xhr.setRequestHeader("Content-Type", params.contentType);
        }
        if (params.contentRange) {
          xhr.setRequestHeader("Content-Range", params.contentRange);
        }
        if (params.relayToken) {
          xhr.setRequestHeader("X-Upload-Relay-Token", params.relayToken);
        }

        xhr.upload.onprogress = (evt) => {
          resetStallTimer();
          if (evt.lengthComputable && params.onChunkProgress) {
            params.onChunkProgress(evt.loaded);
          }
        };

        xhr.onload = () => {
          clearStallTimer();
          if (task.xhr === xhr) task.xhr = null;
          resolve({
            status: xhr.status,
            responseText: xhr.responseText || "",
            rangeHeader: xhr.getResponseHeader("Range"),
          });
        };

        xhr.onerror = () => {
          clearStallTimer();
          if (task.xhr === xhr) task.xhr = null;
          reject(new Error("NETWORK_ERROR"));
        };

        xhr.ontimeout = () => {
          clearStallTimer();
          if (task.xhr === xhr) task.xhr = null;
          reject(new Error("TIMEOUT"));
        };

        xhr.onabort = () => {
          clearStallTimer();
          if (task.xhr === xhr) task.xhr = null;
          reject(new Error(timedOutByStall && !task.aborted ? "TIMEOUT" : "ABORTED"));
        };

        resetStallTimer();
        xhr.send(params.body);
      });
    },
    [],
  );

  const queryGoogleDriveResumeOffset = useCallback(
    async (
      task: ActiveUploadTask,
      uploadUrl: string,
      total: number,
      relayToken?: string,
    ): Promise<{
      offset?: number;
      completedText?: string;
      fileId?: string;
      expired?: boolean;
    } | null> => {
      try {
        const rawProbe = await sendXhrPut(task, {
          url: uploadUrl,
          body: null,
          contentRange: `bytes */${total}`,
          relayToken,
          timeoutMs: 15_000,
        });
        const probe = parseDriveChunkResponse(rawProbe);
        if (probe.status >= 200 && probe.status < 300) {
          return {
            completedText: probe.responseText,
            fileId: probe.fileId || undefined,
          };
        }
        if (probe.status === 308) {
          const nextOffset = parseCommittedOffsetFromRange(probe.rangeHeader);
          return {
            offset: nextOffset !== null ? nextOffset : 0,
          };
        }
        if (probe.status === 404 || probe.status === 410) {
          return { expired: true };
        }
        return null;
      } catch {
        return null;
      }
    },
    [sendXhrPut],
  );

  const uploadGoogleDriveResumable = useCallback(
    async (
      task: ActiveUploadTask,
      initialUploadUrl: string,
      file: File,
      contentType: string,
      options: {
        relayToken?: string;
        fallbackRelayUrl?: string;
        fallbackRelayToken?: string;
        initialOffset?: number;
      },
    ): Promise<{ fileId: string; responseText: string }> => {
      const total = file.size;
      let activeUrl = initialUploadUrl;
      let activeRelayToken = options.relayToken;
      let switchedToFallbackRelay = false;

      let offset = Math.max(0, Math.min(total, options.initialOffset ?? 0));

      while (offset < total) {
        if (task.aborted) throw new Error("ABORTED");
        // Relay mode keeps chunks at 2 MiB (safely below 4 MB gateway ceilings, multiple of 256 KiB);
        // direct browser-to-Google-Drive uses 8 MiB chunks on >= 40 MB files for maximum wire speed.
        const chunkSize = activeRelayToken
          ? RELAY_GDRIVE_CHUNK_BYTES
          : total >= GDRIVE_LARGE_FILE_THRESHOLD
            ? DIRECT_GDRIVE_LARGE_CHUNK_BYTES
            : DIRECT_GDRIVE_SMALL_CHUNK_BYTES;
        const end = Math.min(offset + chunkSize, total);
        const chunk = file.slice(offset, end);
        const contentRange = `bytes ${offset}-${end - 1}/${total}`;
        let attempt = 0;
        let chunkDone = false;

        while (!chunkDone) {
          if (task.aborted) throw new Error("ABORTED");
          try {
            const rawRes = await sendXhrPut(task, {
              url: activeUrl,
              body: chunk,
              contentType,
              contentRange,
              relayToken: activeRelayToken,
              onChunkProgress: (loaded) => {
                // Weight in-flight socket buffer bytes at 0.85x (capped at 95%) so the bar never
                // prematurely sits at 99% while the final chunk is still committing on Google Drive.
                const weightedLoaded = Math.round(loaded * 0.85);
                const overall = Math.min(total, offset + weightedLoaded);
                patchTaskSlot(task, {
                  uploadedBytes: overall,
                  uploadProgress: Math.max(
                    1,
                    Math.min(95, Math.round((overall / total) * 100)),
                  ),
                });
              },
            });
            const res = parseDriveChunkResponse(rawRes);

            if (res.status >= 200 && res.status < 300) {
              patchTaskSlot(task, {
                uploadedBytes: total,
                uploadProgress: 97,
                statusNote: null,
              });
              return { fileId: res.fileId, responseText: res.responseText };
            }
            if (res.status === 308) {
              const committed = parseCommittedOffsetFromRange(res.rangeHeader);
              offset = committed !== null ? committed : end;
              patchTaskSlot(task, {
                uploadedBytes: offset,
                uploadProgress: Math.max(
                  1,
                  Math.min(96, Math.round((offset / total) * 100)),
                ),
                statusNote: null,
              });
              chunkDone = true;
              continue;
            }
            if (res.status === 404 || res.status === 410) {
              resumableSessionsRef.current[task.slot] = null;
              throw new Error("DRIVE_SESSION_EXPIRED");
            }
            if (res.status >= 500 || res.status === 429 || res.status === 408) {
              throw new Error(`HTTP_${res.status}`);
            }
            throw new Error(
              "Upload couldn't finish. Check your connection and try again, or paste a link instead.",
            );
          } catch (err) {
            if (err instanceof Error && err.message === "ABORTED") throw err;
            if (err instanceof Error && err.message === "DRIVE_SESSION_EXPIRED") {
              resumableSessionsRef.current[task.slot] = null;
              throw new Error(
                "Upload session expired. Tap Retry to start a fresh upload.",
                { cause: err },
              );
            }

            // If iOS suspended sockets while locked/backgrounded or signal dropped offline,
            // wait cleanly for foreground + online instead of burning retries or downgrading direct 8 MiB chunks to 2 MiB relay!
            const pausedWhileSuspended = await waitForForegroundAndOnline(
              task,
              (note) => patchTaskSlot(task, { statusNote: note }),
            );
            if (task.aborted) throw new Error("ABORTED", { cause: err });
            if (pausedWhileSuspended) {
              patchTaskSlot(task, { statusNote: "Resuming upload..." });
              const wokeProbe = await queryGoogleDriveResumeOffset(
                task,
                activeUrl,
                total,
                activeRelayToken,
              );
              if (wokeProbe?.expired) {
                resumableSessionsRef.current[task.slot] = null;
                throw new Error(
                  "Upload session expired. Tap Retry to start a fresh upload.",
                  { cause: err },
                );
              }
              if (wokeProbe?.completedText !== undefined || wokeProbe?.fileId) {
                patchTaskSlot(task, {
                  uploadedBytes: total,
                  uploadProgress: 97,
                  statusNote: null,
                });
                return {
                  fileId: wokeProbe.fileId || "",
                  responseText: wokeProbe.completedText || "",
                };
              }
              if (
                typeof wokeProbe?.offset === "number" &&
                wokeProbe.offset > offset
              ) {
                offset = wokeProbe.offset;
                patchTaskSlot(task, {
                  uploadedBytes: offset,
                  uploadProgress: Math.max(
                    1,
                    Math.min(96, Math.round((offset / total) * 100)),
                  ),
                  statusNote: null,
                });
                chunkDone = true;
              }
              continue;
            }

            // Instant failover from direct Google Drive PUT to server chunk relay at ANY offset
            // (protects against chunk-0 shields/CORS as well as final-chunk 200 OK CORS mismatches)
            if (
              !switchedToFallbackRelay &&
              !activeRelayToken &&
              err instanceof Error &&
              err.message === "NETWORK_ERROR" &&
              options.fallbackRelayUrl &&
              options.fallbackRelayToken
            ) {
              switchedToFallbackRelay = true;
              activeUrl = options.fallbackRelayUrl;
              activeRelayToken = options.fallbackRelayToken;
              patchTaskSlot(task, { statusNote: "Switching to relay..." });

              // If Drive already accepted bytes (or finished the final chunk whose 200 OK was
              // blocked by browser CORS), recover immediately through the relay with 0 re-upload.
              if (offset > 0 || end >= total) {
                const probed = await queryGoogleDriveResumeOffset(
                  task,
                  activeUrl,
                  total,
                  activeRelayToken,
                );
                if (probed?.expired) {
                  resumableSessionsRef.current[task.slot] = null;
                  throw new Error(
                    "Upload session expired. Tap Retry to start a fresh upload.",
                    { cause: err },
                  );
                }
                if (probed?.completedText !== undefined || probed?.fileId) {
                  patchTaskSlot(task, {
                    uploadedBytes: total,
                    uploadProgress: 97,
                    statusNote: null,
                  });
                  return {
                    fileId: probed.fileId || "",
                    responseText: probed.completedText || "",
                  };
                }
                if (typeof probed?.offset === "number" && probed.offset > offset) {
                  offset = probed.offset;
                  patchTaskSlot(task, {
                    uploadedBytes: offset,
                    uploadProgress: Math.max(
                      1,
                      Math.min(96, Math.round((offset / total) * 100)),
                    ),
                  });
                }
              }
              // Re-slice at 2 MiB relay chunk size immediately without counting as a failed retry or sleeping
              break;
            }

            // Before sleeping or failing, probe Drive so an already-committed final chunk finishes immediately
            const immediateProbe = await queryGoogleDriveResumeOffset(
              task,
              activeUrl,
              total,
              activeRelayToken,
            );
            if (immediateProbe?.expired) {
              resumableSessionsRef.current[task.slot] = null;
              throw new Error(
                "Upload session expired. Tap Retry to start a fresh upload.",
                { cause: err },
              );
            }
            if (
              immediateProbe?.completedText !== undefined ||
              immediateProbe?.fileId
            ) {
              patchTaskSlot(task, {
                uploadedBytes: total,
                uploadProgress: 97,
                statusNote: null,
              });
              return {
                fileId: immediateProbe.fileId || "",
                responseText: immediateProbe.completedText || "",
              };
            }
            if (
              typeof immediateProbe?.offset === "number" &&
              immediateProbe.offset > offset
            ) {
              offset = immediateProbe.offset;
              patchTaskSlot(task, {
                uploadedBytes: offset,
                uploadProgress: Math.max(
                  1,
                  Math.min(96, Math.round((offset / total) * 100)),
                ),
                statusNote: null,
              });
              chunkDone = true;
              continue;
            }

            attempt++;
            const isRetryable =
              err instanceof Error &&
              (err.message === "NETWORK_ERROR" ||
                err.message === "TIMEOUT" ||
                err.message.startsWith("HTTP_"));
            if (!isRetryable || attempt > MAX_CHUNK_RETRIES) {
              throw new Error(
                err instanceof Error &&
                  !err.message.startsWith("HTTP_") &&
                  err.message !== "NETWORK_ERROR" &&
                  err.message !== "TIMEOUT"
                  ? err.message
                  : "Connection dropped while uploading. Tap Retry to resume where you left off.",
                { cause: err },
              );
            }
            const delayMs = CHUNK_RETRY_DELAYS_MS[attempt - 1] ?? 6000;
            patchTaskSlot(task, {
              statusNote: `Reconnecting (${attempt}/${MAX_CHUNK_RETRIES})...`,
            });
            await new Promise((r) => window.setTimeout(r, delayMs));
            if (task.aborted) throw new Error("ABORTED", { cause: err });

            const probed = await queryGoogleDriveResumeOffset(
              task,
              activeUrl,
              total,
              activeRelayToken,
            );
            if (probed?.expired) {
              resumableSessionsRef.current[task.slot] = null;
              throw new Error(
                "Upload session expired. Tap Retry to start a fresh upload.",
                { cause: err },
              );
            }
            if (probed?.completedText !== undefined || probed?.fileId) {
              patchTaskSlot(task, {
                uploadedBytes: total,
                uploadProgress: 97,
                statusNote: null,
              });
              return {
                fileId: probed.fileId || "",
                responseText: probed.completedText || "",
              };
            }
            if (typeof probed?.offset === "number" && probed.offset > offset) {
              offset = probed.offset;
              patchTaskSlot(task, {
                uploadedBytes: offset,
                uploadProgress: Math.max(
                  1,
                  Math.min(96, Math.round((offset / total) * 100)),
                ),
              });
              chunkDone = true;
            }
          }
        }
      }
      throw new Error("Upload ended without confirmation. Tap Retry to finish.");
    },
    [patchTaskSlot, queryGoogleDriveResumeOffset, sendXhrPut],
  );

  const finalizeDriveUploadForTask = useCallback(
    async (
      task: ActiveUploadTask,
      fileId: string,
      uploadToken: string,
      metaSeed: { fileName?: string; sizeBytes?: number },
    ): Promise<boolean> => {
      patchTaskSlot(task, {
        uploadPhase: "finalizing",
        uploadProgress: 99,
        statusNote: "Finishing up...",
        error: null,
      });

      let lastError = "Could not finalize uploaded clip. Tap Retry below.";
      for (let attempt = 1; attempt <= 3; attempt++) {
        if (task.aborted) return false;
        try {
          if (attempt > 1) {
            patchTaskSlot(task, {
              statusNote: `Finishing up (retry ${attempt}/3)...`,
            });
          }
          const doneResp = await fetch(getSubmitApiUrl("/api/submit/upload-complete"), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ fileId, uploadToken }),
            signal: createTimeoutSignal(getSubmitRequestTimeoutMs(25_000, 45_000)),
          });
          const doneJson = (await doneResp.json().catch(() => ({}))) as {
            ok?: boolean;
            publicUrl?: string;
            error?: string;
          };
          if (doneResp.ok && doneJson.ok && doneJson.publicUrl) {
            if (task.aborted) return false;
            const currentSlot = task.slot;
            resumableSessionsRef.current[currentSlot] = null;
            const latestDur =
              task.durationSec ?? slotsRef.current[currentSlot].durationSec ?? undefined;
            const completedMeta: UploadedClipMeta = {
              url: doneJson.publicUrl,
              fileName: metaSeed.fileName,
              sizeBytes: metaSeed.sizeBytes,
              durationSec: latestDur,
              uploadToken,
            };
            patchTaskSlot(task, {
              pendingFinalize: null,
              uploadPhase: null,
              uploadProgress: null,
              statusNote: null,
              error: null,
            });
            if (tasksRef.current[currentSlot] === task) {
              tasksRef.current[currentSlot] = null;
            }
            onUploadCompleteRef.current?.(currentSlot, completedMeta);
            return true;
          }
          if (doneJson.error) lastError = doneJson.error;
          if (
            doneResp.status >= 400 &&
            doneResp.status < 500 &&
            doneResp.status !== 408 &&
            doneResp.status !== 429
          ) {
            break;
          }
        } catch {
          // retry transient network errors
        }
        if (attempt < 3) {
          const waited = await waitForForegroundAndOnline(task, (note) =>
            patchTaskSlot(task, { statusNote: note }),
          );
          if (!waited) {
            await new Promise((r) => window.setTimeout(r, 1400 * attempt));
          }
        }
      }

      patchTaskSlot(task, {
        pendingFinalize: { fileId, uploadToken },
        uploadPhase: null,
        uploadProgress: null,
        statusNote: null,
        error: lastError,
      });
      if (tasksRef.current[task.slot] === task) {
        tasksRef.current[task.slot] = null;
      }
      return false;
    },
    [patchTaskSlot],
  );

  const probeLocalClipMetadata = useCallback(
    (slot: UploadSlotKey, file: File, objUrl: string, task: ActiveUploadTask | null) => {
      const isStale = () => {
        if (task) return task.aborted;
        return slotsRef.current[slot].file !== file;
      };
      const resolveSlot = (): UploadSlotKey => (task ? task.slot : slot);

      void extractVideoFileMetadata(file).then((meta) => {
        if (isStale()) return;
        const target = resolveSlot();
        if (meta.recordedDate || meta.coords || meta.fps) {
          setSlots((prev) => ({
            ...prev,
            [target]: {
              ...prev[target],
              detectedFps: meta.fps ?? prev[target].detectedFps,
              detectedCoords: meta.coords ?? prev[target].detectedCoords,
              detectedRecordedDate:
                meta.recordedDate ?? prev[target].detectedRecordedDate,
            },
          }));
          onMetaDetectedRef.current?.(target, {
            ...meta,
            sizeBytes: file.size,
          });
        }
      });

      if (typeof document !== "undefined") {
        const probeVideo = document.createElement("video");
        probeVideo.preload = "metadata";
        probeVideo.muted = true;
        probeVideo.playsInline = true;
        probeVideo.onloadedmetadata = () => {
          if (
            !isStale() &&
            Number.isFinite(probeVideo.duration) &&
            probeVideo.duration > 0
          ) {
            const dur = probeVideo.duration;
            if (task) task.durationSec = dur;
            const target = resolveSlot();
            setSlots((prev) => ({
              ...prev,
              [target]: {
                ...prev[target],
                durationSec: dur,
              },
            }));
            onMetaDetectedRef.current?.(target, {
              durationSec: dur,
              sizeBytes: file.size,
            });
          }
          probeVideo.removeAttribute("src");
          probeVideo.load();
        };
        probeVideo.onerror = () => {
          probeVideo.removeAttribute("src");
          probeVideo.load();
        };
        probeVideo.src = objUrl;
      }
    },
    [],
  );

  const adoptHydratedFile = useCallback(
    (slot: UploadSlotKey, file: File) => {
      slotStartSeqRef.current[slot] += 1;
      abortTaskForSlot(slot);
      resumableSessionsRef.current[slot] = null;
      revokeUrlSafe(slotsRef.current[slot].localPreviewUrl);
      const objUrl = URL.createObjectURL(file);
      setSlots((prev) => ({
        ...prev,
        [slot]: {
          ...EMPTY_SLOT_UPLOAD_STATE,
          file,
          localPreviewUrl: objUrl,
          fileName: file.name,
          fileSize: file.size,
        },
      }));
      probeLocalClipMetadata(slot, file, objUrl, null);
    },
    [abortTaskForSlot, probeLocalClipMetadata],
  );

  const startFileUpload = useCallback(
    async (
      slot: UploadSlotKey,
      file: File,
      context?: { course?: string; player?: string },
    ) => {
      const startSeq = ++slotStartSeqRef.current[slot];
      const caps = capabilitiesRef.current;
      const capsLoading = capabilitiesLoadingRef.current;
      lastContextRef.current[slot] = context;

      const setValidationErr = (msg: string) => {
        setSlots((prev) => ({
          ...prev,
          [slot]: {
            ...prev[slot],
            error: msg,
            statusNote: null,
            pendingFinalize: null,
          },
        }));
      };

      if (!isLikelyVideoFile(file)) {
        setValidationErr("Choose a video file (MP4, MOV, or WebM).");
        return;
      }
      if (file.size > caps.maxBytes) {
        setValidationErr(
          `Clip is ${formatUploadFileSizeMb(file.size)} (limit ${caps.maxMb} MB). Trim dead walk-up time in Photos — raw 10–30s runs upload fast.`,
        );
        return;
      }
      const sniffResult = await sniffVideoContainerDetailed(file);
      // Monotonic sequence guard: if another selection/cancel happened during async container sniff, bail cleanly
      if (slotStartSeqRef.current[slot] !== startSeq) {
        return;
      }
      if (sniffResult !== "valid") {
        setValidationErr(
          sniffResult === "unreadable"
            ? "Could not read this video from your picker. If it is cloud-only in Google Photos or iCloud, download it to your device first and re-select it."
            : "File does not look like a playable video clip. Pick an MP4, MOV, or WebM from your camera roll.",
        );
        return;
      }

      abortTaskForSlot(slot);

      const fileKey = getFileFingerprint(file);
      const cachedSession = resumableSessionsRef.current[slot];
      const canReuseSession = Boolean(
        cachedSession &&
          cachedSession.fileKey === fileKey &&
          Date.now() - cachedSession.createdAt < RESUMABLE_SESSION_MAX_AGE_MS,
      );
      if (!canReuseSession) {
        resumableSessionsRef.current[slot] = null;
      }

      const existingState = slotsRef.current[slot];
      const reusePreviewUrl =
        existingState.file === file && existingState.localPreviewUrl
          ? existingState.localPreviewUrl
          : null;
      if (!reusePreviewUrl) {
        revokeUrlSafe(existingState.localPreviewUrl);
      }

      const objUrl = reusePreviewUrl || URL.createObjectURL(file);
      const shouldDirectUpload = caps.directUpload || capsLoading;
      const task: ActiveUploadTask = {
        id: nextTaskIdRef.current++,
        slot,
        aborted: false,
        xhr: null,
        durationSec: existingState.file === file ? existingState.durationSec : null,
      };
      tasksRef.current[slot] = shouldDirectUpload ? task : null;

      setSlots((prev) => ({
        ...prev,
        [slot]: {
          ...EMPTY_SLOT_UPLOAD_STATE,
          file,
          localPreviewUrl: objUrl,
          fileName: file.name,
          fileSize: file.size,
          durationSec: existingState.file === file ? existingState.durationSec : null,
          detectedFps: existingState.file === file ? existingState.detectedFps : null,
          detectedCoords:
            existingState.file === file ? existingState.detectedCoords : null,
          detectedRecordedDate:
            existingState.file === file ? existingState.detectedRecordedDate : null,
          uploadPhase: shouldDirectUpload ? "init" : null,
          uploadProgress: shouldDirectUpload ? 0 : null,
          statusNote: shouldDirectUpload
            ? canReuseSession
              ? "Resuming upload..."
              : "Starting upload..."
            : null,
        },
      }));

      if (!reusePreviewUrl) {
        probeLocalClipMetadata(slot, file, objUrl, shouldDirectUpload ? task : null);
      }

      if (!shouldDirectUpload) {
        return;
      }

      try {
        // Attempt to resume a live <45m Google Drive session for the exact same file before re-initializing
        if (canReuseSession && cachedSession) {
          const resumeHasRelay = Boolean(
            cachedSession.relayUrl && cachedSession.relayToken,
          );
          const resumeStartWithRelay =
            resumeHasRelay && !cachedSession.preferDirectFirst;
          const probeUrl = resumeStartWithRelay
            ? cachedSession.relayUrl!
            : cachedSession.uploadUrl;
          const probeToken = resumeStartWithRelay
            ? cachedSession.relayToken
            : undefined;

          const probed = await queryGoogleDriveResumeOffset(
            task,
            probeUrl,
            file.size,
            probeToken,
          );
          if (task.aborted) return;

          if (probed && !probed.expired) {
            let resumeFileId = probed.fileId || "";
            let resumeRespText = probed.completedText || "";

            if (probed.completedText === undefined && !resumeFileId) {
              const resumeOffset = Math.max(0, probed.offset ?? 0);
              patchTaskSlot(task, {
                uploadPhase: "uploading",
                uploadedBytes: resumeOffset,
                uploadProgress:
                  file.size > 0
                    ? Math.max(
                        1,
                        Math.min(96, Math.round((resumeOffset / file.size) * 100)),
                      )
                    : 1,
                statusNote: resumeOffset > 0 ? "Resuming from last chunk..." : null,
              });

              const resumed = await uploadGoogleDriveResumable(
                task,
                resumeStartWithRelay
                  ? cachedSession.relayUrl!
                  : cachedSession.uploadUrl,
                file,
                cachedSession.contentType,
                {
                  relayToken: resumeStartWithRelay
                    ? cachedSession.relayToken
                    : undefined,
                  fallbackRelayUrl:
                    resumeHasRelay && cachedSession.preferDirectFirst
                      ? cachedSession.relayUrl
                      : undefined,
                  fallbackRelayToken:
                    resumeHasRelay && cachedSession.preferDirectFirst
                      ? cachedSession.relayToken
                      : undefined,
                  initialOffset: resumeOffset,
                },
              );
              if (task.aborted) return;
              resumeFileId = resumed.fileId;
              resumeRespText = resumed.responseText;
            }

            if (!resumeFileId && resumeRespText) {
              try {
                const parsed = JSON.parse(resumeRespText) as { id?: string };
                resumeFileId = parsed.id || "";
              } catch {
                // ignore parse errors
              }
            }

            if (resumeFileId && cachedSession.uploadToken) {
              await finalizeDriveUploadForTask(
                task,
                resumeFileId,
                cachedSession.uploadToken,
                {
                  fileName: file.name,
                  sizeBytes: file.size,
                },
              );
              return;
            }
          }
          // Cached session expired or unrecoverable -> clear and start a fresh upload-init
          resumableSessionsRef.current[task.slot] = null;
        }

        type UploadInitResponse = {
          ok?: boolean;
          provider?: "r2" | "gdrive";
          uploadUrl?: string;
          publicUrl?: string;
          uploadToken?: string;
          chunkRelayUrl?: string;
          chunkRelayToken?: string;
          preferDirectFirst?: boolean;
          contentType?: string;
          error?: string;
        };

        const initPayload = JSON.stringify({
          contentType: file.type || "",
          fileName: file.name || "",
          sizeBytes: file.size,
          course: context?.course || "",
          player: context?.player || "",
        });

        let initResp: Response | null = null;
        let initJson: UploadInitResponse = {};
        const initTimeoutMs = getSubmitRequestTimeoutMs(30_000, 65_000);

        for (let initAttempt = 1; initAttempt <= 2; initAttempt++) {
          if (task.aborted) return;
          try {
            if (initAttempt > 1) {
              patchTaskSlot(task, { statusNote: "Waking upload server..." });
            }
            initResp = await fetch(getSubmitApiUrl("/api/submit/upload-init"), {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: initPayload,
              signal: createTimeoutSignal(initTimeoutMs),
            });
            initJson = (await initResp.json().catch(() => ({}))) as UploadInitResponse;
            const isTransientGateway =
              initResp.status === 502 ||
              initResp.status === 503 ||
              initResp.status === 504 ||
              initResp.status === 408;
            const isExplicitUnavailable =
              typeof initJson.error === "string" &&
              /not available|not configured/i.test(initJson.error);
            if (
              !initResp.ok &&
              isTransientGateway &&
              !isExplicitUnavailable &&
              initAttempt < 2
            ) {
              await new Promise((r) => window.setTimeout(r, 1500));
              continue;
            }
            break;
          } catch (initErr) {
            if (task.aborted) return;
            if (initAttempt < 2) {
              patchTaskSlot(task, { statusNote: "Waking upload server..." });
              await new Promise((r) => window.setTimeout(r, 1500));
              continue;
            }
            throw initErr;
          }
        }

        if (task.aborted) return;
        if (!initResp || !initResp.ok || !initJson.ok || !initJson.uploadUrl) {
          patchTaskSlot(task, {
            uploadProgress: null,
            uploadPhase: null,
            statusNote: null,
            error:
              initJson.error ||
              "Could not start upload. Paste a video link instead.",
          });
          if (tasksRef.current[task.slot] === task) {
            tasksRef.current[task.slot] = null;
          }
          return;
        }

        const resolvedContentType =
          initJson.contentType || file.type || "video/mp4";
        patchTaskSlot(task, {
          uploadPhase: "uploading",
          statusNote: null,
          uploadProgress: 1,
        });

        if (initJson.provider === "gdrive" && initJson.uploadToken) {
          const hasRelay = Boolean(
            initJson.chunkRelayUrl && initJson.chunkRelayToken,
          );
          const relayFullUrl = hasRelay
            ? getSubmitApiUrl(initJson.chunkRelayUrl!)
            : undefined;
          const startWithRelay = hasRelay && !initJson.preferDirectFirst;

          // Cache resumable Drive session so tapping Retry resumes from Drive's last committed byte
          resumableSessionsRef.current[task.slot] = {
            fileKey,
            createdAt: Date.now(),
            uploadUrl: initJson.uploadUrl,
            uploadToken: initJson.uploadToken,
            contentType: resolvedContentType,
            relayUrl: relayFullUrl,
            relayToken: initJson.chunkRelayToken,
            preferDirectFirst: Boolean(initJson.preferDirectFirst),
            context,
          };

          const uploaded = await uploadGoogleDriveResumable(
            task,
            startWithRelay ? relayFullUrl! : initJson.uploadUrl,
            file,
            resolvedContentType,
            {
              relayToken: startWithRelay ? initJson.chunkRelayToken : undefined,
              fallbackRelayUrl:
                hasRelay && initJson.preferDirectFirst ? relayFullUrl : undefined,
              fallbackRelayToken:
                hasRelay && initJson.preferDirectFirst
                  ? initJson.chunkRelayToken
                  : undefined,
            },
          );
          if (task.aborted) return;
          let fileId = uploaded.fileId;
          if (!fileId && uploaded.responseText) {
            try {
              const driveResp = JSON.parse(uploaded.responseText) as { id?: string };
              fileId = driveResp.id || "";
            } catch {
              // ignore parse errors
            }
          }
          if (!fileId) {
            patchTaskSlot(task, {
              uploadProgress: null,
              uploadPhase: null,
              statusNote: null,
              error:
                "Upload finished but could not verify the file. Tap Retry to finish.",
            });
            if (tasksRef.current[task.slot] === task) {
              tasksRef.current[task.slot] = null;
            }
            return;
          }
          await finalizeDriveUploadForTask(task, fileId, initJson.uploadToken, {
            fileName: file.name,
            sizeBytes: file.size,
          });
          return;
        }

        if (initJson.provider === "r2" && initJson.publicUrl) {
          let r2Success = false;
          for (let attempt = 0; attempt <= R2_MAX_RETRIES; attempt++) {
            if (task.aborted) return;
            try {
              if (attempt > 0) {
                patchTaskSlot(task, {
                  statusNote: `Reconnecting (${attempt}/${R2_MAX_RETRIES})...`,
                });
              }
              const res = await sendXhrPut(task, {
                url: initJson.uploadUrl,
                body: file,
                contentType: resolvedContentType,
                timeoutMs: R2_MAX_CEILING_MS,
                stallTimeoutMs: R2_STALL_TIMEOUT_MS,
                onChunkProgress: (loaded) => {
                  patchTaskSlot(task, {
                    statusNote: null,
                    uploadedBytes: loaded,
                    uploadProgress:
                      file.size > 0
                        ? Math.max(
                            1,
                            Math.min(98, Math.round((loaded / file.size) * 100)),
                          )
                        : 1,
                  });
                },
              });
              if (task.aborted) return;
              if (res.status >= 200 && res.status < 300) {
                r2Success = true;
                break;
              }
              if (res.status >= 500 || res.status === 429 || res.status === 408) {
                throw new Error(`HTTP_${res.status}`);
              }
              throw new Error(
                "Upload couldn't finish. Check your connection and try again, or paste a link instead.",
              );
            } catch (err) {
              if (err instanceof Error && err.message === "ABORTED") throw err;
              const pausedR2 = await waitForForegroundAndOnline(task, (note) =>
                patchTaskSlot(task, { statusNote: note }),
              );
              if (task.aborted) throw new Error("ABORTED", { cause: err });
              if (pausedR2) {
                attempt = Math.max(-1, attempt - 1);
                continue;
              }
              const isRetryable =
                err instanceof Error &&
                (err.message === "NETWORK_ERROR" ||
                  err.message === "TIMEOUT" ||
                  err.message.startsWith("HTTP_"));
              if (!isRetryable || attempt >= R2_MAX_RETRIES) {
                throw new Error(
                  err instanceof Error &&
                    !err.message.startsWith("HTTP_") &&
                    err.message !== "NETWORK_ERROR" &&
                    err.message !== "TIMEOUT"
                    ? err.message
                    : "Connection dropped while uploading. Check your signal and try again.",
                  { cause: err },
                );
              }
              await new Promise((r) => window.setTimeout(r, 1500 * (attempt + 1)));
            }
          }
          if (r2Success && !task.aborted) {
            const currentSlot = task.slot;
            const latestDur =
              task.durationSec ?? slotsRef.current[currentSlot].durationSec ?? undefined;
            const completedMeta: UploadedClipMeta = {
              url: initJson.publicUrl,
              fileName: file.name,
              sizeBytes: file.size,
              durationSec: latestDur,
            };
            patchTaskSlot(task, {
              uploadPhase: null,
              uploadProgress: null,
              statusNote: null,
              error: null,
            });
            if (tasksRef.current[currentSlot] === task) {
              tasksRef.current[currentSlot] = null;
            }
            onUploadCompleteRef.current?.(currentSlot, completedMeta);
          }
        }
      } catch (err) {
        if (task.aborted || (err instanceof Error && err.message === "ABORTED")) {
          return;
        }
        patchTaskSlot(task, {
          uploadPhase: null,
          uploadProgress: null,
          statusNote: null,
          error:
            err instanceof Error && err.message
              ? err.message
              : "Upload interrupted. Tap Retry to resume.",
        });
        if (tasksRef.current[task.slot] === task) {
          tasksRef.current[task.slot] = null;
        }
      }
    },
    [
      abortTaskForSlot,
      finalizeDriveUploadForTask,
      patchTaskSlot,
      probeLocalClipMetadata,
      queryGoogleDriveResumeOffset,
      sendXhrPut,
      uploadGoogleDriveResumable,
    ],
  );

  const cancelSlotUpload = useCallback(
    (slot: UploadSlotKey) => {
      slotStartSeqRef.current[slot] += 1;
      abortTaskForSlot(slot);
      resumableSessionsRef.current[slot] = null;
      revokeUrlSafe(slotsRef.current[slot].localPreviewUrl);
      setSlots((prev) => ({
        ...prev,
        [slot]: EMPTY_SLOT_UPLOAD_STATE,
      }));
    },
    [abortTaskForSlot],
  );

  const clearSlotError = useCallback((slot: UploadSlotKey) => {
    setSlots((prev) => ({
      ...prev,
      [slot]: {
        ...prev[slot],
        error: null,
      },
    }));
  }, []);

  const retrySlotFinalize = useCallback(
    async (slot: UploadSlotKey): Promise<boolean> => {
      const current = slotsRef.current[slot];
      if (!current.pendingFinalize) return false;
      abortTaskForSlot(slot);
      const task: ActiveUploadTask = {
        id: nextTaskIdRef.current++,
        slot,
        aborted: false,
        xhr: null,
        durationSec: current.durationSec,
      };
      tasksRef.current[slot] = task;
      return finalizeDriveUploadForTask(
        task,
        current.pendingFinalize.fileId,
        current.pendingFinalize.uploadToken,
        {
          fileName: current.fileName || undefined,
          sizeBytes: current.fileSize ?? undefined,
        },
      );
    },
    [abortTaskForSlot, finalizeDriveUploadForTask],
  );

  const retrySlotUpload = useCallback(
    async (slot: UploadSlotKey): Promise<void> => {
      const current = slotsRef.current[slot];
      if (current.pendingFinalize) {
        await retrySlotFinalize(slot);
        return;
      }
      if (!current.file) return;
      await startFileUpload(slot, current.file, lastContextRef.current[slot]);
    },
    [retrySlotFinalize, startFileUpload],
  );

  /**
   * Moves an active (or completed) local video upload session from `from` -> `to`
   * without aborting the live XMLHttpRequest or re-uploading bytes.
   */
  const promoteSlot = useCallback(
    (from: UploadSlotKey, to: UploadSlotKey) => {
      if (from === to) return;
      const fromState = slotsRef.current[from];
      const movingTask = tasksRef.current[from];
      if (!fromState.file && !movingTask && !fromState.localPreviewUrl) {
        return;
      }

      if (tasksRef.current[to] && tasksRef.current[to] !== movingTask) {
        abortTaskForSlot(to);
      }
      if (
        slotsRef.current[to].localPreviewUrl &&
        slotsRef.current[to].localPreviewUrl !== fromState.localPreviewUrl
      ) {
        revokeUrlSafe(slotsRef.current[to].localPreviewUrl);
      }

      tasksRef.current[from] = null;
      tasksRef.current[to] = movingTask;
      resumableSessionsRef.current[to] = resumableSessionsRef.current[from];
      resumableSessionsRef.current[from] = null;
      lastContextRef.current[to] = lastContextRef.current[from];
      lastContextRef.current[from] = undefined;
      if (movingTask) {
        movingTask.slot = to;
      }

      setSlots((prev) => ({
        ...prev,
        [to]: prev[from],
        [from]: EMPTY_SLOT_UPLOAD_STATE,
      }));

      // Re-emit already-detected clip metadata on the destination slot so target form auto-hydrates date/GPS/duration/FPS
      if (
        fromState.detectedRecordedDate ||
        fromState.detectedCoords ||
        fromState.detectedFps ||
        fromState.durationSec
      ) {
        onMetaDetectedRef.current?.(to, {
          recordedDate: fromState.detectedRecordedDate ?? undefined,
          coords: fromState.detectedCoords ?? undefined,
          fps: fromState.detectedFps ?? undefined,
          durationSec: fromState.durationSec ?? undefined,
          sizeBytes: fromState.fileSize ?? undefined,
        });
      }
    },
    [abortTaskForSlot],
  );

  const resetAllUploads = useCallback(() => {
    slotStartSeqRef.current.run += 1;
    slotStartSeqRef.current.course += 1;
    abortTaskForSlot("run");
    abortTaskForSlot("course");
    resumableSessionsRef.current = { run: null, course: null };
    lastContextRef.current = { run: undefined, course: undefined };
    revokeUrlSafe(slotsRef.current.run.localPreviewUrl);
    if (
      slotsRef.current.course.localPreviewUrl &&
      slotsRef.current.course.localPreviewUrl !== slotsRef.current.run.localPreviewUrl
    ) {
      revokeUrlSafe(slotsRef.current.course.localPreviewUrl);
    }
    setSlots({
      run: EMPTY_SLOT_UPLOAD_STATE,
      course: EMPTY_SLOT_UPLOAD_STATE,
    });
  }, [abortTaskForSlot]);

  const buildController = useCallback(
    (slot: UploadSlotKey, slotState: SlotUploadState): SlotUploadController => ({
      state: slotState,
      startFileUpload: (file, context) => startFileUpload(slot, file, context),
      adoptHydratedFile: (file) => adoptHydratedFile(slot, file),
      cancelUpload: () => cancelSlotUpload(slot),
      clearClip: () => cancelSlotUpload(slot),
      clearError: () => clearSlotError(slot),
      retryUpload: () => retrySlotUpload(slot),
      retryFinalize: () => retrySlotFinalize(slot),
    }),
    [
      adoptHydratedFile,
      cancelSlotUpload,
      clearSlotError,
      retrySlotFinalize,
      retrySlotUpload,
      startFileUpload,
    ],
  );

  return {
    runController: buildController("run", slots.run),
    courseController: buildController("course", slots.course),
    runSnap: toUploadProgressSnapshot(slots.run),
    courseSnap: toUploadProgressSnapshot(slots.course),
    promoteSlot,
    resetAllUploads,
  };
}
