/**
 * The synchronous tokeniser. Given a language's lexicon index it turns text into drafts
 * (surface, word or not, candidate lexicon entries best first, romanisation) without touching
 * the network; the async wrapper in tools.ts adds the bounded dictionary fallback.
 *
 * Surfaces are never altered: joining the drafts' surfaces gives back the input text.
 */
import type { LexHit, LexIndex } from '@/content/lex-index';
import type { LexEntry } from '@/contracts/content';
import { dictKey } from '@/contracts/dict-key';
import { LANGUAGES, type LangCode } from '@/contracts/languages';
import {
  analyseArabic,
  guessParticles,
  hasHarakat,
  particlesFit,
  ROMAN_ARTICLE,
  startsWithWasl,
  transliterateArabicWord,
} from './arabic';
import { hasLetter, hasTargetScript, isHanOnly, isLatinLang, pinyinKey } from './fold';
import { transliterateWord } from './indic';
import {
  analyseBengali,
  analyseHindi,
  contractionHits,
  elisionHits,
  isElision,
  portugueseBeforeLo,
  rerankByContext,
  spanishEnclitic,
} from './morph';
import { joinSyllables, pinyinByChar } from './pinyin';
import { segmentHan } from './zh';

type PinyinPro = typeof import('pinyin-pro');

export interface Draft {
  surface: string;
  isWord: boolean;
  /** `dictKey` of the surface ('' for non-words). */
  key: string;
  hits: LexHit[];
  rom?: string;
  /** A word in the language's own script that the lexicon could not place. */
  unknown?: boolean;
  /** zh: kept whole because the wider dictionary knows it as a word. */
  dictionaryWord?: boolean;
  /**
   * How sure `rom` is: 'pack' when it is a headword's own romanisation, 'rule' when it was
   * worked out from the letters (Hindi and vowelled Arabic: reliable; Bengali: approximate).
   */
  romSource?: 'pack' | 'rule';
  /** es/fr/pt: the word before (its `dictKey`), which helps choose between noun and verb. */
  context?: string;
  /** ar: the word as its written vowels read, before position in the sentence changed it. */
  reading?: string;
  /** ar: the particles in front of the headword whose romanisation `rom` is built on. */
  prefixRom?: string;
  /** ar: what is needed to read a vowelled word again in pausal form. */
  arabic?: { particles: number; article: boolean; wasl: boolean };
}

export interface TokenizeEnv {
  /** pinyin-pro, when loaded (zh romanisation and reading-based disambiguation). */
  pinyin?: PinyinPro;
  /** zh: ICU segments the wider dictionary has confirmed as words. */
  dictWords?: ReadonlySet<string>;
}

interface Piece {
  text: string;
  word: boolean;
}

/* ───────────────────────────── segmentation ───────────────────────────── */

const segmenters = new Map<LangCode, Intl.Segmenter | null>();

function segmenterFor(lang: LangCode): Intl.Segmenter | null {
  let segmenter = segmenters.get(lang);
  if (segmenter === undefined) {
    try {
      segmenter =
        typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
          ? new Intl.Segmenter(LANGUAGES[lang].bcp47, { granularity: 'word' })
          : null;
    } catch {
      segmenter = null;
    }
    segmenters.set(lang, segmenter);
  }
  return segmenter;
}

// Without Intl.Segmenter: runs of letters (with inner apostrophes), whitespace runs, single symbols.
const FALLBACK_PIECE = /[\p{L}\p{M}\p{N}]+(?:['\u2019][\p{L}\p{M}]+)*|\s+|[^\p{L}\p{M}\p{N}\s]/gu;

function split(lang: LangCode, text: string): Piece[] {
  const out: Piece[] = [];
  const segmenter = segmenterFor(lang);
  if (segmenter) {
    for (const part of segmenter.segment(text)) {
      if (part.segment.includes('_')) {
        // A cloze gap (____) is not part of the word next to it, though Unicode joins them.
        for (const piece of part.segment.match(/_+|[^_]+/g) ?? []) {
          out.push({ text: piece, word: !piece.startsWith('_') && hasLetter(piece) });
        }
      } else out.push({ text: part.segment, word: !!part.isWordLike && hasLetter(part.segment) });
    }
  } else {
    for (const match of text.matchAll(FALLBACK_PIECE))
      out.push({ text: match[0], word: hasLetter(match[0]) });
  }
  return out;
}

const HYPHEN = /^[-\u2010\u2011]$/;
const ELIDED_HEAD = /^(\p{L}+['\u2019\u02BC])(.+)$/u;

/** l'homme → l' + homme, qu'aujourd'hui → qu' + aujourd'hui; words the lexicon knows whole stay whole. */
function splitElision(index: LexIndex, surface: string): string[] {
  if (index.has(dictKey(index.lang, surface))) return [surface];
  const match = ELIDED_HEAD.exec(surface);
  if (!match) return [surface];
  const head = match[1] as string;
  const headKey = dictKey(index.lang, head);
  if (!isElision(index.lang, headKey) && !index.has(headKey)) return [surface];
  return [head, ...splitElision(index, match[2] as string)];
}

/** peut-être, guarda-chuva, c'est-à-dire: rejoin hyphenated words the lexicon lists as one. */
function mergeHyphenated(index: LexIndex, pieces: Piece[]): Piece[] {
  const out: Piece[] = [];
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i] as Piece;
    if (piece.word) {
      let parts = 0;
      while (
        parts < 3 &&
        HYPHEN.test(pieces[i + 2 * parts + 1]?.text ?? '') &&
        pieces[i + 2 * parts + 2]?.word
      )
        parts++;
      let merged = false;
      for (; parts > 0; parts--) {
        const joined = pieces
          .slice(i, i + 2 * parts + 1)
          .map((p) => p.text)
          .join('');
        if (index.has(dictKey(index.lang, joined))) {
          out.push({ text: joined, word: true });
          i += 2 * parts;
          merged = true;
          break;
        }
      }
      if (merged) continue;
    }
    out.push(piece);
  }
  return out;
}

/* ───────────────────────────── resolving words ───────────────────────────── */

const NO_HITS: LexHit[] = [];
const MAX_CANDIDATES = 6;

function merge(first: LexHit[], second: LexHit[]): LexHit[] {
  if (!second.length) return first;
  const out = first.slice();
  for (const hit of second) if (!out.some((h) => h.entry === hit.entry)) out.push(hit);
  return out;
}

const SUN_LETTERS = /^(?:th|dh|sh|t|d|r|z|s|ṣ|ḍ|ṭ|ẓ|l|n)/;

/** al- + shams → ash-shams. */
function joinArabicPrefix(prefix: string, stem: string): string {
  if (!prefix) return stem;
  const sun = prefix.endsWith('l-') ? SUN_LETTERS.exec(stem)?.[0] : undefined;
  return sun ? `${prefix.slice(0, -2)}${sun}-${stem}` : prefix + stem;
}

function resolveWord(
  index: LexIndex,
  surface: string,
  key: string,
  followedByLo: boolean,
  alone = true,
): Draft {
  const lang = index.lang;
  const draft: Draft = { surface, isWord: true, key, hits: NO_HITS };
  if (!key) return draft;
  let hits = index.hits(key);

  if (isLatinLang(lang)) {
    const parts = contractionHits(key, index);
    if (hits.length) hits = merge(hits, parts);
    else if (parts.length) hits = parts;
    if (!hits.length) hits = elisionHits(key, index);
    if (!hits.length && lang === 'es') hits = spanishEnclitic(key, index);
    if (!hits.length && lang === 'pt' && followedByLo) hits = portugueseBeforeLo(key, index);
    if (!hits.length) hits = index.looseHits(surface);
  } else if (lang === 'ar') {
    let prefixRom = '';
    let suffixed = false;
    let particles = 0;
    let article = false;
    if (!hits.length) hits = index.looseHits(surface);
    const vowelled = hasHarakat(surface);
    if (!hits.some((hit) => hit.exact)) {
      // Not a headword as written. Particles + a headword (السوق = al + sūq) is then the likelier
      // reading, even if the string is also listed as a form of some other word.
      let analysis = analyseArabic(key, index);
      // Written vowels can rule a split out: سَاعَدَ is not sa + ʿadda, كَانَتْ is not ka + anti.
      if (
        analysis &&
        vowelled &&
        analysis.particles > 0 &&
        !particlesFit(surface, analysis.particles)
      )
        analysis = undefined;
      const headwords = analysis?.hits.filter((hit) => hit.exact) ?? [];
      if (analysis && (!hits.length || headwords.length)) {
        hits = hits.length ? merge(headwords, hits) : analysis.hits;
        prefixRom = analysis.prefixRom;
        suffixed = analysis.suffixed;
        particles = analysis.particles;
        article = analysis.article;
      }
    }
    // Vowelled text can be read off the page; otherwise only a headword's own reading is safe.
    if (vowelled && !hits.length) particles = guessParticles(surface, alone);
    let rom = vowelled ? transliterateArabicWord(surface, { particles, article }) : undefined;
    if (rom) {
      draft.arabic = { particles, article, wasl: startsWithWasl(surface) };
      draft.romSource = 'rule';
      draft.reading = rom;
      if (hits.length > 1) {
        hits = byWrittenVowels(hits, rom);
        // A headword that is this very word, particle and all, has the vetted spelling: li-anna.
        const same = hits[0];
        if (
          same?.exact &&
          same.entry.rom &&
          same.entry.rom.replace(/[-ʾ]/g, '') === rom.replace(/[-ʾ]/g, '')
        )
          rom = same.entry.rom;
      }
      // The word exactly as the lexicon cites it has the lexicon's own romanisation (which
      // knows what the rules cannot: kamera, not kāmīrā) and is not read again at a pause.
      const cited = surface.normalize('NFC');
      const own = hits.find(
        (hit) => hit.exact && hit.entry.rom && hit.entry.lemma.normalize('NFC') === cited,
      );
      if (own) {
        hits = [own, ...hits.filter((hit) => hit !== own)];
        rom = own.entry.rom as string;
        draft.romSource = 'pack';
        delete draft.arabic;
      }
    } else if (!suffixed) {
      const lemma = hits.find((hit) => hit.exact && hit.entry.rom);
      if (lemma) {
        rom = joinArabicPrefix(prefixRom, lemma.entry.rom as string);
        draft.romSource = 'pack';
        draft.prefixRom = prefixRom;
      }
    }
    if (rom) draft.rom = rom;
  } else if (lang === 'hi' || lang === 'bn') {
    if (!hits.length) hits = index.looseHits(surface);
    if (!hits.length) hits = lang === 'hi' ? analyseHindi(key, index) : analyseBengali(key, index);
    // A headword carries its own vetted romanisation; anything else is worked out from the
    // letters — reliably for Hindi, approximately for Bengali (which needs to know a verb form).
    const lemma = hits.find((hit) => hit.exact && hit.entry.rom);
    if (lemma) {
      draft.rom = lemma.entry.rom as string;
      draft.romSource = 'pack';
    } else if (hasTargetScript(lang, surface)) {
      const first = hits[0];
      const rom = transliterateWord(lang, surface, { verb: !!first && first.entry.pos === 'verb' });
      if (rom) {
        draft.rom = rom;
        draft.romSource = 'rule';
      }
    }
  }

  draft.hits = hits.length > MAX_CANDIDATES ? hits.slice(0, MAX_CANDIDATES) : hits;
  if (!hits.length && hasTargetScript(lang, surface)) draft.unknown = true;
  return draft;
}

/**
 * ar: written vowels say which homograph a word is: ad-darsa is dars (a lesson), not darasa
 * (he studied) — and a headword with these letters but other vowels is ruled out (kutub is not
 * kataba). Among readings that fit, the one that accounts for more of the word (ḥalla before ḥall).
 */
function byWrittenVowels(hits: LexHit[], rom: string): LexHit[] {
  const plain = (text: string) =>
    text.replace(/-/g, '').toLowerCase().replace(/ā/g, 'a').replace(/ī/g, 'i').replace(/ū/g, 'u');
  const read = plain(rom);
  const fits = (hit: LexHit) =>
    hit.entry.rom && read.includes(plain(hit.entry.rom)) ? 0 : hit.exact && hit.entry.rom ? 2 : 1;
  const length = (hit: LexHit) => (fits(hit) === 0 ? plain(hit.entry.rom as string).length : 0);
  return hits.slice().sort((a, b) => fits(a) - fits(b) || length(b) - length(a));
}

/**
 * Put a word's candidates into the order a better source gives (the dictionary lists every
 * reading of a form, most frequent first), keeping what only the sentence can tell: the word
 * before (es/fr/pt), written vowels (ar). `order` may name entries the draft did not have;
 * candidates it does not name keep their places. The romanisation follows a new first headword.
 */
export function reorderCandidates(lang: LangCode, draft: Draft, order: readonly LexHit[]): void {
  const place = new Map<LexEntry, number>();
  order.forEach((hit, at) => {
    if (!place.has(hit.entry)) place.set(hit.entry, at);
  });
  const exact = new Map<LexEntry, boolean>(draft.hits.map((hit) => [hit.entry, hit.exact]));
  const named = [...place.keys()].map((entry) => ({
    entry,
    exact: exact.get(entry) ?? order.find((h) => h.entry === entry)?.exact ?? false,
  }));
  let lastNamed = -1;
  draft.hits.forEach((hit, at) => {
    if (place.has(hit.entry)) lastNamed = at;
  });
  let hits: LexHit[] = [];
  if (lastNamed < 0) hits = [...draft.hits, ...named];
  else {
    let next = 0;
    draft.hits.forEach((hit, at) => {
      hits.push(place.has(hit.entry) ? (named[next++] as LexHit) : hit);
      if (at === lastNamed) while (next < named.length) hits.push(named[next++] as LexHit);
    });
  }
  if (isLatinLang(lang)) hits = rerankByContext(lang, hits, draft.context);
  else if (lang === 'ar' && draft.reading) hits = byWrittenVowels(hits, draft.reading);
  draft.hits = hits.length > MAX_CANDIDATES ? hits.slice(0, MAX_CANDIDATES) : hits;
  if (draft.romSource !== 'pack') return;
  const headword = draft.hits.find((hit) => hit.exact && hit.entry.rom);
  if (!headword) return;
  if (lang === 'ar') {
    if (draft.prefixRom !== undefined)
      draft.rom = joinArabicPrefix(draft.prefixRom, headword.entry.rom as string);
  } else if (lang === 'hi' || lang === 'bn') draft.rom = headword.entry.rom as string;
}

/**
 * Candidate lexicon entries for one surface form, best first: the form itself, then what the
 * language's fallback analysis makes of it (particles, clitics, endings), then a loose match.
 */
export function resolveForm(index: LexIndex, surface: string): LexHit[] {
  return resolveWord(index, surface, dictKey(index.lang, surface), false).hits;
}

const NOMINAL = new Set(['noun', 'adj', 'name', 'num']);
const GAP = /^_+$/;
/** Spellings only a noun or adjective has: the article, tanwīn, ة, the nisba ‑iyy (and أَمْسِ). */
const NOMINAL_SHAPE =
  /^[\u0627\u0671]\u0644|[\u064C\u064D]|\u0629[\u064B-\u0652]*$|\u064A\u0651[\u064B-\u0652]*$|^\u0623\u064E\u0645\u0652\u0633\u0650$/;
/** Dual and sound-plural endings (‑ayni, ‑āni, ‑ūna, ‑īna) — which an imperfect verb can share. */
const PLURAL_SHAPE =
  /(?:\u064E\u064A\u0652?\u0646\u0650|\u064E\u0627\u0646\u0650|\u064F\u0648\u0646\u064E|\u0650\u064A\u0646\u064E)$/;
const IMPERFECT_PREFIX = new Set(['ي', 'ت', 'ن', 'أ']);
const VOWEL_END = /[aiuāīū]$/;

/**
 * Arabic words are read differently by position (content/ar/README.md): a noun or adjective
 * before punctuation, or at the end, is in pausal form (no case ending); and the article loses
 * its a after a word that ends in a vowel (fī l-bayt).
 */
export function settleArabic(drafts: Draft[]): void {
  /** The word before, if nothing but spaces lies between; `'gap'` for a cloze gap. */
  let previous: Draft | 'gap' | undefined;
  for (let i = 0; i < drafts.length; i++) {
    const draft = drafts[i] as Draft;
    if (!draft.isWord) {
      if (GAP.test(draft.surface)) previous = 'gap';
      else if (/\S/.test(draft.surface)) previous = undefined;
      continue;
    }
    const before = previous === 'gap' ? undefined : previous;
    if (draft.arabic && draft.rom) {
      let k = i + 1;
      while (k < drafts.length && !/\S/.test((drafts[k] as Draft).surface)) k++;
      const after = drafts[k];
      // A cloze gap stands for a word, and an ellipsis for more words: neither is a pause.
      const atPause =
        !after ||
        (!after.isWord && !GAP.test(after.surface) && !/^(?:…|\.{3})$/.test(after.surface));
      const best = draft.hits[0];
      const surface = draft.surface.normalize('NFC');
      // An article, a tanwīn, a tāʾ marbūṭa, a nisba or a dual / plural ending marks a noun or
      // adjective whatever the lexicon says; a preposition in front does too. A word the lexicon
      // does not know is taken for one unless it looks like a verb (imperfect prefix, final ‑a).

      const lexical = !!best && NOMINAL.has(best.entry.pos);
      const afterPreposition =
        !!before && before.hits[0]?.entry.pos === 'prep' && (!best || lexical);
      const stem = Array.from(surface.replace(/[\u064B-\u0652\u0670]/g, '')).slice(
        draft.arabic.particles,
      );
      const verbLike = IMPERFECT_PREFIX.has(stem[0] ?? '');
      const marked =
        draft.arabic.article ||
        NOMINAL_SHAPE.test(surface) ||
        (!verbLike && PLURAL_SHAPE.test(surface));
      const unknownNoun = !best && !verbLike && /[\u064F\u0650]$/.test(surface);
      if (atPause && (marked || lexical || afterPreposition || unknownNoun)) {
        const pausal = transliterateArabicWord(draft.surface, { ...draft.arabic, pausal: true });
        if (pausal) draft.rom = pausal;
      }
    }
    // After a vowel (or a gap, which stands for a word) the article loses its a and a linking
    // alif its i: fī l-bayt, mā smuka.
    if (draft.rom && (previous === 'gap' || (before?.rom && VOWEL_END.test(before.rom)))) {
      draft.rom = draft.arabic?.wasl
        ? draft.rom.replace(/^i/, '')
        : draft.rom.replace(ROMAN_ARTICLE, '');
    }
    previous = draft;
  }
}

function tokenizeSpaced(index: LexIndex, text: string): Draft[] {
  const lang = index.lang;
  const latin = isLatinLang(lang);
  let pieces = split(lang, text);
  if (latin) {
    // Whole hyphenated words first (c'est-à-dire), then elisions, then what the split uncovered (l' + après-midi).
    pieces = mergeHyphenated(index, pieces);
    const expanded: Piece[] = [];
    for (const piece of pieces) {
      if (piece.word && /['\u2019\u02BC]/.test(piece.text))
        for (const part of splitElision(index, piece.text))
          expanded.push({ text: part, word: true });
      else expanded.push(piece);
    }
    pieces = expanded.length === pieces.length ? pieces : mergeHyphenated(index, expanded);
  }

  const drafts: Draft[] = [];
  let previousKey: string | undefined;
  const wordCount = pieces.reduce(
    (n, piece) => n + (piece.word || GAP.test(piece.text) ? 1 : 0),
    0,
  );
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i] as Piece;
    if (!piece.word) {
      drafts.push({ surface: piece.text, isWord: false, key: '', hits: NO_HITS });
      if (/\S/.test(piece.text)) previousKey = undefined; // punctuation ends the context
      continue;
    }
    const key = dictKey(lang, piece.text);
    // French a-t-il: the t is a liaison consonant, not a word.
    if (
      lang === 'fr' &&
      key === 't' &&
      HYPHEN.test(pieces[i - 1]?.text ?? '') &&
      HYPHEN.test(pieces[i + 1]?.text ?? '')
    ) {
      drafts.push({ surface: piece.text, isWord: false, key: '', hits: NO_HITS });
      continue;
    }
    const followedByLo =
      lang === 'pt' &&
      HYPHEN.test(pieces[i + 1]?.text ?? '') &&
      /^l[oa]s?$/i.test(pieces[i + 2]?.text ?? '');
    const draft = resolveWord(index, piece.text, key, followedByLo, wordCount < 2);
    if (latin) {
      if (previousKey !== undefined) draft.context = previousKey;
      draft.hits = rerankByContext(lang, draft.hits, previousKey);
    }
    drafts.push(draft);
    previousKey = key;
  }
  if (lang === 'ar') settleArabic(drafts);
  return drafts;
}

/* ───────────────────────────── Chinese ───────────────────────────── */

/** ICU segments of two or more Han characters that the lexicon does not know (dictionary candidates). */
export function unknownHanSegments(index: LexIndex, text: string): string[] {
  const out = new Set<string>();
  for (const piece of split('zh', text)) {
    if (!isHanOnly(piece.text) || Array.from(piece.text).length < 2) continue;
    const key = dictKey('zh', piece.text);
    if (!index.has(key)) out.add(key);
  }
  return [...out];
}

function tokenizeChinese(index: LexIndex, text: string, env: TokenizeEnv): Draft[] {
  const pieces = split('zh', text);
  const readings = env.pinyin ? pinyinByChar(env.pinyin, text) : undefined;
  const drafts: Draft[] = [];
  let offset = 0; // code points consumed so far, to line tokens up with `readings`

  const contextual = (start: number, length: number): string[] | undefined => {
    if (!readings) return undefined;
    const syllables = readings.slice(start, start + length);
    return syllables.every((s) => !!s) ? (syllables as string[]) : undefined;
  };

  const flushRun = (run: Piece[]) => {
    const original = Array.from(run.map((p) => p.text).join(''));
    const normalised = Array.from(original.join('').normalize('NFKC'));
    const chars = normalised.length === original.length ? normalised : original;
    const cuts = new Set<number>();
    let at = 0;
    for (const piece of run) cuts.add((at += Array.from(piece.text).length));
    for (const piece of segmentHan(chars, cuts, index, env.dictWords)) {
      const surface = original.slice(piece.start, piece.end).join('');
      const key = chars.slice(piece.start, piece.end).join('');
      const length = piece.end - piece.start;
      let hits = piece.kind === 'lexicon' ? index.hits(key) : NO_HITS;
      const syllables = contextual(offset + piece.start, length);
      if (syllables && hits.length > 1) {
        // Polyphonic characters: prefer the entry whose pinyin is the reading this context calls for.
        const want = pinyinKey(syllables.join(' '));
        const distance = (hit: LexHit): number => {
          if (!hit.entry.rom) return 2;
          const have = pinyinKey(hit.entry.rom);
          return have.letters !== want.letters ? 2 : have.tones === want.tones ? 0 : 1;
        };
        hits = hits.slice().sort((a, b) => distance(a) - distance(b));
      }
      const draft: Draft = {
        surface,
        isWord: true,
        key,
        hits: hits.length > MAX_CANDIDATES ? hits.slice(0, MAX_CANDIDATES) : hits,
      };
      // The lexicon's own pinyin (of the candidate the context picked) is the vetted one; the
      // library's reading is for words the lexicon does not have.
      const rom =
        hits.find((hit) => hit.entry.rom)?.entry.rom ??
        (syllables ? joinSyllables(syllables, index.romSpaced) : undefined);
      if (rom) draft.rom = rom;
      if (!hits.length) draft.unknown = true;
      if (piece.kind === 'dictionary') draft.dictionaryWord = true;
      drafts.push(draft);
    }
    offset += original.length;
  };

  let run: Piece[] = [];
  for (const piece of pieces) {
    if (isHanOnly(piece.text)) {
      run.push(piece);
      continue;
    }
    if (run.length) {
      flushRun(run);
      run = [];
    }
    if (piece.word) {
      // Latin-script words inside Chinese text (KTV, App): words, known only if the lexicon lists them.
      const key = dictKey('zh', piece.text);
      const hits = index.hits(key);
      const draft: Draft = { surface: piece.text, isWord: true, key, hits };
      const length = Array.from(piece.text).length;
      const syllables = /\p{Script=Han}/u.test(piece.text) ? contextual(offset, length) : undefined;
      const rom =
        hits.find((hit) => hit.entry.rom)?.entry.rom ??
        (syllables ? joinSyllables(syllables, index.romSpaced) : undefined);
      if (rom) draft.rom = rom;
      drafts.push(draft);
    } else drafts.push({ surface: piece.text, isWord: false, key: '', hits: NO_HITS });
    offset += Array.from(piece.text).length;
  }
  if (run.length) flushRun(run);
  return drafts;
}

/* ───────────────────────────── entry point ───────────────────────────── */

export function tokenizeSync(index: LexIndex, text: string, env: TokenizeEnv = {}): Draft[] {
  if (!text) return [];
  return index.lang === 'zh' ? tokenizeChinese(index, text, env) : tokenizeSpaced(index, text);
}

/** Last resort when the real tokeniser throws: split on whitespace and punctuation, resolve nothing. */
export function tokenizeNaively(text: string): Draft[] {
  const out: Draft[] = [];
  for (const match of text.matchAll(FALLBACK_PIECE))
    out.push({ surface: match[0], isWord: hasLetter(match[0]), key: '', hits: NO_HITS });
  return out;
}
