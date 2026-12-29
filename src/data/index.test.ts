import { afterEach, describe, expect, it } from 'vitest';
import { ACCOUNT_STORAGE_KEY } from './auth-client';
import {
  clearLocalData,
  createAuthClient,
  createEventStore,
  createSyncEngine,
  requestPersistentStorage,
} from './index';
import type { LocalEventStore } from './index';
import { FakeApi, encounter, manualTimers } from './test-utils';

const PASSWORD = 'a long password';
const closers: Array<() => void> = [];

function openDefault(): LocalEventStore {
  const store = createEventStore();
  closers.push(() => store.close());
  return store;
}

afterEach(async () => {
  for (const close of closers.splice(0)) close();
  await clearLocalData();
});

describe('clearLocalData', () => {
  it('wipes events, sync positions, the device id and the remembered account', async () => {
    const store = openDefault();
    const device = await store.deviceId();
    await store.append([encounter('guest')]);
    await store.setOwner('alice');
    await store.append([encounter('alice')]);
    await store.setSyncState('alice', { cursor: '9', lastSyncedAt: 1 });
    localStorage.setItem(
      ACCOUNT_STORAGE_KEY,
      JSON.stringify({ id: 'alice', email: 'a@example.test' }),
    );
    localStorage.setItem('someone-elses-key', 'kept');
    const reloads: unknown[] = [];
    store.subscribe((added) => reloads.push(added));

    await clearLocalData();

    expect(await store.count()).toBe(0);
    expect(await store.pendingCount('alice')).toBe(0);
    expect(await store.syncState('alice')).toEqual({ cursor: null, lastSyncedAt: null });
    expect(await store.deviceId()).not.toBe(device);
    expect(localStorage.getItem(ACCOUNT_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem('someone-elses-key')).toBe('kept');
    expect(reloads).toEqual([[]]);
    localStorage.removeItem('someone-elses-key');
  });

  it('works when the app has no store open', async () => {
    const first = createEventStore();
    await first.append([encounter('left behind')]);
    first.close();

    await clearLocalData();

    expect(await openDefault().count()).toBe(0);
  });
});

describe('wired together', () => {
  it('removes a deleted account’s events from the device, and nobody else’s', async () => {
    const api = new FakeApi();
    const timers = manualTimers();
    const events = openDefault();
    const auth = createAuthClient({ fetch: api.fetch });
    const sync = createSyncEngine({
      events,
      auth,
      fetch: api.fetch,
      listen: false,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
    });
    closers.push(
      () => sync.dispose(),
      () => auth.close(),
    );

    // Bob used this device earlier and signed out, keeping his data here.
    await auth.signUp('bob@example.test', PASSWORD);
    await events.append([encounter('bob')]);
    await sync.syncNow();
    await auth.signOut();

    const alice = await auth.signUp('alice@example.test', PASSWORD);
    await events.append([encounter('alice-1'), encounter('alice-2')]);
    await sync.syncNow();
    expect(await events.count()).toBe(2);

    await auth.deleteAccount(PASSWORD);
    await sync.ready();

    expect(api.logs.has(alice.id)).toBe(false);
    expect(sync.status().state).toBe('signed-out');
    expect(localStorage.getItem(ACCOUNT_STORAGE_KEY)).toBeNull();
    await events.setOwner(alice.id);
    expect(await events.count()).toBe(0); // gone from the device too
    await events.setOwner('user_1');
    expect(await events.count()).toBe(1); // Bob's copy is untouched
  });
});

describe('requestPersistentStorage', () => {
  it('answers false instead of failing where the browser has no such thing', async () => {
    expect(await requestPersistentStorage()).toBe(false);
  });
});
