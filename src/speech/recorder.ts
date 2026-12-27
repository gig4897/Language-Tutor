/**
 * Microphone capture: getUserMedia → MediaRecorder, with a live level meter that drives the
 * mic animation, ends the turn after trailing silence, and measures speaking time and pauses.
 */
import { SpeechError } from '@/contracts/speech';
import type { AudioContextLike, RecorderCtor, RecorderLike, SpeechEnv, StreamLike } from './env';
import { HINTS, micError } from './errors';
import { displayLevel, rmsOf, rmsOfBytes, TurnDetector } from './turnDetector';
import type { TurnStats } from './turnDetector';

/** Container/codec pairs MediaRecorder may offer, in the order Chromium and Firefox like them. */
export const MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
] as const;

/**
 * The recording format to ask for, or undefined to let the browser choose. Safari gets MP4/AAC
 * first (its native, long-proven format) even where it also reports WebM.
 */
export function pickMimeType(
  Recorder: Pick<RecorderCtor, 'isTypeSupported'>,
  preferMp4 = false,
): string | undefined {
  if (typeof Recorder.isTypeSupported !== 'function') return undefined;
  const order = preferMp4
    ? [
        ...MIME_CANDIDATES.filter((m) => m.startsWith('audio/mp4')),
        ...MIME_CANDIDATES.filter((m) => !m.startsWith('audio/mp4')),
      ]
    : [...MIME_CANDIDATES];
  for (const candidate of order) {
    try {
      if (Recorder.isTypeSupported(candidate)) return candidate;
    } catch {
      /* treat as unsupported */
    }
  }
  return undefined;
}

/** "audio/webm;codecs=opus" → "audio/webm". */
export function baseMime(mimeType: string): string {
  return (mimeType.split(';')[0] ?? '').trim().toLowerCase();
}

/** File extension transcription endpoints use to recognise the container. */
export function extensionFor(mimeType: string): string {
  const base = baseMime(mimeType);
  if (base.includes('webm')) return 'webm';
  if (base.includes('mp4') || base.includes('m4a') || base.includes('aac')) return 'mp4';
  if (base.includes('ogg')) return 'ogg';
  if (base.includes('wav')) return 'wav';
  if (base.includes('mpeg') || base.includes('mp3')) return 'mp3';
  if (base.includes('flac')) return 'flac';
  return 'webm';
}

const METER_INTERVAL_MS = 50;

/** Samples the microphone level through a WebAudio analyser. Entirely optional: failures are silent. */
export class LevelMeter {
  private context: AudioContextLike | null = null;
  private source: { disconnect(): void } | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly env: SpeechEnv,
    private readonly stream: StreamLike,
    private readonly onFrame: (rms: number) => void,
  ) {}

  start(): void {
    if (!this.env.createAudioContext || this.timer) return;
    try {
      const context = this.env.createAudioContext();
      this.context = context;
      // On iOS a context created outside a tap starts suspended; an open microphone lets it run.
      const wake = () => {
        if (context.state === 'suspended') context.resume().catch(() => undefined);
      };
      wake();
      const source = context.createMediaStreamSource(this.stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      this.source = source;
      const floats = analyser.getFloatTimeDomainData ? new Float32Array(analyser.fftSize) : null;
      const bytes = floats ? null : new Uint8Array(analyser.fftSize);
      this.timer = setInterval(() => {
        wake();
        if (floats) {
          analyser.getFloatTimeDomainData!(floats);
          this.onFrame(rmsOf(floats));
        } else if (bytes) {
          analyser.getByteTimeDomainData(bytes);
          this.onFrame(rmsOfBytes(bytes));
        }
      }, METER_INTERVAL_MS);
    } catch {
      this.stop();
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    try {
      this.source?.disconnect();
    } catch {
      /* ignore */
    }
    this.source = null;
    const context = this.context;
    this.context = null;
    if (context && context.state !== 'closed') context.close().catch(() => undefined);
  }
}

export interface CaptureOptions {
  silenceMs: number;
  maxMs: number;
  onLevel?: (level: number) => void;
  /** The turn ended by itself: trailing silence after speech, or the hard time limit. */
  onAutoEnd: (reason: 'silence' | 'max') => void;
}

export interface CaptureResult {
  blob: Blob;
  /** Container type without codec parameters, e.g. "audio/webm". */
  mimeType: string;
  /** Wall-clock length of the recording, ms. */
  wallMs: number;
  stats: TurnStats;
}

/** If MediaRecorder never reports `stop`, give up waiting and use what arrived. */
const STOP_TIMEOUT_MS = 3000;

function release(stream: StreamLike): void {
  try {
    for (const track of stream.getTracks()) track.stop();
  } catch {
    /* ignore */
  }
}

/** One open microphone recording. */
export class MicCapture {
  private readonly chunks: Blob[] = [];
  private readonly detector: TurnDetector;
  private readonly meter: LevelMeter;
  private readonly startedAt: number;
  private maxTimer: ReturnType<typeof setTimeout> | null;
  private result: Promise<CaptureResult> | null = null;
  private closed = false;

  private constructor(
    private readonly env: SpeechEnv,
    private readonly stream: StreamLike,
    private readonly recorder: RecorderLike,
    private readonly requestedMime: string | undefined,
    private readonly options: CaptureOptions,
  ) {
    this.detector = new TurnDetector({ silenceMs: options.silenceMs });
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) this.chunks.push(event.data);
    };
    // No timeslice: Safari only writes a complete, seekable MP4 when it records in one piece.
    recorder.start();
    this.startedAt = env.now();
    this.meter = new LevelMeter(env, stream, (rms) => {
      if (this.closed) return;
      this.detector.push(rms, env.now() - this.startedAt);
      options.onLevel?.(displayLevel(rms));
      if (this.detector.shouldEnd) options.onAutoEnd('silence');
    });
    this.meter.start();
    this.maxTimer = setTimeout(() => options.onAutoEnd('max'), options.maxMs);
  }

  /** Ask for the microphone and start recording. Rejects with mic-denied / mic-unavailable. */
  static async open(env: SpeechEnv, options: CaptureOptions): Promise<MicCapture> {
    const { getUserMedia, Recorder } = env;
    if (!getUserMedia || !Recorder) {
      throw new SpeechError(
        'mic-unavailable',
        'Recording is not supported in this browser.',
        HINTS.micUnavailable,
      );
    }
    let stream: StreamLike;
    try {
      stream = await getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
    } catch (error) {
      throw micError(error);
    }
    const mimeType = pickMimeType(Recorder, env.platform.engine === 'webkit');
    let recorder: RecorderLike;
    try {
      recorder = mimeType
        ? new Recorder(stream, { mimeType, audioBitsPerSecond: 48_000 })
        : new Recorder(stream);
    } catch {
      try {
        recorder = new Recorder(stream);
      } catch (error) {
        release(stream);
        throw micError(error);
      }
    }
    try {
      return new MicCapture(env, stream, recorder, mimeType, options);
    } catch (error) {
      release(stream);
      throw micError(error);
    }
  }

  private shutDown(): void {
    this.closed = true;
    if (this.maxTimer) clearTimeout(this.maxTimer);
    this.maxTimer = null;
    this.meter.stop();
    this.options.onLevel?.(0);
  }

  /** Stop recording and hand back the audio. Safe to call more than once. */
  stop(): Promise<CaptureResult> {
    this.result ??= new Promise<CaptureResult>((resolve) => {
      const wallMs = Math.max(0, this.env.now() - this.startedAt);
      const stats = this.detector.stats();
      this.shutDown();
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(guard);
        this.recorder.onstop = null;
        release(this.stream);
        const type = baseMime(
          this.recorder.mimeType || this.requestedMime || this.chunks[0]?.type || 'audio/webm',
        );
        resolve({ blob: new Blob(this.chunks, { type }), mimeType: type, wallMs, stats });
      };
      const guard = setTimeout(finish, STOP_TIMEOUT_MS);
      if (this.recorder.state === 'inactive') {
        finish();
        return;
      }
      this.recorder.onstop = finish;
      this.recorder.onerror = finish;
      try {
        this.recorder.stop();
      } catch {
        finish();
      }
    });
    return this.result;
  }

  /** Stop and throw the audio away. */
  cancel(): void {
    if (this.result) return;
    this.shutDown();
    this.recorder.ondataavailable = null;
    this.recorder.onstop = null;
    this.recorder.onerror = null;
    try {
      if (this.recorder.state !== 'inactive') this.recorder.stop();
    } catch {
      /* ignore */
    }
    release(this.stream);
    this.chunks.length = 0;
  }
}
