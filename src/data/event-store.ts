/**
 * The learner's event log on this device (IndexedDB via Dexie).
 *
 * - Append-only. Learner state is derived elsewhere by replaying events in (ts, id) order.
 * - Guest first: with nobody signed in, events have no owner. When an account signs in, the
 *   guest events on the device become that account's and are queued for sync.
 * - Every read is scoped to the current owner, so a second account on the same device never
 *   sees the first one's log.
 */
import type { LangCode } from '@/contracts/languages';
import type { LearnEvent, NewEvent } from '@/contracts/learner';
import type { EventStore } from '@/contracts/services';
import { DEFAULT_DB_NAME, GUEST, LocalDb, NO_LANG, prefixRange } from './db';
import type { EventKey, EventRow } from './db';
import { createUuid7 } from './uuid7';

export interface EventStoreOptions {
  /** IndexedDB database name. Leave unset in the app; tests give each simulated device its own. */
  name?: string;
  now?: () => number;
}

export interface SyncPosition {
  /** Server cursor of the last pull; null before the first one. */
  cursor: string | null;
  lastSyncedAt: number | null;
}

/** What the sync engine needs beyond the public `EventStore` contract. */
export interface LocalEventStore extends EventStore {
  /**
   * `all(lang)` returns that language's events merged with the account-level ones (lang null),
   * since a language's state also depends on account-level preferences; `all(null)` returns the
   * account-level events alone. Always in replay order (ts, then id), for the current owner.
   *
   * Listeners passed to `subscribe` receive events that became visible: appended here, pulled
   * from another device (these can be older than events already seen — re-sort or call `all`
   * again), or revealed by an account change. An empty array means "reload" (data was cleared).
   */
  all(lang: LangCode | null): Promise<LearnEvent[]>;

  /** Account whose log is active; null while signed out (guest). */
  owner(): Promise<string | null>;
  /**
   * Switch the active account. Signing in adopts any guest events on this device into the
   * account and queues them for sync. Other accounts' events stay stored but out of view.
   */
  setOwner(owner: string | null): Promise<void>;

  /** Unsynced events of one account, oldest first. */
  pending(owner: string, limit: number): Promise<LearnEvent[]>;
  /** How many events are waiting to be pushed (for the current owner when none is given). */
  pendingCount(owner?: string | null): Promise<number>;
  markSynced(owner: string, ids: string[]): Promise<void>;
  /** Park events the server refused so they stop blocking the queue. They stay on this device. */
  markRejected(owner: string, ids: string[]): Promise<void>;
  /**
   * Put parked events back in the queue for another try (the refusal may have been the server's
   * fault), unless they have already been refused `maxRejections` times. Returns how many.
   */
  requeueRejected(owner: string, maxRejections?: number): Promise<number>;
  /** Store events pulled from the server, skipping ones already here. Returns the new ones. */
  mergeRemote(owner: string, events: LearnEvent[]): Promise<LearnEvent[]>;
  /** Where this device's pull stands for an account, and when it last completed a sync. */
  syncState(owner: string): Promise<SyncPosition>;
  setSyncState(owner: string, patch: Partial<SyncPosition>): Promise<void>;

  /** Every event of the current owner — all languages and account-level — in replay order. */
  exportEvents(): Promise<LearnEvent[]>;
  /**
   * Add complete events (from an export) to the current owner's log, keeping their id, ts and
   * device. Ones already there are skipped; new ones are queued for sync. Returns the new ones.
   */
  importEvents(events: LearnEvent[]): Promise<LearnEvent[]>;

  /** Remove one account's events and sync position from this device. */
  purge(owner: string): Promise<void>;
  /** Remove all events, sync positions and the device id, but stay with the current owner. */
  clear(): Promise<void>;
  /** Remove everything, as if the app had never been used on this device. */
  erase(): Promise<void>;
  close(): void;
  /** IndexedDB database name. */
  readonly name: string;
}

type Listener = (added: LearnEvent[]) => void;

type Broadcast =
  { kind: 'added'; owner: string; ids: string[] } | { kind: 'owner' } | { kind: 'cleared' };

const openStores = new Set<DexieEventStore>();

/** Stores currently open in this page (used by clearLocalData). */
export function openEventStores(): LocalEventStore[] {
  return [...openStores];
}

export function byReplayOrder(a: LearnEvent, b: LearnEvent): number {
  return a.ts - b.ts || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function toRow(event: LearnEvent, owner: string, synced: 0 | 1): EventRow {
  return {
    id: event.id,
    ts: event.ts,
    lang: event.lang ?? NO_LANG,
    type: event.type,
    owner,
    synced,
    event,
  };
}

function mergeSorted(a: LearnEvent[], b: LearnEvent[]): LearnEvent[] {
  if (a.length === 0) return b;
  if (b.length === 0) return a;
  const out: LearnEvent[] = new Array(a.length + b.length);
  let i = 0;
  let j = 0;
  let k = 0;
  while (i < a.length && j < b.length)
    out[k++] = byReplayOrder(a[i]!, b[j]!) <= 0 ? a[i++]! : b[j++]!;
  while (i < a.length) out[k++] = a[i++]!;
  while (j < b.length) out[k++] = b[j++]!;
  return out;
}

class DexieEventStore implements LocalEventStore {
  readonly name: string;
  private readonly db: LocalDb;
  private readonly now: () => number;
  private readonly nextId: () => string;
  private readonly listeners = new Set<Listener>();
  private readonly channel: BroadcastChannel | null;
  /** Serialises writes and account switches; reads wait for whatever is queued when they start. */
  private tail: Promise<unknown>;
  private ownerKey = GUEST;
  private device: string | null = null;
  private lastTs = 0;

  constructor(options: EventStoreOptions) {
    const name = options.name ?? DEFAULT_DB_NAME;
    this.name = name;
    this.db = new LocalDb(name);
    this.now = options.now ?? Date.now;
    this.nextId = createUuid7(this.now);
    // If the database cannot be opened, each operation reports that itself when it runs.
    this.tail = this.loadOwner().catch(() => undefined);
    this.channel =
      typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(`${name}:events`);
    if (this.channel) {
      (this.channel as { unref?: () => void }).unref?.(); // Node only: do not keep a test process alive
      this.channel.onmessage = (message) => void this.onBroadcast(message.data as Broadcast);
    }
    openStores.add(this);
  }

  /* ───────────── EventStore ───────────── */

  append(events: NewEvent[]): Promise<LearnEvent[]> {
    if (events.length === 0) return Promise.resolve([]);
    return this.exclusive(async () => {
      const device = await this.loadDevice();
      const owner = this.ownerKey;
      const rows: EventRow[] = events.map((input) => {
        const event = {
          ...input,
          id: this.nextId(),
          ts: input.ts ?? this.tick(),
          device,
          v: 1,
        } as LearnEvent;
        return {
          id: event.id,
          ts: event.ts,
          lang: event.lang ?? NO_LANG,
          type: event.type,
          owner,
          synced: 0,
          event,
        };
      });
      await this.db.events.bulkAdd(rows);
      const added = rows.map((row) => row.event);
      this.emit(added);
      this.broadcast({ kind: 'added', owner, ids: added.map((e) => e.id) });
      return added;
    });
  }

  async all(lang: LangCode | null): Promise<LearnEvent[]> {
    await this.tail;
    const owner = this.ownerKey;
    return this.db.transaction('r', this.db.events, async () => {
      const account = await this.range(owner, NO_LANG);
      if (lang === null) return account;
      return mergeSorted(await this.range(owner, lang), account);
    });
  }

  async count(): Promise<number> {
    await this.tail;
    const [lower, upper] = prefixRange([this.ownerKey]);
    return this.db.events.where('[owner+lang+ts+id]').between(lower, upper).count();
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async deviceId(): Promise<string> {
    await this.tail;
    return this.loadDevice();
  }

  /* ───────────── ownership ───────────── */

  async owner(): Promise<string | null> {
    await this.tail;
    return this.ownerKey === GUEST ? null : this.ownerKey;
  }

  setOwner(owner: string | null): Promise<void> {
    const next = owner ?? GUEST;
    return this.exclusive(async () => {
      if (next === this.ownerKey) return;
      const revealed = await this.db.transaction('rw', this.db.events, this.db.meta, async () => {
        // What the new owner already had here, before any guest events are adopted.
        const existing = await this.ownedBy(next);
        if (next !== GUEST) await this.adoptGuestEvents(next);
        await this.db.meta.put({ key: 'owner', value: next });
        return existing;
      });
      const wasGuest = this.ownerKey === GUEST;
      this.ownerKey = next;
      // Coming from guest, the adopted events were already visible; only the account's earlier
      // events are news. Coming from another account, the whole view changes.
      this.emit(wasGuest && next !== GUEST ? revealed : await this.ownedBy(next));
      this.broadcast({ kind: 'owner' });
    });
  }

  /** Move the guest log into an account's. An event the account already has is not duplicated. */
  private async adoptGuestEvents(owner: string): Promise<void> {
    const [lower, upper] = prefixRange([GUEST]);
    const guest = await this.db.events.where('[owner+lang+ts+id]').between(lower, upper).toArray();
    if (guest.length === 0) return;
    const already = await this.db.events.bulkGet(guest.map((row): EventKey => [owner, row.id]));
    const adopted = guest
      .filter((_, i) => already[i] === undefined)
      .map((row): EventRow => ({ ...row, owner, synced: 0, rejections: undefined }));
    await this.db.events.bulkDelete(guest.map((row): EventKey => [GUEST, row.id]));
    if (adopted.length > 0) await this.db.events.bulkAdd(adopted);
  }

  /* ───────────── sync support ───────────── */

  async pending(owner: string, limit: number): Promise<LearnEvent[]> {
    const [lower, upper] = prefixRange([owner, 0]);
    const rows = await this.db.events
      .where('[owner+synced+ts+id]')
      .between(lower, upper)
      .limit(limit)
      .toArray();
    return rows.map((row) => row.event);
  }

  async pendingCount(owner?: string | null): Promise<number> {
    if (owner === undefined) await this.tail;
    const key = owner === undefined ? this.ownerKey : (owner ?? GUEST);
    const [lower, upper] = prefixRange([key, 0]);
    return this.db.events.where('[owner+synced+ts+id]').between(lower, upper).count();
  }

  async markSynced(owner: string, ids: string[]): Promise<void> {
    await this.flag(owner, ids, 1);
  }

  async markRejected(owner: string, ids: string[]): Promise<void> {
    await this.flag(owner, ids, 2);
  }

  async requeueRejected(owner: string, maxRejections = 3): Promise<number> {
    const [lower, upper] = prefixRange([owner, 2]);
    let requeued = 0;
    await this.db.events
      .where('[owner+synced+ts+id]')
      .between(lower, upper)
      .modify((row) => {
        if ((row.rejections ?? 0) >= maxRejections) return;
        row.synced = 0;
        requeued += 1;
      });
    return requeued;
  }

  async mergeRemote(owner: string, events: LearnEvent[]): Promise<LearnEvent[]> {
    if (events.length === 0) return [];
    const added = await this.db.transaction('rw', this.db.events, async () => {
      const unique = [...new Map(events.map((e) => [e.id, e])).values()];
      const existing = await this.db.events.bulkGet(unique.map((e): EventKey => [owner, e.id]));
      const fresh: EventRow[] = [];
      const confirmed: EventKey[] = [];
      unique.forEach((event, i) => {
        const row = existing[i];
        if (!row) fresh.push(toRow(event, owner, 1));
        // The server has it, so it no longer needs pushing.
        else if (row.synced !== 1) confirmed.push([owner, row.id]);
      });
      if (fresh.length > 0) await this.db.events.bulkAdd(fresh);
      if (confirmed.length > 0)
        await this.db.events.where('[owner+id]').anyOf(confirmed).modify({ synced: 1 });
      return fresh.map((row) => row.event);
    });
    this.announce(owner, added);
    return added;
  }

  async syncState(owner: string): Promise<SyncPosition> {
    const row = await this.db.meta.get(`sync:${owner}`);
    const value = row?.value as { cursor?: unknown; lastSyncedAt?: unknown } | undefined;
    return {
      cursor: typeof value?.cursor === 'string' ? value.cursor : null,
      lastSyncedAt: typeof value?.lastSyncedAt === 'number' ? value.lastSyncedAt : null,
    };
  }

  async setSyncState(owner: string, patch: Partial<SyncPosition>): Promise<void> {
    await this.db.transaction('rw', this.db.meta, async () => {
      const current = await this.syncState(owner);
      await this.db.meta.put({ key: `sync:${owner}`, value: { ...current, ...patch } });
    });
  }

  /* ───────────── export / import ───────────── */

  async exportEvents(): Promise<LearnEvent[]> {
    await this.tail;
    return this.ownedBy(this.ownerKey);
  }

  importEvents(events: LearnEvent[]): Promise<LearnEvent[]> {
    if (events.length === 0) return Promise.resolve([]);
    return this.exclusive(async () => {
      const owner = this.ownerKey;
      const added = await this.db.transaction('rw', this.db.events, async () => {
        const unique = [...new Map(events.map((e) => [e.id, e])).values()];
        const existing = await this.db.events.bulkGet(unique.map((e): EventKey => [owner, e.id]));
        // Unsynced: a signed-in device pushes them, so an import reaches the learner's other devices.
        const fresh = unique
          .filter((_, i) => existing[i] === undefined)
          .map((event) => toRow(event, owner, 0));
        if (fresh.length > 0) await this.db.events.bulkAdd(fresh);
        return fresh.map((row) => row.event);
      });
      this.announce(owner, added);
      return added;
    });
  }

  /* ───────────── housekeeping ───────────── */

  purge(owner: string): Promise<void> {
    return this.exclusive(async () => {
      await this.db.transaction('rw', this.db.events, this.db.meta, async () => {
        const [lower, upper] = prefixRange([owner]);
        await this.db.events.where('[owner+lang+ts+id]').between(lower, upper).delete();
        await this.db.meta.delete(`sync:${owner}`);
      });
      if (owner === this.ownerKey) {
        this.emit([]);
        this.broadcast({ kind: 'cleared' });
      }
    });
  }

  clear(): Promise<void> {
    return this.wipe(true);
  }

  erase(): Promise<void> {
    return this.wipe(false);
  }

  private wipe(keepOwner: boolean): Promise<void> {
    return this.exclusive(async () => {
      await this.db.transaction('rw', this.db.events, this.db.meta, async () => {
        await this.db.events.clear();
        // After `clear` the owner survives: who is signed in is the auth client's to decide.
        const owner = keepOwner ? await this.db.meta.get('owner') : undefined;
        await this.db.meta.clear();
        if (owner) await this.db.meta.put(owner);
      });
      if (!keepOwner) this.ownerKey = GUEST;
      this.device = null;
      this.emit([]);
      this.broadcast({ kind: keepOwner ? 'cleared' : 'owner' });
    });
  }

  close(): void {
    openStores.delete(this);
    this.listeners.clear();
    this.channel?.close();
    this.db.close();
  }

  /* ───────────── internals ───────────── */

  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.tail.then(task, task);
    this.tail = run.catch(() => undefined);
    return run;
  }

  private async loadOwner(): Promise<void> {
    const row = await this.db.meta.get('owner');
    this.ownerKey = typeof row?.value === 'string' ? row.value : GUEST;
  }

  private async loadDevice(): Promise<string> {
    if (this.device) return this.device;
    this.device = await this.db.transaction('rw', this.db.meta, async () => {
      const row = await this.db.meta.get('device');
      if (typeof row?.value === 'string') return row.value;
      const id = crypto.randomUUID();
      await this.db.meta.put({ key: 'device', value: id });
      return id;
    });
    return this.device;
  }

  /** Events of the current owner, without waiting for queued work (for use inside it). */
  private count0(): Promise<number> {
    const [lower, upper] = prefixRange([this.ownerKey]);
    return this.db.events.where('[owner+lang+ts+id]').between(lower, upper).count();
  }

  /** Wall clock that never runs backwards within this page. */
  private tick(): number {
    this.lastTs = Math.max(this.lastTs, Math.floor(this.now()));
    return this.lastTs;
  }

  private async range(owner: string, lang: string): Promise<LearnEvent[]> {
    const [lower, upper] = prefixRange([owner, lang]);
    const rows = await this.db.events.where('[owner+lang+ts+id]').between(lower, upper).toArray();
    return rows.map((row) => row.event);
  }

  private async ownedBy(owner: string): Promise<LearnEvent[]> {
    const [lower, upper] = prefixRange([owner]);
    const rows = await this.db.events.where('[owner+lang+ts+id]').between(lower, upper).toArray();
    return rows.map((row) => row.event).sort(byReplayOrder);
  }

  private async flag(owner: string, ids: string[], synced: 1 | 2): Promise<void> {
    if (ids.length === 0) return;
    await this.db.events
      .where('[owner+id]')
      .anyOf(ids.map((id): EventKey => [owner, id]))
      .modify((row) => {
        if (row.synced !== 0) return;
        row.synced = synced;
        if (synced === 2) row.rejections = (row.rejections ?? 0) + 1;
      });
  }

  /** Tell this tab's listeners (if the owner is on screen) and the other tabs about new events. */
  private announce(owner: string, added: LearnEvent[]): void {
    if (added.length === 0) return;
    added.sort(byReplayOrder);
    if (owner === this.ownerKey) this.emit(added);
    this.broadcast({ kind: 'added', owner, ids: added.map((e) => e.id) });
  }

  private emit(added: LearnEvent[]): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(added);
      } catch (err) {
        console.error('[events] listener failed', err);
      }
    }
  }

  private broadcast(message: Broadcast): void {
    try {
      this.channel?.postMessage(message);
    } catch {
      // Other tabs catch up on their next read.
    }
  }

  /** Another tab of the app changed the shared database. */
  private async onBroadcast(message: Broadcast): Promise<void> {
    try {
      if (message.kind === 'added') {
        await this.tail;
        if (message.owner !== this.ownerKey) return;
        const rows = await this.db.events.bulkGet(
          message.ids.map((id): EventKey => [message.owner, id]),
        );
        const mine = rows
          .filter((row): row is EventRow => row !== undefined)
          .map((row) => row.event);
        if (mine.length > 0) this.emit(mine.sort(byReplayOrder));
      } else if (message.kind === 'owner') {
        await this.exclusive(async () => {
          const before = this.ownerKey;
          await this.loadOwner();
          this.device = null; // the other tab may have erased the device
          if (this.ownerKey !== before) this.emit(await this.ownedBy(this.ownerKey));
          else if ((await this.count0()) === 0) this.emit([]);
        });
      } else {
        this.device = null;
        this.emit([]);
      }
    } catch {
      // The database was closed or deleted under us; nothing to forward.
    }
  }
}

export function createEventStore(options: EventStoreOptions = {}): LocalEventStore {
  return new DexieEventStore(options);
}
