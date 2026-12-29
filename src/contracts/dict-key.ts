/**
 * Dictionary keys and sharding — shared by the data pipeline (which writes shards) and the
 * content repo (which reads them). Both MUST use these exact functions.
 */
import type { LangCode } from './languages';

const ARABIC_MARKS = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g; // harakat, dagger alif, Quranic marks, tatweel
const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/g;

/**
 * Normalise a surface form for dictionary lookup. Keeps accents for es/fr/pt (they are
 * distinctive), lower-cases Latin, strips Arabic vowel marks, and applies NFC.
 */
export function dictKey(lang: LangCode, form: string): string {
  let s = form.normalize('NFC').trim();
  s = s.replace(ZERO_WIDTH, '');
  if (lang === 'ar') {
    s = s.replace(ARABIC_MARKS, '').replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627'); // unify alif forms
  }
  if (lang === 'es' || lang === 'fr' || lang === 'pt') {
    s = s.toLocaleLowerCase(lang).replace(/[\u2019\u02BC]/g, "'");
  }
  if (lang === 'zh') {
    s = s.normalize('NFKC'); // full-width → half-width
  }
  return s;
}

/** 32-bit FNV-1a over UTF-16 code units. */
export function fnv1a32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Which shard file a key lives in: `<dir>/<shard>.json`. */
export function shardOf(key: string, shards: number): number {
  return fnv1a32(key) % shards;
}

/** Key for the English → target reverse index: a single lower-cased English word. */
export function englishKey(word: string): string {
  return word.normalize('NFC').trim().toLowerCase().replace(/[\u2019\u02BC]/g, "'");
}

/**
 * Key of a pre-recorded audio clip: the text as written in the content, NFC, trimmed, inner
 * whitespace collapsed (case and punctuation kept — "¿Sí?" and "sí" are different clips),
 * hashed to a short id. The recorder (scripts/audio) and the player (src/speech) MUST both
 * use this function.
 */
export function audioKey(text: string): string {
  const t = text.normalize('NFC').replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').replace(/\s+/gu, ' ').trim();
  // cyrb53: a 53-bit string hash (two 32-bit halves), plenty for a few thousand clips per language.
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < t.length; i++) {
    const ch = t.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** Runtime URL layout of a language's packs (relative to the site root). */
export const PACK_PATHS = {
  manifest: (lang: LangCode) => `/packs/${lang}/manifest.json`,
  lexicon: (lang: LangCode) => `/packs/${lang}/lexicon.json`,
  dictShard: (lang: LangCode, shard: number) => `/packs/${lang}/dict/${shard}.json`,
  authored: (lang: LangCode, name: string) => `/packs/${lang}/authored/${name}.json`,
  /** Pre-recorded audio: the manifest, and a clip file named in it. */
  audioManifest: (lang: LangCode) => `/audio/${lang}/manifest.json`,
  audioClip: (lang: LangCode, file: string) => `/audio/${lang}/${file}`,
  /** English → target reverse index shard (optional; see PackManifest.enIndex). */
  enIndexShard: (lang: LangCode, shard: number) => `/packs/${lang}/en/${shard}.json`,
} as const;
