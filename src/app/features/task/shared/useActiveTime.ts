/**
 * Active time on an activity. Every interaction calls `touch()`; the gap since the last one is
 * added, capped — so a learner who answers the door mid-conversation is not credited with ten
 * minutes of speaking practice (strand balance is built from these numbers).
 */
import { useRef } from 'react';

/** The longest silence that still counts as working on the activity. */
export const IDLE_CAP_MS = 60_000;

export interface ActiveTime {
  /** Something happened: count the time since the last touch (up to the cap). */
  touch(): void;
  /** Active milliseconds so far, including the stretch since the last touch (capped). */
  total(): number;
}

export function createActiveTime(now: () => number = Date.now, capMs = IDLE_CAP_MS): ActiveTime {
  let last = now();
  let sum = 0;
  const lap = () => Math.min(capMs, Math.max(0, now() - last));
  return {
    touch() {
      sum += lap();
      last = now();
    },
    total: () => sum + lap(),
  };
}

/** One timer for the life of the component (the same object on every render). */
export function useActiveTime(): ActiveTime {
  const ref = useRef<ActiveTime | null>(null);
  ref.current ??= createActiveTime();
  return ref.current;
}
