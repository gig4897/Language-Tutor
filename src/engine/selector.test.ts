import { describe, expect, it } from 'vitest';
import type { ActivityKind, ActivityPlan } from '@/contracts/activity';
import { ACTIVITY_KINDS, KIND_STRAND } from '@/contracts/activity';
import type { ContentRepo } from '@/contracts/content';
import type { LangCode } from '@/contracts/languages';
import {
  DEFAULT_A11Y,
  SKILLS,
  type LearnerState,
  type NewEvent,
  type Profile,
} from '@/contracts/learner';
import { createEngine } from './engine';
import { DAY_MS, HOUR_MS, MINUTE_MS, REVIEW_BATCH } from './params';
import { emptyProfile } from './profile';
import * as record from './record';
import type { EngineState } from './state';
import { Log, T0, fakeContent, make, makePacks, simulate, type FakePacks } from './testkit';

const engine = createEngine({ timeZone: 'UTC' });

interface Setup {
  lang: LangCode;
  log: Log;
  packs: FakePacks;
  now: number;
  profile: Profile;
}

function setup(lang: LangCode = 'es', words = 800): Setup {
  return {
    lang,
    log: new Log(),
    packs: makePacks(lang, { words }),
    now: T0,
    profile: emptyProfile(),
  };
}

function stateOf(s: Setup, now = s.now): EngineState {
  return engine.reduce(s.lang, s.log.events, s.packs.lexicon, now);
}

type Options = Partial<{
  hasModel: boolean;
  canListen: boolean;
  canSpeak: boolean;
  minutesLeft: number;
  previous: ActivityPlan;
  now: number;
  content: ContentRepo;
  state: LearnerState;
}>;

function next(s: Setup, options: Options = {}): Promise<ActivityPlan> {
  const now = options.now ?? s.now;
  return engine.nextActivity({
    state: options.state ?? stateOf(s, now),
    profile: s.profile,
    content: options.content ?? fakeContent(s.packs),
    now,
    hasModel: options.hasModel ?? true,
    canListen: options.canListen ?? true,
    canSpeak: options.canSpeak ?? true,
    minutesLeft: options.minutesLeft,
    previous: options.previous,
  });
}

/** Study time long ago: moves the study clock without touching this week's balance. */
function pastStudy(s: Setup, hours: number, kind: ActivityKind = 'story'): void {
  for (let i = 0; i < hours; i++)
    s.log.append(
      [make.activity(s.lang, kind, 60, { activityId: `past-${kind}-${s.log.events.length}` })],
      s.now - 90 * DAY_MS + i * 2 * HOUR_MS,
    );
}

/** Put the learner at a level on all four skills. */
function atLevel(s: Setup, level: number): void {
  const events: NewEvent[] = [];
  for (let i = 0; i < 14; i++)
    for (const skill of SKILLS)
      events.push(make.evidence(s.lang, skill, level, 0.5, 1, 'placement'));
  for (let i = 0; i < 20; i++)
    for (const skill of SKILLS)
      events.push(make.evidence(s.lang, skill, level, 0.5, 1, 'checkpoint'));
  s.log.append(events, s.now - 91 * DAY_MS);
}

/** Introduce and successfully review `count` frequency words `daysAgo` days ago, so they are due now. */
function learnWords(s: Setup, count: number, daysAgo: number, from = 1): string[] {
  const ids: string[] = [];
  for (let rank = from; rank < from + count; rank++) {
    const id = `lex:${s.lang}:w${rank}|noun`;
    ids.push(id);
    s.log.append([make.intro(s.lang, id, 'story')], s.now - daysAgo * DAY_MS - HOUR_MS + rank);
    s.log.append([make.review(s.lang, id, 3)], s.now - daysAgo * DAY_MS + rank);
  }
  return ids;
}

/** Activities already done in the current sitting (a few minutes ago), to shape what is needed next. */
function sitting(s: Setup, kinds: ActivityKind[], minutes = 5): void {
  kinds.forEach((kind, i) => {
    s.log.append(
      [make.activity(s.lang, kind, minutes, { activityId: `sit-${kind}-${s.log.events.length}` })],
      s.now - (kinds.length - i) * (minutes + 1) * MINUTE_MS,
    );
  });
}

function done(
  s: Setup,
  plan: ActivityPlan,
  minutes = plan.estMinutes,
  extra: { taskId?: string; cultureId?: string } = {},
): void {
  s.now += minutes * MINUTE_MS;
  s.log.append(
    [
      make.activity(s.lang, plan.kind, minutes, {
        activityId: plan.id,
        ...extra,
        taskId: extra.taskId ?? plan.seed.taskId,
        variationId: plan.seed.variationId,
        cultureId: extra.cultureId ?? plan.seed.cultureId,
      }),
    ],
    s.now,
  );
  s.now += 5000;
}

describe('the first activity', () => {
  it('Spanish beginner: a micro-text with the most frequent words, glossed, in context first (rule 3)', async () => {
    const s = setup('es');
    const plan = await next(s);
    expect(plan.kind).toBe('story');
    expect(plan.strand).toBe('input');
    expect(plan.lang).toBe('es');
    expect(plan.needsModel).toBe(true);
    expect(plan.level).toBe(0);
    expect(plan.reviewItemIds).toEqual([]);
    // Formulaic chunks first, then frequency order: three things to meet, in a micro-text of
    // two short sentences with room for five new words in all (rule 3).
    expect(plan.newItemIds).toEqual(['chunk:es:c0', 'chunk:es:c1', 'lex:es:w1|noun']);
    expect(plan.constraints).toEqual({
      coverage: [0.95, 0.98],
      maxNewItems: 5,
      lengthTokens: 14,
      romanization: 'off',
      metaLanguage: 'en',
    });
    expect(plan.seed.grammarIds).toEqual(['gram:es:point-0']);
    expect(plan.skills).toEqual(['listening', 'reading']);
    expect(plan.reason.length).toBeGreaterThan(5);
    expect(plan.reason).not.toMatch(/!/);
    expect(plan.reason).toBe('New words in a sentence or two');
    expect(plan.estMinutes).toBe(2); // two short sentences are quick
  });

  it('Hindi beginner: native script from the very first activity (rule 10), romanisation shown', async () => {
    const s = setup('hi');
    const plan = await next(s);
    expect(plan.kind).toBe('script');
    expect(plan.strand).toBe('language');
    expect(plan.needsModel).toBe(false);
    expect(plan.seed.scriptIds).toEqual([
      'script:hi:u0',
      'script:hi:u1',
      'script:hi:u2',
      'script:hi:u3',
      'script:hi:u4',
    ]); // one group
    expect(plan.newItemIds).toEqual(plan.seed.scriptIds);
    expect(plan.reason).toBe('New letters: §0 §1 §2 §3 §4');
    expect(plan.constraints.romanization).toBe('shown');

    done(s, plan);
    s.log.append(
      record.scriptTrial({
        state: stateOf(s),
        unitId: 'script:hi:u0',
        prompt: 'recognize',
        correct: true,
        ms: 900,
        now: s.now,
      }),
      s.now,
    );
    const second = await next(s);
    expect(second.kind).toBe('story'); // then straight into meaning
    expect(second.constraints.romanization).toBe('shown');
  });

  it('is deterministic: the same input gives the same plan, id included', async () => {
    const s = setup('zh');
    learnWords(s, 10, 3);
    const a = await next(s);
    const b = await next(s);
    expect(b).toEqual(a);
    expect(a.id).toMatch(/^[a-z]+-[a-z0-9]+-[a-z0-9]+$/);
  });
});

describe('choosing new items', () => {
  it('goes down the frequency list, skipping what is tracked', async () => {
    const s = setup('es');
    learnWords(s, 5, 0.01); // w1–w5 just learned
    s.log.append([make.intro('es', 'chunk:es:c0'), make.intro('es', 'chunk:es:c1')], s.now - 10);
    sitting(s, ['perception', 'task', 'shadow']);
    const plan = await next(s);
    expect(plan.kind).toBe('story');
    // A micro-text is built around three new things: two chunks and the next word on the list.
    const words = plan.newItemIds.filter((id) => id.startsWith('lex:'));
    expect(plan.newItemIds).toEqual(['chunk:es:c2', 'chunk:es:c3', 'lex:es:w6|noun']);
    expect(words).toEqual(['lex:es:w6|noun']);
    for (const id of plan.newItemIds) expect(stateOf(s).items.has(id)).toBe(false);
  });

  it('skips words a placed learner is taken to know already (but only those)', async () => {
    const s = setup('es', 1200);
    s.log.append(engine.placementEvents({ lang: 'es', selfReport: 'B1' }), s.now - HOUR_MS);
    s.profile.startedLevel = { es: 'B1' };
    const state = stateOf(s);
    const plan = await next(s);
    expect(plan.kind).toBe('story');
    const words = plan.newItemIds.filter((id) => id.startsWith('lex:'));
    expect(words.length).toBeGreaterThan(0);
    const rankOf = (id: string) => s.packs.lexicon.find((e) => e.id === id)!.rank;
    const first = rankOf(words[0]!);
    expect(first).toBeGreaterThan(400);
    expect(first).toBeLessThan(1000);
    // Everything more frequent than the first new word is known by the learner model.
    for (const entry of s.packs.lexicon) {
      if (entry.rank < first) expect(engine.isKnown(state, entry.id, entry.b, s.now)).toBe(true);
    }
    for (const id of words)
      expect(engine.isKnown(state, id, s.packs.lexicon.find((e) => e.id === id)!.b, s.now)).toBe(
        false,
      );
    // No A1 chunks or A1 grammar for a B1 learner, and a longer text.
    const a1Chunks = s.packs.chunks.filter((c) => c.cefr === 'A1').map((c) => c.id);
    expect(plan.newItemIds.filter((id) => a1Chunks.includes(id))).toEqual([]);
    expect(plan.seed.grammarIds ?? []).not.toContain('gram:es:point-0');
    expect(plan.constraints.lengthTokens).toBeGreaterThan(100);
  });

  it("rule 13: the learner's own captures and lookups come first, in texts and in reviews", async () => {
    const s = setup('es');
    learnWords(s, 6, 0.01);
    const captured = {
      itemId: 'lex:es:semáforo|noun',
      snapshot: { text: 'el semáforo', en: 'traffic light' },
    };
    s.log.append(
      record.lensCapture({
        state: stateOf(s),
        mode: 'object',
        items: [captured],
        now: s.now - 2000,
      }),
      s.now,
    );
    s.log.append(
      record.dictionaryLookup({ state: stateOf(s), itemId: 'lex:es:w300|noun', now: s.now - 1000 }),
      s.now,
    );
    sitting(s, ['perception', 'task', 'shadow']);

    const story = await next(s);
    expect(story.kind).toBe('story');
    expect(story.newItemIds.slice(0, 2).sort()).toEqual(
      ['lex:es:semáforo|noun', 'lex:es:w300|noun'].sort(),
    );
    expect(story.reason).toBe('A short text with words you collected');

    done(s, story);
    // The first review after it (another short reading may come in between).
    let review = await next(s);
    for (let i = 0; i < 3 && review.kind !== 'review'; i++) {
      done(s, review);
      review = await next(s);
    }
    expect(review.kind).toBe('review');
    expect(review.reviewItemIds.slice(0, 2).sort()).toEqual(
      ['lex:es:semáforo|noun', 'lex:es:w300|noun'].sort(),
    );
    expect(review.reason).toBe('Words you collected are ready to practise');
  });

  it('stops taking on new words when the backlog of young items is large (the review-load valve)', async () => {
    const s = setup('es');
    learnWords(s, 90, 0.5); // ninety words learned yesterday, none stable yet
    const state = stateOf(s);
    expect([...state.items.values()].filter((i) => i.stability < 7).length).toBe(90);
    sitting(s, ['perception', 'task', 'shadow']);
    const plan = await next(s);
    expect(plan.kind).toBe('story');
    expect(plan.newItemIds.filter((id) => id.startsWith('lex:'))).toEqual([]);
    expect(plan.constraints.maxNewItems).toBe(plan.newItemIds.length);
  });

  it('feeds in one new grammar point at a time, prerequisites first', async () => {
    const s = setup('es');
    const first = await next(s);
    expect(first.seed.grammarIds).toEqual(['gram:es:point-0']);
    s.log.append(
      record.storyFinished({
        plan: first,
        state: stateOf(s),
        sentences: [],
        mode: 'read',
        ms: 200_000,
        completed: true,
        now: s.now,
      }),
      s.now,
    );
    s.now += 10 * MINUTE_MS;
    const state = stateOf(s);
    expect(state.items.get('gram:es:point-0')).toMatchObject({ kind: 'gram', source: 'story' });
    // Find the next story and look at its grammar: point-1 (needs point-0), with point-0 recycled.
    let plan = await next(s);
    for (let i = 0; i < 6 && plan.kind !== 'story'; i++) {
      done(s, plan);
      plan = await next(s);
    }
    expect(plan.kind).toBe('story');
    expect(plan.seed.grammarIds).toEqual(['gram:es:point-1', 'gram:es:point-0']);
  });
});

describe('reviews (rules 4, 5)', () => {
  it('serves the most overdue items, a batch at a time, and says how many are due', async () => {
    const s = setup('es');
    learnWords(s, 30, 5); // thirty words due for days
    // A sitting that already had input, output and fluency work: language-focused is what is missing.
    sitting(s, ['perception', 'story', 'task', 'shadow']);
    const plan = await next(s);
    expect(plan.kind).toBe('review');
    expect(plan.needsModel).toBe(false);
    expect(plan.reviewItemIds).toHaveLength(REVIEW_BATCH);
    expect(plan.reviewItemIds[0]).toBe('lex:es:w1|noun'); // the longest overdue
    expect(plan.newItemIds).toEqual([]);
    expect(plan.reason).toBe('30 words due');
    expect(plan.estMinutes).toBe(3);
    expect(plan.constraints.coverage).toEqual([0.95, 1]);
    expect(plan.skills).toEqual(['reading', 'writing', 'listening', 'speaking']);

    const short = await next(s, { minutesLeft: 1.5 });
    expect(short.kind).toBe('review');
    expect(short.reviewItemIds).toHaveLength(6);
    expect(short.estMinutes).toBe(1);
  });

  it('does not put a review in front of the learner when nothing is due', async () => {
    const s = setup('es');
    learnWords(s, 10, 0.01);
    sitting(s, ['perception', 'story', 'task', 'shadow']);
    const plan = await next(s);
    expect(plan.kind).not.toBe('review');
  });
});

describe('no set exams', () => {
  it('never plans a checkpoint, however much study has gone by, with or without a model', async () => {
    for (const hasModel of [true, false]) {
      const s = setup('es');
      pastStudy(s, 4);
      expect((await next(s, { hasModel })).kind).not.toBe('checkpoint');
      for (let hours = 5; hours <= 40; hours += 5) {
        pastStudy(s, 5);
        const plan = await next(s, { hasModel });
        expect(plan.kind, `${hours} h`).not.toBe('checkpoint');
        expect(plan.reason, `${hours} h`).not.toMatch(/check-in|test|exam/i);
        done(s, plan);
      }
    }
  });

  it('a learner who placed themselves is not sent to an exam either: the stream itself checks the claim', async () => {
    const s = setup('es', 1200);
    s.log.append(engine.placementEvents({ lang: 'es', selfReport: 'B1' }), s.now - 100 * DAY_MS);
    s.profile.startedLevel = { es: 'B1' };
    pastStudy(s, 1);
    const kinds = new Set<string>();
    let previous: ActivityPlan | undefined;
    for (let i = 0; i < 30; i++) {
      const plan = await next(s, { previous });
      kinds.add(plan.kind);
      done(s, plan);
      previous = plan;
    }
    expect(kinds.has('checkpoint')).toBe(false);
    // What does the checking: answered texts and conversations.
    expect(kinds.has('story')).toBe(true);
    expect(kinds.has('task')).toBe(true);
  });

  it('an old log that holds a checkpoint is planned from like any other', async () => {
    const s = setup('es');
    pastStudy(s, 6);
    s.log.append(
      [
        make.activity('es', 'checkpoint', 3, { activityId: 'old-checkpoint' }),
        { type: 'checkpoint.completed', lang: 'es', vocabEstimate: 200, falseAlarmRate: 0, atStudyMs: 0 },
      ],
      s.now - HOUR_MS,
    );
    expect(stateOf(s).engine.checkpoints).toBe(1);
    expect((await next(s)).kind).not.toBe('checkpoint');
  });
});

describe('coming back after a break', () => {
  /** A learner well into the first hours, with words reviewed `daysAgo` days ago and a sitting then. */
  function studiedUntil(daysAgo: number): Setup {
    const s = setup('es');
    learnWords(s, 20, daysAgo + 3);
    for (let i = 0; i < 3; i++)
      s.log.append(
        [make.activity(s.lang, i === 1 ? 'perception' : 'story', 10, { activityId: `then-${i}` })],
        s.now - daysAgo * DAY_MS + i * 12 * MINUTE_MS,
      );
    return s;
  }

  it('what is overdue comes first — before sounds, script or a new text — with a model and without', async () => {
    for (const hasModel of [true, false]) {
      const s = studiedUntil(42);
      const first = await next(s, { hasModel });
      expect(first.kind).toBe('review');
      expect(first.reason).toBe('Picking up again: 20 words due');
      expect(first.reviewItemIds.length).toBeGreaterThanOrEqual(12);
      expect(first.newItemIds).toEqual([]); // nothing new until what was there has been asked for
      // Once that review is done the sitting goes on as any other.
      done(s, first);
      const second = await next(s, { hasModel, previous: first });
      expect(second.kind).not.toBe('review');
      expect(second.reason).not.toMatch(/Picking up again/);
    }
  });

  it('is not said, or done, after an ordinary day or two off', async () => {
    const s = studiedUntil(2);
    const first = await next(s);
    expect(first.reason).not.toMatch(/Picking up again/);
    expect(first.kind).not.toBe('review'); // the strand balance decides, as on any day
  });

  it('never invents a review: a returning learner with nothing due starts as usual', async () => {
    const s = setup('es');
    for (let i = 0; i < 3; i++)
      s.log.append([make.activity(s.lang, 'story', 10, { activityId: `then-${i}` })], s.now - 42 * DAY_MS + i * 12 * MINUTE_MS);
    const first = await next(s);
    expect(first.reason).not.toMatch(/Picking up again/);
    expect(first.reviewItemIds).toEqual([]);
  });
});

describe('output and feedback (rules 6, 7)', () => {
  async function finishedTask(s: Setup, errors: number): Promise<ActivityPlan> {
    learnWords(s, 4, 0.01);
    for (const kind of ['story', 'review'] as const)
      s.log.append(
        [make.activity(s.lang, kind, 4, { activityId: `x-${kind}` })],
        s.now - 10 * MINUTE_MS,
      );
    const task = await next(s);
    expect(task.kind).toBe('task');
    s.now += 6 * MINUTE_MS;
    s.log.append(
      record.taskFinished({
        plan: task,
        state: stateOf(s),
        task: s.packs.tasks.find((t) => t.id === task.seed.taskId)!,
        debrief: {
          goalMet: true,
          errors: Array.from({ length: errors }, (_, i) => ({
            said: `mal ${i}`,
            corrected: `bien ${i}`,
            note: 'Note.',
            category: 'grammar' as const,
          })),
          level: 0.8,
          confidence: 0.8,
        },
        skill: 'speaking',
        measures: { tokens: 30, lexicalDiversity: 0.5, lexicalSophistication: 1, errorsPer100: 10 },
        tutorTokens: 60,
        learnerTokens: 30,
        ms: 6 * MINUTE_MS,
        completed: true,
        now: s.now,
      }),
      s.now,
    );
    s.now += 5000;
    return task;
  }

  it('every sitting gets a task with a real-world goal by its third activity', async () => {
    const s = setup('es');
    const first = await next(s);
    done(s, first);
    const second = await next(s, { previous: first });
    expect(second.kind).not.toBe('task');
    done(s, second);
    const third = await next(s, { previous: second });
    expect(third.kind).toBe('task');
    expect(third.strand).toBe('output');
    expect(third.needsModel).toBe(true);
    expect(third.reason).toBe('Every session includes a real conversation');
    expect(third.seed.taskId).toMatch(/^task:es:a1-/);
    expect(third.skills).toEqual(['speaking', 'listening']);
  });

  it('a short sitting gets its task straight after the first activity', async () => {
    const s = setup('es');
    const first = await next(s, { minutesLeft: 12 });
    done(s, first, 3);
    const second = await next(s, { minutesLeft: 9, previous: first });
    expect(second.kind).toBe('task');
    expect(second.estMinutes).toBeLessThanOrEqual(9);
  });

  it('a new sitting starts the count again', async () => {
    const s = setup('es');
    await finishedTask(s, 0);
    s.now += 3 * HOUR_MS; // came back later
    const a = await next(s);
    done(s, a);
    const b = await next(s);
    done(s, b);
    expect((await next(s)).kind).toBe('task');
  });

  it("up to three of the learner's errors are worked on straight after the task", async () => {
    const s = setup('es');
    const task = await finishedTask(s, 5);
    const plan = await next(s, { previous: task });
    expect(plan.kind).toBe('feedback');
    expect(plan.strand).toBe('language');
    expect(plan.needsModel).toBe(false);
    const errors = stateOf(s).errors;
    expect(errors).toHaveLength(3); // the debrief keeps three
    expect(plan.seed.errorIds).toEqual(errors.map((e) => e.id));
    expect(plan.seed.previousActivityId).toBe(task.id);
    expect(plan.reviewItemIds).toEqual(errors.map((e) => e.itemId));
    expect(plan.reason).toBe('3 things from that conversation');
    expect(plan.skills).toEqual(['speaking']);
    // The same answer whether or not the caller passes `previous`.
    expect((await next(s)).kind).toBe('feedback');
  });

  it('no errors, no feedback; and feedback is not repeated once the errors are repaired', async () => {
    const clean = setup('es');
    const task = await finishedTask(clean, 0);
    expect((await next(clean, { previous: task })).kind).not.toBe('feedback');

    const s = setup('es');
    const second = await finishedTask(s, 1);
    const feedback = await next(s, { previous: second });
    expect(feedback.kind).toBe('feedback');
    expect(feedback.reason).toBe('One thing from that conversation');
    const state = stateOf(s);
    s.log.append(
      record.feedbackRetry({
        state,
        error: state.errors[0]!,
        move: 'prompt',
        correct: true,
        ms: 4000,
        activityId: feedback.id,
        now: s.now,
      }),
      s.now,
    );
    done(s, feedback);
    expect((await next(s, { previous: feedback })).kind).not.toBe('feedback');
  });

  it("picks a task never played at the learner's level, prefers their interests, then plays variations, then repeats", async () => {
    const s = setup('es');
    learnWords(s, 4, 0.01);
    s.profile.interests = ['football'];
    const sitting = () => {
      for (const kind of ['story', 'review'] as const)
        s.log.append(
          [make.activity('es', kind, 4, { activityId: `x-${kind}-${s.log.events.length}` })],
          s.now - 10 * MINUTE_MS,
        );
    };
    const another = async (plan: ActivityPlan): Promise<ActivityPlan> => {
      done(s, plan);
      s.now += 2 * HOUR_MS;
      sitting();
      const following = await next(s);
      expect(following.kind).toBe('task');
      return following;
    };
    sitting();
    const first = await next(s);
    expect(first.kind).toBe('task');
    expect(first.seed.taskId).toBe('task:es:a1-3'); // "A1 task 3 about football"
    expect(first.seed.variationId).toBeUndefined(); // as written the first time
    expect(first.seed.interests).toEqual(['football']);

    const seen = new Set<string>();
    let plan = first;
    for (let i = 0; i < 8; i++) {
      expect(plan.seed.variationId).toBeUndefined();
      expect(plan.reason).not.toMatch(/^(Another go|A new take)/);
      seen.add(plan.seed.taskId!);
      plan = await another(plan);
    }
    expect(seen.size).toBe(8);
    expect([...seen].every((id) => id.startsWith('task:es:a1-'))).toBe(true);

    // All eight A1 tasks played as written. A beginner is not sent up to A2 (more than half a
    // level above): the two tasks that have variations come round in a way not yet played.
    const ways = new Set<string>();
    for (let i = 0; i < 4; i++) {
      expect(plan.seed.taskId).toMatch(/^task:es:a1-[16]$/);
      expect(['busy', 'closing']).toContain(plan.seed.variationId);
      expect(plan.reason).toMatch(/^A new take on: A1 task [16]$/);
      ways.add(`${plan.seed.taskId}#${plan.seed.variationId}`);
      plan = await another(plan);
    }
    expect(ways.size).toBe(4);
    const state = stateOf(s);
    expect(Object.keys(state.seenVariations ?? {})).toHaveLength(12);
    expect(state.seenVariations?.['task:es:a1-3#']).toBeGreaterThan(0);
    expect(state.seenVariations?.['task:es:a1-1#closing']).toBeGreaterThan(0);

    // Every way of playing every A1 task has been used: the one played longest ago comes back.
    expect(plan.seed.taskId).toBe('task:es:a1-3');
    expect(plan.seed.variationId).toBeUndefined();
    expect(plan.reason).toBe('Another go at: A1 task 3 about football');
  });

  it('never serves a task more than about half a level above the learner', async () => {
    for (const [level, allowed] of [
      [0.2, /^task:es:a1-/],
      [1.3, /^task:es:a2-/],
      [1.95, /^task:es:(a2|b1)-/],
      [2.4, /^task:es:b1-/],
    ] as const) {
      const s = setup('es', 1200);
      if (level > 0.5) atLevel(s, level);
      for (let i = 0; i < 12; i++) {
        for (const kind of ['story', 'review'] as const)
          s.log.append(
            [make.activity('es', kind, 4, { activityId: `x-${kind}-${s.log.events.length}` })],
            s.now - 10 * MINUTE_MS,
          );
        const plan = await next(s);
        if (plan.kind !== 'task') {
          done(s, plan);
          continue;
        }
        expect(plan.seed.taskId, `level ${level}`).toMatch(allowed);
        done(s, plan);
        s.now += 2 * HOUR_MS;
      }
    }
  });

  it('repeating a conversation for fluency keeps the variation that was just played', async () => {
    const s = setup('es');
    learnWords(s, 12, 3);
    // A week with plenty of everything but fluency work, and the other fluency kinds done lately.
    const week: Array<[ActivityKind, number]> = [
      ['story', 40],
      ['review', 40],
      ['speedread', 4],
      ['shadow', 4],
    ];
    week.forEach(([kind, minutes], i) =>
      s.log.append(
        [make.activity('es', kind, minutes, { activityId: `w-${kind}` })],
        s.now - 2 * DAY_MS + i * HOUR_MS,
      ),
    );
    const playedAt = s.now - 4 * HOUR_MS;
    s.log.append(
      [
        make.activity('es', 'task', 40, {
          activityId: 'the-task',
          taskId: 'task:es:a1-1',
          variationId: 'closing',
        }),
      ],
      playedAt,
    );
    expect(stateOf(s).seenVariations).toEqual({ 'task:es:a1-1#closing': playedAt });
    const retell: ActivityPlan | undefined = await next(s);
    expect(retell.kind).toBe('retell');
    expect(retell.reason).toBe('The same conversation again, a little faster');
    expect(retell).toBeDefined();
    expect(retell!.seed).toMatchObject({
      previousActivityId: 'the-task',
      taskId: 'task:es:a1-1',
      variationId: 'closing',
    });
    // Recording it does not use up another variation.
    s.log.append(
      record.fluencyFinished({
        plan: retell!,
        state: stateOf(s),
        sentences: [],
        ms: 3 * MINUTE_MS,
        completed: true,
        now: s.now,
      }),
      s.now,
    );
    expect(Object.keys(stateOf(s).seenVariations ?? {})).toEqual(['task:es:a1-1#closing']);
  });

  it('grammar targets of the task are passed on', async () => {
    const s = setup('es');
    s.packs.tasks = s.packs.tasks.filter((t) => t.id === 'task:es:a1-0');
    for (const kind of ['story', 'review'] as const)
      s.log.append(
        [make.activity('es', kind, 4, { activityId: `x-${kind}` })],
        s.now - 10 * MINUTE_MS,
      );
    const plan = await next(s);
    expect(plan.seed).toMatchObject({ taskId: 'task:es:a1-0', grammarIds: ['gram:es:point-0'] });
  });
});

describe('without a model', () => {
  const offline = { hasModel: false } as const;

  it('everything that can run from the packs still does; nothing that needs a model is served', async () => {
    const s = setup('hi');
    const kinds = new Set<string>();
    let previous: ActivityPlan | undefined;
    for (let i = 0; i < 40; i++) {
      const state = stateOf(s);
      const plan = await next(s, { ...offline, previous });
      expect(plan.needsModel).toBe(false);
      expect(['task', 'retell', 'feedback']).not.toContain(plan.kind);
      kinds.add(plan.kind);
      // Do the reviews so that words become known and fluency work opens up.
      for (const id of [...plan.reviewItemIds, ...plan.newItemIds]) {
        if (id.startsWith('lex:'))
          s.log.append(
            record.review({
              state,
              itemId: id,
              prompt: 'cloze',
              skill: 'writing',
              rating: 3,
              ms: 3000,
              assisted: false,
              now: s.now,
            }),
            s.now,
          );
        if (id.startsWith('script:'))
          s.log.append(
            record.scriptTrial({
              state,
              unitId: id,
              prompt: 'recognize',
              correct: true,
              ms: 1000,
              now: s.now,
            }),
            s.now,
          );
      }
      done(s, plan);
      previous = plan;
    }
    // Readings come from the packs too: a culture note as written, or a few example sentences.
    expect([...kinds].sort()).toEqual([
      'culture',
      'perception',
      'review',
      'script',
      'shadow',
      'speedread',
      'story',
    ]);
  });

  it('new words are introduced inside reviews, since there are no texts to meet them in', async () => {
    const s = setup('es');
    const plans: ActivityPlan[] = [];
    let previous: ActivityPlan | undefined;
    for (let i = 0; i < 4; i++) {
      const plan = await next(s, { ...offline, canListen: false, previous });
      plans.push(plan);
      done(s, plan);
      previous = plan;
    }
    const review = plans.find((p) => p.kind === 'review')!;
    expect(review.newItemIds).toEqual([
      'lex:es:w1|noun',
      'lex:es:w2|noun',
      'lex:es:w3|noun',
      'lex:es:w4|noun',
    ]);
    expect(review.reason).toBe('4 new words to start on');
    expect(review.constraints.maxNewItems).toBe(4);
  });

  it('with nothing in the packs and no model it still returns a truthful plan', async () => {
    const s = setup('es');
    const emptyPacks: FakePacks = {
      ...s.packs,
      lexicon: [],
      script: [],
      sounds: [],
      chunks: [],
      tasks: [],
      culture: [],
      slang: [],
      grammar: [],
    };
    const plan = await next(s, { ...offline, content: fakeContent(emptyPacks) });
    expect(plan).toMatchObject({
      kind: 'review',
      needsModel: false,
      reviewItemIds: [],
      newItemIds: [],
    });
    expect(plan.reason).toBe('Connect a model to get stories and conversations');
  });

  it('packs that fail to load only narrow the choice', async () => {
    const s = setup('es');
    const broken: ContentRepo = {
      ...fakeContent(s.packs),
      tasks: () => Promise.reject(new Error('offline')),
      culture: () => Promise.reject(new Error('offline')),
    };
    for (const kind of ['story', 'review'] as const)
      s.log.append(
        [make.activity('es', kind, 4, { activityId: `x-${kind}` })],
        s.now - 10 * MINUTE_MS,
      );
    const plan = await next(s, { content: broken });
    expect(plan.kind).not.toBe('task');
    expect(ACTIVITY_KINDS).toContain(plan.kind);
  });
});

describe('without a microphone or without audio', () => {
  async function stream(s: Setup, options: Options, count: number): Promise<ActivityPlan[]> {
    const plans: ActivityPlan[] = [];
    let previous: ActivityPlan | undefined;
    for (let i = 0; i < count; i++) {
      const state = stateOf(s);
      const plan = await next(s, { ...options, previous });
      plans.push(plan);
      for (const id of [...plan.reviewItemIds, ...plan.newItemIds]) {
        if (id.startsWith('lex:'))
          s.log.append(
            record.review({
              state,
              itemId: id,
              prompt: 'cloze',
              skill: 'writing',
              rating: 3,
              ms: 3000,
              assisted: false,
              now: s.now,
            }),
            s.now,
          );
      }
      done(s, plan);
      previous = plan;
    }
    return plans;
  }

  it('no microphone: no shadowing; tasks and retells are typed', async () => {
    const s = setup('es');
    const plans = await stream(s, { canSpeak: false }, 30);
    const kinds = new Set(plans.map((p) => p.kind));
    expect(kinds.has('shadow')).toBe(false);
    expect(kinds.has('task')).toBe(true);
    expect(kinds.has('perception')).toBe(true);
    for (const plan of plans) expect(plan.skills).not.toContain('speaking');
    expect(plans.find((p) => p.kind === 'task')!.skills).toEqual(['writing', 'reading']);
    const retell = plans.find((p) => p.kind === 'retell');
    if (retell) expect(retell.skills).toEqual(['writing']);
  });

  it('no audio: no perception drills and no shadowing; texts are for reading', async () => {
    const s = setup('es');
    const plans = await stream(s, { canListen: false }, 30);
    const kinds = new Set(plans.map((p) => p.kind));
    expect(kinds.has('perception')).toBe(false);
    expect(kinds.has('shadow')).toBe(false);
    for (const plan of plans) expect(plan.skills).not.toContain('listening');
    expect(plans.find((p) => p.kind === 'story')!.skills).toEqual(['reading']);
    expect(plans.find((p) => p.kind === 'task')!.skills).toEqual(['speaking', 'reading']);
  });

  it('with audio and microphone the weaker-evidenced receptive skill leads', async () => {
    const s = setup('es');
    for (let i = 0; i < 30; i++)
      s.log.append([make.evidence('es', 'listening', 0.5, i % 2, 1)], s.now - DAY_MS + i);
    const plan = await next(s);
    expect(plan.kind).toBe('story');
    expect(plan.skills).toEqual(['reading', 'listening']); // reading is the one we know less about
  });
});

describe('variety and time', () => {
  it('never serves the same kind three times running when anything else can run', async () => {
    const s = setup('es');
    learnWords(s, 60, 6);
    const kinds: string[] = [];
    let previous: ActivityPlan | undefined;
    for (let i = 0; i < 40; i++) {
      const plan = await next(s, { previous });
      kinds.push(plan.kind);
      done(s, plan);
      previous = plan;
    }
    for (let i = 2; i < kinds.length; i++)
      expect(kinds[i] === kinds[i - 1] && kinds[i] === kinds[i - 2]).toBe(false);
    expect(new Set(kinds).size).toBeGreaterThanOrEqual(7);
  });

  it('fits the time the learner has left', async () => {
    const s = setup('es');
    learnWords(s, 20, 5);
    for (const minutesLeft of [2, 3, 4, 6, 10, 25]) {
      const plan = await next(s, { minutesLeft });
      expect(plan.estMinutes).toBeLessThanOrEqual(minutesLeft);
      expect(plan.estMinutes).toBeGreaterThanOrEqual(1);
    }
    const tight = await next(s, { minutesLeft: 1 });
    expect(tight.kind).toBe('review');
    expect(tight.estMinutes).toBe(1);
  });

  it('strand follows need: after a lot of reading, the next thing is not more reading', async () => {
    const s = setup('es');
    pastStudy(s, 12);
    s.log.append(
      [
        {
          type: 'checkpoint.completed',
          lang: 'es',
          vocabEstimate: 100,
          falseAlarmRate: 0,
          atStudyMs: 0,
        },
      ],
      s.now - 80 * DAY_MS,
    );
    learnWords(s, 20, 5);
    for (let i = 0; i < 6; i++)
      s.log.append(
        [make.activity('es', 'story', 10, { activityId: `in-${i}` })],
        s.now - 3 * DAY_MS + i * HOUR_MS,
      );
    const state = stateOf(s);
    expect(state.strands.share.input).toBe(1);
    const plan = await next(s);
    expect(plan.strand).not.toBe('input');
    if (plan.kind === 'task')
      expect(plan.reason).toBe("You've read a lot this week — time to speak");
  });
});

describe('the language-focused cap (rule 1)', () => {
  function weekOf(s: Setup, minutes: Record<'story' | 'task' | 'review' | 'shadow', number>): void {
    let i = 0;
    for (const [kind, m] of Object.entries(minutes))
      s.log.append(
        [make.activity(s.lang, kind, m, { activityId: `w-${kind}` })],
        s.now - 2 * DAY_MS + i++ * HOUR_MS,
      );
  }

  it('holds language-focused work back at 30 %, however many reviews are due', async () => {
    const s = setup('es');
    pastStudy(s, 12);
    s.log.append(
      [
        {
          type: 'checkpoint.completed',
          lang: 'es',
          vocabEstimate: 100,
          falseAlarmRate: 0,
          atStudyMs: 0,
        },
      ],
      s.now - 80 * DAY_MS,
    );
    learnWords(s, 60, 6);
    weekOf(s, { story: 24, task: 23, review: 30, shadow: 23 }); // language at 30 %
    const state = stateOf(s);
    expect(state.engine.languageCap).toBe(0.3);
    expect(state.strands.share.language).toBeCloseTo(0.3, 6);
    for (let i = 0; i < 3; i++) {
      const plan = await next(s);
      expect(plan.strand).not.toBe('language');
      done(s, plan);
    }
  });

  it('allows up to 40 % in the first ~10 hours', async () => {
    const s = setup('hi');
    learnWords(s, 30, 6);
    weekOf(s, { story: 24, task: 23, review: 30, shadow: 23 });
    const state = stateOf(s);
    expect(state.engine.languageCap).toBeCloseTo(0.4, 6);
    const kinds: string[] = [];
    for (let i = 0; i < 4; i++) {
      const plan = await next(s);
      kinds.push(plan.strand ?? 'none');
      done(s, plan);
    }
    expect(kinds).toContain('language');
  });

  it('gives way only when nothing else can run', async () => {
    const s = setup('es');
    pastStudy(s, 12, 'review');
    s.log.append(
      [
        {
          type: 'checkpoint.completed',
          lang: 'es',
          vocabEstimate: 100,
          falseAlarmRate: 0,
          atStudyMs: 0,
        },
      ],
      s.now - 80 * DAY_MS,
    );
    learnWords(s, 3, 6);
    weekOf(s, { story: 0, task: 0, review: 60, shadow: 0 });
    // Too few known words for fluency work and no model, but a reading can be built from the
    // packs: the cap holds.
    const plan = await next(s, { hasModel: false, canListen: false, canSpeak: false });
    expect(plan.strand).toBe('input');
    expect(plan.needsModel).toBe(false);
    // With nothing to read either (no example sentences, no notes), reviews are all there is.
    s.packs.lexicon = s.packs.lexicon.map((entry) => ({ ...entry, examples: undefined }));
    s.packs.culture = [];
    const bare = await next(s, { hasModel: false, canListen: false, canSpeak: false });
    expect(bare.kind).toBe('review');
  });
});

describe('culture and slang (rules 12–14)', () => {
  async function inputs(s: Setup, count: number): Promise<ActivityPlan[]> {
    const plans: ActivityPlan[] = [];
    for (let guard = 0; plans.length < count && guard < 800; guard++) {
      const plan = await next(s);
      if (plan.strand === 'input') {
        plans.push(plan);
        s.log.append(
          record.storyFinished({
            plan,
            state: stateOf(s),
            sentences: [],
            mode: 'read',
            ms: plan.estMinutes * MINUTE_MS,
            completed: true,
            now: s.now + plan.estMinutes * MINUTE_MS,
          }),
          s.now,
        );
        s.now += plan.estMinutes * MINUTE_MS + 5000;
      } else {
        done(s, plan);
      }
    }
    return plans;
  }

  it("every third input activity is a culture note: unseen, at the learner's level, never repeated", async () => {
    const s = setup('es');
    s.profile.interests = ['football'];
    const plans = await inputs(s, 12);
    expect(plans.map((p) => p.kind)).toEqual([
      'story',
      'story',
      'culture',
      'story',
      'story',
      'culture',
      'story',
      'story',
      'culture',
      'story',
      'story',
      'culture',
    ]);
    const notes = plans.filter((p) => p.kind === 'culture').map((p) => p.seed.cultureId!);
    expect(new Set(notes).size).toBe(4);
    expect(notes[0]).toBe('cult:es:note-5'); // "Note 5 on football": matches an interest
    for (const id of notes) expect(s.packs.culture.find((n) => n.id === id)!.minCefr).toBe('A1'); // a beginner gets A1 notes only
    for (const plan of plans) expect(plan.seed.slangId).toBeUndefined(); // no slang below A2
    expect(Object.keys(stateOf(s).seenCulture).sort()).toEqual([...notes].sort());
  });

  it('falls back to a story when every note has been used', async () => {
    const s = setup('es');
    s.packs.culture = s.packs.culture.slice(0, 1);
    const plans = await inputs(s, 9);
    expect(plans.filter((p) => p.kind === 'culture')).toHaveLength(1);
  });

  it('from A2, slang from the vetted store now and then: never the offensive ones, rude ones for understanding only', async () => {
    const s = setup('es', 1200);
    atLevel(s, 2.6);
    pastStudy(s, 11);
    s.log.append(
      [
        {
          type: 'checkpoint.completed',
          lang: 'es',
          vocabEstimate: 1500,
          falseAlarmRate: 0,
          atStudyMs: 0,
        },
      ],
      s.now - 80 * DAY_MS,
    );
    const plans = await inputs(s, 60);
    const slangPlans = plans.filter((p) => p.seed.slangId);
    const taught = slangPlans.map((p) => p.seed.slangId!);
    // offensiveness: s0 = 0, s1 = 1, s2 = 2, s3 = 3, s4 = 0, s5 = 1
    expect([...taught].sort()).toEqual([
      'slang:es:s0',
      'slang:es:s1',
      'slang:es:s2',
      'slang:es:s4',
      'slang:es:s5',
    ]);
    expect(taught).not.toContain('slang:es:s3');
    expect(taught.indexOf('slang:es:s2')).toBe(taught.length - 1); // mildest first
    for (const plan of slangPlans) {
      expect(plan.kind).toBe('culture');
      expect(plan.strand).toBe('input'); // always met receptively first
      const productive = plan.seed.slangId !== 'slang:es:s2';
      expect(plan.newItemIds.includes(plan.seed.slangId!)).toBe(productive);
    }
    // Slang is a small share of input.
    expect(slangPlans.length).toBeLessThan(plans.length / 6);

    // The rude one is tracked as seen, but never scheduled into a review.
    const state = stateOf(s);
    expect(state.items.has('slang:es:s2')).toBe(true);
    for (let i = 0; i < 12; i++) {
      const plan = await next(s);
      if (plan.kind === 'review') expect(plan.reviewItemIds).not.toContain('slang:es:s2');
      done(s, plan);
    }
  });
});

describe('constraints by level and language', () => {
  async function storyAt(
    lang: LangCode,
    level: number,
    hours: number,
    a11y = DEFAULT_A11Y,
  ): Promise<ActivityPlan> {
    const s = setup(lang, 1200);
    s.profile.a11y = a11y;
    if (level > 0) atLevel(s, level);
    if (hours > 0) {
      pastStudy(s, hours);
      s.log.append(
        [
          {
            type: 'checkpoint.completed',
            lang,
            vocabEstimate: 100,
            falseAlarmRate: 0,
            atStudyMs: 0,
          },
        ],
        s.now - 80 * DAY_MS,
      );
    }
    for (const kind of ['script', 'task', 'shadow'] as const)
      s.log.append(
        [make.activity(lang, kind, 6, { activityId: `x-${kind}` })],
        s.now - 3 * HOUR_MS,
      );
    for (const unit of s.packs.script)
      s.log.append(
        [
          make.intro(lang, unit.id, 'script'),
          make.review(lang, unit.id, 3, { prompt: 'recognize', skill: 'reading' }),
        ],
        s.now - HOUR_MS,
      );
    const plan = await next(s);
    expect(plan.strand).toBe('input');
    return plan;
  }

  it('romanisation fades: shown for beginners in their first hours, then on tap, then gone (rule 10)', async () => {
    expect((await storyAt('hi', 0, 0)).constraints.romanization).toBe('shown');
    expect((await storyAt('hi', 0, 11)).constraints.romanization).toBe('on-tap'); // exposure, even if the level is still low
    expect((await storyAt('hi', 1.6, 2)).constraints.romanization).toBe('on-tap');
    expect((await storyAt('hi', 3.4, 20)).constraints.romanization).toBe('off');
    expect((await storyAt('bn', 2.2, 20)).constraints.romanization).toBe('on-tap');
    // Mandarin keeps pinyin on tap for longer.
    expect((await storyAt('zh', 3.4, 20)).constraints.romanization).toBe('on-tap');
    expect((await storyAt('zh', 4.6, 20)).constraints.romanization).toBe('off');
    // Latin-script languages have none.
    expect((await storyAt('fr', 0, 0)).constraints.romanization).toBe('off');
    // The accessibility setting overrides fading.
    expect(
      (await storyAt('hi', 3.4, 20, { ...DEFAULT_A11Y, alwaysRomanize: true })).constraints
        .romanization,
    ).toBe('shown');
  });

  it('Arabic vowelling fades with level; other languages carry no vowelling', async () => {
    expect((await storyAt('ar', 0, 0)).constraints.vowelling).toBe('full');
    expect((await storyAt('ar', 2, 12)).constraints.vowelling).toBe('partial');
    expect((await storyAt('ar', 3.5, 12)).constraints.vowelling).toBe('none');
    expect((await storyAt('es', 2, 12)).constraints.vowelling).toBeUndefined();
  });

  it('explanations are in English up to B1, then in the target language', async () => {
    expect((await storyAt('es', 0, 0)).constraints.metaLanguage).toBe('en');
    expect((await storyAt('es', 2.6, 12)).constraints.metaLanguage).toBe('en');
    expect((await storyAt('es', 3.3, 12)).constraints.metaLanguage).toBe('target');
  });

  it('texts get longer with level; Mandarin counts characters; micro-texts in the first hours', async () => {
    const lengths: number[] = [];
    for (const level of [0, 1.3, 2.4, 3.5, 4.6])
      lengths.push((await storyAt('es', level, 12)).constraints.lengthTokens);
    for (let i = 1; i < lengths.length; i++) expect(lengths[i]!).toBeGreaterThan(lengths[i - 1]!);
    expect(lengths[0]).toBe(14); // below A1: a micro-text of two short sentences
    expect(lengths[4]).toBeGreaterThan(250);
    // Just past A1 a reading is still short, and grows from there.
    const justPast = await storyAt('es', 1.1, 12);
    expect(justPast.level).toBeGreaterThanOrEqual(1);
    expect(justPast.level).toBeLessThan(1.2);
    expect(justPast.constraints.lengthTokens).toBeGreaterThanOrEqual(30);
    expect(justPast.constraints.lengthTokens).toBeLessThan(45);
    const below = await storyAt('es', 0.8, 12);
    expect(below.level).toBeLessThan(1);
    expect(below.constraints.lengthTokens).toBe(14);
    expect(below.newItemIds.length).toBeLessThanOrEqual(3);
    expect(below.constraints.maxNewItems).toBeLessThanOrEqual(5);
    expect((await storyAt('zh', 2.4, 12)).constraints.lengthTokens).toBe(
      Math.round(lengths[2]! * 1.5),
    );
    expect((await storyAt('es', 0.9, 2)).constraints.lengthTokens).toBeLessThanOrEqual(45);
  });

  it('fluency work is on known material only: 99–100 % coverage, no new items (rule 8)', async () => {
    const s = setup('es');
    learnWords(s, 20, 0.02);
    for (const kind of ['story', 'task', 'review'] as const)
      s.log.append(
        [make.activity('es', kind, 6, { activityId: `x-${kind}` })],
        s.now - 20 * MINUTE_MS,
      );
    const plan = await next(s);
    expect(plan.strand).toBe('fluency');
    expect(plan.constraints.coverage).toEqual([0.99, 1]);
    expect(plan.constraints.maxNewItems).toBe(0);
    expect(plan.newItemIds).toEqual([]);
    expect(plan.reviewItemIds.length).toBeGreaterThan(0);
    const state = stateOf(s);
    for (const id of plan.reviewItemIds)
      expect(engine.isKnown(state, id, state.items.get(id)!.b, s.now)).toBe(true);
  });

  it('input texts aim for 95–98 % known tokens (rule 2)', async () => {
    expect((await storyAt('es', 1.5, 12)).constraints.coverage).toEqual([0.95, 0.98]);
  });

  it('every kind maps to its strand and carries a sensible estimate', async () => {
    const sim = await simulate({ lang: 'hi', seed: 5, days: 8, engine, packs: makePacks('hi') });
    const seen = new Map<string, ActivityPlan>();
    for (const plan of sim.plans) seen.set(plan.kind, plan);
    for (const kind of ACTIVITY_KINDS)
      if (kind !== 'checkpoint') expect(seen.has(kind), kind).toBe(true);
    for (const plan of sim.plans) {
      expect(plan.strand).toBe(KIND_STRAND[plan.kind]);
      expect(plan.estMinutes).toBeGreaterThanOrEqual(1);
      expect(plan.estMinutes).toBeLessThanOrEqual(8);
      expect(plan.skills.length).toBeGreaterThan(0);
      expect(plan.reason).not.toBe('');
      expect(plan.reason).not.toMatch(/!/);
      expect(plan.needsModel).toBe(['story', 'culture', 'task', 'retell'].includes(plan.kind));
      expect(plan.lang).toBe('hi');
      expect(plan.constraints.coverage[0]).toBeLessThanOrEqual(plan.constraints.coverage[1]);
      expect(plan.constraints.lengthTokens).toBeGreaterThan(0);
      expect(new Set(plan.reviewItemIds).size).toBe(plan.reviewItemIds.length);
      expect(new Set(plan.newItemIds).size).toBe(plan.newItemIds.length);
      for (const id of plan.newItemIds) expect(plan.reviewItemIds).not.toContain(id);
    }
    expect(seen.get('perception')!.seed.soundId).toMatch(/^sound:hi:/);
    expect(seen.get('retell')!.seed.previousActivityId).toBeTruthy();
    expect(seen.get('feedback')!.seed.errorIds!.length).toBeGreaterThan(0);
    expect(new Set(sim.plans.map((p) => p.id)).size).toBe(sim.plans.length); // ids are unique
  });
});

describe('robustness', () => {
  it('works from a bare LearnerState that was not produced by this engine', async () => {
    const s = setup('es');
    learnWords(s, 8, 4);
    const full = stateOf(s);
    const bare: LearnerState = {
      lang: full.lang,
      items: new Map(
        [...full.items].map(([id, item]) => [
          id,
          {
            itemId: item.itemId,
            kind: item.kind,
            lang: item.lang,
            source: item.source,
            stage: item.stage,
            introducedAt: item.introducedAt,
            encounters: item.encounters,
            recalls: item.recalls,
            lapses: item.lapses,
            lookups: item.lookups,
            lastSeenAt: item.lastSeenAt,
            stability: item.stability,
            difficulty: item.difficulty,
            dueAt: item.dueAt,
            b: item.b,
          },
        ]),
      ),
      abilities: full.abilities,
      fluency: full.fluency,
      strands: full.strands,
      week: full.week,
      errors: [],
      seenTasks: {},
      seenCulture: {},
      lastCheckpointAtStudyMs: 0,
      eventCount: full.eventCount,
    };
    const plan = await next(s, { state: bare });
    expect(ACTIVITY_KINDS).toContain(plan.kind);
    expect(engine.pKnown(bare, 'lex:es:w1|noun', 0.2, s.now)).toBeCloseTo(
      engine.pKnown(full, 'lex:es:w1|noun', 0.2, s.now),
      6,
    );
    expect(engine.learnerContext(bare, s.profile, s.packs.lexicon).lang).toBe('es');
  });
});
