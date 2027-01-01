import React, { useEffect, useRef, useId } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "../../lib/asr-utils";
import {
  useModalBehavior,
  type ModalHistorySlotKind,
} from "../../hooks/useModalBehavior";
import { useSwipeSheet } from "../../hooks/useSwipeSheet";
import { Z_LAYERS } from "../../lib/z-layers";
import { OverlayBackdrop } from "./OverlayBackdrop";

interface ASRModalShellProps {
  isOpen: boolean;
  isMinimized?: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  theme: "light" | "dark";
  maxWidthClass?: string;
  panelClassName?: string;
  zLayer?: string;
  headerLeft?: React.ReactNode;
  headerRight?: React.ReactNode;
  footer?: React.ReactNode;
  hideHeader?: boolean;
  hideCloseButton?: boolean;
  allowGlobalSearch?: boolean;
  preventDismiss?: boolean;
  onBlockedDismiss?: () => void;
  historySlotKind?: ModalHistorySlotKind;
  scrollResetKey?: string | number;
  children: React.ReactNode;
}

export const ASRModalShell = ({
  isOpen,
  isMinimized = false,
  onClose,
  title,
  subtitle,
  theme,
  maxWidthClass = "max-w-lg",
  panelClassName,
  zLayer = Z_LAYERS.MODAL_SHELL,
  headerLeft,
  headerRight,
  footer,
  hideHeader = false,
  hideCloseButton = false,
  allowGlobalSearch = false,
  preventDismiss = false,
  onBlockedDismiss,
  historySlotKind,
  scrollResetKey,
  children,
}: ASRModalShellProps) => {
  const overlayRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const isVisible = isOpen && !isMinimized;

  useModalBehavior(isVisible, onClose, containerRef, {
    allowGlobalSearch,
    enableBackClose: true,
    preventDismiss,
    onPreventedDismiss: onBlockedDismiss,
    historySlotKind,
  });

  useEffect(() => {
    if (!isVisible || typeof window === "undefined") return;
    const vv = window.visualViewport;
    const targetEl = containerRef.current;
    const initialOverlayEl = overlayRef.current;
    if (!vv || !targetEl) return;

    const clearOverlayVars = (overlay: HTMLElement | null) => {
      if (!overlay) return;
      overlay.style.removeProperty("--asr-vv-bottom");
      overlay.style.removeProperty("--asr-vv-top");
      overlay.removeAttribute("data-kb-open");
    };

    const syncViewport = () => {
      const el = containerRef.current;
      if (!el) return;
      const isDesktopDialog = window.innerWidth >= 640;
      const verticalMargin = isDesktopDialog ? 24 : 12;
      const available = Math.max(260, Math.floor(vv.height - verticalMargin));
      el.style.setProperty("--asr-modal-max-h", `${available}px`);

      const overlay = overlayRef.current;
      if (!overlay) return;
      if ((vv.scale ?? 1) > 1.05) {
        clearOverlayVars(overlay);
        return;
      }
      const layoutHeight = overlay.clientHeight || window.innerHeight;
      const occludedBottom = Math.max(
        0,
        Math.round(layoutHeight - (vv.height + vv.offsetTop)),
      );
      const offsetTop = Math.max(0, Math.round(vv.offsetTop));
      overlay.style.setProperty("--asr-vv-bottom", `${occludedBottom}px`);
      overlay.style.setProperty("--asr-vv-top", `${offsetTop}px`);
      if (occludedBottom > 48) {
        overlay.setAttribute("data-kb-open", "true");
      } else {
        overlay.removeAttribute("data-kb-open");
      }
    };

    syncViewport();
    vv.addEventListener("resize", syncViewport);
    vv.addEventListener("scroll", syncViewport);
    window.addEventListener("resize", syncViewport, { passive: true });
    return () => {
      vv.removeEventListener("resize", syncViewport);
      vv.removeEventListener("scroll", syncViewport);
      window.removeEventListener("resize", syncViewport);
      targetEl.style.removeProperty("--asr-modal-max-h");
      clearOverlayVars(initialOverlayEl);
    };
  }, [isVisible]);

  useEffect(() => {
    if (!isVisible || scrollResetKey === undefined) return;
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [isVisible, scrollResetKey]);

  const swipeHandlers = useSwipeSheet({
    panelRef: containerRef,
    scrollRef,
    backdropRef,
    enabled: isVisible,
    preventDismiss,
    maxWidthPx: 640,
    dismissDistancePx: 95,
    dismissVelocityPxPerMs: 0.45,
    onDismiss: preventDismiss ? (onBlockedDismiss ?? onClose) : onClose,
  });

  if (!isOpen) return null;

  const modalNode = (
    <div
      ref={overlayRef}
      className={cn(
        isMinimized
          ? "hidden"
          : "group/modal fixed inset-0 flex items-end sm:items-center justify-center px-0 pt-[max(0.75rem,calc(var(--safe-top)+0.5rem),var(--asr-vv-top,0px))] pb-[var(--asr-vv-bottom,0px)] sm:px-6 sm:pt-[max(1.5rem,calc(var(--safe-top)+0.5rem),var(--asr-vv-top,0px))] sm:pb-[max(1.5rem,var(--asr-vv-bottom,0px))] overflow-hidden pointer-events-auto",
        zLayer,
      )}
      role={isMinimized ? undefined : "dialog"}
      aria-modal={isMinimized ? undefined : "true"}
      aria-hidden={isMinimized ? "true" : undefined}
      aria-labelledby={!isMinimized && title && !headerLeft ? titleId : undefined}
      aria-label={!isMinimized && title && headerLeft ? title : undefined}
    >
      <OverlayBackdrop
        backdropRef={backdropRef}
        onClick={preventDismiss ? onBlockedDismiss : onClose}
        tone="medium"
      />
      <div
        ref={containerRef}
        tabIndex={-1}
        {...swipeHandlers}
        className={cn(
          "relative w-full rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col asr-max-h-sheet outline-none asr-dialog-in border-t sm:border",
          !footer && "pb-[env(safe-area-inset-bottom)] sm:pb-0",
          maxWidthClass,
          panelClassName,
          theme === "dark"
            ? "bg-zinc-950 text-zinc-100 border-white/[0.08]"
            : "bg-white text-zinc-900 border-black/[0.08]",
        )}
      >
        {/* Mobile grab bar */}
        <div
          data-swipe-handle="true"
          data-asr-no-page-zoom="true"
          className="sm:hidden flex justify-center pt-2 pb-0.5 shrink-0 touch-none"
        >
          <div
            className={cn(
              "w-10 h-1 rounded-full",
              theme === "dark" ? "bg-white/20" : "bg-black/15",
            )}
          />
        </div>

        {!hideHeader && (
          <div
            data-swipe-handle="true"
            data-asr-no-page-zoom="true"
            className={cn(
              "flex items-center justify-between gap-2 px-3.5 sm:px-5 py-2 sm:py-2.5 border-b shrink-0 max-sm:touch-none",
              theme === "dark" ? "border-white/[0.08]" : "border-black/[0.08]",
            )}
          >
            <div className="min-w-0 flex-1">
              {headerLeft ? (
                headerLeft
              ) : (
                <>
                  {title && (
                    <h2
                      id={titleId}
                      className="font-display text-base sm:text-lg font-black tracking-tight uppercase leading-tight"
                    >
                      {title}
                    </h2>
                  )}
                  {subtitle && (
                    <p
                      className={cn(
                        "text-xs mt-0.5 leading-snug",
                        theme === "dark" ? "text-zinc-400" : "text-zinc-500",
                      )}
                    >
                      {subtitle}
                    </p>
                  )}
                </>
              )}
            </div>
            {(headerRight || !hideCloseButton) && (
              <div className="flex items-center gap-1.5 shrink-0">
                {headerRight}
                {!hideCloseButton && (
                  <button
                    type="button"
                    onClick={preventDismiss ? onBlockedDismiss : onClose}
                    disabled={preventDismiss && !onBlockedDismiss}
                    aria-label="Close modal"
                    className={cn(
                      "min-w-[44px] min-h-[44px] -mr-1 flex items-center justify-center rounded-xl transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:opacity-40 disabled:cursor-not-allowed",
                      theme === "dark"
                        ? "text-zinc-400 hover:text-white hover:bg-white/10"
                        : "text-zinc-500 hover:text-zinc-900 hover:bg-black/5",
                    )}
                  >
                    <X size={18} strokeWidth={2.5} />
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        <div
          ref={scrollRef}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch]"
        >
          {children}
        </div>
        {footer && (
          <div
            className={cn(
              "shrink-0 border-t px-3.5 sm:px-5 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] group-data-[kb-open=true]/modal:pb-2.5 sm:py-3",
              theme === "dark"
                ? "border-white/[0.08] bg-zinc-950"
                : "border-black/[0.08] bg-white",
            )}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );

  return typeof document !== "undefined"
    ? createPortal(modalNode, document.body)
    : modalNode;
};
