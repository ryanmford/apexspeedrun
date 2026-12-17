import { getCourseRating } from "../../../lib/asr-utils";
import type { SubmitCapabilities } from "../../../lib/submission-utils";

export const DEFAULT_PROPOSED_COURSE_LEVEL = "50";

export const LEVEL_TIER_PRESETS = [
  {
    label: "ENTRY",
    range: "1–19",
    midpoint: 10,
    desc: "Beginner friendly",
    activeCls: "bg-emerald-600 border-emerald-500 text-white",
  },
  {
    label: "CORE",
    range: "20–39",
    midpoint: 30,
    desc: "Everyday parkour",
    activeCls: "bg-sky-600 border-sky-500 text-white",
  },
  {
    label: "SOLID",
    range: "40–59",
    midpoint: 50,
    desc: "Technical challenge",
    activeCls: "bg-amber-600 border-amber-500 text-white",
  },
  {
    label: "HARD",
    range: "60–79",
    midpoint: 70,
    desc: "Advanced",
    activeCls: "bg-rose-600 border-rose-500 text-white",
  },
  {
    label: "APEX",
    range: "80–100",
    midpoint: 90,
    desc: "Elite / Pro",
    activeCls: "bg-purple-600 border-purple-500 text-white",
  },
] as const;

export function normalizeProposedCourseLevel(
  raw?: string | number | null,
): number {
  const parsed = getCourseRating(raw);
  return parsed > 0 ? parsed : 50;
}

export function normalizeProposedCourseRatingString(
  raw?: string | number | null,
): string {
  return String(normalizeProposedCourseLevel(raw));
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
