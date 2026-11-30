/**
 * Shared route-chunk preloader so hovering or focusing any navigation link
 * (header, mobile nav dock, hero CTAs) warms the destination view chunk once.
 */
export function preloadRouteChunk(itemId: string): void {
  if (itemId === "home") {
    void import("../components/views/HomeView");
  } else if (itemId === "courses" || itemId === "map") {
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
