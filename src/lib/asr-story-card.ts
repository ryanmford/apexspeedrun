import {
  ACTIVE_SEASON_LABEL,
  createSlug,
  formatCourseDifficulty,
  formatLocation,
  getCombinedFlags,
} from "./asr-utils";
import {
  useAppStore,
  type StoryCardPreviewPayload,
} from "../store/useAppStore";
import { isInAppWebView } from "./z-layers";
import type { CourseData, PlayerProfile } from "../types";

export type StoryCardOutcome =
  | "previewed"
  | "shared"
  | "downloaded"
  | "cancelled"
  | "failed";

export interface StoryCardRunItem {
  courseName: string;
  timeSec: number;
  lq: number;
  rank?: number | string;
}

export interface StoryCardInput {
  player: PlayerProfile;
  mode: "all-time" | "2026";
  rank: number | string;
  lq: number;
  courses: number;
  runs: number;
  wins: number;
  topRuns: StoryCardRunItem[];
}

export interface SetterStoryCardSetItem {
  courseName: string;
  location?: string;
  role?: "LEAD" | "ASSIST" | string;
  runs: number;
  lengthMeters?: number | null;
}

export interface SetterStoryCardInput {
  player: PlayerProfile;
  setterRank?: number | string | null;
  setterLevelLabel: string;
  isCertified?: boolean;
  sets: number;
  leads: number;
  assists: number;
  impact: number;
  avgLengthMeters: number;
  coins: number;
  topSets: SetterStoryCardSetItem[];
}

export interface CourseStoryCardLeaderItem {
  athleteName: string;
  flags?: string;
  timeSec: number;
  lq: number;
  rank: number;
  division?: "M" | "F";
}

export interface CourseStoryCardInput {
  course: CourseData;
  mode: "all-time" | "2026";
  division: "M" | "F";
  mensRecordSec: number;
  mensHolder?: string;
  womensRecordSec: number;
  womensHolder?: string;
  totalPlayers: number;
  totalRuns: number;
  setterLabel?: string;
  topLeaders: CourseStoryCardLeaderItem[];
}

const DISPLAY_FONT =
  '"Space Grotesk", "Inter", "Apple Color Emoji", "Noto Color Emoji", system-ui, sans-serif';
const SANS_FONT = '"Inter", system-ui, sans-serif';
const MONO_FONT = '"JetBrains Mono", ui-monospace, monospace';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed.trimEnd()}…`;
}

async function waitForStoryFonts(): Promise<void> {
  if (typeof document !== "undefined" && document.fonts?.ready) {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 600)),
      ]);
    } catch {
      // Proceed with fallback system fonts if font readiness rejects
    }
  }
}

function drawObsidianStoryBase(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  rightBadgeText: string,
) {
  ctx.fillStyle = "#030303";
  ctx.fillRect(0, 0, width, height);

  const topGlow = ctx.createRadialGradient(540, 260, 40, 540, 260, 760);
  topGlow.addColorStop(0, "rgba(244, 121, 47, 0.25)");
  topGlow.addColorStop(0.55, "rgba(214, 83, 23, 0.09)");
  topGlow.addColorStop(1, "rgba(3, 3, 3, 0)");
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = "rgba(255, 255, 255, 0.035)";
  ctx.lineWidth = 1;
  for (let y = 160; y < height; y += 160) {
    ctx.beginPath();
    ctx.moveTo(72, y);
    ctx.lineTo(width - 72, y);
    ctx.stroke();
  }

  drawRoundedRect(ctx, 48, 48, width - 96, height - 96, 40);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = "#f4792f";
  drawRoundedRect(ctx, 96, 108, 14, 42, 7);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.font = `800 32px ${DISPLAY_FONT}`;
  ctx.textBaseline = "middle";
  ctx.fillText("APEX SPEED RUN", 128, 129);

  ctx.font = `700 21px ${MONO_FONT}`;
  const badgeText = fitText(ctx, rightBadgeText.toUpperCase(), 380);
  const badgeTextW = ctx.measureText(badgeText).width;
  const badgeW = badgeTextW + 44;
  const badgeX = width - 96 - badgeW;
  drawRoundedRect(ctx, badgeX, 102, badgeW, 54, 16);
  ctx.fillStyle = "rgba(244, 121, 47, 0.14)";
  ctx.fill();
  ctx.strokeStyle = "rgba(244, 121, 47, 0.45)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#f99b52";
  ctx.fillText(badgeText, badgeX + 22, 129);
  ctx.textBaseline = "alphabetic";
}

function drawStoryFooter(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  canonicalPath: string,
) {
  const footerY = height - 132;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(96, footerY - 46);
  ctx.lineTo(width - 96, footerY - 46);
  ctx.stroke();

  ctx.font = `800 24px ${MONO_FONT}`;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(fitText(ctx, canonicalPath, 540), 96, footerY);

  ctx.textAlign = "right";
  ctx.font = `800 22px ${SANS_FONT}`;
  ctx.fillStyle = "#f4792f";
  ctx.fillText("EVERYBODY OWNS THE MAP", width - 96, footerY);
  ctx.textAlign = "left";
}

function encodeCanvasPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Failed to encode story card PNG"));
      },
      "image/png",
      1,
    );
  });
}

export function blobToDataUrl(blob: Blob): Promise<string | null> {
  if (typeof FileReader === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const reader = new FileReader();
      reader.onload = () => {
        resolve(typeof reader.result === "string" ? reader.result : null);
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    } catch {
      resolve(null);
    }
  });
}

function isShareAbortError(err: unknown): boolean {
  return (
    (typeof DOMException !== "undefined" &&
      err instanceof DOMException &&
      err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError")
  );
}

export function canNativeShareStoryCard(
  blob: Blob,
  filename: string,
): boolean {
  if (
    typeof navigator === "undefined" ||
    typeof navigator.share !== "function" ||
    typeof navigator.canShare !== "function" ||
    typeof File !== "function"
  ) {
    return false;
  }
  try {
    const file = new File([blob], filename, {
      type: "image/png",
      lastModified: Date.now(),
    });
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export function canCopyStoryCardToClipboard(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.clipboard?.write === "function" &&
    typeof ClipboardItem !== "undefined"
  );
}

export async function copyStoryCardBlobToClipboard(
  blob: Blob,
): Promise<boolean> {
  if (!canCopyStoryCardToClipboard()) return false;
  try {
    await navigator.clipboard.write([
      new ClipboardItem({ "image/png": blob }),
    ]);
    return true;
  } catch {
    return false;
  }
}

export function downloadStoryCardBlob(
  blob: Blob,
  filename: string,
  precomputedDataUrl?: string | null,
): StoryCardOutcome {
  if (typeof document === "undefined") {
    return "failed";
  }
  try {
    const useDataHref = Boolean(precomputedDataUrl) && isInAppWebView();
    if (!useDataHref && typeof URL === "undefined") {
      return "failed";
    }
    const href = useDataHref
      ? (precomputedDataUrl as string)
      : URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = href;
    link.download = filename;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
    if (!useDataHref && typeof window !== "undefined") {
      window.setTimeout(() => URL.revokeObjectURL(href), 10_000);
    }
    return "downloaded";
  } catch {
    return "failed";
  }
}

export async function nativeShareStoryCardBlob(
  blob: Blob,
  filename: string,
  shareTitle: string,
  precomputedDataUrl?: string | null,
): Promise<StoryCardOutcome> {
  if (!canNativeShareStoryCard(blob, filename)) {
    return downloadStoryCardBlob(blob, filename, precomputedDataUrl);
  }
  const file = new File([blob], filename, {
    type: "image/png",
    lastModified: Date.now(),
  });
  try {
    await navigator.share({
      title: shareTitle,
      files: [file],
    });
    return "shared";
  } catch (err) {
    if (isShareAbortError(err)) {
      return "cancelled";
    }
    // Some Android/Samsung Intent targets reject combined { title, files } payloads
    // even when canShare({ files }) returned true — retry files-only before falling back.
    try {
      await navigator.share({ files: [file] });
      return "shared";
    } catch (retryErr) {
      if (isShareAbortError(retryErr)) {
        return "cancelled";
      }
      return downloadStoryCardBlob(blob, filename, precomputedDataUrl);
    }
  }
}

function presentOrDownloadStoryCard(
  payload: StoryCardPreviewPayload,
): StoryCardOutcome {
  if (typeof window !== "undefined" && typeof document !== "undefined") {
    useAppStore.getState().openStoryCardPreview(payload);
    return "previewed";
  }
  return downloadStoryCardBlob(payload.blob, payload.filename);
}

export async function renderAthleteStoryCardBlob(
  input: StoryCardInput,
): Promise<Blob> {
  await waitForStoryFonts();

  const width = 1080;
  const height = 1920;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable");
  }

  const modeBadge =
    input.mode === "2026" ? `${ACTIVE_SEASON_LABEL} SEASON` : "ALL-TIME RECORD";
  drawObsidianStoryBase(ctx, width, height, modeBadge);

  // Athlete Name + Location
  const flags = getCombinedFlags(input.player).trim();
  const rawName = (input.player.name || "PLAYER").toUpperCase();
  const headline = flags ? `${flags} ${rawName}` : rawName;

  let nameFontPx = 76;
  ctx.font = `800 ${nameFontPx}px ${DISPLAY_FONT}`;
  while (nameFontPx > 44 && ctx.measureText(headline).width > width - 192) {
    nameFontPx -= 4;
    ctx.font = `800 ${nameFontPx}px ${DISPLAY_FONT}`;
  }
  ctx.fillStyle = "#ffffff";
  ctx.fillText(fitText(ctx, headline, width - 192), 96, 272);

  const divLabel =
    input.player.gender === "F" ? "WOMEN'S DIVISION" : "MEN'S DIVISION";
  const locText = formatLocation(input.player).toUpperCase();
  const subline =
    locText && locText !== "UNKNOWN" ? `${divLabel}  /  ${locText}` : divLabel;
  ctx.font = `700 25px ${SANS_FONT}`;
  ctx.fillStyle = "#a1a1aa";
  ctx.fillText(fitText(ctx, subline, width - 192), 96, 324);

  // Hero LQ + Rank Card
  drawRoundedRect(ctx, 96, 376, width - 192, 330, 32);
  ctx.fillStyle = "rgba(24, 24, 27, 0.85)";
  ctx.fill();
  ctx.strokeStyle = "rgba(244, 121, 47, 0.35)";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.font = `800 22px ${MONO_FONT}`;
  ctx.fillStyle = "#f99b52";
  ctx.fillText("LOCOMOTIVE QUOTIENT (LQ)", 140, 434);

  ctx.font = `800 148px ${MONO_FONT}`;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(Number(input.lq || 0).toFixed(2), 136, 588);

  const rankStr =
    input.rank && String(input.rank) !== "UR" ? `#${input.rank}` : "UR";
  ctx.font = `800 22px ${MONO_FONT}`;
  ctx.fillStyle = "#a1a1aa";
  ctx.textAlign = "right";
  ctx.fillText("GLOBAL RANK", width - 140, 434);

  ctx.font = `800 96px ${DISPLAY_FONT}`;
  ctx.fillStyle = rankStr === "UR" ? "#71717a" : "#f4792f";
  ctx.fillText(rankStr, width - 140, 560);

  const crRate =
    input.courses > 0
      ? ((input.wins / input.courses) * 100).toFixed(2)
      : "0.00";
  ctx.font = `700 23px ${MONO_FONT}`;
  ctx.fillStyle = "#a1a1aa";
  ctx.fillText(`${crRate}% CR RATE`, width - 140, 648);
  ctx.textAlign = "left";

  ctx.font = `600 23px ${SANS_FONT}`;
  ctx.fillStyle = "#71717a";
  ctx.fillText("100.00 LQ = ALL-TIME COURSE RECORD PACE", 140, 648);

  // 3-Column KPI Strip (Courses, Verified Runs, Course Records)
  const kpiY = 738;
  const kpiH = 176;
  const gap = 24;
  const colW = (width - 192 - gap * 2) / 3;
  const kpis = [
    { label: "COURSES", value: String(input.courses || 0), accent: "#ffffff" },
    {
      label: "VERIFIED RUNS",
      value: String(input.runs || 0),
      accent: "#ffffff",
    },
    {
      label: "COURSE RECORDS",
      value: String(input.wins || 0),
      accent: "#f4792f",
    },
  ];

  kpis.forEach((kpi, idx) => {
    const x = 96 + idx * (colW + gap);
    drawRoundedRect(ctx, x, kpiY, colW, kpiH, 24);
    ctx.fillStyle = "rgba(24, 24, 27, 0.72)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = `800 20px ${SANS_FONT}`;
    ctx.fillStyle = "#71717a";
    ctx.fillText(kpi.label, x + 28, kpiY + 52);

    ctx.font = `800 64px ${MONO_FONT}`;
    ctx.fillStyle = kpi.accent;
    ctx.fillText(kpi.value, x + 28, kpiY + 136);
  });

  // Top Verified Runs List (up to 4)
  ctx.font = `800 24px ${SANS_FONT}`;
  ctx.fillStyle = "#71717a";
  ctx.fillText("TOP VERIFIED COURSES", 96, 984);

  const topRuns = input.topRuns.slice(0, 4);
  if (topRuns.length === 0) {
    drawRoundedRect(ctx, 96, 1014, width - 192, 160, 24);
    ctx.fillStyle = "rgba(24, 24, 27, 0.55)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.07)";
    ctx.stroke();
    ctx.font = `700 28px ${SANS_FONT}`;
    ctx.fillStyle = "#71717a";
    ctx.fillText("NO VERIFIED RUNS LOGGED IN THIS SEASON YET", 136, 1104);
  } else {
    topRuns.forEach((run, idx) => {
      const rowY = 1012 + idx * 164;
      const isWr = Number(run.rank) === 1 || run.lq >= 99.995;
      drawRoundedRect(ctx, 96, rowY, width - 192, 142, 24);
      ctx.fillStyle = isWr
        ? "rgba(244, 121, 47, 0.1)"
        : "rgba(24, 24, 27, 0.68)";
      ctx.fill();
      ctx.strokeStyle = isWr
        ? "rgba(244, 121, 47, 0.35)"
        : "rgba(255, 255, 255, 0.08)";
      ctx.lineWidth = 2;
      ctx.stroke();

      const rankBadge =
        run.rank !== undefined && run.rank !== null && run.rank !== ""
          ? Number(run.rank) === 1
            ? "#1 CR"
            : `#${run.rank}`
          : `#${idx + 1}`;

      ctx.font = `800 24px ${MONO_FONT}`;
      ctx.fillStyle = isWr ? "#f99b52" : "#a1a1aa";
      ctx.fillText(rankBadge, 132, rowY + 60);

      ctx.font = `800 34px ${DISPLAY_FONT}`;
      ctx.fillStyle = "#ffffff";
      ctx.fillText(
        fitText(ctx, String(run.courseName || "").toUpperCase(), 520),
        132,
        rowY + 110,
      );

      ctx.textAlign = "right";
      ctx.font = `800 40px ${MONO_FONT}`;
      ctx.fillStyle = "#ffffff";
      ctx.fillText(
        `${Number(run.lq || 0).toFixed(2)} LQ`,
        width - 132,
        rowY + 66,
      );

      ctx.font = `700 26px ${MONO_FONT}`;
      ctx.fillStyle = "#a1a1aa";
      ctx.fillText(
        run.timeSec > 0 ? Number(run.timeSec).toFixed(2) : "—",
        width - 132,
        rowY + 110,
      );
      ctx.textAlign = "left";
    });
  }

  const slug = createSlug(input.player.name || "player") || "player";
  drawStoryFooter(ctx, width, height, `apexspeedrun.com/players/${slug}`);

  return encodeCanvasPng(canvas);
}

export async function renderSetterStoryCardBlob(
  input: SetterStoryCardInput,
): Promise<Blob> {
  await waitForStoryFonts();

  const width = 1080;
  const height = 1920;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable");
  }

  const badgeText = input.isCertified
    ? "CERTIFIED SETTER"
    : input.setterLevelLabel || "COURSE SETTER";
  drawObsidianStoryBase(ctx, width, height, badgeText);

  const flags = getCombinedFlags(input.player).trim();
  const rawName = (input.player.name || "SETTER").toUpperCase();
  const headline = flags ? `${flags} ${rawName}` : rawName;

  let nameFontPx = 76;
  ctx.font = `800 ${nameFontPx}px ${DISPLAY_FONT}`;
  while (nameFontPx > 44 && ctx.measureText(headline).width > width - 192) {
    nameFontPx -= 4;
    ctx.font = `800 ${nameFontPx}px ${DISPLAY_FONT}`;
  }
  ctx.fillStyle = "#ffffff";
  ctx.fillText(fitText(ctx, headline, width - 192), 96, 272);

  const rolePrefix = (input.setterLevelLabel || "COURSE SETTER").toUpperCase();
  const locText = formatLocation(input.player).toUpperCase();
  const subline =
    locText && locText !== "UNKNOWN"
      ? `${rolePrefix}  /  ${locText}`
      : rolePrefix;
  ctx.font = `700 25px ${SANS_FONT}`;
  ctx.fillStyle = "#a1a1aa";
  ctx.fillText(fitText(ctx, subline, width - 192), 96, 324);

  // Hero Setter Impact Card
  drawRoundedRect(ctx, 96, 376, width - 192, 330, 32);
  ctx.fillStyle = "rgba(24, 24, 27, 0.85)";
  ctx.fill();
  ctx.strokeStyle = "rgba(244, 121, 47, 0.35)";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.font = `800 22px ${MONO_FONT}`;
  ctx.fillStyle = "#f99b52";
  ctx.fillText("SETTER IMPACT (VERIFIED RUNS)", 140, 434);

  ctx.font = `800 144px ${MONO_FONT}`;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(String(Math.round(Number(input.impact || 0))), 136, 588);

  const hasRank =
    input.setterRank !== undefined &&
    input.setterRank !== null &&
    String(input.setterRank) !== "" &&
    String(input.setterRank) !== "UR" &&
    Number(input.setterRank) > 0;
  const rankStr = hasRank ? `#${input.setterRank}` : "ACTIVE";

  ctx.textAlign = "right";
  ctx.font = `800 22px ${MONO_FONT}`;
  ctx.fillStyle = "#a1a1aa";
  ctx.fillText("SETTER RANK", width - 140, 434);

  ctx.font = `800 ${hasRank ? 94 : 58}px ${DISPLAY_FONT}`;
  ctx.fillStyle = "#f4792f";
  ctx.fillText(rankStr, width - 140, hasRank ? 560 : 542);

  ctx.font = `700 23px ${MONO_FONT}`;
  ctx.fillStyle = "#a1a1aa";
  ctx.fillText(
    `${Number(input.coins || 0).toFixed(2)} COINS`,
    width - 140,
    648,
  );
  ctx.textAlign = "left";

  ctx.font = `600 23px ${SANS_FONT}`;
  ctx.fillStyle = "#71717a";
  ctx.fillText("COMMUNITY RUNS LOGGED ON DESIGNED COURSES", 140, 648);

  // 3-Column KPI Strip
  const kpiY = 738;
  const kpiH = 176;
  const gap = 24;
  const colW = (width - 192 - gap * 2) / 3;
  const kpis = [
    {
      label: "COURSES SET",
      value: String(Math.round(Number(input.sets || 0))),
      accent: "#ffffff",
    },
    {
      label: "LEAD / ASSIST",
      value: `${Math.round(Number(input.leads || 0))} / ${Math.round(Number(input.assists || 0))}`,
      accent: "#ffffff",
    },
    {
      label: "AVG LENGTH",
      value:
        Number(input.avgLengthMeters || 0) > 0
          ? `${Number(input.avgLengthMeters).toFixed(2)}m`
          : "—",
      accent: "#f4792f",
    },
  ];

  kpis.forEach((kpi, idx) => {
    const x = 96 + idx * (colW + gap);
    drawRoundedRect(ctx, x, kpiY, colW, kpiH, 24);
    ctx.fillStyle = "rgba(24, 24, 27, 0.72)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = `800 20px ${SANS_FONT}`;
    ctx.fillStyle = "#71717a";
    ctx.fillText(kpi.label, x + 28, kpiY + 52);

    let kpiFontPx = 56;
    ctx.font = `800 ${kpiFontPx}px ${MONO_FONT}`;
    while (kpiFontPx > 34 && ctx.measureText(kpi.value).width > colW - 56) {
      kpiFontPx -= 4;
      ctx.font = `800 ${kpiFontPx}px ${MONO_FONT}`;
    }
    ctx.fillStyle = kpi.accent;
    ctx.fillText(kpi.value, x + 28, kpiY + 136);
  });

  // Top Set Courses List (up to 4)
  ctx.font = `800 24px ${SANS_FONT}`;
  ctx.fillStyle = "#71717a";
  ctx.fillText("TOP DESIGNED COURSES BY IMPACT", 96, 984);

  const topSets = input.topSets.slice(0, 4);
  if (topSets.length === 0) {
    drawRoundedRect(ctx, 96, 1014, width - 192, 160, 24);
    ctx.fillStyle = "rgba(24, 24, 27, 0.55)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.07)";
    ctx.stroke();
    ctx.font = `700 28px ${SANS_FONT}`;
    ctx.fillStyle = "#71717a";
    ctx.fillText("NO VERIFIED COURSE SETS LOGGED YET", 136, 1104);
  } else {
    topSets.forEach((setItem, idx) => {
      const rowY = 1012 + idx * 164;
      const isLead = String(setItem.role || "LEAD").toUpperCase() === "LEAD";
      drawRoundedRect(ctx, 96, rowY, width - 192, 142, 24);
      ctx.fillStyle =
        idx === 0 ? "rgba(244, 121, 47, 0.1)" : "rgba(24, 24, 27, 0.68)";
      ctx.fill();
      ctx.strokeStyle =
        idx === 0 ? "rgba(244, 121, 47, 0.35)" : "rgba(255, 255, 255, 0.08)";
      ctx.lineWidth = 2;
      ctx.stroke();

      const roleTag = isLead ? `#${idx + 1} / LEAD` : `#${idx + 1} / ASSIST`;
      ctx.font = `800 22px ${MONO_FONT}`;
      ctx.fillStyle = isLead ? "#f99b52" : "#a1a1aa";
      ctx.fillText(roleTag, 132, rowY + 56);

      ctx.font = `800 34px ${DISPLAY_FONT}`;
      ctx.fillStyle = "#ffffff";
      ctx.fillText(
        fitText(ctx, String(setItem.courseName || "").toUpperCase(), 520),
        132,
        rowY + 110,
      );

      ctx.textAlign = "right";
      ctx.font = `800 38px ${MONO_FONT}`;
      ctx.fillStyle = "#ffffff";
      ctx.fillText(
        `${Math.round(Number(setItem.runs || 0))} RUNS`,
        width - 132,
        rowY + 66,
      );

      const subRight =
        setItem.lengthMeters && Number(setItem.lengthMeters) > 0
          ? `${Number(setItem.lengthMeters).toFixed(2)}m`
          : setItem.location
            ? String(setItem.location).toUpperCase()
            : "VERIFIED";
      ctx.font = `700 23px ${MONO_FONT}`;
      ctx.fillStyle = "#a1a1aa";
      ctx.fillText(fitText(ctx, subRight, 280), width - 132, rowY + 110);
      ctx.textAlign = "left";
    });
  }

  const slug = createSlug(input.player.name || "setter") || "setter";
  drawStoryFooter(ctx, width, height, `apexspeedrun.com/setters/${slug}`);

  return encodeCanvasPng(canvas);
}

function parseCourseMetric(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).trim().replace(/[^0-9.+-]/g, "");
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

export async function renderCourseStoryCardBlob(
  input: CourseStoryCardInput,
): Promise<Blob> {
  await waitForStoryFonts();

  const width = 1080;
  const height = 1920;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable");
  }

  const formattedDifficulty = formatCourseDifficulty(input.course.difficulty, {
    withEmoji: false,
  });
  const modeBadge =
    input.mode === "2026"
      ? `${ACTIVE_SEASON_LABEL} COURSE BOARD`
      : formattedDifficulty
        ? `OFFICIAL / ${formattedDifficulty.toUpperCase()}`
        : "OFFICIAL COURSE";
  drawObsidianStoryBase(ctx, width, height, modeBadge);

  const flags = getCombinedFlags(input.course).trim();
  const rawName = (input.course.name || "COURSE").toUpperCase();
  const headline = flags ? `${flags} ${rawName}` : rawName;

  let nameFontPx = 74;
  ctx.font = `800 ${nameFontPx}px ${DISPLAY_FONT}`;
  while (nameFontPx > 42 && ctx.measureText(headline).width > width - 192) {
    nameFontPx -= 4;
    ctx.font = `800 ${nameFontPx}px ${DISPLAY_FONT}`;
  }
  ctx.fillStyle = "#ffffff";
  ctx.fillText(fitText(ctx, headline, width - 192), 96, 272);

  const locText = formatLocation(input.course).toUpperCase();
  const setterBit = input.setterLabel
    ? `SET BY ${input.setterLabel.toUpperCase()}`
    : "";
  const subline = [
    locText && locText !== "UNKNOWN" ? locText : "OUTDOOR DIGITAL LANDMARK",
    setterBit,
  ]
    .filter(Boolean)
    .join("  /  ");
  ctx.font = `700 24px ${SANS_FONT}`;
  ctx.fillStyle = "#a1a1aa";
  ctx.fillText(fitText(ctx, subline, width - 192), 96, 324);

  // Split Men's & Women's Course Record Hero Cards
  const recCardY = 376;
  const recCardH = 296;
  const recGap = 24;
  const recW = (width - 192 - recGap) / 2;
  const recCards = [
    {
      label:
        input.mode === "2026"
          ? `MEN'S ${ACTIVE_SEASON_LABEL} BEST`
          : "MEN'S RECORD",
      timeSec: input.mensRecordSec,
      holder: input.mensHolder,
      active: input.division === "M",
    },
    {
      label:
        input.mode === "2026"
          ? `WOMEN'S ${ACTIVE_SEASON_LABEL} BEST`
          : "WOMEN'S RECORD",
      timeSec: input.womensRecordSec,
      holder: input.womensHolder,
      active: input.division === "F",
    },
  ];

  recCards.forEach((card, idx) => {
    const x = 96 + idx * (recW + recGap);
    drawRoundedRect(ctx, x, recCardY, recW, recCardH, 28);
    ctx.fillStyle = card.active
      ? "rgba(24, 24, 27, 0.92)"
      : "rgba(24, 24, 27, 0.72)";
    ctx.fill();
    ctx.strokeStyle = card.active
      ? "rgba(244, 121, 47, 0.45)"
      : "rgba(255, 255, 255, 0.1)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = `800 20px ${MONO_FONT}`;
    ctx.fillStyle = card.active ? "#f99b52" : "#a1a1aa";
    ctx.fillText(card.label, x + 32, recCardY + 54);

    const hasTime = Number(card.timeSec) > 0 && Number.isFinite(card.timeSec);
    const timeText = hasTime ? Number(card.timeSec).toFixed(2) : "OPEN";
    ctx.font = `800 ${hasTime ? 76 : 64}px ${MONO_FONT}`;
    ctx.fillStyle = hasTime ? "#ffffff" : "#71717a";
    ctx.fillText(timeText, x + 32, recCardY + 168);

    const holderText = hasTime
      ? (card.holder || "VERIFIED HOLDER").toUpperCase()
      : "UNCLAIMED RECORD";
    ctx.font = `700 22px ${SANS_FONT}`;
    ctx.fillStyle = hasTime ? "#a1a1aa" : "#52525b";
    ctx.fillText(fitText(ctx, holderText, recW - 64), x + 32, recCardY + 240);
  });

  // 4-Column Course DNA Strip
  const formatCompactMeters = (val: number | null, prefix = ""): string => {
    if (val === null || !Number.isFinite(val)) return "—";
    const numStr = Number.isInteger(val)
      ? val.toLocaleString("en-US")
      : val.toLocaleString("en-US", { maximumFractionDigits: 2 });
    return `${prefix}${numStr}m`;
  };
  const parsedLen = parseCourseMetric(input.course.length);
  const parsedElev = parseCourseMetric(input.course.elevation);
  const elevRaw = String(input.course.elevation ?? "").trim();
  const isSignedDeltaElev = elevRaw.startsWith("+") || elevRaw.startsWith("-");
  const elevPrefix =
    parsedElev !== null && parsedElev > 0 && elevRaw.startsWith("+") ? "+" : "";
  const checkpointsStr = String(input.course.checkpoints ?? "").trim();

  const dnaY = 704;
  const dnaH = 166;
  const dnaGap = 18;
  const dnaW = (width - 192 - dnaGap * 3) / 4;
  const dnaItems = [
    {
      label: "LENGTH",
      value:
        parsedLen !== null && parsedLen > 0
          ? formatCompactMeters(parsedLen)
          : "—",
    },
    {
      label: isSignedDeltaElev ? "ELEVATION" : "ALTITUDE",
      value:
        parsedElev !== null
          ? formatCompactMeters(parsedElev, elevPrefix)
          : "—",
    },
    checkpointsStr
      ? {
          label: "CHECKPOINTS",
          value: checkpointsStr,
        }
      : {
          label: "RUNS",
          value: String(Math.round(Number(input.totalRuns || 0))),
        },
    {
      label: "PLAYERS",
      value: String(Math.round(Number(input.totalPlayers || 0))),
    },
  ];

  dnaItems.forEach((item, idx) => {
    const x = 96 + idx * (dnaW + dnaGap);
    drawRoundedRect(ctx, x, dnaY, dnaW, dnaH, 22);
    ctx.fillStyle = "rgba(24, 24, 27, 0.72)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = `800 17px ${SANS_FONT}`;
    ctx.fillStyle = "#71717a";
    ctx.fillText(item.label, x + 22, dnaY + 48);

    let valPx = 42;
    ctx.font = `800 ${valPx}px ${MONO_FONT}`;
    while (valPx > 26 && ctx.measureText(item.value).width > dnaW - 44) {
      valPx -= 3;
      ctx.font = `800 ${valPx}px ${MONO_FONT}`;
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillText(item.value, x + 22, dnaY + 124);
  });

  // Top Leaderboard Podium List (up to 4)
  const divTitle =
    input.division === "F"
      ? `WOMEN'S ${input.mode === "2026" ? ACTIVE_SEASON_LABEL : "ALL-TIME"} LEADERBOARD`
      : `MEN'S ${input.mode === "2026" ? ACTIVE_SEASON_LABEL : "ALL-TIME"} LEADERBOARD`;
  ctx.font = `800 24px ${SANS_FONT}`;
  ctx.fillStyle = "#71717a";
  ctx.fillText(divTitle, 96, 944);

  ctx.textAlign = "right";
  ctx.font = `700 22px ${MONO_FONT}`;
  ctx.fillStyle = "#52525b";
  ctx.fillText(
    `${Math.round(Number(input.totalRuns || 0))} VERIFIED RUNS`,
    width - 96,
    944,
  );
  ctx.textAlign = "left";

  const leaders = input.topLeaders.slice(0, 4);
  if (leaders.length === 0) {
    drawRoundedRect(ctx, 96, 976, width - 192, 168, 24);
    ctx.fillStyle = "rgba(24, 24, 27, 0.55)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.07)";
    ctx.stroke();
    ctx.font = `700 28px ${SANS_FONT}`;
    ctx.fillStyle = "#71717a";
    ctx.fillText("CLOCK IS OPEN — LOG THE FIRST VERIFIED TIME", 136, 1070);
  } else {
    leaders.forEach((leader, idx) => {
      const rowY = 976 + idx * 170;
      const isFirst = Number(leader.rank) === 1;
      drawRoundedRect(ctx, 96, rowY, width - 192, 148, 24);
      ctx.fillStyle = isFirst
        ? "rgba(244, 121, 47, 0.1)"
        : "rgba(24, 24, 27, 0.68)";
      ctx.fill();
      ctx.strokeStyle = isFirst
        ? "rgba(244, 121, 47, 0.35)"
        : "rgba(255, 255, 255, 0.08)";
      ctx.lineWidth = 2;
      ctx.stroke();

      const rankBadge = isFirst ? "#1 CR" : `#${leader.rank}`;
      ctx.font = `800 24px ${MONO_FONT}`;
      ctx.fillStyle = isFirst ? "#f99b52" : "#a1a1aa";
      ctx.fillText(rankBadge, 132, rowY + 60);

      const athleteLabel = leader.flags
        ? `${leader.flags.trim()} ${leader.athleteName.toUpperCase()}`
        : leader.athleteName.toUpperCase();
      ctx.font = `800 34px ${DISPLAY_FONT}`;
      ctx.fillStyle = "#ffffff";
      ctx.fillText(fitText(ctx, athleteLabel, 500), 132, rowY + 114);

      ctx.textAlign = "right";
      ctx.font = `800 42px ${MONO_FONT}`;
      ctx.fillStyle = "#ffffff";
      ctx.fillText(
        Number(leader.timeSec || 0).toFixed(2),
        width - 132,
        rowY + 66,
      );

      ctx.font = `700 25px ${MONO_FONT}`;
      ctx.fillStyle = isFirst ? "#f99b52" : "#a1a1aa";
      ctx.fillText(
        `${Number(leader.lq || 0).toFixed(2)} LQ`,
        width - 132,
        rowY + 114,
      );
      ctx.textAlign = "left";
    });
  }

  const slug = createSlug(input.course.name || "course") || "course";
  drawStoryFooter(ctx, width, height, `apexspeedrun.com/courses/${slug}`);

  return encodeCanvasPng(canvas);
}

export async function buildAthleteStoryCardPreview(
  input: StoryCardInput,
): Promise<StoryCardPreviewPayload> {
  const blob = await renderAthleteStoryCardBlob(input);
  const slug = createSlug(input.player.name || "player") || "player";
  return {
    blob,
    filename: `apex-speed-run-${slug}-${input.mode}.png`,
    shareTitle: `${input.player.name} / Apex Speed Run`,
    shareText: `${input.player.name} — ${Number(input.lq || 0).toFixed(2)} LQ on Apex Speed Run`,
    shareUrl: `https://apexspeedrun.com/players/${slug}`,
  };
}

export async function buildSetterStoryCardPreview(
  input: SetterStoryCardInput,
): Promise<StoryCardPreviewPayload> {
  const blob = await renderSetterStoryCardBlob(input);
  const slug = createSlug(input.player.name || "setter") || "setter";
  return {
    blob,
    filename: `apex-speed-run-setter-${slug}.png`,
    shareTitle: `${input.player.name} / Course Setter / Apex Speed Run`,
    shareText: `${input.player.name} — ${Math.round(Number(input.sets || 0))} Courses Set (${Math.round(Number(input.impact || 0))} Verified Runs) on Apex Speed Run`,
    shareUrl: `https://apexspeedrun.com/setters/${slug}`,
  };
}

export async function buildCourseStoryCardPreview(
  input: CourseStoryCardInput,
): Promise<StoryCardPreviewPayload> {
  const blob = await renderCourseStoryCardBlob(input);
  const slug = createSlug(input.course.name || "course") || "course";
  const bestRecord =
    input.division === "F" ? input.womensRecordSec : input.mensRecordSec;
  const recordSnippet =
    bestRecord > 0 ? ` — 🥇 ${Number(bestRecord).toFixed(2)}` : "";
  return {
    blob,
    filename: `apex-speed-run-course-${slug}-${input.mode}.png`,
    shareTitle: `${input.course.name} / Apex Speed Run`,
    shareText: `${input.course.name}${recordSnippet} on Apex Speed Run`,
    shareUrl: `https://apexspeedrun.com/courses/${slug}`,
  };
}

export async function shareOrDownloadStoryCard(
  input: StoryCardInput,
): Promise<StoryCardOutcome> {
  const payload = await buildAthleteStoryCardPreview(input);
  return presentOrDownloadStoryCard(payload);
}

export async function shareOrDownloadSetterStoryCard(
  input: SetterStoryCardInput,
): Promise<StoryCardOutcome> {
  const payload = await buildSetterStoryCardPreview(input);
  return presentOrDownloadStoryCard(payload);
}

export async function shareOrDownloadCourseStoryCard(
  input: CourseStoryCardInput,
): Promise<StoryCardOutcome> {
  const payload = await buildCourseStoryCardPreview(input);
  return presentOrDownloadStoryCard(payload);
}

export interface RivalryStorySharedCourseItem {
  name: string;
  timeA: number;
  timeB: number;
  delta: number;
  winner: "A" | "B" | "TIE";
}

export interface RivalryStoryCardInput {
  playerA: PlayerProfile;
  playerB: PlayerProfile;
  mode?: "all-time" | "2026";
  lqA: number;
  lqB: number;
  wrsA: number;
  wrsB: number;
  wrPctA: number;
  wrPctB: number;
  coursesA: number;
  coursesB: number;
  winsA: number;
  winsB: number;
  ties: number;
  totalShared: number;
  sharedCourses: RivalryStorySharedCourseItem[];
}

export async function renderRivalryStoryCardBlob(
  input: RivalryStoryCardInput,
): Promise<Blob> {
  await waitForStoryFonts();

  const width = 1080;
  const height = 1920;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable");

  const is2026 = input.mode === "2026";
  drawObsidianStoryBase(
    ctx,
    width,
    height,
    is2026 ? `${ACTIVE_SEASON_LABEL} HEAD-TO-HEAD` : "ALL-TIME HEAD-TO-HEAD",
  );

  // Dual emerald glow on right side to balance orange left side
  const rightGlow = ctx.createRadialGradient(840, 380, 30, 840, 380, 520);
  rightGlow.addColorStop(0, "rgba(16, 185, 129, 0.16)");
  rightGlow.addColorStop(1, "rgba(3, 3, 3, 0)");
  ctx.fillStyle = rightGlow;
  ctx.fillRect(0, 0, width, height);

  // Duel Hero Cards (Left = Athlete A Orange, Right = Athlete B Emerald)
  const cardY = 204;
  const cardH = 336;
  const cardGap = 28;
  const cardW = (width - 192 - cardGap) / 2;
  const leftX = 96;
  const rightX = 96 + cardW + cardGap;

  // Left Athlete A Card
  drawRoundedRect(ctx, leftX, cardY, cardW, cardH, 28);
  ctx.fillStyle = "rgba(244, 121, 47, 0.09)";
  ctx.fill();
  ctx.strokeStyle = "rgba(244, 121, 47, 0.38)";
  ctx.lineWidth = 2;
  ctx.stroke();

  const flagsA = getCombinedFlags(input.playerA).trim();
  const rankA =
    input.playerA.currentRank && input.playerA.currentRank !== "UR"
      ? `#${input.playerA.currentRank}`
      : input.playerA.rank && input.playerA.rank !== "UR"
        ? `#${input.playerA.rank}`
        : "PLAYER A";
  ctx.font = `800 20px ${MONO_FONT}`;
  ctx.fillStyle = "#f99b52";
  ctx.fillText(
    fitText(ctx, flagsA ? `${flagsA}  ${rankA}` : String(rankA), cardW - 56),
    leftX + 28,
    cardY + 52,
  );

  const nameA = (input.playerA.name || "Player A").toUpperCase();
  let nameAPx = 40;
  ctx.font = `800 ${nameAPx}px ${DISPLAY_FONT}`;
  while (nameAPx > 26 && ctx.measureText(nameA).width > cardW - 56) {
    nameAPx -= 2;
    ctx.font = `800 ${nameAPx}px ${DISPLAY_FONT}`;
  }
  ctx.fillStyle = "#ffffff";
  ctx.fillText(fitText(ctx, nameA, cardW - 56), leftX + 28, cardY + 118);

  ctx.font = `800 18px ${SANS_FONT}`;
  ctx.fillStyle = "#a1a1aa";
  ctx.fillText("LOCOMOTIVE QUOTIENT", leftX + 28, cardY + 196);

  ctx.font = `800 64px ${MONO_FONT}`;
  ctx.fillStyle = "#f4792f";
  ctx.fillText(Number(input.lqA || 0).toFixed(2), leftX + 28, cardY + 278);

  // Right Athlete B Card
  drawRoundedRect(ctx, rightX, cardY, cardW, cardH, 28);
  ctx.fillStyle = "rgba(16, 185, 129, 0.09)";
  ctx.fill();
  ctx.strokeStyle = "rgba(16, 185, 129, 0.38)";
  ctx.lineWidth = 2;
  ctx.stroke();

  const flagsB = getCombinedFlags(input.playerB).trim();
  const rankB =
    input.playerB.currentRank && input.playerB.currentRank !== "UR"
      ? `#${input.playerB.currentRank}`
      : input.playerB.rank && input.playerB.rank !== "UR"
        ? `#${input.playerB.rank}`
        : "PLAYER B";
  ctx.textAlign = "right";
  ctx.font = `800 20px ${MONO_FONT}`;
  ctx.fillStyle = "#34d399";
  ctx.fillText(
    fitText(ctx, flagsB ? `${rankB}  ${flagsB}` : String(rankB), cardW - 56),
    rightX + cardW - 28,
    cardY + 52,
  );

  const nameB = (input.playerB.name || "Player B").toUpperCase();
  let nameBPx = 40;
  ctx.font = `800 ${nameBPx}px ${DISPLAY_FONT}`;
  while (nameBPx > 26 && ctx.measureText(nameB).width > cardW - 56) {
    nameBPx -= 2;
    ctx.font = `800 ${nameBPx}px ${DISPLAY_FONT}`;
  }
  ctx.fillStyle = "#ffffff";
  ctx.fillText(
    fitText(ctx, nameB, cardW - 56),
    rightX + cardW - 28,
    cardY + 118,
  );

  ctx.font = `800 18px ${SANS_FONT}`;
  ctx.fillStyle = "#a1a1aa";
  ctx.fillText("LOCOMOTIVE QUOTIENT", rightX + cardW - 28, cardY + 196);

  ctx.font = `800 64px ${MONO_FONT}`;
  ctx.fillStyle = "#10b981";
  ctx.fillText(
    Number(input.lqB || 0).toFixed(2),
    rightX + cardW - 28,
    cardY + 278,
  );
  ctx.textAlign = "left";

  // Center VS Pill & H2H Record Banner
  const vsPillW = 92;
  const vsPillH = 54;
  drawRoundedRect(
    ctx,
    width / 2 - vsPillW / 2,
    cardY + cardH / 2 - vsPillH / 2,
    vsPillW,
    vsPillH,
    18,
  );
  ctx.fillStyle = "#09090b";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.font = `800 24px ${DISPLAY_FONT}`;
  ctx.fillStyle = "#ffffff";
  ctx.fillText("VS", width / 2, cardY + cardH / 2 + 9);

  // Shared H2H Record Strip
  const bannerY = 566;
  drawRoundedRect(ctx, 96, bannerY, width - 192, 88, 22);
  ctx.fillStyle = "rgba(24, 24, 27, 0.85)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.09)";
  ctx.lineWidth = 2;
  ctx.stroke();

  const tallyText =
    input.totalShared > 0
      ? `SHARED COURSE RECORD:  ${input.winsA}W – ${input.winsB}L${input.ties > 0 ? ` – ${input.ties}T` : ""}  (${input.totalShared} COURSES)`
      : `LQ DELTA: ${Math.abs(input.lqA - input.lqB).toFixed(2)} LQ`;
  ctx.font = `800 24px ${MONO_FONT}`;
  ctx.fillStyle = "#e4e4e7";
  ctx.fillText(fitText(ctx, tallyText, width - 240), width / 2, bannerY + 53);
  ctx.textAlign = "left";

  // Opposing Dual Stat Comparison Bars
  const statsStartY = 696;
  const statRows = [
    {
      label: "LQ RATING",
      a: Number(input.lqA || 0),
      b: Number(input.lqB || 0),
      fmtA: Number(input.lqA || 0).toFixed(2),
      fmtB: Number(input.lqB || 0).toFixed(2),
    },
    {
      label: "COURSE RECORDS",
      a: Number(input.wrsA || 0),
      b: Number(input.wrsB || 0),
      fmtA: String(Math.round(Number(input.wrsA || 0))),
      fmtB: String(Math.round(Number(input.wrsB || 0))),
    },
    {
      label: "CR %",
      a: Number(input.wrPctA || 0),
      b: Number(input.wrPctB || 0),
      fmtA: `${Number(input.wrPctA || 0).toFixed(2)}%`,
      fmtB: `${Number(input.wrPctB || 0).toFixed(2)}%`,
    },
    {
      label: "COURSES RUN",
      a: Number(input.coursesA || 0),
      b: Number(input.coursesB || 0),
      fmtA: String(Math.round(Number(input.coursesA || 0))),
      fmtB: String(Math.round(Number(input.coursesB || 0))),
    },
  ];

  const halfBarW = (width - 192 - 20) / 2;
  statRows.forEach((m, idx) => {
    const y = statsStartY + idx * 76;
    const isDisplayTie = Math.abs(m.a - m.b) < 0.005 || m.fmtA === m.fmtB;
    const aWins = !isDisplayTie && m.a > m.b;
    const bWins = !isDisplayTie && m.b > m.a;
    const maxVal = Math.max(m.a, m.b, 1);
    const wA = Math.max(8, Math.min(halfBarW, (m.a / maxVal) * halfBarW));
    const wB = Math.max(8, Math.min(halfBarW, (m.b / maxVal) * halfBarW));

    ctx.font = `800 24px ${MONO_FONT}`;
    ctx.fillStyle = aWins ? "#f4792f" : "#a1a1aa";
    ctx.fillText(m.fmtA, 96, y);

    ctx.textAlign = "center";
    ctx.font = `800 18px ${SANS_FONT}`;
    ctx.fillStyle = "#71717a";
    ctx.fillText(m.label, width / 2, y);

    ctx.textAlign = "right";
    ctx.font = `800 24px ${MONO_FONT}`;
    ctx.fillStyle = bWins ? "#10b981" : "#a1a1aa";
    ctx.fillText(m.fmtB, width - 96, y);
    ctx.textAlign = "left";

    const trackY = y + 16;
    drawRoundedRect(ctx, 96, trackY, halfBarW, 12, 6);
    ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
    ctx.fill();

    drawRoundedRect(ctx, 96 + halfBarW - wA, trackY, wA, 12, 6);
    ctx.fillStyle = aWins ? "#f4792f" : "#52525b";
    ctx.fill();

    const rightTrackX = 96 + halfBarW + 20;
    drawRoundedRect(ctx, rightTrackX, trackY, halfBarW, 12, 6);
    ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
    ctx.fill();

    drawRoundedRect(ctx, rightTrackX, trackY, wB, 12, 6);
    ctx.fillStyle = bWins ? "#10b981" : "#52525b";
    ctx.fill();
  });

  // Closest Shared Courses Section (up to 4)
  const listHeaderY = 1044;
  ctx.font = `800 24px ${SANS_FONT}`;
  ctx.fillStyle = "#71717a";
  ctx.fillText("CLOSEST SHARED COURSES", 96, listHeaderY);

  ctx.textAlign = "right";
  ctx.font = `700 22px ${MONO_FONT}`;
  ctx.fillStyle = "#52525b";
  ctx.fillText(
    `${Math.round(Number(input.totalShared || 0))} OVERLAPPING`,
    width - 96,
    listHeaderY,
  );
  ctx.textAlign = "left";

  const topShared = input.sharedCourses.slice(0, 4);
  if (topShared.length === 0) {
    drawRoundedRect(ctx, 96, 1076, width - 192, 168, 24);
    ctx.fillStyle = "rgba(24, 24, 27, 0.55)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.07)";
    ctx.stroke();
    ctx.font = `700 26px ${SANS_FONT}`;
    ctx.fillStyle = "#71717a";
    ctx.fillText("NO SHARED COURSES YET — MEET ON THE CLOCK", 136, 1170);
  } else {
    topShared.forEach((row, idx) => {
      const rowY = 1074 + idx * 158;
      const isA = row.winner === "A";
      const isB = row.winner === "B";
      drawRoundedRect(ctx, 96, rowY, width - 192, 138, 24);
      ctx.fillStyle = isA
        ? "rgba(244, 121, 47, 0.08)"
        : isB
          ? "rgba(16, 185, 129, 0.08)"
          : "rgba(24, 24, 27, 0.68)";
      ctx.fill();
      ctx.strokeStyle = isA
        ? "rgba(244, 121, 47, 0.3)"
        : isB
          ? "rgba(16, 185, 129, 0.3)"
          : "rgba(255, 255, 255, 0.08)";
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.font = `800 30px ${DISPLAY_FONT}`;
      ctx.fillStyle = "#ffffff";
      ctx.fillText(
        fitText(ctx, row.name.toUpperCase(), 480),
        132,
        rowY + 58,
      );

      ctx.font = `700 24px ${MONO_FONT}`;
      ctx.fillStyle = isA ? "#f99b52" : "#a1a1aa";
      const timeAText = Number(row.timeA || 0).toFixed(2);
      ctx.fillText(timeAText, 132, rowY + 106);

      const slashX = 132 + ctx.measureText(timeAText).width + 16;
      ctx.fillStyle = "#52525b";
      ctx.fillText("vs", slashX, rowY + 106);

      const timeBX = slashX + ctx.measureText("vs").width + 16;
      ctx.fillStyle = isB ? "#34d399" : "#a1a1aa";
      ctx.fillText(Number(row.timeB || 0).toFixed(2), timeBX, rowY + 106);

      const deltaStr =
        row.delta === 0
          ? "0.00"
          : `${row.delta > 0 ? "+" : ""}${Number(row.delta).toFixed(2)}`;
      ctx.textAlign = "right";
      ctx.font = `800 36px ${MONO_FONT}`;
      ctx.fillStyle = isA ? "#f4792f" : isB ? "#10b981" : "#a1a1aa";
      ctx.fillText(deltaStr, width - 132, rowY + 84);
      ctx.textAlign = "left";
    });
  }

  const slugA = createSlug(input.playerA.name || "player") || "player";
  const slugB = createSlug(input.playerB.name || "rival") || "rival";
  drawStoryFooter(
    ctx,
    width,
    height,
    `apexspeedrun.com/players/${slugA}?compare=${slugB}${is2026 ? "&eventType=2026" : ""}`,
  );

  return encodeCanvasPng(canvas);
}

export async function buildRivalryStoryCardPreview(
  input: RivalryStoryCardInput,
): Promise<StoryCardPreviewPayload> {
  const blob = await renderRivalryStoryCardBlob(input);
  const slugA = createSlug(input.playerA.name || "player") || "player";
  const slugB = createSlug(input.playerB.name || "rival") || "rival";
  const is2026 = input.mode === "2026";
  return {
    blob,
    filename: `apex-speed-run-vs-${slugA}-${slugB}${is2026 ? `-${ACTIVE_SEASON_LABEL}` : ""}.png`,
    shareTitle: `${input.playerA.name} vs ${input.playerB.name}${is2026 ? ` (${ACTIVE_SEASON_LABEL})` : ""} / Apex Speed Run`,
    shareText: `${input.playerA.name} (${Number(input.lqA || 0).toFixed(2)} LQ) vs ${input.playerB.name} (${Number(input.lqB || 0).toFixed(2)} LQ)${is2026 ? ` in ${ACTIVE_SEASON_LABEL}` : ""} on Apex Speed Run`,
    shareUrl: `https://apexspeedrun.com/players/${slugA}?compare=${encodeURIComponent(slugB)}${is2026 ? "&eventType=2026" : ""}`,
  };
}

export async function shareOrDownloadRivalryStoryCard(
  input: RivalryStoryCardInput,
): Promise<StoryCardOutcome> {
  const payload = await buildRivalryStoryCardPreview(input);
  return presentOrDownloadStoryCard(payload);
}
