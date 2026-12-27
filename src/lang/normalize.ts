/**
 * Answer checking: `normalizeAnswer` reduces a typed or expected answer to a comparable shape;
 * `compareAnswer` decides correct / close / accent-only.
 *
 * Policy per language (docs/PLAN.md, rule 4 — recall is typed, so checking must be fair):
 *  - es / fr / pt  case- and punctuation-insensitive. A wrong or missing accent is counted
 *                  correct but flagged `accentOnly`. Spanish ñ is a letter, not an accent.
 *  - zh            characters; or, for answers of up to four characters, pinyin with tone marks
 *                  or tone numbers. Right syllables with missing or wrong tones are `close`
 *                  (with `accentOnly`), never correct.
 *  - ar            vowel marks, tatweel and alif/hamza-on-alif variants are ignored. Final
 *                  ى for ي is accepted and flagged.
 *  - hi / bn       ZWJ/ZWNJ ignored; chandrabindu/anusvara and half-nasal spellings unified
 *                  (hi); a missing nukta (or Bengali chandrabindu) is accepted and flagged.
 *  - typos         one edit on a 5–9 letter answer, two from 10, three from 20: `close`, not
 *                  correct. Never for answers under five letters, never for Han characters.
 */
import type { LangCode } from '@/contracts/languages';
import {
  asciiDigits,
  editDistance,
  expandLigatures,
  foldArabicLoose,
  foldBengaliVariants,
  foldHindiVariants,
  hasHan,
  INVISIBLE,
  isHanOnly,
  looksLikePinyin,
  pinyinKey,
  stripLatinDiacritics,
  stripNukta,
} from './fold';

export interface CompareResult {
  correct: boolean;
  close: boolean;
  accentOnly: boolean;
}

export interface CompareContext {
  /** Possible pinyin readings (lexical tones) of a short Han string, if any are known right now. */
  readings?: (han: string) => string[];
}

/** Pinyin is accepted in place of characters only for answers this short (a word or set phrase). */
export const ZH_PINYIN_MAX_CHARS = 4;

const ARABIC_MARKS = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const ALIF_VARIANTS = /[\u0622\u0623\u0625\u0671]/g;
const APOSTROPHES = /[\u2018\u2019\u02BC\u02BB\u0060\u00B4\u2032]/g;
const NOT_WORD = /[^\p{L}\p{M}\p{N}'\s]+/gu;
const EDGE_APOSTROPHES = /(^|\s)'+|'+(?=\s|$)/g;
const HAN_GAP = /([\p{Script=Han}\u3005\u3007])\s+(?=[\p{Script=Han}\u3005\u3007])/gu;

export function normalizeAnswer(lang: LangCode, text: string): string {
  if (typeof text !== 'string') return '';
  let s = text.normalize(lang === 'zh' ? 'NFKC' : 'NFC').replace(INVISIBLE, '');
  s = asciiDigits(s).replace(APOSTROPHES, "'").toLowerCase();
  if (lang === 'ar') s = s.replace(ARABIC_MARKS, '').replace(ALIF_VARIANTS, '\u0627');
  else if (lang === 'hi') s = foldHindiVariants(s);
  else if (lang === 'bn') s = foldBengaliVariants(s);
  s = expandLigatures(s)
    .replace(NOT_WORD, ' ')
    .replace(EDGE_APOSTROPHES, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (lang === 'zh') s = s.replace(HAN_GAP, '$1');
  return s;
}

/** Drop the diacritics whose absence is a slip rather than a different answer. */
function foldSlips(lang: LangCode, normalized: string): string {
  const s = stripLatinDiacritics(normalized, lang === 'es');
  if (lang === 'ar') return foldArabicLoose(s);
  if (lang === 'hi') return stripNukta('hi', s);
  if (lang === 'bn') return stripNukta('bn', s).replace(/\u0981/g, '');
  return s;
}

/** Edits forgiven as a typo for an answer of this many letters. */
export function typoTolerance(length: number): number {
  if (length < 5) return 0;
  if (length < 10) return 1;
  if (length < 20) return 2;
  return 3;
}

const WRONG: CompareResult = { correct: false, close: false, accentOnly: false };
const RIGHT: CompareResult = { correct: true, close: false, accentOnly: false };
const SLIP: CompareResult = { correct: true, close: false, accentOnly: true };
const CLOSE: CompareResult = { correct: false, close: true, accentOnly: false };
const TONES: CompareResult = { correct: false, close: true, accentOnly: true };

function isClose(expected: string, given: string): boolean {
  const allowed = typoTolerance(Array.from(expected).length);
  return allowed > 0 && editDistance(expected, given, allowed) <= allowed;
}

function comparePinyin(wants: string[], given: string, ctx: CompareContext): CompareResult {
  const typed = pinyinKey(given);
  if (!typed.letters) return WRONG;
  let verdict = WRONG;
  for (const want of wants) {
    let readings: string[];
    if (!hasHan(want)) readings = [want];
    else if (isHanOnly(want) && Array.from(want).length <= ZH_PINYIN_MAX_CHARS)
      readings = ctx.readings?.(want) ?? [];
    else continue;
    for (const reading of readings) {
      const key = pinyinKey(reading);
      if (!key.letters) continue;
      if (key.letters === typed.letters) {
        if (typed.toned && key.tones === typed.tones) return { ...RIGHT };
        verdict = TONES;
      } else if (verdict === WRONG && isClose(key.letters, typed.letters)) verdict = CLOSE;
    }
  }
  return { ...verdict };
}

export function compareAnswer(
  lang: LangCode,
  expected: readonly string[],
  given: string,
  ctx: CompareContext = {},
): CompareResult {
  const typed = normalizeAnswer(lang, given);
  if (!typed) return { ...WRONG };
  const wants: string[] = [];
  for (const item of Array.isArray(expected) ? expected : []) {
    const want = normalizeAnswer(lang, item);
    if (want && !wants.includes(want)) wants.push(want);
  }
  if (!wants.length) return { ...WRONG };
  if (wants.includes(typed)) return { ...RIGHT };

  // Mandarin typed in Latin letters is pinyin: tones decide, so the accent rule must not apply.
  if (lang === 'zh' && !hasHan(typed))
    return looksLikePinyin(typed) ? comparePinyin(wants, typed, ctx) : { ...WRONG };

  const typedFolded = foldSlips(lang, typed);
  const folded = wants.map((want) => foldSlips(lang, want));
  if (folded.includes(typedFolded)) return { ...SLIP };

  // Typos: alphabetic scripts only — one wrong Han character is a different word.
  if (lang === 'zh') return { ...WRONG };
  return folded.some((want) => isClose(want, typedFolded)) ? { ...CLOSE } : { ...WRONG };
}
