import { useCallback, useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export interface IOSBrowserState {
  isIOS: boolean;
  isIOSNonSafari: boolean;
}

/**
 * Distinguishes iOS Safari (supports native Add to Home Screen) from iOS Chrome,
 * Firefox, Edge, Opera, and embedded in-app WKWebViews (Skool, Instagram, Facebook, TikTok, etc.).
 */
export function detectIOSBrowserState(
  rawUserAgent: string,
  maxTouchPoints = 0,
): IOSBrowserState {
  const ua = String(rawUserAgent || "");
  const lower = ua.toLowerCase();
  const isIOS =
    /iphone|ipad|ipod/.test(lower) ||
    (lower.includes("macintosh") && maxTouchPoints > 1);
  if (!isIOS) {
    return { isIOS: false, isIOSNonSafari: false };
  }
  const hasThirdPartyOrInAppMarker =
    /crios|fxios|edgios|opios|duckduckgo|instagram|fban|fbav|fb_iab|skool|tiktok|musical_ly|snapchat|linkedinapp|gsa\/|line\/|micromessenger|twitter/i.test(
      ua,
    );
  const hasSafariToken = /version\/[\d.]+.*safari\//i.test(ua) || /safari\//i.test(ua);
  const isIOSNonSafari = hasThirdPartyOrInAppMarker || !hasSafariToken;
  return { isIOS: true, isIOSNonSafari };
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isIOSNonSafari, setIsIOSNonSafari] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const isStandalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone ===
        true;
    setIsInstalled(isStandalone);

    const iosState = detectIOSBrowserState(
      window.navigator.userAgent,
      window.navigator.maxTouchPoints || 0,
    );
    setIsIOS(iosState.isIOS);
    setIsIOSNonSafari(iosState.isIOSNonSafari);

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt,
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  }, [deferredPrompt]);

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    isIOSNonSafari,
    install,
  };
}
