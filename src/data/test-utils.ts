/** Test doubles for the data layer: an in-memory API and hand-driven timers. Not used by the app. */
import type { LearnEvent, NewEvent } from '@/contracts/learner';
import { SYNC_MAX_PULL, zSyncRequest } from '@/contracts/sync-protocol';
import type { SyncRequest, WireEvent } from '@/contracts/sync-protocol';
import { ACCOUNT_HEADER, checkWireEvent } from './wire';

let dbCounter = 0;
/** A fresh IndexedDB name, so every test (or simulated device) starts empty. */
export function freshDbName(label = 'test'): string {
  dbCounter += 1;
  return `${label}-${dbCounter}-${Math.random().toString(36).slice(2, 8)}`;
}

export function encounter(itemId: string, extra: Partial<NewEvent> = {}): NewEvent {
  return {
    type: 'item.encounter',
    lang: 'es',
    itemId,
    mode: 'read',
    lookedUp: false,
    ...extra,
  } as NewEvent;
}

export function profileSet(key: string, value: unknown, extra: Partial<NewEvent> = {}): NewEvent {
  return { type: 'profile.set', lang: null, key, value, ...extra } as NewEvent;
}

export const ids = (events: Array<{ id: string }>) => events.map((e) => e.id);

/** A complete event as another device would have produced it. */
export function remoteEvent(n: number, extra: Record<string, unknown> = {}): LearnEvent {
  const hex = n.toString(16).padStart(12, '0');
  return {
    id: `00000000-0000-4000-8000-${hex}`,
    ts: 1_000 + n,
    device: 'remote-device-01',
    lang: 'es',
    v: 1,
    type: 'item.encounter',
    itemId: `es:lex:${n}`,
    mode: 'read',
    lookedUp: false,
    ...extra,
  } as LearnEvent;
}

interface FakeUser {
  id: string;
  email: string;
  password: string;
  name: string;
}

export interface RecordedSync {
  account: string;
  header: string | null;
  body: SyncRequest;
}

/**
 * The server, reduced to what the client can observe: accounts, one cookie session, and
 * POST /api/sync with the real protocol (idempotent push, cursor paging, `more`).
 */
export class FakeApi {
  readonly users = new Map<string, FakeUser>();
  /** Event log per account id, in server sequence order. */
  readonly logs = new Map<string, WireEvent[]>();
  /** Account the "cookie" belongs to. */
  session: string | null = null;
  readonly syncs: RecordedSync[] = [];
  /** Every request path, in order. */
  readonly calls: string[] = [];

  /** Make requests fail: 'network' rejects like an unreachable server; a number answers with that status. */
  failWith: 'network' | number | null = null;
  retryAfter: string | null = null;
  /** Page size the server uses for pulls (to exercise `more`). */
  pageSize = SYNC_MAX_PULL;
  /** Events per account before the server answers quota_exceeded. */
  quota = Infinity;
  /** Server-side veto on single events (to exercise the client's quarantine). */
  rejectEvent: (event: WireEvent) => boolean = () => false;
  /** Runs while a sync request is "in flight". */
  onSync: (() => void | Promise<void>) | null = null;

  log(account: string): WireEvent[] {
    let log = this.logs.get(account);
    if (!log) this.logs.set(account, (log = []));
    return log;
  }

  /** Put events straight into an account's log, as if another device had pushed them. */
  seed(account: string, events: LearnEvent[]): void {
    this.log(account).push(...(events as unknown as WireEvent[]));
  }

  addUser(email: string, password = 'a long password', name = ''): FakeUser {
    const user = { id: `user_${this.users.size + 1}`, email, password, name };
    this.users.set(user.id, user);
    return user;
  }

  fetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = url.replace(/^https?:\/\/[^/]+/, '');
    const method = init?.method ?? 'GET';
    this.calls.push(`${method} ${path}`);
    if (this.failWith === 'network') throw new TypeError('Failed to fetch');
    if (typeof this.failWith === 'number') {
      const headers = new Headers({ 'content-type': 'application/json' });
      if (this.retryAfter) headers.set('retry-after', this.retryAfter);
      return new Response(
        JSON.stringify({
          error: { code: this.failWith === 429 ? 'rate_limited' : 'internal', message: 'failed' },
        }),
        {
          status: this.failWith,
          headers,
        },
      );
    }
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    const headers = new Headers(init?.headers);

    if (path === '/api/sync' && method === 'POST') return this.sync(body, headers);
    if (path === '/api/auth/get-session')
      return json(
        this.session ? { user: this.publicUser(this.session), session: { id: 's1' } } : null,
      );
    if (path === '/api/auth/sign-up/email') return this.signUp(body as Record<string, string>);
    if (path === '/api/auth/sign-in/email') return this.signIn(body as Record<string, string>);
    if (path === '/api/auth/sign-out') {
      this.session = null;
      return json({ success: true });
    }
    if (path === '/api/account' && method === 'DELETE')
      return this.deleteAccount(body as { password?: string } | undefined);
    return error(404, 'not_found');
  };

  private publicUser(id: string) {
    const user = this.users.get(id)!;
    return { id: user.id, email: user.email, name: user.name, emailVerified: false };
  }

  private signUp(body: Record<string, string>): Response {
    if ([...this.users.values()].some((u) => u.email === body.email))
      return error(422, 'user_already_exists_use_another_email');
    if ((body.password ?? '').length < 10) return error(400, 'password_too_short');
    const user = this.addUser(body.email!, body.password, body.name ?? '');
    this.session = user.id;
    return json({ user: this.publicUser(user.id) });
  }

  private signIn(body: Record<string, string>): Response {
    const user = [...this.users.values()].find((u) => u.email === body.email);
    if (!user || user.password !== body.password) return error(401, 'invalid_email_or_password');
    this.session = user.id;
    return json({ redirect: false, user: this.publicUser(user.id) });
  }

  private deleteAccount(body: { password?: string } | undefined): Response {
    if (!this.session) return error(401, 'unauthorized');
    const user = this.users.get(this.session)!;
    // Like the real server: the password is always required.
    if (!body?.password) return error(403, 'reauth_required');
    if (body.password !== user.password) return error(400, 'invalid_password');
    this.users.delete(user.id);
    this.logs.delete(user.id);
    this.session = null;
    return json({ ok: true });
  }

  private async sync(body: unknown, headers: Headers): Promise<Response> {
    if (!this.session) return error(401, 'unauthorized');
    const account = this.session;
    const header = headers.get(ACCOUNT_HEADER);
    if (header && header !== account) return error(409, 'account_mismatch');
    const parsed = zSyncRequest.safeParse(body);
    if (!parsed.success) return error(400, 'invalid_request');
    this.syncs.push({ account, header, body: parsed.data });
    await this.onSync?.();

    const { push, cursor } = parsed.data;
    for (const event of push) {
      if (!checkWireEvent(event).ok || this.rejectEvent(event)) return error(400, 'invalid_event');
    }
    const log = this.log(account);
    const known = new Set(log.map((e) => e.id));
    const fresh = push.filter((e) => !known.has(e.id));
    if (log.length + fresh.length > this.quota && fresh.length > 0)
      return error(507, 'quota_exceeded');
    log.push(...fresh);

    const from = cursor === null ? 0 : Number(cursor);
    if (!Number.isInteger(from) || from < 0) return error(400, 'invalid_cursor');
    const limit = Math.min(parsed.data.limit ?? SYNC_MAX_PULL, this.pageSize);
    const pull = log.slice(from, from + limit);
    return json({
      accepted: fresh.length,
      pull,
      cursor: String(from + pull.length),
      more: from + pull.length < log.length,
    });
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function error(status: number, code: string): Response {
  return json({ error: { code, message: code } }, status);
}

/** Timers that only fire when the test says so. */
export function manualTimers(start = 1_700_000_000_000) {
  let time = start;
  let nextId = 1;
  const pending = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => time,
    setTimeout: (fn: () => void, ms: number) => {
      const id = nextId++;
      pending.set(id, { at: time + ms, fn });
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimeout: (id: ReturnType<typeof setTimeout>) => {
      pending.delete(id as unknown as number);
    },
    /** Delays (ms from now) of the timers currently waiting, soonest first. */
    delays: () => [...pending.values()].map((t) => t.at - time).sort((a, b) => a - b),
    /** Move the clock forward and fire what came due, in order. */
    advance(ms: number) {
      const target = time + ms;
      for (;;) {
        const due = [...pending.entries()]
          .filter(([, t]) => t.at <= target)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        pending.delete(due[0]);
        time = Math.max(time, due[1].at);
        due[1].fn();
      }
      time = target;
    },
  };
}

/** Let queued promise callbacks and fake-indexeddb transactions run. */
export async function settle(rounds = 20): Promise<void> {
  for (let i = 0; i < rounds; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}
