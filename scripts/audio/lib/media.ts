/**
 * Mechanical checks on a clip, using ffmpeg: does it decode, is there sound in it, how long is
 * it, and how much silence sits before and after the speech. Trimming copies whole MP3 frames
 * (no re-encoding), so the audio that remains is bit-for-bit what the service returned.
 */
import { execFile } from 'node:child_process';

const RATE = 16_000;
const FRAME = 160; // 10 ms

export interface ClipMeasure {
  durationMs: number;
  /** Silence before the first sound, ms. */
  leadMs: number;
  /** Silence after the last sound, ms. */
  trailMs: number;
  /** From first to last sound, ms. */
  speechMs: number;
  /** Longest silent stretch inside the speech, ms. */
  longestGapMs: number;
  /** Peak amplitude 0..1. */
  peak: number;
}

function run(args: string[], encoding: 'buffer'): Promise<Buffer> {
  return new Promise((done, fail) => {
    execFile('ffmpeg', args, { encoding, maxBuffer: 256 * 1024 * 1024 }, (error, stdout) => {
      if (error) fail(new Error(`ffmpeg failed: ${String((error as Error).message).split('\n')[0]}`));
      else done(stdout as unknown as Buffer);
    });
  });
}

/** Decode to 16 kHz mono 16-bit PCM. Rejects if the file does not decode. */
export async function decode(file: string): Promise<Int16Array> {
  const raw = await run(['-v', 'error', '-i', file, '-f', 's16le', '-ac', '1', '-ar', String(RATE), '-'], 'buffer');
  return new Int16Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 2));
}

/** Measure silence and speech in decoded samples. Pure. */
export function measure(samples: Int16Array, rate = RATE): ClipMeasure {
  const frame = Math.round((FRAME * rate) / RATE);
  const frames = Math.floor(samples.length / frame);
  const level = new Float32Array(frames);
  let peak = 0;
  let loudest = 0;
  for (let f = 0; f < frames; f += 1) {
    let sum = 0;
    for (let i = f * frame; i < (f + 1) * frame; i += 1) {
      const v = (samples[i] as number) / 32768;
      sum += v * v;
      const a = Math.abs(v);
      if (a > peak) peak = a;
    }
    level[f] = Math.sqrt(sum / frame);
    if ((level[f] as number) > loudest) loudest = level[f] as number;
  }
  const durationMs = Math.round((samples.length / rate) * 1000);
  // "Sound" is anything within ~30 dB of the loudest frame, and above an absolute floor.
  const threshold = Math.max(0.003, loudest * 0.035);
  let first = -1;
  let last = -1;
  let gap = 0;
  let longest = 0;
  for (let f = 0; f < frames; f += 1) {
    if ((level[f] as number) > threshold) {
      if (first < 0) first = f;
      else if (gap > longest) longest = gap;
      last = f;
      gap = 0;
    } else if (first >= 0) gap += 1;
  }
  if (first < 0) return { durationMs, leadMs: durationMs, trailMs: 0, speechMs: 0, longestGapMs: 0, peak };
  const frameMs = (frame / rate) * 1000;
  return {
    durationMs,
    leadMs: Math.round(first * frameMs),
    trailMs: Math.max(0, Math.round(durationMs - (last + 1) * frameMs)),
    speechMs: Math.round((last - first + 1) * frameMs),
    longestGapMs: Math.round(longest * frameMs),
    peak,
  };
}

export async function measureFile(file: string): Promise<ClipMeasure> {
  return measure(await decode(file));
}

/** Copy the clip from `startMs` to `endMs` (frame-accurate, no re-encoding). */
export async function cut(input: string, output: string, startMs: number, endMs?: number): Promise<void> {
  const args = ['-v', 'error', '-y', '-ss', (startMs / 1000).toFixed(3)];
  if (endMs !== undefined) args.push('-to', (endMs / 1000).toFixed(3));
  args.push('-i', input, '-c', 'copy', '-map_metadata', '0', output);
  await run(args, 'buffer');
}

/** A 16 kHz mono WAV file from PCM samples. */
export function wav(samples: Int16Array, rate = RATE): Buffer {
  const bytes = samples.length * 2;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + bytes, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(bytes, 40);
  return Buffer.concat([header, Buffer.from(samples.buffer, samples.byteOffset, bytes)]);
}

export interface Joined {
  audio: Buffer;
  /** Where each clip sits in the joined audio, seconds. */
  spans: Array<{ start: number; end: number }>;
  seconds: number;
}

/** Clips one after another with a silent gap between them, as one WAV. Pure. */
export function join(clips: readonly Int16Array[], gapMs: number, rate = RATE): Joined {
  const gap = Math.round((rate * gapMs) / 1000);
  const total = clips.reduce((n, clip) => n + clip.length, 0) + gap * Math.max(0, clips.length - 1);
  const out = new Int16Array(total);
  const spans: Joined['spans'] = [];
  let at = 0;
  for (const clip of clips) {
    out.set(clip, at);
    spans.push({ start: at / rate, end: (at + clip.length) / rate });
    at += clip.length + gap;
  }
  return { audio: wav(out, rate), spans, seconds: total / rate };
}
