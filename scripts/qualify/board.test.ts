import { describe, expect, it } from 'vitest';
import { LANG_CODES } from '../../src/contracts/languages';
import { BOARD_LEVELS, MODEL_BOARD_PATH, zModelBoard } from '../../src/contracts/model-board';
import { EXAM_VERSION, LIVE_PROMPTS_EDITION, THRESHOLDS } from '../../src/qualify';
import { BOARD_FILE, BOARD_RULES, boardIdOf, buildBoard, hardwareFor, talkOf, viewOf } from './board';
import { loadPrevious, loadResults } from './report';
import type { LangResult, ModelResultFile } from './report';

const band = (score: number) => ({ score, n: 40, parts: {} });
const talk = (score: number, read: boolean, levels: Partial<Record<(typeof BOARD_LEVELS)[number], number>> = { A1: score, A2: score, B1: score, B2: score }): NonNullable<LangResult['conversation']> => ({
  version: 'c1', score, byLevel: levels, read, n: 8, complete: true, lines: 50, readLines: read ? 50 : 0, readers: read ? ['ana'] : [], disagreements: 0, parts: { conduct: score, goals: score, debrief: score }, auto: { score, byLevel: levels },
});
const result = (total: number, basic: number, intermediate: number, extra: Partial<LangResult> = {}): LangResult => ({
  livePrompts: LIVE_PROMPTS_EDITION,
  size: 'full', date: '2026-12-29T10:00:00.000Z', examVersion: EXAM_VERSION, promptsVersion: 'p1', seed: 's', contentFingerprint: 'aaa',
  sections: Object.fromEntries(['structure', 'grammar', 'correction', 'vocabulary', 'constraint', 'conduct', 'debrief'].map((id) => [id, { score: total, n: 8, metrics: {} }])),
  bands: { basic: band(basic), intermediate: band(intermediate) },
  speed: null, durationMs: 1000, usage: { requests: 1, promptTokens: 1, completionTokens: 1, reasoningTokens: 0 }, items: [], samples: [], ...extra,
});
const model = (id: string, languages: ModelResultFile['languages'], extra: Partial<ModelResultFile> = {}): ModelResultFile => ({
  slug: `openrouter-${id.replace(/[^a-z0-9.]+/g, '-')}${extra.variant ? `--${extra.variant.replace(/\s+/g, '-')}` : ''}`, model: id, endpoint: 'openrouter', label: id, languages, updatedAt: '2026-12-29T10:00:00.000Z', ...extra,
});
const everywhere = (make: () => LangResult) => Object.fromEntries(LANG_CODES.map((lang) => [lang, make()]));

describe('the board for the website, from the published results', () => {
  const files = loadResults();
  const previous = loadPrevious();
  const board = buildBoard(files, previous?.files ?? [], new Date('2026-12-29T12:00:00Z'));

  it('fits the contract, and is written where the app fetches it', () => {
    expect(zModelBoard.safeParse(board).success).toBe(true);
    expect(BOARD_FILE.endsWith(`public${MODEL_BOARD_PATH}`)).toBe(true);
    expect(board).toMatchObject({ examVersion: EXAM_VERSION, generatedAt: '2026-12-29T12:00:00.000Z', thresholds: { fit: 90, usable: 85 } });
    expect(board.rules).toEqual(BOARD_RULES);
    expect(board.rules.join(' ')).toMatch(/85 or more in conversation at each of A1, A2, B1, B2/);
  });

  it('lists every model that has a result and hides none', () => {
    const withResult = files.filter((file) => LANG_CODES.some((lang) => viewOf(lang, file.languages[lang])));
    for (const file of withResult) expect(board.models.some((m) => m.id === boardIdOf(file)), file.slug).toBe(true);
    expect(new Set(board.models.map((m) => m.id)).size).toBe(board.models.length);
    // models that could not be run again are there too, marked stale and never boxed
    const stale = board.models.filter((m) => Object.values(m.results).every((cell) => cell?.stale));
    if (previous?.files.some((file) => !files.some((f) => f.slug === file.slug))) expect(stale.length).toBeGreaterThan(0);
    for (const m of stale) {
      for (const cell of Object.values(m.results)) {
        expect(cell).toMatchObject({ recommended: false, stale: true });
        expect(cell?.notes?.[0]).toMatch(/earlier exam paper|short check/);
        expect(cell?.provisional).toBeUndefined();
      }
    }
  });

  it('draws a box exactly where the rule says, and none solid while the conversations are unread', () => {
    const sat = files.some((file) => LANG_CODES.some((lang) => talkOf(file.languages[lang])));
    expect(board.conversationPending).toBe(sat ? undefined : true);
    for (const m of board.models) {
      for (const [lang, cell] of Object.entries(m.results)) {
        if (!cell) continue;
        expect(cell.recommended && cell.provisional, `${m.id} ${lang}`).toBeFalsy();
        if (cell.recommended) expect(cell.conversation?.read, `${m.id} ${lang}`).toBe(true);
        if (cell.recommended || cell.provisional) {
          expect(cell.verdict, `${m.id} ${lang}`).toBe('good');
          expect(cell.basic ?? 0, `${m.id} ${lang}`).toBeGreaterThanOrEqual(85);
          expect(cell.intermediate ?? 0, `${m.id} ${lang}`).toBeGreaterThanOrEqual(85);
        }
        // a fit cell without a box says why
        if (cell.verdict === 'good' && !cell.stale && !cell.recommended && !cell.provisional) expect(cell.notes?.length, `${m.id} ${lang}`).toBeGreaterThan(0);
      }
      expect(m.recommendedAll).toBe(LANG_CODES.every((lang) => m.results[lang]?.recommended === true));
      if (m.open && m.paramsB) expect(m.hardware, m.id).toBeTruthy();
      if (!m.open) expect(m.hardware, m.id).toBeUndefined();
    }
    if (!sat) expect(board.models.some((m) => Object.values(m.results).some((cell) => cell?.recommended))).toBe(false);
  });
});

describe('the board, on made-up results', () => {
  it('recommends everywhere only a model that is recommended in all seven', () => {
    const board = buildBoard([
      model('google/gemma-4-31b-it', everywhere(() => result(0.95, 0.96, 0.93, { conversation: talk(0.94, true) }))),
      model('google/gemma-4-26b-a4b-it', { ...everywhere(() => result(0.95, 0.96, 0.93, { conversation: talk(0.94, true) })), bn: result(0.95, 0.96, 0.93, { conversation: talk(0.92, true, { A1: 0.99, A2: 0.99, B1: 0.9, B2: 0.8 }) }) }, { variant: 'reasoning off' }),
      model('anthropic/claude-haiku-5.5', { fr: result(0.96, 0.97, 0.95, { conversation: talk(0.95, false) }), es: result(0.96, 0.97, 0.95) }),
    ]);
    expect(board.conversationPending).toBeUndefined();
    const [g26, g31, haiku] = board.models; // open models by size, then closed ones
    expect(g31).toMatchObject({ id: 'google/gemma-4-31b-it', name: 'Gemma 4 31B', family: 'Gemma', open: true, paramsB: 31, hardware: 'A graphics card with 24 GB, or a Mac with 32–48 GB', recommendedAll: true });
    expect(g31?.results.zh).toEqual({ score: 95, verdict: 'good', basic: 96, intermediate: 93, conversation: { score: 94, byLevel: { A1: 94, A2: 94, B1: 94, B2: 94 }, read: true }, recommended: true });
    // the same model run a second way is its own row, with its own id
    expect(g26).toMatchObject({ id: 'google/gemma-4-26b-a4b-it#reasoning-off', name: 'Gemma 4 26B (A4B) (reasoning off)', recommendedAll: false });
    expect(g26?.note).toMatch(/run with reasoning off/);
    expect(g26?.results.fr?.recommended).toBe(true);
    expect(g26?.results.bn).toMatchObject({ verdict: 'good', recommended: false, notes: ['Conversation at B2: 80.'] });
    expect(g26?.results.bn?.provisional).toBeUndefined();
    // sat but unread: provisional, with the reason; not sat: no box at all, however good the paper
    expect(haiku?.results.fr).toMatchObject({ recommended: false, provisional: true, conversation: { read: false }, notes: ['Conversation test sat; its lines have not been read yet.'] });
    expect(haiku?.results.es).toMatchObject({ verdict: 'good', recommended: false, notes: ['It has not sat the conversation test.'] });
    expect(haiku?.results.es?.provisional).toBeUndefined();
    expect(haiku?.results.es?.conversation).toBeUndefined();
    expect(haiku).toMatchObject({ open: false, recommendedAll: false });
    expect(haiku?.hardware).toBeUndefined();
  });

  it('holds a fit paper back when the conversation test is not passed, and never boxes an old or short result', () => {
    const board = buildBoard(
      [model('google/gemma-3-27b-it', { fr: result(0.95, 0.95, 0.95, { conversation: talk(0.87, true) }), es: result(0.95, 0.95, 0.95, { conversation: talk(0.7, true) }), pt: result(0.92, 0.99, 0.84), zh: { ...result(0.95, 0.95, 0.95), size: 'quick' } })],
      [model('qwen/qwen3.5-9b', { es: { ...result(0.99, 0.99, 0.99), examVersion: '2026-12-28.1' } })],
    );
    const cells = board.models[0]?.results;
    expect(cells?.fr).toMatchObject({ verdict: 'marginal', recommended: false, notes: ['Held back by the conversation test (87).', 'Conversation: 87.'] });
    expect(cells?.es).toMatchObject({ verdict: 'poor', recommended: false });
    expect(cells?.pt).toMatchObject({ verdict: 'good', recommended: false, notes: ['Fit for beginners only: 84 on intermediate (B1–B2) material.', 'It has not sat the conversation test.'] });
    expect(cells?.pt?.provisional).toBeUndefined();
    expect(cells?.zh).toMatchObject({ stale: true, recommended: false, notes: ['From the short check, not the full exam.'] });
    expect(board.models[1]).toMatchObject({ id: 'qwen/qwen3.5-9b', recommendedAll: false });
    expect(board.models[1]?.results.es).toMatchObject({ score: 99, verdict: 'good', stale: true, recommended: false });
  });

  it('sets aside a conversation test sat with an earlier edition of the tutor\'s instructions', () => {
    const old = result(0.95, 0.96, 0.93, { conversation: talk(0.97, true), livePrompts: LIVE_PROMPTS_EDITION - 1 });
    const cell = buildBoard([model('google/gemma-4-31b-it', { fr: old, es: { ...old, livePrompts: undefined } })]).models[0]?.results;
    for (const lang of ['fr', 'es'] as const) {
      expect(cell?.[lang]).toMatchObject({ verdict: 'good', recommended: false, notes: [expect.stringMatching(/earlier version of the tutor's instructions, so they are not counted/)] });
      expect(cell?.[lang]?.conversation).toBeUndefined();
    }
  });

  it('says in plain words what it takes to run an open model', () => {
    expect(hardwareFor(undefined)).toBeUndefined();
    expect(hardwareFor(4)).toMatch(/8 GB of memory/);
    expect(hardwareFor(12.2)).toMatch(/12 GB/);
    expect(hardwareFor(27)).toMatch(/24 GB/);
    expect(hardwareFor(422)).toMatch(/server/i);
    expect(THRESHOLDS.conversation.level).toBe(0.85);
  });
});
