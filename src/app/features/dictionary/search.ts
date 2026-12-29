/**
 * Dictionary search and word resolution on top of the content repo.
 *
 * `content.search` already ranks (exact headword, forms, romanisation, English meaning, then
 * frequency) — the order it returns is the order shown. This adds two things: entries from the
 * vetted slang pack, and a single way to turn an item id back into a word to display.
 */
import { useEffect, useMemo, useState } from 'react';
import type { ContentRepo, DictEntry, LangCode, LearnerState, LexEntry, SlangEntry } from '@/contracts';
import { dictKey } from '@/contracts/dict-key';
import { isSlangId, parseLexId, viewFromDict, viewFromLex, viewFromSlang, viewFromSnapshot } from '../words/model';
import type { WordView } from '../words/model';

export const SEARCH_LIMIT = 30;
const SEARCH_DELAY_MS = 140;
const MAX_LOOSE_SLANG = 3;

/** Case- and accent-insensitive key for matching what someone typed against a term. */
export function foldTerm(lang: LangCode, text: string): string {
  return dictKey(lang, text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export interface SlangMatches {
  /** The query is the term itself (or its romanisation). */
  exact: SlangEntry[];
  /** The term starts with the query, or the query is a word of its meaning. */
  loose: SlangEntry[];
}

export function matchSlang(lang: LangCode, slang: readonly SlangEntry[], query: string): SlangMatches {
  const key = foldTerm(lang, query);
  const out: SlangMatches = { exact: [], loose: [] };
  if (!key) return out;
  const asWord = new RegExp(`(^|[^a-z])${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`);
  for (const entry of slang) {
    const term = foldTerm(lang, entry.term);
    const rom = entry.rom ? foldTerm(lang, entry.rom) : '';
    if (term === key || (rom && rom === key)) out.exact.push(entry);
    else if (key.length >= 2 && (term.startsWith(key) || (rom && rom.startsWith(key)))) out.loose.push(entry);
    else if (key.length >= 3 && term.split(' ').some((word) => word.startsWith(key))) out.loose.push(entry);
    else if (key.length >= 3 && /^[a-z' -]+$/.test(key) && asWord.test(entry.meaning.toLowerCase())) out.loose.push(entry);
  }
  return out;
}

/** Search results as words to show: the repo's ranking, with slang notes attached or added. */
export function buildHits(lang: LangCode, entries: readonly DictEntry[], lexicon: ReadonlyMap<string, LexEntry>, slang: readonly SlangEntry[], query: string): WordView[] {
  const bySlangTerm = new Map(slang.map((entry) => [foldTerm(lang, entry.term), entry]));
  const hits: WordView[] = [];
  const seen = new Map<string, WordView>();
  const attached = new Set<string>();
  for (const entry of entries) {
    const view = viewFromDict(lang, entry, lexicon);
    const earlier = seen.get(view.itemId);
    if (earlier) {
      // The same word reached twice (as itself and through one of its forms): keep one row,
      // and remember which form was asked for.
      earlier.askedForm ??= view.askedForm;
      continue;
    }
    seen.set(view.itemId, view);
    const note = bySlangTerm.get(foldTerm(lang, view.headword));
    if (note) {
      view.slang = note;
      attached.add(note.id);
    }
    hits.push(view);
  }
  const matches = matchSlang(lang, slang, query);
  const standalone = (list: SlangEntry[]) => list.filter((entry) => !attached.has(entry.id)).map(viewFromSlang);
  return [...standalone(matches.exact), ...hits, ...standalone(matches.loose).slice(0, MAX_LOOSE_SLANG)];
}

/** The slang pack for a language (entries still within their review-by date); empty until loaded. */
export function useSlang(content: ContentRepo, lang: LangCode): SlangEntry[] {
  const [loaded, setLoaded] = useState<{ lang: LangCode; entries: SlangEntry[] } | null>(null);
  useEffect(() => {
    let live = true;
    content
      .slang(lang)
      .then((entries) => {
        if (live) setLoaded({ lang, entries });
      })
      .catch(() => {
        if (live) setLoaded({ lang, entries: [] });
      });
    return () => {
      live = false;
    };
  }, [content, lang]);
  return useMemo(() => (loaded?.lang === lang ? loaded.entries : []), [loaded, lang]);
}

export interface SearchState {
  /** The query these hits answer ('' when there is nothing to search for). */
  query: string;
  status: 'idle' | 'searching' | 'done' | 'failed';
  hits: WordView[];
}

const IDLE: SearchState = { query: '', status: 'idle', hits: [] };

/** Search as you type: a short pause, then the newest query wins. */
export function useDictionarySearch(content: ContentRepo, lang: LangCode, query: string, lexicon: ReadonlyMap<string, LexEntry>, slang: readonly SlangEntry[]): SearchState {
  const q = query.normalize('NFC').trim();
  const [result, setResult] = useState<SearchState & { lang: LangCode }>({ ...IDLE, lang });

  useEffect(() => {
    if (!q) {
      setResult({ ...IDLE, lang });
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      content
        .search(lang, q, SEARCH_LIMIT)
        .then((entries) => {
          if (live) setResult({ lang, query: q, status: 'done', hits: buildHits(lang, entries, lexicon, slang, q) });
        })
        .catch(() => {
          if (live) setResult({ lang, query: q, status: 'failed', hits: [] });
        });
    }, SEARCH_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [content, lang, q, lexicon, slang]);

  if (!q) return IDLE;
  if (result.lang !== lang || result.query !== q) {
    // Keep the previous hits on screen while the next ones load, so the list does not flash.
    return { query: q, status: 'searching', hits: result.lang === lang ? result.hits : [] };
  }
  return result;
}

export interface ResolveInput {
  content: ContentRepo;
  lang: LangCode;
  itemId: string;
  lexicon: ReadonlyMap<string, LexEntry>;
  slang: readonly SlangEntry[];
  state: LearnerState | null;
}

/**
 * Turn an item id into a word to show: the slang pack, the core lexicon, the wider dictionary,
 * and last the snapshot stored when the learner captured it. Null if nothing knows the word.
 */
export async function resolveWord({ content, lang, itemId, lexicon, slang, state }: ResolveInput): Promise<WordView | null> {
  if (isSlangId(itemId)) {
    const entry = slang.find((candidate) => candidate.id === itemId) ?? (await content.slang(lang).catch(() => [])).find((candidate) => candidate.id === itemId);
    if (entry) return viewFromSlang(entry);
  }
  const attach = (view: WordView): WordView => {
    const note = slang.find((entry) => foldTerm(lang, entry.term) === foldTerm(lang, view.headword));
    return note ? { ...view, slang: note } : view;
  };
  const core = lexicon.get(itemId);
  if (core) return attach(viewFromLex(core));

  const parsed = parseLexId(itemId);
  if (parsed && parsed.lang === lang) {
    const found = await content.lookup(lang, parsed.lemma).catch(() => [] as DictEntry[]);
    const own = found.filter((entry) => !entry.formOf && dictKey(lang, entry.headword) === dictKey(lang, parsed.lemma));
    const match = own.find((entry) => entry.pos === parsed.pos) ?? own[0];
    if (match) return attach({ ...viewFromDict(lang, match, lexicon), itemId });
  }
  const snapshot = state?.items.get(itemId)?.snapshot;
  if (snapshot) return viewFromSnapshot(itemId, snapshot, state?.items.get(itemId)?.b);
  return null;
}
