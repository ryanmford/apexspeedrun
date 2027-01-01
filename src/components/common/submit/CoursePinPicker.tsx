import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  ClipboardPaste,
  Layers,
  Loader2,
  LocateFixed,
  MapPin,
  Minus,
  Plus,
  Search,
  X,
} from "lucide-react";
import { cn } from "../../../lib/asr-utils";
import {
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
import { isIsoDateArtifactOceanCoords } from "../../../lib/video-metadata";
import { useAppStore } from "../../../store/useAppStore";
import {
  getSoftProximityAnchor,
  saveCoarseHomeAnchor,
} from "../../views/map/map-utils";

interface CoursePinPickerProps {
  coordsInput: string;
  onCoordsChange: (next: string) => void;
  locationInput: string;
  onLocationChange: (next: string) => void;
  existingCoursePins: ReadonlyArray<NearbyCoursePin>;
  sessionAnchorCoords?: [number, number] | null;
  onInteractiveMapOpenChange?: (open: boolean) => void;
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
  sessionAnchorCoords = null,
  onInteractiveMapOpenChange,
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
  const [pickerContextEpoch, setPickerContextEpoch] = useState(0);

  const onMapOpenChangeRef = useRef(onInteractiveMapOpenChange);
  onMapOpenChangeRef.current = onInteractiveMapOpenChange;

  const setInteractiveMapOpen = useCallback((next: boolean) => {
    setShowInteractiveMap(next);
    onMapOpenChangeRef.current?.(next);
  }, []);

  useEffect(() => {
    return () => {
      onMapOpenChangeRef.current?.(false);
    };
  }, []);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<{
    remove: () => void;
    resize: () => void;
    flyTo: (opts: { center: [number, number]; zoom?: number }) => void;
    zoomIn: (opts?: { duration?: number }) => void;
    zoomOut: (opts?: { duration?: number }) => void;
    getZoom: () => number;
    getCenter: () => { lat: number; lng: number };
    getCanvas: () => HTMLCanvasElement;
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

  const rawParsedCoords = useMemo(
    () => parseAndFormatCoordinates(coordsInput),
    [coordsInput],
  );
  const parsedCoords = useMemo(() => {
    if (!rawParsedCoords) return null;
    if (isIsoDateArtifactOceanCoords(rawParsedCoords.lat, rawParsedCoords.lng)) {
      return null;
    }
    return rawParsedCoords;
  }, [rawParsedCoords]);

  // Self-heal stale drafts poisoned by QuickTime ISO creationdate (-MM, -DD) ocean coordinates
  useEffect(() => {
    if (
      rawParsedCoords &&
      isIsoDateArtifactOceanCoords(rawParsedCoords.lat, rawParsedCoords.lng)
    ) {
      onCoordsChange("");
    }
  }, [rawParsedCoords, onCoordsChange]);

  const validSessionAnchor = useMemo<[number, number] | null>(() => {
    if (
      !sessionAnchorCoords ||
      !Number.isFinite(sessionAnchorCoords[0]) ||
      !Number.isFinite(sessionAnchorCoords[1]) ||
      isIsoDateArtifactOceanCoords(
        sessionAnchorCoords[0],
        sessionAnchorCoords[1],
      )
    ) {
      return null;
    }
    return sessionAnchorCoords;
  }, [sessionAnchorCoords]);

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
    if (hint !== undefined) {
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

  const nearbyReferenceAnchor = useMemo<[number, number] | null>(() => {
    if (parsedCoords) return [parsedCoords.lat, parsedCoords.lng];
    return validSessionAnchor;
  }, [parsedCoords, validSessionAnchor]);

  const nearbyMapPins = useMemo(() => {
    if (!nearbyReferenceAnchor || existingCoursePins.length === 0) {
      return existingCoursePins.slice(0, 25);
    }
    return [...existingCoursePins]
      .map((p) => ({
        pin: p,
        distKm: computeDistanceKm(nearbyReferenceAnchor, [p.lat, p.lng]),
      }))
      .filter((x) => x.distKm <= 5)
      .sort((a, b) => a.distKm - b.distKm)
      .slice(0, 20)
      .map((x) => x.pin);
  }, [nearbyReferenceAnchor, existingCoursePins]);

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
        const softAnchor = getSoftProximityAnchor(
          useAppStore.getState().userLocation,
        );
        const proximity: [number, number] | null = parsedCoords
          ? [parsedCoords.lat, parsedCoords.lng]
          : validSessionAnchor ?? softAnchor.coords;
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
  }, [searchOrLink, parsedCoords, validSessionAnchor]);

  const initialMapCoordsRef = useRef<{ lat: number; lng: number; zoom: number }>(
    (() => {
      const anchor = getSoftProximityAnchor(
        useAppStore.getState().userLocation,
      );
      return {
        lat: validSessionAnchor ? validSessionAnchor[0] : anchor.coords[0],
        lng: validSessionAnchor ? validSessionAnchor[1] : anchor.coords[1],
        zoom: validSessionAnchor
          ? 17.5
          : anchor.source === "gps"
            ? 13
            : anchor.source === "anchor"
              ? 10
              : 3.5,
      };
    })(),
  );
  if (!showInteractiveMap) {
    const anchor = getSoftProximityAnchor(useAppStore.getState().userLocation);
    initialMapCoordsRef.current = {
      lat:
        parsedCoords?.lat ??
        (validSessionAnchor ? validSessionAnchor[0] : anchor.coords[0]),
      lng:
        parsedCoords?.lng ??
        (validSessionAnchor ? validSessionAnchor[1] : anchor.coords[1]),
      zoom: parsedCoords
        ? 18.5
        : validSessionAnchor
          ? 17.5
          : anchor.source === "gps"
            ? 13
            : anchor.source === "anchor"
              ? 10
              : 3.5,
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
    let contextRecoveryTimer: number | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let detachCanvasListeners: (() => void) | null = null;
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
          import("../../views/map/map-mapbox.css"),
        ]);
        if (cancelled || !mapContainerRef.current) return;
        const mapboxgl = mapboxMod.default;
        mapboxgl.accessToken = token;
        mapboxglModuleRef.current = mapboxgl;

        const containerEl = mapContainerRef.current;
        const map = new mapboxgl.Map({
          container: containerEl,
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

        if (typeof ResizeObserver !== "undefined") {
          resizeObserver = new ResizeObserver(() => {
            try {
              map.resize();
            } catch {
              // ignore disposed map resize
            }
          });
          resizeObserver.observe(containerEl);
        }

        const canvas = map.getCanvas();
        if (canvas) {
          const onContextLost = (evt: Event) => {
            evt.preventDefault();
            if (cancelled) return;
            if (contextRecoveryTimer !== null) {
              window.clearTimeout(contextRecoveryTimer);
            }
            contextRecoveryTimer = window.setTimeout(() => {
              if (!cancelled) {
                setPickerContextEpoch((n) => n + 1);
              }
            }, 900);
          };
          const onContextRestored = () => {
            if (contextRecoveryTimer !== null) {
              window.clearTimeout(contextRecoveryTimer);
              contextRecoveryTimer = null;
            }
            try {
              map.resize();
            } catch {
              // ignore
            }
          };
          canvas.addEventListener("webglcontextlost", onContextLost);
          canvas.addEventListener("webglcontextrestored", onContextRestored);
          detachCanvasListeners = () => {
            canvas.removeEventListener("webglcontextlost", onContextLost);
            canvas.removeEventListener(
              "webglcontextrestored",
              onContextRestored,
            );
          };
        }

        const marker = new mapboxgl.Marker({
          color: "#f4792f",
          draggable: true,
        })
          .setLngLat([activeLng, activeLat])
          .addTo(map);

        marker.on("dragend", () => {
          const pos = marker.getLngLat();
          skipNextFlyToRef.current = true;
          void applyApplyRef.current(pos.lat, pos.lng, "");
        });

        map.on("click", (evt) => {
          marker.setLngLat([evt.lngLat.lng, evt.lngLat.lat]);
          skipNextFlyToRef.current = true;
          void applyApplyRef.current(evt.lngLat.lat, evt.lngLat.lng, "");
        });

        mapInstanceRef.current = map;
        markerRef.current = marker;
        setMapReady(true);
      } catch {
        // Fallback to manual coordinate input if Mapbox chunk or WebGL is unavailable offline
        if (!cancelled) {
          setInteractiveMapOpen(false);
          setStatusMessage(
            "Map preview unavailable offline — coordinates saved below.",
          );
        }
      }
    })();

    return () => {
      cancelled = true;
      if (contextRecoveryTimer !== null) {
        window.clearTimeout(contextRecoveryTimer);
      }
      resizeObserver?.disconnect();
      detachCanvasListeners?.();
      setMapReady(false);
      for (const m of nearbyMarkersRef.current) m.remove();
      nearbyMarkersRef.current = [];
      mapInstanceRef.current?.remove();
      mapInstanceRef.current = null;
      markerRef.current = null;
      currentGlStyleRef.current = "";
    };
  }, [showInteractiveMap, pickerContextEpoch, setInteractiveMapOpen]);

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

  const handlePinMapCenter = () => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const center = map.getCenter();
    markerRef.current?.setLngLat([center.lng, center.lat]);
    skipNextFlyToRef.current = true;
    void applyCoordsAndReverseGeocode(center.lat, center.lng, "");
  };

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
        setInteractiveMapOpen(true);
        saveCoarseHomeAnchor([pos.coords.latitude, pos.coords.longitude]);
        void applyCoordsAndReverseGeocode(
          pos.coords.latitude,
          pos.coords.longitude,
          "",
        );
      },
      (err) => {
        setIsLocatingGps(false);
        if (err.code === 1) {
          setStatusMessage(
            "Location permission denied. Search the spot or tap Pin on Satellite.",
          );
        } else {
          setStatusMessage(
            "Could not lock GPS signal. Search the spot or tap Pin on Satellite.",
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
    if (extracted && !isIsoDateArtifactOceanCoords(extracted.lat, extracted.lng)) {
      setSearchOrLink("");
      setPlaceResults([]);
      setInteractiveMapOpen(true);
      void applyCoordsAndReverseGeocode(extracted.lat, extracted.lng, "");
      return true;
    }
    if (/maps\.app\.goo\.gl|goo\.gl\/maps/i.test(rawText)) {
      const targetUrl = extractFirstUrlFromText(rawText) || rawText.trim();
      if (isStaticDeployWithoutApi()) {
        setStatusMessage(
          "Short Maps link detected — open it and copy the full URL, or search above.",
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
            setInteractiveMapOpen(true);
            await applyCoordsAndReverseGeocode(json.lat, json.lng, "");
          } else {
            setStatusMessage(
              json?.error ||
                "Could not expand that short Maps link. Search above or tap Pin on Satellite.",
            );
          }
        } catch {
          setStatusMessage(
            "Could not expand that short Maps link. Search above or tap Pin on Satellite.",
          );
        }
      })();
      return true;
    }
    return false;
  };

  const verifyPinMapsUrl = parsedCoords
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(parsedCoords.formatted)}`
    : null;

  const handleClipboardPasteClick = async () => {
    if (
      typeof navigator === "undefined" ||
      !navigator.clipboard ||
      typeof navigator.clipboard.readText !== "function"
    ) {
      setStatusMessage("Long-press the search box to paste your Google Maps link.");
      return;
    }
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) return;
      if (!handleResolvePastedText(text)) {
        const parsed = parseAndFormatCoordinates(text);
        if (parsed && !isIsoDateArtifactOceanCoords(parsed.lat, parsed.lng)) {
          setInteractiveMapOpen(true);
          void applyCoordsAndReverseGeocode(parsed.lat, parsed.lng, "");
        } else {
          setSearchOrLink(text);
        }
      }
    } catch {
      setStatusMessage("Tap inside the search box to paste your Google Maps link.");
    }
  };

  const searchInputNode = (
    <div className="relative">
      <Search
        size={14}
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
        placeholder="search spot or paste Maps URL..."
        aria-label="Search course location or paste Google Maps URL"
        className={cn(
          inputCls.replace(/\bpx-\S+\b/g, ""),
          "pl-9",
          searchOrLink ? "pr-10" : "pr-20",
        )}
      />
      <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center">
        {isSearchingPlaces ? (
          <Loader2
            size={14}
            className="animate-spin text-orange-500 mr-2"
          />
        ) : searchOrLink ? (
          <button
            type="button"
            onClick={() => {
              setSearchOrLink("");
              setPlaceResults([]);
            }}
            aria-label="Clear location search"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center opacity-60 hover:opacity-100 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-lg"
          >
            <X size={14} />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void handleClipboardPasteClick()}
            aria-label="Paste Google Maps URL or address"
            className={cn(
              "min-h-[30px] px-2 rounded-lg border font-mono text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
              isDark
                ? "bg-zinc-950 border-white/[0.12] text-zinc-300 hover:border-orange-500/45 hover:text-white"
                : "bg-white border-black/[0.12] text-zinc-700 hover:border-orange-500/45 hover:text-zinc-950",
            )}
          >
            <ClipboardPaste size={11} className="text-orange-500 shrink-0" />
            <span>Paste</span>
          </button>
        )}
      </div>

      {/* Zero-shift floating geocoded place dropdown */}
      {placeResults.length > 0 && (
        <div
          className={cn(
            "absolute left-0 right-0 top-full mt-1 z-30 max-h-44 overflow-y-auto rounded-xl border divide-y shadow-2xl",
            isDark
              ? "bg-zinc-950 border-white/[0.14] divide-white/[0.06]"
              : "bg-white border-black/[0.14] divide-black/[0.06]",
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
                  void applyCoordsAndReverseGeocode(place.lat, place.lng, "");
                }
                setSearchOrLink("");
                setPlaceResults([]);
                setInteractiveMapOpen(true);
              }}
              className={cn(
                "w-full min-h-[42px] px-3 py-1.5 flex items-start gap-2 text-left cursor-pointer transition-colors",
                isDark ? "hover:bg-white/[0.06]" : "hover:bg-black/[0.04]",
              )}
            >
              <MapPin size={13} className="text-orange-500 shrink-0 mt-0.5" />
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
    </div>
  );

  const proximityAlertNode = closestExistingCourse ? (
    <div
      role="status"
      className={cn(
        "rounded-xl border px-2.5 py-1.5 text-[11px] flex items-center gap-2",
        isDark
          ? "bg-amber-500/12 border-amber-500/35 text-amber-200"
          : "bg-amber-50 border-amber-400/50 text-amber-950",
      )}
    >
      <AlertTriangle size={13} className="text-amber-500 shrink-0" />
      <span className="leading-snug truncate">
        Existing {closestExistingCourse.meters}m away:{" "}
        <strong className="font-display uppercase">
          {closestExistingCourse.name}
        </strong>{" "}
        — verify distinct line.
      </span>
    </div>
  ) : null;

  // Dedicated single-screen Satellite Pin Picker view (swaps cleanly in-place with zero modal scroll)
  if (showInteractiveMap) {
    return (
      <div className="space-y-2" data-no-swipe="true">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-1.5">
            {isReverseGeocoding ? (
              <Loader2 size={13} className="animate-spin text-orange-500 shrink-0" />
            ) : (
              <MapPin size={13} className="text-orange-500 shrink-0" />
            )}
            <span className="font-mono text-[11px] font-bold truncate tabular-nums">
              {parsedCoords ? parsedCoords.formatted : "Tap start block on map"}
              {locationInput.trim() ? ` · ${locationInput.trim()}` : ""}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setInteractiveMapOpen(false)}
            className="shrink-0 min-h-[36px] px-3 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-mono text-[11px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
          >
            <Check size={13} />
            <span>Lock Pin</span>
          </button>
        </div>

        {searchInputNode}

        <div
          data-asr-no-page-zoom="true"
          className="relative rounded-xl overflow-hidden border border-orange-500/35"
        >
          <div
            ref={mapContainerRef}
            className="asr-mapbox-map w-full h-44 sm:h-52 bg-zinc-900 touch-none"
          />
          <div className="absolute top-2 left-2 flex items-center gap-1.5">
            <button
              type="button"
              onClick={handlePinMapCenter}
              aria-label="Drop start-block pin at map center"
              className="min-h-[36px] px-2.5 rounded-lg bg-orange-600/95 hover:bg-orange-500 border border-orange-300/30 text-white font-mono text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 cursor-pointer shadow-md"
            >
              <MapPin size={12} />
              <span>Pin Center</span>
            </button>
          </div>
          <div className="absolute top-2 right-2 flex items-center gap-1.5">
            <button
              type="button"
              disabled={isLocatingGps}
              onClick={handleCaptureCurrentGps}
              aria-label="Center on current GPS"
              className="min-h-[36px] px-2.5 rounded-lg bg-black/80 hover:bg-black/95 border border-white/15 text-white font-mono text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <LocateFixed
                size={12}
                className={cn("text-orange-400", isLocatingGps && "animate-spin")}
              />
              <span>GPS</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setMapStyleMode((m) =>
                  m === "satellite" ? "street" : "satellite",
                )
              }
              className="min-h-[36px] px-2.5 rounded-lg bg-black/80 hover:bg-black/95 border border-white/15 text-white font-mono text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 cursor-pointer"
            >
              <Layers size={12} className="text-orange-400" />
              <span>{mapStyleMode === "satellite" ? "Street" : "Satellite"}</span>
            </button>
          </div>
          <div className="absolute bottom-2 right-2 flex flex-col gap-1">
            <button
              type="button"
              onClick={() => mapInstanceRef.current?.zoomIn({ duration: 160 })}
              aria-label="Zoom in"
              className="w-8 h-8 rounded-lg bg-black/80 hover:bg-black/95 border border-white/15 text-white inline-flex items-center justify-center cursor-pointer"
            >
              <Plus size={14} />
            </button>
            <button
              type="button"
              onClick={() => mapInstanceRef.current?.zoomOut({ duration: 160 })}
              aria-label="Zoom out"
              className="w-8 h-8 rounded-lg bg-black/80 hover:bg-black/95 border border-white/15 text-white inline-flex items-center justify-center cursor-pointer"
            >
              <Minus size={14} />
            </button>
          </div>
        </div>

        {proximityAlertNode || (
          <p className={cn("text-[11px] leading-snug px-0.5 truncate", bodyTextCls)}>
            Tap map, drag orange pin, or tap Pin Center onto exact start block.
            {nearbyMapPins.length > 0 ? " Dark dots = nearby ASR courses." : ""}
          </p>
        )}
      </div>
    );
  }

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
            "min-h-[40px] px-2.5 rounded-xl border font-mono text-[10px] sm:text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:opacity-50",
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
          onClick={() => setInteractiveMapOpen(true)}
          className={cn(
            "min-h-[40px] px-2.5 rounded-xl border font-mono text-[10px] sm:text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
            isDark
              ? "bg-zinc-900 border-white/[0.12] text-zinc-100 hover:bg-zinc-800"
              : "bg-zinc-100 border-black/[0.12] text-zinc-900 hover:bg-zinc-200",
          )}
        >
          <MapPin size={13} className="shrink-0 text-orange-500" />
          <span>{parsedCoords ? "Adjust Pin" : "Pin on Satellite"}</span>
        </button>
      </div>

      {searchInputNode}

      {/* Compact single-line pinned start-block status bar */}
      {parsedCoords && (
        <div
          className={cn(
            "min-h-[38px] px-2.5 py-1 rounded-xl border flex items-center justify-between gap-2",
            isDark
              ? "bg-emerald-500/[0.08] border-emerald-500/30 text-zinc-100"
              : "bg-emerald-50 border-emerald-300 text-zinc-900",
          )}
        >
          <span className="min-w-0 inline-flex items-center gap-1.5 font-mono text-[11px] font-bold overflow-hidden tabular-nums">
            <MapPin size={13} className="text-emerald-500 shrink-0" />
            <span className="truncate">{parsedCoords.formatted}</span>
          </span>
          <div className="shrink-0 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setInteractiveMapOpen(true)}
              className="min-h-[28px] px-2 rounded-lg bg-orange-600 hover:bg-orange-500 text-white font-mono text-[10px] font-black uppercase tracking-wider cursor-pointer"
            >
              Refine
            </button>
            {verifyPinMapsUrl && (
              <a
                href={verifyPinMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  "min-h-[28px] px-2 rounded-lg border font-mono text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1",
                  isDark
                    ? "bg-zinc-950 border-white/15 text-zinc-200 hover:bg-zinc-900"
                    : "bg-white border-black/15 text-zinc-800 hover:bg-zinc-100",
                )}
              >
                <span>Maps</span>
                <ArrowUpRight size={11} />
              </a>
            )}
          </div>
        </div>
      )}

      {proximityAlertNode}

      {statusMessage && (
        <p
          role="status"
          className={cn(
            "text-[11px] leading-snug px-0.5 flex items-center gap-1.5 min-w-0 overflow-hidden",
            bodyTextCls,
          )}
        >
          {isReverseGeocoding && (
            <Loader2 size={12} className="animate-spin text-orange-500 shrink-0" />
          )}
          <span className="truncate">{statusMessage}</span>
        </p>
      )}

      {/* City, Country + Optional Raw GPS Coordinate Override (single 2-col row on all viewports) */}
      <div className="grid grid-cols-2 gap-2">
        <input
          type="text"
          value={locationInput}
          onChange={(e) => onLocationChange(e.target.value)}
          placeholder="City, Country"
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
              if (p && !isIsoDateArtifactOceanCoords(p.lat, p.lng)) {
                onCoordsChange(p.formatted);
                if (!locationInput.trim()) {
                  void applyCoordsAndReverseGeocode(p.lat, p.lng, "");
                }
              }
            }}
            placeholder="39.7392, -104.9903"
            aria-label="GPS coordinates"
            className={cn(inputCls, "font-mono")}
          />
        ) : (
          <button
            type="button"
            onClick={() => setShowRawCoordsInput(true)}
            className={cn(
              "min-h-[42px] px-2.5 rounded-xl border font-mono text-[10px] font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 min-w-0 overflow-hidden",
              isDark
                ? "bg-zinc-900/60 border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900"
                : "bg-zinc-100/70 border-black/[0.08] text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/70",
            )}
          >
            <ClipboardPaste size={12} className="text-orange-500 shrink-0" />
            <span className="truncate">Raw Lat / Lng</span>
          </button>
        )}
      </div>
    </div>
  );
}
