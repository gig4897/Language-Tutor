/**
 * Active time. `activity.completed.ms` must exclude idle time, so the clock only counts while
 * the page is visible, and a gap with no interaction is counted up to a limit: a learner who
 * reads for half a minute is working; one who left the phone on the table is not.
 */
import { useEffect, useRef } from 'react';

export const IDLE_LIMIT_MS = 45_000;

export class ActiveClock {
  private total = 0;
  private last: number;
  private running = true;

  constructor(
    private readonly now: () => number = Date.now,
    private readonly idleLimit = IDLE_LIMIT_MS,
  ) {
    this.last = now();
  }

  /** The learner did something (a tap, a key, audio finished playing). */
  touch = (): void => {
    const t = this.now();
    if (this.running) this.total += Math.max(0, Math.min(t - this.last, this.idleLimit));
    this.last = t;
  };

  /** The page was hidden. */
  pause = (): void => {
    if (!this.running) return;
    this.touch();
    this.running = false;
  };

  /** The page is visible again. */
  resume = (): void => {
    if (this.running) return;
    this.last = this.now();
    this.running = true;
  };

  /** Active milliseconds so far. */
  elapsed = (): number => {
    if (!this.running) return this.total;
    return this.total + Math.max(0, Math.min(this.now() - this.last, this.idleLimit));
  };
}

/** A clock for the life of the component, fed by taps, keys and page visibility. */
export function useActiveClock(): ActiveClock {
  const ref = useRef<ActiveClock | null>(null);
  ref.current ??= new ActiveClock();
  const clock = ref.current;
  useEffect(() => {
    const onVisibility = () => (document.visibilityState === 'hidden' ? clock.pause() : clock.resume());
    document.addEventListener('pointerdown', clock.touch, true);
    document.addEventListener('keydown', clock.touch, true);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('pointerdown', clock.touch, true);
      document.removeEventListener('keydown', clock.touch, true);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [clock]);
  return clock;
}
