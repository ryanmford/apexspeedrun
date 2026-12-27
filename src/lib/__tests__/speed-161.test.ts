import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseMp4MoovMetadata } from "../video-metadata";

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

function writeIsoRotationMatrix(
  view: DataView,
  matrixOffset: number,
  rotationDeg: 0 | 90 | 180 | 270,
  codedWidth: number,
  codedHeight: number,
): void {
  if (rotationDeg === 90) {
    // 90 deg CW: [0, 1.0, 0, -1.0, 0, 0, H, 0, 1.0]
    view.setInt32(matrixOffset + 0, 0, false);
    view.setInt32(matrixOffset + 4, 0x00010000, false);
    view.setInt32(matrixOffset + 12, -0x00010000, false);
    view.setInt32(matrixOffset + 16, 0, false);
    view.setInt32(matrixOffset + 24, Math.round(codedHeight * 65536), false);
  } else if (rotationDeg === 270) {
    // 270 deg CW: [0, -1.0, 0, 1.0, 0, 0, 0, W, 1.0]
    view.setInt32(matrixOffset + 0, 0, false);
    view.setInt32(matrixOffset + 4, -0x00010000, false);
    view.setInt32(matrixOffset + 12, 0x00010000, false);
    view.setInt32(matrixOffset + 16, 0, false);
    view.setInt32(matrixOffset + 28, Math.round(codedWidth * 65536), false);
  } else if (rotationDeg === 180) {
    // 180 deg: [-1.0, 0, 0, 0, -1.0, 0, W, H, 1.0]
    view.setInt32(matrixOffset + 0, -0x00010000, false);
    view.setInt32(matrixOffset + 16, -0x00010000, false);
    view.setInt32(matrixOffset + 24, Math.round(codedWidth * 65536), false);
    view.setInt32(matrixOffset + 28, Math.round(codedHeight * 65536), false);
  } else {
    // 0 deg identity: [1.0, 0, 0, 0, 1.0, 0, 0, 0, 1.0]
    view.setInt32(matrixOffset + 0, 0x00010000, false);
    view.setInt32(matrixOffset + 16, 0x00010000, false);
  }
  view.setInt32(matrixOffset + 32, 0x40000000, false); // w = 1.0 (2.30)
}

function buildIsoCompliantMoov(opts: {
  tkhdVersion: 0 | 1;
  codedWidth: number;
  codedHeight: number;
  tkhdRotationDeg: 0 | 90 | 180 | 270;
  mvhdRotationDeg?: 0 | 90 | 180 | 270;
}): ArrayBufferLike {
  // mvhd v0: 100 bytes body (matrix at byte 36..71)
  const mvhdBody = new Uint8Array(100);
  const mvhdView = new DataView(mvhdBody.buffer);
  mvhdView.setUint8(0, 0);
  mvhdView.setUint32(12, 600, false); // movie timescale
  mvhdView.setInt32(20, 0x00010000, false); // rate = 1.0
  mvhdView.setInt16(24, 0x0100, false); // volume = 1.0
  writeIsoRotationMatrix(
    mvhdView,
    36,
    opts.mvhdRotationDeg ?? 0,
    opts.codedWidth,
    opts.codedHeight,
  );
  const mvhd = makeBox("mvhd", mvhdBody);

  // tkhd v0 = 84 bytes (matrix at 40..75, dims at 76..83); v1 = 96 bytes (matrix at 52..87, dims at 88..95)
  const isV1 = opts.tkhdVersion === 1;
  const tkhdBody = new Uint8Array(isV1 ? 96 : 84);
  const tkhdView = new DataView(tkhdBody.buffer);
  tkhdView.setUint8(0, opts.tkhdVersion);
  tkhdView.setUint8(3, 0x07); // track_enabled | track_in_movie | track_in_preview
  tkhdView.setUint32(isV1 ? 20 : 12, 1, false); // track_ID = 1
  // Non-zero volume (0x0100) right before reserved + matrix at byte 36 (v0) / 48 (v1)
  tkhdView.setInt16(isV1 ? 48 : 36, 0x0100, false);
  const matrixOffset = isV1 ? 52 : 40;
  const dimOffset = isV1 ? 88 : 76;
  writeIsoRotationMatrix(
    tkhdView,
    matrixOffset,
    opts.tkhdRotationDeg,
    opts.codedWidth,
    opts.codedHeight,
  );
  tkhdView.setUint32(dimOffset, Math.round(opts.codedWidth * 65536), false);
  tkhdView.setUint32(dimOffset + 4, Math.round(opts.codedHeight * 65536), false);
  const tkhd = makeBox("tkhd", tkhdBody);

  const mdhdBody = new Uint8Array(24);
  const mdhdView = new DataView(mdhdBody.buffer);
  mdhdView.setUint32(12, 60000, false);
  mdhdView.setUint32(16, 180180, false);
  const mdhd = makeBox("mdhd", mdhdBody);

  const hdlrBody = new Uint8Array(24);
  hdlrBody.set([0x76, 0x69, 0x64, 0x65], 8); // 'vide'
  const hdlr = makeBox("hdlr", hdlrBody);

  const stszBody = new Uint8Array(12);
  const stszView = new DataView(stszBody.buffer);
  stszView.setUint32(4, 4096, false);
  stszView.setUint32(8, 180, false);
  const stsz = makeBox("stsz", stszBody);

  const trak = makeBox(
    "trak",
    concatBytes(tkhd, makeBox("mdia", concatBytes(mdhd, hdlr, makeBox("minf", makeBox("stbl", stsz))))),
  );
  return makeBox("moov", concatBytes(mvhd, trak)).buffer;
}

describe("SPEED-161: Vertical Portrait Video Orientation & Stage Alignment Across Video Lab", () => {
  it("parses ISO/IEC 14496-12 tkhd v0 & v1 90/270-degree portrait matrices at exact byte offsets 40 and 52", () => {
    const v0Rot90 = parseMp4MoovMetadata(
      buildIsoCompliantMoov({
        tkhdVersion: 0,
        codedWidth: 3840,
        codedHeight: 2160,
        tkhdRotationDeg: 90,
      }),
    );
    expect(v0Rot90.width).toBe(2160);
    expect(v0Rot90.height).toBe(3840);
    expect(v0Rot90.fps).toBe(60);

    const v0Rot270 = parseMp4MoovMetadata(
      buildIsoCompliantMoov({
        tkhdVersion: 0,
        codedWidth: 1920,
        codedHeight: 1080,
        tkhdRotationDeg: 270,
      }),
    );
    expect(v0Rot270.width).toBe(1080);
    expect(v0Rot270.height).toBe(1920);

    const v1Rot90 = parseMp4MoovMetadata(
      buildIsoCompliantMoov({
        tkhdVersion: 1,
        codedWidth: 3840,
        codedHeight: 2160,
        tkhdRotationDeg: 90,
      }),
    );
    expect(v1Rot90.width).toBe(2160);
    expect(v1Rot90.height).toBe(3840);

    // 180-degree landscape upside-down clip stays landscape 1920x1080
    const v0Rot180 = parseMp4MoovMetadata(
      buildIsoCompliantMoov({
        tkhdVersion: 0,
        codedWidth: 1920,
        codedHeight: 1080,
        tkhdRotationDeg: 180,
      }),
    );
    expect(v0Rot180.width).toBe(1920);
    expect(v0Rot180.height).toBe(1080);
  });

  it("honors movie-level mvhd rotation matrix when tkhd carries an identity matrix", () => {
    const movieRotated = parseMp4MoovMetadata(
      buildIsoCompliantMoov({
        tkhdVersion: 0,
        codedWidth: 1920,
        codedHeight: 1080,
        tkhdRotationDeg: 0,
        mvhdRotationDeg: 90,
      }),
    );
    expect(movieRotated.width).toBe(1080);
    expect(movieRotated.height).toBe(1920);
  });

  it("prioritizes decoded HTMLVideoElement dimensions over header probes across Stopwatch, Checkpoints, and Compare", () => {
    const rootDir = path.resolve(__dirname, "../../..");
    const stopwatchSrc = fs.readFileSync(
      path.join(rootDir, "src/components/views/video-lab/ASRStopwatchTool.tsx"),
      "utf8",
    );
    const annotatorSrc = fs.readFileSync(
      path.join(rootDir, "src/components/views/ASRVideoAnnotator.tsx"),
      "utf8",
    );
    const compareSrc = fs.readFileSync(
      path.join(rootDir, "src/components/views/video-lab/ASRCompareTool.tsx"),
      "utf8",
    );

    expect(stopwatchSrc).toContain(
      "const srcW = videoDims?.width ?? probedMeta?.width ?? 0;",
    );
    expect(stopwatchSrc).toContain(
      "const srcH = videoDims?.height ?? probedMeta?.height ?? 0;",
    );
    expect(annotatorSrc).toContain(
      "const sourceWidth = videoDims?.width ?? sourceMeta?.width ?? 0;",
    );
    expect(annotatorSrc).toContain(
      "const sourceHeight = videoDims?.height ?? sourceMeta?.height ?? 0;",
    );
    expect(compareSrc).toContain(
      "width: decodedW || meta.width || slot.width,",
    );
    expect(compareSrc).toContain(
      "height: decodedH || meta.height || slot.height,",
    );
  });
});
