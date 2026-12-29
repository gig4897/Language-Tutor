import { cn } from '../cn';

export interface SkeletonProps {
  variant?: 'text' | 'block' | 'circle';
  /** For text: how many lines to draw (the last one is shorter). */
  lines?: number;
  className?: string;
}

/** A placeholder while content loads. Hidden from assistive tech — pair with a live "Loading" message. */
export function Skeleton({ variant = 'text', lines = 1, className }: SkeletonProps) {
  if (variant === 'text') {
    return (
      <span aria-hidden="true" className={cn('flex flex-col gap-2.5', className)}>
        {Array.from({ length: lines }, (_, i) => (
          <span key={i} className="ui-skeleton h-3.5 rounded-full" style={{ width: i === lines - 1 && lines > 1 ? '62%' : '100%' }} />
        ))}
      </span>
    );
  }
  return <span aria-hidden="true" className={cn('ui-skeleton block', variant === 'circle' ? 'rounded-full' : 'rounded-lg', className)} />;
}
