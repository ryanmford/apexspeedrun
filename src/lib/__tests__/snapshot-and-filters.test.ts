import { describe, it, expect } from "vitest";
import {
  dehydrateSnapshot,
  hydrateSnapshot,
  serializeDirectorySnapshot,
  isDirectorySnapshotWire,
  hydrateDirectorySnapshot,
  filterCoursesByLocationAndSetter,
  buildPlayerDetailPayload,
  buildCourseDetailPayload,
  extractWeeklyRunActivity,
  isDegradedSnapshotUpdate,
} from "../asr-snapshot";
import type { ComputedASRState, CourseData, PlayerProfile } from "../../types";

function makeFixtureState(): ComputedASRState {
  const playerA: PlayerProfile = {
    pKey: "joeyadrian",
    name: "Joey Adrian",
    gender: "M",
    rating: 98.45,
    runs: 12,
    courses: 10,
    wins: 6,
    countryName: "United States",
    region: "🇺🇸",
  };

  const playerB: PlayerProfile = {
    pKey: "taylormathis",
    name: "Taylor Mathis",
    gender: "F",
    rating: 99.12,
    runs: 9,
    courses: 9,
    wins: 5,
    countryName: "United States",
    region: "🇺🇸",
  };

  const course1: CourseData = {
    name: "TIVOLI",
    city: "Denver",
    stateProv: "CO",
    country: "United States",
    flag: "🇺🇸",
    isAllTimeCourse: true,
    is2026Course: true,
    totalAllTimeRuns: 42,
    season26Runs: 15,
    mRecord: 14.23,
    fRecord: 16.54,
    parsedCoords: [39.745, -105.005],
  };

  return {
    data: [playerA, playerB],
    season26Data: [playerA, playerB],
    openData: [playerA],
    atMet: {
      joeyadrian: playerA,
      taylormathis: playerB,
    },
    cMet: {
      TIVOLI: course1,
    },
    masterCourseList: [course1],
    settersWithImpact: [
      {
        name: "Joey Adrian",
        leads: 4,
        assists: 2,
        sets: 6,
        impact: 120,
      },
    ],
    teamsAggregated: {
      gyms: { open: [], allTime: [], season26: [] },
      teams: { open: [], allTime: [], season26: [] },
    },
    atPerfs: {
      joeyadrian: [
        {
          label: "TIVOLI",
          num: 14.23,
          rank: 1,
          points: 100,
          videoUrl: "https://youtu.be/abcDEF12345",
          date: "2026-05-12",
          fireCount: 3,
        },
      ],
    },
    season26Perfs: {},
    opPerfs: {},
    courseRunsHistory: {
      TIVOLI: [
        {
          pKey: "joeyadrian",
          athlete: "Joey Adrian",
          gender: "M",
          course: "TIVOLI",
          num: 14.23,
          time: 14.23,
          videoUrl: "https://youtu.be/abcDEF12345",
          date: "2026-05-12",
        },
      ],
    },
    courseRecords_M_AT: {
      TIVOLI: [
        { pKey: "joeyadrian", time: 14.23, pts: 100, rank: 1 },
      ],
    },
    courseRecords_F_AT: {
      TIVOLI: [
        { pKey: "taylormathis", time: 16.54, pts: 100, rank: 1 },
      ],
    },
    courseRecords_M_2026: {},
    courseRecords_F_2026: {},
    recentFeed: [
      {
        id: "run-1",
        name: "Joey Adrian",
        athlete: playerA,
        courseName: "TIVOLI",
        course: course1,
        time: 14.23,
        videoUrl: "https://youtu.be/abcDEF12345",
        isCR: true,
        rank: 1,
        fireCount: 3,
        timeString: "14.23s",
      },
    ],
    kpiStats: {
      players: 2,
      courses: 1,
      cities: 1,
      countries: 1,
      runs: 42,
    },
    kpiTrends: {
      runs: [{ value: 10 }, { value: 42 }],
      players: [{ value: 1 }, { value: 2 }],
      courses: [{ value: 1 }],
      countries: [{ value: 1 }],
    },
  };
}

describe("Snapshot dehydration, hydration & per-entity payloads", () => {
  it("round-trips compact snapshots and rebuilds derived leaderboards & recentFeed refs", () => {
    const state = makeFixtureState();
    const compact = dehydrateSnapshot(state);
    expect(compact.__compact).toBe(1);
    expect("playerList_M_AT" in compact).toBe(false);
    expect(compact.recentFeed[0].pKey).toBe("joeyadrian");
    expect(compact.recentFeed[0].courseKey).toBe("TIVOLI");

    const hydrated = hydrateSnapshot(compact);
    expect(hydrated.playerList_M_AT?.some((p) => p.pKey === "joeyadrian")).toBe(true);
    expect(hydrated.playerList_F_AT?.some((p) => p.pKey === "taylormathis")).toBe(true);
    expect(hydrated.courseList_AT?.[0].name).toBe("TIVOLI");
    expect(hydrated.settersList?.[0].name).toBe("Joey Adrian");
    expect(hydrated.recentFeed?.[0].athlete?.name).toBe("Joey Adrian");
    expect(hydrated.recentFeed?.[0].course?.city).toBe("Denver");
  });

  it("serializes a lightweight directory snapshot with capped recentFeed", () => {
    const state = makeFixtureState();
    const dir = serializeDirectorySnapshot(state);
    expect(dir.__directory).toBe(1);
    expect(dir.kpiStats?.courses).toBe(1);
    expect(dir.masterCourseList).toHaveLength(1);
    expect(dir.recentFeed).toHaveLength(1);
  });

  it("builds per-player and per-course detail payloads by slug or normalized name", () => {
    const state = makeFixtureState();

    const playerPayload = buildPlayerDetailPayload(state, "joey-adrian");
    expect(playerPayload).not.toBeNull();
    expect(playerPayload?.player.name).toBe("Joey Adrian");
    expect(playerPayload?.setter?.impact).toBe(120);
    expect(playerPayload?.atPerfs).toHaveLength(1);

    const missingPlayer = buildPlayerDetailPayload(state, "nonexistent-athlete");
    expect(missingPlayer).toBeNull();

    const coursePayload = buildCourseDetailPayload(state, "tivoli");
    expect(coursePayload).not.toBeNull();
    expect(coursePayload?.courseName).toBe("TIVOLI");
    expect(coursePayload?.runsHistory).toHaveLength(1);
    expect(coursePayload?.recordsM_AT[0].time).toBe(14.23);

    const missingCourse = buildCourseDetailPayload(state, "unknown-course");
    expect(missingCourse).toBeNull();
  });

  it("hydrates a lean directory snapshot into runnable client store state", () => {
    const state = makeFixtureState();
    const dir = serializeDirectorySnapshot(state);
    expect(isDirectorySnapshotWire(dir)).toBe(true);
    expect(isDirectorySnapshotWire({ __compact: 1 })).toBe(false);

    const hydrated = hydrateDirectorySnapshot(dir);
    expect(hydrated.data).toHaveLength(2);
    expect(hydrated.masterCourseList).toHaveLength(1);
    expect(hydrated.playerList_M_AT?.some((p) => p.pKey === "joeyadrian")).toBe(true);
    expect(hydrated.recentFeed?.[0].athlete?.name).toBe("Joey Adrian");
    expect(hydrated.atPerfs).toEqual({});
    expect(hydrated.courseRunsHistory).toEqual({});
  });

  it("filters courses by country, city, and lead/assist setter cleanly", () => {
    const courses: CourseData[] = [
      {
        name: "TIVOLI",
        country: "United States",
        city: "Denver",
        setter: "Joey Adrian",
        assistantsetters: "Taylor Mathis",
      },
      {
        name: "IRON WORKS",
        country: "Sweden",
        city: "Stockholm",
        setter: "Leon",
      },
      {
        name: "HARBOURFRONT",
        country: "Canada",
        city: "Toronto",
        setter: "Joey Adrian",
      },
    ];

    expect(
      filterCoursesByLocationAndSetter(courses, { setter: "Joey Adrian" }).map((c) => c.name),
    ).toEqual(["TIVOLI", "HARBOURFRONT"]);

    expect(
      filterCoursesByLocationAndSetter(courses, { setter: "Taylor Mathis" }).map((c) => c.name),
    ).toEqual(["TIVOLI"]);

    expect(
      filterCoursesByLocationAndSetter(courses, {
        country: "United States",
        city: "Denver",
        setter: "Joey Adrian",
      }).map((c) => c.name),
    ).toEqual(["TIVOLI"]);

    expect(
      filterCoursesByLocationAndSetter(courses, {
        country: "Sweden",
        setter: "Joey Adrian",
      }),
    ).toEqual([]);
  });

  it("extracts weeklyRunActivity daily buckets and preserves them across directory snapshots", () => {
    const state = makeFixtureState();
    const todayIso = new Date().toISOString().slice(0, 10);
    state.courseRunsHistory.TIVOLI = [
      {
        ...state.courseRunsHistory.TIVOLI[0],
        date: todayIso,
      },
      {
        pKey: "taylormathis",
        athlete: "Taylor Mathis",
        gender: "F",
        course: "TIVOLI",
        num: 16.54,
        time: 16.54,
        videoUrl: "",
        date: todayIso,
      },
    ];

    const buckets = extractWeeklyRunActivity(state);
    expect(buckets).toEqual([{ date: todayIso, count: 2 }]);

    const dir = serializeDirectorySnapshot(state);
    expect(dir.weeklyRunActivity).toEqual([{ date: todayIso, count: 2 }]);

    const hydrated = hydrateDirectorySnapshot(dir);
    expect(hydrated.weeklyRunActivity).toEqual([{ date: todayIso, count: 2 }]);
  });

  it("resolves setter-only profiles in buildPlayerDetailPayload", () => {
    const state = makeFixtureState();
    state.settersWithImpact.push({
      name: "Ghost Setter",
      leads: 3,
      assists: 1,
      sets: 4,
      impact: 55,
      region: "🇸🇪",
    });

    const payload = buildPlayerDetailPayload(state, "ghost-setter");
    expect(payload).not.toBeNull();
    expect(payload?.player.name).toBe("Ghost Setter");
    expect(payload?.setter?.impact).toBe(55);
    expect(payload?.atPerfs).toEqual([]);
  });

  it("guards against empty or >50% degraded snapshot updates", () => {
    const healthy = {
      data: Array.from({ length: 100 }, (_, i) => ({
        pKey: `p${i}`,
        name: `Player ${i}`,
      })) as PlayerProfile[],
      masterCourseList: Array.from({ length: 40 }, (_, i) => ({
        name: `COURSE ${i}`,
      })) as CourseData[],
    };

    expect(
      isDegradedSnapshotUpdate(healthy, { data: [], masterCourseList: [] })
        .degraded,
    ).toBe(true);
    expect(
      isDegradedSnapshotUpdate(healthy, {
        data: healthy.data.slice(0, 30),
        masterCourseList: healthy.masterCourseList,
      }).degraded,
    ).toBe(true);
    expect(
      isDegradedSnapshotUpdate(healthy, {
        data: healthy.data,
        masterCourseList: healthy.masterCourseList.slice(0, 10),
      }).degraded,
    ).toBe(true);
    expect(
      isDegradedSnapshotUpdate(healthy, {
        data: healthy.data.slice(0, 95),
        masterCourseList: healthy.masterCourseList.slice(0, 38),
      }).degraded,
    ).toBe(false);
    expect(isDegradedSnapshotUpdate(null, healthy).degraded).toBe(false);
  });
});
