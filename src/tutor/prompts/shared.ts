/**
 * Pieces every prompt shares: how we name the language, how we describe the learner, and the
 * script rules. Prompts stay short on purpose — small local models follow five plain rules
 * better than fifteen clever ones.
 */
import type { ChatMessage, LangCode } from '@/contracts';

/** Bump when any prompt's wording or schema changes (shown in debug output, useful in bug reports). */
export const PROMPTS_VERSION = '2026-12-29.1';

const NAMES: Record<LangCode, string> = {
  zh: 'Mandarin Chinese (Simplified characters)',
  hi: 'Hindi (Devanagari script)',
  es: 'Latin American Spanish',
  ar: 'Modern Standard Arabic',
  fr: 'French (France)',
  bn: 'Bengali (Standard Colloquial, Bengali script)',
  pt: 'Brazilian Portuguese',
};

const SHORT: Record<LangCode, string> = {
  zh: 'Chinese',
  hi: 'Hindi',
  es: 'Spanish',
  ar: 'Arabic',
  fr: 'French',
  bn: 'Bengali',
  pt: 'Portuguese',
};

/** Full name for instructions: "Latin American Spanish", "Egyptian Arabic", "European Portuguese". */
export function languageName(lang: LangCode, variety?: string): string {
  if (lang === 'ar')
    return variety === 'egy' ? 'Egyptian Arabic (Cairo dialect, Arabic script)' : NAMES.ar;
  if (lang === 'pt' && variety === 'pt') return 'European Portuguese (Portugal)';
  return NAMES[lang];
}

/** One word for use inside JSON examples: "Spanish". */
export function shortName(lang: LangCode): string {
  return SHORT[lang];
}

/**
 * The variety a piece of text is in, for the two languages that label it (Sentence.variety):
 * Arabic is taught the integrated way — MSA ('msa') for reading, Egyptian ('egy') for
 * conversation; Portuguese is Brazilian ('br') unless the content says European ('pt').
 * `explicit` is the label carried by pack content, which always wins.
 */
export function varietyOf(
  lang: LangCode,
  use: 'reading' | 'conversation',
  explicit?: string,
): string | undefined {
  if (lang === 'ar') {
    if (explicit === 'msa' || explicit === 'egy') return explicit;
    return use === 'conversation' ? 'egy' : 'msa';
  }
  if (lang === 'pt') return explicit === 'pt' ? 'pt' : 'br';
  return explicit || undefined;
}

export function scriptRule(lang: LangCode, vowelling?: 'full' | 'partial' | 'none'): string | null {
  switch (lang) {
    case 'zh':
      return 'Write in Simplified Chinese characters only. No pinyin, no English.';
    case 'hi':
      return 'Write in Devanagari script only. No Latin letters.';
    case 'bn':
      return 'Write in Bengali script only. No Latin letters.';
    case 'ar':
      if (vowelling === 'full')
        return 'Write in Arabic script with FULL vowel marks (tashkeel) on every word.';
      if (vowelling === 'partial')
        return 'Write in Arabic script. Add vowel marks only where a learner could misread the word.';
      return 'Write in Arabic script without vowel marks.';
    default:
      return null;
  }
}

/**
 * Languages where we also ask for a romanised copy of each line, as a fallback for when local
 * transliteration is unavailable: Hindi and Bengali. Not Arabic — a model's reading of
 * unvowelled Arabic is a guess, so there the language tools are the only source and a sentence
 * they cannot romanise simply has no romanisation.
 */
export function wantsRom(
  lang: LangCode,
  romanization: 'shown' | 'on-tap' | 'off' = 'shown',
): boolean {
  return (lang === 'hi' || lang === 'bn') && romanization !== 'off';
}

/** How the learner's vocabulary and grammar are described to the model. */
export interface Pitch {
  cefr: string;
  level: number;
  /** When the learner's vocabulary is small enough, the actual list of words they know. */
  allowed?: string[];
  /**
   * True when the learner model counts so few words as known that an "allowed words only" rule
   * cannot be met by any text. The model is then asked for first-lessons vocabulary instead, and
   * everything it uses is glossed.
   */
  beginner?: boolean;
  topRank: number;
  extra: string[];
  avoid: string[];
  /** Titles of grammar points the learner has met. */
  grammar: string[];
}

export function maxSentenceWords(level: number): number {
  if (level < 2) return 7;
  if (level < 3) return 10;
  if (level < 4) return 14;
  return 20;
}

/**
 * Vocabulary rules as bullet lines. `strict` is for fluency texts, where nothing new may appear;
 * `newWords` says the prompt also lists new words to weave in; `live` is for conversation, where
 * the character's facts (prices, times) must stay usable — as digits, which always count as known —
 * and where the list is a preference, not a fence. Held to "ONLY these words", good models swapped
 * in listed words that were wrong: Hindi रूप ("form") for रुपये (rupees), which was not on the list.
 */
export function vocabularyRules(
  pitch: Pitch,
  options: { strict?: boolean; newWords?: boolean; live?: boolean; variety?: string; lang: LangCode },
): string[] {
  const rules: string[] = [];
  if (pitch.beginner) {
    rules.push(
      `The learner is just starting. Use only the most basic, most common ${shortName(options.lang)} words — the ones taught in the very first lessons — and reuse the same words rather than adding new ones.`,
    );
    if (pitch.allowed?.length)
      rules.push(`Words they already know: ${pitch.allowed.slice(0, 40).join(', ')}.`);
  } else if (pitch.allowed?.length && options.live) {
    rules.push(
      'The words they know are listed under WORDS THEY KNOW. Build what you say from those (any form of them), plus names and numbers, and keep it simple.',
      'Being right comes first. When the word you need is not on the list, use the ordinary word people really say here. Never use a listed word for something it does not mean, and never leave a sentence vague or broken to stay on the list.',
    );
    if (options.lang === 'ar' && options.variety === 'egy')
      rules.push(
        'The list is in Standard Arabic and you speak Egyptian: say everything the way people in Cairo say it (عايز, not يريد; بس, not فقط; إيه, not ماذا).',
      );
  } else if (pitch.allowed) {
    const plus =
      options.newWords && !options.strict && !options.live
        ? ', plus the new words and the names given'
        : '';
    rules.push(
      pitch.allowed.length
        ? `Use ONLY words from the ALLOWED WORDS list (any form of them: plurals, conjugations)${plus}. If a word is not on the list, say it another way.`
        : 'The learner knows almost no words yet. Use only the new words, names, and the simplest function words.',
    );
  } else {
    rules.push(
      `The learner knows about the ${pitch.topRank} most common ${shortName(options.lang)} words. Use only very common everyday words${options.strict ? ' — nothing rare, technical or literary' : ''}.`,
    );
    if (pitch.extra.length) rules.push(`They also know: ${pitch.extra.slice(0, 25).join(', ')}.`);
    if (pitch.avoid.length)
      rules.push(`They do NOT know these yet, avoid them: ${pitch.avoid.slice(0, 25).join(', ')}.`);
  }
  if (pitch.grammar.length)
    rules.push(
      `Grammar: stay within what they have met — ${pitch.grammar.slice(0, 12).join('; ')}.`,
    );
  else if (pitch.level < 2) rules.push('Grammar: only short, simple present-tense sentences.');
  return rules;
}

export function allowedBlock(pitch: Pitch, options: { live?: boolean } = {}): string {
  return pitch.allowed?.length && !pitch.beginner
    ? `\n${options.live ? 'WORDS THEY KNOW' : 'ALLOWED WORDS'}: ${pitch.allowed.join(', ')}\n`
    : '';
}

export function bullets(lines: Array<string | null | undefined | false>): string {
  return lines
    .filter((l): l is string => !!l)
    .map((l) => `- ${l}`)
    .join('\n');
}

export function system(text: string): ChatMessage {
  return { role: 'system', content: text };
}
export function user(text: string): ChatMessage {
  return { role: 'user', content: text };
}
export function assistant(text: string): ChatMessage {
  return { role: 'assistant', content: text };
}

export const JSON_ONLY = 'Reply with JSON only — no notes, no markdown.';
