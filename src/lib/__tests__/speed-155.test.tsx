// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  processLiveFeedData,
  shouldPromoteDisplayName,
} from "../asr-data";
import { computeAllState } from "../asr-data-compute";
import { ASRBaseModal } from "../../components/common/ASRBaseModal";
import { ASRGlobalSearch } from "../../components/common/ASRGlobalSearch";
import { useAppStore } from "../../store/useAppStore";
import { useDataStore } from "../../store/useDataStore";
import { useSessionQueueStore } from "../../store/useSessionQueueStore";
import {
  __resetServerCompressionCachesForTests,
  getEntityCacheStats,
  getOrBuildSsrHtml,
  getOrCompressEntity,
  getSsrHtmlCacheStats,
} from "../../../server/compression";
import { getSnapshotHealth } from "../../meta-injector";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let hostEl: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  if (root) {
    const r = root;
    root = null;
    act(() => {
      r.unmount();
    });
  }
  if (hostEl) {
    hostEl.remove();
    hostEl = null;
  }
  useSessionQueueStore.getState().clearQueue();
  useAppStore.setState({ isSearchOpen: false });
  vi.restoreAllMocks();
});

describe("SPEED-155 4-App Audit Convergence", () => {
  it("prefers spaced over spaceless athlete spellings in shouldPromoteDisplayName and back-propagates across earlier runs, feed items, and setters", () => {
    expect(shouldPromoteDisplayName("RyanFord", "Ryan Ford")).toBe(true);
    expect(shouldPromoteDisplayName("Ryan Ford", "RyanFord")).toBe(false);
    expect(shouldPromoteDisplayName("Ryan Ford", "Ryan M. Ford")).toBe(true);
    expect(shouldPromoteDisplayName("", "Taylor Carpenter")).toBe(true);

    const liveCsv = [
      "Athlete,Gender,Course,Result,Date,Video Proof",
      "TaylorCarpenter,M,TIVOLI QUAD,11.80,2026-08-01,https://youtu.be/aaaaaaaaaaa",
      "Taylor Carpenter,M,RED ROCKS SPRINT,14.20,2026-07-15,https://youtu.be/bbbbbbbbbbb",
    ].join("\n");

    const feedProcessed = processLiveFeedData(liveCsv);
    expect(feedProcessed.athleteMetadata["taylorcarpenter"]?.name).toBe("Taylor Carpenter");
    expect(feedProcessed.athleteDisplayNameMap["taylorcarpenter"]).toBe("Taylor Carpenter");
    // Row #1 (parsed while still spaceless) must be back-propagated in courseRunsHistory & recentFeed
    expect(feedProcessed.courseRunsHistory["TIVOLI QUAD"]?.[0]?.athlete).toBe("Taylor Carpenter");
    expect(feedProcessed.recentFeed.map((item) => item.name)).toEqual([
      "Taylor Carpenter",
      "Taylor Carpenter",
    ]);

    // Cross-reconcile setter sheet spaced spelling onto spaceless live-feed runs (and vice versa)
    const state = computeAllState({
      rM: [
        "Rank,Name,Rating,Courses,Country,Setter,Sets,Impact",
        "1,RyanFord,99.50,1,USA,Ryan Ford,2,45",
      ].join("\n"),
      rF: "",
      rLive: [
        "Athlete,Gender,Course,Result,Date,Video Proof",
        "RyanFord,M,TIVOLI QUAD,10.50,2026-08-02,https://youtu.be/ccccccccccc",
      ].join("\n"),
      rSet: [
        "Course,City,Country,Length,Checkpoints,Lead Setter",
        "TIVOLI QUAD,Denver,USA,45,4,Ryan Ford",
      ].join("\n"),
      hasTotalError: false,
      hasPartialError: false,
      seasonYear: 2026,
    });

    expect(state.atMet["ryanford"]?.name).toBe("Ryan Ford");
    expect(state.dnMap["ryanford"]).toBe("Ryan Ford");
    expect(state.data.find((p) => p.pKey === "ryanford")?.name).toBe("Ryan Ford");
    expect(state.settersList.find((s) => s.pKey === "ryanford")?.name).toBe("Ryan Ford");
    expect(state.courseRunsHistory["TIVOLI QUAD"]?.[0]?.athlete).toBe("Ryan Ford");
    expect(state.recentFeed[0]?.name).toBe("Ryan Ford");
  });

  it("surfaces 'Copy Failed' in a rose status pill in ASRBaseModal when clipboard & Web Share fail", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: vi.fn().mockRejectedValue(new Error("Clipboard blocked")),
      },
    });
    const origExecCommand = document.execCommand;
    document.execCommand = vi.fn(() => false);

    try {
      hostEl = document.createElement("div");
      document.body.appendChild(hostEl);
      root = createRoot(hostEl);

      await act(async () => {
        root!.render(
          <MemoryRouter>
            <ASRBaseModal
              isOpen={true}
              onClose={() => {}}
              theme="dark"
              title="TIVOLI QUAD"
              history={[]}
              historyIndex={0}
            >
              <div>Body</div>
            </ASRBaseModal>
          </MemoryRouter>,
        );
      });

      const shareBtn = document.body.querySelector<HTMLButtonElement>(
        'button[aria-label="Share link"]',
      );
      expect(shareBtn).not.toBeNull();

      await act(async () => {
        shareBtn!.click();
      });

      const statusEl = document.body.querySelector<HTMLElement>('[role="status"]');
      expect(statusEl).not.toBeNull();
      expect(statusEl!.textContent).toBe("Copy Failed");
      expect(statusEl!.className).toContain("bg-rose-600");
    } finally {
      document.execCommand = origExecCommand;
    }
  });

  it("supports 1-tap Session Circuit +/check queueing directly inside ASRGlobalSearch course rows", async () => {
    useSessionQueueStore.getState().clearQueue();
    useDataStore.setState({
      masterCourseList: [
        {
          name: "TIVOLI QUAD",
          city: "Denver",
          country: "United States",
          flag: "🇺🇸",
          totalAllTimeRuns: 18,
          parsedCoords: [39.7452, -105.0059],
          searchKey: "tivoli quad denver united states",
        } as never,
      ],
    });
    useAppStore.setState({ isSearchOpen: true });

    hostEl = document.createElement("div");
    document.body.appendChild(hostEl);
    root = createRoot(hostEl);

    await act(async () => {
      root!.render(
        <MemoryRouter>
          <ASRGlobalSearch theme="dark" />
        </MemoryRouter>,
      );
    });

    const addBtn = document.body.querySelector<HTMLButtonElement>(
      'button[aria-label="Add TIVOLI QUAD to session circuit"]',
    );
    expect(addBtn).not.toBeNull();
    expect(addBtn!.getAttribute("aria-pressed")).toBe("false");

    await act(async () => {
      addBtn!.click();
    });

    expect(useSessionQueueStore.getState().queuedCourses).toEqual(["TIVOLI QUAD"]);
    expect(useAppStore.getState().isSearchOpen).toBe(true);

    const removeBtn = document.body.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove TIVOLI QUAD from session circuit"]',
    );
    expect(removeBtn).not.toBeNull();
    expect(removeBtn!.getAttribute("aria-pressed")).toBe("true");

    await act(async () => {
      removeBtn!.click();
    });

    expect(useSessionQueueStore.getState().queuedCourses).toEqual([]);
  });

  it("tracks hits & misses on server entity/SSR caches, exposes snapshot.degraded boolean, and locks zoomed video sheet-swipe & tooltip focus guards", async () => {
    __resetServerCompressionCachesForTests();
    expect(getEntityCacheStats()).toMatchObject({ entries: 0, hits: 0, misses: 0 });
    expect(getSsrHtmlCacheStats()).toMatchObject({ entries: 0, hits: 0, misses: 0 });

    await getOrCompressEntity("v1", "p:ryan-ford", () => '{"ok":true}');
    await getOrCompressEntity("v1", "p:ryan-ford", () => '{"ok":true}');
    expect(getEntityCacheStats()).toMatchObject({ entries: 1, hits: 1, misses: 1 });

    await getOrBuildSsrHtml("v1", "/", async () => ({ html: "<html></html>", statusCode: 200 }));
    await getOrBuildSsrHtml("v1", "/", async () => ({ html: "<html></html>", statusCode: 200 }));
    expect(getSsrHtmlCacheStats()).toMatchObject({ entries: 1, hits: 1, misses: 1 });

    const health = getSnapshotHealth();
    expect(typeof health.degraded).toBe("boolean");

    const repoRoot = path.resolve(__dirname, "../../..");
    const videoModalSrc = fs.readFileSync(
      path.join(repoRoot, "src/components/common/ASRVideoModal.tsx"),
      "utf8",
    );
    expect(videoModalSrc).toContain("enabled: isOpen && !isVideoZoomed");

    const modalBehaviorSrc = fs.readFileSync(
      path.join(repoRoot, "src/hooks/useModalBehavior.ts"),
      "utf8",
    );
    expect(modalBehaviorSrc).toContain('[role="tooltip"]');
  });

  it("keeps ASRHeader search trigger and ASRGlobalSearch dialog free of desktop ⌘K, ESC, and footer hint clutter", async () => {
    const repoRoot = path.resolve(__dirname, "../../..");
    const headerSrc = fs.readFileSync(
      path.join(repoRoot, "src/components/common/ASRHeader.tsx"),
      "utf8",
    );
    expect(headerSrc).not.toContain("getSearchShortcutLabel");
    expect(headerSrc).not.toContain("<kbd");

    useAppStore.setState({ isSearchOpen: true });
    hostEl = document.createElement("div");
    document.body.appendChild(hostEl);
    root = createRoot(hostEl);

    await act(async () => {
      root!.render(
        <MemoryRouter>
          <ASRGlobalSearch theme="dark" />
        </MemoryRouter>,
      );
    });

    const dialogEl = document.body.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="Global search"]',
    );
    expect(dialogEl).not.toBeNull();
    expect(dialogEl!.textContent).not.toContain("ESC");
    expect(dialogEl!.textContent).not.toContain("Navigate");
    expect(dialogEl!.textContent).not.toContain("Apex Speed Run");
  });

  it("sets 'Apex Speed Run' as the default Add to Home Screen title across manifest.json and index.html and locks /lab root surface to #030303 in Light Mode", async () => {
    const repoRoot = path.resolve(__dirname, "../../..");
    const manifest = JSON.parse(
      fs.readFileSync(path.join(repoRoot, "public/manifest.json"), "utf8"),
    ) as { short_name?: string; name?: string };
    expect(manifest.short_name).toBe("Apex Speed Run");
    expect(manifest.name).toBe("Apex Speed Run");

    const indexHtml = fs.readFileSync(path.join(repoRoot, "index.html"), "utf8");
    expect(indexHtml).toContain(
      '<meta name="apple-mobile-web-app-title" content="Apex Speed Run">',
    );
    expect(indexHtml).toContain(
      '<meta name="application-name" content="Apex Speed Run">',
    );
    expect(indexHtml).toContain("var effectiveDark = isDark || isDarkRoute;");

    const appSrc = fs.readFileSync(path.join(repoRoot, "src/App.tsx"), "utf8");
    expect(appSrc).toContain(
      "const effectiveSurfaceDark = theme === \"dark\" || isVideoLabView;",
    );
    expect(appSrc).toContain('bgPathClean === "/admin/annotator"');

    const labHeaderSrc = fs.readFileSync(
      path.join(repoRoot, "src/components/views/video-lab/VideoLabHeader.tsx"),
      "utf8",
    );
    expect(labHeaderSrc).toContain("bg-[#030303]");

    // Mount App in Light Mode on /lab and verify root surface + theme-color meta lock to #030303,
    // then restore cleanly to #FAFAFA when navigating back to /
    const { default: App } = await import("../../App");
    await Promise.all([
      import("../../components/views/ASRVideoLabView"),
      import("../../components/views/NotFoundView"),
    ]);
    const prevPrefs = localStorage.getItem("asr_user_prefs_v1");
    localStorage.setItem("asr_user_prefs_v1", JSON.stringify({ theme: "light" }));
    let themeMeta = document.getElementById("asr-theme-color");
    let createdMeta = false;
    if (!themeMeta) {
      themeMeta = document.createElement("meta");
      themeMeta.id = "asr-theme-color";
      themeMeta.setAttribute("name", "theme-color");
      document.head.appendChild(themeMeta);
      createdMeta = true;
    }

    try {
      hostEl = document.createElement("div");
      document.body.appendChild(hostEl);
      root = createRoot(hostEl);

      await act(async () => {
        root!.render(
          <MemoryRouter initialEntries={["/lab"]}>
            <App />
          </MemoryRouter>,
        );
        await new Promise((resolve) => setTimeout(resolve, 25));
      });

      expect(document.documentElement.classList.contains("dark")).toBe(true);
      expect(document.documentElement.style.colorScheme).toBe("dark");
      expect(themeMeta.getAttribute("content")).toBe("#030303");
      expect(document.documentElement.getAttribute("data-route-lock")).toBe("lab");

      // Re-render on /admin (unknown route, not /admin/annotator) in Light Mode -> must NOT lock into Video Lab dark chrome
      await act(async () => {
        root!.unmount();
      });
      root = createRoot(hostEl);
      await act(async () => {
        root!.render(
          <MemoryRouter initialEntries={["/admin"]}>
            <App />
          </MemoryRouter>,
        );
        await new Promise((resolve) => setTimeout(resolve, 25));
      });

      expect(document.documentElement.classList.contains("dark")).toBe(false);
      expect(document.documentElement.style.colorScheme).toBe("light");
      expect(themeMeta.getAttribute("content")).toBe("#FAFAFA");
      expect(document.documentElement.getAttribute("data-route-lock")).toBeNull();
    } finally {
      if (createdMeta) themeMeta.remove();
      if (prevPrefs === null) {
        localStorage.removeItem("asr_user_prefs_v1");
      } else {
        localStorage.setItem("asr_user_prefs_v1", prevPrefs);
      }
    }
  });

  it("unifies ASRHeader Search, Submit, and Theme Toggle buttons to identical 44x44px neutral icon squares and renders repeat-run ASRRankList names outside atomic inline-flex truncation traps", async () => {
    const { ASRHeader } = await import("../../components/common/ASRHeader");
    const { ASRRankList } = await import("../../components/list/ASRRankList");

    hostEl = document.createElement("div");
    document.body.appendChild(hostEl);
    root = createRoot(hostEl);

    await act(async () => {
      root!.render(
        <MemoryRouter>
          <ASRHeader
            theme="dark"
            setTheme={() => {}}
            currentView="home"
            onNavigateView={() => {}}
          />
          <ASRRankList
            valueLabel="LQ"
            athletes={[
              {
                pKey: "taylorcarpenter",
                name: "Taylor Carpenter",
                flag: "🇺🇸",
                pts: 89.32,
                time: 14.32,
                date: "2026-05-02",
                runCount: 3,
                rank: 2,
              },
            ]}
            showDateSubtitle={true}
            onEntityClick={() => {}}
          />
        </MemoryRouter>,
      );
    });

    const searchBtn = hostEl.querySelector<HTMLButtonElement>(
      'button[aria-label="Open global search"]',
    );
    const submitBtn = hostEl.querySelector<HTMLButtonElement>(
      'button[aria-label="Submit run or course"]',
    );
    const themeBtn = hostEl.querySelector<HTMLButtonElement>(
      'button[aria-label="Switch to light theme"]',
    );

    expect(searchBtn).not.toBeNull();
    expect(submitBtn).not.toBeNull();
    expect(themeBtn).not.toBeNull();

    // All three buttons are icon-only w-11 h-11 squares with identical neutral surface tokens
    for (const btn of [searchBtn!, submitBtn!, themeBtn!]) {
      expect(btn.textContent?.trim()).toBe("");
      expect(btn.className).toContain("w-11 h-11");
      expect(btn.className).toContain("rounded-xl border");
      expect(btn.className).not.toContain("bg-orange-600");
    }

    // Repeat-run athlete row must keep plain string title inside .truncate and render ×3 as a sibling titleBadge
    const rowButton = hostEl.querySelector<HTMLButtonElement>(
      'button[aria-label="TAYLOR CARPENTER"]',
    );
    expect(rowButton).not.toBeNull();

    const repeatBadge = hostEl.querySelector<HTMLElement>(
      '[title="3 verified runs on this course"]',
    );
    expect(repeatBadge).not.toBeNull();
    expect(repeatBadge!.textContent).toBe("×3");
    // Must NOT sit inside a .truncate element (which caused WebKit/Blink to replace atomic inline-flex max-w-full with "...")
    expect(repeatBadge!.closest(".truncate")).toBeNull();
  });
});
