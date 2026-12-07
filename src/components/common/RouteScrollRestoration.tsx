import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

export function RouteScrollRestoration() {
  const location = useLocation();
  const navType = useNavigationType();
  const prevActiveLocStr = useRef<string | null>(null);

  useLayoutEffect(() => {
    // Only look at the root location pathname to determine page changes
    let activeLoc = location;
    while (activeLoc.state?.backgroundLocation) {
      activeLoc = activeLoc.state.backgroundLocation;
    }

    // Ignore updates to the active loc that are just search param changes
    const locStr = activeLoc.pathname;
    let rafId: number | null = null;
    let timerId: number | null = null;

    if (navType === "POP") {
      let savedScroll: string | null;
      try {
        savedScroll = sessionStorage.getItem(`scroll-${activeLoc.key}`);
      } catch {
        savedScroll = null;
      }
      if (savedScroll) {
        const targetY = parseInt(savedScroll, 10);
        if (Number.isFinite(targetY)) {
          const attemptScroll = () => {
            window.scrollTo({ top: targetY, behavior: "instant" });
          };

          attemptScroll();
          // Retry slightly later to accommodate Suspense/images loading
          rafId = requestAnimationFrame(() => {
            attemptScroll();
            timerId = window.setTimeout(attemptScroll, 100);
          });
        }
      }
    } else if (locStr !== prevActiveLocStr.current) {
      // New page, scroll to top
      window.scrollTo({ top: 0, behavior: "instant" });
      rafId = requestAnimationFrame(() => {
        window.scrollTo({ top: 0, behavior: "instant" });
      });
    }

    prevActiveLocStr.current = locStr;

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [location.key, navType, location]);

  useEffect(() => {
    let activeLoc = location;
    while (activeLoc.state?.backgroundLocation) {
      activeLoc = activeLoc.state.backgroundLocation;
    }
    const key = activeLoc.key;
    let isThrottled = false;
    let pendingTrailing = false;
    let lastScrollY = typeof window !== "undefined" ? window.scrollY : 0;
    let throttleTimer: number | null = null;

    const persistScroll = (y: number) => {
      try {
        sessionStorage.setItem(`scroll-${key}`, String(Math.round(y)));
      } catch {
        // Ignore storage quota or private-mode access errors
      }
    };

    const handleScroll = () => {
      lastScrollY = window.scrollY;
      if (!isThrottled) {
        persistScroll(lastScrollY);
        isThrottled = true;
        pendingTrailing = false;
        throttleTimer = window.setTimeout(() => {
          isThrottled = false;
          throttleTimer = null;
          if (pendingTrailing) {
            pendingTrailing = false;
            persistScroll(lastScrollY);
          }
        }, 200);
      } else {
        pendingTrailing = true;
      }
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
      if (throttleTimer !== null) {
        window.clearTimeout(throttleTimer);
        throttleTimer = null;
      }
      if (pendingTrailing) {
        persistScroll(lastScrollY);
      }
    };
  }, [location]);

  return null;
}
