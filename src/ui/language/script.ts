import { LANGUAGES } from '@/contracts/languages';
import type { LangCode, ScriptKind, Sentence } from '@/contracts';

/**
 * The attributes EVERY element holding target-language text must carry: the right `lang` (so
 * fonts, hyphenation, spell-check and screen-reader voices switch) and `dir` (Arabic is
 * right-to-left inside our left-to-right interface). Spread it: `<span {...langAttrs('ar')}>`.
 */
export function langAttrs(lang: LangCode): { lang: string; dir: 'ltr' | 'rtl'; 'data-script': ScriptKind } {
  const info = LANGUAGES[lang];
  return { lang: info.bcp47, dir: info.dir, 'data-script': info.script };
}

/** Attributes for romanised text (pinyin, transliteration): Latin script, always left-to-right. */
export function romanAttrs(lang: LangCode): { lang: string; dir: 'ltr' } {
  return { lang: `${lang}-Latn`, dir: 'ltr' };
}

/** Whether this language has romanisation at all (Spanish, French and Portuguese do not). */
export function hasRomanization(lang: LangCode): boolean {
  return LANGUAGES[lang].romanization !== 'none';
}

/**
 * Start offset of each token within `sentence.text`. Tokens normally concatenate to the text,
 * but we search forward so a missing whitespace token cannot throw the offsets off.
 */
export function tokenOffsets(sentence: Sentence): number[] {
  const offsets: number[] = [];
  let cursor = 0;
  for (const token of sentence.tokens) {
    const found = token.surface ? sentence.text.indexOf(token.surface, cursor) : -1;
    const start = found >= 0 ? found : cursor;
    offsets.push(start);
    cursor = start + token.surface.length;
  }
  return offsets;
}

/**
 * Which token is being spoken, given the character index a speech provider reports through
 * `SpeakOptions.onBoundary`. Returns the index of the word token at or just before it, or -1.
 */
export function tokenIndexAtChar(sentence: Sentence, charIndex: number): number {
  if (charIndex < 0) return -1;
  const offsets = tokenOffsets(sentence);
  let match = -1;
  for (let i = 0; i < sentence.tokens.length; i++) {
    const token = sentence.tokens[i];
    const start = offsets[i];
    if (!token || start === undefined || !token.isWord) continue;
    if (start <= charIndex) match = i;
    else break;
  }
  return match;
}
