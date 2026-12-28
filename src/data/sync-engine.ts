/**
 * Keeps this device's event log and the account's log on the server in step.
 *
 * One round trip does both directions: push unsynced events (≤ SYNC_MAX_PUSH), pull everything
 * after the stored cursor; repeat until the server says there is no more. Events are a set, so
 * merging is a union by id and nothing can conflict.
 *
 * When it runs: sign-in, app open, the app becoming visible again, the network coming back, and
 * a moment after new events are appended. There is no background sync (iOS has none for web
 * apps) — syncing whenever the app is opened or shown is the design.
 */
import type { LearnEvent } from '@/contracts/learner';
import type { Account, AuthClient, SyncEngine, SyncStatus } from '@/contracts/services';
import { SYNC_MAX_PULL, SYNC_MAX_PUSH, zSyncResponse } from '@/contracts/sync-protocol';
import type { SyncRequest, WireEvent } from '@/contracts/sync-protocol';
import type { LocalEventStore } from './event-store';
import { ACCOUNT_HEADER, SYNC_MAX_BATCH_BYTES, checkWireEvent } from './wire';

type TimerId = ReturnType<typeof setTimeout>;

export interface SyncEngineOptions {
  events: LocalEventStore;
  auth: AuthClient;
  /**
   * False in app-only mode (the app is hosted statically, no server): the engine then reports
   * "signed out", does nothing and never makes a request. Default true.
   */
  enabled?: boolean;
  fetch?: typeof fetch;
  /** Defaults to the same-origin sync route. */
  endpoint?: string;
  /** Listen for visibility and network changes. Default: on whenever there is a document. */
  listen?: boolean;
  /** Quiet period after an append before syncing. */
  debounceMs?: number;
  /** Retry delays after a failure: base, doubling, capped. */
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  /** Give up on a request that has not answered in this long. */
  requestTimeoutMs?: number;
  /** Injectable for tests. */
  now?: () => number;
  random?: () => number;
  setTimeout?: (fn: () => void, ms: number) => TimerId;
  clearTimeout?: (id: TimerId) => void;
  /** Injectable for tests; defaults to navigator.onLine. */
  isOnline?: () => boolean;
}

export interface LocalSyncEngine extends SyncEngine {
  /** Resolves once the first session check and account switch are done. */
  ready(): Promise<void>;
  /** Remove listeners and timers. */
  dispose(): void;
}

/** A failed round trip. `offline` = the request never got an answer. */
class SyncFailure extends Error {
  constructor(
    readonly kind: 'offline' | 'error',
    message: string,
    /** Seconds the server asked us to wait. */
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}

const MIN_VISIBLE_INTERVAL_MS = 15_000;
/** Error codes with which the sync API refuses the events in a push (see server/sync.ts). */
const EVENT_REFUSALS = new Set(['invalid_event', 'invalid_request', 'payload_too_large']);

class Engine implements LocalSyncEngine {
  private readonly events: LocalEventStore;
  private readonly auth: AuthClient;
  private readonly fetchFn: typeof fetch;
  private readonly endpoint: string;
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => TimerId;
  private readonly clearTimer: (id: TimerId) => void;
  private readonly isOnline: () => boolean;
  private readonly debounceMs: number;
  private readonly backoffBaseMs: number;
  private readonly backoffMaxMs: number;
  private readonly requestTimeoutMs: number;

  private readonly listeners = new Set<(status: SyncStatus) => void>();
  private readonly cleanups: Array<() => void> = [];

  private current: SyncStatus = { state: 'signed-out', pending: 0, lastSyncedAt: null };
  private accountId: string | null = null;
  /** The account switch in progress, if any. Syncs wait for it. */
  private transition: Promise<void> = Promise.resolve();
  private readonly started: Promise<void>;
  private inflight: Promise<SyncStatus> | null = null;
  private rerun = false;
  private failures = 0;
  private retryTimer: TimerId | null = null;
  private debounceTimer: TimerId | null = null;
  private lastAttemptAt = 0;
  /** True while a pull is being written to the store. */
  private merging = false;
  private disposed = false;

  constructor(options: SyncEngineOptions) {
    this.events = options.events;
    this.auth = options.auth;
    this.fetchFn = options.fetch ?? ((input, init) => fetch(input, init));
    this.endpoint = options.endpoint ?? '/api/sync';
    this.now = options.now ?? Date.now;
    this.random = options.random ?? Math.random;
    this.setTimer = options.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = options.clearTimeout ?? ((id) => clearTimeout(id));
    this.isOnline =
      options.isOnline ?? (() => typeof navigator === 'undefined' || navigator.onLine !== false);
    this.debounceMs = options.debounceMs ?? 2_500;
    this.backoffBaseMs = options.backoffBaseMs ?? 2_000;
    this.backoffMaxMs = options.backoffMaxMs ?? 5 * 60_000;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 30_000;

    // Sign-in / sign-out. setOwner is started synchronously inside the callback, so anything
    // that reads the store after `await auth.signIn()` already waits for the switch.
    let notified = false;
    // `first`: our auth client runs this listener before any other, so the store is already
    // switching when the rest of the app hears about the change. (Other clients ignore it.)
    const subscribe = this.auth.subscribe.bind(this.auth) as (
      listener: (account: Account | null) => void,
      options?: { first?: boolean },
    ) => () => void;
    this.cleanups.push(
      subscribe(
        (account) => {
          notified = true;
          void this.applyAccount(account);
        },
        { first: true },
      ),
    );
    // New local events: update the pending count now, sync shortly. (The store also notifies
    // when we merge a pull; those events came from the server and need no sync of their own.)
    this.cleanups.push(this.events.subscribe(() => void this.onStoreChange(this.merging)));
    if (options.listen ?? typeof document !== 'undefined') this.listenToBrowser();

    // App open: find out who is signed in, then sync. If the auth client has announced a change
    // in the meantime (a sign-in can finish before this check does), that newer answer stands.
    this.started = this.auth
      .current()
      .then((account) => (notified ? this.transition : this.applyAccount(account, true)))
      .catch(() => undefined);
  }

  /* ───────────── SyncEngine ───────────── */

  status(): SyncStatus {
    return { ...this.current };
  }

  subscribe(listener: (status: SyncStatus) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  syncNow(): Promise<SyncStatus> {
    if (this.inflight) {
      // Coalesce: one more pass after the running one, so events appended meanwhile still go out.
      this.rerun = true;
      return this.inflight;
    }
    this.inflight = this.loop().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  ready(): Promise<void> {
    return this.started.then(() => this.transition);
  }

  dispose(): void {
    this.disposed = true;
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    this.clearRetry();
    if (this.debounceTimer !== null) this.clearTimer(this.debounceTimer);
    this.debounceTimer = null;
    this.listeners.clear();
  }

  /* ───────────── account changes ───────────── */

  private applyAccount(account: Account | null, initial = false): Promise<void> {
    const id = account?.id ?? null;
    const changed = id !== this.accountId;
    this.accountId = id;
    // Start the switch right away (see the note in the constructor).
    const switched = this.events.setOwner(id);
    this.transition = switched
      .then(async () => {
        const state = id ? await this.events.syncState(id) : { lastSyncedAt: null };
        // Events an earlier session had refused get another chance: the fault may have been the server's.
        if (id && (changed || initial)) await this.events.requeueRejected(id);
        const pending = await this.events.pendingCount(id);
        if (this.accountId !== id) return; // superseded by a newer change
        if (!id) {
          this.clearRetry();
          this.failures = 0;
          this.update({ state: 'signed-out', pending, lastSyncedAt: null, error: undefined });
          return;
        }
        const fresh = changed || this.current.state === 'signed-out';
        this.update({
          state: fresh ? 'idle' : this.current.state,
          pending,
          lastSyncedAt: state.lastSyncedAt,
          error: fresh ? undefined : this.current.error,
        });
        if (changed || initial) {
          this.failures = 0;
          void this.syncNow();
        }
      })
      .catch((err: unknown) => {
        console.error('[sync] could not switch account', err);
      });
    return this.transition;
  }

  /* ───────────── triggers ───────────── */

  private listenToBrowser(): void {
    const on = (target: EventTarget, type: string, handler: () => void) => {
      target.addEventListener(type, handler);
      this.cleanups.push(() => target.removeEventListener(type, handler));
    };
    on(document, 'visibilitychange', () => {
      if (document.visibilityState === 'visible') this.request('visible');
      else if (this.current.pending > 0) this.request('hidden'); // try to get work out before the app is suspended
    });
    if (typeof window !== 'undefined') {
      on(window, 'pageshow', () => this.request('visible'));
      on(window, 'online', () => this.request('online'));
      on(window, 'offline', () => {
        if (this.accountId) this.update({ state: 'offline' });
      });
    }
  }

  /** An automatic trigger. Unlike syncNow(), it respects the retry schedule. */
  private request(reason: 'visible' | 'hidden' | 'online' | 'append'): void {
    if (this.disposed || !this.accountId) return;
    if (reason === 'online') {
      this.failures = 0;
    } else {
      if (this.retryTimer !== null) return; // a retry is already scheduled
      if (
        reason === 'visible' &&
        this.current.pending === 0 &&
        this.now() - this.lastAttemptAt < MIN_VISIBLE_INTERVAL_MS
      )
        return;
    }
    void this.syncNow();
  }

  private async onStoreChange(fromPull: boolean): Promise<void> {
    try {
      const pending = await this.events.pendingCount(this.accountId);
      if (this.disposed) return;
      this.update({ pending });
      if (fromPull || !this.accountId || pending === 0) return; // nothing new of ours to send
      if (this.debounceTimer !== null) this.clearTimer(this.debounceTimer);
      this.debounceTimer = this.setTimer(() => {
        this.debounceTimer = null;
        this.request('append');
      }, this.debounceMs);
    } catch {
      // The store was closed; nothing to do.
    }
  }

  /* ───────────── the sync itself ───────────── */

  private async loop(): Promise<SyncStatus> {
    await this.started;
    for (;;) {
      // A call that arrives from here on gets its own pass; earlier ones are served by this one.
      this.rerun = false;
      await this.transition;
      const owner = this.accountId;
      try {
        await this.runOnce();
      } catch (err) {
        // Only the local store can fail here (closed, or the browser refused the write).
        if (!this.disposed) {
          console.error('[sync] local storage error', err);
          this.update({ state: 'error', error: 'This device could not save sync data.' });
        }
        break;
      }
      // The run may have caused an account change (an expired session, another account's cookie).
      await this.transition;
      if (this.disposed) break;
      if (this.accountId !== owner) continue; // switched mid-run: sync for the account we have now
      if (!this.rerun || this.current.state !== 'idle') break;
    }
    return this.status();
  }

  private async runOnce(): Promise<void> {
    const owner = this.accountId;
    if (!owner) {
      this.update({
        state: 'signed-out',
        pending: await this.events.pendingCount(null),
        lastSyncedAt: null,
        error: undefined,
      });
      return;
    }
    this.clearRetry();
    // This run sends everything that is waiting, so a pending "sync soon" has nothing left to do.
    if (this.debounceTimer !== null) this.clearTimer(this.debounceTimer);
    this.debounceTimer = null;
    if (!this.isOnline()) {
      this.update({
        state: 'offline',
        pending: await this.events.pendingCount(owner),
        error: undefined,
      });
      return; // the `online` event starts the next attempt
    }

    this.lastAttemptAt = this.now();
    this.update({
      state: 'syncing',
      pending: await this.events.pendingCount(owner),
      error: undefined,
    });
    try {
      const quotaFull = await this.exchange(owner);
      if (this.accountId !== owner) return;
      const lastSyncedAt = this.now();
      await this.events.setSyncState(owner, { lastSyncedAt });
      const pending = await this.events.pendingCount(owner);
      this.failures = 0;
      this.update(
        quotaFull
          ? {
              state: 'error',
              pending,
              lastSyncedAt,
              error: 'Sync storage for this account is full.',
            }
          : { state: 'idle', pending, lastSyncedAt, error: undefined },
      );
    } catch (err) {
      if (this.accountId !== owner) return;
      const failure = err instanceof SyncFailure ? err : new SyncFailure('error', 'Sync failed.');
      if (!(err instanceof SyncFailure)) console.error('[sync] unexpected error', err);
      const pending = await this.events.pendingCount(owner).catch(() => this.current.pending);
      this.update({
        state: failure.kind,
        pending,
        error: failure.kind === 'offline' ? undefined : failure.message,
      });
      this.scheduleRetry(failure.retryAfter);
    }
  }

  /**
   * Push and pull until both directions are drained. Returns true if the account's storage
   * quota stopped the push (pulling still completes).
   */
  private async exchange(owner: string): Promise<boolean> {
    let pushLimit = SYNC_MAX_PUSH;
    let quotaFull = false;

    for (let round = 0; round < 100_000; round++) {
      if (this.accountId !== owner || this.disposed) return quotaFull;

      const batch = quotaFull ? [] : await this.nextBatch(owner, pushLimit);
      const { cursor } = await this.events.syncState(owner);
      const res = await this.post(owner, { push: toWire(batch), cursor, limit: SYNC_MAX_PULL });

      if (res.status === 200) {
        const parsed = zSyncResponse.safeParse(await res.json().catch(() => null));
        if (!parsed.success)
          throw new SyncFailure('error', 'The server sent a reply this app does not understand.');
        // The server confirmed this session is `owner`, so the reply is stored under `owner`
        // even if the learner has switched accounts while it was on its way.
        await this.events.markSynced(
          owner,
          batch.map((e) => e.id),
        );
        this.merging = true;
        try {
          await this.events.mergeRemote(owner, fromWire(parsed.data.pull));
        } finally {
          this.merging = false;
        }
        await this.events.setSyncState(owner, { cursor: parsed.data.cursor });
        pushLimit = Math.min(SYNC_MAX_PUSH, pushLimit * 2);
        const pending = await this.events.pendingCount(owner);
        if (this.accountId === owner) this.update({ pending });
        if (!parsed.data.more && (quotaFull || pending === 0)) return quotaFull;
        continue;
      }

      const code = await errorCode(res);
      if (res.status === 401) {
        // The session is gone. Let the auth client find out; it notifies us and we sign out.
        await this.auth.current();
        if (this.accountId === owner)
          throw new SyncFailure('error', 'Sign in again to keep syncing.');
        return quotaFull;
      }
      if (res.status === 409 && code === 'account_mismatch') {
        // The cookie belongs to another account than the one we hold: re-read who is signed in.
        await this.auth.current();
        if (this.accountId === owner)
          throw new SyncFailure('error', 'This device is signed in to a different account.');
        return quotaFull;
      }
      if (code === 'quota_exceeded' && !quotaFull) {
        // Pushing is blocked, pulling is not: finish the pull with empty pushes.
        quotaFull = true;
        continue;
      }
      if (code === 'invalid_cursor' && cursor !== null) {
        // The server no longer recognises our position (e.g. it was restored from a backup).
        // Start the pull over; events we already have are skipped by id.
        await this.events.setSyncState(owner, { cursor: null });
        continue;
      }
      if (batch.length > 0 && code !== undefined && EVENT_REFUSALS.has(code)) {
        // Our own API says something in this batch is unacceptable (any other 4xx — a proxy, a
        // misconfiguration — is an ordinary failure and nothing is set aside). Halve the batch
        // to find it; an event refused on its own is parked so it cannot block the queue.
        if (batch.length === 1) await this.events.markRejected(owner, [batch[0]!.id]);
        else pushLimit = Math.max(1, Math.floor(batch.length / 2));
        continue;
      }
      if (res.status === 429) {
        const retry = Number(res.headers.get('retry-after'));
        throw new SyncFailure(
          'error',
          'Too many sync requests. Trying again shortly.',
          Number.isFinite(retry) && retry > 0 ? retry : undefined,
        );
      }
      throw new SyncFailure(
        'error',
        res.status >= 500
          ? 'The server could not sync right now.'
          : `Sync was refused (${code ?? res.status}).`,
      );
    }
    throw new SyncFailure('error', 'Sync did not finish.');
  }

  /** The next events to push: valid for the wire, within the count and byte limits. */
  private async nextBatch(owner: string, limit: number): Promise<LearnEvent[]> {
    for (;;) {
      const candidates = await this.events.pending(owner, limit);
      const batch: LearnEvent[] = [];
      const rejected: string[] = [];
      let bytes = 0;
      for (const event of candidates) {
        const check = checkWireEvent(event);
        if (!check.ok) {
          rejected.push(event.id);
          continue;
        }
        if (batch.length > 0 && bytes + check.bytes > SYNC_MAX_BATCH_BYTES) break;
        bytes += check.bytes;
        batch.push(event);
      }
      if (rejected.length > 0) await this.events.markRejected(owner, rejected);
      // If everything we looked at was unsendable, look further down the queue.
      if (batch.length > 0 || rejected.length === 0) return batch;
    }
  }

  private async post(owner: string, body: SyncRequest): Promise<Response> {
    const controller = typeof AbortController === 'undefined' ? null : new AbortController();
    const timer = controller
      ? this.setTimer(() => controller.abort(), this.requestTimeoutMs)
      : null;
    try {
      return await this.fetchFn(this.endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          [ACCOUNT_HEADER]: owner,
        },
        body: JSON.stringify(body),
        signal: controller?.signal,
      });
    } catch {
      throw new SyncFailure('offline', 'Could not reach the server.');
    } finally {
      if (timer !== null) this.clearTimer(timer);
    }
  }

  /* ───────────── retry + status ───────────── */

  private scheduleRetry(retryAfterSeconds?: number): void {
    this.clearRetry();
    if (this.disposed) return;
    this.failures += 1;
    const ceiling = Math.min(
      this.backoffMaxMs,
      this.backoffBaseMs * 2 ** Math.min(this.failures - 1, 20),
    );
    // Full delay ± up to half, so devices that failed together do not retry together.
    const jittered = ceiling * (0.5 + this.random() * 0.5);
    const delay = Math.max(jittered, (retryAfterSeconds ?? 0) * 1000);
    this.retryTimer = this.setTimer(() => {
      this.retryTimer = null;
      void this.syncNow();
    }, delay);
  }

  private clearRetry(): void {
    if (this.retryTimer !== null) this.clearTimer(this.retryTimer);
    this.retryTimer = null;
  }

  private update(patch: Partial<SyncStatus>): void {
    const next: SyncStatus = { ...this.current, ...patch };
    if (next.error === undefined) delete next.error;
    const same =
      next.state === this.current.state &&
      next.pending === this.current.pending &&
      next.lastSyncedAt === this.current.lastSyncedAt &&
      next.error === this.current.error;
    this.current = next;
    if (same) return;
    for (const listener of [...this.listeners]) {
      try {
        listener({ ...next });
      } catch (err) {
        console.error('[sync] listener failed', err);
      }
    }
  }
}

/**
 * A LearnEvent is a WireEvent with a known payload; the server treats the payload as opaque.
 * Pulled events may be of a type this build does not know yet — they are stored all the same.
 */
function toWire(events: LearnEvent[]): WireEvent[] {
  return events as unknown as WireEvent[];
}

function fromWire(events: WireEvent[]): LearnEvent[] {
  return events as unknown as LearnEvent[];
}

async function errorCode(res: Response): Promise<string | undefined> {
  const body = (await res.json().catch(() => null)) as { error?: { code?: unknown } } | null;
  return typeof body?.error?.code === 'string' ? body.error.code : undefined;
}

/** App-only mode: no server, so nothing to sync with. Everything stays on the device. */
class NoServerEngine implements LocalSyncEngine {
  status(): SyncStatus {
    return { state: 'signed-out', pending: 0, lastSyncedAt: null };
  }
  syncNow(): Promise<SyncStatus> {
    return Promise.resolve(this.status());
  }
  subscribe(): () => void {
    return () => {};
  }
  ready(): Promise<void> {
    return Promise.resolve();
  }
  dispose(): void {}
}

export function createSyncEngine(options: SyncEngineOptions): LocalSyncEngine {
  return options.enabled === false ? new NoServerEngine() : new Engine(options);
}
