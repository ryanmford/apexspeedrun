import React, { useRef } from "react";
import { cn } from "../../lib/asr-utils";

interface ASRNeonToggleProps {
  options: (string | { label: React.ReactNode; value: string })[];
  activeOption: string;
  onChange: (value: string) => void;
  theme: "light" | "dark";
  className?: string;
  ariaLabel?: string;
  roleVariant?: "group" | "tablist";
}

export const ASRNeonToggle = ({
  options,
  activeOption,
  onChange,
  theme,
  className,
  ariaLabel,
  roleVariant = "group",
}: ASRNeonToggleProps) => {
  const isTablist = roleVariant === "tablist";
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (!isTablist || options.length < 2) return;
    let nextIdx = -1;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % options.length;
    else if (e.key === "ArrowLeft")
      nextIdx = (idx - 1 + options.length) % options.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = options.length - 1;
    if (nextIdx !== -1) {
      e.preventDefault();
      const target = options[nextIdx];
      const nextVal = typeof target === "string" ? target : target.value;
      onChange(nextVal);
      btnRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div
      role={isTablist ? "tablist" : "group"}
      aria-label={ariaLabel}
      className={cn(
        "relative flex rounded-xl p-0.5 border transition-colors",
        theme === "dark"
          ? "bg-zinc-900 border-white/[0.08]"
          : "bg-zinc-100 border-black/[0.08]",
        className,
      )}
    >
      {options.map((opt, idx) => {
        const isObject = typeof opt !== "string";
        const label = isObject ? opt.label : opt;
        const value = isObject ? opt.value : opt;
        const isActive =
          String(activeOption || "").toLowerCase() ===
          String(value || "").toLowerCase();

        return (
          <button
            key={value}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role={isTablist ? "tab" : undefined}
            aria-selected={isTablist ? isActive : undefined}
            aria-pressed={!isTablist ? isActive : undefined}
            tabIndex={isTablist ? (isActive ? 0 : -1) : undefined}
            onClick={() => onChange(value)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={cn(
              "relative flex-1 min-h-[44px] sm:min-h-[34px] px-3 font-black uppercase tracking-[0.1em] text-[10px] transition-colors active:scale-[0.98] flex items-center justify-center basis-0 min-w-0 rounded-[9px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-1",
              theme === "dark"
                ? "focus-visible:ring-offset-zinc-900"
                : "theme-focus",
              isActive
                ? theme === "dark"
                  ? "bg-zinc-950 text-white ring-1 ring-white/10 shadow-xs"
                  : "bg-white text-zinc-950 ring-1 ring-black/[0.08] shadow-xs"
                : theme === "dark"
                  ? "text-zinc-400 hover:text-white"
                  : "text-zinc-500 hover:text-zinc-950",
            )}
          >
            <span className="whitespace-nowrap">
              {typeof label === "string" ? label.toUpperCase() : label}
            </span>
          </button>
        );
      })}
    </div>
  );
};
