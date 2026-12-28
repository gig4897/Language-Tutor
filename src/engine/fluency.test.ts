import { describe, expect, it } from 'vitest';
import { scoreToCefr } from '@/contracts/difficulty';
import { SKILLS, type NewEvent } from '@/contracts/learner';
import { headline } from './ability';
import { createEngine } from './engine';
import { DAY_MS, HOUR_MS, MINUTE_MS, SMOOTHING_DAYS } from './params';
import * as record from './record';
import { Log, T0, make, makePacks, simulate } from './testkit';

const engine = createEngine({ timeZone: 'UTC' });

/** Evidence on all four skills at once. */
function allSkills(
  b: number,
  score: number,
  weight = 1,
  origin: 'checkpoint' | 'placement' = 'checkpoint',
): NewEvent[] {
  return SKILLS.map((skill) => make.evidence('es', skill, b, score, weight, origin));
}

describe('headline', () => {
  it('is 100 × (0.30 L + 0.30 S + 0.20 R + 0.20 W) of the reported abilities, with its CEFR label', () => {
    const log = new Log();
    log.append(engine.placementEvents({ lang: 'es', selfReport: 'A2' }), T0);
    const state = engine.reduce('es', log.events, [], T0 + HOUR_MS);
    const a = state.abilities;
    const expected =
      100 *
      (0.3 * a.listening.theta +
        0.3 * a.speaking.theta +
        0.2 * a.reading.theta +
        0.2 * a.writing.theta);
    expect(state.fluency.score).toBeCloseTo(expected, 1);
    expect(state.fluency.bySkill).toBe(state.abilities);
    expect(state.fluency.cefr).toBe(scoreToCefr(state.fluency.score).cefr);
    expect(state.fluency.cefr).toBe('A1'); // a self-reported A2 is "working in A2": A1 achieved
    expect(state.fluency.levelProgress).toBeCloseTo(scoreToCefr(state.fluency.score).progress, 3);
    expect(state.fluency.lo).toBeLessThan(state.fluency.score);
    expect(state.fluency.hi).toBeGreaterThan(state.fluency.score);
  });

  it('stays within 0–600', () => {
    const log = new Log();
    for (let i = 0; i < 40; i++) log.append(allSkills(7, 1, 5, 'placement'), T0 + i);
    const top = engine.reduce('es', log.events, [], T0 + HOUR_MS);
    expect(top.fluency.score).toBe(600);
    expect(top.fluency.hi).toBe(600);
    expect(top.fluency.cefr).toBe('C2');
    expect(top.fluency.hoursToNext).toBeNull();
  });
});

describe('honest, but not demoralising', () => {
  async function learner() {
    const packs = makePacks('es');
    const log = new Log();
    log.append(engine.placementEvents({ lang: 'es', selfReport: 'A2' }), T0 - HOUR_MS);
    const sim = await simulate({
      lang: 'es',
      seed: 12,
      days: 12,
      engine,
      packs,
      log,
      trueTheta: 1.4,
      skip: 0.1,
    });
    return { packs, sim };
  }

  it("slips with time away: today's estimate declines and the band widens; the evidence stays", async () => {
    const { packs, sim } = await learner();
    const before = engine.reduce('es', sim.log.events, packs.lexicon, sim.end);
    let previous = before;
    for (const days of [7, 30, 120, 365]) {
      const later = engine.reduce('es', sim.log.events, packs.lexicon, sim.end + days * DAY_MS);
      // The estimate is lower than before the break, and lower the longer the break …
      expect(later.fluency.score).toBeLessThan(previous.fluency.score);
      expect(later.fluency.awayLoss!).toBeGreaterThan(previous.fluency.awayLoss!);
      expect(later.fluency.atLastStudy).toBe(before.fluency.atLastStudy);
      // … the band is wider …
      expect(later.fluency.hi - later.fluency.lo).toBeGreaterThan(
        previous.fluency.hi - previous.fluency.lo,
      );
      // … the peak marker has not moved, and what the evidence supports is exactly what it was.
      expect(later.fluency.peak).toBe(before.fluency.peak);
      for (const skill of SKILLS) {
        expect(later.engine.evidenced[skill].theta).toBe(before.engine.evidenced[skill].theta);
        expect(later.abilities[skill].theta).toBeLessThan(before.abilities[skill].theta);
      }
      // Every day of the break is on the chart, each no higher than the one before.
      const added = later.fluency.history.slice(before.fluency.history.length);
      expect(added.length).toBe(days);
      let last = before.fluency.score;
      for (const point of added) {
        expect(point.score).toBeLessThanOrEqual(last);
        expect(point.studyMs).toBe(0);
        last = point.score;
      }
      previous = later;
    }
    // Not to nothing: a year away takes a part of it, not all of it.
    expect(previous.fluency.score).toBeGreaterThan(before.fluency.score * 0.7);
  });

  it('after a break, new evidence moves the estimate as it always does', async () => {
    const { packs, sim } = await learner();
    const back = sim.end + 200 * DAY_MS;
    const idle = engine.reduce('es', sim.log.events, packs.lexicon, back);
    const log = new Log('device-b');
    log.events.push(...sim.log.events);
    log.append(allSkills(0.5, 0, 1), back + HOUR_MS); // came back rusty
    const rusty = engine.reduce('es', log.events, packs.lexicon, back + 2 * HOUR_MS);
    expect(rusty.fluency.score).toBeLessThan(idle.fluency.score);
  });

  it('is not a ratchet: evidence of lower ability lowers the score, and the peak marker stays', () => {
    const log = new Log();
    log.append(engine.placementEvents({ lang: 'es', selfReport: 'B1' }), T0);
    const high = engine.reduce('es', log.events, [], T0 + HOUR_MS);
    expect(high.fluency.score).toBeGreaterThan(200);

    for (let day = 1; day <= 30; day++) log.append(allSkills(1.2, 0, 1), T0 + day * DAY_MS); // fails easy material daily
    const low = engine.reduce('es', log.events, [], T0 + 31 * DAY_MS);
    expect(low.fluency.score).toBeLessThan(high.fluency.score - 80);
    expect(low.fluency.peak).toBe(high.fluency.peak);
    expect(low.fluency.peak).toBeGreaterThan(low.fluency.score);
    const scores = low.fluency.history.map((p) => p.score);
    for (let i = 2; i < scores.length; i++) expect(scores[i]!).toBeLessThanOrEqual(scores[i - 1]!);

    // … and it can come back up.
    for (let day = 31; day <= 60; day++) log.append(allSkills(2.5, 1, 1), T0 + day * DAY_MS);
    const again = engine.reduce('es', log.events, [], T0 + 61 * DAY_MS);
    expect(again.fluency.score).toBeGreaterThan(low.fluency.score + 50);
  });

  it('a lapse on a study day — or a whole bad day of them — does not jolt the score', async () => {
    const { packs, sim } = await learner();
    const lastTs = Math.max(...sim.log.events.map((e) => e.ts));
    const now = lastTs + 10 * MINUTE_MS;
    const before = engine.reduce('es', sim.log.events, packs.lexicon, now);
    // The most established words the learner has: failing them is the worst that can happen in a review.
    const victims = [...before.items.values()]
      .filter((i) => i.kind === 'lex' && i.stability > 0)
      .sort((a, b) => b.stability - a.stability)
      .slice(0, 10);
    expect(victims.length).toBe(10);
    const log = new Log('device-b');
    log.events.push(...sim.log.events);
    victims.forEach((victim, i) => {
      log.append(
        record.review({
          state: before,
          itemId: victim.itemId,
          prompt: 'produce',
          skill: 'speaking',
          rating: 1,
          ms: 5000,
          assisted: false,
          now: lastTs + MINUTE_MS + i * 1000,
        }),
        now,
      );
    });
    const after = engine.reduce('es', log.events, packs.lexicon, now);
    // Reviews never move what the evidence says …
    expect(after.engine.evidenced).toEqual(before.engine.evidenced);
    // … and a failed word has just been seen again, so today's estimate does not drop either.
    expect(after.fluency.score).toBeGreaterThanOrEqual(before.fluency.score);
    expect(after.fluency.score - before.fluency.score).toBeLessThan(0.5);
    // Memory registers every one of them: that is what drives scheduling.
    for (const victim of victims) {
      const item = after.items.get(victim.itemId)!;
      expect(item.lapses).toBe(victim.lapses + 1);
      expect(item.stability).toBeLessThan(victim.stability);
      expect(item.dueAt).toBeLessThan(victim.dueAt);
    }
    // Left unrelearned, ten freshly failed words cost a fraction of a point by the next day.
    const nextDay = engine.reduce('es', log.events, packs.lexicon, now + DAY_MS);
    const untouched = engine.reduce('es', sim.log.events, packs.lexicon, now + DAY_MS);
    expect(untouched.fluency.score - nextDay.fluency.score).toBeGreaterThanOrEqual(0);
    expect(untouched.fluency.score - nextDay.fluency.score).toBeLessThan(1.5);
  });

  it('memory decay is what lowers the estimate — and only for words the learner has recalled', () => {
    const log = new Log();
    log.append(allSkills(1, 0.5, 1, 'placement'), T0);
    const withoutWords = engine.reduce('es', log.events, [], T0 + 400 * DAY_MS);
    expect(withoutWords.fluency.awayLoss).toBe(0); // nothing learned here, nothing to forget

    for (let rank = 1; rank <= 30; rank++) {
      log.append([make.intro('es', `lex:es:w${rank}|noun`)], T0 + 1000 + rank);
      log.append([make.review('es', `lex:es:w${rank}|noun`, 3)], T0 + MINUTE_MS + rank);
    }
    const soon = engine.reduce('es', log.events, [], T0 + HOUR_MS);
    const muchLater = engine.reduce('es', log.events, [], T0 + 400 * DAY_MS);
    expect(soon.fluency.awayLoss).toBe(0);
    expect(engine.pKnown(muchLater, 'lex:es:w1|noun', 1, T0 + 400 * DAY_MS)).toBeLessThan(0.6);
    expect(muchLater.fluency.awayLoss).toBeGreaterThan(0.5);
    expect(muchLater.fluency.score).toBeLessThan(soon.fluency.score);
    expect(muchLater.engine.memory.expected).toBeLessThan(soon.engine.memory.expected);
  });

  it('never depends on time on the app', async () => {
    const { packs, sim } = await learner();
    const base = engine.reduce('es', sim.log.events, packs.lexicon, sim.end);
    const log = new Log('grinder');
    log.events.push(...sim.log.events);
    // Fifty more two-hour sessions on the clock, with no evidence of anything.
    for (let i = 0; i < 50; i++)
      log.append(
        [make.activity('es', 'story', 120, { activityId: `grind-${i}` })],
        T0 + DAY_MS + i * 5 * HOUR_MS,
      );
    const ground = engine.reduce('es', log.events, packs.lexicon, sim.end);
    expect(ground.fluency.studyMs).toBeGreaterThan(base.fluency.studyMs + 90 * HOUR_MS);
    expect(ground.fluency.score).toBe(base.fluency.score);
    expect(ground.fluency.lo).toBe(base.fluency.lo);
    expect(ground.fluency.hi).toBe(base.fluency.hi);
    expect(ground.fluency.peak).toBe(base.fluency.peak);
    // Day for day the same estimate and band; only the study time shown per day differs.
    const estimate = (state: typeof base) =>
      state.fluency.history.map(({ day, score, lo, hi }) => ({ day, score, lo, hi }));
    expect(estimate(ground)).toEqual(estimate(base));
    expect(ground.fluency.awayLoss).toBe(base.fluency.awayLoss);
    for (const skill of SKILLS) expect(ground.abilities[skill]).toEqual(base.abilities[skill]);
  });
});

describe('history', () => {
  it('has one point per local day from the first event to today, with the band around the score', async () => {
    const packs = makePacks('es');
    const sim = await simulate({ lang: 'es', seed: 2, days: 9, engine, packs, skip: 0.3 });
    const { history } = sim.final.fluency;
    expect(history[0]!.day).toBe('2026-01-05');
    expect(history[history.length - 1]!.day).toBe('2026-01-14'); // `end` is midnight after day 9
    expect(history.length).toBe(10);
    for (let i = 1; i < history.length; i++) {
      const gap = Date.parse(history[i]!.day) - Date.parse(history[i - 1]!.day);
      expect(gap).toBe(DAY_MS);
    }
    for (const point of history) {
      expect(point.lo).toBeGreaterThanOrEqual(0);
      expect(point.lo).toBeLessThanOrEqual(point.score);
      expect(point.hi).toBeGreaterThanOrEqual(point.score);
      expect(point.hi).toBeLessThanOrEqual(600);
    }
    expect(sim.final.fluency.score).toBe(history[history.length - 1]!.score);
    expect(sim.final.fluency.peak).toBe(Math.max(...history.map((p) => p.score)));
  });

  it("buckets days in the learner's local time (time zone injectable)", () => {
    const log = new Log();
    log.append(allSkills(1, 1), Date.UTC(2026, 0, 5, 23, 30)); // 23:30 UTC on Monday the 5th
    const now = Date.UTC(2026, 0, 5, 23, 45);
    const dayIn = (timeZone: string) =>
      createEngine({ timeZone })
        .reduce('es', log.events, [], now)
        .fluency.history.map((p) => p.day);
    expect(dayIn('UTC')).toEqual(['2026-01-05']);
    expect(dayIn('Asia/Kolkata')).toEqual(['2026-01-06']); // 05:00 next morning
    expect(dayIn('America/Los_Angeles')).toEqual(['2026-01-05']); // 15:30 the same day
    expect(dayIn('Pacific/Auckland')).toEqual(['2026-01-06']);
    expect(
      createEngine({ timeZone: 'Asia/Kolkata' }).reduce('es', log.events, [], now).engine.timeZone,
    ).toBe('Asia/Kolkata');
  });

  it('smooths the evidence over study days: a jump moves the score a share at a time, days away not counting', () => {
    const alpha = 2 / (SMOOTHING_DAYS + 1);
    for (const gap of [1, 5]) {
      const log = new Log();
      log.append(allSkills(1, 0.5, 1, 'placement'), T0);
      const first = engine.reduce('es', log.events, [], T0 + HOUR_MS);
      const raw1 = headline(first.abilities);
      expect(first.fluency.score).toBeCloseTo(raw1, 1); // the first evidence day is taken as it is

      // Nothing happens for `gap` days: the score stands still (there is nothing to forget here).
      const idle = engine.reduce('es', log.events, [], T0 + gap * DAY_MS - HOUR_MS);
      expect(idle.fluency.score).toBe(first.fluency.score);

      log.append(allSkills(3, 1, 3), T0 + gap * DAY_MS);
      const second = engine.reduce('es', log.events, [], T0 + gap * DAY_MS + HOUR_MS);
      const raw2 = headline(second.abilities);
      expect(raw2).toBeGreaterThan(raw1 + 15);
      expect(second.fluency.score).toBeCloseTo(raw1 + alpha * (raw2 - raw1), 1);

      // A second study day closes another share of what is left.
      log.append(allSkills(second.abilities.reading.theta, 0.5, 0.01), T0 + (gap + 1) * DAY_MS);
      const third = engine.reduce('es', log.events, [], T0 + (gap + 1) * DAY_MS + HOUR_MS);
      const raw3 = headline(third.abilities);
      expect(third.fluency.score).toBeCloseTo(
        second.fluency.score + alpha * (raw3 - second.fluency.score),
        0,
      );
      expect(third.fluency.score).toBeLessThan(raw3);
    }
  });
});

describe('secondary numbers', () => {
  it('wordsKnown counts words with solid evidence only', async () => {
    const packs = makePacks('es');
    const sim = await simulate({ lang: 'es', seed: 9, days: 35, engine, packs, skip: 0.1 });
    const known = [...sim.final.items.values()].filter(
      (i) => i.stage === 'known' && i.kind === 'lex',
    );
    expect(sim.final.fluency.wordsKnown).toBe(known.length);
    expect(known.length).toBeGreaterThan(5);
    expect(known.length).toBeLessThan(sim.final.items.size / 2); // most items are still on their way
    for (const item of known) {
      expect(item.recalls).toBeGreaterThanOrEqual(2);
      expect(item.credits).toBeGreaterThanOrEqual(10);
      expect(item.stability).toBeGreaterThanOrEqual(21);
    }
  });

  it('vocabEstimate is null until there is something to go on, then a range around a value', () => {
    expect(engine.reduce('es', [], [], T0).fluency.vocabEstimate).toBeNull();

    const log = new Log();
    log.append([make.activity('es', 'checkpoint', 3)], T0);
    log.append(
      [
        {
          type: 'checkpoint.completed',
          lang: 'es',
          vocabEstimate: 800,
          falseAlarmRate: 0.1,
          atStudyMs: 3 * MINUTE_MS,
        },
      ],
      T0 + 1,
    );
    const state = engine.reduce('es', log.events, [], T0 + HOUR_MS);
    const estimate = state.fluency.vocabEstimate!;
    expect(estimate.value).toBe(800);
    expect(estimate.lo).toBeLessThan(800);
    expect(estimate.hi).toBeGreaterThan(800);
    expect(state.lastCheckpointAtStudyMs).toBe(3 * MINUTE_MS);

    // With more study after the checkpoint, the estimate leans on the ability model instead.
    for (let i = 0; i < 30; i++)
      log.append(
        [make.activity('es', 'story', 60, { activityId: `s${i}` })],
        T0 + (i + 1) * HOUR_MS,
      );
    const later = engine.reduce('es', log.events, [], T0 + 40 * HOUR_MS);
    expect(later.fluency.vocabEstimate!.value).toBeLessThan(200);
  });

  it('a noisy yes/no test (many false alarms) gives a wider range', () => {
    const estimate = (falseAlarmRate: number) => {
      const log = new Log();
      log.append(
        [
          {
            type: 'checkpoint.completed',
            lang: 'es',
            vocabEstimate: 1000,
            falseAlarmRate,
            atStudyMs: 0,
          },
        ],
        T0,
      );
      return engine.reduce('es', log.events, [], T0 + 1).fluency.vocabEstimate!;
    };
    const clean = estimate(0);
    const noisy = estimate(0.4);
    expect(noisy.hi - noisy.lo).toBeGreaterThan(clean.hi - clean.lo);
  });

  it('the model estimate follows receptive ability down the frequency list and never undercuts wordsKnown', () => {
    const log = new Log();
    log.append(engine.placementEvents({ lang: 'es', selfReport: 'B1' }), T0);
    for (let i = 0; i < 30; i++)
      log.append(
        [
          make.evidence('es', 'reading', 2.4, 0.5, 1),
          make.evidence('es', 'listening', 2.4, 0.5, 1),
        ],
        T0 + 1000 + i,
      );
    const estimate = engine.reduce('es', log.events, [], T0 + HOUR_MS).fluency.vocabEstimate!;
    expect(estimate.value).toBeGreaterThan(1200);
    expect(estimate.value).toBeLessThan(2200);
    expect(estimate.lo).toBeLessThanOrEqual(estimate.value);
    expect(estimate.hi).toBeGreaterThanOrEqual(estimate.value);
  });

  it('hoursToNext is null until there is enough study and progress, then a sane range', async () => {
    const packs = makePacks('es');
    const early = await simulate({ lang: 'es', seed: 3, days: 3, engine, packs });
    expect(early.final.fluency.studyMs).toBeLessThan(5 * HOUR_MS);
    expect(early.final.fluency.hoursToNext).toBeNull();

    const long = await simulate({ lang: 'es', seed: 3, days: 30, engine, packs, trueTheta: 1.2 });
    const range = long.final.fluency.hoursToNext!;
    expect(range).not.toBeNull();
    expect(range.lo).toBeGreaterThanOrEqual(1);
    expect(range.hi).toBeGreaterThanOrEqual(range.lo);
    expect(range.hi).toBeLessThanOrEqual(5000);
  });

  it('hoursToNext stays null for a learner whose score is not rising', async () => {
    const packs = makePacks('es', { words: 1200 });
    const log = new Log();
    log.append(engine.placementEvents({ lang: 'es', selfReport: 'B2' }), T0 - HOUR_MS); // over-placed
    const sim = await simulate({ lang: 'es', seed: 6, days: 20, engine, packs, log, trueTheta: 2 });
    expect(sim.final.fluency.studyMs).toBeGreaterThan(5 * HOUR_MS);
    expect(sim.final.fluency.score).toBeLessThan(sim.final.fluency.peak);
    expect(sim.final.fluency.hoursToNext).toBeNull();
  });

  it('studyMs adds up active time, clamping absurd values', () => {
    const log = new Log();
    log.append(
      [
        make.activity('es', 'story', 5, { activityId: 'a' }),
        make.activity('es', 'checkpoint', 3, { activityId: 'b' }),
      ],
      T0,
    );
    log.append(
      [{ ...make.activity('es', 'task', 1, { activityId: 'c' }), ms: 99 * HOUR_MS } as NewEvent],
      T0 + 1,
    );
    log.append(
      [{ ...make.activity('es', 'task', 1, { activityId: 'd' }), ms: -500 } as NewEvent],
      T0 + 2,
    );
    expect(engine.reduce('es', log.events, [], T0 + 10).fluency.studyMs).toBe(
      8 * MINUTE_MS + 2 * HOUR_MS,
    );
  });
});
