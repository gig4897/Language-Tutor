import { useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { cn } from '../cn';

export interface SegmentOption<T extends string | number> {
  value: T;
  label: string;
  /** Optional icon shown before the label. */
  icon?: ReactNode;
  /** Longer accessible name if the visible label is terse ("A" → "Small text"). */
  ariaLabel?: string;
}

export interface SegmentedControlProps<T extends string | number> {
  /** Names the group for assistive tech. */
  label: string;
  options: ReadonlyArray<SegmentOption<T>>;
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  className?: string;
}

/**
 * A small set of mutually exclusive choices (2–5), all visible at once. Behaves as a radio group:
 * one tab stop, arrow keys change the selection.
 */
export function SegmentedControl<T extends string | number>({
  label,
  options,
  value,
  onChange,
  size = 'md',
  fullWidth = false,
  className,
}: SegmentedControlProps<T>) {
  const ref = useRef<HTMLDivElement>(null);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = options.findIndex((option) => option.value === value);
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
    let next = index;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = index + (rtl && event.key === 'ArrowRight' ? -1 : 1);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = index + (rtl && event.key === 'ArrowLeft' ? 1 : -1);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = options.length - 1;
    else return;
    event.preventDefault();
    const option = options[(next + options.length) % options.length];
    if (!option) return;
    onChange(option.value);
    const buttons = ref.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    buttons?.[(next + options.length) % options.length]?.focus();
  };
  return (
    <div
      ref={ref}
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn('inline-flex rounded-full bg-sunken p-1 hc:border hc:border-line-strong', fullWidth && 'flex w-full', className)}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={option.ariaLabel}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 rounded-full px-3.5 font-medium transition-[background-color,color,box-shadow] duration-150 ease-soft',
              size === 'sm' ? 'tap-area min-h-9 text-sm' : 'min-h-11 text-sm',
              // Share the width in proportion to the labels, so none is cut short while another has room.
              fullWidth && 'min-w-0 flex-auto',
              selected ? 'bg-raised text-ink shadow-sm hc:bg-ink hc:text-inverse forced-colors:border' : 'text-muted hover:text-ink',
            )}
          >
            {option.icon ? <span aria-hidden="true" className="inline-flex shrink-0">{option.icon}</span> : null}
            <span className="truncate">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
