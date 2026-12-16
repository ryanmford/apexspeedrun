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
}
