import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cn } from '../cn';
import { Spinner } from './Spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'tonal' | 'ghost' | 'caution';
export type ButtonSize = 'sm' | 'md' | 'lg';

const BASE =
  // A long label wraps (at 150 % text, on a small phone) rather than being cut off or pushed off the screen.
  'inline-flex max-w-full items-center justify-center gap-2 rounded-full py-1 text-center leading-snug font-semibold select-none ' +
  'transition-[background-color,border-color,color,transform,box-shadow] duration-150 ease-soft ' +
  'active:scale-[0.98] aria-disabled:active:scale-100 forced-colors:border ' +
  // Unavailable: quiet and still readable, rather than a faded version of the real thing.
  'data-disabled:border-transparent data-disabled:bg-sunken data-disabled:text-subtle data-disabled:hover:bg-sunken';

const SIZES: Record<ButtonSize, string> = {
  sm: 'min-h-9 px-3.5 text-sm tap-area',
  md: 'min-h-11 px-5 text-base',
  lg: 'min-h-13 px-7 text-lg',
};

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-on-primary hover:bg-primary-hover',
  secondary: 'border border-line-strong bg-transparent text-ink hover:bg-sunken',
  tonal: 'bg-primary-soft text-primary-ink hover:bg-[color-mix(in_oklab,var(--primary-soft),var(--primary)_14%)]',
  ghost: 'bg-transparent text-primary-ink hover:bg-primary-soft',
  caution: 'border border-terra bg-transparent text-terra-ink hover:bg-terra-soft',
};

/** Class string for anything that should look like a button (links, labels). */
export function buttonClasses(options: { variant?: ButtonVariant; size?: ButtonSize; fullWidth?: boolean } = {}): string {
  const { variant = 'primary', size = 'md', fullWidth = false } = options;
  return cn(BASE, SIZES[size], VARIANTS[variant], fullWidth && 'w-full');
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  /** Shows a spinner and blocks presses while keeping focus and width. */
  loading?: boolean;
  /** Icon before the label. */
  leading?: ReactNode;
  /** Icon after the label. */
  trailing?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

/**
 * The one button. One primary per screen; everything else is secondary, tonal or ghost.
 * Disabled buttons stay focusable (aria-disabled) so keyboard users can find out why.
 */
export function Button({
  variant = 'primary',
  size = 'md',
  fullWidth,
  loading = false,
  leading,
  trailing,
  disabled,
  className,
  children,
  onClick,
  type = 'button',
  ref,
  ...rest
}: ButtonProps) {
  const blocked = disabled || loading;
  return (
    <button
      ref={ref}
      type={type}
      className={cn(buttonClasses({ variant, size, fullWidth }), className)}
      aria-disabled={blocked || undefined}
      data-disabled={disabled || undefined}
      aria-busy={loading || undefined}
      onClick={(event) => {
        if (blocked) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
      {...rest}
    >
      {loading ? <Spinner size="sm" label="" /> : leading ? <span className="-ms-0.5 inline-flex shrink-0" aria-hidden="true">{leading}</span> : null}
      <span className="min-w-0">{children}</span>
      {trailing ? <span className="-me-0.5 inline-flex shrink-0" aria-hidden="true">{trailing}</span> : null}
      {loading ? <span className="sr-only">Working…</span> : null}
    </button>
  );
}
