import { formatLocalIsoDate } from "./submission-utils.ts";

export interface ExtractedVideoMetadata {
  recordedDate?: string;
  coords?: { lat: number; lng: number };
  fps?: number;
}

// QuickTime / ISO BMFF `mvhd` epoch starts 1904-01-01T00:00:00Z
const MAC_EPOCH_OFFSET_SEC = 2082844800;
const MIN_VALID_UNIX_MS = Date.UTC(2015, 0, 1);

const STANDARD_VIDEO_FPS = [24, 25, 30, 48, 50, 60, 120, 240] as const;

/**
 * Snaps an MP4/MOV average sample rate (including NTSC 23.976 / 29.97 / 59.94 and slight
 * mobile VFR drift like 29.6 or 58.8) to a clean frame rate in [12..240].
 */
export function snapDetectedVideoFps(rawFps: number): number | undefined {
  if (!Number.isFinite(rawFps) || rawFps < 10 || rawFps > 300) return undefined;
  let bestSnap: number | null = null;
  let bestRelDiff = Infinity;
  for (const std of STANDARD_VIDEO_FPS) {
    const relDiff = Math.abs(rawFps - std) / std;
    if (relDiff <= 0.045 && relDiff < bestRelDiff) {
      bestRelDiff = relDiff;
      bestSnap = std;
    }
  }
  if (bestSnap !== null) return bestSnap;
  return Math.max(12, Math.min(240, Math.round(rawFps)));
}

/**
 * Parses an ISO 6709 GPS string embedded in QuickTime / MP4 metadata,
 * e.g. "+39.7392-104.9903+1609.000/" or "+48.8584+002.2945/".
 */
export function parseIso6709Coords(raw: string): { lat: number; lng: number } | null {
  if (!raw) return null;
  const match = raw.match(/([+-]\d{2,3}(?:\.\d+)?)([+-]\d{2,3}(?:\.\d+)?)/);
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
    (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001)
  ) {
    return null;
  }
  return { lat, lng };
}

function readFourCC(view: DataView, offset: number): string {
  if (offset + 4 > view.byteLength) return "";
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

function decodeAsciiSlice(bytes: Uint8Array, start: number, end: number): string {
  const clampedStart = Math.max(0, start);
  const clampedEnd = Math.min(bytes.byteLength, end);
  let out = "";
  for (let i = clampedStart; i < clampedEnd; i++) {
    const c = bytes[i];
    if (c >= 0x20 && c <= 0x7e) {
      out += String.fromCharCode(c);
    } else if (c === 0) {
      out += " ";
    }
  }
  return out;
}

interface ActiveTrackTimingCtx {
  isVideoTrack: boolean;
  timescale: number;
  totalSamples: number;
  totalDeltaTicks: number;
}

const CONTAINER_ATOMS = new Set([
  "moov",
  "udta",
  "meta",
  "ilst",
  "trak",
  "mdia",
  "minf",
  "stbl",
]);

/**
 * Safely scans a bounded MP4/MOV buffer for:
 * - `mvhd` creation_time -> local YYYY-MM-DD recordedDate
 * - QuickTime `©xyz` / ISO 6709 location string -> GPS coords
 * - Video `trak` (`mdia` -> `mdhd` + `hdlr("vide")` + `stbl` -> `stts`) -> native FPS
 */
export function parseMp4MoovMetadata(buffer: ArrayBufferLike): ExtractedVideoMetadata {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const result: ExtractedVideoMetadata = {};
  const maxAllowedMs = Date.now() + 24 * 60 * 60 * 1000;
  let scannedAtoms = 0;

  const walk = (
    start: number,
    end: number,
    depth: number,
    trackCtx: ActiveTrackTimingCtx | null,
    parentType = "",
  ) => {
    if (depth > 9 || scannedAtoms > 1400) return;
    let pos = start;
    while (pos + 8 <= end && scannedAtoms < 1400) {
      scannedAtoms++;
      let size = view.getUint32(pos, false);
      const rawTypeUint = view.getUint32(pos + 4, false);
      const type = readFourCC(view, pos + 4);
      let headerLen = 8;

      if (size === 1) {
        if (pos + 16 > end) break;
        const high = view.getUint32(pos + 8, false);
        const low = view.getUint32(pos + 12, false);
        size = high * 0x100000000 + low;
        headerLen = 16;
      } else if (size === 0) {
        size = end - pos;
      }

      if (size < headerLen || pos + size > end) {
        if (type === "moov" && pos + headerLen < end) {
          walk(pos + headerLen, end, depth + 1, null, type);
        }
        break;
      }

      const bodyStart = pos + headerLen;
      const bodyEnd = pos + size;

      if (type === "mvhd" && !result.recordedDate) {
        const version = bodyStart < bodyEnd ? view.getUint8(bodyStart) : 0;
        let macSec = 0;
        if (version === 0 && bodyStart + 8 <= bodyEnd) {
          macSec = view.getUint32(bodyStart + 4, false);
        } else if (version === 1 && bodyStart + 12 <= bodyEnd) {
          const high = view.getUint32(bodyStart + 4, false);
          const low = view.getUint32(bodyStart + 8, false);
          macSec = high * 0x100000000 + low;
        }
        if (macSec > MAC_EPOCH_OFFSET_SEC) {
          const unixMs = (macSec - MAC_EPOCH_OFFSET_SEC) * 1000;
          if (unixMs >= MIN_VALID_UNIX_MS && unixMs <= maxAllowedMs) {
            result.recordedDate = formatLocalIsoDate(new Date(unixMs));
          }
        }
      } else if (
        (type === "\u00a9xyz" || type === "loci" || type === "data") &&
        !result.coords
      ) {
        const text = decodeAsciiSlice(bytes, bodyStart, Math.min(bodyEnd, bodyStart + 160));
        const coords = parseIso6709Coords(text);
        if (coords) {
          result.coords = coords;
        }
      } else if (type === "mdhd" && trackCtx) {
        const version = bodyStart < bodyEnd ? view.getUint8(bodyStart) : 0;
        if (version === 0 && bodyStart + 16 <= bodyEnd) {
          trackCtx.timescale = view.getUint32(bodyStart + 12, false);
        } else if (version === 1 && bodyStart + 24 <= bodyEnd) {
          trackCtx.timescale = view.getUint32(bodyStart + 20, false);
        }
      } else if (type === "hdlr" && trackCtx && bodyStart + 12 <= bodyEnd) {
        const handlerType = readFourCC(view, bodyStart + 8);
        if (handlerType === "vide") {
          trackCtx.isVideoTrack = true;
        }
      } else if (type === "stts" && trackCtx && bodyStart + 8 <= bodyEnd) {
        const entryCount = view.getUint32(bodyStart + 4, false);
        const maxEntries = Math.min(
          entryCount,
          512,
          Math.floor((bodyEnd - (bodyStart + 8)) / 8),
        );
        let samples = 0;
        let ticks = 0;
        for (let i = 0; i < maxEntries; i++) {
          const off = bodyStart + 8 + i * 8;
          const count = view.getUint32(off, false);
          const delta = view.getUint32(off + 4, false);
          if (count > 0 && delta > 0) {
            samples += count;
            ticks += count * delta;
          }
        }
        trackCtx.totalSamples = samples;
        trackCtx.totalDeltaTicks = ticks;
      } else if (type === "trak") {
        const nextTrackCtx: ActiveTrackTimingCtx = {
          isVideoTrack: false,
          timescale: 0,
          totalSamples: 0,
          totalDeltaTicks: 0,
        };
        walk(bodyStart, bodyEnd, depth + 1, nextTrackCtx, type);
        if (
          !result.fps &&
          nextTrackCtx.isVideoTrack &&
          nextTrackCtx.timescale > 0 &&
          nextTrackCtx.totalSamples >= 2 &&
          nextTrackCtx.totalDeltaTicks > 0
        ) {
          const rawFps =
            (nextTrackCtx.totalSamples * nextTrackCtx.timescale) /
            nextTrackCtx.totalDeltaTicks;
          const snapped = snapDetectedVideoFps(rawFps);
          if (snapped) {
            result.fps = snapped;
          }
        }
      } else if (
        CONTAINER_ATOMS.has(type) ||
        (parentType === "ilst" && rawTypeUint >= 1 && rawTypeUint <= 512)
      ) {
        const nextParent =
          parentType === "ilst" && rawTypeUint >= 1 && rawTypeUint <= 512
            ? "ilst-item"
            : type;
        if (type === "meta" && bodyStart + 12 <= bodyEnd) {
          const maybeChild = readFourCC(view, bodyStart + 8);
          if (maybeChild === "hdlr" || maybeChild === "keys" || maybeChild === "ilst") {
            walk(bodyStart + 4, bodyEnd, depth + 1, trackCtx, nextParent);
          } else {
            walk(bodyStart, bodyEnd, depth + 1, trackCtx, nextParent);
          }
        } else {
          walk(bodyStart, bodyEnd, depth + 1, trackCtx, nextParent);
        }
      }

      pos = bodyEnd;
    }
  };

  walk(0, view.byteLength, 0, null);

  if (!result.coords) {
    const marker = "location.ISO6709";
    const ascii = decodeAsciiSlice(bytes, 0, bytes.byteLength);
    const markerIdx = ascii.indexOf(marker);
    if (markerIdx >= 0) {
      const snippet = ascii.slice(
        markerIdx,
        Math.min(ascii.length, markerIdx + 4096),
      );
      const found = parseIso6709Coords(snippet);
      if (found) result.coords = found;
    }
    if (!result.coords) {
      for (let i = 0; i + 12 < bytes.byteLength; i++) {
        if (
          bytes[i] === 0xa9 &&
          bytes[i + 1] === 0x78 &&
          bytes[i + 2] === 0x79 &&
          bytes[i + 3] === 0x7a
        ) {
          const snippet = decodeAsciiSlice(
            bytes,
            i + 4,
            Math.min(bytes.byteLength, i + 128),
          );
          const found = parseIso6709Coords(snippet);
          if (found) {
            result.coords = found;
            break;
          }
        }
      }
    }
    if (!result.coords) {
      const strictIsoMatch = ascii.match(
        /([+-]\d{1,2}\.\d{3,8}[+-]\d{1,3}\.\d{3,8}(?:[+-]\d+(?:\.\d+)?)?\/)/,
      );
      if (strictIsoMatch) {
        const found = parseIso6709Coords(strictIsoMatch[1]);
        if (found) result.coords = found;
      }
    }
  }

  return result;
}

/**
 * Extracts recording date, optional GPS coordinates, and native video frame rate
 * from a phone video file locally in the browser by inspecting only a 512 KB head slice
 * and 1 MB tail slice.
 */
export async function extractVideoFileMetadata(
  file: Blob,
): Promise<ExtractedVideoMetadata> {
  if (!file || file.size < 32) return {};

  const HEAD_SLICE = 512 * 1024; // 512 KB
  const TAIL_SLICE = 1024 * 1024; // 1 MB

  try {
    const merged: ExtractedVideoMetadata = {};

    const headBuf = await file.slice(0, Math.min(file.size, HEAD_SLICE)).arrayBuffer();
    const headMeta = parseMp4MoovMetadata(headBuf);
    if (headMeta.recordedDate) merged.recordedDate = headMeta.recordedDate;
    if (headMeta.coords) merged.coords = headMeta.coords;
    if (headMeta.fps) merged.fps = headMeta.fps;

    if (file.size > HEAD_SLICE && (!merged.recordedDate || !merged.coords || !merged.fps)) {
      const tailStart = Math.max(0, file.size - TAIL_SLICE);
      const tailBuf = await file.slice(tailStart, file.size).arrayBuffer();
      const tailBytes = new Uint8Array(tailBuf);
      const tailView = new DataView(tailBuf);

      let moovOffset = -1;
      for (let i = 4; i + 4 <= tailBytes.byteLength; i++) {
        if (
          tailBytes[i] === 0x6d && // m
          tailBytes[i + 1] === 0x6f && // o
          tailBytes[i + 2] === 0x6f && // o
          tailBytes[i + 3] === 0x76 // v
        ) {
          const boxStart = i - 4;
          const remaining = tailBytes.byteLength - boxStart;
          const boxSize = tailView.getUint32(boxStart, false);
          const validStandardSize = boxSize >= 16 && boxSize <= remaining;
          const validEofSize = boxSize === 0 && remaining >= 16;
          const validExtendedSize =
            boxSize === 1 &&
            boxStart + 16 <= tailBytes.byteLength &&
            tailView.getUint32(boxStart + 8, false) === 0 &&
            tailView.getUint32(boxStart + 12, false) >= 24 &&
            tailView.getUint32(boxStart + 12, false) <= remaining;
          if (validStandardSize || validEofSize || validExtendedSize) {
            moovOffset = boxStart;
            break;
          }
        }
      }

      const targetBuf = moovOffset >= 0 ? tailBuf.slice(moovOffset) : tailBuf;
      const tailMeta = parseMp4MoovMetadata(targetBuf);
      if (!merged.recordedDate && tailMeta.recordedDate) {
        merged.recordedDate = tailMeta.recordedDate;
      }
      if (!merged.coords && tailMeta.coords) {
        merged.coords = tailMeta.coords;
      }
      if (!merged.fps && tailMeta.fps) {
        merged.fps = tailMeta.fps;
      }
    }

    return merged;
  } catch {
    return {};
  }
}
