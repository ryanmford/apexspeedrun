// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveSafeStillPngDimensions } from "../annotator-export";
import {
  computeReservedFastStartBounds,
  createStreamingMp4Muxer,
} from "../mp4-stream-sink";
import {
  computeCompareCellRects,
  computeCompareCssVideoPlacement,
  computeCoverDrawPlacement,
} from "../video-lab-export";
import {
  acquireVideoExportWakeLock,
  detectEmbeddedInAppBrowser,
  hibernateHtmlVideoDecoders,
  isMobilePhoneVideoDevice,
  resolveStopwatchEffectiveExportTrim,
} from "../video-lab-shared";

describe("SPEED-160 Mobile Video Lab Viability & Export Hardening", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("1. Embedded In-App Browser Detection (detectEmbeddedInAppBrowser)", () => {
    it("flags Instagram, Facebook, TikTok, X, Android wv, and raw iOS WKWebView", () => {
      expect(
        detectEmbeddedInAppBrowser(
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22C152 Instagram 361.0.0.29.90",
        ),
      ).toEqual({ isInApp: true, hostName: "Instagram" });

      expect(
        detectEmbeddedInAppBrowser(
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 [FBAN/FBIOS;FBAV/488.0.0.0.0]",
        ),
      ).toEqual({ isInApp: true, hostName: "Facebook" });

      expect(
        detectEmbeddedInAppBrowser(
          "Mozilla/5.0 (Linux; Android 15; Pixel 9 Build/AP3A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36",
        ),
      ).toEqual({ isInApp: true, hostName: "In-App Browser" });

      expect(
        detectEmbeddedInAppBrowser(
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
        ),
      ).toEqual({ isInApp: true, hostName: "In-App Browser" });
    });

    it("does not false-positive on real Mobile Safari, iOS Chrome (CriOS), or Desktop Chrome", () => {
      expect(
        detectEmbeddedInAppBrowser(
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
        ),
      ).toEqual({ isInApp: false, hostName: null });

      expect(
        detectEmbeddedInAppBrowser(
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.134 Mobile/15E148 Safari/604.1",
        ),
      ).toEqual({ isInApp: false, hostName: null });

      expect(
        detectEmbeddedInAppBrowser(
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        ),
      ).toEqual({ isInApp: false, hostName: null });
    });
  });

  describe("2. Mobile Phone vs Tablet/Desktop Compare 2-Up Gate (isMobilePhoneVideoDevice)", () => {
    it("identifies iPhones and Android Mobile handsets as phones while excluding iPads and desktops", () => {
      expect(
        isMobilePhoneVideoDevice(
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Version/18.2 Mobile/15E148 Safari/604.1",
          393,
        ),
      ).toBe(true);

      expect(
        isMobilePhoneVideoDevice(
          "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36",
          412,
        ),
      ).toBe(true);

      expect(
        isMobilePhoneVideoDevice(
          "Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Version/18.2 Mobile/15E148 Safari/604.1",
          1024,
        ),
      ).toBe(false);

      expect(
        isMobilePhoneVideoDevice(
          "Mozilla/5.0 (Linux; Android 14; Pixel Tablet) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
          1280,
        ),
      ).toBe(false);

      expect(
        isMobilePhoneVideoDevice(
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
          1440,
        ),
      ).toBe(false);
    });
  });

  describe("3. Stopwatch Auto-Trim Run Export Window (resolveStopwatchEffectiveExportTrim)", () => {
    it("auto-bounds long camera-roll clips to [startSec - 1.5s, stopSec + 1.5s] when no custom trim handles are set", () => {
      const res = resolveStopwatchEffectiveExportTrim({
        durationSec: 48,
        startSec: 18.2,
        stopSec: 26.7,
        trimInSec: 0,
        trimOutSec: null,
        autoTrimRun: true,
      });
      expect(res).toEqual({
        startSec: 16.7,
        endSec: 28.2,
        isTrimmed: true,
        mode: "auto-run",
      });
    });

    it("always respects explicit user Trim In / Trim Out handles over auto-trim", () => {
      const res = resolveStopwatchEffectiveExportTrim({
        durationSec: 48,
        startSec: 18.2,
        stopSec: 26.7,
        trimInSec: 14,
        trimOutSec: 32,
        autoTrimRun: true,
      });
      expect(res).toEqual({
        startSec: 14,
        endSec: 32,
        isTrimmed: true,
        mode: "custom",
      });
    });

    it("exports full clip when autoTrimRun is toggled off or clip is already tightly cut", () => {
      expect(
        resolveStopwatchEffectiveExportTrim({
          durationSec: 48,
          startSec: 18.2,
          stopSec: 26.7,
          trimInSec: 0,
          trimOutSec: null,
          autoTrimRun: false,
        }),
      ).toEqual({
        startSec: 0,
        endSec: 48,
        isTrimmed: false,
        mode: "full",
      });

      expect(
        resolveStopwatchEffectiveExportTrim({
          durationSec: 11,
          startSec: 1.0,
          stopSec: 9.0,
          trimInSec: 0,
          trimOutSec: null,
          autoTrimRun: true,
        }),
      ).toEqual({
        startSec: 0,
        endSec: 11,
        isTrimmed: false,
        mode: "full",
      });
    });
  });

  describe("4. Stage <video> Decoder Hibernation & Screen Wake Lock", () => {
    it("detaches <video> src on hibernate and restores src, playbackRate, muted, and currentTime", async () => {
      const video = document.createElement("video");
      document.body.appendChild(video);
      video.src = "blob:https://apexspeedrun.com/test-run-1";
      Object.defineProperty(video, "currentTime", {
        value: 4.25,
        writable: true,
        configurable: true,
      });
      video.playbackRate = 0.5;
      video.muted = false;

      const pauseSpy = vi.spyOn(video, "pause").mockImplementation(() => {});
      const loadSpy = vi.spyOn(video, "load").mockImplementation(() => {
        // Simulate browser firing loadedmetadata + seeked on restore
        if (video.getAttribute("src")) {
          queueMicrotask(() => {
            video.dispatchEvent(new Event("loadedmetadata"));
            video.dispatchEvent(new Event("seeked"));
          });
        }
      });

      const handle = hibernateHtmlVideoDecoders([video, null]);
      expect(handle.hibernatedCount).toBe(1);
      expect(pauseSpy).toHaveBeenCalledTimes(1);
      expect(video.getAttribute("src")).toBeNull();

      await handle.restore();
      expect(loadSpy).toHaveBeenCalledTimes(2);
      expect(video.src).toContain("blob:https://apexspeedrun.com/test-run-1");
      expect(video.playbackRate).toBe(0.5);
      expect(video.muted).toBe(false);
      expect(video.currentTime).toBeCloseTo(4.25, 2);

      video.remove();
    });

    it("acquires and cleanly releases Screen Wake Lock without throwing when unsupported", async () => {
      const releaseFn = vi.fn().mockResolvedValue(undefined);
      const requestFn = vi.fn().mockResolvedValue({
        released: false,
        release: releaseFn,
      });
      const origWakeLock = (navigator as Navigator & { wakeLock?: unknown }).wakeLock;
      Object.defineProperty(navigator, "wakeLock", {
        value: { request: requestFn },
        configurable: true,
      });

      try {
        const release = await acquireVideoExportWakeLock();
        expect(requestFn).toHaveBeenCalledWith("screen");
        await release();
        await release(); // Idempotent second call
        expect(releaseFn).toHaveBeenCalledTimes(1);
      } finally {
        Object.defineProperty(navigator, "wakeLock", {
          value: origWakeLock,
          configurable: true,
        });
      }
    });
  });

  describe("5. OPFS Disk-Streaming & Reserved-Header FastStart MP4 Muxer (mp4-stream-sink)", () => {
    it("reserves both expectedVideoChunks and expectedAudioChunks when audio is enabled", () => {
      const videoOnly = computeReservedFastStartBounds(600, 10, false);
      expect(videoOnly.expectedVideoChunks).toBeGreaterThanOrEqual(1756);
      expect(videoOnly.expectedAudioChunks).toBeUndefined();

      const withAudio = computeReservedFastStartBounds(600, 10, true);
      expect(withAudio.expectedVideoChunks).toBeGreaterThanOrEqual(1756);
      expect(withAudio.expectedAudioChunks).toBeGreaterThanOrEqual(1712);
    });

    it("finalizes valid fastStart MP4 headers in both reserved-memory and mock OPFS stream modes", async () => {
      class StubEncodedChunk {
        type: "key" | "delta";
        timestamp: number;
        duration: number;
        byteLength: number;
        private data: Uint8Array;
        constructor(init: {
          type: "key" | "delta";
          timestamp: number;
          duration: number;
          data: Uint8Array;
        }) {
          this.type = init.type;
          this.timestamp = init.timestamp;
          this.duration = init.duration;
          this.data = init.data;
          this.byteLength = init.data.byteLength;
        }
        copyTo(dest: BufferSource) {
          const out =
            dest instanceof ArrayBuffer
              ? new Uint8Array(dest)
              : new Uint8Array(dest.buffer, dest.byteOffset, dest.byteLength);
          out.set(this.data);
        }
      }

      const prevVideoChunkCtor = (globalThis as { EncodedVideoChunk?: unknown })
        .EncodedVideoChunk;
      const prevAudioChunkCtor = (globalThis as { EncodedAudioChunk?: unknown })
        .EncodedAudioChunk;
      (globalThis as { EncodedVideoChunk?: unknown }).EncodedVideoChunk =
        StubEncodedChunk;
      (globalThis as { EncodedAudioChunk?: unknown }).EncodedAudioChunk =
        StubEncodedChunk;

      const sampleVideoPayload = new Uint8Array([0, 0, 0, 4, 0x65, 0x88, 0x84, 0x21]);
      const fakeVideoChunk = new StubEncodedChunk({
        type: "key",
        timestamp: 0,
        duration: 16_666,
        data: sampleVideoPayload,
      }) as unknown as EncodedVideoChunk;
      const fakeVideoMeta: EncodedVideoChunkMetadata = {
        decoderConfig: {
          codec: "avc1.42001f",
          codedWidth: 1080,
          codedHeight: 1920,
          colorSpace: {
            primaries: "bt709",
            transfer: "bt709",
            matrix: "bt709",
            fullRange: false,
          },
          description: new Uint8Array([
            0x01, 0x42, 0x00, 0x1f, 0xff, 0xe1, 0x00, 0x04, 0x67, 0x42, 0x00,
            0x1f, 0x01, 0x00, 0x02, 0x68, 0xce,
          ]),
        },
      };
      const sampleAudioPayload = new Uint8Array([0x21, 0x10, 0x04, 0x60]);
      const fakeAudioChunk = new StubEncodedChunk({
        type: "key",
        timestamp: 0,
        duration: 21_333,
        data: sampleAudioPayload,
      }) as unknown as EncodedAudioChunk;
      const fakeAudioMeta: EncodedAudioChunkMetadata = {
        decoderConfig: {
          codec: "mp4a.40.2",
          numberOfChannels: 2,
          sampleRate: 48_000,
          description: new Uint8Array([0x11, 0x90]),
        },
      };

      // 1) Fallback reserved-memory mode (no navigator.storage.getDirectory in jsdom)
      const memSession = await createStreamingMp4Muxer({
        width: 1080,
        height: 1920,
        frameRate: 60,
        estimatedVideoFrames: 120,
        estimatedDurationSec: 2,
        audio: { numberOfChannels: 2, sampleRate: 48_000 },
      });
      expect(memSession.mode).toBe("reserved-memory");
      memSession.addVideoChunk(fakeVideoChunk, fakeVideoMeta);
      memSession.addAudioChunk(fakeAudioChunk, fakeAudioMeta);
      const memBlob = await memSession.finalizeToBlob();
      expect(memBlob.type).toBe("video/mp4");
      const memBytes = new Uint8Array(await memBlob.arrayBuffer());
      const memHeaderAscii = String.fromCharCode(...memBytes.slice(4, 8));
      expect(memHeaderAscii).toBe("ftyp");

      // 2) Mock OPFS FileSystemWritableFileStream mode verifying sparse positional writes
      let diskBuf = new Uint8Array(0);
      const mockWritable = {
        write: vi.fn(
          async (chunk: {
            type: "write";
            data: Uint8Array;
            position: number;
          }) => {
            const end = chunk.position + chunk.data.byteLength;
            if (end > diskBuf.byteLength) {
              const grown = new Uint8Array(end);
              grown.set(diskBuf);
              diskBuf = grown;
            }
            diskBuf.set(chunk.data, chunk.position);
          },
        ),
        close: vi.fn(async () => {}),
        abort: vi.fn(async () => {}),
      };
      const mockFileHandle = {
        createWritable: vi.fn(async () => mockWritable),
        getFile: vi.fn(
          async () => new File([diskBuf], "opfs-test.mp4", { type: "video/mp4" }),
        ),
      };
      const mockCacheDir = {
        keys: async function* () {},
        removeEntry: vi.fn(async () => {}),
        getFileHandle: vi.fn(async () => mockFileHandle),
      };
      const origStorage = navigator.storage;
      Object.defineProperty(navigator, "storage", {
        value: {
          getDirectory: vi.fn(async () => ({
            getDirectoryHandle: vi.fn(async () => mockCacheDir),
          })),
        },
        configurable: true,
      });

      try {
        const opfsSession = await createStreamingMp4Muxer({
          width: 1080,
          height: 1920,
          frameRate: 60,
          estimatedVideoFrames: 120,
          estimatedDurationSec: 2,
          audio: null,
        });
        expect(opfsSession.mode).toBe("opfs-stream");
        opfsSession.addVideoChunk(fakeVideoChunk, fakeVideoMeta);
        const opfsBlob = await opfsSession.finalizeToBlob();
        expect(mockWritable.write).toHaveBeenCalled();
        expect(mockWritable.close).toHaveBeenCalledTimes(1);
        const opfsBytes = new Uint8Array(await opfsBlob.arrayBuffer());
        expect(String.fromCharCode(...opfsBytes.slice(4, 8))).toBe("ftyp");
      } finally {
        Object.defineProperty(navigator, "storage", {
          value: origStorage,
          configurable: true,
        });
        (globalThis as { EncodedVideoChunk?: unknown }).EncodedVideoChunk =
          prevVideoChunkCtor;
        (globalThis as { EncodedAudioChunk?: unknown }).EncodedAudioChunk =
          prevAudioChunkCtor;
      }
    });
  });

  describe("6. Direct Hardware <video> Compare Stage Parity & Mobile PNG Still Caps", () => {
    it("matches CSS percentage cell video placement 1:1 with canvas computeCoverDrawPlacement", () => {
      const cells = computeCompareCellRects(1080, 1920, 2, "2-side", 4);
      const rightCell = cells[1];
      const canvasPlacement = computeCoverDrawPlacement(
        1920,
        1080,
        rightCell,
        -0.35,
        0.2,
        1.3,
      );
      const cssPlacement = computeCompareCssVideoPlacement(
        1920,
        1080,
        rightCell,
        -0.35,
        0.2,
        1.3,
      );

      expect((cssPlacement.leftPct / 100) * rightCell.width).toBeCloseTo(
        canvasPlacement.dx - rightCell.x,
        4,
      );
      expect((cssPlacement.topPct / 100) * rightCell.height).toBeCloseTo(
        canvasPlacement.dy - rightCell.y,
        4,
      );
      expect((cssPlacement.widthPct / 100) * rightCell.width).toBeCloseTo(
        canvasPlacement.drawW,
        4,
      );
      expect((cssPlacement.heightPct / 100) * rightCell.height).toBeCloseTo(
        canvasPlacement.drawH,
        4,
      );
    });

    it("caps mobile PNG still exports at 1920px max edge while keeping 3840px on desktop", () => {
      expect(resolveSafeStillPngDimensions(3840, 2160, true)).toEqual({
        width: 1920,
        height: 1080,
      });
      expect(resolveSafeStillPngDimensions(2160, 3840, true)).toEqual({
        width: 1080,
        height: 1920,
      });
      expect(resolveSafeStillPngDimensions(3840, 2160, false)).toEqual({
        width: 3840,
        height: 2160,
      });
    });

    it("eliminates live 60fps ctx.drawImage(vEl) from ASRCompareTool preview stage", () => {
      const compareSrc = readFileSync(
        resolve(process.cwd(), "src/components/views/video-lab/ASRCompareTool.tsx"),
        "utf8",
      );
      expect(compareSrc).not.toContain("ctx.drawImage(vEl");
      expect(compareSrc).not.toContain("cacheCtx.drawImage");
      expect(compareSrc).toContain("computeCompareCssVideoPlacement");
      expect(compareSrc).toContain("hibernateHtmlVideoDecoders");
      expect(compareSrc).toContain("acquireVideoExportWakeLock");
    });
  });
});
