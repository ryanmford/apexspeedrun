import React, { useMemo, useState } from "react";
import { Globe, MapPin, Map as MapIcon, X, ChevronDown, ChevronUp } from "lucide-react";
import { cn, getCombinedFlags } from "../../lib/asr-utils";
import type { CourseData } from "../../types";

export interface LocationSourceItem {
  label?: string;
  name?: string;
  course?: string;
  city?: string;
  country?: string;
  flag?: string;
  date?: string | null;
  dateSet?: string | null;
  [key: string]: unknown;
}

interface ASRLocationsCardProps {
  items: LocationSourceItem[];
  cMet?: Record<string, CourseData>;
  mode: "runs" | "sets";
  selectedCountry: string | null;
  selectedCity: string | null;
  onSelectFilter: (country: string | null, city: string | null) => void;
  onOpenMap?: (country: string | null, city: string | null) => void;
  theme: "light" | "dark";
}

interface CountryStat {
  country: string;
  flag: string;
  count: number;
}

interface CityStat {
  city: string;
  country: string;
  flag: string;
  count: number;
  minYear: number | null;
  maxYear: number | null;
}

function extractYear(raw: unknown): number | null {
  if (!raw) return null;
  const s = String(raw).trim();
  const match = s.match(/\b(20\d{2}|19\d{2})\b/);
  if (match) {
    const yr = Number(match[1]);
    if (yr >= 1990 && yr <= 2100) return yr;
  }
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    const yr = d.getFullYear();
    if (yr >= 1990 && yr <= 2100) return yr;
  }
  return null;
}

export const ASRLocationsCard = React.memo(
  ({
    items,
    cMet,
    mode,
    selectedCountry,
    selectedCity,
    onSelectFilter,
    onOpenMap,
    theme,
  }: ASRLocationsCardProps) => {
    const [showAllCities, setShowAllCities] = useState(false);

    const { countries, cities } = useMemo(() => {
      const countryMap = new Map<string, CountryStat>();
      const cityMap = new Map<string, CityStat>();

      for (const item of items || []) {
        const lookupKey = String(
          item.course || item.label || item.name || "",
        ).toUpperCase();
        const meta = (lookupKey && cMet?.[lookupKey]) || undefined;

        const country = String(meta?.country || item.country || "").trim();
        const city = String(meta?.city || item.city || "").trim();
        const flag = String(
          (meta ? getCombinedFlags(meta).trim() : "") ||
            meta?.flag ||
            item.flag ||
            "",
        ).trim();
        const year = extractYear(
          mode === "sets" ? item.dateSet || meta?.dateSet || item.date : item.date,
        );

        if (country) {
          const prev = countryMap.get(country);
          if (prev) {
            prev.count++;
            if (!prev.flag && flag) prev.flag = flag;
          } else {
            countryMap.set(country, { country, flag, count: 1 });
          }
        }

        if (city) {
          const cityKey = `${city}||${country}`;
          const prev = cityMap.get(cityKey);
          if (prev) {
            prev.count++;
            if (!prev.flag && flag) prev.flag = flag;
            if (year) {
              prev.minYear = prev.minYear ? Math.min(prev.minYear, year) : year;
              prev.maxYear = prev.maxYear ? Math.max(prev.maxYear, year) : year;
            }
          } else {
            cityMap.set(cityKey, {
              city,
              country,
              flag,
              count: 1,
              minYear: year,
              maxYear: year,
            });
          }
        }
      }

      const sortedCountries = Array.from(countryMap.values()).sort(
        (a, b) => b.count - a.count || a.country.localeCompare(b.country),
      );
      const sortedCities = Array.from(cityMap.values()).sort(
        (a, b) => b.count - a.count || a.city.localeCompare(b.city),
      );

      return { countries: sortedCountries, cities: sortedCities };
    }, [items, cMet, mode]);

    const filteredCities = useMemo(() => {
      if (!selectedCountry) return cities;
      return cities.filter((c) => c.country === selectedCountry);
    }, [cities, selectedCountry]);

    if (countries.length === 0 && cities.length === 0) return null;

    const visibleCities = showAllCities
      ? filteredCities
      : filteredCities.slice(0, 6);
    const hasFilter = Boolean(selectedCountry || selectedCity);
    const isDark = theme === "dark";

    const formatYears = (minY: number | null, maxY: number | null) => {
      if (!minY && !maxY) return null;
      if (minY && maxY && minY !== maxY) return `${minY}–${maxY}`;
      return String(maxY || minY);
    };

    return (
      <div
        className={cn(
          "rounded-2xl border p-4 flex flex-col gap-3.5 transition-colors",
          isDark
            ? "bg-zinc-950/75 border-white/10"
            : "bg-white border-black/10 shadow-xs",
        )}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <Globe size={14} className="text-blue-500 shrink-0" />
            <span className="font-display text-[11px] font-black uppercase tracking-widest">
              {mode === "sets" ? "SET LOCATIONS" : "RUN LOCATIONS"}
            </span>
            <span className="font-mono tabular-nums text-[10px] font-bold opacity-55">
              {countries.length}{" "}
              {countries.length === 1 ? "COUNTRY" : "COUNTRIES"} ·{" "}
              {cities.length} {cities.length === 1 ? "CITY" : "CITIES"}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {hasFilter && (
              <button
                type="button"
                onClick={() => onSelectFilter(null, null)}
                className={cn(
                  "inline-flex items-center gap-1 px-2.5 py-1 min-h-[32px] rounded-lg border text-[10px] font-black uppercase tracking-wider transition-colors active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                  isDark
                    ? "border-white/15 text-zinc-300 hover:bg-white/10"
                    : "border-black/15 text-zinc-700 hover:bg-black/5",
                )}
              >
                <X size={11} />
                <span>CLEAR</span>
              </button>
            )}
            {onOpenMap && (
              <button
                type="button"
                onClick={() => onOpenMap(selectedCountry, selectedCity)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[32px] rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-black uppercase tracking-wider transition-colors active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <MapIcon size={11} strokeWidth={2.5} />
                <span>VIEW ON MAP</span>
              </button>
            )}
          </div>
        </div>

        {/* Country Filter Row */}
        {countries.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {countries.map((c) => {
              const isSelected = selectedCountry === c.country && !selectedCity;
              return (
                <button
                  key={c.country}
                  type="button"
                  onClick={() =>
                    onSelectFilter(
                      selectedCountry === c.country && !selectedCity
                        ? null
                        : c.country,
                      null,
                    )
                  }
                  className={cn(
                    "inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[32px] rounded-xl border text-[11px] font-black uppercase tracking-tight transition-all active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                    isSelected
                      ? "bg-blue-600 border-blue-500 text-white"
                      : isDark
                        ? "bg-zinc-900/70 border-white/10 text-zinc-200 hover:border-white/25"
                        : "bg-zinc-100/80 border-black/10 text-zinc-800 hover:border-black/25",
                  )}
                >
                  {c.flag && (
                    <span className="text-xs leading-none">{c.flag}</span>
                  )}
                  <span>{c.country}</span>
                  <span
                    className={cn(
                      "font-mono tabular-nums text-[10px]",
                      isSelected ? "text-blue-100" : "opacity-55",
                    )}
                  >
                    {c.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Ranked City Grid */}
        {visibleCities.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {visibleCities.map((c) => {
              const isSelected =
                selectedCity === c.city &&
                (!selectedCountry || selectedCountry === c.country);
              const yearSpan = formatYears(c.minYear, c.maxYear);
              return (
                <button
                  key={`${c.city}||${c.country}`}
                  type="button"
                  onClick={() =>
                    onSelectFilter(
                      isSelected ? null : c.country || null,
                      isSelected ? null : c.city,
                    )
                  }
                  className={cn(
                    "flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border text-left transition-all active:scale-98 min-w-0 outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                    isSelected
                      ? "bg-blue-600/15 border-blue-500 text-blue-500"
                      : isDark
                        ? "bg-white/[0.02] border-white/[0.06] hover:border-white/15 text-zinc-200"
                        : "bg-zinc-50 border-black/[0.06] hover:border-black/15 text-zinc-800",
                  )}
                >
                  <div className="min-w-0 flex flex-col">
                    <span className="text-[11px] font-black uppercase tracking-tight truncate flex items-center gap-1">
                      <MapPin size={10} className="shrink-0 opacity-60" />
                      <span className="truncate">{c.city}</span>
                    </span>
                    <span className="text-[9px] font-mono tabular-nums opacity-50 truncate">
                      {c.flag ? `${c.flag} ` : ""}
                      {yearSpan || c.country || "GLOBAL"}
                    </span>
                  </div>
                  <span className="font-mono tabular-nums text-xs font-black shrink-0">
                    {c.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {filteredCities.length > 6 && (
          <button
            type="button"
            onClick={() => setShowAllCities((v) => !v)}
            className={cn(
              "self-start inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest opacity-60 hover:opacity-100 transition-opacity outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded",
              isDark ? "text-zinc-300" : "text-zinc-700",
            )}
          >
            {showAllCities ? (
              <>
                <ChevronUp size={12} />
                <span>SHOW FEWER CITIES</span>
              </>
            ) : (
              <>
                <ChevronDown size={12} />
                <span>SHOW ALL {filteredCities.length} CITIES</span>
              </>
            )}
          </button>
        )}
      </div>
    );
  },
);
