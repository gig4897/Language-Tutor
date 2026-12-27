/**
 * Honest pronunciation feedback: did a speech recogniser understand what the learner said?
 *
 * This is NOT an accent score. It lines the transcript up against the target and reports, word
 * by word (character by character for Chinese), whether each was heard. Differences that are
 * only spelling — things the ear cannot tell apart — are forgiven:
 *   - case, punctuation, width, digit scripts; accents and ligatures in Latin scripts;
 *   - Arabic vowel marks, alef/hamza seats, final ya and ta marbuta spellings;
 *   - Devanagari loan-sound dots, nasal spellings (हिंदी / हिन्दी), chandrabindu;
 *   - Bengali vowel-length and other same-sound letter pairs;
 *   - Chinese Traditional/Simplified variants and homophones (same syllable and tone).
 * Longer words also tolerate a small slip; short words must match exactly, because that is
 * where a real mispronunciation changes the word (pero / perro).
 */
import { LANGUAGES } from '@/contracts/languages';
import type { LangCode } from '@/contracts/languages';
import type { LanguageTools } from '@/contracts/services';
import type { IntelligibilityResult } from '@/contracts/speech';
import { toSimplified } from './zhVariants';

/* ─────────────── Chinese readings ─────────────── */

/** Pronunciations of Chinese text as syllable + tone number, e.g. "xie4". */
export interface ZhReadings {
  /** One reading per character of `text` (which holds only Chinese characters), in context. */
  contextual(text: string): string[];
  /** Every reading a single character can have. */
  all(char: string): string[];
}

let loadedZh: ZhReadings | null = null;
let loadingZh: Promise<void> | null = null;

/**
 * Loads what a language needs for the most forgiving comparison. Only Chinese needs anything:
 * a pronunciation dictionary (loaded on demand, so other learners never download it) that lets
 * any homophone, and any Traditional character missing from the built-in table, count as
 * heard. Without it, the Traditional → Simplified table and a short list of everyday
 * homophones are used. The speech hub calls this by itself when listening.
 */
export function primeIntelligibility(lang: LangCode): Promise<void> {
  if (lang !== 'zh' || loadedZh) return Promise.resolve();
  loadingZh ??= import('pinyin-pro')
    .then(({ pinyin }) => {
      loadedZh = {
        contextual: (text) => pinyin(text, { type: 'array', toneType: 'num', toneSandhi: false }),
        all: (char) => pinyin(char, { type: 'array', toneType: 'num', multiple: true }),
      };
    })
    .catch(() => {
      loadingZh = null;
    });
  return loadingZh;
}

/** Everyday characters recognisers swap for one another: identical syllable and tone. */
const ZH_HOMOPHONE_GROUPS = [
  '他她它',
  '的地得',
  '在再',
  '做作坐座',
  '是事试市室',
  '吗嘛',
  '像象向',
  '到道',
  '有友',
  '以已',
  '和河合',
  '带代',
  '元园员圆原',
  '里理礼李',
  '加家',
  '进近',
  '机鸡',
  '见件建健',
  '期七',
];
const ZH_HOMOPHONE_GROUP = new Map<string, number>();
ZH_HOMOPHONE_GROUPS.forEach((group, index) => {
  for (const char of group) ZH_HOMOPHONE_GROUP.set(char, index);
});

const ZH_DIGITS = '零一二三四五六七八九';

/** Recognisers write "3个" for 三个; spell small numbers out so the characters can be compared. */
function spellZhNumbers(text: string): string {
  return text.replace(/\d+/g, (digits) => {
    if (digits.length > 2) return digits;
    const value = Number(digits);
    if (value < 10) return ZH_DIGITS[value]!;
    const tens = Math.floor(value / 10);
    const ones = value % 10;
    return `${tens > 1 ? ZH_DIGITS[tens]! : ''}十${ones > 0 ? ZH_DIGITS[ones]! : ''}`;
  });
}

/* ─────────────── folding (spelling differences the ear cannot hear) ─────────────── */

/** Zero-width and bidi controls, soft hyphen, BOM. */
const INVISIBLE = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
/** Apostrophes and hyphens join a word (l'homme, peut-être) rather than split it. */
const JOINERS = /['’ʼ`´\-‐‑]/g;
const PUNCTUATION = /[\p{P}\p{S}]/gu;

/** Start of each decimal-digit block we may meet: Arabic-Indic, Persian, Devanagari, Bengali. */
const DIGIT_BLOCKS = [0x0660, 0x06f0, 0x0966, 0x09e6];

function foldDigits(text: string): string {
  return text.replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF]/g, (digit) => {
    const code = digit.codePointAt(0)!;
    const block = DIGIT_BLOCKS.find((start) => code >= start && code <= start + 9)!;
    return String(code - block);
  });
}

function foldLatin(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300\u0301\u0302\u0308]/g, '') // grave, acute, circumflex, diaeresis — ñ and ç stay
    .normalize('NFC')
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae');
}

function foldArabic(text: string): string {
  return text
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '') // vowel marks, Quranic signs, tatweel
    .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627') // آ أ إ ٱ → ا
    .replace(/[\u0649\u06CC]/g, '\u064A') // ى and Persian ی → ي
    .replace(/\u06A9/g, '\u0643') // Persian ک → ك
    .replace(/\u0629/g, '\u0647'); // ة → ه
}

function foldDevanagari(text: string): string {
  return (
    text
      .replace(/([\u0915\u0916\u0917\u091C\u092B])\u093C/g, '$1') // क़ ख़ ग़ ज़ फ़ → without the dot
      .replace(/\u0901/g, '\u0902') // ँ → ं
      .replace(/\u0911/g, '\u0906') // ऑ → आ
      .replace(/\u0949/g, '\u093E') // ॉ → ा
      .replace(/\u0937/g, '\u0936') // ष → श
      // A nasal consonant joined to a stop of its own class is the same sound as an anusvara.
      .replace(/\u0919\u094D(?=[\u0915-\u0918])/g, '\u0902')
      .replace(/\u091E\u094D(?=[\u091A-\u091D])/g, '\u0902')
      .replace(/\u0923\u094D(?=[\u091F-\u0922])/g, '\u0902')
      .replace(/\u0928\u094D(?=[\u0924-\u0927])/g, '\u0902')
      .replace(/\u092E\u094D(?=[\u092A-\u092D])/g, '\u0902')
  );
}

function foldBengali(text: string): string {
  return text
    .replace(/\u09C0/g, '\u09BF') // ী → ি (no length contrast in speech)
    .replace(/\u09C2/g, '\u09C1') // ূ → ু
    .replace(/\u0988/g, '\u0987') // ঈ → ই
    .replace(/\u098A/g, '\u0989') // ঊ → উ
    .replace(/\u09A3/g, '\u09A8') // ণ → ন
    .replace(/\u09B7/g, '\u09B6') // ষ → শ
    .replace(/\u0999/g, '\u0982'); // ঙ → ং
}

/** Reduce already-normalised text to what was audibly said. Words stay separated by spaces. */
export function foldForHearing(lang: LangCode, text: string): string {
  let s = foldDigits(text.normalize('NFKC').toLowerCase().replace(INVISIBLE, ''));
  switch (LANGUAGES[lang].script) {
    case 'latin':
      s = foldLatin(s);
      break;
    case 'arabic':
      s = foldArabic(s);
      break;
    case 'devanagari':
      s = foldDevanagari(s);
      break;
    case 'bengali':
      s = foldBengali(s);
      break;
    case 'han':
      s = spellZhNumbers(toSimplified(s));
      break;
  }
  return s.replace(JOINERS, '').replace(PUNCTUATION, ' ').replace(/\s+/g, ' ').trim();
}

/* ─────────────── tokens ─────────────── */

interface Token {
  /** What to show the learner. */
  surface: string;
  /** What is compared. */
  key: string;
}

type Normalizer = Pick<LanguageTools, 'normalize'>;

const HAN = /\p{Script=Han}/u;
const WORD_CHAR = /[\p{L}\p{N}\p{M}]/u;

/** Chinese: one token per character; runs of other letters or digits (APP, 2024) stay whole. */
function zhTokens(tools: Normalizer, text: string): Token[] {
  const tokens: Token[] = [];
  let run = '';
  const endRun = () => {
    if (run) tokens.push({ surface: run, key: run });
    run = '';
  };
  for (const char of foldForHearing('zh', tools.normalize('zh', text))) {
    if (HAN.test(char)) {
      endRun();
      tokens.push({ surface: char, key: char });
    } else if (WORD_CHAR.test(char)) {
      run += char;
    } else {
      endRun();
    }
  }
  endRun();
  return tokens;
}

/** Other languages: the target's own words, so the result can be shown against the sentence. */
function targetTokens(tools: Normalizer, lang: LangCode, target: string): Token[] {
  const tokens: Token[] = [];
  for (const piece of target.split(/[\s\u2013\u2014/]+/u)) {
    const key = foldForHearing(lang, tools.normalize(lang, piece)).replace(/\s+/g, '');
    if (!key) continue;
    const surface = piece.replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '') || piece;
    tokens.push({ surface, key });
  }
  return tokens;
}

function transcriptKeys(tools: Normalizer, lang: LangCode, transcript: string): string[] {
  const folded = foldForHearing(lang, tools.normalize(lang, transcript));
  return folded ? folded.split(' ') : [];
}

/* ─────────────── matching ─────────────── */

/** Edits forgiven in a word of this many characters. Short words must match exactly. */
function allowedEdits(length: number): number {
  return length >= 10 ? 2 : length >= 6 ? 1 : 0;
}

/** Levenshtein distance, giving up (returning limit + 1) once it must exceed `limit`. */
function editDistance(a: string[], b: string[], limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + cost);
      current.push(value);
      if (value < best) best = value;
    }
    if (best > limit) return limit + 1;
    previous = current;
  }
  return previous[b.length]!;
}

function wordsMatch(target: string, heard: string): boolean {
  if (target === heard) return true;
  const a = Array.from(target);
  const limit = allowedEdits(a.length);
  return limit > 0 && editDistance(a, Array.from(heard), limit) <= limit;
}

interface Moves {
  /** Target token i was heard as transcript token j. */
  match(i: number, j: number): boolean;
  /** Target tokens i and i+1 were written as the single transcript token j. */
  merged?(i: number, j: number): boolean;
  /** Target token i was written as transcript tokens j and j+1. */
  split?(i: number, j: number): boolean;
}

/**
 * Aligns `n` target tokens with `m` transcript tokens in order, maximising how many target
 * tokens are heard. Returns one flag per target token.
 */
function align(n: number, m: number, moves: Moves): boolean[] {
  // best[i][j]: most target tokens that can be heard from target[i..] against transcript[j..].
  const best: number[][] = Array.from({ length: n + 2 }, () => new Array<number>(m + 2).fill(0));
  const cache = new Map<string, boolean>();
  const memo = (kind: string, i: number, j: number, test: () => boolean): boolean => {
    const id = `${kind}${i},${j}`;
    let value = cache.get(id);
    if (value === undefined) {
      value = test();
      cache.set(id, value);
    }
    return value;
  };
  const canMatch = (i: number, j: number) =>
    i < n && j < m && memo('m', i, j, () => moves.match(i, j));
  const canMerge = (i: number, j: number) =>
    moves.merged !== undefined && i + 1 < n && j < m && memo('g', i, j, () => moves.merged!(i, j));
  const canSplit = (i: number, j: number) =>
    moves.split !== undefined && i < n && j + 1 < m && memo('s', i, j, () => moves.split!(i, j));

  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m; j >= 0; j -= 1) {
      let value = Math.max(best[i + 1]![j]!, j < m ? best[i]![j + 1]! : 0);
      if (canMatch(i, j)) value = Math.max(value, 1 + best[i + 1]![j + 1]!);
      if (canMerge(i, j)) value = Math.max(value, 2 + best[i + 2]![j + 1]!);
      if (canSplit(i, j)) value = Math.max(value, 1 + best[i + 1]![j + 2]!);
      best[i]![j] = value;
    }
  }

  const heard = new Array<boolean>(n).fill(false);
  let i = 0;
  let j = 0;
  while (i < n) {
    const here = best[i]![j]!;
    if (canMatch(i, j) && here === 1 + best[i + 1]![j + 1]!) {
      heard[i] = true;
      i += 1;
      j += 1;
    } else if (canMerge(i, j) && here === 2 + best[i + 2]![j + 1]!) {
      heard[i] = true;
      heard[i + 1] = true;
      i += 2;
      j += 1;
    } else if (canSplit(i, j) && here === 1 + best[i + 1]![j + 2]!) {
      heard[i] = true;
      i += 1;
      j += 2;
    } else if (j < m && here === best[i]![j + 1]!) {
      j += 1; // an extra word in the transcript
    } else {
      i += 1; // this target word was not heard
    }
  }
  return heard;
}

/* ─────────────── public API ─────────────── */

export interface IntelligibilityOptions {
  /**
   * Chinese readings to use. Defaults to the dictionary loaded by `primeIntelligibility('zh')`;
   * pass null to force the built-in homophone list.
   */
  zhReadings?: ZhReadings | null;
}

function zhMoves(target: Token[], heard: Token[], readings: ZhReadings | null): Moves {
  const read = (tokens: Token[]): Array<string | undefined> | null => {
    if (!readings) return null;
    const positions: number[] = [];
    let text = '';
    tokens.forEach((token, index) => {
      if (HAN.test(token.key)) {
        positions.push(index);
        text += token.key;
      }
    });
    try {
      const syllables = readings.contextual(text);
      if (syllables.length !== positions.length) return null;
      const out = new Array<string | undefined>(tokens.length).fill(undefined);
      positions.forEach((position, k) => {
        out[position] = syllables[k];
      });
      return out;
    } catch {
      return null;
    }
  };
  const targetReadings = read(target);
  const heardReadings = read(heard);

  return {
    match(i, j) {
      const want = target[i]!.key;
      const got = heard[j]!.key;
      if (want === got) return true;
      const group = ZH_HOMOPHONE_GROUP.get(want);
      if (group !== undefined && group === ZH_HOMOPHONE_GROUP.get(got)) return true;
      const wanted = targetReadings?.[i];
      if (!readings || !heardReadings || !wanted) return false;
      // Heard a character that is said exactly like the target one, here or in general.
      const here = heardReadings[j];
      if (here === wanted) return true;
      let possible: string[];
      try {
        possible = readings.all(got);
      } catch {
        return false;
      }
      if (possible.includes(wanted)) return true;
      // A neutral-tone syllable (们, 吗, the second half of 喜欢) is a reduced form of the full
      // syllable; dictionaries disagree on marking it, so only the syllable is compared.
      if (!wanted.endsWith('0')) return false;
      const syllable = wanted.slice(0, -1);
      return [here, ...possible].some(
        (reading) => reading !== undefined && reading.replace(/\d$/, '') === syllable,
      );
    },
  };
}

/**
 * Compare what the recogniser heard with what the learner was trying to say.
 *
 * `understood` allows one missed token in five (so a single short word must be heard, and a
 * ten-word sentence may lose two); `match` is the plain share of target tokens heard.
 */
export function checkIntelligibility(
  tools: Normalizer,
  lang: LangCode,
  target: string,
  transcript: string,
  options: IntelligibilityOptions = {},
): IntelligibilityResult {
  let tokens: Token[];
  let flags: boolean[];
  if (lang === 'zh') {
    tokens = zhTokens(tools, target);
    const heard = zhTokens(tools, transcript);
    const readings = options.zhReadings === undefined ? loadedZh : options.zhReadings;
    flags = align(tokens.length, heard.length, zhMoves(tokens, heard, readings));
  } else {
    tokens = targetTokens(tools, lang, target);
    const heard = transcriptKeys(tools, lang, transcript);
    flags = align(tokens.length, heard.length, {
      match: (i, j) => wordsMatch(tokens[i]!.key, heard[j]!),
      // Joined or split spellings must agree exactly: tolerance here would let a long word
      // swallow a short neighbour that was never said.
      merged: (i, j) => tokens[i]!.key + tokens[i + 1]!.key === heard[j]!,
      split: (i, j) => tokens[i]!.key === heard[j]! + heard[j + 1]!,
    });
  }

  const total = tokens.length;
  const ok = flags.filter(Boolean).length;
  return {
    understood: total > 0 && total - ok <= Math.floor(total / 5),
    match: total > 0 ? ok / total : 0,
    heard: tokens.map((token, index) => ({ token: token.surface, ok: flags[index] === true })),
    transcript: transcript.trim(),
  };
}
