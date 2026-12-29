import { describe, expect, it } from 'vitest';
import { createOpenAICompatibleModel } from './openai';
import { createTransport } from './reach';
import { abortableSleep, askedWaitMs, sendWithRetry } from './retry';
import { fakeFetch, jsonResponse, openAiError, openAiReply } from './test-helpers';
import type { FakeHandler } from './test-helpers';

function run(handler: FakeHandler, attempts?: number) {
  const fake = fakeFetch(handler);
  const waits: number[] = [];
  const result = sendWithRetry(
    createTransport({ fetch: fake.fetch }),
    'https://api.example.com/v1/chat/completions',
    { method: 'POST', body: '{}' },
    { reach: 'public' },
    { attempts, sleep: async (ms) => void waits.push(ms) },
  );
  return { result, calls: fake.calls, waits };
}

describe('sendWithRetry', () => {
  it('retries a rate limit and an overloaded provider, then succeeds', async () => {
    const { result, calls, waits } = run((_r, i) =>
      i === 0
        ? openAiError(429, 'Rate limit reached')
        : i === 1
          ? jsonResponse({ error: { type: 'overloaded_error' } }, 529)
          : openAiReply('ok'),
    );
    expect((await result).response.status).toBe(200);
    expect(calls).toHaveLength(3);
    expect(waits).toEqual([600, 1800]);
  });

  it('honours a short Retry-After header', async () => {
    const { result, waits } = run((_r, i) =>
      i === 0
        ? new Response('{}', { status: 429, headers: { 'retry-after': '2' } })
        : openAiReply('ok'),
    );
    await result;
    expect(waits).toEqual([2000]);
  });

  it('waits as long as a rate limit asks, wherever the provider says it', async () => {
    const soon = Date.now() + 30_000;
    const cases: [Response, number, number][] = [
      [new Response('{}', { status: 429, headers: { 'retry-after': '45' } }), 45_000, 45_000],
      [
        new Response('{}', {
          status: 429,
          headers: { 'retry-after': new Date(soon).toUTCString() },
        }),
        25_000,
        30_000,
      ],
      [
        openAiError(429, 'Rate limit reached on TPM: Limit 8000. Please try again in 7.66s.'),
        7660,
        7660,
      ],
      [
        // Google words a per-minute limit like an exhausted plan, but says when to come back
        openAiError(
          429,
          'You exceeded your current quota, please check your plan and billing details.',
          {
            details: [{ retryDelay: '34s' }],
          },
        ),
        34_000,
        34_000,
      ],
      [
        openAiError(429, 'Rate limit exceeded: limit_rpm', {
          metadata: { headers: { 'X-RateLimit-Reset': String(soon) } },
        }),
        25_000,
        30_000,
      ],
    ];
    for (const [first, least, most] of cases) {
      const { result, waits } = run((_r, i) => (i === 0 ? first : openAiReply('ok')));
      expect((await result).response.ok).toBe(true);
      expect(waits).toHaveLength(1);
      expect(waits[0]).toBeGreaterThanOrEqual(least);
      expect(waits[0]).toBeLessThanOrEqual(most);
    }
  });

  it('sits out a per-minute limit that gives no time, but not a daily one', async () => {
    const minute = run(() => openAiError(429, 'Limit of 20 requests per minute reached'));
    expect((await minute.result).response.status).toBe(429);
    expect(minute.waits).toEqual([20_000, 40_000]);
    const day = run(() => openAiError(429, 'Rate limit exceeded: free-models-per-day'));
    await day.result;
    expect(day.waits).toEqual([]);
  });

  it('caps each wait and the total', async () => {
    const long = (seconds: string) => () =>
      new Response('{}', { status: 429, headers: { 'retry-after': seconds } });
    const tooLong = run(long('66'));
    await tooLong.result;
    expect(tooLong.waits).toEqual([]);
    const twice = run(long('60'));
    await twice.result;
    expect(twice.waits).toEqual([60_000]);
    const down = run(() => new Response('{}', { status: 503, headers: { 'retry-after': '30' } }));
    await down.result;
    expect(down.waits).toEqual([]); // an outage is reported sooner than a rate limit
  });

  it('reads spelled-out durations and ignores text without one', () => {
    const asked = (body: string) => askedWaitMs(new Headers(), body, 0);
    expect(asked('Please try again in 1m2.5s.')).toBe(62_500);
    expect(asked('try again in 250ms')).toBe(250);
    expect(asked('Retry after 20 seconds')).toBe(20_000);
    expect(asked('Wait 1 minute')).toBe(60_000);
    expect(asked('{"retry_after": 12}')).toBe(12_000);
    expect(asked('Rate limit reached, try again later')).toBeUndefined();
    expect(asked('try again in 5 more ways')).toBeUndefined();
  });

  it('reports the rate limit, not a timeout, when time runs out during the wait', async () => {
    const controller = new AbortController();
    const fake = fakeFetch(() => openAiError(429, 'Slow down, try again in 30s'));
    const sending = sendWithRetry(
      createTransport({ fetch: fake.fetch }),
      'https://api.example.com/v1/chat/completions',
      { method: 'POST', body: '{}', signal: controller.signal },
      { reach: 'public' },
    );
    setTimeout(() => controller.abort(new DOMException('Timed out', 'TimeoutError')), 10);
    expect((await sending).response.status).toBe(429);
  });

  it('gives up after the allowed attempts and returns the last error with its body', async () => {
    const { result, calls } = run(() => openAiError(503, 'Service unavailable'));
    const { response, errorText } = await result;
    expect(response.status).toBe(503);
    expect(errorText).toContain('Service unavailable');
    expect(calls).toHaveLength(3);
  });

  it('does not retry what waiting cannot fix', async () => {
    for (const handler of [
      () => openAiError(401, 'bad key'),
      () => openAiError(400, 'bad request'),
      () => openAiError(429, 'You exceeded your current quota', { code: 'insufficient_quota' }),
      () => new Response('{}', { status: 429, headers: { 'retry-after': '3600' } }),
    ] as FakeHandler[]) {
      const { result, calls, waits } = run(handler);
      expect((await result).response.ok).toBe(false);
      expect(calls).toHaveLength(1);
      expect(waits).toEqual([]);
    }
  });

  it('can be turned off', async () => {
    const { result, calls } = run(() => openAiError(429, 'Rate limit'), 0);
    await result;
    expect(calls).toHaveLength(1);
  });

  it('stops waiting when the request is cancelled', async () => {
    const controller = new AbortController();
    const waiting = abortableSleep(10_000, controller.signal);
    controller.abort();
    await expect(waiting).rejects.toMatchObject({ name: 'ModelError', code: 'aborted' });
    await expect(abortableSleep(5, controller.signal)).rejects.toMatchObject({ code: 'aborted' });
    await expect(abortableSleep(1)).resolves.toBeUndefined();
  });

  it('an adapter rides out a brief rate limit without the caller noticing', async () => {
    const fake = fakeFetch((_r, i) =>
      i === 0 ? openAiError(429, 'Rate limit reached') : openAiReply('Hola'),
    );
    const model = createOpenAICompatibleModel({
      connection: {
        id: 'c',
        preset: 'custom',
        protocol: 'openai-compatible',
        baseUrl: 'https://api.example.com/v1',
        model: 'm',
        label: 'm',
      },
      fetch: fake.fetch,
      retry: { sleep: async () => undefined },
    });
    expect(await model.generateText({ messages: [{ role: 'user', content: 'Hi' }] })).toBe('Hola');
    expect(fake.calls).toHaveLength(2);
  });
});
