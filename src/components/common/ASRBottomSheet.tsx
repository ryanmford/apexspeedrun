import React, {
  useRef,
  useEffect,
  useState,
  useLayoutEffect,
  useMemo,
  useCallback,
} from "react";
import { prefersReducedMotion } from "../../lib/asr-utils";

function getViewportSize() {
  if (typeof window === "undefined") return { width: 0, height: 0 };
  const vv = window.visualViewport;
  return {
    width: Math.round(vv?.width ?? window.innerWidth),
    height: Math.round(vv?.height ?? window.innerHeight),
  };
}

function useWindowSize() {
  const [size, setSize] = useState(getViewportSize);
  useLayoutEffect(() => {
    const handleResize = () => {
      const next = getViewportSize();
      setSize((prev) =>
        prev.width === next.width && prev.height === next.height ? prev : next,
      );
    };
    window.addEventListener("resize", handleResize, { passive: true });
    const vv = window.visualViewport;
    vv?.addEventListener("resize", handleResize);
    return () => {
      window.removeEventListener("resize", handleResize);
      vv?.removeEventListener("resize", handleResize);
    };
  }, []);
  return size;
}

interface BottomSheetProps {
  children: React.ReactNode;
  snapPoints: number[]; // e.g., [0, 0.2, 0.5, 0.85] of window height
  initialSnap?: number;
  activeSnap?: number | null;
  onSnapChange?: (snap: number) => void;
  resetSignal?: number;
}

const OFFSCREEN_BUFFER_PX = 48;
const DRAG_ACTIVATION_PX = 6;
const ELASTIC_FACTOR = 0.05;
const SNAP_TRANSITION = "transform 280ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease, border-radius 220ms ease";
const BACKDROP_TRANSITION = "opacity 220ms ease";

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function mapRange(
  value: number,
  inMin: number,
  inMax: number,
  outMin: number,
  outMax: number,
): number {
  if (inMax === inMin) return outMin;
  const t = clamp((value - inMin) / (inMax - inMin), 0, 1);
  return outMin + t * (outMax - outMin);
}

export const ASRBottomSheet: React.FC<BottomSheetProps> = ({
  children,
  snapPoints,
  initialSnap = snapPoints[0],
  activeSnap,
  onSnapChange,
  resetSignal = 0,
}) => {
  const sheetRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const currentYRef = useRef<number>(0);
  const dragStartSnapIndexRef = useRef<number>(0);
  const skipEffectSnapRef = useRef<number | null>(null);
  const prevResetSignalRef = useRef<number>(resetSignal);
  const prevHeightRef = useRef<number>(0);
  const initializedRef = useRef<boolean>(false);

  const dragStateRef = useRef<{
    pointerId: number | null;
    startClientY: number;
    startSheetY: number;
    lastClientY: number;
    lastTime: number;
    velocityY: number;
    active: boolean;
  }>({
    pointerId: null,
    startClientY: 0,
    startSheetY: 0,
    lastClientY: 0,
    lastTime: 0,
    velocityY: 0,
    active: false,
  });

  const { height } = useWindowSize();
  const H = height || (typeof window !== "undefined" ? window.innerHeight : 800);

  const sortedSnaps = useMemo(
    () => [...snapPoints].sort((a, b) => a - b),
    [snapPoints],
  );
  const minSnap = sortedSnaps[0] ?? 0;
  const maxSnap = sortedSnaps[sortedSnaps.length - 1] ?? 0.85;

  const getLogicalY = useCallback((p: number) => H * (1 - p), [H]);
  const getVisualY = useCallback(
    (p: number) => (p <= 0 ? H + OFFSCREEN_BUFFER_PX : H * (1 - p)),
    [H],
  );

  const applyVisualY = useCallback(
    (nextY: number, animateTransition: boolean) => {
      currentYRef.current = nextY;
      const sheetEl = sheetRef.current;
      const backdropEl = backdropRef.current;
      const useAnim = animateTransition && !prefersReducedMotion();

      const highestY = getVisualY(maxSnap);
      const sheetOpacity = mapRange(nextY, H - 8, H + 32, 1, 0);
      const radius = mapRange(
        nextY,
        highestY,
        highestY + 40,
        maxSnap >= 0.95 ? 0 : 24,
        24,
      );
      const bgOpacity = mapRange(nextY, H * 0.12, H * 0.78, 0.4, 0);

      if (sheetEl) {
        sheetEl.style.transition = useAnim ? SNAP_TRANSITION : "none";
        sheetEl.style.transform = `translate3d(0, ${nextY}px, 0)`;
        sheetEl.style.opacity = String(sheetOpacity);
        sheetEl.style.borderTopLeftRadius = `${radius}px`;
        sheetEl.style.borderTopRightRadius = `${radius}px`;
      }

      if (backdropEl) {
        backdropEl.style.transition = useAnim ? BACKDROP_TRANSITION : "none";
        backdropEl.style.opacity = String(bgOpacity);
        backdropEl.style.display = bgOpacity <= 0.005 ? "none" : "block";
      }
    },
    [H, getVisualY, maxSnap],
  );

  const isHidden =
    minSnap <= 0 &&
    activeSnap !== undefined &&
    activeSnap !== null &&
    activeSnap <= 0;

  // Initial position without animating on mount
  useLayoutEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    const startSnap =
      activeSnap !== undefined && activeSnap !== null ? activeSnap : initialSnap;
    applyVisualY(getVisualY(startSnap), false);
    prevHeightRef.current = H;
  }, [activeSnap, initialSnap, getVisualY, applyVisualY, H]);

  // Sync external activeSnap control, viewport resizes, and resetSignal triggers
  useEffect(() => {
    const isResetTriggered = resetSignal !== prevResetSignalRef.current;
    const isHeightChanged =
      prevHeightRef.current !== 0 && prevHeightRef.current !== H;
    prevResetSignalRef.current = resetSignal;
    prevHeightRef.current = H;

    if (activeSnap !== undefined && activeSnap !== null && H > 0) {
      if (
        !isResetTriggered &&
        !isHeightChanged &&
        skipEffectSnapRef.current === activeSnap
      ) {
        skipEffectSnapRef.current = null;
        return;
      }
      skipEffectSnapRef.current = null;
      applyVisualY(getVisualY(activeSnap), !isHeightChanged);
    }
  }, [activeSnap, H, resetSignal, getVisualY, applyVisualY]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (isHidden) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;

      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select")) return;

      // When half or fully expanded, let scrollable list content scroll natively while keeping handle & header draggable
      if (
        activeSnap !== undefined &&
        activeSnap !== null &&
        activeSnap >= 0.45 &&
        target?.closest("[data-sheet-scrollable='true']")
      ) {
        return;
      }

      const currentY = currentYRef.current;
      let startIdx = 0;
      let minDist = Infinity;
      for (let i = 0; i < sortedSnaps.length; i++) {
        const dist = Math.abs(currentY - getLogicalY(sortedSnaps[i]));
        if (dist < minDist) {
          minDist = dist;
          startIdx = i;
        }
      }
      dragStartSnapIndexRef.current = startIdx;

      dragStateRef.current = {
        pointerId: e.pointerId,
        startClientY: e.clientY,
        startSheetY: currentY,
        lastClientY: e.clientY,
        lastTime: performance.now(),
        velocityY: 0,
        active: false,
      };
    },
    [isHidden, activeSnap, sortedSnaps, getLogicalY],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const state = dragStateRef.current;
      if (state.pointerId !== e.pointerId) return;

      const totalDeltaY = e.clientY - state.startClientY;
      if (!state.active) {
        if (Math.abs(totalDeltaY) < DRAG_ACTIVATION_PX) return;
        state.active = true;
        try {
          sheetRef.current?.setPointerCapture(e.pointerId);
        } catch {
          // Ignore pointer capture errors on synthetic events
        }
      }

      const now = performance.now();
      const dt = Math.max(now - state.lastTime, 1);
      const instantVelocity = ((e.clientY - state.lastClientY) / dt) * 1000;
      state.velocityY = state.velocityY * 0.4 + instantVelocity * 0.6;
      state.lastClientY = e.clientY;
      state.lastTime = now;

      const minVisualY = getVisualY(maxSnap);
      const maxVisualY = getVisualY(minSnap);
      let nextY = state.startSheetY + totalDeltaY;
      if (nextY < minVisualY) {
        nextY = minVisualY + (nextY - minVisualY) * ELASTIC_FACTOR;
      } else if (nextY > maxVisualY) {
        nextY = maxVisualY + (nextY - maxVisualY) * ELASTIC_FACTOR;
      }

      applyVisualY(nextY, false);
    },
    [getVisualY, maxSnap, minSnap, applyVisualY],
  );

  const finishDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const state = dragStateRef.current;
      if (state.pointerId !== e.pointerId) return;

      const wasActive = state.active;
      const velocity = state.velocityY;
      const offsetY = e.clientY - state.startClientY;

      state.pointerId = null;
      state.active = false;

      if (wasActive) {
        try {
          if (sheetRef.current?.hasPointerCapture(e.pointerId)) {
            sheetRef.current.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignore release errors
        }
      } else {
        return;
      }

      const currentY = currentYRef.current;
      const predictedY = currentY + velocity * 0.22;

      let closestIndex = 0;
      let minDistance = Math.abs(predictedY - getLogicalY(sortedSnaps[0]));
      for (let i = 1; i < sortedSnaps.length; i++) {
        const distance = Math.abs(predictedY - getLogicalY(sortedSnaps[i]));
        if (distance < minDistance) {
          minDistance = distance;
          closestIndex = i;
        }
      }

      // Crisp short flick support (Google Maps style): step one snap in flick direction
      const startIdx = dragStartSnapIndexRef.current;
      if (closestIndex === startIdx) {
        if (velocity > 280 && offsetY > 15) {
          closestIndex = Math.max(0, startIdx - 1);
        } else if (velocity < -280 && offsetY < -15) {
          closestIndex = Math.min(sortedSnaps.length - 1, startIdx + 1);
        }
      }

      const targetSnap = sortedSnaps[closestIndex];
      const targetY = getVisualY(targetSnap);
      applyVisualY(targetY, true);

      if (onSnapChange) {
        if (targetSnap !== activeSnap) {
          skipEffectSnapRef.current = targetSnap;
        }
        onSnapChange(targetSnap);
      }
    },
    [sortedSnaps, getLogicalY, getVisualY, applyVisualY, onSnapChange, activeSnap],
  );

  return (
    <>
      <div
        ref={backdropRef}
        className="fixed inset-0 z-40 pointer-events-none"
        style={{
          opacity: 0,
          display: "none",
          backgroundColor: "rgba(0,0,0,0.34)",
        }}
      />

      <div
        ref={sheetRef}
        aria-hidden={isHidden}
        inert={isHidden || undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        className={`fixed left-0 right-0 bottom-0 z-50 bg-white/98 dark:bg-[#030303]/98 text-zinc-900 dark:text-zinc-100 border-t border-black/10 dark:border-white/10 shadow-[0_-8px_30px_rgba(0,0,0,0.16)] flex flex-col overflow-hidden will-change-transform ${
          isHidden ? "pointer-events-none" : "pointer-events-auto"
        }`}
        style={{
          height: H,
          touchAction: "none",
        }}
      >
        <button
          type="button"
          data-asr-no-page-zoom="true"
          aria-label={
            (activeSnap ?? initialSnap) >= maxSnap - 0.05
              ? "Collapse course list"
              : "Expand course list"
          }
          onClick={() => {
            if (dragStateRef.current.active) return;
            const nonZeroMin = sortedSnaps.find((s) => s > 0) ?? minSnap;
            const current = activeSnap ?? initialSnap;
            const targetSnap = current >= maxSnap - 0.05 ? nonZeroMin : maxSnap;
            applyVisualY(getVisualY(targetSnap), true);
            if (onSnapChange) {
              if (targetSnap !== activeSnap) {
                skipEffectSnapRef.current = targetSnap;
              }
              onSnapChange(targetSnap);
            }
          }}
          onKeyDown={(e) => {
            if (
              e.key !== "ArrowUp" &&
              e.key !== "ArrowDown" &&
              e.key !== "Home" &&
              e.key !== "End"
            ) {
              return;
            }
            e.preventDefault();
            const current = activeSnap ?? initialSnap;
            let closestIdx = 0;
            let bestDiff = Infinity;
            sortedSnaps.forEach((s, idx) => {
              const diff = Math.abs(s - current);
              if (diff < bestDiff) {
                bestDiff = diff;
                closestIdx = idx;
              }
            });
            let nextIdx = closestIdx;
            if (e.key === "ArrowUp") {
              nextIdx = Math.min(sortedSnaps.length - 1, closestIdx + 1);
            } else if (e.key === "ArrowDown") {
              nextIdx = Math.max(0, closestIdx - 1);
            } else if (e.key === "Home") {
              nextIdx = sortedSnaps.length - 1;
            } else if (e.key === "End") {
              nextIdx = 0;
            }
            const targetSnap = sortedSnaps[nextIdx] ?? current;
            applyVisualY(getVisualY(targetSnap), true);
            if (onSnapChange) {
              if (targetSnap !== activeSnap) {
                skipEffectSnapRef.current = targetSnap;
              }
              onSnapChange(targetSnap);
            }
          }}
          className="w-full flex justify-center py-3 shrink-0 touch-none cursor-grab active:cursor-grabbing outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500"
        >
          <div className="w-10 h-1 rounded-full bg-black/20 dark:bg-white/25" />
        </button>

        <div className="flex-1 w-full overflow-hidden flex flex-col pb-[env(safe-area-inset-bottom)]">
          {children}
        </div>
      </div>
    </>
  );
};
