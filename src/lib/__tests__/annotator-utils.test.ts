import { describe, it, expect } from "vitest";
import {
  type AnnotatorKeyframe,
  DEFAULT_FREEZE_DURATION,
  TOOL_PRESETS,
  buildNodeRenderScriptV2,
  clientToNormalizedPoint,
  computeOutputDuration,
  evaluateRulesQa,
  findActiveFreeze,
  findCrossedKeyframe,
  findNearbyKeyframe,
  formatAnnotatorTimer,
  getShapeDisplayName,
  hitTestKeyframeShapeBody,
  hitTestKeyframeVertex,
  inferKeyframeLabel,
  isNearFirstPoint,
  parseAnnotatorProject,
  renumberCheckpointLabels,
  snapPointToAngle,
  stepFrameTime,
} from "../annotator-utils";
import {
  buildAvcCodecCandidates,
  computeTargetDimensions,
  formatResolutionTag,
  snapToStandardFps,
} from "../annotator-export";

const sampleKeyframes: AnnotatorKeyframe[] = [
  {
    id: "kf_start",
    time: 1.0,
    freezeDuration: 0.66,
    label: "START",
    note: "INITIAL TOUCH",
    shapes: [
      {
        id: "sh_1",
        type: "start-block",
        points: [
          { x: 0.1, y: 0.2 },
          { x: 0.3, y: 0.2 },
          { x: 0.3, y: 0.4 },
          { x: 0.1, y: 0.4 },
        ],
        color: "#22c55e",
        strokeScale: 4,
      },
    ],
  },
  {
    id: "kf_cp1",
    time: 4.5,
    freezeDuration: 0.66,
    label: "CP 1",
    note: "PASS LEFT",
    shapes: [
      {
        id: "sh_2",
        type: "laser",
        points: [
          { x: 0.4, y: 0.2 },
          { x: 0.4, y: 0.8 },
        ],
        color: "#facc15",
        strokeScale: 4,
      },
      {
        id: "sh_3",
        type: "arrow",
        points: [
          { x: 0.3, y: 0.5 },
          { x: 0.5, y: 0.5 },
        ],
        color: "#ffffff",
        strokeScale: 4,
      },
    ],
  },
  {
    id: "kf_stop",
    time: 8.2,
    freezeDuration: 0.66,
    label: "STOP",
    note: "",
    shapes: [
      {
        id: "sh_4",
        type: "stop-block",
        points: [
          { x: 0.7, y: 0.3 },
          { x: 0.9, y: 0.3 },
          { x: 0.9, y: 0.6 },
        ],
        color: "#ef4444",
        strokeScale: 4,
      },
    ],
  },
];

describe("annotator-utils", () => {
  it("defaults freeze duration to 0.66s and exposes Yellow (L) and Red (R) laser presets", () => {
    expect(DEFAULT_FREEZE_DURATION).toBe(0.66);
    expect(TOOL_PRESETS["laser-yellow"].color).toBe("#facc15");
    expect(TOOL_PRESETS["laser-red"].color).toBe("#ef4444");
    expect(getShapeDisplayName(sampleKeyframes[1].shapes[0])).toBe("Yellow Laser (L)");
    expect(
      getShapeDisplayName({
        ...sampleKeyframes[1].shapes[0],
        color: "#ef4444",
      }),
    ).toBe("Red Laser (R)");
  });

  it("formats seconds and minutes with 2-decimal precision", () => {
    expect(formatAnnotatorTimer(0)).toBe("0.00");
    expect(formatAnnotatorTimer(9.456)).toBe("9.45");
    expect(formatAnnotatorTimer(65.12)).toBe("1:05.12");
    expect(formatAnnotatorTimer(-3)).toBe("0.00");
    expect(formatAnnotatorTimer(Number.NaN)).toBe("0.00");
  });

  it("steps frame times accurately and clamps to [0, duration]", () => {
    expect(stepFrameTime(1.0, 1, 60, 10)).toBeCloseTo(1.016667, 5);
    expect(stepFrameTime(0.01, -5, 60, 10)).toBe(0);
    expect(stepFrameTime(9.99, 10, 60, 10)).toBe(10);
    expect(stepFrameTime(1.0, 3, 0, 10)).toBeCloseTo(1.1, 5);
  });

  it("finds active freeze frames within tolerance", () => {
    const freezes = [
      { id: "f1", time: 2.5, duration: 0.66 },
      { id: "f2", time: 6.0, duration: 0.66 },
    ];
    expect(findActiveFreeze(freezes, 2.52)?.id).toBe("f1");
    expect(findActiveFreeze(freezes, 2.6)).toBeUndefined();
    expect(findActiveFreeze(freezes, 6.03, 0.04)?.id).toBe("f2");
  });

  it("detects crossed keyframes deterministically even across slow frames", () => {
    expect(findCrossedKeyframe(sampleKeyframes, 0.85, 1.25, null)?.id).toBe("kf_start");
    expect(findCrossedKeyframe(sampleKeyframes, 0.99, 1.05, "kf_start")).toBeUndefined();
    expect(findCrossedKeyframe(sampleKeyframes, 0.0, 5.0, null)).toBeUndefined();
  });

  it("groups nearby frames, infers labels, and renumbers CP labels chronologically", () => {
    expect(findNearbyKeyframe(sampleKeyframes, 4.53, 0.05)?.id).toBe("kf_cp1");
    expect(findNearbyKeyframe(sampleKeyframes, 4.7, 0.05)).toBeUndefined();

    expect(inferKeyframeLabel(sampleKeyframes, 6.0, "laser")).toBe("CP 2");
    expect(inferKeyframeLabel(sampleKeyframes, 0.5, "start-block")).toBe("START");

    const unordered: AnnotatorKeyframe[] = [
      { ...sampleKeyframes[1], id: "b", time: 6.0, label: "CP 1" },
      { ...sampleKeyframes[1], id: "a", time: 2.0, label: "CP 2" },
      { ...sampleKeyframes[1], id: "custom", time: 3.0, label: "WALL VAULT" },
    ];
    const renumbered = renumberCheckpointLabels(unordered);
    expect(renumbered.map((k) => [k.id, k.label])).toEqual([
      ["a", "CP 1"],
      ["custom", "WALL VAULT"],
      ["b", "CP 2"],
    ]);
  });

  it("evaluates rules QA checklist and total output duration with 0.66s freezes", () => {
    expect(computeOutputDuration(10, sampleKeyframes)).toBeCloseTo(11.98, 2);
    const qa = evaluateRulesQa(sampleKeyframes, 10);
    expect(qa.hasStartBlock).toBe(true);
    expect(qa.hasStopBlock).toBe(true);
    expect(qa.checkpointCount).toBe(1);
    expect(qa.totalShapes).toBe(4);
    expect(qa.shortFreezes).toHaveLength(0);
    expect(qa.isReady).toBe(true);
  });

  it("normalizes pointer coordinates accurately for letterboxed 16:9 and 9:16 videos", () => {
    const center = clientToNormalizedPoint(
      500,
      250,
      { left: 0, top: 0, width: 1000, height: 500 },
      1080,
      1920,
    );
    expect(center?.x).toBeCloseTo(0.5, 4);
    expect(center?.y).toBeCloseTo(0.5, 4);

    const outside = clientToNormalizedPoint(
      50,
      250,
      { left: 0, top: 0, width: 1000, height: 500 },
      1080,
      1920,
    );
    expect(outside).toBeNull();
  });

  it("snaps laser and arrow endpoints to clean 45-degree increments when Shift is held", () => {
    const snappedVertical = snapPointToAngle(
      { x: 0.5, y: 0.2 },
      { x: 0.515, y: 0.7 },
      1000,
      1000,
    );
    expect(snappedVertical.x).toBeCloseTo(0.5, 3);
    expect(snappedVertical.y).toBeCloseTo(0.7, 2);
  });

  it("hit-tests existing vertices and polygon auto-close radius", () => {
    const hit = hitTestKeyframeVertex(
      { x: 0.105, y: 0.205 },
      sampleKeyframes[0],
      1000,
      1000,
      15,
    );
    expect(hit?.shapeId).toBe("sh_1");
    expect(hit?.pointIndex).toBe(0);

    expect(
      isNearFirstPoint(
        { x: 0.105, y: 0.205 },
        sampleKeyframes[0].shapes[0].points,
        1000,
        1000,
        15,
      ),
    ).toBe(true);
  });

  it("migrates legacy v1 annotations JSON into grouped v2 keyframes and round-trips v2", () => {
    const legacyV1 = {
      fps: 30,
      source: "iron_works.mp4",
      annotations: [
        {
          id: "a1",
          type: "start-block",
          time: 1.5,
          freezeDuration: 0.66,
          color: "#22c55e",
          lineWidth: 4,
          points: [
            { x: 0.1, y: 0.1 },
            { x: 0.2, y: 0.1 },
            { x: 0.2, y: 0.2 },
          ],
        },
        {
          id: "a2",
          type: "laser",
          time: 1.52,
          freezeDuration: 0.66,
          color: "#facc15",
          lineWidth: 4,
          points: [
            { x: 0.3, y: 0.1 },
            { x: 0.3, y: 0.9 },
          ],
        },
      ],
    };

    const migrated = parseAnnotatorProject(legacyV1);
    expect(migrated?.version).toBe(2);
    expect(migrated?.fps).toBe(30);
    expect(migrated?.keyframes).toHaveLength(1);
    expect(migrated?.keyframes[0].shapes).toHaveLength(2);

    const roundTrip = parseAnnotatorProject(migrated);
    expect(roundTrip?.keyframes).toHaveLength(1);
    expect(roundTrip?.keyframes[0].shapes[1].type).toBe("laser");
  });

  it("generates a v2 Node/FFmpeg render script with grouped keyframes and HUD labels", () => {
    const script = buildNodeRenderScriptV2({
      version: 2,
      courseName: "Iron Works",
      sourceFilename: "leon-iron-works.mp4",
      fps: 60,
      defaultFreezeDuration: 0.66,
      showHudOverlay: true,
      keyframes: sampleKeyframes,
      updatedAt: "2026-11-29T00:00:00.000Z",
    });

    expect(script).toContain("leon-iron-works.mp4");
    expect(script).toContain("iron-works_rules_4k.mp4");
    expect(script).toContain("PASS LEFT");
    expect(script).toContain("renderKeyframeOverlayPng");
    expect(script).toContain('id="occlusion-mask"');
    expect(script).toContain('mask="url(#occlusion-mask)"');
  });

  it("hit-tests polygon interiors and laser line segments for whole-shape dragging", () => {
    // Center of start-block polygon ([0.1..0.3], [0.2..0.4])
    expect(
      hitTestKeyframeShapeBody(
        { x: 0.2, y: 0.3 },
        sampleKeyframes[0],
        1000,
        1000,
        14,
      ),
    ).toBe("sh_1");

    // Near midpoint of vertical laser sh_2 at x=0.4, y=0.2..0.8
    expect(
      hitTestKeyframeShapeBody(
        { x: 0.405, y: 0.65 },
        sampleKeyframes[1],
        1000,
        1000,
        14,
      ),
    ).toBe("sh_2");

    // Far away from any shape
    expect(
      hitTestKeyframeShapeBody(
        { x: 0.9, y: 0.9 },
        sampleKeyframes[0],
        1000,
        1000,
        14,
      ),
    ).toBeNull();
  });

  it("round-trips and sanitizes non-destructive occlusion masks in v2 JSON projects", () => {
    const withMasks = {
      version: 2,
      courseName: "Harbourfront",
      sourceFilename: "joey-harbourfront1.mp4",
      fps: 60,
      defaultFreezeDuration: 0.66,
      showHudOverlay: true,
      keyframes: [
        {
          ...sampleKeyframes[1],
          masks: [
            {
              id: "mk_leg",
              radiusScale: 7,
              points: [
                { x: 0.39, y: 0.45 },
                { x: 0.41, y: 0.55 },
              ],
            },
            {
              id: "mk_empty_should_drop",
              radiusScale: 4,
              points: [],
            },
          ],
        },
      ],
      updatedAt: "2026-11-30T00:00:00.000Z",
    };

    const parsed = parseAnnotatorProject(withMasks);
    expect(parsed?.keyframes[0].masks).toHaveLength(1);
    expect(parsed?.keyframes[0].masks?.[0].id).toBe("mk_leg");
    expect(parsed?.keyframes[0].masks?.[0].radiusScale).toBe(7);
    expect(parsed?.keyframes[0].masks?.[0].points).toHaveLength(2);
  });

  it("computes native 4K dimensions (horizontal & vertical) without upscaling 1080p", () => {
    expect(computeTargetDimensions(3840, 2160, 3840)).toEqual({
      width: 3840,
      height: 2160,
    });
    expect(computeTargetDimensions(2160, 3840, 3840)).toEqual({
      width: 2160,
      height: 3840,
    });
    expect(computeTargetDimensions(1920, 1080, 3840)).toEqual({
      width: 1920,
      height: 1080,
    });
    expect(computeTargetDimensions(3840, 2160, 1920)).toEqual({
      width: 1920,
      height: 1080,
    });
    expect(computeTargetDimensions(2160, 3840, 1920)).toEqual({
      width: 1080,
      height: 1920,
    });
  });

  it("selects H.264 Level 5.2 for 4K60 and Level 5.1 for 4K30, and snaps standard frame rates", () => {
    const uhd60 = buildAvcCodecCandidates(3840, 2160, 60);
    expect(uhd60.codecs[0]).toBe("avc1.640034");
    expect(uhd60.bitrate).toBe(40_000_000);

    const uhd30 = buildAvcCodecCandidates(2160, 3840, 30);
    expect(uhd30.codecs[0]).toBe("avc1.640033");
    expect(uhd30.bitrate).toBe(28_000_000);

    const hd60 = buildAvcCodecCandidates(1920, 1080, 60);
    expect(hd60.codecs[0]).toBe("avc1.64002a");

    expect(snapToStandardFps(23.976)).toBe(24);
    expect(snapToStandardFps(29.97)).toBe(30);
    expect(snapToStandardFps(59.94)).toBe(60);
    expect(formatResolutionTag(3840, 2160)).toBe("4K");
    expect(formatResolutionTag(2160, 3840)).toBe("4K");
    expect(formatResolutionTag(1920, 1080)).toBe("1080p");
  });
});
