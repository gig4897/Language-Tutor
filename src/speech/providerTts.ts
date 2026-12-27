/**
 * Speaking with the connected provider's speech endpoint (OpenAI-compatible `/audio/speech`).
 *
 * Used when the device has no voice for the language (often Bengali and Hindi) or when a
 * perception drill needs more distinct voices than the device has. Generated audio is kept in
 * a small in-memory LRU so replays — at any speed — are instant and cost nothing.
 */
import { SpeechError } from '@/contracts/speech';
import type { LangCode } from '@/contracts/languages';
import type { ModelHub } from '@/contracts/model';
import type { SpeakOptions, TtsProvider } from '@/contracts/speech';
import { SharedAudioPlayer } from './audioPlayer';
import { chunkText } from './chunk';
import { EndpointSource } from './endpoint';
import type { Serving } from './endpoint';
import type { SpeechEnv } from './env';
import {
  aborted,
  HINTS,
  httpError,
  isNotServed,
  quiet,
  throwIfAborted,
  toSpeechError,
} from './errors';
import { Lru } from './lru';

/** Used when a preset names a speech model but no voices. */
const DEFAULT_VOICE = 'alloy';
/** OpenAI accepts 4096 characters per request; stay under it and split on sentences. */
const PROVIDER_CHUNK_LIMIT = 3600;

/** How to describe each taught variety to models that accept speaking instructions. */
const ACCENT: Record<LangCode, string> = {
  zh: 'Standard Mandarin Chinese (Putonghua)',
  hi: 'Standard Hindi',
  es: 'Latin American Spanish with a neutral Mexican accent',
  ar: 'Arabic with Egyptian pronunciation (formal text as Modern Standard Arabic)',
  fr: 'Metropolitan French',
  bn: 'Standard Colloquial Bengali',
  pt: 'Brazilian Portuguese',
};

/** Models known to take an `instructions` field; others are sent the plain request. */
function takesInstructions(model: string): boolean {
  return /^gpt-.*tts/i.test(model);
}

export interface SpeechRequestBody {
  model: string;
  input: string;
  voice: string;
  response_format: 'mp3';
  instructions?: string;
}

export function buildSpeechRequest(
  model: string,
  voice: string,
  lang: LangCode,
  text: string,
): SpeechRequestBody {
  const body: SpeechRequestBody = { model, input: text, voice, response_format: 'mp3' };
  if (takesInstructions(model)) {
    body.instructions = `The text is in ${ACCENT[lang]}. Read it exactly as written, in that language and accent, clearly and at a natural pace.`;
  }
  return body;
}

export interface ProviderTtsDeps {
  endpoints: EndpointSource;
  env: SpeechEnv;
  player: SharedAudioPlayer;
  /** Cache bounds: number of clips and total bytes. */
  cacheEntries?: number;
  cacheBytes?: number;
}

export class ProviderTts implements TtsProvider {
  readonly id = 'provider';

  private readonly cache: Lru<Blob>;
  private readonly inFlight = new Map<string, Promise<Blob>>();
  private active: AbortController | null = null;
  private presetName: string | null = null;

  constructor(private readonly deps: ProviderTtsDeps) {
    this.cache = new Lru<Blob>(
      deps.cacheEntries ?? 48,
      deps.cacheBytes ?? 12 * 1024 * 1024,
      (blob) => blob.size,
    );
  }

  get label(): string {
    return this.presetName ? `${this.presetName} voice` : 'Provider voice';
  }

  private async serving(lang: LangCode): Promise<Serving | null> {
    if (!this.deps.player.available) return null;
    const serving = await this.deps.endpoints.serving('tts', lang);
    if (!serving) return null;
    this.presetName = serving.endpoint.preset?.name ?? null;
    return serving.voices.length > 0 ? serving : { ...serving, voices: [DEFAULT_VOICE] };
  }

  async voices(lang: LangCode): Promise<number> {
    return (await this.serving(lang))?.voices.length ?? 0;
  }

  /** Number of clips currently cached (for tests and the lab page). */
  get cachedClips(): number {
    return this.cache.size;
  }

  clearCache(): void {
    this.cache.clear();
  }

  stop(): void {
    this.active?.abort();
    this.active = null;
    this.deps.player.stop();
  }

  speak(text: string, options: SpeakOptions): Promise<void> {
    return quiet(this.speakNow(text, options));
  }

  /** Generate (or find) the audio now so a later `speak` of the same text starts instantly. */
  prefetch(text: string, options: Pick<SpeakOptions, 'lang' | 'voice'>): Promise<void> {
    return quiet(
      (async () => {
        const serving = await this.serving(options.lang);
        if (!serving)
          throw new SpeechError(
            'no-voice',
            'No provider voice is connected.',
            HINTS.noVoice(options.lang),
          );
        for (const piece of chunkText(text, PROVIDER_CHUNK_LIMIT))
          await this.audioFor(serving, piece.text, options);
      })(),
    );
  }

  private async speakNow(text: string, options: SpeakOptions): Promise<void> {
    const { lang, signal } = options;
    throwIfAborted(signal);
    const pieces = chunkText(text, PROVIDER_CHUNK_LIMIT);
    if (pieces.length === 0) return;

    // The newest speak() wins.
    this.stop();
    const control = new AbortController();
    this.active = control;
    const onAbort = () => {
      control.abort();
      if (this.active === control) this.deps.player.stop();
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const serving = await this.serving(lang);
      if (control.signal.aborted) throw aborted();
      if (!serving)
        throw new SpeechError('no-voice', 'No provider voice is connected.', HINTS.noVoice(lang));
      for (const piece of pieces) {
        // The request itself is never cancelled: it is paid for, so let it finish and cache.
        const blob = await untilAborted(
          this.audioFor(serving, piece.text, options),
          control.signal,
        );
        await this.deps.player.play(blob, {
          rate: options.rate,
          signal: control.signal,
          // No word timings here, but the start of each piece tells the caller it is playing.
          onStart: () => options.onBoundary?.(piece.start),
        });
      }
    } finally {
      signal?.removeEventListener('abort', onAbort);
      if (this.active === control) this.active = null;
    }
  }

  private audioFor(
    serving: Serving,
    text: string,
    options: Pick<SpeakOptions, 'lang' | 'voice'>,
  ): Promise<Blob> {
    const { endpoint, model, voices } = serving;
    const voice = voices[Math.abs(Math.trunc(options.voice ?? 0)) % voices.length]!;
    const key = [endpoint.connection.id, model, voice, options.lang, text].join('\u0001');
    const cached = this.cache.get(key);
    if (cached) return Promise.resolve(cached);
    const running = this.inFlight.get(key);
    if (running) return running;

    const request = (async () => {
      try {
        const response = await endpoint.request('/audio/speech', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(buildSpeechRequest(model, voice, options.lang, text)),
        });
        if (!response.ok) {
          if (isNotServed(response.status))
            this.deps.endpoints.markNotServed('tts', endpoint.connection.id);
          // The key may have been replaced since we last asked the hub for the endpoint.
          if (response.status === 401 || response.status === 403) this.deps.endpoints.refresh();
          throw httpError(response.status, 'tts', options.lang);
        }
        let blob = await response.blob();
        if (blob.size === 0)
          throw new SpeechError('unknown', 'The provider returned no audio.', HINTS.playback);
        if (!blob.type.startsWith('audio/')) blob = new Blob([blob], { type: 'audio/mpeg' });
        this.cache.set(key, blob);
        return blob;
      } catch (error) {
        throw toSpeechError(error);
      } finally {
        this.inFlight.delete(key);
      }
    })();
    this.inFlight.set(key, quiet(request));
    return request;
  }
}

/** Resolves with the promise, or rejects as aborted the moment the signal fires. */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(aborted());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(aborted());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

/** A standalone provider-voice TTS bound to the hub's active connection. */
export function createProviderTts(deps: {
  modelHub: ModelHub;
  env: SpeechEnv;
  cacheEntries?: number;
  cacheBytes?: number;
}): ProviderTts {
  return new ProviderTts({
    endpoints: new EndpointSource(deps.modelHub, deps.env),
    env: deps.env,
    player: new SharedAudioPlayer(deps.env),
    cacheEntries: deps.cacheEntries,
    cacheBytes: deps.cacheBytes,
  });
}
