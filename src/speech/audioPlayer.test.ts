import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpeechError } from '@/contracts/speech';
import { SharedAudioPlayer } from './audioPlayer';
import { HINTS } from './errors';
import { fakeEnv, flush } from './testing/fakes';

const clip = () => new Blob([new Uint8Array(64)], { type: 'audio/mpeg' });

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

describe('SharedAudioPlayer', () => {
  it('plays every clip through one element and releases each URL', async () => {
    const env = fakeEnv();
    const player = new SharedAudioPlayer(env);
    for (let i = 0; i < 3; i += 1) {
      const playing = player.play(clip());
      await vi.advanceTimersByTimeAsync(30);
      await playing;
    }
    expect(env.audios).toHaveLength(1);
    expect(env.audios[0]?.plays).toEqual(['blob:fake/1', 'blob:fake/2', 'blob:fake/3']);
    expect(env.urls.revoked).toEqual(env.urls.created);
  });

  it('applies the rate at playback, pitch-preserved and clamped', async () => {
    const env = fakeEnv();
    const player = new SharedAudioPlayer(env);
    for (const [asked, expected] of [
      [0.75, 0.75],
      [0.1, 0.5],
      [9, 2],
      [undefined, 1],
    ] as const) {
      const playing = player.play(clip(), { rate: asked });
      await flush();
      expect(env.audios[0]).toMatchObject({
        playbackRate: expected,
        defaultPlaybackRate: expected,
        preservesPitch: true,
      });
      await vi.advanceTimersByTimeAsync(30);
      await playing;
    }
  });

  it('stop() pauses and rejects as aborted; a new play() replaces the current one', async () => {
    const env = fakeEnv();
    const player = new SharedAudioPlayer(env);
    const first = failure(player.play(clip()));
    await flush();
    player.stop();
    expect((await first).code).toBe('aborted');
    expect(env.audios[0]?.pauses).toBe(1);

    const second = failure(player.play(clip()));
    await flush();
    const third = player.play(clip());
    expect((await second).code).toBe('aborted');
    await vi.advanceTimersByTimeAsync(30);
    await third;
    player.stop(); // nothing playing: harmless
  });

  it('honours an abort signal', async () => {
    const env = fakeEnv();
    const player = new SharedAudioPlayer(env);
    const done = new AbortController();
    done.abort();
    expect((await failure(player.play(clip(), { signal: done.signal }))).code).toBe('aborted');
    expect(env.audios).toHaveLength(0);

    const control = new AbortController();
    const playing = failure(player.play(clip(), { signal: control.signal }));
    await flush();
    control.abort();
    expect((await playing).code).toBe('aborted');
  });

  it('asks for a tap when the browser refuses to play, and reports other failures plainly', async () => {
    const env = fakeEnv();
    const player = new SharedAudioPlayer(env);
    player.unlock();
    await flush();
    const audio = env.audios[0]!;

    audio.playError = 'NotAllowedError';
    expect((await failure(player.play(clip()))).hint).toBe(HINTS.gesture);

    audio.playError = 'NotSupportedError';
    expect((await failure(player.play(clip()))).hint).toBe(HINTS.playback);

    audio.playError = null;
    audio.autoEndMs = null;
    const broken = failure(player.play(clip()));
    await flush();
    audio.onerror?.();
    expect(await broken).toMatchObject({ code: 'unknown', hint: HINTS.playback });
  });

  it('unlock() plays a moment of silence once and never interrupts real audio', async () => {
    const env = fakeEnv();
    const player = new SharedAudioPlayer(env);
    player.unlock();
    await flush();
    expect(env.audios[0]?.plays).toHaveLength(1);
    expect(env.audios[0]?.pauses).toBe(1); // the silent clip is stopped at once
    player.unlock();
    expect(env.audios[0]?.plays).toHaveLength(1);

    const fresh = new SharedAudioPlayer(fakeEnv());
    const playing = fresh.play(clip());
    fresh.unlock(); // something is already playing from a tap
    await vi.advanceTimersByTimeAsync(30);
    await playing;
  });

  it('reports that it cannot play where there is no audio element', async () => {
    const player = new SharedAudioPlayer(fakeEnv({ without: ['audio'] }));
    expect(player.available).toBe(false);
    player.unlock();
    expect((await failure(player.play(clip()))).code).toBe('unknown');
  });
});
