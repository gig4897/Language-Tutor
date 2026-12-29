/**
 * Pure, dependency-free string folding shared by the tokeniser, the answer checker and the
 * dictionary search index. Nothing here loads data or touches the network.
 */
import { dictKey } from '@/contracts/dict-key';
import type { LangCode } from '@/contracts/languages';

/* ───────────────────────────── scripts ───────────────────────────── */

const HAN_CHAR = /[\p{Script=Han}\u3005\u3007]/u;
const HAN_ONLY = /^[\p{Script=Han}\u3005\u3007]+$/u;
const LATIN_CHAR = /\p{Script=Latin}/u;
const LETTER = /\p{L}/u;
const TARGET_SCRIPT: Record<LangCode, RegExp> = {
  zh: HAN_CHAR,
  hi: /\p{Script=Devanagari}/u,
  bn: /\p{Script=Bengali}/u,
  ar: /\p{Script=Arabic}/u,
  es: LATIN_CHAR,
  fr: LATIN_CHAR,
  pt: LATIN_CHAR,
};

export const isLatinLang = (lang: LangCode): boolean =>
  lang === 'es' || lang === 'fr' || lang === 'pt';
export const hasHan = (s: string): boolean => HAN_CHAR.test(s);
export const isHanOnly = (s: string): boolean => HAN_ONLY.test(s);
export const hasLatin = (s: string): boolean => LATIN_CHAR.test(s);
export const hasLetter = (s: string): boolean => LETTER.test(s);
/** Does the text contain at least one character of the language's own script? */
export const hasTargetScript = (lang: LangCode, s: string): boolean => TARGET_SCRIPT[lang].test(s);

/* ───────────────────────────── generic ───────────────────────────── */

/** Zero-width characters and bidi controls that never matter for matching. */
export const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u00AD]/g;

const DIGIT_RE = /[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\uFF10-\uFF19]/g;
const DIGIT_ZEROS = [0x0660, 0x06f0, 0x0966, 0x09e6, 0xff10];

/** Arabic-Indic, Devanagari, Bengali and full-width digits → ASCII digits. */
export function asciiDigits(s: string): string {
  return s.replace(DIGIT_RE, (d) => {
    const c = d.charCodeAt(0);
    for (const zero of DIGIT_ZEROS) if (c >= zero && c <= zero + 9) return String(c - zero);
    return d;
  });
}

const COMBINING = /[\u0300-\u036F]/g;
const LATIN_PRECOMPOSED = /[\u00C0-\u024F\u1E00-\u1EFF]/g;
const LATIN_SPECIAL: Record<string, string> = {
  œ: 'oe',
  Œ: 'OE',
  æ: 'ae',
  Æ: 'AE',
  ß: 'ss',
  ø: 'o',
  Ø: 'O',
  đ: 'd',
  Đ: 'D',
  ł: 'l',
  Ł: 'L',
  ı: 'i',
};

/**
 * Remove diacritics from Latin letters only (Indic vowel signs and Arabic marks are untouched).
 * With `keepEnye`, Spanish ñ survives: it is a letter of its own, not an accented n.
 */
export function stripLatinDiacritics(s: string, keepEnye = false): string {
  return s
    .replace(LATIN_PRECOMPOSED, (ch) => {
      if (keepEnye && (ch === 'ñ' || ch === 'Ñ')) return ch;
      return LATIN_SPECIAL[ch] ?? ch.normalize('NFD').replace(COMBINING, '');
    })
    .replace(COMBINING, '');
}

/** Typographic ligatures that are spelling-equivalent (cœur = coeur). */
export function expandLigatures(s: string): string {
  return s.replace(/[œŒæÆ]/g, (ch) => (LATIN_SPECIAL[ch] ?? ch).toLowerCase());
}

/* ───────────────────────────── Arabic ───────────────────────────── */

/** Alif maqṣūra written for final yāʾ (Egyptian habit) — folded for loose matching. */
export function foldArabicLoose(key: string): string {
  return key.replace(/\u0649/g, '\u064A');
}

/* ───────────────────────────── Hindi ───────────────────────────── */

const DEVANAGARI_NUKTA = /\u093C/g;
const HI_HOMORGANIC: RegExp[] = [
  /\u0919\u094D(?=[\u0915-\u0918])/g, // ङ् + क ख ग घ
  /\u091E\u094D(?=[\u091A-\u091D])/g, // ञ् + च छ ज झ
  /\u0923\u094D(?=[\u091F-\u0922])/g, // ण् + ट ठ ड ढ
  /\u0928\u094D(?=[\u0924-\u0927])/g, // न् + त थ द ध
  /\u092E\u094D(?=[\u092A-\u092D])/g, // म् + प फ ब भ
];
// ये / यी are spelling variants of ए / ई at the end of a word after any letter (गये = गए,
// नयी = नई) and anywhere after a vowel (जायेंगे = जाएँगे, लिये = लिए, आइये = आइए).
const HI_YE_FINAL =
  /([\u0904-\u0939\u093E-\u094C])\u092F([\u0947\u0940])(\u0902?)(?![\u0900-\u0963\u0970-\u097F])/g;
const HI_YE_AFTER_VOWEL = /([\u0905-\u0914\u093E-\u094C])\u092F([\u0947\u0940])/g;
const yeToE = (sign: string): string => (sign === '\u0947' ? '\u090F' : '\u0908');

/**
 * Hindi spelling variants that are all correct: chandrabindu vs anusvara (हूँ / हूं), a half
 * nasal vs anusvara (हिन्दी / हिंदी), ये / यी vs ए / ई in verb endings (गये / गए, जायेंगे / जाएँगे),
 * a long ī or a glide before a vowel ending (पीओगे / पियोगे), and the dot of the borrowed
 * sounds क़ ख़ ग़ ज़ फ़, which standard Hindi may leave out (ज़रूरत / जरूरत). The dot of ड़ and ढ़ makes
 * a different letter and is kept (see `stripNukta`).
 */
export function foldHindiVariants(s: string): string {
  let out = s
    .replace(/\u0901/g, '\u0902')
    .replace(/([\u0915\u0916\u0917\u091C\u092B])\u093C/g, '$1');
  for (const re of HI_HOMORGANIC) out = out.replace(re, '\u0902');
  out = out
    .replace(HI_YE_AFTER_VOWEL, (_m, before: string, sign: string) => before + yeToE(sign))
    .replace(
      HI_YE_FINAL,
      (_m, before: string, sign: string, nasal: string) => before + yeToE(sign) + nasal,
    );
  // पियो = पीओ = पिओ, पिए = पीए
  return out
    .replace(/\u093F\u092F\u094B/g, '\u093F\u0913')
    .replace(/\u0940(?=[\u0913\u090F])/g, '\u093F');
}

/* ───────────────────────────── Bengali ───────────────────────────── */

const BENGALI_NUKTA = /\u09BC/g;

/**
 * Bengali spelling variants that are all correct: ঙ without a vowel of its own is also written
 * ং (অঙ্ক = অংক, রঙ = রং, বাঙলা = বাংলা), and a final ও added to a word that ends in a consonant is
 * also written ো (কখনও = কখনো, আরও = আরো) — but not in নও or হও, where it is the whole ending.
 */
export function foldBengaliVariants(s: string): string {
  return s
    .replace(/\u0999\u09CD/g, '\u0982')
    .replace(/\u0999(?![\u09BE-\u09CC])/g, '\u0982')
    .replace(/([\u0980-\u09FF][\u0995-\u09B9\u09BC])\u0993(?![\u0980-\u09FF])/g, '$1\u09CB');
}

const BN_O_AFTER_VERB_ENDING = /([\u0980-\u09FF][\u09AC\u09A4\u099B])\u09CB(?![\u0980-\u09FF])/g; // ‑বো ‑তো ‑ছো
const BN_LO = /([\u0980-\u09FF]+)\u09B2\u09CB(?![\u0980-\u09FF])/g; // ‑লো
const BN_LO_SHORT = new Set(['হ', 'ছি', 'গে', 'এ', 'দি', 'নি', 'ভা']); // হলো ছিলো গেলো এলো দিলো নিলো ভালো

/**
 * The final ো that standard spelling leaves off verb endings and a few common words (করব for
 * করবো, করল for করলো, হল for হলো, মত for মতো). Both are in everyday use; an answer that differs
 * only in this is accepted and flagged. ‑লো is only dropped after a stem of two consonants or
 * more, or in the commonest short forms, so that বলো (say!) is not taken for বল; and the
 * particle তো stays what it is.
 */
export function dropBengaliFinalO(s: string): string {
  return s.replace(BN_O_AFTER_VERB_ENDING, '$1').replace(BN_LO, (match, stem: string) => {
    const consonants = stem.replace(/[^\u0995-\u09B9]/g, '').length;
    return consonants >= 2 || BN_LO_SHORT.has(stem) ? `${stem}\u09B2` : match;
  });
}

export function stripNukta(lang: LangCode, s: string): string {
  if (lang === 'hi') return s.replace(DEVANAGARI_NUKTA, '');
  if (lang === 'bn') return s.replace(BENGALI_NUKTA, '');
  return s;
}

/* ───────────────────────────── loose keys ───────────────────────────── */

/**
 * A looser key than `dictKey`, for second-chance matching when the exact key misses:
 * accent-free Latin, nukta-free Indic with nasal variants unified, yāʾ/alif-maqṣūra unified.
 * Always derived from `dictKey`, so `looseKey(a) === looseKey(b)` whenever the dict keys match.
 */
export function looseKey(lang: LangCode, form: string): string {
  return looseFromKey(lang, dictKey(lang, form));
}

/** `looseKey` for a string that is already a `dictKey` (skips re-normalising it). */
export function looseFromKey(lang: LangCode, key: string): string {
  switch (lang) {
    case 'es':
    case 'fr':
    case 'pt':
      return NON_ASCII.test(key) ? stripLatinDiacritics(key) : key;
    case 'ar':
      return foldArabicLoose(key);
    case 'hi':
      return stripNukta('hi', foldHindiVariants(key));
    case 'bn':
      return dropBengaliFinalO(stripNukta('bn', foldBengaliVariants(key)).replace(/\u0981/g, ''));
    case 'zh':
      return key;
  }
}

const NON_ASCII = /[^\x00-\x7F]/;

/* ───────────────────────────── pinyin ───────────────────────────── */

export interface PinyinKey {
  /** Syllable letters only, lower-case, ü written as v, no spaces: "nihao", "nv". */
  letters: string;
  /** Tones 1–4 in order of appearance; neutral tones (unmarked, 0 or 5) are left out. */
  tones: string;
  /** True if the text carried any tone information (a mark or a digit, including 0/5). */
  toned: boolean;
}

const TONE_OF_MARK: Record<string, string> = {
  '\u0304': '1', // macron
  '\u0301': '2', // acute
  '\u030C': '3', // caron
  '\u0306': '3', // breve, a common stand-in for the caron
  '\u0300': '4', // grave
};

/**
 * Reduce pinyin written with tone marks ("nǐ hǎo"), tone numbers ("ni3 hao3", "ni3hao3") or
 * no tones ("nihao") to one comparable shape. Spaces, apostrophes and hyphens are ignored.
 */
export function pinyinKey(text: string): PinyinKey {
  let letters = '';
  let tones = '';
  let toned = false;
  for (const ch of text.normalize('NFD').toLowerCase()) {
    if (ch >= 'a' && ch <= 'z') letters += ch;
    else if (ch === '\u0308' || ch === ':') {
      if (letters.endsWith('u')) letters = `${letters.slice(0, -1)}v`; // ü, u:
    } else if (TONE_OF_MARK[ch]) {
      tones += TONE_OF_MARK[ch];
      toned = true;
    } else if (ch >= '0' && ch <= '5' && letters) {
      if (ch >= '1' && ch <= '4') tones += ch;
      toned = true;
    }
  }
  // ju/qu/xu/yu are already ü; "jv" style input means the same thing.
  letters = letters.replace(/([jqxy])v/g, '$1u');
  return { letters, tones, toned };
}

/** Could this be pinyin typed by a learner? (Latin letters, tone digits, spaces, apostrophes.) */
export function looksLikePinyin(text: string): boolean {
  return (
    /^[a-zA-Z\u00C0-\u024F\u0300-\u036F0-5\s'’:-]+$/.test(text) &&
    /[a-zA-Z\u00C0-\u024F]/.test(text)
  );
}

/* ───────────────────────────── romanisation (loose) ───────────────────────────── */

/**
 * Loose key for typed romanisation of Hindi, Bengali and Arabic: diacritics dropped, doubled
 * vowels collapsed (aa → a, ee → i, oo → u), w = v, everything that is not a–z removed.
 */
export function romanKey(text: string): string {
  return stripLatinDiacritics(text.normalize('NFC'))
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/([aiu])\1+/g, '$1')
    .replace(/w/g, 'v');
}

/* ───────────────────────────── edit distance ───────────────────────────── */

/**
 * Optimal-string-alignment distance (insert, delete, substitute, adjacent transposition) over
 * code points. Returns `max + 1` as soon as the distance is known to exceed `max`.
 */
export function editDistance(a: string, b: string, max: number): number {
  if (a === b) return 0;
  const s = Array.from(a);
  const t = Array.from(b);
  if (Math.abs(s.length - t.length) > max) return max + 1;
  if (!s.length) return t.length;
  if (!t.length) return s.length;
  let prev2: number[] = [];
  let prev = Array.from({ length: t.length + 1 }, (_, j) => j);
  for (let i = 1; i <= s.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      let v = Math.min(
        (prev[j] as number) + 1,
        (row[j - 1] as number) + 1,
        (prev[j - 1] as number) + cost,
      );
      if (i > 1 && j > 1 && s[i - 1] === t[j - 2] && s[i - 2] === t[j - 1])
        v = Math.min(v, (prev2[j - 2] as number) + 1);
      row.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev2 = prev;
    prev = row;
  }
  const d = prev[t.length] as number;
  return d > max ? max + 1 : d;
}
