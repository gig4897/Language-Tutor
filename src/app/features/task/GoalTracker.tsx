/**
 * The goal and its steps. Quiet by design: a step fills in when the tutor confirms it, with a
 * polite announcement for screen readers, and nothing flashes or counts down.
 *
 * Some goals are one thing to do and have a single step. Then there is nothing to count: a
 * step that only repeats the goal is not listed under it (the goal carries the tick itself),
 * and "0 of 1" is never shown.
 */
import { Check } from 'lucide-react';
import { cn } from '@/ui';

export interface GoalTrackerProps {
  goal: string;
  criteria: readonly string[];
  met: readonly boolean[];
  /** 'steps' lists every step (briefing, conversation, debrief); 'pips' is one line of dots. */
  variant?: 'steps' | 'pips';
  /** Announce steps as they are met (only one tracker on screen should). */
  live?: boolean;
  className?: string;
}

export function StepMark({ met, className }: { met: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex size-5 shrink-0 items-center justify-center rounded-full border transition-[background-color,border-color] duration-200 ease-soft',
        met ? 'border-moss bg-moss text-on-moss' : 'border-line-strong bg-transparent',
        className,
      )}
    >
      {met ? <Check className="size-3.5" strokeWidth={3} /> : null}
    </span>
  );
}

const plain = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.!…]+$/, '')
    .toLowerCase();

/** The goal's only step is the goal itself, said again: there is nothing to list under it. */
export function isWholeGoal(goal: string, criteria: readonly string[]): boolean {
  return criteria.length === 1 && plain(criteria[0]!) === plain(goal);
}

export function GoalTracker({ goal, criteria, met, variant = 'steps', live = false, className }: GoalTrackerProps) {
  const done = criteria.filter((_, i) => met[i]).length;
  const lastMet = criteria.reduce<string | null>((found, step, i) => (met[i] ? step : found), null);
  const single = criteria.length === 1;
  if (isWholeGoal(goal, criteria)) {
    const reached = met[0] === true;
    return (
      <section aria-label="Your goal" data-single="true" className={cn('rounded-lg bg-sunken px-4 py-3.5', className)}>
        <div className="flex items-baseline justify-between gap-3">
          <p className="eyebrow">Your goal</p>
          {reached ? <p className="shrink-0 text-xs text-subtle">Done</p> : null}
        </div>
        <p className="mt-1.5 flex items-start gap-2.5 text-base text-ink" data-met={reached ? 'true' : 'false'}>
          <StepMark met={reached} className="mt-0.5" />
          <span>
            {goal}
            <span className="sr-only">{reached ? ' — done' : ' — not yet'}</span>
          </span>
        </p>
        {live ? (
          <p role="status" className="sr-only">
            {reached ? 'Goal reached.' : ''}
          </p>
        ) : null}
      </section>
    );
  }
  return (
    <section aria-label="Your goal" className={cn('rounded-lg bg-sunken px-4 py-3.5', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="eyebrow">Your goal</p>
        {/* One step is not a count: its own tick says all there is to say. */}
        {criteria.length > 1 ? (
          <p className="shrink-0 text-xs text-subtle tabular-nums">
            {done} of {criteria.length}
          </p>
        ) : single && done === 1 ? (
          <p className="shrink-0 text-xs text-subtle">Done</p>
        ) : null}
      </div>
      <p className="mt-1 text-base text-ink">{goal}</p>
      {variant === 'steps' ? (
        <ul className="mt-2.5 flex flex-col gap-1.5">
          {criteria.map((step, i) => (
            <li key={step} className="flex items-start gap-2.5 text-sm" data-met={met[i] ? 'true' : 'false'}>
              <StepMark met={met[i] === true} className="mt-px" />
              <span className={met[i] ? 'text-ink' : 'text-muted'}>
                {step}
                <span className="sr-only">{met[i] ? ' — done' : ' — not yet'}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-2 flex items-center gap-1.5" role="img" aria-label={single ? (done === 1 ? 'Done' : 'Not done yet') : `${done} of ${criteria.length} steps done`}>
          {criteria.map((step, i) => (
            <StepMark key={step} met={met[i] === true} />
          ))}
        </div>
      )}
      {live ? (
        <p role="status" className="sr-only">
          {lastMet && done > 0 ? (single ? `Done: ${lastMet}.` : `Step done: ${lastMet}. ${done} of ${criteria.length}.`) : ''}
        </p>
      ) : null}
    </section>
  );
}
