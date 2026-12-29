/**
 * The part of the content repo that does not care where packs come from: authored-file
 * policies (missing → empty, slang expiry, typed checkpoint errors), dictionary lookup with
 * form-of following, and dictionary search. `createContentRepo` (fetch) and
 * `createMemoryContentRepo` (tests) both wrap a `PackSource` with this.
 */
import type {
  AuthoredFileName, CheckpointPack, Chunk, ContentRepo, CultureNote, DictEntry, GrammarPoint, ImageAsset, LexEntry,
  ScriptUnit, SlangEntry, SoundContrast, TaskScenario,
} from '@/contracts/content';
import { dictKey, englishKey } from '@/contracts/dict-key';
import type { LangCode } from '@/contracts/languages';
import { hasHan, hasTargetScript, isLatinLang } from '@/lang/fold';
import { resolveForm, tokenizeSync } from '@/lang/tokenize';
import { ContentError, isContentError } from './errors';
import { getLexIndex, lexToDict, type LexIndex } from './lex-index';

export interface PackSource {
  /** The core lexicon. Rejects with a `ContentError` when it cannot be had. */
  lexicon(lang: LangCode): Promise<LexEntry[]>;
  /** A parsed authored file, or `undefined` when the language does not ship it. */
  authored(lang: LangCode, name: AuthoredFileName): Promise<unknown>;
  /** Wider-dictionary entries stored under exactly this `dictKey` (no lemmatising). */
  dict(lang: LangCode, key: string): Promise<DictEntry[]>;
  /** Dictionary entries (best first) whose glosses contain this `englishKey` word, if the pack has a reverse index. */
  english?(lang: LangCode, key: string): Promise<DictEntry[]>;
}

const NO_ENTRIES: LexEntry[] = [];
const DEFAULT_SEARCH_LIMIT = 20;
/** How many distinct lemmas a single lookup will chase through `formOf`. */
const MAX_FORM_TARGETS = 6;
const MAX_MERGED_GLOSSES = 8;
const FUNCTION_POS = new Set(['det', 'pron', 'prep', 'conj', 'part']);
/** A looked-up form longer than this is a sentence, not a word to take apart. */
const MAX_COMPOUND_LENGTH = 32;

/** Today as YYYY-MM-DD (UTC), the form `reviewBy` is written in. */
export function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function isCheckpointPack(data: unknown): data is CheckpointPack {
  if (!data || typeof data !== 'object') return false;
  const pack = data as Record<string, unknown>;
  return Array.isArray(pack.pseudowords) && Array.isArray(pack.imitation) && Array.isArray(pack.prompts);
}

/** The one English word a query asks about ("eat", "to eat", "the dog"), or undefined. */
function englishWord(query: string): string | undefined {
  const key = englishKey(query).replace(/^(?:to|a|an|the)\s+(?=\S)/, '');
  return /^[a-z][a-z']+$/.test(key) ? key : undefined;
}

/** A headword as written, for telling words apart (case and encoding aside). */
const spelling = (word: string): string => word.normalize('NFC').toLowerCase();
export const sameWord = (a: string, b: string): boolean => spelling(a) === spelling(b);

/** Collects dictionary entries in order, merging repeats of the same headword + part of speech. */
class EntryList {
  readonly items: DictEntry[] = [];
  private readonly seen = new Map<string, DictEntry>();

  add(entry: DictEntry, copy = true): void {
    if (!entry || typeof entry.headword !== 'string' || !Array.isArray(entry.glosses)) return;
    // By spelling, not by `dictKey`: سُوق (market) and سَوْق (driving) share a key and are two words.
    const id = `${spelling(entry.headword)}|${entry.pos}|${entry.formOf ? spelling(entry.formOf) : ''}`;
    const existing = this.seen.get(id);
    if (!existing) {
      const own = copy ? { ...entry, glosses: entry.glosses.slice() } : entry;
      this.seen.set(id, own);
      this.items.push(own);
      return;
    }
    const have = new Set(existing.glosses.map((g) => g.toLowerCase()));
    for (const gloss of entry.glosses) {
      if (existing.glosses.length >= MAX_MERGED_GLOSSES) break;
      if (!have.has(gloss.toLowerCase())) {
        existing.glosses.push(gloss);
        have.add(gloss.toLowerCase());
      }
    }
    existing.rom ??= entry.rom;
    existing.ipa ??= entry.ipa;
    existing.gender ??= entry.gender;
    existing.rank ??= entry.rank;
  }
}

/**
 * The readings of one written form, most frequent first, as `lookup` gives them but from the
 * core lexicon and the form's own dictionary shard alone: no lemma is fetched from another
 * shard and nothing is taken apart, so it costs one shard read.
 */
export type Readings = (lang: LangCode, form: string) => Promise<DictEntry[]>;

const READINGS = new WeakMap<ContentRepo, Readings>();

/**
 * The cheap `Readings` query of a repo made here, if `repo` is one. It is kept off the object
 * on purpose: a wrapper that copies a repo and replaces `lookup` (a test double, a logger) is
 * a different object, has none, and is asked through its own `lookup` instead.
 */
export function readingsOf(repo: ContentRepo): Readings | undefined {
  return READINGS.get(repo);
}

/** Give `to` (a repo assembled from `from`) the same `Readings` query. */
export function shareReadings<T extends ContentRepo>(from: ContentRepo, to: T): T {
  const readings = READINGS.get(from);
  if (readings) READINGS.set(to, readings);
  return to;
}

export function createRepo(source: PackSource, now: () => number = Date.now): ContentRepo {
  const list = async <T>(lang: LangCode, name: AuthoredFileName): Promise<T[]> => {
    try {
      const data = await source.authored(lang, name);
      return Array.isArray(data) ? (data as T[]) : [];
    } catch {
      return []; // unreachable right now; the source does not cache failures, so the next call retries
    }
  };

  const index = async (lang: LangCode): Promise<LexIndex> => {
    try {
      return getLexIndex(lang, await source.lexicon(lang));
    } catch {
      return getLexIndex(lang, NO_ENTRIES);
    }
  };

  const dict = async (lang: LangCode, key: string): Promise<DictEntry[]> => {
    try {
      return await source.dict(lang, key);
    } catch {
      return [];
    }
  };

  /**
   * `lookup`, or (with `chase` off) only what the lexicon and the form's own dictionary shard
   * say about it: enough to know the readings of a form and their order, for one shard read.
   */
  async function collect(lang: LangCode, form: string, chase: boolean): Promise<DictEntry[]> {
    const key = dictKey(lang, typeof form === 'string' ? form : '');
    if (!key) return [];
    const idx = await index(lang);
    const out = new EntryList();

    // 1. What the core lexicon makes of the form (a headword, or an inflected form of one), and
    //    every reading the wider dictionary lists for it — the pack lists those most frequent first.
    const lexHits = idx.hits(key);
    const direct = await dict(lang, key);
    const stubs = direct.filter((e) => e.formOf);

    // 2. Form-of pointers lead to lemmas, which may live in other shards.
    const targets = new Map<string, DictEntry[]>();
    for (const stub of chase ? stubs : []) {
      const lemmaKey = dictKey(lang, stub.formOf as string);
      if (lemmaKey && lemmaKey !== key && !targets.has(lemmaKey) && targets.size < MAX_FORM_TARGETS) targets.set(lemmaKey, []);
    }
    const lemmaShards = await Promise.all([...targets.keys()].map((lemmaKey) => dict(lang, lemmaKey)));
    [...targets.keys()].forEach((lemmaKey, t) => targets.set(lemmaKey, (lemmaShards[t] as DictEntry[]).filter((e) => !e.formOf)));

    // 3. Lemma entries in the dictionary's order (the lexicon's richer entry leading its own
    //    reading), then the form stubs. Readings only the core lexicon has are rare — packs list
    //    every reading in the dictionary too — and go where the lexicon's own evidence puts
    //    them: a headword it has under this very spelling first, an inflected form after the
    //    rest. A form the dictionary says nothing about keeps the lexicon's own order.
    //    A reading is matched to a lexicon entry by spelling (vowelled Arabic homographs share a
    //    key), or failing that by part of speech.
    const headwords = lexHits.filter((hit) => hit.exact).map((hit) => hit.entry);
    const lemmaReadings = direct.filter((reading) => !reading.formOf);
    const place = new Map<LexEntry, DictEntry>();
    for (const entry of headwords) {
      const samePos = lemmaReadings.filter((reading) => reading.pos === entry.pos);
      const own = samePos.find((reading) => sameWord(reading.headword, entry.lemma)) ?? samePos[0];
      if (own) place.set(entry, own);
    }
    const pointedAt = (entry: LexEntry) =>
      stubs.some((stub) => stub.pos === entry.pos && dictKey(lang, stub.formOf as string) === dictKey(lang, entry.lemma));
    if (direct.length) {
      for (const entry of headwords) if (!place.has(entry) && !pointedAt(entry)) out.add(lexToDict(entry), false);
    }
    for (const reading of direct) {
      if (!reading.formOf) {
        for (const entry of headwords) if (place.get(entry) === reading) out.add(lexToDict(entry), false);
        out.add(reading);
        continue;
      }
      const lemmaKey = dictKey(lang, reading.formOf);
      const fromLexicon = idx.hits(lemmaKey).filter((hit) => hit.exact).map((hit) => lexToDict(hit.entry));
      const all = [...fromLexicon, ...(targets.get(lemmaKey) ?? [])];
      const samePos = all.filter((e) => e.pos === reading.pos);
      const sameSpelling = samePos.filter((e) => sameWord(e.headword, reading.formOf as string));
      const lemmas = sameSpelling.length ? sameSpelling : samePos.length ? samePos : all;
      for (const entry of lemmas) out.add(entry, !fromLexicon.includes(entry));
    }
    for (const hit of lexHits) out.add(lexToDict(hit.entry), false);
    for (const stub of stubs) out.add(stub);

    if (!chase) return out.items;

    // 4. Nothing at all: take the word apart (attached particles, clitics, endings), or match
    //    it without accents / nukta — typed and photographed text is rarely tidy.
    if (!out.items.length) for (const hit of resolveForm(idx, form)) out.add(lexToDict(hit.entry), false);
    // 5. Still nothing, and it is really several words written as one (l'homme, fazê-lo):
    //    answer with the words inside — content words first, the rarest (the one being asked
    //    about) before the others.
    if (!out.items.length && Array.from(key).length <= MAX_COMPOUND_LENGTH) {
      const inner: LexEntry[] = [];
      for (const draft of tokenizeSync(idx, form.trim())) {
        const best = draft.isWord ? draft.hits[0] : undefined;
        if (best && !inner.includes(best.entry)) inner.push(best.entry);
      }
      const weight = (entry: LexEntry) => (FUNCTION_POS.has(entry.pos) ? 1 : 0);
      if (inner.length > 1) for (const entry of inner.sort((a, b) => weight(a) - weight(b) || b.rank - a.rank)) out.add(lexToDict(entry), false);
    }
    return out.items;
  }

  const lookup = (lang: LangCode, form: string): Promise<DictEntry[]> => collect(lang, form, true);

  async function search(lang: LangCode, query: string, limit = DEFAULT_SEARCH_LIMIT): Promise<DictEntry[]> {
    const q = typeof query === 'string' ? query.normalize('NFC').trim() : '';
    const max = Math.max(0, Math.floor(limit));
    if (!q || !max) return [];
    const idx = await index(lang);
    const found = idx.search(q, max);
    const out = new EntryList();
    for (const entry of found.entries) out.add(lexToDict(entry), false);

    // A full word the core lexicon does not have may still be in the wider dictionary. Shards
    // are hashed, so only an exact lookup is possible there; skip it when the lexicon already
    // answered, and for fragments too short to be a word.
    const length = Array.from(q).length;
    const minLength = hasHan(q) ? 1 : isLatinLang(lang) ? 3 : 2;
    const worthAsking = (isLatinLang(lang) || hasTargetScript(lang, q)) && length >= minLength && !/\s/.test(q);
    if (worthAsking && !found.strong && out.items.length < max) {
      for (const entry of await lookup(lang, q)) out.add(entry);
    }
    // English → target beyond the core lexicon, after everything the lexicon found.
    const english = source.english && out.items.length < max ? englishWord(q) : undefined;
    if (english) {
      const hits = await source.english!(lang, english).catch(() => [] as DictEntry[]);
      for (const entry of hits) out.add(entry);
    }
    return out.items.slice(0, max);
  }

  const repo: ContentRepo = {
    lexicon: (lang) => source.lexicon(lang),
    grammar: (lang) => list<GrammarPoint>(lang, 'grammar'),
    script: (lang) => list<ScriptUnit>(lang, 'script'),
    sounds: (lang) => list<SoundContrast>(lang, 'sounds'),
    chunks: (lang) => list<Chunk>(lang, 'chunks'),
    tasks: (lang) => list<TaskScenario>(lang, 'tasks'),
    culture: (lang) => list<CultureNote>(lang, 'culture'),
    images: (lang) => list<ImageAsset>(lang, 'images'),
    async slang(lang) {
      const all = await list<SlangEntry>(lang, 'slang');
      const today = isoDay(now());
      // Past its review-by date an entry is hidden until someone re-verifies it.
      return all.filter((entry) => typeof entry?.reviewBy === 'string' && entry.reviewBy >= today);
    },
    async checkpoint(lang) {
      let data: unknown;
      try {
        data = await source.authored(lang, 'checkpoint');
      } catch (cause) {
        throw isContentError(cause) ? cause : new ContentError('network', lang, 'checkpoint', undefined, { cause });
      }
      if (data === undefined || data === null) throw new ContentError('missing', lang, 'checkpoint');
      if (!isCheckpointPack(data)) throw new ContentError('invalid', lang, 'checkpoint');
      return data;
    },
    lookup,
    search,
  };
  READINGS.set(repo, (lang, form) => collect(lang, form, false));
  return repo;
}
