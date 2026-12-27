import { describe, expect, it, vi } from "vitest";
import {
  MAX_LOCAL_VIDEO_FILE_BYTES,
  createCoalescedSeekController,
  getSafeVideoEncoderQueueLimit,
  subscribeVideoFrames,
  validateLocalVideoFile,
} from "../video-lab-shared";
import { parseMp4MoovMetadata } from "../video-metadata";
import { shouldDeferMasterDataOnVideoLabRoute } from "../../hooks/useASRData";

function makeBox(type: string, body: Uint8Array): Uint8Array {
  const total = 8 + body.byteLength;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, total, false);
  for (let i = 0; i < 4; i++) {
    out[4 + i] = type.charCodeAt(i);
  }
  out.set(body, 8);
  return out;
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const len = chunks.reduce((acc, c) => acc + c.byteLength, 0);
  const out = new Uint8Array(len);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

function buildSyntheticVideoMoov(opts: {
  codedWidth: number;
  codedHeight: number;
  rotate90: boolean;
  timescale: number;
  durationTicks: number;
  sampleCount: number;
}): ArrayBufferLike {
  // tkhd version 0: 84 bytes body (ISO/IEC 14496-12 Section 8.3.2.2)
  const tkhdBody = new Uint8Array(84);
  const tkhdView = new DataView(tkhdBody.buffer);
  tkhdView.setUint8(0, 0); // version 0
  tkhdView.setInt16(36, 0x0100, false); // volume = 1.0 (8.8 fixed-point at bytes 36..37)
  // Matrix starts at byte 40 (9 x int32 = 36 bytes -> bytes 40..75)
  if (opts.rotate90) {
    // 90 deg clockwise QuickTime rotation matrix: [0, 1<<16, 0, -(1<<16), 0, 0, H<<16, 0, 1<<30]
    tkhdView.setInt32(40, 0, false); // a
    tkhdView.setInt32(44, 0x00010000, false); // b = 1.0 (16.16)
    tkhdView.setInt32(52, -0x00010000, false); // c = -1.0 (16.16)
    tkhdView.setInt32(56, 0, false); // d
    tkhdView.setInt32(64, Math.round(opts.codedHeight * 65536), false); // tx
  } else {
    // Identity matrix: [1<<16, 0, 0, 0, 1<<16, 0, 0, 0, 1<<30]
    tkhdView.setInt32(40, 0x00010000, false); // a = 1.0
    tkhdView.setInt32(56, 0x00010000, false); // d = 1.0
  }
  tkhdView.setInt32(72, 0x40000000, false); // w = 1.0 (2.30)
  // Width & Height in 16.16 fixed point at bytes 76 and 80
  tkhdView.setUint32(76, Math.round(opts.codedWidth * 65536), false);
  tkhdView.setUint32(80, Math.round(opts.codedHeight * 65536), false);
  const tkhd = makeBox("tkhd", tkhdBody);

  // mdhd version 0: 24 bytes body
  const mdhdBody = new Uint8Array(24);
  const mdhdView = new DataView(mdhdBody.buffer);
  mdhdView.setUint8(0, 0);
  mdhdView.setUint32(12, opts.timescale, false);
  mdhdView.setUint32(16, opts.durationTicks, false);
  const mdhd = makeBox("mdhd", mdhdBody);

  // hdlr: 24 bytes body, handler_type 'vide' at byte 8
  const hdlrBody = new Uint8Array(24);
  hdlrBody[8] = "v".charCodeAt(0);
  hdlrBody[9] = "i".charCodeAt(0);
  hdlrBody[10] = "d".charCodeAt(0);
  hdlrBody[11] = "e".charCodeAt(0);
  const hdlr = makeBox("hdlr", hdlrBody);

  // stsz: 12 bytes body (version/flags + sample_size + sample_count)
  const stszBody = new Uint8Array(12);
  const stszView = new DataView(stszBody.buffer);
  stszView.setUint32(4, 1024, false);
  stszView.setUint32(8, opts.sampleCount, false);
  const stsz = makeBox("stsz", stszBody);

  const stbl = makeBox("stbl", stsz);
  const minf = makeBox("minf", stbl);
  const mdia = makeBox("mdia", concatBytes(mdhd, hdlr, minf));
  const trak = makeBox("trak", concatBytes(tkhd, mdia));
  const moov = makeBox("moov", trak);
  return moov.buffer;
}

describe("SPEED-159: Mobile Video OOM Prevention, Fast Scrubbing & Security Guards", () => {
  describe("validateLocalVideoFile", () => {
    it("rejects null, 0-byte, and >4GB files", () => {
      expect(validateLocalVideoFile(null).valid).toBe(false);
      const emptyFile = new File([], "empty.mp4", { type: "video/mp4" });
      expect(validateLocalVideoFile(emptyFile)).toEqual({
        valid: false,
        reason: "Selected video file is empty (0 bytes).",
      });

      const oversizedFake = {
        size: MAX_LOCAL_VIDEO_FILE_BYTES + 1,
        type: "video/quicktime",
        name: "huge.mov",
      } as unknown as File;
      const res = validateLocalVideoFile(oversizedFake);
      expect(res.valid).toBe(false);
    });

    it("rejects explicit non-video MIME types and unsupported extensions", () => {
      const pngFile = new File([new Uint8Array(16)], "trick.mp4", {
        type: "image/png",
      });
      expect(validateLocalVideoFile(pngFile).valid).toBe(false);

      const pdfFile = new File([new Uint8Array(16)], "doc.pdf", {
        type: "application/pdf",
      });
      expect(validateLocalVideoFile(pdfFile).valid).toBe(false);

      const unknownExt = new File([new Uint8Array(16)], "archive.bin", {
        type: "application/octet-stream",
      });
      expect(validateLocalVideoFile(unknownExt).valid).toBe(false);
    });

    it("accepts standard video MIMEs and AirDrop/iOS Files .MOV clips with empty MIME", () => {
      const mp4File = new File([new Uint8Array(64)], "run.mp4", {
        type: "video/mp4",
      });
      expect(validateLocalVideoFile(mp4File)).toEqual({ valid: true });

      const airdropMov = new File([new Uint8Array(64)], "IMG_0574.MOV", {
        type: "",
      });
      expect(validateLocalVideoFile(airdropMov)).toEqual({ valid: true });

      const octetMov = new File([new Uint8Array(64)], "clip.mov", {
        type: "application/octet-stream",
      });
      expect(validateLocalVideoFile(octetMov)).toEqual({ valid: true });
    });
  });

  describe("createCoalescedSeekController fastSeek + exact settle", () => {
    it("uses fastSeek during rapid coarse drags and forces exact currentTime snap on settle", () => {
      const controller = createCoalescedSeekController();
      const fastCalls: number[] = [];
      let exactWrites = 0;
      let internalTime = 0;
      let isSeeking = false;

      const media = {
        get currentTime() {
          return internalTime;
        },
        set currentTime(val: number) {
          exactWrites += 1;
          internalTime = val;
        },
        get seeking() {
          return isSeeking;
        },
        fastSeek(target: number) {
          fastCalls.push(target);
          // Simulate browser snapping to nearest keyframe that happens to equal target
          // or sit right next to target within 0.0001s
          internalTime = target;
        },
      };

      // Coarse drag uses fastSeek instead of exact currentTime setter
      expect(
        controller.seek(media, 2.5, { fast: true, minIntervalMs: 0 }),
      ).toBe(true);
      expect(fastCalls).toEqual([2.5]);
      expect(exactWrites).toBe(0);

      // Even if media.currentTime already reads 2.5 after an approximate keyframe fastSeek,
      // an exact settle (`fast: false`) on pointerup MUST assign `media.currentTime` directly.
      expect(controller.seek(media, 2.5, { fast: false })).toBe(true);
      expect(exactWrites).toBe(1);
      expect(media.currentTime).toBe(2.5);

      // Coalesces in-flight seeks while `media.seeking === true` and flushes latest on `onSeeked`
      isSeeking = true;
      expect(controller.seek(media, 3.1, { fast: true })).toBe(false);
      expect(controller.seek(media, 3.85, { fast: false })).toBe(false);
      expect(controller.hasPending(media)).toBe(true);

      isSeeking = false;
      expect(controller.flush(media)).toBe(true);
      expect(controller.hasPending(media)).toBe(false);
      expect(media.currentTime).toBe(3.85);
    });
  });

  describe("parseMp4MoovMetadata instant dimension, rotation & duration probe", () => {
    it("extracts display dimensions (honoring 90-deg QuickTime portrait matrix), rawFps, fps & durationSec", () => {
      // Coded 3840x2160 rotated 90 degrees -> portrait 2160x3840, 59.94fps (60000 timescale, 1001 delta, 300 frames)
      const moovPortrait = buildSyntheticVideoMoov({
        codedWidth: 3840,
        codedHeight: 2160,
        rotate90: true,
        timescale: 60000,
        durationTicks: 300 * 1001,
        sampleCount: 300,
      });
      const parsedPortrait = parseMp4MoovMetadata(moovPortrait);
      expect(parsedPortrait.width).toBe(2160);
      expect(parsedPortrait.height).toBe(3840);
      expect(parsedPortrait.fps).toBe(60);
      expect(parsedPortrait.rawFps).toBeCloseTo(59.94, 2);
      expect(parsedPortrait.durationSec).toBeCloseTo(5.005, 3);

      // Landscape 1920x1080 unrotated, 30fps, 10.0s
      const moovLandscape = buildSyntheticVideoMoov({
        codedWidth: 1920,
        codedHeight: 1080,
        rotate90: false,
        timescale: 30000,
        durationTicks: 300000,
        sampleCount: 300,
      });
      const parsedLandscape = parseMp4MoovMetadata(moovLandscape);
      expect(parsedLandscape.width).toBe(1920);
      expect(parsedLandscape.height).toBe(1080);
      expect(parsedLandscape.fps).toBe(30);
      expect(parsedLandscape.durationSec).toBeCloseTo(10, 3);
    });
  });

  describe("shouldDeferMasterDataOnVideoLabRoute", () => {
    it("defers leaderboard snapshot/worker hydration on standalone /lab, timer, and compare routes", () => {
      expect(shouldDeferMasterDataOnVideoLabRoute("/lab", "")).toBe(true);
      expect(shouldDeferMasterDataOnVideoLabRoute("/lab/", "?tool=timer")).toBe(
        true,
      );
      expect(shouldDeferMasterDataOnVideoLabRoute("/lab", "?tool=compare")).toBe(
        true,
      );
      expect(shouldDeferMasterDataOnVideoLabRoute("/studio", "")).toBe(true);
      expect(
        shouldDeferMasterDataOnVideoLabRoute(
          "/apexspeedrun/lab",
          "?tool=timer",
          "/apexspeedrun/",
        ),
      ).toBe(true);
    });

    it("hydrates leaderboard data immediately on main routes and course-linked Checkpoints routes", () => {
      expect(shouldDeferMasterDataOnVideoLabRoute("/", "")).toBe(false);
      expect(shouldDeferMasterDataOnVideoLabRoute("/courses", "")).toBe(false);
      expect(shouldDeferMasterDataOnVideoLabRoute("/rankings", "")).toBe(false);
      expect(shouldDeferMasterDataOnVideoLabRoute("/annotator", "")).toBe(false);
      expect(
        shouldDeferMasterDataOnVideoLabRoute("/lab", "?tool=checkpoints"),
      ).toBe(false);
      expect(
        shouldDeferMasterDataOnVideoLabRoute("/lab", "?course=DENVER-SPRINT"),
      ).toBe(false);
      expect(shouldDeferMasterDataOnVideoLabRoute("/lab", "?draft=123")).toBe(
        false,
      );
    });
  });

  describe("subscribeVideoFrames & encoder queue safety", () => {
    it("returns bounded safe VideoEncoder queue depth", () => {
      const limit = getSafeVideoEncoderQueueLimit();
      expect([3, 8]).toContain(limit);
    });

    it("uses requestVideoFrameCallback when supported and cancels cleanly", () => {
      const cancelSpy = vi.fn();
      let registeredCb:
        | ((now: number, meta: { mediaTime: number }) => void)
        | null = null;
      const fakeVideo = {
        currentTime: 1.25,
        paused: false,
        requestVideoFrameCallback: vi.fn((cb) => {
          registeredCb = cb;
          return 42;
        }),
        cancelVideoFrameCallback: cancelSpy,
      } as unknown as HTMLVideoElement;

      const frames: number[] = [];
      const unsubscribe = subscribeVideoFrames(fakeVideo, (mediaTime) => {
        frames.push(mediaTime);
      });

      expect(registeredCb).not.toBeNull();
      registeredCb!(100, { mediaTime: 1.25 });
      expect(frames).toEqual([1.25]);

      unsubscribe();
      expect(cancelSpy).toHaveBeenCalledWith(42);
    });
  });
});
