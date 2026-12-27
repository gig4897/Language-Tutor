/**
 * One shared audio element for all generated speech.
 *
 * A single element matters on iOS: an element that has played once from a tap may be played
 * again later without one, so `unlock()` primes it with a moment of silence during the
 * learner's first gesture. Speed is applied here (pitch-preserving `playbackRate`), which is
 * why cached audio can be replayed slower or faster without asking the provider again.
 */
import { SpeechError } from '@/contracts/speech';
import type { AudioElementLike, SpeechEnv } from './env';
import { aborted, HINTS, quiet, throwIfAborted } from './errors';

/** 50 ms of 8-bit mono silence as a WAV file. */
function silentWav(): Blob {
  const samples = 400;
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) bytes[offset + i] = text.charCodeAt(i);
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + samples, true);
  ascii(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, 8000, true); // sample rate
  view.setUint32(28, 8000, true); // byte rate
  view.setUint16(32, 1, true); // block align
  view.setUint16(34, 8, true); // bits per sample
  ascii(36, 'data');
  view.setUint32(40, samples, true);
  bytes.fill(0x80, 44);
  return new Blob([bytes], { type: 'audio/wav' });
}

export interface PlayOptions {
  rate?: number;
  signal?: AbortSignal;
  /** Called once the audio is actually playing. */
  onStart?: () => void;
}

interface Playback {
  url: string;
  reject: (error: SpeechError) => void;
}

export class SharedAudioPlayer {
  private element: AudioElementLike | null = null;
  private current: Playback | null = null;
  private unlocked = false;

  constructor(private readonly env: SpeechEnv) {}

  get available(): boolean {
    return this.env.createAudio !== undefined;
  }

  private audio(): AudioElementLike {
    if (!this.element) {
      if (!this.env.createAudio)
        throw new SpeechError('unknown', 'Audio playback is not available.', HINTS.playback);
      this.element = this.env.createAudio();
    }
    return this.element;
  }

  /** Call from inside a tap or key press, before any generated audio needs to play. */
  unlock(): void {
    if (this.unlocked || this.current || !this.env.createAudio) return;
    try {
      const audio = this.audio();
      const url = this.env.createObjectURL(silentWav());
      audio.src = url;
      const release = () => {
        // Leave the element alone if real audio took it over in the meantime.
        if (!this.current) audio.pause();
        this.env.revokeObjectURL(url);
      };
      audio.play().then(
        () => {
          this.unlocked = true;
          release();
        },
        () => release(),
      );
    } catch {
      /* unlocking is best-effort */
    }
  }

  /** Forget a previous unlock (the browser refused to play again), so the next tap redoes it. */
  relock(): void {
    this.unlocked = false;
  }

  /** Plays the audio and resolves when it ends. Starting a new one stops the previous. */
  play(blob: Blob, options: PlayOptions = {}): Promise<void> {
    return quiet(this.playNow(blob, options));
  }

  private playNow(blob: Blob, options: PlayOptions): Promise<void> {
    const { signal } = options;
    return new Promise<void>((resolve, reject) => {
      throwIfAborted(signal);
      this.stop();
      const audio = this.audio();
      const url = this.env.createObjectURL(blob);
      const rate = Math.min(2, Math.max(0.5, options.rate ?? 1));
      const playback: Playback = { url, reject };

      const cleanup = () => {
        signal?.removeEventListener('abort', onAbort);
        if (this.current === playback) {
          this.current = null;
          audio.onended = null;
          audio.onerror = null;
        }
        this.env.revokeObjectURL(url);
      };
      const onAbort = () => {
        if (this.current === playback) this.stop();
      };
      playback.reject = (error) => {
        cleanup();
        reject(error);
      };

      this.current = playback;
      signal?.addEventListener('abort', onAbort, { once: true });
      audio.onended = () => {
        cleanup();
        resolve();
      };
      audio.onerror = () =>
        playback.reject(
          new SpeechError('unknown', 'The audio could not be played.', HINTS.playback),
        );
      audio.src = url;
      // Loading a new source resets playbackRate to the default, so set both.
      audio.defaultPlaybackRate = rate;
      audio.playbackRate = rate;
      if ('preservesPitch' in audio) audio.preservesPitch = true;

      audio.play().then(
        () => {
          this.unlocked = true;
          if (this.current !== playback) return;
          audio.playbackRate = rate;
          options.onStart?.();
        },
        (error: unknown) => {
          if (this.current !== playback) return; // already stopped or replaced
          const name = (error as { name?: unknown } | null)?.name;
          playback.reject(
            name === 'NotAllowedError'
              ? new SpeechError('unknown', 'Audio is waiting for a tap.', HINTS.gesture)
              : name === 'AbortError'
                ? aborted()
                : new SpeechError('unknown', 'The audio could not be played.', HINTS.playback),
          );
        },
      );
    });
  }

  stop(): void {
    const playback = this.current;
    if (!playback) return;
    this.current = null;
    const audio = this.element;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      try {
        audio.pause();
      } catch {
        /* ignore */
      }
    }
    playback.reject(aborted());
  }
}
