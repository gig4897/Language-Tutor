import { describe, expect, it } from 'vitest';
import type { ActivityKind, ActivityPlan, Sentence, TextToken } from '@/contracts/activity';
import { KIND_STRAND } from '@/contracts/activity';
import { cefrToB, rankToB } from '@/contracts/difficulty';
import { DEFAULT_A11Y, type LearnerError, type NewEvent } from '@/contracts/learner';
import { createEngine } from './engine';
import { errorItemId, isErrorItemId } from './ids';
import {
  DAY_MS,
  HOUR_MS,
  MINUTE_MS,
  W_COMPREHENSION,
  W_TASK_GOAL,
  W_TASK_GOAL_RECEPTIVE,
} from './params';
import * as record from './record';
import type { EngineState } from './state';
import { Log, T0, make } from './testkit';

const engine = createEngine({ timeZone: 'UTC' });
const WORD = 'lex:es:gato|noun';

function plan(kind: ActivityKind, parts: Partial<ActivityPlan> = {}): ActivityPlan {
  return {
    id: `${kind}-1`,
    kind,
    strand: KIND_STRAND[kind],
    lang: 'es',
    reason: '',
    estMinutes: 3,
    level: 1,
    reviewItemIds: [],
    newItemIds: [],
    constraints: {
      coverage: [0.95, 0.98],
      maxNewItems: 0,
      lengthTokens: 40,
      romanization: 'off',
      metaLanguage: 'en',
    },
    seed: {},
    needsModel: false,
    skills: ['reading'],
    ...parts,
  };
}

const token = (itemId: string, extra: Partial<TextToken> = {}): TextToken => ({
  surface: itemId.split(':')[2]!.split('|')[0]!,
  isWord: true,
  itemIds: [itemId],
  known: true,
  isNew: false,
  ...extra,
});
const sentence = (...tokens: TextToken[]): Sentence => ({
  text: tokens.map((t) => t.surface).join(' '),
  en: '…',
  tokens,
});
const types = (events: NewEvent[]): string[] => events.map((e) => e.type);
const empty = (): EngineState => engine.reduce('es', [], [], T0);

/** A state in which WORD was introduced and successfully reviewed `daysAgo` days before `now`. */
function withReviewedWord(daysAgo: number, now: number): EngineState {
  const log = new Log();
  log.append([make.intro('es', WORD)], now - daysAgo * DAY_MS - HOUR_MS);
  log.append([make.review('es', WORD, 3)], now - daysAgo * DAY_MS);
  return engine.reduce(
    'es',
    log.events,
    [{ id: WORD, lemma: 'gato', pos: 'noun', rank: 400, b: rankToB(400), glosses: ['cat'] }],
    now,
  );
}

describe('record.grade', () => {
  it('maps answers to FSRS grades in one place', () => {
    expect(record.grade({ correct: false })).toBe(1);
    expect(record.grade({ correct: false, close: true })).toBe(2);
    expect(record.grade({ correct: true, assisted: true })).toBe(2);
    expect(record.grade({ correct: true })).toBe(3);
    expect(record.grade({ correct: true, effortless: true })).toBe(4);
  });
});

describe('record.review', () => {
  const base = {
    itemId: WORD,
    prompt: 'cloze' as const,
    skill: 'writing' as const,
    rating: 3 as const,
    ms: 4200,
    assisted: false,
  };

  it('records the graded attempt', () => {
    const now = T0 + 30 * DAY_MS;
    const events = record.review({
      ...base,
      state: withReviewedWord(8, now),
      activityId: 'review-1',
      now,
    });
    expect(events).toEqual([
      {
        type: 'item.review',
        lang: 'es',
        itemId: WORD,
        prompt: 'cloze',
        skill: 'writing',
        rating: 3,
        ms: 4200,
        assisted: false,
        activityId: 'review-1',
        ts: now,
      },
    ]);
    expect(
      record.review({ ...base, assisted: true, rating: 2, state: withReviewedWord(8, now) }),
    ).toEqual([
      {
        type: 'item.review',
        lang: 'es',
        itemId: WORD,
        prompt: 'cloze',
        skill: 'writing',
        rating: 2,
        ms: 4200,
        assisted: true,
      },
    ]);
  });

  it('says when the learner judged the answer themself, and only then', () => {
    const now = T0 + 30 * DAY_MS;
    const state = withReviewedWord(8, now);
    const self = record.review({ ...base, state, selfChecked: true, now });
    expect(self).toHaveLength(1);
    expect(self[0]).toMatchObject({ type: 'item.review', selfChecked: true });
    // A checked answer is written exactly as before: no field at all.
    for (const selfChecked of [false, undefined])
      expect('selfChecked' in record.review({ ...base, state, selfChecked, now })[0]!).toBe(false);
    // Script trials carry it through.
    const trial = record.scriptTrial({ state: empty(), unitId: 'script:ar:ba', prompt: 'trace', correct: true, ms: 900, selfChecked: true });
    expect(trial.find((event) => event.type === 'item.review')).toMatchObject({ selfChecked: true, prompt: 'trace' });
    const chosen = record.scriptTrial({ state: empty(), unitId: 'script:ar:ba', prompt: 'recognize', correct: true, ms: 900 });
    expect('selfChecked' in chosen.find((event) => event.type === 'item.review')!).toBe(false);
  });

  it('is one review event — spaced or not, right or wrong, assisted or not: what it says about the score is decided when the log is folded', () => {
    const now = T0 + 30 * DAY_MS;
    for (const days of [0.01, 1, 8, 90]) {
      for (const rating of [1, 3, 4] as const) {
        for (const assisted of [false, true]) {
          const events = record.review({
            ...base,
            rating,
            assisted,
            state: withReviewedWord(days, now),
            now,
          });
          expect(types(events)).toEqual(['item.review']);
        }
      }
    }
  });

  it('is scored as a retention test: a word passed a day later is held and counts once; practice the same hour is not a test', () => {
    const log = new Log();
    log.append(engine.placementEvents({ lang: 'es', selfReport: 'A2' }), T0);
    const placed = engine.reduce('es', log.events, [], T0 + 1);
    for (let rank = 1; rank <= 40; rank++) {
      log.append([make.intro('es', `lex:es:w${rank}|noun`)], T0 + rank);
      log.append([make.review('es', `lex:es:w${rank}|noun`, 3)], T0 + HOUR_MS + rank);
    }
    // Recalled an hour after being met: practice. Nothing is held yet, and the score has not moved.
    const practised = engine.reduce('es', log.events, [], T0 + 2 * HOUR_MS);
    expect(practised.engine.lexical.words).toBe(0);
    expect(practised.fluency.score).toBe(placed.fluency.score);
    expect(practised.fluency.history.at(-1)!.measured).toBe(false);

    // The next day: half the reviews fail, half pass. The twenty that passed are held.
    const now = T0 + DAY_MS;
    for (let rank = 1; rank <= 40; rank++) {
      log.append(
        record.review({
          ...base,
          itemId: `lex:es:w${rank}|noun`,
          rating: rank % 2 ? 1 : 3,
          state: practised,
          now: now + rank * 1000,
        }),
        now,
      );
    }
    const tested = engine.reduce('es', log.events, [], now + HOUR_MS);
    expect(tested.engine.lexical).toMatchObject({ words: 20, held: 20, lapsed: 0, tracked: 20 });
    expect(tested.fluency.score).toBeGreaterThan(placed.fluency.score);
    expect(tested.fluency.history.at(-1)!.measured).toBe(true);
    expect([...tested.items.values()].filter((i) => i.lapses > 0)).toHaveLength(20); // memory registered the others
    // What the answers say (n: evidence about connected language) has not been touched.
    for (const skill of ['listening', 'speaking', 'reading', 'writing'] as const)
      expect(tested.abilities[skill].n).toBe(placed.abilities[skill].n);

    // Passing the same twenty again and again — the same hour, or on later days — adds nothing.
    for (const offset of [2 * HOUR_MS, 2 * DAY_MS, 9 * DAY_MS]) {
      for (let rank = 2; rank <= 40; rank += 2)
        log.append([make.review('es', `lex:es:w${rank}|noun`, 4)], now + offset + rank);
    }
    const farmed = engine.reduce('es', log.events, [], now + 10 * DAY_MS);
    expect(farmed.engine.lexical).toEqual(tested.engine.lexical);
    expect(farmed.fluency.score).toBe(tested.fluency.score);
  });

  it('after time away the score is what it was; failing a held word lowers it until the word is passed again, and then it is exactly back', () => {
    const log = new Log();
    log.append(engine.placementEvents({ lang: 'es', selfReport: 'A2' }), T0);
    for (let rank = 1; rank <= 40; rank++) {
      log.append([make.intro('es', `lex:es:w${rank}|noun`)], T0 + rank);
      log.append([make.review('es', `lex:es:w${rank}|noun`, 3)], T0 + DAY_MS + rank);
    }
    const fresh = engine.reduce('es', log.events, [], T0 + DAY_MS + HOUR_MS);
    expect(fresh.engine.lexical.words).toBe(40);
    const now = T0 + 40 * DAY_MS;
    const away = engine.reduce('es', log.events, [], now);
    expect(away.fluency.score).toBe(fresh.fluency.score); // nothing is assumed lost

    // Back, and every word is still there: scored as well as before, the score does not move.
    const all = new Log('all-right');
    all.events.push(...log.events);
    for (let rank = 1; rank <= 40; rank++)
      all.append([make.review('es', `lex:es:w${rank}|noun`, 3)], now + rank * 1000);
    expect(engine.reduce('es', all.events, [], now + HOUR_MS).fluency.score).toBe(
      fresh.fluency.score,
    );

    // Back, and half of them are gone: a measured dip, that day.
    for (let rank = 1; rank <= 40; rank++) {
      log.append(
        record.review({
          ...base,
          itemId: `lex:es:w${rank}|noun`,
          rating: rank <= 20 ? 1 : 3,
          state: away,
          now: now + rank * 1000,
        }),
        now,
      );
    }
    const back = engine.reduce('es', log.events, [], now + HOUR_MS);
    expect(back.engine.lexical).toMatchObject({ words: 20, lapsed: 20, tracked: 40 });
    expect(back.fluency.score).toBeLessThan(fresh.fluency.score);
    expect(back.fluency.history.at(-1)).toMatchObject({ measured: true, score: back.fluency.score });

    // Relearned ten minutes later: that is practice. Still lapsed.
    for (let rank = 1; rank <= 20; rank++)
      log.append([make.review('es', `lex:es:w${rank}|noun`, 3)], now + 10 * MINUTE_MS + rank);
    expect(engine.reduce('es', log.events, [], now + HOUR_MS).fluency.score).toBe(
      back.fluency.score,
    );

    // Passed again the next day: all of it comes back, and not a point more.
    for (let rank = 1; rank <= 20; rank++)
      log.append([make.review('es', `lex:es:w${rank}|noun`, 3)], now + DAY_MS + rank);
    const recovered = engine.reduce('es', log.events, [], now + DAY_MS + HOUR_MS);
    expect(recovered.engine.lexical).toMatchObject({ words: 40, lapsed: 0, tracked: 40 });
    expect(recovered.fluency.score).toBe(fresh.fluency.score);
  });

  it('even explicit evidence events with origin "review" are ignored by the reducer', () => {
    const log = new Log();
    log.append(
      [
        make.evidence('es', 'writing', 2, 1, 1, 'review'),
        make.evidence('es', 'reading', 2, 0, 1, 'review'),
      ],
      T0,
    );
    const state = engine.reduce('es', log.events, [], T0 + 1000);
    expect(state.abilities.writing).toMatchObject({ theta: 0, n: 0 });
    expect(state.fluency.history.every((p) => p.score === 0)).toBe(true);
  });

  it('introduces an item that is not yet tracked (reviews without a model)', () => {
    const events = record.review({ ...base, state: empty(), now: T0 });
    expect(types(events)).toEqual(['item.introduced', 'item.review']);
    expect(events[0]).toEqual({
      type: 'item.introduced',
      lang: 'es',
      itemId: WORD,
      source: 'frequency',
      ts: T0,
    });
    const state = engine.reduce('es', new Log().append(events, T0), [], T0 + 10);
    expect(state.items.get(WORD)).toMatchObject({
      source: 'frequency',
      reviews: 1,
      recalls: 1,
      stage: 'learning',
    });
  });
});

describe('record.scriptTrial', () => {
  it('records a graded review of the symbol, with the skill of the prompt', () => {
    const unit = 'script:hi:ka';
    const state = engine.reduce('hi', [], [], T0);
    const events = record.scriptTrial({
      state,
      unitId: unit,
      prompt: 'listen',
      correct: true,
      ms: 1800,
      activityId: 'script-1',
      now: T0,
    });
    expect(events).toEqual([
      { type: 'item.introduced', lang: 'hi', itemId: unit, source: 'script', ts: T0 },
      {
        type: 'item.review',
        lang: 'hi',
        itemId: unit,
        prompt: 'listen',
        skill: 'listening',
        rating: 3,
        ms: 1800,
        assisted: false,
        activityId: 'script-1',
        ts: T0 + 1,
      },
    ]);
    const wrong = record.scriptTrial({
      state,
      unitId: unit,
      prompt: 'trace',
      correct: false,
      ms: 900,
      now: T0,
    });
    expect(wrong[1]).toMatchObject({ prompt: 'trace', skill: 'writing', rating: 1 });
    const helped = record.scriptTrial({
      state,
      unitId: unit,
      prompt: 'recognize',
      correct: true,
      ms: 900,
      assisted: true,
      now: T0,
    });
    expect(helped[1]).toMatchObject({ skill: 'reading', rating: 2, assisted: true });
  });
});

describe('record.perceptionFinished', () => {
  const soundId = 'sound:es:r-vs-rr';
  const trials = (correct: number, total: number) =>
    Array.from({ length: total }, (_, i) => ({ correct: i < correct, ms: 1000 + i }));

  it('folds the whole block into one observation of the contrast', () => {
    const p = plan('perception', { seed: { soundId } });
    const events = record.perceptionFinished({
      plan: p,
      state: empty(),
      trials: trials(18, 20),
      ms: 180_000,
      completed: true,
      now: T0,
    });
    expect(types(events)).toEqual(['item.introduced', 'item.review', 'activity.completed']);
    expect(events[1]).toMatchObject({
      itemId: soundId,
      prompt: 'listen',
      skill: 'listening',
      rating: 3,
      assisted: false,
      activityId: p.id,
    });
    expect(events[2]).toMatchObject({
      kind: 'perception',
      strand: 'language',
      ms: 180_000,
      completed: true,
      activityId: p.id,
    });
    const grade = (correct: number) =>
      (
        record.perceptionFinished({
          plan: p,
          state: empty(),
          trials: trials(correct, 20),
          ms: 1,
          completed: true,
        })[1] as { rating: number }
      ).rating;
    expect([grade(20), grade(17), grade(15), grade(13), grade(10)]).toEqual([3, 3, 2, 1, 1]);
  });

  it('with too few trials it only records the time', () => {
    const events = record.perceptionFinished({
      plan: plan('perception', { seed: { soundId } }),
      state: empty(),
      trials: trials(2, 3),
      ms: 20_000,
      completed: false,
    });
    expect(types(events)).toEqual(['activity.completed']);
    expect(events[0]).toMatchObject({ completed: false });
    expect('ts' in events[0]!).toBe(false); // no `now` given: the store stamps it
  });
});

describe('record.storyFinished', () => {
  const NEW = 'lex:es:mercado|noun';
  const TRACKED = 'lex:es:gato|noun';
  const UNTRACKED = 'lex:es:pero|conj';
  const TAPPED = 'lex:es:puesto|noun';

  function scene(now: number) {
    const state = withReviewedWord(3, now); // tracks TRACKED (= WORD), stage learning
    const p = plan('story', {
      newItemIds: [NEW],
      reviewItemIds: [TRACKED],
      seed: { grammarIds: ['gram:es:gustar'] },
    });
    const sentences = [
      sentence(
        token(NEW, { isNew: true, known: false, gloss: 'market' }),
        token(TRACKED),
        token(UNTRACKED),
        token(TAPPED, { known: false, gloss: 'stall', rom: undefined }),
      ),
      sentence(token(TRACKED), {
        surface: '.',
        isWord: false,
        itemIds: [],
        known: false,
        isNew: false,
      }),
    ];
    return { state, p, sentences };
  }

  it('introduces the new items, records encounters and lookups, comprehension evidence and the activity', () => {
    const now = T0 + 20 * DAY_MS;
    const { state, p, sentences } = scene(now);
    const events = record.storyFinished({
      plan: p,
      state,
      sentences,
      lookedUp: [TAPPED],
      answers: [
        { skill: 'reading', b: 1.2, correct: true },
        { skill: 'listening', b: 0.8, correct: false },
      ],
      mode: 'read',
      ms: 240_000,
      completed: true,
      coverage: 0.96,
      now,
    });
    expect(events.map((e) => ({ ...e, ts: undefined }))).toEqual(
      [
        { type: 'item.introduced', lang: 'es', itemId: NEW, source: 'story' },
        { type: 'item.introduced', lang: 'es', itemId: 'gram:es:gustar', source: 'story' },
        {
          type: 'item.encounter',
          lang: 'es',
          itemId: TRACKED,
          mode: 'read',
          lookedUp: false,
          activityId: p.id,
        },
        {
          type: 'item.introduced',
          lang: 'es',
          itemId: TAPPED,
          source: 'lookup',
          snapshot: { text: 'puesto', en: 'stall' },
        },
        {
          type: 'ability.evidence',
          lang: 'es',
          skill: 'reading',
          b: 1.2,
          score: 1,
          weight: W_COMPREHENSION,
          origin: 'comprehension',
          activityId: p.id,
        },
        {
          type: 'ability.evidence',
          lang: 'es',
          skill: 'listening',
          b: 0.8,
          score: 0,
          weight: W_COMPREHENSION,
          origin: 'comprehension',
          activityId: p.id,
        },
        {
          type: 'activity.completed',
          lang: 'es',
          activityId: p.id,
          kind: 'story',
          strand: 'input',
          ms: 240_000,
          completed: true,
          coverage: 0.96,
        },
      ].map((e) => ({ ...e, ts: undefined })),
    );
    expect(events.map((e) => e.ts)).toEqual([0, 1, 2, 3, 4, 5, 6].map((i) => now + i));
  });

  it('one encounter per item per text, even if the word appears several times', () => {
    const now = T0 + 20 * DAY_MS;
    const { state, p, sentences } = scene(now);
    const events = record.storyFinished({
      plan: p,
      state,
      sentences,
      mode: 'listen',
      ms: 1000,
      completed: true,
    });
    const encounters = events.filter((e) => e.type === 'item.encounter');
    expect(encounters).toHaveLength(1);
    expect(encounters[0]).toMatchObject({ itemId: TRACKED, mode: 'listen', lookedUp: false });
  });

  it('a lookup of a tracked word is recorded on its encounter (implicit testing)', () => {
    const now = T0 + 20 * DAY_MS;
    const { state, p, sentences } = scene(now);
    const events = record.storyFinished({
      plan: p,
      state,
      sentences,
      lookedUp: [TRACKED],
      mode: 'read',
      ms: 1000,
      completed: true,
    });
    expect(events.find((e) => e.type === 'item.encounter')).toMatchObject({
      itemId: TRACKED,
      lookedUp: true,
    });
  });

  it('tapping a pre-glossed NEW word is not held against the learner', () => {
    const now = T0 + 20 * DAY_MS;
    const { state, p, sentences } = scene(now);
    const events = record.storyFinished({
      plan: p,
      state,
      sentences,
      lookedUp: [NEW],
      mode: 'read',
      ms: 1000,
      completed: true,
    });
    expect(events.filter((e) => 'itemId' in e && e.itemId === NEW)).toEqual([
      { type: 'item.introduced', lang: 'es', itemId: NEW, source: 'story' },
    ]);
  });

  it('known words read without a lookup produce no events', async () => {
    const now = T0 + 20 * DAY_MS;
    const { state, p, sentences } = scene(now);
    state.items.get(TRACKED)!.stage = 'known';
    const quiet = record.storyFinished({
      plan: { ...p, reviewItemIds: [] },
      state,
      sentences,
      mode: 'read',
      ms: 1000,
      completed: true,
    });
    expect(quiet.filter((e) => e.type === 'item.encounter')).toHaveLength(0);
    // …unless the engine asked for the word to be recycled in this text.
    const recycled = record.storyFinished({
      plan: p,
      state,
      sentences,
      mode: 'read',
      ms: 1000,
      completed: true,
    });
    expect(recycled.filter((e) => e.type === 'item.encounter')).toHaveLength(1);
  });

  it('if the learner leaves early, only what they actually met is introduced', () => {
    const now = T0 + 20 * DAY_MS;
    const { state, p } = scene(now);
    const partial = record.storyFinished({
      plan: { ...p, newItemIds: [NEW, 'lex:es:fruta|noun'] },
      state,
      sentences: [sentence(token(NEW, { isNew: true }))],
      mode: 'read',
      ms: 20_000,
      completed: false,
    });
    expect(
      partial
        .filter((e) => e.type === 'item.introduced')
        .map((e) => (e as { itemId: string }).itemId),
    ).toEqual([NEW]);
    expect(partial[partial.length - 1]).toMatchObject({
      type: 'activity.completed',
      completed: false,
    });
  });

  it('culture notes carry their id, mark new items as "culture", and introduce the slang they teach', () => {
    const p = plan('culture', {
      newItemIds: [NEW, 'slang:es:que-padre'],
      seed: { cultureId: 'cult:es:sobremesa', slangId: 'slang:es:que-padre' },
    });
    const events = record.storyFinished({
      plan: p,
      state: empty(),
      sentences: [sentence(token(NEW, { isNew: true }))],
      mode: 'read',
      ms: 1000,
      completed: true,
    });
    expect(events.slice(0, 2)).toEqual([
      { type: 'item.introduced', lang: 'es', itemId: NEW, source: 'culture' },
      { type: 'item.introduced', lang: 'es', itemId: 'slang:es:que-padre', source: 'slang' },
    ]);
    expect(events[events.length - 1]).toMatchObject({
      type: 'activity.completed',
      kind: 'culture',
      cultureId: 'cult:es:sobremesa',
    });
  });

  it('speed-reads (fluency strand) introduce nothing; the quick check is scored like any answer', () => {
    const now = T0 + 20 * DAY_MS;
    const { state, sentences } = scene(now);
    const p = plan('speedread', { newItemIds: [NEW], reviewItemIds: [TRACKED] });
    const events = record.storyFinished({
      plan: p,
      state,
      sentences,
      answers: [{ skill: 'reading', b: 1, correct: true }],
      mode: 'read',
      ms: 60_000,
      completed: true,
      coverage: 1,
    });
    expect(types(events)).toEqual(['item.encounter', 'ability.evidence', 'activity.completed']);
    expect(events[1]).toMatchObject({ skill: 'reading', b: 1, score: 1, origin: 'comprehension' });
    expect(events[2]).toMatchObject({ kind: 'speedread', strand: 'fluency', coverage: 1 });
  });
});

describe('record.fluencyFinished', () => {
  const measures = { tokens: 46, lexicalDiversity: 0.6, lexicalSophistication: 1.5, errorsPer100: 8 };

  it('a graded retelling is evidence of the skill it was given in; shadowing is never graded', () => {
    const now = T0 + 20 * DAY_MS;
    const state = withReviewedWord(3, now);
    const retell = plan('retell', { seed: { previousActivityId: 'story-9' } });
    const spoken = record.fluencyFinished({
      plan: retell,
      state,
      sentences: [sentence(token(WORD))],
      production: { skill: 'speaking', level: 1.6, confidence: 0.7, measures },
      ms: 150_000,
      completed: true,
      now,
    });
    expect(types(spoken)).toEqual(['item.encounter', 'production.scored', 'activity.completed']);
    expect(spoken[1]).toMatchObject({
      skill: 'speaking',
      level: 1.6,
      confidence: 0.7,
      measures,
      activityId: retell.id,
    });
    // It moves speaking, and the day counts as measured.
    const before = engine.reduce('es', [], [], now);
    const after = engine.reduce('es', new Log().append(spoken, now), [], now + MINUTE_MS);
    expect(after.abilities.speaking.theta).toBeGreaterThan(before.abilities.speaking.theta);
    expect(after.abilities.speaking.n).toBeGreaterThan(0);
    expect(after.fluency.history.at(-1)!.measured).toBe(true);

    // Typed: writing. Too short to grade, or not graded at all: no evidence.
    const typed = record.fluencyFinished({
      plan: retell,
      state,
      sentences: [],
      production: { skill: 'writing', level: 1.2, confidence: 0.5, measures },
      ms: 1000,
      completed: true,
    });
    expect(typed.find((e) => e.type === 'production.scored')).toMatchObject({ skill: 'writing' });
    const short = { ...measures, tokens: 2 };
    for (const production of [undefined, { skill: 'speaking' as const, level: 2, confidence: 1, measures: short }])
      expect(
        types(record.fluencyFinished({ plan: retell, state, sentences: [], production, ms: 1000, completed: true })),
      ).toEqual(['activity.completed']);
    const shadow = plan('shadow');
    expect(
      types(
        record.fluencyFinished({
          plan: shadow,
          state,
          sentences: [],
          production: { skill: 'speaking', level: 2, confidence: 1, measures },
          ms: 1000,
          completed: true,
        }),
      ),
    ).toEqual(['activity.completed']);
  });

  it('counts meetings and time; shadowing is listening', () => {
    const now = T0 + 20 * DAY_MS;
    const state = withReviewedWord(3, now);
    const p = plan('shadow', { reviewItemIds: [WORD], seed: { previousActivityId: 'story-9' } });
    const events = record.fluencyFinished({
      plan: p,
      state,
      sentences: [sentence(token(WORD))],
      ms: 150_000,
      completed: true,
      now,
    });
    expect(events.map((e) => ({ ...e, ts: undefined }))).toEqual([
      {
        type: 'item.encounter',
        lang: 'es',
        itemId: WORD,
        mode: 'listen',
        lookedUp: false,
        activityId: p.id,
        ts: undefined,
      },
      {
        type: 'activity.completed',
        lang: 'es',
        activityId: p.id,
        kind: 'shadow',
        strand: 'fluency',
        ms: 150_000,
        completed: true,
        ts: undefined,
      },
    ]);
    const retell = record.fluencyFinished({
      plan: plan('retell', { seed: { taskId: 'task:es:order-coffee' } }),
      state,
      sentences: [],
      ms: 1000,
      completed: true,
    });
    expect(retell).toEqual([
      {
        type: 'activity.completed',
        lang: 'es',
        activityId: 'retell-1',
        kind: 'retell',
        strand: 'fluency',
        ms: 1000,
        completed: true,
        taskId: 'task:es:order-coffee',
      },
    ]);
  });
});

describe('record.taskFinished', () => {
  const task = { id: 'task:es:order-coffee', cefr: 'A2' };
  const measures = {
    tokens: 52,
    lexicalDiversity: 0.61,
    lexicalSophistication: 1.8,
    errorsPer100: 7.5,
    wordsPerMinute: 84,
    pauseRatio: 0.22,
  };
  const debrief = {
    goalMet: true,
    errors: [
      {
        said: 'soy cansado',
        corrected: 'estoy cansado',
        note: 'Use estar for how you feel.',
        category: 'grammar' as const,
        itemId: 'gram:es:ser-vs-estar',
      },
      {
        said: 'un café grande por favor',
        corrected: 'un café grande, por favor',
        note: 'Fine in speech.',
        category: 'other' as const,
      },
      {
        said: 'la problema',
        corrected: 'el problema',
        note: 'Problema is masculine.',
        category: 'agreement' as const,
      },
      {
        said: 'fourth',
        corrected: 'is dropped',
        note: 'Only three are kept.',
        category: 'other' as const,
      },
    ],
    level: 1.8,
    confidence: 0.75,
    wentWell: 'You asked for the price clearly.',
  };

  it('says which variation of the task was played, so that the next one is another', () => {
    const outcome = {
      state: empty(),
      task,
      skill: 'speaking' as const,
      tutorTokens: 96,
      learnerTokens: 52,
      ms: 330_000,
      completed: true,
      now: T0,
    };
    const completed = (events: NewEvent[]) => events.find((e) => e.type === 'activity.completed')!;
    // By default the variation the plan asked for.
    const asked = plan('task', { seed: { taskId: task.id, variationId: 'rainy-day' } });
    const first = record.taskFinished({ ...outcome, plan: asked });
    expect(completed(first)).toMatchObject({ taskId: task.id, variationId: 'rainy-day' });
    // The base scenario carries none …
    const base = record.taskFinished({
      ...outcome,
      plan: plan('task', { seed: { taskId: task.id } }),
      now: T0 + 1000,
    });
    expect('variationId' in completed(base)).toBe(false);
    // … also when the tutor fell back to it although a variation was planned.
    const fellBack = record.taskFinished({ ...outcome, plan: asked, variationId: null });
    expect('variationId' in completed(fellBack)).toBe(false);

    const log = new Log();
    log.append(first, T0);
    log.append(base, T0 + 1000);
    const state = engine.reduce('es', log.events, [], T0 + 2000);
    expect(state.seenVariations).toEqual({
      [`${task.id}#rainy-day`]: T0,
      [`${task.id}#`]: T0 + 1000,
    });
    expect(state.seenTasks).toEqual({ [task.id]: T0 + 1000 });
    // One can-do for the task, however many ways it has been played.
    const met = { goalMet: true, errors: [], level: 1, confidence: 0.5 };
    log.append(record.taskFinished({ ...outcome, plan: asked, debrief: met, now: T0 + 3000 }), T0 + 3000);
    log.append(
      record.taskFinished({
        ...outcome,
        plan: plan('task', { seed: { taskId: task.id, variationId: 'late-evening' } }),
        debrief: met,
        now: T0 + 4000,
      }),
      T0 + 4000,
    );
    const later = engine.reduce('es', log.events, [], T0 + 5000);
    expect(later.canDo ?? []).toHaveLength(1);
    expect(later.canDo?.[0]).toMatchObject({ taskId: task.id });
    expect(Object.keys(later.seenVariations ?? {})).toHaveLength(3);
  });

  it('a retold conversation is recorded as the same variation again', () => {
    const retell = plan('retell', {
      seed: { taskId: task.id, variationId: 'rainy-day', previousActivityId: 'earlier' },
    });
    const events = record.fluencyFinished({
      plan: retell,
      state: empty(),
      sentences: [],
      ms: 120_000,
      completed: true,
      now: T0,
    });
    expect(events.at(-1)).toMatchObject({
      type: 'activity.completed',
      taskId: task.id,
      variationId: 'rainy-day',
    });
    // A retold text has neither.
    const text = record.fluencyFinished({
      plan: plan('retell', { seed: { previousActivityId: 'earlier' } }),
      state: empty(),
      sentences: [],
      ms: 120_000,
      completed: true,
      now: T0,
    });
    expect('variationId' in text.at(-1)!).toBe(false);
  });

  it('logs up to three errors as schedulable items, the rubric grade, goal evidence and the activity', () => {
    const p = plan('task', { seed: { taskId: task.id } });
    const events = record.taskFinished({
      plan: p,
      state: empty(),
      task,
      debrief,
      skill: 'speaking',
      measures,
      tutorTokens: 96,
      learnerTokens: 52,
      ms: 330_000,
      completed: true,
      now: T0,
    });
    expect(types(events)).toEqual([
      'item.introduced',
      'error.logged',
      'item.introduced',
      'error.logged',
      'item.introduced',
      'error.logged',
      'production.scored',
      'ability.evidence',
      'ability.evidence',
      'activity.completed',
    ]);
    const synthetic = errorItemId('es', 'un café grande, por favor');
    expect(isErrorItemId(synthetic)).toBe(true);
    expect(events[0]).toMatchObject({ itemId: 'gram:es:ser-vs-estar', source: 'error' });
    expect('snapshot' in events[0]!).toBe(false);
    expect(events[1]).toMatchObject({
      type: 'error.logged',
      said: 'soy cansado',
      corrected: 'estoy cansado',
      category: 'grammar',
      itemId: 'gram:es:ser-vs-estar',
      skill: 'speaking',
      activityId: p.id,
    });
    // An error with no pack item becomes its own item, carrying the corrected form.
    expect(events[2]).toMatchObject({
      itemId: synthetic,
      source: 'error',
      snapshot: { text: 'un café grande, por favor', en: 'Fine in speech.' },
    });
    expect(events[3]).toMatchObject({ type: 'error.logged', itemId: synthetic });
    expect(events[6]).toMatchObject({
      type: 'production.scored',
      skill: 'speaking',
      level: 1.8,
      confidence: 0.75,
      measures,
      taskId: task.id,
      activityId: p.id,
    });
    expect(events[7]).toMatchObject({
      type: 'ability.evidence',
      skill: 'speaking',
      b: cefrToB('A2'),
      score: 1,
      weight: W_TASK_GOAL,
      origin: 'task',
    });
    expect(events[8]).toMatchObject({
      type: 'ability.evidence',
      skill: 'listening',
      b: cefrToB('A2'),
      score: 1,
      weight: W_TASK_GOAL_RECEPTIVE,
      origin: 'task',
    });
    expect(events[9]).toMatchObject({
      type: 'activity.completed',
      kind: 'task',
      strand: 'output',
      ms: 330_000,
      completed: true,
      tutorTokens: 96,
      learnerTokens: 52,
      taskId: task.id,
      goalMet: true,
    });

    // Replayed: three errors, three scheduled items, due at once.
    const state = engine.reduce('es', new Log().append(events, T0), [], T0 + MINUTE_MS);
    expect(state.errors).toHaveLength(3);
    expect(
      state.errors.every((e) => e.itemId && state.items.get(e.itemId)!.dueAt <= T0 + MINUTE_MS),
    ).toBe(true);
    expect(state.seenTasks[task.id]).toBeGreaterThan(0);
  });

  it('typed tasks give writing and reading evidence; a missed goal is evidence too', () => {
    const p = plan('task', { seed: { taskId: task.id } });
    const events = record.taskFinished({
      plan: p,
      state: empty(),
      task,
      debrief: { ...debrief, goalMet: false, errors: [] },
      skill: 'writing',
      measures,
      tutorTokens: 1,
      learnerTokens: 1,
      ms: 1,
      completed: true,
    });
    const evidence = events.filter((e) => e.type === 'ability.evidence');
    expect(
      evidence.map((e) => [(e as { skill: string }).skill, (e as { score: number }).score]),
    ).toEqual([
      ['writing', 0],
      ['reading', 0],
    ]);
    expect(events.find((e) => e.type === 'production.scored')).toMatchObject({ skill: 'writing' });
  });

  it('a task that was left is not goal evidence; with no debrief only the time is recorded', () => {
    const p = plan('task', { seed: { taskId: task.id } });
    const left = record.taskFinished({
      plan: p,
      state: empty(),
      task,
      debrief: { ...debrief, errors: [] },
      skill: 'speaking',
      measures,
      tutorTokens: 30,
      learnerTokens: 12,
      ms: 60_000,
      completed: false,
    });
    expect(types(left)).toEqual(['production.scored', 'activity.completed']);
    const bare = record.taskFinished({
      plan: p,
      state: empty(),
      task,
      skill: 'speaking',
      tutorTokens: 10,
      learnerTokens: 0,
      ms: 9000,
      completed: false,
    });
    expect(bare).toEqual([
      {
        type: 'activity.completed',
        lang: 'es',
        activityId: p.id,
        kind: 'task',
        strand: 'output',
        ms: 9000,
        completed: false,
        tutorTokens: 10,
        learnerTokens: 0,
        taskId: task.id,
      },
    ]);
  });

  it('too little production is not graded; chunks and grammar the task was built on are introduced', () => {
    const p = plan('task', {
      newItemIds: ['chunk:es:por-favor'],
      seed: { taskId: task.id, grammarIds: ['gram:es:gustar'] },
    });
    const events = record.taskFinished({
      plan: p,
      state: empty(),
      task,
      debrief: { ...debrief, errors: [] },
      skill: 'speaking',
      measures: { ...measures, tokens: 2 },
      tutorTokens: 5,
      learnerTokens: 2,
      ms: 1,
      completed: true,
    });
    expect(types(events)).toEqual([
      'item.introduced',
      'item.introduced',
      'ability.evidence',
      'ability.evidence',
      'activity.completed',
    ]);
    expect(
      events
        .slice(0, 2)
        .map((e) => [(e as { itemId: string }).itemId, (e as { source: string }).source]),
    ).toEqual([
      ['chunk:es:por-favor', 'task'],
      ['gram:es:gustar', 'task'],
    ]);
  });

  it('a goal reached with help is not evidence of ability; everything else is still recorded', () => {
    const p = plan('task', {
      newItemIds: ['chunk:es:por-favor'],
      seed: { taskId: task.id, grammarIds: ['gram:es:gustar'] },
    });
    const outcome = {
      plan: p,
      state: empty(),
      task,
      debrief,
      skill: 'speaking' as const,
      measures,
      tutorTokens: 80,
      learnerTokens: 52,
      ms: 6 * MINUTE_MS,
      completed: true,
      now: T0,
    };
    const alone = record.taskFinished(outcome);
    const helped = record.taskFinished({ ...outcome, assisted: true });

    // Exactly the two goal observations are left out — nothing else changes.
    expect(alone.filter((e) => e.type === 'ability.evidence')).toHaveLength(2);
    expect(helped.some((e) => e.type === 'ability.evidence')).toBe(false);
    const untimed = (events: typeof alone) => events.map(({ ts: _ts, ...event }) => event);
    expect(untimed(helped)).toEqual(untimed(alone.filter((e) => e.type !== 'ability.evidence')));
    expect(types(helped)).toEqual([
      'item.introduced', // the chunk the task was built on
      'item.introduced', // its grammar point
      'item.introduced', // each error becomes a schedulable item …
      'error.logged', // … and is logged for the feedback that follows
      'item.introduced',
      'error.logged',
      'item.introduced',
      'error.logged',
      'production.scored',
      'activity.completed',
    ]);
    expect(helped[helped.length - 1]).toMatchObject({ goalMet: true, taskId: task.id });
    // `assisted: false` is the same as leaving it out.
    expect(record.taskFinished({ ...outcome, assisted: false })).toEqual(alone);

    // In the learner model: the errors are scheduled and the time counts, but the estimate of
    // what the learner can do alone has not moved on the strength of the goal.
    const a = engine.reduce('es', new Log().append(alone, T0), [], T0 + MINUTE_MS);
    const h = engine.reduce('es', new Log().append(helped, T0), [], T0 + MINUTE_MS);
    expect(h.errors).toHaveLength(3);
    expect(h.strands.ms.output).toBe(a.strands.ms.output);
    expect(h.seenTasks[task.id]).toBeGreaterThan(0);
    expect(a.abilities.speaking.n).toBeGreaterThan(h.abilities.speaking.n);
    expect(a.abilities.listening.n).toBe(W_TASK_GOAL_RECEPTIVE); // `n` adds up weights
    expect(h.abilities.listening.n).toBe(0);
    expect(h.abilities.listening.theta).toBe(empty().abilities.listening.theta);
  });

  it('a repeated task (fluency strand) is known material: no goal evidence', () => {
    const p = plan('retell', { seed: { taskId: task.id } });
    const events = record.taskFinished({
      plan: p,
      state: empty(),
      task,
      debrief: { ...debrief, errors: [] },
      skill: 'speaking',
      measures,
      tutorTokens: 5,
      learnerTokens: 50,
      ms: 1,
      completed: true,
    });
    expect(events.some((e) => e.type === 'ability.evidence')).toBe(false);
    expect(events[events.length - 1]).toMatchObject({ kind: 'retell', strand: 'fluency' });
  });
});

describe('record.feedbackRetry', () => {
  function withError(now: number): { log: Log; state: EngineState; error: LearnerError } {
    const log = new Log();
    const events = record.taskFinished({
      plan: plan('task'),
      state: empty(),
      task: { id: 'task:es:x', cefr: 'A1' },
      debrief: {
        goalMet: true,
        errors: [
          {
            said: 'la problema',
            corrected: 'el problema',
            note: 'Problema is masculine.',
            category: 'agreement',
          },
        ],
        level: 1,
        confidence: 0.8,
      },
      skill: 'speaking',
      tutorTokens: 1,
      learnerTokens: 1,
      ms: 1,
      completed: true,
      now: now - MINUTE_MS,
    });
    log.append(events, now - MINUTE_MS);
    const state = engine.reduce('es', log.events, [], now);
    return { log, state, error: state.errors[0]! };
  }

  it('a self-repair after a prompt is an unassisted success and repairs the error', () => {
    const now = T0 + HOUR_MS;
    const { log, state, error } = withError(now);
    expect(error.repaired).toBe(0);
    const events = record.feedbackRetry({
      state,
      error,
      move: 'prompt',
      correct: true,
      ms: 5000,
      activityId: 'feedback-1',
      now,
    });
    expect(events).toEqual([
      {
        type: 'item.review',
        lang: 'es',
        itemId: error.itemId,
        prompt: 'speak',
        skill: 'speaking',
        rating: 3,
        ms: 5000,
        assisted: false,
        activityId: 'feedback-1',
        ts: now,
      },
    ]);
    log.append(events, now);
    const after = engine.reduce('es', log.events, [], now + MINUTE_MS);
    expect(after.errors[0]!.repaired).toBe(1);
    expect(after.items.get(error.itemId!)).toMatchObject({
      source: 'error',
      recalls: 1,
      stage: 'learning',
      snapshot: { text: 'el problema' },
    });
  });

  it('a retry after the form was modelled is assisted: memory only, error not counted as repaired', () => {
    const now = T0 + HOUR_MS;
    const { log, state, error } = withError(now);
    const events = record.feedbackRetry({
      state,
      error,
      move: 'model',
      correct: true,
      ms: 5000,
      now,
    });
    expect(events[0]).toMatchObject({ rating: 2, assisted: true });
    log.append(events, now);
    const after = engine.reduce('es', log.events, [], now + MINUTE_MS);
    expect(after.errors[0]!.repaired).toBe(0);
    expect(after.items.get(error.itemId!)!.stability).toBeGreaterThan(0);
    expect(
      record.feedbackRetry({ state, error, move: 'prompt', correct: false, ms: 1, now })[0],
    ).toMatchObject({ rating: 1, assisted: false });
    expect(
      record.feedbackRetry({
        state,
        error,
        move: 'prompt',
        correct: false,
        close: true,
        ms: 1,
        skill: 'writing',
        now,
      })[0],
    ).toMatchObject({ rating: 2, prompt: 'produce', skill: 'writing' });
  });
});

describe('real-world encounters (rule 13)', () => {
  it('a dictionary lookup introduces a new word, or casts doubt on a tracked one', () => {
    const snapshot = { text: 'farola', en: 'street lamp', pos: 'noun' };
    expect(
      record.dictionaryLookup({ state: empty(), itemId: 'lex:es:farola|noun', snapshot, now: T0 }),
    ).toEqual([
      {
        type: 'item.introduced',
        lang: 'es',
        itemId: 'lex:es:farola|noun',
        source: 'lookup',
        snapshot,
        ts: T0,
      },
    ]);
    const now = T0 + 20 * DAY_MS;
    expect(record.dictionaryLookup({ state: withReviewedWord(2, now), itemId: WORD })).toEqual([
      { type: 'item.encounter', lang: 'es', itemId: WORD, mode: 'read', lookedUp: true },
    ]);
  });

  it('a camera capture introduces each kept word with its snapshot, then records the capture', () => {
    const now = T0 + 20 * DAY_MS;
    const state = withReviewedWord(2, now);
    const events = record.lensCapture({
      state,
      mode: 'object',
      items: [
        {
          itemId: 'lex:es:semáforo|noun',
          snapshot: { text: 'el semáforo', en: 'traffic light', rank: 6200 },
        },
        { itemId: WORD, snapshot: { text: 'el gato', en: 'cat' } },
        { itemId: 'lex:es:semáforo|noun', snapshot: { text: 'dup', en: 'dup' } },
      ],
      now,
    });
    expect(events).toEqual([
      {
        type: 'item.introduced',
        lang: 'es',
        itemId: 'lex:es:semáforo|noun',
        source: 'lens-object',
        snapshot: { text: 'el semáforo', en: 'traffic light', rank: 6200 },
        ts: now,
      },
      {
        type: 'item.encounter',
        lang: 'es',
        itemId: WORD,
        mode: 'read',
        lookedUp: false,
        ts: now + 1,
      },
      {
        type: 'lens.captured',
        lang: 'es',
        mode: 'object',
        itemIds: ['lex:es:semáforo|noun', WORD],
        ts: now + 2,
      },
    ]);
    expect(
      record.lensCapture({
        state,
        mode: 'text',
        items: [{ itemId: 'lex:es:salida|noun', snapshot: { text: 'salida', en: 'exit' } }],
      })[0],
    ).toMatchObject({ source: 'lens-text' });
    expect(record.lensCapture({ state, mode: 'text', items: [] })).toEqual([]);

    const after = engine.reduce('es', new Log().append(events, now), [], now + MINUTE_MS);
    const captured = after.items.get('lex:es:semáforo|noun')!;
    expect(captured).toMatchObject({
      source: 'lens-object',
      stage: 'introduced',
      b: rankToB(6200),
      snapshot: { text: 'el semáforo' },
    });
    expect(captured.dueAt).toBeLessThanOrEqual(now + MINUTE_MS);
  });
});

describe('profile helpers', () => {
  it('write account-level preferences (lang null) and per-language started level', () => {
    expect(record.setActiveLang('pt', T0)).toEqual([
      { type: 'profile.set', lang: null, key: 'activeLang', value: 'pt', ts: T0 },
    ]);
    expect(record.setReason('  To talk to my in-laws ')).toEqual([
      { type: 'profile.set', lang: null, key: 'reason', value: 'To talk to my in-laws' },
    ]);
    expect(record.setInterests(['food', ' football ', 'food', ''])).toEqual([
      { type: 'profile.set', lang: null, key: 'interests', value: ['food', 'football'] },
    ]);
    expect(record.setWeeklyGoalDays(9)[0]).toMatchObject({ key: 'weeklyGoalDays', value: 7 });
    expect(record.setWeeklyGoalDays(1)[0]).toMatchObject({ value: 3 });
    expect(record.setStartedLevel('zh', 'B1')).toEqual([
      { type: 'profile.set', lang: 'zh', key: 'startedLevel', value: 'B1' },
    ]);
    expect(record.setStartedLevel('zh', 'fluent')[0]).toMatchObject({ value: 'new' });
    const a11y = record.setA11y(DEFAULT_A11Y, {
      noMic: true,
      textScale: 1.3,
      speechRate: 2 as never,
    });
    expect(a11y[0]).toMatchObject({
      key: 'a11y',
      value: { ...DEFAULT_A11Y, noMic: true, textScale: 1.3 },
    });
  });

  it('record.introduce and record.activityFinished are the plain building blocks', () => {
    expect(
      record.introduce({ lang: 'fr', itemId: 'chunk:fr:s-il-vous-plait', source: 'task' }),
    ).toEqual([
      { type: 'item.introduced', lang: 'fr', itemId: 'chunk:fr:s-il-vous-plait', source: 'task' },
    ]);
    expect(
      record.activityFinished({ plan: plan('review'), ms: 61_234.6, completed: true, now: T0 }),
    ).toEqual([
      {
        type: 'activity.completed',
        lang: 'es',
        activityId: 'review-1',
        kind: 'review',
        strand: 'language',
        ms: 61_235,
        completed: true,
        ts: T0,
      },
    ]);
  });
});
