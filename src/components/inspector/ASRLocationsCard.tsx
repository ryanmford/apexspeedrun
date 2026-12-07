import React, { useMemo, useState } from "react";
import { Globe, MapPin, Map as MapIcon, X, ChevronDown, ChevronUp } from "lucide-react";
import {
  cn,
  normalizeCountryKey,
  parseCalendarDate,
  resolveCountryEntities,
} from "../../lib/asr-utils";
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
  collapsible?: boolean;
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
  const d = parseCalendarDate(s);
  if (d) {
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
    collapsible = true,
  }: ASRLocationsCardProps) => {
    const [isOpen, setIsOpen] = useState(!collapsible);
    const [showAllCities, setShowAllCities] = useState(false);

    const { countries, cities } = useMemo(() => {
      const countryMap = new Map<string, CountryStat>();
      const cityMap = new Map<string, CityStat>();

      for (const item of items || []) {
        const lookupKey = String(
          item.course || item.label || item.name || "",
        ).toUpperCase();
        const meta = (lookupKey && cMet?.[lookupKey]) || undefined;

        const rawCountry = String(meta?.country || item.country || "").trim();
        const rawCity = String(meta?.city || item.city || "").trim();
        const rawFlag = String(meta?.flag || item.flag || "").trim();
        const resolved = resolveCountryEntities(rawCountry, rawFlag)[0];
        const country = resolved?.key || "";
        const city =
          rawCity && rawCity.toUpperCase() !== "UNKNOWN"
            ? rawCity.toUpperCase()
            : "";
        const flag = resolved?.flag || "";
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
      const targetKey = normalizeCountryKey(selectedCountry);
      return cities.filter((c) => normalizeCountryKey(c.country) === targetKey);
    }, [cities, selectedCountry]);

    const hasFilter = Boolean(selectedCountry || selectedCity);

    // Hide location filter when there's nothing meaningful to filter (<= 1 city and <= 1 country)
    if (!hasFilter && cities.length <= 1 && countries.length <= 1) return null;
    if (!hasFilter && countries.length === 0 && cities.length === 0) return null;

    const visibleCities = showAllCities
      ? filteredCities
      : filteredCities.slice(0, 6);
    const isDark = theme === "dark";
    const expanded = !collapsible || isOpen;

    const formatYears = (minY: number | null, maxY: number | null) => {
      if (!minY && !maxY) return null;
      if (minY && maxY && minY !== maxY) return `${minY}–${maxY}`;
      return String(maxY || minY);
    };

    const summaryText = hasFilter
      ? selectedCity
        ? `${selectedCity}${selectedCountry ? `, ${selectedCountry}` : ""}`
        : selectedCountry || ""
      : `${countries.length} ${countries.length === 1 ? "Country" : "Countries"} · ${cities.length} ${cities.length === 1 ? "City" : "Cities"}`;

    return (
      <div
        className={cn(
          "rounded-xl border overflow-hidden transition-colors",
          isDark
            ? "bg-zinc-950/70 border-white/[0.08]"
            : "bg-zinc-50/80 border-black/[0.08]",
        )}
      >
        <div className="flex items-center justify-between gap-1.5 px-3 py-1 min-h-[44px]">
          <button
            type="button"
            onClick={() => collapsible && setIsOpen((v) => !v)}
            aria-expanded={expanded}
            className={cn(
              "flex-1 min-w-0 min-h-[44px] flex items-center justify-between gap-2 text-left py-1 outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-lg",
              collapsible && "cursor-pointer",
            )}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Globe
                size={14}
                className={cn(
                  "shrink-0",
                  hasFilter ? "text-orange-500" : "opacity-55",
                )}
              />
              <span className="text-[11px] font-black uppercase tracking-wider truncate">
                {hasFilter ? `Filtered: ${summaryText}` : summaryText}
              </span>
            </span>
            {collapsible && (
              <span
                aria-hidden="true"
                className={cn(
                  "shrink-0",
                  isDark ? "text-zinc-400" : "text-zinc-500",
                )}
              >
                {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </span>
            )}
          </button>

          {hasFilter && (
            <button
              type="button"
              onClick={() => onSelectFilter(null, null)}
              aria-label="Clear location filter"
              className={cn(
                "inline-flex items-center gap-1 px-2.5 min-h-[44px] sm:min-h-[34px] rounded-lg border text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 shrink-0",
                isDark
                  ? "border-white/15 text-zinc-300 hover:bg-white/10"
                  : "border-black/15 text-zinc-700 hover:bg-black/5",
              )}
            >
              <X size={11} />
              <span>Clear</span>
            </button>
          )}
        </div>

        {expanded && (
          <div
            className={cn(
              "px-3 pb-3 pt-2.5 flex flex-col gap-3 border-t",
              isDark ? "border-white/[0.06]" : "border-black/[0.06]",
            )}
          >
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
                        "inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[44px] sm:min-h-[34px] rounded-xl border text-[11px] font-black uppercase tracking-tight transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                        isSelected
                          ? "bg-orange-600 border-orange-500 text-white"
                          : isDark
                            ? "bg-zinc-900/70 border-white/10 text-zinc-200 hover:border-white/25"
                            : "bg-white border-black/10 text-zinc-800 hover:border-black/25",
                      )}
                    >
                      {c.flag && (
                        <span className="text-xs leading-none">{c.flag}</span>
                      )}
                      <span>{c.country}</span>
                      <span
                        className={cn(
                          "font-mono tabular-nums text-[10px]",
                          isSelected ? "text-orange-100" : "opacity-55",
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
              <div className="grid grid-cols-2 gap-1.5">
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
                        "flex items-center justify-between gap-2 px-2.5 py-2 min-h-[44px] rounded-xl border text-left transition-colors min-w-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                        isSelected
                          ? "bg-orange-600/15 border-orange-500 text-orange-500"
                          : isDark
                            ? "bg-white/[0.02] border-white/[0.06] hover:border-white/15 text-zinc-200"
                            : "bg-white border-black/[0.06] hover:border-black/15 text-zinc-800",
                      )}
                    >
                      <div className="min-w-0 flex flex-col">
                        <span className="text-[11px] font-black uppercase tracking-tight truncate flex items-center gap-1">
                          <MapPin size={10} className="shrink-0 opacity-60" />
                          <span className="truncate">{c.city}</span>
                        </span>
                        <span className="text-[10px] font-mono tabular-nums opacity-55 truncate">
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

            <div className="flex items-center justify-between gap-2 pt-0.5">
              {filteredCities.length > 6 ? (
                <button
                  type="button"
                  onClick={() => setShowAllCities((v) => !v)}
                  className={cn(
                    "inline-flex items-center gap-1 min-h-[44px] sm:min-h-[34px] px-2 -ml-2 text-[11px] font-black uppercase tracking-wider opacity-65 hover:opacity-100 transition-opacity cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-lg",
                    isDark ? "text-zinc-300" : "text-zinc-700",
                  )}
                >
                  {showAllCities ? (
                    <>
                      <ChevronUp size={13} />
                      <span>Show fewer</span>
                    </>
                  ) : (
                    <>
                      <ChevronDown size={13} />
                      <span>All {filteredCities.length} cities</span>
                    </>
                  )}
                </button>
              ) : (
                <span />
              )}

              {onOpenMap && (
                <button
                  type="button"
                  onClick={() => onOpenMap(selectedCountry, selectedCity)}
                  className={cn(
                    "inline-flex items-center gap-1.5 px-3 min-h-[44px] sm:min-h-[34px] rounded-xl border text-[11px] font-black uppercase tracking-wider transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                    isDark
                      ? "bg-white/[0.04] border-white/10 text-zinc-200 hover:bg-white/[0.08]"
                      : "bg-white border-black/10 text-zinc-800 hover:bg-zinc-100",
                  )}
                >
                  <MapIcon size={12} strokeWidth={2.4} />
                  <span>Open on Map</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  },
);
