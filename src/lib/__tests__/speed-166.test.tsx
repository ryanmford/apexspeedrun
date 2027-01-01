// @vitest-environment happy-dom
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import type express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ASRRankList,
  resolveRankListObjectMetric,
} from "../../components/list/ASRRankList";
import {
  CountUp,
  resetCountUpSessionKeysForTest,
} from "../../components/common/CountUp";
import { HomeHero } from "../../components/views/home/HomeHero";
import { HomeKpiGrid } from "../../components/views/home/HomeKpiGrid";
import {
  filterAndRankSearchPlayers,
  filterAndRankSearchSetters,
} from "../../components/common/search-engine";
import { usePlayerDetailsData } from "../../hooks/useInspectorFormatting";
import { processSettersData } from "../asr-data";
import { computeAllState } from "../asr-data-compute";
import { createCompressedStaticMiddleware } from "../../../server/compression";
import { useDataStore } from "../../store/useDataStore";
import type { ASRDataContext, PlayerPerformance, PlayerProfile } from "../../types";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let hostEl: HTMLDivElement | null = null;
let root: Root | null = null;

function mountNode(ui: React.ReactElement): HTMLDivElement {
  hostEl = document.createElement("div");
  document.body.appendChild(hostEl);
  root = createRoot(hostEl);
  act(() => {
    root!.render(ui);
  });
  return hostEl;
}

afterEach(() => {
  vi.restoreAllMocks();
  resetCountUpSessionKeysForTest();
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
});

describe("SPEED-166: True LQ sorting & dual LQ + TIME readouts", () => {
  it("resolves LQ (never raw clock time) on PlayerPerformance rows and renders dual LQ + TIME columns even on legacy payloads", () => {
    const modernPerf: PlayerPerformance = {
      label: "SHORT SPRINT",
      value: "6.84",
      num: 6.84,
      time: 6.84,
      pts: 94.12,
      points: 94.12,
      rank: 2,
      date: "2026-11-10",
      videoUrl: "",
      fireCount: 0,
    };
    const legacyCrPerf: Record<string, unknown> = {
      label: "LONG MARATHON LINE",
      value: "18.50",
      num: 18.5,
      points: 100,
      rank: 1,
      date: "2026-12-02",
    };
    const playerProfileRow: Record<string, unknown> = {
      name: "Leon van der Zanden",
      pKey: "leonvanderzanden",
      rating: 98.45,
      runs: 41,
      courses: 25,
    };

    expect(
      resolveRankListObjectMetric(
        modernPerf as unknown as Record<string, unknown>,
        "LQ",
      ),
    ).toBe(94.12);
    expect(resolveRankListObjectMetric(legacyCrPerf, "LQ")).toBe(100);
    expect(resolveRankListObjectMetric(playerProfileRow, "LQ")).toBe(98.45);

    const container = mountNode(
      <MemoryRouter>
        <ASRRankList
          valueLabel="LQ"
          onEntityClick={() => {}}
          athletes={[
            legacyCrPerf as unknown as PlayerPerformance,
            modernPerf,
          ]}
        />
      </MemoryRouter>,
    );

    const text = container.textContent || "";
    expect(text).toContain("100.00");
    expect(text).toContain("18.50");
    expect(text).toContain("94.12");
    expect(text).toContain("6.84");
    // 100.00 LQ row renders ahead of 94.12 LQ row even though 18.50s > 6.84s
    expect(text.indexOf("LONG MARATHON LINE")).toBeLessThan(
      text.indexOf("SHORT SPRINT"),
    );
  });

  it("sorts usePlayerDetailsData runs strictly by LQ, tie-breaks equal 100.00 CRs by newest date, and recomputes missing LQ from course records", () => {
    let capturedRuns: PlayerPerformance[] = [];
    const Probe = ({
      player,
      ctx,
    }: {
      player: PlayerProfile;
      ctx: ASRDataContext;
    }) => {
      const res = usePlayerDetailsData(player, "all-time", ctx);
      capturedRuns = res.runs;
      return null;
    };

    const player: PlayerProfile = {
      pKey: "leonvanderzanden",
      name: "Leon van der Zanden",
      gender: "M",
      rating: 99.1,
      courses: 3,
      runs: 3,
      wins: 2,
    };

    const ctx = {
      atMet: { leonvanderzanden: player },
      cMet: {
        "SHORT CR OLDER": {
          name: "SHORT CR OLDER",
          allTimeMRecord: 6.84,
        },
        "LONG CR NEWER": {
          name: "LONG CR NEWER",
          allTimeMRecord: 14.2,
        },
        "ZERO PTS FALLBACK": {
          name: "ZERO PTS FALLBACK",
          allTimeMRecord: 9.0,
        },
      },
      pRaw: {
        "all-time": {
          leonvanderzanden: [
            {
              label: "SHORT CR OLDER",
              value: "6.84",
              num: 6.84,
              points: 100,
              rank: 1,
              date: "2026-05-01",
            },
            {
              label: "ZERO PTS FALLBACK",
              value: "10.00",
              num: 10.0,
              points: 0,
              rank: 2,
              date: "2026-12-20",
            },
            {
              label: "LONG CR NEWER",
              value: "14.20",
              num: 14.2,
              points: 100,
              rank: 1,
              date: "2026-11-15",
            },
          ],
        },
        "2026": {},
      },
      lbAT: { M: {}, F: {} },
      lbSeason26: { M: {}, F: {} },
      lbAT_Courses: { M: {}, F: {} },
      courseRunsHistory: {},
      setterMet: {},
    } as unknown as ASRDataContext;

    mountNode(<Probe player={player} ctx={ctx} />);

    expect(capturedRuns.map((r) => r.label)).toEqual([
      "LONG CR NEWER",
      "SHORT CR OLDER",
      "ZERO PTS FALLBACK",
    ]);
    expect(capturedRuns[0].pts).toBeCloseTo(100, 5);
    expect(capturedRuns[0].time).toBeCloseTo(14.2, 5);
    expect(capturedRuns[2].pts).toBeCloseTo(90, 5);
    expect(capturedRuns[2].points).toBeCloseTo(90, 5);
  });
});

describe("SPEED-166: Zero-re-render CountUp & slash / OF landing dividers", () => {
  it("reserves static Tailwind ch width without inline styles and replays immediately from sessionKey on remount", () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          matches: query.includes("prefers-reduced-motion"),
          media: query,
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        }) as MediaQueryList,
    );

    const container = mountNode(
      <CountUp end={1428} sessionKey="test:runs" reserveSlotWidth />,
    );
    const outer = container.querySelector("span");
    expect(outer?.getAttribute("aria-label")).toBe("1,428");
    expect(outer?.getAttribute("style")).toBeNull();
    expect(outer?.className).toContain("min-w-[5ch]");
    expect(outer?.textContent).toBe("1,428");
  });

  it("renders COURSES / CITIES / COUNTRIES on HomeHero and X OF 100/1K/10K on HomeKpiGrid", () => {
    useDataStore.setState({
      kpiStats: {
        courses: 215,
        cities: 88,
        countries: 31,
        players: 412,
        runs: 2640,
      },
      isLoading: false,
    });

    const container = mountNode(
      <MemoryRouter>
        <div>
          <HomeHero theme="dark" onGetStarted={() => {}} />
          <HomeKpiGrid
            isLoading={false}
            kpi={{
              countries: 31,
              players: 412,
              courses: 215,
              runs: 2640,
              cities: 88,
            }}
            onNavigatePlayers={() => {}}
            onNavigateCourses={() => {}}
            onNavigateHof={() => {}}
            onNavigateRegions={() => {}}
          />
        </div>
      </MemoryRouter>,
    );

    const text = (container.textContent || "").replace(/\s+/g, " ");
    expect(text).toContain("COURSES /");
    expect(text).toContain("CITIES /");
    expect(text).toContain("COUNTRIES");
    expect(text).toContain(
      "/ GOAL: 100 COUNTRIES / 1K PLAYERS / 1K COURSES / 10K RUNS",
    );
    expect(text).toContain("OF 100");
    expect(text).toContain("OF 1K");
    expect(text).toContain("OF 10K");
    expect(text).not.toContain("·");
  });
});

describe("SPEED-166: Composite searchKey preservation & setter @igHandle indexing", () => {
  it("preserves @igHandle, city, gym, and team tokens when spaceless athlete names are promoted to spaced names", () => {
    const rM = [
      "Rank,Athlete,LQ,Courses,Runs,CRs,Country,City,Home Gym,Teams,Instagram",
      "1,RyanFord,96.50,4,5,2,United States,Denver,Apex Denver,Apex Movement,@ryanmford",
    ].join("\n");
    const rSet = [
      "Course Name,City,Country,Coordinates,Length (m),Elevation (m),Lead Setters,Assistant Setters,Date Set",
      "TIVOLI SPRINT,Denver,United States,\"39.7450, -105.0050\",45,0,Ryan Ford,,2026-06-01",
    ].join("\n");
    const rLive = [
      "Timestamp,Athlete,Division,Course,Time,Date,Video URL,Status",
      "2026-06-02 10:00:00,Ryan Ford,M,TIVOLI SPRINT,8.50,2026-06-02,https://youtu.be/dQw4w9WgXcQ,Approved",
    ].join("\n");

    const state = computeAllState({
      rM,
      rF: "",
      rLive,
      rSet,
      hasTotalError: false,
      hasPartialError: false,
      seasonYear: 2026,
    });

    const promoted = state.data.find((p) => p.pKey === "ryanford");
    expect(promoted?.name).toBe("Ryan Ford");
    expect(
      filterAndRankSearchPlayers(state.data, "ryanmford", ["ryanmford"], false)
        .length,
    ).toBe(1);
    expect(
      filterAndRankSearchPlayers(
        state.data,
        "apex denver",
        ["apex", "denver"],
        false,
      ).length,
    ).toBe(1);

    const settersCsv = [
      "Rank,Setter,Impact,Sets,Leads,Assists,Coins,Country,City,Home Gym,Instagram",
      "1,Taylor Carpenter,42,6,5,1,12.50,United States,San Diego,LEC,@taylorcarpenter_pk",
    ].join("\n");
    const setters = processSettersData(settersCsv);
    expect(setters[0]?.igHandle).toBe("taylorcarpenter_pk");
    expect(
      filterAndRankSearchSetters(
        setters,
        "taylorcarpenter_pk",
        ["taylorcarpenter_pk"],
        false,
      ).length,
    ).toBe(1);
  });
});

describe("SPEED-166: Immutable static zero-fs.stat fast-path & inflight deduplication", () => {
  it("coalesces concurrent cold requests into 1 readFile and serves warm /assets/* hits with 0 fs.stat calls", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "asr-static-166-"));
    try {
      const assetsDir = path.join(tmpDir, "assets");
      await fs.mkdir(assetsDir, { recursive: true });
      const bundlePath = path.join(assetsDir, "app-hash166.js");
      await fs.writeFile(
        bundlePath,
        "export const apexSpeedRun = 'immutable-bundle-payload-166';\n".repeat(
          20,
        ),
        "utf8",
      );

      const statSpy = vi.spyOn(fs, "stat");
      const readSpy = vi.spyOn(fs, "readFile");
      const mw = createCompressedStaticMiddleware(tmpDir);

      const invokeRequest = () =>
        new Promise<{
          statusCode: number;
          headers: Record<string, string>;
          body: Buffer | string | null;
        }>((resolve, reject) => {
          const headers: Record<string, string> = {};
          let statusCode = 200;
          const req = {
            method: "GET",
            path: "/assets/app-hash166.js",
            headers: { "accept-encoding": "br, gzip" },
          } as unknown as express.Request;
          const res = {
            setHeader(k: string, v: string) {
              headers[k.toLowerCase()] = String(v);
            },
            status(code: number) {
              statusCode = code;
              return this;
            },
            send(payload: Buffer | string) {
              resolve({ statusCode, headers, body: payload });
              return this;
            },
            end() {
              resolve({ statusCode, headers, body: null });
              return this;
            },
          } as unknown as express.Response;
          mw(req, res, (err?: unknown) => {
            if (err) reject(err);
            else resolve({ statusCode: 404, headers, body: null });
          }).catch(reject);
        });

      const coldResponses = await Promise.all([
        invokeRequest(),
        invokeRequest(),
        invokeRequest(),
        invokeRequest(),
      ]);
      for (const r of coldResponses) {
        expect(r.statusCode).toBe(200);
        expect(r.headers["content-encoding"]).toBe("br");
        expect(r.headers["cache-control"]).toBe(
          "public, max-age=31536000, immutable",
        );
      }
      expect(readSpy).toHaveBeenCalledTimes(1);

      statSpy.mockClear();
      readSpy.mockClear();

      const warm = await invokeRequest();
      expect(warm.statusCode).toBe(200);
      expect(warm.headers["content-encoding"]).toBe("br");
      expect(statSpy).toHaveBeenCalledTimes(0);
      expect(readSpy).toHaveBeenCalledTimes(0);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
