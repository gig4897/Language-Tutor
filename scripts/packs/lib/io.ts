/** Streaming readers for the large raw files (gzip, bzip2, plain) and small write helpers. */
import { spawn } from 'node:child_process';
import { createReadStream, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';

function open(path: string): { stream: Readable; done: Promise<void> } {
  if (path.endsWith('.gz')) return { stream: createReadStream(path).pipe(createGunzip()), done: Promise.resolve() };
  if (path.endsWith('.bz2')) {
    // Node has no built-in bzip2; the system tool is everywhere the builder runs.
    const child = spawn('bzip2', ['-dc', path], { stdio: ['ignore', 'pipe', 'inherit'] });
    const done = new Promise<void>((resolve, reject) => {
      child.on('error', (e) => reject(new Error(`bzip2 is required to read ${path}: ${e.message}`)));
      child.on('close', (code) => (code === 0 || code === null ? resolve() : reject(new Error(`bzip2 exited with ${code} on ${path}`))));
    });
    return { stream: child.stdout, done };
  }
  return { stream: createReadStream(path), done: Promise.resolve() };
}

/** Yield the lines of a (possibly compressed) UTF-8 text file without loading it whole. */
export async function* readLines(path: string): AsyncGenerator<string> {
  const { stream, done } = open(path);
  const rl = createInterface({ input: stream, crlfDelay: Infinity });
  for await (const line of rl) yield line;
  await done;
}

export function writeJson(path: string, value: unknown): number {
  mkdirSync(dirname(path), { recursive: true });
  const text = JSON.stringify(value);
  writeFileSync(path, text);
  return Buffer.byteLength(text);
}

/** Small seeded PRNG (mulberry32) so quality samples are the same on every run. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
