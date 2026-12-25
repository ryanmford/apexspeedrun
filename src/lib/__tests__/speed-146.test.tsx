// @vitest-environment happy-dom
import React from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ASRRankList,
  resolveRankListObjectMetric,
} from "../../components/list/ASRRankList";
import {
  getCachedDriveVideoAspect,
  isIsoDateArtifactOceanCoords,
  parseCoords,
  recordDriveVideoAspect,
  splitNameList,
} from "../asr-utils";
import { parseAndFormatCoordinates } from "../submit-geo";
import { shouldPreventNativePageZoom } from "../../hooks/useTouchZoomPolicy";
import { buildMultiStopWalkingUrl } from "../geo-utils";
import { buildCourseJsonLd } from "../asr-seo";
import { ASRHeader } from "../../components/common/ASRHeader";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe("SPEED-146 cross-app convergence (SKILL-110, APW-043 & Speed Run v2 elevations)", () => {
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
  });

  it("dispatches ASRRankList metrics explicitly by valueLabel and never renders TIME on PlayerProfile RUNS rows", () => {
    const playerItem = {
      pKey: "taylor_carpenter",
      name: "Taylor Carpenter",
      pts: 820.5,
      rating: 96.42,
      runs: 14,
      value: 14,
      sets: 5,
      leads: 3,
      impact: 48,
      crCount: 6,
      allTimeFireCount: 4,
    };

    expect(resolveRankListObjectMetric(playerItem, "RUNS")).toBe(14);
    expect(resolveRankListObjectMetric({ ...playerItem, value: undefined }, "RUNS")).toBe(14);
    expect(resolveRankListObjectMetric({ ...playerItem, value: undefined }, "LQ")).toBe(96.42);
    expect(resolveRankListObjectMetric({ ...playerItem, value: undefined }, "PTS")).toBe(820.5);
    expect(resolveRankListObjectMetric({ ...playerItem, value: undefined }, "SETS")).toBe(5);
    expect(resolveRankListObjectMetric({ ...playerItem, value: undefined }, "LEADS")).toBe(3);
    expect(resolveRankListObjectMetric({ ...playerItem, value: undefined }, "IMPACT")).toBe(48);
    expect(resolveRankListObjectMetric({ ...playerItem, value: undefined }, "CR")).toBe(6);
    expect(resolveRankListObjectMetric({ ...playerItem, value: undefined }, "🔥")).toBe(4);

    act(() => {
      reactRoot?.render(
        <MemoryRouter>
          <ASRRankList
            athletes={[playerItem]}
            valueLabel="RUNS"
            entityType="player"
            rowVariant="hairline"
            onEntityClick={() => {}}
          />
        </MemoryRouter>,
      );
    });

    const text = hostEl.textContent || "";
    expect(text).toContain("TAYLOR CARPENTER");
    expect(text).toContain("14");
    expect(text).not.toContain("TIME");
    expect(text).not.toContain("820.50");
  });

  it("rejects Null Island and QuickTime ISO-date ocean coordinates in parseCoords and parseAndFormatCoordinates", () => {
    expect(isIsoDateArtifactOceanCoords(-12, -22)).toBe(true);
    expect(isIsoDateArtifactOceanCoords(-1, -31)).toBe(true);
    expect(isIsoDateArtifactOceanCoords(-22.9068, -43.1729)).toBe(false);

    expect(parseCoords("0, 0")).toBeNull();
    expect(parseCoords("0.0000001, -0.0000001")).toBeNull();
    expect(parseCoords("-12, -22")).toBeNull();
    expect(parseCoords("-1, -31")).toBeNull();

    // Real southern-hemisphere & equatorial coordinates remain valid
    expect(parseCoords("-22.9068, -43.1729")).toEqual([-22.9068, -43.1729]);
    expect(parseCoords("0, -78.4678")).toEqual([0, -78.4678]);

    expect(parseAndFormatCoordinates("0, 0")).toBeNull();
    expect(parseAndFormatCoordinates("-12, -22")).toBeNull();
    expect(parseAndFormatCoordinates("-22.9068, -43.1729")).toEqual({
      lat: -22.9068,
      lng: -43.1729,
      formatted: "-22.906800, -43.172900",
    });
  });

  it("splits multi-person credits across commas, newlines, &, /, ;, +, |, and 'and' without breaking names containing 'and'", () => {
    expect(
      splitNameList(
        "Alexander Fernandez, Brandon Douglass & Ryan Ford / Amos Rendao; Taylor + Sam | Kai\nLeo and Maya",
      ),
    ).toEqual([
      "Alexander Fernandez",
      "Brandon Douglass",
      "Ryan Ford",
      "Amos Rendao",
      "Taylor",
      "Sam",
      "Kai",
      "Leo",
      "Maya",
    ]);
  });

  it("unlocks native page zoom inside data-asr-allow-page-zoom='true' scrollers under /courses route lock while guarding explicit no-zoom chrome", () => {
    document.documentElement.setAttribute("data-route-lock", "courses");

    const mapStage = document.createElement("div");
    const allowListScroller = document.createElement("div");
    allowListScroller.setAttribute("data-asr-allow-page-zoom", "true");
    const courseCard = document.createElement("div");
    const chromeButton = document.createElement("button");
    chromeButton.setAttribute("data-asr-no-page-zoom", "true");

    allowListScroller.appendChild(courseCard);
    allowListScroller.appendChild(chromeButton);
    document.body.appendChild(mapStage);
    document.body.appendChild(allowListScroller);

    expect(shouldPreventNativePageZoom(mapStage, document)).toBe(true);
    expect(shouldPreventNativePageZoom(courseCard, document)).toBe(false);
    expect(shouldPreventNativePageZoom(chromeButton, document)).toBe(true);
  });

  it("shares cached Google Drive video orientation across /file/d/, open?id=, and lh3 thumbnail URLs", () => {
    const fileId = "1AbCdEfGhIjKlMnOpQrStUvWxYz123456";
    const thumbUrl = `https://lh3.googleusercontent.com/d/${fileId}=w640`;
    const viewUrl = `https://drive.google.com/file/d/${fileId}/view?usp=sharing`;
    const openUrl = `https://drive.google.com/open?id=${fileId}`;

    expect(recordDriveVideoAspect(thumbUrl, 720, 1280)).toBe("portrait");
    expect(getCachedDriveVideoAspect(viewUrl)).toBe("portrait");
    expect(getCachedDriveVideoAspect(openUrl)).toBe("portrait");

    const landscapeId = "1ZyXwVuTsRqPoNmLkJiHgFeDcBa654321";
    expect(
      recordDriveVideoAspect(
        `https://drive.google.com/file/d/${landscapeId}/preview`,
        1920,
        1080,
      ),
    ).toBe("landscape");
    expect(
      getCachedDriveVideoAspect(
        `https://lh3.googleusercontent.com/d/${landscapeId}=w320`,
      ),
    ).toBe("landscape");
  });

  it("builds multi-stop Google Maps walking URLs with optional GPS origin and emits MTR unitCode on numeric course JSON-LD specs", () => {
    const stops: Array<[number, number]> = [
      [39.7392, -104.9903],
      [39.7425, -104.9951],
      [39.7481, -105.0004],
    ];

    const withGps = buildMultiStopWalkingUrl([39.735, -104.988], stops);
    expect(withGps).toContain("origin=39.735%2C-104.988");
    expect(withGps).toContain("destination=39.7481%2C-105.0004");
    expect(withGps).toContain("waypoints=39.7392%2C-104.9903%7C39.7425%2C-104.9951");
    expect(withGps).toContain("travelmode=walking");

    const withoutGps = buildMultiStopWalkingUrl(null, stops);
    expect(withoutGps).not.toContain("origin=");
    expect(withoutGps).toContain("destination=39.7481%2C-105.0004");
    expect(withoutGps).toContain("waypoints=39.7392%2C-104.9903%7C39.7425%2C-104.9951");

    const jsonLd = buildCourseJsonLd("https://apexspeedrun.com", {
      name: "RED ROCKS SPRINT",
      slug: "red-rocks-sprint",
      city: "Morrison",
      stateProv: "Colorado",
      country: "USA",
      length: 54 as unknown as string,
      elevation: -6 as unknown as string,
      mRecord: 11.42,
      fRecord: 13.85,
      parsedCoords: [39.6654, -105.2057],
    }) as { additionalProperty?: Array<Record<string, unknown>> };

    const props = jsonLd.additionalProperty || [];
    expect(props).toContainEqual({
      "@type": "PropertyValue",
      name: "Course Length",
      value: 54,
      unitCode: "MTR",
    });
    expect(props).toContainEqual({
      "@type": "PropertyValue",
      name: "Elevation Change",
      value: -6,
      unitCode: "MTR",
    });
  });

  it("renders the vector hollow Flame-Orange ASRLogoMark in ASRHeader and adapts stops between dark, light, and dark-hero surfaces", () => {
    act(() => {
      reactRoot!.render(
        <MemoryRouter>
          <ASRHeader
            theme="dark"
            setTheme={() => {}}
            currentView="home"
            onNavigateView={() => {}}
          />
        </MemoryRouter>,
      );
    });

    const darkSvg = hostEl.querySelector("svg[data-asr-logo-surface]");
    expect(darkSvg).not.toBeNull();
    expect(darkSvg?.getAttribute("data-asr-logo-surface")).toBe("dark");
    expect(darkSvg?.getAttribute("class")).toContain("h-5");
    expect(darkSvg?.getAttribute("class")).toContain("sm:h-6");
    expect(darkSvg?.getAttribute("class")).toContain("w-auto");
    expect(darkSvg?.innerHTML).toContain("#ffb067");

    // Light theme over dark hero video keeps dark-surface luminous palette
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
    expect(
      hostEl
        .querySelector("svg[data-asr-logo-surface]")
        ?.getAttribute("data-asr-logo-surface"),
    ).toBe("dark");

    // Light theme on solid light header deepens Flame-Orange stops (#f4792f -> #d65317 -> #b04110)
    act(() => {
      reactRoot!.render(
        <MemoryRouter>
          <ASRHeader
            theme="light"
            setTheme={() => {}}
            currentView="rankings"
            onNavigateView={() => {}}
            overDarkHero={false}
          />
        </MemoryRouter>,
      );
    });
    const lightSvg = hostEl.querySelector("svg[data-asr-logo-surface]");
    expect(lightSvg?.getAttribute("data-asr-logo-surface")).toBe("light");
    expect(lightSvg?.innerHTML).toContain("#b04110");
  });
});
