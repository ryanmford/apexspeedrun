import React, { useState, useEffect, useRef, useLayoutEffect, useId } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import {
  Share,
  CornerUpLeft,
  CornerUpRight,
  X,
  Check,
  ImageDown,
  Link2,
  Loader2,
} from "lucide-react";
import { cn, getCombinedFlags, normalizeName } from "../../lib/asr-utils";
import {
  prefetchPlayerDetail,
  cancelPrefetchPlayerDetail,
  prefetchCourseDetail,
  cancelPrefetchCourseDetail,
} from "../../hooks/useASRData";
import { useAppStore } from "../../store/useAppStore";
import { useModalBehavior } from "../../hooks/useModalBehavior";
import { useShareAction } from "../../hooks/useShareAction";
import { useSwipeSheet } from "../../hooks/useSwipeSheet";
import { Z_LAYERS, scrollInstantTo } from "../../lib/z-layers";
import { OverlayBackdrop } from "./OverlayBackdrop";

interface ModalHistoryItem {
  type?: string;
  data?: {
    name?: string;
    pKey?: string;
    courseName?: string;
    level?: string;
    athleteName?: string;
    flag?: string | null;
    region?: string | null;
    country?: string | null;
    countryName?: string | null;
    townFlag?: string | null;
    gymFlag?: string | null;
  };
}

interface ASRBaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  history: ModalHistoryItem[];
  historyIndex: number;
  onJump?: (index: number) => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  headerActions?: React.ReactNode;
  title?: string;
  titlePrefix?: React.ReactNode;
  theme: "light" | "dark";
  onBack?: () => void;
  onForward?: () => void;
  canForward?: boolean;
  coldEntryBaseUrl?: string | null;
}

export interface ModalStoryAction {
  label?: string;
  status: "idle" | "busy" | "shared" | "saved" | "failed";
  onTrigger: () => void;
}

export const ModalScrollContext = React.createContext<
  React.RefObject<HTMLDivElement | null>
>({ current: null });

export const ModalHeaderActionsContext =
  React.createContext<HTMLDivElement | null>(null);

export const ModalStoryActionContext = React.createContext<
  ((action: ModalStoryAction | null) => void) | null
>(null);

export const ASRBaseModal = React.memo(
  ({
    isOpen,
    onClose,
    history,
    historyIndex,
    onJump,
    children,
    footer,
    headerActions,
    title,
    titlePrefix,
    theme,
    onBack,
    onForward,
    canForward,
    coldEntryBaseUrl,
  }: ASRBaseModalProps) => {
    const location = useLocation();
    const titleId = useId();
    const routeKey = `${historyIndex}:${location.pathname}`;
    const modalRef = useRef<HTMLDivElement>(null);
    const backdropRef = useRef<HTMLDivElement>(null);
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const breadcrumbsRef = useRef<HTMLDivElement>(null);
    const shareMenuContainerRef = useRef<HTMLDivElement>(null);
    const historyScrollPositions = useRef<Record<string, number>>({});
    const prevRouteKeyRef = useRef<string | null>(null);
    const { status: shareStatus, triggerShare } = useShareAction(2000);
    const [isScrolled, setIsScrolled] = useState(false);
    const [headerActionsNode, setHeaderActionsNode] =
      useState<HTMLDivElement | null>(null);
    const [storyAction, setStoryAction] = useState<ModalStoryAction | null>(
      null,
    );
    const [isShareMenuOpen, setIsShareMenuOpen] = useState(false);

    useModalBehavior(isOpen, onClose, modalRef, {
      allowGlobalSearch: true,
      enableBackClose: Boolean(coldEntryBaseUrl),
      historySlotKind: "inspector",
      coldEntryBaseUrl,
    });

    const swipeHandlers = useSwipeSheet({
      panelRef: modalRef,
      scrollRef: scrollContainerRef,
      backdropRef,
      enabled: isOpen,
      maxWidthPx: 640,
      dismissDistancePx: 95,
      dismissVelocityPxPerMs: 0.45,
      onDismiss: onClose,
    });

    useEffect(() => {
      if (!isOpen) {
        setIsScrolled(false);
        setStoryAction(null);
      }
      setIsShareMenuOpen(false);
    }, [isOpen, routeKey]);

    useEffect(() => {
      if (!isShareMenuOpen) return;
      const handlePointerDown = (e: PointerEvent) => {
        if (
          shareMenuContainerRef.current &&
          !shareMenuContainerRef.current.contains(e.target as Node)
        ) {
          setIsShareMenuOpen(false);
        }
      };
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setIsShareMenuOpen(false);
        }
      };
      document.addEventListener("pointerdown", handlePointerDown);
      window.addEventListener("keydown", handleKeyDown, true);
      return () => {
        document.removeEventListener("pointerdown", handlePointerDown);
        window.removeEventListener("keydown", handleKeyDown, true);
      };
    }, [isShareMenuOpen]);

    useEffect(() => {
      if (!isOpen) return;
      const handleAltHistoryKey = (e: KeyboardEvent) => {
        if (!e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.tagName === "SELECT" ||
            target.isContentEditable)
        ) {
          return;
        }
        const appState = useAppStore.getState();
        if (
          isShareMenuOpen ||
          Boolean(appState.playingVideoUrl) ||
          appState.isSearchOpen ||
          (appState.isSubmitModalOpen && !appState.isSubmitMinimized) ||
          Boolean(appState.storyCardPreview)
        ) {
          return;
        }
        if (e.key === "ArrowLeft" && historyIndex > 0 && onBack) {
          e.preventDefault();
          onBack();
        } else if (e.key === "ArrowRight" && canForward && onForward) {
          e.preventDefault();
          onForward();
        }
      };
      window.addEventListener("keydown", handleAltHistoryKey);
      return () => window.removeEventListener("keydown", handleAltHistoryKey);
    }, [isOpen, isShareMenuOpen, historyIndex, canForward, onBack, onForward]);

    useLayoutEffect(() => {
      const el = breadcrumbsRef.current;
      if (el && el.scrollWidth > el.clientWidth) {
        el.scrollLeft = el.scrollWidth;
      }
    }, [historyIndex, isScrolled, isOpen]);

    // Handle scroll restoration within modal history (cancels immediately on user scroll)
    useLayoutEffect(() => {
      if (!isOpen) {
        historyScrollPositions.current = {};
        prevRouteKeyRef.current = null;
        return;
      }

      if (prevRouteKeyRef.current !== null && scrollContainerRef.current) {
        historyScrollPositions.current[prevRouteKeyRef.current] =
          scrollContainerRef.current.scrollTop;
      }

      let rafId: number | null = null;
      let timerId: ReturnType<typeof setTimeout> | null = null;

      if (scrollContainerRef.current) {
        const savedPos = historyScrollPositions.current[routeKey];
        const targetY = savedPos !== undefined ? savedPos : 0;

        const attemptScroll = () => {
          if (scrollContainerRef.current) {
            scrollInstantTo(scrollContainerRef.current, targetY);
            setIsScrolled(targetY > 48);
          }
        };

        const cancelPendingScroll = () => {
          if (rafId !== null) cancelAnimationFrame(rafId);
          if (timerId !== null) clearTimeout(timerId);
        };

        const el = scrollContainerRef.current;
        el.addEventListener("wheel", cancelPendingScroll, {
          once: true,
          passive: true,
        });
        el.addEventListener("touchmove", cancelPendingScroll, {
          once: true,
          passive: true,
        });
        el.addEventListener("pointerdown", cancelPendingScroll, {
          once: true,
          passive: true,
        });

        attemptScroll();
        rafId = requestAnimationFrame(() => {
          attemptScroll();
          timerId = setTimeout(attemptScroll, 80);
        });

        prevRouteKeyRef.current = routeKey;

        return () => {
          cancelPendingScroll();
          el.removeEventListener("wheel", cancelPendingScroll);
          el.removeEventListener("touchmove", cancelPendingScroll);
          el.removeEventListener("pointerdown", cancelPendingScroll);
        };
      }

      prevRouteKeyRef.current = routeKey;
    }, [routeKey, isOpen]);

    const handleShare = async () => {
      await triggerShare({
        url: window.location.href,
        title: title ? `${title} | Apex Speed Run` : "Apex Speed Run",
        coarsePointerOnly: true,
      });
    };

    if (!isOpen) return null;

    const isDark = theme === "dark";
    const storyStatus = storyAction?.status || "idle";
    const isShareFailure = shareStatus === "failed" || storyStatus === "failed";
    const activeShareToast =
      storyStatus === "shared"
        ? "Story Shared"
        : storyStatus === "saved"
          ? "Story Saved"
          : storyStatus === "failed"
            ? "Export Failed"
            : shareStatus === "shared"
              ? "Shared"
              : shareStatus === "copied"
                ? "Link Copied"
                : shareStatus === "failed"
                  ? "Copy Failed"
                  : null;

    const hasRootTitleNode = Boolean((!history || historyIndex <= 0) && title);

    const modalDialog = (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={hasRootTitleNode ? titleId : undefined}
        aria-label={hasRootTitleNode ? undefined : title || "Detail"}
        className={cn(
          "fixed inset-0 flex items-center justify-center pointer-events-auto p-0 sm:p-6 lg:p-12 overflow-hidden",
          Z_LAYERS.INSPECTOR_MODAL,
        )}
      >
        <OverlayBackdrop backdropRef={backdropRef} onClick={onClose} tone="default" />
        <div
          ref={modalRef}
          tabIndex={-1}
          {...swipeHandlers}
          className={cn(
            "relative flex-1 sm:flex-none flex flex-col w-full asr-h-screen sm:h-[86vh] sm:max-h-[840px] sm:max-w-[520px] mx-auto sm:rounded-2xl overflow-hidden shadow-2xl sm:ring-1 outline-none asr-sheet-in",
            isDark
              ? "bg-[#030303] text-zinc-100 sm:ring-white/[0.12]"
              : "bg-white text-zinc-900 sm:ring-black/[0.12]",
          )}
        >
          {/* Mobile Swipe Handle + Sticky Modal Header */}
          <div
            data-swipe-handle="true"
            data-asr-no-page-zoom="true"
            className={cn(
              "sticky top-0 z-50 px-3 sm:px-4 pb-2.5 flex flex-col border-b sm:backdrop-blur-sm pt-[calc(0.5rem+var(--safe-top))] sm:pt-3 shrink-0 transition-shadow duration-200 max-sm:touch-none",
              isDark
                ? "bg-[#030303]/95 sm:bg-zinc-950/90 border-white/[0.10]"
                : "bg-white/95 sm:bg-white/90 border-black/[0.10]",
              isScrolled &&
                (isDark
                  ? "shadow-[0_6px_20px_rgba(0,0,0,0.45)]"
                  : "shadow-[0_6px_20px_rgba(0,0,0,0.08)]"),
            )}
          >
            {/* Mobile grab bar */}
            <div className="sm:hidden flex justify-center pb-1.5 touch-none">
              <div
                className={cn(
                  "w-10 h-1 rounded-full",
                  isDark ? "bg-white/20" : "bg-black/15",
                )}
              />
            </div>

            <div className="flex items-center justify-between gap-1 min-h-[44px]">
              {/* Back / Forward (only rendered when modal has stack history or forward target) */}
              {(historyIndex > 0 || canForward) && (
                <div className="flex items-center gap-0.5 shrink-0">
                  {historyIndex > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (onBack) {
                          onBack();
                        } else {
                          onClose();
                        }
                      }}
                      className={cn(
                        "p-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl active:scale-95 transition-[background-color,color,transform] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-orange-500 cursor-pointer",
                        isDark
                          ? "text-zinc-400 hover:text-white hover:bg-zinc-800/40"
                          : "text-zinc-500 hover:text-black hover:bg-zinc-100",
                      )}
                      title="Back"
                      aria-label="Back"
                    >
                      <CornerUpLeft size={19} strokeWidth={2.5} />
                    </button>
                  )}
                  {canForward && (
                    <button
                      type="button"
                      onClick={() => onForward?.()}
                      className={cn(
                        "p-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl active:scale-95 transition-[background-color,color,transform] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-orange-500 cursor-pointer",
                        isDark
                          ? "text-zinc-400 hover:text-white hover:bg-zinc-800/40"
                          : "text-zinc-500 hover:text-black hover:bg-zinc-100",
                      )}
                      title="Forward"
                      aria-label="Forward"
                    >
                      <CornerUpRight size={19} strokeWidth={2.5} />
                    </button>
                  )}
                </div>
              )}

              {/* Stacked Ancestor Breadcrumbs / Left-Aligned Root Title */}
              <div className="flex-1 flex items-center justify-start px-1 overflow-hidden min-w-0">
                <div
                  ref={breadcrumbsRef}
                  className="flex items-center gap-1 overflow-x-auto overflow-y-hidden overscroll-x-contain no-scrollbar whitespace-nowrap px-1"
                >
                  {history && historyIndex > 0 ? (
                    <>
                      {history.map((item, idx) => {
                        const isLast = idx === historyIndex;
                        const isFuture = idx > historyIndex;

                        if (isFuture) return null;
                        if (isLast && !isScrolled) return null;

                        const label =
                          item.data?.name ||
                          item.data?.courseName ||
                          item.data?.level ||
                          item.data?.athleteName ||
                          "DETAIL";
                        const itemFlags =
                          item.type === "player" || item.type === "setter"
                            ? getCombinedFlags(item.data).trim()
                            : "";
                        const prefetchPlayerKey =
                          !isLast &&
                          (item.type === "player" || item.type === "setter")
                            ? normalizeName(
                                item.data?.pKey ||
                                  item.data?.name ||
                                  item.data?.athleteName ||
                                  "",
                              )
                            : "";
                        const prefetchCourseName =
                          !isLast && item.type === "course"
                            ? String(
                                item.data?.name || item.data?.courseName || "",
                              ).trim()
                            : "";

                        return (
                          <React.Fragment key={idx}>
                            {idx > 0 && (
                              <span
                                aria-hidden="true"
                                className="text-[10px] font-black opacity-25"
                              >
                                /
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => onJump?.(idx)}
                              onMouseEnter={() => {
                                if (prefetchPlayerKey) {
                                  prefetchPlayerDetail(prefetchPlayerKey);
                                }
                                if (prefetchCourseName) {
                                  prefetchCourseDetail(prefetchCourseName);
                                }
                              }}
                              onMouseLeave={() => {
                                if (prefetchPlayerKey) {
                                  cancelPrefetchPlayerDetail(prefetchPlayerKey);
                                }
                                if (prefetchCourseName) {
                                  cancelPrefetchCourseDetail(prefetchCourseName);
                                }
                              }}
                              onFocus={() => {
                                if (prefetchPlayerKey) {
                                  prefetchPlayerDetail(prefetchPlayerKey);
                                }
                                if (prefetchCourseName) {
                                  prefetchCourseDetail(prefetchCourseName);
                                }
                              }}
                              onBlur={() => {
                                if (prefetchPlayerKey) {
                                  cancelPrefetchPlayerDetail(prefetchPlayerKey);
                                }
                                if (prefetchCourseName) {
                                  cancelPrefetchCourseDetail(prefetchCourseName);
                                }
                              }}
                              disabled={isLast}
                              className={cn(
                                "text-[11px] min-h-[44px] sm:min-h-[36px] px-1.5 flex items-center justify-center gap-1.5 font-black uppercase tracking-wider transition-colors outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-lg",
                                isLast
                                  ? isDark
                                    ? "text-white"
                                    : "text-zinc-900"
                                  : cn(
                                      "cursor-pointer",
                                      isDark
                                        ? "text-zinc-400 hover:text-white"
                                        : "text-zinc-500 hover:text-zinc-900",
                                    ),
                              )}
                            >
                              {itemFlags && (
                                <span
                                  aria-hidden="true"
                                  className="shrink-0 leading-none text-xs tracking-normal"
                                >
                                  {itemFlags}
                                </span>
                              )}
                              <span>{label}</span>
                            </button>
                          </React.Fragment>
                        );
                      })}
                      {!isScrolled && (
                        <span
                          aria-hidden="true"
                          className="text-[10px] font-black opacity-25 pr-1"
                        >
                          /
                        </span>
                      )}
                    </>
                  ) : title ? (
                    <span
                      id={titleId}
                      className={cn(
                        "flex items-center gap-1.5 text-[11px] font-black uppercase tracking-widest min-w-0 px-1.5 transition-opacity duration-200",
                        isScrolled
                          ? "opacity-100"
                          : "opacity-0 pointer-events-none",
                        isDark ? "text-white" : "text-zinc-900",
                      )}
                    >
                      {titlePrefix && (
                        <span
                          aria-hidden="true"
                          className="shrink-0 leading-none text-xs tracking-normal"
                        >
                          {titlePrefix}
                        </span>
                      )}
                      <span className="truncate">{title}</span>
                    </span>
                  ) : null}
                </div>
              </div>

              {/* Custom Actions + Unified Share / Story Menu + Close */}
              <div className="flex items-center gap-0.5 shrink-0 relative">
                {activeShareToast && !isShareMenuOpen && (
                  <div
                    role="status"
                    aria-live="polite"
                    className={cn(
                      "absolute -bottom-9 right-2 px-2.5 py-1 text-white text-[10px] font-black uppercase tracking-widest rounded-lg shadow-xl pointer-events-none whitespace-nowrap z-50",
                      isShareFailure ? "bg-rose-600" : "bg-orange-600",
                    )}
                  >
                    {activeShareToast}
                  </div>
                )}
                <div ref={setHeaderActionsNode} className="contents" />
                {headerActions}

                <div ref={shareMenuContainerRef} className="relative flex">
                  <button
                    type="button"
                    aria-haspopup={storyAction ? "menu" : undefined}
                    aria-expanded={storyAction ? isShareMenuOpen : undefined}
                    onClick={() => {
                      if (storyAction) {
                        setIsShareMenuOpen((prev) => !prev);
                      } else {
                        void handleShare();
                      }
                    }}
                    className={cn(
                      "p-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl active:scale-95 transition-[background-color,color,transform] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-orange-500 cursor-pointer",
                      isShareMenuOpen
                        ? isDark
                          ? "bg-white/10 text-white"
                          : "bg-black/8 text-black"
                        : isDark
                          ? "text-zinc-400 hover:text-white hover:bg-zinc-800/40"
                          : "text-zinc-500 hover:text-black hover:bg-zinc-100",
                    )}
                    title={
                      storyAction ? "Share link or 9:16 Story Card" : "Share link"
                    }
                    aria-label={
                      storyAction ? "Share link or 9:16 Story Card" : "Share link"
                    }
                  >
                    {storyStatus === "busy" ? (
                      <Loader2
                        size={18}
                        className="animate-spin text-orange-500"
                      />
                    ) : shareStatus === "copied" ||
                      shareStatus === "shared" ||
                      storyStatus === "shared" ||
                      storyStatus === "saved" ? (
                      <Check
                        size={18}
                        strokeWidth={2.5}
                        className="text-emerald-500"
                      />
                    ) : (
                      <Share size={18} strokeWidth={2.5} />
                    )}
                  </button>

                  {isShareMenuOpen && storyAction && (
                    <div
                      role="menu"
                      aria-label="Share options"
                      className={cn(
                        "absolute top-full right-0 mt-1.5 z-50 min-w-[224px] rounded-2xl border p-1.5 shadow-2xl asr-fade-in",
                        isDark
                          ? "bg-zinc-950 border-white/15"
                          : "bg-white border-black/12",
                      )}
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsShareMenuOpen(false);
                          void handleShare();
                        }}
                        className={cn(
                          "w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center gap-2.5 text-left transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
                          isDark
                            ? "text-zinc-100 hover:bg-white/[0.07]"
                            : "text-zinc-900 hover:bg-black/[0.05]",
                        )}
                      >
                        <Link2
                          size={15}
                          strokeWidth={2.5}
                          className="text-orange-500 shrink-0"
                        />
                        <div className="flex flex-col min-w-0">
                          <span className="text-[11px] font-black uppercase tracking-wider leading-tight">
                            Share / Copy Link
                          </span>
                          <span className="text-[10px] font-medium opacity-55 leading-tight mt-0.5">
                            Direct profile URL
                          </span>
                        </div>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        disabled={storyStatus === "busy"}
                        onClick={() => {
                          setIsShareMenuOpen(false);
                          storyAction.onTrigger();
                        }}
                        className={cn(
                          "w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center gap-2.5 text-left transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:opacity-50",
                          isDark
                            ? "text-zinc-100 hover:bg-white/[0.07]"
                            : "text-zinc-900 hover:bg-black/[0.05]",
                        )}
                      >
                        <ImageDown
                          size={15}
                          strokeWidth={2.5}
                          className="text-orange-500 shrink-0"
                        />
                        <div className="flex flex-col min-w-0">
                          <span className="text-[11px] font-black uppercase tracking-wider leading-tight">
                            {storyAction.label || "9:16 Story Card"}
                          </span>
                          <span className="text-[10px] font-medium opacity-55 leading-tight mt-0.5">
                            Preview, share, or copy PNG
                          </span>
                        </div>
                      </button>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  className={cn(
                    "p-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl active:scale-95 transition-[background-color,color,transform] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-orange-500 cursor-pointer",
                    isDark
                      ? "text-zinc-400 hover:text-white hover:bg-zinc-800/40"
                      : "text-zinc-500 hover:text-black hover:bg-zinc-100",
                  )}
                  title="Close"
                  aria-label="Close modal"
                >
                  <X size={19} strokeWidth={2.5} />
                </button>
              </div>
            </div>
          </div>

          {/* Content */}
          <div
            ref={scrollContainerRef}
            onScroll={(e) => {
              const next = e.currentTarget.scrollTop > 48;
              setIsScrolled((prev) => (prev === next ? prev : next));
            }}
            className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain [-webkit-overflow-scrolling:touch] touch-pan-y flex flex-col relative pb-[env(safe-area-inset-bottom)]"
          >
            <div
              key={routeKey}
              className="flex-1 shrink-0 w-full flex flex-col h-fit"
            >
              <ModalScrollContext.Provider value={scrollContainerRef}>
                <ModalHeaderActionsContext.Provider value={headerActionsNode}>
                  <ModalStoryActionContext.Provider value={setStoryAction}>
                    {children}
                  </ModalStoryActionContext.Provider>
                </ModalHeaderActionsContext.Provider>
              </ModalScrollContext.Provider>
            </div>
          </div>

          {/* Footer */}
          {footer && (
            <div
              className={cn(
                "p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] border-t shrink-0",
                isDark
                  ? "bg-zinc-950/60 border-white/[0.10]"
                  : "bg-zinc-100/70 border-black/[0.10]",
              )}
            >
              {footer}
            </div>
          )}
        </div>
      </div>
    );

    return typeof document !== "undefined"
      ? createPortal(modalDialog, document.body)
      : modalDialog;
  },
);
