/**
 * Arabic helpers: stripping the particles that are written attached to a word, and romanising
 * text that carries its vowel marks.
 *
 * Unvowelled Arabic cannot be romanised without knowing the word (كتب is kataba, kutub or
 * kutiba), so `transliterateArabic` returns `undefined` unless every consonant that needs a
 * vowel mark has one. Guessing is worse than showing nothing.
 */
import type { LexHit, LexIndex } from '@/content/lex-index';

/* ───────────────────────────── attached particles ───────────────────────────── */

interface Proclitic {
  text: string;
  /** Romanisation prefixed to the stem's ("wa-", "bi-l-"). */
  rom: string;
  /** Contains the article, which makes the split close to certain. */
  article: boolean;
  /** sa-/sawfa-style future marker: only before an imperfect verb. */
  future: boolean;
}

function buildProclitics(): Proclitic[] {
  const out: Proclitic[] = [];
  const conj: Array<[string, string]> = [
    ['', ''],
    ['و', 'wa-'],
    ['ف', 'fa-'],
  ];
  const prep: Array<[string, string]> = [
    ['', ''],
    ['ب', 'bi-'],
    ['ل', 'li-'],
    ['ك', 'ka-'],
  ];
  for (const [c, cRom] of conj) {
    for (const [p, pRom] of prep) {
      if (c || p) out.push({ text: c + p, rom: cRom + pRom, article: false, future: false });
      // li + al is written لل; otherwise the article keeps its alif.
      out.push({
        text: c + (p === 'ل' ? 'لل' : `${p}ال`),
        rom: `${cRom}${pRom}l-`.replace(/^l-$/, 'al-'),
        article: true,
        future: false,
      });
    }
    out.push({ text: `${c}س`, rom: `${cRom}sa-`, article: false, future: true });
  }
  // Most reliable first: article-bearing, then by length (longer prefixes explain more).
  return out.sort((a, b) => Number(b.article) - Number(a.article) || b.text.length - a.text.length);
}

const PROCLITICS = buildProclitics();
const PRONOUN_SUFFIXES = ['هما', 'كما', 'هم', 'هن', 'كم', 'كن', 'ها', 'نا', 'ني', 'ه', 'ك', 'ي'];
/**
 * Endings of nouns and adjectives with how doubtful each is: the alif of the indefinite
 * accusative (كتابًا), the feminine ending, then the regular plural and dual endings.
 */
const NOMINAL_SUFFIXES: Array<[string, number]> = [
  ['ا', 1.5],
  ['ة', 2],
  ['ات', 3],
  ['ون', 3],
  ['ين', 3],
  ['ان', 3],
];
const PRONOUN_DOUBT = 3;
const IMPERFECT_START = new Set(['ي', 'ت', 'ن', 'ا']);

export interface ArabicAnalysis {
  hits: LexHit[];
  /** Romanisation of the stripped proclitics ("wa-l-"), '' if none. */
  prefixRom: string;
  /** True if anything was removed from the end (the stem's romanisation no longer fits). */
  suffixed: boolean;
}

/**
 * Explain an unknown word as particles + a known stem. Only called when the whole word is not
 * a known form; a split is accepted only when what remains is one. Best analysis first.
 */
export function analyseArabic(key: string, index: LexIndex): ArabicAnalysis | undefined {
  const length = Array.from(key).length;
  const found: Array<ArabicAnalysis & { score: number }> = [];
  const tryStem = (
    stem: string,
    prefix: Proclitic | undefined,
    suffixed: boolean,
    score: number,
  ) => {
    const hits = index.hits(stem);
    if (hits.length) found.push({ hits, prefixRom: prefix?.rom ?? '', suffixed, score });
  };

  const prefixes: Array<Proclitic | undefined> = [
    undefined,
    ...PROCLITICS.filter((p) => key.startsWith(p.text)),
  ];
  for (const prefix of prefixes) {
    const afterPrefix = prefix ? key.slice(prefix.text.length) : key;
    // wa- is everywhere, bi-/li-/fa- are common, ka- ("like") is rare enough to doubt.
    const prefixPenalty = !prefix
      ? 0
      : prefix.article
        ? 1
        : prefix.text === 'و'
          ? 1.5
          : prefix.text.includes('ك')
            ? 3.5
            : 2;
    const minStem = !prefix || prefix.article || prefix.text === 'و' ? 2 : 3;
    if (prefix) {
      if (Array.from(afterPrefix).length < minStem) continue;
      if (prefix.future && !IMPERFECT_START.has(afterPrefix[0] as string)) continue;
      tryStem(afterPrefix, prefix, false, prefixPenalty);
    }
    for (const suffix of PRONOUN_SUFFIXES) {
      if (!afterPrefix.endsWith(suffix)) continue;
      const stem = afterPrefix.slice(0, afterPrefix.length - suffix.length);
      if (Array.from(stem).length < 2 || (length < 4 && !prefix)) continue;
      tryStem(stem, prefix, true, prefixPenalty + PRONOUN_DOUBT);
      if (stem.endsWith('ت'))
        tryStem(`${stem.slice(0, -1)}ة`, prefix, true, prefixPenalty + PRONOUN_DOUBT); // tāʾ marbūṭa opens before a suffix
    }
    if (prefix && !prefix.article && prefix.text !== 'و') continue;
    for (const [suffix, doubt] of NOMINAL_SUFFIXES) {
      if (!afterPrefix.endsWith(suffix)) continue;
      const stem = afterPrefix.slice(0, afterPrefix.length - suffix.length);
      if (Array.from(stem).length < 3) continue;
      tryStem(stem, prefix, true, prefixPenalty + doubt);
      if (suffix === 'ات') tryStem(`${stem}ة`, prefix, true, prefixPenalty + doubt);
    }
  }
  if (!found.length) return undefined;
  found.sort((a, b) => a.score - b.score);
  const best = found[0] as ArabicAnalysis & { score: number };
  // Other analyses at the same level of confidence are alternatives, not noise.
  const hits = best.hits.slice();
  for (const other of found.slice(1)) {
    if (other.score !== best.score) break;
    for (const hit of other.hits) if (!hits.some((h) => h.entry === hit.entry)) hits.push(hit);
  }
  return { hits, prefixRom: best.prefixRom, suffixed: best.suffixed };
}

/* ───────────────────────────── romanising vowelled text ───────────────────────────── */

const FATHA = '\u064E';
const DAMMA = '\u064F';
const KASRA = '\u0650';
const SHADDA = '\u0651';
const SUKUN = '\u0652';
const FATHATAN = '\u064B';
const DAMMATAN = '\u064C';
const KASRATAN = '\u064D';
const DAGGER_ALIF = '\u0670';
const MARKS = /[\u064B-\u0652\u0670]/;
const ANY_MARK = /[\u064B-\u065F\u0670]/;

const ALIF = 'ا';
const ALIF_WASLA = 'ٱ';
const ALIF_MAQSURA = 'ى';
const WAW = 'و';
const YA = 'ي';
const LAM = 'ل';
const TA_MARBUTA = 'ة';

/** Romanisation in the style English Wiktionary uses, which is what the packs carry. */
const CONSONANTS: Record<string, string> = {
  ب: 'b',
  ت: 't',
  ث: 'ṯ',
  ج: 'j',
  ح: 'ḥ',
  خ: 'ḵ',
  د: 'd',
  ذ: 'ḏ',
  ر: 'r',
  ز: 'z',
  س: 's',
  ش: 'š',
  ص: 'ṣ',
  ض: 'ḍ',
  ط: 'ṭ',
  ظ: 'ẓ',
  ع: 'ʕ',
  غ: 'ḡ',
  ف: 'f',
  ق: 'q',
  ك: 'k',
  ل: 'l',
  م: 'm',
  ن: 'n',
  ه: 'h',
  و: 'w',
  ي: 'y',
  ء: 'ʔ',
  أ: 'ʔ',
  إ: 'ʔ',
  ؤ: 'ʔ',
  ئ: 'ʔ',
  پ: 'p',
  چ: 'č',
  ڤ: 'v',
  گ: 'g',
};

const SUN_LETTERS = new Set(Array.from('تثدذرزسشصضطظلن'));

interface Unit {
  letter: string;
  marks: string;
}

function units(word: string): Unit[] {
  const out: Unit[] = [];
  for (const ch of word.normalize('NFC').replace(/\u0640/g, '')) {
    if (ANY_MARK.test(ch)) {
      const last = out[out.length - 1];
      if (last) last.marks += ch;
    } else out.push({ letter: ch, marks: '' });
  }
  return out;
}

const bare = (unit: Unit | undefined): boolean =>
  !!unit && (unit.marks === '' || unit.marks === SUKUN);

/**
 * Romanise one fully vowelled Arabic word. Returns `undefined` when the vowelling is not
 * complete enough to read the word off the page.
 */
export function transliterateArabicWord(word: string): string | undefined {
  const us = units(word);
  if (!us.length || !us.some((u) => MARKS.test(u.marks))) return undefined;
  if (us.map((u) => u.letter).join('') === 'الله') return 'allāh'; // written with a dagger alif no rule predicts
  let out = '';
  let i = 0;

  const article = (at: number): boolean => {
    const a = us[at];
    const l = us[at + 1];
    const seat =
      !!a &&
      (a.letter === ALIF || a.letter === ALIF_WASLA) &&
      (a.marks === '' || a.marks === FATHA);
    return seat && l?.letter === LAM && bare(l) && at + 2 < us.length;
  };

  while (i < us.length) {
    const unit = us[i] as Unit;
    const next = us[i + 1];
    const last = i === us.length - 1;
    const { letter, marks } = unit;

    // The article: al-, with the l assimilated to a following sun letter (aš-šams) whether or
    // not the shadda that marks it was written.
    if (article(i)) {
      const sun = us[i + 2] as Unit;
      const assimilated = SUN_LETTERS.has(sun.letter);
      const l = assimilated ? (CONSONANTS[sun.letter] as string) : 'l';
      // ٱ (alif waṣla) says outright that the a is elided: hali l-waladu.
      out += `${out ? '-' : (us[i] as Unit).letter === ALIF_WASLA ? '' : 'a'}${l}-`;
      if (assimilated) sun.marks = sun.marks.replace(SHADDA, '');
      i += 2;
      continue;
    }

    if (letter === ALIF || letter === ALIF_WASLA) {
      // A seat for an initial vowel (اِسْم), otherwise a long ā that the previous letter did not claim.
      if (marks.includes(FATHATAN)) out += 'an';
      else if (marks.includes(FATHA)) out += 'a';
      else if (marks.includes(KASRA)) out += 'i';
      else if (marks.includes(DAMMA)) out += 'u';
      else if (i === 0) return undefined;
      else if (last && us[i - 1]?.letter === WAW) {
        // the silent alif written after a plural verb's wāw (ذَهَبُوا, تَوَالَوْا)
      } else out += 'ā';
      i++;
      continue;
    }
    if (letter === 'آ') {
      out += 'ʔā';
      i++;
      continue;
    }
    if (letter === ALIF_MAQSURA) {
      out += marks.includes(FATHATAN) ? 'an' : 'ā';
      i++;
      continue;
    }
    if (letter === TA_MARBUTA) {
      if (last && marks === '' && out.endsWith('ā')) out += 'h'; // fatāh, ṣalāh
      if (marks.includes(DAMMATAN)) out += 'tun';
      else if (marks.includes(KASRATAN)) out += 'tin';
      else if (marks.includes(FATHATAN)) out += 'tan';
      else if (marks.includes(DAMMA)) out += 'tu';
      else if (marks.includes(KASRA)) out += 'ti';
      else if (marks.includes(FATHA)) out += 'ta';
      else if (!last) out += 't';
      // word-final and unmarked: silent (madrasa)
      i++;
      continue;
    }

    const consonant = CONSONANTS[letter];
    if (consonant === undefined) return undefined; // not an Arabic word we can read
    out += marks.includes(SHADDA) ? consonant + consonant : consonant;
    i++;

    if (marks.includes(FATHATAN)) {
      out += 'an';
      if (next && (next.letter === ALIF || next.letter === ALIF_MAQSURA) && next.marks === '') i++; // silent seat
    } else if (marks.includes(DAMMATAN)) out += 'un';
    else if (marks.includes(KASRATAN)) out += 'in';
    else if (marks.includes(DAGGER_ALIF)) out += 'ā';
    else if (marks.includes(FATHA)) {
      // wa-l-bayt: the alif after a proclitic belongs to the article, it does not lengthen the a.
      if (
        next &&
        (next.letter === ALIF || next.letter === ALIF_MAQSURA) &&
        next.marks === '' &&
        !article(i)
      ) {
        out += 'ā';
        i++;
      } else out += 'a';
    } else if (marks.includes(KASRA)) {
      // ī, unless the yāʾ carries the next syllable (qiyān, not qīān)
      const after = us[i + 1];
      if (
        next?.letter === YA &&
        bare(next) &&
        !(next.marks === '' && after?.letter === ALIF && after.marks === '')
      ) {
        out += 'ī';
        i++;
      } else out += 'i';
    } else if (marks.includes(DAMMA)) {
      if (next?.letter === WAW && bare(next)) {
        out += 'ū';
        i++;
        const after = us[i];
        if (after && after.letter === ALIF && after.marks === '' && i === us.length - 1) i++; // the silent alif of ـُوا
      } else out += 'u';
    } else if (marks.includes(SUKUN) || last) {
      // closed syllable, or the unwritten ending of a word in pause
    } else if (next && next.letter === ALIF && next.marks === '') {
      out += 'ā'; // fatḥa before alif is often left unwritten
      i++;
    } else if (next && next.letter === TA_MARBUTA && i === us.length - 1) {
      out += 'a'; // the fatḥa before a final tāʾ marbūṭa is always there
    } else if (next && next.letter === ALIF && next.marks === FATHATAN) {
      out += 'an'; // tanwīn written on the alif instead of the letter before it
      i++;
    } else return undefined; // a consonant with no vowel information
  }
  return out;
}

const ARABIC_RUN = /[\u0621-\u065F\u0670-\u06D3]+/g;

/** Romanise vowelled Arabic text; `undefined` if any word in it cannot be read off the page. */
export function transliterateArabic(text: string): string | undefined {
  let failed = false;
  const out = text.normalize('NFC').replace(ARABIC_RUN, (word) => {
    const rom = transliterateArabicWord(word);
    if (rom === undefined) failed = true;
    return rom ?? word;
  });
  return failed ? undefined : out;
}

/** Does the word carry any short-vowel marks at all? */
export function hasHarakat(word: string): boolean {
  return MARKS.test(word);
}
