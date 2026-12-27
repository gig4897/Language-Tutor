/** createEngine(): the contract's Engine, assembled from the pure pieces in this directory. */
import type { LexEntry } from '@/contracts/content';
import type { LangCode } from '@/contracts/languages';
import type { LearnEvent } from '@/contracts/learner';
import type { Engine } from '@/contracts/services';
import { learnerContext } from './context';
import { coverage, isKnown, pKnown } from './known';
import { placementEvents } from './placement';
import { reduceProfile } from './profile';
import { reduceEvents } from './reduce';
import { nextActivity } from './selector';
import type { EngineState } from './state';
import { createDayClock } from './time';

export interface EngineOptions {
  /**
   * IANA time zone used for day buckets (fluency history, "days this week"). Defaults to the
   * device's zone. Tests pass one explicitly so results do not depend on where they run.
   */
  timeZone?: string;
}

/** The Engine contract, with `reduce` typed to return the engine's richer state. */
export interface LearningEngine extends Engine {
  reduce(lang: LangCode, events: LearnEvent[], lexicon: LexEntry[], now: number): EngineState;
}

export function createEngine(options: EngineOptions = {}): LearningEngine {
  const clock = createDayClock(options.timeZone);
  return {
    reduce: (lang, events, lexicon, now) => reduceEvents(lang, events, lexicon, now, clock),
    profile: (events) => reduceProfile(events),
    nextActivity: (input) => nextActivity(input),
    learnerContext: (state, profile, lexicon) => learnerContext(state, profile, lexicon),
    pKnown: (state, itemId, b, now) => pKnown(state, itemId, b, now),
    isKnown: (state, itemId, b, now) => isKnown(state, itemId, b, now),
    coverage: (tokens) => coverage(tokens),
    placementEvents: (input) => placementEvents(input),
  };
}
