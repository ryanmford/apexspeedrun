import { useEffect } from "react";

export const NO_PAGE_ZOOM_SELECTOR = '[data-asr-no-page-zoom="true"]';

/**
 * 4-Zone Mobile PWA Touch & Zoom Policy (`SKILL-109` v2):
 * 1. Reading & Inspection Surfaces (Home, Rankings, Inspector bodies, Form bodies):
 *    Native browser pinch-zoom ALLOWED (`maximum-scale=5`, WCAG 1.4.4).
 * 2. Fixed App Chrome, Sheet Handles & Lightboxes (`[data-asr-no-page-zoom="true"]`):
 *    Native browser page zoom PREVENTED so fixed bars/handles never trap the user in a zoomed viewport.
 * 3. Custom Gesture Stages (Mapbox WebGL `/courses`, Video Lab `/lab`, `CoursePinPicker`):
 *    Native browser page zoom PREVENTED unless an unlocked reading modal (`data-modal-lock="true"`) is open above the route.
 * 4. Video Proof Players (`VideoPinchZoomStage` inside `ASRVideoModal`, `LocalVideoLightbox`, `QuickFrameTimerModal`):
 *    Native browser page zoom PREVENTED (`data-asr-no-page-zoom="true"`) while focal `1x–4x` video pinch-zoom handles inspection.
 */
export function shouldPreventNativePageZoom(
  target: EventTarget | null,
  doc: Document = document,
): boolean {
  const el =
    target instanceof Element
      ? target
      : target && typeof (target as Node).parentElement === "object"
        ? (target as Node).parentElement
        : null;

  if (el?.closest(NO_PAGE_ZOOM_SELECTOR)) {
    return true;
  }

  const root = doc?.documentElement;
  if (!root) return false;

  const routeLock = root.getAttribute("data-route-lock");
  const hasModalLock = root.getAttribute("data-modal-lock") === "true";
  if ((routeLock === "courses" || routeLock === "lab") && !hasModalLock) {
    return true;
  }

  return false;
}

export function useTouchZoomPolicy(): void {
  useEffect(() => {
    if (typeof document === "undefined") return;

    const handleGesture = (e: Event) => {
      if (shouldPreventNativePageZoom(e.target, document)) {
        e.preventDefault();
      }
    };

    document.addEventListener("gesturestart", handleGesture, {
      passive: false,
    });
    document.addEventListener("gesturechange", handleGesture, {
      passive: false,
    });

    return () => {
      document.removeEventListener("gesturestart", handleGesture);
      document.removeEventListener("gesturechange", handleGesture);
    };
  }, []);
}
