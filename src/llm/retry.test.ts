import { describe, expect, it } from 'vitest';
import { createOpenAICompatibleModel } from './openai';
import { createTransport } from './reach';
import { abortableSleep, sendWithRetry } from './retry';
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
