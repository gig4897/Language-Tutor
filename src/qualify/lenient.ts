/**
 * The one place where something a model typed is compared with the answer key.
 *
 * It is the language tools' own lenient comparison — the one a learner's typed answer goes
 * through — so case, punctuation, no-break spaces, curly apostrophes and the standard spelling
 * alternations the tools know (Hindi गए / गये, जाएँगे / जायेंगे; Bengali কখনো / কখনও) never cost a
 * model anything. On top of it:
 *
 *  - a few alternations that are both standard and that the tools do not fold (yet) are folded
 *    here first: Hindi बजाय / बजाए; Bengali নিচে / নীচে, the future imperative কোরো / করো, and
 *    the final ো that verb endings may or may not carry (করব / করবো, করত / করতো, হল / হলো);
 *    Egyptian negation written joined or apart (مرحتش / ما رحتش / مارحتش). The tools accept the Bengali
 *    final ো "with a flag"; for a model it is simply another correct spelling, so it earns
 *    full marks;
 *  - what the tools accept with a flag otherwise (a missing accent in Spanish, French or
 *    Portuguese, a dropped dot on ড় / ड़, a loose final ى in Arabic) is reported as a `slip`:
 *    right word, wrong spelling. Callers give part credit for it.
 */
import type { LangCode } from '@/contracts/languages';
import type { LanguageTools } from '@/contracts/services';

export interface AnswerMatch {
  /** The answer is the expected one (possibly with a spelling slip). */
  correct: boolean;
  /** Correct, but only once an accent, dot or similar mark is forgiven. */
  slip: boolean;
}

const BN_FINAL_O = /([\u0980-\u09FF][\u09AC\u09A4\u099B])\u09CB(?![\u0980-\u09FF])/g; // ‑বো ‑তো ‑ছো
const BN_LO = /([\u0980-\u09FF]+)\u09B2\u09CB(?![\u0980-\u09FF])/g; // ‑লো
const BN_LO_SHORT = new Set(['হ', 'ছি', 'গে', 'এ', 'দি', 'নি', 'ভা']); // হলো ছিলো গেলো এলো দিলো নিলো ভালো

/** Fold the spelling alternations that are both standard (see the file header). */
export function foldAlternations(lang: LangCode, text: string): string {
  const s = String(text ?? '').normalize('NFC');
  if (lang === 'hi') return s.replace(/बजाए/g, 'बजाय');
  // Egyptian negation is written joined or apart, with or without the alif: مرحتش / ما رحتش /
  // مارحتش, معنديش / ماعنديش / ما عنديش, مفيش / ما فيش.
  if (lang === 'ar') return s.replace(/(^|[\s،؟.!])ما\s*([\u0621-\u064A\u064B-\u0652]{2,}ش)(?=$|[\s،؟.!])/gu, '$1م$2');
  if (lang === 'bn') {
    return s
      .replace(/নীচ/g, 'নিচ')
      // The future imperative is written with or without the ো that sets it apart: কোরো / করো, বোলো / বলো.
      .replace(/কোরো(?![\u0980-\u09FF])/g, 'করো')
      .replace(/বোলো(?![\u0980-\u09FF])/g, 'বলো')
      .replace(BN_FINAL_O, '$1')
      .replace(BN_LO, (match, stem: string) => {
        // বলো ("say!") is not বল: only drop the ো after a longer stem or in the commonest short forms.
        const consonants = stem.replace(/[^\u0995-\u09B9]/g, '').length;
        return consonants >= 2 || BN_LO_SHORT.has(stem) ? `${stem}\u09B2` : match;
      });
  }
  return s;
}

/** Compare what was typed with the accepted answers, leniently (see the file header). */
export function matchAnswer(lang: LangCode, tools: LanguageTools, expected: readonly string[], given: string): AnswerMatch {
  const result = tools.compare(
    lang,
    expected.map((e) => foldAlternations(lang, e)),
    foldAlternations(lang, given),
  );
  return { correct: result.correct, slip: result.correct && result.accentOnly };
}

/** Normalise for comparison: the tools' normal form, after the local alternations are folded. */
export function normalizeLenient(lang: LangCode, tools: LanguageTools, text: string): string {
  return tools.normalize(lang, foldAlternations(lang, text));
}
