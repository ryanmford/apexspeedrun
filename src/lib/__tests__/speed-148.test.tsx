// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ASRHeader } from "../../components/common/ASRHeader";
import {
  ModalChunkErrorBoundary,
  ModalChunkLoadingFallback,
} from "../../components/common/ModalChunkBoundary";
import { HomeHero } from "../../components/views/home/HomeHero";
import { ThemeContext } from "../../theme-context";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function ThrowingChunkChild(): React.ReactElement {
  throw new Error("ChunkLoadError: simulated offline failure");
}

describe("SPEED-148 Light/Dark Mode Unification, Daylight HomeHero & WCAG Contrast", () => {
  let hostEl: HTMLDivElement;
  let reactRoot: Root | null = null;

  beforeEach(() => {
    document.body.innerHTML = "";
    hostEl = document.createElement("div");
    document.body.appendChild(hostEl);
    reactRoot = createRoot(hostEl);
  });

  afterEach(() => {
    vi.useRealTimers();
    if (reactRoot) {
      act(() => {
        reactRoot?.unmount();
      });
      reactRoot = null;
    }
  });

  it("renders HomeHero with 3-zone daylight wash, zinc-950 headline, and light glass secondary CTA in Light Mode while preserving Dark Mode", () => {
    act(() => {
      reactRoot!.render(
        <MemoryRouter>
          <HomeHero theme="light" onGetStarted={() => {}} />
        </MemoryRouter>,
      );
    });

    const heroRoot = hostEl.querySelector("[data-hero-theme]");
    expect(heroRoot).not.toBeNull();
    expect(heroRoot?.getAttribute("data-hero-theme")).toBe("light");
    expect(heroRoot?.className).toContain("bg-[#FAFAFA]");
    expect(heroRoot?.className).not.toContain("bg-black");

    const h1 = hostEl.querySelector("h1");
    expect(h1?.className).toContain("text-zinc-950");
    expect(h1?.className).not.toContain("text-white");

    const buttons = Array.from(hostEl.querySelectorAll("button"));
    const seeStatsBtn = buttons.find((b) =>
      b.textContent?.toLowerCase().includes("see stats"),
    );
    expect(seeStatsBtn).toBeDefined();
    expect(seeStatsBtn?.className).toContain("bg-white/92");
    expect(seeStatsBtn?.className).toContain("text-zinc-950");
    expect(seeStatsBtn?.className).not.toContain("bg-black/70");

    // Dark Mode preserves dark cinema surface, white headline, and dark translucent secondary CTA
    act(() => {
      reactRoot!.render(
        <MemoryRouter>
          <HomeHero theme="dark" onGetStarted={() => {}} />
        </MemoryRouter>,
      );
    });

    const darkHeroRoot = hostEl.querySelector("[data-hero-theme]");
    expect(darkHeroRoot?.getAttribute("data-hero-theme")).toBe("dark");
    expect(darkHeroRoot?.className).toContain("bg-[#0A0A0A]");
    expect(hostEl.querySelector("h1")?.className).toContain("text-white");

    const darkSeeStatsBtn = Array.from(hostEl.querySelectorAll("button")).find(
      (b) => b.textContent?.toLowerCase().includes("see stats"),
    );
    expect(darkSeeStatsBtn?.className).toContain("bg-black/70");
    expect(darkSeeStatsBtn?.className).toContain("text-white");
  });

  it("switches ASRHeader on Home (isTransparent) to light surface and high-contrast Apex Apps menu accents when theme is light", () => {
    act(() => {
      reactRoot!.render(
        <MemoryRouter>
          <ASRHeader
            theme="light"
            setTheme={() => {}}
            currentView="home"
            onNavigateView={() => {}}
            isTransparent
          />
        </MemoryRouter>,
      );
    });

    const headerEl = hostEl.querySelector("header");
    expect(headerEl?.className).toContain("from-[#FAFAFA]/85");
    expect(headerEl?.className).toContain("border-transparent");
    expect(headerEl?.className).not.toContain("from-black/70");

    const logoSvg = hostEl.querySelector("svg[data-asr-logo-surface]");
    expect(logoSvg?.getAttribute("data-asr-logo-surface")).toBe("light");

    const switcherBtn = hostEl.querySelector(
      'button[aria-label="Switch Apex app"]',
    ) as HTMLButtonElement | null;
    expect(switcherBtn).not.toBeNull();

    act(() => {
      switcherBtn!.click();
    });

    const currentAppItem = hostEl.querySelector(
      '[role="menuitem"][aria-current="page"]',
    );
    expect(currentAppItem).not.toBeNull();
    expect(currentAppItem?.innerHTML).toContain("bg-orange-600");
    expect(currentAppItem?.innerHTML).toContain("text-orange-600");
  });

  it("themes ModalChunkLoadingFallback and ModalChunkErrorBoundary from ThemeContext while honoring explicit dark overrides", () => {
    vi.useFakeTimers();

    act(() => {
      reactRoot!.render(
        <ThemeContext.Provider value="light">
          <ModalChunkLoadingFallback label="Loading Submit…" />
        </ThemeContext.Provider>,
      );
    });

    act(() => {
      vi.advanceTimersByTime(150);
    });

    const lightLoaderCard = document.body.querySelector(
      "[data-modal-chunk-theme]",
    );
    expect(lightLoaderCard).not.toBeNull();
    expect(lightLoaderCard?.getAttribute("data-modal-chunk-theme")).toBe(
      "light",
    );
    expect(lightLoaderCard?.className).toContain("bg-white");
    expect(lightLoaderCard?.className).toContain("text-zinc-900");

    // Explicit theme="dark" override (e.g. ASRVideoModal) stays dark even in Light Mode
    act(() => {
      reactRoot!.render(
        <ThemeContext.Provider value="light">
          <ModalChunkLoadingFallback label="Loading Video…" theme="dark" />
        </ThemeContext.Provider>,
      );
    });

    const darkOverrideCard = document.body.querySelector(
      "[data-modal-chunk-theme]",
    );
    expect(darkOverrideCard?.getAttribute("data-modal-chunk-theme")).toBe(
      "dark",
    );
    expect(darkOverrideCard?.className).toContain("bg-zinc-950");

    // Error boundary inherits Light Mode from ThemeContext
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      act(() => {
        reactRoot!.render(
          <ThemeContext.Provider value="light">
            <ModalChunkErrorBoundary title="Submit" onDismiss={() => {}}>
              <ThrowingChunkChild />
            </ModalChunkErrorBoundary>
          </ThemeContext.Provider>,
        );
      });

      const errorCard = document.body.querySelector(
        '[role="alertdialog"] [data-modal-chunk-theme]',
      );
      expect(errorCard?.getAttribute("data-modal-chunk-theme")).toBe("light");
      expect(errorCard?.className).toContain("bg-white");
      expect(errorCard?.className).toContain("text-zinc-900");
    } finally {
      warnSpy.mockRestore();
      errSpy.mockRestore();
    }
  });

  it("enforces route/overlay-aware theme-color, unified map satellite controls, and WCAG AA light-mode promo contrast", () => {
    const repoRoot = path.resolve(__dirname, "../../..");
    const readRepoFile = (rel: string) =>
      fs.readFileSync(path.join(repoRoot, rel), "utf8");

    const appSrc = readRepoFile("src/App.tsx");
    expect(appSrc).toContain('overHero={view === "home" && isOverHero}');
    expect(appSrc).toContain(
      'overDarkHero={view === "home" && theme === "dark" && isOverHero}',
    );
    expect(appSrc).toContain(
      'theme === "dark" || isVideoLabView || isPlayingVideoOpen',
    );

    const indexHtml = readRepoFile("index.html");
    expect(indexHtml).toContain("isDark || isDarkRoute ? \"#030303\" : bg");

    const mapSrc = readRepoFile("src/components/ASRMap.tsx");
    expect(mapSrc).toContain("const isDarkControl = isDark;");
    expect(mapSrc).not.toContain(
      'const isDarkControl = isDark || mapLayerMode === "satellite";',
    );

    const primitivesSrc = readRepoFile("src/components/common/ASRPrimitives.tsx");
    expect(primitivesSrc).toContain(
      "text-orange-700 dark:text-orange-400",
    );
    expect(primitivesSrc).toContain(
      "text-emerald-700 dark:text-emerald-400",
    );
    expect(primitivesSrc).toContain(
      "text-amber-700 dark:text-amber-400",
    );
  });
});
