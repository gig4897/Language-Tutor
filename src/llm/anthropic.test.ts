import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ModelError } from '@/contracts/model';
import type { ModelCapabilities } from '@/contracts/model';
import { ANTHROPIC_FALLBACK_BETA, createAnthropicModel, toAnthropicMessages } from './anthropic';
import {
  TINY_PNG,
  anthropicError,
  anthropicReply,
  anthropicStream,
  collect,
  fakeFetch,
  jsonResponse,
  streamResponse,
} from './test-helpers';
import type { FakeHandler } from './test-helpers';
import type { AdapterConfig, Quirks } from './types';

const Greeting = z.object({ phrase: z.string().min(2), formal: z.boolean().optional() });
const VALID = '{"phrase":"Bonjour","formal":null}';

function setup(
  handler: FakeHandler,
  overrides: Partial<AdapterConfig> & { capabilities?: ModelCapabilities } = {},
) {
  const fake = fakeFetch(handler);
  const learned: Quirks[] = [];
  const { capabilities, ...config } = overrides;
  const model = createAnthropicModel({
    connection: {
      id: 'c1',
      preset: 'anthropic',
      protocol: 'anthropic',
      baseUrl: 'https://api.anthropic.com/v1',
      model: 'claude-sonnet-5-6',
      label: 'Claude Sonnet via Anthropic',
      capabilities,
    },
    secret: 'sk-ant-secret',
    fetch: fake.fetch,
    retry: { attempts: 0 },
    onQuirks: (q) => learned.push(q),
    ...config,
  });
  return { model, calls: fake.calls, learned };
}

const user = (content: string) => [{ role: 'user' as const, content }];

describe('Anthropic adapter: requests', () => {
  it('posts to /messages with the browser-access header, API version and key', async () => {
    const { model, calls } = setup(() => anthropicReply('Bonjour !'));
    expect(
      await model.generateText({
        messages: [{ role: 'system', content: 'You are a French tutor.' }, ...user('Salut')],
        temperature: 0.2,
      }),
    ).toBe('Bonjour !');
    const call = calls[0]!;
    expect(call.url).toBe('https://api.anthropic.com/v1/messages');
    expect(call.headers['x-api-key']).toBe('sk-ant-secret');
    expect(call.headers['anthropic-version']).toBe('2026-10-21');
    expect(call.headers['anthropic-dangerous-direct-browser-access']).toBe('true');
    expect(call.headers['anthropic-beta']).toBeUndefined();
    expect(call.headers.authorization).toBeUndefined();
    expect(call.body).toEqual({
      model: 'claude-sonnet-5-6',
      max_tokens: 16000,
      system: 'You are a French tutor.',
      messages: [{ role: 'user', content: 'Salut' }],
      output_config: { effort: 'low' },
    });
  });

  it('never sends sampling parameters or a thinking setting', async () => {
    const { model, calls } = setup(() => anthropicReply('ok'));
    await model.generateText({ messages: user('Hi'), temperature: 0 });
    expect(calls[0]!.body).not.toHaveProperty('temperature');
    expect(calls[0]!.body).not.toHaveProperty('top_p');
    expect(calls[0]!.body).not.toHaveProperty('thinking');
  });

  it('adds thinking headroom to a caller’s token cap', async () => {
    const { model, calls } = setup(() => anthropicReply('ok'));
    await model.generateText({ messages: user('Hi'), maxTokens: 200 });
    expect(calls[0]!.body.max_tokens).toBe(200 + 4096);
  });

  it('caches the prefix of a conversation that already has a reply', async () => {
    const { model, calls } = setup(() => anthropicReply('ok'));
    await model.generateText({
      messages: [...user('Hi'), { role: 'assistant', content: 'Salut' }, ...user('Ça va ?')],
    });
    expect(calls[0]!.body.cache_control).toEqual({ type: 'ephemeral' });
  });

  it('gathers system messages, drops empty turns, and opens with a user turn', () => {
    expect(
      toAnthropicMessages([
        { role: 'system', content: 'A' },
        { role: 'assistant', content: 'Bonjour' },
        { role: 'user', content: '' },
        { role: 'system', content: [{ type: 'text', text: 'B' }] },
        { role: 'user', content: 'Salut' },
      ]),
    ).toEqual({
      system: 'A\n\nB',
      messages: [
        { role: 'user', content: '(Begin.)' },
        { role: 'assistant', content: 'Bonjour' },
        { role: 'user', content: 'Salut' },
      ],
    });
    expect(
      toAnthropicMessages([{ role: 'system', content: 'Only a system prompt' }]).messages,
    ).toEqual([{ role: 'user', content: '(Begin.)' }]);
  });

  it('sends image parts as base64 image blocks', async () => {
    const { model, calls } = setup(() => anthropicReply('un chat'));
    await model.generateText({
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', dataUrl: TINY_PNG },
            { type: 'text', text: 'Qu’est-ce que c’est ?' },
          ],
        },
      ],
    });
    expect(calls[0]!.body.messages[0].content).toEqual([
      {
        type: 'image',
        source: { type: 'base64', media_type: 'image/png', data: TINY_PNG.split(',')[1] },
      },
      { type: 'text', text: 'Qu’est-ce que c’est ?' },
    ]);
  });

  it('joins text blocks and ignores thinking and fallback blocks', async () => {
    const { model } = setup(() =>
      jsonResponse({
        content: [
          { type: 'thinking', thinking: '', signature: 'x' },
          { type: 'fallback', from: { model: 'a' }, to: { model: 'b' } },
          { type: 'text', text: 'Bon' },
          { type: 'text', text: 'jour' },
        ],
        stop_reason: 'end_turn',
      }),
    );
    expect(await model.generateText({ messages: user('Hi') })).toBe('Bonjour');
  });

  it('fails without a key before making a request', async () => {
    const { model, calls } = setup(() => anthropicReply('x'), { secret: undefined });
    await expect(model.generateText({ messages: user('Hi') })).rejects.toMatchObject({
      code: 'auth',
    });
    expect(calls).toHaveLength(0);
  });

  it('maps HTTP errors', async () => {
    const { model } = setup((_r, i) =>
      i === 0
        ? anthropicError(401, 'authentication_error', 'invalid x-api-key')
        : i === 1
          ? anthropicError(404, 'not_found_error', 'model: claude-nope')
          : i === 2
            ? anthropicError(429, 'rate_limit_error', 'Too many requests')
            : anthropicError(529, 'overloaded_error', 'Overloaded'),
    );
    await expect(model.generateText({ messages: user('Hi') })).rejects.toMatchObject({
      code: 'auth',
    });
    await expect(model.generateText({ messages: user('Hi') })).rejects.toMatchObject({
      code: 'model-not-found',
    });
    await expect(model.generateText({ messages: user('Hi') })).rejects.toMatchObject({
      code: 'quota',
    });
    await expect(model.generateText({ messages: user('Hi') })).rejects.toMatchObject({
      code: 'unavailable',
      status: 529,
    });
  });

  it('reports a refusal as refused with a plain hint', async () => {
    const { model, calls } = setup(() =>
      jsonResponse({
        content: [],
        stop_reason: 'refusal',
        stop_details: { type: 'refusal', category: 'cyber' },
      }),
    );
    const err = await model.generateText({ messages: user('Hi') }).catch((e: ModelError) => e);
    expect((err as ModelError).code).toBe('refused');
    expect((err as ModelError).hint).toMatch(/declined/);
    expect(calls).toHaveLength(1);
  });

  it('a refusal ends structured generation at once, as refused', async () => {
    const { model, calls } = setup(() => jsonResponse({ content: [], stop_reason: 'refusal' }));
    await expect(
      model.generateObject({ messages: user('x'), schema: Greeting, schemaName: 'Greeting' }),
    ).rejects.toMatchObject({ code: 'refused' });
    expect(calls).toHaveLength(1);
  });

  it('retries once with more room when thinking used the whole budget', async () => {
    const { model, calls } = setup((_r, i) =>
      i === 0 ? anthropicReply('', 'max_tokens') : anthropicReply('Bonjour'),
    );
    expect(await model.generateText({ messages: user('Hi'), maxTokens: 100 })).toBe('Bonjour');
    expect(calls[1]!.body.max_tokens).toBe((100 + 4096) * 4);
  });
});

describe('Anthropic adapter: optional extras', () => {
  it('never opts into refusal fallbacks by default: no fallbacks field, no beta header', async () => {
    const { model, calls } = setup(() => anthropicReply('ok'));
    await model.generateText({ messages: user('Hi') });
    await collect(model.streamText({ messages: user('Hi') }));
    await model
      .generateObject({
        messages: user('Hi'),
        schema: z.object({ a: z.string() }),
        schemaName: 'A',
      })
      .catch(() => undefined);
    expect(calls.length).toBeGreaterThanOrEqual(3);
    for (const call of calls) {
      expect(call.body).not.toHaveProperty('fallbacks');
      expect(call.headers['anthropic-beta']).toBeUndefined();
    }
  });

  it('sends fallbacks and its beta header only when refusalFallback is switched on', async () => {
    const { model, calls } = setup(() => anthropicReply('ok'), { refusalFallback: true });
    await model.generateText({ messages: user('Hi') });
    expect(calls[0]!.body.fallbacks).toBe('default');
    expect(calls[0]!.headers['anthropic-beta']).toBe(ANTHROPIC_FALLBACK_BETA);
  });

  it('resends without effort and caching when a model rejects them, and remembers', async () => {
    const { model, calls, learned } = setup((r) =>
      r.body.output_config?.effort
        ? anthropicError(
            400,
            'invalid_request_error',
            'output_config.effort: this model does not support the effort parameter',
          )
        : anthropicReply('ok'),
    );
    expect(await model.generateText({ messages: user('Hi') })).toBe('ok');
    expect(calls).toHaveLength(2);
    expect(calls[1]!.body).toEqual({
      model: 'claude-sonnet-5-6',
      max_tokens: 16000,
      messages: [{ role: 'user', content: 'Hi' }],
    });
    expect(learned.at(-1)).toMatchObject({ plain: true });
    await model.generateText({
      messages: [...user('Hi'), { role: 'assistant', content: 'Salut' }, ...user('Encore')],
    });
    expect(calls).toHaveLength(3);
    expect(calls[2]!.body).not.toHaveProperty('output_config');
    expect(calls[2]!.body).not.toHaveProperty('cache_control');
  });

  it('surfaces the real error when the plain request is rejected too, without giving up the extras', async () => {
    const { model, calls, learned } = setup(() =>
      anthropicError(
        400,
        'invalid_request_error',
        'prompt is too long: 1200000 tokens > 1000000 maximum',
      ),
    );
    await expect(model.generateText({ messages: user('Hi') })).rejects.toMatchObject({
      code: 'context-length',
    });
    expect(calls).toHaveLength(2);
    expect(learned).toEqual([]);
  });

  it('starts plain when that was learned earlier', async () => {
    const { model, calls } = setup(() => anthropicReply('ok'), { quirks: { plain: true } });
    await model.generateText({ messages: user('Hi') });
    expect(calls[0]!.body).not.toHaveProperty('output_config');
  });
});

describe('Anthropic adapter: streaming', () => {
  it('yields text deltas only', async () => {
    const { model, calls } = setup(() => anthropicStream(['Bon', 'jour', ' !']));
    expect(await collect(model.streamText({ messages: user('Hi') }))).toEqual([
      'Bon',
      'jour',
      ' !',
    ]);
    expect(calls[0]!.body.stream).toBe(true);
  });

  it('survives events split across chunks', async () => {
    const full = await anthropicStream(['مرحبا', ' بك']).text();
    const bytes = new TextEncoder().encode(full);
    const pieces: Uint8Array[] = [];
    for (let i = 0; i < bytes.length; i += 11) pieces.push(bytes.slice(i, i + 11));
    const { model } = setup(() => streamResponse(pieces));
    expect((await collect(model.streamText({ messages: user('Hi') }))).join('')).toBe('مرحبا بك');
  });

  it('raises an error event sent inside the stream', async () => {
    const { model } = setup(() =>
      streamResponse([
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Bon"}}\n\n',
        'event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n\n',
      ]),
    );
    await expect(collect(model.streamText({ messages: user('Hi') }))).rejects.toMatchObject({
      code: 'unavailable',
      status: 529,
    });
  });

  it('reports a refusal at the end of a stream', async () => {
    const { model } = setup(() => anthropicStream([], 'refusal'));
    await expect(collect(model.streamText({ messages: user('Hi') }))).rejects.toMatchObject({
      code: 'refused',
    });
  });

  it('retries a stream that ended at the token limit before any text', async () => {
    const { model, calls } = setup((_r, i) =>
      i === 0 ? anthropicStream([], 'max_tokens') : anthropicStream(['Salut']),
    );
    expect(await collect(model.streamText({ messages: user('Hi'), maxTokens: 50 }))).toEqual([
      'Salut',
    ]);
    expect(calls).toHaveLength(2);
  });
});

describe('Anthropic adapter: generateObject ladder', () => {
  it('rung 1: output_config.format with a strict JSON schema; null for an optional field is accepted', async () => {
    const { model, calls } = setup(() => anthropicReply(VALID));
    expect(
      await model.generateObject({
        messages: user('Greet me'),
        schema: Greeting,
        schemaName: 'Greeting',
      }),
    ).toEqual({ phrase: 'Bonjour' });
    const body = calls[0]!.body;
    expect(body.output_config.format.type).toBe('json_schema');
    expect(body.output_config.format.schema).toEqual({
      type: 'object',
      properties: {
        phrase: { type: 'string', description: '(minLength: 2)' },
        formal: { type: ['boolean', 'null'] },
      },
      required: ['phrase', 'formal'],
      additionalProperties: false,
    });
    expect(body.output_config).not.toHaveProperty('effort'); // structured generation keeps the model default
    expect(body.messages).toEqual([{ role: 'user', content: 'Greet me' }]);
  });

  it('remembers to start at the described schema once native output has failed', async () => {
    const { model, calls } = setup((r) =>
      r.body.output_config?.format
        ? anthropicReply('', 'schema_enforcement_failed')
        : anthropicReply(VALID),
    );
    const ask = () =>
      model.generateObject({ messages: user('x'), schema: Greeting, schemaName: 'Greeting' });
    await ask();
    await ask();
    expect(calls.map((c) => !!c.body.output_config?.format)).toEqual([true, false, false]);
  });

  it('reads the JSON from the last text block', async () => {
    const { model } = setup(() =>
      jsonResponse({
        content: [
          { type: 'text', text: 'Working on it.' },
          { type: 'text', text: VALID },
        ],
        stop_reason: 'end_turn',
      }),
    );
    expect(
      await model.generateObject({ messages: user('x'), schema: Greeting, schemaName: 'Greeting' }),
    ).toEqual({ phrase: 'Bonjour' });
  });

  it('repairs once by showing the validation errors', async () => {
    const { model, calls } = setup((_r, i) =>
      i === 0 ? anthropicReply('{"phrase":"x"}') : anthropicReply(VALID),
    );
    await model.generateObject({
      messages: user('Greet me'),
      schema: Greeting,
      schemaName: 'Greeting',
    });
    expect(calls).toHaveLength(2);
    expect(calls[1]!.body.messages).toHaveLength(3);
    expect(calls[1]!.body.messages[1]).toEqual({ role: 'assistant', content: '{"phrase":"x"}' });
    expect(calls[1]!.body.messages[2].content).toMatch(/phrase: /);
  });

  it('falls to the described-schema prompt when schema enforcement fails', async () => {
    const { model, calls } = setup((r) =>
      r.body.output_config?.format
        ? jsonResponse({ content: [], stop_reason: 'schema_enforcement_failed' })
        : anthropicReply('```json\n{"phrase":"Bonjour"}\n```'),
    );
    expect(
      await model.generateObject({
        messages: user('Greet me'),
        schema: Greeting,
        schemaName: 'Greeting',
      }),
    ).toEqual({ phrase: 'Bonjour' });
    expect(calls).toHaveLength(2);
    expect(calls[1]!.body.output_config?.format).toBeUndefined();
    expect(calls[1]!.body.messages[0].content).toContain('<json_schema>');
  });

  it('falls to the prompt rung when the model rejects structured output, and remembers', async () => {
    const { model, calls, learned } = setup((r) =>
      r.body.output_config?.format
        ? anthropicError(
            400,
            'invalid_request_error',
            'output_config.format: structured outputs are not available for this model',
          )
        : anthropicReply('{"phrase":"Bonjour"}'),
    );
    await model.generateObject({
      messages: user('Greet me'),
      schema: Greeting,
      schemaName: 'Greeting',
    });
    expect(calls.length).toBe(3); // with extras, without extras, then the prompt rung
    expect(learned.at(-1)).toMatchObject({ noJsonSchema: true });
  });

  it('skips the native rung for a schema outside the strict subset', async () => {
    const Scores = z.object({ scores: z.record(z.string(), z.number()) });
    const { model, calls } = setup(() => anthropicReply('{"scores":{"a":1}}'));
    await model.generateObject({ messages: user('x'), schema: Scores, schemaName: 'Scores' });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body.output_config?.format).toBeUndefined();
  });

  it('fails with bad-output after both rungs and their repairs', async () => {
    const { model, calls } = setup(() => anthropicReply('Je préfère bavarder.'));
    await expect(
      model.generateObject({ messages: user('x'), schema: Greeting, schemaName: 'Greeting' }),
    ).rejects.toMatchObject({ code: 'bad-output' });
    expect(calls).toHaveLength(4);
  });

  it('has no JSON-mode rung', async () => {
    const { model } = setup(() => anthropicReply(VALID));
    await expect(
      model.tryMode('json', { messages: user('x'), schema: Greeting, schemaName: 'Greeting' }),
    ).rejects.toMatchObject({ code: 'unsupported' });
  });
});

describe('Anthropic adapter: onFinish', () => {
  const Greet = z.object({ phrase: z.string() });
  const run = async (handler: FakeHandler, how: 'text' | 'stream' | 'object') => {
    const { model } = setup(handler);
    const seen: boolean[] = [];
    const options = {
      messages: [{ role: 'user' as const, content: 'x' }],
      maxTokens: 20,
      onFinish: (info: { truncated: boolean }) => void seen.push(info.truncated),
    };
    let failed = false;
    try {
      if (how === 'text') await model.generateText(options);
      else if (how === 'stream') await collect(model.streamText(options));
      else await model.generateObject({ ...options, schema: Greet, schemaName: 'Greet' });
    } catch {
      failed = true;
    }
    return { seen, failed };
  };

  it('says once whether the token limit cut the reply short', async () => {
    const half = 'أَهْلًا بِ';
    for (const stop of ['max_tokens', 'model_context_window_exceeded']) {
      expect((await run(() => anthropicReply(half, stop), 'text')).seen).toEqual([true]);
      expect((await run(() => anthropicStream([half], stop), 'stream')).seen).toEqual([true]);
      expect((await run(() => anthropicReply(half, stop), 'stream')).seen).toEqual([true]);
    }
    expect((await run(() => anthropicReply('Hola.'), 'text')).seen).toEqual([false]);
    expect((await run(() => anthropicStream(['Hola.']), 'stream')).seen).toEqual([false]);
    expect((await run(() => anthropicReply('{"phrase":"Hola"}'), 'object')).seen).toEqual([false]);
  });

  it('is not called on a refusal or an error', async () => {
    const refused = () => anthropicStream(['Ho'], 'refusal');
    expect(await run(refused, 'stream')).toEqual({ seen: [], failed: true });
    const denied = () => anthropicError(401, 'authentication_error', 'x');
    expect(await run(denied, 'text')).toEqual({ seen: [], failed: true });
  });
});
