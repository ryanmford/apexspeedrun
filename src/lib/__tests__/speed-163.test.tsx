// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  COMPACT_TOOL_LABELS,
  AnnotatorSidebar,
} from "../../components/views/annotator/AnnotatorSidebar";
import { AnnotatorTransportBar } from "../../components/views/annotator/AnnotatorTransportBar";
import { AnnotatorExportModal } from "../../components/views/annotator/AnnotatorExportModal";
import { VideoLabGuideModal } from "../../components/views/video-lab/VideoLabGuideModal";
import {
  type AnnotatorKeyframe,
  TOOL_PRESETS,
  evaluateRulesQa,
} from "../annotator-utils";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe("SPEED-163 — Video Lab Checkpoint Guide, Runner-POV Clarity, Smooth Shape Editing & Export Guardrails", () => {
  let hostEl: HTMLDivElement | null = null;
  let root: Root | null = null;

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root!.unmount();
      });
      root = null;
    }
    if (hostEl && hostEl.parentNode) {
      hostEl.parentNode.removeChild(hostEl);
      hostEl = null;
    }
  });

  it("uses unambiguous ON LEFT / ON RIGHT / GO OVER / GO UNDER palette labels and documents Runner POV + 50% Slalom Rule", () => {
    expect(COMPACT_TOOL_LABELS["laser-yellow"]).toBe("ON LEFT");
    expect(COMPACT_TOOL_LABELS["laser-red"]).toBe("ON RIGHT");
    expect(COMPACT_TOOL_LABELS["laser-orange"]).toBe("GO OVER");
    expect(COMPACT_TOOL_LABELS["laser-blue"]).toBe("GO UNDER");

    expect(TOOL_PRESETS["laser-yellow"].hint).toContain("1st-person POV");
    expect(TOOL_PRESETS["laser-yellow"].hint).toContain("50%+");
    expect(TOOL_PRESETS["laser-red"].hint).toContain("1st-person POV");
    expect(TOOL_PRESETS["laser-red"].hint).toContain("50%+");
  });

  it("exposes 1-tap Flip L/R inside expanded AnnotatorSidebar cards and surfaces mobile/desktop empty-state Guide triggers", async () => {
    hostEl = document.createElement("div");
    document.body.appendChild(hostEl);
    root = createRoot(hostEl);

    const onFlip = vi.fn();
    const onOpenGuide = vi.fn();
    const noop = () => {};
    const asyncNoop = async () => {};

    const sampleKf: AnnotatorKeyframe = {
      id: "kf_1",
      time: 2.24,
      freezeDuration: 1.0,
      label: "CP 1",
      note: "ON YOUR LEFT",
      shapes: [
        {
          id: "sh_laser_1",
          type: "laser",
          points: [
            { x: 0.4, y: 0.8 },
            { x: 0.4, y: 0 },
          ],
          color: "#facc15",
          strokeScale: 4,
        },
      ],
    };

    const qa = evaluateRulesQa([sampleKf], 12);

    await act(async () => {
      root!.render(
        <AnnotatorSidebar
          videoSrc="blob:test"
          currentTime={2.24}
          duration={12}
          nearbyKeyframe={sampleKf}
          drawingState={{
            active: false,
            toolId: "start-block",
            shapeType: "start-block",
            points: [],
            color: "#22c55e",
            strokeScale: 4,
            targetKeyframeId: null,
          }}
          activeToolPreset={TOOL_PRESETS["start-block"]}
          startTool={noop}
          eraserActive={false}
          startEraser={noop}
          keyframes={[sampleKf]}
          confirmClearAll={false}
          setConfirmClearAll={noop}
          onClearAllConfirmed={noop}
          selectedKeyframeId="kf_1"
          setSelectedKeyframeId={noop}
          selectedShapeId={null}
          setSelectedShapeId={noop}
          thumbnails={{}}
          seekToTime={noop}
          pushHistory={noop}
          updateKeyframe={noop}
          deleteKeyframe={noop}
          deleteShape={noop}
          clearKeyframeMasks={noop}
          slipKeyframeFrames={noop}
          handleExportSingleStill={asyncNoop}
          onPlayFullPreview={noop}
          onFlipKeyframeLaser={onFlip}
          onOpenGuide={onOpenGuide}
          qa={qa}
        />,
      );
    });

    const flipBtn = Array.from(hostEl.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Flip L/R"),
    );
    expect(flipBtn).toBeTruthy();

    await act(async () => {
      flipBtn!.click();
    });
    expect(onFlip).toHaveBeenCalledWith("kf_1", "sh_laser_1");

    // Empty keyframes state shows mobile & desktop step prompt + Guide trigger
    await act(async () => {
      root!.render(
        <AnnotatorSidebar
          videoSrc="blob:test"
          currentTime={0}
          duration={12}
          nearbyKeyframe={undefined}
          drawingState={{
            active: false,
            toolId: "start-block",
            shapeType: "start-block",
            points: [],
            color: "#22c55e",
            strokeScale: 4,
            targetKeyframeId: null,
          }}
          activeToolPreset={TOOL_PRESETS["start-block"]}
          startTool={noop}
          eraserActive={false}
          startEraser={noop}
          keyframes={[]}
          confirmClearAll={false}
          setConfirmClearAll={noop}
          onClearAllConfirmed={noop}
          selectedKeyframeId={null}
          setSelectedKeyframeId={noop}
          selectedShapeId={null}
          setSelectedShapeId={noop}
          thumbnails={{}}
          seekToTime={noop}
          pushHistory={noop}
          updateKeyframe={noop}
          deleteKeyframe={noop}
          deleteShape={noop}
          clearKeyframeMasks={noop}
          slipKeyframeFrames={noop}
          handleExportSingleStill={asyncNoop}
          onPlayFullPreview={noop}
          onFlipKeyframeLaser={onFlip}
          onOpenGuide={onOpenGuide}
          qa={evaluateRulesQa([], 12)}
        />,
      );
    });

    expect(hostEl.textContent).toContain(
      "Pause on 1st touch → tap START, rules, then STOP.",
    );
    const guideBtn = Array.from(hostEl.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Guide"),
    );
    expect(guideBtn).toBeTruthy();
    await act(async () => {
      guideBtn!.click();
    });
    expect(onOpenGuide).toHaveBeenCalledTimes(1);
  });

  it("displays raw source clip duration on the transport scrubber clock (avoiding 08.50 / 13.50 desync) and labels Auto-Trim", async () => {
    hostEl = document.createElement("div");
    document.body.appendChild(hostEl);
    root = createRoot(hostEl);

    const kfs: AnnotatorKeyframe[] = [
      {
        id: "k1",
        time: 1.0,
        freezeDuration: 2.5,
        label: "TIME START",
        note: "TIME START",
        shapes: [
          {
            id: "s1",
            type: "start-block",
            points: [
              { x: 0.1, y: 0.8 },
              { x: 0.3, y: 0.8 },
              { x: 0.25, y: 0.9 },
            ],
            color: "#22c55e",
            strokeScale: 4,
          },
        ],
      },
      {
        id: "k2",
        time: 7.5,
        freezeDuration: 2.5,
        label: "TIME STOP",
        note: "TIME STOP",
        shapes: [
          {
            id: "s2",
            type: "stop-block",
            points: [
              { x: 0.5, y: 0.8 },
              { x: 0.7, y: 0.8 },
              { x: 0.65, y: 0.9 },
            ],
            color: "#ef4444",
            strokeScale: 4,
          },
        ],
      },
    ];

    // Source duration is 8.50s, while outputDurationSec with freezes is 13.50s
    const qa = evaluateRulesQa(kfs, 8.5);
    expect(qa.outputDurationSec).toBeCloseTo(13.5, 2);

    const onAutoPadTrim = vi.fn();
    const noop = () => {};

    await act(async () => {
      root!.render(
        <AnnotatorTransportBar
          scrubberTrackRef={{ current: null }}
          isPlaying={false}
          handlePlayPause={noop}
          currentTime={8.5}
          duration={8.5}
          fps={60}
          sourceWidth={1080}
          sourceResTag="1080p"
          isTrimmed={false}
          resolvedTrim={{ startSec: 0, endSec: 8.5 }}
          trimInPct={0}
          trimOutPct={100}
          qa={qa}
          scrubberHoverTime={null}
          setScrubberHoverTime={noop}
          clientXToTimelineSec={() => null}
          pushHistory={noop}
          onStartDragTrim={noop}
          onStartDragMarker={noop}
          keyframes={kfs}
          selectedKeyframeId={null}
          seekToTime={noop}
          stepFrames={noop}
          handleSetTrimIn={noop}
          handleSetTrimOut={noop}
          handleResetTrim={noop}
          onAutoPadTrim={onAutoPadTrim}
          jumpRelativeKeyframe={noop}
          isMuted={false}
          setIsMuted={noop}
          playbackRate={1}
          setPlaybackRate={noop}
        />,
      );
    });

    // Both left playhead and right total duration show 08.50 (matching max={8.5}) rather than 13.50
    const text = hostEl.textContent || "";
    expect(text).toContain("08.50");
    expect(text).not.toContain("13.50");

    const autoTrimBtn = Array.from(hostEl.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Auto-Trim",
    );
    expect(autoTrimBtn).toBeTruthy();
    await act(async () => {
      autoTrimBtn!.click();
    });
    expect(onAutoPadTrim).toHaveBeenCalledTimes(1);
  });

  it("renders >=16px inline Course title input, 1-click Auto-Trim dead air action, and Run timer Turn Off prompt in AnnotatorExportModal", async () => {
    hostEl = document.createElement("div");
    document.body.appendChild(hostEl);
    root = createRoot(hostEl);

    const setCourseName = vi.fn();
    const onAutoPadTrim = vi.fn();
    const onDisableLiveTimer = vi.fn();
    const noop = () => {};
    const asyncNoop = async () => {};

    await act(async () => {
      root!.render(
        <AnnotatorExportModal
          exportTargetTag="1080p"
          courseName=""
          setCourseName={setCourseName}
          videoFilename="IMG_6765.MP4"
          keyframesCount={11}
          qa={{
            hasStartBlock: true,
            hasStopBlock: true,
            checkpointCount: 9,
            expectedCheckpoints: null,
            checkpointMismatch: false,
            shortFreezes: [],
            outsideTrimCount: 0,
            totalKeyframes: 11,
            totalShapes: 12,
            outputDurationSec: 32,
            isReady: true,
          }}
          isTrimmed={false}
          webCodecsSupported={true}
          isSourceAbove1080p={false}
          sourceResTag="1080p"
          sourceWidth={1080}
          sourceHeight={1920}
          exportMaxDim={3840}
          setExportMaxDim={noop}
          exportQuality="master"
          setExportQuality={noop}
          exportIncludeAudio={true}
          setExportIncludeAudio={noop}
          freezeSfx={true}
          setFreezeSfx={noop}
          showWatermark={true}
          setShowWatermark={noop}
          fps={60}
          setFps={noop}
          mp4Progress={null}
          mp4Error={null}
          mp4Result={null}
          onClearMp4Result={noop}
          missingCoursesCount={0}
          onNextMissingAfterExport={noop}
          showMoreExportOptions={false}
          setShowMoreExportOptions={noop}
          isExportingCover={false}
          isExportingGuide={false}
          onClose={noop}
          onStartMp4Export={asyncNoop}
          onCancelMp4Export={noop}
          onExportCoverPng={asyncNoop}
          onExportGuideSheet={asyncNoop}
          onExportProjectJson={noop}
          onTriggerLoadJson={noop}
          untrimmedDeadAirSec={5.8}
          onAutoPadTrim={onAutoPadTrim}
          showLiveTimer={true}
          onDisableLiveTimer={onDisableLiveTimer}
        />,
      );
    });

    const courseInput = hostEl.querySelector(
      "#asr-export-course-title-input",
    ) as HTMLInputElement | null;
    expect(courseInput).toBeTruthy();
    expect(courseInput!.className).toContain("text-base");

    expect(hostEl.textContent).toContain("5.80s");
    const autoTrimBtn = Array.from(hostEl.querySelectorAll("button")).find(
      (b) => b.textContent?.includes("Auto-Trim"),
    );
    expect(autoTrimBtn).toBeTruthy();
    await act(async () => {
      autoTrimBtn!.click();
    });
    expect(onAutoPadTrim).toHaveBeenCalledTimes(1);

    const turnOffBtn = Array.from(hostEl.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Turn Off",
    );
    expect(turnOffBtn).toBeTruthy();
    await act(async () => {
      turnOffBtn!.click();
    });
    expect(onDisableLiveTimer).toHaveBeenCalledTimes(1);
  });

  it("renders VideoLabGuideModal with Runner-POV diagram, 50% Slalom Rule, irregular perspective polygon note, and 5 fast tips", async () => {
    hostEl = document.createElement("div");
    document.body.appendChild(hostEl);
    root = createRoot(hostEl);

    const onClose = vi.fn();
    const onStartCheckpoints = vi.fn();

    await act(async () => {
      root!.render(
        <VideoLabGuideModal
          open={true}
          onClose={onClose}
          onStartCheckpoints={onStartCheckpoints}
        />,
      );
    });

    const text = hostEl.textContent || "";
    expect(text).toContain("Checkpoint Guide & Rules");
    expect(text).toContain("Runner's 1st-Person POV");
    expect(text).toContain("The 50% Slalom Rule");
    expect(text).toContain("50% of your body—judged by your hips and torso");
    expect(text).toContain("slalom gate flag");
    expect(text).toContain("irregular 4-corner wedges");
    expect(text).toContain("Flip L/R");
    expect(text).toContain("Auto-Trim");

    const openAnnotatorBtn = Array.from(hostEl.querySelectorAll("button")).find(
      (b) => b.textContent?.includes("Open Checkpoint Annotator"),
    );
    expect(openAnnotatorBtn).toBeTruthy();
    await act(async () => {
      openAnnotatorBtn!.click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onStartCheckpoints).toHaveBeenCalledTimes(1);
  });

  it("auto-selects newly committed shapes, computes untrimmed dead air accurately, and keeps ASRVideoAnnotator under 3500 lines", async () => {
    const { computeUntrimmedDeadAirSec } = await import("../annotator-utils");
    const kfs: AnnotatorKeyframe[] = [
      {
        id: "k1",
        time: 5.8,
        freezeDuration: 1,
        label: "TIME START",
        note: "TIME START",
        shapes: [],
      },
      {
        id: "k2",
        time: 19.3,
        freezeDuration: 1,
        label: "TIME STOP",
        note: "TIME STOP",
        shapes: [],
      },
    ];
    // 5.8s intro -> 4.8s excess before 1.0s pad; 21.5s total -> 1.2s excess after 20.3s pad => 6.00s dead air
    expect(computeUntrimmedDeadAirSec(kfs, 21.5, false)).toBe(6);
    expect(computeUntrimmedDeadAirSec(kfs, 21.5, true)).toBe(0);

    const repoRoot = process.cwd();
    const annotatorViewOnlySrc = fs.readFileSync(
      path.join(repoRoot, "src/components/views/ASRVideoAnnotator.tsx"),
      "utf8",
    );
    const canvasHookSrc = fs.readFileSync(
      path.join(
        repoRoot,
        "src/components/views/annotator/useAnnotatorCanvasInteractions.ts",
      ),
      "utf8",
    );
    const combinedAnnotatorSrc = `${annotatorViewOnlySrc}\n${canvasHookSrc}`;
    expect(annotatorViewOnlySrc.split("\n").length).toBeLessThan(2600);
    expect(combinedAnnotatorSrc).toContain("selectCommittedShape = true");
    expect(combinedAnnotatorSrc).toContain("!click.hadSelectedShape");
    expect(combinedAnnotatorSrc).toContain("!click.startedOnKeyframe");
    expect(combinedAnnotatorSrc).toContain(
      "const scrubThresholdPx = scrub.startedOnKeyframe ? 22 : 8;",
    );
  });

  it("[SPEED-164] intercepts direct top-bar Export only when pre-flight guardrails fire and no cached MP4 exists", async () => {
    const { shouldInterceptDirectExportForGuardrails } =
      await import("../annotator-utils");
    const cleanQa = {
      hasStartBlock: true,
      hasStopBlock: true,
      checkpointCount: 4,
      expectedCheckpoints: 4,
      checkpointMismatch: false,
      outsideTrimCount: 0,
      outputDurationSec: 12.5,
    };

    // Clean project -> 1-click direct export proceeds uninterrupted
    expect(
      shouldInterceptDirectExportForGuardrails({
        courseName: "Irving Canal",
        isTrimmed: true,
        untrimmedDeadAirSec: 0,
        showLiveTimer: false,
        qa: cleanQa,
        hasCachedResult: false,
      }),
    ).toBe(false);

    // Cached MP4 already rendered -> deliver cached MP4 directly without re-opening modal
    expect(
      shouldInterceptDirectExportForGuardrails({
        courseName: "",
        isTrimmed: false,
        untrimmedDeadAirSec: 6.2,
        showLiveTimer: true,
        qa: cleanQa,
        hasCachedResult: true,
      }),
    ).toBe(false);

    // Blank course title, >= 2.50s dead air, Run timer On, or missing Start/Stop -> open Export modal
    expect(
      shouldInterceptDirectExportForGuardrails({
        courseName: "   ",
        isTrimmed: true,
        untrimmedDeadAirSec: 0,
        showLiveTimer: false,
        qa: cleanQa,
        hasCachedResult: false,
      }),
    ).toBe(true);
    expect(
      shouldInterceptDirectExportForGuardrails({
        courseName: "Irving Canal",
        isTrimmed: false,
        untrimmedDeadAirSec: 3.1,
        showLiveTimer: false,
        qa: cleanQa,
        hasCachedResult: false,
      }),
    ).toBe(true);
    expect(
      shouldInterceptDirectExportForGuardrails({
        courseName: "Irving Canal",
        isTrimmed: true,
        untrimmedDeadAirSec: 0,
        showLiveTimer: true,
        qa: cleanQa,
        hasCachedResult: false,
      }),
    ).toBe(true);
    expect(
      shouldInterceptDirectExportForGuardrails({
        courseName: "Irving Canal",
        isTrimmed: true,
        untrimmedDeadAirSec: 0,
        showLiveTimer: false,
        qa: { ...cleanQa, hasStopBlock: false },
        hasCachedResult: false,
      }),
    ).toBe(true);
  });

  it("[SPEED-164] seeds shape-less TIME START & TIME STOP keyframes from timing marks with green/red accents and 1-tap Outline Start / Outline Stop buttons", async () => {
    const {
      buildSeededKeyframesFromTimingMarks,
      getKeyframeAccentColor,
    } = await import("../annotator-utils");

    const seeded = buildSeededKeyframesFromTimingMarks(
      { startSec: 5.8, stopSec: 19.3 },
      1.0,
    );
    expect(seeded).toHaveLength(2);
    expect(seeded[0].label).toBe("TIME START");
    expect(seeded[0].time).toBe(5.8);
    expect(seeded[0].shapes).toHaveLength(0);
    expect(seeded[1].label).toBe("TIME STOP");
    expect(seeded[1].time).toBe(19.3);
    expect(seeded[1].shapes).toHaveLength(0);

    expect(getKeyframeAccentColor(seeded[0])).toBe(
      TOOL_PRESETS["start-block"].color,
    );
    expect(getKeyframeAccentColor(seeded[1])).toBe(
      TOOL_PRESETS["stop-block"].color,
    );

    hostEl = document.createElement("div");
    document.body.appendChild(hostEl);
    root = createRoot(hostEl);

    const startToolSpy = vi.fn();
    const seekSpy = vi.fn();
    const noop = () => {};
    const asyncNoop = async () => {};

    await act(async () => {
      root!.render(
        <AnnotatorSidebar
          videoSrc="blob:test"
          currentTime={5.8}
          duration={21.5}
          nearbyKeyframe={seeded[0]}
          drawingState={{
            active: false,
            toolId: "start-block",
            shapeType: "start-block",
            points: [],
            color: "#22c55e",
            strokeScale: 4,
            targetKeyframeId: null,
          }}
          activeToolPreset={TOOL_PRESETS["start-block"]}
          startTool={startToolSpy}
          eraserActive={false}
          startEraser={noop}
          keyframes={seeded}
          confirmClearAll={false}
          setConfirmClearAll={noop}
          onClearAllConfirmed={noop}
          selectedKeyframeId={seeded[0].id}
          setSelectedKeyframeId={noop}
          selectedShapeId={null}
          setSelectedShapeId={noop}
          thumbnails={{}}
          seekToTime={seekSpy}
          pushHistory={noop}
          updateKeyframe={noop}
          deleteKeyframe={noop}
          deleteShape={noop}
          clearKeyframeMasks={noop}
          slipKeyframeFrames={noop}
          handleExportSingleStill={asyncNoop}
          onPlayFullPreview={noop}
          qa={evaluateRulesQa(seeded, 21.5)}
        />,
      );
    });

    const outlineBtn = Array.from(hostEl.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Outline Start"),
    );
    expect(outlineBtn).toBeTruthy();
    await act(async () => {
      outlineBtn!.click();
    });
    expect(seekSpy).toHaveBeenCalledWith(5.8, true);
    expect(startToolSpy).toHaveBeenCalledWith("start-block", seeded[0].id);
  });

  it("[SPEED-164] suppresses duplicate Set New Course prompts when isAlreadySubmittedCourse is true, declutters 360px mobile top bar, and connects SubmitConfirmation + CourseDetails to Video Lab", async () => {
    hostEl = document.createElement("div");
    document.body.appendChild(hostEl);
    root = createRoot(hostEl);

    const noop = () => {};
    const asyncNoop = async () => {};
    const qa = {
      hasStartBlock: true,
      hasStopBlock: true,
      checkpointCount: 4,
      expectedCheckpoints: 4,
      checkpointMismatch: false,
      outsideTrimCount: 0,
      shortFreezes: [],
      totalKeyframes: 6,
      totalShapes: 6,
      isReady: true,
      outputDurationSec: 13.5,
    };

    await act(async () => {
      root!.render(
        <AnnotatorExportModal
          exportTargetTag="1080p"
          courseName="Irving Canal"
          videoFilename="IMG_6765.MP4"
          keyframesCount={6}
          qa={qa}
          isTrimmed={true}
          webCodecsSupported={true}
          isSourceAbove1080p={false}
          sourceResTag="1080p"
          sourceWidth={1080}
          sourceHeight={1920}
          exportMaxDim={1920}
          setExportMaxDim={noop as never}
          exportQuality="master"
          setExportQuality={noop as never}
          exportIncludeAudio={true}
          setExportIncludeAudio={noop as never}
          freezeSfx={true}
          setFreezeSfx={noop as never}
          showWatermark={true}
          setShowWatermark={noop as never}
          fps={60}
          setFps={noop as never}
          mp4Progress={null}
          mp4Error={null}
          mp4Result={{
            url: "blob:done",
            result: {
              blob: new Blob(["ok"], { type: "video/mp4" }),
              filename: "irving-canal.mp4",
              width: 1080,
              height: 1920,
              fps: 60,
              durationSec: 13.5,
              hasAudio: true,
              renderTimeSec: 1.8,
              engine: "hardware-sequential",
              didFallbackTo1080p: false,
            },
          }}
          onClearMp4Result={noop}
          missingCoursesCount={0}
          onNextMissingAfterExport={noop}
          canSubmitCourse={true}
          isAlreadySubmittedCourse={true}
          onSubmitAsCourse={noop}
          showMoreExportOptions={false}
          setShowMoreExportOptions={noop as never}
          isExportingCover={false}
          isExportingGuide={false}
          onClose={noop}
          onStartMp4Export={asyncNoop}
          onCancelMp4Export={noop}
          onExportCoverPng={asyncNoop}
          onExportGuideSheet={asyncNoop}
          onExportProjectJson={noop}
          onTriggerLoadJson={noop}
        />,
      );
    });

    const modalText = hostEl.textContent || "";
    expect(modalText).not.toContain("Set New Course");
    expect(modalText).toContain("Share Rules MP4 in Skool Audit");

    const repoRoot = process.cwd();
    const topBarSrc = fs.readFileSync(
      path.join(repoRoot, "src/components/views/annotator/AnnotatorTopBar.tsx"),
      "utf8",
    );
    const submitConfirmSrc = fs.readFileSync(
      path.join(
        repoRoot,
        "src/components/common/submit/SubmitConfirmation.tsx",
      ),
      "utf8",
    );
    const courseDetailsSrc = fs.readFileSync(
      path.join(repoRoot, "src/components/inspector/CourseDetails.tsx"),
      "utf8",
    );

    expect(topBarSrc).not.toContain("hidden md:inline-flex");
    expect(topBarSrc).toContain('videoSrc ? "inline-flex" : "hidden sm:inline-flex"');
    expect(submitConfirmSrc).toContain(
      "onOpenInVideoLab && (isCourse || Boolean(localVideoFile))",
    );
    expect(courseDetailsSrc).toContain(
      "No checkpoint video · Build in Video Lab",
    );
  });
});
