import { parseSafeHttpUrl } from "./video-embed.ts";

export const CONFIG = {
  SNAPSHOT_KEY: "asr_data_vault_v1_integrated_v70_compact_snap",
  PREFS_KEY: "asr_user_prefs_v1",
  REFRESH_INTERVAL: 300000, // 5 mins
  SKOOL_LINK:
    "https://www.skool.com/apexmovement/about?ref=cdbeb6ddf53f452ab40ac16f6a8deb93",
  SPREADSHEET_ID: "1DcLZyAO2QZij_176vsC7_rWWTVbxwt8X9Jw7YWM_7j4",
  SHEET_GIDS: {
    MENS: "595214914",
    WOMENS: "566627843",
    LIVE: "623600169",
    SETS: "1961325686",
  },
  DATES: {
    OPEN_START: "2026-03-02T00:00:00Z",
    OPEN_END: "2026-05-31T23:59:59Z",
  },
  FALLBACKS: {
    UNKNOWN_LOCATION: "UNKNOWN",
    UNKNOWN_FLAG: "🏳️",
    UNAFFILIATED: "UNAFFILIATED",
  },
  LINKS: {
    SKILL_RUN: "https://apexskillrun.com",
    APW: "https://ryanmford.github.io/apexparkourworld",
    HQ: "https://apexmovement.co",
    COACH_MENTORSHIP: "https://apexmovement.co/coach",
    DENVER: "https://apexdenver.com",
    SHOP: "https://shop.apexmovement.com/",
    SUBSTACK: "https://apexmovement.substack.com/",
    INSTAGRAM: "https://www.instagram.com/apexspeedrun/",
    YOUTUBE: "https://www.youtube.com/apexmovement",
    BEACONS: "https://beacons.ai/apexspeedrun",
    DRIVE_UPLOAD:
      "https://drive.google.com/drive/folders/1EPR8ZK09w8PtZ9XrC7N7lW7P8nPJ-anN?usp=sharing",
    SKOOL_AUDIT:
      "https://www.skool.com/apexmovement/share-verify-asr-clips-here",
  },
};

export const THEME = {
  CARD: (t: string) =>
    t === "dark"
      ? "bg-zinc-950/70 border-white/[0.08] text-zinc-100"
      : "bg-white border-black/[0.08] text-zinc-900",
  HEADING_HOF:
    "text-[11px] sm:text-[13px] font-display font-bold uppercase tracking-tight opacity-90",
  LABEL:
    "text-[10px] font-display font-black uppercase tracking-[0.14em] text-zinc-500",
  VALUE: "font-mono font-black tabular-nums tracking-tighter",
  BENTO_CARD: (t: string) =>
    cn(
      "rounded-2xl border transition-colors duration-150",
      t === "dark"
        ? "bg-zinc-950/70 border-white/[0.08] text-zinc-100 hover:bg-white/[0.03] hover:border-white/[0.16]"
        : "bg-white border-black/[0.08] text-zinc-900 hover:bg-zinc-50 hover:border-black/[0.16]",
    ),
  ICON_BUTTON: (_t?: string) =>
    "min-h-[44px] min-w-[44px] p-2 sm:p-2.5 transition-colors active:scale-95 text-zinc-500 hover:text-orange-500 flex items-center justify-center cursor-pointer rounded-xl",
};

export const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(" ");

export const foldSpecialLatin = (s: string): string =>
  s
    .replace(/[øØ]/g, "o")
    .replace(/[łŁŀĿ]/g, "l")
    .replace(/[đĐðÐ]/g, "d")
    .replace(/[ħĦ]/g, "h")
    .replace(/[ŧŦ]/g, "t")
    .replace(/[ıİ]/g, "i")
    .replace(/æ/gi, "ae")
    .replace(/œ/gi, "oe")
    .replace(/[ßẞ]/g, "ss")
    .replace(/[þÞ]/g, "th");

export const normalizeForSearch = (str: string | null | undefined): string => {
  if (!str) return "";
  return foldSpecialLatin(str.toLowerCase())
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
};

/**
 * Relevance tier for entity search results:
 * 4 = exact primary match, 3 = primary prefix, 2 = primary word-boundary match,
 * 1 = primary substring, 0 = secondary-field-only match (or no primary match).
 */
export const rankSearchMatch = (
  query: string,
  primary: string | null | undefined,
  secondary?: string | null | undefined,
): number => {
  const q = normalizeForSearch(query).trim();
  if (!q) return 0;
  const p = normalizeForSearch(primary).trim();
  if (p) {
    if (p === q) return 4;
    if (p.startsWith(q)) return 3;
    const words = p.split(/[\s\-_/.,]+/);
    if (words.some((w) => w.startsWith(q))) return 2;
    if (p.includes(q)) return 1;
  }
  if (secondary) {
    const s = normalizeForSearch(secondary);
    if (s.includes(q)) return 0;
  }
  return 0;
};

const ALIAS_MAP: Record<string, string> = {
  "muhammadsteedbaloch": "muhammadbaloch",
};

export const createSlug = (n: string) => {
  if (!n) return "";
  return foldSpecialLatin(String(n).toLowerCase())
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s-]/g, "") // remove anything that's not a letter, number, space, or hyphen
    .trim()
    .replace(/[\s-]+/g, "-"); // replace spaces and consecutive hyphens with a single hyphen
};

export const normalizeName = (n: string) => {
  if (!n) return "";
  const raw = foldSpecialLatin(String(n).toLowerCase())
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
  return ALIAS_MAP[raw] || raw;
};

const COUNTRY_ALIAS_MAP: Record<string, string> = {
  "UNITED STATES OF AMERICA": "USA",
  "UNITED STATES": "USA",
  "U.S.A.": "USA",
  "U.S.": "USA",
  US: "USA",
  USA: "USA",
  "UNITED KINGDOM": "UK",
  "GREAT BRITAIN": "UK",
  ENGLAND: "UK",
  UK: "UK",
  "U.K.": "UK",
  SCOTLAND: "UK",
  WALES: "UK",
  "NORTHERN IRELAND": "UK",
  "UNITED ARAB EMIRATES": "UAE",
  UAE: "UAE",
  "SOUTH KOREA": "KOREA",
  "REPUBLIC OF KOREA": "KOREA",
  "RUSSIAN FEDERATION": "RUSSIA",
  "THE NETHERLANDS": "NETHERLANDS",
  HOLLAND: "NETHERLANDS",
  "CZECH REPUBLIC": "CZECHIA",
  "UNITED MEXICAN STATES": "MEXICO",
  MACAO: "MACAU",
  "MACAU SAR": "MACAU",
  "HONG KONG SAR": "HONG KONG",
  "COTE D'IVOIRE": "IVORY COAST",
  "COTE DIVOIRE": "IVORY COAST",
  TURKIYE: "TURKEY",
  ISRAEL: "ISRAEL",
  TAIWAN: "TAIWAN",
  SWITZERLAND: "SWITZERLAND",
};

export const COUNTRY_FLAG_MAP: Record<string, string> = {
  // North America & Caribbean
  USA: "🇺🇸",
  CANADA: "🇨🇦",
  MEXICO: "🇲🇽",
  "PUERTO RICO": "🇵🇷",
  JAMAICA: "🇯🇲",
  "EL SALVADOR": "🇸🇻",
  GUATEMALA: "🇬🇹",
  HONDURAS: "🇭🇳",
  "COSTA RICA": "🇨🇷",
  PANAMA: "🇵🇦",
  NICARAGUA: "🇳🇮",
  BELIZE: "🇧🇿",
  CUBA: "🇨🇺",
  "DOMINICAN REPUBLIC": "🇩🇴",
  HAITI: "🇭🇹",
  BAHAMAS: "🇧🇸",
  BARBADOS: "🇧🇧",
  "TRINIDAD AND TOBAGO": "🇹🇹",
  "ANTIGUA AND BARBUDA": "🇦🇬",
  DOMINICA: "🇩🇲",
  GRENADA: "🇬🇩",
  "SAINT KITTS AND NEVIS": "🇰🇳",
  "SAINT LUCIA": "🇱🇨",
  "SAINT VINCENT AND THE GRENADINES": "🇻🇨",
  // South America
  BRAZIL: "🇧🇷",
  ARGENTINA: "🇦🇷",
  CHILE: "🇨🇱",
  COLOMBIA: "🇨🇴",
  PERU: "🇵🇪",
  VENEZUELA: "🇻🇪",
  BOLIVIA: "🇧🇴",
  ECUADOR: "🇪🇨",
  PARAGUAY: "🇵🇾",
  URUGUAY: "🇺🇾",
  GUYANA: "🇬🇾",
  SURINAME: "🇸🇷",
  // Europe
  UK: "🇬🇧",
  FRANCE: "🇫🇷",
  GERMANY: "🇩🇪",
  SPAIN: "🇪🇸",
  ITALY: "🇮🇹",
  PORTUGAL: "🇵🇹",
  NETHERLANDS: "🇳🇱",
  BELGIUM: "🇧🇪",
  LUXEMBOURG: "🇱🇺",
  SWITZERLAND: "🇨🇭",
  AUSTRIA: "🇦🇹",
  IRELAND: "🇮🇪",
  ICELAND: "🇮🇸",
  DENMARK: "🇩🇰",
  NORWAY: "🇳🇴",
  SWEDEN: "🇸🇪",
  FINLAND: "🇫🇮",
  ESTONIA: "🇪🇪",
  LATVIA: "🇱🇻",
  LITHUANIA: "🇱🇹",
  POLAND: "🇵🇱",
  CZECHIA: "🇨🇿",
  SLOVAKIA: "🇸🇰",
  HUNGARY: "🇭🇺",
  SLOVENIA: "🇸🇮",
  CROATIA: "🇭🇷",
  "BOSNIA AND HERZEGOVINA": "🇧🇦",
  SERBIA: "🇷🇸",
  MONTENEGRO: "🇲🇪",
  KOSOVO: "🇽🇰",
  ALBANIA: "🇦🇱",
  "NORTH MACEDONIA": "🇲🇰",
  GREECE: "🇬🇷",
  BULGARIA: "🇧🇬",
  ROMANIA: "🇷🇴",
  MOLDOVA: "🇲🇩",
  UKRAINE: "🇺🇦",
  BELARUS: "🇧🇾",
  RUSSIA: "🇷🇺",
  TURKEY: "🇹🇷",
  CYPRUS: "🇨🇾",
  MALTA: "🇲🇹",
  MONACO: "🇲🇨",
  ANDORRA: "🇦🇩",
  LIECHTENSTEIN: "🇱🇮",
  "SAN MARINO": "🇸🇲",
  GEORGIA: "🇬🇪",
  ARMENIA: "🇦🇲",
  AZERBAIJAN: "🇦🇿",
  // Africa
  TUNISIA: "🇹🇳",
  MOROCCO: "🇲🇦",
  ALGERIA: "🇩🇿",
  EGYPT: "🇪🇬",
  LIBYA: "🇱🇾",
  "SOUTH AFRICA": "🇿🇦",
  NIGERIA: "🇳🇬",
  KENYA: "🇰🇪",
  GHANA: "🇬🇭",
  SENEGAL: "🇸🇳",
  ETHIOPIA: "🇪🇹",
  TANZANIA: "🇹🇿",
  UGANDA: "🇺🇬",
  RWANDA: "🇷🇼",
  CAMEROON: "🇨🇲",
  "IVORY COAST": "🇨🇮",
  "SAO TOME AND PRINCIPE": "🇸🇹",
  "CABO VERDE": "🇨🇻",
  ANGOLA: "🇦🇴",
  MOZAMBIQUE: "🇲🇿",
  NAMIBIA: "🇳🇦",
  ZIMBABWE: "🇿🇼",
  ZAMBIA: "🇿🇲",
  BOTSWANA: "🇧🇼",
  MADAGASCAR: "🇲🇬",
  MAURITIUS: "🇲🇺",
  SUDAN: "🇸🇩",
  CONGO: "🇨🇬",
  // Asia & Middle East
  JAPAN: "🇯🇵",
  KOREA: "🇰🇷",
  CHINA: "🇨🇳",
  "HONG KONG": "🇭🇰",
  MACAU: "🇲🇴",
  TAIWAN: "🇹🇼",
  SINGAPORE: "🇸🇬",
  THAILAND: "🇹🇭",
  VIETNAM: "🇻🇳",
  MALAYSIA: "🇲🇾",
  INDONESIA: "🇮🇩",
  PHILIPPINES: "🇵🇭",
  INDIA: "🇮🇳",
  PAKISTAN: "🇵🇰",
  BANGLADESH: "🇧🇩",
  NEPAL: "🇳🇵",
  "SRI LANKA": "🇱🇰",
  CAMBODIA: "🇰🇭",
  LAOS: "🇱🇦",
  MYANMAR: "🇲🇲",
  MONGOLIA: "🇲🇳",
  KAZAKHSTAN: "🇰🇿",
  UZBEKISTAN: "🇺🇿",
  KYRGYZSTAN: "🇰🇬",
  ISRAEL: "🇮🇱",
  PALESTINE: "🇵🇸",
  LEBANON: "🇱🇧",
  JORDAN: "🇯🇴",
  IRAN: "🇮🇷",
  IRAQ: "🇮🇶",
  "SAUDI ARABIA": "🇸🇦",
  UAE: "🇦🇪",
  QATAR: "🇶🇦",
  KUWAIT: "🇰🇼",
  BAHRAIN: "🇧🇭",
  OMAN: "🇴🇲",
  SYRIA: "🇸🇾",
  YEMEN: "🇾🇪",
  AFGHANISTAN: "🇦🇫",
  // Oceania
  AUSTRALIA: "🇦🇺",
  "NEW ZEALAND": "🇳🇿",
  FIJI: "🇫🇯",
  SAMOA: "🇼🇸",
  TONGA: "🇹🇴",
  "PAPUA NEW GUINEA": "🇵🇬",
};

const FLAG_TO_COUNTRY_KEY: Record<string, string> = Object.entries(
  COUNTRY_FLAG_MAP,
).reduce<Record<string, string>>((acc, [k, fl]) => {
  if (!acc[fl]) acc[fl] = k;
  return acc;
}, {});

const COUNTRY_DISPLAY_OVERRIDES: Record<string, string> = {
  USA: "USA",
  UK: "UK",
  UAE: "UAE",
  KOREA: "South Korea",
  "SAO TOME AND PRINCIPE": "São Tomé and Príncipe",
};

const LOWERCASE_COUNTRY_WORDS = new Set(["and", "of", "the", "da", "de", "do"]);

export const normalizeCountryKey = (name?: string | null): string => {
  if (!name) return "";
  let n = foldSpecialLatin(String(name))
    .toUpperCase()
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  // Remove emojis and country flags, especially those preceded by a comma
  n = n.replace(/,\s*\p{Extended_Pictographic}+/gu, "");
  n = n.replace(/\p{Extended_Pictographic}+/gu, "");
  n = n.replace(/,\s*[\uD83C][\uDDE6-\uDDFF][\uD83C][\uDDE6-\uDDFF]/g, "");
  n = n.replace(/[\uD83C][\uDDE6-\uDDFF][\uD83C][\uDDE6-\uDDFF]/g, "");
  n = n.replace(/\s+/g, " ").trim().replace(/,$/, "").trim();

  if (
    !n ||
    n === "UNKNOWN" ||
    n === "UNDEFINED" ||
    n === "NULL" ||
    n === "UNAFFILIATED" ||
    n === "N/A" ||
    n === "NONE"
  ) {
    return "";
  }
  return COUNTRY_ALIAS_MAP[n] || n;
};

export const normalizeCountryName = normalizeCountryKey;

export const formatCountryDisplayName = (canonicalKey: string): string => {
  const key = normalizeCountryKey(canonicalKey);
  if (!key) return "";
  if (COUNTRY_DISPLAY_OVERRIDES[key]) return COUNTRY_DISPLAY_OVERRIDES[key];
  return key
    .split(" ")
    .filter(Boolean)
    .map((word, idx) => {
      const lower = word.toLowerCase();
      if (idx > 0 && LOWERCASE_COUNTRY_WORDS.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
};

export interface ResolvedCountryEntity {
  key: string;
  name: string;
  flag: string;
}

/**
 * Splits a single or multi-country string (e.g. "Tunisia, France", "Hong Kong, USA",
 * "São Tomé and Príncipe, Portugal") into deduplicated single-country records with
 * canonical keys, clean display names, and per-country emoji flags.
 */
export const resolveCountryEntities = (
  rawCountry?: string | null,
  rawFlag?: string | null,
): ResolvedCountryEntity[] => {
  const flagPairRegex = /[\uD83C][\uDDE6-\uDDFF]{2}/g;
  const explicitFlags = (String(rawFlag || "").match(flagPairRegex) || []).filter(
    (f) => f !== "🏳️",
  );
  const inlineFlags = (String(rawCountry || "").match(flagPairRegex) || []).filter(
    (f) => f !== "🏳️",
  );
  const flagTokens = explicitFlags.length > 0 ? explicitFlags : inlineFlags;

  const rawTokens = String(rawCountry || "")
    .split(/[,/&|;]+/)
    .map((part) => normalizeCountryKey(part))
    .filter(Boolean);

  const out: ResolvedCountryEntity[] = [];
  const seen = new Set<string>();

  if (rawTokens.length > 0) {
    rawTokens.forEach((key, idx) => {
      if (seen.has(key)) return;
      seen.add(key);

      // Prefer canonical ISO flag map so hometown/misaligned flags never corrupt country flags
      const canonicalFlag = COUNTRY_FLAG_MAP[key];
      const positionalFlag =
        rawTokens.length === flagTokens.length
          ? flagTokens[idx]
          : rawTokens.length === 1 && flagTokens.length === 1
            ? flagTokens[0]
            : "";

      out.push({
        key,
        name: formatCountryDisplayName(key),
        flag: canonicalFlag || positionalFlag || "",
      });
    });
    return out;
  }

  // Fallback when only country flag emoji(s) were supplied without text
  for (const fl of flagTokens) {
    const key = FLAG_TO_COUNTRY_KEY[fl];
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({
      key,
      name: formatCountryDisplayName(key),
      flag: fl,
    });
  }

  return out;
};

/**
 * Resolves all countries represented by a player or setter using their represented
 * country fields (`countryName` / `country` and `region` / `flag`) — never `townFlag` or `gymFlag`.
 */
export const resolvePlayerCountries = (
  entity:
    | {
        countryName?: string | null;
        country?: string | null;
        region?: string | null;
        flag?: string | null;
        townFlag?: string | null;
        gymFlag?: string | null;
        location?: string | null;
      }
    | null
    | undefined,
): ResolvedCountryEntity[] => {
  if (!entity) return [];
  const rawCountry = String(entity.countryName || entity.country || "").trim();
  const rawFlag = String(entity.region || entity.flag || "").trim();
  return resolveCountryEntities(rawCountry, rawFlag);
};

export const fixCountryEntity = (name: string, flag: string) => {
  const n = String(name || "").trim();
  const f = String(flag || "").trim();
  const flagRegex = /[\uD83C][\uDDE6-\uDDFF][\uD83C][\uDDE6-\uDDFF]/;

  if (flagRegex.test(n))
    return { name: CONFIG.FALLBACKS.UNKNOWN_LOCATION, flag: n };
  if (flagRegex.test(f))
    return { name: n || CONFIG.FALLBACKS.UNKNOWN_LOCATION, flag: f };

  if (/[,/&|;]/.test(n)) {
    const multi = resolveCountryEntities(n, f);
    if (multi.length > 1) {
      const combinedFlag = multi.map((m) => m.flag).filter(Boolean).join(" ");
      return {
        name: n,
        flag: combinedFlag || (f && f !== "🏳️" ? f : CONFIG.FALLBACKS.UNKNOWN_FLAG),
      };
    }
  }

  const normalized = normalizeCountryName(n);
  const finalName = normalized || CONFIG.FALLBACKS.UNKNOWN_LOCATION;
  const finalFlag =
    COUNTRY_FLAG_MAP[finalName] ||
    (f && f !== "🏳️" ? f : CONFIG.FALLBACKS.UNKNOWN_FLAG);
  return { name: finalName, flag: finalFlag };
};

export const getSetterLevel = (impact: number, sets: number): string | null => {
  if (impact >= 1000 && sets >= 100) return "3";
  if (impact >= 250 && sets >= 50) return "2";
  if (impact >= 20 && sets >= 10) return "1";
  return null;
};

export interface LocationLike {
  city?: string;
  location?: string;
  state?: string;
  stateProv?: string;
  region?: string;
  country?: string;
  nation?: string;
}

export const formatLocation = (locObj: string | LocationLike | null | undefined) => {
  if (!locObj) return CONFIG.FALLBACKS.UNKNOWN_LOCATION;

  let city: string;
  let state = "";
  let country = "";

  if (typeof locObj === "string") {
    const parts = locObj.split(",").map((p) => p.trim());
    if (parts.length >= 3) {
      city = parts[0];
      state = parts[1];
      country = parts[parts.length - 1];
    } else if (parts.length === 2) {
      city = parts[0];
      country = parts[1];
    } else {
      city = parts[0];
    }
  } else {
    city = locObj.city || locObj.location || "";
    state = locObj.state || locObj.stateProv || locObj.region || "";
    country = locObj.country || locObj.nation || "";
  }

  const clean = (s: string) => {
    return String(s || "")
      .toUpperCase()
      .trim()
      .replace(/,\s*\p{Extended_Pictographic}+/gu, "")
      .replace(/\p{Extended_Pictographic}+/gu, "")
      .replace(/,\s*[\uD83C][\uDDE6-\uDDFF][\uD83C][\uDDE6-\uDDFF]/g, "")
      .replace(/[\uD83C][\uDDE6-\uDDFF][\uD83C][\uDDE6-\uDDFF]/g, "")
      .trim()
      .replace(/,$/, "")
      .trim();
  };

  const c = clean(city);
  const s = clean(state);
  const normalizedCountry = normalizeCountryName(country).toUpperCase().trim();

  if (!c && !normalizedCountry) return CONFIG.FALLBACKS.UNKNOWN_LOCATION;

  // De-dupe if city is same as country or state
  const parts = [c];
  if (s && s !== c && s !== normalizedCountry && !c.includes(s)) parts.push(s);
  if (
    normalizedCountry &&
    normalizedCountry !== c &&
    !c.endsWith(normalizedCountry)
  )
    parts.push(normalizedCountry);

  return parts.filter(Boolean).join(", ");
};

const OG_LOCATION_ACRONYMS = new Set([
  "USA",
  "UK",
  "UAE",
  "DC",
  "NSW",
  "QLD",
  "VIC",
  "ACT",
  "TAS",
  "CDMX",
  "SAR",
]);

const OG_LOCATION_MINOR_WORDS = new Set([
  "of",
  "and",
  "de",
  "da",
  "do",
  "dos",
  "das",
  "del",
  "la",
  "le",
  "les",
  "du",
  "en",
  "sur",
  "y",
]);

function formatLocationSegment(raw: string, preserveTwoLetterCode = false): string {
  const cleaned = String(raw || "")
    .trim()
    .replace(/,\s*\p{Extended_Pictographic}+/gu, "")
    .replace(/\p{Extended_Pictographic}+/gu, "")
    .replace(/,\s*[\uD83C][\uDDE6-\uDDFF][\uD83C][\uDDE6-\uDDFF]/g, "")
    .replace(/[\uD83C][\uDDE6-\uDDFF][\uD83C][\uDDE6-\uDDFF]/g, "")
    .trim()
    .replace(/,$/, "")
    .trim();

  const upper = cleaned.toUpperCase();
  if (
    !upper ||
    upper === "UNKNOWN" ||
    upper === "UNDEFINED" ||
    upper === "NULL" ||
    upper === "N/A" ||
    upper === "NONE" ||
    upper === "-"
  ) {
    return "";
  }

  if (OG_LOCATION_ACRONYMS.has(upper) || (preserveTwoLetterCode && /^[A-Z]{2}$/.test(upper))) {
    return upper;
  }

  const formatWord = (word: string, isFirst: boolean): string => {
    const wordUpper = word.toUpperCase();
    if (OG_LOCATION_ACRONYMS.has(wordUpper)) return wordUpper;
    const wordLower = word.toLowerCase();
    if (!isFirst && OG_LOCATION_MINOR_WORDS.has(wordLower)) return wordLower;
    return wordLower.charAt(0).toUpperCase() + wordLower.slice(1);
  };

  return cleaned
    .split(/\s+/)
    .map((token, idx) =>
      token
        .split("-")
        .map((sub, subIdx) => formatWord(sub, idx === 0 && subIdx === 0))
        .join("-"),
    )
    .join(" ");
}

export const formatOgLocation = (locObj: LocationLike | null | undefined): string => {
  if (!locObj) return "Secret Location";

  const city = formatLocationSegment(locObj.city || locObj.location || "");
  const state = formatLocationSegment(locObj.state || locObj.stateProv || locObj.region || "", true);
  const rawCountry = normalizeCountryName(locObj.country || locObj.nation || "");
  const country = formatLocationSegment(rawCountry);

  const cUpper = city.toUpperCase();
  const sUpper = state.toUpperCase();
  const coUpper = country.toUpperCase();

  const parts: string[] = [];
  if (city) parts.push(city);
  if (state && sUpper !== cUpper && sUpper !== coUpper && !cUpper.includes(sUpper)) {
    parts.push(state);
  }
  if (country && coUpper !== cUpper && !cUpper.endsWith(coUpper)) {
    parts.push(country);
  }

  return parts.length > 0 ? parts.join(", ") : "Secret Location";
};

export const cleanNumeric = (v: string | number | null | undefined) => {
  if (typeof v === "number") return isNaN(v) ? null : v;
  if (v === undefined || v === null || v === "") return null;
  const str = String(v);
  if (
    str.includes("#") ||
    str.includes("⏳") ||
    str.includes("❌") ||
    /\b(?:PENDING|REJECTED)\b/i.test(str)
  ) {
    return null;
  }

  const timeVal = str.replace(/[^\d:.-]/g, "").trim();
  if (timeVal.includes(":")) {
    const parts = timeVal.split(":");
    let totalSeconds = 0;
    if (parts.length === 2) {
      totalSeconds = parseInt(parts[0] || "0", 10) * 60 + parseFloat(parts[1] || "0");
    } else if (parts.length === 3) {
      totalSeconds = parseInt(parts[0] || "0", 10) * 3600 + parseInt(parts[1] || "0", 10) * 60 + parseFloat(parts[2] || "0");
    }
    if (!isNaN(totalSeconds)) return totalSeconds;
  }

  const clean = str
    .replace(/,/g, "")
    .replace(/[^\d.-]/g, "")
    .trim();
  if (!clean) return null;
  const num = parseFloat(clean);
  return isNaN(num) ? null : num;
};

const parseLine = (line: string = "") => {
  const result: string[] = [];
  let inQuotes = false;
  let start = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') {
      inQuotes = !inQuotes;
    } else if (line[i] === "," && !inQuotes) {
      let val = line.substring(start, i).trim();
      if (
        val.length > 1 &&
        val.charCodeAt(0) === 34 &&
        val.charCodeAt(val.length - 1) === 34
      ) {
        val = val.substring(1, val.length - 1).trim();
      }
      result.push(val);
      start = i + 1;
    }
  }
  let val = line.substring(start).trim();
  if (
    val.length > 1 &&
    val.charCodeAt(0) === 34 &&
    val.charCodeAt(val.length - 1) === 34
  ) {
    val = val.substring(1, val.length - 1).trim();
  }
  result.push(val);
  return result;
};

/**
 * Detects exact integer South Atlantic Ocean coordinate pairs (`lat in -12..-1`, `lng in -31..-1`)
 * produced when an ISO-8601 date string (`YYYY-MM-DD`, e.g. `2026-12-22` -> `-12, -22`) was
 * mis-parsed as an ISO 6709 coordinate. Every integer degree pair in this box lies in open ocean.
 */
export const isIsoDateArtifactOceanCoords = (
  lat: number,
  lng: number,
): boolean =>
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  Math.abs(lat - Math.round(lat)) < 1e-6 &&
  Math.abs(lng - Math.round(lng)) < 1e-6 &&
  Math.round(lat) >= -12 &&
  Math.round(lat) <= -1 &&
  Math.round(lng) >= -31 &&
  Math.round(lng) <= -1;

export const parseCoords = (raw: string | null | undefined): [number, number] | null => {
  if (!raw) return null;
  const match = String(raw).match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
  if (!match) return null;
  const lat = parseFloat(match[1]);
  const lng = parseFloat(match[2]);
  if (isNaN(lat) || isNaN(lng)) return null;
  if (Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (isIsoDateArtifactOceanCoords(lat, lng)) return null;
  return [lat, lng];
};

export const csvToObjects = <K extends string>(
  csv: string,
  mapping: Record<K, string[]>,
  headerRowIndex: number = 0,
): (Record<K, string | undefined> & { __raw: string[]; __headers: string[] })[] => {
  if (!csv) return [];
  const lines = csv
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((l) => l.trim());
  if (lines.length <= headerRowIndex) return [];

  let resolvedHeaderIdx = headerRowIndex;
  if (resolvedHeaderIdx === 0) {
    while (
      resolvedHeaderIdx < lines.length &&
      parseLine(lines[resolvedHeaderIdx]).every((cell) => !cell.trim())
    ) {
      resolvedHeaderIdx++;
    }
    if (resolvedHeaderIdx >= lines.length) return [];
  }

  const headers = parseLine(lines[resolvedHeaderIdx]);
  const normalizedHeaders = headers.map((h) => h.toLowerCase().trim());
  const colMap = {} as Record<K, number>;

  (Object.entries(mapping) as [K, string[]][]).forEach(([field, searchTerms]) => {
    let foundIdx = -1;
    // Pass 1: exact header match in searchTerms priority order
    for (const term of searchTerms) {
      const target = term.toLowerCase().trim();
      const idx = normalizedHeaders.findIndex((h) => h === target);
      if (idx !== -1) {
        foundIdx = idx;
        break;
      }
    }
    // Pass 2: substring fallback in searchTerms priority order
    if (foundIdx === -1) {
      for (const term of searchTerms) {
        const target = term.toLowerCase().trim();
        const idx = normalizedHeaders.findIndex((h) => h.includes(target));
        if (idx !== -1) {
          foundIdx = idx;
          break;
        }
      }
    }
    colMap[field] = foundIdx;
  });

  const keys = Object.keys(mapping) as K[];
  return lines.slice(resolvedHeaderIdx + 1).map((line) => {
    const vals = parseLine(line);
    const obj: Record<string, unknown> = { __raw: vals, __headers: headers };
    keys.forEach((field) => {
      const idx = colMap[field];
      obj[field] = idx !== -1 ? vals[idx] : undefined;
    });
    return obj as Record<K, string | undefined> & { __raw: string[]; __headers: string[] };
  });
};

export const formatFlagsWithSpace = (f: string) => {
  if (!f) return "";
  const flagRegex = /[\uD83C][\uDDE6-\uDDFF][\uD83C][\uDDE6-\uDDFF]/g;
  const matches = String(f).match(flagRegex);
  if (matches && matches.length > 1) {
    return matches.join(" ");
  }
  return f;
};

export interface FlaggedObject {
  flag?: string | null;
  region?: string | null;
  country?: string | null;
  countryName?: string | null;
  townFlag?: string | null;
  gymFlag?: string | null;
}

export const getCombinedFlags = (...objects: (string | FlaggedObject | null | undefined)[]): string => {
  const flags = new Set<string>();
  const flagRegex = /[\uD83C][\uDDE6-\uDDFF][\uD83C][\uDDE6-\uDDFF]/g;

  // Process explicit strings or explicit flag/region fields first
  for (const obj of objects) {
    if (!obj) continue;
    
    if (typeof obj === "string") {
      const matches = obj.match(flagRegex);
      if (matches) matches.forEach((m) => flags.add(m));
      continue;
    }

    const explicitFlagField = obj.flag || obj.region;
    if (explicitFlagField) {
      const matches = String(explicitFlagField).match(flagRegex);
      if (matches && matches.length > 0) {
        matches.forEach((m) => flags.add(m));
      }
    }
  }

  // If we found any explicit flags, return them immediately.
  if (flags.size > 0) {
    return Array.from(flags).join(" ");
  }

  // Fallback: only if NO explicit flags were found across all objects
  for (const obj of objects) {
    if (!obj || typeof obj === "string") continue;

    const possibleFlagFields = [
      obj.country,
      obj.countryName,
      obj.townFlag,
      obj.gymFlag,
    ];

    for (const val of possibleFlagFields) {
      if (!val) continue;

      let resolvedFlag = String(val);
      if (!flagRegex.test(resolvedFlag) && resolvedFlag.trim() !== "") {
        resolvedFlag = fixCountryEntity(resolvedFlag, "").flag;
      }

      const matches = resolvedFlag.match(flagRegex);
      if (matches) {
        matches.forEach((m) => flags.add(m));
      }
    }
  }

  return Array.from(flags).join(" ");
};

export const getFireCountForRun = (time: number, gender: string) => {
  if (time === null || time === undefined) return 0;
  if (gender === "M") {
    if (time < 7) return 3;
    if (time < 8) return 2;
    if (time < 9) return 1;
  } else {
    if (time < 9) return 3;
    if (time < 10) return 2;
    if (time < 11) return 1;
  }
  return 0;
};

export const getContinentData = (country: string) => {
  const continents: Record<string, string[]> = {
    eu: [
      "ALBANIA",
      "ANDORRA",
      "ARMENIA",
      "AUSTRIA",
      "AZERBAIJAN",
      "BELARUS",
      "BELGIUM",
      "BOSNIA AND HERZEGOVINA",
      "BULGARIA",
      "CROATIA",
      "CYPRIA",
      "CZECHIA",
      "CZECH REPUBLIC",
      "DENMARK",
      "ESTONIA",
      "FINLAND",
      "FRANCE",
      "GEORGIA",
      "GERMANY",
      "GREECE",
      "HUNGARY",
      "ICELAND",
      "IRELAND",
      "ITALY",
      "KAZAKHSTAN",
      "KOSOVO",
      "LATVIA",
      "LIECHTENSTEIN",
      "LITHUANIA",
      "LUXEMBOURG",
      "MALTA",
      "MOLDOVA",
      "MONACO",
      "MONTENEGRO",
      "NETHERLANDS",
      "NORTH MACEDONIA",
      "NORWAY",
      "POLAND",
      "PORTUGAL",
      "ROMANIA",
      "RUSSIA",
      "SAN MARINO",
      "SERBIA",
      "SLOVAKIA",
      "SLOVENIA",
      "SPAIN",
      "SWEDEN",
      "SWITZERLAND",
      "TURKEY",
      "UKRAINE",
      "UK",
      "UNITED KINGDOM",
    ],
    na: [
      "ANTIGUA AND BARBUDA",
      "BAHAMAS",
      "BARBADOS",
      "BELIZE",
      "CANADA",
      "COSTA RICA",
      "CUBA",
      "DOMINICA",
      "DOMINICAN REPUBLIC",
      "EL SALVADOR",
      "GRENADA",
      "GUATEMALA",
      "HAITI",
      "HONDURAS",
      "JAMAICA",
      "MEXICO",
      "NICARAGUA",
      "PANAMA",
      "SAINT KITTS AND NEVIS",
      "SAINT LUCIA",
      "SAINT VINCENT AND THE GRENADINES",
      "TRINIDAD AND TOBAGO",
      "USA",
      "UNITED STATES",
      "PUERTO RICO",
    ],
    sa: [
      "ARGENTINA",
      "BOLIVIA",
      "BRAZIL",
      "CHILE",
      "COLOMBIA",
      "ECUADOR",
      "GUYANA",
      "PARAGUAY",
      "PERU",
      "SURINAME",
      "URUGUAY",
      "VENEZUELA",
    ],
    as: [
      "AFGHANISTAN",
      "BAHRAIN",
      "BANGLADESH",
      "BHUTAN",
      "BRUNEI",
      "CAMBODIA",
      "CHINA",
      "HONG KONG",
      "INDIA",
      "INDONESIA",
      "IRAN",
      "IRAQ",
      "ISRAEL",
      "JAPAN",
      "JORDAN",
      "KOREA",
      "SOUTH KOREA",
      "KUWAIT",
      "KYRGYZSTAN",
      "LAOS",
      "LEBANON",
      "MACAU",
      "MALAYSIA",
      "MALDIVES",
      "MONGOLIA",
      "MYANMAR",
      "NEPAL",
      "OMAN",
      "PAKISTAN",
      "PALESTINE",
      "PHILIPPINES",
      "QATAR",
      "SAUDI ARABIA",
      "SINGAPORE",
      "SRI LANKA",
      "SYRIA",
      "TAIWAN",
      "TAJIKISTAN",
      "THAILAND",
      "TIMOR-LESTE",
      "TURKMENISTAN",
      "UNITED ARAB EMIRATES",
      "UZBEKISTAN",
      "VIETNAM",
      "YEMEN",
    ],
    af: [
      "ALGERIA",
      "ANGOLA",
      "BENIN",
      "BOTSWANA",
      "BURKINA FASO",
      "BURUNDI",
      "CABO VERDE",
      "CAMEROON",
      "CENTRAL AFRICAN REPUBLIC",
      "CHAD",
      "COMOROS",
      "CONGO",
      "DJIBOUTI",
      "EGYPT",
      "EQUATORIAL GUINEA",
      "ERITREA",
      "ESWATINI",
      "ETHIOPIA",
      "GABON",
      "GAMBIA",
      "GHANA",
      "IVORY COAST",
      "KENYA",
      "LESOTHO",
      "LIBERIA",
      "LIBYA",
      "MADAGASCAR",
      "MALAWI",
      "MALI",
      "MAURITANIA",
      "MAURITIUS",
      "MOROCCO",
      "MOZAMBIQUE",
      "NAMIBIA",
      "NIGER",
      "NIGERIA",
      "RWANDA",
      "SAO TOME AND PRINCIPE",
      "SENEGAL",
      "SEYCHELLES",
      "SIERRA LEONE",
      "SOMALIA",
      "SOUTH AFRICA",
      "SOUTH SUDAN",
      "SUDAN",
      "TANZANIA",
      "TOGO",
      "TUNISIA",
      "UGANDA",
      "ZAMBIA",
      "ZIMBABWE",
    ],
    oc: [
      "AUSTRALIA",
      "FIJI",
      "KIRIBATI",
      "MARSHALL ISLANDS",
      "MICRONESIA",
      "NAURU",
      "NEW ZEALAND",
      "PALAU",
      "PAPUA NEW GUINEA",
      "SAMOA",
      "SOLOMON ISLANDS",
      "TONGA",
      "TUVALU",
      "VANUATU",
    ],
  };
  const c = normalizeCountryName(country);
  const regionMap: Record<string, { name: string; flag: string }> = {
    eu: { name: "EUROPE", flag: "🌍" },
    na: { name: "NORTH AMERICA", flag: "🌎" },
    sa: { name: "SOUTH AMERICA", flag: "🌎" },
    as: { name: "ASIA", flag: "🌏" },
    oc: { name: "AUSTRALIA / OCEANIA", flag: "🌏" },
    af: { name: "AFRICA", flag: "🌍" },
  };
  for (const [regionCode, countriesArr] of Object.entries(continents)) {
    if (countriesArr.includes(c)) return regionMap[regionCode];
  }
  return { name: "OTHER", flag: "🌐" };
};

export const isPlaceholderPlayer = (name: string) => {
  if (!name) return false;
  const n = String(name).toUpperCase();
  return (
    n.includes("INTERIM") ||
    n.includes("TOP TIME") ||
    n.includes("PLACEHOLDER") ||
    n.includes("UNKNOWN") ||
    n.includes("UNCLAIMED")
  );
};

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

export const trackEvent = (eventName: string, params = {}) => {
  if (typeof window !== "undefined" && window.gtag) {
    window.gtag("event", eventName, params);
  } else if (import.meta.env.DEV) {
    console.log(`[GA4 Event] ${eventName}`, params);
  }
};

export const trackPageview = (path: string) => {
  if (typeof window !== "undefined" && window.gtag) {
    const cleanPath = String(path || "").replace(/^#?\/+/, "").replace(/\/+$/, "");
    window.gtag("event", "page_view", {
      page_path: cleanPath ? `/${cleanPath}` : "/",
      page_title: cleanPath ? `ASR - ${cleanPath.toUpperCase()}` : "ASR - HOME",
    });
  }
};

export const robustSort = (a: Record<string, unknown>, b: Record<string, unknown>, key: string, dir: number) => {
  const aVal = a[key];
  const bVal = b[key];

  if (typeof aVal === "number" && typeof bVal === "number") {
    return (aVal - bVal) * dir;
  }

  if (
    aVal !== null &&
    aVal !== undefined &&
    bVal !== null &&
    bVal !== undefined
  ) {
    const aFloat = Number(aVal);
    const bFloat = Number(bVal);
    if (!isNaN(aFloat) && !isNaN(bFloat)) {
      return (aFloat - bFloat) * dir;
    }
  }

  const aStr = String(aVal || "").toLowerCase();
  const bStr = String(bVal || "").toLowerCase();
  return (aStr === bStr ? 0 : aStr < bStr ? -1 : 1) * dir; // Much faster than localeCompare
};

export const INAUGURAL_SEASON_YEAR = 2026;

export const resolveActiveSeasonYear = (
  now: Date | number = Date.now(),
): number => {
  const dt = typeof now === "number" ? new Date(now) : now;
  if (!(dt instanceof Date) || isNaN(dt.getTime())) return INAUGURAL_SEASON_YEAR;
  try {
    const yearStr = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Denver",
      year: "numeric",
    }).format(dt);
    const parsed = parseInt(yearStr, 10);
    if (Number.isFinite(parsed) && parsed >= INAUGURAL_SEASON_YEAR) {
      return parsed;
    }
  } catch {
    // Fallback to UTC year if Intl timeZone is unavailable
  }
  return Math.max(INAUGURAL_SEASON_YEAR, dt.getUTCFullYear());
};

export const ACTIVE_SEASON_YEAR = resolveActiveSeasonYear();
export const ACTIVE_SEASON_LABEL = String(ACTIVE_SEASON_YEAR);

export const normalizeDivisionParam = (
  raw: string | null | undefined,
  activeYear: number = ACTIVE_SEASON_YEAR,
): "all-time" | "2026" => {
  const cleaned = String(raw || "").trim().toLowerCase();
  if (!cleaned || cleaned === "all-time" || cleaned === "alltime") {
    return "all-time";
  }
  if (
    cleaned === "2026" ||
    cleaned === "season" ||
    cleaned === String(activeYear)
  ) {
    return "2026";
  }
  return "all-time";
};

export const TEAM_SQUAD_SCORING_LIMIT = 5;
export const TEAM_QUALIFICATION_PLAYERS_REQUIRED = 3;
export const UNRANKED_TEAM_DIVIDER_LABEL =
  "FIELD 3+ ACTIVE PLAYERS TO GET RANKED";

export const isQualifiedTeam = (
  t:
    | number
    | {
        playersCount?: number;
        players?: unknown[];
        name?: string;
        isDivider?: boolean;
      }
    | null
    | undefined,
): boolean => {
  if (typeof t === "number") {
    return Number.isFinite(t) && t >= TEAM_QUALIFICATION_PLAYERS_REQUIRED;
  }
  if (!t || t.isDivider) return false;
  const count =
    typeof t.playersCount === "number"
      ? t.playersCount
      : Array.isArray(t.players)
        ? t.players.length
        : 0;
  return count >= TEAM_QUALIFICATION_PLAYERS_REQUIRED;
};

export const isQualifiedAthlete = (
  p: { runs?: number; courses?: number; allTimeFireCount?: number; gender?: string; name?: string },
  mode?: string | boolean,
  genderOverride?: string,
) => {
  if (!p || isPlaceholderPlayer(p.name || "")) return false;
  const courses = p.courses || 0;
  if (mode === "open" || mode === false) {
    return courses >= 3;
  }
  const gender = (genderOverride || p.gender || "").toUpperCase();
  if (mode === "2026") {
    return courses >= (gender === "F" ? 3 : 5);
  }
  return courses >= (gender === "F" ? 4 : 8);
};

export const splitNameList = (
  val?: string | ReadonlyArray<string | null | undefined> | null,
): string[] => {
  if (!val) return [];
  const parts = Array.isArray(val) ? val : [val];
  return parts
    .flatMap((item) =>
      String(item || "").split(/[,\n&/;+|]+|\s+\band\b\s+/i),
    )
    .map((n) => n.replace(/\s+/g, " ").trim())
    .filter(Boolean);
};

export const splitPersonList = splitNameList;

export const getNormalizedNameList = (
  listStr?: string | ReadonlyArray<string | null | undefined> | null,
) => {
  return splitNameList(listStr)
    .map((n) => normalizeName(n))
    .filter(Boolean);
};

export interface RegionMatchable {
  flag?: string;
  townFlag?: string;
  gymFlag?: string;
  country?: string;
  countryName?: string;
  location?: string;
  region?: string;
  state?: string;
  stateProv?: string;
  city?: string;
  teamLocation?: string;
  homeGym?: string;
  teams?: Array<{ location?: string }>;
}

const stripRegionEmoji = (val: string) =>
  String(val || "")
    .toUpperCase()
    .replace(/[\uD83C][\uDDE6-\uDDFF]|\p{Extended_Pictographic}/gu, "")
    .trim();

const normalizeLocationTokens = (raw: string): string[] => {
  const tokens = stripRegionEmoji(raw)
    .split(",")
    .map((s) => normalizeForSearch(s).toUpperCase().trim())
    .filter(Boolean);
  if (tokens.length > 0) {
    const last = tokens[tokens.length - 1];
    const normCountry = normalizeForSearch(normalizeCountryName(last))
      .toUpperCase()
      .trim();
    if (normCountry) tokens[tokens.length - 1] = normCountry;
  }
  return tokens;
};

export const matchesRegionTarget = (
  region: { name: string; flag?: string; type?: string; city?: string; country?: string },
  obj: RegionMatchable,
): boolean => {
  const targetTokens = normalizeLocationTokens(region.name);
  const potentialCountry = targetTokens[targetTokens.length - 1] || "";
  const computedFlagInfo = fixCountryEntity(potentialCountry, region.flag || "");
  const finalFlag =
    computedFlagInfo.flag && computedFlagInfo.flag !== "🏳️"
      ? computedFlagInfo.flag
      : getCombinedFlags(region.name);

  // Only allow country/flag-only matching for country-level targets; city/state targets must match tokens.
  const isCountryOnlyTarget =
    region.type === "country" ||
    targetTokens.length === 0 ||
    (targetTokens.length === 1 && fixCountryEntity(targetTokens[0], "").flag !== "🏳️");

  if (isCountryOnlyTarget) {
    const targetCountryKey = normalizeCountryKey(
      region.country || potentialCountry || region.name,
    );
    const representedCountries = resolvePlayerCountries(obj);
    if (representedCountries.length > 0 && targetCountryKey) {
      if (representedCountries.some((c) => c.key === targetCountryKey)) {
        return true;
      }
    }

    const regionFlags = getCombinedFlags(region.flag, finalFlag).split(" ").filter(Boolean);
    if (regionFlags.length > 0 && representedCountries.length === 0) {
      const objFlags = getCombinedFlags(
        obj.flag,
        obj.region,
        obj.country,
        obj.countryName,
      )
        .split(" ")
        .filter(Boolean);

      for (const flag of regionFlags) {
        if (flag !== "🏳️" && objFlags.includes(flag)) {
          return true;
        }
      }
    }
  }

  const locStr = formatLocation(obj);
  if (!locStr || locStr === CONFIG.FALLBACKS.UNKNOWN_LOCATION) return false;

  const isTokenMatch = (objTokens: string[]): boolean => {
    if (!objTokens || objTokens.length === 0 || targetTokens.length === 0) return false;
    if (objTokens.length >= targetTokens.length) {
      return targetTokens.every((t) => objTokens.includes(t));
    }
    return objTokens[0] === targetTokens[0] && objTokens.every((t) => targetTokens.includes(t));
  };

  const objTokens = normalizeLocationTokens(locStr);
  if (isTokenMatch(objTokens)) {
    return true;
  }

  const secondaryLocations = [
    obj.location,
    obj.teamLocation,
    obj.homeGym,
  ].filter(Boolean) as string[];

  if (Array.isArray(obj.teams)) {
    obj.teams.forEach((t) => {
      if (t?.location) secondaryLocations.push(String(t.location));
    });
  }

  for (const rv of secondaryLocations) {
    const rvTokens = normalizeLocationTokens(rv);
    if (isTokenMatch(rvTokens)) {
      return true;
    }
  }

  return false;
};

export const parseCalendarDate = (
  raw: string | number | Date | null | undefined,
): Date | null => {
  if (raw === null || raw === undefined || raw === "") return null;
  if (raw instanceof Date) {
    return isNaN(raw.getTime()) ? null : raw;
  }
  if (typeof raw === "number") {
    const d = new Date(raw);
    return isNaN(d.getTime()) ? null : d;
  }
  const s = String(raw).trim();
  if (!s) return null;

  const buildValidatedLocalDate = (
    year: number,
    month: number,
    day: number,
  ): Date | null => {
    if (
      !Number.isInteger(year) ||
      !Number.isInteger(month) ||
      !Number.isInteger(day) ||
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > 31
    ) {
      return null;
    }
    const d = new Date(year, month - 1, day);
    if (
      isNaN(d.getTime()) ||
      d.getFullYear() !== year ||
      d.getMonth() !== month - 1 ||
      d.getDate() !== day
    ) {
      return null;
    }
    return d;
  };

  // YYYY-MM-DD, YYYY/MM/DD, or midnight-UTC ISO YYYY-MM-DDT00:00:00(.000)Z
  const isoDateMatch =
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:T00:00(?::00(?:\.0+)?)?Z)?$/i.exec(s);
  if (isoDateMatch) {
    return buildValidatedLocalDate(
      Number(isoDateMatch[1]),
      Number(isoDateMatch[2]),
      Number(isoDateMatch[3]),
    );
  }

  // US slash calendar dates M/D/YYYY or M/D/YY
  const usSlashMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(s);
  if (usSlashMatch) {
    const rawYear = Number(usSlashMatch[3]);
    const year = usSlashMatch[3].length === 2 ? 2000 + rawYear : rawYear;
    return buildValidatedLocalDate(
      year,
      Number(usSlashMatch[1]),
      Number(usSlashMatch[2]),
    );
  }

  // Reject malformed ISO-like calendar dates (e.g. 2026-02-31T12:00:00Z) if rollover occurs
  const isoPrefixMatch = /^(\d{4})-(\d{2})-(\d{2})T/.exec(s);
  if (isoPrefixMatch) {
    const validDay = buildValidatedLocalDate(
      Number(isoPrefixMatch[1]),
      Number(isoPrefixMatch[2]),
      Number(isoPrefixMatch[3]),
    );
    if (!validDay) return null;
  }

  const parsed = new Date(s);
  return isNaN(parsed.getTime()) ? null : parsed;
};

export const formatYYYYMMDD = (date: Date): string => {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

export const normalizeCalendarDateString = (
  raw: string | number | Date | null | undefined,
): string => {
  if (raw instanceof Date && !isNaN(raw.getTime()) && raw.getTime() <= 0) {
    return "";
  }
  if (typeof raw === "number" && raw <= 0) {
    return "";
  }
  const parsed = parseCalendarDate(raw);
  if (
    !parsed ||
    parsed.getTime() <= 0 ||
    Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()) <= 0
  ) {
    return "";
  }
  return formatYYYYMMDD(parsed);
};

/**
 * Timezone-invariant UTC midnight epoch (ms) for calendar dates.
 * Maps null, invalid, and <= 0 (`1970-01-01`) sentinels to `Infinity`
 * so undated legacy rows never beat real dated runs in chronological tiebreakers.
 */
export const parseCanonicalDayMs = (raw: unknown): number => {
  if (raw === null || raw === undefined || raw === "") return Infinity;
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 ? raw : Infinity;
  }
  const ymd = normalizeCalendarDateString(raw as string | Date);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return Infinity;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const utcMs = Date.UTC(year, month - 1, day);
  return Number.isFinite(utcMs) && utcMs > 0 ? utcMs : Infinity;
};

export {
  UNRATED_COURSE_TIER,
  COURSE_LEVEL_TIERS,
  parseCourseDifficulty,
  getCourseRating,
  getCourseTierConfig,
  parseCourseRatingRangeParam,
  parseCourseRatingRangesList,
  toggleCourseTierParam,
  formatCourseDifficulty,
  type CourseRatingTierId,
  type CourseRatingTierConfig,
} from "./course-tiers.ts";

export {
  parseSafeHttpUrl,
  isSafeHttpUrl,
  extractYouTubeId,
  extractGoogleDriveFileId,
  extractGoogleDriveResourceKey,
  extractInstagramShortcode,
  isInstagramUrl,
  resolveVideoThumbnailUrl,
  parseMediaTimestampSeconds,
  formatMediaTimestamp,
  resolveVideoEmbed,
  buildTimestampedVideoUrl,
  isCrossOriginFramed,
  shouldBypassVideoIframe,
  getCachedDriveVideoAspect,
  recordDriveVideoAspect,
  prefetchDriveVideoAspect,
  type DriveVideoAspect,
  type VideoEmbedProvider,
  type VideoEmbedSpec,
} from "./video-embed.ts";

export {
  INBOUND_UTM_STORAGE_KEY,
  isUtmForwardHost,
  isSisterWebAppUrl,
  captureInboundUtms,
  getStoredInboundUtms,
  forwardStoredUtms,
  buildSisterAppUrl,
} from "./ecosystem-links.ts";

export const getSearchShortcutLabel = (): string => {
  if (typeof navigator === "undefined") return "Ctrl K";
  const platform = `${navigator.platform || ""} ${navigator.userAgent || ""}`.toLowerCase();
  return /mac|iphone|ipad|ipod/.test(platform) ? "⌘K" : "Ctrl K";
};

const copyTextSyncExecCommand = (text: string): boolean => {
  try {
    if (typeof document === "undefined") return false;
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "-9999px";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
};

export const copyTextWithFallback = async (
  text: string,
  options?: { syncFirst?: boolean },
): Promise<boolean> => {
  if (!text) return false;
  if (options?.syncFirst && copyTextSyncExecCommand(text)) {
    return true;
  }
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to textarea copy fallback
  }
  return copyTextSyncExecCommand(text);
};

export type ShareOrCopyOutcome = "shared" | "copied" | "cancelled" | "failed";

export const shareOrCopyUrl = async (params: {
  url: string;
  title?: string;
  text?: string;
  copyText?: string;
  coarsePointerOnly?: boolean;
}): Promise<ShareOrCopyOutcome> => {
  const {
    url,
    title,
    text,
    copyText,
    coarsePointerOnly = true,
  } = params;

  const canUseNativeShare =
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    (!coarsePointerOnly || isCoarsePointerDevice());

  if (canUseNativeShare) {
    try {
      await navigator.share({
        ...(title ? { title } : {}),
        ...(text ? { text } : {}),
        url,
      });
      return "shared";
    } catch (err) {
      if (
        (err instanceof Error && err.name === "AbortError") ||
        (typeof DOMException !== "undefined" &&
          err instanceof DOMException &&
          err.name === "AbortError")
      ) {
        return "cancelled";
      }
      // Fall through to clipboard copy when Web Share fails for non-abort reasons
    }
  }

  const ok = await copyTextWithFallback(copyText || url);
  return ok ? "copied" : "failed";
};

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
}

export const isSlowConnection = (): boolean => {
  if (typeof navigator === "undefined") return false;
  const conn = (
    navigator as Navigator & { connection?: NetworkInformationLike }
  ).connection;
  if (!conn) return false;
  if (conn.saveData) return true;
  return (
    conn.effectiveType === "slow-2g" ||
    conn.effectiveType === "2g" ||
    conn.effectiveType === "3g"
  );
};

export const prefersReducedMotion = (): boolean => {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
};

export const getSafeScrollBehavior = (): ScrollBehavior =>
  prefersReducedMotion() ? "auto" : "smooth";

export const scrollToTopSmooth = (target?: HTMLElement | Window | null): void => {
  if (typeof window === "undefined") return;
  const behavior = getSafeScrollBehavior();
  if (target && target !== window && "scrollTo" in target) {
    target.scrollTo({ top: 0, left: 0, behavior });
    return;
  }
  window.scrollTo({ top: 0, left: 0, behavior });
  if (document.scrollingElement) {
    document.scrollingElement.scrollTo({ top: 0, left: 0, behavior });
  }
};

export const buildApwEntityPath = (
  entityType?: string | null,
  slug?: string | null,
  options?: { name?: string | null; country?: string | null; city?: string | null },
): string | undefined => {
  const cleanSlug = (slug || "").replace(/^\/+|\/+$/g, "");
  if (entityType === "player") {
    return cleanSlug ? `/players/${encodeURIComponent(cleanSlug)}` : undefined;
  }
  if (entityType === "setter") {
    return cleanSlug ? `/setters/${encodeURIComponent(cleanSlug)}` : undefined;
  }
  if (entityType === "course") {
    const query = (options?.name || cleanSlug.replace(/-/g, " ")).trim();
    return query ? `/map?track=speed&q=${encodeURIComponent(query)}` : "/map?track=speed";
  }
  if (entityType === "region" || entityType === "location") {
    const params = new URLSearchParams();
    if (options?.country) params.set("country", options.country);
    if (options?.city) params.set("city", options.city);
    if (!params.toString() && (options?.name || cleanSlug)) {
      params.set("q", (options?.name || cleanSlug.replace(/-/g, " ")).trim());
    }
    const qs = params.toString();
    return qs ? `/map?${qs}` : "/map";
  }
  return undefined;
};

export const buildSkillRunEntityPath = (
  entityType?: string | null,
  slug?: string | null,
  options?: { country?: string | null; city?: string | null },
): string | undefined => {
  const cleanSlug = (slug || "").replace(/^\/+|\/+$/g, "");
  if (entityType === "player") {
    return cleanSlug ? `/players/${encodeURIComponent(cleanSlug)}` : undefined;
  }
  if (entityType === "setter") {
    return cleanSlug ? `/setters/${encodeURIComponent(cleanSlug)}` : undefined;
  }
  if (entityType === "region" || entityType === "location") {
    const params = new URLSearchParams();
    if (options?.country) params.set("country", options.country);
    if (options?.city) params.set("city", options.city);
    const qs = params.toString();
    return qs ? `/challenges?${qs}` : undefined;
  }
  return undefined;
};

export const sanitizeExternalUrl = (
  raw: string | null | undefined,
): string | null => {
  const parsed = parseSafeHttpUrl(raw);
  return parsed ? parsed.href : null;
};

export const normalizeSocialUrl = (
  platform: "youtube" | "instagram",
  raw: string | null | undefined,
): string | null => {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;

  if (/^https?:\/\//i.test(trimmed)) {
    return sanitizeExternalUrl(trimmed);
  }
  if (/^(?:www\.)?(?:instagram\.com|instagr\.am|youtube\.com|youtu\.be)\//i.test(trimmed)) {
    return sanitizeExternalUrl(`https://${trimmed}`);
  }

  const cleaned = trimmed.replace(/^@+/, "").replace(/^\/+/, "").trim();
  if (!cleaned) return null;

  if (platform === "instagram") {
    return `https://instagram.com/${encodeURIComponent(cleaned)}`;
  }
  if (/^(?:channel|c|user)\//i.test(cleaned)) {
    return sanitizeExternalUrl(`https://youtube.com/${cleaned}`);
  }
  return `https://youtube.com/@${encodeURIComponent(cleaned)}`;
};

export interface ExpandableActivityItem {
  date?: string | null;
  firstDate?: string | null;
  runCount?: number | null;
  count?: number | null;
  label?: string | null;
  course?: string | null;
  name?: string | null;
}

export interface ExpandPerfActivityOptions {
  pKey?: string | null;
  courseRunsHistory?: Record<
    string,
    ReadonlyArray<{
      pKey?: string;
      athlete?: string;
      date?: string | null;
    }>
  > | null;
}

/**
 * Expands deduplicated per-course `PlayerPerformance` rows (1 PB row per course)
 * into individual dated `count: 1` activity records so earlier repeat runs on the
 * same course are preserved across `ASRWeeklyActivityChart` and `computeActivityStreaks`.
 * Idempotent when fed already-expanded (`count: 1`, no `runCount > 1`) items.
 */
export const expandPerfActivityItems = (
  items: ReadonlyArray<ExpandableActivityItem>,
  options?: ExpandPerfActivityOptions,
): Array<{ date?: string | null; count: number }> => {
  if (!Array.isArray(items) || items.length === 0) return [];
  const normPlayerKey = options?.pKey ? normalizeName(options.pKey) : "";
  const historyMap = options?.courseRunsHistory || null;
  const expandedCoursesFromHistory = new Set<string>();
  const out: Array<{ date?: string | null; count: number }> = [];

  for (const item of items) {
    if (!item) continue;
    const rawCourse = String(
      item.label || item.course || item.name || "",
    ).trim();
    const courseKey = rawCourse ? rawCourse.toUpperCase() : "";
    const runCount =
      typeof item.runCount === "number" && item.runCount > 1
        ? Math.floor(item.runCount)
        : 0;

    if (normPlayerKey && courseKey && historyMap?.[courseKey]?.length) {
      if (expandedCoursesFromHistory.has(courseKey)) {
        continue;
      }
      const matchingEntries = historyMap[courseKey].filter((entry) => {
        const entryKey = entry.pKey
          ? normalizeName(entry.pKey)
          : entry.athlete
            ? normalizeName(entry.athlete)
            : "";
        return entryKey === normPlayerKey;
      });
      const datedEntries = matchingEntries.filter((entry) =>
        Boolean(String(entry.date || "").trim()),
      );
      if (
        datedEntries.length >= 2 ||
        (runCount > 1 && datedEntries.length >= 1)
      ) {
        expandedCoursesFromHistory.add(courseKey);
        for (const entry of datedEntries) {
          out.push({ date: entry.date ?? null, count: 1 });
        }
        const remainingUndated =
          Math.max(runCount, matchingEntries.length) - datedEntries.length;
        if (remainingUndated > 0 && (item.firstDate || item.date)) {
          out.push({
            date: item.firstDate || item.date || null,
            count: remainingUndated,
          });
        }
        continue;
      }
    }

    if (runCount > 1) {
      const latestDate = String(item.date || "").trim() || null;
      const firstDate = String(item.firstDate || "").trim() || null;
      if (firstDate && latestDate && firstDate !== latestDate) {
        out.push({ date: firstDate, count: 1 });
        out.push({ date: latestDate, count: runCount - 1 });
      } else {
        out.push({ date: latestDate || firstDate, count: runCount });
      }
      continue;
    }

    const explicitWeight =
      typeof item.count === "number" && item.count > 0 ? item.count : 1;
    out.push({ date: item.date ?? item.firstDate ?? null, count: explicitWeight });
  }

  return out;
};

/**
 * Computes rolling 30d/current-year activity and consecutive monthly streaks
 * (with a 1-month grace window for the current in-progress month).
 */
export const computeActivityStreaks = (
  runs: ReadonlyArray<{ date?: string | null; count?: number }>,
  nowDate: Date = new Date(),
): {
  runs30d: number;
  runsYear: number;
  activeMonths: number;
  currentMonthStreak: number;
  bestMonthStreak: number;
} => {
  if (!Array.isArray(runs) || runs.length === 0) {
    return {
      runs30d: 0,
      runsYear: 0,
      activeMonths: 0,
      currentMonthStreak: 0,
      bestMonthStreak: 0,
    };
  }

  const nowMs = nowDate.getTime();
  const cutoff30d = nowMs - 30 * 24 * 60 * 60 * 1000;
  const currentYear = nowDate.getUTCFullYear();
  const currentMonthIdx = currentYear * 12 + nowDate.getUTCMonth();

  let runs30d = 0;
  let runsYear = 0;
  const monthIndices = new Set<number>();

  for (const item of runs) {
    if (!item?.date) continue;
    const weight =
      typeof item.count === "number" && item.count > 0 ? item.count : 1;
    const raw = String(item.date).trim();
    if (!raw) continue;
    const normDay = normalizeCalendarDateString(raw);
    const parsed = normDay
      ? new Date(`${normDay}T12:00:00Z`)
      : new Date(raw.includes("T") ? raw : `${raw}T12:00:00Z`);
    const ts = parsed.getTime();
    if (Number.isNaN(ts)) continue;
    if (ts >= cutoff30d && ts <= nowMs + 24 * 60 * 60 * 1000) {
      runs30d += weight;
    }
    const y = parsed.getUTCFullYear();
    if (y === currentYear) {
      runsYear += weight;
    }
    monthIndices.add(y * 12 + parsed.getUTCMonth());
  }

  const sortedMonths = Array.from(monthIndices).sort((a, b) => a - b);
  let bestMonthStreak = 0;
  let running = 0;
  for (let i = 0; i < sortedMonths.length; i++) {
    if (i === 0 || sortedMonths[i] === sortedMonths[i - 1] + 1) {
      running += 1;
    } else {
      running = 1;
    }
    if (running > bestMonthStreak) bestMonthStreak = running;
  }

  let currentMonthStreak = 0;
  let cursor = monthIndices.has(currentMonthIdx)
    ? currentMonthIdx
    : monthIndices.has(currentMonthIdx - 1)
      ? currentMonthIdx - 1
      : -1;
  while (cursor >= 0 && monthIndices.has(cursor)) {
    currentMonthStreak += 1;
    cursor -= 1;
  }

  return {
    runs30d,
    runsYear,
    activeMonths: monthIndices.size,
    currentMonthStreak,
    bestMonthStreak,
  };
};

export const buildAuditPostTemplate = (opts: {
  athleteName?: string;
  courseName?: string;
  location?: string;
  runTimeSec?: number;
  division?: "M" | "F";
  videoUrl?: string;
  filename?: string;
  fps?: number;
  checkpointCount?: number;
}): string => {
  const lines: string[] = [
    `Player: ${opts.athleteName?.trim() || "[Your Name]"}`,
    `Course: ${opts.courseName?.trim() || "[Course Name]"}`,
  ];
  if (opts.division === "M" || opts.division === "F") {
    lines.push(`Division: ${opts.division === "F" ? "Women's" : "Men's"}`);
  }
  if (opts.location?.trim()) {
    lines.push(`Location: ${opts.location.trim()}`);
  }
  lines.push(
    `Time: ${typeof opts.runTimeSec === "number" && Number.isFinite(opts.runTimeSec) ? opts.runTimeSec.toFixed(2) : "[0.00]"}`,
  );
  if (opts.filename?.trim()) {
    const metaParts = [
      `Clip: ${opts.filename.trim()}`,
      typeof opts.fps === "number" && opts.fps > 0 ? `${opts.fps}fps` : null,
      typeof opts.checkpointCount === "number" && opts.checkpointCount > 0
        ? `${opts.checkpointCount} CPs marked`
        : null,
    ].filter(Boolean);
    lines.push(metaParts.join(" | "));
  }
  lines.push(
    `Video Link: ${opts.videoUrl?.trim() || "[Paste Google Drive / Raw Video URL]"}`,
  );
  return lines.join("\n");
};

export const buildCourseSetAuditTemplate = (opts: {
  setterName?: string;
  courseName?: string;
  location?: string;
  coordinates?: string;
  lengthMeters?: string;
  elevationMeters?: string;
  checkpoints?: string;
  surfaceNotes?: string;
}): string => {
  const lines: string[] = [
    `Lead Setter: ${opts.setterName?.trim() || "[Your Name]"}`,
    `Course: ${opts.courseName?.trim() || "[New Course Name]"}`,
    `Location: ${opts.location?.trim() || "[City, Country]"}`,
    `GPS: ${opts.coordinates?.trim() || "[Lat, Lng]"}`,
  ];
  const dnaParts = [
    opts.lengthMeters?.trim() ? `${opts.lengthMeters.trim()}m` : "[Length m]",
    opts.elevationMeters?.trim()
      ? `Δ ${opts.elevationMeters.trim()}m`
      : "[Elevation +/- m]",
    opts.checkpoints?.trim() ? `${opts.checkpoints.trim()} CPs` : "[CP Count]",
  ];
  lines.push(`Course DNA: ${dnaParts.join(" | ")}`);
  if (opts.surfaceNotes?.trim()) {
    lines.push(`Surface / Rules: ${opts.surfaceNotes.trim()}`);
  }
  lines.push("Walkthrough Video: [Paste Google Drive / Raw Video URL]");
  return lines.join("\n");
};

export const pruneOrphanedDividers = <T extends { isDivider?: boolean }>(
  items: ReadonlyArray<T>,
): T[] => {
  const result: T[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item?.isDivider) {
      result.push(item);
      continue;
    }
    const next = items[i + 1];
    if (next && !next.isDivider) {
      result.push(item);
    }
  }
  return result;
};

export const createTimeoutSignal = (ms: number): AbortSignal => {
  if (
    typeof AbortSignal !== "undefined" &&
    typeof AbortSignal.timeout === "function"
  ) {
    return AbortSignal.timeout(ms);
  }
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error(`Request timed out after ${ms}ms`)),
    ms,
  );
  if (
    typeof (timer as unknown as { unref?: () => void })?.unref === "function"
  ) {
    (timer as unknown as { unref: () => void }).unref();
  }
  return controller.signal;
};

export const isCoarsePointerDevice = (): boolean => {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  return window.matchMedia("(pointer: coarse)").matches;
};

export function safeDecodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}
