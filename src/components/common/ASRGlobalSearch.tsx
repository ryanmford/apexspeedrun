import React, {
  useState,
  useMemo,
  useEffect,
  useRef,
  useDeferredValue,
  useCallback,
  useId,
} from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Search,
  MapPin,
  User,
  Users,
  ChevronRight,
  Clock,
  Pin,
  X,
  Waypoints,
  Globe,
  Home,
  Trophy,
  Plus,
  Check,
  TrendingUp,
  ArrowLeftRight,
  Map as MapIcon,
  Building2,
  Video,
} from "lucide-react";
import { useDataStore } from "../../store/useDataStore";
import { useAppStore, type RecentSearchItem } from "../../store/useAppStore";
import {
  MAX_SESSION_QUEUE_COURSES,
  useSessionQueueStore,
} from "../../store/useSessionQueueStore";
import { useAppNavigation } from "../../hooks/useDerivedData";
import {
  prefetchPlayerDetail,
  cancelPrefetchPlayerDetail,
  prefetchCourseDetail,
  cancelPrefetchCourseDetail,
} from "../../hooks/useASRData";
import { Z_LAYERS } from "../../lib/z-layers";
import { OverlayBackdrop } from "./OverlayBackdrop";
import {
  ACTIVE_SEASON_LABEL,
  cn,
  createSlug,
  formatLocation,
  getCombinedFlags,
  getCourseRating,
  getCourseTierConfig,
  normalizeDivisionParam,
  normalizeForSearch,
  normalizeName,
  rankSearchMatch,
} from "../../lib/asr-utils";
import { getRequiredCoursesForDivision } from "../../lib/asr-simulation";
import {
  buildIndexedSearchLocations,
  createSingleCharPrefixMatcher,
  evaluateVideoLabSearchIntent,
  filterAndRankSearchCourses,
  filterAndRankSearchLocations,
  filterAndRankSearchPlayers,
  filterAndRankSearchSetters,
  pickSuggestedSearchCourses,
} from "./search-engine";
import { preloadRouteChunk } from "../../lib/route-preload";
import { ASREmptyState } from "./ASREmptyState";
import {
  useModalBehavior,
  consumeModalHistorySlotForNavigation,
} from "../../hooks/useModalBehavior";
import type {
  CourseData,
  PlayerProfile,
  SearchLocationItem,
  SetterProfile,
  TeamProfile,
} from "../../types";

interface CommandItem {
  id: string;
  section: string;
  label: string;
  meta?: string;
  icon: React.ReactNode;
  onSelect: () => void;
  onMapJump?: () => void;
  prefetchPlayerKey?: string;
  prefetchCourseName?: string;
  prefetchRouteKey?: string;
  secondaryAction?: {
    label: string;
    icon: React.ReactNode;
    active?: boolean;
    onClick: () => void;
  };
  tertiaryAction?: {
    label: string;
    icon: React.ReactNode;
    onClick: () => void;
  };
}

function prefixEntityFlags(label: string, entityOrFlag?: unknown): string {
  const cleanLabel = String(label || "").trim();
  if (!cleanLabel) return "";
  const flags =
    typeof entityOrFlag === "string"
      ? entityOrFlag.trim()
      : entityOrFlag && typeof entityOrFlag === "object"
        ? getCombinedFlags(entityOrFlag as Record<string, unknown>).trim()
        : "";
  if (!flags || cleanLabel.startsWith(flags)) return cleanLabel;
  return `${flags} ${cleanLabel}`;
}

export const ASRGlobalSearch = React.memo(
  ({ theme }: { theme: "light" | "dark" }) => {
    const isSearchOpen = useAppStore((s) => s.isSearchOpen);
    const setIsSearchOpen = useAppStore((s) => s.setIsSearchOpen);
    const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);
    const setPinnedPlayerKey = useAppStore((s) => s.setPinnedPlayerKey);
    const recentSearchItems = useAppStore((s) => s.recentSearchItems);
    const addRecentSearchItem = useAppStore((s) => s.addRecentSearchItem);
    const clearRecentSearches = useAppStore((s) => s.clearRecentSearches);
    const setIsSubmitModalOpen = useAppStore((s) => s.setIsSubmitModalOpen);
    const setMapFilterMode = useAppStore((s) => s.setMapFilterMode);
    const setActiveCourseId = useAppStore((s) => s.setActiveCourseId);
    const setPendingMapFocus = useAppStore((s) => s.setPendingMapFocus);
    const userLocation = useAppStore((s) => s.userLocation);
    const queuedCourses = useSessionQueueStore((s) => s.queuedCourses);
    const toggleCourseInQueue = useSessionQueueStore((s) => s.toggleCourse);
    const lastCapRejectedAt = useSessionQueueStore((s) => s.lastCapRejectedAt);
    const queuedCourseSet = useMemo(
      () => new Set(queuedCourses.map((n) => String(n || "").trim().toUpperCase())),
      [queuedCourses],
    );
    const listboxId = useId();

    const cMet = useDataStore((s) => s.cMet);
    const atPerfs = useDataStore((s) => s.atPerfs);
    const lbAT = useDataStore((s) => s.lbAT);
    const masterCourseList = useDataStore((s) => s.masterCourseList);
    const precomputedLocations = useDataStore((s) => s.searchLocations);
    const playerList_M_AT = useDataStore((s) => s.playerList_M_AT);
    const playerList_F_AT = useDataStore((s) => s.playerList_F_AT);
    const playerList_M_2026 = useDataStore((s) => s.playerList_M_2026);
    const playerList_F_2026 = useDataStore((s) => s.playerList_F_2026);
    const settersList = useDataStore((s) => s.settersList);
    const teamsAggregated = useDataStore((s) => s.teamsAggregated);

    const { navigateToEntity } = useAppNavigation();
    const navigate = useNavigate();
    const location = useLocation();

    const [query, setQuery] = useState("");
    const deferredQuery = useDeferredValue(query);
    const [activeIndex, setActiveIndex] = useState(0);
    const [showCapNotice, setShowCapNotice] = useState(false);
    const prevCapRejectedRef = useRef(lastCapRejectedAt);

    const dialogRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLDivElement>(null);

    const handleClose = useCallback(() => {
      setIsSearchOpen(false);
      setQuery("");
      setActiveIndex(0);
      setShowCapNotice(false);
    }, [setIsSearchOpen]);

    useEffect(() => {
      if (!isSearchOpen) {
        prevCapRejectedRef.current = lastCapRejectedAt;
        setShowCapNotice(false);
        return;
      }
      if (
        lastCapRejectedAt > 0 &&
        lastCapRejectedAt !== prevCapRejectedRef.current
      ) {
        prevCapRejectedRef.current = lastCapRejectedAt;
        setShowCapNotice(true);
        const timer = window.setTimeout(() => {
          setShowCapNotice(false);
        }, 3500);
        return () => window.clearTimeout(timer);
      }
    }, [isSearchOpen, lastCapRejectedAt]);

    useModalBehavior(isSearchOpen, handleClose, dialogRef, {
      enableBackClose: true,
    });

    const navigateFromSearch = useCallback(
      (to: string, opts?: { state?: unknown; replace?: boolean }) => {
        const consumed = consumeModalHistorySlotForNavigation();
        handleClose();
        navigate(to, {
          ...opts,
          replace: Boolean(opts?.replace || consumed),
        });
      },
      [handleClose, navigate],
    );

    useEffect(() => {
      if (!isSearchOpen || typeof window === "undefined") return;
      const vv = window.visualViewport;
      if (!vv) return;
      const updateViewportHeight = () => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        const rect = dialog.getBoundingClientRect();
        const topOffsetPx = Math.max(16, rect.top - vv.offsetTop);
        const maxH = Math.max(240, Math.floor(vv.height - topOffsetPx - 16));
        dialog.style.setProperty("--asr-search-max-h", `${maxH}px`);
      };
      updateViewportHeight();
      vv.addEventListener("resize", updateViewportHeight);
      vv.addEventListener("scroll", updateViewportHeight);
      return () => {
        vv.removeEventListener("resize", updateViewportHeight);
        vv.removeEventListener("scroll", updateViewportHeight);
      };
    }, [isSearchOpen]);

    useEffect(() => {
      if (isSearchOpen) {
        setActiveIndex(0);
        const timer = window.setTimeout(() => {
          inputRef.current?.focus({ preventScroll: true });
        }, 20);
        return () => window.clearTimeout(timer);
      }
    }, [isSearchOpen]);

    const allPlayers = useMemo(() => {
      const seen = new Set<string>();
      const out: PlayerProfile[] = [];
      for (const p of [...(playerList_M_AT || []), ...(playerList_F_AT || [])]) {
        if (!p || p.isDivider) continue;
        const key = p.pKey || p.name;
        if (key && !seen.has(key)) {
          seen.add(key);
          out.push(p);
        }
      }
      return out;
    }, [playerList_M_AT, playerList_F_AT]);

    const pinnedPlayer = useMemo(() => {
      if (!pinnedPlayerKey) return null;
      return (
        allPlayers.find(
          (p) => p.pKey === pinnedPlayerKey || p.name === pinnedPlayerKey,
        ) || null
      );
    }, [allPlayers, pinnedPlayerKey]);

    const activeSeason: "all-time" | "2026" = useMemo(() => {
      const sp = new URLSearchParams(location.search);
      const ev = sp.get("eventType");
      const md = sp.get("mode");
      return normalizeDivisionParam(ev) === "2026" ||
        (!ev && normalizeDivisionParam(md) === "2026")
        ? "2026"
        : "all-time";
    }, [location.search]);

    const pinnedSeasonPlayer = useMemo(() => {
      if (!pinnedPlayerKey || activeSeason !== "2026") return null;
      const pool2026 = [...(playerList_M_2026 || []), ...(playerList_F_2026 || [])];
      return (
        pool2026.find(
          (p) =>
            p &&
            !p.isDivider &&
            (p.pKey === pinnedPlayerKey || p.name === pinnedPlayerKey),
        ) || null
      );
    }, [pinnedPlayerKey, activeSeason, playerList_M_2026, playerList_F_2026]);

    const indexedLocations = useMemo<SearchLocationItem[]>(
      () => buildIndexedSearchLocations(masterCourseList, precomputedLocations),
      [precomputedLocations, masterCourseList],
    );

    const selectEntity = useCallback(
      (
        type:
          | "player"
          | "course"
          | "setter"
          | "team"
          | "gym"
          | "region"
          | "location",
        data: Record<string, unknown>,
        recentMeta?: RecentSearchItem,
      ) => {
        if (recentMeta) {
          addRecentSearchItem(recentMeta);
        }
        handleClose();
        navigateToEntity(type, data);
      },
      [addRecentSearchItem, handleClose, navigateToEntity],
    );

    const flyToCourseOnMap = useCallback(
      (c: CourseData) => {
        const courseFlag = getCombinedFlags(c).trim() || c.flag;
        addRecentSearchItem({
          type: "course",
          name: c.name,
          flag: courseFlag,
        });
        setActiveCourseId(c.name);
        if (c.parsedCoords) {
          setPendingMapFocus({ coords: c.parsedCoords });
          navigateFromSearch(
            activeSeason === "2026" ? "/courses?eventType=2026" : "/courses",
          );
        } else {
          const seasonSuffix =
            activeSeason === "2026" ? "&eventType=2026" : "";
          navigateFromSearch(
            `/courses?q=${encodeURIComponent(c.name)}${seasonSuffix}`,
          );
        }
      },
      [
        activeSeason,
        addRecentSearchItem,
        setActiveCourseId,
        setPendingMapFocus,
        navigateFromSearch,
      ],
    );

    const buildCourseCircuitAction = useCallback(
      (courseName: string): NonNullable<CommandItem["secondaryAction"]> => {
        const upper = String(courseName || "").trim().toUpperCase();
        const isQueued = Boolean(upper && queuedCourseSet.has(upper));
        return {
          label: isQueued
            ? `Remove ${courseName} from session circuit`
            : `Add ${courseName} to session circuit`,
          active: isQueued,
          icon: isQueued ? <Check size={15} strokeWidth={2.5} /> : <Plus size={15} />,
          onClick: () => {
            toggleCourseInQueue(courseName);
          },
        };
      },
      [queuedCourseSet, toggleCourseInQueue],
    );

    const items = useMemo<CommandItem[]>(() => {
      const trimmed = deferredQuery.trim();
      const out: CommandItem[] = [];

      if (!trimmed) {
        // 1. Pinned Athlete + Quick Actions
        if (pinnedPlayer) {
          const pinnedNormKey = normalizeName(
            pinnedPlayer.pKey || pinnedPlayer.name,
          );
          const activePinnedCourses =
            activeSeason === "2026"
              ? pinnedSeasonPlayer?.courses || 0
              : pinnedPlayer.courses || 0;
          const activePinnedRating =
            activeSeason === "2026"
              ? Number(pinnedSeasonPlayer?.rating || 0)
              : Number(pinnedPlayer.rating || 0);
          const seasonSuffix =
            activeSeason === "2026" ? "&eventType=2026" : "";
          const pinnedFlags = getCombinedFlags(pinnedPlayer).trim();
          out.push({
            id: `pinned-${pinnedPlayer.pKey || pinnedPlayer.name}`,
            section: "Pinned Profile",
            label: prefixEntityFlags(pinnedPlayer.name, pinnedFlags),
            meta: `${activePinnedRating.toFixed(2)} LQ / ${activePinnedCourses} ${activeSeason === "2026" ? `${ACTIVE_SEASON_LABEL} ` : ""}courses`,
            icon: <Pin size={15} className="text-orange-500" />,
            prefetchPlayerKey: pinnedNormKey,
            onSelect: () =>
              selectEntity(
                "player",
                pinnedPlayer as unknown as Record<string, unknown>,
                {
                  type: "player",
                  name: pinnedPlayer.name,
                  pKey: pinnedPlayer.pKey,
                  flag: pinnedFlags || pinnedPlayer.flag,
                },
              ),
          });
          const requiredCourses = getRequiredCoursesForDivision(
            pinnedPlayer.gender === "F" ? "F" : "M",
            activeSeason,
          );
          const isQualifiedForBoost = activePinnedCourses >= requiredCourses;
          if (isQualifiedForBoost) {
            out.push({
              id: "pinned-boost-map",
              section: "Pinned Profile",
              label: "My LQ boost map",
              meta: `Courses to raise ${pinnedPlayer.name}'s ${activeSeason === "2026" ? `${ACTIVE_SEASON_LABEL} ` : ""}average`,
              icon: <TrendingUp size={15} className="text-amber-500" />,
              prefetchPlayerKey: pinnedNormKey,
              onSelect: () => {
                setMapFilterMode("boost");
                navigateFromSearch(`/courses?filter=boost${seasonSuffix}`);
              },
            });
          } else {
            const needed = Math.max(1, requiredCourses - activePinnedCourses);
            out.push({
              id: "pinned-unrun-map",
              section: "Pinned Profile",
              label: "Find unrun courses",
              meta: `Log ${needed} more ${activeSeason === "2026" ? `${ACTIVE_SEASON_LABEL} ` : ""}course${needed === 1 ? "" : "s"} to qualify`,
              icon: <MapIcon size={15} className="text-emerald-500" />,
              prefetchPlayerKey: pinnedNormKey,
              onSelect: () => {
                setMapFilterMode("unrun");
                navigateFromSearch(`/courses?filter=unrun${seasonSuffix}`);
              },
            });
          }
          out.push({
            id: "pinned-compare",
            section: "Pinned Profile",
            label: "H2H matchup",
            meta: `Head-to-head comparison for ${pinnedPlayer.name}`,
            icon: <ArrowLeftRight size={15} className="text-orange-500" />,
            prefetchPlayerKey: pinnedNormKey,
            onSelect: () => {
              const slug = encodeURIComponent(createSlug(pinnedPlayer.name));
              const targetPath = `/players/${slug}`;
              const params = new URLSearchParams();
              if (activeSeason === "2026") params.set("eventType", "2026");
              params.set("compare", "open");
              const isAlreadyOnPlayer = location.pathname === targetPath;
              if (isAlreadyOnPlayer) {
                navigateFromSearch(`${targetPath}?${params.toString()}`, {
                  replace: true,
                  state: location.state,
                });
              } else {
                const stateObj = location.state as {
                  backgroundLocation?: typeof location;
                  customIdx?: number;
                } | null;
                const isAlreadyInModal = Boolean(stateObj?.backgroundLocation);
                const prevIdx = stateObj?.customIdx || 0;
                navigateFromSearch(`${targetPath}?${params.toString()}`, {
                  state: { backgroundLocation: location, customIdx: prevIdx + 1 },
                  replace: isAlreadyInModal,
                });
              }
            },
          });
        }

        // 2. Recent Searches
        recentSearchItems.forEach((recent, idx) => {
          const isRecentCourse = recent.type === "course";
          const recentCourseKey = isRecentCourse
            ? (recent.name || "").trim().toUpperCase()
            : "";
          const foundRecentCourse = isRecentCourse
            ? cMet[recentCourseKey] ||
              masterCourseList.find(
                (c: CourseData) =>
                  c.name.trim().toUpperCase() === recentCourseKey,
              )
            : undefined;
          const recentMeta = isRecentCourse
            ? foundRecentCourse
              ? formatLocation(foundRecentCourse)
              : "COURSE"
            : recent.type.toUpperCase();

          const recentPlayer =
            recent.type === "player"
              ? allPlayers.find(
                  (p) =>
                    (recent.pKey && p.pKey === recent.pKey) ||
                    p.name === recent.name,
                )
              : undefined;
          const recentSetter =
            recent.type === "setter"
              ? settersList.find((s: SetterProfile) => s.name === recent.name)
              : undefined;
          const resolvedRecentFlags =
            (foundRecentCourse && getCombinedFlags(foundRecentCourse).trim()) ||
            (recentPlayer && getCombinedFlags(recentPlayer).trim()) ||
            (recentSetter && getCombinedFlags(recentSetter).trim()) ||
            (recent.flag || "").trim();

          out.push({
            id: `recent-${idx}-${recent.type}-${recent.name}`,
            section: "Recent",
            label: prefixEntityFlags(recent.name, resolvedRecentFlags),
            meta: recentMeta,
            icon: isRecentCourse ? (
              <MapPin
                size={15}
                className="opacity-75 group-hover:text-orange-500 transition-colors"
              />
            ) : (
              <Clock size={15} className="opacity-55" />
            ),
            prefetchPlayerKey:
              recent.type === "player" || recent.type === "setter"
                ? normalizeName(recent.pKey || recent.name)
                : undefined,
            prefetchCourseName: isRecentCourse ? recent.name : undefined,
            onMapJump:
              isRecentCourse && foundRecentCourse
                ? () => flyToCourseOnMap(foundRecentCourse)
                : undefined,
            secondaryAction: isRecentCourse
              ? buildCourseCircuitAction(foundRecentCourse?.name || recent.name)
              : undefined,
            tertiaryAction:
              isRecentCourse && foundRecentCourse
                ? {
                    label: `View ${foundRecentCourse.name} on map`,
                    icon: <MapIcon size={14} />,
                    onClick: () => flyToCourseOnMap(foundRecentCourse),
                  }
                : undefined,
            onSelect: () => {
              if (recent.type === "player") {
                const found = allPlayers.find(
                  (p) =>
                    (recent.pKey && p.pKey === recent.pKey) ||
                    p.name === recent.name,
                );
                selectEntity(
                  "player",
                  (found || {
                    name: recent.name,
                    pKey: recent.pKey,
                  }) as unknown as Record<string, unknown>,
                );
              } else if (isRecentCourse) {
                selectEntity(
                  "course",
                  (foundRecentCourse || {
                    name: recent.name,
                  }) as unknown as Record<string, unknown>,
                );
              } else if (recent.type === "setter") {
                const found = settersList.find(
                  (s: SetterProfile) => s.name === recent.name,
                );
                selectEntity(
                  "setter",
                  (found || { name: recent.name }) as unknown as Record<
                    string,
                    unknown
                  >,
                );
              } else if (recent.type === "location") {
                const found = indexedLocations.find(
                  (l) => l.name === recent.name,
                );
                selectEntity("region", {
                  name: found?.name || recent.name,
                  city: found?.city,
                  stateProv: found?.stateProv,
                  country: found?.country,
                  flag: found?.flag || recent.flag,
                });
              } else {
                const gymsArr = teamsAggregated?.gyms?.allTime || [];
                const teamsArr = teamsAggregated?.teams?.allTime || [];
                const found = [...gymsArr, ...teamsArr].find(
                  (t: TeamProfile) => t.name === recent.name,
                );
                selectEntity(
                  recent.type === "gym" ? "gym" : "team",
                  (found || {
                    name: recent.name,
                    category: recent.type === "gym" ? "gyms" : "teams",
                  }) as unknown as Record<string, unknown>,
                );
              }
            },
          });
        });

        // 3. Quick Jumps
        const courseCount = masterCourseList.length;
        const jumps: CommandItem[] = [
          {
            id: "jump-home",
            section: "Quick jumps",
            label: "Home",
            meta: "Daily featured & live ticker",
            icon: <Home size={15} className="opacity-65" />,
            prefetchRouteKey: "home",
            onSelect: () => {
              navigateFromSearch("/");
            },
          },
          {
            id: "jump-courses",
            section: "Quick jumps",
            label: "Map",
            meta: `${courseCount} outdoor speed courses`,
            icon: <MapIcon size={15} className="opacity-65" />,
            prefetchRouteKey: "courses",
            onSelect: () => {
              navigateFromSearch("/courses");
            },
          },
          {
            id: "jump-rankings",
            section: "Quick jumps",
            label: "Stats",
            meta: "Players, setters, teams, & Hall of Fame",
            icon: <Trophy size={15} className="opacity-65" />,
            prefetchRouteKey: "rankings",
            onSelect: () => {
              navigateFromSearch("/rankings");
            },
          },
          {
            id: "jump-setters",
            section: "Quick jumps",
            label: "Setters",
            meta: `${settersList.length} verified course setters`,
            icon: <Waypoints size={15} className="text-amber-500" />,
            prefetchRouteKey: "rankings",
            onSelect: () => {
              navigateFromSearch("/rankings?mode=setters");
            },
          },
          {
            id: "jump-groups",
            section: "Quick jumps",
            label: "Teams",
            meta: `${teamsAggregated?.teams?.allTime?.length || 0} teams / ${teamsAggregated?.gyms?.allTime?.length || 0} gyms ranked by points`,
            icon: <Users size={15} className="text-indigo-400" />,
            prefetchRouteKey: "rankings",
            onSelect: () => {
              navigateFromSearch("/rankings?mode=teams");
            },
          },
          {
            id: "jump-hof",
            section: "Quick jumps",
            label: "HOF",
            meta: "All-time milestones, streaks, & country medals",
            icon: <Trophy size={15} className="text-orange-500" />,
            prefetchRouteKey: "hof",
            onSelect: () => {
              navigateFromSearch("/rankings?mode=hof");
            },
          },
          {
            id: "jump-video-lab",
            section: "Quick jumps",
            label: "ASR Video Lab",
            meta: "Stopwatch, run compare, & checkpoint overlays",
            icon: <Video size={15} className="text-emerald-500" />,
            prefetchRouteKey: "lab",
            onSelect: () => {
              navigateFromSearch("/lab");
            },
          },
          {
            id: "jump-submit",
            section: "Quick jumps",
            label: "Submit",
            meta: "Upload raw video proof or set a new course",
            icon: <Plus size={15} className="text-zinc-800 dark:text-white" />,
            prefetchRouteKey: "submit",
            onSelect: () => {
              handleClose();
              setIsSubmitModalOpen(true);
            },
          },
        ];
        out.push(...jumps);

        // 4. Smart Course Quick Start (Pinned LQ boosts first, else local macro-region, else global)
        const { boostCourses, pickedCourses, sectionTitle } =
          pickSuggestedSearchCourses({
            masterCourseList,
            pinnedPlayer,
            atPerfs,
            lbAT,
            cMet,
            userLocation,
          });
        boostCourses.forEach(({ course: c, realisticLqGain }) => {
          const cFlag = getCombinedFlags(c).trim() || c.flag;
          out.push({
            id: `boost-course-${c.name}`,
            section: "Suggested courses",
            label: prefixEntityFlags(c.name, cFlag),
            meta: `+${realisticLqGain.toFixed(2)} LQ upside${c.city ? ` / ${c.city}` : ""}`,
            icon: <TrendingUp size={15} className="text-amber-500" />,
            prefetchCourseName: c.name,
            onMapJump: () => flyToCourseOnMap(c),
            secondaryAction: buildCourseCircuitAction(c.name),
            tertiaryAction: {
              label: `View ${c.name} on map`,
              icon: <MapIcon size={14} />,
              onClick: () => flyToCourseOnMap(c),
            },
            onSelect: () =>
              selectEntity(
                "course",
                c as unknown as Record<string, unknown>,
                { type: "course", name: c.name, flag: cFlag },
              ),
          });
        });
        pickedCourses.forEach((c) => {
          const cFlag = getCombinedFlags(c).trim() || c.flag;
          out.push({
            id: `popular-course-${c.name}`,
            section: sectionTitle,
            label: prefixEntityFlags(c.name, cFlag),
            meta: `${c.totalAllTimeRuns || 0} runs${c.city ? ` / ${c.city}` : ""}`,
            icon: <MapPin size={15} className="text-orange-500" />,
            prefetchCourseName: c.name,
            onMapJump: () => flyToCourseOnMap(c),
            secondaryAction: buildCourseCircuitAction(c.name),
            tertiaryAction: {
              label: `View ${c.name} on map`,
              icon: <MapIcon size={14} />,
              onClick: () => flyToCourseOnMap(c),
            },
            onSelect: () =>
              selectEntity(
                "course",
                c as unknown as Record<string, unknown>,
                { type: "course", name: c.name, flag: cFlag },
              ),
          });
        });

        return out;
      }

      const q = normalizeForSearch(trimmed);
      const searchTerms = q.split(/[\s,]+/).filter(Boolean);
      if (searchTerms.length === 0) return out;
      const isSingleChar = q.length === 1;
      const matchesSingleCharPrefix = createSingleCharPrefixMatcher(q);

      const { matchesVideoLab, videoLabIsPrimaryIntent } =
        evaluateVideoLabSearchIntent(searchTerms, isSingleChar);
      const videoLabCommandItem: CommandItem = {
        id: "jump-video-lab",
        section: "Quick jumps",
        label: "ASR Video Lab",
        meta: "Stopwatch, run compare, & checkpoint overlays",
        icon: <Video size={15} className="text-emerald-500" />,
        prefetchRouteKey: "lab",
        onSelect: () => {
          navigateFromSearch("/lab");
        },
      };

      if (videoLabIsPrimaryIntent) {
        out.push(videoLabCommandItem);
      }

      // Locations (ranked by match tier, then course count)
      filterAndRankSearchLocations(indexedLocations, q, searchTerms, isSingleChar)
        .slice(0, 6)
        .forEach((l) => {
          out.push({
            id: `loc-${l.name}`,
            section: "Locations",
            label: prefixEntityFlags(l.name, l.flag),
            meta: `${l.courseCount} ${l.courseCount === 1 ? "course" : "courses"} / open region hub`,
            icon: <Globe size={15} className="text-emerald-500" />,
            onSelect: () =>
              selectEntity(
                "region",
                {
                  name: l.name,
                  city: l.city,
                  stateProv: l.stateProv,
                  country: l.country,
                  flag: l.flag,
                },
                { type: "location", name: l.name, flag: l.flag },
              ),
            onMapJump: () => {
              addRecentSearchItem({
                type: "location",
                name: l.name,
                flag: l.flag,
              });
              const params = new URLSearchParams();
              if (l.city) params.set("city", l.city);
              if (l.country) params.set("country", l.country);
              if (!l.city && !l.country) params.set("q", l.name);
              if (activeSeason === "2026") params.set("eventType", "2026");
              navigateFromSearch(`/courses?${params.toString()}`);
            },
            secondaryAction: {
              label: `Filter course map to ${l.name}`,
              icon: <MapIcon size={14} />,
              onClick: () => {
                addRecentSearchItem({
                  type: "location",
                  name: l.name,
                  flag: l.flag,
                });
                const params = new URLSearchParams();
                if (l.city) params.set("city", l.city);
                if (l.country) params.set("country", l.country);
                if (!l.city && !l.country) params.set("q", l.name);
                if (activeSeason === "2026") params.set("eventType", "2026");
                navigateFromSearch(`/courses?${params.toString()}`);
              },
            },
          });
        });

      // Courses (ranked by match tier, then runs)
      const matchedCourses = filterAndRankSearchCourses(
        masterCourseList,
        q,
        searchTerms,
        isSingleChar,
      );

      matchedCourses.slice(0, 10).forEach((c) => {
        const lvl = getCourseRating(c);
        const tier = getCourseTierConfig(lvl);
        const cFlag = getCombinedFlags(c).trim() || c.flag;
        const metaParts = [
          lvl > 0 ? `LVL ${lvl} ${tier.tierName}` : null,
          `${c.totalAllTimeRuns || 0} runs`,
          c.city || null,
        ].filter(Boolean);
        out.push({
          id: `course-${c.name}`,
          section: "Courses",
          label: prefixEntityFlags(c.name, cFlag),
          meta: metaParts.join(" / "),
          icon: <MapPin size={15} className="text-orange-500" />,
          prefetchCourseName: c.name,
          onMapJump: () => flyToCourseOnMap(c),
          secondaryAction: buildCourseCircuitAction(c.name),
          tertiaryAction: {
            label: `View ${c.name} on map`,
            icon: <MapIcon size={14} />,
            onClick: () => flyToCourseOnMap(c),
          },
          onSelect: () =>
            selectEntity(
              "course",
              c as unknown as Record<string, unknown>,
              { type: "course", name: c.name, flag: cFlag },
            ),
        });
      });

      if (matchedCourses.length > 10) {
        const seasonSuffix = activeSeason === "2026" ? "&eventType=2026" : "";
        out.push({
          id: `course-overflow-${q}`,
          section: "Courses",
          label: `View all ${matchedCourses.length} matching courses on map`,
          meta: `Filter map by "${trimmed}"`,
          icon: <MapIcon size={15} className="text-orange-500" />,
          onSelect: () => {
            navigateFromSearch(
              `/courses?q=${encodeURIComponent(trimmed)}${seasonSuffix}`,
            );
          },
        });
      }

      // Players (ranked by match tier, then LQ rating)
      const matchedPlayers = filterAndRankSearchPlayers(
        allPlayers,
        q,
        searchTerms,
        isSingleChar,
      );

      matchedPlayers.slice(0, 10).forEach((p) => {
        const pNormKey = p.pKey || normalizeName(p.name);
        const pFlags = getCombinedFlags(p).trim() || p.flag;
        const isRowPinned = Boolean(
          pinnedPlayerKey &&
            (pinnedPlayerKey === p.pKey || pinnedPlayerKey === pNormKey),
        );
        out.push({
          id: `player-${p.pKey || p.name}`,
          section: "Players",
          label: prefixEntityFlags(p.name, pFlags),
          meta: `${Number(p.rating || 0).toFixed(2)} LQ / ${p.runs || 0} runs`,
          icon: <User size={15} className="text-orange-400" />,
          prefetchPlayerKey: normalizeName(p.pKey || p.name),
          onSelect: () =>
            selectEntity(
              "player",
              p as unknown as Record<string, unknown>,
              {
                type: "player",
                name: p.name,
                pKey: p.pKey,
                flag: pFlags,
              },
            ),
          secondaryAction: {
            label: isRowPinned ? `Unpin ${p.name}` : `Pin ${p.name}`,
            active: isRowPinned,
            icon: (
              <Pin
                size={14}
                className={isRowPinned ? "fill-orange-500 text-orange-500" : ""}
              />
            ),
            onClick: () => {
              setPinnedPlayerKey(
                isRowPinned ? null : pNormKey,
                p.gender === "F" ? "F" : "M",
              );
            },
          },
          tertiaryAction: {
            label: `Head-to-head (H2H): ${p.name}`,
            icon: <ArrowLeftRight size={14} />,
            onClick: () => {
              addRecentSearchItem({
                type: "player",
                name: p.name,
                pKey: p.pKey,
                flag: pFlags,
              });
              const slug = encodeURIComponent(createSlug(p.name));
              const compareTarget =
                pinnedPlayer && !isRowPinned
                  ? createSlug(pinnedPlayer.name)
                  : "open";
              const stateObj = location.state as {
                backgroundLocation?: typeof location;
                customIdx?: number;
              } | null;
              const isAlreadyInModal = Boolean(stateObj?.backgroundLocation);
              const prevIdx = stateObj?.customIdx || 0;
              const h2hParams = new URLSearchParams();
              if (activeSeason === "2026") h2hParams.set("eventType", "2026");
              h2hParams.set("compare", compareTarget);
              navigateFromSearch(`/players/${slug}?${h2hParams.toString()}`, {
                state: { backgroundLocation: location, customIdx: prevIdx + 1 },
                replace: isAlreadyInModal,
              });
            },
          },
        });
      });

      if (matchedPlayers.length > 10) {
        const seasonSuffix = activeSeason === "2026" ? "&eventType=2026" : "";
        out.push({
          id: `player-overflow-${q}`,
          section: "Players",
          label: `View all ${matchedPlayers.length} matching players in stats`,
          meta: `Filter stats by "${trimmed}"`,
          icon: <Users size={15} className="text-orange-400" />,
          onSelect: () => {
            navigateFromSearch(
              `/rankings?q=${encodeURIComponent(trimmed)}${seasonSuffix}`,
            );
          },
        });
      }

      // Setters (ranked by match tier, then impact)
      filterAndRankSearchSetters(settersList, q, searchTerms, isSingleChar)
        .slice(0, 5)
        .forEach((s) => {
          const sFlags = getCombinedFlags(s).trim();
          out.push({
            id: `setter-${s.pKey || s.name}`,
            section: "Setters",
            label: prefixEntityFlags(s.name, sFlags),
            meta: `${s.sets || 0} sets / ${s.impact || 0} impact`,
            icon: <Waypoints size={15} className="text-amber-500" />,
            prefetchPlayerKey: normalizeName(s.pKey || s.name),
            onSelect: () =>
              selectEntity(
                "setter",
                s as unknown as Record<string, unknown>,
                {
                  type: "setter",
                  name: s.name,
                  pKey: s.pKey,
                  flag: sFlags || undefined,
                },
              ),
          });
        });

      // Gyms & Teams (ranked by match tier, then pts)
      const gymsArr = teamsAggregated?.gyms?.allTime || [];
      const teamsArr = teamsAggregated?.teams?.allTime || [];
      [...gymsArr, ...teamsArr]
        .filter((t) => {
          if (isSingleChar) return matchesSingleCharPrefix(t.name);
          const key = t.searchKey || normalizeForSearch(t.name);
          return searchTerms.every((term) => key.includes(term));
        })
        .sort((a, b) => {
          const ra = rankSearchMatch(q, a.name, a.searchKey);
          const rb = rankSearchMatch(q, b.name, b.searchKey);
          if (rb !== ra) return rb - ra;
          return Number(b.pts || 0) - Number(a.pts || 0);
        })
        .slice(0, 8)
        .forEach((t) => {
          const isGym = t.category === "gyms";
          const tFlags = getCombinedFlags(t).trim() || t.flag;
          out.push({
            id: `team-${t.category || "team"}-${t.name}`,
            section: isGym ? "Gyms" : "Teams",
            label: prefixEntityFlags(t.name, tFlags),
            meta: `${Number(t.pts || 0).toFixed(2)} PTS`,
            icon: isGym ? (
              <Building2 size={15} className="text-orange-400" />
            ) : (
              <Users size={15} className="text-indigo-400" />
            ),
            onSelect: () =>
              selectEntity(
                isGym ? "gym" : "team",
                t as unknown as Record<string, unknown>,
                { type: isGym ? "gym" : "team", name: t.name, flag: tFlags },
              ),
          });
        });

      if (matchesVideoLab && !videoLabIsPrimaryIntent) {
        out.push(videoLabCommandItem);
      }

      return out;
    }, [
      deferredQuery,
      pinnedPlayer,
      pinnedSeasonPlayer,
      activeSeason,
      recentSearchItems,
      allPlayers,
      cMet,
      atPerfs,
      lbAT,
      userLocation,
      masterCourseList,
      settersList,
      teamsAggregated,
      indexedLocations,
      selectEntity,
      addRecentSearchItem,
      handleClose,
      location,
      navigateFromSearch,
      flyToCourseOnMap,
      buildCourseCircuitAction,
      pinnedPlayerKey,
      setPinnedPlayerKey,
      setIsSubmitModalOpen,
      setMapFilterMode,
    ]);

    useEffect(() => {
      setActiveIndex(0);
    }, [deferredQuery]);

    // Group flat items by section for clean visual headers while preserving flat keyboard index
    const grouped = useMemo(() => {
      const map = new Map<
        string,
        Array<{ item: CommandItem; flatIndex: number }>
      >();
      items.forEach((item, flatIndex) => {
        const list = map.get(item.section);
        if (list) list.push({ item, flatIndex });
        else map.set(item.section, [{ item, flatIndex }]);
      });
      return Array.from(map.entries()).map(([name, rows]) => ({ name, rows }));
    }, [items]);

    const lastNavWasKeyboardRef = useRef(false);

    useEffect(() => {
      const currentItem = items[activeIndex];
      if (currentItem?.prefetchPlayerKey) {
        prefetchPlayerDetail(currentItem.prefetchPlayerKey);
      }
      if (currentItem?.prefetchCourseName) {
        prefetchCourseDetail(currentItem.prefetchCourseName);
      }
      if (currentItem?.prefetchRouteKey) {
        preloadRouteChunk(currentItem.prefetchRouteKey);
      }
      if (lastNavWasKeyboardRef.current) {
        lastNavWasKeyboardRef.current = false;
        const container = listRef.current;
        if (container) {
          const activeEl = container.querySelector<HTMLElement>(
            `[data-cmd-idx="${activeIndex}"]`,
          );
          if (activeEl) {
            activeEl.scrollIntoView({ block: "nearest" });
          }
        }
      }
      return () => {
        if (currentItem?.prefetchPlayerKey) {
          cancelPrefetchPlayerDetail(currentItem.prefetchPlayerKey);
        }
        if (currentItem?.prefetchCourseName) {
          cancelPrefetchCourseDetail(currentItem.prefetchCourseName);
        }
      };
    }, [activeIndex, items]);

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (items.length > 0) {
          lastNavWasKeyboardRef.current = true;
          setActiveIndex((prev) => (prev + 1) % items.length);
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (items.length > 0) {
          lastNavWasKeyboardRef.current = true;
          setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
        }
      } else if (e.key === "Enter") {
        e.preventDefault();
        const chosen = items[activeIndex];
        if (!chosen) return;
        if ((e.metaKey || e.ctrlKey) && chosen.onMapJump) {
          chosen.onMapJump();
        } else {
          chosen.onSelect();
        }
      } else if (e.key === "Escape" && query.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        setQuery("");
        setActiveIndex(0);
      }
    };

    if (!isSearchOpen) return null;

    const searchDialog = (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Global search"
        data-asr-no-page-zoom="true"
        className={cn(
          "fixed inset-0 flex items-start justify-center pt-[max(4rem,10vh,calc(var(--safe-top)+0.75rem))] sm:pt-[max(12vh,calc(var(--safe-top)+0.75rem))] px-3 sm:px-6 pb-6 pointer-events-auto",
          Z_LAYERS.GLOBAL_SEARCH,
        )}
      >
        <OverlayBackdrop onClick={handleClose} tone="medium" />

        <div
          ref={dialogRef}
          tabIndex={-1}
          className={cn(
            "relative z-10 w-full max-w-xl max-h-[min(75vh,var(--asr-search-max-h,75vh))] max-h-[min(75dvh,var(--asr-search-max-h,75dvh))] flex flex-col rounded-2xl border shadow-2xl overflow-hidden outline-none asr-dialog-in",
            theme === "dark"
              ? "bg-zinc-950 border-white/12 text-zinc-100"
              : "bg-white border-black/10 text-zinc-900",
          )}
        >
          {/* Search Input Row */}
          <div
            className={cn(
              "flex items-center gap-3 px-4 sm:px-5 py-3.5 border-b shrink-0",
              theme === "dark" ? "border-white/10" : "border-black/8",
            )}
          >
            <Search
              size={18}
              className="text-orange-500 shrink-0"
              strokeWidth={2.5}
            />
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={items.length > 0}
              aria-controls={listboxId}
              aria-activedescendant={
                items[activeIndex]
                  ? `${listboxId}-opt-${activeIndex}`
                  : undefined
              }
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="search Apex Speed Run..."
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              className={cn(
                "flex-1 bg-transparent outline-none text-[16px] font-medium placeholder:opacity-50",
                theme === "dark" ? "text-white" : "text-zinc-900",
              )}
            />
            {query ? (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  inputRef.current?.focus();
                }}
                aria-label="Clear search query"
                className={cn(
                  "min-w-[44px] min-h-[44px] -my-1 -mr-2 rounded-xl flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  theme === "dark"
                    ? "text-zinc-400 hover:text-white hover:bg-white/10"
                    : "text-zinc-500 hover:text-zinc-900 hover:bg-black/5",
                )}
              >
                <X size={16} />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close search"
                className={cn(
                  "sm:[@media(pointer:fine)]:hidden min-w-[44px] min-h-[44px] -my-1 -mr-2 rounded-xl flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  theme === "dark"
                    ? "text-zinc-500 hover:text-zinc-200 active:bg-white/10"
                    : "text-zinc-400 hover:text-zinc-800 active:bg-black/5",
                )}
              >
                <X size={17} strokeWidth={2} />
              </button>
            )}
          </div>

          {showCapNotice && (
            <div
              role="status"
              aria-live="polite"
              className={cn(
                "px-4 sm:px-5 py-2 border-b text-xs font-mono font-bold flex items-center justify-between gap-2 shrink-0",
                theme === "dark"
                  ? "bg-amber-500/15 border-amber-500/25 text-amber-300"
                  : "bg-amber-50 border-amber-200 text-amber-800",
              )}
            >
              <span>
                Session circuit full ({MAX_SESSION_QUEUE_COURSES}/
                {MAX_SESSION_QUEUE_COURSES} courses). Remove a stop first.
              </span>
              <button
                type="button"
                onClick={() => setShowCapNotice(false)}
                aria-label="Dismiss circuit limit notice"
                className="min-w-[32px] min-h-[32px] -my-1 -mr-1.5 rounded-lg flex items-center justify-center opacity-75 hover:opacity-100 cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {/* Results Body */}
          <div
            id={listboxId}
            role="listbox"
            aria-label="Search results"
            ref={listRef}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2 sm:p-3 space-y-3"
          >
            {grouped.length > 0 ? (
              grouped.map((sec) => (
                <div key={sec.name} role="group" aria-label={sec.name}>
                  <div className="flex items-center justify-between px-3 py-1.5">
                    <span className="text-[10px] font-black uppercase tracking-widest text-zinc-500">
                      {sec.name}
                    </span>
                    {sec.name === "Recent" && recentSearchItems.length > 0 && (
                      <button
                        type="button"
                        onClick={clearRecentSearches}
                        className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 hover:text-orange-500 transition-colors min-h-[44px] sm:min-h-[32px] px-2 rounded-md cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="space-y-0.5">
                    {sec.rows.map(({ item, flatIndex }) => {
                      const isActive = flatIndex === activeIndex;
                      return (
                        <div
                          key={item.id}
                          id={`${listboxId}-opt-${flatIndex}`}
                          role="option"
                          aria-selected={isActive}
                          data-cmd-idx={flatIndex}
                          onClick={item.onSelect}
                          onMouseEnter={() => {
                            lastNavWasKeyboardRef.current = false;
                            setActiveIndex(flatIndex);
                            if (item.prefetchPlayerKey) {
                              prefetchPlayerDetail(item.prefetchPlayerKey);
                            }
                            if (item.prefetchCourseName) {
                              prefetchCourseDetail(item.prefetchCourseName);
                            }
                            if (item.prefetchRouteKey) {
                              preloadRouteChunk(item.prefetchRouteKey);
                            }
                          }}
                          onMouseLeave={() => {
                            if (item.prefetchPlayerKey) {
                              cancelPrefetchPlayerDetail(item.prefetchPlayerKey);
                            }
                            if (item.prefetchCourseName) {
                              cancelPrefetchCourseDetail(item.prefetchCourseName);
                            }
                          }}
                          className={cn(
                            "group w-full min-h-[44px] flex items-center gap-1 rounded-xl transition-colors cursor-pointer",
                            isActive
                              ? theme === "dark"
                                ? "bg-orange-500/18 text-white"
                                : "bg-orange-500/10 text-zinc-950"
                              : theme === "dark"
                                ? "text-zinc-200 hover:bg-white/5"
                                : "text-zinc-800 hover:bg-black/5",
                          )}
                        >
                          <div className="flex-1 min-w-0 min-h-[44px] flex items-center gap-3 px-3 py-2 text-left">
                            <span className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 bg-current/[0.06]">
                              {item.icon}
                            </span>
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-bold truncate">
                                {item.label}
                              </div>
                              {item.meta && (
                                <div className="text-[11px] font-mono tabular-nums opacity-60 truncate">
                                  {item.meta}
                                </div>
                              )}
                            </div>
                            {!item.secondaryAction && !item.tertiaryAction && (
                              <ChevronRight
                                size={15}
                                className="opacity-35 shrink-0"
                              />
                            )}
                          </div>
                          {item.secondaryAction && (
                            <button
                              type="button"
                              aria-pressed={item.secondaryAction.active}
                              onClick={(e) => {
                                e.stopPropagation();
                                item.secondaryAction?.onClick();
                              }}
                              aria-label={item.secondaryAction.label}
                              title={item.secondaryAction.label}
                              className={cn(
                                "min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center shrink-0 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500 cursor-pointer",
                                !item.tertiaryAction && "mr-0.5",
                                item.secondaryAction.active
                                  ? "text-orange-500 bg-orange-500/15"
                                  : theme === "dark"
                                    ? "text-zinc-400 hover:text-orange-400 hover:bg-orange-500/15"
                                    : "text-zinc-500 hover:text-orange-600 hover:bg-orange-50",
                              )}
                            >
                              {item.secondaryAction.icon}
                            </button>
                          )}
                          {item.tertiaryAction && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                item.tertiaryAction?.onClick();
                              }}
                              aria-label={item.tertiaryAction.label}
                              title={item.tertiaryAction.label}
                              className={cn(
                                "min-w-[44px] min-h-[44px] mr-0.5 rounded-xl flex items-center justify-center shrink-0 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500 cursor-pointer",
                                theme === "dark"
                                  ? "text-zinc-400 hover:text-orange-400 hover:bg-orange-500/15"
                                  : "text-zinc-500 hover:text-orange-600 hover:bg-orange-50",
                              )}
                            >
                              {item.tertiaryAction.icon}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            ) : (
              <div className="py-6">
                <ASREmptyState
                  theme={theme}
                  title="NO RESULTS FOUND"
                  message="Try a course, player, setter, team, or city."
                />
              </div>
            )}
          </div>
        </div>
      </div>
    );

    return typeof document !== "undefined"
      ? createPortal(searchDialog, document.body)
      : searchDialog;
  },
);
