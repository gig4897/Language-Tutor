import type { Cefr } from '@/contracts';
import { cn } from '../cn';

export type Level = Cefr | 'pre-A1';

export const LEVEL_NAME: Record<Level, string> = {
  'pre-A1': 'Starting out',
  A1: 'Beginner',
  A2: 'Elementary',
  B1: 'Intermediate',
  B2: 'Upper intermediate',
  C1: 'Advanced',
  C2: 'Mastery',
};

export interface LevelBadgeProps {
  level: Level;
  /** Progress 0..1 through this level — drawn as a short thread under the label. */
  progress?: number;
  /** Show the plain-English name next to the code ("A2 · Elementary"). */
  showName?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

/** CEFR level, as information — not a rank. */
export function LevelBadge({ level, progress, showName = false, size = 'md', className }: LevelBadgeProps) {
  const code = level === 'pre-A1' ? 'Pre-A1' : level;
  const pct = progress === undefined ? undefined : Math.round(Math.max(0, Math.min(1, progress)) * 100);
  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 items-center gap-1.5 overflow-hidden rounded-full border border-line-strong bg-surface font-semibold whitespace-nowrap text-ink',
        size === 'sm' ? 'h-6 px-2.5 text-xs' : 'h-8 px-3 text-sm',
        className,
      )}
    >
      <span className="sr-only">Level </span>
      <span className="tracking-wide">{code}</span>
      {showName ? <span className="font-medium text-muted">· {LEVEL_NAME[level]}</span> : <span className="sr-only">, {LEVEL_NAME[level]}</span>}
      {pct !== undefined ? (
        <>
          <span className="sr-only">, {pct}% of the way to the next level</span>
          <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 bg-line">
            <span className="block h-full rounded-full bg-thread" style={{ width: `${pct}%` }} />
          </span>
        </>
      ) : null}
    </span>
  );
}
