import { isIsoDateArtifactOceanCoords } from "./asr-utils.ts";
import { formatLocalIsoDate } from "./submission-utils.ts";

export { isIsoDateArtifactOceanCoords };

export interface ExtractedVideoMetadata {
  recordedDate?: string;
  coords?: { lat: number; lng: number };
  fps?: number;
  rawFps?: number;
  width?: number;
  height?: number;
  rotationDeg?: 0 | 90 | 180 | 270;
  durationSec?: number;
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
 * Requires fractional decimal degrees on both latitude and longitude and a non-alphanumeric
 * leading boundary so ISO-8601 timestamps (e.g. "2026-12-22T11:01:05-0700") never false-match.
 */
export function parseIso6709Coords(raw: string): { lat: number; lng: number } | null {
  if (!raw) return null;
  const match = raw.match(
    /(?:^|[^0-9A-Za-z])([+-]\d{1,2}\.\d{2,10})([+-]\d{1,3}\.\d{2,10})(?:[+-]\d+(?:\.\d+)?)?(?:\/|(?=$|[^0-9.]))/,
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
    (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) ||
    isIsoDateArtifactOceanCoords(lat, lng)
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

function isPlausibleFourCCAt(view: DataView, offset: number): boolean {
  if (offset + 4 > view.byteLength) return false;
  for (let i = 0; i < 4; i++) {
    const c = view.getUint8(offset + i);
    const isAsciiPrintable = c >= 0x20 && c <= 0x7e;
    const isCopyrightByte = i === 0 && c === 0xa9;
    if (!isAsciiPrintable && !isCopyrightByte) return false;
  }
  return true;
}

function isValidChildBoxHeaderAt(
  view: DataView,
  offset: number,
  parentEnd: number,
): boolean {
  if (offset + 8 > parentEnd || offset + 8 > view.byteLength) return false;
  if (!isPlausibleFourCCAt(view, offset + 4)) return false;
  const size = view.getUint32(offset, false);
  if (size === 0) return true;
  if (size === 1) {
    if (offset + 16 > parentEnd || offset + 16 > view.byteLength) return false;
    const high = view.getUint32(offset + 8, false);
    const low = view.getUint32(offset + 12, false);
    const size64 = high * 0x100000000 + low;
    return size64 >= 16 && offset + size64 <= parentEnd;
  }
  return size >= 8 && offset + size <= parentEnd;
}

function decodeAsciiSlice(bytes: Uint8Array, start: number, end: number): string {
  const clampedStart = Math.max(0, start);
  const clampedEnd = Math.min(bytes.byteLength, end);
  let out = "";
  let prevSpace = false;
  for (let i = clampedStart; i < clampedEnd; i++) {
    const c = bytes[i];
    if (c >= 0x20 && c <= 0x7e) {
      out += String.fromCharCode(c);
      prevSpace = c === 0x20;
    } else if (!prevSpace) {
      out += " ";
      prevSpace = true;
    }
  }
  return out;
}

function decodeUtf16Slice(
  view: DataView,
  start: number,
  end: number,
  littleEndian: boolean,
): string {
  let cursor = Math.max(0, start);
  const clampedEnd = Math.min(view.byteLength, end);
  if (cursor + 2 <= clampedEnd) {
    const bom = view.getUint16(cursor, littleEndian);
    if (bom === 0xfeff) {
      cursor += 2;
    }
  }
  let out = "";
  let prevSpace = false;
  for (; cursor + 2 <= clampedEnd; cursor += 2) {
    const code = view.getUint16(cursor, littleEndian);
    if (code >= 0x20 && code <= 0x7e) {
      out += String.fromCharCode(code);
      prevSpace = code === 0x20;
    } else if (!prevSpace) {
      out += " ";
      prevSpace = true;
    }
  }
  return out;
}

function parseQuickTimeLocationPayload(
  view: DataView,
  bytes: Uint8Array,
  bodyStart: number,
  bodyEnd: number,
  atomType: string,
): { lat: number; lng: number } | null {
  const maxEnd = Math.min(bodyEnd, bodyStart + 320);

  if (atomType === "data" && bodyStart + 8 <= maxEnd) {
    const typeIndicator = view.getUint32(bodyStart, false);
    const payloadStart = bodyStart + 8;

    if (
      typeIndicator === 2 ||
      (payloadStart + 2 <= maxEnd &&
        bytes[payloadStart] === 0xfe &&
        bytes[payloadStart + 1] === 0xff)
    ) {
      const parsed = parseIso6709Coords(
        decodeUtf16Slice(view, payloadStart, maxEnd, false),
      );
      if (parsed) return parsed;
    }

    if (
      typeIndicator === 3 ||
      (payloadStart + 2 <= maxEnd &&
        bytes[payloadStart] === 0xff &&
        bytes[payloadStart + 1] === 0xfe)
    ) {
      const parsed = parseIso6709Coords(
        decodeUtf16Slice(view, payloadStart, maxEnd, true),
      );
      if (parsed) return parsed;
    }

    const parsedUtf8 = parseIso6709Coords(
      decodeAsciiSlice(bytes, payloadStart, maxEnd),
    );
    if (parsedUtf8) return parsedUtf8;
  }

  const parsedAscii = parseIso6709Coords(
    decodeAsciiSlice(bytes, bodyStart, maxEnd),
  );
  if (parsedAscii) return parsedAscii;

  for (const offset of [bodyStart + 4, bodyStart]) {
    if (offset + 16 <= maxEnd) {
      const be = parseIso6709Coords(decodeUtf16Slice(view, offset, maxEnd, false));
      if (be) return be;
      const le = parseIso6709Coords(decodeUtf16Slice(view, offset, maxEnd, true));
      if (le) return le;
    }
  }

  return null;
}

/**
 * Parses a binary 3GPP TS 26.244 §8.4.5 `LocationInformationBox` (`loci` FullBox):
 * `[4B version/flags][2B language][null-terminated name][1B role][int32 lng 16.16][int32 lat 16.16][int32 alt 16.16]`.
 * Note: 3GPP `loci` stores signed 16.16 fixed-point **longitude first, then latitude**.
 */
function parse3gppLociCoords(
  view: DataView,
  bytes: Uint8Array,
  bodyStart: number,
  bodyEnd: number,
): { lat: number; lng: number } | null {
  if (bodyStart + 20 > bodyEnd) return null;
  const version = view.getUint8(bodyStart);
  if (version !== 0) return null;

  let cursor = bodyStart + 6;
  const hasUtf16Bom =
    cursor + 2 <= bodyEnd &&
    ((bytes[cursor] === 0xfe && bytes[cursor + 1] === 0xff) ||
      (bytes[cursor] === 0xff && bytes[cursor + 1] === 0xfe));

  if (hasUtf16Bom) {
    cursor += 2;
    let foundNull = false;
    while (cursor + 2 <= bodyEnd && cursor - bodyStart < 256) {
      if (bytes[cursor] === 0 && bytes[cursor + 1] === 0) {
        cursor += 2;
        foundNull = true;
        break;
      }
      cursor += 2;
    }
    if (!foundNull) return null;
  } else {
    let foundNull = false;
    while (cursor < bodyEnd && cursor - bodyStart < 256) {
      if (bytes[cursor] === 0) {
        cursor += 1;
        foundNull = true;
        break;
      }
      cursor += 1;
    }
    if (!foundNull) return null;
  }

  if (cursor + 13 > bodyEnd) return null;
  const role = view.getUint8(cursor);
  if (role > 2) return null;

  const rawLngFixed = view.getInt32(cursor + 1, false);
  const rawLatFixed = view.getInt32(cursor + 5, false);
  const lng = Math.round((rawLngFixed / 65536) * 1e6) / 1e6;
  const lat = Math.round((rawLatFixed / 65536) * 1e6) / 1e6;

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180 ||
    (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) ||
    isIsoDateArtifactOceanCoords(lat, lng)
  ) {
    return null;
  }
  return { lat, lng };
}

function isQuickTimeLocationKeyName(keyName: string): boolean {
  const lower = keyName.toLowerCase();
  return (
    lower.includes("location") ||
    lower.includes("iso6709") ||
    lower.includes("gps") ||
    lower.includes("xyz")
  );
}

function parseQuickTimeKeysBox(
  view: DataView,
  bytes: Uint8Array,
  bodyStart: number,
  bodyEnd: number,
): Map<number, string> {
  const map = new Map<number, string>();
  if (bodyStart + 8 > bodyEnd) return map;
  const entryCount = view.getUint32(bodyStart + 4, false);
  if (entryCount < 1 || entryCount > 2048) return map;

  let cursor = bodyStart + 8;
  for (let idx = 1; idx <= entryCount; idx++) {
    if (cursor + 8 > bodyEnd) {
      map.clear();
      return map;
    }
    const keySize = view.getUint32(cursor, false);
    if (keySize < 8 || cursor + keySize > bodyEnd) {
      map.clear();
      return map;
    }
    const keyName = decodeAsciiSlice(bytes, cursor + 8, cursor + keySize).trim();
    map.set(idx, keyName);
    cursor += keySize;
  }
  return map;
}

function resolveMetaChildrenAndKeys(
  view: DataView,
  bytes: Uint8Array,
  bodyStart: number,
  bodyEnd: number,
): { childrenStart: number; keysMap: Map<number, string> } {
  let childrenStart = bodyStart;
  if (
    bodyStart + 12 <= bodyEnd &&
    !isValidChildBoxHeaderAt(view, bodyStart, bodyEnd) &&
    isValidChildBoxHeaderAt(view, bodyStart + 4, bodyEnd)
  ) {
    childrenStart = bodyStart + 4;
  }

  let keysMap = new Map<number, string>();
  let pos = childrenStart;
  let guard = 0;
  while (pos + 8 <= bodyEnd && guard < 64) {
    guard++;
    let size = view.getUint32(pos, false);
    const type = readFourCC(view, pos + 4);
    let headerLen = 8;
    if (size === 1) {
      if (pos + 16 > bodyEnd) break;
      size =
        view.getUint32(pos + 8, false) * 0x100000000 +
        view.getUint32(pos + 12, false);
      headerLen = 16;
    } else if (size === 0) {
      size = bodyEnd - pos;
    }
    if (size < headerLen || pos + size > bodyEnd) break;
    if (type === "keys") {
      const parsed = parseQuickTimeKeysBox(view, bytes, pos + headerLen, pos + size);
      if (parsed.size > 0) {
        keysMap = parsed;
        break;
      }
    }
    pos += size;
  }

  return { childrenStart, keysMap };
}

interface ActiveTrackTimingCtx {
  isVideoTrack: boolean;
  isEnabled: boolean;
  timescale: number;
  mdhdDuration: number;
  stszSampleCount: number;
  totalSamples: number;
  totalDeltaTicks: number;
  tkhdWidth: number;
  tkhdHeight: number;
  stsdWidth: number;
  stsdHeight: number;
  trackRotationDeg: 0 | 90 | 180 | 270;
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

const MAX_SCANNED_ATOMS = 4096;

function extractIsoMatrixRotationDeg(
  view: DataView,
  matrixOffset: number,
  bodyEnd: number,
): 0 | 90 | 180 | 270 {
  if (matrixOffset + 36 > bodyEnd) return 0;
  const a = view.getInt32(matrixOffset, false) / 65536;
  const b = view.getInt32(matrixOffset + 4, false) / 65536;
  const c = view.getInt32(matrixOffset + 12, false) / 65536;
  const d = view.getInt32(matrixOffset + 16, false) / 65536;
  if (!Number.isFinite(a) || !Number.isFinite(b) || (Math.abs(a) < 1e-6 && Math.abs(b) < 1e-6)) {
    return 0;
  }
  const det = a * d - b * c;
  const effA = det < 0 ? -a : a;
  const deg = (Math.atan2(b, effA) * 180) / Math.PI;
  const snapped = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  return snapped === 90 || snapped === 180 || snapped === 270 ? snapped : 0;
}

function parseVisualSampleEntryDimensions(
  view: DataView,
  bodyStart: number,
  bodyEnd: number,
): { width: number; height: number } | null {
  // stsd FullBox: 4B version/flags + 4B entry_count, followed by SampleEntry box(es)
  if (bodyStart + 16 > bodyEnd) return null;
  const entryCount = view.getUint32(bodyStart + 4, false);
  if (entryCount < 1) return null;
  const entryStart = bodyStart + 8;
  const entrySize = view.getUint32(entryStart, false);
  if (entrySize < 86 || entryStart + 40 > bodyEnd) return null;
  const entryEnd = Math.min(bodyEnd, entryStart + entrySize);
  // VisualSampleEntry body starts at entryStart + 8; coded width/height sit at +24 and +26 (entryStart + 32 / +34)
  const codedW = view.getUint16(entryStart + 32, false);
  const codedH = view.getUint16(entryStart + 34, false);
  if (!(codedW > 0 && codedH > 0 && codedW <= 16384 && codedH <= 16384)) {
    return null;
  }
  let squareW = codedW;
  let squareH = codedH;
  // Scan optional child boxes inside VisualSampleEntry (starting after 78-byte VisualSampleEntry header) for `pasp`
  let childPos = entryStart + 86;
  let guard = 0;
  while (childPos + 8 <= entryEnd && guard < 32) {
    guard++;
    const cSize = view.getUint32(childPos, false);
    if (cSize < 8 || childPos + cSize > entryEnd) break;
    const cType = readFourCC(view, childPos + 4);
    if (cType === "pasp" && childPos + 16 <= entryEnd) {
      const hSpacing = view.getUint32(childPos + 8, false);
      const vSpacing = view.getUint32(childPos + 12, false);
      if (hSpacing > 0 && vSpacing > 0 && hSpacing !== vSpacing) {
        if (hSpacing > vSpacing) {
          squareW = Math.round((codedW * hSpacing) / vSpacing);
        } else {
          squareH = Math.round((codedH * vSpacing) / hSpacing);
        }
      }
      break;
    }
    childPos += cSize;
  }
  return { width: squareW, height: squareH };
}

/**
 * Safely scans a bounded MP4/MOV buffer for:
 * - `mvhd` creation_time -> local YYYY-MM-DD recordedDate (+ movie-level rotation matrix)
 * - QuickTime `©xyz` / 3GPP `loci` / `meta -> keys -> ilst` (UTF-8 & UTF-16) -> GPS coords
 * - Video `trak` (`stsd`/`tkhd` display dimensions/rotation + `mdhd` duration/timescale + `stsz`/`stts`) -> native FPS & aspect
 */
export function parseMp4MoovMetadata(buffer: ArrayBufferLike): ExtractedVideoMetadata {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const result: ExtractedVideoMetadata = {};
  const maxAllowedMs = Date.now() + 24 * 60 * 60 * 1000;
  let scannedAtoms = 0;
  let bestVideoSampleCount = 0;
  let bestVideoEnabled = false;
  let bestVideoPixelArea = 0;
  let movieRotationDeg: 0 | 90 | 180 | 270 = 0;

  const walk = (
    start: number,
    end: number,
    depth: number,
    trackCtx: ActiveTrackTimingCtx | null,
    parentType = "",
    metaKeys?: Map<number, string>,
  ) => {
    if (depth > 9 || scannedAtoms > MAX_SCANNED_ATOMS) return;
    let pos = start;
    let activeMetaKeys = metaKeys;

    while (pos + 8 <= end && scannedAtoms < MAX_SCANNED_ATOMS) {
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
          walk(pos + headerLen, end, depth + 1, trackCtx, type, activeMetaKeys);
        }
        break;
      }

      const bodyStart = pos + headerLen;
      const bodyEnd = pos + size;

      if (type === "mvhd") {
        const version = bodyStart < bodyEnd ? view.getUint8(bodyStart) : 0;
        if (!result.recordedDate) {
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
        }
        const mvhdMatrixOffset = version === 1 ? bodyStart + 48 : bodyStart + 36;
        const mRot = extractIsoMatrixRotationDeg(view, mvhdMatrixOffset, bodyEnd);
        if (mRot !== 0) {
          movieRotationDeg = mRot;
        }
      } else if (type === "keys" && parentType === "meta") {
        const parsedKeys = parseQuickTimeKeysBox(view, bytes, bodyStart, bodyEnd);
        if (parsedKeys.size > 0) {
          activeMetaKeys = parsedKeys;
        }
      } else if (
        (type === "\u00a9xyz" ||
          type === "loci" ||
          (type === "data" && parentType === "ilst-location-item")) &&
        !result.coords
      ) {
        const coords =
          parseQuickTimeLocationPayload(view, bytes, bodyStart, bodyEnd, type) ??
          (type === "loci"
            ? parse3gppLociCoords(view, bytes, bodyStart, bodyEnd)
            : null);
        if (coords) {
          result.coords = coords;
        }
      } else if (type === "mdhd" && trackCtx) {
        const version = bodyStart < bodyEnd ? view.getUint8(bodyStart) : 0;
        if (version === 0 && bodyStart + 16 <= bodyEnd) {
          trackCtx.timescale = view.getUint32(bodyStart + 12, false);
          if (bodyStart + 20 <= bodyEnd) {
            const dur = view.getUint32(bodyStart + 16, false);
            if (dur > 0 && dur !== 0xffffffff) {
              trackCtx.mdhdDuration = dur;
            }
          }
        } else if (version === 1 && bodyStart + 24 <= bodyEnd) {
          trackCtx.timescale = view.getUint32(bodyStart + 20, false);
          if (bodyStart + 32 <= bodyEnd) {
            const durHigh = view.getUint32(bodyStart + 24, false);
            const durLow = view.getUint32(bodyStart + 28, false);
            if (!(durHigh === 0xffffffff && durLow === 0xffffffff)) {
              const dur64 = durHigh * 0x100000000 + durLow;
              if (dur64 > 0 && Number.isFinite(dur64)) {
                trackCtx.mdhdDuration = dur64;
              }
            }
          }
        }
      } else if (type === "tkhd" && trackCtx && bodyStart + 84 <= bodyEnd) {
        const version = view.getUint8(bodyStart);
        const flags24 =
          (view.getUint8(bodyStart + 1) << 16) |
          (view.getUint8(bodyStart + 2) << 8) |
          view.getUint8(bodyStart + 3);
        // Treat explicit flags=0 as disabled only when another enabled video track exists;
        // synthetic minimal boxes often leave flags=0, whereas real enabled MP4/MOV tracks set bit 0 (0x01).
        trackCtx.isEnabled = (flags24 & 1) !== 0;
        // ISO/IEC 14496-12 TrackHeaderBox: 36-byte transformation matrix starts at byte 40 (v0) or 52 (v1),
        // immediately followed by 16.16 fixed-point width & height at byte 76 (v0) or 88 (v1).
        const matrixOffset = version === 1 ? bodyStart + 52 : bodyStart + 40;
        const dimOffset = version === 1 ? bodyStart + 88 : bodyStart + 76;
        if (matrixOffset + 36 <= bodyEnd) {
          trackCtx.trackRotationDeg = extractIsoMatrixRotationDeg(
            view,
            matrixOffset,
            bodyEnd,
          );
        }
        if (dimOffset + 8 <= bodyEnd) {
          const rawW = view.getUint32(dimOffset, false) / 65536;
          const rawH = view.getUint32(dimOffset + 4, false) / 65536;
          if (rawW > 0 && rawH > 0 && rawW <= 16384 && rawH <= 16384) {
            trackCtx.tkhdWidth = Math.round(rawW);
            trackCtx.tkhdHeight = Math.round(rawH);
          }
        }
      } else if (type === "hdlr" && trackCtx && bodyStart + 12 <= bodyEnd) {
        const handlerType = readFourCC(view, bodyStart + 8);
        if (handlerType === "vide") {
          trackCtx.isVideoTrack = true;
        }
      } else if (type === "stsd" && trackCtx && trackCtx.isVideoTrack) {
        const codedDims = parseVisualSampleEntryDimensions(
          view,
          bodyStart,
          bodyEnd,
        );
        if (codedDims) {
          trackCtx.stsdWidth = codedDims.width;
          trackCtx.stsdHeight = codedDims.height;
        }
      } else if (type === "stsz" && trackCtx && bodyStart + 12 <= bodyEnd) {
        const sampleCount = view.getUint32(bodyStart + 8, false);
        if (sampleCount > 0) {
          trackCtx.stszSampleCount = sampleCount;
        }
      } else if (type === "stts" && trackCtx && bodyStart + 8 <= bodyEnd) {
        const entryCount = Math.min(view.getUint32(bodyStart + 4, false), 4096);
        let cursor = bodyStart + 8;
        let samples = 0;
        let ticks = 0;
        for (let i = 0; i < entryCount && cursor + 8 <= bodyEnd; i++) {
          const count = view.getUint32(cursor, false);
          const delta = view.getUint32(cursor + 4, false);
          if (count > 0 && delta > 0) {
            samples += count;
            ticks += count * delta;
          }
          cursor += 8;
        }
        if (samples > 0 && ticks > 0) {
          trackCtx.totalSamples = samples;
          trackCtx.totalDeltaTicks = ticks;
        }
      } else if (
        CONTAINER_ATOMS.has(type) ||
        (parentType === "ilst" && rawTypeUint >= 1 && rawTypeUint <= 2048)
      ) {
        const isIndexedIlstItem =
          parentType === "ilst" && rawTypeUint >= 1 && rawTypeUint <= 2048;
        if (isIndexedIlstItem && activeMetaKeys && activeMetaKeys.size > 0) {
          const keyName = activeMetaKeys.get(rawTypeUint) || "";
          if (!isQuickTimeLocationKeyName(keyName)) {
            pos = bodyEnd;
            continue;
          }
        }
        const nextParent = isIndexedIlstItem ? "ilst-location-item" : type;

        if (type === "trak") {
          const nextTrackCtx: ActiveTrackTimingCtx = {
            isVideoTrack: false,
            isEnabled: false,
            timescale: 0,
            mdhdDuration: 0,
            stszSampleCount: 0,
            totalSamples: 0,
            totalDeltaTicks: 0,
            tkhdWidth: 0,
            tkhdHeight: 0,
            stsdWidth: 0,
            stsdHeight: 0,
            trackRotationDeg: 0,
          };
          walk(
            bodyStart,
            bodyEnd,
            depth + 1,
            nextTrackCtx,
            nextParent,
            activeMetaKeys,
          );
          if (nextTrackCtx.isVideoTrack && nextTrackCtx.timescale > 0) {
            const effectiveSamples =
              nextTrackCtx.stszSampleCount > 0
                ? nextTrackCtx.stszSampleCount
                : nextTrackCtx.totalSamples;
            let rawFps = 0;
            if (
              nextTrackCtx.stszSampleCount >= 2 &&
              nextTrackCtx.mdhdDuration > 0
            ) {
              rawFps =
                (nextTrackCtx.stszSampleCount * nextTrackCtx.timescale) /
                nextTrackCtx.mdhdDuration;
            } else if (
              nextTrackCtx.totalSamples >= 2 &&
              nextTrackCtx.totalDeltaTicks > 0
            ) {
              rawFps =
                (nextTrackCtx.totalSamples * nextTrackCtx.timescale) /
                nextTrackCtx.totalDeltaTicks;
            }
            const durationTicks =
              nextTrackCtx.mdhdDuration > 0
                ? nextTrackCtx.mdhdDuration
                : nextTrackCtx.totalDeltaTicks;
            const durationSec =
              durationTicks > 0 ? durationTicks / nextTrackCtx.timescale : 0;
            const snapped = rawFps > 0 ? snapDetectedVideoFps(rawFps) : undefined;

            // Prefer `stsd` VisualSampleEntry coded dimensions over `tkhd` presentation hints so
            // QuickTime .MOV files with pre-rotated tkhd width/height + 90-deg matrix are never double-swapped.
            const baseW =
              nextTrackCtx.stsdWidth > 0 && nextTrackCtx.stsdHeight > 0
                ? nextTrackCtx.stsdWidth
                : nextTrackCtx.tkhdWidth;
            const baseH =
              nextTrackCtx.stsdWidth > 0 && nextTrackCtx.stsdHeight > 0
                ? nextTrackCtx.stsdHeight
                : nextTrackCtx.tkhdHeight;
            const composedRot = (((nextTrackCtx.trackRotationDeg +
              movieRotationDeg) %
              360) +
              360) %
              360;
            const rotationDeg: 0 | 90 | 180 | 270 =
              composedRot === 90 || composedRot === 180 || composedRot === 270
                ? composedRot
                : 0;
            const isRotated90or270 = rotationDeg === 90 || rotationDeg === 270;
            const displayW = isRotated90or270 ? baseH : baseW;
            const displayH = isRotated90or270 ? baseW : baseH;
            const pixelArea = displayW > 0 && displayH > 0 ? displayW * displayH : 0;

            const isFirstCandidate = bestVideoSampleCount === 0 && bestVideoPixelArea === 0;
            const beatsEnabledState = nextTrackCtx.isEnabled && !bestVideoEnabled;
            const sameEnabledState = nextTrackCtx.isEnabled === bestVideoEnabled;
            const beatsSamples =
              sameEnabledState && effectiveSamples > bestVideoSampleCount;
            const beatsTieByResolution =
              sameEnabledState &&
              effectiveSamples === bestVideoSampleCount &&
              pixelArea > bestVideoPixelArea;

            if (
              isFirstCandidate ||
              beatsEnabledState ||
              beatsSamples ||
              beatsTieByResolution
            ) {
              bestVideoEnabled = nextTrackCtx.isEnabled;
              bestVideoPixelArea = Math.max(bestVideoPixelArea, pixelArea);
              if (effectiveSamples > 0) {
                bestVideoSampleCount = effectiveSamples;
              }
              if (snapped) {
                result.fps = snapped;
                result.rawFps = Number(rawFps.toFixed(3));
              }
              if (displayW > 0 && displayH > 0) {
                result.width = displayW;
                result.height = displayH;
                result.rotationDeg = rotationDeg;
              }
              if (durationSec > 0 && Number.isFinite(durationSec)) {
                result.durationSec = durationSec;
              }
            }
          }
        } else if (type === "meta") {
          const { childrenStart, keysMap } = resolveMetaChildrenAndKeys(
            view,
            bytes,
            bodyStart,
            bodyEnd,
          );
          walk(childrenStart, bodyEnd, depth + 1, trackCtx, nextParent, keysMap);
        } else {
          walk(bodyStart, bodyEnd, depth + 1, trackCtx, nextParent, activeMetaKeys);
        }
      }

      pos = bodyEnd;
    }
  };

  walk(0, view.byteLength, 0, null);

  // Bounded fallback scan for non-QuickTime-keys vendor tags (direct `©xyz` atoms and strict trailing-slash ISO-6709 boxes).
  // Deliberately avoids loose post-`location.ISO6709` key-table scanning so arbitrary non-GPS `ilst` floats never false-match.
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
    if (!result.coords) {
      const ascii = decodeAsciiSlice(bytes, 0, bytes.byteLength);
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

const MAX_MOOV_READ_BYTES = 16 * 1024 * 1024; // 16 MB ceiling covers multi-minute 4K60/120/240fps Pro moov boxes
const MAX_TOP_LEVEL_BOX_HOPS = 64;

/**
 * Walks top-level ISO-BMFF / QuickTime box headers from offset 0 using 16-byte `Blob.slice`
 * hops (`ftyp` -> `wide`/`free` -> `mdat` -> `moov`) so we locate `moov` in ~4 tiny 16B reads
 * even when `moov` is >1–8 MB at the end of a 250 MB iPhone 4K60 / Slo-Mo recording.
 */
async function locateTopLevelMoovSlice(
  file: Blob,
): Promise<{ start: number; end: number } | null> {
  let pos = 0;
  for (let hop = 0; hop < MAX_TOP_LEVEL_BOX_HOPS && pos + 8 <= file.size; hop++) {
    const headerEnd = Math.min(file.size, pos + 16);
    const headerBuf = await file.slice(pos, headerEnd).arrayBuffer();
    const view = new DataView(headerBuf);
    if (view.byteLength < 8 || !isPlausibleFourCCAt(view, 4)) {
      return null;
    }
    const size32 = view.getUint32(0, false);
    const type = readFourCC(view, 4);
    let boxSize: number;
    let headerLen = 8;

    if (size32 === 1) {
      if (view.byteLength < 16) return null;
      const high = view.getUint32(8, false);
      const low = view.getUint32(12, false);
      boxSize = high * 0x100000000 + low;
      headerLen = 16;
    } else if (size32 === 0) {
      boxSize = file.size - pos;
    } else {
      boxSize = size32;
    }

    if (
      !Number.isFinite(boxSize) ||
      boxSize < headerLen ||
      pos + boxSize > file.size
    ) {
      return null;
    }

    if (type === "moov") {
      return {
        start: pos,
        end: Math.min(pos + boxSize, pos + MAX_MOOV_READ_BYTES, file.size),
      };
    }

    pos += boxSize;
  }
  return null;
}

function findMoovAtomOffsetInSlice(buf: ArrayBuffer): number {
  const tailBytes = new Uint8Array(buf);
  const tailView = new DataView(buf);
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
        return boxStart;
      }
    }
  }
  return -1;
}

/**
 * Extracts recording date, optional GPS coordinates, and native video frame rate
 * from a phone video file locally in the browser without reading the full media payload.
 */
export async function extractVideoFileMetadata(
  file: Blob,
): Promise<ExtractedVideoMetadata> {
  if (!file || file.size < 32) return {};

  const HEAD_SLICE = 512 * 1024; // 512 KB fast-path
  const FALLBACK_TAIL_SLICE = 2 * 1024 * 1024; // 2 MB fallback if top-level box headers are non-standard

  try {
    // 1. Exact top-level ISO-BMFF / QuickTime `moov` hop (handles 1–16 MB tail `moov` on 4K60/120/240fps Pro clips)
    const exactMoov = await locateTopLevelMoovSlice(file);
    if (exactMoov) {
      const moovBuf = await file
        .slice(exactMoov.start, exactMoov.end)
        .arrayBuffer();
      const parsed = parseMp4MoovMetadata(moovBuf);
      if (parsed.recordedDate && parsed.coords && parsed.fps) {
        return parsed;
      }
      const merged: ExtractedVideoMetadata = { ...parsed };
      if (!merged.coords && file.size > exactMoov.end) {
        const postMoovBuf = await file
          .slice(exactMoov.end, Math.min(file.size, exactMoov.end + HEAD_SLICE))
          .arrayBuffer();
        const postMeta = parseMp4MoovMetadata(postMoovBuf);
        if (postMeta.coords) merged.coords = postMeta.coords;
      }
      return merged;
    }

    // 2. Bounded head/tail slice fallback when top-level box sizes are non-standard
    const merged: ExtractedVideoMetadata = {};

    const headBuf = await file
      .slice(0, Math.min(file.size, HEAD_SLICE))
      .arrayBuffer();
    const headMeta = parseMp4MoovMetadata(headBuf);
    if (headMeta.recordedDate) merged.recordedDate = headMeta.recordedDate;
    if (headMeta.coords) merged.coords = headMeta.coords;
    if (headMeta.fps) merged.fps = headMeta.fps;
    if (headMeta.rawFps) merged.rawFps = headMeta.rawFps;
    if (headMeta.width && headMeta.height) {
      merged.width = headMeta.width;
      merged.height = headMeta.height;
    }
    if (headMeta.rotationDeg !== undefined) {
      merged.rotationDeg = headMeta.rotationDeg;
    }
    if (headMeta.durationSec) merged.durationSec = headMeta.durationSec;

    if (
      file.size > HEAD_SLICE &&
      (!merged.recordedDate ||
        !merged.coords ||
        !merged.fps ||
        !merged.width ||
        !merged.durationSec)
    ) {
      const tailStart = Math.max(0, file.size - FALLBACK_TAIL_SLICE);
      const tailBuf = await file.slice(tailStart, file.size).arrayBuffer();
      const moovOffset = findMoovAtomOffsetInSlice(tailBuf);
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
      if (!merged.rawFps && tailMeta.rawFps) {
        merged.rawFps = tailMeta.rawFps;
      }
      if (!merged.width && tailMeta.width && tailMeta.height) {
        merged.width = tailMeta.width;
        merged.height = tailMeta.height;
      }
      if (merged.rotationDeg === undefined && tailMeta.rotationDeg !== undefined) {
        merged.rotationDeg = tailMeta.rotationDeg;
      }
      if (!merged.durationSec && tailMeta.durationSec) {
        merged.durationSec = tailMeta.durationSec;
      }
    }

    return merged;
  } catch {
    return {};
  }
}
