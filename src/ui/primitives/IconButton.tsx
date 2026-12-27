import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cn } from '../cn';
import { Spinner } from './Spinner';
import { Tooltip } from './Tooltip';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'> {
  /** Required accessible name, also shown as the tooltip. */
  label: string;
  icon: ReactNode;
  variant?: 'ghost' | 'tonal' | 'primary' | 'secondary';
  /** sm is 36 px on screen but keeps a 44 px touch area. */
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  /** Set false where a visible label already sits beside the button. */
  tooltip?: boolean;
  tooltipAlign?: 'center' | 'start' | 'end';
  tooltipPlacement?: 'top' | 'bottom';
  ref?: Ref<HTMLButtonElement>;
}

const SIZES = { sm: 'size-9 tap-area', md: 'size-11', lg: 'size-14' } as const;
const VARIANTS = {
  ghost: 'text-ink hover:bg-sunken',
  tonal: 'bg-primary-soft text-primary-ink hover:bg-[color-mix(in_oklab,var(--primary-soft),var(--primary)_14%)]',
  primary: 'bg-primary text-on-primary hover:bg-primary-hover',
  secondary: 'border border-line-strong text-ink hover:bg-sunken',
} as const;

/** A round, icon-only button. Always has a name. */
export function IconButton({
  label,
  icon,
  variant = 'ghost',
  size = 'md',
  loading = false,
  tooltip = true,
  tooltipAlign = 'center',
  tooltipPlacement = 'top',
  disabled,
  className,
  onClick,
  type = 'button',
  ref,
  ...rest
}: IconButtonProps) {
  const blocked = disabled || loading;
  const button = (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      aria-disabled={blocked || undefined}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full transition-[background-color,color,transform] duration-150 ease-soft',
        'active:scale-95 aria-disabled:opacity-55 aria-disabled:active:scale-100 forced-colors:border',
        SIZES[size],
        VARIANTS[variant],
        className,
      )}
      onClick={(event) => {
        if (blocked) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
      {...rest}
    >
      <span aria-hidden="true" className="inline-flex">
        {loading ? <Spinner size="sm" label="" /> : icon}
      </span>
    </button>
  );
  if (!tooltip) return button;
  return (
    <Tooltip content={label} role="label" align={tooltipAlign} placement={tooltipPlacement}>
      {button}
    </Tooltip>
  );
}
