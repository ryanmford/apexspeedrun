import type {
  Feature,
  FeatureCollection,
  LineString,
  Point,
  Polygon,
} from "geojson";
import type { CourseData } from "../../../types";
import {
  buildStreetViewPanoUrl,
  computeDistanceKm,
} from "../../../lib/geo-utils";
import {
  getCourseRating,
  getCourseTierConfig,
  parseCourseRatingRangesList,
  type CourseRatingTierId,
} from "../../../lib/asr-utils";

export { buildStreetViewPanoUrl };

export const DEFAULT_WORLD_CENTER: [number, number] = [-104.9903, 39.7392]; // Denver, CO [lng, lat] — Apex Movement roots
export const DEFAULT_WORLD_ZOOM = 2.2;
export const DEFAULT_WORLD_MOBILE_ZOOM = 1.8;
export const SINGLE_PIN_ZOOM = 17.5;

export type WorldRegionId =
  | "north_america"
  | "south_america"
  | "europe"
  | "middle_east"
  | "south_asia"
  | "east_se_asia"
  | "oceania"
  | "africa";

export interface WorldRegionPreset {
  regionId: WorldRegionId;
  center: [number, number]; // [lng, lat]
  zoomDesktop: number;
  zoomMobile: number;
}

export interface ResolvedWorldView {
  regionId: WorldRegionId;
  center: [number, number]; // [lng, lat]
  zoom: number;
}

/**
 * Macro-region globe presets calibrated to replicate North America's Denver framing
 * across every continent with subtle per-region zoom adjustments.
 */
export const WORLD_REGION_PRESETS: Readonly<
  Record<WorldRegionId, WorldRegionPreset>
> = {
  north_america: {
    regionId: "north_america",
    center: DEFAULT_WORLD_CENTER,
    zoomDesktop: DEFAULT_WORLD_ZOOM,
    zoomMobile: DEFAULT_WORLD_MOBILE_ZOOM,
  },
  south_america: {
    regionId: "south_america",
    center: [-60.0, -18.0],
    zoomDesktop: 2.2,
    zoomMobile: 1.8,
  },
  europe: {
    regionId: "europe",
    center: [10.5, 50.5],
    zoomDesktop: 2.5,
    zoomMobile: 2.1,
  },
  middle_east: {
    regionId: "middle_east",
    center: [42.0, 27.0],
    zoomDesktop: 2.4,
    zoomMobile: 2.0,
  },
  south_asia: {
    regionId: "south_asia",
    center: [79.0, 22.0],
    zoomDesktop: 2.4,
    zoomMobile: 2.0,
  },
  east_se_asia: {
    regionId: "east_se_asia",
    center: [116.0, 24.0],
    zoomDesktop: 2.3,
    zoomMobile: 1.9,
  },
  oceania: {
    regionId: "oceania",
    center: [144.0, -28.0],
    zoomDesktop: 2.35,
    zoomMobile: 1.95,
  },
  africa: {
    regionId: "africa",
    center: [20.0, 2.0],
    zoomDesktop: 2.1,
    zoomMobile: 1.7,
  },
};

const SOUTH_AMERICA_TZ_CITIES = new Set([
  "araguaina",
  "asuncion",
  "bahia",
  "belem",
  "boa_vista",
  "bogota",
  "buenos_aires",
  "campo_grande",
  "caracas",
  "catamarca",
  "cayenne",
  "cordoba",
  "cuiaba",
  "eirunepe",
  "fortaleza",
  "guayaquil",
  "guyana",
  "jujuy",
  "la_paz",
  "lima",
  "maceio",
  "manaus",
  "mendoza",
  "montevideo",
  "noronha",
  "paramaribo",
  "porto_acre",
  "porto_velho",
  "recife",
  "rio_branco",
  "rosario",
  "santarem",
  "santiago",
  "sao_paulo",
]);

const MIDDLE_EAST_TZ_CITIES = new Set([
  "aden",
  "amman",
  "baghdad",
  "bahrain",
  "baku",
  "beirut",
  "damascus",
  "dubai",
  "gaza",
  "hebron",
  "istanbul",
  "jerusalem",
  "kuwait",
  "muscat",
  "nicosia",
  "qatar",
  "riyadh",
  "tbilisi",
  "tehran",
  "tel_aviv",
  "yerevan",
]);

const SOUTH_ASIA_TZ_CITIES = new Set([
  "almaty",
  "aqtau",
  "aqtobe",
  "ashgabat",
  "ashkhabad",
  "atyrau",
  "bishkek",
  "calcutta",
  "colombo",
  "dacca",
  "dhaka",
  "dushanbe",
  "kabul",
  "karachi",
  "kathmandu",
  "katmandu",
  "kolkata",
  "oral",
  "qostanay",
  "qyzylorda",
  "samarkand",
  "tashkent",
  "thimbu",
  "thimphu",
]);

const LEGACY_TZ_REGION_MAP: Readonly<Record<string, WorldRegionId>> = {
  est: "north_america",
  est5edt: "north_america",
  cst6cdt: "north_america",
  mst: "north_america",
  mst7mdt: "north_america",
  pst8pdt: "north_america",
  hst: "north_america",
  cuba: "north_america",
  jamaica: "north_america",
  navajo: "north_america",
  gb: "europe",
  "gb-eire": "europe",
  eire: "europe",
  cet: "europe",
  met: "europe",
  eet: "europe",
  wet: "europe",
  iceland: "europe",
  poland: "europe",
  portugal: "europe",
  "w-su": "europe",
  israel: "middle_east",
  turkey: "middle_east",
  iran: "middle_east",
  egypt: "africa",
  libya: "africa",
  japan: "east_se_asia",
  rok: "east_se_asia",
  hongkong: "east_se_asia",
  singapore: "east_se_asia",
  prc: "east_se_asia",
  roc: "east_se_asia",
  nz: "oceania",
  "nz-chat": "oceania",
};

const SOUTH_AMERICA_ISO_CODES = new Set([
  "AR",
  "BO",
  "BR",
  "CL",
  "CO",
  "EC",
  "FK",
  "GF",
  "GY",
  "PE",
  "PY",
  "SR",
  "UY",
  "VE",
]);

const EUROPE_ISO_CODES = new Set([
  "AD",
  "AL",
  "AT",
  "AX",
  "BA",
  "BE",
  "BG",
  "BY",
  "CH",
  "CZ",
  "DE",
  "DK",
  "EE",
  "ES",
  "FI",
  "FO",
  "FR",
  "GB",
  "GG",
  "GI",
  "GR",
  "HR",
  "HU",
  "IE",
  "IM",
  "IS",
  "IT",
  "JE",
  "LI",
  "LT",
  "LU",
  "LV",
  "MC",
  "MD",
  "ME",
  "MK",
  "MT",
  "NL",
  "NO",
  "PL",
  "PT",
  "RO",
  "RS",
  "RU",
  "SE",
  "SI",
  "SJ",
  "SK",
  "SM",
  "UA",
  "VA",
  "XK",
]);

const MIDDLE_EAST_ISO_CODES = new Set([
  "AE",
  "AM",
  "AZ",
  "BH",
  "CY",
  "GE",
  "IL",
  "IQ",
  "IR",
  "JO",
  "KW",
  "LB",
  "OM",
  "PS",
  "QA",
  "SA",
  "SY",
  "TR",
  "YE",
]);

const SOUTH_ASIA_ISO_CODES = new Set([
  "AF",
  "BD",
  "BT",
  "IN",
  "KG",
  "KZ",
  "LK",
  "MV",
  "NP",
  "PK",
  "TJ",
  "TM",
  "UZ",
]);

const EAST_SE_ASIA_ISO_CODES = new Set([
  "BN",
  "CN",
  "HK",
  "ID",
  "JP",
  "KH",
  "KP",
  "KR",
  "LA",
  "MM",
  "MN",
  "MO",
  "MY",
  "PH",
  "SG",
  "TH",
  "TL",
  "TW",
  "VN",
]);

const OCEANIA_ISO_CODES = new Set([
  "AS",
  "AU",
  "CK",
  "FJ",
  "FM",
  "GU",
  "KI",
  "MH",
  "MP",
  "NC",
  "NF",
  "NR",
  "NU",
  "NZ",
  "PF",
  "PG",
  "PN",
  "PW",
  "SB",
  "TK",
  "TO",
  "TV",
  "VU",
  "WF",
  "WS",
]);

const AFRICA_ISO_CODES = new Set([
  "AO",
  "BF",
  "BI",
  "BJ",
  "BW",
  "CD",
  "CF",
  "CG",
  "CI",
  "CM",
  "CV",
  "DJ",
  "DZ",
  "EG",
  "EH",
  "ER",
  "ET",
  "GA",
  "GH",
  "GM",
  "GN",
  "GQ",
  "GW",
  "KE",
  "KM",
  "LR",
  "LS",
  "LY",
  "MA",
  "MG",
  "ML",
  "MR",
  "MU",
  "MW",
  "MZ",
  "NA",
  "NE",
  "NG",
  "RE",
  "RW",
  "SC",
  "SD",
  "SL",
  "SN",
  "SO",
  "SS",
  "ST",
  "SZ",
  "TD",
  "TG",
  "TN",
  "TZ",
  "UG",
  "YT",
  "ZA",
  "ZM",
  "ZW",
]);

const NORTH_AMERICA_ISO_CODES = new Set([
  "AG",
  "AI",
  "AW",
  "BB",
  "BL",
  "BM",
  "BQ",
  "BS",
  "BZ",
  "CA",
  "CR",
  "CU",
  "CW",
  "DM",
  "DO",
  "GD",
  "GL",
  "GP",
  "GT",
  "HN",
  "HT",
  "JM",
  "KN",
  "KY",
  "LC",
  "MF",
  "MQ",
  "MS",
  "MX",
  "NI",
  "PA",
  "PM",
  "PR",
  "SV",
  "SX",
  "TC",
  "TT",
  "US",
  "VC",
  "VG",
  "VI",
]);

export function classifyCoordsToWorldRegion(
  coords: [number, number] | null | undefined,
): WorldRegionId | null {
  if (
    !Array.isArray(coords) ||
    coords.length !== 2 ||
    !Number.isFinite(coords[0]) ||
    !Number.isFinite(coords[1])
  ) {
    return null;
  }
  const [lat, rawLng] = coords;
  const lng = ((((rawLng + 180) % 360) + 360) % 360) - 180;

  // Western Hemisphere & South Pacific
  if (lng < -25) {
    if (lat < 0 && lng < -110) return "oceania";
    if ((lat < 13 && lng >= -82) || (lat < 5 && lng >= -95)) {
      return "south_america";
    }
    return "north_america";
  }

  // Eastern Hemisphere
  if ((lat < -10.5 && lng >= 110) || (lat < 0 && lng >= 140) || (lat < 20 && lng >= 140)) {
    return "oceania";
  }
  if (lng > 93) {
    return "east_se_asia";
  }
  if (lng > 63 && lat >= 5 && lat <= 55) {
    return "south_asia";
  }
  if (lat >= 12 && lat < 41 && lng >= 32 && lng <= 63) {
    return "middle_east";
  }
  if ((lat >= 35 && lng < 32) || (lat >= 41 && lng <= 63)) {
    return "europe";
  }
  if (lat >= -40 && lat < 36 && lng <= 63) {
    return "africa";
  }
  return "north_america";
}

export function classifyTimeZoneToWorldRegion(
  timeZone: string | null | undefined,
): WorldRegionId | null {
  const raw = String(timeZone || "").trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();

  // Privacy-spoofed / ambiguous UTC zones return null so caller can fall through
  if (
    lower === "utc" ||
    lower === "gmt" ||
    lower === "gmt0" ||
    lower === "gmt+0" ||
    lower === "gmt-0" ||
    lower === "uct" ||
    lower === "universal" ||
    lower === "zulu" ||
    lower.startsWith("etc/")
  ) {
    return null;
  }

  if (LEGACY_TZ_REGION_MAP[lower]) {
    return LEGACY_TZ_REGION_MAP[lower];
  }

  const parts = lower.split("/");
  const area = parts[0];
  const sub = parts[1] || "";
  const leaf = parts[parts.length - 1] || "";

  if (area === "us" || area === "canada" || area === "mexico") {
    return "north_america";
  }
  if (area === "brazil" || area === "chile") {
    return "south_america";
  }
  if (area === "america") {
    if (sub === "argentina" || SOUTH_AMERICA_TZ_CITIES.has(sub) || SOUTH_AMERICA_TZ_CITIES.has(leaf)) {
      return "south_america";
    }
    return "north_america";
  }
  if (area === "europe") {
    return "europe";
  }
  if (area === "africa") {
    return "africa";
  }
  if (area === "australia") {
    return "oceania";
  }
  if (area === "pacific") {
    if (sub === "honolulu" || sub === "johnston" || sub === "midway") {
      return "north_america";
    }
    if (sub === "galapagos" || sub === "easter") {
      return "south_america";
    }
    return "oceania";
  }
  if (area === "atlantic") {
    if (sub === "bermuda") return "north_america";
    if (sub === "stanley" || sub === "south_georgia") return "south_america";
    if (sub === "cape_verde" || sub === "st_helena") return "africa";
    return "europe";
  }
  if (area === "indian") {
    if (sub === "maldives" || sub === "chagos") return "south_asia";
    if (sub === "christmas" || sub === "cocos") return "oceania";
    return "africa";
  }
  if (area === "asia") {
    if (MIDDLE_EAST_TZ_CITIES.has(sub) || MIDDLE_EAST_TZ_CITIES.has(leaf)) {
      return "middle_east";
    }
    if (SOUTH_ASIA_TZ_CITIES.has(sub) || SOUTH_ASIA_TZ_CITIES.has(leaf)) {
      return "south_asia";
    }
    return "east_se_asia";
  }

  return null;
}

export function classifyLanguagesToWorldRegion(
  languages: readonly string[] | null | undefined,
): WorldRegionId | null {
  if (!languages || languages.length === 0) return null;

  for (const tag of languages) {
    const clean = String(tag || "").trim();
    if (!clean) continue;
    const subtags = clean.split(/[-_]/);
    if (subtags.length < 2) continue;

    for (let i = 1; i < subtags.length; i++) {
      const part = subtags[i];
      if (part === "419") return "south_america";
      if (/^[A-Za-z]{2}$/.test(part)) {
        const code = part.toUpperCase();
        if (NORTH_AMERICA_ISO_CODES.has(code)) return "north_america";
        if (SOUTH_AMERICA_ISO_CODES.has(code)) return "south_america";
        if (EUROPE_ISO_CODES.has(code)) return "europe";
        if (MIDDLE_EAST_ISO_CODES.has(code)) return "middle_east";
        if (SOUTH_ASIA_ISO_CODES.has(code)) return "south_asia";
        if (EAST_SE_ASIA_ISO_CODES.has(code)) return "east_se_asia";
        if (OCEANIA_ISO_CODES.has(code)) return "oceania";
        if (AFRICA_ISO_CODES.has(code)) return "africa";
      }
    }
  }
  return null;
}

export interface ResolveRegionalWorldViewOptions {
  isMobile?: boolean;
  userLocation?: [number, number] | null; // [lat, lng]
  timeZone?: string | null;
  languages?: readonly string[] | null;
}

/**
 * Synchronously resolves the user's macro-region globe framing with zero network I/O
 * and zero permission prompts:
 * 1. In-session GPS (`userLocation`) if already granted
 * 2. Browser IANA timezone (`Intl.DateTimeFormat().resolvedOptions().timeZone`)
 * 3. Browser BCP-47 region subtags (`navigator.languages`) when timezone is UTC/unknown
 * 4. Canonical North America / Denver fallback
 */
export function resolveRegionalWorldView(
  options: ResolveRegionalWorldViewOptions = {},
): ResolvedWorldView {
  const isMobile =
    typeof options.isMobile === "boolean"
      ? options.isMobile
      : typeof window !== "undefined" && window.innerWidth < 768;

  let regionId: WorldRegionId | null = classifyCoordsToWorldRegion(
    options.userLocation,
  );

  if (!regionId) {
    let tz = options.timeZone;
    if (tz === undefined) {
      try {
        tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      } catch {
        tz = null;
      }
    }
    regionId = classifyTimeZoneToWorldRegion(tz);
  }

  if (!regionId) {
    let langs = options.languages;
    if (langs === undefined && typeof navigator !== "undefined") {
      langs =
        Array.isArray(navigator.languages) && navigator.languages.length > 0
          ? navigator.languages
          : navigator.language
            ? [navigator.language]
            : null;
    }
    regionId = classifyLanguagesToWorldRegion(langs);
  }

  const preset = WORLD_REGION_PRESETS[regionId || "north_america"];
  return {
    regionId: preset.regionId,
    center: preset.center,
    zoom: isMobile ? preset.zoomMobile : preset.zoomDesktop,
  };
}

export const COARSE_HOME_ANCHOR_STORAGE_KEY = "asr_coarse_home_anchor_v1";
const COARSE_HOME_ANCHOR_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const COARSE_GRID_DEG = 0.05; // ~5.5 km coarse rounding for privacy & cache stability

/**
 * Rounds coordinates to ~5.5 km and persists a coarse regional anchor in localStorage
 * so reopening the PWA keeps nearest-course and geocoding biases warm without re-prompting GPS.
 */
export function saveCoarseHomeAnchor(
  coords: [number, number] | null | undefined,
): void {
  if (
    typeof window === "undefined" ||
    !Array.isArray(coords) ||
    coords.length !== 2 ||
    !Number.isFinite(coords[0]) ||
    !Number.isFinite(coords[1])
  ) {
    return;
  }
  const lat = Math.round(coords[0] / COARSE_GRID_DEG) * COARSE_GRID_DEG;
  const lng = Math.round(coords[1] / COARSE_GRID_DEG) * COARSE_GRID_DEG;
  try {
    window.localStorage.setItem(
      COARSE_HOME_ANCHOR_STORAGE_KEY,
      JSON.stringify({
        lat: Number(lat.toFixed(4)),
        lng: Number(lng.toFixed(4)),
        savedAt: Date.now(),
      }),
    );
  } catch {
    // ignore storage errors
  }
}

export function loadCoarseHomeAnchor(
  nowMs: number = Date.now(),
): [number, number] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(COARSE_HOME_ANCHOR_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      lat?: unknown;
      lng?: unknown;
      savedAt?: unknown;
    };
    if (
      typeof parsed?.lat !== "number" ||
      typeof parsed?.lng !== "number" ||
      !Number.isFinite(parsed.lat) ||
      !Number.isFinite(parsed.lng) ||
      parsed.lat < -90 ||
      parsed.lat > 90 ||
      parsed.lng < -180 ||
      parsed.lng > 180
    ) {
      return null;
    }
    if (
      typeof parsed.savedAt === "number" &&
      nowMs - parsed.savedAt > COARSE_HOME_ANCHOR_TTL_MS
    ) {
      return null;
    }
    return [parsed.lat, parsed.lng];
  } catch {
    return null;
  }
}

export interface SoftProximityAnchor {
  coords: [number, number]; // [lat, lng]
  source: "gps" | "anchor" | "region";
}

export function getSoftProximityAnchor(
  liveUserLocation?: [number, number] | null,
): SoftProximityAnchor {
  if (
    Array.isArray(liveUserLocation) &&
    liveUserLocation.length === 2 &&
    Number.isFinite(liveUserLocation[0]) &&
    Number.isFinite(liveUserLocation[1])
  ) {
    return { coords: liveUserLocation, source: "gps" };
  }
  const cached = loadCoarseHomeAnchor();
  if (cached) {
    return { coords: cached, source: "anchor" };
  }
  const regional = resolveRegionalWorldView();
  return {
    coords: [regional.center[1], regional.center[0]],
    source: "region",
  };
}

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
  tierEntryCount: number;
  tierCoreCount: number;
  tierSolidCount: number;
  tierHardCount: number;
  tierApexCount: number;
  videoUrl: string;
  lengthMeters: number;
  elevationMeters: number;
  hasElevation: boolean;
  isSignedElevation: boolean;
  spotType: string;
  textures: string;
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
    // Calibrated flame-gradient orange tier intensity based on course activity
    const pinColor =
      runs >= 50 ? "#d65317" : runs >= 15 ? "#f4792f" : "#f99b52";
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
    let tierEntryCount = 0;
    let tierCoreCount = 0;
    let tierSolidCount = 0;
    let tierHardCount = 0;
    let tierApexCount = 0;
    for (const item of stack) {
      const rating = getCourseRating(item);
      if (rating <= 0) continue;
      const tierId = getCourseTierConfig(rating).id;
      if (tierId === "1-19") tierEntryCount += 1;
      else if (tierId === "20-39") tierCoreCount += 1;
      else if (tierId === "40-59") tierSolidCount += 1;
      else if (tierId === "60-79") tierHardCount += 1;
      else if (tierId === "80-100") tierApexCount += 1;
    }

    const rawVideo = String(top.demoVideo || top.videoUrl || "").trim();
    const videoUrl =
      rawVideo && rawVideo !== "-" && rawVideo.toUpperCase() !== "N/A"
        ? rawVideo
        : "";
    const lengthMeters = parseCourseMeters(top.length);
    const parsedElev = parseSignedElevationMeters(top.elevation);
    const spotType = String(top.type || "").trim();
    const textures = String(top.textures || "").trim();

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
        tierEntryCount,
        tierCoreCount,
        tierSolidCount,
        tierHardCount,
        tierApexCount,
        videoUrl,
        lengthMeters,
        elevationMeters: parsedElev.meters,
        hasElevation: parsedElev.hasElevation,
        isSignedElevation: parsedElev.isSignedDelta,
        spotType,
        textures,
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

/**
 * Generates a meter-accurate geodesic footprint ring polygon whose full diameter
 * matches the course's assigned `length` in meters (clamped to [3m, 200m] diameter),
 * giving street/satellite zoom users an exact physical span against the metric scale bar.
 */
export function buildSelectedFootprintGeoJson(
  course: CourseData | null | undefined,
  steps = 48,
): FeatureCollection<Polygon, { name: string; lengthMeters: number }> {
  if (!course?.parsedCoords || course.parsedCoords.length !== 2) {
    return { type: "FeatureCollection", features: [] };
  }
  const [lat, lng] = course.parsedCoords;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { type: "FeatureCollection", features: [] };
  }
  const lengthMeters = parseCourseMeters(course.length);
  if (lengthMeters <= 0) {
    return { type: "FeatureCollection", features: [] };
  }
  const radiusMeters = Math.min(100, Math.max(1.5, lengthMeters / 2));
  const clampedSteps = Math.max(16, Math.min(96, Math.round(steps)));
  const distanceKm = radiusMeters / 1000;
  const latDelta = distanceKm / 111.32;
  const lngDelta =
    distanceKm / (111.32 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));

  const ring: Array<[number, number]> = [];
  for (let i = 0; i <= clampedSteps; i++) {
    const theta = (i / clampedSteps) * 2 * Math.PI;
    ring.push([
      lng + lngDelta * Math.cos(theta),
      lat + latDelta * Math.sin(theta),
    ]);
  }

  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: {
          type: "Polygon",
          coordinates: [ring],
        },
        properties: {
          name: course.name || "",
          lengthMeters,
        },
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

export type CourseDifficultyTier =
  | "all"
  | CourseRatingTierId
  | "green"
  | "blue"
  | "black"
  | string;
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

export function parseSignedElevationMeters(raw?: string | number | null): {
  meters: number;
  hasElevation: boolean;
  isSignedDelta: boolean;
} {
  if (raw === null || raw === undefined) {
    return { meters: 0, hasElevation: false, isSignedDelta: false };
  }
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed === "-" || trimmed.toUpperCase() === "N/A") {
    return { meters: 0, hasElevation: false, isSignedDelta: false };
  }
  const cleaned = trimmed.replace(/[^0-9.+-]/g, "");
  if (!cleaned) {
    return { meters: 0, hasElevation: false, isSignedDelta: false };
  }
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) {
    return { meters: 0, hasElevation: false, isSignedDelta: false };
  }
  const isSignedDelta = trimmed.startsWith("+") || trimmed.startsWith("-");
  return { meters: parsed, hasElevation: true, isSignedDelta };
}

export function formatCourseMicroSpecs(input: {
  lengthMeters?: number;
  elevationMeters?: number;
  hasElevation?: boolean;
  isSignedElevation?: boolean;
  spotType?: string;
  textures?: string;
  length?: string | number;
  elevation?: string | number;
  type?: string;
}): string {
  const parts: string[] = [];
  const lengthVal =
    typeof input.lengthMeters === "number" && input.lengthMeters > 0
      ? input.lengthMeters
      : parseCourseMeters(input.length);
  if (lengthVal > 0) {
    const rounded = Number.isInteger(lengthVal)
      ? `${lengthVal}M`
      : `${Number(lengthVal.toFixed(1))}M`;
    parts.push(rounded);
  }

  let hasElev = Boolean(input.hasElevation);
  let elevVal = typeof input.elevationMeters === "number" ? input.elevationMeters : 0;
  let isSigned = Boolean(input.isSignedElevation);
  if (!hasElev && input.elevation !== undefined) {
    const parsed = parseSignedElevationMeters(input.elevation);
    hasElev = parsed.hasElevation;
    elevVal = parsed.meters;
    isSigned = parsed.isSignedDelta;
  }
  if (hasElev && Number.isFinite(elevVal)) {
    const absStr = Number.isInteger(elevVal)
      ? `${Math.abs(elevVal)}M`
      : `${Number(Math.abs(elevVal).toFixed(1))}M`;
    if (isSigned) {
      parts.push(elevVal > 0 ? `+${absStr}` : elevVal < 0 ? `-${absStr}` : "0M");
    } else {
      parts.push(`${absStr} ALT`);
    }
  }

  const rawType = String(input.spotType || input.type || "").trim();
  if (rawType && rawType.toUpperCase() !== "STANDARD") {
    parts.push(rawType.toUpperCase());
  }

  const rawTextures = String(input.textures || "").trim();
  if (rawTextures && rawTextures !== "-") {
    const firstTextures = rawTextures
      .split(/[,/|]+/)
      .map((t) => t.trim().toUpperCase())
      .filter(Boolean)
      .slice(0, 2)
      .join(", ");
    if (firstTextures) {
      parts.push(firstTextures);
    }
  }

  return parts.join(" · ");
}

export function getCourseDifficultyTier(
  raw?: string | number | null,
): CourseRatingTierId | null {
  const rating = getCourseRating(raw);
  if (rating <= 0) return null;
  return getCourseTierConfig(rating).id;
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
  if (filter.difficulty && filter.difficulty !== "all") {
    const ranges = parseCourseRatingRangesList(filter.difficulty);
    if (ranges.length === 0) return false;
    const rating = getCourseRating(course);
    if (rating <= 0) return false;
    if (!ranges.some((r) => rating >= r.min && rating <= r.max)) {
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

export const CLUSTER_RING_PREFIX_TIERS = "asr-cl-t:";
export const CLUSTER_RING_PREFIX_PINNED = "asr-cl-p:";

interface ClusterBucketGeometry {
  logicalSize: number;
  ringRadius: number;
  ringThickness: number;
}

const CLUSTER_BUCKET_GEOMETRY: Record<number, ClusterBucketGeometry> = {
  0: { logicalSize: 38, ringRadius: 13, ringThickness: 2.8 },
  1: { logicalSize: 44, ringRadius: 15.5, ringThickness: 3.0 },
  2: { logicalSize: 50, ringRadius: 18, ringThickness: 3.2 },
  3: { logicalSize: 56, ringRadius: 21, ringThickness: 3.4 },
};

const TIER_RING_RGB: ReadonlyArray<readonly [number, number, number]> = [
  [16, 185, 129], // 1–19 ENTRY (#10b981)
  [14, 165, 233], // 20–39 CORE (#0ea5e9)
  [245, 158, 11], // 40–59 SOLID (#f59e0b)
  [244, 63, 94], // 60–79 HARD (#f43f5e)
  [168, 85, 247], // 80–100 APEX (#a855f7)
];
const UNRATED_RING_RGB: readonly [number, number, number] = [161, 161, 170]; // #a1a1aa
const EMERALD_RING_RGB: readonly [number, number, number] = [16, 185, 129]; // #10b981
// Speed Run brand accent: Flame Orange (#f4792f) for pinned LQ Boost beacon pip
const FLAME_BOOST_RGB: readonly [number, number, number] = [244, 121, 47];

export type ParsedClusterRingSprite =
  | {
      mode: "tiers";
      isDarkSurface: boolean;
      sizeBucket: 0 | 1 | 2 | 3;
      tierWeights: [number, number, number, number, number];
    }
  | {
      mode: "pinned";
      isDarkSurface: boolean;
      sizeBucket: 0 | 1 | 2 | 3;
      clearedStep: number; // 0..20
      hasBoost: boolean;
    };

/**
 * Builds a bounded Mapbox GL JS style expression for `icon-image` on cluster rings:
 * - Unpinned: `asr-cl-t:<d|l>:<0..3>:<e>:<c>:<s>:<h>:<a>` (5-tier level proportions quantized 0..20)
 * - Pinned:   `asr-cl-p:<d|l>:<0..3>:<0..20>:<0|1>` (emerald completion arc + Flame Orange LQ boost pip)
 */
export function buildClusterRingIconExpression(
  hasPinnedPlayer: boolean,
  isDarkSurface: boolean,
): unknown[] {
  const surfaceTag = isDarkSurface ? "d" : "l";
  const totalExpr = [
    "max",
    1,
    ["coalesce", ["get", "totalCourses"], ["get", "point_count"], 1],
  ];
  const sizeBucketExpr = ["step", totalExpr, "0", 10, "1", 35, "2", 100, "3"];

  if (hasPinnedPlayer) {
    const clearedExpr = ["coalesce", ["get", "clearedCourses"], 0];
    const clearedStepExpr = [
      "case",
      ["<=", clearedExpr, 0],
      "0",
      [">=", clearedExpr, totalExpr],
      "20",
      [
        "to-string",
        [
          "max",
          1,
          ["min", 19, ["floor", ["*", 20, ["/", clearedExpr, totalExpr]]]],
        ],
      ],
    ];
    const boostFlagExpr = [
      "case",
      [">", ["coalesce", ["get", "boostCourses"], 0], 0],
      "1",
      "0",
    ];
    return [
      "concat",
      CLUSTER_RING_PREFIX_PINNED,
      surfaceTag,
      ":",
      sizeBucketExpr,
      ":",
      clearedStepExpr,
      ":",
      boostFlagExpr,
    ];
  }

  const tierStep = (propName: string) => [
    "to-string",
    [
      "min",
      20,
      [
        "max",
        0,
        ["round", ["*", 20, ["/", ["coalesce", ["get", propName], 0], totalExpr]]],
      ],
    ],
  ];

  return [
    "concat",
    CLUSTER_RING_PREFIX_TIERS,
    surfaceTag,
    ":",
    sizeBucketExpr,
    ":",
    tierStep("tierEntry"),
    ":",
    tierStep("tierCore"),
    ":",
    tierStep("tierSolid"),
    ":",
    tierStep("tierHard"),
    ":",
    tierStep("tierApex"),
  ];
}

export function parseClusterRingSpriteId(
  id: string,
): ParsedClusterRingSprite | null {
  if (typeof id !== "string") return null;

  if (id.startsWith(CLUSTER_RING_PREFIX_TIERS)) {
    const parts = id.slice(CLUSTER_RING_PREFIX_TIERS.length).split(":");
    if (parts.length !== 7) return null;
    const isDarkSurface =
      parts[0] === "d" ? true : parts[0] === "l" ? false : null;
    const bucket = Number(parts[1]);
    if (
      isDarkSurface === null ||
      !Number.isInteger(bucket) ||
      bucket < 0 ||
      bucket > 3
    ) {
      return null;
    }
    const weights: number[] = [];
    for (let i = 2; i < 7; i++) {
      const v = Number(parts[i]);
      if (!Number.isFinite(v) || v < 0 || v > 40) return null;
      weights.push(Math.round(v));
    }
    return {
      mode: "tiers",
      isDarkSurface,
      sizeBucket: bucket as 0 | 1 | 2 | 3,
      tierWeights: weights as [number, number, number, number, number],
    };
  }

  if (id.startsWith(CLUSTER_RING_PREFIX_PINNED)) {
    const parts = id.slice(CLUSTER_RING_PREFIX_PINNED.length).split(":");
    if (parts.length !== 4) return null;
    const isDarkSurface =
      parts[0] === "d" ? true : parts[0] === "l" ? false : null;
    const bucket = Number(parts[1]);
    const clearedStep = Number(parts[2]);
    const boostRaw = parts[3];
    if (
      isDarkSurface === null ||
      !Number.isInteger(bucket) ||
      bucket < 0 ||
      bucket > 3 ||
      !Number.isInteger(clearedStep) ||
      clearedStep < 0 ||
      clearedStep > 20 ||
      (boostRaw !== "0" && boostRaw !== "1")
    ) {
      return null;
    }
    return {
      mode: "pinned",
      isDarkSurface,
      sizeBucket: bucket as 0 | 1 | 2 | 3,
      clearedStep,
      hasBoost: boostRaw === "1",
    };
  }

  return null;
}

export interface RenderedClusterSprite {
  width: number;
  height: number;
  data: Uint8Array;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function blendPixelOver(
  buf: Uint8Array,
  idx: number,
  r: number,
  g: number,
  b: number,
  alpha: number,
): void {
  if (alpha <= 0.002) return;
  const srcA = clamp01(alpha);
  const dstA = buf[idx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  const dstR = buf[idx];
  const dstG = buf[idx + 1];
  const dstB = buf[idx + 2];
  buf[idx] = Math.round((r * srcA + dstR * dstA * (1 - srcA)) / outA);
  buf[idx + 1] = Math.round((g * srcA + dstG * dstA * (1 - srcA)) / outA);
  buf[idx + 2] = Math.round((b * srcA + dstB * dstA * (1 - srcA)) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

/**
 * Synthesizes an antialiased @2x Retina RGBA sprite for Mapbox `map.addImage(..., { pixelRatio: 2 })`.
 * Uses analytical signed-distance-field (SDF) rasterization so sprites render identically across
 * iOS Safari, desktop WebGL, and headless Node/Vitest without Canvas 2D subpixel arc seams.
 */
export function renderClusterRingSprite(
  id: string,
): RenderedClusterSprite | null {
  const parsed = parseClusterRingSpriteId(id);
  if (!parsed) return null;

  const geom = CLUSTER_BUCKET_GEOMETRY[parsed.sizeBucket];
  const scale = 2; // @2x Retina pixelRatio
  const width = geom.logicalSize * scale;
  const height = geom.logicalSize * scale;
  const data = new Uint8Array(width * height * 4);
  const cx = width / 2;
  const cy = height / 2;
  const rMid = geom.ringRadius * scale;
  const halfThick = (geom.ringThickness * scale) / 2;
  const casingPad = 1.4; // @2x contrast halo around ring

  const casingRgb: readonly [number, number, number] = parsed.isDarkSurface
    ? [9, 9, 11]
    : [255, 255, 255];
  const trackRgb: readonly [number, number, number] = parsed.isDarkSurface
    ? [63, 63, 70]
    : [212, 212, 216];

  const TWO_PI = Math.PI * 2;
  const segments: Array<{
    start: number;
    end: number;
    rgb: readonly [number, number, number];
  }> = [];

  if (parsed.mode === "tiers") {
    const activeTiers: Array<{
      weight: number;
      rgb: readonly [number, number, number];
    }> = [];
    for (let i = 0; i < 5; i++) {
      if (parsed.tierWeights[i] > 0) {
        activeTiers.push({
          weight: parsed.tierWeights[i],
          rgb: TIER_RING_RGB[i],
        });
      }
    }
    if (activeTiers.length === 0) {
      segments.push({ start: 0, end: TWO_PI, rgb: UNRATED_RING_RGB });
    } else if (activeTiers.length === 1) {
      segments.push({ start: 0, end: TWO_PI, rgb: activeTiers[0].rgb });
    } else {
      const weightSum = activeTiers.reduce((acc, t) => acc + t.weight, 0);
      const gapHalfRad = Math.min(0.06, 0.85 / rMid);
      let cursor = 0;
      for (const t of activeTiers) {
        const span = (t.weight / weightSum) * TWO_PI;
        const s = cursor + gapHalfRad;
        const e = cursor + span - gapHalfRad;
        if (e > s) {
          segments.push({ start: s, end: e, rgb: t.rgb });
        }
        cursor += span;
      }
    }
  } else if (parsed.clearedStep >= 20) {
    segments.push({ start: 0, end: TWO_PI, rgb: EMERALD_RING_RGB });
  } else if (parsed.clearedStep > 0) {
    segments.push({
      start: 0,
      end: (parsed.clearedStep / 20) * TWO_PI,
      rgb: EMERALD_RING_RGB,
    });
  }

  const maxBound = rMid + halfThick + casingPad + 2;
  const minPx = Math.max(0, Math.floor(cx - maxBound));
  const maxPx = Math.min(width - 1, Math.ceil(cx + maxBound));
  const minPy = Math.max(0, Math.floor(cy - maxBound));
  const maxPy = Math.min(height - 1, Math.ceil(cy + maxBound));
  const minBound = Math.max(0, rMid - halfThick - casingPad - 2);

  for (let py = minPy; py <= maxPy; py++) {
    const dy = py + 0.5 - cy;
    for (let px = minPx; px <= maxPx; px++) {
      const dx = px + 0.5 - cx;
      const dist = Math.hypot(dx, dy);
      if (dist < minBound || dist > maxBound) continue;

      const ringSdf = Math.abs(dist - rMid) - halfThick;
      const casingSdf = ringSdf - casingPad;
      if (casingSdf >= 0.5) continue;

      const idx = (py * width + px) * 4;
      const casingAlpha =
        clamp01(0.5 - casingSdf) * (parsed.isDarkSurface ? 0.9 : 0.96);
      blendPixelOver(
        data,
        idx,
        casingRgb[0],
        casingRgb[1],
        casingRgb[2],
        casingAlpha,
      );

      const ringAlpha = clamp01(0.5 - ringSdf);
      if (ringAlpha <= 0.002) continue;

      let angle = Math.atan2(dx, -dy);
      if (angle < 0) angle += TWO_PI;

      if (parsed.mode === "pinned") {
        const baseTrackRgb =
          parsed.clearedStep === 0 && parsed.hasBoost
            ? FLAME_BOOST_RGB
            : trackRgb;
        const baseTrackOpacity =
          parsed.clearedStep === 0 && parsed.hasBoost ? 0.55 : 0.85;
        blendPixelOver(
          data,
          idx,
          baseTrackRgb[0],
          baseTrackRgb[1],
          baseTrackRgb[2],
          ringAlpha * baseTrackOpacity,
        );
        if (segments.length > 0) {
          const seg = segments[0];
          const arcCoverage =
            parsed.clearedStep >= 20
              ? 1
              : clamp01((seg.end - angle) * rMid + 0.5) *
                clamp01((angle - seg.start) * rMid + 0.5);
          if (arcCoverage > 0.002) {
            blendPixelOver(
              data,
              idx,
              seg.rgb[0],
              seg.rgb[1],
              seg.rgb[2],
              ringAlpha * arcCoverage,
            );
          }
        }
      } else {
        for (let sIdx = 0; sIdx < segments.length; sIdx++) {
          const seg = segments[sIdx];
          const isFullCircle =
            segments.length === 1 && seg.end - seg.start >= TWO_PI - 1e-4;
          const arcCoverage = isFullCircle
            ? 1
            : clamp01((seg.end - angle) * rMid + 0.5) *
              clamp01((angle - seg.start) * rMid + 0.5);
          if (arcCoverage > 0.002) {
            blendPixelOver(
              data,
              idx,
              seg.rgb[0],
              seg.rgb[1],
              seg.rgb[2],
              ringAlpha * arcCoverage,
            );
          }
        }
      }
    }
  }

  // Pinned Mode Top-Right Flame Orange LQ Boost Beacon Pip (45° NE)
  if (parsed.mode === "pinned" && parsed.hasBoost) {
    const diag = Math.SQRT1_2;
    const pipOrbit = rMid + 1.0;
    const pipCx = cx + diag * pipOrbit;
    const pipCy = cy - diag * pipOrbit;
    const pipCoreR = 5.4;
    const pipHaloR = 7.8;
    const pMinX = Math.max(0, Math.floor(pipCx - pipHaloR - 1));
    const pMaxX = Math.min(width - 1, Math.ceil(pipCx + pipHaloR + 1));
    const pMinY = Math.max(0, Math.floor(pipCy - pipHaloR - 1));
    const pMaxY = Math.min(height - 1, Math.ceil(pipCy + pipHaloR + 1));

    for (let py = pMinY; py <= pMaxY; py++) {
      const dy = py + 0.5 - pipCy;
      for (let px = pMinX; px <= pMaxX; px++) {
        const dx = px + 0.5 - pipCx;
        const d = Math.hypot(dx, dy);
        if (d >= pipHaloR + 0.5) continue;
        const idx = (py * width + px) * 4;
        const haloAlpha = clamp01(0.5 - (d - pipHaloR));
        blendPixelOver(
          data,
          idx,
          casingRgb[0],
          casingRgb[1],
          casingRgb[2],
          haloAlpha,
        );
        const coreAlpha = clamp01(0.5 - (d - pipCoreR));
        if (coreAlpha > 0.002) {
          blendPixelOver(
            data,
            idx,
            FLAME_BOOST_RGB[0],
            FLAME_BOOST_RGB[1],
            FLAME_BOOST_RGB[2],
            coreAlpha,
          );
        }
      }
    }
  }

  return { width, height, data };
}

export interface TerrainClimbStatsResult {
  gainMeters: number;
  lossMeters: number;
  minMeters: number;
  maxMeters: number;
  sampledStops: number;
}

/**
 * Samples Mapbox DEM terrain elevation across an ordered Session Circuit ([lat, lng] stops),
 * including intermediate points along each leg to capture intermediate hills/valleys,
 * with a 1.5m DEM noise deadband and strict integer-meter rounding.
 */
export function computeCircuitTerrainStats(
  coordsList: ReadonlyArray<[number, number] | null | undefined>,
  queryElevation: (lngLat: [number, number]) => number | null | undefined,
  samplesPerLeg = 8,
): TerrainClimbStatsResult | null {
  const validStops: Array<[number, number]> = [];
  for (const c of coordsList) {
    if (
      Array.isArray(c) &&
      c.length === 2 &&
      Number.isFinite(c[0]) &&
      Number.isFinite(c[1])
    ) {
      validStops.push([c[0], c[1]]);
    }
  }
  if (validStops.length < 2) return null;

  const legSteps = Math.max(1, Math.min(20, Math.round(samplesPerLeg)));
  const elevations: number[] = [];
  let sampledStops = 0;

  for (let i = 0; i < validStops.length; i++) {
    const [latA, lngA] = validStops[i];
    const stopElev = queryElevation([lngA, latA]);
    if (typeof stopElev === "number" && Number.isFinite(stopElev)) {
      sampledStops += 1;
      elevations.push(stopElev);
    }
    if (i < validStops.length - 1) {
      const [latB, lngB] = validStops[i + 1];
      for (let s = 1; s < legSteps; s++) {
        const t = s / legSteps;
        const midLat = latA + (latB - latA) * t;
        const midLng = lngA + (lngB - lngA) * t;
        const midElev = queryElevation([midLng, midLat]);
        if (typeof midElev === "number" && Number.isFinite(midElev)) {
          elevations.push(midElev);
        }
      }
    }
  }

  if (sampledStops < 2 || elevations.length < 2) return null;

  const NOISE_DEADBAND_METERS = 1.5;
  let gain = 0;
  let loss = 0;
  let anchor = elevations[0];
  let minElev = elevations[0];
  let maxElev = elevations[0];

  for (let i = 1; i < elevations.length; i++) {
    const cur = elevations[i];
    if (cur < minElev) minElev = cur;
    if (cur > maxElev) maxElev = cur;
    const diff = cur - anchor;
    if (diff >= NOISE_DEADBAND_METERS) {
      gain += diff;
      anchor = cur;
    } else if (diff <= -NOISE_DEADBAND_METERS) {
      loss += -diff;
      anchor = cur;
    }
  }

  const gainMeters = Math.max(0, Math.round(gain));
  const lossMeters = Math.max(0, Math.round(loss));
  const minMeters = Math.round(minElev) || 0;
  const maxMeters = Math.round(maxElev) || 0;

  return {
    gainMeters,
    lossMeters,
    minMeters,
    maxMeters,
    sampledStops,
  };
}
