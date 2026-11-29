import React, { useState } from "react";
import { Download, Share, PlusSquare } from "lucide-react";
import { cn } from "../../lib/asr-utils";
import { usePWAInstall } from "../../hooks/usePWAInstall";
import { ASRModalShell } from "./ASRModalShell";

interface PWAInstallButtonProps {
  theme: "light" | "dark";
  surfaceTheme?: "light" | "dark";
  compact?: boolean;
}

export const PWAInstallButton = React.memo(
  ({ theme, surfaceTheme, compact = false }: PWAInstallButtonProps) => {
    const btnTheme = surfaceTheme || theme;
    const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
    const [showIOSGuide, setShowIOSGuide] = useState(false);

    if (isInstalled || (!isInstallable && !isIOS)) return null;

    const handleClick = async () => {
      if (isInstallable) {
        await install();
      } else if (isIOS) {
        setShowIOSGuide(true);
      }
    };

    return (
      <>
        <button
          type="button"
          onClick={handleClick}
          aria-label="Install Apex Speed Run app"
          title="Install Apex Speed Run"
          className={cn(
            "min-h-11 sm:min-h-12 flex items-center justify-center gap-1.5 rounded-full border text-[11px] font-black uppercase tracking-wider transition-all active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
            compact ? "min-w-11 sm:min-w-12 px-0" : "px-3.5",
            btnTheme === "dark"
              ? "bg-zinc-900/80 border-white/10 text-zinc-100 hover:border-blue-500/60 hover:text-white shadow-[0_4px_24px_rgba(0,0,0,0.5)]"
              : "bg-white border-slate-200 text-slate-700 hover:border-blue-500/50 hover:text-slate-950 shadow-sm shadow-black/5",
          )}
        >
          <Download size={16} strokeWidth={2.4} className="text-blue-500 shrink-0" />
          {!compact && <span className="hidden lg:inline">Install</span>}
        </button>

        <ASRModalShell
          isOpen={showIOSGuide}
          onClose={() => setShowIOSGuide(false)}
          title="Install Apex Speed Run"
          subtitle="Add Apex Speed Run to your iPhone or iPad Home Screen"
          theme={theme}
          maxWidthClass="max-w-sm"
        >
          <div className="p-6 space-y-5 text-sm">
            <p className={theme === "dark" ? "text-zinc-300" : "text-zinc-600"}>
              Install Apex Speed Run for full-screen course maps, instant cold loads, and offline leaderboard access.
            </p>
            <ol className="space-y-4">
              <li className="flex items-start gap-3">
                <span className="w-7 h-7 rounded-lg bg-blue-500/15 text-blue-500 flex items-center justify-center shrink-0 mt-0.5">
                  <Share size={15} />
                </span>
                <div>
                  <div className="font-bold">1. Tap Share in Safari</div>
                  <p className={cn("text-xs mt-0.5", theme === "dark" ? "text-zinc-400" : "text-zinc-500")}>
                    Open the Safari share sheet at the bottom of your screen.
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3">
                <span className="w-7 h-7 rounded-lg bg-blue-500/15 text-blue-500 flex items-center justify-center shrink-0 mt-0.5">
                  <PlusSquare size={15} />
                </span>
                <div>
                  <div className="font-bold">2. Select &ldquo;Add to Home Screen&rdquo;</div>
                  <p className={cn("text-xs mt-0.5", theme === "dark" ? "text-zinc-400" : "text-zinc-500")}>
                    Scroll down the share sheet and tap Add to Home Screen, then confirm Add.
                  </p>
                </div>
              </li>
            </ol>
          </div>
        </ASRModalShell>
      </>
    );
  },
);
