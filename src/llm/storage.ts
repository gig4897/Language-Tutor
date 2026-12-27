/**
 * Device-local storage for the model harness, in its own IndexedDB database (separate from the
 * app's event log, and never synced). Falls back to memory where IndexedDB is unavailable
 * (Node scripts, some private-browsing modes) — connections then last for the session only.
 */
export type StoreName = 'keys' | 'secrets' | 'connections' | 'meta';
const STORES: StoreName[] = ['keys', 'secrets', 'connections', 'meta'];

export const DEFAULT_DB_NAME = 'continuo-llm';

export interface LlmStorage {
  get<T>(store: StoreName, key: string): Promise<T | undefined>;
  set(store: StoreName, key: string, value: unknown): Promise<void>;
  /** Store `value` only if the key is empty; resolves with whatever is stored afterwards. */
  setIfAbsent<T>(store: StoreName, key: string, value: T): Promise<T>;
  delete(store: StoreName, key: string): Promise<void>;
  all<T>(store: StoreName): Promise<T[]>;
}

export function createMemoryStorage(): LlmStorage {
  const data = new Map<StoreName, Map<string, unknown>>();
  const of = (store: StoreName) => {
    let map = data.get(store);
    if (!map) data.set(store, (map = new Map()));
    return map;
  };
  return {
    async get<T>(store: StoreName, key: string) {
      return of(store).get(key) as T | undefined;
    },
    async set(store, key, value) {
      of(store).set(key, value);
    },
    async setIfAbsent<T>(store: StoreName, key: string, value: T) {
      const map = of(store);
      if (!map.has(key)) map.set(key, value);
      return map.get(key) as T;
    },
    async delete(store, key) {
      of(store).delete(key);
    },
    async all<T>(store: StoreName) {
      return [...of(store).values()] as T[];
    },
  };
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function finished(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export function createIndexedDbStorage(
  name: string = DEFAULT_DB_NAME,
  factory: IDBFactory = indexedDB,
): LlmStorage {
  let opening: Promise<IDBDatabase> | undefined;
  const open = () =>
    (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = factory.open(name, 1);
      req.onupgradeneeded = () => {
        for (const store of STORES) {
          if (!req.result.objectStoreNames.contains(store)) req.result.createObjectStore(store);
        }
      };
      req.onsuccess = () => {
        req.result.onversionchange = () => {
          req.result.close();
          opening = undefined;
        };
        resolve(req.result);
      };
      req.onerror = () => {
        opening = undefined;
        reject(req.error ?? new Error('Could not open IndexedDB'));
      };
      req.onblocked = () => {
        opening = undefined;
        reject(new Error('IndexedDB is blocked by another tab'));
      };
    }));

  return {
    async get<T>(store: StoreName, key: string) {
      const db = await open();
      return (await request(db.transaction(store, 'readonly').objectStore(store).get(key))) as
        T | undefined;
    },
    async set(store, key, value) {
      const db = await open();
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(value, key);
      await finished(tx);
    },
    async setIfAbsent<T>(store: StoreName, key: string, value: T) {
      const db = await open();
      const tx = db.transaction(store, 'readwrite');
      const os = tx.objectStore(store);
      // get and put inside one transaction, so two tabs cannot both believe they were first
      const existing = (await request(os.get(key))) as T | undefined;
      if (existing === undefined) os.put(value, key);
      await finished(tx);
      return existing === undefined ? value : existing;
    },
    async delete(store, key) {
      const db = await open();
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).delete(key);
      await finished(tx);
    },
    async all<T>(store: StoreName) {
      const db = await open();
      return (await request(db.transaction(store, 'readonly').objectStore(store).getAll())) as T[];
    },
  };
}

/** IndexedDB when it works, memory otherwise. The choice is made once, on first use. */
export function openLlmStorage(name: string = DEFAULT_DB_NAME): LlmStorage {
  let chosen: Promise<LlmStorage> | undefined;
  const choose = () =>
    (chosen ??= (async () => {
      if (typeof indexedDB === 'undefined') return createMemoryStorage();
      const idb = createIndexedDbStorage(name);
      try {
        await idb.get('meta', '__probe__');
        return idb;
      } catch {
        return createMemoryStorage();
      }
    })());
  return {
    get: async (store, key) => (await choose()).get(store, key),
    set: async (store, key, value) => (await choose()).set(store, key, value),
    setIfAbsent: async (store, key, value) => (await choose()).setIfAbsent(store, key, value),
    delete: async (store, key) => (await choose()).delete(store, key),
    all: async (store) => (await choose()).all(store),
  };
}
