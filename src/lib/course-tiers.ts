/**
 * Course difficulty parsing, 1–100 rating tiers, and URL filter param utilities.
 */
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
