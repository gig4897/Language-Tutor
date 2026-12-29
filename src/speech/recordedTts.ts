/**
 * Speaking with pre-recorded clips (public/audio/<lang>/, built by scripts/audio).
 *
 * The fixed lesson material — sound pairs, script examples, set phrases, checkpoint sentences —
 * ships as short MP3 files in several voices, so the listening drills work on a device with no
 * voice for the language, and in more than one voice everywhere. A language's manifest maps
 * `audioKey(text)` to one file per recorded voice; it is fetched once and kept. No manifest, or
 * no entry for a text, simply means "not recorded": the hub then speaks the text the usual way.
 *
 * Clips are plain files from the app's own origin: playing one sends nothing about the learner
 * to anyone. They are fetched as blobs (plain GETs the service worker can cache) and played
 * through the hub's shared audio element, so speed, stop and the iOS tap-unlock behave exactly
 * as they do for a provider's audio.
 */
import { audioKey, PACK_PATHS } from '@/contracts/dict-key';
import { SpeechError } from '@/contracts/speech';
import type { LangCode } from '@/contracts/languages';
import type { SpeakOptions, TtsProvider } from '@/contracts/speech';
import { SharedAudioPlayer } from './audioPlayer';
import type { SpeechEnv } from './env';
import { aborted, HINTS, quiet, throwIfAborted, toSpeechError } from './errors';
import { Lru } from './lru';

/** How long the first `speak` of a language may wait for the manifest before moving on. */
const MANIFEST_TIMEOUT_MS = 4000;
/** After a manifest could not be reached, do not try again for this long. */
const MANIFEST_RETRY_MS = 30_000;

interface LoadedManifest {
  version: string;
  clips: Record<string, Array<string | null>>;
  /** The most voices any one clip was recorded in — what a perception drill can count on. */
  drillVoices: number;
}

export interface RecordedClip {
  lang: LangCode;
  file: string;
  url: string;
  /** Index of the recording voice in the manifest's voice list. */
  voice: number;
}

export interface RecordedTtsDeps {
  env: SpeechEnv;
  player: SharedAudioPlayer;
  /** Cache bounds: number of clips and total bytes. */
  cacheEntries?: number;
  cacheBytes?: number;
}

type AssetFetch = NonNullable<SpeechEnv['fetchAsset']>;

function readManifest(value: unknown): LoadedManifest | null {
  if (!value || typeof value !== 'object') return null;
  const { clips, version } = value as { clips?: unknown; version?: unknown };
  if (!clips || typeof clips !== 'object' || Array.isArray(clips)) return null;
  const kept: LoadedManifest['clips'] = {};
  let drillVoices = 0;
  for (const [key, files] of Object.entries(clips as Record<string, unknown>)) {
    if (!Array.isArray(files)) continue;
    // File names only: nothing that could point outside the language's own folder.
    const row = files.map((file) =>
      typeof file === 'string' && /^[\w.-]+$/.test(file) && !file.includes('..') ? file : null,
    );
    const count = row.filter(Boolean).length;
    if (count === 0) continue;
    kept[key] = row;
    if (count > drillVoices) drillVoices = count;
  }
  return { version: typeof version === 'string' ? version : '', clips: kept, drillVoices };
}

export class RecordedTts implements TtsProvider {
  readonly id = 'recorded';
  readonly label = 'Recorded voice';

  private readonly manifests = new Map<LangCode, Promise<LoadedManifest | null>>();
  private readonly retryAfter = new Map<LangCode, number>();
  private readonly cache: Lru<Blob>;
  private readonly inFlight = new Map<string, Promise<Blob>>();
  private active: AbortController | null = null;

  constructor(private readonly deps: RecordedTtsDeps) {
    this.cache = new Lru<Blob>(
      deps.cacheEntries ?? 96,
      deps.cacheBytes ?? 6 * 1024 * 1024,
      (blob) => blob.size,
    );
  }

  private get enabled(): boolean {
    return this.deps.env.fetchAsset !== undefined && this.deps.player.available;
  }

  /** The language's manifest, or null when there are no recordings (or they cannot be reached now). */
  private manifest(lang: LangCode): Promise<LoadedManifest | null> {
    if (!this.enabled) return Promise.resolve(null);
    const known = this.manifests.get(lang);
    if (known) return known;
    const { env } = this.deps;
    if ((this.retryAfter.get(lang) ?? 0) > env.now()) return Promise.resolve(null);

    const forget = () => {
      // Unreachable, not absent: try again later rather than deciding there are no recordings.
      this.manifests.delete(lang);
      this.retryAfter.set(lang, env.now() + MANIFEST_RETRY_MS);
    };
    const load = (async (): Promise<LoadedManifest | null> => {
      let response: Response;
      try {
        response = await (env.fetchAsset as AssetFetch)(PACK_PATHS.audioManifest(lang));
      } catch {
        forget();
        return null;
      }
      if (!response.ok) {
        if (response.status >= 500 || response.status === 429) forget();
        return null;
      }
      try {
        // A static host's single-page fallback answers a missing file with the app's HTML:
        // anything that is not a manifest means "no recordings".
        return readManifest(await response.json());
      } catch {
        return null;
      }
    })();
    const bounded = new Promise<LoadedManifest | null>((resolve) => {
      const timer = setTimeout(() => {
        if (this.manifests.get(lang) === bounded) forget();
        resolve(null);
      }, MANIFEST_TIMEOUT_MS);
      void load.then((manifest) => {
        clearTimeout(timer);
        resolve(manifest);
      });
    });
    this.manifests.set(lang, bounded);
    return bounded;
  }

  /** Voices a perception drill can use from the recordings (0 = nothing recorded). */
  async voices(lang: LangCode): Promise<number> {
    return (await this.manifest(lang))?.drillVoices ?? 0;
  }

  /**
   * The clip for a text in the requested voice, or null if it was not recorded. The voice index
   * wraps round the voices that recorded this particular clip.
   */
  async find(text: string, lang: LangCode, voice = 0): Promise<RecordedClip | null> {
    const manifest = await this.manifest(lang);
    if (!manifest) return null;
    const files = manifest.clips[audioKey(text)];
    if (!files) return null;
    const recorded = files.flatMap((file, index) => (file ? [{ file, index }] : []));
    if (recorded.length === 0) return null;
    const pick = recorded[Math.abs(Math.trunc(voice) || 0) % recorded.length] as {
      file: string;
      index: number;
    };
    // The version rides along so a rebuilt clip is never answered from an old cache entry.
    const stamp = manifest.version ? `?v=${encodeURIComponent(manifest.version)}` : '';
    return {
      lang,
      file: pick.file,
      voice: pick.index,
      url: `${PACK_PATHS.audioClip(lang, pick.file)}${stamp}`,
    };
  }

  /** Number of clips currently held in memory (for tests and the lab page). */
  get cachedClips(): number {
    return this.cache.size;
  }

  stop(): void {
    this.active?.abort();
    this.active = null;
    this.deps.player.stop();
  }

  /** Speak a recorded text. Rejects with `no-voice` when the text was not recorded. */
  speak(text: string, options: SpeakOptions): Promise<void> {
    return quiet(
      (async () => {
        throwIfAborted(options.signal);
        const clip = await this.find(text, options.lang, options.voice);
        throwIfAborted(options.signal);
        if (!clip)
          throw new SpeechError(
            'no-voice',
            'This text has no recording.',
            HINTS.noVoice(options.lang),
          );
        await this.play(clip, options);
      })(),
    );
  }

  /** Play a clip found with `find`. */
  play(
    clip: RecordedClip,
    options: Pick<SpeakOptions, 'rate' | 'signal' | 'onBoundary'> = {},
  ): Promise<void> {
    return quiet(this.playNow(clip, options));
  }

  private async playNow(
    clip: RecordedClip,
    options: Pick<SpeakOptions, 'rate' | 'signal' | 'onBoundary'>,
  ): Promise<void> {
    const { signal } = options;
    throwIfAborted(signal);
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
      const blob = await untilAborted(this.audioFor(clip), control.signal);
      await this.deps.player.play(blob, {
        rate: options.rate,
        signal: control.signal,
        onStart: () => options.onBoundary?.(0),
      });
    } finally {
      signal?.removeEventListener('abort', onAbort);
      if (this.active === control) this.active = null;
    }
  }

  /** Fetch a clip ahead of time so it starts instantly. Resolves false if it was not recorded. */
  async prefetch(text: string, options: Pick<SpeakOptions, 'lang' | 'voice'>): Promise<boolean> {
    const clip = await this.find(text, options.lang, options.voice);
    if (!clip) return false;
    await this.audioFor(clip);
    return true;
  }

  private audioFor(clip: RecordedClip): Promise<Blob> {
    const cached = this.cache.get(clip.url);
    if (cached) return Promise.resolve(cached);
    const running = this.inFlight.get(clip.url);
    if (running) return running;
    const request = (async () => {
      try {
        const response = await (this.deps.env.fetchAsset as AssetFetch)(clip.url);
        if (!response.ok)
          throw new SpeechError(
            'unknown',
            `The recording could not be loaded (${response.status}).`,
            HINTS.playback,
          );
        let blob = await response.blob();
        // A missing file may come back as the app's HTML page from a single-page fallback.
        if (blob.size === 0 || /^text\/|json/.test(blob.type))
          throw new SpeechError('unknown', 'The recording is missing.', HINTS.playback);
        if (!blob.type.startsWith('audio/')) blob = new Blob([blob], { type: 'audio/mpeg' });
        this.cache.set(clip.url, blob);
        return blob;
      } catch (error) {
        throw toSpeechError(error);
      } finally {
        this.inFlight.delete(clip.url);
      }
    })();
    this.inFlight.set(clip.url, quiet(request));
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

/** A standalone recorded-audio player (the hub builds its own). */
export function createRecordedTts(deps: { env: SpeechEnv }): RecordedTts {
  return new RecordedTts({ env: deps.env, player: new SharedAudioPlayer(deps.env) });
}
