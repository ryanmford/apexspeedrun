import React from "react";
import { ShieldAlert } from "lucide-react";
import { cn } from "../../lib/asr-utils";

export const ASREmptyState = ({
  theme,
  title,
  message,
  action,
  icon,
  className,
}: {
  theme: "light" | "dark";
  title: string;
  message: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}) => {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center py-12 px-6 text-center rounded-2xl border relative overflow-hidden asr-fade-in",
        theme === "dark"
          ? "bg-zinc-950/70 border-white/[0.08]"
          : "bg-zinc-50 border-black/[0.08]",
        className,
      )}
    >
      <div
        className={cn(
          "absolute inset-0 opacity-[0.02] pointer-events-none",
          theme === "dark"
            ? "bg-[radial-gradient(circle_at_center,white_1px,transparent_1px)] [background-size:16px_16px]"
            : "bg-[radial-gradient(circle_at_center,black_1px,transparent_1px)] [background-size:16px_16px]",
        )}
      />
      <div
        className={cn(
          "w-14 h-14 rounded-full flex items-center justify-center mb-3.5 relative z-10",
          theme === "dark"
            ? "bg-zinc-800/80 text-zinc-400"
            : "bg-white shadow-xs text-zinc-400",
        )}
      >
        {icon || <ShieldAlert size={24} strokeWidth={1.75} />}
      </div>
      <h4
        className={cn(
          "text-sm font-black tracking-widest uppercase mb-1.5 relative z-10",
          theme === "dark" ? "text-zinc-200" : "text-zinc-700",
        )}
      >
        {title}
      </h4>
      <p
        className={cn(
          "text-xs font-medium tracking-wide max-w-[260px] leading-relaxed relative z-10",
          theme === "dark" ? "text-zinc-500" : "text-zinc-500",
        )}
      >
        {message}
      </p>
      {action && <div className="mt-4 relative z-10">{action}</div>}
    </div>
  );
};
