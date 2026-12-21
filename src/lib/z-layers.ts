/**
 * Centralized overlay stacking tokens and cross-browser scroll helpers.
 * Keeps every modal, drawer, popover, and lightbox on a single predictable scale.
 */
export const Z_LAYERS = {
  MAP_CHROME: "z-30",
  MAP_TOOLTIP: "z-[35]",
  SHEET_BACKDROP: "z-40",
  SHEET_PANEL: "z-50",
  PAGE_STICKY: "z-[50]",
  NAV_DOCK: "z-[100]",
  OFFLINE_BANNER: "z-[105]",
  INSPECTOR_MODAL: "z-[110]",
  UPLOAD_PILL: "z-[190]",
  MODAL_SHELL: "z-[200]",
  GLOBAL_SEARCH: "z-[220]",
  STORY_CARD: "z-[240]",
  POPOVER_TOOLTIP: "z-[250]",
  VIDEO_MODAL: "z-[260]",
  CONFIRM_OVERLAY: "z-[280]",
  ERROR_BOUNDARY: "z-[9999]",
} as const;

/**
 * Cross-browser instant scroll without relying on non-standard `behavior: "instant"`
 * (which Safari < 16.4 ignores or throws on).
 */
export function scrollInstantTo(
  target: Window | HTMLElement | null | undefined,
  top: number,
): void {
  if (!target) return;
  const safeTop = Number.isFinite(top) ? Math.max(0, top) : 0;
  if (typeof Window !== "undefined" && target instanceof Window) {
    target.scrollTo(0, safeTop);
    return;
  }
  if ("scrollTop" in target) {
    target.scrollTop = safeTop;
  }
}

/**
 * Detects embedded social / community in-app WebViews (Instagram, TikTok, Facebook,
 * Snapchat, Skool, etc.) where Blob `a[download]` or `navigator.share({ files })`
 * frequently fails silently.
 */
export function isInAppWebView(userAgent?: string): boolean {
  const ua =
    userAgent !== undefined
      ? userAgent
      : typeof navigator !== "undefined"
        ? navigator.userAgent || ""
        : "";
  if (!ua) return false;
  return /;\s*wv\)|Instagram|FBAN|FBAV|FBIOS|FB_IAB|Musical_ly|BytedanceWebview|TikTok|Snapchat|Line\/|Twitter|LinkedInApp|MicroMessenger|Skool/i.test(
    ua,
  );
}
