/**
 * The camera frame and the few controls that sit on it. The frame is dark in every theme
 * (the design system's `viewfinder` tokens), so its controls are drawn with `on-viewfinder`
 * rather than the page's ink — the regular secondary Button would be dark on dark here.
 */
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { Link } from 'react-router';
import type { To } from 'react-router';
import { cn } from '@/ui';

const CORNERS = [
  'start-4 top-4 border-s-2 border-t-2 rounded-ss-xl',
  'end-4 top-4 border-e-2 border-t-2 rounded-se-xl',
  'start-4 bottom-4 border-s-2 border-b-2 rounded-es-xl',
  'end-4 bottom-4 border-e-2 border-b-2 rounded-ee-xl',
] as const;

export function ViewfinderFrame({ children, className, corners = true, ref }: { children: ReactNode; className?: string; corners?: boolean; ref?: Ref<HTMLDivElement> }) {
  return (
    <div ref={ref} className={cn('relative isolate overflow-hidden rounded-2xl bg-viewfinder text-on-viewfinder', className)}>
      {children}
      {corners
        ? CORNERS.map((corner) => <span key={corner} aria-hidden="true" className={cn('pointer-events-none absolute z-10 size-8 border-on-viewfinder/70', corner)} />)
        : null}
    </div>
  );
}

const VF_BUTTON = {
  solid: 'bg-on-viewfinder text-viewfinder hover:bg-on-viewfinder/90',
  outline: 'border border-on-viewfinder/50 text-on-viewfinder hover:bg-on-viewfinder/10',
} as const;

const VF_BASE =
  'inline-flex min-h-11 max-w-full items-center justify-center gap-2 rounded-full px-5 py-1 text-center text-base leading-snug font-semibold transition-[background-color,transform] duration-150 ease-soft active:scale-[0.98] forced-colors:border';

export interface VfButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof VF_BUTTON;
  leading?: ReactNode;
}

/** A button for the dark frame: solid for the one main action, outline for the rest. */
export function VfButton({ variant = 'outline', leading, className, children, type = 'button', ...rest }: VfButtonProps) {
  return (
    <button type={type} className={cn(VF_BASE, VF_BUTTON[variant], className)} {...rest}>
      {leading ? (
        <span aria-hidden="true" className="-ms-0.5 inline-flex shrink-0">
          {leading}
        </span>
      ) : null}
      {children}
    </button>
  );
}

export function VfLink({ to, variant = 'outline', leading, className, children }: { to: To; variant?: keyof typeof VF_BUTTON; leading?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <Link to={to} className={cn(VF_BASE, VF_BUTTON[variant], className)}>
      {leading ? (
        <span aria-hidden="true" className="-ms-0.5 inline-flex shrink-0">
          {leading}
        </span>
      ) : null}
      {children}
    </Link>
  );
}

/** A round icon control on the frame (choose a photo, open the collection). */
export function VfIconButton({ label, icon, badge, className, ...rest }: { label: string; icon: ReactNode; badge?: number } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        'relative inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-viewfinder/60 text-on-viewfinder ring-1 ring-on-viewfinder/40 backdrop-blur-sm transition-[background-color,transform] duration-150 ease-soft hover:bg-viewfinder/80 active:scale-95',
        className,
      )}
      {...rest}
    >
      <span aria-hidden="true" className="inline-flex">
        {icon}
      </span>
      {badge ? (
        <span aria-hidden="true" className="absolute -end-1 -top-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-saffron px-1 text-xs font-semibold text-on-saffron">
          {badge > 99 ? '99+' : badge}
        </span>
      ) : null}
    </button>
  );
}

/** A centred message on the frame: an icon, a title, a sentence or two, and its actions. */
export function VfMessage({ icon, title, children, actions, footnote }: { icon?: ReactNode; title: string; children?: ReactNode; actions?: ReactNode; footnote?: ReactNode }) {
  return (
    <div className="absolute inset-0 z-20 flex flex-col items-center justify-center-safe overflow-y-auto px-5 py-12 text-center">
      {icon ? (
        <span aria-hidden="true" className="mb-3 inline-flex opacity-80">
          {icon}
        </span>
      ) : null}
      <h2 className="max-w-72 text-xl text-on-viewfinder">{title}</h2>
      {children ? <div className="mt-2 max-w-80 text-base text-on-viewfinder-muted">{children}</div> : null}
      {actions ? <div className="mt-5 flex flex-col items-stretch gap-2.5 sm:flex-row sm:items-center">{actions}</div> : null}
      {footnote ? <div className="mt-5 max-w-72 text-sm text-on-viewfinder-muted">{footnote}</div> : null}
    </div>
  );
}
