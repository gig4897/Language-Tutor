import { ArrowLeft, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { ItemState, LangCode } from '@/contracts';
import { Banner, Button, cn, EmptyState, Skeleton, TextField } from '@/ui';
import { useActiveLang } from '../../hooks';
import { useServices } from '../../services';
import { Page } from '../../shell/Page';
import { useLearner } from '../../state/learner';
import { viewFromItem, viewFromLex, viewFromSnapshot } from '../words/model';
import type { WordView } from '../words/model';
import { useIsDesk } from '../words/useIsDesk';
import { useWords } from '../words/useWords';
import { WordRow } from '../words/WordParts';
import { Attribution } from './Attribution';
import { clearLookups, MAX_RECENTS, rememberLookup, useLocalRecents } from './recents';
import { resolveWord, useDictionarySearch, useSlang } from './search';
import { WordDetail } from './WordDetail';

const PLACEHOLDER: Record<LangCode, string> = {
  zh: 'Characters, pinyin or English',
  hi: 'Hindi, romanised Hindi or English',
  bn: 'Bengali, romanised Bengali or English',
  ar: 'Arabic, romanised Arabic or English',
  es: 'Spanish or English',
  fr: 'French or English',
  pt: 'Portuguese or English',
};

/** `?q=` is what was typed; `?w=` is the word that is open. Both survive a reload and the back button. */
function searchOf(q: string, w?: string | null): string {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (w) params.set('w', w);
  const text = params.toString();
  return text ? `?${text}` : '';
}

type Detail = { id: string; status: 'loading' } | { id: string; status: 'found'; view: WordView } | { id: string; status: 'missing' };

/**
 * The dictionary: search as you type, open a word, add it to your words. A word the learner
 * already has that is opened again is recorded as looked up (the engine brings it forward).
 */
export function DictionaryScreen() {
  const { lang, info } = useActiveLang();
  const { content } = useServices();
  const learner = useLearner();
  const words = useWords();
  const isDesk = useIsDesk();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const w = params.get('w');

  const [text, setText] = useState(q);
  const inputRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const slang = useSlang(content, lang);
  const search = useDictionarySearch(content, lang, text, words.lexicon, slang);
  const localRecents = useLocalRecents(lang);

  // The address bar is the source of truth for the query (back / forward / a link from Lens).
  useEffect(() => {
    setText((current) => (current.trim() === q ? current : q));
  }, [q]);

  // A different language: start with a clean search.
  const langRef = useRef(lang);
  useEffect(() => {
    if (langRef.current === lang) return;
    langRef.current = lang;
    setText('');
    setParams({}, { replace: true });
  }, [lang, setParams]);

  const onType = (value: string) => {
    setText(value);
    // The query lives in the address so it survives a reload. On a phone, typing goes back to
    // the list; with two columns the open word stays where it is until another is chosen.
    setParams(searchOf(value.trim(), isDesk ? w : null), { replace: true });
  };

  /* ───────────── the open word ───────────── */

  const [detail, setDetail] = useState<Detail | null>(null);
  const stateRef = useRef(learner.state);
  stateRef.current = learner.state;

  useEffect(() => {
    if (!w) {
      setDetail(null);
      return;
    }
    if (!learner.ready) {
      setDetail({ id: w, status: 'loading' });
      return;
    }
    let live = true;
    setDetail((current) => (current?.id === w && current.status === 'found' ? current : { id: w, status: 'loading' }));
    resolveWord({ content, lang, itemId: w, lexicon: words.lexicon, slang, state: stateRef.current })
      .then((view) => {
        if (live) setDetail(view ? { id: w, status: 'found', view } : { id: w, status: 'missing' });
      })
      .catch(() => {
        if (live) setDetail({ id: w, status: 'missing' });
      });
    return () => {
      live = false;
    };
  }, [w, learner.ready, content, lang, words.lexicon, slang]);

  // Opening a word is a lookup: remember it here, and tell the engine if it is one of the learner's words.
  const opened = useRef<string | null>(null);
  const { noteLookup, ready: wordsReady } = words;
  useEffect(() => {
    if (!detail || detail.status !== 'found') {
      if (!detail) opened.current = null;
      return;
    }
    if (!wordsReady || opened.current === detail.view.itemId) return;
    opened.current = detail.view.itemId;
    const { view } = detail;
    rememberLookup(lang, { itemId: view.itemId, headword: view.headword, rom: view.rom, gloss: view.glosses.slice(0, 2).join('; ') });
    void noteLookup(view.itemId);
  }, [detail, wordsReady, noteLookup, lang]);

  // On a phone the word replaces the list: start at its top and put focus on it. With two
  // columns the list keeps the focus; the word is only scrolled back into view if it had left.
  const foundId = detail?.status === 'found' ? detail.id : null;
  const detailRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!foundId) return;
    if (isDesk) {
      const top = detailRef.current?.getBoundingClientRect().top ?? 0;
      if (top < 0) detailRef.current?.scrollIntoView?.({ block: 'start' });
      return;
    }
    window.scrollTo?.(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, [foundId, isDesk]);

  /* ───────────── recent lookups (this device + the learner model) ───────────── */

  const recents = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ view: WordView; at: number }> = [];
    for (const recent of localRecents) {
      const core = words.lexicon.get(recent.itemId);
      const view = core ? viewFromLex(core) : viewFromSnapshot(recent.itemId, { text: recent.headword, rom: recent.rom, en: recent.gloss });
      seen.add(recent.itemId);
      out.push({ view, at: recent.at });
    }
    const items: ItemState[] = learner.state ? [...learner.state.items.values()] : [];
    for (const item of items) {
      if (seen.has(item.itemId) || (item.source !== 'lookup' && item.lookups === 0)) continue;
      const view = viewFromItem(item, words.lexicon);
      if (!view) continue;
      const lookedUpAt = (item as ItemState & { lookupAt?: number }).lookupAt ?? 0;
      out.push({ view, at: Math.max(lookedUpAt, item.source === 'lookup' ? item.introducedAt : 0) });
    }
    return out.sort((a, b) => b.at - a.at).slice(0, MAX_RECENTS);
  }, [localRecents, learner.state, words.lexicon]);

  /* ───────────── render ───────────── */

  const typed = text.trim();
  const showingWord = Boolean(w);
  const listSearch = searchOf(typed);

  const openFirst = () => {
    const first = search.hits[0];
    if (first && search.status === 'done') setParams(searchOf(typed, first.itemId));
  };

  const rows = (views: WordView[], notes?: (view: WordView) => string | null) => (
    <ul className="-mx-3 flex flex-col">
      {views.map((view) => (
        <li key={view.itemId}>
          <WordRow
            view={view}
            lang={lang}
            status={words.statusOf(view)}
            to={{ search: searchOf(typed, view.itemId) }}
            current={w === view.itemId}
            note={notes?.(view) ?? undefined}
          />
        </li>
      ))}
    </ul>
  );

  const list = typed ? (
    <section aria-label="Results">
      <p role="status" className="sr-only">
        {search.status === 'done' ? `${search.hits.length} ${search.hits.length === 1 ? 'result' : 'results'} for ${typed}` : search.status === 'searching' ? 'Searching' : ''}
      </p>
      {search.status === 'failed' ? (
        <Banner tone="offline" title="The dictionary could not be opened">
          Check your connection and try again. Words you have already looked up stay available.
        </Banner>
      ) : search.hits.length > 0 ? (
        <div className={cn('transition-opacity duration-150', search.status === 'searching' && 'opacity-60')}>
          {rows(search.hits, (view) => (view.askedForm ? `${view.askedForm} is a form of this word` : null))}
        </div>
      ) : search.status === 'searching' ? (
        <div className="flex flex-col gap-5 py-3" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i}>
              <Skeleton variant="block" className="h-5 w-32" />
              <Skeleton className="mt-2.5 w-52" />
            </div>
          ))}
        </div>
      ) : (
        <EmptyState title="Nothing found for that">
          Check the spelling, or try the word in its dictionary form. Searching in English covers the 5,000 most common words.
        </EmptyState>
      )}
    </section>
  ) : recents.length > 0 ? (
    <section aria-labelledby="recent-heading">
      <div className="flex items-center justify-between gap-3">
        <h2 id="recent-heading" className="eyebrow font-sans">
          Recent lookups
        </h2>
        {localRecents.length > 0 ? (
          <Button variant="ghost" size="sm" onClick={() => clearLookups(lang)}>
            Clear
          </Button>
        ) : null}
      </div>
      <div className="mt-1">{rows(recents.map((recent) => recent.view))}</div>
    </section>
  ) : (
    <EmptyState title="Look up any word" className="desk:hidden">
      Type in {info.name} or English. Words you add come back in what you read next, until they stick.
    </EmptyState>
  );

  return (
    <Page title="Dictionary" hideTitle={showingWord && !isDesk}>
      <div className="desk:grid desk:grid-cols-[minmax(0,23rem)_minmax(0,1fr)] desk:items-start desk:gap-10 wide:grid-cols-[minmax(0,25rem)_minmax(0,1fr)] wide:gap-14">
        <div className={cn('desk:sticky desk:top-6 desk:flex desk:max-h-[calc(100dvh-3rem)] desk:flex-col', showingWord && 'max-desk:hidden')}>
          <TextField
            wrapperClassName="shrink-0"
            ref={inputRef}
            label={`Search ${info.name} or English`}
            hideLabel
            type="search"
            placeholder={PLACEHOLDER[lang]}
            size="lg"
            value={text}
            onChange={(event) => onType(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                openFirst();
              }
            }}
            dir="auto"
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="search"
            className="[&::-webkit-search-cancel-button]:hidden"
            leading={<Search className="size-5" />}
            trailing={
              text ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    onType('');
                    inputRef.current?.focus();
                  }}
                  className="tap-area inline-flex size-8 items-center justify-center rounded-full text-muted hover:bg-sunken hover:text-ink"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              ) : null
            }
          />
          <div className="mt-5 desk:-mx-3 desk:min-h-0 desk:flex-1 desk:overflow-y-auto desk:overscroll-contain desk:px-3 desk:pb-2">
            {list}
            <Attribution lang={lang} className="mt-8" />
          </div>
        </div>

        <div ref={detailRef} className={cn('min-w-0 scroll-mt-6', !showingWord && 'max-desk:hidden')}>
          {showingWord ? (
            <>
              <Link
                to={{ search: listSearch }}
                className="tap-area -ms-2 mb-4 inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-sm font-medium text-primary-ink hover:bg-primary-soft desk:hidden"
              >
                <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                {typed ? `Results for “${typed}”` : 'Dictionary'}
              </Link>
              <div className="desk:rounded-xl desk:border desk:border-line desk:bg-surface desk:p-8 desk:shadow-sm">
                {detail?.status === 'found' ? (
                  <WordDetail view={detail.view} lang={lang} headingRef={headingRef} />
                ) : detail?.status === 'missing' ? (
                  <EmptyState
                    title="That word is not in the dictionary"
                    action={
                      <Link to={{ search: listSearch }} className="font-medium text-primary-ink underline decoration-1 underline-offset-4">
                        Back to the dictionary
                      </Link>
                    }
                  >
                    It may belong to another language, or the dictionary may not have loaded. Try searching for it.
                  </EmptyState>
                ) : (
                  <div role="status" aria-label="Loading the word">
                    <Skeleton variant="block" className="h-12 w-48" />
                    <Skeleton className="mt-4 w-32" />
                    <Skeleton lines={3} className="mt-8" />
                  </div>
                )}
              </div>
            </>
          ) : (
            <EmptyState title="Look up any word" className="hidden desk:flex desk:py-20">
              Type in {info.name} or English. Words you add come back in what you read next, until they stick.
            </EmptyState>
          )}
        </div>
      </div>
    </Page>
  );
}
