import React from "react";
import { cn } from "../../lib/asr-utils";

interface PageHeaderProps {
  title?: React.ReactNode;
  theme: "light" | "dark";
  children?: React.ReactNode;
}

export const PageHeader = ({ title, theme, children }: PageHeaderProps) => {
  const isDark = theme === "dark";
  return (
    <>
      {title && (
        <div className="px-4 mb-3 flex items-center gap-3">
          <h1 className="text-3xl sm:text-5xl font-black uppercase tracking-tighter leading-none whitespace-nowrap text-zinc-900 dark:text-white pr-2">
            {title}
          </h1>
        </div>
      )}
      {children && (
        <div className="mb-3 sm:sticky sm:z-[50] sm:top-[var(--asr-header-h,68px)] w-full">
          <div
            className={cn(
              "w-full border-b transition-colors px-3 sm:px-4 py-2.5 sm:py-3 sm:backdrop-blur-md",
              isDark
                ? "border-white/[0.06] bg-[#030303]/95 sm:bg-[#030303]/88"
                : "border-black/[0.06] bg-[#FAFAFA]/95 sm:bg-[#FAFAFA]/88",
            )}
          >
            <div className="w-full max-w-5xl mx-auto flex flex-col gap-2">
              {children}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
