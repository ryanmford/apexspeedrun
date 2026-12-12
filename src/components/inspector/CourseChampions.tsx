import React, { useMemo } from "react";
import { cn, fixCountryEntity, formatFlagsWithSpace, formatYYYYMMDD, parseCalendarDate, THEME, trackEvent } from "../../lib/asr-utils";
import { Trophy, Calendar, Play } from "lucide-react";
import { useAppNavigation } from "../../hooks/useDerivedData";
import { useAppStore } from "../../store/useAppStore";
import { ASREmptyState } from "../common/ASREmptyState";

export interface CourseChampionRun {
  num?: number | string;
  time?: number | string;
  gender?: string;
  date?: string | number | Date | null;
  pKey?: string;
  athlete?: string;
  country?: string;
  flag?: string;
  videoUrl?: string;
  demoVideo?: string;
  isInterim?: boolean;
  feedOrder?: number;
}

export interface ChampionEntry {
  time: number;
  date: string;
  dateMs: number;
  pKey?: string;
  athlete: string;
  country?: string;
  flag?: string;
  videoUrl?: string;
  isInterim?: boolean;
  daysHeld: number;
}

interface ChampionsProps {
  runs: CourseChampionRun[];
  theme: "light" | "dark";
}

function parseChampionTime(r: CourseChampionRun): number {
  const raw = r.num ?? r.time;
  const parsed =
    typeof raw === "number"
      ? raw
      : typeof raw === "string"
        ? Number.parseFloat(raw)
        : 0;
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeChampionGender(raw?: string): "M" | "F" {
  const upper = String(raw || "").trim().toUpperCase();
  return upper.startsWith("F") || upper.startsWith("W") ? "F" : "M";
}

export function computeCourseChampions(
  runs: CourseChampionRun[],
  genderFilter: "M" | "F",
): ChampionEntry[] {
  const valid = runs
    .filter((r) => {
      const timeVal = parseChampionTime(r);
      return timeVal > 0 && normalizeChampionGender(r.gender) === genderFilter;
    })
    .map((r) => {
      const timeVal = parseChampionTime(r);
      const validDate = parseCalendarDate(r.date ?? undefined);
      return {
        ...r,
        timeVal,
        dateMs: validDate ? validDate.getTime() : 0,
        dateStr: validDate
          ? formatYYYYMMDD(validDate)
          : r.isInterim
            ? "Interim Benchmark"
            : "Date Unlisted",
      };
    })
    .sort((a, b) => {
      if (a.dateMs !== b.dateMs) return a.dateMs - b.dateMs;
      if (Boolean(a.isInterim) !== Boolean(b.isInterim)) {
        return a.isInterim ? -1 : 1;
      }
      if (b.timeVal !== a.timeVal) return b.timeVal - a.timeVal;
      // LIVE sheet is newest-first: larger feedOrder = further down sheet = chronologically earlier pioneer run
      const aOrder = typeof a.feedOrder === "number" ? a.feedOrder : -1;
      const bOrder = typeof b.feedOrder === "number" ? b.feedOrder : -1;
      if (aOrder >= 0 && bOrder >= 0 && aOrder !== bOrder) {
        return bOrder - aOrder;
      }
      return 0;
    });

  if (valid.length === 0) return [];

  let currentWR = Infinity;
  const wrs: ChampionEntry[] = [];

  for (const run of valid) {
    if (run.timeVal < currentWR) {
      currentWR = run.timeVal;
      const dateStr = run.dateStr;
      if (wrs.length > 0 && run.dateMs > 0 && wrs[wrs.length - 1].date === dateStr) {
        wrs[wrs.length - 1] = {
          time: run.timeVal,
          date: dateStr,
          dateMs: run.dateMs,
          pKey: run.pKey,
          athlete: run.athlete || run.pKey || "Unknown",
          country: run.country,
          flag: run.flag,
          videoUrl: run.videoUrl || run.demoVideo,
          isInterim: run.isInterim,
          daysHeld: 0,
        };
      } else {
        wrs.push({
          time: run.timeVal,
          date: dateStr,
          dateMs: run.dateMs,
          pKey: run.pKey,
          athlete: run.athlete || run.pKey || "Unknown",
          country: run.country,
          flag: run.flag,
          videoUrl: run.videoUrl || run.demoVideo,
          isInterim: run.isInterim,
          daysHeld: 0,
        });
      }
    }
  }

  for (let i = 0; i < wrs.length; i++) {
    const currentDataMs = wrs[i].dateMs;
    let nextDateMs = Date.now();
    if (i < wrs.length - 1) {
      nextDateMs = wrs[i + 1].dateMs;
    }

    if (currentDataMs === 0 || nextDateMs === 0) {
      wrs[i].daysHeld = 0;
    } else {
      const diffMs = nextDateMs - currentDataMs;
      wrs[i].daysHeld = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
    }
  }

  return wrs.reverse();
}

export const CourseChampions = ({ runs, theme }: ChampionsProps) => {
 const { navigateToEntity } = useAppNavigation();
 const setPlayingVideoUrl = useAppStore(s => s.setPlayingVideoUrl);

 const mensChamps = useMemo(() => computeCourseChampions(runs, "M"), [runs]);
 const womensChamps = useMemo(() => computeCourseChampions(runs, "F"), [runs]);

  if (mensChamps.length === 0 && womensChamps.length === 0) {
    return (
      <ASREmptyState
        theme={theme}
        title="NO COURSE RECORDS YET"
        message="First verified run sets the benchmark."
      />
    );
  }

  const isDark = theme === "dark";
  const hasAnyVideo =
    mensChamps.some((c) => Boolean(c.videoUrl)) ||
    womensChamps.some((c) => Boolean(c.videoUrl));

  const renderChampsList = (champs: ChampionEntry[], label: string) => {
    if (champs.length === 0) return null;

    // Compact 1-line strip when a division record has never changed hands yet
    if (champs.length === 1) {
      const champ = champs[0];
      return (
        <div
          className={cn(
            "rounded-2xl border overflow-hidden",
            isDark
              ? "bg-zinc-950/70 border-white/[0.08]"
              : "bg-zinc-50/80 border-black/[0.08]",
          )}
        >
          <div
            className={cn(
              "relative px-3.5 py-3 flex items-center justify-between gap-3 transition-colors",
              !champ.isInterim &&
                (isDark
                  ? "hover:bg-white/[0.03]"
                  : "hover:bg-black/[0.02]"),
              champ.isInterim && "opacity-60 grayscale",
            )}
          >
            {!champ.isInterim && (
              <button
                type="button"
                aria-label={`View ${champ.athlete} profile`}
                onClick={() =>
                  navigateToEntity("player", {
                    pKey: champ.pKey || champ.athlete,
                    name: champ.athlete,
                  })
                }
                className="absolute inset-0 z-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500"
              />
            )}
            <div className="relative z-10 pointer-events-none flex items-center gap-2.5 min-w-0">
              <Trophy size={14} className="text-amber-500 fill-amber-500/20 shrink-0" />
              <div className="flex flex-col min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[10px] font-black uppercase tracking-wider text-zinc-500 shrink-0">
                    {label}
                  </span>
                  <span className="text-xs font-black uppercase tracking-tight truncate theme-text-base">
                    {(champ.flag || champ.country) && (
                      <span className="mr-1 inline-block">
                        {formatFlagsWithSpace(
                          champ.flag || fixCountryEntity(champ.country, "").flag,
                        )}
                      </span>
                    )}
                    {champ.athlete}
                  </span>
                </div>
                <span className="text-[10px] font-bold text-zinc-500 mt-0.5 truncate">
                  {champ.date}
                  {champ.daysHeld > 0
                    ? ` · Active ${champ.daysHeld} ${champ.daysHeld === 1 ? "day" : "days"}`
                    : champ.dateMs > 0
                      ? " · Set today"
                      : ""}
                </span>
              </div>
            </div>

            <div className="relative z-10 pointer-events-none flex items-center gap-2 shrink-0">
              <div className="flex flex-col items-end justify-center text-right min-w-[54px]">
                <span className="font-mono text-sm font-black tabular-nums text-amber-500">
                  {champ.time.toFixed(2)}
                </span>
              </div>
              {hasAnyVideo && (
                <div className="w-11 h-11 sm:w-9 sm:h-9 shrink-0 flex items-center justify-center">
                  {champ.videoUrl ? (
                    <button
                      type="button"
                      aria-label={`Watch ${champ.athlete} record video`}
                      onClick={() => {
                        trackEvent("outbound_click", {
                          link_url: champ.videoUrl,
                          link_type: "video",
                        });
                        setPlayingVideoUrl(
                          champ.videoUrl,
                          `${champ.athlete} · 🥇 ${champ.time.toFixed(2)}`,
                        );
                      }}
                      className={cn(
                        THEME.ICON_BUTTON(theme),
                        "pointer-events-auto w-11 h-11 min-w-0 min-h-0 sm:w-9 sm:h-9 p-0",
                      )}
                    >
                      <Play className="w-[16px] h-[16px]" strokeWidth={2.75} />
                    </button>
                  ) : (
                    <span className="w-full h-full" aria-hidden="true" />
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-2">
        <span className="text-[10px] font-black uppercase tracking-widest text-zinc-500 pl-0.5">
          {label} ({champs.length})
        </span>
        <div
          className={cn(
            "rounded-2xl border overflow-hidden divide-y",
            isDark
              ? "bg-zinc-950/70 border-white/[0.08] divide-white/[0.06]"
              : "bg-zinc-50/80 border-black/[0.08] divide-black/[0.06]",
          )}
        >
          {champs.map((champ, i) => (
            <div
              key={`${champ.athlete}-${champ.date}-${i}`}
              className={cn(
                "relative group flex items-center justify-between gap-3 px-3.5 py-3 text-left w-full transition-colors",
                !champ.isInterim &&
                  (isDark
                    ? "hover:bg-white/[0.03]"
                    : "hover:bg-black/[0.02]"),
                champ.isInterim && "opacity-60 grayscale",
              )}
            >
              {!champ.isInterim && (
                <button
                  type="button"
                  aria-label={`View ${champ.athlete} profile`}
                  onClick={() =>
                    navigateToEntity("player", {
                      pKey: champ.pKey || champ.athlete,
                      name: champ.athlete,
                    })
                  }
                  className="absolute inset-0 z-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500"
                />
              )}
              <div className="relative z-10 pointer-events-none flex items-center gap-3 min-w-0 flex-1">
                <div
                  className={cn(
                    "w-7 h-7 rounded-full flex items-center justify-center shrink-0",
                    i === 0
                      ? "bg-amber-500/15 text-amber-500"
                      : isDark
                        ? "bg-white/[0.05] text-zinc-500"
                        : "bg-black/[0.05] text-zinc-400",
                  )}
                >
                  <Trophy
                    size={13}
                    className={i === 0 ? "fill-amber-500/20" : "opacity-60"}
                  />
                </div>
                <div className="flex flex-col flex-1 min-w-0">
                  <span
                    className={cn(
                      "font-black text-[13px] uppercase tracking-tight truncate",
                      i === 0 ? "theme-text-base" : "theme-text-muted",
                    )}
                  >
                    {(champ.flag || champ.country) && (
                      <span className="mr-1 inline-block whitespace-nowrap">
                        {formatFlagsWithSpace(
                          champ.flag || fixCountryEntity(champ.country, "").flag,
                        )}
                      </span>
                    )}
                    {champ.athlete}
                  </span>
                  <span className="text-[10px] font-bold flex items-center flex-wrap gap-1 mt-0.5 text-zinc-500">
                    <Calendar size={10} /> {champ.date}
                    {champ.daysHeld > 0 ? (
                      <span className="opacity-75 font-medium">
                        · {i === 0 ? "Active" : "Held"} {champ.daysHeld}{" "}
                        {champ.daysHeld === 1 ? "day" : "days"}
                      </span>
                    ) : i === 0 && champ.dateMs > 0 ? (
                      <span className="opacity-75 font-medium">
                        · Set today
                      </span>
                    ) : i > 0 && champ.dateMs > 0 ? (
                      <span className="opacity-75 font-medium">
                        · Held {"< 1"} day
                      </span>
                    ) : null}
                  </span>
                </div>
              </div>

              <div className="relative z-10 pointer-events-none flex items-center gap-2 shrink-0">
                <div className="flex flex-col items-end justify-center text-right min-w-[54px]">
                  <span
                    className={cn(
                      "font-mono font-black text-sm tabular-nums tracking-tight",
                      i === 0
                        ? "text-amber-500"
                        : isDark
                          ? "text-zinc-200"
                          : "text-zinc-800",
                    )}
                  >
                    {champ.time.toFixed(2)}
                  </span>
                  {i > 0 && (
                    <span className="font-mono text-[10px] font-bold tabular-nums text-zinc-500">
                      {((champs[0].time / champ.time) * 100).toFixed(2)}
                    </span>
                  )}
                </div>
                {hasAnyVideo && (
                  <div className="w-11 h-11 sm:w-9 sm:h-9 shrink-0 flex items-center justify-center">
                    {champ.videoUrl ? (
                      <button
                        type="button"
                        aria-label={`Watch ${champ.athlete} record video`}
                        onClick={() => {
                          trackEvent("outbound_click", {
                            link_url: champ.videoUrl,
                            link_type: "video",
                          });
                          setPlayingVideoUrl(
                            champ.videoUrl,
                            `${champ.athlete} · ${i === 0 ? "🥇 " : ""}${champ.time.toFixed(2)}`,
                          );
                        }}
                        className={cn(
                          THEME.ICON_BUTTON(theme),
                          "pointer-events-auto w-11 h-11 min-w-0 min-h-0 sm:w-9 sm:h-9 p-0",
                        )}
                      >
                        <Play className="w-[16px] h-[16px]" strokeWidth={2.75} />
                      </button>
                    ) : (
                      <span className="w-full h-full" aria-hidden="true" />
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3 w-full">
      {renderChampsList(mensChamps, "MEN")}
      {renderChampsList(womensChamps, "WOMEN")}
    </div>
  );
};
