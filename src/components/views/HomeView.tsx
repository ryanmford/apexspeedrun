import React, { useMemo, useContext, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useDataStore } from "../../store/useDataStore";
import { useAppStore } from "../../store/useAppStore";
import { useAppNavigation } from "../../hooks/useDerivedData";
import { useOnlineStatus } from "../../hooks/useOnlineStatus";
import { ThemeContext } from "../../theme-context";
import {
  getCombinedFlags,
  isPlaceholderPlayer,
  isSafeHttpUrl,
  parseCalendarDate,
} from "../../lib/asr-utils";
import type { CourseData, PlayerProfile } from "../../types";
import { FEATURED_DATE_OVERRIDES } from "./home/featuredOverrides";
import { ASRLiveTicker } from "../common/ASRLiveTicker";
import { HomeHero } from "./home/HomeHero";
import { HomePinnedCard } from "./home/HomePinnedCard";
import { HomePinPromptCard } from "./home/HomePinPromptCard";
import {
  OfTheDaySection,
  type DailyRecordFeature,
  type FeaturedPlayerOfDay,
} from "./home/OfTheDaySection";
import { HomeKpiGrid } from "./home/HomeKpiGrid";
import {
  RecentActivitySection,
  type RecentSetItem,
} from "./home/RecentActivitySection";
import { CompactPromoFooter } from "../common/ASRPrimitives";

const seededRandomIndex = (str: string, max: number): number => {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (Math.imul(31, hash) + str.charCodeAt(i)) | 0;
  }
  const x = Math.sin(hash) * 10000;
  return Math.floor((x - Math.floor(x)) * max);
};

export const HomeView = React.memo(() => {
  const navigate = useNavigate();
  const theme = useContext(ThemeContext) as "light" | "dark";
  const masterCourseList = useDataStore((s) => s.masterCourseList);
  const playerList_M_AT = useDataStore((s) => s.playerList_M_AT);
  const playerList_F_AT = useDataStore((s) => s.playerList_F_AT);
  const playerList_M_2026 = useDataStore((s) => s.playerList_M_2026);
  const playerList_F_2026 = useDataStore((s) => s.playerList_F_2026);
  const kpiStats = useDataStore((s) => s.kpiStats);
  const recentFeed = useDataStore((s) => s.recentFeed);
  const isLoading = useDataStore((s) => s.isLoading);
  const setShowOnboarding = useAppStore((s) => s.setShowOnboarding);
  const setPlayingVideoUrl = useAppStore((s) => s.setPlayingVideoUrl);
  const homeVisibleRuns = useAppStore((s) => s.homeVisibleRuns);
  const setHomeVisibleRuns = useAppStore((s) => s.setHomeVisibleRuns);
  const homeVisibleSets = useAppStore((s) => s.homeVisibleSets);
  const setHomeVisibleSets = useAppStore((s) => s.setHomeVisibleSets);
  const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);
  const { navigateToEntity } = useAppNavigation();

  const courseList_AT = useDataStore((s) => s.courseList_AT);
  const teamList_gyms_AT = useDataStore((s) => s.teamList_gyms_AT);
  const teamList_teams_AT = useDataStore((s) => s.teamList_teams_AT);
  const atPerfs = useDataStore((s) => s.atPerfs);
  const atMet = useDataStore((s) => s.atMet);
  const dnMap = useDataStore((s) => s.dnMap);
  const courseRunsHistory = useDataStore((s) => s.courseRunsHistory);
  const weeklyRunActivity = useDataStore((s) => s.weeklyRunActivity);
  const snapshotKind = useDataStore((s) => s.snapshotKind);
  const hasError = useDataStore((s) => s.hasError);
  const isOnline = useOnlineStatus();
  const isHydratingDetails =
    snapshotKind === "directory" && isOnline && !hasError;

  const allRunsWithDates = useMemo(() => {
    if (Array.isArray(weeklyRunActivity) && weeklyRunActivity.length > 0) {
      return weeklyRunActivity;
    }
    if (
      snapshotKind === "full" &&
      courseRunsHistory &&
      Object.keys(courseRunsHistory).length > 0
    ) {
      return Object.values(courseRunsHistory).flatMap((runs) =>
        runs
          .filter((r): r is typeof r & { date: string } => Boolean(r.date))
          .map((r) => ({ date: r.date })),
      );
    }
    return [];
  }, [weeklyRunActivity, snapshotKind, courseRunsHistory]);

  const allSetsWithDates = useMemo(() => {
    if (!masterCourseList) return [];
    return masterCourseList
      .filter((c): c is CourseData & { dateSet: string } => Boolean(c.dateSet))
      .map((c) => ({ date: c.dateSet }));
  }, [masterCourseList]);

  const recentSets = useMemo<RecentSetItem[]>(() => {
    if (!masterCourseList || !masterCourseList.length) return [];

    return masterCourseList
      .reduce<RecentSetItem[]>((acc, c) => {
        if (c.dateSet) {
          const parsedDate = parseCalendarDate(c.dateSet);
          const timestamp = parsedDate ? parsedDate.getTime() : NaN;
          if (!isNaN(timestamp)) {
            acc.push({ ...c, timestamp });
          }
        }
        return acc;
      }, [])
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 100);
  }, [masterCourseList]);

  const { topPlayer, topCourse, dailyRecord } = useMemo(() => {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Denver",
      year: "numeric",
      month: "numeric",
      day: "numeric",
    });
    const seedStr = formatter.format(new Date());
    const override = FEATURED_DATE_OVERRIDES[seedStr];

    const combinedP = [
      ...(playerList_M_AT || []),
      ...(playerList_F_AT || []),
      ...(playerList_M_2026 || []),
      ...(playerList_F_2026 || []),
    ].filter((p) => p && !p.isDivider && (p.isQualified || p.currentRank !== "UR"));

    const uniquePlayersMap = new Map<string, PlayerProfile>();
    combinedP.forEach((p) => {
      if (p.pKey && !uniquePlayersMap.has(p.pKey)) {
        uniquePlayersMap.set(p.pKey, p);
      }
    });
    const uniquePlayers = Array.from(uniquePlayersMap.values());

    const sortedCourses = [...(courseList_AT || [])].sort(
      (a, b) =>
        (b.totalAllTimeRuns || b.totalRuns || 0) -
        (a.totalAllTimeRuns || a.totalRuns || 0),
    );

    interface IndexedVideoRun {
      run: [string, number, string];
      course: CourseData;
      gender: "M" | "F";
      rank: number;
      pts: number;
    }

    const allValidRuns: IndexedVideoRun[] = [];
    const bestVideoRunByPlayerKey = new Map<string, IndexedVideoRun>();

    const recordCandidateVideoRun = (entry: IndexedVideoRun) => {
      allValidRuns.push(entry);
      const pKey = entry.run[0];
      const prev = bestVideoRunByPlayerKey.get(pKey);
      if (!prev) {
        bestVideoRunByPlayerKey.set(pKey, entry);
        return;
      }
      const ptsDiff = entry.pts - prev.pts;
      if (ptsDiff > 1e-6) {
        bestVideoRunByPlayerKey.set(pKey, entry);
        return;
      }
      if (Math.abs(ptsDiff) <= 1e-6) {
        if (entry.rank < prev.rank) {
          bestVideoRunByPlayerKey.set(pKey, entry);
          return;
        }
        if (entry.rank === prev.rank) {
          const entryVol =
            entry.course.totalAllTimeRuns || entry.course.totalRuns || 0;
          const prevVol =
            prev.course.totalAllTimeRuns || prev.course.totalRuns || 0;
          if (
            entryVol > prevVol ||
            (entryVol === prevVol && entry.run[1] < prev.run[1])
          ) {
            bestVideoRunByPlayerKey.set(pKey, entry);
          }
        }
      }
    };

    sortedCourses.forEach((c) => {
      const mRuns = [...(c.allTimeAthletesM || [])]
        .filter((r) => r && Number(r[1]) > 0)
        .sort((a, b) => Number(a[1]) - Number(b[1]));
      const crM = Number(c.allTimeMRecord || c.mRecord || mRuns[0]?.[1] || 0);
      mRuns.forEach((run, idx) => {
        const videoUrl = typeof run?.[2] === "string" ? run[2].trim() : "";
        if (run && isSafeHttpUrl(videoUrl) && uniquePlayersMap.has(run[0])) {
          const timeSec = Number(run[1]);
          const pts =
            crM > 0 && timeSec > 0 ? Math.min(100, (crM / timeSec) * 100) : 0;
          recordCandidateVideoRun({
            run: [run[0], timeSec, videoUrl],
            course: c,
            gender: "M",
            rank: idx + 1,
            pts,
          });
        }
      });

      const fRuns = [...(c.allTimeAthletesF || [])]
        .filter((r) => r && Number(r[1]) > 0)
        .sort((a, b) => Number(a[1]) - Number(b[1]));
      const crF = Number(c.allTimeFRecord || c.fRecord || fRuns[0]?.[1] || 0);
      fRuns.forEach((run, idx) => {
        const videoUrl = typeof run?.[2] === "string" ? run[2].trim() : "";
        if (run && isSafeHttpUrl(videoUrl) && uniquePlayersMap.has(run[0])) {
          const timeSec = Number(run[1]);
          const pts =
            crF > 0 && timeSec > 0 ? Math.min(100, (crF / timeSec) * 100) : 0;
          recordCandidateVideoRun({
            run: [run[0], timeSec, videoUrl],
            course: c,
            gender: "F",
            rank: idx + 1,
            pts,
          });
        }
      });
    });

    // Exclude any athlete without at least one verified video run from Player of the Day
    const playersWithVideo = uniquePlayers.filter((p) =>
      Boolean(p.pKey && bestVideoRunByPlayerKey.has(p.pKey)),
    );

    let pOfDay: FeaturedPlayerOfDay | null = null;
    if (playersWithVideo.length > 0) {
      const forcedPlayer = override?.playerNameIncludes
        ? playersWithVideo.find((p) =>
            p.name?.toLowerCase().includes(override.playerNameIncludes!),
          )
        : undefined;
      const chosenPlayer =
        forcedPlayer ||
        playersWithVideo[
          seededRandomIndex(seedStr + "feature_player", playersWithVideo.length)
        ];
      const bestPlayerRun = bestVideoRunByPlayerKey.get(chosenPlayer.pKey!)!;

      const atList =
        chosenPlayer.gender === "F" ? playerList_F_AT : playerList_M_AT;
      const s26List =
        chosenPlayer.gender === "F" ? playerList_F_2026 : playerList_M_2026;
      const atPlayer = atList?.find(
        (p) => !p.isDivider && p.pKey === chosenPlayer.pKey,
      );
      const s26Player = s26List?.find(
        (p) => !p.isDivider && p.pKey === chosenPlayer.pKey,
      );
      const resolvedRank =
        typeof atPlayer?.currentRank === "number"
          ? atPlayer.currentRank
          : typeof s26Player?.currentRank === "number"
            ? s26Player.currentRank
            : typeof chosenPlayer.currentRank === "number"
              ? chosenPlayer.currentRank
              : 1;
      const bestCourseFlags = getCombinedFlags(bestPlayerRun.course).trim();
      pOfDay = {
        ...chosenPlayer,
        _gRank: resolvedRank,
        bestVideoUrl: bestPlayerRun.run[2],
        bestVideoCourseName: bestCourseFlags
          ? `${bestCourseFlags} ${bestPlayerRun.course.name}`
          : bestPlayerRun.course.name,
        bestVideoRawCourseName: bestPlayerRun.course.name,
        bestVideoCourse: bestPlayerRun.course,
        bestVideoTime: bestPlayerRun.run[1].toFixed(2),
        bestVideoLq: bestPlayerRun.pts.toFixed(2),
        bestVideoRank: bestPlayerRun.rank,
      };
    }

    let cOfDay: CourseData | null = null;
    const validCoursesForDay = sortedCourses.filter((c) => {
      const atM = c.allTimeAthletesM || [];
      const atF = c.allTimeAthletesF || [];
      const hasRealM = atM.some((run) => {
        if (!run || !run[0]) return false;
        const name = (dnMap && dnMap[run[0]]) || run[0];
        return !isPlaceholderPlayer(name);
      });
      const hasRealF = atF.some((run) => {
        if (!run || !run[0]) return false;
        const name = (dnMap && dnMap[run[0]]) || run[0];
        return !isPlaceholderPlayer(name);
      });
      return hasRealM && hasRealF;
    });

    if (validCoursesForDay.length > 0) {
      const forcedCourse = override?.courseNameIncludes
        ? sortedCourses.find((c) => {
            const lower = (c.name || "").toLowerCase();
            return override.courseNameIncludes!.every((token) =>
              lower.includes(token),
            );
          })
        : undefined;
      cOfDay =
        forcedCourse ||
        validCoursesForDay[
          seededRandomIndex(seedStr + "feature_course", validCoursesForDay.length)
        ];
    }

    let rOfDay: DailyRecordFeature | null = null;
    if (allValidRuns.length > 0) {
      const forcedRun =
        override?.runCourseIncludes && override?.runPlayerIncludes
          ? allValidRuns.find((item) => {
              const playerName =
                uniquePlayersMap.get(item.run[0])?.name || item.run[0];
              return (
                item.course.name
                  .toLowerCase()
                  .includes(override.runCourseIncludes!) &&
                playerName.toLowerCase().includes(override.runPlayerIncludes!)
              );
            })
          : undefined;

      // Curate Run of the Day to Course Records, podium runs, or >= 92.00 LQ showcase runs
      const premierPool = allValidRuns.filter(
        (item) => item.rank <= 3 || item.pts >= 92,
      );
      const selectionPool = premierPool.length > 0 ? premierPool : allValidRuns;

      const selected =
        forcedRun ||
        selectionPool[
          seededRandomIndex(seedStr + "feature_record", selectionPool.length)
        ];

      const bestRun = selected.run;
      const targetCourse = selected.course;
      const pObj = uniquePlayersMap.get(bestRun[0]);
      const pFlagStr = pObj ? getCombinedFlags(pObj).trim() : "";
      const athleteName = pObj ? pObj.name : bestRun[0];
      const cFlagStr = getCombinedFlags(targetCourse).trim();

      rOfDay = {
        athleteName: pFlagStr ? `${pFlagStr} ${athleteName}` : athleteName,
        athlete: pObj,
        time: bestRun[1].toFixed(2),
        pts: selected.pts.toFixed(2),
        rank: selected.rank,
        isCR: selected.rank === 1,
        videoUrl: bestRun[2],
        courseName: cFlagStr
          ? `${cFlagStr} ${targetCourse.name}`
          : targetCourse.name,
        course: targetCourse,
      };
    }

    return { topPlayer: pOfDay, topCourse: cOfDay, dailyRecord: rOfDay };
  }, [
    playerList_M_AT,
    playerList_F_AT,
    playerList_M_2026,
    playerList_F_2026,
    courseList_AT,
    dnMap,
  ]);

  const {
    totalGyms,
    totalTeams,
    totalMedals,
    playerCountries,
    teamCountries,
    totalFires,
    totalCoins,
  } = useMemo(() => {
    const tGyms = teamList_gyms_AT?.length || 0;
    const tTeams = teamList_teams_AT?.length || 0;
    let tMedals = 0;
    if (atPerfs && snapshotKind !== "directory") {
      Object.values(atPerfs).forEach((runs) => {
        if (Array.isArray(runs)) {
          runs.forEach((r) => {
            if (r.rank >= 1 && r.rank <= 3) tMedals++;
          });
        }
      });
    }

    const flagRegex = /[\uD83C][\uDDE6-\uDDFF][\uD83C][\uDDE6-\uDDFF]/g;

    const pFlags = new Set<string>();
    [...(playerList_M_AT || []), ...(playerList_F_AT || [])].forEach((p) => {
      if (p.isDivider || !p.region) return;
      const matches = String(p.region).match(flagRegex);
      if (matches) matches.forEach((m) => pFlags.add(m));
    });

    const tFlags = new Set<string>();
    [...(teamList_teams_AT || []), ...(teamList_gyms_AT || [])].forEach((t) => {
      if (t.flag) {
        const matches = String(t.flag).match(flagRegex);
        if (matches) matches.forEach((m) => tFlags.add(m));
      }
    });

    let tFires = 0;
    if (atPerfs && snapshotKind !== "directory") {
      Object.values(atPerfs).forEach((runs) => {
        if (Array.isArray(runs)) {
          runs.forEach((r) => {
            tFires += r.fireCount || 0;
          });
        }
      });
    }

    let tCoins = 0;
    if (atMet) {
      Object.values(atMet).forEach((p) => {
        tCoins += p.contributionScore || 0;
      });
    }

    return {
      totalGyms: tGyms,
      totalTeams: tTeams,
      totalMedals: tMedals,
      playerCountries: pFlags.size,
      teamCountries: tFlags.size,
      totalFires: tFires,
      totalCoins: tCoins,
    };
  }, [
    teamList_gyms_AT,
    teamList_teams_AT,
    playerList_M_AT,
    playerList_F_AT,
    atPerfs,
    atMet,
    snapshotKind,
  ]);

  const handleGetStarted = useCallback(
    () => setShowOnboarding(true),
    [setShowOnboarding],
  );
  const handleNavigatePlayers = useCallback(
    () => navigate("/rankings"),
    [navigate],
  );
  const handleNavigateCourses = useCallback(
    () => navigate("/courses"),
    [navigate],
  );
  const handleNavigateTeams = useCallback(() => {
    navigate("/rankings?mode=teams");
  }, [navigate]);
  const handleNavigateHof = useCallback(
    () => navigate("/rankings?mode=hof"),
    [navigate],
  );
  const handleNavigateRegions = useCallback(
    () => navigate("/rankings?mode=hof#hof-medals"),
    [navigate],
  );
  const handleShowMoreSets = useCallback(
    () =>
      setHomeVisibleSets(
        Math.min(homeVisibleSets + 10, 100, recentSets.length),
      ),
    [setHomeVisibleSets, homeVisibleSets, recentSets.length],
  );
  const handleShowMoreRuns = useCallback(
    () =>
      setHomeVisibleRuns(
        Math.min(homeVisibleRuns + 10, 100, recentFeed.length),
      ),
    [setHomeVisibleRuns, homeVisibleRuns, recentFeed.length],
  );

  return (
    <div className="flex-1 flex flex-col w-full pt-0 pb-24">
      {/* Full-bleed Hero + Broadcast Lower-Third Live Ticker Seam */}
      <div className="flex flex-col w-full">
        <HomeHero
          theme={theme}
          onGetStarted={handleGetStarted}
        />
        <ASRLiveTicker
          theme={theme}
          onEntityClick={navigateToEntity}
        />
      </div>

      <div className="w-full max-w-4xl mx-auto px-3 sm:px-6 pt-3 sm:pt-5 flex flex-col gap-3 sm:gap-5">
        {pinnedPlayerKey ? (
          <HomePinnedCard theme={theme} />
        ) : (
          <HomePinPromptCard theme={theme} />
        )}

        <OfTheDaySection
          theme={theme}
          topPlayer={topPlayer}
          topCourse={topCourse}
          dailyRecord={dailyRecord}
          onPlayVideo={setPlayingVideoUrl}
          onNavigateEntity={navigateToEntity}
        />

        <HomeKpiGrid
          isLoading={isLoading}
          isHydratingDetails={isHydratingDetails}
          kpi={kpiStats}
          totalGyms={totalGyms}
          totalTeams={totalTeams}
          totalMedals={totalMedals}
          playerCountries={playerCountries}
          teamCountries={teamCountries}
          totalFires={totalFires}
          totalCoins={totalCoins}
          onNavigatePlayers={handleNavigatePlayers}
          onNavigateCourses={handleNavigateCourses}
          onNavigateTeams={handleNavigateTeams}
          onNavigateHof={handleNavigateHof}
          onNavigateRegions={handleNavigateRegions}
        />

        <RecentActivitySection
          isLoading={isLoading}
          theme={theme}
          allSetsWithDates={allSetsWithDates}
          allRunsWithDates={allRunsWithDates}
          recentSets={recentSets}
          recentFeed={recentFeed}
          homeVisibleSets={homeVisibleSets}
          homeVisibleRuns={homeVisibleRuns}
          onShowMoreSets={handleShowMoreSets}
          onShowMoreRuns={handleShowMoreRuns}
          onPlayVideo={setPlayingVideoUrl}
          onNavigateEntity={navigateToEntity}
        />

        <CompactPromoFooter scope="page" entityKey="page:home" theme={theme} />
      </div>
    </div>
  );
});
