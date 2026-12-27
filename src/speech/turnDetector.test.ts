import { describe, expect, it } from 'vitest';
import { displayLevel, rmsOf, rmsOfBytes, SILENT_PEAK, TurnDetector } from './turnDetector';

const QUIET = 0.002;
const SPEECH = 0.15;

/** Feed `ms` of a constant level in 50 ms frames, starting at `from`. Returns the end time. */
function feed(detector: TurnDetector, level: number, from: number, ms: number): number {
  let t = from;
  for (; t < from + ms; t += 50) detector.push(level, t);
  return t;
}

describe('TurnDetector', () => {
  it('ends the turn after trailing silence — but only once speech was heard', () => {
    const detector = new TurnDetector({ silenceMs: 1000 });
    let t = feed(detector, QUIET, 0, 5000); // five seconds of thinking
    expect(detector.heardSpeech).toBe(false);
    expect(detector.shouldEnd).toBe(false);

    t = feed(detector, SPEECH, t, 800);
    expect(detector.heardSpeech).toBe(true);
    expect(detector.shouldEnd).toBe(false);

    t = feed(detector, QUIET, t, 900);
    expect(detector.shouldEnd).toBe(false);
    feed(detector, QUIET, t, 200);
    expect(detector.shouldEnd).toBe(true);
  });

  it('ignores a click shorter than the minimum speech length', () => {
    const detector = new TurnDetector({ silenceMs: 500 });
    let t = feed(detector, QUIET, 0, 500);
    t = feed(detector, SPEECH, t, 50); // one loud frame
    feed(detector, QUIET, t, 2000);
    expect(detector.heardSpeech).toBe(false);
    expect(detector.shouldEnd).toBe(false);
  });

  it('measures the speaking span and the share of it spent in pauses over 250 ms', () => {
    const detector = new TurnDetector({ silenceMs: 5000 });
    let t = feed(detector, QUIET, 0, 1000); // leading silence does not count
    t = feed(detector, SPEECH, t, 1000);
    t = feed(detector, QUIET, t, 600); // a pause
    t = feed(detector, SPEECH, t, 1000);
    t = feed(detector, QUIET, t, 150); // too short to be a pause
    t = feed(detector, SPEECH, t, 500);
    feed(detector, QUIET, t, 1000); // trailing silence does not count

    const stats = detector.stats();
    expect(stats.heardSpeech).toBe(true);
    expect(stats.measurable).toBe(true);
    // Speech ran from 1000 to 4200 ms (last loud frame), give or take a frame.
    expect(stats.speechSpanMs).toBeGreaterThanOrEqual(3150);
    expect(stats.speechSpanMs).toBeLessThanOrEqual(3250);
    // One 600 ms pause (measured between loud frames: 650 ms) over ~3200 ms.
    expect(stats.pauseRatio).toBeGreaterThan(0.17);
    expect(stats.pauseRatio).toBeLessThan(0.23);
  });

  it('reports a dead level stream as not measurable and never ends the turn on it', () => {
    const detector = new TurnDetector({ silenceMs: 300 });
    feed(detector, 0, 0, 10_000);
    expect(detector.shouldEnd).toBe(false);
    expect(detector.stats()).toEqual({
      measurable: false,
      heardSpeech: false,
      peakRms: 0,
      speechSpanMs: 0,
      pauseRatio: undefined,
    });
  });

  it('knows a working but silent microphone from a dead one', () => {
    const detector = new TurnDetector({ silenceMs: 300 });
    feed(detector, QUIET, 0, 3000);
    const stats = detector.stats();
    expect(stats.measurable).toBe(true);
    expect(stats.heardSpeech).toBe(false);
    expect(stats.peakRms).toBeLessThan(SILENT_PEAK);
  });

  it('adapts to steady background noise instead of hearing it as speech forever', () => {
    const detector = new TurnDetector({ silenceMs: 800 });
    // A noisy room: 0.02 RMS throughout, with speech well above it.
    let t = feed(detector, 0.02, 0, 6000);
    t = feed(detector, 0.2, t, 1000);
    feed(detector, 0.02, t, 4000);
    expect(detector.heardSpeech).toBe(true);
    expect(detector.shouldEnd).toBe(true);
  });

  it('keeps the threshold inside safe bounds', () => {
    const detector = new TurnDetector({ silenceMs: 800 });
    expect(detector.threshold).toBeGreaterThanOrEqual(0.012);
    feed(detector, 0.5, 0, 20_000); // constant loud input must not push the bar out of reach
    expect(detector.threshold).toBeLessThanOrEqual(0.04);
  });
});

describe('level helpers', () => {
  it('computes RMS for float and byte samples', () => {
    expect(rmsOf(new Float32Array([0.5, -0.5, 0.5, -0.5]))).toBeCloseTo(0.5);
    expect(rmsOf(new Float32Array(0))).toBe(0);
    expect(rmsOfBytes(new Uint8Array([128, 128, 128]))).toBe(0);
    expect(rmsOfBytes(new Uint8Array([192, 64]))).toBeCloseTo(0.5);
  });

  it('maps levels into 0..1 for display', () => {
    expect(displayLevel(0)).toBe(0);
    expect(displayLevel(1)).toBe(1);
    expect(displayLevel(0.05)).toBeGreaterThan(0.3);
    expect(displayLevel(0.05)).toBeLessThan(0.4);
  });
});
