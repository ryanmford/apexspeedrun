/**
 * Centralized reload & lazy-chunk recovery guard for PWA updates and dynamic import failures.
 *
 * Prevents full-page `window.location.reload()` or Service Worker `skipWaiting()` activation
 * from interrupting an active submission upload, an open modal, an active ASR Video Lab (`/lab`)
 * timing/checkpoint session, or an offline browser state.
 */

export const CHUNK_RELOAD_STORAGE_KEY = "asr_chunk_reload_ts";
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

let submitSessionLocked = false;
let videoLabSessionLocked = false;
let pendingSwReloadAction: (() => void) | null = null;
const busyChecks = new Set<() => boolean>();
let lazyRetryEpoch = 0;

export function getLazyRetryEpoch(): number {
  return lazyRetryEpoch;
}

export function bumpLazyRetryEpoch(): number {
  lazyRetryEpoch += 1;
  return lazyRetryEpoch;
}

export function setSubmitSessionReloadLock(locked: boolean): void {
  submitSessionLocked = locked;
  if (!locked) {
    flushPendingSwUpdateReload();
  }
}

export function isSubmitSessionReloadLocked(): boolean {
  return submitSessionLocked;
}

/**
 * Speed-Run v2 elevation: locks automatic SW / chunk reloads whenever an athlete
 * or auditor has an active clip or tool open inside ASR Video Lab (`/lab`).
 */
export function setVideoLabSessionReloadLock(locked: boolean): void {
  videoLabSessionLocked = locked;
  if (!locked) {
    flushPendingSwUpdateReload();
  }
}

export function isVideoLabSessionReloadLocked(): boolean {
  return videoLabSessionLocked;
}

export function registerAutoReloadBusyCheck(check: () => boolean): () => void {
  busyChecks.add(check);
  return () => {
    busyChecks.delete(check);
  };
}

export function isBrowserOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

export function isAutoReloadBlocked(): boolean {
  if (submitSessionLocked || videoLabSessionLocked) return true;
  if (isBrowserOffline()) return true;
  for (const check of busyChecks) {
    try {
      if (check()) return true;
    } catch {
      // ignore check error
    }
  }
  return false;
}

/**
 * Executes a Service Worker update reload immediately when idle and online,
 * or defers it safely until active modals, uploads, Video Lab sessions, and offline states clear.
 */
export function requestSafeSwUpdateReload(triggerUpdate: () => void): boolean {
  if (isAutoReloadBlocked()) {
    pendingSwReloadAction = triggerUpdate;
    return false;
  }
  pendingSwReloadAction = null;
  triggerUpdate();
  return true;
}

export function flushPendingSwUpdateReload(): boolean {
  if (!pendingSwReloadAction || isAutoReloadBlocked()) {
    return false;
  }
  const action = pendingSwReloadAction;
  pendingSwReloadAction = null;
  action();
  return true;
}

/**
 * Returns true if a stale-chunk error is allowed to trigger a one-shot page reload
 * (browser is online, no active upload/Video Lab/modal is blocking, and 15s cooldown elapsed).
 */
export function canAttemptChunkErrorReload(nowMs: number = Date.now()): boolean {
  if (typeof window === "undefined") return false;
  if (isAutoReloadBlocked()) return false;
  try {
    const last = Number(
      window.sessionStorage.getItem(CHUNK_RELOAD_STORAGE_KEY) || "0",
    );
    if (last && nowMs - last <= CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(nowMs));
    return true;
  } catch {
    return false;
  }
}

/** Test-only reset helper */
export function __resetPwaReloadGuardForTests(): void {
  submitSessionLocked = false;
  videoLabSessionLocked = false;
  pendingSwReloadAction = null;
  busyChecks.clear();
  lazyRetryEpoch = 0;
}
