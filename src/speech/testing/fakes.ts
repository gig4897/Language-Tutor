/**
 * Fakes for the browser speech/audio APIs and the model hub, for unit tests.
 * Everything is driven by timers so tests can use Vitest's fake clock.
 */
import type { ActiveEndpoint, ModelConnection, ModelHub, ProviderPreset } from '@/contracts/model';
import { detectPlatform } from '../env';
import type {
  AnalyserLike,
  AudioContextLike,
  AudioElementLike,
  PlatformInfo,
  RecognitionLike,
  RecognitionResultLike,
  RecorderCtor,
  RecorderLike,
  SpeechEnv,
  StreamLike,
  SynthLike,
  UtteranceLike,
  VoiceLike,
} from '../env';

/* ─────────────── platforms ─────────────── */

const UA = {
  desktopChrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  opera:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0',
  androidChrome:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  androidWebView:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36',
  iosSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iosStandalone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  iosChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1',
  desktopSafari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  firefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
};

export const USER_AGENTS = UA;

export const PLATFORMS = {
  desktopChrome: detectPlatform({ userAgent: UA.desktopChrome }),
  edge: detectPlatform({ userAgent: UA.edge }),
  opera: detectPlatform({ userAgent: UA.opera }),
  brave: detectPlatform({ userAgent: UA.desktopChrome, brave: true }),
  androidChrome: detectPlatform({ userAgent: UA.androidChrome }),
  androidWebView: detectPlatform({ userAgent: UA.androidWebView }),
  iosSafari: detectPlatform({ userAgent: UA.iosSafari }),
  iosStandalone: detectPlatform({ userAgent: UA.iosStandalone, standalone: true }),
  iosChrome: detectPlatform({ userAgent: UA.iosChrome }),
  iPadDesktopMode: detectPlatform({
    userAgent: UA.desktopSafari,
    platform: 'MacIntel',
    maxTouchPoints: 5,
  }),
  desktopSafari: detectPlatform({
    userAgent: UA.desktopSafari,
    platform: 'MacIntel',
    maxTouchPoints: 0,
  }),
  firefox: detectPlatform({ userAgent: UA.firefox }),
} satisfies Record<string, PlatformInfo>;

/* ─────────────── speech synthesis ─────────────── */

export function voice(name: string, lang: string, options: Partial<VoiceLike> = {}): VoiceLike {
  return {
    name,
    lang,
    voiceURI: options.voiceURI ?? name,
    localService: options.localService ?? true,
    default: options.default ?? false,
  };
}

export class FakeSynth implements SynthLike {
  speaking = false;
  pending = false;
  paused = false;
  /** Every utterance handed to speak(), in order. */
  readonly spoken: UtteranceLike[] = [];
  cancels = 0;
  /**
   * auto: start at once, end after 10 ms per character;
   * manual: the test calls start()/end()/boundary()/fail();
   * swallow: accept the utterance and do nothing (locked audio);
   * noEnd: start but never end (the Chrome bug).
   */
  mode: 'auto' | 'manual' | 'swallow' | 'noEnd' = 'auto';
  private voiceList: VoiceLike[];
  private readonly listeners = new Set<() => void>();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  constructor(voices: VoiceLike[] = []) {
    this.voiceList = voices;
  }

  getVoices(): VoiceLike[] {
    return this.voiceList;
  }

  /** Replace the voice list and fire `voiceschanged`. */
  setVoices(voices: VoiceLike[], fire = true): void {
    this.voiceList = voices;
    if (fire) for (const listener of [...this.listeners]) listener();
  }

  addEventListener(_type: 'voiceschanged', listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: 'voiceschanged', listener: () => void): void {
    this.listeners.delete(listener);
  }

  get listenerCount(): number {
    return this.listeners.size;
  }

  speak(utterance: UtteranceLike): void {
    this.spoken.push(utterance);
    if (this.mode === 'swallow') return;
    if (this.mode === 'manual') {
      this.pending = true;
      return;
    }
    this.later(0, () => this.start(utterance));
    if (this.mode === 'auto') this.later(utterance.text.length * 10, () => this.end(utterance));
  }

  private later(ms: number, run: () => void): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      run();
    }, ms);
    this.timers.add(timer);
  }

  cancel(): void {
    this.cancels += 1;
    this.speaking = false;
    this.pending = false;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  resume(): void {
    this.paused = false;
  }

  start(utterance: UtteranceLike): void {
    this.pending = false;
    this.speaking = true;
    utterance.onstart?.();
  }

  boundary(utterance: UtteranceLike, charIndex: number, name: string | undefined = 'word'): void {
    utterance.onboundary?.({ name, charIndex });
  }

  end(utterance: UtteranceLike): void {
    this.speaking = false;
    this.pending = false;
    utterance.onend?.();
  }

  fail(utterance: UtteranceLike, error: string): void {
    this.speaking = false;
    this.pending = false;
    utterance.onerror?.({ error });
  }

  /** Text of everything spoken that was not the silent unlock utterance. */
  get texts(): string[] {
    return this.spoken.filter((u) => u.volume > 0).map((u) => u.text);
  }
}

export function fakeUtterance(text: string): UtteranceLike {
  return {
    text,
    lang: '',
    voice: null,
    rate: 1,
    pitch: 1,
    volume: 1,
    onstart: null,
    onend: null,
    onerror: null,
    onboundary: null,
  };
}

/* ─────────────── audio element ─────────────── */

export class FakeAudio implements AudioElementLike {
  src = '';
  playbackRate = 1;
  defaultPlaybackRate = 1;
  preservesPitch = false;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  /** Sources passed to play(), in order. */
  readonly plays: string[] = [];
  pauses = 0;
  /** Reject play() with an error of this name (e.g. "NotAllowedError"). */
  playError: string | null = null;
  /** End playback automatically this long after play(); null = the test calls end(). */
  autoEndMs: number | null = 20;

  play(): Promise<void> {
    this.plays.push(this.src);
    if (this.playError) {
      const error = new Error('play() failed');
      error.name = this.playError;
      return Promise.reject(error);
    }
    if (this.autoEndMs !== null) {
      const source = this.src;
      setTimeout(() => {
        if (this.src === source) this.end();
      }, this.autoEndMs);
    }
    return Promise.resolve();
  }

  pause(): void {
    this.pauses += 1;
  }

  end(): void {
    this.onended?.();
  }
}

/* ─────────────── microphone ─────────────── */

export class FakeStream implements StreamLike {
  readonly tracks = [
    {
      stopped: false,
      stop() {
        this.stopped = true;
      },
    },
  ];

  getTracks() {
    return this.tracks;
  }

  get released(): boolean {
    return this.tracks.every((t) => t.stopped);
  }
}

export interface FakeRecorderClass extends RecorderCtor {
  instances: FakeRecorder[];
}

export class FakeRecorder implements RecorderLike {
  state = 'inactive';
  mimeType: string;
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  startArgs: Array<number | undefined> = [];

  constructor(
    readonly stream: StreamLike,
    readonly options: { mimeType?: string; audioBitsPerSecond?: number } | undefined,
    private readonly bytes: number,
    fallbackMime: string,
  ) {
    this.mimeType = options?.mimeType ?? fallbackMime;
  }

  start(timeslice?: number): void {
    this.startArgs.push(timeslice);
    this.state = 'recording';
  }

  stop(): void {
    if (this.state === 'inactive') return;
    this.state = 'inactive';
    // Real recorders deliver the data and the stop event asynchronously.
    void Promise.resolve().then(() => {
      this.ondataavailable?.({
        data: new Blob([new Uint8Array(this.bytes)], { type: this.mimeType }),
      });
      this.onstop?.();
    });
  }
}

/** A MediaRecorder class supporting the given mime types. */
export function fakeRecorderClass(
  options: { supported?: string[]; bytes?: number; fallbackMime?: string } = {},
): FakeRecorderClass {
  const supported = options.supported ?? ['audio/webm;codecs=opus', 'audio/webm'];
  const bytes = options.bytes ?? 4000;
  const fallbackMime = options.fallbackMime ?? supported[0] ?? 'audio/webm';
  class Recorder extends FakeRecorder {
    static instances: FakeRecorder[] = [];
    static isTypeSupported(type: string): boolean {
      return supported.includes(type);
    }
    constructor(
      stream: StreamLike,
      recorderOptions?: { mimeType?: string; audioBitsPerSecond?: number },
    ) {
      super(stream, recorderOptions, bytes, fallbackMime);
      Recorder.instances.push(this);
    }
  }
  return Recorder;
}

/** An AudioContext whose analyser reports whatever level the test sets. */
export class FakeAudioGraph {
  /** Current microphone level (RMS) the analyser reports. */
  level = 0.002;
  state = 'running';
  contexts = 0;
  closed = 0;

  create = (): AudioContextLike => {
    this.contexts += 1;
    const graph = this;
    const analyser: AnalyserLike = {
      fftSize: 2048,
      getFloatTimeDomainData(data: Float32Array) {
        data.fill(graph.state === 'running' ? graph.level : 0);
      },
      getByteTimeDomainData(data: Uint8Array) {
        data.fill(128);
      },
    };
    return {
      get state() {
        return graph.state;
      },
      resume: () => Promise.resolve(),
      close: () => {
        graph.closed += 1;
        return Promise.resolve();
      },
      createMediaStreamSource: () => ({ connect: () => undefined, disconnect: () => undefined }),
      createAnalyser: () => analyser,
    };
  };
}

/* ─────────────── built-in recognition ─────────────── */

export class FakeRecognition implements RecognitionLike {
  /** Set by the caller when recognition must stay on the device. */
  processLocally?: boolean;
  lang = '';
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onstart: (() => void) | null = null;
  onresult: RecognitionLike['onresult'] = null;
  onerror: RecognitionLike['onerror'] = null;
  onend: (() => void) | null = null;
  onspeechstart: (() => void) | null = null;
  onspeechend: (() => void) | null = null;
  started = 0;
  stops = 0;
  aborts = 0;
  /** Fire `end` by itself shortly after stop(), like a real engine. */
  autoEnd = true;
  private results: RecognitionResultLike[] = [];

  start(): void {
    this.started += 1;
    void Promise.resolve().then(() => this.onstart?.());
  }

  stop(): void {
    this.stops += 1;
    if (this.autoEnd) void Promise.resolve().then(() => this.onend?.());
  }

  abort(): void {
    this.aborts += 1;
  }

  /** Deliver a result (interim results replace the previous interim one, like Chrome). */
  result(transcript: string, isFinal: boolean, confidence = isFinal ? 0.9 : 0): void {
    const last = this.results[this.results.length - 1];
    const entry: RecognitionResultLike = { isFinal, length: 1, 0: { transcript, confidence } };
    if (last && !last.isFinal) this.results[this.results.length - 1] = entry;
    else this.results.push(entry);
    const results = [...this.results];
    this.onresult?.({
      resultIndex: results.length - 1,
      results: Object.assign(results, { length: results.length }),
    });
  }

  error(error: string): void {
    this.onerror?.({ error });
  }

  end(): void {
    this.onend?.();
  }
}

/* ─────────────── environment ─────────────── */

export interface FakeEnv extends SpeechEnv {
  synthFake: FakeSynth;
  audios: FakeAudio[];
  graph: FakeAudioGraph;
  streams: FakeStream[];
  recognitions: FakeRecognition[];
  recorders: FakeRecorderClass;
  /** Flip connectivity and notify listeners. */
  setOnline(online: boolean): void;
  /** Simulate the learner's first tap. */
  gesture(): void;
  urls: { created: string[]; revoked: string[] };
  micError: string | null;
}

export interface FakeEnvOptions {
  platform?: PlatformInfo;
  voices?: VoiceLike[];
  /** Leave these APIs out, as a browser without them would. */
  without?: Array<'synth' | 'audio' | 'mic' | 'recorder' | 'audioContext' | 'recognition'>;
  recorder?: Parameters<typeof fakeRecorderClass>[0];
}

/** A complete fake browser. By default: desktop Chrome with every API present and no voices. */
export function fakeEnv(options: FakeEnvOptions = {}): FakeEnv {
  const without = new Set(options.without ?? []);
  const synthFake = new FakeSynth(options.voices ?? []);
  const audios: FakeAudio[] = [];
  const graph = new FakeAudioGraph();
  const streams: FakeStream[] = [];
  const recognitions: FakeRecognition[] = [];
  const recorders = fakeRecorderClass(options.recorder);
  const urls = { created: [] as string[], revoked: [] as string[] };
  const connectivity = new Set<() => void>();
  const gestures = new Set<() => void>();
  let online = true;
  let urlCount = 0;

  const env: FakeEnv = {
    synthFake,
    audios,
    graph,
    streams,
    recognitions,
    recorders,
    urls,
    micError: null,
    synth: without.has('synth') ? undefined : synthFake,
    createUtterance: without.has('synth') ? undefined : fakeUtterance,
    createAudio: without.has('audio')
      ? undefined
      : () => {
          const audio = new FakeAudio();
          audios.push(audio);
          return audio;
        },
    getUserMedia: without.has('mic')
      ? undefined
      : () => {
          if (env.micError) {
            const error = new Error('getUserMedia failed');
            error.name = env.micError;
            return Promise.reject(error);
          }
          const stream = new FakeStream();
          streams.push(stream);
          return Promise.resolve(stream);
        },
    Recorder: without.has('recorder') ? undefined : recorders,
    createAudioContext: without.has('audioContext') ? undefined : graph.create,
    createRecognition: without.has('recognition')
      ? undefined
      : () => {
          const recognition = new FakeRecognition();
          recognitions.push(recognition);
          return recognition;
        },
    createObjectURL: () => {
      urlCount += 1;
      const url = `blob:fake/${urlCount}`;
      urls.created.push(url);
      return url;
    },
    revokeObjectURL: (url) => {
      urls.revoked.push(url);
    },
    platform: options.platform ?? PLATFORMS.desktopChrome,
    online: () => online,
    now: () => Date.now(),
    onNextGesture: (listener) => {
      const once = () => {
        gestures.delete(once);
        listener();
      };
      gestures.add(once);
      return () => gestures.delete(once);
    },
    onConnectivityChange: (listener) => {
      connectivity.add(listener);
      return () => connectivity.delete(listener);
    },
    setOnline(next) {
      online = next;
      for (const listener of [...connectivity]) listener();
    },
    gesture() {
      for (const listener of [...gestures]) listener();
    },
  };
  return env;
}

/* ─────────────── model hub ─────────────── */

export const OPENAI_PRESET: ProviderPreset = {
  id: 'openai',
  name: 'OpenAI',
  protocol: 'openai-compatible',
  baseUrl: 'https://api.openai.com/v1',
  auth: 'key',
  models: ['gpt-5'],
  blurb: 'Test preset',
  selfHosted: false,
  speech: {
    ttsModel: 'gpt-4o-mini-tts',
    ttsVoices: ['alloy', 'nova', 'onyx'],
    sttModel: 'whisper-1',
  },
};

/** A provider with a chat model but no audio endpoints (e.g. Anthropic). */
export const TEXT_ONLY_PRESET: ProviderPreset = {
  id: 'anthropic',
  name: 'Anthropic',
  protocol: 'anthropic',
  baseUrl: 'https://api.anthropic.com',
  auth: 'key',
  models: ['claude-sonnet-5-6'],
  blurb: 'Test preset',
  selfHosted: false,
};

export function fakeConnection(overrides: Partial<ModelConnection> = {}): ModelConnection {
  return {
    id: 'conn-1',
    preset: 'openai',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-5',
    label: 'Test connection',
    reach: 'public',
    hasKey: true,
    createdAt: 0,
    ...overrides,
  };
}

export interface RecordedRequest {
  path: string;
  init: RequestInit | undefined;
}

export interface FakeModelHub extends ModelHub {
  requests: RecordedRequest[];
  /** How the endpoint answers; replace per test. */
  respond: (path: string, init: RequestInit | undefined) => Response | Promise<Response>;
  /** Switch the active connection (null = nothing connected) and notify subscribers. */
  connect(preset: ProviderPreset | null, connection?: Partial<ModelConnection>): void;
  disconnect(): void;
  endpointCalls: number;
}

/** Default answers: a few bytes of "mp3" for speech, a Whisper verbose_json for transcription. */
export function defaultRespond(path: string): Response {
  if (path === '/audio/speech') {
    return new Response(new Blob([new Uint8Array(1200)], { type: 'audio/mpeg' }), { status: 200 });
  }
  if (path === '/audio/transcriptions') {
    return new Response(
      JSON.stringify({
        text: 'hola mundo',
        duration: 1.4,
        words: [
          { word: 'hola', start: 0.2, end: 0.6 },
          { word: 'mundo', start: 0.7, end: 1.2 },
        ],
        segments: [{ start: 0.2, end: 1.2, avg_logprob: -0.2, no_speech_prob: 0.01 }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }
  return new Response('not found', { status: 404 });
}

export function fakeModelHub(
  preset: ProviderPreset | null = OPENAI_PRESET,
  connection: Partial<ModelConnection> = {},
): FakeModelHub {
  const listeners = new Set<() => void>();
  let active: { preset: ProviderPreset; connection: ModelConnection } | null = preset
    ? {
        preset,
        connection: fakeConnection({ preset: preset.id, protocol: preset.protocol, ...connection }),
      }
    : null;
  const unused = (): never => {
    throw new Error('not used by speech');
  };

  const hub: FakeModelHub = {
    requests: [],
    respond: defaultRespond,
    endpointCalls: 0,
    connect(nextPreset, nextConnection = {}) {
      active = nextPreset
        ? {
            preset: nextPreset,
            connection: fakeConnection({
              id: `conn-${nextPreset.id}`,
              preset: nextPreset.id,
              protocol: nextPreset.protocol,
              ...nextConnection,
            }),
          }
        : null;
      for (const listener of [...listeners]) listener();
    },
    disconnect() {
      hub.connect(null);
    },
    presets: () => [OPENAI_PRESET, TEXT_ONLY_PRESET],
    list: async () => (active ? [active.connection] : []),
    active: async () => null,
    test: unused,
    save: unused,
    update: unused,
    probe: unused,
    setActive: unused,
    remove: unused,
    beginOAuth: unused,
    completeOAuth: unused,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async activeEndpoint(): Promise<ActiveEndpoint | null> {
      hub.endpointCalls += 1;
      if (!active) return null;
      const { preset: currentPreset, connection: currentConnection } = active;
      return {
        connection: currentConnection,
        preset: currentPreset,
        request: async (path, init) => {
          hub.requests.push({ path, init });
          return hub.respond(path, init);
        },
      };
    },
  };
  return hub;
}

/** Let pending promise callbacks run (without moving the fake clock). */
export async function flush(times = 5): Promise<void> {
  for (let i = 0; i < times; i += 1) await Promise.resolve();
}
