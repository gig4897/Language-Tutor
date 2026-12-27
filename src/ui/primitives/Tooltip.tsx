import { cloneElement, isValidElement, useEffect, useId, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { cn } from '../cn';

export interface TooltipProps {
  /** Short plain text. Tooltips never hold anything the screen needs — only a name or hint. */
  content: string;
  children: ReactNode;
  placement?: 'top' | 'bottom';
  /** Which edge of the trigger the bubble lines up with. Use 'end' near the right screen edge. */
  align?: 'center' | 'start' | 'end';
  /**
   * 'description' links the text with aria-describedby (default).
   * 'label' hides it from assistive tech — use when the trigger already has the same aria-label.
   */
  role?: 'description' | 'label';
  className?: string;
}

/**
 * Hover (after a short delay) and keyboard-focus tooltip. Escape dismisses it; it never traps
 * the pointer. Not shown for touch, where there is no hover — so never rely on it.
 */
export function Tooltip({ content, children, placement = 'top', align = 'center', role = 'description', className }: TooltipProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <span
      className={cn('relative inline-flex', className)}
      onPointerEnter={(event) => {
        if (event.pointerType === 'touch') return;
        clear();
        timer.current = setTimeout(() => setOpen(true), 450);
      }}
      onPointerLeave={() => {
        clear();
        setOpen(false);
      }}
      onFocus={(event) => {
        if ((event.target as HTMLElement).matches?.(':focus-visible') ?? true) setOpen(true);
      }}
      onBlur={() => setOpen(false)}
    >
      {role === 'description' && isValidElement(children)
        ? cloneElement(children as ReactElement<{ 'aria-describedby'?: string }>, { 'aria-describedby': id })
        : children}
      <span
        id={id}
        role="tooltip"
        aria-hidden={role === 'label' ? true : undefined}
        data-open={open || undefined}
        className={cn(
          'pointer-events-none absolute z-40 w-max max-w-56 rounded-sm bg-ink px-2.5 py-1.5 text-xs font-medium text-inverse shadow-md',
          'opacity-0 transition-opacity duration-150 data-open:opacity-100',
          placement === 'top' ? 'bottom-full mb-2' : 'top-full mt-2',
          align === 'center' && 'left-1/2 -translate-x-1/2',
          align === 'start' && 'start-0',
          align === 'end' && 'end-0',
        )}
      >
        {content}
      </span>
    </span>
  );
}
