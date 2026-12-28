import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LANG_CODES } from '@/contracts/languages';
import { SpeechError } from '@/contracts/speech';
import type { ProviderPreset } from '@/contracts/model';
import { HINTS } from './errors';
import { createSpeechHub, planSpeech } from './hub';
import {
  fakeEnv,
  fakeModelHub,
  flush,
  OPENAI_PRESET,
  PLATFORMS,
  TEXT_ONLY_PRESET,
  voice,
} from './testing/fakes';
import type { FakeEnvOptions, FakeModelHub } from './testing/fakes';

const paulina = voice('Paulina', 'es-MX');
const monica = voice('Mónica', 'es-ES');
const tingting = voice('Tingting', 'zh-CN');
const thomas = voice('Thomas', 'fr-FR');
const luciana = voice('Luciana', 'pt-BR');
const majed = voice('Majed', 'ar-001');
const lekha = voice('Lekha', 'hi-IN');
/** A typical Apple device: every launch language except Bengali. */
const APPLE_VOICES = [paulina, monica, tingting, thomas, luciana, majed, lekha];

function setup(
  options: {
    preset?: ProviderPreset | null;
    env?: FakeEnvOptions;
    /** What the learner has already answered about the browser vendor's speech services. */
    consent?: Partial<Record<'listen' | 'speak', boolean>>;
  } = {},
) {
  const env = fakeEnv(options.env);
  const modelHub = fakeModelHub(options.preset === undefined ? OPENAI_PRESET : options.preset);
  const hub = createSpeechHub({ modelHub, env });
  for (const [kind, granted] of Object.entries(options.consent ?? {}))
    hub.setVendorConsent(kind as 'listen' | 'speak', granted);
  return { env, modelHub, hub };
}

/** The learner agreed to the browser's built-in recognition. */
const LISTEN_OK = { listen: true };

const speechRequests = (modelHub: FakeModelHub) =>
  modelHub.requests.filter((r) => r.path === '/audio/speech');
const voiceOf = (modelHub: FakeModelHub, index = -1) =>
  (JSON.parse(String(speechRequests(modelHub).at(index)?.init?.body)) as { voice: string }).voice;

async function failure(promise: Promise<unknown>): Promise<SpeechError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(SpeechError);
  return error as SpeechError;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('planSpeech (the voice-selection rule)', () => {
  it('uses the device when it has two or more good voices', () => {
    expect(planSpeech({ good: 3, poor: 0, provider: 3 }, 1)).toEqual({
      primary: 'device',
      quality: 'good',
      voiceCount: 3,
      attempts: [
        { via: 'device', voice: 1 },
        { via: 'provider', voice: 1 },
      ],
    });
    expect(planSpeech({ good: 2, poor: 0, provider: 0 }).attempts).toEqual([
      { via: 'device', voice: 0 },
    ]);
  });

  it('with one device voice, takes the extra voices a drill needs from the provider', () => {
    const have = { good: 1, poor: 0, provider: 3 };
    expect(planSpeech(have).voiceCount).toBe(4);
    expect(planSpeech(have, 0).attempts[0]).toEqual({ via: 'device', voice: 0 });
    expect(planSpeech(have, 1).attempts).toEqual([
      { via: 'provider', voice: 0 },
      { via: 'device', voice: 0 },
    ]);
    expect(planSpeech(have, 3).attempts[0]).toEqual({ via: 'provider', voice: 2 });
    expect(planSpeech(have, 4).attempts[0]).toEqual({ via: 'device', voice: 0 }); // wraps round
  });

  it('with one device voice and no provider, every index is that voice', () => {
    expect(planSpeech({ good: 1, poor: 0, provider: 0 }, 2)).toMatchObject({
      voiceCount: 1,
      attempts: [{ via: 'device', voice: 0 }],
    });
  });

  it('uses the provider when the device has no good voice, keeping a robotic one as backup only', () => {
    expect(planSpeech({ good: 0, poor: 1, provider: 3 }, 2)).toEqual({
      primary: 'provider',
      quality: 'good',
      voiceCount: 3,
      attempts: [
        { via: 'provider', voice: 2 },
        { via: 'device', voice: 2 },
      ],
    });
  });

  it('falls back to a robotic voice only when there is nothing else, and never calls it variety', () => {
    expect(planSpeech({ good: 0, poor: 4, provider: 0 })).toMatchObject({
      primary: 'device',
      quality: 'poor',
      voiceCount: 1,
    });
  });

  it('reports nothing when nothing can speak', () => {
    expect(planSpeech({ good: 0, poor: 0, provider: 0 })).toEqual({
      primary: null,
      quality: null,
      voiceCount: 0,
      attempts: [],
    });
  });
});

describe('status matrix', () => {
  it('desktop Chrome with a speech-capable provider: device voice, record-and-transcribe', async () => {
    const { hub } = setup({ env: { voices: APPLE_VOICES } });
    expect(await hub.status('es')).toEqual({
      canSpeak: true,
      canListen: true,
      ttsProvider: 'device',
      sttProvider: 'transcribe',
      voiceCount: 2,
      ttsQuality: 'good',
    });
  });

  it('desktop Chrome with a text-only provider: built-in recognition, once agreed to', async () => {
    const { hub } = setup({
      preset: TEXT_ONLY_PRESET,
      env: { voices: APPLE_VOICES },
      consent: LISTEN_OK,
    });
    expect(await hub.status('fr')).toMatchObject({
      canSpeak: true,
      canListen: true,
      ttsProvider: 'device',
      sttProvider: 'browser',
      voiceCount: 1,
    });
  });

  it('desktop Chrome with no active connection: device voice, built-in recognition once agreed to', async () => {
    const { hub } = setup({ preset: null, env: { voices: APPLE_VOICES }, consent: LISTEN_OK });
    expect(await hub.status('es')).toMatchObject({
      canSpeak: true,
      canListen: true,
      ttsProvider: 'device',
      sttProvider: 'browser',
    });
    // No device voice for Bengali and nothing connected: honest "cannot speak".
    expect(await hub.status('bn')).toEqual({
      canSpeak: false,
      canListen: true,
      ttsProvider: null,
      sttProvider: 'browser',
      voiceCount: 0,
      ttsQuality: null,
    });
  });

  it('installed iOS app with a speech-capable provider: record-and-transcribe', async () => {
    const { hub } = setup({
      env: {
        platform: PLATFORMS.iosStandalone,
        voices: APPLE_VOICES,
        recorder: { supported: ['audio/mp4'] },
      },
    });
    expect(await hub.status('zh')).toMatchObject({
      canSpeak: true,
      canListen: true,
      ttsProvider: 'device',
      sttProvider: 'transcribe',
    });
    expect(await hub.status('bn')).toMatchObject({
      canSpeak: true,
      ttsProvider: 'provider',
      voiceCount: 3,
    });
  });

  it('installed iOS app without a transcription endpoint: cannot listen, even though the API exists', async () => {
    for (const preset of [TEXT_ONLY_PRESET, null]) {
      const { hub } = setup({
        preset,
        env: { platform: PLATFORMS.iosStandalone, voices: APPLE_VOICES },
      });
      expect(await hub.status('es')).toMatchObject({
        canSpeak: true,
        canListen: false,
        sttProvider: null,
      });
    }
  });

  it('Firefox: transcription with a provider, nothing without', async () => {
    const firefox: FakeEnvOptions = {
      platform: PLATFORMS.firefox,
      without: ['recognition'],
      voices: [paulina],
    };
    expect(await setup({ env: firefox }).hub.status('es')).toMatchObject({
      canListen: true,
      sttProvider: 'transcribe',
    });
    expect(await setup({ preset: null, env: firefox }).hub.status('es')).toMatchObject({
      canListen: false,
      sttProvider: null,
    });
    expect(await setup({ preset: TEXT_ONLY_PRESET, env: firefox }).hub.status('es')).toMatchObject({
      canListen: false,
    });
  });

  it('a browser with no speech APIs at all: typing only, no errors', async () => {
    const { hub } = setup({
      preset: null,
      env: { without: ['synth', 'audio', 'mic', 'recorder', 'audioContext', 'recognition'] },
    });
    for (const lang of LANG_CODES) {
      expect(await hub.status(lang)).toEqual({
        canSpeak: false,
        canListen: false,
        ttsProvider: null,
        sttProvider: null,
        voiceCount: 0,
        ttsQuality: null,
      });
    }
  });

  it('offline: local device voices still speak; cloud speech and recognition are gone', async () => {
    const { hub, env } = setup({
      env: { voices: [paulina, monica, voice('Google español', 'es-US', { localService: false })] },
    });
    // The network voice is never counted while the device has voices of its own.
    expect(await hub.status('es')).toMatchObject({ voiceCount: 2, canListen: true });
    env.setOnline(false);
    expect(await hub.status('es')).toMatchObject({
      canSpeak: true,
      voiceCount: 2,
      canListen: false,
    });
    expect(await hub.status('bn')).toMatchObject({ canSpeak: false });
  });

  it('reports a robotic-only voice as poor', async () => {
    const { hub } = setup({ preset: null, env: { voices: [voice('espeak bn', 'bn')] } });
    expect(await hub.status('bn')).toMatchObject({
      canSpeak: true,
      ttsProvider: 'device',
      ttsQuality: 'poor',
      voiceCount: 1,
    });
  });

  it('counts provider voices towards variety when the device has a single voice', async () => {
    const { hub } = setup({ env: { voices: APPLE_VOICES } });
    expect((await hub.status('fr')).voiceCount).toBe(4); // Thomas + three provider voices
    expect((await hub.status('es')).voiceCount).toBe(2); // two device voices are enough
  });

  it('tells subscribers when the answer may have changed', async () => {
    const { hub, env, modelHub } = setup({ preset: null });
    const changed = vi.fn();
    const unsubscribe = hub.subscribe(changed);
    modelHub.connect(OPENAI_PRESET);
    expect(changed).toHaveBeenCalledTimes(1);
    env.synthFake.setVoices([paulina]);
    expect(changed).toHaveBeenCalledTimes(2);
    env.setOnline(false);
    expect(changed).toHaveBeenCalledTimes(3);
    unsubscribe();
    env.setOnline(true);
    expect(changed).toHaveBeenCalledTimes(3);
  });
});

describe('speaking', () => {
  it('uses the device voice when the language has one — no request, no cost', async () => {
    const { hub, env, modelHub } = setup({ env: { voices: APPLE_VOICES } });
    const speaking = hub.speak('Hola, ¿qué tal?', { lang: 'es', rate: 0.9 });
    await vi.advanceTimersByTimeAsync(400);
    await speaking;
    expect(env.synthFake.texts).toEqual(['Hola, ¿qué tal?']);
    expect(env.synthFake.spoken[0]).toMatchObject({ rate: 0.9 });
    expect(env.synthFake.spoken[0]?.voice?.name).toBe('Paulina');
    expect(speechRequests(modelHub)).toHaveLength(0);
  });

  it('falls back to the provider when the language has no device voice (Bengali)', async () => {
    const { hub, env, modelHub } = setup({ env: { voices: APPLE_VOICES } });
    const speaking = hub.speak('নমস্কার', { lang: 'bn' });
    await vi.advanceTimersByTimeAsync(100);
    await speaking;
    expect(env.synthFake.spoken).toHaveLength(0);
    expect(speechRequests(modelHub)).toHaveLength(1);
    expect(env.audios[0]?.plays).toHaveLength(1);
  });

  it('prefers the provider to a robotic device voice (Hindi on Linux)', async () => {
    const { hub, env, modelHub } = setup({ env: { voices: [voice('espeak hi', 'hi')] } });
    expect(await hub.status('hi')).toMatchObject({
      ttsProvider: 'provider',
      ttsQuality: 'good',
      voiceCount: 3,
    });
    const speaking = hub.speak('नमस्ते', { lang: 'hi' });
    await vi.advanceTimersByTimeAsync(100);
    await speaking;
    expect(speechRequests(modelHub)).toHaveLength(1);
    expect(env.synthFake.spoken).toHaveLength(0);
  });

  it('rejects with no-voice when nothing can speak the language', async () => {
    const { hub } = setup({ preset: null, env: { voices: APPLE_VOICES } });
    const error = await failure(hub.speak('নমস্কার', { lang: 'bn' }));
    expect(error.code).toBe('no-voice');
    expect(error.hint).toBe(HINTS.noVoice('bn'));
  });

  it('gives a perception drill distinct voices: the device voice first, then the provider', async () => {
    const { hub, env, modelHub } = setup({ env: { voices: APPLE_VOICES } });
    for (const index of [0, 1, 2, 3]) {
      const speaking = hub.speak('rue', { lang: 'fr', voice: index });
      await vi.advanceTimersByTimeAsync(200);
      await speaking;
    }
    expect(env.synthFake.texts).toEqual(['rue']); // voice 0
    expect(speechRequests(modelHub).map((_, i) => voiceOf(modelHub, i))).toEqual([
      'alloy',
      'nova',
      'onyx',
    ]);
  });

  it('keeps a drill on the device when the device has enough voices', async () => {
    const { hub, env, modelHub } = setup({ env: { voices: APPLE_VOICES } });
    for (const index of [0, 1]) {
      const speaking = hub.speak('pero', { lang: 'es', voice: index });
      await vi.advanceTimersByTimeAsync(200);
      await speaking;
    }
    expect(env.synthFake.spoken.map((u) => u.voice?.name)).toEqual(['Paulina', 'Mónica']);
    expect(speechRequests(modelHub)).toHaveLength(0);
  });

  it('tries the provider when the device voice fails', async () => {
    const { hub, env, modelHub } = setup({ env: { voices: APPLE_VOICES } });
    env.synthFake.mode = 'manual';
    const speaking = hub.speak('Bonjour', { lang: 'fr' });
    await vi.advanceTimersByTimeAsync(1);
    env.synthFake.fail(env.synthFake.spoken[0]!, 'synthesis-failed');
    await vi.advanceTimersByTimeAsync(100);
    await speaking;
    expect(speechRequests(modelHub)).toHaveLength(1);
  });

  it('tries the device voice when the provider fails', async () => {
    const { hub, env, modelHub } = setup({ env: { voices: [voice('espeak bn', 'bn')] } });
    modelHub.respond = () => new Response('down', { status: 503 });
    const speaking = hub.speak('নমস্কার', { lang: 'bn' });
    await vi.advanceTimersByTimeAsync(300);
    await speaking;
    expect(speechRequests(modelHub)).toHaveLength(1);
    expect(env.synthFake.texts).toEqual(['নমস্কার']);
  });

  it('reports the first failure when every option fails', async () => {
    const { hub, env, modelHub } = setup({ env: { voices: APPLE_VOICES } });
    env.synthFake.mode = 'manual';
    modelHub.respond = () => new Response('nope', { status: 401 });
    const speaking = failure(hub.speak('Bonjour', { lang: 'fr' }));
    await vi.advanceTimersByTimeAsync(1);
    env.synthFake.fail(env.synthFake.spoken[0]!, 'network');
    expect((await speaking).code).toBe('network');
  });

  it('stop() silences both providers and rejects as aborted without trying a fallback', async () => {
    const { hub, env, modelHub } = setup({ env: { voices: APPLE_VOICES } });
    const speaking = failure(hub.speak('Una frase que tarda un poco.', { lang: 'es' }));
    await vi.advanceTimersByTimeAsync(20);
    hub.stop();
    expect((await speaking).code).toBe('aborted');
    expect(env.synthFake.cancels).toBe(1);
    await vi.advanceTimersByTimeAsync(500);
    expect(speechRequests(modelHub)).toHaveLength(0);
  });

  it('a newer speak() replaces the one in progress', async () => {
    const { hub, env } = setup({ env: { voices: APPLE_VOICES } });
    const first = failure(hub.speak('Primera frase bastante larga.', { lang: 'es' }));
    await vi.advanceTimersByTimeAsync(20);
    const second = hub.speak('Segunda.', { lang: 'es' });
    expect((await first).code).toBe('aborted');
    await vi.advanceTimersByTimeAsync(400);
    await second;
    expect(env.synthFake.texts).toEqual(['Primera frase bastante larga.', 'Segunda.']);
  });

  it('ignores blank text and honours an already-aborted signal', async () => {
    const { hub, env } = setup({ env: { voices: APPLE_VOICES } });
    await expect(hub.speak('  ', { lang: 'es' })).resolves.toBeUndefined();
    const control = new AbortController();
    control.abort();
    expect((await failure(hub.speak('hola', { lang: 'es', signal: control.signal }))).code).toBe(
      'aborted',
    );
    expect(env.synthFake.spoken).toHaveLength(0);
  });

  it('prefetch warms provider audio and leaves device voices alone', async () => {
    const { hub, modelHub } = setup({ env: { voices: APPLE_VOICES } });
    await hub.prefetch('হ্যালো', { lang: 'bn' });
    await hub.prefetch('hola', { lang: 'es' });
    expect(speechRequests(modelHub)).toHaveLength(1);
    const speaking = hub.speak('হ্যালো', { lang: 'bn' });
    await vi.advanceTimersByTimeAsync(100);
    await speaking;
    expect(speechRequests(modelHub)).toHaveLength(1);
  });
});

describe('audio unlock (iOS)', () => {
  it('unlocks device speech and the audio element on the first tap', async () => {
    const { env } = setup({ env: { platform: PLATFORMS.iosStandalone, voices: APPLE_VOICES } });
    expect(env.synthFake.spoken).toHaveLength(0);
    env.gesture();
    expect(env.synthFake.spoken).toHaveLength(1);
    expect(env.synthFake.spoken[0]?.volume).toBe(0);
    expect(env.audios[0]?.plays).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(50);
    env.gesture(); // only the first tap matters
    expect(env.synthFake.spoken).toHaveLength(1);
  });

  it('does nothing on browsers that do not need it, or when turned off', () => {
    const chrome = setup({ env: { voices: APPLE_VOICES } });
    chrome.env.gesture();
    expect(chrome.env.synthFake.spoken).toHaveLength(0);

    const env = fakeEnv({ platform: PLATFORMS.iosSafari, voices: APPLE_VOICES });
    const hub = createSpeechHub({ modelHub: fakeModelHub(), env, autoUnlock: false });
    env.gesture();
    expect(env.synthFake.spoken).toHaveLength(0);
    hub.unlock(); // the app can still do it from its own tap handler
    expect(env.synthFake.spoken).toHaveLength(1);
  });

  it('when playback is blocked, asks for a tap, does not spend on a fallback, and re-arms the unlock', async () => {
    const { hub, env, modelHub } = setup({
      env: { platform: PLATFORMS.iosStandalone, voices: APPLE_VOICES },
    });
    env.gesture();
    await vi.advanceTimersByTimeAsync(50);
    env.synthFake.mode = 'manual';
    const speaking = failure(hub.speak('Bonjour', { lang: 'fr' }));
    await vi.advanceTimersByTimeAsync(1);
    env.synthFake.fail(env.synthFake.spoken.at(-1)!, 'not-allowed');
    const error = await speaking;
    expect(error.hint).toBe(HINTS.gesture);
    expect(speechRequests(modelHub)).toHaveLength(0);

    const before = env.synthFake.spoken.length;
    env.gesture();
    expect(env.synthFake.spoken.length).toBe(before + 1);
    expect(env.synthFake.spoken.at(-1)?.volume).toBe(0);
  });
});

describe('listening', () => {
  it('records and transcribes when the provider can, even where built-in recognition exists', async () => {
    const { hub, env, modelHub } = setup();
    const session = await hub.listen({ lang: 'es' });
    expect(env.recorders.instances).toHaveLength(1);
    expect(env.recognitions).toHaveLength(0);
    env.graph.level = 0.2;
    await vi.advanceTimersByTimeAsync(500);
    expect((await session.stop()).text).toBe('hola mundo');
    expect(modelHub.requests.map((r) => r.path)).toEqual(['/audio/transcriptions']);
  });

  it('uses built-in recognition when the provider has no transcription endpoint (and the learner agreed)', async () => {
    const { hub, env } = setup({ preset: TEXT_ONLY_PRESET, consent: LISTEN_OK });
    const session = await hub.listen({ lang: 'es' });
    expect(env.recognitions).toHaveLength(1);
    expect(env.recorders.instances).toHaveLength(0);
    env.recognitions[0]!.result('hola', true);
    expect((await session.stop()).text).toBe('hola');
  });

  it('refuses on iOS without a transcription endpoint, pointing to typing', async () => {
    const { hub, env } = setup({ preset: null, env: { platform: PLATFORMS.iosStandalone } });
    const error = await failure(hub.listen({ lang: 'es' }));
    expect(error.code).toBe('no-recognizer');
    expect(error.hint).toBe(HINTS.noRecognizer);
    expect(env.recognitions).toHaveLength(0);
    expect(env.streams).toHaveLength(0);
  });

  it('does not fall back to another recogniser when the microphone is denied', async () => {
    const { hub, env } = setup();
    env.micError = 'NotAllowedError';
    const error = await failure(hub.listen({ lang: 'es' }));
    expect(error.code).toBe('mic-denied');
    expect(env.recognitions).toHaveLength(0);
  });

  it('stops speaking before it listens, so it never records its own voice', async () => {
    const { hub, env } = setup({ env: { voices: APPLE_VOICES } });
    const speaking = failure(hub.speak('Una frase que tarda un poco.', { lang: 'es' }));
    await vi.advanceTimersByTimeAsync(20);
    const session = await hub.listen({ lang: 'es' });
    expect((await speaking).code).toBe('aborted');
    expect(env.synthFake.speaking).toBe(false);
    session.cancel();
  });

  it('keeps one microphone session at a time', async () => {
    const { hub, env } = setup();
    const first = await hub.listen({ lang: 'es' });
    const second = await hub.listen({ lang: 'es' });
    expect((await failure(first.done)).code).toBe('aborted');
    expect(env.streams[0]?.released).toBe(true);
    expect(env.streams[1]?.released).toBe(false);
    second.cancel();
  });

  it('after a 404 from the transcription endpoint, switches to built-in recognition (if agreed to)', async () => {
    const { hub, env, modelHub } = setup({ env: { voices: APPLE_VOICES }, consent: LISTEN_OK });
    modelHub.respond = () => new Response('not found', { status: 404 });
    const first = await hub.listen({ lang: 'es' });
    env.graph.level = 0.2;
    await vi.advanceTimersByTimeAsync(500);
    expect((await failure(first.stop())).code).toBe('no-recognizer');

    expect(await hub.status('es')).toMatchObject({ canListen: true, sttProvider: 'browser' });
    const second = await hub.listen({ lang: 'es' });
    expect(env.recognitions).toHaveLength(1);
    second.cancel();
  });

  it('passes listen options through', async () => {
    const { hub, env, modelHub } = setup();
    const levels: number[] = [];
    const session = await hub.listen({
      lang: 'zh',
      hints: ['你好'],
      silenceMs: 600,
      onLevel: (l) => levels.push(l),
    });
    env.graph.level = 0.2;
    await vi.advanceTimersByTimeAsync(400);
    env.graph.level = 0.002;
    await vi.advanceTimersByTimeAsync(700);
    await session.done;
    const form = modelHub.requests[0]?.init?.body as FormData;
    expect(form.get('language')).toBe('zh');
    expect(form.get('prompt')).toBe('以下是普通话的句子，使用简体中文。你好');
    expect(levels.length).toBeGreaterThan(5);
  });
});

describe('dispose', () => {
  it('stops everything and detaches from the model hub and the browser', async () => {
    const { hub, env, modelHub } = setup({ env: { voices: APPLE_VOICES } });
    const changed = vi.fn();
    hub.subscribe(changed);
    const session = await hub.listen({ lang: 'es' });
    hub.dispose();
    expect((await failure(session.done)).code).toBe('aborted');
    expect(env.streams[0]?.released).toBe(true);
    modelHub.connect(TEXT_ONLY_PRESET);
    env.setOnline(false);
    await flush();
    expect(changed).not.toHaveBeenCalled();
    expect(env.synthFake.listenerCount).toBe(0);
  });

  it('exposes its providers and device voices for diagnostics', async () => {
    const { hub } = setup({ env: { voices: APPLE_VOICES } });
    expect(Object.values(hub.providers).map((p) => p.id)).toEqual([
      'recorded',
      'device',
      'provider',
      'transcribe',
      'browser',
    ]);
    expect((await hub.deviceVoices('es')).map((v) => v.name)).toEqual(['Paulina', 'Mónica']);
  });
});
