import { ScanText, Shapes } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import type { ItemState, LangCode } from '@/contracts';
import { Button, cn, hasRomanization, langAttrs, romanAttrs } from '@/ui';
import { useLearner } from '../../state/learner';
import { viewFromItem } from '../words/model';
import type { WordView } from '../words/model';
import { timeAgo } from '../words/time';
import { useWords } from '../words/useWords';
import { WordStatusTag } from '../words/WordParts';

export interface LensWord {
  view: WordView;
  item: ItemState;
}

/** Words the learner kept from the camera, newest first — straight from the learner model. */
export function useLensWords(): LensWord[] {
  const { state } = useLearner();
  const { lexicon } = useWords();
  return useMemo(() => {
    if (!state) return [];
    const out: LensWord[] = [];
    for (const item of state.items.values()) {
      if (item.source !== 'lens-text' && item.source !== 'lens-object') continue;
      const view = viewFromItem(item, lexicon);
      if (view) out.push({ view, item });
    }
    return out.sort((a, b) => b.item.introducedAt - a.item.introducedAt || (a.item.itemId < b.item.itemId ? -1 : 1));
  }, [state, lexicon]);
}

const FIRST_PAGE = 8;

/**
 * "From your lens": the words collected with the camera. No points, no counters to chase —
 * just the things the learner pointed at, each one a way back into the dictionary.
 */
export function LensHistory({ words: lensWords, lang, className }: { words: LensWord[]; lang: LangCode; className?: string }) {
  const words = useWords();
  const [all, setAll] = useState(false);
  const now = Date.now();
  const shown = all ? lensWords : lensWords.slice(0, FIRST_PAGE);
  const withRom = hasRomanization(lang);

  if (lensWords.length === 0) {
    return <p className={cn('text-sm text-muted', className)}>Words you keep from the camera collect here, and come back in what you read.</p>;
  }
  return (
    <div className={className}>
      <ul className="flex flex-col">
        {shown.map(({ view, item }) => (
          <li key={view.itemId}>
            <Link
              to={`/dictionary?w=${encodeURIComponent(view.itemId)}`}
              className="group -mx-2 flex min-h-14 items-center gap-3 rounded-lg px-2 py-2 transition-colors duration-150 hover:bg-sunken"
            >
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-saffron-soft text-saffron-ink" aria-hidden="true">
                {view.emoji ? <span className="text-lg leading-none">{view.emoji}</span> : item.source === 'lens-object' ? <Shapes className="size-4" /> : <ScanText className="size-4" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="tl tl-sm !leading-snug font-medium" {...langAttrs(lang)}>
                    {view.headword}
                  </span>
                  {withRom && view.rom ? (
                    <span className="text-sm text-muted" {...romanAttrs(lang)}>
                      {view.rom}
                    </span>
                  ) : null}
                </span>
                <span className="block truncate text-sm text-muted">
                  {view.glosses[0] ?? '—'}
                  <span className="text-subtle">
                    {' '}
                    · {item.source === 'lens-object' ? 'named' : 'read'} {timeAgo(item.introducedAt, now)}
                  </span>
                </span>
              </span>
              <WordStatusTag status={words.statusOf(view)} />
            </Link>
          </li>
        ))}
      </ul>
      {lensWords.length > FIRST_PAGE ? (
        <Button variant="ghost" size="sm" className="mt-2" onClick={() => setAll((value) => !value)}>
          {all ? 'Show fewer' : `Show all ${lensWords.length}`}
        </Button>
      ) : null}
    </div>
  );
}
