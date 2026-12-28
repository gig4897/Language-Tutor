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

/** Runtime URL layout of a language's packs (relative to the site root). */
export const PACK_PATHS = {
  manifest: (lang: LangCode) => `/packs/${lang}/manifest.json`,
  lexicon: (lang: LangCode) => `/packs/${lang}/lexicon.json`,
  dictShard: (lang: LangCode, shard: number) => `/packs/${lang}/dict/${shard}.json`,
  authored: (lang: LangCode, name: string) => `/packs/${lang}/authored/${name}.json`,
  /** English → target reverse index shard (optional; see PackManifest.enIndex). */
  enIndexShard: (lang: LangCode, shard: number) => `/packs/${lang}/en/${shard}.json`,
} as const;
