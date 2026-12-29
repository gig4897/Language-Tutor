import type { ReactNode } from 'react';
import { cn } from '../cn';

export interface ProgressRingProps {
  /** 0..1 */
  value: number;
  /** Accessible name, e.g. "Progress through A1". */
  label: string;
  /** Diameter in rem. */
  size?: number;
  /** Stroke in px (SVG units of a 100-box are derived from it). */
  thickness?: number;
  tone?: 'primary' | 'moss' | 'saffron';
  /** Centre content (a number, a level). */
  children?: ReactNode;
  className?: string;
}

const TONE = { primary: 'var(--primary)', moss: 'var(--moss)', saffron: 'var(--saffron-mark)' } as const;

/** A ring of thread that fills clockwise from the top. */
export function ProgressRing({ value, label, size = 4, thickness = 6, tone = 'primary', children, className }: ProgressRingProps) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const r = 50 - thickness / 2;
  const circumference = 2 * Math.PI * r;
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
      className={cn('relative inline-flex shrink-0 items-center justify-center', className)}
      style={{ width: `${size}rem`, height: `${size}rem` }}
    >
      <svg viewBox="0 0 100 100" className="absolute inset-0 size-full -rotate-90" aria-hidden="true">
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--line)" strokeWidth={thickness} />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke={TONE[tone]}
          strokeWidth={thickness}
          strokeLinecap="round"
          strokeDasharray={`${circumference * clamped} ${circumference}`}
          className="transition-[stroke-dasharray] duration-500 ease-soft"
        />
      </svg>
      {children ? <span className="relative">{children}</span> : null}
    </span>
  );
}
