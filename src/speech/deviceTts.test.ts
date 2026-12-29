import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpeechError } from '@/contracts/speech';
import { DeviceTts, deviceChunkLimit } from './deviceTts';
import { HINTS } from './errors';
import { fakeEnv, PLATFORMS, voice } from './testing/fakes';

const paulina = voice('Paulina', 'es-MX', { voiceURI: 'com.apple.voice.compact.es-MX.Paulina' });
const paulinaEnhanced = voice('Paulina (Enhanced)', 'es-MX', {
  voiceURI: 'com.apple.voice.enhanced.es-MX.Paulina',
});
const monica = voice('Mónica', 'es-ES');
const googleEs = voice('Google español de Estados Unidos', 'es-US', { localService: false });
const tingting = voice('Tingting', 'zh-CN');
/** The learner has agreed to network voices (see the privacy tests at the end). */
const AGREED = { allowNetworkVoices: () => true };

/** Rejections we expect: read the code without tripping unhandled-rejection checks. */
async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return 'resolved';
  } catch (error) {
    return error instanceof SpeechError ? error.code : `not a SpeechError: ${String(error)}`;
  }
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('DeviceTts voices', () => {
  it('counts the distinct voices for a language', async () => {
    const env = fakeEnv({ voices: [paulina, paulinaEnhanced, monica, tingting] });
    const tts = new DeviceTts(env);
    expect(await tts.voices('es')).toBe(3);
    expect(await tts.voices('zh')).toBe(1);
    expect(await tts.voices('bn')).toBe(0);
    expect((await tts.listVoices('es')).map((v) => v.name)).toEqual([
      'Paulina (Enhanced)',
      'Paulina',
      'Mónica',
    ]);
  });

  it('waits for a voice list that loads asynchronously', async () => {
    const env = fakeEnv();
    const tts = new DeviceTts(env);
    const count = tts.voices('es');
    await vi.advanceTimersByTimeAsync(300);
    env.synthFake.setVoices([paulina]); // fires voiceschanged
    expect(await count).toBe(1);
  });

  it('polls for browsers that never fire voiceschanged', async () => {
    const env = fakeEnv();
    const tts = new DeviceTts(env);
    const count = tts.voices('es');
    await vi.advanceTimersByTimeAsync(200);
    env.synthFake.setVoices([paulina], false); // silently
    await vi.advanceTimersByTimeAsync(150);
    expect(await count).toBe(1);
  });

  it('gives up waiting after a while, then picks up a list that arrives late (Android)', async () => {
    const env = fakeEnv({ platform: PLATFORMS.androidChrome });
    const tts = new DeviceTts(env);
    const changes = vi.fn();
    tts.onVoicesChanged(changes);

    const first = tts.voices('hi');
    await vi.advanceTimersByTimeAsync(1600);
    let settled = false;
    void first.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false); // Android gets a longer wait than desktop
    await vi.advanceTimersByTimeAsync(1500);
    expect(await first).toBe(0);

    // Later calls answer at once instead of waiting again…
    expect(await tts.voices('hi')).toBe(0);
    // …and see the voices as soon as they exist.
    env.synthFake.setVoices([voice('hi-in-x-hia-local', 'hi_IN')]);
    expect(changes).toHaveBeenCalledTimes(1);
    expect(await tts.voices('hi')).toBe(1);
  });

  it('reports robotic voices separately and only counts them when nothing better exists', async () => {
    const env = fakeEnv({
      voices: [voice('espeak bn', 'bn'), voice('Lekha', 'hi-IN'), voice('espeak hi', 'hi')],
    });
    const tts = new DeviceTts(env);
    expect(await tts.inspect('bn')).toEqual({ good: 0, poor: 1 });
    expect(await tts.voices('bn')).toBe(1);
    expect(await tts.inspect('hi')).toEqual({ good: 1, poor: 1 });
    expect(await tts.voices('hi')).toBe(1);
  });

  it('says it cannot speak when the browser has no speech synthesis', async () => {
    const tts = new DeviceTts(fakeEnv({ without: ['synth'] }));
    expect(await tts.voices('es')).toBe(0);
    expect(await codeOf(tts.speak('hola', { lang: 'es' }))).toBe('no-voice');
  });
});

describe('DeviceTts speaking', () => {
  it('speaks with the best voice, at the requested rate, and resolves when it ends', async () => {
    const env = fakeEnv({ voices: [monica, paulina, paulinaEnhanced] });
    const tts = new DeviceTts(env);
    let done = false;
    void tts.speak('Hola, ¿qué tal?', { lang: 'es', rate: 0.8 }).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(1);
    const [utterance] = env.synthFake.spoken;
    expect(utterance).toMatchObject({
      text: 'Hola, ¿qué tal?',
      rate: 0.8,
      lang: 'es-MX',
      volume: 1,
    });
    expect(utterance?.voice?.name).toBe('Paulina (Enhanced)');
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(500);
    expect(done).toBe(true);
  });

  it('maps the voice index onto the ranked voices, wrapping around', async () => {
    const env = fakeEnv({ voices: [monica, paulina, paulinaEnhanced] });
    const tts = new DeviceTts(env);
    const used: Array<string | undefined> = [];
    for (const index of [0, 1, 2, 3, 4]) {
      const speaking = tts.speak('hola', { lang: 'es', voice: index });
      await vi.advanceTimersByTimeAsync(200);
      await speaking;
      used.push(env.synthFake.spoken.at(-1)?.voice?.name);
    }
    expect(used).toEqual([
      'Paulina (Enhanced)',
      'Paulina',
      'Mónica',
      'Paulina (Enhanced)',
      'Paulina',
    ]);
  });

  it('keeps the rate within what engines handle', async () => {
    const env = fakeEnv({ voices: [paulina] });
    const tts = new DeviceTts(env);
    for (const [asked, expected] of [
      [0.1, 0.5],
      [5, 2],
      [Number.NaN, 1],
    ] as const) {
      const speaking = tts.speak('hola', { lang: 'es', rate: asked });
      await vi.advanceTimersByTimeAsync(200);
      await speaking;
      expect(env.synthFake.spoken.at(-1)?.rate).toBe(expected);
    }
  });

  it('speaks long text sentence by sentence with a network voice (Chrome cuts long utterances)', async () => {
    const env = fakeEnv({ voices: [googleEs] });
    const tts = new DeviceTts(env, AGREED);
    const sentence = 'Esta es una frase bastante larga para una voz de red en Chrome. ';
    const text = sentence.repeat(5).trim();
    expect(text.length).toBeGreaterThan(deviceChunkLimit('es', 1, false));

    let done = false;
    void tts.speak(text, { lang: 'es' }).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(1);
    // One utterance at a time: the second is only queued when the first has ended.
    expect(env.synthFake.spoken).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(done).toBe(true);
    expect(env.synthFake.spoken.length).toBeGreaterThanOrEqual(3);
    for (const utterance of env.synthFake.spoken) {
      expect(utterance.text.length).toBeLessThanOrEqual(deviceChunkLimit('es', 1, false));
      expect(utterance.text.endsWith('.')).toBe(true);
    }
    expect(env.synthFake.texts.join(' ')).toBe(text);
  });

  it('uses smaller chunks for Chinese and for slower speech, and leaves local voices whole', () => {
    expect(deviceChunkLimit('zh', 1, false)).toBeLessThan(deviceChunkLimit('es', 1, false));
    expect(deviceChunkLimit('es', 0.6, false)).toBeLessThan(deviceChunkLimit('es', 1, false));
    expect(deviceChunkLimit('es', 1, true)).toBeGreaterThan(500);
  });

  it('reports word boundaries as offsets in the whole text, across chunks', async () => {
    const env = fakeEnv({ voices: [googleEs] });
    env.synthFake.mode = 'manual';
    const tts = new DeviceTts(env, AGREED);
    const first =
      'Primera frase que es suficientemente larga para llenar por sí sola un trozo entero de texto hablado por la voz de red del navegador Chrome. ';
    expect(first.length).toBeLessThanOrEqual(deviceChunkLimit('es', 1, false));
    const second = 'Segunda frase corta.';
    const text = first + second;
    const offsets: number[] = [];
    let done = false;
    void tts.speak(text, { lang: 'es', onBoundary: (index) => offsets.push(index) }).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(1);

    const one = env.synthFake.spoken[0]!;
    env.synthFake.start(one);
    env.synthFake.boundary(one, 0);
    env.synthFake.boundary(one, 8);
    env.synthFake.boundary(one, 3, 'sentence'); // only word boundaries are reported
    env.synthFake.end(one);
    await vi.advanceTimersByTimeAsync(1);

    const two = env.synthFake.spoken[1]!;
    expect(two.text).toBe(second);
    env.synthFake.start(two);
    env.synthFake.boundary(two, 0);
    env.synthFake.boundary(two, 8);
    env.synthFake.end(two);
    await vi.advanceTimersByTimeAsync(1);

    expect(done).toBe(true);
    // Each position once: the chunk start (from `start`), then the words.
    expect(offsets).toEqual([0, 8, first.length, first.length + 8]);
    expect(text.slice(first.length + 8).startsWith('frase corta')).toBe(true);
  });

  it('reports the start even for voices that send no word boundaries', async () => {
    const env = fakeEnv({ voices: [googleEs] });
    const tts = new DeviceTts(env, AGREED);
    const offsets: number[] = [];
    const speaking = tts.speak('Hola. Adiós.', { lang: 'es', onBoundary: (i) => offsets.push(i) });
    await vi.advanceTimersByTimeAsync(1);
    expect(offsets).toEqual([0]);
    await vi.advanceTimersByTimeAsync(500);
    await speaking;
    expect(offsets).toEqual([0]);
  });

  it('stop() cancels the engine and rejects the speak as aborted', async () => {
    const env = fakeEnv({ voices: [paulina] });
    const tts = new DeviceTts(env);
    const speaking = codeOf(tts.speak('Una frase que tarda un rato en decirse.', { lang: 'es' }));
    await vi.advanceTimersByTimeAsync(20);
    tts.stop();
    expect(await speaking).toBe('aborted');
    expect(env.synthFake.cancels).toBe(1);
    expect(env.synthFake.speaking).toBe(false);
  });

  it('honours an abort signal, before and during speech', async () => {
    const env = fakeEnv({ voices: [paulina] });
    const tts = new DeviceTts(env);

    const before = new AbortController();
    before.abort();
    expect(await codeOf(tts.speak('hola', { lang: 'es', signal: before.signal }))).toBe('aborted');
    expect(env.synthFake.spoken).toHaveLength(0);

    const during = new AbortController();
    const speaking = codeOf(
      tts.speak('Una frase que tarda un rato en decirse.', { lang: 'es', signal: during.signal }),
    );
    await vi.advanceTimersByTimeAsync(20);
    during.abort();
    expect(await speaking).toBe('aborted');
    expect(env.synthFake.cancels).toBe(1);
  });

  it('lets the newest speak() win and waits a moment after cancelling', async () => {
    const env = fakeEnv({ voices: [paulina] });
    const tts = new DeviceTts(env);
    const first = codeOf(tts.speak('Primera frase bastante larga.', { lang: 'es' }));
    await vi.advanceTimersByTimeAsync(20);
    const second = codeOf(tts.speak('Segunda.', { lang: 'es' }));
    expect(await first).toBe('aborted');
    await vi.advanceTimersByTimeAsync(10);
    expect(env.synthFake.texts).toEqual(['Primera frase bastante larga.']); // still settling
    await vi.advanceTimersByTimeAsync(60);
    expect(env.synthFake.texts).toEqual(['Primera frase bastante larga.', 'Segunda.']);
    await vi.advanceTimersByTimeAsync(200);
    expect(await second).toBe('resolved');
  });

  it('drops a speak() that was still waiting for voices when stop() was called', async () => {
    const env = fakeEnv();
    const tts = new DeviceTts(env);
    const speaking = codeOf(tts.speak('hola', { lang: 'es' }));
    tts.stop();
    env.synthFake.setVoices([paulina]);
    await vi.advanceTimersByTimeAsync(200);
    expect(await speaking).toBe('aborted');
    expect(env.synthFake.spoken).toHaveLength(0);
  });

  it('rejects with no-voice when the language has no device voice', async () => {
    const env = fakeEnv({ voices: [paulina] });
    const tts = new DeviceTts(env);
    const error = await tts.speak('নমস্কার', { lang: 'bn' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SpeechError);
    expect((error as SpeechError).code).toBe('no-voice');
    expect((error as SpeechError).hint).toBe(HINTS.noVoice('bn'));
  });

  it('does nothing for blank text', async () => {
    const env = fakeEnv({ voices: [paulina] });
    await expect(new DeviceTts(env).speak('   ', { lang: 'es' })).resolves.toBeUndefined();
    expect(env.synthFake.spoken).toHaveLength(0);
  });

  it('maps engine errors to speech errors', async () => {
    const env = fakeEnv({ voices: [paulina] });
    env.synthFake.mode = 'manual';
    const tts = new DeviceTts(env);
    const cases = [
      ['network', 'network'],
      ['voice-unavailable', 'no-voice'],
      ['synthesis-failed', 'unknown'],
      ['interrupted', 'aborted'],
    ] as const;
    for (const [engineError, code] of cases) {
      const speaking = codeOf(tts.speak('hola', { lang: 'es' }));
      await vi.advanceTimersByTimeAsync(1);
      env.synthFake.fail(env.synthFake.spoken.at(-1)!, engineError);
      expect(await speaking).toBe(code);
    }
  });
});

describe('DeviceTts watchdogs', () => {
  it('resolves if the engine starts but never reports the end', async () => {
    const env = fakeEnv({ voices: [paulina] });
    env.synthFake.mode = 'noEnd';
    const tts = new DeviceTts(env);
    let done = false;
    void tts.speak('hola amigo', { lang: 'es' }).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(4000);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(3000); // 10 chars × 90 ms × 2.5 + 4 s
    expect(done).toBe(true);
    expect(env.synthFake.cancels).toBe(1);
  });

  it('fails instead of hanging when the engine swallows the utterance', async () => {
    const env = fakeEnv({ voices: [paulina] });
    env.synthFake.mode = 'swallow';
    const tts = new DeviceTts(env);
    const speaking = tts.speak('hola', { lang: 'es' }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(5100);
    const error = (await speaking) as SpeechError;
    expect(error.code).toBe('no-voice');
  });

  it('asks for a tap when iOS has not been unlocked yet', async () => {
    const env = fakeEnv({ voices: [paulina], platform: PLATFORMS.iosStandalone });
    env.synthFake.mode = 'swallow';
    const tts = new DeviceTts(env);
    const speaking = tts.speak('hola', { lang: 'es' }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(5100);
    const error = (await speaking) as SpeechError;
    expect(error.hint).toBe(HINTS.gesture);
  });

  it('trusts an engine that says it is speaking even without a start event', async () => {
    const env = fakeEnv({ voices: [paulina] });
    env.synthFake.mode = 'manual';
    const tts = new DeviceTts(env);
    let outcome = 'pending';
    void codeOf(tts.speak('hola', { lang: 'es' })).then((code) => {
      outcome = code;
    });
    await vi.advanceTimersByTimeAsync(1);
    env.synthFake.speaking = true; // speaking, but onstart never fired
    await vi.advanceTimersByTimeAsync(5100);
    expect(outcome).toBe('pending');
    env.synthFake.end(env.synthFake.spoken[0]!);
    await vi.advanceTimersByTimeAsync(1);
    expect(outcome).toBe('resolved');
  });
});

describe('DeviceTts unlock (iOS needs speech to start from a tap)', () => {
  it('speaks one silent utterance, once', async () => {
    const env = fakeEnv({ voices: [paulina], platform: PLATFORMS.iosSafari });
    const tts = new DeviceTts(env);
    tts.unlock();
    expect(env.synthFake.spoken).toHaveLength(1);
    expect(env.synthFake.spoken[0]?.volume).toBe(0);
    await vi.advanceTimersByTimeAsync(50);
    tts.unlock();
    expect(env.synthFake.spoken).toHaveLength(1);
  });

  it('queues real speech behind the unlock utterance instead of cancelling it', async () => {
    const env = fakeEnv({ voices: [paulina], platform: PLATFORMS.iosSafari });
    env.synthFake.mode = 'manual';
    const tts = new DeviceTts(env);
    tts.unlock();
    tts.stop(); // e.g. the hub clearing the way for a new sentence
    const speaking = codeOf(tts.speak('hola', { lang: 'es' }));
    await vi.advanceTimersByTimeAsync(1);
    expect(env.synthFake.cancels).toBe(0);
    expect(env.synthFake.spoken.map((u) => u.volume)).toEqual([0, 1]);
    env.synthFake.end(env.synthFake.spoken[0]!);
    env.synthFake.start(env.synthFake.spoken[1]!);
    env.synthFake.end(env.synthFake.spoken[1]!);
    expect(await speaking).toBe('resolved');
  });

  it('tries again on a later tap if the unlock utterance was refused or ignored', async () => {
    const env = fakeEnv({ voices: [paulina], platform: PLATFORMS.iosSafari });
    env.synthFake.mode = 'manual';
    const tts = new DeviceTts(env);
    tts.unlock();
    env.synthFake.fail(env.synthFake.spoken[0]!, 'not-allowed');
    tts.unlock();
    expect(env.synthFake.spoken).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1600); // the engine never answers
    tts.unlock();
    expect(env.synthFake.spoken).toHaveLength(3);
  });

  it('counts real speech started from a tap as the unlock', async () => {
    const env = fakeEnv({ voices: [paulina], platform: PLATFORMS.iosSafari });
    const tts = new DeviceTts(env);
    const speaking = tts.speak('hola', { lang: 'es' });
    await vi.advanceTimersByTimeAsync(10);
    tts.unlock();
    await vi.advanceTimersByTimeAsync(100);
    await speaking;
    tts.unlock();
    expect(env.synthFake.spoken.map((u) => u.volume)).toEqual([1]);
  });

  it('stops listening for voice changes when disposed', () => {
    const env = fakeEnv({ voices: [paulina] });
    const tts = new DeviceTts(env);
    expect(env.synthFake.listenerCount).toBe(1);
    tts.dispose();
    expect(env.synthFake.listenerCount).toBe(0);
  });
});

describe("DeviceTts and the learner's privacy", () => {
  it('never speaks with a network voice the learner has not agreed to', async () => {
    const env = fakeEnv({ voices: [googleEs] });
    let agreed = false;
    const tts = new DeviceTts(env, { allowNetworkVoices: () => agreed });
    expect(await tts.voices('es')).toBe(0);
    expect(await tts.networkOnly('es')).toBe(true);
    expect(await codeOf(tts.speak('hola', { lang: 'es' }))).toBe('no-voice');
    expect(env.synthFake.spoken).toHaveLength(0);

    agreed = true;
    expect(await tts.voices('es')).toBe(1);
    void tts.speak('hola', { lang: 'es' });
    await vi.advanceTimersByTimeAsync(500);
    expect(env.synthFake.spoken.at(-1)?.voice?.name).toBe(googleEs.name);
  });

  it('denies by default when nobody says whether the learner agreed', async () => {
    const env = fakeEnv({ voices: [googleEs] });
    expect(await new DeviceTts(env).voices('es')).toBe(0);
    expect(await codeOf(new DeviceTts(env).speak('hola', { lang: 'es' }))).toBe('no-voice');
    expect(env.synthFake.spoken).toHaveLength(0);
  });

  it('uses the local voice, and only the local voice, when the device has one — agreed or not', async () => {
    const env = fakeEnv({ voices: [googleEs, paulina] });
    const tts = new DeviceTts(env, AGREED);
    expect(await tts.networkOnly('es')).toBe(false);
    expect((await tts.listVoices('es')).map((v) => v.name)).toEqual([paulina.name]);
    // Every voice index lands on the local voice: a drill cannot reach the network one.
    for (const index of [0, 1, 2]) {
      void tts.speak('hola', { lang: 'es', voice: index });
      await vi.advanceTimersByTimeAsync(700);
      expect(env.synthFake.spoken).toHaveLength(index + 1);
      expect(env.synthFake.spoken.at(-1)?.voice?.name).toBe(paulina.name);
    }
  });

  it('treats a voice that does not say where it runs as a network voice', async () => {
    const unknown = {
      name: 'Mystery',
      lang: 'es-MX',
      voiceURI: 'mystery',
      default: false,
    } as never;
    const env = fakeEnv({ voices: [unknown] });
    expect(await new DeviceTts(env).voices('es')).toBe(0);
    expect(await new DeviceTts(env).networkOnly('es')).toBe(true);
  });

  it('has no question to ask when offline or when the language has no voice at all', async () => {
    const env = fakeEnv({ voices: [googleEs] });
    const tts = new DeviceTts(env, AGREED);
    expect(await tts.networkOnly('bn')).toBe(false);
    env.setOnline(false);
    expect(await tts.networkOnly('es')).toBe(false);
    expect(await tts.voices('es')).toBe(0);
  });
});
