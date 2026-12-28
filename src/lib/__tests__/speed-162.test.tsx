// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveAvcEncoderConfig } from "../annotator-export";
import { resamplePcmChannelLinear } from "../video-lab-export";
import { createStreamingMp4Muxer } from "../mp4-stream-sink";
import {
  hibernateHtmlVideoDecoders,
  isVideoHibernationRestoring,
} from "../video-lab-shared";
import { ASRDecimalInput } from "../../components/views/annotator/ASRDecimalInput";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe("SPEED-162 Video Lab & Annotator Post-Ship Hardening", () => {
  const originalVideoEncoder = globalThis.VideoEncoder;
  let hostEl: HTMLDivElement | null = null;
  let root: Root | null = null;

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root!.unmount();
      });
      root = null;
    }
    if (hostEl) {
      hostEl.remove();
      hostEl = null;
    }
    globalThis.VideoEncoder = originalVideoEncoder;
    vi.restoreAllMocks();
  });

  it("negotiates macroblock-safe 4K -> 1080p (including 1:1 2160x2160 -> 1080x1080) -> 720p Level 3.1 fallbacks and never pairs avc1.42001f with >720p dimensions", async () => {
    // Case 1: 4K rejected by hardware VideoEncoder, 1080p accepted -> falls back cleanly with didFallbackTo1080p = true
    globalThis.VideoEncoder = {
      isConfigSupported: vi.fn(async (cfg: VideoEncoderConfig) => ({
        supported: cfg.width * cfg.height <= 1920 * 1080,
      })),
    } as unknown as typeof VideoEncoder;

    const landscapeFallback = await resolveAvcEncoderConfig(
      3840,
      2160,
      3840,
      60,
      "master",
    );
    expect(landscapeFallback.width).toBe(1920);
    expect(landscapeFallback.height).toBe(1080);
    expect(landscapeFallback.didFallbackTo1080p).toBe(true);
    expect(landscapeFallback.config.width).toBe(1920);
    expect(landscapeFallback.config.height).toBe(1080);

    // Square 1:1 4K (2160x2160) must downscale inside Level 4.0/4.2 macroblock budget (1080x1080 <= 2,073,600 px, NOT 1920x1920)
    const squareFallback = await resolveAvcEncoderConfig(
      2160,
      2160,
      3840,
      60,
      "master",
    );
    expect(squareFallback.width).toBeLessThanOrEqual(1440);
    expect(squareFallback.width * squareFallback.height).toBeLessThanOrEqual(
      1920 * 1080,
    );
    expect(squareFallback.width).toBe(squareFallback.height);
    expect(squareFallback.didFallbackTo1080p).toBe(true);

    // Case 2: All isConfigSupported probes fail -> last-resort Baseline L3.1 (avc1.42001f) MUST clamp dimensions within 720p budget (<= 1280*720)
    globalThis.VideoEncoder = {
      isConfigSupported: vi.fn(async () => ({ supported: false })),
    } as unknown as typeof VideoEncoder;

    const emergencyL31 = await resolveAvcEncoderConfig(
      3840,
      2160,
      3840,
      60,
      "standard",
    );
    expect(emergencyL31.config.codec).toBe("avc1.42001f");
    expect(emergencyL31.width).toBe(1280);
    expect(emergencyL31.height).toBe(720);
    expect(emergencyL31.width * emergencyL31.height).toBeLessThanOrEqual(
      1280 * 720,
    );
    expect(emergencyL31.didFallbackTo1080p).toBe(true);
  });

  it("resamples mismatched PCM audio sample rates (44.1 kHz <-> 48 kHz) accurately with linear interpolation", () => {
    const durationSec = 0.25;
    const srcRate = 44_100;
    const dstRate = 48_000;
    const freqHz = 440;
    const srcLen = Math.round(durationSec * srcRate);
    const src = new Float32Array(srcLen);
    for (let i = 0; i < srcLen; i++) {
      src[i] = Math.sin((2 * Math.PI * freqHz * i) / srcRate) * 0.8;
    }

    const resampled = resamplePcmChannelLinear(src, srcRate, dstRate);
    expect(resampled.length).toBe(Math.round((srcLen * dstRate) / srcRate));

    // Verify phase & amplitude match continuous 440 Hz sine wave at 48 kHz within < 0.005 error
    for (let j = 10; j < resampled.length - 10; j += 97) {
      const expected = Math.sin((2 * Math.PI * freqHz * j) / dstRate) * 0.8;
      expect(Math.abs(resampled[j] - expected)).toBeLessThan(0.005);
    }

    // Identity rate returns original buffer without extra copy
    expect(resamplePcmChannelLinear(src, 48_000, 48_000)).toBe(src);
  });

  it("exposes waitForDrain() backpressure on StreamingMp4MuxerSession and tags video elements during hibernateHtmlVideoDecoders restore", async () => {
    const muxer = await createStreamingMp4Muxer({
      width: 1280,
      height: 720,
      frameRate: 30,
      estimatedVideoFrames: 30,
      estimatedDurationSec: 1,
      audio: null,
    });
    expect(typeof muxer.waitForDrain).toBe("function");
    await expect(muxer.waitForDrain()).resolves.toBeUndefined();
    await muxer.abortCleanup();

    hostEl = document.createElement("div");
    document.body.appendChild(hostEl);
    const video = document.createElement("video");
    hostEl.appendChild(video);
    video.src = "blob:https://apexspeedrun.com/test-clip";
    Object.defineProperty(video, "currentTime", {
      value: 4.25,
      writable: true,
      configurable: true,
    });
    video.load = vi.fn();

    expect(isVideoHibernationRestoring(video)).toBe(false);
    const hibernated = hibernateHtmlVideoDecoders([video]);
    expect(isVideoHibernationRestoring(video)).toBe(true);
    expect(video.getAttribute("src")).toBeNull();

    const restorePromise = hibernated.restore();
    // During restore's loadedmetadata phase, isVideoHibernationRestoring(video) remains true so stage handlers don't reset verticalSafeHud or currentTime
    expect(isVideoHibernationRestoring(video)).toBe(true);
    video.dispatchEvent(new Event("loadedmetadata"));
    expect(video.currentTime).toBeCloseTo(4.25, 2);
    video.dispatchEvent(new Event("seeked"));
    await restorePromise;
    expect(isVideoHibernationRestoring(video)).toBe(false);
  });

  it("auto-focuses ASRDecimalInput when requested and cancels draft edits cleanly on Escape without synchronous blur-commit", async () => {
    const onChange = vi.fn();
    const onBeforeCommit = vi.fn();

    hostEl = document.createElement("div");
    document.body.appendChild(hostEl);
    root = createRoot(hostEl);

    await act(async () => {
      root!.render(
        <ASRDecimalInput
          autoFocus
          ariaLabel="Checkpoint time in seconds"
          value={3.5}
          min={0}
          max={20}
          onBeforeCommit={onBeforeCommit}
          onChange={onChange}
        />,
      );
    });

    const input = hostEl.querySelector("input")!;
    expect(input).toBeTruthy();
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("3.50");

    // User types a new draft value "9.75", then presses Escape to cancel
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      )?.set;
      setter?.call(input, "9.75");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(input.value).toBe("9.75");

    await act(async () => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    // Escape calls blur() synchronously, which MUST NOT commit "9.75"
    expect(onChange).not.toHaveBeenCalled();
    expect(onBeforeCommit).not.toHaveBeenCalled();
    expect(input.value).toBe("3.50");

    // Focusing again, typing "6.25", and pressing Enter MUST commit "6.25"
    await act(async () => {
      input.focus();
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      )?.set;
      setter?.call(input, "6.25");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(onBeforeCommit).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(6.25);
  });
});
