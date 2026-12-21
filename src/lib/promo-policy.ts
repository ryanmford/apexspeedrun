import {
  CONFIG,
  buildApwEntityPath,
  buildSisterAppUrl,
  buildSkillRunEntityPath,
  getStoredInboundUtms,
  isUtmForwardHost,
} from "./asr-utils";
import { computeDistanceKm } from "./geo-utils";
import { classifyTimeZoneToWorldRegion } from "../components/views/map/map-utils";

/**
 * Apex Ecosystem Profile Promo & Commercialization Policy:
 * - "player": Personal athlete / setter profiles. Strictly FREE-ONLY promos.
 *   Never render paid programs, course sponsorships, gym ads, or merch on personal profiles.
 *   Future athlete-level commercialization is permitted ONLY via an explicit per-athlete
 *   opt-in sponsor field (e.g. athleteSponsorName / athleteSponsorUrl), never from this pool.
 * - "course": Primary commercial surface. Unsponsored courses display a permanent slim
 *   "Adopt This Course" sponsorship strip plus 1 rotated commercial/ecosystem card.
 *   Already-sponsored courses show their top paid Sponsor pill plus 1 rotated card.
 * - "page": Non-personal views & community profiles (Home, Rankings, HOF, Gyms/Teams, Regions).
 *   Rotates 1 card across commercial + ecosystem + free promos.
 */
export type PromoScope = "player" | "course" | "page";

export type PromoTier = "free" | "paid";

export type PromoIconName =
  | "plus"
  | "map-pin"
  | "network"
  | "book-open"
  | "youtube"
  | "zap"
  | "globe"
  | "trending-up"
  | "building"
  | "shopping-bag";

export type PromoAccent = "orange" | "blue" | "emerald" | "amber" | "zinc";

export type PromoId =
  | "submit-run"
  | "submit-course"
  | "parkour-skool"
  | "apex-blog"
  | "youtube"
  | "skill-run"
  | "apw"
  | "coach-mentorship"
  | "apex-denver"
  | "apex-merch";

export interface PromoContext {
  scope: PromoScope;
  theme: "light" | "dark";
  entityKind?: "player" | "setter" | "course" | "gym" | "team" | "region";
  entityName?: string;
  entitySlug?: string;
  entityCountry?: string;
  entityState?: string;
  entityLocation?: string;
  userLocation?: [number, number] | null;
  timeZone?: string | null;
  hasPaidSponsor?: boolean;
  runCount?: number;
  courseCount?: number;
}

export interface ResolvedPromoItem {
  id: PromoId;
  tier: PromoTier;
  title: string;
  subtitle: string;
  ctaLabel?: string;
  href?: string;
  action?: "submit" | "submit-course";
  icon: PromoIconName;
  accent: PromoAccent;
  weight: number;
  analyticsType: string;
}

const DENVER_COORDS: [number, number] = [39.7392, -104.9903];
const DENVER_RADIUS_KM = 150;
const SEEN_PROMOS_STORAGE_KEY = "asr_seen_promos_v1";

const COLORADO_TOKENS = [
  "colorado",
  "denver",
  "boulder",
  "morrison",
  "lakewood",
  "arvada",
  "westminster",
  "littleton",
  "aurora",
  "fort collins",
  "colorado springs",
  "golden",
  "longmont",
  "thornton",
  "broomfield",
];

const US_COUNTRY_TOKENS = ["usa", "u.s.a", "u.s.", "united states", "america"];

function hasGeoToken(haystack: string, tokens: string[]): boolean {
  if (!haystack) return false;
  return tokens.some((tok) => {
    const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^a-z])${escaped}([^a-z]|$)`, "i").test(haystack);
  });
}

function resolvePromoTimeZone(ctx: PromoContext): string | null {
  if (ctx.timeZone !== undefined) return ctx.timeZone;
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

function isColoradoTimeZone(tz: string | null): boolean {
  const lower = String(tz || "").trim().toLowerCase();
  return (
    lower === "america/denver" ||
    lower === "us/mountain" ||
    lower === "mst7mdt"
  );
}

function isColoradoOrNearDenver(ctx: PromoContext): boolean {
  if (
    Array.isArray(ctx.userLocation) &&
    ctx.userLocation.length === 2 &&
    Number.isFinite(ctx.userLocation[0]) &&
    Number.isFinite(ctx.userLocation[1])
  ) {
    if (computeDistanceKm(ctx.userLocation, DENVER_COORDS) <= DENVER_RADIUS_KM) {
      return true;
    }
  }
  const state = String(ctx.entityState || "").trim();
  if (/^co$/i.test(state) || /^colorado$/i.test(state)) return true;

  const combined = [ctx.entityState, ctx.entityLocation, ctx.entityName]
    .filter(Boolean)
    .join(" ");
  if (hasGeoToken(combined, COLORADO_TOKENS)) return true;

  const geoContext = [ctx.entityCountry, ctx.entityState, ctx.entityLocation]
    .filter(Boolean)
    .join(" ")
    .trim();
  if (!geoContext && isColoradoTimeZone(resolvePromoTimeZone(ctx))) {
    return true;
  }
  return false;
}

function isDenverEligible(ctx: PromoContext): boolean {
  const cleanName = String(ctx.entityName || "").trim().toLowerCase();
  // Never advertise Apex Denver on the Apex Denver gym profile itself
  if (cleanName.includes("apex denver")) return false;

  if (isColoradoOrNearDenver(ctx)) return true;

  const geoContext = [ctx.entityCountry, ctx.entityState, ctx.entityLocation]
    .filter(Boolean)
    .join(" ")
    .trim();

  // If entity has explicit geographic metadata, restrict Apex Denver to US locations
  if (geoContext) {
    return (
      hasGeoToken(geoContext, US_COUNTRY_TOKENS) ||
      /\bUS\b/.test(geoContext)
    );
  }

  // General non-entity pages (Home, Rankings, HOF): allow unless user GPS or timezone is clearly outside US/North America
  if (
    Array.isArray(ctx.userLocation) &&
    ctx.userLocation.length === 2 &&
    Number.isFinite(ctx.userLocation[0]) &&
    Number.isFinite(ctx.userLocation[1])
  ) {
    const [lat, lng] = ctx.userLocation;
    return lat >= 24 && lat <= 50 && lng >= -126 && lng <= -66;
  }

  const tzRegion = classifyTimeZoneToWorldRegion(resolvePromoTimeZone(ctx));
  if (tzRegion && tzRegion !== "north_america") {
    return false;
  }

  return true;
}

export function appendEcosystemUtm(
  rawUrl: string,
  medium: string,
  campaign: string,
  content?: string,
): string {
  if (!isUtmForwardHost(rawUrl)) return rawUrl;
  try {
    const parsed = new URL(rawUrl);
    parsed.searchParams.set("utm_source", "apexspeedrun");
    parsed.searchParams.set("utm_medium", medium);
    parsed.searchParams.set("utm_campaign", campaign);
    if (content) {
      parsed.searchParams.set("utm_content", content);
    }
    const inbound = getStoredInboundUtms();
    if (inbound.utm_term && !parsed.searchParams.has("utm_term")) {
      parsed.searchParams.set("utm_term", inbound.utm_term);
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

export function appendPromoUtm(
  rawUrl: string,
  promoId: string,
  scope: PromoScope,
): string {
  return appendEcosystemUtm(rawUrl, "promo_footer", promoId, scope);
}

export function getAdoptCourseHref(
  courseName?: string,
  locationLabel?: string,
): string {
  const cleanName = String(courseName || "").trim();
  const cleanLoc = String(locationLabel || "").trim();
  const subject = cleanName
    ? `Course Sponsorship Enquiry: ${cleanName}`
    : "Course Sponsorship Enquiry";
  const bodyLines = cleanName
    ? [
        `Course: ${cleanName}`,
        cleanLoc ? `Location: ${cleanLoc}` : "",
        "",
        "Interested in sponsoring this course.",
      ].filter((line, idx, arr) => line !== "" || (idx > 0 && arr[idx - 1] !== ""))
    : [];
  const params = new URLSearchParams({ subject });
  if (bodyLines.length > 0) {
    params.set("body", bodyLines.join("\n"));
  }
  return `mailto:apexmovement@gmail.com?${params.toString().replace(/\+/g, "%20")}`;
}

export function getEligiblePromos(ctx: PromoContext): ResolvedPromoItem[] {
  const {
    scope,
    theme,
    entityKind,
    entityName,
    entitySlug,
    runCount,
    courseCount,
  } = ctx;
  const cleanName = String(entityName || "").trim();
  const cleanSlug = String(entitySlug || "").trim();

  const skillRunPath =
    entityKind === "player" || entityKind === "setter"
      ? buildSkillRunEntityPath(entityKind, cleanSlug)
      : undefined;
  const skillRunHref = appendPromoUtm(
    buildSisterAppUrl(CONFIG.LINKS.SKILL_RUN, {
      path: skillRunPath,
      theme,
      forwardUtms: false,
    }),
    "skill-run",
    scope,
  );

  const apwPath =
    entityKind === "course"
      ? buildApwEntityPath("course", cleanSlug, { name: cleanName || undefined })
      : entityKind === "player" || entityKind === "setter"
        ? buildApwEntityPath(entityKind, cleanSlug)
        : undefined;
  const apwHref = appendPromoUtm(
    buildSisterAppUrl(CONFIG.LINKS.APW, {
      path: apwPath,
      theme,
      forwardUtms: false,
    }),
    "apw",
    scope,
  );

  const coloradoBoost = isColoradoOrNearDenver(ctx);
  const denverAllowed = isDenverEligible(ctx);
  const isGymProfile = entityKind === "gym";
  const isLowRunCourse =
    scope === "course" && typeof runCount === "number" && runCount <= 2;
  const isEmptyRegion =
    entityKind === "region" && typeof courseCount === "number" && courseCount === 0;

  const catalog: ResolvedPromoItem[] = [
    // --- FREE / GRASSROOTS POOL ---
    {
      id: "submit-run",
      tier: "free",
      title: isLowRunCourse ? "Claim the Record" : "Submit a Run",
      subtitle: isLowRunCourse
        ? runCount === 0
          ? "0 runs. Set the first time."
          : "Open board. Log a faster run."
        : "Clock is open. Log verified video proof.",
      action: "submit",
      icon: "plus",
      accent: "orange",
      weight: isLowRunCourse ? 3 : scope === "player" ? 2 : 1,
      analyticsType: "promo_submit_run",
    },
    {
      id: "submit-course",
      tier: "free",
      title: "Set a Course",
      subtitle: isEmptyRegion
        ? "No courses here yet. Claim lead setter."
        : "Map a permanent line in your city.",
      action: "submit-course",
      icon: "map-pin",
      accent: "emerald",
      weight: isEmptyRegion ? 4 : 1,
      analyticsType: "promo_submit_course",
    },
    {
      id: "parkour-skool",
      tier: "free",
      title: "Apex Parkour Skool",
      subtitle: "Free community, training programs, & live coaching calls",
      href: appendPromoUtm(CONFIG.SKOOL_LINK, "parkour-skool", scope),
      icon: "network",
      accent: "orange",
      weight: scope === "player" ? 2 : 1,
      analyticsType: "promo_parkour_skool",
    },
    {
      id: "apex-blog",
      tier: "free",
      title: "Apex Substack",
      subtitle:
        scope === "course"
          ? "Speed parkour & course notes"
          : scope === "player"
            ? "Training notes & breakdowns"
            : "Essays on speed & training",
      href: appendPromoUtm(CONFIG.LINKS.SUBSTACK, "apex-blog", scope),
      icon: "book-open",
      accent: "zinc",
      weight: 1,
      analyticsType: "promo_apex_blog",
    },
    {
      id: "youtube",
      tier: "free",
      title: "Apex YouTube",
      subtitle: "Raw 4K runs & breakdowns",
      href: CONFIG.LINKS.YOUTUBE,
      icon: "youtube",
      accent: "zinc",
      weight: 1,
      analyticsType: "promo_youtube",
    },
    {
      id: "skill-run",
      tier: "free",
      title: "Apex Skill Run",
      subtitle: "100-level precision challenges",
      href: skillRunHref,
      icon: "zap",
      accent: "blue",
      weight: 1,
      analyticsType: "promo_skill_run",
    },
    {
      id: "apw",
      tier: "free",
      title: "Apex Parkour World",
      subtitle: "Career levels, spots & coaches",
      href: apwHref,
      icon: "globe",
      accent: "zinc",
      weight: 1,
      analyticsType: "promo_apw",
    },

    // --- PAID / COMMERCIAL POOL (Strictly blocked on personal player profiles) ---
    {
      id: "coach-mentorship",
      tier: "paid",
      title: "Apex Method Mentorship",
      subtitle: isGymProfile
        ? "Coaching systems for your gym"
        : "Turn parkour craft into coaching income",
      href: appendPromoUtm(
        buildSisterAppUrl(CONFIG.LINKS.COACH_MENTORSHIP, {
          theme,
          forwardUtms: false,
        }),
        "coach-mentorship",
        scope,
      ),
      icon: "trending-up",
      accent: "amber",
      weight: isGymProfile ? 3 : 2,
      analyticsType: "promo_coach_mentorship",
    },
    {
      id: "apex-denver",
      tier: "paid",
      title: "Apex Denver",
      subtitle: coloradoBoost
        ? "Train at the flagship gym in Colorado"
        : "Visiting Colorado? Drop in at Apex Denver",
      href: appendPromoUtm(CONFIG.LINKS.DENVER, "apex-denver", scope),
      icon: "building",
      accent: "emerald",
      weight: coloradoBoost ? 3 : 1,
      analyticsType: "promo_apex_denver",
    },
    {
      id: "apex-merch",
      tier: "paid",
      title: "Apex Merch",
      subtitle: "Tees & training essentials",
      href: appendPromoUtm(CONFIG.LINKS.SHOP, "apex-merch", scope),
      icon: "shopping-bag",
      accent: "zinc",
      weight: 1,
      analyticsType: "promo_apex_merch",
    },
  ];

  return catalog.filter((item) => {
    // Hard policy gate: personal player profiles are strictly FREE-ONLY
    // (Skill Run & APW live permanently as compact identity rows in Bio)
    if (scope === "player") {
      if (item.tier !== "free") return false;
      if (item.id === "skill-run" || item.id === "apw" || item.id === "youtube") {
        return false;
      }
      return true;
    }

    // Geo-target & self-exclude Apex Denver
    if (item.id === "apex-denver" && !denverAllowed) {
      return false;
    }

    // Course profiles already have a top primary "Submit" CTA and dedicated APW card
    if (scope === "course") {
      if (item.id === "submit-run" && !isLowRunCourse) return false;
      if (item.id === "apw" || item.id === "submit-course") return false;
      return true;
    }

    // On non-empty general pages, skip "Set a Course" so it stays high-signal
    if (item.id === "submit-course" && !isEmptyRegion) {
      return false;
    }

    return true;
  });
}

let lastShownPromoId: PromoId | null = null;
let sessionSeenMemory: PromoId[] = [];

function readSeenPromos(): PromoId[] {
  if (typeof sessionStorage === "undefined") return sessionSeenMemory;
  try {
    const raw = sessionStorage.getItem(SEEN_PROMOS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is PromoId => typeof id === "string")
      : [];
  } catch {
    return sessionSeenMemory;
  }
}

function writeSeenPromos(ids: PromoId[]): void {
  sessionSeenMemory = ids;
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(SEEN_PROMOS_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore restricted sessionStorage frames
  }
}

export function resetLastShownPromo(): void {
  lastShownPromoId = null;
  sessionSeenMemory = [];
  if (typeof sessionStorage !== "undefined") {
    try {
      sessionStorage.removeItem(SEEN_PROMOS_STORAGE_KEY);
    } catch {
      // Ignore restricted sessionStorage frames
    }
  }
}

export function pickRandomPromo(
  ctx: PromoContext,
  options?: {
    excludeId?: PromoId | null;
    rng?: () => number;
    rememberSelection?: boolean;
  },
): ResolvedPromoItem {
  const eligible = getEligiblePromos(ctx);
  if (eligible.length === 0) {
    throw new Error(`No eligible promos configured for scope "${ctx.scope}"`);
  }

  const hasExplicitExclude = Boolean(options && "excludeId" in options);
  const excludeId = hasExplicitExclude ? options!.excludeId : lastShownPromoId;

  let pool = eligible;
  if (eligible.length > 1) {
    if (!hasExplicitExclude) {
      const seen = readSeenPromos();
      const unseen = eligible.filter(
        (item) => !seen.includes(item.id) && item.id !== excludeId,
      );
      if (unseen.length > 0) {
        pool = unseen;
      } else if (excludeId) {
        const nonRepeat = eligible.filter((item) => item.id !== excludeId);
        pool = nonRepeat.length > 0 ? nonRepeat : eligible;
        if (options?.rememberSelection !== false) {
          writeSeenPromos([]);
        }
      }
    } else if (excludeId) {
      const nonRepeat = eligible.filter((item) => item.id !== excludeId);
      pool = nonRepeat.length > 0 ? nonRepeat : eligible;
    }
  }

  const totalWeight = pool.reduce((sum, item) => sum + Math.max(1, item.weight), 0);
  const rand = options?.rng
    ? options.rng()
    : typeof window === "undefined"
      ? 0
      : Math.random();
  let threshold = Math.max(0, Math.min(0.999999, rand)) * totalWeight;

  let chosen = pool[pool.length - 1];
  for (const item of pool) {
    threshold -= Math.max(1, item.weight);
    if (threshold < 0) {
      chosen = item;
      break;
    }
  }

  if (options?.rememberSelection !== false) {
    lastShownPromoId = chosen.id;
    const prev = readSeenPromos();
    const next = prev.includes(chosen.id) ? prev : [...prev, chosen.id];
    const allEligibleSeen = eligible.every((item) => next.includes(item.id));
    writeSeenPromos(allEligibleSeen ? [chosen.id] : next);
  }
  return chosen;
}
