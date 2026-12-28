/**
 * Speech contracts. Like the LLM, speech is pluggable and the learner never has to configure
 * it: the app picks the best available provider per language automatically.
 *
 *   Speaking out (TTS): device voices by default; the connected provider's speech endpoint
 *   (OpenAI-compatible /audio/speech, ElevenLabs) when the device has no voice for the language.
 *
 *   Listening in (STT): record with MediaRecorder and transcribe with the connected provider's
 *   endpoint (OpenAI-compatible /audio/transcriptions); the browser's built-in recognition where
 *   it is reliable (desktop/Android Chrome). Installed iOS web apps cannot use built-in
 *   recognition, so recording + transcription is the primary path.
 *
 * Speech recognition is NEVER used to gate progress: if nothing is available, or the learner
 * turned the microphone off, every speaking activity accepts typing instead.
 */
import type { LangCode } from './languages';

export interface SpeakOptions {
  lang: LangCode;
  /** Rate multiplier (accessibility setting × activity setting). */
  rate?: number;
  /**
   * Voice variation index. Perception drills pass 0..n to hear the same word in different
   * voices (high-variability training); providers map it onto whatever voices they have.
   */
  voice?: number;
  signal?: AbortSignal;
  /** Called as playback reaches each word, when the provider can report it. */
  onBoundary?: (charIndex: number) => void;
}

export interface TtsProvider {
  readonly id: string;
  readonly label: string;
  /** Number of distinct voices available for the language (0 = cannot speak it). */
  voices(lang: LangCode): Promise<number>;
  /** Resolves when playback ends (or rejects with SpeechError). */
  speak(text: string, options: SpeakOptions): Promise<void>;
  stop(): void;
}

export interface TranscriptWord {
  word: string;
  startMs: number;
  endMs: number;
}

export interface Transcript {
  text: string;
  /** 0..1 when the provider reports it. */
  confidence?: number;
  words?: TranscriptWord[];
  /** Length of the audio the learner produced, ms. */
  durationMs: number;
  /** Share of the recording that was silence/pauses > 250 ms, if measurable. */
  pauseRatio?: number;
}

export interface ListenOptions {
  lang: LangCode;
  /** Words or phrases likely to be said, to bias recognition where supported. */
  hints?: string[];
  /** Stop automatically after this much silence, ms (default 1800). */
  silenceMs?: number;
  /** Hard stop, ms (default 60000). */
  maxMs?: number;
  signal?: AbortSignal;
  /** Live input level 0..1, for the mic animation. */
  onLevel?: (level: number) => void;
  /** Interim text, when the provider streams it. */
  onInterim?: (text: string) => void;
}

export interface ListeningSession {
  /** Stop recording and resolve with the transcript. */
  stop(): Promise<Transcript>;
  cancel(): void;
  /** Resolves on its own if silence or maxMs ends the turn. */
  readonly done: Promise<Transcript>;
}

export interface SttProvider {
  readonly id: string;
  readonly label: string;
  available(lang: LangCode): Promise<boolean>;
  listen(options: ListenOptions): Promise<ListeningSession>;
}

export type SpeechErrorCode =
  | 'no-voice' // no TTS voice for this language
  | 'no-recognizer' // no STT available
  | 'mic-denied'
  | 'mic-unavailable'
  | 'network'
  | 'auth'
  | 'quota' // provider rate limit or out of credit
  | 'needs-gesture' // audio is locked until the learner taps (iOS)
  | 'aborted'
  | 'unknown';

export class SpeechError extends Error {
  constructor(
    public readonly code: SpeechErrorCode,
    message: string,
    public readonly hint?: string,
  ) {
    super(message);
    this.name = 'SpeechError';
  }
}

/** What speech the app can do right now for a language — drives which activities are offered. */
export interface SpeechStatus {
  canSpeak: boolean;
  canListen: boolean;
  ttsProvider: string | null;
  sttProvider: string | null;
  /** Distinct voices available (≥ 2 enables proper high-variability perception drills). */
  voiceCount: number;
  /** 'poor' when only a robotic fallback voice exists; null when nothing can speak. */
  ttsQuality?: 'good' | 'poor' | null;
  /**
   * Listening is only possible through the browser's built-in recognition, which sends the
   * learner's audio to the browser vendor's servers (Chrome, Edge), and the learner has not yet
   * said yes or no. `canListen` is false until they agree; the UI asks once, at the moment the
   * microphone is first wanted, and typing stays available either way.
   */
  listenNeedsConsent?: boolean;
  /**
   * The only voice for this language is a network voice (the text is sent to the browser
   * vendor), and the learner has not yet said yes or no. `canSpeak` is false until they agree.
   */
  speakNeedsConsent?: boolean;
}

/** A speech route that sends the learner's audio or the tutor's text to the browser vendor. */
export type VendorSpeech = 'listen' | 'speak';

/** The speech front door used by the UI. Implemented in src/speech. */
export interface SpeechHub {
  status(lang: LangCode): Promise<SpeechStatus>;
  speak(text: string, options: SpeakOptions): Promise<void>;
  stop(): void;
  listen(options: ListenOptions): Promise<ListeningSession>;
  /** Fires when what speech can do may have changed (voices loaded, connection switched). */
  subscribe(listener: () => void): () => void;
  /**
   * The learner's answer to "may this app use your browser's own speech service?", kept on this
   * device. Nothing is sent to a browser vendor's speech service while the answer is not 'granted'.
   */
  vendorConsent?(kind: VendorSpeech): 'granted' | 'denied' | 'unset';
  setVendorConsent?(kind: VendorSpeech, granted: boolean): void;
}

/**
 * Honest pronunciation feedback: we can say whether a recogniser understood the learner, not
 * how native they sound. `understood` compares the transcript to the target after normalising.
 */
export interface IntelligibilityResult {
  understood: boolean;
  /** 0..1 token-level match between target and transcript. */
  match: number;
  /** Per-target-token: was it heard? */
  heard: Array<{ token: string; ok: boolean }>;
  transcript: string;
}
