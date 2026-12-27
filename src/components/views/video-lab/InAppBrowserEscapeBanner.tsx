import React, { useCallback, useMemo, useState } from "react";
import { AlertTriangle, Check, Copy, X } from "lucide-react";
import { detectEmbeddedInAppBrowser } from "../../../lib/video-lab-shared";

/**
 * Slim escape banner shown only inside embedded social/messaging WebViews
 * (Instagram, Facebook, TikTok, X, Discord, raw WKWebView) where iOS/Android
 * impose tighter WebContent Jetsam limits and restrict Camera Roll video saves.
 */
export function InAppBrowserEscapeBanner() {
  const detection = useMemo(() => detectEmbeddedInAppBrowser(), []);
  const [dismissed, setDismissed] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopyUrl = useCallback(() => {
    if (typeof window === "undefined") return;
    const href = window.location.href;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      void navigator.clipboard.writeText(href).then(
        () => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 2200);
        },
        () => {},
      );
    }
  }, []);

  if (!detection.isInApp || dismissed) return null;

  const hostLabel = detection.hostName || "In-app";

  return (
    <div
      role="status"
      className="w-full shrink-0 pl-[max(0.625rem,env(safe-area-inset-left,0px))] pr-[max(0.625rem,env(safe-area-inset-right,0px))] py-1.5 bg-amber-950/80 border-b border-amber-500/30 text-amber-100 flex items-center justify-between gap-2 text-xs"
    >
      <div className="flex items-center gap-1.5 min-w-0">
        <AlertTriangle size={13} className="text-amber-400 shrink-0" />
        <span className="truncate">
          {hostLabel} browser limits video memory — open in Safari or Chrome for full speed &amp; save.
        </span>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={handleCopyUrl}
          className="h-6 px-2 rounded-md border border-amber-400/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-100 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
        >
          {copied ? <Check size={11} /> : <Copy size={11} />}
          <span>{copied ? "Copied" : "Copy link"}</span>
        </button>
        <button
          type="button"
          aria-label="Dismiss browser notice"
          onClick={() => setDismissed(true)}
          className="w-6 h-6 rounded-md text-amber-300/80 hover:text-white hover:bg-amber-500/20 inline-flex items-center justify-center cursor-pointer"
        >
          <X size={12} />
        </button>
      </div>
    </div>
  );
}
