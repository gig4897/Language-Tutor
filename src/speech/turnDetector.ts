/**
 * Decides when a learner's spoken turn is over, from a stream of microphone levels, and
 * measures what the fluency model needs: how long they spoke and how much of it was pauses.
 *
 * Pure and clock-free: feed it `(rms, timeMs)` frames. End-of-turn only ever follows speech —
 * a learner may think for as long as they like before starting, so there is no "you said
 * nothing" timeout here (the caller's `maxMs` is the only hard stop).
 */

export interface TurnDetectorOptions {
  /** Trailing silence that ends the turn, ms. */
  silenceMs: number;
  /** Speech must last this long before it counts (ignores clicks and taps), ms. */
  minSpeechMs?: number;
  /** A gap longer than this inside the turn counts as a pause, ms. */
  pauseMs?: number;
}

export interface TurnStats {
  /** False when the level stream carried no signal at all (analyser not running, muted input). */
  measurable: boolean;
  heardSpeech: boolean;
  /** Loudest level seen (RMS). Well below the speech threshold means nobody spoke. */
  peakRms: number;
  /** From the first to the last moment of speech, ms (0 if none was heard). */
  speechSpanMs: number;
  /** Share of that span spent in pauses longer than `pauseMs`. */
  pauseRatio: number | undefined;
}

/** Level thresholds (RMS of samples in -1..1). */
const MIN_THRESHOLD = 0.012;
const MAX_THRESHOLD = 0.04;
const INITIAL_FLOOR = 0.004;
/** The noise floor follows quiet instantly and creeps up by this factor per 50 ms of sound. */
const FLOOR_RISE_PER_50MS = 1.02;
/** Anything below this is digital silence: a real microphone always has some noise. */
const SIGNAL_EPSILON = 1e-5;

export class TurnDetector {
  private readonly silenceMs: number;
  private readonly minSpeechMs: number;
  private readonly pauseMs: number;

  private floor = INITIAL_FLOOR;
  private lastTime: number | null = null;
  private sawSignal = false;
  private peak = 0;

  /** Start of the current unbroken run of loud frames, before it has lasted `minSpeechMs`. */
  private candidateSince: number | null = null;
  private speechStart: number | null = null;
  private lastVoiceAt: number | null = null;
  private pausedMs = 0;
  private now = 0;

  constructor(options: TurnDetectorOptions) {
    this.silenceMs = options.silenceMs;
    this.minSpeechMs = options.minSpeechMs ?? 120;
    this.pauseMs = options.pauseMs ?? 250;
  }

  /** Current speech threshold: a multiple of the tracked noise floor, within fixed bounds. */
  get threshold(): number {
    return Math.min(MAX_THRESHOLD, Math.max(MIN_THRESHOLD, this.floor * 3));
  }

  push(rms: number, timeMs: number): void {
    const dt = this.lastTime === null ? 50 : Math.max(0, timeMs - this.lastTime);
    this.lastTime = timeMs;
    this.now = timeMs;
    if (rms > SIGNAL_EPSILON) this.sawSignal = true;
    if (rms > this.peak) this.peak = rms;

    const loud = rms >= this.threshold;
    // Minimum tracking: drop to any quieter level at once, rise slowly while it stays loud.
    this.floor = Math.min(rms, this.floor * Math.pow(FLOOR_RISE_PER_50MS, dt / 50) + 1e-6);
    this.floor = Math.max(this.floor, SIGNAL_EPSILON);

    if (!loud) {
      this.candidateSince = null;
      return;
    }
    this.candidateSince ??= timeMs;
    const confirmed = this.speechStart !== null || timeMs - this.candidateSince >= this.minSpeechMs;
    if (!confirmed) return;

    if (this.speechStart === null) {
      this.speechStart = this.candidateSince;
    } else if (this.lastVoiceAt !== null) {
      const gap = this.candidateSince - this.lastVoiceAt;
      // Count each gap once, when speech resumes after it.
      if (gap > this.pauseMs && this.candidateSince === timeMs) this.pausedMs += gap;
    }
    this.lastVoiceAt = timeMs;
  }

  get heardSpeech(): boolean {
    return this.speechStart !== null;
  }

  /** True once speech has been heard and then `silenceMs` of quiet has followed it. */
  get shouldEnd(): boolean {
    return this.lastVoiceAt !== null && this.now - this.lastVoiceAt >= this.silenceMs;
  }

  stats(): TurnStats {
    if (this.speechStart === null || this.lastVoiceAt === null) {
      return {
        measurable: this.sawSignal,
        heardSpeech: false,
        peakRms: this.peak,
        speechSpanMs: 0,
        pauseRatio: undefined,
      };
    }
    const span = Math.max(0, this.lastVoiceAt - this.speechStart);
    return {
      measurable: true,
      heardSpeech: true,
      peakRms: this.peak,
      speechSpanMs: span,
      pauseRatio: span > 0 ? Math.min(1, this.pausedMs / span) : 0,
    };
  }
}

/** Below this peak level a (working) microphone picked up nothing worth transcribing. */
export const SILENT_PEAK = MIN_THRESHOLD / 2;

/** Root-mean-square level of a block of samples in -1..1. */
export function rmsOf(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i]!;
    sum += s * s;
  }
  return Math.sqrt(sum / samples.length);
}

/** Same for unsigned 8-bit samples centred on 128 (older analysers). */
export function rmsOfBytes(samples: Uint8Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const s = (samples[i]! - 128) / 128;
    sum += s * s;
  }
  return Math.sqrt(sum / samples.length);
}

/** Map an RMS level to 0..1 for the microphone animation (roughly perceptual). */
export function displayLevel(rms: number): number {
  return Math.min(1, Math.sqrt(Math.max(0, rms)) * 1.6);
}
