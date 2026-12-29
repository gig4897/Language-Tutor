/**
 * True once something has been pending for a while — the cue to say, calmly, that a slow model
 * is still working and what the learner can do about it. Resets when `pending` goes false, and
 * whenever `resetKey` changes (so "nothing new for N seconds" can be watched too).
 */
import { useEffect, useState } from 'react';

export function useSlow(pending: boolean, afterMs: number, resetKey: unknown = null): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!pending) return;
    const timer = setTimeout(() => setSlow(true), afterMs);
    return () => clearTimeout(timer);
  }, [pending, afterMs, resetKey]);
  return pending && slow;
}
