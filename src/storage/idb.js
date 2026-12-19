// Minimal IndexedDB wrapper. All writes use durability 'strict' so a completed write survives a power cut.
const DB_NAME = 'bes';
const DB_VERSION = 2; // 2: 'lib' store, one record per library entry, key `${collection}:${id}`
const STORES = ['projects', 'files', 'library', 'handles', 'meta', 'lib'];

let dbPromise = null;

export function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Close other BES windows and reload.'));
  });
  return dbPromise;
}

function tx(store, mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined);
    const s = t.objectStore(store);
    let result;
    Promise.resolve(fn(s)).then((r) => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Storage transaction aborted'));
  }));
}

const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const idb = {
  get: (store, key) => tx(store, 'readonly', (s) => reqP(s.get(key))),
  put: (store, key, value) => tx(store, 'readwrite', (s) => { s.put(value, key); }),
  del: (store, key) => tx(store, 'readwrite', (s) => { s.delete(key); }),
  keys: (store) => tx(store, 'readonly', (s) => reqP(s.getAllKeys())),
  all: (store) => tx(store, 'readonly', (s) => reqP(s.getAll())),
  /** All [key, value] pairs of a store. */
  entries: (store) => tx(store, 'readonly', async (s) => {
    const [keys, values] = await Promise.all([reqP(s.getAllKeys()), reqP(s.getAll())]);
    return keys.map((k, i) => [k, values[i]]);
  }),
  /** Several puts and deletes in one durable transaction. puts: [[key, value]], dels: [key] */
  batch: (store, puts = [], dels = []) => tx(store, 'readwrite', (s) => { for (const [k, v] of puts) s.put(v, k); for (const k of dels) s.delete(k); }),
  clear: (store) => tx(store, 'readwrite', (s) => { s.clear(); }),
};

/** Ask the browser not to evict our data under storage pressure. */
export async function requestPersistence() {
  try {
    if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true;
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch { /* not supported */ }
  return false;
}

export async function storageEstimate() {
  try { return await navigator.storage.estimate(); } catch { return null; }
}
