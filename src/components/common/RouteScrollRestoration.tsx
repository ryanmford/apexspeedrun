import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

export function RouteScrollRestoration() {
  const location = useLocation();
  const navType = useNavigationType();
  const prevActiveLocStr = useRef<string | null>(null);

  let rootLoc = location;
  while (rootLoc.state?.backgroundLocation) {
    rootLoc = rootLoc.state.backgroundLocation;
  }
  const activeLocPathname = rootLoc.pathname;
  const activeLocKey = rootLoc.key;

  useLayoutEffect(() => {
    // Query-only or modal-overlay POP/REPLACE transitions on the exact same root pathname
    // must never yank or reset the underlying page scroll position.
    if (prevActiveLocStr.current === activeLocPathname) {
      return;
    }

    let rafId: number | null = null;
    let timerId: number | null = null;

    if (navType === "POP") {
      let savedScroll: string | null;
      try {
        savedScroll =
          sessionStorage.getItem(`scroll-${activeLocKey}`) ??
          sessionStorage.getItem(`scroll-path-${activeLocPathname}`);
      } catch {
        savedScroll = null;
      }
      if (savedScroll !== null) {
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
    } else if (prevActiveLocStr.current !== null) {
      // New page pathname, scroll to top
      window.scrollTo({ top: 0, behavior: "instant" });
      rafId = requestAnimationFrame(() => {
        window.scrollTo({ top: 0, behavior: "instant" });
      });
    }

    prevActiveLocStr.current = activeLocPathname;

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [activeLocKey, activeLocPathname, navType]);

  useEffect(() => {
    let isThrottled = false;
    let pendingTrailing = false;
    let lastScrollY = typeof window !== "undefined" ? window.scrollY : 0;
    let throttleTimer: number | null = null;

    const persistScroll = (y: number) => {
      const val = String(Math.round(y));
      try {
        sessionStorage.setItem(`scroll-${activeLocKey}`, val);
        sessionStorage.setItem(`scroll-path-${activeLocPathname}`, val);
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
  }, [activeLocKey, activeLocPathname]);

  return null;
}
