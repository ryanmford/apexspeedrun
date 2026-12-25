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

  it("SPEED-152: pins hero & WebGL map overlay CTAs on dedicated GPU layers without transition-all and enforces atomic pre-paint theme switching with explicit heading colors", async () => {
    const { HomeHero } = await import("../../components/views/home/HomeHero");

    act(() => {
      reactRoot!.render(
        <MemoryRouter>
          <HomeHero theme="dark" onGetStarted={() => {}} />
        </MemoryRouter>,
      );
    });

    const buttons = Array.from(hostEl.querySelectorAll("button"));
    const exploreBtn = buttons.find((b) =>
      b.textContent?.includes("Explore Map"),
    );
    const statsBtn = buttons.find((b) =>
      b.textContent?.includes("See Stats"),
    );
    expect(exploreBtn).toBeDefined();
    expect(statsBtn).toBeDefined();

    // Explore Map must be permanently GPU-pinned, opaque sRGB orange (never oklab /90 over YUV video), and never transition-all
    expect(exploreBtn!.className).toContain("bg-orange-600");
    expect(exploreBtn!.className).not.toContain("bg-orange-600/90");
    expect(exploreBtn!.className).not.toContain("hover:bg-orange-500/95");
    expect(exploreBtn!.className).toContain("transform-gpu");
    expect(exploreBtn!.className).toContain("backface-hidden");
    expect(exploreBtn!.className).not.toContain("transition-all");

    // See Stats must also be GPU-pinned and never transition-all (which previously re-composited sm:backdrop-blur-sm)
    expect(statsBtn!.className).toContain("transform-gpu");
    expect(statsBtn!.className).toContain("backface-hidden");
    expect(statsBtn!.className).not.toContain("transition-all");

    const repoRoot = path.resolve(__dirname, "../../..");
    const readRepoFile = (rel: string) =>
      fs.readFileSync(path.join(repoRoot, rel), "utf8");

    // Pre-paint atomic theme switch in App.tsx + index.css (no chained root color transition lag)
    const appSrc = readRepoFile("src/App.tsx");
    expect(appSrc).toContain("useLayoutEffect");
    expect(appSrc).toContain('root.setAttribute("data-theme-switching", "true")');
    expect(appSrc).not.toContain(
      'min-h-screen transition-colors duration-200 selection:bg-orange-500/30',
    );

    const indexCss = readRepoFile("src/index.css");
    expect(indexCss).toContain('html[data-theme-switching="true"]');
    expect(indexCss).toContain("transition-duration: 0s !important;");

    // Explicit base text colors on Pinned Profile name & sibling headings so transition-colors never chains against inherited color
    const pinnedSrc = readRepoFile(
      "src/components/views/home/HomePinnedCard.tsx",
    );
    expect(pinnedSrc).toMatch(
      /<h2[\s\S]*?group-hover:text-orange-500 transition-colors[\s\S]*?isDark \? "text-white" : "text-zinc-950"/,
    );

    // Floating map & header overlays must not use transition-all over WebGL / video surfaces
    const asrMapSrc = readRepoFile("src/components/ASRMap.tsx");
    expect(asrMapSrc).not.toContain("transition-all");
    const headerSrc = readRepoFile("src/components/common/ASRHeader.tsx");
    expect(headerSrc).not.toContain("bg-orange-600/90");
  });

  it("SPEED-153: highlights setter IMPACT KPI value in orange and renders YYYY-MM-DD set dates under course names in SETS tab", async () => {
    const { PlayerDetails } = await import(
      "../../components/inspector/PlayerDetails"
    );

    const player = {
      pKey: "ryanford",
      name: "Ryan Ford",
      country: "United States",
      flag: "🇺🇸",
    };

    const dataContext = {
      atMet: {
        ryanford: {
          pKey: "ryanford",
          name: "Ryan Ford",
          country: "United States",
          flag: "🇺🇸",
          contributionScore: 53.1,
        },
      },
      setterMet: {
        ryanford: {
          pKey: "ryanford",
          name: "Ryan Ford",
          impact: 1284,
          sets: 2,
          leads: 2,
          assists: 0,
        },
      },
      cMet: {
        HIGHLAND: {
          name: "Highland",
          city: "Denver",
          country: "United States",
          flag: "🇺🇸",
          leadSetters: "Ryan Ford",
          dateSet: "2024-06-16",
          totalAllTimeRuns: 32,
        },
        RINO: {
          name: "RiNo",
          city: "Denver",
          country: "United States",
          flag: "🇺🇸",
          leadSetters: "Ryan Ford",
          dateSet: "2025-03-10",
          totalAllTimeRuns: 25,
        },
      },
    };

    act(() => {
      reactRoot!.render(
        <MemoryRouter initialEntries={["/players/ryan-ford?tab=sets"]}>
          <PlayerDetails
            player={player as never}
            dataContext={dataContext as never}
            onEntityClick={() => {}}
            theme="light"
            initialTab="sets"
          />
        </MemoryRouter>,
      );
    });

    const impactValueSpan = Array.from(hostEl.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "1284",
    );
    expect(impactValueSpan).toBeDefined();
    expect(impactValueSpan?.className).toContain("text-orange-500");

    expect(hostEl.textContent).toContain("HIGHLAND");
    expect(hostEl.textContent).toContain("2024-06-16");
    expect(hostEl.textContent).toContain("RINO");
    expect(hostEl.textContent).toContain("2025-03-10");

    // Switch to BIO tab and verify [Joined, Runs, Cities, Countries] 4-slot KPI strip order
    const lbPlayer = {
      M: {
        ryanford: {
          rank: 3,
          rating: 95.4,
          pts: 7118.78,
          courses: 74,
          runs: 82,
          wins: 12,
        },
      },
      F: {},
    };
    act(() => {
      reactRoot!.render(
        <MemoryRouter
          key="bio-router"
          initialEntries={["/players/ryan-ford?tab=bio"]}
        >
          <PlayerDetails
            player={{ ...player, cities: 33, countries: 4, films: 7 } as never}
            dataContext={{
              ...dataContext,
              atMet: {
                ryanford: {
                  ...dataContext.atMet.ryanford,
                  cities: 33,
                  countries: 4,
                  films: 7,
                },
              },
              lbAT: lbPlayer,
            } as never}
            onEntityClick={() => {}}
            theme="light"
            initialTab="bio"
          />
        </MemoryRouter>,
      );
    });

    // First 4 KPI strip buttons in ProfileHeader correspond to [Joined, Runs, Cities, Countries]
    const kpiButtons = Array.from(
      hostEl.querySelectorAll("button[aria-expanded]"),
    ).slice(0, 4);
    const kpiLabels = kpiButtons.map(
      (btn) => btn.querySelector("span")?.textContent?.trim(),
    );
    expect(kpiLabels).toEqual(["Joined", "Runs", "Cities", "Countries"]);
    const runsKpiValues = kpiButtons[1]?.querySelectorAll("span");
    expect(runsKpiValues?.[1]?.textContent?.trim()).toBe("82");
  });

  it("SPEED-154: retries transient dynamic import failures via lazyWithRetry and forbids raw React.lazy or uncaught void import preloads across src/", async () => {
    const { lazyWithRetry, isChunkLoadError } = await import(
      "../lazy-with-retry"
    );

    expect(
      isChunkLoadError(
        new TypeError(
          "Failed to fetch dynamically imported module: https://example.com/src/components/inspector/PlayerDetails.tsx",
        ),
      ),
    ).toBe(true);

    let attempts = 0;
    const FlakyComponent = lazyWithRetry(async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new TypeError(
          "Failed to fetch dynamically imported module: /PlayerDetails.tsx",
        );
      }
      return {
        default: () => <div data-testid="recovered-chunk">Loaded OK</div>,
      };
    });

    act(() => {
      reactRoot!.render(
        <React.Suspense fallback={<div>Loading...</div>}>
          <FlakyComponent />
        </React.Suspense>,
      );
    });

    await act(async () => {
      await new Promise((r) => setTimeout(r, 380));
    });

    expect(attempts).toBe(2);
    expect(hostEl.textContent).toContain("Loaded OK");

    // Repo-wide guard: no file outside src/lib/lazy-with-retry.ts may use raw React.lazy( or uncaught void import(
    const repoRoot = path.resolve(__dirname, "../../..");
    const walkSrc = (dir: string): string[] => {
      const out: string[] = [];
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        if (ent.name === "__tests__") continue;
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) out.push(...walkSrc(full));
        else if (/\.(ts|tsx)$/.test(ent.name)) out.push(full);
      }
      return out;
    };

    for (const file of walkSrc(path.join(repoRoot, "src"))) {
      const rel = path.relative(repoRoot, file).replace(/\\/g, "/");
      if (rel === "src/lib/lazy-with-retry.ts") continue;
      const src = fs.readFileSync(file, "utf8");
      expect(src, `${rel} must use lazyWithRetry instead of raw React.lazy`).not.toMatch(
        /React\.lazy\s*\(|\blazy\s*\(\s*\(\)/,
      );
      expect(src, `${rel} must attach .catch() to opportunistic preloads instead of void import()`).not.toMatch(
        /\bvoid\s+import\s*\(/,
      );
    }
  });
});

