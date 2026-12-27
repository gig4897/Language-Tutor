import { CircleCheck, Info, PencilLine, Sparkles, WifiOff, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../cn';

export type BannerTone = 'info' | 'new' | 'success' | 'correction' | 'offline';

export interface BannerProps {
  tone?: BannerTone;
  title?: string;
  children?: ReactNode;
  /** One action at most (a Button size="sm"). */
  action?: ReactNode;
  onDismiss?: () => void;
  icon?: ReactNode;
  /** Announce politely when it appears. */
  live?: boolean;
  className?: string;
}

const TONES: Record<BannerTone, { box: string; icon: string; glyph: ReactNode }> = {
  info: { box: 'bg-primary-soft border-transparent', icon: 'text-primary-ink', glyph: <Info className="size-5" /> },
  new: { box: 'bg-saffron-soft border-transparent', icon: 'text-saffron-ink', glyph: <Sparkles className="size-5" /> },
  success: { box: 'bg-moss-soft border-transparent', icon: 'text-moss-ink', glyph: <CircleCheck className="size-5" /> },
  correction: { box: 'bg-terra-soft border-transparent', icon: 'text-terra-ink', glyph: <PencilLine className="size-5" /> },
  offline: { box: 'bg-sunken border-line', icon: 'text-muted', glyph: <WifiOff className="size-5" /> },
};

/**
 * An inline message that sits in the page flow. Tone carries meaning together with the icon
 * and the words — never colour alone. "correction" is terracotta: informative, not an alarm.
 */
export function Banner({ tone = 'info', title, children, action, onDismiss, icon, live = false, className }: BannerProps) {
  const t = TONES[tone];
  return (
    <div
      role={live ? 'status' : undefined}
      className={cn('flex items-start gap-3 rounded-lg border p-4 text-ink hc:border-line-strong forced-colors:border', t.box, className)}
    >
      <span className={cn('mt-0.5 shrink-0', t.icon)} aria-hidden="true">
        {icon ?? t.glyph}
      </span>
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className={cn('text-sm text-ink', title && 'mt-0.5')}>{children}</div> : null}
        {action ? <div className="mt-3">{action}</div> : null}
      </div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="tap-area -m-1.5 inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted hover:bg-[color-mix(in_oklab,var(--ink)_8%,transparent)]"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
