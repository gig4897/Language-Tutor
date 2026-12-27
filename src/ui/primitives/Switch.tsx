import { Check } from 'lucide-react';
import { useId } from 'react';
import type { ReactNode } from 'react';
import { cn } from '../cn';

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  /** One line explaining what turning it on does. */
  description?: ReactNode;
  disabled?: boolean;
  className?: string;
}

/** An on/off setting that takes effect immediately. The whole row is the target. */
export function Switch({ checked, onChange, label, description, disabled = false, className }: SwitchProps) {
  const id = useId();
  return (
    <label htmlFor={id} className={cn('flex min-h-11 cursor-pointer items-center gap-4 py-2', disabled && 'cursor-not-allowed opacity-55', className)}>
      <span className="min-w-0 flex-1">
        <span id={`${id}-label`} className="block font-medium text-ink">
          {label}
        </span>
        {description ? (
          <span id={`${id}-desc`} className="mt-0.5 block text-sm text-muted">
            {description}
          </span>
        ) : null}
      </span>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={description ? `${id}-desc` : undefined}
        aria-disabled={disabled || undefined}
        onClick={() => {
          if (!disabled) onChange(!checked);
        }}
        className={cn(
          'relative inline-flex h-8 w-13 shrink-0 items-center rounded-full border transition-colors duration-150 ease-soft',
          checked ? 'border-primary bg-primary' : 'border-line-strong bg-sunken',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'absolute start-0.5 inline-flex size-6.5 items-center justify-center rounded-full shadow-sm transition-transform duration-150 ease-soft',
            checked ? 'translate-x-5 bg-on-primary text-primary rtl:-translate-x-5' : 'translate-x-0 bg-line-strong text-transparent',
          )}
        >
          <Check className="size-4" strokeWidth={3} />
        </span>
      </button>
    </label>
  );
}
