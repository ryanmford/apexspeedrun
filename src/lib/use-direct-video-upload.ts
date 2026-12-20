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

const GDRIVE_SMALL_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB (multiple of 256 KiB)
const GDRIVE_LARGE_CHUNK_BYTES = 8 * 1024 * 1024; // 8 MB (multiple of 256 KiB)
const GDRIVE_LARGE_FILE_THRESHOLD = 40 * 1024 * 1024;
const CHUNK_TIMEOUT_MS = 45_000;
const MAX_CHUNK_RETRIES = 5;
const CHUNK_RETRY_DELAYS_MS = [1200, 2500, 4500, 6500, 8500];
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

export async function sniffVideoContainer(file: File): Promise<boolean> {
  if (file.size < 12) return false;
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
      return true;
    }
    if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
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
  retryFinalize: () => Promise<boolean>;
}

/**
 * Modal-root video upload & metadata engine shared across `Log a Run` and `Set a Course`.
 *
 * Key guarantees:
 * 1. Switching between `LOG A RUN` and `SET A COURSE` tabs never unmounts or aborts an in-flight upload.
 * 2. `promoteSlot("run", "course")` or `promoteSlot("course", "run")` seamlessly transfers an active
 *    XHR upload (`0%..99%` or completed `100%`), local preview Blob URL, GPS, date, and native FPS
 *    between tabs without restarting from `0%`.
 * 3. Direct Google Drive uploads fail over instantaneously to `/api/submit/upload-chunk` on chunk-0
 *    CORS/shield blocks instead of burning 23 seconds of retries.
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
  const tasksRef = useRef<Record<UploadSlotKey, ActiveUploadTask | null>>({
    run: null,
    course: null,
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
    ): Promise<{ offset?: number; completedText?: string } | null> => {
      try {
        const probe = await sendXhrPut(task, {
          url: uploadUrl,
          body: null,
          contentRange: `bytes */${total}`,
          relayToken,
          timeoutMs: 12_000,
        });
        if (probe.status >= 200 && probe.status < 300) {
          return { completedText: probe.responseText };
        }
        if (probe.status === 308) {
          const rangeMatch = probe.rangeHeader?.match(/bytes=0-(\d+)/i);
          return {
            offset: rangeMatch?.[1] ? Number(rangeMatch[1]) + 1 : undefined,
          };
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
      },
    ): Promise<string> => {
      const total = file.size;
    let activeUrl = initialUploadUrl;
    let activeRelayToken = options.relayToken;
    let switchedToFallbackRelay = false;

    let offset = 0;

    while (offset < total) {
      if (task.aborted) throw new Error("ABORTED");
      // Relay mode keeps chunks <= 4 MB (well under server 12 MB body limit & faster Render proxy flush);
      // direct browser-to-Google-Drive uses 8 MB chunks on >= 40 MB files for maximum wire speed.
      const chunkSize = activeRelayToken
        ? GDRIVE_SMALL_CHUNK_BYTES
        : total >= GDRIVE_LARGE_FILE_THRESHOLD
          ? GDRIVE_LARGE_CHUNK_BYTES
          : GDRIVE_SMALL_CHUNK_BYTES;
      const end = Math.min(offset + chunkSize, total);
      const chunk = file.slice(offset, end);
      const contentRange = `bytes ${offset}-${end - 1}/${total}`;
      let attempt = 0;
      let chunkDone = false;

      while (!chunkDone) {
        if (task.aborted) throw new Error("ABORTED");
        try {
          const res = await sendXhrPut(task, {
            url: activeUrl,
            body: chunk,
            contentType,
            contentRange,
            relayToken: activeRelayToken,
            onChunkProgress: (loaded) => {
              const overall = Math.min(total, offset + loaded);
              patchTaskSlot(task, {
                uploadedBytes: overall,
                uploadProgress: Math.max(
                  1,
                  Math.min(97, Math.round((overall / total) * 100)),
                ),
              });
            },
          });

          if (res.status >= 200 && res.status < 300) {
            patchTaskSlot(task, { uploadedBytes: total, statusNote: null });
            return res.responseText;
          }
          if (res.status === 308) {
            const rangeMatch = res.rangeHeader?.match(/bytes=0-(\d+)/i);
            offset = rangeMatch?.[1] ? Number(rangeMatch[1]) + 1 : end;
            patchTaskSlot(task, {
              uploadedBytes: offset,
              uploadProgress: Math.max(
                1,
                Math.min(97, Math.round((offset / total) * 100)),
              ),
              statusNote: null,
            });
            chunkDone = true;
            continue;
          }
          if (res.status >= 500 || res.status === 429 || res.status === 408) {
            throw new Error(`HTTP_${res.status}`);
          }
          throw new Error(
            "Upload couldn't finish. Check your connection and try again, or paste a link instead.",
          );
        } catch (err) {
          if (err instanceof Error && err.message === "ABORTED") throw err;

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
              if (probed?.completedText) {
                patchTaskSlot(task, { uploadedBytes: total, statusNote: null });
                return probed.completedText;
              }
              if (typeof probed?.offset === "number" && probed.offset > offset) {
                offset = probed.offset;
                patchTaskSlot(task, {
                  uploadedBytes: offset,
                  uploadProgress: Math.max(
                    1,
                    Math.min(97, Math.round((offset / total) * 100)),
                  ),
                });
              }
            }
            // Re-slice at 4 MB relay chunk size immediately without counting as a failed retry or sleeping
            break;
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
                : "Connection dropped while uploading. Check your signal and try again.",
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
          if (probed?.completedText) {
            patchTaskSlot(task, { uploadedBytes: total, statusNote: null });
            return probed.completedText;
          }
          if (typeof probed?.offset === "number" && probed.offset > offset) {
            offset = probed.offset;
            patchTaskSlot(task, {
              uploadedBytes: offset,
              uploadProgress: Math.max(
                1,
                Math.min(97, Math.round((offset / total) * 100)),
              ),
            });
            chunkDone = true;
          }
        }
      }
    }
    throw new Error("Upload ended without confirmation. Please try again.");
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
          await new Promise((r) => window.setTimeout(r, 1400 * attempt));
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
      abortTaskForSlot(slot);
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
      const caps = capabilitiesRef.current;
      const capsLoading = capabilitiesLoadingRef.current;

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
      const validContainer = await sniffVideoContainer(file);
      if (!validContainer) {
        setValidationErr(
          "File does not look like a playable video clip. Pick an MP4, MOV, or WebM from your camera roll.",
        );
        return;
      }

      abortTaskForSlot(slot);
      revokeUrlSafe(slotsRef.current[slot].localPreviewUrl);

      const objUrl = URL.createObjectURL(file);
      const shouldDirectUpload = caps.directUpload || capsLoading;
      const task: ActiveUploadTask = {
        id: nextTaskIdRef.current++,
        slot,
        aborted: false,
        xhr: null,
        durationSec: null,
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
          uploadPhase: shouldDirectUpload ? "init" : null,
          uploadProgress: shouldDirectUpload ? 0 : null,
          statusNote: shouldDirectUpload ? "Starting upload..." : null,
        },
      }));

      probeLocalClipMetadata(slot, file, objUrl, shouldDirectUpload ? task : null);

      if (!shouldDirectUpload) {
        return;
      }

      try {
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
          revokeUrlSafe(slotsRef.current[task.slot].localPreviewUrl);
          patchTaskSlot(task, {
            localPreviewUrl: null,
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

          const uploadedResponseText = await uploadGoogleDriveResumable(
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
          let fileId = "";
          try {
            const driveResp = JSON.parse(uploadedResponseText) as { id?: string };
            fileId = driveResp.id || "";
          } catch {
            // ignore parse errors
          }
          if (!fileId) {
            revokeUrlSafe(slotsRef.current[task.slot].localPreviewUrl);
            patchTaskSlot(task, {
              localPreviewUrl: null,
              uploadProgress: null,
              uploadPhase: null,
              statusNote: null,
              error:
                "Upload finished but could not verify the file. Please try again.",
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
        revokeUrlSafe(slotsRef.current[task.slot].localPreviewUrl);
        patchTaskSlot(task, {
          localPreviewUrl: null,
          uploadPhase: null,
          uploadProgress: null,
          statusNote: null,
          error:
            err instanceof Error && err.message
              ? err.message
              : "Upload interrupted. Check your connection and try again.",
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
      sendXhrPut,
      uploadGoogleDriveResumable,
    ],
  );

  const cancelSlotUpload = useCallback(
    (slot: UploadSlotKey) => {
      abortTaskForSlot(slot);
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
    [finalizeDriveUploadForTask],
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
    abortTaskForSlot("run");
    abortTaskForSlot("course");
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
      retryFinalize: () => retrySlotFinalize(slot),
    }),
    [
      adoptHydratedFile,
      cancelSlotUpload,
      clearSlotError,
      retrySlotFinalize,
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
