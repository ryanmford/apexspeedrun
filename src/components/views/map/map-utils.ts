import type { Feature, FeatureCollection, Point, Polygon } from "geojson";
import type { CourseData } from "../../../types";
import { computeDistanceKm } from "../../../lib/geo-utils";

export const DEFAULT_WORLD_CENTER: [number, number] = [-98.5, 39.8]; // [lng, lat]
export const DEFAULT_WORLD_ZOOM = 2.2;
export const SINGLE_PIN_ZOOM = 14.5;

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
  // ~11m bucket so courses set at the exact same park/spot stack cleanly
  return `${lat.toFixed(4)},${lng.toFixed(4)}`;
}

export interface CourseGeoProperties {
  courseKey: string;
  name: string;
  shortName: string;
  coordKey: string;
  runs: number;
  pinColor: string;
  cleared: boolean;
  isBoost: boolean;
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
    // Electric Blue tier intensity based on course activity
    const pinColor =
      runs >= 50 ? "#2563eb" : runs >= 15 ? "#3b82f6" : "#60a5fa";
    const allCleared =
      Boolean(clearedSet && clearedSet.size > 0) &&
      stack.every((item) => clearedSet!.has((item.name || "").toUpperCase()));
    const hasBoost =
      Boolean(boostMap) &&
      stack.some((item) => Boolean(boostMap![(item.name || "").toUpperCase()]));

    features.push({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [lng, lat],
      },
      properties: {
        courseKey: (top.name || "").toUpperCase(),
        name: top.name || "",
        shortName: getCourseDisplayName(top.name || ""),
        coordKey,
        runs,
        pinColor,
        cleared: allCleared,
        isBoost: hasBoost,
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
