/**
 * Lightweight native IndexedDB key-value store with safe in-memory fallback
 * (replaces legacy localforage + WebSQL shim on the critical boot path).
 * Uses the existing localforage DB/store naming so returning users keep their
 * cached snapshot without a cold-boot miss.
 */
const DB_NAME = "localforage";
const STORE_NAME = "keyvaluepairs";
const DB_VERSION = 2;

const memoryFallback = new Map<string, unknown>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

export async function idbGet<T = unknown>(key: string): Promise<T | null> {
  const db = await openCacheDb();
  if (!db) {
    return memoryFallback.has(key) ? (memoryFallback.get(key) as T) : null;
  }
  return new Promise<T | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        resolve(req.result === undefined ? null : (req.result as T));
      };
      req.onerror = () => {
        resolve(memoryFallback.has(key) ? (memoryFallback.get(key) as T) : null);
      };
    } catch {
      resolve(memoryFallback.has(key) ? (memoryFallback.get(key) as T) : null);
    }
  });
}

export async function idbSet<T = unknown>(key: string, value: T): Promise<void> {
  memoryFallback.set(key, value);
  const db = await openCacheDb();
  if (!db) return;
  return new Promise<void>((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed"));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write aborted"));
    } catch (err) {
      reject(err);
    }
  });
}

export async function idbRemove(key: string): Promise<void> {
  memoryFallback.delete(key);
  const db = await openCacheDb();
  if (!db) return;
  return new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}
