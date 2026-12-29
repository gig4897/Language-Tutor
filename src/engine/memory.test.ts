import { describe, expect, it } from 'vitest';
import { createEngine } from './engine';
import { intervalDays, rawIntervalDays, retrievability, reviewMemory } from './memory';
import { DAY_MS, HOUR_MS, MAX_INTERVAL_DAYS, MINUTE_MS, RELEARN_DELAY_MS } from './params';
import { Log, T0, make } from './testkit';

const engine = createEngine({ timeZone: 'UTC' });
const ITEM = 'lex:es:casa|noun';

describe('FSRS memory model', () => {
  it('retrievability is 1 at once, equals the retention at the scheduled interval, and decays', () => {
    expect(retrievability(10, 0)).toBeCloseTo(1, 6);
    expect(retrievability(10, 10)).toBeCloseTo(0.9, 3); // stability = days to 90 %
    expect(retrievability(10, rawIntervalDays(10, 0.85))).toBeCloseTo(0.85, 6);
    expect(retrievability(10, 40)).toBeLessThan(retrievability(10, 20));
    expect(retrievability(0, 5)).toBe(0);
  });

  it('a lower desired retention gives a longer interval', () => {
    expect(rawIntervalDays(10, 0.9)).toBeCloseTo(10, 3);
    expect(intervalDays(10, 0.85)).toBeGreaterThan(intervalDays(10, 0.9) * 1.5);
  });

  it('stability grows with spaced successes and collapses on a lapse', () => {
    let memory = reviewMemory(null, 0, 3);
    const stabilities = [memory.stability];
    for (let i = 0; i < 4; i++) {
      memory = reviewMemory(memory, intervalDays(memory.stability, 0.9) * DAY_MS, 3);
      stabilities.push(memory.stability);
    }
    for (let i = 1; i < stabilities.length; i++)
      expect(stabilities[i]!).toBeGreaterThan(stabilities[i - 1]! * 1.5);
    const lapsed = reviewMemory(memory, memory.stability * DAY_MS, 1);
    expect(lapsed.stability).toBeLessThan(memory.stability / 4);
    expect(lapsed.difficulty).toBeGreaterThan(memory.difficulty);
  });

  it('first grades order initial stability: again < hard < good < easy', () => {
    const s = ([1, 2, 3, 4] as const).map((rating) => reviewMemory(null, 0, rating).stability);
    expect(s[0]!).toBeLessThan(s[1]!);
    expect(s[1]!).toBeLessThan(s[2]!);
    expect(s[2]!).toBeLessThan(s[3]!);
  });

  it('a second review in the same sitting uses the short-term update, not a full spaced one', () => {
    const first = reviewMemory(null, 0, 3);
    const sameSitting = reviewMemory(first, 5 * MINUTE_MS, 3);
    const spaced = reviewMemory(first, 2 * DAY_MS, 3);
    expect(sameSitting.stability).toBeLessThan(first.stability * 1.5);
    expect(spaced.stability).toBeGreaterThan(first.stability * 2);
  });
});

describe('scheduling in the reducer', () => {
  const state = (log: Log, now: number) => engine.reduce('es', log.events, [], now);

  it('a new item is due at once; after a good review it is due when retrievability reaches 0.90', () => {
    const log = new Log();
    log.append([make.intro('es', ITEM)], T0);
    expect(state(log, T0 + 1).items.get(ITEM)!.dueAt).toBe(T0);

    log.append([make.review('es', ITEM, 3)], T0 + 10 * MINUTE_MS);
    const item = state(log, T0 + HOUR_MS).items.get(ITEM)!;
    expect(item.stability).toBeGreaterThan(1);
    const elapsedDays = (item.dueAt - item.memAt) / DAY_MS;
    expect(retrievability(item.stability, elapsedDays)).toBeCloseTo(0.9, 3);
    expect(engine.reduce('es', log.events, [], T0 + HOUR_MS).engine.retention).toBe(0.9);
  });

  it('intervals lengthen across on-time successes and never exceed the cap', () => {
    const log = new Log();
    log.append([make.intro('es', ITEM)], T0);
    let at = T0 + 10 * MINUTE_MS;
    const intervals: number[] = [];
    for (let i = 0; i < 14; i++) {
      log.append([make.review('es', ITEM, 3)], at);
      const item = state(log, at + 1).items.get(ITEM)!;
      intervals.push((item.dueAt - at) / DAY_MS);
      at = item.dueAt;
    }
    expect(intervals[0]!).toBeGreaterThan(1);
    expect(intervals[1]!).toBeGreaterThan(intervals[0]! * 2);
    expect(intervals[2]!).toBeGreaterThan(intervals[1]! * 2);
    for (let i = 1; i < intervals.length; i++)
      expect(intervals[i]!).toBeGreaterThanOrEqual(intervals[i - 1]!);
    expect(Math.max(...intervals)).toBeLessThanOrEqual(MAX_INTERVAL_DAYS + 1e-6);
    expect(intervals[intervals.length - 1]!).toBeCloseTo(MAX_INTERVAL_DAYS, 3);
  });

  it('a failed review comes back after the relearning delay and counts as a lapse only if there was a memory', () => {
    const log = new Log();
    log.append([make.intro('es', ITEM)], T0);
    log.append([make.review('es', ITEM, 1)], T0 + MINUTE_MS);
    let item = state(log, T0 + 2 * MINUTE_MS).items.get(ITEM)!;
    expect(item.dueAt).toBe(T0 + MINUTE_MS + RELEARN_DELAY_MS);
    expect(item.lapses).toBe(0);

    log.append([make.review('es', ITEM, 3)], T0 + 20 * MINUTE_MS);
    log.append([make.review('es', ITEM, 3)], T0 + 3 * DAY_MS);
    const before = state(log, T0 + 3 * DAY_MS + 1).items.get(ITEM)!.stability;
    log.append([make.review('es', ITEM, 1)], T0 + 12 * DAY_MS);
    item = state(log, T0 + 12 * DAY_MS + 1).items.get(ITEM)!;
    expect(item.lapses).toBe(1);
    expect(item.stability).toBeLessThan(before);
    expect(item.dueAt).toBe(T0 + 12 * DAY_MS + RELEARN_DELAY_MS);
  });

  it('an encounter without a lookup counts as a meeting but leaves the memory alone', () => {
    const log = new Log();
    log.append([make.intro('es', ITEM)], T0);
    log.append([make.review('es', ITEM, 3)], T0 + 10 * MINUTE_MS);
    const before = state(log, T0 + DAY_MS).items.get(ITEM)!;
    log.append([make.encounter('es', ITEM)], T0 + DAY_MS);
    const after = state(log, T0 + DAY_MS + 1).items.get(ITEM)!;
    expect(after.stability).toBe(before.stability);
    expect(after.difficulty).toBe(before.difficulty);
    expect(after.memAt).toBe(before.memAt);
    expect(after.encounters).toBe(before.encounters + 1);
    expect(after.lastSeenAt).toBe(T0 + DAY_MS);
    expect(after.dueAt).toBeGreaterThanOrEqual(before.dueAt); // never earlier
  });

  it('meeting an item in input just before it is due postpones the review a little', () => {
    const log = new Log();
    log.append([make.intro('es', ITEM)], T0);
    log.append([make.review('es', ITEM, 3)], T0 + 10 * MINUTE_MS);
    const before = state(log, T0 + DAY_MS).items.get(ITEM)!;
    const justBefore = before.dueAt - HOUR_MS;
    log.append([make.encounter('es', ITEM)], justBefore);
    const after = state(log, justBefore + 1).items.get(ITEM)!;
    const interval = before.dueAt - before.memAt;
    expect(after.dueAt).toBeGreaterThan(before.dueAt);
    expect(after.dueAt - justBefore).toBeCloseTo(interval * 0.25, -4);
  });

  it('an encounter WITH a lookup is implicit testing: the item is brought forward, memory untouched', () => {
    const log = new Log();
    log.append([make.intro('es', ITEM)], T0);
    log.append([make.review('es', ITEM, 3)], T0 + 10 * MINUTE_MS);
    log.append([make.review('es', ITEM, 3)], T0 + 3 * DAY_MS);
    const before = state(log, T0 + 4 * DAY_MS).items.get(ITEM)!;
    expect(before.dueAt).toBeGreaterThan(T0 + 8 * DAY_MS);

    const lookupAt = T0 + 5 * DAY_MS;
    log.append([make.encounter('es', ITEM, true)], lookupAt);
    const after = state(log, lookupAt + 1).items.get(ITEM)!;
    expect(after.dueAt).toBe(lookupAt);
    expect(after.lookups).toBe(1);
    expect(after.stability).toBe(before.stability);
    expect(after.doubt).toBe(true);

    // The next unassisted success clears the doubt and restores the normal schedule.
    log.append([make.review('es', ITEM, 3)], lookupAt + HOUR_MS);
    const cleared = state(log, lookupAt + HOUR_MS + 1).items.get(ITEM)!;
    expect(cleared.doubt).toBe(false);
    expect(cleared.dueAt).toBeGreaterThan(lookupAt + 5 * DAY_MS);
  });

  it('a word met in passing and never looked up is not tracked; a lookup starts tracking it', () => {
    const log = new Log();
    log.append([make.encounter('es', 'lex:es:mesa|noun', false)], T0);
    expect(state(log, T0 + 1).items.size).toBe(0);
    log.append([make.encounter('es', 'lex:es:mesa|noun', true)], T0 + 5);
    const item = state(log, T0 + 10).items.get('lex:es:mesa|noun')!;
    expect(item.source).toBe('lookup');
    expect(item.lookups).toBe(1);
    expect(item.dueAt).toBeLessThanOrEqual(T0 + 10);
  });

  it('an assisted review updates memory but is not a recall', () => {
    const log = new Log();
    log.append([make.intro('es', ITEM)], T0);
    log.append([make.review('es', ITEM, 3, { assisted: true })], T0 + MINUTE_MS);
    const item = state(log, T0 + HOUR_MS).items.get(ITEM)!;
    expect(item.stability).toBeGreaterThan(0);
    expect(item.recalls).toBe(0);
    expect(item.successes).toBe(0);
    expect(item.stage).toBe('introduced');
  });

  it('rule 5: retention relaxes to 0.85 when reviews exceed 25 % of active time, which lengthens intervals', () => {
    const now = T0 + 4 * DAY_MS;
    const withWeek = (reviewMinutes: number, storyMinutes: number) => {
      const log = new Log();
      log.append([make.intro('es', ITEM)], T0);
      log.append([make.review('es', ITEM, 3)], T0 + MINUTE_MS);
      log.append([make.review('es', ITEM, 3)], T0 + 3 * DAY_MS);
      log.append(
        [make.activity('es', 'review', reviewMinutes, { activityId: 'r' })],
        now - HOUR_MS,
      );
      if (storyMinutes > 0)
        log.append(
          [make.activity('es', 'story', storyMinutes, { activityId: 's' })],
          now - HOUR_MS,
        );
      return engine.reduce('es', log.events, [], now);
    };
    const light = withWeek(10, 40); // 20 % reviews
    const heavy = withWeek(20, 30); // 40 % reviews
    const tiny = withWeek(10, 0); // 100 % of too little time to judge
    expect(light.engine.retention).toBe(0.9);
    expect(heavy.engine.retention).toBe(0.85);
    expect(tiny.engine.retention).toBe(0.9);
    expect(heavy.items.get(ITEM)!.dueAt).toBeGreaterThan(light.items.get(ITEM)!.dueAt);
    expect(heavy.items.get(ITEM)!.stability).toBe(light.items.get(ITEM)!.stability);
    const elapsed = (heavy.items.get(ITEM)!.dueAt - heavy.items.get(ITEM)!.memAt) / DAY_MS;
    expect(retrievability(heavy.items.get(ITEM)!.stability, elapsed)).toBeCloseTo(0.85, 3);
  });

  it('difficulty comes from the lexicon, else the snapshot rank, else a default by kind', () => {
    const log = new Log();
    log.append(
      [
        make.intro('es', 'lex:es:w10|noun'),
        {
          type: 'item.introduced',
          lang: 'es',
          itemId: 'lex:es:raro|noun',
          source: 'lens-text',
          snapshot: { text: 'raro', en: 'rare', rank: 2500 },
        },
        make.intro('es', 'lex:es:desconocido|noun', 'lookup'),
        make.intro('es', 'gram:es:ser-vs-estar'),
        make.intro('es', 'script:es:rr', 'script'),
      ],
      T0,
    );
    const lexicon = [
      {
        id: 'lex:es:w10|noun',
        lemma: 'w10',
        pos: 'noun' as const,
        rank: 10,
        b: 0.55,
        glosses: ['x'],
      },
    ];
    const items = engine.reduce('es', log.events, lexicon, T0 + 1).items;
    expect(items.get('lex:es:w10|noun')!.b).toBe(0.55);
    expect(items.get('lex:es:raro|noun')!.b).toBe(3);
    expect(items.get('lex:es:desconocido|noun')!.b).toBe(4.5);
    expect(items.get('gram:es:ser-vs-estar')!).toMatchObject({ kind: 'gram', b: 2 });
    expect(items.get('script:es:rr')!).toMatchObject({ kind: 'script', b: 0.3 });
    expect(items.get('lex:es:raro|noun')!.snapshot).toEqual({
      text: 'raro',
      en: 'rare',
      rank: 2500,
    });
  });
});
