/**
 * Polite HTTP for the image tools: one shared pace per host across every running process, a disk
 * cache for API answers and downloads, and patient retries that honour Retry-After.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  API_INTERVAL_MS,
  CACHE_DIR,
  MAX_ATTEMPTS,
  MAX_RETRY_AFTER_MS,
  MEDIA_INTERVAL_MS,
  USER_AGENT,
} from './config';

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export const sha1 = (s: string) => createHash('sha1').update(s).digest('hex');
export const log = (msg: string) => {
  if (!process.env.IMAGES_QUIET) process.stderr.write(`${msg}\n`);
};

/** Replaceable in tests. */
export const net = { fetch: (url: string, init?: RequestInit) => fetch(url, init) };

/** Counters for the end-of-run summary. */
export const stats = { requests: 0, cacheHits: 0, retries: 0, waitedMs: 0 };

// ── pacing shared between processes ───────────────────────────────────────────────────────────

const paceDir = () => join(CACHE_DIR, 'pace');
const safe = (host: string) => host.replace(/[^a-z0-9.-]/gi, '_');

async function withLock<T>(host: string, fn: () => T): Promise<T> {
  mkdirSync(paceDir(), { recursive: true });
  const lock = join(paceDir(), `${safe(host)}.lock`);
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      try {
        // A lock older than ten seconds belongs to a process that died.
        if (Date.now() - statSync(lock).mtimeMs > 10_000) rmSync(lock, { recursive: true, force: true });
      } catch {
        /* the other process just released it */
      }
      await sleep(20 + Math.random() * 60);
    }
  }
  try {
    return fn();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

const readNext = (file: string): number => {
  try {
    return Number(JSON.parse(readFileSync(file, 'utf8')).next) || 0;
  } catch {
    return 0;
  }
};

/** Wait for this process's turn to talk to `host`. */
async function pace(host: string, intervalMs: number): Promise<void> {
  const file = join(paceDir(), `${safe(host)}.json`);
  const wait = await withLock(host, () => {
    const now = Date.now();
    const at = Math.max(now, readNext(file));
    writeFileSync(file, JSON.stringify({ next: at + intervalMs }));
    return at - now;
  });
  if (wait > 0) {
    stats.waitedMs += wait;
    await sleep(wait);
  }
}

/** Tell every process to leave `host` alone for a while (after a 429 or a failure). */
async function holdOff(host: string, ms: number): Promise<void> {
  const file = join(paceDir(), `${safe(host)}.json`);
  await withLock(host, () => {
    writeFileSync(file, JSON.stringify({ next: Math.max(readNext(file), Date.now() + ms) }));
  });
}

/** Retry-After is either a number of seconds or an HTTP date. */
export function retryAfterMs(header: string | null, now = Date.now()): number | undefined {
  if (!header) return undefined;
  const secs = Number(header);
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
  const date = Date.parse(header);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

export const backoffMs = (attempt: number) => Math.min(60_000, 2000 * 2 ** (attempt - 1));

async function request(url: string, kind: 'api' | 'media', accept: string): Promise<Response> {
  const host = new URL(url).host;
  const interval = kind === 'api' ? API_INTERVAL_MS : MEDIA_INTERVAL_MS;
  let last = '';
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    await pace(host, interval);
    let res: Response;
    try {
      stats.requests++;
      res = await net.fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: accept },
        redirect: 'follow',
        signal: AbortSignal.timeout(90_000),
      });
    } catch (e) {
      last = (e as Error).message;
      stats.retries++;
      log(`  ${host}: ${last}; retrying (attempt ${attempt}/${MAX_ATTEMPTS})`);
      await holdOff(host, backoffMs(attempt));
      continue;
    }
    if (res.status === 429 || res.status >= 500) {
      const asked = retryAfterMs(res.headers.get('retry-after'));
      await res.arrayBuffer().catch(() => undefined);
      if (asked !== undefined && asked > MAX_RETRY_AFTER_MS) {
        // Asked to stay away for a long time (Wikimedia does this for original files): do not
        // keep knocking. The caller reports the failure and moves on.
        await holdOff(host, 5000);
        throw new Error(`${host} answered ${res.status} and asked us to wait ${Math.round(asked / 1000)} s; not retrying ${url}`);
      }
      const wait = Math.max(asked ?? 0, backoffMs(attempt));
      last = `HTTP ${res.status}`;
      stats.retries++;
      log(`  ${host} answered ${res.status}; waiting ${Math.round(wait / 1000)} s (attempt ${attempt}/${MAX_ATTEMPTS})`);
      await holdOff(host, wait);
      continue;
    }
    return res;
  }
  throw new Error(`gave up on ${url} after ${MAX_ATTEMPTS} attempts (${last})`);
}

// ── MediaWiki API with a disk cache ───────────────────────────────────────────────────────────

export type Params = Record<string, string | number | undefined>;

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** API error codes that mean "try again in a moment". */
const TRANSIENT = /^(maxlag|ratelimited|readonly|cirrussearch-too-busy-error|internal_api_error_.*)$/;

export const cacheKey = (base: string, params: Params): string =>
  sha1(
    `${base}?${Object.keys(params)
      .filter((k) => params[k] !== undefined)
      .sort()
      .map((k) => `${k}=${params[k]}`)
      .join('&')}`,
  );

const apiCachePath = (key: string) => join(CACHE_DIR, 'api', key.slice(0, 2), `${key}.json`);

export interface ApiOptions {
  /** Ignore a cached answer and ask again. */
  refresh?: boolean;
}

/** GET a MediaWiki API query; answers are cached on disk forever (use `refresh` to re-ask). */
export async function apiGet<T = any>(base: string, params: Params, opts: ApiOptions = {}): Promise<T> {
  const full: Params = { format: 'json', formatversion: 2, maxlag: 5, ...params };
  const key = cacheKey(base, full);
  const file = apiCachePath(key);
  if (!opts.refresh && existsSync(file)) {
    stats.cacheHits++;
    return JSON.parse(readFileSync(file, 'utf8')).body as T;
  }
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(full)) if (v !== undefined) qs.set(k, String(v));
  const url = `${base}?${qs}`;
  for (let attempt = 1; ; attempt++) {
    const res = await request(url, 'api', 'application/json');
    const text = await res.text();
    let body: any;
    try {
      body = JSON.parse(text);
    } catch {
      throw new Error(`${new URL(base).host} sent something that is not JSON (HTTP ${res.status}): ${text.slice(0, 120)}`);
    }
    if (body?.error) {
      const code = String(body.error.code ?? 'unknown');
      if (TRANSIENT.test(code) && attempt < 5) {
        const wait = Math.max(retryAfterMs(res.headers.get('retry-after')) ?? 0, backoffMs(attempt + 1));
        stats.retries++;
        log(`  API says "${code}"; waiting ${Math.round(wait / 1000)} s (attempt ${attempt}/5)`);
        await holdOff(new URL(base).host, wait);
        continue;
      }
      throw new ApiError(code, `API error ${code}: ${body.error.info ?? ''}`);
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify({ url, at: new Date().toISOString(), body }));
    renameSync(`${file}.tmp`, file);
    return body as T;
  }
}

// ── file downloads ────────────────────────────────────────────────────────────────────────────

/** Download `url` to `dest` unless it is already there. Returns true if it had to be fetched. */
export async function download(url: string, dest: string): Promise<boolean> {
  if (existsSync(dest) && statSync(dest).size > 0) {
    stats.cacheHits++;
    return false;
  }
  const res = await request(url, 'media', 'image/*');
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const type = res.headers.get('content-type') ?? '';
  if (!type.startsWith('image/')) throw new Error(`expected an image from ${url}, got "${type}"`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length < 1024) throw new Error(`suspiciously small download (${bytes.length} bytes) from ${url}`);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(`${dest}.part`, bytes);
  renameSync(`${dest}.part`, dest);
  return true;
}

export const summary = (): string =>
  `${stats.requests} request(s), ${stats.cacheHits} from cache, ${stats.retries} retried, ${Math.round(stats.waitedMs / 1000)} s spent pacing`;
