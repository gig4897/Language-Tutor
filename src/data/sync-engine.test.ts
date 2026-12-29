import { afterEach, describe, expect, it } from 'vitest';
import type { SyncStatus } from '@/contracts/services';
import { SYNC_MAX_EVENT_BYTES, SYNC_MAX_PUSH } from '@/contracts/sync-protocol';
import { createAuthClient } from './auth-client';
import type { AuthClientOptions, LocalAuthClient } from './auth-client';
import { createEventStore } from './event-store';
import type { LocalEventStore } from './event-store';
import { createSyncEngine } from './sync-engine';
import type { LocalSyncEngine, SyncEngineOptions } from './sync-engine';
import {
  FakeApi,
  encounter,
  freshDbName,
  ids,
  manualTimers,
  remoteEvent,
  settle,
} from './test-utils';
import { ACCOUNT_HEADER } from './wire';

const PASSWORD = 'a long password';

interface Device {
  api: FakeApi;
  events: LocalEventStore;
  auth: LocalAuthClient;
  sync: LocalSyncEngine;
  timers: ReturnType<typeof manualTimers>;
  statuses: SyncStatus[];
  online: { value: boolean };
}

const cleanups: Array<() => void> = [];

/** One device: its own database, its own remembered account, talking to `api`. */
function device(
  api = new FakeApi(),
  options: Partial<SyncEngineOptions> & {
    dbName?: string;
    storage?: AuthClientOptions['storage'];
  } = {},
): Device {
  const { dbName, storage = null, ...engineOptions } = options;
  const timers = manualTimers();
  const online = { value: true };
  const events = createEventStore({ name: dbName ?? freshDbName(), now: timers.now });
  const auth = createAuthClient({ fetch: api.fetch, storage });
  const sync = createSyncEngine({
    events,
    auth,
    fetch: api.fetch,
    listen: false,
    now: timers.now,
    random: () => 1, // no jitter: delays are exactly base × 2ⁿ
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    isOnline: () => online.value,
    ...engineOptions,
  });
  const statuses: SyncStatus[] = [];
  sync.subscribe((status) => statuses.push(status));
  cleanups.push(() => {
    sync.dispose();
    auth.close();
    events.close();
  });
  return { api, events, auth, sync, timers, statuses, online };
}

/** Sign up and wait for the sync that sign-in starts. */
async function signedIn(d: Device, email = 'ada@example.test') {
  const account = await d.auth.signUp(email, PASSWORD);
  await d.sync.syncNow();
  return account;
}

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe('signed out', () => {
  it('does not talk to the sync API and counts guest events as pending', async () => {
    const d = device();
    await d.sync.ready();
    await d.events.append([encounter('a'), encounter('b')]);
    await settle();

    expect(await d.sync.syncNow()).toEqual({ state: 'signed-out', pending: 2, lastSyncedAt: null });
    expect(d.api.syncs).toEqual([]);
    expect(d.timers.delays()).toEqual([]);
  });
});

describe('sign-in', () => {
  it('adopts the guest events into the account and pushes them', async () => {
    const d = device();
    const guest = await d.events.append([encounter('a'), encounter('b')]);

    const account = await signedIn(d);

    expect(await d.events.owner()).toBe(account.id);
    expect(ids(d.api.log(account.id))).toEqual(ids(guest));
    expect(d.sync.status()).toEqual({ state: 'idle', pending: 0, lastSyncedAt: d.timers.now() });
    // Every request says which account it is for.
    expect(d.api.syncs.every((s) => s.header === account.id)).toBe(true);
    // The pushed events came back in the pull and were not stored twice.
    expect(await d.events.count()).toBe(2);
  });

  it('is already switched to the account when signIn() returns', async () => {
    const d = device();
    await d.events.append([encounter('guest')]);
    const account = await d.auth.signUp('ada@example.test', PASSWORD);
    // No waiting on the engine: the store itself holds reads until the switch is done.
    expect(await d.events.owner()).toBe(account.id);
    expect(await d.events.count()).toBe(1);
  });

  it('has the store switching before other auth listeners run, whoever subscribed first', async () => {
    const api = new FakeApi();
    api.addUser('ada@example.test', PASSWORD);
    const events = createEventStore({ name: freshDbName() });
    const auth = createAuthClient({ fetch: api.fetch, storage: null });
    // The app subscribes before the sync engine exists, and reads the store straight away.
    const seen: Array<Promise<string | null>> = [];
    auth.subscribe(() => seen.push(events.owner()));
    const timers = manualTimers();
    const sync = createSyncEngine({
      events,
      auth,
      fetch: api.fetch,
      listen: false,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
    });
    cleanups.push(() => {
      sync.dispose();
      auth.close();
      events.close();
    });
    await sync.ready();

    const account = await auth.signIn('ada@example.test', PASSWORD);
    await auth.signOut();
    expect(await Promise.all(seen)).toEqual([account.id, null]);
  });

  it('syncs on app open when a session already exists', async () => {
    const api = new FakeApi();
    const user = api.addUser('ada@example.test', PASSWORD);
    api.session = user.id;
    api.seed(user.id, [remoteEvent(1), remoteEvent(2)]);

    const d = device(api);
    await d.sync.ready();
    await d.sync.syncNow();

    expect(await d.events.owner()).toBe(user.id);
    expect(await d.events.count()).toBe(2);
    expect(d.sync.status().state).toBe('idle');
  });

  it('still knows its learner and last sync when it is opened offline', async () => {
    const api = new FakeApi();
    const dbName = freshDbName();
    const remembered = new Map<string, string>();
    const storage = {
      getItem: (key: string) => remembered.get(key) ?? null,
      setItem: (key: string, value: string) => void remembered.set(key, value),
      removeItem: (key: string) => void remembered.delete(key),
    };
    const first = device(api, { dbName, storage });
    const account = await signedIn(first);
    await first.events.append([encounter('before-restart')]);
    await first.sync.syncNow();
    const at = first.sync.status().lastSyncedAt;
    first.sync.dispose();
    first.auth.close();

    api.failWith = 'network';
    const second = device(api, { dbName, storage });
    await second.sync.ready();
    const status = await second.sync.syncNow();

    expect(at).not.toBeNull();
    expect(status).toEqual({ state: 'offline', pending: 0, lastSyncedAt: at });
    expect(await second.events.owner()).toBe(account.id);
    expect(await second.events.count()).toBe(1);
  });
});

describe('push and pull', () => {
  it('pushes in batches no larger than SYNC_MAX_PUSH, oldest first', async () => {
    const d = device();
    const account = await signedIn(d);
    const total = SYNC_MAX_PUSH * 2 + 200;
    const appended = await d.events.append(
      Array.from({ length: total }, (_, i) => encounter(`w${i}`)),
    );
    d.api.syncs.length = 0;

    const status = await d.sync.syncNow();

    expect(d.api.syncs.map((s) => s.body.push.length)).toEqual([SYNC_MAX_PUSH, SYNC_MAX_PUSH, 200]);
    expect(ids(d.api.log(account.id))).toEqual(ids(appended));
    expect(status).toMatchObject({ state: 'idle', pending: 0 });
    expect(await d.events.count()).toBe(total);
  });

  it('pulls page after page until the server has no more', async () => {
    const d = device();
    const account = await signedIn(d);
    const remote = Array.from({ length: 25 }, (_, i) => remoteEvent(i + 1));
    d.api.seed(account.id, remote);
    d.api.pageSize = 10;
    d.api.syncs.length = 0;
    const notified: string[] = [];
    d.events.subscribe((added) => notified.push(...ids(added)));

    await d.sync.syncNow();

    expect(d.api.syncs.map((s) => s.body.cursor)).toEqual(['0', '10', '20']);
    expect(ids(await d.events.all('es'))).toEqual(ids(remote));
    expect(notified).toEqual(ids(remote));
    expect(await d.events.syncState(account.id)).toMatchObject({ cursor: '25' });
    expect(d.sync.status().pending).toBe(0); // pulled events are not "to push"

    // Nothing new: one request, nothing stored, nobody notified.
    d.api.syncs.length = 0;
    notified.length = 0;
    await d.sync.syncNow();
    expect(d.api.syncs).toHaveLength(1);
    expect(d.api.syncs[0]!.body).toMatchObject({ push: [], cursor: '25' });
    expect(notified).toEqual([]);
  });

  it('never stores an event twice, however often the server sends it', async () => {
    const d = device();
    const account = await signedIn(d);
    const mine = await d.events.append([encounter('mine')]);
    d.api.seed(account.id, [remoteEvent(1)]);
    await d.sync.syncNow();
    expect(await d.events.count()).toBe(2);

    // The device loses its position and pulls the whole log again.
    await d.events.setSyncState(account.id, { cursor: null });
    await d.sync.syncNow();
    expect(await d.events.count()).toBe(2);
    expect(d.api.log(account.id)).toHaveLength(2);
    expect(ids(await d.events.all('es'))).toContain(mine[0]!.id);
  });

  it('starts the pull over if the server no longer accepts its cursor', async () => {
    const d = device();
    const account = await signedIn(d);
    d.api.seed(account.id, [remoteEvent(1)]);
    await d.events.setSyncState(account.id, { cursor: 'garbage' });

    expect((await d.sync.syncNow()).state).toBe('idle');
    expect(await d.events.count()).toBe(1);
    expect(await d.events.syncState(account.id)).toMatchObject({ cursor: '1' });
  });

  it('reports status changes to subscribers', async () => {
    const d = device();
    await signedIn(d);
    d.statuses.length = 0;
    await d.events.append([encounter('a')]);
    await settle();
    await d.sync.syncNow();

    expect(d.statuses.map((s) => `${s.state}:${s.pending}`)).toEqual([
      'idle:1',
      'syncing:1',
      'syncing:0',
      'idle:0',
    ]);
  });
});

describe('failures', () => {
  it('goes offline when the server cannot be reached and retries with exponential backoff', async () => {
    const d = device();
    await signedIn(d);
    await d.events.append([encounter('a')]);
    await settle();
    d.api.failWith = 'network';

    expect(await d.sync.syncNow()).toMatchObject({ state: 'offline', pending: 1 });
    expect(d.sync.status().error).toBeUndefined();
    expect(d.timers.delays()).toEqual([2_000]);

    const delays: number[] = [];
    for (let i = 0; i < 4; i++) {
      d.timers.advance(d.timers.delays()[0]!);
      await d.sync.syncNow(); // joins the retry that just started
      delays.push(d.timers.delays()[0]!);
    }
    expect(delays).toEqual([4_000, 8_000, 16_000, 32_000]);

    // The server is back: the next retry succeeds and the schedule resets.
    d.api.failWith = null;
    d.timers.advance(32_000);
    expect(await d.sync.syncNow()).toMatchObject({ state: 'idle', pending: 0 });
    expect(d.timers.delays()).toEqual([]);

    d.api.failWith = 'network';
    await d.sync.syncNow();
    expect(d.timers.delays()).toEqual([2_000]);
  });

  it('caps the backoff and spreads retries with jitter', async () => {
    const d = device(new FakeApi(), { random: () => 0, backoffBaseMs: 1_000, backoffMaxMs: 8_000 });
    await signedIn(d);
    d.api.failWith = 'network';
    const delays: number[] = [];
    for (let i = 0; i < 6; i++) {
      await d.sync.syncNow();
      delays.push(d.timers.delays()[0]!);
    }
    // random() = 0 gives the lower edge: half of min(cap, base × 2ⁿ).
    expect(delays).toEqual([500, 1_000, 2_000, 4_000, 4_000, 4_000]);
  });

  it('reports a server error, keeps the events, and honours Retry-After', async () => {
    const d = device();
    await signedIn(d);
    await d.events.append([encounter('a')]);
    await settle();

    d.api.failWith = 500;
    const status = await d.sync.syncNow();
    expect(status).toMatchObject({ state: 'error', pending: 1 });
    expect(status.error).toBe('The server could not sync right now.');
    expect(d.timers.delays()).toEqual([2_000]);

    d.api.failWith = 429;
    d.api.retryAfter = '120';
    await d.sync.syncNow();
    expect(d.timers.delays()).toEqual([120_000]);

    d.api.failWith = null;
    expect(await d.sync.syncNow()).toEqual({
      state: 'idle',
      pending: 0,
      lastSyncedAt: d.timers.now(),
    });
  });

  it('does not try at all while the browser says it is offline, then syncs when it is back', async () => {
    const d = device(new FakeApi(), { listen: true });
    await signedIn(d);
    await d.events.append([encounter('a')]);
    await settle();
    d.api.syncs.length = 0;

    d.online.value = false;
    window.dispatchEvent(new Event('offline'));
    expect(d.sync.status().state).toBe('offline');
    expect(await d.sync.syncNow()).toMatchObject({ state: 'offline', pending: 1 });
    expect(d.api.syncs).toEqual([]);
    expect(d.timers.delays()).toEqual([]); // no polling: the `online` event is the trigger

    d.online.value = true;
    window.dispatchEvent(new Event('online'));
    await d.sync.syncNow();
    expect(d.sync.status()).toMatchObject({ state: 'idle', pending: 0 });
  });

  it('gives up on a request that never answers', async () => {
    const api = new FakeApi();
    const d = device(api);
    await signedIn(d);
    const hang: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError')),
        );
      });
    const stuck = device(api, { fetch: hang });
    api.session = [...api.users.keys()][0]!;
    await stuck.sync.ready();
    const run = stuck.sync.syncNow();
    await settle();
    expect(stuck.sync.status().state).toBe('syncing');
    stuck.timers.advance(30_000);
    expect((await run).state).toBe('offline');
  });

  it('signs out locally when the server says the session is gone, keeping unsynced work', async () => {
    const d = device();
    const account = await signedIn(d);
    await d.events.append([encounter('unsynced')]);
    d.api.session = null; // expired or revoked elsewhere

    const status = await d.sync.syncNow();
    await d.sync.ready();
    expect(status.state).toBe('signed-out');
    expect(await d.auth.current()).toBeNull();
    expect(await d.events.owner()).toBeNull();
    // Still stored for the account, and pushed when they sign in again.
    expect(await d.events.pendingCount(account.id)).toBe(1);

    await d.auth.signIn('ada@example.test', PASSWORD);
    await d.sync.syncNow();
    expect(d.api.log(account.id)).toHaveLength(1);
  });
});

describe('events the server will not take', () => {
  it('sets a single rejected event aside and syncs the rest', async () => {
    const d = device();
    const account = await signedIn(d);
    const events = await d.events.append(Array.from({ length: 40 }, (_, i) => encounter(`w${i}`)));
    const poison = events[17]!;
    d.api.rejectEvent = (event) => event.id === poison.id;
    d.api.syncs.length = 0;

    const status = await d.sync.syncNow();

    expect(status).toMatchObject({ state: 'idle', pending: 0 });
    expect(ids(d.api.log(account.id)).sort()).toEqual(
      ids(events.filter((e) => e !== poison)).sort(),
    );
    // Found by halving, not by sending 40 single events.
    expect(d.api.syncs.length).toBeLessThan(20);
    // It stays on the device and is not retried.
    expect(await d.events.count()).toBe(40);
    d.api.syncs.length = 0;
    await d.sync.syncNow();
    expect(d.api.syncs.map((s) => s.body.push.length)).toEqual([0]);
  });

  it('gives a parked event another try on a later visit, a limited number of times', async () => {
    const api = new FakeApi();
    const dbName = freshDbName();
    const remembered = new Map<string, string>();
    const storage = {
      getItem: (key: string) => remembered.get(key) ?? null,
      setItem: (key: string, value: string) => void remembered.set(key, value),
      removeItem: (key: string) => void remembered.delete(key),
    };
    const first = device(api, { dbName, storage });
    const account = await signedIn(first);
    const [event] = await first.events.append([encounter('refused-for-now')]);
    api.rejectEvent = () => true; // a faulty server release
    expect(await first.sync.syncNow()).toMatchObject({ state: 'idle', pending: 0 });
    expect(api.log(account.id)).toEqual([]);

    // Still refused on the next two visits: after three refusals the event is left alone.
    for (let visit = 0; visit < 3; visit++) {
      const again = device(api, { dbName, storage });
      await again.sync.ready();
      await again.sync.syncNow();
      again.sync.dispose();
    }
    api.syncs.length = 0;
    const settled = device(api, { dbName, storage });
    await settled.sync.ready();
    await settled.sync.syncNow();
    expect(api.syncs.flatMap((s) => s.body.push)).toEqual([]);
    settled.sync.dispose();

    // Had the server been fixed in time, the event would have gone through.
    expect(await settled.events.requeueRejected(account.id, 10)).toBe(1);
    api.rejectEvent = () => false;
    const fixed = device(api, { dbName, storage });
    await fixed.sync.ready();
    await fixed.sync.syncNow();
    expect(ids(api.log(account.id))).toEqual([event!.id]);
  });

  it('does not park anything when the refusal is not from the sync API itself', async () => {
    const api = new FakeApi();
    const d = device(api);
    const account = await signedIn(d);
    await d.events.append([encounter('a'), encounter('b')]);
    await settle();
    api.failWith = 400; // e.g. a proxy in front of the API

    expect(await d.sync.syncNow()).toMatchObject({ state: 'error', pending: 2 });
    api.failWith = null;
    expect(await d.sync.syncNow()).toMatchObject({ state: 'idle', pending: 0 });
    expect(api.log(account.id)).toHaveLength(2);
  });

  it('never sends an event that breaks the wire limits', async () => {
    const d = device();
    const account = await signedIn(d);
    const [good, tooBig, alsoGood] = await d.events.append([
      encounter('good'),
      encounter('too-big', { activityId: 'x'.repeat(SYNC_MAX_EVENT_BYTES) }),
      encounter('also-good'),
    ]);
    d.api.syncs.length = 0;

    expect(await d.sync.syncNow()).toMatchObject({ state: 'idle', pending: 0 });
    expect(d.api.syncs.flatMap((s) => ids(s.body.push))).toEqual([good!.id, alsoGood!.id]);
    expect(ids(d.api.log(account.id))).not.toContain(tooBig!.id);
  });

  it('stops pushing at the quota but still pulls, and says why', async () => {
    const d = device();
    const account = await signedIn(d);
    d.api.quota = 3;
    d.api.seed(account.id, [remoteEvent(1), remoteEvent(2)]);
    await d.events.append([encounter('a'), encounter('b')]);
    await settle();

    const status = await d.sync.syncNow();
    expect(status).toMatchObject({
      state: 'error',
      pending: 2,
      error: 'Sync storage for this account is full.',
    });
    expect(await d.events.count()).toBe(4); // the two remote events arrived
    expect(d.api.log(account.id)).toHaveLength(2);
    expect(d.timers.delays()).toEqual([]); // nothing to gain from hammering
  });
});

describe('coalescing and timing', () => {
  it('runs one sync at a time and shares it between callers', async () => {
    const d = device();
    await signedIn(d);
    d.api.syncs.length = 0;
    let active = 0;
    let peak = 0;
    const midFlight: Array<Promise<SyncStatus>> = [];
    d.api.onSync = async () => {
      active += 1;
      peak = Math.max(peak, active);
      // Three more requests arrive while the first is on the wire.
      if (midFlight.length === 0)
        midFlight.push(d.sync.syncNow(), d.sync.syncNow(), d.sync.syncNow());
      await settle(3);
      active -= 1;
    };

    const calls = [d.sync.syncNow(), d.sync.syncNow(), d.sync.syncNow()];
    expect(new Set(calls).size).toBe(1);
    await Promise.all(calls);

    expect(new Set([...calls, ...midFlight]).size).toBe(1);
    expect(peak).toBe(1);
    // Calls made before the request went out share it; the ones made mid-flight get one follow-up between them.
    expect(d.api.syncs).toHaveLength(2);
  });

  it('sends events appended while a sync is in flight before the caller’s promise resolves', async () => {
    const d = device();
    const account = await signedIn(d);
    await d.events.append([encounter('first')]);
    let late: string | undefined;
    d.api.onSync = async () => {
      d.api.onSync = null;
      late = (await d.events.append([encounter('appended-mid-sync')]))[0]!.id;
    };

    const status = await d.sync.syncNow();
    expect(status).toMatchObject({ state: 'idle', pending: 0 });
    expect(ids(d.api.log(account.id))).toContain(late);
  });

  it('syncs once, shortly after a burst of appends', async () => {
    const d = device();
    const account = await signedIn(d);
    d.api.syncs.length = 0;

    for (const word of ['a', 'b', 'c']) {
      await d.events.append([encounter(word)]);
      await settle();
      d.timers.advance(1_000); // still within the quiet period
    }
    expect(d.api.syncs).toEqual([]);
    expect(d.sync.status()).toMatchObject({ state: 'idle', pending: 3 });

    d.timers.advance(2_500);
    await d.sync.syncNow();
    expect(d.api.log(account.id)).toHaveLength(3);
    expect(d.api.syncs.filter((s) => s.body.push.length > 0)).toHaveLength(1);
  });

  it('leaves automatic triggers to the retry schedule while the server is failing', async () => {
    const d = device();
    await signedIn(d);
    d.api.failWith = 500;
    await d.sync.syncNow();
    d.api.calls.length = 0;

    await d.events.append([encounter('a')]);
    await settle();
    d.timers.advance(1_999); // the append debounce would be due at 2 500, the retry at 2 000
    expect(d.api.calls).toEqual([]);
    d.timers.advance(1);
    await d.sync.syncNow();
    expect(d.api.calls.filter((c) => c === 'POST /api/sync')).toHaveLength(1);
    d.timers.advance(600); // debounce fires; a retry is pending, so it does not add a request
    await settle();
    expect(d.api.calls.filter((c) => c === 'POST /api/sync')).toHaveLength(1);
  });

  it('syncs when the app becomes visible again, but not more than needed', async () => {
    const d = device(new FakeApi(), { listen: true });
    const account = await signedIn(d);
    d.api.syncs.length = 0;
    const show = async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await settle();
    };

    d.api.seed(account.id, [remoteEvent(1)]);
    await show(); // too soon after the last sync and nothing to send: skipped
    expect(d.api.syncs).toEqual([]);
    expect(await d.events.count()).toBe(0);

    d.timers.advance(60_000);
    await show();
    expect(d.api.syncs).toHaveLength(1);
    expect(await d.events.count()).toBe(1);

    // With work waiting, becoming visible syncs straight away.
    await d.events.append([encounter('a')]);
    await settle();
    await show();
    expect(d.api.log(account.id)).toHaveLength(2);
  });

  it('stops listening once disposed', async () => {
    const d = device(new FakeApi(), { listen: true });
    await signedIn(d);
    d.sync.dispose();
    d.api.syncs.length = 0;
    d.timers.advance(600_000);
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
    await d.events.append([encounter('a')]);
    await settle();
    d.timers.advance(600_000);
    expect(d.api.syncs).toEqual([]);
  });
});

describe('two accounts on one device', () => {
  it('never pushes one account’s events into the other', async () => {
    const d = device();
    const alice = await signedIn(d, 'alice@example.test');
    await d.events.append([encounter('alice-synced')]);
    await d.sync.syncNow();

    // Alice goes offline, studies, and signs out before it could sync.
    d.api.failWith = 'network';
    await d.events.append([encounter('alice-unsynced')]);
    await d.sync.syncNow();
    d.api.failWith = null;
    await d.auth.signOut();
    await d.sync.ready();
    expect(d.sync.status()).toEqual({ state: 'signed-out', pending: 0, lastSyncedAt: null });

    const bob = await signedIn(d, 'bob@example.test');
    await d.events.append([encounter('bob-1')]);
    await d.sync.syncNow();

    expect(d.api.log(bob.id).map((e) => e.itemId)).toEqual(['bob-1']);
    expect(d.api.log(alice.id).map((e) => e.itemId)).toEqual(['alice-synced']);
    expect((await d.events.all('es')).map((e) => (e as { itemId?: string }).itemId)).toEqual([
      'bob-1',
    ]);
    expect(d.sync.status().pending).toBe(0);

    // When Alice returns, her unsynced work finally goes to her own account.
    await d.auth.signOut();
    await d.auth.signIn('alice@example.test', PASSWORD);
    await d.sync.syncNow();
    expect(d.api.log(alice.id).map((e) => e.itemId)).toEqual(['alice-synced', 'alice-unsynced']);
    expect(d.api.log(bob.id)).toHaveLength(1);
  });

  it('refuses to sync when the session belongs to someone else, then follows the real session', async () => {
    const d = device();
    const alice = await signedIn(d, 'alice@example.test');
    const bob = d.api.addUser('bob@example.test', PASSWORD);
    d.api.seed(bob.id, [remoteEvent(1)]);
    await d.events.append([encounter('alice-private')]);

    // Another tab signed in as Bob: the cookie changed underneath this engine.
    d.api.session = bob.id;
    await d.sync.syncNow();
    await d.sync.ready();
    await d.sync.syncNow();

    // Alice's event went nowhere near Bob's account…
    expect(d.api.log(bob.id).map((e) => e.itemId)).toEqual(['es:lex:1']);
    expect(d.api.syncs.every((s) => s.header === s.account)).toBe(true);
    // …it is still hers on this device, and the engine now syncs as Bob.
    expect(await d.events.pendingCount(alice.id)).toBe(1);
    expect(await d.events.owner()).toBe(bob.id);
    expect(ids(await d.events.all('es'))).toEqual([remoteEvent(1).id]);
    expect(d.api.syncs.at(-1)!.header).toBe(bob.id);
    expect(d.api.syncs.every((s) => s.body.push.every((e) => e.itemId !== 'alice-private'))).toBe(
      true,
    );
  });

  it('sends the account header on every request', async () => {
    const api = new FakeApi();
    const seen: Array<string | null> = [];
    const spy: typeof fetch = (input, init) => {
      if (String(input).endsWith('/api/sync'))
        seen.push(new Headers(init?.headers).get(ACCOUNT_HEADER));
      return api.fetch(input, init);
    };
    const d = device(api, { fetch: spy });
    const account = await d.auth.signUp('ada@example.test', PASSWORD);
    await d.sync.syncNow();
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen)).toEqual(new Set([account.id]));
  });
});

describe('app-only mode (no server)', () => {
  it('reports signed out, makes no request and leaves the store alone', async () => {
    const events = createEventStore({ name: freshDbName() });
    // This device belonged to a server once; its learner's data must stay in view.
    await events.setOwner('alice');
    await events.append([encounter('kept')]);

    const calls: string[] = [];
    const auth = {
      current: async () => (calls.push('auth.current'), null),
      signUp: async () => Promise.reject(new Error('unused')),
      signIn: async () => Promise.reject(new Error('unused')),
      signOut: async () => {},
      deleteAccount: async () => {},
      subscribe: () => (calls.push('auth.subscribe'), () => {}),
    };
    const fetchSpy: typeof fetch = async (input) => {
      calls.push(`fetch ${String(input)}`);
      return new Response('{}');
    };
    const timers = manualTimers();
    const sync = createSyncEngine({
      enabled: false,
      events,
      auth,
      fetch: fetchSpy,
      listen: true,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
    });
    cleanups.push(() => {
      sync.dispose();
      events.close();
    });
    const statuses: SyncStatus[] = [];
    sync.subscribe((status) => statuses.push(status));

    await sync.ready();
    await events.append([encounter('more')]);
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    timers.advance(600_000);

    expect(await sync.syncNow()).toEqual({ state: 'signed-out', pending: 0, lastSyncedAt: null });
    expect(sync.status()).toEqual({ state: 'signed-out', pending: 0, lastSyncedAt: null });
    expect(calls).toEqual([]);
    expect(statuses).toEqual([]);
    expect(timers.delays()).toEqual([]);
    expect(await events.owner()).toBe('alice');
    expect(await events.count()).toBe(2);
  });
});
