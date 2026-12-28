/**
 * The end of a checkpoint. No grades, no "you scored": it says the estimate is more precise
 * and shows the range before and after (PLAN §4 — honest, not demoralising).
 */
import { ArrowRight } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Button, Spinner } from '@/ui';
import { ActionRow } from '../task/shared/ActionRow';
import type { ScoreRange, Sharpening } from './scoring';

export interface ResultProps {
  before: ScoreRange;
  /** undefined while it is being worked out; null if it could not be. */
  after: ScoreRange | null | undefined;
  change: Sharpening;
  /** The open answer is still being read by the model. */
  grading: boolean;
  /** Too few answers for the check to count. */
  tooFew: boolean;
  onContinue: () => void;
}

const HEADING: Record<Sharpening, string> = {
  sharper: 'Your score is now more precise',
  updated: 'Your score has been brought up to date',
  unchanged: 'That is recorded',
};

const round = (value: number): number => Math.round(value);

export function Result({ before, after, change, grading, tooFew, onContinue }: ResultProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const ready = after !== undefined;
  useEffect(() => {
    if (ready) heading.current?.focus();
  }, [ready]);

  if (!ready) {
    return (
      <div className="flex flex-col gap-4" data-testid="result-pending">
        <p className="flex items-center gap-3 text-muted" role="status">
          <Spinner size="sm" label="" />
          {grading ? 'Your model is reading your answer. This can take a little while.' : 'Working it out…'}
        </p>
        {grading ? (
          <Button variant="ghost" size="sm" className="self-start" onClick={onContinue}>
            Carry on without waiting
          </Button>
        ) : null}
      </div>
    );
  }

  // A lower estimate is said plainly, and for what it is: a correction, not a loss.
  const down = !tooFew && after !== null && after !== undefined && before.score - after.score >= 5;

  return (
    <section className="flex flex-col gap-5" aria-label="After the check" data-testid="result" data-change={tooFew ? 'too-few' : change}>
      <div>
        <h3 ref={heading} tabIndex={-1} className="display text-2xl text-ink focus:outline-none">
          {tooFew ? 'Not enough answers this time' : HEADING[change]}
        </h3>
        <p className="mt-2 text-base text-muted">
          {tooFew
            ? 'The check needs a few more answers before it can sharpen your score. It will come round again.'
            : change === 'unchanged'
              ? 'Your answers are saved and your score takes them into account.'
              : change === 'sharper'
                ? 'The number is an estimate with a range around it. Evidence like this narrows the range; time spent never does.'
                : 'The number is an estimate with a range around it. It moves on evidence like this, never on time spent.'}
        </p>
        {down ? (
          <p className="mt-2 text-base text-muted" data-testid="moved-down">
            The estimate has come down. That is the number being corrected by better evidence — nothing you know has been lost.
          </p>
        ) : null}
      </div>

      {after && !tooFew ? <RangeCompare before={before} after={after} /> : null}

      <ActionRow>
        <Button trailing={<ArrowRight className="size-5" />} onClick={onContinue}>
          Continue
        </Button>
      </ActionRow>
    </section>
  );
}

/** Two bands on one scale: where the estimate could have been, and where it could be now. */
export function RangeCompare({ before, after }: { before: ScoreRange; after: ScoreRange }) {
  const low = Math.min(before.lo, after.lo);
  const high = Math.max(before.hi, after.hi);
  const pad = Math.max(8, (high - low) * 0.18);
  const from = Math.max(0, low - pad);
  const to = Math.min(600, high + pad);
  const span = Math.max(1, to - from);
  const at = (value: number) => `${((value - from) / span) * 100}%`;
  const rows = [
    { label: 'Before', range: before, bar: 'bg-line-strong', dot: 'bg-muted' },
    { label: 'Now', range: after, bar: 'bg-thread', dot: 'bg-primary' },
  ] as const;
  return (
    <div className="rounded-lg bg-sunken p-4" data-testid="range-compare">
      <dl className="flex flex-col gap-3.5">
        {rows.map(({ label, range, bar, dot }) => (
          <div key={label} className="grid grid-cols-[4rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1">
            <dt className={label === 'Now' ? 'text-sm font-semibold text-ink' : 'text-sm text-muted'}>{label}</dt>
            <dd className={label === 'Now' ? 'text-sm font-semibold text-ink tabular-nums' : 'text-sm text-muted tabular-nums'}>
              {round(range.lo)}–{round(range.hi)}
              <span className="sr-only">, most likely {round(range.score)}</span>
            </dd>
            <div className="relative col-span-2 h-2.5 rounded-full bg-surface" aria-hidden="true">
              <div className={`absolute inset-y-0 rounded-full ${bar}`} style={{ left: at(range.lo), width: `${((range.hi - range.lo) / span) * 100}%` }} />
              <div className={`absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface ${dot}`} style={{ left: at(range.score) }} />
            </div>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-subtle">The dot is the most likely value; the band is the range it could be in. 100 points span one level.</p>
    </div>
  );
}
