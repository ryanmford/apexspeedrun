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
  points: Point2D[];
  color: string;
  /** Resolution-independent stroke weight (1..10, default 4) */
  strokeScale: number;
}

export interface AnnotatorMask {
  id: string;
  /** Freehand eraser stroke path in normalized [0..1] coordinates */
  points: Point2D[];
  /** Resolution-independent brush radius scale (1..12, default 4) */
  radiusScale: number;
}

export interface AnnotatorKeyframe {
  id: string;
  /** Exact timestamp in source video (seconds) */
  time: number;
  /** Freeze duration in seconds (default 0.66s) */
  freezeDuration: number;
  /** Short badge label rendered on HUD, e.g. START, CP 1, STOP */
  label: string;
  /** Optional short rule caption rendered on HUD, e.g. PASS LEFT */
  note: string;
  shapes: AnnotatorShape[];
  /** Non-destructive occlusion eraser strokes so shapes appear behind body parts */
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
}

export interface FreezeFrameTiming {
  id: string;
  time: number;
  duration: number;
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
    shortLabel: "Start Block",
    fullLabel: "Start Block",
    color: "#22c55e",
    minPoints: 3,
    isPolygon: true,
    defaultBadge: "START",
    hint: "Trace the start block (3+ pts). Click first point or press Enter to close.",
  },
  laser: {
    type: "laser",
    shortLabel: "Laser Line",
    fullLabel: "Laser Checkpoint",
    color: "#facc15",
    minPoints: 2,
    isPolygon: false,
    defaultBadge: "CP",
    hint: "Click start & end points (hold Shift to snap straight).",
  },
  arrow: {
    type: "arrow",
    shortLabel: "Arrow",
    fullLabel: "Direction Arrow",
    color: "#ffffff",
    minPoints: 2,
    maxPoints: 2,
    isPolygon: false,
    defaultBadge: "PATH",
    hint: "Click tail, then click arrowhead. Hold Shift to snap 0°/45°/90°.",
  },
  "no-go": {
    type: "no-go",
    shortLabel: "No-Go",
    fullLabel: "Forbidden Zone",
    color: "#ef4444",
    minPoints: 3,
    isPolygon: true,
    defaultBadge: "NO-GO",
    hint: "Trace an off-limits surface or boundary (3+ pts).",
  },
  "stop-block": {
    type: "stop-block",
    shortLabel: "Stop Block",
    fullLabel: "Stop Block",
    color: "#ef4444",
    minPoints: 3,
    isPolygon: true,
    defaultBadge: "STOP",
    hint: "Trace the stop block (3+ pts). Initial contact stops the clock.",
  },
};

export const TOOL_PRESETS: Record<AnnotatorToolId, ToolPreset> = {
  "start-block": {
    ...SHAPE_PRESETS["start-block"],
    id: "start-block",
    hotkey: "1",
  },
  "laser-yellow": {
    ...SHAPE_PRESETS.laser,
    id: "laser-yellow",
    shortLabel: "Yellow (L)",
    fullLabel: "Yellow Laser · Left",
    color: "#facc15",
    hotkey: "2",
    hint: "Yellow laser on your LEFT. Hold Shift to snap vertical/horizontal.",
  },
  "laser-red": {
    ...SHAPE_PRESETS.laser,
    id: "laser-red",
    shortLabel: "Red (R)",
    fullLabel: "Red Laser · Right",
    color: "#ef4444",
    hotkey: "3",
    hint: "Red laser on your RIGHT. Hold Shift to snap vertical/horizontal.",
  },
  arrow: {
    ...SHAPE_PRESETS.arrow,
    id: "arrow",
    hotkey: "4",
  },
  "no-go": {
    ...SHAPE_PRESETS["no-go"],
    id: "no-go",
    hotkey: "5",
  },
  "stop-block": {
    ...SHAPE_PRESETS["stop-block"],
    id: "stop-block",
    hotkey: "6",
  },
};

export const TOOL_ORDER: AnnotatorToolId[] = [
  "start-block",
  "laser-yellow",
  "laser-red",
  "arrow",
  "no-go",
  "stop-block",
];

export const COLOR_SWATCHES: Array<{ label: string; hex: string }> = [
  { label: "Yellow (Left)", hex: "#facc15" },
  { label: "Red (Right)", hex: "#ef4444" },
  { label: "Green (Start)", hex: "#22c55e" },
  { label: "Cyan", hex: "#38bdf8" },
  { label: "White", hex: "#ffffff" },
  { label: "Orange", hex: "#f97316" },
  { label: "Magenta", hex: "#e879f9" },
];

export const QUICK_RULE_CAPTIONS: string[] = [
  "PASS LEFT",
  "PASS RIGHT",
  "OVER",
  "UNDER",
  "INITIAL TOUCH",
  "NO STEP",
];

export const ERASER_BRUSH_PRESETS: Array<{ label: string; scale: number }> = [
  { label: "S", scale: 2 },
  { label: "M", scale: 4 },
  { label: "L", scale: 7 },
  { label: "XL", scale: 11 },
];

export const DEFAULT_FREEZE_DURATION = 0.66;
export const KEYFRAME_GROUP_TOLERANCE_SEC = 0.05;

export function makeId(prefix = "id"): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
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

export function findActiveFreeze<T extends FreezeFrameTiming>(
  freezes: T[],
  currentTime: number,
  toleranceSec = 0.04,
): T | undefined {
  return freezes.find((f) => Math.abs(f.time - currentTime) <= toleranceSec);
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

export function inferKeyframeLabel(
  existingSorted: AnnotatorKeyframe[],
  newTime: number,
  primaryType: AnnotatorShapeType,
): string {
  if (primaryType === "start-block") return "START";
  if (primaryType === "stop-block") return "STOP";
  if (primaryType === "no-go") return "NO-GO";
  if (primaryType === "arrow") return "LINE";

  const priorCheckpoints = existingSorted.filter(
    (kf) =>
      kf.time < newTime &&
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
    const c = shape.color.toLowerCase();
    if (c === "#facc15" || c === "#eab308") return "Yellow Laser (L)";
    if (c === "#ef4444" || c === "#ff3838") return "Red Laser (R)";
    return "Laser Line";
  }
  return SHAPE_PRESETS[shape.type].shortLabel;
}

export function getKeyframeAccentColor(kf: AnnotatorKeyframe): string {
  if (kf.shapes.length === 0) return "#ffffff";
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

export function computeOutputDuration(
  sourceDuration: number,
  keyframes: AnnotatorKeyframe[],
): number {
  const base = Number.isFinite(sourceDuration) && sourceDuration > 0 ? sourceDuration : 0;
  const freezeTotal = keyframes.reduce(
    (sum, kf) =>
      sum + (kf.time >= 0 && kf.time <= base + 0.05 ? Math.max(0, kf.freezeDuration) : 0),
    0,
  );
  return base + freezeTotal;
}

export interface RulesQaSummary {
  hasStartBlock: boolean;
  hasStopBlock: boolean;
  checkpointCount: number;
  shortFreezes: AnnotatorKeyframe[];
  totalKeyframes: number;
  totalShapes: number;
  outputDurationSec: number;
  isReady: boolean;
}

export function evaluateRulesQa(
  keyframes: AnnotatorKeyframe[],
  sourceDuration: number,
): RulesQaSummary {
  const hasStartBlock = keyframes.some((kf) =>
    kf.shapes.some((s) => s.type === "start-block"),
  );
  const hasStopBlock = keyframes.some((kf) =>
    kf.shapes.some((s) => s.type === "stop-block"),
  );
  const checkpointCount = keyframes.filter((kf) =>
    kf.shapes.some((s) => s.type === "laser"),
  ).length;
  const shortFreezes = keyframes.filter(
    (kf) => kf.freezeDuration > 0 && kf.freezeDuration < 0.3,
  );
  const totalShapes = keyframes.reduce((acc, kf) => acc + kf.shapes.length, 0);
  const outputDurationSec = computeOutputDuration(sourceDuration, keyframes);

  return {
    hasStartBlock,
    hasStopBlock,
    checkpointCount,
    shortFreezes,
    totalKeyframes: keyframes.length,
    totalShapes,
    outputDurationSec,
    isReady: hasStartBlock && hasStopBlock && totalShapes >= 2,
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
      const pt = shape.points[i];
      const dx = pt.x * videoWidth - px;
      const dy = pt.y * videoHeight - py;
      const dist = Math.hypot(dx, dy);
      if (dist <= hitRadiusPx && (!best || dist < best.distancePx)) {
        best = { shapeId: shape.id, pointIndex: i, distancePx: dist };
      }
    }
  }
  return best;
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
 * entire laser line, arrow, or block without moving corners one by one.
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

  // Iterate top-most (last drawn) shapes first
  for (let sIdx = keyframe.shapes.length - 1; sIdx >= 0; sIdx--) {
    const shape = keyframe.shapes[sIdx];
    const pts = shape.points.map((p) => ({ x: p.x * videoWidth, y: p.y * videoHeight }));
    if (pts.length < 2) continue;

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
        if (points.length < 1) continue;
        masks.push({
          id: typeof m.id === "string" && m.id ? m.id : makeId("mk"),
          points,
          radiusScale: Math.max(1, Math.min(16, Number(m.radiusScale) || 4)),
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
    };
  }

  // Legacy V1 payload (`annotations[]`)
  if (Array.isArray(obj.annotations)) {
    const grouped: AnnotatorKeyframe[] = [];
    for (const rawAnn of obj.annotations) {
      if (!rawAnn || typeof rawAnn !== "object") continue;
      const a = rawAnn as Record<string, unknown>;
      const time = Number(a.time);
      if (!Number.isFinite(time) || time < 0) continue;
      const type = normalizeShapeType(a.type);
      const points = sanitizePoints(a.points);
      if (points.length < 2) continue;

      const shape: AnnotatorShape = {
        id: typeof a.id === "string" && a.id ? a.id : makeId("sh"),
        type,
        points,
        color:
          typeof a.color === "string" && /^#[0-9a-fA-F]{6}$/.test(a.color)
            ? a.color
            : SHAPE_PRESETS[type].color,
        strokeScale: clampStrokeScale(Number(a.lineWidth ?? 4)),
      };

      const existing = findNearbyKeyframe(grouped, time, 0.04);
      if (existing) {
        existing.shapes.push(shape);
      } else {
        grouped.push({
          id: makeId("kf"),
          time,
          freezeDuration:
            Number.isFinite(Number(a.freezeDuration)) && Number(a.freezeDuration) >= 0
              ? Number(a.freezeDuration)
              : DEFAULT_FREEZE_DURATION,
          label: inferKeyframeLabel(grouped, time, type),
          note: "",
          shapes: [shape],
        });
      }
    }

    return {
      version: 2,
      courseName: typeof obj.courseName === "string" ? obj.courseName : "",
      sourceFilename: typeof obj.source === "string" ? obj.source : "video.mp4",
      fps,
      defaultFreezeDuration: DEFAULT_FREEZE_DURATION,
      showHudOverlay: true,
      keyframes: renumberCheckpointLabels(grouped),
      updatedAt: new Date().toISOString(),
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

// Module-scoped reusable offscreen canvas for occlusion mask compositing
let sharedMaskCanvas: HTMLCanvasElement | null = null;

function getOffscreenOverlayCanvas(w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (!sharedMaskCanvas) {
    sharedMaskCanvas = document.createElement("canvas");
  }
  if (sharedMaskCanvas.width !== w || sharedMaskCanvas.height !== h) {
    sharedMaskCanvas.width = w;
    sharedMaskCanvas.height = h;
  }
  return sharedMaskCanvas;
}

function applyMaskStrokes(
  ctx: CanvasRenderingContext2D,
  masks: AnnotatorMask[],
  w: number,
  h: number,
): void {
  if (masks.length === 0) return;
  const unit = Math.max(0.65, Math.min(w, h) / 720);

  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  ctx.strokeStyle = "#000000";
  ctx.fillStyle = "#000000";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.shadowColor = "#000000";
  ctx.shadowBlur = 2.5 * unit;

  for (const mask of masks) {
    if (mask.points.length === 0) continue;
    const brushW = getMaskBrushWidthPx(mask.radiusScale, w, h);
    if (mask.points.length === 1) {
      ctx.beginPath();
      ctx.arc(mask.points[0].x * w, mask.points[0].y * h, brushW / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(mask.points[0].x * w, mask.points[0].y * h);
      for (let i = 1; i < mask.points.length; i++) {
        ctx.lineTo(mask.points[i].x * w, mask.points[i].y * h);
      }
      ctx.lineWidth = brushW;
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function renderShapeHandlesToCanvas(
  ctx: CanvasRenderingContext2D,
  shape: AnnotatorShape,
  w: number,
  h: number,
  hoveredPointIndex?: number | null,
): void {
  const unit = Math.max(0.65, Math.min(w, h) / 720);
  const baseR = Math.max(6, 7 * unit);
  ctx.save();
  shape.points.forEach((p, idx) => {
    const isHovered = hoveredPointIndex === idx;
    const r = isHovered ? baseR * 1.35 : baseR;
    ctx.beginPath();
    ctx.arc(p.x * w, p.y * h, r, 0, Math.PI * 2);
    ctx.fillStyle = isHovered ? "#ffffff" : shape.color;
    ctx.fill();
    ctx.strokeStyle = "#09090b";
    ctx.lineWidth = 2.2 * unit;
    ctx.stroke();
  });
  ctx.restore();
}

export function renderShapeToCanvas(
  ctx: CanvasRenderingContext2D,
  shape: AnnotatorShape,
  w: number,
  h: number,
  options?: {
    showHandles?: boolean;
    hoveredPointIndex?: number | null;
    isSelected?: boolean;
  },
): void {
  if (shape.points.length < 2) return;
  const unit = Math.max(0.65, Math.min(w, h) / 720);
  const strokeW = Math.max(2, (shape.strokeScale || 4) * 1.35 * unit);
  const outerCasingW = strokeW + 3.2 * unit;

  const pts = shape.points.map((p) => ({ x: p.x * w, y: p.y * h }));

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (shape.type === "arrow") {
    const start = pts[0];
    const end = pts[pts.length - 1];
    const angle = Math.atan2(end.y - start.y, end.x - start.x);
    const headLen = Math.max(16 * unit, strokeW * 3.8);
    const shaftEndX = end.x - Math.cos(angle) * (headLen * 0.65);
    const shaftEndY = end.y - Math.sin(angle) * (headLen * 0.65);

    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(shaftEndX, shaftEndY);
    ctx.strokeStyle = "rgba(0, 0, 0, 0.78)";
    ctx.lineWidth = outerCasingW;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(shaftEndX, shaftEndY);
    ctx.strokeStyle = shape.color;
    ctx.lineWidth = strokeW;
    ctx.shadowBlur = 10 * unit;
    ctx.shadowColor = shape.color;
    ctx.stroke();
    ctx.shadowBlur = 0;

    const leftX = end.x - headLen * Math.cos(angle - Math.PI / 6);
    const leftY = end.y - headLen * Math.sin(angle - Math.PI / 6);
    const rightX = end.x - headLen * Math.cos(angle + Math.PI / 6);
    const rightY = end.y - headLen * Math.sin(angle + Math.PI / 6);

    ctx.beginPath();
    ctx.moveTo(end.x, end.y);
    ctx.lineTo(leftX, leftY);
    ctx.lineTo(rightX, rightY);
    ctx.closePath();
    ctx.strokeStyle = "rgba(0, 0, 0, 0.85)";
    ctx.lineWidth = 3 * unit;
    ctx.stroke();
    ctx.fillStyle = shape.color;
    ctx.fill();
  } else if (shape.type === "laser" || pts.length < 3) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.strokeStyle = "rgba(0, 0, 0, 0.72)";
    ctx.lineWidth = outerCasingW;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.strokeStyle = shape.color;
    ctx.lineWidth = strokeW;
    ctx.shadowBlur = 14 * unit;
    ctx.shadowColor = shape.color;
    ctx.stroke();
    ctx.shadowBlur = 0;

    const endCapR = Math.max(3.5 * unit, strokeW * 0.75);
    for (const cap of [pts[0], pts[pts.length - 1]]) {
      ctx.beginPath();
      ctx.arc(cap.x, cap.y, endCapR, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.strokeStyle = shape.color;
      ctx.lineWidth = 2 * unit;
      ctx.stroke();
    }
  } else {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();

    ctx.fillStyle = hexWithAlpha(shape.color, shape.type === "no-go" ? 0.22 : 0.28);
    ctx.fill();

    ctx.strokeStyle = "rgba(0, 0, 0, 0.72)";
    ctx.lineWidth = outerCasingW;
    if (shape.type === "no-go") {
      ctx.setLineDash([12 * unit, 8 * unit]);
    }
    ctx.stroke();

    ctx.strokeStyle = shape.color;
    ctx.lineWidth = strokeW;
    ctx.shadowBlur = 10 * unit;
    ctx.shadowColor = shape.color;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.setLineDash([]);

    if (shape.type === "no-go") {
      const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
      const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const span = Math.min(
        Math.max(...xs) - Math.min(...xs),
        Math.max(...ys) - Math.min(...ys),
      );
      const half = Math.max(10 * unit, Math.min(28 * unit, span * 0.24));

      ctx.beginPath();
      ctx.moveTo(cx - half, cy - half);
      ctx.lineTo(cx + half, cy + half);
      ctx.moveTo(cx + half, cy - half);
      ctx.lineTo(cx - half, cy + half);
      ctx.strokeStyle = "rgba(0,0,0,0.8)";
      ctx.lineWidth = strokeW + 3 * unit;
      ctx.stroke();
      ctx.strokeStyle = shape.color;
      ctx.lineWidth = strokeW;
      ctx.stroke();
    }
  }

  ctx.restore();

  if (options?.showHandles) {
    renderShapeHandlesToCanvas(ctx, shape, w, h, options.hoveredPointIndex);
  }
}

export function renderHudBannerToCanvas(
  ctx: CanvasRenderingContext2D,
  keyframe: AnnotatorKeyframe,
  w: number,
  h: number,
  courseName?: string,
): void {
  const label = keyframe.label.trim().toUpperCase();
  const note = keyframe.note.trim().toUpperCase();
  if (!label && !note) return;

  const unit = Math.max(0.65, Math.min(w, h) / 720);
  const accent = getKeyframeAccentColor(keyframe);
  const padX = Math.round(18 * unit);
  const padY = Math.round(11 * unit);
  const margin = Math.round(24 * unit);
  const badgeFontSize = Math.round(22 * unit);
  const noteFontSize = Math.round(18 * unit);
  const courseFontSize = Math.round(13 * unit);

  ctx.save();

  ctx.font = `900 ${badgeFontSize}px system-ui, -apple-system, sans-serif`;
  const badgeTextW = label ? ctx.measureText(label).width : 0;
  const badgeBoxW = label ? badgeTextW + padX * 1.4 : 0;

  ctx.font = `700 ${noteFontSize}px system-ui, -apple-system, sans-serif`;
  const noteTextW = note ? ctx.measureText(note).width : 0;

  const gap = label && note ? Math.round(16 * unit) : 0;
  const barH = Math.round(Math.max(badgeFontSize, noteFontSize) + padY * 2.1);
  const contentW = badgeBoxW + gap + (note ? noteTextW + padX : 0);
  const maxBarW = w - margin * 2;
  const barW = Math.min(maxBarW, Math.max(badgeBoxW, contentW));

  const x = margin;
  const y = h - margin - barH;
  const radius = Math.round(6 * unit);

  ctx.fillStyle = "rgba(9, 9, 11, 0.88)";
  roundRectPath(ctx, x, y, barW, barH, radius);
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  ctx.lineWidth = Math.max(1, 1.5 * unit);
  ctx.stroke();

  if (label) {
    ctx.fillStyle = accent;
    roundRectPath(ctx, x, y, Math.min(badgeBoxW, barW), barH, radius);
    ctx.fill();

    ctx.fillStyle = isLightHex(accent) ? "#09090b" : "#ffffff";
    ctx.font = `900 ${badgeFontSize}px system-ui, -apple-system, sans-serif`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText(label, x + Math.min(badgeBoxW, barW) / 2, y + barH / 2 + unit);
  }

  if (note) {
    const textX = x + badgeBoxW + (label ? gap * 0.85 : padX);
    const availW = barW - (textX - x) - padX * 0.7;
    if (availW > 20) {
      ctx.fillStyle = "#fafafa";
      ctx.font = `700 ${noteFontSize}px system-ui, -apple-system, sans-serif`;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillText(note, textX, y + barH / 2 + unit, availW);
    }
  }

  const cleanCourse = (courseName || "").trim().toUpperCase();
  if (cleanCourse) {
    ctx.font = `800 ${courseFontSize}px system-ui, -apple-system, sans-serif`;
    const cw = ctx.measureText(cleanCourse).width + padX * 1.2;
    const ch = Math.round(courseFontSize + padY * 1.3);
    ctx.fillStyle = "rgba(9, 9, 11, 0.74)";
    roundRectPath(ctx, margin, margin, Math.min(cw, maxBarW), ch, Math.round(5 * unit));
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.lineWidth = Math.max(1, unit);
    ctx.stroke();

    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(
      cleanCourse,
      margin + padX * 0.6,
      margin + ch / 2 + unit * 0.5,
      maxBarW - padX * 1.2,
    );
  }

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
    showHandles?: boolean;
    selectedShapeId?: string | null;
    hoveredVertex?: VertexHit | null;
    activeEraserStroke?: AnnotatorMask | null;
  },
): void {
  const allMasks: AnnotatorMask[] = [
    ...(keyframe.masks || []),
    ...(options?.activeEraserStroke ? [options.activeEraserStroke] : []),
  ];

  const offscreen =
    allMasks.length > 0 ? getOffscreenOverlayCanvas(w, h) : null;
  const offCtx = offscreen ? offscreen.getContext("2d") : null;

  if (offscreen && offCtx) {
    offCtx.clearRect(0, 0, w, h);
    for (const shape of keyframe.shapes) {
      renderShapeToCanvas(offCtx, shape, w, h, { showHandles: false });
    }
    applyMaskStrokes(offCtx, allMasks, w, h);
    ctx.drawImage(offscreen, 0, 0);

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
      });
    }
  }

  if (options?.showHudOverlay !== false) {
    renderHudBannerToCanvas(ctx, keyframe, w, h, options?.courseName);
  }
}

export function renderEraserCursorToCanvas(
  ctx: CanvasRenderingContext2D,
  cursorPoint: Point2D,
  radiusScale: number,
  w: number,
  h: number,
): void {
  const brushW = getMaskBrushWidthPx(radiusScale, w, h);
  const cx = cursorPoint.x * w;
  const cy = cursorPoint.y * h;
  const r = brushW / 2;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
  ctx.fill();
  ctx.strokeStyle = "rgba(0, 0, 0, 0.85)";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 4]);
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
): void {
  if (points.length === 0) return;
  const unit = Math.max(0.65, Math.min(w, h) / 720);
  const strokeW = Math.max(2, strokeScale * 1.25 * unit);
  const preset = SHAPE_PRESETS[tool];
  const pts = points.map((p) => ({ x: p.x * w, y: p.y * h }));

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  if (cursorPoint) {
    const target = snapToClose ? pts[0] : { x: cursorPoint.x * w, y: cursorPoint.y * h };
    ctx.lineTo(target.x, target.y);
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

  const r = Math.max(6, 7 * unit);
  pts.forEach((p, idx) => {
    const isCloseTarget = idx === 0 && snapToClose;
    ctx.beginPath();
    ctx.arc(p.x, p.y, isCloseTarget ? r * 1.65 : r, 0, Math.PI * 2);
    ctx.fillStyle = isCloseTarget ? "#ffffff" : color;
    ctx.fill();
    ctx.strokeStyle = "#09090b";
    ctx.lineWidth = 2.2 * unit;
    ctx.stroke();
  });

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

function isLightHex(hex: string): boolean {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62;
}

/**
 * Generates a runnable Node.js + FFmpeg + Resvg 4K/60fps HD render script
 * matching the v2 multi-shape keyframe + non-destructive occlusion masks + HUD layout 1:1.
 */
export function buildNodeRenderScriptV2(project: AnnotatorProjectV2): string {
  const safeInput =
    project.sourceFilename.replace(/[^a-zA-Z0-9._-]/g, "_") || "input.mp4";
  const outputBase = slugifyFilenamePart(project.courseName, "asr_rules");
  const defaultOut = `${outputBase}_rules_4k.mp4`;
  const serialized = JSON.stringify(project, null, 2);

  return `#!/usr/bin/env node
/**
 * APEX SPEED RUN — Offline 4K HD Rules Video Render Pipeline (v2)
 *
 * Prerequisites:
 *   1. FFmpeg & ffprobe installed on PATH (brew install ffmpeg / apt install ffmpeg)
 *   2. Place this script next to your raw video file: "${safeInput}"
 *   3. Run:
 *        npm install @resvg/resvg-js
 *        node ${outputBase}_hd_render.mjs "${safeInput}" "${defaultOut}"
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { Resvg } from "@resvg/resvg-js";

const PROJECT = ${serialized};
const TARGET_FPS = PROJECT.fps || 60;

const inputPath = path.resolve(process.argv[2] || ${JSON.stringify(safeInput)});
const outputPath = path.resolve(process.argv[3] || ${JSON.stringify(defaultOut)});

if (!fs.existsSync(inputPath)) {
  console.error("Input video not found:", inputPath);
  process.exit(1);
}

function run(cmd, args) {
  return execFileSync(cmd, args, { stdio: ["ignore", "pipe", "inherit"] }).toString("utf8");
}

function escXml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function isLightHex(hex) {
  const c = String(hex || "").replace("#", "");
  if (c.length !== 6) return false;
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62;
}

function probeVideo(file) {
  const raw = run("ffprobe", [
    "-v", "error",
    "-show_entries", "stream=codec_type,width,height,r_frame_rate:format=duration",
    "-of", "json",
    file,
  ]);
  const info = JSON.parse(raw);
  const vStream = (info.streams || []).find((s) => s.codec_type === "video");
  const hasAudio = (info.streams || []).some((s) => s.codec_type === "audio");
  if (!vStream) throw new Error("No video stream detected in " + file);
  return {
    width: Number(vStream.width),
    height: Number(vStream.height),
    duration: Number(info.format?.duration || 0),
    hasAudio,
  };
}

function shapeToSvg(shape, w, h, unit) {
  const pts = (shape.points || []).map((p) => ({ x: p.x * w, y: p.y * h }));
  if (pts.length < 2) return "";
  const strokeW = Math.max(2, (shape.strokeScale || 4) * 1.35 * unit);
  const casingW = strokeW + 3.2 * unit;
  const ptsStr = pts.map((p) => \`\${p.x.toFixed(2)},\${p.y.toFixed(2)}\`).join(" ");

  if (shape.type === "arrow") {
    const start = pts[0];
    const end = pts[pts.length - 1];
    const angle = Math.atan2(end.y - start.y, end.x - start.x);
    const headLen = Math.max(16 * unit, strokeW * 3.8);
    const sx = end.x - Math.cos(angle) * (headLen * 0.65);
    const sy = end.y - Math.sin(angle) * (headLen * 0.65);
    const lx = end.x - headLen * Math.cos(angle - Math.PI / 6);
    const ly = end.y - headLen * Math.sin(angle - Math.PI / 6);
    const rx = end.x - headLen * Math.cos(angle + Math.PI / 6);
    const ry = end.y - headLen * Math.sin(angle + Math.PI / 6);
    return \`
      <line x1="\${start.x.toFixed(2)}" y1="\${start.y.toFixed(2)}" x2="\${sx.toFixed(2)}" y2="\${sy.toFixed(2)}" stroke="rgba(0,0,0,0.78)" stroke-width="\${casingW.toFixed(2)}" stroke-linecap="round" />
      <line x1="\${start.x.toFixed(2)}" y1="\${start.y.toFixed(2)}" x2="\${sx.toFixed(2)}" y2="\${sy.toFixed(2)}" stroke="\${shape.color}" stroke-width="\${strokeW.toFixed(2)}" stroke-linecap="round" filter="url(#glow)" />
      <polygon points="\${end.x.toFixed(2)},\${end.y.toFixed(2)} \${lx.toFixed(2)},\${ly.toFixed(2)} \${rx.toFixed(2)},\${ry.toFixed(2)}" fill="\${shape.color}" stroke="rgba(0,0,0,0.85)" stroke-width="\${(3 * unit).toFixed(2)}" stroke-linejoin="round" />
    \`;
  }

  if (shape.type === "laser" || pts.length < 3) {
    const capR = Math.max(3.5 * unit, strokeW * 0.75);
    const first = pts[0];
    const last = pts[pts.length - 1];
    return \`
      <polyline points="\${ptsStr}" fill="none" stroke="rgba(0,0,0,0.72)" stroke-width="\${casingW.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" />
      <polyline points="\${ptsStr}" fill="none" stroke="\${shape.color}" stroke-width="\${strokeW.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" filter="url(#glow)" />
      <circle cx="\${first.x.toFixed(2)}" cy="\${first.y.toFixed(2)}" r="\${capR.toFixed(2)}" fill="#ffffff" stroke="\${shape.color}" stroke-width="\${(2 * unit).toFixed(2)}" />
      <circle cx="\${last.x.toFixed(2)}" cy="\${last.y.toFixed(2)}" r="\${capR.toFixed(2)}" fill="#ffffff" stroke="\${shape.color}" stroke-width="\${(2 * unit).toFixed(2)}" />
    \`;
  }

  const isNoGo = shape.type === "no-go";
  const dash = isNoGo ? \`stroke-dasharray="\${(12 * unit).toFixed(1)} \${(8 * unit).toFixed(1)}"\` : "";
  const fillOpacity = isNoGo ? "0.22" : "0.28";
  let extra = "";
  if (isNoGo) {
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    const half = Math.max(10 * unit, 22 * unit);
    extra = \`
      <line x1="\${(cx - half).toFixed(1)}" y1="\${(cy - half).toFixed(1)}" x2="\${(cx + half).toFixed(1)}" y2="\${(cy + half).toFixed(1)}" stroke="rgba(0,0,0,0.8)" stroke-width="\${(strokeW + 3 * unit).toFixed(1)}" stroke-linecap="round" />
      <line x1="\${(cx + half).toFixed(1)}" y1="\${(cy - half).toFixed(1)}" x2="\${(cx - half).toFixed(1)}" y2="\${(cy + half).toFixed(1)}" stroke="rgba(0,0,0,0.8)" stroke-width="\${(strokeW + 3 * unit).toFixed(1)}" stroke-linecap="round" />
      <line x1="\${(cx - half).toFixed(1)}" y1="\${(cy - half).toFixed(1)}" x2="\${(cx + half).toFixed(1)}" y2="\${(cy + half).toFixed(1)}" stroke="\${shape.color}" stroke-width="\${strokeW.toFixed(1)}" stroke-linecap="round" />
      <line x1="\${(cx + half).toFixed(1)}" y1="\${(cy - half).toFixed(1)}" x2="\${(cx - half).toFixed(1)}" y2="\${(cy + half).toFixed(1)}" stroke="\${shape.color}" stroke-width="\${strokeW.toFixed(1)}" stroke-linecap="round" />
    \`;
  }
  return \`
    <polygon points="\${ptsStr}" fill="\${shape.color}" fill-opacity="\${fillOpacity}" stroke="rgba(0,0,0,0.72)" stroke-width="\${casingW.toFixed(2)}" stroke-linejoin="round" \${dash} />
    <polygon points="\${ptsStr}" fill="none" stroke="\${shape.color}" stroke-width="\${strokeW.toFixed(2)}" stroke-linejoin="round" \${dash} filter="url(#glow)" />
    \${extra}
  \`;
}

function masksToSvgDef(masks, w, h, unit) {
  if (!masks || masks.length === 0) return "";
  const paths = masks.map((m) => {
    const pts = (m.points || []).map((p) => ({ x: p.x * w, y: p.y * h }));
    if (pts.length === 0) return "";
    const brushW = Math.max(8, (m.radiusScale || 4) * 5.2 * unit);
    if (pts.length === 1) {
      return \`<circle cx="\${pts[0].x.toFixed(2)}" cy="\${pts[0].y.toFixed(2)}" r="\${(brushW / 2).toFixed(2)}" fill="black" />\`;
    }
    const ptsStr = pts.map((p) => \`\${p.x.toFixed(2)},\${p.y.toFixed(2)}\`).join(" ");
    return \`<polyline points="\${ptsStr}" fill="none" stroke="black" stroke-width="\${brushW.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" />\`;
  }).join("\\n");
  return \`<mask id="occlusion-mask"><rect width="\${w}" height="\${h}" fill="white" />\${paths}</mask>\`;
}

function renderKeyframeOverlayPng(kf, w, h, outFile) {
  const unit = Math.max(0.65, Math.min(w, h) / 720);
  const shapesSvg = (kf.shapes || []).map((s) => shapeToSvg(s, w, h, unit)).join("\\n");
  const hasMasks = Array.isArray(kf.masks) && kf.masks.length > 0;
  const maskDef = hasMasks ? masksToSvgDef(kf.masks, w, h, unit) : "";
  const wrappedShapes = hasMasks
    ? \`<g mask="url(#occlusion-mask)">\${shapesSvg}</g>\`
    : shapesSvg;

  let hudSvg = "";

  if (PROJECT.showHudOverlay !== false) {
    const label = String(kf.label || "").trim().toUpperCase();
    const note = String(kf.note || "").trim().toUpperCase();
    const accent = (kf.shapes && kf.shapes[0] && kf.shapes[0].color) || "#ffffff";
    const margin = Math.round(24 * unit);
    const padX = Math.round(18 * unit);
    const padY = Math.round(11 * unit);
    const badgeFont = Math.round(22 * unit);
    const noteFont = Math.round(18 * unit);
    const barH = Math.round(Math.max(badgeFont, noteFont) + padY * 2.1);
    const badgeW = label ? Math.round(label.length * badgeFont * 0.68 + padX * 1.4) : 0;
    const noteW = note ? Math.round(note.length * noteFont * 0.62 + padX * 1.5) : 0;
    const barW = Math.min(w - margin * 2, Math.max(badgeW, badgeW + noteW + (label && note ? padX : 0)));
    const y = h - margin - barH;
    const r = Math.round(6 * unit);

    if (label || note) {
      const badgeTextColor = isLightHex(accent) ? "#09090b" : "#ffffff";
      hudSvg += \`
        <rect x="\${margin}" y="\${y}" width="\${barW}" height="\${barH}" rx="\${r}" fill="rgba(9,9,11,0.88)" stroke="rgba(255,255,255,0.16)" stroke-width="\${Math.max(1, 1.5 * unit)}" />
        \${label ? \`<rect x="\${margin}" y="\${y}" width="\${Math.min(badgeW, barW)}" height="\${barH}" rx="\${r}" fill="\${accent}" />
        <text x="\${margin + Math.min(badgeW, barW) / 2}" y="\${y + barH / 2 + badgeFont * 0.34}" text-anchor="middle" font-family="sans-serif" font-weight="900" font-size="\${badgeFont}" fill="\${badgeTextColor}">\${escXml(label)}</text>\` : ""}
        \${note ? \`<text x="\${margin + badgeW + (label ? padX * 0.9 : padX)}" y="\${y + barH / 2 + noteFont * 0.34}" font-family="sans-serif" font-weight="700" font-size="\${noteFont}" fill="#fafafa">\${escXml(note)}</text>\` : ""}
      \`;
    }

    const course = String(PROJECT.courseName || "").trim().toUpperCase();
    if (course) {
      const cFont = Math.round(13 * unit);
      const cw = Math.min(w - margin * 2, Math.round(course.length * cFont * 0.66 + padX * 1.4));
      const ch = Math.round(cFont + padY * 1.3);
      hudSvg += \`
        <rect x="\${margin}" y="\${margin}" width="\${cw}" height="\${ch}" rx="\${Math.round(5 * unit)}" fill="rgba(9,9,11,0.74)" stroke="rgba(255,255,255,0.14)" stroke-width="\${Math.max(1, unit)}" />
        <text x="\${margin + padX * 0.65}" y="\${margin + ch / 2 + cFont * 0.34}" font-family="sans-serif" font-weight="800" font-size="\${cFont}" fill="#ffffff">\${escXml(course)}</text>
      \`;
    }
  }

  const svg = \`<svg xmlns="http://www.w3.org/2000/svg" width="\${w}" height="\${h}" viewBox="0 0 \${w} \${h}">
  <defs>
    <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="\${(5 * unit).toFixed(1)}" result="blur" />
      <feMerge>
        <feMergeNode in="blur" />
        <feMergeNode in="SourceGraphic" />
      </feMerge>
    </filter>
    \${maskDef}
  </defs>
  \${wrappedShapes}
  \${hudSvg}
</svg>\`;

  const resvg = new Resvg(svg, { fitTo: { mode: "width", value: w } });
  fs.writeFileSync(outFile, resvg.render().asPng());
}

const meta = probeVideo(inputPath);
const sorted = [...(PROJECT.keyframes || [])]
  .filter((k) => k.time >= 0 && k.time <= meta.duration && ((k.shapes && k.shapes.length > 0) || k.note))
  .sort((a, b) => a.time - b.time);

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "asr-rules-render-"));
const segmentFiles = [];

console.log(\`Probed \${meta.width}x\${meta.height}, duration \${meta.duration.toFixed(2)}s, \${sorted.length} freeze keyframes.\`);

try {
  let cursor = 0;
  let segIdx = 0;

  const encodeSlice = (start, end) => {
    if (end - start <= 0.01) return;
    const out = path.join(tmpDir, \`seg_\${String(segIdx++).padStart(3, "0")}.mp4\`);
    const args = [
      "-y",
      "-ss", start.toFixed(4),
      "-to", end.toFixed(4),
      "-i", inputPath,
      "-r", String(TARGET_FPS),
      "-c:v", "libx264",
      "-crf", "16",
      "-preset", "slow",
      "-pix_fmt", "yuv420p",
    ];
    if (meta.hasAudio) {
      args.push("-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2");
    } else {
      args.push("-an");
    }
    args.push(out);
    run("ffmpeg", args);
    segmentFiles.push(out);
  };

  for (let i = 0; i < sorted.length; i++) {
    const kf = sorted[i];
    encodeSlice(cursor, kf.time);

    if (kf.freezeDuration > 0.01) {
      const framePng = path.join(tmpDir, \`frame_\${i}.png\`);
      const overlayPng = path.join(tmpDir, \`overlay_\${i}.png\`);
      const freezeOut = path.join(tmpDir, \`seg_\${String(segIdx++).padStart(3, "0")}.mp4\`);

      run("ffmpeg", [
        "-y",
        "-ss", kf.time.toFixed(4),
        "-i", inputPath,
        "-frames:v", "1",
        framePng,
      ]);

      renderKeyframeOverlayPng(kf, meta.width, meta.height, overlayPng);

      const freezeArgs = [
        "-y",
        "-loop", "1",
        "-t", kf.freezeDuration.toFixed(4),
        "-i", framePng,
        "-i", overlayPng,
      ];
      if (meta.hasAudio) {
        freezeArgs.push(
          "-f", "lavfi",
          "-t", kf.freezeDuration.toFixed(4),
          "-i", "anullsrc=channel_layout=stereo:sample_rate=48000",
        );
      }
      freezeArgs.push(
        "-filter_complex", "[0:v][1:v]overlay=0:0:format=auto,format=yuv420p[v]",
        "-map", "[v]",
      );
      if (meta.hasAudio) {
        freezeArgs.push("-map", "2:a", "-c:a", "aac", "-b:a", "192k", "-shortest");
      } else {
        freezeArgs.push("-an");
      }
      freezeArgs.push(
        "-r", String(TARGET_FPS),
        "-c:v", "libx264",
        "-crf", "16",
        "-preset", "slow",
        "-pix_fmt", "yuv420p",
        freezeOut,
      );
      run("ffmpeg", freezeArgs);
      segmentFiles.push(freezeOut);
    }

    cursor = kf.time;
  }

  encodeSlice(cursor, meta.duration);

  const concatList = path.join(tmpDir, "concat.txt");
  fs.writeFileSync(
    concatList,
    segmentFiles.map((f) => \`file '\${f.replace(/'/g, "'\\\\''")}'\`).join("\\n"),
  );

  run("ffmpeg", [
    "-y",
    "-f", "concat",
    "-safe", "0",
    "-i", concatList,
    "-c", "copy",
    "-movflags", "+faststart",
    outputPath,
  ]);

  console.log("HD rules video render complete:", outputPath);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
`;
}
