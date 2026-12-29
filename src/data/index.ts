/**
 * Data layer: the learner's event log on this device, sign-in, and sync between devices.
 *
 *   const events = createEventStore();
 *   const auth = createAuthClient();
 *   const sync = createSyncEngine({ events, auth });
 *
 *   const portability = createDataPortability({ events });
 *
 * The app works signed-out (guest), and without any server at all: pass `enabled: false` to the
 * auth client and the sync engine and they never touch the network. With the learner's own
 * server, signing in adopts the guest events into the account and starts syncing; from then on
 * the sync engine runs by itself (app open, becoming visible, network back, shortly after new
 * events). Export, import and erase work in every mode.
 */
import { ACCOUNT_STORAGE_KEY, createAuthClient as createFetchAuthClient } from './auth-client';
import type { AuthClientOptions, LocalAuthClient } from './auth-client';
import { DEFAULT_DB_NAME } from './db';
import { createEventStore, openEventStores } from './event-store';

export { createEventStore, byReplayOrder } from './event-store';
export type { EventStoreOptions, LocalEventStore, SyncPosition } from './event-store';
export { AuthError, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from './auth-client';
export type { AuthClientOptions, AuthErrorCode, LocalAuthClient } from './auth-client';
export { createSyncEngine } from './sync-engine';
export type { LocalSyncEngine, SyncEngineOptions } from './sync-engine';
export {
  createDataPortability,
  DEVICE_STORAGE,
  EXPORT_FORMAT,
  EXPORT_VERSION,
  IMPORT_MAX_BYTES,
  ImportError,
} from './portability';
export type { DataPortabilityOptions, ExportFile, ImportErrorCode } from './portability';

/**
 * Sign-in client for the same-origin API. Deleting the account also removes that account's
 * events from this device.
 */
export function createAuthClient(options: AuthClientOptions = {}): LocalAuthClient {
  return createFetchAuthClient({ onAccountDeleted: purgeLocalAccount, ...options });
}

async function purgeLocalAccount(accountId: string): Promise<void> {
  await withStores(DEFAULT_DB_NAME, (store) => store.purge(accountId));
}

/**
 * Wipe what this module keeps on the device: every event (all accounts and guest), sync
 * positions, the device id and the remembered account. For "sign out and remove my data from
 * this device" — call it after `auth.signOut()`. Anything not yet synced is lost, so check
 * `sync.status().pending` first. The model key vault and cached packs belong to other modules
 * and are not touched.
 */
export async function clearLocalData(): Promise<void> {
  await withStores(DEFAULT_DB_NAME, (store) => store.clear());
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(ACCOUNT_STORAGE_KEY);
  } catch {
    // Storage is blocked; there was nothing of ours in it.
  }
}

/** Run a task on every open store, or on a temporary one if the app has not opened the default. */
async function withStores(
  name: string,
  task: (store: ReturnType<typeof createEventStore>) => Promise<void>,
): Promise<void> {
  const open = openEventStores();
  await Promise.all(open.map(task));
  if (open.some((store) => store.name === name)) return;
  const temporary = createEventStore({ name });
  try {
    await task(temporary);
  } finally {
    temporary.close();
  }
}

/**
 * Ask the browser not to evict this origin's storage under pressure. Guests have no server copy,
 * and Safari clears script-written storage of sites that go unused for a week unless the app is
 * installed or storage is persistent. Call it at a natural moment (e.g. after onboarding): some
 * browsers show a permission prompt.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
    return (await navigator.storage.persisted()) || (await navigator.storage.persist());
  } catch {
    return false;
  }
}
