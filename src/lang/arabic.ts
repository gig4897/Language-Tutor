/**
 * Arabic helpers: stripping the particles that are written attached to a word, and romanising
 * text that carries its vowel marks, in the scheme of the authored content and the packs
 * (content/ar/README.md): th dh kh sh gh, ʿ and ʾ, no hamza at the start of a word, particles
 * and the article set off by hyphens (wa-l-bayt), and — given the position in the sentence —
 * pausal forms and the article's elided a (fī l-bayt).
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
  /** How many one-letter particles it is made of (wa-, bi-, …), not counting the article. */
  particles: number;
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
      const particles = (c ? 1 : 0) + (p ? 1 : 0);
      if (c || p)
        out.push({ text: c + p, rom: cRom + pRom, article: false, future: false, particles });
      // li + al is written لل; otherwise the article keeps its alif.
      out.push({
        text: c + (p === 'ل' ? 'لل' : `${p}ال`),
        rom: `${cRom}${pRom}l-`.replace(/^l-$/, 'al-'),
        article: true,
        future: false,
        particles,
      });
    }
    out.push({
      text: `${c}س`,
      rom: `${cRom}sa-`,
      article: false,
      future: true,
      particles: (c ? 1 : 0) + 1,
    });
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
/** An attached pronoun on a known word (baytī) is likelier than a one-letter preposition before a rarer one. */
const PRONOUN_DOUBT = 1.5;
const IMPERFECT_START = new Set(['ي', 'ت', 'ن', 'ا']);

export interface ArabicAnalysis {
  hits: LexHit[];
  /** Romanisation of the stripped proclitics ("wa-l-"), '' if none. */
  prefixRom: string;
  /** True if anything was removed from the end (the stem's romanisation no longer fits). */
  suffixed: boolean;
  /** One-letter particles in front (wa-, bi-, li- …), and whether the article follows them. */
  particles: number;
  article: boolean;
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
    if (hits.length) {
      found.push({
        hits,
        prefixRom: prefix?.rom ?? '',
        suffixed,
        score,
        particles: prefix?.particles ?? 0,
        article: prefix?.article ?? false,
      });
    }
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
  return {
    hits,
    prefixRom: best.prefixRom,
    suffixed: best.suffixed,
    particles: best.particles,
    article: best.article,
  };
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
const HAMZA = 'ʾ';

/** The scheme of the authored content (content/ar/README.md): th dh kh sh gh, ʿ for ʿayn, ʾ for hamza. */
const CONSONANTS: Record<string, string> = {
  ب: 'b',
  ت: 't',
  ث: 'th',
  ج: 'j',
  ح: 'ḥ',
  خ: 'kh',
  د: 'd',
  ذ: 'dh',
  ر: 'r',
  ز: 'z',
  س: 's',
  ش: 'sh',
  ص: 'ṣ',
  ض: 'ḍ',
  ط: 'ṭ',
  ظ: 'ẓ',
  ع: 'ʿ',
  غ: 'gh',
  ف: 'f',
  ق: 'q',
  ك: 'k',
  ل: 'l',
  م: 'm',
  ن: 'n',
  ه: 'h',
  و: 'w',
  ي: 'y',
  ء: HAMZA,
  أ: HAMZA,
  إ: HAMZA,
  ؤ: HAMZA,
  ئ: HAMZA,
  پ: 'p',
  چ: 'ch',
  ڤ: 'v',
  گ: 'g',
};
const SUN_LETTERS = new Set(Array.from('تثدذرزسشصضطظلن'));
const PARTICLE_VOWEL: Record<string, string> = { و: 'a', ف: 'a', ب: 'i', ل: 'i', ك: 'a', س: 'a' };

export interface ArabicRomOptions {
  /**
   * Pausal form, as a noun or adjective is read before punctuation or when cited alone: no
   * final short vowel or -un / -in, ة as -a (-āh after ā), -iyy as -ī. Verbs, pronouns and
   * particles keep their endings, so this is for the caller to decide.
   */
  pausal?: boolean;
  /** One-letter particles the word starts with (wa-, fa-, bi-, li-, ka-, sa-): each gets a hyphen. */
  particles?: number;
  /** The article follows those particles (needed to see it in لِلْبَيْتِ, where its alif is not written). */
  article?: boolean;
}

interface Unit {
  letter: string;
  marks: string;
}

const SHORT_VOWEL = /[\u064E\u064F\u0650]/;

/** Does the word end in an attached pronoun whose own vowel is written (‑ka, ‑ki, ‑hu, ‑hi, ‑hunna, ‑kunna)? */
function endsInPronoun(us: Unit[]): boolean {
  const last = us[us.length - 1];
  const before = us[us.length - 2];
  if (!last || !before || us.length < 4) return false;
  // A word with the article cannot also have a possessive pronoun (al-mulūki is not al-mulū-ki).
  const first = us[0] as Unit;
  if (
    (first.letter === ALIF || first.letter === ALIF_WASLA) &&
    us[1]?.letter === LAM &&
    us.length > 3
  )
    return false;
  if (last.letter === 'ن' && last.marks.includes(SHADDA))
    return before.letter === 'ه' || before.letter === 'ك';
  if (last.marks.includes(SHADDA) || !SHORT_VOWEL.test(last.marks)) return false;
  // The noun's case vowel (or a verb's ending) sits on the letter before the pronoun.
  const hosted =
    SHORT_VOWEL.test(before.marks) ||
    before.marks.includes(SUKUN) ||
    before.letter === ALIF ||
    before.letter === YA ||
    before.letter === WAW;
  if (last.letter === 'ك') return hosted && !last.marks.includes(DAMMA);
  if (last.letter === 'ه') return hosted && !last.marks.includes(FATHA);
  return false;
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
 * Romanise one vowelled Arabic word in the scheme of the authored content. Returns `undefined`
 * when the vowelling is not complete enough to read the word off the page.
 */
export function transliterateArabicWord(
  word: string,
  opts: ArabicRomOptions = {},
): string | undefined {
  let options = opts;
  const us = units(word);
  if (!us.length || !us.some((u) => MARKS.test(u.marks))) return undefined;
  const letters = us.map((u) => u.letter).join('');
  if (letters === 'الله') return 'allāh'; // written with a dagger alif no rule predicts
  if (letters === 'لله')
    return options.pausal
      ? 'lillāh'
      : `lillāh${us.some((u) => u.marks.includes(KASRA) && u.letter === 'ه') ? 'i' : ''}`;
  if (letters === 'أنا') return 'ana'; // the alif of أَنَا is written but not said
  // A pronoun ending is not a case ending: ḥāluka and baytuhu keep their last vowel at a pause.
  const pausal = options.pausal === true && !endsInPronoun(us);
  let particles = options.particles ?? 0;
  let out = '';
  let i = 0;
  /** A single-letter t d k s g was just written: an h after it needs a hyphen (t-h is not th). */
  let splitsBeforeH = false;

  const emit = (consonant: string, doubled: boolean) => {
    if (consonant === HAMZA && (out === '' || out.endsWith('-'))) return; // not written at the start of a word
    if (consonant === 'h' && splitsBeforeH) out += '-';
    out += doubled ? consonant + consonant : consonant;
    splitsBeforeH = !doubled && consonant.length === 1 && 'tdksg'.includes(consonant);
  };
  const vowel = (text: string) => {
    out += text;
    splitsBeforeH = false;
  };

  const articleAt = (at: number): boolean => {
    const a = us[at];
    const l = us[at + 1];
    const seat =
      !!a &&
      (a.letter === ALIF || a.letter === ALIF_WASLA) &&
      (a.marks === '' || a.marks === FATHA);
    return seat && l?.letter === LAM && bare(l) && at + 2 < us.length;
  };
  /**
   * li + the article is written لل: the second lām is the article — or, with a shadda, the
   * article and the l of the word itself (لِلُّغَةِ li-l-lughati).
   */
  let particleLam = -1;
  const bareArticleAt = (at: number): boolean =>
    particles === 0 &&
    at > 0 &&
    us[at]?.letter === LAM &&
    at + 1 < us.length &&
    ((options.article === true && us[at - 1]?.letter === LAM && bare(us[at])) ||
      (particleLam === at - 1 && (us[at] as Unit).marks.includes(SHADDA)));
  const article = (next: Unit) => {
    // al-, with the l assimilated to a following sun letter (ash-shams) whether or not the
    // shadda that marks it was written; its a is not said after another word or particle.
    const assimilated = SUN_LETTERS.has(next.letter);
    const l = assimilated ? (CONSONANTS[next.letter] as string) : 'l';
    out += `${out ? (out.endsWith('-') ? '' : '-') : (us[i] as Unit).letter === ALIF_WASLA ? '' : 'a'}${l}-`;
    if (assimilated) next.marks = next.marks.replace(SHADDA, '');
    splitsBeforeH = false;
  };

  while (i < us.length) {
    const unit = us[i] as Unit;
    const next = us[i + 1];
    const last = i === us.length - 1;
    const { letter, marks } = unit;

    if (articleAt(i)) {
      article(us[i + 2] as Unit);
      i += 2;
      continue;
    }
    if (bareArticleAt(i)) {
      if (unit.marks.includes(SHADDA)) {
        // لِلُّغَةِ: li + l + lugha, written with two lāms
        out += `${out.endsWith('-') ? '' : '-'}l-`;
        unit.marks = unit.marks.replace(SHADDA, '');
        options = { ...options, article: false };
        particleLam = -1;
        continue;
      }
      article(us[i + 1] as Unit);
      i += 1;
      continue;
    }

    if (letter === ALIF || letter === ALIF_WASLA) {
      // A seat for an initial vowel (اِسْم), otherwise a long ā that the previous letter did not claim.
      if (marks.includes(FATHATAN)) vowel('an');
      else if (marks.includes(FATHA)) vowel('a');
      else if (marks.includes(KASRA)) vowel('i');
      else if (marks.includes(DAMMA)) vowel('u');
      else if (i === 0) {
        // hamzat al-waṣl (اسْم, ابْن, اِسْتَ‑): a helping i at the start of an utterance
        if (next && next.letter === LAM && next.marks.includes(SHADDA))
          vowel('a'); // الَّذِي alladhī
        else if (next && (next.marks.includes(SUKUN) || next.marks.includes(SHADDA)))
          vowel('i'); // اسْم ism, اتَّصَلَ ittaṣala
        else return undefined;
      } else if (last && us[i - 1]?.letter === WAW) {
        // the silent alif written after a plural verb's wāw (ذَهَبُوا, تَوَالَوْا)
      } else vowel('ā');
      i++;
      continue;
    }
    if (letter === 'آ') {
      emit(HAMZA, false);
      vowel('ā');
      i++;
      continue;
    }
    if (letter === ALIF_MAQSURA) {
      vowel(marks.includes(FATHATAN) ? 'an' : 'ā');
      i++;
      continue;
    }
    if (letter === TA_MARBUTA) {
      if (last && (pausal || marks === '')) {
        if (out.endsWith('ā')) vowel('h'); // ṣalāh, fatāh
        // otherwise silent: madrasa
      } else if (marks.includes(DAMMATAN)) vowel('tun');
      else if (marks.includes(KASRATAN)) vowel('tin');
      else if (marks.includes(FATHATAN)) vowel('tan');
      else if (marks.includes(DAMMA)) vowel('tu');
      else if (marks.includes(KASRA)) vowel('ti');
      else if (marks.includes(FATHA)) vowel('ta');
      else vowel('t');
      i++;
      continue;
    }

    const consonant = CONSONANTS[letter];
    if (consonant === undefined) return undefined; // not an Arabic word we can read
    const doubled = marks.includes(SHADDA);
    if (last && pausal && letter === YA && out.endsWith('i')) {
      out = `${out.slice(0, -1)}ī`; // the nisba ending (ʿarabī, not ʿarabiyy), and al-māḍī for al-māḍiya
      break;
    }
    emit(consonant, doubled);
    i++;

    if (last && pausal && !marks.includes(FATHATAN)) {
      // The case ending is not said at a pause — except the -in of thānin, qāḍin (fāʿin from a weak root).
      if (marks.includes(KASRATAN) && us.length === 3 && us[1]?.letter === ALIF) vowel('in');
      break;
    }

    if (marks.includes(FATHATAN)) {
      vowel('an');
      if (next && (next.letter === ALIF || next.letter === ALIF_MAQSURA) && next.marks === '') i++; // silent seat
    } else if (marks.includes(DAMMATAN)) vowel('un');
    else if (marks.includes(KASRATAN)) vowel('in');
    else if (marks.includes(DAGGER_ALIF)) vowel('ā');
    else if (marks.includes(FATHA)) {
      // wa-l-bayt: the alif after a particle belongs to the article, it does not lengthen the a.
      if (
        next &&
        (next.letter === ALIF || next.letter === ALIF_MAQSURA) &&
        next.marks === '' &&
        !articleAt(i)
      ) {
        vowel('ā');
        i++;
      } else vowel('a');
    } else if (marks.includes(KASRA)) {
      // ī, unless the yāʾ carries the next syllable (qiyān, not qīān)
      const after = us[i + 1];
      if (
        next?.letter === YA &&
        bare(next) &&
        !(next.marks === '' && after?.letter === ALIF && after.marks === '')
      ) {
        vowel('ī');
        i++;
      } else vowel('i');
    } else if (marks.includes(DAMMA)) {
      if (next?.letter === WAW && bare(next)) {
        vowel('ū');
        i++;
        const after = us[i];
        if (after && after.letter === ALIF && after.marks === '' && i === us.length - 1) i++; // the silent alif of ـُوا
      } else vowel('u');
    } else if (particles > 0 && marks === '' && PARTICLE_VOWEL[letter] !== undefined) {
      vowel(PARTICLE_VOWEL[letter] as string); // a particle's vowel is known even when it is not written
    } else if (marks.includes(SUKUN) || last) {
      // closed syllable, or the unwritten ending of a word in pause
    } else if (next && next.letter === ALIF && next.marks === '') {
      vowel('ā'); // fatḥa before alif is often left unwritten
      i++;
    } else if (next && next.letter === TA_MARBUTA && i === us.length - 1) {
      vowel('a'); // the fatḥa before a final tāʾ marbūṭa is always there
    } else if (next && next.letter === ALIF && next.marks === FATHATAN) {
      vowel('an'); // tanwīn written on the alif instead of the letter before it
      i++;
    } else return undefined; // a consonant with no vowel information

    // wa-, fa-, bi-, li-, ka-, sa-: one-letter particles are set off with a hyphen.
    if (particles > 0 && !out.endsWith('-')) {
      out += '-';
      particles--;
      splitsBeforeH = false;
      if (letter === LAM) particleLam = i - 1;
    }
  }
  return out;
}

const ARABIC_RUN = /[\u0621-\u065F\u0670-\u06D3]+/g;

/** Romanise vowelled Arabic text word by word; `undefined` if any word cannot be read off the page. */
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

/** The article in a romanised word (al-, ash-, …), whose a is dropped after a vowel: fī l-bayt. */
export const ROMAN_ARTICLE = /^a(?=ll|(?:l|th|dh|sh|[tdrzsṣḍṭẓn])-)/;

const IMPERFECT = new Set(['ي', 'ت', 'ن', 'أ']);

/**
 * How many one-letter particles a vowelled word that the lexicon does not know seems to start
 * with. Deliberately cautious: sa- before an imperfect verb; wa- inside running text (it is the
 * commonest word of the language, and the words that really begin with w are mostly known);
 * bi-, li-, ka-, fa- only before the article.
 */
export function guessParticles(word: string, citedAlone: boolean): number {
  const us = units(word);
  let count = 0;
  while (count < 2 && us.length - count >= 4) {
    const u = us[count] as Unit;
    const next = us[count + 1] as Unit;
    const after = us[count + 2] as Unit;
    const article =
      (next.letter === ALIF || next.letter === ALIF_WASLA) && after.letter === LAM && bare(after);
    const syllable = SHORT_VOWEL.test(next.marks) || next.marks.includes(SHADDA);
    if (u.letter === 'و' && u.marks === FATHA && (article || (syllable && !citedAlone))) count++;
    else if ((u.letter === 'ف' || u.letter === 'ك') && u.marks === FATHA && article) count++;
    else if ((u.letter === 'ب' || u.letter === 'ل') && u.marks === KASRA && article) count++;
    else if (
      u.letter === 'س' &&
      u.marks === FATHA &&
      IMPERFECT.has(next.letter) &&
      SHORT_VOWEL.test(next.marks)
    ) {
      count++;
      break;
    } else break;
  }
  return count;
}

/** Do the written vowels allow the first `count` letters to be particles (wa, fa, ka, sa; bi, li)? */
export function particlesFit(word: string, count: number): boolean {
  const us = units(word);
  for (let k = 0; k < count; k++) {
    const u = us[k];
    const next = us[k + 1];
    if (!u || !next) return false;
    const want = u.letter === 'ب' || u.letter === 'ل' ? KASRA : FATHA;
    if (u.marks !== '' && u.marks !== want) return false;
    // sā‑, kā‑, bī‑ are syllables of the word itself, not particles.
    if (
      next.marks === '' &&
      (next.letter === ALIF_MAQSURA || next.letter === YA || next.letter === WAW)
    )
      return false;
    if (next.marks === '' && next.letter === ALIF && us[k + 2]?.letter !== LAM) return false;
  }
  return true;
}

/** Does the word begin with a linking alif (hamzat al-waṣl), whose i is not said after a vowel? */
export function startsWithWasl(word: string): boolean {
  const us = units(word);
  const first = us[0];
  const second = us[1];
  if (!first || !second || first.letter !== ALIF || first.marks !== '') return false;
  return second.letter === LAM
    ? false
    : second.marks.includes(SUKUN) || second.marks.includes(SHADDA);
}
