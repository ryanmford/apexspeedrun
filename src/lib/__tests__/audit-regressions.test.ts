import { afterEach, describe, expect, it, vi } from "vitest";
import { computeStopwatchCourseBenchmark } from "../studio-shared";
import { canShareMediaBlob, shareMediaBlob } from "../annotator-export";
import { validatePrerenderSnapshot } from "../asr-snapshot";
import { useDataStore } from "../../store/useDataStore";
import { resolveStudioToolFromParams } from "../../components/views/ASRStudioView";
import type { CourseData, PlayerProfile } from "../../types";

describe("Stopwatch LQ benchmark math & division Course Record resolution", () => {
  const sampleCourse = {
    allTimeMRecord: 10.0,
    mRecord: 10.4,
    allTimeFRecord: 12.5,
    fRecord: 12.8,
  };

  it("clamps predicted LQ to 100.00 and flags NEW CR when a run beats the Course Record", () => {
    const res = computeStopwatchCourseBenchmark(sampleCourse, "M", 9.5);
    expect(res.courseRecordSec).toBe(10.0);
    expect(res.predictedLq).toBe(100);
    expect(res.beatsCr).toBe(true);
    expect(res.crDeltaSec).toBeCloseTo(-0.5, 5);
  });

  it("grades Women's runs against the Women's Course Record rather than Men's CR", () => {
    const crBeaten = computeStopwatchCourseBenchmark(sampleCourse, "F", 12.0);
    expect(crBeaten.courseRecordSec).toBe(12.5);
    expect(crBeaten.predictedLq).toBe(100);
    expect(crBeaten.beatsCr).toBe(true);
    expect(crBeaten.crDeltaSec).toBeCloseTo(-0.5, 5);

    const standardRun = computeStopwatchCourseBenchmark(sampleCourse, "F", 15.625);
    expect(standardRun.courseRecordSec).toBe(12.5);
    expect(standardRun.predictedLq).toBeCloseTo(80.0, 5);
    expect(standardRun.beatsCr).toBe(false);
    expect(standardRun.crDeltaSec).toBeCloseTo(3.125, 5);
  });

  it("awards 100.00 LQ and NEW CR for the inaugural run in an unrun division", () => {
    const unrunWomen = computeStopwatchCourseBenchmark(
      { allTimeMRecord: 11.2, allTimeFRecord: null, fRecord: null },
      "F",
      14.75,
    );
    expect(unrunWomen.courseRecordSec).toBeNull();
    expect(unrunWomen.predictedLq).toBe(100);
    expect(unrunWomen.beatsCr).toBe(true);
    expect(unrunWomen.crDeltaSec).toBeNull();
  });

  it("returns null predictedLq when no course is matched or timer has not stopped", () => {
    expect(computeStopwatchCourseBenchmark(null, "M", 10.5).predictedLq).toBeNull();
    expect(computeStopwatchCourseBenchmark(sampleCourse, "M", null).predictedLq).toBeNull();
  });
});

describe("Native mobile Web Share MP4 helpers", () => {
  const originalNavigator = globalThis.navigator;

  afterEach(() => {
    Object.defineProperty(globalThis, "navigator", {
      value: originalNavigator,
      configurable: true,
      writable: true,
    });
  });

  it("returns false / unsupported when Web Share file sharing is unavailable", async () => {
    Object.defineProperty(globalThis, "navigator", {
      value: {},
      configurable: true,
      writable: true,
    });
    const blob = new Blob(["mp4"], { type: "video/mp4" });
    expect(canShareMediaBlob(blob, "run.mp4")).toBe(false);
    await expect(shareMediaBlob(blob, "run.mp4", "APEX SPEED RUN")).resolves.toBe(
      "unsupported",
    );
  });

  it("invokes navigator.share with MP4 File and handles user AbortError cleanly", async () => {
    const shareMock = vi.fn().mockResolvedValue(undefined);
    const canShareMock = vi.fn().mockReturnValue(true);
    Object.defineProperty(globalThis, "navigator", {
      value: { share: shareMock, canShare: canShareMock },
      configurable: true,
      writable: true,
    });

    const blob = new Blob(["mp4-bytes"], { type: "video/mp4" });
    expect(canShareMediaBlob(blob, "tivoli_run.mp4")).toBe(true);
    await expect(
      shareMediaBlob(blob, "tivoli_run.mp4", "Tivoli"),
    ).resolves.toBe("shared");
    expect(shareMock).toHaveBeenCalledTimes(1);
    expect(shareMock.mock.calls[0]?.[0]?.title).toBe("Tivoli");
    expect(shareMock.mock.calls[0]?.[0]?.files?.[0]?.name).toBe("tivoli_run.mp4");

    shareMock.mockRejectedValueOnce(Object.assign(new Error("aborted"), { name: "AbortError" }));
    await expect(
      shareMediaBlob(blob, "tivoli_run.mp4", "Tivoli"),
    ).resolves.toBe("cancelled");
  });
});

describe("Two-phase useDataStore directory hydration & full-catalog downgrade protection", () => {
  it("preserves primed per-course and per-player detail slices when directory snapshot arrives and blocks full->directory downgrade", () => {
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
      courseRecords_F_AT: {},
      hydratedPlayers: {},
      hydratedCourses: {},
    });

    // 1. Prime entity detail slices before snapshot-directory.json resolves
    useDataStore.getState().hydrateCourseDetail({
      slug: "tivoli",
      courseName: "TIVOLI",
      course: { name: "Tivoli", city: "Denver", allTimeMRecord: 14.2 } as CourseData,
      recordsM_AT: [
        { pKey: "alice", name: "Alice", time: 14.2, pts: 100, rank: 1 },
      ],
      recordsF_AT: [],
      recordsM_2026: [],
      recordsF_2026: [],
      runsHistory: [],
    });
    useDataStore.getState().hydratePlayerDetail({
      slug: "alice",
      pKey: "alice",
      setter: null,
      player: {
        pKey: "alice",
        name: "Alice",
        gender: "M",
        rating: 99.5,
        runs: 10,
      } as PlayerProfile,
      atPerfs: [
        {
          label: "TIVOLI",
          course: "TIVOLI",
          num: 14.2,
          time: 14.2,
          rank: 1,
          points: 100,
          pts: 100,
          videoUrl: "",
          date: "2026-05-01",
          fireCount: 0,
        },
      ],
      season26Perfs: [],
    });

    // 2. Apply lightweight directory snapshot (which carries empty records/perfs)
    useDataStore.getState().setData({
      snapshotKind: "directory",
      cMet: {
        TIVOLI: { name: "Tivoli" } as CourseData,
        BOULDER: { name: "Boulder" } as CourseData,
      },
      atMet: {
        alice: {
          pKey: "alice",
          name: "Alice",
          gender: "M",
          rating: 99.5,
          runs: 10,
        } as PlayerProfile,
      },
      courseRecords_M_AT: {},
      atPerfs: {},
    });

    const afterDir = useDataStore.getState();
    expect(afterDir.snapshotKind).toBe("directory");
    expect(afterDir.courseRecords_M_AT.TIVOLI).toHaveLength(1);
    expect(afterDir.atPerfs.alice).toHaveLength(1);
    expect(afterDir.cMet.TIVOLI?.city).toBe("Denver");
    expect(afterDir.cMet.BOULDER?.name).toBe("Boulder");

    // 3. Upgrade to full snapshot, then verify a late directory response cannot downgrade it
    useDataStore.getState().setData({
      snapshotKind: "full",
      data: [
        {
          pKey: "alice",
          name: "Alice",
          gender: "M",
          rating: 99.5,
          runs: 10,
        } as PlayerProfile,
      ],
      masterCourseList: [
        { name: "Tivoli" } as CourseData,
        { name: "Boulder" } as CourseData,
      ],
    });
    expect(useDataStore.getState().snapshotKind).toBe("full");

    useDataStore.getState().setData({
      snapshotKind: "directory",
      masterCourseList: [{ name: "Truncated" } as CourseData],
    });
    expect(useDataStore.getState().snapshotKind).toBe("full");
    expect(useDataStore.getState().masterCourseList).toHaveLength(2);
  });
});

describe("ASRStudioView URL deep-link tool resolution & prerender prevSnapshot delta guard", () => {
  it("resolves /lab query parameters cleanly across tool aliases and direct ?course= deep links", () => {
    expect(resolveStudioToolFromParams(new URLSearchParams())).toBe("hub");
    expect(resolveStudioToolFromParams(new URLSearchParams("tool=timer"))).toBe("timer");
    expect(resolveStudioToolFromParams(new URLSearchParams("tool=stopwatch"))).toBe("timer");
    expect(resolveStudioToolFromParams(new URLSearchParams("tool=compare"))).toBe("compare");
    expect(resolveStudioToolFromParams(new URLSearchParams("tool=checkpoints"))).toBe(
      "checkpoints",
    );
    expect(resolveStudioToolFromParams(new URLSearchParams("tool=annotator"))).toBe(
      "checkpoints",
    );
    expect(resolveStudioToolFromParams(new URLSearchParams("course=tivoli"))).toBe(
      "checkpoints",
    );
  });

  it("rejects >50% entity drops against prevSnapshot even when absolute minimum floors pass", () => {
    const prevSnapshot = {
      data: Array.from({ length: 240 }, (_, i) => ({
        pKey: `p${i}`,
        name: `P${i}`,
        gender: "M" as const,
        rating: 95,
        runs: 10,
      })),
      masterCourseList: Array.from({ length: 220 }, (_, i) => ({
        name: `C${i}`,
      })),
      kpiStats: {
        runs: 2500,
        players: 240,
        courses: 220,
        cities: 60,
        countries: 30,
      },
    };
    const truncatedNext = {
      data: Array.from({ length: 200 }, (_, i) => ({
        pKey: `p${i}`,
        name: `P${i}`,
        gender: "M" as const,
        rating: 95,
        runs: 10,
      })),
      // 80 courses passes the static floor (>= 50) but dropped >50% from 220!
      masterCourseList: Array.from({ length: 80 }, (_, i) => ({
        name: `C${i}`,
      })),
      kpiStats: {
        runs: 2000,
        players: 200,
        courses: 80,
        cities: 35,
        countries: 25,
      },
    };

    expect(validatePrerenderSnapshot(truncatedNext, null).valid).toBe(true);
    const withPrev = validatePrerenderSnapshot(truncatedNext, prevSnapshot);
    expect(withPrev.valid).toBe(false);
    expect(withPrev.reason).toMatch(/Course count dropped sharply/i);
  });
});
