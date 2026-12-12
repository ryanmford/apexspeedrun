import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.tsx";
import "./index.css";
import { registerSW } from "virtual:pwa-register";
import { captureInboundUtms } from "./lib/asr-utils";
import {
  preloadRouteChunk,
  resolveInitialEntityTarget,
  resolveInitialRouteKeys,
} from "./lib/route-preload";
import {
  primeInitialEntityDetailFetch,
  primeInitialSnapshotFetch,
} from "./hooks/useASRData";

// Tag iOS standalone Home Screen PWAs & kick off parallel route + snapshot + deep-link entity requests before first paint
if (typeof window !== "undefined") {
  captureInboundUtms();
  for (const key of resolveInitialRouteKeys(
    window.location.pathname,
    import.meta.env.BASE_URL,
  )) {
    preloadRouteChunk(key, { force: true });
  }
  primeInitialSnapshotFetch();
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
}

// Register Service Worker for PWA in production; unregister stale SWs in dev
if ('serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    registerSW({ immediate: true });
  } else {
    navigator.serviceWorker.getRegistrations().then((registrations) => {
      for (const registration of registrations) {
        registration.unregister();
      }
    });
  }
}

// Recover automatically from Vite preload errors (stale chunks or transient network blips)
if (typeof window !== "undefined") {
  window.addEventListener("vite:preloadError", (event) => {
    try {
      const key = "asr_chunk_reload_ts";
      const last = Number(sessionStorage.getItem(key) || "0");
      const now = Date.now();
      if (!last || now - last > 15000) {
        event.preventDefault();
        sessionStorage.setItem(key, String(now));
        window.location.reload();
      }
    } catch {
      // ignore storage errors
    }
  });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
