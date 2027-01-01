import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { shouldTriggerKeyframeOnSample } from "../annotator-export";
import {
  type AnnotatorKeyframe,
  anchorTimestampToPresentedFrame,
  buildSeededKeyframesFromTimingMarks,
  computeUntrimmedDeadAirSec,
  evaluateRulesQa,
  inferKeyframeLabel,
  isMidCourseCheckpointKeyframe,
  stepPresentedFrameTime,
} from "../annotator-utils";

describe("SPEED-169: Checkpoints Frame-Exact Export Lock & Start-Line Boundary Laser QA", () => {
  it("matches keyframes across the full [sampleTs, nextSampleTs) presentation interval instead of shifting late-half pauses +1 frame", () => {
    const dur30 = 1 / 30;
    const frame444 = 444 / 30; // 14.800000s
    const frame445 = 445 / 30; // 14.8333333...s
    const frame446 = 446 / 30; // 14.8666667...s

    // Pause or scrub 80% through Frame 444 (previously failed sampleTs + 0.5*dur and froze on Frame 445!)
    const pausedLateInFrame444 = frame444 + dur30 * 0.8; // 14.826667s
    expect(
      shouldTriggerKeyframeOnSample(
        pausedLateInFrame444,
        frame444,
        frame445,
        dur30,
      ),
    ).toBe(true);

    // Pause right at the start or 20% interior of Frame 445
    const anchoredInFrame445 = frame445 + 0.002;
    expect(
      shouldTriggerKeyframeOnSample(
        anchoredInFrame445,
        frame444,
        frame445,
        dur30,
      ),
    ).toBe(false);
    expect(
      shouldTriggerKeyframeOnSample(
        anchoredInFrame445,
        frame445,
        frame446,
        dur30,
      ),
    ).toBe(true);

    // Legacy .toFixed(4) repeating-third truncation (14.833333... -> 14.8333, 33.3µs below PTS_445)
    // must NOT prematurely trigger on Frame 444; it must trigger cleanly on Frame 445.
    const legacyTruncated445 = Number(frame445.toFixed(4)); // 14.8333
    expect(
      shouldTriggerKeyframeOnSample(
        legacyTruncated445,
        frame444,
        frame445,
        dur30,
      ),
    ).toBe(false);
    expect(
      shouldTriggerKeyframeOnSample(
        legacyTruncated445,
        frame445,
        frame446,
        dur30,
      ),
    ).toBe(true);
  });

  it("handles VFR / B-frame presentation spans and final-sample flushes accurately", () => {
    // VFR frame held for 2x nominal duration (e.g. dropped frame on mobile camera):
    // sample.duration metadata says 33.3ms, actual nextSampleTs is 66.7ms later.
    const sampleTs = 10.0;
    const nominalDur = 1 / 30;
    const nextSampleTs = 10.066667;
    const pausedDuringHeldVfrFrame = 10.048;

    expect(
      shouldTriggerKeyframeOnSample(
        pausedDuringHeldVfrFrame,
        sampleTs,
        nextSampleTs,
        nominalDur,
      ),
    ).toBe(true);

    // Final sample in clip/trim window (nextSampleTs = null)
    expect(
      shouldTriggerKeyframeOnSample(34.825, 34.8, null, nominalDur),
    ).toBe(true);
  });

  it("anchors audio-overrun pause timestamps back onto the currently painted video frame", () => {
    // Student sees Frame 444 (mediaTime = 14.800000s) painted on screen,
    // while audio/master clock advanced video.currentTime 48ms ahead into Frame 445 (14.848s — past 50% of Frame 445, which previously jumped 2 frames to Frame 446!).
    const paintedFrame444 = 14.8;
    const overrunCurrentTime = 14.848;
    const anchored = anchorTimestampToPresentedFrame(
      overrunCurrentTime,
      paintedFrame444,
      30,
      39.57,
    );

    // Must land safely inside Frame 444 [14.800000, 14.833333)
    expect(anchored).toBeGreaterThanOrEqual(14.8);
    expect(anchored).toBeLessThan(14.81);
    expect(
      shouldTriggerKeyframeOnSample(anchored, 14.8, 445 / 30, 1 / 30),
    ).toBe(true);

    // Repeating-third frame PTS (14.833333s) never underflows below PTS_445
    const anchoredThird = anchorTimestampToPresentedFrame(
      14.855,
      445 / 30,
      30,
      39.57,
    );
    expect(anchoredThird).toBeGreaterThan(445 / 30);
    expect(anchoredThird).toBeLessThan(446 / 30);

    // Stale presentedMediaTime (>3.5 frames away after manual jump) falls back to rawVideoTime at 6-decimal precision
    const fallback = anchorTimestampToPresentedFrame(22.666667, 14.8, 30, 39.57);
    expect(fallback).toBe(22.666667);
  });

  it("lands +1f and -1f steps 20% inside target frames and preserves 6-decimal seeded timing marks", () => {
    const fps = 30;
    const dur = 39.57;
    const frame444 = 14.8;

    // Even if baseTime was sitting at 85% of Frame 444, +1f lands 20% inside Frame 445
    const nextPlus1 = stepPresentedFrameTime(14.828, frame444, 1, fps, dur);
    expect(nextPlus1).toBeCloseTo(445 / 30 + 0.2 / 30, 5);

    // And -1f lands 20% inside Frame 443 [14.766667, 14.800000)
    const nextMinus1 = stepPresentedFrameTime(14.828, frame444, -1, fps, dur);
    expect(nextMinus1).toBeCloseTo(443 / 30 + 0.2 / 30, 5);

    // Seeded timing marks preserve 6 decimals so 3k+1 frames never truncate to .0333
    const seeded = buildSeededKeyframesFromTimingMarks({
      startSec: 14 + 25 / 30, // 14.8333333...
      stopSec: 34.8,
    });
    expect(seeded[0].time).toBe(14.833333);
    expect(seeded[0].time).toBeGreaterThan(14.8333);
  });

  it("excludes auxiliary boundary lasers on TIME START / TIME STOP from mid-course checkpointCount (Water Gardens regression)", () => {
    // Exact 7-freeze structure from Water Gardens (IMG_6806):
    // 1/7 TIME START has BOTH green start-block AND yellow ON YOUR LEFT laser,
    // followed by CP 1..CP 5 and TIME STOP.
    const waterGardensKfs: AnnotatorKeyframe[] = [
      {
        id: "kf-start",
        time: 14.835333,
        freezeDuration: 1.5,
        label: "TIME START",
        note: "TIME START | ON YOUR LEFT",
        shapes: [
          {
            id: "s-start",
            type: "start-block",
            color: "#22c55e",
            strokeScale: 1,
            points: [
              { x: 0.4, y: 0.7 },
              { x: 0.55, y: 0.7 },
              { x: 0.55, y: 0.85 },
              { x: 0.4, y: 0.85 },
            ],
          },
          {
            id: "s-start-laser",
            type: "laser",
            color: "#facc15",
            strokeScale: 1,
            points: [
              { x: 0.32, y: 0.72 },
              { x: 0.32, y: 0 },
            ],
          },
        ],
      },
      ...[1, 2, 3, 4, 5].map((n) => ({
        id: `kf-cp-${n}`,
        time: 15 + n * 3,
        freezeDuration: 1.5,
        label: `CP ${n}`,
        note: "ON YOUR LEFT",
        shapes: [
          {
            id: `s-cp-${n}`,
            type: "laser" as const,
            color: "#facc15",
            strokeScale: 1,
            points: [
              { x: 0.5, y: 0.7 },
              { x: 0.5, y: 0 },
            ],
          },
        ],
      })),
      {
        id: "kf-stop",
        time: 34.802,
        freezeDuration: 1.5,
        label: "TIME STOP",
        note: "TIME STOP",
        shapes: [
          {
            id: "s-stop",
            type: "stop-block",
            color: "#ef4444",
            strokeScale: 1,
            points: [
              { x: 0.3, y: 0.65 },
              { x: 0.5, y: 0.65 },
              { x: 0.5, y: 0.8 },
              { x: 0.3, y: 0.8 },
            ],
          },
        ],
      },
    ];

    expect(isMidCourseCheckpointKeyframe(waterGardensKfs[0])).toBe(false);
    expect(isMidCourseCheckpointKeyframe(waterGardensKfs[1])).toBe(true);
    expect(isMidCourseCheckpointKeyframe(waterGardensKfs[6])).toBe(false);

    const qa = evaluateRulesQa(waterGardensKfs, 39.57, {
      expectedCheckpoints: 5,
    });
    expect(qa.hasStartBlock).toBe(true);
    expect(qa.hasStopBlock).toBe(true);
    expect(qa.checkpointCount).toBe(5);
    expect(qa.checkpointMismatch).toBe(false);
    expect(qa.totalKeyframes).toBe(7);

    // Next laser added right after TIME START (with boundary laser) must infer "CP 1", not "CP 2"
    expect(inferKeyframeLabel([waterGardensKfs[0]], 17.0, "laser")).toBe("CP 1");

    // Dead-air detection also finds Start/Stop by start-block/stop-block shape even if custom-labeled
    const customLabeled = waterGardensKfs.map((k) =>
      k.id === "kf-start"
        ? { ...k, label: "START LINE" }
        : k.id === "kf-stop"
          ? { ...k, label: "FINISH WALL" }
          : k,
    );
    expect(computeUntrimmedDeadAirSec(customLabeled, 39.57, false)).toBeGreaterThan(
      15,
    );
  });

  it("wires 1-sample lookahead presentation matching and requestVideoFrameCallback anchoring in source", () => {
    const root = process.cwd();
    const exportSrc = fs.readFileSync(
      path.join(root, "src/lib/annotator-export.ts"),
      "utf8",
    );
    const annotatorSrc = fs.readFileSync(
      path.join(root, "src/components/views/ASRVideoAnnotator.tsx"),
      "utf8",
    );
    const transportSrc = fs.readFileSync(
      path.join(
        root,
        "src/components/views/annotator/AnnotatorTransportBar.tsx",
      ),
      "utf8",
    );

    expect(exportSrc).toContain("shouldTriggerKeyframeOnSample(");
    expect(exportSrc).not.toContain(
      "sampleTs + sampleDurSec * 0.5 >= sortedKfs[nextKfIdx].time",
    );
    expect(annotatorSrc).toContain("requestVideoFrameCallback");
    expect(annotatorSrc).toContain("pauseAndAnchorToPresentedFrame");
    expect(annotatorSrc).not.toContain(".toFixed(4)");
    expect(transportSrc).toContain('step="any"');
  });
});
