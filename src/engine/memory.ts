/**
 * Thin, pure wrapper around the FSRS-6 memory model from ts-fsrs.
 *
 * We use the model directly (stability, difficulty, forgetting curve) rather than the library's
 * card scheduler: the engine derives due dates itself so that they are a pure function of the
 * event log, in fractional days, with no fuzz and no Date objects.
 */
import {
  FSRS6Algorithm,
  FSRS6_DEFAULT_WEIGHTS,
  FSRS6_MODEL_BOUNDS,
  computeDecayFactor,
} from 'ts-fsrs/models/fsrs-6';
import type { Rating } from '@/contracts/learner';
import {
  DAY_MS,
  MAX_INTERVAL_DAYS,
  MIN_INTERVAL_DAYS,
  RELEARN_DELAY_MS,
  SAME_SITTING_DAYS,
} from './params';

export interface MemoryState {
  stability: number;
  difficulty: number;
}

const WEIGHTS = [...FSRS6_DEFAULT_WEIGHTS];
const algorithm = new FSRS6Algorithm(WEIGHTS, true, FSRS6_MODEL_BOUNDS);
const { decay: DECAY, factor: FACTOR } = computeDecayFactor(WEIGHTS);

/** Probability of recall after `elapsedDays` for a memory of the given stability (0 if there is none). */
export function retrievability(stability: number, elapsedDays: number): number {
  if (!(stability > 0)) return 0;
  const t = Math.max(0, elapsedDays);
  return Math.pow(1 + (FACTOR * t) / stability, DECAY);
}

/** Days until retrievability falls to `retention`, unrounded and unclamped. */
export function rawIntervalDays(stability: number, retention: number): number {
  if (!(stability > 0)) return 0;
  return (stability / FACTOR) * (Math.pow(retention, 1 / DECAY) - 1);
}

/** Interval after a successful review, clamped to the engine's bounds. */
export function intervalDays(stability: number, retention: number): number {
  return Math.min(
    MAX_INTERVAL_DAYS,
    Math.max(MIN_INTERVAL_DAYS, rawIntervalDays(stability, retention)),
  );
}

/**
 * One FSRS step. `prev` is null for a first review. `elapsedMs` is the time since the previous
 * review; gaps shorter than SAME_SITTING_DAYS use FSRS-6's short-term update.
 */
export function reviewMemory(
  prev: MemoryState | null,
  elapsedMs: number,
  rating: Rating,
): MemoryState {
  if (!prev || !(prev.stability > 0)) {
    const next = algorithm.next_state(null, 0, rating);
    return { stability: next.stability, difficulty: next.difficulty };
  }
  const days = Math.max(0, elapsedMs) / DAY_MS;
  const t = days < SAME_SITTING_DAYS ? 0 : days;
  const next = algorithm.next_state(
    { stability: prev.stability, difficulty: prev.difficulty },
    t,
    rating,
  );
  return { stability: next.stability, difficulty: next.difficulty };
}

/** When an item is next due, given its last review. */
export function dueAfterReview(
  reviewedAt: number,
  stability: number,
  lastRating: Rating,
  retention: number,
): number {
  if (lastRating === 1) return reviewedAt + RELEARN_DELAY_MS;
  return reviewedAt + Math.round(intervalDays(stability, retention) * DAY_MS);
}

/**
 * The memory states of the words a learner has recalled, held in flat arrays so that "how many
 * of these could they recall on day d?" is one tight loop. It is asked once per calendar day of
 * the history, so it has to be cheap.
 */
export class MemoryPool {
  private readonly index = new Map<string, number>();
  private at = new Float64Array(256);
  private rate = new Float64Array(256);
  private count = 0;

  get size(): number {
    return this.count;
  }

  /** Add a word, or update it after a review. */
  put(itemId: string, reviewedAt: number, stability: number): void {
    let i = this.index.get(itemId);
    if (i === undefined) {
      i = this.count++;
      this.index.set(itemId, i);
      if (i >= this.at.length) {
        const at = new Float64Array(this.at.length * 2);
        const rate = new Float64Array(this.rate.length * 2);
        at.set(this.at);
        rate.set(this.rate);
        this.at = at;
        this.rate = rate;
      }
    }
    this.at[i] = reviewedAt;
    this.rate[i] = stability > 0 ? FACTOR / (stability * DAY_MS) : Number.POSITIVE_INFINITY;
  }

  /**
   * At `time`: `held` = Σ retrievability (how many of these words the learner could be expected
   * to recall), and `slipping` = Σ max(0, floor − retrievability) (how much of them has fallen
   * below `floor`, the retrievability the scheduler lets an item reach before reviewing it).
   */
  picture(time: number, floor: number): { held: number; slipping: number } {
    const { at, rate, count } = this;
    let held = 0;
    let slipping = 0;
    for (let i = 0; i < count; i++) {
      const elapsed = time - at[i]!;
      const r = elapsed <= 0 ? 1 : Math.pow(1 + rate[i]! * elapsed, DECAY);
      held += r;
      if (r < floor) slipping += floor - r;
    }
    return { held, slipping };
  }
}
