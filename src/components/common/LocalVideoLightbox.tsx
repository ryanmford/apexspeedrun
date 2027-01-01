import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useModalBehavior } from "../../hooks/useModalBehavior";
import { cn } from "../../lib/asr-utils";
import { Z_LAYERS } from "../../lib/z-layers";
import { VideoPinchZoomStage } from "./VideoPinchZoomStage";

export interface LocalVideoLightboxProps {
  isOpen: boolean;
  src: string | null;
  title?: string;
  onClose: () => void;
}

export const LocalVideoLightbox: React.FC<LocalVideoLightboxProps> = ({
  isOpen,
  src,
  title = "Raw Video Preview",
  onClose,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const active = Boolean(isOpen && src);

  useModalBehavior(active, onClose, panelRef, {
    enableBackClose: true,
    historySlotKind: "lightbox",
    topChrome: "dark",
  });

  useEffect(() => {
    const vid = videoRef.current;
    if (!active && vid) {
      try {
        vid.pause();
        vid.removeAttribute("src");
        vid.load();
      } catch {
        // Ignore teardown errors
      }
    }
    return () => {
      if (vid) {
        try {
          vid.pause();
          vid.removeAttribute("src");
          vid.load();
        } catch {
          // Ignore teardown errors
        }
      }
    };
  }, [active]);

  if (!active || !src || typeof document === "undefined") return null;

  return createPortal(
    <div
      data-asr-no-page-zoom="true"
      className={cn(
        "fixed inset-0 flex items-center justify-center px-3 pt-[max(0.75rem,calc(var(--safe-top)+0.5rem))] pb-[max(0.75rem,calc(var(--safe-bottom)+0.5rem))] sm:p-4 bg-black/85 [color-scheme:dark]",
        Z_LAYERS.CONFIRM_OVERLAY,
      )}
      role="dialog"
      aria-modal="true"
      aria-label="Preview uploaded video"
      onClick={onClose}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="relative w-full max-w-lg max-h-full flex flex-col rounded-2xl overflow-hidden bg-zinc-950 border border-white/15 shadow-2xl outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 px-3.5 py-1.5 border-b border-white/10 touch-none">
          <span className="font-mono text-xs font-black uppercase tracking-wider text-zinc-200 truncate">
            {title}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close video preview"
            className="min-w-[44px] min-h-[44px] -mr-1.5 rounded-xl flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
          >
            <X size={16} strokeWidth={2.5} />
          </button>
        </div>
        <VideoPinchZoomStage
          resetKey={src}
          className="w-full max-h-[70dvh] bg-black flex items-center justify-center"
        >
          <video
            ref={videoRef}
            src={src}
            controls
            autoPlay
            playsInline
            preload="metadata"
            className="w-full max-h-[70dvh] bg-black object-contain"
          />
        </VideoPinchZoomStage>
      </div>
    </div>,
    document.body,
  );
};
