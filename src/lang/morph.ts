/**
 * Second-chance lemmatising for surface forms the lexicon's form lists do not contain:
 * elision and contractions (fr, es, pt), enclitic pronouns (es, pt), and conservative suffix
 * stripping (hi, bn). Every rule here proposes a candidate and accepts it only if the lexicon
 * confirms it, so the rules cannot invent words — at worst they miss.
 */
import type { LexHit, LexIndex } from '@/content/lex-index';
import { dictKey } from '@/contracts/dict-key';
import type { LangCode } from '@/contracts/languages';

const codePoints = (s: string): number => Array.from(s).length;

function dedupe(hits: LexHit[], max = 6): LexHit[] {
  const out: LexHit[] = [];
  for (const hit of hits) {
    if (!out.some((h) => h.entry === hit.entry)) out.push(hit);
    if (out.length >= max) break;
  }
  return out;
}

/** The lexicon entries whose lemma is exactly this word. */
function lemmaHits(index: LexIndex, lemma: string): LexHit[] {
  return index.hits(dictKey(index.lang, lemma)).filter((hit) => hit.exact);
}

/* ───────────────────────────── elision (l', qu', d') ───────────────────────────── */

const ELISIONS: Partial<Record<LangCode, Record<string, string[]>>> = {
  fr: {
    "l'": ['le', 'la'],
    "j'": ['je'],
    "m'": ['me'],
    "t'": ['te'],
    "s'": ['se', 'si'],
    "n'": ['ne'],
    "d'": ['de'],
    "c'": ['ce'],
    "ç'": ['ça'],
    "qu'": ['que'],
    "jusqu'": ['jusque'],
    "lorsqu'": ['lorsque'],
    "puisqu'": ['puisque'],
    "quoiqu'": ['quoique'],
    "quelqu'": ['quelque'],
    "presqu'": ['presque'],
  },
  pt: { "d'": ['de'] },
  es: {},
};

/** Is this (already dict-keyed) piece an elided word such as "l'" or "qu'"? */
export function isElision(lang: LangCode, key: string): boolean {
  return ELISIONS[lang]?.[key] !== undefined;
}

export function elisionHits(key: string, index: LexIndex): LexHit[] {
  const lemmas = ELISIONS[index.lang]?.[key];
  return lemmas ? dedupe(lemmas.flatMap((lemma) => lemmaHits(index, lemma))) : [];
}

/* ───────────────────────────── contractions (del, au, no) ───────────────────────────── */

function portugueseContractions(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const art of ['o', 'a', 'os', 'as']) {
    out[`d${art}`] = ['de', art];
    out[`n${art}`] = ['em', art];
    out[`pel${art}`] = ['por', art];
  }
  out.ao = ['a', 'o'];
  out.aos = ['a', 'os'];
  out['à'] = ['a', 'a'];
  out['às'] = ['a', 'as'];
  for (const word of ['um', 'uma', 'uns', 'umas', 'ele', 'ela', 'eles', 'elas']) {
    out[`d${word}`] = ['de', word];
    out[`n${word}`] = ['em', word];
  }
  const demonstratives = [
    'este',
    'esta',
    'estes',
    'estas',
    'esse',
    'essa',
    'esses',
    'essas',
    'aquele',
    'aquela',
    'aqueles',
    'aquelas',
    'isto',
    'isso',
    'aquilo',
  ];
  for (const word of demonstratives) {
    out[`d${word}`] = ['de', word];
    out[`n${word}`] = ['em', word];
    if (word.startsWith('aqu')) out[`à${word.slice(1)}`] = ['a', word];
  }
  out.daqui = ['de', 'aqui'];
  out['daí'] = ['de', 'aí'];
  out.dali = ['de', 'ali'];
  return out;
}

const CONTRACTIONS: Partial<Record<LangCode, Record<string, string[]>>> = {
  es: { del: ['de', 'el'], al: ['a', 'el'] },
  fr: { au: ['à', 'le'], aux: ['à', 'les'], du: ['de', 'le'], des: ['de', 'les'] },
  pt: portugueseContractions(),
};

/** The words a contraction is made of, each resolved to its best lexicon entry. */
export function contractionHits(key: string, index: LexIndex): LexHit[] {
  const parts = CONTRACTIONS[index.lang]?.[key];
  if (!parts) return [];
  const out: LexHit[] = [];
  for (const part of parts) {
    const best = index.resolve(part)[0];
    if (best) out.push({ entry: best.entry, exact: false });
  }
  return dedupe(out);
}

/* ───────────────────────────── Spanish enclitics ───────────────────────────── */

const ES_CLITICS = ['me', 'te', 'se', 'lo', 'la', 'le', 'los', 'las', 'les', 'nos', 'os'];
const ES_FIRST_CLITICS = ['me', 'te', 'se', 'nos', 'os'];
const ACUTE: Record<string, string> = { á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u' };
const deacute = (s: string): string => s.replace(/[áéíóú]/g, (ch) => ACUTE[ch] as string);
const verbsOnly = (hits: LexHit[]): LexHit[] => hits.filter((hit) => hit.entry.pos === 'verb');

function spanishVerbBase(base: string, tail: string, index: LexIndex): LexHit[] {
  const accented = /[áéíóú]/.test(base);
  const plain = deacute(base);
  const verbs = (form: string) => verbsOnly(index.hits(form));
  // Infinitive + pronoun: comerlo, dármelo, reírse.
  if (/[aeií]r$/.test(base)) {
    const hits = verbs(base);
    return hits.length ? hits : verbs(plain);
  }
  // Gerund + pronoun always carries a written accent: diciéndole.
  if (plain.endsWith('ndo')) return accented ? verbs(plain) : [];
  // Imperative + pronoun: an accent appears once the stress would otherwise move (cállate,
  // dímelo); only one-syllable imperatives go without (dime, hazlo, vete).
  const syllables = plain.match(/[aeiouü]+/g)?.length ?? 0;
  if (!accented && syllables !== 1) return [];
  let hits = verbs(plain);
  if (!hits.length && tail.startsWith('nos') && plain.endsWith('mo')) hits = verbs(`${plain}s`); // vámonos
  if (!hits.length && tail === 'os') hits = verbs(`${plain}d`); // sentaos
  return hits;
}

/** comerlo → comer, dámelo → dar, diciéndole → decir. Empty unless a verb form is confirmed. */
export function spanishEnclitic(key: string, index: LexIndex): LexHit[] {
  const tails: string[] = [];
  for (const second of ES_CLITICS) {
    if (!key.endsWith(second)) continue;
    tails.push(second);
    const rest = key.slice(0, key.length - second.length);
    for (const first of ES_FIRST_CLITICS) if (rest.endsWith(first)) tails.push(first + second);
  }
  tails.sort((a, b) => a.length - b.length);
  for (const tail of tails) {
    const base = key.slice(0, key.length - tail.length);
    if (base.length < 2) continue;
    const hits = spanishVerbBase(base, tail, index);
    if (hits.length) return dedupe(hits);
  }
  return [];
}

/* ───────────────────────────── Portuguese verb + -lo ───────────────────────────── */

const PT_PLAIN: Record<string, string> = { á: 'a', â: 'a', é: 'e', ê: 'e', í: 'i', ó: 'o', ô: 'o' };

/** fazê(-lo) → fazer, amá(-la) → amar, fi(-lo) → fiz. Call only when "-lo/-la/-los/-las" follows. */
export function portugueseBeforeLo(key: string, index: LexIndex): LexHit[] {
  const plain = key.replace(/[áâéêíóô]$/, (ch) => PT_PLAIN[ch] as string);
  for (const candidate of [`${key}r`, `${plain}r`, `${plain}s`, `${plain}z`]) {
    const hits = verbsOnly(index.hits(candidate));
    if (hits.length) return dedupe(hits);
  }
  return [];
}

/* ───────────────────────────── context (es / fr / pt) ───────────────────────────── */

/** Unambiguous determiners: what follows is a noun phrase, never a verb. */
const DETERMINERS: Partial<Record<LangCode, Set<string>>> = {
  es: new Set([
    'el',
    'un',
    'una',
    'unos',
    'unas',
    'mi',
    'mis',
    'tu',
    'tus',
    'su',
    'sus',
    'este',
    'esta',
    'estos',
    'estas',
    'ese',
    'esa',
    'esos',
    'esas',
    'aquel',
    'aquella',
    'del',
    'al',
    'nuestro',
    'nuestra',
    'nuestros',
    'nuestras',
    'cada',
    'otro',
    'otra',
    'mucho',
    'mucha',
    'muchos',
    'muchas',
  ]),
  fr: new Set([
    'un',
    'une',
    'mon',
    'ma',
    'mes',
    'ton',
    'ta',
    'tes',
    'son',
    'sa',
    'ses',
    'ce',
    'cet',
    'cette',
    'ces',
    'du',
    'au',
    'aux',
    'des',
    'notre',
    'nos',
    'votre',
    'vos',
    'leurs',
    'chaque',
    'quelques',
  ]),
  pt: new Set([
    'um',
    'uma',
    'uns',
    'umas',
    'meu',
    'minha',
    'meus',
    'minhas',
    'teu',
    'tua',
    'seu',
    'sua',
    'seus',
    'suas',
    'este',
    'esta',
    'esse',
    'essa',
    'aquele',
    'aquela',
    'do',
    'da',
    'dos',
    'das',
    'no',
    'na',
    'nas',
    'ao',
    'aos',
    'à',
    'às',
    'pelo',
    'pela',
    'nosso',
    'nossa',
    'cada',
    'outro',
    'outra',
  ]),
};

/** Prepositions: a noun phrase or an infinitive may follow, a finite verb may not. */
const PREPOSITIONS: Partial<Record<LangCode, Set<string>>> = {
  es: new Set(['de', 'en', 'con', 'por', 'sin', 'sobre', 'para', 'a', 'desde', 'hasta']),
  fr: new Set(['de', "d'", 'dans', 'avec', 'sans', 'sur', 'chez', 'pour', 'à', 'en']),
  pt: new Set(['de', 'em', 'com', 'sem', 'sobre', 'para', 'por']),
};

/** Words after which a finite verb is expected: subject pronouns, negation, reflexives. */
const VERBAL_CUES: Partial<Record<LangCode, Set<string>>> = {
  es: new Set([
    'yo',
    'tú',
    'él',
    'ella',
    'usted',
    'nosotros',
    'nosotras',
    'ustedes',
    'ellos',
    'ellas',
    'no',
    'me',
    'te',
    'se',
    'nos',
    'ya',
    'nunca',
  ]),
  fr: new Set([
    'je',
    "j'",
    'tu',
    'il',
    'elle',
    'on',
    'nous',
    'vous',
    'ils',
    'elles',
    'ne',
    "n'",
    'me',
    "m'",
    'te',
    "t'",
    'se',
    "s'",
    'y',
  ]),
  pt: new Set([
    'eu',
    'tu',
    'você',
    'ele',
    'ela',
    'nós',
    'vocês',
    'eles',
    'elas',
    'não',
    'me',
    'te',
    'se',
    'nunca',
    'já',
  ]),
};

const NOMINAL_POS = new Set(['noun', 'adj', 'name', 'num']);

/**
 * Reorder a word's candidates using the word before it: "el vino" is the wine, "él vino" came;
 * "el poder" is power, "para poder" is to be able. Only the order changes, and only when the
 * candidates disagree on part of speech.
 */
export function rerankByContext(
  lang: LangCode,
  hits: LexHit[],
  previousKey: string | undefined,
): LexHit[] {
  if (hits.length < 2 || previousKey === undefined) return hits;
  const hasVerb = hits.some((hit) => hit.entry.pos === 'verb');
  const hasNominal = hits.some((hit) => NOMINAL_POS.has(hit.entry.pos));
  if (!hasVerb || !hasNominal) return hits;
  let demoted: ((hit: LexHit) => number) | undefined;
  if (DETERMINERS[lang]?.has(previousKey)) demoted = (hit) => (hit.entry.pos === 'verb' ? 1 : 0);
  else if (PREPOSITIONS[lang]?.has(previousKey))
    demoted = (hit) => (hit.entry.pos === 'verb' && !hit.exact ? 1 : 0);
  else if (VERBAL_CUES[lang]?.has(previousKey))
    demoted = (hit) => (hit.entry.pos === 'verb' ? 0 : 1);
  if (!demoted) return hits;
  const order = demoted;
  return hits.slice().sort((a, b) => order(a) - order(b));
}

/* ───────────────────────────── Hindi ───────────────────────────── */

const HI_POSTPOSITIONS = ['वाला', 'वाली', 'वाले', 'का', 'की', 'के', 'को', 'से', 'में', 'पर', 'ने', 'तक'];
/** Verb endings: stem + ना must be a verb in the lexicon. Longest first. */
const HI_VERB_ENDINGS = [
  'ूँगा',
  'ूंगा',
  'ूँगी',
  'ूंगी',
  'ऊँगा',
  'ऊंगा',
  'ऊँगी',
  'ऊंगी',
  'ेंगे',
  'ेंगी',
  'एँगे',
  'एंगे',
  'एँगी',
  'एंगी',
  'ोगे',
  'ोगी',
  'ओगे',
  'ओगी',
  'ेगा',
  'ेगी',
  'एगा',
  'एगी',
  'येगा',
  'येगी',
  'तीं',
  'यीं',
  'िए',
  'िये',
  'इए',
  'इये',
  'कर',
  'ता',
  'ती',
  'ते',
  'ना',
  'ने',
  'नी',
  'के',
  'ूँ',
  'ूं',
  'ऊँ',
  'ऊं',
  'या',
  'यी',
  'ये',
  'ईं',
  'एँ',
  'एं',
  'ें',
  'ीं',
  'ई',
  'ए',
  'ओ',
  'ो',
  'े',
  'ा',
  'ी',
].map((s) => s.normalize('NFC'));
/** Noun and adjective endings: [ending, what to put back]. Longest first. */
const HI_NOMINAL_ENDINGS: Array<[string, string[]]> = (
  [
    ['ियाँ', ['ी']],
    ['ियां', ['ी']],
    ['ियों', ['ी']],
    ['ाओं', ['ा']],
    ['ाएँ', ['ा']],
    ['ाएं', ['ा']],
    ['ों', ['', 'ा']],
    ['ें', ['']],
    ['े', ['ा']],
    ['ी', ['ा']],
  ] as Array<[string, string[]]>
).map(([ending, back]) => [ending.normalize('NFC'), back]);

/** लड़कियाँ → लड़की, करेगा → करना, उसका → वह (through उस). */
export function analyseHindi(key: string, index: LexIndex): LexHit[] {
  const found: Array<{ hit: LexHit; weight: number }> = [];
  const add = (hits: LexHit[], weight: number) => {
    for (const hit of hits) found.push({ hit: { entry: hit.entry, exact: false }, weight });
  };

  for (const post of HI_POSTPOSITIONS) {
    if (!key.endsWith(post)) continue;
    const base = key.slice(0, key.length - post.length);
    if (codePoints(base) < 2) continue;
    add(index.resolve(base), 10 + post.length);
  }
  for (const ending of HI_VERB_ENDINGS) {
    if (!key.endsWith(ending)) continue;
    const stem = key.slice(0, key.length - ending.length);
    if (!stem) continue;
    add(verbsOnly(lemmaHits(index, `${stem}ना`)), ending.length);
  }
  for (const [ending, back] of HI_NOMINAL_ENDINGS) {
    if (!key.endsWith(ending)) continue;
    const stem = key.slice(0, key.length - ending.length);
    if (codePoints(stem) < 2) continue;
    for (const restored of back)
      add(
        lemmaHits(index, stem + restored).filter((hit) => hit.entry.pos !== 'verb'),
        ending.length,
      );
  }
  found.sort((a, b) => b.weight - a.weight || a.hit.entry.rank - b.hit.entry.rank);
  return dedupe(
    found.map((f) => f.hit),
    4,
  );
}

/* ───────────────────────────── Bengali ───────────────────────────── */

/**
 * Case endings, definiteness markers, plural markers, emphatic clitics — shortest first, so the
 * longest stem that is a known word wins (the rule the pack builder counts frequencies with).
 */
const BN_NOMINAL_SUFFIXES = [
  'জনের',
  'জনকে',
  'জনই',
  'জন',
  'গুলোকে',
  'গুলোর',
  'গুলোতে',
  'গুলো',
  'গুলি',
  'গুলা',
  'টাকে',
  'টার',
  'টাতে',
  'টিকে',
  'টির',
  'টিতে',
  'দেরকে',
  'দের',
  'খানা',
  'েরা',
  'রা',
  'টা',
  'টি',
  'কে',
  'য়ের',
  'ের',
  'র',
  'তে',
  'য়',
  'ে',
  'ও',
  'ই',
]
  .map((s) => s.normalize('NFC'))
  .sort((a, b) => a.length - b.length);
/** Verb endings: stem + া (or + ওয়া for a vowel stem) must be a verb in the lexicon. Longest first. */
const BN_VERB_ENDINGS = [
  'েছিলাম',
  'েছিলেন',
  'চ্ছিলাম',
  'চ্ছিলেন',
  'েছিলে',
  'েছিলো',
  'চ্ছিলে',
  'চ্ছিল',
  'েছিল',
  'ছিলাম',
  'ছিলেন',
  'ছিলে',
  'ছিল',
  'েছেন',
  'চ্ছেন',
  'েছি',
  'েছে',
  'েছো',
  'চ্ছি',
  'চ্ছে',
  'চ্ছো',
  'লাম',
  'লেন',
  'বেন',
  'তাম',
  'তেন',
  'ছেন',
  'েছ',
  'চ্ছ',
  'ছি',
  'ছে',
  'ছো',
  'লে',
  'লো',
  'বো',
  'বে',
  'তে',
  'তো',
  'েন',
  'ুন',
  'ছ',
  'ল',
  'ব',
  'ত',
  'ি',
  'ো',
  'ে',
  'া',
  'ই',
  'য়',
  'ও',
].map((s) => s.normalize('NFC'));

/** Stems that belong to another verb altogether: গেছে, গিয়ে are forms of যাওয়া; এল, এসে of আসা. */
const BN_SUPPLETIVE: Record<string, string> = { গে: 'যাওয়া', গি: 'যাওয়া', এ: 'আসা', এস: 'আসা' };

/**
 * The verbal nouns (the lexicon's headwords) a verb stem can belong to. A stem changes its
 * vowel between forms (লেখা → লিখি, শোনা → শুনি, ওঠা → উঠি), vowel stems contract (খাওয়া → খেয়ে,
 * দেওয়া → দিয়ে, হওয়া → হয়ে), and a few verbs borrow another stem.
 */
function bengaliLemmas(stem: string): string[] {
  const other = BN_SUPPLETIVE[stem];
  if (other) return [other.normalize('NFC')];
  const out = [`${stem}া`, `${stem}ওয়া`];
  const lowered = stem
    .replace(/^([ক-হড়ঢ়য়]*)ি/u, '$1ে')
    .replace(/^([ক-হড়ঢ়য়]*)ু/u, '$1ো')
    .replace(/^ই/u, 'এ')
    .replace(/^উ/u, 'ও');
  if (lowered !== stem) out.push(`${lowered}া`); // লিখ → লেখা, শুন → শোনা, উঠ → ওঠা
  if (stem.endsWith('ে')) out.push(`${stem.slice(0, -1)}াওয়া`); // খে → খাওয়া, পে → পাওয়া
  if (stem.endsWith('ি')) out.push(`${stem.slice(0, -1)}েওয়া`); // দি → দেওয়া, নি → নেওয়া
  if (stem.endsWith('ু')) out.push(`${stem.slice(0, -1)}োয়া`); // শু → শোয়া, ধু → ধোয়া
  return out.map((lemma) => lemma.normalize('NFC'));
}

/** Every verb the word could be a form of (বলো is বল + ো before it is ব + লো), commonest first. */
function bengaliVerb(key: string, index: LexIndex): LexHit[] {
  const found: LexHit[] = [];
  for (const ending of BN_VERB_ENDINGS) {
    if (!key.endsWith(ending)) continue;
    let stem = key.slice(0, key.length - ending.length);
    if (!stem) continue;
    // The perfect of a vowel stem is built on stem + য়ে (খেয়েছি, দিয়েছে, হয়েছে, গিয়েছিল).
    if (ending.startsWith('ে') && stem.endsWith('য়') && codePoints(stem) > 2)
      stem = stem.slice(0, -2);
    found.push(...verbsOnly(bengaliLemmas(stem).flatMap((lemma) => lemmaHits(index, lemma))));
  }
  return found.sort((a, b) => a.entry.rank - b.entry.rank);
}

/** ছেলেটা → ছেলে, বইগুলো → বই, করছি → করা, খাচ্ছি → খাওয়া, লিখছি → লেখা, গেছে → যাওয়া, করিনি → করা. */
export function analyseBengali(key: string, index: LexIndex): LexHit[] {
  const found: LexHit[] = [...bengaliVerb(key, index)];
  // The negative written onto the verb: করিনি (did not do), জানিনা (do not know).
  const negative = /^(.{2,})(?:নি|না)$/u.exec(key);
  if (!found.length && negative) {
    const verb = negative[1] as string;
    const direct = verbsOnly(index.hits(verb));
    found.push(...(direct.length ? direct : bengaliVerb(verb, index)));
  }
  for (const suffix of BN_NOMINAL_SUFFIXES) {
    if (!key.endsWith(suffix)) continue;
    const stem = key.slice(0, key.length - suffix.length);
    if (codePoints(stem) < 2) continue;
    const hits = index.hits(stem);
    if (hits.length) {
      found.push(...hits);
      break;
    }
  }
  found.sort((a, b) => a.entry.rank - b.entry.rank);
  return dedupe(
    found.map((hit) => ({ entry: hit.entry, exact: false })),
    4,
  );
}
