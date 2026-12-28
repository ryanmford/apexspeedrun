import type { ArrayBufferTarget, Muxer, StreamTarget } from "mp4-muxer";

export interface StreamingMp4MuxerOptions {
  width: number;
  height: number;
  frameRate: number;
  estimatedVideoFrames: number;
  estimatedDurationSec: number;
  audio?: {
    numberOfChannels: number;
    sampleRate: number;
  } | null;
}

export interface Mp4ChunkMuxerLike {
  addVideoChunk: (
    chunk: EncodedVideoChunk,
    meta?: EncodedVideoChunkMetadata,
  ) => void;
  addAudioChunk: (
    chunk: EncodedAudioChunk,
    meta?: EncodedAudioChunkMetadata,
  ) => void;
}

export interface StreamingMp4MuxerSession extends Mp4ChunkMuxerLike {
  readonly mode: "opfs-stream" | "reserved-memory";
  readonly expectedVideoChunks: number;
  readonly expectedAudioChunks: number | undefined;
  /** Backpressures encoding when >= 2 x 4 MiB OPFS disk chunks are in flight, capping RAM under slow mobile flash I/O */
  waitForDrain: () => Promise<void>;
  finalizeToBlob: () => Promise<Blob>;
  abortCleanup: () => Promise<void>;
}

const OPFS_EXPORT_CACHE_DIR = "asr-mp4-export-cache";
const MAX_RETAINED_OPFS_EXPORTS = 2;
const MAX_IN_FLIGHT_OPFS_CHUNKS = 2;
let hasSweptPreviousSessionOpfs = false;
const activeSessionOpfsFiles: string[] = [];

export function computeReservedFastStartBounds(
  estimatedVideoFrames: number,
  estimatedDurationSec: number,
  hasAudio: boolean,
): { expectedVideoChunks: number; expectedAudioChunks?: number } {
  const safeFrames =
    Number.isFinite(estimatedVideoFrames) && estimatedVideoFrames > 0
      ? estimatedVideoFrames
      : 60;
  const safeDur =
    Number.isFinite(estimatedDurationSec) && estimatedDurationSec > 0
      ? estimatedDurationSec
      : Math.max(1, safeFrames / 30);

  // Accommodate up to 240fps iPhone Slo-Mo sample streams + freeze-frame slices without overflow
  const expectedVideoChunks = Math.max(
    512,
    Math.ceil(safeFrames * 2.5) + 256,
    Math.ceil(safeDur * 260) + 512,
  );

  if (!hasAudio) {
    return { expectedVideoChunks };
  }

  // AAC @ 48kHz emits ~46.9 packets/sec (1024 samples); 120/sec + 512 gives >2.5x safety margin
  const expectedAudioChunks = Math.max(
    512,
    Math.ceil(safeDur * 120) + 512,
  );
  return { expectedVideoChunks, expectedAudioChunks };
}

type OpfsDirectoryHandleWithEntries = FileSystemDirectoryHandle & {
  keys?: () => AsyncIterableIterator<string>;
};

async function openOpfsExportWritable(): Promise<{
  cacheDir: FileSystemDirectoryHandle;
  fileHandle: FileSystemFileHandle;
  writable: FileSystemWritableFileStream;
  tempName: string;
} | null> {
  if (
    typeof navigator === "undefined" ||
    !navigator.storage ||
    typeof navigator.storage.getDirectory !== "function"
  ) {
    return null;
  }

  try {
    const rootDir = await navigator.storage.getDirectory();
    const cacheDir = await rootDir.getDirectoryHandle(OPFS_EXPORT_CACHE_DIR, {
      create: true,
    });

    // Once per tab session, purge leftover temp files from previous sessions
    if (!hasSweptPreviousSessionOpfs) {
      hasSweptPreviousSessionOpfs = true;
      const iterDir = cacheDir as OpfsDirectoryHandleWithEntries;
      if (typeof iterDir.keys === "function") {
        try {
          for await (const name of iterDir.keys()) {
            if (!activeSessionOpfsFiles.includes(name)) {
              await cacheDir.removeEntry(name).catch(() => {});
            }
          }
        } catch {
          // Ignore directory iteration quirks on older mobile browsers
        }
      }
    }

    // Bound disk footprint within a single long tab session (keep at most 2 recent exported files)
    while (activeSessionOpfsFiles.length >= MAX_RETAINED_OPFS_EXPORTS) {
      const oldest = activeSessionOpfsFiles.shift();
      if (oldest) {
        await cacheDir.removeEntry(oldest).catch(() => {});
      }
    }

    const tempName = `export-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.mp4`;
    const fileHandle = await cacheDir.getFileHandle(tempName, { create: true });
    if (typeof fileHandle.createWritable !== "function") {
      await cacheDir.removeEntry(tempName).catch(() => {});
      return null;
    }

    const writable = await fileHandle.createWritable({
      keepExistingData: false,
    });
    return { cacheDir, fileHandle, writable, tempName };
  } catch {
    return null;
  }
}

/**
 * Creates a low-memory MP4 muxer session:
 * - Primary path (`mode: "opfs-stream"`): streams 4 MiB muxed chunks straight to an OPFS
 *   `FileSystemWritableFileStream` on disk using reserved-header `fastStart`, returning a
 *   disk-backed `File`/`Blob` with near-zero JS heap usage even for large 1080p/4K exports.
 * - Fallback path (`mode: "reserved-memory"`): uses `ArrayBufferTarget` with pre-reserved
 *   `fastStart` (`{ expectedVideoChunks, expectedAudioChunks }`) instead of `"in-memory"`,
 *   eliminating the 2x full-file buffer reallocation spike during `muxer.finalize()`.
 */
export async function createStreamingMp4Muxer(
  options: StreamingMp4MuxerOptions,
): Promise<StreamingMp4MuxerSession> {
  const { ArrayBufferTarget: ArrayTargetCtor, Muxer: MuxerCtor, StreamTarget: StreamTargetCtor } =
    await import("mp4-muxer");

  const fastStartBounds = computeReservedFastStartBounds(
    options.estimatedVideoFrames,
    options.estimatedDurationSec,
    Boolean(options.audio),
  );

  const opfs = await openOpfsExportWritable();
  if (opfs) {
    let writeChain: Promise<void> = Promise.resolve();
    let pendingWrites = 0;
    let writeError: Error | null = null;
    let closed = false;

    const streamTarget: StreamTarget = new StreamTargetCtor({
      chunked: true,
      chunkSize: 4 * 1024 * 1024,
      onData: (data, position) => {
        if (closed || writeError) return;
        pendingWrites++;
        const payload = data.slice();
        writeChain = writeChain
          .then(() =>
            opfs.writable.write({
              type: "write",
              data: payload,
              position,
            }),
          )
          .catch((err) => {
            if (!writeError) {
              writeError =
                err instanceof Error ? err : new Error(String(err));
            }
          })
          .finally(() => {
            pendingWrites = Math.max(0, pendingWrites - 1);
          });
      },
    });

    const muxer: Muxer<StreamTarget> = new MuxerCtor({
      target: streamTarget,
      fastStart: fastStartBounds,
      firstTimestampBehavior: "offset",
      video: {
        codec: "avc",
        width: options.width,
        height: options.height,
        frameRate: options.frameRate,
      },
      ...(options.audio
        ? {
            audio: {
              codec: "aac",
              numberOfChannels: options.audio.numberOfChannels,
              sampleRate: options.audio.sampleRate,
            },
          }
        : {}),
    });

    const abortCleanup = async (): Promise<void> => {
      if (closed) return;
      closed = true;
      await writeChain.catch(() => {});
      await opfs.writable.abort().catch(() => {});
      await opfs.cacheDir.removeEntry(opfs.tempName).catch(() => {});
    };

    return {
      mode: "opfs-stream",
      expectedVideoChunks: fastStartBounds.expectedVideoChunks,
      expectedAudioChunks: fastStartBounds.expectedAudioChunks,
      addVideoChunk: (chunk, meta) => {
        if (writeError) throw writeError;
        muxer.addVideoChunk(chunk, meta);
      },
      addAudioChunk: (chunk, meta) => {
        if (writeError) throw writeError;
        muxer.addAudioChunk(chunk, meta);
      },
      waitForDrain: async () => {
        if (writeError) throw writeError;
        if (pendingWrites >= MAX_IN_FLIGHT_OPFS_CHUNKS) {
          await writeChain;
          if (writeError) throw writeError;
        }
      },
      finalizeToBlob: async () => {
        try {
          muxer.finalize();
          await writeChain;
          if (writeError) throw writeError;
          closed = true;
          await opfs.writable.close();
          const diskFile = await opfs.fileHandle.getFile();
          activeSessionOpfsFiles.push(opfs.tempName);
          return diskFile.slice(0, diskFile.size, "video/mp4");
        } catch (err) {
          await abortCleanup();
          throw err;
        }
      },
      abortCleanup,
    };
  }

  // Non-OPFS fallback: reserved-header fastStart writes moov in place at byte 0 with zero 2x finalize buffer copy
  const memTarget: ArrayBufferTarget = new ArrayTargetCtor();
  const muxer: Muxer<ArrayBufferTarget> = new MuxerCtor({
    target: memTarget,
    fastStart: fastStartBounds,
    firstTimestampBehavior: "offset",
    video: {
      codec: "avc",
      width: options.width,
      height: options.height,
      frameRate: options.frameRate,
    },
    ...(options.audio
      ? {
          audio: {
            codec: "aac",
            numberOfChannels: options.audio.numberOfChannels,
            sampleRate: options.audio.sampleRate,
          },
        }
      : {}),
  });

  return {
    mode: "reserved-memory",
    expectedVideoChunks: fastStartBounds.expectedVideoChunks,
    expectedAudioChunks: fastStartBounds.expectedAudioChunks,
    addVideoChunk: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    addAudioChunk: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    waitForDrain: async () => {},
    finalizeToBlob: async () => {
      muxer.finalize();
      return new Blob([memTarget.buffer], { type: "video/mp4" });
    },
    abortCleanup: async () => {},
  };
}
