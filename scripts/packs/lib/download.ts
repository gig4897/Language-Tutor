/**
 * Cached, resumable downloads into .cache/packs.
 *
 * - A file that already exists is never fetched again.
 * - A partial download is kept as `<file>.part` and resumed with an HTTP Range request.
 * - Downloads run strictly one after another with a short pause between them.
 *
 * Behind an HTTPS proxy on Node ≥ 22.21, run with NODE_USE_ENV_PROXY=1 so `fetch` honours
 * HTTPS_PROXY.
 */
import { createWriteStream, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { CACHE_DIR, USER_AGENT, type Download } from './config';

export const cachePath = (d: Download | string): string => join(CACHE_DIR, typeof d === 'string' ? d : d.file);

/** The Range header for a download, taking bytes already on disk into account. */
export function rangeHeader(range: Download['range'], have: number): string | undefined {
  if (range) {
    if (have >= range.length) return undefined;
    return `bytes=${range.start + have}-${range.start + range.length - 1}`;
  }
  return have > 0 ? `bytes=${have}-` : undefined;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface EnsureOptions {
  /** Fail instead of fetching when the file is missing. */
  noDownload?: boolean;
  log?: (msg: string) => void;
  fetchImpl?: typeof fetch;
}

/** Make sure `d` is in the cache; returns true if it had to be fetched. */
export async function ensureDownload(d: Download, opts: EnsureOptions = {}): Promise<boolean> {
  const dest = cachePath(d);
  if (existsSync(dest)) return false;
  if (opts.noDownload) throw new Error(`missing ${d.file} (run without --no-download to fetch ${d.url})`);
  const doFetch = opts.fetchImpl ?? fetch;
  mkdirSync(dirname(dest), { recursive: true });
  const part = `${dest}.part`;

  let lastError: unknown;
  for (let attempt = 1; attempt <= 4; attempt++) {
    const have = existsSync(part) ? statSync(part).size : 0;
    const headers: Record<string, string> = { 'User-Agent': USER_AGENT };
    const range = rangeHeader(d.range, have);
    if (range) headers.Range = range;
    else if (d.range && have >= d.range.length) {
      renameSync(part, dest);
      return true;
    }
    try {
      opts.log?.(`↓ ${d.file}${have ? ` (resuming at ${have} bytes)` : ''}`);
      const res = await doFetch(d.url, { headers, redirect: 'follow' });
      if (res.status === 416 && have > 0) {
        renameSync(part, dest); // nothing left to fetch
        return true;
      }
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${d.url}`);
      // A server that ignores Range sends 200 with the whole body: start the file again.
      const append = res.status === 206 && have > 0;
      if (range && res.status !== 206 && d.range) throw new Error(`server ignored the Range request for ${d.url}`);
      await pipeline(Readable.fromWeb(res.body as never), createWriteStream(part, { flags: append ? 'a' : 'w' }));
      renameSync(part, dest);
      await sleep(400); // be polite between requests
      return true;
    } catch (e) {
      lastError = e;
      opts.log?.(`  attempt ${attempt} failed: ${(e as Error).message}`);
      await sleep(1500 * attempt);
    }
  }
  throw new Error(`could not download ${d.url}: ${(lastError as Error)?.message}`);
}

export async function ensureAll(list: Download[], opts: EnsureOptions = {}): Promise<number> {
  let fetched = 0;
  const seen = new Set<string>();
  for (const d of list) {
    if (seen.has(d.file)) continue;
    seen.add(d.file);
    if (await ensureDownload(d, opts)) fetched++;
  }
  return fetched;
}
