/**
 * Cross-ecosystem sister-app URL builders and inbound UTM attribution forwarding.
 */
export const INBOUND_UTM_STORAGE_KEY = "asr_inbound_utm_v1";

const ALLOWED_UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
] as const;

const UTM_FORWARD_HOSTS = new Set([
  "apexmovement.co",
  "apexmovement.com",
  "shop.apexmovement.com",
  "apexdenver.com",
  "apexspeedrun.com",
  "apexskillrun.com",
  "apexparkourworld.com",
  "skool.com",
  "calendly.com",
  "substack.com",
]);

export const isUtmForwardHost = (rawUrl: string): boolean => {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return false;
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "ryanmford.github.io") {
      const cleanPath = parsed.pathname.replace(/\/+$/, "");
      return (
        cleanPath === "/apexparkourworld" ||
        cleanPath.startsWith("/apexparkourworld/")
      );
    }
    if (host === "substack.com" || host.endsWith(".substack.com")) {
      return true;
    }
    return UTM_FORWARD_HOSTS.has(host);
  } catch {
    return false;
  }
};

const SISTER_WEB_APP_ROOTS = [
  "https://apexmovement.co",
  "https://ryanmford.github.io/apexparkourworld",
  "https://apexspeedrun.com",
  "https://apexskillrun.com",
] as const;

export const isSisterWebAppUrl = (rawUrl: string): boolean => {
  if (!rawUrl) return false;
  try {
    const target = new URL(rawUrl);
    const targetHost = target.hostname.toLowerCase().replace(/^www\./, "");
    const targetPath = target.pathname.replace(/\/+$/, "");
    return SISTER_WEB_APP_ROOTS.some((root) => {
      const base = new URL(root);
      const baseHost = base.hostname.toLowerCase().replace(/^www\./, "");
      const basePath = base.pathname.replace(/\/+$/, "");
      if (targetHost !== baseHost) return false;
      if (!basePath) return true;
      return targetPath === basePath || targetPath.startsWith(`${basePath}/`);
    });
  } catch {
    return false;
  }
};

export const getStoredInboundUtms = (): Record<string, string> => {
  if (typeof sessionStorage === "undefined") return {};
  try {
    const raw = sessionStorage.getItem(INBOUND_UTM_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, string> = {};
    for (const key of ALLOWED_UTM_KEYS) {
      const val = parsed?.[key];
      if (typeof val === "string" && val.trim() && val.length <= 128) {
        clean[key] = val.trim();
      }
    }
    return clean;
  } catch {
    return {};
  }
};

export const captureInboundUtms = (
  rawSearch?: string,
): Record<string, string> | null => {
  const search =
    rawSearch !== undefined
      ? rawSearch
      : typeof window !== "undefined"
        ? window.location.search
        : "";
  if (!search) return null;
  try {
    const params = new URLSearchParams(search);
    const captured: Record<string, string> = {};
    for (const key of ALLOWED_UTM_KEYS) {
      const val = params.get(key)?.trim();
      if (val && val.length <= 128) {
        captured[key] = val;
      }
    }
    if (Object.keys(captured).length === 0) return null;
    const stored = getStoredInboundUtms();
    let merged: Record<string, string>;
    if (captured.utm_source) {
      merged =
        stored.utm_source === captured.utm_source
          ? { ...stored, ...captured }
          : { ...captured };
    } else {
      if (!stored.utm_source) return null;
      merged = { ...stored, ...captured };
    }
    if (typeof sessionStorage !== "undefined") {
      try {
        sessionStorage.setItem(INBOUND_UTM_STORAGE_KEY, JSON.stringify(merged));
      } catch {
        // Ignore restricted sessionStorage frames
      }
    }
    return merged;
  } catch {
    return null;
  }
};

export const forwardStoredUtms = (rawUrl: string): string => {
  if (!isUtmForwardHost(rawUrl)) return rawUrl;
  const stored = getStoredInboundUtms();
  if (!stored.utm_source) return rawUrl;
  try {
    const parsed = new URL(rawUrl);
    for (const key of ALLOWED_UTM_KEYS) {
      if (stored[key] && !parsed.searchParams.has(key)) {
        parsed.searchParams.set(key, stored[key]);
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
};

export const buildSisterAppUrl = (
  baseUrl: string,
  options?: { path?: string; theme?: "light" | "dark"; forwardUtms?: boolean },
): string => {
  const baseHashIdx = baseUrl.indexOf("#");
  const rawBase = baseHashIdx >= 0 ? baseUrl.slice(0, baseHashIdx) : baseUrl;
  let hashFragment = baseHashIdx >= 0 ? baseUrl.slice(baseHashIdx) : "";
  const trimmedBase = rawBase.replace(/\/+$/, "");

  let cleanPath = "";
  if (options?.path) {
    const pathHashIdx = options.path.indexOf("#");
    const rawPath =
      pathHashIdx >= 0 ? options.path.slice(0, pathHashIdx) : options.path;
    if (pathHashIdx >= 0) {
      hashFragment = options.path.slice(pathHashIdx);
    }
    const stripped = rawPath.replace(/^\/+/, "");
    cleanPath = stripped ? `/${stripped}` : "";
  }

  let url = `${trimmedBase}${cleanPath}`;
  if (options?.theme) {
    const sep = url.includes("?") ? "&" : "?";
    url = `${url}${sep}theme=${options.theme}`;
  }
  const full = `${url}${hashFragment}`;
  return options?.forwardUtms === false ? full : forwardStoredUtms(full);
};
