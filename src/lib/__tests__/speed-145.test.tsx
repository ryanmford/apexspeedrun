// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  VideoPinchZoomStage,
  clampVideoZoomPan,
  computeFocalPinchTransform,
} from "../../components/common/VideoPinchZoomStage";
import {
  shouldPreventNativePageZoom,
  useTouchZoomPolicy,
} from "../../hooks/useTouchZoomPolicy";
import { useShareAction } from "../../hooks/useShareAction";
import { shareOrCopyUrl } from "../asr-utils";
import {
  buildIndexedSearchLocations,
  createSingleCharPrefixMatcher,
  evaluateVideoLabSearchIntent,
  filterAndRankSearchCourses,
} from "../../components/common/search-engine";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = process.cwd();

function collectSourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "__tests__" || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(full, acc);
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

describe("SPEED-145 cross-app convergence (SKILL-108, SKILL-109 v2, modular map/submit/search & lazy Mapbox CSS)", () => {
  let hostEl: HTMLDivElement;
  let reactRoot: Root | null = null;

  beforeEach(() => {
    document.documentElement.removeAttribute("data-route-lock");
    document.documentElement.removeAttribute("data-modal-lock");
    document.body.innerHTML = "";
    hostEl = document.createElement("div");
    document.body.appendChild(hostEl);
    reactRoot = createRoot(hostEl);
  });

  afterEach(() => {
    if (reactRoot) {
      act(() => {
        reactRoot?.unmount();
      });
      reactRoot = null;
    }
    document.documentElement.removeAttribute("data-route-lock");
    document.documentElement.removeAttribute("data-modal-lock");
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("enforces zero flex/inline-flex + truncate mid-letter clipping collisions across all src/**/*.ts(x) files [SKILL-108]", () => {
    const srcDir = path.join(ROOT, "src");
    const files = collectSourceFiles(srcDir);
    expect(files.length).toBeGreaterThan(40);

    const violations: string[] = [];
    const stringLiteralRe = /(["'`])((?:\\.|(?!\1)[^\\\r\n])*)\1/g;

    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      let match: RegExpExecArray | null;
      while ((match = stringLiteralRe.exec(content)) !== null) {
        const raw = match[2];
        if (!raw.includes("truncate") || !raw.includes("flex")) continue;
        // Strip `${...}` placeholders if inside a single-line template literal
        const cleaned = raw.replace(/\$\{[^}]*\}/g, " ");
        const tokens = cleaned.trim().split(/\s+/).filter(Boolean);
        const baseUtilities = tokens.map((t) => t.split(":").pop() || t);
        const hasFlexDisplay = baseUtilities.some(
          (u) => u === "flex" || u === "inline-flex",
        );
        const hasTruncate = baseUtilities.includes("truncate");
        if (hasFlexDisplay && hasTruncate) {
          const rel = path.relative(ROOT, file);
          violations.push(`${rel}: "${raw}"`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("computes focal-point 1x-4x video pinch-zoom transforms and supports passthrough 1-finger scrub, reset pill, and '0' shortcut [SKILL-109 v2]", () => {
    // Near-1x snaps to identity
    expect(clampVideoZoomPan(1.0002, 40, -30, 400, 300)).toEqual({
      scale: 1,
      x: 0,
      y: 0,
    });

    // Pan bounds clamp strictly to ±((scale - 1) * dimension) / 2
    expect(clampVideoZoomPan(2, 500, -500, 400, 300)).toEqual({
      scale: 2,
      x: 200,
      y: -150,
    });
    expect(clampVideoZoomPan(9, 0, 0, 400, 300).scale).toBe(4);

    // Focal-point invariance: pinching 2x around (+50, -30) with zero midpoint drift keeps (+50, -30) stationary
    const focal = computeFocalPinchTransform({
      startScale: 1,
      startX: 0,
      startY: 0,
      startDistance: 100,
      currentDistance: 200,
      startMidOffsetX: 50,
      startMidOffsetY: -30,
      currentMidOffsetX: 50,
      currentMidOffsetY: -30,
      stageWidth: 400,
      stageHeight: 300,
    });
    expect(focal.scale).toBe(2);
    expect(focal.x).toBe(-50);
    expect(focal.y).toBe(30);

    const onZoomChange = vi.fn();
    act(() => {
      reactRoot!.render(
        <div>
          <input id="time-input" defaultValue="" />
          <VideoPinchZoomStage
            passthroughSingleFingerAt1x
            onZoomChange={onZoomChange}
          >
            <video data-testid="stage-video" />
          </VideoPinchZoomStage>
        </div>,
      );
    });

    const stage = hostEl.querySelector(
      "[data-asr-no-page-zoom='true']",
    ) as HTMLDivElement;
    expect(stage).toBeTruthy();
    // At 1x, passthroughSingleFingerAt1x keeps touch-pan-y so 1-finger horizontal scrubbers work
    expect(stage.className).toContain("touch-pan-y");
    expect(hostEl.querySelector("[data-zoom-reset-btn='true']")).toBeNull();

    vi.spyOn(stage, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 400,
      bottom: 300,
      width: 400,
      height: 300,
      toJSON: () => ({}),
    });

    // 2-finger pinch zooms in cleanly
    act(() => {
      const pinchStart = Object.assign(
        new Event("touchstart", { bubbles: true, cancelable: true }),
        {
          touches: [
            { clientX: 150, clientY: 150 },
            { clientX: 250, clientY: 150 },
          ],
        },
      );
      stage.dispatchEvent(pinchStart);
      expect(pinchStart.defaultPrevented).toBe(true);

      const pinchMove = Object.assign(
        new Event("touchmove", { bubbles: true, cancelable: true }),
        {
          touches: [
            { clientX: 90, clientY: 150 },
            { clientX: 310, clientY: 150 },
          ],
        },
      );
      stage.dispatchEvent(pinchMove);
      expect(pinchMove.defaultPrevented).toBe(true);
    });

    // Ctrl + wheel also zooms cleanly
    act(() => {
      const wheelIn = Object.assign(
        new Event("wheel", { bubbles: true, cancelable: true }),
        {
          deltaY: -30,
          ctrlKey: true,
          clientX: 220,
          clientY: 140,
        },
      );
      stage.dispatchEvent(wheelIn);
      expect(wheelIn.defaultPrevented).toBe(true);
    });

    expect(stage.getAttribute("data-video-zoomed")).toBe("true");
    expect(stage.className).toContain("touch-none");
    expect(onZoomChange).toHaveBeenLastCalledWith(true, expect.any(Number));

    const resetBtn = hostEl.querySelector(
      "[data-zoom-reset-btn='true']",
    ) as HTMLButtonElement;
    expect(resetBtn).toBeTruthy();
    expect(resetBtn.className).toContain("min-h-[44px]");
    expect(resetBtn.className).toContain("min-w-[44px]");

    // Pressing '0' inside an <input> must NOT reset video zoom
    const input = hostEl.querySelector("#time-input") as HTMLInputElement;
    act(() => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "0", bubbles: true }),
      );
    });
    expect(stage.getAttribute("data-video-zoomed")).toBe("true");

    // Pressing '0' on window outside form inputs resets back to 1x
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "0",
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(stage.getAttribute("data-video-zoomed")).toBeNull();
    expect(hostEl.querySelector("[data-zoom-reset-btn='true']")).toBeNull();
    expect(onZoomChange).toHaveBeenLastCalledWith(false, 1);
  });

  it("enforces the 4-zone mobile PWA touch & zoom policy across reading surfaces, chrome, /courses, /lab, and open modals [SKILL-109 v2]", () => {
    function PolicyHarness() {
      useTouchZoomPolicy();
      return (
        <div>
          <header data-asr-no-page-zoom="true">
            <button id="chrome-btn" type="button">
              Header
            </button>
          </header>
          <main id="reading-body">
            <p id="reading-p">Leaderboard table</p>
          </main>
          <div id="modal-reading-body">Modal inspector text</div>
        </div>
      );
    }

    act(() => {
      reactRoot!.render(<PolicyHarness />);
    });

    const chromeBtn = hostEl.querySelector("#chrome-btn") as HTMLElement;
    const readingP = hostEl.querySelector("#reading-p") as HTMLElement;
    const modalReading = hostEl.querySelector(
      "#modal-reading-body",
    ) as HTMLElement;

    // Zone 1: Home / Rankings reading copy allows native browser pinch-zoom
    const readGesture = new Event("gesturestart", {
      bubbles: true,
      cancelable: true,
    });
    readingP.dispatchEvent(readGesture);
    expect(readGesture.defaultPrevented).toBe(false);

    // Zone 2: Fixed chrome / lightboxes ([data-asr-no-page-zoom="true"]) block page zoom
    const chromeGesture = new Event("gesturestart", {
      bubbles: true,
      cancelable: true,
    });
    chromeBtn.dispatchEvent(chromeGesture);
    expect(chromeGesture.defaultPrevented).toBe(true);

    // Zone 3: /courses and /lab lock native page zoom while interacting with the route
    document.documentElement.setAttribute("data-route-lock", "lab");
    expect(shouldPreventNativePageZoom(readingP, document)).toBe(true);
    const labGesture = new Event("gesturechange", {
      bubbles: true,
      cancelable: true,
    });
    readingP.dispatchEvent(labGesture);
    expect(labGesture.defaultPrevented).toBe(true);

    // Zone 3 exception: Opening a reading modal (data-modal-lock="true") over /courses or /lab unlocks reading pinch-zoom inside the modal body
    document.documentElement.setAttribute("data-route-lock", "courses");
    document.documentElement.setAttribute("data-modal-lock", "true");
    expect(shouldPreventNativePageZoom(modalReading, document)).toBe(false);
    expect(shouldPreventNativePageZoom(chromeBtn, document)).toBe(true);
  });

  it("distinguishes Web Share AbortError cancellation from fallback clipboard copy in shareOrCopyUrl and useShareAction", async () => {
    vi.useFakeTimers();
    const originalShare = navigator.share;
    const originalClipboard = navigator.clipboard;

    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    // 1. User cancelling native share sheet (AbortError) returns "cancelled" without touching clipboard
    const abortErr = Object.assign(new Error("Share cancelled"), {
      name: "AbortError",
    });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: vi.fn().mockRejectedValue(abortErr),
    });

    const cancelled = await shareOrCopyUrl({
      url: "https://apexspeedrun.com/courses/c4c",
      title: "C4C",
      coarsePointerOnly: false,
    });
    expect(cancelled).toBe("cancelled");
    expect(writeTextMock).not.toHaveBeenCalled();

    // 2. Non-abort share error falls back cleanly to clipboard copy and resets useShareAction status after delay
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: vi.fn().mockRejectedValue(new Error("NotAllowedError")),
    });

    let latestStatus = "idle";
    let runShare!: () => Promise<void>;
    function ShareHarness() {
      const { status, triggerShare } = useShareAction(1200);
      latestStatus = status;
      runShare = async () => {
        await triggerShare({
          url: "https://apexspeedrun.com/players/olof-wood",
          title: "Olof Wood",
          coarsePointerOnly: false,
        });
      };
      return <span>{status}</span>;
    }

    act(() => {
      reactRoot!.render(<ShareHarness />);
    });
    expect(latestStatus).toBe("idle");

    await act(async () => {
      await runShare();
    });
    expect(writeTextMock).toHaveBeenCalledWith(
      "https://apexspeedrun.com/players/olof-wood",
    );
    expect(latestStatus).toBe("copied");

    act(() => {
      vi.advanceTimersByTime(1250);
    });
    expect(latestStatus).toBe("idle");

    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: originalShare,
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: originalClipboard,
    });
  });

  it("extracts modular search-engine helpers, aligns 'Pinned Profile' copy, and lazy-splits Mapbox CSS out of global index.css", () => {
    const locations = buildIndexedSearchLocations([
      {
        name: "C4C",
        city: "Boulder",
        stateProv: "CO",
        country: "USA",
        totalAllTimeRuns: 18,
      } as never,
      {
        name: "RED ROCKS",
        city: "Morrison",
        stateProv: "CO",
        country: "USA",
        totalAllTimeRuns: 9,
      } as never,
      {
        name: "CU QUAD",
        city: "Boulder",
        stateProv: "CO",
        country: "USA",
        totalAllTimeRuns: 6,
      } as never,
    ]);
    expect(locations[0].city).toBe("Boulder");
    expect(locations[0].courseCount).toBe(2);

    const matchB = createSingleCharPrefixMatcher("b");
    expect(matchB("Boulder")).toBe(true);
    expect(matchB("Apex Boulder")).toBe(true);
    expect(matchB("Denver")).toBe(false);

    expect(evaluateVideoLabSearchIntent(["stopwatch"], false)).toEqual({
      matchesVideoLab: true,
      videoLabIsPrimaryIntent: true,
    });

    const rankedCourses = filterAndRankSearchCourses(
      [
        { name: "ALPHA SPRINT", city: "Denver", totalAllTimeRuns: 4 } as never,
        { name: "SPRINT WALL", city: "Boulder", totalAllTimeRuns: 20 } as never,
      ],
      "sprint",
      ["sprint"],
      false,
    );
    expect(rankedCourses[0].name).toBe("SPRINT WALL");

    const globalCss = fs.readFileSync(
      path.join(ROOT, "src", "index.css"),
      "utf8",
    );
    expect(globalCss).not.toContain(".mapboxgl-ctrl-");
    expect(globalCss).toContain("touch-action: manipulation;");
    expect(globalCss).toContain('html[data-route-lock="lab"]');

    for (const rel of [
      "src/components/views/home/HomePinnedCard.tsx",
      "src/components/inspector/PlayerDetails.tsx",
      "src/components/common/ASRGlobalSearch.tsx",
    ]) {
      const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
      expect(src).toContain("Pinned Profile");
      expect(src).not.toContain("Pinned record");
    }
  });
});
