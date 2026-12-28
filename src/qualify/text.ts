/**
 * Deterministic text checks used for scoring: reply clean-up, script purity, English leakage,
 * word counts and similarity. Nothing here calls a model or loads data.
 */
import { LANGUAGES } from '@/contracts/languages';
import type { LangCode } from '@/contracts/languages';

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
export function purityOf(lang: LangCode, text: string): Array<{ clean: boolean; offenders?: string[] }> {
  if (LANGUAGES[lang].script === 'latin') return [];
  const profile = scriptProfile(lang, text);
  if (profile.letters === 0) return [];
  const clean = profile.latin === 0 && profile.foreign === 0 && profile.target > 0;
  return [clean ? { clean } : { clean, offenders: profile.offenders }];
}

/** Words written in Latin letters (two letters or more). */
export function latinWords(text: string): string[] {
  return text.normalize('NFC').match(/[\p{Script=Latin}][\p{Script=Latin}\p{M}'’-]+/gu) ?? [];
}

/* ───────────────────────────── English leakage ───────────────────────────── */

/** Unambiguous English function words — none is a common word of Spanish, French or Portuguese. */
const ENGLISH_MARKERS = new Set([
  'the', 'and', 'is', 'are', 'you', 'your', 'what', 'how', 'would', 'please', 'sorry', 'means', 'should', 'this', 'that',
  'with', 'have', 'they', 'english', 'hello', 'thanks', 'thank', 'yes', 'of', 'to', 'it', 'not', 'can', 'say', 'word',
  'translation', 'here', 'does', "don't", "it's", "i'm", 'bill', 'want', 'like', 'in', 'mean',
]);
/** Marker words that ARE ordinary words in one of the Latin-script languages. */
const NOT_ENGLISH: Partial<Record<LangCode, Set<string>>> = {
  es: new Set(['me', 'no', 'a', 'he', 'has', 'son', 'sin']),
  fr: new Set(['on', 'a', 'me', 'or', 'son', 'sans', 'pour', 'are', 'in']),
  pt: new Set(['a', 'me', 'do', 'no', 'as', 'for', 'tem', 'sim', 'in']),
};

/**
 * English words in a reply that should be in the target language. For non-Latin scripts every
 * Latin-script word counts; for Spanish, French and Portuguese only unmistakable English words.
 */
export function englishLeak(lang: LangCode, text: string): string[] {
  if (LANGUAGES[lang].script !== 'latin') return latinWords(text);
  const out: string[] = [];
  const skip = NOT_ENGLISH[lang];
  for (const word of text.toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) ?? []) {
    if (ENGLISH_MARKERS.has(word) && !skip?.has(word)) out.push(word);
  }
  return out;
}

/* ───────────────────────────── counting and comparing ───────────────────────────── */

const WORD_RE = /[\p{L}\p{M}\p{N}]+(?:['’\-][\p{L}\p{M}\p{N}]+)*/gu;
const HAN_RE = /\p{Script=Han}/gu;

/** Words for spaced scripts; Han characters (plus any embedded other words) for Chinese. */
export function countWords(lang: LangCode, text: string): number {
  if (lang === 'zh') {
    const han = text.match(HAN_RE)?.length ?? 0;
    const other = text.replace(HAN_RE, ' ').match(WORD_RE)?.length ?? 0;
    return han + other;
  }
  return text.match(WORD_RE)?.length ?? 0;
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
