/**
 * What a renderer can tell the stream while its activity is running — beyond the single
 * `onDone` at the end. Both calls are optional; a renderer that uses neither still works (the
 * stream then records only the time spent if the learner leaves early).
 *
 *   const session = useActivitySession();
 *   session.checkpoint(eventsIfTheLearnerLeftNow);   // after each step; built with record.*
 *   session.describe('12 words, 10 recalled first time');
 *   session.setAside();                              // "Not now"
 */
import { createContext, useContext } from 'react';
import type { NewEvent } from '@/contracts';

export interface ActivitySession {
  /**
   * The events to record if the learner left right now: everything done so far, closed with
   * `completed: false`. Saved at once, so a reload or a closed tab loses nothing.
   */
  checkpoint(events: NewEvent[]): void;
  /** The specific one-line result for the thread, so far. */
  describe(summary: string): void;
  /**
   * The learner chose "Not now". The stream records what was done so far (the last checkpoint,
   * or just the time) with `completed: false` and moves on; `onDone` must not be called as well.
   */
  setAside(): void;
}

const NOOP: ActivitySession = { checkpoint() {}, describe() {}, setAside() {} };

export const ActivitySessionContext = createContext<ActivitySession>(NOOP);

export function useActivitySession(): ActivitySession {
  return useContext(ActivitySessionContext);
}
