import { useCallback, useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { idbGet, idbRemove, idbSet } from "../lib/idb-cache";
import { CONFIG, createSlug, normalizeName, trackEvent } from "../lib/asr-utils";
import {
  hydrateSnapshot,
  hydrateDirectorySnapshot,
  isDirectorySnapshotWire,
  dehydrateSnapshot,
  extractWeeklyRunActivity,
  isDegradedSnapshotUpdate,
  type CompactSnapshotWire,
  type DirectorySnapshotWire,
  type PlayerDetailPayload,
  type CourseDetailPayload,
} from "../lib/asr-snapshot";
import { useAppStore } from "../store/useAppStore";
import { useDataStore, type ASRDataState } from "../store/useDataStore";
import type { ComputedASRState } from "../types";

export const WORKER_IDLE_TERMINATE_MS = 30_000;
let dataWorkerInstance: Worker | null = null;
let dataWorkerUnsupported = false;
let activeWorkerLeases = 0;
let workerIdleTimer: ReturnType<typeof setTimeout> | null = null;

function clearWorkerIdleTimer(): void {
  if (workerIdleTimer !== null) {
    clearTimeout(workerIdleTimer);
    workerIdleTimer = null;
  }
}

function scheduleWorkerIdleTermination(): void {
  clearWorkerIdleTimer();
  if (!dataWorkerInstance || activeWorkerLeases > 0) return;
  workerIdleTimer = setTimeout(() => {
    workerIdleTimer = null;
    if (activeWorkerLeases === 0 && dataWorkerInstance) {
      dataWorkerInstance.terminate();
      dataWorkerInstance = null;
    }
  }, WORKER_IDLE_TERMINATE_MS);
}

export function getDataWorker(): Worker | null {
  clearWorkerIdleTimer();
  if (dataWorkerInstance) {
    if (activeWorkerLeases === 0) {
      scheduleWorkerIdleTermination();
    }
    return dataWorkerInstance;
  }
  if (dataWorkerUnsupported || typeof Worker === "undefined") return null;
  try {
    dataWorkerInstance = new Worker(
      new URL("../workers/dataWorker", import.meta.url),
      { type: "module" },
    );
    if (activeWorkerLeases === 0) {
      scheduleWorkerIdleTermination();
    }
    return dataWorkerInstance;
  } catch {
    dataWorkerUnsupported = true;
    return null;
  }
}

export function retainDataWorker(): Worker | null {
  const worker = getDataWorker();
  if (!worker) return null;
  activeWorkerLeases += 1;
  clearWorkerIdleTimer();
  return worker;
}

export function releaseDataWorker(): void {
  activeWorkerLeases = Math.max(0, activeWorkerLeases - 1);
  if (activeWorkerLeases === 0) {
    scheduleWorkerIdleTermination();
  }
}

function waitForIdleSlot(timeoutMs = 1200): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  return new Promise((resolve) => {
    const win = window as Window & {
      requestIdleCallback?: (
        cb: () => void,
        opts?: { timeout: number },
      ) => number;
    };
    if (typeof win.requestIdleCallback === "function") {
      win.requestIdleCallback(() => resolve(), { timeout: timeoutMs });
    } else {
      window.setTimeout(resolve, Math.min(timeoutMs, 350));
    }
  });
}

// Keep instant static snapshots authoritative for 5m (matching SKILL-039/045 & APW-030)
// before running an idle-deferred 4-CSV Google Sheets delta check.
export const STATIC_SNAPSHOT_FRESH_MS = 5 * 60 * 1000;
export const LIVE_CSV_COOLDOWN_MS = 5 * 60 * 1000;
const LIVE_SYNC_STAMP_KEY = `${CONFIG.SNAPSHOT_KEY}_live_sync_ts`;
const RAW_CSV_HASH_KEY = `${CONFIG.SNAPSHOT_KEY}_raw_csv_hash_v1`;

function hashCsvBundle(
  rM: string | null,
  rF: string | null,
  rLive: string | null,
  rSet: string | null,
): string {
  const parts = [rM || "", rF || "", rLive || "", rSet || ""];
  let h = 2166136261 >>> 0;
  for (let p = 0; p < parts.length; p++) {
    const s = parts[p];
    h ^= s.length;
    h = Math.imul(h, 16777619) >>> 0;
    // Sample every ~4 chars on huge strings, full scan under 32KB, plus tail bytes
    const step = s.length > 32768 ? 3 : 1;
    for (let i = 0; i < s.length; i += step) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    const tailStart = Math.max(0, s.length - 128);
    for (let i = tailStart; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
  }
  return `${h.toString(36)}:${parts.map((x) => x.length).join(",")}`;
}

function readRawCsvHash(): string | null {
  try {
    return typeof localStorage !== "undefined"
      ? localStorage.getItem(RAW_CSV_HASH_KEY)
      : null;
  } catch {
    return null;
  }
}

function writeRawCsvHash(hash: string): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(RAW_CSV_HASH_KEY, hash);
    }
  } catch {
    // ignore storage quota or privacy mode errors
  }
}

function readLiveSyncStamp(): number {
  try {
    if (typeof localStorage === "undefined") return 0;
    const raw = Number(localStorage.getItem(LIVE_SYNC_STAMP_KEY) || 0);
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  } catch {
    return 0;
  }
}

function writeLiveSyncStamp(ts: number): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(LIVE_SYNC_STAMP_KEY, String(ts));
    }
  } catch {
    // ignore quota or privacy mode errors
  }
}

let workerRequestSeq = 0;

function runComputeInWorker(
  payload: {
    rM: string;
    rF: string;
    rLive: string;
    rSet: string;
    hasTotalError: boolean;
    hasPartialError: boolean;
  },
  timeoutMs = 15000,
): Promise<Partial<ASRDataState>> {
  const worker = retainDataWorker();
  if (!worker) {
    return import("../lib/asr-data-compute").then(
      ({ computeAllState }) =>
        computeAllState(payload) as unknown as Partial<ASRDataState>,
    );
  }

  const requestId = ++workerRequestSeq;
  return new Promise<Partial<ASRDataState>>((resolve, reject) => {
    let settled = false;
    let leaseReleased = false;

    const cleanup = () => {
      clearTimeout(timer);
      worker.removeEventListener("message", handleMessage);
      worker.removeEventListener("error", handleError);
      if (!leaseReleased) {
        leaseReleased = true;
        releaseDataWorker();
      }
    };

    const handleMessage = (e: MessageEvent) => {
      if (e.data?.requestId !== requestId) return;
      if (e.data.type === "COMPUTE_ALL_READY") {
        settled = true;
        cleanup();
        resolve(e.data.payload as Partial<ASRDataState>);
      } else if (e.data.type === "COMPUTE_ERROR") {
        settled = true;
        cleanup();
        reject(new Error(e.data.error || "Worker compute failed"));
      }
    };

    const handleError = (err: ErrorEvent) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(err.message || "Worker execution error"));
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("Worker compute timed out"));
    }, timeoutMs);

    worker.addEventListener("message", handleMessage);
    worker.addEventListener("error", handleError);
    worker.postMessage({
      type: "PROCESS_AND_COMPUTE",
      requestId,
      payload,
    });
  });
}

const IS_STATIC_DEPLOY = import.meta.env.VITE_STATIC_DEPLOY === "true";
const DETAIL_CACHE_KEY = "asr_speed_entity_detail_cache_v1";
const MAX_DETAIL_CACHE_ITEMS = 40;
const PREFETCH_DEBOUNCE_MS = 130;
const MAX_CONCURRENT_PREFETCH = 2;
const VISIBILITY_THROTTLE_MS = 90 * 1000;

let snapshotEndpointUnavailable = IS_STATIC_DEPLOY;
let activePrefetchCount = 0;

interface DetailCacheEntry<T> {
  snapshotStamp: number;
  payload: T;
  touchedAt: number;
}

const ETAG_HINT_STORAGE_KEY = `${CONFIG.SNAPSHOT_KEY}_etag_hint`;
const inFlightDetailPromises = new Map<string, Promise<boolean>>();
const prefetchTimers = new Map<string, ReturnType<typeof setTimeout>>();
const inMemoryPlayerDetails = new Map<string, PlayerDetailPayload>();
const inMemoryCourseDetails = new Map<string, CourseDetailPayload>();
let inMemoryDetailStamp = 0;

function syncInMemoryDetailStamp(): void {
  const currentStamp = Number(useDataStore.getState().lastUpdated || 0);
  if (
    currentStamp > 0 &&
    inMemoryDetailStamp > 0 &&
    currentStamp !== inMemoryDetailStamp
  ) {
    inMemoryPlayerDetails.clear();
    inMemoryCourseDetails.clear();
  }
  if (currentStamp > 0) {
    inMemoryDetailStamp = currentStamp;
  }
}

function getNormalizedBaseUrl(): string {
  const baseUrl = import.meta.env.BASE_URL || "/";
  return baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
}

let primedDirectoryPromise: Promise<DirectorySnapshotWire | null> | null = null;

/**
 * Returns true when the active route is a standalone local Video Lab session
 * (`/lab`, `/lab?tool=timer`, `/lab?tool=compare`) that requires zero leaderboard
 * data, saving 40-90 MB of mobile JS heap & Worker RAM during 4K video editing.
 */
export function shouldDeferMasterDataOnVideoLabRoute(
  pathname: string,
  search = "",
  baseUrl = "/",
): boolean {
  const normBase =
    baseUrl && baseUrl !== "/" ? baseUrl.replace(/\/+$/, "") : "";
  let cleanPath = (pathname || "/").trim();
  if (normBase && cleanPath.startsWith(normBase)) {
    cleanPath = cleanPath.slice(normBase.length) || "/";
  }
  cleanPath = cleanPath.replace(/\/+$/, "").toLowerCase() || "/";
  if (cleanPath !== "/lab" && cleanPath !== "/studio") {
    return false;
  }
  const params = new URLSearchParams(search || "");
  const rawTool = (params.get("tool") || "").trim().toLowerCase();
  if (
    rawTool === "checkpoints" ||
    rawTool === "rules" ||
    rawTool === "annotator" ||
    (params.get("course") || "").trim().length > 0 ||
    (params.get("draft") || "").trim().length > 0
  ) {
    return false;
  }
  return true;
}

/**
 * Starts the lean directory snapshot network request before React mounts on cold boot
 * (skipped automatically when a local ETag hint indicates warm IndexedDB cache).
 */
export function primeInitialSnapshotFetch(): void {
  if (typeof window === "undefined" || primedDirectoryPromise) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  try {
    if (localStorage.getItem(ETAG_HINT_STORAGE_KEY)) {
      return;
    }
  } catch {
    // Proceed with priming if localStorage is unavailable
  }

  const isStaticDirUrl = snapshotEndpointUnavailable;
  const targetUrl = !isStaticDirUrl
    ? `/api/snapshot?mode=directory&v=${encodeURIComponent(CONFIG.SNAPSHOT_KEY)}`
    : `${getNormalizedBaseUrl()}snapshot-directory.json`;

  primedDirectoryPromise = fetch(targetUrl, {
    headers: { Accept: "application/json" },
    cache: isStaticDirUrl ? "default" : "no-cache",
  })
    .then(async (res) => {
      const ct = res.headers.get("content-type") || "";
      if (res.ok && ct.includes("application/json")) {
        const json = await res.json();
        return isDirectorySnapshotWire(json) ? json : null;
      }
      if (!IS_STATIC_DEPLOY && (res.status === 404 || !ct.includes("application/json"))) {
        snapshotEndpointUnavailable = true;
      }
      return null;
    })
    .catch(() => null);
}

const SAFE_PRIME_SLUG_REGEX = /^[a-z0-9][a-z0-9-]{0,99}$/i;
let hasPrimedInitialEntity = false;

/**
 * Starts the deep-linked Player/Setter or Course detail JSON fetch in `main.tsx`
 * in parallel with `snapshot-directory.json` and React mount, eliminating a sequential RTT.
 */
export function primeInitialEntityDetailFetch(
  target: { kind: "player" | "course"; slug: string } | null,
): void {
  if (
    !target ||
    hasPrimedInitialEntity ||
    typeof window === "undefined" ||
    typeof fetch !== "function"
  ) {
    return;
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return;
  }
  try {
    if (!IS_STATIC_DEPLOY && localStorage.getItem(ETAG_HINT_STORAGE_KEY)) {
      return;
    }
  } catch {
    // Proceed with priming if localStorage is unavailable
  }
  const cleanSlug = createSlug(target.slug) || normalizeName(target.slug);
  if (!cleanSlug || !SAFE_PRIME_SLUG_REGEX.test(cleanSlug)) {
    return;
  }
  hasPrimedInitialEntity = true;
  if (target.kind === "player") {
    void fetchPlayerDetail(cleanSlug);
  } else {
    void fetchCourseDetail(cleanSlug);
  }
}

function consumePrimedDirectoryPromise(): Promise<DirectorySnapshotWire | null> | null {
  const pending = primedDirectoryPromise;
  primedDirectoryPromise = null;
  return pending;
}

async function readDetailCache<T>(cacheKey: string): Promise<T | null> {
  try {
    const store = (await idbGet<Record<string, DetailCacheEntry<T>>>(
      DETAIL_CACHE_KEY,
    )) as Record<string, DetailCacheEntry<T>> | null;
    if (!store || !store[cacheKey]) return null;
    const entry = store[cacheKey];
    const currentStamp = Number(useDataStore.getState().lastUpdated || 0);
    if (
      currentStamp > 0 &&
      entry.snapshotStamp > 0 &&
      entry.snapshotStamp !== currentStamp
    ) {
      return null;
    }
    entry.touchedAt = Date.now();
    idbSet(DETAIL_CACHE_KEY, store).catch(() => {});
    return entry.payload;
  } catch {
    return null;
  }
}

async function writeDetailCache<T>(cacheKey: string, payload: T): Promise<void> {
  try {
    const store =
      ((await idbGet<Record<string, DetailCacheEntry<T>>>(
        DETAIL_CACHE_KEY,
      )) as Record<string, DetailCacheEntry<T>> | null) || {};
    const snapshotStamp = Number(useDataStore.getState().lastUpdated || 0);
    store[cacheKey] = {
      snapshotStamp,
      payload,
      touchedAt: Date.now(),
    };
    const keys = Object.keys(store);
    if (keys.length > MAX_DETAIL_CACHE_ITEMS) {
      keys
        .sort((a, b) => (store[a]?.touchedAt || 0) - (store[b]?.touchedAt || 0))
        .slice(0, keys.length - MAX_DETAIL_CACHE_ITEMS)
        .forEach((oldKey) => {
          delete store[oldKey];
        });
    }
    await idbSet(DETAIL_CACHE_KEY, store);
  } catch {
    // Ignore IndexedDB quota errors
  }
}

async function loadPlayerDetailInternal(
  slugOrKey: string,
  warmOnly: boolean,
): Promise<boolean> {
  const raw = String(slugOrKey || "").trim();
  if (!raw) return false;
  const normKey = normalizeName(raw);
  const store = useDataStore.getState();
  if (store.snapshotKind === "full" || store.hydratedPlayers[normKey]) {
    return true;
  }

  syncInMemoryDetailStamp();
  const staged = inMemoryPlayerDetails.get(normKey);
  if (staged && staged.pKey) {
    if (!warmOnly) {
      useDataStore.getState().hydratePlayerDetail(staged);
    }
    return true;
  }

  const slug = createSlug(raw);
  const cacheKey = `player:${slug}`;
  const existing = inFlightDetailPromises.get(cacheKey);
  if (existing) {
    const ok = await existing;
    if (ok && !warmOnly) {
      const freshStaged = inMemoryPlayerDetails.get(normKey);
      if (freshStaged && !useDataStore.getState().hydratedPlayers[normKey]) {
        useDataStore.getState().hydratePlayerDetail(freshStaged);
      }
    }
    return ok;
  }

  const task = (async () => {
    try {
      const cached = await readDetailCache<PlayerDetailPayload>(cacheKey);
      if (cached && cached.pKey) {
        inMemoryPlayerDetails.set(normalizeName(cached.pKey), cached);
        inMemoryPlayerDetails.set(normKey, cached);
        if (!warmOnly) {
          useDataStore.getState().hydratePlayerDetail(cached);
        }
        return true;
      }

      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        return false;
      }

      const urls: string[] = [];
      if (!snapshotEndpointUnavailable) {
        urls.push(`/api/players/${encodeURIComponent(slug)}`);
      }
      if (import.meta.env.PROD || IS_STATIC_DEPLOY) {
        urls.push(
          `${getNormalizedBaseUrl()}data/players/${encodeURIComponent(slug)}.json`,
        );
      }

        for (const url of urls) {
        try {
          const isStaticDetail = url.endsWith(".json");
          const res = await fetch(url, {
            headers: { Accept: "application/json" },
            cache: isStaticDetail ? "default" : "no-cache",
          });
          const ct = res.headers.get("content-type") || "";
          if (res.ok && ct.includes("application/json")) {
            const payload = (await res.json()) as PlayerDetailPayload;
            if (payload && payload.pKey) {
              inMemoryPlayerDetails.set(normalizeName(payload.pKey), payload);
              inMemoryPlayerDetails.set(normKey, payload);
              if (!warmOnly) {
                useDataStore.getState().hydratePlayerDetail(payload);
              }
              writeDetailCache(cacheKey, payload).catch(() => {});
              return true;
            }
          }
        } catch {
          // Try next endpoint
        }
      }
      return false;
    } finally {
      inFlightDetailPromises.delete(cacheKey);
    }
  })();

  inFlightDetailPromises.set(cacheKey, task);
  return task;
}

export async function fetchPlayerDetail(slugOrKey: string): Promise<boolean> {
  return loadPlayerDetailInternal(slugOrKey, false);
}

async function loadCourseDetailInternal(
  slugOrName: string,
  warmOnly: boolean,
): Promise<boolean> {
  const raw = String(slugOrName || "").trim();
  if (!raw) return false;
  const upperName = raw.toUpperCase();
  const store = useDataStore.getState();
  if (store.snapshotKind === "full" || store.hydratedCourses[upperName]) {
    return true;
  }

  syncInMemoryDetailStamp();
  const slug = createSlug(raw);
  const staged =
    inMemoryCourseDetails.get(upperName) || inMemoryCourseDetails.get(slug);
  if (staged && staged.courseName) {
    if (!warmOnly) {
      useDataStore.getState().hydrateCourseDetail(staged);
    }
    return true;
  }

  const cacheKey = `course:${slug}`;
  const existing = inFlightDetailPromises.get(cacheKey);
  if (existing) {
    const ok = await existing;
    if (ok && !warmOnly) {
      const freshStaged =
        inMemoryCourseDetails.get(upperName) || inMemoryCourseDetails.get(slug);
      if (
        freshStaged &&
        !useDataStore.getState().hydratedCourses[freshStaged.courseName.toUpperCase()]
      ) {
        useDataStore.getState().hydrateCourseDetail(freshStaged);
      }
    }
    return ok;
  }

  const task = (async () => {
    try {
      const cached = await readDetailCache<CourseDetailPayload>(cacheKey);
      if (cached && cached.courseName) {
        inMemoryCourseDetails.set(cached.courseName.toUpperCase(), cached);
        inMemoryCourseDetails.set(slug, cached);
        if (!warmOnly) {
          useDataStore.getState().hydrateCourseDetail(cached);
        }
        return true;
      }

      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        return false;
      }

      const urls: string[] = [];
      if (!snapshotEndpointUnavailable) {
        urls.push(`/api/courses/${encodeURIComponent(slug)}`);
      }
      if (import.meta.env.PROD || IS_STATIC_DEPLOY) {
        urls.push(
          `${getNormalizedBaseUrl()}data/courses/${encodeURIComponent(slug)}.json`,
        );
      }

      for (const url of urls) {
        try {
          const isStaticDetail = url.endsWith(".json");
          const res = await fetch(url, {
            headers: { Accept: "application/json" },
            cache: isStaticDetail ? "default" : "no-cache",
          });
          const ct = res.headers.get("content-type") || "";
          if (res.ok && ct.includes("application/json")) {
            const payload = (await res.json()) as CourseDetailPayload;
            if (payload && payload.courseName) {
              inMemoryCourseDetails.set(payload.courseName.toUpperCase(), payload);
              inMemoryCourseDetails.set(slug, payload);
              if (!warmOnly) {
                useDataStore.getState().hydrateCourseDetail(payload);
              }
              writeDetailCache(cacheKey, payload).catch(() => {});
              return true;
            }
          }
        } catch {
          // Try next endpoint
        }
      }
      return false;
    } finally {
      inFlightDetailPromises.delete(cacheKey);
    }
  })();

  inFlightDetailPromises.set(cacheKey, task);
  return task;
}

export async function fetchCourseDetail(slugOrName: string): Promise<boolean> {
  return loadCourseDetailInternal(slugOrName, false);
}

export function prefetchPlayerDetail(slugOrKey: string): void {
  const raw = String(slugOrKey || "").trim();
  if (!raw) return;
  const normKey = normalizeName(raw);
  const store = useDataStore.getState();
  if (
    store.snapshotKind === "full" ||
    store.hydratedPlayers[normKey] ||
    inMemoryPlayerDetails.has(normKey)
  ) {
    return;
  }

  const timerKey = `p:${normKey}`;
  if (prefetchTimers.has(timerKey)) return;

  const timer = setTimeout(() => {
    prefetchTimers.delete(timerKey);
    if (activePrefetchCount >= MAX_CONCURRENT_PREFETCH) return;
    activePrefetchCount += 1;
    loadPlayerDetailInternal(raw, true).finally(() => {
      activePrefetchCount = Math.max(0, activePrefetchCount - 1);
    });
  }, PREFETCH_DEBOUNCE_MS);
  prefetchTimers.set(timerKey, timer);
}

export function cancelPrefetchPlayerDetail(slugOrKey: string): void {
  const normKey = normalizeName(String(slugOrKey || ""));
  const timerKey = `p:${normKey}`;
  const timer = prefetchTimers.get(timerKey);
  if (timer) {
    clearTimeout(timer);
    prefetchTimers.delete(timerKey);
  }
}

export function prefetchCourseDetail(slugOrName: string): void {
  const raw = String(slugOrName || "").trim();
  if (!raw) return;
  const upperName = raw.toUpperCase();
  const store = useDataStore.getState();
  if (
    store.snapshotKind === "full" ||
    store.hydratedCourses[upperName] ||
    inMemoryCourseDetails.has(upperName)
  ) {
    return;
  }

  const timerKey = `c:${upperName}`;
  if (prefetchTimers.has(timerKey)) return;

  const timer = setTimeout(() => {
    prefetchTimers.delete(timerKey);
    if (activePrefetchCount >= MAX_CONCURRENT_PREFETCH) return;
    activePrefetchCount += 1;
    loadCourseDetailInternal(raw, true).finally(() => {
      activePrefetchCount = Math.max(0, activePrefetchCount - 1);
    });
  }, PREFETCH_DEBOUNCE_MS);
  prefetchTimers.set(timerKey, timer);
}

export function cancelPrefetchCourseDetail(slugOrName: string): void {
  const upperName = String(slugOrName || "").trim().toUpperCase();
  const timerKey = `c:${upperName}`;
  const timer = prefetchTimers.get(timerKey);
  if (timer) {
    clearTimeout(timer);
    prefetchTimers.delete(timerKey);
  }
}

let promoteFullInFlightPromise: Promise<boolean> | null = null;

/**
 * Immediately promotes a cold-start `"directory"` snapshot to the `"full"` snapshot
 * (without waiting for the idle background timer) when a feature requires complete
 * cross-course leaderboards or season-scoped performances (e.g., `2026` H2H or Time Simulator).
 */
export function promoteToFullSnapshot(): Promise<boolean> {
  if (useDataStore.getState().snapshotKind === "full") {
    return Promise.resolve(true);
  }
  if (promoteFullInFlightPromise) {
    return promoteFullInFlightPromise;
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return Promise.resolve(false);
  }

  const ETAG_KEY = `${CONFIG.SNAPSHOT_KEY}_etag`;
  const task = (async () => {
    try {
      if (!snapshotEndpointUnavailable) {
        try {
          const snapRes = await fetch(
            `/api/snapshot?v=${encodeURIComponent(CONFIG.SNAPSHOT_KEY)}`,
            { headers: { Accept: "application/json" }, cache: "no-cache" },
          );
          const ct = snapRes.headers.get("content-type") || "";
          if (snapRes.ok && ct.includes("application/json")) {
            const payload = (await snapRes.json()) as
              | CompactSnapshotWire
              | ComputedASRState;
            if (payload && Array.isArray(payload.masterCourseList)) {
              const nextEtag = snapRes.headers.get("etag");
              const hydrated = hydrateSnapshot(payload);
              useDataStore.getState().setData({
                ...hydrated,
                snapshotKind: "full",
                isLoading: false,
              });
              useDataStore
                .getState()
                .setFetchStatus({ isLoading: false, isSyncing: false, hasError: false });
              idbSet(CONFIG.SNAPSHOT_KEY, payload).catch(() => {});
              if (nextEtag) {
                idbSet(ETAG_KEY, nextEtag).catch(() => {});
                try {
                  localStorage.setItem(ETAG_HINT_STORAGE_KEY, nextEtag);
                } catch {
                  // ignore quota errors
                }
              }
              return true;
            }
          } else if (snapRes.status === 404 || !ct.includes("application/json")) {
            snapshotEndpointUnavailable = true;
          }
        } catch {
          // Fall through to static snapshot fallback
        }
      }

      if (import.meta.env.PROD || IS_STATIC_DEPLOY) {
        try {
          const staticRes = await fetch(
            `${getNormalizedBaseUrl()}snapshot.json`,
            { headers: { Accept: "application/json" }, cache: "default" },
          );
          const staticCt = staticRes.headers.get("content-type") || "";
          if (staticRes.ok && staticCt.includes("application/json")) {
            const staticPayload = (await staticRes.json()) as
              | CompactSnapshotWire
              | ComputedASRState;
            if (staticPayload && Array.isArray(staticPayload.masterCourseList)) {
              const hydrated = hydrateSnapshot(staticPayload);
              useDataStore.getState().setData({
                ...hydrated,
                snapshotKind: "full",
                isLoading: false,
              });
              useDataStore
                .getState()
                .setFetchStatus({ isLoading: false, isSyncing: false, hasError: false });
              idbSet(CONFIG.SNAPSHOT_KEY, staticPayload).catch(() => {});
              return true;
            }
          }
        } catch {
          // Ignore static fetch errors
        }
      }

      return useDataStore.getState().snapshotKind === "full";
    } finally {
      promoteFullInFlightPromise = null;
    }
  })();

  promoteFullInFlightPromise = task;
  return task;
}

export const useFetchASRData = () => {
  const location = useLocation();
  const isSearchOpen = useAppStore((s) => s.isSearchOpen);
  const isSubmitModalOpen = useAppStore((s) => Boolean(s.isSubmitModalOpen));
  const setData = useDataStore((s) => s.setData);
  const setFetchStatus = useDataStore((s) => s.setFetchStatus);
  const refreshTrigger = useDataStore((s) => s.refreshTrigger);
  const lastSyncAtRef = useRef<number>(0);
  const inFlightRef = useRef<boolean>(false);
  const hasStartedInitialFetchRef = useRef<boolean>(false);

  const shouldDeferMasterData =
    shouldDeferMasterDataOnVideoLabRoute(
      location.pathname,
      location.search,
      import.meta.env.BASE_URL,
    ) &&
    !isSearchOpen &&
    !isSubmitModalOpen;

  const fetchData = useCallback(
    async (isInitialFetch: boolean = true, forceLiveSync: boolean = false) => {
      if (inFlightRef.current && !isInitialFetch && !forceLiveSync) return;
      inFlightRef.current = true;
      setFetchStatus({ isSyncing: true, hasError: false });

      const LEGACY_RAW_CSV_KEY = `${CONFIG.SNAPSHOT_KEY}_raw_csvs`;
      const ETAG_KEY = `${CONFIG.SNAPSHOT_KEY}_etag`;
      let restored = useDataStore.getState().masterCourseList.length > 0;
      let restoredFromLocalCache = restored;

      if (isInitialFetch) {
        // Reclaim legacy multi-MB raw CSV IndexedDB entry lazily in background
        idbRemove(LEGACY_RAW_CSV_KEY).catch(() => {});

        // Stage 1: IndexedDB precomputed snapshot (directory, compact, or full)
        if (!restored) {
          try {
            const cachedSnap = await idbGet<
              DirectorySnapshotWire | CompactSnapshotWire | ComputedASRState
            >(CONFIG.SNAPSHOT_KEY);
            if (isDirectorySnapshotWire(cachedSnap)) {
              const hydrated = hydrateDirectorySnapshot(cachedSnap);
              setData({
                ...hydrated,
                snapshotKind: "directory",
                isLoading: false,
              });
              restored = true;
              restoredFromLocalCache = true;
            } else if (cachedSnap && Array.isArray(cachedSnap.masterCourseList)) {
              const hydrated = hydrateSnapshot(cachedSnap);
              setData({
                ...hydrated,
                snapshotKind: "full",
                isLoading: false,
              });
              restored = true;
              restoredFromLocalCache = true;
            }
          } catch (e) {
            console.warn("Failed to retrieve snapshot from IndexedDB:", e);
          }
        }

        if (!restored) {
          // IndexedDB was cold or evicted by browser storage pressure: purge any stale localStorage ETag hint
          // so subsequent cold boots still prime snapshot-directory.json & deep-linked entity JSON in main.tsx.
          try {
            localStorage.removeItem(ETAG_HINT_STORAGE_KEY);
          } catch {
            // ignore storage errors
          }
          idbRemove(ETAG_KEY).catch(() => {});
          setFetchStatus({ isLoading: true });
        } else {
          setFetchStatus({ isLoading: false, isSyncing: true });
        }
      }

      // If offline and already hydrated, exit cleanly without failing
      if (
        typeof navigator !== "undefined" &&
        navigator.onLine === false &&
        (restored || useDataStore.getState().masterCourseList.length > 0)
      ) {
        setFetchStatus({ isLoading: false, isSyncing: false });
        inFlightRef.current = false;
        return;
      }

      try {
        // Stage 3a: Fast path via Express /api/snapshot with ETag validation
        // Cold load boots from lightweight ?mode=directory first, then upgrades to full in background
        let snapshotHandled = false;
        if (!snapshotEndpointUnavailable) {
          try {
            let hydratedDirectoryThisTurn = false;
            if (!restored && isInitialFetch) {
              const primedDir = await consumePrimedDirectoryPromise();
              if (primedDir) {
                const hydrated = hydrateDirectorySnapshot(primedDir);
                setData({
                  ...hydrated,
                  snapshotKind: "directory",
                  isLoading: false,
                });
                restored = true;
                hydratedDirectoryThisTurn = true;
              } else if (!snapshotEndpointUnavailable) {
                const dirRes = await fetch(
                  `/api/snapshot?mode=directory&v=${encodeURIComponent(CONFIG.SNAPSHOT_KEY)}`,
                  { headers: { Accept: "application/json" }, cache: "no-cache" },
                );
                const dirCt = dirRes.headers.get("content-type") || "";
                if (dirRes.ok && dirCt.includes("application/json")) {
                  const dirPayload = await dirRes.json();
                  if (isDirectorySnapshotWire(dirPayload)) {
                    const hydrated = hydrateDirectorySnapshot(dirPayload);
                    setData({
                      ...hydrated,
                      snapshotKind: "directory",
                      isLoading: false,
                    });
                    restored = true;
                    hydratedDirectoryThisTurn = true;
                  }
                } else if (dirRes.status === 404 || !dirCt.includes("application/json")) {
                  snapshotEndpointUnavailable = true;
                }
              }
            }

            if (!snapshotEndpointUnavailable) {
              if (hydratedDirectoryThisTurn) {
                await waitForIdleSlot(1200);
              }
              const savedEtag =
                (restored && useDataStore.getState().snapshotKind === "full") ||
                !isInitialFetch
                  ? await idbGet<string>(ETAG_KEY)
                  : null;
              const headers: Record<string, string> = {};
              if (savedEtag) {
                headers["If-None-Match"] = savedEtag;
              }
              const snapRes = await fetch(
                `/api/snapshot?v=${encodeURIComponent(CONFIG.SNAPSHOT_KEY)}`,
                { headers, cache: "no-cache" },
              );
              const contentType = snapRes.headers.get("content-type") || "";
              if (snapRes.status === 304) {
                lastSyncAtRef.current = Date.now();
                setFetchStatus({
                  isLoading: false,
                  isSyncing: false,
                  hasError: false,
                });
                snapshotHandled = true;
              } else if (snapRes.ok && contentType.includes("application/json")) {
                const snapPayload = (await snapRes.json()) as
                  | CompactSnapshotWire
                  | ComputedASRState;
                if (snapPayload && Array.isArray(snapPayload.masterCourseList)) {
                  const nextEtag = snapRes.headers.get("etag");
                  const hydrated = hydrateSnapshot(snapPayload);
                  setData({
                    ...hydrated,
                    snapshotKind: "full",
                    isLoading: false,
                  });
                  setFetchStatus({ isSyncing: false, hasError: false });
                  lastSyncAtRef.current = Date.now();
                  snapshotHandled = true;
                  try {
                    await idbSet(CONFIG.SNAPSHOT_KEY, snapPayload);
                    if (nextEtag) {
                      await idbSet(ETAG_KEY, nextEtag);
                      try {
                        localStorage.setItem(ETAG_HINT_STORAGE_KEY, nextEtag);
                      } catch {
                        // ignore localStorage quota errors
                      }
                    }
                  } catch (storageError) {
                    console.warn(
                      "Could not write snapshot cache to IndexedDB.",
                      storageError,
                    );
                  }
                }
              } else if (
                snapRes.status === 404 ||
                !contentType.includes("application/json")
              ) {
                snapshotEndpointUnavailable = true;
              }
            }
          } catch {
            // Static deploy or offline: gracefully fall back to static snapshot or direct Sheets CSVs
          }
        }

        if (snapshotHandled) {
          return;
        }

        // Stage 3b: Prebuilt static snapshot-directory.json -> snapshot.json fast-path (GitHub Pages / static builds)
        let staticFullGeneratedAt = 0;
        let hydratedStaticFull = false;
        if (import.meta.env.PROD || IS_STATIC_DEPLOY) {
          const normalizedBase = getNormalizedBaseUrl();
          let hydratedStaticDir = false;
          if (!restored && isInitialFetch) {
            const primedStaticDir = await consumePrimedDirectoryPromise();
            if (primedStaticDir) {
              const hydrated = hydrateDirectorySnapshot(primedStaticDir);
              setData({
                ...hydrated,
                snapshotKind: "directory",
                isLoading: false,
              });
              setFetchStatus({
                isLoading: false,
                isSyncing: true,
                hasError: false,
              });
              restored = true;
              hydratedStaticDir = true;
            }
          }
          for (const filename of ["snapshot-directory.json", "snapshot.json"]) {
            if (
              filename === "snapshot-directory.json" &&
              (restored || useDataStore.getState().snapshotKind === "full")
            ) {
              continue;
            }
            if (filename === "snapshot.json" && hydratedStaticDir) {
              await waitForIdleSlot(1200);
            }
            try {
              const staticRes = await fetch(`${normalizedBase}${filename}`, {
                headers: { Accept: "application/json" },
                cache: "default",
              });
              const staticCt = staticRes.headers.get("content-type") || "";
              if (staticRes.ok && staticCt.includes("application/json")) {
                const staticPayload = await staticRes.json();
                if (isDirectorySnapshotWire(staticPayload)) {
                  const hydrated = hydrateDirectorySnapshot(staticPayload);
                  setData({
                    ...hydrated,
                    snapshotKind: "directory",
                    isLoading: false,
                  });
                  setFetchStatus({
                    isLoading: false,
                    isSyncing: true,
                    hasError: false,
                  });
                  restored = true;
                  hydratedStaticDir = true;
                } else if (
                  staticPayload &&
                  Array.isArray(staticPayload.masterCourseList)
                ) {
                  staticFullGeneratedAt = Number(
                    (staticPayload as { generatedAt?: number }).generatedAt ||
                      (staticPayload as { lastUpdated?: number }).lastUpdated ||
                      0,
                  );
                  hydratedStaticFull = true;
                  const currentStore = useDataStore.getState();
                  const currentTs = Math.max(
                    Number(currentStore.lastUpdated || 0),
                    restoredFromLocalCache ? readLiveSyncStamp() : 0,
                  );
                  const shouldApplyStaticFull =
                    !restored ||
                    currentStore.snapshotKind !== "full" ||
                    (staticFullGeneratedAt > 0 &&
                      staticFullGeneratedAt > currentTs);
                  if (shouldApplyStaticFull) {
                    const hydrated = hydrateSnapshot(staticPayload);
                    setData({
                      ...hydrated,
                      snapshotKind: "full",
                      isLoading: false,
                    });
                    restored = true;
                    try {
                      await idbSet(CONFIG.SNAPSHOT_KEY, staticPayload);
                      try {
                        localStorage.setItem(
                          ETAG_HINT_STORAGE_KEY,
                          `static-${staticFullGeneratedAt || Date.now()}`,
                        );
                      } catch {
                        // ignore localStorage quota errors
                      }
                    } catch {
                      // Ignore IndexedDB quota errors
                    }
                  }
                  setFetchStatus({
                    isLoading: false,
                    isSyncing: false,
                    hasError: false,
                  });
                  lastSyncAtRef.current = Date.now();
                }
              }
            } catch {
              // Static snapshot unavailable; continue to next source
            }
          }
        }

        // Gate Stage 4 direct 4-CSV Google Sheets download across BOTH initial boot and background
        // visibility/interval polls unless explicitly forced via refreshTrigger.
        if (!forceLiveSync && (hydratedStaticFull || useDataStore.getState().snapshotKind === "full")) {
          const now = Date.now();
          const lastLiveCsvSync = readLiveSyncStamp();
          const freshestSnapTs = Math.max(
            staticFullGeneratedAt,
            Number(useDataStore.getState().lastUpdated || 0),
          );
          const recentlyLiveSynced =
            lastLiveCsvSync > 0 && now - lastLiveCsvSync < LIVE_CSV_COOLDOWN_MS;
          const staticIsFresh =
            freshestSnapTs > 0 && now - freshestSnapTs < STATIC_SNAPSHOT_FRESH_MS;
          if (recentlyLiveSynced || staticIsFresh) {
            lastSyncAtRef.current = now;
            setFetchStatus({
              isLoading: false,
              isSyncing: false,
              hasError: false,
            });
            return;
          }
        }

        // Yield an idle slot when UI is already painted on initial boot so hero video & Mapbox have priority
        if (isInitialFetch && restored) {
          await waitForIdleSlot(1200);
        }

        // Stage 4: Direct 4-CSV fetch + Web Worker compute (live sheet freshness)
        const { fetchGoogleSheetCSV } = await import("../lib/asr-data");
        const safeFetch = async (gid: string, retries: number = 2) => {
          for (let i = 0; i <= retries; i++) {
            try {
              return await fetchGoogleSheetCSV(CONFIG.SPREADSHEET_ID, gid);
            } catch (e) {
              if (i === retries) {
                console.error(`Final fetch failure for sheet ${gid}:`, e);
                return null;
              }
              await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
            }
          }
          return null;
        };

        const [rM, rF, rLive, rSet] = await Promise.all([
          safeFetch(CONFIG.SHEET_GIDS.MENS),
          safeFetch(CONFIG.SHEET_GIDS.WOMENS),
          safeFetch(CONFIG.SHEET_GIDS.LIVE),
          safeFetch(CONFIG.SHEET_GIDS.SETS),
        ]);

        const hasTotalError = rM === null && rF === null && rLive === null;
        const hasPartialError =
          !hasTotalError &&
          (rM === null || rF === null || rLive === null || rSet === null);

        if (hasTotalError && !isInitialFetch) {
          setFetchStatus({ isSyncing: false, hasError: true });
          return;
        }

        if (!hasTotalError) {
          const nextHash = hashCsvBundle(rM, rF, rLive, rSet);
          const prevHash = readRawCsvHash();
          if (
            prevHash &&
            prevHash === nextHash &&
            useDataStore.getState().snapshotKind === "full"
          ) {
            const syncedAt = Date.now();
            lastSyncAtRef.current = syncedAt;
            writeLiveSyncStamp(syncedAt);
            setFetchStatus({ isLoading: false, isSyncing: false });
            return;
          }
          writeRawCsvHash(nextHash);
        }

        let resultingData: Partial<ASRDataState>;
        try {
          resultingData = await runComputeInWorker({
            rM: rM || "",
            rF: rF || "",
            rLive: rLive || "",
            rSet: rSet || "",
            hasTotalError,
            hasPartialError,
          });
        } catch (workerErr) {
          console.warn(
            "Worker failed, falling back to main-thread compute:",
            workerErr,
          );
          const { computeAllState } = await import("../lib/asr-data-compute");
          resultingData = computeAllState({
            rM: rM || "",
            rF: rF || "",
            rLive: rLive || "",
            rSet: rSet || "",
            hasTotalError,
            hasPartialError,
          }) as unknown as Partial<ASRDataState>;
        }

        const prevState = useDataStore.getState();
        const prevSnapshot =
          prevState.snapshotKind !== "none"
            ? (prevState as unknown as Partial<ComputedASRState>)
            : null;
        const guard = isDegradedSnapshotUpdate(
          prevSnapshot,
          resultingData as unknown as Partial<ComputedASRState>,
        );
        if (guard.degraded && prevSnapshot) {
          console.warn("Rejected degraded live sheet update:", guard.reason);
          setFetchStatus({ isLoading: false, isSyncing: false });
          return;
        }

        const weeklyRunActivity = extractWeeklyRunActivity(
          resultingData as unknown as ComputedASRState,
        );

        setData({
          ...resultingData,
          weeklyRunActivity,
          snapshotKind: "full",
          isLoading: false,
        });
        setFetchStatus({ isSyncing: false });
        const syncedAt = Date.now();
        lastSyncAtRef.current = syncedAt;
        writeLiveSyncStamp(syncedAt);

        try {
          const compact = dehydrateSnapshot({
            ...(resultingData as unknown as ComputedASRState),
            weeklyRunActivity,
          });
          await idbSet(CONFIG.SNAPSHOT_KEY, compact);
        } catch (storageError) {
          console.warn("Could not write cache to IndexedDB.", storageError);
        }
      } catch (e: unknown) {
        const errorMessage = e instanceof Error ? e.message : "Unknown Error";
        trackEvent("exception", {
          description: "sheet_fetch_failed",
          error: errorMessage,
          fatal: true,
        });
        setFetchStatus({ isLoading: false, isSyncing: false, hasError: true });
      } finally {
        inFlightRef.current = false;
      }
    },
    [setData, setFetchStatus],
  );

  useEffect(() => {
    if (shouldDeferMasterData && !hasStartedInitialFetchRef.current) {
      return;
    }
    const isFirstBootFetch = !hasStartedInitialFetchRef.current;
    if (isFirstBootFetch) {
      hasStartedInitialFetchRef.current = true;
      void fetchData(true);
    }

    if (shouldDeferMasterData) {
      return;
    }

    const intervalMs = CONFIG.REFRESH_INTERVAL || 300000;

    const interval = setInterval(() => {
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "hidden"
      ) {
        return;
      }
      void fetchData(false);
    }, intervalMs);

    const handleVisibilityChange = () => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - lastSyncAtRef.current >=
          Math.min(intervalMs, VISIBILITY_THROTTLE_MS)
      ) {
        void fetchData(false);
      }
    };

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }

    return () => {
      clearInterval(interval);
      if (typeof document !== "undefined") {
        document.removeEventListener(
          "visibilitychange",
          handleVisibilityChange,
        );
      }
    };
  }, [fetchData, shouldDeferMasterData]);

  useEffect(() => {
    if (refreshTrigger > 0) {
      hasStartedInitialFetchRef.current = true;
      void fetchData(false, true);
    }
  }, [refreshTrigger, fetchData]);
};
