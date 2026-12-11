import React, { useState, useLayoutEffect, useRef } from "react";
import { cn } from "../../lib/asr-utils";

interface FittingHeaderProps {
  children: React.ReactNode;
  className?: string;
  textClassName?: string;
  theme?: "light" | "dark";
  align?: "left" | "center" | "right";
  baseSize?: string;
}

export const FittingHeader = React.memo(
  ({
    children,
    className,
    textClassName,
    align = "center",
    baseSize = "2rem",
  }: FittingHeaderProps) => {
    const containerRef = useRef<HTMLHeadingElement>(null);
    const textRef = useRef<HTMLDivElement>(null);
    const [scale, setScale] = useState(1);
    const [scaledHeight, setScaledHeight] = useState<number | null>(null);
    const [hasMeasured, setHasMeasured] = useState(false);

    useLayoutEffect(() => {
      const handleResize = () => {
        if (containerRef.current && textRef.current) {
          const containerWidth = containerRef.current.clientWidth;
          const textWidth = textRef.current.scrollWidth;
          const rawHeight = textRef.current.offsetHeight;

          if (textWidth > 0 && containerWidth > 0) {
            const ratio = (containerWidth * 0.96) / textWidth;
            const nextScale = Math.min(1.0, ratio);
            setScale((prev) =>
              Math.abs(prev - nextScale) < 0.001 ? prev : nextScale,
            );
            if (rawHeight > 0) {
              const nextHeight =
                nextScale < 0.995 ? Math.ceil(rawHeight * nextScale) : null;
              setScaledHeight((prev) =>
                prev === nextHeight ? prev : nextHeight,
              );
            }
          }
        }
      };

      handleResize();
      const rafId = requestAnimationFrame(() => setHasMeasured(true));
      const observer = new ResizeObserver(handleResize);
      if (containerRef.current) observer.observe(containerRef.current);
      if (textRef.current) observer.observe(textRef.current);
      return () => {
        cancelAnimationFrame(rafId);
        observer.disconnect();
      };
    }, []);

    const alignmentClasses = {
      left: "justify-start",
      center: "justify-center",
      right: "justify-end",
    };

    const transformOriginMap = {
      left: "left center",
      center: "center center",
      right: "right center",
    };

    return (
      <h1
        ref={containerRef}
        style={scaledHeight ? { height: `${scaledHeight}px` } : undefined}
        className={cn(
          "w-full flex items-center relative overflow-x-clip overflow-y-visible",
          alignmentClasses[align],
          className,
          "theme-text-base",
        )}
      >
        <div
          ref={textRef}
          style={{
            transform: `scale(${scale}) translateZ(0)`,
            fontSize: baseSize,
            lineHeight: "1.2",
            transition: hasMeasured
              ? "transform 0.2s cubic-bezier(0.2, 0, 0, 1)"
              : "none",
            transformOrigin: transformOriginMap[align],
            width: "max-content",
            padding: "0.1em 0",
            backfaceVisibility: "hidden",
            WebkitFontSmoothing: "antialiased",
          }}
          className={cn(
            "whitespace-nowrap flex items-center gap-3 font-black uppercase tracking-tight [word-spacing:0.08em]",
            textClassName,
          )}
        >
          {children}
        </div>
      </h1>
    );
  },
);
