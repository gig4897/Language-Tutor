import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** http.ts reads its cache directory when it is first imported, so each test loads it afresh. */
async function load(dir: string) {
  process.env.IMAGES_CACHE_DIR = dir;
  process.env.IMAGES_QUIET = '1';
  vi.resetModules();
  return import('./http');
}

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' }, ...init });

describe('polite HTTP', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'images-http-'));
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    rmSync(dir, { recursive: true, force: true });
    delete process.env.IMAGES_CACHE_DIR;
    delete process.env.IMAGES_QUIET;
  });

  /** Run a call to completion while the fake clock jumps over every pause. */
  async function settle<T>(p: Promise<T>): Promise<T> {
    const guarded = p.then(
      (value) => ({ ok: true as const, value }),
      (error: unknown) => ({ ok: false as const, error }),
    );
    await vi.runAllTimersAsync();
    const r = await guarded;
    if (!r.ok) throw r.error;
    return r.value;
  }

  it('asks once, then answers from the disk cache', async () => {
    const http = await load(dir);
    const fetchSpy = vi.fn(async () => json({ query: { pages: [] } }));
    http.net.fetch = fetchSpy;
    const a = await settle(http.apiGet('https://commons.example/w/api.php', { action: 'query', titles: 'File:A.jpg' }));
    const b = await settle(http.apiGet('https://commons.example/w/api.php', { titles: 'File:A.jpg', action: 'query' }));
    expect(a).toEqual(b);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('format=json');
    expect(url).toContain('maxlag=5');
    expect((init.headers as Record<string, string>)['User-Agent']).toMatch(/^LanguageTutorImageCurator/);
    // refresh asks again
    await settle(http.apiGet('https://commons.example/w/api.php', { action: 'query', titles: 'File:A.jpg' }, { refresh: true }));
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('waits as long as Retry-After says after a 429, then tries again', async () => {
    const http = await load(dir);
    const times: number[] = [];
    const answers = [new Response('slow down', { status: 429, headers: { 'retry-after': '40' } }), json({ ok: 1 })];
    http.net.fetch = async () => {
      times.push(Date.now());
      return answers.shift()!;
    };
    const body = await settle(http.apiGet('https://commons.example/w/api.php', { action: 'query' }));
    expect(body).toEqual({ ok: 1 });
    expect(times).toHaveLength(2);
    expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(40_000);
  });

  it('gives up at once when asked to stay away for a long time', async () => {
    const http = await load(dir);
    const fetchSpy = vi.fn(async () => new Response('use thumbnails', { status: 429, headers: { 'retry-after': '600' } }));
    http.net.fetch = fetchSpy;
    await expect(settle(http.download('https://upload.example/original.jpg', join(dir, 'x.jpg')))).rejects.toThrow(/wait 600 s/);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(existsSync(join(dir, 'x.jpg'))).toBe(false);
  });

  it('retries "search is too busy" but reports real API errors, and never caches an error', async () => {
    const http = await load(dir);
    const answers = [json({ error: { code: 'cirrussearch-too-busy-error', info: 'busy' } }), json({ query: { search: [] } })];
    const fetchSpy = vi.fn(async () => answers.shift() ?? json({ error: { code: 'badvalue', info: 'nope' } }));
    http.net.fetch = fetchSpy;
    expect(await settle(http.apiGet('https://commons.example/w/api.php', { list: 'search' }))).toEqual({ query: { search: [] } });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    await expect(settle(http.apiGet('https://commons.example/w/api.php', { list: 'other' }))).rejects.toThrow(/badvalue/);
    await expect(settle(http.apiGet('https://commons.example/w/api.php', { list: 'other' }))).rejects.toThrow(/badvalue/);
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });

  it('paces requests to one host, and shares the pace through the cache directory', async () => {
    const http = await load(dir);
    const times: number[] = [];
    http.net.fetch = async () => {
      times.push(Date.now());
      return json({ n: times.length });
    };
    await settle(Promise.all([1, 2, 3].map((n) => http.apiGet('https://commons.example/w/api.php', { n }))));
    const gaps = times.slice(1).map((t, i) => t - times[i]!);
    expect(gaps.every((g) => g >= 1500)).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, 'pace', 'commons.example.json'), 'utf8')).next).toBeGreaterThan(times[2]!);
  });

  it('downloads once, and refuses anything that is not an image', async () => {
    const http = await load(dir);
    const bytes = new Uint8Array(4096).fill(7);
    const fetchSpy = vi.fn(async () => new Response(bytes, { status: 200, headers: { 'content-type': 'image/jpeg' } }));
    http.net.fetch = fetchSpy;
    const dest = join(dir, 'src', 'a.jpg');
    expect(await settle(http.download('https://thumb.example/a.jpg', dest))).toBe(true);
    expect(await settle(http.download('https://thumb.example/a.jpg', dest))).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(readFileSync(dest).length).toBe(4096);

    http.net.fetch = async () => new Response('<html>Error</html>', { status: 200, headers: { 'content-type': 'text/html' } });
    await expect(settle(http.download('https://thumb.example/b.jpg', join(dir, 'b.jpg')))).rejects.toThrow(/expected an image/);
    expect(existsSync(join(dir, 'b.jpg'))).toBe(false);
  });
});
