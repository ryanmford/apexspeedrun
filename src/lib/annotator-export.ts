import {
  type AnnotatorKeyframe,
  computeFreezeAnimState,
  computeLiveRunClock,
  isMidCourseCheckpointKeyframe,
  renderKeyframeOverlay,
  renderLiveRunTimerToCanvas,
  renderTopCourseBadgeToCanvas,
  resolveTrimBounds,
  slugifyFilenamePart,
  sortKeyframes,
} from "./annotator-utils";
import {
  createStreamingMp4Muxer,
  type Mp4ChunkMuxerLike,
  type StreamingMp4MuxerSession,
} from "./mp4-stream-sink";
import {
  OFFSCREEN_DECODER_VIDEO_CLASS,
  getSafeVideoEncoderQueueLimit,
  isConstrainedMobileVideoDevice,
  renderVideoLabAttributionWatermark,
  resolveDisplayVideoDimensions,
} from "./video-lab-shared";
import { extractVideoFileMetadata } from "./video-metadata";

export interface Mp4ExportProgress {
  phase: "preparing" | "audio" | "encoding" | "finalizing";
  percent: number;
  currentFrame: number;
  totalFrames: number;
  detail: string;
}

export type ExportMaxDimension = 1920 | 3840;
export type ExportQualityPreset = "standard" | "master";

export interface Mp4ExportOptions {
  videoUrl: string;
  sourceFile: File | null;
  keyframes: AnnotatorKeyframe[];
  fps: 24 | 30 | 60;
  /** Default 3840 (Native up to 4K); 1920 forces 1080p downscale */
  maxDimension: ExportMaxDimension;
  /** "standard" (~9–22 Mbps fast share) or "master" (~20–45 Mbps archive) */
  quality?: ExportQualityPreset;
  includeAudio: boolean;
  showHudOverlay: boolean;
  courseName: string;
  trimStart?: number;
  trimEnd?: number | null;
  showLiveTimer?: boolean;
  showWatermark?: boolean;
  freezeSfx?: boolean;
  verticalSafeHud?: boolean;
  sourceMeta?: Pick<ProbedVideoMeta, "width" | "height" | "rotationDeg"> | null;
  signal?: AbortSignal;
  onProgress?: (p: Mp4ExportProgress) => void;
}

export interface Mp4ExportResult {
  blob: Blob;
  filename: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  hasAudio: boolean;
  renderTimeSec: number;
  engine: "hardware-sequential" | "seek-fallback";
  didFallbackTo1080p: boolean;
}

export interface ProbedVideoMeta {
  width: number;
  height: number;
  rotationDeg?: 0 | 90 | 180 | 270;
  rawFps: number;
  snappedFps: 24 | 30 | 60;
  durationSec: number;
  canHardwareDecode: boolean;
  resolutionTag: string;
}

interface TimelineSlice {
  kind: "video" | "freeze";
  startSec: number;
  endSec: number;
  frameCount: number;
  keyframe?: AnnotatorKeyframe;
}

interface ActualAudioSegment {
  kind: "video" | "freeze";
  sourceStartSec: number;
  outputDurationSec: number;
  keyframe?: AnnotatorKeyframe;
}

export function isWebCodecsMp4Supported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof VideoEncoder !== "undefined" &&
    typeof VideoFrame !== "undefined"
  );
}

export function snapToStandardFps(rawFps: number): 24 | 30 | 60 {
  if (!Number.isFinite(rawFps) || rawFps <= 0) return 60;
  if (rawFps < 27) return 24;
  if (rawFps < 45) return 30;
  return 60;
}

export function formatResolutionTag(width: number, height: number): string {
  const longest = Math.max(width, height);
  if (longest >= 3200) return "4K";
  if (longest >= 2400) return "2.7K";
  if (longest >= 1800) return "1080p";
  if (longest >= 1200) return "720p";
  return `${width}×${height}`;
}

function makeEven(n: number): number {
  const rounded = Math.max(2, Math.round(n));
  return rounded % 2 === 0 ? rounded : rounded - 1;
}

export function computeTargetDimensions(
  srcW: number,
  srcH: number,
  maxDimension: number,
): { width: number; height: number } {
  const longest = Math.max(srcW, srcH);
  if (longest <= maxDimension) {
    return { width: makeEven(srcW), height: makeEven(srcH) };
  }
  const scale = maxDimension / longest;
  return {
    width: makeEven(srcW * scale),
    height: makeEven(srcH * scale),
  };
}

export function buildAvcCodecCandidates(
  width: number,
  height: number,
  fps: number,
  quality: ExportQualityPreset = "master",
): { bitrate: number; codecs: string[] } {
  const pixels = width * height;
  const isStandard = quality === "standard";

  if (pixels > 1920 * 1080) {
    // 4K / 2.7K / 1440p requires H.264 Level 5.2 (4K60) or Level 5.1 (4K30)
    const bitrate =
      fps >= 48
        ? isStandard
          ? 22_000_000
          : 45_000_000
        : isStandard
          ? 16_000_000
          : 32_000_000;
    const codecs =
      fps >= 48
        ? ["avc1.640034", "avc1.4d0034", "avc1.640033", "avc1.4d0033"]
        : ["avc1.640033", "avc1.640034", "avc1.4d0033", "avc1.4d0034"];
    return { bitrate, codecs };
  }

  const bitrate =
    pixels >= 1920 * 1080
      ? fps >= 48
        ? isStandard
          ? 9_000_000
          : 20_000_000
        : isStandard
          ? 6_500_000
          : 14_000_000
      : fps >= 48
        ? isStandard
          ? 5_000_000
          : 10_000_000
        : isStandard
          ? 4_000_000
          : 8_000_000;

  const codecs = [
    "avc1.64002a", // High Profile L4.2 (1080p60)
    "avc1.640028", // High Profile L4.0 (1080p30)
    "avc1.4d002a", // Main Profile L4.2
    "avc1.4d0028", // Main Profile L4.0
    "avc1.42001f", // Baseline L3.1
  ];
  return { bitrate, codecs };
}

export function estimateMp4SizeMb(
  srcW: number,
  srcH: number,
  maxDimension: ExportMaxDimension,
  fps: number,
  durationSec: number,
  quality: ExportQualityPreset,
): number {
  if (durationSec <= 0) return 0;
  const dims = computeTargetDimensions(
    srcW > 0 ? srcW : 1920,
    srcH > 0 ? srcH : 1080,
    maxDimension,
  );
  const { bitrate } = buildAvcCodecCandidates(
    dims.width,
    dims.height,
    fps,
    quality,
  );
  const totalBits = (bitrate + 128_000) * durationSec;
  return Math.max(1, Math.round(totalBits / 8 / (1024 * 1024)));
}

async function trySupportedAvcConfig(
  width: number,
  height: number,
  fps: number,
  quality: ExportQualityPreset,
): Promise<VideoEncoderConfig | null> {
  const { bitrate, codecs } = buildAvcCodecCandidates(
    width,
    height,
    fps,
    quality,
  );
  const hwModes: HardwareAcceleration[] = ["prefer-hardware", "no-preference"];

  for (const hardwareAcceleration of hwModes) {
    for (const codec of codecs) {
      const config: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration,
        avc: { format: "avc" },
      };
      try {
        const support = await VideoEncoder.isConfigSupported(config);
        if (support.supported) return config;
      } catch {
        // Try next profile/level
      }
    }
  }
  return null;
}

function computePixelBudgetDimensions(
  srcW: number,
  srcH: number,
  maxLongEdge: number,
  maxPixels: number,
): { width: number; height: number } {
  const initial = computeTargetDimensions(srcW, srcH, maxLongEdge);
  const pixels = initial.width * initial.height;
  if (pixels <= maxPixels) return initial;
  if (Math.abs(srcW - srcH) <= 2) {
    const squareSide = makeEven(Math.floor(Math.sqrt(maxPixels)));
    // Snap common 1080p / 720p square presets cleanly (1080x1080, 720x720)
    const cleanSide =
      maxLongEdge >= 1920 && squareSide >= 1080
        ? 1080
        : maxLongEdge >= 1280 && squareSide >= 720
          ? 720
          : squareSide;
    return { width: cleanSide, height: cleanSide };
  }
  const scale = Math.sqrt(maxPixels / pixels);
  return {
    width: makeEven(initial.width * scale),
    height: makeEven(initial.height * scale),
  };
}

export async function resolveAvcEncoderConfig(
  srcW: number,
  srcH: number,
  requestedMaxDimension: ExportMaxDimension,
  fps: number,
  quality: ExportQualityPreset = "master",
): Promise<{
  config: VideoEncoderConfig;
  width: number;
  height: number;
  didFallbackTo1080p: boolean;
}> {
  const target = computeTargetDimensions(srcW, srcH, requestedMaxDimension);
  const primary = await trySupportedAvcConfig(
    target.width,
    target.height,
    fps,
    quality,
  );
  if (primary) {
    return {
      config: primary,
      width: target.width,
      height: target.height,
      didFallbackTo1080p: false,
    };
  }

  const exceeds1080pBudget =
    Math.max(target.width, target.height) > 1920 ||
    target.width * target.height > 1920 * 1080;

  // Graceful fallback to 1080p (<= Level 4.0/4.2 macroblock budget) when browser/GPU rejects 4K H.264 L5.1/5.2
  if (requestedMaxDimension > 1920 && exceeds1080pBudget) {
    const fallbackDims = computePixelBudgetDimensions(
      srcW,
      srcH,
      1920,
      1920 * 1080,
    );
    const fallbackConfig = await trySupportedAvcConfig(
      fallbackDims.width,
      fallbackDims.height,
      fps,
      quality,
    );
    if (fallbackConfig) {
      return {
        config: fallbackConfig,
        width: fallbackDims.width,
        height: fallbackDims.height,
        didFallbackTo1080p: true,
      };
    }
  }

  // Last-resort Level 3.1 safe 720p dimensions (never pairs avc1.42001f with > 3,600 macroblocks)
  const safe720Dims = computePixelBudgetDimensions(
    srcW,
    srcH,
    1280,
    1280 * 720,
  );
  const safe720Fps = Math.min(30, Math.max(24, Math.round(fps)));
  const probed720 = await trySupportedAvcConfig(
    safe720Dims.width,
    safe720Dims.height,
    safe720Fps,
    "standard",
  );
  if (probed720) {
    return {
      config: probed720,
      width: safe720Dims.width,
      height: safe720Dims.height,
      didFallbackTo1080p: requestedMaxDimension > 1920 && exceeds1080pBudget,
    };
  }

  return {
    config: {
      codec: "avc1.42001f",
      width: safe720Dims.width,
      height: safe720Dims.height,
      bitrate: 5_000_000,
      framerate: safe720Fps,
    },
    width: safe720Dims.width,
    height: safe720Dims.height,
    didFallbackTo1080p: requestedMaxDimension > 1920 && exceeds1080pBudget,
  };
}

/**
 * Probes an uploaded video File to auto-detect exact display resolution
 * (handling iPhone Camera Roll QuickTime `.MOV` rotation matrices, `stsd` + `pasp`, and auxiliary tracks)
 * using the exact same `mediabunny` demuxer track logic as MP4 export—with a 1 MiB `BlobSource` cache cap
 * and zero competing hardware `VideoDecoder` allocations.
 */
export async function probeVideoFile(
  file: File,
): Promise<ProbedVideoMeta | null> {
  const fastMetaPromise = extractVideoFileMetadata(file).catch(() => null);

  try {
    const { ALL_FORMATS, BlobSource, Input } = await import("mediabunny");
    const input = new Input({
      source: new BlobSource(file, { maxCacheSize: 1024 * 1024 }),
      formats: ALL_FORMATS,
    });
    try {
      const [videoTrack, fastMeta] = await Promise.all([
        input.getPrimaryVideoTrack(),
        fastMetaPromise,
      ]);
      if (videoTrack) {
        const fastRawFps = fastMeta?.rawFps ?? fastMeta?.fps ?? 0;
        const [width, height, rawRot, trackDur, fpsMetrics] = await Promise.all([
          videoTrack.getDisplayWidth(),
          videoTrack.getDisplayHeight(),
          videoTrack.getRotation().catch(() => 0),
          fastMeta?.durationSec && fastMeta.durationSec > 0
            ? Promise.resolve(fastMeta.durationSec)
            : videoTrack.computeDuration().catch(() => 0),
          fastRawFps > 0
            ? Promise.resolve(null)
            : videoTrack
                .computeFrameRateMetrics({ targetPacketCount: 60 })
                .catch(() => null),
        ]);

        if (width > 0 && height > 0) {
          const rotationDeg: 0 | 90 | 180 | 270 =
            rawRot === 90 || rawRot === 180 || rawRot === 270
              ? rawRot
              : (fastMeta?.rotationDeg ?? 0);
          const rawFps =
            fastRawFps > 0
              ? fastRawFps
              : fpsMetrics &&
                  Number.isFinite(fpsMetrics.bestGuessFrameRate) &&
                  fpsMetrics.bestGuessFrameRate > 0
                ? fpsMetrics.bestGuessFrameRate
                : 60;
          return {
            width,
            height,
            rotationDeg,
            rawFps,
            snappedFps: snapToStandardFps(rawFps),
            durationSec: trackDur > 0 ? trackDur : (fastMeta?.durationSec ?? 0),
            canHardwareDecode: true,
            resolutionTag: formatResolutionTag(width, height),
          };
        }
      }
    } finally {
      input.dispose();
    }
  } catch {
    // Fall back to fast ISO-BMFF header scan below
  }

  const fastMeta = await fastMetaPromise;
  if (
    fastMeta &&
    fastMeta.width &&
    fastMeta.width > 0 &&
    fastMeta.height &&
    fastMeta.height > 0
  ) {
    const rawFps = fastMeta.rawFps ?? fastMeta.fps ?? 60;
    return {
      width: fastMeta.width,
      height: fastMeta.height,
      rotationDeg: fastMeta.rotationDeg ?? 0,
      rawFps,
      snappedFps: snapToStandardFps(rawFps),
      durationSec: fastMeta.durationSec ?? 0,
      canHardwareDecode: true,
      resolutionTag: formatResolutionTag(fastMeta.width, fastMeta.height),
    };
  }

  return null;
}

function classifyKeyframeCueKind(
  kf: AnnotatorKeyframe | undefined,
): "start" | "stop" | "cp" {
  if (!kf) return "cp";
  if (
    kf.shapes.some((s) => s.type === "start-block") ||
    /^(TIME\s+)?START$/i.test(kf.label.trim())
  ) {
    return "start";
  }
  if (
    kf.shapes.some((s) => s.type === "stop-block") ||
    /^(TIME\s+)?STOP$/i.test(kf.label.trim())
  ) {
    return "stop";
  }
  return "cp";
}

/**
 * Synthesizes a crisp, punchy 55ms tactile lock-in sound directly into PCM
 * samples (zero external audio assets required).
 */
function mixFreezeSfxIntoChannels(
  channels: Float32Array[],
  startSample: number,
  sampleRate: number,
  kind: "start" | "stop" | "cp",
): void {
  const sfxDurSec = kind === "stop" ? 0.085 : 0.055;
  const sfxLen = Math.min(
    Math.round(sampleRate * sfxDurSec),
    channels[0].length - startSample,
  );
  if (sfxLen <= 0 || startSample < 0) return;

  const gain = kind === "cp" ? 0.2 : 0.24;
  for (let i = 0; i < sfxLen; i++) {
    const t = i / sampleRate;
    const attack = Math.min(1, i / Math.max(1, sampleRate * 0.002));
    const decay = Math.exp(-t * (kind === "stop" ? 36 : 54));
    let wave: number;

    if (kind === "start") {
      // Rising crisp lock tone (520 -> 880 Hz + snappy mechanical click)
      const f = 520 + (t / sfxDurSec) * 360;
      wave =
        Math.sin(2 * Math.PI * f * t) * 0.72 +
        Math.sin(2 * Math.PI * f * 2 * t) * 0.28;
    } else if (kind === "stop") {
      // Definitive double-harmonic chime (740 Hz + 1110 Hz)
      wave =
        Math.sin(2 * Math.PI * 740 * t) * 0.65 +
        Math.sin(2 * Math.PI * 1110 * t) * 0.35;
    } else {
      // Precision laser lock tick (980 Hz tight ping + crisp sub-click)
      wave =
        Math.sin(2 * Math.PI * 980 * t) * 0.68 +
        Math.sin(2 * Math.PI * 1960 * t) * 0.22 * Math.exp(-t * 95);
    }

    const sampleVal = wave * attack * decay * gain;
    for (let ch = 0; ch < channels.length; ch++) {
      const idx = startSample + i;
      channels[ch][idx] = Math.max(-0.98, Math.min(0.98, channels[ch][idx] + sampleVal));
    }
  }
}

let previewAudioCtx: AudioContext | null = null;

/**
 * Plays the exact same synthesized Freeze Lock-In SFX during live browser preview.
 */
export function playFreezeCuePreview(
  kf: AnnotatorKeyframe,
  enabled: boolean,
  muted: boolean,
): void {
  if (!enabled || muted || typeof window === "undefined") return;
  if (typeof AudioContext === "undefined") return;
  try {
    if (!previewAudioCtx) {
      previewAudioCtx = new AudioContext();
    }
    if (previewAudioCtx.state === "suspended") {
      void previewAudioCtx.resume();
    }
    const sr = previewAudioCtx.sampleRate;
    const kind = classifyKeyframeCueKind(kf);
    const len = Math.round(sr * 0.1);
    const buf = previewAudioCtx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    mixFreezeSfxIntoChannels([data], 0, sr, kind);
    const src = previewAudioCtx.createBufferSource();
    src.buffer = buf;
    src.connect(previewAudioCtx.destination);
    src.start();
  } catch {
    // Ignore autoplay-policy restrictions
  }
}

/**
 * Determines whether a keyframe at `kfTime` belongs to the currently decoded
 * video sample `[sampleTs, nextSampleTs)` rather than a subsequent sample.
 *
 * HTML5 `<video>` presents sample `k` for the entire half-open interval
 * `[PTS_k, PTS_{k+1})`. Using a 50% midpoint (`PTS_k + 0.5 * dur >= kfTime`)
 * causes any pause/scrub in the second half of frame `k` (~50% of checkpoints)
 * to freeze 1 frame late on sample `k+1`. A sub-millisecond `boundaryEps`
 * (`<= 0.8ms`) absorbs legacy `.toFixed(4)` repeating-third truncation
 * (`14.8333` for `14.833333s` at 30/60fps) while preserving >97.5% of the frame's
 * true presentation window.
 */
export function shouldTriggerKeyframeOnSample(
  kfTime: number,
  sampleTs: number,
  nextSampleTs: number | null,
  fallbackDurSec: number,
): boolean {
  const safeDur =
    Number.isFinite(fallbackDurSec) && fallbackDurSec > 0
      ? fallbackDurSec
      : 1 / 30;
  const hasValidNext =
    typeof nextSampleTs === "number" &&
    Number.isFinite(nextSampleTs) &&
    nextSampleTs > sampleTs;
  const sampleEndTs = hasValidNext ? nextSampleTs : sampleTs + safeDur;
  const spanSec = Math.max(0.001, sampleEndTs - sampleTs);
  const boundaryEps = Math.min(0.0008, spanSec * 0.04);
  if (!hasValidNext) {
    return kfTime <= sampleEndTs + boundaryEps;
  }
  return kfTime < sampleEndTs - boundaryEps;
}

function awaitVideoFrameCompositorSettle(
  video: HTMLVideoElement,
): Promise<void> {
  return new Promise((resolve) => {
    const vWithRvfc = video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
      cancelVideoFrameCallback?: (id: number) => void;
    };
    if (typeof vWithRvfc.requestVideoFrameCallback !== "function") {
      resolve();
      return;
    }
    let done = false;
    let rvfcId = 0;
    const finish = () => {
      if (done) return;
      done = true;
      window.clearTimeout(fallbackTimer);
      if (rvfcId && typeof vWithRvfc.cancelVideoFrameCallback === "function") {
        vWithRvfc.cancelVideoFrameCallback(rvfcId);
      }
      resolve();
    };
    const fallbackTimer = window.setTimeout(finish, 24);
    rvfcId = vWithRvfc.requestVideoFrameCallback(finish);
  });
}

function releaseOffscreenVideo(video: HTMLVideoElement): void {
  try {
    video.pause?.();
  } catch {
    // Ignore pause failures
  }
  video.removeAttribute("src");
  video.src = "";
  try {
    video.load();
  } catch {
    // Ignore teardown load failures
  }
  if (typeof video.remove === "function") {
    video.remove();
  }
}

function seekVideo(
  video: HTMLVideoElement,
  timeSec: number,
  options?: { settleFrame?: boolean },
): Promise<void> {
  return new Promise((resolve, reject) => {
    // Nudge freeze/still target by +100µs so legacy 4-decimal repeating-third
    // timestamps (e.g. 14.8333 for 14.833333s) never floor into the prior frame.
    const nudgedSec = options?.settleFrame ? timeSec + 0.0001 : timeSec;
    const clamped = Math.max(
      0,
      Math.min(
        Number.isFinite(video.duration)
          ? Math.max(0, video.duration - 0.001)
          : nudgedSec,
        nudgedSec,
      ),
    );
    if (Math.abs(video.currentTime - clamped) < 0.0004 && video.readyState >= 2) {
      resolve();
      return;
    }

    let settled = false;
    const cleanup = () => {
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
      window.clearTimeout(timer);
    };
    const onSeeked = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (options?.settleFrame) {
        void awaitVideoFrameCompositorSettle(video).then(resolve);
      } else {
        resolve();
      }
    };
    const onError = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("Video seek failed during export."));
    };
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    }, 3000);

    video.addEventListener("seeked", onSeeked, { once: true });
    video.addEventListener("error", onError, { once: true });
    video.currentTime = clamped;
  });
}

function loadOffscreenVideo(videoUrl: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.className = OFFSCREEN_DECODER_VIDEO_CLASS;
    v.src = videoUrl;
    v.muted = true;
    v.playsInline = true;
    v.preload = "metadata";
    v.crossOrigin = "anonymous";
    if (
      typeof document !== "undefined" &&
      document.body &&
      typeof Node !== "undefined" &&
      v instanceof Node
    ) {
      document.body.appendChild(v);
    }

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
      // Nudge Frame 0 on iOS WebKit where preload="metadata" halts before loadeddata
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
      releaseOffscreenVideo(v);
      reject(new Error(msg));
    };
    const onError = () => fail("Could not load video for MP4 export.");
    const timeoutId = window.setTimeout(
      () => fail("Timed out initializing video decoder for export."),
      15_000,
    );
    v.addEventListener("loadeddata", onReady, { once: true });
    v.addEventListener("loadedmetadata", onMeta, { once: true });
    v.addEventListener("error", onError, { once: true });
    v.load();
  });
}

function buildTimelineSlices(
  duration: number,
  keyframes: AnnotatorKeyframe[],
  fps: number,
  trimStart?: number,
  trimEnd?: number | null,
): TimelineSlice[] {
  const { startSec, endSec } = resolveTrimBounds(duration, trimStart, trimEnd);
  const sorted = sortKeyframes(keyframes).filter(
    (kf) =>
      kf.time >= startSec - 0.05 &&
      kf.time <= endSec + 0.05 &&
      (kf.shapes.length > 0 || kf.note.trim().length > 0),
  );

  const slices: TimelineSlice[] = [];
  let cursor = startSec;

  for (const kf of sorted) {
    const kfTime = Math.min(endSec, Math.max(cursor, kf.time));
    const sliceDur = kfTime - cursor;
    const videoFrames = Math.max(0, Math.round(sliceDur * fps));
    if (videoFrames > 0) {
      slices.push({
        kind: "video",
        startSec: cursor,
        endSec: kfTime,
        frameCount: videoFrames,
      });
    }

    const freezeFrames = Math.max(
      0,
      Math.round(Math.max(0, kf.freezeDuration) * fps),
    );
    if (freezeFrames > 0) {
      slices.push({
        kind: "freeze",
        startSec: kfTime,
        endSec: kfTime,
        frameCount: freezeFrames,
        keyframe: kf,
      });
    }

    cursor = kfTime;
  }

  const tailFrames = Math.max(0, Math.round((endSec - cursor) * fps));
  if (tailFrames > 0) {
    slices.push({
      kind: "video",
      startSec: cursor,
      endSec,
      frameCount: tailFrames,
    });
  }

  return slices;
}

export interface DecodedWindowedAudioPcm {
  sampleRate: number;
  numberOfChannels: number;
  channels: Float32Array[];
  bitrate: number;
  /** Source timestamp (seconds) corresponding to sample index 0 in `channels` */
  baseStartSec: number;
}

const MAX_EXPORT_AUDIO_DURATION_SEC = 20 * 60; // 20-minute hard safety cap on PCM allocations
const MAX_WEBAUDIO_FALLBACK_FILE_BYTES = 24 * 1024 * 1024; // Never `file.arrayBuffer()` large 4K clips

async function pickSupportedAacBitrate(
  sampleRate: number,
  numberOfChannels: number,
): Promise<number | null> {
  if (typeof AudioEncoder === "undefined") return null;
  for (const bitrate of [192_000, 128_000]) {
    try {
      const support = await AudioEncoder.isConfigSupported({
        codec: "mp4a.40.2",
        sampleRate,
        numberOfChannels,
        bitrate,
      });
      if (support.supported) return bitrate;
    } catch {
      // Try next bitrate
    }
  }
  return null;
}

/**
 * Streams and decodes ONLY the requested `[startSec, endSec]` audio packet window
 * via Mediabunny's chunked `BlobSource` + `AudioSampleSink` (zero `file.arrayBuffer()`
 * and zero `buf.slice(0)` full-file copies — eliminating 700+ MB iOS Jetsam OOM crashes
 * when exporting trimmed 4K `.MOV` clips).
 */
export async function decodeWindowedAudioTrackPcm(
  file: File | null,
  windowRange?: { startSec: number; endSec: number },
): Promise<DecodedWindowedAudioPcm | null> {
  if (
    !file ||
    typeof AudioEncoder === "undefined" ||
    typeof AudioData === "undefined"
  ) {
    return null;
  }

  try {
    const { ALL_FORMATS, AudioSampleSink, BlobSource, Input } =
      await import("mediabunny");
    const input = new Input({
      source: new BlobSource(file),
      formats: ALL_FORMATS,
    });
    try {
      const audioTrack = await input.getPrimaryAudioTrack();
      if (!audioTrack) return null;
      if (await audioTrack.canDecode()) {
        const trackDur = await audioTrack.computeDuration().catch(() => 0);
        const baseStartSec = Math.max(
          0,
          windowRange && Number.isFinite(windowRange.startSec)
            ? Math.max(0, windowRange.startSec - 0.08)
            : 0,
        );
        const requestedEnd =
          windowRange && Number.isFinite(windowRange.endSec)
            ? Math.max(baseStartSec, windowRange.endSec + 0.08)
            : trackDur > 0
              ? trackDur
              : MAX_EXPORT_AUDIO_DURATION_SEC;
        const boundedEndSec = Math.min(
          baseStartSec + MAX_EXPORT_AUDIO_DURATION_SEC,
          trackDur > 0 ? Math.min(requestedEnd, trackDur + 0.25) : requestedEnd,
        );

        if (boundedEndSec <= baseStartSec + 0.001) {
          return null;
        }

        const sink = new AudioSampleSink(audioTrack);
        let sampleRate = 0;
        let numberOfChannels = 0;
        let channels: Float32Array[] | null = null;
        let totalAllocated = 0;
        let scratch = new Float32Array(4096);
        let wroteSamples = false;

        for await (const sample of sink.samples(baseStartSec, boundedEndSec)) {
          try {
            if (!channels) {
              sampleRate = sample.sampleRate;
              numberOfChannels = Math.min(
                2,
                Math.max(1, sample.numberOfChannels),
              );
              totalAllocated = Math.max(
                1,
                Math.ceil((boundedEndSec - baseStartSec) * sampleRate) + 4096,
              );
              channels = Array.from(
                { length: numberOfChannels },
                () => new Float32Array(totalAllocated),
              );
            }

            const relOffset = Math.round(
              (sample.timestamp - baseStartSec) * sampleRate,
            );
            const frameOffset =
              relOffset < 0
                ? Math.min(sample.numberOfFrames, -relOffset)
                : 0;
            const dstPos = Math.max(0, relOffset);
            const copyFrames = Math.min(
              sample.numberOfFrames - frameOffset,
              Math.max(0, totalAllocated - dstPos),
            );

            if (copyFrames > 0) {
              if (scratch.length < copyFrames) {
                scratch = new Float32Array(copyFrames);
              }
              const view = scratch.subarray(0, copyFrames);
              for (let ch = 0; ch < numberOfChannels; ch++) {
                const planeIndex = Math.min(ch, sample.numberOfChannels - 1);
                sample.copyTo(view, {
                  planeIndex,
                  format: "f32-planar",
                  frameOffset,
                  frameCount: copyFrames,
                });
                channels[ch].set(view, dstPos);
              }
              wroteSamples = true;
            }
          } finally {
            sample.close();
          }
        }

        if (wroteSamples && channels && sampleRate > 0) {
          const bitrate = await pickSupportedAacBitrate(
            sampleRate,
            numberOfChannels,
          );
          if (bitrate) {
            return {
              sampleRate,
              numberOfChannels,
              channels,
              bitrate,
              baseStartSec,
            };
          }
        }
      }
    } finally {
      input.dispose();
    }
  } catch {
    // Fall through to bounded small-file AudioContext fallback
  }

  if (
    file.size <= MAX_WEBAUDIO_FALLBACK_FILE_BYTES &&
    typeof AudioContext !== "undefined"
  ) {
    const audioCtx = new AudioContext();
    try {
      const buf = await file.arrayBuffer();
      const decoded = await audioCtx.decodeAudioData(buf);
      const sampleRate = decoded.sampleRate;
      const numberOfChannels = Math.min(2, Math.max(1, decoded.numberOfChannels));
      const bitrate = await pickSupportedAacBitrate(
        sampleRate,
        numberOfChannels,
      );
      if (bitrate) {
        const baseStartSec = Math.max(
          0,
          windowRange && Number.isFinite(windowRange.startSec)
            ? Math.max(0, windowRange.startSec - 0.08)
            : 0,
        );
        const startSample = Math.min(
          decoded.length,
          Math.max(0, Math.floor(baseStartSec * sampleRate)),
        );
        const maxSpanSamples = Math.round(
          MAX_EXPORT_AUDIO_DURATION_SEC * sampleRate,
        );
        const endSample = Math.min(
          decoded.length,
          windowRange && Number.isFinite(windowRange.endSec)
            ? Math.ceil((windowRange.endSec + 0.08) * sampleRate)
            : startSample + maxSpanSamples,
          startSample + maxSpanSamples,
        );
        const sliceLen = Math.max(0, endSample - startSample);
        if (sliceLen > 0) {
          const channels: Float32Array[] = [];
          for (let ch = 0; ch < numberOfChannels; ch++) {
            channels.push(
              new Float32Array(
                decoded.getChannelData(ch).subarray(startSample, endSample),
              ),
            );
          }
          return {
            sampleRate,
            numberOfChannels,
            channels,
            bitrate,
            baseStartSec: startSample / sampleRate,
          };
        }
      }
    } catch {
      // Source clip may have no audio track
    } finally {
      await audioCtx.close().catch(() => {});
    }
  }

  return null;
}

async function decodeSourceAudioTrack(
  sourceFile: File | null,
  includeAudio: boolean,
  freezeSfx: boolean,
  windowRange?: { startSec: number; endSec: number },
): Promise<{
  decoded: DecodedWindowedAudioPcm | null;
  sampleRate: number;
  numberOfChannels: number;
  bitrate: number;
} | null> {
  if (!includeAudio && !freezeSfx) return null;
  if (typeof AudioEncoder === "undefined" || typeof AudioData === "undefined") {
    return null;
  }

  if (includeAudio && sourceFile) {
    const decoded = await decodeWindowedAudioTrackPcm(sourceFile, windowRange);
    if (decoded) {
      return {
        decoded,
        sampleRate: decoded.sampleRate,
        numberOfChannels: decoded.numberOfChannels,
        bitrate: decoded.bitrate,
      };
    }
  }

  if (freezeSfx) {
    const sampleRate = 48_000;
    const numberOfChannels = 2;
    const bitrate = await pickSupportedAacBitrate(sampleRate, numberOfChannels);
    if (bitrate) {
      return { decoded: null, sampleRate, numberOfChannels, bitrate };
    }
  }

  return null;
}

/**
 * Splices decoded source audio against the EXACT VFR-recorded timeline segments,
 * applies smooth 28ms cosine fade-in/out around freezes, and injects optional
 * procedural Freeze Lock-In SFX at the exact freeze onset sample.
 */
function buildSplicedPcmFromSegments(
  audioSetup: NonNullable<Awaited<ReturnType<typeof decodeSourceAudioTrack>>>,
  segments: ActualAudioSegment[],
  freezeSfx: boolean,
): {
  sampleRate: number;
  numberOfChannels: number;
  bitrate: number;
  channelData: Float32Array[];
} | null {
  const { sampleRate, numberOfChannels, bitrate, decoded } = audioSetup;
  const totalSamples = segments.reduce(
    (sum, seg) => sum + Math.max(0, Math.round(seg.outputDurationSec * sampleRate)),
    0,
  );
  if (totalSamples <= 0) return null;

  const channelData = Array.from(
    { length: numberOfChannels },
    () => new Float32Array(totalSamples),
  );
  const fadeSamples = Math.min(Math.round(sampleRate * 0.065), 3200);

  let writePos = 0;
  for (const seg of segments) {
    const segSamples = Math.max(0, Math.round(seg.outputDurationSec * sampleRate));
    if (segSamples <= 0) continue;

    if (seg.kind === "video" && decoded) {
      const readStart = Math.max(
        0,
        Math.round((seg.sourceStartSec - decoded.baseStartSec) * sampleRate),
      );
      for (let ch = 0; ch < numberOfChannels; ch++) {
        const src = decoded.channels[Math.min(ch, decoded.channels.length - 1)];
        const dst = channelData[ch];
        const copyLen = Math.min(segSamples, Math.max(0, src.length - readStart));
        const localFade = Math.min(fadeSamples, Math.floor(copyLen / 2));
        for (let i = 0; i < copyLen; i++) {
          let sample = src[readStart + i];
          if (localFade > 0 && i < localFade) {
            const w = 0.5 - 0.5 * Math.cos((Math.PI * i) / localFade);
            sample *= w;
          } else if (localFade > 0 && i > copyLen - localFade) {
            const w =
              0.5 - 0.5 * Math.cos((Math.PI * (copyLen - i)) / localFade);
            sample *= w;
          }
          dst[writePos + i] = sample;
        }
      }
    } else if (seg.kind === "freeze") {
      // Optional crisp lock-in cue at freeze entry
      if (freezeSfx) {
        mixFreezeSfxIntoChannels(
          channelData,
          writePos,
          sampleRate,
          classifyKeyframeCueKind(seg.keyframe),
        );
      }
    }

    writePos += segSamples;
  }

  return { sampleRate, numberOfChannels, bitrate, channelData };
}

async function encodeSplicedAudioToMuxer(
  splicedAudio: NonNullable<ReturnType<typeof buildSplicedPcmFromSegments>>,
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
    sampleRate: splicedAudio.sampleRate,
    numberOfChannels: splicedAudio.numberOfChannels,
    bitrate: splicedAudio.bitrate,
  });

  const chunkFrames = 1024;
  const totalSamples = splicedAudio.channelData[0].length;
  const channels = splicedAudio.numberOfChannels;

  try {
    for (let offset = 0; offset < totalSamples; offset += chunkFrames) {
      if (signal?.aborted) {
        throw new DOMException("Export canceled", "AbortError");
      }
      const framesHere = Math.min(chunkFrames, totalSamples - offset);
      const planar = new Float32Array(framesHere * channels);
      for (let ch = 0; ch < channels; ch++) {
        planar.set(
          splicedAudio.channelData[ch].subarray(offset, offset + framesHere),
          ch * framesHere,
        );
      }
      const audioData = new AudioData({
        format: "f32-planar",
        sampleRate: splicedAudio.sampleRate,
        numberOfFrames: framesHere,
        numberOfChannels: channels,
        timestamp: Math.round((offset / splicedAudio.sampleRate) * 1_000_000),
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

/**
 * High-speed sequential hardware 4K pipeline:
 * - Honors trimStart / trimEnd (zero wasted decode/encode on trimmed head/tail)
 * - Hybrid animated freeze encoding (smooth 140ms intro + zero-copy cached hold + 70ms outro)
 * - Records exact VFR freeze boundaries so audio splices & SFX are 100% locked to video PTS
 */
async function exportWithSequentialDecoder(
  options: Mp4ExportOptions,
  startedAtMs: number,
): Promise<Mp4ExportResult> {
  const {
    sourceFile,
    keyframes,
    maxDimension,
    includeAudio,
    showHudOverlay,
    courseName,
    trimStart,
    trimEnd,
    showLiveTimer = false,
    freezeSfx = true,
    verticalSafeHud,
    signal,
    onProgress,
  } = options;

  if (!sourceFile) {
    throw new Error("SEQUENTIAL_UNAVAILABLE");
  }

  const { ALL_FORMATS, BlobSource, Input, VideoSampleSink } =
    await import("mediabunny");

  const input = new Input({
    source: new BlobSource(sourceFile),
    formats: ALL_FORMATS,
  });

  try {
    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack) throw new Error("SEQUENTIAL_UNAVAILABLE");

    const decodable = await videoTrack.canDecode();
    if (!decodable) throw new Error("SEQUENTIAL_UNAVAILABLE");

    const [srcW, srcH, duration, fpsMetrics] = await Promise.all([
      videoTrack.getDisplayWidth(),
      videoTrack.getDisplayHeight(),
      videoTrack.computeDuration(),
      videoTrack
        .computeFrameRateMetrics({ targetPacketCount: 120 })
        .catch(() => null),
    ]);

    if (!srcW || !srcH || !Number.isFinite(duration) || duration <= 0) {
      throw new Error("SEQUENTIAL_UNAVAILABLE");
    }

    const { startSec, endSec } = resolveTrimBounds(duration, trimStart, trimEnd);
    const rawFps =
      fpsMetrics &&
      Number.isFinite(fpsMetrics.bestGuessFrameRate) &&
      fpsMetrics.bestGuessFrameRate >= 15 &&
      fpsMetrics.bestGuessFrameRate <= 120
        ? fpsMetrics.bestGuessFrameRate
        : options.fps;
    const freezeFps = Math.min(60, Math.max(24, Math.round(rawFps)));
    const freezeStepUs = Math.round(1_000_000 / freezeFps);

    const { config: videoConfig, width, height, didFallbackTo1080p } =
      await resolveAvcEncoderConfig(
        srcW,
        srcH,
        maxDimension,
        freezeFps,
        options.quality ?? "master",
      );

    const sortedKfs = sortKeyframes(keyframes).filter(
      (kf) =>
        kf.time >= startSec - 0.05 &&
        kf.time <= endSec + 0.05 &&
        (kf.shapes.length > 0 || kf.note.trim().length > 0),
    );

    const estSlices = buildTimelineSlices(
      duration,
      sortedKfs,
      freezeFps,
      startSec,
      endSec,
    );
    const estTotalFrames = Math.max(
      1,
      estSlices.reduce((sum, s) => sum + s.frameCount, 0),
    );

    if (signal?.aborted) {
      throw new DOMException("Export canceled", "AbortError");
    }

    let audioSetup: Awaited<ReturnType<typeof decodeSourceAudioTrack>> = null;
    if (includeAudio || freezeSfx) {
      onProgress?.({
        phase: "audio",
        percent: 5,
        currentFrame: 0,
        totalFrames: estTotalFrames,
        detail: "Decoding audio stream for VFR-locked splicing...",
      });
      audioSetup = await decodeSourceAudioTrack(sourceFile, includeAudio, freezeSfx, {
        startSec,
        endSec,
      });
    }

    if (signal?.aborted) {
      throw new DOMException("Export canceled", "AbortError");
    }

    let muxer: StreamingMp4MuxerSession | null = null;
    let videoEncoder: VideoEncoder | null = null;

    try {
      muxer = await createStreamingMp4Muxer({
        width,
        height,
        frameRate: freezeFps,
        estimatedVideoFrames: estTotalFrames,
        estimatedDurationSec: Math.max(1, estTotalFrames / freezeFps),
        audio: audioSetup
          ? {
              numberOfChannels: audioSetup.numberOfChannels,
              sampleRate: audioSetup.sampleRate,
            }
          : null,
      });

      const activeMuxer = muxer;
      let encoderError: Error | null = null;
      videoEncoder = new VideoEncoder({
        output: (chunk, meta) => {
          activeMuxer.addVideoChunk(chunk, meta);
        },
        error: (err) => {
          encoderError = err instanceof Error ? err : new Error(String(err));
        },
      });
      videoEncoder.configure(videoConfig);
      const activeEncoder = videoEncoder;

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d", { alpha: false });
      if (!ctx) {
        throw new Error("Could not acquire 2D canvas context for export.");
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";

      const sink = new VideoSampleSink(videoTrack, {
        hardwareAcceleration: "prefer-hardware",
      });

    const resLabel = formatResolutionTag(width, height);
    let outputTimeUs = 0;
    let lastKeyFrameUs = -10_000_000;
    let outFrameIndex = 0;
    let nextKfIdx = 0;
    let freezeCounter = 0;
    const totalFreezes = sortedKfs.filter((k) => k.freezeDuration > 0.01).length;
    let hasDrawnFrame = false;
    let lastSampleTs = startSec;

    // Exact VFR segment log for dead-accurate audio splicing after video pass
    const actualAudioSegments: ActualAudioSegment[] = [];
    let currentVideoSegStartSource: number | null = null;
    let currentVideoSegDurUs = 0;

    const flushActiveVideoAudioSegment = () => {
      if (currentVideoSegStartSource !== null && currentVideoSegDurUs > 0) {
        actualAudioSegments.push({
          kind: "video",
          sourceStartSec: currentVideoSegStartSource,
          outputDurationSec: currentVideoSegDurUs / 1_000_000,
        });
      }
      currentVideoSegStartSource = null;
      currentVideoSegDurUs = 0;
    };

    const drawPersistentTopOverlays = (
      sourceTimeSec: number,
      isFrozen: boolean,
    ) => {
      if (options.showWatermark !== false) {
        renderVideoLabAttributionWatermark(ctx, width, height, { courseName });
      }
      if (showLiveTimer) {
        const clock = computeLiveRunClock(sourceTimeSec, sortedKfs, isFrozen);
        if (clock.visible) {
          renderLiveRunTimerToCanvas(ctx, width, height, {
            courseName,
            elapsedSec: clock.elapsedSec,
            state: clock.state,
            verticalSafeHud,
          });
          return;
        }
      }
      if (showHudOverlay && courseName.trim()) {
        renderTopCourseBadgeToCanvas(ctx, width, height, courseName, {
          verticalSafeHud,
        });
      }
    };

    const emitFreezeFromCurrentCanvas = async (
      kf: AnnotatorKeyframe,
      sourceTimeSec: number,
    ) => {
      if (kf.freezeDuration <= 0.01) return;
      flushActiveVideoAudioSegment();
      freezeCounter++;

      const freezeFrames = Math.max(1, Math.round(kf.freezeDuration * freezeFps));
      const baseBitmap =
        typeof createImageBitmap === "function"
          ? await createImageBitmap(canvas)
          : null;

      // Pre-render the fully settled hold frame once for zero-copy middle frames
      renderKeyframeOverlay(ctx, kf, width, height, {
        showHudOverlay,
        courseName,
        allKeyframes: sortedKfs,
        showHandles: false,
        animProgress: 1,
        opacity: 1,
        verticalSafeHud,
        hideTopCoursePill: true,
      });
      drawPersistentTopOverlays(sourceTimeSec, true);

      const holdBitmap =
        typeof createImageBitmap === "function"
          ? await createImageBitmap(canvas)
          : null;

      try {
        for (let i = 0; i < freezeFrames; i++) {
          if (signal?.aborted) {
            throw new DOMException("Export canceled", "AbortError");
          }
          if (encoderError) throw encoderError;

          const elapsedSec = i / freezeFps;
          const anim = computeFreezeAnimState(elapsedSec, kf.freezeDuration);
          const isAnimating = anim.intro < 0.995 || anim.outro < 0.995;

          let frameSource: CanvasImageSource = holdBitmap ?? canvas;
          if (isAnimating && baseBitmap) {
            ctx.drawImage(baseBitmap, 0, 0, width, height);
            renderKeyframeOverlay(ctx, kf, width, height, {
              showHudOverlay,
              courseName,
              allKeyframes: sortedKfs,
              showHandles: false,
              animProgress: anim.intro,
              opacity: anim.outro,
              verticalSafeHud,
              hideTopCoursePill: true,
            });
            drawPersistentTopOverlays(sourceTimeSec, true);
            frameSource = canvas;
          }

          const isKey = i === 0 || outputTimeUs - lastKeyFrameUs >= 2_000_000;
          const vf = new VideoFrame(frameSource, {
            timestamp: outputTimeUs,
            duration: freezeStepUs,
          });
          activeEncoder.encode(vf, { keyFrame: isKey });
          vf.close();
          if (isKey) lastKeyFrameUs = outputTimeUs;
          outputTimeUs += freezeStepUs;
          outFrameIndex++;

          const maxEncoderQueue = getSafeVideoEncoderQueueLimit();
          while (activeEncoder.encodeQueueSize > maxEncoderQueue) {
            await new Promise((r) => window.setTimeout(r, 4));
          }
          await activeMuxer.waitForDrain();

          if (i === 0 || i % 10 === 0 || i === freezeFrames - 1) {
            onProgress?.({
              phase: "encoding",
              percent: Math.min(
                92,
                8 + Math.round((outFrameIndex / estTotalFrames) * 84),
              ),
              currentFrame: outFrameIndex,
              totalFrames: estTotalFrames,
              detail: `${resLabel} freeze ${freezeCounter}/${totalFreezes} (${kf.label || "CP"})...`,
            });
          }
        }

        actualAudioSegments.push({
          kind: "freeze",
          sourceStartSec: sourceTimeSec,
          outputDurationSec: (freezeFrames * freezeStepUs) / 1_000_000,
          keyframe: kf,
        });
      } finally {
        baseBitmap?.close();
        holdBitmap?.close();
      }
    };

      type DecodedVideoSample = NonNullable<
        Awaited<ReturnType<InstanceType<typeof VideoSampleSink>["getSample"]>>
      >;
      let heldSample: DecodedVideoSample | null = null;

      const processDecodedSample = async (
        sample: DecodedVideoSample,
        nextSampleTs: number | null,
      ) => {
        if (signal?.aborted) {
          throw new DOMException("Export canceled", "AbortError");
        }
        if (encoderError) throw encoderError;

        const sampleTs = Math.max(0, sample.timestamp);
        const rawDurSec =
          sample.duration > 0 && Number.isFinite(sample.duration)
            ? sample.duration
            : 1 / freezeFps;
        const sampleEndTs =
          nextSampleTs !== null && nextSampleTs > sampleTs
            ? nextSampleTs
            : sampleTs + rawDurSec;
        const sampleDurSec =
          nextSampleTs !== null &&
          nextSampleTs > sampleTs &&
          nextSampleTs - sampleTs <= Math.max(0.5, rawDurSec * 8)
            ? nextSampleTs - sampleTs
            : rawDurSec;

        // Skip trimmed head
        if (sampleEndTs < startSec - 0.002) {
          return;
        }

        lastSampleTs = sampleTs;
        const sampleDurUs = Math.max(1000, Math.round(sampleDurSec * 1_000_000));

        // Trigger any checkpoint freeze(s) whose timestamp falls inside [sampleTs, nextSampleTs)
        while (
          nextKfIdx < sortedKfs.length &&
          shouldTriggerKeyframeOnSample(
            sortedKfs[nextKfIdx].time,
            sampleTs,
            nextSampleTs,
            rawDurSec,
          )
        ) {
          const kf = sortedKfs[nextKfIdx++];
          sample.draw(ctx, 0, 0, width, height);
          hasDrawnFrame = true;
          await emitFreezeFromCurrentCanvas(kf, sampleTs);
        }

        // Encode clean normal playback frame (+ persistent course badge / optional live timer)
        sample.draw(ctx, 0, 0, width, height);
        drawPersistentTopOverlays(sampleTs, false);
        hasDrawnFrame = true;

        if (currentVideoSegStartSource === null) {
          currentVideoSegStartSource = sampleTs;
          currentVideoSegDurUs = 0;
        }
        currentVideoSegDurUs += sampleDurUs;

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

        if (outFrameIndex % 8 === 0) {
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
      };

      try {
        for await (const incomingSample of sink.samples(
          Math.max(0, startSec - 0.05),
          endSec + 0.08,
        )) {
          try {
            if (signal?.aborted) {
              throw new DOMException("Export canceled", "AbortError");
            }
            if (encoderError) throw encoderError;

            const incomingTs = Math.max(0, incomingSample.timestamp);

            if (heldSample) {
              const prevSample = heldSample;
              heldSample = null;
              try {
                await processDecodedSample(prevSample, incomingTs);
              } finally {
                prevSample.close();
              }
            }

            // Stop cleanly once incoming sample begins past the trimmed tail
            if (incomingTs > endSec + 0.002) {
              incomingSample.close();
              break;
            }

            heldSample = incomingSample;
          } catch (loopErr) {
            if (heldSample !== incomingSample) {
              try {
                incomingSample.close();
              } catch {
                // Ignore double-close
              }
            }
            throw loopErr;
          }
        }

        if (heldSample) {
          const finalSample = heldSample;
          heldSample = null;
          try {
            await processDecodedSample(finalSample, null);
          } finally {
            finalSample.close();
          }
        }
      } finally {
        if (heldSample) {
          try {
            heldSample.close();
          } catch {
            // Ignore double-close
          }
          heldSample = null;
        }
      }

      // Flush any freeze placed right at the end of the trim window
      if (hasDrawnFrame) {
        while (nextKfIdx < sortedKfs.length) {
          await emitFreezeFromCurrentCanvas(sortedKfs[nextKfIdx++], lastSampleTs);
        }
      }
      flushActiveVideoAudioSegment();

      if (outFrameIndex === 0) {
        throw new Error("SEQUENTIAL_UNAVAILABLE");
      }

      await activeEncoder.flush();
      activeEncoder.close();
      if (encoderError) throw encoderError;

      // Splice & encode VFR-locked audio track + Freeze SFX
      let hasMuxedAudio = false;
      if (audioSetup) {
        onProgress?.({
          phase: "audio",
          percent: 94,
          currentFrame: outFrameIndex,
          totalFrames: outFrameIndex,
          detail: freezeSfx
            ? "Mixing VFR-locked audio & freeze SFX..."
            : "Muxing VFR-locked audio...",
        });
        const splicedPcm = buildSplicedPcmFromSegments(
          audioSetup,
          actualAudioSegments,
          freezeSfx,
        );
        if (splicedPcm) {
          await encodeSplicedAudioToMuxer(splicedPcm, activeMuxer, signal, (err) => {
            encoderError = err;
          });
          if (encoderError) throw encoderError;
          hasMuxedAudio = true;
        }
      }

      onProgress?.({
        phase: "finalizing",
        percent: 98,
        currentFrame: outFrameIndex,
        totalFrames: outFrameIndex,
        detail: `Finalizing ${resLabel} MP4...`,
      });

      const blob = await activeMuxer.finalizeToBlob();
      const baseName = slugifyFilenamePart(courseName, "asr-course");
      const resSuffix = resLabel.toLowerCase();

      onProgress?.({
        phase: "finalizing",
        percent: 100,
        currentFrame: outFrameIndex,
        totalFrames: outFrameIndex,
        detail: `${resLabel} MP4 ready.`,
      });

      return {
        blob,
        filename: `${baseName}_rules_${resSuffix}.mp4`,
        width,
        height,
        fps: freezeFps,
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

/**
 * Fallback deterministic exporter using HTMLVideoElement seeking.
 * Supports trim bounds, animated freezes, live run timer, and Freeze SFX.
 */
async function exportWithSeekFallback(
  options: Mp4ExportOptions,
  startedAtMs: number,
): Promise<Mp4ExportResult> {
  const {
    videoUrl,
    sourceFile,
    keyframes,
    fps,
    maxDimension,
    includeAudio,
    showHudOverlay,
    courseName,
    trimStart,
    trimEnd,
    showLiveTimer = false,
    freezeSfx = true,
    verticalSafeHud,
    signal,
    onProgress,
  } = options;

  const [video, probedMeta] = await Promise.all([
    loadOffscreenVideo(videoUrl),
    options.sourceMeta
      ? Promise.resolve(options.sourceMeta)
      : sourceFile
        ? probeVideoFile(sourceFile).catch(() => null)
        : Promise.resolve(null),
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
      throw new Error("Source video dimensions or duration could not be read.");
    }

    const { config: videoConfig, width, height, didFallbackTo1080p } =
      await resolveAvcEncoderConfig(
        srcW,
        srcH,
        maxDimension,
        fps,
        options.quality ?? "master",
      );
    const resLabel = formatResolutionTag(width, height);

    const slices = buildTimelineSlices(duration, keyframes, fps, trimStart, trimEnd);
    const totalFrames = slices.reduce((sum, s) => sum + s.frameCount, 0);
    if (totalFrames <= 0) {
      throw new Error("Video timeline has zero encodable frames.");
    }

    const sortedKfs = sortKeyframes(keyframes).filter(
      (kf) => kf.shapes.length > 0 || kf.note.trim().length > 0,
    );

    if (signal?.aborted) throw new DOMException("Export canceled", "AbortError");

    let audioSetup: Awaited<ReturnType<typeof decodeSourceAudioTrack>> = null;
    if (includeAudio || freezeSfx) {
      onProgress?.({
        phase: "audio",
        percent: 6,
        currentFrame: 0,
        totalFrames,
        detail: "Preparing audio & freeze SFX...",
      });
      const trimWindow = resolveTrimBounds(duration, trimStart, trimEnd);
      audioSetup = await decodeSourceAudioTrack(
        sourceFile,
        includeAudio,
        freezeSfx,
        trimWindow,
      );
    }

    if (signal?.aborted) throw new DOMException("Export canceled", "AbortError");

    muxer = await createStreamingMp4Muxer({
      width,
      height,
      frameRate: fps,
      estimatedVideoFrames: totalFrames,
      estimatedDurationSec: Math.max(1, totalFrames / fps),
      audio: audioSetup
        ? {
            numberOfChannels: audioSetup.numberOfChannels,
            sampleRate: audioSetup.sampleRate,
          }
        : null,
    });
    const activeMuxer = muxer;

    let encoderError: Error | null = null;
    videoEncoder = new VideoEncoder({
      output: (chunk, meta) => {
        activeMuxer.addVideoChunk(chunk, meta);
      },
      error: (err) => {
        encoderError = err instanceof Error ? err : new Error(String(err));
      },
    });
    videoEncoder.configure(videoConfig);
    const activeEncoder = videoEncoder;

    let hasMuxedAudio = false;
    if (audioSetup) {
      const audioSegs: ActualAudioSegment[] = slices.map((s) => ({
        kind: s.kind,
        sourceStartSec: s.startSec,
        outputDurationSec: s.frameCount / fps,
        keyframe: s.keyframe,
      }));
      const splicedPcm = buildSplicedPcmFromSegments(
        audioSetup,
        audioSegs,
        freezeSfx,
      );
      if (splicedPcm) {
        await encodeSplicedAudioToMuxer(splicedPcm, activeMuxer, signal, (err) => {
          encoderError = err;
        });
        if (encoderError) throw encoderError;
        hasMuxedAudio = true;
      }
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) {
      throw new Error("Could not acquire 2D canvas context for export.");
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    const drawPersistentTopOverlays = (
      sourceTimeSec: number,
      isFrozen: boolean,
    ) => {
      if (options.showWatermark !== false) {
        renderVideoLabAttributionWatermark(ctx, width, height, { courseName });
      }
      if (showLiveTimer) {
        const clock = computeLiveRunClock(sourceTimeSec, sortedKfs, isFrozen);
        if (clock.visible) {
          renderLiveRunTimerToCanvas(ctx, width, height, {
            courseName,
            elapsedSec: clock.elapsedSec,
            state: clock.state,
            verticalSafeHud,
          });
          return;
        }
      }
      if (showHudOverlay && courseName.trim()) {
        renderTopCourseBadgeToCanvas(ctx, width, height, courseName, {
          verticalSafeHud,
        });
      }
    };

    const frameDurationUs = Math.round(1_000_000 / fps);
    let outFrameIndex = 0;
    let freezeCounter = 0;
    const totalFreezes = slices.filter((s) => s.kind === "freeze").length;

    for (const slice of slices) {
      if (signal?.aborted) {
        throw new DOMException("Export canceled", "AbortError");
      }
      if (encoderError) throw encoderError;

      if (slice.kind === "freeze" && slice.keyframe) {
        freezeCounter++;
        await seekVideo(video, slice.startSec, { settleFrame: true });
        ctx.drawImage(video, 0, 0, width, height);

        const baseBitmap =
          typeof createImageBitmap === "function"
            ? await createImageBitmap(canvas)
            : null;

        renderKeyframeOverlay(ctx, slice.keyframe, width, height, {
          showHudOverlay,
          courseName,
          allKeyframes: sortedKfs,
          showHandles: false,
          animProgress: 1,
          opacity: 1,
          verticalSafeHud,
          hideTopCoursePill: true,
        });
        drawPersistentTopOverlays(slice.startSec, true);

        const holdBitmap =
          typeof createImageBitmap === "function"
            ? await createImageBitmap(canvas)
            : null;

        try {
          for (let i = 0; i < slice.frameCount; i++) {
            if (signal?.aborted) {
              throw new DOMException("Export canceled", "AbortError");
            }
            if (encoderError) throw encoderError;

            const anim = computeFreezeAnimState(
              i / fps,
              slice.keyframe.freezeDuration,
            );
            const isAnimating = anim.intro < 0.995 || anim.outro < 0.995;
            let frameSource: CanvasImageSource = holdBitmap ?? canvas;

            if (isAnimating && baseBitmap) {
              ctx.drawImage(baseBitmap, 0, 0, width, height);
              renderKeyframeOverlay(ctx, slice.keyframe, width, height, {
                showHudOverlay,
                courseName,
                allKeyframes: sortedKfs,
                showHandles: false,
                animProgress: anim.intro,
                opacity: anim.outro,
                verticalSafeHud,
                hideTopCoursePill: true,
              });
              drawPersistentTopOverlays(slice.startSec, true);
              frameSource = canvas;
            }

            const frame = new VideoFrame(frameSource, {
              timestamp: outFrameIndex * frameDurationUs,
              duration: frameDurationUs,
            });
            activeEncoder.encode(frame, {
              keyFrame: i === 0 || outFrameIndex % (fps * 2) === 0,
            });
            frame.close();
            outFrameIndex++;

            const maxEncoderQueue = getSafeVideoEncoderQueueLimit();
            while (activeEncoder.encodeQueueSize > maxEncoderQueue) {
              await new Promise((r) => window.setTimeout(r, 4));
            }
            await activeMuxer.waitForDrain();

            if (i === 0 || i % 10 === 0 || i === slice.frameCount - 1) {
              onProgress?.({
                phase: "encoding",
                percent: Math.min(
                  96,
                  10 + Math.round((outFrameIndex / totalFrames) * 86),
                ),
                currentFrame: outFrameIndex,
                totalFrames,
                detail: `${resLabel} freeze ${freezeCounter}/${totalFreezes} (${slice.keyframe.label || "CP"})...`,
              });
            }
          }
        } finally {
          baseBitmap?.close();
          holdBitmap?.close();
        }
      } else {
        for (let i = 0; i < slice.frameCount; i++) {
          if (signal?.aborted) {
            throw new DOMException("Export canceled", "AbortError");
          }
          if (encoderError) throw encoderError;

          const t = Math.min(slice.endSec, slice.startSec + i / fps);
          await seekVideo(video, t);
          ctx.drawImage(video, 0, 0, width, height);
          drawPersistentTopOverlays(t, false);

          const frame = new VideoFrame(canvas, {
            timestamp: outFrameIndex * frameDurationUs,
            duration: frameDurationUs,
          });
          activeEncoder.encode(frame, {
            keyFrame: outFrameIndex % (fps * 2) === 0,
          });
          frame.close();
          outFrameIndex++;

          const maxEncoderQueue = getSafeVideoEncoderQueueLimit();
          while (activeEncoder.encodeQueueSize > maxEncoderQueue) {
            await new Promise((r) => window.setTimeout(r, 4));
          }
          await activeMuxer.waitForDrain();

          if (i % 6 === 0 || i === slice.frameCount - 1) {
            onProgress?.({
              phase: "encoding",
              percent: Math.min(
                96,
                10 + Math.round((outFrameIndex / totalFrames) * 86),
              ),
              currentFrame: outFrameIndex,
              totalFrames,
              detail: `Encoding ${resLabel} · frame ${outFrameIndex} / ${totalFrames}...`,
            });
          }
        }
      }
    }

    onProgress?.({
      phase: "finalizing",
      percent: 98,
      currentFrame: totalFrames,
      totalFrames,
      detail: `Finalizing ${resLabel} MP4...`,
    });

    await activeEncoder.flush();
    activeEncoder.close();
    if (encoderError) throw encoderError;

    const blob = await activeMuxer.finalizeToBlob();
    const baseName = slugifyFilenamePart(courseName, "asr-course");
    const resSuffix = resLabel.toLowerCase();

    onProgress?.({
      phase: "finalizing",
      percent: 100,
      currentFrame: totalFrames,
      totalFrames,
      detail: `${resLabel} MP4 ready.`,
    });

    return {
      blob,
      filename: `${baseName}_rules_${resSuffix}.mp4`,
      width,
      height,
      fps,
      durationSec: outFrameIndex / fps,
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
      // Ignore cleanup errors
    }
    throw err;
  } finally {
    releaseOffscreenVideo(video);
  }
}

export async function exportRulesMp4(
  options: Mp4ExportOptions,
): Promise<Mp4ExportResult> {
  if (!isWebCodecsMp4Supported()) {
    throw new Error(
      "This browser does not support WebCodecs H.264 MP4 encoding. Use Chrome, Edge, or Safari 16.4+.",
    );
  }

  const startedAtMs = performance.now();
  options.onProgress?.({
    phase: "preparing",
    percent: 2,
    currentFrame: 0,
    totalFrames: 0,
    detail: "Initializing hardware 4K encoder...",
  });

  if (options.sourceFile) {
    try {
      return await exportWithSequentialDecoder(options, startedAtMs);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw err;
      }
      // Transparent fallback to <video> seek path if container/codec isn't supported by VideoDecoder
    }
  }

  return exportWithSeekFallback(options, startedAtMs);
}

export function resolveSafeStillPngDimensions(
  srcW: number,
  srcH: number,
  isMobile = isConstrainedMobileVideoDevice(),
): { width: number; height: number } {
  const maxEdge: ExportMaxDimension = isMobile ? 1920 : 3840;
  return computeTargetDimensions(srcW, srcH, maxEdge);
}

/**
 * Exports a single annotated keyframe as a crisp PNG Blob.
 * Caps mobile dimensions to 1080p (`1920px` max edge) to prevent 4K RGBA + PNG zlib memory spikes.
 */
export async function exportSingleKeyframePng(options: {
  videoUrl: string;
  keyframe: AnnotatorKeyframe;
  allKeyframes?: AnnotatorKeyframe[];
  showHudOverlay: boolean;
  courseName: string;
  verticalSafeHud?: boolean;
  sourceMeta?: Pick<ProbedVideoMeta, "width" | "height" | "rotationDeg"> | null;
}): Promise<{ blob: Blob; filename: string }> {
  const video = await loadOffscreenVideo(options.videoUrl);
  try {
    await seekVideo(video, options.keyframe.time, { settleFrame: true });
    const resolved = resolveDisplayVideoDimensions(
      { width: video.videoWidth, height: video.videoHeight },
      options.sourceMeta,
    );
    const { width: w, height: h } = resolveSafeStillPngDimensions(
      resolved.width || video.videoWidth,
      resolved.height || video.videoHeight,
    );
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable.");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    ctx.drawImage(video, 0, 0, w, h);
    renderKeyframeOverlay(ctx, options.keyframe, w, h, {
      showHudOverlay: options.showHudOverlay,
      courseName: options.courseName,
      allKeyframes: options.allKeyframes,
      showHandles: false,
      verticalSafeHud: options.verticalSafeHud,
    });

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("PNG encoding failed."))),
        "image/png",
      );
    });
    const coursePart = slugifyFilenamePart(options.courseName, "asr");
    const labelPart = slugifyFilenamePart(options.keyframe.label, "cp");
    return { blob, filename: `${coursePart}_${labelPart}.png` };
  } finally {
    releaseOffscreenVideo(video);
  }
}

/**
 * Exports a crisp broadcast Cover / Thumbnail PNG for YouTube, Instagram Reels,
 * or ASR course cards from the START frame (or first keyframe).
 */
export async function exportCoverFramePng(options: {
  videoUrl: string;
  keyframes: AnnotatorKeyframe[];
  courseName: string;
  sourceMeta?: Pick<ProbedVideoMeta, "width" | "height" | "rotationDeg"> | null;
}): Promise<{ blob: Blob; filename: string }> {
  const sorted = sortKeyframes(options.keyframes).filter(
    (kf) => kf.shapes.length > 0 || kf.note.trim().length > 0,
  );
  if (sorted.length === 0) {
    throw new Error("Add at least one freeze frame before exporting a cover image.");
  }

  const targetKf =
    sorted.find((k) => k.shapes.some((s) => s.type === "start-block")) ||
    sorted[0];
  const cpCount = sorted.filter(isMidCourseCheckpointKeyframe).length;

  const video = await loadOffscreenVideo(options.videoUrl);
  try {
    await seekVideo(video, targetKf.time, { settleFrame: true });
    const resolved = resolveDisplayVideoDimensions(
      { width: video.videoWidth, height: video.videoHeight },
      options.sourceMeta,
    );
    const { width: w, height: h } = resolveSafeStillPngDimensions(
      resolved.width || video.videoWidth,
      resolved.height || video.videoHeight,
    );
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable.");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    ctx.drawImage(video, 0, 0, w, h);
    renderKeyframeOverlay(ctx, targetKf, w, h, {
      showHudOverlay: false,
      showHandles: false,
      dimBackdrop: true,
    });

    // Bottom contrast gradient scrim for cover title
    const grad = ctx.createLinearGradient(0, h * 0.52, 0, h);
    grad.addColorStop(0, "rgba(0, 0, 0, 0)");
    grad.addColorStop(1, "rgba(0, 0, 0, 0.86)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, h * 0.52, w, h * 0.48);

    const unit = Math.max(0.7, Math.min(w, h) / 720);
    const pad = Math.round(40 * unit);
    const title = (options.courseName.trim() || "APEX SPEED RUN").toUpperCase();
    const subtitle = `OFFICIAL RULES · ${cpCount} CHECKPOINTS · APEX SPEED RUN`;

    ctx.fillStyle = "#ffffff";
    ctx.font = `800 ${Math.round(52 * unit)}px "Space Grotesk", system-ui, sans-serif`;
    ctx.textBaseline = "bottom";
    ctx.textAlign = "left";
    ctx.fillText(title, pad, h - pad - Math.round(30 * unit), w - pad * 2);

    ctx.fillStyle = "rgba(255, 255, 255, 0.78)";
    ctx.font = `700 ${Math.round(18 * unit)}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.fillText(subtitle, pad, h - pad, w - pad * 2);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Cover PNG encoding failed."))),
        "image/png",
      );
    });
    const baseName = slugifyFilenamePart(options.courseName, "asr-course");
    return { blob, filename: `${baseName}_cover.png` };
  } finally {
    releaseOffscreenVideo(video);
  }
}

/**
 * Exports a multi-panel Checkpoint Guide contact sheet PNG containing
 * every annotated freeze frame in order (START -> CP 1..N -> STOP).
 */
export async function exportCheckpointGuideSheetPng(options: {
  videoUrl: string;
  keyframes: AnnotatorKeyframe[];
  showHudOverlay: boolean;
  courseName: string;
  sourceMeta?: Pick<ProbedVideoMeta, "width" | "height" | "rotationDeg"> | null;
}): Promise<{ blob: Blob; filename: string }> {
  const sorted = sortKeyframes(options.keyframes).filter(
    (kf) => kf.shapes.length > 0 || kf.note.trim().length > 0,
  );
  if (sorted.length === 0) {
    throw new Error(
      "Add at least one checkpoint freeze frame before exporting a guide sheet.",
    );
  }

  const video = await loadOffscreenVideo(options.videoUrl);
  try {
    const resolved = resolveDisplayVideoDimensions(
      { width: video.videoWidth, height: video.videoHeight },
      options.sourceMeta,
    );
    const srcW = Math.max(2, resolved.width || video.videoWidth);
    const srcH = Math.max(2, resolved.height || video.videoHeight);
    const isPortrait = srcH > srcW;
    const isMobile = isConstrainedMobileVideoDevice();
    const cols =
      sorted.length === 1
        ? 1
        : isPortrait
          ? Math.min(3, sorted.length)
          : Math.min(2, sorted.length);
    const rows = Math.ceil(sorted.length / cols);

    const tileMaxW = isMobile ? (isPortrait ? 420 : 720) : isPortrait ? 540 : 960;
    const scale = Math.min(1, tileMaxW / srcW);
    const tileW = Math.round(srcW * scale);
    const tileH = Math.round(srcH * scale);

    const pad = 24;
    const headerH = 76;
    const sheetW = cols * tileW + (cols + 1) * pad;
    const sheetH = headerH + rows * tileH + (rows + 1) * pad;

    const sheet = document.createElement("canvas");
    sheet.width = sheetW;
    sheet.height = sheetH;
    const sctx = sheet.getContext("2d");
    if (!sctx) throw new Error("Canvas context unavailable.");

    sctx.fillStyle = "#09090b";
    sctx.fillRect(0, 0, sheetW, sheetH);

    const title = (options.courseName.trim() || "APEX SPEED RUN").toUpperCase();
    sctx.fillStyle = "#ffffff";
    sctx.font = '800 28px "Space Grotesk", system-ui, -apple-system, sans-serif';
    sctx.textBaseline = "middle";
    sctx.textAlign = "left";
    sctx.fillText(`${title} — CHECKPOINT GUIDE`, pad, headerH / 2 + 2);

    sctx.fillStyle = "rgba(255,255,255,0.55)";
    sctx.font = '700 14px "JetBrains Mono", ui-monospace, SFMono-Regular, monospace';
    sctx.textAlign = "right";
    sctx.fillText(
      `${sorted.length} FREEZE FRAMES · APEX SPEED RUN`,
      sheetW - pad,
      headerH / 2 + 2,
    );

    const tile = document.createElement("canvas");
    tile.width = tileW;
    tile.height = tileH;
    const tctx = tile.getContext("2d");
    if (!tctx) throw new Error("Canvas context unavailable.");
    tctx.imageSmoothingEnabled = true;
    tctx.imageSmoothingQuality = "high";

    for (let i = 0; i < sorted.length; i++) {
      const kf = sorted[i];
      await seekVideo(video, kf.time, { settleFrame: true });
      tctx.clearRect(0, 0, tileW, tileH);
      tctx.drawImage(video, 0, 0, tileW, tileH);
      renderKeyframeOverlay(tctx, kf, tileW, tileH, {
        showHudOverlay: options.showHudOverlay,
        courseName: "",
        allKeyframes: sorted,
        showHandles: false,
        verticalSafeHud: false,
      });

      const col = i % cols;
      const row = Math.floor(i / cols);
      const dx = pad + col * (tileW + pad);
      const dy = headerH + pad + row * (tileH + pad);
      sctx.drawImage(tile, dx, dy);
      sctx.strokeStyle = "rgba(255,255,255,0.14)";
      sctx.lineWidth = 2;
      sctx.strokeRect(dx, dy, tileW, tileH);
    }

    const blob = await new Promise<Blob>((resolve, reject) => {
      sheet.toBlob(
        (b) =>
          b ? resolve(b) : reject(new Error("Guide sheet PNG encoding failed.")),
        "image/png",
      );
    });
    const baseName = slugifyFilenamePart(options.courseName, "asr-course");
    return { blob, filename: `${baseName}_checkpoint_guide.png` };
  } finally {
    releaseOffscreenVideo(video);
  }
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function canShareMediaBlob(blob: Blob, filename: string): boolean {
  if (
    typeof navigator === "undefined" ||
    typeof navigator.share !== "function" ||
    typeof navigator.canShare !== "function" ||
    typeof File === "undefined"
  ) {
    return false;
  }
  try {
    const file = new File([blob], filename, {
      type: blob.type || "video/mp4",
    });
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export function isIosMediaDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/iPad|iPhone|iPod/i.test(ua)) return true;
  // iPadOS 13+ desktop-mode Safari/PWA reports MacIntel with multi-touch hardware
  return (
    navigator.platform === "MacIntel" &&
    typeof navigator.maxTouchPoints === "number" &&
    navigator.maxTouchPoints > 1
  );
}

export async function shareMediaBlob(
  blob: Blob,
  filename: string,
  title?: string,
): Promise<"shared" | "cancelled" | "not-allowed" | "unsupported"> {
  if (!canShareMediaBlob(blob, filename)) {
    return "unsupported";
  }
  try {
    const file = new File([blob], filename, {
      type: blob.type || "video/mp4",
    });
    await navigator.share({
      files: [file],
      ...(title ? { title } : {}),
    });
    return "shared";
  } catch (err) {
    const errName =
      typeof err === "object" && err !== null && "name" in err
        ? (err as { name?: string }).name
        : undefined;
    if (errName === "AbortError") {
      return "cancelled";
    }
    if (errName === "NotAllowedError") {
      return "not-allowed";
    }
    return "unsupported";
  }
}

export type CompletedMp4DeliveryOutcome =
  | "auto-shared"
  | "share-cancelled"
  | "needs-manual-save"
  | "auto-downloaded";

/**
 * Delivers a finished MP4 with the fewest possible clicks for the current OS:
 * - On iPhone / iPadOS (where `<a download>` dumps into the Files app instead of Camera Roll):
 *   immediately attempts `navigator.share({ files })` so short renders pop the native iOS
 *   "Save Video" sheet automatically in 0 post-render clicks, falling back cleanly to a 1-tap
 *   primary "Save Video" button if WebKit's ~5s user-activation timer expired during encoding.
 * - On Desktop & Android: triggers automatic browser download immediately at 100%.
 */
export async function deliverCompletedMp4Export(
  blob: Blob,
  filename: string,
  shareTitle?: string,
): Promise<CompletedMp4DeliveryOutcome> {
  if (isIosMediaDevice() && canShareMediaBlob(blob, filename)) {
    const shareOutcome = await shareMediaBlob(blob, filename, shareTitle);
    if (shareOutcome === "shared") return "auto-shared";
    if (shareOutcome === "cancelled") return "share-cancelled";
    return "needs-manual-save";
  }
  triggerBlobDownload(blob, filename);
  return "auto-downloaded";
}

