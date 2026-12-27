import React, { useState } from "react";
import { Compass, Download, Share, PlusSquare } from "lucide-react";
import { cn } from "../../lib/asr-utils";
import { usePWAInstall } from "../../hooks/usePWAInstall";
import { ASRModalShell } from "./ASRModalShell";

interface PWAInstallButtonProps {
  theme: "light" | "dark";
  surfaceTheme?: "light" | "dark";
  overDarkHero?: boolean;
  overLightHero?: boolean;
  compact?: boolean;
}

export const PWAInstallButton = React.memo(
  ({
    theme,
    surfaceTheme,
    overDarkHero = false,
    overLightHero = false,
    compact = false,
  }: PWAInstallButtonProps) => {
    const btnTheme = surfaceTheme || theme;
    const { isInstallable, isInstalled, isIOS, isIOSNonSafari, install } =
      usePWAInstall();
    const [showIOSGuide, setShowIOSGuide] = useState(false);

    if (isInstalled || (!isInstallable && !isIOS)) return null;

    const handleClick = async () => {
      if (isInstallable) {
        await install();
      } else if (isIOS) {
        setShowIOSGuide(true);
      }
    };

    const stepOffset = isIOSNonSafari ? 1 : 0;

    return (
      <>
        <button
          type="button"
          onClick={handleClick}
          aria-label="Install Apex Speed Run app"
          title="Install Apex Speed Run"
          className={cn(
            "flex items-center justify-center gap-1.5 rounded-xl border text-[11px] font-black uppercase tracking-wider transition-[background-color,border-color,color,transform] duration-150 transform-gpu backface-hidden active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-orange-500 cursor-pointer shrink-0",
            compact ? "w-11 h-11 px-0" : "min-h-11 px-3.5",
            overDarkHero
              ? cn(
                  "bg-black/40 border-white/20 text-white hover:bg-black/60",
                  !compact && "hover:border-orange-400/60",
                )
              : overLightHero
                ? cn(
                    "bg-white/75 border-black/[0.12] text-zinc-800 hover:bg-white/95 hover:text-zinc-950",
                    !compact && "hover:border-orange-500/45",
                  )
                : btnTheme === "dark"
                  ? compact
                    ? "bg-zinc-900/85 border-white/[0.12] text-zinc-300 hover:text-white hover:bg-zinc-800"
                    : "bg-zinc-900/80 border-white/[0.12] text-zinc-100 hover:border-orange-400/50 hover:text-white"
                  : compact
                    ? "bg-white border-black/[0.12] text-zinc-700 hover:text-zinc-950 hover:bg-zinc-50"
                    : "bg-white border-black/[0.12] text-zinc-700 hover:border-orange-500/45 hover:text-zinc-950",
          )}
        >
          <Download
            size={16}
            strokeWidth={compact ? 2 : 2.5}
            className={cn(
              "shrink-0",
              !compact &&
                (btnTheme === "dark" ? "text-orange-400" : "text-orange-600"),
            )}
          />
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
              {isIOSNonSafari && (
                <li className="flex items-start gap-3">
                  <span className="w-7 h-7 rounded-lg bg-orange-500/15 text-orange-500 flex items-center justify-center shrink-0 mt-0.5">
                    <Compass size={15} />
                  </span>
                  <div>
                    <div className="font-bold">1. Open in Safari first</div>
                    <p
                      className={cn(
                        "text-xs mt-0.5",
                        theme === "dark" ? "text-zinc-400" : "text-zinc-500",
                      )}
                    >
                      You&apos;re viewing inside an in-app browser or non-Safari browser. Tap the browser menu and choose &ldquo;Open in Safari&rdquo; to unlock Home Screen install.
                    </p>
                  </div>
                </li>
              )}
              <li className="flex items-start gap-3">
                <span className="w-7 h-7 rounded-lg bg-orange-500/15 text-orange-500 flex items-center justify-center shrink-0 mt-0.5">
                  <Share size={15} />
                </span>
                <div>
                  <div className="font-bold">{1 + stepOffset}. Tap Share in Safari</div>
                  <p className={cn("text-xs mt-0.5", theme === "dark" ? "text-zinc-400" : "text-zinc-500")}>
                    Open the Safari share sheet at the bottom of your screen.
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3">
                <span className="w-7 h-7 rounded-lg bg-orange-500/15 text-orange-500 flex items-center justify-center shrink-0 mt-0.5">
                  <PlusSquare size={15} />
                </span>
                <div>
                  <div className="font-bold">{2 + stepOffset}. Select &ldquo;Add to Home Screen&rdquo;</div>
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
