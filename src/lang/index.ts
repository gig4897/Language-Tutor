/**
 * Language tooling for the seven launch languages.
 *
 *   createLanguageTools(content, opts?)   the `LanguageTools` service, plus `preload(lang)`
 *
 * Call `preload(lang)` when a language is opened: it loads the lexicon index (and, for zh, the
 * pinyin library, which lives in its own lazily loaded chunk) so that the first `tokenize` is
 * instant and `compare('zh', …)` — which is synchronous — can accept pinyin for a character
 * answer. Passing the item's own pinyin among `expected` works without any loading.
 *
 * The pieces are also exported for callers that already hold the data and want to stay
 * synchronous (the dictionary screen, tests):
 *
 *   normalizeAnswer / compareAnswer            answer checking without a tools instance
 *   tokenizeSync(index, text) / resolveForm    tokenise or lemmatise against a `LexIndex`
 *   transliterateIndic / transliterateArabic   the fallback romanisers, in the authored schemes
 *                                              (exact-ish for hi and vowelled ar; approximate for bn)
 *   pinyinKey, looseKey, romanKey, editDistance …   string folding (see fold.ts)
 */
export { createLanguageTools } from './tools';
export type { ExtendedLanguageTools, LanguageToolsOptions } from './tools';
export { compareAnswer, normalizeAnswer, typoTolerance, ZH_PINYIN_MAX_CHARS } from './normalize';
export type { CompareContext, CompareResult } from './normalize';
export { resolveForm, tokenizeSync } from './tokenize';
export type { Draft, TokenizeEnv } from './tokenize';
export { segmentHan } from './zh';
export { transliterateIndic, transliterateWord } from './indic';
export { transliterateArabic, transliterateArabicWord } from './arabic';
export {
  asciiDigits,
  editDistance,
  hasHan,
  hasTargetScript,
  isHanOnly,
  isLatinLang,
  looksLikePinyin,
  looseKey,
  pinyinKey,
  romanKey,
  stripLatinDiacritics,
} from './fold';
export type { PinyinKey } from './fold';
