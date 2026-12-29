import { describe, expect, it } from 'vitest';
import { scoreToCefr } from '@/contracts/difficulty';
import { SKILLS, type NewEvent } from '@/contracts/learner';
import { headline } from './ability';
import { createEngine } from './engine';
import { DAY_MS, HOUR_MS, MINUTE_MS } from './params';
import * as record from './record';
import { Log, T0, make, makePacks, simulate } from './testkit';

const engine = createEngine({ timeZone: 'UTC' });

/** Evidence on all four skills at once. */
function allSkills(
  b: number,
  score: number,
  weight = 1,
  origin: 'task' | 'placement' = 'task',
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

  it('time away takes nothing: the estimate stands exactly where it was, and only the band widens', async () => {
    const { packs, sim } = await learner();
    const before = engine.reduce('es', sim.log.events, packs.lexicon, sim.end);
    let previous = before;
    for (const days of [7, 30, 120, 365]) {
      const later = engine.reduce('es', sim.log.events, packs.lexicon, sim.end + days * DAY_MS);
      // The estimate has not moved, however long the break …
      expect(later.fluency.score).toBe(before.fluency.score);
      expect(later.fluency.peak).toBe(before.fluency.peak);
      expect(later.fluency.cefr).toBe(before.fluency.cefr);
      expect(later.fluency.lastMeasuredAt).toBe(before.fluency.lastMeasuredAt);
      for (const skill of SKILLS)
        expect(later.abilities[skill].theta).toBe(before.abilities[skill].theta);
      expect(later.engine.lexical).toEqual(before.engine.lexical);
      // … but we are less sure of it: the band is wider, around the same centre.
      expect(later.fluency.hi - later.fluency.lo).toBeGreaterThan(
        previous.fluency.hi - previous.fluency.lo,
      );
      expect(later.fluency.lo).toBeLessThan(later.fluency.score);
      expect(later.fluency.hi).toBeGreaterThan(later.fluency.score);
      // Every day of the break is on the chart: the same score, marked as not measured.
      const added = later.fluency.history.slice(before.fluency.history.length);
      expect(added.length).toBe(days);
      for (const point of added) {
        expect(point.score).toBe(before.fluency.score);
        expect(point.measured).toBe(false);
        expect(point.studyMs).toBe(0);
      }
      previous = later;
    }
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

  it('ten words failed in a retention test cost exactly ten words, and nothing more by the next day', async () => {
    const { packs, sim } = await learner();
    const lastTs = Math.max(...sim.log.events.map((e) => e.ts));
    // A day later, so that each review is a retention test and not practice.
    const now = lastTs + DAY_MS;
    const before = engine.reduce('es', sim.log.events, packs.lexicon, now);
    const victims = [...before.items.values()]
      .filter((i) => i.kind === 'lex' && i.held)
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
          now: now - MINUTE_MS + i * 1000,
        }),
        now,
      );
    });
    const after = engine.reduce('es', log.events, packs.lexicon, now);
    // Ten held words fewer, each worth what one word is worth at this learner's vocabulary.
    expect(after.engine.lexical.words).toBe(before.engine.lexical.words - 10);
    expect(after.engine.lexical.lapsed).toBe(before.engine.lexical.lapsed + 10);
    const drop = before.fluency.score - after.fluency.score;
    expect(drop).toBeGreaterThan(0.5);
    expect(drop).toBeLessThan(5); // a measured dip, not a collapse
    expect(after.fluency.history.at(-1)!.measured).toBe(true);
    // Memory registers every one of them too: that is what drives scheduling.
    for (const victim of victims) {
      const item = after.items.get(victim.itemId)!;
      expect(item.lapses).toBe(victim.lapses + 1);
      expect(item.stability).toBeLessThan(victim.stability);
      expect(item.dueAt).toBeLessThan(victim.dueAt);
      expect(item.held).toBe(false);
    }
    // Left alone, they cost no more tomorrow, or in a year: only another test can change it.
    for (const days of [1, 365]) {
      const later = engine.reduce('es', log.events, packs.lexicon, now + days * DAY_MS);
      expect(later.fluency.score).toBe(after.fluency.score);
    }
  });

  it('what the learner may have forgotten is never assumed: memory is predicted to choose material, not to score', () => {
    const log = new Log();
    log.append(allSkills(1, 0.5, 1, 'placement'), T0);
    for (let rank = 1; rank <= 30; rank++) {
      log.append([make.intro('es', `lex:es:w${rank}|noun`)], T0 + 1000 + rank);
      log.append([make.review('es', `lex:es:w${rank}|noun`, 3)], T0 + MINUTE_MS + rank);
      // The next day each is recalled again: a retention test, passed.
      log.append([make.review('es', `lex:es:w${rank}|noun`, 3)], T0 + DAY_MS + rank);
    }
    const soon = engine.reduce('es', log.events, [], T0 + DAY_MS + HOUR_MS);
    const muchLater = engine.reduce('es', log.events, [], T0 + 400 * DAY_MS);
    expect(soon.engine.lexical.words).toBe(30);
    // FSRS expects most of them to be gone after 400 days, and material is chosen accordingly …
    expect(engine.pKnown(soon, 'lex:es:w1|noun', 1, T0 + DAY_MS + HOUR_MS)).toBeGreaterThan(0.85);
    expect(engine.pKnown(muchLater, 'lex:es:w1|noun', 1, T0 + 400 * DAY_MS)).toBeLessThan(0.6);
    // … but nobody has scored the learner since, so the score is what it was.
    expect(muchLater.fluency.score).toBe(soon.fluency.score);
    expect(muchLater.engine.lexical).toEqual(soon.engine.lexical);
    expect(muchLater.fluency.vocabEstimate).toEqual(soon.fluency.vocabEstimate);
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
    expect(ground.fluency.lastMeasuredAt).toBe(base.fluency.lastMeasuredAt);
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

  it('is not smoothed: every day shows the headline of the levels as they stood, and a day without scoring repeats it', () => {
    for (const gap of [1, 5]) {
      const log = new Log();
      log.append(allSkills(1, 0.5, 1, 'placement'), T0);
      const first = engine.reduce('es', log.events, [], T0 + HOUR_MS);
      expect(first.fluency.score).toBeCloseTo(headline(first.abilities), 1);
      // A placement says where to start; it is not the learner being scored.
      expect(first.fluency.history.map((p) => p.measured)).toEqual([false]);
      expect(first.fluency.lastMeasuredAt).toBeUndefined();

      // Nothing happens for `gap` days: the score stands still.
      const idle = engine.reduce('es', log.events, [], T0 + gap * DAY_MS - HOUR_MS);
      expect(idle.fluency.score).toBe(first.fluency.score);

      // Scored well above the estimate: the whole of what the answers say shows that day.
      log.append(allSkills(3, 1, 3), T0 + gap * DAY_MS);
      const second = engine.reduce('es', log.events, [], T0 + gap * DAY_MS + HOUR_MS);
      expect(headline(second.abilities)).toBeGreaterThan(headline(first.abilities) + 15);
      expect(second.fluency.score).toBeCloseTo(headline(second.abilities), 1);
      expect(second.fluency.history.at(-1)!.measured).toBe(true);
      expect(second.fluency.lastMeasuredAt).toBe(log.events.at(-1)!.ts);
      // The days in between carried the first value, unmeasured.
      const between = second.fluency.history.slice(1, -1);
      expect(between).toHaveLength(gap - 1);
      for (const point of between) {
        expect(point.score).toBe(first.fluency.score);
        expect(point.measured).toBe(false);
      }

      // Scored exactly as that level predicts the next day: nothing moves.
      log.append(
        SKILLS.map((skill) => make.evidence('es', skill, second.abilities[skill].theta, 0.5, 1)),
        T0 + (gap + 1) * DAY_MS,
      );
      const third = engine.reduce('es', log.events, [], T0 + (gap + 1) * DAY_MS + HOUR_MS);
      expect(third.fluency.score).toBeCloseTo(second.fluency.score, 1);
      expect(third.fluency.history.at(-1)!.measured).toBe(true);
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
