import { create } from "zustand";

export const SESSION_QUEUE_STORAGE_KEY = "asr_speed_session_queue_v1";
export const SESSION_QUEUE_TITLE_STORAGE_KEY = "asr_speed_session_title_v1";
export const MAX_SESSION_QUEUE_COURSES = 12;
export const MAX_CIRCUIT_TITLE_LENGTH = 48;

function normalizeQueueName(name: string): string {
  return String(name || "").trim().toUpperCase();
}

function sanitizeCircuitTitle(raw: string | undefined | null): string {
  return String(raw || "")
    .replace(/[\r\n\t]+/g, " ")
    .slice(0, MAX_CIRCUIT_TITLE_LENGTH);
}

function parseSerializedQueue(raw: string | null | undefined): string[] {
  try {
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of parsed) {
      const norm = normalizeQueueName(String(item || ""));
      if (norm && !seen.has(norm)) {
        seen.add(norm);
        out.push(norm);
        if (out.length >= MAX_SESSION_QUEUE_COURSES) break;
      }
    }
    return out;
  } catch {
    return [];
  }
}

function loadInitialQueue(): string[] {
  try {
    if (typeof localStorage === "undefined") return [];
    return parseSerializedQueue(localStorage.getItem(SESSION_QUEUE_STORAGE_KEY));
  } catch {
    return [];
  }
}

function loadInitialCircuitTitle(): string {
  try {
    if (typeof localStorage === "undefined") return "";
    const raw = localStorage.getItem(SESSION_QUEUE_TITLE_STORAGE_KEY);
    return sanitizeCircuitTitle(raw).trim();
  } catch {
    return "";
  }
}

function persistQueue(courses: string[]): void {
  try {
    if (typeof localStorage === "undefined") return;
    if (courses.length === 0) {
      localStorage.removeItem(SESSION_QUEUE_STORAGE_KEY);
    } else {
      localStorage.setItem(SESSION_QUEUE_STORAGE_KEY, JSON.stringify(courses));
    }
  } catch {
    // Ignore storage quota / private browsing errors
  }
}

function persistCircuitTitle(title: string): void {
  try {
    if (typeof localStorage === "undefined") return;
    const trimmed = sanitizeCircuitTitle(title).trim();
    if (!trimmed) {
      localStorage.removeItem(SESSION_QUEUE_TITLE_STORAGE_KEY);
    } else {
      localStorage.setItem(SESSION_QUEUE_TITLE_STORAGE_KEY, trimmed);
    }
  } catch {
    // Ignore storage quota / private browsing errors
  }
}

export interface SessionQueueState {
  queuedCourses: string[];
  circuitTitle: string;
  lastCapRejectedAt: number;
  toggleCourse: (courseName: string) => boolean;
  removeCourse: (courseName: string) => void;
  moveCourse: (index: number, direction: -1 | 1) => void;
  reorderQueue: (orderedNames: string[]) => void;
  setCircuitTitle: (title: string) => void;
  setQueueCourses: (courseNames: string[], title?: string) => void;
  clearQueue: () => void;
}

export const useSessionQueueStore = create<SessionQueueState>((set, get) => ({
  queuedCourses: loadInitialQueue(),
  circuitTitle: loadInitialCircuitTitle(),
  lastCapRejectedAt: 0,

  toggleCourse: (courseName: string) => {
    const norm = normalizeQueueName(courseName);
    if (!norm) return false;
    const current = get().queuedCourses;
    if (current.includes(norm)) {
      const next = current.filter((c) => c !== norm);
      persistQueue(next);
      if (next.length === 0) {
        persistCircuitTitle("");
        set({ queuedCourses: next, circuitTitle: "", lastCapRejectedAt: 0 });
      } else {
        set({ queuedCourses: next, lastCapRejectedAt: 0 });
      }
      return false;
    }
    if (current.length >= MAX_SESSION_QUEUE_COURSES) {
      set({ lastCapRejectedAt: Date.now() });
      return false;
    }
    const next = [...current, norm];
    persistQueue(next);
    set({ queuedCourses: next, lastCapRejectedAt: 0 });
    return true;
  },

  removeCourse: (courseName: string) => {
    const norm = normalizeQueueName(courseName);
    if (!norm) return;
    const next = get().queuedCourses.filter((c) => c !== norm);
    persistQueue(next);
    if (next.length === 0) {
      persistCircuitTitle("");
      set({ queuedCourses: next, circuitTitle: "", lastCapRejectedAt: 0 });
    } else {
      set({ queuedCourses: next, lastCapRejectedAt: 0 });
    }
  },

  moveCourse: (index: number, direction: -1 | 1) => {
    const current = get().queuedCourses;
    const targetIdx = index + direction;
    if (
      index < 0 ||
      index >= current.length ||
      targetIdx < 0 ||
      targetIdx >= current.length
    ) {
      return;
    }
    const next = [...current];
    const [moved] = next.splice(index, 1);
    next.splice(targetIdx, 0, moved);
    persistQueue(next);
    set({ queuedCourses: next });
  },

  reorderQueue: (orderedNames: string[]) => {
    const current = get().queuedCourses;
    if (current.length <= 1) return;
    const currentSet = new Set(current);
    const seen = new Set<string>();
    const next: string[] = [];
    for (const raw of orderedNames) {
      const norm = normalizeQueueName(raw);
      if (norm && currentSet.has(norm) && !seen.has(norm)) {
        seen.add(norm);
        next.push(norm);
      }
    }
    for (const existing of current) {
      if (!seen.has(existing)) {
        seen.add(existing);
        next.push(existing);
      }
    }
    const capped = next.slice(0, MAX_SESSION_QUEUE_COURSES);
    persistQueue(capped);
    set({ queuedCourses: capped });
  },

  setCircuitTitle: (title: string) => {
    const clean = sanitizeCircuitTitle(title);
    persistCircuitTitle(clean);
    set({ circuitTitle: clean });
  },

  setQueueCourses: (courseNames: string[], title?: string) => {
    const seen = new Set<string>();
    const next: string[] = [];
    for (const raw of courseNames) {
      const norm = normalizeQueueName(raw);
      if (norm && !seen.has(norm)) {
        seen.add(norm);
        next.push(norm);
        if (next.length >= MAX_SESSION_QUEUE_COURSES) break;
      }
    }
    const nextTitle =
      title !== undefined ? sanitizeCircuitTitle(title).trim() : get().circuitTitle;
    persistQueue(next);
    persistCircuitTitle(next.length === 0 ? "" : nextTitle);
    set({
      queuedCourses: next,
      circuitTitle: next.length === 0 ? "" : nextTitle,
      lastCapRejectedAt: 0,
    });
  },

  clearQueue: () => {
    persistQueue([]);
    persistCircuitTitle("");
    set({ queuedCourses: [], circuitTitle: "", lastCapRejectedAt: 0 });
  },
}));

export function applyCrossTabSessionQueueStorageEvent(
  e: Pick<StorageEvent, "key" | "newValue">,
): void {
  if (!e) return;
  if (e.key === null) {
    useSessionQueueStore.setState({
      queuedCourses: loadInitialQueue(),
      circuitTitle: loadInitialCircuitTitle(),
      lastCapRejectedAt: 0,
    });
    return;
  }
  if (e.key === SESSION_QUEUE_STORAGE_KEY) {
    useSessionQueueStore.setState({
      queuedCourses: parseSerializedQueue(e.newValue),
      lastCapRejectedAt: 0,
    });
    return;
  }
  if (e.key === SESSION_QUEUE_TITLE_STORAGE_KEY) {
    useSessionQueueStore.setState({
      circuitTitle: sanitizeCircuitTitle(e.newValue).trim(),
    });
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", applyCrossTabSessionQueueStorageEvent);
}


