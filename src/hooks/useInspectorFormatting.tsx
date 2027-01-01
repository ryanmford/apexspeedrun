import { useCallback, useMemo } from "react";
import {
  normalizeName,
  getNormalizedNameList,
  cleanNumeric,
  isPlaceholderPlayer,
  isQualifiedTeam,
  parseCalendarDate,
  TEAM_SQUAD_SCORING_LIMIT,
} from "../lib/asr-utils";
import {
  PlayerProfile,
  SetterProfile,
  TeamProfile,
  CourseData,
  PlayerPerformance,
  CourseRunEntry,
  GenderedPlayerMap,
  GenderedCourseBoards,
  TeamsAggregated,
  ASRDataContext,
} from "../types";
import { STAT_DEFINITIONS } from "../lib/stat-definitions";

const EMPTY_MET: Record<string, PlayerProfile> = {};
const EMPTY_CMET: Record<string, CourseData> = {};
const EMPTY_PRAW: Record<string, Record<string, PlayerPerformance[]>> = {};
const EMPTY_SETTER_MET: Record<string, SetterProfile> = {};
const EMPTY_HISTORY: Record<string, CourseRunEntry[]> = {};
const EMPTY_SETTERS: SetterProfile[] = [];
const EMPTY_PLAYER_LB: GenderedPlayerMap = { M: {}, F: {} };
const EMPTY_COURSE_LB: GenderedCourseBoards = { M: {}, F: {} };

const toSetterList = (val?: string | string[]): string[] => {
  return getNormalizedNameList(val);
};

export const usePlayerDetailsData = (
  player: PlayerProfile,
  activeMode: "open" | "all-time" | "2026",
  dataContext: ASRDataContext,
) => {
  const resolvedMode: "all-time" | "2026" = activeMode === "2026" ? "2026" : "all-time";
  const lbAT = dataContext.lbAT || EMPTY_PLAYER_LB;
  const atMet = dataContext.atMet || EMPTY_MET;
  const cMet = dataContext.cMet || EMPTY_CMET;
  const pRaw = dataContext.pRaw || EMPTY_PRAW;
  const setterMet = dataContext.setterMet || EMPTY_SETTER_MET;
  const lbAT_Courses = dataContext.lbAT_Courses || EMPTY_COURSE_LB;
  const courseRunsHistory = dataContext.courseRunsHistory || EMPTY_HISTORY;

  const pKey = player.pKey || normalizeName(player.name);
  const meta = atMet[pKey] || player;

  const { stats, allTimeStats } = useMemo(() => {
    const lbSeason26 = dataContext.lbSeason26;
    const lb = (resolvedMode === "2026" ? lbSeason26 : lbAT) || EMPTY_PLAYER_LB;
    const pData: Partial<PlayerProfile> = lb.M?.[pKey] || lb.F?.[pKey] || {};
    const atData: Partial<PlayerProfile> = lbAT?.M?.[pKey] || lbAT?.F?.[pKey] || {};

    const resolvedAllTimeFires =
      meta.allTimeFireCount ??
      atData.allTimeFireCount ??
      atData.fires ??
      meta.fires ??
      pData.allTimeFireCount ??
      0;

    return {
      stats: {
        rank: pData.rank || "UR",
        rating: pData.rating || 0,
        pts: pData.pts || 0,
        courses: pData.courses || 0,
        runs: pData.runs || 0,
        wins: pData.wins || 0,
        fires:
          resolvedMode === "2026"
            ? (pData.season26FireCount ??
              meta.season26FireCount ??
              pData.fires ??
              meta.fires ??
              0)
            : (pData.allTimeFireCount ??
              meta.allTimeFireCount ??
              pData.fires ??
              meta.fires ??
              0),
        allTimeFires: resolvedAllTimeFires,
      },
      allTimeStats: {
        rank: atData.rank || "UR",
        rating: atData.rating || 0,
        pts: atData.pts || 0,
        courses: atData.courses || 0,
        runs: atData.runs || 0,
        wins: atData.wins || 0,
        fires: resolvedAllTimeFires,
      },
    };
  }, [lbAT, dataContext.lbSeason26, resolvedMode, pKey, meta]);

  const runs = useMemo(() => {
    const sourceData = pRaw || EMPTY_PRAW;
    const raw = sourceData[resolvedMode]?.[pKey] || [];
    const isFemale = meta.gender === "F";
    return raw
      .map((r: PlayerPerformance) => {
        const courseMeta = cMet[(r.label || "").toUpperCase()];
        const runTime = Number(r.time ?? r.num ?? 0);
        const rawPts = Number(r.pts ?? r.points ?? 0);
        let resolvedPts = Number.isFinite(rawPts) && rawPts > 0 ? rawPts : 0;
        if (resolvedPts <= 0 && Number.isFinite(runTime) && runTime > 0 && courseMeta) {
          const courseRec = isFemale
            ? Number(courseMeta.allTimeFRecord ?? courseMeta.fRecord ?? 0)
            : Number(courseMeta.allTimeMRecord ?? courseMeta.mRecord ?? 0);
          if (Number.isFinite(courseRec) && courseRec > 0) {
            resolvedPts = (courseRec / runTime) * 100;
          }
        }
        return {
          ...r,
          time: Number.isFinite(runTime) && runTime > 0 ? runTime : r.time,
          pts: resolvedPts,
          points: resolvedPts,
          courseMeta,
        };
      })
      .sort((a, b) => {
        const aPts = Number(a.pts ?? a.points ?? 0);
        const bPts = Number(b.pts ?? b.points ?? 0);
        if (Math.abs(bPts - aPts) > 1e-6) {
          return bPts - aPts;
        }
        const aDate = parseCalendarDate(a.date)?.getTime() || 0;
        const bDate = parseCalendarDate(b.date)?.getTime() || 0;
        if (aDate !== bDate) {
          if (!aDate) return 1;
          if (!bDate) return -1;
          return bDate - aDate;
        }
        const aTime = Number(a.num ?? a.time ?? Infinity);
        const bTime = Number(b.num ?? b.time ?? Infinity);
        return aTime - bTime;
      });
  }, [pRaw, pKey, resolvedMode, cMet, meta.gender]);

  const allRuns = useMemo(() => {
    const sourceData = pRaw || {};
    return sourceData["all-time"]?.[pKey] || [];
  }, [pRaw, pKey]);

  const setterInfo = setterMet?.[pKey];

  const coursesSet = useMemo(() => {
    return Object.entries(cMet)
      .filter(([_k, c]: [string, CourseData]) => {
        const leads = toSetterList(c.leadSetters);
        const assists = toSetterList(c.assistantsetters);
        return leads.includes(pKey) || assists.includes(pKey);
      })
      .map(([name, c]: [string, CourseData]) => {
        const isLead = toSetterList(c.leadSetters).includes(pKey);
        const normName = String(name).toUpperCase();
        const courseRuns =
          c.totalAllTimeRuns ??
          courseRunsHistory[normName]?.length ??
          (Object.keys(lbAT_Courses.M?.[name] || {}).filter(
            (k) => !isPlaceholderPlayer(k),
          ).length +
            Object.keys(lbAT_Courses.F?.[name] || {}).filter(
              (k) => !isPlaceholderPlayer(k),
            ).length);
        return {
          ...c,
          name,
          role: isLead ? "LEAD" : "ASSIST",
          runs: courseRuns,
          impact: courseRuns,
        };
      })
      .sort((a, b) => b.runs - a.runs);
  }, [cMet, pKey, lbAT_Courses, courseRunsHistory]);

  const rankListSets = useMemo(() => {
    return coursesSet.map((s) => ({
      ...s,
      date: s.dateSet,
      athleteSlug: s.name,
      pKey: s.name,
    }));
  }, [coursesSet]);

  const mappedSetsChartData = useMemo(() => {
    return coursesSet.map((s) => ({ ...s, date: s.dateSet }));
  }, [coursesSet]);

  const calculatedAvgLength = useMemo(() => {
    const lengths = coursesSet
      .map((c: { length?: string | number }) => cleanNumeric(c.length))
      .filter((len): len is number => len !== null && len > 0);
    if (!lengths.length) return 0;
    return (
      lengths.reduce((sum: number, l: number) => sum + l, 0) / lengths.length
    );
  }, [coursesSet]);

  const vitals = useMemo(() => {
    const parsedWingspan = meta.vitals?.wingspan
      ? parseFloat(String(meta.vitals.wingspan))
      : Number.NaN;
    const parsedHeight = meta.vitals?.height
      ? parseFloat(String(meta.vitals.height))
      : Number.NaN;
    const computedApe =
      Number.isFinite(parsedWingspan) && Number.isFinite(parsedHeight)
        ? (parsedWingspan - parsedHeight).toFixed(2)
        : "-";

    return {
      height: meta.height || meta.vitals?.height || "-",
      weight: meta.weight || meta.vitals?.weight || "-",
      wingspan: meta.wingspan || meta.vitals?.wingspan || "-",
      apeIndex: meta.apeIndex || computedApe,
      shoe: meta.shoe || "-",
      shoeSize: meta.shoeSize || "-",
    };
  }, [meta]);

  const rankListRuns = useMemo(() => {
    return runs.map((r) => ({
      ...r,
      pKey: String(r.pKey || r.label || ""),
      _sortDate: parseCalendarDate(r.date)?.getTime() || 0,
      _sortName: String(r.pKey || r.label || "").toUpperCase(),
      _sortTime: Number(r.num ?? r.time ?? Infinity),
      _sortPts: Number(r.pts ?? r.points ?? 0),
    }));
  }, [runs]);

  return {
    meta,
    pKey,
    stats,
    allTimeStats,
    runs,
    allRuns,
    setterInfo,
    coursesSet,
    rankListSets,
    mappedSetsChartData,
    calculatedAvgLength,
    vitals,
    rankListRuns,
  };
};

export const useTeamDetailsData = (
  team: TeamProfile,
  mode: "open" | "all-time" | "2026",
  dataContext: ASRDataContext,
  computeVault = true,
) => {
  const atMet = dataContext?.atMet || EMPTY_MET;
  const settersWithImpact = dataContext?.settersWithImpact || EMPTY_SETTERS;
  const pRaw = dataContext?.pRaw || EMPTY_PRAW;
  const lbAT = dataContext?.lbAT || EMPTY_PLAYER_LB;
  const teamsAggregated = dataContext?.teamsAggregated;

  const contextStr: "allTime" | "season26" = mode === "2026" ? "season26" : "allTime";
  const targetUpper = (team?.name || "").toUpperCase();
  const targetNorm = normalizeName(team?.name || "");

  const matchesTeamName = useCallback(
    (candidate?: string) => {
      if (!candidate) return false;
      return (
        candidate.toUpperCase() === targetUpper ||
        (targetNorm !== "" && normalizeName(candidate) === targetNorm)
      );
    },
    [targetUpper, targetNorm],
  );

  const { matchedInContext, matchedCategory, allTimeTeamMatch, tMeta } = useMemo(() => {
    const categoryOrder: (keyof TeamsAggregated)[] =
      team?.category === "teams"
        ? ["teams", "gyms"]
        : team?.category === "gyms"
          ? ["gyms", "teams"]
          : ["teams", "gyms"];

    let foundInContext: TeamProfile | undefined;
    let foundCategory: keyof TeamsAggregated | undefined;
    for (const cat of categoryOrder) {
      const list = teamsAggregated?.[cat]?.[contextStr] || [];
      const idx = list.findIndex((t) => matchesTeamName(t.name));
      if (idx !== -1) {
        foundInContext = {
          ...list[idx],
          currentRank: list[idx].currentRank ?? idx + 1,
          category: cat,
        };
        foundCategory = cat;
        break;
      }
    }

    let allTimeMatch: TeamProfile | undefined;
    for (const cat of categoryOrder) {
      const list = teamsAggregated?.[cat]?.allTime || [];
      const found = list.find((t) => matchesTeamName(t.name));
      if (found) {
        allTimeMatch = found;
        if (!foundCategory) foundCategory = cat;
        break;
      }
    }

    let allTimeMetaFallback: TeamProfile | undefined;
    if (!foundInContext && allTimeMatch) {
      allTimeMetaFallback = {
        ...allTimeMatch,
        players: undefined as unknown as TeamProfile["players"],
        category: foundCategory,
      };
    }

    const resolvedMeta: TeamProfile =
      foundInContext ||
      (allTimeMetaFallback
        ? {
            ...team,
            ...allTimeMetaFallback,
            players: undefined as unknown as TeamProfile["players"],
          }
        : team);

    return {
      matchedInContext: foundInContext,
      matchedCategory: foundCategory,
      allTimeTeamMatch: allTimeMatch,
      tMeta: resolvedMeta,
    };
  }, [team, teamsAggregated, contextStr, matchesTeamName]);

  const players = useMemo<(PlayerProfile & { contribution?: number })[]>(() => {
    if (matchedInContext?.players) {
      return [...matchedInContext.players].sort(
        (a, b) => (b.contribution || 0) - (a.contribution || 0),
      );
    }
    const allTimeData =
      dataContext.data && dataContext.data.length > 0
        ? dataContext.data
        : Object.values(atMet);
    const season26Data = dataContext.season26Data;
    const source = mode === "2026" ? (season26Data || []) : allTimeData;
    return source
      .filter((p: PlayerProfile) => {
        if (!targetUpper && !targetNorm) return false;
        const gymMatch =
          matchedCategory !== "teams" && Boolean(p.homeGym && matchesTeamName(p.homeGym));
        const teamsMatch =
          matchedCategory !== "gyms" &&
          Boolean(
            p.teams &&
              p.teams.some(
                (t: { name?: string } | string) =>
                  matchesTeamName(typeof t === "string" ? t : t?.name || ""),
              ),
          );
        return gymMatch || teamsMatch;
      })
      .map((p: PlayerProfile) => ({ ...p, contribution: p.pts || 0 }))
      .sort((a, b) => (b.contribution || 0) - (a.contribution || 0));
  }, [dataContext.data, atMet, dataContext.season26Data, mode, targetUpper, targetNorm, matchedInContext, matchedCategory, matchesTeamName]);

  const setters = useMemo(() => {
    return settersWithImpact
      .filter((s: SetterProfile) => {
        if (!targetUpper && !targetNorm) return false;
        const gymMatch =
          matchedCategory !== "teams" && Boolean(s.homeGym && matchesTeamName(s.homeGym));
        const teamsMatch =
          matchedCategory !== "gyms" &&
          Boolean(
            s.teams &&
              s.teams.some(
                (t: { name?: string } | string) =>
                  matchesTeamName(typeof t === "string" ? t : t?.name || ""),
              ),
          );
        return gymMatch || teamsMatch;
      })
      .sort((a: SetterProfile, b: SetterProfile) => (b.impact || 0) - (a.impact || 0));
  }, [settersWithImpact, targetUpper, targetNorm, matchedCategory, matchesTeamName]);

  const playerStats = useMemo(() => {
    const totalRosterPts = players.reduce(
      (sum: number, p: PlayerProfile & { contribution?: number }) =>
        sum + (p.contribution || 0),
      0,
    );
    const topFivePts = players
      .slice(0, TEAM_SQUAD_SCORING_LIMIT)
      .reduce(
        (sum: number, p: PlayerProfile & { contribution?: number }) =>
          sum + (p.contribution || 0),
        0,
      );
    return {
      points: topFivePts,
      totalRosterPts,
      isQualified: isQualifiedTeam(players.length),
      runs: players.reduce(
        (sum: number, p: PlayerProfile & { totalAllTimeRuns?: number }) =>
          sum + (p.runs || p.totalAllTimeRuns || 0),
        0,
      ),
    };
  }, [players]);

  const setterStats = useMemo(
    () => ({
      impact: setters.reduce((sum: number, s: SetterProfile) => sum + (s.impact || 0), 0),
      sets: setters.reduce((sum: number, s: SetterProfile) => sum + (s.sets || 0), 0),
    }),
    [setters],
  );

  const playerTuples = useMemo(() => {
    return players.map((p: PlayerProfile & { contribution?: number }) => [
      p.pKey || normalizeName(p.name),
      p.contribution,
    ]);
  }, [players]);

  const setterTuples = useMemo(() => {
    return setters.map((s: SetterProfile) => [s.pKey || normalizeName(s.name), s.impact]);
  }, [setters]);

  const allTimePlayers = useMemo<(PlayerProfile & { contribution?: number })[]>(() => {
    if (mode === "all-time") return players;
    if (allTimeTeamMatch?.players) {
      return [...allTimeTeamMatch.players].sort(
        (a, b) => (b.contribution || 0) - (a.contribution || 0),
      );
    }
    const allTimePool =
      dataContext.data && dataContext.data.length > 0
        ? dataContext.data
        : Object.values(atMet);
    return allTimePool
      .filter((p: PlayerProfile) => {
        if (!targetUpper && !targetNorm) return false;
        const gymMatch =
          matchedCategory !== "teams" &&
          Boolean(p.homeGym && matchesTeamName(p.homeGym));
        const teamsMatch =
          matchedCategory !== "gyms" &&
          Boolean(
            p.teams &&
              p.teams.some((t: { name?: string } | string) =>
                matchesTeamName(typeof t === "string" ? t : t?.name || ""),
              ),
          );
        return gymMatch || teamsMatch;
      })
      .map((p: PlayerProfile) => ({ ...p, contribution: p.pts || 0 }));
  }, [
    mode,
    players,
    allTimeTeamMatch,
    dataContext.data,
    atMet,
    targetUpper,
    targetNorm,
    matchedCategory,
    matchesTeamName,
  ]);

  const allTimePlayerStats = useMemo(() => {
    const sorted = [...allTimePlayers].sort(
      (a, b) => (b.contribution ?? b.pts ?? 0) - (a.contribution ?? a.pts ?? 0),
    );
    const totalRosterPts = sorted.reduce(
      (sum: number, p: PlayerProfile & { contribution?: number }) =>
        sum + (p.contribution ?? p.pts ?? 0),
      0,
    );
    const topFivePts = sorted
      .slice(0, TEAM_SQUAD_SCORING_LIMIT)
      .reduce(
        (sum: number, p: PlayerProfile & { contribution?: number }) =>
          sum + (p.contribution ?? p.pts ?? 0),
        0,
      );
    return {
      count: sorted.length,
      points: topFivePts,
      totalRosterPts,
      isQualified: isQualifiedTeam(sorted.length),
      runs: sorted.reduce(
        (sum: number, p: PlayerProfile & { totalAllTimeRuns?: number }) =>
          sum + (p.runs || p.totalAllTimeRuns || 0),
        0,
      ),
    };
  }, [allTimePlayers]);

  const vaultItems = useMemo(() => {
    if (!computeVault) {
      return {
        podium: { gold: 0, silver: 0, bronze: 0 },
        tokens: [
          {
            id: "t4",
            title: "🔥",
            count: 0,
            icon: "🔥",
            date: "Fire Streaks",
            hintTitle: STAT_DEFINITIONS.fires.title,
            hint: STAT_DEFINITIONS.fires.description,
          },
          {
            id: "t5",
            title: "🪙",
            count: "0.00",
            icon: "🪙",
            date: "Total Earned",
            hintTitle: STAT_DEFINITIONS.coins.title,
            hint: STAT_DEFINITIONS.coins.description,
          },
        ],
      };
    }

    let golds = 0,
      silvers = 0,
      bronzes = 0,
      fires = 0,
      coins = 0;
    const uniqueMembers = new Map<
      string,
      Pick<Partial<PlayerProfile>, "allTimeFireCount" | "fires" | "contributionScore">
    >();

    allTimePlayers.forEach((p: PlayerProfile) => {
      const pKey = p.pKey || normalizeName(p.name);
      const prev = uniqueMembers.get(pKey);
      uniqueMembers.set(pKey, {
        allTimeFireCount: p.allTimeFireCount ?? prev?.allTimeFireCount,
        fires: p.fires ?? prev?.fires,
        contributionScore: p.contributionScore ?? prev?.contributionScore,
      });
    });

    setters.forEach((s: SetterProfile) => {
      const pKey = s.pKey || normalizeName(s.name);
      const prev = uniqueMembers.get(pKey);
      uniqueMembers.set(pKey, {
        allTimeFireCount: prev?.allTimeFireCount,
        fires: prev?.fires,
        contributionScore: prev?.contributionScore,
      });
    });

    const sourceData = pRaw || EMPTY_PRAW;
    const allTimePerfsMap = sourceData["all-time"] || {};
    const lbM = lbAT?.M || {};
    const lbF = lbAT?.F || {};

    uniqueMembers.forEach((member, pKey) => {
      const allRuns = allTimePerfsMap[pKey] || [];
      for (let i = 0; i < allRuns.length; i++) {
        const r = allRuns[i].rank;
        if (r === 1) golds++;
        else if (r === 2) silvers++;
        else if (r === 3) bronzes++;
      }

      const vaultAtData: Partial<PlayerProfile> = lbM[pKey] || lbF[pKey] || {};
      const meta = atMet?.[pKey] || member;

      const pFires =
        meta.allTimeFireCount ??
        vaultAtData.allTimeFireCount ??
        vaultAtData.fires ??
        meta.fires ??
        member.fires ??
        0;

      fires += Number(pFires) || 0;
      coins += Number(meta.contributionScore || 0);
    });

    return {
      podium: { gold: golds, silver: silvers, bronze: bronzes },
      tokens: [
        {
          id: "t4",
          title: "🔥",
          count: fires,
          icon: "🔥",
          date: "Fire Streaks",
          hintTitle: STAT_DEFINITIONS.fires.title,
          hint: STAT_DEFINITIONS.fires.description,
        },
        {
          id: "t5",
          title: "🪙",
          count: coins.toFixed(2),
          icon: "🪙",
          date: "Total Earned",
          hintTitle: STAT_DEFINITIONS.coins.title,
          hint: STAT_DEFINITIONS.coins.description,
        },
      ],
    };
  }, [
    computeVault,
    allTimePlayers,
    setters,
    pRaw,
    lbAT,
    atMet,
  ]);

  return {
    tMeta,
    players,
    setters,
    playerStats,
    allTimePlayerStats,
    setterStats,
    playerTuples,
    setterTuples,
    vaultItems,
  };
};
