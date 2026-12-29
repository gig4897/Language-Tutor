import { describe, expect, it } from 'vitest';
import { listModels, probeConnection, probeTimeouts, probeVision } from './probe';
import { twoColorPng, twoColorPngDataUrl } from './png';
import { createOpenAICompatibleModel } from './openai';
import { createTransport } from './reach';
import {
  anthropicReply,
  anthropicStream,
  fakeFetch,
  jsonResponse,
  openAiError,
  openAiReply,
  openAiStream,
} from './test-helpers';
import type { FakeHandler, RecordedRequest } from './test-helpers';

const COLOUR_OF: Record<string, string> = {
  '220,30,30': 'red',
  '30,160,60': 'green',
  '30,60,220': 'blue',
  '240,210,30': 'yellow',
};

async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Decode the probe image the way a vision model would see it: the colour of each half. */
async function coloursIn(dataUrl: string): Promise<[string, string]> {
  const bytes = Uint8Array.from(atob(dataUrl.split(',')[1]!), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const width = view.getUint32(16);
  let at = 8;
  let idat: Uint8Array | undefined;
  while (at < bytes.length) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.slice(at + 4, at + 8));
    if (type === 'IDAT') idat = bytes.slice(at + 8, at + 8 + length);
    at += 12 + length;
  }
  const raw = await inflate(idat!);
  const stride = 1 + width * 3;
  const pixel = (x: number, y: number) =>
    Array.from(raw.slice(y * stride + 1 + x * 3, y * stride + 4 + x * 3)).join(',');
  return [COLOUR_OF[pixel(2, 5)]!, COLOUR_OF[pixel(width - 3, 5)]!];
}

function imageOf(request: RecordedRequest): string | undefined {
  const content = request.body?.messages?.at(-1)?.content;
  if (!Array.isArray(content)) return undefined;
  return content.find((p: { type: string }) => p.type === 'image_url')?.image_url.url;
}

interface FakeProvider {
  jsonSchema?: boolean;
  jsonMode?: boolean;
  vision?: 'yes' | 'no' | 'guesses-wrong';
  streaming?: boolean;
  models?: unknown;
}

/** A pretend OpenAI-compatible server with configurable abilities. */
function provider(options: FakeProvider = {}): FakeHandler {
  const { jsonSchema = true, jsonMode = true, vision = 'yes', streaming = true } = options;
  return async (request) => {
    if (request.method === 'GET') {
      return jsonResponse(
        options.models ?? {
          object: 'list',
          data: [{ id: 'zeta' }, { id: 'test-model', context_length: 32768 }, { id: 'alpha' }],
        },
      );
    }
    const body = request.body;
    const image = imageOf(request);
    if (image) {
      if (vision === 'no') return openAiError(400, 'This model does not support image input');
      const [left, right] = await coloursIn(image);
      return openAiReply(
        vision === 'yes' ? `Left: ${left}. Right: ${right}.` : `${right} and ${left}`,
      );
    }
    if (body.response_format?.type === 'json_schema') {
      return jsonSchema
        ? openAiReply('{"word":"ready","number":7}')
        : openAiError(400, 'json_schema response_format is not supported');
    }
    if (body.response_format?.type === 'json_object') {
      return jsonMode
        ? openAiReply('{"word":"ready","number":7}')
        : openAiError(400, 'response_format is not supported');
    }
    if (body.stream)
      return streaming ? openAiStream(['rea', 'dy']) : openAiError(400, 'stream is not supported');
    return openAiReply('ready');
  };
}

function probe(
  handler: FakeHandler,
  overrides: Partial<Parameters<typeof probeConnection>[0]> = {},
) {
  const fake = fakeFetch(handler);
  let clock = 1000;
  const result = probeConnection({
    connection: {
      id: 'probe',
      preset: 'custom',
      protocol: 'openai-compatible',
      baseUrl: 'https://llm.example.com/v1',
      model: 'test-model',
      label: 'x',
    },
    secret: 'sk-secret',
    transport: createTransport({ fetch: fake.fetch }),
    now: () => (clock += 50),
    retry: { attempts: 0 },
    ...overrides,
  });
  return { result, calls: fake.calls };
}

describe('probe image', () => {
  it('is a valid 64×64 RGB PNG whose halves have the requested colours', async () => {
    const png = twoColorPng([220, 30, 30], [30, 60, 220]);
    expect(Array.from(png.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const view = new DataView(png.buffer);
    expect(view.getUint32(16)).toBe(64);
    expect(view.getUint32(20)).toBe(64);
    expect(png[24]).toBe(8); // bit depth
    expect(png[25]).toBe(2); // colour type RGB
    expect(await coloursIn(twoColorPngDataUrl([220, 30, 30], [30, 60, 220]))).toEqual([
      'red',
      'blue',
    ]);
    expect(String.fromCharCode(...png.slice(-8, -4))).toBe('IEND');
  });
});

describe('probeConnection', () => {
  it('reports what a fully capable endpoint can do, with latency, context size and its models', async () => {
    const { result, calls } = probe(provider(), { suggested: ['test-model', 'not-served'] });
    const test = await result;
    expect(test.ok).toBe(true);
    expect(test.capabilities).toMatchObject({
      jsonSchema: true,
      jsonMode: true,
      vision: true,
      streaming: true,
      contextTokens: 32768,
    });
    expect(test.capabilities!.probedAt).toBeGreaterThan(0);
    expect(test.latencyMs).toBeGreaterThan(0);
    expect(test.models).toEqual(['test-model', 'alpha', 'zeta']);
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(4); // one completion + three ability checks
    expect(calls[0]!.url).toBe('https://llm.example.com/v1/models');
    expect(calls[0]!.headers.authorization).toBe('Bearer sk-secret');
  });

  it('finds each missing ability by asking, not by the model name', async () => {
    const test = await probe(provider({ jsonSchema: false, jsonMode: false, vision: 'no' })).result;
    expect(test.ok).toBe(true);
    expect(test.capabilities).toMatchObject({
      jsonSchema: false,
      jsonMode: false,
      vision: false,
      streaming: true,
    });
  });

  it('does not credit vision to a model that answers the image question wrongly', async () => {
    const test = await probe(provider({ vision: 'guesses-wrong' })).result;
    expect(test.capabilities!.vision).toBe(false);
  });

  it('falls back to a plain request when streaming is not supported', async () => {
    const test = await probe(provider({ streaming: false })).result;
    expect(test.ok).toBe(true);
    expect(test.capabilities!.streaming).toBe(false);
  });

  it('stops at a bad key', async () => {
    const { result, calls } = probe(() => openAiError(401, 'Incorrect API key provided'));
    const test = await result;
    expect(test).toMatchObject({ ok: false, error: { code: 'auth' } });
    expect(test.error!.hint).toBeTruthy();
    expect(calls).toHaveLength(1);
  });

  it('reports an unknown model and still returns the list to choose from', async () => {
    const test = await probe((request) =>
      request.method === 'GET'
        ? jsonResponse({ data: [{ id: 'alpha' }] })
        : openAiError(404, 'The model `test-model` does not exist'),
    ).result;
    expect(test).toMatchObject({
      ok: false,
      models: ['alpha'],
      error: { code: 'model-not-found' },
    });
  });

  it('carries on when the endpoint has no model list', async () => {
    const handler = provider();
    const test = await probe((request, i) =>
      request.method === 'GET'
        ? new Response('404 page not found', { status: 404 })
        : handler(request, i),
    ).result;
    expect(test.ok).toBe(true);
    expect(test.models).toBeUndefined();
    expect(test.capabilities!.contextTokens).toBeUndefined();
  });

  it('a rate-limited ability check is uncertain, not absent; the adapter’s retry normally rides it out', async () => {
    const limitedOnce = (): FakeHandler => {
      let limited = false;
      const handler = provider();
      return (request, i) => {
        if (request.body?.response_format?.type === 'json_schema' && !limited) {
          limited = true;
          return openAiError(429, 'Rate limit reached');
        }
        return handler(request, i);
      };
    };
    const noRetry = await probe(limitedOnce()).result;
    expect(noRetry.ok).toBe(true);
    expect(noRetry.capabilities).toMatchObject({ jsonSchema: false, uncertain: ['jsonSchema'] });
    const retried = await probe(limitedOnce(), { retry: { sleep: async () => undefined } }).result;
    expect(retried.capabilities!.jsonSchema).toBe(true);
    expect(retried.capabilities!.uncertain).toBeUndefined();
  });

  it('reports an unreachable self-hosted server with a helpful hint', async () => {
    const fake = fakeFetch(() => {
      throw new TypeError('Failed to fetch');
    });
    const test = await probeConnection({
      connection: {
        id: 'probe',
        preset: 'ollama',
        protocol: 'openai-compatible',
        baseUrl: 'https://my-mac.tail1234.ts.net/v1',
        model: 'gemma3:4b',
        label: 'x',
      },
      transport: createTransport({ fetch: fake.fetch, origin: 'https://app.example.com' }),
      selfHosted: true,
    });
    expect(test).toMatchObject({ ok: false, error: { code: 'network' } });
    expect(test.error!.hint).toMatch(/allowed origins/);
    expect(fake.calls).toHaveLength(1); // stopped at the first clear failure
  });

  it('returns the request shape it learned, so the connection can keep it', async () => {
    const handler = provider();
    const test = await probe((request, i) =>
      request.body && 'max_tokens' in request.body
        ? openAiError(
            400,
            "Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens' instead.",
          )
        : handler(request, i),
    ).result;
    expect(test.ok).toBe(true);
    expect(test.quirks).toMatchObject({ tokenParam: 'max_completion_tokens' });
  });

  it('Anthropic: uses the Models API for abilities and context size instead of extra requests', async () => {
    const fake = fakeFetch((request) => {
      if (request.url.endsWith('/models?limit=1000'))
        return jsonResponse({
          data: [{ id: 'claude-sonnet-5-6' }, { id: 'claude-haiku-5-5' }],
          has_more: false,
        });
      if (request.url.endsWith('/models/claude-sonnet-5-6')) {
        return jsonResponse({
          id: 'claude-sonnet-5-6',
          max_input_tokens: 1000000,
          capabilities: {
            image_input: { supported: true },
            structured_outputs: { supported: true },
          },
        });
      }
      return request.body.stream ? anthropicStream(['ready']) : anthropicReply('ready');
    });
    const test = await probeConnection({
      connection: {
        id: 'probe',
        preset: 'anthropic',
        protocol: 'anthropic',
        baseUrl: 'https://api.anthropic.com/v1',
        model: 'claude-sonnet-5-6',
        label: 'x',
      },
      secret: 'sk-ant',
      transport: createTransport({ fetch: fake.fetch }),
    });
    expect(test.ok).toBe(true);
    expect(test.capabilities).toMatchObject({
      jsonSchema: true,
      jsonMode: false,
      vision: true,
      streaming: true,
      contextTokens: 1000000,
    });
    expect(test.models).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-6']);
    expect(fake.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    expect(fake.calls[0]!.headers['x-api-key']).toBe('sk-ant');
    expect(fake.calls[0]!.headers['anthropic-dangerous-direct-browser-access']).toBe('true');
  });
});

describe('listModels', () => {
  it('strips Gemini’s "models/" prefix and reads context sizes under their various names', async () => {
    const fake = fakeFetch(() =>
      jsonResponse({
        data: [
          { id: 'models/gemini-helium' },
          { id: 'a', context_window: 131072 },
          { id: 'b', max_context_length: 262144 },
          { id: 'c', top_provider: { context_length: 1000000 } },
          { id: 'a' },
        ],
      }),
    );
    const models = await listModels({
      protocol: 'openai-compatible',
      baseUrl: 'https://x.example/v1',
      transport: createTransport({ fetch: fake.fetch }),
      endpoint: { reach: 'public' },
    });
    expect(models).toEqual([
      { id: 'gemini-helium', contextTokens: undefined },
      { id: 'a', contextTokens: 131072 },
      { id: 'b', contextTokens: 262144 },
      { id: 'c', contextTokens: 1000000 },
    ]);
  });
});

describe('probeVision', () => {
  it('needs both colours, in left-to-right order', async () => {
    const answer = async (reply: (left: string, right: string) => string) => {
      const fake = fakeFetch(async (request) => {
        const [left, right] = await coloursIn(imageOf(request)!);
        return openAiReply(reply(left, right));
      });
      const model = createOpenAICompatibleModel({
        connection: {
          id: 'p',
          preset: 'custom',
          protocol: 'openai-compatible',
          baseUrl: 'https://x.example/v1',
          model: 'm',
          label: 'm',
        },
        fetch: fake.fetch,
      });
      return probeVision(model, () => 0.4);
    };
    expect(await answer((l, r) => `${l} ${r}`)).toBe(true);
    expect(
      await answer((l, r) => `The left half is ${l.toUpperCase()} and the right half is ${r}.`),
    ).toBe(true);
    expect(await answer((l, r) => `${r} ${l}`)).toBe(false);
    expect(await answer((l) => l)).toBe(false);
    expect(await answer(() => 'I cannot see images.')).toBe(false);
  });
});

/** A request that never answers, but ends when its signal aborts — like a hung server. */
function hang(request: RecordedRequest): Promise<Response> {
  return new Promise((_resolve, reject) => {
    const signal = request.init.signal;
    const fail = () => reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
    if (signal?.aborted) fail();
    else signal?.addEventListener('abort', fail, { once: true });
  });
}

const selfHosted = {
  connection: {
    id: 'probe',
    preset: 'ollama',
    protocol: 'openai-compatible' as const,
    baseUrl: 'http://localhost:11434/v1',
    model: 'gemma3:4b',
    label: 'x',
  },
  secret: undefined,
  selfHosted: true,
};

describe('probe: unanswered checks are uncertain, never "absent"', () => {
  it('a server that drops during the picture check leaves vision uncertain', async () => {
    const handler = provider();
    const test = await probe((request, i) => {
      if (imageOf(request)) throw new TypeError('Failed to fetch');
      return handler(request, i);
    }).result;
    expect(test.ok).toBe(true);
    expect(test.capabilities).toMatchObject({ jsonSchema: true, jsonMode: true, vision: false });
    expect(test.capabilities!.uncertain).toEqual(['vision']);
    expect(test.confirmed).toEqual({ jsonSchema: true, jsonMode: true, streaming: true });
  });

  it('keeps what an earlier probe established when a check goes unanswered', async () => {
    const handler = provider();
    const test = await probe(
      (request, i) =>
        imageOf(request) ? openAiError(503, 'server busy, please try again') : handler(request, i),
      { previous: { vision: true, jsonSchema: true, jsonMode: true, streaming: true } },
    ).result;
    expect(test.capabilities!.vision).toBe(true); // known from before
    expect(test.capabilities!.uncertain).toEqual(['vision']); // but not confirmed this time
    expect(test.confirmed!.vision).toBe(true);
  });

  it('records an ability as absent when the endpoint answers no', async () => {
    const answers: [string, Response | (() => Response)][] = [
      [
        'a 400 that rejects images',
        () => openAiError(400, 'This model does not support image input'),
      ],
      ['a 422 for the request shape', () => openAiError(422, 'Unprocessable content part')],
      ['a wrong answer', () => openAiReply('I see a lovely landscape.')],
      ['an empty answer', () => openAiReply('')],
    ];
    for (const [, reply] of answers) {
      const handler = provider();
      const test = await probe(
        (request, i) => (imageOf(request) ? (reply as () => Response)() : handler(request, i)),
        { previous: { vision: true } },
      ).result;
      expect(test.capabilities!.vision).toBe(false);
      expect(test.capabilities!.uncertain).toBeUndefined();
      expect(test.confirmed!.vision).toBe(false);
    }
  });

  it('treats a timeout, an overloaded server and a 500 as unanswered', async () => {
    for (const fail of [
      (request: RecordedRequest) => hang(request),
      () => openAiError(529, 'Overloaded'),
      () => openAiError(500, 'Internal server error'),
    ]) {
      const handler = provider();
      const test = await probe(
        (request, i) => (imageOf(request) ? fail(request) : handler(request, i)),
        { timeoutMs: { ability: 40 } },
      ).result;
      expect(test.ok).toBe(true);
      expect(test.capabilities!.vision).toBe(false);
      expect(test.capabilities!.uncertain).toEqual(['vision']);
    }
  });

  it('self-hosted: asks one question at a time and stops asking once the server is gone', async () => {
    const handler = provider();
    const asked: string[] = [];
    const fake = fakeFetch((request, i) => {
      if (request.method === 'POST') {
        const kind = imageOf(request) ? 'vision' : (request.body.response_format?.type ?? 'text');
        asked.push(kind);
        if (kind === 'json_schema') throw new TypeError('Failed to fetch'); // the server just went away
      }
      return handler(request, i);
    });
    const test = await probeConnection({
      ...selfHosted,
      transport: createTransport({ fetch: fake.fetch, acceptsTargetAddressSpace: () => false }),
      retry: { attempts: 0 },
    });
    expect(asked).toEqual(['text', 'json_schema']); // JSON mode and vision were not attempted
    expect(test.ok).toBe(true);
    expect(test.capabilities).toMatchObject({ jsonSchema: false, jsonMode: false, vision: false });
    expect(test.capabilities!.uncertain).toEqual(['jsonSchema', 'jsonMode', 'vision']);
  });

  it('self-hosted: a "no" does not stop the remaining questions', async () => {
    const asked: string[] = [];
    const handler = provider({ jsonSchema: false });
    const fake = fakeFetch((request, i) => {
      if (request.method === 'POST')
        asked.push(imageOf(request) ? 'vision' : (request.body.response_format?.type ?? 'text'));
      return handler(request, i);
    });
    const test = await probeConnection({
      ...selfHosted,
      transport: createTransport({ fetch: fake.fetch, acceptsTargetAddressSpace: () => false }),
      retry: { attempts: 0 },
    });
    expect(asked).toEqual(['text', 'json_schema', 'json_object', 'vision']);
    expect(test.capabilities).toMatchObject({ jsonSchema: false, jsonMode: true, vision: true });
    expect(test.capabilities!.uncertain).toBeUndefined();
  });
});

describe('probe: time limits and progress', () => {
  it('scales the limits by where the model lives', () => {
    const cloud = probeTimeouts('public', false);
    const home = probeTimeouts('loopback', true);
    expect(cloud.reply).toBeLessThanOrEqual(60_000);
    expect(cloud.ability).toBeLessThanOrEqual(60_000);
    expect(home.reply).toBeGreaterThanOrEqual(240_000);
    expect(home.ability).toBeGreaterThan(cloud.ability);
    expect(probeTimeouts('private', false)).toEqual(home); // a tailnet address is someone's own machine
    expect(probeTimeouts('public', true)).toEqual(home); // so is a tunnel to it
  });

  it('gives up on a server that never answers, at the first request', async () => {
    const { result, calls } = probe((request) => hang(request), { timeoutMs: 30 });
    const test = await result;
    expect(test).toMatchObject({ ok: false, error: { code: 'network' } });
    expect(test.error!.hint).toMatch(/too long/);
    expect(calls).toHaveLength(1);
  });

  it('stops at once when the first reply fails for good', async () => {
    const { result, calls } = probe((request) =>
      request.method === 'GET'
        ? jsonResponse({ data: [] })
        : openAiError(503, 'Service unavailable'),
    );
    expect(await result).toMatchObject({ ok: false, error: { code: 'unavailable' } });
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  it('reports each phase as it starts (self-hosted: one at a time)', async () => {
    const steps: string[] = [];
    const fake = fakeFetch(provider());
    await probeConnection({
      ...selfHosted,
      transport: createTransport({ fetch: fake.fetch, acceptsTargetAddressSpace: () => false }),
      onProgress: (step) => steps.push(step),
    });
    expect(steps).toEqual(['models', 'reply', 'json', 'vision']);
  });

  it('reports each phase for a cloud provider too, and survives a throwing listener', async () => {
    const steps: string[] = [];
    const test = await probe(provider(), {
      onProgress: (step) => {
        steps.push(step);
        throw new Error('listener bug');
      },
    }).result;
    expect(test.ok).toBe(true);
    expect(steps.slice(0, 3)).toEqual(['models', 'reply', 'json']);
    expect(new Set(steps).size).toBe(steps.length); // no step announced twice
  });

  it('can be cancelled', async () => {
    const controller = new AbortController();
    const handler = provider();
    const { result } = probe(
      (request, i) => {
        if (request.method === 'POST') {
          controller.abort();
          return hang(request);
        }
        return handler(request, i);
      },
      { signal: controller.signal },
    );
    expect(await result).toMatchObject({ ok: false, error: { code: 'aborted' } });
  });
});
