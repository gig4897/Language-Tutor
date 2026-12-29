/**
 * Small presentational pieces for showing a word, shared by the dictionary and the lens.
 * Built from the design system's tokens and components; nothing here talks to a service.
 */
import { BookmarkCheck, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { To } from 'react-router';
import type { ItemState, LangCode } from '@/contracts';
import { cn, hasRomanization, langAttrs, romanAttrs, RegisterTag, Tag, VarietyTag } from '@/ui';
import { groupTags, posLabel } from './model';
import type { WordView } from './model';
import { describeHistory } from './status';
import type { WordStatus } from './status';

/** new · learning · known, as a tag. Renders nothing for a word that is not in the learner's words. */
export function WordStatusTag({ status, className }: { status: WordStatus; className?: string }) {
  if (!status.label) return null;
  return (
    <Tag tone={status.tone} srPrefix="Your progress" className={className}>
      {status.label}
    </Tag>
  );
}

/** Register and variety labels from a word's tags — shown on anything that is not plain neutral speech. */
export function WordTags({ view, className }: { view: Pick<WordView, 'tags' | 'slang'>; className?: string }) {
  const groups = groupTags(view.tags);
  const registers = view.slang && !groups.registers.includes(view.slang.register) ? [...groups.registers, view.slang.register] : groups.registers;
  if (registers.length + groups.varieties.length + groups.other.length === 0) return null;
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-1.5', className)}>
      {groups.varieties.map((variety) => (
        <VarietyTag key={variety} variety={variety} />
      ))}
      {registers.map((register) => (
        <RegisterTag key={register} register={register} />
      ))}
      {groups.other.map((label) => (
        <Tag key={label} tone="outline">
          {label}
        </Tag>
      ))}
    </span>
  );
}

export interface WordRowProps {
  view: WordView;
  lang: LangCode;
  status: WordStatus;
  /** Where the row leads (the word's detail). */
  to: To;
  /** Marks the row whose detail is open beside the list. */
  current?: boolean;
  /** A line under the meaning, e.g. "sauce is a form of this word". */
  note?: ReactNode;
  onOpen?: () => void;
  className?: string;
}

/** One word in a list: headword in its own script, how it is read, what it means, where it stands. */
export function WordRow({ view, lang, status, to, current = false, note, onOpen, className }: WordRowProps) {
  const pos = posLabel(view.pos);
  const meaning = view.glosses.slice(0, 3).join('; ');
  const reading = hasRomanization(lang) ? view.rom : undefined;
  return (
    <Link
      to={to}
      onClick={onOpen}
      aria-current={current ? 'true' : undefined}
      className={cn(
        'group flex min-h-16 items-center gap-3 rounded-lg px-3 py-2.5 transition-colors duration-150 ease-soft',
        current ? 'bg-sunken' : 'hover:bg-sunken',
        className,
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <span className="tl tl-sm !leading-snug font-medium" {...langAttrs(lang)}>
            {view.headword}
          </span>
          {reading ? (
            <span className="text-sm text-muted" {...romanAttrs(lang)}>
              {reading}
            </span>
          ) : null}
          {view.slang ? <RegisterTag register={view.slang.register} /> : null}
        </span>
        <span className="mt-0.5 block text-sm text-muted">
          {pos ? <span className="text-subtle">{pos} · </span> : null}
          {meaning || 'No meaning stored for this word'}
        </span>
        {note ? <span className="mt-0.5 block text-xs text-subtle">{note}</span> : null}
      </span>
      <WordStatusTag status={status} />
      {view.emoji ? (
        <span aria-hidden="true" className="shrink-0 text-2xl leading-none">
          {view.emoji}
        </span>
      ) : null}
      <ChevronRight className="size-4 shrink-0 text-subtle rtl:rotate-180" aria-hidden="true" />
    </Link>
  );
}

/** The learner's own history with a word: where it stands and the facts behind that. */
export function WordHistoryBlock({ item, now, lead = 'In your words.', className }: { item: ItemState; now: number; lead?: string; className?: string }) {
  const history = describeHistory(item, now);
  return (
    <div className={className}>
      <p className="flex items-start gap-2 font-medium text-ink">
        <BookmarkCheck className="mt-0.5 size-5 shrink-0 text-moss-ink" aria-hidden="true" />
        <span>
          {lead} <span className="font-normal text-muted">{history.headline}</span>
        </span>
      </p>
      <ul className="mt-2 flex flex-col gap-1 ps-7 text-sm text-muted">
        {history.facts.map((fact) => (
          <li key={fact}>{fact}</li>
        ))}
      </ul>
    </div>
  );
}
