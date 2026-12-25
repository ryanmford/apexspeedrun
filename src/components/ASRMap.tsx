import React, {
  useEffect,
  useRef,
  useContext,
  useMemo,
  useState,
  useCallback,
  forwardRef,
  useImperativeHandle,
} from "react";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import "./views/map/map-mapbox.css";
import {
  Plus,
  Minus,
  Layers,
  LocateFixed,
  Compass,
  Navigation,
  Globe,
  AlertCircle,
  X,
} from "lucide-react";
import { trackEvent, cn, resolveVideoThumbnailUrl } from "../lib/asr-utils";
import { computeDistanceKm } from "../lib/geo-utils";
import { getMapboxAccessToken, getMapboxGlStyleUrl } from "../lib/mapbox";
import { ThemeContext } from "../theme-context";
import { useAppStore } from "../store/useAppStore";
import { useUserLocation } from "../hooks/useUserLocation";
import {
  prefetchCourseDetail,
  cancelPrefetchCourseDetail,
} from "../hooks/useASRData";
import {
  SINGLE_PIN_ZOOM,
  loadCoarseHomeAnchor,
  resolveRegionalWorldView,
  getAtmosphereFog,
  buildCoursesGeoJson,
  buildSelectedCourseGeoJson,
  buildSelectedFootprintGeoJson,
  buildSessionRouteGeoJson,
  buildUserAccuracyGeoJson,
  buildClusterRingIconExpression,
  computeCircuitTerrainStats,
  computeClusterExtent,
  formatCourseMicroSpecs,
  formatDistanceKm,
  normalizeHeading,
  renderClusterRingSprite,
  resolveClusterClickCamera,
  type SessionRouteStop,
} from "./views/map/map-utils";
import type { CourseData } from "../types";
import type { CourseBoostTarget } from "../lib/asr-simulation";

export interface ASRMapHandle {
  locateUser: () => void;
  resetView: () => void;
  frameCourseAndUser: (courseCoords: [number, number]) => void;
  fitToCourses: () => void;
  flyToCoords: (coords: [number, number], zoom?: number) => void;
  resize: () => void;
}

export interface ASRMapProps {
  courses?: (CourseData & { isDivider?: boolean; distanceKm?: number })[];
  totalCourses?: number;
  searchQuery?: string;
  filterKey?: string;
  clearedSet?: Set<string>;
  hasPinnedPlayer?: boolean;
  pinnedBoostMap?: Record<string, CourseBoostTarget>;
  sessionRouteStops?: SessionRouteStop[];
  isActive?: boolean;
  isSidebarOpen?: boolean;
  onCourseClick?: (course: CourseData) => void;
  onPinClick?: (course: CourseData) => void;
  onStackedClusterClick?: (courses: CourseData[]) => void;
  onBoundsChange?: (bounds: {
    north: number;
    south: number;
    east: number;
    west: number;
  }) => void;
  onMapClick?: () => void;
  theme?: string | null;
  className?: string;
  hideControls?: boolean;
  hasBottomRightOverlay?: boolean;
}

export const STREET_SCALE_MIN_ZOOM = 14;

interface HoverTooltipState {
  shortName: string;
  runs: number;
  stackCount: number;
  distanceLabel: string | null;
  microSpecs: string;
  thumbnailUrl: string | null;
  pinnedStatus: {
    kind: "boost" | "cleared" | "unrun";
    label: string;
  } | null;
  x: number;
  y: number;
}

interface ClusterTooltipState {
  x: number;
  y: number;
  totalCourses: number;
  totalRuns: number;
  clearedCourses: number;
  boostCourses: number;
  hasPinnedPlayer: boolean;
}

const SOURCE_COURSES = "asr-courses";
const SOURCE_SELECTED = "asr-selected-course";
const SOURCE_SELECTED_FOOTPRINT = "asr-selected-footprint";
const SOURCE_USER_ACCURACY = "asr-user-accuracy";
const SOURCE_SESSION_ROUTE_LINE = "asr-session-route-line";
const SOURCE_SESSION_ROUTE_STOPS = "asr-session-route-stops";
const SOURCE_TERRAIN_DEM = "asr-terrain-dem";

const LAYER_ACCURACY_FILL = "asr-user-accuracy-fill";
const LAYER_ACCURACY_STROKE = "asr-user-accuracy-stroke";
const LAYER_SELECTED_FOOTPRINT_FILL = "asr-selected-footprint-fill";
const LAYER_SELECTED_FOOTPRINT_LINE = "asr-selected-footprint-line";
const LAYER_SESSION_ROUTE_CASING = "asr-session-route-casing";
const LAYER_SESSION_ROUTE_LINE = "asr-session-route-line";
const LAYER_CLUSTERS = "asr-clusters";
const LAYER_CLUSTER_RING = "asr-cluster-ring";
const LAYER_CLUSTER_COUNT = "asr-cluster-count";
const LAYER_PIN_CLEARED_RING = "asr-unclustered-cleared-ring";
const LAYER_PIN_BOOST_RING = "asr-unclustered-boost-ring";
const LAYER_PIN_DOT = "asr-unclustered-point";
const LAYER_STACK_COUNT = "asr-stack-count";
const LAYER_UNCLUSTERED_LABEL = "asr-unclustered-label";
const LAYER_SELECTED_RING = "asr-selected-ring";
const LAYER_SELECTED_CORE = "asr-selected-core";
const LAYER_SELECTED_CENTER_DOT = "asr-selected-center-dot";
const LAYER_SESSION_ROUTE_STOP_CIRCLE = "asr-session-route-stop-circle";
const LAYER_SESSION_ROUTE_STOP_LABEL = "asr-session-route-stop-label";

function createUserLocationDom(isDark: boolean): {
  root: HTMLDivElement;
  headingWrap: HTMLDivElement;
} {
  const root = document.createElement("div");
  root.className = "asr-location-puck";

  const headingWrap = document.createElement("div");
  headingWrap.className = "asr-location-heading-wrap";
  headingWrap.innerHTML =
    '<svg class="asr-location-heading-cone" viewBox="0 0 80 80" fill="none">' +
    '<defs><radialGradient id="asrHeadingBeamGrad" cx="40" cy="40" r="36" gradientUnits="userSpaceOnUse">' +
    '<stop offset="18%" stop-color="#3B82F6" stop-opacity="0.58" />' +
    '<stop offset="100%" stop-color="#3B82F6" stop-opacity="0" />' +
    "</radialGradient></defs>" +
    '<path d="M40 40 L21 6 A39 39 0 0 1 59 6 Z" fill="url(#asrHeadingBeamGrad)" />' +
    "</svg>";

  const halo = document.createElement("div");
  halo.className = "asr-location-halo";

  const pulse = document.createElement("div");
  pulse.className = "asr-location-pulse-ring";

  const base = document.createElement("div");
  base.className = `asr-location-base ${isDark ? "asr-location-base--dark" : ""}`;

  const core = document.createElement("div");
  core.className = "asr-location-core";
  base.appendChild(core);

  root.appendChild(headingWrap);
  root.appendChild(halo);
  root.appendChild(pulse);
  root.appendChild(base);
  return { root, headingWrap };
}

export const ASRMap = forwardRef<ASRMapHandle, ASRMapProps>(
  (
    {
      courses = [],
      totalCourses = 0,
      searchQuery = "",
      filterKey = "",
      clearedSet,
      hasPinnedPlayer = false,
      pinnedBoostMap,
      sessionRouteStops = [],
      isActive = true,
      isSidebarOpen = true,
      onCourseClick,
      onPinClick,
      onStackedClusterClick,
      onBoundsChange,
      onMapClick,
      theme: propTheme,
      className,
      hideControls = false,
      hasBottomRightOverlay = false,
    },
    ref,
  ) => {
    const contextTheme = useContext(ThemeContext);
    const theme = ((propTheme || contextTheme) === "light" ? "light" : "dark") as
      | "light"
      | "dark";
    const isDark = theme === "dark";

    const activeCourseId = useAppStore((s) => s.activeCourseId);
    const hoveredCourseId = useAppStore((s) => s.hoveredCourseId);
    const pendingMapFocus = useAppStore((s) => s.pendingMapFocus);
    const setPendingMapFocus = useAppStore((s) => s.setPendingMapFocus);
    const mapReady = useAppStore((s) => s.isMapReady);
    const setMapReady = useAppStore((s) => s.setIsMapReady);
    const setMapViewport = useAppStore((s) => s.setMapViewport);
    const mapLayerMode = useAppStore((s) => s.mapLayerMode);
    const setMapLayerMode = useAppStore((s) => s.setMapLayerMode);
    const setCircuitElevation = useAppStore((s) => s.setCircuitElevation);

    const mapContainerRef = useRef<HTMLDivElement>(null);
    const mapRef = useRef<mapboxgl.Map | null>(null);
    const styleLoadedRef = useRef(false);
    const userMarkerRef = useRef<mapboxgl.Marker | null>(null);
    const headingWrapRef = useRef<HTMLDivElement | null>(null);
    const currentStyleKeyRef = useRef<string>("");
    const programmaticCameraRef = useRef(false);
    const [cameraBearing, setCameraBearing] = useState(0);
    const [cameraPitch, setCameraPitch] = useState(0);
    const [hoverTooltip, setHoverTooltip] = useState<HoverTooltipState | null>(
      null,
    );
    const [failedHoverThumbs, setFailedHoverThumbs] = useState<
      Record<string, boolean>
    >({});
    const [clusterTooltip, setClusterTooltip] =
      useState<ClusterTooltipState | null>(null);
    const [webglContextLost, setWebglContextLost] = useState(false);
    const [mapRecoveryNonce, setMapRecoveryNonce] = useState(0);
    const autoRecoverCountRef = useRef(0);
    const deferredWebglRecoveryRef = useRef(false);
    const [showStreetScale, setShowStreetScale] = useState(false);
    const showStreetScaleRef = useRef(false);

    const isHeavyOverlayOccludingMap = useAppStore((s) =>
      Boolean((s.isSubmitModalOpen && !s.isSubmitMinimized) || s.playingVideoUrl),
    );
    const isHeavyOverlayOccludingMapRef = useRef(isHeavyOverlayOccludingMap);
    isHeavyOverlayOccludingMapRef.current = isHeavyOverlayOccludingMap;
    const isActiveRef = useRef(isActive);
    isActiveRef.current = isActive;

    // Flush any deferred WebGL context recovery silently once /courses is visible and unoccluded
    useEffect(() => {
      const tryFlushDeferredRecovery = () => {
        if (!deferredWebglRecoveryRef.current) return;
        const docHidden =
          typeof document !== "undefined" &&
          document.visibilityState === "hidden";
        if (
          docHidden ||
          !isActiveRef.current ||
          isHeavyOverlayOccludingMapRef.current
        ) {
          return;
        }
        deferredWebglRecoveryRef.current = false;
        setWebglContextLost(false);
        setMapRecoveryNonce((n) => n + 1);
      };

      tryFlushDeferredRecovery();
      if (typeof document === "undefined") return;
      document.addEventListener("visibilitychange", tryFlushDeferredRecovery);
      return () => {
        document.removeEventListener(
          "visibilitychange",
          tryFlushDeferredRecovery,
        );
      };
    }, [isActive, isHeavyOverlayOccludingMap]);

    const isSidebarOpenRef = useRef(isSidebarOpen);
    isSidebarOpenRef.current = isSidebarOpen;

    const clearedSetRef = useRef(clearedSet);
    clearedSetRef.current = clearedSet;

    const hasPinnedPlayerRef = useRef(hasPinnedPlayer);
    hasPinnedPlayerRef.current = hasPinnedPlayer;

    const pinnedBoostMapRef = useRef(pinnedBoostMap);
    pinnedBoostMapRef.current = pinnedBoostMap;

    const setMapViewportRef = useRef(setMapViewport);
    setMapViewportRef.current = setMapViewport;

    const getMapPadding = useCallback((): mapboxgl.PaddingOptions => {
      if (typeof window === "undefined") {
        return { top: 48, bottom: 48, left: 48, right: 48 };
      }
      const isDesktop = window.innerWidth >= 768;
      const panelWidth = window.innerWidth >= 1024 ? 466 : 416;
      return isDesktop
        ? {
            top: 64,
            bottom: 56,
            left: isSidebarOpenRef.current ? panelWidth + 20 : 56,
            right: 64,
          }
        : {
            top: 64,
            bottom: Math.round(window.innerHeight * 0.28) + 48,
            left: 32,
            right: 32,
          };
    }, []);
    const getMapPaddingRef = useRef(getMapPadding);
    getMapPaddingRef.current = getMapPadding;

    const { geojson: coursesGeoJson, stacksByCoordKey } = useMemo(
      () =>
        buildCoursesGeoJson(courses, {
          clearedSet,
          boostMap: pinnedBoostMap,
        }),
      [courses, clearedSet, pinnedBoostMap],
    );

    const selectedCourse = useMemo(() => {
      const targetId = activeCourseId || hoveredCourseId;
      if (!targetId) return null;
      return (
        courses.find(
          (c) =>
            c &&
            !c.isDivider &&
            (c.name === targetId ||
              c.name.toUpperCase() === targetId.toUpperCase()),
        ) || null
      );
    }, [courses, activeCourseId, hoveredCourseId]);

    const selectedGeoJson = useMemo(
      () => buildSelectedCourseGeoJson(selectedCourse),
      [selectedCourse],
    );

    const selectedFootprintGeoJson = useMemo(
      () => buildSelectedFootprintGeoJson(selectedCourse),
      [selectedCourse],
    );

    const sessionRouteGeoJson = useMemo(
      () => buildSessionRouteGeoJson(sessionRouteStops),
      [sessionRouteStops],
    );

    const coursesGeoJsonRef = useRef(coursesGeoJson);
    coursesGeoJsonRef.current = coursesGeoJson;

    const selectedGeoJsonRef = useRef(selectedGeoJson);
    selectedGeoJsonRef.current = selectedGeoJson;

    const selectedFootprintGeoJsonRef = useRef(selectedFootprintGeoJson);
    selectedFootprintGeoJsonRef.current = selectedFootprintGeoJson;

    const sessionRouteGeoJsonRef = useRef(sessionRouteGeoJson);
    sessionRouteGeoJsonRef.current = sessionRouteGeoJson;

    const sessionRouteStopsCountRef = useRef(sessionRouteStops.length);
    sessionRouteStopsCountRef.current = sessionRouteStops.length;

    const stacksByCoordKeyRef = useRef(stacksByCoordKey);
    stacksByCoordKeyRef.current = stacksByCoordKey;

    const callbacksRef = useRef({
      onCourseClick,
      onPinClick,
      onStackedClusterClick,
      onBoundsChange,
      onMapClick,
    });
    callbacksRef.current = {
      onCourseClick,
      onPinClick,
      onStackedClusterClick,
      onBoundsChange,
      onMapClick,
    };

    const isDarkRef = useRef(isDark);
    isDarkRef.current = isDark;

    const mapLayerModeRef = useRef(mapLayerMode);
    mapLayerModeRef.current = mapLayerMode;

    const {
      userLocation,
      userLocationAccuracy,
      isLocating,
      trackingMode,
      heading,
      geoError,
      clearGeoError,
      acquireLocation,
      cycleTrackingMode,
      stopTracking,
    } = useUserLocation({
      isActive,
      onFirstFix: ([lat, lng]) => {
        const map = mapRef.current;
        if (!map) return;
        programmaticCameraRef.current = true;
        map.flyTo({
          center: [lng, lat],
          zoom: Math.max(map.getZoom(), 13.5),
          padding: getMapPadding(),
          duration: 850,
          essential: true,
        });
      },
      onFollowUpdate: ([lat, lng]) => {
        const map = mapRef.current;
        if (!map) return;
        programmaticCameraRef.current = true;
        map.easeTo({
          center: [lng, lat],
          padding: getMapPadding(),
          duration: 380,
        });
      },
    });

    const stopTrackingRef = useRef(stopTracking);
    stopTrackingRef.current = stopTracking;

    const userLocationRef = useRef(userLocation);
    userLocationRef.current = userLocation;

    const userAccuracyGeoJson = useMemo(() => {
      if (!userLocation) {
        return {
          type: "FeatureCollection" as const,
          features: [],
        };
      }
      return buildUserAccuracyGeoJson(
        userLocation[0],
        userLocation[1],
        userLocationAccuracy,
      );
    }, [userLocation, userLocationAccuracy]);

    const userAccuracyGeoJsonRef = useRef(userAccuracyGeoJson);
    userAccuracyGeoJsonRef.current = userAccuracyGeoJson;

    const emitBounds = useCallback(
      (map: mapboxgl.Map) => {
        const center = map.getCenter();
        setMapViewport({
          center: [center.lat, center.lng],
          zoom: map.getZoom(),
        });
        const b = map.getBounds();
        if (b) {
          callbacksRef.current.onBoundsChange?.({
            north: b.getNorth(),
            south: b.getSouth(),
            east: b.getEast(),
            west: b.getWest(),
          });
        }
      },
      [setMapViewport],
    );

    const setupSourcesAndLayers = useCallback((map: mapboxgl.Map) => {
      const dark = isDarkRef.current;
      const isSatellite = mapLayerModeRef.current === "satellite";
      const currentTheme: "light" | "dark" = dark ? "dark" : "light";

      try {
        map.setProjection("globe");
        map.setFog(
          getAtmosphereFog(currentTheme, isSatellite) as mapboxgl.FogSpecification,
        );
      } catch {
        // ignore if globe/fog unsupported in headless renderer
      }

      // 0. Mapbox Terrain DEM v1 Source (zero API cost; powers silent Session Circuit climb/descent sampling)
      try {
        if (!map.getSource(SOURCE_TERRAIN_DEM)) {
          map.addSource(SOURCE_TERRAIN_DEM, {
            type: "raster-dem",
            url: "mapbox://mapbox.mapbox-terrain-dem-v1",
            tileSize: 512,
            maxzoom: 14,
          });
        }
        if (sessionRouteStopsCountRef.current >= 2) {
          map.setTerrain({
            source: SOURCE_TERRAIN_DEM,
            exaggeration: 0.0001,
          });
        } else {
          map.setTerrain(null);
        }
      } catch {
        // ignore if raster-dem unsupported in headless environment
      }

      // 1. User Accuracy Ring Source & Layers
      if (!map.getSource(SOURCE_USER_ACCURACY)) {
        map.addSource(SOURCE_USER_ACCURACY, {
          type: "geojson",
          data: userAccuracyGeoJsonRef.current,
        });
      } else {
        (map.getSource(SOURCE_USER_ACCURACY) as mapboxgl.GeoJSONSource).setData(
          userAccuracyGeoJsonRef.current,
        );
      }

      if (!map.getLayer(LAYER_ACCURACY_FILL)) {
        map.addLayer({
          id: LAYER_ACCURACY_FILL,
          type: "fill",
          source: SOURCE_USER_ACCURACY,
          paint: {
            "fill-color": "#3b82f6",
            "fill-opacity": 0.12,
          },
        });
      }
      if (!map.getLayer(LAYER_ACCURACY_STROKE)) {
        map.addLayer({
          id: LAYER_ACCURACY_STROKE,
          type: "line",
          source: SOURCE_USER_ACCURACY,
          paint: {
            "line-color": "#3b82f6",
            "line-opacity": 0.38,
            "line-width": 1.5,
          },
        });
      }

      // 1b. Session Queue Ordered Route Polyline (underneath clusters & pins)
      if (!map.getSource(SOURCE_SESSION_ROUTE_LINE)) {
        map.addSource(SOURCE_SESSION_ROUTE_LINE, {
          type: "geojson",
          data: sessionRouteGeoJsonRef.current.lineGeoJson,
        });
      } else {
        (
          map.getSource(SOURCE_SESSION_ROUTE_LINE) as mapboxgl.GeoJSONSource
        ).setData(sessionRouteGeoJsonRef.current.lineGeoJson);
      }

      if (!map.getLayer(LAYER_SESSION_ROUTE_CASING)) {
        map.addLayer({
          id: LAYER_SESSION_ROUTE_CASING,
          type: "line",
          source: SOURCE_SESSION_ROUTE_LINE,
          layout: {
            "line-cap": "round",
            "line-join": "round",
          },
          paint: {
            "line-color": dark || isSatellite ? "#09090b" : "#ffffff",
            "line-opacity": 0.72,
            "line-width": 5,
          },
        });
      }

      if (!map.getLayer(LAYER_SESSION_ROUTE_LINE)) {
        map.addLayer({
          id: LAYER_SESSION_ROUTE_LINE,
          type: "line",
          source: SOURCE_SESSION_ROUTE_LINE,
          layout: {
            "line-cap": "round",
            "line-join": "round",
          },
          paint: {
            "line-color": "#f4792f",
            "line-opacity": 0.92,
            "line-width": 2.6,
            "line-dasharray": [2, 1.6],
          },
        });
      }

      // 1c. Street-Level Course Length Geodesic Footprint Ring (minzoom 16)
      if (!map.getSource(SOURCE_SELECTED_FOOTPRINT)) {
        map.addSource(SOURCE_SELECTED_FOOTPRINT, {
          type: "geojson",
          data: selectedFootprintGeoJsonRef.current,
        });
      } else {
        (
          map.getSource(SOURCE_SELECTED_FOOTPRINT) as mapboxgl.GeoJSONSource
        ).setData(selectedFootprintGeoJsonRef.current);
      }

      if (!map.getLayer(LAYER_SELECTED_FOOTPRINT_FILL)) {
        map.addLayer({
          id: LAYER_SELECTED_FOOTPRINT_FILL,
          type: "fill",
          source: SOURCE_SELECTED_FOOTPRINT,
          minzoom: 16,
          paint: {
            "fill-color": "#f4792f",
            "fill-opacity": 0.1,
          },
        });
      }

      if (!map.getLayer(LAYER_SELECTED_FOOTPRINT_LINE)) {
        map.addLayer({
          id: LAYER_SELECTED_FOOTPRINT_LINE,
          type: "line",
          source: SOURCE_SELECTED_FOOTPRINT,
          minzoom: 16,
          paint: {
            "line-color": "#f4792f",
            "line-opacity": 0.85,
            "line-width": 1.75,
            "line-dasharray": [3, 2],
          },
        });
      }

      // 2. Courses Clustered GeoJSON Source (with true stacked course counts & 5-tier sums)
      if (!map.getSource(SOURCE_COURSES)) {
        map.addSource(SOURCE_COURSES, {
          type: "geojson",
          data: coursesGeoJsonRef.current,
          cluster: true,
          clusterMaxZoom: 11,
          clusterRadius: 28,
          clusterProperties: {
            totalCourses: ["+", ["get", "stackCount"]],
            clearedCourses: ["+", ["get", "clearedCount"]],
            boostCourses: ["+", ["get", "boostCount"]],
            totalRuns: ["+", ["get", "totalBucketRuns"]],
            tierEntry: ["+", ["get", "tierEntryCount"]],
            tierCore: ["+", ["get", "tierCoreCount"]],
            tierSolid: ["+", ["get", "tierSolidCount"]],
            tierHard: ["+", ["get", "tierHardCount"]],
            tierApex: ["+", ["get", "tierApexCount"]],
          },
        });
      } else {
        (map.getSource(SOURCE_COURSES) as mapboxgl.GeoJSONSource).setData(
          coursesGeoJsonRef.current,
        );
      }

      const strokeColor = dark || isSatellite ? "#09090b" : "#ffffff";
      const isDarkSurface = dark || isSatellite;

      // Cluster Core Fill Circle (outer ring is rendered by GPU @2x SDF LAYER_CLUSTER_RING)
      if (!map.getLayer(LAYER_CLUSTERS)) {
        map.addLayer({
          id: LAYER_CLUSTERS,
          type: "circle",
          source: SOURCE_COURSES,
          filter: ["has", "point_count"],
          paint: {
            "circle-color": isDarkSurface ? "#18181b" : "#ffffff",
            "circle-radius": [
              "step",
              ["coalesce", ["get", "totalCourses"], ["get", "point_count"]],
              13,
              10,
              15.5,
              35,
              18,
              100,
              21,
            ],
            "circle-stroke-width": 0,
            "circle-stroke-color": "transparent",
          },
        });
      }

      // GPU @2x Cluster Difficulty & Pinned Completion Donut Rings (synthesized on-demand via styleimagemissing)
      if (!map.getLayer(LAYER_CLUSTER_RING)) {
        map.addLayer({
          id: LAYER_CLUSTER_RING,
          type: "symbol",
          source: SOURCE_COURSES,
          filter: ["has", "point_count"],
          layout: {
            "icon-image": buildClusterRingIconExpression(
              hasPinnedPlayerRef.current,
              isDarkSurface,
            ) as mapboxgl.ExpressionSpecification,
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          },
        });
      }

      if (!map.getLayer(LAYER_CLUSTER_COUNT)) {
        map.addLayer({
          id: LAYER_CLUSTER_COUNT,
          type: "symbol",
          source: SOURCE_COURSES,
          filter: ["has", "point_count"],
          layout: {
            "text-field": [
              "to-string",
              ["coalesce", ["get", "totalCourses"], ["get", "point_count"]],
            ],
            "text-font": ["DIN Pro Bold", "Arial Unicode MS Bold"],
            "text-size": 11,
            "text-allow-overlap": true,
          },
          paint: {
            "text-color": dark || isSatellite ? "#ffffff" : "#18181b",
          },
        });
      }

      if (!map.getLayer(LAYER_PIN_CLEARED_RING)) {
        map.addLayer({
          id: LAYER_PIN_CLEARED_RING,
          type: "circle",
          source: SOURCE_COURSES,
          filter: [
            "all",
            ["!", ["has", "point_count"]],
            ["==", ["get", "cleared"], true],
            ["!=", ["get", "isBoost"], true],
          ],
          paint: {
            "circle-radius": [
              "interpolate",
              ["linear"],
              ["zoom"],
              8,
              9,
              13,
              11.5,
              17,
              14.5,
            ],
            "circle-color": "rgba(16, 185, 129, 0.22)",
            "circle-stroke-color": "#10b981",
            "circle-stroke-width": 2,
          },
        });
      }

      if (!map.getLayer(LAYER_PIN_BOOST_RING)) {
        map.addLayer({
          id: LAYER_PIN_BOOST_RING,
          type: "circle",
          source: SOURCE_COURSES,
          filter: [
            "all",
            ["!", ["has", "point_count"]],
            ["==", ["get", "isBoost"], true],
          ],
          paint: {
            "circle-radius": [
              "interpolate",
              ["linear"],
              ["zoom"],
              8,
              10,
              13,
              13,
              17,
              16,
            ],
            "circle-color": "rgba(245, 158, 11, 0.26)",
            "circle-stroke-color": "#f59e0b",
            "circle-stroke-width": 2.2,
          },
        });
      }

      if (!map.getLayer(LAYER_PIN_DOT)) {
        map.addLayer({
          id: LAYER_PIN_DOT,
          type: "circle",
          source: SOURCE_COURSES,
          filter: ["!", ["has", "point_count"]],
          paint: {
            "circle-color": ["get", "pinColor"],
            "circle-radius": [
              "interpolate",
              ["linear"],
              ["zoom"],
              8,
              ["case", [">", ["get", "stackCount"], 1], 7, 5],
              13,
              ["case", [">", ["get", "stackCount"], 1], 9, 7],
              17,
              ["case", [">", ["get", "stackCount"], 1], 11, 9],
            ],
            "circle-stroke-width": [
              "interpolate",
              ["linear"],
              ["zoom"],
              8,
              1.6,
              15,
              2.2,
            ],
            "circle-stroke-color": strokeColor,
          },
        });
      }

      if (!map.getLayer(LAYER_STACK_COUNT)) {
        map.addLayer({
          id: LAYER_STACK_COUNT,
          type: "symbol",
          source: SOURCE_COURSES,
          filter: [
            "all",
            ["!", ["has", "point_count"]],
            [">", ["get", "stackCount"], 1],
          ],
          layout: {
            "text-field": ["to-string", ["get", "stackCount"]],
            "text-font": ["DIN Pro Bold", "Arial Unicode MS Bold"],
            "text-size": 10,
            "text-allow-overlap": true,
          },
          paint: {
            "text-color": "#ffffff",
          },
        });
      }

      // High-Zoom Street/Plaza Spot Labels (auto-decluttered by Mapbox)
      if (!map.getLayer(LAYER_UNCLUSTERED_LABEL)) {
        map.addLayer({
          id: LAYER_UNCLUSTERED_LABEL,
          type: "symbol",
          source: SOURCE_COURSES,
          minzoom: 16.5,
          filter: ["!", ["has", "point_count"]],
          layout: {
            "text-field": ["get", "spotLabel"],
            "text-size": 10.5,
            "text-font": ["DIN Pro Bold", "Arial Unicode MS Bold"],
            "text-offset": [0, 1.35],
            "text-anchor": "top",
            "text-max-width": 14,
            "text-padding": 3,
            "text-allow-overlap": false,
          },
          paint: {
            "text-color": dark || isSatellite ? "#ffffff" : "#18181b",
            "text-halo-color":
              dark || isSatellite
                ? "rgba(9, 9, 11, 0.92)"
                : "rgba(255, 255, 255, 0.95)",
            "text-halo-width": 1.6,
          },
        });
      }

      // 3. Selected Course Highlight Source & Layers + Street-Level Takeoff Center Dot
      if (!map.getSource(SOURCE_SELECTED)) {
        map.addSource(SOURCE_SELECTED, {
          type: "geojson",
          data: selectedGeoJsonRef.current,
        });
      } else {
        (map.getSource(SOURCE_SELECTED) as mapboxgl.GeoJSONSource).setData(
          selectedGeoJsonRef.current,
        );
      }

      if (!map.getLayer(LAYER_SELECTED_RING)) {
        map.addLayer({
          id: LAYER_SELECTED_RING,
          type: "circle",
          source: SOURCE_SELECTED,
          paint: {
            "circle-color": "rgba(244, 121, 47, 0.22)",
            "circle-radius": [
              "interpolate",
              ["linear"],
              ["zoom"],
              8,
              14,
              14,
              17,
              18,
              20,
            ],
            "circle-stroke-width": 2.5,
            "circle-stroke-color": dark || isSatellite ? "#ffffff" : "#18181b",
          },
        });
      }

      if (!map.getLayer(LAYER_SELECTED_CORE)) {
        map.addLayer({
          id: LAYER_SELECTED_CORE,
          type: "circle",
          source: SOURCE_SELECTED,
          maxzoom: 16,
          paint: {
            "circle-color": "#ffffff",
            "circle-radius": 6.5,
            "circle-stroke-width": 2.5,
            "circle-stroke-color": "#d65317",
          },
        });
      }

      if (!map.getLayer(LAYER_SELECTED_CENTER_DOT)) {
        map.addLayer({
          id: LAYER_SELECTED_CENTER_DOT,
          type: "circle",
          source: SOURCE_SELECTED,
          minzoom: 16,
          paint: {
            "circle-radius": 2.5,
            "circle-color": "#ffffff",
            "circle-stroke-color": "#09090b",
            "circle-stroke-width": 1,
          },
        });
      }

      // 4. Session Queue Numbered Stop Badges (1..N)
      if (!map.getSource(SOURCE_SESSION_ROUTE_STOPS)) {
        map.addSource(SOURCE_SESSION_ROUTE_STOPS, {
          type: "geojson",
          data: sessionRouteGeoJsonRef.current.stopsGeoJson,
        });
      } else {
        (
          map.getSource(SOURCE_SESSION_ROUTE_STOPS) as mapboxgl.GeoJSONSource
        ).setData(sessionRouteGeoJsonRef.current.stopsGeoJson);
      }

      if (!map.getLayer(LAYER_SESSION_ROUTE_STOP_CIRCLE)) {
        map.addLayer({
          id: LAYER_SESSION_ROUTE_STOP_CIRCLE,
          type: "circle",
          source: SOURCE_SESSION_ROUTE_STOPS,
          paint: {
            "circle-radius": 8.5,
            "circle-color": "#d65317",
            "circle-stroke-width": 1.8,
            "circle-stroke-color": strokeColor,
            "circle-translate": [11, -11],
          },
        });
      }

      if (!map.getLayer(LAYER_SESSION_ROUTE_STOP_LABEL)) {
        map.addLayer({
          id: LAYER_SESSION_ROUTE_STOP_LABEL,
          type: "symbol",
          source: SOURCE_SESSION_ROUTE_STOPS,
          layout: {
            "text-field": ["get", "label"],
            "text-font": ["DIN Pro Bold", "Arial Unicode MS Bold"],
            "text-size": 10,
            "text-allow-overlap": true,
            "text-ignore-placement": true,
          },
          paint: {
            "text-color": "#ffffff",
            "text-translate": [11, -11],
          },
        });
      }
    }, []);

    const setupSourcesAndLayersRef = useRef(setupSourcesAndLayers);
    setupSourcesAndLayersRef.current = setupSourcesAndLayers;

    const fitMapToCourses = useCallback(() => {
      const map = mapRef.current;
      if (!map || !courses) return;

      const coords: Array<[number, number]> = [];
      for (const c of courses) {
        if (c && !c.isDivider && c.parsedCoords) {
          const [lat, lng] = c.parsedCoords;
          if (Number.isFinite(lat) && Number.isFinite(lng)) {
            coords.push([lng, lat]);
          }
        }
      }

      if (coords.length === 1) {
        map.flyTo({
          center: coords[0],
          zoom: SINGLE_PIN_ZOOM,
          padding: getMapPadding(),
          duration: 850,
          essential: true,
        });
        return;
      }

      if (coords.length > 1) {
        const extent = computeClusterExtent(coords);
        if (extent) {
          if (extent.spanLng < 0.002 && extent.spanLat < 0.002) {
            map.flyTo({
              center: extent.center,
              zoom: SINGLE_PIN_ZOOM,
              padding: getMapPadding(),
              duration: 850,
              essential: true,
            });
          } else {
            map.fitBounds(extent.bounds, {
              padding: getMapPadding(),
              maxZoom: 14,
              duration: 850,
            });
          }
          return;
        }
      }

      const isMobile = typeof window !== "undefined" && window.innerWidth < 768;
      const regionalView = resolveRegionalWorldView({
        isMobile,
        userLocation: userLocationRef.current ?? loadCoarseHomeAnchor(),
      });
      map.flyTo({
        center: regionalView.center,
        zoom: regionalView.zoom,
        duration: 750,
      });
    }, [courses, getMapPadding]);

    const resetViewToDefault = useCallback(() => {
      const map = mapRef.current;
      if (!map) return;
      stopTracking();
      programmaticCameraRef.current = true;
      const isMobile = typeof window !== "undefined" && window.innerWidth < 768;
      const regionalView = resolveRegionalWorldView({
        isMobile,
        userLocation: userLocationRef.current ?? loadCoarseHomeAnchor(),
      });
      map.flyTo({
        center: regionalView.center,
        zoom: regionalView.zoom,
        bearing: 0,
        pitch: 0,
        padding: { top: 0, bottom: 0, left: 0, right: 0 },
        duration: 650,
      });
      setMapViewportRef.current({
        center: [regionalView.center[1], regionalView.center[0]],
        zoom: regionalView.zoom,
      });
    }, [stopTracking]);

    const resetNorth = useCallback(() => {
      const map = mapRef.current;
      if (!map) return;
      stopTracking();
      map.easeTo({ bearing: 0, pitch: 0, duration: 450 });
    }, [stopTracking]);

    const frameCourseAndUser = useCallback(
      (courseCoords: [number, number]) => {
        const map = mapRef.current;
        if (!map) return;
        const currentLoc = useAppStore.getState().userLocation;
        const courseLngLat: [number, number] = [courseCoords[1], courseCoords[0]];

        if (currentLoc) {
          const bounds = new mapboxgl.LngLatBounds();
          bounds.extend(courseLngLat);
          bounds.extend([currentLoc[1], currentLoc[0]]);
          map.fitBounds(bounds, {
            padding: getMapPadding(),
            maxZoom: SINGLE_PIN_ZOOM,
            duration: 850,
          });
          return;
        }

        map.flyTo({
          center: courseLngLat,
          zoom: SINGLE_PIN_ZOOM,
          padding: getMapPadding(),
          duration: 850,
        });
      },
      [getMapPadding],
    );

    const locateUser = useCallback(() => {
      trackEvent("map_find_me_click", { status: "requested" });
      if (!userLocationRef.current) {
        acquireLocation("follow");
      } else {
        cycleTrackingMode();
      }
    }, [acquireLocation, cycleTrackingMode]);

    useImperativeHandle(
      ref,
      () => ({
        locateUser,
        resetView: resetViewToDefault,
        frameCourseAndUser,
        fitToCourses: fitMapToCourses,
        flyToCoords: (coords: [number, number], zoom = SINGLE_PIN_ZOOM) => {
          mapRef.current?.flyTo({
            center: [coords[1], coords[0]],
            zoom,
            padding: getMapPadding(),
            duration: 700,
          });
        },
        resize: () => {
          mapRef.current?.resize();
        },
      }),
      [
        locateUser,
        resetViewToDefault,
        frameCourseAndUser,
        fitMapToCourses,
        getMapPadding,
      ],
    );

    // Initialize Mapbox GL JS instance once
    useEffect(() => {
      if (!mapContainerRef.current || mapRef.current) return;

      mapboxgl.accessToken = getMapboxAccessToken();

      const isMobile = window.innerWidth < 768;
      const appState = useAppStore.getState();
      const savedViewport = appState.mapViewport;
      const regionalView = resolveRegionalWorldView({
        isMobile,
        userLocation: appState.userLocation ?? loadCoarseHomeAnchor(),
      });
      const initialCenter: [number, number] = savedViewport
        ? [savedViewport.center[1], savedViewport.center[0]]
        : regionalView.center;
      const initialZoom = savedViewport
        ? savedViewport.zoom
        : regionalView.zoom;

      const initialLayerMode = useAppStore.getState().mapLayerMode;
      const styleMode: "light" | "dark" | "satellite" =
        initialLayerMode === "satellite"
          ? "satellite"
          : isDarkRef.current
            ? "dark"
            : "light";
      currentStyleKeyRef.current = styleMode;

      const map = new mapboxgl.Map({
        container: mapContainerRef.current,
        style: getMapboxGlStyleUrl(styleMode),
        center: initialCenter,
        zoom: initialZoom,
        minZoom: 1.2,
        maxZoom: 21,
        attributionControl: false,
        pitchWithRotate: true,
      });

      map.addControl(
        new mapboxgl.AttributionControl({ compact: true }),
        "bottom-left",
      );
      map.addControl(
        new mapboxgl.ScaleControl({ maxWidth: 76, unit: "metric" }),
        "bottom-right",
      );

      const syncStreetScaleVisibility = (zoom: number) => {
        const next = Number.isFinite(zoom) && zoom >= STREET_SCALE_MIN_ZOOM;
        if (next !== showStreetScaleRef.current) {
          showStreetScaleRef.current = next;
          setShowStreetScale(next);
        }
      };
      syncStreetScaleVisibility(initialZoom);

      mapRef.current = map;
      setWebglContextLost(false);

      const canvas = map.getCanvas();
      let lostRecoveryTimer: number | null = null;
      let moveBoundsThrottleTimer: number | null = null;
      let lastMoveBoundsEmitTs = 0;

      const handleWebglContextLost = (ev: Event) => {
        ev.preventDefault();
        if (lostRecoveryTimer !== null) window.clearTimeout(lostRecoveryTimer);
        // Defer auto-rebuild silently while tab is hidden or occluded by Submit/CoursePinPicker or Video modal
        // so dual WebGL contexts on iOS Safari never ping-pong for GPU memory or flash error UI on close.
        const docHidden =
          typeof document !== "undefined" &&
          document.visibilityState === "hidden";
        if (
          docHidden ||
          !isActiveRef.current ||
          isHeavyOverlayOccludingMapRef.current
        ) {
          deferredWebglRecoveryRef.current = true;
          return;
        }
        setWebglContextLost(true);
        if (autoRecoverCountRef.current < 2) {
          lostRecoveryTimer = window.setTimeout(() => {
            const stillBlocked =
              (typeof document !== "undefined" &&
                document.visibilityState === "hidden") ||
              !isActiveRef.current ||
              isHeavyOverlayOccludingMapRef.current;
            if (stillBlocked) {
              deferredWebglRecoveryRef.current = true;
              return;
            }
            deferredWebglRecoveryRef.current = false;
            autoRecoverCountRef.current += 1;
            setMapRecoveryNonce((n) => n + 1);
          }, 1200);
        }
      };
      const handleWebglContextRestored = () => {
        deferredWebglRecoveryRef.current = false;
        if (lostRecoveryTimer !== null) {
          window.clearTimeout(lostRecoveryTimer);
          lostRecoveryTimer = null;
        }
        autoRecoverCountRef.current = 0;
        setWebglContextLost(false);
        try {
          map.resize();
          if (styleLoadedRef.current) {
            setupSourcesAndLayersRef.current(map);
          }
        } catch {
          setMapRecoveryNonce((n) => n + 1);
        }
      };
      canvas.addEventListener("webglcontextlost", handleWebglContextLost, false);
      canvas.addEventListener(
        "webglcontextrestored",
        handleWebglContextRestored,
        false,
      );

      map.on("styleimagemissing", (e: { id: string }) => {
        const sprite = renderClusterRingSprite(e.id);
        if (!sprite || map.hasImage(e.id)) return;
        try {
          map.addImage(e.id, sprite, { pixelRatio: 2 });
        } catch {
          // ignore duplicate image registration during style reloads
        }
      });

      map.on("style.load", () => {
        styleLoadedRef.current = true;
        setupSourcesAndLayersRef.current(map);
        setMapReady(true);
        emitBounds(map);
      });

      map.on("dragstart", () => {
        if (!programmaticCameraRef.current) {
          stopTrackingRef.current();
        }
        setHoverTooltip(null);
        setClusterTooltip(null);
      });

      map.on("rotate", () => {
        setCameraBearing(map.getBearing());
      });

      map.on("pitch", () => {
        setCameraPitch(map.getPitch());
      });

      map.on("zoom", () => {
        syncStreetScaleVisibility(map.getZoom());
      });

      map.on("move", () => {
        const now = Date.now();
        const elapsed = now - lastMoveBoundsEmitTs;
        if (elapsed >= 120) {
          lastMoveBoundsEmitTs = now;
          if (moveBoundsThrottleTimer !== null) {
            window.clearTimeout(moveBoundsThrottleTimer);
            moveBoundsThrottleTimer = null;
          }
          emitBounds(map);
        } else if (moveBoundsThrottleTimer === null) {
          moveBoundsThrottleTimer = window.setTimeout(() => {
            moveBoundsThrottleTimer = null;
            lastMoveBoundsEmitTs = Date.now();
            emitBounds(map);
          }, 120 - elapsed);
        }
      });

      map.on("moveend", () => {
        if (moveBoundsThrottleTimer !== null) {
          window.clearTimeout(moveBoundsThrottleTimer);
          moveBoundsThrottleTimer = null;
        }
        lastMoveBoundsEmitTs = Date.now();
        programmaticCameraRef.current = false;
        setCameraBearing(map.getBearing());
        setCameraPitch(map.getPitch());
        syncStreetScaleVisibility(map.getZoom());
        emitBounds(map);
      });

      const sortStackedCourses = (items: CourseData[]): CourseData[] => {
        const boostMap = pinnedBoostMapRef.current;
        return [...items].sort((a, b) => {
          const aBoost = boostMap?.[(a.name || "").toUpperCase()] ? 1 : 0;
          const bBoost = boostMap?.[(b.name || "").toUpperCase()] ? 1 : 0;
          if (aBoost !== bBoost) return bBoost - aBoost;
          return (
            Number(b.totalAllTimeRuns || b.totalRuns || 0) -
            Number(a.totalAllTimeRuns || a.totalRuns || 0)
          );
        });
      };

      let lastHandledClusterClickEvent: Event | null = null;

      // Cluster click -> padded fitBounds across ALL leaves (or StackedSpotPicker for tight stacks)
      const handleClusterClick = (e: mapboxgl.MapLayerMouseEvent) => {
        if (lastHandledClusterClickEvent === e.originalEvent) return;
        lastHandledClusterClickEvent = e.originalEvent;
        e.originalEvent.stopPropagation();
        setClusterTooltip(null);
        const clusterLayers = [LAYER_CLUSTERS, LAYER_CLUSTER_RING].filter(
          (id) => Boolean(map.getLayer(id)),
        );
        const features = map.queryRenderedFeatures(e.point, {
          layers: clusterLayers,
        });
        const feature = features[0];
        if (!feature || feature.geometry.type !== "Point") return;
        const clusterId = feature.properties?.cluster_id;
        const clusterCoords = feature.geometry.coordinates as [number, number];
        const source = map.getSource(SOURCE_COURSES) as
          | mapboxgl.GeoJSONSource
          | undefined;
        if (!source || typeof clusterId !== "number") return;
        const leafLimit = Math.max(Number(feature.properties?.point_count || 0), 500);

        source.getClusterExpansionZoom(clusterId, (err, expansionZoom) => {
          source.getClusterLeaves(clusterId, leafLimit, 0, (leafErr, leaves) => {
            const leafCoords: Array<[number, number]> = [];
            const leafCourses: CourseData[] = [];
            const uniqueBuckets = new Set<string>();

            if (!leafErr && Array.isArray(leaves)) {
              for (const leaf of leaves) {
                if (leaf.geometry.type === "Point") {
                  leafCoords.push(leaf.geometry.coordinates as [number, number]);
                }
                const ck = leaf.properties?.coordKey;
                if (typeof ck === "string") {
                  uniqueBuckets.add(ck);
                  const bucketCourses = stacksByCoordKeyRef.current.get(ck);
                  if (bucketCourses) {
                    for (const c of bucketCourses) leafCourses.push(c);
                  }
                }
              }
            }

            const extent = computeClusterExtent(leafCoords);
            const isTightStack =
              uniqueBuckets.size === 1 ||
              (extent !== null &&
                extent.spanLng < 0.0004 &&
                extent.spanLat < 0.0004 &&
                map.getZoom() >= 13.5);

            if (
              isTightStack &&
              leafCourses.length > 1 &&
              callbacksRef.current.onStackedClusterClick
            ) {
              callbacksRef.current.onStackedClusterClick(
                sortStackedCourses(leafCourses),
              );
              return;
            }

            const padding = getMapPaddingRef.current();
            if (extent && (extent.spanLng >= 0.0015 || extent.spanLat >= 0.0015)) {
              map.fitBounds(extent.bounds, {
                padding,
                maxZoom: 16.5,
                duration: 550,
              });
              return;
            }

            const target = resolveClusterClickCamera(
              map.getZoom(),
              err ? null : (expansionZoom ?? null),
              clusterCoords,
              extent,
            );
            map.easeTo({
              center: target.center,
              zoom: target.zoom,
              padding,
              duration: 550,
            });
          });
        });
      };
      map.on("click", LAYER_CLUSTERS, handleClusterClick);
      map.on("click", LAYER_CLUSTER_RING, handleClusterClick);

      let lastHandledClickEvent: Event | null = null;

      // Unclustered pin or high-zoom label click -> StackedSpotPicker if co-located or coarse-touch overlap
      const handleUnclusteredClick = (e: mapboxgl.MapLayerMouseEvent) => {
        if (lastHandledClickEvent === e.originalEvent) return;
        lastHandledClickEvent = e.originalEvent;
        e.originalEvent.stopPropagation();
        const isCoarsePointer =
          typeof window !== "undefined" &&
          window.matchMedia?.("(pointer: coarse)").matches;
        const queryArea:
          | mapboxgl.PointLike
          | [mapboxgl.PointLike, mapboxgl.PointLike] = isCoarsePointer
          ? [
              [e.point.x - 6, e.point.y - 6],
              [e.point.x + 6, e.point.y + 6],
            ]
          : e.point;
        const activeLayers = [LAYER_PIN_DOT, LAYER_UNCLUSTERED_LABEL].filter(
          (id) => Boolean(map.getLayer(id)),
        );
        const features = map.queryRenderedFeatures(queryArea, {
          layers: activeLayers,
        });
        if (features.length === 0) return;

        const seenCoordKeys = new Set<string>();
        const collected: CourseData[] = [];
        for (const f of features) {
          const coordKey = String(f.properties?.coordKey || "");
          if (!coordKey || seenCoordKeys.has(coordKey)) continue;
          seenCoordKeys.add(coordKey);
          const stack = stacksByCoordKeyRef.current.get(coordKey) || [];
          collected.push(...stack);
        }

        if (collected.length > 1 && callbacksRef.current.onStackedClusterClick) {
          callbacksRef.current.onStackedClusterClick(
            sortStackedCourses(collected),
          );
          return;
        }

        const course = collected[0];
        if (!course) return;

        const firstFeature = features[0];
        if (firstFeature.geometry.type === "Point") {
          const coords = firstFeature.geometry.coordinates as [number, number];
          map.easeTo({
            center: coords,
            zoom: Math.max(map.getZoom(), 12.5),
            padding: getMapPaddingRef.current(),
            duration: 650,
          });
        }

        if (callbacksRef.current.onPinClick) {
          callbacksRef.current.onPinClick(course);
        } else {
          callbacksRef.current.onCourseClick?.(course);
        }
      };
      map.on("click", LAYER_PIN_DOT, handleUnclusteredClick);
      map.on("click", LAYER_UNCLUSTERED_LABEL, handleUnclusteredClick);

      const updateClusterHover = (e: mapboxgl.MapLayerMouseEvent) => {
        map.getCanvas().style.cursor = "pointer";
        const feature = e.features?.[0];
        if (!feature) {
          setClusterTooltip(null);
          return;
        }
        const props = feature.properties || {};
        setClusterTooltip({
          x: e.point.x,
          y: e.point.y,
          totalCourses: Number(props.totalCourses ?? props.point_count ?? 0),
          totalRuns: Number(props.totalRuns ?? 0),
          clearedCourses: Number(props.clearedCourses ?? 0),
          boostCourses: Number(props.boostCourses ?? 0),
          hasPinnedPlayer: hasPinnedPlayerRef.current,
        });
      };

      const clearClusterHover = () => {
        map.getCanvas().style.cursor = "";
        setClusterTooltip(null);
      };

      let lastHoveredCourseName = "";

      const updatePinHover = (e: mapboxgl.MapLayerMouseEvent) => {
        map.getCanvas().style.cursor = "pointer";
        setClusterTooltip(null);
        const feature = e.features?.[0];
        if (!feature || feature.geometry.type !== "Point") return;
        const props = feature.properties;
        const hoveredName = String(props?.name || "").trim();
        if (hoveredName) {
          if (lastHoveredCourseName && lastHoveredCourseName !== hoveredName) {
            cancelPrefetchCourseDetail(lastHoveredCourseName);
          }
          lastHoveredCourseName = hoveredName;
          prefetchCourseDetail(hoveredName);
        }
        const [lng, lat] = feature.geometry.coordinates as [number, number];
        const loc = userLocationRef.current;
        const distLabel = loc
          ? formatDistanceKm(computeDistanceKm(loc, [lat, lng]))
          : null;
        let pinnedStatus: HoverTooltipState["pinnedStatus"] = null;
        if (hasPinnedPlayerRef.current) {
          const courseKey = hoveredName.toUpperCase();
          const boost = courseKey ? pinnedBoostMapRef.current?.[courseKey] : undefined;
          if (boost) {
            pinnedStatus = {
              kind: "boost",
              label: `+${boost.realisticLqGain.toFixed(2)} LQ`,
            };
          } else if (courseKey && clearedSetRef.current?.has(courseKey)) {
            pinnedStatus = { kind: "cleared", label: "RUN" };
          } else {
            pinnedStatus = { kind: "unrun", label: "UNRUN" };
          }
        }
        const videoUrl = String(props?.videoUrl || "").trim();
        const thumbnailUrl = videoUrl
          ? resolveVideoThumbnailUrl(videoUrl, "sm")
          : null;
        const microSpecs = formatCourseMicroSpecs({
          lengthMeters: Number(props?.lengthMeters || 0),
          elevationMeters: Number(props?.elevationMeters || 0),
          hasElevation: Boolean(props?.hasElevation),
          isSignedElevation: Boolean(props?.isSignedElevation),
          spotType: String(props?.spotType || ""),
          textures: String(props?.textures || ""),
        });
        setHoverTooltip({
          shortName: String(props?.shortName || props?.name || ""),
          runs: Number(props?.runs || 0),
          stackCount: Number(props?.stackCount || 1),
          distanceLabel: distLabel,
          microSpecs,
          thumbnailUrl,
          pinnedStatus,
          x: e.point.x,
          y: e.point.y,
        });
      };

      const clearPinHover = () => {
        map.getCanvas().style.cursor = "";
        if (lastHoveredCourseName) {
          cancelPrefetchCourseDetail(lastHoveredCourseName);
          lastHoveredCourseName = "";
        }
        setHoverTooltip(null);
        setClusterTooltip(null);
      };

      map.on("mouseenter", LAYER_CLUSTERS, updateClusterHover);
      map.on("mousemove", LAYER_CLUSTERS, updateClusterHover);
      map.on("mouseleave", LAYER_CLUSTERS, clearClusterHover);
      map.on("mouseenter", LAYER_CLUSTER_RING, updateClusterHover);
      map.on("mousemove", LAYER_CLUSTER_RING, updateClusterHover);
      map.on("mouseleave", LAYER_CLUSTER_RING, clearClusterHover);
      map.on("mouseenter", LAYER_PIN_DOT, updatePinHover);
      map.on("mousemove", LAYER_PIN_DOT, updatePinHover);
      map.on("mouseleave", LAYER_PIN_DOT, clearPinHover);
      map.on("mouseenter", LAYER_UNCLUSTERED_LABEL, updatePinHover);
      map.on("mouseleave", LAYER_UNCLUSTERED_LABEL, clearPinHover);
      map.on("movestart", clearPinHover);
      map.on("zoomstart", clearPinHover);

      map.on("click", (e) => {
        const hitLayers = [
          LAYER_CLUSTERS,
          LAYER_CLUSTER_RING,
          LAYER_PIN_DOT,
          LAYER_UNCLUSTERED_LABEL,
        ].filter((id) => Boolean(map.getLayer(id)));
        if (hitLayers.length > 0) {
          const hits = map.queryRenderedFeatures(e.point, {
            layers: hitLayers,
          });
          if (hits.length > 0) return;
        }
        callbacksRef.current.onMapClick?.();
      });

      return () => {
        if (lostRecoveryTimer !== null) {
          window.clearTimeout(lostRecoveryTimer);
          lostRecoveryTimer = null;
        }
        if (moveBoundsThrottleTimer !== null) {
          window.clearTimeout(moveBoundsThrottleTimer);
          moveBoundsThrottleTimer = null;
        }
        canvas.removeEventListener("webglcontextlost", handleWebglContextLost);
        canvas.removeEventListener(
          "webglcontextrestored",
          handleWebglContextRestored,
        );
        styleLoadedRef.current = false;
        if (!programmaticCameraRef.current) {
          try {
            const c = map.getCenter();
            if (c && Number.isFinite(c.lat) && Number.isFinite(c.lng)) {
              setMapViewportRef.current({
                center: [c.lat, c.lng],
                zoom: map.getZoom(),
              });
            }
          } catch {
            // ignore if map is already torn down
          }
        }
        if (userMarkerRef.current) {
          userMarkerRef.current.remove();
          userMarkerRef.current = null;
          headingWrapRef.current = null;
        }
        map.remove();
        mapRef.current = null;
        setMapReady(false);
      };
    }, [emitBounds, setMapReady, mapRecoveryNonce]);

    // Sync courses GeoJSON without rebuilding map (frozen while off-tab)
    useEffect(() => {
      if (!isActive) return;
      const map = mapRef.current;
      if (!map || !styleLoadedRef.current) return;
      const source = map.getSource(SOURCE_COURSES) as
        | mapboxgl.GeoJSONSource
        | undefined;
      if (source) {
        source.setData(coursesGeoJson);
      }
    }, [coursesGeoJson, mapReady, isActive]);

    // Sync selected course highlight ring & geodesic length footprint
    useEffect(() => {
      if (!isActive) return;
      const map = mapRef.current;
      if (!map || !styleLoadedRef.current) return;
      const source = map.getSource(SOURCE_SELECTED) as
        | mapboxgl.GeoJSONSource
        | undefined;
      if (source) {
        source.setData(selectedGeoJson);
      }
      const footprintSource = map.getSource(SOURCE_SELECTED_FOOTPRINT) as
        | mapboxgl.GeoJSONSource
        | undefined;
      if (footprintSource) {
        footprintSource.setData(selectedFootprintGeoJson);
      }
    }, [selectedGeoJson, selectedFootprintGeoJson, mapReady, isActive]);

    // Sync Session Queue route polyline & numbered stop badges
    useEffect(() => {
      if (!isActive) return;
      const map = mapRef.current;
      if (!map || !styleLoadedRef.current) return;
      const lineSource = map.getSource(SOURCE_SESSION_ROUTE_LINE) as
        | mapboxgl.GeoJSONSource
        | undefined;
      if (lineSource) {
        lineSource.setData(sessionRouteGeoJson.lineGeoJson);
      }
      const stopsSource = map.getSource(SOURCE_SESSION_ROUTE_STOPS) as
        | mapboxgl.GeoJSONSource
        | undefined;
      if (stopsSource) {
        stopsSource.setData(sessionRouteGeoJson.stopsGeoJson);
      }
    }, [sessionRouteGeoJson, mapReady, isActive]);

    // Keep LAYER_CLUSTER_RING icon expression synced when pinned player or theme/satellite switches
    const isDarkSurfaceMode = isDark || mapLayerMode === "satellite";
    useEffect(() => {
      if (!isActive) return;
      const map = mapRef.current;
      if (!map || !styleLoadedRef.current || !map.getLayer(LAYER_CLUSTER_RING)) {
        return;
      }
      try {
        map.setLayoutProperty(
          LAYER_CLUSTER_RING,
          "icon-image",
          buildClusterRingIconExpression(
            hasPinnedPlayer,
            isDarkSurfaceMode,
          ) as mapboxgl.ExpressionSpecification,
        );
      } catch {
        // ignore transient style reload errors
      }
    }, [hasPinnedPlayer, isDarkSurfaceMode, mapReady, isActive]);

    // Mount silent near-zero-exaggeration DEM terrain strictly when 2+ circuit stops need climb/descent sampling
    useEffect(() => {
      if (!isActive) return;
      const map = mapRef.current;
      if (!map || !styleLoadedRef.current) return;
      try {
        if (map.getSource(SOURCE_TERRAIN_DEM)) {
          if (sessionRouteStops.length >= 2) {
            map.setTerrain({
              source: SOURCE_TERRAIN_DEM,
              exaggeration: 0.0001,
            });
          } else {
            map.setTerrain(null);
          }
        }
      } catch {
        // ignore if terrain unsupported
      }
    }, [sessionRouteStops.length, isDark, mapLayerMode, mapReady, isActive]);

    // Client-side zero-cost DEM elevation sampling across active Session Circuits
    const circuitCoordsList = useMemo(
      () => sessionRouteStops.map((s) => s.coords),
      [sessionRouteStops],
    );
    const circuitSigPrefix = useMemo(
      () => sessionRouteStops.map((s) => s.name).join("|"),
      [sessionRouteStops],
    );
    const lastElevationSigRef = useRef<string>("");

    const sampleCircuitElevation = useCallback(() => {
      if (circuitCoordsList.length < 2) {
        if (lastElevationSigRef.current !== "") {
          lastElevationSigRef.current = "";
          setCircuitElevation(null);
        }
        return;
      }
      const map = mapRef.current;
      if (!map || !styleLoadedRef.current) return;
      try {
        const stats = computeCircuitTerrainStats(
          circuitCoordsList,
          (lngLat) => map.queryTerrainElevation(lngLat, { exaggerated: false }),
          8,
        );
        if (!stats) return;
        const sig = `${circuitSigPrefix}::${stats.gainMeters}:${stats.lossMeters}:${stats.sampledStops}`;
        if (sig !== lastElevationSigRef.current) {
          lastElevationSigRef.current = sig;
          setCircuitElevation(stats);
        }
      } catch {
        // ignore while DEM tiles are still streaming
      }
    }, [circuitCoordsList, circuitSigPrefix, setCircuitElevation]);

    useEffect(() => {
      if (!isActive) return;
      const map = mapRef.current;
      if (!map) return;
      sampleCircuitElevation();
      const onIdle = () => sampleCircuitElevation();
      map.on("idle", onIdle);
      map.on("moveend", onIdle);
      return () => {
        map.off("idle", onIdle);
        map.off("moveend", onIdle);
      };
    }, [sampleCircuitElevation, isActive]);

    // Consume pendingMapFocus deep-link requests (e.g. from CourseDetails or Compare Drawer)
    useEffect(() => {
      const map = mapRef.current;
      if (!map || !mapReady || !pendingMapFocus) return;
      const [lat, lng] = pendingMapFocus.coords;
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        programmaticCameraRef.current = true;
        map.flyTo({
          center: [lng, lat],
          zoom: pendingMapFocus.zoom ?? SINGLE_PIN_ZOOM,
          padding: getMapPadding(),
          duration: 750,
          essential: true,
        });
      }
      setPendingMapFocus(null);
    }, [pendingMapFocus, mapReady, getMapPadding, setPendingMapFocus]);

    // Sync user GPS accuracy polygon
    useEffect(() => {
      if (!isActive) return;
      const map = mapRef.current;
      if (!map || !styleLoadedRef.current) return;
      const source = map.getSource(SOURCE_USER_ACCURACY) as
        | mapboxgl.GeoJSONSource
        | undefined;
      if (source) {
        source.setData(userAccuracyGeoJson);
      }
    }, [userAccuracyGeoJson, mapReady, isActive]);

    // Sync Mapbox style on theme or satellite layer switch
    useEffect(() => {
      const map = mapRef.current;
      if (!map) return;
      const nextStyleMode: "light" | "dark" | "satellite" =
        mapLayerMode === "satellite"
          ? "satellite"
          : isDark
            ? "dark"
            : "light";
      if (currentStyleKeyRef.current === nextStyleMode) return;
      currentStyleKeyRef.current = nextStyleMode;
      styleLoadedRef.current = false;
      map.setStyle(getMapboxGlStyleUrl(nextStyleMode));
    }, [isDark, mapLayerMode]);

    // Sync user location puck marker
    useEffect(() => {
      const map = mapRef.current;
      if (!map || !mapReady) return;

      if (!userLocation) {
        if (userMarkerRef.current) {
          userMarkerRef.current.remove();
          userMarkerRef.current = null;
          headingWrapRef.current = null;
        }
        return;
      }

      const lngLat: [number, number] = [userLocation[1], userLocation[0]];
      if (!userMarkerRef.current) {
        const { root, headingWrap } = createUserLocationDom(isDark);
        headingWrapRef.current = headingWrap;
        userMarkerRef.current = new mapboxgl.Marker({
          element: root,
          anchor: "center",
        })
          .setLngLat(lngLat)
          .addTo(map);
      } else {
        userMarkerRef.current.setLngLat(lngLat);
      }
    }, [userLocation, mapReady, isDark]);

    // Update user puck heading beam & compass bearing
    useEffect(() => {
      const wrap = headingWrapRef.current;
      const map = mapRef.current;
      const mapBearing = map ? map.getBearing() : 0;
      if (wrap) {
        if (heading === null || Number.isNaN(heading)) {
          wrap.style.opacity = "0";
        } else {
          const relativeDeg = normalizeHeading(heading - mapBearing);
          wrap.style.opacity = "1";
          wrap.style.transform = `rotate3d(0, 0, 1, ${relativeDeg.toFixed(1)}deg)`;
        }
      }
      if (trackingMode === "compass" && heading !== null && map) {
        programmaticCameraRef.current = true;
        map.easeTo({ bearing: heading, duration: 160, easing: (t) => t });
      }
    }, [heading, trackingMode, cameraBearing]);

    // Update puck dark class on theme toggle
    useEffect(() => {
      const el = userMarkerRef.current?.getElement();
      if (!el) return;
      const base = el.querySelector(".asr-location-base");
      if (base) {
        base.classList.toggle("asr-location-base--dark", isDark);
      }
    }, [isDark]);

    // Container ResizeObserver
    useEffect(() => {
      if (!mapReady || !mapContainerRef.current || !mapRef.current) return;
      const observer = new ResizeObserver(() => {
        requestAnimationFrame(() => {
          mapRef.current?.resize();
        });
      });
      observer.observe(mapContainerRef.current);
      return () => observer.disconnect();
    }, [mapReady]);

    // Automatic map framing when searchQuery or explicit location filter changes
    const prevQuerySigRef = useRef(`${searchQuery}||${filterKey}`);
    useEffect(() => {
      if (!mapReady || !mapRef.current || !courses) return;
      const nextSig = `${searchQuery}||${filterKey}`;
      if (nextSig === prevQuerySigRef.current) return;
      prevQuerySigRef.current = nextSig;

      const activeCount = courses.filter((c) => c && !c.isDivider).length;
      const hasExplicitFilter = Boolean(searchQuery || filterKey);
      const isFiltered =
        hasExplicitFilter &&
        activeCount > 0 &&
        (filterKey ? true : activeCount < totalCourses * 0.95);

      if (isFiltered) {
        fitMapToCourses();
      }
    }, [courses, totalCourses, mapReady, searchQuery, filterKey, fitMapToCourses]);

    const handleToggleLayerMode = () => {
      const nextMode = mapLayerMode === "satellite" ? "street" : "satellite";
      setMapLayerMode(nextMode);
      trackEvent("map_layer_toggle", { mode: nextMode });
    };

    const handleZoomIn = () => mapRef.current?.zoomIn({ duration: 240 });
    const handleZoomOut = () => mapRef.current?.zoomOut({ duration: 240 });

    const isDarkControl = isDark;
    const showNorthReset =
      Math.abs(cameraBearing) > 1.5 || Math.abs(cameraPitch) > 1.5;
    const locateTitle =
      trackingMode === "compass"
        ? "Compass lock active (tap to unlock)"
        : trackingMode === "follow"
          ? "Following GPS (tap for compass heading lock)"
          : "Locate me";

    return (
      <div
        id="asr-map-container"
        data-asr-no-page-zoom="true"
        className={cn(
          "relative w-full h-full overflow-hidden shadow-2xl transition-colors duration-500",
          isSidebarOpen && "asr-map-sidebar-open",
          mapLayerMode === "satellite" && "asr-map-satellite",
          showStreetScale && "asr-map-street-scale",
          hasBottomRightOverlay && "asr-map-br-occluded",
          isDark
            ? "bg-[#05070c] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]"
            : "bg-zinc-100",
          className ||
            "h-[60vh] sm:h-[75vh] min-h-[500px] rounded-2xl border border-black/[0.08] dark:border-zinc-800",
        )}
      >
        <div ref={mapContainerRef} className="w-full h-full" />

        {/* Hover Tooltip (Safe React rendering with 16:9 video preview & micro-specs) */}
        {hoverTooltip && (() => {
          const activeThumb =
            hoverTooltip.thumbnailUrl &&
            !failedHoverThumbs[hoverTooltip.thumbnailUrl]
              ? hoverTooltip.thumbnailUrl
              : null;
          const isRichCard = Boolean(activeThumb || hoverTooltip.microSpecs);
          return (
            <div
              className="hidden sm:block pointer-events-none absolute z-[35] -translate-x-1/2 -translate-y-[calc(100%+16px)] transition-opacity duration-100"
              style={{ left: hoverTooltip.x, top: hoverTooltip.y }}
            >
              <div
                className={cn(
                  "border shadow-2xl overflow-hidden",
                  isRichCard
                    ? "rounded-xl w-[228px]"
                    : "flex items-center gap-2 px-3 py-1.5 rounded-full whitespace-nowrap",
                  isDark
                    ? "bg-zinc-950/96 text-white border-white/15"
                    : "bg-white/96 text-zinc-950 border-black/15",
                )}
              >
                {activeThumb && (
                  <div className="relative w-full aspect-video bg-zinc-900 overflow-hidden">
                    <img
                      src={activeThumb}
                      alt=""
                      referrerPolicy="no-referrer"
                      loading="eager"
                      onError={() =>
                        setFailedHoverThumbs((prev) => ({
                          ...prev,
                          [activeThumb]: true,
                        }))
                      }
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
                <div
                  className={cn(
                    isRichCard
                      ? "px-2.5 py-2 flex flex-col gap-1"
                      : "flex items-center gap-2",
                  )}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[11px] font-mono font-black tracking-wider uppercase leading-none truncate">
                      {hoverTooltip.shortName}
                    </span>
                    {hoverTooltip.stackCount > 1 && (
                      <span className="text-[10px] font-mono font-black px-1.5 py-0.5 rounded-full bg-orange-600 text-white leading-none shrink-0">
                        +{hoverTooltip.stackCount - 1}
                      </span>
                    )}
                    {hoverTooltip.pinnedStatus && (
                      <span
                        className={cn(
                          "text-[9px] font-mono font-black uppercase tracking-wider px-1.5 py-0.5 rounded-full leading-none tabular-nums shrink-0",
                          hoverTooltip.pinnedStatus.kind === "boost"
                            ? isDark
                              ? "bg-orange-500/20 text-orange-400"
                              : "bg-orange-100 text-orange-800"
                            : hoverTooltip.pinnedStatus.kind === "cleared"
                              ? isDark
                                ? "bg-emerald-500/20 text-emerald-400"
                                : "bg-emerald-100 text-emerald-700"
                              : isDark
                                ? "bg-white/10 text-zinc-300"
                                : "bg-black/10 text-zinc-700",
                        )}
                      >
                        {hoverTooltip.pinnedStatus.label}
                      </span>
                    )}
                    {!isRichCard && hoverTooltip.distanceLabel && (
                      <span
                        className={cn(
                          "pl-2 border-l text-[10px] font-mono font-black tabular-nums leading-none shrink-0",
                          isDark
                            ? "border-white/20 text-orange-400"
                            : "border-black/15 text-orange-600",
                        )}
                      >
                        {hoverTooltip.distanceLabel}
                      </span>
                    )}
                  </div>
                  {isRichCard && (
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums opacity-75">
                      <span className="truncate">
                        {hoverTooltip.microSpecs ||
                          `${hoverTooltip.runs} ${hoverTooltip.runs === 1 ? "RUN" : "RUNS"}`}
                      </span>
                      {hoverTooltip.distanceLabel && (
                        <span
                          className={cn(
                            "font-black shrink-0",
                            isDark ? "text-orange-400" : "text-orange-600",
                          )}
                        >
                          {hoverTooltip.distanceLabel}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Desktop Cluster Hover Tooltip */}
        {clusterTooltip && !hoverTooltip && clusterTooltip.totalCourses > 0 && (
          <div
            className="hidden sm:block pointer-events-none absolute z-[35] -translate-x-1/2 -translate-y-full pb-4"
            style={{ left: clusterTooltip.x, top: clusterTooltip.y }}
          >
            <div
              className={cn(
                "px-2.5 py-1.5 rounded-xl border shadow-xl flex items-center gap-2 whitespace-nowrap",
                isDarkControl
                  ? "bg-zinc-950/95 border-white/15 text-white"
                  : "bg-white/95 border-black/10 text-zinc-900",
              )}
            >
              <span className="font-display font-black uppercase text-[11px] tracking-tight tabular-nums">
                {clusterTooltip.totalCourses}{" "}
                {clusterTooltip.totalCourses === 1 ? "COURSE" : "COURSES"}
              </span>
              {clusterTooltip.totalRuns > 0 && (
                <span className="font-mono tabular-nums text-[10px] font-bold opacity-70">
                  {clusterTooltip.totalRuns}{" "}
                  {clusterTooltip.totalRuns === 1 ? "RUN" : "RUNS"}
                </span>
              )}
              {clusterTooltip.hasPinnedPlayer && clusterTooltip.boostCourses > 0 && (
                <span
                  className={cn(
                    "px-1.5 py-0.5 rounded border text-[9px] font-mono font-black uppercase tabular-nums",
                    isDarkControl
                      ? "bg-amber-500/20 text-amber-400 border-amber-500/35"
                      : "bg-amber-100 text-amber-800 border-amber-300",
                  )}
                >
                  {clusterTooltip.boostCourses} BOOST
                </span>
              )}
              {clusterTooltip.hasPinnedPlayer && clusterTooltip.clearedCourses > 0 && (
                <span
                  className={cn(
                    "px-1.5 py-0.5 rounded border text-[9px] font-mono font-black uppercase tabular-nums",
                    isDarkControl
                      ? "bg-emerald-500/20 text-emerald-400 border-emerald-500/35"
                      : "bg-emerald-100 text-emerald-700 border-emerald-300",
                  )}
                >
                  {clusterTooltip.clearedCourses === clusterTooltip.totalCourses
                    ? "ALL RUN"
                    : `${clusterTooltip.clearedCourses}/${clusterTooltip.totalCourses} RUN`}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Non-blocking Geolocation Error Toast */}
        {geoError && (
          <div
            role="status"
            aria-live="polite"
            className={cn(
              "absolute top-4 left-1/2 -translate-x-1/2 z-30 max-w-[90vw] sm:max-w-md px-3.5 py-2.5 rounded-2xl border shadow-xl sm:backdrop-blur-md flex items-center gap-2.5 text-xs font-semibold asr-fade-in",
              isDarkControl
                ? "bg-zinc-950/95 border-rose-500/35 text-zinc-100"
                : "bg-white/95 border-rose-500/35 text-zinc-900",
            )}
          >
            <AlertCircle size={16} className="text-rose-500 shrink-0" />
            <span className="leading-snug">{geoError}</span>
            <button
              type="button"
              onClick={clearGeoError}
              aria-label="Dismiss location message"
              className="p-1 rounded-lg opacity-60 hover:opacity-100 transition-opacity shrink-0"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* WebGL Context Loss Recovery Overlay */}
        {webglContextLost && (
          <div
            role="status"
            aria-live="polite"
            className={cn(
              "absolute inset-0 z-30 flex items-center justify-center px-6",
              isDark ? "bg-black/70" : "bg-black/45",
            )}
          >
            <div
              className={cn(
                "max-w-xs w-full rounded-2xl border p-4 text-center shadow-2xl",
                isDark
                  ? "border-white/15 bg-zinc-950 text-white"
                  : "border-black/[0.12] bg-white text-zinc-900",
              )}
            >
              <p className="font-display text-sm font-black uppercase tracking-tight">
                Map Graphics Paused
              </p>
              <p
                className={cn(
                  "mt-1 text-xs",
                  isDark ? "text-zinc-400" : "text-zinc-600",
                )}
              >
                Your browser paused WebGL memory while backgrounded.
              </p>
              <button
                type="button"
                onClick={() => {
                  autoRecoverCountRef.current = 0;
                  setWebglContextLost(false);
                  setMapRecoveryNonce((n) => n + 1);
                }}
                className="mt-3 min-h-[44px] w-full rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-display text-xs font-black uppercase tracking-wider transition-colors cursor-pointer"
              >
                Reload Map
              </button>
            </div>
          </div>
        )}

        {/* Map Controls Stack (Top-Right) */}
        {!hideControls && (
          <div className="absolute top-4 right-3 sm:right-4 z-20 flex flex-col gap-2 pointer-events-auto">
            {/* Locate / Follow / Compass Lock */}
            <button
              type="button"
              onClick={locateUser}
              aria-label={locateTitle}
              title={locateTitle}
              aria-pressed={trackingMode !== "idle"}
              className={cn(
                "w-11 h-11 rounded-2xl border flex items-center justify-center shadow-lg transition-[background-color,border-color,color,transform] duration-150 transform-gpu backface-hidden active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-orange-500 sm:backdrop-blur-md",
                isLocating
                  ? "bg-orange-600 border-orange-400 text-white animate-pulse"
                  : trackingMode === "compass"
                    ? "bg-orange-600 border-orange-300 text-white ring-2 ring-orange-400/50"
                    : trackingMode === "follow"
                      ? "bg-orange-600 border-orange-400 text-white"
                      : userLocation
                        ? isDarkControl
                          ? "bg-zinc-950/95 border-orange-500/50 text-orange-400 hover:text-orange-300"
                          : "bg-white/95 border-orange-500/50 text-orange-600 hover:text-orange-700"
                        : isDarkControl
                          ? "bg-zinc-950/92 border-white/15 text-zinc-200 hover:text-white"
                          : "bg-white/95 border-black/10 text-zinc-800 hover:text-black",
              )}
            >
              {trackingMode === "compass" ? (
                <Compass size={19} strokeWidth={2.5} />
              ) : trackingMode === "follow" ? (
                <Navigation
                  size={18}
                  strokeWidth={2.5}
                  className="fill-current"
                />
              ) : (
                <LocateFixed size={18} strokeWidth={2.5} />
              )}
            </button>

            {/* North Compass Reset (only when rotated or pitched) */}
            {showNorthReset && (
              <button
                type="button"
                onClick={resetNorth}
                aria-label="Reset map orientation to North"
                title="Reset to North"
                className={cn(
                  "w-11 h-11 rounded-2xl border flex items-center justify-center shadow-lg transition-[background-color,border-color,color,transform] duration-150 transform-gpu backface-hidden active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-orange-500 sm:backdrop-blur-md",
                  isDarkControl
                    ? "bg-zinc-950/92 border-white/15 text-zinc-100 hover:text-white"
                    : "bg-white/95 border-black/10 text-zinc-900 hover:text-black",
                )}
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  style={{
                    transform: `rotate(${-cameraBearing}deg)`,
                    transition: "transform 120ms linear",
                  }}
                >
                  <path d="M12 2L15.5 12H8.5L12 2Z" fill="#f43f5e" />
                  <path
                    d="M12 22L8.5 12H15.5L12 22Z"
                    fill={isDarkControl ? "#e4e4e7" : "#52525b"}
                  />
                  <circle
                    cx="12"
                    cy="12"
                    r="2"
                    fill={isDarkControl ? "#09090b" : "#ffffff"}
                  />
                </svg>
              </button>
            )}

            {/* Vector / Satellite Toggle */}
            <button
              type="button"
              onClick={handleToggleLayerMode}
              aria-label={`Switch to ${mapLayerMode === "satellite" ? "vector" : "satellite"} map`}
              title={
                mapLayerMode === "satellite" ? "Vector map" : "Satellite view"
              }
              aria-pressed={mapLayerMode === "satellite"}
              className={cn(
                "w-11 h-11 rounded-2xl border flex items-center justify-center shadow-lg transition-[background-color,border-color,color,transform] duration-150 transform-gpu backface-hidden active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-orange-500 sm:backdrop-blur-md",
                mapLayerMode === "satellite"
                  ? "bg-orange-600 border-orange-400 text-white"
                  : isDarkControl
                    ? "bg-zinc-950/92 border-white/15 text-zinc-200 hover:text-white"
                    : "bg-white/95 border-black/10 text-zinc-800 hover:text-black",
              )}
            >
              <Layers size={18} strokeWidth={2.5} />
            </button>

            {/* Reset Map to World View */}
            <button
              type="button"
              onClick={resetViewToDefault}
              aria-label="Reset to world view"
              title="Reset to world view"
              className={cn(
                "w-11 h-11 rounded-2xl border flex items-center justify-center shadow-lg transition-[background-color,border-color,color,transform] duration-150 transform-gpu backface-hidden active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-orange-500 sm:backdrop-blur-md",
                isDarkControl
                  ? "bg-zinc-950/92 border-white/15 text-zinc-200 hover:text-white"
                  : "bg-white/95 border-black/10 text-zinc-800 hover:text-black",
              )}
            >
              <Globe size={17} strokeWidth={2.5} />
            </button>

            {/* Zoom Controls (Desktop Only) */}
            <div
              className={cn(
                "hidden md:flex flex-col items-center rounded-2xl border overflow-hidden shadow-lg sm:backdrop-blur-md",
                isDarkControl
                  ? "bg-zinc-950/92 border-white/15"
                  : "bg-white/95 border-black/10",
              )}
            >
              <button
                type="button"
                onClick={handleZoomIn}
                aria-label="Zoom in"
                className={cn(
                  "w-11 h-10 flex items-center justify-center transition-colors active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isDarkControl
                    ? "text-zinc-200 hover:text-white hover:bg-white/10"
                    : "text-zinc-800 hover:text-black hover:bg-black/5",
                )}
              >
                <Plus size={17} strokeWidth={2.5} />
              </button>
              <div
                className={cn(
                  "w-5 h-px",
                  isDarkControl ? "bg-white/10" : "bg-black/10",
                )}
              />
              <button
                type="button"
                onClick={handleZoomOut}
                aria-label="Zoom out"
                className={cn(
                  "w-11 h-10 flex items-center justify-center transition-colors active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                  isDarkControl
                    ? "text-zinc-200 hover:text-white hover:bg-white/10"
                    : "text-zinc-800 hover:text-black hover:bg-black/5",
                )}
              >
                <Minus size={17} strokeWidth={2.5} />
              </button>
            </div>
          </div>
        )}
      </div>
    );
  },
);
