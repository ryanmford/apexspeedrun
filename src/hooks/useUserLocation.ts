import { useCallback, useEffect, useRef, useState } from "react";
import { useAppStore } from "../store/useAppStore";
import {
  normalizeHeading,
  saveCoarseHomeAnchor,
  shortestAngleDelta,
} from "../components/views/map/map-utils";

export type TrackingMode = "idle" | "follow" | "compass";

export interface UseUserLocationOptions {
  isActive?: boolean;
  onFirstFix?: (coords: [number, number]) => void;
  onFollowUpdate?: (coords: [number, number]) => void;
}

function classifyGeoError(err: GeolocationPositionError): string {
  switch (err.code) {
    case err.PERMISSION_DENIED:
      return "Location permission denied. Enable location access in your browser settings.";
    case err.POSITION_UNAVAILABLE:
      return "Location unavailable. Check GPS or network connection.";
    case err.TIMEOUT:
      return "Location request timed out. Try again.";
    default:
      return "Unable to determine your location.";
  }
}

export function useUserLocation(options: UseUserLocationOptions = {}) {
  const { isActive = true } = options;
  const userLocation = useAppStore((s) => s.userLocation);
  const setUserLocation = useAppStore((s) => s.setUserLocation);
  const userLocationAccuracy = useAppStore((s) => s.userLocationAccuracy);
  const setUserLocationAccuracy = useAppStore((s) => s.setUserLocationAccuracy);
  const isMapLocating = useAppStore((s) => s.isMapLocating);
  const setIsMapLocating = useAppStore((s) => s.setIsMapLocating);
  const setCourseSortMode = useAppStore((s) => s.setCourseSortMode);

  const [trackingMode, setTrackingMode] = useState<TrackingMode>("idle");
  const [heading, setHeading] = useState<number | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [isPageVisible, setIsPageVisible] = useState<boolean>(() =>
    typeof document === "undefined"
      ? true
      : document.visibilityState === "visible",
  );

  const trackingModeRef = useRef<TrackingMode>(trackingMode);
  trackingModeRef.current = trackingMode;

  const watchIdRef = useRef<number | null>(null);
  const watchDesiredRef = useRef(false);
  const lastHighAccuracyRef = useRef(true);
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const smoothedHeadingRef = useRef<number | null>(null);
  const lastHeadingEmitRef = useRef(0);
  const hasAbsoluteOrientationRef = useRef(false);
  const orientationRequestedRef = useRef(false);
  const callbacksRef = useRef(options);
  callbacksRef.current = options;

  const clearGeoError = useCallback(() => setGeoError(null), []);

  const emitSmoothedHeading = useCallback((rawDeg: number) => {
    const normalized = normalizeHeading(rawDeg);
    const prev = smoothedHeadingRef.current;
    const next =
      prev === null
        ? normalized
        : normalizeHeading(prev + shortestAngleDelta(prev, normalized) * 0.28);
    smoothedHeadingRef.current = next;

    const now = performance.now();
    if (now - lastHeadingEmitRef.current >= 50) {
      lastHeadingEmitRef.current = now;
      setHeading(next);
    }
  }, []);

  const requestCompassPermissionSync = useCallback(() => {
    if (orientationRequestedRef.current) return;
    orientationRequestedRef.current = true;
    const DOE =
      typeof window !== "undefined"
        ? (window.DeviceOrientationEvent as unknown as {
            requestPermission?: () => Promise<"granted" | "denied">;
          })
        : undefined;
    if (DOE && typeof DOE.requestPermission === "function") {
      DOE.requestPermission().catch(() => {
        // Compass permission is optional; GPS dot continues working without heading beam
      });
    }
  }, []);

  const clearActiveWatch = useCallback(() => {
    if (
      watchIdRef.current !== null &&
      typeof navigator !== "undefined" &&
      navigator.geolocation
    ) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const startWatch = useCallback(
    (highAccuracy: boolean) => {
      watchDesiredRef.current = true;
      lastHighAccuracyRef.current = highAccuracy;
      if (typeof navigator === "undefined" || !navigator.geolocation) return;
      if (
        !isActiveRef.current ||
        (typeof document !== "undefined" &&
          document.visibilityState !== "visible")
      ) {
        clearActiveWatch();
        return;
      }
      clearActiveWatch();

      watchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          const coords: [number, number] = [
            pos.coords.latitude,
            pos.coords.longitude,
          ];
          setUserLocation(coords);
          saveCoarseHomeAnchor(coords);
          setUserLocationAccuracy(pos.coords.accuracy || null);
          setGeoError(null);

          if (
            typeof pos.coords.heading === "number" &&
            Number.isFinite(pos.coords.heading) &&
            (pos.coords.speed ?? 0) >= 0.4 &&
            !hasAbsoluteOrientationRef.current
          ) {
            emitSmoothedHeading(pos.coords.heading);
          }

          if (
            trackingModeRef.current === "follow" ||
            trackingModeRef.current === "compass"
          ) {
            callbacksRef.current.onFollowUpdate?.(coords);
          }
        },
        (err) => {
          if (
            highAccuracy &&
            (err.code === err.TIMEOUT || err.code === err.POSITION_UNAVAILABLE)
          ) {
            startWatch(false);
          }
        },
        {
          enableHighAccuracy: highAccuracy,
          maximumAge: highAccuracy ? 10000 : 30000,
          timeout: highAccuracy ? 12000 : 20000,
        },
      );
    },
    [
      clearActiveWatch,
      emitSmoothedHeading,
      setUserLocation,
      setUserLocationAccuracy,
    ],
  );

  const acquireLocation = useCallback(
    (desiredMode: TrackingMode = "follow") => {
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        setGeoError("Geolocation is not supported in this browser.");
        return;
      }

      requestCompassPermissionSync();
      setGeoError(null);
      setIsMapLocating(true);

      const handleSuccess = (
        pos: GeolocationPosition,
        usedHighAccuracy: boolean,
      ) => {
        const coords: [number, number] = [
          pos.coords.latitude,
          pos.coords.longitude,
        ];
        setUserLocation(coords);
        saveCoarseHomeAnchor(coords);
        setUserLocationAccuracy(pos.coords.accuracy || null);
        setCourseSortMode("nearest");
        setIsMapLocating(false);
        setTrackingMode(desiredMode);
        callbacksRef.current.onFirstFix?.(coords);
        startWatch(usedHighAccuracy);
      };

      navigator.geolocation.getCurrentPosition(
        (pos) => handleSuccess(pos, true),
        (err) => {
          if (
            err.code === err.TIMEOUT ||
            err.code === err.POSITION_UNAVAILABLE
          ) {
            navigator.geolocation.getCurrentPosition(
              (lowPos) => handleSuccess(lowPos, false),
              (lowErr) => {
                setIsMapLocating(false);
                setGeoError(classifyGeoError(lowErr));
              },
              { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 },
            );
            return;
          }
          setIsMapLocating(false);
          setGeoError(classifyGeoError(err));
        },
        { enableHighAccuracy: true, timeout: 9000, maximumAge: 20000 },
      );
    },
    [
      requestCompassPermissionSync,
      setIsMapLocating,
      setCourseSortMode,
      setUserLocation,
      setUserLocationAccuracy,
      startWatch,
    ],
  );

  const cycleTrackingMode = useCallback(() => {
    requestCompassPermissionSync();
    if (!userLocation) {
      acquireLocation("follow");
      return;
    }
    if (trackingModeRef.current === "idle") {
      setTrackingMode("follow");
      callbacksRef.current.onFirstFix?.(userLocation);
      if (watchIdRef.current === null) startWatch(true);
    } else if (trackingModeRef.current === "follow") {
      setTrackingMode("compass");
      callbacksRef.current.onFirstFix?.(userLocation);
    } else {
      setTrackingMode("idle");
    }
  }, [acquireLocation, requestCompassPermissionSync, startWatch, userLocation]);

  const stopTracking = useCallback(() => {
    setTrackingMode("idle");
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVisChange = () => {
      setIsPageVisible(document.visibilityState === "visible");
    };
    document.addEventListener("visibilitychange", onVisChange);
    return () => document.removeEventListener("visibilitychange", onVisChange);
  }, []);

  const sensorsLive = Boolean(userLocation && isActive && isPageVisible);

  useEffect(() => {
    if (!isActive || !isPageVisible) {
      clearActiveWatch();
      return;
    }
    if (watchDesiredRef.current && watchIdRef.current === null) {
      startWatch(lastHighAccuracyRef.current);
    }
  }, [isActive, isPageVisible, clearActiveWatch, startWatch]);

  useEffect(() => {
    if (!sensorsLive) return;

    const handleAbsolute = (e: DeviceOrientationEvent) => {
      if (typeof e.alpha === "number" && Number.isFinite(e.alpha)) {
        hasAbsoluteOrientationRef.current = true;
        emitSmoothedHeading(360 - e.alpha);
      }
    };

    const handleStandard = (e: DeviceOrientationEvent) => {
      const webkitHeading = (
        e as unknown as { webkitCompassHeading?: number }
      ).webkitCompassHeading;
      if (typeof webkitHeading === "number" && Number.isFinite(webkitHeading)) {
        hasAbsoluteOrientationRef.current = true;
        emitSmoothedHeading(webkitHeading);
      } else if (
        !hasAbsoluteOrientationRef.current &&
        typeof e.alpha === "number" &&
        Number.isFinite(e.alpha)
      ) {
        emitSmoothedHeading(360 - e.alpha);
      }
    };

    window.addEventListener(
      "deviceorientationabsolute",
      handleAbsolute as EventListener,
      true,
    );
    window.addEventListener("deviceorientation", handleStandard, true);

    return () => {
      window.removeEventListener(
        "deviceorientationabsolute",
        handleAbsolute as EventListener,
        true,
      );
      window.removeEventListener("deviceorientation", handleStandard, true);
    };
  }, [sensorsLive, emitSmoothedHeading]);

  useEffect(() => {
    return () => {
      clearActiveWatch();
    };
  }, [clearActiveWatch]);

  return {
    userLocation,
    userLocationAccuracy,
    isLocating: isMapLocating,
    trackingMode,
    heading,
    geoError,
    clearGeoError,
    acquireLocation,
    cycleTrackingMode,
    stopTracking,
  };
}
