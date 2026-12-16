import type { SubmitCapabilities } from "../../../lib/submission-utils";

export interface CourseRatingOption {
  value: string;
  label: string;
  tierLabel: string;
}

export const COURSE_RATING_TIERS: ReadonlyArray<CourseRatingOption> = [
  { value: "🟢➖", label: "🟢➖", tierLabel: "Easy-" },
  { value: "🟢", label: "🟢", tierLabel: "Easy" },
  { value: "🟢➕", label: "🟢➕", tierLabel: "Easy+" },
  { value: "🔵➖", label: "🔵➖", tierLabel: "Med-" },
  { value: "🔵", label: "🔵", tierLabel: "Medium" },
  { value: "🔵➕", label: "🔵➕", tierLabel: "Med+" },
  { value: "⚫➖", label: "⚫➖", tierLabel: "Hard-" },
  { value: "⚫", label: "⚫", tierLabel: "Hard" },
  { value: "⚫➕", label: "⚫➕", tierLabel: "Hard+" },
];

export type CourseDifficultyBase = "🟢" | "🔵" | "⚫";
export type CourseDifficultyModifier = "➖" | "" | "➕";

export const COURSE_DIFFICULTY_BASES: ReadonlyArray<{
  value: CourseDifficultyBase;
  label: string;
}> = [
  { value: "🟢", label: "🟢 EASY" },
  { value: "🔵", label: "🔵 MED" },
  { value: "⚫", label: "⚫ HARD" },
];

export const COURSE_DIFFICULTY_MODIFIERS: ReadonlyArray<{
  value: CourseDifficultyModifier;
  label: string;
  ariaLabel: string;
}> = [
  { value: "➖", label: "−", ariaLabel: "Minus modifier" },
  { value: "", label: "•", ariaLabel: "Standard tier" },
  { value: "➕", label: "+", ariaLabel: "Plus modifier" },
];

export function decomposeCourseRating(rating: string): {
  base: CourseDifficultyBase;
  modifier: CourseDifficultyModifier;
} {
  const clean = (rating || "").trim();
  const base: CourseDifficultyBase = clean.startsWith("🟢")
    ? "🟢"
    : clean.startsWith("⚫")
      ? "⚫"
      : "🔵";
  const modifier: CourseDifficultyModifier = clean.includes("➖")
    ? "➖"
    : clean.includes("➕")
      ? "➕"
      : "";
  return { base, modifier };
}

export function composeCourseRating(
  base: CourseDifficultyBase,
  modifier: CourseDifficultyModifier,
): string {
  return `${base}${modifier}`;
}

export const COURSE_SHAPE_CHIPS = [
  "Straight",
  "U",
  "L",
  "Loop",
  "Out & Back",
] as const;

export const COURSE_TEXTURE_CHIPS = [
  "Concrete",
  "Brick",
  "Metal",
  "Wood",
  "Stone",
  "Grass",
] as const;

export const COURSE_INTERFACE_CHIPS = [
  "Walls",
  "Rails",
  "Bars",
  "Ledges",
  "Stairs",
  "Bollards",
] as const;

export const COURSE_TYPES = ["Street", "Park", "Campus"] as const;
export type CourseTypeOption = (typeof COURSE_TYPES)[number];

export const START_TYPES = [
  { value: "open" as const, label: "OPEN START" },
  { value: "closed" as const, label: "CLOSED START" },
] as const;

export type UploadCapabilities = SubmitCapabilities;

export interface VideoMetaDetected {
  recordedDate?: string;
  coords?: { lat: number; lng: number };
  durationSec?: number;
  sizeBytes?: number;
  fps?: number;
}

export interface UploadProgressSnapshot {
  isUploading: boolean;
  progress: number | null;
  phase: "init" | "uploading" | "finalizing" | null;
  fileName: string | null;
}
