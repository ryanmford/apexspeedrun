import React, { useState, useEffect, useRef } from "react";
import { cn } from "../../lib/asr-utils";
import { StatHintPopout, isInsideStatPopout } from "../common/ASRPrimitives";

export interface VaultTokenData {
  id?: string;
  count: number | string;
  title: string;
  icon: React.ReactNode;
  hint?: string;
  hintTitle?: string;
}

export const TokenChip = React.memo(
  ({
    token,
    onClick,
    theme = "dark",
    popoutAlign = "left",
    popoutWidthClass = "w-64 max-w-[min(17rem,calc(100vw-3rem))]",
  }: {
    token: VaultTokenData;
    onClick?: () => void;
    theme?: "light" | "dark";
    popoutAlign?: "left" | "center" | "right";
    popoutWidthClass?: string;
  }) => {
    const [pinned, setPinned] = useState(false);
    const [hovered, setHovered] = useState(false);
    const [openUpward, setOpenUpward] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);

    const countNum = Number(token.count) || 0;
    const hasAction = Boolean(countNum > 0 && onClick);
    const hasHint = Boolean(token.hint);
    const isInteractive = hasAction || hasHint;
    const visualCount = Math.min(3, Math.max(0, Math.floor(countNum)));
    const isDark = theme === "dark";
    const isEmojiTitle =
      token.title.trim() === "🔥" || token.title.trim() === "🪙";
    const isOpen = hasHint && (pinned || hovered);

    useEffect(() => {
      if (!pinned) return;
      const handlePointerDown = (e: PointerEvent) => {
        if (isInsideStatPopout(e.target)) return;
        if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
          setPinned(false);
        }
      };
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setPinned(false);
          setHovered(false);
        }
      };
      document.addEventListener("pointerdown", handlePointerDown);
      window.addEventListener("keydown", handleKeyDown, true);
      return () => {
        document.removeEventListener("pointerdown", handlePointerDown);
        window.removeEventListener("keydown", handleKeyDown, true);
      };
    }, [pinned]);

    const checkUpward = (el: HTMLElement | null) => {
      if (!el || typeof window === "undefined") return false;
      const rect = el.getBoundingClientRect();
      return window.innerHeight - rect.bottom < 145 && rect.top > 155;
    };

    const containerClass = cn(
      "flex flex-col items-start justify-between p-3.5 rounded-2xl border transition-colors group relative overflow-hidden w-full min-h-[82px] gap-2 text-left",
      isInteractive
        ? isDark
          ? cn(
              "bg-zinc-950/70 border-white/[0.08] cursor-pointer hover:border-white/20 hover:bg-white/[0.03] outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
              countNum === 0 && "opacity-55",
            )
          : cn(
              "bg-zinc-50/80 border-black/[0.08] cursor-pointer hover:border-black/20 hover:bg-black/[0.02] outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
              countNum === 0 && "opacity-55",
            )
        : countNum > 0
          ? isDark
            ? "bg-zinc-950/70 border-white/[0.08]"
            : "bg-zinc-50/80 border-black/[0.08]"
          : isDark
            ? "bg-transparent opacity-35 grayscale border-white/[0.06]"
            : "bg-transparent opacity-35 grayscale border-black/[0.06]",
    );

    const content = (
      <>
        <div className="w-full min-w-0 flex items-center justify-between gap-2">
          <span
            className={cn(
              isEmojiTitle
                ? "text-sm leading-none tracking-normal"
                : "text-[9.5px] sm:text-[10px] font-black uppercase tracking-[0.08em] sm:tracking-[0.14em]",
              "block min-w-0 text-zinc-500 truncate transition-colors",
              hasHint &&
                cn(
                  "pb-0.5 border-b border-dotted",
                  isDark
                    ? "border-zinc-600 group-hover:text-zinc-300 group-hover:border-zinc-400"
                    : "border-zinc-400 group-hover:text-zinc-800 group-hover:border-zinc-600",
                ),
            )}
          >
            {token.title}
          </span>
          {!isEmojiTitle && (
            <div className="flex items-center shrink-0" aria-hidden="true">
              {visualCount === 0 ? (
                <span className="text-base leading-none opacity-25">
                  {token.icon}
                </span>
              ) : (
                Array.from({ length: visualCount }).map((_, idx) => (
                  <span
                    key={idx}
                    className={cn(
                      "text-base leading-none",
                      idx > 0 && "-ml-1.5",
                    )}
                  >
                    {token.icon}
                  </span>
                ))
              )}
            </div>
          )}
        </div>
        <span
          className={cn(
            "text-xl sm:text-2xl font-black tabular-nums tracking-tight leading-none",
            isDark ? "text-white" : "text-zinc-950",
          )}
        >
          {token.count}
        </span>
      </>
    );

    return (
      <div
        ref={rootRef}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") {
            setHovered(false);
          }
        }}
        className="relative w-full"
      >
        {isInteractive ? (
          <button
            type="button"
            aria-expanded={hasHint ? isOpen : undefined}
            aria-label={
              isEmojiTitle && token.hintTitle
                ? `${token.hintTitle}: ${token.count}`
                : undefined
            }
            onPointerEnter={(e) => {
              if (e.pointerType === "mouse" && hasHint) {
                setOpenUpward(checkUpward(e.currentTarget));
                setHovered(true);
              }
            }}
            onClick={(e) => {
              if (hasAction && onClick) {
                onClick();
              } else if (hasHint) {
                setOpenUpward(checkUpward(e.currentTarget));
                setPinned((prev) => !prev);
              }
            }}
            className={containerClass}
          >
            {content}
          </button>
        ) : (
          <div className={containerClass}>{content}</div>
        )}
        {isOpen && token.hint && (
          <StatHintPopout
            title={token.hintTitle || token.title}
            description={token.hint}
            theme={theme}
            align={popoutAlign}
            widthClass={popoutWidthClass}
            openUpward={openUpward}
            interactive={pinned}
            onDismiss={() => {
              setPinned(false);
              setHovered(false);
            }}
          />
        )}
      </div>
    );
  },
);
