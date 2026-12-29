/**
 * Deterministic text checks used for scoring: reply clean-up, script purity, English leakage,
 * word counts and similarity. Nothing here calls a model or loads data.
 */
import { LANGUAGES } from '@/contracts/languages';
import type { LangCode } from '@/contracts/languages';
import type { LanguageTools } from '@/contracts/services';
import { foldAlternations } from './lenient';

/* ───────────────────────────── cleaning replies ───────────────────────────── */

const THINK_BLOCK = /<think>[\s\S]*?<\/think>/gi;
const FENCE = /```[a-z]*\n?|```/gi;
const LEAD_LABEL = /^\s*(?:\*\*)?(?:answer|corrected(?: sentence)?|correction|correct(?: sentence)?|sentence|reply|output|the answer is|missing (?:word|text)|word|result|text|respuesta|réponse|resposta)(?:\*\*)?\s*[:：\-–]\s*/i;
const QUOTES = /^["'“”‘’«»「」『』`*_\s]+|["'“”‘’«»「」『』`*_\s]+$/gu;

/** Strip reasoning blocks, code fences and markdown emphasis. */
export function stripNoise(reply: string): string {
  return String(reply ?? '')
    .replace(THINK_BLOCK, ' ')
    .replace(FENCE, '')
    .replace(/\*\*/g, '')
    .trim();
}

/** The first non-empty line of a reply, without labels ("Answer:") and wrapping quotes. */
export function firstLine(reply: string): string {
  const lines = stripNoise(reply)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  let line = lines[0] ?? '';
  // "Answer:" alone on its own line, with the answer on the next one.
  if (/^[\p{L} ]{1,24}[:：]$/u.test(line) && lines[1]) line = lines[1];
  for (let i = 0; i < 2; i++) line = line.replace(LEAD_LABEL, '').replace(QUOTES, '');
  return line.trim();
}

function tidyLine(raw: string): string {
  let line = raw.trim();
  for (let i = 0; i < 2; i++) line = line.replace(LEAD_LABEL, '').replace(QUOTES, '');
  return line.trim();
}

/**
 * Where a short answer may be in a reply that was asked to contain nothing else. Some models
 * reason out loud first and put the answer on the last line, or wrap it in a sentence
 * ('The gap is "就".'). In order: the first line, the last line, the last quoted piece of the
 * last line. The exam measures the language here, not obedience to "nothing else".
 */
export function answerCandidates(reply: string): string[] {
  const lines = stripNoise(reply)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const out: string[] = [];
  const add = (s: string) => {
    const t = tidyLine(s);
    if (t && !out.includes(t)) out.push(t);
  };
  add(firstLine(reply));
  const last = lines[lines.length - 1] ?? '';
  add(last);
  const quoted = [...last.matchAll(/["“«「『'‘]([^"”»」』'’]{1,40})["”»」』'’]/gu)];
  const final = quoted[quoted.length - 1]?.[1];
  if (final) add(final);
  // "… the gap is: X" / "Answer: X" at the end of the last line.
  const tail = /[:：]\s*([^:：]{1,40})$/u.exec(last)?.[1];
  if (tail) add(tail.replace(/[.。]$/u, ''));
  return out;
}

/** All non-empty lines, cleaned the same way (list bullets and numbering removed). */
export function cleanLines(reply: string): string[] {
  return stripNoise(reply)
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)、:]|[a-eA-E][.)])\s*/, '').replace(QUOTES, '').trim())
    .filter(Boolean);
}

/* ───────────────────────────── scripts ───────────────────────────── */

const SCRIPT_RE: Record<string, RegExp> = {
  latin: /\p{Script=Latin}/u,
  han: /[\p{Script=Han}\u3005\u3007]/u,
  devanagari: /\p{Script=Devanagari}/u,
  arabic: /\p{Script=Arabic}/u,
  bengali: /\p{Script=Bengali}/u,
};
const LATIN = /\p{Script=Latin}/u;
const LETTER = /\p{L}/u;
/** Letters that belong to no script in particular (Arabic tatweel "ـ", the long-vowel mark "ー"…). */
const NEUTRAL = /[\p{Script=Common}\p{Script=Inherited}]/u;

/** Letters that belong to a neighbouring language's alphabet rather than this one's. */
const FOREIGN_LETTERS: Partial<Record<LangCode, RegExp>> = {
  // Persian / Urdu letters that Arabic does not use.
  ar: /[\u0679\u067E\u0686\u0688\u0691\u0698\u06A9\u06AF\u06BA\u06BE\u06C1\u06CC\u06D2]/u,
  // Assamese-only letters.
  bn: /[\u09F0\u09F1]/u,
};

/**
 * Common characters that exist only in Traditional Chinese (their Simplified forms differ).
 * A model that writes these for a Simplified-characters course is using the wrong script.
 */
const TRADITIONAL =
  '們個這來說時會學國對嗎麼為還沒見開關東車長問間電話語請謝買賣錢飯愛聽讀寫書馬魚鳥風雲氣熱師員現視覺觀親樂幾機樣歲兩萬無與從動過邊遠進裡點頭臉體醫藥當應該讓認識題願響雖難離雙錯鐘鐵銀門兒後麵課誰歡媽輛條歡場園圖館飛麗紅綠藍黃線練習試驗業員準備張給種實際歷節經濟圍區產發變帶處數總結論義讓記計設許訴詞調談論護貝費質貴輕輪轉較達運連遲適選隨險雜靜頁順顏顯類飲養駕驚髮鬧齊齒龍龜';
const TRADITIONAL_SET = new Set(Array.from(TRADITIONAL));

export interface ScriptProfile {
  /** All letters (any script). */
  letters: number;
  /** Letters in the language's own script. */
  target: number;
  /** Latin letters (only counted as foreign for non-Latin languages). */
  latin: number;
  /** Letters of any other script, plus neighbour-alphabet letters and Traditional-only Han. */
  foreign: number;
  /** target / letters, 0 when there are no letters. */
  share: number;
  /** The offending characters or words, for notes (at most 8). */
  offenders: string[];
}

export function scriptProfile(lang: LangCode, text: string): ScriptProfile {
  const kind = LANGUAGES[lang].script;
  const own = SCRIPT_RE[kind] as RegExp;
  const neighbour = FOREIGN_LETTERS[lang];
  let letters = 0;
  let target = 0;
  let latin = 0;
  let foreign = 0;
  const offenders = new Set<string>();
  for (const ch of text.normalize('NFC')) {
    if (!LETTER.test(ch) || NEUTRAL.test(ch)) continue;
    letters++;
    if (own.test(ch)) {
      if (neighbour?.test(ch) || (lang === 'zh' && TRADITIONAL_SET.has(ch))) {
        foreign++;
        offenders.add(ch);
      } else target++;
    } else if (LATIN.test(ch)) latin++;
    else {
      foreign++;
      offenders.add(ch);
    }
  }
  if (kind !== 'latin') for (const word of latinWords(text)) offenders.add(word);
  return { letters, target, latin, foreign, share: letters ? target / letters : 0, offenders: [...offenders].slice(0, 8) };
}

/**
 * A script-purity observation for one generated text, or nothing for Latin-script languages
 * and for empty text. Clean = no Latin letters, no other script, no neighbour-alphabet letters.
 */
export function purityOf(lang: LangCode, text: string, own?: ReadonlySet<string>): Array<{ clean: boolean; offenders?: string[] }> {
  if (LANGUAGES[lang].script === 'latin') return [];
  // Latin-script words the pack itself writes in this language ("Wi-Fi", "DJ", "Facebook") are
  // how the language spells them, not a slip into another script.
  // Nor is a capital letter standing alone: a speaker label ("A：你累吗？"), a size, T恤, X光.
  const body = text.normalize('NFC').replace(/(?<![\p{Script=Latin}\p{M}])[A-Z](?![\p{Script=Latin}\p{M}])/gu, ' ');
  const profile = scriptProfile(lang, own?.size ? withoutLatinWords(body, (word) => own.has(foldLatin(word))) : body);
  if (profile.letters === 0) return [];
  const clean = profile.latin === 0 && profile.foreign === 0 && profile.target > 0;
  return [clean ? { clean } : { clean, offenders: profile.offenders }];
}

const LATIN_WORD = /[\p{Script=Latin}][\p{Script=Latin}\p{M}'’-]+/gu;

/** Words written in Latin letters (two letters or more). */
export function latinWords(text: string): string[] {
  return text.normalize('NFC').match(LATIN_WORD) ?? [];
}

/** A Latin-script word as it is looked up in a word list: lower case, straight apostrophe, no hyphen or apostrophe at either end. */
export function foldLatin(word: string): string {
  return word.toLocaleLowerCase().replace(/’/g, "'").replace(/^[-']+|[-']+$/g, '');
}

/** The text with the Latin-script words that `drop` picks taken out. */
export function withoutLatinWords(text: string, drop: (word: string) => boolean): string {
  return text.normalize('NFC').replace(LATIN_WORD, (word) => (drop(word) ? ' ' : word));
}

/* ───────────────────────────── English leakage ───────────────────────────── */

/**
 * A word, in the Unicode sense: a run of letters and the marks written on them, with an
 * apostrophe allowed inside ("l'addition", "don't"). Never `[a-z]+`: that cuts "andén" into
 * "and" + "n" and "inútil" into "in" + "til", and finds English where there is none.
 * Zero-width joiners stay inside the word (Bengali and Devanagari conjuncts are written with them).
 */
const LETTERS = "[\\p{L}\\p{M}\\u200C\\u200D]";
const LEAK_WORD = new RegExp(`${LETTERS}+(?:['’]${LETTERS}+)*`, 'gu');

/** Unambiguous English function words — none is a common word of Spanish, French or Portuguese. */
const ENGLISH_MARKERS = new Set([
  'the', 'and', 'is', 'are', 'you', 'your', 'what', 'how', 'would', 'please', 'sorry', 'means', 'should', 'this', 'that',
  'with', 'have', 'they', 'english', 'hello', 'thanks', 'thank', 'yes', 'of', 'to', 'it', 'not', 'can', 'say', 'word',
  'translation', 'here', 'does', "don't", "it's", "i'm", 'bill', 'want', 'like', 'in', 'mean',
]);
/** Marker words that ARE ordinary words in one of the Latin-script languages. */
const NOT_ENGLISH: Partial<Record<LangCode, Set<string>>> = {
  es: new Set(['me', 'no', 'a', 'he', 'has', 'son', 'sin', 'can']), // "el can": the dog
  fr: new Set(['on', 'a', 'me', 'or', 'son', 'sans', 'pour', 'are', 'in']),
  pt: new Set(['a', 'me', 'do', 'no', 'as', 'for', 'tem', 'sim', 'in']),
};
/**
 * More everyday English, for telling an English word from a name when it is written with a
 * capital inside a text in another script ("Wait", "Only", "Let's" — against "Fawzia", "Skype").
 */
const COMMON_ENGLISH = new Set([
  ...ENGLISH_MARKERS,
  'no', 'okay', 'great', 'good', 'nice', 'sure', 'well', 'so', 'now', 'let', "let's", 'wait', 'only', 'also', 'but', 'or', 'if', 'for', 'from', 'on', 'at', 'by', 'be', 'am', 'was', 'were',
  'will', 'do', 'did', "didn't", 'my', 'me', 'we', 'he', 'she', 'his', 'her', 'our', 'their', 'there', 'where', 'when', 'why', 'who', 'which', 'one', 'two', 'three', 'first', 'next', 'then',
  'very', 'more', 'some', 'any', 'all', 'new', 'see', 'go', 'come', 'take', 'make', 'get', 'know', 'think', 'need', 'keep', 'just', 'correction', 'note', 'reply', 'answer', 'step', 'better',
  'welcome', 'goodbye', 'bye', 'hi', 'sir', 'madam', 'learner', 'tutor', 'i', 'a', 'an', 'as', 'must', 'may', 'might', 'could', 'has', 'had', 'been', 'being', 'about', 'because', 'after', 'before',
]);

const lower = (word: string) => word.toLocaleLowerCase().replace(/’/g, "'");
/** Markers that are also first names: with a capital they are the name ("Bill vit près de la mer."). */
const ALSO_A_NAME = new Set(['bill']);

/** Is this (Latin-script) word an everyday English word, whatever its capitals? */
export function isCommonEnglish(word: string): boolean {
  const plain = foldLatin(word);
  return COMMON_ENGLISH.has(plain) || plain.split("'").some((part) => COMMON_ENGLISH.has(part));
}

/**
 * In a text in another script: is this Latin-script word English (or the language romanised),
 * as opposed to a name, an initialism, or a word the pack itself writes in Latin letters?
 */
export function isForeignLatin(word: string, allowed?: ReadonlySet<string>): boolean {
  const plain = foldLatin(word);
  if (!plain || allowed?.has(plain)) return false;
  return !/^\p{Lu}/u.test(word) || isCommonEnglish(plain);
}

/**
 * English in a reply that should be in the language being learned.
 *
 * Spanish, French, Portuguese: only unmistakable English words count ("the", "please"), and a
 * word is compared whole — an accented word is never cut at its accent. An English word behind
 * an elision ("l'english") or inside a contraction ("can't") is found too.
 *
 * Mandarin, Hindi, Arabic, Bengali: a word in Latin letters counts when it is written small
 * (English, or the language romanised — neither belongs in the line) or is a common English
 * word. It does NOT count when it is a name or an initialism — it starts with a capital and is
 * no common English word ("Fawzia", "Port Said", "KTV") — or when it is in `allowed`: the
 * Latin-script words the pack itself uses in that language, the task's own names, and whatever
 * the learner wrote. Whether Latin letters belong in the text at all is the script-purity
 * check's business (`purityOf`), not this one's.
 */
export function englishLeak(lang: LangCode, text: string, allowed?: ReadonlySet<string>): string[] {
  const nfc = text.normalize('NFC');
  const out: string[] = [];
  if (LANGUAGES[lang].script !== 'latin') {
    for (const word of latinWords(nfc)) if (isForeignLatin(word, allowed)) out.push(word);
    return out;
  }
  const skip = NOT_ENGLISH[lang];
  for (const token of nfc.match(LEAK_WORD) ?? []) {
    const word = lower(token);
    // The whole word, then its parts on either side of an apostrophe: "it's", "l'english", "can't".
    const hit = [word, ...(word.includes("'") ? word.split("'") : [])].find((part) => ENGLISH_MARKERS.has(part) && !skip?.has(part));
    if (!hit || allowed?.has(hit)) continue;
    if (ALSO_A_NAME.has(hit) && /^\p{Lu}/u.test(token)) continue;
    out.push(hit);
  }
  return out;
}

/* ───────────────────────────── counting and comparing ───────────────────────────── */

/** A counted word: letters, marks and digits, joined by an apostrophe or hyphen ("peut-être", "s'il"); zero-width joiners do not end it. */
const WORD_RE = /[\p{L}\p{M}\p{N}\u200C\u200D]+(?:['’\-][\p{L}\p{M}\p{N}\u200C\u200D]+)*/gu;
const HAN_RE = /\p{Script=Han}/gu;

/** Words for spaced scripts; Han characters (plus any embedded other words) for Chinese. */
export function countWords(lang: LangCode, text: string): number {
  if (lang === 'zh') {
    const han = text.match(HAN_RE)?.length ?? 0;
    const other = text.replace(HAN_RE, ' ').match(WORD_RE)?.length ?? 0;
    return han + other;
  }
  // A joiner standing alone between spaces is not a word.
  return (text.match(WORD_RE) ?? []).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

/**
 * Fold a text for matching against a word list (farewells, opinion markers, reaction openers).
 *
 * It starts from the language tools' own lenient form — the one a learner's typed answer is
 * compared in — so every spelling the tools already treat as the same word is the same here:
 * Hindi nukta on borrowed sounds (ज़ / ज, फ़ / फ), chandrabindu and anusvara (हूँ / हूं), a half
 * nasal (हिन्दी / हिंदी), ये / ए and यी / ई (गये / गए, लिये / लिए); Bengali ঙ / ং, final ও / ো, and
 * য় / ড় / ঢ় written as one character or as letter + dot; Arabic vowel signs, tatweel and the
 * forms of alif with hamza or madda; joiners inside a word; no-break spaces; apostrophe style.
 * On top of that, for a list: accents are ignored in Latin script ("A bientôt" = "à bientôt"),
 * Arabic final ى is ي and ة is ه, and punctuation is a word break.
 *
 * The marks of Devanagari and Bengali that are vowels stay: they are the word.
 */
export function foldForList(lang: LangCode, text: string, tools: LanguageTools): string {
  let s = tools.normalize(lang, foldAlternations(lang, String(text ?? '')));
  const script = LANGUAGES[lang].script;
  if (script === 'latin') s = s.replace(/œ/g, 'oe').replace(/æ/g, 'ae').normalize('NFD').replace(/\p{M}/gu, '');
  else if (script === 'arabic') s = s.replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627').replace(/\u0649/g, '\u064A').replace(/\u0629/g, '\u0647');
  return s.replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}

/** A word that is the whole phrase must be this long (in letters) before a proclitic is looked for in front of it. */
const AR_MIN_STEM = 3;

/**
 * The forms an Arabic word takes with a proclitic written onto it: و / ف ("and", "so"), then
 * ب / ل ("with", "for"), then the article — وأشوفك, ومع السلامة, برأيي, والسلامة, للقاء. A word
 * that is the whole phrase must have three letters or more: a shorter one (لا, من) is too easily
 * the end of another word (ولا, بمن). (`word` is already folded: no vowel signs, plain alif.)
 */
function withProclitics(word: string, alone: boolean): string[] {
  if (Array.from(word).length < (alone ? AR_MIN_STEM : 2)) return [];
  const out: string[] = [];
  const LAM = '\u0644';
  const hasArticle = word.startsWith(`\u0627${LAM}`);
  // li- before the article is written لل, and before a word that itself begins with ل the three
  // lams are written as two: ل + اللقاء = للقاء.
  const liArticle = (stem: string) => (stem.startsWith(LAM) ? `${LAM}${stem}` : `${LAM}${LAM}${stem}`);
  for (const conj of ['', '\u0648', '\u0641']) {
    for (const prep of ['', '\u0628', LAM]) {
      const body = prep === LAM && hasArticle ? liArticle(word.slice(2)) : `${prep}${word}`;
      if (conj || prep) out.push(`${conj}${body}`);
      if (!hasArticle) out.push(`${conj}${prep === LAM ? liArticle(word) : `${prep}\u0627${LAM}${word}`}`);
    }
  }
  return out;
}

/**
 * Does `text` contain `phrase` as whole words (anywhere, for Chinese)? Both are folded with
 * `foldForList`. In Arabic the phrase's first word may carry a proclitic in the text, so a
 * list need not spell out وأشوفك beside أشوفك.
 */
export function containsPhrase(lang: LangCode, text: string, phrase: string, tools: LanguageTools): boolean {
  const hay = foldForList(lang, text, tools);
  const needle = foldForList(lang, phrase, tools);
  if (!needle) return false;
  if (lang === 'zh') return hay.replace(/\s+/g, '').includes(needle.replace(/\s+/g, ''));
  if (` ${hay} `.includes(` ${needle} `)) return true;
  if (lang !== 'ar') return false;
  const at = needle.indexOf(' ');
  const first = at < 0 ? needle : needle.slice(0, at);
  const rest = at < 0 ? ' ' : `${needle.slice(at)} `;
  return withProclitics(first, at < 0).some((form) => ` ${hay} `.includes(` ${form}${rest}`));
}

/** Comparison units: characters for Chinese, words otherwise. Input should already be normalised. */
export function units(lang: LangCode, normalized: string): string[] {
  if (lang === 'zh') return Array.from(normalized.replace(/\s+/g, ''));
  return normalized.split(/\s+/).filter(Boolean);
}

export function levenshtein<T>(a: readonly T[], b: readonly T[]): number {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row.push(Math.min((prev[j] as number) + 1, (row[j - 1] as number) + 1, (prev[j - 1] as number) + cost));
    }
    prev = row;
  }
  return prev[b.length] as number;
}

/** 1 − (unit edit distance / longer length): 1 = identical, 0 = nothing in common. */
export function similarity(lang: LangCode, a: string, b: string): number {
  const ua = units(lang, a);
  const ub = units(lang, b);
  const longest = Math.max(ua.length, ub.length);
  return longest ? 1 - levenshtein(ua, ub) / longest : 1;
}

/**
 * Order-blind overlap of two texts' units (Dice coefficient over multisets): 1 = the same words,
 * whatever their order. Used to recognise a re-ordered sentence as a version of the original.
 */
export function overlap(lang: LangCode, a: string, b: string): number {
  const ua = units(lang, a);
  const ub = units(lang, b);
  if (!ua.length || !ub.length) return 0;
  const counts = new Map<string, number>();
  for (const u of ua) counts.set(u, (counts.get(u) ?? 0) + 1);
  let shared = 0;
  for (const u of ub) {
    const n = counts.get(u) ?? 0;
    if (n > 0) {
      shared++;
      counts.set(u, n - 1);
    }
  }
  return (2 * shared) / (ua.length + ub.length);
}

/** Character-level similarity (for single words and short strings). */
export function charSimilarity(a: string, b: string): number {
  const ca = Array.from(a);
  const cb = Array.from(b);
  const longest = Math.max(ca.length, cb.length);
  return longest ? 1 - levenshtein(ca, cb) / longest : 1;
}

export function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

export function mean(values: readonly number[]): number {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}

export function round(value: number, places = 3): number {
  const f = 10 ** places;
  return Math.round(value * f) / f;
}

/** Shorten text for result files. */
export function clip(text: string, max = 400): string {
  const s = String(text ?? '');
  return s.length > max ? `${s.slice(0, max)}…` : s;
}
