/**
 * Thirty simulated days: a seeded learner does whatever nextActivity serves, answering as a
 * learner of a known true ability would. These tests check the product rules as outcomes.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { STRANDS } from '@/contracts/learner';
import type { LangCode } from '@/contracts/languages';
import { createEngine } from './engine';
import { BOOTSTRAP_MS, CHECKPOINT_EVERY_MS, HOUR_MS, MINUTE_MS } from './params';
import { Log, T0, makePacks, simulate, type SimResult } from './testkit';

const engine = createEngine({ timeZone: 'UTC' });

const RUNS: Array<{ lang: LangCode; seed: number; skip: number; theta: number }> = [
  { lang: 'es', seed: 7, skip: 0.15, theta: 0.9 },
  { lang: 'hi', seed: 7, skip: 0.15, theta: 0.9 },
  { lang: 'zh', seed: 31, skip: 0.25, theta: 0.6 },
  { lang: 'fr', seed: 1234, skip: 0, theta: 1.4 },
  { lang: 'ar', seed: 77, skip: 0.3, theta: 0.7 },
];

describe.each(RUNS)('30 days of $lang (seed $seed)', ({ lang, seed, skip, theta }) => {
  let sim: SimResult;
  beforeAll(async () => {
    sim = await simulate({
      lang,
      seed,
      days: 30,
      engine,
      packs: makePacks(lang),
      skip,
      trueTheta: theta,
    });
  });

  it('rule 1: every strand stays within 25 % ± 10 of active time over each rolling week', () => {
    let checked = 0;
    for (const { state, day } of sim.days) {
      if (state.engine.windowMs < 60 * MINUTE_MS) continue; // too little time this week for shares to mean anything
      checked++;
      for (const strand of STRANDS) {
        const share = state.strands.share[strand];
        expect(share, `day ${day} ${strand}`).toBeGreaterThanOrEqual(0.15);
        expect(share, `day ${day} ${strand}`).toBeLessThanOrEqual(0.35);
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('rule 1: language-focused work respects its cap (30 %; up to 40 % in the first ~10 hours)', () => {
    let studied = 0;
    for (const { state, day } of sim.days) {
      // Only days with study are checked. On a day off nothing is chosen, yet the shares still
      // move: the trailing week loses its oldest day, and whatever was in it.
      const before = studied;
      studied = state.fluency.studyMs;
      if (studied === before) continue;
      if (state.engine.windowMs < 60 * MINUTE_MS) continue;
      const cap = state.engine.languageCap;
      expect(cap).toBeGreaterThanOrEqual(0.3);
      expect(cap).toBeLessThanOrEqual(0.4);
      if (state.fluency.studyMs >= BOOTSTRAP_MS) expect(cap).toBe(0.3);
      expect(state.strands.share.language, `day ${day}`).toBeLessThanOrEqual(cap);
    }
  });

  it('rule 8: fluency work gets at least 15 % of the time', () => {
    for (const { state } of sim.days) {
      if (state.engine.windowMs >= 60 * MINUTE_MS)
        expect(state.strands.share.fluency).toBeGreaterThanOrEqual(0.15);
    }
  });

  it('rule 5: reviews stay under a quarter of active time, so retention stays at 0.90', () => {
    for (const { state } of sim.days) {
      if (state.engine.windowMs < 60 * MINUTE_MS) continue;
      expect((state.engine.kindMs['review'] ?? 0) / state.engine.windowMs).toBeLessThan(0.25);
      expect(state.engine.retention).toBe(0.9);
    }
  });

  it('rule 6: every sitting includes a task with a real-world goal', () => {
    for (const session of sim.sessions) {
      if (session.length >= 3) expect(session.some((plan) => plan.kind === 'task')).toBe(true);
    }
  });

  it('rule 7: a task that produced errors is followed at once by feedback on them', () => {
    let followed = 0;
    for (const session of sim.sessions) {
      for (let i = 0; i < session.length; i++) {
        if (session[i]!.kind === 'feedback') {
          // Straight after the task — or first thing next time, if the sitting ended with the task.
          if (i > 0) expect(session[i - 1]!.kind).toBe('task');
          else expect(sim.sessions[sim.sessions.indexOf(session) - 1]!.at(-1)!.kind).toBe('task');
          expect(session[i]!.seed.errorIds!.length).toBeLessThanOrEqual(3);
          followed++;
        }
      }
    }
    expect(followed).toBeGreaterThan(5);
  });

  it('rule 9: perception drills in every sitting of the first ~10 hours', () => {
    let studyMs = 0;
    for (const session of sim.sessions) {
      const early = studyMs < BOOTSTRAP_MS - HOUR_MS;
      if (early && session.length >= 6)
        expect(session.some((plan) => plan.kind === 'perception')).toBe(true);
      for (const plan of session) studyMs += plan.estMinutes * MINUTE_MS;
    }
  });

  it('never serves the same kind three times running', () => {
    for (const session of sim.sessions) {
      for (let i = 2; i < session.length; i++) {
        expect(
          session[i]!.kind === session[i - 1]!.kind && session[i]!.kind === session[i - 2]!.kind,
        ).toBe(false);
      }
    }
  });

  it('checkpoints come about every five study hours', () => {
    const hours = sim.final.fluency.studyMs / HOUR_MS;
    const taken = sim.final.engine.checkpoints;
    expect(taken).toBeGreaterThanOrEqual(Math.floor(hours / 5) - 1);
    expect(taken).toBeLessThanOrEqual(Math.floor(hours / 5));
    expect(sim.final.fluency.studyMs - sim.final.lastCheckpointAtStudyMs).toBeLessThan(
      CHECKPOINT_EVERY_MS + 45 * MINUTE_MS,
    );
  });

  it('new words arrive in frequency order with no gaps', () => {
    const packs = makePacks(lang);
    const tracked = packs.lexicon
      .filter((entry) => sim.final.items.has(entry.id))
      .map((entry) => entry.rank);
    expect(tracked.length).toBeGreaterThan(80);
    const top = packs.lexicon.slice(0, tracked.length).map((entry) => entry.rank);
    expect(tracked).toEqual(top);
  });

  it("the score rises towards the learner's true ability and does not overshoot it", () => {
    const { fluency } = sim.final;
    expect(fluency.score).toBeGreaterThan(theta * 100 * 0.45);
    expect(fluency.score).toBeLessThan(theta * 100 + 25);
    expect(fluency.peak).toBeLessThan(theta * 100 + 30);
    expect(fluency.lo).toBeLessThanOrEqual(fluency.score);
    expect(fluency.hi).toBeGreaterThanOrEqual(fluency.score);
    // The band narrows as evidence accumulates.
    const first = sim.days[0]!.state.fluency;
    expect(fluency.hi - fluency.lo).toBeLessThan(first.hi - first.lo);
  });

  it('plans that need a model say so, and only those', () => {
    for (const plan of sim.plans)
      expect(plan.needsModel).toBe(['story', 'culture', 'task', 'retell'].includes(plan.kind));
  });
});

describe('degraded set-ups over two weeks', () => {
  it('no model: only pack-driven kinds, balanced between reading, language-focused and fluency work', async () => {
    const sim = await simulate({
      lang: 'es',
      seed: 3,
      days: 14,
      engine,
      packs: makePacks('es'),
      hasModel: false,
    });
    const kinds = new Set(sim.plans.map((p) => p.kind));
    for (const kind of kinds)
      expect([
        'review',
        'perception',
        'shadow',
        'speedread',
        'checkpoint',
        'story',
        'culture',
      ]).toContain(kind);
    expect(kinds.has('story')).toBe(true);
    expect(kinds.has('culture')).toBe(true);
    expect(sim.plans.every((p) => !p.needsModel)).toBe(true);
    for (const { state } of sim.days.slice(4)) {
      // Readings from the packs are short: a modest share, not a quarter of the time.
      expect(state.strands.share.input).toBeGreaterThan(0.08);
      expect(state.strands.share.input).toBeLessThan(0.32);
      expect(state.strands.share.output).toBe(0);
      expect(state.strands.share.language).toBeGreaterThan(0.35);
      expect(state.strands.share.language).toBeLessThanOrEqual(0.6);
    }
    expect(sim.final.items.size).toBeGreaterThan(60); // words are still being learned
    expect(sim.final.engine.checkpoints).toBeGreaterThanOrEqual(1);
  });

  it('no model, no audio, no microphone (Mandarin): script, reviews and timed reading', async () => {
    const sim = await simulate({
      lang: 'zh',
      seed: 3,
      days: 10,
      engine,
      packs: makePacks('zh'),
      hasModel: false,
      canListen: false,
      canSpeak: false,
    });
    const kinds = new Set(sim.plans.map((p) => p.kind));
    for (const kind of kinds)
      expect(['script', 'review', 'speedread', 'checkpoint', 'story', 'culture']).toContain(kind);
    expect(kinds.has('script')).toBe(true);
    for (const plan of sim.plans) {
      expect(plan.skills).not.toContain('listening');
      expect(plan.skills).not.toContain('speaking');
    }
  });

  it('no microphone: the four strands still balance, and the score is not dragged down by the missing skill', async () => {
    const sim = await simulate({
      lang: 'fr',
      seed: 5,
      days: 20,
      engine,
      packs: makePacks('fr'),
      canSpeak: false,
      trueTheta: 0.9,
    });
    expect(sim.plans.some((p) => p.kind === 'shadow')).toBe(false);
    expect(sim.plans.some((p) => p.kind === 'task')).toBe(true);
    for (const { state } of sim.days.slice(5)) {
      for (const strand of STRANDS) {
        expect(state.strands.share[strand]).toBeGreaterThanOrEqual(0.15);
        expect(state.strands.share[strand]).toBeLessThanOrEqual(0.35);
      }
    }
    const { abilities, fluency } = sim.final;
    expect(abilities.speaking.n).toBe(0); // no speaking evidence at all …
    expect(abilities.speaking.theta).toBeGreaterThan(0.3); // … so it leans on writing, a little lower
    expect(abilities.speaking.theta).toBeLessThan(abilities.writing.theta);
    expect(abilities.speaking.sigma).toBeGreaterThan(abilities.writing.sigma);
    expect(fluency.score).toBeGreaterThan(45);
  });
});

describe('a learner who placed themselves too high', () => {
  it('is brought down to their real level by evidence, without ever having been stuck at the peak', async () => {
    const log = new Log();
    log.append(engine.placementEvents({ lang: 'pt', selfReport: 'B2' }), T0 - HOUR_MS);
    const sim = await simulate({
      lang: 'pt',
      seed: 11,
      days: 30,
      engine,
      packs: makePacks('pt', { words: 1200 }),
      trueTheta: 2,
      log,
      profile: { ...(await import('./profile')).emptyProfile(), startedLevel: { pt: 'B2' } },
    });
    const start = sim.days[0]!.state.fluency.score;
    const end = sim.final.fluency.score;
    expect(start).toBeGreaterThan(280);
    expect(end).toBeLessThan(start - 50);
    expect(end).toBeGreaterThan(170);
    expect(sim.final.fluency.peak).toBeGreaterThan(end + 50); // the peak marker remembers; the score does not pretend
    // The self-report was checked early.
    expect(
      sim.sessions
        .slice(0, 3)
        .flat()
        .some((p) => p.kind === 'checkpoint'),
    ).toBe(true);
  });
});
