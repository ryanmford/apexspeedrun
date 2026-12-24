import { useCallback, useEffect, useRef } from "react";
import type { PointerEvent as ReactPointerEvent, RefObject } from "react";

interface UseSwipeSheetOptions {
  panelRef: RefObject<HTMLElement | null>;
  scrollRef?: RefObject<HTMLElement | null>;
  backdropRef?: RefObject<HTMLElement | null>;
  enabled: boolean;
  /** When true, downward swipes snap back into place instead of sliding off-screen, while still firing `onDismiss` so discard guards can prompt. */
  preventDismiss?: boolean;
  /** Restrict swipe initiation strictly to elements inside `[data-swipe-handle]`. */
  handleOnly?: boolean;
  /** Disable gesture at or above this viewport width (px). Default: 640 (Tailwind `sm:` centered modal breakpoint). */
  maxWidthPx?: number;
  /** Minimum downward distance (px) to dismiss without velocity. Default: 100. */
  dismissDistancePx?: number;
  /** Flick velocity threshold (px/ms) when dragged >= 40px. Default: 0.55. */
  dismissVelocityPxPerMs?: number;
  onDismiss: () => void;
}

export interface SwipeHandlers {
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => void;
}

const SLOP_PX = 6;
const INTERACTIVE_SELECTOR =
  "a, button, input, select, textarea, summary, video, iframe, audio, [role='button'], [role='link'], [contenteditable='true']";
const NO_SWIPE_SELECTOR =
  "pre, code, canvas, .mapboxgl-map, .mapboxgl-canvas, .mapboxgl-marker, .asr-mapbox-map, [data-no-swipe]";

function isBlockedByNestedScroller(
  target: HTMLElement | null,
  boundary: HTMLElement | null,
  primaryScroller: HTMLElement | null,
): boolean {
  if (!target || typeof window === "undefined") return false;
  if (target.closest(NO_SWIPE_SELECTOR)) return true;
  let el: HTMLElement | null = target;
  while (el && el !== boundary && el !== document.body) {
    if (el !== primaryScroller) {
      const style = window.getComputedStyle(el);
      const overflowX = style.overflowX;
      if (
        (overflowX === "auto" || overflowX === "scroll") &&
        el.scrollWidth > el.clientWidth + 2
      ) {
        return true;
      }
      const overflowY = style.overflowY;
      if (
        (overflowY === "auto" || overflowY === "scroll") &&
        el.scrollHeight > el.clientHeight + 2 &&
        el.scrollTop > 2
      ) {
        return true;
      }
    }
    el = el.parentElement;
  }
  return false;
}

const prefersReducedMotion = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Unified Pointer-Events swipe-to-dismiss gesture hook for mobile modals, sheets, and pickers.
 * Writes directly to DOM `transform`/`opacity` during drags (zero React re-renders per frame),
 * respects nested scroll containers (`scrollTop <= 2`) & Mapbox/canvas surfaces, and safely
 * snaps back into place whenever dismissal is guarded (`preventDismiss`).
 */
export function useSwipeSheet({
  panelRef,
  scrollRef,
  backdropRef,
  enabled,
  preventDismiss = false,
  handleOnly = false,
  maxWidthPx = 640,
  dismissDistancePx = 100,
  dismissVelocityPxPerMs = 0.55,
  onDismiss,
}: UseSwipeSheetOptions): SwipeHandlers {
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startTime: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
    engaged: boolean;
    cancelled: boolean;
    startedOnHandle: boolean;
  } | null>(null);
  const dismissTimerRef = useRef<number | null>(null);
  const snapTimerRef = useRef<number | null>(null);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const preventDismissRef = useRef(preventDismiss);
  preventDismissRef.current = preventDismiss;
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  const clearSnapTimer = useCallback(() => {
    if (snapTimerRef.current !== null) {
      window.clearTimeout(snapTimerRef.current);
      snapTimerRef.current = null;
    }
  }, []);

  const clearInlineStyles = useCallback(() => {
    const panel = panelRef.current;
    if (panel) {
      panel.style.transition = "";
      panel.style.transform = "";
      panel.style.willChange = "";
    }
    const backdrop = backdropRef?.current;
    if (backdrop) {
      backdrop.style.transition = "";
      backdrop.style.opacity = "";
    }
  }, [backdropRef, panelRef]);

  const snapBackToRest = useCallback(() => {
    const panel = panelRef.current;
    const backdrop = backdropRef?.current;
    const reduced = prefersReducedMotion();
    if (panel) {
      panel.style.transition = reduced
        ? "none"
        : "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
      panel.style.transform = "translate3d(0, 0, 0)";
      if (!reduced) {
        clearSnapTimer();
        snapTimerRef.current = window.setTimeout(() => {
          snapTimerRef.current = null;
          if (!dragRef.current && panelRef.current === panel) {
            panel.style.transition = "";
            panel.style.transform = "";
            panel.style.willChange = "";
          }
        }, 230);
      } else {
        panel.style.transition = "";
        panel.style.transform = "";
        panel.style.willChange = "";
      }
    }
    if (backdrop) {
      backdrop.style.transition = reduced ? "none" : "opacity 200ms ease";
      backdrop.style.opacity = "";
    }
  }, [backdropRef, clearSnapTimer, panelRef]);

  useEffect(() => {
    if (!enabled) {
      dragRef.current = null;
      if (dismissTimerRef.current !== null) {
        window.clearTimeout(dismissTimerRef.current);
        dismissTimerRef.current = null;
      }
      clearSnapTimer();
      clearInlineStyles();
    }
    if (!enabled || typeof window === "undefined") {
      return () => {
        if (dismissTimerRef.current !== null) {
          window.clearTimeout(dismissTimerRef.current);
          dismissTimerRef.current = null;
        }
        clearSnapTimer();
        dragRef.current = null;
        clearInlineStyles();
      };
    }
    const onResize = () => {
      if (
        window.innerWidth >= maxWidthPx &&
        (dragRef.current ||
          snapTimerRef.current !== null ||
          dismissTimerRef.current !== null)
      ) {
        dragRef.current = null;
        if (dismissTimerRef.current !== null) {
          window.clearTimeout(dismissTimerRef.current);
          dismissTimerRef.current = null;
        }
        clearSnapTimer();
        clearInlineStyles();
      }
    };
    window.addEventListener("resize", onResize, { passive: true });
    return () => {
      window.removeEventListener("resize", onResize);
      if (dismissTimerRef.current !== null) {
        window.clearTimeout(dismissTimerRef.current);
        dismissTimerRef.current = null;
      }
      clearSnapTimer();
      dragRef.current = null;
      clearInlineStyles();
    };
  }, [clearInlineStyles, clearSnapTimer, enabled, maxWidthPx]);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (!enabled || e.button > 0 || dismissTimerRef.current !== null) return;
      if (typeof window === "undefined" || window.innerWidth >= maxWidthPx) return;
      // Only track primary touch/pen pointers on mobile sheets (never hijack desktop mouse selection)
      if (e.pointerType === "mouse" || !e.isPrimary) return;

      const target = e.target as HTMLElement | null;
      // Never hijack presses on interactive controls, media elements, or Mapbox/canvas surfaces
      if (target?.closest(INTERACTIVE_SELECTOR)) return;
      if (target?.closest(NO_SWIPE_SELECTOR)) return;
      const startedOnHandle = Boolean(target?.closest("[data-swipe-handle]"));
      if (handleOnly && !startedOnHandle) return;

      // If starting inside the scrollable body, only allow pull-to-dismiss from scrollTop <= 2
      const scrollEl = scrollRef?.current;
      if (!startedOnHandle && scrollEl && scrollEl.scrollTop > 2) return;
      if (
        !startedOnHandle &&
        isBlockedByNestedScroller(target, panelRef.current, scrollEl ?? null)
      ) {
        return;
      }

      clearSnapTimer();
      const now = performance.now();
      dragRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startTime: now,
        lastY: e.clientY,
        lastTime: now,
        velocityY: 0,
        engaged: false,
        cancelled: false,
        startedOnHandle,
      };
    },
    [clearSnapTimer, enabled, handleOnly, maxWidthPx, panelRef, scrollRef],
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const state = dragRef.current;
      if (!state || state.pointerId !== e.pointerId || state.cancelled) return;

      const dx = e.clientX - state.startX;
      const dy = e.clientY - state.startY;

      if (!state.engaged) {
        if (Math.abs(dx) < SLOP_PX && Math.abs(dy) < SLOP_PX) return;
        // Cancel if user is scrolling up or swiping horizontally
        if (dy <= 0 || Math.abs(dx) > Math.abs(dy) * 1.15) {
          state.cancelled = true;
          return;
        }
        // Re-check scrollTop right before engaging in case native scroll moved
        const scrollEl = scrollRef?.current;
        if (!state.startedOnHandle && scrollEl && scrollEl.scrollTop > 2) {
          state.cancelled = true;
          return;
        }

        state.engaged = true;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if pointer capture is unsupported or already released
        }
        const panel = panelRef.current;
        if (panel) {
          panel.style.transition = "none";
          panel.style.willChange = "transform";
        }
        const backdrop = backdropRef?.current;
        if (backdrop) {
          backdrop.style.transition = "none";
        }
      }

      const now = performance.now();
      const dt = Math.max(1, now - state.lastTime);
      const instantVelocity = (e.clientY - state.lastY) / dt;
      state.velocityY = state.velocityY * 0.45 + instantVelocity * 0.55;
      state.lastY = e.clientY;
      state.lastTime = now;

      const rawOffset = Math.max(0, dy);
      // Apply rubber-band resistance when dismissal is guarded so the sheet clearly resists closing
      const offset = preventDismissRef.current
        ? Math.min(84, rawOffset * 0.38)
        : rawOffset;
      const panel = panelRef.current;
      if (panel) {
        panel.style.transform = `translate3d(0, ${offset.toFixed(1)}px, 0)`;
      }
      const backdrop = backdropRef?.current;
      if (backdrop) {
        const progress = Math.min(1, offset / 320);
        backdrop.style.opacity = String(Math.max(0.15, 1 - progress * 0.85));
      }
    },
    [backdropRef, panelRef, scrollRef],
  );

  const finishDrag = useCallback(
    (e: ReactPointerEvent<HTMLElement>, cancelled: boolean) => {
      const state = dragRef.current;
      if (!state || state.pointerId !== e.pointerId) return;
      dragRef.current = null;

      if (state.engaged) {
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignore release errors
        }
      }

      if (!state.engaged || state.cancelled) return;

      const dy = Math.max(0, e.clientY - state.startY);
      const shouldDismiss =
        !cancelled &&
        (dy >= dismissDistancePx ||
          (dy >= 40 && state.velocityY >= dismissVelocityPxPerMs));

      const panel = panelRef.current;
      const backdrop = backdropRef?.current;
      const reduced = prefersReducedMotion();

      if (shouldDismiss) {
        // Never slide the sheet off-screen when dismissal is guarded (active upload / unsaved draft):
        // snap back to rest while invoking `onDismiss` so the discard confirmation banner renders visibly.
        if (preventDismissRef.current) {
          snapBackToRest();
          onDismissRef.current();
          return;
        }
        if (!panel || reduced) {
          clearInlineStyles();
          onDismissRef.current();
          return;
        }
        const travel = Math.max(panel.getBoundingClientRect().height || 360, 260);
        panel.style.transition = "transform 180ms cubic-bezier(0.32, 0.72, 0, 1)";
        panel.style.transform = `translate3d(0, ${Math.round(travel)}px, 0)`;
        if (backdrop) {
          backdrop.style.transition = "opacity 160ms ease-out";
          backdrop.style.opacity = "0";
        }
        dismissTimerRef.current = window.setTimeout(() => {
          dismissTimerRef.current = null;
          onDismissRef.current();
          // Defensive recovery: if the caller vetoed `onDismiss()` without setting `preventDismiss`,
          // snap the sheet back on the next macrotask so an invisible overlay never traps `#root[inert]`.
          snapTimerRef.current = window.setTimeout(() => {
            snapTimerRef.current = null;
            if (enabledRef.current && panelRef.current) {
              snapBackToRest();
            }
          }, 32);
        }, 175);
        return;
      }

      snapBackToRest();
    },
    [
      backdropRef,
      clearInlineStyles,
      dismissDistancePx,
      dismissVelocityPxPerMs,
      panelRef,
      snapBackToRest,
    ],
  );

  const onPointerUp = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => finishDrag(e, false),
    [finishDrag],
  );

  const onPointerCancel = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => finishDrag(e, true),
    [finishDrag],
  );

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
  };
}
