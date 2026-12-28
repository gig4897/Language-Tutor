import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Strand } from '@/contracts';
import { cn } from '../cn';
import { Skeleton } from '../primitives/Skeleton';
import { StrandIcon, STRAND_LABEL } from './StrandBalance';

export interface StreamProps {
  children: ReactNode;
  /** Accessible name of the list, e.g. "Today's learning". */
  label?: string;
  className?: string;
}

/**
 * The continuous learning stream: an ordered list of StreamCards joined by one thread.
 * There are no chapters and no "lesson complete" screens — finished cards fold down and the
 * next one simply follows.
 */
export function Stream({ children, label = 'Your learning stream', className }: StreamProps) {
  return (
    <ol aria-label={label} className={cn('stream', className)}>
      {children}
    </ol>
  );
}

export interface StreamCardProps {
  /** Why this, now — `ActivityPlan.reason` ("Balancing listening", "12 words due"). */
  reason?: string;
  /** What kind of thing it is: "Story", "Review", "Conversation". */
  kind?: string;
  strand?: Strand | null;
  /** `ActivityPlan.estMinutes`. */
  minutes?: number;
  title?: ReactNode;
  /** active: the one in front of the learner · done: folded to a line · upcoming: being prepared. */
  state?: 'active' | 'done' | 'upcoming';
  /** One line shown when folded (state="done"); defaults to the title. */
  summary?: ReactNode;
  children?: ReactNode;
  /** The action row. Put the single primary action last; it sits under the thumb on phones. */
  actions?: ReactNode;
  /** Heading level for the title, to fit the page outline. */
  headingLevel?: 2 | 3;
  className?: string;
}

/** The frame every activity appears in. */
export function StreamCard({
  reason,
  kind,
  strand,
  minutes,
  title,
  state = 'active',
  summary,
  children,
  actions,
  headingLevel = 2,
  className,
}: StreamCardProps) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';

  if (state === 'done') {
    return (
      <li className="stream-item" data-state="done">
        <span className="stream-node" aria-hidden="true" />
        <div className={cn('flex min-h-11 items-baseline gap-2.5 py-3 text-sm text-muted', className)}>
          <Check className="size-4 shrink-0 translate-y-0.5 text-moss-ink" aria-hidden="true" strokeWidth={2.5} />
          <span className="sr-only">Done: </span>
          {kind ? <span className="shrink-0 font-semibold text-ink">{kind}</span> : null}
          <span className="min-w-0 flex-1">{summary ?? title}</span>
          {minutes !== undefined ? <span className="shrink-0 tabular-nums">{minutes} min</span> : null}
        </div>
      </li>
    );
  }

  const meta =
    kind || minutes !== undefined ? (
      <p className="eyebrow flex items-center gap-2">
        {strand ? (
          <span className="inline-flex text-primary-ink">
            <StrandIcon strand={strand} />
            <span className="sr-only">{STRAND_LABEL[strand].name}: </span>
          </span>
        ) : null}
        {kind ? <span className="text-ink">{kind}</span> : null}
        {minutes !== undefined ? <span className="ms-auto shrink-0">{minutes} min</span> : null}
      </p>
    ) : null;
  const why = reason ? <p className="mt-1 text-sm text-muted">{reason}</p> : null;

  if (state === 'upcoming') {
    return (
      <li className="stream-item" data-state="upcoming" aria-busy={children ? undefined : true}>
        <span className="stream-node" aria-hidden="true" />
        <div className={cn('rounded-xl border border-dashed border-line-strong p-5', className)}>
          {meta}
          {title ? <Heading className="mt-1.5 text-lg text-muted">{title}</Heading> : null}
          {why}
          <div className="mt-3">{children ?? <Skeleton lines={2} />}</div>
          {children ? null : <span className="sr-only">Preparing what comes next…</span>}
        </div>
      </li>
    );
  }

  return (
    <li className="stream-item" data-state="active">
      <span className="stream-node" aria-hidden="true" />
      <article className={cn('rounded-xl border border-line bg-surface shadow-sm hc:border-line-strong', className)}>
        <div className="p-5 desk:p-7">
          {meta}
          {title ? <Heading className="mt-2 text-xl text-ink">{title}</Heading> : null}
          {why}
          {children ? <div className={cn(title || kind || reason ? 'mt-5' : undefined)}>{children}</div> : null}
        </div>
        {actions ? (
          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line px-5 py-4 desk:px-7 [&>:last-child]:max-desk:flex-1 [&>:only-child]:w-full desk:[&>:only-child]:w-auto">
            {actions}
          </div>
        ) : null}
      </article>
    </li>
  );
}
