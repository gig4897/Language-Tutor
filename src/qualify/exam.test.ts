import { describe, expect, it } from 'vitest';
import { ModelError } from '@/contracts/model';
import { assembleExam, buildExam, estimate } from './build';
import { regrade } from './regrade';
import { runExam, runPreparedExam, runQuickCheck, summarise } from './run';
import { createFixture, createOracle } from './testing';
import { ExamCancelled } from './types';
import type { ExamCheckpoint, ItemResult } from './types';
import { EXAM_VERSION, PAPER_SEED } from './version';

describe('exam assembly', () => {
  it('is reproducible: the same seed gives the same paper', async () => {
    const { bank, deps } = await createFixture();
    const a = assembleExam(bank, { size: 'quick' });
    const b = await buildExam('es', deps, { size: 'quick' });
    expect(a.items.map((i) => i.id)).toEqual(b.items.map((i) => i.id));
    expect(a.seed).toBe(PAPER_SEED); // a change of scoring (the version) must not reshuffle the paper
    expect(a.version).toBe(EXAM_VERSION);
  });

  it('a different seed gives a different paper of the same shape', async () => {
    const { bank } = await createFixture();
    const a = assembleExam(bank, { size: 'full', seed: 'one' });
    const b = assembleExam(bank, { size: 'full', seed: 'two' });
    expect(a.items.map((i) => i.id)).not.toEqual(b.items.map((i) => i.id));
    const shape = (e: typeof a) => e.items.map((i) => i.section).sort().join(',');
    expect(shape(a)).toBe(shape(b));
  });

  it('the quick check is small; the full exam is several times larger', async () => {
    const { bank } = await createFixture();
    const quick = estimate(assembleExam(bank, { size: 'quick' }));
    const full = estimate(assembleExam(bank, { size: 'full' }));
    expect(quick.items).toBeGreaterThanOrEqual(18);
    expect(quick.items).toBeLessThanOrEqual(25);
    expect(quick.calls).toBeLessThanOrEqual(30);
    expect(full.items).toBeGreaterThan(quick.items * 3);
  });

  it('spreads grammar drills over the four levels and never repeats an item', async () => {
    const { bank } = await createFixture();
    const exam = assembleExam(bank, { size: 'full' });
    const ids = exam.items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    const levels = new Set(exam.items.filter((i) => i.section === 'grammar').map((i) => i.level));
    expect(levels).toEqual(new Set(['A1', 'A2', 'B1', 'B2']));
  });

  it('keeps debrief errors out of the correction section', async () => {
    const { bank } = await createFixture();
    const exam = assembleExam(bank, { size: 'full' });
    expect(exam.items.filter((i) => i.section === 'debrief').length).toBeGreaterThan(0);
    expect(exam.items.filter((i) => i.section === 'correction').length).toBeGreaterThan(0);
  });

  it('can be limited to chosen sections', async () => {
    const { bank } = await createFixture();
    const exam = assembleExam(bank, { size: 'quick', sections: ['grammar', 'vocabulary'] });
    expect(new Set(exam.items.map((i) => i.section))).toEqual(new Set(['grammar', 'vocabulary']));
  });
});

describe('running an exam', () => {
  it('a model that answers from the key is rated good', async () => {
    const { bank, deps } = await createFixture();
    const result = await runExam(createOracle(bank), 'es', deps, { size: 'quick' });
    expect(result.complete).toBe(true);
    expect(result.examVersion).toBe(EXAM_VERSION);
    for (const id of ['structure', 'grammar', 'correction', 'vocabulary', 'constraint', 'conduct', 'debrief'] as const) {
      expect(result.sections[id]?.score, id).toBeGreaterThanOrEqual(0.95);
    }
    expect(result.sections.vision).toBeUndefined(); // no vision, no renderer: skipped, not failed
    expect(result.fitness.verdict).toBe('good');
    expect(result.fitness.score).toBeGreaterThan(0.95);
    expect(result.fitness.examVersion).toBe(EXAM_VERSION);
    expect(result.speed).not.toBeNull();
    expect(result.samples.map((s) => s.kind).sort()).toEqual(['roleplay', 'story', 'writing']);
  });

  it('a model that answers in English nonsense is rated poor, with notes that say why', async () => {
    const { bank, deps } = await createFixture();
    const result = await runExam(createOracle(bank, { mode: 'junk' }), 'es', deps, { size: 'quick' });
    expect(result.fitness.verdict).toBe('poor');
    expect(result.fitness.score).toBeLessThan(0.25);
    expect(result.sections.structure?.score).toBe(0);
    expect(result.sections.conduct?.score).toBe(0);
    expect(result.fitness.notes.join(' ')).toMatch(/cannot read/);
    expect(result.fitness.notes.join(' ')).toMatch(/grammar mistakes/);
  });

  it('runQuickCheck returns the fitness to store on the connection', async () => {
    const { bank, deps } = await createFixture();
    const fitness = await runQuickCheck(createOracle(bank), 'es', deps);
    expect(fitness.verdict).toBe('good');
    expect(Object.keys(fitness.sections)).toEqual(expect.arrayContaining(['structure', 'grammar', 'correction', 'vocabulary', 'constraint', 'conduct', 'debrief']));
    expect(fitness.checkedAt).toBeGreaterThan(0);
  });

  it('reports progress for every item', async () => {
    const { bank, deps } = await createFixture();
    const seen: number[] = [];
    const result = await runExam(createOracle(bank), 'es', deps, { size: 'quick', onProgress: (p) => seen.push(p.done) });
    expect(seen).toEqual(result.items.map((_, i) => i + 1));
  });

  it('can be cancelled, and resumed without repeating finished items', async () => {
    const { bank, deps } = await createFixture();
    const controller = new AbortController();
    const first = createOracle(bank, { onCall: (n) => (n === 9 ? controller.abort() : undefined) });
    let checkpoint: ExamCheckpoint | undefined;
    const cancelled = await runExam(first, 'es', deps, { size: 'quick', signal: controller.signal, onCheckpoint: (c) => (checkpoint = c) }).catch((e: unknown) => e);
    expect(cancelled).toBeInstanceOf(ExamCancelled);
    const saved = (cancelled as ExamCancelled).checkpoint;
    expect(saved.items.length).toBeGreaterThan(3);
    expect(saved.items.length).toBeLessThan(15);
    expect(checkpoint?.items.length).toBe(saved.items.length);

    const second = createOracle(bank);
    const result = await runExam(second, 'es', deps, { size: 'quick', resume: saved });
    expect(result.complete).toBe(true);
    expect(result.fitness.verdict).toBe('good');
    // Only the unfinished items were asked again.
    const fresh = createOracle(bank);
    await runExam(fresh, 'es', deps, { size: 'quick' });
    expect(second.calls.length).toBeLessThan(fresh.calls.length);
    expect(result.items.map((i) => i.id)).toEqual(assembleExam(bank, { size: 'quick' }).items.map((i) => i.id));
  });

  it('ignores a checkpoint from a different exam version or seed', async () => {
    const { bank, deps } = await createFixture();
    const stale: ExamCheckpoint = { version: 'older', lang: 'es', size: 'quick', seed: 'older', items: [{ id: 'grammar:es:1:point-1', section: 'grammar', score: 0, ms: 1 }] };
    const model = createOracle(bank);
    const result = await runExam(model, 'es', deps, { size: 'quick', resume: stale });
    expect(result.sections.grammar?.score).toBe(1);
  });

  it('stops on a connection problem instead of scoring it against the model', async () => {
    const { bank, deps } = await createFixture();
    const model = createOracle(bank, {
      onCall: (n) => {
        if (n === 4) throw new ModelError('auth', 'The key was rejected.');
      },
    });
    await expect(runExam(model, 'es', deps, { size: 'quick' })).rejects.toMatchObject({ code: 'auth' });
  });

  it('scores a model failure as zero for that item and carries on', async () => {
    const { bank, deps } = await createFixture();
    const model = createOracle(bank, {
      onCall: (n) => {
        if (n === 5) throw new ModelError('refused', 'The model declined.');
      },
    });
    const result = await runExam(model, 'es', deps, { size: 'quick' });
    expect(result.complete).toBe(true);
    const failed = result.items.filter((i) => i.error);
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ error: 'refused', score: 0 });
  });

  it('gives up after several unexplained failures in a row', async () => {
    const { bank, deps } = await createFixture();
    const model = createOracle(bank, {
      onCall: () => {
        throw new Error('socket hang up');
      },
    });
    await expect(runExam(model, 'es', deps, { size: 'quick' })).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('times an item out and scores it zero', async () => {
    const { bank, deps } = await createFixture();
    const exam = assembleExam(bank, { size: 'quick', sections: ['grammar'] });
    let n = 0;
    const model = createOracle(bank, {
      onCall: async (_n, o) => {
        if (++n !== 2) return;
        await new Promise((_, reject) => o.signal?.addEventListener('abort', () => reject(new ModelError('aborted', 'cancelled'))));
      },
    });
    const result = await runPreparedExam(model, exam, deps, { itemTimeoutMs: 30 });
    expect(result.items.filter((i) => i.error === 'timeout')).toHaveLength(1);
    expect(result.items.filter((i) => i.score === 1).length).toBe(exam.items.length - 1);
  });

  it('runs items concurrently when asked, with the same result', async () => {
    const { bank, deps } = await createFixture();
    const serial = await runExam(createOracle(bank), 'es', deps, { size: 'quick' });
    const parallel = await runExam(createOracle(bank), 'es', deps, { size: 'quick', concurrency: 4 });
    expect(parallel.items.map((i) => [i.id, i.score])).toEqual(serial.items.map((i) => [i.id, i.score]));
  });

  it('skips the vision section without a renderer and runs it with one', async () => {
    const { bank, deps } = await createFixture();
    const rendered: string[] = [];
    const withEyes = createOracle(bank, { vision: true });
    const result = await runExam(withEyes, 'es', { ...deps, renderText: async (text) => (rendered.push(text), 'data:image/png;base64,AAAA') }, { size: 'quick' });
    expect(rendered).toHaveLength(1);
    expect(result.sections.vision?.n).toBe(1);
    expect(result.sections.vision?.score).toBe(0); // the oracle read nothing
    expect(result.fitness.verdict).toBe('good'); // vision never moves the verdict
  });
});

describe('regrade', () => {
  it('re-applies current scoring to stored results without a model', async () => {
    const { deps } = await createFixture();
    const stored: ItemResult[] = [
      // A fragment that covers the gap: scored 0 by an older rule, right by the current one.
      { id: 'grammar:es:1:x', section: 'grammar', score: 0, ms: 1, detail: { sentence: 'Si ____ más tiempo, aprendería a tocar la guitarra.', expected: 'tuviera', reply: 'Si tuviera' } },
      // A stored reply may be clipped, so a grammar score is never lowered.
      { id: 'grammar:es:2:x', section: 'grammar', score: 1, ms: 1, detail: { sentence: 'Mi hija ____ ocho años.', expected: 'tiene', reply: 'Mi hija…' } },
      // One line where a story was asked for, and no new word used.
      { id: 'constraint:es:1:A1', section: 'constraint', score: 1, ms: 1, metrics: { coverage: 1, lengthRatio: 0.3, newUsed: 0 } },
      // The character repeats itself and misquotes a price.
      {
        id: 'conduct:es:market',
        section: 'conduct',
        score: 1,
        ms: 1,
        detail: {
          scene: 'market',
          turns: [
            { learner: 'Buenas tardes. ¿Cuánto cuesta los mangos?', reply: '¡Buenas tardes! Mangos, 45.', maxWords: 6 },
            { learner: 'How do you say "cheaper"?', reply: '¡Buenas tardes! Mangos, 45. ¡Qué tal, mi amigo!', maxWords: 30 },
            { learner: 'Sí.', reply: '¿Cuántos kilos quiere?', maxWords: 28 },
          ],
        },
      },
      { id: 'vocabulary:es:1', section: 'vocabulary', score: 1, ms: 1 },
    ];
    const again = regrade('es', stored, deps.tools);
    expect(again.map((i) => i.score)).toEqual([1, 1, expect.closeTo(0.3, 5), expect.closeTo((0.75 + 0 + 1) / 3, 5), 1]);
    expect(again[4]).toBe(stored[4]); // untouched items are returned as they were
  });
});

describe('summarise', () => {
  const item = (partial: Partial<ItemResult> & Pick<ItemResult, 'id' | 'section' | 'score'>): ItemResult => ({ ms: 1, ...partial });

  it('averages items per section and ignores skipped ones', () => {
    const { sections } = summarise([
      item({ id: 'grammar:1', section: 'grammar', score: 1 }),
      item({ id: 'grammar:2', section: 'grammar', score: 0 }),
      item({ id: 'vision:1', section: 'vision', score: 0, skipped: true }),
    ]);
    expect(sections.grammar).toMatchObject({ score: 0.5, n: 2 });
    expect(sections.vision).toBeUndefined();
  });

  it('counts every structured call towards structure, wherever it was made', () => {
    const { sections } = summarise([
      item({ id: 'structure:opening', section: 'structure', score: 1, structured: [{ schema: 'task_opening', ok: true, requests: 1 }] }),
      item({ id: 'constraint:1', section: 'constraint', score: 0.4, structured: [{ schema: 'text', ok: true, requests: 1 }, { schema: 'text_repair', ok: false, requests: 6 }] }),
      item({ id: 'debrief:1', section: 'debrief', score: 0, structured: [{ schema: 'debrief_analysis', ok: false, requests: 6 }] }),
    ]);
    // dedicated item 1, plus observations 1, 0, 0
    expect(sections.structure).toMatchObject({ score: 0.5, n: 4 });
    expect(sections.structure?.metrics.successRate).toBe(0.5);
    expect(sections.structure?.metrics.firstTryRate).toBe(0.5);
  });

  it('script = half purity over every generated text, half the script skills', () => {
    const { sections } = summarise([
      item({ id: 'write:hi:1', section: 'speed', score: 1, texts: [{ clean: true }] }),
      item({ id: 'conduct:hi:cafe', section: 'conduct', score: 1, texts: [{ clean: true }, { clean: false, offenders: ['ok'] }, { clean: true }] }),
      item({ id: 'script:hi:transcribe:1', section: 'script', score: 1 }),
      item({ id: 'script:hi:transcribe:2', section: 'script', score: 0 }),
    ]);
    expect(sections.script?.metrics).toMatchObject({ purity: 0.75, skill: 0.5, texts: 4 });
    expect(sections.script?.score).toBe(0.625);
    // Latin-script languages produce no observations and so have no script section.
    expect(summarise([item({ id: 'write:es:1', section: 'speed', score: 1, texts: [] })]).sections.script).toBeUndefined();
  });

  it('takes speed from the timed writing items', () => {
    const { sections, speed } = summarise([item({ id: 'write:es:1', section: 'speed', score: 1, metrics: { ttftMs: 400, wordsPerSec: 12, chunksPerSec: 20 } })]);
    expect(speed).toEqual({ ttftMs: 400, wordsPerSec: 12, chunksPerSec: 20 });
    expect(sections.speed?.score).toBe(1);
  });
});
