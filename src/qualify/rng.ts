/**
 * Seeded randomness for item selection. Same seed → same exam, on every device and for every
 * model, which is what makes two models' scores comparable.
 */

/** 32-bit FNV-1a string hash. */
export function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export type Rng = () => number;

/** Deterministic PRNG (mulberry32) seeded from a string. */
export function createRng(seed: string): Rng {
  let a = hash32(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const a = out[i] as T;
    out[i] = out[j] as T;
    out[j] = a;
  }
  return out;
}

/** Up to `n` distinct items, in shuffled order. */
export function sample<T>(items: readonly T[], n: number, rng: Rng): T[] {
  return shuffle(items, rng).slice(0, Math.max(0, n));
}

/**
 * Stratified sample: `n` items spread as evenly as possible over the groups, in the order the
 * group keys are given. A group that runs short hands its share to the others.
 */
export function stratified<T>(items: readonly T[], keyOf: (item: T) => string, keys: readonly string[], n: number, rng: Rng): T[] {
  const pools = keys.map((key) => shuffle(items.filter((item) => keyOf(item) === key), rng));
  const out: T[] = [];
  let progressed = true;
  while (out.length < n && progressed) {
    progressed = false;
    for (const pool of pools) {
      if (out.length >= n) break;
      const next = pool.shift();
      if (next !== undefined) {
        out.push(next);
        progressed = true;
      }
    }
  }
  return out;
}
