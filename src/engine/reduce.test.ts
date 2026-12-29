import { describe, expect, it } from 'vitest';
import type { LearnEvent } from '@/contracts/learner';
import { createEngine } from './engine';
import { DAY_MS, HOUR_MS } from './params';
import { orderEvents } from './reduce';
import { Log, T0, make, makePacks, mulberry32, serialise, shuffled, simulate } from './testkit';

const engine = createEngine({ timeZone: 'UTC' });

describe('replay', () => {
  it('is independent of arrival order and of duplicated events', async () => {
    const packs = makePacks('hi');
    const sim = await simulate({ lang: 'hi', seed: 21, days: 8, engine, packs, skip: 0.2 });
    const events = sim.log.events;
    expect(events.length).toBeGreaterThan(500);
    const now = sim.end;
    const reference = serialise(engine.reduce('hi', events, packs.lexicon, now));

    const rng = mulberry32(99);
    for (let round = 0; round < 4; round++) {
      const mixed = shuffled(events, rng);
      // Sync delivers the same event twice now and then: sprinkle in duplicates.
      const withDuplicates = shuffled([...mixed, ...mixed.filter(() => rng() < 0.3)], rng);
      expect(serialise(engine.reduce('hi', withDuplicates, packs.lexicon, now))).toBe(reference);
    }
  });

  it('gives the same state when two devices append in different orders (set union)', () => {
    const a = new Log('device-a');
    const b = new Log('device-b');
    const item = 'lex:es:w1|noun';
    a.append([make.intro('es', item)], T0);
    b.append([make.review('es', item, 3)], T0 + HOUR_MS);
    a.append([make.review('es', item, 3)], T0 + 2 * DAY_MS);
    b.append([make.evidence('es', 'reading', 1, 1)], T0 + 2 * DAY_MS + 5);
    const lexicon = makePacks('es').lexicon;
    const now = T0 + 3 * DAY_MS;
    const ab = engine.reduce('es', [...a.events, ...b.events], lexicon, now);
    const ba = engine.reduce('es', [...b.events, ...a.events], lexicon, now);
    expect(serialise(ab)).toBe(serialise(ba));
    expect(ab.eventCount).toBe(4);
    expect(ab.items.get(item)?.reviews).toBe(2);
  });

  it('sorts by (ts, id), with id breaking ties', () => {
    const base = { device: 'd', lang: 'es', v: 1 } as const;
    const events: LearnEvent[] = [
      {
        ...base,
        id: 'b',
        ts: 10,
        type: 'item.introduced',
        itemId: 'lex:es:x|noun',
        source: 'story',
      },
      {
        ...base,
        id: 'a',
        ts: 10,
        type: 'item.introduced',
        itemId: 'lex:es:y|noun',
        source: 'story',
      },
      {
        ...base,
        id: 'z',
        ts: 5,
        type: 'item.introduced',
        itemId: 'lex:es:z|noun',
        source: 'story',
      },
    ];
    expect(orderEvents('es', events).map((e) => e.id)).toEqual(['z', 'a', 'b']);
  });

  it('ignores other languages, unknown schema versions, malformed events and unknown types', () => {
    const log = new Log();
    log.append([make.intro('es', 'lex:es:w1|noun'), make.intro('fr', 'lex:fr:w1|noun')], T0);
    const odd = [
      { ...log.events[0]!, id: 'v2', v: 2 },
      { ...log.events[0]!, id: 'nan', ts: Number.NaN },
      { id: 'mystery', ts: T0, device: 'd', lang: 'es', v: 1, type: 'something.new' },
      null,
    ] as unknown as LearnEvent[];
    const state = engine.reduce('es', [...log.events, ...odd], [], T0 + 1000);
    expect([...state.items.keys()]).toEqual(['lex:es:w1|noun']);
    expect(state.lang).toBe('es');
    expect(state.eventCount).toBe(2); // the es introduction and the unknown-type event, which folds to nothing
  });

  it('starts from an empty, well-formed state', () => {
    const state = engine.reduce('zh', [], [], T0);
    expect(state.items.size).toBe(0);
    expect(state.fluency.score).toBe(0);
    expect(state.fluency.cefr).toBe('pre-A1');
    expect(state.fluency.history).toEqual([]);
    expect(state.fluency.vocabEstimate).toBeNull();
    expect(state.fluency.hoursToNext).toBeNull();
    expect(state.abilities.listening).toMatchObject({ theta: 0, sigma: 1, n: 0 });
    expect(state.week).toEqual({ daysThisWeek: 0, goalDays: 5, days: [] });
    expect(state.strands.share).toEqual({ input: 0, output: 0, language: 0, fluency: 0 });
    expect(state.errors).toEqual([]);
    expect(state.canDo).toEqual([]);
    // Mandarin, first hours: the script-and-sounds allowance is in force.
    expect(state.strands.target).toEqual({
      input: 0.25,
      output: 0.21,
      language: 0.32,
      fluency: 0.22,
    });
    expect(state.eventCount).toBe(0);
  });

  it('is pure: reducing twice gives equal results and does not mutate its input', async () => {
    const packs = makePacks('es');
    const sim = await simulate({ lang: 'es', seed: 4, days: 3, engine, packs });
    const frozen = sim.log.events.map((e) => Object.freeze({ ...e }));
    const first = engine.reduce('es', frozen, packs.lexicon, sim.end);
    const second = engine.reduce('es', frozen, packs.lexicon, sim.end);
    expect(serialise(first)).toBe(serialise(second));
  });
});

describe('tasks and their variations', () => {
  it('a log from before variations existed counts each played task as played as written', () => {
    const log = new Log();
    log.append([make.activity('es', 'task', 5, { activityId: 'a', taskId: 'task:es:a1-0' })], T0);
    log.append(
      [
        make.activity('es', 'task', 5, {
          activityId: 'b',
          taskId: 'task:es:a1-1',
          variationId: 'busy',
        }),
      ],
      T0 + HOUR_MS,
    );
    log.append(
      [make.activity('es', 'task', 5, { activityId: 'c', taskId: 'task:es:a1-0' })],
      T0 + 2 * HOUR_MS,
    );
    const state = engine.reduce('es', log.events, [], T0 + DAY_MS);
    expect(state.seenVariations).toEqual({
      'task:es:a1-0#': T0 + 2 * HOUR_MS,
      'task:es:a1-1#busy': T0 + HOUR_MS,
    });
    expect(state.seenTasks).toEqual({
      'task:es:a1-0': T0 + 2 * HOUR_MS,
      'task:es:a1-1': T0 + HOUR_MS,
    });
    expect(state.engine.recent.map((a) => a.variationId)).toEqual([undefined, 'busy', undefined]);
  });
});
