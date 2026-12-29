import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { audioKey, PACK_PATHS } from '@/contracts/dict-key';
import { SpeechError } from '@/contracts/speech';
import { SharedAudioPlayer } from './audioPlayer';
import { HINTS } from './errors';
import { createSpeechHub } from './hub';
import { RecordedTts } from './recordedTts';
import { fakeEnv, fakeModelHub, OPENAI_PRESET, PLATFORMS, voice } from './testing/fakes';
import type { FakeEnv, FakeEnvOptions } from './testing/fakes';

const VOICES = [
  { id: 'v-a', name: 'Ana', gender: 'female' },
  { id: 'v-b', name: 'Beto', gender: 'male' },
  { id: 'v-c', name: 'Caro', gender: 'female' },
];

/** A manifest as scripts/audio/build.ts writes it: `audioKey(text)` → one file per voice. */
function manifest(clips: Record<string, Array<string | null>>, version = '2026-12-28-test') {
  return {
    lang: 'es',
    version,
    generatedAt: '2026-12-28T00:00:00.000Z',
    source: { provider: 'Test', model: 'test', license: 'test' },
    voices: VOICES,
    clips: Object.fromEntries(
      Object.entries(clips).map(([text, files]) => [audioKey(text), files]),
    ),
  };
}

const ES = manifest({
  pero: ['pero-0.mp3', 'pero-1.mp3', 'pero-2.mp3'],
  perro: ['perro-0.mp3', null, 'perro-2.mp3'],
  'Buenos días.': [null, 'dias-1.mp3', null],
});

const mp3 = (label: string) =>
  new Response(new Blob([`audio:${label}`], { type: 'audio/mpeg' }), {
    status: 200,
    headers: { 'content-type': 'audio/mpeg' },
  });
const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
/** What a static host's single-page fallback answers for a file that does not exist. */
const appShell = () =>
  new Response('<!doctype html><title>app</title>', {
    status: 200,
    headers: { 'content-type': 'text/html' },
  });

interface Assets {
  requests: string[];
  /** Answer for a path (query string removed); default: the manifest for es, a clip for .mp3. */
  respond: (path: string) => Response | Promise<Response>;
}

function withAssets(env: FakeEnv, manifests: Record<string, unknown> = { es: ES }): Assets {
  const assets: Assets = {
    requests: [],
    respond: (path) => {
      const lang = /^\/audio\/([a-z]{2})\/manifest\.json$/.exec(path)?.[1];
      if (lang)
        return manifests[lang] ? json(manifests[lang]) : new Response('not found', { status: 404 });
      return path.endsWith('.mp3') ? mp3(path) : new Response('not found', { status: 404 });
    },
  };
  env.fetchAsset = async (url) => {
    assets.requests.push(url);
    return assets.respond(url.replace(/\?.*$/, ''));
  };
  return assets;
}

function setupHub(
  options: {
    env?: FakeEnvOptions;
    preset?: typeof OPENAI_PRESET | null;
    manifests?: Record<string, unknown>;
  } = {},
) {
  const env = fakeEnv(options.env);
  const assets = withAssets(env, options.manifests);
  const modelHub = fakeModelHub(options.preset === undefined ? null : options.preset);
  const hub = createSpeechHub({ modelHub, env });
  return { env, assets, modelHub, hub };
}

async function failure(promise: Promise<unknown>): Promise<SpeechError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(SpeechError);
  return error as SpeechError;
}

const clipRequests = (assets: Assets) => assets.requests.filter((url) => url.includes('.mp3'));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('RecordedTts', () => {
  function setup() {
    const env = fakeEnv();
    const assets = withAssets(env);
    const tts = new RecordedTts({ env, player: new SharedAudioPlayer(env) });
    return { env, assets, tts };
  }

  it('finds a clip by audioKey(text) and fetches the manifest once per language', async () => {
    const { tts, assets } = setup();
    expect(await tts.find('pero', 'es')).toMatchObject({ file: 'pero-0.mp3', voice: 0 });
    expect(await tts.find('perro', 'es', 1)).toMatchObject({ file: 'perro-2.mp3', voice: 2 });
    expect(await tts.find('gato', 'es')).toBeNull();
    expect(assets.requests).toEqual([PACK_PATHS.audioManifest('es')]);
  });

  it('matches the text the way the recorder keyed it: NFC, trimmed, inner spaces collapsed', async () => {
    const { tts } = setup();
    expect(await tts.find('  Buenos   días. ', 'es')).toMatchObject({ file: 'dias-1.mp3' });
    expect(await tts.find('Buenos di\u0301as.', 'es')).toMatchObject({ file: 'dias-1.mp3' });
    // Case and punctuation are part of the key.
    expect(await tts.find('buenos días', 'es')).toBeNull();
  });

  it('maps the voice index onto the voices that recorded that clip, wrapping round', async () => {
    const { tts } = setup();
    const files = async (text: string) =>
      Promise.all([0, 1, 2, 3, 4].map(async (index) => (await tts.find(text, 'es', index))?.file));
    expect(await files('pero')).toEqual([
      'pero-0.mp3',
      'pero-1.mp3',
      'pero-2.mp3',
      'pero-0.mp3',
      'pero-1.mp3',
    ]);
    // Voice 1 did not record "perro": the two that did share the indexes between them.
    expect(await files('perro')).toEqual([
      'perro-0.mp3',
      'perro-2.mp3',
      'perro-0.mp3',
      'perro-2.mp3',
      'perro-0.mp3',
    ]);
    // One voice only: every index is that voice.
    expect(await files('Buenos días.')).toEqual(Array(5).fill('dias-1.mp3'));
  });

  it('counts the voices a drill can rely on', async () => {
    const { tts } = setup();
    expect(await tts.voices('es')).toBe(3);
    expect(await tts.voices('bn')).toBe(0);
  });

  it('plays through the shared audio element at the requested speed and reports the start', async () => {
    const { tts, env } = setup();
    const starts: number[] = [];
    let done = false;
    void tts
      .speak('pero', { lang: 'es', voice: 1, rate: 0.7, onBoundary: (i) => starts.push(i) })
      .then(() => {
        done = true;
      });
    await vi.advanceTimersByTimeAsync(1);
    expect(env.audios).toHaveLength(1);
    expect(env.audios[0]).toMatchObject({ playbackRate: 0.7, preservesPitch: true });
    expect(starts).toEqual([0]);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(30);
    expect(done).toBe(true);
  });

  it('asks for the clip with a plain GET that carries the manifest version, and keeps it for replays', async () => {
    const { tts, assets } = setup();
    for (let i = 0; i < 3; i += 1) {
      const speaking = tts.speak('pero', { lang: 'es' });
      await vi.advanceTimersByTimeAsync(30);
      await speaking;
    }
    expect(clipRequests(assets)).toEqual(['/audio/es/pero-0.mp3?v=2026-12-28-test']);
    expect(tts.cachedClips).toBe(1);
  });

  it('rejects with no-voice for a text that was not recorded', async () => {
    const { tts, env } = setup();
    const error = await failure(tts.speak('gato', { lang: 'es' }));
    expect(error.code).toBe('no-voice');
    expect(env.audios).toHaveLength(0);
  });

  it('stop() and an abort signal end playback as aborted', async () => {
    const { tts, env } = setup();
    const first = tts.speak('pero', { lang: 'es' });
    await vi.advanceTimersByTimeAsync(1);
    tts.stop();
    expect((await failure(first)).code).toBe('aborted');
    expect(env.audios[0]!.pauses).toBeGreaterThan(0);

    const control = new AbortController();
    const second = tts.speak('pero', { lang: 'es', signal: control.signal });
    await vi.advanceTimersByTimeAsync(1);
    control.abort();
    expect((await failure(second)).code).toBe('aborted');

    const before = new AbortController();
    before.abort();
    expect((await failure(tts.speak('pero', { lang: 'es', signal: before.signal }))).code).toBe(
      'aborted',
    );
  });

  it('treats a missing manifest as "no recordings", and does not ask again', async () => {
    const { tts, assets } = setup();
    expect(await tts.find('নমস্কার', 'bn')).toBeNull();
    expect(await tts.find('নমস্কার', 'bn')).toBeNull();
    expect(assets.requests).toEqual([PACK_PATHS.audioManifest('bn')]);
  });

  it('treats the app shell served in place of a manifest (single-page fallback) as "no recordings"', async () => {
    const { tts, assets } = setup();
    assets.respond = () => appShell();
    expect(await tts.voices('es')).toBe(0);
    expect(await tts.find('pero', 'es')).toBeNull();
  });

  it('ignores file names that point anywhere but the language folder', async () => {
    const env = fakeEnv();
    withAssets(env, {
      es: manifest({
        pero: ['../../secret.mp3', 'https://elsewhere.example/x.mp3', 'ok-2.mp3'],
        perro: ['a/b.mp3', null, null],
      }),
    });
    const tts = new RecordedTts({ env, player: new SharedAudioPlayer(env) });
    expect((await tts.find('pero', 'es', 0))?.file).toBe('ok-2.mp3');
    expect(await tts.find('perro', 'es')).toBeNull();
  });

  it('when the manifest cannot be reached, says "none for now" and tries again later', async () => {
    const { tts, env, assets } = setup();
    env.fetchAsset = async (url) => {
      assets.requests.push(url);
      throw new TypeError('Failed to fetch');
    };
    expect(await tts.find('pero', 'es')).toBeNull();
    expect(await tts.find('pero', 'es')).toBeNull(); // within the pause: no second request
    expect(assets.requests).toHaveLength(1);
    withAssets(env);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(await tts.find('pero', 'es')).toMatchObject({ file: 'pero-0.mp3' });
  });

  it('does not keep a learner waiting on a slow manifest', async () => {
    const { tts, env } = setup();
    env.fetchAsset = () => new Promise<Response>(() => undefined);
    const looking = tts.find('pero', 'es');
    await vi.advanceTimersByTimeAsync(4100);
    expect(await looking).toBeNull();
  });

  it('fails cleanly when a listed clip is missing or is not audio', async () => {
    const { tts, assets, env } = setup();
    assets.respond = (path) =>
      path.endsWith('manifest.json') ? json(ES) : new Response('gone', { status: 404 });
    expect((await failure(tts.speak('pero', { lang: 'es' }))).hint).toBe(HINTS.playback);
    assets.respond = (path) => (path.endsWith('manifest.json') ? json(ES) : appShell());
    expect((await failure(tts.speak('pero', { lang: 'es' }))).hint).toBe(HINTS.playback);
    expect(env.audios.flatMap((a) => a.plays)).toHaveLength(0);
  });

  it('does nothing without fetch or without audio playback', async () => {
    const bare = fakeEnv();
    expect(
      await new RecordedTts({ env: bare, player: new SharedAudioPlayer(bare) }).voices('es'),
    ).toBe(0);
    const mute = fakeEnv({ without: ['audio'] });
    const assets = withAssets(mute);
    expect(
      await new RecordedTts({ env: mute, player: new SharedAudioPlayer(mute) }).find('pero', 'es'),
    ).toBeNull();
    expect(assets.requests).toHaveLength(0);
  });

  it('prefetch warms a clip and says whether there was one', async () => {
    const { tts, assets, env } = setup();
    expect(await tts.prefetch('pero', { lang: 'es', voice: 2 })).toBe(true);
    expect(await tts.prefetch('gato', { lang: 'es' })).toBe(false);
    expect(clipRequests(assets)).toEqual(['/audio/es/pero-2.mp3?v=2026-12-28-test']);
    expect(env.audios).toHaveLength(0);
  });
});

describe('the hub prefers recorded clips', () => {
  const paulina = voice('Paulina', 'es-MX');
  const monica = voice('Mónica', 'es-ES');

  it('plays the recording even when the device has a voice for the language', async () => {
    const { hub, env, assets } = setupHub({ env: { voices: [paulina, monica] } });
    const speaking = hub.speak('pero', { lang: 'es', voice: 1 });
    await vi.advanceTimersByTimeAsync(30);
    await speaking;
    expect(clipRequests(assets)).toEqual(['/audio/es/pero-1.mp3?v=2026-12-28-test']);
    expect(env.synthFake.spoken).toHaveLength(0);
  });

  it('speaks anything that was not recorded exactly as before', async () => {
    const { hub, env, assets } = setupHub({ env: { voices: [paulina, monica] } });
    void hub.speak('¿Dónde está el gato?', { lang: 'es', voice: 1, rate: 0.9 });
    await vi.advanceTimersByTimeAsync(1);
    expect(env.synthFake.spoken).toHaveLength(1);
    expect(env.synthFake.spoken[0]).toMatchObject({ text: '¿Dónde está el gato?', rate: 0.9 });
    expect(env.synthFake.spoken[0]?.voice?.name).toBe('Mónica');
    expect(clipRequests(assets)).toHaveLength(0);
  });

  it('speaks on a device with no voice and no provider — the case the recordings exist for', async () => {
    // The device lists voices, but none for Bengali.
    const { hub, env } = setupHub({
      env: { voices: [paulina] },
      manifests: { bn: manifest({ নমস্কার: ['n-0.mp3', 'n-1.mp3', null] }) },
    });
    expect(await hub.status('bn')).toEqual({
      canSpeak: false,
      canListen: false,
      ttsProvider: null,
      sttProvider: null,
      voiceCount: 2,
      ttsQuality: null,
      recordedVoices: 2,
      listenNeedsConsent: true,
    });
    const speaking = hub.speak('নমস্কার', { lang: 'bn', voice: 1 });
    await vi.advanceTimersByTimeAsync(30);
    await expect(speaking).resolves.toBeUndefined();
    expect(env.audios[0]!.plays).toHaveLength(1);
    // A text outside the recordings has nothing to speak it, and says so.
    expect((await failure(hub.speak('আমি ভালো আছি', { lang: 'bn' }))).code).toBe('no-voice');
  });

  it('counts recorded voices toward voiceCount without adding them to the device voices', async () => {
    const one = setupHub({ env: { voices: [paulina] } });
    expect(await one.hub.status('es')).toMatchObject({
      canSpeak: true,
      ttsProvider: 'device',
      voiceCount: 3,
      recordedVoices: 3,
    });
    const none = setupHub({ env: { voices: [paulina, monica] }, manifests: {} });
    const status = await none.hub.status('es');
    expect(status.voiceCount).toBe(2);
    expect(status).not.toHaveProperty('recordedVoices');
  });

  it('falls back to the device voice when a listed clip cannot be loaded', async () => {
    const { hub, env, assets } = setupHub({ env: { voices: [paulina] } });
    assets.respond = (path) =>
      path.endsWith('manifest.json') ? json(ES) : new Response('gone', { status: 404 });
    void hub.speak('pero', { lang: 'es' });
    await vi.advanceTimersByTimeAsync(1);
    expect(env.synthFake.spoken.map((u) => u.text)).toEqual(['pero']);
  });

  it('stop() and a newer speak() end a recording as aborted', async () => {
    const { hub, env } = setupHub({ env: { voices: [paulina] } });
    const first = hub.speak('pero', { lang: 'es' });
    await vi.advanceTimersByTimeAsync(1);
    hub.stop();
    expect((await failure(first)).code).toBe('aborted');

    const second = hub.speak('pero', { lang: 'es' });
    await vi.advanceTimersByTimeAsync(1);
    const third = hub.speak('perro', { lang: 'es' });
    expect((await failure(second)).code).toBe('aborted');
    await vi.advanceTimersByTimeAsync(30);
    await expect(third).resolves.toBeUndefined();
    expect(env.synthFake.spoken).toHaveLength(0);
  });

  it('honours an abort signal while the clip is loading', async () => {
    const { hub, assets } = setupHub();
    let release!: (response: Response) => void;
    assets.respond = (path) =>
      path.endsWith('manifest.json')
        ? json(ES)
        : new Promise<Response>((resolve) => (release = resolve));
    const control = new AbortController();
    const speaking = hub.speak('pero', { lang: 'es', signal: control.signal });
    await vi.advanceTimersByTimeAsync(1);
    control.abort();
    expect((await failure(speaking)).code).toBe('aborted');
    release(mp3('late'));
  });

  it('waits for a tap on iOS instead of trying another voice', async () => {
    const { hub, env } = setupHub({ env: { platform: PLATFORMS.iosSafari, voices: [paulina] } });
    env.gesture(); // the first tap unlocks audio and creates the shared element
    await vi.advanceTimersByTimeAsync(50);
    expect(env.audios).toHaveLength(1);
    env.audios[0]!.playError = 'NotAllowedError'; // …and later the browser locks it again
    const spokenBefore = env.synthFake.spoken.length;
    const blocked = hub.speak('pero', { lang: 'es' });
    await vi.advanceTimersByTimeAsync(50);
    expect((await failure(blocked)).hint).toBe(HINTS.gesture);
    // The device voice would be blocked the same way, so it is not tried.
    expect(env.synthFake.spoken).toHaveLength(spokenBefore);

    // The next tap unlocks again and the clip plays.
    env.audios[0]!.playError = null;
    env.gesture();
    const retry = hub.speak('pero', { lang: 'es' });
    await vi.advanceTimersByTimeAsync(50);
    await expect(retry).resolves.toBeUndefined();
  });

  it('prefetch and prefetchRecorded warm recordings and never generate anything', async () => {
    const { hub, assets, modelHub, env } = setupHub({ preset: OPENAI_PRESET, env: { voices: [] } });
    await hub.prefetch('pero', { lang: 'es', voice: 2 });
    await hub.prefetchRecorded(['pero', 'perro', 'gato', 'pero', '  '], {
      lang: 'es',
      voices: [0, 1],
    });
    expect(
      clipRequests(assets)
        .map((url) => url.replace(/\?.*$/, ''))
        .sort(),
    ).toEqual([
      '/audio/es/pero-0.mp3',
      '/audio/es/pero-1.mp3',
      '/audio/es/pero-2.mp3',
      '/audio/es/perro-0.mp3',
      '/audio/es/perro-2.mp3',
    ]);
    expect(modelHub.requests.filter((r) => r.path === '/audio/speech')).toHaveLength(0);
    expect(env.audios.flatMap((a) => a.plays)).toHaveLength(0);
  });

  it('lists the recorded provider first', () => {
    const { hub } = setupHub();
    expect(Object.keys(hub.providers)[0]).toBe('recordedTts');
    expect(hub.providers.recordedTts.id).toBe('recorded');
  });
});
