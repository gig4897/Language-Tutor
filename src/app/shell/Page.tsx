import { useEffect, useId } from 'react';
import type { ReactNode } from 'react';
import { cn } from '@/ui';
import { BRAND } from '../brand';

export interface PageProps {
  /** The screen's name — becomes the <h1> and the document title. */
  title: string;
  /** Keep the title for assistive tech and the tab title, but do not show it. */
  hideTitle?: boolean;
  /** Show the title from 900 px only; on phones it stays for assistive tech (the screen fills the space). */
  hideTitleOnPhone?: boolean;
  /** Small line above the title. */
  eyebrow?: ReactNode;
  /** One or two sentences under the title. */
  lead?: ReactNode;
  /** Leave the lead out on phones, where the screen itself should do the explaining. */
  hideLeadOnPhone?: boolean;
  /** Controls that sit level with the title on wide screens. */
  actions?: ReactNode;
  /** Second column from 900 px. */
  aside?: ReactNode;
  /** Where the aside goes on phones: under the content (default), above it, or not shown. */
  asideOnPhone?: 'below' | 'above' | 'hidden';
  /** 'reading' keeps a single column narrow for forms and settings. */
  width?: 'default' | 'reading';
  children: ReactNode;
  className?: string;
}

export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title ? `${title} · ${BRAND.name}` : BRAND.name;
  }, [title]);
}

/**
 * The frame for a screen inside the app shell: title block, one column on phones, a
 * comfortable two columns from 900 px, and room at the bottom for the tab bar.
 */
export function Page({ title, hideTitle = false, hideTitleOnPhone = false, eyebrow, lead, hideLeadOnPhone = false, actions, aside, asideOnPhone = 'below', width = 'default', children, className }: PageProps) {
  useDocumentTitle(title);
  return (
    <div
      className={cn(
        'mx-auto w-full px-(--page-gutter) pt-5 pb-[calc(var(--tabbar-h)+var(--safe-bottom)+2rem)] desk:px-8 desk:pt-10 desk:pb-16 wide:px-10',
        width === 'reading' ? 'max-w-2xl' : 'max-w-[68rem]',
        className,
      )}
    >
      <header
        className={cn(
          'flex flex-wrap items-end justify-between gap-x-6 gap-y-3',
          hideTitle && !eyebrow && !lead && !actions
            ? 'sr-only'
            : // Nothing of the header shows on phones: it must not leave a gap there either.
              hideTitleOnPhone && !eyebrow && !actions && (!lead || hideLeadOnPhone)
              ? 'desk:mb-8'
              : 'mb-5 desk:mb-8',
        )}
      >
        <div className="min-w-0 max-w-2xl">
          {eyebrow ? <p className="eyebrow mb-1.5">{eyebrow}</p> : null}
          <h1 className={cn('text-3xl text-ink desk:text-4xl', hideTitle ? 'sr-only' : hideTitleOnPhone && 'max-desk:sr-only')}>{title}</h1>
          {lead ? <p className={cn('mt-2 text-base text-muted desk:text-lg', hideLeadOnPhone && 'hidden desk:block')}>{lead}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </header>
      {aside ? (
        <div className="grid gap-8 desk:grid-cols-[minmax(0,1fr)_17rem] wide:grid-cols-[minmax(0,1fr)_20rem] wide:gap-12">
          <div className={cn('min-w-0', asideOnPhone === 'above' && 'order-2 desk:order-none')}>{children}</div>
          <aside
            className={cn(
              'min-w-0 desk:sticky desk:top-10 desk:self-start',
              asideOnPhone === 'above' && 'order-1 desk:order-none',
              asideOnPhone === 'hidden' && 'hidden desk:block',
            )}
          >
            {aside}
          </aside>
        </div>
      ) : (
        children
      )}
    </div>
  );
}

/** A titled group inside a page (settings sections, progress panels): an <h2> and a region named by it. */
export function Section({ title, description, children, className }: { title: string; description?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn('mt-10 first:mt-0', className)}>
      <h2 id={id} className="text-xl text-ink">
        {title}
      </h2>
      {description ? <p className="mt-1 text-muted">{description}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}
