import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { API_BASE, AUDIO_CONFIG } from './lib/config';
import { ApiError, pool, speechBody, synthesize, withRetries, type FetchLike } from './lib/elevenlabs';
import { Ledger } from './lib/ledger';
import type { PlannedRequest } from './lib/plan';
import { BASE_SEED, clipsDir, MAX_CONSECUTIVE_FAILURES, recordRequests, redoRequests, takesSoFar } from './record';

const audio = (cost = '2') => new Response(new Uint8Array([0x49, 0x44, 0x33, 1, 2, 3]), { status: 200, headers: { 'character-cost': cost, 'request-id': 'req-1' } });
const request = (key: string, voice: number, send = 'perro'): PlannedRequest => ({ lang: 'es', key, voice, send, characters: send.length, category: 'pair' });
const cache = () => mkdtempSync(join(tmpdir(), 'audio-'));

interface Call {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}
function fakeFetch(respond: (call: Call, n: number) => Response | Promise<Response> = () => audio()): { fetch: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    fetch: async (url, init) => {
      const call = { url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) as Record<string, unknown> };
      calls.push(call);
      return respond(call, calls.length);
    },
  };
}
const noSleep = { sleep: async () => undefined };

describe('the speech request', () => {
  it('sends text, model, language, settings and seed — and only what was asked for', () => {
    expect(speechBody({ voiceId: 'v', model: 'eleven_v4', text: 'perro', languageCode: 'es', settings: { stability: 0.75, similarity_boost: 0.75, style: 0 }, seed: 11 })).toEqual({
      text: 'perro',
      model_id: 'eleven_v4',
      language_code: 'es',
      voice_settings: { stability: 0.75, similarity_boost: 0.75, style: 0 },
      seed: 11,
    });
    expect(speechBody({ voiceId: 'v', model: 'm', text: 't', languageCode: null })).toEqual({ text: 't', model_id: 'm' });
  });

  it('posts to the voice with the placeholder key (the proxy holds the real one) and reads the cost', async () => {
    const { fetch, calls } = fakeFetch(() => audio('7'));
    const result = await synthesize(fetch, { voiceId: 'abc', model: 'eleven_v4', text: 'hola' });
    expect(calls[0]?.url).toBe(`${API_BASE}/text-to-speech/abc?output_format=mp3_22050_32`);
    expect(calls[0]?.headers['xi-api-key']).toBe('proxy-injected');
    expect(result).toMatchObject({ credits: 7, requestId: 'req-1' });
    expect(result.audio.length).toBe(6);
  });

  it('turns a refusal into an ApiError that says whether to try again', async () => {
    const refuse = (status: number) => fakeFetch(() => new Response('{"detail":"no"}', { status })).fetch;
    const error = await synthesize(refuse(401), { voiceId: 'v', model: 'm', text: 't' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).transient).toBe(false);
    expect(((await synthesize(refuse(429), { voiceId: 'v', model: 'm', text: 't' }).catch((e: unknown) => e)) as ApiError).transient).toBe(true);
    expect(((await synthesize(refuse(503), { voiceId: 'v', model: 'm', text: 't' }).catch((e: unknown) => e)) as ApiError).transient).toBe(true);
  });
});

describe('withRetries and pool', () => {
  it('retries what may pass and gives up on what will not', async () => {
    let tries = 0;
    expect(
      await withRetries(async () => {
        tries += 1;
        if (tries < 3) throw new ApiError(429, 'slow down');
        return 'ok';
      }, noSleep),
    ).toBe('ok');
    expect(tries).toBe(3);
    let refused = 0;
    await expect(
      withRetries(async () => {
        refused += 1;
        throw new ApiError(400, 'bad');
      }, noSleep),
    ).rejects.toThrow(/400/);
    expect(refused).toBe(1);
  });

  it('never runs more than the limit at once, and keeps results in order', async () => {
    let running = 0;
    let most = 0;
    const out = await pool([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((done) => setTimeout(done, 5));
      running -= 1;
      return n * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14]);
    expect(most).toBe(3);
  });
});

describe('recordRequests', () => {
  it('records each clip once with the language\'s voice, model and settings, and logs the take', async () => {
    const cacheDir = cache();
    const { fetch, calls } = fakeFetch();
    const ledger = new Ledger(null, { cap: 100 });
    const outcome = await recordRequests([request('k1', 0), request('k1', 1), request('k2', 2, 'pero')], { fetch, ledger, cacheDir });
    expect(outcome).toMatchObject({ recorded: 3, skipped: 0, failed: [], stoppedAtCap: false });
    expect(readdirSync(clipsDir('es', cacheDir)).sort()).toEqual(['k1-0.mp3', 'k1-1.mp3', 'k2-2.mp3', 'takes.jsonl']);
    const voices = AUDIO_CONFIG.es.voices;
    expect(calls.map((c) => c.url.split('/').at(-1)?.split('?')[0]).sort()).toEqual([voices[0]!.id, voices[1]!.id, voices[2]!.id].sort());
    expect(calls[0]?.body).toMatchObject({ model_id: 'eleven_v4', language_code: 'es', seed: BASE_SEED, voice_settings: AUDIO_CONFIG.es.settings });
    expect(ledger.snapshot).toMatchObject({ characters: 14, requests: 3, credits: 6 });
    expect(takesSoFar('es', cacheDir).get('k1-0.mp3')).toBe(1);
  });

  it('is resumable: a clip already in the cache is never requested again', async () => {
    const cacheDir = cache();
    const ledger = new Ledger(null, { cap: 100 });
    await recordRequests([request('k1', 0)], { fetch: fakeFetch().fetch, ledger, cacheDir });
    const second = fakeFetch();
    const outcome = await recordRequests([request('k1', 0), request('k1', 1)], { fetch: second.fetch, ledger, cacheDir });
    expect(outcome).toMatchObject({ recorded: 1, skipped: 1 });
    expect(second.calls).toHaveLength(1);
    expect(ledger.snapshot.characters).toBe(10);
  });

  it('stops at the cap without sending the request that would pass it', async () => {
    const cacheDir = cache();
    const { fetch, calls } = fakeFetch();
    const ledger = new Ledger(null, { cap: 12 });
    const outcome = await recordRequests([request('k1', 0), request('k2', 0), request('k3', 0), request('k4', 0)], { fetch, ledger, cacheDir });
    expect(outcome.stoppedAtCap).toBe(true);
    expect(outcome.recorded).toBe(2);
    expect(calls).toHaveLength(2);
    expect(ledger.snapshot.characters).toBe(10);
    expect(existsSync(join(clipsDir('es', cacheDir), 'k3-0.mp3'))).toBe(false);
  });

  it('counts the characters of a request that failed, and of each retry', async () => {
    const cacheDir = cache();
    const { fetch } = fakeFetch((_call, n) => (n === 1 ? new Response('bad voice', { status: 400 }) : audio()));
    const ledger = new Ledger(null, { cap: 100 });
    const outcome = await recordRequests([request('k1', 0), request('k2', 0)], { fetch, ledger, cacheDir });
    expect(outcome.failed).toEqual([{ key: 'k1', voice: 0, reason: '400 bad voice' }]);
    expect(outcome.recorded).toBe(1);
    expect(ledger.snapshot.characters).toBe(10);
    expect(existsSync(join(clipsDir('es', cacheDir), 'k1-0.mp3'))).toBe(false);
  });

  it('moves the seed on for a second take and books it as a retry', async () => {
    const cacheDir = cache();
    const { fetch, calls } = fakeFetch();
    const ledger = new Ledger(null, { cap: 100 });
    await recordRequests([request('k1', 0)], { fetch, ledger, cacheDir, purpose: 'retry', attempt: () => 2 });
    expect(calls[0]?.body.seed).toBe(BASE_SEED + 2);
    expect(ledger.snapshot.byPurpose).toEqual({ retry: 5 });
    const log = JSON.parse(readFileSync(join(clipsDir('es', cacheDir), 'takes.jsonl'), 'utf8').trim()) as { seed: number; model: string };
    expect(log).toMatchObject({ seed: BASE_SEED + 2, model: 'eleven_v4' });
  });
});

describe('giving up', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => request(`k${i}`, 0));

  it('stops at once when the service refuses outright, so the budget is not spent on refusals', async () => {
    for (const status of [401, 402, 403]) {
      const cacheDir = cache();
      const { fetch, calls } = fakeFetch(() => new Response('{"detail":{"status":"quota_exceeded"}}', { status }));
      const ledger = new Ledger(null, { cap: 1000 });
      const outcome = await recordRequests(many(30), { fetch, ledger, cacheDir });
      expect(outcome.halted).toBe(`the service refused (${status})`);
      expect(outcome.recorded).toBe(0);
      // At most the requests already in flight were sent (and counted).
      expect(calls.length).toBeLessThanOrEqual(3);
      expect(ledger.snapshot.characters).toBe(calls.length * 5);
    }
  });

  it('stops after failure upon failure, but not for failures with successes between them', async () => {
    const broken = fakeFetch(() => new Response('bad', { status: 400 }));
    const ledger = new Ledger(null, { cap: 1000 });
    const outcome = await recordRequests(many(30), { fetch: broken.fetch, ledger, cacheDir: cache() });
    expect(outcome.halted).toMatch(/failed one after another/);
    expect(broken.calls.length).toBeGreaterThanOrEqual(MAX_CONSECUTIVE_FAILURES);
    expect(broken.calls.length).toBeLessThanOrEqual(MAX_CONSECUTIVE_FAILURES + 2);
    expect(ledger.snapshot.characters).toBe(broken.calls.length * 5);

    const patchy = fakeFetch((_call, n) => (n % 2 ? new Response('bad', { status: 400 }) : audio()));
    const mixed = await recordRequests(many(30), { fetch: patchy.fetch, ledger: new Ledger(null, { cap: 1000 }), cacheDir: cache() });
    expect(mixed.halted).toBeUndefined();
    expect(mixed.recorded + mixed.failed.length).toBe(30);
  });
});

describe('redoRequests', () => {
  const chunkRequest = (key: string, category: PlannedRequest['category'] = 'chunk'): PlannedRequest => ({ lang: 'es', key, voice: 0, send: 'Hola', characters: 4, category });
  const wanted = new Set(['es/k1-0.mp3', 'es/k2-0.mp3', 'es/k3-0.mp3', 'es/k4-0.mp3', 'es/gone-0.mp3']);
  const takes: Record<string, number> = { k1: 1, k2: 3, k3: 2 };
  const takesOf = (r: PlannedRequest) => takes[r.key] ?? 0;

  it('takes again only what failed, is still planned, is open, and has takes left', () => {
    const planned = [chunkRequest('k1'), chunkRequest('k2'), chunkRequest('k3'), chunkRequest('k4', 'imitation'), chunkRequest('k5')];
    const redo = redoRequests(planned, wanted, takesOf, { closed: ['imitation'], maxTakes: 3 });
    expect(redo.requests.map((r) => r.key)).toEqual(['k1', 'k3']);
    expect(redo).toMatchObject({ closed: 1, spent: 1 });
  });

  it('matches by language as well as file name', () => {
    const fr: PlannedRequest = { ...chunkRequest('k1'), lang: 'fr' };
    expect(redoRequests([fr], wanted, takesOf).requests).toEqual([]);
  });
});
