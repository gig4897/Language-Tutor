import type { ReactNode } from 'react';
import { cn } from '../cn';

export interface EmptyStateProps {
  title: string;
  children?: ReactNode;
  /** An icon; if omitted, a loose end of thread is drawn. */
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
}

/** Shown where there is nothing yet. Says what will appear here and offers the one useful next step. */
export function EmptyState({ title, children, icon, action, className }: EmptyStateProps) {
  return (
    <div className={cn('mx-auto flex max-w-sm flex-col items-center px-4 py-10 text-center', className)}>
      <div className="mb-5 text-primary" aria-hidden="true">
        {icon ?? (
          <svg width="96" height="48" viewBox="0 0 96 48" fill="none">
            <path
              d="M4 34c14 0 14-20 28-20s10 22 24 22 12-26 22-26c6 0 10 4 14 9"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <circle cx="92" cy="19" r="3.5" fill="var(--saffron)" />
          </svg>
        )}
      </div>
      <h3 className="text-xl text-ink">{title}</h3>
      {children ? <div className="mt-2 text-muted">{children}</div> : null}
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}
