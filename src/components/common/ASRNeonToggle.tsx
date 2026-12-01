import React from "react";
import { cn } from "../../lib/asr-utils";

interface ASRNeonToggleProps {
 options: (string | { label: React.ReactNode; value: string })[];
 activeOption: string;
 onChange: (value: string) => void;
 layoutId?: string;
 theme: "light" | "dark";
 className?: string;
}

export const ASRNeonToggle = ({
  options,
  activeOption,
  onChange,
  theme,
  className,
}: ASRNeonToggleProps) => {
  return (
    <div
      role="group"
      className={cn(
        "relative flex rounded-full p-1 border transition-colors",
        theme === "dark"
          ? "bg-zinc-900/95 border-white/10"
          : "bg-slate-100 border-slate-200",
        className,
      )}
    >
      {options.map((opt) => {
        const isObject = typeof opt !== "string";
        const label = isObject ? opt.label : opt;
        const value = isObject ? opt.value : opt;
        const isActive =
          String(activeOption || "").toLowerCase() ===
          String(value || "").toLowerCase();

        return (
          <button
            key={value}
            type="button"
            aria-pressed={isActive}
            onClick={() => onChange(value)}
            className={cn(
              "relative flex-1 min-h-[38px] sm:min-h-[34px] px-3 font-black uppercase tracking-[0.1em] text-[10px] transition-colors active:scale-[0.98] flex items-center justify-center basis-0 min-w-0 rounded-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1",
              theme === "dark"
                ? "focus-visible:ring-offset-zinc-900"
                : "theme-focus",
              isActive
                ? theme === "dark"
                  ? "bg-zinc-950 text-white ring-1 ring-blue-500/45 shadow-sm"
                  : "bg-white text-zinc-950 ring-1 ring-blue-500/35 shadow-xs"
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
