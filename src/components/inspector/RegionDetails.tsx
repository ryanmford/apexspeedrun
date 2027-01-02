import React, { useMemo, useState, useEffect, startTransition } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Map as MapIcon } from "lucide-react";
import {
  cn,
  normalizeDivisionParam,
  normalizeName,
  fixCountryEntity,
  getCombinedFlags,
  isPlaceholderPlayer,
  matchesRegionTarget,
  scrollToTopSmooth,
} from "../../lib/asr-utils";
import { promoteToFullSnapshot } from "../../hooks/useASRData";
import {
  ProfileHeader,
  CompactKpiStrip,
  CompactPromoFooter,
  InspectorTabContainer,
  InspectorSegmentedControl,
  DivisionSegmentedControl,
  InspectorSortMenu,
} from "./InspectorComponents";
import { ASRRankList } from "../list/ASRRankList";
import { ModalScrollContext } from "../common/ASRBaseModal";
import { ASREmptyState } from "../common/ASREmptyState";
import { useDataStore } from "../../store/useDataStore";
import { STAT_DEFINITIONS } from "../../lib/stat-definitions";
import { ASRDataContext, CourseData, PlayerProfile } from "../../types";

interface RegionDetailsProps {
  region: {
    name: string;
    flag?: string;
    type?: string;
    city?: string;
    stateProv?: string;
    country?: string;
  };
  dataContext: ASRDataContext;
  onEntityClick: (
    type: string,
    data: Record<string, unknown> | string | { name?: string; pKey?: string },
  ) => void;
  theme: "light" | "dark";
}

export const RegionDetails = React.memo(
  ({ region, dataContext, onEntityClick, theme }: RegionDetailsProps) => {
    const { atMet = {}, data: contextData } = dataContext || {};
    const isDark = theme === "dark";

    const storeData = useDataStore((s) => s.data);
    const storeCourseRunsHistory = useDataStore((s) => s.courseRunsHistory);
    const snapshotKind = useDataStore((s) => s.snapshotKind);
    const playerList_M_AT = useDataStore((s) => s.playerList_M_AT);
    const playerList_F_AT = useDataStore((s) => s.playerList_F_AT);

    useEffect(() => {
      if (snapshotKind === "directory") {
        void promoteToFullSnapshot();
      }
    }, [snapshotKind]);

    const allTimeRankedPKeys = useMemo(() => {
      const pKeys = new Set<string>();
      [...(playerList_M_AT || []), ...(playerList_F_AT || [])].forEach(
        (p: PlayerProfile) => {
          if (p.currentRank !== "UR" && !p.isDivider) {
            pKeys.add(p.pKey || normalizeName(p.name));
          }
        },
      );
      return pKeys;
    }, [playerList_M_AT, playerList_F_AT]);

    const [searchParams, setSearchParams] = useSearchParams();
    const location = useLocation();
    const navigate = useNavigate();
    const urlTab = searchParams.get("tab");
    const urlDiv = searchParams.get("div");
    const urlSort = searchParams.get("sort");
    const urlDir = searchParams.get("dir");

    const initialTabSafe =
      urlTab === "players" || urlTab === "courses" ? urlTab : "players";
    const initialDivSafe: "ALL" | "M" | "F" =
      urlDiv === "M" || urlDiv === "F" ? urlDiv : "ALL";
    const initialPlayerSortSafe: "lq" | "runs" | "name" =
      initialTabSafe === "players" &&
      (urlSort === "lq" || urlSort === "runs" || urlSort === "name")
        ? urlSort
        : "lq";
    const initialCourseSortSafe: "runs" | "name" =
      initialTabSafe === "courses" && (urlSort === "runs" || urlSort === "name")
        ? urlSort
        : "runs";
    const initialPlayerDirSafe: "asc" | "desc" =
      initialTabSafe === "players" && (urlDir === "asc" || urlDir === "desc")
        ? urlDir
        : initialPlayerSortSafe === "name"
          ? "asc"
          : "desc";
    const initialCourseDirSafe: "asc" | "desc" =
      initialTabSafe === "courses" && (urlDir === "asc" || urlDir === "desc")
        ? urlDir
        : initialCourseSortSafe === "name"
          ? "asc"
          : "desc";

    const [uiTab, setUiTab] = useState(initialTabSafe);
    const [contentTab, setContentTab] = useState(initialTabSafe);
    const [playerDiv, setPlayerDiv] = useState<"ALL" | "M" | "F">(initialDivSafe);
    const [playerSort, setPlayerSort] = useState<"lq" | "runs" | "name">(
      initialPlayerSortSafe,
    );
    const [playerSortDir, setPlayerSortDir] = useState<"asc" | "desc">(
      initialPlayerDirSafe,
    );
    const [courseSort, setCourseSort] = useState<"runs" | "name">(
      initialCourseSortSafe,
    );
    const [courseSortDir, setCourseSortDir] = useState<"asc" | "desc">(
      initialCourseDirSafe,
    );

    useEffect(() => {
      const nextTab =
        urlTab === "players" || urlTab === "courses" ? urlTab : "players";
      setUiTab((prev) => (prev === nextTab ? prev : nextTab));
      startTransition(() => {
        setContentTab((prev) => (prev === nextTab ? prev : nextTab));
      });

      const nextDiv: "ALL" | "M" | "F" =
        urlDiv === "M" || urlDiv === "F" ? urlDiv : "ALL";
      setPlayerDiv((prev) => (prev === nextDiv ? prev : nextDiv));

      if (nextTab === "players") {
        const nextPSort: "lq" | "runs" | "name" =
          urlSort === "lq" || urlSort === "runs" || urlSort === "name"
            ? urlSort
            : "lq";
        const nextPDir: "asc" | "desc" =
          urlDir === "asc" || urlDir === "desc"
            ? urlDir
            : nextPSort === "name"
              ? "asc"
              : "desc";
        setPlayerSort((prev) => (prev === nextPSort ? prev : nextPSort));
        setPlayerSortDir((prev) => (prev === nextPDir ? prev : nextPDir));
      } else {
        const nextCSort: "runs" | "name" =
          urlSort === "runs" || urlSort === "name" ? urlSort : "runs";
        const nextCDir: "asc" | "desc" =
          urlDir === "asc" || urlDir === "desc"
            ? urlDir
            : nextCSort === "name"
              ? "asc"
              : "desc";
        setCourseSort((prev) => (prev === nextCSort ? prev : nextCSort));
        setCourseSortDir((prev) => (prev === nextCDir ? prev : nextCDir));
      }
    }, [urlTab, urlDiv, urlSort, urlDir]);

    const syncUrlParams = React.useCallback(
      (patch: {
        tab?: string;
        div?: "ALL" | "M" | "F";
        sort?: string;
        dir?: "asc" | "desc";
      }) => {
        setSearchParams(
          (prev) => {
            const params = new URLSearchParams(prev);
            const effTab = patch.tab ?? uiTab;
            if (effTab === "players") params.delete("tab");
            else params.set("tab", effTab);

            if (effTab === "players") {
              const effDiv = patch.div ?? playerDiv;
              if (effDiv === "ALL") params.delete("div");
              else params.set("div", effDiv);

              const effSort =
                patch.tab === "players" ? playerSort : (patch.sort ?? playerSort);
              const effDir =
                patch.tab === "players"
                  ? playerSortDir
                  : (patch.dir ?? playerSortDir);
              if (effSort === "lq") params.delete("sort");
              else params.set("sort", effSort);
              const defaultDir = effSort === "name" ? "asc" : "desc";
              if (effDir === defaultDir) params.delete("dir");
              else params.set("dir", effDir);
            } else {
              params.delete("div");
              const effSort =
                patch.tab === "courses" ? courseSort : (patch.sort ?? courseSort);
              const effDir =
                patch.tab === "courses"
                  ? courseSortDir
                  : (patch.dir ?? courseSortDir);
              if (effSort === "runs") params.delete("sort");
              else params.set("sort", effSort);
              const defaultDir = effSort === "name" ? "asc" : "desc";
              if (effDir === defaultDir) params.delete("dir");
              else params.set("dir", effDir);
            }
            return params;
          },
          { replace: true, preventScrollReset: true, state: location.state },
        );
      },
      [
        setSearchParams,
        location.state,
        uiTab,
        playerDiv,
        playerSort,
        playerSortDir,
        courseSort,
        courseSortDir,
      ],
    );

    const scrollRef = React.useContext(ModalScrollContext);

    const scrollToTop = () => {
      if (scrollRef?.current && scrollRef.current.scrollTop > 150) {
        scrollToTopSmooth(scrollRef.current);
      }
    };

    const handleTabChange = (nextTab: string) => {
      setUiTab(nextTab);
      scrollToTop();
      startTransition(() => {
        setContentTab(nextTab);
        syncUrlParams({ tab: nextTab });
      });
    };

    const regionNameUpper = region.name
      .toUpperCase()
      .replace(/[\uD83C][\uDDE6-\uDDFF]|\p{Extended_Pictographic}/gu, "")
      .trim();
    const parts = regionNameUpper
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);

    const regionalCourses = useMemo(() => {
      const allCourses: CourseData[] = dataContext.masterCourseList || [];
      return allCourses
        .filter((c) => matchesRegionTarget(region, c))
        .map((c) => {
          const runs = c.totalAllTimeRuns || c.totalRuns || 0;
          return {
            ...c,
            runs,
            value: runs,
            pKey: normalizeName(c.name),
          };
        })
        .sort((a, b) => b.runs - a.runs)
        .map((c, idx) => ({ ...c, rank: idx + 1 }));
    }, [dataContext.masterCourseList, region]);

    const inferredCourseCountry = useMemo(() => {
      if (regionalCourses.length === 0) return "";
      const countries = new Set(
        regionalCourses
          .map((c) => (c.country || "").trim().toUpperCase())
          .filter((c) => Boolean(c) && c !== "UNKNOWN"),
      );
      return countries.size === 1 ? Array.from(countries)[0] : "";
    }, [regionalCourses]);

    const inferredCourseCity = useMemo(() => {
      if (regionalCourses.length === 0) return "";
      const cities = new Set(
        regionalCourses
          .map((c) => (c.city || "").trim().toUpperCase())
          .filter((c) => Boolean(c) && c !== "UNKNOWN"),
      );
      return cities.size === 1 ? Array.from(cities)[0] : "";
    }, [regionalCourses]);

    const singlePartIsKnownCountry =
      parts.length === 1 && fixCountryEntity(parts[0], "").flag !== "🏳️";

    const potentialCountry =
      (region.country || "").trim().toUpperCase() ||
      (parts.length > 1
        ? parts[parts.length - 1]
        : singlePartIsKnownCountry
          ? parts[0]
          : inferredCourseCountry);

    const potentialCity =
      (region.city || "").trim().toUpperCase() ||
      (parts.length > 1
        ? parts[0]
        : !singlePartIsKnownCountry && region.type !== "country"
          ? inferredCourseCity || parts[0] || ""
          : "");

    const computedFlagInfo = fixCountryEntity(
      potentialCountry,
      region.flag || regionalCourses[0]?.flag || "",
    );
    const finalFlag =
      computedFlagInfo.flag && computedFlagInfo.flag !== "🏳️"
        ? computedFlagInfo.flag
        : getCombinedFlags(region.name, region.flag, regionalCourses[0]?.flag);

    const sortedRegionalCourses = useMemo(() => {
      const list = [...regionalCourses];
      const dir = courseSortDir === "asc" ? 1 : -1;
      if (courseSort === "name") {
        list.sort((a, b) => (a.name || "").localeCompare(b.name || "") * dir);
      } else {
        list.sort((a, b) => (a.runs - b.runs) * dir);
      }
      return list;
    }, [regionalCourses, courseSort, courseSortDir]);

    const handleViewOnMap = () => {
      const params = new URLSearchParams();
      if (
        potentialCountry &&
        computedFlagInfo.name &&
        computedFlagInfo.name !== "UNKNOWN"
      ) {
        params.set("country", computedFlagInfo.name);
      } else if (potentialCountry && fixCountryEntity(potentialCountry, "").flag !== "🏳️") {
        params.set("country", potentialCountry);
      }
      if (potentialCity) {
        const matchedCityCourse = regionalCourses.find(
          (c) => c.city && c.city.toUpperCase().trim() === potentialCity,
        );
        if (matchedCityCourse?.city) {
          params.set("city", matchedCityCourse.city);
        } else {
          params.set("q", potentialCity);
        }
      }
      if (!params.toString() && region.name) {
        params.set("q", region.name);
      }
      if (
        normalizeDivisionParam(
          searchParams.get("eventType") || searchParams.get("mode"),
        ) === "2026"
      ) {
        params.set("eventType", "2026");
      }
      const qs = params.toString();
      navigate(qs ? `/courses?${qs}` : "/courses");
    };

    const totalRegionalRuns = useMemo(
      () => regionalCourses.reduce((sum, c) => sum + (c.runs || 0), 0),
      [regionalCourses],
    );

    const localRunsByPKey = useMemo(() => {
      const counts = new Map<string, number>();
      const historyMap =
        storeCourseRunsHistory && Object.keys(storeCourseRunsHistory).length > 0
          ? storeCourseRunsHistory
          : dataContext.courseRunsHistory || {};

      regionalCourses.forEach((c) => {
        const cKey = String(c.name || "").trim().toUpperCase();
        const entries = cKey ? historyMap[cKey] : undefined;
        if (Array.isArray(entries) && entries.length > 0) {
          entries.forEach((entry) => {
            const pKey = normalizeName(entry.pKey || entry.athlete || "");
            if (pKey) {
              counts.set(pKey, (counts.get(pKey) || 0) + 1);
            }
          });
          return;
        }

        // Lean directory-snapshot fallback before full courseRunsHistory hydrates
        const mMAll = c.allTimeAthletesM || c.athletesMAll;
        if (Array.isArray(mMAll)) {
          mMAll.forEach((a) => {
            if (a && a[0]) {
              const pKey = normalizeName(a[0]);
              if (pKey) counts.set(pKey, (counts.get(pKey) || 0) + 1);
            }
          });
        }
        const fFAll = c.allTimeAthletesF || c.athletesFAll;
        if (Array.isArray(fFAll)) {
          fFAll.forEach((a) => {
            if (a && a[0]) {
              const pKey = normalizeName(a[0]);
              if (pKey) counts.set(pKey, (counts.get(pKey) || 0) + 1);
            }
          });
        }
      });

      return counts;
    }, [regionalCourses, storeCourseRunsHistory, dataContext.courseRunsHistory]);

    const regionalPlayers = useMemo(() => {
      const competedPKeys = new Set<string>(localRunsByPKey.keys());

      regionalCourses.forEach((c) => {
        const mMAll = c.allTimeAthletesM || c.athletesMAll;
        if (Array.isArray(mMAll)) {
          mMAll.forEach((a) => {
            if (a && a[0]) {
              competedPKeys.add(normalizeName(a[0]));
            }
          });
        }

        const fFAll = c.allTimeAthletesF || c.athletesFAll;
        if (Array.isArray(fFAll)) {
          fFAll.forEach((a) => {
            if (a && a[0]) {
              competedPKeys.add(normalizeName(a[0]));
            }
          });
        }
      });

      const playersPool =
        contextData && contextData.length > 0
          ? contextData
          : storeData && storeData.length > 0
            ? storeData
            : Object.values(atMet);

      const hasLocalActivity =
        regionalCourses.length > 0 && competedPKeys.size > 0;
      const seen = new Set<string>();
      return playersPool
        .filter((p: PlayerProfile) => {
          if (!p || p.isDivider || !p.name || isPlaceholderPlayer(p.name)) {
            return false;
          }
          const pKey = p.pKey || normalizeName(p.name);
          if (!pKey || seen.has(pKey)) return false;
          const localRuns =
            localRunsByPKey.get(pKey) ?? (competedPKeys.has(pKey) ? 1 : 0);
          if (hasLocalActivity) {
            if (localRuns <= 0) return false;
          } else {
            const isFromRegion = matchesRegionTarget(region, p);
            if (!isFromRegion || (p.runs || 0) <= 0) return false;
          }
          seen.add(pKey);
          return true;
        })
        .sort((a, b) => {
          const aKey = a.pKey || normalizeName(a.name);
          const bKey = b.pKey || normalizeName(b.name);
          const aRanked = allTimeRankedPKeys.has(aKey) ? 1 : 0;
          const bRanked = allTimeRankedPKeys.has(bKey) ? 1 : 0;
          if (bRanked !== aRanked) return bRanked - aRanked;
          const ratingDiff = (b.rating || 0) - (a.rating || 0);
          if (ratingDiff !== 0) return ratingDiff;
          return (
            (localRunsByPKey.get(bKey) ?? 0) - (localRunsByPKey.get(aKey) ?? 0) ||
            (b.runs || 0) - (a.runs || 0)
          );
        });
    }, [
      contextData,
      storeData,
      atMet,
      region,
      regionalCourses,
      localRunsByPKey,
      allTimeRankedPKeys,
    ]);

    const rankedRegionalCount = useMemo(
      () =>
        regionalPlayers.filter((p) =>
          allTimeRankedPKeys.has(p.pKey || normalizeName(p.name)),
        ).length,
      [regionalPlayers, allTimeRankedPKeys],
    );

    const hasBothGenders = useMemo(() => {
      const hasM = regionalPlayers.some((p) => p.gender !== "F");
      const hasF = regionalPlayers.some((p) => p.gender === "F");
      return hasM && hasF;
    }, [regionalPlayers]);

    const regionalPlayerRows = useMemo(() => {
      // Establish canonical division-specific regional rank for qualified athletes; keep newcomers as "UR"
      let countM = 0;
      let rankM = 0;
      let lastRatingM: number | null = null;
      let countF = 0;
      let rankF = 0;
      let lastRatingF: number | null = null;

      const withDivisionRanks = regionalPlayers.map((p) => {
        const pKey = p.pKey || normalizeName(p.name);
        const isRanked = allTimeRankedPKeys.has(pKey);
        const rating = Number(p.rating || 0);
        let canonicalRank: number | "UR" = "UR";
        if (isRanked) {
          if (p.gender === "F") {
            countF += 1;
            if (lastRatingF === null || Math.abs(rating - lastRatingF) > 1e-6) {
              rankF = countF;
              lastRatingF = rating;
            }
            canonicalRank = rankF;
          } else {
            countM += 1;
            if (lastRatingM === null || Math.abs(rating - lastRatingM) > 1e-6) {
              rankM = countM;
              lastRatingM = rating;
            }
            canonicalRank = rankM;
          }
        }
        return {
          p,
          isRanked,
          canonicalRank,
        };
      });

      const filteredWithRank = withDivisionRanks.filter(({ p }) => {
        if (playerDiv === "M") return p.gender !== "F";
        if (playerDiv === "F") return p.gender === "F";
        return true;
      });

      const dir = playerSortDir === "asc" ? 1 : -1;
      const sorted = [...filteredWithRank].sort((a, b) => {
        if (playerSort === "runs") {
          const aKey = a.p.pKey || normalizeName(a.p.name);
          const bKey = b.p.pKey || normalizeName(b.p.name);
          const aLocalRuns = localRunsByPKey.get(aKey) ?? 0;
          const bLocalRuns = localRunsByPKey.get(bKey) ?? 0;
          const diff = (aLocalRuns - bLocalRuns) * dir;
          return diff !== 0 ? diff : (b.p.rating || 0) - (a.p.rating || 0);
        }
        if (playerSort === "name") {
          return (a.p.name || "").localeCompare(b.p.name || "") * dir;
        }
        if (a.isRanked !== b.isRanked) {
          return a.isRanked ? -1 : 1;
        }
        return ((a.p.rating || 0) - (b.p.rating || 0)) * dir;
      });

      const showDivSubtitle = playerDiv === "ALL" && hasBothGenders;
      const toRow = ({
        p,
        isRanked,
        canonicalRank,
      }: {
        p: PlayerProfile;
        isRanked: boolean;
        canonicalRank: number | "UR";
      }) => {
        const pKey = p.pKey || normalizeName(p.name);
        return {
          pKey,
          name: p.name,
          gender: p.gender,
          rank: canonicalRank,
          shouldFade: !isRanked,
          value:
            playerSort === "runs"
              ? localRunsByPKey.get(pKey) ?? 0
              : p.rating || 0,
          customSubtitle: showDivSubtitle
            ? p.gender === "F"
              ? "Women's Division"
              : "Men's Division"
            : undefined,
        };
      };

      if (playerSort === "lq") {
        const rankedRows = sorted.filter((r) => r.isRanked).map(toRow);
        const unrankedRows = sorted.filter((r) => !r.isRanked).map(toRow);
        if (rankedRows.length > 0 && unrankedRows.length > 0) {
          const allWomen =
            playerDiv === "F" ||
            (playerDiv === "ALL" &&
              !hasBothGenders &&
              (rankedRows[0]?.gender === "F" ||
                unrankedRows[0]?.gender === "F"));
          const allMen =
            playerDiv === "M" ||
            (playerDiv === "ALL" && !hasBothGenders && !allWomen);
          const dividerLabel = allWomen
            ? "RUN 4+ COURSES TO GET RANKED"
            : allMen
              ? "RUN 8+ COURSES TO GET RANKED"
              : "RUN 4+ (W) / 8+ (M) COURSES TO GET RANKED";
          return [
            ...rankedRows,
            {
              id: "region-unranked-divider",
              isDivider: true,
              label: dividerLabel,
            },
            ...unrankedRows,
          ];
        }
      }

      return sorted.map(toRow);
    }, [
      regionalPlayers,
      localRunsByPKey,
      allTimeRankedPKeys,
      playerDiv,
      playerSort,
      playerSortDir,
      hasBothGenders,
    ]);

    return (
      <div
        className={cn(
          "flex flex-col relative pb-16 transition-colors",
          isDark ? "bg-[#030303] text-zinc-100" : "bg-white text-zinc-900",
        )}
      >
        <ProfileHeader
          theme={theme}
          title={
            <span className="flex items-center gap-2">
              <span className="shrink-0 leading-none">{finalFlag}</span>
              <span>{region.name}</span>
            </span>
          }
          subtitle={
            regionalCourses.length > 0 ? (
              <div className="flex items-center justify-between gap-2 w-full">
                <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                  Regional Hub
                </span>
                <button
                  type="button"
                  onClick={handleViewOnMap}
                  className={cn(
                    "min-h-[44px] sm:min-h-[34px] px-2.5 rounded-lg border text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-orange-500 cursor-pointer",
                    isDark
                      ? "bg-orange-500/12 border-orange-500/30 text-orange-400 hover:bg-orange-500/20"
                      : "bg-orange-50 border-orange-500/25 text-orange-600 hover:bg-orange-100",
                  )}
                >
                  <MapIcon size={12} strokeWidth={2.5} />
                  <span>Map ({regionalCourses.length})</span>
                </button>
              </div>
            ) : undefined
          }
          extra={
            <CompactKpiStrip
              theme={theme}
              statContext="region"
              items={[
                {
                  label: "Players",
                  value: regionalPlayers.length,
                  hintTitle: "Regional Players",
                  hint:
                    rankedRegionalCount < regionalPlayers.length
                      ? `${rankedRegionalCount} ranked · ${regionalPlayers.length - rankedRegionalCount} unranked (UR). Players from or competing on courses in this region.`
                      : "Players from or competing on courses in this region.",
                  active: uiTab === "players",
                  onClick: () => handleTabChange("players"),
                },
                {
                  label: "Courses",
                  value: regionalCourses.length,
                  hintTitle: STAT_DEFINITIONS.regionCourses.title,
                  hint: STAT_DEFINITIONS.regionCourses.description,
                  active: uiTab === "courses",
                  onClick: () => handleTabChange("courses"),
                },
                {
                  label: "Runs",
                  value: totalRegionalRuns,
                  hintTitle: STAT_DEFINITIONS.regionRuns.title,
                  hint: STAT_DEFINITIONS.regionRuns.description,
                },
              ]}
            />
          }
        />

        {/* Single Sticky Tab Bar */}
        <div
          className={cn(
            "flex items-center justify-center border-b sticky -top-px z-30 transition-colors py-2 px-4",
            isDark
              ? "border-white/[0.08] bg-[#030303]"
              : "border-black/[0.08] bg-white",
          )}
        >
          <InspectorSegmentedControl
            options={[
              { label: "PLAYERS", value: "players" },
              { label: "COURSES", value: "courses" },
            ]}
            value={uiTab}
            onChange={handleTabChange}
            theme={theme}
            fullWidth
            roleVariant="tablist"
            ariaLabel="Region sections"
          />
        </div>

        <div
          className={cn(
            "flex flex-col flex-1 transition-colors",
            isDark ? "bg-[#030303]" : "bg-white",
          )}
        >
          {contentTab === "players" && (
            <InspectorTabContainer tight>
              {regionalPlayers.length > 0 && (
                <div
                  className={cn(
                    "flex items-center gap-2 flex-wrap",
                    hasBothGenders ? "justify-between" : "justify-end",
                  )}
                >
                  {hasBothGenders && (
                    <DivisionSegmentedControl
                      includeAll
                      ariaLabel="Division filter"
                      theme={theme}
                      value={playerDiv}
                      onChange={(next) => {
                        setPlayerDiv(next);
                        syncUrlParams({ div: next });
                      }}
                    />
                  )}
                  <InspectorSortMenu
                    theme={theme}
                    ariaLabel="Sort regional players"
                    value={playerSort}
                    direction={playerSortDir}
                    onSelect={(next) => {
                      const nextDir = next === "name" ? "asc" : "desc";
                      setPlayerSort(next);
                      setPlayerSortDir(nextDir);
                      syncUrlParams({ sort: next, dir: nextDir });
                    }}
                    onToggleDirection={() => {
                      const nextDir = playerSortDir === "desc" ? "asc" : "desc";
                      setPlayerSortDir(nextDir);
                      syncUrlParams({ dir: nextDir });
                    }}
                    options={[
                      { value: "lq", label: "LQ" },
                      { value: "runs", label: "Runs" },
                      { value: "name", label: "Name" },
                    ]}
                  />
                </div>
              )}

              {regionalPlayerRows.length > 0 ? (
                <ASRRankList
                  athletes={regionalPlayerRows}
                  valueLabel={playerSort === "runs" ? "RUNS" : "LQ"}
                  dataContext={dataContext}
                  onEntityClick={onEntityClick}
                  entityType="player"
                  hideSubtitle={true}
                  rowVariant="hairline"
                  showVideoIcon={false}
                />
              ) : (
                <ASREmptyState
                  theme={theme}
                  title="No ranked players"
                  message="No all-time ranked players match this filter yet."
                />
              )}

            </InspectorTabContainer>
          )}

          {contentTab === "courses" && (
            <InspectorTabContainer tight>
              {regionalCourses.length > 1 && (
                <div className="flex items-center justify-end gap-2">
                  <InspectorSortMenu
                    theme={theme}
                    ariaLabel="Sort regional courses"
                    value={courseSort}
                    direction={courseSortDir}
                    onSelect={(next) => {
                      const nextDir = next === "name" ? "asc" : "desc";
                      setCourseSort(next);
                      setCourseSortDir(nextDir);
                      syncUrlParams({ sort: next, dir: nextDir });
                    }}
                    onToggleDirection={() => {
                      const nextDir = courseSortDir === "desc" ? "asc" : "desc";
                      setCourseSortDir(nextDir);
                      syncUrlParams({ dir: nextDir });
                    }}
                    options={[
                      { value: "runs", label: "Runs" },
                      { value: "name", label: "Name" },
                    ]}
                  />
                </div>
              )}

              {sortedRegionalCourses.length > 0 ? (
                <ASRRankList
                  athletes={sortedRegionalCourses}
                  valueLabel="RUNS"
                  onEntityClick={onEntityClick}
                  dataContext={dataContext}
                  hideSubtitle={true}
                  entityType="course"
                  rowVariant="hairline"
                  hideMapPin
                  hideRank={true}
                />
              ) : (
                <ASREmptyState
                  theme={theme}
                  title="No courses here"
                  message="No official courses set in this region yet."
                />
              )}

            </InspectorTabContainer>
          )}

          <div className="px-4 pt-1">
            <CompactPromoFooter
              scope="page"
              entityKey={`region:${regionNameUpper}`}
              entityKind="region"
              entityName={region.name}
              entityCountry={potentialCountry}
              entityLocation={region.name}
              courseCount={sortedRegionalCourses.length}
              theme={theme}
            />
          </div>
        </div>
      </div>
    );
  },
);
