import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpeechError } from '@/contracts/speech';
import type { ProviderPreset } from '@/contracts/model';
import { CONSENT_KEY, VendorConsent } from './consent';
import { createSpeechHub } from './hub';
import {
  fakeEnv,
  fakeModelHub,
  OPENAI_PRESET,
  PLATFORMS,
  TEXT_ONLY_PRESET,
  voice,
} from './testing/fakes';
import type { FakeEnvOptions } from './testing/fakes';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

const paulina = voice('Paulina', 'es-MX');
const googleEs = voice('Google español de Estados Unidos', 'es-US', { localService: false });
const googleHi = voice('Google हिन्दी', 'hi-IN', { localService: false });

function setup(
  options: {
    preset?: ProviderPreset | null;
    env?: FakeEnvOptions;
    stored?: Record<string, string>;
  } = {},
) {
  const env = fakeEnv(options.env);
  const storage = memoryStorage(options.stored);
  env.storage = storage;
  const modelHub = fakeModelHub(options.preset === undefined ? null : options.preset);
  const hub = createSpeechHub({ modelHub, env });
  return { env, storage, modelHub, hub };
}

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

describe('VendorConsent', () => {
  it('starts unset, remembers each answer separately, and tells listeners', () => {
    const storage = memoryStorage();
    const consent = new VendorConsent(storage);
    const changes = vi.fn();
    consent.onChange(changes);
    expect([consent.get('listen'), consent.get('speak')]).toEqual(['unset', 'unset']);
    consent.set('listen', true);
    expect([consent.get('listen'), consent.get('speak')]).toEqual(['granted', 'unset']);
    consent.set('speak', false);
    expect(consent.get('speak')).toBe('denied');
    expect(consent.granted('speak')).toBe(false);
    expect(JSON.parse(storage.data.get(CONSENT_KEY)!)).toEqual({
      listen: 'granted',
      speak: 'denied',
    });
    expect(changes).toHaveBeenCalledTimes(2);
    consent.set('listen', true); // the same answer again is not a change
    expect(changes).toHaveBeenCalledTimes(2);
  });

  it('uses the storage key the app documents', () => {
    expect(CONSENT_KEY).toBe('continuo.speech-consent.v1');
  });

  it('reads back what was stored, and trusts nothing it does not recognise', () => {
    expect(
      new VendorConsent(memoryStorage({ [CONSENT_KEY]: '{"listen":"granted"}' })).get('listen'),
    ).toBe('granted');
    for (const junk of ['not json', '{"listen":true,"speak":"yes"}', '[]', 'null'])
      expect(new VendorConsent(memoryStorage({ [CONSENT_KEY]: junk })).get('listen')).toBe('unset');
  });

  it('works for the visit without storage, or with storage that throws', () => {
    const none = new VendorConsent(undefined);
    none.set('speak', true);
    expect(none.get('speak')).toBe('granted');
    const broken = new VendorConsent({
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
    });
    expect(broken.get('listen')).toBe('unset');
    broken.set('listen', true);
    expect(broken.get('listen')).toBe('granted');
  });
});

describe('listening and the browser vendor', () => {
  it('does not offer built-in recognition until the learner agrees, and says there is a question to ask', async () => {
    const { hub, env } = setup({ preset: TEXT_ONLY_PRESET, env: { voices: [paulina] } });
    expect(hub.vendorConsent('listen')).toBe('unset');
    expect(await hub.status('es')).toMatchObject({
      canListen: false,
      sttProvider: null,
      listenNeedsConsent: true,
    });
    const error = await failure(hub.listen({ lang: 'es' }));
    expect(error.code).toBe('no-recognizer');
    expect(env.recognitions).toHaveLength(0);
    expect(env.streams).toHaveLength(0);
  });

  it('listens with built-in recognition once the learner has agreed; the answer is kept and listeners are told', async () => {
    const { hub, env, storage } = setup({ preset: TEXT_ONLY_PRESET, env: { voices: [paulina] } });
    const changes = vi.fn();
    hub.subscribe(changes);
    hub.setVendorConsent('listen', true);
    expect(changes).toHaveBeenCalledTimes(1);
    expect(hub.vendorConsent('listen')).toBe('granted');
    expect(JSON.parse(storage.data.get(CONSENT_KEY)!)).toEqual({ listen: 'granted' });
    const status = await hub.status('es');
    expect(status).toMatchObject({ canListen: true, sttProvider: 'browser' });
    expect(status).not.toHaveProperty('listenNeedsConsent');
    const session = await hub.listen({ lang: 'es' });
    expect(env.recognitions).toHaveLength(1);
    session.cancel();
  });

  it('after a "no", stays off and stops asking', async () => {
    const { hub, env } = setup({ preset: null, env: { voices: [paulina] } });
    hub.setVendorConsent('listen', false);
    const status = await hub.status('es');
    expect(status).toMatchObject({ canListen: false, sttProvider: null });
    expect(status).not.toHaveProperty('listenNeedsConsent');
    expect((await failure(hub.listen({ lang: 'es' }))).code).toBe('no-recognizer');
    expect(env.recognitions).toHaveLength(0);
  });

  it('remembers the answer on this device across visits', async () => {
    const first = setup({ preset: null, env: { voices: [paulina] } });
    first.hub.setVendorConsent('listen', true);
    const second = setup({
      preset: null,
      env: { voices: [paulina] },
      stored: Object.fromEntries(first.storage.data),
    });
    expect(second.hub.vendorConsent('listen')).toBe('granted');
    expect(await second.hub.status('es')).toMatchObject({
      canListen: true,
      sttProvider: 'browser',
    });
  });

  it('withdrawing agreement closes the route again and ends a session in progress', async () => {
    const { hub, env } = setup({ preset: null, env: { voices: [paulina] } });
    hub.setVendorConsent('listen', true);
    const session = await hub.listen({ lang: 'es' });
    hub.setVendorConsent('listen', false);
    expect((await failure(session.done)).code).toBe('aborted');
    expect(await hub.status('es')).toMatchObject({ canListen: false });
    expect((await failure(hub.listen({ lang: 'es' }))).code).toBe('no-recognizer');
    expect(env.recognitions).toHaveLength(1);
  });

  it("needs no question when the learner's own provider transcribes: that is the model they connected", async () => {
    const { hub, env } = setup({ preset: OPENAI_PRESET, env: { voices: [paulina] } });
    const status = await hub.status('es');
    expect(status).toMatchObject({ canListen: true, sttProvider: 'transcribe' });
    expect(status).not.toHaveProperty('listenNeedsConsent');
    const session = await hub.listen({ lang: 'es' });
    expect(env.recorders.instances).toHaveLength(1);
    expect(env.recognitions).toHaveLength(0);
    session.cancel();
  });

  it('needs no question for recognition the browser confirms is on-device', async () => {
    const { hub, env } = setup({ preset: null, env: { voices: [paulina] } });
    env.recognitionOnDevice = async () => true;
    const status = await hub.status('es');
    expect(status).toMatchObject({ canListen: true, sttProvider: 'browser' });
    expect(status).not.toHaveProperty('listenNeedsConsent');
    const session = await hub.listen({ lang: 'es' });
    expect(env.recognitions[0]!.processLocally).toBe(true);
    session.cancel();
  });

  it('has no question to ask where built-in recognition is not an option at all', async () => {
    const ios = setup({
      preset: null,
      env: { platform: PLATFORMS.iosStandalone, voices: [paulina] },
    });
    expect(await ios.hub.status('es')).not.toHaveProperty('listenNeedsConsent');
    const offline = setup({ preset: null, env: { voices: [paulina] } });
    offline.env.setOnline(false);
    expect(await offline.hub.status('es')).not.toHaveProperty('listenNeedsConsent');
  });
});

describe('speaking and the browser vendor', () => {
  it('prefers a local voice and never touches the network one, even after a "yes"', async () => {
    const { hub, env } = setup({ env: { voices: [googleEs, paulina] } });
    hub.setVendorConsent('speak', true);
    expect(await hub.status('es')).toMatchObject({
      canSpeak: true,
      ttsProvider: 'device',
      voiceCount: 1,
    });
    for (const index of [0, 1, 2]) {
      void hub.speak('hola', { lang: 'es', voice: index });
      await vi.advanceTimersByTimeAsync(700);
      expect(env.synthFake.spoken.at(-1)?.voice?.name).toBe('Paulina');
    }
    expect((await hub.deviceVoices('es')).map((v) => v.name)).toEqual(['Paulina']);
  });

  it('with only a network voice: cannot speak, and says there is a question to ask', async () => {
    const { hub, env } = setup({ env: { voices: [googleHi, paulina] } });
    expect(hub.vendorConsent('speak')).toBe('unset');
    expect(await hub.status('hi')).toMatchObject({
      canSpeak: false,
      ttsProvider: null,
      voiceCount: 0,
      speakNeedsConsent: true,
    });
    expect((await failure(hub.speak('नमस्ते', { lang: 'hi' }))).code).toBe('no-voice');
    expect(env.synthFake.spoken).toHaveLength(0);
  });

  it('uses the network voice once the learner has agreed, and tells listeners', async () => {
    const { hub, env, storage } = setup({ env: { voices: [googleHi, paulina] } });
    const changes = vi.fn();
    hub.subscribe(changes);
    hub.setVendorConsent('speak', true);
    expect(changes).toHaveBeenCalledTimes(1);
    expect(JSON.parse(storage.data.get(CONSENT_KEY)!)).toEqual({ speak: 'granted' });
    const status = await hub.status('hi');
    expect(status).toMatchObject({ canSpeak: true, ttsProvider: 'device', voiceCount: 1 });
    expect(status).not.toHaveProperty('speakNeedsConsent');
    void hub.speak('नमस्ते', { lang: 'hi' });
    await vi.advanceTimersByTimeAsync(1);
    expect(env.synthFake.spoken.at(-1)?.voice?.name).toBe('Google हिन्दी');
  });

  it('after a "no", stays silent for that language and stops asking', async () => {
    const { hub, env } = setup({ env: { voices: [googleHi, paulina] } });
    hub.setVendorConsent('speak', false);
    const status = await hub.status('hi');
    expect(status).toMatchObject({ canSpeak: false });
    expect(status).not.toHaveProperty('speakNeedsConsent');
    expect((await failure(hub.speak('नमस्ते', { lang: 'hi' }))).code).toBe('no-voice');
    expect(env.synthFake.spoken).toHaveLength(0);
  });

  it('agreeing to one thing is not agreeing to the other', async () => {
    const { hub } = setup({ preset: null, env: { voices: [googleHi, paulina] } });
    hub.setVendorConsent('listen', true);
    expect(await hub.status('hi')).toMatchObject({
      canSpeak: false,
      speakNeedsConsent: true,
      canListen: true,
    });
    expect(hub.vendorConsent('speak')).toBe('unset');
  });

  it("asks nothing when the learner's own provider can speak instead of the network voice", async () => {
    const { hub, env, modelHub } = setup({
      preset: OPENAI_PRESET,
      env: { voices: [googleHi, paulina] },
    });
    const status = await hub.status('hi');
    expect(status).toMatchObject({ canSpeak: true, ttsProvider: 'provider' });
    expect(status).not.toHaveProperty('speakNeedsConsent');
    const speaking = hub.speak('नमस्ते', { lang: 'hi' });
    await vi.advanceTimersByTimeAsync(50);
    await speaking;
    expect(modelHub.requests.map((r) => r.path)).toContain('/audio/speech');
    expect(env.synthFake.spoken).toHaveLength(0);
  });

  it('plays a recorded clip without any question: it is a file from the app itself', async () => {
    const { hub, env } = setup({ env: { voices: [googleHi, paulina] } });
    const { audioKey } = await import('@/contracts/dict-key');
    env.fetchAsset = async (url) =>
      url.includes('manifest.json')
        ? new Response(
            JSON.stringify({
              version: '1',
              voices: [{}, {}],
              clips: { [audioKey('नमस्ते')]: ['a-0.mp3', 'a-1.mp3'] },
            }),
          )
        : new Response(new Blob(['audio'], { type: 'audio/mpeg' }));
    // Dynamic text still needs the answer; the recorded phrase does not.
    expect(await hub.status('hi')).toMatchObject({
      canSpeak: false,
      speakNeedsConsent: true,
      voiceCount: 2,
      recordedVoices: 2,
    });
    const speaking = hub.speak('नमस्ते', { lang: 'hi' });
    await vi.advanceTimersByTimeAsync(50);
    await expect(speaking).resolves.toBeUndefined();
    expect(env.synthFake.spoken).toHaveLength(0);
    expect(env.audios[0]!.plays).toHaveLength(1);
  });

  it('withdrawing agreement stops a network voice mid-sentence', async () => {
    const { hub, env } = setup({ env: { voices: [googleHi, paulina] } });
    hub.setVendorConsent('speak', true);
    env.synthFake.mode = 'manual';
    const speaking = hub.speak('नमस्ते', { lang: 'hi' });
    await vi.advanceTimersByTimeAsync(1);
    expect(env.synthFake.spoken).toHaveLength(1);
    hub.setVendorConsent('speak', false);
    expect((await failure(speaking)).code).toBe('aborted');
    expect(await hub.status('hi')).toMatchObject({ canSpeak: false });
  });
});
