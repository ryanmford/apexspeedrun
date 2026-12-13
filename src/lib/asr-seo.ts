import { resolvePlayerCountries } from "./asr-utils.ts";

export interface SeoInjectionOptions {
  title: string;
  description: string;
  canonicalUrl?: string | null;
  ogImageUrl: string;
  ogType?: string;
  ogImageWidth?: number;
  ogImageHeight?: number;
  ogImageAlt?: string;
  noIndex?: boolean;
  jsonLd?: Record<string, unknown> | null;
}

export function escapeHtml(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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
  const safeDesc = escapeHtml(opts.description);
  const rawCanonical = typeof opts.canonicalUrl === "string" ? opts.canonicalUrl.trim() : "";
  const safeCanonical = rawCanonical ? escapeHtml(rawCanonical) : "";
  const safeOgImage = escapeHtml(opts.ogImageUrl);
  const safeOgType = escapeHtml(opts.ogType || "website");
  const safeImageAlt = escapeHtml(opts.ogImageAlt || opts.title);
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
    `<meta property="og:title" content="${safeTitle}">`,
  );
  out = replaceOrInjectHeadTag(
    out,
    /<meta\s+property="og:description"[^>]*>/i,
    `<meta property="og:description" content="${safeDesc}">`,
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
    `<meta name="twitter:title" content="${safeTitle}">`,
  );
  out = replaceOrInjectHeadTag(
    out,
    /<meta\s+(?:name|property)="twitter:description"[^>]*>/i,
    `<meta name="twitter:description" content="${safeDesc}">`,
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
  }

  return out;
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

export function buildSitemapXml(
  urls: string[],
  lastmod = new Date().toISOString().split("T")[0],
): string {
  const uniqueUrls = Array.from(new Set(urls));
  const safeLastmod = escapeHtml(lastmod);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${uniqueUrls
    .map(
      (u) =>
        `  <url>\n    <loc>${escapeHtml(u)}</loc>\n    <lastmod>${safeLastmod}</lastmod>\n  </url>`,
    )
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
  if (course.length) {
    additionalProperty.push({
      "@type": "PropertyValue",
      name: "Course Length",
      value: course.length,
    });
  }
  if (course.elevation) {
    additionalProperty.push({
      "@type": "PropertyValue",
      name: "Elevation Change",
      value: course.elevation,
    });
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
