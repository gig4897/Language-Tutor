/**
 * Shared helpers for the server tests. They run against the real Postgres named by
 * TEST_DATABASE_URL (from the environment or .env.local) and are skipped when it is not set.
 *
 * Test files run in parallel against one database, so nothing here truncates tables: every test
 * uses its own random accounts and its own client IP (rate-limit buckets are per IP).
 */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createApp } from '../app';
import type { App, AppDeps } from '../app';
import { poolConfigFromUrl } from '../db';
import type { AppEnv } from '../env';
import { migrate } from '../migrator';
import { loadLocalEnv } from '../node';

loadLocalEnv();

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? '';
export const HAS_DB = TEST_DATABASE_URL !== '';
export const ORIGIN = 'http://app.test';
export const IP_HEADER = 'x-test-client-ip';

export function testEnv(overrides: Partial<AppEnv> = {}): AppEnv {
  return {
    DATABASE_URL: TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: 'test-secret-0123456789abcdef0123456789abcdef',
    APP_ORIGIN: ORIGIN,
    NODE_ENV: 'test',
    CLIENT_IP_HEADER: IP_HEADER,
    // Most tests need many accounts. The default (first account only) has its own tests.
    ALLOW_SIGNUP: 'true',
    ...overrides,
  };
}

export interface Harness {
  app: App;
  pool: pg.Pool;
  close(): Promise<void>;
}

let migrated: Promise<unknown> | undefined;

/** Migrate the test database (once per worker) and build an app on its own pool. */
export async function createHarness(
  overrides: Partial<AppEnv> = {},
  deps: AppDeps = {},
): Promise<Harness> {
  migrated ??= migrate(TEST_DATABASE_URL).then(sweep);
  await migrated;
  const pool = new pg.Pool(poolConfigFromUrl(TEST_DATABASE_URL, 4));
  const app = createApp(testEnv(overrides), { pool, quiet: true, ...deps });
  return { app, pool, close: () => pool.end() };
}

/**
 * Keep the test database from growing without bound: drop what earlier runs left behind. Only
 * accounts made by `randomEmail()` and only ones old enough that no running test can own them.
 */
async function sweep(): Promise<void> {
  const pool = new pg.Pool(poolConfigFromUrl(TEST_DATABASE_URL, 1));
  try {
    await pool.query(
      `DELETE FROM "user" WHERE email LIKE 'learner-%@example.test' AND "createdAt" < now() - interval '1 hour'`,
    );
    await pool.query(`DELETE FROM "rateLimit" WHERE "lastRequest" < $1`, [Date.now() - 3_600_000]);
  } finally {
    await pool.end();
  }
}

export interface ScratchDatabase {
  url: string;
  drop(): Promise<void>;
}

/**
 * A fresh, migrated, empty database next to the test one, for tests that need a server with no
 * accounts yet. Dropped by the test that made it.
 */
export async function createScratchDatabase(): Promise<ScratchDatabase> {
  const name = `tutor_scratch_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const admin = new pg.Pool(poolConfigFromUrl(TEST_DATABASE_URL, 1));
  try {
    await admin.query(`CREATE DATABASE ${name}`); // the name is generated here, never input
  } finally {
    await admin.end();
  }
  const target = new URL(TEST_DATABASE_URL);
  target.pathname = `/${name}`;
  const url = target.toString();
  await migrate(url);
  return {
    url,
    async drop() {
      const pool = new pg.Pool(poolConfigFromUrl(TEST_DATABASE_URL, 1));
      try {
        await pool.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      } finally {
        await pool.end();
      }
    },
  };
}

/** An app on its own pool against any database (see createScratchDatabase). */
export function createHarnessOn(
  databaseUrl: string,
  overrides: Partial<AppEnv> = {},
  deps: AppDeps = {},
): Harness {
  const pool = new pg.Pool(poolConfigFromUrl(databaseUrl, 4));
  const app = createApp(
    { ...testEnv(overrides), DATABASE_URL: databaseUrl },
    { pool, quiet: true, ...deps },
  );
  return { app, pool, close: () => pool.end() };
}

export function randomIp(): string {
  const octet = () => 1 + Math.floor(Math.random() * 254);
  return `10.${octet()}.${octet()}.${octet()}`;
}

export function randomEmail(): string {
  return `learner-${randomUUID()}@example.test`;
}

export const PASSWORD = 'correct horse battery';

/** A browser-ish client: keeps cookies, sends Origin and a fixed client IP. */
export class Client {
  readonly cookies = new Map<string, string>();
  /** Raw Set-Cookie headers from the most recent response. */
  lastSetCookies: string[] = [];
  origin: string | null;
  ip = randomIp();
  /** Abort signal attached to every request (to play a learner who navigates away). */
  signal: AbortSignal | undefined;

  constructor(
    private readonly app: App,
    origin: string | null = ORIGIN,
  ) {
    this.origin = origin;
  }

  async request(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    const h = new Headers(headers);
    // Like a browser: the address in the Host header, and an Origin on anything but a plain GET.
    const base = this.origin ?? ORIGIN;
    if (!h.has('host')) h.set('host', new URL(base).host);
    if (this.origin && method !== 'GET' && !h.has('origin')) h.set('origin', this.origin);
    if (!h.has(IP_HEADER)) h.set(IP_HEADER, this.ip);
    if (this.cookies.size > 0)
      h.set('cookie', [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '));
    let payload: string | undefined;
    if (body !== undefined) {
      payload = typeof body === 'string' ? body : JSON.stringify(body);
      if (!h.has('content-type')) h.set('content-type', 'application/json');
    }
    const res = await this.app.fetch(
      new Request(`${base}${path}`, { method, headers: h, body: payload, signal: this.signal }),
    );
    this.lastSetCookies = res.headers.getSetCookie();
    for (const line of this.lastSetCookies) {
      const [pair = '', ...attrs] = line.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const expired = attrs.some((a) => /^\s*max-age=0\s*$/i.test(a)) || value === '';
      if (expired) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return res;
  }

  get = (path: string) => this.request('GET', path);
  post = (path: string, body?: unknown, headers?: Record<string, string>) =>
    this.request('POST', path, body ?? {}, headers);

  /** The same fetch signature the browser gives the data layer, routed into the app in-process. */
  fetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = url.startsWith('http') ? new URL(url).pathname + new URL(url).search : url;
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => {
      headers[key] = value;
    });
    const body = typeof init?.body === 'string' ? init.body : undefined;
    return this.request(init?.method ?? 'GET', path, body, headers);
  };

  async signUp(email = randomEmail(), password = PASSWORD): Promise<{ id: string; email: string }> {
    const res = await this.post('/api/auth/sign-up/email', { name: '', email, password });
    if (res.status !== 200) throw new Error(`sign-up failed: ${res.status} ${await res.text()}`);
    const body = (await res.json()) as { user: { id: string; email: string } };
    return body.user;
  }

  sync(push: unknown[], cursor: string | null = null, limit?: number): Promise<Response> {
    return this.post('/api/sync', { push, cursor, ...(limit ? { limit } : {}) });
  }
}

let counter = 0;

/** A valid wire event with a unique id. */
export function wireEvent(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> & { id: string } {
  counter += 1;
  return {
    id: randomUUID(),
    ts: 1_700_000_000_000 + counter,
    device: 'device-test-0001',
    lang: 'es',
    v: 1,
    type: 'item.encounter',
    itemId: `es:lex:${counter}`,
    mode: 'read',
    lookedUp: false,
    ...overrides,
  };
}
