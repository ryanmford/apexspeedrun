import {
  createSlug,
  fixCountryEntity,
  normalizeCountryName,
  normalizeName,
  resolvePlayerCountries,
  splitNameList,
} from "./asr-utils.ts";
import { escapeHtml } from "./server-utils.ts";
import type { ComputedASRState, CourseData, TeamProfile } from "../types.ts";

export { escapeHtml };

export interface SeoInjectionOptions {
  title: string;
  ogTitle?: string;
  description: string;
  ogDescription?: string;
  canonicalUrl?: string | null;
  ogImageUrl: string;
  ogType?: string;
  ogImageWidth?: number;
  ogImageHeight?: number;
  ogImageAlt?: string;
  noIndex?: boolean;
  jsonLd?: Record<string, unknown> | null;
  extraHeadTags?: string[];
}

export function escapeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function replaceOrInjectHeadTag(
  html: string,
  pattern: RegExp,
  tagHtml: string,
): string {
  if (pattern.test(html)) {
    return html.replace(pattern, () => tagHtml);
  }
  return html.replace(/<\/head>/i, () => `    ${tagHtml}\n  </head>`);
}

function stripHeadTag(html: string, pattern: RegExp): string {
  return html.replace(new RegExp(`\\s*${pattern.source}`, pattern.flags), "");
}

export function injectMetaTags(
  html: string,
  opts: SeoInjectionOptions,
): string {
  const safeTitle = escapeHtml(opts.title);
  const safeOgTitle = escapeHtml(opts.ogTitle || opts.title);
  const safeDesc = escapeHtml(opts.description);
  const safeOgDesc = escapeHtml(opts.ogDescription || opts.description);
  const rawCanonical = typeof opts.canonicalUrl === "string" ? opts.canonicalUrl.trim() : "";
  const safeCanonical = rawCanonical ? escapeHtml(rawCanonical) : "";
  const safeOgImage = escapeHtml(opts.ogImageUrl);
  const safeOgType = escapeHtml(opts.ogType || "website");
  const safeImageAlt = escapeHtml(opts.ogImageAlt || opts.ogTitle || opts.title);
  const width = opts.ogImageWidth ?? 1200;
  const height = opts.ogImageHeight ?? 630;

  let out = html;

  out = replaceOrInjectHeadTag(
    out,
    /<title>[\s\S]*?<\/title>/i,
    `<title>${safeTitle}</title>`,
  );
  if (safeCanonical) {
    out = replaceOrInjectHeadTag(
      out,
      /<link\s+rel="canonical"[^>]*>/i,
      `<link rel="canonical" href="${safeCanonical}">`,
    );
  } else {
    out = stripHeadTag(out, /<link\s+rel="canonical"[^>]*>/gi);
  }
  out = replaceOrInjectHeadTag(
    out,
    /<meta\s+name="title"[^>]*>/i,
    `<meta name="title" content="${safeTitle}">`,
  );
  out = replaceOrInjectHeadTag(
    out,
    /<meta\s+name="description"[^>]*>/i,
    `<meta name="description" content="${safeDesc}">`,
  );
  out = replaceOrInjectHeadTag(
    out,
    /<meta\s+property="og:type"[^>]*>/i,
    `<meta property="og:type" content="${safeOgType}">`,
  );
  out = replaceOrInjectHeadTag(
    out,
    /<meta\s+property="og:title"[^>]*>/i,
    `<meta property="og:title" content="${safeOgTitle}">`,
  );
  out = replaceOrInjectHeadTag(
    out,
    /<meta\s+property="og:description"[^>]*>/i,
    `<meta property="og:description" content="${safeOgDesc}">`,
  );
  if (safeCanonical) {
    out = replaceOrInjectHeadTag(
      out,
      /<meta\s+property="og:url"[^>]*>/i,
      `<meta property="og:url" content="${safeCanonical}">`,
    );
  } else {
    out = stripHeadTag(out, /<meta\s+property="og:url"[^>]*>/gi);
  }
  out = replaceOrInjectHeadTag(
    out,
    /<meta\s+property="og:image"[^>]*>/i,
    `<meta property="og:image" content="${safeOgImage}">`,
  );
  out = replaceOrInjectHeadTag(
    out,
    /<meta\s+property="og:image:type"[^>]*>/i,
    `<meta property="og:image:type" content="image/png">`,
  );
  out = replaceOrInjectHeadTag(
    out,
    /<meta\s+property="og:image:width"[^>]*>/i,
    `<meta property="og:image:width" content="${width}">`,
  );
  out = replaceOrInjectHeadTag(
    out,
    /<meta\s+property="og:image:height"[^>]*>/i,
    `<meta property="og:image:height" content="${height}">`,
  );
  out = replaceOrInjectHeadTag(
    out,
    /<meta\s+property="og:image:alt"[^>]*>/i,
    `<meta property="og:image:alt" content="${safeImageAlt}">`,
  );
  if (safeCanonical) {
    out = replaceOrInjectHeadTag(
      out,
      /<meta\s+(?:name|property)="twitter:url"[^>]*>/i,
      `<meta name="twitter:url" content="${safeCanonical}">`,
    );
  } else {
    out = stripHeadTag(out, /<meta\s+(?:name|property)="twitter:url"[^>]*>/gi);
  }
  out = replaceOrInjectHeadTag(
    out,
    /<meta\s+(?:name|property)="twitter:title"[^>]*>/i,
    `<meta name="twitter:title" content="${safeOgTitle}">`,
  );
  out = replaceOrInjectHeadTag(
    out,
    /<meta\s+(?:name|property)="twitter:description"[^>]*>/i,
    `<meta name="twitter:description" content="${safeOgDesc}">`,
  );
  out = replaceOrInjectHeadTag(
    out,
    /<meta\s+(?:name|property)="twitter:image"[^>]*>/i,
    `<meta name="twitter:image" content="${safeOgImage}">`,
  );
  out = replaceOrInjectHeadTag(
    out,
    /<meta\s+(?:name|property)="twitter:image:alt"[^>]*>/i,
    `<meta name="twitter:image:alt" content="${safeImageAlt}">`,
  );

  if (opts.noIndex) {
    out = replaceOrInjectHeadTag(
      out,
      /<meta\s+name="robots"[^>]*>/i,
      `<meta name="robots" content="noindex, nofollow">`,
    );
  }

  if (opts.jsonLd) {
    const jsonLdTag = `<script type="application/ld+json" data-asr-jsonld="true">${escapeJsonLd(opts.jsonLd)}</script>`;
    out = replaceOrInjectHeadTag(
      out,
      /<script\s+type="application\/ld\+json"[^>]*data-asr-jsonld="true"[^>]*>[\s\S]*?<\/script>/i,
      jsonLdTag,
    );
  } else if (opts.jsonLd === null || opts.noIndex) {
    out = out.replace(
      /\s*<script\s+type="application\/ld\+json"[^>]*data-asr-jsonld="true"[^>]*>[\s\S]*?<\/script>/gi,
      "",
    );
  }

  if (Array.isArray(opts.extraHeadTags) && opts.extraHeadTags.length > 0) {
    const joined = opts.extraHeadTags
      .map((t) => t.trim())
      .filter(Boolean)
      .join("\n    ");
    if (joined) {
      out = out.replace(/<\/head>/i, () => `    ${joined}\n  </head>`);
    }
  }

  return out;
}

/**
 * Injects the `/` Home Hero LCP WebP poster `<link rel="preload" data-asr-hero-preload="1">`
 * BEFORE the inline session-rotation `<script>` in `index.html`, so repeat session visits
 * (`idx = 1..4`) mutate the preload `href` in place rather than downloading two posters.
 */
export function injectHomeHeroPreload(
  html: string,
  posterHref = "/posters/ben-tivoli.webp?v=2",
): string {
  const preloadTag = `<link rel="preload" href="${escapeHtml(posterHref)}" as="image" type="image/webp" data-asr-hero-preload="1">`;
  if (/<link\b[^>]*\bdata-asr-hero-preload\b[^>]*>/i.test(html)) {
    return html.replace(
      /<link\b[^>]*\bdata-asr-hero-preload\b[^>]*>/i,
      () => preloadTag,
    );
  }
  const commentMarker = /(\n[ \t]*<!--\s*Route-scoped\b)/i;
  if (commentMarker.test(html)) {
    return html.replace(commentMarker, `\n    ${preloadTag}$1`);
  }
  const scriptMarker = /(\n[ \t]*<script>\s*\(function\s*\(\)\s*\{[\s\S]*?asr_hero_video_index)/i;
  if (scriptMarker.test(html)) {
    return html.replace(scriptMarker, `\n    ${preloadTag}$1`);
  }
  return html.replace(/<\/head>/i, () => `    ${preloadTag}\n  </head>`);
}

export function computeTieAwareTeamRanks(
  list: Array<Pick<TeamProfile, "pts">>,
): number[] {
  const ranks: number[] = [];
  let prevCents = NaN;
  let prevRank = 1;
  for (let idx = 0; idx < list.length; idx++) {
    const cents = Math.round(Number(list[idx]?.pts || 0) * 100);
    const rank = idx > 0 && cents === prevCents ? prevRank : idx + 1;
    ranks.push(rank);
    prevCents = cents;
    prevRank = rank;
  }
  return ranks;
}

export interface EntityBackdropLookup {
  getPlayerCoords: (nameOrKey: string) => [number, number] | null;
  getSetterCoords: (nameOrSlug: string) => [number, number] | null;
  getTeamCoords: (team: Partial<TeamProfile> | null | undefined) => [number, number] | null;
  getCountryCoords: (countryOrCity: string) => [number, number] | null;
}

function isValidMapboxCoords(coords: unknown): coords is [number, number] {
  return (
    Array.isArray(coords) &&
    coords.length === 2 &&
    typeof coords[0] === "number" &&
    typeof coords[1] === "number" &&
    Number.isFinite(coords[0]) &&
    Number.isFinite(coords[1]) &&
    Math.abs(coords[0]) <= 85.0511 &&
    Math.abs(coords[1]) <= 180
  );
}

function extractSetterTokens(course: CourseData): string[] {
  const tokens: string[] = [];
  const pushRaw = (val: unknown) => {
    if (!val) return;
    if (Array.isArray(val)) {
      for (const item of val) pushRaw(item);
      return;
    }
    if (typeof val === "string") {
      for (const part of splitNameList(val)) {
        tokens.push(part);
      }
    }
  };
  pushRaw(course.leadSettersNormalized);
  pushRaw(course.assistantSettersNormalized);
  pushRaw(course.leadSetters);
  pushRaw(course.assistantsetters);
  pushRaw(course.setter);
  return tokens;
}

/**
 * Pre-indexes representative Mapbox `[lat, lon]` coordinates for Players, Setters,
 * Teams/Gyms, and Countries/Cities in `O(N)` over already-parsed course coordinates,
 * reusing existing `.cache/og-backdrops` tiles with zero extra Mapbox Static API calls.
 */
export function buildEntityBackdropLookup(
  state: Partial<ComputedASRState> | null | undefined,
): EntityBackdropLookup {
  const playerCoords = new Map<string, [number, number]>();
  const setterCoords = new Map<string, [number, number]>();
  const regionCoords = new Map<string, [number, number]>();

  const setFirst = (map: Map<string, [number, number]>, rawKey: string, coords: [number, number]) => {
    const trimmed = String(rawKey || "").trim();
    if (!trimmed) return;
    const norm = normalizeName(trimmed);
    if (norm && !map.has(norm)) map.set(norm, coords);
    const slug = createSlug(trimmed);
    if (slug && !map.has(slug)) map.set(slug, coords);
  };

  if (state) {
    const mergedCourses = new Map<string, { course: CourseData; orderIdx: number }>();
    let nextOrderIdx = 0;
    for (const [rawName, cInfo] of Object.entries(state.cMet || {})) {
      const key = String(cInfo?.name || rawName || "").trim().toUpperCase();
      if (!key) continue;
      const existing = mergedCourses.get(key);
      mergedCourses.set(key, {
        course: { ...(existing?.course || {}), ...cInfo, name: cInfo?.name || rawName },
        orderIdx: existing ? existing.orderIdx : nextOrderIdx++,
      });
    }
    for (const cInfo of state.masterCourseList || []) {
      const key = String(cInfo?.name || "").trim().toUpperCase();
      if (!key) continue;
      const existing = mergedCourses.get(key);
      mergedCourses.set(key, {
        course: {
          ...(existing?.course || {}),
          ...cInfo,
          name: cInfo.name || existing?.course?.name || key,
        },
        orderIdx: existing ? existing.orderIdx : nextOrderIdx++,
      });
    }

    const sortedValidCourses = Array.from(mergedCourses.entries())
      .filter(([, entry]) => isValidMapboxCoords(entry.course.parsedCoords))
      .sort((a, b) => {
        const runsA = Number(a[1].course.totalAllTimeRuns ?? a[1].course.totalRuns ?? 0);
        const runsB = Number(b[1].course.totalAllTimeRuns ?? b[1].course.totalRuns ?? 0);
        if (runsB !== runsA) return runsB - runsA;
        return a[1].orderIdx - b[1].orderIdx;
      });

    for (const [courseKey, { course }] of sortedValidCourses) {
      const coords = course.parsedCoords as [number, number];

      const boardBuckets = [
        state.lbAT?.M?.[courseKey],
        state.lbAT?.F?.[courseKey],
        state.lbSeason26?.M?.[courseKey],
        state.lbSeason26?.F?.[courseKey],
      ];
      for (const bucket of boardBuckets) {
        if (!bucket) continue;
        for (const pKey of Object.keys(bucket)) {
          setFirst(playerCoords, pKey, coords);
          const displayName = state.atMet?.[pKey]?.name || state.dnMap?.[pKey];
          if (displayName) setFirst(playerCoords, displayName, coords);
        }
      }

      for (const setterToken of extractSetterTokens(course)) {
        setFirst(setterCoords, setterToken, coords);
      }

      const rawCountry = String(course.country || "").trim();
      if (rawCountry && rawCountry.toUpperCase() !== "UNKNOWN") {
        setFirst(regionCoords, rawCountry, coords);
        const fixed = fixCountryEntity(rawCountry, course.flag || "");
        if (fixed.name) setFirst(regionCoords, fixed.name, coords);
        const canonical = normalizeCountryName(rawCountry);
        if (canonical) setFirst(regionCoords, canonical, coords);
      }

      const rawCity = String(course.city || "").trim();
      if (rawCity) {
        setFirst(regionCoords, rawCity, coords);
        if (course.stateProv && rawCountry) {
          setFirst(regionCoords, `${rawCity} ${course.stateProv} ${rawCountry}`, coords);
        }
      }
    }
  }

  const lookupMap = (map: Map<string, [number, number]>, raw: string): [number, number] | null => {
    const trimmed = String(raw || "").trim();
    if (!trimmed) return null;
    const norm = normalizeName(trimmed);
    if (norm && map.has(norm)) return map.get(norm)!;
    const slug = createSlug(trimmed);
    if (slug && map.has(slug)) return map.get(slug)!;
    return null;
  };

  const getPlayerCoords = (nameOrKey: string): [number, number] | null =>
    lookupMap(playerCoords, nameOrKey);

  const getSetterCoords = (nameOrSlug: string): [number, number] | null =>
    lookupMap(setterCoords, nameOrSlug) || getPlayerCoords(nameOrSlug);

  const getTeamCoords = (
    team: Partial<TeamProfile> | null | undefined,
  ): [number, number] | null => {
    if (!team) return null;
    const roster = [...(team.bestPlayers || []), ...(team.players || [])].sort(
      (a, b) => Number(b?.rating || 0) - Number(a?.rating || 0),
    );
    for (const member of roster) {
      if (!member) continue;
      const hit =
        (member.pKey ? getPlayerCoords(member.pKey) : null) ||
        (member.name ? getPlayerCoords(member.name) : null);
      if (hit) return hit;
    }
    if (team.location) {
      const locHit = getCountryCoords(team.location);
      if (locHit) return locHit;
    }
    return null;
  };

  const getCountryCoords = (countryOrCity: string): [number, number] | null => {
    const direct = lookupMap(regionCoords, countryOrCity);
    if (direct) return direct;
    const canonical = normalizeCountryName(String(countryOrCity || "").trim());
    if (canonical) {
      const canonHit = lookupMap(regionCoords, canonical);
      if (canonHit) return canonHit;
    }
    const fixed = fixCountryEntity(String(countryOrCity || "").trim(), "");
    if (fixed.name) {
      const fixedHit = lookupMap(regionCoords, fixed.name);
      if (fixedHit) return fixedHit;
    }
    return null;
  };

  return {
    getPlayerCoords,
    getSetterCoords,
    getTeamCoords,
    getCountryCoords,
  };
}

export function normalizeOrigin(origin: string): string {
  return String(origin || "https://apexspeedrun.com").replace(/\/+$/, "");
}

export function buildRobotsTxt(origin: string): string {
  const base = normalizeOrigin(origin);
  return [
    "User-agent: *",
    "Allow: /",
    "Disallow: /api/",
    "",
    `Sitemap: ${base}/sitemap.xml`,
    "",
  ].join("\n");
}

export interface SitemapUrlEntry {
  loc: string;
  lastmod?: string | null;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function toIsoDateOnly(raw: unknown): string | null {
  if (!raw) return null;
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d.toISOString().split("T")[0];
  }
  const str = String(raw).trim();
  if (!str) return null;
  if (ISO_DATE_RE.test(str)) return str;
  const parsed = Date.parse(str);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString().split("T")[0];
}

/**
 * Derives an honest, deterministic YYYY-MM-DD `<lastmod>` from the latest real
 * run or course-set timestamp in the dataset so hourly cron/cache refreshes with
 * zero new runs never churn `sitemap.xml`.
 */
export function deriveDatasetLastmod(
  state: Partial<ComputedASRState> | null | undefined,
): string | null {
  if (!state) return null;
  let latestIso = "";
  const consider = (raw: unknown) => {
    const iso = toIsoDateOnly(raw);
    if (iso && iso > latestIso) latestIso = iso;
  };

  for (const item of state.recentFeed || []) {
    consider(item?.timeString);
  }
  for (const course of state.masterCourseList || []) {
    consider(course?.dateSet);
    consider(course?.date);
  }

  return latestIso || null;
}

export function buildSitemapXml(
  urls: Array<string | SitemapUrlEntry>,
  defaultLastmod?: string | null,
): string {
  const seen = new Set<string>();
  const normalized: SitemapUrlEntry[] = [];
  for (const item of urls) {
    const loc = typeof item === "string" ? item : item.loc;
    if (!loc || seen.has(loc)) continue;
    seen.add(loc);
    const explicitLastmod =
      typeof item === "string" ? undefined : item.lastmod;
    normalized.push({
      loc,
      lastmod:
        explicitLastmod !== undefined
          ? explicitLastmod
          : defaultLastmod ?? null,
    });
  }

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${normalized
    .map((entry) => {
      const safeLoc = escapeHtml(entry.loc);
      const validDate =
        typeof entry.lastmod === "string" && ISO_DATE_RE.test(entry.lastmod.trim())
          ? entry.lastmod.trim()
          : null;
      return validDate
        ? `  <url>\n    <loc>${safeLoc}</loc>\n    <lastmod>${escapeHtml(validDate)}</lastmod>\n  </url>`
        : `  <url>\n    <loc>${safeLoc}</loc>\n  </url>`;
    })
    .join("\n")}\n</urlset>\n`;
}

export function buildWebAppJsonLd(
  origin: string,
  kpi?: {
    players?: number;
    courses?: number;
    runs?: number;
    countries?: number;
  } | null,
): Record<string, unknown> {
  const base = normalizeOrigin(origin);
  const playersCount = Number(kpi?.players ?? 0);
  const runsCount = Number(kpi?.runs ?? 0);

  return {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "Apex Speed Run",
    alternateName: "ASR",
    url: `${base}/`,
    image: `${base}/apexspeedrun.png`,
    applicationCategory: "SportsApplication",
    operatingSystem: "Any",
    description:
      "Open-source global speed parkour leaderboards, Locomotive Quotient (LQ) rankings, and verified urban course directory.",
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
    },
    publisher: {
      "@type": "SportsOrganization",
      name: "Apex Speed Run",
      sport: "Parkour",
      url: `${base}/`,
      logo: `${base}/apexspeedrun.png`,
    },
    ...(playersCount > 0 || runsCount > 0
      ? {
          interactionStatistic: [
            ...(playersCount > 0
              ? [
                  {
                    "@type": "InteractionCounter",
                    interactionType: "https://schema.org/JoinAction",
                    userInteractionCount: Math.round(playersCount),
                  },
                ]
              : []),
            ...(runsCount > 0
              ? [
                  {
                    "@type": "InteractionCounter",
                    interactionType: "https://schema.org/AchieveAction",
                    userInteractionCount: Math.round(runsCount),
                  },
                ]
              : []),
          ],
        }
      : {}),
  };
}

export function buildVideoLabJsonLd(origin: string): Record<string, unknown> {
  const base = normalizeOrigin(origin);
  return {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "ASR Video Lab",
    alternateName: "Apex Speed Run Video Lab",
    url: `${base}/lab`,
    applicationCategory: "MultimediaApplication",
    operatingSystem: "Any",
    browserRequirements: "Requires HTML5 Video and Canvas support",
    description:
      "Frame-accurate speed parkour run timer, 2-to-4 clip synchronized run comparison, and course checkpoint overlay lab by Apex Speed Run.",
    featureList: [
      "Frame-by-frame centisecond run stopwatch",
      "2-to-4 clip synchronized run comparison",
      "Course checkpoint and rule overlay editor",
    ],
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
    },
    isPartOf: {
      "@type": "WebApplication",
      name: "Apex Speed Run",
      url: `${base}/`,
    },
  };
}

export function buildPersonJsonLd(
  origin: string,
  person: {
    name: string;
    slug: string;
    role?: "player" | "setter";
    countryName?: string;
    homeGym?: string;
    igHandle?: string;
    description?: string;
  },
): Record<string, unknown> {
  const base = normalizeOrigin(origin);
  const section = person.role === "setter" ? "setters" : "players";
  const url = `${base}/${section}/${encodeURIComponent(person.slug)}`;

  const sameAs: string[] = [];
  if (person.igHandle) {
    const cleanIg = person.igHandle.replace(/^@/, "").trim();
    if (/^[A-Za-z0-9._]+$/.test(cleanIg)) {
      sameAs.push(`https://instagram.com/${cleanIg}`);
    }
  }

  const countries = resolvePlayerCountries({ countryName: person.countryName });
  const nationality =
    countries.length === 1
      ? { "@type": "Country", name: countries[0].name }
      : countries.length > 1
        ? countries.map((c) => ({ "@type": "Country", name: c.name }))
        : undefined;

  return {
    "@context": "https://schema.org",
    "@type": "Person",
    name: person.name,
    url,
    description:
      person.description ||
      `${person.name} on Apex Speed Run global speed parkour leaderboards.`,
    ...(nationality ? { nationality } : {}),
    ...(person.homeGym && person.homeGym !== "UNAFFILIATED"
      ? {
          affiliation: {
            "@type": "SportsTeam",
            name: person.homeGym,
          },
        }
      : {}),
    ...(sameAs.length > 0 ? { sameAs } : {}),
  };
}

export function buildCourseJsonLd(
  origin: string,
  course: {
    name: string;
    slug: string;
    city?: string;
    stateProv?: string;
    country?: string;
    length?: string;
    elevation?: string;
    mRecord?: number | null;
    fRecord?: number | null;
    parsedCoords?: [number, number] | null;
    description?: string;
  },
): Record<string, unknown> {
  const base = normalizeOrigin(origin);
  const url = `${base}/courses/${encodeURIComponent(course.slug)}`;

  const hasCoords =
    Array.isArray(course.parsedCoords) &&
    course.parsedCoords.length === 2 &&
    Number.isFinite(course.parsedCoords[0]) &&
    Number.isFinite(course.parsedCoords[1]);

  const addressParts: Record<string, string> = {};
  if (course.city) addressParts.addressLocality = course.city;
  if (course.stateProv) addressParts.addressRegion = course.stateProv;
  if (course.country) addressParts.addressCountry = course.country;

  const additionalProperty: Record<string, unknown>[] = [];
  if (course.length !== undefined && course.length !== null && String(course.length).trim() !== "") {
    const rawLen = String(course.length).trim();
    const parsedLen = Number(rawLen.replace(/m$/i, "").trim());
    additionalProperty.push(
      Number.isFinite(parsedLen) && parsedLen > 0
        ? {
            "@type": "PropertyValue",
            name: "Course Length",
            value: Math.round(parsedLen),
            unitCode: "MTR",
          }
        : {
            "@type": "PropertyValue",
            name: "Course Length",
            value: rawLen,
          },
    );
  }
  if (course.elevation !== undefined && course.elevation !== null && String(course.elevation).trim() !== "") {
    const rawElev = String(course.elevation).trim();
    const parsedElev = Number(rawElev.replace(/m$/i, "").trim());
    additionalProperty.push(
      Number.isFinite(parsedElev)
        ? {
            "@type": "PropertyValue",
            name: "Elevation Change",
            value: Math.round(parsedElev),
            unitCode: "MTR",
          }
        : {
            "@type": "PropertyValue",
            name: "Elevation Change",
            value: rawElev,
          },
    );
  }
  if (typeof course.mRecord === "number" && Number.isFinite(course.mRecord)) {
    additionalProperty.push({
      "@type": "PropertyValue",
      name: "Men's Course Record",
      value: course.mRecord.toFixed(2),
      unitCode: "SEC",
    });
  }
  if (typeof course.fRecord === "number" && Number.isFinite(course.fRecord)) {
    additionalProperty.push({
      "@type": "PropertyValue",
      name: "Women's Course Record",
      value: course.fRecord.toFixed(2),
      unitCode: "SEC",
    });
  }

  return {
    "@context": "https://schema.org",
    "@type": "SportsActivityLocation",
    name: `${course.name} Speed Run`,
    url,
    sport: "Parkour",
    description:
      course.description ||
      `Verified Apex Speed Run urban parkour course.`,
    ...(Object.keys(addressParts).length > 0
      ? {
          address: {
            "@type": "PostalAddress",
            ...addressParts,
          },
        }
      : {}),
    ...(hasCoords
      ? {
          geo: {
            "@type": "GeoCoordinates",
            latitude: course.parsedCoords![0],
            longitude: course.parsedCoords![1],
          },
        }
      : {}),
    ...(additionalProperty.length > 0 ? { additionalProperty } : {}),
  };
}

export function syncClientJsonLdTag(
  doc:
    | Pick<
        Document,
        "head" | "querySelector" | "querySelectorAll" | "createElement"
      >
    | null
    | undefined,
  jsonLd: Record<string, unknown> | null,
  options?: { preservePrerendered?: boolean },
): void {
  if (!doc || !doc.head) return;
  const existing = Array.from(
    doc.querySelectorAll('script[data-asr-jsonld="true"]'),
  );
  if (!jsonLd) {
    for (const node of existing) {
      node.remove();
    }
    return;
  }

  let target = existing[0] as HTMLScriptElement | undefined;
  for (let i = 1; i < existing.length; i++) {
    existing[i].remove();
  }

  // On initial mount of a prerendered/SSR route while Phase-1 directory snapshot is still active,
  // keep the richer server-injected JSON-LD schema untouched until client navigation or full hydration.
  if (
    options?.preservePrerendered &&
    target &&
    target.getAttribute("data-asr-jsonld-client") !== "true" &&
    Boolean(target.textContent && target.textContent.trim().length > 0)
  ) {
    return;
  }

  const serialized = JSON.stringify(jsonLd);
  if (!target) {
    target = doc.createElement("script");
    target.setAttribute("type", "application/ld+json");
    target.setAttribute("data-asr-jsonld", "true");
    doc.head.appendChild(target);
  }
  target.setAttribute("data-asr-jsonld-client", "true");
  if (target.textContent !== serialized) {
    target.textContent = serialized;
  }
}

