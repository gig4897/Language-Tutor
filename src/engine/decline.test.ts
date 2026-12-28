/**
 * Fluency slips without practice (owner decision): the estimate declines during time away,
 * driven by the learner's own predicted forgetting, and recovers as they return.
 */
import { describe, expect, it } from 'vitest';
import type { LangCode } from '@/contracts/languages';
import { SKILLS, type NewEvent } from '@/contracts/learner';
import { headline } from './ability';
import { createEngine } from './engine';
import { DAY_MS, DECLINE_SKILL_FACTOR, HOUR_MS, MINUTE_MS } from './params';
import * as record from './record';
import type { EngineState } from './state';
import {
  Log,
  T0,
  learnOnSchedule,
  make,
  makePacks,
  mulberry32,
  serialise,
  shuffled,
  simulate,
} from './testkit';
import { lexicalLevel, memoryPicture, vocabularyAt } from './vocabulary';

const engine = createEngine({ timeZone: 'UTC' });
const LANG: LangCode = 'es';

/** Evidence that puts all four skills at `level`. */
function evidenceAt(level: number): NewEvent[] {
  const events: NewEvent[] = [];
  for (let i = 0; i < 24; i++)
    for (const skill of SKILLS)
      events.push(make.evidence(LANG, skill, level, 0.5, 1, 'checkpoint'));
  return events;
}

interface Learner {
  log: Log;
  /** The moment they stopped studying. */
  left: number;
  words: string[];
}

/** A beginner: 150 words met over the last four weeks, abilities around 0.7. Young, fragile memories. */
function beginner(): Learner {
  const log = new Log();
  const left = T0 + 28 * DAY_MS;
  const words = learnOnSchedule(log, LANG, { words: 150, from: T0, until: left });
  log.append(evidenceAt(0.7), left - HOUR_MS);
  log.append([make.activity(LANG, 'story', 20)], left - 30 * MINUTE_MS);
  return { log, left, words };
}

let veteran: Learner | null = null;

/**
 * An established learner: 2,500 words met over two years, abilities around 3.0. Mostly stable
 * memories. Built once and shared: no test changes this log.
 */
function established(): Learner {
  if (veteran) return veteran;
  veteran = buildEstablished();
  return veteran;
}

function buildEstablished(): Learner {
  const log = new Log();
  const left = T0 + 730 * DAY_MS;
  const words = learnOnSchedule(log, LANG, { words: 2500, from: T0, until: left });
  log.append(evidenceAt(3), left - HOUR_MS);
  log.append([make.activity(LANG, 'story', 20)], left - 30 * MINUTE_MS);
  return { log, left, words };
}

const at = (learner: Learner, daysAway: number): EngineState =>
  engine.reduce(LANG, learner.log.events, [], learner.left + daysAway * DAY_MS);

/** The history points of the days after the learner left, up to `daysAway`. */
function breakPoints(learner: Learner, daysAway: number) {
  const history = at(learner, daysAway).fluency.history;
  return history.slice(history.length - daysAway - 1);
}

describe('while the learner keeps up', () => {
  it('nothing is lost: the estimate is exactly what the evidence says', () => {
    for (const learner of [beginner(), established()]) {
      const state = at(learner, 0.02);
      expect(state.engine.memory.slipping).toBeLessThan(0.01);
      expect(state.fluency.awayLoss).toBe(0);
      for (const skill of SKILLS)
        expect(state.abilities[skill].theta).toBeCloseTo(state.engine.evidenced[skill].theta, 4);
      expect(state.fluency.score).toBeCloseTo(headline(state.engine.evidenced), 0);
    }
  });

  it('the memory picture adds up', () => {
    const state = at(established(), 0.02);
    const { tracked, expected, slipping, untracked } = state.engine.memory;
    expect(tracked).toBe(2500);
    expect(untracked).toBe(0);
    expect(expected).toBeGreaterThan(0.93 * tracked); // a kept-up collection holds well over 90 %
    expect(expected).toBeLessThanOrEqual(tracked);
    expect(slipping).toBeGreaterThanOrEqual(0);
  });
});

describe('a 60-day break', () => {
  it('shows a smooth, monotonic decline', () => {
    for (const learner of [beginner(), established()]) {
      const points = breakPoints(learner, 60);
      expect(points).toHaveLength(61);
      const scores = points.map((p) => p.score);
      // Monotonic: never up, and lower at the end than at the start.
      for (let i = 1; i < scores.length; i++)
        expect(scores[i]!).toBeLessThanOrEqual(scores[i - 1]!);
      expect(scores[60]!).toBeLessThan(scores[0]!);
      // Smooth: no day takes more than a small part of the whole decline.
      const total = scores[0]! - scores[60]!;
      for (let i = 1; i < scores.length; i++)
        expect(scores[i - 1]! - scores[i]!).toBeLessThanOrEqual(Math.max(0.2, total * 0.12));
    }
  });

  it('…and flattens', () => {
    // The decline starts gently (nothing is overdue on the day the learner leaves), gathers as
    // words fall due, and then flattens: FSRS forgetting is a power law, and what is left is
    // what was learned best. For a beginner the whole curve fits into half a year.
    const fragile = breakPoints(beginner(), 180).map((p) => p.score);
    const lost = (from: number, to: number) => fragile[from]! - fragile[to]!;
    expect(lost(0, 60)).toBeGreaterThan(lost(60, 120));
    expect(lost(60, 120)).toBeGreaterThan(lost(120, 180));
    expect(lost(120, 180)).toBeGreaterThan(0);
    expect(lost(0, 60)).toBeGreaterThan(2 * lost(120, 180));
    // An established learner's words fall due over months and years; their (much smaller)
    // decline flattens on that scale — see the next test.
  });

  it('never goes to zero: stable knowledge persists, however long the break', () => {
    const veteran = established();
    const start = at(veteran, 0.02).fluency.score;
    const after = (days: number) => at(veteran, days).fluency.score;
    expect(after(60)).toBeGreaterThan(start * 0.97);
    expect(after(365)).toBeGreaterThan(start * 0.85);
    expect(after(3 * 365)).toBeGreaterThan(start * 0.7);
    expect(after(10 * 365)).toBeGreaterThan(start * 0.55);
    // And it keeps flattening: the third year costs less than the first.
    expect(after(730) - after(1095)).toBeLessThan(start - after(365));

    const novice = beginner();
    const novStart = at(novice, 0.02).fluency.score;
    expect(at(novice, 60).fluency.score).toBeGreaterThan(novStart * 0.7);
    expect(at(novice, 10 * 365).fluency.score).toBeGreaterThan(novStart * 0.3);
  }, 30_000);

  it('costs a beginner with fragile knowledge proportionally more than an established learner', () => {
    const share = (learner: Learner, days: number) => {
      const before = at(learner, 0.02).fluency.score;
      return (before - at(learner, days).fluency.score) / before;
    };
    for (const days of [30, 60, 180]) {
      const fragile = share(beginner(), days);
      const stable = share(established(), days);
      expect(fragile).toBeGreaterThan(0.01);
      expect(stable).toBeGreaterThanOrEqual(0);
      expect(fragile).toBeGreaterThan(stable * 2);
    }
  });

  it('widens the band as well as lowering the estimate', () => {
    for (const learner of [beginner(), established()]) {
      const points = breakPoints(learner, 60);
      const width = points.map((p) => p.hi - p.lo);
      for (let i = 1; i < width.length; i++)
        expect(width[i]!).toBeGreaterThanOrEqual(width[i - 1]! - 0.11);
      expect(width[60]!).toBeGreaterThan(width[0]! * 1.05);
      for (const p of points) {
        expect(p.lo).toBeLessThanOrEqual(p.score);
        expect(p.hi).toBeGreaterThanOrEqual(p.score);
      }
    }
  });

  it("leaves the evidence alone: only today's estimate is lower", () => {
    const learner = beginner();
    const before = at(learner, 0.02);
    const away = at(learner, 60);
    for (const skill of SKILLS) {
      expect(away.engine.evidenced[skill].theta).toBe(before.engine.evidenced[skill].theta);
      expect(away.abilities[skill].theta).toBeLessThan(before.abilities[skill].theta);
      expect(away.abilities[skill].sigma).toBeGreaterThan(before.abilities[skill].sigma);
    }
    expect(away.fluency.bySkill).toBe(away.abilities);
  });

  it('takes more from speaking and writing than from listening and reading', () => {
    const away = at(beginner(), 60);
    const { deficit } = away.engine.memory;
    expect(deficit).toBeGreaterThan(0.02);
    for (const skill of SKILLS) {
      const drop = away.engine.evidenced[skill].theta - away.abilities[skill].theta;
      expect(drop).toBeCloseTo(DECLINE_SKILL_FACTOR[skill] * deficit, 6);
    }
    expect(DECLINE_SKILL_FACTOR.speaking).toBeGreaterThan(DECLINE_SKILL_FACTOR.listening);
    expect(DECLINE_SKILL_FACTOR.writing).toBeGreaterThan(DECLINE_SKILL_FACTOR.reading);
  });

  it("is read off the learner's own memory through the vocabulary → level mapping", () => {
    const away = at(established(), 365);
    const { tracked, expected, slipping, deficit, untracked } = away.engine.memory;
    expect(tracked).toBe(2500);
    expect(expected).toBeLessThan(0.93 * tracked);
    expect(slipping).toBeGreaterThan(20);
    // The deficit is the level at what they would hold with nothing overdue, minus the level at what they hold.
    expect(deficit).toBeCloseTo(
      lexicalLevel(untracked + expected + slipping) - lexicalLevel(untracked + expected),
      10,
    );
    expect(memoryPicture(expected, slipping, tracked, untracked)).toEqual(away.engine.memory);
    // Losing a share of a 2,500-word vocabulary costs what the mapping says: about 1.4 levels per e-fold.
    expect(deficit).toBeCloseTo(1.44 * Math.log((expected + slipping) / expected), 1);
    // Below A1 the mapping is a straight line from no words to 500.
    expect(lexicalLevel(250)).toBe(0.5);
    expect(lexicalLevel(500)).toBe(1);
    expect(vocabularyAt(2)).toBe(1250);
    expect(lexicalLevel(vocabularyAt(2.6))).toBeCloseTo(2.6, 2);
  });
});

describe('the history', () => {
  it('has a point for every calendar day, studied or not, with the study time of that day', async () => {
    const packs = makePacks(LANG);
    const log = new Log();
    const first = await simulate({ lang: LANG, seed: 4, days: 10, engine, packs, log, skip: 0.3 });
    const back = first.end + 45 * DAY_MS;
    const second = await simulate({
      lang: LANG,
      seed: 5,
      days: 6,
      engine,
      packs,
      log,
      start: back,
      skip: 0,
    });
    const { history } = second.final.fluency;
    expect(history).toHaveLength(10 + 45 + 6 + 1);
    for (let i = 1; i < history.length; i++) {
      expect(Date.parse(history[i]!.day) - Date.parse(history[i - 1]!.day)).toBe(DAY_MS);
    }
    const studied = history.filter((p) => (p.studyMs ?? 0) > 0);
    const away = history.slice(10, 55);
    expect(away.every((p) => p.studyMs === 0)).toBe(true);
    expect(studied.length).toBeGreaterThanOrEqual(6 + 5);
    expect(studied.reduce((sum, p) => sum + (p.studyMs ?? 0), 0)).toBe(
      second.final.fluency.studyMs,
    );
    // The estimate on each day away is no higher than the day before; the first days back are higher again.
    for (let i = 1; i < away.length; i++)
      expect(away[i]!.score).toBeLessThanOrEqual(away[i - 1]!.score);
    expect(history[57]!.score).toBeGreaterThan(away[away.length - 1]!.score);
  }, 60_000);

  it('reports when the learner last studied, the estimate then, and what has been lost since', () => {
    const learner = beginner();
    const fresh = at(learner, 0.02).fluency;
    const away = at(learner, 60).fluency;
    expect(away.lastStudiedAt).toBe(learner.left - 30 * MINUTE_MS);
    expect(away.atLastStudy).toBe(fresh.score);
    expect(away.awayLoss).toBeGreaterThan(1);
    expect(away.score).toBeCloseTo(away.atLastStudy! - away.awayLoss!, 0);
    expect(away.peak).toBe(fresh.peak); // the peak marker stays where it was
    expect(away.peak).toBeGreaterThan(away.score);
    const untouched = engine.reduce(LANG, [], [], T0).fluency;
    expect(untouched.awayLoss).toBe(0);
    expect(untouched.lastStudiedAt).toBeUndefined();
  });

  it('is the same history however the events arrive, and a later look does not rewrite earlier days', () => {
    const learner = beginner();
    const now = learner.left + 40 * DAY_MS;
    const reference = engine.reduce(LANG, learner.log.events, [], now);
    const rng = mulberry32(17);
    for (let i = 0; i < 3; i++) {
      const mixed = shuffled(
        [...learner.log.events, ...learner.log.events.filter(() => rng() < 0.2)],
        rng,
      );
      expect(serialise(engine.reduce(LANG, mixed, [], now))).toBe(serialise(reference));
    }
    const later = engine.reduce(LANG, learner.log.events, [], now + 20 * DAY_MS).fluency.history;
    const earlier = reference.fluency.history;
    expect(later.slice(0, earlier.length - 1)).toEqual(earlier.slice(0, -1));
  });
});

describe('coming back', () => {
  it('evidence is read against the rusty estimate, so being rusty is not counted twice', () => {
    const learner = beginner();
    const away = at(learner, 180);
    const drop = away.engine.evidenced.speaking.theta - away.abilities.speaking.theta;
    expect(drop).toBeGreaterThan(0.05);
    const back = learner.left + 180 * DAY_MS;
    // Weeks of speaking exactly as well as a rusty learner is expected to: half right at today's level.
    const asExpected = Array.from({ length: 60 }, () =>
      make.evidence(LANG, 'speaking', away.abilities.speaking.theta, 0.5, 1, 'task'),
    );
    const log = new Log('back');
    log.events.push(...learner.log.events);
    log.append(asExpected, back);
    const after = engine.reduce(LANG, log.events, [], back + HOUR_MS);
    expect(after.engine.evidenced.speaking.theta).toBeCloseTo(
      away.engine.evidenced.speaking.theta,
      3,
    );

    // The same answers from a learner who had NOT been away would have been a disappointment:
    // their estimate is pulled down towards the level those answers show.
    const kept = new Log('kept');
    kept.events.push(...learner.log.events);
    kept.append(asExpected, learner.left + MINUTE_MS);
    const disappointed = engine.reduce(LANG, kept.events, [], learner.left + HOUR_MS);
    const pulled =
      away.engine.evidenced.speaking.theta - disappointed.engine.evidenced.speaking.theta;
    expect(pulled).toBeGreaterThan(drop * 0.5);
    expect(pulled).toBeLessThanOrEqual(drop + 1e-9);
  });

  it('reviewing what is overdue wins it all back, and nothing more', () => {
    const learner = beginner();
    const fresh = at(learner, 0.02);
    const back = learner.left + 60 * DAY_MS;
    const away = engine.reduce(LANG, learner.log.events, [], back);
    expect(away.fluency.awayLoss).toBeGreaterThan(1);
    const log = new Log('back');
    log.events.push(...learner.log.events);
    learner.words.forEach((id, i) => {
      log.append(
        record.review({
          state: away,
          itemId: id,
          prompt: 'cloze',
          skill: 'writing',
          rating: 3,
          ms: 3000,
          assisted: false,
          now: back + i * 1000,
        }),
        back,
      );
    });
    const after = engine.reduce(LANG, log.events, [], back + HOUR_MS);
    expect(after.fluency.awayLoss).toBe(0);
    expect(after.fluency.score).toBe(fresh.fluency.score);
    expect(after.engine.memory.slipping).toBe(0);
    for (const skill of SKILLS)
      expect(after.engine.evidenced[skill].theta).toBe(fresh.engine.evidenced[skill].theta);
    // The history shows the dip and the return.
    const history = after.fluency.history;
    expect(history[history.length - 2]!.score).toBeLessThan(fresh.fluency.score - 1);
    expect(history[history.length - 1]!.score).toBe(fresh.fluency.score);
  });

  it('the most slipped words are served first, so the first reviews win back the most', async () => {
    const learner = beginner();
    const back = learner.left + 60 * DAY_MS;
    const away = engine.reduce(LANG, learner.log.events, [], back);
    const packs = makePacks(LANG);
    const plan = await engine.nextActivity({
      state: away,
      profile: engine.profile([]),
      content: { ...(await import('./testkit')).fakeContent(packs) },
      now: back,
      hasModel: false,
      canListen: false,
      canSpeak: false,
    });
    expect(plan.kind).toBe('review');
    const hold = (id: string) => engine.pKnown(away, id, 1, back);
    const served = plan.reviewItemIds.map(hold);
    for (let i = 1; i < served.length; i++)
      expect(served[i]!).toBeGreaterThanOrEqual(served[i - 1]!);
    const rest = learner.words.filter((id) => !plan.reviewItemIds.includes(id)).map(hold);
    expect(Math.max(...served)).toBeLessThanOrEqual(Math.min(...rest) + 1e-9);
  });

  it('reading the words without needing to look them up also restores them; a lookup does not', () => {
    const learner = beginner();
    const back = learner.left + 60 * DAY_MS;
    const away = engine.reduce(LANG, learner.log.events, [], back);
    const read = new Log('reader');
    read.events.push(...learner.log.events);
    read.append(
      learner.words.map((id) => make.encounter(LANG, id, false)),
      back,
    );
    const afterReading = engine.reduce(LANG, read.events, [], back + HOUR_MS);
    expect(afterReading.fluency.awayLoss).toBe(0);
    // Recognition refreshes the memory but does not strengthen it, and the real test still comes.
    const sample = learner.words[10]!;
    expect(afterReading.items.get(sample)!.stability).toBe(away.items.get(sample)!.stability);
    expect(afterReading.items.get(sample)!.memAt).toBe(away.items.get(sample)!.memAt);
    expect(afterReading.items.get(sample)!.dueAt).toBeLessThan(
      back + 0.3 * (away.items.get(sample)!.dueAt - away.items.get(sample)!.memAt),
    );
    expect(engine.isKnown(afterReading, sample, 1, back + HOUR_MS)).toBe(true);

    const tapped = new Log('tapper');
    tapped.events.push(...learner.log.events);
    tapped.append(
      learner.words.map((id) => make.encounter(LANG, id, true)),
      back,
    );
    const afterLookups = engine.reduce(LANG, tapped.events, [], back + HOUR_MS);
    expect(afterLookups.fluency.awayLoss).toBe(away.fluency.awayLoss);
    expect(engine.isKnown(afterLookups, sample, 1, back + HOUR_MS)).toBe(false);
  });

  it('recovers faster than the original learning took', async () => {
    const packs = makePacks(LANG, { words: 1500 });
    const log = new Log();
    // About one point of headline per study hour: a realistic pace for a beginner.
    const pace = (hours: number) => Math.min(3, 0.012 * hours);
    const first = await simulate({
      lang: LANG,
      seed: 7,
      days: 75,
      engine,
      packs,
      log,
      trueTheta: pace,
      skip: 0.1,
      recallFromMemory: true,
    });
    const before = first.final.fluency;
    const back = first.end + 90 * DAY_MS;
    const away = engine.reduce(LANG, log.events, packs.lexicon, back - 1).fluency;
    const lost = before.score - away.score;
    expect(lost).toBeGreaterThan(3);
    expect(away.awayLoss).toBeGreaterThan(3);

    // How long the last `lost` points took to earn the first time, in days of the first stretch.
    let earnedOver = 0;
    for (let i = first.days.length - 1; i >= 0; i--) {
      earnedOver = first.days.length - 1 - i;
      if (first.days[i]!.state.fluency.score <= before.score - lost) break;
    }

    const second = await simulate({
      lang: LANG,
      seed: 99,
      days: 14,
      engine,
      packs,
      log,
      trueTheta: pace,
      recallFromMemory: true,
      start: back,
    });
    const wonBack =
      second.days.findIndex((d) => (d.state.fluency.awayLoss ?? 0) <= 0.2 * away.awayLoss!) + 1;
    expect(wonBack).toBeGreaterThan(0);
    expect(wonBack).toBeLessThanOrEqual(5);
    expect(wonBack * 2).toBeLessThanOrEqual(earnedOver);
    // And the score is back above where it was within the same few days.
    expect(second.days[wonBack - 1]!.state.fluency.score).toBeGreaterThan(before.score - 1);
  }, 60_000);
});

describe('vocabulary the learner brought with them', () => {
  it('is not decayed (we have no memory data on it): the band widens, the estimate holds', () => {
    const log = new Log();
    log.append(engine.placementEvents({ lang: LANG, selfReport: 'B1' }), T0);
    const fresh = engine.reduce(LANG, log.events, [], T0 + HOUR_MS);
    const later = engine.reduce(LANG, log.events, [], T0 + 400 * DAY_MS);
    expect(later.fluency.score).toBe(fresh.fluency.score);
    expect(later.fluency.awayLoss).toBe(0);
    expect(later.fluency.hi - later.fluency.lo).toBeGreaterThan(
      fresh.fluency.hi - fresh.fluency.lo,
    );
    expect(later.fluency.history).toHaveLength(401);
    expect(later.engine.memory.untracked).toBe(vocabularyAt(later.engine.vocabulary.theta));
  });

  it('puts what they learn here on top of it: the same forgetting costs a placed learner more levels', () => {
    const plain = beginner();
    const placed = beginner();
    placed.log.append(engine.placementEvents({ lang: LANG, selfReport: 'B1' }), T0 - DAY_MS);
    const a = at(plain, 60).engine.memory;
    const b = at(placed, 60).engine.memory;
    expect(b.slipping).toBeCloseTo(a.slipping, 6);
    expect(b.untracked).toBeGreaterThan(1500);
    // 150 words are a small part of a B1 vocabulary, but each of them is worth more up there.
    expect(b.deficit).toBeLessThan(a.deficit);
    expect(b.deficit).toBeGreaterThan(0);
  });
});

describe('cost', () => {
  it('replays a three-year, 30,000-event log quickly', async () => {
    const log = new Log();
    const end = T0 + 1095 * DAY_MS;
    learnOnSchedule(log, LANG, { words: 3400, from: T0, until: end });
    // Two long breaks in the middle: no reviews happen during them.
    const onBreak = (day: number) => (day > 300 && day < 390) || (day > 700 && day < 760);
    const kept = log.events.filter(
      (e) => !(e.type === 'item.review' && onBreak(Math.floor((e.ts - T0) / DAY_MS))),
    );
    log.events.length = 0;
    log.events.push(...kept);
    // Daily activity, evidence and a few lookups on top.
    const rng = mulberry32(3);
    for (let day = 0; day < 1095; day++) {
      if (onBreak(day)) continue;
      const t = T0 + day * DAY_MS + 9 * HOUR_MS;
      const events: NewEvent[] = [];
      for (const kind of ['story', 'culture', 'task', 'review', 'shadow'] as const)
        events.push(make.activity(LANG, kind, 8, { activityId: `${kind}-${day}` }));
      for (const skill of [...SKILLS, ...SKILLS])
        events.push(
          make.evidence(LANG, skill, 0.5 + day / 400, rng() < 0.6 ? 1 : 0, 0.35, 'comprehension'),
        );
      if (day % 3 === 0)
        events.push(
          make.encounter(LANG, `lex:${LANG}:w${1 + Math.floor(rng() * 2000)}|noun`, rng() < 0.2),
        );
      events.forEach((event, i) => log.append([event], t + i * 1000));
    }
    expect(log.events.length).toBeGreaterThan(30_000);

    engine.reduce(LANG, log.events, [], end); // warm up
    const runs = 5;
    const started = performance.now();
    let state = engine.reduce(LANG, log.events, [], end);
    for (let i = 1; i < runs; i++) state = engine.reduce(LANG, log.events, [], end);
    const perReplay = (performance.now() - started) / runs;

    expect(state.fluency.history).toHaveLength(1096);
    expect(state.engine.memory.tracked).toBe(3400);
    expect(state.eventCount).toBe(log.events.length);
    // The two breaks are visible in the history as dips.
    const scoreOn = (day: number) => state.fluency.history[day]!.score;
    expect(scoreOn(389)).toBeLessThan(scoreOn(300));
    expect(scoreOn(759)).toBeLessThan(scoreOn(700));
    console.info(
      `replay of ${log.events.length} events over 1,095 days (${state.items.size} items): ${perReplay.toFixed(0)} ms`,
    );
    expect(perReplay).toBeLessThan(1500);
  }, 60_000);
});
