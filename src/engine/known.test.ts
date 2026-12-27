import { describe, expect, it } from 'vitest';
import type { TextToken } from '@/contracts/activity';
import { rankToB } from '@/contracts/difficulty';
import { createEngine } from './engine';
import {
  DAY_MS,
  HOUR_MS,
  KNOWN_THRESHOLD,
  MINUTE_MS,
  P_CAP_DOUBT,
  P_CAP_LOOKED_UP,
  P_CAP_UNVERIFIED,
} from './params';
import { Log, T0, make } from './testkit';

const engine = createEngine({ timeZone: 'UTC' });
const ITEM = 'lex:es:libro|noun';

function placed(selfReport: string): { log: Log; now: number } {
  const log = new Log();
  log.append(engine.placementEvents({ lang: 'es', selfReport }), T0);
  return { log, now: T0 + MINUTE_MS };
}

describe('pKnown from ability (items without a memory record)', () => {
  it('a brand-new learner knows nothing, not even the most frequent word', () => {
    const state = engine.reduce('es', [], [], T0);
    expect(engine.pKnown(state, 'lex:es:de|prep', rankToB(1), T0)).toBeLessThan(0.5);
    expect(engine.isKnown(state, 'lex:es:de|prep', rankToB(1), T0)).toBe(false);
    const { log, now } = placed('new');
    const beginner = engine.reduce('es', log.events, [], now);
    expect(engine.isKnown(beginner, 'lex:es:de|prep', rankToB(1), now)).toBe(false);
  });

  it('a learner placed at B1 is credited with the common words, conservatively', () => {
    const { log, now } = placed('B1');
    const state = engine.reduce('es', log.events, [], now);
    const known = (rank: number) =>
      engine.isKnown(state, `lex:es:r${rank}|noun`, rankToB(rank), now);
    // Certainly the A1 core …
    expect(known(50)).toBe(true);
    expect(known(300)).toBe(true);
    expect(known(500)).toBe(true);
    // … but not words at their own level or above: only about half of those are known.
    expect(known(1500)).toBe(false);
    expect(known(2500)).toBe(false);
    expect(known(6000)).toBe(false);
    // The frontier sits roughly a level below the (discounted) self-report.
    let frontier = 1;
    for (let rank = 1; rank <= 5000; rank += 10) if (known(rank)) frontier = rank;
    expect(frontier).toBeGreaterThan(400);
    expect(frontier).toBeLessThan(1000);
  });

  it("is monotone in difficulty and about one half at the learner's own level", () => {
    const { log, now } = placed('B2');
    const state = engine.reduce('es', log.events, [], now);
    let previous = 1;
    for (let b = 0; b <= 6; b += 0.25) {
      const p = engine.pKnown(state, 'lex:es:x|noun', b, now);
      expect(p).toBeLessThanOrEqual(previous);
      expect(p).toBeGreaterThanOrEqual(0);
      previous = p;
    }
    const theta = state.abilities.reading.theta;
    expect(engine.pKnown(state, 'lex:es:x|noun', theta, now)).toBeCloseTo(0.5, 1);
  });

  it('the less sure we are of the ability, the less we claim', () => {
    const sure = new Log();
    const unsure = new Log();
    // Same ability estimate (~2.5), reached with very different amounts of evidence.
    for (let i = 0; i < 60; i++)
      sure.append(
        [
          make.evidence('es', 'reading', 2.5, 0.5, 1),
          make.evidence('es', 'listening', 2.5, 0.5, 1),
        ],
        T0 + i,
      );
    for (let i = 0; i < 12; i++)
      unsure.append(
        [
          make.evidence('es', 'reading', 2.5, 0.5, 1),
          make.evidence('es', 'listening', 2.5, 0.5, 1),
        ],
        T0 + i,
      );
    const a = engine.reduce('es', sure.events, [], T0 + 100);
    const b = engine.reduce('es', unsure.events, [], T0 + 100);
    expect(a.abilities.reading.sigma).toBeLessThan(b.abilities.reading.sigma * 0.6);
    expect(Math.abs(a.abilities.reading.theta - b.abilities.reading.theta)).toBeLessThan(0.15);
    // An item comfortably below both estimates: the surer learner gets more credit.
    expect(engine.pKnown(a, 'lex:es:x|noun', 1.0, T0 + 100)).toBeGreaterThan(
      engine.pKnown(b, 'lex:es:x|noun', 1.0, T0 + 100),
    );
  });

  it('an item introduced as new is not counted as known before it has been reviewed, whatever the ability', () => {
    const { log, now } = placed('C1');
    log.append([make.intro('es', ITEM, 'story')], now);
    const state = engine.reduce('es', log.events, [], now + 1);
    expect(engine.pKnown(state, 'lex:es:other|noun', 0.5, now + 1)).toBeGreaterThan(0.95);
    expect(engine.pKnown(state, ITEM, 0.5, now + 1)).toBeCloseTo(P_CAP_UNVERIFIED, 6);
    expect(engine.isKnown(state, ITEM, 0.5, now + 1)).toBe(false);
  });

  it('a lookup or a capture says "I did not know this"', () => {
    const { log, now } = placed('C1');
    log.append(
      [
        make.intro('es', ITEM, 'lookup'),
        make.intro('es', 'lex:es:farola|noun', 'lens-object'),
        make.intro('es', 'lex:es:fui|verb', 'error'),
      ],
      now,
    );
    const state = engine.reduce('es', log.events, [], now + 1);
    for (const id of [ITEM, 'lex:es:farola|noun', 'lex:es:fui|verb']) {
      expect(engine.pKnown(state, id, 0.5, now + 1)).toBeLessThanOrEqual(P_CAP_LOOKED_UP);
    }
  });

  it('returns 0 for an untracked item with no usable difficulty', () => {
    const state = engine.reduce('es', [], [], T0);
    expect(engine.pKnown(state, 'lex:es:x|noun', Number.NaN, T0)).toBe(0);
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
