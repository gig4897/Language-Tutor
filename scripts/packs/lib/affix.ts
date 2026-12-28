/**
 * Light affix stripping for forms Wiktionary's tables do not list.
 *
 * Arabic writes conjunctions, prepositions, the article and object/possessive pronouns attached
 * to the word (وبالكتاب = wa + bi + al + kitāb). Bengali attaches case endings, definiteness
 * markers and emphatic clitics. Neither is in the inflection tables, so a large share of running
 * text would otherwise be unmatched.
 *
 * A segmentation is only accepted when the remaining stem IS a known form — so this cannot
 * invent words.
 */
import type { LangCode } from '../../../src/contracts/languages';

const nfc = (list: string[]) => list.map((s) => s.normalize('NFC'));

// After dictKey, all alif variants are plain ا, so "ال" matches أل / إل spellings too.
const AR_PREFIXES = [
  '', 'وبال', 'فبال', 'وكال', 'وال', 'فال', 'بال', 'كال', 'ولل', 'فلل', 'لل', 'ال', 'وب', 'ول', 'وك', 'فب', 'فل', 'وس', 'فس', 'و', 'ف', 'ب', 'ل', 'ك', 'س',
];
const AR_SUFFIXES = ['', 'هما', 'كما', 'هم', 'هن', 'كم', 'كن', 'ها', 'نا', 'ني', 'ه', 'ك', 'ي'];
const AR_IMPERFECT_START = new Set(['ي', 'ت', 'ن', 'ا']);

const BN_SUFFIXES = nfc([
  'গুলোকে', 'গুলোর', 'গুলোতে', 'গুলো', 'গুলি', 'গুলা', 'টাকে', 'টার', 'টাতে', 'টিকে', 'টির', 'টিতে', 'দেরকে', 'দের',
  'েরা', 'রা', 'টা', 'টি', 'কে', 'য়ের', 'ের', 'র', 'তে', 'য়', 'ে', 'ও', 'ই',
]);

/** Candidate stems of `key`, longest first, without checking them against a word list. */
export function candidateStems(lang: LangCode, key: string): string[] {
  const out: string[] = [];
  const push = (stem: string) => {
    if (stem.length >= 2 && stem !== key && !out.includes(stem)) out.push(stem);
  };
  if (lang === 'ar') {
    for (const p of AR_PREFIXES) {
      if (!key.startsWith(p)) continue;
      for (const s of AR_SUFFIXES) {
        if (!p && !s) continue;
        if (!key.endsWith(s) || key.length - p.length - s.length < 2) continue;
        const stem = key.slice(p.length, key.length - s.length);
        if (p.endsWith('س') && !AR_IMPERFECT_START.has(stem[0]!)) continue; // sa- only before imperfect verbs
        push(stem);
        if (s && stem.endsWith('ت')) push(`${stem.slice(0, -1)}ة`); // tāʾ marbūṭa opens before a suffix
      }
    }
  } else if (lang === 'bn') {
    for (const s of BN_SUFFIXES) {
      if (key.endsWith(s) && key.length - s.length >= 2) push(key.slice(0, key.length - s.length));
    }
  }
  return out.sort((a, b) => b.length - a.length);
}

/**
 * The stem(s) of a token that are known forms, or undefined. When several segmentations work
 * (يمكنني = يمكن + ني "I can", or يمكنن + ي from the rare verb "to mechanize"), the stem that is
 * the more frequent word on its own wins; without frequencies, the longest.
 */
export function stripAffixes(lang: LangCode, key: string, known: (k: string) => boolean, frequency?: (k: string) => number): string[] | undefined {
  const stems = candidateStems(lang, key).filter(known);
  if (stems.length === 0) return undefined;
  if (frequency) {
    const best = Math.max(...stems.map(frequency));
    if (best > 0) return stems.filter((s) => frequency(s) >= 0.5 * best).slice(0, 2);
  }
  const longest = stems[0]!.length;
  return stems.filter((s) => s.length === longest);
}
