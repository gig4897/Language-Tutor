/**
 * One shape for "a word the learner is looking at", whatever it came from: the core lexicon,
 * the wider dictionary, the vetted slang pack, or a snapshot stored with a camera capture.
 * The dictionary and the lens both render and record words through this.
 */
import { rankToB } from '@/contracts/difficulty';
import type { DictEntry, ItemSnapshot, ItemState, LangCode, LexEntry, SlangEntry, Text } from '@/contracts';

export interface WordExample {
  text: string;
  rom?: string;
  en: string;
  /** Where the sentence comes from ('tatoeba', 'wiktionary', 'authored', 'slang'). */
  source?: string;
}

export interface WordView {
  /** The id written to the learner's log: `lex:<lang>:<lemma>|<pos>` or `slang:<lang>:<slug>`. */
  itemId: string;
  /** core: in the 5,000-word lexicon · wider: dictionary only · slang: vetted slang pack · snapshot: stored with a capture. */
  origin: 'core' | 'wider' | 'slang' | 'snapshot';
  headword: string;
  pos?: string;
  rom?: string;
  ipa?: string;
  gender?: string;
  classifier?: string;
  glosses: string[];
  rank?: number;
  tags: string[];
  examples: WordExample[];
  emoji?: string;
  imageId?: string;
  slang?: SlangEntry;
  /** If the looked-up headword is an inflected form, the form that was asked for. */
  askedForm?: string;
  /** Difficulty on the ability scale, for "do you probably know this already?". */
  b: number;
}

/** Rank assumed for words that are in no frequency list. */
const OFF_LIST_RANK = 12_000;
const SLANG_B = 3;

export function lexItemId(lang: LangCode, lemma: string, pos: string): string {
  return `lex:${lang}:${lemma}|${pos}`;
}

/** "lex:es:comer|verb" → { lang: 'es', lemma: 'comer', pos: 'verb' }. */
export function parseLexId(itemId: string): { lang: string; lemma: string; pos: string } | null {
  const match = /^lex:([a-z]{2}):(.+)\|([a-z]+)$/.exec(itemId);
  return match ? { lang: match[1] as string, lemma: match[2] as string, pos: match[3] as string } : null;
}

export function isSlangId(itemId: string): boolean {
  return itemId.startsWith('slang:');
}

export function viewFromLex(entry: LexEntry): WordView {
  return {
    itemId: entry.id,
    origin: 'core',
    headword: entry.lemma,
    pos: entry.pos,
    rom: entry.rom,
    ipa: entry.ipa,
    gender: entry.gender,
    classifier: entry.classifier,
    glosses: entry.glosses,
    rank: entry.rank,
    tags: entry.tags ?? [],
    examples: entry.examples ?? [],
    emoji: entry.emoji,
    imageId: entry.imageId,
    b: entry.b,
  };
}

/** The id a dictionary entry is tracked under: its lemma, never the inflected form. */
export function itemIdOfDict(lang: LangCode, entry: DictEntry): string {
  return lexItemId(lang, entry.formOf ?? entry.headword, entry.pos);
}

/** A search or lookup result. Core-lexicon words come back with their full entry. */
export function viewFromDict(lang: LangCode, entry: DictEntry, lexicon: ReadonlyMap<string, LexEntry>): WordView {
  const itemId = itemIdOfDict(lang, entry);
  const core = lexicon.get(itemId);
  if (core) return entry.formOf ? { ...viewFromLex(core), askedForm: entry.headword } : viewFromLex(core);
  return {
    itemId,
    origin: 'wider',
    headword: entry.formOf ?? entry.headword,
    pos: entry.pos,
    rom: entry.formOf ? undefined : entry.rom,
    ipa: entry.formOf ? undefined : entry.ipa,
    gender: entry.gender,
    glosses: entry.glosses,
    rank: entry.rank,
    tags: entry.tags ?? [],
    examples: [],
    askedForm: entry.formOf ? entry.headword : undefined,
    b: rankToB(entry.rank ?? OFF_LIST_RANK),
  };
}

export function viewFromSlang(entry: SlangEntry): WordView {
  return {
    itemId: entry.id,
    origin: 'slang',
    headword: entry.term,
    rom: entry.rom,
    glosses: [entry.meaning],
    tags: [],
    examples: [{ ...entry.example, source: 'slang' }],
    slang: entry,
    b: SLANG_B,
  };
}

/** A word known only from what was stored when it was captured or looked up. */
export function viewFromSnapshot(itemId: string, snapshot: ItemSnapshot, b = rankToB(snapshot.rank ?? OFF_LIST_RANK)): WordView {
  return {
    itemId,
    origin: 'snapshot',
    headword: snapshot.text,
    pos: snapshot.pos ?? parseLexId(itemId)?.pos,
    rom: snapshot.rom,
    glosses: snapshot.en ? [snapshot.en] : [],
    rank: snapshot.rank,
    tags: [],
    examples: [],
    b,
  };
}

/** One of the learner's own items, for lists ("From your lens", recent lookups). */
export function viewFromItem(item: ItemState, lexicon: ReadonlyMap<string, LexEntry>): WordView | null {
  const core = lexicon.get(item.itemId);
  if (core) return viewFromLex(core);
  if (item.snapshot) return viewFromSnapshot(item.itemId, item.snapshot, item.b);
  const parsed = parseLexId(item.itemId);
  if (!parsed) return null;
  return { itemId: item.itemId, origin: 'snapshot', headword: parsed.lemma, pos: parsed.pos, glosses: [], tags: [], examples: [], b: item.b };
}

/**
 * What to store with the event so every device can show the word. Core-lexicon words need
 * nothing (the pack has them); everything else carries its own description.
 */
export function snapshotOf(view: WordView): ItemSnapshot | undefined {
  if (view.origin === 'core') return undefined;
  const snapshot: ItemSnapshot = { text: view.headword, en: view.glosses.slice(0, 2).join('; ') };
  if (view.rom) snapshot.rom = view.rom;
  if (view.pos) snapshot.pos = view.pos;
  if (view.rank) snapshot.rank = view.rank;
  if (view.slang) snapshot.note = view.slang.usage;
  return snapshot;
}

/** A snapshot for a lens candidate (always stored: the capture should survive a pack change). */
export function snapshotOfText(text: Text, entry: LexEntry | null): ItemSnapshot {
  const snapshot: ItemSnapshot = { text: text.text, en: text.en };
  if (text.rom) snapshot.rom = text.rom;
  if (entry) {
    snapshot.pos = entry.pos;
    snapshot.rank = entry.rank;
  }
  return snapshot;
}

/* ───────────────────────────── plain-language labels ───────────────────────────── */

const POS_LABEL: Record<string, string> = {
  noun: 'noun',
  verb: 'verb',
  adj: 'adjective',
  adv: 'adverb',
  pron: 'pronoun',
  det: 'determiner',
  prep: 'preposition',
  conj: 'conjunction',
  num: 'number',
  part: 'particle',
  intj: 'interjection',
  classifier: 'measure word',
  phrase: 'phrase',
  name: 'name',
};

export function posLabel(pos: string | undefined): string | null {
  return pos ? (POS_LABEL[pos] ?? null) : null;
}

const GENDER_LABEL: Record<string, string> = {
  m: 'masculine',
  f: 'feminine',
  n: 'neuter',
  c: 'common gender',
  mf: 'masculine or feminine',
};

export function genderLabel(gender: string | undefined): string | null {
  return gender ? (GENDER_LABEL[gender] ?? gender) : null;
}

const FREQUENCY_BANDS = [100, 250, 500, 1000, 2000, 3000, 5000];

/** "among the 500 most common words" — a plain phrase, never a bare rank. */
export function frequencyPhrase(rank: number | undefined, origin: WordView['origin']): string | null {
  if (!rank || rank < 1) return origin === 'wider' ? 'a less common word' : null;
  const band = FREQUENCY_BANDS.find((limit) => rank <= limit);
  if (band) return `among the ${band.toLocaleString('en')} most common words`;
  return 'outside the 5,000 most common words';
}

const VOWEL_START = /^[aeiouyhàâäéèêëîïôöûùüáíóúãõœæ]/i;

/**
 * The noun as it should be learned: with its article (es/fr/pt) so the gender sticks, or with
 * its measure word (zh). Null when there is nothing to add.
 */
export function learningForm(lang: LangCode, view: Pick<WordView, 'headword' | 'pos' | 'gender' | 'classifier'>): string | null {
  if (view.pos !== 'noun') return null;
  if (lang === 'zh') return view.classifier ? `一${view.classifier}${view.headword}` : null;
  if (/\s/.test(view.headword)) return null;
  const gender = view.gender;
  if (gender !== 'm' && gender !== 'f') return null;
  if (lang === 'fr') return VOWEL_START.test(view.headword) ? `l'${view.headword}` : `${gender === 'm' ? 'le' : 'la'} ${view.headword}`;
  if (lang === 'es') return `${gender === 'm' ? 'el' : 'la'} ${view.headword}`;
  if (lang === 'pt') return `${gender === 'm' ? 'o' : 'a'} ${view.headword}`;
  return null;
}

const REGISTER_TAGS = new Set(['formal', 'informal', 'colloquial', 'slang', 'internet', 'vulgar']);
const VARIETY_TAGS = new Set(['msa', 'egy']);
const OTHER_TAG_LABEL: Record<string, string> = {
  cognate: 'looks like the English word',
  contraction: 'contraction',
  literary: 'literary',
};

export interface TagGroups {
  registers: Array<'formal' | 'informal' | 'colloquial' | 'slang' | 'internet' | 'vulgar'>;
  varieties: string[];
  other: string[];
}

/** Sort a pack's free-form tags into register, variety and everything else (already worded). */
export function groupTags(tags: readonly string[]): TagGroups {
  const groups: TagGroups = { registers: [], varieties: [], other: [] };
  for (const tag of tags) {
    if (REGISTER_TAGS.has(tag)) groups.registers.push(tag as TagGroups['registers'][number]);
    else if (VARIETY_TAGS.has(tag) || /^[a-z]{2}-[A-Z]{2}$/.test(tag)) groups.varieties.push(tag);
    else groups.other.push(OTHER_TAG_LABEL[tag] ?? tag);
  }
  return groups;
}

/** A word marked vulgar (lexicon) or rated rude/offensive (slang): shown for understanding only. */
export function isNotForUse(view: WordView): boolean {
  if (view.slang) return view.slang.offensiveness >= 2 || view.slang.register === 'vulgar';
  return view.tags.includes('vulgar');
}

let regionNames: Intl.DisplayNames | null | undefined;

/** "FR" → "France"; "online" stays as it is. */
export function regionLabel(code: string): string {
  if (code === 'online') return 'online';
  if (regionNames === undefined) {
    try {
      regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
    } catch {
      regionNames = null;
    }
  }
  try {
    return regionNames?.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

export const OFFENSIVENESS_LABEL: Record<0 | 1 | 2 | 3, string> = {
  0: 'harmless',
  1: 'cheeky',
  2: 'rude in polite company',
  3: 'offensive',
};
