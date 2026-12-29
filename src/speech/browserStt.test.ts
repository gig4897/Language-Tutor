import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpeechError } from '@/contracts/speech';
import type { Transcript } from '@/contracts/speech';
import { BrowserStt, createBrowserStt } from './browserStt';

import { HINTS } from './errors';
import { fakeEnv, flush, PLATFORMS } from './testing/fakes';

/** The learner has agreed to the browser vendor's recognition (see the consent tests below). */
const AGREED = { allowVendor: () => true };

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

describe('BrowserStt availability', () => {
  it('is trusted on desktop and Android Chromium only', async () => {
    const yes = [PLATFORMS.desktopChrome, PLATFORMS.edge, PLATFORMS.androidChrome];
    const no = [
      PLATFORMS.iosSafari,
      PLATFORMS.iosStandalone,
      PLATFORMS.iosChrome,
      PLATFORMS.iPadDesktopMode,
      PLATFORMS.desktopSafari, // has webkitSpeechRecognition, but is not reliable enough
      PLATFORMS.brave,
      PLATFORMS.opera,
      PLATFORMS.androidWebView,
    ];
    for (const platform of yes)
      expect(await new BrowserStt(fakeEnv({ platform }), AGREED).available('es')).toBe(true);
    for (const platform of no)
      expect(await new BrowserStt(fakeEnv({ platform }), AGREED).available('es')).toBe(false);
  });

  it('is unavailable where the API does not exist (Firefox)', async () => {
    const env = fakeEnv({ platform: PLATFORMS.firefox, without: ['recognition'] });
    expect(await new BrowserStt(env, AGREED).available('es')).toBe(false);
    const error = await failure(new BrowserStt(env, AGREED).listen({ lang: 'es' }));
    expect(error.code).toBe('no-recognizer');
    expect(error.hint).toBe(HINTS.noRecognizer);
  });

  it('needs a connection, because Chromium recognises in the cloud', async () => {
    const env = fakeEnv();
    const stt = new BrowserStt(env, AGREED);
    env.setOnline(false);
    expect(await stt.available('es')).toBe(false);
  });
});

describe('BrowserStt listening (desktop)', () => {
  it('configures the recogniser for the taught variety', async () => {
    const env = fakeEnv();
    await new BrowserStt(env, AGREED).listen({ lang: 'pt' });
    expect(env.recognitions[0]).toMatchObject({
      lang: 'pt-BR',
      continuous: true,
      interimResults: true,
      maxAlternatives: 1,
      started: 1,
    });
  });

  it('streams interim text and resolves with the final transcript', async () => {
    const env = fakeEnv();
    const interim: string[] = [];
    const session = await new BrowserStt(env, AGREED).listen({
      lang: 'es',
      onInterim: (text) => interim.push(text),
    });
    const recognition = env.recognitions[0]!;
    recognition.result('hola', false);
    recognition.result('hola qué', false);
    recognition.result('Hola, ¿qué tal?', true, 0.92);
    recognition.result('muy', false);
    recognition.result('Muy bien.', true, 0.88);
    expect(interim).toEqual([
      'hola',
      'hola qué',
      'Hola, ¿qué tal?',
      'Hola, ¿qué tal? muy',
      'Hola, ¿qué tal? Muy bien.',
    ]);

    const transcript = await session.stop();
    expect(recognition.stops).toBe(1);
    expect(transcript.text).toBe('Hola, ¿qué tal? Muy bien.');
    expect(transcript.confidence).toBeCloseTo(0.9);
  });

  it('ends the turn after silenceMs without a new result — but not before the first one', async () => {
    const env = fakeEnv();
    const session = await new BrowserStt(env, AGREED).listen({ lang: 'es', silenceMs: 1000 });
    const recognition = env.recognitions[0]!;
    let transcript: Transcript | null = null;
    void session.done.then((t) => {
      transcript = t;
    });

    await vi.advanceTimersByTimeAsync(5000); // thinking
    expect(recognition.stops).toBe(0);
    recognition.result('buenos', false);
    await vi.advanceTimersByTimeAsync(800);
    recognition.result('buenos días', false); // resets the silence clock
    await vi.advanceTimersByTimeAsync(800);
    expect(recognition.stops).toBe(0);
    await vi.advanceTimersByTimeAsync(300);
    expect(recognition.stops).toBe(1);
    await flush();
    // The interim text is kept if the engine ends without finalising it.
    expect(transcript).toMatchObject({ text: 'buenos días' });
  });

  it('stops at maxMs', async () => {
    const env = fakeEnv();
    await new BrowserStt(env, AGREED).listen({ lang: 'es', maxMs: 2000 });
    await vi.advanceTimersByTimeAsync(2100);
    expect(env.recognitions[0]?.stops).toBe(1);
  });

  it('measures real levels and pauses alongside recognition', async () => {
    const env = fakeEnv();
    const levels: number[] = [];
    const session = await new BrowserStt(env, AGREED).listen({
      lang: 'es',
      silenceMs: 10_000,
      onLevel: (level) => levels.push(level),
    });
    await flush(); // onstart → microphone for the meter
    expect(env.streams).toHaveLength(1);
    const recognition = env.recognitions[0]!;

    env.graph.level = 0.2;
    await vi.advanceTimersByTimeAsync(1000);
    env.graph.level = 0.002;
    await vi.advanceTimersByTimeAsync(500);
    env.graph.level = 0.2;
    await vi.advanceTimersByTimeAsync(1000);
    env.graph.level = 0.002;
    recognition.result('uno dos tres', true);
    const transcript = await session.stop();

    expect(Math.max(...levels)).toBeGreaterThan(0.6);
    expect(transcript.durationMs).toBeGreaterThanOrEqual(2400);
    expect(transcript.durationMs).toBeLessThanOrEqual(2600);
    expect(transcript.pauseRatio).toBeGreaterThan(0.17);
    expect(env.streams[0]?.released).toBe(true);
    expect(levels.at(-1)).toBe(0);
  });

  it('resolves with an empty transcript when nothing was said', async () => {
    const env = fakeEnv();
    const session = await new BrowserStt(env, AGREED).listen({ lang: 'es' });
    const recognition = env.recognitions[0]!;
    recognition.error('no-speech');
    recognition.end();
    expect(await session.done).toMatchObject({ text: '', durationMs: 0 });
  });

  it('cancel() aborts the recogniser and rejects as aborted', async () => {
    const env = fakeEnv();
    const session = await new BrowserStt(env, AGREED).listen({ lang: 'es' });
    session.cancel();
    expect(env.recognitions[0]?.aborts).toBe(1);
    expect((await failure(session.done)).code).toBe('aborted');
  });

  it('honours an abort signal', async () => {
    const env = fakeEnv();
    const before = new AbortController();
    before.abort();
    expect(
      (await failure(new BrowserStt(env, AGREED).listen({ lang: 'es', signal: before.signal })))
        .code,
    ).toBe('aborted');
    expect(env.recognitions).toHaveLength(0);

    const during = new AbortController();
    const session = await new BrowserStt(env, AGREED).listen({ lang: 'es', signal: during.signal });
    during.abort();
    expect((await failure(session.done)).code).toBe('aborted');
  });

  it('does not hang if the engine never reports the end after stop()', async () => {
    const env = fakeEnv();
    const session = await new BrowserStt(env, AGREED).listen({ lang: 'es' });
    const recognition = env.recognitions[0]!;
    recognition.autoEnd = false;
    recognition.result('hola', true);
    const stopping = session.stop();
    await vi.advanceTimersByTimeAsync(2600);
    expect((await stopping).text).toBe('hola');
  });
});

describe('BrowserStt on Android', () => {
  it('runs one phrase at a time and lets the engine end the turn', async () => {
    const env = fakeEnv({ platform: PLATFORMS.androidChrome });
    const levels: number[] = [];
    const session = await new BrowserStt(env, AGREED).listen({
      lang: 'hi',
      silenceMs: 500,
      onLevel: (level) => levels.push(level),
    });
    await flush();
    const recognition = env.recognitions[0]!;
    expect(recognition).toMatchObject({ continuous: false, lang: 'hi-IN' });
    // The microphone cannot be shared with the recogniser there: no second capture.
    expect(env.streams).toHaveLength(0);

    recognition.result('नमस्ते', false);
    await vi.advanceTimersByTimeAsync(2000); // our silence timer does not apply
    expect(recognition.stops).toBe(0);
    recognition.result('नमस्ते आप कैसे हैं', true, 0);
    recognition.end();
    const transcript = await session.done;
    expect(transcript.text).toBe('नमस्ते आप कैसे हैं');
    expect(transcript.confidence).toBeUndefined(); // Android reports 0, which means "unknown"
    expect(transcript.pauseRatio).toBeUndefined();
    expect(levels).toContain(0.6); // the animation follows the results
  });
});

describe('BrowserStt errors', () => {
  it.each([
    ['not-allowed', 'mic-denied', HINTS.micDenied],
    ['audio-capture', 'mic-unavailable', HINTS.micUnavailable],
    ['network', 'network', HINTS.network],
    ['service-not-allowed', 'no-recognizer', HINTS.noRecognizer],
    ['language-not-supported', 'no-recognizer', HINTS.noRecognizer],
    ['bad-grammar', 'unknown', HINTS.noRecognizer],
  ] as const)('maps %s to %s', async (engineError, code, hint) => {
    const env = fakeEnv();
    const session = await new BrowserStt(env, AGREED).listen({ lang: 'bn' });
    env.recognitions[0]!.error(engineError);
    env.recognitions[0]!.end();
    const error = await failure(session.done);
    expect(error.code).toBe(code);
    expect(error.hint).toBe(hint);
  });

  it('stops offering recognition once the browser shows it has no service', async () => {
    const env = fakeEnv();
    const stt = createBrowserStt(env, AGREED);
    const changed = vi.fn();
    stt.onChange(changed);
    const session = await stt.listen({ lang: 'es' });
    env.recognitions[0]!.error('service-not-allowed');
    env.recognitions[0]!.end();
    await failure(session.done);
    expect(await stt.available('es')).toBe(false);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('gives up after two network failures in a row while online (e.g. Chromium without a service)', async () => {
    const env = fakeEnv();
    const stt = new BrowserStt(env, AGREED);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      expect(await stt.available('es')).toBe(true);
      const session = await stt.listen({ lang: 'es' });
      env.recognitions.at(-1)!.error('network');
      env.recognitions.at(-1)!.end();
      expect((await failure(session.done)).code).toBe('network');
    }
    expect(await stt.available('es')).toBe(false);
  });

  it('forgets a network failure once recognition works', async () => {
    const env = fakeEnv();
    const stt = new BrowserStt(env, AGREED);
    const failed = await stt.listen({ lang: 'es' });
    env.recognitions.at(-1)!.error('network');
    env.recognitions.at(-1)!.end();
    await failure(failed.done);

    const worked = await stt.listen({ lang: 'es' });
    env.recognitions.at(-1)!.result('hola', true);
    await worked.stop();

    const failedAgain = await stt.listen({ lang: 'es' });
    env.recognitions.at(-1)!.error('network');
    env.recognitions.at(-1)!.end();
    await failure(failedAgain.done);
    expect(await stt.available('es')).toBe(true);
  });

  it('marks only the one language when the recogniser does not support it', async () => {
    const env = fakeEnv();
    const stt = new BrowserStt(env, AGREED);
    const session = await stt.listen({ lang: 'bn' });
    env.recognitions[0]!.error('language-not-supported');
    env.recognitions[0]!.end();
    await failure(session.done);
    expect(await stt.available('bn')).toBe(false);
    expect(await stt.available('es')).toBe(true);
  });
});

describe("BrowserStt and the learner's privacy", () => {
  it("is not available, and never starts, until the learner agrees to the vendor's service", async () => {
    const env = fakeEnv();
    let agreed = false;
    const stt = new BrowserStt(env, { allowVendor: () => agreed });
    expect(await stt.route('es')).toBe('vendor');
    expect(await stt.vendorOnly('es')).toBe(true);
    expect(await stt.available('es')).toBe(false);
    expect((await failure(stt.listen({ lang: 'es' }))).code).toBe('no-recognizer');
    expect(env.recognitions).toHaveLength(0);

    agreed = true;
    expect(await stt.available('es')).toBe(true);
    const session = await stt.listen({ lang: 'es' });
    expect(env.recognitions).toHaveLength(1);
    expect(env.recognitions[0]!.processLocally).toBeUndefined();
    session.cancel();
  });

  it('denies by default: with no say on consent it counts as not agreed', async () => {
    const env = fakeEnv();
    expect(await new BrowserStt(env).available('es')).toBe(false);
    expect((await failure(new BrowserStt(env).listen({ lang: 'es' }))).code).toBe('no-recognizer');
    expect(env.recognitions).toHaveLength(0);
  });

  it('needs no agreement when the browser confirms on-device recognition, and holds it to that', async () => {
    const env = fakeEnv();
    const asked: string[] = [];
    env.recognitionOnDevice = async (tag) => {
      asked.push(tag);
      return tag === 'es-MX';
    };
    const stt = new BrowserStt(env, { allowVendor: () => false });
    expect(await stt.route('es')).toBe('on-device');
    expect(await stt.vendorOnly('es')).toBe(false);
    expect(await stt.available('es')).toBe(true);
    const session = await stt.listen({ lang: 'es' });
    expect(env.recognitions[0]!.processLocally).toBe(true);
    session.cancel();
    expect(asked).toContain('es-MX');

    // A language the browser cannot do locally is still the vendor's: no agreement, no listening.
    expect(await stt.route('fr')).toBe('vendor');
    expect(await stt.available('fr')).toBe(false);
  });

  it("on-device recognition keeps working offline; the vendor's does not", async () => {
    const env = fakeEnv();
    env.recognitionOnDevice = async () => true;
    env.setOnline(false);
    expect(await new BrowserStt(env).available('es')).toBe(true);
    const plain = fakeEnv();
    plain.setOnline(false);
    expect(await new BrowserStt(plain, AGREED).route('es')).toBeNull();
  });

  it("treats a browser that cannot answer, or answers with an error, as the vendor's service", async () => {
    const env = fakeEnv();
    env.recognitionOnDevice = async () => {
      throw new Error('not supported');
    };
    expect(await new BrowserStt(env).route('es')).toBe('vendor');
  });
});
