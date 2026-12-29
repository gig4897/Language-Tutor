import { describe, expect, it } from 'vitest';
import type { BoardCell, BoardModel, LangCode } from '@/contracts';
import { LANG_CODES } from '@/contracts/languages';
import { pendingBoard, SAMPLE_BOARD } from './fixtures';
import { boxOf, filterModels, picksEverywhere, picksFor, recommendationState, rowBox, sizeLabel, standingOf, subScores, viewCell } from './standing';

const T = SAMPLE_BOARD.thresholds;
const model = (id: string): BoardModel => SAMPLE_BOARD.models.find((entry) => entry.id === id)!;
const MISTRAL = 'mistralai/mistral-small-3.2-24b-instruct';
const cell = (patch: Partial<BoardCell>): BoardCell => ({ score: 90, verdict: 'good', recommended: false, ...patch });

describe('what a cell means', () => {
  it('reads the board’s own flags first, then the scores', () => {
    const standings = (id: string) => Object.fromEntries(LANG_CODES.map((lang) => [lang, viewCell(model(id), lang, T)?.standing ?? null]));
    expect(standings(MISTRAL)).toEqual({ es: 'recommended', fr: 'recommended', pt: 'recommended', hi: 'provisional', ar: 'beginners', zh: 'usable', bn: 'poor' });
    expect(standings('google/gemma-3-12b-it')).toEqual({ es: 'provisional', fr: 'provisional', pt: 'usable', zh: 'beginners', ar: 'poor', hi: 'fit', bn: null });
  });

  it('boxes only what is recommended (solid) or provisional (dashed)', () => {
    expect(boxOf('recommended')).toBe('solid');
    expect(boxOf('provisional')).toBe('dashed');
    for (const standing of ['beginners', 'fit', 'usable', 'poor'] as const) expect(boxOf(standing)).toBeNull();
  });

  it('never boxes an old or unfinished result, whatever its flags say', () => {
    expect(standingOf(cell({ recommended: true, stale: true }), T)).toBe('fit');
    expect(standingOf(cell({ provisional: true, stale: true, verdict: 'marginal', score: 86 }), T)).toBe('usable');
    expect(viewCell(model('google/gemma-3-12b-it'), 'hi', T)).toMatchObject({ standing: 'fit', box: null, stale: true });
  });

  it('says "beginners only" when the board’s own field says so — and the field wins over anything a note says', () => {
    expect(standingOf(cell({ verdict: 'good', score: 90, basic: 97, intermediate: 83, beginnersOnly: true }), T)).toBe('beginners');
    expect(standingOf(cell({ verdict: 'marginal', score: 88, beginnersOnly: true }), T)).toBe('beginners');
    // Said to be false: a note that reads otherwise is only a note.
    expect(standingOf(cell({ verdict: 'good', score: 91, beginnersOnly: false, notes: ['Fit for beginners only'] }), T)).toBe('fit');
    // A recommendation, an old result's flags and a poor verdict are read as before.
    expect(standingOf(cell({ verdict: 'good', score: 93, provisional: true, beginnersOnly: true }), T)).toBe('provisional');
    expect(standingOf(cell({ verdict: 'poor', score: 70, beginnersOnly: true }), T)).toBe('poor');
    expect(viewCell({ id: 'x', name: 'X', family: 'x', open: true, recommendedAll: false, results: { es: cell({ verdict: 'good', score: 90, beginnersOnly: true, stale: true }) } }, 'es', T)).toMatchObject({ standing: 'beginners', box: null, stale: true });
  });

  it('a board written before the field existed says it in its notes — never from a sum of our own, and never for a poor result', () => {
    expect(standingOf(cell({ verdict: 'good', score: 90, basic: 91, intermediate: 84, notes: ['Fit for beginners only: 84 on intermediate (B1–B2) material.'] }), T)).toBe('beginners');
    expect(standingOf(cell({ verdict: 'good', score: 90, notes: ['Fit for beginners only'] }), T)).toBe('beginners');
    // The same numbers without the board's word for it are what the verdict says, no more.
    expect(standingOf(cell({ verdict: 'marginal', score: 88, basic: 93, intermediate: 82 }), T)).toBe('usable');
    expect(standingOf(cell({ verdict: 'good', score: 91, basic: 83, intermediate: 98, notes: ['Beginner material: 83.'] }), T)).toBe('fit');
    expect(standingOf(cell({ verdict: 'good', score: 92, basic: 94, intermediate: 90 }), T)).toBe('fit');
    expect(standingOf(cell({ verdict: 'poor', score: 70, basic: 91, intermediate: 40, notes: ['Fit for beginners only'] }), T)).toBe('poor');
    expect(standingOf(cell({ verdict: 'marginal', score: 86 }), T)).toBe('usable');
  });

  it('lists the sub-scores in reading order, with the conversation by level', () => {
    expect(subScores(model(MISTRAL).results.es!).map((part) => part.label)).toEqual(['Beginner', 'Intermediate', 'Conversation', 'Conversation at A1', 'Conversation at A2', 'Conversation at B1', 'Conversation at B2']);
    expect(subScores(model(MISTRAL).results.hi!).map((part) => part.label)).toEqual(['Beginner', 'Intermediate']);
    expect(subScores(cell({}))).toEqual([]);
  });
});

describe('the box round a whole row', () => {
  it('is solid for a model recommended in every language, and for no other', () => {
    const boxed = SAMPLE_BOARD.models.filter((entry) => rowBox(entry, T) === 'solid').map((entry) => entry.id);
    expect(boxed).toEqual(['google/gemma-4-31b-it', 'anthropic/claude-sonnet-5.6']);
    expect(SAMPLE_BOARD.models.filter((entry) => entry.recommendedAll).map((entry) => entry.id)).toEqual(boxed);
    expect(rowBox(model(MISTRAL), T)).toBeNull();
    expect(rowBox(model('google/gemini-3.5-flash-lite'), T)).toBeNull(); // usable in Bengali
  });

  it('is dashed for a model that is boxed in all seven but not yet solidly in each', () => {
    const today = pendingBoard();
    const dashed = today.models.filter((entry) => rowBox(entry, today.thresholds) === 'dashed').map((entry) => entry.id);
    expect(dashed).toEqual(['google/gemma-4-31b-it', 'anthropic/claude-sonnet-5.6']);
    expect(today.models.some((entry) => rowBox(entry, today.thresholds) === 'solid')).toBe(false);
  });
});

describe('what we recommend', () => {
  it('per language: open models smallest first, then cloud models by name', () => {
    const names = (lang: LangCode) => {
      const picks = picksFor(SAMPLE_BOARD, lang);
      return { open: picks.open.map((pick) => `${pick.model.name} ${pick.view.box}`), cloud: picks.cloud.map((pick) => `${pick.model.name} ${pick.view.box}`) };
    };
    expect(names('es')).toEqual({
      open: ['Gemma 3 12B dashed', 'Mistral Small 3.2 24B solid', 'Gemma 4 31B solid'],
      cloud: ['Claude Sonnet 5.6 solid', 'Gemini 3.5 Flash-Lite solid'],
    });
    expect(names('hi')).toEqual({ open: ['Mistral Small 3.2 24B dashed', 'Gemma 4 31B solid'], cloud: ['Claude Sonnet 5.6 solid', 'Gemini 3.5 Flash-Lite dashed'] });
    expect(names('bn')).toEqual({ open: ['Gemma 4 31B solid'], cloud: ['Claude Sonnet 5.6 solid'] });
  });

  it('in every language: the row-boxed models, open ones first', () => {
    expect(picksEverywhere(SAMPLE_BOARD).map((pick) => `${pick.model.name} ${pick.box}`)).toEqual(['Gemma 4 31B solid', 'Claude Sonnet 5.6 solid']);
    expect(picksEverywhere(pendingBoard()).map((pick) => pick.box)).toEqual(['dashed', 'dashed']);
  });

  it('knows whether the recommendations are settled, mixed, provisional or absent', () => {
    expect(recommendationState(SAMPLE_BOARD)).toBe('mixed');
    expect(recommendationState(pendingBoard())).toBe('provisional');
    const settled = { ...SAMPLE_BOARD, models: SAMPLE_BOARD.models.filter((entry) => entry.recommendedAll) };
    expect(recommendationState(settled)).toBe('settled');
    const none = { ...SAMPLE_BOARD, models: SAMPLE_BOARD.models.filter((entry) => entry.id.includes('llama')) };
    expect(recommendationState(none)).toBe('none');
  });
});

describe('all results: filters and order', () => {
  const ids = (filter: Parameters<typeof filterModels>[1]) => filterModels(SAMPLE_BOARD, filter).map((entry) => entry.name);
  const all = { kind: 'all', lang: 'all', boxedOnly: false, sort: 'size' } as const;

  it('shows everything by default: by size, the smallest open model first, cloud models after', () => {
    expect(ids(all)).toEqual(['Llama 3.1 8B', 'Qwen 3.5 9B', 'Gemma 3 12B', 'Mistral Small 3.2 24B', 'Gemma 4 31B', 'Claude Sonnet 5.6', 'Gemini 3.5 Flash-Lite']);
    expect(ids({ ...all, sort: 'name' })).toEqual(['Claude Sonnet 5.6', 'Gemini 3.5 Flash-Lite', 'Gemma 3 12B', 'Gemma 4 31B', 'Llama 3.1 8B', 'Mistral Small 3.2 24B', 'Qwen 3.5 9B']);
  });

  it('filters by kind, and to the boxed models — for one language or for any', () => {
    expect(ids({ ...all, kind: 'cloud' })).toEqual(['Claude Sonnet 5.6', 'Gemini 3.5 Flash-Lite']);
    expect(ids({ ...all, kind: 'open' })).toHaveLength(5);
    expect(ids({ ...all, boxedOnly: true })).toEqual(['Gemma 3 12B', 'Mistral Small 3.2 24B', 'Gemma 4 31B', 'Claude Sonnet 5.6', 'Gemini 3.5 Flash-Lite']);
    expect(ids({ ...all, boxedOnly: true, lang: 'bn' })).toEqual(['Gemma 4 31B', 'Claude Sonnet 5.6']);
    expect(ids({ ...all, boxedOnly: true, lang: 'bn', kind: 'open' })).toEqual(['Gemma 4 31B']);
    // Choosing a language alone hides nothing: a model that did not sit it is still listed.
    expect(ids({ ...all, lang: 'bn' })).toHaveLength(7);
  });

  it('does not reorder the board it was given', () => {
    const before = SAMPLE_BOARD.models.map((entry) => entry.id);
    filterModels(SAMPLE_BOARD, { ...all, sort: 'name' });
    expect(SAMPLE_BOARD.models.map((entry) => entry.id)).toEqual(before);
  });

  it('labels sizes', () => {
    expect(sizeLabel(model('google/gemma-4-31b-it'))).toBe('31B');
    expect(sizeLabel({ ...model('google/gemma-4-31b-it'), paramsB: 0.8 })).toBe('0.8B');
    expect(sizeLabel(model('anthropic/claude-sonnet-5.6'))).toBeNull();
  });
});
