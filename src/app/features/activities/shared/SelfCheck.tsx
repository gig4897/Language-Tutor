import type { ReactNode } from 'react';
import { useState } from 'react';
import { Button } from '@/ui';
import { ActivityFooter, TwoWay } from './layout';

export interface SelfCheckProps {
  /** What the learner is asked to do before looking. */
  children: ReactNode;
  /** The answer, shown when they ask for it. */
  answer: ReactNode;
  /** Label of the button that shows the answer. */
  revealLabel?: string;
  yesLabel?: string;
  noLabel?: string;
  /** A quiet way out, shown beside the reveal button ("Stop here"). */
  leading?: ReactNode;
  /** Called when the answer is revealed (e.g. to play it). */
  onReveal?: () => void;
  onResult: (knewIt: boolean) => void;
}

/**
 * Think first, then look, then say honestly how it went. Used where the app cannot check the
 * answer itself: meanings, reading aloud without a microphone, handwriting. It draws the
 * activity's action row itself.
 */
export function SelfCheck({ children, answer, revealLabel = 'Show the answer', yesLabel = 'I had it', noLabel = 'Not yet', leading, onReveal, onResult }: SelfCheckProps) {
  const [revealed, setRevealed] = useState(false);
  return (
    <>
      <div className="flex flex-col gap-4">
        {children}
        {revealed ? (
          <div className="rounded-lg bg-sunken p-4" role="status">
            {answer}
          </div>
        ) : null}
      </div>
      <ActivityFooter>
        {revealed ? (
          <TwoWay no={noLabel} yes={yesLabel} onResult={onResult} />
        ) : (
          <>
            {leading}
            <Button
              onClick={() => {
                setRevealed(true);
                onReveal?.();
              }}
            >
              {revealLabel}
            </Button>
          </>
        )}
      </ActivityFooter>
    </>
  );
}
