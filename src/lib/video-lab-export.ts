import type { VideoSample } from "mediabunny";
import {
  createStreamingMp4Muxer,
  type Mp4ChunkMuxerLike,
  type StreamingMp4MuxerSession,
} from "./mp4-stream-sink";
import {
  getSafeVideoEncoderQueueLimit,
  isConstrainedMobileVideoDevice,
  renderVideoLabAttributionWatermark,
  resolveDisplayVideoDimensions,
} from "./video-lab-shared";
export { renderVideoLabAttributionWatermark } from "./video-lab-shared";
import {
  formatAnnotatorTimer,
  slugifyFilenamePart,
} from "./annotator-utils";
import {
  type DecodedWindowedAudioPcm,
  decodeWindowedAudioTrackPcm,
  type ExportMaxDimension,
  type ExportQualityPreset,
  formatResolutionTag,
  type Mp4ExportProgress,
  type Mp4ExportResult,
  probeVideoFile,
  type ProbedVideoMeta,
  resolveAvcEncoderConfig,
} from "./annotator-export";

export type VideoLabToolId = "hub" | "timer" | "compare" | "checkpoints";

export type StopwatchHudPosition =
  | "top-center"
  | "top-right"
  | "top-left"
  | "bottom-center"
  | "bottom-right"
  | "bottom-left";

export type StopwatchHudScale = number | "compact" | "standard" | "large";

export interface StopwatchHudBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function resolveStopwatchScaleMultiplier(
  scale?: StopwatchHudScale,
): number {
  if (typeof scale === "number" && Number.isFinite(scale)) {
    return Math.max(0.5, Math.min(2.8, scale));
  }
  if (scale === "compact") return 0.78;
  if (scale === "large") return 1.35;
  return 1;
}

export function resolveNearestStopwatchHudPosition(
  normX: number,
  normY: number,
): StopwatchHudPosition {
  const isBottom = normY >= 0.5;
  if (normX < 0.34) {
    return isBottom ? "bottom-left" : "top-left";
  }
  if (normX > 0.66) {
    return isBottom ? "bottom-right" : "top-right";
  }
  return isBottom ? "bottom-center" : "top-center";
}

export function resolveVideoLabTimerStatePalette(
  state: "pre" | "running" | "frozen" | "finished",
): {
  stripeColor: string;
  borderColor: string;
  textColor: string;
} {
  if (state === "finished") {
    return {
      stripeColor: "#ef4444",
      borderColor: "rgba(239, 68, 68, 0.5)",
      textColor: "#ffffff",
    };
  }
  if (state === "running") {
    return {
      stripeColor: "#22c55e",
      borderColor: "rgba(34, 197, 94, 0.48)",
      textColor: "#ffffff",
    };
  }
  if (state === "frozen") {
    return {
      stripeColor: "#facc15",
      borderColor: "rgba(250, 204, 21, 0.45)",
      textColor: "#ffffff",
    };
  }
  return {
    stripeColor: "#ffffff",
    borderColor: "rgba(255, 255, 255, 0.26)",
    textColor: "#ffffff",
  };
}

export type VideoLabTrimPad = 1 | 2 | "full";

export interface VideoLabSharedClip {
  file: File;
  objectUrl: string;
  filename: string;
  meta: ProbedVideoMeta | null;
  durationSec: number;
  width: number;
  height: number;
  fps: 24 | 30 | 60;
  startSec: number | null;
  stopSec: number | null;
  label?: string;
  courseName?: string;
}

export interface StopwatchClockState {
  elapsedSec: number;
  state: "pre" | "running" | "finished";
  finalSec: number | null;
}

/**
 * Computes exact stopwatch state at `timeSec`:
 * - Before `startSec`: holds 0.00 ("pre")
 * - Between `startSec` and `stopSec`: live elapsed time ("running")
 * - At or after `stopSec`: locks statically on final elapsed time while video continues playing ("finished")
 */
export function computeStopwatchClock(
  timeSec: number,
  startSec: number | null,
  stopSec: number | null,
): StopwatchClockState {
  const hasValidFinal =
    startSec !== null &&
    stopSec !== null &&
    Number.isFinite(startSec) &&
    Number.isFinite(stopSec) &&
    stopSec > startSec;

  const finalSec = hasValidFinal ? Math.max(0, stopSec - startSec) : null;

  if (startSec === null || !Number.isFinite(startSec)) {
    return { elapsedSec: 0, state: "pre", finalSec };
  }

  if (timeSec < startSec - 0.0005) {
    return { elapsedSec: 0, state: "pre", finalSec };
  }

  if (hasValidFinal && stopSec !== null && timeSec >= stopSec - 0.0005) {
    return {
      elapsedSec: Math.max(0, stopSec - startSec),
      state: "finished",
      finalSec,
    };
  }

  return {
    elapsedSec: Math.max(0, timeSec - startSec),
    state: "running",
    finalSec,
  };
}

export function computeStopwatchTrimWindow(
  durationSec: number,
  startSec: number | null,
  stopSec: number | null,
  padPreset: VideoLabTrimPad = "full",
): { startSec: number; endSec: number } {
  const safeDur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  if (safeDur <= 0 || padPreset === "full" || startSec === null) {
    return { startSec: 0, endSec: safeDur };
  }

  const pad = padPreset;
  const trimIn = Math.max(0, startSec - pad);
  const anchorEnd =
    stopSec !== null && stopSec > startSec ? stopSec + pad : safeDur;
  const trimOut = Math.min(safeDur, Math.max(trimIn + 0.1, anchorEnd));
  return { startSec: trimIn, endSec: trimOut };
}

export function resolveStopwatchCustomTrimWindow(
  durationSec: number,
  trimInSec?: number,
  trimOutSec?: number | null,
): { startSec: number; endSec: number } {
  const safeDur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  if (safeDur <= 0) return { startSec: 0, endSec: 0 };

  const rawIn =
    typeof trimInSec === "number" && Number.isFinite(trimInSec)
      ? Math.max(0, Math.min(safeDur, trimInSec))
      : 0;
  const rawOut =
    typeof trimOutSec === "number" && Number.isFinite(trimOutSec)
      ? Math.max(0, Math.min(safeDur, trimOutSec))
      : safeDur;

  if (rawOut <= rawIn + 0.08) {
    if (rawIn + 0.1 <= safeDur) {
      return { startSec: rawIn, endSec: Math.min(safeDur, rawIn + 0.1) };
    }
    return { startSec: 0, endSec: safeDur };
  }
  return { startSec: rawIn, endSec: rawOut };
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export interface StopwatchHudRenderOptions {
  elapsedSec: number;
  state: "pre" | "running" | "finished";
  position?: StopwatchHudPosition;
  scale?: StopwatchHudScale;
  label?: string;
  verticalSafeHud?: boolean;
  deltaText?: string | null;
}

export function renderStopwatchHudToCanvas(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  options: StopwatchHudRenderOptions,
): StopwatchHudBox | null {
  if (canvasW <= 0 || canvasH <= 0) return null;
  const isPortrait = canvasH > canvasW;
  const verticalSafe = options.verticalSafeHud ?? isPortrait;
  const scaleMult = resolveStopwatchScaleMultiplier(options.scale);
  const baseUnit = Math.max(0.45, Math.min(canvasW, canvasH) / 720);
  let unit = Math.max(0.4, baseUnit * scaleMult);

  const marginX = Math.max(10, Math.round(22 * baseUnit));
  const topY =
    verticalSafe && isPortrait
      ? Math.max(Math.round(canvasH * 0.062), Math.round(22 * baseUnit))
      : Math.max(12, Math.round(22 * baseUnit));
  const bottomY =
    verticalSafe && isPortrait
      ? Math.max(Math.round(canvasH * 0.135), Math.round(38 * baseUnit))
      : Math.max(14, Math.round(26 * baseUnit));

  const displayFont = '"Space Grotesk", system-ui, -apple-system, sans-serif';
  const monoFont = '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace';

  const timeStr = formatAnnotatorTimer(options.elapsedSec);
  const cleanLabel = (options.label || "").trim().toUpperCase();
  const cleanDelta = (options.deltaText || "").trim();
  const maxBoxW = Math.max(84, canvasW - marginX * 2);

  const measureAtUnit = (u: number) => {
    const timeFontPx = Math.max(16, Math.round(36 * u));
    const labelFontPx = Math.max(10, Math.round(14 * u));
    const deltaFontPx = Math.max(11, Math.round(16 * u));
    const padX = Math.round(16 * u);
    const padY = Math.round(10 * u);
    const stripeW = Math.max(4, Math.round(6 * u));
    const rad = Math.max(5, Math.round(7 * u));

    ctx.font = `800 ${timeFontPx}px ${monoFont}`;
    const timeW = ctx.measureText(timeStr).width;

    let deltaW = 0;
    if (cleanDelta) {
      ctx.font = `700 ${deltaFontPx}px ${monoFont}`;
      deltaW = ctx.measureText(cleanDelta).width + Math.round(10 * u);
    }

    let labelW = 0;
    if (cleanLabel) {
      ctx.font = `700 ${labelFontPx}px ${displayFont}`;
      labelW = Math.min(
        Math.round(maxBoxW * 0.86),
        ctx.measureText(cleanLabel).width,
      );
    }

    const innerContentW = Math.max(timeW + deltaW, labelW);
    const boxW = Math.round(stripeW + padX * 1.75 + innerContentW);
    const labelBlockH = cleanLabel ? labelFontPx + Math.round(5 * u) : 0;
    const boxH = Math.round(timeFontPx + labelBlockH + padY * 1.75);

    return {
      timeFontPx,
      labelFontPx,
      deltaFontPx,
      padX,
      padY,
      stripeW,
      rad,
      timeW,
      deltaW,
      boxW,
      labelBlockH,
      boxH,
    };
  };

  ctx.save();

  let m = measureAtUnit(unit);
  if (m.boxW > maxBoxW && m.boxW > 0) {
    unit = Math.max(0.32, unit * (maxBoxW / m.boxW));
    m = measureAtUnit(unit);
  }

  const {
    timeFontPx,
    labelFontPx,
    deltaFontPx,
    padX,
    padY,
    stripeW,
    rad,
    timeW,
    deltaW,
    labelBlockH,
    boxH,
  } = m;
  const boxW = Math.min(maxBoxW, m.boxW);

  const pos = options.position ?? "top-center";
  const isCenteredPos = pos === "top-center" || pos === "bottom-center";
  let bx = Math.round((canvasW - boxW) / 2);
  let by = topY;

  if (pos === "top-left") {
    bx = marginX;
    by = topY;
  } else if (pos === "top-right") {
    bx = canvasW - marginX - boxW;
    by = topY;
  } else if (pos === "bottom-left") {
    bx = marginX;
    by = canvasH - bottomY - boxH;
  } else if (pos === "bottom-center") {
    bx = Math.round((canvasW - boxW) / 2);
    by = canvasH - bottomY - boxH;
  } else if (pos === "bottom-right") {
    bx = canvasW - marginX - boxW;
    by = canvasH - bottomY - boxH;
  }

  bx = Math.max(marginX, Math.min(canvasW - marginX - boxW, bx));
  by = Math.max(8, Math.min(canvasH - 8 - boxH, by));

  const palette = resolveVideoLabTimerStatePalette(options.state);

  // Card drop shadow + obsidian surface
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.52)";
  ctx.shadowBlur = Math.round(12 * unit);
  ctx.shadowOffsetY = Math.round(3 * unit);
  ctx.fillStyle = "rgba(6, 7, 10, 0.92)";
  roundRectPath(ctx, bx, by, boxW, boxH, rad);
  ctx.fill();
  ctx.restore();

  // Clipped left traffic-light state highlight stripe (White 0.00 -> Green Start -> Red Stop)
  ctx.save();
  roundRectPath(ctx, bx, by, boxW, boxH, rad);
  ctx.clip();
  ctx.fillStyle = palette.stripeColor;
  ctx.fillRect(bx, by, stripeW, boxH);
  ctx.restore();

  // Subtle state-tinted hairline border
  ctx.strokeStyle = palette.borderColor;
  ctx.lineWidth = Math.max(1, 1.25 * unit);
  roundRectPath(ctx, bx, by, boxW, boxH, rad);
  ctx.stroke();

  const contentLeftX = bx + stripeW + Math.round(padX * 0.85);
  const contentCenterX = bx + stripeW + (boxW - stripeW) / 2;
  const maxTextW = Math.max(30, boxW - stripeW - padX * 1.45);

  if (cleanLabel) {
    ctx.font = `700 ${labelFontPx}px ${displayFont}`;
    ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
    ctx.textAlign = isCenteredPos ? "center" : "left";
    ctx.textBaseline = "top";
    ctx.fillText(
      cleanLabel,
      isCenteredPos ? contentCenterX : contentLeftX,
      by + Math.round(padY * 0.78),
      maxTextW,
    );
  }

  const timeCenterY = cleanLabel
    ? by + Math.round(padY * 0.8) + labelBlockH + timeFontPx * 0.52
    : by + boxH / 2 + unit * 0.4;

  const totalRunRowW = timeW + deltaW;
  const timeDrawX = isCenteredPos
    ? Math.max(contentLeftX, contentCenterX - totalRunRowW / 2)
    : contentLeftX;

  ctx.font = `800 ${timeFontPx}px ${monoFont}`;
  ctx.fillStyle = palette.textColor;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(timeStr, timeDrawX, timeCenterY);

  if (cleanDelta) {
    ctx.font = `700 ${deltaFontPx}px ${monoFont}`;
    ctx.fillStyle = cleanDelta.startsWith("-")
      ? "#22c55e"
      : "rgba(255, 255, 255, 0.78)";
    ctx.fillText(
      cleanDelta,
      timeDrawX + timeW + Math.round(8 * unit),
      timeCenterY,
    );
  }

  ctx.restore();
  return { x: bx, y: by, width: boxW, height: boxH };
}

// ---------------------------------------------------------------------------
// Shared WebCodecs AVC + AAC helpers
// ---------------------------------------------------------------------------

export function resamplePcmChannelLinear(
  src: Float32Array,
  srcRate: number,
  dstRate: number,
  targetLength?: number,
): Float32Array {
  if (!(srcRate > 0 && dstRate > 0) || srcRate === dstRate) {
    if (targetLength === undefined || targetLength === src.length) return src;
    const copy = new Float32Array(targetLength);
    copy.set(src.subarray(0, Math.min(src.length, targetLength)));
    return copy;
  }
  const outLen =
    targetLength ?? Math.max(0, Math.round((src.length * dstRate) / srcRate));
  const out = new Float32Array(outLen);
  if (src.length === 0 || outLen === 0) return out;

  const ratio = srcRate / dstRate;
  const maxIdx = src.length - 1;
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    if (pos >= src.length) break;
    const idx0 = Math.min(maxIdx, Math.floor(pos));
    const frac = Math.max(0, Math.min(1, pos - idx0));
    const s0 = src[idx0];
    const s1 = idx0 < maxIdx ? src[idx0 + 1] : s0;
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

type DecodedPcmTrack = DecodedWindowedAudioPcm;

async function decodeFileAudioPcm(
  file: File | null,
  windowRange?: { startSec: number; endSec: number },
): Promise<DecodedPcmTrack | null> {
  return decodeWindowedAudioTrackPcm(file, windowRange);
}

function sliceAndFadePcm(
  pcm: DecodedPcmTrack,
  sourceStartSec: number,
  outputDurationSec: number,
): {
  sampleRate: number;
  numberOfChannels: number;
  bitrate: number;
  channelData: Float32Array[];
} | null {
  const totalSamples = Math.max(0, Math.round(outputDurationSec * pcm.sampleRate));
  if (totalSamples <= 0) return null;

  const channelData = Array.from(
    { length: pcm.numberOfChannels },
    () => new Float32Array(totalSamples),
  );
  const fadeSamples = Math.min(
    Math.round(pcm.sampleRate * 0.025),
    Math.floor(totalSamples / 2),
  );

  // Supports negative sourceStartSec (leads with silence before t=0 of the clip)
  // while accounting for windowed PCM baseStartSec offset
  const baseStartSec = pcm.baseStartSec ?? 0;
  const srcOffsetSamples =
    sourceStartSec < 0
      ? Math.round(sourceStartSec * pcm.sampleRate)
      : Math.round((sourceStartSec - baseStartSec) * pcm.sampleRate);

  for (let ch = 0; ch < pcm.numberOfChannels; ch++) {
    const src = pcm.channels[Math.min(ch, pcm.channels.length - 1)];
    const dst = channelData[ch];

    const dstStart =
      sourceStartSec < 0
        ? Math.min(totalSamples, Math.max(0, -Math.round(sourceStartSec * pcm.sampleRate)))
        : srcOffsetSamples < 0
          ? Math.min(totalSamples, -srcOffsetSamples)
          : 0;
    const readStart = Math.max(
      0,
      sourceStartSec < 0
        ? Math.round((0 - baseStartSec) * pcm.sampleRate)
        : srcOffsetSamples,
    );
    const copyLen = Math.min(
      totalSamples - dstStart,
      Math.max(0, src.length - readStart),
    );

    for (let i = 0; i < copyLen; i++) {
      let s = src[readStart + i];
      if (fadeSamples > 0 && i < fadeSamples) {
        s *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fadeSamples);
      } else if (fadeSamples > 0 && i > copyLen - fadeSamples) {
        s *= 0.5 - 0.5 * Math.cos((Math.PI * (copyLen - i)) / fadeSamples);
      }
      dst[dstStart + i] = s;
    }
  }

  return {
    sampleRate: pcm.sampleRate,
    numberOfChannels: pcm.numberOfChannels,
    bitrate: pcm.bitrate,
    channelData,
  };
}

async function encodePcmToMuxer(
  audio: NonNullable<ReturnType<typeof sliceAndFadePcm>>,
  muxer: Mp4ChunkMuxerLike,
  signal: AbortSignal | undefined,
  onError: (err: Error) => void,
): Promise<void> {
  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => {
      muxer.addAudioChunk(chunk, meta);
    },
    error: (err) => {
      onError(err instanceof Error ? err : new Error(String(err)));
    },
  });

  audioEncoder.configure({
    codec: "mp4a.40.2",
    sampleRate: audio.sampleRate,
    numberOfChannels: audio.numberOfChannels,
    bitrate: audio.bitrate,
  });

  const chunkFrames = 1024;
  const totalSamples = audio.channelData[0].length;
  const channels = audio.numberOfChannels;

  try {
    for (let offset = 0; offset < totalSamples; offset += chunkFrames) {
      if (signal?.aborted) {
        throw new DOMException("Export canceled", "AbortError");
      }
      const framesHere = Math.min(chunkFrames, totalSamples - offset);
      const planar = new Float32Array(framesHere * channels);
      for (let ch = 0; ch < channels; ch++) {
        planar.set(
          audio.channelData[ch].subarray(offset, offset + framesHere),
          ch * framesHere,
        );
      }
      const audioData = new AudioData({
        format: "f32-planar",
        sampleRate: audio.sampleRate,
        numberOfFrames: framesHere,
        numberOfChannels: channels,
        timestamp: Math.round((offset / audio.sampleRate) * 1_000_000),
        data: planar,
      });
      audioEncoder.encode(audioData);
      audioData.close();

      while (audioEncoder.encodeQueueSize > 16) {
        await new Promise((r) => window.setTimeout(r, 4));
      }
    }
    await audioEncoder.flush();
  } finally {
    if (audioEncoder.state !== "closed") {
      audioEncoder.close();
    }
  }
}

async function loadOffscreenHtmlVideo(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    v.playsInline = true;
    v.src = url;
    let settled = false;
    const cleanup = () => {
      v.removeEventListener("loadeddata", onReady);
      v.removeEventListener("loadedmetadata", onMeta);
      v.removeEventListener("error", onError);
      window.clearTimeout(timeoutId);
    };
    const onReady = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(v);
    };
    const onMeta = () => {
      if (v.readyState >= 2) {
        onReady();
        return;
      }
      try {
        v.currentTime = 0.001;
      } catch {
        // Wait for loadeddata
      }
    };
    const fail = (msg: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      v.removeAttribute("src");
      v.src = "";
      v.load();
      reject(new Error(msg));
    };
    const onError = () => fail("Could not decode video stream in browser.");
    const timeoutId = window.setTimeout(
      () => fail("Timed out initializing browser video decoder."),
      15_000,
    );
    v.addEventListener("loadeddata", onReady);
    v.addEventListener("loadedmetadata", onMeta);
    v.addEventListener("error", onError);
    v.load();
  });
}

async function seekHtmlVideo(video: HTMLVideoElement, timeSec: number): Promise<void> {
  const clamped = Math.max(
    0,
    Math.min(
      Number.isFinite(video.duration) && video.duration > 0
        ? Math.max(0, video.duration - 0.001)
        : timeSec,
      timeSec,
    ),
  );
  if (
    !video.seeking &&
    Math.abs(video.currentTime - clamped) < 0.0005 &&
    video.readyState >= 2
  ) {
    return;
  }
  const timeoutMs = isConstrainedMobileVideoDevice() ? 1600 : 900;
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener("seeked", onSeeked);
      window.clearTimeout(timer);
      resolve();
    };
    const onSeeked = () => {
      if (!video.seeking && video.readyState >= 2) {
        finish();
      }
    };
    const timer = window.setTimeout(finish, timeoutMs);
    video.addEventListener("seeked", onSeeked);
    video.currentTime = clamped;
  });
}

// ---------------------------------------------------------------------------
// 1. Stopwatch Timer MP4 Exporter
// ---------------------------------------------------------------------------

export interface StopwatchMp4ExportOptions {
  videoUrl: string;
  sourceFile: File | null;
  startSec: number;
  stopSec: number | null;
  trimPad?: VideoLabTrimPad;
  trimInSec?: number;
  trimOutSec?: number | null;
  hudPosition: StopwatchHudPosition;
  hudScale: StopwatchHudScale;
  label?: string;
  courseName?: string;
  verticalSafeHud?: boolean;
  showWatermark?: boolean;
  maxDimension: ExportMaxDimension;
  quality: ExportQualityPreset;
  includeAudio: boolean;
  fps: 24 | 30 | 60;
  signal?: AbortSignal;
  onProgress?: (p: Mp4ExportProgress) => void;
}

export async function exportStopwatchMp4(
  options: StopwatchMp4ExportOptions,
): Promise<Mp4ExportResult> {
  const startedAtMs = performance.now();

  if (options.sourceFile) {
    try {
      return await exportStopwatchSequential(options, startedAtMs);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw err;
      }
      // Fall back cleanly to HTMLVideoElement frame seek
    }
  }

  return exportStopwatchSeekFallback(options, startedAtMs);
}

async function exportStopwatchSequential(
  options: StopwatchMp4ExportOptions,
  startedAtMs: number,
): Promise<Mp4ExportResult> {
  const {
    sourceFile,
    startSec,
    stopSec,
    trimPad,
    hudPosition,
    hudScale,
    label,
    verticalSafeHud,
    maxDimension,
    quality,
    includeAudio,
    signal,
    onProgress,
  } = options;

  if (!sourceFile) throw new Error("NO_SOURCE_FILE");

  const { ALL_FORMATS, BlobSource, Input, VideoSampleSink } =
    await import("mediabunny");

  const input = new Input({
    source: new BlobSource(sourceFile),
    formats: ALL_FORMATS,
  });

  try {
    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack) throw new Error("NO_VIDEO_TRACK");
    if (!(await videoTrack.canDecode())) throw new Error("CANNOT_DECODE");

    const [srcW, srcH, duration, fpsMetrics] = await Promise.all([
      videoTrack.getDisplayWidth(),
      videoTrack.getDisplayHeight(),
      videoTrack.computeDuration(),
      videoTrack
        .computeFrameRateMetrics({ targetPacketCount: 120 })
        .catch(() => null),
    ]);

    if (!srcW || !srcH || !Number.isFinite(duration) || duration <= 0) {
      throw new Error("INVALID_TRACK_META");
    }

    const trim =
      options.trimInSec !== undefined || options.trimOutSec !== undefined
        ? resolveStopwatchCustomTrimWindow(
            duration,
            options.trimInSec,
            options.trimOutSec,
          )
        : computeStopwatchTrimWindow(
            duration,
            startSec,
            stopSec,
            trimPad ?? "full",
          );
    const rawFps =
      fpsMetrics &&
      Number.isFinite(fpsMetrics.bestGuessFrameRate) &&
      fpsMetrics.bestGuessFrameRate >= 15 &&
      fpsMetrics.bestGuessFrameRate <= 120
        ? fpsMetrics.bestGuessFrameRate
        : options.fps;
    const targetFps = Math.min(60, Math.max(24, Math.round(rawFps)));
    const {
      config: videoConfig,
      width: outW,
      height: outH,
      didFallbackTo1080p,
    } = await resolveAvcEncoderConfig(
      srcW,
      srcH,
      maxDimension,
      targetFps,
      quality,
    );

    const estTotalFrames = Math.max(
      1,
      Math.round((trim.endSec - trim.startSec) * targetFps),
    );

    if (signal?.aborted) throw new DOMException("Export canceled", "AbortError");

    let decodedAudio: DecodedPcmTrack | null = null;
    if (includeAudio) {
      onProgress?.({
        phase: "audio",
        percent: 5,
        currentFrame: 0,
        totalFrames: estTotalFrames,
        detail: "Preparing audio stream...",
      });
      decodedAudio = await decodeFileAudioPcm(sourceFile, {
        startSec: trim.startSec,
        endSec: trim.endSec,
      });
    }

    if (signal?.aborted) throw new DOMException("Export canceled", "AbortError");

    let muxer: StreamingMp4MuxerSession | null = null;
    let videoEncoder: VideoEncoder | null = null;

    try {
      muxer = await createStreamingMp4Muxer({
        width: outW,
        height: outH,
        frameRate: targetFps,
        estimatedVideoFrames: estTotalFrames,
        estimatedDurationSec: Math.max(0.5, trim.endSec - trim.startSec),
        audio: decodedAudio
          ? {
              numberOfChannels: decodedAudio.numberOfChannels,
              sampleRate: decodedAudio.sampleRate,
            }
          : null,
      });
      const activeMuxer = muxer;

      let encoderError: Error | null = null;
      videoEncoder = new VideoEncoder({
        output: (chunk, meta) => activeMuxer.addVideoChunk(chunk, meta),
        error: (err) => {
          encoderError = err instanceof Error ? err : new Error(String(err));
        },
      });
      videoEncoder.configure(videoConfig);
      const activeEncoder = videoEncoder;

      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d", { alpha: false });
      if (!ctx) {
        throw new Error("Could not create export canvas.");
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";

      const sink = new VideoSampleSink(videoTrack, {
        hardwareAcceleration: "prefer-hardware",
      });

      const resLabel = formatResolutionTag(outW, outH);
      const attributionCourse = options.courseName || label;
      let outputTimeUs = 0;
      let lastKeyFrameUs = -10_000_000;
      let outFrameIndex = 0;
      let firstEncodedSourceSec: number | null = null;

      for await (const sample of sink.samples(
        Math.max(0, trim.startSec - 0.05),
        trim.endSec + 0.05,
      )) {
        try {
          if (signal?.aborted) {
            throw new DOMException("Export canceled", "AbortError");
          }
          if (encoderError) throw encoderError;

          const sampleTs = Math.max(0, sample.timestamp);
          const sampleDurSec =
            sample.duration > 0 && Number.isFinite(sample.duration)
              ? sample.duration
              : 1 / targetFps;

          if (sampleTs + sampleDurSec < trim.startSec - 0.002) continue;
          if (sampleTs > trim.endSec + 0.002) break;

          if (firstEncodedSourceSec === null) {
            firstEncodedSourceSec = sampleTs;
          }

          sample.draw(ctx, 0, 0, outW, outH);
          const clock = computeStopwatchClock(sampleTs, startSec, stopSec);
          renderStopwatchHudToCanvas(ctx, outW, outH, {
            elapsedSec: clock.elapsedSec,
            state: clock.state,
            position: hudPosition,
            scale: hudScale,
            label,
            verticalSafeHud,
          });
          if (options.showWatermark !== false) {
            renderVideoLabAttributionWatermark(ctx, outW, outH, {
              courseName: attributionCourse,
              avoidCorner:
                hudPosition === "bottom-right" ? "bottom-right" : undefined,
            });
          }

          const sampleDurUs = Math.max(
            1000,
            Math.round(sampleDurSec * 1_000_000),
          );
          const isKey =
            outFrameIndex === 0 || outputTimeUs - lastKeyFrameUs >= 2_000_000;
          const vf = new VideoFrame(canvas, {
            timestamp: outputTimeUs,
            duration: sampleDurUs,
          });
          activeEncoder.encode(vf, { keyFrame: isKey });
          vf.close();
          if (isKey) lastKeyFrameUs = outputTimeUs;
          outputTimeUs += sampleDurUs;
          outFrameIndex++;

          const maxEncoderQueue = getSafeVideoEncoderQueueLimit();
          while (activeEncoder.encodeQueueSize > maxEncoderQueue) {
            await new Promise((r) => window.setTimeout(r, 4));
          }
          await activeMuxer.waitForDrain();

          if (outFrameIndex % 10 === 0) {
            onProgress?.({
              phase: "encoding",
              percent: Math.min(
                92,
                8 + Math.round((outFrameIndex / estTotalFrames) * 84),
              ),
              currentFrame: outFrameIndex,
              totalFrames: estTotalFrames,
              detail: `Encoding ${resLabel} · frame ${outFrameIndex} / ~${estTotalFrames}...`,
            });
          }
        } finally {
          sample.close();
        }
      }

      if (outFrameIndex === 0) throw new Error("ZERO_FRAMES");

      await activeEncoder.flush();
      activeEncoder.close();
      if (encoderError) throw encoderError;

      let hasMuxedAudio = false;
      if (decodedAudio) {
        onProgress?.({
          phase: "audio",
          percent: 95,
          currentFrame: outFrameIndex,
          totalFrames: outFrameIndex,
          detail: "Muxing audio track...",
        });
        const sliced = sliceAndFadePcm(
          decodedAudio,
          firstEncodedSourceSec ?? trim.startSec,
          outputTimeUs / 1_000_000,
        );
        if (sliced) {
          await encodePcmToMuxer(sliced, activeMuxer, signal, (err) => {
            encoderError = err;
          });
          if (encoderError) throw encoderError;
          hasMuxedAudio = true;
        }
      }

      const blob = await activeMuxer.finalizeToBlob();
      const baseSlug = slugifyFilenamePart(
        options.courseName || label || "asr-run",
        "asr-run",
      );
      const finalRunTime =
        stopSec !== null && stopSec > startSec
          ? `_${formatAnnotatorTimer(stopSec - startSec).replace(/[:.]/g, "-")}`
          : "";

      onProgress?.({
        phase: "finalizing",
        percent: 100,
        currentFrame: outFrameIndex,
        totalFrames: outFrameIndex,
        detail: `${resLabel} MP4 ready.`,
      });

      return {
        blob,
        filename: `${baseSlug}${finalRunTime}_timer_${resLabel.toLowerCase()}.mp4`,
        width: outW,
        height: outH,
        fps: targetFps,
        durationSec: outputTimeUs / 1_000_000,
        hasAudio: hasMuxedAudio,
        renderTimeSec: (performance.now() - startedAtMs) / 1000,
        engine: "hardware-sequential",
        didFallbackTo1080p,
      };
    } catch (err) {
      await muxer?.abortCleanup();
      try {
        if (videoEncoder && videoEncoder.state !== "closed") {
          videoEncoder.close();
        }
      } catch {
        // Ignore cleanup errors
      }
      throw err;
    }
  } finally {
    input.dispose();
  }
}

async function exportStopwatchSeekFallback(
  options: StopwatchMp4ExportOptions,
  startedAtMs: number,
): Promise<Mp4ExportResult> {
  const {
    videoUrl,
    sourceFile,
    startSec,
    stopSec,
    trimPad,
    hudPosition,
    hudScale,
    label,
    verticalSafeHud,
    maxDimension,
    quality,
    includeAudio,
    fps,
    signal,
    onProgress,
  } = options;

  const [video, probedMeta] = await Promise.all([
    loadOffscreenHtmlVideo(videoUrl),
    sourceFile ? probeVideoFile(sourceFile).catch(() => null) : Promise.resolve(null),
  ]);
  let muxer: StreamingMp4MuxerSession | null = null;
  let videoEncoder: VideoEncoder | null = null;

  try {
    const resolvedDims = resolveDisplayVideoDimensions(
      { width: video.videoWidth, height: video.videoHeight },
      probedMeta,
    );
    const srcW = resolvedDims.width;
    const srcH = resolvedDims.height;
    const duration = video.duration;
    if (!srcW || !srcH || !Number.isFinite(duration) || duration <= 0) {
      throw new Error("Unable to read source video dimensions.");
    }

    const trim =
      options.trimInSec !== undefined || options.trimOutSec !== undefined
        ? resolveStopwatchCustomTrimWindow(
            duration,
            options.trimInSec,
            options.trimOutSec,
          )
        : computeStopwatchTrimWindow(
            duration,
            startSec,
            stopSec,
            trimPad ?? "full",
          );
    const {
      config: videoConfig,
      width: outW,
      height: outH,
      didFallbackTo1080p,
    } = await resolveAvcEncoderConfig(
      srcW,
      srcH,
      maxDimension,
      fps,
      quality,
    );
    const totalFrames = Math.max(
      1,
      Math.round((trim.endSec - trim.startSec) * fps),
    );
    const resLabel = formatResolutionTag(outW, outH);
    const attributionCourse = options.courseName || label;

    if (signal?.aborted) throw new DOMException("Export canceled", "AbortError");

    let decodedAudio: DecodedPcmTrack | null = null;
    if (includeAudio) {
      decodedAudio = await decodeFileAudioPcm(sourceFile, {
        startSec: trim.startSec,
        endSec: trim.endSec,
      });
    }

    if (signal?.aborted) throw new DOMException("Export canceled", "AbortError");

    muxer = await createStreamingMp4Muxer({
      width: outW,
      height: outH,
      frameRate: fps,
      estimatedVideoFrames: totalFrames,
      estimatedDurationSec: Math.max(0.5, totalFrames / fps),
      audio: decodedAudio
        ? {
            numberOfChannels: decodedAudio.numberOfChannels,
            sampleRate: decodedAudio.sampleRate,
          }
        : null,
    });
    const activeMuxer = muxer;

    let encoderError: Error | null = null;
    videoEncoder = new VideoEncoder({
      output: (chunk, meta) => activeMuxer.addVideoChunk(chunk, meta),
      error: (err) => {
        encoderError = err instanceof Error ? err : new Error(String(err));
      },
    });
    videoEncoder.configure(videoConfig);
    const activeEncoder = videoEncoder;

    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) {
      throw new Error("Could not create export canvas.");
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    const frameDurationUs = Math.round(1_000_000 / fps);
    const maxEncoderQueue = getSafeVideoEncoderQueueLimit();

    for (let i = 0; i < totalFrames; i++) {
      if (signal?.aborted) throw new DOMException("Export canceled", "AbortError");
      if (encoderError) throw encoderError;

      const t = Math.min(trim.endSec, trim.startSec + i / fps);
      await seekHtmlVideo(video, t);
      ctx.drawImage(video, 0, 0, outW, outH);

      const clock = computeStopwatchClock(t, startSec, stopSec);
      renderStopwatchHudToCanvas(ctx, outW, outH, {
        elapsedSec: clock.elapsedSec,
        state: clock.state,
        position: hudPosition,
        scale: hudScale,
        label,
        verticalSafeHud,
      });
      if (options.showWatermark !== false) {
        renderVideoLabAttributionWatermark(ctx, outW, outH, {
          courseName: attributionCourse,
          avoidCorner:
            hudPosition === "bottom-right" ? "bottom-right" : undefined,
        });
      }

      const vf = new VideoFrame(canvas, {
        timestamp: i * frameDurationUs,
        duration: frameDurationUs,
      });
      activeEncoder.encode(vf, { keyFrame: i === 0 || i % (fps * 2) === 0 });
      vf.close();

      while (activeEncoder.encodeQueueSize > maxEncoderQueue) {
        await new Promise((r) => window.setTimeout(r, 4));
      }
      await activeMuxer.waitForDrain();

      if (i % 8 === 0) {
        onProgress?.({
          phase: "encoding",
          percent: Math.min(92, 8 + Math.round((i / totalFrames) * 84)),
          currentFrame: i + 1,
          totalFrames,
          detail: `Encoding ${resLabel} · frame ${i + 1} / ${totalFrames}...`,
        });
      }
    }

    await activeEncoder.flush();
    activeEncoder.close();
    if (encoderError) throw encoderError;

    let hasMuxedAudio = false;
    if (decodedAudio) {
      const sliced = sliceAndFadePcm(
        decodedAudio,
        trim.startSec,
        totalFrames / fps,
      );
      if (sliced) {
        await encodePcmToMuxer(sliced, activeMuxer, signal, (err) => {
          encoderError = err;
        });
        if (encoderError) throw encoderError;
        hasMuxedAudio = true;
      }
    }

    const blob = await activeMuxer.finalizeToBlob();
    const baseSlug = slugifyFilenamePart(
      options.courseName || label || "asr-run",
      "asr-run",
    );
    const finalRunTime =
      stopSec !== null && stopSec > startSec
        ? `_${formatAnnotatorTimer(stopSec - startSec).replace(/[:.]/g, "-")}`
        : "";

    return {
      blob,
      filename: `${baseSlug}${finalRunTime}_timer_${resLabel.toLowerCase()}.mp4`,
      width: outW,
      height: outH,
      fps,
      durationSec: totalFrames / fps,
      hasAudio: hasMuxedAudio,
      renderTimeSec: (performance.now() - startedAtMs) / 1000,
      engine: "seek-fallback",
      didFallbackTo1080p,
    };
  } catch (err) {
    await muxer?.abortCleanup();
    try {
      if (videoEncoder && videoEncoder.state !== "closed") {
        videoEncoder.close();
      }
    } catch {
      // Ignore cleanup
    }
    throw err;
  } finally {
    video.removeAttribute("src");
    video.src = "";
    video.load();
  }
}

// ---------------------------------------------------------------------------
// 2. Multi-Clip Side-by-Side Run Compare Math, Layout Matrix & Exporter
// ---------------------------------------------------------------------------

export type CompareAspectPreset = "9:16" | "16:9" | "1:1";

export type CompareLayoutId =
  | "2-stack"
  | "2-side"
  | "3-stack"
  | "3-side"
  | "4-grid"
  | "4-side"
  | "4-stack";

export type CompareAudioMode =
  | "clip-0"
  | "clip-1"
  | "clip-2"
  | "clip-3"
  | "mix"
  | "mute";

export interface CompareLayoutOption {
  id: CompareLayoutId;
  label: string;
  badgeLabel: string;
}

export interface CompareLayoutGroup {
  count: 2 | 3 | 4;
  heading: string;
  options: readonly CompareLayoutOption[];
}

export interface CompareCellRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CompareClipSpec {
  id: string;
  label: string;
  file: File | null;
  videoUrl: string | null;
  durationSec: number;
  width: number;
  height: number;
  fps: 24 | 30 | 60;
  /** Shared virtual t = 0.00 sync mark (e.g. initial start touch or mid-course obstacle touch) */
  syncSec: number;
  /** True once user explicitly marks or nudges Start (or clip arrives pre-timed) */
  startMarked?: boolean;
  /** Optional finish mark; when set, displays live per-run clock that locks statically on finish */
  finishSec: number | null;
  /** Normalized focal pan in [-1, 1] */
  panX: number;
  panY: number;
  /** Focal zoom multiplier in [0.5, 2.5] (1.0 = cover fill; < 1.0 = centered zoom-out / fit) */
  zoom: number;
}

export const MIN_COMPARE_BORDER_PX = 0;
export const MAX_COMPARE_BORDER_PX = 12;
export const DEFAULT_COMPARE_BORDER_PX = 2;

export function clampCompareBorderPx(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_COMPARE_BORDER_PX;
  return Math.max(
    MIN_COMPARE_BORDER_PX,
    Math.min(MAX_COMPARE_BORDER_PX, Math.round(value)),
  );
}

/**
 * Resolves the exact integer pixel divider gap for a given canvas resolution
 * from a 1080p-short-edge baseline `borderPx` (`0..12`).
 * `0` strictly returns `0` (flush frameless border); `>= 1` scales proportionally
 * across 720p preview, 1080p, and 4K (`2160` short edge) while staying >= 1px.
 */
export function resolveCompareCanvasGapPx(
  borderPx: number,
  canvasWidth: number,
  canvasHeight: number,
): number {
  const clean = clampCompareBorderPx(borderPx);
  if (clean <= 0) return 0;
  const shortEdge = Math.max(1, Math.min(canvasWidth, canvasHeight));
  return Math.max(1, Math.round((clean * shortEdge) / 1080));
}

const COMPARE_LAYOUTS_2: CompareLayoutOption[] = [
  { id: "2-side", label: "Split", badgeLabel: "2 Split" },
  { id: "2-stack", label: "Stack", badgeLabel: "2 Stack" },
];

const COMPARE_LAYOUTS_3: CompareLayoutOption[] = [
  { id: "3-side", label: "3 Cols", badgeLabel: "3 Cols" },
  { id: "3-stack", label: "3 Rows", badgeLabel: "3 Rows" },
];

const COMPARE_LAYOUTS_4_ALL: CompareLayoutOption[] = [
  { id: "4-grid", label: "2×2", badgeLabel: "2×2" },
  { id: "4-side", label: "4 Cols", badgeLabel: "4 Cols" },
  { id: "4-stack", label: "4 Rows", badgeLabel: "4 Rows" },
];

const COMPARE_LAYOUTS_4_PORTRAIT: CompareLayoutOption[] = [
  COMPARE_LAYOUTS_4_ALL[0],
  COMPARE_LAYOUTS_4_ALL[2],
];

const COMPARE_LAYOUTS_4_LANDSCAPE: CompareLayoutOption[] = [
  COMPARE_LAYOUTS_4_ALL[0],
  COMPARE_LAYOUTS_4_ALL[1],
];

const COMPARE_LAYOUTS_4_SQUARE: CompareLayoutOption[] = [
  COMPARE_LAYOUTS_4_ALL[0],
];

export const COMPARE_LAYOUT_GROUPS: readonly CompareLayoutGroup[] = [
  { count: 2, heading: "2 frames", options: COMPARE_LAYOUTS_2 },
  { count: 3, heading: "3 frames", options: COMPARE_LAYOUTS_3 },
  { count: 4, heading: "4 frames", options: COMPARE_LAYOUTS_4_ALL },
];

export function getCompareLayoutsForCount(
  count: 2 | 3 | 4,
  aspect?: CompareAspectPreset,
): CompareLayoutOption[] {
  if (count === 2) return COMPARE_LAYOUTS_2;
  if (count === 3) return COMPARE_LAYOUTS_3;
  if (aspect === "9:16") return COMPARE_LAYOUTS_4_PORTRAIT;
  if (aspect === "16:9") return COMPARE_LAYOUTS_4_LANDSCAPE;
  if (aspect === "1:1") return COMPARE_LAYOUTS_4_SQUARE;
  return COMPARE_LAYOUTS_4_ALL;
}

export function findCompareLayoutMeta(
  layout: CompareLayoutId,
): { count: 2 | 3 | 4; option: CompareLayoutOption } | null {
  for (const group of COMPARE_LAYOUT_GROUPS) {
    const option = group.options.find((opt) => opt.id === layout);
    if (option) {
      return { count: group.count, option };
    }
  }
  return null;
}

export function getDefaultCompareLayout(
  count: 2 | 3 | 4,
  aspect: CompareAspectPreset,
): CompareLayoutId {
  if (count === 2) {
    return aspect === "9:16" ? "2-stack" : "2-side";
  }
  if (count === 3) {
    return aspect === "9:16" ? "3-stack" : "3-side";
  }
  return "4-grid";
}

export function isLayoutValidForCount(
  layout: CompareLayoutId,
  count: 2 | 3 | 4,
  aspect?: CompareAspectPreset,
): boolean {
  return getCompareLayoutsForCount(count, aspect).some(
    (opt) => opt.id === layout,
  );
}

export function resolveCompareCanvasDimensions(
  aspect: CompareAspectPreset,
  maxDimension: ExportMaxDimension,
): { width: number; height: number } {
  const is4k = maxDimension >= 3840;
  if (aspect === "9:16") {
    return is4k ? { width: 2160, height: 3840 } : { width: 1080, height: 1920 };
  }
  if (aspect === "1:1") {
    return is4k ? { width: 2160, height: 2160 } : { width: 1080, height: 1080 };
  }
  return is4k ? { width: 3840, height: 2160 } : { width: 1920, height: 1080 };
}

export function computeCompareCellRects(
  canvasW: number,
  canvasH: number,
  count: 2 | 3 | 4,
  layout: CompareLayoutId,
  gapPx = 4,
): CompareCellRect[] {
  const g = Math.max(0, Math.round(gapPx));

  const splitCols = (cols: number, y: number, h: number): CompareCellRect[] => {
    const totalGap = g * (cols - 1);
    const baseW = Math.floor((canvasW - totalGap) / cols);
    return Array.from({ length: cols }, (_, i) => {
      const x = i * (baseW + g);
      const width = i === cols - 1 ? canvasW - x : baseW;
      return { x, y, width, height: h };
    });
  };

  const splitRows = (rows: number, x: number, w: number): CompareCellRect[] => {
    const totalGap = g * (rows - 1);
    const baseH = Math.floor((canvasH - totalGap) / rows);
    return Array.from({ length: rows }, (_, i) => {
      const y = i * (baseH + g);
      const height = i === rows - 1 ? canvasH - y : baseH;
      return { x, y, width: w, height };
    });
  };

  if (count === 2) {
    return layout === "2-stack"
      ? splitRows(2, 0, canvasW)
      : splitCols(2, 0, canvasH);
  }

  if (count === 3) {
    return layout === "3-stack"
      ? splitRows(3, 0, canvasW)
      : splitCols(3, 0, canvasH);
  }

  // count === 4
  if (layout === "4-side") return splitCols(4, 0, canvasH);
  if (layout === "4-stack") return splitRows(4, 0, canvasW);

  // Default 2x2 grid
  const topH = Math.floor((canvasH - g) / 2);
  const botY = topH + g;
  const botH = canvasH - botY;
  return [...splitCols(2, 0, topH), ...splitCols(2, botY, botH)];
}

export interface CompareMasterWindow {
  minRelSec: number;
  maxRelSec: number;
  totalDurationSec: number;
  fastestRunSec: number | null;
}

export interface CompareCustomTrim {
  inRelSec?: number | null;
  outRelSec?: number | null;
}

export function computeCompareMasterWindow(
  clips: CompareClipSpec[],
  padPreset: VideoLabTrimPad = "full",
  customTrim?: CompareCustomTrim,
): CompareMasterWindow {
  const active = clips.filter((c) => Boolean(c.videoUrl) && c.durationSec > 0);
  if (active.length === 0) {
    return {
      minRelSec: 0,
      maxRelSec: 0,
      totalDurationSec: 0,
      fastestRunSec: null,
    };
  }

  const runDurations = active
    .filter(
      (c) =>
        c.finishSec !== null &&
        Number.isFinite(c.finishSec) &&
        c.finishSec > c.syncSec,
    )
    .map((c) => (c.finishSec as number) - c.syncSec);

  const fastestRunSec =
    runDurations.length > 0 ? Math.min(...runDurations) : null;

  const fullPreRoll = Math.max(0, ...active.map((c) => Math.max(0, c.syncSec)));
  const fullPostRoll = Math.max(
    0.1,
    ...active.map((c) => Math.max(0.1, c.durationSec - c.syncSec)),
  );
  const fullMinRel = -fullPreRoll;
  const fullMaxRel = fullPostRoll;

  let minRelSec = fullMinRel;
  let maxRelSec = fullMaxRel;

  if (padPreset !== "full") {
    const pad = padPreset;
    const preRoll = Math.min(pad, fullPreRoll);
    const postRolls = active.map((c) => {
      const maxTail = Math.max(0.1, c.durationSec - c.syncSec);
      if (c.finishSec !== null && c.finishSec > c.syncSec) {
        return Math.min(maxTail, c.finishSec - c.syncSec + pad);
      }
      return maxTail;
    });
    const postRoll = Math.max(0.2, ...postRolls);
    minRelSec = -preRoll;
    maxRelSec = postRoll;
  }

  if (
    customTrim &&
    (typeof customTrim.inRelSec === "number" ||
      typeof customTrim.outRelSec === "number")
  ) {
    const reqIn =
      typeof customTrim.inRelSec === "number" &&
      Number.isFinite(customTrim.inRelSec)
        ? Math.max(fullMinRel, Math.min(fullMaxRel, customTrim.inRelSec))
        : minRelSec;
    const reqOut =
      typeof customTrim.outRelSec === "number" &&
      Number.isFinite(customTrim.outRelSec)
        ? Math.max(fullMinRel, Math.min(fullMaxRel, customTrim.outRelSec))
        : maxRelSec;

    if (reqOut > reqIn + 0.08) {
      minRelSec = reqIn;
      maxRelSec = reqOut;
    }
  }

  return {
    minRelSec,
    maxRelSec,
    totalDurationSec: Math.max(0.1, maxRelSec - minRelSec),
    fastestRunSec,
  };
}

export function mapRelTimeToClipTime(
  clip: Pick<CompareClipSpec, "syncSec" | "durationSec">,
  relSec: number,
): number {
  const maxT = Math.max(0, clip.durationSec - 0.001);
  return Math.max(0, Math.min(maxT, clip.syncSec + relSec));
}

export function computeCoverDrawPlacement(
  srcW: number,
  srcH: number,
  cell: CompareCellRect,
  panX: number,
  panY: number,
  zoom: number,
): {
  dx: number;
  dy: number;
  drawW: number;
  drawH: number;
  overflowX: number;
  overflowY: number;
} {
  const safeSrcW = Math.max(1, srcW);
  const safeSrcH = Math.max(1, srcH);
  const clampedZoom = Math.max(
    0.25,
    Math.min(2.5, Number.isFinite(zoom) ? zoom : 1),
  );
  const clampedPanX = Math.max(-1, Math.min(1, Number.isFinite(panX) ? panX : 0));
  const clampedPanY = Math.max(-1, Math.min(1, Number.isFinite(panY) ? panY : 0));

  const scale =
    Math.max(cell.width / safeSrcW, cell.height / safeSrcH) * clampedZoom;
  const drawW = safeSrcW * scale;
  const drawH = safeSrcH * scale;
  const overflowX = Math.max(0, (drawW - cell.width) / 2);
  const overflowY = Math.max(0, (drawH - cell.height) / 2);

  const dx = cell.x + (cell.width - drawW) / 2 - clampedPanX * overflowX;
  const dy = cell.y + (cell.height - drawH) / 2 - clampedPanY * overflowY;

  return { dx, dy, drawW, drawH, overflowX, overflowY };
}

/**
 * Computes CSS percentage placement inside a clipped Compare cell `div` matching
 * `computeCoverDrawPlacement` 1:1 so live hardware `<video>` cells and exported MP4
 * frames share pixel-identical crop, pan, and zoom geometry.
 */
export function computeCompareCssVideoPlacement(
  srcW: number,
  srcH: number,
  cell: CompareCellRect,
  panX: number,
  panY: number,
  zoom: number,
): {
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
} {
  const safeCellW = Math.max(1, cell.width);
  const safeCellH = Math.max(1, cell.height);
  const { dx, dy, drawW, drawH } = computeCoverDrawPlacement(
    srcW,
    srcH,
    cell,
    panX,
    panY,
    zoom,
  );
  return {
    leftPct: ((dx - cell.x) / safeCellW) * 100,
    topPct: ((dy - cell.y) / safeCellH) * 100,
    widthPct: (drawW / safeCellW) * 100,
    heightPct: (drawH / safeCellH) * 100,
  };
}

export function renderCompareCellHud(
  ctx: CanvasRenderingContext2D,
  cell: CompareCellRect,
  options: {
    label: string;
    relSec: number;
    runDurationSec: number | null;
    fastestRunSec: number | null;
    compareFinishedCount: number;
    showTimer: boolean;
    hudScale?: number;
    isActiveSlot?: boolean;
  },
): void {
  const baseUnit = Math.max(0.42, Math.min(cell.width, cell.height) / 540);
  const scaleMult =
    typeof options.hudScale === "number" && Number.isFinite(options.hudScale)
      ? Math.max(0.6, Math.min(2.0, options.hudScale))
      : 1;
  const unit = Math.max(0.38, baseUnit * scaleMult);
  const pad = Math.max(8, Math.round(14 * baseUnit));
  const displayFont = '"Space Grotesk", system-ui, -apple-system, sans-serif';
  const monoFont = '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace';

  ctx.save();
  ctx.beginPath();
  ctx.rect(cell.x, cell.y, cell.width, cell.height);
  ctx.clip();

  // Top-left runner / attempt tag
  const cleanLabel = options.label.trim().toUpperCase();
  if (cleanLabel) {
    const lFont = Math.max(10, Math.round(13 * unit));
    ctx.font = `700 ${lFont}px ${displayFont}`;
    const px = Math.round(10 * unit);
    const py = Math.round(6 * unit);
    const maxW = Math.round(cell.width * (options.showTimer ? 0.44 : 0.78));
    const bw = Math.min(
      maxW,
      Math.round(ctx.measureText(cleanLabel).width + px * 1.8),
    );
    const bh = Math.round(lFont + py * 1.8);
    const rad = Math.max(4, Math.round(5 * unit));

    ctx.fillStyle = "rgba(6, 7, 10, 0.9)";
    roundRectPath(ctx, cell.x + pad, cell.y + pad, bw, bh, rad);
    ctx.fill();

    ctx.strokeStyle = options.isActiveSlot
      ? "rgba(255, 255, 255, 0.55)"
      : "rgba(255, 255, 255, 0.16)";
    ctx.lineWidth = Math.max(1, 1.1 * unit);
    roundRectPath(ctx, cell.x + pad, cell.y + pad, bw, bh, rad);
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(
      cleanLabel,
      cell.x + pad + Math.round(px * 0.9),
      cell.y + pad + bh / 2 + unit * 0.3,
      Math.max(20, bw - px * 1.6),
    );
  }

  // Top-right synchronized per-run clock & finish delta (White 0.00 -> Green Start -> Red Stop)
  if (options.showTimer) {
    let state: "pre" | "running" | "finished" = "running";
    let elapsed = Math.max(0, options.relSec);

    if (options.relSec < -0.0005) {
      state = "pre";
      elapsed = 0;
    } else if (
      options.runDurationSec !== null &&
      options.relSec >= options.runDurationSec - 0.0005
    ) {
      state = "finished";
      elapsed = options.runDurationSec;
    }

    const isWinner =
      state === "finished" &&
      options.runDurationSec !== null &&
      options.fastestRunSec !== null &&
      options.runDurationSec <= options.fastestRunSec + 0.004;

    const deltaSec =
      state === "finished" &&
      !isWinner &&
      options.compareFinishedCount >= 2 &&
      options.runDurationSec !== null &&
      options.fastestRunSec !== null
        ? Math.max(0, options.runDurationSec - options.fastestRunSec)
        : null;

    const timeStr = formatAnnotatorTimer(elapsed);
    const deltaStr =
      deltaSec !== null && deltaSec >= 0.005
        ? `+${formatAnnotatorTimer(deltaSec)}`
        : "";

    let timerUnit = unit;
    const maxTimerW = Math.max(
      64,
      Math.round(cell.width * (cleanLabel ? 0.5 : 0.86)),
    );

    const measureClock = (u: number) => {
      const tFont = Math.max(13, Math.round(22 * u));
      const dFont = Math.max(10, Math.round(13 * u));
      const px = Math.round(11 * u);
      const py = Math.round(7 * u);
      const stripeW = Math.max(3.5, Math.round(5 * u));

      ctx.font = `800 ${tFont}px ${monoFont}`;
      const tw = ctx.measureText(timeStr).width;
      let dw = 0;
      if (deltaStr) {
        ctx.font = `700 ${dFont}px ${monoFont}`;
        dw = ctx.measureText(deltaStr).width + Math.round(7 * u);
      }
      const bw = Math.round(stripeW + px * 1.7 + tw + dw);
      const bh = Math.round(tFont + py * 1.7);
      return { tFont, dFont, px, stripeW, tw, bw, bh };
    };

    let cm = measureClock(timerUnit);
    if (cm.bw > maxTimerW && cm.bw > 0) {
      timerUnit = Math.max(0.32, timerUnit * (maxTimerW / cm.bw));
      cm = measureClock(timerUnit);
    }

    const { tFont, dFont, px, stripeW, tw, bw, bh } = cm;
    const bx = cell.x + cell.width - pad - bw;
    const by = cell.y + pad;
    const rad = Math.max(4, Math.round(5 * timerUnit));

    const palette = resolveVideoLabTimerStatePalette(state);

    ctx.fillStyle = "rgba(6, 7, 10, 0.92)";
    roundRectPath(ctx, bx, by, bw, bh, rad);
    ctx.fill();

    ctx.save();
    roundRectPath(ctx, bx, by, bw, bh, rad);
    ctx.clip();
    ctx.fillStyle = palette.stripeColor;
    ctx.fillRect(bx, by, stripeW, bh);
    ctx.restore();

    ctx.strokeStyle = palette.borderColor;
    ctx.lineWidth = Math.max(1, 1.15 * timerUnit);
    roundRectPath(ctx, bx, by, bw, bh, rad);
    ctx.stroke();

    const tx = bx + stripeW + Math.round(px * 0.8);
    const ty = by + bh / 2 + timerUnit * 0.35;

    ctx.font = `800 ${tFont}px ${monoFont}`;
    ctx.fillStyle = palette.textColor;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(timeStr, tx, ty);

    if (deltaStr) {
      ctx.font = `700 ${dFont}px ${monoFont}`;
      ctx.fillStyle = "#fcd34d";
      ctx.fillText(deltaStr, tx + tw + Math.round(6 * timerUnit), ty);
    }
  }

  ctx.restore();
}

export interface CompareMp4ExportOptions {
  clips: CompareClipSpec[];
  slotCount: 2 | 3 | 4;
  aspect: CompareAspectPreset;
  layout: CompareLayoutId;
  /** Divider border thickness in 1080p baseline pixels (`0..12`, default `2`) */
  borderPx?: number;
  trimPad?: VideoLabTrimPad;
  customTrim?: CompareCustomTrim;
  showTimers: boolean;
  hudScale?: number;
  showWatermark?: boolean;
  audioMode: CompareAudioMode;
  maxDimension: ExportMaxDimension;
  quality: ExportQualityPreset;
  fps: 24 | 30 | 60;
  titleSlug?: string;
  signal?: AbortSignal;
  onProgress?: (p: Mp4ExportProgress) => void;
}

interface ClipFrameProvider {
  drawFrameAtIndex: (
    frameIdx: number,
    clipTimeSec: number,
    ctx: CanvasRenderingContext2D,
    cell: CompareCellRect,
  ) => Promise<void>;
  dispose: () => void;
}

async function createClipFrameProvider(
  clip: CompareClipSpec,
  clipTimestamps: number[],
): Promise<ClipFrameProvider> {
  if (clip.file) {
    const { ALL_FORMATS, BlobSource, Input, VideoSampleSink } =
      await import("mediabunny");
    const input = new Input({
      source: new BlobSource(clip.file),
      formats: ALL_FORMATS,
    });
    try {
      const videoTrack = await input.getPrimaryVideoTrack();
      if (videoTrack && (await videoTrack.canDecode())) {
        const [dispW, dispH, rawFirstTs] = await Promise.all([
          videoTrack.getDisplayWidth(),
          videoTrack.getDisplayHeight(),
          videoTrack.getFirstTimestamp().catch(() => 0),
        ]);
        const firstTs =
          Number.isFinite(rawFirstTs) && rawFirstTs > 0 ? rawFirstTs : 0;
        const safeTimestamps = clipTimestamps.map((t) => Math.max(firstTs, t));
        const sink = new VideoSampleSink(videoTrack, {
          hardwareAcceleration: "prefer-hardware",
        });
        const gen = sink.samplesAtTimestamps(safeTimestamps);
        const iter = gen[Symbol.asyncIterator]();
        let lastValidSample: VideoSample | null = null;
        let currentIdx = -1;

        return {
          drawFrameAtIndex: async (frameIdx, _clipTimeSec, ctx, cell) => {
            while (currentIdx < frameIdx) {
              const nextRes = await iter.next();
              currentIdx++;
              if (!nextRes.done && nextRes.value) {
                if (lastValidSample && lastValidSample !== nextRes.value) {
                  lastValidSample.close();
                }
                lastValidSample = nextRes.value;
              }
            }
            if (!lastValidSample) {
              lastValidSample = await sink.getSample(firstTs).catch(() => null);
            }
            if (!lastValidSample) return;
            const srcW = lastValidSample.displayWidth || dispW || clip.width;
            const srcH = lastValidSample.displayHeight || dispH || clip.height;
            const { dx, dy, drawW, drawH } = computeCoverDrawPlacement(
              srcW,
              srcH,
              cell,
              clip.panX,
              clip.panY,
              clip.zoom,
            );
            ctx.save();
            ctx.beginPath();
            ctx.rect(cell.x, cell.y, cell.width, cell.height);
            ctx.clip();
            lastValidSample.draw(ctx, dx, dy, drawW, drawH);
            ctx.restore();
          },
          dispose: () => {
            try {
              lastValidSample?.close();
              lastValidSample = null;
            } catch {
              // Ignore
            }
            void iter.return?.();
            input.dispose();
          },
        };
      }
    } catch {
      input.dispose();
    }
    input.dispose();
  }

  // Fallback to offscreen HTMLVideoElement seek for non-WebCodecs containers
  if (!clip.videoUrl) {
    return {
      drawFrameAtIndex: async () => {},
      dispose: () => {},
    };
  }

  const fallbackMeta = clip.file ? await probeVideoFile(clip.file) : null;
  const video = await loadOffscreenHtmlVideo(clip.videoUrl);
  const resolvedVideoDims = resolveDisplayVideoDimensions(
    video.videoWidth > 0 && video.videoHeight > 0
      ? { width: video.videoWidth, height: video.videoHeight }
      : null,
    fallbackMeta ??
      (clip.width > 0 && clip.height > 0
        ? { width: clip.width, height: clip.height }
        : null),
  );
  const resolvedSrcW = resolvedVideoDims.width || clip.width || 1920;
  const resolvedSrcH = resolvedVideoDims.height || clip.height || 1080;

  return {
    drawFrameAtIndex: async (_frameIdx, clipTimeSec, ctx, cell) => {
      await seekHtmlVideo(video, clipTimeSec);
      const { dx, dy, drawW, drawH } = computeCoverDrawPlacement(
        resolvedSrcW,
        resolvedSrcH,
        cell,
        clip.panX,
        clip.panY,
        clip.zoom,
      );
      ctx.save();
      ctx.beginPath();
      ctx.rect(cell.x, cell.y, cell.width, cell.height);
      ctx.clip();
      ctx.drawImage(video, dx, dy, drawW, drawH);
      ctx.restore();
    },
    dispose: () => {
      video.removeAttribute("src");
      video.load();
    },
  };
}

async function buildCompareAudioTrack(
  clips: CompareClipSpec[],
  audioMode: CompareAudioMode,
  minRelSec: number,
  totalDurationSec: number,
): Promise<ReturnType<typeof sliceAndFadePcm>> {
  if (audioMode === "mute" || totalDurationSec <= 0) return null;

  if (audioMode.startsWith("clip-")) {
    const idx = Number(audioMode.replace("clip-", ""));
    const targetClip = clips[idx];
    if (!targetClip?.file) return null;
    const clipStart = targetClip.syncSec + minRelSec;
    const pcm = await decodeFileAudioPcm(targetClip.file, {
      startSec: Math.max(0, clipStart),
      endSec: Math.max(0, clipStart + totalDurationSec),
    });
    if (!pcm) return null;
    return sliceAndFadePcm(pcm, clipStart, totalDurationSec);
  }

  // Mix all available clip audio streams aligned to t_rel = 0.00 (resampling mismatched sample rates)
  const decodedEntries = await Promise.all(
    clips.map(async (c) => {
      if (!c.file) return null;
      const clipStart = c.syncSec + minRelSec;
      const pcm = await decodeFileAudioPcm(c.file, {
        startSec: Math.max(0, clipStart),
        endSec: Math.max(0, clipStart + totalDurationSec),
      });
      return pcm ? { clip: c, pcm } : null;
    }),
  );
  const valid = decodedEntries.filter(
    (e): e is { clip: CompareClipSpec; pcm: DecodedPcmTrack } => e !== null,
  );
  if (valid.length === 0) return null;
  if (valid.length === 1) {
    return sliceAndFadePcm(
      valid[0].pcm,
      valid[0].clip.syncSec + minRelSec,
      totalDurationSec,
    );
  }

  const baseRate = Math.max(...valid.map((v) => v.pcm.sampleRate));
  const baseChannels = Math.max(...valid.map((v) => v.pcm.numberOfChannels));
  const baseBitrate = Math.max(...valid.map((v) => v.pcm.bitrate));
  const totalSamples = Math.max(1, Math.round(totalDurationSec * baseRate));
  const mixed = Array.from(
    { length: baseChannels },
    () => new Float32Array(totalSamples),
  );
  const gain = 1 / Math.sqrt(valid.length);

  for (const { clip, pcm } of valid) {
    const sliced = sliceAndFadePcm(
      pcm,
      clip.syncSec + minRelSec,
      totalDurationSec,
    );
    if (!sliced) continue;
    for (let ch = 0; ch < baseChannels; ch++) {
      const rawSrc =
        sliced.channelData[Math.min(ch, sliced.channelData.length - 1)];
      const src =
        sliced.sampleRate === baseRate
          ? rawSrc
          : resamplePcmChannelLinear(rawSrc, sliced.sampleRate, baseRate);
      const dst = mixed[ch];
      const len = Math.min(dst.length, src.length);
      for (let i = 0; i < len; i++) {
        dst[i] = Math.max(-0.98, Math.min(0.98, dst[i] + src[i] * gain));
      }
    }
  }

  return {
    sampleRate: baseRate,
    numberOfChannels: baseChannels,
    bitrate: baseBitrate,
    channelData: mixed,
  };
}

export async function exportCompareMp4(
  options: CompareMp4ExportOptions,
): Promise<Mp4ExportResult> {
  const startedAtMs = performance.now();
  const {
    slotCount,
    aspect,
    layout,
    trimPad,
    showTimers,
    hudScale,
    audioMode,
    maxDimension,
    quality,
    fps,
    titleSlug,
    signal,
    onProgress,
  } = options;

  const activeSlots = options.clips.slice(0, slotCount);
  const loadedClips = activeSlots.filter(
    (c) => Boolean(c.videoUrl) && c.durationSec > 0,
  );
  if (loadedClips.length < 2) {
    throw new Error("Load at least 2 run clips before exporting a comparison.");
  }

  const master = computeCompareMasterWindow(
    activeSlots,
    trimPad ?? "full",
    options.customTrim,
  );
  const requestedDims = resolveCompareCanvasDimensions(aspect, maxDimension);
  const {
    config: videoConfig,
    width,
    height,
    didFallbackTo1080p,
  } = await resolveAvcEncoderConfig(
    requestedDims.width,
    requestedDims.height,
    maxDimension,
    fps,
    quality,
  );
  const gapPx = resolveCompareCanvasGapPx(
    options.borderPx ?? DEFAULT_COMPARE_BORDER_PX,
    width,
    height,
  );
  const cells = computeCompareCellRects(width, height, slotCount, layout, gapPx);

  const totalFrames = Math.max(1, Math.round(master.totalDurationSec * fps));
  const frameDurationUs = Math.round(1_000_000 / fps);
  const resLabel = formatResolutionTag(width, height);

  if (signal?.aborted) throw new DOMException("Export canceled", "AbortError");

  onProgress?.({
    phase: "preparing",
    percent: 4,
    currentFrame: 0,
    totalFrames,
    detail: `Synchronizing ${loadedClips.length} run streams...`,
  });

  const relTimestamps = Array.from({ length: totalFrames }, (_, i) =>
    Math.min(master.maxRelSec, master.minRelSec + i / fps),
  );

  // Initialize clip frame providers sequentially so canDecode() probes don't spike N simultaneous hardware decoders
  const providers: ClipFrameProvider[] = [];
  let muxer: StreamingMp4MuxerSession | null = null;
  let videoEncoder: VideoEncoder | null = null;

  try {
    for (const clip of activeSlots) {
      if (signal?.aborted) throw new DOMException("Export canceled", "AbortError");
      const clipTs = relTimestamps.map((rel) => mapRelTimeToClipTime(clip, rel));
      providers.push(await createClipFrameProvider(clip, clipTs));
    }

    let audioData: Awaited<ReturnType<typeof buildCompareAudioTrack>> = null;
    if (audioMode !== "mute") {
      onProgress?.({
        phase: "audio",
        percent: 8,
        currentFrame: 0,
        totalFrames,
        detail: "Aligning run audio to start touch...",
      });
      audioData = await buildCompareAudioTrack(
        activeSlots,
        audioMode,
        master.minRelSec,
        totalFrames / fps,
      );
    }

    if (signal?.aborted) throw new DOMException("Export canceled", "AbortError");

    muxer = await createStreamingMp4Muxer({
      width,
      height,
      frameRate: fps,
      estimatedVideoFrames: totalFrames,
      estimatedDurationSec: Math.max(0.5, totalFrames / fps),
      audio: audioData
        ? {
            numberOfChannels: audioData.numberOfChannels,
            sampleRate: audioData.sampleRate,
          }
        : null,
    });
    const activeMuxer = muxer;

    let encoderError: Error | null = null;
    videoEncoder = new VideoEncoder({
      output: (chunk, meta) => activeMuxer.addVideoChunk(chunk, meta),
      error: (err) => {
        encoderError = err instanceof Error ? err : new Error(String(err));
      },
    });
    videoEncoder.configure(videoConfig);

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) {
      throw new Error("Could not create composite export canvas.");
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    const finishedCount = activeSlots.filter(
      (c) =>
        Boolean(c.videoUrl) &&
        c.finishSec !== null &&
        c.finishSec > c.syncSec,
    ).length;

    for (let i = 0; i < totalFrames; i++) {
      if (signal?.aborted) {
        throw new DOMException("Export canceled", "AbortError");
      }
      if (encoderError) throw encoderError;

      const relSec = relTimestamps[i];

      // Fill dark structural grid background (becomes clean divider lines between cells)
      ctx.fillStyle = "#09090b";
      ctx.fillRect(0, 0, width, height);

      for (let s = 0; s < slotCount; s++) {
        const clip = activeSlots[s];
        const cell = cells[s];
        if (!clip || !cell) continue;

        if (!clip.videoUrl) {
          ctx.fillStyle = "#09090b";
          ctx.fillRect(cell.x, cell.y, cell.width, cell.height);
          continue;
        }

        const clipTime = mapRelTimeToClipTime(clip, relSec);
        await providers[s].drawFrameAtIndex(i, clipTime, ctx, cell);

        const runDurationSec =
          clip.finishSec !== null && clip.finishSec > clip.syncSec
            ? clip.finishSec - clip.syncSec
            : null;

        renderCompareCellHud(ctx, cell, {
          label: clip.label,
          relSec,
          runDurationSec,
          fastestRunSec: master.fastestRunSec,
          compareFinishedCount: finishedCount,
          showTimer: showTimers,
          hudScale,
        });
      }

      if (options.showWatermark !== false) {
        renderVideoLabAttributionWatermark(ctx, width, height);
      }

      const vf = new VideoFrame(canvas, {
        timestamp: i * frameDurationUs,
        duration: frameDurationUs,
      });
      videoEncoder.encode(vf, {
        keyFrame: i === 0 || i % (fps * 2) === 0,
      });
      vf.close();

      const maxEncoderQueue = getSafeVideoEncoderQueueLimit();
      while (videoEncoder.encodeQueueSize > maxEncoderQueue) {
        await new Promise((r) => window.setTimeout(r, 4));
      }
      await activeMuxer.waitForDrain();

      if (i === 0 || i % 6 === 0 || i === totalFrames - 1) {
        onProgress?.({
          phase: "encoding",
          percent: Math.min(93, 10 + Math.round(((i + 1) / totalFrames) * 83)),
          currentFrame: i + 1,
          totalFrames,
          detail: `Compositing ${resLabel} (${slotCount}-up) · frame ${i + 1} / ${totalFrames}...`,
        });
      }
    }

    await videoEncoder.flush();
    videoEncoder.close();
    videoEncoder = null;
    if (encoderError) throw encoderError;

    let hasMuxedAudio = false;
    if (audioData) {
      onProgress?.({
        phase: "audio",
        percent: 96,
        currentFrame: totalFrames,
        totalFrames,
        detail: "Muxing synchronized audio...",
      });
      await encodePcmToMuxer(audioData, activeMuxer, signal, (err) => {
        encoderError = err;
      });
      if (encoderError) throw encoderError;
      hasMuxedAudio = true;
    }

    const blob = await activeMuxer.finalizeToBlob();
    const slug = slugifyFilenamePart(titleSlug || "asr-compare", "asr-compare");

    onProgress?.({
      phase: "finalizing",
      percent: 100,
      currentFrame: totalFrames,
      totalFrames,
      detail: `${resLabel} comparison MP4 ready.`,
    });

    return {
      blob,
      filename: `${slug}_${slotCount}up_${aspect.replace(":", "x")}_${resLabel.toLowerCase()}.mp4`,
      width,
      height,
      fps,
      durationSec: totalFrames / fps,
      hasAudio: hasMuxedAudio,
      renderTimeSec: (performance.now() - startedAtMs) / 1000,
      engine: "hardware-sequential",
      didFallbackTo1080p,
    };
  } catch (err) {
    if (muxer) await muxer.abortCleanup();
    try {
      if (videoEncoder && videoEncoder.state !== "closed") {
        videoEncoder.close();
      }
    } catch {
      // Ignore
    }
    throw err;
  } finally {
    for (const p of providers) {
      p.dispose();
    }
  }
}
