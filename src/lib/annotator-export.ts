import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import { ALL_FORMATS, BlobSource, Input, VideoSampleSink } from "mediabunny";
import {
  type AnnotatorKeyframe,
  renderKeyframeOverlay,
  slugifyFilenamePart,
  sortKeyframes,
} from "./annotator-utils";

export interface Mp4ExportProgress {
  phase: "preparing" | "audio" | "encoding" | "finalizing";
  percent: number;
  currentFrame: number;
  totalFrames: number;
  detail: string;
}

export type ExportMaxDimension = 1920 | 3840;

export interface Mp4ExportOptions {
  videoUrl: string;
  sourceFile: File | null;
  keyframes: AnnotatorKeyframe[];
  fps: 24 | 30 | 60;
  /** Default 3840 (Native up to 4K); 1920 forces 1080p downscale */
  maxDimension: ExportMaxDimension;
  includeAudio: boolean;
  showHudOverlay: boolean;
  courseName: string;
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
): { bitrate: number; codecs: string[] } {
  const pixels = width * height;
  if (pixels > 1920 * 1080) {
    // 4K / 2.7K / 1440p requires H.264 Level 5.2 (4K60) or Level 5.1 (4K30)
    const bitrate = fps >= 48 ? 40_000_000 : 28_000_000;
    const codecs =
      fps >= 48
        ? ["avc1.640034", "avc1.4d0034", "avc1.640033", "avc1.4d0033"]
        : ["avc1.640033", "avc1.640034", "avc1.4d0033", "avc1.4d0034"];
    return { bitrate, codecs };
  }

  const bitrate =
    pixels >= 1920 * 1080
      ? fps >= 48
        ? 14_000_000
        : 10_000_000
      : fps >= 48
        ? 8_000_000
        : 6_000_000;

  const codecs = [
    "avc1.64002a", // High Profile L4.2 (1080p60)
    "avc1.640028", // High Profile L4.0 (1080p30)
    "avc1.4d002a", // Main Profile L4.2
    "avc1.4d0028", // Main Profile L4.0
    "avc1.42001f", // Baseline L3.1
  ];
  return { bitrate, codecs };
}

async function trySupportedAvcConfig(
  width: number,
  height: number,
  fps: number,
): Promise<VideoEncoderConfig | null> {
  const { bitrate, codecs } = buildAvcCodecCandidates(width, height, fps);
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

async function resolveAvcEncoderConfig(
  srcW: number,
  srcH: number,
  requestedMaxDimension: ExportMaxDimension,
  fps: number,
): Promise<{
  config: VideoEncoderConfig;
  width: number;
  height: number;
  didFallbackTo1080p: boolean;
}> {
  const target = computeTargetDimensions(srcW, srcH, requestedMaxDimension);
  const primary = await trySupportedAvcConfig(target.width, target.height, fps);
  if (primary) {
    return {
      config: primary,
      width: target.width,
      height: target.height,
      didFallbackTo1080p: false,
    };
  }

  // Graceful fallback to 1080p only if the browser/GPU rejects 4K H.264 L5.1/5.2
  if (requestedMaxDimension > 1920 && Math.max(srcW, srcH) > 1920) {
    const fallbackDims = computeTargetDimensions(srcW, srcH, 1920);
    const fallbackConfig = await trySupportedAvcConfig(
      fallbackDims.width,
      fallbackDims.height,
      fps,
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

  return {
    config: {
      codec: "avc1.42001f",
      width: target.width,
      height: target.height,
      bitrate: 10_000_000,
      framerate: fps,
    },
    width: target.width,
    height: target.height,
    didFallbackTo1080p: false,
  };
}

/**
 * Probes an uploaded video File via Mediabunny to auto-detect exact display
 * resolution (handling iPhone vertical rotation) and true frame rate.
 */
export async function probeVideoFile(
  file: File,
): Promise<ProbedVideoMeta | null> {
  const input = new Input({
    source: new BlobSource(file),
    formats: ALL_FORMATS,
  });
  try {
    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack) return null;

    const [width, height, durationSec, canHardwareDecode, fpsMetrics] =
      await Promise.all([
        videoTrack.getDisplayWidth(),
        videoTrack.getDisplayHeight(),
        videoTrack.computeDuration().catch(() => 0),
        videoTrack.canDecode().catch(() => false),
        videoTrack
          .computeFrameRateMetrics({ targetPacketCount: 120 })
          .catch(() => null),
      ]);

    const rawFps =
      fpsMetrics &&
      Number.isFinite(fpsMetrics.bestGuessFrameRate) &&
      fpsMetrics.bestGuessFrameRate > 0
        ? fpsMetrics.bestGuessFrameRate
        : 60;

    return {
      width,
      height,
      rawFps,
      snappedFps: snapToStandardFps(rawFps),
      durationSec,
      canHardwareDecode,
      resolutionTag: formatResolutionTag(width, height),
    };
  } catch {
    return null;
  } finally {
    input.dispose();
  }
}

function seekVideo(video: HTMLVideoElement, timeSec: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const clamped = Math.max(
      0,
      Math.min(
        Number.isFinite(video.duration)
          ? Math.max(0, video.duration - 0.002)
          : timeSec,
        timeSec,
      ),
    );
    if (Math.abs(video.currentTime - clamped) < 0.0005 && video.readyState >= 2) {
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
      resolve();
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
    v.src = videoUrl;
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.crossOrigin = "anonymous";

    const cleanup = () => {
      v.removeEventListener("loadeddata", onReady);
      v.removeEventListener("error", onError);
    };
    const onReady = () => {
      cleanup();
      resolve(v);
    };
    const onError = () => {
      cleanup();
      reject(new Error("Could not load video for MP4 export."));
    };
    v.addEventListener("loadeddata", onReady, { once: true });
    v.addEventListener("error", onError, { once: true });
    v.load();
  });
}

function buildTimelineSlices(
  duration: number,
  keyframes: AnnotatorKeyframe[],
  fps: number,
): TimelineSlice[] {
  const sorted = sortKeyframes(keyframes).filter(
    (kf) =>
      kf.time >= 0 &&
      kf.time <= duration + 0.05 &&
      (kf.shapes.length > 0 || kf.note.trim().length > 0),
  );

  const slices: TimelineSlice[] = [];
  let cursor = 0;

  for (const kf of sorted) {
    const kfTime = Math.min(duration, Math.max(cursor, kf.time));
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

  const tailFrames = Math.max(0, Math.round((duration - cursor) * fps));
  if (tailFrames > 0) {
    slices.push({
      kind: "video",
      startSec: cursor,
      endSec: duration,
      frameCount: tailFrames,
    });
  }

  return slices;
}

async function decodeAndSpliceAudio(
  sourceFile: File,
  slices: TimelineSlice[],
  fps: number,
): Promise<{
  sampleRate: number;
  numberOfChannels: number;
  channelData: Float32Array[];
} | null> {
  if (
    typeof AudioContext === "undefined" ||
    typeof AudioEncoder === "undefined" ||
    typeof AudioData === "undefined"
  ) {
    return null;
  }

  const audioCtx = new AudioContext();
  try {
    const buf = await sourceFile.arrayBuffer();
    const decoded = await audioCtx.decodeAudioData(buf.slice(0));
    const sampleRate = decoded.sampleRate;
    const numberOfChannels = Math.min(2, decoded.numberOfChannels);

    const aacSupport = await AudioEncoder.isConfigSupported({
      codec: "mp4a.40.2",
      sampleRate,
      numberOfChannels,
      bitrate: 192_000,
    });
    const audioBitrate = aacSupport.supported ? 192_000 : 128_000;
    if (!aacSupport.supported) {
      const fallbackAac = await AudioEncoder.isConfigSupported({
        codec: "mp4a.40.2",
        sampleRate,
        numberOfChannels,
        bitrate: audioBitrate,
      });
      if (!fallbackAac.supported) return null;
    }

    const totalSamples = slices.reduce(
      (sum, s) => sum + Math.round((s.frameCount / fps) * sampleRate),
      0,
    );
    if (totalSamples <= 0) return null;

    const channelData = Array.from(
      { length: numberOfChannels },
      () => new Float32Array(totalSamples),
    );
    const fadeSamples = Math.min(Math.round(sampleRate * 0.005), 240);

    let writePos = 0;
    for (const slice of slices) {
      const segSamples = Math.round((slice.frameCount / fps) * sampleRate);
      if (slice.kind === "video") {
        const readStart = Math.max(0, Math.round(slice.startSec * sampleRate));
        for (let ch = 0; ch < numberOfChannels; ch++) {
          const src = decoded.getChannelData(ch);
          const dst = channelData[ch];
          const copyLen = Math.min(
            segSamples,
            Math.max(0, src.length - readStart),
          );
          for (let i = 0; i < copyLen; i++) {
            let sample = src[readStart + i];
            if (i < fadeSamples) {
              sample *= i / fadeSamples;
            } else if (i > copyLen - fadeSamples) {
              sample *= (copyLen - i) / fadeSamples;
            }
            dst[writePos + i] = sample;
          }
        }
      }
      writePos += segSamples;
    }

    return { sampleRate, numberOfChannels, channelData };
  } catch {
    return null;
  } finally {
    await audioCtx.close().catch(() => {});
  }
}

async function encodeSplicedAudioToMuxer(
  splicedAudio: NonNullable<Awaited<ReturnType<typeof decodeAndSpliceAudio>>>,
  muxer: Muxer<ArrayBufferTarget>,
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

  const aacHigh = await AudioEncoder.isConfigSupported({
    codec: "mp4a.40.2",
    sampleRate: splicedAudio.sampleRate,
    numberOfChannels: splicedAudio.numberOfChannels,
    bitrate: 192_000,
  });

  audioEncoder.configure({
    codec: "mp4a.40.2",
    sampleRate: splicedAudio.sampleRate,
    numberOfChannels: splicedAudio.numberOfChannels,
    bitrate: aacHigh.supported ? 192_000 : 128_000,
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
 * High-speed sequential hardware 4K pipeline: demuxes via Mediabunny and
 * streams frames sequentially through WebCodecs VideoDecoder -> VideoEncoder
 * with zero per-frame <video> seeking.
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
    signal,
    onProgress,
  } = options;

  if (!sourceFile) {
    throw new Error("SEQUENTIAL_UNAVAILABLE");
  }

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
      await resolveAvcEncoderConfig(srcW, srcH, maxDimension, freezeFps);

    const sortedKfs = sortKeyframes(keyframes).filter(
      (kf) =>
        kf.time >= 0 &&
        kf.time <= duration + 0.05 &&
        (kf.shapes.length > 0 || kf.note.trim().length > 0),
    );

    const slices = buildTimelineSlices(duration, sortedKfs, freezeFps);
    const estTotalFrames = Math.max(
      1,
      slices.reduce((sum, s) => sum + s.frameCount, 0),
    );

    if (signal?.aborted) {
      throw new DOMException("Export canceled", "AbortError");
    }

    let splicedAudio: Awaited<ReturnType<typeof decodeAndSpliceAudio>> = null;
    if (includeAudio) {
      onProgress?.({
        phase: "audio",
        percent: 5,
        currentFrame: 0,
        totalFrames: estTotalFrames,
        detail: "Preparing audio with silent freeze splices...",
      });
      splicedAudio = await decodeAndSpliceAudio(sourceFile, slices, freezeFps);
    }

    if (signal?.aborted) {
      throw new DOMException("Export canceled", "AbortError");
    }

    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      fastStart: "in-memory",
      firstTimestampBehavior: "offset",
      video: {
        codec: "avc",
        width,
        height,
        frameRate: freezeFps,
      },
      ...(splicedAudio
        ? {
            audio: {
              codec: "aac",
              numberOfChannels: splicedAudio.numberOfChannels,
              sampleRate: splicedAudio.sampleRate,
            },
          }
        : {}),
    });

    let encoderError: Error | null = null;
    const videoEncoder = new VideoEncoder({
      output: (chunk, meta) => {
        muxer.addVideoChunk(chunk, meta);
      },
      error: (err) => {
        encoderError = err instanceof Error ? err : new Error(String(err));
      },
    });
    videoEncoder.configure(videoConfig);

    if (splicedAudio) {
      await encodeSplicedAudioToMuxer(
        splicedAudio,
        muxer,
        signal,
        (err) => {
          encoderError = err;
        },
      );
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) {
      videoEncoder.close();
      throw new Error("Could not acquire 2D canvas context for export.");
    }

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

    const emitFreezeFromCurrentCanvas = async (kf: AnnotatorKeyframe) => {
      if (kf.freezeDuration <= 0.01) return;
      freezeCounter++;
      renderKeyframeOverlay(ctx, kf, width, height, {
        showHudOverlay,
        courseName,
        showHandles: false,
      });

      const freezeFrames = Math.max(1, Math.round(kf.freezeDuration * freezeFps));
      const freezeBitmap =
        typeof createImageBitmap === "function"
          ? await createImageBitmap(canvas)
          : null;

      try {
        for (let i = 0; i < freezeFrames; i++) {
          if (signal?.aborted) {
            throw new DOMException("Export canceled", "AbortError");
          }
          if (encoderError) throw encoderError;

          const isKey = i === 0 || outputTimeUs - lastKeyFrameUs >= 2_000_000;
          const vf = new VideoFrame(freezeBitmap ?? canvas, {
            timestamp: outputTimeUs,
            duration: freezeStepUs,
          });
          videoEncoder.encode(vf, { keyFrame: isKey });
          vf.close();
          if (isKey) lastKeyFrameUs = outputTimeUs;
          outputTimeUs += freezeStepUs;
          outFrameIndex++;

          while (videoEncoder.encodeQueueSize > 8) {
            await new Promise((r) => window.setTimeout(r, 4));
          }

          if (i === 0 || i % 10 === 0 || i === freezeFrames - 1) {
            onProgress?.({
              phase: "encoding",
              percent: Math.min(
                96,
                8 + Math.round((outFrameIndex / estTotalFrames) * 88),
              ),
              currentFrame: outFrameIndex,
              totalFrames: estTotalFrames,
              detail: `${resLabel} freeze ${freezeCounter}/${totalFreezes} (${kf.label || "CP"})...`,
            });
          }
        }
      } finally {
        freezeBitmap?.close();
      }
    };

    try {
      for await (const sample of sink.samples()) {
        try {
          if (signal?.aborted) {
            throw new DOMException("Export canceled", "AbortError");
          }
          if (encoderError) throw encoderError;

          const sampleTs = Math.max(0, sample.timestamp);
          const sampleDurSec =
            sample.duration > 0 && Number.isFinite(sample.duration)
              ? sample.duration
              : 1 / freezeFps;
          const sampleDurUs = Math.max(1000, Math.round(sampleDurSec * 1_000_000));

          // Trigger any checkpoint freeze(s) reached by this decoded frame
          while (
            nextKfIdx < sortedKfs.length &&
            sampleTs + sampleDurSec * 0.5 >= sortedKfs[nextKfIdx].time
          ) {
            const kf = sortedKfs[nextKfIdx++];
            sample.draw(ctx, 0, 0, width, height);
            hasDrawnFrame = true;
            await emitFreezeFromCurrentCanvas(kf);
          }

          // Encode clean normal playback frame
          sample.draw(ctx, 0, 0, width, height);
          hasDrawnFrame = true;
          const isKey =
            outFrameIndex === 0 || outputTimeUs - lastKeyFrameUs >= 2_000_000;
          const vf = new VideoFrame(canvas, {
            timestamp: outputTimeUs,
            duration: sampleDurUs,
          });
          videoEncoder.encode(vf, { keyFrame: isKey });
          vf.close();
          if (isKey) lastKeyFrameUs = outputTimeUs;
          outputTimeUs += sampleDurUs;
          outFrameIndex++;

          while (videoEncoder.encodeQueueSize > 8) {
            await new Promise((r) => window.setTimeout(r, 4));
          }

          if (outFrameIndex % 8 === 0) {
            onProgress?.({
              phase: "encoding",
              percent: Math.min(
                96,
                8 + Math.round((outFrameIndex / estTotalFrames) * 88),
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

      // Flush any freeze placed right at the very end of the clip
      if (hasDrawnFrame) {
        while (nextKfIdx < sortedKfs.length) {
          await emitFreezeFromCurrentCanvas(sortedKfs[nextKfIdx++]);
        }
      }

      if (outFrameIndex === 0) {
        throw new Error("SEQUENTIAL_UNAVAILABLE");
      }

      onProgress?.({
        phase: "finalizing",
        percent: 98,
        currentFrame: outFrameIndex,
        totalFrames: outFrameIndex,
        detail: `Finalizing ${resLabel} MP4...`,
      });

      await videoEncoder.flush();
      videoEncoder.close();
      if (encoderError) throw encoderError;

      muxer.finalize();
      const blob = new Blob([target.buffer], { type: "video/mp4" });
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
        hasAudio: Boolean(splicedAudio),
        renderTimeSec: (performance.now() - startedAtMs) / 1000,
        engine: "hardware-sequential",
        didFallbackTo1080p,
      };
    } catch (err) {
      try {
        if (videoEncoder.state !== "closed") videoEncoder.close();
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
 * Upgraded with 4K Level 5.2/5.1 encoder probing and ImageBitmap freeze caching.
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
    signal,
    onProgress,
  } = options;

  const video = await loadOffscreenVideo(videoUrl);
  const srcW = video.videoWidth;
  const srcH = video.videoHeight;
  const duration = video.duration;

  if (!srcW || !srcH || !Number.isFinite(duration) || duration <= 0) {
    throw new Error("Source video dimensions or duration could not be read.");
  }

  const { config: videoConfig, width, height, didFallbackTo1080p } =
    await resolveAvcEncoderConfig(srcW, srcH, maxDimension, fps);
  const resLabel = formatResolutionTag(width, height);

  const slices = buildTimelineSlices(duration, keyframes, fps);
  const totalFrames = slices.reduce((sum, s) => sum + s.frameCount, 0);
  if (totalFrames <= 0) {
    throw new Error("Video timeline has zero encodable frames.");
  }

  if (signal?.aborted) throw new DOMException("Export canceled", "AbortError");

  let splicedAudio: Awaited<ReturnType<typeof decodeAndSpliceAudio>> = null;
  if (includeAudio && sourceFile) {
    onProgress?.({
      phase: "audio",
      percent: 6,
      currentFrame: 0,
      totalFrames,
      detail: "Preparing audio with silent freeze splices...",
    });
    splicedAudio = await decodeAndSpliceAudio(sourceFile, slices, fps);
  }

  if (signal?.aborted) throw new DOMException("Export canceled", "AbortError");

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    fastStart: "in-memory",
    firstTimestampBehavior: "offset",
    video: {
      codec: "avc",
      width,
      height,
      frameRate: fps,
    },
    ...(splicedAudio
      ? {
          audio: {
            codec: "aac",
            numberOfChannels: splicedAudio.numberOfChannels,
            sampleRate: splicedAudio.sampleRate,
          },
        }
      : {}),
  });

  let encoderError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });
  videoEncoder.configure(videoConfig);

  if (splicedAudio) {
    await encodeSplicedAudioToMuxer(splicedAudio, muxer, signal, (err) => {
      encoderError = err;
    });
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) {
    videoEncoder.close();
    throw new Error("Could not acquire 2D canvas context for export.");
  }

  const frameDurationUs = Math.round(1_000_000 / fps);
  let outFrameIndex = 0;
  let freezeCounter = 0;
  const totalFreezes = slices.filter((s) => s.kind === "freeze").length;

  try {
    for (const slice of slices) {
      if (signal?.aborted) {
        throw new DOMException("Export canceled", "AbortError");
      }
      if (encoderError) throw encoderError;

      if (slice.kind === "freeze" && slice.keyframe) {
        freezeCounter++;
        await seekVideo(video, slice.startSec);
        ctx.drawImage(video, 0, 0, width, height);
        renderKeyframeOverlay(ctx, slice.keyframe, width, height, {
          showHudOverlay,
          courseName,
          showHandles: false,
        });

        const freezeBitmap =
          typeof createImageBitmap === "function"
            ? await createImageBitmap(canvas)
            : null;

        try {
          for (let i = 0; i < slice.frameCount; i++) {
            if (signal?.aborted) {
              throw new DOMException("Export canceled", "AbortError");
            }
            if (encoderError) throw encoderError;

            const frame = new VideoFrame(freezeBitmap ?? canvas, {
              timestamp: outFrameIndex * frameDurationUs,
              duration: frameDurationUs,
            });
            videoEncoder.encode(frame, {
              keyFrame: i === 0 || outFrameIndex % (fps * 2) === 0,
            });
            frame.close();
            outFrameIndex++;

            while (videoEncoder.encodeQueueSize > 8) {
              await new Promise((r) => window.setTimeout(r, 4));
            }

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
          freezeBitmap?.close();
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

          const frame = new VideoFrame(canvas, {
            timestamp: outFrameIndex * frameDurationUs,
            duration: frameDurationUs,
          });
          videoEncoder.encode(frame, {
            keyFrame: outFrameIndex % (fps * 2) === 0,
          });
          frame.close();
          outFrameIndex++;

          while (videoEncoder.encodeQueueSize > 8) {
            await new Promise((r) => window.setTimeout(r, 4));
          }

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

    await videoEncoder.flush();
    videoEncoder.close();
    if (encoderError) throw encoderError;

    muxer.finalize();
    const blob = new Blob([target.buffer], { type: "video/mp4" });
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
      hasAudio: Boolean(splicedAudio),
      renderTimeSec: (performance.now() - startedAtMs) / 1000,
      engine: "seek-fallback",
      didFallbackTo1080p,
    };
  } catch (err) {
    try {
      if (videoEncoder.state !== "closed") videoEncoder.close();
    } catch {
      // Ignore cleanup errors
    }
    throw err;
  } finally {
    video.src = "";
    video.load();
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

/**
 * Exports a single annotated keyframe as a crisp PNG Blob.
 */
export async function exportSingleKeyframePng(options: {
  videoUrl: string;
  keyframe: AnnotatorKeyframe;
  showHudOverlay: boolean;
  courseName: string;
}): Promise<{ blob: Blob; filename: string }> {
  const video = await loadOffscreenVideo(options.videoUrl);
  try {
    await seekVideo(video, options.keyframe.time);
    const w = video.videoWidth;
    const h = video.videoHeight;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable.");

    ctx.drawImage(video, 0, 0, w, h);
    renderKeyframeOverlay(ctx, options.keyframe, w, h, {
      showHudOverlay: options.showHudOverlay,
      courseName: options.courseName,
      showHandles: false,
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
    video.src = "";
    video.load();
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
    const srcW = video.videoWidth;
    const srcH = video.videoHeight;
    const isPortrait = srcH > srcW;
    const cols =
      sorted.length === 1
        ? 1
        : isPortrait
          ? Math.min(3, sorted.length)
          : Math.min(2, sorted.length);
    const rows = Math.ceil(sorted.length / cols);

    const tileMaxW = isPortrait ? 540 : 960;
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
    sctx.font = "900 28px system-ui, -apple-system, sans-serif";
    sctx.textBaseline = "middle";
    sctx.textAlign = "left";
    sctx.fillText(`${title} — CHECKPOINT GUIDE`, pad, headerH / 2 + 2);

    sctx.fillStyle = "rgba(255,255,255,0.55)";
    sctx.font = "700 14px ui-monospace, SFMono-Regular, monospace";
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

    for (let i = 0; i < sorted.length; i++) {
      const kf = sorted[i];
      await seekVideo(video, kf.time);
      tctx.clearRect(0, 0, tileW, tileH);
      tctx.drawImage(video, 0, 0, tileW, tileH);
      renderKeyframeOverlay(tctx, kf, tileW, tileH, {
        showHudOverlay: options.showHudOverlay,
        courseName: "",
        showHandles: false,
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
    video.src = "";
    video.load();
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
