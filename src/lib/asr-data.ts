import {
  normalizeName,
  fixCountryEntity,
  cleanNumeric,
  getFireCountForRun,
  isPlaceholderPlayer,
  csvToObjects,
  CONFIG,
  getNormalizedNameList,
  parseCourseDifficulty,
  parseCoords,
  normalizeCountryKey,
  normalizeForSearch,
  resolveCountryEntities,
  sanitizeExternalUrl,
  createTimeoutSignal,
  parseCalendarDate,
  normalizeCalendarDateString,
  parseCanonicalDayMs,
  resolveActiveSeasonYear,
} from "./asr-utils.ts";
import type {
  CourseData,
  CourseRunEntry,
  GenderedCourseBoards,
  PlayerPerformance,
  PlayerProfile,
  PlayerTeamRef,
  RawBestRun,
  RecentFeedItem,
  SetterProfile,
  SubmissionStatusEntry,
} from "../types.ts";

const parseSafeDate = (dStr: string | null | undefined): Date | null =>
  parseCalendarDate(dStr);

const comparePlayersByTiebreaker = (a: PlayerProfile, b: PlayerProfile): number => {
  if (Math.abs((b.rating || 0) - (a.rating || 0)) > 0.000001) {
    return (b.rating || 0) - (a.rating || 0);
  }
  if ((b.runs || 0) !== (a.runs || 0)) {
    return (b.runs || 0) - (a.runs || 0);
  }
  return parseCanonicalDayMs(a.latestRunDate) - parseCanonicalDayMs(b.latestRunDate);
};

const isFootwearTeam = (name: string, shoeField?: string): boolean => {
  if (!name) return false;
  const nLow = name.toLowerCase().trim();
  const shoeKeywords = [
    "vans", "salomon", "feiyue", "adidas", "puma", "nike",
    "strike mvmnt", "strike movement", "new balance", "inov-8",
    "merrell", "asics", "reebok", "saucony", "hoka", "on running",
    "trail running", "ultrarange", "speedcross", "haze", "trainer",
    "shoes", "footwear", "equipment",
  ];
  if (shoeKeywords.some((kw) => nLow === kw || nLow.includes(kw))) {
    return true;
  }
  if (shoeField) {
    const sLow = shoeField.toLowerCase().trim();
    if (sLow && sLow !== "-" && (nLow.includes(sLow) || sLow.includes(nLow))) {
      return true;
    }
  }
  return false;
};

const extractPlayerTeams = (
  headers: string[] = [],
  raw: string[] = [],
  shoeField?: string,
): PlayerTeamRef[] => {
  const teams: PlayerTeamRef[] = [];
  for (let i = 0; i < headers.length; i++) {
    const h = (headers[i] || "").toLowerCase().trim();
    if (!/^team(\s*\d+)?$/.test(h)) continue;

    const tName = (raw[i] || "").trim();
    if (!tName || tName.toUpperCase() === "UNAFFILIATED" || isFootwearTeam(tName, shoeField)) {
      continue;
    }

    let loc = "";
    let flag = "";
    const next1 = (headers[i + 1] || "").toLowerCase().trim();
    const next2 = (headers[i + 2] || "").toLowerCase().trim();
    if (next1 && /loc/i.test(next1)) {
      loc = (raw[i + 1] || "").trim();
    }
    if (next2 && /flag/i.test(next2)) {
      flag = (raw[i + 2] || "").trim();
    } else if (next1 && /flag/i.test(next1)) {
      flag = (raw[i + 1] || "").trim();
    }

    teams.push({ name: tName, location: loc, flag });
  }
  return teams;
};

const RANKING_MAPPING = {
  name: ["name", "athlete", "player"],
  country: ["country"],
  flag: ["flag"],
  rating: ["lq", "ovr", "overall", "rating"],
  courses: ["courses"],
  pts: ["points", "pts", "asr"],
  runs: ["runs", "totalruns", "total", "#"],
  reruns: ["reruns"],
  wins: ["wins", "victories"],
  sets: ["sets", "total sets"],
  contribution: ["🪙", "contribution"],
  fire: ["🔥", "fire"],
  ig: ["ig", "instagram", "social"],
  avg: ["avg. time", "avg time", "average", "avg"],
  cert: ["setter lvl", "cert", "level", "certification"],
  location: ["home town", "hometown", "location", "city", "region"],
  townFlag: ["home town flag", "hometown flag", "town flag"],
  homeGym: ["home gym", "gym"],
  homeGymLocation: ["home gym location", "gym location", "gym loc"],
  gymFlag: ["home gym flag", "gym flag"],
  shoe: ["shoes", "shoe", "footwear"],
  shoeSize: ["shoe size", "size"],
};

const SET_LIST_MAPPING = {
  course: ["course", "track", "level"],
  length: ["length (m)", "length", "dist"],
  elev: ["elevation (m)", "elevation", "elev", "gain"],
  checkpoints: ["checkpoints", "checkpoint count", "cp", "cps"],
  rating: ["rating", "diff", "difficulty"],
  type: ["type", "style"],
  textures: ["textures", "texture"],
  interfaces: ["interfaces", "interface"],
  shape: ["shape"],
  city: ["city", "location"],
  country: ["country", "nation"],
  flag: ["flag", "emoji"],
  dateSet: ["date set", "set on", "updated"],
  demo: ["course rules", "rules", "demo", "video", "url"],
  coverImage: ["img", "pic", "photo", "cover", "image", "coverimage"],
  coords: ["coordinates", "coords", "coord", "gps", "pin"],
  googleMaps: ["google maps"],
  state: ["state/province", "state", "prov", "region"],
  leads: ["leads", "lead", "lead setter", "leadsetters"],
  assists: ["assistants", "assistant", "assistant setter", "assistantsetters"],
  setterTipUrl: ["tip link", "setter tip", "tip the setter", "venmo", "cashapp"],
  bountyAmount: ["bounty", "bounty amount", "prize"],
  bountyUrl: ["bounty link", "bounty url", "treasury link"],
  isOpen: ["open?"],
  is2026: ["2026?", "season?", "active season?"],
  isAllTime: ["all-time?"],
  startType: ["start"],
  sponsorName: ["sponsor", "sponsor name", "course sponsor sponsor"],
  sponsorLink: ["sponsor link"],
  runId: ["run id", "send id", "submission id"],
};

const SETTER_MAPPING = {
  name: ["name", "setter"],
  leads: ["leads", "lead"],
  assists: ["assists", "assist", "assistant"],
  sets: ["sets", "total sets"],
  country: ["country", "nation"],
  flag: ["flag", "emoji", "region"],
  ig: ["ig", "instagram"],
  contribution: ["🪙", "contribution"],
  cert: ["setter lvl", "cert", "level", "certification"],
  location: ["home town", "hometown", "location", "city"],
  townFlag: ["home town flag", "hometown flag", "town flag"],
  homeGym: ["home gym", "gym"],
  homeGymLocation: ["home gym location", "gym location", "gym loc"],
  gymFlag: ["home gym flag", "gym flag"],
  shoe: ["shoes", "shoe", "footwear"],
};

const LIVE_FEED_MAPPING = {
  athlete: ["player", "athlete", "name"],
  course: ["course", "track", "level"],
  result: ["time", "result", "pb"],
  gender: ["division", "div", "gender", "sex"],
  date: ["date", "day", "timestamp"],
  tag: ["event", "tag", "category", "season"],
  proof: ["video proof", "proof", "video", "link", "url"],
  fire: ["🔥"],
  filmer: ["filmer", "videographer", "filmed by"],
  runId: ["run id", "send id", "submission id"],
  status: ["status", "audit", "✅ / ❌", "verified"],
  reviewNote: ["review note", "note", "audit note", "reason"],
};

const SUBMISSION_RECEIPT_ID_RE = /^(?:RUN|CRS)-[A-Z0-9]{4,12}$/;

const extractClaimedTimeSec = (raw: string | number | null | undefined): number | null => {
  if (raw === undefined || raw === null || raw === "") return null;
  const direct = cleanNumeric(raw);
  if (direct !== null && direct > 0) return direct;
  const stripped = String(raw)
    .replace(/[⏳❌]/g, "")
    .replace(/\b(?:PENDING|REJECTED)\b/gi, "")
    .trim();
  if (!stripped) return null;
  const parsed = cleanNumeric(stripped);
  return parsed !== null && parsed > 0 ? parsed : null;
};

export interface ProcessLiveFeedResult {
  allTimePerformances: Record<string, PlayerPerformance[]>;
  season26Performances: Record<string, PlayerPerformance[]>;
  allTimeRankings: PlayerProfile[];
  season26Rankings: PlayerProfile[];
  allTimeLeaderboards: GenderedCourseBoards;
  season26Leaderboards: GenderedCourseBoards;
  athleteMetadata: Record<string, PlayerProfile>;
  athleteDisplayNameMap: Record<string, string>;
  courseMetadata: Record<string, CourseData>;
  courseRunsHistory: Record<string, CourseRunEntry[]>;
  season26CourseRunsCount: Record<string, number>;
  atRawBest: Record<string, Record<string, RawBestRun>>;
  season26RawBest: Record<string, Record<string, RawBestRun>>;
  filmerCredits: Record<string, number>;
  recentFeed: RecentFeedItem[];
  submissionStatuses: Record<string, SubmissionStatusEntry>;
}

export function sanitizeIgHandle(raw: string | undefined | null): string {
  return String(raw || "")
    .replace(/(https?:\/\/)?(www\.)?instagram\.com\//i, "")
    .replace(/\?.*/, "")
    .replace(/@/g, "")
    .replace(/\/$/, "")
    .trim();
}

export function buildPersonSearchKey(
  person: {
    name?: string | null;
    countryName?: string | null;
    countryTerms?: string | null;
    igHandle?: string | null;
    location?: string | null;
    homeGym?: string | null;
    teams?: ReadonlyArray<string | PlayerTeamRef> | null;
  },
  priorSearchKey?: string | null,
): string {
  const teamNamesStr = (person.teams || [])
    .map((t) => (typeof t === "string" ? t : t?.name || ""))
    .join(" ");
  const composite = normalizeForSearch(
    [
      person.name || "",
      person.countryName || "",
      person.countryTerms || "",
      sanitizeIgHandle(person.igHandle),
      person.location || "",
      person.homeGym || "",
      teamNamesStr,
    ].join(" "),
  );
  if (!priorSearchKey) return composite;
  return normalizeForSearch(`${composite} ${priorSearchKey}`);
}

export const processRankingData = (csv: string, gender: "M" | "F"): PlayerProfile[] => {
  const dataRows = csvToObjects(csv, RANKING_MAPPING);
  return dataRows
    .map((vals, i): PlayerProfile | null => {
      const pName = (vals.name || "").trim() || "UNKNOWN";
      if (pName.length < 2 || isPlaceholderPlayer(pName)) return null;

      const fixed = fixCountryEntity(vals.country || "", vals.flag || "");
      const rawIg = sanitizeIgHandle(vals.ig);

      const pLocation = (vals.location || "").trim() || CONFIG.FALLBACKS.UNKNOWN_LOCATION;
      const pHomeGym = (vals.homeGym || "").trim() || CONFIG.FALLBACKS.UNAFFILIATED;
      const pTeamLocation = (vals.homeGymLocation || "").trim();

      const shoeField = (vals.shoe || "").trim();
      const pTeams: PlayerTeamRef[] = extractPlayerTeams(vals.__headers, vals.__raw, shoeField);

      const townFlagRaw = (vals.townFlag || "").trim();
      const gymFlagRaw = (vals.gymFlag || "").trim();
      const townEntity = fixCountryEntity("", townFlagRaw);
      const gymEntity = fixCountryEntity("", gymFlagRaw);

      const countryTerms = resolveCountryEntities(vals.country, vals.flag)
        .map((c) => `${c.key} ${c.name}`)
        .join(" ");
      const searchKey = buildPersonSearchKey({
        name: pName,
        countryName: fixed.name,
        countryTerms,
        igHandle: rawIg,
        location: pLocation,
        homeGym: pHomeGym,
        teams: pTeams,
      });
      return {
        id: `${gender}-${normalizeName(pName)}-${i}`,
        name: pName,
        pKey: normalizeName(pName),
        gender,
        countryName: fixed.name,
        region: fixed.flag,
        location: pLocation,
        homeGym: pHomeGym,
        teams: pTeams,
        teamLocation: pTeamLocation,
        townFlag: townEntity.flag,
        gymFlag: gymEntity.flag,
        igHandle: rawIg,
        rating: cleanNumeric(vals.rating) || 0,
        courses: Math.floor(cleanNumeric(vals.courses) || 0),
        runs: Math.floor(cleanNumeric(vals.runs) || 0),
        wins: Math.floor(cleanNumeric(vals.wins) || 0),
        pts: cleanNumeric(vals.pts) || 0,
        sets: Math.floor(cleanNumeric(vals.sets) || 0),
        contributionScore: cleanNumeric(vals.contribution) || 0,
        allTimeFireCount: Math.floor(cleanNumeric(vals.fire) || 0),
        avgTime: cleanNumeric(vals.avg) || 0,
        certLevel: (vals.cert || "").trim().toUpperCase() || "NONE",
        shoe: (vals.shoe || "").trim(),
        shoeSize: (vals.shoeSize || "").trim(),
        searchKey,
      };
    })
    .filter((p): p is PlayerProfile => p !== null);
};

export const processSetListData = (
  csv: string,
  outSubmissionStatuses?: Record<string, SubmissionStatusEntry>,
): Record<string, CourseData> => {
  const dataRows = csvToObjects(csv, SET_LIST_MAPPING);
  const map: Record<string, CourseData> = {};
  dataRows.forEach((vals) => {
    const rawCourse = (vals.course || "").trim().toUpperCase();
    if (rawCourse) {
      const isOpenRaw = vals.isOpen ? String(vals.isOpen).toUpperCase().trim() : "";
      const is2026Raw = vals.is2026 ? String(vals.is2026).toUpperCase().trim() : "";
      const isAllTimeRaw = vals.isAllTime ? String(vals.isAllTime).toUpperCase().trim() : "";

      const isOpenCourse = isOpenRaw === "YES" || isOpenRaw === "TRUE" || isOpenRaw.includes("OPEN");
      const is2026Course =
        is2026Raw === "YES" ||
        is2026Raw === "TRUE" ||
        /\b20\d{2}\b/.test(is2026Raw);
      const isAllTimeCourse = isAllTimeRaw === "YES" || isAllTimeRaw === "TRUE" || isAllTimeRaw.includes("ALL");

      const seasonFlags: Record<number, boolean> = {};
      let activeSeasonOverride: boolean | undefined;
      let anyDynamicSeasonApproved = false;
      let anyDynamicSeasonPending = false;
      let hasDynamicSeasonValue = false;
      const headers = vals.__headers || [];
      const rawCells = vals.__raw || [];
      for (let hIdx = 0; hIdx < headers.length; hIdx++) {
        const hNorm = String(headers[hIdx] || "").trim().toLowerCase();
        const yearMatch = hNorm.match(/^(20\d{2})\?$/);
        const isGenericSeasonCol = hNorm === "season?" || hNorm === "active season?";
        if (!yearMatch && !isGenericSeasonCol) continue;
        const cell = String(rawCells[hIdx] || "").toUpperCase().trim();
        if (!cell) continue;
        hasDynamicSeasonValue = true;
        if (cell === "PENDING" || cell.includes("⏳")) {
          anyDynamicSeasonPending = true;
          continue;
        }
        const mentionedYears = cell.match(/\b20\d{2}\b/g);
        if (mentionedYears && mentionedYears.length > 0) {
          for (const yStr of mentionedYears) {
            seasonFlags[Number(yStr)] = true;
          }
          if (yearMatch) {
            const colYr = Number(yearMatch[1]);
            if (!(colYr in seasonFlags)) {
              seasonFlags[colYr] = false;
            }
          }
          anyDynamicSeasonApproved = true;
          continue;
        }
        const approved = cell === "YES" || cell === "TRUE";
        if (yearMatch) {
          seasonFlags[Number(yearMatch[1])] = approved;
        } else {
          activeSeasonOverride = approved;
        }
        if (approved) anyDynamicSeasonApproved = true;
      }

      const isPendingName = /\(PENDING\)\s*$/i.test(rawCourse);
      const cleanCourseName = rawCourse.replace(/\s*\(PENDING\)\s*$/i, "").trim();
      const rawRunId = (vals.runId || "").trim().toUpperCase();
      const hasReceiptId = SUBMISSION_RECEIPT_ID_RE.test(rawRunId);

      const isExplicitPending =
        isPendingName ||
        isAllTimeRaw === "PENDING" ||
        is2026Raw === "PENDING" ||
        isAllTimeRaw.includes("⏳") ||
        is2026Raw.includes("⏳") ||
        anyDynamicSeasonPending;
      const hasLifecycleValue = Boolean(
        isAllTimeRaw || is2026Raw || hasDynamicSeasonValue,
      );
      const isApprovedSet =
        !isExplicitPending &&
        (!hasLifecycleValue ||
          isAllTimeCourse ||
          is2026Course ||
          anyDynamicSeasonApproved);

      if (hasReceiptId && outSubmissionStatuses) {
        if (isExplicitPending) {
          outSubmissionStatuses[rawRunId] = {
            status: "pending",
            course: cleanCourseName || undefined,
          };
        } else if (!isApprovedSet) {
          outSubmissionStatuses[rawRunId] = {
            status: "rejected",
            course: cleanCourseName || undefined,
          };
        } else {
          outSubmissionStatuses[rawRunId] = {
            status: "approved",
            course: cleanCourseName || rawCourse,
          };
        }
      }

      if (!isApprovedSet) {
        return;
      }

      const course = cleanCourseName || rawCourse;
      const fixed = fixCountryEntity(vals.country || "", vals.flag || "");
      const rulesVideoFromCol = (vals.demo || "").trim();
      const sponsorName = (vals.sponsorName || "").trim();
      const sponsorLink = sanitizeExternalUrl(vals.sponsorLink) || "";
      const setterTipUrl = sanitizeExternalUrl(vals.setterTipUrl) || undefined;
      const bountyAmount = (vals.bountyAmount || "").trim() || undefined;
      const bountyUrl = sanitizeExternalUrl(vals.bountyUrl) || undefined;
      const leadsRaw = (vals.leads || "").trim();
      const assistsRaw = (vals.assists || "").trim();
      const coordsRaw = (vals.coords || "").trim();

      map[course] = {
        name: course,
        isOpenCourse,
        is2026Course,
        isAllTimeCourse,
        ...(activeSeasonOverride !== undefined ? { activeSeasonOverride } : {}),
        ...(Object.keys(seasonFlags).length > 0 ? { seasonFlags } : {}),
        flag: fixed.flag || "🏳️",
        city: (vals.city || "").trim().toUpperCase() || "UNKNOWN",
        stateProv: (vals.state || "").trim().toUpperCase(),
        country: fixed.name.toUpperCase() || "UNKNOWN",
        difficulty: parseCourseDifficulty((vals.rating || "").trim()),
        length: (vals.length || "").trim(),
        elevation: (vals.elev || "").trim(),
        checkpoints: (vals.checkpoints || "").trim() || undefined,
        type: (vals.type || "").trim(),
        textures: (vals.textures || "").trim(),
        interfaces: (vals.interfaces || "").trim(),
        shape: (vals.shape || "").trim(),
        startType: (vals.startType || "").trim(),
        googleMaps: (vals.googleMaps || "").trim(),
        dateSet:
          normalizeCalendarDateString((vals.dateSet || "").trim()) ||
          (vals.dateSet || "").trim(),
        setter: leadsRaw + (assistsRaw ? `, ${assistsRaw}` : ""),
        leadSetters: leadsRaw,
        leadSettersNormalized: getNormalizedNameList(leadsRaw),
        assistantsetters: assistsRaw,
        assistantSettersNormalized: getNormalizedNameList(assistsRaw),
        setterTipUrl,
        bountyAmount,
        bountyUrl,
        demoVideo: rulesVideoFromCol || (vals.demo || "").trim(),
        coverImage: (vals.coverImage || "").trim(),
        coordinates: coordsRaw,
        parsedCoords: parseCoords(coordsRaw),
        sponsorName,
        sponsorLink,
        searchKey: normalizeForSearch(
          `${course} ${vals.city || ""} ${vals.state || ""} ${fixed.name} ${(vals.city || "").replace(/ /g, "")}`,
        ),
      };
    }
  });
  return map;
};

export const processSettersData = (csv: string): SetterProfile[] => {
  const dataRows = csvToObjects(csv, SETTER_MAPPING);
  return dataRows
    .map((vals, i): SetterProfile | null => {
      const name = (vals.name || "").trim();
      if (!name || isPlaceholderPlayer(name)) return null;
      const fixed = fixCountryEntity(vals.country || "", vals.flag || "");

      const pLocation = (vals.location || "").trim() || CONFIG.FALLBACKS.UNKNOWN_LOCATION;
      const pHomeGym = (vals.homeGym || "").trim() || CONFIG.FALLBACKS.UNAFFILIATED;

      const townFlagRaw = (vals.townFlag || "").trim();
      const gymFlagRaw = (vals.gymFlag || "").trim();
      const townEntity = fixCountryEntity("", townFlagRaw);
      const gymEntity = fixCountryEntity("", gymFlagRaw);

      const shoeField = (vals.shoe || "").trim();
      const pTeams: PlayerTeamRef[] = extractPlayerTeams(vals.__headers, vals.__raw, shoeField);

      const rawIg = sanitizeIgHandle(vals.ig);
      const countryTerms = resolveCountryEntities(vals.country, vals.flag)
        .map((c) => `${c.key} ${c.name}`)
        .join(" ");
      return {
        id: `setter-${normalizeName(name)}-${i}`,
        name,
        pKey: normalizeName(name),
        region: fixed.flag || "🏳️",
        location: pLocation,
        homeGym: pHomeGym,
        teams: pTeams,
        townFlag: townEntity.flag,
        gymFlag: gymEntity.flag,
        countryName: fixed.name,
        igHandle: rawIg,
        sets: cleanNumeric(vals.sets) || 0,
        leads: cleanNumeric(vals.leads) || 0,
        assists: cleanNumeric(vals.assists) || 0,
        contributionScore: cleanNumeric(vals.contribution) || 0,
        certLevel: (vals.cert || "").trim().toUpperCase() || "NONE",
        searchKey: buildPersonSearchKey({
          name,
          countryName: fixed.name,
          countryTerms,
          igHandle: rawIg,
          location: pLocation,
          homeGym: pHomeGym,
          teams: pTeams,
        }),
      };
    })
    .filter((s): s is SetterProfile => s !== null);
};

export function shouldPromoteDisplayName(
  currentName: string | undefined | null,
  candidateName: string | undefined | null,
): boolean {
  const next = String(candidateName || "").trim();
  if (!next) return false;
  const curr = String(currentName || "").trim();
  if (!curr) return true;
  const currHasSpace = /\s/.test(curr);
  const nextHasSpace = /\s/.test(next);
  if (!currHasSpace && nextHasSpace) return true;
  if (currHasSpace && !nextHasSpace) return false;
  return next.length > curr.length;
}

export function isCourseEligibleForSeason(
  course: Partial<CourseData> | undefined,
  activeSeasonYear: number,
): boolean {
  if (!course) return true;
  if (
    course.seasonFlags &&
    Object.prototype.hasOwnProperty.call(course.seasonFlags, activeSeasonYear)
  ) {
    return Boolean(course.seasonFlags[activeSeasonYear]);
  }
  if (course.activeSeasonOverride !== undefined) {
    return Boolean(course.activeSeasonOverride);
  }
  if (activeSeasonYear > 2026) {
    if (course.isAllTimeCourse !== undefined || course.is2026Course !== undefined) {
      return Boolean(course.isAllTimeCourse || course.is2026Course);
    }
    return true;
  }
  return course.is2026Course !== false;
}

export const processLiveFeedData = (
  csv: string,
  athleteMetadata: Record<string, PlayerProfile> = {},
  courseSetMap: Record<string, CourseData> = {},
  initialSubmissionStatuses: Record<string, SubmissionStatusEntry> = {},
  seasonYear?: number,
  displayNameHints: Record<string, string> = {},
): ProcessLiveFeedResult => {
  const activeSeasonYear =
    typeof seasonYear === "number" && Number.isFinite(seasonYear) && seasonYear >= 2026
      ? Math.trunc(seasonYear)
      : resolveActiveSeasonYear();
  const activeSeasonYearStr = String(activeSeasonYear);
  const activeSeasonTwoDigit = activeSeasonYearStr.slice(-2);
  const submissionStatuses: Record<string, SubmissionStatusEntry> = {
    ...initialSubmissionStatuses,
  };
  const result: ProcessLiveFeedResult = {
    allTimePerformances: {},
    season26Performances: {},
    allTimeRankings: [],
    season26Rankings: [],
    allTimeLeaderboards: { M: {}, F: {} },
    season26Leaderboards: { M: {}, F: {} },
    athleteMetadata,
    athleteDisplayNameMap: {},
    courseMetadata: courseSetMap,
    courseRunsHistory: {},
    season26CourseRunsCount: {},
    atRawBest: {},
    season26RawBest: {},
    filmerCredits: {},
    recentFeed: [],
    submissionStatuses,
  };
  if (!csv) return result;
  const lines = csv
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((l) => l.trim());
  let hIdx = -1;
  for (let i = 0; i < Math.min(10, lines.length); i++) {
    if (/athlete|name|player|course|track|pb|result/i.test(lines[i])) {
      hIdx = i;
      break;
    }
  }
  if (hIdx === -1) return result;

  const dataRows = csvToObjects(csv, LIVE_FEED_MAPPING, hIdx);
  const hasCourseCatalog = Object.keys(courseSetMap).length > 0;
  const allTimeAthleteBestTimes: Record<string, Record<string, RawBestRun>> = {};
  const allTimeCourseRunCounts: Record<string, Record<string, number>> = {};
  const allTimeCourseLeaderboards: GenderedCourseBoards = { M: {}, F: {} };
  const allTimeAthleteTotalSubmissions: Record<string, number> = {};
  const season26AthleteBestTimes: Record<string, Record<string, RawBestRun>> = {};
  const season26CourseRunCounts: Record<string, Record<string, number>> = {};
  const season26CourseLeaderboards: GenderedCourseBoards = { M: {}, F: {} };
  const season26AthleteTotalSubmissions: Record<string, number> = {};
  const athleteDisplayNameMap: Record<string, string> = {};
  const filmerCreditsCount: Record<string, number> = {};
  const courseRunsHistory: Record<string, CourseRunEntry[]> = {};
  const season26CourseRunsCount: Record<string, number> = {};
  const approvedRowIndices = new Set<number>();

  dataRows.forEach((vals, rowIdx) => {
    const pName = (vals.athlete || "").trim();
    const rawCourse = (vals.course || "").trim();
    const normC = rawCourse.toUpperCase();
    const cleanCourseName = normC.replace(/\s*\(PENDING\)\s*$/i, "").trim();
    const rawRunId = (vals.runId || "").trim().toUpperCase();
    const hasReceiptId = SUBMISSION_RECEIPT_ID_RE.test(rawRunId);
    const rawStatus = (vals.status || "").trim().toUpperCase();
    const rawResultStr = String(vals.result ?? "").trim();
    const reviewNote = (vals.reviewNote || "").trim() || undefined;
    const numericValue = cleanNumeric(vals.result);
    const claimedTimeSec = extractClaimedTimeSec(vals.result);

    const priorSetStatus = hasReceiptId ? submissionStatuses[rawRunId] : undefined;
    const isRejectedRow =
      rawStatus.includes("❌") ||
      rawStatus === "REJECTED" ||
      rawStatus === "NO" ||
      rawResultStr.includes("❌") ||
      /\bREJECTED\b/i.test(rawResultStr) ||
      priorSetStatus?.status === "rejected";

    const isUnpublishedNewCourse =
      /\(PENDING\)\s*$/i.test(normC) ||
      priorSetStatus?.status === "pending" ||
      (rawRunId.startsWith("CRS-") && hasCourseCatalog && !courseSetMap[normC]);

    const isPendingRow =
      !isRejectedRow &&
      (rawStatus.includes("⏳") ||
        rawStatus === "PENDING" ||
        rawResultStr.includes("⏳") ||
        /\bPENDING\b/i.test(rawResultStr) ||
        isUnpublishedNewCourse);

    if (hasReceiptId) {
      const resolvedCourse = priorSetStatus?.course || cleanCourseName || undefined;
      if (isRejectedRow) {
        submissionStatuses[rawRunId] = {
          status: "rejected",
          note: reviewNote,
          course: resolvedCourse,
          timeSec: claimedTimeSec ?? undefined,
        };
      } else if (isPendingRow || numericValue === null || numericValue <= 0) {
        submissionStatuses[rawRunId] = {
          status: "pending",
          note: reviewNote,
          course: resolvedCourse,
          timeSec: claimedTimeSec ?? undefined,
        };
      } else {
        submissionStatuses[rawRunId] = {
          status: "approved",
          note: reviewNote,
          course: normC || resolvedCourse,
          timeSec: numericValue,
        };
      }
    }

    if (
      !pName ||
      !rawCourse ||
      isRejectedRow ||
      isPendingRow ||
      numericValue === null ||
      numericValue <= 0 ||
      (hasCourseCatalog && !courseSetMap[normC])
    ) {
      return;
    }

    approvedRowIndices.add(rowIdx);

    const rawGenderValue = (vals.gender || "").toUpperCase().trim();
    const baseKey = normalizeName(pName);
    const pGender: "M" | "F" =
      rawGenderValue.startsWith("W") || rawGenderValue.startsWith("F")
        ? "F"
        : rawGenderValue.startsWith("M")
          ? "M"
          : athleteMetadata[baseKey]?.gender || "M";

    let pKey = baseKey;
    if (isPlaceholderPlayer(pName)) {
      pKey = `${baseKey}-${pGender.toLowerCase()}`;
    }

    const isPlaceholder = isPlaceholderPlayer(pName);
    const parsedDateIso = vals.date
      ? normalizeCalendarDateString(vals.date) || null
      : null;
    const proofUrl = (vals.proof || "").trim();

    if (!isPlaceholder) {
      const hintedName = displayNameHints[pKey];
      const effectiveName = shouldPromoteDisplayName(pName, hintedName)
        ? hintedName!
        : pName;

      if (!athleteMetadata[pKey]) {
        athleteMetadata[pKey] = {
          pKey,
          name: effectiveName,
          gender: pGender,
          rating: 0,
          runs: 0,
          region: "🏳️",
          location: "",
          homeGym: "",
          teamLocation: "",
          countryName: "",
          searchKey: normalizeForSearch(effectiveName),
        };
      } else if (shouldPromoteDisplayName(athleteMetadata[pKey].name, effectiveName)) {
        const prevSearchKey = athleteMetadata[pKey].searchKey;
        athleteMetadata[pKey].name = effectiveName;
        athleteMetadata[pKey].searchKey = buildPersonSearchKey(
          athleteMetadata[pKey],
          prevSearchKey,
        );
      }

      const canonicalPlayerName = athleteMetadata[pKey]?.name || effectiveName;
      if (!courseRunsHistory[normC]) courseRunsHistory[normC] = [];
      courseRunsHistory[normC].push({
        pKey,
        athlete: canonicalPlayerName,
        gender: pGender,
        course: rawCourse,
        num: numericValue,
        time: numericValue,
        videoUrl: proofUrl,
        date: parsedDateIso,
        feedOrder: rowIdx,
      });

      athleteDisplayNameMap[pKey] = canonicalPlayerName;

      allTimeAthleteTotalSubmissions[pKey] = (allTimeAthleteTotalSubmissions[pKey] || 0) + 1;

      const rawFilmer = (vals.filmer || "").trim();
      if (rawFilmer) {
        getNormalizedNameList(rawFilmer).forEach((filmerKey) => {
          if (!filmerKey || filmerKey === "na" || filmerKey === "none") return;
          filmerCreditsCount[filmerKey] = (filmerCreditsCount[filmerKey] || 0) + 1;
        });
      }

      if (!allTimeCourseRunCounts[pKey]) allTimeCourseRunCounts[pKey] = {};
      allTimeCourseRunCounts[pKey][normC] = (allTimeCourseRunCounts[pKey][normC] || 0) + 1;

      if (!allTimeAthleteBestTimes[pKey]) allTimeAthleteBestTimes[pKey] = {};
      const prevAtBest = allTimeAthleteBestTimes[pKey][normC];
      if (!prevAtBest || numericValue <= prevAtBest.num) {
        const isExactTie = Boolean(prevAtBest && numericValue === prevAtBest.num);
        // LIVE sheet is newest-first: when an athlete ties their own PB time, <= keeps the chronologically earliest run (larger rowIdx)
        allTimeAthleteBestTimes[pKey][normC] = {
          label: rawCourse,
          value: vals.result,
          num: numericValue,
          videoUrl: proofUrl || (isExactTie ? prevAtBest?.videoUrl || "" : ""),
          date: parsedDateIso ?? (isExactTie ? prevAtBest?.date ?? null : null),
          feedOrder: rowIdx,
          runCount: allTimeCourseRunCounts[pKey][normC],
        };
      } else {
        prevAtBest.runCount = allTimeCourseRunCounts[pKey][normC];
      }
    }

    if (!allTimeCourseLeaderboards[pGender][normC]) {
      allTimeCourseLeaderboards[pGender][normC] = {};
    }
    if (
      !allTimeCourseLeaderboards[pGender][normC][pKey] ||
      numericValue < allTimeCourseLeaderboards[pGender][normC][pKey]
    ) {
      allTimeCourseLeaderboards[pGender][normC][pKey] = numericValue;
    }

    const tagString = (vals.tag || "").toUpperCase();
    let isActiveSeasonRun = false;
    if (tagString.includes(activeSeasonYearStr)) {
      isActiveSeasonRun = true;
    } else if (vals.date) {
      const dateStr = String(vals.date).trim();
      const slashSuffixRe = new RegExp(`\\/(?:20)?${activeSeasonTwoDigit}(?:\\s|$)`);
      if (
        dateStr.includes(activeSeasonYearStr) ||
        slashSuffixRe.test(dateStr) ||
        dateStr.endsWith(`/${activeSeasonTwoDigit}`)
      ) {
        isActiveSeasonRun = true;
      } else {
        const d = parseSafeDate(dateStr);
        if (d && d.getFullYear() === activeSeasonYear) isActiveSeasonRun = true;
      }
    }

    const isCourseInSeason = isCourseEligibleForSeason(
      courseSetMap[normC],
      activeSeasonYear,
    );
    if (isActiveSeasonRun && isCourseInSeason) {
      if (!isPlaceholder) {
        if (!season26CourseRunCounts[pKey]) season26CourseRunCounts[pKey] = {};
        season26CourseRunCounts[pKey][normC] = (season26CourseRunCounts[pKey][normC] || 0) + 1;

        if (!season26AthleteBestTimes[pKey]) season26AthleteBestTimes[pKey] = {};
        const prev26Best = season26AthleteBestTimes[pKey][normC];
        if (!prev26Best || numericValue <= prev26Best.num) {
          const isExact26Tie = Boolean(prev26Best && numericValue === prev26Best.num);
          season26AthleteBestTimes[pKey][normC] = {
            label: rawCourse,
            value: vals.result,
            num: numericValue,
            videoUrl: proofUrl || (isExact26Tie ? prev26Best?.videoUrl || "" : ""),
            date: parsedDateIso ?? (isExact26Tie ? prev26Best?.date ?? null : null),
            feedOrder: rowIdx,
            runCount: season26CourseRunCounts[pKey][normC],
          };
        } else {
          prev26Best.runCount = season26CourseRunCounts[pKey][normC];
        }
        season26AthleteTotalSubmissions[pKey] = (season26AthleteTotalSubmissions[pKey] || 0) + 1;
        season26CourseRunsCount[normC] = (season26CourseRunsCount[normC] || 0) + 1;
      }
      if (!season26CourseLeaderboards[pGender][normC]) {
        season26CourseLeaderboards[pGender][normC] = {};
      }
      if (
        !season26CourseLeaderboards[pGender][normC][pKey] ||
        numericValue < season26CourseLeaderboards[pGender][normC][pKey]
      ) {
        season26CourseLeaderboards[pGender][normC][pKey] = numericValue;
      }
    }
  });

  // Back-propagate canonical promoted display names onto display-name map & earlier run history rows
  Object.keys(athleteMetadata).forEach((pKey) => {
    const canonical = athleteMetadata[pKey]?.name;
    if (canonical && !isPlaceholderPlayer(canonical)) {
      athleteDisplayNameMap[pKey] = canonical;
    }
  });
  Object.values(courseRunsHistory).forEach((entries) => {
    entries.forEach((entry) => {
      const canonical = entry.pKey ? athleteMetadata[entry.pKey]?.name : undefined;
      if (canonical && !isPlaceholderPlayer(canonical)) {
        entry.athlete = canonical;
      }
    });
  });

  const buildPerfs = (
    source: Record<string, Record<string, RawBestRun>>,
    mode: "all-time" | "2026" = "all-time",
  ): Record<string, PlayerPerformance[]> => {
    const res: Record<string, PlayerPerformance[]> = {};
    const memoizedBoards: Record<
      string,
      { record: number; rankMap: Map<string, number> }
    > = {};

    Object.keys(source).forEach((pKey) => {
      const pGender: "M" | "F" = athleteMetadata[pKey]?.gender || "M";
      let fireTotal = 0;
      res[pKey] = Object.entries(source[pKey]).map(([normL, data]) => {
        const boardKey = `${pGender}-${normL}-${mode}`;
        if (!memoizedBoards[boardKey]) {
          const allTimeBoard = (allTimeCourseLeaderboards[pGender] || {})[normL] || {};
          const contextBoard =
            mode === "2026"
              ? (season26CourseLeaderboards[pGender] || {})[normL] || {}
              : allTimeBoard;
          const atVals = Object.values(allTimeBoard).filter((v) => v > 0);
          const ctxVals = Object.values(contextBoard).filter((v) => v > 0);
          const record = atVals.length
            ? Math.min(...atVals)
            : ctxVals.length
              ? Math.min(...ctxVals)
              : 0;
          const sorted = Object.entries(contextBoard).sort((a, b) => a[1] - b[1]);
          let currentRank = 1;
          let prevTime = -1;
          const rankMap = new Map<string, number>();
          sorted.forEach((e, idx) => {
            const time = e[1];
            if (time !== prevTime) {
              currentRank = idx + 1;
              prevTime = time;
            }
            rankMap.set(e[0], currentRank);
          });
          memoizedBoards[boardKey] = { record, rankMap };
        }

        const { record, rankMap } = memoizedBoards[boardKey];
        const rank = rankMap.get(pKey) || 0;
        const fires = getFireCountForRun(data.num, pGender);
        const courseMeta = courseSetMap[normL];
        const lqPoints = record > 0 && data.num > 0 ? (record / data.num) * 100 : 0;
        fireTotal += fires;
        return {
          label: data.label,
          value: data.value,
          num: data.num,
          time: data.num,
          rank,
          pts: lqPoints,
          points: lqPoints,
          videoUrl: data.videoUrl,
          date: data.date,
          fireCount: fires,
          city: courseMeta?.city,
          country: courseMeta?.country,
          location: courseMeta?.city || courseMeta?.country,
          feedOrder: data.feedOrder,
          ...(data.runCount && data.runCount > 1 ? { runCount: data.runCount } : {}),
        };
      });

      if (athleteMetadata[pKey]) {
        if (mode === "all-time") {
          athleteMetadata[pKey].allTimeFireCount = fireTotal;
        } else if (mode === "2026") {
          athleteMetadata[pKey].season26FireCount = fireTotal;
        }
        athleteMetadata[pKey].films = filmerCreditsCount[pKey] || 0;
      }
    });
    return res;
  };

  result.allTimePerformances = buildPerfs(allTimeAthleteBestTimes, "all-time");
  result.season26Performances = buildPerfs(season26AthleteBestTimes, "2026");
  Object.keys(athleteMetadata).forEach((pKey) => {
    athleteMetadata[pKey].films = filmerCreditsCount[pKey] || 0;
  });
  result.allTimeLeaderboards = allTimeCourseLeaderboards;
  result.season26Leaderboards = season26CourseLeaderboards;
  result.season26RawBest = season26AthleteBestTimes;
  result.athleteDisplayNameMap = athleteDisplayNameMap;
  result.courseRunsHistory = courseRunsHistory;
  result.season26CourseRunsCount = season26CourseRunsCount;
  result.atRawBest = allTimeAthleteBestTimes;
  result.filmerCredits = filmerCreditsCount;

  const chronologicalRuns = dataRows
    .map((run, feedOrder) => ({ run, feedOrder }))
    .filter(({ run, feedOrder }) => {
      if (!approvedRowIndices.has(feedOrder)) return false;
      const pName = (run.athlete || "").trim();
      return !isPlaceholderPlayer(pName);
    })
    .sort((a, b) => {
      const dateA = a.run.date ? parseSafeDate(a.run.date)?.getTime() || 0 : 0;
      const dateB = b.run.date ? parseSafeDate(b.run.date)?.getTime() || 0 : 0;
      if (dateB !== dateA) return dateB - dateA;
      // LIVE sheet inserts newest runs at the top: smaller feedOrder = more recent on the same calendar day
      return a.feedOrder - b.feedOrder;
    })
    .slice(0, 100);

  const recentFeedMemoBoards: Record<string, [string, number][]> = {};
  result.recentFeed = chronologicalRuns.map(({ run, feedOrder }, i): RecentFeedItem => {
    const pName = (run.athlete || "").trim();
    const courseName = (run.course || "").trim();
    const normC = courseName.toUpperCase();
    const numericValue = cleanNumeric(run.result);
    const pKey = normalizeName(pName);
    const athleteMeta = athleteMetadata[pKey];
    const pGender: "M" | "F" = athleteMeta?.gender || "M";

    const boardKey = `${pGender}-${normC}`;
    let sortedResults = recentFeedMemoBoards[boardKey];
    if (!sortedResults) {
      const courseRecords = (allTimeCourseLeaderboards[pGender] || {})[normC] || {};
      sortedResults = Object.entries(courseRecords).sort((a, b) => a[1] - b[1]);
      recentFeedMemoBoards[boardKey] = sortedResults;
    }

    const runRank =
      numericValue !== null
        ? sortedResults.filter((entry) => entry[1] < numericValue).length + 1
        : 0;
    const fireCount = numericValue !== null ? getFireCountForRun(numericValue, pGender) : 0;

    return {
      id: `feed-${i}`,
      name: athleteMeta?.name || pName,
      athlete: athleteMeta,
      courseName,
      course: { ...(courseSetMap[normC] || {}), name: courseName },
      result: run.result,
      time: numericValue,
      videoUrl: (run.proof || "").trim(),
      isCR: runRank === 1 && !isPlaceholderPlayer(pName),
      rank: runRank,
      fireCount,
      feedOrder,
      timeString:
        (run.date && normalizeCalendarDateString(run.date)) ||
        run.date ||
        "LATEST",
    };
  });

  const getLatestRunDate = (perfs: PlayerPerformance[]): string | undefined => {
    let latestMs = -Infinity;
    let latestIso: string | undefined;
    for (const p of perfs) {
      if (!p.date) continue;
      const ms = parseCanonicalDayMs(p.date);
      if (!Number.isFinite(ms)) continue;
      if (ms > latestMs) {
        latestMs = ms;
        latestIso = normalizeCalendarDateString(p.date) || undefined;
      }
    }
    return latestIso;
  };

  result.season26Rankings = Object.keys(athleteMetadata)
    .filter((k) => {
      const meta = athleteMetadata[k];
      const perfs = result.season26Performances[k] || [];
      return !isPlaceholderPlayer(meta.name) && perfs.length > 0;
    })
    .map((pKey): PlayerProfile => {
      const meta = athleteMetadata[pKey];
      const perfs = result.season26Performances[pKey] || [];
      const totalPts = perfs.reduce((sum, p) => sum + (p.points || 0), 0);
      return {
        ...meta,
        id: `season26-${pKey}`,
        rating: perfs.length > 0 ? totalPts / perfs.length : 0,
        courses: perfs.length,
        runs: Math.max(season26AthleteTotalSubmissions[pKey] || 0, perfs.length),
        latestRunDate: getLatestRunDate(perfs),
        wins: perfs.filter((p) => p.rank === 1).length,
        pts: totalPts,
        sets: meta.sets || 0,
        season26FireCount: perfs.reduce((sum, p) => sum + (p.fireCount || 0), 0),
      };
    })
    .sort(comparePlayersByTiebreaker);

  result.allTimeRankings = Object.keys(athleteMetadata)
    .filter((k) => {
      const meta = athleteMetadata[k];
      const perfs = result.allTimePerformances[k] || [];
      return (
        !isPlaceholderPlayer(meta.name) &&
        (perfs.length > 0 || (meta.sets || 0) > 0 || (meta.contributionScore || 0) > 0)
      );
    })
    .map((pKey): PlayerProfile => {
      const meta = athleteMetadata[pKey];
      const perfs = result.allTimePerformances[pKey] || [];
      const totalPts = perfs.reduce((sum, p) => sum + (p.points || 0), 0);
      const uniqueCities = new Set<string>();
      const uniqueCountries = new Set<string>();
      perfs.forEach((run) => {
        const courseKey = String(run.label || run.name || run.course || "").toUpperCase();
        const courseMeta = (courseKey && courseSetMap[courseKey]) || undefined;
        const city = String(run.city || courseMeta?.city || "").trim().toUpperCase();
        const country = normalizeCountryKey(String(run.country || courseMeta?.country || ""));
        if (city && city !== "UNKNOWN" && city !== "N/A" && city !== "NONE") {
          uniqueCities.add(city);
        }
        if (country) {
          uniqueCountries.add(country);
        }
      });
      return {
        ...meta,
        id: `at-${pKey}`,
        rating: perfs.length > 0 ? totalPts / perfs.length : 0,
        courses: perfs.length,
        runs: Math.max(allTimeAthleteTotalSubmissions[pKey] || 0, perfs.length),
        latestRunDate: getLatestRunDate(perfs),
        wins: perfs.filter((p) => p.rank === 1).length,
        pts: totalPts,
        sets: meta.sets || 0,
        allTimeFireCount: perfs.reduce((sum, p) => sum + (p.fireCount || 0), 0),
        cities: uniqueCities.size,
        countries: uniqueCountries.size,
      };
    })
    .sort(comparePlayersByTiebreaker);

  return result;
};

export { calculateWofStats, type MedalRow } from "./asr-simulation.ts";

export const fetchGoogleSheetCSV = async (sheetId: string, gid: string): Promise<string> => {
  const cacheBucket = Math.floor(Date.now() / 300000); // 5 mins cache bucket for gviz
  const directUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&gid=${gid}&cb=${cacheBucket}`;
  const isStaticDeploy = (() => {
    try {
      return String(import.meta.env.VITE_STATIC_DEPLOY || "").toLowerCase() === "true";
    } catch {
      return false;
    }
  })();

  let response = await fetch(directUrl, {
    signal: createTimeoutSignal(15000),
  }).catch(() => null);

  if ((!response || !response.ok) && !isStaticDeploy) {
    const proxyUrl = `/api/proxy-sheet?gid=${gid}&cb=${cacheBucket}`;
    response = await fetch(proxyUrl, {
      signal: createTimeoutSignal(15000),
    });
  }

  if (!response || !response.ok) {
    throw new Error(`Failed to fetch spreadsheet: ${response?.statusText || "Unknown Network Error"}`);
  }

  return response.text();
};
