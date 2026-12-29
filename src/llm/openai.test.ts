import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ModelError } from '@/contracts/model';
import type { ModelCapabilities } from '@/contracts/model';
import { createTutorModel } from './adapter';
import { createOpenAICompatibleModel } from './openai';
import {
  TINY_PNG,
  collect,
  fakeFetch,
  jsonResponse,
  openAiError,
  openAiReply,
  openAiStream,
  streamResponse,
} from './test-helpers';
import type { FakeHandler } from './test-helpers';
import type { AdapterConfig, Quirks } from './types';

const Greeting = z.object({ phrase: z.string().min(2), formal: z.boolean() });
const VALID = '{"phrase":"Buenos días","formal":true}';

function setup(
  handler: FakeHandler,
  overrides: Partial<AdapterConfig> & { capabilities?: ModelCapabilities; preset?: string } = {},
) {
  const fake = fakeFetch(handler);
  const learned: Quirks[] = [];
  const { capabilities, preset, ...config } = overrides;
  const model = createOpenAICompatibleModel({
    connection: {
      id: 'c1',
      preset: preset ?? 'custom',
      protocol: 'openai-compatible',
      baseUrl: 'https://llm.example.com/v1',
      model: 'test-model',
      label: 'Test model',
      capabilities,
    },
    secret: 'sk-secret-123',
    fetch: fake.fetch,
    retry: { attempts: 0 },
    onQuirks: (q) => learned.push(q),
    ...config,
  });
  return { model, calls: fake.calls, learned };
}

const user = (content: string) => [{ role: 'user' as const, content }];
const PROBED: ModelCapabilities = {
  jsonSchema: true,
  jsonMode: true,
  vision: true,
  streaming: true,
  probedAt: 1,
};

describe('OpenAI-compatible adapter: requests', () => {
  it('posts to /chat/completions with the key as a bearer token', async () => {
    const { model, calls } = setup(() => openAiReply('Hola'));
    expect(
      await model.generateText({ messages: user('Hi'), temperature: 0.3, maxTokens: 50 }),
    ).toBe('Hola');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://llm.example.com/v1/chat/completions');
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.headers.authorization).toBe('Bearer sk-secret-123');
    expect(calls[0]!.headers['content-type']).toBe('application/json');
    expect(calls[0]!.body).toEqual({
      model: 'test-model',
      messages: [{ role: 'user', content: 'Hi' }],
      max_tokens: 50,
      temperature: 0.3,
    });
  });

  it('sends no Authorization header for a keyless local server', async () => {
    const { model, calls } = setup(() => openAiReply('ok'), { secret: undefined });
    await model.generateText({ messages: user('Hi') });
    expect(calls[0]!.headers.authorization).toBeUndefined();
    expect(calls[0]!.body).not.toHaveProperty('max_tokens');
  });

  it('fails with an auth error when the stored key is missing', async () => {
    const { model, calls } = setup(() => openAiReply('ok'), {
      secret: () => undefined,
      expectsSecret: true,
    });
    await expect(model.generateText({ messages: user('Hi') })).rejects.toMatchObject({
      code: 'auth',
    });
    expect(calls).toHaveLength(0);
  });

  it('sends image parts as image_url data URLs and flattens text-only part lists', async () => {
    const { model, calls } = setup(() => openAiReply('a cat'));
    await model.generateText({
      messages: [
        { role: 'system', content: [{ type: 'text', text: 'Be brief.' }] },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'What is this?' },
            { type: 'image', dataUrl: TINY_PNG },
          ],
        },
      ],
    });
    expect(calls[0]!.body.messages).toEqual([
      { role: 'system', content: 'Be brief.' },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'What is this?' },
          { type: 'image_url', image_url: { url: TINY_PNG } },
        ],
      },
    ]);
  });

  it('refuses images up front when the probe found no vision', async () => {
    const { model, calls } = setup(() => openAiReply('x'), {
      capabilities: { ...PROBED, vision: false },
    });
    await expect(
      model.generateText({
        messages: [{ role: 'user', content: [{ type: 'image', dataUrl: TINY_PNG }] }],
      }),
    ).rejects.toMatchObject({ code: 'unsupported' });
    expect(calls).toHaveLength(0);
  });

  it('strips a local model’s <think> block and reads part-array content', async () => {
    const { model } = setup((_r, i) =>
      i === 0
        ? openAiReply('<think>The user greets me.</think>\n\n¡Hola!')
        : jsonResponse({
            choices: [
              {
                message: {
                  content: [
                    { type: 'thinking', thinking: 'x' },
                    { type: 'text', text: 'Salut' },
                  ],
                },
                finish_reason: 'stop',
              },
            ],
          }),
    );
    expect(await model.generateText({ messages: user('Hi') })).toBe('¡Hola!');
    expect(await model.generateText({ messages: user('Hi') })).toBe('Salut');
  });

  it('maps HTTP failures to ModelError', async () => {
    const { model } = setup((_r, i) =>
      i === 0
        ? openAiError(401, 'Incorrect API key provided')
        : i === 1
          ? openAiError(429, 'Rate limit reached')
          : openAiError(404, 'The model `x` does not exist'),
    );
    await expect(model.generateText({ messages: user('Hi') })).rejects.toMatchObject({
      code: 'auth',
      status: 401,
    });
    await expect(model.generateText({ messages: user('Hi') })).rejects.toMatchObject({
      code: 'quota',
      status: 429,
    });
    await expect(model.generateText({ messages: user('Hi') })).rejects.toMatchObject({
      code: 'model-not-found',
      status: 404,
    });
  });

  it('maps an error object delivered with HTTP 200', async () => {
    const { model } = setup(() =>
      jsonResponse({ error: { message: 'Insufficient credits', code: 402 } }),
    );
    await expect(model.generateText({ messages: user('Hi') })).rejects.toMatchObject({
      code: 'quota',
    });
  });

  it('reports cancellation as aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const { model } = setup(() => openAiReply('x'));
    await expect(
      model.generateText({ messages: user('Hi'), signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'aborted' });
  });

  it('never puts the key in an error', async () => {
    const { model } = setup(() => openAiError(401, 'Incorrect API key provided: sk-secret-123'));
    const err = await model.generateText({ messages: user('Hi') }).catch((e: ModelError) => e);
    expect(
      JSON.stringify({ m: (err as ModelError).message, h: (err as ModelError).hint }),
    ).not.toContain('sk-secret-123');
  });
});

describe('OpenAI-compatible adapter: learning the request shape', () => {
  it('switches to max_completion_tokens when max_tokens is rejected, and remembers', async () => {
    const { model, calls, learned } = setup((r) =>
      'max_tokens' in r.body
        ? openAiError(
            400,
            "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.",
            {
              param: 'max_tokens',
              code: 'unsupported_parameter',
            },
          )
        : openAiReply('ok'),
    );
    expect(await model.generateText({ messages: user('Hi'), maxTokens: 40 })).toBe('ok');
    expect(calls).toHaveLength(2);
    expect(calls[1]!.body.max_completion_tokens).toBe(40);
    expect(calls[1]!.body).not.toHaveProperty('max_tokens');
    expect(learned.at(-1)).toMatchObject({ tokenParam: 'max_completion_tokens' });
    await model.generateText({ messages: user('Again'), maxTokens: 40 });
    expect(calls).toHaveLength(3);
    expect(calls[2]!.body.max_completion_tokens).toBe(40);
  });

  it('does not mistake "max_tokens is too large" for an unsupported parameter', async () => {
    const { model, calls } = setup(() =>
      openAiError(
        400,
        'max_tokens is too large: 999999. This model supports at most 16384 completion tokens.',
        { param: 'max_tokens' },
      ),
    );
    await expect(
      model.generateText({ messages: user('Hi'), maxTokens: 999999 }),
    ).rejects.toBeInstanceOf(ModelError);
    expect(calls).toHaveLength(1);
  });

  it('falls back to max_tokens when a strict server rejects max_completion_tokens (Mistral-style 422)', async () => {
    const { model, calls } = setup(
      (r) =>
        'max_completion_tokens' in r.body
          ? jsonResponse(
              {
                object: 'error',
                message: {
                  detail: [
                    {
                      type: 'extra_forbidden',
                      loc: ['body', 'max_completion_tokens'],
                      msg: 'Extra inputs are not permitted',
                    },
                  ],
                },
              },
              422,
            )
          : openAiReply('ok'),
      { quirks: { tokenParam: 'max_completion_tokens' } },
    );
    expect(await model.generateText({ messages: user('Hi'), maxTokens: 40 })).toBe('ok');
    expect(calls[1]!.body.max_tokens).toBe(40);
  });

  it('drops a temperature the model will not take', async () => {
    const { model, calls, learned } = setup((r) =>
      'temperature' in r.body
        ? openAiError(
            400,
            "Unsupported value: 'temperature' does not support 0.2 with this model. Only the default (1) value is supported.",
            { param: 'temperature' },
          )
        : openAiReply('ok'),
    );
    expect(await model.generateText({ messages: user('Hi'), temperature: 0.2 })).toBe('ok');
    expect(calls[1]!.body).not.toHaveProperty('temperature');
    expect(learned.at(-1)).toMatchObject({ noTemperature: true });
  });

  it('asks for low reasoning effort on chat turns where the provider is known to take it, and stops if refused', async () => {
    const { model, calls } = setup(
      (r) =>
        'reasoning_effort' in r.body
          ? openAiError(400, 'Unrecognized request argument supplied: reasoning_effort')
          : openAiReply('ok'),
      { quirks: { reasoningEffort: 'low' } },
    );
    await model.generateText({ messages: user('Hi') });
    expect(calls[0]!.body.reasoning_effort).toBe('low');
    expect(calls[1]!.body).not.toHaveProperty('reasoning_effort');
    await model.generateText({ messages: user('Hi') });
    expect(calls[2]!.body).not.toHaveProperty('reasoning_effort');
  });

  it('asks for low reasoning effort on structured calls too', async () => {
    const { model, calls } = setup(() => openAiReply(VALID), {
      quirks: { reasoningEffort: 'low' },
    });
    await model.generateObject({
      messages: user('Greet'),
      schema: Greeting,
      schemaName: 'Greeting',
    });
    expect(calls[0]!.body.reasoning_effort).toBe('low');
  });

  it('drops a refused reasoning effort without giving up the JSON schema', async () => {
    for (const message of [
      '"gemma3:4b" does not support thinking', // Ollama
      'reasoning_effort must be one of: high',
      'Provider returned error', // OpenRouter, which does not say what was wrong
      'Request contains an invalid argument.', // Gemini
    ]) {
      const { model, calls, learned } = setup(
        (r) => ('reasoning_effort' in r.body ? openAiError(400, message) : openAiReply(VALID)),
        { quirks: { reasoningEffort: 'low' } },
      );
      const ask = () =>
        model.generateObject({ messages: user('x'), schema: Greeting, schemaName: 'Greeting' });
      await ask();
      expect(calls).toHaveLength(2);
      expect(calls[1]!.body.response_format.type).toBe('json_schema');
      expect(learned.at(-1)).toEqual({ reasoningEffort: null });
      await ask();
      expect(calls).toHaveLength(3);
    }
  });

  it('keeps the reasoning effort when an unexplained rejection was about something else', async () => {
    const { model, calls, learned } = setup(() => openAiError(400, 'Provider returned error'), {
      quirks: { reasoningEffort: 'low' },
    });
    await expect(model.generateText({ messages: user('x') })).rejects.toMatchObject({
      code: 'unknown',
    });
    expect(calls).toHaveLength(2);
    expect(learned).toEqual([]);
  });

  it('asks a model that thought its whole budget away to think less', async () => {
    for (const [selfHosted, effort] of [
      [true, 'none'],
      [false, 'low'],
    ] as const) {
      const { model, calls } = setup(
        (r) => ('reasoning_effort' in r.body ? openAiReply(VALID) : openAiReply('', 'length')),
        { selfHosted },
      );
      await model.generateObject({
        messages: user('x'),
        schema: Greeting,
        schemaName: 'Greeting',
        maxTokens: 100,
      });
      expect(calls).toHaveLength(2);
      expect(calls[1]!.body.reasoning_effort).toBe(effort);
    }
  });

  it('switches thinking off for the Ollama preset, on chat and structured calls', async () => {
    const fake = fakeFetch(() => openAiReply(VALID));
    const model = createTutorModel({
      connection: {
        id: 'c',
        preset: 'ollama',
        protocol: 'openai-compatible',
        baseUrl: 'http://localhost:11434/v1',
        model: 'gemma4:e4b',
        label: 'x',
      },
      fetch: fake.fetch,
      selfHosted: true,
    });
    await model.generateText({ messages: user('x') });
    await model.generateObject({ messages: user('x'), schema: Greeting, schemaName: 'Greeting' });
    expect(fake.calls.map((c) => c.body.reasoning_effort)).toEqual(['none', 'none']);
  });

  it('retries once with more room when hidden reasoning used up the whole budget, then keeps headroom', async () => {
    const { model, calls, learned } = setup((_r, i) =>
      i === 0 ? openAiReply('', 'length') : openAiReply('Hola'),
    );
    expect(await model.generateText({ messages: user('Hi'), maxTokens: 100 })).toBe('Hola');
    expect(calls[0]!.body.max_tokens).toBe(100);
    expect(calls[1]!.body.max_tokens).toBeGreaterThan(4000);
    expect(learned.at(-1)).toMatchObject({ headroom: true });
    await model.generateText({ messages: user('Hi'), maxTokens: 100 });
    expect(calls[2]!.body.max_tokens).toBe(100 + 4096);
  });

  it('gives up with bad-output when the reply is still empty after the retry', async () => {
    const { model, calls } = setup(() => openAiReply('', 'length'));
    await expect(
      model.generateText({ messages: user('Hi'), maxTokens: 100 }),
    ).rejects.toMatchObject({ code: 'bad-output' });
    expect(calls).toHaveLength(2);
  });
});

describe('OpenAI-compatible adapter: streaming', () => {
  it('yields text deltas from an SSE stream', async () => {
    const { model, calls } = setup(() => openAiStream(['¡Ho', 'la', '!', ' ¿Qué tal?']));
    expect(await collect(model.streamText({ messages: user('Hi') }))).toEqual([
      '¡Ho',
      'la',
      '!',
      ' ¿Qué tal?',
    ]);
    expect(calls[0]!.body.stream).toBe(true);
  });

  it('reassembles events split at awkward places, with comments and \\r\\n endings', async () => {
    const raw =
      ': OPENROUTER PROCESSING\r\n\r\n' +
      `data: ${JSON.stringify({ choices: [{ delta: { role: 'assistant', content: '' } }] })}\r\n\r\n` +
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'नमस्ते' } }] })}\r\n\r\n` +
      `data: ${JSON.stringify({ choices: [{ delta: { content: ' दोस्त' } }] })}\r\n\r\n` +
      `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\r\n\r\n` +
      'data: [DONE]\r\n\r\n';
    const bytes = new TextEncoder().encode(raw);
    const pieces: Uint8Array[] = [];
    for (let i = 0; i < bytes.length; i += 7) pieces.push(bytes.slice(i, i + 7));
    const { model } = setup(() => streamResponse(pieces));
    expect((await collect(model.streamText({ messages: user('Hi') }))).join('')).toBe('नमस्ते दोस्त');
  });

  it('hides a streamed <think> block', async () => {
    const { model } = setup(() =>
      openAiStream(['<th', 'ink>plan', 'ning…</thi', 'nk>\n\n', 'Bonjour', ' !']),
    );
    expect((await collect(model.streamText({ messages: user('Hi') }))).join('')).toBe('Bonjour !');
  });

  it('raises an error sent inside the stream', async () => {
    const { model } = setup(() =>
      streamResponse([
        `data: ${JSON.stringify({ choices: [{ delta: { content: 'Ho' } }] })}\n\n`,
        `data: ${JSON.stringify({ error: { message: 'Rate limit exceeded', code: 429 } })}\n\n`,
      ]),
    );
    const seen: string[] = [];
    const run = (async () => {
      for await (const piece of model.streamText({ messages: user('Hi') })) seen.push(piece);
    })();
    await expect(run).rejects.toMatchObject({ code: 'quota' });
    expect(seen).toEqual(['Ho']);
  });

  it('accepts a server that ignores stream:true and answers in one piece', async () => {
    const { model } = setup(() => openAiReply('Hola'));
    expect(await collect(model.streamText({ messages: user('Hi') }))).toEqual(['Hola']);
  });

  it('uses a plain request when the probe found streaming unsupported', async () => {
    const { model, calls } = setup(() => openAiReply('Hola'), {
      capabilities: { ...PROBED, streaming: false },
    });
    expect(await collect(model.streamText({ messages: user('Hi') }))).toEqual(['Hola']);
    expect(calls[0]!.body).not.toHaveProperty('stream');
  });

  it('retries a stream that was cut off before any visible text', async () => {
    const { model, calls } = setup((_r, i) =>
      i === 0 ? openAiStream([], 'length') : openAiStream(['Hola']),
    );
    expect(await collect(model.streamText({ messages: user('Hi'), maxTokens: 50 }))).toEqual([
      'Hola',
    ]);
    expect(calls[1]!.body.max_tokens).toBeGreaterThan(4000);
  });

  it('maps a rejected stream request before yielding anything', async () => {
    const { model } = setup(() => openAiError(401, 'bad key'));
    await expect(collect(model.streamText({ messages: user('Hi') }))).rejects.toMatchObject({
      code: 'auth',
    });
  });
});

describe('OpenAI-compatible adapter: generateObject ladder', () => {
  it('rung 1: native JSON schema, strict, with the strictified schema', async () => {
    const { model, calls } = setup(() => openAiReply(VALID));
    expect(
      await model.generateObject({
        messages: user('Greet me'),
        schema: Greeting,
        schemaName: 'Greeting!',
      }),
    ).toEqual({ phrase: 'Buenos días', formal: true });
    expect(calls).toHaveLength(1);
    const format = calls[0]!.body.response_format;
    expect(format.type).toBe('json_schema');
    expect(format.json_schema.name).toBe('Greeting_');
    expect(format.json_schema.strict).toBe(true);
    expect(format.json_schema.schema).toMatchObject({
      type: 'object',
      additionalProperties: false,
      required: ['phrase', 'formal'],
    });
    expect(format.json_schema.schema.properties.phrase).not.toHaveProperty('minLength');
    expect(calls[0]!.body.messages).toEqual([{ role: 'user', content: 'Greet me' }]); // no schema text needed
  });

  it('rung 1 repair: shows the model its validation errors once', async () => {
    const { model, calls } = setup((_r, i) =>
      i === 0 ? openAiReply('{"phrase":"x","formal":"yes"}') : openAiReply(VALID),
    );
    await model.generateObject({
      messages: user('Greet me'),
      schema: Greeting,
      schemaName: 'Greeting',
    });
    expect(calls).toHaveLength(2);
    const repair = calls[1]!.body.messages;
    expect(repair[1]).toEqual({ role: 'assistant', content: '{"phrase":"x","formal":"yes"}' });
    expect(repair[2].role).toBe('user');
    expect(repair[2].content).toMatch(/phrase: /);
    expect(repair[2].content).toMatch(/formal: /);
    expect(calls[1]!.body.response_format.type).toBe('json_schema');
  });

  it('rung 2: falls to JSON mode when the endpoint rejects json_schema, and remembers', async () => {
    const { model, calls, learned } = setup((r) =>
      r.body.response_format?.type === 'json_schema'
        ? openAiError(
            400,
            "Invalid parameter: 'response_format' of type 'json_schema' is not supported with this model.",
          )
        : openAiReply(VALID),
    );
    await model.generateObject({
      messages: user('Greet me'),
      schema: Greeting,
      schemaName: 'Greeting',
    });
    expect(calls).toHaveLength(2);
    expect(calls[1]!.body.response_format).toEqual({ type: 'json_object' });
    expect(calls[1]!.body.messages[0].content).toContain('JSON Schema "Greeting"');
    expect(calls[1]!.body.messages[0].content).toContain('"minLength":2');
    expect(learned.at(-1)).toMatchObject({ noJsonSchema: true });
    await model.generateObject({
      messages: user('Again'),
      schema: Greeting,
      schemaName: 'Greeting',
    });
    expect(calls[2]!.body.response_format).toEqual({ type: 'json_object' });
  });

  it('rung 3: falls to a plain prompt when JSON mode is rejected too, tolerating fenced, chatty output', async () => {
    const { model, calls } = setup((r) =>
      r.body.response_format
        ? openAiError(400, 'response_format is not supported')
        : openAiReply(
            'Sure! Here you go:\n```json\n{"phrase": "Buenos días", "formal": true,}\n```\nAnything else?',
          ),
    );
    expect(
      await model.generateObject({
        messages: user('Greet me'),
        schema: Greeting,
        schemaName: 'Greeting',
      }),
    ).toEqual({ phrase: 'Buenos días', formal: true });
    expect(calls).toHaveLength(3);
    expect(calls[2]!.body).not.toHaveProperty('response_format');
    expect(calls[2]!.body.messages[0].content).toContain('<json_schema>');
  });

  const askGreeting = (model: ReturnType<typeof setup>['model']) =>
    model.generateObject({ messages: user('x'), schema: Greeting, schemaName: 'Greeting' });
  const rungs = (calls: { body: any }[]) =>
    // eslint-disable-line @typescript-eslint/no-explicit-any
    calls.map((c) => c.body.response_format?.type ?? 'none');

  it('starts at the rung that worked once a higher one has failed, also after a reload', async () => {
    const ignoresSchema: FakeHandler = (r) =>
      openAiReply(r.body.response_format?.type === 'json_schema' ? 'Sure!' : VALID);
    const { model, calls, learned } = setup(ignoresSchema);
    await askGreeting(model);
    await askGreeting(model);
    expect(rungs(calls)).toEqual(['json_schema', 'json_schema', 'json_object', 'json_object']);
    expect(learned.at(-1)).toEqual({ objectStart: 'json' });
    const later = setup(ignoresSchema, { quirks: learned.at(-1) });
    await askGreeting(later.model);
    expect(rungs(later.calls)).toEqual(['json_object']);
  });

  it('goes back up the ladder when the remembered rung stops working', async () => {
    const { model, calls, learned } = setup(
      (r) => openAiReply(r.body.response_format?.type === 'json_schema' ? VALID : 'Sure!'),
      { quirks: { objectStart: 'prompt' } },
    );
    await askGreeting(model);
    expect(rungs(calls)).toEqual(['none', 'none', 'json_schema']);
    expect(learned.at(-1)).toEqual({ objectStart: 'schema' });
  });

  it('moves on from schema mode when every call needs a repair, but not after a single one', async () => {
    const wrongFirst: FakeHandler = (r) =>
      openAiReply(
        r.body.response_format?.type === 'json_schema' && r.body.messages.length === 1
          ? '{"greeting":"Hola"}'
          : VALID,
      );
    const { model, calls } = setup(wrongFirst);
    await askGreeting(model);
    await askGreeting(model);
    await askGreeting(model);
    expect(rungs(calls)).toEqual([...Array(4).fill('json_schema'), 'json_object']);

    const once = setup((_r, i) => openAiReply(i === 0 ? '{}' : VALID));
    await askGreeting(once.model);
    await askGreeting(once.model);
    expect(once.learned).toEqual([]);
  });

  it('walks every rung with one repair each and then fails with bad-output', async () => {
    const { model, calls } = setup(() => openAiReply('I would rather chat.'));
    const err = await model
      .generateObject({ messages: user('Greet me'), schema: Greeting, schemaName: 'Greeting' })
      .catch((e: ModelError) => e);
    expect(err).toBeInstanceOf(ModelError);
    expect((err as ModelError).code).toBe('bad-output');
    expect((err as ModelError).hint).toBeTruthy();
    expect(calls.map((c) => c.body.response_format?.type ?? 'none')).toEqual([
      'json_schema',
      'json_schema',
      'json_object',
      'json_object',
      'none',
      'none',
    ]);
  });

  it('honours repairs: 0', async () => {
    const { model, calls } = setup(() => openAiReply('nope'));
    await expect(
      model.generateObject({
        messages: user('x'),
        schema: Greeting,
        schemaName: 'Greeting',
        repairs: 0,
      }),
    ).rejects.toMatchObject({ code: 'bad-output' });
    expect(calls).toHaveLength(3);
  });

  it('starts lower on the ladder when the probe found a rung missing', async () => {
    const { model, calls } = setup(() => openAiReply(VALID), {
      capabilities: { ...PROBED, jsonSchema: false, jsonMode: false },
    });
    await model.generateObject({
      messages: user('Greet me'),
      schema: Greeting,
      schemaName: 'Greeting',
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).not.toHaveProperty('response_format');
  });

  it('sends a schema outside the strict subset as best-effort (strict: false, full schema)', async () => {
    const Scores = z.object({ scores: z.record(z.string(), z.number()) });
    const { model, calls } = setup(() => openAiReply('{"scores":{"a":1}}'));
    expect(
      await model.generateObject({ messages: user('x'), schema: Scores, schemaName: 'Scores' }),
    ).toEqual({ scores: { a: 1 } });
    expect(calls[0]!.body.response_format.json_schema.strict).toBe(false);
  });

  it('asks for a shorter answer with a larger budget when the JSON was cut off', async () => {
    const { model, calls } = setup((_r, i) =>
      i === 0 ? openAiReply('{"phrase":"Buenos d', 'length') : openAiReply(VALID),
    );
    await model.generateObject({
      messages: user('Greet me'),
      schema: Greeting,
      schemaName: 'Greeting',
      maxTokens: 20,
    });
    expect(calls[1]!.body.max_tokens).toBe(40);
    expect(calls[1]!.body.messages.at(-1).content).toContain('cut off');
  });

  it('does not descend the ladder for auth, quota or network failures', async () => {
    for (const [status, code] of [
      [401, 'auth'],
      [429, 'quota'],
      [500, 'unknown'],
    ] as const) {
      const { model, calls } = setup(() => openAiError(status, 'nope'));
      await expect(
        model.generateObject({ messages: user('x'), schema: Greeting, schemaName: 'Greeting' }),
      ).rejects.toMatchObject({ code });
      expect(calls).toHaveLength(1);
    }
  });

  it('reports a refusal as refused without trying further rungs', async () => {
    const { model, calls } = setup(() =>
      jsonResponse({
        choices: [
          {
            message: { content: null, refusal: 'I cannot help with that.' },
            finish_reason: 'stop',
          },
        ],
      }),
    );
    const err = await model
      .generateObject({ messages: user('x'), schema: Greeting, schemaName: 'Greeting' })
      .catch((e: ModelError) => e);
    expect(err).toMatchObject({ name: 'ModelError', code: 'refused' });
    expect((err as ModelError).hint).toMatch(/declined/);
    expect(calls).toHaveLength(1);
  });

  it('reports a content-filter stop with no text as refused, in one piece or streamed', async () => {
    const whole = setup(() =>
      jsonResponse({ choices: [{ message: { content: '' }, finish_reason: 'content_filter' }] }),
    );
    await expect(whole.model.generateText({ messages: user('x') })).rejects.toMatchObject({
      code: 'refused',
    });
    const streamed = setup(() => openAiStream([], 'content_filter'));
    await expect(collect(streamed.model.streamText({ messages: user('x') }))).rejects.toMatchObject(
      { code: 'refused' },
    );
  });

  it('surfaces an overloaded provider as unavailable', async () => {
    const { model } = setup(() => openAiError(503, 'The server is overloaded'));
    await expect(model.generateText({ messages: user('x') })).rejects.toMatchObject({
      code: 'unavailable',
      status: 503,
    });
  });

  it('tryMode runs exactly one rung', async () => {
    const { model, calls } = setup(() => openAiReply('not json'));
    await expect(
      model.tryMode('json', { messages: user('x'), schema: Greeting, schemaName: 'Greeting' }),
    ).rejects.toMatchObject({ code: 'bad-output' });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body.response_format).toEqual({ type: 'json_object' });
  });
});

describe('OpenAI-compatible adapter: secret handling', () => {
  it('does not expose the key as a property of the model object', () => {
    const { model } = setup(() => openAiReply('x'));
    expect(JSON.stringify(model)).not.toContain('sk-secret-123');
    expect(Object.values(model as unknown as Record<string, unknown>)).not.toContain(
      'sk-secret-123',
    );
  });
});

describe('OpenAI-compatible adapter: onFinish', () => {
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
    expect((await run(() => openAiReply(half, 'length'), 'text')).seen).toEqual([true]);
    expect((await run(() => openAiReply('Hola.'), 'text')).seen).toEqual([false]);
    expect((await run(() => openAiStream([half], 'length'), 'stream')).seen).toEqual([true]);
    expect((await run(() => openAiStream(['Hola.']), 'stream')).seen).toEqual([false]);
    // a server that ignores stream: true
    expect((await run(() => openAiReply(half, 'length'), 'stream')).seen).toEqual([true]);
  });

  it('reads Ollama’s done_reason', async () => {
    const choice = { message: { content: 'Ho' }, finish_reason: null, done_reason: 'length' };
    expect((await run(() => jsonResponse({ choices: [choice] }), 'text')).seen).toEqual([true]);
    const chunks = [
      { choices: [{ delta: { content: 'Ho' } }] },
      { choices: [{ delta: {} }], done_reason: 'length' },
    ].map((c) => `data: ${JSON.stringify(c)}\n\n`);
    expect((await run(() => streamResponse(chunks), 'stream')).seen).toEqual([true]);
  });

  it('is called once for a structured call, however many requests it took', async () => {
    const { seen } = await run(
      (_r, i) =>
        i === 0 ? openAiReply('{"phrase":"Ho', 'length') : openAiReply('{"phrase":"Hola"}'),
      'object',
    );
    expect(seen).toEqual([false]);
  });

  it('is called once when an empty first reply is retried', async () => {
    const { seen } = await run(
      (_r, i) => (i === 0 ? openAiStream([], 'length') : openAiStream(['Hola.'])),
      'stream',
    );
    expect(seen).toEqual([false]);
  });

  it('is not called when the call fails or is cancelled', async () => {
    const broken = () =>
      streamResponse([
        'data: {"choices":[{"delta":{"content":"Ho"}}]}\n\n',
        'data: {"error":{"message":"down","code":503}}\n\n',
      ]);
    expect(await run(broken, 'stream')).toEqual({ seen: [], failed: true });
    expect(await run(() => openAiError(500, 'x'), 'text')).toEqual({ seen: [], failed: true });
    expect(await run(() => openAiReply('no'), 'object')).toEqual({ seen: [], failed: true });

    const controller = new AbortController();
    const seen: boolean[] = [];
    const { model } = setup(() => openAiStream(['Ho', 'la']));
    for await (const _piece of model.streamText({
      messages: user('x'),
      signal: controller.signal,
      onFinish: (info) => void seen.push(info.truncated),
    })) {
      void _piece;
      controller.abort();
    }
    expect(seen).toEqual([]);
  });
});
