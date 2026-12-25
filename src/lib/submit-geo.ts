import {
  createTimeoutSignal,
  fixCountryEntity,
  getCombinedFlags,
  isIsoDateArtifactOceanCoords,
  normalizeCountryName,
  normalizeForSearch,
  normalizeName,
} from "./asr-utils";
import { computeDistanceKm } from "./geo-utils";
import { getMapboxAccessToken } from "./mapbox";
import type { CourseData, PlayerProfile, SetterProfile } from "../types";

export interface ParsedCoordinates {
  lat: number;
  lng: number;
  formatted: string;
}

export interface NearbyCoursePin {
  name: string;
  lat: number;
  lng: number;
  length?: string;
}

export interface ClosestCourseMatch {
  name: string;
  meters: number;
  length?: string;
}

export interface PlaceSearchResult {
  id: string;
  name: string;
  placeName: string;
  lat: number;
  lng: number;
  city: string;
  state: string;
  country: string;
  formattedLocation: string;
}

export interface PersonSuggestion {
  key: string;
  name: string;
  gender?: "M" | "F";
  flag?: string;
  subtitle: string;
  weight: number;
  searchKey: string;
}

export interface MapboxGeocodeFeature {
  id?: string;
  text?: string;
  place_name?: string;
  center?: [number, number];
  place_type?: string[];
  context?: Array<{ id?: string; text?: string }>;
}

/**
 * Validates and normalizes a `lat, lng` coordinate string to 6 decimal places (~0.11m precision).
 */
export function parseAndFormatCoordinates(
  raw: string | null | undefined,
): ParsedCoordinates | null {
  if (!raw) return null;
  const cleaned = String(raw).trim();
  const match = cleaned.match(
    /^(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/,
  );
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180 ||
    (Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6) ||
    isIsoDateArtifactOceanCoords(lat, lng)
  ) {
    return null;
  }
  return {
    lat,
    lng,
    formatted: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
  };
}

export function extractFirstUrlFromText(raw: string): string {
  const match = String(raw || "").match(/https?:\/\/[^\s"'<>]+/i);
  return match ? match[0].trim() : "";
}

/**
 * Extracts coordinates from an expanded Google Maps URL (`!3dLAT!4dLNG`, `?q=lat,lng`, or `@lat,lng`)
 * or a direct `lat, lng` paste.
 */
export function extractCoordsFromMapsUrl(
  rawUrl: string | null | undefined,
): ParsedCoordinates | null {
  if (!rawUrl) return null;
  const s = String(rawUrl).trim();
  if (!s) return null;

  const direct = parseAndFormatCoordinates(s);
  if (direct) return direct;

  // Prefer exact pin coordinates (!3dLAT!4dLNG) over viewport center (@LAT,LNG)
  const bangMatches = Array.from(
    s.matchAll(/!3d(-?\d{1,2}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/g),
  );
  if (bangMatches.length > 0) {
    const last = bangMatches[bangMatches.length - 1];
    const parsed = parseAndFormatCoordinates(`${last[1]}, ${last[2]}`);
    if (parsed) return parsed;
  }

  const candidateUrl = extractFirstUrlFromText(s) || s;
  try {
    const parsedUrl = new URL(candidateUrl);
    for (const key of ["q", "ll", "query", "destination", "center"]) {
      const val = parsedUrl.searchParams.get(key);
      if (val) {
        const parsed = parseAndFormatCoordinates(val);
        if (parsed) return parsed;
      }
    }
  } catch {
    // Fall through to @lat,lng pattern
  }

  const atMatch = s.match(/@(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/);
  if (atMatch) {
    const parsed = parseAndFormatCoordinates(`${atMatch[1]}, ${atMatch[2]}`);
    if (parsed) return parsed;
  }

  return null;
}

export function normalizeGeocodedLocation(input: {
  city?: string;
  state?: string;
  country?: string;
}): { city: string; state: string; country: string; formatted: string } {
  const city = String(input.city || "").trim();
  const state = String(input.state || "").trim();
  const rawCountry = String(input.country || "").trim();
  let country = rawCountry;
  if (rawCountry) {
    const normalized = normalizeCountryName(rawCountry);
    const fixed = fixCountryEntity(normalized || rawCountry, "");
    country = (fixed.name || normalized || rawCountry).trim();
    if (/^united states(?: of america)?$/i.test(country)) {
      country = "USA";
    } else if (/^united kingdom$/i.test(country)) {
      country = "UK";
    }
  }

  const includeState =
    Boolean(state) &&
    state.toLowerCase() !== city.toLowerCase() &&
    (country === "USA" ||
      country === "Canada" ||
      country === "Australia" ||
      !city);

  const parts = [city, includeState ? state : "", country].filter(Boolean);
  return {
    city,
    state,
    country,
    formatted: parts.join(", "),
  };
}

/**
 * Extracts normalized `{ city, state, country, formatted }` from Mapbox Geocoding v5 features.
 * Prioritizes `place` over `locality` while preserving unincorporated town fallbacks.
 */
export function parseMapboxReverseFeatures(
  features: MapboxGeocodeFeature[],
): { city: string; state: string; country: string; formatted: string } | null {
  let placeCity = "";
  let localityCity = "";
  let districtCity = "";
  let neighborhoodCity = "";
  let state = "";
  let country = "";

  for (const f of features) {
    const types = f.place_type || [];
    if (!placeCity && types.includes("place") && f.text) placeCity = f.text;
    if (!localityCity && types.includes("locality") && f.text)
      localityCity = f.text;
    if (!districtCity && types.includes("district") && f.text)
      districtCity = f.text;
    if (!neighborhoodCity && types.includes("neighborhood") && f.text)
      neighborhoodCity = f.text;
    if (!state && types.includes("region") && f.text) state = f.text;
    if (!country && types.includes("country") && f.text) country = f.text;

    for (const ctx of f.context || []) {
      const cid = ctx.id || "";
      if (!placeCity && cid.startsWith("place.") && ctx.text)
        placeCity = ctx.text;
      if (!localityCity && cid.startsWith("locality.") && ctx.text)
        localityCity = ctx.text;
      if (!districtCity && cid.startsWith("district.") && ctx.text)
        districtCity = ctx.text;
      if (!neighborhoodCity && cid.startsWith("neighborhood.") && ctx.text) {
        neighborhoodCity = ctx.text;
      }
      if (!state && cid.startsWith("region.") && ctx.text) state = ctx.text;
      if (!country && cid.startsWith("country.") && ctx.text) country = ctx.text;
    }
  }

  const city = placeCity || localityCity || districtCity || neighborhoodCity;
  if (!city && !country) return null;
  return normalizeGeocodedLocation({ city, state, country });
}

export async function reverseGeocodeMapbox(
  lat: number,
  lng: number,
): Promise<{
  city: string;
  state: string;
  country: string;
  formatted: string;
} | null> {
  try {
    const token = getMapboxAccessToken();
    if (!token) return null;
    // Note (SKILL-035): Mapbox Geocoding v5 returns HTTP 422 if `limit` is combined with multiple `types`.
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${lng.toFixed(6)},${lat.toFixed(6)}.json?types=place,locality,region,country&language=en&access_token=${encodeURIComponent(token)}`;
    const resp = await fetch(url, { signal: createTimeoutSignal(6000) });
    if (!resp.ok) return null;
    const json = (await resp.json()) as { features?: MapboxGeocodeFeature[] };
    return parseMapboxReverseFeatures(json.features || []);
  } catch {
    return null;
  }
}

export async function forwardGeocodeMapbox(
  query: string,
  proximity?: [number, number] | null,
  externalSignal?: AbortSignal,
): Promise<PlaceSearchResult[]> {
  const clean = query.trim();
  if (clean.length < 2) return [];
  try {
    const token = getMapboxAccessToken();
    if (!token) return [];
    const proxParam = proximity
      ? `&proximity=${proximity[1].toFixed(4)},${proximity[0].toFixed(4)}`
      : "";
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(clean)}.json?limit=5&types=poi,address,neighborhood,locality,place&language=en${proxParam}&access_token=${encodeURIComponent(token)}`;
    const resp = await fetch(url, {
      signal: externalSignal ?? createTimeoutSignal(6000),
    });
    if (!resp.ok) return [];
    const json = (await resp.json()) as { features?: MapboxGeocodeFeature[] };
    const out: PlaceSearchResult[] = [];
    for (const f of json.features || []) {
      if (!f.center || f.center.length < 2) continue;
      const [lng, lat] = f.center;
      const parsed = parseMapboxReverseFeatures([f]);
      out.push({
        id: f.id || `${lat},${lng}`,
        name: f.text || f.place_name || clean,
        placeName: f.place_name || f.text || clean,
        lat,
        lng,
        city: parsed?.city || "",
        state: parsed?.state || "",
        country: parsed?.country || "",
        formattedLocation: parsed?.formatted || "",
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function extractCoursePins(
  courses: ReadonlyArray<CourseData> | null | undefined,
): NearbyCoursePin[] {
  if (!courses?.length) return [];
  const pins: NearbyCoursePin[] = [];
  for (const c of courses) {
    if (!c?.name) continue;
    let lat: number | null = null;
    let lng: number | null = null;
    if (
      Array.isArray(c.parsedCoords) &&
      c.parsedCoords.length === 2 &&
      Number.isFinite(c.parsedCoords[0]) &&
      Number.isFinite(c.parsedCoords[1])
    ) {
      lat = c.parsedCoords[0];
      lng = c.parsedCoords[1];
    } else if (c.coordinates) {
      const parsed = parseAndFormatCoordinates(c.coordinates);
      if (parsed) {
        lat = parsed.lat;
        lng = parsed.lng;
      }
    }
    if (lat !== null && lng !== null) {
      pins.push({
        name: c.name,
        lat,
        lng,
        length: c.length ? String(c.length).trim() : undefined,
      });
    }
  }
  return pins;
}

/**
 * Detects whether a candidate start-block coordinate falls within `thresholdMeters` (default 25m)
 * of an already-verified ASR course.
 */
export function findClosestCourseWithinMeters(
  lat: number,
  lng: number,
  pins: ReadonlyArray<NearbyCoursePin>,
  thresholdMeters = 25,
): ClosestCourseMatch | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || pins.length === 0) {
    return null;
  }
  let best: ClosestCourseMatch | null = null;
  for (const item of pins) {
    const meters = Math.round(
      computeDistanceKm([lat, lng], [item.lat, item.lng]) * 1000,
    );
    if (meters <= thresholdMeters && (!best || meters < best.meters)) {
      best = {
        name: item.name,
        meters,
        length: item.length,
      };
    }
  }
  return best;
}

export function rankPersonMatch(rawLabel: string, normQuery: string): number {
  const norm = normalizeForSearch(rawLabel);
  if (!norm || !normQuery) return 3;
  if (norm === normQuery) return 0;
  if (norm.startsWith(normQuery)) return 1;
  if (norm.includes(` ${normQuery}`)) return 2;
  return 3;
}

export function buildPersonSuggestions(
  atMet?: Record<string, PlayerProfile> | null,
  setterMet?: Record<string, SetterProfile> | null,
  mode: "run" | "course" = "run",
): PersonSuggestion[] {
  const map = new Map<string, PersonSuggestion>();

  for (const profile of Object.values(atMet || {})) {
    if (!profile?.name || profile.isDivider) continue;
    const key = normalizeName(profile.name);
    if (!key) continue;
    const runs = Number(profile.runs || profile.totalAllTimeRuns || 0);
    const sets = Number(profile.sets || 0);
    const flags = getCombinedFlags(
      profile.townFlag || profile.flag || "",
      profile.gymFlag || "",
    );
    const subtitle =
      mode === "course" && sets > 0
        ? `${sets} ${sets === 1 ? "set" : "sets"}`
        : runs > 0
          ? `${runs} ${runs === 1 ? "run" : "runs"}`
          : profile.gender === "F"
            ? "WOMEN"
            : "MEN";
    map.set(key, {
      key,
      name: profile.name,
      gender: profile.gender === "F" ? "F" : "M",
      flag: flags && flags !== "🏳️" ? flags : undefined,
      subtitle,
      weight: mode === "course" ? sets * 5 + runs : runs * 3 + sets,
      searchKey: normalizeForSearch(
        `${profile.name} ${profile.countryName || ""} ${profile.homeGym || ""}`,
      ),
    });
  }

  for (const setter of Object.values(setterMet || {})) {
    if (!setter?.name) continue;
    const key = normalizeName(setter.name);
    if (!key) continue;
    const sets = Number(setter.sets || 0);
    const existing = map.get(key);
    if (existing) {
      if (mode === "course" && sets > 0) {
        existing.subtitle = `${sets} ${sets === 1 ? "set" : "sets"}`;
        existing.weight = Math.max(existing.weight, sets * 5);
      }
      continue;
    }
    const flags = getCombinedFlags(
      setter.townFlag || "",
      setter.gymFlag || "",
    );
    map.set(key, {
      key,
      name: setter.name,
      flag: flags && flags !== "🏳️" ? flags : undefined,
      subtitle: sets > 0 ? `${sets} ${sets === 1 ? "set" : "sets"}` : "Setter",
      weight: sets * 5,
      searchKey: normalizeForSearch(
        `${setter.name} ${setter.countryName || ""} ${setter.homeGym || ""}`,
      ),
    });
  }

  return Array.from(map.values());
}
