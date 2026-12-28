/**
 * The action row at the foot of an activity: flush with the bottom edge of the stream card it
 * is shown in, primary action last (under the thumb). Same geometry as the row the stream's own
 * activities use (`features/activities/shared/layout.tsx`), kept here so the two feature
 * directories do not depend on each other's internals.
 */
import type { ReactNode } from 'react';
import { cn } from '@/ui';

export function ActionRow({ children, note, className }: { children: ReactNode; note?: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        '-mx-5 mt-1 -mb-5 flex flex-wrap items-center justify-end gap-3 border-t border-line px-5 py-4 desk:-mx-7 desk:-mb-7 desk:px-7 [&>*]:max-w-full',
        // The primary action grows to fill the row on phones, and drops to its own line rather than being cut short.
        note ? '[&>:last-child]:shrink-0' : '[&>:last-child]:shrink-0 [&>:last-child]:max-desk:grow [&>:only-child]:w-full desk:[&>:only-child]:w-auto',
        className,
      )}
    >
      {note ? <p className="min-w-0 flex-1 basis-56 text-sm text-muted">{note}</p> : null}
      {children}
    </div>
  );
}
