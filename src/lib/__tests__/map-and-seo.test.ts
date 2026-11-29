import { describe, it, expect } from "vitest";
import {
  parseSafeHttpUrl,
  isSafeHttpUrl,
  resolveVideoEmbed,
} from "../asr-utils";
import {
  escapeHtml,
  escapeJsonLd,
  injectMetaTags,
  buildWebAppJsonLd,
  buildPersonJsonLd,
  buildCourseJsonLd,
} from "../asr-seo";
import {
  coordBucketKey,
  buildCoursesGeoJson,
  computeClusterExtent,
  resolveClusterClickCamera,
  formatDistanceKm,
  normalizeHeading,
  shortestAngleDelta,
  getCourseDisplayName,
} from "../../components/views/map/map-utils";
import type { CourseData } from "../../types";

describe("URL safety & 7-provider video proof resolver", () => {
  it("blocks dangerous schemes and allows valid http/https URLs", () => {
    expect(isSafeHttpUrl("https://youtube.com/watch?v=dQw4w9WgXcQ")).toBe(true);
    expect(isSafeHttpUrl("http://example.com/run.mp4")).toBe(true);
    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isSafeHttpUrl("ftp://files.example.com/run.mp4")).toBe(false);
    expect(parseSafeHttpUrl("")).toBeNull();
  });

  it("resolves YouTube watch, youtu.be, and Shorts URLs via nocookie domain", () => {
    const watch = resolveVideoEmbed("https://www.youtube.com/watch?v=abcDEF12345");
    expect(watch?.provider).toBe("youtube");
    expect(watch?.kind).toBe("iframe");
    expect(watch?.layout).toBe("landscape");
    expect(watch?.src).toContain("youtube-nocookie.com/embed/abcDEF12345");

    const shorts = resolveVideoEmbed("https://youtube.com/shorts/abcDEF12345");
    expect(shorts?.provider).toBe("youtube");
    expect(shorts?.layout).toBe("portrait");
  });

  it("resolves Instagram reels/posts, Vimeo, TikTok, Google Drive, and direct videos", () => {
    const ig = resolveVideoEmbed("https://www.instagram.com/reel/C8x12345AbC/");
    expect(ig?.provider).toBe("instagram");
    expect(ig?.layout).toBe("card");
    expect(ig?.src).toBe("https://www.instagram.com/reel/C8x12345AbC/embed/");

    const vimeo = resolveVideoEmbed("https://vimeo.com/987654321");
    expect(vimeo?.provider).toBe("vimeo");
    expect(vimeo?.src).toContain("player.vimeo.com/video/987654321");

    const tiktok = resolveVideoEmbed("https://www.tiktok.com/@athlete/video/7234567890123456789");
    expect(tiktok?.provider).toBe("tiktok");
    expect(tiktok?.layout).toBe("portrait");
    expect(tiktok?.src).toContain("tiktok.com/embed/v2/7234567890123456789");

    const driveFile = resolveVideoEmbed("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQr/view?usp=sharing");
    expect(driveFile?.provider).toBe("gdrive-file");
    expect(driveFile?.kind).toBe("iframe");
    expect(driveFile?.src).toBe("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQr/preview");

    const driveFolder = resolveVideoEmbed("https://drive.google.com/drive/folders/1FolderIdXYZ");
    expect(driveFolder?.provider).toBe("gdrive-folder");
    expect(driveFolder?.kind).toBe("iframe");
    expect(driveFolder?.src).toContain("embeddedfolderview?id=1FolderIdXYZ");

    const mp4 = resolveVideoEmbed("https://cdn.apexspeedrun.com/runs/tivoli.mp4");
    expect(mp4?.provider).toBe("direct");
    expect(mp4?.kind).toBe("video");
  });

  it("rejects non-http URLs cleanly", () => {
    expect(resolveVideoEmbed("javascript:void(0)")).toBeNull();
  });
});

describe("SEO meta injection & Schema.org JSON-LD helpers", () => {
  it("escapes HTML and JSON-LD safely against script breakouts", () => {
    expect(escapeHtml(`<script>"a"&'b'</script>`)).toBe(
      "&lt;script&gt;&quot;a&quot;&amp;&#39;b&#39;&lt;/script&gt;",
    );
    const ld = escapeJsonLd({ name: "</script><img src=x>" });
    expect(ld).not.toContain("</script>");
    expect(ld).toContain("\\u003c/script\\u003e");
  });

  it("injects title, canonical, OG tags, and JSON-LD into HTML shell", () => {
    const shell = `<!doctype html><html><head><title>Old</title><meta name="description" content="Old"><script type="application/ld+json" data-asr-jsonld="true">{}</script></head><body></body></html>`;
    const personLd = buildPersonJsonLd("https://apexspeedrun.com", {
      name: "Joey Adrian",
      slug: "joey-adrian",
      countryName: "United States",
      igHandle: "@joeyadrian",
    });

    const out = injectMetaTags(shell, {
      title: "Joey Adrian | Apex Speed Run",
      description: "LQ 99.12 across 24 courses.",
      canonicalUrl: "https://apexspeedrun.com/players/joey-adrian",
      ogImageUrl: "https://apexspeedrun.com/api/og.png?type=player&slug=joey-adrian",
      jsonLd: personLd,
    });

    expect(out).toContain("<title>Joey Adrian | Apex Speed Run</title>");
    expect(out).toContain(`rel="canonical" href="https://apexspeedrun.com/players/joey-adrian"`);
    expect(out).toContain(`property="og:image" content="https://apexspeedrun.com/api/og.png?type=player&amp;slug=joey-adrian"`);
    expect(out).toContain(`"@type":"Person"`);
    expect(out).toContain(`"https://instagram.com/joeyadrian"`);
  });

  it("builds valid WebApplication and SportsActivityLocation JSON-LD", () => {
    const webApp = buildWebAppJsonLd("https://apexspeedrun.com/", {
      players: 500,
      runs: 4200,
    });
    expect(webApp["@type"]).toBe("WebApplication");
    expect(webApp.url).toBe("https://apexspeedrun.com/");

    const course = buildCourseJsonLd("https://apexspeedrun.com", {
      name: "Tivoli",
      slug: "tivoli",
      city: "Denver",
      country: "United States",
      mRecord: 14.234,
      parsedCoords: [39.745, -105.005],
    });
    expect(course["@type"]).toBe("SportsActivityLocation");
    expect((course.geo as { latitude: number }).latitude).toBe(39.745);
    const props = course.additionalProperty as Array<{ name: string; value: string }>;
    expect(props.find((p) => p.name === "Men's World Record")?.value).toBe("14.23");
  });
});

describe("Mapbox GeoJSON & clustering math utilities", () => {
  it("groups co-located courses within ~11m buckets and prioritizes highest run count", () => {
    const sample: CourseData[] = [
      {
        name: "Spot Alpha",
        parsedCoords: [39.74501, -105.00501],
        totalAllTimeRuns: 12,
      },
      {
        name: "Spot Beta",
        parsedCoords: [39.74502, -105.00502],
        totalAllTimeRuns: 45,
      },
      {
        name: "Far Course",
        parsedCoords: [40.015, -105.27],
        totalAllTimeRuns: 8,
      },
    ];

    const { geojson, stacksByCoordKey } = buildCoursesGeoJson(sample);
    expect(geojson.features).toHaveLength(2);
    const key = coordBucketKey(39.74501, -105.00501);
    const stack = stacksByCoordKey.get(key);
    expect(stack?.map((c) => c.name)).toEqual(["Spot Beta", "Spot Alpha"]);

    const stackedFeature = geojson.features.find((f) => f.properties.coordKey === key);
    expect(stackedFeature?.properties.stackCount).toBe(2);
    expect(stackedFeature?.properties.name).toBe("Spot Beta");
  });

  it("computes antimeridian-safe cluster extents across the Pacific", () => {
    const extent = computeClusterExtent([
      [179.0, 10.0],
      [-179.0, 12.0],
    ]);
    expect(extent).not.toBeNull();
    expect(extent!.spanLng).toBeCloseTo(2.0, 3);
    expect(extent!.center[1]).toBeCloseTo(11.0, 3);
  });

  it("computes decisive cluster click zoom and formats distances to 2 decimals", () => {
    const cam = resolveClusterClickCamera(4, 5, [-105, 39.7], null);
    expect(cam.zoom).toBeGreaterThanOrEqual(6.2);
    expect(formatDistanceKm(3.4)).toBe("3.40 KM");
    expect(normalizeHeading(-15)).toBe(345);
    expect(shortestAngleDelta(350, 10)).toBe(20);
    expect(getCourseDisplayName("Tivoli Speed Run")).toBe("Tivoli");
  });
});
