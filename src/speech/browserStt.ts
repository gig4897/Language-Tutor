/**
 * Listening with the browser's built-in recognition (`SpeechRecognition`).
 *
 * Only used when the connected provider has no transcription endpoint AND the browser's
 * recognition can be trusted: desktop and Android Chromium. It is never used on iOS (it is
 * unreliable there, and broken in installed web apps) and Firefox has none.
 *
 * Privacy: in Chrome and Edge this recognition sends the learner's audio to the browser's
 * vendor, not to the model the learner connected. So it runs in one of two ways only:
 *   - 'on-device', when the browser confirms it can recognise the language locally — the
 *     session is then started with `processLocally`, so it fails rather than use the network;
 *   - 'vendor', only once the learner has agreed (`allowVendor`).
 * If the browser cannot be asked, recognition counts as the vendor's.
 */
import { LANGUAGES } from '@/contracts/languages';
import { SpeechError } from '@/contracts/speech';
import type { LangCode } from '@/contracts/languages';
import type { ListeningSession, ListenOptions, SttProvider, Transcript } from '@/contracts/speech';
import type { RecognitionEventLike, RecognitionLike, SpeechEnv, StreamLike } from './env';
import { aborted, HINTS, quiet, throwIfAborted } from './errors';
import { LevelMeter } from './recorder';
import { displayLevel, TurnDetector } from './turnDetector';
import { DEFAULT_MAX_MS, DEFAULT_SILENCE_MS } from './transcribeStt';

/** Two network failures in a row while online mean the browser has no recognition service. */
const NETWORK_STRIKES = 2;

export class BrowserStt implements SttProvider {
  readonly id = 'browser';
  readonly label = 'Browser speech recognition';

  /** Set when the browser showed it cannot recognise at all this session. */
  private broken = false;
  private readonly unsupported = new Set<LangCode>();
  private networkFailures = 0;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly env: SpeechEnv,
    private readonly options: { allowVendor?: () => boolean } = {},
  ) {}

  /** Fires when availability changes because recognition turned out not to work. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private demote(lang?: LangCode): void {
    if (lang) this.unsupported.add(lang);
    else this.broken = true;
    for (const listener of this.listeners) listener();
  }

  /**
   * How recognition would run for this language right now: on the device (verified), through
   * the browser vendor's service, or not at all.
   */
  async route(lang: LangCode): Promise<'on-device' | 'vendor' | null> {
    const { env } = this;
    if (
      env.createRecognition === undefined ||
      !env.platform.trustedRecognition ||
      this.broken ||
      this.unsupported.has(lang)
    )
      return null;
    const onDevice = await env.recognitionOnDevice?.(LANGUAGES[lang].bcp47).catch(() => false);
    if (onDevice === true) return 'on-device';
    // Otherwise Chromium sends the audio to a recognition service, which needs a connection.
    return env.online() ? 'vendor' : null;
  }

  /** Usable now: on-device recognition, or the vendor's once the learner has agreed to it. */
  async available(lang: LangCode): Promise<boolean> {
    const route = await this.route(lang);
    return route === 'on-device' || (route === 'vendor' && this.options.allowVendor?.() === true);
  }

  /** Recognition exists here, but only by sending audio to the browser's vendor. */
  async vendorOnly(lang: LangCode): Promise<boolean> {
    return (await this.route(lang)) === 'vendor';
  }

  async listen(options: ListenOptions): Promise<ListeningSession> {
    const { env } = this;
    const { lang, signal } = options;
    throwIfAborted(signal);
    const route = await this.route(lang);
    const allowed =
      route === 'on-device' || (route === 'vendor' && this.options.allowVendor?.() === true);
    if (!allowed || !env.createRecognition) {
      throw new SpeechError(
        'no-recognizer',
        'Built-in speech recognition is not available.',
        HINTS.noRecognizer,
      );
    }
    const silenceMs = options.silenceMs ?? DEFAULT_SILENCE_MS;
    const maxMs = options.maxMs ?? DEFAULT_MAX_MS;
    // Android's recogniser repeats itself in continuous mode, so there it runs one phrase at
    // a time and decides the end of the turn itself.
    const continuous = !env.platform.android;

    let recognition: RecognitionLike;
    try {
      recognition = env.createRecognition();
    } catch {
      this.demote();
      throw new SpeechError(
        'no-recognizer',
        'Built-in speech recognition could not start.',
        HINTS.noRecognizer,
      );
    }
    recognition.lang = LANGUAGES[lang].bcp47;
    // Hold the browser to its word: with this set it must not fall back to its servers.
    if (route === 'on-device') recognition.processLocally = true;
    recognition.continuous = continuous;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    let resolveDone!: (transcript: Transcript) => void;
    let rejectDone!: (error: SpeechError) => void;
    const done = quiet(
      new Promise<Transcript>((resolve, reject) => {
        resolveDone = resolve;
        rejectDone = reject;
      }),
    );

    let settled = false;
    let finalText = '';
    let interimText = '';
    let confidenceSum = 0;
    let confidenceCount = 0;
    let firstResultAt: number | null = null;
    let lastResultAt: number | null = null;
    let failure: SpeechError | null = null;
    let silenceTimer: ReturnType<typeof setTimeout> | null = null;
    let maxTimer: ReturnType<typeof setTimeout> | null = null;
    let meter: LevelMeter | null = null;
    let meterStream: StreamLike | null = null;
    const detector = new TurnDetector({ silenceMs });
    const startedAt = env.now();

    const stopMeter = () => {
      meter?.stop();
      meter = null;
      if (meterStream) for (const track of meterStream.getTracks()) track.stop();
      meterStream = null;
    };
    const cleanup = () => {
      if (silenceTimer) clearTimeout(silenceTimer);
      if (maxTimer) clearTimeout(maxTimer);
      silenceTimer = maxTimer = null;
      signal?.removeEventListener('abort', cancel);
      recognition.onstart = recognition.onresult = recognition.onerror = recognition.onend = null;
      if ('onspeechend' in recognition) recognition.onspeechend = null;
      stopMeter();
      options.onLevel?.(0);
    };
    const settle = () => {
      if (settled) return;
      settled = true;
      const stats = detector.stats();
      cleanup();
      if (failure) {
        rejectDone(failure);
        return;
      }
      const text = `${finalText} ${interimText}`.replace(/\s+/g, ' ').trim();
      const transcript: Transcript = {
        text,
        durationMs: stats.heardSpeech
          ? stats.speechSpanMs
          : firstResultAt !== null && lastResultAt !== null
            ? Math.max(0, lastResultAt - firstResultAt)
            : 0,
      };
      if (stats.heardSpeech) transcript.pauseRatio = stats.pauseRatio;
      if (confidenceCount > 0 && text)
        transcript.confidence = Math.min(1, confidenceSum / confidenceCount);
      resolveDone(transcript);
    };
    const requestStop = () => {
      if (settled) return;
      try {
        recognition.stop();
      } catch {
        settle();
      }
    };
    const stop = (): Promise<Transcript> => {
      requestStop();
      // If the engine never reports `end`, don't leave the learner waiting.
      if (!settled) setTimeout(settle, 2500);
      return done;
    };
    function cancel(): void {
      if (settled) return;
      failure = aborted();
      try {
        recognition.abort();
      } catch {
        /* ignore */
      }
      settle();
    }
    const armSilenceTimer = () => {
      if (!continuous) return;
      if (silenceTimer) clearTimeout(silenceTimer);
      silenceTimer = setTimeout(requestStop, silenceMs);
    };

    recognition.onresult = (event: RecognitionEventLike) => {
      const now = env.now();
      firstResultAt ??= now - startedAt;
      lastResultAt = now - startedAt;
      interimText = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const best = result?.[0];
        if (!result || !best) continue;
        if (result.isFinal) {
          finalText = `${finalText} ${best.transcript}`.trim();
          if (typeof best.confidence === 'number' && best.confidence > 0) {
            confidenceSum += best.confidence;
            confidenceCount += 1;
          }
        } else {
          interimText = `${interimText} ${best.transcript}`.trim();
        }
      }
      this.networkFailures = 0;
      options.onInterim?.(`${finalText} ${interimText}`.trim());
      // Without a level meter, results are the only sign of life for the mic animation.
      if (!meter) options.onLevel?.(0.6);
      armSilenceTimer();
    };
    if ('onspeechend' in recognition) {
      recognition.onspeechend = () => {
        if (!meter) options.onLevel?.(0);
      };
    }
    recognition.onerror = (event) => {
      const code = event.error ?? 'unknown';
      switch (code) {
        case 'no-speech':
          return; // not an error: the turn simply ends with an empty transcript
        case 'aborted':
          failure ??= aborted();
          return;
        case 'not-allowed':
          failure = new SpeechError(
            'mic-denied',
            'Microphone permission was denied.',
            HINTS.micDenied,
          );
          return;
        case 'audio-capture':
          failure = new SpeechError(
            'mic-unavailable',
            'No microphone could be opened.',
            HINTS.micUnavailable,
          );
          return;
        case 'service-not-allowed':
          this.demote();
          failure = new SpeechError(
            'no-recognizer',
            'This browser has no speech recognition service.',
            HINTS.noRecognizer,
          );
          return;
        case 'language-not-supported':
          this.demote(lang);
          failure = new SpeechError(
            'no-recognizer',
            `Speech recognition does not support ${LANGUAGES[lang].name} here.`,
            HINTS.noRecognizer,
          );
          return;
        case 'network':
          this.networkFailures += 1;
          if (env.online() && this.networkFailures >= NETWORK_STRIKES) this.demote();
          failure = new SpeechError(
            'network',
            'Speech recognition could not reach its service.',
            HINTS.network,
          );
          return;
        default:
          failure = new SpeechError(
            'unknown',
            `Speech recognition failed (${code}).`,
            HINTS.noRecognizer,
          );
      }
    };
    recognition.onend = () => settle();
    // On desktop the microphone can be shared, so once recognition is running (and permission
    // is therefore granted) measure real levels and pauses alongside it. Android cannot share
    // the microphone with its recogniser; there the animation just follows the results.
    recognition.onstart = () => {
      if (env.platform.android || !env.getUserMedia || !env.createAudioContext || meter) return;
      env
        .getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
        })
        .then((stream) => {
          if (settled) {
            for (const track of stream.getTracks()) track.stop();
            return;
          }
          meterStream = stream;
          meter = new LevelMeter(env, stream, (rms) => {
            detector.push(rms, env.now() - startedAt);
            options.onLevel?.(displayLevel(rms));
          });
          meter.start();
        })
        .catch(() => undefined);
    };

    try {
      recognition.start();
    } catch (error) {
      cleanup();
      throw new SpeechError(
        'no-recognizer',
        error instanceof Error ? error.message : 'Speech recognition could not start.',
        HINTS.noRecognizer,
      );
    }
    maxTimer = setTimeout(requestStop, maxMs);
    signal?.addEventListener('abort', cancel, { once: true });

    return { stop, cancel, done };
  }
}

export function createBrowserStt(
  env: SpeechEnv,
  options: { allowVendor?: () => boolean } = {},
): BrowserStt {
  return new BrowserStt(env, options);
}
