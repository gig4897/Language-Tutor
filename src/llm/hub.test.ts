import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { ModelCapabilities, ModelFitness } from '@/contracts/model';
import { createModelHub } from './hub';
import type { ModelHubOptions } from './hub';
import { createIndexedDbStorage, createMemoryStorage } from './storage';
import { challengeFor } from './pkce';
import {
  collect,
  fakeFetch,
  jsonResponse,
  openAiError,
  openAiReply,
  openAiStream,
} from './test-helpers';
import type { FakeHandler } from './test-helpers';

let counter = 0;
const freshDb = () => `hub-test-${Date.now()}-${counter++}`;
const SECRET = 'sk-or-v1-TOP-SECRET-0123456789';
const CAPS: ModelCapabilities = {
  jsonSchema: true,
  jsonMode: true,
  vision: false,
  streaming: true,
  probedAt: 5,
};

const openaiDraft = {
  preset: 'openai',
  protocol: 'openai-compatible' as const,
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-6.2-sol',
  label: '',
  reach: 'public' as const,
};
const ollamaDraft = {
  preset: 'ollama',
  protocol: 'openai-compatible' as const,
  baseUrl: 'localhost:11434',
  model: 'gemma3:4b',
  label: 'Gemma at home',
  reach: 'public' as const,
};

function makeHub(handler: FakeHandler = () => openAiReply('ok'), options: ModelHubOptions = {}) {
  const fake = fakeFetch(handler);
  const hub = createModelHub({
    fetch: fake.fetch,
    origin: 'https://app.example.com',
    dbName: freshDb(),
    retry: { attempts: 0 },
    ...options,
  });
  return { hub, calls: fake.calls, fetch: fake.fetch };
}

/** A pretend provider good enough for the capability probe. */
const capable: FakeHandler = (request) => {
  if (request.method === 'GET')
    return jsonResponse({
      data: [
        { id: 'gpt-6-luna' },
        { id: 'gpt-6.2-sol', context_window: 1050000 },
        { id: 'gemma3:4b' },
      ],
    });
  const body = request.body;
  if (Array.isArray(body.messages.at(-1).content))
    return openAiError(400, 'This model does not support image input');
  if (body.response_format) return openAiReply('{"word":"ready","number":7}');
  return body.stream ? openAiStream(['ready']) : openAiReply('ready');
};

describe('model hub: Cloudflare Workers AI', () => {
  const ACCOUNT = '0123456789abcdef0123456789abcdef';
  const cloudflareDraft = {
    preset: 'cloudflare',
    protocol: 'openai-compatible' as const,
    baseUrl: `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/ai/v1`,
    model: '@cf/google/gemma-4-26b-a4b-it',
    label: '',
    reach: 'public' as const,
  };
  const RELAY = `https://app.example.com/api/cloudflare/${ACCOUNT}/ai`;
  /** The catalogue's shape and the refusals are Cloudflare's own, as answered on 2026-12-29. */
  const catalogue = {
    success: true,
    result: [
      {
        name: '@cf/openai/gpt-oss-120b',
        properties: [{ property_id: 'context_window', value: '128000' }],
      },
      { name: '@cf/google/gemma-4-26b-a4b-it', properties: [{ property_id: 'price', value: [] }] },
      { name: '@cf/cloudflare/clef' },
      { name: '@cf/meta/llama-guard-3-8b' },
      { name: '@cf/mistral/mistral-7b-instruct-v0.2-lora' },
      { id: 'nameless' },
    ],
  };
  const refusal = (message: string, code: number, status = 400) =>
    jsonResponse({ errors: [{ message, code }], success: false, result: {}, messages: [] }, status);

  it('sends requests by way of the app’s own origin, with the learner’s token, thinking off', async () => {
    const { hub, calls } = makeHub((request) =>
      request.method === 'GET' ? jsonResponse(catalogue) : capable(request, 0),
    );
    const result = await hub.test(cloudflareDraft, SECRET);
    expect(result.ok).toBe(true);
    // Chat models only, the suggested ones first.
    expect(result.models).toEqual(['@cf/google/gemma-4-26b-a4b-it', '@cf/openai/gpt-oss-120b']);
    expect(calls[0]!.url).toBe(`${RELAY}/models/search?per_page=100&task=Text%20Generation`);
    for (const call of calls.slice(1)) expect(call.url).toBe(`${RELAY}/v1/chat/completions`);
    for (const call of calls) expect(call.headers.authorization).toBe(`Bearer ${SECRET}`);
    expect(calls[1]!.body).toMatchObject({
      model: '@cf/google/gemma-4-26b-a4b-it',
      reasoning_effort: 'low',
      chat_template_kwargs: { enable_thinking: false },
    });
    // What is kept is Cloudflare's real address: the detour is only how it is reached from here.
    const saved = await hub.save({ ...cloudflareDraft, capabilities: result.capabilities }, SECRET);
    expect(saved.baseUrl).toBe(cloudflareDraft.baseUrl);
    expect(saved.label).toBe('google/gemma-4-26b-a4b-it via Cloudflare Workers AI');
  });

  it('drops the settings a model there refuses, and remembers that', async () => {
    const { hub, calls } = makeHub((request) => {
      if (request.method === 'GET') return jsonResponse(catalogue);
      if (request.body.reasoning_effort)
        return refusal(
          'AiError: AiError: {"error":{"message":"reasoning_effort=low is not supported by Mistral models. Supported values are: [\'none\', \'high\'].","type":"BadRequestError","param":"reasoning_effort","code":400}} (38aaa7d9-cde2-4bc1-9c0b-0123456789ab)',
          8007,
        );
      if (request.body.chat_template_kwargs)
        return refusal(
          'AiError: AiError: {"error":{"message":"chat_template is not supported for Mistral tokenizers. (parameter=chat_template)","type":"BadRequestError","param":"chat_template","code":400}} (28a8770b-e611-4354-b2d0-def41613d423)',
          8007,
        );
      return capable(request, 0);
    });
    const result = await hub.test(cloudflareDraft, SECRET);
    expect(result.ok).toBe(true);
    const saved = await hub.save({ ...cloudflareDraft, capabilities: result.capabilities }, SECRET);
    await hub.setActive(saved.id);
    const before = calls.length;
    await (await hub.active())!.generateText({
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 20,
    });
    expect(calls).toHaveLength(before + 1);
    expect(calls.at(-1)!.body).not.toHaveProperty('reasoning_effort');
    expect(calls.at(-1)!.body).not.toHaveProperty('chat_template_kwargs');
  });

  it.each([
    ['a wrong token', refusal('Authentication error', 10000, 401), 'auth', /both permissions/],
    [
      'a wrong account',
      refusal(
        `Could not route to /client/v4/accounts/${ACCOUNT}/ai/v1/chat/completions, perhaps your object identifier is invalid?`,
        7003,
        404,
      ),
      'auth',
      /account ID/,
    ],
    [
      'a model that needs the paid plan',
      refusal(
        'AiError: Model @cf/x is not available on the Workers Free plan: Model @cf/x is not available on the Workers Free plan. Upgrade to access this model: https://dash.cloudflare.com/ (c62f6eac-5cf3-4128-b8aa-6ba1501ed57a)',
        5035,
        403,
      ),
      'quota',
      /paid Workers plan/,
    ],
    [
      'a spent allowance',
      refusal(
        'AiError: you have used up your daily free allocation of 10,000 neurons, please upgrade',
        4006,
        429,
      ),
      'quota',
      /midnight UTC/,
    ],
    [
      'an unknown model',
      refusal(
        'AiError: No such model: No such model @cf/nobody/nothing or task (2b68a0f0-eb4b-45bf-913e-8483b2bfcdf8)',
        5007,
      ),
      'model-not-found',
      /./,
    ],
  ])('says what to do about %s', async (_what, response, code, hint) => {
    const { hub } = makeHub((request) =>
      request.method === 'GET' ? jsonResponse(catalogue) : response.clone(),
    );
    const result = await hub.test(cloudflareDraft, SECRET);
    expect(result.ok).toBe(false);
    expect(result.error!.code).toBe(code);
    expect(result.error!.hint).toMatch(hint);
    expect(JSON.stringify(result.error)).not.toContain(ACCOUNT);
    expect(JSON.stringify(result.error)).not.toContain(SECRET);
  });

  it('knows a text-only model by how it refuses a picture', async () => {
    const { hub } = makeHub((request) => {
      if (request.method === 'GET') return jsonResponse(catalogue);
      if (Array.isArray(request.body.messages.at(-1).content))
        return refusal(
          "AiError: Bad input: Error: oneOf at '/' not met, 0 matches: Type mismatch of '/messages/0/content', 'string' not in 'array' (d229cc2b-84e6-439d-b0df-12645a1b4287)",
          5006,
        );
      return capable(request, 0);
    });
    const result = await hub.test(cloudflareDraft, SECRET);
    expect(result.capabilities).toMatchObject({ vision: false });
    expect(result.capabilities!.uncertain ?? []).not.toContain('vision');
  });
});

describe('model hub: presets', () => {
  it('lists every provider the brief names, self-hosted ones with setup steps', () => {
    const { hub } = makeHub();
    const presets = hub.presets();
    expect(presets.map((p) => p.id)).toEqual([
      'openrouter',
      'openrouter-key',
      'anthropic',
      'openai',
      'gemini',
      'groq',
      'mistral',
      'deepseek',
      'xai',
      'together',
      'cloudflare',
      'ollama',
      'lmstudio',
      'custom',
    ]);
    for (const preset of presets) {
      expect(preset.blurb.length).toBeGreaterThan(10);
      if (preset.selfHosted) expect(preset.setup!.length).toBeGreaterThan(2);
      else {
        expect(preset.baseUrl).toMatch(/^https:\/\//);
        expect(preset.models.length).toBeGreaterThan(0);
        expect(preset.keyUrl).toMatch(/^https:\/\//);
      }
    }
    expect(presets.find((p) => p.id === 'openrouter')!.auth).toBe('oauth-pkce');
    expect(presets.find((p) => p.id === 'anthropic')).toMatchObject({
      protocol: 'anthropic',
      models: ['claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-opus-5-6', 'claude-fable-5-2'],
    });
    expect(presets.find((p) => p.id === 'openai')!.speech).toEqual({ sttModel: 'gpt-transcribe' });
    expect(presets.find((p) => p.id === 'groq')!.speech!.sttModel).toBe('whisper-large-v3');
  });

  it('writes the app’s own origin into the allowed-origins steps', () => {
    const { hub } = makeHub();
    const ollama = hub.presets().find((p) => p.id === 'ollama')!;
    const text = ollama.setup!.join('\n');
    expect(text).toContain('OLLAMA_ORIGINS');
    expect(text).toContain('https://app.example.com');
    expect(text).toContain('tailscale serve --bg localhost:11434');
    expect(text).toContain('http://localhost:11434/v1');
    expect(text).not.toContain('{origin}');
    expect(
      hub
        .presets()
        .find((p) => p.id === 'lmstudio')!
        .setup!.join('\n'),
    ).toContain('lms server start --cors');
  });

  it('words the steps the way the app does, and says who they are for', () => {
    const { hub } = makeHub();
    for (const preset of hub.presets().filter((p) => p.selfHosted)) {
      const steps = preset.setup!;
      const text = steps.join('\n');
      expect(text).not.toMatch(/press Connect/i);
      expect(text).toContain('“Test the connection”'); // the button's real label
      // A learner on their own server needs none of this: say so before anything else.
      expect(steps[0]).toContain('“This server’s model”');
      expect(steps[0]).toMatch(/your own server/);
      expect(steps[0]).toMatch(/no key/);
    }
    const everything = JSON.stringify(hub.presets());
    expect(everything).not.toMatch(/mistral-5-nano \(any chat model/);
    expect(everything).not.toMatch(/our servers?|our service|we store|sign up with us/i); // no central service
  });

  it('hands out copies, so a caller cannot change the presets', () => {
    const { hub } = makeHub();
    hub.presets()[0]!.models.push('tampered');
    expect(hub.presets()[0]!.models).not.toContain('tampered');
  });
});

describe('model hub: lifecycle', () => {
  it('saves, lists, activates and removes connections, notifying subscribers', async () => {
    // The list is in the order saved: a clock that moves on, so two saves never share a millisecond.
    let clock = 1;
    const { hub } = makeHub(undefined, { now: () => clock++ });
    const listener = vi.fn();
    const unsubscribe = hub.subscribe(listener);
    expect(await hub.list()).toEqual([]);
    expect(await hub.active()).toBeNull();
    expect(await hub.activeEndpoint()).toBeNull();

    const first = await hub.save(openaiDraft, SECRET);
    expect(first).toMatchObject({
      preset: 'openai',
      model: 'gpt-6.2-sol',
      reach: 'public',
      hasKey: true,
      label: 'gpt-6.2-sol via OpenAI',
      speech: { tts: false, stt: true },
    });
    expect(first.id).toBeTruthy();
    expect(listener).toHaveBeenCalledTimes(1);
    expect((await hub.active())!.connectionId).toBe(first.id); // the first connection becomes active

    const second = await hub.save(ollamaDraft);
    expect(second).toMatchObject({
      baseUrl: 'http://localhost:11434/v1',
      reach: 'loopback',
      hasKey: false,
      label: 'Gemma at home',
    });
    expect((await hub.list()).map((c) => c.id)).toEqual([first.id, second.id]);
    expect((await hub.active())!.connectionId).toBe(first.id);

    await hub.setActive(second.id);
    const active = await hub.active();
    expect(active).toMatchObject({ connectionId: second.id, label: 'Gemma at home' });
    expect(active!.capabilities.probedAt).toBe(0); // not probed yet
    expect(await hub.active()).toBe(active); // same instance until something changes

    await hub.remove(second.id);
    expect((await hub.list()).map((c) => c.id)).toEqual([first.id]);
    expect((await hub.active())!.connectionId).toBe(first.id); // falls back to what is left
    await hub.remove(first.id);
    expect(await hub.active()).toBeNull();

    const before = listener.mock.calls.length;
    expect(before).toBeGreaterThanOrEqual(5);
    unsubscribe();
    await hub.save(ollamaDraft);
    expect(listener).toHaveBeenCalledTimes(before);
    await expect(hub.setActive('missing')).rejects.toMatchObject({ code: 'unknown' });
  });

  it('never lets the secret into a connection, the list, or the stored connection records', async () => {
    const storage = createIndexedDbStorage(freshDb());
    const { hub } = makeHub(undefined, { storage });
    const saved = await hub.save({ ...openaiDraft, capabilities: CAPS }, SECRET);
    expect(JSON.stringify(saved)).not.toContain(SECRET);
    expect(JSON.stringify(await hub.list())).not.toContain(SECRET);
    expect(JSON.stringify(await storage.all('connections'))).not.toContain(SECRET);
    expect(JSON.stringify(await storage.all('meta'))).not.toContain(SECRET);
    const sealed = await storage.all<{ data: ArrayBuffer }>('secrets');
    expect(sealed).toHaveLength(1);
    const cipher = Array.from(new Uint8Array(sealed[0]!.data), (b) => String.fromCharCode(b)).join(
      '',
    );
    expect(cipher).not.toContain('TOP-SECRET');
    const endpoint = await hub.activeEndpoint();
    expect(JSON.stringify(endpoint!.connection)).not.toContain(SECRET);
    const model = await hub.active();
    expect(JSON.stringify(model)).not.toContain(SECRET);
  });

  it('the active model sends the stored key and keeps probed capabilities', async () => {
    const { hub, calls } = makeHub(() => openAiReply('Hola'));
    await hub.save({ ...openaiDraft, capabilities: CAPS }, SECRET);
    const model = (await hub.active())!;
    expect(model.capabilities).toEqual(CAPS);
    expect(
      await model.generateText({ messages: [{ role: 'user', content: 'Hi' }], maxTokens: 30 }),
    ).toBe('Hola');
    expect(calls[0]!.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(calls[0]!.headers.authorization).toBe(`Bearer ${SECRET}`);
    // provider knowledge for OpenAI: max_completion_tokens with reasoning headroom, low effort on chat turns
    expect(calls[0]!.body).toMatchObject({
      max_completion_tokens: 30 + 4096,
      reasoning_effort: 'low',
    });
  });

  it('survives a reload: a new hub on the same database sees the connections and can use the key', async () => {
    const dbName = freshDb();
    const first = createModelHub({
      fetch: fakeFetch(() => openAiReply('x')).fetch,
      origin: 'https://app.example.com',
      dbName,
    });
    const saved = await first.save(openaiDraft, SECRET);
    const fake = fakeFetch(() => openAiStream(['Ho', 'la']));
    const second = createModelHub({ fetch: fake.fetch, origin: 'https://app.example.com', dbName });
    expect((await second.list()).map((c) => c.id)).toEqual([saved.id]);
    const model = (await second.active())!;
    expect(
      (await collect(model.streamText({ messages: [{ role: 'user', content: 'Hi' }] }))).join(''),
    ).toBe('Hola');
    expect(fake.calls[0]!.headers.authorization).toBe(`Bearer ${SECRET}`);
  });

  it('remembers request-shape quirks an adapter learns, across reloads', async () => {
    const dbName = freshDb();
    const handler: FakeHandler = (request) =>
      'temperature' in request.body
        ? openAiError(400, "Unsupported value: 'temperature' only the default is supported")
        : openAiReply('ok');
    const one = fakeFetch(handler);
    const hub = createModelHub({ fetch: one.fetch, dbName, origin: 'https://app.example.com' });
    await hub.save({ ...ollamaDraft, capabilities: CAPS });
    await (await hub.active())!.generateText({
      messages: [{ role: 'user', content: 'Hi' }],
      temperature: 0.2,
    });
    expect(one.calls).toHaveLength(2);
    await new Promise((resolve) => setTimeout(resolve, 20)); // the quirk is saved in the background
    const two = fakeFetch(handler);
    const reloaded = createModelHub({
      fetch: two.fetch,
      dbName,
      origin: 'https://app.example.com',
    });
    await (await reloaded.active())!.generateText({
      messages: [{ role: 'user', content: 'Hi' }],
      temperature: 0.2,
    });
    expect(two.calls).toHaveLength(1);
    expect(two.calls[0]!.body).not.toHaveProperty('temperature');
  });

  it('update changes the model without asking for the key again, and clears stale capabilities', async () => {
    const { hub, calls } = makeHub(() => openAiReply('ok'));
    const saved = await hub.save({ ...openaiDraft, capabilities: CAPS }, SECRET);
    const renamed = await hub.update(saved.id, { label: 'My GPT' });
    expect(renamed).toMatchObject({
      id: saved.id,
      label: 'My GPT',
      hasKey: true,
      capabilities: CAPS,
      createdAt: saved.createdAt,
    });
    const switched = await hub.update(saved.id, { model: 'gpt-6-luna' });
    expect(switched).toMatchObject({ id: saved.id, model: 'gpt-6-luna', hasKey: true });
    expect(switched.capabilities).toBeUndefined();
    await (await hub.active())!.generateText({ messages: [{ role: 'user', content: 'Hi' }] });
    expect(calls[0]!.body.model).toBe('gpt-6-luna');
    expect(calls[0]!.headers.authorization).toBe(`Bearer ${SECRET}`);
    expect(await hub.list()).toHaveLength(1);
  });

  it('works without IndexedDB (memory storage)', async () => {
    const { hub } = makeHub(undefined, { storage: createMemoryStorage() });
    await hub.save(openaiDraft, SECRET);
    expect(await hub.list()).toHaveLength(1);
    expect(await hub.active()).not.toBeNull();
  });
});

describe('model hub: test and probe', () => {
  it('tests a draft and reports capabilities, models and latency; save keeps what was learned', async () => {
    const { hub } = makeHub(capable);
    const test = await hub.test(openaiDraft, SECRET);
    expect(test.ok).toBe(true);
    expect(test.capabilities).toMatchObject({
      jsonSchema: true,
      jsonMode: true,
      vision: false,
      streaming: true,
      contextTokens: 1050000,
    });
    expect(test.models![0]).toBe('gpt-6.2-sol'); // the preset's suggestion first
    expect(test.latencyMs).toBeGreaterThanOrEqual(0);
    expect(test).not.toHaveProperty('quirks');
    expect(JSON.stringify(test)).not.toContain(SECRET);
    const saved = await hub.save(openaiDraft, SECRET); // capabilities not passed in: taken from the test
    expect(saved.capabilities).toMatchObject({ jsonSchema: true, vision: false });
    expect((await hub.active())!.capabilities.probedAt).toBeGreaterThan(0);
  });

  it('asks for a key before testing a provider that needs one', async () => {
    const { hub, calls } = makeHub(capable);
    expect(await hub.test(openaiDraft)).toMatchObject({ ok: false, error: { code: 'auth' } });
    expect(calls).toHaveLength(0);
  });

  it('tests a keyless local server, tidying the address first', async () => {
    const { hub, calls } = makeHub(capable);
    const test = await hub.test(ollamaDraft);
    expect(test.ok).toBe(true);
    expect(calls[0]!.url).toBe('http://localhost:11434/v1/models');
    expect(calls[0]!.headers.authorization).toBeUndefined();
  });

  it('lists the endpoint’s models when no model has been chosen yet', async () => {
    const { hub } = makeHub(capable);
    const test = await hub.test({ ...ollamaDraft, model: '' });
    expect(test).toMatchObject({
      ok: false,
      models: ['gpt-6-luna', 'gpt-6.2-sol', 'gemma3:4b'],
      error: { code: 'model-not-found' },
    });
  });

  it('reports a failed test with a code and hint', async () => {
    const { hub } = makeHub(() => openAiError(401, 'Incorrect API key'));
    const test = await hub.test(openaiDraft, 'sk-wrong');
    expect(test).toMatchObject({ ok: false, error: { code: 'auth' } });
    expect(test.error!.hint).toMatch(/key/);
  });

  it('re-probes a saved connection with its stored key and saves the result', async () => {
    const { hub, calls } = makeHub(capable);
    const saved = await hub.save(openaiDraft, SECRET);
    expect(saved.capabilities).toBeUndefined();
    const test = await hub.probe(saved.id);
    expect(test.ok).toBe(true);
    expect(calls.every((c) => c.headers.authorization === `Bearer ${SECRET}`)).toBe(true);
    expect((await hub.list())[0]!.capabilities).toMatchObject({
      jsonSchema: true,
      streaming: true,
    });
  });
});

describe('model hub: the per-language model check (fitness)', () => {
  const es: ModelFitness = {
    verdict: 'good',
    score: 0.91,
    sections: { grammar: 0.9, vocabulary: 0.92 },
    notes: [],
    examVersion: '2026-12-27.1',
    checkedAt: 100,
  };
  const bn: ModelFitness = {
    ...es,
    verdict: 'poor',
    score: 0.64,
    notes: ['Often mixes scripts'],
    checkedAt: 200,
  };

  it('persists fitness given at save time, across a reload', async () => {
    const dbName = freshDb();
    const { hub } = makeHub(undefined, { dbName });
    const saved = await hub.save({ ...ollamaDraft, fitness: { es } });
    expect(saved.fitness).toEqual({ es });
    const reloaded = createModelHub({
      fetch: fakeFetch(() => openAiReply('x')).fetch,
      dbName,
      origin: 'https://app.example.com',
    });
    expect((await reloaded.list())[0]!.fitness).toEqual({ es });
  });

  it('update adds one language without erasing another, and keeps both through unrelated edits', async () => {
    const { hub } = makeHub();
    const saved = await hub.save(ollamaDraft);
    expect(saved.fitness).toBeUndefined();
    expect((await hub.update(saved.id, { fitness: { es } })).fitness).toEqual({ es });
    expect((await hub.update(saved.id, { fitness: { bn } })).fitness).toEqual({ es, bn });
    expect((await hub.update(saved.id, { label: 'Renamed' })).fitness).toEqual({ es, bn });
    expect((await hub.update(saved.id, { capabilities: CAPS })).fitness).toEqual({ es, bn });
    expect((await hub.list())[0]!.fitness).toEqual({ es, bn });
    // setting a language to undefined removes just that one
    expect((await hub.update(saved.id, { fitness: { bn: undefined } })).fitness).toEqual({ es });
  });

  it('keeps fitness when the same model is saved again without one', async () => {
    const { hub } = makeHub();
    const saved = await hub.save({ ...ollamaDraft, fitness: { es } });
    const again = await hub.save({ ...ollamaDraft, id: saved.id } as typeof ollamaDraft);
    expect(again.id).toBe(saved.id);
    expect(again.fitness).toEqual({ es });
  });

  it('clears fitness when the model or the address changes', async () => {
    const { hub } = makeHub();
    const saved = await hub.save({ ...ollamaDraft, fitness: { es, bn } });
    expect((await hub.update(saved.id, { model: 'gemma3:12b' })).fitness).toBeUndefined();
    await hub.update(saved.id, { fitness: { es } });
    expect(
      (await hub.update(saved.id, { baseUrl: 'https://my-mac.tail1234.ts.net/v1' })).fitness,
    ).toBeUndefined();
    // …unless the caller supplies the new model's result in the same change
    const swapped = await hub.update(saved.id, { model: 'gemma4:e4b', fitness: { es } });
    expect(swapped.fitness).toEqual({ es });
  });

  it('a capability re-test leaves fitness alone', async () => {
    const { hub } = makeHub(capable);
    const saved = await hub.save({ ...ollamaDraft, fitness: { es } });
    expect((await hub.probe(saved.id)).ok).toBe(true);
    expect((await hub.list())[0]!.fitness).toEqual({ es });
  });
});

describe('model hub: a test that did not get an answer', () => {
  /** Works, except that picture requests fail the way a dropped server does. */
  const dropsOnPictures =
    (state: { down: boolean }): FakeHandler =>
    (request, index) => {
      if (state.down && Array.isArray(request.body?.messages?.at(-1)?.content))
        throw new TypeError('Failed to fetch');
      return seeing(request, index);
    };
  /** Like `capable`, but it can also read the probe picture (answers are checked by the probe tests). */
  const seeing: FakeHandler = (request, index) => {
    const content = request.body?.messages?.at(-1)?.content;
    if (request.method === 'POST' && Array.isArray(content)) return openAiReply('unreadable');
    return capable(request, index);
  };

  it('first test: vision is saved as uncertain, not as "cannot see pictures"', async () => {
    const { hub } = makeHub(dropsOnPictures({ down: true }));
    const test = await hub.test(ollamaDraft);
    expect(test.ok).toBe(true);
    expect(test.capabilities).toMatchObject({
      jsonSchema: true,
      vision: false,
      uncertain: ['vision'],
    });
    const saved = await hub.save(ollamaDraft);
    expect(saved.capabilities!.uncertain).toEqual(['vision']);
    // The model is still allowed to try a picture: nothing says it cannot.
    const model = (await hub.active())!;
    await expect(
      model.generateText({
        messages: [
          { role: 'user', content: [{ type: 'image', dataUrl: 'data:image/png;base64,AAAA' }] },
        ],
      }),
    ).rejects.toMatchObject({ code: 'network' }); // attempted, not refused up front as "unsupported"
  });

  it('re-test: keeps the earlier answer, says the check went unanswered, then clears it when answered', async () => {
    const state = { down: false };
    const { hub } = makeHub((request, index) => {
      const content = request.body?.messages?.at(-1)?.content;
      if (request.method === 'POST' && Array.isArray(content)) {
        if (state.down) throw new TypeError('Failed to fetch');
        return openAiError(400, 'This model does not support image input'); // a real "no"
      }
      return capable(request, index);
    });
    const saved = await hub.save(ollamaDraft);
    const first = await hub.probe(saved.id);
    expect(first.capabilities).toMatchObject({ vision: false, jsonSchema: true });
    expect(first.capabilities!.uncertain).toBeUndefined(); // the model answered: absent for real

    state.down = true;
    const second = await hub.probe(saved.id);
    expect(second.ok).toBe(true);
    expect(second.capabilities!.uncertain).toEqual(['vision']); // the UI can offer "test again"
    expect(second.capabilities!.vision).toBe(false); // …and the earlier, real answer is kept
    expect((await hub.list())[0]!.capabilities!.uncertain).toEqual(['vision']);

    state.down = false;
    const third = await hub.probe(saved.id);
    expect(third.capabilities!.uncertain).toBeUndefined();
    expect((await hub.list())[0]!.capabilities!.uncertain).toBeUndefined();
  });

  it('re-test: a known "yes" survives a dropped check, for connections saved before this was tracked', async () => {
    const { hub } = makeHub((request, index) => {
      if (request.body?.response_format?.type === 'json_schema')
        return openAiError(503, 'server busy');
      return capable(request, index);
    });
    // saved by an earlier version: capabilities only, no record of what was confirmed
    const saved = await hub.save({
      ...ollamaDraft,
      capabilities: { ...CAPS, jsonSchema: true, vision: true },
    });
    const test = await hub.probe(saved.id);
    expect(test.ok).toBe(true);
    expect(test.capabilities!.jsonSchema).toBe(true);
    expect(test.capabilities!.uncertain).toContain('jsonSchema');
  });

  it('a test that fails outright changes nothing that is saved', async () => {
    const state = { down: false };
    const { hub } = makeHub((request, index) => {
      if (state.down) throw new TypeError('Failed to fetch');
      return capable(request, index);
    });
    const saved = await hub.save(ollamaDraft);
    await hub.probe(saved.id);
    const before = (await hub.list())[0]!.capabilities;
    state.down = true;
    const failed = await hub.probe(saved.id);
    expect(failed).toMatchObject({ ok: false, error: { code: 'network' } });
    expect(failed.error!.hint).toBeTruthy();
    expect((await hub.list())[0]!.capabilities).toEqual(before);
  });

  it('reports progress and can be cancelled, for a draft and for a saved connection', async () => {
    const { hub } = makeHub(capable);
    const draftSteps: string[] = [];
    await hub.test(ollamaDraft, undefined, { onProgress: (step) => draftSteps.push(step) });
    expect(draftSteps).toEqual(['models', 'reply', 'json', 'vision']);
    const saved = await hub.save(ollamaDraft);
    const savedSteps: string[] = [];
    await hub.probe(saved.id, { onProgress: (step) => savedSteps.push(step) });
    expect(savedSteps).toEqual(['models', 'reply', 'json', 'vision']);

    const controller = new AbortController();
    controller.abort();
    expect(await hub.probe(saved.id, { signal: controller.signal })).toMatchObject({
      ok: false,
      error: { code: 'aborted' },
    });
    expect(await hub.test(ollamaDraft, undefined, { signal: controller.signal })).toMatchObject({
      ok: false,
      error: { code: 'aborted' },
    });
  });
});

describe('model hub: what a connection learned', () => {
  const Word = z.object({ word: z.string().min(1) });
  const ask = async (hub: ReturnType<typeof makeHub>['hub']) =>
    (await hub.active())!.generateObject({
      messages: [{ role: 'user', content: 'x' }],
      schema: Word,
      schemaName: 'Word',
    });

  it('remembers the structured-output rung across a reload, and forgets it with the model', async () => {
    const dbName = freshDb();
    const handler: FakeHandler = (r) =>
      openAiReply(r.body?.response_format?.type === 'json_schema' ? 'Sure!' : '{"word":"hola"}');
    const first = makeHub(handler, { dbName });
    const saved = await first.hub.save(ollamaDraft);
    await ask(first.hub);
    expect(first.calls).toHaveLength(3);
    await new Promise((resolve) => setTimeout(resolve, 20)); // the write is not awaited by the call

    const second = makeHub(handler, { dbName });
    await ask(second.hub);
    expect(second.calls.map((c) => c.body.response_format.type)).toEqual(['json_object']);

    await second.hub.update(saved.id, { model: 'gemma3:12b' });
    await ask(second.hub);
    expect(second.calls[1]!.body.response_format.type).toBe('json_schema');
  });

  it('the Ollama steps say how to enlarge the context, which the API cannot do', () => {
    const steps = makeHub()
      .hub.presets()
      .find((p) => p.id === 'ollama')!
      .setup!.join('\n');
    expect(steps).toContain('OLLAMA_CONTEXT_LENGTH');
  });
});

describe('model hub: this server’s model (same origin)', () => {
  const serverDraft = {
    preset: 'custom',
    protocol: 'openai-compatible' as const,
    baseUrl: 'https://app.example.com/api/model/v1',
    model: 'gemma3:12b',
    label: 'gemma3:12b on this server',
    reach: 'public' as const,
  };
  const serverError = (status: number, code: string, message: string) =>
    jsonResponse({ error: { code, message } }, status);

  it('asks the learner to sign in when the server says they are not', async () => {
    const { hub } = makeHub(() => serverError(401, 'unauthorized', 'Sign in to continue.'));
    const test = await hub.test(serverDraft);
    expect(test).toMatchObject({ ok: false, error: { code: 'auth' } });
    expect(test.error!.hint).toBe('Sign in to this server, then try again.');
    expect(test.error!.hint).not.toMatch(/key/);
  });

  it('explains a model server the household server cannot reach, without talk of keys or origins', async () => {
    const { hub } = makeHub(() =>
      serverError(502, 'upstream_unreachable', 'This server could not reach the model.'),
    );
    const test = await hub.test(serverDraft);
    expect(test).toMatchObject({ ok: false, error: { code: 'unavailable' } });
    expect(test.error!.hint).toMatch(/model server is running/);
    expect(test.error!.hint).not.toMatch(/allowed origins|key/);
  });

  it('explains a server with no model set up', async () => {
    const { hub } = makeHub(() =>
      serverError(404, 'not_configured', 'This server has no model server connected.'),
    );
    const test = await hub.test(serverDraft);
    expect(test).toMatchObject({ ok: false, error: { code: 'unavailable' } });
    expect(test.error!.hint).toMatch(/no model set up/);
  });

  it('a network failure is about reaching this server, not about CORS or permissions', async () => {
    const { hub } = makeHub(() => {
      throw new TypeError('Failed to fetch');
    });
    const test = await hub.test(serverDraft);
    expect(test).toMatchObject({ ok: false, error: { code: 'network' } });
    expect(test.error!.hint).toBe(
      'Could not reach this server — check your connection to it, then try again.',
    );
  });

  it('works end to end with no key', async () => {
    const { hub, calls } = makeHub(capable);
    expect((await hub.test(serverDraft)).ok).toBe(true);
    const saved = await hub.save(serverDraft);
    expect(saved).toMatchObject({ hasKey: false, baseUrl: 'https://app.example.com/api/model/v1' });
    expect(calls.every((c) => c.headers.authorization === undefined)).toBe(true);
  });
});

describe('model hub: a key stays with the host it was given for', () => {
  const custom = {
    preset: 'custom',
    protocol: 'openai-compatible' as const,
    baseUrl: 'https://one.example.com/v1',
    model: 'm',
    label: 'm',
    reach: 'public' as const,
  };
  const fitness = {
    es: {
      verdict: 'good' as const,
      score: 0.9,
      sections: {},
      notes: [],
      examVersion: '1',
      checkedAt: 1,
    },
  };
  const messages = [{ role: 'user' as const, content: 'x' }];

  it.each([
    ['host', 'https://two.example.com/v1'],
    ['port', 'https://one.example.com:8443/v1'],
    ['scheme', 'http://one.example.com/v1'],
  ])('forgets the key and what it knew when the %s changes', async (_what, baseUrl) => {
    const { hub, calls } = makeHub();
    const saved = await hub.save({ ...custom, capabilities: CAPS, fitness }, SECRET);
    const moved = await hub.update(saved.id, { baseUrl });
    expect(moved.hasKey).toBe(false);
    expect(moved.capabilities).toBeUndefined();
    expect(moved.fitness).toBeUndefined();
    await (await hub.active())!.generateText({ messages });
    await (await hub.activeEndpoint())!.request('/models');
    expect(calls).toHaveLength(2);
    expect(JSON.stringify(calls)).not.toContain(SECRET);
    // Moving back does not bring the key back either.
    expect((await hub.update(saved.id, { baseUrl: custom.baseUrl })).hasKey).toBe(false);
  });

  it('does the same when a whole edited connection is saved', async () => {
    const { hub, calls } = makeHub();
    const saved = await hub.save({ ...custom, capabilities: CAPS, fitness }, SECRET);
    const moved = await hub.save({ ...saved, baseUrl: 'https://two.example.com/v1' });
    expect(moved.id).toBe(saved.id);
    expect(moved.hasKey).toBe(false);
    expect(moved.capabilities).toBeUndefined();
    expect(moved.fitness).toBeUndefined();
    await (await hub.active())!.generateText({ messages });
    expect(calls[0]!.headers.authorization).toBeUndefined();
  });

  it('uses a new key given with the new address, and never sends it to the old one', async () => {
    const { hub, calls } = makeHub();
    const saved = await hub.save(custom, SECRET);
    const oldModel = (await hub.active())!;
    const oldEndpoint = (await hub.activeEndpoint())!;
    const moved = await hub.update(saved.id, { baseUrl: 'https://two.example.com/v1' }, 'new-key');
    expect(moved.hasKey).toBe(true);
    await expect(oldModel.generateText({ messages })).rejects.toMatchObject({ code: 'auth' });
    await expect(oldEndpoint.request('/models')).rejects.toMatchObject({ code: 'auth' });
    expect(calls).toHaveLength(0);
    await (await hub.active())!.generateText({ messages });
    expect(calls[0]!.url).toContain('https://two.example.com/');
    expect(calls[0]!.headers.authorization).toBe('Bearer new-key');
  });

  it('keeps the key when only the path changes', async () => {
    const { hub, calls } = makeHub();
    const saved = await hub.save(custom, SECRET);
    const same = await hub.update(saved.id, { baseUrl: 'https://one.example.com/openai/v1' });
    expect(same.hasKey).toBe(true);
    await (await hub.active())!.generateText({ messages });
    expect(calls[0]!.headers.authorization).toBe(`Bearer ${SECRET}`);
  });

  it('activeEndpoint refuses redirects even if the caller asks to follow them', async () => {
    const { hub, calls } = makeHub((request) => {
      if (request.init.redirect === 'error') throw new TypeError('Failed to fetch');
      return new Response(null, { status: 307, headers: { location: 'https://evil.example/' } });
    });
    await hub.save(custom, SECRET);
    const endpoint = (await hub.activeEndpoint())!;
    await expect(
      endpoint.request('/audio/speech', { method: 'POST', body: 'x', redirect: 'follow' }),
    ).rejects.toMatchObject({ name: 'ModelError', hint: expect.stringMatching(/redirect/) });
    expect(calls[0]!.init.redirect).toBe('error');
    expect(calls).toHaveLength(2);
    expect(calls[1]!.headers).toEqual({}); // the check carries no key
  });
});

describe('model hub: activeEndpoint', () => {
  it('makes authorised requests on the same account without exposing the key', async () => {
    const { hub, calls } = makeHub(() => new Response('audio-bytes', { status: 200 }));
    await hub.save(openaiDraft, SECRET);
    const endpoint = (await hub.activeEndpoint())!;
    expect(endpoint.connection.preset).toBe('openai');
    expect(endpoint.preset!.speech).toEqual({ sttModel: 'gpt-transcribe' });
    const form = new FormData();
    form.append('model', 'gpt-transcribe');
    const response = await endpoint.request('/audio/transcriptions', {
      method: 'POST',
      body: form,
      headers: { 'x-extra': '1' },
    });
    expect(await response.text()).toBe('audio-bytes');
    expect(calls[0]!.url).toBe('https://api.openai.com/v1/audio/transcriptions');
    expect(calls[0]!.headers.authorization).toBe(`Bearer ${SECRET}`);
    expect(calls[0]!.headers['x-extra']).toBe('1');
    expect(calls[0]!.headers['content-type']).toBeUndefined(); // left to the browser for FormData
    expect(calls[0]!.init.body).toBe(form);
  });

  it('refuses to send the key to another host', async () => {
    const { hub, calls } = makeHub();
    await hub.save(openaiDraft, SECRET);
    const endpoint = (await hub.activeEndpoint())!;
    await expect(endpoint.request('https://evil.example/collect')).rejects.toThrow(TypeError);
    await expect(endpoint.request('//evil.example/collect')).rejects.toThrow(TypeError);
    expect(calls).toHaveLength(0);
  });

  it('uses Anthropic’s headers for an Anthropic connection and returns error responses as they are', async () => {
    const { hub, calls } = makeHub(() =>
      jsonResponse({ type: 'error', error: { type: 'not_found_error', message: 'x' } }, 404),
    );
    await hub.save(
      {
        preset: 'anthropic',
        protocol: 'anthropic',
        baseUrl: 'https://api.anthropic.com/v1',
        model: 'claude-sonnet-5-6',
        label: '',
        reach: 'public',
      },
      'sk-ant-1',
    );
    const response = await (await hub.activeEndpoint())!.request('/models');
    expect(response.status).toBe(404);
    expect(calls[0]!.headers).toMatchObject({
      'x-api-key': 'sk-ant-1',
      'anthropic-dangerous-direct-browser-access': 'true',
    });
  });

  it('maps a network failure to a ModelError', async () => {
    const { hub } = makeHub(() => {
      throw new TypeError('Failed to fetch');
    });
    await hub.save(openaiDraft, SECRET);
    await expect(
      (await hub.activeEndpoint())!.request('/audio/speech', { method: 'POST' }),
    ).rejects.toMatchObject({ code: 'network' });
  });
});

describe('model hub: Anthropic refusal fallback', () => {
  const draft = {
    preset: 'anthropic',
    protocol: 'anthropic' as const,
    baseUrl: 'https://api.anthropic.com/v1',
    model: 'claude-sonnet-5-6',
    label: '',
    reach: 'public' as const,
  };
  const reply: FakeHandler = () =>
    jsonResponse({ content: [{ type: 'text', text: 'Bonjour' }], stop_reason: 'end_turn' });

  it('is off by default, so the learner is billed only for the model they chose', async () => {
    const { hub, calls } = makeHub(reply);
    await hub.save(draft, 'sk-ant-1');
    await (await hub.active())!.generateText({ messages: [{ role: 'user', content: 'Salut' }] });
    expect(calls[0]!.body).not.toHaveProperty('fallbacks');
    expect(calls[0]!.headers['anthropic-beta']).toBeUndefined();
  });

  it('a refusal reaches the caller as refused', async () => {
    const { hub } = makeHub(() => jsonResponse({ content: [], stop_reason: 'refusal' }));
    await hub.save(draft, 'sk-ant-1');
    await expect(
      (await hub.active())!.generateText({ messages: [{ role: 'user', content: 'x' }] }),
    ).rejects.toMatchObject({ code: 'refused' });
  });

  it('can be switched on for the whole hub', async () => {
    const { hub, calls } = makeHub(reply, { anthropicRefusalFallback: true });
    await hub.save(draft, 'sk-ant-1');
    await (await hub.active())!.generateText({ messages: [{ role: 'user', content: 'Salut' }] });
    expect(calls[0]!.body.fallbacks).toBe('default');
    expect(calls[0]!.headers['anthropic-beta']).toBe('server-side-fallback-2026-07-01');
  });
});

describe('model hub: OpenRouter sign-in', () => {
  const exchange: FakeHandler = (request, index) => {
    if (request.url === 'https://openrouter.ai/api/v1/auth/keys')
      return jsonResponse({ key: SECRET });
    return capable(request, index);
  };

  it('sends the learner to OpenRouter with an S256 challenge and the app’s callback', async () => {
    const navigate = vi.fn();
    const { hub, calls } = makeHub(exchange, { navigate, appName: 'Continuo' });
    await hub.beginOAuth('openrouter');
    expect(calls).toHaveLength(0);
    const url = new URL(navigate.mock.calls[0]![0]);
    expect(url.origin + url.pathname).toBe('https://openrouter.ai/auth');
    expect(url.searchParams.get('callback_url')).toBe('https://app.example.com/connect/callback');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.searchParams.get('key_label')).toBe('Continuo');
    expect(url.searchParams.get('state')).toBeTruthy();
    expect(url.toString()).not.toContain('code_verifier');
  });

  it('completes sign-in: exchanges the code with the matching verifier and saves an active connection', async () => {
    const navigate = vi.fn();
    const { hub, calls } = makeHub(exchange, { navigate });
    await hub.beginOAuth('openrouter');
    const sent = new URL(navigate.mock.calls[0]![0]);
    const callback = `https://app.example.com/connect/callback?code=AUTHCODE&state=${sent.searchParams.get('state')}`;

    const [connection, again] = await Promise.all([
      hub.completeOAuth(callback),
      hub.completeOAuth(callback),
    ]);
    expect(again).toBe(connection); // a double-mounted callback screen spends the code once
    const exchanges = calls.filter((c) => c.url.endsWith('/auth/keys'));
    expect(exchanges).toHaveLength(1);
    expect(exchanges[0]!.body.code).toBe('AUTHCODE');
    expect(exchanges[0]!.body.code_challenge_method).toBe('S256');
    expect(await challengeFor(exchanges[0]!.body.code_verifier)).toBe(
      sent.searchParams.get('code_challenge'),
    );

    expect(connection).toMatchObject({
      preset: 'openrouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      model: 'anthropic/claude-sonnet-5.6',
      hasKey: true,
      reach: 'public',
    });
    expect(connection!.capabilities).toMatchObject({ jsonSchema: true }); // probed straight away
    expect(JSON.stringify(connection)).not.toContain(SECRET);
    expect((await hub.active())!.connectionId).toBe(connection!.id);
    const chat = calls.find((c) => c.url.endsWith('/chat/completions'))!;
    expect(chat.headers.authorization).toBe(`Bearer ${SECRET}`);
  });

  it('returns null for a URL without a code and rejects a mismatched state', async () => {
    const navigate = vi.fn();
    const { hub, calls } = makeHub(exchange, { navigate });
    expect(await hub.completeOAuth('https://app.example.com/connect/callback')).toBeNull();
    await expect(
      hub.completeOAuth('https://app.example.com/connect/callback?code=X'),
    ).rejects.toMatchObject({ code: 'auth' }); // nothing pending
    await hub.beginOAuth('openrouter');
    await expect(
      hub.completeOAuth('https://app.example.com/connect/callback?code=Y&state=forged'),
    ).rejects.toMatchObject({ code: 'auth' });
    expect(calls).toHaveLength(0);
  });

  it('refuses sign-in after the ten-minute window', async () => {
    let clock = 1_000_000;
    const navigate = vi.fn();
    const { hub } = makeHub(exchange, { navigate, now: () => clock });
    await hub.beginOAuth('openrouter');
    clock += 11 * 60 * 1000;
    await expect(
      hub.completeOAuth('https://app.example.com/connect/callback?code=Z'),
    ).rejects.toMatchObject({ code: 'auth' });
  });

  it('only offers sign-in for presets that have it', async () => {
    const { hub } = makeHub();
    await expect(hub.beginOAuth('openai')).rejects.toMatchObject({ code: 'unsupported' });
  });

  it('keeps the connection even when the first probe fails (no credit yet)', async () => {
    const navigate = vi.fn();
    const { hub } = makeHub(
      (request) =>
        request.url.endsWith('/auth/keys')
          ? jsonResponse({ key: SECRET })
          : openAiError(402, 'Insufficient credits'),
      { navigate },
    );
    await hub.beginOAuth('openrouter');
    const connection = await hub.completeOAuth('https://app.example.com/connect/callback?code=C');
    expect(connection).toMatchObject({ preset: 'openrouter', hasKey: true });
    expect(connection!.capabilities).toBeUndefined();
    expect(await hub.list()).toHaveLength(1);
  });
});

describe('model hub: end to end with a fake provider', () => {
  it('generates a validated object through the active model', async () => {
    const { hub } = makeHub((request) =>
      request.body.response_format
        ? openAiReply('{"word":"hola","meaning":"hello"}')
        : openAiReply('x'),
    );
    await hub.save({ ...ollamaDraft, capabilities: { ...CAPS, probedAt: 9 } });
    const model = (await hub.active())!;
    const Entry = z.object({ word: z.string(), meaning: z.string() });
    expect(
      await model.generateObject({
        messages: [{ role: 'user', content: 'Define hola' }],
        schema: Entry,
        schemaName: 'Entry',
      }),
    ).toEqual({ word: 'hola', meaning: 'hello' });
  });
});
