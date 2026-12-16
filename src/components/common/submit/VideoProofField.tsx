import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ClipboardPaste,
  Clock,
  ExternalLink,
  Film,
  Link2,
  Loader2,
  Play,
  RotateCcw,
  UploadCloud,
  X,
} from "lucide-react";
import { CONFIG, cn } from "../../../lib/asr-utils";
import {
  createTimeoutSignal,
  extractFirstUrlFromText,
  getSubmitApiUrl,
  getSubmitRequestTimeoutMs,
  parseMediaTimestampSeconds,
  validateAndNormalizeVideoUrl,
  type UploadedClipMeta,
} from "../../../lib/submission-utils";
import { extractVideoFileMetadata } from "../../../lib/video-metadata";
import type {
  UploadCapabilities,
  UploadProgressSnapshot,
  VideoMetaDetected,
} from "./types";

const GDRIVE_SMALL_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB (multiple of 256 KiB)
const GDRIVE_LARGE_CHUNK_BYTES = 8 * 1024 * 1024; // 8 MB (multiple of 256 KiB)
const GDRIVE_LARGE_FILE_THRESHOLD = 40 * 1024 * 1024;
const CHUNK_TIMEOUT_MS = 45_000;
const MAX_CHUNK_RETRIES = 5;
const CHUNK_RETRY_DELAYS_MS = [1200, 2500, 4500, 6500, 8500];
const R2_MAX_RETRIES = 3;
const R2_STALL_TIMEOUT_MS = 45_000;
const R2_MAX_CEILING_MS = 10 * 60_000;

type UploadPhase = "init" | "uploading" | "finalizing" | null;

export interface VideoProofFieldProps {
  id: string;
  label: string;
  urlValue: string;
  onUrlChange: (next: string) => void;
  startAtText: string;
  onStartAtChange: (next: string) => void;
  capabilities: UploadCapabilities;
  capabilitiesLoading?: boolean;
  uploadedClipMeta?: UploadedClipMeta | null;
  onUploadedClipMetaChange?: (next: UploadedClipMeta | null) => void;
  onVideoMetaDetected?: (meta: VideoMetaDetected) => void;
  onLocalFileChange?: (file: File | null) => void;
  onVideoDurationChange?: (durationSec: number | null) => void;
  onUploadingChange?: (uploading: boolean) => void;
  onUploadProgressSnapshot?: (snapshot: UploadProgressSnapshot) => void;
  onUploadErrorChange?: (error: string | null) => void;
  cancelSignal?: number;
  onPreviewVideo?: (url: string, title?: string) => void;
  courseContext?: string;
  playerContext?: string;
  initialFile?: File | null;
  onInitialFileConsumed?: () => void;
  filmingHint?: string;
  isDark: boolean;
  inputCls: string;
  labelCls: string;
  bodyTextCls: string;
}

function formatFileSizeMb(bytes?: number | null): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  return mb >= 10 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
}

function formatDurationShort(sec?: number | null): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return "";
  const rounded = Math.round(sec);
  const mins = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return mins > 0 ? `${mins}:${String(rem).padStart(2, "0")}` : `${rem}s`;
}

function isLikelyVideoFile(file: File): boolean {
  const mime = (file.type || "").toLowerCase();
  if (mime.startsWith("video/")) return true;
  if (!mime || mime === "application/octet-stream") {
    return /\.(mp4|mov|m4v|webm|3gp|3g2)$/i.test(file.name || "");
  }
  return false;
}

async function sniffVideoContainer(file: File): Promise<boolean> {
  if (file.size < 12) return false;
  try {
    const buf = await file.slice(0, 16).arrayBuffer();
    const b = new Uint8Array(buf);
    // ISO BMFF / QuickTime (`ftyp`, `moov`, `mdat`, `wide`, `free`, `skip`)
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
    // WebM / Matroska EBML header (1A 45 DF A3)
    if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

export function VideoProofField({
  id,
  label,
  urlValue,
  onUrlChange,
  startAtText,
  onStartAtChange,
  capabilities,
  capabilitiesLoading = false,
  uploadedClipMeta,
  onUploadedClipMetaChange,
  onVideoMetaDetected,
  onLocalFileChange,
  onVideoDurationChange,
  onUploadingChange,
  onUploadProgressSnapshot,
  onUploadErrorChange,
  cancelSignal,
  onPreviewVideo,
  courseContext,
  playerContext,
  initialFile,
  onInitialFileConsumed,
  filmingHint = "Keep start contact, checkpoints, and stop contact in one uncut frame.",
  isDark,
  inputCls,
  labelCls,
  bodyTextCls,
}: VideoProofFieldProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeXhrRef = useRef<XMLHttpRequest | null>(null);
  const abortedRef = useRef(false);
  const localPreviewUrlRef = useRef<string | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const durationRef = useRef<number | null>(null);
  const consumedInitialFileRef = useRef<File | null>(null);
  const prevCancelSignalRef = useRef<number | undefined>(cancelSignal);

  const [uploadPhase, setUploadPhase] = useState<UploadPhase>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadedBytes, setUploadedBytes] = useState<number>(0);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(
    uploadedClipMeta?.fileName || null,
  );
  const [uploadedFileSize, setUploadedFileSize] = useState<number | null>(
    uploadedClipMeta?.sizeBytes ?? null,
  );
  const [videoDurationSec, setVideoDurationSec] = useState<number | null>(
    uploadedClipMeta?.durationSec ?? null,
  );
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);
  const [showInlinePreview, setShowInlinePreview] = useState(false);
  const [uploadStatusNote, setUploadStatusNote] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [pendingFinalize, setPendingFinalize] = useState<{
    fileId: string;
    uploadToken: string;
  } | null>(null);
  const [showLinkInput, setShowLinkInput] = useState<boolean>(
    () => Boolean(urlValue && !uploadedClipMeta),
  );
  const [showTimestamp, setShowTimestamp] = useState<boolean>(() => Boolean(startAtText));
  const [showPhoneHelper, setShowPhoneHelper] = useState(false);
  const [isExpandingPreview, setIsExpandingPreview] = useState(false);

  durationRef.current = videoDurationSec;
  localPreviewUrlRef.current = localPreviewUrl;

  const isUploading = uploadPhase !== null;

  const onUploadingChangeRef = useRef(onUploadingChange);
  onUploadingChangeRef.current = onUploadingChange;
  const onUploadProgressSnapshotRef = useRef(onUploadProgressSnapshot);
  onUploadProgressSnapshotRef.current = onUploadProgressSnapshot;
  const onVideoDurationChangeRef = useRef(onVideoDurationChange);
  onVideoDurationChangeRef.current = onVideoDurationChange;

  useEffect(() => {
    onUploadingChangeRef.current?.(isUploading);
  }, [isUploading]);

  useEffect(() => {
    onUploadProgressSnapshotRef.current?.({
      isUploading,
      progress: uploadProgress,
      phase: uploadPhase,
      fileName: uploadedFileName,
    });
  }, [isUploading, uploadProgress, uploadPhase, uploadedFileName]);

  useEffect(() => {
    onVideoDurationChangeRef.current?.(videoDurationSec);
  }, [videoDurationSec]);

  const setUploadErrorSynced = (msg: string | null) => {
    setUploadError(msg);
    onUploadErrorChange?.(msg);
  };

  const releaseWakeLock = async () => {
    const lock = wakeLockRef.current;
    wakeLockRef.current = null;
    if (lock) {
      try {
        await lock.release();
      } catch {
        // ignore wakeLock release errors
      }
    }
  };

  const requestWakeLock = async () => {
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
      };
      if (nav.wakeLock?.request) {
        wakeLockRef.current = await nav.wakeLock.request("screen");
      }
    } catch {
      // ignore unsupported or denied wakeLock
    }
  };

  const clearLocalClipState = () => {
    if (localPreviewUrlRef.current) {
      try {
        URL.revokeObjectURL(localPreviewUrlRef.current);
      } catch {
        // ignore
      }
      localPreviewUrlRef.current = null;
    }
    setLocalPreviewUrl(null);
    setShowInlinePreview(false);
  };

  useEffect(() => {
    return () => {
      abortedRef.current = true;
      if (activeXhrRef.current) {
        try {
          activeXhrRef.current.abort();
        } catch {
          // ignore
        }
        activeXhrRef.current = null;
      }
      if (localPreviewUrlRef.current) {
        try {
          URL.revokeObjectURL(localPreviewUrlRef.current);
        } catch {
          // ignore
        }
      }
      void releaseWakeLock();
    };
  }, []);

  const parsedStartSec = useMemo(
    () => parseMediaTimestampSeconds(startAtText),
    [startAtText],
  );

  const validation = useMemo(() => {
    if (!urlValue.trim()) return null;
    return validateAndNormalizeVideoUrl(
      urlValue,
      parsedStartSec,
      capabilities.publicOrigin,
    );
  }, [urlValue, parsedStartSec, capabilities.publicOrigin]);

  const isUploadedClip = Boolean(
    uploadedClipMeta &&
      urlValue.trim() &&
      urlValue.trim() === uploadedClipMeta.url,
  );

  // Auto-expand Instagram /share/... links in background when pasted
  useEffect(() => {
    if (!validation?.ok || !validation.needsCanonicalExpand) return;
    let cancelled = false;
    (async () => {
      try {
        const resp = await fetch(getSubmitApiUrl("/api/submit/expand-video"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: validation.normalizedUrl }),
          signal: createTimeoutSignal(8000),
        });
        const json = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          normalizedUrl?: string;
        } | null;
        if (!cancelled && resp.ok && json?.ok && json.normalizedUrl) {
          onUrlChange(json.normalizedUrl);
        }
      } catch {
        // keep original share URL if offline/static
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [validation, onUrlChange]);

  const sendXhrPut = (params: {
    url: string;
    body: Blob | null;
    contentType?: string;
    contentRange?: string;
    relayToken?: string;
    timeoutMs?: number;
    stallTimeoutMs?: number;
    onChunkProgress?: (loaded: number) => void;
  }): Promise<{ status: number; responseText: string; rangeHeader: string | null }> => {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      activeXhrRef.current = xhr;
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
        activeXhrRef.current = null;
        resolve({
          status: xhr.status,
          responseText: xhr.responseText || "",
          rangeHeader: xhr.getResponseHeader("Range"),
        });
      };

      xhr.onerror = () => {
        clearStallTimer();
        activeXhrRef.current = null;
        reject(new Error("NETWORK_ERROR"));
      };

      xhr.ontimeout = () => {
        clearStallTimer();
        activeXhrRef.current = null;
        reject(new Error("TIMEOUT"));
      };

      xhr.onabort = () => {
        clearStallTimer();
        activeXhrRef.current = null;
        reject(new Error(timedOutByStall && !abortedRef.current ? "TIMEOUT" : "ABORTED"));
      };

      resetStallTimer();
      xhr.send(params.body);
    });
  };

  const queryGoogleDriveResumeOffset = async (
    uploadUrl: string,
    total: number,
    relayToken?: string,
  ): Promise<{ offset?: number; completedText?: string } | null> => {
    try {
      const probe = await sendXhrPut({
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
        return { offset: rangeMatch?.[1] ? Number(rangeMatch[1]) + 1 : undefined };
      }
      return null;
    } catch {
      return null;
    }
  };

  const uploadGoogleDriveResumable = async (
    uploadUrl: string,
    file: File,
    contentType: string,
    relayToken?: string,
  ): Promise<string> => {
    const total = file.size;
    const chunkSize =
      total >= GDRIVE_LARGE_FILE_THRESHOLD ? GDRIVE_LARGE_CHUNK_BYTES : GDRIVE_SMALL_CHUNK_BYTES;
    let offset = 0;

    while (offset < total) {
      if (abortedRef.current) throw new Error("ABORTED");
      const end = Math.min(offset + chunkSize, total);
      const chunk = file.slice(offset, end);
      const contentRange = `bytes ${offset}-${end - 1}/${total}`;
      let attempt = 0;
      let chunkDone = false;

      while (!chunkDone) {
        if (abortedRef.current) throw new Error("ABORTED");
        try {
          const res = await sendXhrPut({
            url: uploadUrl,
            body: chunk,
            contentType,
            contentRange,
            relayToken,
            onChunkProgress: (loaded) => {
              const overall = Math.min(total, offset + loaded);
              setUploadedBytes(overall);
              setUploadProgress(Math.max(1, Math.min(97, Math.round((overall / total) * 100))));
            },
          });

          if (res.status >= 200 && res.status < 300) {
            setUploadedBytes(total);
            setUploadStatusNote(null);
            return res.responseText;
          }
          if (res.status === 308) {
            setUploadStatusNote(null);
            const rangeMatch = res.rangeHeader?.match(/bytes=0-(\d+)/i);
            offset = rangeMatch?.[1] ? Number(rangeMatch[1]) + 1 : end;
            setUploadedBytes(offset);
            setUploadProgress(Math.max(1, Math.min(97, Math.round((offset / total) * 100))));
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
          setUploadStatusNote(`Reconnecting (${attempt}/${MAX_CHUNK_RETRIES})...`);
          await new Promise((r) => window.setTimeout(r, delayMs));
          if (abortedRef.current) throw new Error("ABORTED", { cause: err });

          const probed = await queryGoogleDriveResumeOffset(uploadUrl, total, relayToken);
          if (probed?.completedText) {
            setUploadedBytes(total);
            setUploadStatusNote(null);
            return probed.completedText;
          }
          if (typeof probed?.offset === "number" && probed.offset > offset) {
            offset = probed.offset;
            setUploadedBytes(offset);
            setUploadProgress(Math.max(1, Math.min(97, Math.round((offset / total) * 100))));
            chunkDone = true;
          }
        }
      }
    }
    throw new Error("Upload ended without confirmation. Please try again.");
  };

  const finalizeDriveUploadWithRetry = async (
    fileId: string,
    uploadToken: string,
    metaSeed: { fileName?: string; sizeBytes?: number },
  ): Promise<boolean> => {
    setUploadPhase("finalizing");
    setUploadProgress(99);
    setUploadStatusNote("Finishing up...");
    setUploadErrorSynced(null);

    let lastError = "Could not finalize uploaded clip. Tap Retry below.";
    for (let attempt = 1; attempt <= 3; attempt++) {
      if (abortedRef.current) return false;
      try {
        if (attempt > 1) {
          setUploadStatusNote(`Finishing up (retry ${attempt}/3)...`);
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
          setPendingFinalize(null);
          onUploadedClipMetaChange?.({
            url: doneJson.publicUrl,
            fileName: metaSeed.fileName,
            sizeBytes: metaSeed.sizeBytes,
            durationSec: durationRef.current ?? undefined,
            uploadToken,
          });
          onUrlChange(doneJson.publicUrl);
          setUploadPhase(null);
          setUploadProgress(null);
          setUploadStatusNote(null);
          setShowLinkInput(false);
          void releaseWakeLock();
          return true;
        }
        if (doneJson.error) lastError = doneJson.error;
        if (doneResp.status >= 400 && doneResp.status < 500 && doneResp.status !== 408 && doneResp.status !== 429) {
          break;
        }
      } catch {
        // retry transient network errors
      }
      if (attempt < 3) {
        await new Promise((r) => window.setTimeout(r, 1400 * attempt));
      }
    }

    setPendingFinalize({ fileId, uploadToken });
    setUploadPhase(null);
    setUploadProgress(null);
    setUploadStatusNote(null);
    setUploadErrorSynced(lastError);
    void releaseWakeLock();
    return false;
  };

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setUploadErrorSynced(null);
    setUploadStatusNote(null);
    setPendingFinalize(null);
    setShowInlinePreview(false);

    if (!isLikelyVideoFile(file)) {
      setUploadErrorSynced("Choose a video file (MP4, MOV, or WebM).");
      return;
    }
    if (file.size > capabilities.maxBytes) {
      setUploadErrorSynced(
        `Clip is ${formatFileSizeMb(file.size)} (limit ${capabilities.maxMb} MB). Trim dead walk-up time in Photos — raw 10–30s runs upload fast.`,
      );
      return;
    }
    const validContainer = await sniffVideoContainer(file);
    if (!validContainer) {
      setUploadErrorSynced(
        "File does not look like a playable video clip. Pick an MP4, MOV, or WebM from your camera roll.",
      );
      return;
    }

    abortedRef.current = false;
    if (localPreviewUrlRef.current) {
      URL.revokeObjectURL(localPreviewUrlRef.current);
    }
    const objUrl = URL.createObjectURL(file);
    setLocalPreviewUrl(objUrl);
    setUploadedFileName(file.name);
    setUploadedFileSize(file.size);
    setUploadedBytes(0);
    setVideoDurationSec(null);
    onLocalFileChange?.(file);

    // Extract recording date + GPS from MP4/MOV header in parallel
    void extractVideoFileMetadata(file).then((meta) => {
      if (abortedRef.current) return;
      if (meta.recordedDate || meta.coords) {
        onVideoMetaDetected?.({
          ...meta,
          sizeBytes: file.size,
        });
      }
    });

    // Probe local clip duration via detached <video>
    const probeVideo = document.createElement("video");
    probeVideo.preload = "metadata";
    probeVideo.muted = true;
    probeVideo.playsInline = true;
    probeVideo.onloadedmetadata = () => {
      if (!abortedRef.current && Number.isFinite(probeVideo.duration) && probeVideo.duration > 0) {
        setVideoDurationSec(probeVideo.duration);
        onVideoMetaDetected?.({ durationSec: probeVideo.duration, sizeBytes: file.size });
      }
      probeVideo.removeAttribute("src");
      probeVideo.load();
    };
    probeVideo.onerror = () => {
      probeVideo.removeAttribute("src");
      probeVideo.load();
    };
    probeVideo.src = objUrl;

    if (!capabilities.directUpload) {
      setShowLinkInput(true);
      setShowPhoneHelper(true);
      return;
    }

    setUploadPhase("init");
    setUploadProgress(0);
    setUploadStatusNote("Starting upload...");

    await requestWakeLock();

    try {
      type UploadInitResponse = {
        ok?: boolean;
        provider?: "r2" | "gdrive";
        uploadUrl?: string;
        publicUrl?: string;
        uploadToken?: string;
        chunkRelayUrl?: string;
        chunkRelayToken?: string;
        contentType?: string;
        error?: string;
      };

      const initPayload = JSON.stringify({
        contentType: file.type || "",
        fileName: file.name || "",
        sizeBytes: file.size,
        course: courseContext || "",
        player: playerContext || "",
      });

      let initResp: Response | null = null;
      let initJson: UploadInitResponse = {};
      const initTimeoutMs = getSubmitRequestTimeoutMs(30_000, 65_000);

      for (let initAttempt = 1; initAttempt <= 2; initAttempt++) {
        if (abortedRef.current) return;
        try {
          if (initAttempt > 1) {
            setUploadStatusNote("Waking upload server...");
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
          if (!initResp.ok && isTransientGateway && !isExplicitUnavailable && initAttempt < 2) {
            await new Promise((r) => window.setTimeout(r, 1500));
            continue;
          }
          break;
        } catch (initErr) {
          if (abortedRef.current) return;
          if (initAttempt < 2) {
            setUploadStatusNote("Waking upload server...");
            await new Promise((r) => window.setTimeout(r, 1500));
            continue;
          }
          throw initErr;
        }
      }

      if (abortedRef.current) return;
      if (!initResp || !initResp.ok || !initJson.ok || !initJson.uploadUrl) {
        clearLocalClipState();
        setUploadProgress(null);
        setUploadPhase(null);
        setUploadStatusNote(null);
        setShowLinkInput(true);
        setUploadErrorSynced(initJson.error || "Could not start upload. Paste a video link instead.");
        void releaseWakeLock();
        return;
      }

      const resolvedContentType = initJson.contentType || file.type || "video/mp4";
      setUploadPhase("uploading");
      setUploadStatusNote(null);
      setUploadProgress(1);

      if (initJson.provider === "gdrive" && initJson.uploadToken) {
        const useServerChunkRelay = Boolean(initJson.chunkRelayUrl && initJson.chunkRelayToken);
        const targetUploadUrl = useServerChunkRelay
          ? getSubmitApiUrl(initJson.chunkRelayUrl!)
          : initJson.uploadUrl;
        const uploadedResponseText = await uploadGoogleDriveResumable(
          targetUploadUrl,
          file,
          resolvedContentType,
          useServerChunkRelay ? initJson.chunkRelayToken : undefined,
        );
        if (abortedRef.current) return;
        let fileId = "";
        try {
          const driveResp = JSON.parse(uploadedResponseText) as { id?: string };
          fileId = driveResp.id || "";
        } catch {
          // ignore parse errors
        }
        if (!fileId) {
          clearLocalClipState();
          setUploadProgress(null);
          setUploadPhase(null);
          setUploadStatusNote(null);
          setUploadErrorSynced("Upload finished but could not verify the file. Please try again.");
          void releaseWakeLock();
          return;
        }
        await finalizeDriveUploadWithRetry(fileId, initJson.uploadToken, {
          fileName: file.name,
          sizeBytes: file.size,
        });
        return;
      }

      if (initJson.provider === "r2" && initJson.publicUrl) {
        let r2Success = false;
        for (let attempt = 0; attempt <= R2_MAX_RETRIES; attempt++) {
          if (abortedRef.current) return;
          try {
            if (attempt > 0) {
              setUploadStatusNote(`Reconnecting (${attempt}/${R2_MAX_RETRIES})...`);
            }
            const res = await sendXhrPut({
              url: initJson.uploadUrl,
              body: file,
              contentType: resolvedContentType,
              timeoutMs: R2_MAX_CEILING_MS,
              stallTimeoutMs: R2_STALL_TIMEOUT_MS,
              onChunkProgress: (loaded) => {
                setUploadStatusNote(null);
                setUploadedBytes(loaded);
                if (file.size > 0) {
                  setUploadProgress(
                    Math.max(1, Math.min(98, Math.round((loaded / file.size) * 100))),
                  );
                }
              },
            });
            if (abortedRef.current) return;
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
        if (r2Success && !abortedRef.current) {
          onUploadedClipMetaChange?.({
            url: initJson.publicUrl,
            fileName: file.name,
            sizeBytes: file.size,
            durationSec: durationRef.current ?? undefined,
          });
          onUrlChange(initJson.publicUrl);
          setUploadPhase(null);
          setUploadProgress(null);
          setUploadStatusNote(null);
          setShowLinkInput(false);
          void releaseWakeLock();
          return;
        }
      }
    } catch (err) {
      if (abortedRef.current || (err instanceof Error && err.message === "ABORTED")) {
        return;
      }
      clearLocalClipState();
      setUploadPhase(null);
      setUploadProgress(null);
      setUploadStatusNote(null);
      setUploadErrorSynced(
        err instanceof Error && err.message
          ? err.message
          : "Upload interrupted. Check your connection and try again.",
      );
      void releaseWakeLock();
    }
  };

  // Auto-ingest video file handed off from `/lab` (`ASRStopwatchTool`)
  const handleFileRef = useRef(handleFileSelected);
  handleFileRef.current = handleFileSelected;

  useEffect(() => {
    if (!initialFile || capabilitiesLoading) return;
    if (consumedInitialFileRef.current === initialFile) return;
    consumedInitialFileRef.current = initialFile;
    onInitialFileConsumed?.();
    void handleFileRef.current(initialFile);
  }, [initialFile, capabilitiesLoading, onInitialFileConsumed]);

  const handleCancelUpload = () => {
    abortedRef.current = true;
    if (activeXhrRef.current) {
      try {
        activeXhrRef.current.abort();
      } catch {
        // ignore
      }
      activeXhrRef.current = null;
    }
    clearLocalClipState();
    onLocalFileChange?.(null);
    setVideoDurationSec(null);
    setUploadPhase(null);
    setUploadProgress(null);
    setUploadStatusNote(null);
    setPendingFinalize(null);
    void releaseWakeLock();
  };

  const cancelUploadRef = useRef(handleCancelUpload);
  cancelUploadRef.current = handleCancelUpload;

  useEffect(() => {
    if (
      cancelSignal !== undefined &&
      prevCancelSignalRef.current !== undefined &&
      cancelSignal !== prevCancelSignalRef.current
    ) {
      cancelUploadRef.current();
    }
    prevCancelSignalRef.current = cancelSignal;
  }, [cancelSignal]);

  const handleClearUploadedClip = () => {
    clearLocalClipState();
    onLocalFileChange?.(null);
    onUploadedClipMetaChange?.(null);
    onUrlChange("");
    setUploadedFileName(null);
    setUploadedFileSize(null);
    setVideoDurationSec(null);
    setUploadErrorSynced(null);
    setPendingFinalize(null);
  };

  const handlePasteFromClipboard = async () => {
    try {
      if (!navigator.clipboard?.readText) return;
      const text = await navigator.clipboard.readText();
      const extracted = extractFirstUrlFromText(text) || text.trim();
      if (extracted) {
        onUrlChange(extracted);
        setShowLinkInput(true);
      }
    } catch {
      // clipboard permission denied — user can paste manually
    }
  };

  const handleTestPreview = async () => {
    if (!validation?.ok) return;
    if (localPreviewUrl) {
      setShowInlinePreview((v) => !v);
      return;
    }
    if (validation.needsCanonicalExpand) {
      setIsExpandingPreview(true);
      try {
        const resp = await fetch(getSubmitApiUrl("/api/submit/expand-video"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: validation.normalizedUrl }),
          signal: createTimeoutSignal(8000),
        });
        const json = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          normalizedUrl?: string;
        } | null;
        if (resp.ok && json?.ok && json.normalizedUrl) {
          onUrlChange(json.normalizedUrl);
          onPreviewVideo?.(json.normalizedUrl, label);
          return;
        }
      } catch {
        // fall through
      } finally {
        setIsExpandingPreview(false);
      }
    }
    onPreviewVideo?.(validation.normalizedUrl, label);
  };

  const surfaceCls = isDark
    ? "bg-zinc-900/70 border-white/[0.08]"
    : "bg-zinc-50 border-black/[0.08]";

  const hasValidLink = Boolean(validation?.ok);
  const showUploadDropzone =
    capabilities.directUpload && !isUploading && !isUploadedClip && !showLinkInput && !hasValidLink;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className={labelCls}>
          {label}
        </label>
        {capabilities.directUpload && !isUploading && !isUploadedClip && (
          <button
            type="button"
            onClick={() => setShowLinkInput((v) => !v)}
            className="min-h-[36px] px-1 text-[11px] font-mono font-bold uppercase tracking-wider text-orange-500 hover:underline inline-flex items-center gap-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded"
          >
            {showLinkInput ? (
              <>
                <UploadCloud size={13} />
                <span>Upload Clip</span>
              </>
            ) : (
              <>
                <Link2 size={13} />
                <span>Paste Link</span>
              </>
            )}
          </button>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="video/mp4,video/quicktime,video/webm,video/x-m4v,video/3gpp,video/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFileSelected(f);
          e.target.value = "";
        }}
      />

      {/* Primary Camera Roll Upload Dropzone */}
      {showUploadDropzone && (
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className={cn(
            "w-full min-h-[84px] rounded-2xl border-2 border-dashed px-4 py-3.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
            isDark
              ? "bg-orange-500/[0.07] border-orange-500/35 hover:bg-orange-500/[0.12] hover:border-orange-500/55"
              : "bg-orange-50/80 border-orange-500/35 hover:bg-orange-100/70 hover:border-orange-500/55",
          )}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-orange-600 text-white flex items-center justify-center shrink-0">
              <UploadCloud size={20} />
            </div>
            <div className="min-w-0">
              <div className="font-display text-sm font-black uppercase tracking-tight">
                Pick Video From Camera Roll
              </div>
              <div className={cn("text-xs truncate", bodyTextCls)}>
                Raw uncut take · MP4 or MOV up to {capabilities.maxMb} MB
              </div>
            </div>
          </div>
          <span className="font-mono text-xs font-black uppercase text-orange-500 shrink-0">
            CHOOSE →
          </span>
        </button>
      )}

      {/* Active Upload Progress Card */}
      {isUploading && (
        <div
          className={cn(
            "rounded-2xl border p-3 space-y-2",
            isDark
              ? "bg-orange-500/[0.08] border-orange-500/35"
              : "bg-orange-50 border-orange-300",
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Loader2 size={16} className="animate-spin text-orange-500 shrink-0" />
              <div className="min-w-0">
                <div className="font-mono text-xs font-black uppercase tracking-wider truncate tabular-nums">
                  {uploadStatusNote ||
                    (uploadPhase === "finalizing"
                      ? "Finalizing video..."
                      : `Uploading clip · ${uploadProgress ?? 0}%`)}
                </div>
                <div className={cn("text-[11px] truncate tabular-nums", bodyTextCls)}>
                  {uploadedFileName || "run.mp4"}
                  {uploadedFileSize
                    ? ` · ${formatFileSizeMb(uploadedBytes)} / ${formatFileSizeMb(uploadedFileSize)}`
                    : ""}
                  {videoDurationSec ? ` · ${formatDurationShort(videoDurationSec)}` : ""}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCancelUpload}
              aria-label="Cancel video upload"
              className={cn(
                "min-h-[40px] px-2.5 rounded-lg border font-mono text-[10px] font-black uppercase tracking-wider shrink-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                isDark
                  ? "bg-zinc-900 border-white/15 text-zinc-200 hover:bg-zinc-800"
                  : "bg-white border-black/15 text-zinc-800 hover:bg-zinc-100",
              )}
            >
              Cancel
            </button>
          </div>
          <div
            className={cn(
              "h-1.5 w-full rounded-full overflow-hidden",
              isDark ? "bg-zinc-900" : "bg-orange-200/60",
            )}
          >
            <div
              className="h-full bg-orange-500 transition-all duration-200 rounded-full"
              style={{ width: `${Math.max(4, uploadProgress ?? 4)}%` }}
            />
          </div>
        </div>
      )}

      {/* Completed Direct Upload Summary Card */}
      {!isUploading && isUploadedClip && (
        <div className="space-y-2">
          <div
            className={cn(
              "rounded-2xl border px-3.5 py-2.5 flex items-center justify-between gap-2",
              isDark
                ? "bg-emerald-500/10 border-emerald-500/30"
                : "bg-emerald-50 border-emerald-200",
            )}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <CheckCircle2 size={18} className="text-emerald-500 shrink-0" />
              <div className="min-w-0">
                <div className="font-mono text-xs font-black uppercase tracking-wider text-emerald-500 truncate">
                  Video Uploaded &amp; Ready
                </div>
                <div className={cn("text-[11px] truncate", bodyTextCls)}>
                  {uploadedFileName || uploadedClipMeta?.fileName || "Uploaded video"}
                  {uploadedFileSize || uploadedClipMeta?.sizeBytes
                    ? ` · ${formatFileSizeMb(uploadedFileSize ?? uploadedClipMeta?.sizeBytes)}`
                    : ""}
                  {videoDurationSec || uploadedClipMeta?.durationSec
                    ? ` · ${formatDurationShort(videoDurationSec ?? uploadedClipMeta?.durationSec)}`
                    : ""}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {(localPreviewUrl || onPreviewVideo) && (
                <button
                  type="button"
                  onClick={() => {
                    if (localPreviewUrl) {
                      setShowInlinePreview((v) => !v);
                    } else if (uploadedClipMeta?.url) {
                      onPreviewVideo?.(uploadedClipMeta.url, label);
                    }
                  }}
                  className={cn(
                    "min-h-[40px] px-2.5 rounded-lg font-mono text-[10px] font-black uppercase inline-flex items-center gap-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                    isDark
                      ? "bg-white/[0.1] hover:bg-white/[0.16] text-zinc-100"
                      : "bg-black/[0.07] hover:bg-black/[0.12] text-zinc-900",
                  )}
                >
                  <Play size={11} />
                  <span>{showInlinePreview ? "HIDE" : "PLAY"}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleClearUploadedClip}
                aria-label="Remove uploaded video"
                className="min-w-[40px] min-h-[40px] rounded-lg flex items-center justify-center opacity-70 hover:opacity-100 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {showInlinePreview && localPreviewUrl && (
            <video
              src={localPreviewUrl}
              controls
              playsInline
              className="w-full max-h-56 rounded-xl bg-black object-contain border border-white/10"
            />
          )}
        </div>
      )}

      {/* Link Input Mode (either default when direct upload is disabled, or toggled via "Paste Link") */}
      {!isUploading && !isUploadedClip && (!capabilities.directUpload || showLinkInput || hasValidLink) && (
        <div className="space-y-2">
          {localPreviewUrl && uploadedFileName && !capabilities.directUpload && (
            <div
              className={cn(
                "rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs",
                isDark
                  ? "bg-orange-500/10 border-orange-500/30 text-orange-200"
                  : "bg-orange-50 border-orange-200 text-orange-950",
              )}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Film size={14} className="text-orange-500 shrink-0" />
                <span className="truncate font-semibold">
                  Timed clip: {uploadedFileName}
                </span>
              </div>
              <span className="text-[11px] opacity-75 shrink-0">Upload &amp; paste link below</span>
            </div>
          )}

          <div className="relative flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <input
                id={id}
                type="url"
                value={urlValue}
                onChange={(e) => onUrlChange(e.target.value)}
                onPaste={(e) => {
                  const pasted = e.clipboardData?.getData("text");
                  const extracted = pasted ? extractFirstUrlFromText(pasted) : "";
                  if (extracted && extracted !== pasted?.trim()) {
                    e.preventDefault();
                    onUrlChange(extracted);
                  }
                }}
                placeholder="Paste YouTube, Google Drive, Instagram, or Vimeo link..."
                aria-label={label}
                className={cn(inputCls, urlValue && "pr-10")}
              />
              {urlValue && (
                <button
                  type="button"
                  onClick={() => onUrlChange("")}
                  aria-label="Clear video link"
                  className="absolute right-0 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center opacity-60 hover:opacity-100 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-lg"
                >
                  <X size={15} />
                </button>
              )}
            </div>

            {!urlValue && (
              <button
                type="button"
                onClick={() => void handlePasteFromClipboard()}
                aria-label="Paste video link from clipboard"
                className={cn(
                  "min-h-[44px] px-3 rounded-xl border font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 shrink-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isDark
                    ? "bg-zinc-900 border-white/12 text-zinc-200 hover:bg-zinc-800"
                    : "bg-zinc-100 border-black/12 text-zinc-800 hover:bg-zinc-200",
                )}
              >
                <ClipboardPaste size={13} className="text-orange-500" />
                <span>Paste</span>
              </button>
            )}
          </div>

          {/* Link Validation Status / Preview Bar */}
          {validation &&
            (validation.ok === false ? (
              <div
                role="alert"
                className={cn(
                  "rounded-xl border px-3 py-2 text-xs flex items-start gap-2",
                  isDark
                    ? "bg-rose-500/10 border-rose-500/35 text-rose-200"
                    : "bg-rose-50 border-rose-300 text-rose-900",
                )}
              >
                <AlertCircle size={14} className="text-rose-500 shrink-0 mt-0.5" />
                <span>{validation.error}</span>
              </div>
            ) : (
              <div
                className={cn(
                  "rounded-xl border px-3 py-2 flex items-center justify-between gap-2",
                  isDark
                    ? "bg-emerald-500/10 border-emerald-500/25"
                    : "bg-emerald-50 border-emerald-200",
                )}
              >
                <div className="flex items-start gap-2 min-w-0">
                  <CheckCircle2 size={15} className="text-emerald-500 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] font-black uppercase tracking-wider text-emerald-500">
                      {validation.platform === "youtube"
                        ? "YouTube Ready"
                        : validation.platform === "gdrive"
                          ? "Google Drive Link Ready"
                          : validation.platform === "vimeo"
                            ? "Vimeo Ready"
                            : validation.platform === "instagram"
                              ? "Instagram Link Accepted"
                              : "Video Ready"}
                    </div>
                    {validation.notice && (
                      <p className={cn("text-[11px] leading-snug mt-0.5", bodyTextCls)}>
                        {validation.notice}
                      </p>
                    )}
                  </div>
                </div>
                {onPreviewVideo && (
                  <button
                    type="button"
                    onClick={() => void handleTestPreview()}
                    disabled={isExpandingPreview}
                    className={cn(
                      "shrink-0 min-h-[40px] px-2.5 rounded-lg font-mono text-[10px] font-black uppercase inline-flex items-center gap-1 cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                      isDark
                        ? "bg-white/[0.1] hover:bg-white/[0.16] text-zinc-100"
                        : "bg-black/[0.07] hover:bg-black/[0.12] text-zinc-800",
                    )}
                  >
                    {isExpandingPreview ? (
                      <Loader2 size={11} className="animate-spin" />
                    ) : (
                      <Play size={11} />
                    )}
                    <span>PLAY</span>
                  </button>
                )}
              </div>
            ))}

          {capabilities.directUpload && hasValidLink && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[40px] text-xs font-semibold text-orange-500 hover:underline inline-flex items-center gap-1.5 cursor-pointer"
            >
              <UploadCloud size={14} />
              <span>Pick a video from your camera roll instead</span>
            </button>
          )}

          {/* Optional Start Timestamp for YouTube / Vimeo */}
          {validation?.ok &&
            (validation.platform === "youtube" || validation.platform === "vimeo") && (
              <div>
                {!showTimestamp ? (
                  <button
                    type="button"
                    onClick={() => setShowTimestamp(true)}
                    className={cn(
                      "min-h-[40px] text-xs font-medium inline-flex items-center gap-1.5 opacity-80 hover:opacity-100 cursor-pointer",
                      bodyTextCls,
                    )}
                  >
                    <Clock size={13} />
                    <span>Part of a longer video? Add start time</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor={`${id}-start`}
                      className="text-xs font-medium opacity-80 whitespace-nowrap"
                    >
                      Starts at:
                    </label>
                    <input
                      id={`${id}-start`}
                      type="text"
                      value={startAtText}
                      onChange={(e) => onStartAtChange(e.target.value)}
                      placeholder="e.g. 1:24"
                      className={cn(inputCls, "w-32 font-mono")}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        onStartAtChange("");
                        setShowTimestamp(false);
                      }}
                      aria-label="Remove start time"
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center opacity-65 hover:opacity-100 cursor-pointer"
                    >
                      <X size={16} />
                    </button>
                  </div>
                )}
              </div>
            )}

          {/* Helper links when direct upload is not configured */}
          {!capabilities.directUpload && !capabilitiesLoading && !validation?.ok && (
            <div>
              <button
                type="button"
                onClick={() => setShowPhoneHelper((v) => !v)}
                className="min-h-[40px] text-xs font-semibold text-orange-500 hover:underline inline-flex items-center gap-1.5 cursor-pointer"
              >
                <UploadCloud size={14} />
                <span>Only have the video on your phone?</span>
                <ChevronDown
                  size={14}
                  className={cn("transition-transform", showPhoneHelper && "rotate-180")}
                />
              </button>
              {showPhoneHelper && (
                <div className={cn("mt-1.5 rounded-xl border p-3 space-y-2 text-xs", surfaceCls)}>
                  <p className={cn("text-xs leading-relaxed", bodyTextCls)}>
                    Upload your uncut video first, then paste the link above:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <a
                      href={CONFIG.LINKS.DRIVE_UPLOAD}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={cn(
                        "min-h-[46px] rounded-lg border px-3 py-2 flex items-center justify-between gap-2 transition-colors",
                        isDark
                          ? "border-white/[0.12] hover:bg-white/[0.06]"
                          : "border-black/[0.12] hover:bg-black/[0.04]",
                      )}
                    >
                      <div className="min-w-0">
                        <div className="font-display text-xs font-black uppercase">
                          ASR Google Drive
                        </div>
                        <div className="text-[11px] opacity-75">
                          Drop clip → Copy link
                        </div>
                      </div>
                      <ExternalLink size={14} className="shrink-0 opacity-65" />
                    </a>
                    <a
                      href="https://www.youtube.com/upload"
                      target="_blank"
                      rel="noopener noreferrer"
                      className={cn(
                        "min-h-[46px] rounded-lg border px-3 py-2 flex items-center justify-between gap-2 transition-colors",
                        isDark
                          ? "border-white/[0.12] hover:bg-white/[0.06]"
                          : "border-black/[0.12] hover:bg-black/[0.04]",
                      )}
                    >
                      <div className="min-w-0">
                        <div className="font-display text-xs font-black uppercase">
                          YouTube Unlisted
                        </div>
                        <div className="text-[11px] opacity-75">
                          Set visibility to Unlisted
                        </div>
                      </div>
                      <ExternalLink size={14} className="shrink-0 opacity-65" />
                    </a>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {uploadError && (
        <div
          role="alert"
          className={cn(
            "rounded-xl border px-3 py-2.5 text-xs flex items-center justify-between gap-2.5",
            isDark
              ? "bg-rose-500/10 border-rose-500/35 text-rose-200"
              : "bg-rose-50 border-rose-500/35 text-rose-800",
          )}
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle size={15} className="shrink-0 mt-0.5 text-rose-500" />
            <span>{uploadError}</span>
          </div>
          {pendingFinalize && (
            <button
              type="button"
              onClick={() =>
                void finalizeDriveUploadWithRetry(
                  pendingFinalize.fileId,
                  pendingFinalize.uploadToken,
                  {
                    fileName: uploadedFileName || undefined,
                    sizeBytes: uploadedFileSize ?? undefined,
                  },
                )
              }
              className="shrink-0 min-h-[40px] px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-mono text-[11px] font-black uppercase inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw size={13} />
              <span>RETRY</span>
            </button>
          )}
        </div>
      )}

      {!isUploading && !isUploadedClip && !hasValidLink && filmingHint && (
        <p className={cn("text-xs leading-snug", bodyTextCls)}>{filmingHint}</p>
      )}
    </div>
  );
}
