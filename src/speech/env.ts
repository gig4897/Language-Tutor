/**
 * Everything the speech module needs from the browser, behind small structural types.
 *
 * Providers never touch `window` directly: they take a `SpeechEnv`, so the whole module runs
 * against fakes in unit tests and the platform quirks live in one place (`detectPlatform`).
 */

/* ─────────────── speech synthesis ─────────────── */

export interface VoiceLike {
  readonly name: string;
  readonly lang: string;
  readonly voiceURI: string;
  readonly localService: boolean;
  readonly default: boolean;
}

export interface UtteranceLike {
  text: string;
  lang: string;
  voice: VoiceLike | null;
  rate: number;
  pitch: number;
  volume: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onboundary: ((event: { name?: string; charIndex: number }) => void) | null;
}

export interface SynthLike {
  readonly speaking: boolean;
  readonly pending: boolean;
  readonly paused: boolean;
  getVoices(): VoiceLike[];
  speak(utterance: UtteranceLike): void;
  cancel(): void;
  resume(): void;
  addEventListener?(type: 'voiceschanged', listener: () => void): void;
  removeEventListener?(type: 'voiceschanged', listener: () => void): void;
}

/* ─────────────── audio playback ─────────────── */

export interface AudioElementLike {
  src: string;
  playbackRate: number;
  defaultPlaybackRate: number;
  preservesPitch?: boolean;
  onended: (() => void) | null;
  onerror: (() => void) | null;
  play(): Promise<void>;
  pause(): void;
}

/* ─────────────── recording ─────────────── */

export interface StreamLike {
  getTracks(): Array<{ stop(): void }>;
}

export interface RecorderLike {
  readonly state: string;
  readonly mimeType: string;
  ondataavailable: ((event: { data: Blob }) => void) | null;
  onstop: (() => void) | null;
  onerror: ((event: unknown) => void) | null;
  start(timeslice?: number): void;
  stop(): void;
}

export interface RecorderCtor {
  new (
    stream: StreamLike,
    options?: { mimeType?: string; audioBitsPerSecond?: number },
  ): RecorderLike;
  isTypeSupported?(type: string): boolean;
}

export interface AnalyserLike {
  fftSize: number;
  smoothingTimeConstant?: number;
  getFloatTimeDomainData?(data: Float32Array): void;
  getByteTimeDomainData(data: Uint8Array): void;
}

export interface AudioContextLike {
  readonly state: string;
  resume(): Promise<void>;
  close(): Promise<void>;
  createMediaStreamSource(stream: StreamLike): {
    connect(node: unknown): unknown;
    disconnect(): void;
  };
  createAnalyser(): AnalyserLike;
}

/* ─────────────── built-in recognition ─────────────── */

export interface RecognitionAlternativeLike {
  readonly transcript: string;
  readonly confidence?: number;
}

export interface RecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: RecognitionAlternativeLike | undefined;
}

export interface RecognitionEventLike {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    readonly [index: number]: RecognitionResultLike | undefined;
  };
}

export interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: RecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string; message?: string }) => void) | null;
  onend: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onspeechend?: (() => void) | null;
  /** Chromium 139+: recognise on this device only; start() fails rather than use the network. */
  processLocally?: boolean;
  start(): void;
  stop(): void;
  abort(): void;
}

/* ─────────────── platform ─────────────── */

export interface PlatformInfo {
  ios: boolean;
  android: boolean;
  /** Running as an installed web app (home-screen icon / standalone display mode). */
  standalone: boolean;
  engine: 'chromium' | 'webkit' | 'gecko' | 'unknown';
  /**
   * Whether the browser's own speech recognition can be trusted with a learner's turn:
   * desktop and Android Chromium only. iOS (worst when installed), desktop Safari, Firefox
   * (which has none) and Chromium builds without a recognition service are all false.
   */
  trustedRecognition: boolean;
}

export interface PlatformProbe {
  userAgent: string;
  /** navigator.platform — used to spot iPadOS, which reports a desktop user agent. */
  platform?: string;
  maxTouchPoints?: number;
  standalone?: boolean;
  /** navigator.userAgentData.brands, when present. */
  brands?: string[];
  /** navigator.brave is defined. */
  brave?: boolean;
}

/** Chromium builds that expose webkitSpeechRecognition but have no service behind it. */
const RECOGNITION_BLOCKED =
  /\b(OPR|Opera|Vivaldi|Electron|HeadlessChrome|DuckDuckGo|YaBrowser|UCBrowser)\b|; wv\)/;

export function detectPlatform(probe: PlatformProbe): PlatformInfo {
  const ua = probe.userAgent;
  const ios =
    /\b(iPhone|iPad|iPod)\b/.test(ua) ||
    (probe.platform === 'MacIntel' && (probe.maxTouchPoints ?? 0) > 1);
  const android = /Android/i.test(ua);
  const gecko = !ios && /Firefox\/\d/.test(ua) && !/Seamonkey\//i.test(ua);
  const chromium =
    !ios &&
    !gecko &&
    (/\b(Chrome|Chromium)\/\d/.test(ua) ||
      (probe.brands ?? []).some((b) => /chromium|google chrome/i.test(b)));
  const webkit = ios || (!chromium && !gecko && /AppleWebKit\//.test(ua));
  const engine = chromium ? 'chromium' : webkit ? 'webkit' : gecko ? 'gecko' : 'unknown';
  const trustedRecognition = chromium && !probe.brave && !RECOGNITION_BLOCKED.test(ua);
  return { ios, android, standalone: probe.standalone === true, engine, trustedRecognition };
}

/* ─────────────── the environment ─────────────── */

export interface SpeechEnv {
  synth?: SynthLike;
  createUtterance?: (text: string) => UtteranceLike;
  createAudio?: () => AudioElementLike;
  getUserMedia?: (constraints: { audio: unknown }) => Promise<StreamLike>;
  Recorder?: RecorderCtor;
  createAudioContext?: () => AudioContextLike;
  createRecognition?: () => RecognitionLike;
  createObjectURL(blob: Blob): string;
  revokeObjectURL(url: string): void;
  /**
   * Fetch one of the app's own static files (a pre-recorded clip or its manifest) with a plain
   * GET. Absent where there is no `fetch`; recordings are then simply not used.
   */
  fetchAsset?(url: string): Promise<Response>;
  /**
   * Whether the browser can recognise this language entirely on the device, as far as it will
   * say (`SpeechRecognition.available({ langs, processLocally: true })`). Absent where the
   * browser cannot be asked — built-in recognition then counts as the vendor's service.
   */
  recognitionOnDevice?(bcp47: string): Promise<boolean>;
  /** Small key–value storage on this device (localStorage). Absent in private or locked-down modes. */
  storage?: { getItem(key: string): string | null; setItem(key: string, value: string): void };
  platform: PlatformInfo;
  online(): boolean;
  /** Monotonic-enough clock, ms. */
  now(): number;
  /** Run `listener` on the next tap/click/key press (a user gesture), once. Returns an unsubscribe. */
  onNextGesture?(listener: () => void): () => void;
  /** Called when connectivity changes. Returns an unsubscribe. */
  onConnectivityChange?(listener: () => void): () => void;
}

interface BrowserGlobals {
  navigator?: {
    userAgent?: string;
    platform?: string;
    maxTouchPoints?: number;
    standalone?: boolean;
    onLine?: boolean;
    brave?: unknown;
    userAgentData?: { brands?: Array<{ brand: string }> };
    mediaDevices?: { getUserMedia?: (constraints: { audio: unknown }) => Promise<StreamLike> };
  };
  speechSynthesis?: SynthLike;
  SpeechSynthesisUtterance?: new (text: string) => UtteranceLike;
  Audio?: new () => AudioElementLike;
  MediaRecorder?: RecorderCtor;
  AudioContext?: new () => AudioContextLike;
  webkitAudioContext?: new () => AudioContextLike;
  SpeechRecognition?: new () => RecognitionLike;
  webkitSpeechRecognition?: new () => RecognitionLike;
  matchMedia?: (query: string) => { matches: boolean };
  fetch?: (url: string, init?: { credentials?: 'omit' | 'same-origin' }) => Promise<Response>;
  localStorage?: { getItem(key: string): string | null; setItem(key: string, value: string): void };
  performance?: { now(): number };
  addEventListener?: (type: string, listener: () => void, options?: unknown) => void;
  removeEventListener?: (type: string, listener: () => void, options?: unknown) => void;
}

const GESTURE_EVENTS = ['touchend', 'click', 'keydown'] as const;

/** localStorage, if the browser lets us have it (reading the property can itself throw). */
function safeStorage(g: BrowserGlobals): SpeechEnv['storage'] {
  try {
    const storage = g.localStorage;
    if (!storage) return undefined;
    return {
      getItem: (key) => {
        try {
          return storage.getItem(key);
        } catch {
          return null;
        }
      },
      setItem: (key, value) => storage.setItem(key, value),
    };
  } catch {
    return undefined;
  }
}

/**
 * Asks the browser whether it can recognise a language without the network. Only an explicit
 * "available" counts: "downloadable" would mean fetching a model first, and no answer at all
 * means we cannot tell — which is treated as "no".
 */
function onDeviceProbe(ctor: unknown): SpeechEnv['recognitionOnDevice'] {
  const available = (ctor as { available?: unknown } | undefined)?.available;
  if (typeof available !== 'function') return undefined;
  return async (bcp47) => {
    try {
      const answer: unknown = await (available as (options: unknown) => Promise<unknown>).call(
        ctor,
        {
          langs: [bcp47],
          processLocally: true,
        },
      );
      return answer === 'available';
    } catch {
      return false;
    }
  };
}

/** The real browser. Safe to call anywhere: missing APIs simply come back undefined. */
export function browserEnv(): SpeechEnv {
  const g = globalThis as unknown as BrowserGlobals;
  const nav = g.navigator;
  const Utterance = g.SpeechSynthesisUtterance;
  const AudioCtor = g.Audio;
  const ContextCtor = g.AudioContext ?? g.webkitAudioContext;
  const RecognitionCtor = g.SpeechRecognition ?? g.webkitSpeechRecognition;
  const media = nav?.mediaDevices;

  let standalone = nav?.standalone === true;
  try {
    standalone = standalone || g.matchMedia?.('(display-mode: standalone)').matches === true;
  } catch {
    /* matchMedia unavailable */
  }

  return {
    synth: g.speechSynthesis && Utterance ? g.speechSynthesis : undefined,
    createUtterance: Utterance ? (text) => new Utterance(text) : undefined,
    createAudio: AudioCtor ? () => new AudioCtor() : undefined,
    getUserMedia: media?.getUserMedia
      ? (constraints) => media.getUserMedia!(constraints)
      : undefined,
    Recorder: g.MediaRecorder,
    createAudioContext: ContextCtor ? () => new ContextCtor() : undefined,
    createRecognition: RecognitionCtor ? () => new RecognitionCtor() : undefined,
    createObjectURL: (blob) => URL.createObjectURL(blob),
    revokeObjectURL: (url) => URL.revokeObjectURL(url),
    // Static files of this site only: a GET, nothing else.
    fetchAsset:
      typeof g.fetch === 'function'
        ? (url) =>
            (g.fetch as NonNullable<BrowserGlobals['fetch']>)(url, { credentials: 'same-origin' })
        : undefined,
    recognitionOnDevice: onDeviceProbe(RecognitionCtor),
    storage: safeStorage(g),
    platform: detectPlatform({
      userAgent: nav?.userAgent ?? '',
      platform: nav?.platform,
      maxTouchPoints: nav?.maxTouchPoints,
      standalone,
      brands: nav?.userAgentData?.brands?.map((b) => b.brand),
      brave: nav?.brave !== undefined,
    }),
    online: () => nav?.onLine !== false,
    now: () => (g.performance ? g.performance.now() : Date.now()),
    onNextGesture: g.addEventListener
      ? (listener) => {
          let active = true;
          const off = () => {
            if (!active) return;
            active = false;
            for (const type of GESTURE_EVENTS) g.removeEventListener?.(type, fire, true);
          };
          const fire = () => {
            off();
            listener();
          };
          for (const type of GESTURE_EVENTS) g.addEventListener?.(type, fire, true);
          return off;
        }
      : undefined,
    onConnectivityChange: g.addEventListener
      ? (listener) => {
          g.addEventListener?.('online', listener);
          g.addEventListener?.('offline', listener);
          return () => {
            g.removeEventListener?.('online', listener);
            g.removeEventListener?.('offline', listener);
          };
        }
      : undefined,
  };
}
