import type {
  Feature,
  FeatureCollection,
  LineString,
  Point,
  Polygon,
} from "geojson";
import type { CourseData } from "../../../types";
import { computeDistanceKm } from "../../../lib/geo-utils";
import { parseCourseDifficulty } from "../../../lib/asr-utils";

export const DEFAULT_WORLD_CENTER: [number, number] = [-104.9903, 39.7392]; // Denver, CO [lng, lat] — Apex Movement roots
export const DEFAULT_WORLD_ZOOM = 2.2;
export const SINGLE_PIN_ZOOM = 17.5;

export function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  return computeDistanceKm([lat1, lon1], [lat2, lon2]);
}

export function formatDistanceKm(km: number): string {
  if (!Number.isFinite(km) || km < 0) return "0.00 KM";
  return `${km.toFixed(2)} KM`;
}

export function normalizeHeading(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return ((deg % 360) + 360) % 360;
}

export function shortestAngleDelta(fromDeg: number, toDeg: number): number {
  return ((toDeg - fromDeg + 540) % 360) - 180;
}

export function getCourseDisplayName(fullName: string): string {
  if (!fullName) return "";
  const trimmed = fullName.trim();
  const match = trimmed.match(/^(.*?)(?:\s+SPEED[\s_-]*RUN|\s+SPEEDRUN)/i);
  if (match && match[1].trim()) {
    return match[1].trim();
  }
  const fallbackMatch = trimmed.match(/^(.*?)(?:SPEED[\s_-]*RUN|SPEEDRUN)/i);
  if (fallbackMatch && fallbackMatch[1].trim()) {
    return fallbackMatch[1].trim();
  }
  return trimmed;
}

export function getAtmosphereFog(theme: "light" | "dark", isSatellite: boolean) {
  if (isSatellite) {
    return {
      color: "rgb(18, 24, 38)",
      "high-color": "rgb(9, 13, 24)",
      "horizon-blend": 0.08,
      "space-color": "rgb(4, 6, 12)",
      "star-intensity": 0.45,
    };
  }
  if (theme === "dark") {
    return {
      color: "rgb(14, 18, 28)",
      "high-color": "rgb(8, 12, 22)",
      "horizon-blend": 0.06,
      "space-color": "rgb(3, 4, 8)",
      "star-intensity": 0.35,
    };
  }
  return {
    color: "rgb(232, 236, 244)",
    "high-color": "rgb(198, 210, 232)",
    "horizon-blend": 0.06,
    "space-color": "rgb(220, 226, 238)",
    "star-intensity": 0,
  };
}

export function coordBucketKey(lat: number, lng: number): string {
  // ~1.1m bucket (5 decimal places) so distinct obstacles 2–15m apart stay separated
  // while exact duplicate start coordinates still stack cleanly.
  return `${lat.toFixed(5)},${lng.toFixed(5)}`;
}

export interface CourseGeoProperties {
  courseKey: string;
  name: string;
  shortName: string;
  spotLabel: string;
  coordKey: string;
  runs: number;
  totalBucketRuns: number;
  pinColor: string;
  cleared: boolean;
  clearedCount: number;
  isBoost: boolean;
  boostCount: number;
  stackCount: number;
  isStackTop: boolean;
}

export function buildCoursesGeoJson(
  courses: (CourseData & { isDivider?: boolean })[],
  options?: { clearedSet?: Set<string>; boostMap?: Record<string, unknown> },
): {
  geojson: FeatureCollection<Point, CourseGeoProperties>;
  stacksByCoordKey: Map<string, CourseData[]>;
} {
  const clearedSet = options?.clearedSet;
  const boostMap = options?.boostMap;
  const stacksByCoordKey = new Map<string, CourseData[]>();
  const validCourses: Array<{
    course: CourseData;
    lat: number;
    lng: number;
    coordKey: string;
  }> = [];

  for (const c of courses) {
    if (!c || c.isDivider || !c.parsedCoords) continue;
    const [lat, lng] = c.parsedCoords;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const key = coordBucketKey(lat, lng);
    const existing = stacksByCoordKey.get(key);
    if (existing) {
      existing.push(c);
    } else {
      stacksByCoordKey.set(key, [c]);
    }
    validCourses.push({ course: c, lat, lng, coordKey: key });
  }

  // Sort each stack by highest run count so the flagship course sits on top
  for (const list of stacksByCoordKey.values()) {
    list.sort(
      (a, b) =>
        Number(b.totalAllTimeRuns || b.totalRuns || 0) -
        Number(a.totalAllTimeRuns || a.totalRuns || 0),
    );
  }

  const emittedBuckets = new Set<string>();
  const features: Array<Feature<Point, CourseGeoProperties>> = [];

  for (const { course, lat, lng, coordKey } of validCourses) {
    if (emittedBuckets.has(coordKey)) continue;
    emittedBuckets.add(coordKey);

    const stack = stacksByCoordKey.get(coordKey) || [course];
    const top = stack[0];
    const runs = Number(top.totalAllTimeRuns || top.totalRuns || 0);
    const totalBucketRuns = stack.reduce(
      (acc, item) => acc + Number(item.totalAllTimeRuns || item.totalRuns || 0),
      0,
    );
    // Fire Orange tier intensity based on course activity (iPhone Fire Emoji ramp)
    const pinColor =
      runs >= 50 ? "#cf4108" : runs >= 15 ? "#fe732c" : "#ff9840";
    const clearedCount =
      clearedSet && clearedSet.size > 0
        ? stack.reduce(
            (acc, item) =>
              acc + (clearedSet.has((item.name || "").toUpperCase()) ? 1 : 0),
            0,
          )
        : 0;
    const allCleared = clearedCount > 0 && clearedCount === stack.length;
    const boostCount = boostMap
      ? stack.reduce(
          (acc, item) =>
            acc + (boostMap[(item.name || "").toUpperCase()] ? 1 : 0),
          0,
        )
      : 0;
    const hasBoost = boostCount > 0;
    const rawShort = getCourseDisplayName(top.name || "");
    const upperShort = (rawShort || top.name || "").toUpperCase();
    const compactShort =
      upperShort.length > 22
        ? `${upperShort.slice(0, 21).trimEnd()}…`
        : upperShort;
    const spotLabel =
      stack.length > 1
        ? `${compactShort} +${stack.length - 1}`
        : compactShort;

    features.push({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [lng, lat],
      },
      properties: {
        courseKey: (top.name || "").toUpperCase(),
        name: top.name || "",
        shortName: rawShort,
        spotLabel,
        coordKey,
        runs,
        totalBucketRuns,
        pinColor,
        cleared: allCleared,
        clearedCount,
        isBoost: hasBoost,
        boostCount,
        stackCount: stack.length,
        isStackTop: true,
      },
    });
  }

  return {
    geojson: {
      type: "FeatureCollection",
      features,
    },
    stacksByCoordKey,
  };
}

export function buildSelectedCourseGeoJson(
  course: CourseData | null | undefined,
): FeatureCollection<Point, { name: string }> {
  if (!course?.parsedCoords) {
    return { type: "FeatureCollection", features: [] };
  }
  const [lat, lng] = course.parsedCoords;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { type: "FeatureCollection", features: [] };
  }
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: [lng, lat],
        },
        properties: { name: course.name || "" },
      },
    ],
  };
}

export function buildUserAccuracyGeoJson(
  lat: number,
  lng: number,
  accuracyMeters: number | null,
): FeatureCollection<Polygon> {
  if (!accuracyMeters || !Number.isFinite(accuracyMeters) || accuracyMeters <= 5) {
    return { type: "FeatureCollection", features: [] };
  }
  const clampedMeters = Math.min(accuracyMeters, 5000);
  const steps = 32;
  const coords: Array<[number, number]> = [];
  const distanceKm = clampedMeters / 1000;
  const latDelta = distanceKm / 111.32;
  const lngDelta = distanceKm / (111.32 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));

  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * 2 * Math.PI;
    coords.push([lng + lngDelta * Math.cos(theta), lat + latDelta * Math.sin(theta)]);
  }

  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: {
          type: "Polygon",
          coordinates: [coords],
        },
        properties: {},
      },
    ],
  };
}

export interface ClusterExtent {
  center: [number, number]; // [lng, lat]
  spanLng: number;
  spanLat: number;
  bounds: [[number, number], [number, number]];
}

/**
 * Computes antimeridian-safe bounding extent for a set of [lng, lat] coordinates.
 */
export function computeClusterExtent(
  coords: Array<[number, number]>,
): ClusterExtent | null {
  if (!coords || coords.length === 0) return null;

  let minLat = Infinity;
  let maxLat = -Infinity;
  const lngs: number[] = [];

  for (const [lng, lat] of coords) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    lngs.push((((lng + 180) % 360) + 360) % 360 - 180);
  }

  if (lngs.length === 0) return null;
  lngs.sort((a, b) => a - b);

  let maxGap = -1;
  let gapIndex = 0;
  for (let i = 0; i < lngs.length; i++) {
    const next = i === lngs.length - 1 ? lngs[0] + 360 : lngs[i + 1];
    const gap = next - lngs[i];
    if (gap > maxGap) {
      maxGap = gap;
      gapIndex = i;
    }
  }

  const west = lngs[(gapIndex + 1) % lngs.length];
  let east = lngs[gapIndex];
  if (east < west) east += 360;

  const spanLng = Math.max(0, east - west);
  const spanLat = Math.max(0, maxLat - minLat);

  let centerLng = west + spanLng / 2;
  if (centerLng > 180) centerLng -= 360;
  const centerLat = (minLat + maxLat) / 2;

  return {
    center: [centerLng, centerLat],
    spanLng,
    spanLat,
    bounds: [
      [west, minLat],
      [east > 180 ? east - 360 : east, maxLat],
    ],
  };
}

/**
 * Determines decisive camera target when clicking a cluster so users never get stuck
 * doing tiny zoom increments.
 */
export function resolveClusterClickCamera(
  currentZoom: number,
  expansionZoom: number | null,
  clusterCenter: [number, number],
  extent: ClusterExtent | null,
): { center: [number, number]; zoom: number } {
  const minStepZoom = currentZoom + 2.2;
  const baseTarget =
    typeof expansionZoom === "number" && Number.isFinite(expansionZoom)
      ? Math.max(expansionZoom + 0.5, minStepZoom)
      : minStepZoom;

  if (extent && extent.spanLng < 0.002 && extent.spanLat < 0.002) {
    return {
      center: extent.center,
      zoom: Math.max(baseTarget, SINGLE_PIN_ZOOM),
    };
  }

  return {
    center: extent ? extent.center : clusterCenter,
    zoom: Math.min(16.5, baseTarget),
  };
}

export type CourseDifficultyTier = "all" | "green" | "blue" | "black";
export type CourseDistanceTier = "all" | "short" | "mid" | "long";

export interface CourseDnaFilterState {
  difficulty: CourseDifficultyTier;
  distance: CourseDistanceTier;
  hasVideo: boolean;
  hasBounty: boolean;
}

export const DEFAULT_COURSE_DNA_FILTER: CourseDnaFilterState = {
  difficulty: "all",
  distance: "all",
  hasVideo: false,
  hasBounty: false,
};

export function hasActiveCourseDnaFilter(
  filter: CourseDnaFilterState,
): boolean {
  return (
    filter.difficulty !== "all" ||
    filter.distance !== "all" ||
    filter.hasVideo ||
    filter.hasBounty
  );
}

export function parseCourseMeters(raw?: string | number | null): number {
  if (raw === null || raw === undefined) return 0;
  const match = String(raw).match(/(\d+(?:\.\d+)?)/);
  if (!match) return 0;
  const val = parseFloat(match[1]);
  return Number.isFinite(val) && val > 0 ? val : 0;
}

export function getCourseDifficultyTier(
  raw?: string | null,
): Exclude<CourseDifficultyTier, "all"> | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed === "-" || trimmed.toUpperCase() === "N/A") {
    return null;
  }
  const normalized = parseCourseDifficulty(trimmed);
  const numeric = parseFloat(normalized);
  if (Number.isFinite(numeric) && numeric > 0) {
    if (numeric < 4) return "green";
    if (numeric < 7) return "blue";
    return "black";
  }
  const lower = trimmed.toLowerCase();
  if (lower.includes("green") || lower.includes("🟢")) return "green";
  if (lower.includes("blue") || lower.includes("🔵")) return "blue";
  if (
    lower.includes("black") ||
    lower.includes("⚫") ||
    lower.includes("red")
  ) {
    return "black";
  }
  return null;
}

export function courseHasRulesVideo(course: Partial<CourseData>): boolean {
  const demo = String(course.demoVideo || "").trim();
  if (demo && demo !== "-" && demo.toUpperCase() !== "N/A") return true;
  const vid = String(course.videoUrl || "").trim();
  return Boolean(vid && vid !== "-" && vid.toUpperCase() !== "N/A");
}

export function courseHasActiveBounty(course: Partial<CourseData>): boolean {
  const amt = String(course.bountyAmount || "").trim();
  if (amt && amt !== "-" && amt !== "0" && amt.toUpperCase() !== "N/A") {
    return true;
  }
  const url = String(course.bountyUrl || "").trim();
  return Boolean(url && url !== "-");
}

export function matchesCourseDnaFilter(
  course: Partial<CourseData>,
  filter: CourseDnaFilterState,
): boolean {
  if (filter.hasBounty && !courseHasActiveBounty(course)) {
    return false;
  }
  if (filter.hasVideo && !courseHasRulesVideo(course)) {
    return false;
  }
  if (filter.difficulty !== "all") {
    if (getCourseDifficultyTier(course.difficulty) !== filter.difficulty) {
      return false;
    }
  }
  if (filter.distance !== "all") {
    const meters = parseCourseMeters(course.length);
    if (meters <= 0) return false;
    if (filter.distance === "short" && meters >= 30) return false;
    if (filter.distance === "mid" && (meters < 30 || meters > 75)) return false;
    if (filter.distance === "long" && meters <= 75) return false;
  }
  return true;
}

export interface SessionRouteStop {
  name: string;
  order: number;
  coords: [number, number]; // [lat, lng]
}

export interface SessionRouteStopProperties {
  name: string;
  order: number;
  label: string;
}

export function buildSessionRouteGeoJson(stops: SessionRouteStop[] = []): {
  lineGeoJson: FeatureCollection<LineString>;
  stopsGeoJson: FeatureCollection<Point, SessionRouteStopProperties>;
} {
  const validStops = stops.filter(
    (s) =>
      s &&
      Array.isArray(s.coords) &&
      s.coords.length === 2 &&
      Number.isFinite(s.coords[0]) &&
      Number.isFinite(s.coords[1]),
  );

  const stopFeatures: Array<Feature<Point, SessionRouteStopProperties>> =
    validStops.map((stop, idx) => {
      const order = idx + 1;
      return {
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: [stop.coords[1], stop.coords[0]],
        },
        properties: {
          name: stop.name,
          order,
          label: String(order),
        },
      };
    });

  const lineFeatures: Array<Feature<LineString>> =
    validStops.length >= 2
      ? [
          {
            type: "Feature",
            geometry: {
              type: "LineString",
              coordinates: validStops.map((s) => [s.coords[1], s.coords[0]]),
            },
            properties: {},
          },
        ]
      : [];

  return {
    lineGeoJson: {
      type: "FeatureCollection",
      features: lineFeatures,
    },
    stopsGeoJson: {
      type: "FeatureCollection",
      features: stopFeatures,
    },
  };
}
