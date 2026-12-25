import React from "react";
import { useDataStore } from "../../store/useDataStore";
import { useSettersDerived } from "../../hooks/useDerivedData";
import { fetchPlayerDetail, fetchCourseDetail } from "../../hooks/useASRData";
import { ASREmptyState } from "../common/ASREmptyState";
import { DetailsSkeleton } from "../common/Skeletons";
import { CourseData, PlayerProfile, TeamProfile } from "../../types";
import { lazyWithRetry } from "../../lib/lazy-with-retry";

const PlayerDetails = lazyWithRetry(() =>
  import("./PlayerDetails").then((m) => ({ default: m.PlayerDetails })),
);
const CourseDetails = lazyWithRetry(() =>
  import("./CourseDetails").then((m) => ({ default: m.CourseDetails })),
);
const TeamDetails = lazyWithRetry(() =>
  import("./TeamDetails").then((m) => ({ default: m.TeamDetails })),
);
const RegionDetails = lazyWithRetry(() =>
  import("./RegionDetails").then((m) => ({ default: m.RegionDetails })),
);

export interface InspectorBodyProps {
  data?: Record<string, unknown>;
  item?: Record<string, unknown>;
  type?: string;
  options?: Record<string, unknown>;
  onEntityClick: (type: string, data: Record<string, unknown>) => void;
  theme: "light" | "dark";
  initialMode?: "all-time" | "2026";
  isNotFound?: boolean;
  requestedId?: string;
}

const PlayerInspectorContainer = React.memo(
  ({
    player,
    onEntityClick,
    theme,
    initialTab,
  }: {
    player: PlayerProfile;
    onEntityClick: (type: string, data: Record<string, unknown>) => void;
    theme: "light" | "dark";
    initialTab: "runs" | "sets";
  }) => {
    const atMet = useDataStore((s) => s.atMet);
    const cMet = useDataStore((s) => s.cMet);
    const lbAT = useDataStore((s) => s.lbAT);
    const lbSeason26_Courses = useDataStore((s) => s.lbSeason26);
    const atPerfs = useDataStore((s) => s.atPerfs);
    const season26Perfs = useDataStore((s) => s.season26Perfs);
    const playerLB_AT = useDataStore((s) => s.playerLB_AT);
    const playerLB_2026 = useDataStore((s) => s.playerLB_2026);
    const { setterMet } = useSettersDerived();
    const pRaw = React.useMemo(
      () => ({
        "all-time": atPerfs,
        "2026": season26Perfs,
      }),
      [atPerfs, season26Perfs],
    );

    const dataContext = React.useMemo(
      () => ({
        atMet,
        cMet,
        lbAT: playerLB_AT,
        lbSeason26: playerLB_2026,
        playerLB_AT,
        playerLB_2026,
        pRaw,
        setterMet,
        lbAT_Courses: lbAT,
        lbSeason26_Courses,
      }),
      [
        atMet,
        cMet,
        playerLB_AT,
        playerLB_2026,
        pRaw,
        setterMet,
        lbAT,
        lbSeason26_Courses,
      ],
    );

    return (
      <PlayerDetails
        player={player as PlayerProfile & Record<string, unknown>}
        dataContext={dataContext}
        onEntityClick={onEntityClick}
        theme={theme}
        initialTab={initialTab}
      />
    );
  },
);

const CourseInspectorContainer = React.memo(
  ({
    course,
    onEntityClick,
    theme,
  }: {
    course: CourseData;
    onEntityClick: (type: string, data: Record<string, unknown>) => void;
    theme: "light" | "dark";
  }) => {
    const cName = course.name;
    const dataCore = useDataStore((s) => s.data);
    const atMet = useDataStore((s) => s.atMet);
    const cMet = useDataStore((s) => s.cMet);
    const atPerfs = useDataStore((s) => s.atPerfs);
    const season26Perfs = useDataStore((s) => s.season26Perfs);
    const lbAT = useDataStore((s) => s.lbAT);
    const lbSeason26_Courses = useDataStore((s) => s.lbSeason26);
    const playerLB_2026 = useDataStore((s) => s.playerLB_2026);
    const courseRecordsM_AT_ForCourse = useDataStore(
      (s) => s.courseRecords_M_AT?.[cName],
    );
    const courseRecordsF_AT_ForCourse = useDataStore(
      (s) => s.courseRecords_F_AT?.[cName],
    );
    const courseRecordsM_2026_ForCourse = useDataStore(
      (s) => s.courseRecords_M_2026?.[cName],
    );
    const courseRecordsF_2026_ForCourse = useDataStore(
      (s) => s.courseRecords_F_2026?.[cName],
    );
    const courseRunsHistoryForCourse = useDataStore(
      (s) => s.courseRunsHistory?.[cName],
    );
    const { setterMet } = useSettersDerived();

    const dataContext = React.useMemo(
      () => ({
        data: dataCore,
        atMet,
        cMet,
        atPerfs,
        season26Perfs,
        lbAT_Courses: lbAT,
        lbSeason26_Courses,
        lbSeason26: playerLB_2026,
        playerLB_2026,
        setterMet,
        courseRecords_M_AT: courseRecordsM_AT_ForCourse
          ? { [cName]: courseRecordsM_AT_ForCourse }
          : {},
        courseRecords_F_AT: courseRecordsF_AT_ForCourse
          ? { [cName]: courseRecordsF_AT_ForCourse }
          : {},
        courseRecords_M_2026: courseRecordsM_2026_ForCourse
          ? { [cName]: courseRecordsM_2026_ForCourse }
          : {},
        courseRecords_F_2026: courseRecordsF_2026_ForCourse
          ? { [cName]: courseRecordsF_2026_ForCourse }
          : {},
        courseRunsHistory: courseRunsHistoryForCourse
          ? { [cName]: courseRunsHistoryForCourse }
          : {},
      }),
      [
        cName,
        dataCore,
        atMet,
        cMet,
        atPerfs,
        season26Perfs,
        lbAT,
        lbSeason26_Courses,
        playerLB_2026,
        setterMet,
        courseRecordsM_AT_ForCourse,
        courseRecordsF_AT_ForCourse,
        courseRecordsM_2026_ForCourse,
        courseRecordsF_2026_ForCourse,
        courseRunsHistoryForCourse,
      ],
    );

    return (
      <CourseDetails
        course={course}
        dataContext={dataContext}
        onEntityClick={onEntityClick}
        theme={theme}
      />
    );
  },
);

const TeamInspectorContainer = React.memo(
  ({
    team,
    onEntityClick,
    theme,
    initialMode,
  }: {
    team: TeamProfile;
    onEntityClick: (type: string, data: Record<string, unknown>) => void;
    theme: "light" | "dark";
    initialMode?: "all-time" | "2026";
  }) => {
    const dataCore = useDataStore((s) => s.data);
    const season26Data = useDataStore((s) => s.season26Data);
    const atMet = useDataStore((s) => s.atMet);
    const cMet = useDataStore((s) => s.cMet);
    const teamsAggregated = useDataStore((s) => s.teamsAggregated);
    const { settersWithImpact, setterMet } = useSettersDerived();
    const atPerfs = useDataStore((s) => s.atPerfs);
    const season26Perfs = useDataStore((s) => s.season26Perfs);
    const playerLB_AT = useDataStore((s) => s.playerLB_AT);
    const playerLB_2026 = useDataStore((s) => s.playerLB_2026);
    const pRaw = React.useMemo(
      () => ({
        "all-time": atPerfs,
        "2026": season26Perfs,
      }),
      [atPerfs, season26Perfs],
    );

    const dataContext = React.useMemo(
      () => ({
        data: dataCore,
        season26Data,
        atMet,
        cMet,
        teamsAggregated,
        settersWithImpact,
        setterMet,
        pRaw,
        lbAT: playerLB_AT,
        lbSeason26: playerLB_2026,
        playerLB_2026,
      }),
      [
        dataCore,
        season26Data,
        atMet,
        cMet,
        teamsAggregated,
        settersWithImpact,
        setterMet,
        pRaw,
        playerLB_AT,
        playerLB_2026,
      ],
    );

    return (
      <TeamDetails
        team={team as TeamProfile & Record<string, unknown>}
        dataContext={dataContext}
        onEntityClick={onEntityClick}
        theme={theme}
        initialMode={initialMode}
      />
    );
  },
);

const RegionInspectorContainer = React.memo(
  ({
    region,
    onEntityClick,
    theme,
  }: {
    region: { name: string; flag?: string; type?: string };
    onEntityClick: (
      type: string,
      data: Record<string, unknown> | string | { name?: string; pKey?: string },
    ) => void;
    theme: "light" | "dark";
  }) => {
    const dataCore = useDataStore((s) => s.data);
    const atMet = useDataStore((s) => s.atMet);
    const cMet = useDataStore((s) => s.cMet);
    const masterCourseList = useDataStore((s) => s.masterCourseList);

    const dataContext = React.useMemo(
      () => ({
        data: dataCore,
        atMet,
        cMet,
        masterCourseList,
      }),
      [dataCore, atMet, cMet, masterCourseList],
    );

    return (
      <RegionDetails
        region={region}
        dataContext={dataContext}
        onEntityClick={onEntityClick}
        theme={theme}
      />
    );
  },
);

export const InspectorBody = React.memo(
  ({
    data,
    item,
    type,
    options,
    onEntityClick,
    theme,
    initialMode,
    isNotFound,
    requestedId,
  }: InspectorBodyProps) => {
    const finalData = data || item;
    const finalMode = (initialMode || options?.initialMode) as
      | "all-time"
      | "2026"
      | undefined;
    const snapshotKind = useDataStore((s) => s.snapshotKind);

    React.useEffect(() => {
      if (isNotFound || snapshotKind !== "directory" || !finalData) return;
      if (type === "player" || type === "setter") {
        const key = String(finalData.pKey || finalData.name || "");
        if (key) void fetchPlayerDetail(key);
      } else if (type === "course") {
        const key = String(finalData.name || "");
        if (key) void fetchCourseDetail(key);
      }
    }, [type, finalData, isNotFound, snapshotKind]);

    if (isNotFound) {
      const entityTitle =
        type === "player"
          ? "Player Not Found"
          : type === "course"
            ? "Course Not Found"
            : type === "setter"
              ? "Setter Not Found"
              : type === "gym"
                ? "Gym Not Found"
                : type === "team"
                  ? "Team Not Found"
                  : type === "region"
                    ? "Region Not Found"
                    : "Record Not Found";
      return (
        <div className="flex flex-col items-center justify-center p-6 sm:p-10 min-h-[55vh]">
          <ASREmptyState
            theme={theme}
            title={entityTitle}
            message={
              requestedId
                ? `No match for "${requestedId}".`
                : "This entry does not exist in the dataset."
            }
            className="w-full max-w-sm"
          />
        </div>
      );
    }

    let content: React.ReactNode;
    switch (type) {
      case "player":
        content = (
          <PlayerInspectorContainer
            player={(finalData || {}) as unknown as PlayerProfile}
            onEntityClick={onEntityClick}
            theme={theme}
            initialTab="runs"
          />
        );
        break;
      case "setter":
        content = (
          <PlayerInspectorContainer
            player={(finalData || {}) as unknown as PlayerProfile}
            onEntityClick={onEntityClick}
            theme={theme}
            initialTab="sets"
          />
        );
        break;
      case "course":
        content = (
          <CourseInspectorContainer
            course={(finalData || {}) as unknown as CourseData}
            onEntityClick={onEntityClick}
            theme={theme}
          />
        );
        break;
      case "team":
      case "gym":
        content = (
          <TeamInspectorContainer
            team={(finalData || {}) as unknown as TeamProfile}
            onEntityClick={onEntityClick}
            theme={theme}
            initialMode={finalMode}
          />
        );
        break;
      case "region":
        content = (
          <RegionInspectorContainer
            region={(finalData || {}) as { name: string }}
            onEntityClick={
              onEntityClick as (
                type: string,
                data:
                  | Record<string, unknown>
                  | string
                  | { name?: string; pKey?: string },
              ) => void
            }
            theme={theme}
          />
        );
        break;
      default:
        content = (
          <div className="p-6 sm:p-10 flex flex-col items-center justify-center min-h-[50vh]">
            <ASREmptyState
              theme={theme}
              title="No Data Found"
              message="No profile data available for this selection."
              className="w-full max-w-sm"
            />
          </div>
        );
        break;
    }

    return (
      <React.Suspense fallback={<DetailsSkeleton />}>{content}</React.Suspense>
    );
  },
);
