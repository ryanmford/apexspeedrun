import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  parseCommittedOffsetFromRange,
  parseDriveChunkResponse,
  sniffVideoContainerDetailed,
} from "../use-direct-video-upload";
import {
  escapeHtml,
  deriveDatasetLastmod,
  buildSitemapXml,
  injectMetaTags,
  syncClientJsonLdTag,
} from "../asr-seo";
import { buildProductionCsp } from "../server-utils";
import { parseMp4MoovMetadata } from "../video-metadata";
import { resolveEntityFallbackCloseUrl } from "../../hooks/useDerivedData";
import { ACTIVE_SEASON_LABEL, safeDecodeSegment } from "../asr-utils";
import { isKnownAppRoute, resolvePageMeta } from "../../meta-injector";
import { computeAllState } from "../asr-data-compute";
import {
  dehydrateSnapshot,
  hydrateSnapshot,
  serializeDirectorySnapshot,
  hydrateDirectorySnapshot,
} from "../asr-snapshot";
import type { ComputedASRState } from "../../types";

const ROOT = process.cwd();
const readRepoFile = (relPath: string) =>
  fs.readFileSync(path.join(ROOT, relPath), "utf8");

describe("[SPEED-127] Cross-App Upgrades Wave", () => {
  describe("Video upload range parsing & ?envelope=1 relay decoding", () => {
    it("parses committed byte offsets from both Drive range formats", () => {
      expect(parseCommittedOffsetFromRange("bytes=0-1048575")).toBe(1048576);
      expect(parseCommittedOffsetFromRange("bytes 0-99")).toBe(100);
      expect(parseCommittedOffsetFromRange("bytes=0-0")).toBe(1);
      expect(parseCommittedOffsetFromRange(null)).toBeNull();
      expect(parseCommittedOffsetFromRange("")).toBeNull();
      expect(parseCommittedOffsetFromRange("invalid")).toBeNull();
    });

    it("unwraps HTTP-200 JSON ?envelope=1 relay responses for 200, 201, 308, 404, and 410", () => {
      expect(
        parseDriveChunkResponse({
          status: 200,
          rangeHeader: null,
          responseText: JSON.stringify({
            ok: true,
            driveStatus: 200,
            rangeHeader: null,
            fileId: "drive_abc_123",
          }),
        }),
      ).toEqual({
        status: 200,
        rangeHeader: null,
        fileId: "drive_abc_123",
        responseText: JSON.stringify({ id: "drive_abc_123" }),
      });

      expect(
        parseDriveChunkResponse({
          status: 200,
          rangeHeader: null,
          responseText: JSON.stringify({
            ok: true,
            driveStatus: 201,
            rangeHeader: null,
            fileId: "drive_created_456",
          }),
        }),
      ).toMatchObject({
        status: 201,
        fileId: "drive_created_456",
      });

      expect(
        parseDriveChunkResponse({
          status: 200,
          rangeHeader: null,
          responseText: JSON.stringify({
            ok: true,
            driveStatus: 308,
            rangeHeader: "bytes=0-2097151",
          }),
        }),
      ).toMatchObject({
        status: 308,
        rangeHeader: "bytes=0-2097151",
        fileId: "",
      });

      for (const expiredStatus of [404, 410]) {
        expect(
          parseDriveChunkResponse({
            status: 200,
            rangeHeader: null,
            responseText: JSON.stringify({
              ok: false,
              driveStatus: expiredStatus,
              rangeHeader: null,
            }),
          }),
        ).toMatchObject({
          status: expiredStatus,
          fileId: "",
        });
      }
    });

    it("handles raw Google Drive 200 and 308 responses directly", () => {
      expect(
        parseDriveChunkResponse({
          status: 200,
          rangeHeader: null,
          responseText: JSON.stringify({ id: "raw_drive_789" }),
        }),
      ).toEqual({
        status: 200,
        rangeHeader: null,
        fileId: "raw_drive_789",
        responseText: JSON.stringify({ id: "raw_drive_789" }),
      });

      expect(
        parseDriveChunkResponse({
          status: 308,
          rangeHeader: "bytes=0-524287",
          responseText: "",
        }),
      ).toEqual({
        status: 308,
        rangeHeader: "bytes=0-524287",
        fileId: "",
        responseText: "",
      });
    });
  });

  describe("Server relay hardening & HTTP timeouts", () => {
    it("enforces ?envelope=1, no-store, Content-Type allowlists, and explicit upstream payload fields", () => {
      const submitRoutes = readRepoFile("server/routes/submit-routes.ts");
      expect(submitRoutes).toContain("/api/submit/upload-chunk?envelope=1");
      expect(submitRoutes).toContain('res.setHeader("Cache-Control", "no-store")');
      expect(submitRoutes).toContain(
        "/^(?:video\\/[a-z0-9.+-]+|application\\/octet-stream)$/i.test(contentType)",
      );
      expect(submitRoutes).toContain('"application/json; charset=utf-8"');
      expect(submitRoutes).toContain('"text/plain; charset=utf-8"');
      expect(submitRoutes).not.toContain("JSON.stringify(body)");
      expect(submitRoutes).not.toContain("JSON.stringify(req.body)");
      expect(submitRoutes).toContain("redirect: \"manual\"");
      expect(submitRoutes).toContain("signal: AbortSignal.timeout(90_000)");
    });

    it("configures explicit keepAliveTimeout and headersTimeout in server.ts", () => {
      const serverEntry = readRepoFile("server.ts");
      expect(serverEntry).toContain("server.keepAliveTimeout = 65_000;");
      expect(serverEntry).toContain("server.headersTimeout = 66_000;");
    });
  });

  describe("Route validation & honest sitemap lastmod", () => {
    it("rejects control characters and dynamic slugs exceeding 160 characters", () => {
      expect(isKnownAppRoute("/courses/denver-wall")).toBe(true);
      expect(isKnownAppRoute(`/courses/${"a".repeat(160)}`)).toBe(true);
      expect(isKnownAppRoute(`/courses/${"a".repeat(161)}`)).toBe(false);
      expect(isKnownAppRoute("/courses/bad%00slug")).toBe(false);
      expect(isKnownAppRoute("/players/bad%1fslug")).toBe(false);
      expect(isKnownAppRoute("/players/bad%7fslug")).toBe(false);
    });

    it("derives deterministic latest real date and omits <lastmod> when absent", () => {
      const latest = deriveDatasetLastmod({
        recentFeed: [
          { timeString: "2026-04-02" } as never,
          { timeString: "2026-05-19" } as never,
        ],
        masterCourseList: [
          { dateSet: "2026-06-11" } as never,
          { dateSet: "not-a-date" } as never,
        ],
      });
      expect(latest).toBe("2026-06-11");
      expect(deriveDatasetLastmod({ recentFeed: [], masterCourseList: [] })).toBeNull();
      expect(deriveDatasetLastmod(null)).toBeNull();

      const withLastmod = buildSitemapXml(["https://apexspeedrun.com/courses"], latest);
      expect(withLastmod).toContain("<lastmod>2026-06-11</lastmod>");

      const withoutLastmod = buildSitemapXml(["https://apexspeedrun.com/courses"], null);
      expect(withoutLastmod).not.toContain("<lastmod>");
      expect(withoutLastmod).toContain("<loc>https://apexspeedrun.com/courses</loc>");
    });
  });

  describe("Media row parity & strictRunVideo isolation", () => {
    it("gates demoVideo fallback behind strictRunVideo in ASRRankList and enables it on run inspectors", () => {
      const rankList = readRepoFile("src/components/list/ASRRankList.tsx");
      expect(rankList).toContain("strictRunVideo?: boolean;");
      expect(rankList).toContain("strictRunVideo ? obj.videoUrl : obj.videoUrl || obj.demoVideo");
      expect(rankList).toContain("strictRunVideo\n");

      const courseDetails = readRepoFile("src/components/inspector/CourseDetails.tsx");
      expect(courseDetails).toContain("strictRunVideo={true}");

      const playerDetails = readRepoFile("src/components/inspector/PlayerDetails.tsx");
      expect(playerDetails).toContain("strictRunVideo={true}");
    });

    it("keeps ASRVideoThumb overflow-hidden on inner visual frame so touch hitboxes remain unclipped", () => {
      const videoThumb = readRepoFile("src/components/common/ASRVideoThumb.tsx");
      expect(videoThumb).toContain(
        '"absolute inset-0 rounded-lg overflow-hidden border pointer-events-none transition-colors"',
      );
      expect(videoThumb).toContain('<span aria-hidden="true" className={visualFrameCls}>');
      const codeWithoutComments = videoThumb
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/.*$/gm, "");
      expect(codeWithoutComments).not.toContain("backdrop-blur");
    });
  });

  describe("Modal accessibility, theme handoff & scroll restoration", () => {
    it("applies #root aria-hidden/inert and StrictMode history slot reclamation in useModalBehavior", () => {
      const modalBehavior = readRepoFile("src/hooks/useModalBehavior.ts");
      expect(modalBehavior).toContain('rootEl.setAttribute("aria-hidden", "true");');
      expect(modalBehavior).toContain("rootEl.inert = true;");
      expect(modalBehavior).toContain("pendingReleasedTokenByKind");
    });

    it("positions MinimizedUploadPill cleanly on desktop and supports keyboard snap-stepping in ASRBottomSheet", () => {
      const pill = readRepoFile("src/components/common/submit/MinimizedUploadPill.tsx");
      expect(pill).toContain("md:bottom-5");

      const sheet = readRepoFile("src/components/common/ASRBottomSheet.tsx");
      expect(sheet).toContain('e.key === "ArrowUp"');
      expect(sheet).toContain('e.key === "ArrowDown"');
    });

    it("syncs dataset.asrTheme from pre-paint script into App.tsx and handles scroll cancel + hash observer", () => {
      const indexHtml = readRepoFile("index.html");
      expect(indexHtml).toContain("document.documentElement.dataset.asrTheme = theme;");

      const appTsx = readRepoFile("src/App.tsx");
      expect(appTsx).toContain("document.documentElement.dataset.asrTheme = next;");
      expect(appTsx).toContain("const handoff = document.documentElement.dataset.asrTheme;");

      const scrollRest = readRepoFile("src/components/common/RouteScrollRestoration.tsx");
      expect(scrollRest).toContain('"wheel"');
      expect(scrollRest).toContain('"touchstart"');
      expect(scrollRest).toContain('"keydown"');
      expect(scrollRest).toContain("new MutationObserver");
    });
  });

  describe("Shared utility deduplication", () => {
    it("re-exports canonical escapeHtml and safeDecodeSegment and removes deprecated useAppCalculations", () => {
      const seoSource = readRepoFile("src/lib/asr-seo.ts");
      expect(seoSource).toContain('import { escapeHtml } from "./server-utils.ts";');
      expect(seoSource).toContain("export { escapeHtml };");
      expect(escapeHtml('<a href="x">&</a>')).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");

      const utilsSource = readRepoFile("src/lib/asr-utils.ts");
      expect(utilsSource).toContain("export function safeDecodeSegment(");
      expect(safeDecodeSegment("denver-wall")).toBe("denver-wall");
      expect(safeDecodeSegment("%E0%A4%A")).toBeNull();

      expect(fs.existsSync(path.join(ROOT, "src/hooks/useAppCalculations.ts"))).toBe(false);
    });

    it("keeps explicit .ts extensions on every relative import reachable from server.ts (Render Node 22 ESM guard)", () => {
      const visited = new Set<string>();
      const missingExt: string[] = [];
      const queue = [path.join(ROOT, "server.ts")];
      const specRe = /(?:from|import\s*\()\s*["'](\.[^"']+)["']/g;

      while (queue.length > 0) {
        const filePath = queue.pop()!;
        if (visited.has(filePath) || !fs.existsSync(filePath)) continue;
        visited.add(filePath);
        const content = fs.readFileSync(filePath, "utf8");
        let match: RegExpExecArray | null;
        specRe.lastIndex = 0;
        while ((match = specRe.exec(content)) !== null) {
          const spec = match[1];
          // Dynamic import("vite") is bare specifier (not matched); relative specifiers must end in .ts/.js/.json
          if (!/\.(ts|js|mjs|cjs|json)$/.test(spec)) {
            missingExt.push(`${path.relative(ROOT, filePath)} -> ${spec}`);
            continue;
          }
          if (spec.endsWith(".ts")) {
            queue.push(path.resolve(path.dirname(filePath), spec));
          }
        }
      }

      expect(missingExt).toEqual([]);
    });
  });
});

function makeBox(typeOrIndex: string | number, payload: Uint8Array): Uint8Array {
  const total = 8 + payload.length;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, total, false);
  if (typeof typeOrIndex === "number") {
    view.setUint32(4, typeOrIndex, false);
  } else {
    for (let i = 0; i < 4; i++) {
      out[4 + i] = typeOrIndex.charCodeAt(i);
    }
  }
  out.set(payload, 8);
  return out;
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const len = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(len);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

describe("[SPEED-134] Ecosystem Parity Wave (SKILL-088–099 & HQ-020–021)", () => {
  it("allows accounts.google.com and docs.google.com in frame-src CSP and sets credentialless on Google Drive embeds", () => {
    const csp = buildProductionCsp([]);
    expect(csp).toContain("https://accounts.google.com");
    expect(csp).toContain("https://docs.google.com");

    const videoModal = readRepoFile("src/components/common/ASRVideoModal.tsx");
    expect(videoModal).toContain('[color-scheme:dark]');
    expect(videoModal).toContain('credentialless: ""');
    expect(videoModal).not.toContain("web-share");
  });

  it("extracts GPS coordinates from QuickTime ilst indexed item boxes and Android trailing-slash ISO-6709 atoms", () => {
    const encoder = new TextEncoder();
    // QuickTime mdta -> ilst -> [index=1] -> data box containing ISO-6709 coords
    const dataPayload = concatBytes(
      new Uint8Array([0, 0, 0, 1, 0, 0, 0, 0]),
      encoder.encode("+39.7392-104.9903+1609.0/"),
    );
    const dataBox = makeBox("data", dataPayload);
    const indexedItemBox = makeBox(1, dataBox);
    const ilstBox = makeBox("ilst", indexedItemBox);
    const metaPayload = concatBytes(new Uint8Array([0, 0, 0, 0]), ilstBox);
    const metaBox = makeBox("meta", metaPayload);
    const moovBox = makeBox("moov", metaBox);

    const parsedQt = parseMp4MoovMetadata(moovBox.buffer);
    expect(parsedQt.coords).toEqual({ lat: 39.7392, lng: -104.9903 });

    // Android unindexed ISO-6709 string inside moov
    const androidRaw = concatBytes(
      new Uint8Array(48),
      encoder.encode("+51.5074-000.1278/"),
      new Uint8Array(16),
    );
    const androidMoov = makeBox("moov", makeBox("udta", androidRaw));
    const parsedAndroid = parseMp4MoovMetadata(androidMoov.buffer);
    expect(parsedAndroid.coords).toEqual({ lat: 51.5074, lng: -0.1278 });
  });

  it("distinguishes unreadable cloud-only files from invalid containers in sniffVideoContainerDetailed", async () => {
    const validHeader = new Uint8Array([
      0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32, 0, 0, 0, 0,
    ]);
    expect(await sniffVideoContainerDetailed(new Blob([validHeader]))).toBe(
      "valid",
    );
    expect(
      await sniffVideoContainerDetailed(new Blob([new Uint8Array(16)])),
    ).toBe("invalid");

    const cloudEvictedBlob = {
      size: 4_000_000,
      slice: () => ({
        arrayBuffer: () =>
          Promise.reject(
            Object.assign(new Error("Cloud file not downloaded"), {
              name: "NotReadableError",
            }),
          ),
      }),
    } as unknown as Blob;
    expect(await sniffVideoContainerDetailed(cloudEvictedBlob)).toBe(
      "unreadable",
    );
  });

  it("maps cold entity deep-link URLs to their canonical parent list/map view in resolveEntityFallbackCloseUrl", () => {
    expect(resolveEntityFallbackCloseUrl("/players/taylor-greene")).toBe(
      "/rankings",
    );
    expect(
      resolveEntityFallbackCloseUrl("/players/taylor-greene", "?eventType=2026"),
    ).toBe("/rankings?eventType=2026");
    expect(
      resolveEntityFallbackCloseUrl("/courses/tivoli-quad", "?eventType=2026"),
    ).toBe("/courses?eventType=2026");
    expect(resolveEntityFallbackCloseUrl("/setters/ryan-ford")).toBe(
      "/rankings?mode=setters",
    );
    expect(resolveEntityFallbackCloseUrl("/teams/apex-movement")).toBe(
      "/rankings?mode=teams&teamType=teams",
    );
    expect(resolveEntityFallbackCloseUrl("/gyms/apex-denver")).toBe(
      "/rankings?mode=teams&teamType=gyms",
    );
    expect(resolveEntityFallbackCloseUrl("/regions/united-states")).toBe(
      "/rankings",
    );
    expect(resolveEntityFallbackCloseUrl("/rankings")).toBeNull();
    expect(resolveEntityFallbackCloseUrl("/")).toBeNull();
  });

  it("syncs and clears client-side Schema.org JSON-LD tags and injects extraHeadTags cleanly", () => {
    const nodes: Array<{
      attrs: Record<string, string>;
      textContent: string | null;
      remove: () => void;
    }> = [];
    const fakeDoc = {
      head: {
        appendChild: (node: (typeof nodes)[number]) => {
          nodes.push(node);
          return node;
        },
      },
      querySelector: () => nodes[0] ?? null,
      querySelectorAll: () => [...nodes],
      createElement: () => {
        const node = {
          attrs: {} as Record<string, string>,
          textContent: null as string | null,
          setAttribute(k: string, v: string) {
            this.attrs[k] = v;
          },
          remove() {
            const idx = nodes.indexOf(this);
            if (idx >= 0) nodes.splice(idx, 1);
          },
        };
        return node;
      },
    } as unknown as Document;

    syncClientJsonLdTag(fakeDoc, { "@type": "Person", name: "Taylor" });
    expect(nodes).toHaveLength(1);
    expect(nodes[0].attrs["data-asr-jsonld"]).toBe("true");
    expect(JSON.parse(nodes[0].textContent || "{}")).toEqual({
      "@type": "Person",
      name: "Taylor",
    });

    syncClientJsonLdTag(fakeDoc, { "@type": "WebApplication", name: "ASR" });
    expect(nodes).toHaveLength(1);
    expect(JSON.parse(nodes[0].textContent || "{}")).toEqual({
      "@type": "WebApplication",
      name: "ASR",
    });

    syncClientJsonLdTag(fakeDoc, null);
    expect(nodes).toHaveLength(0);

    const htmlWithPreload = injectMetaTags(
      "<html><head><title>x</title></head><body></body></html>",
      {
        title: "APEX SPEED RUN",
        description: "desc",
        ogImageUrl: "https://apexspeedrun.com/og/home.png",
        extraHeadTags: [
          '<link rel="modulepreload" href="/assets/HomeView-abc.js" crossorigin>',
        ],
      },
    );
    expect(htmlWithPreload).toContain(
      '<link rel="modulepreload" href="/assets/HomeView-abc.js" crossorigin>',
    );
  });

  it("verifies all 5 Home Hero WebP posters and MP4 videos exceed byte floors (preventing Git LFS pointer or 0-byte regressions)", () => {
    const slugs = [
      "ben-tivoli",
      "joey-harbourfront1",
      "leon-iron-works",
      "olof-c4c",
      "taylor-navfac",
    ];
    for (const slug of slugs) {
      const posterPath = path.join(ROOT, "public", "posters", `${slug}.webp`);
      expect(fs.existsSync(posterPath)).toBe(true);
      expect(fs.statSync(posterPath).size).toBeGreaterThan(40_000);

      const mp4Path = path.join(ROOT, "public", `${slug}.mp4`);
      if (fs.existsSync(mp4Path)) {
        expect(fs.statSync(mp4Path).size).toBeGreaterThan(1_000_000);
      }
    }
  });

  it("prioritizes runnable Google Chrome ahead of Ubuntu Snap chromium stubs and resolves root '/' to dist/index.html in e2e-smoke.mjs", async () => {
    const os = await import("node:os");
    const e2e = (await import(
      "../../../scripts/e2e-smoke.mjs"
    )) as unknown as {
      findSystemChrome: (opts?: {
        candidates?: string[];
        isRunnable?: (p: string) => boolean;
      }) => string | undefined;
      isRunnableBrowserBinary: (
        p: string,
        probeFn?: (p: string) => void,
      ) => boolean;
      resolveDistFile: (
        distDir: string,
        pathname: string,
      ) => { filePath: string; status: number };
    };

    const smokeSrc = readRepoFile("scripts/e2e-smoke.mjs");
    expect(smokeSrc.indexOf('"/usr/bin/google-chrome"')).toBeLessThan(
      smokeSrc.indexOf('"/usr/bin/chromium"'),
    );
    expect(smokeSrc.indexOf('"/usr/bin/google-chrome"')).toBeLessThan(
      smokeSrc.indexOf('"/usr/bin/chromium-browser"'),
    );

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "asr-e2e-test-"));
    try {
      const brokenSnapStub = path.join(tmpDir, "chromium-browser");
      const workingChrome = path.join(tmpDir, "google-chrome");
      fs.writeFileSync(brokenSnapStub, "#!/bin/sh\nexit 1\n");
      fs.writeFileSync(workingChrome, "#!/bin/sh\nexit 0\n");

      expect(
        e2e.isRunnableBrowserBinary(brokenSnapStub, () => {
          throw new Error("Snap wrapper failed");
        }),
      ).toBe(false);
      expect(e2e.isRunnableBrowserBinary(workingChrome, () => {})).toBe(true);

      const picked = e2e.findSystemChrome({
        candidates: [brokenSnapStub, workingChrome],
        isRunnable: (p) => p === workingChrome,
      });
      expect(picked).toBe(workingChrome);

      fs.writeFileSync(path.join(tmpDir, "index.html"), "<html>HOME</html>");
      fs.writeFileSync(path.join(tmpDir, "404.html"), "<html>404</html>");
      fs.mkdirSync(path.join(tmpDir, "courses"), { recursive: true });
      fs.writeFileSync(
        path.join(tmpDir, "courses", "index.html"),
        "<html>COURSES</html>",
      );
      fs.writeFileSync(
        path.join(tmpDir, "snapshot-directory.json"),
        '{"ok":true}',
      );

      expect(e2e.resolveDistFile(tmpDir, "/")).toEqual({
        filePath: path.join(tmpDir, "index.html"),
        status: 200,
      });
      expect(e2e.resolveDistFile(tmpDir, "/courses")).toEqual({
        filePath: path.join(tmpDir, "courses", "index.html"),
        status: 200,
      });
      expect(e2e.resolveDistFile(tmpDir, "/snapshot-directory.json")).toEqual({
        filePath: path.join(tmpDir, "snapshot-directory.json"),
        status: 200,
      });
      expect(
        e2e.resolveDistFile(tmpDir, "/nonexistent-smoke-route-404"),
      ).toEqual({
        filePath: path.join(tmpDir, "404.html"),
        status: 404,
      });
      expect(e2e.resolveDistFile(tmpDir, "/../../etc/passwd")).toEqual({
        filePath: path.join(tmpDir, "404.html"),
        status: 404,
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("validates every hardcoded base64 data: URI across src/ and index.html has RFC-4648 mod-4 length and intact PNG IHDR..IEND chunks", () => {
    const targets: string[] = [path.join(ROOT, "index.html")];
    const collect = (dir: string) => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) collect(full);
        else if (/\.(ts|tsx|css|html)$/.test(ent.name)) targets.push(full);
      }
    };
    collect(path.join(ROOT, "src"));

    let checkedCount = 0;
    const dataUriRe = /data:([a-zA-Z0-9.+/-]+);base64,([A-Za-z0-9+/=]+)/g;
    for (const filePath of targets) {
      const content = fs.readFileSync(filePath, "utf8");
      let match: RegExpExecArray | null;
      while ((match = dataUriRe.exec(content)) !== null) {
        checkedCount++;
        const mime = match[1];
        const b64 = match[2];
        expect(
          b64.length % 4,
          `Invalid base64 length (${b64.length}) in ${path.relative(ROOT, filePath)} — triggers net::ERR_INVALID_URL in Chromium`,
        ).toBe(0);
        expect(b64).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);

        if (mime === "image/png") {
          const buf = Buffer.from(b64, "base64");
          expect(buf.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
          let offset = 8;
          const chunkTypes: string[] = [];
          while (offset + 8 <= buf.length) {
            const chunkLen = buf.readUInt32BE(offset);
            const chunkType = buf
              .subarray(offset + 4, offset + 8)
              .toString("ascii");
            chunkTypes.push(chunkType);
            offset += 12 + chunkLen;
          }
          expect(offset).toBe(buf.length);
          expect(chunkTypes[0]).toBe("IHDR");
          expect(chunkTypes[chunkTypes.length - 1]).toBe("IEND");
        }
      }
    }
    expect(checkedCount).toBeGreaterThanOrEqual(1);
  });

  it("declutters Mapbox bottom-left legal chrome (wordmark -> compact ⓘ without phantom scale boxes) and zoom-gates ScaleControl (z >= 14) in bottom-right [SPEED-136]", async () => {
    const { STREET_SCALE_MIN_ZOOM } = await import("../../components/ASRMap");
    expect(STREET_SCALE_MIN_ZOOM).toBe(14);

    const mapSrc = fs.readFileSync(
      path.join(ROOT, "src", "components", "ASRMap.tsx"),
      "utf8",
    );
    expect(mapSrc).toMatch(
      /new mapboxgl\.AttributionControl\(\{\s*compact:\s*true\s*\}\),\s*"bottom-left"/,
    );
    expect(mapSrc).toMatch(
      /new mapboxgl\.ScaleControl\(\{\s*maxWidth:\s*76,\s*unit:\s*"metric"\s*\}\),\s*"bottom-right"/,
    );
    expect(mapSrc).not.toMatch(/ScaleControl[\s\S]{0,80}"bottom-left"/);
    expect(mapSrc).toContain("asr-map-street-scale");
    expect(mapSrc).toContain("asr-map-br-occluded");
    expect(mapSrc).toContain('import "./views/map/map-mapbox.css";');

    const cssSrc = fs.readFileSync(
      path.join(ROOT, "src", "components", "views", "map", "map-mapbox.css"),
      "utf8",
    );
    expect(cssSrc).toContain(
      "#asr-map-container .mapboxgl-ctrl-bottom-left .mapboxgl-ctrl-attrib {\n  order: 2;\n}",
    );
    expect(cssSrc).toContain("#asr-map-container a.mapboxgl-ctrl-logo");
    expect(cssSrc).toContain("width: 70px;");
    expect(cssSrc).not.toMatch(
      /#asr-map-container[^{]*\.mapboxgl-ctrl-(?:logo|attrib)[^{]*\{[^}]*transform:\s*scale\(/,
    );
    expect(cssSrc).toContain(
      "#asr-map-container.asr-map-street-scale:not(.asr-map-br-occluded) .mapboxgl-ctrl-scale",
    );
  });

  it("supports 1:1 pixel modulo ticker scrubbing, iOS-safe touch vs desktop flick physics, and eliminates sticky focus-within/touch-hover freezes [SPEED-137]", async () => {
    const {
      DRAG_THRESHOLD_PX,
      FLICK_DECAY_TAU_MS,
      TOUCH_FLICK_DECAY_TAU_MS,
      TOUCH_FLICK_MAX_VELOCITY_PX_PER_MS,
      SCROLL_SPEED_PX_PER_SEC,
      wrapMarqueeOffsetPx,
      scrubMarqueeOffsetPx,
      wrapMarqueeTime,
      computeMarqueeDurationMs,
      scrubMarqueeTimeByPixels,
      classifyTickerDragStep,
      computePointerFlickVelocity,
    } = await import("../../components/common/ASRLiveTicker");

    expect(SCROLL_SPEED_PX_PER_SEC).toBe(54);
    expect(DRAG_THRESHOLD_PX).toBe(7);
    expect(FLICK_DECAY_TAU_MS).toBe(520);
    expect(TOUCH_FLICK_DECAY_TAU_MS).toBe(400);
    expect(TOUCH_FLICK_MAX_VELOCITY_PX_PER_MS).toBe(1.65);

    // 2700px single set @ 54px/s -> 50,000ms loop duration
    const setWidth = 2700;
    const durationMs = computeMarqueeDurationMs(setWidth);
    expect(durationMs).toBe(50_000);
    expect(computeMarqueeDurationMs(100)).toBe(12_000);

    // 1:1 direct pixel offset modulo math (eliminates WebKit WAAPI currentTime/playbackRate desync)
    expect(wrapMarqueeOffsetPx(-108, setWidth)).toBe(2592);
    expect(wrapMarqueeOffsetPx(2800, setWidth)).toBe(100);
    expect(scrubMarqueeOffsetPx(54, 162, setWidth)).toBe(2592);
    expect(scrubMarqueeOffsetPx(2592, -270, setWidth)).toBe(162);

    // Euclidean modulo wraps negative rewind & multi-loop time cleanly into [0, durationMs)
    expect(wrapMarqueeTime(-2_000, 50_000)).toBe(48_000);
    expect(wrapMarqueeTime(160_000, 50_000)).toBe(10_000);
    expect(scrubMarqueeTimeByPixels(1_000, 162, setWidth, durationMs)).toBeCloseTo(
      48_000,
      5,
    );
    expect(
      scrubMarqueeTimeByPixels(48_000, -270, setWidth, durationMs),
    ).toBeCloseTo(3_000, 5);

    // Slop & vertical-scroll disambiguation for touch
    expect(classifyTickerDragStep(4, 3)).toBe("pending");
    expect(classifyTickerDragStep(5, -12)).toBe("vertical");
    expect(classifyTickerDragStep(-10, 4)).toBe("horizontal");

    // Desktop mouse flick velocity applies 1.25x release boost, preserves sweep momentum across physical
    // mouse-unclick slowdown and micro-recoil, ignores intentional park, and clamps spikes to 4.5 px/ms
    expect(
      computePointerFlickVelocity(
        [
          { x: 200, t: 100 },
          { x: 140, t: 140 },
        ],
        150,
        "mouse",
      ),
    ).toBeCloseTo(-1.5 * 1.25, 5);

    const mouseThrowVx = computePointerFlickVelocity(
      [
        { x: 100, t: 100 },
        { x: 260, t: 180 },
        { x: 263, t: 210 },
      ],
      260,
      "mouse",
    );
    expect(mouseThrowVx).toBeGreaterThan(2.0);

    // Desktop mouse microswitch / MacBook Force-Touch unclick recoil (-3px opposite recoil + 100ms unclick dwell)
    const recoilMouseThrowVx = computePointerFlickVelocity(
      [
        { x: 100, t: 100 },
        { x: 280, t: 180 },
        { x: 277, t: 210 },
      ],
      310,
      "mouse",
    );
    expect(recoilMouseThrowVx).toBeGreaterThan(2.2);

    // Genuine >= 8px direction reversal before release flips throw direction cleanly
    const reversedThrowVx = computePointerFlickVelocity(
      [
        { x: 100, t: 100 },
        { x: 280, t: 180 },
        { x: 255, t: 220 },
      ],
      240,
      "mouse",
    );
    expect(reversedThrowVx).toBeLessThan(-0.5);

    // Intentional drag-and-park with slow tail creep (< 0.04 px/ms over tail >= 85ms) drops dead in place
    expect(
      computePointerFlickVelocity(
        [
          { x: 100, t: 0 },
          { x: 260, t: 60 },
          { x: 261, t: 180 },
        ],
        200,
        "mouse",
      ),
    ).toBe(0);

    expect(
      computePointerFlickVelocity(
        [
          { x: 200, t: 100 },
          { x: 140, t: 140 },
        ],
        380,
        "mouse",
      ),
    ).toBe(0);
    expect(
      computePointerFlickVelocity(
        [
          { x: 0, t: 100 },
          { x: 500, t: 110 },
        ],
        112,
        "mouse",
      ),
    ).toBe(4.5);

    // iPhone PWA capacitive touch physics:
    // 1) Coalesced early 12ms touch spike (-42px in 12ms = -3.5 px/ms) followed by a controlled slow thumb drag
    //    (-12px over final 60ms = -0.20 px/ms) MUST follow the gentle -0.20 px/ms tail (never rocket at -3.5 px/ms)
    const controlledIphoneDragVx = computePointerFlickVelocity(
      [
        { x: 240, t: 100 },
        { x: 198, t: 112 },
        { x: 190, t: 142 },
        { x: 186, t: 172 },
      ],
      180,
      "touch",
    );
    expect(controlledIphoneDragVx).toBeCloseTo(-12 / 60, 2);
    expect(Math.abs(controlledIphoneDragVx)).toBeLessThan(0.35);

    // 2) Slowing thumb to a stop (< 0.08 px/ms) or holding > 90ms before lift on touch drops dead at 0
    expect(
      computePointerFlickVelocity(
        [
          { x: 240, t: 100 },
          { x: 190, t: 120 },
          { x: 188, t: 175 },
        ],
        182,
        "touch",
      ),
    ).toBe(0);
    expect(
      computePointerFlickVelocity(
        [
          { x: 240, t: 100 },
          { x: 160, t: 145 },
        ],
        250,
        "touch",
      ),
    ).toBe(0);

    // 3) Hard intentional iPhone thumb flick clamps cleanly to TOUCH_FLICK_MAX_VELOCITY_PX_PER_MS (1.65 px/ms)
    expect(
      computePointerFlickVelocity(
        [
          { x: 320, t: 100 },
          { x: 80, t: 140 },
        ],
        148,
        "touch",
      ),
    ).toBe(-1.65);

    const tickerSrc = fs.readFileSync(
      path.join(ROOT, "src", "components", "common", "ASRLiveTicker.tsx"),
      "utf8",
    );
    expect(tickerSrc).toContain("subscribeModalStack");
    expect(tickerSrc).toContain("hasActiveModal");
    expect(tickerSrc).not.toContain("triggerTouchPause");
    expect(tickerSrc).not.toContain("useLocation");
    expect(tickerSrc).not.toContain("track.animate(");
    expect(tickerSrc).toContain("blurOnPointerActivation");
    expect(tickerSrc).toContain("onClickCapture={handleRegionClickCapture}");
    expect(tickerSrc).toContain('window.addEventListener("pointermove", onWinMove)');
    expect(tickerSrc).toContain('el.addEventListener("touchmove", handleTouchMove, { passive: false })');

    const cssSrc = fs.readFileSync(
      path.join(ROOT, "src", "index.css"),
      "utf8",
    );
    expect(cssSrc).not.toContain(".asr-marquee-region:focus-within");
    expect(cssSrc).toContain(".asr-marquee-region:has(:focus-visible)");
    expect(cssSrc).toContain("@media (hover: hover) and (pointer: fine)");
  });

  it("[SPEED-167] hardens Linux CI Chrome launch against D-Bus timeouts, supports HTTP 206/HEAD in e2e-smoke.mjs, and prevents All-Time LQ leakage onto 0-run new-season OG cards", async () => {
    const os = await import("node:os");
    const e2e = (await import("../../../scripts/e2e-smoke.mjs")) as unknown as {
      NO_DBUS_UNIX_ADDRESS: string;
      HEADLESS_CHROMIUM_ARGS: string[];
      buildHeadlessLaunchEnv: (
        baseEnv?: Record<string, string | undefined>,
        platform?: string,
      ) => Record<string, string>;
      launchChromiumWithRetry: (
        chromium: {
          launch: (opts: Record<string, unknown>) => Promise<unknown>;
        },
        opts?: Record<string, unknown>,
      ) => Promise<unknown>;
      startStaticDistServer: (distDir: string) => Promise<{
        server: { close: (cb: () => void) => void };
        url: string;
      }>;
    };

    const linuxEnv = e2e.buildHeadlessLaunchEnv(
      { PATH: "/usr/bin", DBUS_SESSION_BUS_ADDRESS: "/dev/null", EMPTY: undefined },
      "linux",
    );
    expect(linuxEnv.DBUS_SESSION_BUS_ADDRESS).toBe(e2e.NO_DBUS_UNIX_ADDRESS);
    expect(linuxEnv.DBUS_SYSTEM_BUS_ADDRESS).toBe(e2e.NO_DBUS_UNIX_ADDRESS);
    expect("EMPTY" in linuxEnv).toBe(false);

    const darwinEnv = e2e.buildHeadlessLaunchEnv({ PATH: "/usr/bin" }, "darwin");
    expect(darwinEnv.DBUS_SESSION_BUS_ADDRESS).toBeUndefined();

    let attempts = 0;
    const seenOpts: Array<Record<string, unknown>> = [];
    const fakeBrowser = { connected: true };
    const launched = await e2e.launchChromiumWithRetry(
      {
        launch: async (opts) => {
          attempts++;
          seenOpts.push(opts);
          if (attempts < 2) {
            throw new Error("browserType.launch: Timeout 15000ms exceeded.");
          }
          return fakeBrowser;
        },
      },
      {
        executablePath: "/usr/bin/google-chrome-stable",
        retryDelayMs: 0,
        sleepFn: async () => {},
      },
    );
    expect(launched).toBe(fakeBrowser);
    expect(attempts).toBe(2);
    expect(seenOpts[0].timeout).toBe(45_000);
    expect(seenOpts[0].executablePath).toBe("/usr/bin/google-chrome-stable");

    await expect(
      e2e.launchChromiumWithRetry(
        {
          launch: async () => {
            throw new Error("persistent launch failure");
          },
        },
        { maxAttempts: 2, retryDelayMs: 0, sleepFn: async () => {} },
      ),
    ).rejects.toThrow("persistent launch failure");

    const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), "asr-e2e-range-"));
    fs.writeFileSync(path.join(tmpDist, "index.html"), "<!doctype html><html>OK</html>");
    fs.writeFileSync(path.join(tmpDist, "clip.mp4"), "0123456789ABCDEF");
    const srv = await e2e.startStaticDistServer(tmpDist);
    try {
      const rangeRes = await fetch(`${srv.url}/clip.mp4`, {
        headers: { Range: "bytes=2-5" },
      });
      expect(rangeRes.status).toBe(206);
      expect(rangeRes.headers.get("content-range")).toBe("bytes 2-5/16");
      expect(await rangeRes.text()).toBe("2345");

      const badRange = await fetch(`${srv.url}/clip.mp4`, {
        headers: { Range: "bytes=99-120" },
      });
      expect(badRange.status).toBe(416);

      const headRes = await fetch(`${srv.url}/clip.mp4`, { method: "HEAD" });
      expect(headRes.status).toBe(200);
      expect(headRes.headers.get("content-length")).toBe("16");
      expect(await headRes.text()).toBe("");
    } finally {
      await new Promise<void>((resolve) => srv.server.close(resolve));
      fs.rmSync(tmpDist, { recursive: true, force: true });
    }

    // 2027 Season rollover: an athlete with 2026 All-Time runs and 0 runs in 2027
    // must show 0.00 LQ + UR on ?eventType=2027 / ?eventType=season instead of leaking 100.00 All-Time LQ
    const state2027 = computeAllState({
      rM: [
        "Rank,Player,Country,Location,Gym,Points,LQ,Courses,Runs,Wins",
        "1,Alice Alpha,USA,Denver,Apex Denver,100,100,1,1,1",
      ].join("\n"),
      rF: "",
      rLive: [
        "Date,Athlete,Gender,Course,Result,Video",
        "2026-06-01,Alice Alpha,M,Tivoli,11.50,https://youtu.be/aaa11111111",
      ].join("\n"),
      rSet: [
        "Course,Country,City,2026?,All-Time?",
        "Tivoli,USA,Denver,2027,YES",
      ].join("\n"),
      hasTotalError: false,
      hasPartialError: false,
      seasonYear: 2027,
    }) as unknown as ComputedASRState;

    expect(state2027.cMet["TIVOLI"]?.is2026Course).toBe(true);
    const metaSeasonZeroRuns = resolvePageMeta(
      state2027,
      "/players/alice-alpha",
      new URLSearchParams("eventType=season"),
    );
    expect(metaSeasonZeroRuns.ogEyebrow).toBe(`${ACTIVE_SEASON_LABEL} SEASON`);
    expect(metaSeasonZeroRuns.description).toContain("0.00 LQ");
    expect(metaSeasonZeroRuns.description).toContain("Rank: UR");
    expect(metaSeasonZeroRuns.ogStats?.[0]).toEqual({ value: "0.00", label: "LQ" });

    const metaCourseSeason = resolvePageMeta(
      state2027,
      "/courses/tivoli",
      new URLSearchParams("eventType=season"),
    );
    expect(metaCourseSeason.ogEyebrow).toBe(`${ACTIVE_SEASON_LABEL} COURSE`);
    expect(metaCourseSeason.ogStats?.[0]?.label).toBe(`${ACTIVE_SEASON_LABEL} (M)`);
  });

  it("[SPEED-170] unifies 2027+ season course eligibility, preserves activeSeasonYear across snapshots, and promotes spaceless live-feed names in a single pass", () => {
    const rM = [
      "Rank,Player,Country,Location,Gym,Instagram,Points,LQ,Courses,Runs,Wins",
      "1,RyanFord,USA,Denver,Apex Denver,@ryanford_pk,100,100,1,1,1",
    ].join("\n");
    const rSet = [
      "Course,Country,City,2026?,2027?,All-Time?,Lead Setter",
      "Civic Center,USA,Denver,NO,,YES,Ryan Ford",
      "Retired Spot,USA,Denver,YES,NO,YES,Alice Alpha",
    ].join("\n");
    const rLive = [
      "Date,Athlete,Gender,Course,Result,Video",
      "2027-02-14,RyanFord,M,Civic Center,12.34,https://youtu.be/bbb22222222",
      "2027-02-14,Alice Alpha,M,Retired Spot,10.00,https://youtu.be/ccc33333333",
    ].join("\n");

    const state2026 = computeAllState({
      rM,
      rF: "",
      rLive,
      rSet,
      hasTotalError: false,
      hasPartialError: false,
      seasonYear: 2026,
    }) as unknown as ComputedASRState;
    expect(state2026.activeSeasonYear).toBe(2026);
    expect(state2026.cMet["CIVIC CENTER"]?.is2026Course).toBe(false);
    expect(state2026.cMet["RETIRED SPOT"]?.is2026Course).toBe(true);

    const state2027 = computeAllState({
      rM,
      rF: "",
      rLive,
      rSet,
      hasTotalError: false,
      hasPartialError: false,
      seasonYear: 2027,
    }) as unknown as ComputedASRState;
    expect(state2027.activeSeasonYear).toBe(2027);
    expect(state2027.cMet["CIVIC CENTER"]?.is2026Course).toBe(true);
    expect(
      state2027.courseList_2026?.some((c) => c.name === "CIVIC CENTER"),
    ).toBe(true);
    expect(state2027.cMet["RETIRED SPOT"]?.is2026Course).toBe(false);
    expect(
      state2027.courseList_2026?.some((c) => c.name === "RETIRED SPOT"),
    ).toBe(false);

    // Single-pass upfront displayNameHints promotion from SET LIST Lead Setter while preserving @igHandle searchKey
    expect(state2027.dnMap["ryanford"]).toBe("Ryan Ford");
    expect(state2027.atMet["ryanford"]?.name).toBe("Ryan Ford");
    expect(state2027.atMet["ryanford"]?.searchKey).toContain("ryan ford");
    expect(state2027.atMet["ryanford"]?.searchKey).toContain("ryanford_pk");
    expect(
      state2027.courseRunsHistory?.["CIVIC CENTER"]?.[0]?.athlete,
    ).toBe("Ryan Ford");
    expect(
      state2027.recentFeed?.find(
        (f) => f.courseName?.toUpperCase() === "CIVIC CENTER",
      )?.name,
    ).toBe("Ryan Ford");

    // Snapshot round-trip preserves activeSeasonYear
    const hydratedFull = hydrateSnapshot(dehydrateSnapshot(state2027));
    expect(hydratedFull.activeSeasonYear).toBe(2027);
    const hydratedDir = hydrateDirectorySnapshot(
      serializeDirectorySnapshot(state2027),
    );
    expect(hydratedDir.activeSeasonYear).toBe(2027);
  });
});


