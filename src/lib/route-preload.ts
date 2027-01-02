import { isSlowConnection } from "./asr-utils";

let mapboxPreconnected = false;
const preloadedChunks = new Set<string>();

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

export function resolveInitialRouteKeys(
  pathname: string,
  baseUrl = "/",
): string[] {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const stripped =
    cleanBase && pathname.startsWith(cleanBase)
      ? pathname.slice(cleanBase.length)
      : pathname;
  const parts = stripped
    .replace(/^\/+/, "")
    .split("/")
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  const firstSegment = parts[0] || "";
  if (!firstSegment || firstSegment === "home") return ["home"];
  if (firstSegment === "courses" || firstSegment === "map") {
    return parts.length >= 2 ? ["courses", "inspector"] : ["courses"];
  }
  if (
    firstSegment === "players" ||
    firstSegment === "teams" ||
    firstSegment === "gyms" ||
    firstSegment === "regions" ||
    firstSegment === "setters"
  ) {
    return parts.length >= 2 ? ["rankings", "inspector"] : ["rankings"];
  }
  if (firstSegment === "rankings" || firstSegment === "stats") return ["rankings"];
  if (firstSegment === "hof" || firstSegment === "wof") return ["rankings", "hof"];
  if (firstSegment === "submit") return ["home", "submit"];
  if (
    firstSegment === "lab" ||
    firstSegment === "studio" ||
    firstSegment === "annotator" ||
    (firstSegment === "admin" && parts[1] === "annotator")
  ) {
    return ["lab"];
  }
  return [];
}

export interface InitialEntityTarget {
  kind: "player" | "course";
  slug: string;
}

/**
 * Extracts a deep-linked Player/Setter or Course slug from the initial URL
 * so `main.tsx` can prime its detail JSON request in parallel with `snapshot-directory.json`.
 */
export function resolveInitialEntityTarget(
  pathname: string,
  baseUrl = "/",
): InitialEntityTarget | null {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const stripped =
    cleanBase && pathname.startsWith(cleanBase)
      ? pathname.slice(cleanBase.length)
      : pathname;
  const rawParts = stripped.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
  if (rawParts.length !== 2) return null;
  const first = (rawParts[0] || "").trim().toLowerCase();
  let rawSlug = rawParts[1] || "";
  try {
    rawSlug = decodeURIComponent(rawSlug).trim();
  } catch {
    rawSlug = rawSlug.trim();
  }
  if (!rawSlug) return null;
  if (first === "players" || first === "setters") {
    return { kind: "player", slug: rawSlug };
  }
  if (first === "courses" || first === "map") {
    return { kind: "course", slug: rawSlug };
  }
  return null;
}

function warmChunk(key: string, loader: () => Promise<unknown>): void {
  if (preloadedChunks.has(key)) return;
  preloadedChunks.add(key);
  loader().catch(() => {
    // Prevent unhandled promise rejections on transient server restarts / offline drops and allow future retry
    preloadedChunks.delete(key);
  });
}

function isUnbundledDevServer(): boolean {
  return Boolean(import.meta.env.DEV) && import.meta.env.MODE !== "test";
}

/**
 * Shared route-chunk preloader so hovering or focusing any navigation link
 * (header, mobile nav dock, hero CTAs) or initial boot warms the destination view chunk once.
 */
export function preloadRouteChunk(
  itemId: string,
  options?: { force?: boolean },
): void {
  if (!itemId) return;
  if (!options?.force) {
    // In unbundled Vite dev mode, each dynamic import() fans out into dozens of separate
    // .ts/.tsx HTTP requests that can trip reverse-proxy rate limits (e.g. Cloud Run dev preview 429s).
    if (isUnbundledDevServer()) {
      if (itemId === "courses" || itemId === "map") ensureMapboxPreconnect();
      return;
    }
    if (isSlowConnection()) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  }

  if (itemId === "home") {
    warmChunk("home", () => import("../components/views/HomeView"));
  } else if (itemId === "courses" || itemId === "map") {
    ensureMapboxPreconnect();
    warmChunk("courses", () => import("../components/views/MapCoursesView"));
  } else if (
    itemId === "rankings" ||
    itemId === "stats" ||
    itemId === "players" ||
    itemId === "teams" ||
    itemId === "gyms" ||
    itemId === "regions" ||
    itemId === "setters"
  ) {
    warmChunk("rankings", () => import("../components/views/RankingsView"));
  } else if (itemId === "hof" || itemId === "records") {
    warmChunk("rankings", () => import("../components/views/RankingsView"));
    warmChunk("hof", () => import("../components/views/ASRHOF"));
  } else if (itemId === "submit") {
    warmChunk("submit", () => import("../components/common/ASRSubmitModal"));
  } else if (itemId === "submit-subchunks") {
    warmChunk(
      "submit-course-form",
      () => import("../components/common/submit/SubmitCourseForm"),
    );
    warmChunk(
      "submit-pin-picker",
      () => import("../components/common/submit/CoursePinPicker"),
    );
    warmChunk(
      "submit-confirmation",
      () => import("../components/common/submit/SubmitConfirmation"),
    );
    warmChunk(
      "submit-receipts",
      () => import("../components/common/submit/SubmitReceiptsSection"),
    );
  } else if (itemId === "inspector") {
    warmChunk("inspector", () => import("../components/inspector/InspectorBody"));
  } else if (itemId === "inspector-details") {
    warmChunk(
      "player-details",
      () => import("../components/inspector/PlayerDetails"),
    );
    warmChunk(
      "course-details",
      () => import("../components/inspector/CourseDetails"),
    );
  } else if (itemId === "lab" || itemId === "studio") {
    warmChunk("lab", () => import("../components/views/ASRVideoLabView"));
  } else if (itemId === "lab-timer") {
    warmChunk(
      "lab-timer",
      () => import("../components/views/video-lab/ASRStopwatchTool"),
    );
  } else if (itemId === "lab-compare") {
    warmChunk(
      "lab-compare",
      () => import("../components/views/video-lab/ASRCompareTool"),
    );
  } else if (itemId === "lab-checkpoints") {
    warmChunk(
      "lab-checkpoints",
      () => import("../components/views/ASRVideoAnnotator"),
    );
  } else if (itemId === "search") {
    warmChunk("search", () => import("../components/common/ASRGlobalSearch"));
  } else if (itemId === "video") {
    warmChunk("video", () => import("../components/common/ASRVideoModal"));
  } else if (itemId === "storycard") {
    warmChunk(
      "storycard",
      () => import("../components/common/StoryCardPreviewModal"),
    );
  }
}

/**
 * Gently warms lightweight core interactive modal chunks during post-LCP idle time on fast
 * online connections so going offline on an outdoor plaza never bricks `+ Submit` or clip playback.
 */
export function scheduleIdleCoreChunkWarmup(): () => void {
  if (typeof window === "undefined" || isUnbundledDevServer()) return () => {};
  const timers = new Set<number>();
  let cancelled = false;

  const startTimer = window.setTimeout(() => {
    timers.delete(startTimer);
    if (cancelled || isSlowConnection()) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;

    const queue = [
      "submit",
      "submit-subchunks",
      "video",
      "search",
      "inspector",
      "inspector-details",
      "storycard",
      "hof",
    ];
    queue.forEach((key, idx) => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        if (cancelled || isSlowConnection()) return;
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          return;
        }
        preloadRouteChunk(key);
      }, idx * 450);
      timers.add(id);
    });
  }, 2500);
  timers.add(startTimer);

  return () => {
    cancelled = true;
    timers.forEach((id) => window.clearTimeout(id));
    timers.clear();
  };
}

