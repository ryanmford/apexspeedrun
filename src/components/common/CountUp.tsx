import React, { useState, useEffect, useRef } from "react";
import { cn, prefersReducedMotion } from "../../lib/asr-utils";

interface CountUpProps {
  end: number;
  duration?: number;
  decimals?: number;
}

const formatCount = (value: number, decimals: number): string => {
  if (decimals > 0) {
    return value.toLocaleString(undefined, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }
  return Math.round(value).toLocaleString();
};

export const CountUp = React.memo(
  ({ end, duration = 550, decimals = 0 }: CountUpProps) => {
    const nodeRef = useRef<HTMLSpanElement>(null);
    const prevEndRef = useRef<number | null>(null);
    const [hasTriggered, setHasTriggered] = useState(false);

    useEffect(() => {
      const node = nodeRef.current;
      if (!node || typeof IntersectionObserver === "undefined") {
        setHasTriggered(true);
        return;
      }
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries[0]?.isIntersecting) {
            setHasTriggered(true);
            observer.disconnect();
          }
        },
        { threshold: 0.1 },
      );

      observer.observe(node);

      return () => {
        observer.disconnect();
      };
    }, []);

    useEffect(() => {
      if (!hasTriggered) return;

      const startValue = prevEndRef.current === null ? 0 : prevEndRef.current;
      prevEndRef.current = end;

      if (prefersReducedMotion() || duration <= 0 || startValue === end) {
        if (nodeRef.current) {
          nodeRef.current.textContent = formatCount(end, decimals);
        }
        return;
      }

      let startTimestamp: number | null = null;
      let animationFrame = 0;

      const step = (timestamp: number) => {
        if (startTimestamp === null) startTimestamp = timestamp;
        const p = Math.min((timestamp - startTimestamp) / duration, 1);
        const progress = p * (2 - p);
        const currentCount = startValue + (end - startValue) * progress;

        if (nodeRef.current) {
          nodeRef.current.textContent = formatCount(currentCount, decimals);
        }

        if (p < 1) {
          animationFrame = window.requestAnimationFrame(step);
        } else if (nodeRef.current) {
          nodeRef.current.textContent = formatCount(end, decimals);
        }
      };

      animationFrame = window.requestAnimationFrame(step);
      return () => window.cancelAnimationFrame(animationFrame);
    }, [end, duration, decimals, hasTriggered]);

    return (
      <span
        ref={nodeRef}
        className={cn(
          "font-black tabular-nums tracking-tighter transition-all",
          "text-current",
        )}
      >
        {formatCount(end, decimals)}
      </span>
    );
  },
);

