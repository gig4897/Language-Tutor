/**
 * Speaking with the device's own voices (`speechSynthesis`). Free, instant and offline for
 * local voices — the default wherever the device has a decent voice for the language.
 *
 * Quirks handled here:
 *  - voice lists load asynchronously (Chrome) and can arrive seconds late (Android);
 *  - Chrome cuts network voices off after ~15 s without firing `end` → speak sentence by sentence;
 *  - `end` occasionally never fires at all → a watchdog keeps the promise from hanging;
 *  - iOS stays silent until speech has been started once from a tap → `unlock()`;
 *  - `speak()` straight after `cancel()` is dropped by some engines → a short settle delay.
 */
import { SpeechError } from '@/contracts/speech';
import type { LangCode } from '@/contracts/languages';
import type { SpeakOptions, TtsProvider } from '@/contracts/speech';
import { chunkText } from './chunk';
import type { TextChunk } from './chunk';
import type { SpeechEnv, UtteranceLike, VoiceLike } from './env';
import { aborted, HINTS, quiet, throwIfAborted } from './errors';
import { onlyNetworkVoices, rankVoices, splitByQuality } from './voices';
import type { RankedVoice, VoiceQuality } from './voices';

export interface DeviceVoiceInfo {
  name: string;
  lang: string;
  voiceURI: string;
  local: boolean;
  quality: VoiceQuality;
  localeRank: number;
}

/** How long to wait for the voice list the first time it is needed. */
const VOICE_WAIT_MS = 1500;
const VOICE_WAIT_ANDROID_MS = 3000;
const VOICE_POLL_MS = 100;
/** Pause between `cancel()` and the next `speak()`. */
const CANCEL_SETTLE_MS = 60;
/** How long the silent unlock utterance may take before we stop waiting for it. */
const UNLOCK_TIMEOUT_MS = 1500;
/** If nothing has started by then, the engine swallowed the utterance (locked audio, dead network voice). */
const START_TIMEOUT_MS = 5000;

/** Rough speaking time per character at rate 1, for the watchdog and chunk sizes. */
function msPerChar(lang: LangCode): number {
  return lang === 'zh' ? 300 : 90;
}

/** Longest chunk that stays well inside Chrome's ~15 s limit for network voices. */
export function deviceChunkLimit(lang: LangCode, rate: number, local: boolean): number {
  if (local) return 800;
  const base = lang === 'zh' ? 40 : 150;
  return Math.max(12, Math.floor(base * Math.min(1, rate)));
}

function clampRate(rate: number | undefined): number {
  if (rate === undefined || !Number.isFinite(rate)) return 1;
  return Math.min(2, Math.max(0.5, rate));
}

interface Run {
  cancelled: boolean;
  utterance: UtteranceLike | null;
  fail: (error: SpeechError) => void;
  timer: ReturnType<typeof setTimeout> | null;
  /** Last offset passed to onBoundary. */
  lastBoundary: number | null;
}

export class DeviceTts implements TtsProvider {
  readonly id = 'device';
  readonly label = 'Device voice';

  private waitedForVoices = false;
  private voiceWait: Promise<VoiceLike[]> | null = null;
  private run: Run | null = null;
  private generation = 0;
  private cancelledAt: number | null = null;
  private unlocking = false;
  private unlocked = false;
  private readonly listeners = new Set<() => void>();

  /**
   * `allowNetworkVoices` says whether the learner has agreed to network voices, which send the
   * spoken text to the browser's vendor. Without it they are never used.
   */
  constructor(
    private readonly env: SpeechEnv,
    private readonly options: { allowNetworkVoices?: () => boolean } = {},
  ) {
    env.synth?.addEventListener?.('voiceschanged', this.handleVoicesChanged);
  }

  private readonly handleVoicesChanged = (): void => {
    for (const listener of this.listeners) listener();
  };

  /** Fires when the device's voice list changes (late Android lists, newly installed voices). */
  onVoicesChanged(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    this.stop();
    this.env.synth?.removeEventListener?.('voiceschanged', this.handleVoicesChanged);
    this.listeners.clear();
  }

  /** The installed voices, waiting once for lists that load asynchronously. */
  private loadVoices(): Promise<VoiceLike[]> {
    const synth = this.env.synth;
    if (!synth) return Promise.resolve([]);
    const now = synth.getVoices();
    if (now.length > 0 || this.waitedForVoices) return Promise.resolve(now);
    this.voiceWait ??= new Promise<VoiceLike[]>((resolve) => {
      const limit = this.env.platform.android ? VOICE_WAIT_ANDROID_MS : VOICE_WAIT_MS;
      const finish = () => {
        clearInterval(poll);
        clearTimeout(timeout);
        synth.removeEventListener?.('voiceschanged', check);
        this.waitedForVoices = true;
        this.voiceWait = null;
        resolve(synth.getVoices());
      };
      const check = () => {
        if (synth.getVoices().length > 0) finish();
      };
      // Safari does not always fire voiceschanged, so poll as well.
      const poll = setInterval(check, VOICE_POLL_MS);
      const timeout = setTimeout(finish, limit);
      synth.addEventListener?.('voiceschanged', check);
    });
    return this.voiceWait;
  }

  private async ranked(lang: LangCode): Promise<RankedVoice[]> {
    return rankVoices(await this.loadVoices(), lang, {
      online: this.env.online(),
      network: this.options.allowNetworkVoices?.() === true,
    });
  }

  /**
   * True when the only voices this device lists for the language are network voices (and it is
   * online): speaking with them means sending the text to the browser's vendor, so the learner
   * has to be asked first.
   */
  async networkOnly(lang: LangCode): Promise<boolean> {
    return this.env.online() && onlyNetworkVoices(await this.loadVoices(), lang);
  }

  /** Device voices for the language, best first — for the lab page and diagnostics. */
  async listVoices(lang: LangCode): Promise<DeviceVoiceInfo[]> {
    return (await this.ranked(lang)).map((v) => ({
      name: v.voice.name,
      lang: v.voice.lang,
      voiceURI: v.voice.voiceURI,
      local: v.local,
      quality: v.quality,
      localeRank: v.localeRank,
    }));
  }

  /** How many voices are worth learning from, and how many robotic ones exist as a last resort. */
  async inspect(lang: LangCode): Promise<{ good: number; poor: number }> {
    const { good, poor } = splitByQuality(await this.ranked(lang));
    return { good: good.length, poor: poor.length };
  }

  async voices(lang: LangCode): Promise<number> {
    const { good, poor } = await this.inspect(lang);
    return good > 0 ? good : poor;
  }

  /**
   * Call from inside a tap or key press. iOS only lets speech start from a user gesture; one
   * silent utterance there unlocks it for the rest of the visit.
   */
  unlock(): void {
    const { synth, createUtterance } = this.env;
    if (!synth || !createUtterance || this.unlocked || this.unlocking) return;
    // Real speech is already under way; its own start will mark us unlocked.
    if (this.run) return;
    try {
      // Anything else in the queue is stale (an earlier unlock the engine ignored).
      if (synth.speaking || synth.pending) this.cancelEngine();
      const utterance = createUtterance(' ');
      utterance.volume = 0;
      this.unlocking = true;
      const finish = (worked: boolean) => {
        clearTimeout(timeout);
        this.unlocking = false;
        if (worked) this.unlocked = true;
      };
      // If the engine reports nothing at all, stop treating the queue as ours.
      const timeout = setTimeout(() => finish(false), UNLOCK_TIMEOUT_MS);
      utterance.onend = () => finish(true);
      utterance.onerror = () => finish(false);
      synth.speak(utterance);
    } catch {
      this.unlocking = false;
    }
  }

  /** Forget a previous unlock (the browser refused to speak again), so the next tap redoes it. */
  relock(): void {
    this.unlocked = false;
    this.unlocking = false;
  }

  stop(): void {
    // Also drops any speak() that is still waiting for the voice list.
    this.generation += 1;
    this.cancelRun();
  }

  private cancelRun(): void {
    const run = this.run;
    const synth = this.env.synth;
    if (run) {
      this.endRun(run);
      run.fail(aborted());
    }
    // The silent unlock utterance is left alone unless our own speech is queued behind it.
    if (synth && (synth.speaking || synth.pending) && (run || !this.unlocking)) this.cancelEngine();
  }

  private cancelEngine(): void {
    try {
      this.env.synth?.cancel();
    } catch {
      /* nothing to cancel */
    }
    this.cancelledAt = this.env.now();
  }

  private endRun(run: Run): void {
    run.cancelled = true;
    if (run.timer) clearTimeout(run.timer);
    run.timer = null;
    if (run.utterance) {
      run.utterance.onstart = null;
      run.utterance.onend = null;
      run.utterance.onerror = null;
      run.utterance.onboundary = null;
      run.utterance = null;
    }
    if (this.run === run) this.run = null;
  }

  speak(text: string, options: SpeakOptions): Promise<void> {
    return quiet(this.speakNow(text, options));
  }

  private async speakNow(text: string, options: SpeakOptions): Promise<void> {
    const { synth, createUtterance } = this.env;
    const { lang, signal } = options;
    throwIfAborted(signal);
    if (!synth || !createUtterance) {
      throw new SpeechError(
        'no-voice',
        'Speech synthesis is not available in this browser.',
        HINTS.noVoice(lang),
      );
    }

    // The newest speak() wins: it takes over from a running one, and is itself dropped if
    // another speak() or stop() arrives while it is still getting ready.
    const generation = ++this.generation;
    const check = () => {
      if (generation !== this.generation) throw aborted();
      throwIfAborted(signal);
    };
    if (this.run) this.cancelRun();

    const { good, poor } = splitByQuality(await this.ranked(lang));
    check();
    const usable = good.length > 0 ? good : poor;
    if (usable.length === 0) {
      throw new SpeechError('no-voice', `No device voice for ${lang}.`, HINTS.noVoice(lang));
    }
    const index = Math.abs(Math.trunc(options.voice ?? 0)) % usable.length;
    const chosen = usable[index]!;
    const rate = clampRate(options.rate);
    const chunks = chunkText(text, deviceChunkLimit(lang, rate, chosen.local));
    if (chunks.length === 0) return;

    // Clear anything left in the queue (an earlier page load) — but not the silent unlock
    // utterance, which has to play for iOS to unlock.
    if (!this.unlocking && (synth.speaking || synth.pending)) this.cancelEngine();
    // Some engines drop a speak() that follows a cancel() too closely.
    const settleMs =
      this.cancelledAt === null ? 0 : CANCEL_SETTLE_MS - (this.env.now() - this.cancelledAt);
    if (settleMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, settleMs));
      check();
    }

    let fail!: (error: SpeechError) => void;
    const failed = new Promise<never>((_, reject) => {
      fail = reject;
    });
    quiet(failed);
    const run: Run = { cancelled: false, utterance: null, fail, timer: null, lastBoundary: null };
    this.run = run;

    const onAbort = () => {
      if (this.run === run) this.cancelRun();
      else run.fail(aborted());
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      for (const chunk of chunks) {
        if (run.cancelled) throw aborted();
        await Promise.race([this.speakChunk(run, chunk, chosen.voice, rate, options), failed]);
      }
    } finally {
      signal?.removeEventListener('abort', onAbort);
      this.endRun(run);
    }
  }

  private speakChunk(
    run: Run,
    chunk: TextChunk,
    voice: VoiceLike,
    rate: number,
    options: SpeakOptions,
  ): Promise<void> {
    const synth = this.env.synth!;
    const { lang, onBoundary } = options;
    return new Promise<void>((resolve, reject) => {
      const utterance = this.env.createUtterance!(chunk.text);
      // Held on the run so the engine's events are not lost to garbage collection (Chrome).
      run.utterance = utterance;
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.rate = rate;
      utterance.pitch = 1;
      utterance.volume = 1;

      const settle = (finish: () => void) => {
        if (run.timer) clearTimeout(run.timer);
        run.timer = null;
        if (run.utterance === utterance) run.utterance = null;
        utterance.onstart = utterance.onend = utterance.onerror = utterance.onboundary = null;
        finish();
      };
      const expectedMs = (chunk.text.length * msPerChar(lang)) / rate;

      const giveUp = () => this.cancelEngine();
      // `end` sometimes never arrives; assume the audio finished rather than hang the lesson.
      const armEndWatchdog = () => {
        if (run.timer) clearTimeout(run.timer);
        run.timer = setTimeout(
          () => {
            settle(() => {
              giveUp();
              resolve();
            });
          },
          expectedMs * 2.5 + 4000,
        );
      };

      // Report each position once. The start of every chunk is always reported, so callers
      // can tell "playing" from "loading" even with voices that send no word boundaries.
      const report = (index: number) => {
        if (!onBoundary || index === run.lastBoundary) return;
        run.lastBoundary = index;
        onBoundary(index);
      };
      utterance.onstart = () => {
        this.unlocked = true;
        armEndWatchdog();
        report(chunk.start);
      };
      utterance.onboundary = (event) => {
        if (event.name !== undefined && event.name !== 'word') return;
        report(chunk.start + event.charIndex);
      };
      utterance.onend = () => settle(resolve);
      utterance.onerror = (event) => {
        const code = event.error ?? 'unknown';
        settle(() => reject(synthesisError(code, lang, this.env.platform.ios)));
      };

      run.timer = setTimeout(() => {
        // No `start` yet. If the engine says it is speaking, trust it (some never report the
        // start); otherwise the utterance was swallowed: locked audio on iOS, or a dead voice.
        if (synth.speaking) {
          armEndWatchdog();
          return;
        }
        settle(() => {
          giveUp();
          const locked = this.env.platform.engine === 'webkit' && !this.unlocked;
          reject(
            locked
              ? new SpeechError('unknown', 'Speech is waiting for a tap.', HINTS.gesture)
              : new SpeechError('no-voice', 'The device voice did not start.', HINTS.noVoice(lang)),
          );
        });
      }, START_TIMEOUT_MS);

      try {
        // Chrome can be left paused by an earlier page; a paused queue never speaks.
        if (synth.paused) synth.resume();
        synth.speak(utterance);
      } catch (error) {
        settle(() =>
          reject(
            new SpeechError('unknown', error instanceof Error ? error.message : 'Speech failed.'),
          ),
        );
      }
    });
  }
}

function synthesisError(code: string, lang: LangCode, ios: boolean): SpeechError {
  switch (code) {
    case 'canceled':
    case 'interrupted':
      return aborted();
    case 'not-allowed':
      return new SpeechError(
        'unknown',
        'Speech was blocked until the page is tapped.',
        HINTS.gesture,
      );
    case 'network':
      return new SpeechError('network', 'The voice needs a connection.', HINTS.network);
    case 'language-unavailable':
    case 'voice-unavailable':
    case 'synthesis-unavailable':
      return new SpeechError(
        'no-voice',
        `The device voice is unavailable (${code}).`,
        HINTS.noVoice(lang),
      );
    default:
      return new SpeechError(
        'unknown',
        `Speech failed (${code}).`,
        ios ? HINTS.gesture : undefined,
      );
  }
}

export function createDeviceTts(
  env: SpeechEnv,
  options: { allowNetworkVoices?: () => boolean } = {},
): DeviceTts {
  return new DeviceTts(env, options);
}
