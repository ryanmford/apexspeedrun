import { describe, it, expect } from "vitest";
import {
  cleanNumeric,
  fixCountryEntity,
  parseCourseDifficulty,
  getCourseRating,
  getCourseTierConfig,
  toggleCourseTierParam,
  isQualifiedAthlete,
  parseCoords,
  normalizeName,
  normalizeForSearch,
  createSlug,
  getSetterLevel,
  matchesRegionTarget,
  splitNameList,
  getNormalizedNameList,
  formatOgLocation,
  computeActivityStreaks,
  buildAuditPostTemplate,
  normalizeCountryKey,
  resolveCountryEntities,
  resolvePlayerCountries,
  parseCalendarDate,
  normalizeCalendarDateString,
  buildTimestampedVideoUrl,
} from "../asr-utils";
import { processSetListData, processRankingData, calculateWofStats } from "../asr-data";
import {
  computeAllState,
  computeSimulatedPlacement,
  computeLiveLadderWindow,
  computeSimulatedGlobalImpact,
  computeOriginalRanks,
} from "../asr-data-compute";
import { resolvePageMeta } from "../../meta-injector";
import type { ComputedASRState, PlayerProfile } from "../../types";

describe("asr-utils core helpers", () => {
  it("parses numeric run times including mm:ss.xx and hh:mm:ss.xx", () => {
    expect(cleanNumeric("12.34")).toBeCloseTo(12.34, 4);
    expect(cleanNumeric("1:05.50")).toBeCloseTo(65.5, 4);
    expect(cleanNumeric("1:02:03.25")).toBeCloseTo(3723.25, 4);
    expect(cleanNumeric("")).toBeNull();
    expect(cleanNumeric("N/A")).toBeNull();
    expect(cleanNumeric("#REF!")).toBeNull();
  });

  it("normalizes country aliases and resolves flags", () => {
    expect(fixCountryEntity("United States of America", "").flag).toBe("🇺🇸");
    expect(fixCountryEntity("Great Britain", "").flag).toBe("🇬🇧");
    expect(fixCountryEntity("Czech Republic", "").flag).toBe("🇨🇿");
    expect(fixCountryEntity("Japan", "").flag).toBe("🇯🇵");
  });

  it("parses 1–100 course level ratings and maps legacy color tiers cleanly", () => {
    expect(parseCourseDifficulty("9")).toBe("9");
    expect(parseCourseDifficulty("55")).toBe("55");
    expect(parseCourseDifficulty("97")).toBe("97");
    expect(parseCourseDifficulty("LVL 80")).toBe("80");
    expect(parseCourseDifficulty("Green-")).toBe("10");
    expect(parseCourseDifficulty("Green")).toBe("25");
    expect(parseCourseDifficulty("Green+")).toBe("35");
    expect(parseCourseDifficulty("Blue-")).toBe("45");
    expect(parseCourseDifficulty("Blue")).toBe("55");
    expect(parseCourseDifficulty("Blue+")).toBe("65");
    expect(parseCourseDifficulty("Black-")).toBe("75");
    expect(parseCourseDifficulty("Black")).toBe("88");
    expect(parseCourseDifficulty("Black+")).toBe("96");
    expect(parseCourseDifficulty("")).toBe("-");
    expect(parseCourseDifficulty("-")).toBe("-");

    expect(getCourseRating("9")).toBe(9);
    expect(getCourseTierConfig(getCourseRating("9")).tierName).toBe("ENTRY");
    expect(getCourseTierConfig(getCourseRating("35")).tierName).toBe("CORE");
    expect(getCourseTierConfig(getCourseRating("55")).tierName).toBe("SOLID");
    expect(getCourseTierConfig(getCourseRating("65")).tierName).toBe("HARD");
    expect(getCourseTierConfig(getCourseRating("97")).tierName).toBe("APEX");
    expect(getCourseTierConfig(0).tierName).toBe("UNRATED");

    expect(toggleCourseTierParam("all", "40-59")).toBe("40-59");
    expect(toggleCourseTierParam("40-59", "80-100")).toBe("40-59,80-100");
    expect(toggleCourseTierParam("40-59", "40-59")).toBe("all");
  });

  it("parses coordinate strings strictly and rejects null island & out-of-range bounds", () => {
    expect(parseCoords("39.7392, -104.9903")).toEqual([39.7392, -104.9903]);
    expect(parseCoords("0, 0")).toBeNull();
    expect(parseCoords("95.0, 10.0")).toBeNull();
    expect(parseCoords("39.7, 190.0")).toBeNull();
    expect(parseCoords("not coords")).toBeNull();
    expect(parseCoords(undefined)).toBeNull();
  });

  it("enforces All-Time (8M/4F), 2026 (5M/3F), and Open (3) qualification thresholds", () => {
    // All-Time: M requires 8 courses, F requires 4 courses
    expect(isQualifiedAthlete({ courses: 7, gender: "M", name: "Alex" }, "all-time", "M")).toBe(false);
    expect(isQualifiedAthlete({ courses: 8, gender: "M", name: "Alex" }, "all-time", "M")).toBe(true);
    expect(isQualifiedAthlete({ courses: 3, gender: "F", name: "Maya" }, "all-time", "F")).toBe(false);
    expect(isQualifiedAthlete({ courses: 4, gender: "F", name: "Maya" }, "all-time", "F")).toBe(true);

    // 2026: M requires 5, F requires 3
    expect(isQualifiedAthlete({ courses: 4, gender: "M", name: "Alex" }, "2026", "M")).toBe(false);
    expect(isQualifiedAthlete({ courses: 5, gender: "M", name: "Alex" }, "2026", "M")).toBe(true);
    expect(isQualifiedAthlete({ courses: 2, gender: "F", name: "Maya" }, "2026", "F")).toBe(false);
    expect(isQualifiedAthlete({ courses: 3, gender: "F", name: "Maya" }, "2026", "F")).toBe(true);

    // Open: requires 3 courses
    expect(isQualifiedAthlete({ courses: 2, gender: "M", name: "Alex" }, "open", "M")).toBe(false);
    expect(isQualifiedAthlete({ courses: 3, gender: "M", name: "Alex" }, "open", "M")).toBe(true);

    // Placeholder players never qualify
    expect(isQualifiedAthlete({ courses: 20, gender: "M", name: "Interim WR" }, "all-time", "M")).toBe(false);
  });
});

describe("processSetListData elevation and coordinate regression", () => {
  it("maps elev column to course.elevation and parses coords to parsedCoords", () => {
    const setsCsv = [
      "Course,Length,Elev,Diff,Type,City,State,Country,Flag,Set On,Demo,Coords,Lead,Assistant,Open?,2026?,All-Time?,Sponsor Name,Sponsor Link",
      "Iron Works,85m,+4.5m,Blue-,Urban,Boulder,CO,USA,🇺🇸,2026-03-10,https://youtu.be/abc,\"40.0150, -105.2705\",Ryan Ford,Taylor Carpenter,YES,YES,YES,Apex Movement,https://apexmovement.com",
    ].join("\n");

    const map = processSetListData(setsCsv);
    const course = map["IRON WORKS"];
    expect(course).toBeDefined();
    expect(course.elevation).toBe("+4.5m");
    expect(course.difficulty).toBe("45");
    expect(course.length).toBe("85m");
    expect(course.parsedCoords).toEqual([40.015, -105.2705]);
    expect(course.flag).toBe("🇺🇸");
    expect(course.isOpenCourse).toBe(true);
    expect(course.is2026Course).toBe(true);
    expect(course.isAllTimeCourse).toBe(true);
  });
});

describe("computeAllState LQ math, tie-breakers, coin formula, and Open aggregation", () => {
  const mensCsv = [
    "Name,Country,Flag,OVR,PTS,Runs,Wins,Sets,🪙,🔥,IG,Avg Time,Cert,Col13,Col14,Col15,Col16,Col17,Location,Col19,Home Gym,Gym Loc,Col22,Team1,T1Loc,T1Flag",
    "Alice Alpha,USA,🇺🇸,0,0,0,0,0,0,0,@alice,0,L1,,,,,,Boulder,CO,Apex Denver,Denver,🇺🇸,Team Apex,Denver,🇺🇸",
    "Bob Beta,USA,🇺🇸,0,0,0,0,0,0,0,@bob,0,L1,,,,,,Boulder,CO,Apex Denver,Denver,🇺🇸,Vans,CA,🇺🇸",
    "Charlie Tie,USA,🇺🇸,0,0,0,0,0,0,0,@charlie,0,L1,,,,,,Denver,CO,Apex Denver,Denver,🇺🇸,Team Apex,Denver,🇺🇸",
    "Interim WR,USA,🇺🇸,0,0,0,0,0,0,0,,0,,,,,,,Unknown,,Unaffiliated,,,,,",
  ].join("\n");

  // 8 courses so Men's athletes qualify across All-Time (8), 2026 (5), AND Open (3)
  const courseDefs = [
    { name: "Course One", city: "Boulder", state: "CO", coords: "40.0150, -105.2705", lead: "Alice Alpha", assist: "Bob Beta" },
    { name: "Course Two", city: "Denver", state: "CO", coords: "39.7392, -104.9903", lead: "Alice Alpha", assist: "" },
    { name: "Course Three", city: "Austin", state: "TX", coords: "30.2672, -97.7431", lead: "Bob Beta", assist: "Alice Alpha" },
    { name: "Course Four", city: "Boulder", state: "CO", coords: "40.0200, -105.2800", lead: "Charlie Tie", assist: "" },
    { name: "Course Five", city: "Denver", state: "CO", coords: "39.7500, -104.9950", lead: "Charlie Tie", assist: "" },
    { name: "Course Six", city: "Boulder", state: "CO", coords: "40.0100, -105.2600", lead: "Charlie Tie", assist: "" },
    { name: "Course Seven", city: "Denver", state: "CO", coords: "39.7400, -104.9800", lead: "Charlie Tie", assist: "" },
    { name: "Course Eight", city: "Austin", state: "TX", coords: "30.2700, -97.7500", lead: "Charlie Tie", assist: "" },
  ];

  const setsCsv = [
    "Course,Length,Elev,Diff,Type,City,State,Country,Flag,Set On,Demo,Coords,Lead,Assistant,Open?,2026?,All-Time?",
    ...courseDefs.map(
      (c, i) =>
        `${c.name},50m,+2m,Blue,Urban,${c.city},${c.state},USA,🇺🇸,2026-01-1${i},https://youtu.be/c${i},"${c.coords}",${c.lead},${c.assist},YES,YES,YES`,
    ),
  ].join("\n");

  const liveRows = [
    "Athlete,Course,Result,Div,Date,Tag,Proof,🔥,Filmer",
    // Alice sets CR (10.00s) on all 8 courses -> 100.00 LQ, 8 wins, 8 courses
    ...courseDefs.map((c, i) => `Alice Alpha,${c.name},10.00,M,2026-03-1${i},Open,https://youtu.be/a${i},0,FilmerOne`),
    // Bob runs 12.50s (LQ 80.00) on all 8 courses, latest run on 2026-03-25
    ...courseDefs.map((c, i) => `Bob Beta,${c.name},12.50,M,2026-03-${18 + i},Open,https://youtu.be/b${i},0,`),
    // Charlie runs exact same 12.50s (LQ 80.00) on all 8 courses, earlier latest run 2026-03-20 -> beats Bob on tiebreaker #3
    ...courseDefs.map((c, i) => `Charlie Tie,${c.name},12.50,M,2026-03-${13 + i},Open,https://youtu.be/ch${i},0,`),
  ];
  const liveCsv = liveRows.join("\n");

  it("computes LQ = (CR / Time) * 100, tie-breakers, coin score, footwear filtering, and searchLocations", () => {
    const state = computeAllState({
      rM: mensCsv,
      rF: "",
      rLive: liveCsv,
      rSet: setsCsv,
      hasTotalError: false,
      hasPartialError: false,
      seasonYear: 2026,
    });

    // Placeholder filtered out of ranking metadata
    const pM = processRankingData(mensCsv, "M");
    expect(pM.some((p) => p.name === "Interim WR")).toBe(false);

    // Footwear brand ("Vans") filtered out of player teams
    const bobMeta = state.atMet[normalizeName("Bob Beta")];
    expect(bobMeta.teams?.some((t) => t.name.toLowerCase() === "vans")).toBe(false);

    // Alice = Rank 1 with LQ 100.00
    const alice = state.playerLB_AT.M[normalizeName("Alice Alpha")];
    expect(alice).toBeDefined();
    expect(alice.rating).toBeCloseTo(100, 2);
    expect(alice.rank).toBe(1);
    expect(alice.wins).toBe(8);

    // Charlie beats Bob on tiebreaker #3 (earlier latestRunDate at identical 80.00 LQ & 8 runs)
    const charlie = state.playerLB_AT.M[normalizeName("Charlie Tie")];
    const bob = state.playerLB_AT.M[normalizeName("Bob Beta")];
    expect(charlie.rating).toBeCloseTo(80, 2);
    expect(bob.rating).toBeCloseTo(80, 2);
    expect(charlie.rank).toBe(2);
    expect(bob.rank).toBe(3);

    // Coin formula: (courses * 0.1) + (wins * 0.1) + (leads * 0.2) + (assists * 0.1)
    // Alice: 8 courses (0.8) + 8 wins (0.8) + 2 leads (0.4) + 1 assist (0.1) = 2.10
    expect(state.atMet[normalizeName("Alice Alpha")].contributionScore).toBeCloseTo(2.1, 2);

    // Team aggregation builds All-Time & 2026 slices cleanly without throwing
    expect(state.teamsAggregated.gyms.allTime.length).toBeGreaterThan(0);
    expect(state.teamsAggregated.gyms.allTime[0].name).toBe("Apex Denver");
    expect(state.teamsAggregated.gyms.season26.length).toBeGreaterThan(0);

    // Precomputed searchLocations index populated
    expect(state.searchLocations.length).toBeGreaterThanOrEqual(3);
    expect(
      state.searchLocations.some(
        (l) => l.city === "BOULDER" && l.normCity === "boulder" && l.searchKey.includes("boulder"),
      ),
    ).toBe(true);
  });

  it("resolves OG page metadata accurately for players (pKey + homeGym) and courses (parsedCoords)", () => {
    const state = computeAllState({
      rM: mensCsv,
      rF: "",
      rLive: liveCsv,
      rSet: setsCsv,
      hasTotalError: false,
      hasPartialError: false,
      seasonYear: 2026,
    }) as unknown as ComputedASRState;

    const playerMeta = resolvePageMeta(state, "/players/alice-alpha", new URLSearchParams("eventType=all-time"));
    expect(playerMeta.ogType).toBe("player");
    expect(playerMeta.title).toContain("ALICE ALPHA");
    expect(playerMeta.ogStats?.[0]).toEqual({ value: "100.00", label: "LQ" });
    expect(playerMeta.ogStats?.[1]).toEqual({ value: "#1", label: "RANK" });
    // Regression: completed courses resolved via pKey should yield valid parsedCoords
    expect(playerMeta.ogMapCoords).toEqual([40.015, -105.2705]);

    const s26Meta = resolvePageMeta(state, "/players/alice-alpha", new URLSearchParams("eventType=2026"));
    expect(s26Meta.description).toContain("100.00 LQ");
    expect(s26Meta.description).toContain("Gym: Apex Denver");

    const courseMeta = resolvePageMeta(state, "/courses/course-one", new URLSearchParams());
    expect(courseMeta.ogType).toBe("course");
    expect(courseMeta.description).toBe("📍 Boulder, CO, USA");
    expect(courseMeta.ogMapCoords).toEqual([40.015, -105.2705]);
    expect(courseMeta.ogStats?.[0]).toEqual({ value: "10.00", label: "MEN'S CR" });
  });

  it("formats OG course locations cleanly with and without state/province", () => {
    expect(formatOgLocation({ city: "BOULDER", stateProv: "COLORADO", country: "USA" })).toBe(
      "Boulder, Colorado, USA",
    );
    expect(formatOgLocation({ city: "CASABLANCA", stateProv: "", country: "MOROCCO" })).toBe(
      "Casablanca, Morocco",
    );
    expect(formatOgLocation({ city: "WASHINGTON", stateProv: "DC", country: "UNITED STATES" })).toBe(
      "Washington, DC, USA",
    );
    expect(formatOgLocation({ city: "LONDON", stateProv: "", country: "UNITED KINGDOM" })).toBe(
      "London, UK",
    );
    expect(formatOgLocation({ city: "RIO DE JANEIRO", stateProv: "", country: "BRAZIL" })).toBe(
      "Rio de Janeiro, Brazil",
    );
    expect(formatOgLocation({ city: "SINGAPORE", stateProv: "", country: "SINGAPORE" })).toBe(
      "Singapore",
    );
    expect(formatOgLocation({ city: "UNKNOWN", stateProv: "", country: "UNKNOWN" })).toBe(
      "Secret Location",
    );
  });
});

describe("What-If simulator math and qualification flip regression", () => {
  const pool: PlayerProfile[] = [
    { pKey: "p1", name: "Ranked One", gender: "M", rating: 95, runs: 8, courses: 8, currentRank: 1 },
    { pKey: "p2", name: "Ranked Two", gender: "M", rating: 85, runs: 8, courses: 8, currentRank: 2 },
    // Unranked male athlete with 7 courses; adding the 8th course must flip them to qualified in All-Time!
    { pKey: "p3", name: "Unranked Rising", gender: "M", rating: 98, runs: 7, courses: 7, currentRank: "UR" },
  ];

  const fullLeaderboards: Record<string, Record<string, number>> = {
    C1: { p1: 10, p2: 11.76, p3: 10.05 },
    C2: { p1: 10, p2: 11.76, p3: 10.05 },
    C3: { p1: 10, p2: 11.76, p3: 10.05 },
    C4: { p1: 10, p2: 11.76, p3: 10.05 },
    C5: { p1: 10, p2: 11.76, p3: 10.05 },
    C6: { p1: 10, p2: 11.76, p3: 10.05 },
    C7: { p1: 10, p2: 11.76, p3: 10.05 },
    C8: { p1: 10, p2: 11.76 },
  };

  it("computes simulated placement and live ladder window accurately", () => {
    const records = [
      { pKey: "p1", time: 10.0, pts: 100, rank: 1 },
      { pKey: "p2", time: 12.0, pts: 83.33, rank: 2 },
    ];
    expect(computeSimulatedPlacement(9.5, records)).toBe(1);
    expect(computeSimulatedPlacement(10.0, records)).toBe(1);
    expect(computeSimulatedPlacement(11.0, records)).toBe(2);
    expect(computeSimulatedPlacement(15.0, records)).toBe(3);

    const ladder = computeLiveLadderWindow(records, "p3", "Unranked Rising", 11.0, 90.91, pool);
    expect(ladder.find((r) => r.isMe)?.rank).toBe(2);
  });

  it("flips an unranked athlete to qualified on hitting the 8th course and demotes overtaken athletes", () => {
    const originalRanks = computeOriginalRanks(pool);
    const impact = computeSimulatedGlobalImpact(
      pool[2], // Unranked Rising (7 courses)
      9.5, // New course record on C8 (8th course -> qualifies!)
      "C8",
      fullLeaderboards,
      pool,
      10.0,
      originalRanks,
    );

    expect(impact.beatsCR).toBe(true);
    expect(impact.simulatedCR).toBe(9.5);
    expect(impact.newRating).toBeGreaterThan(95);
    // Regression check: previously isQualifiedAthlete was called with wrong arg order, so p3 stayed unranked & demoted 0 athletes
    expect(impact.athletesDemoted).toBeGreaterThanOrEqual(2);
    expect(impact.pointsDestroyed).toBeGreaterThan(0);
  });
});

describe("Updated Google Sheet schema & Unicode difficulty regression", () => {
  it("parses 1–100 numeric ratings and legacy Unicode emoji plus/minus course difficulty ratings", () => {
    expect(parseCourseDifficulty("19")).toBe("19");
    expect(parseCourseDifficulty("55")).toBe("55");
    expect(parseCourseDifficulty("100")).toBe("100");
    expect(parseCourseDifficulty("🟢➖")).toBe("10");
    expect(parseCourseDifficulty("🟢")).toBe("25");
    expect(parseCourseDifficulty("🟢➕")).toBe("35");
    expect(parseCourseDifficulty("🔵➖")).toBe("45");
    expect(parseCourseDifficulty("🔵 ➖")).toBe("45");
    expect(parseCourseDifficulty("🔵")).toBe("55");
    expect(parseCourseDifficulty("🔵➕")).toBe("65");
    expect(parseCourseDifficulty("⚫️➖")).toBe("75");
    expect(parseCourseDifficulty("⚫️ ➖")).toBe("75");
    expect(parseCourseDifficulty("⚫️")).toBe("88");
    expect(parseCourseDifficulty("⚫️➕")).toBe("96");
  });

  it("parses restructured MENS, SETS (with leading empty row), and LIVE schemas without column-shift corruption", () => {
    const updatedMensCsv = [
      ",Rank,Country,Flag,Name,LQ,Courses,Runs,Reruns,Points,Wins,Win %,🔥,Time,Avg. time,Distance (m),Avg Speed (m/s),Sets,Leads,Assists,Setter LVL,🪙,IG,Home town,Home town flag,Home gym,Home gym location,Home gym flag,Team,Team location,Team flags,Shoes,",
      ',1,USA,🇺🇸,Joey Jepsen,98.87,72,82,10,"7,118.78",54,75.00%,20,16:15.80,11.90,4680,4.80,62,51,11,2,23.90,joeyjpk,"Broomfield, Colorado, USA",🇺🇸,Apex Denver,"Denver, Colorado, USA",🇺🇸,ASR Pro,"Denver, Colorado, USA",🇺🇸,Strike Movement,',
      ',,,237,,"88.10",1200,1500,300,"105,000",250,,60,,,,,,,350,,200,,,,,,,,,,,',
    ].join("\n");

    const updatedSetsCsv = [
      ",,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,",
      ",#,Course,Length (m),Elevation (m),Rating,Type,Textures,Interfaces,Shape,City,State/Province,Country,Flag,Coordinates,Google Maps,Date set,Top Male,Country,Time (sec),Avg m/s,Date,Top Female,Country,Time (sec),Avg m/s,Date,± (sec),± (%),Leads,Assistants,Course rules,All-time?,2026?,Open?,Start,Sponsor,Sponsor link,",
      ',1,Iron Works,50,-2,⚫️➕,urban,"concrete, metal","bars, walls",U,Boulder,Colorado,USA,🇺🇸,"40.0150, -105.2705",Apex Speed Run (Iron Works),2025-05-01,Joey Jepsen,🇺🇸,10.00,5.00,2026-03-01,,,,,,0,0%,Ryan Ford,Joey Jepsen,https://youtu.be/rules1,YES,YES,YES,open,STR/KE MVMNT,https://strike-mvmnt.com/,',
    ].join("\n");

    const updatedLiveCsv = [
      ",Date,Course,Player,Time,Points,Division,Event,Video proof,Filmer,Camera,Shoes,+/- (sec),+/- (%),Course ID,Player ID,Run ID,Country,🏴,new CR?,former CR holder?,",
      ",2026-03-01,Iron Works,Joey Jepsen,10.00,100.00,M,ASR OPEN,,Joey Jepsen,iPhone,Strike Movement,0.00,0.00%,1,1,1,USA,🇺🇸,TRUE,,",
      ",2026-03-02,Iron Works,Joey Jepsen,10.20,98.04,M,ASR OPEN,https://youtu.be/realrun,,iPhone,Strike Movement,0.20,2.00%,1,1,2,USA,🇺🇸,FALSE,,",
    ].join("\n");

    const state = computeAllState({
      rM: updatedMensCsv,
      rF: "",
      rLive: updatedLiveCsv,
      rSet: updatedSetsCsv,
      hasTotalError: false,
      hasPartialError: false,
    });

    // Bottom totals row ignored, Joey parsed with accurate header-driven fields
    const players = processRankingData(updatedMensCsv, "M");
    expect(players).toHaveLength(1);
    const joey = players[0];
    expect(joey.rating).toBeCloseTo(98.87, 2);
    expect(joey.certLevel).toBe("2");
    expect(joey.location).toBe("Broomfield, Colorado, USA");
    expect(joey.townFlag).toBe("🇺🇸");
    expect(joey.homeGym).toBe("Apex Denver");
    expect(joey.teamLocation).toBe("Denver, Colorado, USA");
    expect(joey.gymFlag).toBe("🇺🇸");
    expect(joey.shoe).toBe("Strike Movement");
    expect(joey.teams).toEqual([{ name: "ASR Pro", location: "Denver, Colorado, USA", flag: "🇺🇸" }]);

    // SETS leading blank row skipped, exact-match Sponsor vs Sponsor link, Unicode difficulty, Course DNA fields
    const course = state.masterCourseList.find((c) => c.name === "IRON WORKS");
    expect(course).toBeDefined();
    expect(course?.difficulty).toBe("96");
    expect(course?.sponsorName).toBe("STR/KE MVMNT");
    expect(course?.sponsorLink).toBe("https://strike-mvmnt.com/");
    expect(course?.textures).toBe("concrete, metal");
    expect(course?.interfaces).toBe("bars, walls");
    expect(course?.shape).toBe("U");
    expect(course?.startType).toBe("open");
    expect(course?.googleMaps).toBe("Apex Speed Run (Iron Works)");
    expect(course?.demoVideo).toBe("https://youtu.be/rules1");

    // LIVE blank Video proof must NOT inherit Event ("ASR OPEN"), blank Filmer must NOT inherit Video URL
    const runs = state.courseRunsHistory["IRON WORKS"] || [];
    expect(runs).toHaveLength(2);
    const runWithoutVideo = runs.find((r) => Math.abs(r.time - 10.0) < 0.001);
    const runWithoutFilmer = runs.find((r) => Math.abs(r.time - 10.2) < 0.001);
    expect(runWithoutVideo?.videoUrl || "").toBe("");
    expect(runWithoutFilmer?.videoUrl).toBe("https://youtu.be/realrun");
    expect(state.atMet[normalizeName("Joey Jepsen")]?.films).toBe(1);
    expect(state.atMet[normalizeName("https://youtu.be/realrun")]).toBeUndefined();
  });
});

describe("Stats audit regressions (coins, setter levels, medals, course run counts, recentFeed, ties)", () => {
  it("enforces updated setter level thresholds (L1: 20/10, L2: 250/50, L3: 1000/100)", () => {
    expect(getSetterLevel(19, 10)).toBeNull();
    expect(getSetterLevel(20, 9)).toBeNull();
    expect(getSetterLevel(20, 10)).toBe("1");
    expect(getSetterLevel(249, 50)).toBe("1");
    expect(getSetterLevel(250, 49)).toBe("1");
    expect(getSetterLevel(250, 50)).toBe("2");
    expect(getSetterLevel(999, 100)).toBe("2");
    expect(getSetterLevel(1000, 99)).toBe("2");
    expect(getSetterLevel(1000, 100)).toBe("3");
  });

  it("rewards coins on unique courses only, excludes placeholders from 2026/Open run counts & HOF golds, and computes non-PB recentFeed ranks", () => {
    const mensCsv = [
      "Name,Country,Flag,LQ,Courses,Runs,Reruns,Points,Wins,Win %,🔥,IG",
      "Taylor Runner,USA,🇺🇸,0,0,0,0,0,0,0,0,@taylor",
      "Sam Tied,Canada,🇨🇦,0,0,0,0,0,0,0,0,@sam",
    ].join("\n");

    const setsCsv = [
      "Course,City,State,Country,Flag,Lead,Assistant,Open?,2026?,All-Time?",
      "Alpha Course,Boulder,CO,USA,🇺🇸,Taylor Runner,,YES,YES,YES",
      "Beta Course,Denver,CO,USA,🇺🇸,,,YES,YES,YES",
    ].join("\n");

    // Interim Top Time holds #1 on Alpha Course (9.00s); Taylor has PB 10.00s and a slower rerun 11.00s;
    // Sam ties Taylor at 10.00s on Alpha Course; blank-time stub row should be ignored in recentFeed.
    const liveCsv = [
      "Athlete,Course,Result,Div,Date,Tag,Proof,🔥,Filmer",
      "INTERIM TOP TIME,Alpha Course,9.00,M,2026-03-01,Open,,0,",
      "Taylor Runner,Alpha Course,10.00,M,2026-03-05,Open,https://youtu.be/t1,0,",
      "Taylor Runner,Alpha Course,11.00,M,2026-03-10,Open,https://youtu.be/t2,0,",
      "Sam Tied,Alpha Course,10.00,M,2026-03-06,Open,https://youtu.be/s1,0,",
      "Taylor Runner,Beta Course,,M,2026-03-12,Open,,0,",
    ].join("\n");

    const state = computeAllState({
      rM: mensCsv,
      rF: "",
      rLive: liveCsv,
      rSet: setsCsv,
      hasTotalError: false,
      hasPartialError: false,
      seasonYear: 2026,
    });

    const tKey = normalizeName("Taylor Runner");
    // Coins: 1 unique course (0.1) + 0 wins (0.0, Interim holds #1) + 1 lead (0.2) = 0.30 (rerun does NOT add 0.1)
    expect(state.atMet[tKey].contributionScore).toBeCloseTo(0.3, 4);

    // 2026 course run counts: 3 real runs (Taylor x2 + Sam x1), excluding INTERIM TOP TIME
    const alpha2026 = state.courseList_2026.find((c) => c.name === "ALPHA COURSE");
    expect(alpha2026?.season26Runs).toBe(3);

    // RecentFeed ignores blank-time row and assigns rank >= 1 (never 0) for Taylor's slower 11.00s rerun
    expect(state.recentFeed).toHaveLength(3);
    const slowerRerun = state.recentFeed.find((r) => r.time === 11.0);
    expect(slowerRerun).toBeDefined();
    expect(slowerRerun?.rank).toBe(4); // behind Interim 9.00, Taylor 10.00, Sam 10.00
    expect(slowerRerun?.isCR).toBe(false);

    // HOF Medal Count: Interim is #1 -> Taylor (USA) & Sam (Canada) tie at rank #2 -> 0 Golds, 2 Silvers (1 USA, 1 Canada)
    const wof = calculateWofStats(
      state.data,
      state.atPerfs,
      state.lbAT,
      state.atMet,
      null,
      state.settersWithImpact,
      state.cMet,
      state.courseRunsHistory,
    );
    const usa = wof?.medalCount.find((m) => m.name === "USA");
    const canada = wof?.medalCount.find((m) => m.name === "CANADA");
    expect(usa?.gold).toBe(0);
    expect(usa?.silver).toBe(1);
    expect(canada?.gold).toBe(0);
    expect(canada?.silver).toBe(1);
  });

  it("matches city/state regions strictly without leaking entire countries via flag short-circuit", () => {
    const boulderCourse = { city: "Boulder", stateProv: "Colorado", country: "USA", flag: "🇺🇸" };
    const denverCourse = { city: "Denver", stateProv: "Colorado", country: "USA", flag: "🇺🇸" };
    const boulderMontanaCourse = { city: "Boulder", stateProv: "Montana", country: "USA", flag: "🇺🇸" };
    const londonCourse = { city: "London", stateProv: "", country: "United Kingdom", flag: "🇬🇧" };
    const denverPlayerWithBoulderTeam = {
      location: "Denver, Colorado, USA",
      country: "USA",
      region: "🇺🇸",
      teamLocation: "Boulder, Colorado, USA",
    };

    // City + State + Country target must NOT match other US cities or same-name city in another state
    const boulderTarget = { name: "BOULDER, COLORADO, USA", flag: "🇺🇸" };
    expect(matchesRegionTarget(boulderTarget, boulderCourse)).toBe(true);
    expect(matchesRegionTarget(boulderTarget, denverCourse)).toBe(false);
    expect(matchesRegionTarget(boulderTarget, boulderMontanaCourse)).toBe(false);
    expect(matchesRegionTarget(boulderTarget, londonCourse)).toBe(false);
    expect(matchesRegionTarget(boulderTarget, denverPlayerWithBoulderTeam)).toBe(true);

    // Single-city target (even if passed a country flag) must NOT match other US cities
    expect(matchesRegionTarget({ name: "BOULDER", flag: "🇺🇸" }, boulderCourse)).toBe(true);
    expect(matchesRegionTarget({ name: "BOULDER", flag: "🇺🇸" }, denverCourse)).toBe(false);

    // Country-level targets still match all courses in that country via flag/alias
    expect(matchesRegionTarget({ name: "USA", flag: "🇺🇸", type: "country" }, boulderCourse)).toBe(true);
    expect(matchesRegionTarget({ name: "USA", flag: "🇺🇸", type: "country" }, denverCourse)).toBe(true);
    expect(matchesRegionTarget({ name: "USA", flag: "🇺🇸", type: "country" }, londonCourse)).toBe(false);
    expect(matchesRegionTarget({ name: "UK", flag: "🇬🇧", type: "country" }, londonCourse)).toBe(true);

    // Special-Latin & accented diacritic folding across search, slugs, names, and regions
    expect(createSlug("Søren Łukasz")).toBe("soren-lukasz");
    expect(normalizeName("Søren Łukasz")).toBe("sorenlukasz");
    expect(normalizeForSearch("Wrocław Straße Cœur Ægir Đorđe")).toBe("wroclaw strasse coeur aegir dorde");
    const wroclawCourse = { city: "Wrocław", stateProv: "", country: "Poland", flag: "🇵🇱" };
    const evryCourse = { city: "Évry", stateProv: "", country: "France", flag: "🇫🇷" };
    expect(matchesRegionTarget({ name: "WROCLAW" }, wroclawCourse)).toBe(true);
    expect(matchesRegionTarget({ name: "EVRY" }, evryCourse)).toBe(true);
  });

  it("splits multi-setter strings consistently across commas, ampersands, slashes, and 'and'", () => {
    expect(splitNameList("Ryan Ford, Joey Jepsen & Taylor Carpenter / Alex One and Sam Two")).toEqual([
      "Ryan Ford",
      "Joey Jepsen",
      "Taylor Carpenter",
      "Alex One",
      "Sam Two",
    ]);
    expect(getNormalizedNameList(["Ryan Ford & Joey Jepsen", "Sam Two / Alex One"])).toEqual([
      normalizeName("Ryan Ford"),
      normalizeName("Joey Jepsen"),
      normalizeName("Sam Two"),
      normalizeName("Alex One"),
    ]);
  });

  it("keeps simulator newRank as 'UR' when an unranked athlete stays below qualification threshold", () => {
    const pool: PlayerProfile[] = [
      { pKey: "p1", name: "Ranked One", gender: "M", rating: 95, runs: 8, courses: 8, currentRank: 1 },
      { pKey: "p2", name: "Still Unranked", gender: "M", rating: 99, runs: 5, courses: 5, currentRank: "UR" },
    ];
    const fullLeaderboards: Record<string, Record<string, number>> = {
      C1: { p1: 10, p2: 10 },
      C2: { p1: 10, p2: 10 },
      C3: { p1: 10, p2: 10 },
      C4: { p1: 10, p2: 10 },
      C5: { p1: 10, p2: 10 },
      C6: { p1: 10 },
      C7: { p1: 10 },
      C8: { p1: 10 },
    };
    const originalRanks = computeOriginalRanks(pool);
    const impact = computeSimulatedGlobalImpact(
      pool[1], // 5 courses -> simulating C6 gives 6 courses (< 8 required for M)
      9.5,
      "C6",
      fullLeaderboards,
      pool,
      10.0,
      originalRanks,
    );
    expect(impact.originalRank).toBe("UR");
    expect(impact.newRank).toBe("UR");
    expect(impact.athletesDemoted).toBe(0);
  });

  it("ignores zero and negative run times in LIVE FEED so they cannot corrupt course records", () => {
    const mensCsv = [
      "Name,Country,Flag,LQ,Courses,Runs,Reruns,Points,Wins,Win %,🔥,IG",
      "Valid Runner,USA,🇺🇸,0,0,0,0,0,0,0,0,@valid",
      "Bad Row,USA,🇺🇸,0,0,0,0,0,0,0,0,@bad",
    ].join("\n");
    const setsCsv = [
      "Course,City,State,Country,Flag,Lead,Assistant,Open?,2026?,All-Time?",
      "Zero Guard,Boulder,CO,USA,🇺🇸,,,YES,YES,YES",
    ].join("\n");
    const liveCsv = [
      "Athlete,Course,Result,Div,Date,Tag,Proof,🔥,Filmer",
      "Bad Row,Zero Guard,0,M,2026-03-01,Open,,0,",
      "Bad Row,Zero Guard,-4.50,M,2026-03-02,Open,,0,",
      "Valid Runner,Zero Guard,12.50,M,2026-03-03,Open,,0,",
    ].join("\n");

    const state = computeAllState({
      rM: mensCsv,
      rF: "",
      rLive: liveCsv,
      rSet: setsCsv,
      hasTotalError: false,
      hasPartialError: false,
    });

    const validKey = normalizeName("Valid Runner");
    expect(state.lbAT.M["ZERO GUARD"]?.[validKey]).toBe(12.5);
    expect(Object.keys(state.lbAT.M["ZERO GUARD"] || {})).toHaveLength(1);
    expect(state.playerLB_AT.M[validKey]?.rating).toBeCloseTo(100, 4);
    expect(state.playerLB_AT.M[validKey]?.wins).toBe(1);
  });

  it("does not report #1 in simulator placement or live ladder when slower than an unlisted interim course record", () => {
    const interimCR = 17.0;
    const realRecords = [
      { pKey: "ryan", time: 20.35, pts: (17 / 20.35) * 100, rank: 2 },
      { pKey: "manuel", time: 21.85, pts: (17 / 21.85) * 100, rank: 3 },
      { pKey: "ramses", time: 22.09, pts: (17 / 22.09) * 100, rank: 4 },
    ];
    const pool: PlayerProfile[] = [
      { pKey: "ryan", name: "Ryan", gender: "M", rating: 83.54, runs: 1 },
      { pKey: "manuel", name: "Manuel", gender: "M", rating: 77.8, runs: 1 },
      { pKey: "ramses", name: "Ramses", gender: "M", rating: 76.96, runs: 1 },
    ];

    expect(computeSimulatedPlacement(17.5, realRecords, interimCR)).toBe(2);
    expect(computeSimulatedPlacement(17.0, realRecords, interimCR)).toBe(1);
    expect(computeSimulatedPlacement(16.5, realRecords, interimCR)).toBe(1);

    const ladderSlower = computeLiveLadderWindow(
      realRecords,
      "SIMULATED_USER",
      "YOU",
      17.5,
      (17 / 17.5) * 100,
      pool,
      interimCR,
    );
    expect(ladderSlower.find((r) => r.isMe)?.rank).toBe(2);
    expect(ladderSlower.find((r) => r.pKey === "ryan")?.rank).toBe(3);

    const ladderFaster = computeLiveLadderWindow(
      realRecords,
      "SIMULATED_USER",
      "YOU",
      16.5,
      100,
      pool,
      interimCR,
    );
    expect(ladderFaster.find((r) => r.isMe)?.rank).toBe(1);
    expect(ladderFaster.find((r) => r.pKey === "ryan")?.rank).toBe(2);
  });

  it("respects the 2026? eligibility column when filtering Season 2026 runs", () => {
    const mensCsv = [
      "Name,Country,Flag,LQ,Courses,Runs,Reruns,Points,Wins,Win %,🔥,IG",
      "Fast Athlete,USA,🇺🇸,0,0,0,0,0,0,0,0,@fast",
    ].join("\n");

    const setsCsv = [
      "Course,City,State,Country,Flag,Lead,Assistant,Open?,2026?,All-Time?",
      "Included 2026,Boulder,CO,USA,🇺🇸,Fast Athlete,,YES,YES,YES",
      "Excluded 2026,Denver,CO,USA,🇺🇸,Fast Athlete,,NO,NO,YES",
    ].join("\n");

    const liveCsv = [
      "Athlete,Course,Result,Div,Date,Tag,Proof,🔥,Filmer",
      "Fast Athlete,Included 2026,9.00,M,2026-06-01,,https://youtu.be/f1,0,",
      "Fast Athlete,Excluded 2026,12.00,M,2026-06-03,,https://youtu.be/e1,0,",
    ].join("\n");

    const state = computeAllState({
      rM: mensCsv,
      rF: "",
      rLive: liveCsv,
      rSet: setsCsv,
      hasTotalError: false,
      hasPartialError: false,
      seasonYear: 2026,
    });

    const fastKey = normalizeName("Fast Athlete");
    expect(state.atPerfs[fastKey]).toHaveLength(2);
    expect(state.season26Perfs[fastKey]).toHaveLength(1);
    expect(state.season26Perfs[fastKey]?.[0]?.label.toUpperCase()).toBe("INCLUDED 2026");
  });

  it("keeps computeOriginalRanks and computeSimulatedGlobalImpact consistent on exact LQ ties", () => {
    const athleteA: PlayerProfile = {
      pKey: "athletea",
      name: "Athlete A",
      gender: "M",
      rating: 100,
      runs: 10,
      courses: 8,
      currentRank: 1,
      latestRunDate: "2026-01-01T00:00:00.000Z",
    };
    const athleteB: PlayerProfile = {
      pKey: "athleteb",
      name: "Athlete B",
      gender: "M",
      rating: 100,
      runs: 8,
      courses: 8,
      currentRank: 2,
      latestRunDate: "2026-01-02T00:00:00.000Z",
    };
    const pool = [athleteA, athleteB];
    const lb: Record<string, Record<string, number>> = {
      "COURSE 1": { athletea: 10, athleteb: 10 },
    };
    const origRanks = computeOriginalRanks(pool);
    expect(origRanks.athletea).toBe(1);
    expect(origRanks.athleteb).toBe(2);

    // Simulating Athlete B's exact existing time must NOT report a fake rank jump to #1
    const sim = computeSimulatedGlobalImpact(athleteB, 10, "COURSE 1", lb, pool, 10, origRanks);
    expect(sim.newRank).toBe(2);
    expect(sim.athletesDemoted).toBe(0);
  });
});

describe("Activity consistency streaks & audit post templates", () => {
  it("computes 30d volume, current-year volume, 1-month grace current streak, and best streak", () => {
    const now = new Date("2026-06-15T12:00:00Z");
    const summary = computeActivityStreaks(
      [
        { date: "2025-09-10" },
        { date: "2025-10-05" },
        { date: "2025-11-12" },
        { date: "2025-12-20" },
        { date: "2026-03-04" },
        { date: "2026-04-18" },
        { date: "2026-05-22", count: 3 },
      ],
      now,
    );

    expect(summary.runs30d).toBe(3);
    expect(summary.runsYear).toBe(5);
    expect(summary.activeMonths).toBe(7);
    expect(summary.currentMonthStreak).toBe(3);
    expect(summary.bestMonthStreak).toBe(4);
  });

  it("resets currentMonthStreak to 0 when inactive beyond the 1-month grace window", () => {
    const now = new Date("2026-06-15T12:00:00Z");
    const summary = computeActivityStreaks(
      [{ date: "2026-03-10" }, { date: "2026-04-02" }],
      now,
    );
    expect(summary.currentMonthStreak).toBe(0);
    expect(summary.bestMonthStreak).toBe(2);
  });

  it("formats contextual Skool audit templates with 2-decimal precision", () => {
    const template = buildAuditPostTemplate({
      athleteName: "Joey Adrian",
      courseName: "TIVOLI",
      location: "Denver, CO, USA",
      runTimeSec: 14.2,
      filename: "tivoli_raw.mp4",
      fps: 60,
      checkpointCount: 5,
    });

    expect(template).toContain("Player: Joey Adrian");
    expect(template).toContain("Course: TIVOLI");
    expect(template).toContain("Location: Denver, CO, USA");
    expect(template).toContain("Time: 14.20");
    expect(template).not.toContain("Time: 14.20s");
    expect(template).toContain("Clip: tivoli_raw.mp4 | 60fps | 5 CPs marked");
    expect(template).toContain("Video Link:");
  });
});

describe("Multi-country splitting, flag pairing & townFlag isolation [SPEED-038]", () => {
  it("splits comma/slash/& multi-country strings without breaking 'and' inside country names", () => {
    const dual = resolveCountryEntities("Tunisia, France", "🇹🇳🇫🇷");
    expect(dual).toEqual([
      { key: "TUNISIA", name: "Tunisia", flag: "🇹🇳" },
      { key: "FRANCE", name: "France", flag: "🇫🇷" },
    ]);

    const hkUsa = resolveCountryEntities("Hong Kong / United States", "");
    expect(hkUsa).toEqual([
      { key: "HONG KONG", name: "Hong Kong", flag: "🇭🇰" },
      { key: "USA", name: "USA", flag: "🇺🇸" },
    ]);

    const saoTome = resolveCountryEntities("São Tomé and Príncipe, Portugal", "");
    expect(saoTome).toEqual([
      {
        key: "SAO TOME AND PRINCIPE",
        name: "São Tomé and Príncipe",
        flag: "🇸🇹",
      },
      { key: "PORTUGAL", name: "Portugal", flag: "🇵🇹" },
    ]);

    // Synthesizes multi-flag strings via fixCountryEntity
    expect(fixCountryEntity("Tunisia, France", "").flag).toBe("🇹🇳 🇫🇷");
  });

  it("ignores townFlag/gymFlag when resolving athlete nationality and deduplicates aliases", () => {
    // International athlete training in Denver (townFlag = 🇺🇸) must NOT be indexed as USA
    const internationalInDenver = resolvePlayerCountries({
      countryName: "Tunisia, France",
      region: "🇹🇳🇫🇷",
      townFlag: "🇺🇸",
      gymFlag: "🇺🇸",
      location: "UNKNOWN",
    });
    expect(internationalInDenver.map((c) => c.key)).toEqual([
      "TUNISIA",
      "FRANCE",
    ]);

    // Alias deduplication across England/UK and México/Mexico
    expect(normalizeCountryKey("England")).toBe("UK");
    expect(normalizeCountryKey("United Kingdom")).toBe("UK");
    expect(normalizeCountryKey("México")).toBe("MEXICO");
    expect(
      resolveCountryEntities("England, United Kingdom", "🏴󠁧󠁢󠁥󠁮󠁧󠁿🇬🇧").map((c) => c.key),
    ).toEqual(["UK"]);

    // Dual-country athlete with location: "UNKNOWN" still matches both country region pages
    expect(
      matchesRegionTarget(
        { name: "FRANCE", flag: "🇫🇷", type: "country" },
        { countryName: "Tunisia, France", region: "🇹🇳🇫🇷", location: "UNKNOWN" },
      ),
    ).toBe(true);
    expect(
      matchesRegionTarget(
        { name: "TUNISIA", flag: "🇹🇳", type: "country" },
        { countryName: "Tunisia, France", region: "🇹🇳🇫🇷", location: "UNKNOWN" },
      ),
    ).toBe(true);
    expect(
      matchesRegionTarget(
        { name: "USA", flag: "🇺🇸", type: "country" },
        {
          countryName: "Tunisia, France",
          region: "🇹🇳🇫🇷",
          townFlag: "🇺🇸",
          location: "UNKNOWN",
        },
      ),
    ).toBe(false);
  });
});

describe("Calendar date normalization & timestamped video URLs [SPEED-066 / SPEED-067]", () => {
  it("parses YYYY-MM-DD, midnight-UTC ISO, and M/D/YY(YY) into local-noon calendar dates while rejecting invalid rollovers", () => {
    const isoPlain = parseCalendarDate("2026-03-10");
    expect(isoPlain?.getFullYear()).toBe(2026);
    expect(isoPlain?.getMonth()).toBe(2);
    expect(isoPlain?.getDate()).toBe(10);

    const isoMidnightUtc = parseCalendarDate("2026-03-10T00:00:00.000Z");
    expect(isoMidnightUtc?.getFullYear()).toBe(2026);
    expect(isoMidnightUtc?.getMonth()).toBe(2);
    expect(isoMidnightUtc?.getDate()).toBe(10);

    const slashFull = parseCalendarDate("3/9/2026");
    expect(slashFull?.getFullYear()).toBe(2026);
    expect(slashFull?.getMonth()).toBe(2);
    expect(slashFull?.getDate()).toBe(9);

    const slashShort = parseCalendarDate("12/5/25");
    expect(slashShort?.getFullYear()).toBe(2025);
    expect(slashShort?.getMonth()).toBe(11);
    expect(slashShort?.getDate()).toBe(5);

    // Invalid calendar rollovers must return null
    expect(parseCalendarDate("2026-02-31")).toBeNull();
    expect(parseCalendarDate("2/30/2026")).toBeNull();
    expect(parseCalendarDate("13/10/2026")).toBeNull();
    expect(parseCalendarDate("")).toBeNull();

    expect(normalizeCalendarDateString("3/9/2026")).toBe("2026-03-09");
    expect(normalizeCalendarDateString("2026-03-10T00:00:00Z")).toBe("2026-03-10");
    expect(normalizeCalendarDateString("2026-02-31")).toBe("");
  });

  it("builds timestamped share URLs for YouTube, Vimeo, and direct media while returning null for Drive/Instagram", () => {
    expect(buildTimestampedVideoUrl("https://youtu.be/dQw4w9WgXcQ", 42.8)).toBe(
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s",
    );
    expect(
      buildTimestampedVideoUrl("https://www.youtube.com/shorts/abc123XYZ_-", 7),
    ).toBe("https://www.youtube.com/watch?v=abc123XYZ_-&t=7s");
    expect(buildTimestampedVideoUrl("https://vimeo.com/123456789", 15.4)).toBe(
      "https://vimeo.com/123456789#t=15s",
    );
    expect(
      buildTimestampedVideoUrl("https://cdn.apexspeedrun.com/clip.mp4", 9.9),
    ).toBe("https://cdn.apexspeedrun.com/clip.mp4#t=9");

    // Non-timestampable or invalid inputs return null
    expect(
      buildTimestampedVideoUrl(
        "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view",
        12,
      ),
    ).toBeNull();
    expect(
      buildTimestampedVideoUrl("https://www.instagram.com/reel/C12345/", 12),
    ).toBeNull();
    expect(buildTimestampedVideoUrl("https://youtu.be/dQw4w9WgXcQ", -1)).toBeNull();
  });
});
