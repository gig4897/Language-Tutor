import { describe, expect, it } from 'vitest';
import type { ActivityPlan, Sentence, TextToken } from '@/contracts/activity';
import type { LexEntry } from '@/contracts/content';
import { rankToB } from '@/contracts/difficulty';
import { SKILLS, type NewEvent } from '@/contracts/learner';
import { createEngine } from './engine';
import {
  DAY_MS,
  HOUR_MS,
  KNOWN_THRESHOLD,
  LEXICAL_CAUTION_Z,
  MINUTE_MS,
  P_CAP_DOUBT,
  P_CAP_LOOKED_UP,
  P_CAP_UNVERIFIED,
} from './params';
import { nextProbeRank, type ProbeAnswer } from './placement';
import * as record from './record';
import type { EngineState } from './state';
import { Log, T0, make, makePacks, simulate } from './testkit';
import { vocabularyAt } from './vocabulary';

/** isKnown counts for the top 100 / 500 / 1,000 / 2,500 words, by placement. Deterministic. */
const TABLE = {
  A1: [100, 162, 162, 162],
  A1probe: [100, 173, 173, 173],
  A2: [100, 429, 429, 429],
  A2probe: [100, 453, 453, 453],
  B1: [100, 500, 911, 911],
  B1probe: [100, 500, 935, 935],
} as const;

const engine = createEngine({ timeZone: 'UTC' });
const ITEM = 'lex:es:libro|noun';

/** A plain frequency list: rank 1 … 3,000, difficulty from the shared mapping. */
const LEXICON: LexEntry[] = Array.from({ length: 3000 }, (_, i) => ({
  id: `lex:es:w${i + 1}|noun`,
  lemma: `w${i + 1}`,
  pos: 'noun' as const,
  rank: i + 1,
  b: rankToB(i + 1),
  glosses: ['x'],
}));
const word = (rank: number): LexEntry => LEXICON[rank - 1]!;

/** How many of the top 100 / 500 / 1,000 / 2,500 words isKnown credits. */
function credited(state: EngineState, now: number): [number, number, number, number] {
  const count = (top: number) =>
    LEXICON.slice(0, top).filter((e) => engine.isKnown(state, e.id, e.b, now)).length;
  return [count(100), count(500), count(1000), count(2500)];
}

/** The placement probe as a learner who knows exactly the `size` most frequent words answers it. */
function probeOf(selfReport: string, size: number): ProbeAnswer[] {
  const answers: ProbeAnswer[] = [];
  for (;;) {
    const rank = nextProbeRank(selfReport, answers);
    if (rank === null) return answers;
    answers.push({ rank, known: rank <= size });
  }
}

function placedState(selfReport: string, probe?: ProbeAnswer[]) {
  const log = new Log();
  log.append(engine.placementEvents({ lang: 'es', selfReport, probe }), T0);
  const now = T0 + MINUTE_MS;
  return { log, now, state: engine.reduce('es', log.events, LEXICON, now) };
}

function plan(parts: Partial<ActivityPlan> = {}): ActivityPlan {
  return {
    id: `story-${parts.id ?? 1}`,
    kind: 'story',
    strand: 'input',
    lang: 'es',
    reason: '',
    estMinutes: 4,
    level: 2,
    reviewItemIds: [],
    newItemIds: [],
    constraints: {
      coverage: [0.95, 0.98],
      maxNewItems: 0,
      lengthTokens: 60,
      romanization: 'off',
      metaLanguage: 'en',
    },
    seed: {},
    needsModel: true,
    skills: ['reading'],
    ...parts,
  };
}

/** One sentence made of the given words, all shown as known. */
function textOf(ranks: number[]): Sentence[] {
  const tokens: TextToken[] = ranks.map((rank) => ({
    surface: word(rank).lemma,
    isWord: true,
    itemIds: [word(rank).id],
    known: true,
    isNew: false,
    gloss: 'x',
  }));
  return [{ text: tokens.map((t) => t.surface).join(' '), en: '…', tokens }];
}

describe('words a placed learner is credited with (no memory record)', () => {
  /*
   * The table the coverage rule rests on. Before this model the same cases gave
   *   new 0/0/0/0 · A1 0/0/0/0 · A2 1/1/1/1 · B1 100/500/580/580
   * because the 500 commonest words all have difficulties between 0.2 and 1.0, too close to an
   * A1–A2 ability for "ability minus difficulty" to reach 0.85.
   */
  it.each([
    ['new', null, [0, 0, 0, 0]],
    ['new', 0, [0, 0, 0, 0]],
    ['A1', null, TABLE.A1],
    ['A1', 500, TABLE.A1probe],
    ['A2', null, TABLE.A2],
    ['A2', 1250, TABLE.A2probe],
    ['B1', null, TABLE.B1],
    ['B1', 2500, TABLE.B1probe],
  ] as const)(
    'self-report %s, probe %s → top 100 / 500 / 1,000 / 2,500 = %j',
    (level, size, expected) => {
      const { state, now } = placedState(level, size === null ? undefined : probeOf(level, size));
      expect(credited(state, now)).toEqual(expected);
    },
  );

  it('the numbers are sensible: the common words for certain, then fewer, and never the whole level', () => {
    const nominal = { A1: 500, A2: 1250, B1: 2500 } as const;
    for (const level of ['A1', 'A2', 'B1'] as const) {
      const { state, now } = placedState(level);
      const [top100, , , top2500] = credited(state, now);
      expect(top100).toBe(100); // everyone above "new" knows the hundred commonest words
      // Conservative: about a third of the level's nominal vocabulary — the words they are at
      // least 85 % likely to know. The rest of it they know about half of, which is not enough.
      expect(top2500 / nominal[level]).toBeGreaterThan(0.28);
      expect(top2500 / nominal[level]).toBeLessThan(0.45);
      // No gaps: what is credited is exactly the top of the frequency list.
      for (let rank = 1; rank <= 2500; rank++) {
        expect(engine.isKnown(state, word(rank).id, word(rank).b, now)).toBe(rank <= top2500);
      }
    }
  });

  it('a brand-new learner knows nothing, not even the most frequent word', () => {
    const fresh = engine.reduce('es', [], LEXICON, T0);
    expect(engine.pKnown(fresh, word(1).id, word(1).b, T0)).toBe(0);
    const { state, now } = placedState('new');
    expect(engine.pKnown(state, word(1).id, word(1).b, now)).toBe(0);
    expect(credited(state, now)).toEqual([0, 0, 0, 0]);
  });

  it('falls with rank: near-certain for the commonest words, a half around the vocabulary credited', () => {
    const { state, now } = placedState('A2');
    const p = (rank: number) => engine.pKnown(state, word(rank).id, word(rank).b, now);
    let previous = 1;
    for (let rank = 1; rank <= 3000; rank += 7) {
      expect(p(rank)).toBeLessThanOrEqual(previous);
      previous = p(rank);
    }
    expect(p(10)).toBeGreaterThan(0.999);
    expect(p(100)).toBeGreaterThan(0.99);
    expect(p(300)).toBeGreaterThan(0.9);
    expect(p(2500)).toBeLessThan(0.1);
    // Judged half a σ below the estimate (caution), the 50 % point sits a little under it.
    const { theta, sigma } = state.engine.vocabulary;
    const cautious = vocabularyAt(theta - LEXICAL_CAUTION_Z * sigma);
    expect(cautious).toBeLessThan(vocabularyAt(theta));
    expect(p(Math.round(cautious))).toBeCloseTo(0.5, 1);
  });

  it('a probe that shows more (or less) than the self-report moves the credit accordingly', () => {
    const modest = placedState('A1', probeOf('A1', 2000)); // said A1, knows 2,000 words
    const boastful = placedState('B1', probeOf('B1', 300)); // said B1, knows 300
    const a1 = placedState('A1');
    const b1 = placedState('B1');
    expect(credited(modest.state, modest.now)[3]).toBeGreaterThan(
      credited(a1.state, a1.now)[3] * 2.5,
    );
    expect(credited(boastful.state, boastful.now)[3]).toBeLessThan(
      credited(b1.state, b1.now)[3] / 4,
    );
    expect(credited(boastful.state, boastful.now)[0]).toBeGreaterThan(50);
  });

  it('the less sure we are of the vocabulary, the less we claim', () => {
    const { log, now, state } = placedState('B1');
    const before = credited(state, now)[3];
    // A checkpoint whose answers agree with the placement: same estimate, less doubt.
    const size = vocabularyAt(state.engine.vocabulary.theta);
    const ranks = [0.1, 0.2, 0.3, 0.45, 0.6, 1.7, 2.2, 3, 4, 6].map((f) => Math.round(size * f));
    log.append(
      ranks.map((rank): NewEvent => ({
        type: 'ability.evidence',
        lang: 'es',
        skill: 'reading',
        b: rankToB(rank),
        score: rank < size ? 1 : 0,
        weight: 0.5,
        origin: 'checkpoint',
        itemId: `lex:es:~rank${rank}|other`,
      })),
      now,
    );
    const after = engine.reduce('es', log.events, LEXICON, now + MINUTE_MS);
    expect(after.engine.vocabulary.sigma).toBeLessThan(state.engine.vocabulary.sigma - 0.05);
    expect(Math.abs(after.engine.vocabulary.theta - state.engine.vocabulary.theta)).toBeLessThan(
      0.15,
    );
    expect(credited(after, now + MINUTE_MS)[3]).toBeGreaterThan(before);
  });

  it('items that are not words still go by ability against their CEFR difficulty', () => {
    const a2 = placedState('A2');
    const fresh = placedState('new');
    // An A1 chunk, an A1 grammar point and a script unit: known to a learner placed at A2 …
    for (const [id, b] of [
      ['chunk:es:por-favor', 0.6],
      ['gram:es:articles', 0.6],
      ['script:es:rr', 0.3],
    ] as const) {
      expect(engine.isKnown(a2.state, id, b, a2.now)).toBe(true);
      expect(engine.isKnown(fresh.state, id, b, fresh.now)).toBe(false);
    }
    // … but not a B1 grammar point.
    expect(engine.isKnown(a2.state, 'gram:es:subjunctive', 2.5, a2.now)).toBe(false);
  });

  it('an item introduced as new is not counted as known before it has been reviewed, whatever the level', () => {
    const { log, now } = placedState('C1');
    log.append([make.intro('es', word(40).id, 'story')], now);
    const state = engine.reduce('es', log.events, LEXICON, now + 1);
    expect(engine.pKnown(state, word(41).id, word(41).b, now + 1)).toBeGreaterThan(0.99);
    expect(engine.pKnown(state, word(40).id, word(40).b, now + 1)).toBeCloseTo(P_CAP_UNVERIFIED, 6);
    expect(engine.isKnown(state, word(40).id, word(40).b, now + 1)).toBe(false);
  });

  it('returns 0 for an untracked item with no usable difficulty', () => {
    const state = engine.reduce('es', [], [], T0);
    expect(engine.pKnown(state, 'lex:es:x|noun', Number.NaN, T0)).toBe(0);
  });

  it('a learner who started from nothing is never credited with words they have not met', async () => {
    const packs = makePacks('es');
    const sim = await simulate({ lang: 'es', seed: 5, days: 30, engine, packs, skip: 0.1 });
    const state = sim.final;
    expect(state.items.size).toBeGreaterThan(150);
    expect(state.engine.checkpoints).toBeGreaterThanOrEqual(2); // the yes/no tests have been taken
    const leaked = packs.lexicon.filter(
      (e) => !state.items.has(e.id) && engine.isKnown(state, e.id, e.b, sim.end),
    );
    expect(leaked).toEqual([]);
    expect(state.engine.vocabulary.theta).toBeLessThan(0.05);
  });
});

describe('implicit evidence corrects a wrong placement, in both directions', () => {
  it('a tapped lookup on a word we assumed known marks it unknown', () => {
    const { log, now, state } = placedState('A2');
    const target = word(150);
    expect(engine.isKnown(state, target.id, target.b, now)).toBe(true);
    log.append(
      record.storyFinished({
        plan: plan(),
        state,
        sentences: textOf([20, 150, 300]),
        lookedUp: [target.id],
        mode: 'read',
        ms: 60_000,
        completed: true,
        now,
      }),
      now,
    );
    const after = engine.reduce('es', log.events, LEXICON, now + MINUTE_MS);
    expect(engine.isKnown(after, target.id, target.b, now + MINUTE_MS)).toBe(false);
    expect(engine.pKnown(after, target.id, target.b, now + MINUTE_MS)).toBeLessThanOrEqual(
      P_CAP_LOOKED_UP,
    );
    expect(after.items.get(target.id)).toMatchObject({
      source: 'lookup',
      lookups: 1,
      stage: 'introduced',
    });
    expect(after.items.get(target.id)!.dueAt).toBeLessThanOrEqual(now + MINUTE_MS); // and it is queued for practice
    // The words around it that were not tapped are still credited.
    expect(engine.isKnown(after, word(20).id, word(20).b, now + MINUTE_MS)).toBe(true);
  });

  it('a few lookups of common words pull the whole credit down quickly — and never cost score', () => {
    const { log, now, state } = placedState('A2');
    const before = credited(state, now);
    let current = state;
    const counts: number[] = [before[1]];
    [60, 110, 180, 240, 310].forEach((rank, i) => {
      const at = now + (i + 1) * MINUTE_MS;
      log.append(record.dictionaryLookup({ state: current, itemId: word(rank).id, now: at }), at);
      current = engine.reduce('es', log.events, LEXICON, at + 1);
      counts.push(credited(current, at + 1)[1]);
    });
    for (let i = 1; i < counts.length; i++) expect(counts[i]!).toBeLessThan(counts[i - 1]!);
    expect(counts[1]!).toBeLessThan(before[1] * 0.85); // the first lookup alone takes a good bite
    expect(counts[counts.length - 1]!).toBeLessThan(before[1] * 0.45);
    expect(credited(current, now + 10 * MINUTE_MS)[0]).toBeGreaterThan(40); // but not to nothing
    expect(current.engine.vocabulary.theta).toBeLessThan(state.engine.vocabulary.theta - 0.5);
    // Looking words up is free: the score and the four abilities are untouched.
    expect(current.fluency.score).toBe(state.fluency.score);
    for (const skill of SKILLS)
      expect(current.abilities[skill].theta).toBe(state.abilities[skill].theta);
  });

  it("a lookup of a word above the learner's level says nothing new", () => {
    const { log, now, state } = placedState('A2');
    log.append(record.dictionaryLookup({ state, itemId: word(2800).id, now }), now);
    const after = engine.reduce('es', log.events, LEXICON, now + 1);
    expect(after.engine.vocabulary.theta).toBeCloseTo(state.engine.vocabulary.theta, 1);
    expect(credited(after, now + 1)[1]).toBeGreaterThan(credited(state, now)[1] - 15);
  });

  it('texts read without lookups and understood raise the credit', () => {
    const { log, now, state } = placedState('A2');
    const before = credited(state, now)[3];
    let current = state;
    const series: number[] = [before];
    for (let i = 0; i < 8; i++) {
      const at = now + (i + 1) * 10 * MINUTE_MS;
      // A text pitched at what we believe they know: its hardest words sit at the edge of the credit.
      const edge = credited(current, at)[3];
      const ranks = [
        3,
        17,
        60,
        140,
        edge - 40,
        edge - 30,
        edge - 20,
        edge - 10,
        edge - 5,
        edge - 1,
      ];
      log.append(
        record.storyFinished({
          plan: plan({ id: `s${i}` }),
          state: current,
          sentences: textOf(ranks),
          answers: [
            { skill: 'reading', b: 1.8, correct: true },
            { skill: 'reading', b: 2.1, correct: true },
          ],
          mode: 'read',
          ms: 240_000,
          completed: true,
          lexicon: LEXICON,
          now: at,
        }),
        at,
      );
      current = engine.reduce('es', log.events, LEXICON, at + 1000);
      series.push(credited(current, at + 1000)[3]);
    }
    for (let i = 1; i < series.length; i++) expect(series[i]!).toBeGreaterThan(series[i - 1]!);
    expect(series[series.length - 1]!).toBeGreaterThan(before * 1.25);
    expect(current.engine.vocabulary.sigma).toBeLessThan(state.engine.vocabulary.sigma);
    // Nothing was added to the learner's items: these words are still only assumed.
    expect(current.items.size).toBe(0);
  });

  it('…but only when the text was understood, and only with the lexicon to rank the words by', () => {
    const { now, state } = placedState('A2');
    const edge = credited(state, now)[3];
    const base = {
      plan: plan(),
      state,
      sentences: textOf([edge - 3, edge - 2, edge - 1]),
      mode: 'read' as const,
      ms: 60_000,
      completed: true,
    };
    const right = [{ skill: 'reading' as const, b: 2, correct: true }];
    const wrong = [
      { skill: 'reading' as const, b: 2, correct: true },
      { skill: 'reading' as const, b: 2, correct: false },
    ];
    const encounters = (events: NewEvent[]) =>
      events.filter((e) => e.type === 'item.encounter').length;
    expect(encounters(record.storyFinished({ ...base, answers: right, lexicon: LEXICON }))).toBe(3);
    expect(encounters(record.storyFinished({ ...base, answers: wrong, lexicon: LEXICON }))).toBe(0);
    expect(encounters(record.storyFinished({ ...base, answers: [], lexicon: LEXICON }))).toBe(0);
    expect(encounters(record.storyFinished({ ...base, answers: right }))).toBe(0);
    expect(
      encounters(
        record.storyFinished({ ...base, answers: right, lexicon: LEXICON, completed: false }),
      ),
    ).toBe(0);
    // Only the hardest few words of a text are recorded, not every word in it.
    const long = textOf(Array.from({ length: 40 }, (_, i) => 10 + i * 5));
    const events = record.storyFinished({
      ...base,
      sentences: long,
      answers: right,
      lexicon: LEXICON,
    });
    expect(
      events
        .filter((e) => e.type === 'item.encounter')
        .map((e) => (e as { itemId: string }).itemId),
    ).toEqual([205, 200, 195, 190, 185].map((rank) => word(rank).id));
  });

  it('a checkpoint corrects it either way: "yes" beyond the credit raises it, "no" inside it lowers it', () => {
    const { log, now, state } = placedState('A2');
    const before = credited(state, now)[3];
    const answer = (rank: number, yes: boolean): NewEvent => ({
      type: 'ability.evidence',
      lang: 'es',
      skill: 'reading',
      b: rankToB(rank),
      score: yes ? 1 : 0,
      weight: 0.5,
      origin: 'checkpoint',
      itemId: word(rank).id,
    });
    const up = new Log('up');
    up.events.push(...log.events);
    up.append(
      [900, 1300, 1800, 2400, 2900].map((rank) => answer(rank, true)),
      now,
    );
    const down = new Log('down');
    down.events.push(...log.events);
    down.append(
      [80, 150, 220, 300, 380].map((rank) => answer(rank, false)),
      now,
    );
    expect(credited(engine.reduce('es', up.events, LEXICON, now + 1), now + 1)[3]).toBeGreaterThan(
      before * 1.5,
    );
    expect(credited(engine.reduce('es', down.events, LEXICON, now + 1), now + 1)[3]).toBeLessThan(
      before * 0.5,
    );
  });

  it('checkpoint answers about words the learner has studied here do not touch the outside vocabulary', () => {
    const { log, now, state } = placedState('A2');
    log.append([make.intro('es', word(2000).id, 'story')], now);
    log.append([make.review('es', word(2000).id, 3)], now + 1);
    log.append(
      [
        {
          type: 'ability.evidence',
          lang: 'es',
          skill: 'reading',
          b: word(2000).b,
          score: 1,
          weight: 0.5,
          origin: 'checkpoint',
          itemId: word(2000).id,
        },
      ],
      now + 2,
    );
    const after = engine.reduce('es', log.events, LEXICON, now + 3);
    expect(after.engine.vocabulary.theta).toBe(state.engine.vocabulary.theta);
    expect(after.abilities.reading.theta).toBeGreaterThan(state.abilities.reading.theta); // it still counts for reading
  });
});

describe('pKnown from memory (items with a review history)', () => {
  function reviewed(...steps: Array<(log: Log, t: number) => number>): { log: Log; t: number } {
    const log = new Log();
    log.append([make.intro('es', ITEM)], T0);
    let t = T0;
    for (const step of steps) t = step(log, t);
    return { log, t };
  }
  const good = (log: Log, t: number) => {
    log.append([make.review('es', ITEM, 3)], t + 10 * MINUTE_MS);
    return t + 10 * MINUTE_MS;
  };

  it('follows FSRS retrievability: sure just after a success, 0.90 when due, below the threshold when long overdue', () => {
    const { log, t } = reviewed(good);
    const state = engine.reduce('es', log.events, [], t + 1);
    const item = state.items.get(ITEM)!;
    expect(engine.pKnown(state, ITEM, item.b, t + HOUR_MS)).toBeGreaterThan(0.97);
    expect(engine.pKnown(state, ITEM, item.b, item.dueAt)).toBeCloseTo(0.9, 2);
    expect(engine.isKnown(state, ITEM, item.b, item.dueAt)).toBe(true);
    const interval = item.dueAt - item.memAt;
    expect(engine.pKnown(state, ITEM, item.b, item.memAt + 3 * interval)).toBeLessThan(
      KNOWN_THRESHOLD,
    );
    expect(engine.isKnown(state, ITEM, item.b, item.memAt + 3 * interval)).toBe(false);
  });

  it('memory overrides ability: a beginner knows the words they have learned', () => {
    const { log, t } = reviewed(good);
    const state = engine.reduce('es', log.events, [], t + 1);
    expect(state.abilities.reading.theta).toBe(0);
    expect(engine.isKnown(state, ITEM, 4.5, t + HOUR_MS)).toBe(true);
  });

  it('is capped after a failed review, even though the answer was just shown', () => {
    const { log, t } = reviewed(good, (l, at) => {
      l.append([make.review('es', ITEM, 1)], at + 2 * DAY_MS);
      return at + 2 * DAY_MS;
    });
    const state = engine.reduce('es', log.events, [], t + 1);
    expect(engine.pKnown(state, ITEM, 1, t + MINUTE_MS)).toBeLessThanOrEqual(P_CAP_DOUBT);
    expect(engine.isKnown(state, ITEM, 1, t + MINUTE_MS)).toBe(false);
  });

  it('is capped after a lookup until the next unassisted success', () => {
    const { log, t } = reviewed(good, (l, at) => {
      l.append([make.encounter('es', ITEM, true)], at + HOUR_MS);
      return at + HOUR_MS;
    });
    let state = engine.reduce('es', log.events, [], t + 1);
    expect(engine.pKnown(state, ITEM, 1, t + 1)).toBeLessThanOrEqual(P_CAP_DOUBT);

    log.append([make.review('es', ITEM, 3, { assisted: true })], t + 2 * HOUR_MS);
    state = engine.reduce('es', log.events, [], t + 2 * HOUR_MS + 1);
    expect(engine.isKnown(state, ITEM, 1, t + 2 * HOUR_MS + 1)).toBe(false); // help does not clear the doubt

    log.append([make.review('es', ITEM, 3)], t + 3 * HOUR_MS);
    state = engine.reduce('es', log.events, [], t + 3 * HOUR_MS + 1);
    expect(engine.isKnown(state, ITEM, 1, t + 3 * HOUR_MS + 1)).toBe(true);
  });

  it('stays below the threshold while every success so far needed help', () => {
    const log = new Log();
    log.append([make.intro('es', ITEM)], T0);
    log.append([make.review('es', ITEM, 3, { assisted: true })], T0 + MINUTE_MS);
    const state = engine.reduce('es', log.events, [], T0 + 2 * MINUTE_MS);
    expect(engine.pKnown(state, ITEM, 1, T0 + 2 * MINUTE_MS)).toBeCloseTo(P_CAP_UNVERIFIED, 6);
    expect(engine.isKnown(state, ITEM, 1, T0 + 2 * MINUTE_MS)).toBe(false);
  });

  it('isKnown is exactly pKnown ≥ 0.85', () => {
    const { log, t } = reviewed(good);
    const state = engine.reduce('es', log.events, [], t + 1);
    const item = state.items.get(ITEM)!;
    for (let k = 0; k <= 40; k++) {
      const now = item.memAt + (k / 10) * (item.dueAt - item.memAt);
      expect(engine.isKnown(state, ITEM, item.b, now)).toBe(
        engine.pKnown(state, ITEM, item.b, now) >= 0.85,
      );
    }
  });
});

describe('coverage', () => {
  const word = (known: boolean, isNew = false): TextToken => ({
    surface: 'w',
    isWord: true,
    itemIds: ['lex:es:w|noun'],
    known,
    isNew,
  });
  const punctuation: TextToken = {
    surface: '.',
    isWord: false,
    itemIds: [],
    known: false,
    isNew: false,
  };

  it('is the share of known word tokens', () => {
    expect(engine.coverage([word(true), word(true), word(true), word(false)])).toBe(0.75);
  });

  it('ignores punctuation and leaves glossed new items out of the count altogether', () => {
    const tokens = [
      word(true),
      punctuation,
      word(false, true),
      word(true),
      word(false, true),
      punctuation,
      word(false),
    ];
    expect(engine.coverage(tokens)).toBeCloseTo(2 / 3, 10);
  });

  it('a 20-token text with one unknown word is at the 95 % floor', () => {
    const tokens = [...Array.from({ length: 19 }, () => word(true)), word(false)];
    expect(engine.coverage(tokens)).toBe(0.95);
  });

  it('is 1 for a text with nothing to count', () => {
    expect(engine.coverage([])).toBe(1);
    expect(engine.coverage([punctuation, word(false, true)])).toBe(1);
  });
});
