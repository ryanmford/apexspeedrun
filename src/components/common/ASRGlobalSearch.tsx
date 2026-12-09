import React, {
  useState,
  useMemo,
  useEffect,
  useRef,
  useDeferredValue,
  useCallback,
  useId,
} from "react";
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
  Hammer,
  Globe,
  Home,
  Trophy,
  Plus,
  Compass,
  TrendingUp,
  ArrowLeftRight,
  Map as MapIcon,
  Building2,
} from "lucide-react";
import { useDataStore } from "../../store/useDataStore";
import { useAppStore, type RecentSearchItem } from "../../store/useAppStore";
import { useAppNavigation } from "../../hooks/useDerivedData";
import {
  prefetchPlayerDetail,
  cancelPrefetchPlayerDetail,
  prefetchCourseDetail,
  cancelPrefetchCourseDetail,
} from "../../hooks/useASRData";
import {
  cn,
  createSlug,
  normalizeForSearch,
  normalizeName,
  rankSearchMatch,
} from "../../lib/asr-utils";
import { getRequiredCoursesForDivision } from "../../lib/asr-data-compute";
import { ASREmptyState } from "./ASREmptyState";
import {
  useModalBehavior,
  hasBlockingModalForSearch,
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
  prefetchPlayerKey?: string;
  prefetchCourseName?: string;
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

export const ASRGlobalSearch = React.memo(
  ({ theme }: { theme: "light" | "dark" }) => {
    const isSearchOpen = useAppStore((s) => s.isSearchOpen);
    const setIsSearchOpen = useAppStore((s) => s.setIsSearchOpen);
    const searchScope = useAppStore((s) => s.searchScope);
    const setSearchScope = useAppStore((s) => s.setSearchScope);
    const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);
    const setPinnedPlayerKey = useAppStore((s) => s.setPinnedPlayerKey);
    const recentSearchItems = useAppStore((s) => s.recentSearchItems);
    const addRecentSearchItem = useAppStore((s) => s.addRecentSearchItem);
    const clearRecentSearches = useAppStore((s) => s.clearRecentSearches);
    const setIsSubmitModalOpen = useAppStore((s) => s.setIsSubmitModalOpen);
    const setMapFilterMode = useAppStore((s) => s.setMapFilterMode);
    const listboxId = useId();

    const masterCourseList = useDataStore((s) => s.masterCourseList);
    const precomputedLocations = useDataStore((s) => s.searchLocations);
    const playerList_M_AT = useDataStore((s) => s.playerList_M_AT);
    const playerList_F_AT = useDataStore((s) => s.playerList_F_AT);
    const settersList = useDataStore((s) => s.settersList);
    const teamsAggregated = useDataStore((s) => s.teamsAggregated);

    const { navigateToEntity } = useAppNavigation();
    const navigate = useNavigate();
    const location = useLocation();

    const [query, setQuery] = useState("");
    const deferredQuery = useDeferredValue(query);
    const [activeIndex, setActiveIndex] = useState(0);

    const dialogRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLDivElement>(null);

    const handleClose = useCallback(() => {
      setIsSearchOpen(false);
      setQuery("");
      setActiveIndex(0);
    }, [setIsSearchOpen]);

    useModalBehavior(isSearchOpen, handleClose, dialogRef, {
      enableBackClose: true,
    });

    // Global keyboard shortcuts: Cmd/Ctrl+K and `/`
    useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        const target = e.target as HTMLElement | null;
        const isEditable = Boolean(
          target &&
            (target.tagName === "INPUT" ||
              target.tagName === "TEXTAREA" ||
              target.tagName === "SELECT" ||
              target.isContentEditable),
        );

        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
          e.preventDefault();
          if (isSearchOpen) {
            handleClose();
          } else if (!hasBlockingModalForSearch()) {
            setIsSearchOpen(true);
          }
          return;
        }

        if (
          e.key === "/" &&
          !e.metaKey &&
          !e.ctrlKey &&
          !e.altKey &&
          !isEditable &&
          !isSearchOpen
        ) {
          if (!hasBlockingModalForSearch()) {
            e.preventDefault();
            setIsSearchOpen(true);
          }
        }
      };
      window.addEventListener("keydown", onKeyDown);
      return () => window.removeEventListener("keydown", onKeyDown);
    }, [isSearchOpen, setIsSearchOpen, handleClose]);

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

    const indexedLocations = useMemo<SearchLocationItem[]>(() => {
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
            const locName = [city, stateProv, country]
              .filter(Boolean)
              .join(", ");
            const normName = normalizeForSearch(locName);
            locationMap.set(locKey, {
              name: locName,
              city,
              stateProv,
              country,
              flag: c.flag || "📍",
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
    }, [precomputedLocations, masterCourseList]);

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

    const totalGroupsCount =
      (teamsAggregated?.gyms?.allTime?.length || 0) +
      (teamsAggregated?.teams?.allTime?.length || 0);

    const items = useMemo<CommandItem[]>(() => {
      const trimmed = deferredQuery.trim();
      const out: CommandItem[] = [];

      if (searchScope === "groups") {
        const rankedGyms = [...(teamsAggregated?.gyms?.allTime || [])].sort(
          (a, b) => Number(b.pts || 0) - Number(a.pts || 0),
        );
        const rankedTeams = [...(teamsAggregated?.teams?.allTime || [])].sort(
          (a, b) => Number(b.pts || 0) - Number(a.pts || 0),
        );
        const qGroup = normalizeForSearch(trimmed);
        const groupTerms = qGroup ? qGroup.split(/[\s,]+/).filter(Boolean) : [];

        rankedGyms.forEach((g, idx) => {
          if (groupTerms.length > 0) {
            const key = g.searchKey || normalizeForSearch(g.name);
            if (!groupTerms.every((term) => key.includes(term))) return;
          }
          out.push({
            id: `dir-gym-${g.name}`,
            section: `Gyms (${rankedGyms.length})`,
            label: g.name,
            meta: `#${idx + 1} · ${Number(g.pts || 0).toFixed(2)} PTS`,
            icon: <Building2 size={15} className="text-orange-400" />,
            onSelect: () =>
              selectEntity(
                "gym",
                { ...g, category: "gyms" } as unknown as Record<string, unknown>,
                { type: "gym", name: g.name, flag: g.flag },
              ),
          });
        });

        rankedTeams.forEach((t, idx) => {
          if (groupTerms.length > 0) {
            const key = t.searchKey || normalizeForSearch(t.name);
            if (!groupTerms.every((term) => key.includes(term))) return;
          }
          out.push({
            id: `dir-team-${t.name}`,
            section: `Teams & Clubs (${rankedTeams.length})`,
            label: t.name,
            meta: `#${idx + 1} · ${Number(t.pts || 0).toFixed(2)} PTS`,
            icon: <Users size={15} className="text-indigo-400" />,
            onSelect: () =>
              selectEntity(
                "team",
                { ...t, category: "teams" } as unknown as Record<string, unknown>,
                { type: "team", name: t.name, flag: t.flag },
              ),
          });
        });

        return out;
      }

      if (!trimmed) {
        // 1. Pinned Athlete + Quick Actions
        if (pinnedPlayer) {
          const pinnedNormKey = normalizeName(
            pinnedPlayer.pKey || pinnedPlayer.name,
          );
          out.push({
            id: `pinned-${pinnedPlayer.pKey || pinnedPlayer.name}`,
            section: "Pinned Record",
            label: pinnedPlayer.name,
            meta: `${Number(pinnedPlayer.rating || 0).toFixed(2)} LQ · ${pinnedPlayer.courses || 0} Courses`,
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
                  flag: pinnedPlayer.flag,
                },
              ),
          });
          const requiredCourses = getRequiredCoursesForDivision(
            pinnedPlayer.gender === "F" ? "F" : "M",
            "all-time",
          );
          const isQualifiedForBoost = (pinnedPlayer.courses || 0) >= requiredCourses;
          if (isQualifiedForBoost) {
            out.push({
              id: "pinned-boost-map",
              section: "Pinned Record",
              label: "My LQ Boost Map",
              meta: `Courses to raise ${pinnedPlayer.name}'s average`,
              icon: <TrendingUp size={15} className="text-amber-500" />,
              prefetchPlayerKey: pinnedNormKey,
              onSelect: () => {
                handleClose();
                setMapFilterMode("boost");
                navigate("/courses?filter=boost");
              },
            });
          } else {
            out.push({
              id: "pinned-unrun-map",
              section: "Pinned Record",
              label: "Find Unrun Courses",
              meta: `Log ${Math.max(1, requiredCourses - (pinnedPlayer.courses || 0))} more course${requiredCourses - (pinnedPlayer.courses || 0) === 1 ? "" : "s"} to qualify`,
              icon: <Compass size={15} className="text-emerald-500" />,
              prefetchPlayerKey: pinnedNormKey,
              onSelect: () => {
                handleClose();
                setMapFilterMode("unrun");
                navigate("/courses?filter=unrun");
              },
            });
          }
          out.push({
            id: "pinned-compare",
            section: "Pinned Record",
            label: "H2H Matchup",
            meta: `Head-to-head comparison for ${pinnedPlayer.name}`,
            icon: <ArrowLeftRight size={15} className="text-orange-500" />,
            prefetchPlayerKey: pinnedNormKey,
            onSelect: () => {
              handleClose();
              const slug = encodeURIComponent(createSlug(pinnedPlayer.name));
              const targetPath = `/players/${slug}`;
              const params = new URLSearchParams();
              const currentEventType = new URLSearchParams(location.search).get("eventType");
              if (currentEventType) params.set("eventType", currentEventType);
              params.set("compare", "open");
              const isAlreadyOnPlayer = location.pathname === targetPath;
              if (isAlreadyOnPlayer) {
                navigate(`${targetPath}?${params.toString()}`, {
                  replace: true,
                  state: location.state,
                });
              } else {
                const stateObj = location.state as {
                  backgroundLocation?: typeof location;
                  customIdx?: number;
                } | null;
                const rootBg = stateObj?.backgroundLocation || location;
                const isAlreadyInModal = Boolean(stateObj?.backgroundLocation);
                const prevIdx = stateObj?.customIdx || 0;
                navigate(`${targetPath}?${params.toString()}`, {
                  state: { backgroundLocation: rootBg, customIdx: prevIdx + 1 },
                  replace: isAlreadyInModal,
                });
              }
            },
          });
        }

        // 2. Recent Searches
        recentSearchItems.forEach((recent, idx) => {
          out.push({
            id: `recent-${idx}-${recent.type}-${recent.name}`,
            section: "Recent",
            label: recent.name,
            meta: recent.type.toUpperCase(),
            icon: <Clock size={15} className="opacity-55" />,
            prefetchPlayerKey:
              recent.type === "player" || recent.type === "setter"
                ? normalizeName(recent.pKey || recent.name)
                : undefined,
            prefetchCourseName: recent.type === "course" ? recent.name : undefined,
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
              } else if (recent.type === "course") {
                const found = masterCourseList.find(
                  (c: CourseData) => c.name === recent.name,
                );
                selectEntity(
                  "course",
                  (found || { name: recent.name }) as unknown as Record<
                    string,
                    unknown
                  >,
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
            section: "Quick Jumps",
            label: "Home",
            meta: "Daily featured & live ticker",
            icon: <Home size={15} className="opacity-65" />,
            onSelect: () => {
              handleClose();
              navigate("/");
            },
          },
          {
            id: "jump-courses",
            section: "Quick Jumps",
            label: "Course Map",
            meta: `${courseCount} outdoor speed courses`,
            icon: <Compass size={15} className="opacity-65" />,
            onSelect: () => {
              handleClose();
              navigate("/courses");
            },
          },
          {
            id: "jump-rankings",
            section: "Quick Jumps",
            label: "Rankings",
            meta: "Players, Setters, Clubs & Hall of Fame",
            icon: <Trophy size={15} className="opacity-65" />,
            onSelect: () => {
              handleClose();
              navigate("/rankings");
            },
          },
          {
            id: "jump-setters",
            section: "Quick Jumps",
            label: "Course Setters",
            meta: `${settersList.length} verified course setters`,
            icon: <Hammer size={15} className="text-amber-500" />,
            onSelect: () => {
              handleClose();
              navigate("/rankings?mode=setters");
            },
          },
          {
            id: "jump-groups",
            section: "Quick Jumps",
            label: "Clubs & Gyms Leaderboard",
            meta: `${teamsAggregated?.gyms?.allTime?.length || 0} gyms · ${teamsAggregated?.teams?.allTime?.length || 0} teams ranked by points`,
            icon: <Building2 size={15} className="text-indigo-400" />,
            onSelect: () => {
              handleClose();
              navigate("/rankings?mode=clubs");
            },
          },
          {
            id: "jump-hof",
            section: "Quick Jumps",
            label: "Hall of Fame (HOF)",
            meta: "All-time milestones, streaks & country medals",
            icon: <Trophy size={15} className="text-orange-500" />,
            onSelect: () => {
              handleClose();
              navigate("/rankings?mode=hof");
            },
          },
          {
            id: "jump-submit",
            section: "Quick Jumps",
            label: "Submit a Run or Course",
            meta: "Raw video proof & Apex Skool audit",
            icon: <Plus size={15} className="text-orange-500" />,
            onSelect: () => {
              handleClose();
              setIsSubmitModalOpen(true);
            },
          },
        ];
        out.push(...jumps);

        // 4. Popular Courses quick start
        const topCourses = [...masterCourseList]
          .sort(
            (a, b) =>
              Number(b.totalAllTimeRuns || 0) - Number(a.totalAllTimeRuns || 0),
          )
          .slice(0, 5);
        topCourses.forEach((c) => {
          out.push({
            id: `popular-course-${c.name}`,
            section: "Popular Courses",
            label: c.name,
            meta: `${c.totalAllTimeRuns || 0} Runs${c.city ? ` · ${c.city}` : ""}`,
            icon: <MapPin size={15} className="text-orange-500" />,
            prefetchCourseName: c.name,
            onSelect: () =>
              selectEntity(
                "course",
                c as unknown as Record<string, unknown>,
                { type: "course", name: c.name, flag: c.flag },
              ),
          });
        });

        return out;
      }

      const q = normalizeForSearch(trimmed);
      const searchTerms = q.split(/[\s,]+/).filter(Boolean);
      if (searchTerms.length === 0) return out;
      const isSingleChar = q.length === 1;
      const matchesSingleCharPrefix = (primary?: string, alt?: string) => {
        const p = normalizeForSearch(primary || "");
        const a = alt ? normalizeForSearch(alt) : "";
        return (
          p.startsWith(q) ||
          p.split(/\s+/).some((w) => w.startsWith(q)) ||
          a.startsWith(q)
        );
      };

      // Locations (ranked by match tier, then course count)
      indexedLocations
        .filter((l) => {
          if (isSingleChar) return matchesSingleCharPrefix(l.city || l.name, l.name);
          const key = l.searchKey || normalizeForSearch(l.name);
          return searchTerms.every((term) => key.includes(term));
        })
        .sort((a, b) => {
          const ra = rankSearchMatch(q, a.city || a.name, a.name);
          const rb = rankSearchMatch(q, b.city || b.name, b.name);
          if (rb !== ra) return rb - ra;
          return b.courseCount - a.courseCount;
        })
        .slice(0, 6)
        .forEach((l) => {
          out.push({
            id: `loc-${l.name}`,
            section: "Locations",
            label: l.name,
            meta: `${l.courseCount} ${l.courseCount === 1 ? "Course" : "Courses"} · Open Region Hub`,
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
            secondaryAction: {
              label: `Filter course map to ${l.name}`,
              icon: <MapIcon size={14} />,
              onClick: () => {
                addRecentSearchItem({
                  type: "location",
                  name: l.name,
                  flag: l.flag,
                });
                handleClose();
                const params = new URLSearchParams();
                if (l.city) params.set("city", l.city);
                if (l.country) params.set("country", l.country);
                if (!l.city && !l.country) params.set("q", l.name);
                navigate(`/courses?${params.toString()}`);
              },
            },
          });
        });

      // Courses (ranked by match tier, then runs)
      const matchedCourses = masterCourseList
        .filter((c) => {
          if (isSingleChar) return matchesSingleCharPrefix(c.name, c.city);
          const key =
            c.searchKey ||
            normalizeForSearch(
              `${c.name} ${c.city || ""} ${c.stateProv || ""} ${c.country || ""}`,
            );
          return searchTerms.every((term) => key.includes(term));
        })
        .sort((a, b) => {
          const ra = rankSearchMatch(q, a.name, a.searchKey);
          const rb = rankSearchMatch(q, b.name, b.searchKey);
          if (rb !== ra) return rb - ra;
          return (
            Number(b.totalAllTimeRuns || 0) - Number(a.totalAllTimeRuns || 0)
          );
        });

      matchedCourses.slice(0, 10).forEach((c) => {
        out.push({
          id: `course-${c.name}`,
          section: "Courses",
          label: c.name,
          meta: `${c.totalAllTimeRuns || 0} Runs${c.city ? ` · ${c.city}` : ""}`,
          icon: <MapPin size={15} className="text-orange-500" />,
          prefetchCourseName: c.name,
          onSelect: () =>
            selectEntity(
              "course",
              c as unknown as Record<string, unknown>,
              { type: "course", name: c.name, flag: c.flag },
            ),
        });
      });

      if (matchedCourses.length > 10) {
        out.push({
          id: `course-overflow-${q}`,
          section: "Courses",
          label: `View all ${matchedCourses.length} matching courses on Map`,
          meta: `Filter map by "${trimmed}"`,
          icon: <MapIcon size={15} className="text-orange-500" />,
          onSelect: () => {
            handleClose();
            navigate(`/courses?q=${encodeURIComponent(trimmed)}`);
          },
        });
      }

      // Players (ranked by match tier, then LQ rating)
      const matchedPlayers = allPlayers
        .filter((p) => {
          if (isSingleChar) return matchesSingleCharPrefix(p.name, p.igHandle);
          const key =
            p.searchKey ||
            normalizeForSearch(
              `${p.name} ${p.igHandle || ""} ${p.teams?.map((t) => t.name).join(" ") || ""} ${p.location || ""} ${p.homeGym || ""}`,
            );
          return searchTerms.every((term) => key.includes(term));
        })
        .sort((a, b) => {
          const ra = rankSearchMatch(q, a.name, a.searchKey);
          const rb = rankSearchMatch(q, b.name, b.searchKey);
          if (rb !== ra) return rb - ra;
          return Number(b.rating || 0) - Number(a.rating || 0);
        });

      matchedPlayers.slice(0, 10).forEach((p) => {
        const pNormKey = p.pKey || normalizeName(p.name);
        const isRowPinned = Boolean(
          pinnedPlayerKey &&
            (pinnedPlayerKey === p.pKey || pinnedPlayerKey === pNormKey),
        );
        out.push({
          id: `player-${p.pKey || p.name}`,
          section: "Athletes",
          label: p.name,
          meta: `${Number(p.rating || 0).toFixed(2)} LQ · ${p.runs || 0} Runs`,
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
                flag: p.flag,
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
              setPinnedPlayerKey(isRowPinned ? null : pNormKey);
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
                flag: p.flag,
              });
              handleClose();
              const slug = encodeURIComponent(createSlug(p.name));
              const compareTarget =
                pinnedPlayer && !isRowPinned
                  ? createSlug(pinnedPlayer.name)
                  : "open";
              const stateObj = location.state as {
                backgroundLocation?: typeof location;
                customIdx?: number;
              } | null;
              const rootBg = stateObj?.backgroundLocation || location;
              const isAlreadyInModal = Boolean(stateObj?.backgroundLocation);
              const prevIdx = stateObj?.customIdx || 0;
              navigate(`/players/${slug}?compare=${encodeURIComponent(compareTarget)}`, {
                state: { backgroundLocation: rootBg, customIdx: prevIdx + 1 },
                replace: isAlreadyInModal,
              });
            },
          },
        });
      });

      if (matchedPlayers.length > 10) {
        out.push({
          id: `player-overflow-${q}`,
          section: "Athletes",
          label: `View all ${matchedPlayers.length} matching athletes in Rankings`,
          meta: `Filter rankings by "${trimmed}"`,
          icon: <Users size={15} className="text-orange-400" />,
          onSelect: () => {
            handleClose();
            navigate(`/rankings?q=${encodeURIComponent(trimmed)}`);
          },
        });
      }

      // Setters (ranked by match tier, then impact)
      settersList
        .filter((s) => {
          if (isSingleChar) return matchesSingleCharPrefix(s.name);
          const key = normalizeForSearch(`${s.name} ${s.location || ""}`);
          return searchTerms.every((term) => key.includes(term));
        })
        .sort((a, b) => {
          const ra = rankSearchMatch(q, a.name, a.location);
          const rb = rankSearchMatch(q, b.name, b.location);
          if (rb !== ra) return rb - ra;
          return Number(b.impact || 0) - Number(a.impact || 0);
        })
        .slice(0, 5)
        .forEach((s) => {
          out.push({
            id: `setter-${s.pKey || s.name}`,
            section: "Setters",
            label: s.name,
            meta: `${s.sets || 0} Sets · ${s.impact || 0} Impact`,
            icon: <Hammer size={15} className="text-amber-500" />,
            prefetchPlayerKey: normalizeName(s.pKey || s.name),
            onSelect: () =>
              selectEntity(
                "setter",
                s as unknown as Record<string, unknown>,
                { type: "setter", name: s.name, pKey: s.pKey },
              ),
          });
        });

      // Gyms & Teams (ranked by match tier, then pts)
      const gymsArr = teamsAggregated?.gyms?.allTime || [];
      const teamsArr = teamsAggregated?.teams?.allTime || [];
      [...gymsArr, ...teamsArr]
        .filter((t) => {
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
          out.push({
            id: `team-${t.category || "team"}-${t.name}`,
            section: isGym ? "Gyms" : "Teams",
            label: t.name,
            meta: `${Number(t.pts || 0).toFixed(2)} PTS`,
            icon: <Users size={15} className="text-indigo-400" />,
            onSelect: () =>
              selectEntity(
                isGym ? "gym" : "team",
                t as unknown as Record<string, unknown>,
                { type: isGym ? "gym" : "team", name: t.name },
              ),
          });
        });

      return out;
    }, [
      deferredQuery,
      pinnedPlayer,
      recentSearchItems,
      allPlayers,
      masterCourseList,
      settersList,
      teamsAggregated,
      indexedLocations,
      selectEntity,
      addRecentSearchItem,
      handleClose,
      location,
      navigate,
      pinnedPlayerKey,
      setPinnedPlayerKey,
      setIsSubmitModalOpen,
      setMapFilterMode,
      searchScope,
    ]);

    useEffect(() => {
      setActiveIndex(0);
    }, [deferredQuery, searchScope]);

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
        if (chosen) chosen.onSelect();
      }
    };

    if (!isSearchOpen) return null;

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Global search"
        className="fixed inset-0 z-[220] flex items-start justify-center pt-[max(4rem,10vh)] sm:pt-[12vh] px-3 sm:px-6 pb-6 pointer-events-auto"
      >
        <div
          className="absolute inset-0 bg-black/65 sm:backdrop-blur-sm asr-backdrop-in"
          onClick={handleClose}
        />

        <div
          ref={dialogRef}
          tabIndex={-1}
          className={cn(
            "relative z-10 w-full max-w-xl max-h-[75vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden outline-none asr-dialog-in",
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
              placeholder={
                searchScope === "groups"
                  ? "Filter gyms & teams by name..."
                  : "Search courses, athletes, setters, cities..."
              }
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
                  "min-w-[44px] min-h-[44px] -mr-2 rounded-xl flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  theme === "dark"
                    ? "text-zinc-400 hover:bg-white/10"
                    : "text-zinc-500 hover:bg-black/5",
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
                  "px-2.5 min-h-[44px] sm:min-h-[36px] rounded-lg border text-[10px] font-mono uppercase tracking-wider cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  theme === "dark"
                    ? "border-white/15 text-zinc-400 hover:text-white"
                    : "border-black/10 text-zinc-500 hover:text-black",
                )}
              >
                ESC
              </button>
            )}
          </div>

          {/* Scope Filter Tabs: Universal Search vs. Ranked Gyms & Teams Directory */}
          <div
            role="tablist"
            aria-label="Search scope"
            className={cn(
              "flex items-center gap-1.5 px-4 sm:px-5 py-2 border-b shrink-0",
              theme === "dark"
                ? "border-white/10 bg-zinc-900/40"
                : "border-black/6 bg-zinc-50/80",
            )}
          >
            <button
              type="button"
              role="tab"
              aria-selected={searchScope === "all"}
              onClick={() => setSearchScope("all")}
              className={cn(
                "px-3 min-h-[44px] sm:min-h-[32px] rounded-lg text-[11px] font-black uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
                searchScope === "all"
                  ? "bg-orange-600 text-white"
                  : theme === "dark"
                    ? "text-zinc-400 hover:text-white hover:bg-white/6"
                    : "text-zinc-600 hover:text-zinc-950 hover:bg-black/5",
              )}
            >
              All Search
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={searchScope === "groups"}
              onClick={() => setSearchScope("groups")}
              className={cn(
                "px-3 min-h-[44px] sm:min-h-[32px] rounded-lg text-[11px] font-black uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 whitespace-nowrap",
                searchScope === "groups"
                  ? "bg-orange-600 text-white"
                  : theme === "dark"
                    ? "text-zinc-400 hover:text-white hover:bg-white/6"
                    : "text-zinc-600 hover:text-zinc-950 hover:bg-black/5",
              )}
            >
              Gyms &amp; Teams{totalGroupsCount > 0 ? ` (${totalGroupsCount})` : ""}
            </button>
          </div>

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
                            "w-full min-h-[44px] flex items-center gap-1 rounded-xl transition-colors cursor-pointer",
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
                  message="Try a course name, athlete, setter, or city."
                />
              </div>
            )}
          </div>

          {/* Footer Hints (Desktop) */}
          <div
            className={cn(
              "hidden sm:flex items-center justify-between px-5 py-2.5 border-t text-[10px] font-mono uppercase tracking-wider opacity-60 shrink-0",
              theme === "dark" ? "border-white/10" : "border-black/5",
            )}
          >
            <span>↑↓ Navigate · ↵ Open · Esc Close</span>
            <span>Apex Speed Run</span>
          </div>
        </div>
      </div>
    );
  },
);
