import { describe, expect, it, vi } from 'vitest';
import type { LearnEvent, LearnerState, NewEvent, TaskDebrief, Tutor } from '@/contracts';
import { createEngine } from '@/engine';
import { createSampleServices } from '../../services';
import { makePlan } from '../task/testing';
import { checkpointEvents, describeChange, enoughVocab, gradeOpenAnswer, previewRange, promptAsTask } from './scoring';
import type { ImitationAnswer, VocabAnswer } from './scoring';

const engine = createEngine({ timeZone: 'UTC' });
const NOW = Date.UTC(2026, 11, 27);
const state: LearnerState = engine.reduce('fr', [], [], NOW);
const plan = makePlan('checkpoint', 'fr', { strand: null });

/** 12 real words (every third unknown) and 4 invented ones, one of which is claimed. */
const vocab: VocabAnswer[] = [
  ...Array.from({ length: 12 }, (_, i) => ({ text: `mot${i}`, real: true, yes: i % 3 !== 2, rank: 100 + i * 200, itemId: `lex:fr:mot${i}|noun` })),
  ...Array.from({ length: 4 }, (_, i) => ({ text: `faux${i}`, real: false, yes: i === 0 })),
];
const evidence = (events: NewEvent[], skill: string) => events.filter((event) => event.type === 'ability.evidence' && event.skill === skill);

describe('checkpointEvents', () => {
  it('records vocabulary, imitation and the summary through record.checkpointFinished', () => {
    const imitation: ImitationAnswer[] = [
      { b: 1, score: 1, mode: 'spoken' },
      { b: 2, score: 0.5, mode: 'spoken' },
    ];
    const events = checkpointEvents({ plan, state, answers: { vocab, imitation }, ms: 170_000, completed: true, now: NOW });
    expect(evidence(events, 'reading')).toHaveLength(12);
    // Each real word carries its lexicon id, so the engine can read the answer as word-level evidence.
    expect(evidence(events, 'reading').map((event) => (event.type === 'ability.evidence' ? event.itemId : ''))).toEqual(vocab.filter((word) => word.real).map((word) => word.itemId));
    expect(evidence(events, 'listening')).toHaveLength(2);
    expect(evidence(events, 'speaking')).toHaveLength(2);
    expect(events.every((event) => event.type !== 'ability.evidence' || event.origin === 'checkpoint')).toBe(true);
    expect(events.at(-2)).toMatchObject({ type: 'activity.completed', kind: 'checkpoint', completed: true, ms: 170_000 });
    expect(events.at(-1)).toMatchObject({ type: 'checkpoint.completed', falseAlarmRate: 0.25, imitation: 0.75 });
  });

  it('counts a typed sentence for listening only', () => {
    const imitation: ImitationAnswer[] = [
      { b: 1, score: 1, mode: 'typed' },
      { b: 2, score: 0.4, mode: 'spoken' },
      { b: 3, score: 0, mode: 'typed' },
    ];
    const events = checkpointEvents({ plan, state, answers: { vocab, imitation }, ms: 1, completed: true });
    expect(evidence(events, 'listening').map((event) => (event.type === 'ability.evidence' ? event.b : 0))).toEqual([1, 2, 3]);
    // Only the sentence that was actually said aloud is evidence of speaking.
    expect(evidence(events, 'speaking').map((event) => (event.type === 'ability.evidence' ? [event.b, event.score] : 0))).toEqual([[2, 0.4]]);
  });

  it('needs enough answers to count as a checkpoint, and keeps what there is otherwise', () => {
    expect(enoughVocab(vocab)).toBe(true);
    expect(enoughVocab(vocab.slice(0, 5))).toBe(false);
    const events = checkpointEvents({ plan, state, answers: { vocab: vocab.slice(0, 5), imitation: [] }, ms: 20_000, completed: false });
    expect(events.map((event) => event.type)).toEqual(['activity.completed']);
    expect(events[0]).toMatchObject({ completed: false });
  });

  it('includes the graded open answer', () => {
    const production = { skill: 'speaking' as const, level: 1.4, confidence: 0.6, measures: { tokens: 20, lexicalDiversity: 3, lexicalSophistication: 1, errorsPer100: 5, wordsPerMinute: 80 } };
    const events = checkpointEvents({ plan, state, answers: { vocab, imitation: [], production }, ms: 1, completed: true });
    expect(events.find((event) => event.type === 'production.scored')).toMatchObject({ skill: 'speaking', level: 1.4, confidence: 0.6 });
  });
});

describe('gradeOpenAnswer', () => {
  const context = engine.learnerContext(state, engine.profile([]), []);
  const prompt = { text: 'Introduce yourself.', en: 'Introduce yourself.' };
  const graded = (overrides: Partial<TaskDebrief> = {}): TaskDebrief => ({ goalMet: true, errors: [], level: 1.6, confidence: 0.8, wentWell: '', measures: { tokens: 10, lexicalDiversity: 2, lexicalSophistication: 1, errorsPer100: 0, wordsPerMinute: 5 }, ...overrides });

  it('asks the tutor to grade the answer as a one-turn exchange', async () => {
    const debrief = vi.fn<Tutor['debrief']>(async () => graded());
    const tutor = { ...createSampleServices().tutor, debrief };
    const result = await gradeOpenAnswer({ tutor, lang: 'fr', prompt, answer: { text: "Je m'appelle Sam et j'habite à Londres", via: 'spoke', speech: { durationMs: 6000, pauseRatio: 0.3 } }, state, context });
    const input = debrief.mock.calls[0]?.[0];
    // Speaking time and pauses go to the tutor, whose measures are then used as they are.
    expect(input).toMatchObject({ spoken: true, timing: { durationMs: 6000, pauseRatio: 0.3 }, history: [{ role: 'assistant', content: 'Introduce yourself.' }, { role: 'user', content: "Je m'appelle Sam et j'habite à Londres" }] });
    expect(input?.task.scenario.goal).toBe('Introduce yourself.');
    expect(result).toEqual({ skill: 'speaking', level: 1.6, confidence: 0.8, measures: graded().measures });
  });

  it('passes no speaking time for a typed answer, and returns nothing when it was not really graded', async () => {
    const debrief = vi.fn<Tutor['debrief']>(async () => graded());
    const tutor = { ...createSampleServices().tutor, debrief };
    const typed = await gradeOpenAnswer({ tutor, lang: 'fr', prompt, answer: { text: 'Je suis Sam', via: 'typed' }, state, context });
    expect(typed?.skill).toBe('writing');
    expect(debrief.mock.calls[0]?.[0].spoken).toBe(false);
    expect(debrief.mock.calls[0]?.[0].timing).toBeUndefined();

    // No model: the tutor returns the learner's own level with no confidence — not a grade.
    const ungraded = { ...createSampleServices().tutor, debrief: vi.fn<Tutor['debrief']>(async () => graded({ confidence: 0 })) };
    expect(await gradeOpenAnswer({ tutor: ungraded, lang: 'fr', prompt, answer: { text: 'Je suis Sam', via: 'typed' }, state, context })).toBeUndefined();
  });

  it('builds a schema-valid stand-in task', () => {
    const task = promptAsTask('fr', prompt, 2.4);
    expect(task.scenario).toMatchObject({ id: 'task:fr:checkpoint-prompt', cefr: 'A2' });
    expect(task.opening.text).toBe('Introduce yourself.');
    expect(promptAsTask('fr', prompt, 0).scenario.cefr).toBe('A1');
    expect(promptAsTask('fr', prompt, 9).scenario.cefr).toBe('C2');
  });
});

describe('previewRange', () => {
  it('replays the log with the new events, without appending anything', async () => {
    const services = createSampleServices();
    const seen: LearnEvent[][] = [];
    const reduce = vi.fn((lang: 'fr', events: LearnEvent[]) => {
      seen.push(events);
      const base = engine.reduce(lang, [], [], NOW);
      return { ...base, fluency: { ...base.fluency, score: 120, lo: 100, hi: 140 } };
    });
    const added = checkpointEvents({ plan, state, answers: { vocab, imitation: [] }, ms: 1, completed: true, now: NOW });
    const range = await previewRange({ engine: { ...services.engine, reduce: reduce as never }, events: services.events, content: services.content }, 'fr', added, NOW);
    expect(range).toEqual({ score: 120, lo: 100, hi: 140 });
    expect(seen[0]).toHaveLength(added.length);
    expect(seen[0]?.every((event) => typeof event.id === 'string' && event.v === 1)).toBe(true);
    expect(await services.events.count()).toBe(0);
  });

  it('returns null rather than a guess when it cannot be worked out', async () => {
    const services = createSampleServices();
    const broken = { ...services.engine, reduce: () => { throw new Error('nope'); } };
    expect(await previewRange({ engine: broken, events: services.events, content: services.content }, 'fr', [], NOW)).toBeNull();
  });

  it('narrows the real engine’s band with real checkpoint evidence', async () => {
    const services = createSampleServices();
    const placed = engine.placementEvents({ lang: 'fr', selfReport: 'A2' }).map((event, i) => ({ ...event, id: `p${i}`, ts: NOW - 1000 + i, device: 't', v: 1 }) as LearnEvent);
    const before = engine.reduce('fr', placed, [], NOW);
    const events = { ...services.events, all: async () => placed };
    // A whole checkpoint: 24 words across the frequency bands, 8 invented ones (none claimed), 6 sentences.
    const words: VocabAnswer[] = [...Array.from({ length: 24 }, (_, i) => ({ text: `mot${i}`, real: true, yes: i < 16, rank: 50 + i * 200 })), ...Array.from({ length: 8 }, (_, i) => ({ text: `faux${i}`, real: false, yes: false }))];
    const sentences: ImitationAnswer[] = Array.from({ length: 6 }, (_, i) => ({ b: 1 + i * 0.3, score: 0.7, mode: 'spoken' as const }));
    const added = checkpointEvents({ plan, state: before, answers: { vocab: words, imitation: sentences }, ms: 170_000, completed: true, now: NOW });
    const after = await previewRange({ engine, events, content: services.content }, 'fr', added, NOW);
    expect(after).not.toBeNull();
    expect((after?.hi ?? 0) - (after?.lo ?? 0)).toBeLessThan(before.fluency.hi - before.fluency.lo - 5);
    expect(describeChange(before.fluency, after)).toBe('sharper');

    // Thin evidence does not narrow the band, and the screen must not claim that it did.
    const thin = checkpointEvents({ plan, state: before, answers: { vocab, imitation: [{ b: 2, score: 0.8, mode: 'spoken' }] }, ms: 60_000, completed: true, now: NOW });
    expect(describeChange(before.fluency, await previewRange({ engine, events, content: services.content }, 'fr', thin, NOW))).not.toBe('sharper');
  });
});

describe('describeChange', () => {
  const before = { score: 200, lo: 170, hi: 230 };
  it('says "sharper" only when the band really narrowed', () => {
    expect(describeChange(before, { score: 204, lo: 185, hi: 222 })).toBe('sharper');
    expect(describeChange(before, { score: 215, lo: 185, hi: 245 })).toBe('updated');
    expect(describeChange(before, { score: 200, lo: 170, hi: 230 })).toBe('unchanged');
    expect(describeChange(before, null)).toBe('unchanged');
  });
});
