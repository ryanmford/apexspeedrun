import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { scrollInstantTo } from '../../lib/z-layers';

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
  const activeLocHash = rootLoc.hash;

  useLayoutEffect(() => {
    // Query-only or modal-overlay POP/REPLACE transitions on the exact same root pathname
    // must never yank or reset the underlying page scroll position.
    if (prevActiveLocStr.current === activeLocPathname) {
      return;
    }

    let rafId: number | null = null;
    let timerId: number | null = null;
    let hashObserver: MutationObserver | null = null;
    let hashStopTimer: number | null = null;
    let cancelledByUser = false;

    const cancelPendingScroll = () => {
      cancelledByUser = true;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
      if (hashObserver) {
        hashObserver.disconnect();
        hashObserver = null;
      }
      if (hashStopTimer !== null) {
        window.clearTimeout(hashStopTimer);
        hashStopTimer = null;
      }
    };

    const userCancelEvents: (keyof WindowEventMap)[] = [
      "wheel",
      "touchstart",
      "keydown",
    ];
    userCancelEvents.forEach((evt) =>
      window.addEventListener(evt, cancelPendingScroll, {
        once: true,
        passive: true,
      }),
    );

    const resolveHashTarget = (): HTMLElement | null => {
      if (!activeLocHash || activeLocHash.length < 2) return null;
      const rawId = activeLocHash.slice(1);
      let decodedId = rawId;
      try {
        decodedId = decodeURIComponent(rawId);
      } catch {
        // Use raw hash id if malformed encoding
      }
      return (
        document.getElementById(decodedId) ||
        document.getElementById(rawId) ||
        null
      );
    };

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
            if (cancelledByUser) return;
            scrollInstantTo(window, targetY);
          };

          attemptScroll();
          // Retry slightly later to accommodate Suspense/images loading
          rafId = requestAnimationFrame(() => {
            attemptScroll();
            if (!cancelledByUser) {
              timerId = window.setTimeout(attemptScroll, 100);
            }
          });
        }
      }
    } else if (activeLocHash && activeLocHash.length > 1) {
      // Lazy-route #hash anchor scroll recovery (up to 3s while Suspense chunks mount)
      const tryScrollToHash = (): boolean => {
        if (cancelledByUser) return true;
        const target = resolveHashTarget();
        if (!target) return false;
        target.scrollIntoView({ behavior: "auto", block: "start" });
        return true;
      };

      if (!tryScrollToHash() && typeof MutationObserver !== "undefined") {
        const rootEl = document.getElementById("root") || document.body;
        if (rootEl) {
          hashObserver = new MutationObserver(() => {
            if (tryScrollToHash() && hashObserver) {
              hashObserver.disconnect();
              hashObserver = null;
              if (hashStopTimer !== null) {
                window.clearTimeout(hashStopTimer);
                hashStopTimer = null;
              }
            }
          });
          hashObserver.observe(rootEl, { childList: true, subtree: true });
          hashStopTimer = window.setTimeout(() => {
            if (hashObserver) {
              hashObserver.disconnect();
              hashObserver = null;
            }
            hashStopTimer = null;
          }, 3000);
        }
      }
    } else if (prevActiveLocStr.current !== null) {
      // New page pathname, scroll to top
      scrollInstantTo(window, 0);
      rafId = requestAnimationFrame(() => {
        if (!cancelledByUser) scrollInstantTo(window, 0);
      });
    }

    prevActiveLocStr.current = activeLocPathname;

    return () => {
      cancelPendingScroll();
      userCancelEvents.forEach((evt) =>
        window.removeEventListener(evt, cancelPendingScroll),
      );
    };
  }, [activeLocKey, activeLocPathname, activeLocHash, navType]);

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
