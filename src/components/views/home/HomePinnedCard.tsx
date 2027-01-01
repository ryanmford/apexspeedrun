import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Pin,
  X,
  ArrowLeftRight,
  Map as MapIcon,
  TrendingUp,
  Calendar,
  Navigation,
  LocateFixed,
  Play,
  Plus,
  Target,
} from "lucide-react";
import {
  useAppStore,
  type VideoQueueItem,
} from "../../../store/useAppStore";
import { useDataStore } from "../../../store/useDataStore";
import { useAppNavigation } from "../../../hooks/useDerivedData";
import {
  prefetchPlayerDetail,
  cancelPrefetchPlayerDetail,
  prefetchCourseDetail,
  cancelPrefetchCourseDetail,
} from "../../../hooks/useASRData";
import {
  cn,
  createSlug,
  expandPerfActivityItems,
  formatLocation,
  getCombinedFlags,
  computeActivityStreaks,
  isSafeHttpUrl,
  normalizeName,
} from "../../../lib/asr-utils";
import {
  computePinnedAthleteCourseRadar,
  selectBestOpportunityCourse,
} from "../../../lib/asr-simulation";
import { computeNextRankUpPlan } from "../../../lib/challenge-link";
import { computeDistanceKm } from "../../../lib/geo-utils";
import {
  loadCoarseHomeAnchor,
  saveCoarseHomeAnchor,
} from "../map/map-utils";
import { CompactKpiStrip } from "../../common/ASRPrimitives";
import { HomePinPromptCard } from "./HomePinPromptCard";
import type { CourseData, PlayerProfile } from "../../../types";

function resolveCourseTapeUrl(
  course: CourseData | undefined,
  gender: "M" | "F",
): string | null {
  if (!course) return null;
  const runsTuple =
    gender === "F" ? course.allTimeAthletesF : course.allTimeAthletesM;
  if (runsTuple && runsTuple.length > 0) {
    const fastestWithVid = runsTuple.find(
      (r) => typeof r?.[2] === "string" && isSafeHttpUrl(r[2]),
    );
    if (fastestWithVid?.[2]) {
      return fastestWithVid[2].trim();
    }
  }
  const fallbackCourseVideo = course.demoVideo || course.videoUrl || "";
  if (fallbackCourseVideo && isSafeHttpUrl(fallbackCourseVideo)) {
    return fallbackCourseVideo.trim();
  }
  return null;
}

export const HomePinnedCard = React.memo(
  ({ theme }: { theme: "light" | "dark" }) => {
    const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);
    const setPinnedPlayerKey = useAppStore((s) => s.setPinnedPlayerKey);
    const setMapFilterMode = useAppStore((s) => s.setMapFilterMode);
    const userLocation = useAppStore((s) => s.userLocation);
    const setUserLocation = useAppStore((s) => s.setUserLocation);
    const setUserLocationAccuracy = useAppStore((s) => s.setUserLocationAccuracy);
    const openVideo = useAppStore((s) => s.openVideo);
    const openSubmitModal = useAppStore((s) => s.openSubmitModal);
    const isLoading = useDataStore((s) => s.isLoading);
    const playerList_M_AT = useDataStore((s) => s.playerList_M_AT);
    const playerList_F_AT = useDataStore((s) => s.playerList_F_AT);
    const masterCourseList = useDataStore((s) => s.masterCourseList);
    const cMet = useDataStore((s) => s.cMet);
    const atPerfs = useDataStore((s) => s.atPerfs);
    const courseRunsHistory = useDataStore((s) => s.courseRunsHistory);
    const lbAT = useDataStore((s) => s.lbAT);
    const snapshotKind = useDataStore((s) => s.snapshotKind);
    const hydratedPlayers = useDataStore((s) => s.hydratedPlayers);
    const navigate = useNavigate();
    const location = useLocation();
    const { navigateToEntity } = useAppNavigation();
    const [isLocating, setIsLocating] = useState(false);

    const requestLocationFix = useCallback(
      (options?: { silent?: boolean }) => {
        if (typeof navigator === "undefined" || !navigator.geolocation) return;
        if (!options?.silent) setIsLocating(true);
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const coords: [number, number] = [
              pos.coords.latitude,
              pos.coords.longitude,
            ];
            setUserLocation(coords);
            setUserLocationAccuracy(pos.coords.accuracy || null);
            saveCoarseHomeAnchor(coords);
            if (!options?.silent) setIsLocating(false);
          },
          () => {
            if (!options?.silent) setIsLocating(false);
          },
          { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 },
        );
      },
      [setUserLocation, setUserLocationAccuracy],
    );

    // Silently refresh live GPS only if permission is already granted (zero unsolicited prompt)
    useEffect(() => {
      if (userLocation || typeof navigator === "undefined" || !navigator.permissions?.query) {
        return;
      }
      let cancelled = false;
      navigator.permissions
        .query({ name: "geolocation" as PermissionName })
        .then((status) => {
          if (!cancelled && status.state === "granted") {
            requestLocationFix({ silent: true });
          }
        })
        .catch(() => {
          // Permissions API unsupported or blocked
        });
      return () => {
        cancelled = true;
      };
    }, [userLocation, requestLocationFix]);

    const pinnedData = useMemo(() => {
      if (!pinnedPlayerKey) return null;
      const all = [...(playerList_M_AT || []), ...(playerList_F_AT || [])];
      const player = all.find(
        (p): p is PlayerProfile =>
          Boolean(
            p &&
              !p.isDivider &&
              (p.pKey === pinnedPlayerKey || p.name === pinnedPlayerKey),
          ),
      );
      if (!player) return null;

      const perfs = atPerfs?.[player.pKey] || [];
      const uniqueCourses = Math.max(player.courses || 0, perfs.length);
      const totalRuns = Math.max(player.runs || 0, uniqueCourses);
      const wins =
        typeof player.wins === "number"
          ? player.wins
          : perfs.filter((r) => r.rank === 1).length;
      const winPct =
        uniqueCourses > 0 ? (wins / uniqueCourses) * 100 : 0;

      const gender: "M" | "F" = player.gender === "F" ? "F" : "M";
      const radar = computePinnedAthleteCourseRadar({
        player,
        performances: perfs,
        courseLeaderboards: lbAT?.[gender],
        mode: "all-time",
        coursesCountFallback: player.courses,
      });
      const remainingToQualify = radar.remainingToQualify;
      const expandedPerfs = expandPerfActivityItems(perfs, {
        pKey: player.pKey,
        courseRunsHistory,
      });
      const streaks = computeActivityStreaks(expandedPerfs);

      const clearedNames = new Set<string>();
      for (const r of perfs) {
        const cnUpper = String(r?.label || r?.course || "").trim().toUpperCase();
        if (cnUpper) clearedNames.add(cnUpper);
      }

      // Select best opportunity: live/cached GPS nearby (150 km) -> most-completed city/country -> global
      const coarseAnchor = !userLocation ? loadCoarseHomeAnchor() : null;
      const effectiveCoords = userLocation || coarseAnchor;
      const isApproximateAnchor = !userLocation && Boolean(coarseAnchor);

      const opportunity = selectBestOpportunityCourse({
        boostTargets: radar.boostTargets,
        sortedBoostTargets: radar.sortedBoostTargets,
        performances: perfs,
        courses: masterCourseList || [],
        courseMap: cMet || {},
        coords: effectiveCoords,
        approximateCoords: isApproximateAnchor,
      });

      let nearestActionCourse: {
        course: CourseData;
        distanceKm: number;
        approximate: boolean;
        kind: "boost" | "unrun";
        lqGain?: number;
        videoUrl: string | null;
      } | null = null;
      if (effectiveCoords && masterCourseList && masterCourseList.length > 0) {
        for (const c of masterCourseList) {
          if (!c?.parsedCoords || !c.name) continue;
          const upper = c.name.toUpperCase();
          const boost = radar.boostTargets[upper];
          const isUnrun = !clearedNames.has(upper);
          if (!boost && !isUnrun) continue;
          const dist = computeDistanceKm(effectiveCoords, c.parsedCoords);
          if (!nearestActionCourse || dist < nearestActionCourse.distanceKm) {
            nearestActionCourse = {
              course: c,
              distanceKm: dist,
              approximate: isApproximateAnchor,
              kind: boost ? "boost" : "unrun",
              lqGain: boost?.realisticLqGain,
              videoUrl: resolveCourseTapeUrl(c, gender),
            };
          }
        }
      }

      const divisionPool =
        gender === "F" ? playerList_F_AT || [] : playerList_M_AT || [];
      const nextRankUp =
        remainingToQualify === 0
          ? computeNextRankUpPlan({
              playerRank: player.currentRank,
              playerRating: Number(player.rating || 0),
              currentCourses: radar.currentCourses,
              personalCeilingPts: radar.personalCeilingPts,
              divisionPool,
              playerKey: player.pKey,
              boostTarget: opportunity.target,
            })
          : null;

      let nextRankUpCourse: CourseData | undefined;
      let nextRankUpCrVideoUrl: string | null = null;
      if (nextRankUp) {
        const upperTarget = nextRankUp.courseName.toUpperCase();
        nextRankUpCourse =
          opportunity.course ||
          cMet?.[upperTarget] ||
          masterCourseList?.find((c) => c.name?.toUpperCase() === upperTarget);
        nextRankUpCrVideoUrl = resolveCourseTapeUrl(nextRankUpCourse, gender);
      }

      const topBoost = radar.sortedBoostTargets[0] || null;
      const topBoostCourse = topBoost
        ? cMet?.[topBoost.courseName.toUpperCase()] ||
          masterCourseList?.find(
            (c) => c.name?.toUpperCase() === topBoost.courseName.toUpperCase(),
          )
        : undefined;
      const topBoostVideoUrl = resolveCourseTapeUrl(topBoostCourse, gender);

      return {
        player,
        gender,
        uniqueCourses,
        totalRuns,
        wins,
        winPct,
        remainingToQualify,
        radar,
        streaks,
        opportunity,
        nearestActionCourse,
        nextRankUp,
        nextRankUpCourse,
        nextRankUpCrVideoUrl,
        topBoost,
        topBoostCourse,
        topBoostVideoUrl,
      };
    }, [
      pinnedPlayerKey,
      playerList_M_AT,
      playerList_F_AT,
      atPerfs,
      courseRunsHistory,
      lbAT,
      userLocation,
      masterCourseList,
      cMet,
    ]);

    if (!pinnedData) {
      const hasLoadedPlayers =
        (playerList_M_AT?.length || 0) + (playerList_F_AT?.length || 0) > 0;
      if (isLoading && !hasLoadedPlayers) {
        return (
          <section aria-label="Loading pinned profile" className="w-full">
            <div
              className={cn(
                "rounded-2xl border p-5 sm:p-6 h-[168px] animate-pulse",
                theme === "dark"
                  ? "bg-[#0a0a0c] border-orange-500/25"
                  : "bg-white border-orange-500/25",
              )}
            />
          </section>
        );
      }
      return <HomePinPromptCard theme={theme} />;
    }

    const {
      player,
      uniqueCourses,
      totalRuns,
      winPct,
      remainingToQualify,
      radar,
      streaks,
      opportunity,
      nearestActionCourse,
      nextRankUp,
      nextRankUpCourse,
      nextRankUpCrVideoUrl,
      topBoost,
      topBoostCourse,
      topBoostVideoUrl,
    } = pinnedData;
    const flag = getCombinedFlags(player).trim();
    const rankDisplay =
      player.currentRank && player.currentRank !== "UR"
        ? `#${player.currentRank}`
        : "UR";
    const boostCount = radar.sortedBoostTargets.length;
    const targetMapMode: "boost" | "unrun" =
      remainingToQualify === 0 && boostCount > 0 ? "boost" : "unrun";

    const playerPrefetchKey = normalizeName(player.pKey || player.name || "");
    const isHydratingPinned =
      snapshotKind === "directory" &&
      Boolean(playerPrefetchKey) &&
      !hydratedPlayers[playerPrefetchKey];
    const handlePrefetch = () => {
      if (playerPrefetchKey) prefetchPlayerDetail(playerPrefetchKey);
    };
    const handleCancelPrefetch = () => {
      if (playerPrefetchKey) cancelPrefetchPlayerDetail(playerPrefetchKey);
    };

    const handleOpenProfile = () => {
      navigateToEntity(
        "player",
        player as unknown as Record<string, unknown>,
      );
    };

    const openCompareModal = (compareTarget: string) => {
      const stateObj = location.state as {
        backgroundLocation?: typeof location;
        customIdx?: number;
      } | null;
      const isAlreadyInModal = Boolean(stateObj?.backgroundLocation);
      const prevIdx = stateObj?.customIdx || 0;
      navigate(
        `/players/${createSlug(player.name)}?compare=${encodeURIComponent(compareTarget)}`,
        {
          state: { backgroundLocation: location, customIdx: prevIdx + 1 },
          replace: isAlreadyInModal,
        },
      );
    };

    const handleOpenCompare = () => openCompareModal("open");

    const handleOpenMap = () => {
      setMapFilterMode(targetMapMode);
      navigate(`/courses?filter=${targetMapMode}`);
    };

    const handleOpenCourse = (courseName: string, courseObj?: CourseData) => {
      const resolved =
        courseObj ||
        cMet?.[courseName.toUpperCase()] ||
        ({ name: courseName } as Record<string, unknown>);
      navigateToEntity("course", resolved as unknown as Record<string, unknown>);
    };

    const primaryTarget = nextRankUp
      ? {
          courseName: nextRankUp.courseName,
          courseObj: nextRankUpCourse,
          videoUrl: nextRankUpCrVideoUrl,
          targetPrefix: nextRankUp.clearsRival
            ? "BEAT"
            : nextRankUp.basis === "cr"
              ? "CR"
              : nextRankUp.basis === "cap10"
                ? "-10%"
                : "AVG",
          targetTimeSec: nextRankUp.targetTimeSec,
          shaveSec: nextRankUp.shaveSec,
          lqGain: nextRankUp.lqGain,
          locBadge:
            opportunity.source === "nearby" &&
            typeof opportunity.distanceKm === "number"
              ? `${opportunity.approximate ? "~" : ""}${opportunity.distanceKm.toFixed(2)} KM`
              : opportunity.regionLabel || null,
          isNearby: opportunity.source === "nearby",
        }
      : !nextRankUp &&
          remainingToQualify === 0 &&
          topBoost &&
          typeof topBoost.realisticTargetTime === "number"
        ? {
            courseName: topBoost.courseName,
            courseObj: topBoostCourse,
            videoUrl: topBoostVideoUrl,
            targetPrefix:
              topBoost.realisticBasis === "cr"
                ? "CR"
                : topBoost.realisticBasis === "cap10"
                  ? "-10%"
                  : "AVG",
            targetTimeSec: topBoost.realisticTargetTime,
            shaveSec: Math.max(
              0.01,
              topBoost.realisticShaveSec ??
                topBoost.currentTime - topBoost.realisticTargetTime,
            ),
            lqGain: topBoost.realisticLqGain ?? topBoost.lqGainToAvg,
            locBadge: topBoostCourse
              ? formatLocation(topBoostCourse) || null
              : null,
            isNearby: false,
          }
        : null;

    const showNearestRow = Boolean(
      nearestActionCourse &&
        (!primaryTarget ||
          nearestActionCourse.course.name.toUpperCase() !==
            primaryTarget.courseName.toUpperCase()),
    );

    const targetVideoQueue: VideoQueueItem[] = [];
    if (primaryTarget?.videoUrl && isSafeHttpUrl(primaryTarget.videoUrl)) {
      targetVideoQueue.push({
        url: primaryTarget.videoUrl,
        title: `${primaryTarget.courseName} / Course Tape`,
      });
    }
    if (
      showNearestRow &&
      nearestActionCourse?.videoUrl &&
      isSafeHttpUrl(nearestActionCourse.videoUrl) &&
      !targetVideoQueue.some((q) => q.url === nearestActionCourse.videoUrl)
    ) {
      targetVideoQueue.push({
        url: nearestActionCourse.videoUrl,
        title: `${nearestActionCourse.course.name} / Course Tape`,
      });
    }

    const isDark = theme === "dark";
    const rivalPrefetchKey = nextRankUp
      ? normalizeName(nextRankUp.rivalName)
      : "";

    return (
      <section aria-label="Pinned profile" className="w-full">
        <div
          className={cn(
            "relative rounded-2xl border p-5 sm:p-6 transition-colors",
            isDark
              ? "bg-[#0a0a0c] border-orange-500/30 hover:border-orange-500/50 hover:bg-[#0d0d10]"
              : "bg-white border-orange-500/30 hover:border-orange-500/50",
          )}
        >
          {/* Full-card stretched hit-target (no nested buttons) */}
          <div className="flex items-start justify-between gap-3">
            <button
              type="button"
              onMouseEnter={handlePrefetch}
              onMouseLeave={handleCancelPrefetch}
              onFocus={handlePrefetch}
              onClick={handleOpenProfile}
              className="flex-1 min-w-0 text-left group cursor-pointer focus-visible:outline-none after:content-[''] after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-orange-500"
            >
              <div className="flex flex-wrap items-center gap-2 pr-11 sm:pr-0">
                <div
                  className={cn(
                    "flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest",
                    isDark ? "text-orange-400" : "text-orange-700",
                  )}
                >
                  <Pin size={12} className="fill-current shrink-0" />
                  <span>Pinned Profile</span>
                </div>
                {streaks.currentMonthStreak > 0 && (
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-mono text-[10px] font-black uppercase tracking-wider border",
                      isDark
                        ? "bg-amber-500/12 border-amber-500/30 text-amber-400"
                        : "bg-amber-50 border-amber-500/30 text-amber-700",
                    )}
                    title={`Best monthly streak: ${streaks.bestMonthStreak} mo / ${streaks.runs30d} runs in last 30d`}
                  >
                    <Calendar size={10} className="shrink-0" />
                    <span>{streaks.currentMonthStreak} MO STREAK</span>
                  </span>
                )}
              </div>
              <div className="mt-1 flex items-center gap-2 pr-11 sm:pr-0">
                {flag && <span className="text-lg leading-none">{flag}</span>}
                <h2
                  className={cn(
                    "font-display text-xl sm:text-2xl font-black uppercase tracking-tight truncate group-hover:text-orange-500 transition-colors",
                    isDark ? "text-white" : "text-zinc-950",
                  )}
                >
                  {player.name}
                </h2>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setPinnedPlayerKey(null)}
              aria-label={`Unpin ${player.name}`}
              title={`Unpin ${player.name} (resets Map & Compare defaults)`}
              className={cn(
                "absolute top-3.5 right-3.5 sm:relative sm:top-auto sm:right-auto z-10 min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors shrink-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                isDark
                  ? "text-zinc-500 hover:text-white hover:bg-white/10"
                  : "text-zinc-400 hover:text-zinc-900 hover:bg-black/5",
              )}
            >
              <X size={16} />
            </button>
          </div>

          <CompactKpiStrip
            theme={theme}
            interactiveHints={false}
            className="mt-4 pointer-events-none"
            items={[
              { label: "Rank", value: rankDisplay },
              {
                label: "LQ",
                value: Number(player.rating || 0).toFixed(2),
                accentClass: isDark ? "text-orange-500" : "text-orange-700",
              },
              { label: "Courses", value: uniqueCourses },
              { label: "Runs", value: totalRuns },
            ]}
          />

          {/* Unified Hairline-Divided Target & Local Radar Surface (`SKILL-108` adapted for Timed LQ) */}
          {isHydratingPinned ? (
            <p
              className={cn(
                "mt-3.5 text-xs font-medium leading-relaxed",
                isDark ? "text-zinc-400" : "text-zinc-600",
              )}
            >
              Syncing verified course history...
            </p>
          ) : (
            <div
              className={cn(
                "relative z-10 mt-3.5 rounded-xl border overflow-hidden divide-y",
                isDark
                  ? "bg-orange-500/[0.05] border-orange-500/25 divide-white/[0.09]"
                  : "bg-orange-50/65 border-orange-500/25 divide-orange-500/20",
              )}
            >
              {/* Row 1: Rival Rank-Up / Qualification / #1 Leader Header (visible on all viewports) */}
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 min-w-0">
                {nextRankUp ? (
                  <button
                    type="button"
                    onMouseEnter={() => {
                      if (rivalPrefetchKey) prefetchPlayerDetail(rivalPrefetchKey);
                    }}
                    onMouseLeave={() => {
                      if (rivalPrefetchKey) cancelPrefetchPlayerDetail(rivalPrefetchKey);
                    }}
                    onFocus={() => {
                      if (rivalPrefetchKey) prefetchPlayerDetail(rivalPrefetchKey);
                    }}
                    onClick={() => openCompareModal(createSlug(nextRankUp.rivalName))}
                    aria-label={`Head-to-head vs #${nextRankUp.targetRank} ${nextRankUp.rivalName}`}
                    title={`Compare head-to-head vs ${nextRankUp.rivalName}`}
                    className="min-w-0 flex-1 flex items-center gap-1.5 text-left group/rival cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded"
                  >
                    <Target
                      size={12}
                      strokeWidth={2.5}
                      className={cn(
                        "shrink-0",
                        isDark ? "text-orange-400" : "text-orange-700",
                      )}
                    />
                    <span
                      className={cn(
                        "text-[10px] font-mono font-black uppercase tracking-[0.12em] shrink-0 whitespace-nowrap",
                        isDark ? "text-orange-400" : "text-orange-700",
                      )}
                    >
                      {nextRankUp.clearsRival ? "Pass" : "Chase"} #{nextRankUp.targetRank}
                    </span>
                    <span
                      className={cn(
                        "text-[11px] font-mono font-bold uppercase tracking-wider truncate transition-colors group-hover/rival:text-orange-500",
                        isDark ? "text-zinc-200" : "text-zinc-800",
                      )}
                    >
                      {nextRankUp.rivalName}
                    </span>
                  </button>
                ) : (
                  <div className="min-w-0 flex-1 flex items-center gap-1.5">
                    <Target
                      size={12}
                      strokeWidth={2.5}
                      className={cn(
                        "shrink-0",
                        isDark ? "text-orange-400" : "text-orange-700",
                      )}
                    />
                    <span
                      className={cn(
                        "text-[10px] font-mono font-black uppercase tracking-[0.12em] truncate",
                        isDark ? "text-orange-400" : "text-orange-700",
                      )}
                    >
                      {remainingToQualify > 0
                        ? `Qualify For Rank / ${remainingToQualify} more ${remainingToQualify === 1 ? "course" : "courses"}`
                        : player.currentRank === 1
                          ? "#1 Division Leader"
                          : boostCount > 0
                            ? "LQ Boost Radar"
                            : "Verified Record Pace"}
                    </span>
                  </div>
                )}

                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={cn(
                      "text-[10px] font-mono font-black uppercase tracking-wider tabular-nums whitespace-nowrap",
                      isDark ? "text-orange-400" : "text-orange-700",
                    )}
                  >
                    {nextRankUp
                      ? nextRankUp.clearsRival
                        ? "1 run away"
                        : `+${nextRankUp.lqNeeded.toFixed(2)} LQ gap`
                      : remainingToQualify > 0
                        ? `${uniqueCourses} OF ${uniqueCourses + remainingToQualify} COURSES`
                        : boostCount > 0
                          ? `${boostCount} ${boostCount === 1 ? "TARGET" : "TARGETS"}`
                          : `${winPct.toFixed(2)}% CR`}
                  </span>
                  {!userLocation && (
                    <button
                      type="button"
                      onClick={() => requestLocationFix()}
                      disabled={isLocating}
                      aria-label="Use current location for nearby courses"
                      title="Use current location"
                      className={cn(
                        "min-w-[32px] min-h-[32px] -my-1 -mr-1 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                        isDark
                          ? "text-zinc-400 hover:text-orange-400 hover:bg-white/10"
                          : "text-zinc-500 hover:text-orange-600 hover:bg-black/5",
                        isLocating && "animate-pulse text-orange-500",
                      )}
                    >
                      <LocateFixed size={13} strokeWidth={2.25} />
                    </button>
                  )}
                </div>
              </div>

              {/* Row 2: Primary Target Course (preserves + Log & ▶ Watch Tape + timed LQ math) */}
              {primaryTarget && (
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-3 min-w-0">
                  <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
                      <button
                        type="button"
                        onMouseEnter={() =>
                          prefetchCourseDetail(primaryTarget.courseName)
                        }
                        onMouseLeave={() =>
                          cancelPrefetchCourseDetail(primaryTarget.courseName)
                        }
                        onFocus={() =>
                          prefetchCourseDetail(primaryTarget.courseName)
                        }
                        onClick={() =>
                          handleOpenCourse(
                            primaryTarget.courseName,
                            primaryTarget.courseObj,
                          )
                        }
                        className={cn(
                          "font-display text-sm font-black uppercase tracking-tight leading-snug break-words hover:text-orange-500 transition-colors cursor-pointer text-left outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded",
                          isDark ? "text-zinc-50" : "text-zinc-950",
                        )}
                      >
                        {primaryTarget.courseName}
                      </button>
                      {primaryTarget.locBadge && (
                        <span
                          className={cn(
                            "text-[10px] font-mono font-bold uppercase tracking-wider shrink-0 whitespace-nowrap tabular-nums",
                            primaryTarget.isNearby
                              ? isDark
                                ? "text-orange-400"
                                : "text-orange-700"
                              : isDark
                                ? "text-zinc-500"
                                : "text-zinc-600",
                          )}
                        >
                          {primaryTarget.locBadge}
                        </span>
                      )}
                    </div>
                    <div
                      className={cn(
                        "flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono font-bold tabular-nums leading-tight",
                        isDark ? "text-zinc-400" : "text-zinc-600",
                      )}
                    >
                      <span className="whitespace-nowrap">
                        {primaryTarget.targetPrefix}{" "}
                        {primaryTarget.targetTimeSec.toFixed(2)}s
                      </span>
                      <span className="whitespace-nowrap">
                        -{primaryTarget.shaveSec.toFixed(2)}s
                      </span>
                      <span
                        className={cn(
                          "font-black whitespace-nowrap",
                          isDark ? "text-amber-400" : "text-amber-700",
                        )}
                      >
                        +{primaryTarget.lqGain.toFixed(2)} LQ
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {primaryTarget.videoUrl &&
                      isSafeHttpUrl(primaryTarget.videoUrl) && (
                        <button
                          type="button"
                          onClick={() => {
                            const title = `${primaryTarget.courseName} / Course Tape`;
                            const qIdx = targetVideoQueue.findIndex(
                              (q) => q.url === primaryTarget.videoUrl,
                            );
                            openVideo(
                              primaryTarget.videoUrl!,
                              title,
                              targetVideoQueue.length > 1
                                ? targetVideoQueue
                                : undefined,
                              qIdx >= 0 ? qIdx : 0,
                            );
                          }}
                          aria-label={`Watch ${primaryTarget.courseName} tape`}
                          title="Watch Tape"
                          className={cn(
                            "min-w-[40px] min-h-[40px] sm:min-w-[36px] sm:min-h-[36px] rounded-lg border inline-flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 active:scale-95",
                            isDark
                              ? "bg-zinc-900/90 border-white/12 text-zinc-200 hover:bg-zinc-800"
                              : "bg-white border-black/12 text-zinc-800 hover:bg-zinc-100",
                          )}
                        >
                          <Play
                            size={13}
                            strokeWidth={2.5}
                            className="fill-current"
                          />
                        </button>
                      )}
                    <button
                      type="button"
                      onClick={() =>
                        openSubmitModal({
                          courseName: primaryTarget.courseName,
                          location: primaryTarget.courseObj
                            ? formatLocation(primaryTarget.courseObj) || undefined
                            : undefined,
                        })
                      }
                      aria-label={`Log run on ${primaryTarget.courseName}`}
                      title="Log Run"
                      className="min-h-[40px] sm:min-h-[36px] px-3 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-[10px] font-mono font-black uppercase tracking-wider inline-flex items-center gap-1 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 active:scale-95 whitespace-nowrap"
                    >
                      <Plus size={12} strokeWidth={2.5} />
                      <span>Log</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Row 3: Nearest Local Boost / Unrun Course (full wrapping title + LQ boost + ▶ Watch Tape) */}
              {showNearestRow && nearestActionCourse && (
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-3 min-w-0">
                  <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-mono font-bold uppercase tracking-wider tabular-nums">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 font-black",
                          isDark ? "text-orange-400" : "text-orange-700",
                        )}
                      >
                        <Navigation size={10} className="shrink-0" />
                        <span>
                          Nearest{" "}
                          {nearestActionCourse.kind === "boost"
                            ? "Boost"
                            : "Unrun"}
                        </span>
                      </span>
                      <span
                        className={isDark ? "text-zinc-400" : "text-zinc-600"}
                      >
                        {nearestActionCourse.approximate ? "~" : ""}
                        {nearestActionCourse.distanceKm.toFixed(2)} KM
                      </span>
                      {typeof nearestActionCourse.lqGain === "number" &&
                        nearestActionCourse.lqGain > 0 && (
                          <span
                            className={cn(
                              "font-black",
                              isDark ? "text-amber-400" : "text-amber-700",
                            )}
                          >
                            +{nearestActionCourse.lqGain.toFixed(2)} LQ
                          </span>
                        )}
                    </div>
                    <button
                      type="button"
                      onMouseEnter={() =>
                        prefetchCourseDetail(nearestActionCourse.course.name)
                      }
                      onMouseLeave={() =>
                        cancelPrefetchCourseDetail(
                          nearestActionCourse.course.name,
                        )
                      }
                      onFocus={() =>
                        prefetchCourseDetail(nearestActionCourse.course.name)
                      }
                      onClick={() =>
                        handleOpenCourse(
                          nearestActionCourse.course.name,
                          nearestActionCourse.course,
                        )
                      }
                      className={cn(
                        "font-display text-sm font-black uppercase tracking-tight leading-snug break-words hover:text-orange-500 transition-colors cursor-pointer text-left outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded",
                        isDark ? "text-zinc-100" : "text-zinc-900",
                      )}
                    >
                      {nearestActionCourse.course.name}
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {nearestActionCourse.videoUrl &&
                      isSafeHttpUrl(nearestActionCourse.videoUrl) && (
                        <button
                          type="button"
                          onClick={() => {
                            const title = `${nearestActionCourse.course.name} / Course Tape`;
                            const qIdx = targetVideoQueue.findIndex(
                              (q) => q.url === nearestActionCourse.videoUrl,
                            );
                            openVideo(
                              nearestActionCourse.videoUrl!,
                              title,
                              targetVideoQueue.length > 1
                                ? targetVideoQueue
                                : undefined,
                              qIdx >= 0 ? qIdx : 0,
                            );
                          }}
                          aria-label={`Watch ${nearestActionCourse.course.name} tape`}
                          title="Watch Tape"
                          className={cn(
                            "min-w-[40px] min-h-[40px] sm:min-w-[36px] sm:min-h-[36px] rounded-lg border inline-flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 active:scale-95",
                            isDark
                              ? "bg-zinc-900/90 border-white/12 text-zinc-200 hover:bg-zinc-800"
                              : "bg-white border-black/12 text-zinc-800 hover:bg-zinc-100",
                          )}
                        >
                          <Play
                            size={13}
                            strokeWidth={2.5}
                            className="fill-current"
                          />
                        </button>
                      )}
                    {!primaryTarget && (
                      <button
                        type="button"
                        onClick={() =>
                          openSubmitModal({
                            courseName: nearestActionCourse.course.name,
                            location:
                              formatLocation(nearestActionCourse.course) ||
                              undefined,
                          })
                        }
                        aria-label={`Log run on ${nearestActionCourse.course.name}`}
                        title="Log Run"
                        className="min-h-[40px] sm:min-h-[36px] px-3 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-[10px] font-mono font-black uppercase tracking-wider inline-flex items-center gap-1 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 active:scale-95 whitespace-nowrap"
                      >
                        <Plus size={12} strokeWidth={2.5} />
                        <span>Log</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Action Footer */}
          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5">
            <p
              className={cn(
                "text-xs font-medium leading-snug",
                isDark ? "text-zinc-400" : "text-zinc-600",
              )}
            >
              {remainingToQualify > 0 ? (
                <>
                  Run{" "}
                  <strong
                    className={cn(
                      "font-mono",
                      isDark ? "text-orange-400" : "text-orange-700",
                    )}
                  >
                    {remainingToQualify}
                  </strong>{" "}
                  more unique{" "}
                  {remainingToQualify === 1 ? "course" : "courses"} for official
                  rank.
                </>
              ) : (
                <>
                  CR rate:{" "}
                  <strong
                    className={cn(
                      "font-mono tabular-nums",
                      isDark ? "text-orange-400" : "text-orange-700",
                    )}
                  >
                    {winPct.toFixed(2)}%
                  </strong>{" "}
                  across{" "}
                  <strong className="font-mono tabular-nums">{totalRuns}</strong>{" "}
                  runs.
                </>
              )}
            </p>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleOpenMap}
                className="relative z-10 min-h-[44px] px-3.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-[11px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
              >
                {targetMapMode === "boost" ? (
                  <TrendingUp size={14} />
                ) : (
                  <MapIcon size={14} />
                )}
                <span>
                  {targetMapMode === "boost"
                    ? `LQ Boost Map (${boostCount})`
                    : "Unrun Map"}
                </span>
              </button>
              <button
                type="button"
                onClick={handleOpenCompare}
                aria-label={`Head-to-head comparison for ${player.name}`}
                className={cn(
                  "relative z-10 min-h-[44px] px-3.5 rounded-xl border text-[11px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isDark
                    ? "border-white/12 text-zinc-200 hover:bg-white/8"
                    : "border-black/12 text-zinc-800 hover:bg-black/5",
                )}
              >
                <ArrowLeftRight size={13} />
                <span>H2H</span>
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  },
);
