import { describe, expect, it } from "vitest";
import { splitLocationParts } from "../../components/common/ASRSubmitModal";
import {
  DEFAULT_PROPOSED_COURSE_LEVEL,
  LEVEL_TIER_PRESETS,
  normalizeProposedCourseLevel,
  normalizeProposedCourseRatingString,
} from "../../components/common/submit/types";
import { processLiveFeedData, processSetListData } from "../asr-data";
import { cleanNumeric, normalizeName } from "../asr-utils";
import { buildProductionCsp, isPrivateOrLoopbackHost } from "../server-utils";
import {
  __resetSubmitCapabilitiesCacheForTests,
  checkRunTimeAgainstClipDuration,
  computeRunIncentivePreview,
  createSubmissionId,
  extractCoordsFromMapsUrl,
  findNearbyCourses,
  getCachedSubmitCapabilities,
  getSubmitRequestTimeoutMs,
  hasCommaSeparatedToken,
  matchesCourseReceipt,
  parseAndValidateRunTime,
  resolveReceiptStatus,
  sanitizeSheetCell,
  summarizeReceipts,
  toggleCommaSeparatedToken,
  validateAndNormalizeVideoUrl,
  type LocalSubmissionReceipt,
} from "../submission-utils";
import {
  parseIso6709Coords,
  parseMp4MoovMetadata,
  snapDetectedVideoFps,
} from "../video-metadata";

describe("Speed Run In-App Video Submission Pipeline", () => {
  describe("cleanNumeric formula-safe pending/rejected isolation", () => {
    it("returns null for pending and rejected time cells while parsing verified decimals", () => {
      expect(cleanNumeric("⏳ 14.20")).toBeNull();
      expect(cleanNumeric("❌ 14.20")).toBeNull();
      expect(cleanNumeric("PENDING 14.20")).toBeNull();
      expect(cleanNumeric("REJECTED 14.20")).toBeNull();
      expect(cleanNumeric("14.20")).toBeCloseTo(14.2, 5);
      expect(cleanNumeric(14.2)).toBeCloseTo(14.2, 5);
    });
  });

  describe("processSetListData & processLiveFeedData pending/rejected gating", () => {
    it("gates PENDING courses and ⏳/❌ runs out of leaderboards while recording CRS-* and RUN-* statuses", () => {
      const setsCsv = [
        "Course,Open?,2026?,All-Time?,City,Country,Coordinates,Rating,Type,Start,Leads,Course rules,Run ID",
        "APEX DENVER SPRINT,YES,YES,YES,Denver,USA,\"39.739200, -104.990300\",55,Street,open,Ryan Ford,https://youtu.be/dQw4w9WgXcQ,",
        "RED ROCKS DEMO (PENDING),PENDING,PENDING,PENDING,Morrison,USA,\"39.665400, -105.205700\",88,Park,open,Ryan Ford,https://drive.google.com/file/d/1234567890abcdef/view,CRS-DEMO22",
        "CIVIC RAIL SPRINT (PENDING),PENDING,PENDING,PENDING,Denver,USA,\"39.739500, -104.988900\",65,Street,open,Taylor Carpenter,https://youtu.be/abcdefghijk,CRS-OFFC11",
        "APPROVED DEMO PARK,YES,YES,YES,Boulder,USA,\"40.015000, -105.270500\",25,Park,open,Ryan Ford,https://youtu.be/11223344556,CRS-DEMO99",
      ].join("\n");

      const setStatuses: Record<string, import("../../types").SubmissionStatusEntry> = {};
      const courseMap = processSetListData(setsCsv, setStatuses);

      // Pending courses are excluded from live directory
      expect(courseMap["APEX DENVER SPRINT"]).toBeDefined();
      expect(courseMap["APPROVED DEMO PARK"]).toBeDefined();
      expect(courseMap["RED ROCKS DEMO"]).toBeUndefined();
      expect(courseMap["RED ROCKS DEMO (PENDING)"]).toBeUndefined();
      expect(courseMap["CIVIC RAIL SPRINT"]).toBeUndefined();

      // CRS-* statuses are captured from SETS Col AM
      expect(setStatuses["CRS-DEMO22"]?.status).toBe("pending");
      expect(setStatuses["CRS-OFFC11"]?.status).toBe("pending");
      expect(setStatuses["CRS-DEMO99"]?.status).toBe("approved");

      const liveCsv = [
        "Date,Course,Player,Time,Division,Event,Video Proof,Run ID,Status,Review Note",
        "2026-05-01,APEX DENVER SPRINT,Ben Jenkin,12.50,M,2026,https://youtu.be/aaaaaaaaaaa,,✅,",
        "2026-05-02,APEX DENVER SPRINT,Joey Adrian,⏳ 11.80,M,2026,https://youtu.be/bbbbbbbbbbb,RUN-PEND01,⏳,",
        "2026-05-03,APEX DENVER SPRINT,Olof Wood,❌ 12.10,M,2026,https://youtu.be/ccccccccccc,RUN-REJC02,❌,Start foot touch out of frame",
        "2026-05-04,CIVIC RAIL SPRINT (PENDING),Taylor Carpenter,⏳ 15.40,M,2026,https://youtu.be/abcdefghijk,CRS-OFFC11,⏳,",
        "2026-05-05,APEX DENVER SPRINT,Leon Gomez,12.95,M,2026,https://youtu.be/ddddddddddd,RUN-APPR03,✅,+0.10s angle penalty applied",
      ].join("\n");

      const live = processLiveFeedData(liveCsv, {}, courseMap, setStatuses);

      // Only verified runs (Ben 12.50 & Leon 12.95) enter leaderboards; Joey's pending 11.80 & Olof's rejected 12.10 stay isolated
      const denverBoardM = live.allTimeLeaderboards.M["APEX DENVER SPRINT"];
      expect(denverBoardM).toBeDefined();
      expect(denverBoardM[normalizeName("Ben Jenkin")]).toBeCloseTo(12.5, 5);
      expect(denverBoardM[normalizeName("Leon Gomez")]).toBeCloseTo(12.95, 5);
      expect(denverBoardM[normalizeName("Joey Adrian")]).toBeUndefined();
      expect(denverBoardM[normalizeName("Olof Wood")]).toBeUndefined();

      // Pending course does not leak into leaderboards
      expect(live.allTimeLeaderboards.M["CIVIC RAIL SPRINT"]).toBeUndefined();
      expect(live.allTimeLeaderboards.M["CIVIC RAIL SPRINT (PENDING)"]).toBeUndefined();

      // Submission statuses preserve claimed pending times, official notes, and demo-only CRS-* statuses
      expect(live.submissionStatuses["RUN-PEND01"]).toMatchObject({
        status: "pending",
        course: "APEX DENVER SPRINT",
        timeSec: 11.8,
      });
      expect(live.submissionStatuses["RUN-REJC02"]).toMatchObject({
        status: "rejected",
        note: "Start foot touch out of frame",
        timeSec: 12.1,
      });
      expect(live.submissionStatuses["RUN-APPR03"]).toMatchObject({
        status: "approved",
        note: "+0.10s angle penalty applied",
        timeSec: 12.95,
      });
      // Official 1st Run CRS-* stays pending while SETS course is still PENDING
      expect(live.submissionStatuses["CRS-OFFC11"]?.status).toBe("pending");
      // Unofficial Demo CRS-* (no LIVE row at all) stays tracked from SETS!
      expect(live.submissionStatuses["CRS-DEMO22"]?.status).toBe("pending");
      expect(live.submissionStatuses["CRS-DEMO99"]?.status).toBe("approved");
    });
  });

  describe("parseAndValidateRunTime & video URL normalization", () => {
    it("enforces 0.50s – 600.00s bounds and exact 2-decimal formatting", () => {
      expect(parseAndValidateRunTime("14.2")).toEqual({
        ok: true,
        seconds: 14.2,
        formatted: "14.20",
      });
      expect(parseAndValidateRunTime("0.49").ok).toBe(false);
      expect(parseAndValidateRunTime("600.01").ok).toBe(false);
      expect(parseAndValidateRunTime("⏳ 14.20").ok).toBe(false);
    });

    it("normalizes YouTube, Shorts, Vimeo, Instagram, Google Drive, and R2 URLs while rejecting TikTok", () => {
      const yt = validateAndNormalizeVideoUrl(
        "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m15s",
      );
      expect(yt.ok && yt.normalizedUrl).toBe("https://youtu.be/dQw4w9WgXcQ?t=75");

      const shorts = validateAndNormalizeVideoUrl(
        "https://youtube.com/shorts/dQw4w9WgXcQ?feature=share",
      );
      expect(shorts.ok && shorts.normalizedUrl).toBe(
        "https://www.youtube.com/shorts/dQw4w9WgXcQ",
      );

      const drive = validateAndNormalizeVideoUrl(
        "https://drive.google.com/file/d/1EPR8ZK09w8PtZ9XrC7N7lW7P8nPJ-anN/view?usp=sharing",
      );
      expect(drive.ok && drive.normalizedUrl).toBe(
        "https://drive.google.com/file/d/1EPR8ZK09w8PtZ9XrC7N7lW7P8nPJ-anN/view",
      );

      const r2 = validateAndNormalizeVideoUrl(
        "https://media.apexspeedrun.com/submissions/2026-12/denver_ben_a1b2c3d4e5.mp4",
        undefined,
        "https://media.apexspeedrun.com",
      );
      expect(r2.ok && r2.platform).toBe("upload");

      const tiktok = validateAndNormalizeVideoUrl("https://www.tiktok.com/@user/video/12345");
      expect(tiktok.ok).toBe(false);
    });
  });

  describe("Geo helpers, MP4 header metadata sniffer, receipts & security guards", () => {
    it("extracts coordinates from Google Maps URLs and splits City/State/Country strings", () => {
      const bang = extractCoordsFromMapsUrl(
        "https://www.google.com/maps/place/Spot/@39.73,104.99,17z/data=!3d39.739212!4d-104.990345",
      );
      expect(bang).toEqual({
        lat: 39.739212,
        lng: -104.990345,
        formatted: "39.739212, -104.990345",
      });

      expect(splitLocationParts("Denver, Colorado, United States")).toEqual({
        city: "Denver",
        stateProv: "Colorado",
        country: "United States",
      });
      expect(splitLocationParts("Paris, France")).toEqual({
        city: "Paris",
        stateProv: "",
        country: "France",
      });
    });

    it("parses ISO 6709 GPS and QuickTime mvhd creation date from MP4 moov buffer", () => {
      expect(parseIso6709Coords("+39.7392-104.9903+1609.000/")).toEqual({
        lat: 39.7392,
        lng: -104.9903,
      });

      // Synthesize minimal moov -> mvhd (v0) + udta -> ©xyz atom buffer
      const buf = new ArrayBuffer(96);
      const view = new DataView(buf);
      const bytes = new Uint8Array(buf);
      const writeStr = (offset: number, s: string) => {
        for (let i = 0; i < s.length; i++) bytes[offset + i] = s.charCodeAt(i);
      };

      // moov (88 bytes)
      view.setUint32(0, 88, false);
      writeStr(4, "moov");
      // mvhd (32 bytes) at offset 8
      view.setUint32(8, 32, false);
      writeStr(12, "mvhd");
      view.setUint8(16, 0); // version 0
      const targetUnixSec = Math.floor(Date.UTC(2026, 4, 15, 18, 0, 0) / 1000);
      view.setUint32(20, targetUnixSec + 2082844800, false);

      // ©xyz (48 bytes) at offset 40
      view.setUint32(40, 48, false);
      bytes[44] = 0xa9;
      writeStr(45, "xyz");
      writeStr(48, "+39.7392-104.9903/");

      const extracted = parseMp4MoovMetadata(buf);
      expect(extracted.recordedDate).toMatch(/^2026-05-1[456]$/);
      expect(extracted.coords).toEqual({ lat: 39.7392, lng: -104.9903 });
    });

    it("resolves receipt statuses for timed runs and Unofficial Demo courses and neutralizes formula injection", () => {
      expect(createSubmissionId("run")).toMatch(/^RUN-[A-Z0-9]{6}$/);
      expect(createSubmissionId("course")).toMatch(/^CRS-[A-Z0-9]{6}$/);
      expect(sanitizeSheetCell("=IMPORTXML(\"https://evil.tld\")")).toBe(
        "'=IMPORTXML(\"https://evil.tld\")",
      );

      const demoReceipt: LocalSubmissionReceipt = {
        runId: "CRS-DEMO99",
        kind: "course",
        courseRunMode: "demo",
        courseName: "APPROVED DEMO PARK (PENDING)",
        playerName: "Ryan Ford",
        division: "M",
        runTimeSec: null,
        date: "2026-05-10",
        videoUrl: "https://youtu.be/11223344556",
        submittedAt: Date.now(),
      };
      expect(matchesCourseReceipt(demoReceipt, "APPROVED DEMO PARK")).toBe(true);

      const summary = summarizeReceipts(
        [demoReceipt],
        {},
        {},
        { M: {}, F: {} },
        {
          "APPROVED DEMO PARK": {
            name: "APPROVED DEMO PARK",
            parsedCoords: [40.015, -105.2705],
          } as import("../../types").CourseData,
        },
      );
      expect(summary.approved).toBe(1);
      expect(resolveReceiptStatus(demoReceipt, { "CRS-DEMO99": { status: "rejected", note: "Pin start block" } }).state).toBe("rejected");

      const nearby = findNearbyCourses(
        40.01505,
        -105.2705,
        [
          {
            name: "APPROVED DEMO PARK",
            parsedCoords: [40.015, -105.2705],
          } as import("../../types").CourseData,
        ],
        100,
      );
      expect(nearby).toHaveLength(1);
    });

    it("blocks private/loopback SSRF hosts and includes direct-upload origins in production CSP", () => {
      expect(isPrivateOrLoopbackHost("127.0.0.1")).toBe(true);
      expect(isPrivateOrLoopbackHost("169.254.169.254")).toBe(true);
      expect(isPrivateOrLoopbackHost("10.0.0.5")).toBe(true);
      expect(isPrivateOrLoopbackHost("::1")).toBe(true);
      expect(isPrivateOrLoopbackHost("maps.google.com")).toBe(false);

      const csp = buildProductionCsp([], {
        apiOrigin: "https://api.apexspeedrun.com",
      });
      expect(csp).toContain("https://www.googleapis.com");
      expect(csp).toContain("https://*.r2.cloudflarestorage.com");
      expect(csp).toContain("https://api.apexspeedrun.com");
    });
  });

  describe("Submission UX polish helpers (incentive preview, clip duration guard, DNA chips, 3+3 rating)", () => {
    it("computes Men (<9/<8/<7) and Women (<11/<10/<9) speed fires and exact 2-decimal Contribution Coin deltas", () => {
      // Men first clear + new CR under 7s -> 🔥🔥🔥 + +0.20 🪙
      expect(
        computeRunIncentivePreview({
          seconds: 6.85,
          division: "M",
          hadPriorRun: false,
          alreadyHeldCr: false,
          isProjectedCr: true,
        }),
      ).toEqual({
        fireCount: 3,
        fireEmojis: "🔥🔥🔥",
        coinDelta: 0.2,
        formattedCoinDelta: "+0.20",
      });

      // Women rerun beating own existing CR at 9.40s -> 🔥🔥 + 0.00 🪙
      expect(
        computeRunIncentivePreview({
          seconds: 9.4,
          division: "F",
          hadPriorRun: true,
          alreadyHeldCr: true,
          isProjectedCr: true,
        }),
      ).toEqual({
        fireCount: 2,
        fireEmojis: "🔥🔥",
        coinDelta: 0,
        formattedCoinDelta: null,
      });

      // Women first clear without CR at 10.75s -> 🔥 + +0.10 🪙
      expect(
        computeRunIncentivePreview({
          seconds: 10.75,
          division: "F",
          hadPriorRun: false,
          isProjectedCr: false,
        }),
      ).toEqual({
        fireCount: 1,
        fireEmojis: "🔥",
        coinDelta: 0.1,
        formattedCoinDelta: "+0.10",
      });
    });

    it("detects decimal-omission typos when runTimeSec exceeds local clip duration and offers 2-decimal suggestion", () => {
      expect(checkRunTimeAgainstClipDuration(14.2, 18.4)).toEqual({
        mismatch: false,
      });
      // Within 0.50s grace tolerance
      expect(checkRunTimeAgainstClipDuration(18.75, 18.4)).toEqual({
        mismatch: false,
      });
      // Forgotten decimal: 142 on an 18.40s clip -> suggests "14.20"
      expect(checkRunTimeAgainstClipDuration(142, 18.4)).toEqual({
        mismatch: true,
        clipDurationFormatted: "18.40",
        suggestedDecimal: "14.20",
      });
      // Forgotten decimal (hundredths): 1425 on an 18.40s clip -> suggests "14.25"
      expect(checkRunTimeAgainstClipDuration(1425, 18.4)).toEqual({
        mismatch: true,
        clipDurationFormatted: "18.40",
        suggestedDecimal: "14.25",
      });
    });

    it("toggles canonical Course DNA tokens case-insensitively while preserving custom entries", () => {
      let val = "Sandstone";
      val = toggleCommaSeparatedToken(val, "Concrete");
      expect(val).toBe("Sandstone, Concrete");
      expect(hasCommaSeparatedToken(val, "concrete")).toBe(true);

      val = toggleCommaSeparatedToken(val, "CONCRETE");
      expect(val).toBe("Sandstone");
      expect(hasCommaSeparatedToken(val, "Concrete")).toBe(false);
    });

    it("normalizes 1–100 proposed course levels across all 5 tier presets and migrates legacy emoji drafts", () => {
      expect(DEFAULT_PROPOSED_COURSE_LEVEL).toBe("50");
      expect(LEVEL_TIER_PRESETS.map((t) => t.label)).toEqual([
        "ENTRY",
        "CORE",
        "SOLID",
        "HARD",
        "APEX",
      ]);
      for (const preset of LEVEL_TIER_PRESETS) {
        expect(normalizeProposedCourseLevel(String(preset.midpoint))).toBe(
          preset.midpoint,
        );
      }
      expect(normalizeProposedCourseLevel("9")).toBe(9);
      expect(normalizeProposedCourseLevel("100")).toBe(100);
      expect(normalizeProposedCourseRatingString("")).toBe("50");
      expect(normalizeProposedCourseRatingString("🔵")).toBe("55");
      expect(normalizeProposedCourseRatingString("⚫➕")).toBe("96");
    });

    it("defaults unhydrated submit capabilities optimistically to directUpload: true and enforces cold-start-tolerant timeouts", () => {
      __resetSubmitCapabilitiesCacheForTests();
      try {
        window.localStorage?.removeItem("asr_speed_submit_capabilities_v1");
      } catch {
        // ignore in node environment without localStorage
      }
      const initial = getCachedSubmitCapabilities();
      expect(initial.isHydrated).toBe(false);
      expect(initial.capabilities.directUpload).toBe(true);
      expect(getSubmitRequestTimeoutMs()).toBeGreaterThanOrEqual(55_000);
      expect(getSubmitRequestTimeoutMs(18_000)).toBeGreaterThanOrEqual(55_000);
    });

    it("enforces zero text truncation on SubmitConfirmation, cohesive receipt isolation header + separate Skool card, labeled Date + Optional row without Today/Yest buttons, and QuickFrameTimerMarks handoff", async () => {
      const fs = await import("node:fs");
      const path = await import("node:path");
      const readSrc = (rel: string) =>
        fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");

      const confirmationSrc = readSrc(
        "src/components/common/submit/SubmitConfirmation.tsx",
      );
      expect(confirmationSrc).not.toMatch(/\btruncate\b/);
      expect(confirmationSrc).not.toMatch(/\bline-clamp-/);
      expect(confirmationSrc).not.toContain("SKOOL_AUDIT");
      expect(confirmationSrc).toContain("CONFIG.SKOOL_LINK");
      expect(confirmationSrc).toContain(
        "Saved to the ASR master ledger, isolated from live leaderboards until verified. Track run status on Home.",
      );
      expect(confirmationSrc).toContain("JOIN APEX PARKOUR SKOOL APP");
      expect(confirmationSrc).toContain(
        "ASR worldwide community forums, training programs, live calls, and more!",
      );
      // Master-ledger isolation status must sit inside the receipt header BEFORE the external Skool card
      expect(
        confirmationSrc.indexOf("isolated from live leaderboards until verified"),
      ).toBeLessThan(confirmationSrc.indexOf("JOIN APEX PARKOUR SKOOL APP"));

      const videoProofSrc = readSrc(
        "src/components/common/submit/VideoProofField.tsx",
      );
      const runFormSrc = readSrc(
        "src/components/common/submit/SubmitRunForm.tsx",
      );
      const courseFormSrc = readSrc(
        "src/components/common/submit/SubmitCourseForm.tsx",
      );
      const submitModalSrc = readSrc(
        "src/components/common/ASRSubmitModal.tsx",
      );

      const pinPickerSrc = readSrc(
        "src/components/common/submit/CoursePinPicker.tsx",
      );

      expect(videoProofSrc).not.toContain("Uncut start");
      expect(videoProofSrc).toContain(
        "Camera roll MP4/MOV · Frame-accurate · {capabilities.maxMb}MB",
      );
      expect(videoProofSrc).not.toContain(
        'cn("text-[11px] truncate", bodyTextCls)',
      );

      expect(videoProofSrc).toContain(
        'placeholder="and/or paste a link to your clip here..."',
      );

      expect(runFormSrc).toContain("QuickFrameTimerModal");
      expect(runFormSrc).toContain(
        "`search ${courses} courses, ${cities} cities, & ${countries} countries`",
      );
      expect(pinPickerSrc).toContain('placeholder="search spot or paste Maps URL..."');
      expect(runFormSrc).toContain('type="date"');
      expect(runFormSrc).not.toContain("formatLocalYesterdayIsoDate");
      expect(runFormSrc).not.toContain(">\n          Today\n");
      expect(runFormSrc).not.toContain(">\n          Yest\n");
      expect(runFormSrc).not.toContain("optionalSummaryText");
      expect(runFormSrc).not.toContain('|| "Filmer, Shoes, & Camera"');
      expect(runFormSrc).not.toContain(">\n            Run Time\n");
      expect(runFormSrc).toContain(">\n            Time\n");
      expect(runFormSrc).not.toContain(">\n          Athlete\n");
      expect(runFormSrc).toContain(">\n          Player\n");
      expect(runFormSrc).toContain('placeholder="Player name"');
      expect(runFormSrc).toContain('aria-label="Optional: Camera person, Shoes, & Camera"');
      expect(runFormSrc).toContain(">Optional info<");
      expect(runFormSrc).toContain('placeholder="Camera person"');
      expect(runFormSrc).not.toContain('placeholder="Filmer"');
      expect(runFormSrc).not.toContain("Filmer (optional)");

      expect(courseFormSrc).toContain("QuickFrameTimerModal");
      expect(courseFormSrc).toContain('type="date"');
      expect(courseFormSrc).not.toContain("formatLocalYesterdayIsoDate");
      expect(courseFormSrc).not.toContain("1st Run Time");
      expect(courseFormSrc).toContain('placeholder="Player name"');
      expect(courseFormSrc).not.toContain(">\n                Distance, Surface, &amp; Filmer\n");
      expect(courseFormSrc).toContain(
        'aria-label="Optional: Distance, Surface, & Camera person"',
      );
      expect(courseFormSrc).toContain('placeholder="Camera person"');
      expect(courseFormSrc).toContain(">Optional info<");
      expect(courseFormSrc).not.toContain("Video Format");
      expect(courseFormSrc).not.toContain("TIMED 1ST RUN");
      expect(courseFormSrc).not.toContain("WALKTHROUGH DEMO");
      expect(courseFormSrc).toContain("Official Timed Run");
      expect(courseFormSrc).toContain('label="Video Proof"');

      const personInputSrc = readSrc(
        "src/components/common/submit/PersonAutocompleteInput.tsx",
      );
      expect(personInputSrc).toContain("isLockedSingle");
      expect(personInputSrc).toContain("Add another...");
      expect(personInputSrc).toContain("showAddCustomOption");
      expect(personInputSrc).toContain("Add &ldquo;{trimmedDraft}&rdquo;");

      expect(submitModalSrc).toContain("runTimingMarks");
      expect(submitModalSrc).toContain("courseTimingMarks");
      expect(submitModalSrc).toContain("completedReceiptImpact");
      expect(submitModalSrc).toContain("Enter the player's name.");

      const serverSrc = readSrc("server/routes/submit-routes.ts");
      const uploadHookSrc = readSrc("src/lib/use-direct-video-upload.ts");
      expect(serverSrc).toContain("preferDirectFirst: false");
      expect(serverSrc).toContain('redirect: "manual"');
      expect(uploadHookSrc).not.toContain("offset === 0 &&\n            err instanceof Error &&\n            err.message === \"NETWORK_ERROR\"");
      expect(uploadHookSrc).toContain("if (offset > 0 || end >= total)");
    });

    it("parses native clip FPS from MP4 video trak (mdhd + hdlr('vide') + stts) while ignoring audio tracks and snapping NTSC rates", () => {
      expect(snapDetectedVideoFps(23.976)).toBe(24);
      expect(snapDetectedVideoFps(29.97)).toBe(30);
      expect(snapDetectedVideoFps(59.94)).toBe(60);
      expect(snapDetectedVideoFps(119.88)).toBe(120);
      expect(snapDetectedVideoFps(240)).toBe(240);
      expect(snapDetectedVideoFps(0)).toBeUndefined();

      const concatBytes = (...chunks: Uint8Array[]): Uint8Array => {
        const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
        const out = new Uint8Array(total);
        let offset = 0;
        for (const c of chunks) {
          out.set(c, offset);
          offset += c.byteLength;
        }
        return out;
      };

      const buildBox = (type: string, payload: Uint8Array): Uint8Array => {
        const box = new Uint8Array(8 + payload.byteLength);
        const dv = new DataView(box.buffer);
        dv.setUint32(0, box.byteLength, false);
        for (let i = 0; i < 4; i++) {
          box[4 + i] = type.charCodeAt(i);
        }
        box.set(payload, 8);
        return box;
      };

      const buildTrak = (
        handlerType: "vide" | "soun",
        timescale: number,
        sampleCount: number,
        sampleDelta: number,
      ): Uint8Array => {
        const mdhdPayload = new Uint8Array(24);
        new DataView(mdhdPayload.buffer).setUint32(12, timescale, false);
        const mdhd = buildBox("mdhd", mdhdPayload);

        const hdlrPayload = new Uint8Array(24);
        for (let i = 0; i < 4; i++) {
          hdlrPayload[8 + i] = handlerType.charCodeAt(i);
        }
        const hdlr = buildBox("hdlr", hdlrPayload);

        const sttsPayload = new Uint8Array(16);
        const sttsDv = new DataView(sttsPayload.buffer);
        sttsDv.setUint32(4, 1, false); // 1 entry
        sttsDv.setUint32(8, sampleCount, false);
        sttsDv.setUint32(12, sampleDelta, false);
        const stts = buildBox("stts", sttsPayload);

        const stbl = buildBox("stbl", stts);
        const minf = buildBox("minf", stbl);
        const mdia = buildBox("mdia", concatBytes(mdhd, hdlr, minf));
        return buildBox("trak", mdia);
      };

      // Audio track first (~46.875 Hz AAC packets) + NTSC 59.94 fps video track second -> must ignore audio & snap video to 60 fps
      const moov60 = buildBox(
        "moov",
        concatBytes(
          buildTrak("soun", 48_000, 200, 1024),
          buildTrak("vide", 60_000, 300, 1001),
        ),
      );
      expect(parseMp4MoovMetadata(moov60.buffer).fps).toBe(60);

      // NTSC 29.97 fps -> snaps to 30 fps
      const moov30 = buildBox("moov", buildTrak("vide", 30_000, 180, 1001));
      expect(parseMp4MoovMetadata(moov30.buffer).fps).toBe(30);

      // Cinema 23.976 fps -> snaps to 24 fps
      const moov24 = buildBox("moov", buildTrak("vide", 24_000, 120, 1001));
      expect(parseMp4MoovMetadata(moov24.buffer).fps).toBe(24);
    });

    it("enforces 160-char Course DNA schema parity, modal-root upload continuity, instant Drive chunk-0 failover, and tactile QuickFrameTimerModal scrubbing", async () => {
      const fs = await import("node:fs");
      const path = await import("node:path");
      const readSrc = (rel: string) =>
        fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");

      const serverSrc = readSrc("server/routes/submit-routes.ts");
      const appsScriptSrc = readSrc("scripts/google-apps-script/Code.gs");
      const uploadHookSrc = readSrc("src/lib/use-direct-video-upload.ts");
      const quickTimerSrc = readSrc(
        "src/components/common/submit/QuickFrameTimerModal.tsx",
      );
      const runFormSrc = readSrc(
        "src/components/common/submit/SubmitRunForm.tsx",
      );
      const confirmationSrc = readSrc(
        "src/components/common/submit/SubmitConfirmation.tsx",
      );

      // 160-char Textures & Interfaces Course DNA schema parity across Express + Apps Script
      expect(serverSrc).toContain("sanitizeSheetCell(body.textures, 160)");
      expect(serverSrc).toContain("sanitizeSheetCell(body.interfaces, 160)");
      expect(serverSrc).toContain("preferDirectFirst: true");
      expect(serverSrc).toContain("asr-chunk-relay-v1");
      expect(appsScriptSrc).toContain("sanitizeCell_(payload.textures, 160)");
      expect(appsScriptSrc).toContain("sanitizeCell_(payload.interfaces, 160)");
      expect(appsScriptSrc).not.toContain("sanitizeOptionalNumber_(payload.textures");

      // Modal-root upload engine + instant chunk-0 failover + Wake Lock re-acquisition
      expect(uploadHookSrc).toContain("promoteSlot");
      expect(uploadHookSrc).toContain("preferDirectFirst");
      expect(uploadHookSrc).toContain("visibilitychange");

      // Tactile QuickFrameTimerModal scrubbing + native FPS + press-and-hold repeat
      expect(quickTimerSrc).toContain("usePressHoldRepeat");
      expect(quickTimerSrc).toContain("detectedFps");
      expect(quickTimerSrc).toContain("handleStagePointerMove");

      // Unmatched clip-GPS 1-tap bridge & instant local Blob receipt playback
      expect(runFormSrc).toContain("No ASR course at clip GPS");
      expect(runFormSrc).toContain("Set New Course Here");
      expect(confirmationSrc).toContain("localBlobUrl");
      expect(confirmationSrc).toContain("/map?");
    });
  });
});

