import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { cn } from '../cn';

export interface SheetProps {
  open: boolean;
  /** Called for Escape, the close button and a tap on the backdrop. */
  onClose: () => void;
  /** Always required — it names the dialog. Use `hideTitle` to keep it for screen readers only. */
  title: ReactNode;
  hideTitle?: boolean;
  description?: ReactNode;
  children?: ReactNode;
  /** Sticky action row at the bottom (the primary action goes last). */
  footer?: ReactNode;
  /**
   * 'sheet' rises from the bottom on phones and is a centred dialog from 640 px.
   * 'dialog' is always centred — for short confirmations.
   */
  variant?: 'sheet' | 'dialog';
  size?: 'sm' | 'md' | 'lg';
  /** Set false for flows that must be finished or explicitly cancelled. */
  dismissible?: boolean;
  className?: string;
}

const WIDTH = { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl' } as const;

/**
 * Modal surface built on the native <dialog>: the browser traps focus, makes the page inert,
 * closes on Escape and returns focus to whatever opened it.
 */
export function Sheet({
  open,
  onClose,
  title,
  hideTitle = false,
  description,
  children,
  footer,
  variant = 'sheet',
  size = 'md',
  dismissible = true,
  className,
}: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  // Keep the content mounted through the closing transition.
  const [rendered, setRendered] = useState(open);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) {
      setRendered(true);
      if (!dialog.open) dialog.showModal();
      return;
    }
    if (dialog.open) dialog.close();
    const timer = setTimeout(() => setRendered(false), 260);
    return () => clearTimeout(timer);
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      className={cn('ui-sheet', variant === 'dialog' ? 'ui-sheet--dialog' : 'ui-sheet--sheet', WIDTH[size], className)}
      onCancel={(event) => {
        // Escape. Let the parent decide; never close on our own so `open` stays the truth.
        event.preventDefault();
        if (dismissible) onClose();
      }}
      onClose={() => {
        if (open) onClose();
      }}
      onClick={(event) => {
        if (dismissible && event.target === event.currentTarget) onClose();
      }}
    >
      {rendered ? (
        <div className="flex max-h-[inherit] min-h-0 flex-col">
          {variant === 'sheet' ? <div aria-hidden="true" className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line sm:hidden" /> : null}
          <header className={cn('flex shrink-0 items-start gap-3 px-5 pt-4 sm:px-6 sm:pt-6', hideTitle && !dismissible && 'sr-only')}>
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className={cn('text-xl text-ink', hideTitle && 'sr-only')}>
                {title}
              </h2>
              {description ? (
                <p id={descId} className="mt-1 text-sm text-muted">
                  {description}
                </p>
              ) : null}
            </div>
            {dismissible ? (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="-me-2 -mt-1 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-sunken hover:text-ink"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            ) : null}
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">{children}</div>
          {footer ? (
            <footer className="flex shrink-0 flex-wrap items-center justify-end gap-3 border-t border-line px-5 pt-4 pb-[calc(1rem+var(--safe-bottom))] sm:px-6 sm:pb-6">
              {footer}
            </footer>
          ) : (
            <div className="shrink-0 pb-[calc(0.5rem+var(--safe-bottom))] sm:pb-2" />
          )}
        </div>
      ) : null}
    </dialog>
  );
}

/** A centred confirmation dialog — a Sheet with variant="dialog". */
export function Dialog(props: Omit<SheetProps, 'variant'>) {
  return <Sheet {...props} variant="dialog" size={props.size ?? 'sm'} />;
}
