import { describe, expect, it } from 'vitest';
import type { AbilityEstimate } from '@/contracts/learner';
import {
  applyEvidence,
  applyProduction,
  expectedScore,
  freshAbilities,
  freshAbility,
  headline,
  headlineError,
  logistic,
  priorKnown,
  productionCeiling,
  reportAbilities,
  widenedSigma,
} from './ability';
import {
  ABILITY_SLOPE,
  DAY_MS,
  MAX_THETA_STEP,
  SIGMA_INITIAL,
  SIGMA_MAX,
  SIGMA_MIN,
} from './params';
import { mulberry32 } from './testkit';

const measures = (tokens: number, errorsPer100 = 5) => ({
  tokens,
  lexicalDiversity: 0.6,
  lexicalSophistication: 2,
  errorsPer100,
});

describe('the Elo/IRT step', () => {
  it('P = logistic(a(θ − b)): one level above an item is about 85 %', () => {
    expect(expectedScore(2, 2, 'task')).toBeCloseTo(0.5, 10);
    expect(expectedScore(3, 2, 'task')).toBeCloseTo(logistic(ABILITY_SLOPE), 10);
    expect(expectedScore(3, 2, 'task')).toBeGreaterThan(0.8);
    expect(expectedScore(1, 2, 'task')).toBeLessThan(0.2);
  });

  it('θ += K(σ)·w·(score − P): moves towards the evidence, by more when unsure and when the weight is larger', () => {
    const start: AbilityEstimate = { theta: 2, sigma: 0.4, n: 10, updatedAt: 1000 };
    const up = applyEvidence(start, { b: 2, score: 1, weight: 0.5, origin: 'checkpoint' }, 2000);
    const down = applyEvidence(start, { b: 2, score: 0, weight: 0.5, origin: 'checkpoint' }, 2000);
    expect(up.theta).toBeGreaterThan(2);
    expect(down.theta).toBeLessThan(2);
    expect(up.theta - 2).toBeCloseTo(2 - down.theta, 10); // symmetric at P = 0.5

    const p = 0.5;
    const info = ABILITY_SLOPE * ABILITY_SLOPE * p * (1 - p);
    const posterior = 1 / (1 / 0.16 + 0.5 * info);
    expect(up.theta - 2).toBeCloseTo(posterior * 0.5 * ABILITY_SLOPE * (1 - p), 7);

    const heavier = applyEvidence(start, { b: 2, score: 1, weight: 1, origin: 'checkpoint' }, 2000);
    expect(heavier.theta).toBeGreaterThan(up.theta);
    const unsure = applyEvidence(
      { ...start, sigma: 0.8 },
      { b: 2, score: 1, weight: 0.5, origin: 'checkpoint' },
      2000,
    );
    expect(unsure.theta).toBeGreaterThan(up.theta);
  });

  it('an expected outcome barely moves θ; a surprising one moves it most', () => {
    const start: AbilityEstimate = { theta: 3, sigma: 0.3, n: 20, updatedAt: 1000 };
    const expected = applyEvidence(start, { b: 1, score: 1, weight: 1, origin: 'task' }, 2000);
    const surprise = applyEvidence(start, { b: 1, score: 0, weight: 1, origin: 'task' }, 2000);
    expect(expected.theta - 3).toBeLessThan(0.01);
    expect(3 - surprise.theta).toBeGreaterThan(0.1);
  });

  it('σ shrinks with evidence, never below the floor, and n counts the weight', () => {
    let est = freshAbility();
    const sigmas = [est.sigma];
    for (let i = 0; i < 400; i++) {
      est = applyEvidence(
        est,
        { b: est.theta, score: i % 2, weight: 1, origin: 'checkpoint' },
        1000 + i,
      );
      sigmas.push(est.sigma);
    }
    for (let i = 1; i < 30; i++) expect(sigmas[i]!).toBeLessThan(sigmas[i - 1]!);
    expect(est.sigma).toBeGreaterThanOrEqual(SIGMA_MIN);
    expect(est.sigma).toBeLessThan(0.2);
    expect(est.n).toBeCloseTo(400, 6);
  });

  it('no single observation moves θ by more than the cap, and θ stays on the scale', () => {
    const jumpy = applyEvidence(
      freshAbility(),
      { b: 6, score: 1, weight: 5, origin: 'checkpoint' },
      1000,
    );
    expect(jumpy.theta).toBeLessThanOrEqual(MAX_THETA_STEP + 1e-12);
    const floor = applyEvidence(
      freshAbility(),
      { b: 0, score: 0, weight: 5, origin: 'checkpoint' },
      1000,
    );
    expect(floor.theta).toBe(0);
    let top: AbilityEstimate = { theta: 5.9, sigma: 1, n: 0, updatedAt: 0 };
    for (let i = 0; i < 20; i++)
      top = applyEvidence(top, { b: 7, score: 1, weight: 5, origin: 'checkpoint' }, 1000 + i);
    expect(top.theta).toBeLessThanOrEqual(6);
  });

  it('ignores malformed evidence', () => {
    const start = freshAbility();
    expect(applyEvidence(start, { b: Number.NaN, score: 1, weight: 1, origin: 'task' }, 1)).toBe(
      start,
    );
    expect(applyEvidence(start, { b: 1, score: 1, weight: 0, origin: 'task' }, 1)).toBe(start);
    expect(applyEvidence(start, { b: 1, score: 1, weight: -2, origin: 'task' }, 1)).toBe(start);
    expect(
      applyEvidence(start, { b: 1, score: Number.POSITIVE_INFINITY, weight: 1, origin: 'task' }, 1),
    ).toBe(start);
  });
});

describe('convergence on a simulated learner of known true ability', () => {
  // Starting from θ = 0 with no placement, as the worst case.
  const run = (
    truth: number,
    seed: number,
    origin: 'checkpoint' | 'comprehension',
    n = 1200,
  ): AbilityEstimate => {
    const rng = mulberry32(seed);
    let est = freshAbility();
    for (let i = 0; i < n; i++) {
      // Items pitched around the current estimate, as the selector does.
      const b = Math.max(0, est.theta + (rng() - 0.5) * 2.5);
      const pTrue = logistic(ABILITY_SLOPE * (truth - b));
      const p = origin === 'comprehension' ? 0.3 + 0.7 * pTrue : pTrue;
      est = applyEvidence(
        est,
        { b, score: rng() < p ? 1 : 0, weight: 0.5, origin },
        1000 + i * 60_000,
      );
    }
    return est;
  };

  it.each([0.8, 1.6, 2.4, 3.3, 4.1, 5.2])('binary evidence converges on θ* = %s', (truth) => {
    const errors: number[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const est = run(truth, seed, 'checkpoint');
      errors.push(est.theta - truth);
      expect(Math.abs(est.theta - truth)).toBeLessThan(0.3);
      expect(est.sigma).toBeLessThan(0.2);
    }
    const bias = errors.reduce((a, b) => a + b, 0) / errors.length;
    expect(Math.abs(bias)).toBeLessThan(0.08);
  });

  it('approaches from below: an unplaced advanced learner is never over-credited on the way up', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const rng = mulberry32(seed);
      let est = freshAbility();
      let highest = 0;
      for (let i = 0; i < 300; i++) {
        const b = Math.max(0, est.theta + (rng() - 0.5) * 2.5);
        est = applyEvidence(
          est,
          {
            b,
            score: rng() < logistic(ABILITY_SLOPE * (4 - b)) ? 1 : 0,
            weight: 0.5,
            origin: 'checkpoint',
          },
          1000 + i * 60_000,
        );
        highest = Math.max(highest, est.theta);
      }
      expect(highest).toBeLessThan(4.35);
      expect(est.theta).toBeGreaterThan(3.3);
    }
  });

  it('multiple-choice comprehension is corrected for guessing (no upward bias)', () => {
    const errors: number[] = [];
    for (let seed = 1; seed <= 16; seed++)
      errors.push(run(2.5, seed, 'comprehension', 1500).theta - 2.5);
    const bias = errors.reduce((a, b) => a + b, 0) / errors.length;
    expect(Math.abs(bias)).toBeLessThan(0.15);
    for (const e of errors) expect(Math.abs(e)).toBeLessThan(0.6);
  });

  it('tracks a learner who improves', () => {
    const rng = mulberry32(5);
    let est = freshAbility();
    let truth = 1;
    for (let i = 0; i < 1500; i++) {
      truth = 1 + (i / 1500) * 1.5; // 1.0 → 2.5 over the run
      const b = Math.max(0, est.theta + (rng() - 0.5) * 2);
      est = applyEvidence(
        est,
        {
          b,
          score: rng() < logistic(ABILITY_SLOPE * (truth - b)) ? 1 : 0,
          weight: 0.5,
          origin: 'task',
        },
        1000 + i * 3_600_000,
      );
    }
    expect(Math.abs(est.theta - truth)).toBeLessThan(0.4);
  });

  it('scheduled reviews are not evidence: a stream of them, at any success rate, moves nothing', () => {
    for (const rate of [0.5, 0.9, 1]) {
      const rng = mulberry32(3);
      let est: AbilityEstimate = { theta: 2, sigma: 0.3, n: 12, updatedAt: 1000 };
      const start = est;
      for (let i = 0; i < 500; i++)
        est = applyEvidence(
          est,
          { b: 4, score: rng() < rate ? 1 : 0, weight: 1, origin: 'review' },
          2000 + i,
        );
      expect(est).toBe(start);
    }
  });
});

describe('uncertainty over time', () => {
  it('widens with inactivity, monotonically, up to a ceiling', () => {
    expect(widenedSigma(0.2, 0)).toBe(0.2);
    expect(widenedSigma(0.2, 30)).toBeGreaterThan(0.2);
    expect(widenedSigma(0.2, 365)).toBeGreaterThan(widenedSigma(0.2, 30));
    expect(widenedSigma(0.2, 100_000)).toBe(SIGMA_MAX);
    expect(widenedSigma(SIGMA_INITIAL, 500)).toBe(SIGMA_INITIAL);
  });

  it('evidence after a long break counts for more than the same evidence without one', () => {
    const steady: AbilityEstimate = { theta: 2, sigma: 0.15, n: 80, updatedAt: 1_000_000 };
    const soon = applyEvidence(
      steady,
      { b: 2, score: 1, weight: 1, origin: 'checkpoint' },
      1_000_000 + DAY_MS,
    );
    const later = applyEvidence(
      steady,
      { b: 2, score: 1, weight: 1, origin: 'checkpoint' },
      1_000_000 + 400 * DAY_MS,
    );
    expect(later.theta - 2).toBeGreaterThan((soon.theta - 2) * 2);
  });
});

describe('rubric-scored production', () => {
  const start: AbilityEstimate = { theta: 2, sigma: 0.4, n: 10, updatedAt: 1000 };

  it('pulls θ part of the way towards the rubric level', () => {
    const up = applyProduction(start, { level: 3, confidence: 0.9, measures: measures(60) }, 2000);
    expect(up.theta).toBeGreaterThan(2);
    expect(up.theta).toBeLessThan(2.5);
    expect(up.sigma).toBeLessThan(0.4);
    const down = applyProduction(
      start,
      { level: 1, confidence: 0.9, measures: measures(60) },
      2000,
    );
    expect(down.theta).toBeLessThan(2);
  });

  it('weighs low grader agreement and short samples less; ignores samples too short to grade', () => {
    const sure = applyProduction(start, { level: 3, confidence: 1, measures: measures(60) }, 2000);
    const split = applyProduction(
      start,
      { level: 3, confidence: 0.3, measures: measures(60) },
      2000,
    );
    const short = applyProduction(start, { level: 3, confidence: 1, measures: measures(12) }, 2000);
    expect(split.theta).toBeLessThan(sure.theta);
    expect(short.theta).toBeLessThan(sure.theta);
    expect(applyProduction(start, { level: 3, confidence: 1, measures: measures(2) }, 2000)).toBe(
      start,
    );
    expect(applyProduction(start, { level: 3, confidence: 0, measures: measures(60) }, 2000)).toBe(
      start,
    );
  });

  it('a lenient grade cannot exceed what the sample can objectively show', () => {
    expect(productionCeiling(measures(5))).toBeCloseTo(1, 6);
    expect(productionCeiling(measures(10))).toBeCloseTo(2, 6);
    expect(productionCeiling(measures(40))).toBeCloseTo(4, 6);
    expect(productionCeiling(measures(400))).toBe(6);
    expect(productionCeiling(measures(400, 35))).toBe(1.5);
    expect(productionCeiling(measures(400, 14))).toBe(3.5);

    // "C1" claimed for ten words: treated as at most A2.
    const inflated = applyProduction(
      start,
      { level: 5, confidence: 1, measures: measures(10) },
      2000,
    );
    const honest = applyProduction(
      start,
      { level: 2, confidence: 1, measures: measures(10) },
      2000,
    );
    expect(inflated.theta).toBeCloseTo(honest.theta, 10);
  });

  it('a sample moves the estimate no further than its own measures support, up or down', () => {
    // Up. A beginner we know nothing about (θ 0, σ 1) writes three lines, 19 tokens, graded
    // 2.4 with middling agreement. The sample can show at most 2.93; the Kalman gain from
    // σ = 1 is 0.29, which would be +0.69 — and one observation moves θ by 0.4 at most.
    const beginner = freshAbility();
    const first = applyProduction(beginner, { level: 2.4, confidence: 0.54, measures: measures(19) }, 1000);
    expect(productionCeiling(measures(19))).toBeCloseTo(2.93, 2);
    expect(first.theta).toBeCloseTo(0.4, 10);
    expect(first.theta).toBeLessThan(productionCeiling(measures(19)));
    expect(first.sigma).toBeGreaterThan(0.8); // still far from sure: it counts as a quarter of an observation
    expect(first.n).toBeCloseTo(0.54 * (19 / 40), 10);
    // However often it is repeated, the estimate never passes what such a sample can show.
    let est = beginner;
    for (let i = 0; i < 200; i++)
      est = applyProduction(est, { level: 6, confidence: 1, measures: measures(19) }, 1000 + i);
    expect(est.theta).toBeLessThanOrEqual(productionCeiling(measures(19)) + 1e-9);
    expect(est.theta).toBeGreaterThan(2.5);

    // Down. A B1 learner answers briefly — ten tokens, graded at their own level or above.
    // Ten tokens can show A2 at most; that is no evidence that they are only A2.
    const b1: AbilityEstimate = { theta: 3.2, sigma: 0.3, n: 40, updatedAt: 0 };
    for (const level of [3.2, 4, 6])
      expect(applyProduction(b1, { level, confidence: 1, measures: measures(10) }, 1000)).toBe(b1);
    // The same holds when part of the level comes from held words.
    const stream: AbilityEstimate = { theta: 2.6, sigma: 0.3, n: 40, updatedAt: 0 };
    expect(applyProduction(stream, { level: 4, confidence: 1, measures: measures(10) }, 1000, 0.6)).toBe(stream);
    // But a brief sample graded BELOW what its length could show is evidence, and lowers them …
    expect(applyProduction(b1, { level: 1.5, confidence: 1, measures: measures(10) }, 1000).theta).toBeLessThan(3.2);
    // … so does a long one full of errors: the error ceiling is about quality, not length …
    expect(applyProduction(b1, { level: 4, confidence: 1, measures: measures(80, 35) }, 1000).theta).toBeLessThan(3.2);
    // … and a brief sample still raises a learner who stands below what it shows.
    const a1: AbilityEstimate = { theta: 1, sigma: 0.3, n: 40, updatedAt: 0 };
    const raised = applyProduction(a1, { level: 4, confidence: 1, measures: measures(10) }, 1000);
    expect(raised.theta).toBeGreaterThan(1);
    expect(raised.theta).toBeLessThan(2);
  });
});

describe('headline and reported abilities', () => {
  it('headline = 100 × (0.30 L + 0.30 S + 0.20 R + 0.20 W), clamped to 0–600', () => {
    const abilities = freshAbilities();
    abilities.listening = { ...abilities.listening, theta: 2 };
    abilities.speaking = { ...abilities.speaking, theta: 1 };
    abilities.reading = { ...abilities.reading, theta: 3 };
    abilities.writing = { ...abilities.writing, theta: 4 };
    expect(headline(abilities)).toBeCloseTo(100 * (0.3 * 2 + 0.3 * 1 + 0.2 * 3 + 0.2 * 4), 10);
    for (const skill of ['listening', 'speaking', 'reading', 'writing'] as const)
      abilities[skill] = { ...abilities[skill], theta: 6 };
    expect(headline(abilities)).toBe(600);
    expect(headline(freshAbilities())).toBe(0);
  });

  it('the headline error combines the four uncertainties', () => {
    expect(
      headlineError({ listening: 0.2, speaking: 0.2, reading: 0.2, writing: 0.2 }),
    ).toBeCloseTo(100 * 0.2 * Math.sqrt(0.09 + 0.09 + 0.04 + 0.04), 10);
  });

  it('a skill with no evidence borrows from its sibling, a little lower and less sure', () => {
    const own = freshAbilities();
    own.writing = { theta: 2, sigma: 0.2, n: 40, updatedAt: 1000 };
    const reported = reportAbilities(own);
    expect(reported.writing).toEqual(own.writing);
    expect(reported.speaking.theta).toBeCloseTo(1.8, 10);
    expect(reported.speaking.sigma).toBeGreaterThan(0.4);
    expect(reported.speaking.n).toBe(0);
    // Listening and reading are a separate pair and untouched.
    expect(reported.listening).toEqual(own.listening);
  });

  it('the borrowing fades as the skill earns evidence of its own', () => {
    const own = freshAbilities();
    own.writing = { theta: 2, sigma: 0.2, n: 40, updatedAt: 1000 };
    const shares: number[] = [];
    for (const n of [0, 2, 10, 30, 40]) {
      own.speaking = { theta: 1, sigma: 0.3, n, updatedAt: 1000 };
      const reported = reportAbilities(own);
      shares.push((reported.speaking.theta - 1) / (1.8 - 1));
    }
    expect(shares[0]).toBeCloseTo(1, 10);
    for (let i = 1; i < shares.length; i++) expect(shares[i]!).toBeLessThan(shares[i - 1]!);
    expect(shares[shares.length - 1]).toBe(0);
  });
});

describe('the ability prior for unseen items', () => {
  it("is 0.5 at the learner's level and flatter when the estimate is uncertain", () => {
    expect(priorKnown(2, 0.2, 2)).toBeCloseTo(0.5, 10);
    expect(priorKnown(3, 0.2, 2)).toBeGreaterThan(priorKnown(3, 0.9, 2));
    expect(priorKnown(1, 0.2, 2)).toBeLessThan(priorKnown(1, 0.9, 2));
  });
});
