import {
  createSlug,
  isPlaceholderPlayer,
  isSafeHttpUrl,
  normalizeName,
  splitNameList,
} from "./asr-utils.ts";
import { isIsoDateArtifactOceanCoords } from "./video-metadata.ts";
import type {
  ComputedASRState,
  CourseData,
  PlayerProfile,
  SetterProfile,
} from "../types.ts";

export interface SnapshotIntegrityStats {
  players: number;
  courses: number;
  setters: number;
  checkedRuns: number;
  checkedUrls: number;
  orphanSetterRefs: number;
}

export interface SnapshotIntegrityReport {
  ok: boolean;
  errors: string[];
  warnings: string[];
  stats: SnapshotIntegrityStats;
}

const BENIGN_EMPTY_CELL_RE = /^(-|—|n\/a|na|none|null|tbd|pending)$/i;
const SAFE_MAILTO_RE = /^mailto:[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/i;
const CONTROL_CHAR_RE = /\p{Cc}/u;

function isPathSafeSlug(slug: string): boolean {
  if (!slug || slug.length > 160) return false;
  if (CONTROL_CHAR_RE.test(slug)) return false;
  if (
    slug.includes("/") ||
    slug.includes("\\") ||
    slug.includes("..") ||
    /%2f|%5c|%00/i.test(slug)
  ) {
    return false;
  }
  return true;
}

function isIgnorableSetterToken(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || BENIGN_EMPTY_CELL_RE.test(trimmed)) return true;
  const upper = trimmed.toUpperCase();
  if (upper === "UNAFFILIATED" || upper === "UNKNOWN") return true;
  return isPlaceholderPlayer(trimmed);
}

function extractExplicitNumericCourseLevel(course: CourseData): number | null {
  const rawCandidate =
    course.difficulty ?? (course as { rating?: unknown }).rating;
  if (rawCandidate === null || rawCandidate === undefined) return null;
  if (typeof rawCandidate === "number") {
    return rawCandidate;
  }
  const trimmed = String(rawCandidate).trim();
  if (!trimmed || BENIGN_EMPTY_CELL_RE.test(trimmed)) return null;
  const stripped = trimmed.replace(/^lvl\s*/i, "").trim();
  if (/^[+-]?\d+(?:\.\d+)?$/.test(stripped)) {
    return Number(stripped);
  }
  return null;
}

/**
 * Build-time & server-side structural integrity audit for computed APEX SPEED RUN snapshots.
 * Enforces timed-sport invariants (strictly positive finite run times so LQ never divides by zero,
 * non-Null-Island & non-ISO-date-ocean coordinates, unique path-safe slugs, 0..100 course LVLs,
 * and safe HTTP(S) external URLs).
 */
export function auditSnapshotIntegrity(
  computed: ComputedASRState,
): SnapshotIntegrityReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  let checkedRuns = 0;
  let checkedUrls = 0;
  let orphanSetterRefs = 0;

  // 1. Collect real non-placeholder players across all snapshot surfaces
  const realPlayersByPKey = new Map<string, PlayerProfile>();
  const rawPlayers: Array<PlayerProfile | undefined> = [
    ...Object.values(computed?.atMet || {}),
    ...(computed?.season26Data || []),
    ...(computed?.data || []),
  ];

  for (const player of rawPlayers) {
    if (!player || player.isDivider) continue;
    const rawName = String(player.name || "").trim();
    if (!rawName || isPlaceholderPlayer(rawName)) continue;
    const pKey = normalizeName(player.pKey || rawName);
    if (!pKey) {
      errors.push(`Player "${rawName}" normalized to an empty pKey.`);
      continue;
    }
    if (!realPlayersByPKey.has(pKey)) {
      realPlayersByPKey.set(pKey, player);
    }
  }

  const courses: CourseData[] =
    Array.isArray(computed?.masterCourseList) &&
    computed.masterCourseList.length > 0
      ? computed.masterCourseList
      : Object.values(computed?.cMet || {});
  const setters = ((computed?.settersWithImpact || []) as SetterProfile[]).filter(
    (s) => s?.name && !isPlaceholderPlayer(s.name),
  );

  if (realPlayersByPKey.size === 0) {
    errors.push("Snapshot contains 0 real players.");
  }
  if (courses.length === 0) {
    errors.push("Snapshot contains 0 courses in masterCourseList/cMet.");
  }

  if (computed?.kpiStats) {
    const kpi = computed.kpiStats;
    if (!Number.isFinite(kpi.players) || kpi.players <= 0) {
      errors.push(`Invalid kpiStats.players count: ${String(kpi.players)}.`);
    }
    if (!Number.isFinite(kpi.courses) || kpi.courses <= 0) {
      errors.push(`Invalid kpiStats.courses count: ${String(kpi.courses)}.`);
    }
    if (!Number.isFinite(kpi.runs) || kpi.runs <= 0) {
      errors.push(`Invalid kpiStats.runs count: ${String(kpi.runs)}.`);
    }
    if (!Number.isFinite(kpi.countries) || kpi.countries <= 0) {
      errors.push(`Invalid kpiStats.countries count: ${String(kpi.countries)}.`);
    }
  }

  // 2. Player slug safety & collision detection across distinct pKeys
  const playerSlugOwners = new Map<string, { pKey: string; name: string }>();
  for (const [pKey, player] of realPlayersByPKey.entries()) {
    const slug = createSlug(player.name) || normalizeName(player.name);
    if (!isPathSafeSlug(slug)) {
      errors.push(
        `Player "${player.name}" produced unsafe or empty slug "${slug}".`,
      );
      continue;
    }
    const existing = playerSlugOwners.get(slug);
    if (existing && existing.pKey !== pKey) {
      errors.push(
        `Duplicate player slug "${slug}" shared by distinct players "${existing.name}" (${existing.pKey}) and "${player.name}" (${pKey}).`,
      );
    } else if (!existing) {
      playerSlugOwners.set(slug, { pKey, name: player.name });
    }
  }

  const knownPersonNorms = new Set<string>(realPlayersByPKey.keys());
  for (const key of Object.keys(computed?.setterMet || {})) {
    const norm = normalizeName(key);
    if (norm) knownPersonNorms.add(norm);
  }
  for (const setter of setters) {
    const norm = normalizeName(setter.name);
    if (norm) knownPersonNorms.add(norm);
  }

  const checkUrlField = (
    rawUrl: unknown,
    contextLabel: string,
    opts?: { allowMailto?: boolean },
  ) => {
    if (typeof rawUrl !== "string") return;
    const trimmed = rawUrl.trim();
    if (!trimmed || BENIGN_EMPTY_CELL_RE.test(trimmed)) return;
    checkedUrls++;
    if (opts?.allowMailto && SAFE_MAILTO_RE.test(trimmed)) return;
    if (!isSafeHttpUrl(trimmed)) {
      errors.push(
        `Unsafe or invalid URL in ${contextLabel}: "${trimmed.slice(0, 120)}".`,
      );
    }
  };

  // 3. Course slug uniqueness, LVL bounds (0..100), GPS coordinates, URLs & setter attribution
  const seenCourseNames = new Set<string>();
  const courseSlugOwners = new Map<string, string>();
  const warnedOrphanSetters = new Set<string>();

  for (const course of courses) {
    const rawName = String(course?.name || "").trim();
    const upper = rawName.toUpperCase();
    if (!upper) {
      errors.push("Encountered course with empty name in masterCourseList.");
      continue;
    }
    if (seenCourseNames.has(upper)) {
      errors.push(`Duplicate course entry "${upper}" in masterCourseList.`);
    }
    seenCourseNames.add(upper);

    const slug = createSlug(upper) || normalizeName(upper);
    if (!isPathSafeSlug(slug)) {
      errors.push(`Course "${upper}" produced unsafe or empty slug "${slug}".`);
    } else {
      const existingOwner = courseSlugOwners.get(slug);
      if (existingOwner && existingOwner !== upper) {
        errors.push(
          `Duplicate course slug "${slug}" shared by "${existingOwner}" and "${upper}".`,
        );
      } else {
        courseSlugOwners.set(slug, upper);
      }
    }

    const explicitLvl = extractExplicitNumericCourseLevel(course);
    if (
      explicitLvl !== null &&
      (!Number.isFinite(explicitLvl) || explicitLvl < 0 || explicitLvl > 100)
    ) {
      errors.push(
        `Course "${upper}" has out-of-range numeric LVL rating: ${String(explicitLvl)}.`,
      );
    }

    const totalRuns = Number(
      course.totalAllTimeRuns ?? course.totalRuns ?? 0,
    );
    if (!Number.isFinite(totalRuns) || totalRuns < 0) {
      errors.push(
        `Course "${upper}" has negative or non-finite run count: ${String(course.totalAllTimeRuns ?? course.totalRuns)}.`,
      );
    }

    if (course.parsedCoords !== null && course.parsedCoords !== undefined) {
      const coords = course.parsedCoords;
      if (
        !Array.isArray(coords) ||
        coords.length !== 2 ||
        !Number.isFinite(coords[0]) ||
        !Number.isFinite(coords[1])
      ) {
        errors.push(`Course "${upper}" has malformed parsedCoords.`);
      } else {
        const [lat, lng] = coords;
        if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
          errors.push(
            `Course "${upper}" has out-of-bounds coordinates [${lat}, ${lng}].`,
          );
        } else if (Math.abs(lat) < 1e-4 && Math.abs(lng) < 1e-4) {
          errors.push(`Course "${upper}" points to Null Island [0, 0].`);
        } else if (isIsoDateArtifactOceanCoords(lat, lng)) {
          errors.push(
            `Course "${upper}" has ISO-date South Atlantic Ocean artifact coordinates [${lat}, ${lng}].`,
          );
        }
      }
    }

    checkUrlField(course.demoVideo, `course "${upper}" demoVideo`);
    checkUrlField(course.videoUrl, `course "${upper}" videoUrl`);
    checkUrlField(course.sponsorLink, `course "${upper}" sponsorLink`, {
      allowMailto: true,
    });
    checkUrlField(course.setterTipUrl, `course "${upper}" setterTipUrl`);
    checkUrlField(course.bountyUrl, `course "${upper}" bountyUrl`);

    const rawLeadList = Array.isArray(course.leadSettersNormalized)
      ? course.leadSettersNormalized
      : splitNameList(course.leadSetters || course.setter);
    const rawAssistList = Array.isArray(course.assistantSettersNormalized)
      ? course.assistantSettersNormalized
      : splitNameList(course.assistantsetters);

    for (const rawSetter of [...rawLeadList, ...rawAssistList]) {
      const token = String(rawSetter || "").trim();
      if (isIgnorableSetterToken(token)) continue;
      const norm = normalizeName(token);
      if (!norm) continue;
      if (!knownPersonNorms.has(norm)) {
        orphanSetterRefs++;
        const warnKey = `${upper}::${norm}`;
        if (!warnedOrphanSetters.has(warnKey)) {
          warnedOrphanSetters.add(warnKey);
          warnings.push(
            `Course "${upper}" credits setter "${token}" not present in setter/player directories.`,
          );
        }
      }
    }
  }

  // 4. Timed-sport LQ division-by-zero & positive time invariants across lbAT, lbSeason26 & courseRunsHistory
  const checkBoardTimes = (
    boardMap: Record<string, Record<string, number>> | undefined,
    boardLabel: string,
  ) => {
    if (!boardMap) return;
    for (const [courseUpper, scores] of Object.entries(boardMap)) {
      if (!scores || typeof scores !== "object") continue;
      for (const [pKey, timeVal] of Object.entries(scores)) {
        checkedRuns++;
        const num = Number(timeVal);
        if (!Number.isFinite(num) || num <= 0) {
          errors.push(
            `Non-positive or non-finite run time (${String(timeVal)}) in ${boardLabel}["${courseUpper}"]["${pKey}"] — would corrupt LQ math.`,
          );
        }
      }
    }
  };

  checkBoardTimes(computed?.lbAT?.M, "lbAT.M");
  checkBoardTimes(computed?.lbAT?.F, "lbAT.F");
  checkBoardTimes(computed?.lbSeason26?.M, "lbSeason26.M");
  checkBoardTimes(computed?.lbSeason26?.F, "lbSeason26.F");

  const historyByCourse = computed?.courseRunsHistory || {};
  for (const [courseUpper, runs] of Object.entries(historyByCourse)) {
    if (!Array.isArray(runs)) continue;
    for (const run of runs) {
      checkedRuns++;
      const t = Number(run?.time ?? run?.num);
      if (!Number.isFinite(t) || t <= 0) {
        errors.push(
          `Non-positive or non-finite run time (${String(run?.time ?? run?.num)}) in courseRunsHistory["${courseUpper}"] (${String(run?.athlete || run?.pKey || "unknown")}).`,
        );
      }
      checkUrlField(
        run?.videoUrl,
        `courseRunsHistory["${courseUpper}"] (${String(run?.athlete || run?.pKey || "unknown")})`,
      );
    }
  }

  for (const item of computed?.recentFeed || []) {
    if (item?.time !== null && item?.time !== undefined) {
      const t = Number(item.time);
      if (!Number.isFinite(t) || t <= 0) {
        errors.push(
          `Non-positive or non-finite feed run time (${String(item.time)}) in recentFeed (${String(item?.name || "unknown")}).`,
        );
      }
    }
    checkUrlField(
      item?.videoUrl,
      `recentFeed (${String(item?.name || "unknown")} · ${String(item?.courseName || item?.course?.name || "unknown")})`,
    );
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stats: {
      players: realPlayersByPKey.size,
      courses: courses.length,
      setters: setters.length,
      checkedRuns,
      checkedUrls,
      orphanSetterRefs,
    },
  };
}

/**
 * Asserts structural snapshot integrity and throws an Error listing fatal violations.
 */
export function assertSnapshotIntegrity(
  computed: ComputedASRState,
  label = "snapshot",
): SnapshotIntegrityReport {
  const report = auditSnapshotIntegrity(computed);
  if (!report.ok) {
    const preview = report.errors.slice(0, 10).join(" | ");
    const suffix =
      report.errors.length > 10
        ? ` (+${report.errors.length - 10} more)`
        : "";
    throw new Error(
      `[${label}] Snapshot integrity audit failed with ${report.errors.length} error(s): ${preview}${suffix}`,
    );
  }
  return report;
}
