import React from "react";
import { useDataStore } from "../../store/useDataStore";
import { useSettersDerived } from "../../hooks/useDerivedData";
import { useLeaderboards } from "../../hooks/useAppCalculations";
import { DetailsSkeleton } from "../common/Skeletons";
import { ASREmptyState } from "../common/ASREmptyState";
import { fetchCourseDetail, fetchPlayerDetail } from "../../hooks/useASRData";
import type { CourseData, PlayerProfile, TeamProfile } from "../../types";

const PlayerDetails = React.lazy(() =>
  import("./PlayerDetails").then((m) => ({ default: m.PlayerDetails })),
);
const CourseDetails = React.lazy(() =>
  import("./CourseDetails").then((m) => ({ default: m.CourseDetails })),
);
const TeamDetails = React.lazy(() =>
  import("./TeamDetails").then((m) => ({ default: m.TeamDetails })),
);
const RegionDetails = React.lazy(() =>
  import("./RegionDetails").then((m) => ({ default: m.RegionDetails })),
);

interface InspectorBodyProps {
  type: string;
  data?: Record<string, unknown>;
  item?: Record<string, unknown>;
  options?: Record<string, unknown>;
  onEntityClick: (type: string, data: Record<string, unknown>) => void;
  theme: "light" | "dark";
  initialMode?: "all-time" | "2026";
  isNotFound?: boolean;
  requestedId?: string;
}

export const InspectorBody = React.memo(
  ({
    type,
    data,
    item,
    options,
    onEntityClick,
    theme,
    initialMode,
    isNotFound,
    requestedId,
  }: InspectorBodyProps) => {
    const dataCore = useDataStore((s) => s.data);
    const atPerfs = useDataStore((s) => s.atPerfs);
    const opPerfs = useDataStore((s) => s.opPerfs);
    const atMet = useDataStore((s) => s.atMet);
    const openData = useDataStore((s) => s.openData);
    const cMet = useDataStore((s) => s.cMet);
    const atRawBest = useDataStore((s) => s.atRawBest);
    const opRawBest = useDataStore((s) => s.opRawBest);
    const lbAT = useDataStore((s) => s.lbAT);
    const lbOpen = useDataStore((s) => s.lbOpen);
    const teamsAggregated = useDataStore((s) => s.teamsAggregated);
    const courseRunsHistory = useDataStore((s) => s.courseRunsHistory);
    const masterCourseList = useDataStore((s) => s.masterCourseList);

    const courseRecords_M_AT = useDataStore((s) => s.courseRecords_M_AT);
    const courseRecords_F_AT = useDataStore((s) => s.courseRecords_F_AT);
    const courseRecords_M_OP = useDataStore((s) => s.courseRecords_M_OP);
    const courseRecords_F_OP = useDataStore((s) => s.courseRecords_F_OP);
    const courseRecords_M_2026 = useDataStore((s) => s.courseRecords_M_2026);
    const courseRecords_F_2026 = useDataStore((s) => s.courseRecords_F_2026);

    const { settersWithImpact, setterMet } = useSettersDerived();
    const { pRaw, playerLB_AT, playerLB_OP, playerLB_2026 } = useLeaderboards();
    const season26Data = useDataStore((s) => s.season26Data);
    const season26Perfs = useDataStore((s) => s.season26Perfs);

    const dataContext = React.useMemo(() => ({
      data: dataCore,
      atPerfs: atPerfs,
      opPerfs: opPerfs,
      season26Perfs: season26Perfs,
      atMet: atMet,
      openData: openData,
      cMet: cMet,
      lbAT: playerLB_AT,
      lbOP: playerLB_OP,
      lbSeason26: playerLB_2026,
      season26Data: season26Data,
      setterMet: setterMet,
      pRaw: pRaw,
      settersWithImpact: settersWithImpact,
      atRawBest: atRawBest,
      opRawBest: opRawBest,
      lbAT_Courses: lbAT,
      lbOP_Courses: lbOpen,
      teamsAggregated: teamsAggregated,
      courseRunsHistory: courseRunsHistory,
      masterCourseList: masterCourseList,
      courseRecords_M_AT: courseRecords_M_AT,
      courseRecords_F_AT: courseRecords_F_AT,
      courseRecords_M_OP: courseRecords_M_OP,
      courseRecords_F_OP: courseRecords_F_OP,
      courseRecords_M_2026: courseRecords_M_2026,
      courseRecords_F_2026: courseRecords_F_2026,
    }), [
      dataCore, atPerfs, opPerfs, season26Perfs, atMet, openData, cMet, 
      playerLB_AT, playerLB_OP, playerLB_2026, season26Data, setterMet, pRaw, 
      settersWithImpact, atRawBest, opRawBest, lbAT, 
      lbOpen, teamsAggregated, courseRunsHistory, masterCourseList,
      courseRecords_M_AT, courseRecords_F_AT, courseRecords_M_OP, courseRecords_F_OP, courseRecords_M_2026, courseRecords_F_2026
    ]);

    const finalData = data || item;
    const finalMode = (initialMode || options?.initialMode) as "all-time" | "2026" | undefined;
    const snapshotKind = useDataStore((s) => s.snapshotKind);

    React.useEffect(() => {
      if (isNotFound || snapshotKind !== "directory" || !finalData) return;
      if (type === "player" || type === "setter") {
        const key = String(finalData.pKey || finalData.name || "");
        if (key) fetchPlayerDetail(key);
      } else if (type === "course") {
        const key = String(finalData.name || "");
        if (key) fetchCourseDetail(key);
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
            message={requestedId ? `No match for "${requestedId}".` : "This entry does not exist in the dataset."}
            className="w-full max-w-sm"
          />
        </div>
      );
    }

    let content: React.ReactNode;
    switch (type) {
      case "player":
        content = (
          <PlayerDetails
            player={(finalData || {}) as unknown as PlayerProfile}
            dataContext={dataContext}
            onEntityClick={onEntityClick}
            theme={theme}
            initialTab="runs"
          />
        );
        break;
      case "setter":
        content = (
          <PlayerDetails
            player={(finalData || {}) as unknown as PlayerProfile}
            dataContext={dataContext}
            onEntityClick={onEntityClick}
            theme={theme}
            initialTab="sets"
          />
        );
        break;
      case "course":
        content = (
          <CourseDetails
            course={(finalData || {}) as unknown as CourseData}
            dataContext={dataContext}
            onEntityClick={onEntityClick}
            theme={theme}
          />
        );
        break;
      case "team":
      case "gym":
        content = (
          <TeamDetails
            team={(finalData || {}) as unknown as TeamProfile}
            dataContext={dataContext}
            onEntityClick={onEntityClick}
            theme={theme}
            initialMode={finalMode}
          />
        );
        break;
      case "region":
        content = (
          <RegionDetails
            region={(finalData || {}) as { name: string }}
            dataContext={dataContext}
            onEntityClick={onEntityClick}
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
      <React.Suspense fallback={<DetailsSkeleton />}>
        {content}
      </React.Suspense>
    );
  },
);
