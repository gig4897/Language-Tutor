/**
 * The speech front door. The learner configures nothing: for each language the hub works out
 * what this device and the connected provider can do right now and picks the best of it.
 *
 * Speaking out
 *   - a pre-recorded clip when the text is part of the fixed lesson material (sound pairs,
 *     script examples, set phrases, checkpoint sentences): checked audio, in several voices,
 *     on every device, from the app's own files;
 *   - a good device voice when the language has one (free, instant, offline);
 *   - the provider's speech endpoint when it has none, or when a perception drill asks for a
 *     second voice and the device has only one;
 *   - a robotic device voice only when there is nothing else;
 *   - if the first choice fails, the other is tried before giving up.
 *
 * Listening in
 *   - record and transcribe with the provider (works in installed iOS web apps);
 *   - otherwise the browser's own recognition, where it can be trusted (desktop/Android Chromium);
 *   - otherwise nothing: `canListen` is false and the app offers typing. Speech never gates progress.
 *
 * Privacy: what the learner says and reads goes to the model they connected and nowhere else.
 * Two browser features would break that — network voices (the text goes to the browser's
 * vendor) and built-in recognition (the learner's audio does) — so neither is used until the
 * learner has agreed (`setVendorConsent`), and network voices are never used at all on a device
 * that has a voice of its own. While the question is open, `status` says `speakNeedsConsent` /
 * `listenNeedsConsent` and reports the route as unavailable. Recorded clips, local voices, the
 * learner's own provider and verified on-device recognition need no question.
 */
import { SpeechError } from '@/contracts/speech';
import type { LangCode } from '@/contracts/languages';
import type { ModelHub } from '@/contracts/model';
import type {
  ListeningSession,
  ListenOptions,
  SpeakOptions,
  SpeechHub,
  SpeechStatus,
  VendorSpeech,
} from '@/contracts/speech';
import { SharedAudioPlayer } from './audioPlayer';
import { BrowserStt } from './browserStt';
import { VendorConsent } from './consent';
import type { ConsentAnswer } from './consent';
import { DeviceTts } from './deviceTts';
import type { DeviceVoiceInfo } from './deviceTts';
import { EndpointSource } from './endpoint';
import { browserEnv } from './env';
import type { SpeechEnv } from './env';
import { aborted, HINTS, needsGesture, quiet, throwIfAborted, toSpeechError } from './errors';
import { primeIntelligibility } from './intelligibility';
import { ProviderTts } from './providerTts';
import { RecordedTts } from './recordedTts';
import { TranscribeStt } from './transcribeStt';

export interface SpeechHubDeps {
  modelHub: ModelHub;
  /** Browser APIs. Defaults to the real browser; tests pass fakes. */
  env?: SpeechEnv;
  /** Unlock audio on the learner's first tap (iOS needs it). Default true. */
  autoUnlock?: boolean;
}

export interface DetailedSpeechStatus extends SpeechStatus {
  /** 'poor' when the only voice available is a robotic last resort. */
  ttsQuality: 'good' | 'poor' | null;
  /**
   * Present when the language has pre-recorded clips: how many voices its drills were recorded
   * in. These count toward `voiceCount`, but not toward `canSpeak`, which is about speaking any
   * text: recordings cover the fixed lesson material only.
   */
  recordedVoices?: number;
}

export interface AppSpeechHub extends SpeechHub {
  status(lang: LangCode): Promise<DetailedSpeechStatus>;
  /** Fires when what speech can do may have changed: connection, voice list, connectivity. */
  subscribe(listener: () => void): () => void;
  /** Unlock audio from inside a tap handler (done automatically unless `autoUnlock` is off). */
  unlock(): void;
  /**
   * Fetch a recorded clip, or generate provider audio, ahead of time so it starts instantly.
   * A no-op for device voices.
   */
  prefetch(text: string, options: Pick<SpeakOptions, 'lang' | 'voice'>): Promise<void>;
  /**
   * Warm up the recorded clips for a list of texts (a drill's words, in each voice it will
   * use). Free and quiet: texts with no recording are skipped, and nothing is ever generated.
   */
  prefetchRecorded(
    texts: readonly string[],
    options: { lang: LangCode; voices?: readonly number[] },
  ): Promise<void>;
  /** The learner's answer about the browser vendor's speech services, kept on this device. */
  vendorConsent(kind: VendorSpeech): ConsentAnswer;
  /** Record the answer. Listeners of `subscribe` are told, since what speech can do changes. */
  setVendorConsent(kind: VendorSpeech, granted: boolean): void;
  /** The device's voices for a language, best first. */
  deviceVoices(lang: LangCode): Promise<DeviceVoiceInfo[]>;
  dispose(): void;
  readonly providers: {
    recordedTts: RecordedTts;
    deviceTts: DeviceTts;
    providerTts: ProviderTts;
    transcribeStt: TranscribeStt;
    browserStt: BrowserStt;
  };
}

/* ─────────────── choosing a voice ─────────────── */

export interface VoiceInventory {
  /** Device voices worth learning from. */
  good: number;
  /** Robotic device voices (last resort). */
  poor: number;
  /** Voices the connected provider offers (0 = no speech endpoint). */
  provider: number;
}

export interface SpeechAttempt {
  via: 'device' | 'provider';
  voice: number;
}

export interface SpeechPlan {
  primary: 'device' | 'provider' | null;
  quality: 'good' | 'poor' | null;
  /** Distinct voices `SpeakOptions.voice` can reach. */
  voiceCount: number;
  /** What to try, in order, for the requested voice index. */
  attempts: SpeechAttempt[];
}

/** The provider-selection rule for speaking, as a pure function of what is available. */
export function planSpeech(have: VoiceInventory, voiceIndex = 0): SpeechPlan {
  const index = Math.abs(Math.trunc(voiceIndex)) || 0;
  const { good, poor, provider } = have;
  const device = (voice: number): SpeechAttempt => ({ via: 'device', voice });
  const remote = (voice: number): SpeechAttempt => ({ via: 'provider', voice });

  if (good >= 2) {
    return {
      primary: 'device',
      quality: 'good',
      voiceCount: good,
      attempts: provider > 0 ? [device(index), remote(index)] : [device(index)],
    };
  }
  if (good === 1) {
    // One device voice: it is voice 0, and the provider's voices supply the variety.
    const total = 1 + provider;
    const slot = index % total;
    const attempts =
      slot === 0
        ? provider > 0
          ? [device(0), remote(0)]
          : [device(0)]
        : [remote(slot - 1), device(0)];
    return { primary: 'device', quality: 'good', voiceCount: total, attempts };
  }
  if (provider > 0) {
    return {
      primary: 'provider',
      quality: 'good',
      voiceCount: provider,
      attempts: poor > 0 ? [remote(index), device(index)] : [remote(index)],
    };
  }
  if (poor > 0)
    return { primary: 'device', quality: 'poor', voiceCount: 1, attempts: [device(index)] };
  return { primary: null, quality: null, voiceCount: 0, attempts: [] };
}

/* ─────────────── the hub ─────────────── */

class Hub implements AppSpeechHub {
  readonly providers: AppSpeechHub['providers'];

  private readonly env: SpeechEnv;
  private readonly endpoints: EndpointSource;
  private readonly player: SharedAudioPlayer;
  private readonly listeners = new Set<() => void>();
  private readonly cleanups: Array<() => void> = [];
  private cancelUnlockWatch: (() => void) | null = null;
  private readonly autoUnlock: boolean;
  private readonly consent: VendorConsent;
  private speakTurn = 0;
  private session: ListeningSession | null = null;

  constructor(deps: SpeechHubDeps) {
    const env = deps.env ?? browserEnv();
    this.env = env;
    this.autoUnlock = deps.autoUnlock !== false;
    this.endpoints = new EndpointSource(deps.modelHub, env);
    this.player = new SharedAudioPlayer(env);
    this.consent = new VendorConsent(env.storage);
    const { consent } = this;
    this.providers = {
      recordedTts: new RecordedTts({ env, player: this.player }),
      deviceTts: new DeviceTts(env, { allowNetworkVoices: () => consent.granted('speak') }),
      providerTts: new ProviderTts({ endpoints: this.endpoints, env, player: this.player }),
      transcribeStt: new TranscribeStt({ endpoints: this.endpoints, env }),
      browserStt: new BrowserStt(env, { allowVendor: () => consent.granted('listen') }),
    };

    const notify = () => {
      for (const listener of this.listeners) listener();
    };
    this.cleanups.push(
      consent.onChange(notify),
      this.endpoints.onChange(notify),
      this.providers.deviceTts.onVoicesChanged(notify),
      this.providers.browserStt.onChange(notify),
    );
    const offline = env.onConnectivityChange?.(notify);
    if (offline) this.cleanups.push(offline);
    this.watchForGesture();
  }

  /** Only WebKit keeps audio locked until a tap; elsewhere any earlier interaction is enough. */
  private watchForGesture(): void {
    if (!this.autoUnlock || this.cancelUnlockWatch || this.env.platform.engine !== 'webkit') return;
    this.cancelUnlockWatch =
      this.env.onNextGesture?.(() => {
        this.cancelUnlockWatch = null;
        this.unlock();
      }) ?? null;
  }

  unlock(): void {
    this.providers.deviceTts.unlock();
    this.player.unlock();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  vendorConsent(kind: VendorSpeech): ConsentAnswer {
    return this.consent.get(kind);
  }

  setVendorConsent(kind: VendorSpeech, granted: boolean): void {
    // Withdrawing agreement takes effect at once, mid-sentence if need be.
    if (!granted && kind === 'speak') this.providers.deviceTts.stop();
    if (!granted && kind === 'listen') {
      this.session?.cancel();
      this.session = null;
    }
    this.consent.set(kind, granted);
  }

  dispose(): void {
    this.stop();
    this.session?.cancel();
    this.session = null;
    this.cancelUnlockWatch?.();
    this.cancelUnlockWatch = null;
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups.length = 0;
    this.providers.deviceTts.dispose();
    this.endpoints.dispose();
    this.listeners.clear();
  }

  deviceVoices(lang: LangCode): Promise<DeviceVoiceInfo[]> {
    return this.providers.deviceTts.listVoices(lang);
  }

  private async inventory(lang: LangCode): Promise<VoiceInventory> {
    const [device, provider] = await Promise.all([
      this.providers.deviceTts.inspect(lang).catch(() => ({ good: 0, poor: 0 })),
      this.providers.providerTts.voices(lang).catch(() => 0),
    ]);
    return { ...device, provider };
  }

  async status(lang: LangCode): Promise<DetailedSpeechStatus> {
    const { transcribeStt, browserStt } = this.providers;
    const [have, recorded, canTranscribe, canRecognise] = await Promise.all([
      this.inventory(lang),
      this.providers.recordedTts.voices(lang).catch(() => 0),
      transcribeStt.available(lang).catch(() => false),
      browserStt.available(lang).catch(() => false),
    ]);
    const plan = planSpeech(have);
    const stt = canTranscribe ? transcribeStt.id : canRecognise ? browserStt.id : null;
    if (stt) void primeIntelligibility(lang);
    // A route that only the browser's vendor can serve, and a learner who has not been asked
    // yet: the route stays closed, and the status says there is a question to ask.
    const speakNeedsConsent =
      plan.primary === null &&
      this.consent.get('speak') === 'unset' &&
      (await this.providers.deviceTts.networkOnly(lang).catch(() => false));
    const listenNeedsConsent =
      stt === null &&
      this.consent.get('listen') === 'unset' &&
      (await browserStt.vendorOnly(lang).catch(() => false));
    return {
      canSpeak: plan.primary !== null,
      canListen: stt !== null,
      ttsProvider: plan.primary,
      sttProvider: stt,
      // A drill plays a recorded word in the recorded voices, so they count; they do not add
      // to the device's voices, because one clip comes from one source or the other.
      voiceCount: Math.max(plan.voiceCount, recorded),
      ttsQuality: plan.quality,
      ...(recorded > 0 ? { recordedVoices: recorded } : {}),
      ...(speakNeedsConsent ? { speakNeedsConsent: true } : {}),
      ...(listenNeedsConsent ? { listenNeedsConsent: true } : {}),
    };
  }

  stop(): void {
    this.speakTurn += 1;
    this.providers.recordedTts.stop();
    this.providers.deviceTts.stop();
    this.providers.providerTts.stop();
  }

  speak(text: string, options: SpeakOptions): Promise<void> {
    return quiet(this.speakNow(text, options));
  }

  private async speakNow(text: string, options: SpeakOptions): Promise<void> {
    throwIfAborted(options.signal);
    if (!text.trim()) return;
    // The newest speak() wins; whatever was playing stops now.
    this.stop();
    const turn = this.speakTurn;

    // Recorded clips first: they are the checked audio for the fixed lesson material. A text
    // that was not recorded — or a clip that cannot be loaded — is spoken the usual way.
    const { recordedTts } = this.providers;
    const clip = await recordedTts.find(text, options.lang, options.voice).catch(() => null);
    if (turn !== this.speakTurn) throw aborted();
    throwIfAborted(options.signal);
    if (clip) {
      try {
        await recordedTts.play(clip, options);
        return;
      } catch (error) {
        const speechError = toSpeechError(error);
        if (speechError.code === 'aborted' || turn !== this.speakTurn) throw aborted();
        if (needsGesture(speechError)) {
          this.providers.deviceTts.relock();
          this.player.relock();
          this.watchForGesture();
          throw speechError;
        }
      }
    }

    const plan = planSpeech(await this.inventory(options.lang), options.voice);
    if (turn !== this.speakTurn) throw aborted();
    throwIfAborted(options.signal);
    if (plan.attempts.length === 0) {
      throw new SpeechError(
        'no-voice',
        `Nothing can speak ${options.lang} right now.`,
        HINTS.noVoice(options.lang),
      );
    }

    let failure: SpeechError | null = null;
    for (const attempt of plan.attempts) {
      const provider =
        attempt.via === 'device' ? this.providers.deviceTts : this.providers.providerTts;
      try {
        await provider.speak(text, { ...options, voice: attempt.voice });
        return;
      } catch (error) {
        const speechError = toSpeechError(error);
        if (speechError.code === 'aborted' || turn !== this.speakTurn) throw aborted();
        failure ??= speechError;
        if (needsGesture(speechError)) {
          // The browser wants a tap first. Another provider would be blocked the same way
          // (and could cost money), so stop here and unlock on the next tap.
          this.providers.deviceTts.relock();
          this.player.relock();
          this.watchForGesture();
          throw speechError;
        }
      }
    }
    throw failure ?? new SpeechError('unknown', 'Speech failed.');
  }

  prefetch(text: string, options: Pick<SpeakOptions, 'lang' | 'voice'>): Promise<void> {
    return quiet(
      (async () => {
        if (!text.trim()) return;
        if (await this.providers.recordedTts.prefetch(text, options).catch(() => false)) return;
        const plan = planSpeech(await this.inventory(options.lang), options.voice);
        const first = plan.attempts[0];
        if (first?.via === 'provider')
          await this.providers.providerTts.prefetch(text, {
            lang: options.lang,
            voice: first.voice,
          });
      })(),
    );
  }

  async prefetchRecorded(
    texts: readonly string[],
    options: { lang: LangCode; voices?: readonly number[] },
  ): Promise<void> {
    const { recordedTts } = this.providers;
    const wanted: Array<{ text: string; voice: number }> = [];
    for (const text of new Set(texts))
      for (const voice of options.voices?.length ? options.voices : [0])
        if (text.trim()) wanted.push({ text, voice });
    // A few at a time: this is a warm-up, not a download.
    const next = async (): Promise<void> => {
      for (let item = wanted.shift(); item; item = wanted.shift())
        await recordedTts
          .prefetch(item.text, { lang: options.lang, voice: item.voice })
          .catch(() => false);
    };
    await Promise.all([next(), next(), next()]);
  }

  async listen(options: ListenOptions): Promise<ListeningSession> {
    throwIfAborted(options.signal);
    // Never record our own voice, and only one microphone session at a time.
    this.stop();
    this.session?.cancel();
    this.session = null;
    void primeIntelligibility(options.lang);

    const { transcribeStt, browserStt } = this.providers;
    let session: ListeningSession | null = null;
    if (await transcribeStt.available(options.lang).catch(() => false)) {
      try {
        session = await transcribeStt.listen(options);
      } catch (error) {
        const speechError = toSpeechError(error);
        // A denied microphone is denied for every provider; only a missing endpoint falls through.
        if (speechError.code !== 'no-recognizer') throw speechError;
      }
    }
    if (!session && (await browserStt.available(options.lang).catch(() => false))) {
      session = await browserStt.listen(options);
    }
    if (!session) {
      throw new SpeechError('no-recognizer', 'Nothing can listen right now.', HINTS.noRecognizer);
    }

    this.session = session;
    const active = session;
    const clear = () => {
      if (this.session === active) this.session = null;
    };
    active.done.then(clear, clear);
    return active;
  }
}

/** Build the speech hub. One per app; it follows the model hub's active connection by itself. */
export function createSpeechHub(deps: SpeechHubDeps): AppSpeechHub {
  return new Hub(deps);
}
