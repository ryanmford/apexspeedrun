export type AnnotatorShapeType =
  | "start-block"
  | "laser"
  | "arrow"
  | "no-go"
  | "stop-block";

export type AnnotatorToolId =
  | "start-block"
  | "laser-yellow"
  | "laser-red"
  | "laser-orange"
  | "laser-blue"
  | "arrow"
  | "no-go"
  | "stop-block";

export interface Point2D {
  x: number; // Normalized 0..1 relative to video width
  y: number; // Normalized 0..1 relative to video height
}

export interface AnnotatorShape {
  id: string;
  type: AnnotatorShapeType;
  /**
   * For `arrow`: 2 points = straight arrow; 3 points = [start, quadControl, end] curved arrow.
   * For `laser`: 2+ points polyline.
   * For polygons (`start-block`, `stop-block`, `no-go`): 3+ points closed polygon.
   */
  points: Point2D[];
  color: string;
  /** Resolution-independent stroke weight (1..10, default 4) */
  strokeScale: number;
}

export interface AnnotatorMask {
  id: string;
  /** Freehand eraser stroke path or polygon cutout vertices in normalized [0..1] coordinates */
  points: Point2D[];
  /** Resolution-independent brush radius scale (1..16, default 4) */
  radiusScale: number;
  /** "brush" (default) freehand stroke or "polygon" sharp edge cutout */
  mode?: "brush" | "polygon";
  /** When true (Alt+Erase), restores previously masked regions non-destructively */
  restore?: boolean;
}

export interface AnnotatorKeyframe {
  id: string;
  /** Exact timestamp in source video (seconds) */
  time: number;
  /** Pause duration in seconds (default 1.00s) */
  freezeDuration: number;
  /** Short badge label rendered on HUD, e.g. START, CP 1, STOP */
  label: string;
  /** Optional short rule caption rendered on HUD, e.g. PASS LEFT */
  note: string;
  shapes: AnnotatorShape[];
  /** Non-destructive occlusion eraser strokes & polygon cutouts so shapes tuck behind body parts */
  masks?: AnnotatorMask[];
}

export interface AnnotatorProjectV2 {
  version: 2;
  courseName: string;
  sourceFilename: string;
  fps: 24 | 30 | 60;
  defaultFreezeDuration: number;
  showHudOverlay: boolean;
  keyframes: AnnotatorKeyframe[];
  updatedAt: string;
  /** Optional clip In/Out trim bounds in seconds */
  trimStart?: number;
  trimEnd?: number | null;
  /** ASR Video Lab & broadcast visual preferences */
  autoCaptions?: boolean;
  showLiveTimer?: boolean;
  freezeSfx?: boolean;
  verticalSafeHud?: boolean;
}

export interface ShapePreset {
  type: AnnotatorShapeType;
  shortLabel: string;
  fullLabel: string;
  color: string;
  minPoints: number;
  maxPoints?: number;
  isPolygon: boolean;
  defaultBadge: string;
  hint: string;
}

export interface ToolPreset extends ShapePreset {
  id: AnnotatorToolId;
  hotkey: string;
}

export const SHAPE_PRESETS: Record<AnnotatorShapeType, ShapePreset> = {
  "start-block": {
    type: "start-block",
    shortLabel: "TIME START",
    fullLabel: "TIME START",
    color: "#22c55e",
    minPoints: 3,
    isPolygon: true,
    defaultBadge: "TIME START",
    hint: "Click 4 corners for angled blocks, or drag a flat box.",
  },
  laser: {
    type: "laser",
    shortLabel: "LASER",
    fullLabel: "LASER CHECKPOINT",
    color: "#facc15",
    minPoints: 2,
    isPolygon: false,
    defaultBadge: "CP",
    hint: "Drag across checkpoint line, or click 2 points (Shift snaps straight).",
  },
  arrow: {
    type: "arrow",
    shortLabel: "ARROW",
    fullLabel: "DIRECTION ARROW",
    color: "#ffffff",
    minPoints: 2,
    maxPoints: 2,
    isPolygon: false,
    defaultBadge: "ARROW",
    hint: "Drag tail to head (Shift snaps 45°). Drag the center handle afterward to curve.",
  },
  "no-go": {
    type: "no-go",
    shortLabel: "NO-GO",
    fullLabel: "NO-GO ZONE",
    color: "#ef4444",
    minPoints: 3,
    isPolygon: true,
    defaultBadge: "NO-GO",
    hint: "Click 4 corners for angled off-limits surfaces, or drag a flat box.",
  },
  "stop-block": {
    type: "stop-block",
    shortLabel: "TIME STOP",
    fullLabel: "TIME STOP",
    color: "#ef4444",
    minPoints: 3,
    isPolygon: true,
    defaultBadge: "TIME STOP",
    hint: "Click 4 corners or drag a box to mark TIME STOP.",
  },
};

export const TOOL_PRESETS: Record<AnnotatorToolId, ToolPreset> = {
  "start-block": {
    ...SHAPE_PRESETS["start-block"],
    id: "start-block",
    hotkey: "1",
  },
  "stop-block": {
    ...SHAPE_PRESETS["stop-block"],
    id: "stop-block",
    hotkey: "2",
  },
  "laser-yellow": {
    ...SHAPE_PRESETS.laser,
    id: "laser-yellow",
    shortLabel: "ON YOUR LEFT",
    fullLabel: "ON YOUR LEFT (Yellow Line — Runner POV)",
    color: "#facc15",
    hotkey: "3",
    hint: "Yellow line — runner keeps landmark ON YOUR LEFT (runner's 1st-person POV; 50%+ hips & torso clear). Click base point — shoots straight up.",
  },
  "laser-red": {
    ...SHAPE_PRESETS.laser,
    id: "laser-red",
    shortLabel: "ON YOUR RIGHT",
    fullLabel: "ON YOUR RIGHT (Red Line — Runner POV)",
    color: "#ef4444",
    hotkey: "4",
    hint: "Red line — runner keeps landmark ON YOUR RIGHT (runner's 1st-person POV; 50%+ hips & torso clear). Click base point — shoots straight up.",
  },
  arrow: {
    ...SHAPE_PRESETS.arrow,
    id: "arrow",
    hotkey: "5",
  },
  "no-go": {
    ...SHAPE_PRESETS["no-go"],
    id: "no-go",
    hotkey: "6",
  },
  "laser-orange": {
    ...SHAPE_PRESETS.laser,
    id: "laser-orange",
    shortLabel: "GO OVER",
    fullLabel: "GO OVER (Orange Line)",
    color: "#f97316",
    hotkey: "7",
    hint: "Orange line — pass GO OVER this obstacle or rail. Drag or click 2 points.",
  },
  "laser-blue": {
    ...SHAPE_PRESETS.laser,
    id: "laser-blue",
    shortLabel: "GO UNDER",
    fullLabel: "GO UNDER (Blue Line)",
    color: "#38bdf8",
    hotkey: "8",
    hint: "Blue line — pass GO UNDER this obstacle or bar. Drag or click 2 points.",
  },
};

export const TOOL_ORDER: AnnotatorToolId[] = [
  "start-block",
  "stop-block",
  "laser-yellow",
  "laser-red",
  "arrow",
  "no-go",
  "laser-orange",
  "laser-blue",
];

export const QUICK_RULE_CAPTIONS: string[] = [
  "ON YOUR LEFT",
  "ON YOUR RIGHT",
  "GO OVER",
  "GO UNDER",
  "NO-GO",
];

export const ERASER_BRUSH_PRESETS: Array<{ label: string; scale: number }> = [
  { label: "S", scale: 2 },
  { label: "M", scale: 4 },
  { label: "L", scale: 7 },
  { label: "XL", scale: 11 },
];

export const DEFAULT_FREEZE_DURATION = 1.0;
export const KEYFRAME_GROUP_TOLERANCE_SEC = 0.05;
export const FREEZE_INTRO_SEC = 0.14;
export const FREEZE_OUTRO_SEC = 0.07;

export function makeId(prefix = "id"): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

export function isYellowLaserColor(color: string): boolean {
  const c = color.trim().toLowerCase();
  return c === "#facc15" || c === "#eab308";
}

export function isRedLaserColor(color: string): boolean {
  const c = color.trim().toLowerCase();
  return c === "#ef4444" || c === "#ff3838";
}

export function isOrangeLaserColor(color: string): boolean {
  const c = color.trim().toLowerCase();
  return c === "#f97316" || c === "#fb923c" || c === "#ea580c";
}

export function isBlueLaserColor(color: string): boolean {
  const c = color.trim().toLowerCase();
  return c === "#38bdf8" || c === "#0ea5e9" || c === "#3b82f6";
}

/**
 * Red (`ON YOUR RIGHT`) and Yellow (`ON YOUR LEFT`) checkpoint lines anchor on
 * a single environmental feature (wall corner, vertical bar, bollard) and shoot
 * straight vertically out of the top of the video frame.
 */
export function isVerticalSkyLaserTool(toolId: AnnotatorToolId): boolean {
  return toolId === "laser-yellow" || toolId === "laser-red";
}

export function canonicalizeRuleToken(token: string): string {
  const upper = token.trim().toUpperCase();
  if (upper === "PASS LEFT") return "ON YOUR LEFT";
  if (upper === "PASS RIGHT") return "ON YOUR RIGHT";
  if (upper === "OVER") return "GO OVER";
  if (upper === "UNDER") return "GO UNDER";
  if (upper === "INITIAL TOUCH") return "TIME START";
  if (upper === "STOP CLOCK") return "TIME STOP";
  if (upper === "NO STEP") return "NO-GO";
  return upper;
}

export function splitRuleCaptionTokens(note: string): string[] {
  if (!note || !note.trim()) return [];
  const raw = note
    .split(/\s*(?:·|•|\||\/|\+|&|,)\s*/)
    .map((t) => t.trim().toUpperCase())
    .filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of raw) {
    const canon = canonicalizeRuleToken(t);
    if (!seen.has(canon)) {
      seen.add(canon);
      out.push(canon);
    }
  }
  return out;
}

function orderRuleCaptionTokens(tokens: string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const raw of tokens) {
    const t = raw.trim().toUpperCase();
    if (!t) continue;
    const canon = canonicalizeRuleToken(t);
    if (seen.has(canon)) continue;
    seen.add(canon);
    unique.push(canon);
  }
  const result = [...unique];
  // Keep left-to-right spatial order when both gate labels are present
  const leftIdx = result.findIndex(
    (t) => canonicalizeRuleToken(t) === "ON YOUR LEFT",
  );
  const rightIdx = result.findIndex(
    (t) => canonicalizeRuleToken(t) === "ON YOUR RIGHT",
  );
  if (leftIdx > rightIdx && rightIdx !== -1) {
    const [leftToken] = result.splice(leftIdx, 1);
    result.splice(rightIdx, 0, leftToken);
  }
  // Keep GO OVER before GO UNDER when both vertical clearance labels are present
  const overIdx = result.findIndex(
    (t) => canonicalizeRuleToken(t) === "GO OVER",
  );
  const underIdx = result.findIndex(
    (t) => canonicalizeRuleToken(t) === "GO UNDER",
  );
  if (overIdx > underIdx && underIdx !== -1) {
    const [overToken] = result.splice(overIdx, 1);
    result.splice(underIdx, 0, overToken);
  }
  return result;
}

export function formatRuleCaptionTokens(tokens: string[]): string {
  return orderRuleCaptionTokens(tokens).join(" · ");
}

/**
 * Merges a newly drawn tool's default caption into an existing keyframe note
 * so drawing ON YOUR LEFT and ON YOUR RIGHT on the same freeze frame automatically
 * forms "ON YOUR LEFT · ON YOUR RIGHT".
 */
export function mergeRuleCaption(
  existingNote: string,
  incomingCaption: string,
): string {
  const incoming = canonicalizeRuleToken(incomingCaption);
  if (!incoming) return existingNote;
  if (!existingNote.trim()) return incoming;
  const current = splitRuleCaptionTokens(existingNote).map(
    canonicalizeRuleToken,
  );
  if (current.includes(incoming)) {
    return formatRuleCaptionTokens(current);
  }
  return formatRuleCaptionTokens([...current, incoming]);
}

export function removeOrphanedLaserCaption(
  note: string,
  remainingShapes: AnnotatorShape[],
  removedShape: AnnotatorShape,
): string {
  if (removedShape.type !== "laser" || !note.trim()) return note;
  const wasYellow = isYellowLaserColor(removedShape.color);
  const wasRed = isRedLaserColor(removedShape.color);
  const wasOrange = isOrangeLaserColor(removedShape.color);
  const wasBlue = isBlueLaserColor(removedShape.color);
  if (!wasYellow && !wasRed && !wasOrange && !wasBlue) return note;

  const matchesRemovedFamily = (color: string): boolean => {
    if (wasYellow) return isYellowLaserColor(color);
    if (wasRed) return isRedLaserColor(color);
    if (wasOrange) return isOrangeLaserColor(color);
    return isBlueLaserColor(color);
  };

  const stillHasColor = remainingShapes.some(
    (s) => s.type === "laser" && matchesRemovedFamily(s.color),
  );
  if (stillHasColor) return note;

  const targetToken = wasYellow
    ? "ON YOUR LEFT"
    : wasRed
      ? "ON YOUR RIGHT"
      : wasOrange
        ? "GO OVER"
        : "GO UNDER";
  const tokens = splitRuleCaptionTokens(note);
  const filtered = tokens.filter(
    (t) => canonicalizeRuleToken(t) !== targetToken,
  );
  return formatRuleCaptionTokens(filtered);
}

/**
 * Returns distinct colored laser rule accents present on a keyframe in canonical order
 * (`#facc15` yellow, `#ef4444` red, `#f97316` orange, `#38bdf8` blue).
 */
export function getKeyframeLaserAccents(kf: AnnotatorKeyframe): string[] {
  const accents: string[] = [];
  if (kf.shapes.some((s) => s.type === "laser" && isYellowLaserColor(s.color))) {
    accents.push("#facc15");
  }
  if (kf.shapes.some((s) => s.type === "laser" && isRedLaserColor(s.color))) {
    accents.push("#ef4444");
  }
  if (kf.shapes.some((s) => s.type === "laser" && isOrangeLaserColor(s.color))) {
    accents.push("#f97316");
  }
  if (kf.shapes.some((s) => s.type === "laser" && isBlueLaserColor(s.color))) {
    accents.push("#38bdf8");
  }
  return accents;
}

export function isGateKeyframe(kf: AnnotatorKeyframe): boolean {
  return getKeyframeLaserAccents(kf).length >= 2;
}

export function getRuleTokenAccentColor(token: string): string | null {
  const canon = canonicalizeRuleToken(token);
  if (canon === "ON YOUR LEFT") return "#facc15";
  if (canon === "ON YOUR RIGHT") return "#ef4444";
  if (canon === "GO OVER") return "#f97316";
  if (canon === "GO UNDER") return "#38bdf8";
  if (canon === "TIME START") return "#22c55e";
  if (canon === "TIME STOP" || canon === "NO-GO") return "#ef4444";
  return null;
}

export function getDefaultCaptionForTool(toolId: AnnotatorToolId): string {
  switch (toolId) {
    case "start-block":
      return "TIME START";
    case "laser-yellow":
      return "ON YOUR LEFT";
    case "laser-red":
      return "ON YOUR RIGHT";
    case "laser-orange":
      return "GO OVER";
    case "laser-blue":
      return "GO UNDER";
    case "no-go":
      return "NO-GO";
    case "stop-block":
      return "TIME STOP";
    case "arrow":
      return "";
  }
}

export function flipLaserShapeAndNote(
  kf: AnnotatorKeyframe,
  shapeId: string,
): AnnotatorKeyframe {
  const target = kf.shapes.find((s) => s.id === shapeId);
  if (!target || target.type !== "laser") return kf;

  const isVerticalPair =
    isOrangeLaserColor(target.color) || isBlueLaserColor(target.color);

  if (isVerticalPair) {
    const isOrange = isOrangeLaserColor(target.color);
    const nextColor = isOrange ? "#38bdf8" : "#f97316";
    const updatedShapes = kf.shapes.map((s) =>
      s.id === shapeId ? { ...s, color: nextColor } : s,
    );

    const tokens = splitRuleCaptionTokens(kf.note);
    const hasVerticalToken = tokens.some((t) => {
      const c = canonicalizeRuleToken(t);
      return c === "GO OVER" || c === "GO UNDER";
    });

    let nextNote = kf.note;
    if (hasVerticalToken) {
      const hasOrangeNow = updatedShapes.some(
        (s) => s.type === "laser" && isOrangeLaserColor(s.color),
      );
      const hasBlueNow = updatedShapes.some(
        (s) => s.type === "laser" && isBlueLaserColor(s.color),
      );
      const otherTokens = tokens
        .map(canonicalizeRuleToken)
        .filter((c) => c !== "GO OVER" && c !== "GO UNDER");
      const nextVertical: string[] = [];
      if (hasOrangeNow) nextVertical.push("GO OVER");
      if (hasBlueNow) nextVertical.push("GO UNDER");
      nextNote = formatRuleCaptionTokens([...otherTokens, ...nextVertical]);
    }

    return {
      ...kf,
      note: nextNote,
      shapes: updatedShapes,
    };
  }

  const isYellow = isYellowLaserColor(target.color);
  const nextColor = isYellow ? "#ef4444" : "#facc15";
  const updatedShapes = kf.shapes.map((s) =>
    s.id === shapeId ? { ...s, color: nextColor } : s,
  );

  const tokens = splitRuleCaptionTokens(kf.note);
  const hasDirectionalToken = tokens.some((t) => {
    const c = canonicalizeRuleToken(t);
    return c === "ON YOUR LEFT" || c === "ON YOUR RIGHT";
  });

  let nextNote = kf.note;
  if (hasDirectionalToken) {
    const hasYellowNow = updatedShapes.some(
      (s) => s.type === "laser" && isYellowLaserColor(s.color),
    );
    const hasRedNow = updatedShapes.some(
      (s) => s.type === "laser" && isRedLaserColor(s.color),
    );
    const nonDirectional = tokens
      .map(canonicalizeRuleToken)
      .filter((c) => c !== "ON YOUR LEFT" && c !== "ON YOUR RIGHT");
    const nextDirectional: string[] = [];
    if (hasYellowNow) nextDirectional.push("ON YOUR LEFT");
    if (hasRedNow) nextDirectional.push("ON YOUR RIGHT");
    nextNote = formatRuleCaptionTokens([...nextDirectional, ...nonDirectional]);
  }

  return {
    ...kf,
    note: nextNote,
    shapes: updatedShapes,
  };
}

export function matchCourseNameFromFilename(
  filename: string,
  courseNames: string[],
): string | null {
  if (!filename || courseNames.length === 0) return null;
  const stem = filename
    .replace(/\.[^.]+$/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!stem) return null;
  const compactStem = stem.replace(/\s+/g, "");

  let bestName: string | null = null;
  let bestScore = 0;

  for (const name of courseNames) {
    const norm = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    if (!norm || norm.length < 3) continue;
    const compactName = norm.replace(/\s+/g, "");

    if (compactStem === compactName) {
      return name;
    }

    let score = 0;
    if (compactStem.includes(compactName)) {
      score = compactName.length * 3;
    } else {
      const tokens = norm.split(" ").filter((t) => t.length >= 2);
      if (tokens.length > 0 && tokens.every((t) => stem.includes(t))) {
        score = compactName.length * 2;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestName = name;
    }
  }

  return bestScore >= 6 ? bestName : null;
}

export function parseExpectedCheckpointCount(raw?: string | number): number | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : null;
  }
  if (!raw || typeof raw !== "string") return null;
  const match = raw.match(/\d+/);
  if (!match) return null;
  const parsed = parseInt(match[0], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function formatAnnotatorTimer(seconds: number): string {
  const clamped = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalHundredths = Math.floor(clamped * 100 + 1e-9);
  const mins = Math.floor(totalHundredths / 6000);
  const secs = Math.floor((totalHundredths % 6000) / 100);
  const hundredths = totalHundredths % 100;
  if (mins > 0) {
    return `${mins}:${String(secs).padStart(2, "0")}.${String(hundredths).padStart(2, "0")}`;
  }
  return `${secs}.${String(hundredths).padStart(2, "0")}`;
}

export function stepFrameTime(
  currentTime: number,
  deltaFrames: number,
  fps: number,
  duration: number,
): number {
  const safeFps = fps > 0 ? fps : 30;
  const next = currentTime + deltaFrames / safeFps;
  const maxDur = duration > 0 ? duration : Infinity;
  return Math.max(0, Math.min(maxDur, Number(next.toFixed(6))));
}

/**
 * Anchors a raw `<video>.currentTime` readout to the exact `mediaTime` of the
 * video frame currently composited on screen (`requestVideoFrameCallback`),
 * placing the timestamp ~2ms inside `[mediaTime, mediaTime + 1/fps)`.
 *
 * Eliminates 1–2 frame export shifts caused by:
 * 1. Audio/master clock overrun at `video.pause()` (where `video.currentTime`
 *    has crossed into frame `k+1` before `CVPixelBuffer` `k+1` is painted).
 * 2. Repeating-third decimal truncation (`14.833333... -> 14.8333`) landing
 *    33µs before `PTS_{k}` and re-seeking to frame `k-1`.
 */
export function anchorTimestampToPresentedFrame(
  rawVideoTime: number,
  presentedMediaTime: number | null | undefined,
  fps: number,
  duration?: number,
): number {
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30;
  const frameDur = 1 / safeFps;
  const safeRaw = Math.max(
    0,
    Number.isFinite(rawVideoTime) ? rawVideoTime : 0,
  );
  const maxDur =
    typeof duration === "number" && Number.isFinite(duration) && duration > 0
      ? duration
      : Infinity;

  if (
    typeof presentedMediaTime === "number" &&
    Number.isFinite(presentedMediaTime) &&
    presentedMediaTime >= 0
  ) {
    const maxPlausibleClockSkew = Math.max(0.12, frameDur * 3.5);
    if (Math.abs(safeRaw - presentedMediaTime) <= maxPlausibleClockSkew) {
      const interiorOffset = Math.min(0.002, frameDur * 0.12);
      const rawTarget = Math.max(0, presentedMediaTime) + interiorOffset;
      const clamped =
        maxDur < Infinity
          ? rawTarget <= maxDur - 0.0005
            ? rawTarget
            : Math.min(maxDur, Math.max(0, presentedMediaTime))
          : rawTarget;
      return Number(clamped.toFixed(6));
    }
  }

  return Number(Math.min(maxDur, safeRaw).toFixed(6));
}

/**
 * Steps `±deltaFrames` from the currently painted video frame's exact `PTS`
 * (`presentedMediaTime`) when settled, landing 20% inside the target frame's
 * presentation interval `[PTS_target, PTS_target + 1/fps)` so repeated `+1f` /
 * `-1f` nudges never straddle frame boundaries. Falls back to `stepFrameTime`
 * during rapid multi-tap seeks while a previous seek is still in flight.
 */
export function stepPresentedFrameTime(
  baseTime: number,
  presentedMediaTime: number | null | undefined,
  deltaFrames: number,
  fps: number,
  duration: number,
): number {
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30;
  const frameDur = 1 / safeFps;
  const safeBase = Math.max(0, Number.isFinite(baseTime) ? baseTime : 0);

  if (
    typeof presentedMediaTime === "number" &&
    Number.isFinite(presentedMediaTime) &&
    presentedMediaTime >= 0 &&
    Math.abs(safeBase - presentedMediaTime) <= frameDur * 1.6
  ) {
    const next = presentedMediaTime + (deltaFrames + 0.2) * frameDur;
    const maxDur = duration > 0 ? duration : Infinity;
    return Math.max(0, Math.min(maxDur, Number(next.toFixed(6))));
  }

  return stepFrameTime(safeBase, deltaFrames, safeFps, duration);
}

/**
 * Deterministic playback crossing check: detects if playback moved across
 * a keyframe timestamp between `prevTime` and `currTime` without skipping
 * freezes on slow frames or hardware hiccups.
 */
export function findCrossedKeyframe(
  keyframes: AnnotatorKeyframe[],
  prevTime: number,
  currTime: number,
  lastHandledId: string | null,
): AnnotatorKeyframe | undefined {
  if (currTime < prevTime) return undefined;
  if (currTime - prevTime > 0.6) return undefined;

  for (const kf of keyframes) {
    if (kf.id === lastHandledId) continue;
    if (kf.freezeDuration <= 0.01) continue;
    if (kf.shapes.length === 0 && !kf.note.trim()) continue;
    const crossed = prevTime < kf.time && currTime >= kf.time;
    const landedOnStart =
      prevTime <= kf.time + 0.015 &&
      currTime >= kf.time &&
      currTime <= kf.time + 0.06;
    if (crossed || landedOnStart) {
      return kf;
    }
  }
  return undefined;
}

export function findNearbyKeyframe(
  keyframes: AnnotatorKeyframe[],
  time: number,
  toleranceSec = KEYFRAME_GROUP_TOLERANCE_SEC,
): AnnotatorKeyframe | undefined {
  let closest: AnnotatorKeyframe | undefined;
  let bestDelta = Infinity;
  for (const kf of keyframes) {
    const delta = Math.abs(kf.time - time);
    if (delta <= toleranceSec && delta < bestDelta) {
      bestDelta = delta;
      closest = kf;
    }
  }
  return closest;
}

export function sortKeyframes(keyframes: AnnotatorKeyframe[]): AnnotatorKeyframe[] {
  return [...keyframes].sort((a, b) => a.time - b.time);
}

export function isStartAnchorKeyframe(
  kf: Pick<AnnotatorKeyframe, "label" | "shapes">,
): boolean {
  return (
    kf.shapes.some((s) => s.type === "start-block") ||
    /^(TIME\s+)?START$/i.test(kf.label.trim())
  );
}

export function isStopAnchorKeyframe(
  kf: Pick<AnnotatorKeyframe, "label" | "shapes">,
): boolean {
  return (
    kf.shapes.some((s) => s.type === "stop-block") ||
    /^(TIME\s+)?STOP$/i.test(kf.label.trim())
  );
}

export function isMidCourseCheckpointKeyframe(
  kf: Pick<AnnotatorKeyframe, "label" | "shapes">,
): boolean {
  return (
    !isStartAnchorKeyframe(kf) &&
    !isStopAnchorKeyframe(kf) &&
    kf.shapes.some((s) => s.type === "laser")
  );
}

export function inferKeyframeLabel(
  existingSorted: AnnotatorKeyframe[],
  newTime: number,
  primaryType: AnnotatorShapeType,
): string {
  if (primaryType === "start-block") return "TIME START";
  if (primaryType === "stop-block") return "TIME STOP";
  if (primaryType === "no-go") return "NO-GO";
  if (primaryType === "arrow") return "ARROW";

  const priorCheckpoints = existingSorted.filter(
    (kf) =>
      kf.time < newTime &&
      !isStartAnchorKeyframe(kf) &&
      !isStopAnchorKeyframe(kf) &&
      (/^CP\s*\d*$/i.test(kf.label.trim()) ||
        kf.shapes.some((s) => s.type === "laser")),
  ).length;
  return `CP ${priorCheckpoints + 1}`;
}

export function renumberCheckpointLabels(
  keyframes: AnnotatorKeyframe[],
): AnnotatorKeyframe[] {
  const sorted = sortKeyframes(keyframes);
  let cpIndex = 1;
  return sorted.map((kf) => {
    const trimmed = kf.label.trim();
    if (/^CP(\s+\d+)?$/i.test(trimmed)) {
      return { ...kf, label: `CP ${cpIndex++}` };
    }
    return kf;
  });
}

export function getShapeDisplayName(shape: AnnotatorShape): string {
  if (shape.type === "laser") {
    if (isYellowLaserColor(shape.color)) return "ON YOUR LEFT";
    if (isRedLaserColor(shape.color)) return "ON YOUR RIGHT";
    if (isOrangeLaserColor(shape.color)) return "GO OVER";
    if (isBlueLaserColor(shape.color)) return "GO UNDER";
    return "LASER";
  }
  if (shape.type === "arrow" && shape.points.length === 3) {
    return "CURVED ARROW";
  }
  return SHAPE_PRESETS[shape.type].shortLabel;
}

export function getKeyframeAccentColor(kf: AnnotatorKeyframe): string {
  if (kf.shapes.length === 0) {
    const clean = kf.label.trim().toUpperCase();
    if (clean === "TIME START") return TOOL_PRESETS["start-block"].color;
    if (clean === "TIME STOP") return TOOL_PRESETS["stop-block"].color;
    return "#ffffff";
  }
  if (isGateKeyframe(kf)) return "#ffffff";
  const priority: AnnotatorShapeType[] = [
    "start-block",
    "stop-block",
    "laser",
    "no-go",
    "arrow",
  ];
  for (const t of priority) {
    const found = kf.shapes.find((s) => s.type === t);
    if (found) return found.color;
  }
  return kf.shapes[0].color;
}

export function resolveTrimBounds(
  sourceDuration: number,
  trimStart?: number,
  trimEnd?: number | null,
): { startSec: number; endSec: number } {
  const base =
    Number.isFinite(sourceDuration) && sourceDuration > 0 ? sourceDuration : 0;
  const startSec = Math.max(
    0,
    Math.min(base, Number.isFinite(trimStart) ? Number(trimStart) : 0),
  );
  const rawEnd =
    trimEnd !== undefined && trimEnd !== null && Number.isFinite(trimEnd)
      ? trimEnd
      : base;
  const endSec = Math.max(startSec, Math.min(base, rawEnd));
  return { startSec, endSec };
}

export function computeOutputDuration(
  sourceDuration: number,
  keyframes: AnnotatorKeyframe[],
  trimStart?: number,
  trimEnd?: number | null,
): number {
  const { startSec, endSec } = resolveTrimBounds(
    sourceDuration,
    trimStart,
    trimEnd,
  );
  const activeClipSec = Math.max(0, endSec - startSec);
  const freezeTotal = keyframes.reduce(
    (sum, kf) =>
      sum +
      (kf.time >= startSec - 0.05 && kf.time <= endSec + 0.05
        ? Math.max(0, kf.freezeDuration)
        : 0),
    0,
  );
  return activeClipSec + freezeTotal;
}

export interface RulesQaSummary {
  hasStartBlock: boolean;
  hasStopBlock: boolean;
  checkpointCount: number;
  expectedCheckpoints: number | null;
  checkpointMismatch: boolean;
  shortFreezes: AnnotatorKeyframe[];
  outsideTrimCount: number;
  totalKeyframes: number;
  totalShapes: number;
  outputDurationSec: number;
  isReady: boolean;
}

export function evaluateRulesQa(
  keyframes: AnnotatorKeyframe[],
  sourceDuration: number,
  options?: {
    expectedCheckpoints?: number | null;
    trimStart?: number;
    trimEnd?: number | null;
  },
): RulesQaSummary {
  const { startSec, endSec } = resolveTrimBounds(
    sourceDuration,
    options?.trimStart,
    options?.trimEnd,
  );
  const hasStartBlock = keyframes.some((kf) =>
    kf.shapes.some((s) => s.type === "start-block"),
  );
  const hasStopBlock = keyframes.some((kf) =>
    kf.shapes.some((s) => s.type === "stop-block"),
  );
  const checkpointCount = keyframes.filter(isMidCourseCheckpointKeyframe).length;
  const expectedCheckpoints = options?.expectedCheckpoints ?? null;
  const checkpointMismatch =
    expectedCheckpoints !== null &&
    expectedCheckpoints > 0 &&
    checkpointCount !== expectedCheckpoints;
  const shortFreezes = keyframes.filter(
    (kf) => kf.freezeDuration > 0 && kf.freezeDuration < 0.3,
  );
  const outsideTrimCount =
    sourceDuration > 0
      ? keyframes.filter(
          (kf) => kf.time < startSec - 0.05 || kf.time > endSec + 0.05,
        ).length
      : 0;
  const totalShapes = keyframes.reduce((acc, kf) => acc + kf.shapes.length, 0);
  const outputDurationSec = computeOutputDuration(
    sourceDuration,
    keyframes,
    options?.trimStart,
    options?.trimEnd,
  );

  return {
    hasStartBlock,
    hasStopBlock,
    checkpointCount,
    expectedCheckpoints,
    checkpointMismatch,
    shortFreezes,
    outsideTrimCount,
    totalKeyframes: keyframes.length,
    totalShapes,
    outputDurationSec,
    isReady: hasStartBlock && hasStopBlock && totalShapes >= 2,
  };
}

export function computeUntrimmedDeadAirSec(
  keyframes: AnnotatorKeyframe[],
  duration: number,
  isTrimmed: boolean,
  referenceMarks?: { startSec: number | null; stopSec: number | null },
): number {
  if (isTrimmed || duration <= 0) return 0;
  const startKf =
    keyframes.find((k) => k.shapes.some((s) => s.type === "start-block")) ||
    keyframes.find(isStartAnchorKeyframe);
  const stopKf =
    keyframes.find((k) => k.shapes.some((s) => s.type === "stop-block")) ||
    keyframes.find(isStopAnchorKeyframe);
  const anchorStart = startKf ? startKf.time : (referenceMarks?.startSec ?? null);
  const anchorStop = stopKf ? stopKf.time : (referenceMarks?.stopSec ?? null);
  if (anchorStart === null || anchorStop === null || anchorStop <= anchorStart) {
    return 0;
  }
  const leadDead = Math.max(0, anchorStart - 1);
  const tailDead = Math.max(0, duration - (anchorStop + 1));
  return Number((leadDead + tailDead).toFixed(2));
}

export function buildSeededKeyframesFromTimingMarks(
  marks: { startSec: number | null; stopSec: number | null } | null | undefined,
  freezeDuration: number = DEFAULT_FREEZE_DURATION,
): AnnotatorKeyframe[] {
  if (!marks) return [];
  const seeded: AnnotatorKeyframe[] = [];
  const validStart =
    typeof marks.startSec === "number" &&
    Number.isFinite(marks.startSec) &&
    marks.startSec >= 0
      ? Number(marks.startSec.toFixed(6))
      : null;
  const validStop =
    typeof marks.stopSec === "number" &&
    Number.isFinite(marks.stopSec) &&
    marks.stopSec >= 0
      ? Number(marks.stopSec.toFixed(6))
      : null;

  if (validStart !== null) {
    seeded.push({
      id: makeId("kf"),
      time: validStart,
      freezeDuration,
      label: "TIME START",
      note: "TIME START",
      shapes: [],
    });
  }
  if (
    validStop !== null &&
    (validStart === null || Math.abs(validStop - validStart) >= 0.02)
  ) {
    seeded.push({
      id: makeId("kf"),
      time: validStop,
      freezeDuration,
      label: "TIME STOP",
      note: "TIME STOP",
      shapes: [],
    });
  }
  return renumberCheckpointLabels(seeded);
}

export function shouldInterceptDirectExportForGuardrails(params: {
  courseName: string;
  isTrimmed: boolean;
  untrimmedDeadAirSec: number;
  showLiveTimer: boolean;
  qa: Pick<
    RulesQaSummary,
    "hasStartBlock" | "hasStopBlock" | "checkpointMismatch" | "outsideTrimCount"
  >;
  hasCachedResult: boolean;
}): boolean {
  if (params.hasCachedResult) return false;
  if (!params.courseName.trim()) return true;
  if (!params.isTrimmed && params.untrimmedDeadAirSec >= 2.5) return true;
  if (params.showLiveTimer) return true;
  if (!params.qa.hasStartBlock || !params.qa.hasStopBlock) return true;
  if (params.qa.outsideTrimCount > 0) return true;
  return false;
}

export function computeLiveRunClock(
  sourceTimeSec: number,
  keyframes: AnnotatorKeyframe[],
  isFrozen: boolean,
): {
  visible: boolean;
  elapsedSec: number;
  state: "pre" | "running" | "frozen" | "finished";
} {
  const sorted = sortKeyframes(keyframes);
  const startKf =
    sorted.find((k) => k.shapes.some((s) => s.type === "start-block")) ||
    sorted.find((k) => /^(TIME\s+)?START$/i.test(k.label.trim()));
  if (!startKf) {
    return { visible: false, elapsedSec: 0, state: "pre" };
  }
  const stopKf =
    [...sorted]
      .reverse()
      .find((k) => k.shapes.some((s) => s.type === "stop-block")) ||
    [...sorted].reverse().find((k) => /^(TIME\s+)?STOP$/i.test(k.label.trim()));

  if (sourceTimeSec < startKf.time - 0.01) {
    return { visible: true, elapsedSec: 0, state: "pre" };
  }
  if (stopKf && stopKf.time > startKf.time && sourceTimeSec >= stopKf.time - 0.005) {
    return {
      visible: true,
      elapsedSec: Math.max(0, stopKf.time - startKf.time),
      state: "finished",
    };
  }
  return {
    visible: true,
    elapsedSec: Math.max(0, sourceTimeSec - startKf.time),
    state: isFrozen ? "frozen" : "running",
  };
}

export function clientToNormalizedPoint(
  clientX: number,
  clientY: number,
  rect: Pick<DOMRect, "left" | "top" | "width" | "height">,
  videoWidth: number,
  videoHeight: number,
): Point2D | null {
  if (rect.width <= 0 || rect.height <= 0 || videoWidth <= 0 || videoHeight <= 0) {
    return null;
  }

  const videoAsp = videoWidth / videoHeight;
  const rectAsp = rect.width / rect.height;

  let renderedW = rect.width;
  let renderedH = rect.height;
  let offsetX = 0;
  let offsetY = 0;

  if (videoAsp > rectAsp) {
    renderedH = rect.width / videoAsp;
    offsetY = (rect.height - renderedH) / 2;
  } else {
    renderedW = rect.height * videoAsp;
    offsetX = (rect.width - renderedW) / 2;
  }

  const localX = clientX - rect.left;
  const localY = clientY - rect.top;

  const x = (localX - offsetX) / renderedW;
  const y = (localY - offsetY) / renderedH;

  if (x < 0 || x > 1 || y < 0 || y > 1) return null;
  return { x, y };
}

export function clientToClampedPoint(
  clientX: number,
  clientY: number,
  rect: Pick<DOMRect, "left" | "top" | "width" | "height">,
  videoWidth: number,
  videoHeight: number,
): Point2D {
  if (rect.width <= 0 || rect.height <= 0 || videoWidth <= 0 || videoHeight <= 0) {
    return { x: 0.5, y: 0.5 };
  }
  const videoAsp = videoWidth / videoHeight;
  const rectAsp = rect.width / rect.height;
  let renderedW = rect.width;
  let renderedH = rect.height;
  let offsetX = 0;
  let offsetY = 0;
  if (videoAsp > rectAsp) {
    renderedH = rect.width / videoAsp;
    offsetY = (rect.height - renderedH) / 2;
  } else {
    renderedW = rect.height * videoAsp;
    offsetX = (rect.width - renderedW) / 2;
  }
  return clampPoint({
    x: (clientX - rect.left - offsetX) / renderedW,
    y: (clientY - rect.top - offsetY) / renderedH,
  });
}

export function snapPointToAngle(
  anchor: Point2D,
  candidate: Point2D,
  videoWidth: number,
  videoHeight: number,
): Point2D {
  if (videoWidth <= 0 || videoHeight <= 0) return candidate;
  const dx = (candidate.x - anchor.x) * videoWidth;
  const dy = (candidate.y - anchor.y) * videoHeight;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return candidate;

  const angle = Math.atan2(dy, dx);
  const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
  return clampPoint({
    x: anchor.x + (Math.cos(snapped) * len) / videoWidth,
    y: anchor.y + (Math.sin(snapped) * len) / videoHeight,
  });
}

export function clampPoint(p: Point2D): Point2D {
  return {
    x: Math.max(0, Math.min(1, p.x)),
    y: Math.max(0, Math.min(1, p.y)),
  };
}

/**
 * Builds a 4-corner normalized quad from two opposite drag corners so flat
 * TIME START / TIME STOP / NO-GO blocks can be drawn in a single drag gesture
 * while remaining editable corner-by-corner for perspective adjustments.
 */
export function buildAxisAlignedQuad(a: Point2D, b: Point2D): Point2D[] {
  const ca = clampPoint(a);
  const cb = clampPoint(b);
  const minX = Math.min(ca.x, cb.x);
  const maxX = Math.max(ca.x, cb.x);
  const minY = Math.min(ca.y, cb.y);
  const maxY = Math.max(ca.y, cb.y);
  return [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ];
}

/**
 * Projects a touch pointer into normalized [0..1] video coordinates with an upward
 * vertical clearance offset (`offsetYCssPx = -38`) so the aimed vertex reticle sits
 * clearly visible above the user's thumb rather than occluded beneath it.
 * Allows the finger to slide slightly below the bottom video edge (`+56px` margin)
 * while clamping cleanly to `[0..1]` so bottom-edge corners remain effortless to reach.
 */
export function computeTouchOffsetNormalizedPoint(
  clientX: number,
  clientY: number,
  rect: Pick<DOMRect, "left" | "top" | "width" | "height">,
  videoWidth: number,
  videoHeight: number,
  offsetYCssPx = -38,
  clampToFrame = true,
): Point2D | null {
  if (
    rect.width <= 0 ||
    rect.height <= 0 ||
    videoWidth <= 0 ||
    videoHeight <= 0
  ) {
    return null;
  }

  const videoAsp = videoWidth / videoHeight;
  const rectAsp = rect.width / rect.height;

  let renderedW = rect.width;
  let renderedH = rect.height;
  let offsetX = 0;
  let offsetY = 0;

  if (videoAsp > rectAsp) {
    renderedH = rect.width / videoAsp;
    offsetY = (rect.height - renderedH) / 2;
  } else {
    renderedW = rect.height * videoAsp;
    offsetX = (rect.width - renderedW) / 2;
  }

  const localX = clientX - rect.left;
  const localY = clientY + offsetYCssPx - rect.top;

  const rawX = (localX - offsetX) / renderedW;
  const rawY = (localY - offsetY) / renderedH;

  if (!clampToFrame) {
    if (rawX < 0 || rawX > 1 || rawY < 0 || rawY > 1) return null;
    return { x: rawX, y: rawY };
  }

  const fingerMarginX = 44 / Math.max(1, renderedW);
  const fingerMarginY = (Math.abs(offsetYCssPx) + 44) / Math.max(1, renderedH);
  if (
    rawX < -fingerMarginX ||
    rawX > 1 + fingerMarginX ||
    rawY < -fingerMarginY ||
    rawY > 1 + fingerMarginY
  ) {
    return null;
  }
  return clampPoint({ x: rawX, y: rawY });
}

export interface BuildSkyLaserOptions {
  canvasW?: number;
  canvasH?: number;
  /** Magnetic snap tolerance around pure 0° vertical (default `1.4` deg; `0` disables snap) */
  snapVerticalDeg?: number;
  /**
   * When true (initial click-drag trace along a wall corner), if `aimPoint` is lower
   * on screen than `anchor`, automatically uses the lower point as the base corner
   * so dragging either UP or DOWN a wall edge produces the exact same sky ray.
   */
  allowInvertAnchor?: boolean;
}

function projectSkyRayFromBase(
  base: Point2D,
  vxNorm: number,
  vyNorm: number,
): [Point2D, Point2D] {
  const safeBase: Point2D = {
    x: Math.max(0, Math.min(1, base.x)),
    y: Math.max(0.03, Math.min(1, base.y)),
  };
  if (Math.abs(vxNorm) <= 1e-6 || vyNorm >= -1e-6) {
    return [safeBase, { x: safeBase.x, y: 0 }];
  }

  const tTop = (0 - safeBase.y) / vyNorm;
  const xAtTop = safeBase.x + vxNorm * tTop;
  if (xAtTop >= 0 && xAtTop <= 1) {
    return [safeBase, { x: xAtTop, y: 0 }];
  }

  if (xAtTop < 0) {
    const tLeft = (0 - safeBase.x) / vxNorm;
    const yAtLeft = Math.max(
      0,
      Math.min(safeBase.y - 0.018, safeBase.y + vyNorm * tLeft),
    );
    return [safeBase, { x: 0, y: yAtLeft }];
  }

  const tRight = (1 - safeBase.x) / vxNorm;
  const yAtRight = Math.max(
    0,
    Math.min(safeBase.y - 0.018, safeBase.y + vyNorm * tRight),
  );
  return [safeBase, { x: 1, y: yAtRight }];
}

/**
 * Builds a 2-point vertical sky-laser segment anchored at `anchor` (`points[0]`)
 * and extending straight up to the top edge of the video frame (`points[1].y = 0`).
 */
export function buildVerticalSkyLaserPoints(
  anchor: Point2D,
): [Point2D, Point2D] {
  const base = clampPoint(anchor);
  const safeBaseY = Math.max(0.03, base.y);
  return [
    { x: base.x, y: safeBaseY },
    { x: base.x, y: 0 },
  ];
}

/**
 * Projects a semi-infinite upward sky-laser ray from `anchor` through `aimPoint`
 * (matching wide-angle lens distortion or tilted handheld framing) onto the outer
 * `[0..1]` video boundary (`y = 0`, `x = 0`, or `x = 1`), with an optional magnetic
 * `0°` vertical snap detent.
 */
export function buildSkyLaserPoints(
  anchor: Point2D,
  aimPoint?: Point2D | null,
  options?: BuildSkyLaserOptions,
): [Point2D, Point2D] {
  if (!aimPoint) {
    return buildVerticalSkyLaserPoints(anchor);
  }

  const w = options?.canvasW && options.canvasW > 0 ? options.canvasW : 1080;
  const h = options?.canvasH && options.canvasH > 0 ? options.canvasH : 1920;
  const clampedAnchor = clampPoint(anchor);
  const clampedAim = clampPoint(aimPoint);

  let basePt = clampedAnchor;
  let targetPt = clampedAim;
  if (options?.allowInvertAnchor && clampedAim.y > clampedAnchor.y + 0.015) {
    basePt = clampedAim;
    targetPt = clampedAnchor;
  }
  const safeBase: Point2D = {
    x: basePt.x,
    y: Math.max(0.03, basePt.y),
  };

  const dxPx = (targetPt.x - safeBase.x) * w;
  let dyPx = (targetPt.y - safeBase.y) * h;
  if (Math.hypot(dxPx, dyPx) < 2) {
    return buildVerticalSkyLaserPoints(safeBase);
  }

  // Clamp maximum sky-ray lean to ±75° from vertical so sky lasers always shoot upward
  const minUpMagPx = Math.max(
    4,
    Math.abs(dxPx) * Math.tan((15 * Math.PI) / 180),
  );
  if (-dyPx < minUpMagPx) {
    dyPx = -minUpMagPx;
  }

  const snapDeg = options?.snapVerticalDeg ?? 1.4;
  const angleFromVertDeg = (Math.atan2(dxPx, -dyPx) * 180) / Math.PI;
  if (snapDeg > 0 && Math.abs(angleFromVertDeg) <= snapDeg) {
    return [safeBase, { x: safeBase.x, y: 0 }];
  }

  return projectSkyRayFromBase(safeBase, dxPx / w, dyPx / h);
}

/**
 * True for any 2-point upward sky-ray laser (pure 0° vertical OR perspective-tilted
 * exiting the top, left, or right edge of the frame).
 */
export function isSkyLaserShape(
  shape: Pick<AnnotatorShape, "type" | "points">,
): boolean {
  if (shape.type !== "laser" || shape.points.length !== 2) return false;
  const [base, tip] = shape.points;
  if (base.y <= 0.01 || tip.y >= base.y - 0.015) return false;
  return tip.y <= 0.003 || tip.x <= 0.003 || tip.x >= 0.997;
}

export function isVerticalSkyLaserShape(
  shape: Pick<AnnotatorShape, "type" | "points">,
): boolean {
  return (
    isSkyLaserShape(shape) &&
    shape.points[1].y <= 0.003 &&
    Math.abs(shape.points[0].x - shape.points[1].x) <= 0.003
  );
}

/**
 * Moves a single vertex of `shape`. For sky lasers (`isSkyLaserShape`):
 * - Dragging `pointIndex === 0` (base anchor) moves the anchor onto the corner
 *   while preserving the beam's current tilt angle.
 * - Dragging `pointIndex === 1` (mid-beam tilt ring) pivots the infinite sky ray
 *   around `points[0]` through `nextPt` with a `±1.4°` magnetic vertical snap.
 */
export function applyDraggedShapeVertex(
  shape: AnnotatorShape,
  pointIndex: number,
  nextPt: Point2D,
  canvasW?: number,
  canvasH?: number,
  disableVerticalSnap = false,
): Point2D[] {
  if (isSkyLaserShape(shape)) {
    const clamped = clampPoint(nextPt);
    if (pointIndex === 0) {
      const [origBase, origTip] = shape.points;
      const vx = origTip.x - origBase.x;
      const vy = origTip.y - origBase.y;
      return projectSkyRayFromBase(
        { x: clamped.x, y: Math.max(0.03, clamped.y) },
        vx,
        vy,
      );
    }
    if (pointIndex === 1) {
      return buildSkyLaserPoints(shape.points[0], clamped, {
        canvasW,
        canvasH,
        snapVerticalDeg: disableVerticalSnap ? 0 : 1.4,
      });
    }
  }
  return shape.points.map((p, idx) => (idx === pointIndex ? nextPt : p));
}

/**
 * Translates an entire shape while clamping inside `[0..1]`. Sky lasers preserve
 * their ray tilt angle and re-project cleanly to the outer frame boundary while
 * allowing the base anchor to move freely up, down, left, or right.
 */
export function applyTranslatedShapePoints(
  origPoints: Point2D[],
  startPt: Point2D,
  currentPt: Point2D,
  shapeType: AnnotatorShapeType,
): Point2D[] {
  if (isSkyLaserShape({ type: shapeType, points: origPoints })) {
    const [base, tip] = origPoints;
    const nextX = Math.max(0, Math.min(1, base.x + (currentPt.x - startPt.x)));
    const nextBaseY = Math.max(
      0.03,
      Math.min(1, base.y + (currentPt.y - startPt.y)),
    );
    return projectSkyRayFromBase(
      { x: nextX, y: nextBaseY },
      tip.x - base.x,
      tip.y - base.y,
    );
  }

  const xs = origPoints.map((p) => p.x);
  const ys = origPoints.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  const dx = Math.max(-minX, Math.min(1 - maxX, currentPt.x - startPt.x));
  const dy = Math.max(-minY, Math.min(1 - maxY, currentPt.y - startPt.y));

  return origPoints.map((p) => ({
    x: p.x + dx,
    y: p.y + dy,
  }));
}

export function resolveShapeHandleCanvasPoint(
  shape: Pick<AnnotatorShape, "type" | "points">,
  pointIndex: number,
  w: number,
  h: number,
): { x: number; y: number } {
  const p = shape.points[pointIndex];
  const unit = Math.max(0.65, Math.min(w, h) / 720);

  if (pointIndex === 1 && isSkyLaserShape(shape)) {
    const bx = shape.points[0].x * w;
    const by = shape.points[0].y * h;
    const tx = p.x * w;
    const ty = p.y * h;
    const dx = tx - bx;
    const dy = ty - by;
    const segLen = Math.hypot(dx, dy);
    if (segLen > 1e-3) {
      const targetDist = Math.min(
        segLen * 0.68,
        Math.max(
          Math.min(segLen * 0.82, 52 * unit),
          Math.min(168 * unit, segLen * 0.42),
        ),
      );
      const t = targetDist / segLen;
      const padPx = Math.max(10, 12 * unit);
      return {
        x: Math.max(padPx, Math.min(w - padPx, bx + dx * t)),
        y: Math.max(padPx, Math.min(h - padPx, by + dy * t)),
      };
    }
  }

  return { x: p.x * w, y: p.y * h };
}

export function resolveShapeHandleNormalizedPoint(
  shape: Pick<AnnotatorShape, "type" | "points">,
  pointIndex: number,
  w: number,
  h: number,
): Point2D {
  if (w <= 0 || h <= 0) {
    return shape.points[pointIndex] ?? { x: 0.5, y: 0.5 };
  }
  const pt = resolveShapeHandleCanvasPoint(shape, pointIndex, w, h);
  return clampPoint({ x: pt.x / w, y: pt.y / h });
}

/**
 * Generates ready-to-pull normalized vertices for 1-tap "Stamp & Adjust" shape placement
 * on mobile and desktop so users can drop a perspective block, checkpoint line, or arrow
 * in 1 tap and immediately drag corners with the 3x magnifier loupe.
 */
export function buildDefaultStampedShapePoints(
  shapeType: AnnotatorShapeType,
  anchor?: Point2D | null,
  toolId?: AnnotatorToolId,
): Point2D[] {
  const defaultAnchor: Point2D =
    shapeType === "start-block" ||
    shapeType === "stop-block" ||
    shapeType === "no-go"
      ? { x: 0.5, y: 0.64 }
      : { x: 0.5, y: 0.5 };
  const cx = Math.max(0.18, Math.min(0.82, anchor?.x ?? defaultAnchor.x));
  const cy = Math.max(0.18, Math.min(0.84, anchor?.y ?? defaultAnchor.y));

  if (toolId && isVerticalSkyLaserTool(toolId)) {
    const skyBaseY = anchor ? Math.max(0.18, Math.min(0.92, anchor.y)) : 0.72;
    return buildVerticalSkyLaserPoints({ x: cx, y: skyBaseY });
  }

  if (SHAPE_PRESETS[shapeType].isPolygon) {
    // Subtle perspective ground pad trapezoid with 4 distinct, thumb-friendly corners
    const topHalfW = 0.11;
    const botHalfW = 0.145;
    const halfH = 0.085;
    return [
      clampPoint({ x: cx - topHalfW, y: cy - halfH }),
      clampPoint({ x: cx + topHalfW, y: cy - halfH }),
      clampPoint({ x: cx + botHalfW, y: cy + halfH }),
      clampPoint({ x: cx - botHalfW, y: cy + halfH }),
    ];
  }

  if (shapeType === "arrow") {
    return [
      clampPoint({ x: cx - 0.13, y: cy + 0.05 }),
      clampPoint({ x: cx + 0.13, y: cy - 0.05 }),
    ];
  }

  // Laser checkpoint gate line
  return [
    clampPoint({ x: cx, y: cy - 0.18 }),
    clampPoint({ x: cx, y: cy + 0.18 }),
  ];
}

export interface VertexHit {
  shapeId: string;
  pointIndex: number;
  distancePx: number;
}

export function hitTestKeyframeVertex(
  normPoint: Point2D,
  keyframe: AnnotatorKeyframe | undefined,
  videoWidth: number,
  videoHeight: number,
  hitRadiusPx: number,
): VertexHit | null {
  if (!keyframe || videoWidth <= 0 || videoHeight <= 0) return null;
  const px = normPoint.x * videoWidth;
  const py = normPoint.y * videoHeight;
  let best: VertexHit | null = null;

  for (const shape of keyframe.shapes) {
    for (let i = 0; i < shape.points.length; i++) {
      const handlePt = resolveShapeHandleCanvasPoint(
        shape,
        i,
        videoWidth,
        videoHeight,
      );
      const dx = handlePt.x - px;
      const dy = handlePt.y - py;
      const dist = Math.hypot(dx, dy);
      if (dist <= hitRadiusPx && (!best || dist < best.distancePx)) {
        best = { shapeId: shape.id, pointIndex: i, distancePx: dist };
      }
    }
  }
  return best;
}

/**
 * Hit-tests the virtual midpoint handle of a 2-point straight arrow so dragging
 * it seamlessly converts the arrow into a 3-point quadratic Bezier curve.
 */
export function hitTestArrowCurveMidpoint(
  normPoint: Point2D,
  keyframe: AnnotatorKeyframe | undefined,
  videoWidth: number,
  videoHeight: number,
  hitRadiusPx: number,
): { shapeId: string; midpoint: Point2D } | null {
  if (!keyframe || videoWidth <= 0 || videoHeight <= 0) return null;
  const px = normPoint.x * videoWidth;
  const py = normPoint.y * videoHeight;

  for (let sIdx = keyframe.shapes.length - 1; sIdx >= 0; sIdx--) {
    const shape = keyframe.shapes[sIdx];
    if (shape.type !== "arrow" || shape.points.length !== 2) continue;
    const mid: Point2D = {
      x: (shape.points[0].x + shape.points[1].x) / 2,
      y: (shape.points[0].y + shape.points[1].y) / 2,
    };
    const dist = Math.hypot(mid.x * videoWidth - px, mid.y * videoHeight - py);
    if (dist <= hitRadiusPx) {
      return { shapeId: shape.id, midpoint: mid };
    }
  }
  return null;
}

function pointToSegmentDistancePx(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function projectPointOnSegmentNorm(
  p: Point2D,
  a: Point2D,
  b: Point2D,
): Point2D {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) return a;
  const t = Math.max(0.05, Math.min(0.95, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return clampPoint({ x: a.x + t * dx, y: a.y + t * dy });
}

export function hitTestPolygonEdgeForInsert(
  normPoint: Point2D,
  keyframe: AnnotatorKeyframe | undefined,
  videoWidth: number,
  videoHeight: number,
  thresholdPx: number,
): { shapeId: string; insertIndex: number; point: Point2D } | null {
  if (!keyframe || videoWidth <= 0 || videoHeight <= 0) return null;
  const px = normPoint.x * videoWidth;
  const py = normPoint.y * videoHeight;
  let best: { shapeId: string; insertIndex: number; point: Point2D; dist: number } | null = null;

  for (let sIdx = keyframe.shapes.length - 1; sIdx >= 0; sIdx--) {
    const shape = keyframe.shapes[sIdx];
    const isPoly = SHAPE_PRESETS[shape.type].isPolygon && shape.points.length >= 3;
    const isLaser = shape.type === "laser" && shape.points.length >= 2;
    if (!isPoly && !isLaser) continue;

    const edgeCount = isPoly ? shape.points.length : shape.points.length - 1;
    for (let i = 0; i < edgeCount; i++) {
      const a = shape.points[i];
      const b = shape.points[(i + 1) % shape.points.length];
      const dist = pointToSegmentDistancePx(
        px,
        py,
        a.x * videoWidth,
        a.y * videoHeight,
        b.x * videoWidth,
        b.y * videoHeight,
      );
      if (dist <= thresholdPx && (!best || dist < best.dist)) {
        best = {
          shapeId: shape.id,
          insertIndex: i + 1,
          point: projectPointOnSegmentNorm(normPoint, a, b),
          dist,
        };
      }
    }
  }

  return best
    ? { shapeId: best.shapeId, insertIndex: best.insertIndex, point: best.point }
    : null;
}

export function insertShapeVertex(
  shape: AnnotatorShape,
  insertIndex: number,
  point: Point2D,
): AnnotatorShape {
  const idx = Math.max(0, Math.min(shape.points.length, insertIndex));
  const next = [...shape.points];
  next.splice(idx, 0, clampPoint(point));
  return { ...shape, points: next };
}

function isPointInPolygonPx(
  px: number,
  py: number,
  poly: Array<{ x: number; y: number }>,
): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Hit-tests the body/segments of shapes in a keyframe so admins can drag an
 * entire laser line, curved/straight arrow, or block without moving corners one by one.
 */
export function hitTestKeyframeShapeBody(
  normPoint: Point2D,
  keyframe: AnnotatorKeyframe | undefined,
  videoWidth: number,
  videoHeight: number,
  segmentThresholdPx: number,
): string | null {
  if (!keyframe || videoWidth <= 0 || videoHeight <= 0) return null;
  const px = normPoint.x * videoWidth;
  const py = normPoint.y * videoHeight;

  for (let sIdx = keyframe.shapes.length - 1; sIdx >= 0; sIdx--) {
    const shape = keyframe.shapes[sIdx];
    const pts = shape.points.map((p) => ({ x: p.x * videoWidth, y: p.y * videoHeight }));
    if (pts.length < 2) continue;

    // Curved 3-point arrow hit test via sampled curve segments
    if (shape.type === "arrow" && pts.length === 3) {
      const steps = 12;
      let prev = pts[0];
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        const u = 1 - t;
        const curr = {
          x: u * u * pts[0].x + 2 * u * t * pts[1].x + t * t * pts[2].x,
          y: u * u * pts[0].y + 2 * u * t * pts[1].y + t * t * pts[2].y,
        };
        if (
          pointToSegmentDistancePx(px, py, prev.x, prev.y, curr.x, curr.y) <=
          segmentThresholdPx
        ) {
          return shape.id;
        }
        prev = curr;
      }
      continue;
    }

    const isPoly = SHAPE_PRESETS[shape.type].isPolygon && pts.length >= 3;
    if (isPoly && isPointInPolygonPx(px, py, pts)) {
      return shape.id;
    }

    const edgeCount = isPoly ? pts.length : pts.length - 1;
    for (let i = 0; i < edgeCount; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if (pointToSegmentDistancePx(px, py, a.x, a.y, b.x, b.y) <= segmentThresholdPx) {
        return shape.id;
      }
    }
  }
  return null;
}

export function isNearFirstPoint(
  normPoint: Point2D,
  points: Point2D[],
  videoWidth: number,
  videoHeight: number,
  thresholdPx: number,
): boolean {
  if (points.length < 3 || videoWidth <= 0 || videoHeight <= 0) return false;
  const first = points[0];
  const dist = Math.hypot(
    (normPoint.x - first.x) * videoWidth,
    (normPoint.y - first.y) * videoHeight,
  );
  return dist <= thresholdPx;
}

export function getMaskBrushWidthPx(
  radiusScale: number,
  w: number,
  h: number,
): number {
  const unit = Math.max(0.65, Math.min(w, h) / 720);
  return Math.max(8, (radiusScale || 4) * 5.2 * unit);
}

/**
 * Parses either v2 (`keyframes`) or legacy v1 (`annotations`) JSON payloads.
 */
export function parseAnnotatorProject(raw: unknown): AnnotatorProjectV2 | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;

  const rawFps = Number(obj.fps);
  const fps: 24 | 30 | 60 = rawFps === 24 ? 24 : rawFps === 30 ? 30 : 60;
  const defaultFreezeDuration =
    typeof obj.defaultFreezeDuration === "number" && obj.defaultFreezeDuration >= 0
      ? obj.defaultFreezeDuration
      : DEFAULT_FREEZE_DURATION;

  // V2 payload
  if (Array.isArray(obj.keyframes)) {
    const keyframes: AnnotatorKeyframe[] = [];
    for (const rawKf of obj.keyframes) {
      if (!rawKf || typeof rawKf !== "object") continue;
      const k = rawKf as Record<string, unknown>;
      const time = Number(k.time);
      if (!Number.isFinite(time) || time < 0) continue;

      const rawShapes = Array.isArray(k.shapes) ? k.shapes : [];
      const shapes: AnnotatorShape[] = [];
      for (const rawShape of rawShapes) {
        if (!rawShape || typeof rawShape !== "object") continue;
        const s = rawShape as Record<string, unknown>;
        const type = normalizeShapeType(s.type);
        const points = sanitizePoints(s.points);
        if (points.length < 2) continue;
        shapes.push({
          id: typeof s.id === "string" && s.id ? s.id : makeId("sh"),
          type,
          points,
          color:
            typeof s.color === "string" && /^#[0-9a-fA-F]{6}$/.test(s.color)
              ? s.color
              : SHAPE_PRESETS[type].color,
          strokeScale: clampStrokeScale(Number(s.strokeScale ?? s.lineWidth ?? 4)),
        });
      }

      const rawMasks = Array.isArray(k.masks) ? k.masks : [];
      const masks: AnnotatorMask[] = [];
      for (const rawMask of rawMasks) {
        if (!rawMask || typeof rawMask !== "object") continue;
        const m = rawMask as Record<string, unknown>;
        const points = sanitizePoints(m.points);
        const mode: "brush" | "polygon" =
          m.mode === "polygon" ? "polygon" : "brush";
        if (mode === "polygon" ? points.length < 3 : points.length < 1) continue;
        masks.push({
          id: typeof m.id === "string" && m.id ? m.id : makeId("mk"),
          points,
          radiusScale: Math.max(1, Math.min(16, Number(m.radiusScale) || 4)),
          ...(mode === "polygon" ? { mode } : {}),
          ...(m.restore === true ? { restore: true } : {}),
        });
      }

      keyframes.push({
        id: typeof k.id === "string" && k.id ? k.id : makeId("kf"),
        time,
        freezeDuration:
          Number.isFinite(Number(k.freezeDuration)) && Number(k.freezeDuration) >= 0
            ? Number(k.freezeDuration)
            : defaultFreezeDuration,
        label: typeof k.label === "string" ? k.label.slice(0, 24) : "CP",
        note: typeof k.note === "string" ? k.note.slice(0, 64) : "",
        shapes,
        ...(masks.length > 0 ? { masks } : {}),
      });
    }

    const trimStart =
      typeof obj.trimStart === "number" && Number.isFinite(obj.trimStart) && obj.trimStart >= 0
        ? obj.trimStart
        : 0;
    const trimEnd =
      typeof obj.trimEnd === "number" && Number.isFinite(obj.trimEnd) && obj.trimEnd > 0
        ? obj.trimEnd
        : null;

    return {
      version: 2,
      courseName: typeof obj.courseName === "string" ? obj.courseName : "",
      sourceFilename:
        typeof obj.sourceFilename === "string"
          ? obj.sourceFilename
          : typeof obj.source === "string"
            ? obj.source
            : "video.mp4",
      fps,
      defaultFreezeDuration,
      showHudOverlay: obj.showHudOverlay !== false,
      keyframes: sortKeyframes(keyframes),
      updatedAt:
        typeof obj.updatedAt === "string" ? obj.updatedAt : new Date().toISOString(),
      trimStart,
      trimEnd,
      autoCaptions: obj.autoCaptions !== false,
      showLiveTimer: obj.showLiveTimer === true,
      freezeSfx: obj.freezeSfx !== false,
      ...(typeof obj.verticalSafeHud === "boolean"
        ? { verticalSafeHud: obj.verticalSafeHud }
        : {}),
    };
  }

  return null;
}

function normalizeShapeType(v: unknown): AnnotatorShapeType {
  if (
    v === "start-block" ||
    v === "laser" ||
    v === "arrow" ||
    v === "no-go" ||
    v === "stop-block"
  ) {
    return v;
  }
  if (v === "touch-cp") return "start-block";
  return "laser";
}

function clampStrokeScale(v: number): number {
  if (!Number.isFinite(v)) return 4;
  return Math.max(1, Math.min(10, Math.round(v)));
}

function sanitizePoints(raw: unknown): Point2D[] {
  if (!Array.isArray(raw)) return [];
  const pts: Point2D[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const x = Number((item as Record<string, unknown>).x);
    const y = Number((item as Record<string, unknown>).y);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      pts.push(clampPoint({ x, y }));
    }
  }
  return pts;
}

export function slugifyFilenamePart(input: string, fallback = "asr_course"): string {
  const cleaned = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || fallback;
}

/**
 * Computes eased animation envelope (`0..1`) for a freeze frame at `elapsedSec`
 * within `freezeDurationSec` (fast 140ms snap-in, steady hold, crisp 70ms snap-out).
 */
export function computeFreezeAnimState(
  elapsedSec: number,
  freezeDurationSec: number,
): { intro: number; outro: number; combined: number } {
  if (freezeDurationSec <= 0.05) {
    return { intro: 1, outro: 1, combined: 1 };
  }
  const introDur = Math.min(FREEZE_INTRO_SEC, freezeDurationSec * 0.35);
  const outroDur = Math.min(FREEZE_OUTRO_SEC, freezeDurationSec * 0.2);

  const rawIn = introDur > 0 ? Math.max(0, Math.min(1, elapsedSec / introDur)) : 1;
  const intro = 1 - Math.pow(1 - rawIn, 3); // easeOutCubic

  const rem = freezeDurationSec - elapsedSec;
  const rawOut = outroDur > 0 ? Math.max(0, Math.min(1, rem / outroDur)) : 1;
  const outro = rawOut * rawOut * (3 - 2 * rawOut); // smoothstep

  return { intro, outro, combined: Math.min(intro, outro) };
}

// Module-scoped reusable offscreen canvases for non-destructive occlusion mask compositing
let sharedShapesCanvas: HTMLCanvasElement | null = null;
let sharedMaskAlphaCanvas: HTMLCanvasElement | null = null;

function getOffscreenCanvasPair(
  w: number,
  h: number,
): { shapes: HTMLCanvasElement; maskAlpha: HTMLCanvasElement } | null {
  if (typeof document === "undefined") return null;
  if (!sharedShapesCanvas) sharedShapesCanvas = document.createElement("canvas");
  if (!sharedMaskAlphaCanvas)
    sharedMaskAlphaCanvas = document.createElement("canvas");

  if (sharedShapesCanvas.width !== w || sharedShapesCanvas.height !== h) {
    sharedShapesCanvas.width = w;
    sharedShapesCanvas.height = h;
  }
  if (sharedMaskAlphaCanvas.width !== w || sharedMaskAlphaCanvas.height !== h) {
    sharedMaskAlphaCanvas.width = w;
    sharedMaskAlphaCanvas.height = h;
  }
  return { shapes: sharedShapesCanvas, maskAlpha: sharedMaskAlphaCanvas };
}

function renderMaskAlphaLayer(
  maskCtx: CanvasRenderingContext2D,
  masks: AnnotatorMask[],
  w: number,
  h: number,
): void {
  maskCtx.clearRect(0, 0, w, h);
  if (masks.length === 0) return;
  const unit = Math.max(0.65, Math.min(w, h) / 720);

  maskCtx.save();
  maskCtx.lineCap = "round";
  maskCtx.lineJoin = "round";

  for (const mask of masks) {
    if (mask.points.length === 0) continue;
    maskCtx.globalCompositeOperation = mask.restore
      ? "destination-out"
      : "source-over";
    maskCtx.strokeStyle = "#ffffff";
    maskCtx.fillStyle = "#ffffff";
    maskCtx.shadowColor = "#ffffff";
    maskCtx.shadowBlur = 2.4 * unit;

    if (mask.mode === "polygon" && mask.points.length >= 3) {
      maskCtx.beginPath();
      maskCtx.moveTo(mask.points[0].x * w, mask.points[0].y * h);
      for (let i = 1; i < mask.points.length; i++) {
        maskCtx.lineTo(mask.points[i].x * w, mask.points[i].y * h);
      }
      maskCtx.closePath();
      maskCtx.fill();
    } else {
      const brushW = getMaskBrushWidthPx(mask.radiusScale, w, h);
      if (mask.points.length === 1) {
        maskCtx.beginPath();
        maskCtx.arc(
          mask.points[0].x * w,
          mask.points[0].y * h,
          brushW / 2,
          0,
          Math.PI * 2,
        );
        maskCtx.fill();
      } else {
        maskCtx.beginPath();
        maskCtx.moveTo(mask.points[0].x * w, mask.points[0].y * h);
        for (let i = 1; i < mask.points.length; i++) {
          maskCtx.lineTo(mask.points[i].x * w, mask.points[i].y * h);
        }
        maskCtx.lineWidth = brushW;
        maskCtx.stroke();
      }
    }
  }
  maskCtx.restore();
}

export function renderFreezeBackdropScrim(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  strength = 1,
): void {
  if (strength <= 0.01) return;
  ctx.save();
  const baseDim = 0.13 * strength;
  ctx.fillStyle = `rgba(4, 6, 10, ${baseDim.toFixed(3)})`;
  ctx.fillRect(0, 0, w, h);

  const cx = w * 0.5;
  const cy = h * 0.5;
  const innerR = Math.min(w, h) * 0.28;
  const outerR = Math.hypot(cx, cy);
  const grad = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
  grad.addColorStop(0, "rgba(0, 0, 0, 0)");
  grad.addColorStop(1, `rgba(0, 0, 0, ${(0.24 * strength).toFixed(3)})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

export function renderShapeHandlesToCanvas(
  ctx: CanvasRenderingContext2D,
  shape: AnnotatorShape,
  w: number,
  h: number,
  hoveredPointIndex?: number | null,
  isSelected?: boolean,
  hoveredArrowMid?: boolean,
): void {
  const unit = Math.max(0.65, Math.min(w, h) / 720);
  const baseR = Math.max(3.2, 3.8 * unit);
  ctx.save();

  const skyLaser = isSkyLaserShape(shape);

  shape.points.forEach((_p, idx) => {
    const isHovered = hoveredPointIndex === idx;
    const isControlPt =
      shape.type === "arrow" && shape.points.length === 3 && idx === 1;
    const isSkyTiltPt = skyLaser && idx === 1;
    const r = isHovered
      ? baseR * 1.48
      : isControlPt
        ? isSelected
          ? baseR * 0.92
          : baseR * 0.78
        : isSkyTiltPt
          ? isSelected
            ? baseR * 1.18
            : baseR * 0.95
          : isSelected
            ? baseR
            : baseR * 0.82;
    const handlePt = resolveShapeHandleCanvasPoint(shape, idx, w, h);
    const px = handlePt.x;
    const py = handlePt.y;

    if (isControlPt) {
      // Subtle diamond control handle for curved arrow bend point
      ctx.beginPath();
      ctx.moveTo(px, py - r * 1.2);
      ctx.lineTo(px + r * 1.2, py);
      ctx.lineTo(px, py + r * 1.2);
      ctx.lineTo(px - r * 1.2, py);
      ctx.closePath();
      ctx.fillStyle = isHovered
        ? "#ffffff"
        : hexWithAlpha("#38bdf8", isSelected ? 0.74 : 0.42);
      ctx.fill();
      ctx.strokeStyle = "rgba(9, 9, 11, 0.68)";
      ctx.lineWidth = 1.15 * unit;
      ctx.stroke();
    } else if (isSkyTiltPt) {
      // Distinct mid-beam annular pivot handle for adjusting wide-angle / camera-tilt laser angle
      ctx.beginPath();
      ctx.arc(px, py, r * 1.15, 0, Math.PI * 2);
      ctx.fillStyle = isHovered ? "#ffffff" : "rgba(9, 9, 11, 0.86)";
      ctx.fill();
      ctx.strokeStyle = isHovered
        ? "rgba(9, 9, 11, 0.92)"
        : "rgba(0, 0, 0, 0.88)";
      ctx.lineWidth = 2.6 * unit;
      ctx.stroke();
      ctx.strokeStyle = isHovered
        ? shape.color
        : hexWithAlpha(shape.color, isSelected ? 0.95 : 0.72);
      ctx.lineWidth = 1.6 * unit;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(px, py, Math.max(1.4, r * 0.36), 0, Math.PI * 2);
      ctx.fillStyle = isHovered ? "#09090b" : "#ffffff";
      ctx.fill();
    } else if (isHovered) {
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.strokeStyle = "rgba(9, 9, 11, 0.85)";
      ctx.lineWidth = 2.6 * unit;
      ctx.stroke();
      ctx.strokeStyle = shape.color;
      ctx.lineWidth = 1.5 * unit;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = hexWithAlpha(shape.color, isSelected ? 0.72 : 0.42);
      ctx.fill();
      ctx.strokeStyle = isSelected
        ? "rgba(255, 255, 255, 0.85)"
        : "rgba(9, 9, 11, 0.62)";
      ctx.lineWidth = (isSelected ? 1.35 : 1.1) * unit;
      ctx.stroke();
    }
  });

  // Subtle virtual bend-handle diamond on 2-point straight arrows
  if (shape.type === "arrow" && shape.points.length === 2) {
    const mx = ((shape.points[0].x + shape.points[1].x) / 2) * w;
    const my = ((shape.points[0].y + shape.points[1].y) / 2) * h;
    const dr = hoveredArrowMid ? baseR * 1.15 : baseR * 0.68;
    ctx.beginPath();
    ctx.moveTo(mx, my - dr);
    ctx.lineTo(mx + dr, my);
    ctx.lineTo(mx, my + dr);
    ctx.lineTo(mx - dr, my);
    ctx.closePath();
    ctx.fillStyle = hoveredArrowMid ? "#ffffff" : "rgba(9, 9, 11, 0.42)";
    ctx.fill();
    ctx.strokeStyle = hoveredArrowMid
      ? "#38bdf8"
      : isSelected
        ? "rgba(56, 189, 248, 0.72)"
        : "rgba(255, 255, 255, 0.32)";
    ctx.lineWidth = (hoveredArrowMid ? 1.5 : 1.05) * unit;
    ctx.stroke();
  }

  ctx.restore();
}

function interpolatePolyline(
  pts: Array<{ x: number; y: number }>,
  fraction: number,
): Array<{ x: number; y: number }> {
  if (fraction >= 0.999 || pts.length < 2) return pts;
  const clamped = Math.max(0.02, Math.min(1, fraction));
  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const l = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    segLens.push(l);
    totalLen += l;
  }
  if (totalLen <= 1e-4) return pts;

  let target = totalLen * clamped;
  const out: Array<{ x: number; y: number }> = [pts[0]];
  for (let i = 0; i < segLens.length; i++) {
    const l = segLens[i];
    if (target >= l) {
      out.push(pts[i + 1]);
      target -= l;
    } else {
      const t = l > 0 ? target / l : 0;
      out.push({
        x: pts[i].x + (pts[i + 1].x - pts[i].x) * t,
        y: pts[i].y + (pts[i + 1].y - pts[i].y) * t,
      });
      break;
    }
  }
  return out;
}

export function renderShapeToCanvas(
  ctx: CanvasRenderingContext2D,
  shape: AnnotatorShape,
  w: number,
  h: number,
  options?: {
    showHandles?: boolean;
    hoveredPointIndex?: number | null;
    hoveredArrowMid?: boolean;
    isSelected?: boolean;
    /** 0..1 intro draw-on progress (default 1 = fully drawn) */
    animProgress?: number;
    /** 0..1 alpha/outro multiplier (default 1) */
    opacity?: number;
  },
): void {
  if (shape.points.length < 2) return;
  const unit = Math.max(0.65, Math.min(w, h) / 720);
  const strokeW = Math.max(2, (shape.strokeScale || 4) * 1.35 * unit);
  const outerCasingW = strokeW + 3.6 * unit;
  const animProgress = Math.max(0, Math.min(1, options?.animProgress ?? 1));
  const opacity = Math.max(0, Math.min(1, options?.opacity ?? 1));

  const bleedPx = Math.ceil(outerCasingW + 18 * unit);
  const skyRay = isSkyLaserShape(shape);
  const pts = shape.points.map((p, idx, arr) => {
    if (skyRay && idx === 1) {
      const bx = arr[0].x * w;
      const by = arr[0].y * h;
      const tx = p.x * w;
      const ty = p.y * h;
      const dx = tx - bx;
      const dy = ty - by;
      const len = Math.hypot(dx, dy);
      if (len > 1e-3) {
        return {
          x: tx + (dx / len) * bleedPx,
          y: ty + (dy / len) * bleedPx,
        };
      }
      return { x: tx, y: -bleedPx };
    }
    return { x: p.x * w, y: p.y * h };
  });

  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (shape.type === "arrow") {
    const isCurved = pts.length === 3;
    const start = pts[0];
    const ctrl = isCurved
      ? pts[1]
      : { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
    const end = pts[pts.length - 1];

    // Sample curve up to animProgress for crisp draw-on
    const sampleCount = 24;
    const maxStep = Math.max(2, Math.round(sampleCount * animProgress));
    const sampled: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= maxStep; i++) {
      const t = (i / sampleCount);
      const u = 1 - t;
      sampled.push({
        x: u * u * start.x + 2 * u * t * ctrl.x + t * t * end.x,
        y: u * u * start.y + 2 * u * t * ctrl.y + t * t * end.y,
      });
    }

    const tip = sampled[sampled.length - 1];
    const prevSample = sampled[Math.max(0, sampled.length - 2)];
    const angle = Math.atan2(tip.y - prevSample.y, tip.x - prevSample.x);
    const headLen = Math.max(17 * unit, strokeW * 3.8) * Math.min(1, animProgress * 1.4);

    // Trim shaft slightly before arrowhead tip
    const shaftPts = sampled.slice(0, -1);
    const shaftEnd = {
      x: tip.x - Math.cos(angle) * (headLen * 0.55),
      y: tip.y - Math.sin(angle) * (headLen * 0.55),
    };
    shaftPts.push(shaftEnd);

    const strokeShaft = () => {
      ctx.beginPath();
      ctx.moveTo(shaftPts[0].x, shaftPts[0].y);
      for (let i = 1; i < shaftPts.length; i++) {
        ctx.lineTo(shaftPts[i].x, shaftPts[i].y);
      }
      ctx.stroke();
    };

    // 1. Dark contrast casing
    ctx.strokeStyle = "rgba(0, 0, 0, 0.8)";
    ctx.lineWidth = outerCasingW;
    strokeShaft();

    // 2. Main colored glow beam
    ctx.strokeStyle = shape.color;
    ctx.lineWidth = strokeW;
    ctx.shadowBlur = 12 * unit;
    ctx.shadowColor = shape.color;
    strokeShaft();
    ctx.shadowBlur = 0;

    // 3. Hot inner core
    ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
    ctx.lineWidth = Math.max(1.2, strokeW * 0.3);
    strokeShaft();

    // Arrowhead
    if (headLen > 4) {
      const leftX = tip.x - headLen * Math.cos(angle - Math.PI / 6);
      const leftY = tip.y - headLen * Math.sin(angle - Math.PI / 6);
      const rightX = tip.x - headLen * Math.cos(angle + Math.PI / 6);
      const rightY = tip.y - headLen * Math.sin(angle + Math.PI / 6);

      ctx.beginPath();
      ctx.moveTo(tip.x, tip.y);
      ctx.lineTo(leftX, leftY);
      ctx.lineTo(rightX, rightY);
      ctx.closePath();
      ctx.strokeStyle = "rgba(0, 0, 0, 0.85)";
      ctx.lineWidth = 3 * unit;
      ctx.stroke();
      ctx.fillStyle = shape.color;
      ctx.fill();
    }
  } else if (shape.type === "laser" || pts.length < 3) {
    const drawPts = interpolatePolyline(pts, animProgress);

    const tracePath = () => {
      ctx.beginPath();
      ctx.moveTo(drawPts[0].x, drawPts[0].y);
      for (let i = 1; i < drawPts.length; i++) ctx.lineTo(drawPts[i].x, drawPts[i].y);
    };

    // Pass 1: Dark high-contrast casing so yellow/red pop on sunlit concrete
    tracePath();
    ctx.strokeStyle = "rgba(0, 0, 0, 0.78)";
    ctx.lineWidth = outerCasingW + 1.2 * unit;
    ctx.stroke();

    // Pass 2: Wide ambient neon aura
    tracePath();
    ctx.strokeStyle = hexWithAlpha(shape.color, 0.42);
    ctx.lineWidth = strokeW * 2.1;
    ctx.shadowBlur = 18 * unit;
    ctx.shadowColor = shape.color;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Pass 3: Primary laser beam
    tracePath();
    ctx.strokeStyle = shape.color;
    ctx.lineWidth = strokeW;
    ctx.shadowBlur = 12 * unit;
    ctx.shadowColor = shape.color;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Pass 4: Crisp white hot-core inside the beam
    tracePath();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.88)";
    ctx.lineWidth = Math.max(1.4, strokeW * 0.34);
    ctx.stroke();

    // Subtle flush endpoint micro-caps (skipped for endpoints extending out of any frame boundary)
    const endCapR = Math.max(1.7 * unit, strokeW * 0.34);
    const caps = [drawPts[0], drawPts[drawPts.length - 1]];
    for (const cap of caps) {
      if (cap.x < 0 || cap.x > w || cap.y < 0 || cap.y > h) continue;
      ctx.beginPath();
      ctx.arc(cap.x, cap.y, endCapR, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 255, 255, 0.52)";
      ctx.fill();
      ctx.strokeStyle = hexWithAlpha(shape.color, 0.45);
      ctx.lineWidth = Math.max(0.8, 0.95 * unit);
      ctx.stroke();
    }
  } else {
    // Polygons: Start Block, Stop Block, No-Go Zone
    const tracePoly = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
    };

    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    // Subtle AR surface gradient fill
    tracePoly();
    const fillAlpha = (shape.type === "no-go" ? 0.2 : 0.3) * animProgress;
    const grad = ctx.createLinearGradient(minX, minY, maxX, maxY);
    grad.addColorStop(0, hexWithAlpha(shape.color, fillAlpha * 1.15));
    grad.addColorStop(1, hexWithAlpha(shape.color, fillAlpha * 0.65));
    ctx.fillStyle = grad;
    ctx.fill();

    // Clipped 45-degree architectural diagonal hazard stripes inside No-Go zones
    if (shape.type === "no-go") {
      ctx.save();
      tracePoly();
      ctx.clip();
      const spacing = Math.max(14 * unit, strokeW * 3.2);
      const stripeW = Math.max(4 * unit, strokeW * 0.85);
      const span = maxX - minX + (maxY - minY);
      ctx.strokeStyle = hexWithAlpha(shape.color, 0.42 * animProgress);
      ctx.lineWidth = stripeW;
      ctx.beginPath();
      for (let d = -span; d <= span; d += spacing) {
        ctx.moveTo(minX + d, maxY + 12);
        ctx.lineTo(minX + d + (maxY - minY) + 24, minY - 12);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Animated perimeter trace during intro
    const closedLoop = [...pts, pts[0]];
    const perimPts = interpolatePolyline(closedLoop, animProgress);

    const tracePerim = () => {
      ctx.beginPath();
      ctx.moveTo(perimPts[0].x, perimPts[0].y);
      for (let i = 1; i < perimPts.length; i++) {
        ctx.lineTo(perimPts[i].x, perimPts[i].y);
      }
      if (animProgress >= 0.999) ctx.closePath();
    };

    if (shape.type === "no-go") {
      ctx.setLineDash([12 * unit, 8 * unit]);
    }

    // Dark outer casing
    tracePerim();
    ctx.strokeStyle = "rgba(0, 0, 0, 0.78)";
    ctx.lineWidth = outerCasingW;
    ctx.stroke();

    // Primary neon border
    tracePerim();
    ctx.strokeStyle = shape.color;
    ctx.lineWidth = strokeW;
    ctx.shadowBlur = 12 * unit;
    ctx.shadowColor = shape.color;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Crisp inner highlight on Start/Stop blocks
    if (shape.type !== "no-go") {
      tracePerim();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
      ctx.lineWidth = Math.max(1, strokeW * 0.25);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Subtle corner registration micro-dots on Start/Stop blocks
    if (shape.type !== "no-go" && animProgress > 0.65) {
      const tickR = Math.max(1.4 * unit, strokeW * 0.24);
      for (const p of pts) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, tickR, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255, 255, 255, 0.34)";
        ctx.fill();
      }
    }
  }

  ctx.restore();

  if (options?.showHandles) {
    renderShapeHandlesToCanvas(
      ctx,
      shape,
      w,
      h,
      options.hoveredPointIndex,
      options.isSelected,
      options.hoveredArrowMid,
    );
  }
}

export function renderHudBannerToCanvas(
  ctx: CanvasRenderingContext2D,
  keyframe: AnnotatorKeyframe,
  w: number,
  h: number,
  courseName?: string,
  options?: {
    allKeyframes?: AnnotatorKeyframe[];
    animProgress?: number;
    opacity?: number;
    verticalSafeHud?: boolean;
    /** When true, skips drawing top-left course pill because Live Timer header already shows it */
    hideTopCoursePill?: boolean;
  },
): void {
  const label = keyframe.label.trim().toUpperCase();
  const note = keyframe.note.trim().toUpperCase();
  const rawTokens = splitRuleCaptionTokens(note);
  const labelCanon = canonicalizeRuleToken(label);
  const displayTokens = label
    ? rawTokens.filter((t) => canonicalizeRuleToken(t) !== labelCanon)
    : rawTokens;
  const hasNotes = displayTokens.length > 0;
  if (!label && !hasNotes) return;

  const animProgress = Math.max(0, Math.min(1, options?.animProgress ?? 1));
  const opacity = Math.max(0, Math.min(1, options?.opacity ?? 1));
  const isPortrait = h > w;
  const verticalSafe = options?.verticalSafeHud ?? isPortrait;

  const unit = Math.max(0.65, Math.min(w, h) / 720);
  const laserAccents = getKeyframeLaserAccents(keyframe);
  const isDualGate = laserAccents.length >= 2;
  const baseAccent = getKeyframeAccentColor(keyframe);
  const inferredAccent =
    baseAccent !== "#ffffff"
      ? baseAccent
      : getRuleTokenAccentColor(label) ||
        (displayTokens.length === 1
          ? getRuleTokenAccentColor(displayTokens[0])
          : null) ||
        "#ffffff";

  const coloredTokenCount = displayTokens.filter(
    (t) => getRuleTokenAccentColor(t) !== null,
  ).length;
  const showPerTokenHighlight =
    isDualGate ||
    coloredTokenCount >= 2 ||
    displayTokens.some((t) => {
      const ta = getRuleTokenAccentColor(t);
      return ta !== null && ta !== inferredAccent;
    });

  const accentStripeW = Math.max(4, Math.round(5.5 * unit));
  const padX = Math.round(16 * unit);
  const padY = Math.round(11 * unit);
  const margin = Math.round(24 * unit);
  const bottomSafeOffset =
    verticalSafe && isPortrait ? Math.round(h * 0.145) : margin;
  const badgeFontSize = Math.round(21 * unit);
  let noteFontSize = Math.round(18 * unit);

  const displayFont = '"Space Grotesk", system-ui, -apple-system, sans-serif';
  const monoFont = '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace';

  ctx.save();
  ctx.globalAlpha = opacity;

  ctx.font = `800 ${badgeFontSize}px ${displayFont}`;
  const labelTextW = label ? ctx.measureText(label).width : 0;

  const maxBarW = w - margin * 2;
  const dividerGap = Math.round(13 * unit);
  const dividerW = Math.max(1, Math.round(1.25 * unit));
  const indicatorW = Math.max(3.5, Math.round(4.2 * unit));
  const indicatorGap = Math.round(7 * unit);
  const tokenItemGap = Math.round(16 * unit);
  const dotSepText = "·";

  const leftPrefixW = label
    ? accentStripeW +
      padX +
      labelTextW +
      (hasNotes ? dividerGap * 2 + dividerW : padX)
    : accentStripeW + padX;

  const measureTokensRow = (fontSize: number): number => {
    if (!hasNotes) return 0;
    ctx.font = `700 ${fontSize}px ${displayFont}`;
    const dotW = ctx.measureText(dotSepText).width;
    let total = 0;
    displayTokens.forEach((tok, idx) => {
      const tokAccent = getRuleTokenAccentColor(tok);
      const hasPill = Boolean(tokAccent && showPerTokenHighlight);
      if (idx > 0) {
        total += hasPill ? tokenItemGap : dotW + Math.round(14 * unit);
      }
      if (hasPill) {
        total += indicatorW + indicatorGap;
      }
      total += ctx.measureText(tok).width;
    });
    return total;
  };

  let noteRowW = measureTokensRow(noteFontSize);
  const maxNotesAvailW = Math.max(80, maxBarW - leftPrefixW - padX);
  if (noteRowW > maxNotesAvailW && noteRowW > 0) {
    const scaleDown = Math.max(0.68, maxNotesAvailW / noteRowW);
    noteFontSize = Math.max(
      Math.round(12 * unit),
      Math.floor(noteFontSize * scaleDown),
    );
    noteRowW = measureTokensRow(noteFontSize);
  }

  const sortedAll = options?.allKeyframes
    ? sortKeyframes(options.allKeyframes).filter(
        (k) => k.shapes.length > 0 || k.note.trim().length > 0,
      )
    : [];
  const activeIdx = sortedAll.findIndex((k) => k.id === keyframe.id);
  const showProgressRail = sortedAll.length >= 2 && activeIdx >= 0;

  const mainRowH = Math.round(
    Math.max(badgeFontSize, noteFontSize) + padY * 2.0,
  );
  const railH = showProgressRail ? Math.round(18 * unit) : 0;
  const barH = mainRowH + railH;

  const minRailW = showProgressRail
    ? Math.min(
        maxBarW,
        accentStripeW + sortedAll.length * 30 * unit + padX * 2,
      )
    : 0;
  const contentW = hasNotes ? leftPrefixW + noteRowW + padX : leftPrefixW;
  const barW = Math.min(maxBarW, Math.max(minRailW, contentW));

  const slideOffset = Math.round((1 - animProgress) * 18 * unit);
  const x = margin - slideOffset;
  const y = h - bottomSafeOffset - barH;
  const radius = Math.round(6 * unit);

  // Subtle horizontal clip-wipe on entrance
  if (animProgress < 0.999) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(
      margin - 4,
      y - 4,
      (barW + 8) * Math.max(0.08, animProgress),
      barH + 8,
    );
    ctx.clip();
  }

  // Sleek obsidian-black HUD card backdrop with grounded drop shadow
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.52)";
  ctx.shadowBlur = Math.round(14 * unit);
  ctx.shadowOffsetY = Math.round(3 * unit);
  ctx.fillStyle = "rgba(6, 7, 10, 0.94)";
  roundRectPath(ctx, x, y, barW, barH, radius);
  ctx.fill();
  ctx.restore();

  // Flush left color highlight bar clipped cleanly inside the black shape
  ctx.save();
  roundRectPath(ctx, x, y, barW, barH, radius);
  ctx.clip();
  if (isDualGate) {
    const sliceH = barH / laserAccents.length;
    for (let aIdx = 0; aIdx < laserAccents.length; aIdx++) {
      const sy = y + aIdx * sliceH;
      const sh = aIdx === laserAccents.length - 1 ? y + barH - sy : sliceH;
      ctx.fillStyle = laserAccents[aIdx];
      ctx.fillRect(x, sy, accentStripeW, sh);
    }
  } else {
    ctx.fillStyle = inferredAccent;
    ctx.fillRect(x, y, accentStripeW, barH);
  }
  ctx.restore();

  // Pure stark white title/badge text on black background
  if (label) {
    const labelX = x + accentStripeW + padX;
    const maxLabelAvailW = Math.max(24, barW - accentStripeW - padX * 2);
    ctx.fillStyle = "#ffffff";
    ctx.font = `800 ${badgeFontSize}px ${displayFont}`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(
      label,
      labelX,
      y + mainRowH / 2 + unit * 0.5,
      hasNotes ? Math.min(labelTextW + 2, maxLabelAvailW) : maxLabelAvailW,
    );

    if (hasNotes) {
      const divX = labelX + labelTextW + dividerGap;
      if (divX < x + barW - padX) {
        ctx.fillStyle = "rgba(255, 255, 255, 0.18)";
        ctx.fillRect(
          divX,
          y + Math.round(padY * 0.8),
          dividerW,
          Math.max(8, mainRowH - Math.round(padY * 1.6)),
        );
      }
    }
  }

  if (showProgressRail) {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.10)";
    ctx.lineWidth = Math.max(1, unit);
    ctx.beginPath();
    ctx.moveTo(x + accentStripeW, y + mainRowH);
    ctx.lineTo(x + barW - 1, y + mainRowH);
    ctx.stroke();
  }

  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  ctx.lineWidth = Math.max(1, 1.35 * unit);
  roundRectPath(ctx, x, y, barW, barH, radius);
  ctx.stroke();

  if (hasNotes) {
    let cursorX = x + leftPrefixW;
    const maxRight = x + barW - padX * 0.8;
    const centerY = y + mainRowH / 2 + unit * 0.5;
    const pillH = Math.round(noteFontSize * 0.88);
    ctx.font = `700 ${noteFontSize}px ${displayFont}`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    const dotW = ctx.measureText(dotSepText).width;
    const dotPad = Math.round(7 * unit);

    for (let i = 0; i < displayTokens.length; i++) {
      const tok = displayTokens[i];
      const tokAccent = getRuleTokenAccentColor(tok);
      const hasPill = Boolean(tokAccent && showPerTokenHighlight);

      if (i > 0) {
        if (hasPill) {
          cursorX += tokenItemGap;
        } else {
          cursorX += dotPad;
          if (cursorX + dotW < maxRight - 8) {
            ctx.fillStyle = "rgba(255, 255, 255, 0.38)";
            ctx.fillText(dotSepText, cursorX, centerY);
          }
          cursorX += dotW + dotPad;
        }
      }
      if (cursorX >= maxRight - 10) break;

      if (hasPill && tokAccent) {
        ctx.fillStyle = tokAccent;
        roundRectPath(
          ctx,
          cursorX,
          centerY - pillH / 2 - unit * 0.3,
          indicatorW,
          pillH,
          Math.max(1.5, indicatorW / 2),
        );
        ctx.fill();
        cursorX += indicatorW + indicatorGap;
      }

      const tokW = ctx.measureText(tok).width;
      const availTokW = Math.max(12, maxRight - cursorX);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(tok, cursorX, centerY, availTokW);
      cursorX += Math.min(tokW, availTokW);
    }
  }

  // Segmented Checkpoint Progress Rail (automatically derived from keyframes)
  if (showProgressRail) {
    const railY = y + mainRowH;
    const railPadX = Math.round(10 * unit);
    const railLeftX = x + accentStripeW + railPadX;
    const countText = `${activeIdx + 1}/${sortedAll.length}`;
    ctx.font = `700 ${Math.round(11 * unit)}px ${monoFont}`;
    const countW = ctx.measureText(countText).width + 10 * unit;
    const segGap = Math.max(3, Math.round(4 * unit));
    const availRailW = Math.max(
      40,
      barW - accentStripeW - railPadX * 2 - countW,
    );
    const segW = Math.max(
      4,
      (availRailW - segGap * (sortedAll.length - 1)) / sortedAll.length,
    );
    const segH = Math.max(3.5, Math.round(4.5 * unit));
    const segY = railY + (railH - segH) / 2;
    const segRad = Math.round(2 * unit);

    for (let i = 0; i < sortedAll.length; i++) {
      const sx = railLeftX + i * (segW + segGap);
      const isCurrent = i === activeIdx;
      const isPast = i < activeIdx;
      if (isCurrent && isDualGate) {
        ctx.save();
        roundRectPath(ctx, sx, segY, segW, segH, segRad);
        ctx.clip();
        const sliceW = segW / laserAccents.length;
        for (let aIdx = 0; aIdx < laserAccents.length; aIdx++) {
          const sliceX = sx + aIdx * sliceW;
          const sw =
            aIdx === laserAccents.length - 1 ? sx + segW - sliceX : sliceW;
          ctx.fillStyle = laserAccents[aIdx];
          ctx.fillRect(sliceX, segY, sw, segH);
        }
        ctx.restore();
      } else {
        ctx.fillStyle = isCurrent
          ? inferredAccent
          : isPast
            ? "rgba(255, 255, 255, 0.52)"
            : "rgba(255, 255, 255, 0.16)";
        roundRectPath(ctx, sx, segY, segW, segH, segRad);
        ctx.fill();
      }
    }

    ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    ctx.fillText(
      countText,
      x + barW - railPadX,
      railY + railH / 2 + unit * 0.4,
    );
  }

  if (animProgress < 0.999) {
    ctx.restore();
  }

  // Top-left course name badge (skipped when persistent video header or live timer already renders it)
  if (courseName && !options?.hideTopCoursePill) {
    renderTopCourseBadgeToCanvas(ctx, w, h, courseName, {
      verticalSafeHud: verticalSafe,
      opacity,
    });
  }

  ctx.restore();
}

export function renderTopCourseBadgeToCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  courseName?: string,
  options?: {
    verticalSafeHud?: boolean;
    opacity?: number;
  },
): void {
  const cleanCourse = (courseName || "").trim().toUpperCase();
  if (!cleanCourse) return;
  const isPortrait = h > w;
  const verticalSafe = options?.verticalSafeHud ?? isPortrait;
  const unit = Math.max(0.65, Math.min(w, h) / 720);
  const padX = Math.round(18 * unit);
  const padY = Math.round(11 * unit);
  const margin = Math.round(24 * unit);
  const maxBarW = w - margin * 2;
  const courseFontSize = Math.round(13 * unit);
  const topSafeY = verticalSafe && isPortrait ? Math.round(h * 0.055) : margin;
  const displayFont = '"Space Grotesk", system-ui, -apple-system, sans-serif';

  ctx.save();
  if (options?.opacity !== undefined) {
    ctx.globalAlpha = Math.max(0, Math.min(1, options.opacity));
  }
  ctx.font = `800 ${courseFontSize}px ${displayFont}`;
  const cw = Math.min(maxBarW, ctx.measureText(cleanCourse).width + padX * 1.25);
  const ch = Math.round(courseFontSize + padY * 1.3);
  const radius = Math.round(5 * unit);

  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
  ctx.shadowBlur = Math.round(10 * unit);
  ctx.shadowOffsetY = Math.round(2 * unit);
  ctx.fillStyle = "rgba(6, 7, 10, 0.92)";
  roundRectPath(ctx, margin, topSafeY, cw, ch, radius);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  ctx.lineWidth = Math.max(1, 1.15 * unit);
  roundRectPath(ctx, margin, topSafeY, cw, ch, radius);
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(
    cleanCourse,
    margin + padX * 0.62,
    topSafeY + ch / 2 + unit * 0.4,
    maxBarW - padX * 1.24,
  );
  ctx.restore();
}

export function renderLiveRunTimerToCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  options: {
    courseName?: string;
    elapsedSec: number;
    state: "pre" | "running" | "frozen" | "finished";
    verticalSafeHud?: boolean;
  },
): void {
  const isPortrait = h > w;
  const verticalSafe = options.verticalSafeHud ?? isPortrait;
  const unit = Math.max(0.65, Math.min(w, h) / 720);
  const margin = Math.round(24 * unit);
  const topY = verticalSafe && isPortrait ? Math.round(h * 0.055) : margin;
  const padX = Math.round(14 * unit);
  const padY = Math.round(8 * unit);

  const displayFont = '"Space Grotesk", system-ui, -apple-system, sans-serif';
  const monoFont = '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace';

  ctx.save();

  // Top-left course name bug (sleek black shape + stark white text)
  const cleanCourse = (options.courseName || "").trim().toUpperCase();
  if (cleanCourse) {
    const cFont = Math.round(13 * unit);
    ctx.font = `800 ${cFont}px ${displayFont}`;
    const maxW = Math.round(w * 0.55);
    const cw = Math.min(maxW, ctx.measureText(cleanCourse).width + padX * 1.5);
    const ch = Math.round(cFont + padY * 1.8);
    const cRad = Math.round(5 * unit);

    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
    ctx.shadowBlur = Math.round(10 * unit);
    ctx.shadowOffsetY = Math.round(2 * unit);
    ctx.fillStyle = "rgba(6, 7, 10, 0.92)";
    roundRectPath(ctx, margin, topY, cw, ch, cRad);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
    ctx.lineWidth = Math.max(1, 1.15 * unit);
    roundRectPath(ctx, margin, topY, cw, ch, cRad);
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(
      cleanCourse,
      margin + padX * 0.75,
      topY + ch / 2 + unit * 0.4,
      cw - padX * 1.5,
    );
  }

  // Top-right tabular split clock: white text on black shape with traffic-light state highlight
  const timeStr = formatAnnotatorTimer(options.elapsedSec);
  const tFont = Math.round(22 * unit);
  ctx.font = `800 ${tFont}px ${monoFont}`;
  const tw = ctx.measureText(timeStr).width;
  const stripeW = Math.max(4, Math.round(5 * unit));
  const boxW = Math.round(stripeW + tw + padX * 1.8);
  const boxH = Math.round(tFont + padY * 1.65);
  const bx = w - margin - boxW;
  const bRad = Math.round(5 * unit);

  const timerAccent =
    options.state === "finished"
      ? "#ef4444"
      : options.state === "frozen"
        ? "#facc15"
        : options.state === "running"
          ? "#22c55e"
          : "#ffffff";

  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
  ctx.shadowBlur = Math.round(10 * unit);
  ctx.shadowOffsetY = Math.round(2 * unit);
  ctx.fillStyle = "rgba(6, 7, 10, 0.92)";
  roundRectPath(ctx, bx, topY, boxW, boxH, bRad);
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRectPath(ctx, bx, topY, boxW, boxH, bRad);
  ctx.clip();
  ctx.fillStyle = timerAccent;
  ctx.fillRect(bx, topY, stripeW, boxH);
  ctx.restore();

  ctx.strokeStyle =
    options.state === "finished"
      ? "rgba(239, 68, 68, 0.5)"
      : options.state === "frozen"
        ? "rgba(250, 204, 21, 0.45)"
        : options.state === "running"
          ? "rgba(34, 197, 94, 0.48)"
          : "rgba(255, 255, 255, 0.26)";
  ctx.lineWidth = Math.max(1, 1.3 * unit);
  roundRectPath(ctx, bx, topY, boxW, boxH, bRad);
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillText(
    timeStr,
    bx + stripeW + (boxW - stripeW) / 2,
    topY + boxH / 2 + unit * 0.5,
  );

  ctx.restore();
}

export function renderKeyframeOverlay(
  ctx: CanvasRenderingContext2D,
  keyframe: AnnotatorKeyframe,
  w: number,
  h: number,
  options?: {
    showHudOverlay?: boolean;
    courseName?: string;
    allKeyframes?: AnnotatorKeyframe[];
    showHandles?: boolean;
    selectedShapeId?: string | null;
    hoveredVertex?: VertexHit | null;
    hoveredArrowMidId?: string | null;
    activeEraserStroke?: AnnotatorMask | null;
    /** 0..1 intro draw-on progress (default 1 = fully drawn) */
    animProgress?: number;
    /** 0..1 overall opacity/outro multiplier (default 1) */
    opacity?: number;
    /** Subtle contrast scrim behind graphics (default true) */
    dimBackdrop?: boolean;
    /** Auto-lifts HUD for 9:16 portrait Reels/Shorts safe zone */
    verticalSafeHud?: boolean;
    /** Skip top course pill when persistent live timer bar already draws it */
    hideTopCoursePill?: boolean;
  },
): void {
  const animProgress = Math.max(0, Math.min(1, options?.animProgress ?? 1));
  const opacity = Math.max(0, Math.min(1, options?.opacity ?? 1));

  if (options?.dimBackdrop !== false) {
    renderFreezeBackdropScrim(ctx, w, h, animProgress * opacity);
  }

  const allMasks: AnnotatorMask[] = [
    ...(keyframe.masks || []),
    ...(options?.activeEraserStroke ? [options.activeEraserStroke] : []),
  ];

  const offPair = allMasks.length > 0 ? getOffscreenCanvasPair(w, h) : null;
  const shapesCtx = offPair ? offPair.shapes.getContext("2d") : null;
  const maskCtx = offPair ? offPair.maskAlpha.getContext("2d") : null;

  if (offPair && shapesCtx && maskCtx) {
    shapesCtx.clearRect(0, 0, w, h);
    for (const shape of keyframe.shapes) {
      renderShapeToCanvas(shapesCtx, shape, w, h, {
        showHandles: false,
        animProgress,
        opacity,
      });
    }
    renderMaskAlphaLayer(maskCtx, allMasks, w, h);
    shapesCtx.save();
    shapesCtx.globalCompositeOperation = "destination-out";
    shapesCtx.drawImage(offPair.maskAlpha, 0, 0);
    shapesCtx.restore();

    ctx.drawImage(offPair.shapes, 0, 0);

    // Draw editor handles ON TOP of masked composite so corners remain editable
    if (options?.showHandles) {
      for (const shape of keyframe.shapes) {
        renderShapeHandlesToCanvas(
          ctx,
          shape,
          w,
          h,
          options.hoveredVertex?.shapeId === shape.id
            ? options.hoveredVertex.pointIndex
            : null,
          options.selectedShapeId === shape.id,
          options.hoveredArrowMidId === shape.id,
        );
      }
    }
  } else {
    for (const shape of keyframe.shapes) {
      renderShapeToCanvas(ctx, shape, w, h, {
        showHandles: options?.showHandles,
        isSelected: options?.selectedShapeId === shape.id,
        hoveredPointIndex:
          options?.hoveredVertex?.shapeId === shape.id
            ? options.hoveredVertex.pointIndex
            : null,
        hoveredArrowMid: options?.hoveredArrowMidId === shape.id,
        animProgress,
        opacity,
      });
    }
  }

  if (options?.showHudOverlay !== false) {
    renderHudBannerToCanvas(ctx, keyframe, w, h, options?.courseName, {
      allKeyframes: options?.allKeyframes,
      animProgress,
      opacity,
      verticalSafeHud: options?.verticalSafeHud,
      hideTopCoursePill: options?.hideTopCoursePill,
    });
  }
}

export function renderEraserCursorToCanvas(
  ctx: CanvasRenderingContext2D,
  cursorPoint: Point2D,
  radiusScale: number,
  w: number,
  h: number,
  isRestore = false,
): void {
  const brushW = getMaskBrushWidthPx(radiusScale, w, h);
  const cx = cursorPoint.x * w;
  const cy = cursorPoint.y * h;
  const r = brushW / 2;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = isRestore
    ? "rgba(56, 189, 248, 0.22)"
    : "rgba(255, 255, 255, 0.16)";
  ctx.fill();
  ctx.strokeStyle = "rgba(0, 0, 0, 0.85)";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = isRestore ? "#38bdf8" : "#ffffff";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 4]);
  ctx.stroke();
  ctx.restore();
}

export function renderDraftPolygonMaskToCanvas(
  ctx: CanvasRenderingContext2D,
  points: Point2D[],
  cursorPoint: Point2D | null,
  w: number,
  h: number,
  snapToClose: boolean,
  isRestore = false,
): void {
  if (points.length === 0) return;
  const unit = Math.max(0.65, Math.min(w, h) / 720);
  const pts = points.map((p) => ({ x: p.x * w, y: p.y * h }));
  const accent = isRestore ? "#38bdf8" : "#fbbf24";

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  if (cursorPoint) {
    const t = snapToClose ? pts[0] : { x: cursorPoint.x * w, y: cursorPoint.y * h };
    ctx.lineTo(t.x, t.y);
  }
  ctx.strokeStyle = "rgba(0,0,0,0.85)";
  ctx.lineWidth = 4.5 * unit;
  ctx.setLineDash([7 * unit, 5 * unit]);
  ctx.stroke();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.2 * unit;
  ctx.stroke();
  ctx.setLineDash([]);

  const r = Math.max(3.2, 3.8 * unit);
  pts.forEach((p, idx) => {
    const closeTarget = idx === 0 && snapToClose;
    ctx.beginPath();
    ctx.arc(p.x, p.y, closeTarget ? r * 1.7 : r, 0, Math.PI * 2);
    ctx.fillStyle = closeTarget ? "#ffffff" : hexWithAlpha(accent, 0.58);
    ctx.fill();
    ctx.strokeStyle = closeTarget ? accent : "rgba(9, 9, 11, 0.72)";
    ctx.lineWidth = (closeTarget ? 1.8 : 1.2) * unit;
    ctx.stroke();
  });
  ctx.restore();
}

export interface MagnifierLoupeRenderOptions {
  /**
   * When true (`pointerType === "touch"`), pins the 3x loupe cleanly to the top-left or
   * top-right corner opposite the active cursor so the user's hand never blocks it.
   */
  isTouch?: boolean;
  /**
   * Optional clean frame source (video + committed shapes prior to HUD/reticle chrome)
   * so the magnified view stays free of recursive UI overlays.
   */
  cleanSource?: CanvasImageSource;
  /**
   * When true, draws a crisp precision landing reticle directly on `ctx` at `cursorPoint`
   * so touch users see the exact vertex position offset above their fingertip.
   */
  drawTargetReticle?: boolean;
}

/**
 * Draws a crisp 3x circular precision magnifier loupe offset cleanly from the
 * cursor (or corner-pinned away from the hand on touch) so users can place exact
 * corners at FIT zoom without zooming/panning.
 */
export function renderMagnifierLoupeToCanvas(
  ctx: CanvasRenderingContext2D,
  sourceCanvas: HTMLCanvasElement,
  cursorPoint: Point2D,
  w: number,
  h: number,
  accentColor = "#ffffff",
  options?: MagnifierLoupeRenderOptions,
): void {
  if (w <= 0 || h <= 0) return;
  const unit = Math.max(0.65, Math.min(w, h) / 720);
  const radius = Math.round(Math.max(66, 82 * unit));
  const zoomFactor = 3;
  const srcHalf = radius / zoomFactor;

  const px = cursorPoint.x * w;
  const py = cursorPoint.y * h;
  const edgePad = Math.round(12 * unit);

  let lx: number;
  let ly: number;
  if (options?.isTouch) {
    // Pin deterministically to top-right when working on left half, or top-left on right half
    const placeRight = cursorPoint.x < 0.5;
    lx = placeRight
      ? Math.max(radius + edgePad, w - radius - edgePad)
      : Math.min(Math.max(radius + edgePad, w - radius - edgePad), radius + edgePad);
    ly = Math.min(
      Math.max(radius + edgePad, h - radius - edgePad),
      radius + edgePad,
    );
  } else {
    // Offset above-left or flip cleanly if close to canvas edge, clamped inside narrow 9:16 frames
    const offset = radius + Math.round(28 * unit);
    const rawLx = px > w - offset - radius ? px - offset : px + offset;
    const rawLy = py > offset + radius ? py - offset : py + offset;
    lx = Math.max(
      radius + edgePad,
      Math.min(Math.max(radius + edgePad, w - radius - edgePad), rawLx),
    );
    ly = Math.max(
      radius + edgePad,
      Math.min(Math.max(radius + edgePad, h - radius - edgePad), rawLy),
    );
  }

  const sampleSource = options?.cleanSource ?? sourceCanvas;

  ctx.save();

  if (options?.drawTargetReticle) {
    const retR = Math.max(10, Math.round(13 * unit));
    const arm = Math.max(15, Math.round(19 * unit));
    ctx.save();
    ctx.beginPath();
    ctx.arc(px, py, retR, 0, Math.PI * 2);
    ctx.moveTo(px - arm, py);
    ctx.lineTo(px - retR * 0.45, py);
    ctx.moveTo(px + retR * 0.45, py);
    ctx.lineTo(px + arm, py);
    ctx.moveTo(px, py - arm);
    ctx.lineTo(px, py - retR * 0.45);
    ctx.moveTo(px, py + retR * 0.45);
    ctx.lineTo(px, py + arm);
    ctx.strokeStyle = "rgba(0, 0, 0, 0.85)";
    ctx.lineWidth = Math.max(2.5, 3.2 * unit);
    ctx.stroke();

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = Math.max(1.4, 1.8 * unit);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(px, py, Math.max(2, 2.4 * unit), 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.restore();
  }

  // Drop shadow frame
  ctx.beginPath();
  ctx.arc(lx, ly, radius, 0, Math.PI * 2);
  ctx.shadowColor = "rgba(0, 0, 0, 0.72)";
  ctx.shadowBlur = 18 * unit;
  ctx.fillStyle = "#09090b";
  ctx.fill();
  ctx.shadowBlur = 0;

  // Clipped 3x zoomed sample from clean source or rendered canvas
  ctx.save();
  ctx.beginPath();
  ctx.arc(lx, ly, radius, 0, Math.PI * 2);
  ctx.clip();

  const sx = px - srcHalf;
  const sy = py - srcHalf;
  const sw = srcHalf * 2;
  const sh = srcHalf * 2;

  ctx.fillStyle = "#000000";
  ctx.fillRect(lx - radius, ly - radius, radius * 2, radius * 2);
  ctx.drawImage(
    sampleSource,
    sx,
    sy,
    sw,
    sh,
    lx - radius,
    ly - radius,
    radius * 2,
    radius * 2,
  );

  // Precision crosshair
  const cross = Math.round(14 * unit);
  ctx.strokeStyle = "rgba(0, 0, 0, 0.85)";
  ctx.lineWidth = Math.max(2, 2.6 * unit);
  ctx.beginPath();
  ctx.moveTo(lx - cross, ly);
  ctx.lineTo(lx + cross, ly);
  ctx.moveTo(lx, ly - cross);
  ctx.lineTo(lx, ly + cross);
  ctx.stroke();

  ctx.strokeStyle = accentColor;
  ctx.lineWidth = Math.max(1, 1.3 * unit);
  ctx.beginPath();
  ctx.moveTo(lx - cross, ly);
  ctx.lineTo(lx + cross, ly);
  ctx.moveTo(lx, ly - cross);
  ctx.lineTo(lx, ly + cross);
  ctx.stroke();
  ctx.restore();

  // Outer bezel ring
  ctx.beginPath();
  ctx.arc(lx, ly, radius, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(0, 0, 0, 0.9)";
  ctx.lineWidth = 4 * unit;
  ctx.stroke();
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 2 * unit;
  ctx.stroke();

  ctx.restore();
}

export function renderDraftShapeToCanvas(
  ctx: CanvasRenderingContext2D,
  points: Point2D[],
  cursorPoint: Point2D | null,
  tool: AnnotatorShapeType,
  color: string,
  strokeScale: number,
  w: number,
  h: number,
  snapToClose: boolean,
  isDragBox = false,
): void {
  if (points.length === 0) return;
  const unit = Math.max(0.65, Math.min(w, h) / 720);
  const strokeW = Math.max(2, strokeScale * 1.25 * unit);
  const preset = SHAPE_PRESETS[tool];

  const effectiveNormPts =
    isDragBox && preset.isPolygon && points.length === 1 && cursorPoint
      ? buildAxisAlignedQuad(points[0], cursorPoint)
      : points;
  const pts = effectiveNormPts.map((p) => ({ x: p.x * w, y: p.y * h }));

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  if (isDragBox && preset.isPolygon && pts.length === 4) {
    ctx.closePath();
    ctx.fillStyle = hexWithAlpha(color, 0.22);
    ctx.fill();
  } else if (cursorPoint) {
    const target = snapToClose
      ? pts[0]
      : { x: cursorPoint.x * w, y: cursorPoint.y * h };
    ctx.lineTo(target.x, target.y);
    // Live perspective surface preview when clicking 3rd & 4th corners of an angled block
    if (!isDragBox && preset.isPolygon && pts.length >= 2) {
      ctx.save();
      ctx.closePath();
      ctx.fillStyle = hexWithAlpha(color, 0.16);
      ctx.fill();
      ctx.restore();
    }
  } else if (preset.isPolygon && pts.length >= 3) {
    ctx.lineTo(pts[0].x, pts[0].y);
  }

  ctx.strokeStyle = "rgba(0,0,0,0.75)";
  ctx.lineWidth = strokeW + 2.5 * unit;
  ctx.setLineDash([8 * unit, 6 * unit]);
  ctx.stroke();

  ctx.strokeStyle = color;
  ctx.lineWidth = strokeW;
  ctx.stroke();
  ctx.setLineDash([]);

  const r = Math.max(3.2, 3.8 * unit);
  pts.forEach((p, idx) => {
    const isCloseTarget = !isDragBox && idx === 0 && snapToClose;
    ctx.beginPath();
    ctx.arc(p.x, p.y, isCloseTarget ? r * 1.7 : r, 0, Math.PI * 2);
    ctx.fillStyle = isCloseTarget ? "#ffffff" : hexWithAlpha(color, 0.58);
    ctx.fill();
    ctx.strokeStyle = isCloseTarget ? color : "rgba(9, 9, 11, 0.72)";
    ctx.lineWidth = (isCloseTarget ? 1.8 : 1.2) * unit;
    ctx.stroke();
  });

  ctx.restore();
}

/**
 * Live aiming preview for Yellow/Red sky lasers — renders a pure 0° vertical beam
 * before pressing, or a live perspective-tilted infinite sky ray when dragging along
 * a tilted wall corner (`aimPoint` provided).
 */
export function renderSkyLaserAimPreviewToCanvas(
  ctx: CanvasRenderingContext2D,
  anchorPoint: Point2D,
  color: string,
  strokeScale: number,
  w: number,
  h: number,
  aimPoint?: Point2D | null,
  disableVerticalSnap = false,
): void {
  const unit = Math.max(0.65, Math.min(w, h) / 720);
  const strokeW = Math.max(2, strokeScale * 1.25 * unit);
  const [baseNorm, exitNorm] = buildSkyLaserPoints(anchorPoint, aimPoint, {
    canvasW: w,
    canvasH: h,
    snapVerticalDeg: disableVerticalSnap ? 0 : 1.4,
    allowInvertAnchor: true,
  });

  const bx = baseNorm.x * w;
  const by = baseNorm.y * h;
  const tx = exitNorm.x * w;
  const ty = exitNorm.y * h;
  const dx = tx - bx;
  const dy = ty - by;
  const len = Math.hypot(dx, dy);
  const bleedPx = Math.ceil(strokeW + 18 * unit);
  const ex = len > 1e-3 ? tx + (dx / len) * bleedPx : tx;
  const ey = len > 1e-3 ? ty + (dy / len) * bleedPx : -bleedPx;

  ctx.save();
  ctx.globalAlpha = 0.84;
  ctx.lineCap = "round";

  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(ex, ey);
  ctx.strokeStyle = "rgba(0, 0, 0, 0.72)";
  ctx.lineWidth = strokeW + 2.6 * unit;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(ex, ey);
  ctx.strokeStyle = color;
  ctx.lineWidth = strokeW;
  ctx.shadowBlur = 10 * unit;
  ctx.shadowColor = color;
  ctx.stroke();
  ctx.shadowBlur = 0;

  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(ex, ey);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.8)";
  ctx.lineWidth = Math.max(1.2, strokeW * 0.32);
  ctx.stroke();

  // Base anchor ring at the environmental feature point
  const r = Math.max(3.6, 4.2 * unit);
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(bx, by, r, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.strokeStyle = "rgba(9, 9, 11, 0.85)";
  ctx.lineWidth = 2.4 * unit;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4 * unit;
  ctx.stroke();

  // Subtle tilt reference ring at active drag cursor while tracing an angled wall edge
  if (aimPoint) {
    const ax = aimPoint.x * w;
    const ay = aimPoint.y * h;
    if (Math.hypot(ax - bx, ay - by) > 10 * unit) {
      ctx.beginPath();
      ctx.arc(ax, ay, r * 0.95, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(9, 9, 11, 0.82)";
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6 * unit;
      ctx.stroke();
    }
  }

  ctx.restore();
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function hexWithAlpha(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return `rgba(255,255,255,${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const COMPACT_SHAPE_CODE_TO_TYPE: Record<string, AnnotatorShapeType> = {
  s: "start-block",
  e: "stop-block",
  l: "laser",
  a: "arrow",
  n: "no-go",
};

const COMPACT_SHAPE_TYPE_TO_CODE: Record<AnnotatorShapeType, string> = {
  "start-block": "s",
  "stop-block": "e",
  laser: "l",
  arrow: "a",
  "no-go": "n",
};

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function utf8ToBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 =
    typeof btoa === "function"
      ? btoa(binary)
      : Buffer.from(bytes).toString("base64");
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToUtf8(encoded: string): string | null {
  try {
    const clean = encoded.trim().replace(/-/g, "+").replace(/_/g, "/");
    if (!clean || /[^A-Za-z0-9+/=]/.test(clean)) return null;
    const padLen = (4 - (clean.length % 4)) % 4;
    const padded = clean + "=".repeat(padLen);
    const binary =
      typeof atob === "function"
        ? atob(padded)
        : Buffer.from(padded, "base64").toString("binary");
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

interface CompactEncodedMaskTuple {
  p: number[];
  r: number;
  m?: "p";
  u?: 1;
}

interface CompactEncodedPayloadV2 {
  c?: string;
  s?: string;
  f?: 24 | 30 | 60;
  d?: number;
  ts?: number;
  te?: number | null;
  o?: [number, number, number, number, number];
  k: Array<
    [
      number, // time
      number, // freezeDuration
      string, // label
      string, // note
      Array<[string, string, number, number[]]>, // [typeCode, colorHexNoHash, strokeScale, flatPoints]
      CompactEncodedMaskTuple[]?,
    ]
  >;
}

/**
 * Encodes an `AnnotatorProjectV2` into a compact stateless URL-hash token (`asr2.<base64url>`)
 * so students and coaches sharing the same raw video clip can send editable checkpoint proposals
 * back and forth with 1 tap and zero server storage.
 */
export function encodeAnnotatorDraftParam(project: AnnotatorProjectV2): string {
  const payload: CompactEncodedPayloadV2 = {
    ...(project.courseName ? { c: project.courseName.slice(0, 80) } : {}),
    ...(project.sourceFilename && project.sourceFilename !== "video.mp4"
      ? { s: project.sourceFilename.slice(0, 120) }
      : {}),
    ...(project.fps !== 60 ? { f: project.fps } : {}),
    ...(Math.abs(project.defaultFreezeDuration - DEFAULT_FREEZE_DURATION) > 0.001
      ? { d: round4(project.defaultFreezeDuration) }
      : {}),
    ...(project.trimStart && project.trimStart > 0.0005
      ? { ts: round4(project.trimStart) }
      : {}),
    ...(typeof project.trimEnd === "number" && project.trimEnd > 0
      ? { te: round4(project.trimEnd) }
      : {}),
    o: [
      project.showHudOverlay === false ? 0 : 1,
      project.autoCaptions === false ? 0 : 1,
      project.showLiveTimer ? 1 : 0,
      project.freezeSfx === false ? 0 : 1,
      project.verticalSafeHud ? 1 : 0,
    ],
    k: sortKeyframes(project.keyframes).map((kf) => {
      const shapesTuple: Array<[string, string, number, number[]]> =
        kf.shapes.map((sh) => {
          const flatPts: number[] = [];
          for (const pt of sh.points) {
            flatPts.push(round4(pt.x), round4(pt.y));
          }
          return [
            COMPACT_SHAPE_TYPE_TO_CODE[sh.type] || "l",
            sh.color.replace(/^#/, "").toLowerCase(),
            sh.strokeScale,
            flatPts,
          ];
        });

      const masksTuple: CompactEncodedMaskTuple[] | undefined =
        kf.masks && kf.masks.length > 0
          ? kf.masks.map((mk) => {
              const flatPts: number[] = [];
              for (const pt of mk.points) {
                flatPts.push(round4(pt.x), round4(pt.y));
              }
              return {
                p: flatPts,
                r: mk.radiusScale,
                ...(mk.mode === "polygon" ? { m: "p" as const } : {}),
                ...(mk.restore ? { u: 1 as const } : {}),
              };
            })
          : undefined;

      const entry: CompactEncodedPayloadV2["k"][number] = [
        round4(kf.time),
        round4(kf.freezeDuration),
        kf.label,
        kf.note,
        shapesTuple,
      ];
      if (masksTuple) entry.push(masksTuple);
      return entry;
    }),
  };

  return `asr2.${utf8ToBase64Url(JSON.stringify(payload))}`;
}

/**
 * Decodes an `asr2.<base64url>` draft token (or full `#draft=...` / URL string) back into a
 * sanitized `AnnotatorProjectV2`, returning `null` for malformed or untrusted inputs.
 */
export function decodeAnnotatorDraftParam(
  rawInput: string | null | undefined,
): AnnotatorProjectV2 | null {
  if (!rawInput || typeof rawInput !== "string") return null;
  let token = rawInput.trim();
  if (!token) return null;

  // Extract `draft=` value if passed a hash (`#draft=...`), query (`?draft=...`), or full URL
  const draftMatch = token.match(/(?:^|[#?&])draft=([^&#\s]+)/);
  if (draftMatch?.[1]) {
    try {
      token = decodeURIComponent(draftMatch[1]);
    } catch {
      token = draftMatch[1];
    }
  }

  if (!token.startsWith("asr2.")) return null;
  const jsonText = base64UrlToUtf8(token.slice(5));
  if (!jsonText) return null;

  try {
    const parsed = JSON.parse(jsonText) as CompactEncodedPayloadV2 | null;
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.k)) {
      return null;
    }

    const flags = Array.isArray(parsed.o) ? parsed.o : [1, 1, 0, 1, 0];
    const reconstructed = {
      version: 2,
      courseName: typeof parsed.c === "string" ? parsed.c : "",
      sourceFilename: typeof parsed.s === "string" ? parsed.s : "video.mp4",
      fps: parsed.f === 24 || parsed.f === 30 || parsed.f === 60 ? parsed.f : 60,
      defaultFreezeDuration:
        typeof parsed.d === "number" ? parsed.d : DEFAULT_FREEZE_DURATION,
      trimStart: typeof parsed.ts === "number" ? parsed.ts : 0,
      trimEnd: typeof parsed.te === "number" ? parsed.te : null,
      showHudOverlay: flags[0] !== 0,
      autoCaptions: flags[1] !== 0,
      showLiveTimer: flags[2] === 1,
      freezeSfx: flags[3] !== 0,
      verticalSafeHud: flags[4] === 1,
      updatedAt: new Date().toISOString(),
      keyframes: parsed.k.map((tuple, kfIdx) => {
        if (!Array.isArray(tuple) || tuple.length < 5) return null;
        const [time, freezeDuration, label, note, shapesArr, masksArr] = tuple;
        const shapes = Array.isArray(shapesArr)
          ? shapesArr.map((st, sIdx) => {
              if (!Array.isArray(st) || st.length < 4) return null;
              const [code, hexColor, strokeScale, flatPts] = st;
              const pts: Point2D[] = [];
              if (Array.isArray(flatPts)) {
                for (let i = 0; i + 1 < flatPts.length; i += 2) {
                  pts.push({
                    x: Number(flatPts[i]),
                    y: Number(flatPts[i + 1]),
                  });
                }
              }
              return {
                id: `sh_${kfIdx}_${sIdx}`,
                type: COMPACT_SHAPE_CODE_TO_TYPE[String(code)] || "laser",
                color: `#${String(hexColor || "facc15").replace(/^#/, "")}`,
                strokeScale: Number(strokeScale) || 4,
                points: pts,
              };
            })
          : [];
        const masks = Array.isArray(masksArr)
          ? masksArr.map((mk, mIdx) => {
              if (!mk || typeof mk !== "object" || !Array.isArray(mk.p)) {
                return null;
              }
              const pts: Point2D[] = [];
              for (let i = 0; i + 1 < mk.p.length; i += 2) {
                pts.push({ x: Number(mk.p[i]), y: Number(mk.p[i + 1]) });
              }
              return {
                id: `mk_${kfIdx}_${mIdx}`,
                points: pts,
                radiusScale: Number(mk.r) || 4,
                ...(mk.m === "p" ? { mode: "polygon" as const } : {}),
                ...(mk.u === 1 ? { restore: true } : {}),
              };
            })
          : undefined;
        return {
          id: `kf_${kfIdx}`,
          time,
          freezeDuration,
          label,
          note,
          shapes: shapes.filter(Boolean),
          ...(masks && masks.length > 0 ? { masks: masks.filter(Boolean) } : {}),
        };
      }),
    };

    return parseAnnotatorProject(reconstructed);
  } catch {
    return null;
  }
}
