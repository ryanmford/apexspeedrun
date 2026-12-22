import { describe, it, expect } from "vitest";
import {
  type AnnotatorKeyframe,
  DEFAULT_FREEZE_DURATION,
  QUICK_RULE_CAPTIONS,
  TOOL_ORDER,
  TOOL_PRESETS,
  applyDraggedShapeVertex,
  applyTranslatedShapePoints,
  buildAxisAlignedQuad,
  buildDefaultStampedShapePoints,
  buildSkyLaserPoints,
  buildVerticalSkyLaserPoints,
  clientToNormalizedPoint,
  computeFreezeAnimState,
  computeLiveRunClock,
  computeOutputDuration,
  computeTouchOffsetNormalizedPoint,
  decodeAnnotatorDraftParam,
  encodeAnnotatorDraftParam,
  evaluateRulesQa,
  findCrossedKeyframe,
  findNearbyKeyframe,
  flipLaserShapeAndNote,
  formatAnnotatorTimer,
  getDefaultCaptionForTool,
  getKeyframeAccentColor,
  getKeyframeLaserAccents,
  getRuleTokenAccentColor,
  getShapeDisplayName,
  hitTestArrowCurveMidpoint,
  hitTestKeyframeShapeBody,
  hitTestKeyframeVertex,
  hitTestPolygonEdgeForInsert,
  inferKeyframeLabel,
  insertShapeVertex,
  isGateKeyframe,
  isNearFirstPoint,
  isSkyLaserShape,
  isVerticalSkyLaserShape,
  isVerticalSkyLaserTool,
  matchCourseNameFromFilename,
  mergeRuleCaption,
  parseAnnotatorProject,
  parseExpectedCheckpointCount,
  removeOrphanedLaserCaption,
  renderHudBannerToCanvas,
  renderLiveRunTimerToCanvas,
  renderMagnifierLoupeToCanvas,
  renderShapeToCanvas,
  renumberCheckpointLabels,
  resolveShapeHandleNormalizedPoint,
  resolveTrimBounds,
  snapPointToAngle,
  stepFrameTime,
} from "../annotator-utils";
import {
  buildAvcCodecCandidates,
  computeTargetDimensions,
  estimateMp4SizeMb,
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
  it("defaults pause duration to 1.00s and exposes unified 8-tool palette including GO OVER (orange) and GO UNDER (blue)", () => {
    expect(DEFAULT_FREEZE_DURATION).toBe(1.0);
    expect(TOOL_ORDER).toEqual([
      "start-block",
      "stop-block",
      "laser-yellow",
      "laser-red",
      "arrow",
      "no-go",
      "laser-orange",
      "laser-blue",
    ]);
    expect(TOOL_PRESETS["start-block"].shortLabel).toBe("TIME START");
    expect(TOOL_PRESETS["stop-block"].shortLabel).toBe("TIME STOP");
    expect(TOOL_PRESETS["laser-yellow"].shortLabel).toBe("ON YOUR LEFT");
    expect(TOOL_PRESETS["laser-red"].shortLabel).toBe("ON YOUR RIGHT");
    expect(TOOL_PRESETS["laser-orange"].shortLabel).toBe("GO OVER");
    expect(TOOL_PRESETS["laser-blue"].shortLabel).toBe("GO UNDER");
    expect(TOOL_PRESETS["laser-yellow"].color).toBe("#facc15");
    expect(TOOL_PRESETS["laser-red"].color).toBe("#ef4444");
    expect(TOOL_PRESETS["laser-orange"].color).toBe("#f97316");
    expect(TOOL_PRESETS["laser-blue"].color).toBe("#38bdf8");
    expect(TOOL_PRESETS["laser-orange"].hotkey).toBe("7");
    expect(TOOL_PRESETS["laser-blue"].hotkey).toBe("8");
    expect(getDefaultCaptionForTool("laser-orange")).toBe("GO OVER");
    expect(getDefaultCaptionForTool("laser-blue")).toBe("GO UNDER");
    expect(getShapeDisplayName(sampleKeyframes[0].shapes[0])).toBe("TIME START");
    expect(getShapeDisplayName(sampleKeyframes[2].shapes[0])).toBe("TIME STOP");
    expect(getShapeDisplayName(sampleKeyframes[1].shapes[0])).toBe("ON YOUR LEFT");
    expect(
      getShapeDisplayName({
        ...sampleKeyframes[1].shapes[0],
        color: "#ef4444",
      }),
    ).toBe("ON YOUR RIGHT");
    expect(
      getShapeDisplayName({
        ...sampleKeyframes[1].shapes[0],
        color: "#f97316",
      }),
    ).toBe("GO OVER");
    expect(
      getShapeDisplayName({
        ...sampleKeyframes[1].shapes[0],
        color: "#38bdf8",
      }),
    ).toBe("GO UNDER");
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

  it("detects crossed keyframes deterministically even across slow frames", () => {
    expect(findCrossedKeyframe(sampleKeyframes, 0.85, 1.25, null)?.id).toBe("kf_start");
    expect(findCrossedKeyframe(sampleKeyframes, 0.99, 1.05, "kf_start")).toBeUndefined();
    expect(findCrossedKeyframe(sampleKeyframes, 0.0, 5.0, null)).toBeUndefined();
  });

  it("groups nearby frames, infers labels, and renumbers CP labels chronologically", () => {
    expect(findNearbyKeyframe(sampleKeyframes, 4.53, 0.05)?.id).toBe("kf_cp1");
    expect(findNearbyKeyframe(sampleKeyframes, 4.7, 0.05)).toBeUndefined();

    expect(inferKeyframeLabel(sampleKeyframes, 6.0, "laser")).toBe("CP 2");
    expect(inferKeyframeLabel(sampleKeyframes, 0.5, "start-block")).toBe("TIME START");
    expect(inferKeyframeLabel(sampleKeyframes, 9.5, "stop-block")).toBe("TIME STOP");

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

  it("round-trips v2 annotator project JSON cleanly", () => {
    const v2Project = {
      version: 2 as const,
      courseName: "Iron Works",
      sourceFilename: "iron_works.mp4",
      fps: 30 as const,
      defaultFreezeDuration: 0.66,
      showHudOverlay: true,
      keyframes: sampleKeyframes,
      updatedAt: "2026-11-29T00:00:00.000Z",
    };

    const roundTrip = parseAnnotatorProject(v2Project);
    expect(roundTrip?.version).toBe(2);
    expect(roundTrip?.fps).toBe(30);
    expect(roundTrip?.keyframes).toHaveLength(sampleKeyframes.length);
    expect(roundTrip?.keyframes[1].shapes[0].type).toBe("laser");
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
    expect(uhd60.bitrate).toBe(45_000_000);

    const uhd30 = buildAvcCodecCandidates(2160, 3840, 30);
    expect(uhd30.codecs[0]).toBe("avc1.640033");
    expect(uhd30.bitrate).toBe(32_000_000);

    const hd60 = buildAvcCodecCandidates(1920, 1080, 60);
    expect(hd60.codecs[0]).toBe("avc1.64002a");
    expect(hd60.bitrate).toBe(20_000_000);

    const hd60Standard = buildAvcCodecCandidates(1920, 1080, 60, "standard");
    expect(hd60Standard.bitrate).toBe(9_000_000);

    const uhd60Standard = buildAvcCodecCandidates(3840, 2160, 60, "standard");
    expect(uhd60Standard.bitrate).toBe(22_000_000);

    const estStandardMb = estimateMp4SizeMb(1080, 1920, 3840, 60, 35, "standard");
    const estMasterMb = estimateMp4SizeMb(1080, 1920, 3840, 60, 35, "master");
    expect(estStandardMb).toBeLessThan(estMasterMb);
    expect(estStandardMb).toBeGreaterThanOrEqual(35);
    expect(estStandardMb).toBeLessThanOrEqual(42);

    expect(snapToStandardFps(23.976)).toBe(24);
    expect(snapToStandardFps(29.97)).toBe(30);
    expect(snapToStandardFps(59.94)).toBe(60);
    expect(formatResolutionTag(3840, 2160)).toBe("4K");
    expect(formatResolutionTag(2160, 3840)).toBe("4K");
    expect(formatResolutionTag(1920, 1080)).toBe("1080p");
  });

  it("assigns unified default captions per tool, supports simultaneous gate labels, and flips laser color + ON YOUR LEFT/RIGHT note together", () => {
    expect(getDefaultCaptionForTool("start-block")).toBe("TIME START");
    expect(getDefaultCaptionForTool("stop-block")).toBe("TIME STOP");
    expect(getDefaultCaptionForTool("laser-yellow")).toBe("ON YOUR LEFT");
    expect(getDefaultCaptionForTool("laser-red")).toBe("ON YOUR RIGHT");
    expect(getDefaultCaptionForTool("no-go")).toBe("NO-GO");
    expect(getDefaultCaptionForTool("arrow")).toBe("");

    // Legacy "PASS LEFT" upgrades cleanly on flip
    const flippedToRed = flipLaserShapeAndNote(sampleKeyframes[1], "sh_2");
    expect(flippedToRed.shapes[0].color).toBe("#ef4444");
    expect(flippedToRed.note).toBe("ON YOUR RIGHT");

    const flippedBack = flipLaserShapeAndNote(flippedToRed, "sh_2");
    expect(flippedBack.shapes[0].color).toBe("#facc15");
    expect(flippedBack.note).toBe("ON YOUR LEFT");

    // Non-laser shape should remain unchanged
    const untouched = flipLaserShapeAndNote(sampleKeyframes[1], "sh_3");
    expect(untouched).toEqual(sampleKeyframes[1]);

    // Simultaneous Gate Checkpoint: ON YOUR LEFT + ON YOUR RIGHT on the same freeze frame
    const mergedGateNote = mergeRuleCaption("ON YOUR LEFT", "ON YOUR RIGHT");
    expect(mergedGateNote).toBe("ON YOUR LEFT · ON YOUR RIGHT");
    expect(mergeRuleCaption("ON YOUR RIGHT", "ON YOUR LEFT")).toBe(
      "ON YOUR LEFT · ON YOUR RIGHT",
    );

    // Gate keyframe detection, neutral white badge accent, and orphaned laser caption cleanup
    const gateKf: AnnotatorKeyframe = {
      id: "kf_gate",
      time: 17.51,
      freezeDuration: 0.66,
      label: "CP 2",
      note: "ON YOUR LEFT · ON YOUR RIGHT",
      shapes: [
        {
          id: "sh_left",
          type: "laser",
          points: [
            { x: 0.45, y: 0.1 },
            { x: 0.45, y: 0.8 },
          ],
          color: "#facc15",
          strokeScale: 4,
        },
        {
          id: "sh_right",
          type: "laser",
          points: [
            { x: 0.52, y: 0.1 },
            { x: 0.52, y: 0.8 },
          ],
          color: "#ef4444",
          strokeScale: 4,
        },
      ],
    };
    expect(isGateKeyframe(gateKf)).toBe(true);
    expect(getKeyframeAccentColor(gateKf)).toBe("#ffffff");
    expect(
      removeOrphanedLaserCaption(
        gateKf.note,
        [gateKf.shapes[0]],
        gateKf.shapes[1],
      ),
    ).toBe("ON YOUR LEFT");
  });

  it("auto-matches course names from messy athlete clip filenames", () => {
    const courses = ["Iron Works", "Harbourfront", "Tivoli Gardens", "Navfac", "C4C"];
    expect(matchCourseNameFromFilename("leon-iron-works.mp4", courses)).toBe("Iron Works");
    expect(matchCourseNameFromFilename("joey_harbourfront1_4k.MOV", courses)).toBe("Harbourfront");
    expect(matchCourseNameFromFilename("taylor-navfac.mp4", courses)).toBe("Navfac");
    expect(matchCourseNameFromFilename("Tivoli_Gardens.mp4", courses)).toBe("Tivoli Gardens");
    expect(matchCourseNameFromFilename("IMG_4821.MOV", courses)).toBeNull();
  });

  it("resolves trim bounds and flags expected checkpoint mismatches & out-of-trim markers in QA", () => {
    expect(resolveTrimBounds(10, 2, 8)).toEqual({ startSec: 2, endSec: 8 });
    expect(resolveTrimBounds(10, -5, 99)).toEqual({ startSec: 0, endSec: 10 });
    expect(parseExpectedCheckpointCount("4 CPs")).toBe(4);
    expect(parseExpectedCheckpointCount(3)).toBe(3);
    expect(parseExpectedCheckpointCount("0")).toBeNull();

    // Trimming 2.0..9.0 excludes kf_start (1.0s), leaving 7.0s clip + 2 freezes (1.32s) = 8.32s
    expect(computeOutputDuration(10, sampleKeyframes, 2.0, 9.0)).toBeCloseTo(8.32, 2);

    const qa = evaluateRulesQa(sampleKeyframes, 10, {
      expectedCheckpoints: 3,
      trimStart: 2.0,
      trimEnd: 9.0,
    });
    expect(qa.checkpointCount).toBe(1);
    expect(qa.expectedCheckpoints).toBe(3);
    expect(qa.checkpointMismatch).toBe(true);
    expect(qa.outsideTrimCount).toBe(1);
    expect(qa.outputDurationSec).toBeCloseTo(8.32, 2);
  });

  it("tracks Live Running Split Clock transitions across pre, running, frozen, and finished states", () => {
    expect(computeLiveRunClock(0.5, sampleKeyframes, false)).toEqual({
      visible: true,
      elapsedSec: 0,
      state: "pre",
    });
    const midRun = computeLiveRunClock(4.5, sampleKeyframes, false);
    expect(midRun.state).toBe("running");
    expect(midRun.elapsedSec).toBeCloseTo(3.5, 3);

    const frozen = computeLiveRunClock(4.5, sampleKeyframes, true);
    expect(frozen.state).toBe("frozen");
    expect(frozen.elapsedSec).toBeCloseTo(3.5, 3);

    const finished = computeLiveRunClock(9.5, sampleKeyframes, false);
    expect(finished.state).toBe("finished");
    expect(finished.elapsedSec).toBeCloseTo(7.2, 3);
  });

  it("computes eased intro/outro freeze animation states with steady middle hold", () => {
    const start = computeFreezeAnimState(0, 0.66);
    expect(start.intro).toBe(0);
    expect(start.combined).toBe(0);

    const mid = computeFreezeAnimState(0.33, 0.66);
    expect(mid.intro).toBe(1);
    expect(mid.outro).toBe(1);
    expect(mid.combined).toBe(1);

    const nearEnd = computeFreezeAnimState(0.64, 0.66);
    expect(nearEnd.intro).toBe(1);
    expect(nearEnd.outro).toBeLessThan(1);
    expect(nearEnd.outro).toBeGreaterThan(0);
  });

  it("hit-tests curved arrow midpoints, curved Bezier bodies, and polygon edge vertex insertion", () => {
    // Straight arrow sh_3 goes (0.3, 0.5) -> (0.5, 0.5), midpoint (0.4, 0.5)
    const midHit = hitTestArrowCurveMidpoint(
      { x: 0.402, y: 0.502 },
      sampleKeyframes[1],
      1000,
      1000,
      16,
    );
    expect(midHit?.shapeId).toBe("sh_3");
    expect(midHit?.midpoint.x).toBeCloseTo(0.4, 4);

    // Curved 3-pt arrow body hit-test near the apex of the arc
    const curvedKf: AnnotatorKeyframe = {
      ...sampleKeyframes[1],
      shapes: [
        {
          id: "sh_curve",
          type: "arrow",
          points: [
            { x: 0.2, y: 0.5 },
            { x: 0.5, y: 0.2 },
            { x: 0.8, y: 0.5 },
          ],
          color: "#ffffff",
          strokeScale: 4,
        },
      ],
    };
    // At t=0.5, Q(0.5) = (0.5, 0.35)
    expect(
      hitTestKeyframeShapeBody({ x: 0.5, y: 0.35 }, curvedKf, 1000, 1000, 14),
    ).toBe("sh_curve");

    // Polygon edge insert on top edge of sh_1: (0.1,0.2) -> (0.3,0.2)
    const edgeHit = hitTestPolygonEdgeForInsert(
      { x: 0.2, y: 0.203 },
      sampleKeyframes[0],
      1000,
      1000,
      14,
    );
    expect(edgeHit?.shapeId).toBe("sh_1");
    expect(edgeHit?.insertIndex).toBe(1);
    const inserted = insertShapeVertex(
      sampleKeyframes[0].shapes[0],
      edgeHit!.insertIndex,
      edgeHit!.point,
    );
    expect(inserted.points).toHaveLength(5);
    expect(inserted.points[1].x).toBeCloseTo(0.2, 2);
  });

  it("round-trips trim bounds, broadcast preferences, and polygon/restore masks in v2 projects", () => {
    const raw = {
      version: 2,
      courseName: "Iron Works",
      sourceFilename: "leon-iron-works.mp4",
      fps: 60,
      defaultFreezeDuration: 0.66,
      showHudOverlay: true,
      showLiveTimer: true,
      freezeSfx: false,
      verticalSafeHud: true,
      trimStart: 1.25,
      trimEnd: 8.75,
      keyframes: [
        {
          ...sampleKeyframes[1],
          masks: [
            {
              id: "mk_poly",
              mode: "polygon",
              restore: true,
              radiusScale: 5,
              points: [
                { x: 0.3, y: 0.3 },
                { x: 0.4, y: 0.3 },
                { x: 0.4, y: 0.5 },
              ],
            },
          ],
        },
      ],
      updatedAt: "2026-11-30T01:00:00.000Z",
    };
    const parsed = parseAnnotatorProject(raw);
    expect(parsed?.trimStart).toBe(1.25);
    expect(parsed?.trimEnd).toBe(8.75);
    expect(parsed?.showLiveTimer).toBe(true);
    expect(parsed?.freezeSfx).toBe(false);
    expect(parsed?.verticalSafeHud).toBe(true);
    expect(parsed?.keyframes[0].masks?.[0].mode).toBe("polygon");
    expect(parsed?.keyframes[0].masks?.[0].restore).toBe(true);
  });

  it("builds clamped 4-corner quads from single drag gestures in any direction and exposes GO OVER / GO UNDER quick-rule captions, flipping, and multi-accent gates", () => {
    expect(QUICK_RULE_CAPTIONS).toEqual([
      "ON YOUR LEFT",
      "ON YOUR RIGHT",
      "GO OVER",
      "GO UNDER",
      "NO-GO",
    ]);

    expect(getRuleTokenAccentColor("GO OVER")).toBe("#f97316");
    expect(getRuleTokenAccentColor("GO UNDER")).toBe("#38bdf8");
    expect(mergeRuleCaption("GO UNDER", "GO OVER")).toBe("GO OVER · GO UNDER");

    const overKf: AnnotatorKeyframe = {
      id: "kf_over",
      time: 3.1,
      freezeDuration: 1.0,
      label: "CP 2",
      note: "GO OVER",
      shapes: [
        {
          id: "sh_over",
          type: "laser",
          points: [
            { x: 0.2, y: 0.5 },
            { x: 0.8, y: 0.5 },
          ],
          color: "#f97316",
          strokeScale: 4,
        },
      ],
    };
    const flippedUnder = flipLaserShapeAndNote(overKf, "sh_over");
    expect(flippedUnder.shapes[0].color).toBe("#38bdf8");
    expect(flippedUnder.note).toBe("GO UNDER");
    const flippedBack = flipLaserShapeAndNote(flippedUnder, "sh_over");
    expect(flippedBack.shapes[0].color).toBe("#f97316");
    expect(flippedBack.note).toBe("GO OVER");

    const windowGateKf: AnnotatorKeyframe = {
      ...overKf,
      note: "GO OVER · GO UNDER",
      shapes: [
        ...overKf.shapes,
        {
          id: "sh_under",
          type: "laser",
          points: [
            { x: 0.2, y: 0.3 },
            { x: 0.8, y: 0.3 },
          ],
          color: "#38bdf8",
          strokeScale: 4,
        },
      ],
    };
    expect(isGateKeyframe(windowGateKf)).toBe(true);
    expect(getKeyframeLaserAccents(windowGateKf)).toEqual([
      "#f97316",
      "#38bdf8",
    ]);

    const quad = buildAxisAlignedQuad(
      { x: 0.8, y: 0.9 },
      { x: 0.2, y: -0.1 },
    );
    expect(quad).toEqual([
      { x: 0.2, y: 0 },
      { x: 0.8, y: 0 },
      { x: 0.8, y: 0.9 },
      { x: 0.2, y: 0.9 },
    ]);
  });

  it("renders HUD labels and finished run timer as white text on black cards with color highlight stripes", () => {
    const createMockCtx = () => {
      const textDraws: Array<{ text: string; fillStyle: unknown }> = [];
      const rectFills: Array<{
        w: number;
        h: number;
        fillStyle: unknown;
      }> = [];
      const pathFills: Array<{ fillStyle: unknown }> = [];
      const arcs: Array<{
        r: number;
        fillStyle?: unknown;
      }> = [];
      let lastArcR = 0;

      const ctx = {
        fillStyle: "#000000" as unknown,
        strokeStyle: "#000000" as unknown,
        shadowColor: "transparent",
        shadowBlur: 0,
        shadowOffsetX: 0,
        shadowOffsetY: 0,
        lineWidth: 1,
        lineCap: "round",
        lineJoin: "round",
        globalAlpha: 1,
        font: "16px sans-serif",
        textBaseline: "middle",
        textAlign: "left",
        save: () => {},
        restore: () => {},
        beginPath: () => {},
        closePath: () => {},
        moveTo: () => {},
        lineTo: () => {},
        arcTo: () => {},
        quadraticCurveTo: () => {},
        arc: (_x: number, _y: number, r: number) => {
          lastArcR = r;
          arcs.push({ r });
        },
        rect: () => {},
        clip: () => {},
        setLineDash: () => {},
        stroke: () => {},
        fill: () => {
          pathFills.push({ fillStyle: ctx.fillStyle });
          if (arcs.length > 0 && arcs[arcs.length - 1].r === lastArcR) {
            arcs[arcs.length - 1].fillStyle = ctx.fillStyle;
          }
        },
        fillRect: (_x: number, _y: number, w: number, h: number) => {
          rectFills.push({ w, h, fillStyle: ctx.fillStyle });
        },
        fillText: (text: string) => {
          textDraws.push({ text, fillStyle: ctx.fillStyle });
        },
        measureText: (text: string) => ({ width: text.length * 9 }),
        createLinearGradient: () => ({
          addColorStop: () => {},
        }),
      };

      return {
        ctx: ctx as unknown as CanvasRenderingContext2D,
        textDraws,
        rectFills,
        pathFills,
        arcs,
      };
    };

    // 1. TIME START block: black card backdrop, pure white text, narrow green (#22c55e) left stripe
    const startMock = createMockCtx();
    renderHudBannerToCanvas(
      startMock.ctx,
      {
        id: "kf_s",
        time: 1.0,
        freezeDuration: 1.0,
        label: "TIME START",
        note: "TIME START",
        shapes: sampleKeyframes[0].shapes,
      },
      1280,
      720,
      "Iron Works",
    );
    expect(
      startMock.pathFills.some((f) => f.fillStyle === "rgba(6, 7, 10, 0.94)"),
    ).toBe(true);
    expect(
      startMock.pathFills.some((f) => f.fillStyle === "rgba(6, 7, 10, 0.92)"),
    ).toBe(true);
    expect(
      startMock.textDraws.find((t) => t.text === "TIME START")?.fillStyle,
    ).toBe("#ffffff");
    expect(
      startMock.textDraws.find((t) => t.text === "IRON WORKS")?.fillStyle,
    ).toBe("#ffffff");
    // Green accent is strictly a slim highlight bar (width <= 12px at 720p), never a wide text box
    const greenStripes = startMock.rectFills.filter(
      (r) => r.fillStyle === "#22c55e",
    );
    expect(greenStripes.length).toBe(1);
    expect(greenStripes[0].w).toBeLessThanOrEqual(12);

    // 2. Dual-laser Gate CP: split #facc15 + #ef4444 left stripe + per-token color indicators + pure white text
    const gateMock = createMockCtx();
    renderHudBannerToCanvas(
      gateMock.ctx,
      {
        id: "kf_gate",
        time: 2.5,
        freezeDuration: 1.0,
        label: "CP 1",
        note: "ON YOUR LEFT • ON YOUR RIGHT",
        shapes: [
          {
            id: "l_y",
            type: "laser",
            points: [
              { x: 0.2, y: 0.2 },
              { x: 0.2, y: 0.8 },
            ],
            color: "#facc15",
            strokeScale: 4,
          },
          {
            id: "l_r",
            type: "laser",
            points: [
              { x: 0.6, y: 0.2 },
              { x: 0.6, y: 0.8 },
            ],
            color: "#ef4444",
            strokeScale: 4,
          },
        ],
      },
      1280,
      720,
    );
    expect(gateMock.textDraws.map((t) => t.text)).toEqual([
      "CP 1",
      "ON YOUR LEFT",
      "ON YOUR RIGHT",
    ]);
    expect(gateMock.textDraws.every((t) => t.fillStyle === "#ffffff")).toBe(
      true,
    );
    expect(
      gateMock.rectFills.some((r) => r.fillStyle === "#facc15" && r.w <= 12),
    ).toBe(true);
    expect(
      gateMock.rectFills.some((r) => r.fillStyle === "#ef4444" && r.w <= 12),
    ).toBe(true);
    expect(gateMock.pathFills.some((f) => f.fillStyle === "#facc15")).toBe(
      true,
    );
    expect(gateMock.pathFills.some((f) => f.fillStyle === "#ef4444")).toBe(
      true,
    );

    // 3. Live Run Timer: stays on obsidian-black card with traffic-light highlight stripe (White 0.00 -> Green Start -> Red Stop)
    const preTimerMock = createMockCtx();
    renderLiveRunTimerToCanvas(preTimerMock.ctx, 1280, 720, {
      elapsedSec: 0,
      state: "pre",
    });
    expect(
      preTimerMock.rectFills.some((r) => r.fillStyle === "#ffffff" && r.w <= 12),
    ).toBe(true);

    const runTimerMock = createMockCtx();
    renderLiveRunTimerToCanvas(runTimerMock.ctx, 1280, 720, {
      elapsedSec: 5.12,
      state: "running",
    });
    expect(
      runTimerMock.rectFills.some((r) => r.fillStyle === "#22c55e" && r.w <= 12),
    ).toBe(true);

    const timerMock = createMockCtx();
    renderLiveRunTimerToCanvas(timerMock.ctx, 1280, 720, {
      courseName: "Iron Works",
      elapsedSec: 14.28,
      state: "finished",
    });
    expect(
      timerMock.pathFills.some((f) => f.fillStyle === "rgba(6, 7, 10, 0.92)"),
    ).toBe(true);
    expect(
      timerMock.pathFills.some((f) =>
        String(f.fillStyle).includes("22, 163, 74"),
      ),
    ).toBe(false);
    expect(
      timerMock.rectFills.some((r) => r.fillStyle === "#ef4444" && r.w <= 12),
    ).toBe(true);
    expect(
      timerMock.textDraws.find((t) => t.text === "14.28")?.fillStyle,
    ).toBe("#ffffff");

    // 4. Subtle endpoint micro-caps & resting vertex handles (expanding only on hover)
    const laserShape = sampleKeyframes[1].shapes[0];
    const exportCapsMock = createMockCtx();
    renderShapeToCanvas(exportCapsMock.ctx, laserShape, 1280, 720, {
      showHandles: false,
    });
    // Laser exported micro-caps stay subtle (<= 2.5px at 720p, strokeScale 4)
    expect(exportCapsMock.arcs).toHaveLength(2);
    expect(exportCapsMock.arcs[0].r).toBeLessThanOrEqual(2.5);

    const restHandlesMock = createMockCtx();
    renderShapeToCanvas(restHandlesMock.ctx, laserShape, 1280, 720, {
      showHandles: true,
      hoveredPointIndex: null,
    });
    const restingHandleRadii = restHandlesMock.arcs.slice(2).map((a) => a.r);
    expect(restingHandleRadii).toHaveLength(2);
    expect(restingHandleRadii[0]).toBeLessThan(3.6);

    const hoverHandlesMock = createMockCtx();
    renderShapeToCanvas(hoverHandlesMock.ctx, laserShape, 1280, 720, {
      showHandles: true,
      hoveredPointIndex: 0,
    });
    const hoveredHandleRadii = hoverHandlesMock.arcs.slice(2).map((a) => a.r);
    expect(hoveredHandleRadii[0]).toBeGreaterThan(restingHandleRadii[0] * 1.5);
  });

  it("shifts touch vertices upward (-38px CSS) for visible Hold-Slide-Release targeting and allows bottom-edge reach", () => {
    const rect = { left: 0, top: 100, width: 360, height: 240 };
    // 16:9 video inside 360x240 stage -> rendered 360x202.5, vertical letterbox offsetY = 18.75px
    const direct = clientToNormalizedPoint(180, 220, rect, 1920, 1080);
    const touchOffset = computeTouchOffsetNormalizedPoint(
      180,
      220,
      rect,
      1920,
      1080,
      -38,
      true,
    );
    expect(direct).not.toBeNull();
    expect(touchOffset).not.toBeNull();
    expect(touchOffset!.x).toBeCloseTo(0.5, 4);
    expect(touchOffset!.y).toBeCloseTo(direct!.y - 38 / 202.5, 4);

    // Thumb sliding 30px below bottom video border still reaches y = 1.0 cleanly
    const bottomReach = computeTouchOffsetNormalizedPoint(
      180,
      100 + 18.75 + 202.5 + 30,
      rect,
      1920,
      1080,
      -38,
      true,
    );
    expect(bottomReach).not.toBeNull();
    expect(bottomReach!.y).toBeGreaterThan(0.95);

    // Far outside frame rejects cleanly
    expect(
      computeTouchOffsetNormalizedPoint(180, 620, rect, 1920, 1080, -38, true),
    ).toBeNull();
  });

  it("stamps ready-to-pull 4-corner perspective blocks and 2-point lasers/arrows clamped within [0..1]", () => {
    const startPts = buildDefaultStampedShapePoints("start-block");
    expect(startPts).toHaveLength(4);
    // Perspective trapezoid: bottom edge wider than top edge
    expect(startPts[1].x - startPts[0].x).toBeLessThan(
      startPts[2].x - startPts[3].x,
    );
    expect(
      startPts.every((p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1),
    ).toBe(true);

    const laserPts = buildDefaultStampedShapePoints("laser", { x: 0.99, y: 0.02 });
    expect(laserPts).toHaveLength(2);
    expect(
      laserPts.every((p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1),
    ).toBe(true);

    const arrowPts = buildDefaultStampedShapePoints("arrow");
    expect(arrowPts).toHaveLength(2);
    expect(arrowPts[1].x).toBeGreaterThan(arrowPts[0].x);
  });

  it("corner-pins the 3x touch magnifier loupe opposite the active hand and draws the clean-plate landing reticle", () => {
    const createLoupeCtx = () => {
      const arcs: Array<{ x: number; y: number; r: number }> = [];
      const drawImages: Array<{ src: unknown }> = [];
      const ctx = {
        fillStyle: "",
        strokeStyle: "",
        lineWidth: 1,
        shadowColor: "",
        shadowBlur: 0,
        save: () => {},
        restore: () => {},
        beginPath: () => {},
        moveTo: () => {},
        lineTo: () => {},
        arc: (x: number, y: number, r: number) => {
          arcs.push({ x, y, r });
        },
        clip: () => {},
        fill: () => {},
        stroke: () => {},
        fillRect: () => {},
        drawImage: (src: unknown) => {
          drawImages.push({ src });
        },
      };
      return {
        ctx: ctx as unknown as CanvasRenderingContext2D,
        arcs,
        drawImages,
      };
    };

    const mainCanvas = { id: "main" } as unknown as HTMLCanvasElement;
    const cleanCanvas = { id: "clean" } as unknown as HTMLCanvasElement;

    // Cursor on left half (x = 0.22) -> loupe pins to top-right (lx > 640, ly < 200)
    const leftHand = createLoupeCtx();
    renderMagnifierLoupeToCanvas(
      leftHand.ctx,
      mainCanvas,
      { x: 0.22, y: 0.65 },
      1280,
      720,
      "#22c55e",
      {
        isTouch: true,
        cleanSource: cleanCanvas,
        drawTargetReticle: true,
      },
    );
    expect(leftHand.drawImages[0]?.src).toBe(cleanCanvas);
    // Reticle arc drawn at cursorPoint (0.22 * 1280 = 281.6, 0.65 * 720 = 468)
    expect(
      leftHand.arcs.some(
        (a) => Math.abs(a.x - 281.6) < 1 && Math.abs(a.y - 468) < 1,
      ),
    ).toBe(true);
    // Loupe bezel arc pinned to top-right
    const rightPinnedLoupe = leftHand.arcs.find((a) => a.r >= 66);
    expect(rightPinnedLoupe).toBeDefined();
    expect(rightPinnedLoupe!.x).toBeGreaterThan(1280 * 0.75);
    expect(rightPinnedLoupe!.y).toBeLessThan(720 * 0.3);

    // Cursor on right half (x = 0.78) -> loupe flips cleanly to top-left
    const rightHand = createLoupeCtx();
    renderMagnifierLoupeToCanvas(
      rightHand.ctx,
      mainCanvas,
      { x: 0.78, y: 0.65 },
      1280,
      720,
      "#facc15",
      {
        isTouch: true,
        cleanSource: cleanCanvas,
        drawTargetReticle: false,
      },
    );
    const leftPinnedLoupe = rightHand.arcs.find((a) => a.r >= 66);
    expect(leftPinnedLoupe).toBeDefined();
    expect(leftPinnedLoupe!.x).toBeLessThan(1280 * 0.25);
    expect(leftPinnedLoupe!.y).toBeLessThan(720 * 0.3);
  });

  it("round-trips AnnotatorProjectV2 through compact URL-hash proposal tokens (#draft=asr2...)", () => {
    const original = {
      version: 2 as const,
      courseName: "Tivoli Quad Sprint",
      sourceFilename: "student_proposal.MOV",
      fps: 30 as const,
      defaultFreezeDuration: 1.25,
      trimStart: 0.84,
      trimEnd: 14.52,
      showHudOverlay: true,
      autoCaptions: false,
      showLiveTimer: true,
      freezeSfx: false,
      verticalSafeHud: true,
      updatedAt: "2026-12-22T02:00:00.000Z",
      keyframes: [
        ...sampleKeyframes,
        {
          id: "kf_masked",
          time: 7.45,
          freezeDuration: 1.0,
          label: "CP 2",
          note: "NO-GO",
          shapes: [
            {
              id: "sh_ng",
              type: "no-go" as const,
              color: "#ef4444",
              strokeScale: 5,
              points: [
                { x: 0.3, y: 0.5 },
                { x: 0.6, y: 0.5 },
                { x: 0.62, y: 0.72 },
                { x: 0.28, y: 0.72 },
              ],
            },
          ],
          masks: [
            {
              id: "mk_brush",
              radiusScale: 6,
              points: [
                { x: 0.42, y: 0.55 },
                { x: 0.46, y: 0.58 },
              ],
            },
            {
              id: "mk_poly_restore",
              radiusScale: 4,
              mode: "polygon" as const,
              restore: true,
              points: [
                { x: 0.31, y: 0.51 },
                { x: 0.36, y: 0.51 },
                { x: 0.35, y: 0.58 },
              ],
            },
          ],
        },
      ],
    };

    const token = encodeAnnotatorDraftParam(original);
    expect(token.startsWith("asr2.")).toBe(true);

    // Accepts bare token, `#draft=...` hash, and full deep-link URL
    const fromFullUrl = decodeAnnotatorDraftParam(
      `https://apexspeedrun.com/lab?tool=checkpoints#draft=${encodeURIComponent(token)}`,
    );
    expect(fromFullUrl).not.toBeNull();
    expect(fromFullUrl!.courseName).toBe("Tivoli Quad Sprint");
    expect(fromFullUrl!.sourceFilename).toBe("student_proposal.MOV");
    expect(fromFullUrl!.fps).toBe(30);
    expect(fromFullUrl!.defaultFreezeDuration).toBeCloseTo(1.25, 4);
    expect(fromFullUrl!.trimStart).toBeCloseTo(0.84, 4);
    expect(fromFullUrl!.trimEnd).toBeCloseTo(14.52, 4);
    expect(fromFullUrl!.showHudOverlay).toBe(true);
    expect(fromFullUrl!.autoCaptions).toBe(false);
    expect(fromFullUrl!.showLiveTimer).toBe(true);
    expect(fromFullUrl!.freezeSfx).toBe(false);
    expect(fromFullUrl!.verticalSafeHud).toBe(true);
    expect(fromFullUrl!.keyframes).toHaveLength(4);
    expect(fromFullUrl!.keyframes[2].masks).toHaveLength(2);
    expect(fromFullUrl!.keyframes[2].masks?.[1].mode).toBe("polygon");
    expect(fromFullUrl!.keyframes[2].masks?.[1].restore).toBe(true);

    // Rejects malformed / tampered tokens safely
    expect(decodeAnnotatorDraftParam("")).toBeNull();
    expect(decodeAnnotatorDraftParam("#draft=asr1.invalid")).toBeNull();
    expect(decodeAnnotatorDraftParam("asr2.%%%not_base64%%%")).toBeNull();
  });

  it("places 1-click vertical sky-laser checkpoints for Yellow & Red tools, extends beams out of the top of the frame, and keeps base drags vertical", () => {
    expect(isVerticalSkyLaserTool("laser-yellow")).toBe(true);
    expect(isVerticalSkyLaserTool("laser-red")).toBe(true);
    expect(isVerticalSkyLaserTool("laser-orange")).toBe(false);
    expect(isVerticalSkyLaserTool("laser-blue")).toBe(false);
    expect(isVerticalSkyLaserTool("arrow")).toBe(false);

    const pts = buildVerticalSkyLaserPoints({ x: 0.37, y: 0.78 });
    expect(pts).toEqual([
      { x: 0.37, y: 0.78 },
      { x: 0.37, y: 0 },
    ]);
    expect(isVerticalSkyLaserShape({ type: "laser", points: pts })).toBe(true);

    // 1-tap Stamp with laser-yellow or laser-red produces a vertical sky laser too
    const stampedSky = buildDefaultStampedShapePoints(
      "laser",
      { x: 0.64, y: 0.81 },
      "laser-yellow",
    );
    expect(stampedSky).toEqual([
      { x: 0.64, y: 0.81 },
      { x: 0.64, y: 0 },
    ]);

    // Dragging the base corner (pointIndex 0) slides the vertical beam horizontally
    const skyShape = {
      id: "sh_sky",
      type: "laser" as const,
      color: "#facc15",
      strokeScale: 4,
      points: pts,
    };
    expect(applyDraggedShapeVertex(skyShape, 0, { x: 0.52, y: 0.66 })).toEqual([
      { x: 0.52, y: 0.66 },
      { x: 0.52, y: 0 },
    ]);

    // Dragging the mid-beam tilt handle (pointIndex 1) projects an infinite sky ray to the frame boundary (never a chopped stub!)
    const tiltedPts = applyDraggedShapeVertex(
      skyShape,
      1,
      { x: 0.47, y: 0.39 },
      1080,
      1920,
    );
    expect(tiltedPts[0]).toEqual({ x: 0.37, y: 0.78 });
    expect(tiltedPts[1].y).toBe(0);
    expect(tiltedPts[1].x).toBeCloseTo(0.57, 4);
    expect(isSkyLaserShape({ type: "laser", points: tiltedPts })).toBe(true);
    expect(isVerticalSkyLaserShape({ type: "laser", points: tiltedPts })).toBe(
      false,
    );

    // Moving the base anchor (pointIndex 0) on a tilted sky laser preserves its exact tilt angle
    const tiltedShape = { ...skyShape, points: tiltedPts };
    const shiftedTilted = applyDraggedShapeVertex(tiltedShape, 0, {
      x: 0.42,
      y: 0.78,
    });
    expect(shiftedTilted[0]).toEqual({ x: 0.42, y: 0.78 });
    expect(shiftedTilted[1].y).toBe(0);
    expect(shiftedTilted[1].x).toBeCloseTo(0.62, 4);

    // Wide-angle perspective near right edge exits right wall (x = 1) at true angle instead of bending at y = 0
    const rightEdgeRay = buildSkyLaserPoints(
      { x: 0.88, y: 0.7 },
      { x: 0.96, y: 0.5 },
      { canvasW: 1080, canvasH: 1920 },
    );
    expect(rightEdgeRay[0]).toEqual({ x: 0.88, y: 0.7 });
    expect(rightEdgeRay[1].x).toBe(1);
    expect(rightEdgeRay[1].y).toBeCloseTo(0.4, 4);
    expect(isSkyLaserShape({ type: "laser", points: rightEdgeRay })).toBe(true);

    // Dragging DOWN a wall edge during initial placement inverts anchor to lower corner automatically
    const downTrace = buildSkyLaserPoints(
      { x: 0.5, y: 0.4 },
      { x: 0.45, y: 0.8 },
      { canvasW: 1080, canvasH: 1920, allowInvertAnchor: true },
    );
    expect(downTrace[0]).toEqual({ x: 0.45, y: 0.8 });
    expect(downTrace[1].y).toBe(0);
    expect(downTrace[1].x).toBeCloseTo(0.55, 4);

    // Magnetic ±1.4° vertical snap detent snaps subtle near-vertical drags back to 0° plumb (unless Shift bypasses)
    const snappedPlumb = buildSkyLaserPoints(
      { x: 0.5, y: 0.8 },
      { x: 0.503, y: 0.4 },
      { canvasW: 1080, canvasH: 1920 },
    );
    expect(snappedPlumb).toEqual([
      { x: 0.5, y: 0.8 },
      { x: 0.5, y: 0 },
    ]);
    const unsnappedMicroTilt = buildSkyLaserPoints(
      { x: 0.5, y: 0.8 },
      { x: 0.503, y: 0.4 },
      { canvasW: 1080, canvasH: 1920, snapVerticalDeg: 0 },
    );
    expect(unsnappedMicroTilt[1].x).toBeGreaterThan(0.5);

    // Mid-beam tilt handle sits comfortably inside the viewport along the ray (never buried at y = 0)
    const tiltHandleNorm = resolveShapeHandleNormalizedPoint(
      skyShape,
      1,
      720,
      1280,
    );
    expect(tiltHandleNorm.x).toBeCloseTo(0.37, 4);
    expect(tiltHandleNorm.y).toBeGreaterThan(0.35);
    expect(tiltHandleNorm.y).toBeLessThan(0.72);

    // Whole-body drag allows moving the base anchor UP even though points[1].y === 0
    expect(
      applyTranslatedShapePoints(
        pts,
        { x: 0.37, y: 0.5 },
        { x: 0.45, y: 0.35 },
        "laser",
      ),
    ).toEqual([
      { x: 0.45, y: 0.63 },
      { x: 0.45, y: 0 },
    ]);

    // Canvas rendering bleeds top y=0 sky endpoint above y < 0 and omits the top endpoint micro-cap
    const lineTos: Array<{ x: number; y: number }> = [];
    const arcs: Array<{ x: number; y: number }> = [];
    const mockCtx = {
      globalAlpha: 1,
      lineCap: "round",
      lineJoin: "round",
      strokeStyle: "",
      fillStyle: "",
      lineWidth: 1,
      shadowBlur: 0,
      shadowColor: "",
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: (x: number, y: number) => {
        lineTos.push({ x, y });
      },
      stroke: () => {},
      fill: () => {},
      arc: (x: number, y: number) => {
        arcs.push({ x, y });
      },
      setLineDash: () => {},
    } as unknown as CanvasRenderingContext2D;

    renderShapeToCanvas(mockCtx, skyShape, 1080, 1920);
    expect(lineTos.some((pt) => pt.y < 0)).toBe(true);
    // Only 1 base micro-cap is drawn inside frame (top off-frame cap is omitted)
    expect(arcs).toHaveLength(1);
    expect(arcs[0].y).toBeCloseTo(0.78 * 1920, 1);
  });
});

