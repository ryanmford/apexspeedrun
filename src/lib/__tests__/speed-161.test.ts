import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { probeVideoFile } from "../annotator-export";
import { resolveDisplayVideoDimensions } from "../video-lab-shared";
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

function buildStsdVisualSampleEntry(
  codecFourCC: string,
  codedWidth: number,
  codedHeight: number,
  pasp?: { hSpacing: number; vSpacing: number },
): Uint8Array {
  // VisualSampleEntry base is 78 bytes of body (86 bytes total with 8B box header)
  const paspBox = pasp
    ? (() => {
        const b = new Uint8Array(8);
        const pv = new DataView(b.buffer);
        pv.setUint32(0, pasp.hSpacing, false);
        pv.setUint32(4, pasp.vSpacing, false);
        return makeBox("pasp", b);
      })()
    : new Uint8Array(0);

  const entryBody = new Uint8Array(78 + paspBox.byteLength);
  const entryView = new DataView(entryBody.buffer);
  entryView.setUint16(6, 1, false); // data_reference_index = 1
  entryView.setUint16(24, codedWidth, false); // width at +24 (+32 from entry box start)
  entryView.setUint16(26, codedHeight, false); // height at +26 (+34 from entry box start)
  entryView.setUint32(28, 0x00480000, false); // horizresolution 72 dpi
  entryView.setUint32(32, 0x00480000, false); // vertresolution 72 dpi
  entryView.setUint16(40, 1, false); // frame_count = 1
  entryView.setUint16(74, 0x0018, false); // depth = 24
  entryView.setInt16(76, -1, false); // pre_defined = -1
  if (paspBox.byteLength > 0) {
    entryBody.set(paspBox, 78);
  }
  const sampleEntry = makeBox(codecFourCC, entryBody);

  const stsdHeader = new Uint8Array(8);
  new DataView(stsdHeader.buffer).setUint32(4, 1, false); // entry_count = 1
  return makeBox("stsd", concatBytes(stsdHeader, sampleEntry));
}

interface TrackSpec {
  trackId?: number;
  tkhdVersion: 0 | 1;
  flags?: number;
  tkhdWidth: number;
  tkhdHeight: number;
  stsdCodedWidth?: number;
  stsdCodedHeight?: number;
  pasp?: { hSpacing: number; vSpacing: number };
  tkhdRotationDeg: 0 | 90 | 180 | 270;
  sampleCount?: number;
}

function buildVideoTrak(spec: TrackSpec): Uint8Array {
  const isV1 = spec.tkhdVersion === 1;
  const tkhdBody = new Uint8Array(isV1 ? 96 : 84);
  const tkhdView = new DataView(tkhdBody.buffer);
  tkhdView.setUint8(0, spec.tkhdVersion);
  tkhdView.setUint8(3, spec.flags ?? 0x07); // track_enabled | track_in_movie | track_in_preview
  tkhdView.setUint32(isV1 ? 20 : 12, spec.trackId ?? 1, false);
  tkhdView.setInt16(isV1 ? 48 : 36, 0x0100, false);
  const matrixOffset = isV1 ? 52 : 40;
  const dimOffset = isV1 ? 88 : 76;
  writeIsoRotationMatrix(
    tkhdView,
    matrixOffset,
    spec.tkhdRotationDeg,
    spec.stsdCodedWidth ?? spec.tkhdWidth,
    spec.stsdCodedHeight ?? spec.tkhdHeight,
  );
  tkhdView.setUint32(dimOffset, Math.round(spec.tkhdWidth * 65536), false);
  tkhdView.setUint32(dimOffset + 4, Math.round(spec.tkhdHeight * 65536), false);
  const tkhd = makeBox("tkhd", tkhdBody);

  const sampleCount = spec.sampleCount ?? 180;
  const mdhdBody = new Uint8Array(24);
  const mdhdView = new DataView(mdhdBody.buffer);
  mdhdView.setUint32(12, 60000, false);
  mdhdView.setUint32(16, sampleCount * 1001, false);
  const mdhd = makeBox("mdhd", mdhdBody);

  const hdlrBody = new Uint8Array(24);
  hdlrBody.set([0x76, 0x69, 0x64, 0x65], 8); // 'vide'
  const hdlr = makeBox("hdlr", hdlrBody);

  const stblChildren: Uint8Array[] = [];
  if (spec.stsdCodedWidth && spec.stsdCodedHeight) {
    stblChildren.push(
      buildStsdVisualSampleEntry(
        "hvc1",
        spec.stsdCodedWidth,
        spec.stsdCodedHeight,
        spec.pasp,
      ),
    );
  }

  const stszBody = new Uint8Array(12);
  const stszView = new DataView(stszBody.buffer);
  stszView.setUint32(4, 4096, false);
  stszView.setUint32(8, sampleCount, false);
  stblChildren.push(makeBox("stsz", stszBody));

  return makeBox(
    "trak",
    concatBytes(
      tkhd,
      makeBox(
        "mdia",
        concatBytes(
          mdhd,
          hdlr,
          makeBox("minf", makeBox("stbl", concatBytes(...stblChildren))),
        ),
      ),
    ),
  );
}

function buildIsoCompliantMoov(opts: {
  tkhdVersion: 0 | 1;
  codedWidth: number;
  codedHeight: number;
  tkhdRotationDeg: 0 | 90 | 180 | 270;
  mvhdRotationDeg?: 0 | 90 | 180 | 270;
  extraTracks?: TrackSpec[];
}): ArrayBufferLike {
  const mvhdBody = new Uint8Array(100);
  const mvhdView = new DataView(mvhdBody.buffer);
  mvhdView.setUint8(0, 0);
  mvhdView.setUint32(12, 600, false);
  mvhdView.setInt32(20, 0x00010000, false);
  mvhdView.setInt16(24, 0x0100, false);
  writeIsoRotationMatrix(
    mvhdView,
    36,
    opts.mvhdRotationDeg ?? 0,
    opts.codedWidth,
    opts.codedHeight,
  );
  const mvhd = makeBox("mvhd", mvhdBody);

  const primaryTrak = buildVideoTrak({
    trackId: 1,
    tkhdVersion: opts.tkhdVersion,
    tkhdWidth: opts.codedWidth,
    tkhdHeight: opts.codedHeight,
    stsdCodedWidth: opts.codedWidth,
    stsdCodedHeight: opts.codedHeight,
    tkhdRotationDeg: opts.tkhdRotationDeg,
  });

  const secondaryTraks = (opts.extraTracks ?? []).map((t, i) =>
    buildVideoTrak({ ...t, trackId: t.trackId ?? i + 2 }),
  );

  return makeBox("moov", concatBytes(mvhd, primaryTrak, ...secondaryTraks))
    .buffer;
}

describe("SPEED-161: iPhone Camera Roll (.MOV) & Files (.MP4) Vertical Video Orientation Across Video Lab", () => {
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
    expect(v0Rot90.rotationDeg).toBe(90);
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
    expect(v0Rot270.rotationDeg).toBe(270);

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
    expect(v1Rot90.rotationDeg).toBe(90);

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
    expect(v0Rot180.rotationDeg).toBe(180);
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
    expect(movieRotated.rotationDeg).toBe(90);
  });

  it("never double-swaps QuickTime .MOV files where tkhd dimensions are pre-rotated alongside a 90-deg matrix (reads stsd coded dims)", () => {
    const mvhdBody = new Uint8Array(100);
    const mvhdView = new DataView(mvhdBody.buffer);
    mvhdView.setUint32(12, 600, false);
    writeIsoRotationMatrix(mvhdView, 36, 0, 1920, 1080);
    const mvhd = makeBox("mvhd", mvhdBody);

    // Pre-rotated tkhd (1080x1920) + 90-deg matrix, while stsd holds true coded 1920x1080
    const preRotatedTkhdTrak = buildVideoTrak({
      tkhdVersion: 0,
      tkhdWidth: 1080,
      tkhdHeight: 1920,
      stsdCodedWidth: 1920,
      stsdCodedHeight: 1080,
      tkhdRotationDeg: 90,
    });
    const moov = makeBox("moov", concatBytes(mvhd, preRotatedTkhdTrak)).buffer;

    const parsed = parseMp4MoovMetadata(moov);
    expect(parsed.width).toBe(1080);
    expect(parsed.height).toBe(1920);
    expect(parsed.rotationDeg).toBe(90);
  });

  it("ignores disabled or auxiliary iPhone Camera Roll secondary video tracks (HDR gain map / depth / disparity) with 0-deg matrices", () => {
    // Secondary disabled 4K auxiliary track + secondary enabled lower-res auxiliary track with equal 180 sample count
    const multiTrackMoov = buildIsoCompliantMoov({
      tkhdVersion: 0,
      codedWidth: 3840,
      codedHeight: 2160,
      tkhdRotationDeg: 90,
      extraTracks: [
        {
          tkhdVersion: 0,
          flags: 0x00, // disabled auxiliary depth/HDR gain-map track
          tkhdWidth: 3840,
          tkhdHeight: 2160,
          stsdCodedWidth: 3840,
          stsdCodedHeight: 2160,
          tkhdRotationDeg: 0,
          sampleCount: 180,
        },
        {
          tkhdVersion: 0,
          flags: 0x07, // enabled lower-res disparity track with same sampleCount
          tkhdWidth: 960,
          tkhdHeight: 540,
          stsdCodedWidth: 960,
          stsdCodedHeight: 540,
          tkhdRotationDeg: 0,
          sampleCount: 180,
        },
      ],
    });

    const parsed = parseMp4MoovMetadata(multiTrackMoov);
    expect(parsed.width).toBe(2160);
    expect(parsed.height).toBe(3840);
    expect(parsed.rotationDeg).toBe(90);
  });

  it("reconciles iOS WebKit unrotated HTMLVideoElement naturalSize against 90/270-deg rotated Camera Roll .MOV metadata", () => {
    // iPhone Camera Roll .MOV: iOS WebKit reports coded 3840x2160 at loadedmetadata while container is 90-deg portrait 2160x3840
    expect(
      resolveDisplayVideoDimensions(
        { width: 3840, height: 2160 },
        { width: 2160, height: 3840, rotationDeg: 90 },
      ),
    ).toEqual({ width: 2160, height: 3840 });

    expect(
      resolveDisplayVideoDimensions(
        { width: 1920, height: 1080 },
        { width: 1080, height: 1920, rotationDeg: 270 },
      ),
    ).toEqual({ width: 1080, height: 1920 });

    // iPhone Files .MP4: baked portrait pixels (0-deg rotation) agree between <video> and container
    expect(
      resolveDisplayVideoDimensions(
        { width: 1080, height: 1920 },
        { width: 1080, height: 1920, rotationDeg: 0 },
      ),
    ).toEqual({ width: 1080, height: 1920 });

    // Standard horizontal clip (0-deg or 180-deg upside-down landscape) stays 16:9
    expect(
      resolveDisplayVideoDimensions(
        { width: 1920, height: 1080 },
        { width: 1920, height: 1080, rotationDeg: 180 },
      ),
    ).toEqual({ width: 1920, height: 1080 });

    // Partial readiness fallbacks during async loading
    expect(
      resolveDisplayVideoDimensions(null, {
        width: 1080,
        height: 1920,
        rotationDeg: 90,
      }),
    ).toEqual({ width: 1080, height: 1920 });
    expect(
      resolveDisplayVideoDimensions({ width: 1080, height: 1920 }, null),
    ).toEqual({ width: 1080, height: 1920 });
    expect(resolveDisplayVideoDimensions(null, null)).toEqual({
      width: 0,
      height: 0,
    });
  });

  it("probes rotated QuickTime .MOV files cleanly via probeVideoFile without allocating WebCodecs decoders", async () => {
    const ftypBody = new Uint8Array([
      0x71, 0x74, 0x20, 0x20, // 'qt  '
      0x00, 0x00, 0x00, 0x00,
      0x71, 0x74, 0x20, 0x20,
    ]);
    const ftyp = makeBox("ftyp", ftypBody);
    const moovBytes = new Uint8Array(
      buildIsoCompliantMoov({
        tkhdVersion: 0,
        codedWidth: 1920,
        codedHeight: 1080,
        tkhdRotationDeg: 90,
      }),
    );
    const movFile = new File([concatBytes(ftyp, moovBytes)], "IMG_0612.MOV", {
      type: "video/quicktime",
    });

    const probed = await probeVideoFile(movFile);
    expect(probed).not.toBeNull();
    expect(probed?.width).toBe(1080);
    expect(probed?.height).toBe(1920);
    expect(probed?.rotationDeg).toBe(90);
  });

  it("enforces resolveDisplayVideoDimensions + native <video> resize listeners across Stopwatch, Compare, and Checkpoints", () => {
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
    const exportSrc = fs.readFileSync(
      path.join(rootDir, "src/lib/annotator-export.ts"),
      "utf8",
    );

    expect(stopwatchSrc).toContain("resolveDisplayVideoDimensions(videoDims, probedMeta)");
    expect(stopwatchSrc).toContain("resolveDisplayVideoDimensions(liveDims, probedMeta)");
    expect(stopwatchSrc).toContain('addEventListener("resize"');

    expect(annotatorSrc).toContain("resolveDisplayVideoDimensions(videoDims, sourceMeta)");
    expect(annotatorSrc).toContain('addEventListener("resize"');

    expect(compareSrc).toContain("resolveDisplayVideoDimensions(");
    expect(compareSrc).toContain('addEventListener("resize"');

    // probeVideoFile must share mediabunny's display-dimension demuxer without invoking WebCodecs canDecode()
    const probeFnSlice = exportSrc.slice(
      exportSrc.indexOf("export async function probeVideoFile"),
      exportSrc.indexOf("function classifyKeyframeCueKind"),
    );
    expect(probeFnSlice).toContain("videoTrack.getDisplayWidth()");
    expect(probeFnSlice).toContain("videoTrack.getDisplayHeight()");
    expect(probeFnSlice).toContain("videoTrack.getRotation()");
    expect(probeFnSlice).not.toContain("canDecode(");
  });
});
