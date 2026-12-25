import React from "react";
import { cn } from "../../lib/asr-utils";

interface OverlayBackdropProps {
  backdropRef?: React.RefObject<HTMLDivElement | null>;
  onClick?: () => void;
  tone?: "default" | "medium" | "heavy";
  className?: string;
}

/**
 * Single shared modal/drawer backdrop primitive ensuring consistent dim tones,
 * desktop-only backdrop-blur (zero mobile compositing lag), touch-none lock,
 * and entrance transition across ASRBaseModal, ASRModalShell, ASRVideoModal,
 * and ASRGlobalSearch.
 */
export const OverlayBackdrop: React.FC<OverlayBackdropProps> = ({
  backdropRef,
  onClick,
  tone = "default",
  className,
}) => {
  const toneClass =
    tone === "heavy"
      ? "bg-black/88"
      : tone === "medium"
        ? "bg-black/45 dark:bg-black/65"
        : "bg-black/40 dark:bg-black/60";

  return (
    <div
      ref={backdropRef}
      className={cn(
        "absolute inset-0 sm:backdrop-blur-sm touch-none asr-backdrop-in",
        toneClass,
        className,
      )}
      onClick={onClick}
      aria-hidden="true"
    />
  );
};
