let mapboxPreconnected = false;

export function ensureMapboxPreconnect(): void {
  if (mapboxPreconnected || typeof document === "undefined") return;
  mapboxPreconnected = true;
  for (const href of ["https://api.mapbox.com", "https://events.mapbox.com"]) {
    if (document.head.querySelector(`link[rel="preconnect"][href="${href}"]`)) {
      continue;
    }
    const link = document.createElement("link");
    link.rel = "preconnect";
    link.href = href;
    link.crossOrigin = "anonymous";
    document.head.appendChild(link);
  }
}

/**
 * Shared route-chunk preloader so hovering or focusing any navigation link
 * (header, mobile nav dock, hero CTAs) warms the destination view chunk once.
 */
export function preloadRouteChunk(itemId: string): void {
  if (itemId === "home") {
    void import("../components/views/HomeView");
  } else if (itemId === "courses" || itemId === "map") {
    ensureMapboxPreconnect();
    void import("../components/views/MapCoursesView");
  } else if (
    itemId === "rankings" ||
    itemId === "players" ||
    itemId === "teams" ||
    itemId === "gyms" ||
    itemId === "regions" ||
    itemId === "setters"
  ) {
    void import("../components/views/RankingsView");
  } else if (itemId === "hof") {
    void import("../components/views/ASRHOF");
  }
}
