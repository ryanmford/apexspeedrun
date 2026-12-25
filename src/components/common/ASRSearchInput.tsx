import React from "react";
import { Search, X } from "lucide-react";
import { cn } from "../../lib/asr-utils";
import { hasBlockingModalForSearch } from "../../hooks/useModalBehavior";

interface ASRSearchInputProps {
  value: string;
  onChange: (
    e: React.ChangeEvent<HTMLInputElement> | { target: { value: string } },
  ) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onFocus?: React.FocusEventHandler<HTMLInputElement>;
  onBlur?: React.FocusEventHandler<HTMLInputElement>;
  theme: "light" | "dark";
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  variant?: "default" | "pill" | "docked";
  rightElement?: React.ReactNode;
  enableFocusShortcut?: "cmd-k" | "slash";
}

export const ASRSearchInput = React.memo(
  ({
    value,
    onChange,
    onKeyDown,
    onFocus,
    onBlur,
    theme,
    placeholder = "",
    ariaLabel,
    className,
    variant = "default",
    rightElement,
    enableFocusShortcut,
  }: ASRSearchInputProps) => {
    const [isFocused, setIsFocused] = React.useState(false);
    const inputRef = React.useRef<HTMLInputElement>(null);
    const isDark = theme === "dark";
    const radiusClass =
      variant === "docked"
        ? "rounded-none"
        : variant === "pill"
          ? "rounded-full"
          : "rounded-xl";

    React.useEffect(() => {
      if (!enableFocusShortcut) return;
      const handleKeyDown = (e: KeyboardEvent) => {
        if (hasBlockingModalForSearch()) return;
        const inputEl = inputRef.current;
        if (!inputEl || inputEl.offsetParent === null) return;

        if (
          enableFocusShortcut === "cmd-k" &&
          (e.metaKey || e.ctrlKey) &&
          e.key.toLowerCase() === "k"
        ) {
          e.preventDefault();
          inputEl.focus();
        } else if (
          enableFocusShortcut === "slash" &&
          e.key === "/" &&
          !e.metaKey &&
          !e.ctrlKey &&
          !e.altKey
        ) {
          const active = document.activeElement as HTMLElement | null;
          const tag = active?.tagName;
          if (
            tag === "INPUT" ||
            tag === "TEXTAREA" ||
            tag === "SELECT" ||
            active?.isContentEditable
          ) {
            return;
          }
          e.preventDefault();
          inputEl.focus();
          setTimeout(() => inputEl.select(), 0);
        }
      };
      window.addEventListener("keydown", handleKeyDown);
      return () => window.removeEventListener("keydown", handleKeyDown);
    }, [enableFocusShortcut]);

    return (
      <div className={cn("relative group", className)}>
        <div
          className={cn(
            "relative flex items-center h-11 sm:h-11 border transition-colors duration-150 overflow-hidden",
            radiusClass,
            isDark
              ? "bg-zinc-950/90 border-white/[0.14] focus-within:border-orange-500/60 focus-within:bg-zinc-950"
              : "bg-white border-black/[0.14] focus-within:border-orange-500/60 focus-within:bg-white",
            variant === "docked" &&
              "border-x-0 border-t-0 bg-transparent dark:bg-transparent focus-within:bg-transparent",
          )}
        >
          <div
            aria-hidden="true"
            className={cn(
              "absolute left-3.5 transition-colors pointer-events-none",
              isDark
                ? "text-zinc-500 group-focus-within:text-zinc-200"
                : "text-zinc-400 group-focus-within:text-zinc-900",
            )}
          >
            <Search size={15} strokeWidth={2.5} />
          </div>
          <input
            ref={inputRef}
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            value={value}
            onChange={onChange}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                if (value) {
                  onChange({ target: { value: "" } });
                } else {
                  inputRef.current?.blur();
                }
              }
              if (onKeyDown) onKeyDown(e);
            }}
            onFocus={(e) => {
              setIsFocused(true);
              if (onFocus) onFocus(e);
            }}
            onBlur={(e) => {
              setIsFocused(false);
              if (onBlur) onBlur(e);
            }}
            style={{ scrollMarginBottom: "120px" }}
            placeholder={isFocused ? "" : placeholder}
            aria-label={ariaLabel || placeholder || "Search"}
            className={cn(
              "w-full h-full pl-10 bg-transparent outline-none text-[16px] font-bold tracking-tight placeholder:text-[15px] placeholder:font-medium placeholder:tracking-normal appearance-none",
              isDark
                ? "text-white placeholder:text-zinc-500"
                : "text-zinc-900 placeholder:text-zinc-400",
              rightElement
                ? "pr-24"
                : value
                  ? "pr-11"
                  : enableFocusShortcut
                    ? "pr-4 sm:pr-11"
                    : "pr-4",
            )}
          />
          <div className="absolute right-0.5 flex items-center gap-0.5">
            {value && (
              <button
                type="button"
                onClick={() => {
                  onChange({ target: { value: "" } });
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
                className={cn(
                  "min-w-[44px] min-h-[44px] flex shrink-0 items-center justify-center rounded-xl transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 active:scale-95",
                  isDark
                    ? "text-zinc-400 hover:text-white hover:bg-white/[0.06]"
                    : "text-zinc-500 hover:text-zinc-950 hover:bg-black/[0.04]",
                )}
              >
                <X size={15} strokeWidth={2.5} />
              </button>
            )}
            {enableFocusShortcut && !value && !isFocused && (
              <kbd
                className={cn(
                  "hidden sm:inline-flex items-center justify-center px-1.5 h-6 rounded-md text-[10px] font-mono font-bold mr-2 border pointer-events-none",
                  isDark
                    ? "bg-zinc-900 border-white/[0.1] text-zinc-400"
                    : "bg-zinc-100 border-black/[0.08] text-zinc-500",
                )}
              >
                {enableFocusShortcut === "cmd-k" ? "⌘K" : "/"}
              </kbd>
            )}
            {rightElement}
          </div>
        </div>
      </div>
    );
  },
);
