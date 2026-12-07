import {
  createSlug,
  formatLocation,
  getCombinedFlags,
  isCoarsePointerDevice,
} from "./asr-utils";
import type { PlayerProfile } from "../types";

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
  return `${trimmed}…`;
}

export async function renderAthleteStoryCardBlob(
  input: StoryCardInput,
): Promise<Blob> {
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

  const width = 1080;
  const height = 1920;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable");
  }

  const displayFont = '"Space Grotesk", "Inter", system-ui, sans-serif';
  const sansFont = '"Inter", system-ui, sans-serif';
  const monoFont = '"JetBrains Mono", ui-monospace, monospace';

  // 1. Obsidian Base + Electric Blue Telemetry Glow
  ctx.fillStyle = "#030303";
  ctx.fillRect(0, 0, width, height);

  const topGlow = ctx.createRadialGradient(540, 260, 40, 540, 260, 760);
  topGlow.addColorStop(0, "rgba(59, 130, 246, 0.24)");
  topGlow.addColorStop(0.55, "rgba(37, 99, 235, 0.07)");
  topGlow.addColorStop(1, "rgba(3, 3, 3, 0)");
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, width, height);

  // Subtle architectural grid lines
  ctx.strokeStyle = "rgba(255, 255, 255, 0.035)";
  ctx.lineWidth = 1;
  for (let y = 160; y < height; y += 160) {
    ctx.beginPath();
    ctx.moveTo(72, y);
    ctx.lineTo(width - 72, y);
    ctx.stroke();
  }

  // Outer frame
  drawRoundedRect(ctx, 48, 48, width - 96, height - 96, 40);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
  ctx.lineWidth = 2;
  ctx.stroke();

  // 2. Top Brand Bar
  ctx.fillStyle = "#3b82f6";
  drawRoundedRect(ctx, 96, 108, 14, 42, 7);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.font = `800 32px ${displayFont}`;
  ctx.textBaseline = "middle";
  ctx.fillText("APEX SPEED RUN", 128, 129);

  const modeBadge = input.mode === "2026" ? "2026 SEASON" : "ALL-TIME RECORD";
  ctx.font = `700 22px ${monoFont}`;
  const badgeTextW = ctx.measureText(modeBadge).width;
  const badgeW = badgeTextW + 44;
  const badgeX = width - 96 - badgeW;
  drawRoundedRect(ctx, badgeX, 102, badgeW, 54, 16);
  ctx.fillStyle = "rgba(59, 130, 246, 0.14)";
  ctx.fill();
  ctx.strokeStyle = "rgba(59, 130, 246, 0.45)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#60a5fa";
  ctx.fillText(modeBadge, badgeX + 22, 129);

  // 3. Athlete Name + Location
  const flags = getCombinedFlags(input.player).trim();
  const rawName = (input.player.name || "ATHLETE").toUpperCase();
  const headline = flags ? `${flags} ${rawName}` : rawName;

  let nameFontPx = 76;
  ctx.font = `800 ${nameFontPx}px ${displayFont}`;
  while (nameFontPx > 44 && ctx.measureText(headline).width > width - 192) {
    nameFontPx -= 4;
    ctx.font = `800 ${nameFontPx}px ${displayFont}`;
  }
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(fitText(ctx, headline, width - 192), 96, 272);

  const divLabel = input.player.gender === "F" ? "WOMEN'S DIVISION" : "MEN'S DIVISION";
  const locText = formatLocation(input.player).toUpperCase();
  const subline = locText && locText !== "UNKNOWN" ? `${divLabel}  ·  ${locText}` : divLabel;
  ctx.font = `700 25px ${sansFont}`;
  ctx.fillStyle = "#a1a1aa";
  ctx.fillText(fitText(ctx, subline, width - 192), 96, 324);

  // 4. Hero LQ + Rank Card
  drawRoundedRect(ctx, 96, 376, width - 192, 330, 32);
  ctx.fillStyle = "rgba(24, 24, 27, 0.85)";
  ctx.fill();
  ctx.strokeStyle = "rgba(59, 130, 246, 0.35)";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.font = `800 22px ${monoFont}`;
  ctx.fillStyle = "#60a5fa";
  ctx.fillText("LOCOMOTIVE QUOTIENT (LQ)", 140, 434);

  ctx.font = `800 148px ${monoFont}`;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(Number(input.lq || 0).toFixed(2), 136, 588);

  const rankStr =
    input.rank && String(input.rank) !== "UR" ? `#${input.rank}` : "UR";
  ctx.font = `800 22px ${monoFont}`;
  ctx.fillStyle = "#a1a1aa";
  ctx.textAlign = "right";
  ctx.fillText("GLOBAL RANK", width - 140, 434);

  ctx.font = `800 96px ${displayFont}`;
  ctx.fillStyle = rankStr === "UR" ? "#71717a" : "#3b82f6";
  ctx.fillText(rankStr, width - 140, 560);

  const wrRate =
    input.courses > 0 ? ((input.wins / input.courses) * 100).toFixed(2) : "0.00";
  ctx.font = `700 23px ${monoFont}`;
  ctx.fillStyle = "#a1a1aa";
  ctx.fillText(`${wrRate}% WR RATE`, width - 140, 648);
  ctx.textAlign = "left";

  ctx.font = `600 23px ${sansFont}`;
  ctx.fillStyle = "#71717a";
  ctx.fillText("100.00 LQ = ALL-TIME COURSE RECORD PACE", 140, 648);

  // 5. 3-Column KPI Strip (Courses, Verified Runs, World Records)
  const kpiY = 738;
  const kpiH = 176;
  const gap = 24;
  const colW = (width - 192 - gap * 2) / 3;
  const kpis = [
    { label: "COURSES", value: String(input.courses || 0), accent: "#ffffff" },
    { label: "VERIFIED RUNS", value: String(input.runs || 0), accent: "#ffffff" },
    { label: "WORLD RECORDS", value: String(input.wins || 0), accent: "#3b82f6" },
  ];

  kpis.forEach((kpi, idx) => {
    const x = 96 + idx * (colW + gap);
    drawRoundedRect(ctx, x, kpiY, colW, kpiH, 24);
    ctx.fillStyle = "rgba(24, 24, 27, 0.72)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = `800 20px ${sansFont}`;
    ctx.fillStyle = "#71717a";
    ctx.fillText(kpi.label, x + 28, kpiY + 52);

    ctx.font = `800 64px ${monoFont}`;
    ctx.fillStyle = kpi.accent;
    ctx.fillText(kpi.value, x + 28, kpiY + 136);
  });

  // 6. Top Verified Runs List (up to 4)
  ctx.font = `800 24px ${sansFont}`;
  ctx.fillStyle = "#71717a";
  ctx.fillText("TOP VERIFIED COURSES", 96, 984);

  const topRuns = input.topRuns.slice(0, 4);
  if (topRuns.length === 0) {
    drawRoundedRect(ctx, 96, 1014, width - 192, 160, 24);
    ctx.fillStyle = "rgba(24, 24, 27, 0.55)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.07)";
    ctx.stroke();
    ctx.font = `700 28px ${sansFont}`;
    ctx.fillStyle = "#71717a";
    ctx.fillText("NO VERIFIED RUNS LOGGED IN THIS SEASON YET", 136, 1104);
  } else {
    topRuns.forEach((run, idx) => {
      const rowY = 1012 + idx * 164;
      const isWr = Number(run.rank) === 1 || run.lq >= 99.995;
      drawRoundedRect(ctx, 96, rowY, width - 192, 142, 24);
      ctx.fillStyle = isWr
        ? "rgba(59, 130, 246, 0.1)"
        : "rgba(24, 24, 27, 0.68)";
      ctx.fill();
      ctx.strokeStyle = isWr
        ? "rgba(59, 130, 246, 0.35)"
        : "rgba(255, 255, 255, 0.08)";
      ctx.lineWidth = 2;
      ctx.stroke();

      const rankBadge =
        run.rank !== undefined && run.rank !== null && run.rank !== ""
          ? Number(run.rank) === 1
            ? "#1 WR"
            : `#${run.rank}`
          : `#${idx + 1}`;

      ctx.font = `800 24px ${monoFont}`;
      ctx.fillStyle = isWr ? "#60a5fa" : "#a1a1aa";
      ctx.fillText(rankBadge, 132, rowY + 60);

      ctx.font = `800 34px ${displayFont}`;
      ctx.fillStyle = "#ffffff";
      ctx.fillText(
        fitText(ctx, String(run.courseName || "").toUpperCase(), 520),
        132,
        rowY + 110,
      );

      ctx.textAlign = "right";
      ctx.font = `800 40px ${monoFont}`;
      ctx.fillStyle = "#ffffff";
      ctx.fillText(`${Number(run.lq || 0).toFixed(2)} LQ`, width - 132, rowY + 66);

      ctx.font = `700 26px ${monoFont}`;
      ctx.fillStyle = "#a1a1aa";
      ctx.fillText(
        run.timeSec > 0 ? `${Number(run.timeSec).toFixed(2)}s` : "—",
        width - 132,
        rowY + 110,
      );
      ctx.textAlign = "left";
    });
  }

  // 7. Bottom Attribution Footer
  const slug = createSlug(input.player.name || "athlete");
  const footerY = height - 132;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(96, footerY - 46);
  ctx.lineTo(width - 96, footerY - 46);
  ctx.stroke();

  ctx.font = `800 24px ${monoFont}`;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(`apexspeedrun.com/players/${slug}`, 96, footerY);

  ctx.textAlign = "right";
  ctx.font = `800 22px ${sansFont}`;
  ctx.fillStyle = "#3b82f6";
  ctx.fillText("EVERYBODY OWNS THE MAP", width - 96, footerY);
  ctx.textAlign = "left";

  return await new Promise<Blob>((resolve, reject) => {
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

export async function shareOrDownloadStoryCard(
  input: StoryCardInput,
): Promise<"shared" | "downloaded" | "cancelled"> {
  const blob = await renderAthleteStoryCardBlob(input);
  const slug = createSlug(input.player.name || "athlete") || "athlete";
  const filename = `apex-speed-run-${slug}-${input.mode}.png`;
  const profileUrl = `https://apexspeedrun.com/players/${slug}`;

  if (
    typeof navigator !== "undefined" &&
    isCoarsePointerDevice() &&
    typeof navigator.share === "function" &&
    typeof File !== "undefined"
  ) {
    try {
      const file = new File([blob], filename, { type: "image/png" });
      if (
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          title: `${input.player.name} · Apex Speed Run`,
          text: `${input.player.name} — ${Number(input.lq || 0).toFixed(2)} LQ on Apex Speed Run`,
          url: profileUrl,
          files: [file],
        });
        return "shared";
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return "cancelled";
      }
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = filename;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);
  }
  return "downloaded";
}
