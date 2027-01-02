import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  shouldIncludeFrameAncestorsForHost,
  isHttpsForwardedProto,
  buildCanonicalQueryString,
} from "../server-utils";
import { injectMetaTags } from "../asr-seo";
import { formatOgStatValue } from "../asr-og";
import { isKnownAppRoute } from "../../meta-injector";
import {
  ACTIVE_SEASON_LABEL,
  parseCanonicalDayMs,
  normalizeCalendarDateString,
  resolveActiveSeasonYear,
  normalizeDivisionParam,
  isQualifiedTeam,
  TEAM_SQUAD_SCORING_LIMIT,
  TEAM_QUALIFICATION_PLAYERS_REQUIRED,
  UNRANKED_TEAM_DIVIDER_LABEL,
} from "../asr-utils";
import { processLiveFeedData } from "../asr-data";
import { computeAllState } from "../asr-data-compute";
import { buildTeamList } from "../asr-snapshot";
import { detectIOSBrowserState } from "../../hooks/usePWAInstall";
import { resolveStatDefinition } from "../stat-definitions";
import { buildStreetViewPanoUrl } from "../geo-utils";
import {
  buildCoursesGeoJson,
  buildSelectedFootprintGeoJson,
  formatCourseMicroSpecs,
  parseSignedElevationMeters,
  buildClusterRingIconExpression,
  parseClusterRingSpriteId,
  renderClusterRingSprite,
  computeCircuitTerrainStats,
} from "../../components/views/map/map-utils";
import type { CourseData } from "../../types";

describe("[SPEED-110] Cross-Ecosystem Sync (SKILL-063..070, APW-033..034, HQ-017)", () => {
  describe("Wave 1: Dual-header CSP hardening, HSTS proto, 404 JSON-LD strip & dynamic season canonical query", () => {
    it("enforces fail-closed dual-header frame-ancestors validation against spoofed X-Forwarded-Host", () => {
      // Production custom domain + forged preview X-Forwarded-Host -> MUST emit frame-ancestors (true)
      expect(
        shouldIncludeFrameAncestorsForHost({
          host: "apexspeedrun.com",
          forwardedHost: "ais-dev-fake.us-west2.run.app",
        }),
      ).toBe(true);

      // Reverse spoof: preview host + production forwardedHost -> MUST emit frame-ancestors (true)
      expect(
        shouldIncludeFrameAncestorsForHost(
          "localhost:3000",
          "apexspeedrun.com",
        ),
      ).toBe(true);

      // Legitimate dual preview headers (including *.aistudio.google.com) -> allow framing (false)
      expect(
        shouldIncludeFrameAncestorsForHost({
          host: "ais-dev-abc.us-west2.run.app",
          forwardedHost: "preview.aistudio.google.com",
        }),
      ).toBe(false);

      // Missing/empty headers -> fail-closed (true)
      expect(shouldIncludeFrameAncestorsForHost({})).toBe(true);
      expect(shouldIncludeFrameAncestorsForHost("", "")).toBe(true);
    });

    it("detects HTTPS forwarded proxy protocol safely", () => {
      expect(isHttpsForwardedProto("https")).toBe(true);
      expect(isHttpsForwardedProto("HTTPS, http")).toBe(true);
      expect(isHttpsForwardedProto(["https", "http"])).toBe(true);
      expect(isHttpsForwardedProto("http")).toBe(false);
      expect(isHttpsForwardedProto("")).toBe(false);
    });

    it("strips default JSON-LD blocks when injectMetaTags receives jsonLd: null (404/noindex)", () => {
      const baseHtml =
        '<!doctype html><html><head><title>Old</title><script type="application/ld+json" data-asr-jsonld="true">{"@type":"WebSite"}</script></head><body></body></html>';
      const out = injectMetaTags(baseHtml, {
        title: "Not Found",
        description: "Missing route",
        canonicalUrl: null,
        ogImageUrl: "https://apexspeedrun.com/og/home.png",
        noIndex: true,
        jsonLd: null,
      });
      expect(out).not.toContain('data-asr-jsonld="true"');
      expect(out).not.toContain('"@type":"WebSite"');
      expect(out).toContain("noindex");
    });

    it("collapses active season query year and 'season' onto eventType=2026 while stripping arbitrary years in buildCanonicalQueryString", () => {
      expect(
        buildCanonicalQueryString(
          new URLSearchParams(`eventType=${ACTIVE_SEASON_LABEL}&utm_source=ig`),
        ),
      ).toBe("eventType=2026");
      expect(
        buildCanonicalQueryString(new URLSearchParams("eventType=season")),
      ).toBe("eventType=2026");
      expect(
        buildCanonicalQueryString(new URLSearchParams("eventType=2099")),
      ).toBe("");
    });
  });

  describe("Wave 2: Chronology, Denver season rollover, catalog FK quarantine, repeat ×N runs & Top-5 Squad 3+ qualification", () => {
    it("parses canonical UTC day timestamps and pushes null/invalid/epoch<=0 to Infinity", () => {
      expect(parseCanonicalDayMs("2026-05-14")).toBe(Date.UTC(2026, 4, 14));
      expect(parseCanonicalDayMs("5/14/2026")).toBe(Date.UTC(2026, 4, 14));
      expect(parseCanonicalDayMs(null)).toBe(Infinity);
      expect(parseCanonicalDayMs("")).toBe(Infinity);
      expect(parseCanonicalDayMs("1970-01-01")).toBe(Infinity);
      expect(parseCanonicalDayMs("1969-12-31")).toBe(Infinity);
      expect(normalizeCalendarDateString("1970-01-01")).toBe("");
      expect(normalizeCalendarDateString("2026-04-02")).toBe("2026-04-02");
    });

    it("resolves active season year in America/Denver and normalizes division/season params", () => {
      // Dec 31 2026 23:30 Denver (Jan 1 2027 06:30 UTC) is still 2026 in Mountain Time
      expect(resolveActiveSeasonYear(new Date("2027-01-01T06:30:00Z"))).toBe(2026);
      // Jan 1 2027 00:30 Denver (Jan 1 2027 07:30 UTC) rolls cleanly into 2027
      expect(resolveActiveSeasonYear(new Date("2027-01-01T07:30:00Z"))).toBe(2027);
      // Pre-inaugural dates clamp to 2026
      expect(resolveActiveSeasonYear(new Date("2025-08-01T12:00:00Z"))).toBe(2026);

      expect(normalizeDivisionParam("2027", 2027)).toBe("2026");
      expect(normalizeDivisionParam("season")).toBe("2026");
      expect(normalizeDivisionParam("all-time")).toBe("all-time");
    });

    it("quarantines runs for unlisted courses when courseSetMap is populated and tracks per-(player,course) runCount", () => {
      const liveCsv = [
        "Date,Athlete,Gender,Course,Result,Video",
        "2026-05-01,Ben Melick,M,Tivoli,13.50,https://youtu.be/aaa11111111",
        "2026-05-02,Ben Melick,M,Tivoli,13.20,https://youtu.be/bbb22222222",
        "2026-05-03,Ben Melick,M,Tivoli,13.80,https://youtu.be/ccc33333333",
        "2026-05-04,Ben Melick,M,Ghost Unlisted Course,10.00,",
      ].join("\n");

      const courseSetMap: Record<string, CourseData> = {
        TIVOLI: { name: "Tivoli", country: "USA", city: "Denver" },
      };
      const processed = processLiveFeedData(liveCsv, {}, courseSetMap, {}, 2026);
      // Ghost Unlisted Course quarantined
      expect(processed.allTimeLeaderboards.M["GHOST UNLISTED COURSE"]).toBeUndefined();
      // Tivoli best time kept & repeat runCount === 3 tracked
      expect(processed.allTimeLeaderboards.M["TIVOLI"]["benmelick"]).toBe(13.2);
      expect(processed.atRawBest["benmelick"]["TIVOLI"].runCount).toBe(3);
      expect(processed.allTimePerformances["benmelick"][0].runCount).toBe(3);
    });

    it("scores teams strictly by Top-5 active squad points and gates official ranking at 3+ active players", () => {
      expect(TEAM_SQUAD_SCORING_LIMIT).toBe(5);
      expect(TEAM_QUALIFICATION_PLAYERS_REQUIRED).toBe(3);
      expect(isQualifiedTeam(3)).toBe(true);
      expect(isQualifiedTeam(2)).toBe(false);

      const mkRow = (name: string, gym: string) =>
        `1,${name},USA,Denver,${gym},0,0,0,0,0`;

      const rMCsv = [
        "Rank,Player,Country,Location,Gym,Points,LQ,Courses,Runs,Wins",
        mkRow("Player One", "Squad Six"),
        mkRow("Player Two", "Squad Six"),
        mkRow("Player Three", "Squad Six"),
        mkRow("Player Four", "Squad Six"),
        mkRow("Player Five", "Squad Six"),
        mkRow("Player Six", "Squad Six"),
        mkRow("Qual One", "Duo Club"),
        mkRow("Qual Two", "Duo Club"),
      ].join("\n");

      // Course record = 10.00s -> LQ = (10 / time) * 100
      // Squad Six times: 10, 10, 10, 10, 10, 20 -> LQs: 100, 100, 100, 100, 100, 50
      // Top-5 Squad pts = 500, totalRosterPts = 550
      // Duo Club times: 10, 10 -> LQs: 100, 100 (only 2 active players -> UR)
      const rLiveCsv = [
        "Date,Athlete,Gender,Course,Result,Video",
        "2026-05-01,Player One,M,Test Course,10.00,",
        "2026-05-01,Player Two,M,Test Course,10.00,",
        "2026-05-01,Player Three,M,Test Course,10.00,",
        "2026-05-01,Player Four,M,Test Course,10.00,",
        "2026-05-01,Player Five,M,Test Course,10.00,",
        "2026-05-01,Player Six,M,Test Course,20.00,",
        "2026-05-01,Qual One,M,Test Course,10.00,",
        "2026-05-01,Qual Two,M,Test Course,10.00,",
      ].join("\n");

      const state = computeAllState({
        rM: rMCsv,
        rF: "",
        rLive: rLiveCsv,
        rSet: "",
        hasTotalError: false,
        hasPartialError: false,
        seasonYear: 2026,
      });

      const allTimeGyms = state.teamsAggregated.gyms.allTime;
      const squadSix = allTimeGyms.find((t) => t.name === "Squad Six");
      const duoClub = allTimeGyms.find((t) => t.name === "Duo Club");

      expect(squadSix?.pts).toBeCloseTo(500, 2);
      expect(squadSix?.totalRosterPts).toBeCloseTo(550, 2);
      expect(squadSix?.playersCount).toBe(6);
      expect(isQualifiedTeam(squadSix)).toBe(true);

      expect(duoClub?.pts).toBeCloseTo(200, 2);
      expect(duoClub?.playersCount).toBe(2);
      expect(isQualifiedTeam(duoClub)).toBe(false);

      const displayList = buildTeamList(state.teamsAggregated, "gyms", "all-time");
      expect(displayList[0].name).toBe("Squad Six");
      expect(displayList[0].rank).toBe(1);
      expect(displayList[1].isDivider).toBe(true);
      expect(displayList[1].label).toBe(UNRANKED_TEAM_DIVIDER_LABEL);
      expect(displayList[2].name).toBe("Duo Club");
      expect(displayList[2].rank).toBe("UR");
      expect(displayList[2].shouldFade).toBe(true);
    });

    it("supports explicit seasonYear override in computeAllState", () => {
      const liveCsv = [
        "Date,Athlete,Gender,Course,Result,Video",
        "2027-02-01,Alice,F,Park,12.00,",
        "2026-02-01,Bob,M,Park,11.00,",
      ].join("\n");
      const state = computeAllState({
        rM: "",
        rF: "",
        rLive: liveCsv,
        rSet: "",
        hasTotalError: false,
        hasPartialError: false,
        seasonYear: 2027,
      });
      expect(state.lbSeason26.F["PARK"]?.["alice"]).toBe(12.0);
      expect(state.lbSeason26.M["PARK"]).toBeUndefined();
      expect(state.lbAT.M["PARK"]?.["bob"]).toBe(11.0);
    });
  });

  describe("Wave 3: iOS non-Safari / in-app WebView browser detection", () => {
    it("distinguishes native iOS Safari from Chrome, Firefox, Edge, Instagram, and Skool/WKWebView", () => {
      const safariUA =
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
      expect(detectIOSBrowserState(safariUA, 5)).toEqual({
        isIOS: true,
        isIOSNonSafari: false,
      });

      const chromeIOS =
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.6723.90 Mobile/15E148 Safari/604.1";
      expect(detectIOSBrowserState(chromeIOS, 5)).toEqual({
        isIOS: true,
        isIOSNonSafari: true,
      });

      const instagramIOS =
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.0";
      expect(detectIOSBrowserState(instagramIOS, 5).isIOSNonSafari).toBe(true);

      const wkWebViewIOS =
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
      expect(detectIOSBrowserState(wkWebViewIOS, 5).isIOSNonSafari).toBe(true);

      const androidChrome =
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
      expect(detectIOSBrowserState(androidChrome, 5)).toEqual({
        isIOS: false,
        isIOSNonSafari: false,
      });
    });
  });

  describe("Wave 4: Mapbox Scouting Suite (360° Street View, Geodesic Footprint, 5-Tier & Pinned Cluster Rings, DEM Terrain Climb)", () => {
    it("builds valid Google Maps 360° Street View pano URLs and rejects invalid coordinates", () => {
      expect(buildStreetViewPanoUrl([39.7452, -105.0059])).toBe(
        "https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=39.745200,-105.005900",
      );
      expect(buildStreetViewPanoUrl(null)).toBeNull();
      expect(buildStreetViewPanoUrl([95, 0])).toBeNull();
      expect(buildStreetViewPanoUrl([0, 0])).toBeNull();
    });

    it("generates clamped [3m, 200m] geodesic course footprint polygons and micro-specs", () => {
      const footprint = buildSelectedFootprintGeoJson(
        {
          name: "Tivoli",
          parsedCoords: [39.7452, -105.0059],
          length: "60m",
        },
        48,
      );
      expect(footprint.features).toHaveLength(1);
      const ring = footprint.features[0].geometry.coordinates[0];
      expect(ring.length).toBe(49); // 48 vertices + closing vertex
      expect(ring[0]).toEqual(ring[ring.length - 1]);

      expect(parseSignedElevationMeters("+12m")).toEqual({
        meters: 12,
        hasElevation: true,
        isSignedDelta: true,
      });
      expect(
        formatCourseMicroSpecs({
          lengthMeters: 65,
          elevationMeters: -4,
          hasElevation: true,
          isSignedElevation: true,
          spotType: "Urban Plaza",
          textures: "Concrete, Rail, Wall",
        }),
      ).toContain("65M");
    });

    it("computes 5-tier 1-100 cluster counts in buildCoursesGeoJson and renders analytical SDF sprites", () => {
      const built = buildCoursesGeoJson([
        { name: "C1", parsedCoords: [39.74, -105.0], rating: 10 },
        { name: "C2", parsedCoords: [39.74, -105.0], rating: 30 },
        { name: "C3", parsedCoords: [39.74, -105.0], rating: 50 },
        { name: "C4", parsedCoords: [39.74, -105.0], rating: 70 },
        { name: "C5", parsedCoords: [39.74, -105.0], rating: 95 },
      ]);
      expect(built.geojson.features).toHaveLength(1);
      const props = built.geojson.features[0].properties;
      expect(props.tierEntryCount).toBe(1);
      expect(props.tierCoreCount).toBe(1);
      expect(props.tierSolidCount).toBe(1);
      expect(props.tierHardCount).toBe(1);
      expect(props.tierApexCount).toBe(1);

      const unpinnedExpr = buildClusterRingIconExpression(false, true);
      expect(unpinnedExpr[0]).toBe("concat");
      expect(unpinnedExpr[1]).toBe("asr-cl-t:");

      const pinnedExpr = buildClusterRingIconExpression(true, false);
      expect(pinnedExpr[1]).toBe("asr-cl-p:");

      const parsedTier = parseClusterRingSpriteId("asr-cl-t:d:1:4:4:4:4:4");
      expect(parsedTier).toEqual({
        mode: "tiers",
        isDarkSurface: true,
        sizeBucket: 1,
        tierWeights: [4, 4, 4, 4, 4],
      });
      const renderedTier = renderClusterRingSprite("asr-cl-t:d:1:4:4:4:4:4");
      expect(renderedTier).not.toBeNull();
      expect(renderedTier!.data.length).toBe(renderedTier!.width * renderedTier!.height * 4);
      expect(renderedTier!.data.some((v) => v > 0)).toBe(true);

      const renderedPinned = renderClusterRingSprite("asr-cl-p:d:2:12:1");
      expect(renderedPinned).not.toBeNull();
      // Verify Flame Orange (#f4792f -> R=244, G=121, B=47) boost pip pixel exists
      let foundFlameOrange = false;
      const d = renderedPinned!.data;
      for (let i = 0; i < d.length; i += 4) {
        if (
          d[i + 3] > 200 &&
          Math.abs(d[i] - 244) <= 6 &&
          Math.abs(d[i + 1] - 121) <= 6 &&
          Math.abs(d[i + 2] - 47) <= 6
        ) {
          foundFlameOrange = true;
          break;
        }
      }
      expect(foundFlameOrange).toBe(true);
    });

    it("computes integer circuit terrain climb/descent with 1.5m DEM noise deadband", () => {
      const stops: [number, number][] = [
        [39.7, -105.0],
        [39.71, -105.0],
        [39.72, -105.0],
      ];
      const stats = computeCircuitTerrainStats(
        stops,
        ([, lat]) => {
          if (lat <= 39.705) return 100.4; // +0.4 jitter ignored
          if (lat <= 39.712) return 112.0; // +12m climb
          return 105.0; // -7m descent
        },
        2,
      );
      expect(stats).not.toBeNull();
      expect(stats!.gainMeters).toBe(12);
      expect(stats!.lossMeters).toBe(7);
      expect(Number.isInteger(stats!.gainMeters)).toBe(true);
      expect(Number.isInteger(stats!.lossMeters)).toBe(true);
    });
  });

  describe("Wave 5: Context-aware StatDefinition auto-enrichment", () => {
    it("resolves context-specific stat hints for player, setter, team, course, and region labels", () => {
      expect(resolveStatDefinition("LQ", "player")?.title).toContain("Locomotive Quotient");
      expect(resolveStatDefinition("Impact", "setter")?.title).toContain("Setter");
      expect(resolveStatDefinition("Points", "team")?.description.toLowerCase()).toContain("top 5");
      expect(resolveStatDefinition("Runs", "region")?.title).toBeDefined();
      expect(resolveStatDefinition("Length", "course")?.title).toBeDefined();
      expect(resolveStatDefinition("Unknown Metric", "player")).toBeUndefined();
    });
  });

  describe("Wave 6: [SPEED-115] OG/SEO hardening, PWA cleanup, crash recovery, Top-5 Squad rail & submit intelligence", () => {
    it("prevents comma insertion on 4-digit year/season OG stat labels while formatting counts", () => {
      expect(formatOgStatValue("2026", "SEASON")).toBe("2026");
      expect(formatOgStatValue("2027", "YEAR")).toBe("2027");
      expect(formatOgStatValue("2026", "DATE")).toBe("2026");
      expect(formatOgStatValue("1312", "RUNS")).toBe("1,312");
      expect(formatOgStatValue("12450", "POINTS")).toBe("12,450");
    });

    it("validates known static and entity routes via isKnownAppRoute and rejects unknown/malformed paths", () => {
      expect(isKnownAppRoute("/")).toBe(true);
      expect(isKnownAppRoute("/rankings")).toBe(true);
      expect(isKnownAppRoute("/courses")).toBe(true);
      expect(isKnownAppRoute("/courses/tivoli")).toBe(true);
      expect(isKnownAppRoute("/players/ben-melick")).toBe(true);
      expect(isKnownAppRoute("/teams/apex-denver")).toBe(true);
      expect(isKnownAppRoute("/admin/annotator")).toBe(true);

      expect(isKnownAppRoute("/unknown-route")).toBe(false);
      expect(isKnownAppRoute("/players/a/b")).toBe(false);
      expect(isKnownAppRoute("/../etc/passwd")).toBe(false);
      expect(isKnownAppRoute("/courses/%2e%2e")).toBe(false);
    });

    it("strips default JSON-LD blocks whenever injectMetaTags sets noIndex: true even without explicit jsonLd: null", () => {
      const baseHtml =
        '<!doctype html><html><head><title>Old</title><script type="application/ld+json" data-asr-jsonld="true">{"@type":"WebSite"}</script></head><body></body></html>';
      const out = injectMetaTags(baseHtml, {
        title: "Not Found",
        description: "Missing route",
        canonicalUrl: null,
        ogImageUrl: "https://apexspeedrun.com/og/home.png",
        noIndex: true,
      });
      expect(out).not.toContain('data-asr-jsonld="true"');
      expect(out).not.toContain('"@type":"WebSite"');
      expect(out).toContain("noindex");
    });

    it("verifies PWA cache cleanup, /api/og.png hardening, GlobalErrorBoundary recovery, Top-5 Squad rail, and SubmitRunForm feedback invariants", () => {
      const rootDir = process.cwd();
      const read = (rel: string) => fs.readFileSync(path.join(rootDir, rel), "utf8");

      expect(read("vite.config.ts")).toContain("cleanupOutdatedCaches: true");

      const serverSrc = read("server/routes/og-routes.ts");
      expect(serverSrc).toContain("ALLOWED_OG_QUERY_KEYS");
      expect(serverSrc).toContain("isKnownAppRoute");
      expect(serverSrc).toContain('"Retry-After"');

      expect(read("src/components/common/GlobalErrorBoundary.tsx")).toContain("Return Home");

      const teamSrc = read("src/components/inspector/TeamDetails.tsx");
      expect(teamSrc).toContain("accentRail");
      expect(teamSrc).toContain("mutePrimaryStat");
      expect(teamSrc).toContain("isDivider: true");

      const submitSrc = read("src/components/common/submit/SubmitRunForm.tsx");
      expect(submitSrc).toContain("ALREADY LOGGED");
      expect(submitSrc).toContain("RENEWAL");
      expect(submitSrc).toContain("REPEAT");
    });
  });
});
