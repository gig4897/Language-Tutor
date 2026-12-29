/**
 * Fluency is measured, never assumed (owner decision): the estimate depends only on scored
 * events — answers, recalls, conversations, pieces of production — and never on the clock.
 * Time away takes nothing; a setback shows when the learner comes back and is scored worse.
 */
import { describe, expect, it } from 'vitest';
import type { LangCode } from '@/contracts/languages';
import { SKILLS, type LearnEvent, type NewEvent, type Skill } from '@/contracts/learner';
import { createEngine } from './engine';
import { errorItemId, isErrorItemId } from './ids';
import { DAY_MS, HOUR_MS, MINUTE_MS, RETENTION_TEST_GAP_MS } from './params';
import { emptyProfile } from './profile';
import type { EngineState } from './state';
import { Log, T0, learnOnSchedule, make, makePacks, mulberry32, simulate } from './testkit';
import { lexicalLevel } from './vocabulary';

const engine = createEngine({ timeZone: 'UTC' });
const LANG: LangCode = 'es';
const word = (rank: number): string => `lex:${LANG}:w${rank}|noun`;

/** Evidence that puts all four skills at `level`, with the same amount of evidence each. */
function evidenceAt(level: number, rounds = 24): NewEvent[] {
  const events: NewEvent[] = [];
  for (let i = 0; i < rounds; i++)
    for (const skill of SKILLS) events.push(make.evidence(LANG, skill, level, 0.5, 1, 'task'));
  return events;
}

const lastTs = (events: LearnEvent[]): number => Math.max(...events.map((e) => e.ts));

/** Everything about the estimate that the learner can see, apart from the band. */
function centre(state: EngineState) {
  const f = state.fluency;
  return {
    score: f.score,
    peak: f.peak,
    cefr: f.cefr,
    levelProgress: f.levelProgress,
    theta: SKILLS.map((skill) => state.abilities[skill].theta),
    n: SKILLS.map((skill) => state.abilities[skill].n),
    wordsKnown: f.wordsKnown,
    vocabEstimate: f.vocabEstimate ? f.vocabEstimate.value : null,
    hoursToNext: f.hoursToNext,
    lastMeasuredAt: f.lastMeasuredAt,
    lastStudiedAt: f.lastStudiedAt,
    studyMs: f.studyMs,
    lexical: state.engine.lexical,
    vocabulary: state.engine.vocabulary.theta,
  };
}

/* ───────────────────────────── 1. never the clock ───────────────────────────── */

/** A log of everything a learner can do, in any order and at any spacing, with days and months off. */
function randomLog(seed: number): Log {
  const rng = mulberry32(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length)]!;
  const log = new Log();
  if (rng() < 0.5)
    log.append(
      engine.placementEvents({ lang: LANG, selfReport: pick(['new', 'A1', 'A2', 'B1', 'B2']) }),
      T0 - HOUR_MS,
    );
  const prompts = ['cloze', 'produce', 'speak', 'listen', 'recognize', 'read-aloud'] as const;
  const origins = ['comprehension', 'task', 'production', 'checkpoint', 'review'] as const;
  let day = 0;
  const sittings = 4 + Math.floor(rng() * 30);
  for (let s = 0; s < sittings; s++) {
    // Usually the next day or two; now and then weeks or months later.
    day += rng() < 0.12 ? 10 + Math.floor(rng() * 120) : Math.floor(rng() * 3);
    let at = T0 + day * DAY_MS + Math.floor(rng() * 20 * HOUR_MS);
    const actions = 1 + Math.floor(rng() * 30);
    for (let i = 0; i < actions; i++) {
      at += 500 + Math.floor(rng() * 12 * MINUTE_MS);
      const roll = rng();
      const id = word(1 + Math.floor(rng() * 120));
      if (roll < 0.12) log.append([make.intro(LANG, id)], at);
      else if (roll < 0.5)
        log.append(
          [
            make.review(LANG, id, pick([1, 1, 2, 3, 3, 3, 4] as const), {
              assisted: rng() < 0.15,
              prompt: pick(prompts),
              skill: pick(SKILLS),
              selfChecked: rng() < 0.2,
            }),
          ],
          at,
        );
      else if (roll < 0.56)
        log.append(
          [
            make.review(
              LANG,
              rng() < 0.5 ? `script:${LANG}:u${Math.floor(rng() * 20)}` : `sound:${LANG}:c${Math.floor(rng() * 6)}`,
              pick([1, 3, 3] as const),
              { prompt: pick(['recognize', 'listen'] as const), skill: pick(['reading', 'listening'] as const) },
            ),
          ],
          at,
        );
      else if (roll < 0.74)
        log.append(
          [
            make.evidence(
              LANG,
              pick(SKILLS),
              rng() * 4,
              pick([0, 0, 1, 1, 1, rng()]),
              pick([0.25, 0.5, 1]),
              pick(origins),
            ),
          ],
          at,
        );
      else if (roll < 0.8)
        log.append(
          [
            {
              type: 'production.scored',
              lang: LANG,
              skill: pick(['speaking', 'writing'] as const),
              level: rng() * 4,
              confidence: 0.3 + 0.7 * rng(),
              measures: {
                tokens: 10 + Math.floor(rng() * 80),
                lexicalDiversity: 0.4 + 0.4 * rng(),
                lexicalSophistication: rng() * 3,
                errorsPer100: rng() * 20,
              },
            },
          ],
          at,
        );
      else if (roll < 0.9) log.append([make.encounter(LANG, id, rng() < 0.3)], at);
      else if (roll < 0.97)
        log.append(
          [
            make.activity(LANG, pick(['story', 'task', 'review', 'shadow', 'culture']), 1 + rng() * 15, {
              activityId: `a-${seed}-${s}-${i}`,
            }),
          ],
          at,
        );
      else
        log.append(
          [
            {
              type: 'checkpoint.completed',
              lang: LANG,
              vocabEstimate: Math.floor(rng() * 3000),
              falseAlarmRate: rng() * 0.3,
              atStudyMs: Math.floor(rng() * 20 * HOUR_MS),
            },
          ],
          at,
        );
    }
  }
  return log;
}

/** The property itself: the same log, read an hour after its last event and at any later time. */
function expectClockFree(events: LearnEvent[], lexicon: Parameters<typeof engine.reduce>[2], clock = engine) {
  const last = lastTs(events);
  const soon = clock.reduce(LANG, events, lexicon, last + HOUR_MS);
  const before = soon.fluency.history;
  let width = soon.fluency.hi - soon.fluency.lo;
  for (const days of [1, 7, 42, 400]) {
    const later = clock.reduce(LANG, events, lexicon, last + HOUR_MS + days * DAY_MS);
    // The score, each skill's θ, and everything else that is not the band: identical.
    expect(centre(later)).toEqual(centre(soon));
    // Every day that was already on the chart reads exactly as it did.
    const then = later.fluency.history;
    expect(then.slice(0, before.length - 1)).toEqual(before.slice(0, -1));
    const today = before[before.length - 1]!;
    expect(then[before.length - 1]).toMatchObject({
      day: today.day,
      score: today.score,
      measured: today.measured,
      studyMs: today.studyMs,
    });
    // Every day since carries the last value forward, marked as not measured.
    const added = then.slice(before.length);
    expect(added.length).toBe(days);
    let previous = today.hi - today.lo;
    for (const point of added) {
      expect(point.score).toBe(soon.fluency.score);
      expect(point.measured).toBe(false);
      expect(point.studyMs).toBe(0);
      expect(point.lo).toBeLessThanOrEqual(point.score);
      expect(point.hi).toBeGreaterThanOrEqual(point.score);
      // The band may widen (we have not measured), and never narrows by itself.
      expect(point.hi - point.lo).toBeGreaterThanOrEqual(previous - 1e-9);
      previous = point.hi - point.lo;
    }
    expect(later.fluency.hi - later.fluency.lo).toBeGreaterThanOrEqual(width - 1e-9);
    width = later.fluency.hi - later.fluency.lo;
    // The range around the vocabulary estimate is a band too: wider, around the same value.
    if (soon.fluency.vocabEstimate && later.fluency.vocabEstimate) {
      expect(later.fluency.vocabEstimate.lo).toBeLessThanOrEqual(soon.fluency.vocabEstimate.lo);
      expect(later.fluency.vocabEstimate.hi).toBeGreaterThanOrEqual(soon.fluency.vocabEstimate.hi);
    }
    expect(later.fluency.score).toBe(then[then.length - 1]!.score);
  }
  return soon;
}

describe('the estimate depends only on scored events, never on the clock', () => {
  it('property: for any event log, the score, every θ and every history value are the same an hour or 400 days after the last event', () => {
    let scored = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const { events } = randomLog(seed);
      if (events.length === 0) continue;
      const state = expectClockFree(events, []);
      if (state.fluency.score > 0) scored++;
    }
    expect(scored).toBeGreaterThan(40); // the logs do move the score: this is not vacuous
  });

  it("holds in the learner's own time zone, wherever midnight falls", () => {
    for (const timeZone of ['Asia/Kolkata', 'America/Los_Angeles', 'Pacific/Auckland']) {
      const local = createEngine({ timeZone });
      for (let seed = 101; seed <= 110; seed++) expectClockFree(randomLog(seed).events, [], local);
    }
  });

  it('holds for whole simulated learners, with a tutor model and without one', async () => {
    for (const hasModel of [true, false]) {
      const packs = makePacks(LANG);
      const sim = await simulate({ lang: LANG, seed: 21, days: 25, engine, packs, hasModel, skip: 0.3 });
      const state = expectClockFree(sim.log.events, packs.lexicon);
      expect(state.fluency.score).toBeGreaterThan(20);
      // Days the learner skipped while studying read the same way: flat, and marked.
      const { history } = state.fluency;
      const off = history.filter((point, i) => i > 0 && (point.studyMs ?? 0) === 0);
      expect(off.length).toBeGreaterThan(2);
      for (const point of off) {
        expect(point.measured).toBe(false);
        expect(point.score).toBe(history[history.indexOf(point) - 1]!.score);
      }
    }
    // Several whole courses are simulated: slow on a busy computer.
  }, 30_000);

  it('the band widens with days since the last measurement and narrows again with the first answers back', () => {
    const log = new Log();
    log.append(evidenceAt(2), T0);
    const fresh = engine.reduce(LANG, log.events, [], T0 + HOUR_MS);
    const away = engine.reduce(LANG, log.events, [], T0 + 60 * DAY_MS);
    const width = (state: EngineState) => state.fluency.hi - state.fluency.lo;
    expect(away.fluency.score).toBe(fresh.fluency.score);
    expect(width(away)).toBeGreaterThan(width(fresh) * 1.3);
    for (const skill of SKILLS) {
      expect(away.abilities[skill].theta).toBe(fresh.abilities[skill].theta);
      expect(away.abilities[skill].sigma).toBeGreaterThan(fresh.abilities[skill].sigma);
    }
    log.append(evidenceAt(away.abilities.reading.theta, 6), T0 + 60 * DAY_MS + HOUR_MS);
    const back = engine.reduce(LANG, log.events, [], T0 + 60 * DAY_MS + 2 * HOUR_MS);
    expect(width(back)).toBeLessThan(width(away));
    expect(back.fluency.score).toBeCloseTo(fresh.fluency.score, 6);
  });
});

/* ───────────────────────────── 2. setbacks are measured ───────────────────────────── */

describe('setbacks are measured, not assumed', () => {
  /** A learner at `level` in all four skills who then stays away for `gapDays`. */
  function returning(level: number, gapDays: number) {
    const log = new Log();
    log.append(evidenceAt(level), T0);
    const back = T0 + gapDays * DAY_MS;
    return { log, back, idle: engine.reduce(LANG, log.events, [], back) };
  }

  it('scored as well as before, the score does not move — after a day or after a year', () => {
    for (const gap of [1, 42, 365]) {
      const { log, back, idle } = returning(2, gap);
      // Exactly what this level predicts: half marks on material at the level itself.
      for (let i = 0; i < 10; i++)
        log.append(
          SKILLS.map((skill) => make.evidence(LANG, skill, idle.abilities[skill].theta, 0.5, 1)),
          back + i * MINUTE_MS,
        );
      const after = engine.reduce(LANG, log.events, [], back + HOUR_MS);
      expect(after.fluency.score).toBeCloseTo(idle.fluency.score, 6);
      expect(after.fluency.history.at(-1)!.measured).toBe(true);

      // Right and wrong in turn at the level, as that level predicts: it wobbles and stays put.
      const { log: mixed, back: at, idle: start } = returning(2, gap);
      for (let i = 0; i < 20; i++)
        mixed.append(
          SKILLS.map((skill) => make.evidence(LANG, skill, start.abilities[skill].theta, i % 2, 0.5)),
          at + i * MINUTE_MS,
        );
      const wobbled = engine.reduce(LANG, mixed.events, [], at + HOUR_MS);
      expect(Math.abs(wobbled.fluency.score - start.fluency.score)).toBeLessThan(12);
    }
  });

  it('scored worse than before, the score falls that same day — and further after a long gap than after none', () => {
    const drop = (gap: number): number => {
      const { log, back, idle } = returning(2, gap);
      // Six answers wrong on material half a level BELOW where the learner stood.
      for (let i = 0; i < 6; i++)
        log.append(
          SKILLS.map((skill) => make.evidence(LANG, skill, idle.abilities[skill].theta - 0.5, 0, 0.5)),
          back + i * MINUTE_MS,
        );
      const after = engine.reduce(LANG, log.events, [], back + HOUR_MS);
      const today = after.fluency.history.at(-1)!;
      expect(today.measured).toBe(true);
      expect(today.score).toBe(after.fluency.score);
      // The days away themselves stayed flat: the dip is on the day of the answers.
      const flat = after.fluency.history.slice(1, -1);
      expect(flat.length).toBe(Math.max(0, gap - 1));
      for (const point of flat) {
        expect(point.score).toBe(idle.fluency.score);
        expect(point.measured).toBe(false);
      }
      // The peak marker remembers where they were.
      expect(after.fluency.peak).toBe(idle.fluency.peak);
      return idle.fluency.score - after.fluency.score;
    };
    const steady = drop(1);
    const sixWeeks = drop(42);
    const year = drop(365);
    expect(steady).toBeGreaterThan(8);
    expect(sixWeeks).toBeGreaterThan(steady * 1.3);
    expect(year).toBeGreaterThan(sixWeeks);
    expect(year).toBeLessThan(120); // prompt, not a collapse: six answers cannot take a level and more
  });

  it('evidence is read against the estimate itself: the same answers mean the same after any time away', () => {
    // An answer the estimate fully expects (right, on easy material) teaches nothing new …
    for (const gap of [1, 400]) {
      const { log, back, idle } = returning(3, gap);
      log.append(SKILLS.map((skill) => make.evidence(LANG, skill, 0.5, 1, 1)), back);
      const after = engine.reduce(LANG, log.events, [], back + HOUR_MS);
      expect(after.fluency.score - idle.fluency.score).toBeGreaterThanOrEqual(0);
      expect(after.fluency.score - idle.fluency.score).toBeLessThan(3);
    }
    // … so a returning learner is never handed points back for being "expected to be rusty":
    // four in five right on material most of a level below them is what level 3 predicts,
    // after a day away or after 400.
    for (const gap of [1, 400]) {
      const { log, back, idle } = returning(3, gap);
      for (let i = 0; i < 30; i++)
        log.append(
          SKILLS.map((skill) => make.evidence(LANG, skill, 2.2, i % 5 === 2 ? 0 : 1, 0.5)),
          back + i * 1000,
        );
      const easy = engine.reduce(LANG, log.events, [], back + HOUR_MS);
      expect(Math.abs(easy.fluency.score - idle.fluency.score)).toBeLessThan(15);
    }
  });

  it('a run of answers the estimate did not expect is believed sooner than the same answers scattered', () => {
    const build = (pattern: number[]): number => {
      const log = new Log();
      log.append(evidenceAt(3, 40), T0);
      pattern.forEach((score, i) =>
        log.append([make.evidence(LANG, 'reading', 2.2, score, 0.5)], T0 + DAY_MS + i * MINUTE_MS),
      );
      return engine.reduce(LANG, log.events, [], T0 + 2 * DAY_MS).abilities.reading.theta;
    };
    const start = build([]);
    // Twelve misses in a row: something has changed.
    const run = build(Array.from({ length: 24 }, (_, i) => (i < 12 ? 0 : 1)));
    // The same twelve misses, spread among successes: an ordinary mixed day.
    const scattered = build(Array.from({ length: 24 }, (_, i) => i % 2));
    expect(start - build(Array.from({ length: 12 }, () => 0))).toBeGreaterThan(0.45);
    expect(run).toBeLessThan(start);
    expect(scattered).toBeLessThan(start);
    // The streak of misses moved the estimate further while it lasted than the scattered ones did in all.
    expect(start - build(Array.from({ length: 12 }, () => 0))).toBeGreaterThan(start - scattered);
  });
});

/* ───────────────────────────── 3. recall is scored, and cannot be farmed ───────────────────────────── */

describe('reviews are scored as what the learner can recall', () => {
  /** `count` words met at T0 and recalled unassisted a day later: all held. */
  function holding(count: number, options: { firstRank?: number; placed?: string } = {}) {
    const log = new Log();
    if (options.placed) log.append(engine.placementEvents({ lang: LANG, selfReport: options.placed }), T0 - HOUR_MS);
    const first = options.firstRank ?? 1;
    const ids = Array.from({ length: count }, (_, i) => word(first + i));
    ids.forEach((id, i) => {
      log.append([make.intro(LANG, id)], T0 + i);
      log.append([make.review(LANG, id, 3)], T0 + DAY_MS + i);
    });
    return { log, ids, at: T0 + DAY_MS + HOUR_MS };
  }
  const scoreOf = (log: Log, now: number) => engine.reduce(LANG, log.events, [], now);

  it('each held word counts once, for what one more word is worth at the vocabulary the learner has', () => {
    const { log, at } = holding(100);
    const state = scoreOf(log, at);
    expect(state.engine.lexical).toMatchObject({ held: 100, words: 100, lapsed: 0, tracked: 100 });
    // A hundred words from nothing is a fifth of the way to A1 on every skill.
    for (const skill of SKILLS) {
      expect(state.engine.lexical.gain[skill]).toBeCloseTo(lexicalLevel(100), 10);
      expect(state.abilities[skill].theta).toBeCloseTo(lexicalLevel(100), 6);
      expect(state.abilities[skill].n).toBe(0); // no answer about connected language yet
    }
    expect(state.fluency.score).toBeCloseTo(100 * lexicalLevel(100), 4);
    expect(state.fluency.history.at(-1)!.measured).toBe(true);

    // The same hundred words mean less to a learner who already has a B1 vocabulary.
    const placed = holding(100, { placed: 'B1' });
    const claim = new Log();
    claim.append(engine.placementEvents({ lang: LANG, selfReport: 'B1' }), T0 - HOUR_MS);
    const base = scoreOf(claim, T0);
    const after = scoreOf(placed.log, placed.at);
    const gained = after.fluency.score - base.fluency.score;
    expect(gained).toBeGreaterThan(0);
    expect(gained).toBeLessThan(state.fluency.score / 2);
  });

  it('cannot be farmed: repeating held cards, cramming in one sitting, or leaning on hints never raises the score', () => {
    const { log, ids, at } = holding(60);
    const held = scoreOf(log, at);

    // Easy cards again and again, every day for two months.
    const grind = new Log('grind');
    grind.events.push(...log.events);
    for (let day = 2; day < 62; day++)
      ids.forEach((id, i) => grind.append([make.review(LANG, id, 4)], T0 + day * DAY_MS + i));
    const ground = scoreOf(grind, T0 + 62 * DAY_MS);
    expect(ground.fluency.score).toBe(held.fluency.score);
    expect(ground.engine.lexical).toEqual(held.engine.lexical);
    for (const skill of SKILLS) expect(ground.abilities[skill].theta).toBe(held.abilities[skill].theta);

    // New words drilled twenty times within the hour they were met: practice, not a test.
    const cram = new Log('cram');
    cram.events.push(...log.events);
    for (let rank = 500; rank < 560; rank++) {
      cram.append([make.intro(LANG, word(rank))], at + rank);
      for (let i = 1; i <= 20; i++)
        cram.append([make.review(LANG, word(rank), 4)], at + rank + i * 2 * MINUTE_MS);
    }
    const crammed = scoreOf(cram, at + 2 * HOUR_MS);
    expect(crammed.fluency.score).toBe(held.fluency.score);
    expect(crammed.engine.lexical.words).toBe(60);

    // Words "recalled" a day later with the answer shown, or only recognised among options.
    const hints = new Log('hints');
    hints.events.push(...log.events);
    for (let rank = 500; rank < 560; rank++) {
      hints.append([make.intro(LANG, word(rank))], at + rank);
      hints.append([make.review(LANG, word(rank), 3, { assisted: true })], at + DAY_MS + rank);
      hints.append([make.review(LANG, word(rank), 4, { prompt: 'recognize' })], at + 3 * DAY_MS + rank);
    }
    const hinted = scoreOf(hints, at + 4 * DAY_MS);
    expect(hinted.fluency.score).toBe(held.fluency.score);
    expect(hinted.engine.lexical.words).toBe(60);
  });

  it('rare words are worth no more than common ones: there is nothing to gain by drilling the hard end of the list', () => {
    const common = holding(80, { firstRank: 1 });
    const rare = holding(80, { firstRank: 4000 });
    expect(scoreOf(rare.log, rare.at).fluency.score).toBe(scoreOf(common.log, common.at).fluency.score);
  });

  it('a lapse takes away exactly what holding the word added, until it is recalled again', () => {
    const { log, ids, at } = holding(60);
    const held = scoreOf(log, at);
    const withFifty = holding(50);
    const fifty = scoreOf(withFifty.log, withFifty.at);

    // A fortnight later ten of them are failed.
    const back = T0 + 15 * DAY_MS;
    ids.slice(50).forEach((id, i) => log.append([make.review(LANG, id, 1)], back + i));
    const lapsed = scoreOf(log, back + HOUR_MS);
    expect(lapsed.engine.lexical).toMatchObject({ words: 50, lapsed: 10, tracked: 60 });
    expect(lapsed.fluency.score).toBeCloseTo(fifty.fluency.score, 8);
    expect(lapsed.fluency.score).toBeLessThan(held.fluency.score);

    // Failing them again takes nothing more; time takes nothing more.
    ids.slice(50).forEach((id, i) => log.append([make.review(LANG, id, 1)], back + DAY_MS + i));
    expect(scoreOf(log, back + 300 * DAY_MS).fluency.score).toBe(lapsed.fluency.score);

    // A hinted success does not restore them; an unassisted one a day later does, exactly.
    ids.slice(50).forEach((id, i) =>
      log.append([make.review(LANG, id, 3, { assisted: true })], back + 2 * DAY_MS + i),
    );
    expect(scoreOf(log, back + 2 * DAY_MS + HOUR_MS).fluency.score).toBe(lapsed.fluency.score);
    ids.slice(50).forEach((id, i) => log.append([make.review(LANG, id, 3)], back + 3 * DAY_MS + i));
    const again = scoreOf(log, back + 3 * DAY_MS + HOUR_MS);
    expect(again.engine.lexical).toMatchObject({ words: 60, lapsed: 0, tracked: 60 });
    expect(again.fluency.score).toBeCloseTo(held.fluency.score, 8);
  });

  describe('an answer the learner judged themself ("I had it", "Matches")', () => {
    const self = { selfChecked: true, prompt: 'speak', skill: 'speaking' } as const;

    it('cannot make an item held for the first time: only a checked answer adds to the score', () => {
      const log = new Log();
      for (let rank = 1; rank <= 40; rank++) {
        log.append([make.intro(LANG, word(rank))], T0 + rank);
        // Day after day the learner says they had it. Nothing ever checked.
        for (let day = 1; day <= 5; day++)
          log.append([make.review(LANG, word(rank), 4, self)], T0 + day * DAY_MS + rank);
      }
      const claimed = scoreOf(log, T0 + 6 * DAY_MS);
      expect(claimed.engine.lexical).toMatchObject({ held: 0, words: 0, tracked: 0, lapsed: 0 });
      expect(claimed.fluency.score).toBe(0);
      expect(claimed.fluency.history.every((point) => point.measured === false)).toBe(true);
      expect(claimed.fluency.lastMeasuredAt).toBeUndefined();
      // Memory still follows what the learner reported: scheduling is theirs to steer.
      expect(claimed.items.get(word(1))!.recalls).toBe(5);
      expect(claimed.items.get(word(1))!.held).toBe(false);

      // The same words typed and checked the next day: now they count.
      for (let rank = 1; rank <= 40; rank++)
        log.append([make.review(LANG, word(rank), 3)], T0 + 7 * DAY_MS + rank);
      const checked = scoreOf(log, T0 + 8 * DAY_MS);
      expect(checked.engine.lexical).toMatchObject({ held: 40, words: 40, tracked: 40 });
      expect(checked.fluency.score).toBeGreaterThan(5);
    });

    it('can make a held item lapse: saying "Not yet" is believed', () => {
      const { log, ids, at } = holding(40);
      const held = scoreOf(log, at);
      ids.slice(0, 10).forEach((id, i) =>
        log.append([make.review(LANG, id, 1, self)], T0 + 3 * DAY_MS + i),
      );
      const after = scoreOf(log, T0 + 3 * DAY_MS + HOUR_MS);
      expect(after.engine.lexical).toMatchObject({ words: 30, lapsed: 10, tracked: 40 });
      expect(after.fluency.score).toBeLessThan(held.fluency.score);
      expect(after.fluency.history.at(-1)!.measured).toBe(true);
    });

    it('can win a lapsed item back — exactly what was lost, and never more', () => {
      const { log, ids, at } = holding(40);
      const held = scoreOf(log, at);
      // Ten are failed (a checked answer), then the learner says they have them again.
      ids.slice(0, 10).forEach((id, i) => log.append([make.review(LANG, id, 1)], T0 + 3 * DAY_MS + i));
      ids.slice(0, 10).forEach((id, i) =>
        log.append([make.review(LANG, id, 3, self)], T0 + 5 * DAY_MS + i),
      );
      const back = scoreOf(log, T0 + 5 * DAY_MS + HOUR_MS);
      expect(back.engine.lexical).toMatchObject({ words: 40, lapsed: 0, tracked: 40 });
      expect(back.fluency.score).toBeCloseTo(held.fluency.score, 8);
      // Going on saying so adds nothing; nor does it bring in words that were never checked.
      for (let rank = 500; rank < 520; rank++) {
        log.append([make.intro(LANG, word(rank))], T0 + 5 * DAY_MS + rank);
        log.append([make.review(LANG, word(rank), 4, self)], T0 + 7 * DAY_MS + rank);
      }
      ids.forEach((id, i) => log.append([make.review(LANG, id, 4, self)], T0 + 8 * DAY_MS + i));
      const more = scoreOf(log, T0 + 9 * DAY_MS);
      expect(more.engine.lexical).toMatchObject({ words: 40, lapsed: 0, tracked: 40 });
      expect(more.fluency.score).toBeCloseTo(held.fluency.score, 8);
    });
  });

  it('a retention test needs the gap: the same recall counts after eight hours and not before', () => {
    for (const [gap, counts] of [
      [RETENTION_TEST_GAP_MS - MINUTE_MS, false],
      [RETENTION_TEST_GAP_MS, true],
    ] as const) {
      const log = new Log();
      log.append([make.intro(LANG, word(1))], T0);
      log.append([make.review(LANG, word(1), 3)], T0 + gap);
      const state = scoreOf(log, T0 + DAY_MS);
      expect(state.engine.lexical.words).toBe(counts ? 1 : 0);
      expect(state.items.get(word(1))!.held).toBe(counts);
      expect(state.fluency.score > 0).toBe(counts);
    }
  });

  it('script and sounds count for the skills they are: letters for reading and writing, contrasts for listening', () => {
    const log = new Log();
    for (let i = 0; i < 20; i++) {
      log.append([make.intro(LANG, `script:${LANG}:u${i}`)], T0 + i);
      log.append(
        [make.review(LANG, `script:${LANG}:u${i}`, 3, { prompt: 'recognize', skill: 'reading' })],
        T0 + DAY_MS + i,
      );
    }
    const letters = scoreOf(log, T0 + DAY_MS + HOUR_MS).engine.lexical;
    expect(letters.held).toBe(10); // twenty letters are worth ten words
    expect(letters.words).toBe(0); // and are not counted as words
    expect(letters.gain.reading).toBeCloseTo(lexicalLevel(10), 10);
    expect(letters.gain.writing).toBeCloseTo(lexicalLevel(10), 10);
    expect(letters.gain.listening).toBe(0);
    expect(letters.gain.speaking).toBe(0);

    for (let i = 0; i < 6; i++) {
      log.append([make.intro(LANG, `sound:${LANG}:c${i}`)], T0 + 2 * DAY_MS + i);
      log.append(
        [make.review(LANG, `sound:${LANG}:c${i}`, 3, { prompt: 'listen', skill: 'listening' })],
        T0 + 3 * DAY_MS + i,
      );
    }
    const sounds = scoreOf(log, T0 + 3 * DAY_MS + HOUR_MS).engine.lexical;
    expect(sounds.gain.listening).toBeGreaterThan(0);
    expect(sounds.gain.speaking).toBe(0);
    expect(sounds.gain.reading).toBeCloseTo(letters.gain.reading, 10);
  });

  it('does not double count: answers are read against the level the held words already give', () => {
    const { log, at } = holding(250);
    const held = scoreOf(log, at);
    const level = held.abilities.reading.theta;
    expect(level).toBeCloseTo(lexicalLevel(250), 6);
    // Answers that are exactly what this level predicts add nothing on top …
    for (let i = 0; i < 30; i++)
      log.append(SKILLS.map((skill) => make.evidence(LANG, skill, level, 0.5, 1)), at + i * 1000);
    const confirmed = scoreOf(log, at + HOUR_MS);
    expect(confirmed.fluency.score).toBeCloseTo(held.fluency.score, 6);
    // … and answers that say the learner cannot use those words bring the level down below it.
    for (let i = 0; i < 30; i++)
      log.append(SKILLS.map((skill) => make.evidence(LANG, skill, level - 0.3, 0, 1)), at + HOUR_MS + i * 1000);
    const contradicted = scoreOf(log, at + 2 * HOUR_MS);
    expect(contradicted.fluency.score).toBeLessThan(held.fluency.score - 15);
  });

  it("a learner's own logged errors are practice material, not words: retrying them never moves the score", () => {
    const log = new Log();
    log.append(evidenceAt(1.5), T0);
    log.append(
      [
        {
          type: 'error.logged',
          lang: LANG,
          said: 'yo sabo',
          corrected: 'yo sé',
          note: 'Irregular first person.',
          category: 'grammar',
          skill: 'writing',
        },
      ],
      T0 + MINUTE_MS,
    );
    const before = scoreOf(log, T0 + HOUR_MS);
    const errorItem = errorItemId(LANG, 'yo sé');
    expect(isErrorItemId(errorItem)).toBe(true);
    log.append([make.intro(LANG, errorItem, 'error')], T0 + 2 * MINUTE_MS);
    for (let day = 1; day <= 5; day++)
      log.append([make.review(LANG, errorItem, 3, { prompt: 'produce' })], T0 + day * DAY_MS);
    const after = scoreOf(log, T0 + 6 * DAY_MS);
    expect(after.fluency.score).toBe(before.fluency.score);
    expect(after.engine.lexical.held).toBe(0);
    expect(after.items.get(errorItem)!.recalls).toBeGreaterThan(0); // it was practised all the same
  });
});

/* ───────────────────────────── 4. old logs ───────────────────────────── */

describe('logs written before there were no exams', () => {
  it('evidence with origin "checkpoint" is ordinary evidence', () => {
    const run = (origin: 'checkpoint' | 'task') => {
      const log = new Log();
      for (let i = 0; i < 12; i++)
        log.append(
          SKILLS.map((skill) => make.evidence(LANG, skill, 1.5, i % 3 ? 1 : 0, 1, origin)),
          T0 + i * MINUTE_MS,
        );
      return engine.reduce(LANG, log.events, [], T0 + HOUR_MS);
    };
    const old = run('checkpoint');
    const now = run('task');
    expect(old.fluency.score).toBeGreaterThan(50);
    expect(old.fluency.score).toBe(now.fluency.score);
    expect(old.abilities).toEqual(now.abilities);
    expect(old.fluency.history.at(-1)!.measured).toBe(true);
  });

  it('a recorded checkpoint still reduces: counted, its vocabulary estimate read, and nothing planned from it', () => {
    const log = new Log();
    log.append(evidenceAt(1), T0);
    log.append(
      [
        make.activity(LANG, 'checkpoint', 3, { activityId: 'cp-1' }),
        {
          type: 'checkpoint.completed',
          lang: LANG,
          vocabEstimate: 900,
          falseAlarmRate: 0.05,
          imitation: 0.6,
          atStudyMs: 3 * MINUTE_MS,
        },
      ],
      T0 + HOUR_MS,
    );
    const state = engine.reduce(LANG, log.events, [], T0 + 2 * HOUR_MS);
    expect(state.engine.checkpoints).toBe(1);
    expect(state.lastCheckpointAtStudyMs).toBe(3 * MINUTE_MS);
    expect(state.fluency.vocabEstimate!.value).toBeGreaterThan(400);
    expect(state.fluency.studyMs).toBe(3 * MINUTE_MS);
    // And it obeys the same rule as everything else.
    expectClockFree(log.events, []);
  });
});

/* ───────────────────────────── 5. where a learner starts ───────────────────────────── */

describe('the start at onboarding is a starting estimate only', () => {
  it('has a wide band and is not a measurement', () => {
    const log = new Log();
    log.append(engine.placementEvents({ lang: LANG, selfReport: 'B1' }), T0);
    const state = engine.reduce(LANG, log.events, [], T0 + HOUR_MS);
    expect(state.fluency.score).toBeGreaterThan(250);
    expect(state.fluency.hi - state.fluency.lo).toBeGreaterThan(50);
    expect(state.fluency.lastMeasuredAt).toBeUndefined();
    expect(state.fluency.history.every((point) => point.measured === false)).toBe(true);
    for (const skill of SKILLS) expect(state.abilities[skill].n).toBe(0);
    // Left alone it stays where the learner put it, and stays unmeasured.
    const later = engine.reduce(LANG, log.events, [], T0 + 100 * DAY_MS);
    expect(later.fluency.score).toBe(state.fluency.score);
    expect(later.fluency.history.every((point) => point.measured === false)).toBe(true);
  });

  /**
   * How many scored answers (answers to questions, conversation goals, graded production) it
   * takes for the score to come within half a level of the truth and stay there for the day.
   */
  async function correction(claim: 'new' | 'B1', truth: number, outsideWords: number) {
    const packs = makePacks(LANG, { words: 3000 });
    const log = new Log();
    const profile = emptyProfile();
    log.append(engine.placementEvents({ lang: LANG, selfReport: claim }), T0 - HOUR_MS);
    if (claim !== 'new') profile.startedLevel = { [LANG]: claim };
    const start = engine.reduce(LANG, log.events, packs.lexicon, T0).fluency.score;
    const sim = await simulate({
      lang: LANG,
      seed: 3,
      days: 12,
      engine,
      packs,
      log,
      profile,
      trueTheta: truth,
      outsideWords,
      skip: 0,
    });
    const isAnswer = (e: LearnEvent) =>
      (e.type === 'ability.evidence' && e.origin !== 'placement') || e.type === 'production.scored';
    const events = [...sim.log.events].sort((a, b) => a.ts - b.ts);
    let answers = 0;
    let within: { answers: number; day: number } | null = null;
    for (let i = 0; i < events.length; i++) {
      const event = events[i]!;
      if (!isAnswer(event)) continue;
      answers++;
      const score = engine.reduce(LANG, events.slice(0, i + 1), packs.lexicon, event.ts + 1).fluency.score;
      if (Math.abs(score - truth * 100) <= 50) {
        within = { answers, day: 1 + Math.floor((event.ts - T0) / DAY_MS) };
        break;
      }
    }
    const byDay = sim.days.map((d) => Math.round(d.state.fluency.score));
    return { start, within, byDay, final: sim.final };
  }

  it('claims B1 but answers like A1: scoring brings the score within half a level in a few sittings', async () => {
    const result = await correction('B1', 1, 500);
    console.info(
      `claims B1, answers like A1: starts at ${result.start.toFixed(0)}, within half a level after ` +
        `${result.within?.answers} scored answers (day ${result.within?.day}); by day: ${result.byDay.join(' ')}`,
    );
    expect(result.start).toBeGreaterThan(250);
    expect(result.within).not.toBeNull();
    expect(result.within!.answers).toBeLessThanOrEqual(45);
    // And it stays there: the last week is all within half a level.
    for (const score of result.byDay.slice(5)) expect(Math.abs(score - 100)).toBeLessThanOrEqual(50);
  }, 120_000);

  it('claims nothing but answers like B1: the score climbs to within half a level in about a week of sittings', async () => {
    const result = await correction('new', 3, 2500);
    console.info(
      `claims nothing, answers like B1: starts at ${result.start.toFixed(0)}, within half a level after ` +
        `${result.within?.answers} scored answers (day ${result.within?.day}); by day: ${result.byDay.join(' ')}`,
    );
    expect(result.start).toBe(0);
    expect(result.within).not.toBeNull();
    expect(result.within!.answers).toBeLessThanOrEqual(90);
    for (const score of result.byDay.slice(7)) expect(Math.abs(score - 300)).toBeLessThanOrEqual(50);
  }, 120_000);
});

/* ───────────────────────────── 6. six weeks away, in numbers ───────────────────────────── */

describe('six weeks away', () => {
  it('nothing moves while away; 60 % of reviews failed on return is a measured dip; a week back recovers most of it', async () => {
    const packs = makePacks(LANG, { words: 2000 });
    const log = new Log();
    const first = await simulate({
      lang: LANG,
      seed: 9,
      days: 60,
      engine,
      packs,
      log,
      trueTheta: (hours) => 0.4 + hours / 22,
      recall: 0.9,
    });
    const before = first.final;
    const back = first.end + 42 * DAY_MS + 9 * HOUR_MS;
    const away = engine.reduce(LANG, log.events, packs.lexicon, back);

    // Exactly what it was — to the last digit — on every one of the 42 days.
    expect(away.fluency.score).toBe(before.fluency.score);
    const gap = away.fluency.history.slice(before.fluency.history.length);
    expect(gap.length).toBe(42);
    expect(gap.every((point) => point.score === before.fluency.score && point.measured === false)).toBe(true);
    expect(away.fluency.hi - away.fluency.lo).toBeGreaterThan(before.fluency.hi - before.fluency.lo);

    // The first sitting back: forty of the overdue words, sixty in a hundred of them gone.
    const due = [...away.items.values()]
      .filter((item) => item.kind === 'lex' && item.held && item.dueAt <= back)
      .sort((a, b) => a.dueAt - b.dueAt)
      .slice(0, 40);
    expect(due.length).toBe(40);
    due.forEach((item, i) =>
      log.append([make.review(LANG, item.itemId, i % 5 < 3 ? 1 : 3)], back + MINUTE_MS + i * 5000),
    );
    log.append([make.activity(LANG, 'review', 8, { activityId: 'first-back' })], back + 10 * MINUTE_MS);
    const returned = engine.reduce(LANG, log.events, packs.lexicon, back + HOUR_MS);
    expect(returned.engine.lexical.lapsed).toBe(before.engine.lexical.lapsed + 24);
    const dip = before.fluency.score - returned.fluency.score;
    expect(dip).toBeGreaterThan(3);
    expect(dip).toBeLessThan(25);
    expect(returned.fluency.history.at(-1)).toMatchObject({ measured: true, score: returned.fluency.score });

    // A week of ordinary study. What it shows depends on how the learner is scored in it:
    const weekBack = async (answersAt: number) => {
      const copy = new Log('week-back');
      copy.events.push(...log.events);
      const week = await simulate({
        lang: LANG,
        seed: 12,
        days: 7,
        engine,
        packs,
        log: copy,
        start: Math.floor(back / DAY_MS) * DAY_MS + DAY_MS,
        skip: 0,
        trueTheta: answersAt,
        recall: 0.9,
      });
      return week.final;
    };
    // … answering as well as before the break, the lapsed words come back as they are recalled
    // again and the score with them;
    const recovered = await weekBack(before.fluency.score / 100);
    expect(recovered.engine.lexical.lapsed).toBeLessThan(returned.engine.lexical.lapsed);
    expect(recovered.fluency.score).toBeGreaterThan(returned.fluency.score);
    expect(recovered.fluency.score).toBeGreaterThan(before.fluency.score - 6);
    // … answering half a level worse than before, it goes on down: that too is measured.
    const rusty = await weekBack(before.fluency.score / 100 - 0.5);
    expect(rusty.fluency.score).toBeLessThan(returned.fluency.score - 5);
    expect(rusty.fluency.score).toBeLessThan(recovered.fluency.score - 10);
    const band = (state: EngineState) => `${state.fluency.lo.toFixed(0)}–${state.fluency.hi.toFixed(0)}`;
    console.info(
      `six weeks away: before ${before.fluency.score.toFixed(1)} (${band(before)}), ` +
        `on the last day away ${away.fluency.score.toFixed(1)} (${band(away)}), ` +
        `after the first sitting back with 24 of 40 reviews failed ${returned.fluency.score.toFixed(1)}, ` +
        `after a week back answering as before ${recovered.fluency.score.toFixed(1)} (${band(recovered)}), ` +
        `after a week back answering half a level worse ${rusty.fluency.score.toFixed(1)}; ` +
        `words held ${before.engine.lexical.words} → ${returned.engine.lexical.words} → ${recovered.engine.lexical.words}`,
    );
  }, 240_000);
});

/* ───────────────────────────── 7. cost ───────────────────────────── */

describe('cost', () => {
  it('replays a three-year, 30,000-event log quickly', async () => {
    const log = new Log();
    const end = T0 + 1095 * DAY_MS;
    learnOnSchedule(log, LANG, { words: 3400, from: T0, until: end });
    // Two long breaks in the middle: nothing happens during them.
    const onBreak = (day: number) => (day > 300 && day < 390) || (day > 700 && day < 760);
    const kept = log.events.filter((e) => !onBreak(Math.floor((e.ts - T0) / DAY_MS)));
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
      for (const skill of [...SKILLS, ...SKILLS] as Skill[])
        events.push(
          make.evidence(LANG, skill, 0.5 + day / 400, rng() < 0.6 ? 1 : 0, 0.35, 'comprehension'),
        );
      if (day % 3 === 0)
        events.push(make.encounter(LANG, word(1 + Math.floor(rng() * 2000)), rng() < 0.2));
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
    expect(state.engine.lexical.words).toBeGreaterThan(2800);
    expect(state.eventCount).toBe(log.events.length);
    // The two breaks are on the chart as flat, unmeasured stretches — not as dips.
    const { history } = state.fluency;
    // (T0 is mid-morning, so the last study day runs into the first calendar day of each break.)
    for (const [from, to] of [
      [302, 389],
      [702, 759],
    ] as const) {
      for (let day = from; day <= to; day++) {
        expect(history[day]!.score).toBe(history[from - 1]!.score);
        expect(history[day]!.measured).toBe(false);
        expect(history[day]!.studyMs).toBe(0);
      }
    }
    console.info(
      `replay of ${log.events.length} events over 1,095 days (${state.items.size} items): ${perReplay.toFixed(0)} ms`,
    );
    expect(perReplay).toBeLessThan(1500);
  }, 60_000);
});
