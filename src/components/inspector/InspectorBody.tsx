import React from "react";
import { useDataStore } from "../../store/useDataStore";
import { useSettersDerived } from "../../hooks/useDerivedData";
import { useLeaderboards } from "../../hooks/useAppCalculations";
import { DetailsSkeleton } from "../common/Skeletons";
import { cn } from "../../lib/asr-utils";
import { fetchCourseDetail, fetchPlayerDetail } from "../../hooks/useASRData";
import { SearchX, AlertCircle } from "lucide-react";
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

    const dataContext = React.useMemo(() => ({
      data: dataCore,
      atPerfs: atPerfs,
      opPerfs: opPerfs,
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
      dataCore, atPerfs, opPerfs, atMet, openData, cMet, 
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
      return (
        <div className="flex flex-col items-center justify-center p-6 sm:p-10 text-center min-h-[60vh]">
          <div
            className={cn(
              "p-8 sm:p-12 w-full max-w-sm rounded-[2rem] border border-dashed flex flex-col items-center justify-center text-center gap-4 transition-colors",
              "theme-panel",
            )}
          >
            <div className={cn("w-16 h-16 rounded-full flex items-center justify-center mb-2", "bg-black/5 dark:bg-white/5")}>
              <SearchX size={28} className={"theme-text-faint"} />
            </div>
            
            <h2 className={cn("text-lg sm:text-xl font-black uppercase tracking-widest", "theme-text-base")}>
              {type === "player"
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
                          : "Entity Not Found"}
            </h2>
            <p
              className={cn(
                "text-[10px] font-bold uppercase tracking-widest opacity-50 px-2 line-clamp-2",
                "theme-text-muted",
              )}
            >
              ID: {requestedId}
            </p>
          </div>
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
      case "info":
        content = (
          <div className="p-10 text-center flex flex-col gap-4 items-center justify-center min-h-[50vh]">
            <h2 className="text-2xl font-black uppercase tracking-widest">
              {String(finalData?.name || "INFORMATION")}
            </h2>
            <p
              className={cn(
                "max-w-md mx-auto text-sm opacity-60",
                "theme-text-base",
              )}
            >
              Detailed information will be available soon.
            </p>
          </div>
        );
        break;
      default:
        content = (
          <div className="p-10 flex flex-col items-center justify-center min-h-[50vh]">
            <div
              className={cn(
                "p-8 sm:p-12 w-full max-w-sm rounded-[2rem] border border-dashed flex flex-col items-center justify-center text-center gap-4 transition-colors",
                "theme-panel",
              )}
            >
              <div className={cn("w-16 h-16 rounded-full flex items-center justify-center mb-2", "bg-black/5 dark:bg-white/5")}>
                <AlertCircle size={28} className={"theme-text-faint"} />
              </div>
              <h2 className={cn("text-lg sm:text-xl font-black uppercase tracking-widest", "theme-text-base")}>
                NO DATA FOUND
              </h2>
            </div>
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
