/**
 * The learner's data is theirs. This is how they take it (export), move it (import) and remove
 * it (erase) — on the device, with no server and nobody's help.
 */
import type { LearnEvent } from '@/contracts/learner';
import type { DataPortability } from '@/contracts/services';
import { zWireEvent } from '@/contracts/sync-protocol';
import type { LocalEventStore } from './event-store';

export const EXPORT_FORMAT = 'continuo-export';
export const EXPORT_VERSION = 1;
/** Largest file `importAll` reads. A year of daily study is a few megabytes. */
export const IMPORT_MAX_BYTES = 64 * 1024 * 1024;

export interface ExportFile {
  format: typeof EXPORT_FORMAT;
  version: typeof EXPORT_VERSION;
  /** ISO 8601. */
  exportedAt: string;
  /** Every event of the learner, in replay order. Learner state is rebuilt from these alone. */
  events: LearnEvent[];
}

export type ImportErrorCode =
  'too_large' | 'not_json' | 'not_an_export' | 'newer_version' | 'damaged';

const IMPORT_MESSAGES: Record<ImportErrorCode, string> = {
  too_large: 'That file is too large to be an export from this app.',
  not_json: "That file can't be read. Choose a file exported from this app.",
  not_an_export: "That file isn't an export from this app.",
  newer_version:
    'That file was made by a newer version of the app. Update this one, then try again.',
  damaged: 'That file is damaged, so nothing was imported.',
};

/** Thrown by `importAll`. Nothing has been imported when it is thrown. The message is for the learner. */
export class ImportError extends Error {
  readonly code: ImportErrorCode;
  constructor(code: ImportErrorCode) {
    super(IMPORT_MESSAGES[code]);
    this.name = 'ImportError';
    this.code = code;
  }
}

/** What this app keeps on a device besides the event log, by module. Erased by `eraseDevice`. */
export const DEVICE_STORAGE = {
  /** IndexedDB databases: the model key vault and saved connections (src/llm/storage.ts). */
  databases: ['continuo-llm'],
  /** Any other database the app adds later is expected to use this prefix. */
  databasePrefix: 'continuo',
  /** Cache Storage: downloaded packs and media (src/app/pwa.ts). The app shell stays, so the app still opens. */
  cachePrefixes: ['packs-', 'media-'],
  /** localStorage / sessionStorage keys of every module. */
  storagePrefix: 'continuo.',
} as const;

export interface DataPortabilityOptions {
  events: LocalEventStore;
  now?: () => number;
  /** Injectable for tests; default to the browser's. */
  indexedDB?: IDBFactory;
  caches?: Pick<CacheStorage, 'keys' | 'delete'>;
  storages?: Array<Pick<Storage, 'length' | 'key' | 'removeItem'>>;
}

function parseExport(text: string): LearnEvent[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ImportError('not_json');
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data))
    throw new ImportError('not_an_export');
  const file = data as Partial<Record<keyof ExportFile, unknown>>;
  if (file.format !== EXPORT_FORMAT || typeof file.version !== 'number')
    throw new ImportError('not_an_export');
  if (file.version > EXPORT_VERSION) throw new ImportError('newer_version');
  if (file.version < 1 || !Array.isArray(file.events)) throw new ImportError('damaged');

  return file.events.map((raw) => {
    // The envelope must be sound; the payload is taken as it is, exactly as sync does.
    const parsed = zWireEvent.safeParse(raw);
    if (!parsed.success) throw new ImportError('damaged');
    return { ...parsed.data, id: parsed.data.id.toLowerCase() } as unknown as LearnEvent;
  });
}

function deleteDatabase(factory: IDBFactory, name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = factory.deleteDatabase(name);
    // Another tab holding the database open delays the delete; give it a moment to let go.
    const timer = setTimeout(() => reject(new Error(`"${name}" is open in another tab`)), 4_000);
    const done = (fn: () => void) => () => {
      clearTimeout(timer);
      fn();
    };
    request.onsuccess = done(resolve);
    request.onerror = done(() => reject(request.error ?? new Error(`could not delete "${name}"`)));
  });
}

function removeKeys(storage: Pick<Storage, 'length' | 'key' | 'removeItem'>, prefix: string): void {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(prefix)) keys.push(key);
  }
  for (const key of keys) storage.removeItem(key);
}

function browserStorages(): Array<Pick<Storage, 'length' | 'key' | 'removeItem'>> {
  const found: Storage[] = [];
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    try {
      const storage = globalThis[name];
      if (storage) found.push(storage);
    } catch {
      // Blocked by the browser: then nothing of ours is in it.
    }
  }
  return found;
}

export function createDataPortability(options: DataPortabilityOptions): DataPortability {
  const { events } = options;
  const now = options.now ?? Date.now;

  return {
    async exportAll() {
      const file: ExportFile = {
        format: EXPORT_FORMAT,
        version: EXPORT_VERSION,
        exportedAt: new Date(now()).toISOString(),
        events: await events.exportEvents(),
      };
      return new Blob([JSON.stringify(file)], { type: 'application/json' });
    },

    /**
     * Merge an export into the current learner's log on this device: a set union by event id,
     * so importing the same file twice — or a file from a device that has since synced — adds
     * nothing twice. `added` counts new events, `total` the events in the file. Imported events
     * are queued for sync, so a signed-in device carries them to the learner's server.
     */
    async importAll(file) {
      if (file.size > IMPORT_MAX_BYTES) throw new ImportError('too_large');
      const parsed = parseExport(await file.text());
      const total = new Set(parsed.map((event) => event.id)).size;
      const added = await events.importEvents(parsed);
      return { added: added.length, total };
    },

    /**
     * Remove everything the app stored on this device: the event log (every account's and the
     * guest's), sync positions and the device id; the model key vault and saved connections;
     * downloaded packs and media; and the app's saved preferences. Nothing on a server is
     * touched and the server session is not ended — sign out first if the device should stop
     * syncing. Reload the app afterwards: parts of it still hold what they had loaded.
     */
    async eraseDevice() {
      const failures: string[] = [];
      const attempt = async (what: string, task: () => unknown) => {
        try {
          await task();
        } catch (err) {
          failures.push(`${what} (${err instanceof Error ? err.message : String(err)})`);
        }
      };

      await attempt('the learning record', () => events.erase());

      const factory = options.indexedDB ?? globalThis.indexedDB;
      if (factory) {
        const names = new Set<string>(DEVICE_STORAGE.databases);
        await attempt('the list of databases', async () => {
          for (const db of (await factory.databases?.()) ?? []) {
            if (db.name?.startsWith(DEVICE_STORAGE.databasePrefix)) names.add(db.name);
          }
        });
        names.delete(events.name); // emptied in place above, so open tabs keep working
        for (const name of names)
          await attempt('saved keys and connections', () => deleteDatabase(factory, name));
      }

      const cacheStorage = options.caches ?? (typeof caches === 'undefined' ? undefined : caches);
      if (cacheStorage) {
        await attempt('downloaded packs and media', async () => {
          for (const name of await cacheStorage.keys()) {
            if (DEVICE_STORAGE.cachePrefixes.some((prefix) => name.startsWith(prefix)))
              await cacheStorage.delete(name);
          }
        });
      }

      for (const storage of options.storages ?? browserStorages()) {
        await attempt('saved preferences', () => removeKeys(storage, DEVICE_STORAGE.storagePrefix));
      }

      if (failures.length > 0) {
        throw new Error(
          `Some things could not be erased: ${failures.join('; ')}. Close other tabs of the app and try again.`,
        );
      }
    },
  };
}
