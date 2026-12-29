/** Small pure helpers shared across the tutor brain. No I/O, no model calls. */

/** 32-bit string hash (FNV-1a) — used to seed deterministic choices from a plan id. */
export function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic PRNG (mulberry32). Same seed → same activity, which keeps tests and retries stable. */
export function rng(seed: string | number): () => number {
  let a = typeof seed === 'number' ? seed >>> 0 : hash32(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const a = out[i] as T;
    out[i] = out[j] as T;
    out[j] = a;
  }
  return out;
}

export function pick<T>(items: readonly T[], random: () => number): T | undefined {
  return items.length ? items[Math.floor(random() * items.length)] : undefined;
}

export function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

export function round(value: number, places = 2): number {
  const f = 10 ** places;
  return Math.round(value * f) / f;
}

export function uniq<T>(items: Iterable<T>): T[] {
  return [...new Set(items)];
}

export function uniqBy<T>(items: Iterable<T>, key: (item: T) => string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const k = key(item);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(item);
  }
  return out;
}

/** Sentence terminators across the seven languages (Latin, CJK, Devanagari/Bengali danda, Arabic). */
const TERMINATORS = '.!?…。！？।॥؟';
const SENTENCE_END = new RegExp(`[${TERMINATORS}]+["'»”’)\\]]*(?=\\s|$)|[。！？]+["'»”’）]*`, 'gu');

/** Split running text into sentences without losing any characters (pieces concatenate back). */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  SENTENCE_END.lastIndex = 0;
  for (let m = SENTENCE_END.exec(text); m; m = SENTENCE_END.exec(text)) {
    const end = m.index + m[0].length;
    const piece = text.slice(start, end);
    if (piece.trim()) out.push(piece);
    start = end;
    if (m[0].length === 0) SENTENCE_END.lastIndex++;
  }
  const rest = text.slice(start);
  if (rest.trim()) out.push(rest);
  return out;
}

/** A line that ends the way a sentence does, in any of the seven languages' scripts. */
export const ENDS_A_SENTENCE = /[.!?…。！？।॥؟]["'»”’)\]]*\s*$/u;

/**
 * The leading sentences of a line that were finished; '' when not even the first was. For text
 * known to be cut off, "3." at the very end does not count: it may have been going to be "3.50".
 */
export function wholeSentences(text: string, cutOff = false): string {
  let out = '';
  for (const piece of splitSentences(text)) {
    if (!ENDS_A_SENTENCE.test(piece)) break;
    out += piece;
  }
  if (cutOff && out.trim() === text.trim() && /\p{Nd}\.\s*$/u.test(out))
    return splitSentences(out).slice(0, -1).join('').trim();
  return out.trim();
}

/** Keep at most `max` sentences of an English note (error notes are ≤ 2 sentences by rule 7). */
export function firstSentences(text: string, max: number): string {
  return splitSentences(text.trim())
    .slice(0, max)
    .map((s) => s.trim())
    .join(' ');
}

/** Strip code fences, quotes and whitespace that small models wrap around short answers. */
export function cleanLine(text: string): string {
  return text
    .replace(/^```[a-z]*\s*|\s*```$/gi, '')
    .trim()
    .replace(/^["“«「]+|["”»」]+$/gu, '')
    .trim();
}

export function kindOfId(
  itemId: string,
): 'lex' | 'gram' | 'script' | 'sound' | 'chunk' | 'slang' | null {
  const prefix = itemId.slice(0, itemId.indexOf(':'));
  switch (prefix) {
    case 'lex':
    case 'gram':
    case 'script':
    case 'sound':
    case 'chunk':
    case 'slang':
      return prefix;
    default:
      return null;
  }
}

/** Quantile of a numeric list (0..1), linear interpolation; NaN-safe on empty input. */
export function quantile(values: number[], q: number): number | undefined {
  if (!values.length) return undefined;
  const sorted = values.slice().sort((a, b) => a - b);
  const pos = (sorted.length - 1) * clamp(q, 0, 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const a = sorted[lo] as number;
  const b = sorted[hi] as number;
  return a + (b - a) * (pos - lo);
}

/** Run async work over a list one at a time (keeps pack/dictionary lookups orderly and cache-friendly). */
export async function mapSeries<T, R>(
  items: readonly T[],
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i++) out.push(await fn(items[i] as T, i));
  return out;
}

/**
 * Indexes of the entries of `b` that are NOT part of a longest common subsequence with `a` —
 * i.e. what was added or changed going from `a` to `b`.
 */
export function addedIndexes(a: readonly string[], b: readonly string[]): number[] {
  const table: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const row = table[i] as number[];
      row[j] =
        a[i] === b[j]
          ? ((table[i + 1] as number[])[j + 1] as number) + 1
          : Math.max((table[i + 1] as number[])[j] as number, row[j + 1] as number);
    }
  }
  const kept = new Set<number>();
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      kept.add(j);
      i++;
      j++;
    } else if (
      ((table[i + 1] as number[])[j] as number) >= ((table[i] as number[])[j + 1] as number)
    )
      i++;
    else j++;
  }
  return b.map((_, k) => k).filter((k) => !kept.has(k));
}

/** A Unicode decimal digit's value (ASCII, Arabic-Indic, Devanagari, Bengali, full-width). */
export function digitValue(digit: string): number {
  const cp = digit.codePointAt(0) ?? 48;
  for (const zero of [0x30, 0x660, 0x6f0, 0x966, 0x9e6, 0xff10])
    if (cp >= zero && cp <= zero + 9) return cp - zero;
  return 0;
}

/** Text with every decimal digit written in ASCII, so numbers can be compared across scripts. */
export function asciiDigits(text: string): string {
  return text.replace(/\p{Nd}/gu, (d) => String(digitValue(d)));
}
