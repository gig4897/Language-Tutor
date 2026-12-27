/**
 * Lazy access to `pinyin-pro`. The library carries its own dictionaries (a few hundred kB), so
 * it is loaded on demand — only Mandarin learners ever pay for it.
 *
 * Tones are always lexical (no 一/不 sandhi), which is how the lexicon's own pinyin is written.
 */
import { hasHan } from './fold';

type PinyinPro = typeof import('pinyin-pro');

let loaded: PinyinPro | undefined;
let loading: Promise<PinyinPro | undefined> | undefined;

/** Resolves to the library, or `undefined` if it could not be loaded (offline, chunk missing). */
export function loadPinyin(): Promise<PinyinPro | undefined> {
  loading ??= import('pinyin-pro').then(
    (mod) => (loaded = mod),
    () => {
      loading = undefined; // let a later call try again
      return undefined;
    },
  );
  return loading;
}

/** The library if it has already been loaded. */
export function pinyinIfLoaded(): PinyinPro | undefined {
  return loaded;
}

/**
 * Pinyin with tone marks for every code point of `text`, read in sentence context so that
 * polyphonic characters get the reading their word calls for. `undefined` for non-Han.
 */
export function pinyinByChar(mod: PinyinPro, text: string): Array<string | undefined> {
  const chars = Array.from(text);
  try {
    const all = mod.pinyin(text, { type: 'all', toneType: 'symbol', toneSandhi: false });
    if (all.length === chars.length)
      return all.map((item) => (item.isZh && item.pinyin ? item.pinyin : undefined));
  } catch {
    // fall through to the per-character path
  }
  return chars.map((ch) => {
    if (!hasHan(ch)) return undefined;
    try {
      return mod.pinyin(ch, { toneType: 'symbol', toneSandhi: false }) || undefined;
    } catch {
      return undefined;
    }
  });
}

/** Acceptable readings of a short Han string: every reading of a single character, else the word's. */
export function pinyinReadings(mod: PinyinPro, han: string): string[] {
  const out = new Set<string>();
  try {
    if (Array.from(han).length === 1) {
      for (const reading of mod.pinyin(han, { type: 'array', multiple: true, toneSandhi: false }))
        out.add(reading);
    } else {
      out.add(mod.pinyin(han, { toneSandhi: false }));
      out.add(mod.pinyin(han)); // with 一 / 不 sandhi, as it is spoken
    }
  } catch {
    // no readings
  }
  out.delete('');
  return [...out];
}

/** Join syllables into one word the way the lexicon writes it (spaced or solid, with apostrophes). */
export function joinSyllables(syllables: string[], spaced: boolean): string {
  if (spaced) return syllables.join(' ');
  let out = '';
  for (const syllable of syllables) {
    // Xī'ān, nǚ'ér: a syllable starting with a, o or e is set off when it follows another.
    if (out && /^[aoeāáǎàōóǒòēéěè]/i.test(syllable)) out += "'";
    out += syllable;
  }
  return out;
}
