import { describe, expect, it } from "vitest";
import {
  type CompareClipSpec,
  computeCompareCellRects,
  computeCompareMasterWindow,
  computeCoverDrawPlacement,
  computeStopwatchClock,
  computeStopwatchTrimWindow,
  getCompareLayoutsForCount,
  getDefaultCompareLayout,
  mapRelTimeToClipTime,
  resolveCompareCanvasDimensions,
  resolveStopwatchCustomTrimWindow,
} from "../video-lab-export";
import {
  isSameHeaderConfig,
  isSameSessionClip,
  resolveVideoLabToolFromParams,
} from "../../components/views/ASRVideoLabView";
import {
  computeDualGearScrubDeltaSec,
  computePreviewCanvasDimensions,
  createCoalescedSeekController,
  getRecommendedPreviewMaxEdge,
  snapTimelineTimeToDetents,
} from "../video-lab-shared";
import { computeCompareDividerLines } from "../../components/views/video-lab/CompareLayoutPicker";

describe("ASR Video Lab — Multi-Tool Routing, Stopwatch & Side-by-Side Compare Engine", () => {
  it("routes /lab to clean Hub by default while preserving ?tool= and ?course= deep links", () => {
    expect(resolveVideoLabToolFromParams(new URLSearchParams(""))).toBe("hub");
    expect(
      resolveVideoLabToolFromParams(new URLSearchParams("tool=timer")),
    ).toBe("timer");
    expect(
      resolveVideoLabToolFromParams(new URLSearchParams("tool=stopwatch")),
    ).toBe("timer");
    expect(
      resolveVideoLabToolFromParams(new URLSearchParams("tool=compare")),
    ).toBe("compare");
    expect(
      resolveVideoLabToolFromParams(new URLSearchParams("tool=checkpoints")),
    ).toBe("checkpoints");
    expect(
      resolveVideoLabToolFromParams(new URLSearchParams("course=tivoli-sprint")),
    ).toBe("checkpoints");
  });

  it("holds stopwatch at 0.00 pre-start, runs live, and locks statically on final time after finish", () => {
    const pre = computeStopwatchClock(1.25, 2.5, 14.84);
    expect(pre.state).toBe("pre");
    expect(pre.elapsedSec).toBe(0);
    expect(pre.finalSec).toBeCloseTo(12.34, 5);

    const mid = computeStopwatchClock(6.5, 2.5, 14.84);
    expect(mid.state).toBe("running");
    expect(mid.elapsedSec).toBeCloseTo(4.0, 5);

    const atFinish = computeStopwatchClock(14.84, 2.5, 14.84);
    expect(atFinish.state).toBe("finished");
    expect(atFinish.elapsedSec).toBeCloseTo(12.34, 5);

    // Static hold while celebration / run-out continues playing
    const postRoll = computeStopwatchClock(19.9, 2.5, 14.84);
    expect(postRoll.state).toBe("finished");
    expect(postRoll.elapsedSec).toBeCloseTo(12.34, 5);
  });

  it("defaults Stopwatch trimming to full untrimmed clip and clamps optional custom In/Out bounds cleanly", () => {
    // Default (omitted padPreset) = no trimming
    expect(computeStopwatchTrimWindow(22, 3.5, 15.2)).toEqual({
      startSec: 0,
      endSec: 22,
    });
    expect(computeStopwatchTrimWindow(22, 3.5, 15.2, "full")).toEqual({
      startSec: 0,
      endSec: 22,
    });
    expect(computeStopwatchTrimWindow(22, 3.5, 15.2, 2)).toEqual({
      startSec: 1.5,
      endSec: 17.2,
    });

    // Custom In / Out window resolution
    expect(resolveStopwatchCustomTrimWindow(22)).toEqual({
      startSec: 0,
      endSec: 22,
    });
    expect(resolveStopwatchCustomTrimWindow(22, 2.15, 17.8)).toEqual({
      startSec: 2.15,
      endSec: 17.8,
    });
    expect(resolveStopwatchCustomTrimWindow(22, -4, 99)).toEqual({
      startSec: 0,
      endSec: 22,
    });
  });

  it("partitions 2, 3, and 4 clips across 9:16, 16:9, and 1:1 canvases without gaps or overflow", () => {
    expect(getDefaultCompareLayout(2, "9:16")).toBe("2-stack");
    expect(getDefaultCompareLayout(2, "16:9")).toBe("2-side");
    expect(getDefaultCompareLayout(3, "9:16")).toBe("3-stack");
    expect(getDefaultCompareLayout(3, "16:9")).toBe("3-side");
    expect(getDefaultCompareLayout(4, "9:16")).toBe("4-grid");
    expect(getDefaultCompareLayout(4, "16:9")).toBe("4-grid");

    expect(resolveCompareCanvasDimensions("9:16", 1920)).toEqual({
      width: 1080,
      height: 1920,
    });
    expect(resolveCompareCanvasDimensions("16:9", 3840)).toEqual({
      width: 3840,
      height: 2160,
    });

    for (const count of [2, 3, 4] as const) {
      const layouts = getCompareLayoutsForCount(count);
      expect(layouts).toBe(getCompareLayoutsForCount(count));
      for (const opt of layouts) {
        const rects = computeCompareCellRects(1080, 1920, count, opt.id, 4);
        expect(rects).toHaveLength(count);
        for (const r of rects) {
          expect(r.x).toBeGreaterThanOrEqual(0);
          expect(r.y).toBeGreaterThanOrEqual(0);
          expect(r.width).toBeGreaterThan(100);
          expect(r.height).toBeGreaterThan(100);
          expect(r.x + r.width).toBeLessThanOrEqual(1080);
          expect(r.y + r.height).toBeLessThanOrEqual(1920);
        }
      }
    }
  });

  it("locks multi-run Anchor-Point Sync to virtual t = 0.00, defaults to full untrimmed span, and supports custom In/Out", () => {
    const clips: CompareClipSpec[] = [
      {
        id: "a",
        label: "Run A",
        file: null,
        videoUrl: "blob:a",
        durationSec: 20,
        width: 1080,
        height: 1920,
        fps: 60,
        syncSec: 3.42,
        finishSec: 15.82, // 12.40 run
        panX: 0,
        panY: 0,
        zoom: 1,
      },
      {
        id: "b",
        label: "Run B",
        file: null,
        videoUrl: "blob:b",
        durationSec: 18,
        width: 1080,
        height: 1920,
        fps: 60,
        syncSec: 1.15,
        finishSec: 13.93, // 12.78 run (+0.38)
        panX: 0,
        panY: 0,
        zoom: 1,
      },
    ];

    // At t_rel = 0.00, both athletes hit their start touch simultaneously
    expect(mapRelTimeToClipTime(clips[0], 0)).toBeCloseTo(3.42, 5);
    expect(mapRelTimeToClipTime(clips[1], 0)).toBeCloseTo(1.15, 5);

    // Default (omitted padPreset) = full synchronized span without auto-trimming
    const fullWin = computeCompareMasterWindow(clips);
    expect(fullWin.minRelSec).toBeCloseTo(-3.42, 5);
    expect(fullWin.maxRelSec).toBeCloseTo(16.85, 5);
    expect(fullWin.fastestRunSec).toBeCloseTo(12.4, 5);

    // Custom In / Out relative trim window
    const customWin = computeCompareMasterWindow(clips, "full", {
      inRelSec: -0.75,
      outRelSec: 13.5,
    });
    expect(customWin.minRelSec).toBeCloseTo(-0.75, 5);
    expect(customWin.maxRelSec).toBeCloseTo(13.5, 5);

    const paddedWin = computeCompareMasterWindow(clips, 2);
    expect(paddedWin.minRelSec).toBeCloseTo(-2, 5);
    expect(paddedWin.maxRelSec).toBeCloseTo(14.78, 5);
  });

  it("computes cover crop placement with panX/panY clamped strictly to cell bounds", () => {
    const cell = { x: 0, y: 0, width: 540, height: 960 };
    const centered = computeCoverDrawPlacement(1920, 1080, cell, 0, 0, 1);
    expect(centered.drawH).toBeCloseTo(960, 3);
    expect(centered.drawW).toBeGreaterThan(540);
    expect(centered.dx).toBeLessThan(0);

    const leftEdge = computeCoverDrawPlacement(1920, 1080, cell, -1, 0, 1);
    expect(leftEdge.dx).toBeCloseTo(0, 3);

    const rightEdge = computeCoverDrawPlacement(1920, 1080, cell, 1, 0, 1);
    expect(rightEdge.dx + rightEdge.drawW).toBeCloseTo(540, 3);

    // Zoom-out / Fit (< 1.0) centers uncropped frame cleanly inside cell bounds
    const fitZoom = (540 / 1920) / (960 / 1080);
    const fitted = computeCoverDrawPlacement(1920, 1080, cell, 0, 0, fitZoom);
    expect(fitted.drawW).toBeCloseTo(540, 3);
    expect(fitted.dx).toBeCloseTo(0, 3);
    expect(fitted.dy).toBeGreaterThan(200);
  });

  it("enforces tabless non-colliding headers, no auto-trim presets, simplified 'Export' CTAs, and unified single-line 1f transport", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const root = process.cwd();

    const videoLabHeaderSrc = fs.readFileSync(
      path.join(root, "src/components/views/video-lab/VideoLabHeader.tsx"),
      "utf8",
    );
    const annotatorTopBarSrc = fs.readFileSync(
      path.join(root, "src/components/views/annotator/AnnotatorTopBar.tsx"),
      "utf8",
    );
    const stopwatchSrc = fs.readFileSync(
      path.join(root, "src/components/views/video-lab/ASRStopwatchTool.tsx"),
      "utf8",
    );
    const compareSrc = fs.readFileSync(
      path.join(root, "src/components/views/video-lab/ASRCompareTool.tsx"),
      "utf8",
    );
    const checkpointsTransportSrc = fs.readFileSync(
      path.join(
        root,
        "src/components/views/annotator/AnnotatorTransportBar.tsx",
      ),
      "utf8",
    );
    const exportModalSrc = fs.readFileSync(
      path.join(root, "src/components/views/annotator/AnnotatorExportModal.tsx"),
      "utf8",
    );
    const videoLabExportModalSrc = fs.readFileSync(
      path.join(root, "src/components/views/video-lab/VideoLabExportModal.tsx"),
      "utf8",
    );
    const videoLabViewSrc = fs.readFileSync(
      path.join(root, "src/components/views/ASRVideoLabView.tsx"),
      "utf8",
    );
    const annotatorViewSrc = fs.readFileSync(
      path.join(root, "src/components/views/ASRVideoAnnotator.tsx"),
      "utf8",
    );
    const hubSrc = fs.readFileSync(
      path.join(root, "src/components/views/video-lab/VideoLabHubLanding.tsx"),
      "utf8",
    );

    // 1. Redundant Overview & Stopwatch top nav tabs removed; mobile header protected against collision
    expect(videoLabHeaderSrc).not.toContain("Overview");
    expect(videoLabHeaderSrc).not.toContain("Stopwatch");
    expect(videoLabHeaderSrc).toContain("ASR Video Lab");
    expect(videoLabHeaderSrc).not.toContain("ASR Studio");
    expect(videoLabHeaderSrc).toContain("min-w-0 overflow-hidden");
    expect(annotatorTopBarSrc).not.toContain("Overview");
    expect(annotatorTopBarSrc).not.toContain("· Checkpoints");
    expect(annotatorTopBarSrc).toContain("ASR Video Lab");
    expect(annotatorTopBarSrc).not.toContain("ASR Studio");
    expect(annotatorTopBarSrc).toContain("min-w-0 overflow-hidden");
    expect(annotatorTopBarSrc).toContain("<span>Export</span>");
    expect(annotatorTopBarSrc).not.toContain("Export MP4");

    // 2. Unified single-line 1f transport + no auto-trim preset buttons
    for (const src of [stopwatchSrc, compareSrc, checkpointsTransportSrc]) {
      expect(src).not.toContain("ChevronsLeft");
      expect(src).not.toContain("ChevronsRight");
      expect(src).not.toContain("<span>5f</span>");
      expect(src).not.toContain("±1.00");
      expect(src).not.toContain("±2.00");
      expect(src).not.toContain("±2s");
      expect(src).toContain("<span>1f</span>");
      expect(src).toContain("flex-nowrap");
    }

    const annotatorSidebarSrc = fs.readFileSync(
      path.join(root, "src/components/views/annotator/AnnotatorSidebar.tsx"),
      "utf8",
    );

    // 3. Unified Export popout modal + top-header Export registration across all 3 tools [SPEED-084 / SPEED-093]
    expect(videoLabHeaderSrc).toContain("h-11");
    expect(videoLabHeaderSrc).toContain("<span>{primaryAction.label}</span>");
    expect(stopwatchSrc).toContain('label: "Export"');
    expect(stopwatchSrc).toContain("onRegisterHeaderConfig");
    expect(stopwatchSrc).toContain("VideoLabExportModal");
    expect(stopwatchSrc).toContain("useState<ExportMaxDimension>(3840)");
    expect(stopwatchSrc).toContain('useState<ExportQualityPreset>("master")');
    expect(stopwatchSrc).not.toContain("mobileOptionsOpen");
    expect(stopwatchSrc).not.toContain("Options ·");
    expect(stopwatchSrc).not.toContain("Export MP4");
    expect(stopwatchSrc).not.toContain("Export Timed MP4");

    expect(compareSrc).toContain('label: "Export"');
    expect(compareSrc).toContain("onRegisterHeaderConfig");
    expect(compareSrc).toContain("centerContent: layoutSwitcherGroup");
    expect(compareSrc).toContain("compareHeaderConfig");
    expect(videoLabViewSrc).toContain("isSameHeaderConfig");
    expect(compareSrc).toContain("VideoLabExportModal");
    expect(compareSrc).toContain("useState<ExportMaxDimension>(3840)");
    expect(compareSrc).toContain('useState<ExportQualityPreset>("master")');
    expect(compareSrc).not.toContain("mobileOptionsOpen");
    expect(compareSrc).not.toContain("Options ·");
    expect(compareSrc).not.toContain("Export MP4");
    expect(compareSrc).not.toContain("Compare MP4");

    expect(exportModalSrc).toContain("VideoLabExportModal");
    expect(videoLabExportModalSrc).toContain("<span>Export</span>");
    expect(videoLabExportModalSrc).toContain("([24, 30, 60] as const)");
    expect(videoLabExportModalSrc).not.toContain("Render &amp; download");
    expect(videoLabExportModalSrc).not.toContain("Download MP4");

    expect(videoLabViewSrc).toContain("w-full h-dvh overflow-hidden");
    expect(videoLabViewSrc).not.toContain("min-h-dvh lg:h-dvh");
    expect(annotatorViewSrc).toContain("w-full h-dvh overflow-hidden");
    expect(annotatorViewSrc).toContain("useState<ExportMaxDimension>(3840)");
    expect(annotatorViewSrc).toContain('useState<ExportQualityPreset>("master")');
    expect(annotatorViewSrc).not.toContain("min-h-dvh lg:h-dvh");

    expect(hubSrc).toContain("onClick={() => onSelectTool(card.id)}");
    expect(hubSrc).toContain("onPointerEnter={() => preloadToolChunk(card.id)}");
    expect(hubSrc).not.toContain('type="file"');
    expect(stopwatchSrc).not.toContain("if (!videoUrl) {\n    return (");
    expect(stopwatchSrc).toContain("Click container or drop MP4 / MOV");
    expect(compareSrc).not.toContain("{loadedCount === 0 ? (");
    expect(compareSrc).toContain('+ ${slot.label}');
    expect(annotatorViewSrc).toContain("Click container or drop MP4 / MOV");
    expect(annotatorViewSrc).not.toContain("{videoSrc && (\n            <AnnotatorTransportBar");
    expect(annotatorViewSrc).not.toContain("{videoSrc && (\n          <AnnotatorSidebar");
    expect(hubSrc).not.toContain("body masks");
    expect(hubSrc).not.toContain("APEX SPEED RUN");
    expect(hubSrc).not.toContain("Local browser editing");

    // 4. Compare zero-flicker frame cache, direct-to-editor stage slots, and live -1f/+1f sync nudge
    expect(compareSrc).toContain("cellFrameCacheRef");
    expect(compareSrc).toContain('label: "Load videos"');
    expect(compareSrc).not.toContain('loadedCount === 0 ? "Load videos" : "Add"');
    expect(compareSrc).toContain("-1f");
    expect(compareSrc).toContain("+1f");
    expect(compareSrc).not.toContain("Loading ${slot.label}...");

    // 5. Decluttered timing cards, marks & single-CTA focus across Stopwatch, Compare & Checkpoints [SPEED-082 / SPEED-083 / SPEED-092]
    expect(stopwatchSrc).not.toContain("handleCopyFinalTime");
    expect(stopwatchSrc).not.toContain('"Stopped"');
    expect(stopwatchSrc).not.toContain("1 · Start");
    expect(stopwatchSrc).not.toContain("2 · Stop");
    expect(stopwatchSrc).not.toContain("@{formatAnnotatorTimer");
    expect(stopwatchSrc).not.toContain("Submit Run");
    expect(stopwatchSrc).not.toContain("onPromoteToCompare");
    expect(stopwatchSrc).not.toContain("onPromoteToCheckpoints");
    expect(stopwatchSrc).not.toContain("SlidersHorizontal");
    expect(stopwatchSrc).not.toContain("<span>Export</span>");
    expect(stopwatchSrc).not.toContain("Course or title...");
    expect(stopwatchSrc).not.toContain("Overlay title");
    expect(stopwatchSrc).toContain('aria-label="Stopwatch options"');

    expect(compareSrc).not.toContain("@0.00");
    expect(compareSrc).not.toContain("@{formatAnnotatorTimer");
    expect(compareSrc).not.toContain("@${formatAnnotatorTimer");
    expect(compareSrc).not.toContain("1 · Start");
    expect(compareSrc).not.toContain("2 · Stop");
    expect(compareSrc).not.toContain("onPromoteToTimer");
    expect(compareSrc).not.toContain("onPromoteToCheckpoints");
    expect(compareSrc).not.toContain("SlidersHorizontal");
    expect(compareSrc).not.toContain("<span>Export</span>");

    expect(annotatorTopBarSrc).not.toContain("Submit Run");
    expect(annotatorTopBarSrc).not.toContain("onSubmitRun");
    expect(annotatorTopBarSrc).toContain("h-11");
    expect(annotatorTopBarSrc).not.toContain(
      '<div className="md:hidden px-3 pb-2.5">',
    );
    expect(annotatorSidebarSrc).toContain("grid-cols-4 gap-1");
    expect(annotatorSidebarSrc).not.toContain("Add checkpoint");
    expect(annotatorViewSrc).toContain("Boolean(nearbyKeyframe && !isPlaying)");

    // 6. Seamless trim-aware looping playback + non-pausing live timeline scrubbing across all 3 tools [SPEED-085 / SPEED-086]
    expect(stopwatchSrc).toContain("const loopStart = isTrimmed ? resolvedTrim.startSec : 0;");
    expect(stopwatchSrc).not.toContain("onEnded={() => setIsPlaying(false)}");
    expect(stopwatchSrc).toContain("seekTo(pct * duration, false)");
    expect(compareSrc).toContain("const loopRel = win.minRelSec;");
    expect(compareSrc).toContain("seekEpochRef");
    expect(compareSrc).toContain("if (dur > 0) seekActiveClipLocal(pct * dur, false);");
    expect(compareSrc).toContain("seekMasterRel(targetRel, false);");
    expect(annotatorViewSrc).toContain("const loopStart = resolvedTrim.startSec;");
    expect(annotatorViewSrc).toContain("if (maxEnd > 0 && crossed.time >= maxEnd - 0.025)");
    expect(checkpointsTransportSrc).toContain(
      "onChange={(e) => seekToTime(parseFloat(e.target.value), false)}",
    );
  });

  it("defaults Stopwatch HUD to top-center, scales seamlessly with edge clamping, and renders White -> Green -> Red traffic-light highlights", async () => {
    const {
      renderStopwatchHudToCanvas,
      renderCompareCellHud,
      resolveNearestStopwatchHudPosition,
    } = await import("../video-lab-export");

    function createMockHudCtx() {
      const rectFills: { fillStyle: string; x: number; y: number; w: number; h: number }[] = [];
      const textDraws: { text: string; fillStyle: string; font: string }[] = [];
      let fillStyle = "#000000";
      let strokeStyle = "#000000";
      let font = "16px monospace";

      const ctx = {
        get fillStyle() {
          return fillStyle;
        },
        set fillStyle(v: string) {
          fillStyle = v;
        },
        get strokeStyle() {
          return strokeStyle;
        },
        set strokeStyle(v: string) {
          strokeStyle = v;
        },
        get font() {
          return font;
        },
        set font(v: string) {
          font = v;
        },
        lineWidth: 1,
        shadowColor: "transparent",
        shadowBlur: 0,
        shadowOffsetY: 0,
        textAlign: "left" as CanvasTextAlign,
        textBaseline: "middle" as CanvasTextBaseline,
        save: () => {},
        restore: () => {},
        beginPath: () => {},
        moveTo: () => {},
        arcTo: () => {},
        closePath: () => {},
        rect: () => {},
        fill: () => {},
        stroke: () => {},
        clip: () => {},
        fillRect: (x: number, y: number, w: number, h: number) => {
          rectFills.push({ fillStyle: String(fillStyle), x, y, w, h });
        },
        fillText: (text: string) => {
          textDraws.push({ text, fillStyle: String(fillStyle), font });
        },
        measureText: (text: string) => {
          const pxMatch = /(\d+)px/.exec(font);
          const px = pxMatch ? Number(pxMatch[1]) : 24;
          return { width: text.length * px * 0.62 } as TextMetrics;
        },
      } as unknown as CanvasRenderingContext2D;

      return { ctx, rectFills, textDraws };
    }

    // 1. Default position is top-center & pre-start 0.00 renders white stripe + white text
    const preMock = createMockHudCtx();
    const defaultBox = renderStopwatchHudToCanvas(preMock.ctx, 1080, 1920, {
      elapsedSec: 0,
      state: "pre",
    });
    expect(defaultBox).not.toBeNull();
    if (!defaultBox) return;
    const boxCenterX = defaultBox.x + defaultBox.width / 2;
    expect(Math.abs(boxCenterX - 540)).toBeLessThanOrEqual(2);
    expect(defaultBox.y).toBeLessThan(300);
    expect(preMock.rectFills.some((r) => r.fillStyle === "#ffffff")).toBe(true);
    expect(
      preMock.textDraws.find((t) => t.text === "0.00")?.fillStyle,
    ).toBe("#ffffff");

    // 2. Running state turns Green (#22c55e) & Finished state turns Red (#ef4444)
    const runMock = createMockHudCtx();
    renderStopwatchHudToCanvas(runMock.ctx, 1080, 1920, {
      elapsedSec: 6.45,
      state: "running",
    });
    expect(runMock.rectFills.some((r) => r.fillStyle === "#22c55e")).toBe(true);

    const stopMock = createMockHudCtx();
    renderStopwatchHudToCanvas(stopMock.ctx, 1080, 1920, {
      elapsedSec: 12.84,
      state: "finished",
    });
    expect(stopMock.rectFills.some((r) => r.fillStyle === "#ef4444")).toBe(true);

    // 3. Seamless numeric scaling grows smoothly and clamps safely inside frame bounds
    const smallBox = renderStopwatchHudToCanvas(createMockHudCtx().ctx, 1080, 1920, {
      elapsedSec: 12.84,
      state: "finished",
      scale: 0.65,
    });
    const largeBox = renderStopwatchHudToCanvas(createMockHudCtx().ctx, 1080, 1920, {
      elapsedSec: 12.84,
      state: "finished",
      scale: 2.4,
      label: "SUPER LONG COURSE OVERLAY TITLE",
    });
    expect(smallBox!.height).toBeLessThan(defaultBox.height);
    expect(largeBox!.height).toBeGreaterThan(defaultBox.height);
    expect(largeBox!.x).toBeGreaterThanOrEqual(10);
    expect(largeBox!.x + largeBox!.width).toBeLessThanOrEqual(1070);

    // 4. Drag-to-snap grid maps normalized stage coordinates across all 6 anchor positions
    expect(resolveNearestStopwatchHudPosition(0.5, 0.12)).toBe("top-center");
    expect(resolveNearestStopwatchHudPosition(0.1, 0.15)).toBe("top-left");
    expect(resolveNearestStopwatchHudPosition(0.88, 0.2)).toBe("top-right");
    expect(resolveNearestStopwatchHudPosition(0.5, 0.85)).toBe("bottom-center");
    expect(resolveNearestStopwatchHudPosition(0.12, 0.85)).toBe("bottom-left");
    expect(resolveNearestStopwatchHudPosition(0.9, 0.85)).toBe("bottom-right");

    // 5. Compare per-cell HUD clocks match White -> Green -> Red traffic-light states
    const cell = { x: 0, y: 0, width: 540, height: 960 };
    const cmpPre = createMockHudCtx();
    renderCompareCellHud(cmpPre.ctx, cell, {
      label: "Run A",
      relSec: -0.5,
      runDurationSec: 11.9,
      fastestRunSec: 11.9,
      compareFinishedCount: 2,
      showTimer: true,
    });
    expect(cmpPre.rectFills.some((r) => r.fillStyle === "#ffffff")).toBe(true);

    const cmpRun = createMockHudCtx();
    renderCompareCellHud(cmpRun.ctx, cell, {
      label: "Run A",
      relSec: 4.2,
      runDurationSec: 11.9,
      fastestRunSec: 11.9,
      compareFinishedCount: 2,
      showTimer: true,
    });
    expect(cmpRun.rectFills.some((r) => r.fillStyle === "#22c55e")).toBe(true);

    const cmpFin = createMockHudCtx();
    renderCompareCellHud(cmpFin.ctx, cell, {
      label: "Run B",
      relSec: 12.5,
      runDurationSec: 12.28,
      fastestRunSec: 11.9,
      compareFinishedCount: 2,
      showTimer: true,
      hudScale: 1.35,
    });
    expect(cmpFin.rectFills.some((r) => r.fillStyle === "#ef4444")).toBe(true);
    expect(cmpFin.textDraws.some((t) => t.text === "+0.38")).toBe(true);
  });

  it("renders authentic athlete WebP + SVG canvas HUD previews and 1-tap sample run sandbox on /lab Hub", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const root = process.cwd();
    const hubSrc = fs.readFileSync(
      path.join(root, "src/components/views/video-lab/VideoLabHubLanding.tsx"),
      "utf8",
    );
    const videoLabViewSrc = fs.readFileSync(
      path.join(root, "src/components/views/ASRVideoLabView.tsx"),
      "utf8",
    );

    // 1. Real athlete WebP frames (~5s Stopwatch frame, 4-frame-offset same-athlete Compare split with bold black barrier, full-height red ON YOUR RIGHT checkpoint at left rail corner)
    for (const rel of [
      "public/posters/lab-stopwatch.webp",
      "public/posters/lab-compare-a.webp",
      "public/posters/lab-compare-b.webp",
      "public/posters/lab-checkpoints.webp",
    ]) {
      expect(fs.existsSync(path.join(root, rel))).toBe(true);
    }
    expect(hubSrc).toContain("/posters/lab-stopwatch.webp");
    expect(hubSrc).toContain("/posters/lab-compare-a.webp");
    expect(hubSrc).toContain("/posters/lab-compare-b.webp");
    expect(hubSrc).toContain("/posters/lab-checkpoints.webp");
    expect(hubSrc).toContain("gap-[4px] sm:gap-[5px] lg:gap-[7px] bg-black");
    expect(hubSrc).toContain("04.82");
    expect(hubSrc).not.toContain("05.14");
    expect(hubSrc).not.toContain("05.38");
    expect(hubSrc).not.toContain("GO OVER");
    expect(hubSrc).toContain("ON YOUR RIGHT");
    expect(hubSrc).toContain('x1="34"');
    expect(hubSrc).toContain('y1="92.5"');
    expect(hubSrc).toContain('y2="-30"');
    expect(hubSrc).toContain('stroke="#ef4444"');

    // 2. Decluttered Hub cards (no 01/02/03 indices, no 1 clip / 2–4 clips / Course rules meta tags, no bottom "No clip handy?" sample strip) + sessionClip continuity handoff
    expect(hubSrc).not.toContain('"01"');
    expect(hubSrc).not.toContain('"02"');
    expect(hubSrc).not.toContain('"03"');
    expect(hubSrc).not.toContain("1 clip");
    expect(hubSrc).not.toContain("2–4 clips");
    expect(hubSrc).not.toContain("Course rules");
    expect(hubSrc).not.toContain("No clip handy?");
    expect(hubSrc).not.toContain("Iron Works · Stopwatch");
    expect(videoLabViewSrc).toContain("onOpenSessionClipInTool");

    // 3. Unified "ASR Video Lab" branding across Search, Footer, CourseDetails & Submit + zero legacy studio files [SPEED-087]
    expect(fs.existsSync(path.join(root, "src/components/views/studio"))).toBe(
      false,
    );
    expect(
      fs.existsSync(path.join(root, "src/components/views/ASRStudioView.tsx")),
    ).toBe(false);
    const searchSrc = fs.readFileSync(
      path.join(root, "src/components/common/ASRGlobalSearch.tsx"),
      "utf8",
    );
    const footerSrc = fs.readFileSync(
      path.join(root, "src/components/common/ASRFooter.tsx"),
      "utf8",
    );
    const courseDetailsSrc = fs.readFileSync(
      path.join(root, "src/components/inspector/CourseDetails.tsx"),
      "utf8",
    );
    const submitModalSrc = [
      "src/components/common/ASRSubmitModal.tsx",
      "src/components/common/submit/SubmitRunForm.tsx",
    ]
      .map((rel) => fs.readFileSync(path.join(root, rel), "utf8"))
      .join("\n");
    expect(searchSrc).toContain('label: "ASR Video Lab"');
    expect(searchSrc).not.toContain("Apex Video Lab");
    expect(footerSrc).toContain("ASR Video Lab");
    expect(courseDetailsSrc).not.toContain('aria-label="Open in ASR Video Lab"');
    expect(courseDetailsSrc).not.toContain(">Lab</span>");
    expect(courseDetailsSrc).toContain(">Map</span>");
    expect(submitModalSrc).toContain("Frame-time clip in ASR Video Lab");
  });

  it("shares speed-rate cycling, anti-suspension offscreen video decoder class, and exported attribution watermarks across ASR Video Lab tools [SPEED-080 / SPEED-087]", async () => {
    const {
      OFFSCREEN_DECODER_VIDEO_CLASS,
      VIDEO_LAB_SPEED_RATES,
      cycleVideoLabSpeedRate,
      renderVideoLabAttributionWatermark,
    } = await import("../video-lab-shared");

    expect(VIDEO_LAB_SPEED_RATES).toEqual([1, 0.5, 0.25, 1.5]);
    expect(cycleVideoLabSpeedRate(1)).toBe(0.5);
    expect(cycleVideoLabSpeedRate(0.5)).toBe(0.25);
    expect(cycleVideoLabSpeedRate(0.25)).toBe(1.5);
    expect(cycleVideoLabSpeedRate(1.5)).toBe(1);

    expect(OFFSCREEN_DECODER_VIDEO_CLASS).toContain("w-16 h-16");
    expect(OFFSCREEN_DECODER_VIDEO_CLASS).toContain("opacity-[0.01]");
    expect(OFFSCREEN_DECODER_VIDEO_CLASS).not.toContain("w-px");
    expect(OFFSCREEN_DECODER_VIDEO_CLASS).not.toContain("opacity-0");

    const drawnTexts: { text: string; x: number; y: number }[] = [];
    const mockCtx = {
      font: "16px monospace",
      fillStyle: "#000",
      strokeStyle: "#000",
      lineWidth: 1,
      textBaseline: "middle" as CanvasTextBaseline,
      textAlign: "left" as CanvasTextAlign,
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      moveTo: () => {},
      arcTo: () => {},
      arc: () => {},
      closePath: () => {},
      fill: () => {},
      stroke: () => {},
      measureText: (t: string) => ({ width: t.length * 9 }) as TextMetrics,
      fillText: (text: string, x: number, y: number) => {
        drawnTexts.push({ text, x, y });
      },
    } as unknown as CanvasRenderingContext2D;

    renderVideoLabAttributionWatermark(mockCtx, 1080, 1920, { enabled: false });
    expect(drawnTexts).toHaveLength(0);

    renderVideoLabAttributionWatermark(mockCtx, 1080, 1920);
    expect(drawnTexts[0]?.text).toBe("APEXSPEEDRUN.COM");
    expect(drawnTexts[0]!.x).toBeGreaterThan(540);

    renderVideoLabAttributionWatermark(mockCtx, 1080, 1920, {
      courseName: "Tivoli Sprint",
      avoidCorner: "bottom-right",
    });
    expect(drawnTexts[1]?.text).toBe("APEXSPEEDRUN.COM · TIVOLI SPRINT");
    expect(drawnTexts[1]!.x).toBeLessThan(200);
  });

  it("guards Video Lab header/sessionClip registration and derived-data list selectors against Maximum update depth loops", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const noop = () => {};
    const centerNode = "layout-node";

    const headerA = {
      centerContent: centerNode,
      secondaryAction: { label: "Add", onClick: noop },
      primaryAction: { label: "Export", disabled: false, onClick: noop },
    };
    const headerB = {
      centerContent: centerNode,
      secondaryAction: { label: "Add", onClick: noop },
      primaryAction: { label: "Export", disabled: false, onClick: noop },
    };
    expect(isSameHeaderConfig(headerA, headerB)).toBe(true);
    expect(
      isSameHeaderConfig(headerA, {
        ...headerB,
        primaryAction: { label: "Export", disabled: true, onClick: noop },
      }),
    ).toBe(false);

    const dummyFile = new File(["mp4"], "run.mp4", { type: "video/mp4" });
    const clipA = {
      file: dummyFile,
      objectUrl: "blob:test-1",
      filename: "run.mp4",
      meta: null,
      durationSec: 12.4,
      width: 1080,
      height: 1920,
      fps: 60 as const,
      startSec: 1.2,
      stopSec: 10.45,
      label: "Run A",
      courseName: "IRON WORKS",
    };
    expect(isSameSessionClip(clipA, { ...clipA })).toBe(true);
    expect(isSameSessionClip(clipA, { ...clipA, stopSec: 10.48 })).toBe(false);

    const derivedSrc = fs.readFileSync(
      path.join(process.cwd(), "src/hooks/useDerivedData.tsx"),
      "utf8",
    );
    expect(derivedSrc).not.toContain("|| []");
    expect(derivedSrc).toContain("EMPTY_PLAYERS");
    expect(derivedSrc).toContain("EMPTY_COURSES");
    expect(derivedSrc).toContain("EMPTY_TEAMS");
  });

  it("auto-expands Compare slots on Add without overwriting Run A, primes iOS WebKit frame 0, enforces iPhone PWA safe-area clearance, and delivers 1-tap OS-aware MP4 saves [SPEED-094]", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const root = process.cwd();

    const {
      OFFSCREEN_DECODER_VIDEO_CLASS,
      planCompareFileInsertion,
      primeVideoFirstFrame,
    } = await import("../video-lab-shared");
    const { isIosMediaDevice } = await import("../annotator-export");

    // 1. Hidden <video> decoders stay inside viewport (never -left-[9999px]) so iOS WebKit decodes multi-stream frames
    expect(OFFSCREEN_DECODER_VIDEO_CLASS).toContain("left-0 top-0 -z-10");
    expect(OFFSCREEN_DECODER_VIDEO_CLASS).not.toContain("-left-[9999px]");

    // 2. primeVideoFirstFrame nudges HAVE_METADATA (readyState < 2) videos to decode frame 0
    const mockUnprimed = {
      readyState: 1,
      duration: 9.36,
      currentTime: 0,
    } as unknown as HTMLVideoElement;
    primeVideoFirstFrame(mockUnprimed, 0, 9.36);
    expect(mockUnprimed.currentTime).toBeCloseTo(0.001, 5);

    const mockSynced = {
      readyState: 1,
      duration: 9.36,
      currentTime: 0,
    } as unknown as HTMLVideoElement;
    primeVideoFirstFrame(mockSynced, 2.85, 9.36);
    expect(mockSynced.currentTime).toBeCloseTo(2.85, 5);

    const mockAlreadyReady = {
      readyState: 2,
      duration: 9.36,
      currentTime: 0,
    } as unknown as HTMLVideoElement;
    primeVideoFirstFrame(mockAlreadyReady, 0, 9.36);
    expect(mockAlreadyReady.currentTime).toBe(0);

    // 3. planCompareFileInsertion fills empty slots and auto-expands 2 -> 3 -> 4 instead of clobbering Run A
    expect(
      planCompareFileInsertion([false, false, false, false], 2, 2, 0),
    ).toEqual({
      nextSlotCount: 2,
      targetSlots: [0, 1],
      nextActiveSlot: 0,
    });
    expect(
      planCompareFileInsertion([true, false, false, false], 2, 1, 0),
    ).toEqual({
      nextSlotCount: 2,
      targetSlots: [1],
      nextActiveSlot: 1,
    });
    // Bug fix: 2 clips loaded + tapping top-bar "Add" with 1 clip expands to 3 slots and fills Slot C (index 2)!
    expect(
      planCompareFileInsertion([true, true, false, false], 2, 1, 0),
    ).toEqual({
      nextSlotCount: 3,
      targetSlots: [2],
      nextActiveSlot: 2,
    });
    expect(
      planCompareFileInsertion([true, true, true, false], 3, 1, 0),
    ).toEqual({
      nextSlotCount: 4,
      targetSlots: [3],
      nextActiveSlot: 3,
    });
    // All 4 slots full + 1 incoming clip replaces activeSlotIdx cleanly
    expect(
      planCompareFileInsertion([true, true, true, true], 4, 1, 2),
    ).toEqual({
      nextSlotCount: 4,
      targetSlots: [2],
      nextActiveSlot: 2,
    });

    expect(typeof isIosMediaDevice()).toBe("boolean");

    // 4. iPhone PWA safe-area clearance + 1-tap split Export + paused-muted WebKit guard across all 3 tools
    const stopwatchSrc = fs.readFileSync(
      path.join(root, "src/components/views/video-lab/ASRStopwatchTool.tsx"),
      "utf8",
    );
    const compareSrc = fs.readFileSync(
      path.join(root, "src/components/views/video-lab/ASRCompareTool.tsx"),
      "utf8",
    );
    const annotatorSrc = fs.readFileSync(
      path.join(root, "src/components/views/ASRVideoAnnotator.tsx"),
      "utf8",
    );
    const annotatorSidebarSrc = fs.readFileSync(
      path.join(root, "src/components/views/annotator/AnnotatorSidebar.tsx"),
      "utf8",
    );
    const annotatorTransportSrc = fs.readFileSync(
      path.join(
        root,
        "src/components/views/annotator/AnnotatorTransportBar.tsx",
      ),
      "utf8",
    );
    const hubSrc = fs.readFileSync(
      path.join(root, "src/components/views/video-lab/VideoLabHubLanding.tsx"),
      "utf8",
    );
    const headerSrc = fs.readFileSync(
      path.join(root, "src/components/views/video-lab/VideoLabHeader.tsx"),
      "utf8",
    );
    const topBarSrc = fs.readFileSync(
      path.join(root, "src/components/views/annotator/AnnotatorTopBar.tsx"),
      "utf8",
    );
    const exportModalSrc = fs.readFileSync(
      path.join(root, "src/components/views/video-lab/VideoLabExportModal.tsx"),
      "utf8",
    );
    const exporterLibSrc = fs.readFileSync(
      path.join(root, "src/lib/annotator-export.ts"),
      "utf8",
    );

    for (const src of [
      stopwatchSrc,
      compareSrc,
      annotatorSidebarSrc,
      annotatorTransportSrc,
      hubSrc,
      exportModalSrc,
    ]) {
      expect(src).toContain("--safe-bottom");
    }
    for (const src of [
      stopwatchSrc,
      compareSrc,
      annotatorSidebarSrc,
      annotatorTransportSrc,
      hubSrc,
      headerSrc,
      topBarSrc,
    ]) {
      expect(src).toContain("safe-area-inset-left");
      expect(src).toContain("safe-area-inset-right");
    }

    // 1-tap split [Export | ▾] + OS-aware delivery + iOS Camera Roll "Save Video" primary CTA
    expect(headerSrc).toContain("primaryAction.onOpenOptions");
    expect(topBarSrc).toContain("onDirectExport");
    expect(exportModalSrc).toContain("<span>Save Video</span>");
    expect(exportModalSrc).toContain("<span>Save to Files</span>");
    expect(stopwatchSrc).toContain("deliverCompletedMp4Export");
    expect(compareSrc).toContain("deliverCompletedMp4Export");
    expect(annotatorSrc).toContain("deliverCompletedMp4Export");

    // Paused-muted iOS WebKit frame-0 decode guard & zero competing videoTrack.canDecode() allocation inside probeVideoFile()
    expect(stopwatchSrc).toContain("muted={isMuted || !isPlaying}");
    expect(compareSrc).toContain("!isPlaying || isPreviewMuted");
    expect(annotatorSrc).toContain("muted={isMuted || !isPlaying}");
    const probeStartIdx = exporterLibSrc.indexOf(
      "export async function probeVideoFile",
    );
    expect(probeStartIdx).toBeGreaterThan(0);
    const probeFnBlock = exporterLibSrc.slice(
      probeStartIdx,
      probeStartIdx + 1800,
    );
    expect(probeFnBlock).not.toContain("videoTrack.canDecode()");
  });

  it("delivers zero-modal inline export + 0ms cached re-export, full-width Compare dock + auto-compacting slots + Auto-Race, floating Checkpoints stage bar, and 1-tap 3x2 Stopwatch position grid [SPEED-095]", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const root = process.cwd();

    const {
      DEFAULT_VIDEO_LAB_EXPORT_PREFS,
      VIDEO_LAB_EXPORT_PREFS_KEY,
      compactCompareSlotsOnRemove,
      loadVideoLabExportPrefs,
      saveVideoLabExportPrefs,
      shouldAutoSwitchCompareToRace,
    } = await import("../video-lab-shared");

    // 1. Compare slot compaction on remove: 2-slot clears in place; 3–4 slots shift down & auto-shrink 4 -> 3 -> 2
    expect(
      compactCompareSlotsOnRemove([true, true, false, false], 2, 0, 0),
    ).toEqual({
      slotOrder: [0, 1, 2, 3],
      clearedOriginalSlot: 0,
      nextSlotCount: 2,
      nextActiveSlot: 0,
    });
    expect(
      compactCompareSlotsOnRemove([true, true, true, false], 3, 1, 2),
    ).toEqual({
      slotOrder: [0, 2, 3, 1],
      clearedOriginalSlot: 1,
      nextSlotCount: 2,
      nextActiveSlot: 1,
    });
    expect(
      compactCompareSlotsOnRemove([true, true, true, true], 4, 1, 3),
    ).toEqual({
      slotOrder: [0, 2, 3, 1],
      clearedOriginalSlot: 1,
      nextSlotCount: 3,
      nextActiveSlot: 2,
    });

    // 2. Smart Auto-Race readiness: triggers once >=2 visible clips all have Start and >=2 have Stop > Start
    expect(
      shouldAutoSwitchCompareToRace(
        [
          { hasClip: true, syncSec: 1.2, startMarked: true, finishSec: 9.4 },
          { hasClip: true, syncSec: 0, startMarked: false, finishSec: null },
        ],
        2,
      ),
    ).toBe(false);
    expect(
      shouldAutoSwitchCompareToRace(
        [
          { hasClip: true, syncSec: 1.2, startMarked: true, finishSec: 9.4 },
          { hasClip: true, syncSec: 0.8, startMarked: true, finishSec: 9.1 },
        ],
        2,
      ),
    ).toBe(true);
    // When 3 clips are visible, waits until the 3rd clip at least has Start marked
    expect(
      shouldAutoSwitchCompareToRace(
        [
          { hasClip: true, syncSec: 1.2, startMarked: true, finishSec: 9.4 },
          { hasClip: true, syncSec: 0.8, startMarked: true, finishSec: 9.1 },
          { hasClip: true, syncSec: 0, startMarked: false, finishSec: null },
        ],
        3,
      ),
    ).toBe(false);
    expect(
      shouldAutoSwitchCompareToRace(
        [
          { hasClip: true, syncSec: 1.2, startMarked: true, finishSec: 9.4 },
          { hasClip: true, syncSec: 0.8, startMarked: true, finishSec: 9.1 },
          { hasClip: true, syncSec: 2.0, startMarked: true, finishSec: null },
        ],
        3,
      ),
    ).toBe(true);

    // 3. Persisted Video Lab export preferences round-trip cleanly with defensive fallback
    const prevStorage = globalThis.localStorage;
    const mem = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => {
          mem.set(k, v);
        },
        removeItem: (k: string) => {
          mem.delete(k);
        },
      },
    });
    try {
      expect(loadVideoLabExportPrefs()).toEqual(DEFAULT_VIDEO_LAB_EXPORT_PREFS);
      saveVideoLabExportPrefs({ quality: "standard", showWatermark: false });
      expect(loadVideoLabExportPrefs()).toEqual({
        quality: "standard",
        includeAudio: true,
        showWatermark: false,
        freezeSfx: true,
      });
      mem.set(VIDEO_LAB_EXPORT_PREFS_KEY, "{broken-json");
      expect(loadVideoLabExportPrefs()).toEqual(DEFAULT_VIDEO_LAB_EXPORT_PREFS);
    } finally {
      Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: prevStorage,
      });
    }

    // 4. Header registration guard tracks inline export progress updates
    const noop = () => {};
    expect(
      isSameHeaderConfig(
        {
          primaryAction: {
            label: "Export",
            onClick: noop,
            progressPercent: 24,
          },
        },
        {
          primaryAction: {
            label: "Export",
            onClick: noop,
            progressPercent: 52,
          },
        },
      ),
    ).toBe(false);

    // 5. Architectural invariants across Video Lab components
    const headerSrc = fs.readFileSync(
      path.join(root, "src/components/views/video-lab/VideoLabHeader.tsx"),
      "utf8",
    );
    const topBarSrc = fs.readFileSync(
      path.join(root, "src/components/views/annotator/AnnotatorTopBar.tsx"),
      "utf8",
    );
    const compareSrc = fs.readFileSync(
      path.join(root, "src/components/views/video-lab/ASRCompareTool.tsx"),
      "utf8",
    );
    const stopwatchSrc = fs.readFileSync(
      path.join(root, "src/components/views/video-lab/ASRStopwatchTool.tsx"),
      "utf8",
    );
    const annotatorSrc = [
      fs.readFileSync(
        path.join(root, "src/components/views/ASRVideoAnnotator.tsx"),
        "utf8",
      ),
      fs.readFileSync(
        path.join(
          root,
          "src/components/views/annotator/useAnnotatorCanvasInteractions.ts",
        ),
        "utf8",
      ),
    ].join("\n");
    const stageToolbarSrc = fs.readFileSync(
      path.join(
        root,
        "src/components/views/annotator/AnnotatorStageToolbar.tsx",
      ),
      "utf8",
    );
    const sidebarSrc = fs.readFileSync(
      path.join(root, "src/components/views/annotator/AnnotatorSidebar.tsx"),
      "utf8",
    );
    const transportSrc = fs.readFileSync(
      path.join(
        root,
        "src/components/views/annotator/AnnotatorTransportBar.tsx",
      ),
      "utf8",
    );

    // Zero-modal inline progress + 1-click tool switcher
    expect(headerSrc).toContain('aria-label="Switch Video Lab tool"');
    expect(headerSrc).toContain("primaryAction.progressPercent");
    expect(topBarSrc).toContain('aria-label="Switch Video Lab tool"');
    expect(topBarSrc).toContain("exportProgressPercent");
    expect(topBarSrc).not.toContain("pr-14");

    // Compare full-width bottom dock (no right desktop aside, no manual 2|3|4 count switcher)
    expect(compareSrc).not.toContain("lg:flex-row");
    expect(compareSrc).not.toContain('aria-label="Number of clips"');
    expect(compareSrc).toContain("compactCompareSlotsOnRemove");
    expect(compareSrc).toContain("shouldAutoSwitchCompareToRace");
    expect(compareSrc).toContain("progressPercent: isExporting");

    // Checkpoints floating stage toolbar (zero canvas shift), 16px poly drag threshold, 24px timeline marker touch target
    expect(annotatorSrc).toContain(
      "pointer-events-none absolute bottom-2 left-2 right-2 z-20 flex justify-center",
    );
    expect(annotatorSrc).toContain("(isPoly ? 16 : 12)");
    expect(annotatorSrc).toContain("stagePinchRef");
    expect(stageToolbarSrc).toContain("rounded-xl border border-zinc-800");
    expect(transportSrc).toContain("after:-inset-2");
    expect(sidebarSrc).toContain(
      '(drawingState.active || eraserActive) && "hidden lg:block"',
    );

    // Stopwatch 1-tap 3x2 position grid, pinch HUD scale, persistent netRunSec badge, inline progress
    expect(stopwatchSrc).not.toContain("stopwatch-corner-select");
    expect(stopwatchSrc).toContain('role="radiogroup"');
    expect(stopwatchSrc).toContain("pinchScaleRef");
    expect(stopwatchSrc).toContain("netRunSec");
    expect(stopwatchSrc).toContain("progressPercent: isExporting");
  });

  it("maximizes mobile video canvas height, unifies live WYSIWYG attribution watermarks, adds ±1f mark nudges + paused-canvas drag scrubbing + 1-tap Auto trim, and bridges Stopwatch -> Submit [SPEED-096]", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const root = process.cwd();

    const videoLabViewSrc = fs.readFileSync(
      path.join(root, "src/components/views/ASRVideoLabView.tsx"),
      "utf8",
    );
    const headerSrc = fs.readFileSync(
      path.join(root, "src/components/views/video-lab/VideoLabHeader.tsx"),
      "utf8",
    );
    const hubSrc = fs.readFileSync(
      path.join(root, "src/components/views/video-lab/VideoLabHubLanding.tsx"),
      "utf8",
    );
    const stopwatchSrc = fs.readFileSync(
      path.join(root, "src/components/views/video-lab/ASRStopwatchTool.tsx"),
      "utf8",
    );
    const compareSrc = fs.readFileSync(
      path.join(root, "src/components/views/video-lab/ASRCompareTool.tsx"),
      "utf8",
    );
    const annotatorSrc = [
      fs.readFileSync(
        path.join(root, "src/components/views/ASRVideoAnnotator.tsx"),
        "utf8",
      ),
      fs.readFileSync(
        path.join(
          root,
          "src/components/views/annotator/useAnnotatorCanvasInteractions.ts",
        ),
        "utf8",
      ),
    ].join("\n");
    const annotatorTopBarSrc = fs.readFileSync(
      path.join(root, "src/components/views/annotator/AnnotatorTopBar.tsx"),
      "utf8",
    );
    const annotatorSidebarSrc = fs.readFileSync(
      path.join(root, "src/components/views/annotator/AnnotatorSidebar.tsx"),
      "utf8",
    );
    const annotatorStageToolbarSrc = fs.readFileSync(
      path.join(
        root,
        "src/components/views/annotator/AnnotatorStageToolbar.tsx",
      ),
      "utf8",
    );
    const annotatorTransportSrc = fs.readFileSync(
      path.join(
        root,
        "src/components/views/annotator/AnnotatorTransportBar.tsx",
      ),
      "utf8",
    );
    const annotatorExportModalSrc = fs.readFileSync(
      path.join(
        root,
        "src/components/views/annotator/AnnotatorExportModal.tsx",
      ),
      "utf8",
    );
    const exporterLibSrc = fs.readFileSync(
      path.join(root, "src/lib/annotator-export.ts"),
      "utf8",
    );

    // 1. Dynamic tool title in header, streamlined switcher (no "All tools"), compact Hub session pill, and cross-tool timing mark continuity into Checkpoints
    expect(headerSrc).toContain("activeToolLabel");
    expect(videoLabViewSrc).not.toContain('label: "All tools"');
    expect(annotatorTopBarSrc).not.toContain('label: "All tools"');
    expect(annotatorTopBarSrc).not.toContain("hidden md:inline-flex");
    expect(videoLabViewSrc).toContain("initialTimingMarks={pendingCheckpointMarks}");
    expect(hubSrc).not.toContain("onOpenSessionClipInTool(");
    expect(hubSrc).toContain("onClearSessionClip");

    // 2. Live WYSIWYG canvas watermark preview + MP4 export parity across all 3 tools
    expect(stopwatchSrc).toContain("renderVideoLabAttributionWatermark");
    expect(compareSrc).toContain("renderVideoLabAttributionWatermark");
    expect(annotatorSrc).toContain("renderVideoLabAttributionWatermark");
    expect(exporterLibSrc).toContain("renderVideoLabAttributionWatermark");
    expect(annotatorExportModalSrc).toContain('id: "checkpoints-watermark"');

    // 3. Stopwatch: Start & Stop ±1f nudges, non-destructive Clear Start, paused-canvas drag frame-scrubbing, draggable timeline pins, Auto trim, and Submit Run draft bridge
    expect(stopwatchSrc).toContain("nudgeStartFrames");
    expect(stopwatchSrc).toContain("nudgeStopFrames");
    expect(stopwatchSrc).not.toContain("setStartSec(null);\n                    setStopSec(null);");
    expect(stopwatchSrc).toContain("lastScrubStepX");
    expect(stopwatchSrc).toContain("handleAutoPadTrim");
    expect(stopwatchSrc).toContain("setSubmitDraft");

    // 4. Compare: 4-row mobile chrome (compact header layout popover, no <md duplicate layout row, no duplicate top-bar "Add"), merged [Race] + tap-to-edit/tap-again-to-rename slot tabs, Stop ±1f nudges, Auto trim
    expect(compareSrc).toContain("showMobileLayoutMenu");
    expect(compareSrc).not.toContain('<div className="md:hidden px-2.5');
    expect(compareSrc).not.toContain("Pencil");
    expect(compareSrc).toContain("focusSlotForEdit");
    expect(compareSrc).toContain("nudgeActiveFinishFrames");
    expect(compareSrc).toContain("handleAutoPadTrim");

    // 5. Checkpoints: mobile flex-1 stage + flex-none bottom dock with horizontal pill strip & collapsible inspector, no duplicate floating Resume button, no redundant 5-chip rule row, paused-canvas drag frame-scrubbing, and timed Start/Stop reference pins
    expect(annotatorSrc).toContain("flex-1 lg:flex-[3]");
    expect(annotatorSrc).not.toContain("flex-[1.45] lg:flex-[3]");
    expect(annotatorSrc).toContain("isScrubbingFrames");
    expect(annotatorSidebarSrc).toContain("flex-none lg:h-full");
    expect(annotatorSidebarSrc).not.toContain("w-full flex-1 lg:flex-none");
    expect(annotatorSidebarSrc).toContain("mobileDrawerKfId");
    expect(annotatorSidebarSrc).not.toContain("toggleRuleCaptionChip");
    expect(annotatorStageToolbarSrc).not.toContain("<span>Resume</span>");
    expect(annotatorTransportSrc).toContain("referenceStartSec");
    expect(annotatorTransportSrc).toContain("referenceStopSec");
    expect(annotatorTransportSrc).toContain("onAutoPadTrim");
  });

  it("caps live preview canvas buffers by viewport tier without upscaling smaller clips (SPEED-138)", () => {
    expect(getRecommendedPreviewMaxEdge(390)).toBe(1080);
    expect(getRecommendedPreviewMaxEdge(900)).toBe(1440);
    expect(getRecommendedPreviewMaxEdge(1440)).toBe(1920);

    // 4K 16:9 clip on mobile -> 1080x608 even-pixel preview buffer (~12.6x fewer pixels than 3840x2160)
    const mobile4k = computePreviewCanvasDimensions(3840, 2160, 1080);
    expect(mobile4k.width).toBe(1080);
    expect(mobile4k.height).toBe(608);
    expect(mobile4k.width % 2).toBe(0);
    expect(mobile4k.height % 2).toBe(0);

    // 4K 9:16 vertical phone clip on desktop -> 1080x1920 preview buffer
    const portrait4k = computePreviewCanvasDimensions(2160, 3840, 1920);
    expect(portrait4k).toEqual({ width: 1080, height: 1920, scale: 0.5 });

    // Sub-cap 720p clip never upscales
    expect(computePreviewCanvasDimensions(1280, 720, 1920)).toEqual({
      width: 1280,
      height: 720,
      scale: 1,
    });
  });

  it("snaps timeline scrubbing magnetically to nearby checkpoints/marks and gears down slow drags to 1f precision (SPEED-138)", () => {
    // 20s clip on 400px track with 8px snap radius -> 0.40s snap window
    const hit = snapTimelineTimeToDetents(
      4.82,
      20,
      400,
      [1.2, 5.0, 14.4],
      8,
    );
    expect(hit.snapped).toBe(true);
    expect(hit.timeSec).toBe(5.0);
    expect(hit.snappedDetentSec).toBe(5.0);

    const miss = snapTimelineTimeToDetents(
      7.5,
      20,
      400,
      [1.2, 5.0, 14.4],
      8,
    );
    expect(miss.snapped).toBe(false);
    expect(miss.timeSec).toBeCloseTo(7.5, 4);

    // Dual-gear velocity scrubbing: slow drag (< 0.16 px/ms) steps 1f per 11px; fast swipe (>= 0.55 px/ms) traverses full track
    const fine = computeDualGearScrubDeltaSec(11, 0.06, 60, 330, 30);
    expect(fine.gear).toBe("fine");
    expect(fine.deltaSec).toBeCloseTo(1 / 60, 5);

    const glide = computeDualGearScrubDeltaSec(22, 0.35, 60, 330, 30);
    expect(glide.gear).toBe("glide");
    expect(glide.deltaSec).toBeGreaterThan(22 * (1 / 60 / 11));
    expect(glide.deltaSec).toBeLessThan(22 * (30 / 330));

    const coarse = computeDualGearScrubDeltaSec(165, 0.85, 60, 330, 30);
    expect(coarse.gear).toBe("coarse");
    expect(coarse.deltaSec).toBeCloseTo(15, 4);
  });

  it("coalesces rapid hardware video seeks while video.seeking is true and flushes the latest timestamp onSeeked (SPEED-138)", () => {
    const controller = createCoalescedSeekController();
    const writes: number[] = [];
    const mockVideo = {
      _t: 0,
      seeking: false,
      get currentTime() {
        return this._t;
      },
      set currentTime(v: number) {
        this._t = v;
        writes.push(v);
      },
    };

    // First seek applies immediately
    expect(controller.seek(mockVideo, 2.5)).toBe(true);
    expect(writes).toEqual([2.5]);

    // Hardware decoder busy -> rapid intermediate touch scrub targets coalesce without spamming currentTime
    mockVideo.seeking = true;
    expect(controller.seek(mockVideo, 3.1)).toBe(false);
    expect(controller.seek(mockVideo, 3.8)).toBe(false);
    expect(controller.seek(mockVideo, 4.4)).toBe(false);
    expect(controller.hasPending(mockVideo)).toBe(true);
    expect(writes).toEqual([2.5]);

    // Decoder finishes in-flight seek -> onSeeked flushes ONLY the latest target (4.4s)
    mockVideo.seeking = false;
    expect(controller.flush(mockVideo)).toBe(true);
    expect(controller.hasPending(mockVideo)).toBe(false);
    expect(writes).toEqual([2.5, 4.4]);
  });

  it("exposes visual 2, 3, and 4-frame grid templates before clip upload and switches templates losslessly (SPEED-139)", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const root = process.cwd();

    const {
      COMPARE_LAYOUT_GROUPS,
      computeCompareCellRects,
      findCompareLayoutMeta,
      clampCompareBorderPx,
      DEFAULT_COMPARE_BORDER_PX,
      getCompareLayoutsForCount,
      isLayoutValidForCount,
      resolveCompareCanvasDimensions,
      resolveCompareCanvasGapPx,
    } = await import("../video-lab-export");
    const {
      loadCompareBorderPx,
      planCompareFileInsertion,
      planCompareTemplateSwitch,
      saveCompareBorderPx,
    } = await import("../video-lab-shared");

    // 1. Pruned equal-frame 2-, 3-, and 4-frame template matrix (asymmetric hero splits & aspect-nonsensical 4-sliver strips removed)
    expect(COMPARE_LAYOUT_GROUPS.map((g) => g.count)).toEqual([2, 3, 4]);
    const allIds = COMPARE_LAYOUT_GROUPS.flatMap((g) =>
      g.options.map((o) => o.id),
    );
    expect(allIds).toEqual([
      "2-side",
      "2-stack",
      "3-side",
      "3-stack",
      "4-grid",
      "4-side",
      "4-stack",
    ]);

    // Aspect-specific 4-frame filtering: 9:16 cuts 4-side slivers; 16:9 cuts 4-stack slivers; 1:1 offers 2x2
    expect(getCompareLayoutsForCount(4, "9:16").map((o) => o.id)).toEqual([
      "4-grid",
      "4-stack",
    ]);
    expect(getCompareLayoutsForCount(4, "16:9").map((o) => o.id)).toEqual([
      "4-grid",
      "4-side",
    ]);
    expect(getCompareLayoutsForCount(4, "1:1").map((o) => o.id)).toEqual([
      "4-grid",
    ]);
    expect(getCompareLayoutsForCount(4, "9:16")).toBe(
      getCompareLayoutsForCount(4, "9:16"),
    );
    expect(isLayoutValidForCount("4-side", 4, "9:16")).toBe(false);
    expect(isLayoutValidForCount("4-side", 4, "16:9")).toBe(true);
    expect(isLayoutValidForCount("4-stack", 4, "16:9")).toBe(false);
    expect(isLayoutValidForCount("4-stack", 4, "9:16")).toBe(true);

    expect(findCompareLayoutMeta("4-side")?.count).toBe(4);
    expect(findCompareLayoutMeta("4-side")?.option.badgeLabel).toBe("4 Cols");
    expect(findCompareLayoutMeta("3-stack")?.count).toBe(3);

    // Adjustable 0..12px border line scaling across preview (720p), 1080p, and 4K (2160p short edge)
    expect(DEFAULT_COMPARE_BORDER_PX).toBe(2);
    expect(clampCompareBorderPx(-4)).toBe(0);
    expect(clampCompareBorderPx(2.4)).toBe(2);
    expect(clampCompareBorderPx(99)).toBe(12);
    expect(resolveCompareCanvasGapPx(0, 720, 1280)).toBe(0);
    expect(resolveCompareCanvasGapPx(0, 1080, 1920)).toBe(0);
    expect(resolveCompareCanvasGapPx(0, 2160, 3840)).toBe(0);
    expect(resolveCompareCanvasGapPx(2, 1080, 1920)).toBe(2);
    expect(resolveCompareCanvasGapPx(2, 2160, 3840)).toBe(4);
    expect(resolveCompareCanvasGapPx(1, 720, 1280)).toBe(1);

    // Zero-border cell rects sit flush edge-to-edge with zero pixel gap
    const flushRects = computeCompareCellRects(1080, 1920, 2, "2-side", 0);
    expect(flushRects).toEqual([
      { x: 0, y: 0, width: 540, height: 1920 },
      { x: 540, y: 0, width: 540, height: 1920 },
    ]);

    const prevStorage = globalThis.localStorage;
    const borderMem = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => borderMem.get(k) ?? null,
        setItem: (k: string, v: string) => borderMem.set(k, v),
        removeItem: (k: string) => borderMem.delete(k),
      },
    });
    try {
      expect(loadCompareBorderPx()).toBe(2);
      expect(saveCompareBorderPx(0)).toBe(0);
      expect(loadCompareBorderPx()).toBe(0);
      expect(saveCompareBorderPx(6)).toBe(6);
      expect(loadCompareBorderPx()).toBe(6);
    } finally {
      Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: prevStorage,
      });
    }

    // Verify non-overlapping, full-canvas cell coverage across 9:16, 16:9, and 1:1 for every template
    for (const aspect of ["9:16", "16:9", "1:1"] as const) {
      const dims = resolveCompareCanvasDimensions(aspect, 1920);
      for (const group of COMPARE_LAYOUT_GROUPS) {
        for (const opt of getCompareLayoutsForCount(group.count, aspect)) {
          const rects = computeCompareCellRects(
            dims.width,
            dims.height,
            group.count,
            opt.id,
            2,
          );
          expect(rects).toHaveLength(group.count);
          for (let i = 0; i < rects.length; i++) {
            const a = rects[i];
            expect(a.x).toBeGreaterThanOrEqual(0);
            expect(a.y).toBeGreaterThanOrEqual(0);
            expect(a.width).toBeGreaterThan(100);
            expect(a.height).toBeGreaterThan(100);
            expect(a.x + a.width).toBeLessThanOrEqual(dims.width);
            expect(a.y + a.height).toBeLessThanOrEqual(dims.height);
            for (let j = i + 1; j < rects.length; j++) {
              const b = rects[j];
              const separated =
                a.x + a.width <= b.x ||
                b.x + b.width <= a.x ||
                a.y + a.height <= b.y ||
                b.y + b.height <= a.y;
              expect(separated).toBe(true);
            }
          }
        }
      }
    }

    // 2. Template-first upload preserves pre-selected 3- or 4-slot grid even if user adds 1 or 2 clips first
    expect(
      planCompareFileInsertion([false, false, false, false], 4, 2, 0),
    ).toEqual({
      nextSlotCount: 4,
      targetSlots: [0, 1],
      nextActiveSlot: 0,
    });

    // 3. Lossless template switching: freely switches when empty, compacts sparse slots on shrink, blocks destructive shrink
    expect(
      planCompareTemplateSwitch([false, false, false, false], 4, 0),
    ).toEqual({
      canApply: true,
      nextSlotCount: 4,
      slotOrder: [0, 1, 2, 3],
      didReorder: false,
      nextActiveSlot: 0,
    });

    expect(
      planCompareTemplateSwitch([true, false, true, false], 2, 2),
    ).toEqual({
      canApply: true,
      nextSlotCount: 2,
      slotOrder: [0, 2, 1, 3],
      didReorder: true,
      nextActiveSlot: 1,
    });

    expect(
      planCompareTemplateSwitch([true, true, true, false], 2, 0).canApply,
    ).toBe(false);

    // 4. Compare stage & header wire single-line perimeter + interior seam wireframes and adjustable border control
    const compareSrc = fs.readFileSync(
      path.join(root, "src/components/views/video-lab/ASRCompareTool.tsx"),
      "utf8",
    );
    const pickerSrc = fs.readFileSync(
      path.join(root, "src/components/views/video-lab/CompareLayoutPicker.tsx"),
      "utf8",
    );
    expect(compareSrc).toContain("CompareEmptyStagePicker");
    expect(compareSrc).toContain("CompareGridMatrix");
    expect(compareSrc).toContain("CompareBorderControl");
    expect(pickerSrc).toContain("computeCompareDividerLines");

    expect(computeCompareDividerLines(24, 36, 2, "2-side", 1)).toHaveLength(1);
    expect(computeCompareDividerLines(24, 36, 2, "2-stack", 1)).toHaveLength(1);
    expect(computeCompareDividerLines(24, 36, 3, "3-side", 1)).toHaveLength(2);
    expect(computeCompareDividerLines(24, 36, 3, "3-stack", 1)).toHaveLength(2);
    expect(computeCompareDividerLines(24, 36, 4, "4-grid", 1)).toHaveLength(2);
    expect(computeCompareDividerLines(24, 36, 4, "4-side", 1)).toHaveLength(3);
    expect(computeCompareDividerLines(24, 36, 4, "4-stack", 1)).toHaveLength(3);
  });
});
