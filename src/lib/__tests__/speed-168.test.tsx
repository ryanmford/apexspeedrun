// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import React, { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../App";
import { ASRVideoModal } from "../../components/common/ASRVideoModal";
import {
  getTopModalChrome,
  hasActiveModal,
  subscribeModalStack,
  useModalBehavior,
  type ModalTopChrome,
} from "../../hooks/useModalBehavior";
import { useAppStore } from "../../store/useAppStore";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let hostEl: HTMLDivElement | null = null;
let root: Root | null = null;

function normalizeCssColor(raw: string): string {
  const clean = raw.trim().toLowerCase();
  if (clean === "#030303" || clean === "rgb(3, 3, 3)") return "#030303";
  if (clean === "#ffffff" || clean === "#fff" || clean === "rgb(255, 255, 255)") {
    return "#ffffff";
  }
  if (clean === "#fafafa" || clean === "rgb(250, 250, 250)") return "#fafafa";
  return clean;
}

function TestModalProbe({
  isOpen,
  historySlotKind,
  topChrome,
}: {
  isOpen: boolean;
  historySlotKind?: "shell" | "video" | "inspector" | "lightbox";
  topChrome?: ModalTopChrome;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useModalBehavior(isOpen, () => {}, ref, {
    historySlotKind,
    topChrome,
  });
  if (!isOpen) return null;
  return <div ref={ref} data-testid={`probe-${historySlotKind ?? topChrome ?? "modal"}`} />;
}

beforeEach(() => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
  );
});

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
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  document.documentElement.className = "";
  document.documentElement.removeAttribute("data-asr-theme");
  document.documentElement.removeAttribute("data-modal-lock");
  document.documentElement.style.cssText = "";
  document.body.style.cssText = "";
  useAppStore.getState().closeVideo();
  useAppStore.setState({ isSearchOpen: false, showOnboarding: false });
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("SPEED-168 — iOS Top Safe-Area Modal Clearance & Multi-Mode Top Status-Bar Polarity", () => {
  it("tracks LIFO topChrome transitions across stacked modals and notifies subscribers on stack depth changes", () => {
    const observed: Array<ModalTopChrome | null> = [];
    const unsub = subscribeModalStack(() => {
      observed.push(getTopModalChrome());
    });

    hostEl = document.createElement("div");
    document.body.appendChild(hostEl);
    root = createRoot(hostEl);

    try {
      expect(getTopModalChrome()).toBeNull();
      expect(hasActiveModal()).toBe(false);

      // 1. Open fullscreen entity inspector modal
      act(() => {
        root!.render(
          <>
            <TestModalProbe isOpen={true} historySlotKind="inspector" />
            <TestModalProbe isOpen={false} historySlotKind="video" />
            <TestModalProbe isOpen={false} historySlotKind="shell" />
          </>,
        );
      });
      expect(getTopModalChrome()).toBe("inspector");

      // 2. Stack full-bleed dark video modal on top of inspector (1 -> 2 modals)
      act(() => {
        root!.render(
          <>
            <TestModalProbe isOpen={true} historySlotKind="inspector" />
            <TestModalProbe isOpen={true} historySlotKind="video" />
            <TestModalProbe isOpen={false} historySlotKind="shell" />
          </>,
        );
      });
      expect(getTopModalChrome()).toBe("dark");

      // 3. Stack search sheet scrim on top of video (2 -> 3 modals)
      act(() => {
        root!.render(
          <>
            <TestModalProbe isOpen={true} historySlotKind="inspector" />
            <TestModalProbe isOpen={true} historySlotKind="video" />
            <TestModalProbe isOpen={true} historySlotKind="shell" />
          </>,
        );
      });
      expect(getTopModalChrome()).toBe("scrim");

      // 4. Close search -> pops back to dark video
      act(() => {
        root!.render(
          <>
            <TestModalProbe isOpen={true} historySlotKind="inspector" />
            <TestModalProbe isOpen={true} historySlotKind="video" />
            <TestModalProbe isOpen={false} historySlotKind="shell" />
          </>,
        );
      });
      expect(getTopModalChrome()).toBe("dark");

      // 5. Close video -> pops back to inspector
      act(() => {
        root!.render(
          <>
            <TestModalProbe isOpen={true} historySlotKind="inspector" />
            <TestModalProbe isOpen={false} historySlotKind="video" />
            <TestModalProbe isOpen={false} historySlotKind="shell" />
          </>,
        );
      });
      expect(getTopModalChrome()).toBe("inspector");

      // 6. Close inspector -> stack empty
      act(() => {
        root!.render(
          <>
            <TestModalProbe isOpen={false} historySlotKind="inspector" />
            <TestModalProbe isOpen={false} historySlotKind="video" />
            <TestModalProbe isOpen={false} historySlotKind="shell" />
          </>,
        );
      });
      expect(getTopModalChrome()).toBeNull();
      expect(observed).toEqual([
        "inspector",
        "dark",
        "scrim",
        "dark",
        "inspector",
        null,
      ]);
    } finally {
      unsub();
    }
  });

  it("syncs Light-Mode status-bar colorScheme, root background, and theme-color across base pages, white profiles, scrim sheets, and dark video theater overlays without flipping #root dark: classes", () => {
    document.documentElement.dataset.asrTheme = "light";
    localStorage.setItem(
      "asr_user_prefs_v1",
      JSON.stringify({ theme: "light", hasSeenOnboarding: true }),
    );
    const meta = document.createElement("meta");
    meta.id = "asr-theme-color";
    meta.name = "theme-color";
    meta.content = "#FAFAFA";
    document.head.appendChild(meta);

    hostEl = document.createElement("div");
    hostEl.id = "root";
    document.body.appendChild(hostEl);
    root = createRoot(hostEl);

    function StackedOverlayHarness({
      inspectorOpen,
      scrimOpen,
      darkLightboxOpen,
    }: {
      inspectorOpen: boolean;
      scrimOpen: boolean;
      darkLightboxOpen: boolean;
    }) {
      return (
        <MemoryRouter initialEntries={["/"]}>
          <App />
          <TestModalProbe isOpen={inspectorOpen} historySlotKind="inspector" />
          <TestModalProbe isOpen={scrimOpen} historySlotKind="shell" />
          <TestModalProbe
            isOpen={darkLightboxOpen}
            historySlotKind="lightbox"
            topChrome="dark"
          />
        </MemoryRouter>
      );
    }

    // 1. Base Light Mode page -> #FAFAFA light chrome + light surface
    act(() => {
      root!.render(
        <StackedOverlayHarness
          inspectorOpen={false}
          scrimOpen={false}
          darkLightboxOpen={false}
        />,
      );
    });
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(normalizeCssColor(document.documentElement.style.backgroundColor)).toBe(
      "#fafafa",
    );
    expect(meta.getAttribute("content")).toBe("#FAFAFA");

    // 2. Fullscreen Light-Mode Profile (ASRBaseModal inspector) -> #FFFFFF white chrome + light colorScheme
    act(() => {
      root!.render(
        <StackedOverlayHarness
          inspectorOpen={true}
          scrimOpen={false}
          darkLightboxOpen={false}
        />,
      );
    });
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(normalizeCssColor(document.documentElement.style.backgroundColor)).toBe(
      "#ffffff",
    );
    expect(meta.getAttribute("content")).toBe("#FFFFFF");

    // 3. Dark Video Modal opened in Light Mode on top of profile -> forces dark #030303 top chrome & colorScheme
    //    so iOS 26 PWA/Safari never composites frosted white status-bar blur, while keeping #root Light Mode!
    act(() => {
      useAppStore.getState().openVideo("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    });
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(normalizeCssColor(document.documentElement.style.backgroundColor)).toBe(
      "#030303",
    );
    expect(normalizeCssColor(document.body.style.backgroundColor)).toBe("#030303");
    expect(meta.getAttribute("content")).toBe("#030303");

    // 4. Close video -> restores white Light-Mode profile status bar
    act(() => {
      useAppStore.getState().closeVideo();
    });
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(normalizeCssColor(document.documentElement.style.backgroundColor)).toBe(
      "#ffffff",
    );
    expect(meta.getAttribute("content")).toBe("#FFFFFF");

    // 5. Light-Mode scrim sheet (ASRModalShell / ASRGlobalSearch) -> dark #030303 theme-color for dimmed backdrop,
    //    while preserving colorScheme: "light" so native inputs/selects inside the white card stay light
    act(() => {
      root!.render(
        <StackedOverlayHarness
          inspectorOpen={false}
          scrimOpen={true}
          darkLightboxOpen={false}
        />,
      );
    });
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(normalizeCssColor(document.documentElement.style.backgroundColor)).toBe(
      "#fafafa",
    );
    expect(meta.getAttribute("content")).toBe("#030303");

    // 6. Portaled dark media lightbox (LocalVideoLightbox / QuickFrameTimerModal) -> dark #030303 chrome + colorScheme
    act(() => {
      root!.render(
        <StackedOverlayHarness
          inspectorOpen={false}
          scrimOpen={false}
          darkLightboxOpen={true}
        />,
      );
    });
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(normalizeCssColor(document.documentElement.style.backgroundColor)).toBe(
      "#030303",
    );
    expect(meta.getAttribute("content")).toBe("#030303");
  });

  it("clears the iOS Dynamic Island / status bar on ASRVideoModal top controls and renders 44x44 high-contrast buttons", () => {
    hostEl = document.createElement("div");
    document.body.appendChild(hostEl);
    root = createRoot(hostEl);

    act(() => {
      useAppStore.getState().openVideo(
        "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        "Run 1",
        [
          {
            url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            title: "Run 1",
          },
          {
            url: "https://www.youtube.com/watch?v=9bZkp7q19f0",
            title: "Run 2",
          },
        ],
        0,
      );
      root!.render(<ASRVideoModal />);
    });

    const dialog = document.body.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="Run 1"]',
    );
    expect(dialog).not.toBeNull();
    expect(dialog!.className).toContain("p-0");
    expect(dialog!.className).toContain("var(--safe-top)");

    const topBar = dialog!.querySelector<HTMLElement>(
      '[data-swipe-handle="true"]',
    );
    expect(topBar).not.toBeNull();
    expect(topBar!.className).toContain(
      "pt-[max(0.625rem,calc(var(--safe-top)+0.5rem))]",
    );

    const auditBtn = topBar!.querySelector<HTMLButtonElement>(
      'button[aria-expanded]',
    );
    const sourceLink = topBar!.querySelector<HTMLAnchorElement>(
      'a[href*="youtube.com"]',
    );
    const closeBtn = topBar!.querySelector<HTMLButtonElement>(
      'button[aria-label="Close video"]',
    );

    expect(auditBtn).not.toBeNull();
    expect(auditBtn!.className).toContain("min-h-[44px]");
    expect(sourceLink).not.toBeNull();
    expect(sourceLink!.className).toContain("min-h-[44px]");
    expect(closeBtn).not.toBeNull();
    expect(closeBtn!.className).toContain("min-h-[44px]");

    // Queue footer clears bottom safe area
    expect(dialog!.innerHTML).toContain("CLIP 1 OF 2");
    expect(dialog!.innerHTML).toContain("var(--safe-bottom)");
  });

  it("enforces var(--safe-top) clearance and max-height: 100% clamping across all shared modal shells and dark video lightboxes", () => {
    const repoRoot = process.cwd();
    const readRepo = (rel: string) =>
      fs.readFileSync(path.join(repoRoot, rel), "utf8");

    const indexCss = readRepo("src/index.css");
    expect(indexCss).toContain("height: 100dvh;");
    expect(indexCss).toContain("max-height: 100%;");
    expect(indexCss).toContain(
      "max-height: min(100%, var(--asr-modal-max-h, 92dvh));",
    );

    const modalShell = readRepo("src/components/common/ASRModalShell.tsx");
    expect(modalShell).toContain("calc(var(--safe-top)+0.5rem)");

    const globalSearch = readRepo("src/components/common/ASRGlobalSearch.tsx");
    expect(globalSearch).toContain("calc(var(--safe-top)+0.75rem)");

    const localLightbox = readRepo(
      "src/components/common/LocalVideoLightbox.tsx",
    );
    expect(localLightbox).toContain('topChrome: "dark"');
    expect(localLightbox).toContain("calc(var(--safe-top)+0.5rem)");

    const quickTimer = readRepo(
      "src/components/common/submit/QuickFrameTimerModal.tsx",
    );
    expect(quickTimer).toContain('topChrome: "dark"');
    expect(quickTimer).toContain("calc(var(--safe-top)+0.5rem)");

    const exportModal = readRepo(
      "src/components/views/video-lab/VideoLabExportModal.tsx",
    );
    expect(exportModal).toContain("[color-scheme:dark]");
    expect(exportModal).toContain("calc(var(--safe-top)+0.5rem)");
  });
});
