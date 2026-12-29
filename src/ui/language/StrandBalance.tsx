import { BookOpen, MessageCircle, PencilLine, Zap } from 'lucide-react';
import type { ReactNode } from 'react';
import { STRANDS } from '@/contracts/learner';
import type { Strand, StrandBalance as StrandBalanceData } from '@/contracts';
import { cn } from '../cn';
import { Tag } from '../primitives/Chip';

export const STRAND_LABEL: Record<Strand, { name: string; short: string; what: string }> = {
  input: { name: 'Listening & reading', short: 'Input', what: 'Understanding things made for you' },
  output: { name: 'Speaking & writing', short: 'Output', what: 'Getting your own meaning across' },
  language: { name: 'Focused study', short: 'Study', what: 'Words, sounds, script and patterns' },
  fluency: { name: 'Fluency practice', short: 'Fluency', what: 'Going faster with what you know' },
};

const STRAND_ICON: Record<Strand, ReactNode> = {
  input: <BookOpen className="size-4" />,
  output: <MessageCircle className="size-4" />,
  language: <PencilLine className="size-4" />,
  fluency: <Zap className="size-4" />,
};

/** Icon for a strand, for reason lines and stream cards. */
export function StrandIcon({ strand }: { strand: Strand }) {
  return <span aria-hidden="true" className="inline-flex">{STRAND_ICON[strand]}</span>;
}

export interface StrandBalanceProps {
  balance: StrandBalanceData;
  /** 'rows' (default) spells each strand out; 'compact' is four small meters side by side. */
  variant?: 'rows' | 'compact';
  className?: string;
}

/** Used when the engine does not say otherwise: a quarter of the time each. */
const DEFAULT_TARGET = 0.25;
/** "About right" is the target give or take ten points (product rule 1). */
const TOLERANCE = 0.1;

const pct = (share: number) => Math.round(share * 100);

/** The aim for one strand right now. It varies: focused study may be 40 % in the first hours. */
export function strandTarget(balance: StrandBalanceData, strand: Strand): number {
  const target = balance.target?.[strand];
  return typeof target === 'number' && target > 0 && target < 1 ? target : DEFAULT_TARGET;
}

/**
 * The four strands as a quiet balance — not a pie chart and not a score. Each meter runs from
 * nothing to twice that strand's own aim, so the aim (`balance.target`) is the centre mark and
 * "balanced" looks centred, whatever the aim is; the shaded zone is "about right".
 * Nothing turns red: the strand that most needs time is simply what the stream serves next.
 */
export function StrandBalance({ balance, variant = 'rows', className }: StrandBalanceProps) {
  const total = STRANDS.reduce((sum, strand) => sum + (balance.ms[strand] ?? 0), 0);
  if (total <= 0) {
    return <p className={cn('text-sm text-muted', className)}>No study time yet this week. The balance fills in as you go.</p>;
  }
  const aim = (strand: Strand) => (
    <span className="sr-only">
      {' '}
      of this week's time; the aim is about {pct(strandTarget(balance, strand))}%
    </span>
  );

  if (variant === 'compact') {
    return (
      <ul className={cn('grid grid-cols-4 gap-2.5', className)}>
        {STRANDS.map((strand) => {
          const share = balance.share[strand] ?? 0;
          return (
            <li key={strand} className="min-w-0">
              <Meter share={share} target={strandTarget(balance, strand)} />
              <span className="mt-1.5 block text-xs font-medium text-ink">{STRAND_LABEL[strand].short}</span>
              <span className="block text-xs text-muted">
                {pct(share)}%{aim(strand)}
                {balance.mostNeeded === strand ? <span className="sr-only">. Coming up next.</span> : null}
              </span>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <ul className={cn('flex flex-col gap-4', className)}>
      {STRANDS.map((strand) => {
        const share = balance.share[strand] ?? 0;
        const next = balance.mostNeeded === strand;
        return (
          <li key={strand}>
            <div className="mb-1.5 flex items-center gap-2">
              <span className="text-muted">
                <StrandIcon strand={strand} />
              </span>
              <span className="min-w-0 flex-1 text-sm font-medium text-ink">{STRAND_LABEL[strand].name}</span>
              {next ? <Tag tone="new">next up</Tag> : null}
              <span className="w-10 text-end text-sm text-muted tabular-nums">
                {pct(share)}%{aim(strand)}
              </span>
            </div>
            <Meter share={share} target={strandTarget(balance, strand)} />
          </li>
        );
      })}
    </ul>
  );
}

function Meter({ share, target }: { share: number; target: number }) {
  const scaleMax = target * 2; // the aim sits in the middle
  const fill = Math.max(0, Math.min(1, share / scaleMax));
  const zoneStart = (Math.max(0, target - TOLERANCE) / scaleMax) * 100;
  const zoneEnd = (Math.min(scaleMax, target + TOLERANCE) / scaleMax) * 100;
  return (
    <span aria-hidden="true" data-target={pct(target)} className="relative block h-2 rounded-full bg-sunken hc:border hc:border-line-strong">
      {/* the "about right" zone: the aim give or take ten points */}
      <span className="absolute inset-y-0 rounded-full bg-line" style={{ left: `${zoneStart}%`, width: `${zoneEnd - zoneStart}%` }} />
      <span className="absolute inset-y-0 left-0 rounded-full bg-thread" style={{ width: `${Math.max(fill * 100, 2)}%` }} />
      {/* the centre mark: this strand's aim */}
      <span className="absolute -inset-y-1 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-ink" />
    </span>
  );
}
