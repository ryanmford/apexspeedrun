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
import { useAppStore } from "../../../store/useAppStore";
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
      const streaks = computeActivityStreaks(perfs);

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
        const runsTuple =
          gender === "F"
            ? nextRankUpCourse?.allTimeAthletesF
            : nextRankUpCourse?.allTimeAthletesM;
        if (runsTuple && runsTuple.length > 0) {
          const fastestWithVid = runsTuple.find(
            (r) => typeof r?.[2] === "string" && isSafeHttpUrl(r[2]),
          );
          if (fastestWithVid?.[2]) {
            nextRankUpCrVideoUrl = fastestWithVid[2].trim();
          }
        }
        const fallbackCourseVideo =
          nextRankUpCourse?.demoVideo || nextRankUpCourse?.videoUrl || "";
        if (
          !nextRankUpCrVideoUrl &&
          fallbackCourseVideo &&
          isSafeHttpUrl(fallbackCourseVideo)
        ) {
          nextRankUpCrVideoUrl = fallbackCourseVideo.trim();
        }
      }

      return {
        player,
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
      };
    }, [
      pinnedPlayerKey,
      playerList_M_AT,
      playerList_F_AT,
      atPerfs,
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
          <section aria-label="Loading pinned player" className="w-full">
            <div
              className={cn(
                "rounded-2xl border p-5 sm:p-6 h-[168px] animate-pulse",
                theme === "dark"
                  ? "bg-zinc-950/85 border-orange-500/20"
                  : "bg-white border-orange-500/20",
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
    } = pinnedData;
    const flag = getCombinedFlags(player).trim();
    const rankDisplay =
      player.currentRank && player.currentRank !== "UR"
        ? `#${player.currentRank}`
        : "UR";
    const boostCount = radar.sortedBoostTargets.length;
    const topBoost = radar.sortedBoostTargets[0] || null;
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

    const handleOpenCompare = () => {
      const stateObj = location.state as {
        backgroundLocation?: typeof location;
        customIdx?: number;
      } | null;
      const isAlreadyInModal = Boolean(stateObj?.backgroundLocation);
      const prevIdx = stateObj?.customIdx || 0;
      navigate(`/players/${createSlug(player.name)}?compare=open`, {
        state: { backgroundLocation: location, customIdx: prevIdx + 1 },
        replace: isAlreadyInModal,
      });
    };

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

    return (
      <section
        aria-label="Pinned player record"
        className="w-full"
      >
        <div
          className={cn(
            "relative rounded-2xl border p-5 sm:p-6 transition-colors",
            theme === "dark"
              ? "bg-zinc-950/85 border-orange-500/25 hover:border-orange-500/45 hover:bg-zinc-950"
              : "bg-white border-orange-500/25 hover:border-orange-500/45",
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
                <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-orange-500">
                  <Pin size={12} className="fill-orange-500 shrink-0" />
                  <span>Pinned Player</span>
                </div>
                {streaks.currentMonthStreak > 0 && (
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-mono text-[10px] font-black uppercase tracking-wider border",
                      theme === "dark"
                        ? "bg-amber-500/12 border-amber-500/30 text-amber-400"
                        : "bg-amber-50 border-amber-500/30 text-amber-700",
                    )}
                    title={`Best monthly streak: ${streaks.bestMonthStreak} mo · ${streaks.runs30d} runs in last 30d`}
                  >
                    <Calendar size={10} className="shrink-0" />
                    <span>{streaks.currentMonthStreak} MO STREAK</span>
                  </span>
                )}
              </div>
              <div className="mt-1 flex items-center gap-2 pr-11 sm:pr-0">
                {flag && <span className="text-lg leading-none">{flag}</span>}
                <h2 className="font-display text-xl sm:text-2xl font-black uppercase tracking-tight truncate group-hover:text-orange-500 transition-colors">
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
                theme === "dark"
                  ? "text-zinc-500 hover:text-white hover:bg-white/10"
                  : "text-zinc-400 hover:text-zinc-900 hover:bg-black/5",
              )}
            >
              <X size={16} />
            </button>
          </div>

          <CompactKpiStrip
            theme={theme}
            className="mt-4 pointer-events-none"
            items={[
              { label: "Rank", value: rankDisplay },
              {
                label: "LQ",
                value: Number(player.rating || 0).toFixed(2),
                accentClass: "text-orange-500",
              },
              { label: "Courses", value: uniqueCourses },
              { label: "Runs", value: totalRuns },
            ]}
          />

          {/* Clean Next Rank Up Target Strip */}
          {!isHydratingPinned && nextRankUp && (() => {
            const locBadge =
              opportunity.source === "nearby" &&
              typeof opportunity.distanceKm === "number"
                ? `${opportunity.approximate ? "~" : ""}${opportunity.distanceKm.toFixed(2)} KM`
                : opportunity.regionLabel
                  ? opportunity.regionLabel
                  : null;
            const targetPrefix = nextRankUp.clearsRival
              ? "BEAT"
              : nextRankUp.basis === "cr"
                ? "CR"
                : nextRankUp.basis === "cap10"
                  ? "-10%"
                  : "AVG";
            return (
              <div
                className={cn(
                  "relative z-10 mt-3.5 rounded-xl border px-3.5 py-3 flex flex-col gap-2",
                  theme === "dark"
                    ? "bg-orange-500/[0.06] border-orange-500/20"
                    : "bg-orange-50/70 border-orange-500/20",
                )}
              >
                {/* Line 1: Single-line eyebrow + gap / locate action */}
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Target
                      size={12}
                      strokeWidth={2.5}
                      className="text-orange-500 shrink-0"
                    />
                    <span className="text-[10px] font-mono font-black uppercase tracking-[0.12em] text-orange-500 whitespace-nowrap">
                      Next · #{nextRankUp.targetRank}
                    </span>
                    <span
                      className={cn(
                        "hidden sm:inline text-[10px] font-mono font-bold uppercase tracking-wider truncate",
                        theme === "dark" ? "text-zinc-400" : "text-zinc-500",
                      )}
                    >
                      {nextRankUp.rivalName}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] font-mono font-black uppercase tracking-wider text-orange-500/90 tabular-nums whitespace-nowrap">
                      {nextRankUp.clearsRival
                        ? "1 run away"
                        : `+${nextRankUp.lqNeeded.toFixed(2)} LQ gap`}
                    </span>
                    {!userLocation && (
                      <button
                        type="button"
                        onClick={() => requestLocationFix()}
                        disabled={isLocating}
                        aria-label="Use current location for nearby courses"
                        title="Use current location"
                        className={cn(
                          "min-w-[28px] min-h-[28px] -my-1 -mr-1 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                          theme === "dark"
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

                {/* Line 2: Course + single-line tabular stats + compact actions */}
                <div className="flex items-center justify-between gap-3 min-w-0">
                  <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() =>
                          handleOpenCourse(
                            nextRankUp.courseName,
                            nextRankUpCourse,
                          )
                        }
                        className={cn(
                          "font-display text-sm font-black uppercase tracking-tight truncate hover:text-orange-500 transition-colors cursor-pointer text-left outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded",
                          theme === "dark" ? "text-zinc-50" : "text-zinc-950",
                        )}
                      >
                        {nextRankUp.courseName}
                      </button>
                      {locBadge && (
                        <span
                          className={cn(
                            "text-[10px] font-mono font-bold uppercase tracking-wider shrink-0 whitespace-nowrap",
                            opportunity.source === "nearby"
                              ? "text-orange-500/80"
                              : theme === "dark"
                                ? "text-zinc-500"
                                : "text-zinc-500",
                          )}
                        >
                          {locBadge}
                        </span>
                      )}
                    </div>
                    <div
                      className={cn(
                        "flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono font-bold tabular-nums leading-tight",
                        theme === "dark" ? "text-zinc-400" : "text-zinc-600",
                      )}
                    >
                      <span className="whitespace-nowrap">
                        {targetPrefix} {nextRankUp.targetTimeSec.toFixed(2)}
                      </span>
                      <span className="whitespace-nowrap">
                        -{nextRankUp.shaveSec.toFixed(2)}
                      </span>
                      <span className="text-amber-500 font-black whitespace-nowrap">
                        +{nextRankUp.lqGain.toFixed(2)} LQ
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {nextRankUpCrVideoUrl &&
                      isSafeHttpUrl(nextRankUpCrVideoUrl) && (
                      <button
                        type="button"
                        onClick={() =>
                          openVideo(
                            nextRankUpCrVideoUrl,
                            `${nextRankUp.courseName} · Course Tape`,
                          )
                        }
                        aria-label={`Watch ${nextRankUp.courseName} tape`}
                        title="Watch Tape"
                        className={cn(
                          "min-w-[40px] min-h-[40px] sm:min-w-[34px] sm:min-h-[34px] rounded-lg border inline-flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 active:scale-95",
                          theme === "dark"
                            ? "bg-zinc-900/90 border-white/12 text-zinc-200 hover:bg-zinc-800"
                            : "bg-white border-black/12 text-zinc-800 hover:bg-zinc-100",
                        )}
                      >
                        <Play size={13} strokeWidth={2.5} className="fill-current" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        openSubmitModal({
                          courseName: nextRankUp.courseName,
                          location: nextRankUpCourse
                            ? formatLocation(nextRankUpCourse) || undefined
                            : undefined,
                        })
                      }
                      aria-label={`Log run on ${nextRankUp.courseName}`}
                      title="Log Run"
                      className="min-h-[40px] sm:min-h-[34px] px-3 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-[10px] font-mono font-black uppercase tracking-wider inline-flex items-center gap-1 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 active:scale-95 whitespace-nowrap"
                    >
                      <Plus size={12} strokeWidth={2.5} />
                      <span>Log</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Momentum & Action Row */}
          <div className="mt-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-col gap-2 min-w-0">
              <p
                className={cn(
                  "text-xs font-medium leading-relaxed",
                  theme === "dark" ? "text-zinc-300" : "text-zinc-600",
                )}
              >
                {isHydratingPinned ? (
                  "Syncing verified course history..."
                ) : remainingToQualify > 0 ? (
                  <>
                    Log{" "}
                    <strong className="font-mono text-orange-500">
                      {remainingToQualify}
                    </strong>{" "}
                    more unique{" "}
                    {remainingToQualify === 1 ? "course" : "courses"} to qualify
                    for an official global rank.
                  </>
                ) : topBoost ? (
                  <>
                    <strong className="font-mono text-orange-500">
                      {boostCount}
                    </strong>{" "}
                    LQ boost {boostCount === 1 ? "target" : "targets"} ready.
                  </>
                ) : (
                  <>
                    CR rate:{" "}
                    <strong className="font-mono tabular-nums text-orange-500">
                      {winPct.toFixed(2)}%
                    </strong>{" "}
                    across{" "}
                    <strong className="font-mono tabular-nums">
                      {totalRuns}
                    </strong>{" "}
                    verified runs.
                  </>
                )}
              </p>

              {!isHydratingPinned &&
                (nearestActionCourse &&
                (!nextRankUp ||
                  nearestActionCourse.course.name.toUpperCase() !==
                    nextRankUp.courseName.toUpperCase()) ? (
                  <div className="flex flex-wrap items-center gap-2">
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
                        "relative z-10 inline-flex items-center gap-1.5 px-3 min-h-[44px] sm:min-h-[36px] rounded-xl border text-[11px] font-mono font-bold tabular-nums transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                        theme === "dark"
                          ? "bg-white/[0.04] border-white/[0.08] text-zinc-200 hover:border-orange-500/45 hover:text-orange-400"
                          : "bg-zinc-50 border-black/[0.08] text-zinc-800 hover:border-orange-500/45 hover:text-orange-600",
                      )}
                    >
                      <Navigation
                        size={11}
                        className="text-orange-500 shrink-0"
                      />
                      <span className="uppercase truncate max-w-[190px] sm:max-w-[260px]">
                        Nearest{" "}
                        {nearestActionCourse.kind === "boost"
                          ? "boost"
                          : "unrun"}
                        : {nearestActionCourse.course.name}
                      </span>
                      <span className="text-orange-500 font-black shrink-0">
                        {nearestActionCourse.approximate ? "~" : ""}
                        {nearestActionCourse.distanceKm.toFixed(2)} km
                      </span>
                    </button>
                  </div>
                ) : !nextRankUp && topBoost && remainingToQualify === 0 ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onMouseEnter={() =>
                        prefetchCourseDetail(topBoost.courseName)
                      }
                      onMouseLeave={() =>
                        cancelPrefetchCourseDetail(topBoost.courseName)
                      }
                      onFocus={() => prefetchCourseDetail(topBoost.courseName)}
                      onClick={() => handleOpenCourse(topBoost.courseName)}
                      className={cn(
                        "relative z-10 inline-flex items-center gap-1.5 px-3 min-h-[44px] sm:min-h-[36px] rounded-xl border text-[11px] font-mono font-bold tabular-nums transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                        theme === "dark"
                          ? "bg-white/[0.04] border-white/[0.08] text-zinc-200 hover:border-amber-500/45 hover:text-amber-400"
                          : "bg-zinc-50 border-black/[0.08] text-zinc-800 hover:border-amber-500/45 hover:text-amber-700",
                      )}
                    >
                      <TrendingUp
                        size={11}
                        className="text-amber-500 shrink-0"
                      />
                      <span className="uppercase truncate max-w-[180px] sm:max-w-[240px]">
                        Top gain: {topBoost.courseName}
                      </span>
                      <span className="text-amber-500 font-black shrink-0">
                        +{topBoost.realisticLqGain.toFixed(2)} LQ
                      </span>
                    </button>
                  </div>
                ) : null)}
            </div>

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
                  theme === "dark"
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
