import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.tsx";
import "./index.css";
import { registerSW } from "virtual:pwa-register";
import { captureInboundUtms } from "./lib/asr-utils";
import {
  canAttemptChunkErrorReload,
  flushPendingSwUpdateReload,
  requestSafeSwUpdateReload,
} from "./lib/pwa-reload-guard";
import {
  preloadRouteChunk,
  resolveInitialEntityTarget,
  resolveInitialRouteKeys,
} from "./lib/route-preload";
import {
  primeInitialEntityDetailFetch,
  primeInitialSnapshotFetch,
  shouldDeferMasterDataOnVideoLabRoute,
} from "./hooks/useASRData";

// Tag iOS standalone Home Screen PWAs & kick off parallel route + snapshot + deep-link entity requests before first paint
if (typeof window !== "undefined") {
  try {
    captureInboundUtms();
    for (const key of resolveInitialRouteKeys(
      window.location.pathname,
      import.meta.env.BASE_URL,
    )) {
      preloadRouteChunk(key, { force: true });
    }
    if (
      !shouldDeferMasterDataOnVideoLabRoute(
        window.location.pathname,
        window.location.search,
        import.meta.env.BASE_URL,
      )
    ) {
      primeInitialSnapshotFetch();
    }
    primeInitialEntityDetailFetch(
      resolveInitialEntityTarget(window.location.pathname, import.meta.env.BASE_URL),
    );

    const isIOS =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isStandalone =
      (navigator as Navigator & { standalone?: boolean }).standalone === true ||
      window.matchMedia?.("(display-mode: standalone)").matches;
    if (isIOS && isStandalone) {
      document.documentElement.dataset.iosPwa = "true";
    }
  } catch (err) {
    console.warn("Pre-mount priming skipped:", err);
  }
}

// Register Service Worker for PWA in production; defer reload activation while busy/uploading/in Video Lab
if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
  try {
    if (import.meta.env.PROD) {
      const updateSW = registerSW({
        immediate: true,
        onNeedRefresh() {
          requestSafeSwUpdateReload(() => {
            void updateSW(true);
          });
        },
      });
    } else {
      navigator.serviceWorker
        .getRegistrations()
        .then((registrations) => {
          for (const registration of registrations) {
            void registration.unregister();
          }
        })
        .catch(() => {
          // Ignore SW restriction errors in sandboxed iframes
        });
    }
  } catch {
    // Ignore SW API errors in restricted environments
  }
}

// Flush deferred SW updates on network restore / foreground resume, and gate stale-chunk auto-reloads
if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    flushPendingSwUpdateReload();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      flushPendingSwUpdateReload();
    }
  });

  window.addEventListener("vite:preloadError", (event) => {
    try {
      if (canAttemptChunkErrorReload()) {
        event.preventDefault();
        window.location.reload();
      }
    } catch {
      // ignore storage errors
    }
  });
}

const rootEl = document.getElementById("root")!;
rootEl.removeAttribute("data-asr-boot-fallback");
createRoot(rootEl).render(
  <StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
(window as Window & { __asrMarkMounted?: () => void }).__asrMarkMounted?.();
