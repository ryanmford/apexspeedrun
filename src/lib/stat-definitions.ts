import { ACTIVE_SEASON_LABEL } from "./asr-utils";

export interface StatDefinition {
  title: string;
  description: string;
}

export type StatContext = "player" | "setter" | "team" | "region" | "course";

/**
 * Canonical definitions for official APEX SPEED RUN stats and course metrics.
 * Kept declarative, direct, and aligned with exact 2-decimal engine formulas.
 */
export const STAT_DEFINITIONS = {
  rank: {
    title: "Global Rank",
    description:
      `Division standing sorted by LQ. Requires 8+ unique courses All-Time (4+ Women) or 5+ in ${ACTIVE_SEASON_LABEL} (3+ Women).`,
  },
  rankUnqualified: {
    title: "Unranked (UR)",
    description:
      `Complete 8+ unique courses All-Time (4+ Women) or 5+ in ${ACTIVE_SEASON_LABEL} (3+ Women) to unlock an official global rank.`,
  },
  lq: {
    title: "Locomotive Quotient (LQ)",
    description:
      "Average score across your completed courses (Total Points ÷ Courses). Each course scores (All-Time Course Record ÷ Your Time) × 100. Record pace is always 100.00.",
  },
  cr: {
    title: "Course Records (CR)",
    description:
      "Courses where you hold the #1 fastest verified time in your division. Every active All-Time record scores 100.00 LQ.",
  },
  crRate: {
    title: "Course Record Rate (CR %)",
    description:
      "Percentage of your completed courses where you hold the #1 Course Record (CRs ÷ Courses).",
  },
  courses: {
    title: "Courses Completed",
    description:
      "Unique official courses where you have logged at least one verified run.",
  },
  totalPoints: {
    title: "Total Points",
    description:
      "Cumulative LQ points from your fastest run on each unique course (up to 100.00 per course).",
  },
  verifiedRuns: {
    title: "Verified Runs",
    description:
      "Total video-audited runs on the board, including first clears and faster reruns.",
  },
  fires: {
    title: "Fire Runs (🔥)",
    description:
      "Speed badges earned on sub-threshold course PRs. Men: <9.00 (🔥), <8.00 (🔥🔥), <7.00 (🔥🔥🔥). Women: <11.00 (🔥), <10.00 (🔥🔥), <9.00 (🔥🔥🔥).",
  },
  coins: {
    title: "Contribution Coins (🪙)",
    description:
      "Ecosystem contribution score: +0.10 per unique course completed, +0.10 per CR held, +0.20 per lead course set, and +0.10 per assist set.",
  },
  setterLevel: {
    title: "Setter Certification Level",
    description:
      "Unlocked by setting volume and community runs: LVL 1 (10+ sets, 20+ impact), LVL 2 (50+ sets, 250+ impact), LVL 3 (100+ sets, 1,000+ impact).",
  },
  setterImpact: {
    title: "Setter Impact",
    description:
      "Total verified runs logged by all players across the courses you set.",
  },
  teamImpact: {
    title: "Roster Setter Impact",
    description:
      "Total verified runs logged across official courses set by affiliated members.",
  },
  sets: {
    title: "Courses Set",
    description:
      "Official courses established and verified on the global map (Lead + Assist).",
  },
  leadAssistSets: {
    title: "Lead / Assist Sets",
    description:
      "Courses created as primary route architect (Lead, +0.20 🪙) versus co-designer and verifier (Assist, +0.10 🪙).",
  },
  films: {
    title: "Verified Films",
    description:
      "Official runs you captured behind the camera as credited filmer.",
  },
  avgSetLength: {
    title: "Average Set Length",
    description:
      "Mean running distance in meters across all official courses you helped set.",
  },
  joined: {
    title: "First Verified Activity",
    description:
      "Date of your earliest verified run or course set recorded in Apex Speed Run.",
  },
  teamPoints: {
    title: "Top-5 Squad Points",
    description:
      "Combined LQ points from the top 5 active affiliated players. Requires 3+ active players to earn an official team or gym rank; ties break by Top-5 avg LQ, then full roster points.",
  },
  teamRuns: {
    title: "Roster Runs",
    description:
      "Total video-verified runs logged by affiliated roster players.",
  },
  teamPlayers: {
    title: "Active Roster",
    description:
      "Affiliated players with verified runs recorded on the board. 3+ active players required to qualify for official standings.",
  },
  teamSetters: {
    title: "Roster Setters",
    description:
      "Affiliated course setters with published courses on the global map.",
  },
  medalGold: {
    title: "Gold Medals (🥇)",
    description:
      "#1 Course Record finishes held across the affiliated all-time roster.",
  },
  medalSilver: {
    title: "Silver Medals (🥈)",
    description:
      "#2 podium finishes held across the affiliated all-time roster.",
  },
  medalBronze: {
    title: "Bronze Medals (🥉)",
    description:
      "#3 podium finishes held across the affiliated all-time roster.",
  },
  regionCourses: {
    title: "Regional Courses",
    description:
      "Official outdoor courses mapped and verified inside this region.",
  },
  regionRuns: {
    title: "Regional Runs",
    description:
      "Total verified runs logged on courses located inside this region.",
  },
  courseDifficulty: {
    title: "Course Level (LVL 1–100)",
    description:
      "5-tier course difficulty scale: 1–19 Entry, 20–39 Core, 40–59 Solid, 60–79 Hard, 80–100 Apex.",
  },
  courseLength: {
    title: "Course Length",
    description:
      "Measured displacement path in meters from initial start contact to final stop contact.",
  },
  courseElevation: {
    title: "Elevation Change",
    description:
      "Net vertical climb (+) or drop (-) in meters from start block to stop block.",
  },
  courseAltitude: {
    title: "Course Altitude",
    description:
      "Elevation above sea level in meters at the course location.",
  },
  courseCheckpoints: {
    title: "Checkpoints",
    description:
      "Permanent urban landmarks you must pass through in sequence between start and stop touches.",
  },
  courseType: {
    title: "Terrain Type",
    description:
      "Surrounding urban or natural environment classification for the course.",
  },
  courseStart: {
    title: "Start Contact",
    description:
      "Initial hand or foot block contact that starts the official run clock.",
  },
  courseShape: {
    title: "Line Shape",
    description:
      "Spatial path geometry from start block to stop block (e.g., straight, loop, out-and-back).",
  },
  courseDateSet: {
    title: "Date Set",
    description:
      "Date this course was first established and verified on the global map.",
  },
  courseTextures: {
    title: "Surface Textures",
    description:
      "Friction changes underfoot and underhand along the line (e.g., concrete, brick, painted steel, grass).",
  },
  courseInterfaces: {
    title: "Tactile Interfaces",
    description:
      "Physical structures you vault, climb, or clear along the route (e.g., rails, walls, ledges, bollards).",
  },
} as const satisfies Record<string, StatDefinition>;

export function isEmojiOnlyStatLabel(label: string): boolean {
  const trimmed = label.trim();
  return trimmed === "🔥" || trimmed === "🪙";
}

/**
 * Resolves a canonical stat definition for compact KPI strips and spec grids
 * when an item omits explicit hintTitle/hint, scoped by entity context.
 */
export function resolveStatDefinition(
  label: string,
  context?: StatContext,
): StatDefinition | undefined {
  const key = label.trim().toUpperCase();
  if (!key) return undefined;

  if (key === "LQ" || key === "LQ RATING") return STAT_DEFINITIONS.lq;
  if (key === "RANK" || key === "GLOBAL RANK") return STAT_DEFINITIONS.rank;
  if (key === "UR" || key === "UNRANKED") return STAT_DEFINITIONS.rankUnqualified;
  if (key === "CR" || key === "CRS" || key === "COURSE RECORDS") return STAT_DEFINITIONS.cr;
  if (key === "CR %" || key === "CR RATE") return STAT_DEFINITIONS.crRate;
  if (key === "🔥" || key === "FIRES" || key === "FIRE RUNS") return STAT_DEFINITIONS.fires;
  if (key === "🪙" || key === "COINS") return STAT_DEFINITIONS.coins;
  if (key === "SETS" || key === "COURSES SET") return STAT_DEFINITIONS.sets;
  if (key === "LEAD / ASSIST" || key === "LEAD/ASSIST") return STAT_DEFINITIONS.leadAssistSets;
  if (key === "FILMS" || key === "VERIFIED FILMS") return STAT_DEFINITIONS.films;
  if (key === "AVG LENGTH" || key === "AVG SET LENGTH") return STAT_DEFINITIONS.avgSetLength;
  if (key === "JOINED" || key === "SINCE") return STAT_DEFINITIONS.joined;
  if (key === "SETTER LVL" || key === "LEVEL" || key === "DIFFICULTY") {
    return context === "course" ? STAT_DEFINITIONS.courseDifficulty : STAT_DEFINITIONS.setterLevel;
  }
  if (key === "IMPACT" || key === "SETTER IMPACT") {
    return context === "team" ? STAT_DEFINITIONS.teamImpact : STAT_DEFINITIONS.setterImpact;
  }
  if (key === "POINTS" || key === "PTS" || key === "SQUAD POINTS" || key === "TOTAL POINTS") {
    return context === "team" ? STAT_DEFINITIONS.teamPoints : STAT_DEFINITIONS.totalPoints;
  }
  if (key === "RUNS" || key === "VERIFIED RUNS" || key === "TOTAL RUNS") {
    if (context === "team") return STAT_DEFINITIONS.teamRuns;
    if (context === "region") return STAT_DEFINITIONS.regionRuns;
    return STAT_DEFINITIONS.verifiedRuns;
  }
  if (key === "COURSES") {
    return context === "region" ? STAT_DEFINITIONS.regionCourses : STAT_DEFINITIONS.courses;
  }
  if (key === "PLAYERS" || key === "ACTIVE ROSTER") {
    return context === "team" ? STAT_DEFINITIONS.teamPlayers : undefined;
  }
  if (key === "SETTERS") {
    return context === "team" ? STAT_DEFINITIONS.teamSetters : undefined;
  }
  if (key === "LENGTH") return STAT_DEFINITIONS.courseLength;
  if (key === "ELEVATION") return STAT_DEFINITIONS.courseElevation;
  if (key === "ALTITUDE") return STAT_DEFINITIONS.courseAltitude;
  if (key === "CHECKPOINTS") return STAT_DEFINITIONS.courseCheckpoints;
  if (key === "TYPE" || key === "TERRAIN") return STAT_DEFINITIONS.courseType;
  if (key === "START" || key === "START CONTACT") return STAT_DEFINITIONS.courseStart;
  if (key === "SHAPE") return STAT_DEFINITIONS.courseShape;
  if (key === "DATE SET") return STAT_DEFINITIONS.courseDateSet;
  if (key === "TEXTURES") return STAT_DEFINITIONS.courseTextures;
  if (key === "INTERFACES") return STAT_DEFINITIONS.courseInterfaces;

  return undefined;
}

