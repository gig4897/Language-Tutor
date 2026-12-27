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
import { dictKey } from '@/contracts/dict-key';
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

/** Collects dictionary entries in order, merging repeats of the same headword + part of speech. */
class EntryList {
  readonly items: DictEntry[] = [];
  private readonly seen = new Map<string, DictEntry>();

  constructor(private readonly lang: LangCode) {}

  add(entry: DictEntry, copy = true): void {
    if (!entry || typeof entry.headword !== 'string' || !Array.isArray(entry.glosses)) return;
    const id = `${dictKey(this.lang, entry.headword)}|${entry.pos}|${entry.formOf ? dictKey(this.lang, entry.formOf) : ''}`;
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

  async function lookup(lang: LangCode, form: string): Promise<DictEntry[]> {
    const key = dictKey(lang, typeof form === 'string' ? form : '');
    if (!key) return [];
    const idx = await index(lang);
    const out = new EntryList(lang);

    // 1. Core lexicon: the form as a headword, or as an inflected form of one.
    for (const hit of idx.hits(key)) out.add(lexToDict(hit.entry), false);

    // 2. The wider dictionary shard for this key.
    const direct = await dict(lang, key);
    const stubs = direct.filter((e) => e.formOf);
    for (const entry of direct) if (!entry.formOf) out.add(entry);

    // 3. Follow form-of pointers to their lemmas; lemma entries go before the stubs.
    const targets = new Map<string, Set<string>>();
    for (const stub of stubs) {
      const lemmaKey = dictKey(lang, stub.formOf as string);
      if (!lemmaKey || lemmaKey === key) continue;
      if (!targets.has(lemmaKey) && targets.size >= MAX_FORM_TARGETS) continue;
      const poses = targets.get(lemmaKey) ?? new Set<string>();
      poses.add(stub.pos);
      targets.set(lemmaKey, poses);
    }
    const lemmaShards = await Promise.all([...targets.keys()].map((lemmaKey) => dict(lang, lemmaKey)));
    let t = 0;
    for (const [lemmaKey, poses] of targets) {
      const fromLexicon = idx.hits(lemmaKey).filter((hit) => hit.exact).map((hit) => lexToDict(hit.entry));
      const fromDict = (lemmaShards[t++] as DictEntry[]).filter((e) => !e.formOf);
      const all = [...fromLexicon, ...fromDict];
      const samePos = all.filter((e) => poses.has(e.pos));
      for (const entry of samePos.length ? samePos : all) out.add(entry);
    }
    for (const stub of stubs) out.add(stub);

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

  async function search(lang: LangCode, query: string, limit = DEFAULT_SEARCH_LIMIT): Promise<DictEntry[]> {
    const q = typeof query === 'string' ? query.normalize('NFC').trim() : '';
    const max = Math.max(0, Math.floor(limit));
    if (!q || !max) return [];
    const idx = await index(lang);
    const found = idx.search(q, max);
    const out = new EntryList(lang);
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
    return out.items.slice(0, max);
  }

  return {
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
}
