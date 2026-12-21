import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  parseCommittedOffsetFromRange,
  parseDriveChunkResponse,
} from "../use-direct-video-upload";
import { escapeHtml, deriveDatasetLastmod, buildSitemapXml } from "../asr-seo";
import { safeDecodeSegment } from "../asr-utils";
import { isKnownAppRoute } from "../../meta-injector";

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
