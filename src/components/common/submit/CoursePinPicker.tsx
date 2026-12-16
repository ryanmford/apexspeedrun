import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ClipboardPaste,
  ExternalLink,
  Layers,
  Loader2,
  LocateFixed,
  MapPin,
  Search,
  X,
} from "lucide-react";
import { cn } from "../../../lib/asr-utils";
import {
  DEFAULT_MAPBOX_SATELLITE_STYLE,
  ensureMapboxPreconnect,
  getMapboxAccessToken,
  getMapboxGlStyleUrl,
} from "../../../lib/mapbox";
import { computeDistanceKm } from "../../../lib/geo-utils";
import {
  extractCoordsFromMapsUrl,
  findClosestCourseWithinMeters,
  forwardGeocodeMapbox,
  parseAndFormatCoordinates,
  reverseGeocodeMapbox,
  type NearbyCoursePin,
  type PlaceSearchResult,
} from "../../../lib/submit-geo";
import {
  createTimeoutSignal,
  extractFirstUrlFromText,
  getSubmitApiUrl,
  isStaticDeployWithoutApi,
} from "../../../lib/submission-utils";

interface CoursePinPickerProps {
  coordsInput: string;
  onCoordsChange: (next: string) => void;
  locationInput: string;
  onLocationChange: (next: string) => void;
  existingCoursePins: ReadonlyArray<NearbyCoursePin>;
  isDark: boolean;
  inputCls: string;
  bodyTextCls: string;
}

export function CoursePinPicker({
  coordsInput,
  onCoordsChange,
  locationInput,
  onLocationChange,
  existingCoursePins,
  isDark,
  inputCls,
  bodyTextCls,
}: CoursePinPickerProps) {
  const [searchOrLink, setSearchOrLink] = useState("");
  const [placeResults, setPlaceResults] = useState<PlaceSearchResult[]>([]);
  const [isSearchingPlaces, setIsSearchingPlaces] = useState(false);
  const [isLocatingGps, setIsLocatingGps] = useState(false);
  const [isReverseGeocoding, setIsReverseGeocoding] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [showInteractiveMap, setShowInteractiveMap] = useState(false);
  const [mapStyleMode, setMapStyleMode] = useState<"satellite" | "street">(
    "satellite",
  );
  const [showRawCoordsInput, setShowRawCoordsInput] = useState(false);
  const [mapReady, setMapReady] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<{
    remove: () => void;
    flyTo: (opts: { center: [number, number]; zoom?: number }) => void;
    getZoom: () => number;
    setStyle: (style: string) => void;
  } | null>(null);
  const mapboxglModuleRef = useRef<typeof import("mapbox-gl").default | null>(
    null,
  );
  const markerRef = useRef<{
    setLngLat: (lngLat: [number, number]) => void;
  } | null>(null);
  const nearbyMarkersRef = useRef<Array<{ remove: () => void }>>([]);
  const geocodeTimerRef = useRef<number | null>(null);
  const geocodeAbortRef = useRef<AbortController | null>(null);
  const geocodeSeqRef = useRef(0);
  const reverseSeqRef = useRef(0);
  const skipNextFlyToRef = useRef(false);
  const currentGlStyleRef = useRef<string>("");

  const parsedCoords = useMemo(
    () => parseAndFormatCoordinates(coordsInput),
    [coordsInput],
  );

  useEffect(() => {
    ensureMapboxPreconnect();
  }, []);

  const applyCoordsAndReverseGeocode = async (
    lat: number,
    lng: number,
    hint?: string,
  ) => {
    const formatted = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
    onCoordsChange(formatted);
    if (hint) {
      setStatusMessage(hint);
    }
    const seq = ++reverseSeqRef.current;
    setIsReverseGeocoding(true);
    try {
      const geo = await reverseGeocodeMapbox(lat, lng);
      if (seq !== reverseSeqRef.current) return;
      if (geo?.formatted) {
        onLocationChange(geo.formatted);
      }
    } finally {
      if (seq === reverseSeqRef.current) {
        setIsReverseGeocoding(false);
      }
    }
  };

  const applyApplyRef = useRef(applyCoordsAndReverseGeocode);
  applyApplyRef.current = applyCoordsAndReverseGeocode;

  const closestExistingCourse = useMemo(() => {
    if (!parsedCoords) return null;
    return findClosestCourseWithinMeters(
      parsedCoords.lat,
      parsedCoords.lng,
      existingCoursePins,
      25,
    );
  }, [parsedCoords, existingCoursePins]);

  const nearbyMapPins = useMemo(() => {
    if (!parsedCoords || existingCoursePins.length === 0) {
      return existingCoursePins.slice(0, 25);
    }
    return [...existingCoursePins]
      .map((p) => ({
        pin: p,
        distKm: computeDistanceKm(
          [parsedCoords.lat, parsedCoords.lng],
          [p.lat, p.lng],
        ),
      }))
      .filter((x) => x.distKm <= 5)
      .sort((a, b) => a.distKm - b.distKm)
      .slice(0, 20)
      .map((x) => x.pin);
  }, [parsedCoords, existingCoursePins]);

  // Debounced forward place search with AbortController & sequence guard
  useEffect(() => {
    const q = searchOrLink.trim();
    if (geocodeTimerRef.current !== null) {
      window.clearTimeout(geocodeTimerRef.current);
    }
    if (geocodeAbortRef.current) {
      geocodeAbortRef.current.abort();
      geocodeAbortRef.current = null;
    }

    if (
      q.length < 2 ||
      /^https?:\/\//i.test(q) ||
      /maps\.app\.goo\.gl|google\.com\/maps|goo\.gl/i.test(q) ||
      parseAndFormatCoordinates(q)
    ) {
      setPlaceResults((prev) => (prev.length === 0 ? prev : []));
      setIsSearchingPlaces(false);
      return;
    }

    const reqSeq = ++geocodeSeqRef.current;
    setIsSearchingPlaces(true);
    geocodeTimerRef.current = window.setTimeout(async () => {
      const controller =
        typeof AbortController !== "undefined" ? new AbortController() : null;
      geocodeAbortRef.current = controller;
      const timeoutId = controller
        ? window.setTimeout(() => {
            try {
              controller.abort();
            } catch {
              // ignore abort error
            }
          }, 6000)
        : null;
      try {
        const proximity: [number, number] | null = parsedCoords
          ? [parsedCoords.lat, parsedCoords.lng]
          : null;
        const results = await forwardGeocodeMapbox(
          q,
          proximity,
          controller?.signal,
        );
        if (reqSeq !== geocodeSeqRef.current) return;
        setPlaceResults(results);
        setIsSearchingPlaces(false);
      } finally {
        if (timeoutId !== null) window.clearTimeout(timeoutId);
      }
    }, 260);

    return () => {
      if (geocodeTimerRef.current !== null) {
        window.clearTimeout(geocodeTimerRef.current);
      }
      if (geocodeAbortRef.current) {
        geocodeAbortRef.current.abort();
        geocodeAbortRef.current = null;
      }
    };
  }, [searchOrLink, parsedCoords]);

  const initialMapCoordsRef = useRef<{ lat: number; lng: number; zoom: number }>({
    lat: 39.7392,
    lng: -104.9903,
    zoom: 3,
  });
  if (!showInteractiveMap) {
    initialMapCoordsRef.current = {
      lat: parsedCoords?.lat ?? 39.7392,
      lng: parsedCoords?.lng ?? -104.9903,
      zoom: parsedCoords ? 18.5 : 3,
    };
  }
  const latestCoordsRef = useRef(parsedCoords);
  latestCoordsRef.current = parsedCoords;

  const desiredGlStyleUrl = getMapboxGlStyleUrl(
    mapStyleMode === "satellite" ? "satellite" : isDark ? "dark" : "light",
  );
  const desiredGlStyleRef = useRef(desiredGlStyleUrl);
  desiredGlStyleRef.current = desiredGlStyleUrl;

  // Interactive draggable Mapbox GL pin picker (defaults to Satellite zoom 18.5 so start/stop blocks & rails are visible)
  useEffect(() => {
    if (!showInteractiveMap || !mapContainerRef.current) return;
    let cancelled = false;
    const token = getMapboxAccessToken();
    if (!token) return;

    const currentCoords = latestCoordsRef.current;
    const activeLat = currentCoords?.lat ?? initialMapCoordsRef.current.lat;
    const activeLng = currentCoords?.lng ?? initialMapCoordsRef.current.lng;
    const activeZoom = currentCoords ? 18.5 : initialMapCoordsRef.current.zoom;
    const initialStyle = desiredGlStyleRef.current;

    (async () => {
      try {
        const [mapboxMod] = await Promise.all([
          import("mapbox-gl"),
          import("mapbox-gl/dist/mapbox-gl.css"),
        ]);
        if (cancelled || !mapContainerRef.current) return;
        const mapboxgl = mapboxMod.default;
        mapboxgl.accessToken = token;
        mapboxglModuleRef.current = mapboxgl;

        const map = new mapboxgl.Map({
          container: mapContainerRef.current,
          style: initialStyle,
          center: [activeLng, activeLat],
          zoom: activeZoom,
          maxZoom: 21,
          attributionControl: false,
        });
        currentGlStyleRef.current = initialStyle;
        map.addControl(
          new mapboxgl.AttributionControl({ compact: true }),
          "bottom-left",
        );

        const marker = new mapboxgl.Marker({
          color: "#f4792f",
          draggable: true,
        })
          .setLngLat([activeLng, activeLat])
          .addTo(map);

        marker.on("dragend", () => {
          const pos = marker.getLngLat();
          skipNextFlyToRef.current = true;
          void applyApplyRef.current(
            pos.lat,
            pos.lng,
            "Pinned start-block coordinates from satellite map.",
          );
        });

        map.on("click", (evt) => {
          marker.setLngLat([evt.lngLat.lng, evt.lngLat.lat]);
          skipNextFlyToRef.current = true;
          void applyApplyRef.current(
            evt.lngLat.lat,
            evt.lngLat.lng,
            "Pinned start-block coordinates from satellite map.",
          );
        });

        mapInstanceRef.current = map;
        markerRef.current = marker;
        setMapReady(true);
      } catch {
        // Fallback to static preview / manual input if WebGL is unavailable
      }
    })();

    return () => {
      cancelled = true;
      setMapReady(false);
      for (const m of nearbyMarkersRef.current) m.remove();
      nearbyMarkersRef.current = [];
      mapInstanceRef.current?.remove();
      mapInstanceRef.current = null;
      markerRef.current = null;
      currentGlStyleRef.current = "";
    };
  }, [showInteractiveMap]);

  // Swap Satellite / Street style in-place without tearing down the WebGL context
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapReady) return;
    if (currentGlStyleRef.current === desiredGlStyleUrl) return;
    currentGlStyleRef.current = desiredGlStyleUrl;
    map.setStyle(desiredGlStyleUrl);
  }, [desiredGlStyleUrl, mapReady]);

  // Render nearby existing ASR courses on the satellite view so setters can avoid overlapping start blocks
  useEffect(() => {
    for (const m of nearbyMarkersRef.current) m.remove();
    nearbyMarkersRef.current = [];
    if (
      !showInteractiveMap ||
      !mapReady ||
      !mapInstanceRef.current ||
      !mapboxglModuleRef.current
    ) {
      return;
    }
    const mapboxgl = mapboxglModuleRef.current;
    const map = mapInstanceRef.current;
    const nextDots: Array<{ remove: () => void }> = [];
    for (const item of nearbyMapPins) {
      const el = document.createElement("div");
      el.className =
        "w-3 h-3 rounded-full bg-zinc-950/85 border-2 border-white/85 shadow-sm cursor-pointer";
      const label = item.length ? `${item.name} · ${item.length}` : item.name;
      el.title = label;
      const popup = new mapboxgl.Popup({
        offset: 10,
        closeButton: false,
      }).setText(label);
      const m = new mapboxgl.Marker({ element: el })
        .setLngLat([item.lng, item.lat])
        .setPopup(popup)
        .addTo(map as never);
      nextDots.push(m);
    }
    nearbyMarkersRef.current = nextDots;
    return () => {
      for (const m of nearbyMarkersRef.current) m.remove();
      nearbyMarkersRef.current = [];
    };
  }, [showInteractiveMap, mapReady, nearbyMapPins]);

  // Sync marker position when coordinates update externally (GPS / search / pasted Maps link)
  useEffect(() => {
    if (!parsedCoords || !markerRef.current || !mapInstanceRef.current) return;
    markerRef.current.setLngLat([parsedCoords.lng, parsedCoords.lat]);
    if (skipNextFlyToRef.current) {
      skipNextFlyToRef.current = false;
      return;
    }
    const nextZoom = Math.max(mapInstanceRef.current.getZoom(), 18.5);
    mapInstanceRef.current.flyTo({
      center: [parsedCoords.lng, parsedCoords.lat],
      zoom: nextZoom,
    });
  }, [parsedCoords]);

  const handleCaptureCurrentGps = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setStatusMessage("Geolocation unavailable on this device.");
      return;
    }
    setIsLocatingGps(true);
    setStatusMessage(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocatingGps(false);
        setShowInteractiveMap(true);
        void applyCoordsAndReverseGeocode(
          pos.coords.latitude,
          pos.coords.longitude,
          "Pinned start-block GPS. Drag pin on satellite to refine.",
        );
      },
      (err) => {
        setIsLocatingGps(false);
        if (err.code === 1) {
          setStatusMessage(
            "Location permission denied. Search the spot or tap Find on Map.",
          );
        } else {
          setStatusMessage(
            "Could not lock GPS signal. Search the spot or drop a pin on the map.",
          );
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 30000,
      },
    );
  };

  const handleResolvePastedText = (rawText: string): boolean => {
    const extracted = extractCoordsFromMapsUrl(rawText);
    if (extracted) {
      setSearchOrLink("");
      setPlaceResults([]);
      setShowInteractiveMap(true);
      void applyCoordsAndReverseGeocode(
        extracted.lat,
        extracted.lng,
        "Extracted coordinates. Verify exact start block on satellite.",
      );
      return true;
    }
    if (/maps\.app\.goo\.gl|goo\.gl\/maps/i.test(rawText)) {
      const targetUrl = extractFirstUrlFromText(rawText) || rawText.trim();
      if (isStaticDeployWithoutApi()) {
        setStatusMessage(
          "Short Maps link detected — open it and copy the full URL, or search the park/address above.",
        );
        return true;
      }
      setSearchOrLink("");
      setPlaceResults([]);
      setStatusMessage("Resolving shortened Google Maps link...");
      void (async () => {
        try {
          const resp = await fetch(getSubmitApiUrl("/api/resolve-map-link"), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: targetUrl }),
            signal: createTimeoutSignal(12_000),
          });
          const json = (await resp.json().catch(() => null)) as {
            ok?: boolean;
            lat?: number;
            lng?: number;
            error?: string;
          } | null;
          if (
            resp.ok &&
            json?.ok &&
            typeof json.lat === "number" &&
            typeof json.lng === "number"
          ) {
            setShowInteractiveMap(true);
            await applyCoordsAndReverseGeocode(
              json.lat,
              json.lng,
              "Resolved Google Maps pin. Drag on satellite to verify exact start block.",
            );
          } else {
            setStatusMessage(
              json?.error ||
                "Could not expand that short Maps link. Search the park/address above or tap Pin on Satellite.",
            );
          }
        } catch {
          setStatusMessage(
            "Could not expand that short Maps link. Search the park/address above or tap Pin on Satellite.",
          );
        }
      })();
      return true;
    }
    return false;
  };

  const staticPinPreviewUrl = useMemo(() => {
    if (!parsedCoords) return null;
    const token = getMapboxAccessToken();
    if (!token) return null;
    return `https://api.mapbox.com/styles/v1/${DEFAULT_MAPBOX_SATELLITE_STYLE}/static/pin-s+f4792f(${parsedCoords.lng.toFixed(6)},${parsedCoords.lat.toFixed(6)})/${parsedCoords.lng.toFixed(6)},${parsedCoords.lat.toFixed(6)},18,0/600x220@2x?logo=false&attribution=false&access_token=${encodeURIComponent(token)}`;
  }, [parsedCoords]);

  const verifyPinMapsUrl = parsedCoords
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(parsedCoords.formatted)}`
    : null;

  return (
    <div className="space-y-2" data-no-swipe="true">
      {/* 2-Action Start-Block Locator: Current GPS or Interactive Satellite Map */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={isLocatingGps}
          onClick={handleCaptureCurrentGps}
          aria-label="Use current GPS coordinates"
          className={cn(
            "min-h-[44px] px-3 rounded-xl border font-mono text-[10px] sm:text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:opacity-50",
            isDark
              ? "bg-orange-500/12 border-orange-500/35 text-orange-200 hover:bg-orange-500/20"
              : "bg-orange-50 border-orange-500/35 text-orange-950 hover:bg-orange-100",
          )}
        >
          <LocateFixed
            size={13}
            className={cn(
              "shrink-0 text-orange-500",
              isLocatingGps && "animate-spin",
            )}
          />
          <span>{isLocatingGps ? "Locating..." : "Use Current GPS"}</span>
        </button>

        <button
          type="button"
          onClick={() => setShowInteractiveMap((v) => !v)}
          className={cn(
            "min-h-[44px] px-3 rounded-xl border font-mono text-[10px] sm:text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
            showInteractiveMap
              ? "bg-orange-600 border-orange-500 text-white"
              : isDark
                ? "bg-zinc-900 border-white/[0.12] text-zinc-100 hover:bg-zinc-800"
                : "bg-zinc-100 border-black/[0.12] text-zinc-900 hover:bg-zinc-200",
          )}
        >
          <MapPin size={13} className="shrink-0" />
          <span>{showInteractiveMap ? "Hide Map" : "Pin on Satellite"}</span>
        </button>
      </div>

      {/* Unified Place / Park / Google Maps Link / Coordinate Search */}
      <div className="relative">
        <Search
          size={15}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 opacity-50"
        />
        <input
          type="text"
          value={searchOrLink}
          onChange={(e) => {
            const val = e.target.value;
            setSearchOrLink(val);
            if (extractCoordsFromMapsUrl(val)) {
              handleResolvePastedText(val);
            }
          }}
          onPaste={(e) => {
            const pasted = e.clipboardData?.getData("text")?.trim();
            if (pasted && handleResolvePastedText(pasted)) {
              e.preventDefault();
            }
          }}
          placeholder="Search park/address or paste Google Maps URL..."
          aria-label="Search course location or paste Google Maps URL"
          className={cn(inputCls, "pl-9 pr-11")}
        />
        <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center">
          {isSearchingPlaces ? (
            <Loader2
              size={15}
              className="animate-spin text-orange-500 mr-2.5"
            />
          ) : searchOrLink ? (
            <button
              type="button"
              onClick={() => {
                setSearchOrLink("");
                setPlaceResults([]);
              }}
              aria-label="Clear location search"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center opacity-60 hover:opacity-100 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-lg"
            >
              <X size={15} />
            </button>
          ) : null}
        </div>
      </div>

      {/* Geocoded Place Suggestions */}
      {placeResults.length > 0 && (
        <div
          className={cn(
            "rounded-xl border divide-y overflow-hidden",
            isDark
              ? "bg-zinc-950 border-white/[0.12] divide-white/[0.06]"
              : "bg-white border-black/[0.12] divide-black/[0.06]",
          )}
        >
          {placeResults.map((place) => (
            <button
              key={place.id}
              type="button"
              onClick={() => {
                const formatted = `${place.lat.toFixed(6)}, ${place.lng.toFixed(6)}`;
                onCoordsChange(formatted);
                if (place.formattedLocation) {
                  onLocationChange(place.formattedLocation);
                } else {
                  void applyCoordsAndReverseGeocode(place.lat, place.lng);
                }
                setSearchOrLink("");
                setPlaceResults([]);
                setShowInteractiveMap(true);
                setStatusMessage(
                  "Drag the orange pin onto the exact start block.",
                );
              }}
              className={cn(
                "w-full min-h-[44px] px-3 py-2 flex items-start gap-2 text-left cursor-pointer transition-colors",
                isDark ? "hover:bg-white/[0.06]" : "hover:bg-black/[0.04]",
              )}
            >
              <MapPin size={14} className="text-orange-500 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-xs font-bold truncate">{place.name}</div>
                <div className="text-[11px] opacity-65 truncate">
                  {place.placeName}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* 25m Duplicate Course Proximity Guard (SKILL-035 parity) */}
      {closestExistingCourse && (
        <div
          role="status"
          className={cn(
            "rounded-xl border px-3 py-2 text-xs flex items-start gap-2",
            isDark
              ? "bg-amber-500/12 border-amber-500/35 text-amber-200"
              : "bg-amber-50 border-amber-400/50 text-amber-950",
          )}
        >
          <AlertCircle size={14} className="text-amber-500 shrink-0 mt-0.5" />
          <span className="leading-snug">
            Existing course {closestExistingCourse.meters}m away:{" "}
            <strong className="font-display uppercase">
              {closestExistingCourse.name}
            </strong>
            {closestExistingCourse.length
              ? ` (${closestExistingCourse.length})`
              : ""}{" "}
            — verify this is a distinct start/stop line.
          </span>
        </div>
      )}

      {/* Interactive Satellite Start-Block Pin Map */}
      {showInteractiveMap && (
        <div className="space-y-1.5">
          <div className="relative rounded-xl overflow-hidden border border-orange-500/35">
            <div
              ref={mapContainerRef}
              className="w-full h-48 sm:h-52 bg-zinc-900"
            />
            <button
              type="button"
              onClick={() =>
                setMapStyleMode((m) =>
                  m === "satellite" ? "street" : "satellite",
                )
              }
              className="absolute top-2 right-2 min-h-[44px] px-2.5 rounded-lg bg-black/80 hover:bg-black/95 border border-white/15 text-white font-mono text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Layers size={12} className="text-orange-400" />
              <span>
                {mapStyleMode === "satellite" ? "Street" : "Satellite"}
              </span>
            </button>
          </div>
          <p className={cn("text-[11px] leading-snug px-0.5", bodyTextCls)}>
            Tap or drag the orange pin onto the exact start block.
            {nearbyMapPins.length > 0
              ? " Dark dots mark existing ASR courses nearby."
              : ""}
          </p>
        </div>
      )}

      {/* Collapsed Static Satellite Preview Card */}
      {!showInteractiveMap && staticPinPreviewUrl && (
        <div className="relative overflow-hidden rounded-xl border border-orange-500/35">
          <img
            src={staticPinPreviewUrl}
            alt="Pinned course start-block satellite preview"
            referrerPolicy="no-referrer"
            className="w-full h-24 object-cover"
          />
          <div className="absolute bottom-2 right-2 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowInteractiveMap(true)}
              className="min-h-[44px] px-2.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white font-mono text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 cursor-pointer"
            >
              <MapPin size={12} />
              <span>Adjust Pin</span>
            </button>
            {verifyPinMapsUrl && (
              <a
                href={verifyPinMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-2.5 rounded-lg bg-black/80 hover:bg-black/95 text-white font-mono text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1"
              >
                <span>Maps</span>
                <ExternalLink size={11} />
              </a>
            )}
          </div>
        </div>
      )}

      {statusMessage && (
        <p
          role="status"
          className={cn(
            "text-[11px] leading-snug px-0.5 flex items-center gap-1.5",
            bodyTextCls,
          )}
        >
          {isReverseGeocoding && (
            <Loader2 size={12} className="animate-spin text-orange-500 shrink-0" />
          )}
          <span>{statusMessage}</span>
        </p>
      )}

      {/* City, Country + Optional Raw GPS Coordinate Override */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <input
          type="text"
          value={locationInput}
          onChange={(e) => onLocationChange(e.target.value)}
          placeholder="City, Country (auto-filled from pin)"
          aria-label="City and country"
          className={inputCls}
        />
        {showRawCoordsInput || parsedCoords ? (
          <input
            type="text"
            value={coordsInput}
            onChange={(e) => onCoordsChange(e.target.value)}
            onBlur={() => {
              const p = extractCoordsFromMapsUrl(coordsInput);
              if (p) {
                onCoordsChange(p.formatted);
                if (!locationInput.trim()) {
                  void applyCoordsAndReverseGeocode(p.lat, p.lng);
                }
              }
            }}
            placeholder="GPS (e.g. 39.739200, -104.990300)"
            aria-label="GPS coordinates"
            className={cn(inputCls, "font-mono")}
          />
        ) : (
          <button
            type="button"
            onClick={() => setShowRawCoordsInput(true)}
            className={cn(
              "min-h-[44px] px-3 rounded-xl border font-mono text-[10px] font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
              isDark
                ? "bg-zinc-900/60 border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900"
                : "bg-zinc-100/70 border-black/[0.08] text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/70",
            )}
          >
            <ClipboardPaste size={12} className="text-orange-500 shrink-0" />
            <span>Type Raw Lat / Lng</span>
          </button>
        )}
      </div>
    </div>
  );
}
