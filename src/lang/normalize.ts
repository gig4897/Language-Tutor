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
 *  - hi            ZWJ/ZWNJ ignored; chandrabindu / anusvara, half-nasal, ये / ए, यी / ई and
 *                  पियो / पीओ spellings unified; a missing nukta is accepted and flagged; ‑के
 *                  for the conjunctive ‑कर is `close`.
 *  - bn            ZWJ/ZWNJ ignored; ঙ / ং and final ও / ো unified; a missing nukta or
 *                  chandrabindu, and the optional final ো of verb endings (করব / করবো, হল /
 *                  হলো), are accepted and flagged.
 *  - all           no-break and narrow no-break spaces are spaces; curly and straight
 *                  apostrophes are one; the dotted circle that carries a sign (◌ा) is ignored;
 *                  a single sign is compared exactly.
 *  - typos         one edit on a 5–9 letter answer, two from 10, three from 20: `close`, not
 *                  correct. Never for answers under five letters, never for Han characters.
 */
import type { LangCode } from '@/contracts/languages';
import {
  asciiDigits,
  dropBengaliFinalO,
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
const DOTTED_CIRCLE = /\u25CC/g;
const NOT_WORD = /[^\p{L}\p{M}\p{N}'\s]+/gu;
const EDGE_APOSTROPHES = /(^|\s)'+|'+(?=\s|$)/g;
const HI_CONJUNCTIVE = /^(.*[\u0900-\u097F]) ?(\u0915\u0930|\u0915\u0947)$/; // stem + कर / के
const HAN_GAP = /([\p{Script=Han}\u3005\u3007])\s+(?=[\p{Script=Han}\u3005\u3007])/gu;

/**
 * hi / bn: a lone sign, or a lone letter with its dot, is an answer in a script lesson and is
 * compared as written — there ँ is not ं, and ड़ is not ड.
 */
function isScriptAnswer(lang: LangCode, text: string): boolean {
  if (lang !== 'hi' && lang !== 'bn') return false;
  return /^(?:\p{M}|\p{L}[\u093C\u09BC])$/u.test(text.trim());
}

export function normalizeAnswer(lang: LangCode, text: string): string {
  if (typeof text !== 'string') return '';
  // The dotted circle only carries a combining sign in a script lesson (◌ा): it is not part of the answer.
  let s = text
    .normalize(lang === 'zh' ? 'NFKC' : 'NFC')
    .replace(INVISIBLE, '')
    .replace(DOTTED_CIRCLE, '');
  s = asciiDigits(s).replace(APOSTROPHES, "'").toLowerCase();
  if (lang === 'ar') s = s.replace(ARABIC_MARKS, '').replace(ALIF_VARIANTS, '\u0627');
  else if (lang === 'hi' && !isScriptAnswer(lang, s)) s = foldHindiVariants(s);
  else if (lang === 'bn' && !isScriptAnswer(lang, s)) s = foldBengaliVariants(s);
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
  if (lang === 'bn') return dropBengaliFinalO(stripNukta('bn', s).replace(/\u0981/g, ''));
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

/**
 * The Hindi conjunctive participle (खाकर, "having eaten") is also written apart (खा कर) and, in
 * everyday speech, said with ‑के (खाके). When कर was expected, the first is the same answer
 * and the second the right verb in a colloquial form: close, not wrong.
 */
function hindiConjunctive(wants: readonly string[], typed: string): CompareResult | undefined {
  const given = HI_CONJUNCTIVE.exec(typed);
  if (!given) return undefined;
  const stem = given[1] as string;
  if (wants.includes(`${stem}कर`)) return given[2] === 'कर' ? RIGHT : CLOSE;
  if (wants.includes(`${stem}के`) && given[2] === 'के' && stem.endsWith('कर')) return RIGHT; // कर के = करके
  return undefined;
}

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
  const folded = wants.map((want) => (isScriptAnswer(lang, want) ? want : foldSlips(lang, want)));
  if (folded.includes(typedFolded)) return { ...SLIP };

  // Typos: alphabetic scripts only — one wrong Han character is a different word.
  if (lang === 'zh') return { ...WRONG };
  // Hindi: the everyday ‑के for the conjunctive ‑कर (खाके for खाकर) is the right verb in a
  // colloquial form — close, not wrong.
  if (lang === 'hi') {
    const verdict = hindiConjunctive(folded, typedFolded);
    if (verdict) return { ...verdict };
  }
  return folded.some((want) => isClose(want, typedFolded)) ? { ...CLOSE } : { ...WRONG };
}
