import { useMemo, useCallback, startTransition, useSyncExternalStore } from "react";
import { useDataStore } from "../store/useDataStore";
import { useAppStore } from "../store/useAppStore";
import {
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  normalizeName,
  createSlug,
  fixCountryEntity,
  formatCountryDisplayName,
  formatLocation,
  normalizeCountryKey,
  normalizeDivisionParam,
  safeDecodeSegment,
} from "../lib/asr-utils";
import { CourseData, PlayerProfile, SetterProfile, TeamProfile } from "../types";
import { consumeModalHistorySlotForNavigation } from "./useModalBehavior";
import { fetchCourseDetail, fetchPlayerDetail } from "./useASRData";

export const useURLState = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const rawEventType = searchParams.get("eventType");
  const rawMode = searchParams.get("mode");
  const eventType: "all-time" | "2026" =
    normalizeDivisionParam(rawEventType) === "2026" ||
    (!rawEventType && normalizeDivisionParam(rawMode) === "2026")
      ? "2026"
      : "all-time";
  const isAllTimeContext = eventType === "all-time";

  const setEventType = useCallback(
    (nextType: "all-time" | "2026") => {
      startTransition(() => {
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            next.set("eventType", nextType);
            const prevMode = next.get("mode");
            if (prevMode && (normalizeDivisionParam(prevMode) === "2026" || prevMode === "all-time")) {
              next.delete("mode");
            }
            return next;
          },
          { replace: true, state: location.state },
        );
      });
    },
    [setSearchParams, location.state],
  );

  return useMemo(() => ({
    eventType,
    isAllTimeContext,
    setEventType,
    searchParams,
    setSearchParams,
  }), [eventType, isAllTimeContext, setEventType, searchParams, setSearchParams]);
};

export { safeDecodeSegment };

export function resolveEntityFallbackCloseUrl(
  pathname: string,
  search = "",
): string | null {
  const segments = pathname.split("/").filter(Boolean);
  if (
    segments.length <= 1 ||
    !["players", "courses", "setters", "teams", "gyms", "regions"].includes(
      segments[0],
    )
  ) {
    return null;
  }

  const entityPrefix = segments[0];
  const incomingParams = new URLSearchParams(search);
  const cleanParams = new URLSearchParams();
  const incomingEventType = normalizeDivisionParam(
    incomingParams.get("eventType") || incomingParams.get("mode"),
  );
  if (incomingEventType === "2026") {
    cleanParams.set("eventType", "2026");
  }

  let rootPath = `/${entityPrefix}`;
  if (entityPrefix === "teams") {
    rootPath = "/rankings";
    cleanParams.set("mode", "teams");
    cleanParams.set("teamType", "teams");
  } else if (entityPrefix === "gyms") {
    rootPath = "/rankings";
    cleanParams.set("mode", "teams");
    cleanParams.set("teamType", "gyms");
  } else if (entityPrefix === "setters") {
    rootPath = "/rankings";
    cleanParams.set("mode", "setters");
  } else if (entityPrefix === "players" || entityPrefix === "regions") {
    rootPath = "/rankings";
  }

  const qs = cleanParams.toString();
  return `${rootPath}${qs ? `?${qs}` : ""}`;
}

interface ForwardStackEntry {
  pathname: string;
  search: string;
  state: unknown;
}

const modalForwardStack: ForwardStackEntry[] = [];
const forwardStackListeners = new Set<() => void>();
let forwardStackVersion = 0;

function notifyForwardStack() {
  forwardStackVersion += 1;
  forwardStackListeners.forEach((fn) => fn());
}

function subscribeForwardStack(listener: () => void) {
  forwardStackListeners.add(listener);
  return () => {
    forwardStackListeners.delete(listener);
  };
}

function getForwardStackVersion() {
  return forwardStackVersion;
}

function pushForwardEntry(entry: ForwardStackEntry) {
  modalForwardStack.push(entry);
  if (modalForwardStack.length > 25) {
    modalForwardStack.shift();
  }
  notifyForwardStack();
}

function popForwardEntry(): ForwardStackEntry | undefined {
  const entry = modalForwardStack.pop();
  notifyForwardStack();
  return entry;
}

function clearForwardStack() {
  if (modalForwardStack.length > 0) {
    modalForwardStack.length = 0;
    notifyForwardStack();
  }
}

export const useAppNavigation = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const stackVersion = useSyncExternalStore(
    subscribeForwardStack,
    getForwardStackVersion,
    getForwardStackVersion,
  );
  const canGoForward = stackVersion >= 0 && modalForwardStack.length > 0;

  const goForwardOne = useCallback(() => {
    try {
      const nextEntry = popForwardEntry();
      if (!nextEntry) return;
      navigate(`${nextEntry.pathname}${nextEntry.search}`, {
        state: nextEntry.state,
        replace: true,
      });
    } catch (e) {
      console.error(e);
    }
  }, [navigate]);

  const prefetchEntity = useCallback((entity?: unknown) => {
    void entity;
    if (import.meta.env.DEV && import.meta.env.MODE !== "test") return;
    // Zero-Latency Hover Prefetching: Eagerly load bundled inspector chunks in production
    import("../components/inspector/InspectorBody").catch(() => {});
    import("../components/inspector/PlayerDetails").catch(() => {});
    import("../components/inspector/CourseDetails").catch(() => {});
    import("../components/inspector/TeamDetails").catch(() => {});
  }, []);

  const navigateToEntity = useCallback(
    (type: string, entityData: Record<string, unknown> | string) => {
      try {
        const entityObj =
          typeof entityData === "object" && entityData !== null
            ? (entityData as Record<string, unknown>)
            : null;
        const rawEntityName =
          (entityObj?.name as string | undefined) ||
          (entityObj?.pKey as string | undefined) ||
          (entityObj?.label as string | undefined) ||
          (typeof entityData === "string" ? entityData : "");
        if (rawEntityName && typeof rawEntityName === "string") {
          clearForwardStack();
          prefetchEntity(entityObj || rawEntityName);

          if (useDataStore.getState().snapshotKind === "directory") {
            if (type === "course") {
              void fetchCourseDetail(rawEntityName);
            } else if (type === "player" || type === "setter") {
              const pKeyCandidate = normalizeName(
                (entityObj?.pKey as string | undefined) || rawEntityName,
              );
              if (pKeyCandidate) {
                void fetchPlayerDetail(pKeyCandidate);
              }
            }
          }

          let resolvedRegionMeta:
            | {
                name: string;
                city?: string;
                stateProv?: string;
                country?: string;
                flag?: string;
                type?: string;
              }
            | undefined = undefined;

          let slugSource = rawEntityName;
          if (type === "region" && entityObj) {
            const rawCity =
              typeof entityObj.city === "string" ? entityObj.city.trim() : "";
            const rawState =
              typeof entityObj.stateProv === "string"
                ? entityObj.stateProv.trim()
                : "";
            const rawCountry =
              typeof entityObj.country === "string"
                ? entityObj.country.trim()
                : "";
            const rawFlag =
              typeof entityObj.flag === "string" ? entityObj.flag.trim() : "";
            const rawRegionType =
              typeof entityObj.type === "string" ? entityObj.type.trim() : "";
            const structuredLabel = [rawCity, rawState, rawCountry]
              .filter(
                (v, idx, arr) =>
                  Boolean(v) &&
                  v.toUpperCase() !== "UNKNOWN" &&
                  arr.findIndex((x) => x.toUpperCase() === v.toUpperCase()) === idx,
              )
              .join(", ");
            const displayName =
              !rawEntityName.includes(",") && structuredLabel.includes(",")
                ? structuredLabel
                : rawEntityName;
            slugSource = displayName;
            resolvedRegionMeta = {
              name: displayName,
              ...(rawCity ? { city: rawCity } : {}),
              ...(rawState ? { stateProv: rawState } : {}),
              ...(rawCountry ? { country: rawCountry } : {}),
              ...(rawFlag ? { flag: rawFlag } : {}),
              ...(rawRegionType ? { type: rawRegionType } : {}),
            };
          }

          const slug = encodeURIComponent(createSlug(slugSource));
          const entityCategory = entityObj
            ? (entityObj.category as string | undefined)
            : undefined;
          let prefix = "players";
          if (type === "course") prefix = "courses";
          if (type === "setter") prefix = "setters";
          if (type === "team") {
            prefix = entityCategory === "gyms" ? "gyms" : "teams";
          }
          if (type === "gym") prefix = "gyms";
          if (type === "region") prefix = "regions";

          if (type === "location") {
            const consumedModalSlot = consumeModalHistorySlotForNavigation();
            const searchParams = new URLSearchParams(location.search);
            searchParams.set("q", rawEntityName);
            navigate(`/courses?${searchParams.toString()}`, {
              state: {
                customIdx: (location.state?.customIdx || 0) + 1,
              },
              replace: consumedModalSlot,
            });
            return;
          }

          // Preserve only global view context (e.g. eventType); strip entity-scoped params
          // so tabs, sorts, filters, and H2H rivals never leak across inspector modals.
          const currentParams = new URLSearchParams(location.search);
          const nextParams = new URLSearchParams();
          const eventTypeParam = currentParams.get("eventType");
          if (eventTypeParam) {
            nextParams.set("eventType", eventTypeParam);
          }
          const qs = nextParams.toString();
          const search = qs ? `?${qs}` : "";

          // Replace when drilling modal-to-modal or handing off from an ephemeral synthetic modal slot
          // so browser Back never accumulates ghost modal stacks.
          const consumedModalSlot = consumeModalHistorySlotForNavigation();
          const isAlreadyInModal = Boolean(location.state?.backgroundLocation);
          navigate(`/${prefix}/${slug}${search}`, {
            state: {
              backgroundLocation: location,
              customIdx: (location.state?.customIdx || 0) + 1,
              ...(resolvedRegionMeta ? { regionMeta: resolvedRegionMeta } : {}),
            },
            replace: isAlreadyInModal || consumedModalSlot,
          });
        }
      } catch (e) {
        console.error("Navigation error:", e);
      }
    },
    [navigate, location, prefetchEntity],
  );

  const closeModals = useCallback(() => {
    try {
      clearForwardStack();
      let current = location;
      // Iterate until we find the root location that doesn't have a backgroundLocation
      while (current.state && current.state.backgroundLocation) {
        current = current.state.backgroundLocation;
      }

      const fallbackUrl = resolveEntityFallbackCloseUrl(
        current.pathname,
        current.search,
      );
      const targetUrl = fallbackUrl || `${current.pathname}${current.search}`;

      const hasColdChild = Boolean(
        typeof window !== "undefined" &&
          window.history?.state &&
          typeof window.history.state === "object" &&
          (window.history.state as Record<string, unknown>).__asrColdChild === true,
      );
      if (hasColdChild) {
        consumeModalHistorySlotForNavigation("inspector");
        window.history.back();
        return;
      }

      // Replace the modal URL entry with the underlying root view so closing a modal never leaves ghost entries in browser history
      navigate(targetUrl, { replace: true, state: {} });
    } catch (e) {
      console.error(e);
    }
  }, [navigate, location]);

  const goBackOne = useCallback(() => {
    try {
      const backgroundLocation = location.state?.backgroundLocation;
      if (backgroundLocation) {
        pushForwardEntry({
          pathname: location.pathname,
          search: location.search,
          state: location.state,
        });
        // Manually push/replace to the previous state to avoid iframe history.back() bugs
        navigate(`${backgroundLocation.pathname}${backgroundLocation.search}`, {
          state: backgroundLocation.state,
          replace: true,
        });
      } else {
        closeModals();
      }
    } catch (e) {
      console.error(e);
    }
  }, [navigate, location, closeModals]);

  const jumpBackSteps = useCallback(
    (steps: number) => {
      try {
        if (steps <= 0) return;
        let targetLoc = location as {
          pathname: string;
          search: string;
          state?: { backgroundLocation?: unknown } & Record<string, unknown>;
        };
        const skipped: ForwardStackEntry[] = [];
        for (let i = 0; i < steps; i++) {
          const nextBg = targetLoc.state?.backgroundLocation as
            | typeof targetLoc
            | undefined;
          if (!nextBg) break;
          skipped.push({
            pathname: targetLoc.pathname,
            search: targetLoc.search,
            state: targetLoc.state,
          });
          targetLoc = nextBg;
        }
        if (skipped.length === 0) return;
        for (const entry of skipped) {
          pushForwardEntry(entry);
        }
        navigate(`${targetLoc.pathname}${targetLoc.search}`, {
          state: targetLoc.state,
          replace: true,
        });
      } catch (e) {
        console.error(e);
      }
    },
    [navigate, location],
  );

  return useMemo(() => ({
    navigateToEntity,
    closeModals,
    goBackOne,
    jumpBackSteps,
    canGoForward,
    goForwardOne,
    prefetchEntity,
  }), [navigateToEntity, closeModals, goBackOne, jumpBackSteps, canGoForward, goForwardOne, prefetchEntity]);
};

export const useSettersDerived = () => {
  const settersWithImpact = useDataStore((s) => s.settersWithImpact);
  const setterMet = useDataStore((s) => s.setterMet);
  
  return useMemo(() => ({
    settersWithImpact,
    setterMet,
  }), [settersWithImpact, setterMet]);
};

const EMPTY_PLAYERS: PlayerProfile[] = [];
const EMPTY_COURSES: CourseData[] = [];
const EMPTY_TEAMS: TeamProfile[] = [];

export const usePlayerList = () => {
  const { isAllTimeContext } = useURLState();
  const gen = useAppStore((s) => s.gen);
  return (
    useDataStore((s) => {
      if (isAllTimeContext) return gen === "M" ? s.playerList_M_AT : s.playerList_F_AT;
      return gen === "M" ? s.playerList_M_2026 : s.playerList_F_2026;
    }) || EMPTY_PLAYERS
  );
};

export const getInspectorDataForPath = (
  pathname: string,
  atMet: Record<string, PlayerProfile>,
  masterCourseList: CourseData[],
  settersWithImpact: SetterProfile[],
  setterMet: Record<string, SetterProfile>,
  teamsAggregated?: Record<string, Record<string, TeamProfile[]>>,
  cMet?: Record<string, CourseData>,
) => {
  const pathSegments = pathname.split("/").filter(Boolean);
  const viewPrefix = pathSegments[0];
  const rawSegment = pathSegments[1];
  if (!rawSegment) return null;

  const entitySlug = safeDecodeSegment(rawSegment);
  if (!entitySlug) {
    const typeMap: Record<string, string> = {
      players: "player",
      courses: "course",
      setters: "setter",
      teams: "team",
      gyms: "gym",
      regions: "region",
    };
    const mappedType = typeMap[viewPrefix];
    if (!mappedType) return null;
    return {
      type: mappedType,
      data: { name: rawSegment },
      isNotFound: true,
      requestedId: rawSegment,
    };
  }

  const searchKey = entitySlug.toLowerCase().replace(/-/g, " ");
  const normalizedKey = normalizeName(entitySlug);
  const rawSlug = createSlug(entitySlug);

  if (viewPrefix === "players") {
    // Fast O(1) lookup
    let found = atMet?.[normalizedKey];
    if (!found) {
      for (const k in atMet) {
        const a = atMet[k];
        if (
          a.name?.toLowerCase() === searchKey ||
          a.pKey === normalizedKey ||
          normalizeName(a.name || "") === normalizedKey ||
          (rawSlug && createSlug(a.name || "") === rawSlug)
        ) {
          found = a;
          break;
        }
      }
    }
    return {
      type: "player",
      data: found || { name: searchKey, pKey: normalizedKey },
      isNotFound: !found,
      requestedId: entitySlug,
    };
  }
  if (viewPrefix === "courses") {
    const searchKeyUpper = searchKey.toUpperCase();
    const normalizedKeyUpper = normalizedKey.toUpperCase();
    let found: CourseData | undefined = undefined;
    for (let i = 0; i < masterCourseList.length; i++) {
      const c = masterCourseList[i];
      const cNameUpper = c.name?.toUpperCase();
      const cNameNormalized = normalizeName(c.name || "").toUpperCase();
      if (
        c.pKey === normalizedKeyUpper ||
        cNameUpper === searchKeyUpper ||
        cNameNormalized === normalizedKeyUpper ||
        (rawSlug && createSlug(c.name || "") === rawSlug)
      ) {
        found = c;
        break;
      }
    }
    if (!found && cMet) {
      const fallbackKey = Object.keys(cMet).find(
        (k) =>
          k.toUpperCase() === searchKeyUpper ||
          normalizeName(k).toUpperCase() === normalizedKeyUpper ||
          (rawSlug && createSlug(k) === rawSlug),
      );
      if (fallbackKey) {
        const meta = cMet[fallbackKey];
        found = meta ? { ...meta, name: meta.name || fallbackKey } : { name: fallbackKey };
      }
    }
    return {
      type: "course",
      data: found || { name: searchKey },
      isNotFound: !found,
      requestedId: entitySlug,
    };
  }
  if (viewPrefix === "setters") {
    let found = setterMet?.[normalizedKey];
    if (!found) {
      for (let i = 0; i < settersWithImpact.length; i++) {
        const s = settersWithImpact[i];
        if (
          s.name?.toLowerCase() === searchKey ||
          s.pKey === normalizedKey ||
          normalizeName(s.name || "") === normalizedKey ||
          (rawSlug && createSlug(s.name || "") === rawSlug)
        ) {
          found = s;
          break;
        }
      }
    }
    return {
      type: "setter",
      data: found || { name: searchKey },
      isNotFound: !found,
      requestedId: entitySlug,
    };
  }
  if (viewPrefix === "gyms" || viewPrefix === "teams") {
    const matchTeam = (pool?: TeamProfile[]) =>
      pool?.find(
        (t) =>
          t?.name?.toLowerCase() === searchKey ||
          normalizeName(t?.name || "") === normalizedKey ||
          (rawSlug && createSlug(t?.name || "") === rawSlug),
      );
    const gymsAll = teamsAggregated?.gyms?.allTime;
    const teamsAll = teamsAggregated?.teams?.allTime;
    const hasLoadedTeams = Boolean(
      (gymsAll && gymsAll.length > 0) || (teamsAll && teamsAll.length > 0),
    );

    if (viewPrefix === "gyms") {
      const matchedGym = matchTeam(gymsAll);
      const matchedTeamFallback = !matchedGym ? matchTeam(teamsAll) : undefined;
      const found = matchedGym || matchedTeamFallback;
      const resolvedCat = matchedGym ? "gyms" : matchedTeamFallback ? "teams" : "gyms";
      return {
        type: resolvedCat === "gyms" ? "gym" : "team",
        data: found
          ? { ...found, category: resolvedCat }
          : { name: searchKey, category: "gyms" },
        isNotFound: hasLoadedTeams && !found,
        requestedId: entitySlug,
      };
    }

    const foundTeam = matchTeam(teamsAll);
    const foundGymFallback = !foundTeam ? matchTeam(gymsAll) : undefined;
    const found = foundTeam || foundGymFallback;
    const resolvedCat = foundTeam ? "teams" : foundGymFallback ? "gyms" : "teams";
    return {
      type: resolvedCat === "gyms" ? "gym" : "team",
      data: found
        ? { ...found, category: resolvedCat }
        : { name: searchKey, category: "teams" },
      isNotFound: hasLoadedTeams && !found,
      requestedId: entitySlug,
    };
  }
  if (viewPrefix === "regions") {
    // 1. Exact full-label slug match against course locations (e.g., /regions/boulder-colorado-usa or /regions/london-uk)
    for (let i = 0; i < masterCourseList.length; i++) {
      const c = masterCourseList[i];
      const fullLabel = formatLocation(c);
      if (fullLabel && fullLabel !== "UNKNOWN" && createSlug(fullLabel) === rawSlug) {
        return {
          type: "region",
          data: {
            name: fullLabel,
            city: c.city,
            stateProv: c.stateProv,
            country: c.country,
            flag: c.flag,
            type: "city",
          },
        };
      }
      const cityCountry = [c.city, c.country].filter(Boolean).join(", ");
      if (cityCountry && createSlug(cityCountry) === rawSlug) {
        return {
          type: "region",
          data: {
            name: fullLabel && fullLabel !== "UNKNOWN" ? fullLabel : cityCountry.toUpperCase(),
            city: c.city,
            stateProv: c.stateProv,
            country: c.country,
            flag: c.flag,
            type: "city",
          },
        };
      }
    }

    // 2. Known country slug match (e.g., /regions/usa, /regions/united-states, /regions/uk)
    const countryInfo = fixCountryEntity(searchKey, "");
    const countryKey = normalizeCountryKey(searchKey);
    if (countryInfo.flag && countryInfo.flag !== "🏳️" && countryKey) {
      return {
        type: "region",
        data: {
          name: formatCountryDisplayName(countryKey) || countryKey,
          country: countryKey,
          flag: countryInfo.flag,
          type: "country",
        },
      };
    }

    // 3. Bare city slug match against courses (e.g., /regions/denver or /regions/wroclaw)
    const cityCourses = masterCourseList.filter(
      (c) => c.city && createSlug(c.city) === rawSlug,
    );
    if (cityCourses.length > 0) {
      const uniqueCountries = new Set(
        cityCourses
          .map((c) => normalizeCountryKey(c.country))
          .filter(Boolean),
      );
      const best = [...cityCourses].sort(
        (a, b) =>
          Number(b.totalAllTimeRuns || 0) - Number(a.totalAllTimeRuns || 0),
      )[0];
      if (uniqueCountries.size === 1 && best) {
        const fullLabel = formatLocation(best);
        return {
          type: "region",
          data: {
            name: fullLabel && fullLabel !== "UNKNOWN" ? fullLabel : (best.city || searchKey).toUpperCase(),
            city: best.city,
            stateProv: best.stateProv,
            country: best.country,
            flag: best.flag,
            type: "city",
          },
        };
      }
      if (best) {
        return {
          type: "region",
          data: {
            name: (best.city || searchKey).toUpperCase(),
            city: best.city,
            flag: best.flag,
          },
        };
      }
    }

    // 4. Player hometown location match when no course is set in that city yet
    if (atMet) {
      for (const k in atMet) {
        const p = atMet[k];
        if (!p?.location) continue;
        const formattedPlayerLoc = formatLocation(p.location);
        if (
          formattedPlayerLoc &&
          formattedPlayerLoc !== "UNKNOWN" &&
          (createSlug(formattedPlayerLoc) === rawSlug ||
            createSlug(p.location.split(",")[0] || "") === rawSlug)
        ) {
          return {
            type: "region",
            data: {
              name: formattedPlayerLoc,
              country: p.countryName || p.country,
              flag: p.townFlag || p.region || p.flag,
            },
          };
        }
      }
    }

    return { type: "region", data: { name: searchKey.toUpperCase() } };
  }

  return null;
};

export const useInspectorData = () => {
  const location = useLocation();

  const atMet = useDataStore((s) => s.atMet as Record<string, PlayerProfile>);
  const cMet = useDataStore((s) => s.cMet as Record<string, CourseData>);
  const masterCourseList = useDataStore((s) => s.masterCourseList);
  const settersWithImpact = useDataStore((s) => s.settersWithImpact);
  const setterMet = useDataStore((s) => s.setterMet as Record<string, SetterProfile>);
  const teamsAggregated = useDataStore(
    (s) => s.teamsAggregated as unknown as Record<string, Record<string, TeamProfile[]>>,
  );

  // Only recompute when pathname or state changes, ignoring search params/hash
  const locationPathname = location.pathname;
  const locationState = location.state;

  return useMemo(() => {
    const history = [];
    let currentLoc: {
      pathname: string;
      state?: {
        backgroundLocation?: unknown;
        regionMeta?: Record<string, unknown>;
      };
    } | null = {
      pathname: locationPathname,
      state: locationState as
        | { backgroundLocation?: unknown; regionMeta?: Record<string, unknown> }
        | undefined,
    };

    while (currentLoc) {
      const data = getInspectorDataForPath(
        currentLoc.pathname,
        atMet,
        masterCourseList,
        settersWithImpact,
        setterMet,
        teamsAggregated,
        cMet,
      );
      if (data) {
        if (data.type === "region" && currentLoc.state?.regionMeta) {
          history.unshift({
            ...data,
            data: {
              ...(data.data as Record<string, unknown>),
              ...currentLoc.state.regionMeta,
            },
          });
        } else {
          history.unshift(data);
        }
      }
      if (currentLoc.state && currentLoc.state.backgroundLocation) {
        currentLoc = currentLoc.state.backgroundLocation as {
          pathname: string;
          state?: {
            backgroundLocation?: unknown;
            regionMeta?: Record<string, unknown>;
          };
        };
      } else {
        break;
      }
    }

    return {
      current: history.length > 0 ? history[history.length - 1] : null,
      history: history,
      historyIndex: history.length > 0 ? history.length - 1 : -1,
    };
  }, [locationPathname, locationState, atMet, cMet, masterCourseList, settersWithImpact, setterMet, teamsAggregated]);
};

export const useCourseList = () => {
  const { isAllTimeContext } = useURLState();
  return (
    useDataStore((s) => (isAllTimeContext ? s.courseList_AT : s.courseList_2026)) ||
    EMPTY_COURSES
  );
};

export const useTeamList = (): TeamProfile[] => {
  const teamCategory = useAppStore((s) => s.teamCategory);
  const { isAllTimeContext } = useURLState();
  return (
    useDataStore((s) => {
      if (isAllTimeContext) {
        if (teamCategory === "gyms") return s.teamList_gyms_AT;
        if (teamCategory === "teams") return s.teamList_teams_AT;
        return null;
      }
      if (teamCategory === "gyms") return s.teamList_gyms_2026;
      if (teamCategory === "teams") return s.teamList_teams_2026;
      return null;
    }) || EMPTY_TEAMS
  );
};
