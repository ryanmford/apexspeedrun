// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ASRHeader } from "../../components/common/ASRHeader";
import { getListFrameClass } from "../../components/list/list-shared";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe("SPEED-149 Seamless Light-Mode Hero Header Feather & Structural Boundary Contrast", () => {
  let hostEl: HTMLDivElement;
  let reactRoot: Root | null = null;

  beforeEach(() => {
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
  });

  it("renders a borderless, non-blurred top-to-transparent feather on Home Light Mode hero and transitions to bordered frosted bar once scrolled", () => {
    act(() => {
      reactRoot!.render(
        <MemoryRouter>
          <ASRHeader
            theme="light"
            setTheme={() => {}}
            currentView="home"
            onNavigateView={() => {}}
            isTransparent
            overHero
            overDarkHero={false}
          />
        </MemoryRouter>,
      );
    });

    const overHeroHeader = hostEl.querySelector("header");
    expect(overHeroHeader).not.toBeNull();
    expect(overHeroHeader?.className).toContain("bg-gradient-to-b");
    expect(overHeroHeader?.className).toContain("from-[#FAFAFA]/85");
    expect(overHeroHeader?.className).toContain("border-transparent");
    expect(overHeroHeader?.className).toContain("shadow-none");
    expect(overHeroHeader?.className).not.toContain("sm:backdrop-blur-md");
    expect(overHeroHeader?.className).not.toContain("border-black/");

    const themeBtnOverHero = hostEl.querySelector(
      'button[aria-label="Switch to dark theme"]',
    );
    expect(themeBtnOverHero?.className).toContain("bg-white/75");
    expect(themeBtnOverHero?.className).toContain("border-black/[0.12]");

    // Once scrolled past HomeHero (overHero=false), switches to solid/frosted sticky bar with 0.10 hairline border
    act(() => {
      reactRoot!.render(
        <MemoryRouter>
          <ASRHeader
            theme="light"
            setTheme={() => {}}
            currentView="home"
            onNavigateView={() => {}}
            isTransparent
            overHero={false}
            overDarkHero={false}
          />
        </MemoryRouter>,
      );
    });

    const scrolledHeader = hostEl.querySelector("header");
    expect(scrolledHeader?.className).toContain("bg-[#FAFAFA]");
    expect(scrolledHeader?.className).toContain("sm:backdrop-blur-md");
    expect(scrolledHeader?.className).toContain("border-black/[0.10]");
    expect(scrolledHeader?.className).not.toContain("from-[#FAFAFA]/85");
  });

  it("preserves explicit overDarkHero priority when forced over a dark hero surface", () => {
    act(() => {
      reactRoot!.render(
        <MemoryRouter>
          <ASRHeader
            theme="light"
            setTheme={() => {}}
            currentView="home"
            onNavigateView={() => {}}
            isTransparent
            overDarkHero
          />
        </MemoryRouter>,
      );
    });

    const headerEl = hostEl.querySelector("header");
    expect(headerEl?.className).toContain("from-black/70");
    expect(headerEl?.className).toContain("border-transparent");
    const logoSvg = hostEl.querySelector("svg[data-asr-logo-surface]");
    expect(logoSvg?.getAttribute("data-asr-logo-surface")).toBe("dark");
  });

  it("sharpens card perimeters, section header strips, and row dividers across Light and Dark modes while preserving #FAFAFA base canvas", () => {
    const darkFrame = getListFrameClass(true, { divide: true });
    expect(darkFrame).toContain("bg-[#0a0a0c]");
    expect(darkFrame).toContain("border-white/[0.12]");
    expect(darkFrame).toContain("divide-white/[0.08]");

    const lightFrame = getListFrameClass(false, { divide: true });
    expect(lightFrame).toContain("bg-white");
    expect(lightFrame).toContain("border-black/[0.12]");
    expect(lightFrame).toContain("divide-black/[0.08]");

    const repoRoot = path.resolve(__dirname, "../../..");
    const readRepoFile = (rel: string) =>
      fs.readFileSync(path.join(repoRoot, rel), "utf8");

    const indexCss = readRepoFile("src/index.css");
    expect(indexCss).toContain("background-color: #FAFAFA;");
    expect(indexCss).toContain("border-black/[0.12]");
    expect(indexCss).toContain("dark:border-white/[0.10]");

    for (const rel of [
      "src/components/views/home/OfTheDaySection.tsx",
      "src/components/views/home/RecentActivitySection.tsx",
      "src/components/views/home/HomeKpiGrid.tsx",
    ]) {
      const src = readRepoFile(rel);
      expect(src).toContain("dark:bg-[#0a0a0c]");
      expect(src).toContain("border-black/[0.12] dark:border-white/[0.12]");
      expect(src).toContain("bg-zinc-100/75 dark:bg-white/[0.035]");
    }
  });
});
