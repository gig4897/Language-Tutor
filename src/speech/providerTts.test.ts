import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ModelError } from '@/contracts/model';
import { SpeechError } from '@/contracts/speech';
import type { ProviderPreset } from '@/contracts/model';
import { SharedAudioPlayer } from './audioPlayer';
import { EndpointSource } from './endpoint';
import { HINTS } from './errors';
import { buildSpeechRequest, createProviderTts, ProviderTts } from './providerTts';
import {
  defaultRespond,
  fakeEnv,
  fakeModelHub,
  OPENAI_PRESET,
  TEXT_ONLY_PRESET,
} from './testing/fakes';
import type { FakeEnv, FakeModelHub } from './testing/fakes';

function setup(
  options: {
    preset?: ProviderPreset | null;
    cacheEntries?: number;
    cacheBytes?: number;
    env?: FakeEnv;
  } = {},
) {
  const env = options.env ?? fakeEnv();
  const modelHub = fakeModelHub(options.preset === undefined ? OPENAI_PRESET : options.preset);
  const endpoints = new EndpointSource(modelHub, env);
  const player = new SharedAudioPlayer(env);
  const tts = new ProviderTts({
    endpoints,
    env,
    player,
    cacheEntries: options.cacheEntries,
    cacheBytes: options.cacheBytes,
  });
  return { env, modelHub, endpoints, player, tts };
}

const speechRequests = (modelHub: FakeModelHub) =>
  modelHub.requests.filter((r) => r.path === '/audio/speech');
const bodyOf = (modelHub: FakeModelHub, index = -1) =>
  JSON.parse(String(speechRequests(modelHub).at(index)?.init?.body)) as Record<string, unknown>;

async function failure(promise: Promise<unknown>): Promise<SpeechError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(SpeechError);
  return error as SpeechError;
}

/** Speak and let the fake audio element play to its end. */
async function speakThrough(
  tts: ProviderTts,
  text: string,
  options: Parameters<ProviderTts['speak']>[1],
) {
  const speaking = tts.speak(text, options);
  await vi.advanceTimersByTimeAsync(50);
  await speaking;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ProviderTts availability', () => {
  it('offers the voices the preset declares', async () => {
    expect(await setup().tts.voices('bn')).toBe(3);
  });

  it('falls back to one default voice when the preset names a model but no voices', async () => {
    const preset = { ...OPENAI_PRESET, speech: { ttsModel: 'tts-1' } };
    const { tts, modelHub } = setup({ preset });
    expect(await tts.voices('hi')).toBe(1);
    await speakThrough(tts, 'नमस्ते', { lang: 'hi', voice: 4 });
    expect(bodyOf(modelHub).voice).toBe('alloy');
  });

  it('is unavailable without a connection, without a speech model, or when the probe said no', async () => {
    expect(await setup({ preset: null }).tts.voices('es')).toBe(0);
    expect(await setup({ preset: TEXT_ONLY_PRESET }).tts.voices('es')).toBe(0);
    expect(
      await setup({ preset: { ...OPENAI_PRESET, speech: { sttModel: 'whisper-1' } } }).tts.voices(
        'es',
      ),
    ).toBe(0);

    const probed = setup();
    probed.modelHub.connect(OPENAI_PRESET, { speech: { tts: false, stt: true } });
    expect(await probed.tts.voices('es')).toBe(0);
  });

  it('is unavailable when the browser cannot play audio', async () => {
    expect(await setup({ env: fakeEnv({ without: ['audio'] }) }).tts.voices('es')).toBe(0);
  });

  it('is unavailable offline — unless the model server is on this machine', async () => {
    const { tts, env, modelHub } = setup();
    env.setOnline(false);
    expect(await tts.voices('es')).toBe(0);
    modelHub.connect(OPENAI_PRESET, { reach: 'loopback' });
    expect(await tts.voices('es')).toBe(3);
  });

  it('follows the model hub when the active connection changes', async () => {
    const { tts, modelHub } = setup({ preset: null });
    expect(await tts.voices('es')).toBe(0);
    modelHub.connect(OPENAI_PRESET);
    expect(await tts.voices('es')).toBe(3);
    modelHub.disconnect();
    expect(await tts.voices('es')).toBe(0);
  });

  it('asks the model hub for the endpoint once, not on every call', async () => {
    const { tts, modelHub } = setup();
    await tts.voices('es');
    await tts.voices('fr');
    await speakThrough(tts, 'hola', { lang: 'es' });
    expect(modelHub.endpointCalls).toBe(1);
  });

  it('asks again after a few seconds, and at once after the key is refused', async () => {
    const { tts, modelHub } = setup();
    await tts.voices('es');
    await vi.advanceTimersByTimeAsync(6000);
    await tts.voices('es');
    expect(modelHub.endpointCalls).toBe(2);

    modelHub.respond = () => new Response('bad key', { status: 401 });
    expect((await failure(tts.speak('hola', { lang: 'es' }))).code).toBe('auth');
    await tts.voices('es');
    expect(modelHub.endpointCalls).toBe(3);
  });

  it('survives a model hub that throws', async () => {
    const { tts, modelHub } = setup();
    modelHub.activeEndpoint = () => Promise.reject(new Error('vault locked'));
    expect(await tts.voices('es')).toBe(0);
    modelHub.activeEndpoint = () => {
      throw new Error('not ready');
    };
    expect(await tts.voices('es')).toBe(0);
  });

  it('respects a preset that limits its speech model to some languages', async () => {
    const preset = {
      ...OPENAI_PRESET,
      speech: { ttsModel: 'playai-tts', ttsVoices: ['a', 'b'], ttsLanguages: ['ar'] },
    };
    const { tts } = setup({ preset });
    expect(await tts.voices('ar')).toBe(2);
    expect(await tts.voices('bn')).toBe(0);
    expect((await failure(tts.speak('নমস্কার', { lang: 'bn' }))).code).toBe('no-voice');
  });

  it('uses speech models named on the connection itself (self-hosted servers)', async () => {
    const custom = {
      ...TEXT_ONLY_PRESET,
      id: 'custom',
      name: 'Custom',
      protocol: 'openai-compatible' as const,
    };
    const { tts, modelHub } = setup({ preset: custom });
    expect(await tts.voices('bn')).toBe(0);
    const speech = {
      tts: true,
      stt: false,
      ttsModel: 'kokoro',
      ttsVoices: ['af_sky', 'bm_george'],
    };
    modelHub.connect(custom, { speech });
    expect(await tts.voices('bn')).toBe(2);
    await speakThrough(tts, 'নমস্কার', { lang: 'bn', voice: 1 });
    expect(bodyOf(modelHub)).toMatchObject({ model: 'kokoro', voice: 'bm_george' });
  });

  it('names itself after the provider', async () => {
    const { tts } = setup();
    expect(tts.label).toBe('Provider voice');
    await tts.voices('es');
    expect(tts.label).toBe('OpenAI voice');
  });
});

describe('ProviderTts requests', () => {
  it('posts an OpenAI-compatible speech request through the active endpoint', async () => {
    const { tts, modelHub, env } = setup();
    await speakThrough(tts, 'নমস্কার', { lang: 'bn' });

    const [request] = speechRequests(modelHub);
    expect(request?.init?.method).toBe('POST');
    expect(new Headers(request?.init?.headers).get('Content-Type')).toBe('application/json');
    expect(bodyOf(modelHub)).toMatchObject({
      model: 'gpt-4o-mini-tts',
      input: 'নমস্কার',
      voice: 'alloy',
      response_format: 'mp3',
    });
    // The audio was played through an object URL and the URL released afterwards.
    expect(env.audios).toHaveLength(1);
    expect(env.audios[0]?.plays).toEqual(['blob:fake/1']);
    expect(env.urls.revoked).toEqual(['blob:fake/1']);
  });

  it('tells the caller when playback starts (there are no word timings)', async () => {
    const { tts } = setup();
    const offsets: number[] = [];
    const speaking = tts.speak('নমস্কার', {
      lang: 'bn',
      onBoundary: (index) => offsets.push(index),
    });
    await vi.advanceTimersByTimeAsync(5);
    expect(offsets).toEqual([0]);
    await vi.advanceTimersByTimeAsync(50);
    await speaking;
    expect(offsets).toEqual([0]);
  });

  it('describes the taught variety to models that take instructions, and only to them', () => {
    expect(buildSpeechRequest('gpt-4o-mini-tts', 'alloy', 'pt', 'Olá').instructions).toContain(
      'Brazilian Portuguese',
    );
    expect(buildSpeechRequest('gpt-4o-mini-tts', 'alloy', 'zh', '你好').instructions).toContain(
      'Mandarin',
    );
    expect(buildSpeechRequest('tts-1', 'alloy', 'pt', 'Olá')).toEqual({
      model: 'tts-1',
      input: 'Olá',
      voice: 'alloy',
      response_format: 'mp3',
    });
    expect(buildSpeechRequest('kokoro', 'af_sky', 'es', 'Hola').instructions).toBeUndefined();
  });

  it('rotates through the declared voices by voice index', async () => {
    const { tts, modelHub } = setup();
    const used: unknown[] = [];
    for (const index of [0, 1, 2, 3, 4]) {
      await speakThrough(tts, `frase ${index}`, { lang: 'es', voice: index });
      used.push(bodyOf(modelHub).voice);
    }
    expect(used).toEqual(['alloy', 'nova', 'onyx', 'alloy', 'nova']);
  });

  it('splits text longer than the endpoint accepts into several requests', async () => {
    const { tts, modelHub } = setup();
    const text = Array.from({ length: 280 }, (_, i) => `Esta es la frase número ${i}.`).join(' '); // ~8,300 characters
    const speaking = tts.speak(text, { lang: 'es' });
    await vi.advanceTimersByTimeAsync(500);
    await speaking;
    const inputs = speechRequests(modelHub).map((_, i) => String(bodyOf(modelHub, i).input));
    expect(inputs.length).toBe(3);
    expect(inputs.every((input) => input.length <= 3600)).toBe(true);
    expect(inputs.join(' ')).toBe(text);
  });
});

describe('ProviderTts cache', () => {
  it('replays the same text and voice without another request', async () => {
    const { tts, modelHub, env } = setup();
    await speakThrough(tts, 'buenos días', { lang: 'es' });
    await speakThrough(tts, 'buenos días', { lang: 'es' });
    await speakThrough(tts, 'buenos días', { lang: 'es', voice: 3 }); // wraps round to the same voice
    expect(speechRequests(modelHub)).toHaveLength(1);
    expect(env.audios[0]?.plays).toHaveLength(3);
    expect(tts.cachedClips).toBe(1);
  });

  it('replays slower or faster from the same clip: speed is applied at playback', async () => {
    const { tts, modelHub, env } = setup();
    await speakThrough(tts, 'buenos días', { lang: 'es', rate: 1 });
    expect(env.audios[0]).toMatchObject({
      playbackRate: 1,
      defaultPlaybackRate: 1,
      preservesPitch: true,
    });
    await speakThrough(tts, 'buenos días', { lang: 'es', rate: 0.7 });
    expect(env.audios[0]).toMatchObject({ playbackRate: 0.7, defaultPlaybackRate: 0.7 });
    expect(speechRequests(modelHub)).toHaveLength(1);
    expect('speed' in bodyOf(modelHub)).toBe(false);
  });

  it('keys the cache on text, voice, language and connection', async () => {
    const { tts, modelHub } = setup();
    await speakThrough(tts, 'no', { lang: 'es' });
    await speakThrough(tts, 'no', { lang: 'pt' }); // same letters, another language
    await speakThrough(tts, 'no', { lang: 'es', voice: 1 });
    await speakThrough(tts, 'sí', { lang: 'es' });
    expect(speechRequests(modelHub)).toHaveLength(4);
    modelHub.connect(OPENAI_PRESET, { id: 'another-account' });
    await speakThrough(tts, 'no', { lang: 'es' });
    expect(speechRequests(modelHub)).toHaveLength(5);
  });

  it('evicts the least recently used clip when full', async () => {
    const { tts, modelHub } = setup({ cacheEntries: 2 });
    await speakThrough(tts, 'uno', { lang: 'es' });
    await speakThrough(tts, 'dos', { lang: 'es' });
    await speakThrough(tts, 'uno', { lang: 'es' }); // touch "uno"
    await speakThrough(tts, 'tres', { lang: 'es' }); // evicts "dos"
    expect(speechRequests(modelHub)).toHaveLength(3);
    await speakThrough(tts, 'uno', { lang: 'es' });
    expect(speechRequests(modelHub)).toHaveLength(3);
    await speakThrough(tts, 'dos', { lang: 'es' });
    expect(speechRequests(modelHub)).toHaveLength(4);
    expect(tts.cachedClips).toBe(2);
  });

  it('bounds the cache by bytes as well', async () => {
    const { tts } = setup({ cacheBytes: 2500 }); // each fake clip is 1200 bytes
    for (const word of ['uno', 'dos', 'tres']) await speakThrough(tts, word, { lang: 'es' });
    expect(tts.cachedClips).toBe(2);
    tts.clearCache();
    expect(tts.cachedClips).toBe(0);
  });

  it('shares one request between simultaneous asks for the same clip', async () => {
    const { tts, modelHub } = setup();
    const warm = tts.prefetch('hasta luego', { lang: 'es' });
    const speaking = tts.speak('hasta luego', { lang: 'es' });
    await vi.advanceTimersByTimeAsync(50);
    await Promise.all([warm, speaking]);
    expect(speechRequests(modelHub)).toHaveLength(1);
  });

  it('prefetch fills the cache without playing', async () => {
    const { tts, modelHub, env } = setup();
    await tts.prefetch('hasta luego', { lang: 'es', voice: 1 });
    expect(env.audios.flatMap((a) => a.plays)).toEqual([]);
    await speakThrough(tts, 'hasta luego', { lang: 'es', voice: 1 });
    expect(speechRequests(modelHub)).toHaveLength(1);
  });

  it('does not cache failures', async () => {
    const { tts, modelHub } = setup();
    modelHub.respond = () => new Response('busy', { status: 503 });
    expect((await failure(tts.speak('hola', { lang: 'es' }))).code).toBe('network');
    modelHub.respond = defaultRespond;
    await speakThrough(tts, 'hola', { lang: 'es' });
    expect(speechRequests(modelHub)).toHaveLength(2);
    expect(tts.cachedClips).toBe(1);
  });
});

describe('ProviderTts stopping', () => {
  it('stop() pauses playback and rejects as aborted', async () => {
    const { tts, env } = setup();
    const speaking = failure(tts.speak('una frase', { lang: 'es' }));
    await vi.advanceTimersByTimeAsync(5); // playing, not yet ended
    tts.stop();
    expect((await speaking).code).toBe('aborted');
    expect(env.audios[0]?.pauses).toBe(1);
  });

  it('an abort during generation rejects at once but still caches the paid-for audio', async () => {
    const { tts, modelHub, env } = setup();
    let release!: () => void;
    modelHub.respond = (path) =>
      new Promise((resolve) => {
        release = () => resolve(defaultRespond(path));
      });
    const control = new AbortController();
    const speaking = failure(tts.speak('una frase', { lang: 'es', signal: control.signal }));
    await vi.advanceTimersByTimeAsync(1);
    control.abort();
    expect((await speaking).code).toBe('aborted');
    release();
    await vi.advanceTimersByTimeAsync(1);
    expect(tts.cachedClips).toBe(1);
    expect(env.audios.flatMap((a) => a.plays)).toEqual([]);
  });

  it('the newest speak() wins', async () => {
    const { tts, env } = setup();
    const first = failure(tts.speak('primera', { lang: 'es' }));
    await vi.advanceTimersByTimeAsync(5);
    const second = tts.speak('segunda', { lang: 'es' });
    expect((await first).code).toBe('aborted');
    await vi.advanceTimersByTimeAsync(50);
    await second;
    expect(env.audios).toHaveLength(1); // one shared element
    expect(env.audios[0]?.plays).toHaveLength(2);
  });
});

describe('ProviderTts errors', () => {
  it.each([
    [401, 'auth', HINTS.auth],
    [403, 'auth', HINTS.auth],
    [429, 'unknown', HINTS.busy],
    [500, 'network', HINTS.network],
    [400, 'unknown', undefined],
  ] as const)('maps HTTP %i to %s', async (status, code, hint) => {
    const { tts, modelHub } = setup();
    modelHub.respond = () => new Response('nope', { status });
    const error = await failure(tts.speak('hola', { lang: 'es' }));
    expect(error.code).toBe(code);
    expect(error.hint).toBe(hint);
  });

  it('treats 404 as "this provider has no speech" and stops offering it', async () => {
    const { tts, modelHub, endpoints } = setup();
    const changed = vi.fn();
    endpoints.onChange(changed);
    modelHub.respond = () => new Response('not found', { status: 404 });
    const error = await failure(tts.speak('হ্যালো', { lang: 'bn' }));
    expect(error.code).toBe('no-voice');
    expect(error.hint).toBe(HINTS.noVoice('bn'));
    expect(await tts.voices('bn')).toBe(0);
    expect(changed).toHaveBeenCalled();
    // A different connection gets a fresh chance.
    modelHub.connect(OPENAI_PRESET, { id: 'other' });
    expect(await tts.voices('bn')).toBe(3);
  });

  it('maps errors thrown by the model hub request', async () => {
    const { tts, modelHub } = setup();
    modelHub.respond = () => {
      throw new ModelError('auth', 'Key missing', 'Add your key again.');
    };
    const auth = await failure(tts.speak('hola', { lang: 'es' }));
    expect(auth).toMatchObject({ code: 'auth', hint: 'Add your key again.' });

    modelHub.respond = () => {
      throw new TypeError('Failed to fetch');
    };
    expect((await failure(tts.speak('hola', { lang: 'es' }))).code).toBe('network');
  });

  it('rejects an empty audio response', async () => {
    const { tts, modelHub } = setup();
    modelHub.respond = () => new Response(new Blob([]), { status: 200 });
    expect((await failure(tts.speak('hola', { lang: 'es' }))).code).toBe('unknown');
  });

  it('asks for a tap when the browser blocks playback', async () => {
    const { tts, env, player } = setup();
    player.unlock(); // creates the shared element
    env.audios[0]!.playError = 'NotAllowedError';
    const error = await failure(tts.speak('hola', { lang: 'es' }));
    expect(error.hint).toBe(HINTS.gesture);
  });

  it('rejects with no-voice when nothing is connected', async () => {
    const { tts } = setup({ preset: null });
    expect((await failure(tts.speak('hola', { lang: 'es' }))).code).toBe('no-voice');
  });
});

describe('createProviderTts', () => {
  it('builds a standalone provider from a model hub', async () => {
    const env = fakeEnv();
    const tts = createProviderTts({ modelHub: fakeModelHub(), env });
    expect(tts.id).toBe('provider');
    expect(await tts.voices('fr')).toBe(3);
  });
});
