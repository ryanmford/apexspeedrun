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
    SCALING_SKOOL: "https://apexmovement.co/coach",
    DENVER: "https://apexdenver.com",
    SHOP: "https://shop.apexmovement.com/",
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

export const parseCoords = (raw: string | null | undefined): [number, number] | null => {
  if (!raw) return null;
  const match = String(raw).match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
  if (!match) return null;
  const lat = parseFloat(match[1]);
  const lng = parseFloat(match[2]);
  if (isNaN(lat) || isNaN(lng)) return null;
  if (lat === 0 && lng === 0) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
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

export const toTitleCase = (str: string): string => {
  if (!str) return "";
  return str.split(" ").map(word => 
    word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
  ).join(" ");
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

export const formatDivisionLabel = (
  mode: string | boolean | null | undefined,
  activeYear: number = ACTIVE_SEASON_YEAR,
): string => {
  if (mode === "2026" || mode === String(activeYear) || mode === "season") {
    return String(activeYear);
  }
  return "All-Time";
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

export const splitNameList = (val?: string | string[]): string[] => {
  if (!val) return [];
  const parts = Array.isArray(val) ? val : [val];
  return parts
    .flatMap((item) => String(item || "").split(/[,&/]| and /i))
    .map((n) => n.trim())
    .filter(Boolean);
};

export const getNormalizedNameList = (listStr?: string | string[]) => {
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
  if (!parsed || parsed.getTime() <= 0) return "";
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

export type CourseRatingTierId = "1-19" | "20-39" | "40-59" | "60-79" | "80-100";

export interface CourseRatingTierConfig {
  id: CourseRatingTierId;
  label: string;
  tierName: string;
  min: number;
  max: number;
  dotCls: string;
  textDarkCls: string;
  textLightCls: string;
  badgeDarkCls: string;
  badgeLightCls: string;
  activePillDarkCls: string;
  activePillLightCls: string;
  pinHex: string;
}

export const UNRATED_COURSE_TIER: CourseRatingTierConfig = {
  id: "1-19",
  label: "UNRATED",
  tierName: "UNRATED",
  min: 0,
  max: 100,
  dotCls: "bg-zinc-400",
  textDarkCls: "text-white",
  textLightCls: "text-zinc-900",
  badgeDarkCls: "bg-zinc-800 text-zinc-200 border-zinc-700",
  badgeLightCls: "bg-zinc-100 text-zinc-800 border-zinc-300",
  activePillDarkCls: "bg-white text-black border-white shadow-[0_0_12px_rgba(255,255,255,0.25)]",
  activePillLightCls: "bg-zinc-900 text-white border-zinc-900 shadow-[0_2px_8px_rgba(0,0,0,0.2)]",
  pinHex: "#a1a1aa",
};

export const COURSE_LEVEL_TIERS: CourseRatingTierConfig[] = [
  {
    id: "1-19",
    label: "1–19",
    tierName: "ENTRY",
    min: 1,
    max: 19,
    dotCls: "bg-emerald-400",
    textDarkCls: "text-emerald-400",
    textLightCls: "text-emerald-600",
    badgeDarkCls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/35",
    badgeLightCls: "bg-emerald-500/10 text-emerald-700 border-emerald-500/30",
    activePillDarkCls: "bg-emerald-500/20 text-emerald-300 border-emerald-400/70 shadow-[0_0_12px_rgba(16,185,129,0.25)]",
    activePillLightCls: "bg-emerald-600 text-white border-emerald-600 shadow-[0_2px_8px_rgba(16,185,129,0.3)]",
    pinHex: "#10b981",
  },
  {
    id: "20-39",
    label: "20–39",
    tierName: "CORE",
    min: 20,
    max: 39,
    dotCls: "bg-sky-400",
    textDarkCls: "text-sky-400",
    textLightCls: "text-sky-600",
    badgeDarkCls: "bg-sky-500/15 text-sky-300 border-sky-500/35",
    badgeLightCls: "bg-sky-500/10 text-sky-700 border-sky-500/30",
    activePillDarkCls: "bg-sky-500/20 text-sky-300 border-sky-400/70 shadow-[0_0_12px_rgba(14,165,233,0.25)]",
    activePillLightCls: "bg-sky-600 text-white border-sky-600 shadow-[0_2px_8px_rgba(14,165,233,0.3)]",
    pinHex: "#0ea5e9",
  },
  {
    id: "40-59",
    label: "40–59",
    tierName: "SOLID",
    min: 40,
    max: 59,
    dotCls: "bg-amber-400",
    textDarkCls: "text-amber-400",
    textLightCls: "text-amber-600",
    badgeDarkCls: "bg-amber-500/15 text-amber-300 border-amber-500/35",
    badgeLightCls: "bg-amber-500/10 text-amber-700 border-amber-500/30",
    activePillDarkCls: "bg-amber-500/20 text-amber-300 border-amber-400/70 shadow-[0_0_12px_rgba(245,158,11,0.25)]",
    activePillLightCls: "bg-amber-600 text-white border-amber-600 shadow-[0_2px_8px_rgba(245,158,11,0.3)]",
    pinHex: "#f59e0b",
  },
  {
    id: "60-79",
    label: "60–79",
    tierName: "HARD",
    min: 60,
    max: 79,
    dotCls: "bg-rose-400",
    textDarkCls: "text-rose-400",
    textLightCls: "text-rose-600",
    badgeDarkCls: "bg-rose-500/15 text-rose-300 border-rose-500/35",
    badgeLightCls: "bg-rose-500/10 text-rose-700 border-rose-500/30",
    activePillDarkCls: "bg-rose-500/20 text-rose-300 border-rose-400/70 shadow-[0_0_12px_rgba(244,63,94,0.25)]",
    activePillLightCls: "bg-rose-600 text-white border-rose-600 shadow-[0_2px_8px_rgba(244,63,94,0.3)]",
    pinHex: "#f43f5e",
  },
  {
    id: "80-100",
    label: "80–100",
    tierName: "APEX",
    min: 80,
    max: 100,
    dotCls: "bg-purple-500",
    textDarkCls: "text-purple-400",
    textLightCls: "text-purple-600",
    badgeDarkCls: "bg-purple-500/15 text-purple-300 border-purple-500/35",
    badgeLightCls: "bg-purple-500/10 text-purple-700 border-purple-500/30",
    activePillDarkCls: "bg-purple-500/20 text-purple-300 border-purple-400/70 shadow-[0_0_12px_rgba(168,85,247,0.25)]",
    activePillLightCls: "bg-purple-600 text-white border-purple-600 shadow-[0_2px_8px_rgba(168,85,247,0.3)]",
    pinHex: "#a855f7",
  },
];

export const parseCourseDifficulty = (diff: string): string => {
  if (!diff) return "-";
  const trimmed = String(diff).trim();
  if (!trimmed) return "-";
  const upper = trimmed.toUpperCase();
  if (
    trimmed === "-" ||
    trimmed === "—" ||
    upper === "NONE" ||
    upper === "UNKNOWN" ||
    upper === "N/A"
  ) {
    return "-";
  }

  const d = trimmed.toLowerCase();
  const isMinus =
    d.includes("-") || d.includes("➖") || d.includes("−") || d.includes("minus");
  const isPlus = d.includes("+") || d.includes("➕") || d.includes("plus");

  // Backward-compatible mapping for legacy Green / Blue / Black emoji or label strings
  // distributed evenly across the 1–100 scale.
  if (d.includes("green") || d.includes("🟢")) {
    if (isMinus) return "10";
    if (isPlus) return "35";
    return "25";
  }

  if (d.includes("blue") || d.includes("🔵")) {
    if (isMinus) return "45";
    if (isPlus) return "65";
    return "55";
  }

  if (d.includes("black") || d.includes("⚫")) {
    if (isMinus) return "75";
    if (isPlus) return "96";
    return "88";
  }

  const numericCandidate = trimmed.replace(/^lvl\s*/i, "").trim();
  if (/^[+-]?\d+(\.\d+)?$/.test(numericCandidate)) {
    const parsed = parseFloat(numericCandidate);
    if (!Number.isFinite(parsed) || parsed <= 0) return "-";
    return String(Math.min(100, Math.max(1, Math.round(parsed))));
  }

  return trimmed;
};

export const getCourseRating = (
  courseOrRaw?:
    | { difficulty?: string | number | null; rating?: string | number | null }
    | string
    | number
    | null,
): number => {
  if (courseOrRaw === null || courseOrRaw === undefined) return 0;
  const raw =
    typeof courseOrRaw === "object"
      ? (courseOrRaw.difficulty ?? courseOrRaw.rating ?? "")
      : courseOrRaw;
  const normalized = parseCourseDifficulty(String(raw ?? ""));
  if (!normalized || normalized === "-") return 0;
  const parsed = parseInt(normalized, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return Math.min(100, Math.max(1, parsed));
};

export const getCourseTierConfig = (rating: number): CourseRatingTierConfig => {
  const r = Math.round(rating);
  if (!Number.isFinite(r) || r <= 0) return UNRATED_COURSE_TIER;
  if (r <= 19) return COURSE_LEVEL_TIERS[0];
  if (r <= 39) return COURSE_LEVEL_TIERS[1];
  if (r <= 59) return COURSE_LEVEL_TIERS[2];
  if (r <= 79) return COURSE_LEVEL_TIERS[3];
  return COURSE_LEVEL_TIERS[4];
};

const LEGACY_COURSE_TIER_MAP: Record<string, CourseRatingTierId> = {
  "1-20": "1-19",
  "21-40": "20-39",
  "41-60": "40-59",
  "61-80": "60-79",
  "81-100": "80-100",
  entry: "1-19",
  core: "20-39",
  solid: "40-59",
  hard: "60-79",
  apex: "80-100",
};

export const parseCourseRatingRangeParam = (
  param: string | null | undefined,
): { min: number; max: number } | null => {
  if (!param || param === "all") return null;
  const clean = param.trim().toLowerCase();
  if (clean === "green") return { min: 1, max: 39 };
  if (clean === "blue") return { min: 40, max: 69 };
  if (clean === "black") return { min: 70, max: 100 };
  const mapped = LEGACY_COURSE_TIER_MAP[clean] || clean;
  const rangeMatch = mapped.match(/^(\d{1,3})\s*[-–..]+\s*(\d{1,3})$/);
  if (rangeMatch) {
    const a = parseInt(rangeMatch[1], 10);
    const b = parseInt(rangeMatch[2], 10);
    return { min: Math.min(a, b), max: Math.max(a, b) };
  }
  return null;
};

export const parseCourseRatingRangesList = (
  param: string | null | undefined,
): { min: number; max: number }[] => {
  if (!param || param === "all") return [];
  const parts = param
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const ranges: { min: number; max: number }[] = [];
  for (const p of parts) {
    const r = parseCourseRatingRangeParam(p);
    if (r) ranges.push(r);
  }
  return ranges;
};

export const toggleCourseTierParam = (
  currentParam: string | null | undefined,
  clickedTierId: CourseRatingTierId,
): string => {
  const allTierIds: CourseRatingTierId[] = [
    "1-19",
    "20-39",
    "40-59",
    "60-79",
    "80-100",
  ];
  const expandedTokens: string[] = [];
  for (const raw of (currentParam && currentParam !== "all" ? currentParam : "").split(",")) {
    const token = raw.trim().toLowerCase();
    if (!token) continue;
    if (token === "green") {
      expandedTokens.push("1-19", "20-39");
    } else if (token === "blue") {
      expandedTokens.push("40-59");
    } else if (token === "black") {
      expandedTokens.push("60-79", "80-100");
    } else {
      expandedTokens.push(LEGACY_COURSE_TIER_MAP[token] || token);
    }
  }
  const currentParts = expandedTokens.filter((s): s is CourseRatingTierId =>
    allTierIds.includes(s as CourseRatingTierId),
  );
  const nextSet = new Set<CourseRatingTierId>(currentParts);
  if (nextSet.has(clickedTierId)) {
    nextSet.delete(clickedTierId);
  } else {
    nextSet.add(clickedTierId);
  }
  if (nextSet.size === 0) {
    return "all";
  }
  return allTierIds.filter((id) => nextSet.has(id)).join(",");
};

export const formatCourseDifficulty = (
  raw: string | number | null | undefined,
  opts?: { withEmoji?: boolean; compact?: boolean },
): string | null => {
  const lvl = getCourseRating(raw);
  if (lvl <= 0) return null;
  const tier = getCourseTierConfig(lvl);
  if (opts?.compact) {
    return `LVL ${lvl} ${tier.tierName}`;
  }
  return `LVL ${lvl} · ${tier.tierName}`;
};

export const parseSafeHttpUrl = (raw: string | null | undefined): URL | null => {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

export const isSafeHttpUrl = (raw: string | null | undefined): boolean =>
  parseSafeHttpUrl(raw) !== null;

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "www.youtu.be",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

const YOUTUBE_THUMB_HOSTS = new Set([
  "i.ytimg.com",
  "img.youtube.com",
  "i1.ytimg.com",
  "i2.ytimg.com",
  "i3.ytimg.com",
  "i4.ytimg.com",
]);

const GDRIVE_HOSTS = new Set([
  "drive.google.com",
  "docs.google.com",
]);

const INSTAGRAM_HOSTS = new Set([
  "instagram.com",
  "www.instagram.com",
  "m.instagram.com",
  "instagr.am",
]);

const VIMEO_HOSTS = new Set([
  "vimeo.com",
  "www.vimeo.com",
  "player.vimeo.com",
]);

const TIKTOK_HOSTS = new Set([
  "tiktok.com",
  "www.tiktok.com",
  "m.tiktok.com",
  "vm.tiktok.com",
  "vt.tiktok.com",
]);

const SKOOL_HOSTS = new Set(["skool.com", "www.skool.com"]);
const ICLOUD_HOSTS = new Set(["icloud.com", "www.icloud.com", "share.icloud.com"]);
const LOOM_HOSTS = new Set(["loom.com", "www.loom.com"]);
const STREAMABLE_HOSTS = new Set(["streamable.com", "www.streamable.com"]);

export const extractYouTubeId = (url: string | null | undefined): string | null => {
  const parsed = parseSafeHttpUrl(url);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase();

  if (YOUTUBE_THUMB_HOSTS.has(host)) {
    const thumbMatch = parsed.pathname.match(/^\/vi(?:_webp)?\/([A-Za-z0-9_-]{11})(?:\/|$)/i);
    return thumbMatch && /^[A-Za-z0-9_-]{11}$/.test(thumbMatch[1]) ? thumbMatch[1] : null;
  }

  if (!YOUTUBE_HOSTS.has(host)) return null;

  let candidate: string | null;
  if (host === "youtu.be" || host === "www.youtu.be") {
    candidate = parsed.pathname.split("/").filter(Boolean)[0] || null;
  } else {
    const vParam = parsed.searchParams.get("v");
    if (vParam) {
      candidate = vParam;
    } else {
      const m = parsed.pathname.match(/^\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{11})(?:\/|$)/i);
      candidate = m ? m[1] : null;
    }
  }

  return candidate && /^[A-Za-z0-9_-]{11}$/.test(candidate) ? candidate : null;
};

export const extractGoogleDriveFileId = (url: string | null | undefined): string | null => {
  const parsed = parseSafeHttpUrl(url);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase();
  if (!GDRIVE_HOSTS.has(host)) return null;

  const pathname = parsed.pathname;
  if (/^\/drive\/(?:u\/\d+\/)?folders\//i.test(pathname)) return null;
  if (/^\/embeddedfolderview(?:\/|$)/i.test(pathname)) return null;

  const filePathMatch = pathname.match(/^\/file\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,})(?:\/|$)/i);
  if (filePathMatch?.[1]) return filePathMatch[1];

  if (/^\/(?:open|uc|thumbnail)(?:\/|$)/i.test(pathname)) {
    const idParam = parsed.searchParams.get("id")?.trim();
    if (idParam && /^[A-Za-z0-9_-]{10,}$/.test(idParam)) {
      return idParam;
    }
  }

  return null;
};

export const extractGoogleDriveResourceKey = (
  url: string | null | undefined,
): string | null => {
  const parsed = parseSafeHttpUrl(url);
  if (!parsed) return null;
  if (!GDRIVE_HOSTS.has(parsed.hostname.toLowerCase())) return null;
  const rk = parsed.searchParams.get("resourcekey")?.trim();
  return rk && /^[A-Za-z0-9_-]{4,64}$/.test(rk) ? rk : null;
};

export const extractInstagramShortcode = (url: string | null | undefined): string | null => {
  const parsed = parseSafeHttpUrl(url);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase();
  if (!INSTAGRAM_HOSTS.has(host)) return null;
  if (/^\/share\//i.test(parsed.pathname)) return null;

  const igMatch = parsed.pathname.match(
    /^\/(?:[^/]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)(?:\/|$)/i,
  );
  return igMatch?.[1] || null;
};

export const isInstagramUrl = (url: string | null | undefined): boolean => {
  const parsed = parseSafeHttpUrl(url);
  if (!parsed) return false;
  return INSTAGRAM_HOSTS.has(parsed.hostname.toLowerCase());
};

/**
 * Resolves a static image preview URL for YouTube, public Google Drive files,
 * and Instagram Posts/Reels without requiring a backend proxy.
 * Note: YouTube `mqdefault.jpg` is native 16:9 (no baked 4:3 letterbox bars);
 * Instagram's `/media/` endpoint 404s on `/reel/<code>/media/`, so all
 * shortcodes are intentionally normalized to `/p/<code>/media/`.
 */
export const resolveVideoThumbnailUrl = (
  url: string | null | undefined,
  size: "sm" | "lg" = "lg",
): string | null => {
  const ytId = extractYouTubeId(url);
  if (ytId) {
    return `https://i.ytimg.com/vi/${ytId}/mqdefault.jpg`;
  }

  const gdId = extractGoogleDriveFileId(url);
  if (gdId) {
    const rk = extractGoogleDriveResourceKey(url);
    const rkQuery = rk ? `?resourcekey=${encodeURIComponent(rk)}` : "";
    return `https://lh3.googleusercontent.com/d/${gdId}=${size === "sm" ? "w400" : "w800"}${rkQuery}`;
  }

  const igCode = extractInstagramShortcode(url);
  if (igCode) {
    return `https://www.instagram.com/p/${igCode}/media/?size=${size === "sm" ? "m" : "l"}`;
  }

  return null;
};

export const parseMediaTimestampSeconds = (raw?: string | null): number | null => {
  if (!raw || typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s) return null;

  // Plain seconds or `<secs>s` (e.g. "121", "121s", "73.5")
  const plainMatch = s.match(/^(\d+(?:\.\d+)?)s?$/i);
  if (plainMatch) {
    const val = Math.floor(Number(plainMatch[1]));
    return Number.isFinite(val) && val >= 0 ? val : null;
  }

  // Compound h/m/s notation (e.g. "1h2m3s", "2m1s", "2m", "1h30s")
  if (/[hms]/i.test(s)) {
    const hmsMatch = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i);
    if (hmsMatch && (hmsMatch[1] || hmsMatch[2] || hmsMatch[3])) {
      const hours = Number(hmsMatch[1] || 0);
      const mins = Number(hmsMatch[2] || 0);
      const secs = Number(hmsMatch[3] || 0);
      const total = hours * 3600 + mins * 60 + secs;
      return Number.isFinite(total) && total >= 0 ? total : null;
    }
  }

  // Colon notation (e.g. "2:01", "1:02:03")
  const colonMatch = s.match(/^(\d+):([0-5]?\d)(?::([0-5]?\d))?$/);
  if (colonMatch) {
    const total =
      colonMatch[3] !== undefined
        ? Number(colonMatch[1]) * 3600 + Number(colonMatch[2]) * 60 + Number(colonMatch[3])
        : Number(colonMatch[1]) * 60 + Number(colonMatch[2]);
    return Number.isFinite(total) && total >= 0 ? total : null;
  }

  return null;
};

export const formatMediaTimestamp = (totalSeconds: number): string => {
  const secs = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
};

const extractHashParam = (hash: string, key: string): string | null => {
  if (!hash) return null;
  const cleaned = hash.replace(/^#/, "");
  if (!cleaned) return null;
  const target = key.toLowerCase();
  for (const part of cleaned.split("&")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const k = part.slice(0, eqIdx).trim().toLowerCase();
    if (k === target) {
      try {
        return decodeURIComponent(part.slice(eqIdx + 1));
      } catch {
        return part.slice(eqIdx + 1);
      }
    }
  }
  return null;
};

export type VideoEmbedProvider =
  | "youtube"
  | "instagram"
  | "gdrive-file"
  | "gdrive-folder"
  | "vimeo"
  | "tiktok"
  | "direct"
  | "skool"
  | "icloud"
  | "gdocs"
  | "loom"
  | "streamable";

export interface VideoEmbedSpec {
  kind: "iframe" | "video" | "external";
  src: string;
  provider: VideoEmbedProvider;
  layout: "landscape" | "portrait" | "card";
  startSeconds?: number;
  endSeconds?: number;
  carouselSlide?: number;
}

export const resolveVideoEmbed = (url: string | null | undefined): VideoEmbedSpec | null => {
  const parsed = parseSafeHttpUrl(url);
  if (!parsed) return null;

  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname;

  // 1. YouTube (watch, youtu.be, shorts, embed, live)
  const ytId = extractYouTubeId(parsed.href);
  if (ytId) {
    const isShort = YOUTUBE_HOSTS.has(host) && /^\/shorts\//i.test(pathname);
    const startRaw =
      parsed.searchParams.get("start") ??
      parsed.searchParams.get("t") ??
      extractHashParam(parsed.hash, "t") ??
      extractHashParam(parsed.hash, "start");
    const endRaw =
      parsed.searchParams.get("end") ??
      extractHashParam(parsed.hash, "end");
    const startSeconds = parseMediaTimestampSeconds(startRaw);
    const endSeconds = parseMediaTimestampSeconds(endRaw);
    const validStart = startSeconds !== null && startSeconds > 0 ? startSeconds : undefined;
    const validEnd =
      endSeconds !== null && endSeconds > (validStart ?? 0) ? endSeconds : undefined;

    const embedParams = new URLSearchParams({
      autoplay: "1",
      rel: "0",
      modestbranding: "1",
      playsinline: "1",
      enablejsapi: "1",
    });
    if (typeof window !== "undefined" && window.location?.origin) {
      embedParams.set("origin", window.location.origin);
    }
    if (validStart !== undefined) embedParams.set("start", String(validStart));
    if (validEnd !== undefined) embedParams.set("end", String(validEnd));

    return {
      kind: "iframe",
      src: `https://www.youtube-nocookie.com/embed/${ytId}?${embedParams.toString()}`,
      provider: "youtube",
      layout: isShort ? "portrait" : "landscape",
      ...(validStart !== undefined ? { startSeconds: validStart } : {}),
      ...(validEnd !== undefined ? { endSeconds: validEnd } : {}),
    };
  }

  // 2. Instagram (/p/, /reel/, /reels/, /tv/, and mobile /share/ links, plus ?img_index=N)
  if (INSTAGRAM_HOSTS.has(host)) {
    const rawSlide = parsed.searchParams.get("img_index")?.trim();
    const parsedSlide =
      rawSlide && /^\d+$/.test(rawSlide) && Number(rawSlide) >= 1
        ? Number(rawSlide)
        : undefined;

    const igShareMatch = pathname.match(
      /^\/share\/(?:(?:p|reel|reels|tv)\/)?([A-Za-z0-9_-]+)(?:\/|$)/i,
    );
    if (igShareMatch && igShareMatch[1]) {
      return {
        kind: "external",
        src: parsed.href,
        provider: "instagram",
        layout: "card",
        ...(parsedSlide !== undefined ? { carouselSlide: parsedSlide } : {}),
      };
    }

    const igMatch = pathname.match(/^\/(?:[^/]+\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]+)(?:\/|$)/i);
    if (igMatch && igMatch[2]) {
      const rawType = igMatch[1].toLowerCase();
      const normType = rawType === "reels" ? "reel" : rawType;
      return {
        kind: "iframe",
        src: `https://www.instagram.com/${normType}/${igMatch[2]}/embed/`,
        provider: "instagram",
        layout: "card",
        ...(parsedSlide !== undefined ? { carouselSlide: parsedSlide } : {}),
      };
    }
  }

  // 3. Google Drive file preview & folder grid (preserving ?resourcekey=) + Google Docs/Sheets
  const gdFileId = extractGoogleDriveFileId(parsed.href);
  if (gdFileId) {
    const rk = extractGoogleDriveResourceKey(parsed.href);
    const rkQuery = rk ? `?resourcekey=${encodeURIComponent(rk)}` : "";
    return {
      kind: "iframe",
      src: `https://drive.google.com/file/d/${gdFileId}/preview${rkQuery}`,
      provider: "gdrive-file",
      layout: "landscape",
    };
  }
  if (host === "drive.google.com") {
    const gdFolderMatch = pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]+)(?:\/|$)/i);
    if (gdFolderMatch && gdFolderMatch[1]) {
      const rk = extractGoogleDriveResourceKey(parsed.href);
      const rkParam = rk ? `&resourcekey=${encodeURIComponent(rk)}` : "";
      return {
        kind: "iframe",
        src: `https://drive.google.com/embeddedfolderview?id=${gdFolderMatch[1]}${rkParam}#grid`,
        provider: "gdrive-folder",
        layout: "card",
      };
    }
  }
  if (
    host === "docs.google.com" &&
    /^\/(?:document|spreadsheets|presentation|forms)\//i.test(pathname)
  ) {
    return {
      kind: "external",
      src: parsed.href,
      provider: "gdocs",
      layout: "card",
    };
  }

  // 4. Vimeo (including unlisted privacy hashes: vimeo.com/<id>/<hash> or ?h=<hash>)
  if (VIMEO_HOSTS.has(host)) {
    const vimeoMatch = pathname.match(
      /^\/(?:(?:video|manage\/videos)\/)?(\d+)(?:\/([A-Za-z0-9]+))?(?:\/|$)/i,
    );
    if (vimeoMatch && vimeoMatch[1]) {
      const rawHash = vimeoMatch[2] || parsed.searchParams.get("h")?.trim() || null;
      const vimeoHash = rawHash && /^[A-Za-z0-9]{6,32}$/.test(rawHash) ? rawHash : null;
      const startRaw =
        parsed.searchParams.get("t") ??
        parsed.searchParams.get("start") ??
        extractHashParam(parsed.hash, "t");
      const startSeconds = parseMediaTimestampSeconds(startRaw);
      const validStart = startSeconds !== null && startSeconds > 0 ? startSeconds : undefined;
      const hashParam = vimeoHash ? `h=${encodeURIComponent(vimeoHash)}&` : "";
      return {
        kind: "iframe",
        src: `https://player.vimeo.com/video/${vimeoMatch[1]}?${hashParam}autoplay=1&playsinline=1${validStart !== undefined ? `#t=${validStart}s` : ""}`,
        provider: "vimeo",
        layout: "landscape",
        ...(validStart !== undefined ? { startSeconds: validStart } : {}),
      };
    }
  }

  // 5. TikTok (full /video/<id> embeds + vm.tiktok.com / vt.tiktok.com / /t/ short links)
  if (TIKTOK_HOSTS.has(host)) {
    const ttMatch = pathname.match(/\/video\/(\d+)(?:\/|$)/i);
    if (ttMatch && ttMatch[1]) {
      return {
        kind: "iframe",
        src: `https://www.tiktok.com/embed/v2/${ttMatch[1]}`,
        provider: "tiktok",
        layout: "portrait",
      };
    }
    if (
      host === "vm.tiktok.com" ||
      host === "vt.tiktok.com" ||
      /^\/t\/[A-Za-z0-9_-]+(?:\/|$)/i.test(pathname)
    ) {
      return {
        kind: "external",
        src: parsed.href,
        provider: "tiktok",
        layout: "portrait",
      };
    }
  }

  // 6. Recognized external proof hosts (Skool, iCloud, Loom, Streamable)
  if (SKOOL_HOSTS.has(host)) {
    return {
      kind: "external",
      src: parsed.href,
      provider: "skool",
      layout: "card",
    };
  }
  if (ICLOUD_HOSTS.has(host)) {
    return {
      kind: "external",
      src: parsed.href,
      provider: "icloud",
      layout: "card",
    };
  }
  if (LOOM_HOSTS.has(host)) {
    return {
      kind: "external",
      src: parsed.href,
      provider: "loom",
      layout: "landscape",
    };
  }
  if (STREAMABLE_HOSTS.has(host)) {
    return {
      kind: "external",
      src: parsed.href,
      provider: "streamable",
      layout: "landscape",
    };
  }

  // 7. Direct video file (.mp4, .webm, .mov, .m4v, .ogg)
  if (/\.(mp4|webm|mov|m4v|ogg)$/i.test(pathname)) {
    return {
      kind: "video",
      src: parsed.href,
      provider: "direct",
      layout: "landscape",
    };
  }

  return null;
};

/**
 * Builds a shareable deep-linked video URL anchored at `Math.floor(seconds)` for
 * providers that support URL timestamp cues (YouTube, Vimeo, and direct HTML5 media).
 */
export const buildTimestampedVideoUrl = (
  rawUrl: string | null | undefined,
  seconds: number,
): string | null => {
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  const parsed = parseSafeHttpUrl(rawUrl);
  if (!parsed) return null;

  const secFloor = Math.max(0, Math.floor(seconds));
  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname;

  const ytId = extractYouTubeId(parsed.href);
  if (ytId) {
    return `https://www.youtube.com/watch?v=${encodeURIComponent(ytId)}&t=${secFloor}s`;
  }

  if (VIMEO_HOSTS.has(host)) {
    const vimeoMatch = pathname.match(/^\/(?:(?:video|manage\/videos)\/)?(\d+)(?:\/|$)/i);
    if (vimeoMatch && vimeoMatch[1]) {
      const out = new URL(parsed.href);
      out.searchParams.delete("t");
      out.searchParams.delete("start");
      out.hash = `t=${secFloor}s`;
      return out.toString();
    }
  }

  if (/\.(mp4|webm|mov|m4v|ogg)$/i.test(pathname)) {
    const out = new URL(parsed.href);
    out.hash = `t=${secFloor}`;
    return out.toString();
  }

  return null;
};

export const isCrossOriginFramed = (): boolean => {
  if (typeof window === "undefined") return false;
  try {
    if (window.self === window.top) return false;
    void window.top?.location?.origin;
    return false;
  } catch {
    return true;
  }
};

/**
 * Returns true when an embed provider blocks inline iframe playback via HTTP headers
 * (Instagram `/embed/` sends `X-Frame-Options: DENY`), is an external-only host
 * (`kind === "external"`), or fails inside nested cross-origin iframes
 * (Google Drive `/preview` nested player cookie/frame rejection).
 */
export const shouldBypassVideoIframe = (
  spec?: VideoEmbedSpec | null,
  crossOriginFramed: boolean = isCrossOriginFramed(),
): boolean => {
  if (!spec) return false;
  if (spec.kind === "external") return true;
  if (spec.kind !== "iframe") return false;
  if (spec.provider === "instagram") return true;
  if (
    (spec.provider === "gdrive-file" || spec.provider === "gdrive-folder") &&
    crossOriginFramed
  ) {
    return true;
  }
  return false;
};

export const INBOUND_UTM_STORAGE_KEY = "asr_inbound_utm_v1";

const ALLOWED_UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
] as const;

const UTM_FORWARD_HOSTS = new Set([
  "apexmovement.co",
  "apexmovement.com",
  "shop.apexmovement.com",
  "apexdenver.com",
  "apexspeedrun.com",
  "apexskillrun.com",
  "apexparkourworld.com",
  "skool.com",
  "calendly.com",
  "substack.com",
]);

export const isUtmForwardHost = (rawUrl: string): boolean => {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return false;
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "ryanmford.github.io") {
      const cleanPath = parsed.pathname.replace(/\/+$/, "");
      return (
        cleanPath === "/apexparkourworld" ||
        cleanPath.startsWith("/apexparkourworld/")
      );
    }
    if (host === "substack.com" || host.endsWith(".substack.com")) {
      return true;
    }
    return UTM_FORWARD_HOSTS.has(host);
  } catch {
    return false;
  }
};

const SISTER_WEB_APP_ROOTS = [
  CONFIG.LINKS.HQ,
  CONFIG.LINKS.APW,
  "https://apexspeedrun.com",
  CONFIG.LINKS.SKILL_RUN,
] as const;

export const isSisterWebAppUrl = (rawUrl: string): boolean => {
  if (!rawUrl) return false;
  try {
    const target = new URL(rawUrl);
    const targetHost = target.hostname.toLowerCase().replace(/^www\./, "");
    const targetPath = target.pathname.replace(/\/+$/, "");
    return SISTER_WEB_APP_ROOTS.some((root) => {
      const base = new URL(root);
      const baseHost = base.hostname.toLowerCase().replace(/^www\./, "");
      const basePath = base.pathname.replace(/\/+$/, "");
      if (targetHost !== baseHost) return false;
      if (!basePath) return true;
      return targetPath === basePath || targetPath.startsWith(`${basePath}/`);
    });
  } catch {
    return false;
  }
};

export const captureInboundUtms = (
  rawSearch?: string,
): Record<string, string> | null => {
  const search =
    rawSearch !== undefined
      ? rawSearch
      : typeof window !== "undefined"
        ? window.location.search
        : "";
  if (!search) return null;
  try {
    const params = new URLSearchParams(search);
    const captured: Record<string, string> = {};
    for (const key of ALLOWED_UTM_KEYS) {
      const val = params.get(key)?.trim();
      if (val && val.length <= 128) {
        captured[key] = val;
      }
    }
    if (Object.keys(captured).length === 0) return null;
    const stored = getStoredInboundUtms();
    let merged: Record<string, string>;
    if (captured.utm_source) {
      merged =
        stored.utm_source === captured.utm_source
          ? { ...stored, ...captured }
          : { ...captured };
    } else {
      if (!stored.utm_source) return null;
      merged = { ...stored, ...captured };
    }
    if (typeof sessionStorage !== "undefined") {
      try {
        sessionStorage.setItem(INBOUND_UTM_STORAGE_KEY, JSON.stringify(merged));
      } catch {
        // Ignore restricted sessionStorage frames
      }
    }
    return merged;
  } catch {
    return null;
  }
};

export const getStoredInboundUtms = (): Record<string, string> => {
  if (typeof sessionStorage === "undefined") return {};
  try {
    const raw = sessionStorage.getItem(INBOUND_UTM_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, string> = {};
    for (const key of ALLOWED_UTM_KEYS) {
      const val = parsed?.[key];
      if (typeof val === "string" && val.trim() && val.length <= 128) {
        clean[key] = val.trim();
      }
    }
    return clean;
  } catch {
    return {};
  }
};

export const forwardStoredUtms = (rawUrl: string): string => {
  if (!isUtmForwardHost(rawUrl)) return rawUrl;
  const stored = getStoredInboundUtms();
  if (!stored.utm_source) return rawUrl;
  try {
    const parsed = new URL(rawUrl);
    for (const key of ALLOWED_UTM_KEYS) {
      if (stored[key] && !parsed.searchParams.has(key)) {
        parsed.searchParams.set(key, stored[key]);
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
};

export const buildSisterAppUrl = (
  baseUrl: string,
  options?: { path?: string; theme?: "light" | "dark"; forwardUtms?: boolean },
): string => {
  const baseHashIdx = baseUrl.indexOf("#");
  const rawBase = baseHashIdx >= 0 ? baseUrl.slice(0, baseHashIdx) : baseUrl;
  let hashFragment = baseHashIdx >= 0 ? baseUrl.slice(baseHashIdx) : "";
  const trimmedBase = rawBase.replace(/\/+$/, "");

  let cleanPath = "";
  if (options?.path) {
    const pathHashIdx = options.path.indexOf("#");
    const rawPath =
      pathHashIdx >= 0 ? options.path.slice(0, pathHashIdx) : options.path;
    if (pathHashIdx >= 0) {
      hashFragment = options.path.slice(pathHashIdx);
    }
    const stripped = rawPath.replace(/^\/+/, "");
    cleanPath = stripped ? `/${stripped}` : "";
  }

  let url = `${trimmedBase}${cleanPath}`;
  if (options?.theme) {
    const sep = url.includes("?") ? "&" : "?";
    url = `${url}${sep}theme=${options.theme}`;
  }
  const full = `${url}${hashFragment}`;
  return options?.forwardUtms === false ? full : forwardStoredUtms(full);
};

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

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
}

export const isSaveDataEnabled = (): boolean => {
  if (typeof navigator === "undefined") return false;
  const conn = (
    navigator as Navigator & { connection?: NetworkInformationLike }
  ).connection;
  return Boolean(conn?.saveData);
};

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

export const scrollIntoViewSmooth = (
  el: Element | null | undefined,
  block: ScrollLogicalPosition = "start",
): void => {
  if (!el || typeof el.scrollIntoView !== "function") return;
  el.scrollIntoView({ behavior: getSafeScrollBehavior(), block });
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
