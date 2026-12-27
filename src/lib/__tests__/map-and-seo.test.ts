import fs from "fs";
import path from "path";
import { describe, it, expect, vi } from "vitest";
import {
  parseSafeHttpUrl,
  isSafeHttpUrl,
  extractYouTubeId,
  extractGoogleDriveFileId,
  extractGoogleDriveResourceKey,
  extractInstagramShortcode,
  isInstagramUrl,
  resolveVideoThumbnailUrl,
  resolveVideoEmbed,
  shouldBypassVideoIframe,
  parseMediaTimestampSeconds,
  formatMediaTimestamp,
  buildApwEntityPath,
  buildSkillRunEntityPath,
  buildSisterAppUrl,
  isSisterWebAppUrl,
  foldSpecialLatin,
  rankSearchMatch,
  trackPageview,
  createTimeoutSignal,
  INBOUND_UTM_STORAGE_KEY,
  captureInboundUtms,
  forwardStoredUtms,
  buildAuditPostTemplate,
  formatCourseDifficulty,
} from "../asr-utils";
import { calculateWofStats } from "../asr-data";
import { getInspectorDataForPath } from "../../hooks/useDerivedData";
import { computeCourseChampions } from "../../components/inspector/CourseChampions";
import {
  escapeHtml,
  escapeJsonLd,
  injectMetaTags,
  buildWebAppJsonLd,
  buildVideoLabJsonLd,
  buildPersonJsonLd,
  buildCourseJsonLd,
  buildRobotsTxt,
  buildSitemapXml,
} from "../asr-seo";
import {
  OgImageCache,
  resolveSafeFlagCacheFilePath,
  isValidSvgMarkup,
} from "../asr-og";
import { resolvePageMeta } from "../../meta-injector";
import {
  buildCanonicalQueryString,
  buildProductionCsp,
  extractInlineScriptHashes,
  injectStaticCspMeta,
  normalizeCspConnectOrigin,
} from "../server-utils";
import {
  resolveInitialRouteKeys,
  resolveInitialEntityTarget,
} from "../route-preload";
import { computeAllState } from "../asr-data-compute";
import {
  serializeDirectorySnapshot,
  hydrateDirectorySnapshot,
  validateSheetCsvPayload,
  validatePrerenderSnapshot,
} from "../asr-snapshot";
import { useDataStore } from "../../store/useDataStore";
import { useAppStore } from "../../store/useAppStore";
import {
  useSessionQueueStore,
  MAX_SESSION_QUEUE_COURSES,
} from "../../store/useSessionQueueStore";
import {
  DEFAULT_WORLD_CENTER,
  SINGLE_PIN_ZOOM,
  WORLD_REGION_PRESETS,
  COARSE_HOME_ANCHOR_STORAGE_KEY,
  classifyCoordsToWorldRegion,
  classifyTimeZoneToWorldRegion,
  classifyLanguagesToWorldRegion,
  resolveRegionalWorldView,
  saveCoarseHomeAnchor,
  loadCoarseHomeAnchor,
  coordBucketKey,
  buildCoursesGeoJson,
  computeClusterExtent,
  resolveClusterClickCamera,
  formatDistanceKm,
  normalizeHeading,
  shortestAngleDelta,
  getCourseDisplayName,
  matchesCourseDnaFilter,
  buildSessionRouteGeoJson,
} from "../../components/views/map/map-utils";
import {
  SESSION_FILMER_TTL_MS,
  loadLastSubmitter,
  saveLastSubmitter,
} from "../submission-utils";
import { renderRivalryStoryCardBlob } from "../asr-story-card";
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

  it("parses and forwards YouTube and Vimeo timestamps accurately", () => {
    expect(parseMediaTimestampSeconds("90")).toBe(90);
    expect(parseMediaTimestampSeconds("1m30s")).toBe(90);
    expect(parseMediaTimestampSeconds("1h02m05s")).toBe(3725);
    expect(parseMediaTimestampSeconds("0")).toBe(0);
    expect(parseMediaTimestampSeconds("not-a-time")).toBeNull();
    expect(formatMediaTimestamp(90)).toBe("1:30");
    expect(formatMediaTimestamp(3661)).toBe("1:01:01");

    const ytTimed = resolveVideoEmbed("https://youtu.be/abcDEF12345?t=1m30s&end=125");
    expect(ytTimed?.startSeconds).toBe(90);
    expect(ytTimed?.endSeconds).toBe(125);
    expect(ytTimed?.src).toContain("start=90");
    expect(ytTimed?.src).toContain("end=125");

    const ytHash = resolveVideoEmbed("https://www.youtube.com/watch?v=abcDEF12345#t=42s");
    expect(ytHash?.startSeconds).toBe(42);
    expect(ytHash?.src).toContain("start=42");

    const vimeoTimed = resolveVideoEmbed("https://vimeo.com/987654321#t=1m20s");
    expect(vimeoTimed?.startSeconds).toBe(80);
    expect(vimeoTimed?.src).toContain("playsinline=1");
    expect(vimeoTimed?.src).toContain("#t=80s");
  });

  it("resolves YouTube, Google Drive, and normalized Instagram thumbnails and enforces iframe bypass rules [SPEED-060]", () => {
    expect(
      extractYouTubeId("https://i.ytimg.com/vi/abcDEF12345/hqdefault.jpg"),
    ).toBe("abcDEF12345");

    expect(
      extractGoogleDriveFileId(
        "https://drive.google.com/file/d/1DE94QTXyhSfJ5H11_64WHj8MxARv85pG/view?usp=drivesdk",
      ),
    ).toBe("1DE94QTXyhSfJ5H11_64WHj8MxARv85pG");
    expect(
      extractGoogleDriveFileId(
        "https://drive.google.com/open?id=1DE94QTXyhSfJ5H11_64WHj8MxARv85pG",
      ),
    ).toBe("1DE94QTXyhSfJ5H11_64WHj8MxARv85pG");
    expect(
      extractGoogleDriveFileId(
        "https://drive.google.com/drive/folders/1FolderIdXYZ",
      ),
    ).toBeNull();

    const openDriveEmbed = resolveVideoEmbed(
      "https://drive.google.com/open?id=1DE94QTXyhSfJ5H11_64WHj8MxARv85pG",
    );
    expect(openDriveEmbed?.provider).toBe("gdrive-file");
    expect(openDriveEmbed?.src).toBe(
      "https://drive.google.com/file/d/1DE94QTXyhSfJ5H11_64WHj8MxARv85pG/preview",
    );

    expect(
      extractInstagramShortcode("https://www.instagram.com/athlete/reel/DMV4Sr0vgri/"),
    ).toBe("DMV4Sr0vgri");
    expect(isInstagramUrl("https://www.instagram.com/p/DMV4Sr0vgri/")).toBe(true);
    expect(isInstagramUrl("https://drive.google.com/file/d/1DE94QTXyhSfJ5H11_64WHj8MxARv85pG/view")).toBe(false);

    // Thumbnails: YouTube (native 16:9 mqdefault), Google Drive lh3 CDN, and Instagram normalized to /p/<code>/media/
    expect(
      resolveVideoThumbnailUrl("https://youtu.be/abcDEF12345", "lg"),
    ).toBe("https://i.ytimg.com/vi/abcDEF12345/mqdefault.jpg");
    expect(
      resolveVideoThumbnailUrl("https://youtu.be/abcDEF12345", "sm"),
    ).toBe("https://i.ytimg.com/vi/abcDEF12345/mqdefault.jpg");
    expect(
      resolveVideoThumbnailUrl(
        "https://drive.google.com/file/d/1DE94QTXyhSfJ5H11_64WHj8MxARv85pG/view?usp=drivesdk",
        "lg",
      ),
    ).toBe("https://lh3.googleusercontent.com/d/1DE94QTXyhSfJ5H11_64WHj8MxARv85pG=w800");
    expect(
      resolveVideoThumbnailUrl(
        "https://drive.google.com/file/d/1DE94QTXyhSfJ5H11_64WHj8MxARv85pG/view?usp=drivesdk",
        "sm",
      ),
    ).toBe("https://lh3.googleusercontent.com/d/1DE94QTXyhSfJ5H11_64WHj8MxARv85pG=w400");
    expect(
      resolveVideoThumbnailUrl("https://www.instagram.com/reel/DMV4Sr0vgri/", "lg"),
    ).toBe("https://www.instagram.com/p/DMV4Sr0vgri/media/?size=l");
    expect(
      resolveVideoThumbnailUrl("https://www.instagram.com/p/DMV4Sr0vgri/", "sm"),
    ).toBe("https://www.instagram.com/p/DMV4Sr0vgri/media/?size=m");

    // Iframe bypass rules: Instagram always bypassed (X-Frame-Options: DENY); Drive bypassed only when cross-origin framed
    const igSpec = resolveVideoEmbed("https://www.instagram.com/reel/DMV4Sr0vgri/");
    const driveSpec = resolveVideoEmbed(
      "https://drive.google.com/file/d/1DE94QTXyhSfJ5H11_64WHj8MxARv85pG/view",
    );
    const ytSpec = resolveVideoEmbed("https://youtu.be/abcDEF12345");

    expect(shouldBypassVideoIframe(igSpec, false)).toBe(true);
    expect(shouldBypassVideoIframe(igSpec, true)).toBe(true);
    expect(shouldBypassVideoIframe(driveSpec, false)).toBe(false);
    expect(shouldBypassVideoIframe(driveSpec, true)).toBe(true);
    expect(shouldBypassVideoIframe(ytSpec, true)).toBe(false);
  });

  it("preserves Drive resourcekey, handles Instagram /share/ + img_index, Vimeo hashes, TikTok short links & external proof hosts [SPEED-117]", () => {
    const rkUrl =
      "https://drive.google.com/file/d/1yQLGV-GKuJJdTUIR4DAW11PQaAQ2WffU/view?usp=sharing&resourcekey=0-AbCdEf12345";
    expect(extractGoogleDriveResourceKey(rkUrl)).toBe("0-AbCdEf12345");
    expect(resolveVideoEmbed(rkUrl)?.src).toBe(
      "https://drive.google.com/file/d/1yQLGV-GKuJJdTUIR4DAW11PQaAQ2WffU/preview?resourcekey=0-AbCdEf12345",
    );
    expect(resolveVideoThumbnailUrl(rkUrl, "sm")).toBe(
      "https://lh3.googleusercontent.com/d/1yQLGV-GKuJJdTUIR4DAW11PQaAQ2WffU=w400?resourcekey=0-AbCdEf12345",
    );

    const folderRk = resolveVideoEmbed(
      "https://drive.google.com/drive/folders/1FolderIdXYZ?resourcekey=0-FldKey99",
    );
    expect(folderRk?.src).toBe(
      "https://drive.google.com/embeddedfolderview?id=1FolderIdXYZ&resourcekey=0-FldKey99#grid",
    );

    // Instagram /share/ links & ?img_index=N carousel slides
    expect(
      extractInstagramShortcode("https://www.instagram.com/share/reel/BA9xYz123/"),
    ).toBeNull();
    const igShare = resolveVideoEmbed(
      "https://www.instagram.com/share/p/BA9xYz123/?img_index=3",
    );
    expect(igShare?.provider).toBe("instagram");
    expect(igShare?.kind).toBe("external");
    expect(igShare?.carouselSlide).toBe(3);
    expect(shouldBypassVideoIframe(igShare, false)).toBe(true);

    const igCarousel = resolveVideoEmbed(
      "https://www.instagram.com/p/C8x12345AbC/?img_index=2",
    );
    expect(igCarousel?.provider).toBe("instagram");
    expect(igCarousel?.carouselSlide).toBe(2);

    // Vimeo unlisted privacy hash (path segment and query param)
    const vimeoPathHash = resolveVideoEmbed("https://vimeo.com/987654321/a1b2c3d4e5");
    expect(vimeoPathHash?.src).toContain("player.vimeo.com/video/987654321?h=a1b2c3d4e5&");
    const vimeoQueryHash = resolveVideoEmbed("https://vimeo.com/987654321?h=ff00aa11");
    expect(vimeoQueryHash?.src).toContain("player.vimeo.com/video/987654321?h=ff00aa11&");

    // TikTok short links
    const ttShort = resolveVideoEmbed("https://vm.tiktok.com/ZM8xYz123/");
    expect(ttShort?.provider).toBe("tiktok");
    expect(ttShort?.kind).toBe("external");
    expect(shouldBypassVideoIframe(ttShort, false)).toBe(true);

    // Recognized external hosts
    expect(resolveVideoEmbed("https://www.skool.com/apex-parkour/post-123")?.provider).toBe("skool");
    expect(resolveVideoEmbed("https://share.icloud.com/photos/09abcDEF")?.provider).toBe("icloud");
    expect(resolveVideoEmbed("https://docs.google.com/document/d/1abcDEF/edit")?.provider).toBe("gdocs");
    expect(resolveVideoEmbed("https://www.loom.com/share/1234567890abcdef")?.provider).toBe("loom");
    expect(resolveVideoEmbed("https://streamable.com/abc123")?.provider).toBe("streamable");

    // Static CSP frame-src drops unused Instagram origin
    const csp = buildProductionCsp([]);
    expect(csp).not.toContain("frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com https://www.instagram.com");
    expect(csp).toContain("https://drive.google.com");

    // Guardrail: ASRVideoModal uses handleOnly swipe, adaptive Drive probe, exponential YT retries, and MapCoursesView keeps Play button when thumb is null
    const root = process.cwd();
    const videoModalSrc = fs.readFileSync(
      path.join(root, "src", "components", "common", "ASRVideoModal.tsx"),
      "utf-8",
    );
    expect(videoModalSrc).toContain("handleOnly: true");
    expect(videoModalSrc).toContain("YT_HANDSHAKE_RETRY_DELAYS_MS");
    expect(videoModalSrc).toContain("ytStepLockUntilRef");
    expect(videoModalSrc).toContain("detectedDriveLayout");
    expect(videoModalSrc).toContain("detectedVideoLayout");
    expect(videoModalSrc).toContain("asr-video-modal-h");
    expect(videoModalSrc).toContain("PLAYBACK_RATES = [0.25, 0.5, 1]");
    expect(videoModalSrc).not.toContain("buildTimestampedVideoUrl");
    expect(videoModalSrc).not.toContain("handleToggleAspect");
    expect(videoModalSrc).toContain("Drive stuck or private?");
    expect(videoModalSrc).toContain("fullscreen");

    const swipeSrc = fs.readFileSync(
      path.join(root, "src", "hooks", "useSwipeSheet.ts"),
      "utf-8",
    );
    expect(swipeSrc).toContain("video, iframe, audio");

    const mapViewSrc = [
      path.join(root, "src", "components", "views", "MapCoursesView.tsx"),
      path.join(
        root,
        "src",
        "components",
        "views",
        "map",
        "MobilePinPreviewCard.tsx",
      ),
    ]
      .map((p) => fs.readFileSync(p, "utf-8"))
      .join("\n");
    expect(mapViewSrc).not.toContain("{previewVideo && previewThumbUrl && (");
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
    expect(webApp.image).toBe("https://apexspeedrun.com/apexspeedrun.png");
    expect((webApp.publisher as { logo?: string })?.logo).toBe(
      "https://apexspeedrun.com/apexspeedrun.png",
    );

    const course = buildCourseJsonLd("https://apexspeedrun.com", {
      name: "Tivoli",
      slug: "tivoli",
      city: "Denver",
      country: "United States",
      mRecord: 14.234,
      fRecord: 16.8,
      parsedCoords: [39.745, -105.005],
    });
    expect(course["@type"]).toBe("SportsActivityLocation");
    expect((course.geo as { latitude: number }).latitude).toBe(39.745);
    const props = course.additionalProperty as Array<{ name: string; value: string }>;
    expect(props.find((p) => p.name === "Men's Course Record")?.value).toBe("14.23");
    expect(props.find((p) => p.name === "Women's Course Record")?.value).toBe("16.80");
  });
});

describe("Mapbox GeoJSON & clustering math utilities", () => {
  it("groups co-located courses within ~1.1m buckets, keeps adjacent ~5m pins distinct, and populates cluster metadata", () => {
    const sample: CourseData[] = [
      {
        name: "Spot Alpha",
        parsedCoords: [39.745011, -105.005011],
        totalAllTimeRuns: 12,
      },
      {
        name: "Spot Beta",
        parsedCoords: [39.745014, -105.005014],
        totalAllTimeRuns: 45,
      },
      {
        name: "Adjacent 5m Course",
        parsedCoords: [39.74506, -105.00506],
        totalAllTimeRuns: 5,
      },
      {
        name: "Far Course",
        parsedCoords: [40.015, -105.27],
        totalAllTimeRuns: 8,
      },
    ];

    const { geojson, stacksByCoordKey } = buildCoursesGeoJson(sample, {
      clearedSet: new Set(["SPOT ALPHA"]),
      boostMap: { "SPOT BETA": true },
    });
    expect(geojson.features).toHaveLength(3);
    const key = coordBucketKey(39.745011, -105.005011);
    expect(key).toBe("39.74501,-105.00501");
    const stack = stacksByCoordKey.get(key);
    expect(stack?.map((c) => c.name)).toEqual(["Spot Beta", "Spot Alpha"]);

    const stackedFeature = geojson.features.find((f) => f.properties.coordKey === key);
    expect(stackedFeature?.properties.stackCount).toBe(2);
    expect(stackedFeature?.properties.name).toBe("Spot Beta");
    expect(stackedFeature?.properties.spotLabel).toBe("SPOT BETA +1");
    expect(stackedFeature?.properties.totalBucketRuns).toBe(57);
    expect(stackedFeature?.properties.clearedCount).toBe(1);
    expect(stackedFeature?.properties.boostCount).toBe(1);
    expect(DEFAULT_WORLD_CENTER).toEqual([-104.9903, 39.7392]);
    expect(SINGLE_PIN_ZOOM).toBe(17.5);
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

  it("classifies IANA timezones into 8 macro-regions including America/Asia/Pacific splits and legacy aliases", () => {
    expect(classifyTimeZoneToWorldRegion("America/Denver")).toBe("north_america");
    expect(classifyTimeZoneToWorldRegion("America/Mexico_City")).toBe("north_america");
    expect(classifyTimeZoneToWorldRegion("Pacific/Honolulu")).toBe("north_america");
    expect(classifyTimeZoneToWorldRegion("US/Mountain")).toBe("north_america");

    expect(classifyTimeZoneToWorldRegion("America/Sao_Paulo")).toBe("south_america");
    expect(classifyTimeZoneToWorldRegion("America/Argentina/Buenos_Aires")).toBe("south_america");
    expect(classifyTimeZoneToWorldRegion("America/Bogota")).toBe("south_america");
    expect(classifyTimeZoneToWorldRegion("America/Santiago")).toBe("south_america");

    expect(classifyTimeZoneToWorldRegion("Europe/London")).toBe("europe");
    expect(classifyTimeZoneToWorldRegion("Europe/Paris")).toBe("europe");
    expect(classifyTimeZoneToWorldRegion("Atlantic/Reykjavik")).toBe("europe");
    expect(classifyTimeZoneToWorldRegion("GB")).toBe("europe");

    expect(classifyTimeZoneToWorldRegion("Asia/Dubai")).toBe("middle_east");
    expect(classifyTimeZoneToWorldRegion("Asia/Jerusalem")).toBe("middle_east");
    expect(classifyTimeZoneToWorldRegion("Asia/Riyadh")).toBe("middle_east");

    expect(classifyTimeZoneToWorldRegion("Asia/Kolkata")).toBe("south_asia");
    expect(classifyTimeZoneToWorldRegion("Asia/Calcutta")).toBe("south_asia");
    expect(classifyTimeZoneToWorldRegion("Asia/Karachi")).toBe("south_asia");

    expect(classifyTimeZoneToWorldRegion("Asia/Tokyo")).toBe("east_se_asia");
    expect(classifyTimeZoneToWorldRegion("Asia/Singapore")).toBe("east_se_asia");
    expect(classifyTimeZoneToWorldRegion("Asia/Saigon")).toBe("east_se_asia");
    expect(classifyTimeZoneToWorldRegion("Asia/Jakarta")).toBe("east_se_asia");

    expect(classifyTimeZoneToWorldRegion("Australia/Sydney")).toBe("oceania");
    expect(classifyTimeZoneToWorldRegion("Pacific/Auckland")).toBe("oceania");
    expect(classifyTimeZoneToWorldRegion("NZ")).toBe("oceania");

    expect(classifyTimeZoneToWorldRegion("Africa/Johannesburg")).toBe("africa");
    expect(classifyTimeZoneToWorldRegion("Africa/Cairo")).toBe("africa");

    // Privacy-spoofed UTC zones return null so language/default fallbacks can run
    expect(classifyTimeZoneToWorldRegion("UTC")).toBeNull();
    expect(classifyTimeZoneToWorldRegion("Etc/UTC")).toBeNull();
    expect(classifyTimeZoneToWorldRegion("Etc/GMT")).toBeNull();
  });

  it("classifies GPS coordinates and language fallbacks and resolves subtle per-region globe zooms", () => {
    expect(classifyCoordsToWorldRegion([39.7392, -104.9903])).toBe("north_america");
    expect(classifyCoordsToWorldRegion([-23.55, -46.63])).toBe("south_america");
    expect(classifyCoordsToWorldRegion([51.51, -0.13])).toBe("europe");
    expect(classifyCoordsToWorldRegion([25.2, 55.27])).toBe("middle_east");
    expect(classifyCoordsToWorldRegion([19.08, 72.88])).toBe("south_asia");
    expect(classifyCoordsToWorldRegion([-8.4, 115.2])).toBe("east_se_asia"); // Bali stays in SE Asia
    expect(classifyCoordsToWorldRegion([35.68, 139.65])).toBe("east_se_asia");
    expect(classifyCoordsToWorldRegion([-33.87, 151.21])).toBe("oceania");
    expect(classifyCoordsToWorldRegion([-36.85, 174.76])).toBe("oceania");
    expect(classifyCoordsToWorldRegion([-26.2, 28.05])).toBe("africa");

    expect(classifyLanguagesToWorldRegion(["en-GB"])).toBe("europe");
    expect(classifyLanguagesToWorldRegion(["zh-Hant-TW"])).toBe("east_se_asia");
    expect(classifyLanguagesToWorldRegion(["es-419"])).toBe("south_america");
    expect(classifyLanguagesToWorldRegion(["en"])).toBeNull();

    // GPS overrides timezone; UTC falls through to languages; unknown falls back to North America
    const gpsOverride = resolveRegionalWorldView({
      isMobile: false,
      userLocation: [-33.87, 151.21],
      timeZone: "America/Denver",
      languages: ["en-US"],
    });
    expect(gpsOverride.regionId).toBe("oceania");
    expect(gpsOverride.center).toEqual(WORLD_REGION_PRESETS.oceania.center);

    const utcFallbackToLocale = resolveRegionalWorldView({
      isMobile: true,
      userLocation: null,
      timeZone: "UTC",
      languages: ["ja-JP"],
    });
    expect(utcFallbackToLocale.regionId).toBe("east_se_asia");
    expect(utcFallbackToLocale.zoom).toBe(WORLD_REGION_PRESETS.east_se_asia.zoomMobile);

    const unknownFallback = resolveRegionalWorldView({
      isMobile: false,
      userLocation: null,
      timeZone: "Etc/UTC",
      languages: ["en"],
    });
    expect(unknownFallback.regionId).toBe("north_america");
    expect(unknownFallback.center).toEqual(DEFAULT_WORLD_CENTER);

    // Verify all regional zooms stay tightly clustered around 2.2 desktop / 1.8 mobile
    for (const preset of Object.values(WORLD_REGION_PRESETS)) {
      expect(preset.zoomDesktop).toBeGreaterThanOrEqual(2.1);
      expect(preset.zoomDesktop).toBeLessThanOrEqual(2.5);
      expect(preset.zoomMobile).toBeGreaterThanOrEqual(1.7);
      expect(preset.zoomMobile).toBeLessThanOrEqual(2.1);
      expect(preset.zoomDesktop - preset.zoomMobile).toBeCloseTo(0.4, 5);
    }
  });

  it("persists coarse ~5km home anchors, syncs division on pin, and retains gear + 12h session filmer", () => {
    const store = new Map<string, string>();
    const prevWindow = globalThis.window;
    const prevStorage = globalThis.localStorage;
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };
    Object.defineProperty(globalThis, "window", {
      value: { localStorage: mockStorage },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "localStorage", {
      value: mockStorage,
      configurable: true,
      writable: true,
    });

    try {
      // 1. Coarse home anchor rounds to 0.05 deg and expires after 30 days
      saveCoarseHomeAnchor([39.7392, -104.9903]);
      expect(store.has(COARSE_HOME_ANCHOR_STORAGE_KEY)).toBe(true);
      const anchor = loadCoarseHomeAnchor(Date.now());
      expect(anchor).toEqual([39.75, -105]);
      const expired = loadCoarseHomeAnchor(Date.now() + 31 * 24 * 60 * 60 * 1000);
      expect(expired).toBeNull();

      // 2. Pinning a female athlete automatically syncs global division to F
      useAppStore.getState().setGen("M");
      useAppStore.getState().setPinnedPlayerKey("alexathlete", "F");
      expect(useAppStore.getState().pinnedPlayerKey).toBe("alexathlete");
      expect(useAppStore.getState().gen).toBe("F");
      useAppStore.getState().setPinnedPlayerKey(null);
      expect(useAppStore.getState().gen).toBe("F"); // unpin preserves division

      // 3. Session-smart submit memory persists shoes/camera and expires filmer after 12h
      const t0 = Date.now();
      saveLastSubmitter({
        playerName: "Alex Athlete",
        division: "F",
        shoes: "Ollo Alpha",
        camera: "iPhone 16 Pro",
        filmer: "Sam Filmer",
        filmerSavedAt: t0,
      });
      // Subsequent course submit without shoes/camera preserves existing gear
      saveLastSubmitter({
        playerName: "Alex Athlete",
        division: "F",
      });
      const fresh = loadLastSubmitter(t0 + 2 * 60 * 60 * 1000);
      expect(fresh?.shoes).toBe("Ollo Alpha");
      expect(fresh?.camera).toBe("iPhone 16 Pro");
      expect(fresh?.filmer).toBe("Sam Filmer");

      const nextDay = loadLastSubmitter(t0 + SESSION_FILMER_TTL_MS + 60_000);
      expect(nextDay?.shoes).toBe("Ollo Alpha");
      expect(nextDay?.camera).toBe("iPhone 16 Pro");
      expect(nextDay?.filmer).toBeUndefined();
    } finally {
      Object.defineProperty(globalThis, "window", {
        value: prevWindow,
        configurable: true,
        writable: true,
      });
      Object.defineProperty(globalThis, "localStorage", {
        value: prevStorage,
        configurable: true,
        writable: true,
      });
    }
  });
});

describe("Robots, sitemap, real 404/noindex meta & OG byte-bounded cache", () => {
  it("generates robots.txt disallowing /api/ and pointing to sitemap.xml", () => {
    const robots = buildRobotsTxt("https://apexspeedrun.com/");
    expect(robots).toContain("User-agent: *");
    expect(robots).toContain("Disallow: /api/");
    expect(robots).toContain("Sitemap: https://apexspeedrun.com/sitemap.xml");
  });

  it("generates deduplicated, XML-escaped sitemap.xml", () => {
    const xml = buildSitemapXml(
      [
        "https://apexspeedrun.com/",
        "https://apexspeedrun.com/",
        "https://apexspeedrun.com/courses/tivoli?a=1&b=2",
      ],
      "2026-11-29",
    );
    expect(xml.match(/<url>/g)?.length).toBe(2);
    expect(xml).toContain("&amp;b=2");
    expect(xml).toContain("<lastmod>2026-11-29</lastmod>");
  });

  it("injects noindex robots meta when noIndex is true", () => {
    const shell = `<!doctype html><html><head><title>Old</title></head><body></body></html>`;
    const out = injectMetaTags(shell, {
      title: "PAGE NOT FOUND — APEX SPEED RUN",
      description: "Not found",
      canonicalUrl: "https://apexspeedrun.com/nope",
      ogImageUrl: "https://apexspeedrun.com/apexspeedrun.png",
      noIndex: true,
    });
    expect(out).toContain(`<meta name="robots" content="noindex, nofollow">`);
  });

  it("flags unknown routes and missing entity slugs as notFound in resolvePageMeta", () => {
    const minimalState = {
      data: [{ name: "Joey Adrian", pKey: "joeyadrian", gender: "M", rating: 99.1 }],
      season26Data: [],
      masterCourseList: [{ name: "TIVOLI", city: "Denver", country: "United States" }],
      cMet: { TIVOLI: { name: "TIVOLI", city: "Denver", country: "United States" } },
      settersWithImpact: [{ name: "Joey Adrian", sets: 3, impact: 40 }],
      setterMet: { joeyadrian: { name: "Joey Adrian", sets: 3, impact: 40 } },
      teamList_teams_AT: [],
      teamList_gyms_AT: [],
    } as unknown as Parameters<typeof resolvePageMeta>[0];

    const unknownRoute = resolvePageMeta(minimalState, "/does-not-exist", new URLSearchParams());
    expect(unknownRoute.notFound).toBe(true);

    const missingPlayer = resolvePageMeta(minimalState, "/players/not-a-real-athlete", new URLSearchParams());
    expect(missingPlayer.notFound).toBe(true);

    const missingCourse = resolvePageMeta(minimalState, "/courses/not-a-real-course", new URLSearchParams());
    expect(missingCourse.notFound).toBe(true);

    const validPlayer = resolvePageMeta(minimalState, "/players/joey-adrian", new URLSearchParams());
    expect(validPlayer.notFound).toBe(false);
    expect(validPlayer.title).toContain("JOEY ADRIAN");

    const validCourse = resolvePageMeta(minimalState, "/courses/tivoli", new URLSearchParams());
    expect(validCourse.notFound).toBe(false);
    expect(validCourse.title).toContain("TIVOLI");

    const validRegion = resolvePageMeta(minimalState, "/regions/denver", new URLSearchParams());
    expect(validRegion.notFound).toBe(false);

    const labMeta = resolvePageMeta(minimalState, "/lab", new URLSearchParams());
    expect(labMeta.title).toBe("ASR VIDEO LAB — APEX SPEED RUN");
    expect(labMeta.notFound).toBe(false);
    expect(labMeta.noIndex).toBeFalsy();
    expect(labMeta.jsonLd).toBeTruthy();

    const studioMeta = resolvePageMeta(minimalState, "/studio", new URLSearchParams());
    expect(studioMeta.title).toBe("ASR VIDEO LAB — APEX SPEED RUN");
    expect(studioMeta.notFound).toBe(false);
    expect(studioMeta.noIndex).toBe(true);

    const legacyAnnotatorMeta = resolvePageMeta(minimalState, "/admin/annotator", new URLSearchParams());
    expect(legacyAnnotatorMeta.title).toBe("ASR VIDEO LAB — APEX SPEED RUN");
    expect(legacyAnnotatorMeta.notFound).toBe(false);
    expect(legacyAnnotatorMeta.noIndex).toBe(true);
  });

  it("enforces byte-bounded LRU eviction on OgImageCache", () => {
    const cache = new OgImageCache(10, 100);
    cache.set("a", "1", Buffer.alloc(60, 1));
    cache.set("b", "2", Buffer.alloc(60, 2));
    expect(cache.get("a", "1")).toBeNull();
    expect(cache.get("b", "2")).not.toBeNull();
    expect(cache.stats().bytes).toBe(60);
    expect(cache.stats().entries).toBe(1);
  });

  it("keeps public/assets/aistudio free of committed temporary images", () => {
    const dir = path.resolve(process.cwd(), "public", "assets", "aistudio");
    if (!fs.existsSync(dir)) {
      expect(true).toBe(true);
      return;
    }
    const strayFiles = fs
      .readdirSync(dir)
      .filter((name) => !name.startsWith("."));
    expect(strayFiles).toEqual([]);
  });

  it("maps entity types to canonical APW and Skill Run cross-app deep-link paths", () => {
    expect(buildApwEntityPath("player", "joey-adrian")).toBe("/players/joey-adrian");
    expect(buildApwEntityPath("player", "/joey-adrian/")).toBe("/players/joey-adrian");
    expect(buildApwEntityPath("setter", "ben-melick")).toBe("/setters/ben-melick");
    expect(
      buildApwEntityPath("course", "tivoli", {
        name: "Tivoli",
        city: "Denver",
        country: "United States",
      }),
    ).toBe("/map?track=speed&q=Tivoli");
    expect(
      buildApwEntityPath("region", "denver", {
        country: "United States",
        city: "Denver",
      }),
    ).toBe("/map?country=United+States&city=Denver");
    expect(buildApwEntityPath("team", "apex-denver", { name: "Apex Denver" })).toBeUndefined();
    expect(buildApwEntityPath("gym", "apex-denver", { name: "Apex Denver" })).toBeUndefined();
    expect(buildApwEntityPath(null, null)).toBeUndefined();

    expect(buildSkillRunEntityPath("player", "joey-adrian")).toBe("/players/joey-adrian");
    expect(buildSkillRunEntityPath("setter", "ben-melick")).toBe("/setters/ben-melick");
    expect(buildSkillRunEntityPath("course", "tivoli")).toBeUndefined();
    expect(
      buildSkillRunEntityPath("region", "denver", {
        country: "United States",
        city: "Denver",
      }),
    ).toBe("/challenges?country=United+States&city=Denver");
    expect(buildSkillRunEntityPath("team", "apex-denver")).toBeUndefined();
    expect(buildSkillRunEntityPath("gym", "apex-denver")).toBeUndefined();
    expect(buildSkillRunEntityPath(null, "joey-adrian")).toBeUndefined();
  });

  it("confines Twemoji OG flag cache paths and validates SVG markup", () => {
    const cacheDir = path.resolve(process.cwd(), ".cache", "og-flags");
    const validPath = resolveSafeFlagCacheFilePath(cacheDir, "1f1fa-1f1f8.svg");
    expect(validPath).toBe(path.join(cacheDir, "1f1fa-1f1f8.svg"));

    expect(resolveSafeFlagCacheFilePath(cacheDir, "../evil.svg")).toBeNull();
    expect(resolveSafeFlagCacheFilePath(cacheDir, "1f1fa.png")).toBeNull();
    expect(resolveSafeFlagCacheFilePath(cacheDir, "UPPER.svg")).toBeNull();
    expect(resolveSafeFlagCacheFilePath(cacheDir, "")).toBeNull();

    expect(isValidSvgMarkup(`<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>`)).toBe(true);
    expect(isValidSvgMarkup(`<?xml version="1.0"?><svg viewBox="0 0 36 36"></svg>`)).toBe(true);
    expect(isValidSvgMarkup(`<!doctype html><html><body>502 Bad Gateway</body></html>`)).toBe(false);
    expect(isValidSvgMarkup("")).toBe(false);
  });

  it("resolves /gyms/:slug, cross-category fallbacks, and malformed URI segments safely", () => {
    const teamsAggregated = {
      gyms: {
        allTime: [{ name: "Apex Denver", pts: 120.5, playersCount: 8, runsCount: 40 }],
      },
      teams: {
        allTime: [{ name: "Storror", pts: 210.0, playersCount: 7, runsCount: 65 }],
      },
    } as unknown as Parameters<typeof getInspectorDataForPath>[5];

    const gymMatch = getInspectorDataForPath("/gyms/apex-denver", {}, [], [], {}, teamsAggregated);
    expect(gymMatch?.type).toBe("gym");
    expect(gymMatch?.isNotFound).toBe(false);
    expect((gymMatch?.data as { name?: string }).name).toBe("Apex Denver");

    const teamFallback = getInspectorDataForPath("/teams/apex-denver", {}, [], [], {}, teamsAggregated);
    expect(teamFallback?.type).toBe("gym");
    expect(teamFallback?.isNotFound).toBe(false);

    const gymFallback = getInspectorDataForPath("/gyms/storror", {}, [], [], {}, teamsAggregated);
    expect(gymFallback?.type).toBe("team");
    expect(gymFallback?.isNotFound).toBe(false);

    const missingGym = getInspectorDataForPath("/gyms/does-not-exist", {}, [], [], {}, teamsAggregated);
    expect(missingGym?.type).toBe("gym");
    expect(missingGym?.isNotFound).toBe(true);

    const malformed = getInspectorDataForPath("/players/%E0%A4%A", {}, [], [], {}, teamsAggregated);
    expect(malformed?.type).toBe("player");
    expect(malformed?.isNotFound).toBe(true);

    // cMet fallback + diacritic slug match
    const cMetFallback = getInspectorDataForPath(
      "/courses/wroclaw-plaza",
      {},
      [],
      [],
      {},
      teamsAggregated,
      { "WROCŁAW PLAZA": { name: "WROCŁAW PLAZA", city: "Wrocław", country: "Poland" } },
    );
    expect(cMetFallback?.type).toBe("course");
    expect(cMetFallback?.isNotFound).toBe(false);
    expect((cMetFallback?.data as { name?: string }).name).toBe("WROCŁAW PLAZA");
  });

  it("ranks search matches by exact > prefix > word-boundary > substring > secondary", () => {
    expect(rankSearchMatch("tivoli", "Tivoli")).toBe(4);
    expect(rankSearchMatch("tiv", "Tivoli")).toBe(3);
    expect(rankSearchMatch("works", "Iron Works")).toBe(2);
    expect(rankSearchMatch("vol", "Tivoli")).toBe(1);
    expect(rankSearchMatch("denver", "Tivoli", "Denver, USA")).toBe(0);
    expect(rankSearchMatch("", "Tivoli")).toBe(0);
  });

  it("normalizes GA4 pageview paths without double slashes", () => {
    const gtagMock = vi.fn();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = { gtag: gtagMock };
    try {
      trackPageview("/courses/tivoli/");
      trackPageview("#//rankings///");
      trackPageview("/");
      expect(gtagMock).toHaveBeenNthCalledWith(1, "event", "page_view", {
        page_path: "/courses/tivoli",
        page_title: "ASR - COURSES/TIVOLI",
      });
      expect(gtagMock).toHaveBeenNthCalledWith(2, "event", "page_view", {
        page_path: "/rankings",
        page_title: "ASR - RANKINGS",
      });
      expect(gtagMock).toHaveBeenNthCalledWith(3, "event", "page_view", {
        page_path: "/",
        page_title: "ASR - HOME",
      });
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });

  it("matches canonical country aliases and unified OG stat labels in resolvePageMeta", () => {
    const state = {
      data: [{ name: "Joey Adrian", pKey: "joeyadrian", gender: "M", rating: 99.1, countryName: "USA" }],
      season26Data: [],
      playerLB_AT: { M: { joeyadrian: { rank: 2 } }, F: {} },
      masterCourseList: [{ name: "TIVOLI", city: "Denver", country: "USA", flag: "🇺🇸" }],
      cMet: { TIVOLI: { name: "TIVOLI", city: "Denver", country: "USA", flag: "🇺🇸" } },
      lbAT: { M: { TIVOLI: { joeyadrian: 14.23 } }, F: { TIVOLI: { alice: 16.5 } } },
      settersWithImpact: [],
      setterMet: {},
      teamList_teams_AT: [],
      teamList_gyms_AT: [],
    } as unknown as Parameters<typeof resolvePageMeta>[0];

    const playerMeta = resolvePageMeta(state, "/players/joey-adrian", new URLSearchParams());
    expect(playerMeta.ogStats?.[1]).toEqual({ value: "#2", label: "RANK" });

    const courseMeta = resolvePageMeta(state, "/courses/tivoli", new URLSearchParams());
    expect(courseMeta.ogStats).toEqual([
      { value: "14.23", label: "MEN'S CR" },
      { value: "16.50", label: "WOMEN'S CR" },
    ]);

    for (const validRoute of ["/stats", "/submit", "/map", "/map/tivoli"]) {
      const routeMeta = resolvePageMeta(state, validRoute, new URLSearchParams());
      expect(routeMeta.notFound).toBeFalsy();
      expect(routeMeta.noIndex).toBeFalsy();
    }

    const canonicalRegion = resolvePageMeta(state, "/regions/united-states", new URLSearchParams());
    expect(canonicalRegion.notFound).toBe(false);
    expect(canonicalRegion.title).toBe("USA — APEX SPEED RUN");

    const aliasRegion = resolvePageMeta(state, "/regions/usa", new URLSearchParams());
    expect(aliasRegion.notFound).toBe(false);
    expect(aliasRegion.title).toBe("USA — APEX SPEED RUN");
  });

  it("resolves metadata-only atMet players and diacritic regions in resolvePageMeta", () => {
    const state = {
      data: [],
      season26Data: [],
      atMet: {
        sorenolsen: {
          name: "Søren Olsen",
          pKey: "sorenolsen",
          countryName: "Denmark",
          region: "🇩🇰",
          runs: 0,
        },
      },
      playerLB_AT: { M: {}, F: {} },
      masterCourseList: [{ name: "RYNEK", city: "Wrocław", country: "Poland", flag: "🇵🇱" }],
      cMet: { RYNEK: { name: "RYNEK", city: "Wrocław", country: "Poland", flag: "🇵🇱" } },
      lbAT: { M: {}, F: {} },
      settersWithImpact: [],
      setterMet: {},
      teamList_teams_AT: [],
      teamList_gyms_AT: [],
    } as unknown as Parameters<typeof resolvePageMeta>[0];

    const metaOnlyPlayer = resolvePageMeta(state, "/players/soren-olsen", new URLSearchParams());
    expect(metaOnlyPlayer.notFound).toBe(false);
    expect(metaOnlyPlayer.title).toContain("SØREN OLSEN");

    const accentedRegion = resolvePageMeta(state, "/regions/wroclaw", new URLSearchParams());
    expect(accentedRegion.notFound).toBe(false);
    expect(accentedRegion.title).toContain("WROCŁAW");
  });

  it("ships matching WebP hero posters for every hero clip", () => {
    const clips = ["ben-tivoli", "joey-harbourfront1", "leon-iron-works", "olof-c4c", "taylor-navfac"];
    for (const clip of clips) {
      const posterPath = path.resolve(process.cwd(), "public", "posters", `${clip}.webp`);
      expect(fs.existsSync(posterPath)).toBe(true);
    }
  });

  it("strips tracking query parameters from canonical SEO URLs while preserving valid eventType", () => {
    const noisy = new URLSearchParams(
      "utm_source=ig&fbclid=abc123&theme=dark&cb=999&eventType=2026",
    );
    expect(buildCanonicalQueryString(noisy)).toBe("eventType=2026");

    const openParams = new URLSearchParams("eventType=OPEN&utm_medium=social");
    expect(buildCanonicalQueryString(openParams)).toBe("");

    const invalidOnly = new URLSearchParams("eventType=bogus&utm_campaign=spring");
    expect(buildCanonicalQueryString(invalidOnly)).toBe("");
  });

  it("builds a scoped production CSP without wildcard https: connect-src or iframe-breaking frame-ancestors", () => {
    const csp = buildProductionCsp(["'sha256-testHash='"]);
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("'sha256-testHash='");
    expect(csp).toContain("https://api.mapbox.com");
    expect(csp).toContain("https://www.google-analytics.com");
    expect(csp).toContain("https://raw.githubusercontent.com");
    expect(csp).not.toMatch(/connect-src[^;]*\shttps:(?:;|$)/);
    expect(csp).not.toContain("frame-ancestors");
  });

  it("defines --safe-bottom in src/index.css so Mapbox mobile bottom-left calc() never fails", () => {
    const css = fs.readFileSync(
      path.resolve(process.cwd(), "src", "index.css"),
      "utf-8",
    );
    const mapboxCss = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "src",
        "components",
        "views",
        "map",
        "map-mapbox.css",
      ),
      "utf-8",
    );
    expect(css).toContain("--safe-bottom: env(safe-area-inset-bottom, 0px)");
    expect(mapboxCss).toContain(
      "bottom: var(--asr-mapbox-bottom-offset, calc(5rem + var(--safe-bottom)))",
    );
  });

  it("folds extended Special-Latin characters and preserves #hash fragments in sister-app URLs", () => {
    expect(foldSpecialLatin("İstanbul Işıklı Ħamrun Ŧor Ŀleida Þór Ðorđe GROẞ")).toBe(
      "istanbul Işikli hamrun tor lleida thór dorde GROss",
    );

    expect(
      buildSisterAppUrl("https://apexparkourworld.com/", {
        path: "/players/joey-adrian#stats",
        theme: "dark",
      }),
    ).toBe("https://apexparkourworld.com/players/joey-adrian?theme=dark#stats");

    expect(
      buildSisterAppUrl("https://apexparkourworld.com", {
        path: "/map?track=speed&q=Tivoli#spot",
        theme: "light",
      }),
    ).toBe("https://apexparkourworld.com/map?track=speed&q=Tivoli&theme=light#spot");
  });
});

describe("Cross-App Parity & Performance Wave [SPEED-037]", () => {
  it("enforces single-lockfile npm discipline with self-hosted WOFF2 fonts and branded PWA PNGs", () => {
    const root = process.cwd();
    expect(fs.existsSync(path.join(root, "bun.lock"))).toBe(false);
    expect(fs.existsSync(path.join(root, "package-lock.json"))).toBe(true);

    const expectedFonts = [
      "inter-latin-wght-normal.woff2",
      "inter-latin-ext-wght-normal.woff2",
      "space-grotesk-latin-wght-normal.woff2",
      "space-grotesk-latin-ext-wght-normal.woff2",
      "jetbrains-mono-latin-wght-normal.woff2",
      "jetbrains-mono-latin-ext-wght-normal.woff2",
    ];
    for (const fontFile of expectedFonts) {
      const fullPath = path.join(root, "public", "fonts", fontFile);
      expect(fs.existsSync(fullPath)).toBe(true);
      expect(fs.statSync(fullPath).size).toBeGreaterThan(1000);
    }

    const expectedPngIcons: Array<[string, number]> = [
      ["apexspeedrun.png", 512],
      ["pwa-192x192.png", 192],
      ["pwa-512x512.png", 512],
      ["pwa-maskable-512x512.png", 512],
      ["apple-touch-icon.png", 180],
      ["favicon-32x32.png", 32],
      ["favicon-16x16.png", 16],
    ];
    for (const [iconFile, dim] of expectedPngIcons) {
      const fullPath = path.join(root, "public", iconFile);
      expect(fs.existsSync(fullPath)).toBe(true);
      const buf = fs.readFileSync(fullPath);
      expect(buf.length).toBeGreaterThan(200);
      expect(buf.readUInt32BE(16)).toBe(dim);
      expect(buf.readUInt32BE(20)).toBe(dim);
      // Enforce 8-bit RGBA color (colorType === 6), never 8-bit grayscale (0)
      expect(buf[24]).toBe(8);
      expect(buf[25]).toBe(6);
    }

    const icoPath = path.join(root, "public", "favicon.ico");
    expect(fs.existsSync(icoPath)).toBe(true);
    const icoBuf = fs.readFileSync(icoPath);
    expect(icoBuf.readUInt16LE(0)).toBe(0);
    expect(icoBuf.readUInt16LE(2)).toBe(1);
    expect(icoBuf.readUInt16LE(4)).toBe(2);

    const csp = buildProductionCsp([]);
    expect(csp).not.toContain("fonts.googleapis.com");
    expect(csp).not.toContain("fonts.gstatic.com");
    expect(csp).toContain("https://www.tiktok.com");
  });

  it("extracts executable inline script hashes and injects iframe-safe static CSP meta tags", () => {
    const sampleHtml = [
      "<!doctype html><html><head><meta charset=\"UTF-8\" />",
      "<script>window.__BOOT__ = 1;</script>",
      "<script src=\"/assets/index.js\" type=\"module\"></script>",
      "<script type=\"application/ld+json\">{\"@context\":\"https://schema.org\"}</script>",
      "</head><body></body></html>",
    ].join("");

    const hashes = extractInlineScriptHashes(sampleHtml);
    expect(hashes).toHaveLength(1);
    expect(hashes[0]).toMatch(/^'sha256-[A-Za-z0-9+/=]+'$/);

    const injected = injectStaticCspMeta(sampleHtml);
    expect(injected).toContain("<meta http-equiv=\"Content-Security-Policy\"");
    expect(injected).toContain(escapeHtml(hashes[0]));
    expect(injected).not.toContain("frame-ancestors");

    // Re-injecting replaces existing CSP meta cleanly without duplicating tags
    const reinjected = injectStaticCspMeta(injected);
    expect(reinjected.match(/http-equiv="Content-Security-Policy"/g)?.length).toBe(1);
  });

  it("creates AbortSignal timeouts and captures/forwards inbound UTMs only to Apex/Skool hosts", () => {
    const signal = createTimeoutSignal(5000);
    expect(signal.aborted).toBe(false);

    const store = new Map<string, string>();
    const prevSession = (globalThis as { sessionStorage?: unknown }).sessionStorage;
    (globalThis as { sessionStorage?: unknown }).sessionStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };

    try {
      const captured = captureInboundUtms(
        "?utm_source=instagram&utm_medium=story&utm_campaign=spring26&fbclid=ignored",
      );
      expect(captured).toEqual({
        utm_source: "instagram",
        utm_medium: "story",
        utm_campaign: "spring26",
      });
      expect(store.has(INBOUND_UTM_STORAGE_KEY)).toBe(true);

      const skoolOut = forwardStoredUtms("https://www.skool.com/apexmovement/about?ref=abc");
      expect(skoolOut).toContain("ref=abc");
      expect(skoolOut).toContain("utm_source=instagram");
      expect(skoolOut).toContain("utm_campaign=spring26");

      // Explicit params on outbound URL are never overwritten
      const explicitPreserved = forwardStoredUtms(
        "https://apexmovement.co/coach?utm_source=apexspeedrun",
      );
      expect(explicitPreserved).toContain("utm_source=apexspeedrun");
      expect(explicitPreserved).toContain("utm_medium=story");

      // External non-Apex domains are untouched
      const externalUrl = "https://www.youtube.com/watch?v=abcDEF12345";
      expect(forwardStoredUtms(externalUrl)).toBe(externalUrl);
    } finally {
      if (prevSession === undefined) {
        delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
      } else {
        (globalThis as { sessionStorage?: unknown }).sessionStorage = prevSession;
      }
    }
  });

  it("resolves /setters top-level route metadata and manages 12-course Session Queue state", () => {
    const state = {
      data: [],
      season26Data: [],
      masterCourseList: [],
      cMet: {},
      settersWithImpact: [
        { name: "Ben Melick", sets: 12, impact: 240 },
        { name: "Joey Adrian", sets: 8, impact: 180 },
      ],
      setterMet: {},
      teamList_teams_AT: [],
      teamList_gyms_AT: [],
    } as unknown as Parameters<typeof resolvePageMeta>[0];

    const settersMeta = resolvePageMeta(state, "/setters", new URLSearchParams());
    expect(settersMeta.notFound).toBe(false);
    expect(settersMeta.title).toContain("SETTERS");

    useSessionQueueStore.getState().clearQueue();
    expect(useSessionQueueStore.getState().queuedCourses).toEqual([]);

    expect(useSessionQueueStore.getState().toggleCourse("Tivoli")).toBe(true);
    expect(useSessionQueueStore.getState().toggleCourse("Iron Works")).toBe(true);
    expect(useSessionQueueStore.getState().queuedCourses).toEqual(["TIVOLI", "IRON WORKS"]);

    useSessionQueueStore.getState().moveCourse(1, -1);
    expect(useSessionQueueStore.getState().queuedCourses).toEqual(["IRON WORKS", "TIVOLI"]);

    // Toggle off removes cleanly
    expect(useSessionQueueStore.getState().toggleCourse("tivoli")).toBe(false);
    expect(useSessionQueueStore.getState().queuedCourses).toEqual(["IRON WORKS"]);

    // Enforce non-destructive 12-course cap (never silently evict Stop #1)
    useSessionQueueStore.getState().clearQueue();
    for (let i = 1; i <= MAX_SESSION_QUEUE_COURSES; i++) {
      expect(useSessionQueueStore.getState().toggleCourse(`Course ${i}`)).toBe(true);
    }
    expect(useSessionQueueStore.getState().toggleCourse("Course 13")).toBe(false);
    expect(useSessionQueueStore.getState().lastCapRejectedAt).toBeGreaterThan(0);
    const capped = useSessionQueueStore.getState().queuedCourses;
    expect(capped).toHaveLength(MAX_SESSION_QUEUE_COURSES);
    expect(capped[0]).toBe("COURSE 1");
    expect(capped[MAX_SESSION_QUEUE_COURSES - 1]).toBe(`COURSE ${MAX_SESSION_QUEUE_COURSES}`);

    useSessionQueueStore.getState().removeCourse("course 1");
    expect(useSessionQueueStore.getState().queuedCourses).not.toContain("COURSE 1");
    expect(useSessionQueueStore.getState().toggleCourse("Course 13")).toBe(true);
    expect(useSessionQueueStore.getState().queuedCourses).toContain("COURSE 13");
    useSessionQueueStore.getState().clearQueue();
  });

  it("allowlists validated VITE_API_ORIGIN in CSP connect-src, emits multi-nationality JSON-LD, and preloads deep-link inspector chunks [SPEED-038]", () => {
    expect(normalizeCspConnectOrigin("https://api.apexspeedrun.com/v1/snapshot")).toBe(
      "https://api.apexspeedrun.com",
    );
    expect(normalizeCspConnectOrigin("http://localhost:8787/api")).toBe(
      "http://localhost:8787",
    );
    // Rejects insecure non-localhost HTTP origins
    expect(normalizeCspConnectOrigin("http://insecure.example.com")).toBeNull();

    const htmlWithApi = injectStaticCspMeta(
      "<!doctype html><html><head><meta charset=\"UTF-8\" /></head><body></body></html>",
      { apiOrigin: "https://api.apexspeedrun.com/api" },
    );
    expect(htmlWithApi).toContain("https://api.apexspeedrun.com");

    const dualJsonLd = buildPersonJsonLd("https://apexspeedrun.com", {
      name: "Dual Athlete",
      slug: "dual-athlete",
      role: "player",
      countryName: "Tunisia, France",
      description: "Verified speed parkour athlete",
    }) as { nationality?: unknown };
    expect(dualJsonLd.nationality).toEqual([
      { "@type": "Country", name: "Tunisia" },
      { "@type": "Country", name: "France" },
    ]);

    expect(resolveInitialRouteKeys("/courses/tivoli")).toEqual([
      "courses",
      "inspector",
    ]);
    expect(resolveInitialRouteKeys("/players/ben-melick")).toEqual([
      "rankings",
      "inspector",
    ]);
    expect(resolveInitialRouteKeys("/setters/ryan-ford")).toEqual([
      "rankings",
      "inspector",
    ]);
    expect(resolveInitialRouteKeys("/rankings")).toEqual(["rankings"]);
  });

  it("defines calibrated flame-gradient orange @theme tokens and course pin colors while preserving GPS puck distinction [SPEED-039/052]", () => {
    const css = fs.readFileSync(
      path.join(process.cwd(), "src", "index.css"),
      "utf-8",
    );
    expect(css).toContain("--color-orange-400: #f99b52");
    expect(css).toContain("--color-orange-500: #f4792f");
    expect(css).toContain("--color-orange-600: #d65317");
    // OS GPS location puck stays distinct blue
    expect(css).toContain("#4285f4");

    const { geojson } = buildCoursesGeoJson([
      { name: "Tier Low", parsedCoords: [39.741, -105.001], totalAllTimeRuns: 5 },
      { name: "Tier Core", parsedCoords: [39.745, -105.006], totalAllTimeRuns: 20 },
      { name: "Tier Deep", parsedCoords: [39.751, -105.012], totalAllTimeRuns: 60 },
    ]);
    expect(geojson.features).toHaveLength(3);
    expect(geojson.features[0]?.properties?.pinColor).toBe("#f99b52");
    expect(geojson.features[1]?.properties?.pinColor).toBe("#f4792f");
    expect(geojson.features[2]?.properties?.pinColor).toBe("#d65317");
  });

  it("enables YouTube JS postMessage API, filters courses by DNA/Bounty, builds Session Queue route polylines, and modularizes Rules Studio [SPEED-040]", () => {
    const yt = resolveVideoEmbed("https://www.youtube.com/watch?v=abcDEF12345");
    expect(yt?.src).toContain("enablejsapi=1");

    const bountySprint: CourseData = {
      name: "TIVOLI SPRINT",
      difficulty: "55",
      length: "24 m",
      demoVideo: "https://youtu.be/abcDEF12345",
      bountyAmount: "$250",
      parsedCoords: [39.745, -105.005],
    };
    const marathonUnsponsored: CourseData = {
      name: "RED ROCKS TRAVERSE",
      difficulty: "88",
      length: "92m",
      demoVideo: "",
      bountyAmount: "",
      parsedCoords: [39.665, -105.205],
    };

    expect(
      matchesCourseDnaFilter(bountySprint, {
        difficulty: "40-59",
        distance: "short",
        hasVideo: true,
        hasBounty: true,
      }),
    ).toBe(true);
    // Multi-tier selection & legacy URL param compatibility
    expect(
      matchesCourseDnaFilter(bountySprint, {
        difficulty: "40-59,80-100",
        distance: "short",
        hasVideo: true,
        hasBounty: true,
      }),
    ).toBe(true);
    expect(
      matchesCourseDnaFilter(bountySprint, {
        difficulty: "blue",
        distance: "short",
        hasVideo: true,
        hasBounty: true,
      }),
    ).toBe(true);
    expect(
      matchesCourseDnaFilter(marathonUnsponsored, {
        difficulty: "40-59",
        distance: "all",
        hasVideo: false,
        hasBounty: false,
      }),
    ).toBe(false);
    expect(
      matchesCourseDnaFilter(marathonUnsponsored, {
        difficulty: "80-100",
        distance: "long",
        hasVideo: false,
        hasBounty: false,
      }),
    ).toBe(true);

    const routeGeo = buildSessionRouteGeoJson([
      { name: "TIVOLI SPRINT", order: 1, coords: [39.745, -105.005] },
      { name: "RED ROCKS TRAVERSE", order: 2, coords: [39.665, -105.205] },
    ]);
    expect(routeGeo.lineGeoJson.features).toHaveLength(1);
    expect(routeGeo.lineGeoJson.features[0]?.geometry.type).toBe("LineString");
    expect(routeGeo.stopsGeoJson.features).toHaveLength(2);
    expect(routeGeo.stopsGeoJson.features[0]?.geometry.type).toBe("Point");
    expect(routeGeo.stopsGeoJson.features[0]?.properties).toMatchObject({
      order: 1,
      label: "1",
      name: "TIVOLI SPRINT",
    });

    // Single stop produces badge Point without degenerate LineString
    const singleStopGeo = buildSessionRouteGeoJson([
      { name: "TIVOLI SPRINT", order: 1, coords: [39.745, -105.005] },
    ]);
    expect(singleStopGeo.lineGeoJson.features).toHaveLength(0);
    expect(singleStopGeo.stopsGeoJson.features).toHaveLength(1);
    expect(singleStopGeo.stopsGeoJson.features[0]?.geometry.type).toBe("Point");

    expect(typeof renderRivalryStoryCardBlob).toBe("function");

    // Verify ASRVideoAnnotator modularization
    const annotatorLines = fs
      .readFileSync(
        path.join(process.cwd(), "src", "components", "views", "ASRVideoAnnotator.tsx"),
        "utf-8",
      )
      .split("\n").length;
    expect(annotatorLines).toBeLessThan(3500);
    for (const sub of [
      "ASRDecimalInput.tsx",
      "AnnotatorStageToolbar.tsx",
      "AnnotatorTransportBar.tsx",
      "AnnotatorSidebar.tsx",
      "AnnotatorExportModal.tsx",
    ]) {
      expect(
        fs.existsSync(
          path.join(process.cwd(), "src", "components", "views", "annotator", sub),
        ),
      ).toBe(true);
    }
  });

  it("unifies 5-slot nav with thumb Search, merges Clubs & HOF into Rankings tabs with TOP default and Top 10 rows per board, and keeps /admin/annotator internal [SPEED-041/044/047]", () => {
    expect(resolveInitialRouteKeys("/hof")).toEqual(["rankings", "hof"]);

    const root = process.cwd();
    const navDockSrc = fs.readFileSync(
      path.join(root, "src", "components", "common", "ASRNavDock.tsx"),
      "utf-8",
    );
    expect(navDockSrc).toContain('{ id: "home", icon: Home, label: "Home" }');
    expect(navDockSrc).toContain('{ id: "courses", icon: MapPin, label: "Map" }');
    expect(navDockSrc).toContain('{ id: "submit", icon: Plus, label: "Submit" }');
    expect(navDockSrc).toContain('{ id: "rankings", icon: Trophy, label: "Stats" }');
    expect(navDockSrc).toContain('{ id: "search", icon: Search, label: "Search" }');
    // Strictly icon-only mobile dock (never render visible text titles under dock icons)
    expect(navDockSrc).not.toContain("shortLabel");
    expect(navDockSrc).not.toContain("text-[9px]");
    expect(navDockSrc).not.toContain('label: "HOF"');

    const agentsMd = fs.readFileSync(path.join(root, "AGENTS.md"), "utf-8");
    expect(agentsMd).toContain("Icon-Only Mobile Bottom Nav (`ASRNavDock`)");

    const appSrc = fs.readFileSync(path.join(root, "src", "App.tsx"), "utf-8");
    expect(appSrc).toContain('path="/lab"');
    expect(appSrc).toContain('path="/studio"');
    expect(appSrc).toContain('path="/admin/annotator"');
    expect(appSrc).toContain("<LegacyVideoLabRedirect />");
    expect(appSrc).toContain('path="/stats"');
    expect(appSrc).toContain('params.set("mode", "hof")');

    const rankingsSrc = fs.readFileSync(
      path.join(root, "src", "components", "views", "RankingsView.tsx"),
      "utf-8",
    );
    expect(rankingsSrc).toContain('{ label: "TEAMS", value: "teams" }');
    expect(rankingsSrc).toContain('{ label: "HOF", value: "hof" }');
    expect(rankingsSrc).not.toContain("All Countries");
    expect(rankingsSrc).toContain("headerControl: sortControl");

    const hofSrc = fs.readFileSync(
      path.join(root, "src", "components", "views", "ASRHOF.tsx"),
      "utf-8",
    );
    expect(hofSrc).not.toContain("RECORD_CATEGORY_OPTIONS");
    expect(hofSrc).not.toContain("HOF_DIVISION_OPTIONS");
    expect(hofSrc).toContain("* 10+ COURSES TO QUALIFY");
    expect(hofSrc).toContain("rounded-full");
    expect(hofSrc).toContain("hof-medals");
    // Explicit preservation of Top 10 rows per HOF board (never truncated to Top 3)
    expect(hofSrc).toContain("visibleCounts[sec.k] || 10");
    expect(hofSrc).not.toContain("visibleCounts[sec.k] || 3");

    const footerSrc = fs.readFileSync(
      path.join(root, "src", "components", "common", "ASRFooter.tsx"),
      "utf-8",
    );
    expect(footerSrc).toContain("/lab");
    expect(footerSrc).not.toContain("/studio");
    expect(footerSrc).not.toContain("/admin/annotator");

    const courseDetailsSrc = fs.readFileSync(
      path.join(root, "src", "components", "inspector", "CourseDetails.tsx"),
      "utf-8",
    );
    expect(courseDetailsSrc).not.toContain("/lab");
    expect(courseDetailsSrc).not.toContain("/studio");
    expect(courseDetailsSrc).not.toContain("/admin/annotator");
  });

  it("disambiguates city/country RegionDetails routes, filters HOF boards by division, and prefills audit templates with division & video URL [SPEED-047]", () => {
    const masterCourseList = [
      {
        name: "TIVOLI SPRINT",
        city: "Boulder",
        stateProv: "Colorado",
        country: "USA",
        flag: "🇺🇸",
      },
    ] as unknown as Parameters<typeof getInspectorDataForPath>[2];

    const atMet = {
      joey: {
        pKey: "joey",
        name: "Joey Adrian",
        gender: "M",
        courses: 12,
        wins: 5,
        runs: 20,
        rating: 98.5,
        pts: 1182,
        fires: 3,
        city: "Boulder",
        stateProv: "Colorado",
        country: "USA",
        region: "🇺🇸",
      },
      taylor: {
        pKey: "taylor",
        name: "Taylor Greene",
        gender: "F",
        courses: 5,
        wins: 4,
        runs: 11,
        rating: 99.1,
        pts: 495.5,
        fires: 2,
        city: "Denver",
        stateProv: "Colorado",
        country: "USA",
        region: "🇺🇸",
      },
    } as unknown as Parameters<typeof getInspectorDataForPath>[1];

    const cMet = {
      "TIVOLI SPRINT": {
        name: "TIVOLI SPRINT",
        city: "Boulder",
        stateProv: "Colorado",
        country: "USA",
        flag: "🇺🇸",
        length: 42,
      },
    } as unknown as NonNullable<Parameters<typeof getInspectorDataForPath>[6]>;

    // Disambiguated city+state+country slug resolves structured city & country metadata
    const fullCityHit = getInspectorDataForPath(
      "/regions/boulder-colorado-usa",
      atMet,
      masterCourseList,
      [],
      {},
      undefined,
      cMet,
    );
    expect(fullCityHit?.type).toBe("region");
    expect(fullCityHit?.data).toMatchObject({
      name: "BOULDER, COLORADO, USA",
      city: "Boulder",
      stateProv: "Colorado",
      country: "USA",
      type: "city",
    });

    // Legacy bare city slug also resolves structured city & country without treating Boulder as a country
    const bareCityHit = getInspectorDataForPath(
      "/regions/boulder",
      atMet,
      masterCourseList,
      [],
      {},
      undefined,
      cMet,
    );
    expect(bareCityHit?.type).toBe("region");
    expect(bareCityHit?.data).toMatchObject({
      city: "Boulder",
      country: "USA",
      type: "city",
    });

    // Country slug resolves as type: "country" without false city assignment
    const countryHit = getInspectorDataForPath(
      "/regions/usa",
      atMet,
      masterCourseList,
      [],
      {},
      undefined,
      cMet,
    );
    expect(countryHit?.type).toBe("region");
    expect(countryHit?.data).toMatchObject({
      country: "USA",
      type: "country",
    });
    expect((countryHit?.data as Record<string, unknown>).city).toBeUndefined();

    // HOF division filtering: Women's filter uses 4+ course threshold and isolates female records
    const playersList = Object.values(atMet);
    const atPerfs = {
      joey: [
        { course: "TIVOLI SPRINT", time: 14.2, points: 100, rank: 1, fireCount: 1 },
      ],
      taylor: [
        { course: "TIVOLI SPRINT", time: 16.5, points: 100, rank: 1, fireCount: 1 },
      ],
    } as unknown as Parameters<typeof calculateWofStats>[1];
    const emptyLb = { M: {}, F: {} } as unknown as Parameters<typeof calculateWofStats>[2];

    const hofAll = calculateWofStats(
      playersList,
      atPerfs,
      emptyLb,
      atMet,
      null,
      [],
      cMet,
      undefined,
      "ALL",
    );
    const hofMen = calculateWofStats(
      playersList,
      atPerfs,
      emptyLb,
      atMet,
      null,
      [],
      cMet,
      undefined,
      "M",
    );
    const hofWomen = calculateWofStats(
      playersList,
      atPerfs,
      emptyLb,
      atMet,
      null,
      [],
      cMet,
      undefined,
      "F",
    );

    // In ALL (minCourses=10), Joey (12 courses) qualifies; in F (minCourses=4), Taylor (5 courses) qualifies!
    expect(hofAll?.topStats.rating.map((p) => p.name)).toEqual(["Joey Adrian"]);
    expect(hofMen?.topStats.rating.map((p) => p.name)).toEqual(["Joey Adrian"]);
    expect(hofWomen?.topStats.rating.map((p) => p.name)).toEqual(["Taylor Greene"]);
    expect(hofWomen?.topStats.wins.map((p) => p.name)).toEqual(["Taylor Greene"]);

    // Submit modal audit template supports division and videoUrl while staying backward-compatible
    const fullAuditPost = buildAuditPostTemplate({
      athleteName: "Taylor Greene",
      courseName: "TIVOLI SPRINT",
      location: "Boulder, USA",
      runTimeSec: 16.5,
      division: "F",
      videoUrl: "https://drive.google.com/file/d/example123/view",
    });
    expect(fullAuditPost).toContain("Player: Taylor Greene");
    expect(fullAuditPost).toContain("Division: Women's");
    expect(fullAuditPost).toContain("Time: 16.50");
    expect(fullAuditPost).not.toContain("Time: 16.50s");
    expect(fullAuditPost).toContain(
      "Video Link: https://drive.google.com/file/d/example123/view",
    );
  });

  it("enforces SPEED-048 navigation stack, tie-ranking, CR terminology, faster-right What-If slider, and non-fabricated interim dates", () => {
    const root = process.cwd();
    const derivedSrc = fs.readFileSync(
      path.join(root, "src", "hooks", "useDerivedData.tsx"),
      "utf-8",
    );
    expect(derivedSrc).toContain("jumpBackSteps");
    expect(derivedSrc).toContain('!rawEventType && normalizeDivisionParam(rawMode) === "2026"');

    const rankingsSrc = fs.readFileSync(
      path.join(root, "src", "components", "views", "RankingsView.tsx"),
      "utf-8",
    );
    expect(rankingsSrc).toContain("buildCompetitionRanks");
    expect(rankingsSrc).toContain('label: "CRs"');
    expect(rankingsSrc).not.toContain('label: "WRs"');

    const courseDetailsSrc = fs.readFileSync(
      path.join(root, "src", "components", "inspector", "CourseDetails.tsx"),
      "utf-8",
    );
    expect(courseDetailsSrc).not.toContain('"2026-03-01"');
    expect(courseDetailsSrc).not.toContain("courseDnaSummary");
    expect(courseDetailsSrc).toContain(
      "Queue Full (${MAX_SESSION_QUEUE_COURSES}/${MAX_SESSION_QUEUE_COURSES})",
    );

    const headerSrc = fs.readFileSync(
      path.join(root, "src", "components", "common", "ASRHeader.tsx"),
      "utf-8",
    );
    expect(headerSrc).toContain("APEX APPS");
    expect(headerSrc).not.toContain("APEX ECOSYSTEM");
    expect(headerSrc).toContain("ChevronDown");
    expect(headerSrc).not.toContain("LayoutGrid");
    expect(headerSrc).toContain('{ id: "home", label: "Home" }');
    expect(headerSrc).toContain('{ id: "courses", label: "Map" }');
    expect(headerSrc).toContain('{ id: "rankings", label: "Stats" }');

    const sliderSrc = fs.readFileSync(
      path.join(root, "src", "components", "inspector", "ASRWhatIfSlider.tsx"),
      "utf-8",
    );
    expect(sliderSrc).toContain(" · Slower");
    expect(sliderSrc).not.toContain("s · Slower");
    expect(sliderSrc).toContain("Faster · ");
  });

  it("enforces SPEED-049 APEX APPS rename, HomeHero simplification, video-gated Player of the Day preview, Rankings qualification copy, single-scope Global Search, and Map VIDEO filter removal", () => {
    const root = process.cwd();

    const headerSrc = fs.readFileSync(
      path.join(root, "src", "components", "common", "ASRHeader.tsx"),
      "utf-8",
    );
    expect(headerSrc).toContain("APEX APPS");
    expect(headerSrc).not.toContain("APEX ECOSYSTEM");

    const heroSrc = fs.readFileSync(
      path.join(root, "src", "components", "views", "home", "HomeHero.tsx"),
      "utf-8",
    );
    expect(heroSrc).not.toContain("Touch start");
    expect(heroSrc).toContain("whitespace-nowrap");
    expect(heroSrc).toContain("<span>See Stats</span>");
    expect(heroSrc).not.toContain("<span>Rankings</span>");

    const homePinPromptSrc = fs.readFileSync(
      path.join(
        root,
        "src",
        "components",
        "views",
        "home",
        "HomePinPromptCard.tsx",
      ),
      "utf-8",
    );
    expect(homePinPromptSrc).toContain(
      "compact && (isLoading || dismissed || allPlayers.length === 0)",
    );

    const homePinnedCardSrc = fs.readFileSync(
      path.join(
        root,
        "src",
        "components",
        "views",
        "home",
        "HomePinnedCard.tsx",
      ),
      "utf-8",
    );
    expect(homePinnedCardSrc).not.toContain('label: "CRs"');
    const rankKpiIdx = homePinnedCardSrc.indexOf('label: "Rank"');
    const lqKpiIdx = homePinnedCardSrc.indexOf('label: "LQ"');
    const coursesKpiIdx = homePinnedCardSrc.indexOf('label: "Courses"');
    const runsKpiIdx = homePinnedCardSrc.indexOf('label: "Runs"');
    expect(rankKpiIdx).toBeGreaterThan(-1);
    expect(lqKpiIdx).toBeGreaterThan(rankKpiIdx);
    expect(coursesKpiIdx).toBeGreaterThan(lqKpiIdx);
    expect(runsKpiIdx).toBeGreaterThan(coursesKpiIdx);

    const playerDetailsSrc = fs.readFileSync(
      path.join(
        root,
        "src",
        "components",
        "inspector",
        "PlayerDetails.tsx",
      ),
      "utf-8",
    );
    const headerUtilitySlice = playerDetailsSrc.slice(
      playerDetailsSrc.indexOf("const headerUtilityActions"),
      playerDetailsSrc.indexOf("createPortal(headerUtilityActions"),
    );
    expect(headerUtilitySlice).toContain("<ArrowLeftRight");
    expect(headerUtilitySlice).not.toContain("<span>H2H</span>");
    expect(headerSrc).toContain('aria-label="Submit run or course"');
    expect(headerSrc).toContain(
      "w-11 h-11 flex items-center justify-center rounded-xl border relative",
    );
    expect(headerSrc).not.toContain("<span>Submit</span>");
    expect(headerSrc).not.toContain("hover:text-orange-300");

    const navDockSrcCheck = fs.readFileSync(
      path.join(root, "src", "components", "common", "ASRNavDock.tsx"),
      "utf-8",
    );
    expect(navDockSrcCheck).not.toContain("text-orange-400/90");

    const appSrc = fs.readFileSync(
      path.join(root, "src", "App.tsx"),
      "utf-8",
    );
    expect(appSrc).toContain('<Route path="/submit"');

    for (const relPath of [
      ["src", "components", "inspector", "ASRLqOpportunities.tsx"],
      ["src", "components", "inspector", "ASRRivalryDrawer.tsx"],
      ["src", "components", "inspector", "CourseDetails.tsx"],
      ["src", "components", "views", "map", "SessionQueuePanel.tsx"],
      ["src", "components", "views", "home", "HomePinPromptCard.tsx"],
      ["src", "components", "common", "ASRPrimitives.tsx"],
      ["src", "components", "common", "ASRSubmitModal.tsx"],
    ]) {
      const fileSrc = fs.readFileSync(path.join(root, ...relPath), "utf-8");
      expect(fileSrc).not.toContain("UploadCloud");
    }

    const homeSrc = fs.readFileSync(
      path.join(root, "src", "components", "views", "HomeView.tsx"),
      "utf-8",
    );
    expect(homeSrc).toContain("bestVideoRunByPlayerKey");
    expect(homeSrc).toContain("playersWithVideo");
    const tickerIdx = homeSrc.indexOf("<ASRLiveTicker");
    const pinnedIdx = homeSrc.indexOf("<HomePinnedCard");
    const pinPromptIdx = homeSrc.indexOf("<HomePinPromptCard");
    const spotlightIdx = homeSrc.indexOf("<OfTheDaySection");
    expect(tickerIdx).toBeGreaterThan(-1);
    expect(pinnedIdx).toBeGreaterThan(tickerIdx);
    expect(pinPromptIdx).toBeGreaterThan(tickerIdx);
    expect(pinnedIdx).toBeLessThan(spotlightIdx);
    expect(pinPromptIdx).toBeLessThan(spotlightIdx);

    const ofTheDaySrc = fs.readFileSync(
      path.join(
        root,
        "src",
        "components",
        "views",
        "home",
        "OfTheDaySection.tsx",
      ),
      "utf-8",
    );
    expect(ofTheDaySrc).toContain("previewVideoUrl: topPlayer.bestVideoUrl");
    expect(ofTheDaySrc).toContain("flex items-start flex-wrap gap-4 sm:gap-6 min-w-0 flex-1");
    expect(ofTheDaySrc).not.toContain("Watch Best Run");
    expect(ofTheDaySrc).not.toContain("Watch Walkthrough");
    expect(ofTheDaySrc).not.toContain("Watch Verified Run");
    expect(ofTheDaySrc).not.toContain("Verified Video Proof");

    const inspectorBodySrc = fs.readFileSync(
      path.join(root, "src", "components", "inspector", "InspectorBody.tsx"),
      "utf-8",
    );
    // Ensure CourseInspectorContainer passes courseRunsHistory into CourseDetails so Record History works
    const courseContainerSlice = inspectorBodySrc.slice(
      inspectorBodySrc.indexOf("const CourseInspectorContainer"),
      inspectorBodySrc.indexOf("const TeamInspectorContainer"),
    );
    expect(courseContainerSlice).toContain("courseRunsHistory");

    const champsM = computeCourseChampions(
      [
        { athlete: "Runner A", gender: "M", num: 12.4, date: "2026-02-01" },
        { athlete: "Runner B", gender: "Men", time: "11.15", date: "2026-04-10" },
        { athlete: "Runner C", gender: "M", num: 11.8, date: "2026-05-01" },
        { athlete: "Runner W", gender: "Women", num: 13.5, date: "2026-03-15" },
      ],
      "M",
    );
    expect(champsM.map((c) => [c.athlete, c.time])).toEqual([
      ["Runner B", 11.15],
      ["Runner A", 12.4],
    ]);
    const champsF = computeCourseChampions(
      [
        { athlete: "Runner W", gender: "Women", num: "13.50", date: "2026-03-15" },
      ],
      "F",
    );
    expect(champsF.map((c) => [c.athlete, c.time])).toEqual([
      ["Runner W", 13.5],
    ]);

    const rankingsSrc = fs.readFileSync(
      path.join(root, "src", "components", "views", "RankingsView.tsx"),
      "utf-8",
    );
    expect(rankingsSrc).not.toContain("HomePinPromptCard");
    expect(rankingsSrc).not.toContain("courses to rank (else UR)");
    expect(rankingsSrc).toContain('{ label: "TEAMS", value: "teams" }');
    expect(rankingsSrc).not.toContain('{ label: "CLUBS", value: "clubs" }');
    expect(rankingsSrc).toContain(
      "`search ${totalPlayerCount.toLocaleString()} players...`",
    );

    const recentSrc = fs.readFileSync(
      path.join(
        root,
        "src",
        "components",
        "views",
        "home",
        "RecentActivitySection.tsx",
      ),
      "utf-8",
    );
    expect(recentSrc).toContain('"🥇"');
    expect(recentSrc).toContain('"🥈"');
    expect(recentSrc).toContain('"🥉"');
    expect(recentSrc).not.toContain('label: "TOP 3"');
    expect(recentSrc).not.toContain('label: "CR"');

    const searchSrc = fs.readFileSync(
      path.join(root, "src", "components", "common", "ASRGlobalSearch.tsx"),
      "utf-8",
    );
    expect(searchSrc).not.toContain('aria-label="Search scope"');
    expect(searchSrc).not.toContain("All Search");
    expect(searchSrc).toContain('placeholder="search Apex Speed Run..."');
    expect(searchSrc).toContain('label: "Course map"');
    expect(searchSrc).toContain('label: "Course setters"');
    expect(searchSrc).toContain('label: "Hall of Fame (HOF)"');
    expect(searchSrc).toContain('label: "ASR Video Lab"');
    expect(searchSrc).toContain('navigateFromSearch("/lab")');
    expect(searchSrc).toContain('label: "Submit a run or course"');
    expect(searchSrc).toContain("formatLocation(foundRecentCourse)");
    expect(searchSrc).toContain("if (isSingleChar) return matchesSingleCharPrefix(t.name);");
    expect(searchSrc).toContain("sm:[@media(pointer:fine)]:hidden");
    expect(searchSrc).not.toContain(">ESC<");
    expect(searchSrc).not.toContain("Footer Hints (Desktop)");

    const mapSrc = [
      path.join(root, "src", "components", "views", "MapCoursesView.tsx"),
      path.join(
        root,
        "src",
        "components",
        "views",
        "map",
        "MobilePinPreviewCard.tsx",
      ),
    ]
      .map((p) => fs.readFileSync(p, "utf-8"))
      .join("\n");
    expect(mapSrc).not.toContain("Filter courses with walkthrough video");
    expect(mapSrc).toContain("placeholder={`search ${courseCount} courses...`}");
    expect(mapSrc).toContain("NO MATCHING COURSES");
    expect(mapSrc).toContain("0 IN VIEW · FIT");
    expect(mapSrc).toContain(
      "max(82px, calc(env(safe-area-inset-bottom, 0px) + 60px),",
    );
    expect(mapSrc).not.toContain("setSnap(0.5)");
  });

  it("enforces SPEED-055 audit fixes across SSR routes, 2026 simulator math, story cards, manifest, and map palette", () => {
    const root = process.cwd();

    const storySrc = fs.readFileSync(
      path.join(root, "src", "lib", "asr-story-card.ts"),
      "utf-8",
    );
    expect(storySrc).toContain("CR RATE");
    expect(storySrc).toContain('"COURSE RECORDS"');
    expect(storySrc).toContain('"#1 CR"');
    expect(storySrc).toContain('"CR %"');
    expect(storySrc).not.toContain("WORLD RECORDS");
    expect(storySrc).not.toContain("WR RATE");
    expect(storySrc).not.toContain('"#1 WR"');

    const simSrc = fs.readFileSync(
      path.join(root, "src", "components", "inspector", "ASRTimeSimulator.tsx"),
      "utf-8",
    );
    const sliderSrc = fs.readFileSync(
      path.join(root, "src", "components", "inspector", "ASRWhatIfSlider.tsx"),
      "utf-8",
    );
    expect(simSrc).toContain("playerList_M_2026");
    expect(simSrc).toContain("contentMode={contentMode}");
    expect(sliderSrc).toContain("lbSeason26_Courses");

    const mapGlSrc = fs.readFileSync(
      path.join(root, "src", "components", "ASRMap.tsx"),
      "utf-8",
    );
    expect(mapGlSrc).not.toContain("#f97316");
    expect(mapGlSrc).not.toContain("#ea580c");

    const manifestRaw = fs.readFileSync(
      path.join(root, "public", "manifest.json"),
      "utf-8",
    );
    expect(manifestRaw).toContain('"/rankings?mode=hof"');
    expect(manifestRaw).toContain('"short_name": "Stats"');
    expect(manifestRaw).not.toContain('"/rankings?mode=records"');
    expect(manifestRaw).not.toContain("World records");
  });

  it("enforces SPEED-058 text-clipping fixes, difficulty/altitude formatting, and cross-view decluttering", () => {
    const root = process.cwd();

    expect(formatCourseDifficulty("")).toBeNull();
    expect(formatCourseDifficulty("-")).toBeNull();
    expect(formatCourseDifficulty("NONE")).toBeNull();
    expect(formatCourseDifficulty("9")).toBe("LVL 9 · ENTRY");
    expect(formatCourseDifficulty("55")).toBe("LVL 55 · SOLID");
    expect(formatCourseDifficulty("55", { compact: true })).toBe("LVL 55 SOLID");
    expect(formatCourseDifficulty("Blue+", { withEmoji: false })).toBe("LVL 65 · HARD");
    expect(formatCourseDifficulty("97")).toBe("LVL 97 · APEX");

    const cssSrc = fs.readFileSync(
      path.join(root, "src", "index.css"),
      "utf-8",
    );
    expect(cssSrc).toContain("font-synthesis-weight: none;");
    expect(cssSrc).toContain('"Apple Color Emoji"');

    const fittingSrc = fs.readFileSync(
      path.join(root, "src", "components", "common", "FittingHeader.tsx"),
      "utf-8",
    );
    expect(fittingSrc).toContain("overflow-x-clip overflow-y-visible");
    expect(fittingSrc).toContain("scaledHeight");

    const kpiSrc = fs.readFileSync(
      path.join(root, "src", "components", "views", "home", "HomeKpiGrid.tsx"),
      "utf-8",
    );
    expect(kpiSrc).not.toContain("ALL STATS");

    const recentSrc = fs.readFileSync(
      path.join(
        root,
        "src",
        "components",
        "views",
        "home",
        "RecentActivitySection.tsx",
      ),
      "utf-8",
    );
    expect(recentSrc).not.toContain("ASRWeeklyActivityChart");

    const courseSrc = fs.readFileSync(
      path.join(root, "src", "components", "inspector", "CourseDetails.tsx"),
      "utf-8",
    );
    expect(courseSrc).toContain("formatCourseDifficulty");
    expect(courseSrc).toContain('"Altitude"');
    expect(courseSrc).not.toContain('label: "Men\'s Record"');
    expect(courseSrc).not.toContain('label: "Women\'s Record"');
  });

  it("enforces SPEED-059 / HQ-012..HQ-015 cross-app sync: Electric Blue Skill Run accents, >= 44px header controls, non-clobbering UTMs, POP scroll guard, and inline social SVGs", () => {
    const root = process.cwd();

    expect(isSisterWebAppUrl("https://apexmovement.co/coach")).toBe(true);
    expect(isSisterWebAppUrl("https://www.apexskillrun.com/players/olof-wood")).toBe(true);
    expect(isSisterWebAppUrl("https://ryanmford.github.io/apexparkourworld/players")).toBe(true);
    expect(isSisterWebAppUrl("https://www.skool.com/apexmovement")).toBe(false);

    // Partial UTM query without utm_source must merge rather than clobber existing utm_source
    const store = new Map<string, string>();
    const prevSession = (globalThis as { sessionStorage?: unknown }).sessionStorage;
    (globalThis as { sessionStorage?: unknown }).sessionStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };
    try {
      captureInboundUtms("?utm_source=instagram&utm_campaign=spring26");
      const merged = captureInboundUtms("?utm_content=hero_cta");
      expect(merged).toEqual({
        utm_source: "instagram",
        utm_campaign: "spring26",
        utm_content: "hero_cta",
      });
    } finally {
      if (prevSession === undefined) {
        delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
      } else {
        (globalThis as { sessionStorage?: unknown }).sessionStorage = prevSession;
      }
    }

    const headerSrc = fs.readFileSync(
      path.join(root, "src", "components", "common", "ASRHeader.tsx"),
      "utf-8",
    );
    expect(headerSrc).toContain("bg-[#3b82f6]");
    expect(headerSrc).not.toContain("bg-purple-500");
    expect(headerSrc).not.toContain("sm:w-10 sm:h-10");

    const pwaBtnSrc = fs.readFileSync(
      path.join(root, "src", "components", "common", "PWAInstallButton.tsx"),
      "utf-8",
    );
    expect(pwaBtnSrc).not.toContain("sm:w-10 sm:h-10");

    const playerSrc = fs.readFileSync(
      path.join(root, "src", "components", "inspector", "PlayerDetails.tsx"),
      "utf-8",
    );
    expect(playerSrc).toContain("text-[#1d4ed8] dark:text-[#60a5fa]");
    expect(playerSrc).not.toContain("text-purple-500");

    const primitivesSrc = fs.readFileSync(
      path.join(root, "src", "components", "common", "ASRPrimitives.tsx"),
      "utf-8",
    );
    expect(primitivesSrc).toContain("bg-[#3b82f6]/12 text-[#1d4ed8] dark:text-[#60a5fa]");
    expect(primitivesSrc).not.toContain("text-purple-500");

    const scrollSrc = fs.readFileSync(
      path.join(root, "src", "components", "common", "RouteScrollRestoration.tsx"),
      "utf-8",
    );
    expect(scrollSrc).toContain("if (prevActiveLocStr.current === activeLocPathname)");
    expect(scrollSrc).toContain("scroll-path-${activeLocPathname}");

    for (const rel of [
      ["src", "components", "common", "ASRFooter.tsx"],
      ["src", "components", "inspector", "PlayerDetails.tsx"],
      ["src", "components", "inspector", "TeamDetails.tsx"],
    ]) {
      const src = fs.readFileSync(path.join(root, ...rel), "utf-8");
      expect(src).toContain("InstagramIcon");
      expect(src).not.toMatch(/\bInstagram\b\s*[,}]/);
      expect(src).not.toMatch(/\bYoutube\b\s*[,}]/);
    }
  });

  it("enforces SPEED-061 unitless 2-decimal time scores app-wide and gold medal Course Record video showcase labels without redundant 100.00 LQ", () => {
    const root = process.cwd();

    const courseSrc = fs.readFileSync(
      path.join(root, "src", "components", "inspector", "CourseDetails.tsx"),
      "utf-8",
    );
    expect(courseSrc).toContain("title: `${holderName} · ${timeStr} ${badge}`");
    expect(courseSrc).toContain("scoreLabel: `${timeStr} ${badge}`");
    expect(courseSrc).not.toContain("subtitle: `${badge} Men`");
    expect(courseSrc).not.toContain("subtitle: `${badge} Women`");
    expect(courseSrc).not.toContain("Men's Course Record ·");
    expect(courseSrc).not.toContain("Women's Course Record ·");

    const playerSrc = fs.readFileSync(
      path.join(root, "src", "components", "inspector", "PlayerDetails.tsx"),
      "utf-8",
    );
    expect(playerSrc).toContain('"🥇 Record"');
    expect(playerSrc).not.toContain('"Course Record Proof"');

    const ofTheDaySrc = fs.readFileSync(
      path.join(
        root,
        "src",
        "components",
        "views",
        "home",
        "OfTheDaySection.tsx",
      ),
      "utf-8",
    );
    expect(ofTheDaySrc).toContain('"Run of the Day · 🥇"');
    expect(ofTheDaySrc).not.toContain('"Run of the Day · Course Record"');
    expect(ofTheDaySrc).toContain('label: "🥇 M"');
    expect(ofTheDaySrc).toContain('label: "🥇 W"');

    // Verify no ".toFixed(2)}s" run time suffix remains across UI views & story cards (excluding CSS marquee duration in ASRLiveTicker)
    for (const rel of [
      ["src", "components", "inspector", "CourseDetails.tsx"],
      ["src", "components", "inspector", "PlayerDetails.tsx"],
      ["src", "components", "inspector", "CourseChampions.tsx"],
      ["src", "components", "inspector", "ASRLqOpportunities.tsx"],
      ["src", "components", "inspector", "ASRRivalryDrawer.tsx"],
      ["src", "components", "inspector", "ASRWhatIfSlider.tsx"],
      ["src", "components", "inspector", "ASRGoalCalculator.tsx"],
      ["src", "components", "views", "home", "OfTheDaySection.tsx"],
      ["src", "components", "views", "home", "RecentActivitySection.tsx"],
      ["src", "components", "views", "MapCoursesView.tsx"],
      ["src", "components", "views", "map", "MobilePinPreviewCard.tsx"],
      ["src", "components", "views", "map", "StackedSpotPicker.tsx"],
      ["src", "components", "views", "map", "SessionQueuePanel.tsx"],
      ["src", "components", "common", "ASRSubmitModal.tsx"],
      ["src", "components", "common", "submit", "SubmitCloseGuards.tsx"],
      ["src", "components", "common", "ASRVideoModal.tsx"],
      ["src", "lib", "asr-story-card.ts"],
    ]) {
      const src = fs.readFileSync(path.join(root, ...rel), "utf-8");
      expect(src).not.toContain(".toFixed(2)}s");
    }
  });
});

describe("SPEED-070 deep-link priming, cold-boot store preservation, feedOrder tie-breakers & canonical SEO", () => {
  it("resolves initial deep-link entity targets and /wof preload route keys", () => {
    expect(resolveInitialEntityTarget("/players/olof-wood")).toEqual({
      kind: "player",
      slug: "olof-wood",
    });
    expect(resolveInitialEntityTarget("/setters/ryan-ford")).toEqual({
      kind: "player",
      slug: "ryan-ford",
    });
    expect(resolveInitialEntityTarget("/courses/c4c")).toEqual({
      kind: "course",
      slug: "c4c",
    });
    expect(resolveInitialEntityTarget("/map/c4c")).toEqual({
      kind: "course",
      slug: "c4c",
    });
    expect(resolveInitialEntityTarget("/app/players/joey-adrian/", "/app/")).toEqual({
      kind: "player",
      slug: "joey-adrian",
    });
    expect(resolveInitialEntityTarget("/rankings")).toBeNull();
    expect(resolveInitialEntityTarget("/map")).toBeNull();
    expect(resolveInitialRouteKeys("/wof")).toEqual(["rankings", "hof"]);
  });

  it("preserves pre-hydrated player & course details when snapshot-directory.json lands on cold boot (snapshotKind === 'none')", () => {
    const prevState = useDataStore.getState();
    try {
      useDataStore.setState({
        snapshotKind: "none",
        data: [],
        masterCourseList: [],
        atMet: {},
        cMet: {},
        setterMet: {},
        atPerfs: {},
        season26Perfs: {},
        courseRunsHistory: {},
        courseRecords_M_AT: {},
        hydratedPlayers: {},
        hydratedCourses: {},
      });

      useDataStore.getState().hydratePlayerDetail({
        slug: "olof-wood",
        pKey: "olofwood",
        player: {
          pKey: "olofwood",
          name: "Olof Wood",
          gender: "M",
          rating: 99.4,
          runs: 1,
          bio: "Primed deep-link bio",
        },
        setter: {
          name: "Olof Wood",
          leads: 5,
          assists: 1,
          sets: 6,
          impact: 88,
        },
        atPerfs: [
          {
            label: "C4C",
            num: 11.42,
            rank: 1,
            points: 100,
            videoUrl: "https://youtu.be/primed12345",
            date: "2026-04-10",
            fireCount: 0,
          },
        ],
        season26Perfs: [],
      });

      useDataStore.getState().hydrateCourseDetail({
        slug: "c4c",
        courseName: "C4C",
        course: {
          name: "C4C",
          city: "Boulder",
          country: "United States",
          mRecord: 11.42,
        },
        runsHistory: [
          {
            pKey: "olofwood",
            athlete: "Olof Wood",
            gender: "M",
            course: "C4C",
            num: 11.42,
            time: 11.42,
            videoUrl: "https://youtu.be/primed12345",
            date: "2026-04-10",
          },
        ],
        recordsM_AT: [{ pKey: "olofwood", time: 11.42, pts: 100, rank: 1 }],
        recordsF_AT: [],
        recordsM_2026: [],
        recordsF_2026: [],
      });

      const dirWire = serializeDirectorySnapshot({
        data: [
          {
            pKey: "olofwood",
            name: "Olof Wood",
            gender: "M",
            rating: 99.4,
            runs: 1,
          },
        ],
        season26Data: [],
        atMet: {
          olofwood: {
            pKey: "olofwood",
            name: "Olof Wood",
            gender: "M",
            rating: 99.4,
            runs: 1,
          },
        },
        cMet: {
          C4C: { name: "C4C", city: "Boulder", country: "United States" },
        },
        masterCourseList: [
          { name: "C4C", city: "Boulder", country: "United States" },
        ],
        settersWithImpact: [],
        teamsAggregated: {
          gyms: { allTime: [], season26: [] },
          teams: { allTime: [], season26: [] },
        },
        atPerfs: {},
        season26Perfs: {},
        courseRunsHistory: {},
        courseRecords_M_AT: {},
        courseRecords_F_AT: {},
        courseRecords_M_2026: {},
        courseRecords_F_2026: {},
        recentFeed: [],
        kpiStats: { players: 1, courses: 1, cities: 1, countries: 1, runs: 1 },
        kpiTrends: { runs: [], players: [], courses: [], countries: [] },
      });

      const hydratedDir = hydrateDirectorySnapshot(dirWire);
      useDataStore.getState().setData({
        ...hydratedDir,
        snapshotKind: "directory",
      });

      const after = useDataStore.getState();
      expect(after.snapshotKind).toBe("directory");
      expect(after.hydratedPlayers.olofwood).toBe(true);
      expect(after.hydratedCourses.C4C).toBe(true);
      expect(after.atPerfs.olofwood).toHaveLength(1);
      expect(after.atPerfs.olofwood[0].num).toBe(11.42);
      expect(after.atMet.olofwood.bio).toBe("Primed deep-link bio");
      expect(after.setterMet.olofwood?.impact).toBe(88);
      expect(after.courseRunsHistory.C4C).toHaveLength(1);
      expect(after.courseRecords_M_AT.C4C).toHaveLength(1);
    } finally {
      useDataStore.setState(prevState);
    }
  });

  it("orders same-day recentFeed newest-first via feedOrder and credits equal-time pioneers oldest-first in computeCourseChampions", () => {
    const setsCsv = [
      "Course,Length,Elev,Diff,Type,City,State,Country,Flag,Set On,Demo,Coords,Lead,Assistant,Open?,2026?,All-Time?",
      "C4C,60m,+2m,Blue,Urban,Boulder,CO,USA,🇺🇸,2026-01-10,https://youtu.be/demo,\"40.0150, -105.2705\",Ryan Ford,,YES,YES,YES",
    ].join("\n");

    const mensCsv = [
      "Name,Country,Flag,OVR,PTS,Runs,Wins,Sets,🪙,🔥,IG,Avg Time,Cert,Col13,Col14,Col15,Col16,Col17,Location,Col19,Home Gym,Gym Loc,Col22,Team1,T1Loc,T1Flag",
      "Newest Runner,USA,🇺🇸,0,0,0,0,0,0,0,@newest,0,L1,,,,,,Boulder,CO,Apex Denver,Denver,🇺🇸,,,",
      "Earlier Runner,USA,🇺🇸,0,0,0,0,0,0,0,@earlier,0,L1,,,,,,Boulder,CO,Apex Denver,Denver,🇺🇸,,,",
    ].join("\n");

    // Top row in LIVE sheet = newest submission on 2026-04-10; second row = earlier submission on same date
    const liveCsv = [
      "Athlete,Course,Result,Div,Date,Tag,Proof,🔥,Filmer",
      "Newest Runner,C4C,12.10,M,2026-04-10,Open,https://youtu.be/new11111111,0,",
      "Earlier Runner,C4C,12.10,M,2026-04-10,Open,https://youtu.be/old22222222,0,",
    ].join("\n");

    const state = computeAllState({
      rM: mensCsv,
      rF: "",
      rLive: liveCsv,
      rSet: setsCsv,
      hasTotalError: false,
      hasPartialError: false,
    });

    expect(state.recentFeed).toHaveLength(2);
    expect(state.recentFeed[0].name).toBe("Newest Runner");
    expect(state.recentFeed[1].name).toBe("Earlier Runner");
    expect((state.recentFeed[0].feedOrder ?? -1) < (state.recentFeed[1].feedOrder ?? -1)).toBe(
      true,
    );

    // For equal-time undated/same-date runs, computeCourseChampions credits the bottom-of-sheet pioneer (larger feedOrder)
    const champions = computeCourseChampions(
      [
        {
          athlete: "Copycat Tie",
          pKey: "copycattie",
          gender: "M",
          num: 11.5,
          date: "",
          feedOrder: 2,
        },
        {
          athlete: "Original Pioneer",
          pKey: "originalpioneer",
          gender: "M",
          num: 11.5,
          date: "",
          feedOrder: 19,
        },
      ],
      "M",
    );
    expect(champions).toHaveLength(1);
    expect(champions[0].athlete).toBe("Original Pioneer");
  });

  it("strips canonical, og:url, and twitter:url on 404 responses (canonicalUrl: null) and omits /hof & /wof aliases from dynamic sitemap", () => {
    const baseHtml = [
      "<!doctype html>",
      "<html><head>",
      "<title>APEX SPEED RUN</title>",
      '<link rel="canonical" href="https://apexspeedrun.com" />',
      '<meta property="og:url" content="https://apexspeedrun.com" />',
      '<meta name="twitter:url" content="https://apexspeedrun.com" />',
      "</head><body><div id=\"root\"></div></body></html>",
    ].join("\n");

    const notFoundHtml = injectMetaTags(baseHtml, {
      title: "Not Found | APEX SPEED RUN",
      description: "Page not found.",
      canonicalUrl: null,
      ogImageUrl: "https://apexspeedrun.com/og/default.png",
      noIndex: true,
    });

    expect(notFoundHtml).not.toContain('rel="canonical"');
    expect(notFoundHtml).not.toContain('property="og:url"');
    expect(notFoundHtml).not.toContain('name="twitter:url"');
    expect(notFoundHtml).toContain('content="noindex, nofollow"');

    const emptyState = computeAllState({
      rM: "",
      rF: "",
      rLive: "",
      rSet: "",
      hasTotalError: false,
      hasPartialError: false,
    });
    const wofMeta = resolvePageMeta(
      emptyState,
      "/wof",
      new URLSearchParams(),
      "https://apexspeedrun.com",
    );
    expect(wofMeta.notFound).toBeFalsy();
    expect(wofMeta.title).toBe("HALL OF FAME — APEX SPEED RUN");

    const root = process.cwd();
    const metaInjectorSrc = fs.readFileSync(
      path.join(root, "src", "meta-injector.ts"),
      "utf-8",
    );
    expect(metaInjectorSrc).not.toContain("`${base}/hof`");
    expect(metaInjectorSrc).not.toContain("`${base}/wof`");

    const prerenderSrc = fs.readFileSync(
      path.join(root, "scripts", "prerender.ts"),
      "utf-8",
    );
    expect(prerenderSrc).toContain('canonicalUrl: `${BASE_URL}/rankings`');
    expect(prerenderSrc).toContain("canonicalUrl: null");
    expect(prerenderSrc).not.toContain("`${BASE_URL}/hof`");

    const serverSrc = fs.readFileSync(path.join(root, "server.ts"), "utf-8");
    expect(serverSrc).toContain('app.get(["/hof", "/wof"]');
    expect(serverSrc).toContain("res.redirect(301");
  });

  it("uses single-emoji 🔥 and 🪙 stat labels and wires hover/tap StatHintPopout definitions across inspector views", () => {
    const root = process.cwd();

    const playerSrc = fs.readFileSync(
      path.join(root, "src", "components", "inspector", "PlayerDetails.tsx"),
      "utf-8",
    );
    expect(playerSrc).not.toContain('label: "Fire Runs (🔥)"');
    expect(playerSrc).not.toContain('label: "Coins (🪙)"');
    expect(playerSrc).not.toContain('label: "Coins"');
    expect(playerSrc).toContain('label: "🔥"');
    expect(playerSrc).toContain('label: "🪙"');
    expect(playerSrc).toContain("STAT_DEFINITIONS.fires");
    expect(playerSrc).toContain("STAT_DEFINITIONS.coins");

    const primitivesSrc = fs.readFileSync(
      path.join(root, "src", "components", "common", "ASRPrimitives.tsx"),
      "utf-8",
    );
    expect(primitivesSrc).toContain("export const StatHintPopout");
    expect(primitivesSrc).toContain('role="tooltip"');
    expect(primitivesSrc).toContain("createPortal(popoutNode, document.body)");
    expect(primitivesSrc).toContain("fixed z-[250]");
    expect(primitivesSrc).toContain('data-asr-stat-popout="true"');

    const statDefsSrc = fs.readFileSync(
      path.join(root, "src", "lib", "stat-definitions.ts"),
      "utf-8",
    );
    expect(statDefsSrc).toContain("<9.00 (🔥), <8.00 (🔥🔥), <7.00 (🔥🔥🔥)");
    expect(statDefsSrc).toContain("+0.10 per unique course completed");
  });

  it("guards CSV/prerender snapshots against HTML interstitials & empty counts, indexes /lab with WebApplication JSON-LD, and enforces SKILL-060 UTM rules [SPEED-080]", () => {
    // 1. CSV payload validation rejects empty, 1-line, and HTML CAPTCHA/login responses
    expect(validateSheetCsvPayload("").valid).toBe(false);
    expect(validateSheetCsvPayload("Header1,Header2").valid).toBe(false);
    expect(
      validateSheetCsvPayload("<!DOCTYPE html>\n<html><body>Sign in</body></html>")
        .valid,
    ).toBe(false);
    expect(
      validateSheetCsvPayload("<html>\n<head><title>Captcha</title></head></html>")
        .valid,
    ).toBe(false);
    expect(
      validateSheetCsvPayload("Athlete,Course,Time\nJoey Adrian,Tivoli,12.34")
        .valid,
    ).toBe(true);

    // 2. Prerender snapshot floor validation rejects under-threshold datasets
    const underPlayers = {
      data: Array.from({ length: 12 }, (_, i) => ({ name: `P${i}` })) as never,
      masterCourseList: Array.from({ length: 60 }, (_, i) => ({
        name: `C${i}`,
      })) as never,
      kpiStats: { runs: 500, players: 12, courses: 60, cities: 10, countries: 10 },
    };
    expect(validatePrerenderSnapshot(underPlayers).valid).toBe(false);

    const healthySnapshot = {
      data: Array.from({ length: 65 }, (_, i) => ({ name: `P${i}` })) as never,
      masterCourseList: Array.from({ length: 55 }, (_, i) => ({
        name: `C${i}`,
      })) as never,
      kpiStats: { runs: 420, players: 65, courses: 55, cities: 20, countries: 15 },
    };
    expect(validatePrerenderSnapshot(healthySnapshot).valid).toBe(true);

    // 3. Video Lab JSON-LD & sitemap discovery
    const labLd = buildVideoLabJsonLd("https://apexspeedrun.com");
    expect(labLd["@type"]).toBe("WebApplication");
    expect(labLd.url).toBe("https://apexspeedrun.com/lab");

    const root = process.cwd();
    const metaInjectorSrc = fs.readFileSync(
      path.join(root, "src", "meta-injector.ts"),
      "utf-8",
    );
    const prerenderSrc = fs.readFileSync(
      path.join(root, "scripts", "prerender.ts"),
      "utf-8",
    );
    expect(metaInjectorSrc).toContain("`${base}/lab`");
    expect(prerenderSrc).toContain("`${BASE_URL}/lab`");

    // 4. SKILL-060 UTM rules: orphan rejection, different-source replacement, Substack & path-scoped GitHub Pages
    const store = new Map<string, string>();
    const origSessionStorage = globalThis.sessionStorage;
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
        clear: () => store.clear(),
      },
    });

    try {
      // Orphan partial UTM without utm_source is ignored when session has no utm_source
      expect(captureInboundUtms("?utm_campaign=orphan_campaign")).toBeNull();
      expect(store.get(INBOUND_UTM_STORAGE_KEY)).toBeUndefined();

      // Valid utm_source captures cleanly, and subsequent partial UTM merges
      expect(
        captureInboundUtms("?utm_source=instagram&utm_campaign=spring26"),
      ).toEqual({
        utm_source: "instagram",
        utm_campaign: "spring26",
      });
      expect(captureInboundUtms("?utm_content=reel_cta")).toEqual({
        utm_source: "instagram",
        utm_campaign: "spring26",
        utm_content: "reel_cta",
      });

      // Different incoming utm_source replaces stale campaign/content cleanly
      expect(captureInboundUtms("?utm_source=youtube")).toEqual({
        utm_source: "youtube",
      });

      // Substack and path-scoped /apexparkourworld on ryanmford.github.io forward UTMs; sibling GitHub repos do not
      expect(
        forwardStoredUtms("https://apexmovement.substack.com/p/speed-parkour"),
      ).toContain("utm_source=youtube");
      expect(
        forwardStoredUtms(
          "https://ryanmford.github.io/apexparkourworld/spots/tivoli",
        ),
      ).toContain("utm_source=youtube");
      expect(
        forwardStoredUtms("https://ryanmford.github.io/other-project/page"),
      ).toBe("https://ryanmford.github.io/other-project/page");
    } finally {
      Object.defineProperty(globalThis, "sessionStorage", {
        configurable: true,
        value: origSessionStorage,
      });
    }
  });
});

describe("SPEED-104 ASRLiveTicker athlete-first Rank+Time pills, trailing video proof & chronological NEW COURSE interleaving", () => {
  it("maps rank tiers (#1..#11+), strips LQ & city bloat, suppresses 🏳️ fallback flags, and interleaves NEW COURSE entries monotonically", async () => {
    const {
      buildLiveTickerEntries,
      resolveRunTickerBadgeStyle,
    } = await import("../../components/common/ASRLiveTicker");

    expect(resolveRunTickerBadgeStyle(true, 1).tier).toBe("cr");
    expect(resolveRunTickerBadgeStyle(false, 2).tier).toBe("podium");
    expect(resolveRunTickerBadgeStyle(false, 3).tier).toBe("podium");
    expect(resolveRunTickerBadgeStyle(false, 4).tier).toBe("top5");
    expect(resolveRunTickerBadgeStyle(false, 5).tier).toBe("top5");
    expect(resolveRunTickerBadgeStyle(false, 8).tier).toBe("top10");
    expect(resolveRunTickerBadgeStyle(false, 12).tier).toBe("finish");

    const masterCourses = [
      {
        name: "MANDOVI",
        city: "PANAJI",
        country: "INDIA",
        flag: "🇮🇳",
        dateSet: "2026-12-06",
        leadSetters: "Sudipta Mondal, Ryan Ford",
        length: "44m",
        demoVideo: "https://example.com/mandovi-rules.mp4",
      },
      {
        name: "MYSTERY",
        city: "UNKNOWN",
        country: "UNKNOWN",
        flag: "🏳️",
        dateSet: "2026-11-26",
        leadSetters: [],
        setter: "Ryan Ford",
      },
      {
        name: "WACK",
        city: "CHILLIWACK",
        country: "CANADA",
        flag: "🇨🇦",
        dateSet: "2026-11-25",
        setter: "Local Community",
      },
      {
        name: "ANCIENT",
        city: "DENVER",
        country: "USA",
        flag: "🇺🇸",
        dateSet: "2024-01-10",
        setter: "Ryan Ford",
      },
    ];

    const recentFeed = [
      {
        id: "f-1",
        name: "Namya Desai",
        courseName: "MANDOVI",
        course: { name: "MANDOVI", city: "PANAJI", flag: "🇮🇳" },
        result: "12.61s",
        time: 12.61,
        videoUrl: "https://drive.google.com/file/d/abc/view",
        isCR: true,
        rank: 1,
        fireCount: 0,
        timeString: "2026-12-06",
      },
      // Slower warm-up attempt by the same player on the same course & day should deduplicate
      {
        id: "f-1-warmup",
        name: "Namya Desai",
        courseName: "MANDOVI",
        course: { name: "MANDOVI", city: "PANAJI", flag: "🇮🇳" },
        result: "13.40",
        time: 13.4,
        videoUrl: "",
        isCR: false,
        rank: 2,
        fireCount: 0,
        timeString: "2026-12-06",
      },
      {
        id: "f-2",
        name: "Aditya Priolkar",
        courseName: "MANDOVI",
        course: { name: "MANDOVI", city: "PANAJI", flag: "🇮🇳" },
        result: "15.73",
        time: 15.73,
        videoUrl: "javascript:alert(1)",
        isCR: false,
        rank: 4,
        fireCount: 1,
        timeString: "2026-11-20",
      },
    ];

    const { entries, singleEntries } = buildLiveTickerEntries({
      recentFeed,
      masterCourseList: masterCourses,
      atMet: {
        sudiptamondal: {
          pKey: "sudiptamondal",
          name: "Sudipta Mondal",
          gender: "M",
          rating: 95,
          runs: 10,
          flag: "🇮🇳",
        },
        ryanford: {
          pKey: "ryanford",
          name: "Ryan Ford",
          gender: "M",
          rating: 92,
          runs: 25,
          flag: "🇺🇸",
        },
      },
    });

    expect(
      singleEntries.map((e) => `${e.kind}:${e.courseName}:${e.timeString}`),
    ).toEqual([
      "set:MANDOVI:2026-12-06",
      "run:MANDOVI:2026-12-06",
      "set:MYSTERY:2026-11-26",
      "set:WACK:2026-11-25",
      "run:MANDOVI:2026-11-20",
    ]);

    // Multi-setter attribution + NEW COURSE badge + course video
    expect(singleEntries[0].personName).toBe("SUDIPTA MONDAL");
    expect(singleEntries[0].extraPersonCount).toBe(1);
    expect(singleEntries[0].personEntityType).toBe("setter");
    expect(singleEntries[0].badgeText).toBe("NEW COURSE");
    expect(singleEntries[0].badgeStyle.tier).toBe("course");
    expect(singleEntries[0].videoUrl).toBe(
      "https://example.com/mandovi-rules.mp4",
    );

    // Athlete-first run formatting with " · " after medal emoji ("🥇 · 12.61"), no LQ, no city bloat, no trailing 's'
    expect(singleEntries[1].personName).toBe("NAMYA DESAI");
    expect(singleEntries[1].courseName).toBe("MANDOVI");
    expect(singleEntries[1].badgeText).toBe("🥇 · 12.61");
    expect(singleEntries[1].videoUrl).toBe(
      "https://drive.google.com/file/d/abc/view",
    );

    // Empty leadSetters: [] falls back cleanly to setter ("Ryan Ford") and strips "🏳️" unknown flag
    expect(singleEntries[2].personName).toBe("RYAN FORD");
    expect(singleEntries[2].courseFlag).toBe("");

    // Local Community setter stays non-linkable; rank >= 4 prints "#4 · 15.73 🔥" with top5 tier
    expect(singleEntries[3].personEntityType).toBeNull();
    expect(singleEntries[3].badgeText).toBe("NEW COURSE");
    expect(singleEntries[4].badgeText).toBe("#4 · 15.73 🔥");
    expect(singleEntries[4].badgeStyle.tier).toBe("top5");
    expect(singleEntries[4].videoUrl).toBe("");

    // GPU marquee track extends past MIN_LOOP_ITEMS (20) with unique keys
    expect(entries.length).toBeGreaterThanOrEqual(20);
    expect(new Set(entries.map((e) => e.key)).size).toBe(entries.length);
  });

  it("curates single-day jam clusters above 12 feed items so podium/video highlights surface and recent NEW COURSE entries are not buried", async () => {
    const { buildLiveTickerEntries } = await import(
      "../../components/common/ASRLiveTicker"
    );

    const jamRuns = Array.from({ length: 18 }, (_, i) => ({
      id: `jam-${i}`,
      name: `Runner ${i + 1}`,
      courseName: "BARRY",
      course: { name: "BARRY", flag: "🇺🇸" },
      result: (30 - i * 0.5).toFixed(2),
      time: 30 - i * 0.5,
      videoUrl: i === 17 ? "https://example.com/podium.mp4" : "",
      isCR: false,
      rank: 19 - i, // jam-17 is rank #2
      fireCount: 0,
      timeString: "2026-11-27",
    }));

    const olderRuns = Array.from({ length: 14 }, (_, i) => ({
      id: `old-${i}`,
      name: `Global ${i + 1}`,
      courseName: `SPOT_${i}`,
      course: { name: `SPOT_${i}`, flag: "🇯🇵" },
      result: "10.50",
      time: 10.5,
      videoUrl: "",
      isCR: false,
      rank: 2,
      fireCount: 0,
      timeString: "2026-11-20",
    }));

    const { singleEntries } = buildLiveTickerEntries({
      recentFeed: [...jamRuns, ...olderRuns],
      masterCourseList: [
        {
          name: "WACK",
          country: "CANADA",
          flag: "🇨🇦",
          dateSet: "2026-11-25",
          leadSetters: "Muhammad Baloch",
        },
      ],
    });

    const barryEntries = singleEntries.filter((e) => e.courseName === "BARRY");
    expect(barryEntries).toHaveLength(3);
    expect(barryEntries.some((e) => e.personName === "RUNNER 18")).toBe(true);
    expect(singleEntries[3].kind).toBe("set");
    expect(singleEntries[3].courseName).toBe("WACK");
    expect(singleEntries[3].badgeText).toBe("NEW COURSE");
  });

  it("unifies entity inspector ProfileHeader hierarchy with 16:9 top course video stage, above-the-fold KPI strips, flush sponsor banner, and null-safe undated sorting [SPEED-106]", () => {
    const root = path.resolve(__dirname, "..", "..", "..");
    const courseSrc = fs.readFileSync(
      path.join(root, "src", "components", "inspector", "CourseDetails.tsx"),
      "utf-8",
    );
    const playerSrc = fs.readFileSync(
      path.join(root, "src", "components", "inspector", "PlayerDetails.tsx"),
      "utf-8",
    );
    const teamSrc = fs.readFileSync(
      path.join(root, "src", "components", "inspector", "TeamDetails.tsx"),
      "utf-8",
    );
    const regionSrc = fs.readFileSync(
      path.join(root, "src", "components", "inspector", "RegionDetails.tsx"),
      "utf-8",
    );

    // CourseDetails: 16:9 aspect-video stage sits inside ProfileHeader before Submit/Map actions & CompactKpiStrip,
    // while paid ASRPatronPill renders as a flush hairline banner below ProfileHeader.
    const headerIdx = courseSrc.indexOf("<ProfileHeader");
    const videoStageIdx = courseSrc.indexOf("aspect-video");
    const submitActionIdx = courseSrc.indexOf("onClick={handleOpenSubmit}");
    const kpiStripIdx = courseSrc.indexOf("<CompactKpiStrip");
    const patronBannerIdx = courseSrc.indexOf("<ASRPatronPill");

    expect(headerIdx).toBeGreaterThan(-1);
    expect(videoStageIdx).toBeGreaterThan(headerIdx);
    expect(submitActionIdx).toBeGreaterThan(videoStageIdx);
    expect(kpiStripIdx).toBeGreaterThan(submitActionIdx);
    expect(patronBannerIdx).toBeGreaterThan(kpiStripIdx);
    expect(courseSrc).toContain("isBanner");

    // Player, Team, and Region inspectors all render CompactKpiStrip inside ProfileHeader above a single border-b sticky tab bar
    for (const src of [playerSrc, teamSrc, regionSrc]) {
      const pHeaderIdx = src.indexOf("<ProfileHeader");
      const pKpiIdx = src.indexOf("<CompactKpiStrip");
      const stickyBarIdx = src.indexOf("sticky -top-px");
      expect(pHeaderIdx).toBeGreaterThan(-1);
      expect(pKpiIdx).toBeGreaterThan(pHeaderIdx);
      expect(stickyBarIdx).toBeGreaterThan(pKpiIdx);
    }

    // Undated runs/sets sink below real dated entries in both asc & desc sorts (never treated as 1970 epoch 0)
    expect(courseSrc).toContain("if (a.dateMs === null && b.dateMs !== null) return 1;");
    expect(playerSrc).toContain("if (!aDate) return 1;");
    expect(playerSrc).toContain("if (aMs === null) return 1;");
  });
});


