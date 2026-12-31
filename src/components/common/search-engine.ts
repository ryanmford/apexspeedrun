import { computePinnedAthleteCourseRadar } from "../../lib/asr-simulation";
import {
  getCourseRating,
  getCourseTierConfig,
  normalizeForSearch,
  normalizeName,
  rankSearchMatch,
} from "../../lib/asr-utils";
import {
  classifyCoordsToWorldRegion,
  loadCoarseHomeAnchor,
  resolveRegionalWorldView,
} from "../views/map/map-utils";
import type {
  CourseData,
  PlayerProfile,
  SearchLocationItem,
  SetterProfile,
} from "../../types";

type RadarInput = Parameters<typeof computePinnedAthleteCourseRadar>[0];

const VIDEO_LAB_SEARCH_KEY = normalizeForSearch(
  "ASR Video Lab stopwatch timer run compare checkpoints overlays annotator",
);
const VIDEO_LAB_DIRECT_TERMS = normalizeForSearch(
  "asr video lab stopwatch timer compare checkpoints overlays annotator",
);

export function buildIndexedSearchLocations(
  masterCourseList: CourseData[],
  precomputedLocations?: SearchLocationItem[] | null,
): SearchLocationItem[] {
  if (precomputedLocations && precomputedLocations.length > 0) {
    return precomputedLocations;
  }
  const locationMap = new Map<string, SearchLocationItem>();
  masterCourseList.forEach((c) => {
    if (c.city || c.stateProv || c.country) {
      const city = c.city || "";
      const stateProv = c.stateProv || "";
      const country = c.country || "";
      const locKey = normalizeForSearch(`${city}, ${stateProv}, ${country}`);
      const existing = locationMap.get(locKey);
      if (!existing) {
        const locName = [city, stateProv, country].filter(Boolean).join(", ");
        const normName = normalizeForSearch(locName);
        locationMap.set(locKey, {
          name: locName,
          city,
          stateProv,
          country,
          flag: c.flag || "",
          courseCount: 1,
          type: "region",
          searchKey: normName,
          normCity: normalizeForSearch(city),
          normState: normalizeForSearch(stateProv),
          normCountry: normalizeForSearch(country),
          normName,
        });
      } else {
        existing.courseCount += 1;
      }
    }
  });
  return Array.from(locationMap.values()).sort(
    (a, b) => b.courseCount - a.courseCount,
  );
}

export function createSingleCharPrefixMatcher(
  normalizedQuery: string,
): (primary?: string, alt?: string) => boolean {
  return (primary?: string, alt?: string) => {
    const p = normalizeForSearch(primary || "");
    const a = alt ? normalizeForSearch(alt) : "";
    return (
      p.startsWith(normalizedQuery) ||
      p.split(/\s+/).some((w) => w.startsWith(normalizedQuery)) ||
      a.startsWith(normalizedQuery)
    );
  };
}

export function evaluateVideoLabSearchIntent(
  searchTerms: string[],
  isSingleChar: boolean,
): { matchesVideoLab: boolean; videoLabIsPrimaryIntent: boolean } {
  const matchesVideoLab =
    !isSingleChar &&
    searchTerms.every((term) => VIDEO_LAB_SEARCH_KEY.includes(term));
  const videoLabIsPrimaryIntent =
    matchesVideoLab &&
    searchTerms.some((term) => VIDEO_LAB_DIRECT_TERMS.includes(term));
  return { matchesVideoLab, videoLabIsPrimaryIntent };
}

export function filterAndRankSearchLocations(
  indexedLocations: SearchLocationItem[],
  normalizedQuery: string,
  searchTerms: string[],
  isSingleChar: boolean,
): SearchLocationItem[] {
  const matchesPrefix = createSingleCharPrefixMatcher(normalizedQuery);
  return indexedLocations
    .filter((l) => {
      if (isSingleChar) return matchesPrefix(l.city || l.name, l.name);
      const key = l.searchKey || normalizeForSearch(l.name);
      return searchTerms.every((term) => key.includes(term));
    })
    .sort((a, b) => {
      const ra = rankSearchMatch(normalizedQuery, a.city || a.name, a.name);
      const rb = rankSearchMatch(normalizedQuery, b.city || b.name, b.name);
      if (rb !== ra) return rb - ra;
      return b.courseCount - a.courseCount;
    });
}

export function filterAndRankSearchCourses(
  masterCourseList: CourseData[],
  normalizedQuery: string,
  searchTerms: string[],
  isSingleChar: boolean,
): CourseData[] {
  const matchesPrefix = createSingleCharPrefixMatcher(normalizedQuery);
  return masterCourseList
    .filter((c) => {
      if (isSingleChar) return matchesPrefix(c.name, c.city);
      const lvl = getCourseRating(c);
      const tierTag =
        lvl > 0 ? `lvl ${lvl} ${getCourseTierConfig(lvl).tierName}` : "";
      const baseKey =
        c.searchKey ||
        normalizeForSearch(
          `${c.name} ${c.city || ""} ${c.stateProv || ""} ${c.country || ""}`,
        );
      const key = tierTag ? `${baseKey} ${normalizeForSearch(tierTag)}` : baseKey;
      return searchTerms.every((term) => key.includes(term));
    })
    .sort((a, b) => {
      const ra = rankSearchMatch(normalizedQuery, a.name, a.searchKey);
      const rb = rankSearchMatch(normalizedQuery, b.name, b.searchKey);
      if (rb !== ra) return rb - ra;
      return (
        Number(b.totalAllTimeRuns || 0) - Number(a.totalAllTimeRuns || 0)
      );
    });
}

export function filterAndRankSearchPlayers(
  allPlayers: PlayerProfile[],
  normalizedQuery: string,
  searchTerms: string[],
  isSingleChar: boolean,
): PlayerProfile[] {
  const matchesPrefix = createSingleCharPrefixMatcher(normalizedQuery);
  return allPlayers
    .filter((p) => {
      if (isSingleChar) return matchesPrefix(p.name, p.igHandle);
      const key =
        p.searchKey ||
        normalizeForSearch(
          `${p.name} ${p.igHandle || ""} ${p.teams?.map((t) => t.name).join(" ") || ""} ${p.location || ""} ${p.homeGym || ""}`,
        );
      return searchTerms.every((term) => key.includes(term));
    })
    .sort((a, b) => {
      const ra = rankSearchMatch(normalizedQuery, a.name, a.searchKey);
      const rb = rankSearchMatch(normalizedQuery, b.name, b.searchKey);
      if (rb !== ra) return rb - ra;
      return Number(b.rating || 0) - Number(a.rating || 0);
    });
}

export function filterAndRankSearchSetters(
  settersList: SetterProfile[],
  normalizedQuery: string,
  searchTerms: string[],
  isSingleChar: boolean,
): SetterProfile[] {
  const matchesPrefix = createSingleCharPrefixMatcher(normalizedQuery);
  return settersList
    .filter((s) => {
      if (isSingleChar) return matchesPrefix(s.name, s.igHandle);
      const baseKey =
        s.searchKey || normalizeForSearch(`${s.name} ${s.location || ""}`);
      const igKey = s.igHandle ? normalizeForSearch(s.igHandle) : "";
      const key = igKey ? `${baseKey} ${igKey}` : baseKey;
      return searchTerms.every((term) => key.includes(term));
    })
    .sort((a, b) => {
      const altA = [a.igHandle, a.location].filter(Boolean).join(" ");
      const altB = [b.igHandle, b.location].filter(Boolean).join(" ");
      const ra = rankSearchMatch(normalizedQuery, a.name, altA);
      const rb = rankSearchMatch(normalizedQuery, b.name, altB);
      if (rb !== ra) return rb - ra;
      return Number(b.impact || 0) - Number(a.impact || 0);
    });
}

export interface SuggestedCourseSelections {
  boostCourses: Array<{ course: CourseData; realisticLqGain: number }>;
  pickedCourses: CourseData[];
  sectionTitle: string;
}

export function pickSuggestedSearchCourses(params: {
  masterCourseList: CourseData[];
  pinnedPlayer: PlayerProfile | null;
  atPerfs?: Record<string, NonNullable<RadarInput["performances"]>>;
  lbAT?: {
    M?: RadarInput["courseLeaderboards"];
    F?: RadarInput["courseLeaderboards"];
  };
  cMet: Record<string, CourseData>;
  userLocation: [number, number] | null;
}): SuggestedCourseSelections {
  const { masterCourseList, pinnedPlayer, atPerfs, lbAT, cMet, userLocation } =
    params;
  const boostCourses: Array<{ course: CourseData; realisticLqGain: number }> = [];
  const addedCourseNames = new Set<string>();

  if (pinnedPlayer) {
    const pKey = pinnedPlayer.pKey || normalizeName(pinnedPlayer.name);
    const pPerfs = atPerfs?.[pKey] || [];
    const pGender: "M" | "F" = pinnedPlayer.gender === "F" ? "F" : "M";
    const radar = computePinnedAthleteCourseRadar({
      player: pinnedPlayer,
      performances: pPerfs,
      courseLeaderboards: lbAT?.[pGender],
      mode: "all-time",
      coursesCountFallback: pinnedPlayer.courses,
    });
    radar.sortedBoostTargets.slice(0, 3).forEach((t) => {
      const c = cMet[t.courseName.toUpperCase()];
      if (!c) return;
      addedCourseNames.add(c.name.toUpperCase());
      boostCourses.push({ course: c, realisticLqGain: t.realisticLqGain });
    });
  }

  const userRegion = resolveRegionalWorldView({
    userLocation: userLocation ?? loadCoarseHomeAnchor(),
  }).regionId;
  const sortedCourses = [...masterCourseList].sort(
    (a, b) =>
      Number(b.totalAllTimeRuns || 0) - Number(a.totalAllTimeRuns || 0),
  );
  const regionalCourses = sortedCourses.filter(
    (c) =>
      c?.name &&
      !addedCourseNames.has(c.name.toUpperCase()) &&
      classifyCoordsToWorldRegion(c.parsedCoords) === userRegion,
  );
  const remainingSlots = Math.max(0, 5 - boostCourses.length);
  const pickedCourses: CourseData[] = [];
  for (const c of regionalCourses) {
    if (pickedCourses.length >= remainingSlots) break;
    addedCourseNames.add(c.name.toUpperCase());
    pickedCourses.push(c);
  }
  if (pickedCourses.length < remainingSlots) {
    for (const c of sortedCourses) {
      if (pickedCourses.length >= remainingSlots) break;
      if (!c?.name || addedCourseNames.has(c.name.toUpperCase())) continue;
      addedCourseNames.add(c.name.toUpperCase());
      pickedCourses.push(c);
    }
  }

  const sectionTitle =
    boostCourses.length > 0
      ? "Suggested courses"
      : regionalCourses.length > 0
        ? "Popular in your region"
        : "Popular courses";

  return { boostCourses, pickedCourses, sectionTitle };
}
