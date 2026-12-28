/**
 * The ability model: one estimate per skill on the CEFR-anchored scale (1.0 = A1 achieved …
 * 6.0 = C2), each with an uncertainty.
 *
 * Binary / fractional evidence is an Elo/IRT step:
 *     P = logistic(a · (θ − b))            θ ← θ + K(σ) · w · (score − P)
 * where the gain K(σ) = a · σ'² comes from the posterior variance
 *     1/σ'² = 1/σ² + w · a² · P(1 − P)
 * so that early (uncertain) estimates move fast and well-established ones move slowly.
 * Time without evidence adds variance (the band widens) and never moves θ.
 *
 * A skill's level has two parts, both moved only by scored events: what its answers say (the
 * estimate kept here) and what the items the learner can recall add (the lexical gain, see
 * vocabulary.ts). Evidence is always read against the sum — the level as reported — so an
 * answer that is just what that level predicts changes nothing, whichever part put it there.
 */
import type {
  AbilityEstimate,
  AbilityEvidenceEvent,
  ProductionMeasures,
  Skill,
} from '@/contracts/learner';
import { SKILLS } from '@/contracts/learner';
import {
  ABILITY_SLOPE,
  COMPREHENSION_GUESS,
  CROSS_SKILL_K,
  CROSS_SKILL_LAG,
  CROSS_SKILL_SD,
  DAY_MS,
  HEADLINE_WEIGHTS,
  MAX_THETA_STEP,
  PLACEMENT_SIGMA_FLOOR,
  PRODUCTION_ERROR_CEILINGS,
  PRODUCTION_FULL_TOKENS,
  PRODUCTION_MIN_TOKENS,
  PRODUCTION_NOISE_SD,
  PRODUCTION_TOKEN_CEILING_BASE,
  RECALL_SIGMA_FLOOR,
  RECALL_TEST_INFO,
  SIGMA_DRIFT_PER_DAY,
  SIGMA_INITIAL,
  SIGMA_MAX,
  SIGMA_MIN,
  STREAK_LIMIT,
  STREAK_SLACK,
  STREAK_WIDEN,
  THETA_MAX,
  THETA_MIN,
} from './params';

export type Abilities = Record<Skill, AbilityEstimate>;

export function logistic(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

function clamp(value: number, lo: number, hi: number): number {
  return value < lo ? lo : value > hi ? hi : value;
}

export function freshAbility(): AbilityEstimate {
  return { theta: 0, sigma: SIGMA_INITIAL, n: 0, updatedAt: 0 };
}

export function freshAbilities(): Abilities {
  return {
    listening: freshAbility(),
    speaking: freshAbility(),
    reading: freshAbility(),
    writing: freshAbility(),
  };
}

/** σ after `days` without evidence. θ is untouched by the passage of time. */
export function widenedSigma(sigma: number, days: number): number {
  if (!(days > 0)) return sigma;
  const widened = Math.sqrt(sigma * sigma + SIGMA_DRIFT_PER_DAY * days);
  return Math.max(sigma, Math.min(SIGMA_MAX, widened));
}

export function sigmaAt(est: AbilityEstimate, ts: number): number {
  return est.updatedAt > 0 ? widenedSigma(est.sigma, (ts - est.updatedAt) / DAY_MS) : est.sigma;
}

/** How each origin of evidence is read: multiple-choice comprehension has a guessing floor. */
function guessFloor(origin: AbilityEvidenceEvent['origin']): number {
  return origin === 'comprehension' ? COMPREHENSION_GUESS : 0;
}

/** Expected score of a learner at `theta` on evidence of difficulty `b` and the given origin. */
export function expectedScore(
  theta: number,
  b: number,
  origin: AbilityEvidenceEvent['origin'],
): number {
  const guess = guessFloor(origin);
  return guess + (1 - guess) * logistic(ABILITY_SLOPE * (theta - b));
}

export interface Evidence {
  b: number;
  score: number;
  weight: number;
  origin: AbilityEvidenceEvent['origin'];
}

/**
 * How far a skill's recent answers have run above (`up`) or below (`down`) what its estimate
 * predicted (see STREAK_* in params). Kept beside the estimate, never inside it.
 */
export interface Streak {
  up: number;
  down: number;
}

export function freshStreaks(): Record<Skill, Streak> {
  return {
    listening: { up: 0, down: 0 },
    speaking: { up: 0, down: 0 },
    reading: { up: 0, down: 0 },
    writing: { up: 0, down: 0 },
  };
}

/**
 * Count one standardised surprise `z` (> 0: better than predicted) towards the skill's streaks.
 * Returns the factor to widen the variance by: 1 unless a streak has just passed its limit.
 */
function countSurprise(streak: Streak | undefined, z: number): number {
  if (!streak || !Number.isFinite(z)) return 1;
  streak.up = Math.max(0, streak.up + z - STREAK_SLACK);
  streak.down = Math.max(0, streak.down - z - STREAK_SLACK);
  let widen = 1;
  if (streak.up > STREAK_LIMIT) {
    streak.up -= STREAK_LIMIT / 2;
    widen = STREAK_WIDEN;
  }
  if (streak.down > STREAK_LIMIT) {
    streak.down -= STREAK_LIMIT / 2;
    widen = STREAK_WIDEN;
  }
  return widen;
}

/**
 * One Elo/IRT step. Returns a new estimate; malformed evidence returns the input unchanged.
 *
 * `gain` is the skill's lexical gain: the evidence is read against `est.theta + gain`, the
 * level as it is reported, never against anything predicted from the calendar. Doing as well
 * as that level predicts changes nothing; doing worse lowers it at once, however long the
 * learner has been away.
 */
export function applyEvidence(
  est: AbilityEstimate,
  evidence: Evidence,
  ts: number,
  gain = 0,
  streak?: Streak,
): AbilityEstimate {
  const { b, origin } = evidence;
  // A review outcome is not an IRT observation (see "scored recall" in params): old logs only.
  if (origin === 'review') return est;
  if (!Number.isFinite(b) || !Number.isFinite(evidence.score) || !Number.isFinite(evidence.weight))
    return est;
  const w = clamp(evidence.weight, 0, 5);
  if (w <= 0) return est;
  const score = clamp(evidence.score, 0, 1);
  const guess = guessFloor(origin);

  const sigma = sigmaAt(est, ts);
  const level = est.theta + gain;
  const p = clamp(guess + (1 - guess) * logistic(ABILITY_SLOPE * (level - b)), 1e-6, 1 - 1e-6);
  // Answers that keep surprising us the same way make us less sure, not more (STREAK_*).
  const widen =
    origin === 'placement' ? 1 : countSurprise(streak, (score - p) / Math.sqrt(p * (1 - p)));
  const variance = Math.min(SIGMA_MAX * SIGMA_MAX, sigma * sigma * widen);
  // Gradient and Fisher information of the (3PL when guess > 0, else 2PL) response model.
  const slopeFactor = (p - guess) / (p * (1 - guess));
  const gradient = ABILITY_SLOPE * (score - p) * slopeFactor;
  const information =
    ABILITY_SLOPE * ABILITY_SLOPE * Math.pow((p - guess) / (1 - guess), 2) * ((1 - p) / p);

  let posterior = 1 / (1 / variance + w * information);
  let step = posterior * w * gradient;
  if (origin === 'placement') {
    // A self-report or probe can place the learner anywhere, but cannot make us very sure.
    posterior = Math.max(
      posterior,
      Math.min(variance, PLACEMENT_SIGMA_FLOOR * PLACEMENT_SIGMA_FLOOR),
    );
    step = posterior * w * gradient;
  } else {
    step = clamp(step, -MAX_THETA_STEP, MAX_THETA_STEP);
  }

  return {
    // The reported level (this plus the gain) stays on the scale.
    theta: clamp(est.theta + step, THETA_MIN - gain, THETA_MAX - gain),
    sigma: clamp(Math.sqrt(posterior), SIGMA_MIN, SIGMA_MAX),
    // A self-report is a prior, not an observation: it does not count towards n.
    n: origin === 'placement' ? est.n : est.n + w,
    updatedAt: Math.max(est.updatedAt, ts),
  };
}

/**
 * A retention test was taken in this skill (a word typed, heard or said from memory). Whether
 * it was passed moves the lexical gain, not θ; here the skill only becomes a little better
 * measured — down to RECALL_SIGMA_FLOOR, since recalling single items says only so much about
 * using a language.
 */
export function applyRecallTest(est: AbilityEstimate, ts: number): AbilityEstimate {
  const sigma = sigmaAt(est, ts);
  const variance = sigma * sigma;
  const floor = Math.min(variance, RECALL_SIGMA_FLOOR * RECALL_SIGMA_FLOOR);
  const posterior = Math.max(floor, 1 / (1 / variance + RECALL_TEST_INFO));
  return {
    theta: est.theta,
    sigma: clamp(Math.sqrt(posterior), SIGMA_MIN, SIGMA_MAX),
    n: est.n,
    updatedAt: Math.max(est.updatedAt, ts),
  };
}

/** The most a sample of this LENGTH can demonstrate: `1 + log2(tokens / 5)` levels. */
function lengthCeiling(measures: ProductionMeasures): number {
  const tokens = Math.max(0, measures.tokens);
  return clamp(
    tokens > 0 ? 1 + Math.log2(tokens / PRODUCTION_TOKEN_CEILING_BASE) : 0,
    THETA_MIN,
    THETA_MAX,
  );
}

/** The most a sample with this ERROR RATE can demonstrate. */
function errorCeiling(measures: ProductionMeasures): number {
  if (Number.isFinite(measures.errorsPer100))
    for (const [errors, cap] of PRODUCTION_ERROR_CEILINGS)
      if (measures.errorsPer100 >= errors) return clamp(cap, THETA_MIN, THETA_MAX);
  return THETA_MAX;
}

/** The level a production sample can demonstrate at most, from its objective measures. */
export function productionCeiling(measures: ProductionMeasures): number {
  return Math.min(lengthCeiling(measures), errorCeiling(measures));
}

/**
 * Rubric-scored free production: a noisy direct reading of the level. The pull towards the
 * rubric level is a Kalman gain; short samples and low grader agreement weigh less.
 */
export function applyProduction(
  est: AbilityEstimate,
  sample: { level: number; confidence: number; measures: ProductionMeasures },
  ts: number,
  gain = 0,
  streak?: Streak,
): AbilityEstimate {
  const { level, confidence, measures } = sample;
  if (
    !Number.isFinite(level) ||
    !Number.isFinite(confidence) ||
    !measures ||
    !Number.isFinite(measures.tokens)
  )
    return est;
  if (measures.tokens < PRODUCTION_MIN_TOKENS) return est;
  const quality = clamp(confidence, 0, 1) * clamp(measures.tokens / PRODUCTION_FULL_TOKENS, 0.1, 1);
  if (quality <= 0) return est;

  // A sample can move the estimate no further than its own measures support — in either
  // direction. Upwards that is the ceiling. Downwards: a sample graded above what its LENGTH
  // can show says only "at least that much"; for a learner who already stands there it is no
  // evidence at all, and being brief must not cost them. (Many errors are different: they are
  // evidence, so the error ceiling does pull down.)
  const short = lengthCeiling(measures);
  if (Math.min(level, errorCeiling(measures)) > short && est.theta + gain >= short) return est;

  const observed = clamp(Math.min(level, productionCeiling(measures)), THETA_MIN, THETA_MAX);
  const sigma = sigmaAt(est, ts);
  const noise = (PRODUCTION_NOISE_SD * PRODUCTION_NOISE_SD) / quality;
  // A rubric grade that is far from the level, again and again, counts as a streak too.
  const widen = countSurprise(streak, (observed - (est.theta + gain)) / Math.sqrt(noise));
  const variance = Math.min(SIGMA_MAX * SIGMA_MAX, sigma * sigma * widen);
  const kalman = variance / (variance + noise);
  // Read against the level as reported (see `gain` in applyEvidence).
  const step = clamp(kalman * (observed - (est.theta + gain)), -MAX_THETA_STEP, MAX_THETA_STEP);

  return {
    theta: clamp(est.theta + step, THETA_MIN - gain, THETA_MAX - gain),
    sigma: clamp(Math.sqrt((1 - kalman) * variance), SIGMA_MIN, SIGMA_MAX),
    n: est.n + quality,
    updatedAt: Math.max(est.updatedAt, ts),
  };
}

const SIBLING: Record<Skill, Skill> = {
  listening: 'reading',
  reading: 'listening',
  speaking: 'writing',
  writing: 'speaking',
};

/** Each skill's level: what its answers say plus what the items the learner can recall add. */
export function withGain(scored: Abilities, gain: Record<Skill, number>): Abilities {
  const out = {} as Abilities;
  for (const skill of SKILLS) {
    const est = scored[skill];
    const add = gain[skill];
    out[skill] =
      add === 0 ? est : { ...est, theta: clamp(est.theta + add, THETA_MIN, THETA_MAX) };
  }
  return out;
}

/**
 * The abilities as reported: each skill's own level, except that a skill with much less
 * evidence than its sibling borrows from it (see CROSS_SKILL_* in params). Evidence itself is
 * never shared — only the reported value is blended — so the borrowed part fades as the skill
 * earns evidence of its own. θ depends on the levels and on how much evidence each skill has,
 * never on σ: the band may widen with time unmeasured, the centre may not move.
 */
export function reportAbilities(own: Abilities): Abilities {
  const out = {} as Abilities;
  for (const skill of SKILLS) {
    const mine = own[skill];
    const sibling = own[SIBLING[skill]];
    const lead = sibling.n > mine.n ? (sibling.n - mine.n) / sibling.n : 0;
    const borrow = (CROSS_SKILL_K / (mine.n + CROSS_SKILL_K)) * lead;
    if (borrow <= 0) {
      out[skill] = mine;
      continue;
    }
    const theta =
      (1 - borrow) * mine.theta + borrow * Math.max(THETA_MIN, sibling.theta - CROSS_SKILL_LAG);
    const variance =
      (1 - borrow) * mine.sigma * mine.sigma +
      borrow * (sibling.sigma * sibling.sigma + CROSS_SKILL_SD * CROSS_SKILL_SD);
    out[skill] = {
      theta,
      sigma: Math.min(SIGMA_MAX, Math.sqrt(variance)),
      n: mine.n,
      updatedAt: mine.updatedAt,
    };
  }
  return out;
}

/** Headline score 0–600 from the four abilities (PLAN §4). */
export function headline(abilities: Abilities): number {
  let sum = 0;
  for (const skill of SKILLS) sum += HEADLINE_WEIGHTS[skill] * abilities[skill].theta;
  return clamp(100 * sum, 0, 600);
}

/** Overall level on the ability scale (headline / 100), unsmoothed — used to pitch content. */
export function overallLevel(abilities: Abilities): number {
  return headline(abilities) / 100;
}

/** Standard error of the headline, given each skill's σ (independent skills). */
export function headlineError(sigmas: Record<Skill, number>): number {
  let sum = 0;
  for (const skill of SKILLS) sum += Math.pow(HEADLINE_WEIGHTS[skill] * sigmas[skill], 2);
  return 100 * Math.sqrt(sum);
}

/**
 * The receptive (vocabulary-bearing) ability used as a prior for items the learner has no
 * memory record of: a precision-weighted blend of reading and listening.
 */
export function receptiveAbility(abilities: Abilities): { theta: number; sigma: number } {
  const r = abilities.reading;
  const l = abilities.listening;
  const wr = 1 / (r.sigma * r.sigma);
  const wl = 1 / (l.sigma * l.sigma);
  return { theta: (wr * r.theta + wl * l.theta) / (wr + wl), sigma: Math.min(r.sigma, l.sigma) };
}

/**
 * Probability that a learner of receptive ability (θ, σ) knows an unseen item of difficulty b.
 * The uncertainty flattens the curve (logistic-normal approximation), so an uncertain placement
 * claims less.
 */
export function priorKnown(theta: number, sigma: number, b: number): number {
  const scale = Math.sqrt(1 + (Math.PI / 8) * ABILITY_SLOPE * ABILITY_SLOPE * sigma * sigma);
  return logistic((ABILITY_SLOPE * (theta - b)) / scale);
}
