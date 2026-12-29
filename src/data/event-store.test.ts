import { afterEach, describe, expect, it } from 'vitest';
import type { LearnEvent } from '@/contracts/learner';
import { zWireEvent } from '@/contracts/sync-protocol';
import { byReplayOrder, createEventStore } from './event-store';
import type { LocalEventStore } from './event-store';
import { encounter, freshDbName, ids, profileSet, remoteEvent, settle } from './test-utils';
import { createUuid7 } from './uuid7';

const stores: LocalEventStore[] = [];
function open(name = freshDbName(), now?: () => number): LocalEventStore {
  const store = createEventStore({ name, now });
  stores.push(store);
  return store;
}

afterEach(() => {
  for (const store of stores.splice(0)) store.close();
});

describe('append and replay', () => {
  it('fills in the envelope and returns complete events', async () => {
    const store = open(undefined, () => 5_000);
    const [event] = await store.append([encounter('es:lex:hola')]);

    expect(event).toMatchObject({
      type: 'item.encounter',
      lang: 'es',
      itemId: 'es:lex:hola',
      ts: 5_000,
      v: 1,
    });
    expect(event!.device).toBe(await store.deviceId());
    expect(zWireEvent.safeParse(event).success).toBe(true);
    expect(event!.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(await store.count()).toBe(1);
  });

  it('keeps an explicit timestamp', async () => {
    const store = open();
    const [event] = await store.append([encounter('a', { ts: 42 })]);
    expect(event!.ts).toBe(42);
  });

  it('replays in (ts, id) order, and events appended together keep their order', async () => {
    let time = 10_000;
    const store = open(undefined, () => time);
    const batch = await store.append(
      Array.from({ length: 50 }, (_, i) => encounter(`same-ms-${i}`)),
    );
    time = 9_000; // the clock steps back
    const late = await store.append([encounter('after-clock-step')]);
    const early = await store.append([encounter('backdated', { ts: 1 })]);

    const replay = await store.all('es');
    expect(ids(replay)).toEqual(ids([...early, ...batch, ...late]));
    expect([...replay].sort(byReplayOrder)).toEqual(replay);
    // The page clock never runs backwards, so "later" stays later.
    expect(late[0]!.ts).toBe(10_000);
  });

  it('returns a language together with the account-level events, and those alone for null', async () => {
    const store = open();
    const [es1] = await store.append([encounter('es-1', { ts: 10 })]);
    const [goal] = await store.append([profileSet('weeklyGoalDays', 5, { ts: 20 })]);
    const [fr1] = await store.append([encounter('fr-1', { lang: 'fr', ts: 30 })]);
    const [es2] = await store.append([encounter('es-2', { ts: 40 })]);

    expect(ids(await store.all('es'))).toEqual(ids([es1!, goal!, es2!]));
    expect(ids(await store.all('fr'))).toEqual(ids([goal!, fr1!]));
    expect(ids(await store.all(null))).toEqual(ids([goal!]));
    expect(await store.all('zh')).toEqual([goal]);
    expect(await store.count()).toBe(4);
  });

  it('notifies subscribers of appended events until they unsubscribe', async () => {
    const store = open();
    const seen: LearnEvent[][] = [];
    const stop = store.subscribe((added) => seen.push(added));

    const first = await store.append([encounter('a'), encounter('b')]);
    expect(seen).toEqual([first]);
    await store.append([]);
    expect(seen).toHaveLength(1);

    stop();
    await store.append([encounter('c')]);
    expect(seen).toHaveLength(1);
  });

  it('keeps one stable device id and the log across reopen', async () => {
    const name = freshDbName();
    const first = open(name);
    const device = await first.deviceId();
    const [event] = await first.append([encounter('a')]);
    first.close();

    const second = open(name);
    expect(await second.deviceId()).toBe(device);
    expect(await second.all('es')).toEqual([event]);
  });
});

describe('guest and accounts', () => {
  it('starts as guest', async () => {
    const store = open();
    expect(await store.owner()).toBeNull();
    await store.append([encounter('a')]);
    expect(await store.pendingCount()).toBe(1);
  });

  it('gives guest events to the first account that signs in, and queues them for sync', async () => {
    const store = open();
    const guest = await store.append([encounter('a'), encounter('b')]);

    await store.setOwner('alice');
    expect(await store.owner()).toBe('alice');
    expect(ids(await store.all('es'))).toEqual(ids(guest));
    expect(ids(await store.pending('alice', 10))).toEqual(ids(guest));
    expect(await store.pendingCount(null)).toBe(0);

    const [mine] = await store.append([encounter('c')]);
    expect(ids(await store.pending('alice', 10))).toEqual(ids([...guest, mine!]));
  });

  it('keeps a second account on the same device separate', async () => {
    const store = open();
    await store.append([encounter('guest-1')]);
    await store.setOwner('alice');
    const alice = await store.all('es');
    await store.append([encounter('alice-2')]);

    // Alice signs out; Bob signs in on the same device.
    await store.setOwner(null);
    expect(await store.all('es')).toEqual([]);
    expect(await store.count()).toBe(0);

    await store.setOwner('bob');
    expect(await store.all('es')).toEqual([]);
    const [bobs] = await store.append([encounter('bob-1')]);
    expect(ids(await store.all('es'))).toEqual([bobs!.id]);
    expect(await store.pendingCount('alice')).toBe(2);
    expect(ids(await store.pending('bob', 10))).toEqual([bobs!.id]);

    // Alice comes back to exactly her own log.
    await store.setOwner('alice');
    expect(await store.count()).toBe(2);
    expect((await store.all('es'))[0]).toEqual(alice[0]);
  });

  it('hands later guest events to whoever signs in next, not to the earlier account', async () => {
    const store = open();
    await store.setOwner('alice');
    await store.append([encounter('alice-1')]);
    await store.setOwner(null);
    const [guest] = await store.append([encounter('guest-after-alice')]);

    await store.setOwner('bob');
    expect(ids(await store.all('es'))).toEqual([guest!.id]);
    await store.setOwner('alice');
    expect(await store.count()).toBe(1);
  });

  it('remembers the owner across reopen', async () => {
    const name = freshDbName();
    const first = open(name);
    await first.setOwner('alice');
    await first.append([encounter('a')]);
    first.close();

    const second = open(name);
    expect(await second.owner()).toBe('alice');
    expect(await second.count()).toBe(1);
  });

  it('tells subscribers what became visible when the account changes', async () => {
    const store = open();
    await store.setOwner('alice');
    const [old] = await store.append([encounter('alice-earlier')]);
    await store.setOwner(null);
    await store.append([encounter('guest')]);

    const seen: string[][] = [];
    store.subscribe((added) => seen.push(ids(added)));
    await store.setOwner('alice');
    // The guest event was already on screen; Alice's earlier event is what is new.
    expect(seen).toEqual([[old!.id]]);
    expect(await store.count()).toBe(2);
  });

  it('makes a read that follows an account switch wait for it', async () => {
    const store = open();
    await store.append([encounter('guest')]);
    void store.setOwner('alice'); // not awaited, like a listener would start it
    expect(await store.owner()).toBe('alice');
    expect(await store.pendingCount()).toBe(1);
    const [next] = await store.append([encounter('alice')]);
    expect(ids(await store.pending('alice', 10))).toContain(next!.id);
  });
});

describe('sync support', () => {
  it('lists unsynced events oldest first and stops listing them once synced', async () => {
    const store = open();
    await store.setOwner('alice');
    const events = await store.append([
      encounter('c', { ts: 30 }),
      encounter('a', { ts: 10 }),
      encounter('b', { ts: 20 }),
    ]);
    const byTime = [...events].sort(byReplayOrder);

    expect(ids(await store.pending('alice', 2))).toEqual(ids(byTime.slice(0, 2)));
    await store.markSynced('alice', ids(byTime.slice(0, 2)));
    expect(ids(await store.pending('alice', 10))).toEqual([byTime[2]!.id]);
    expect(await store.pendingCount('alice')).toBe(1);

    await store.markRejected('alice', [byTime[2]!.id]);
    expect(await store.pendingCount('alice')).toBe(0);
    expect(await store.count()).toBe(3); // set aside, not deleted
  });

  it('never flags another account’s events', async () => {
    const store = open();
    await store.setOwner('alice');
    const [event] = await store.append([encounter('a')]);
    await store.markSynced('bob', [event!.id]);
    expect(await store.pendingCount('alice')).toBe(1);
  });

  it('merges remote events once, skips ones it already has, and notifies', async () => {
    const store = open();
    await store.setOwner('alice');
    const [local] = await store.append([encounter('local', { ts: 1_500 })]);
    const seen: string[][] = [];
    store.subscribe((added) => seen.push(ids(added)));

    const remote = [remoteEvent(2), remoteEvent(1)];
    const added = await store.mergeRemote('alice', [...remote, local!, remote[0]!]);
    expect(ids(added)).toEqual(ids([remote[1]!, remote[0]!])); // replay order
    expect(seen).toEqual([ids(added)]);

    // Our own event came back from the server: it is confirmed, not duplicated.
    expect(await store.pendingCount('alice')).toBe(0);
    expect(await store.mergeRemote('alice', remote)).toEqual([]);
    expect(seen).toHaveLength(1);

    expect(ids(await store.all('es'))).toEqual(ids([remote[1]!, remote[0]!, local!]));
    expect(await store.all('es')).toContainEqual(remote[0]);
  });

  it('stores remote events for an account that is not on screen without notifying', async () => {
    const store = open();
    await store.setOwner('bob');
    const seen: unknown[] = [];
    store.subscribe((added) => seen.push(added));

    await store.mergeRemote('alice', [remoteEvent(1)]);
    expect(seen).toEqual([]);
    expect(await store.count()).toBe(0);
    await store.setOwner('alice');
    expect(await store.count()).toBe(1);
  });

  it('keeps a sync position per account', async () => {
    const store = open();
    expect(await store.syncState('alice')).toEqual({ cursor: null, lastSyncedAt: null });
    await store.setSyncState('alice', { cursor: '12' });
    await store.setSyncState('alice', { lastSyncedAt: 99 });
    await store.setSyncState('bob', { cursor: '3' });
    expect(await store.syncState('alice')).toEqual({ cursor: '12', lastSyncedAt: 99 });
    expect(await store.syncState('bob')).toEqual({ cursor: '3', lastSyncedAt: null });
  });
});

describe('removing data', () => {
  it('purges one account and leaves the others', async () => {
    const store = open();
    await store.setOwner('alice');
    await store.append([encounter('a')]);
    await store.setSyncState('alice', { cursor: '5' });
    await store.setOwner('bob');
    await store.append([encounter('b')]);

    await store.purge('alice');
    expect(await store.count()).toBe(1);
    expect(await store.syncState('alice')).toEqual({ cursor: null, lastSyncedAt: null });
    await store.setOwner('alice');
    expect(await store.count()).toBe(0);
  });

  it('clears the device: events, sync positions and the device id', async () => {
    const store = open();
    const device = await store.deviceId();
    await store.setOwner('alice');
    await store.append([encounter('a')]);
    await store.setSyncState('alice', { cursor: '5' });
    const seen: unknown[] = [];
    store.subscribe((added) => seen.push(added));

    await store.clear();
    expect(seen).toEqual([[]]); // "reload"
    expect(await store.count()).toBe(0);
    expect(await store.syncState('alice')).toEqual({ cursor: null, lastSyncedAt: null });
    expect(await store.deviceId()).not.toBe(device);
    // Who is signed in is not the store's to forget.
    expect(await store.owner()).toBe('alice');
  });
});

describe('two tabs', () => {
  it('forwards events appended in another tab', async () => {
    const name = freshDbName();
    const tabA = open(name);
    const tabB = open(name);
    await tabB.count();
    const seen: string[][] = [];
    tabB.subscribe((added) => seen.push(ids(added)));

    const added = await tabA.append([encounter('from-a')]);
    await settle();
    expect(seen).toEqual([ids(added)]);
    expect(ids(await tabB.all('es'))).toEqual(ids(added));
  });
});

describe('uuid7', () => {
  it('is always increasing, even within one millisecond and across a clock step back', () => {
    let time = 1_700_000_000_000;
    const next = createUuid7(() => time);
    const out: string[] = [];
    for (let i = 0; i < 5_000; i++) out.push(next());
    time -= 60_000;
    for (let i = 0; i < 100; i++) out.push(next());
    time += 120_000;
    out.push(next());

    expect(new Set(out).size).toBe(out.length);
    expect([...out].sort()).toEqual(out);
    for (const id of out)
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('encodes the time it was made', () => {
    const id = createUuid7(() => 0x0123456789ab)();
    expect(id.startsWith('01234567-89ab-7')).toBe(true);
  });
});
