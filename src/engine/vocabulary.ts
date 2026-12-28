/**
 * Vocabulary in rank space: how many words a level stands for, how likely a learner is to know
 * a word of a given frequency rank, and how much of their level forgetting has taken away.
 *
 * Why rank space. The shared mapping (contracts/difficulty.ts) gives every word a difficulty
 * `b` from its frequency rank, anchored at ~500 words for A1, ~1,250 for A2, ~2,500 for B1 …
 * Above A1 that is a sound scale. Below it, all of the 500 most frequent words are squeezed
 * into b = 0.2 … 1.0, so "ability minus difficulty" cannot tell a learner who knows 1,250
 * words that they certainly know the 50 commonest. Word knowledge is therefore modelled where
 * it is well behaved — against rank — using the mapping only for what it is anchored for:
 * vocabulary size at a level, and level at a vocabulary size.
 */
import { bToRank, rankToB } from '@/contracts/difficulty';
import { SKILLS, type AbilityEstimate } from '@/contracts/learner';
import { sigmaAt, type Abilities } from './ability';
import {
  DECLINE_SKILL_FACTOR,
  DECLINE_UNCERTAINTY,
  DESIRED_RETENTION,
  LEXICAL_GAMMA,
  LEXICAL_SLOPE_MAX,
  LEXICAL_SLOPE_MIN,
  MAX_THETA_STEP,
  SIGMA_MAX,
  SIGMA_MIN,
  THETA_MAX,
  THETA_MIN,
} from './params';

/** Words at "A1 achieved": the first vocabulary anchor of the shared mapping (500). */
export const A1_WORDS = bToRank(1);

function clamp(value: number, lo: number, hi: number): number {
  return value < lo ? lo : value > hi ? hi : value;
}

/**
 * The vocabulary sizes at A1 … C2 achieved, read off the shared mapping (500, 1,250, 2,500,
 * 4,500, 8,000, 16,000). Between them the mapping is a straight line in log-rank; we rebuild
 * that line here without the rounding rankToB / bToRank apply, so that small changes in
 * vocabulary give small, monotonic changes in level.
 */
const LEVEL_WORDS = [1, 2, 3, 4, 5, 6].map((level) => bToRank(level));
const TOP_LEVEL = LEVEL_WORDS.length;

/**
 * Vocabulary size a level stands for. From A1 up this is the shared mapping. Below A1 the
 * mapping has no anchor for vocabulary size (its lowest point is the difficulty of the single
 * commonest word), so we go in a straight line from no words at level 0 to 500 at A1.
 */
export function vocabularyAt(level: number): number {
  if (!(level > 0)) return 0;
  if (level < 1) return level * A1_WORDS;
  if (level >= TOP_LEVEL) return bToRank(level);
  const base = Math.floor(level);
  const lo = LEVEL_WORDS[base - 1]!;
  const hi = LEVEL_WORDS[base]!;
  return lo * Math.pow(hi / lo, level - base);
}

/** Inverse of vocabularyAt: the lexical level a vocabulary size stands for. */
export function lexicalLevel(words: number): number {
  if (!(words > 0)) return 0;
  if (words < A1_WORDS) return words / A1_WORDS;
  for (let base = 1; base < TOP_LEVEL; base++) {
    const lo = LEVEL_WORDS[base - 1]!;
    const hi = LEVEL_WORDS[base]!;
    if (words < hi) return base + Math.log(words / lo) / Math.log(hi / lo);
  }
  return Math.max(TOP_LEVEL, rankToB(words));
}

/** Probability that a learner whose vocabulary is at `level` knows the word of frequency `rank`. */
export function pKnowsWord(level: number, rank: number): number {
  const size = vocabularyAt(level);
  if (!(size > 0)) return 0;
  return 1 / (1 + Math.pow(Math.max(1, rank) / size, LEXICAL_GAMMA));
}

/** How sharply a word-level observation discriminates at `level`: γ · d ln(size) / d level. */
function lexicalSlope(level: number): number {
  let growth: number;
  if (level < 1) {
    growth = level > 0 ? 1 / level : Number.POSITIVE_INFINITY;
  } else {
    const hi = level + 0.05;
    const lo = Math.max(1, level - 0.05);
    growth = (Math.log(vocabularyAt(hi)) - Math.log(vocabularyAt(lo))) / (hi - lo);
  }
  return clamp(LEXICAL_GAMMA * growth, LEXICAL_SLOPE_MIN, LEXICAL_SLOPE_MAX);
}

/**
 * One observation about a word of frequency `rank` (1 = knew it, 0 = did not), applied to an
 * estimate of vocabulary level. Same shape as the ability step, with the rank-space response.
 */
export function applyWordEvidence(
  est: AbilityEstimate,
  observation: { rank: number; score: number; weight: number },
  ts: number,
  maxStep = MAX_THETA_STEP,
): AbilityEstimate {
  const { rank } = observation;
  if (
    !Number.isFinite(rank) ||
    !Number.isFinite(observation.score) ||
    !Number.isFinite(observation.weight)
  ) {
    return est;
  }
  const w = clamp(observation.weight, 0, 5);
  if (w <= 0) return est;
  const score = clamp(observation.score, 0, 1);
  const sigma = sigmaAt(est, ts);
  const variance = sigma * sigma;
  const p = clamp(pKnowsWord(est.theta, rank), 1e-6, 1 - 1e-6);
  const slope = lexicalSlope(est.theta);
  const posterior = 1 / (1 / variance + w * slope * slope * p * (1 - p));
  const step = clamp(posterior * w * slope * (score - p), -maxStep, maxStep);
  return {
    theta: clamp(est.theta + step, THETA_MIN, THETA_MAX),
    sigma: clamp(Math.sqrt(posterior), SIGMA_MIN, SIGMA_MAX),
    n: est.n + w,
    updatedAt: Math.max(est.updatedAt, ts),
  };
}

/** What the learner's memory holds at one moment, and what forgetting has cost in lexical level. */
export interface MemoryPicture {
  /** Words the learner has recalled at least once without help. */
  tracked: number;
  /** How many of those they could be expected to recall now: Σ FSRS retrievability. */
  expected: number;
  /**
   * How much of them is overdue: Σ max(0, 0.90 − retrievability), in words. It is what a review
   * of every overdue word would win back, and exactly zero for a learner who keeps up.
   */
  slipping: number;
  /** Vocabulary credited to the learner outside our records (placement, checkpoints). Not decayed: we have no memory data on it. */
  untracked: number;
  /** Lexical level lost to forgetting, in levels (≥ 0). */
  deficit: number;
}

export const EMPTY_MEMORY: MemoryPicture = {
  tracked: 0,
  expected: 0,
  slipping: 0,
  untracked: 0,
  deficit: 0,
};

/**
 * The deficit: the lexical level the learner would stand at if nothing were overdue, minus the
 * level they stand at with what they are expected to hold now. Both through the vocabulary →
 * level mapping, so losing a tenth of one's words costs what the mapping says a tenth is worth.
 *
 * It is zero while reviews are kept up (the scheduler never lets a word fall below 0.90), grows
 * as words go overdue, flattens because FSRS forgetting is a power law and stable memories
 * barely move, and returns to zero as the overdue words are reviewed.
 */
export function memoryPicture(
  held: number,
  slipping: number,
  tracked: number,
  untracked: number,
): MemoryPicture {
  const deficit =
    slipping > 0
      ? Math.max(0, lexicalLevel(untracked + held + slipping) - lexicalLevel(untracked + held))
      : 0;
  return { tracked, expected: held, slipping, untracked, deficit };
}

/**
 * The abilities as they stand today: each skill lowered by its share of the lexical deficit,
 * and less certain by a share of that lowering.
 */
export function withAwayLoss(abilities: Abilities, deficit: number): Abilities {
  if (!(deficit > 0)) return abilities;
  const out = {} as Abilities;
  for (const skill of SKILLS) {
    const est = abilities[skill];
    const drop = DECLINE_SKILL_FACTOR[skill] * deficit;
    const extra = DECLINE_UNCERTAINTY * drop;
    out[skill] = {
      ...est,
      theta: Math.max(THETA_MIN, est.theta - drop),
      sigma: Math.min(SIGMA_MAX, Math.sqrt(est.sigma * est.sigma + extra * extra)),
    };
  }
  return out;
}
