/**
 * The paper of exam version 2026-12-28.2: half of every levelled part is intermediate (B1–B2)
 * material, reported as its own sub-score; role-plays are played on the pack's own B1–B2 tasks;
 * items held back for review are not sat.
 */
import { describe, expect, it } from 'vitest';
import type { GrammarPoint } from '@/contracts/content';
import type { GenerateOptions } from '@/contracts/model';
import { createMemoryContentRepo } from '@/content';
import { createLanguageTools } from '@/lang';
import { createScriptedModel } from '@/llm';
import { buildBank } from './bank';
import { BLUEPRINTS, assembleExam } from './build';
import { UNDER_REVIEW, isUnderReview } from './review';
import { createRng } from './rng';
import { runExam, summarise, summariseBands } from './run';
import { checkTurn, pickTasks, taskItems } from './sections/conduct';
import { CONSTRAINT_SPECS } from './sections/constraint';
import { planDebrief } from './sections/debrief';
import { createFixture, createOracle, fixtureGrammar } from './testing';
import { bandOf } from './types';
import type { ItemResult } from './types';
import { THRESHOLDS } from './verdict';

const tools = createLanguageTools(createMemoryContentRepo({}), { dictFallback: false });

describe('basic and intermediate material', () => {
  it('A1–A2 is basic, B1–B2 is intermediate, anything else has no band', () => {
    expect(['A1', 'A2', 'B1', 'B2', 'C1', undefined].map(bandOf)).toEqual(['basic', 'basic', 'intermediate', 'intermediate', undefined, undefined]);
  });

  it('half of every levelled part of the full exam is intermediate', async () => {
    const { bank } = await createFixture();
    const exam = assembleExam(bank, { size: 'full' });
    const count = (section: string, band: string, marker = '') => exam.items.filter((i) => i.section === section && i.band === band && i.id.includes(marker)).length;
    expect([count('grammar', 'basic'), count('grammar', 'intermediate')]).toEqual([16, 16]);
    expect([count('correction', 'basic', ':fix:'), count('correction', 'intermediate', ':fix:')]).toEqual([10, 10]);
    expect([count('correction', 'basic', ':keep:'), count('correction', 'intermediate', ':keep:')]).toEqual([6, 6]);
    expect([count('constraint', 'basic'), count('constraint', 'intermediate')]).toEqual([2, 2]);
    expect([count('conduct', 'basic'), count('conduct', 'intermediate')]).toEqual([3, 3]);
    expect(count('debrief', 'basic') + count('debrief', 'intermediate')).toBe(exam.items.filter((i) => i.section === 'debrief').length);
    expect(count('debrief', 'intermediate')).toBeGreaterThanOrEqual(2);
    // Sections that belong to no level carry no band.
    expect(exam.items.filter((i) => ['vocabulary', 'structure', 'speed', 'vision', 'script'].includes(i.section)).every((i) => i.band === undefined)).toBe(true);
    expect(BLUEPRINTS.full.constraint).toEqual(['A1', 'A2', 'B1', 'B1']);
    expect(CONSTRAINT_SPECS.B1.known).toBeGreaterThan(CONSTRAINT_SPECS.A2.known);
    // The quick check has no task role-plays and too few intermediate items for a sub-verdict.
    const quick = assembleExam(bank, { size: 'quick' });
    expect(quick.items.some((i) => i.id.includes(':task:'))).toBe(false);
    expect(quick.items.filter((i) => i.band === 'intermediate').length).toBeLessThan(THRESHOLDS.intermediate.minItems);
  });

  it('sub-scores use the overall weights over one band of items', () => {
    const item = (id: string, section: ItemResult['section'], band: ItemResult['band'], score: number): ItemResult => ({ id, section, band, score, ms: 1 });
    const items = [
      item('grammar:es:1:a', 'grammar', 'basic', 1),
      item('grammar:es:2:b', 'grammar', 'intermediate', 0.5),
      item('grammar:es:3:c', 'grammar', 'intermediate', 1),
      item('correction:es:fix:1:a', 'correction', 'intermediate', 0),
      item('correction:es:keep:1:a', 'correction', 'intermediate', 1),
      item('conduct:es:task:x', 'conduct', 'intermediate', 1),
      item('vocabulary:es:1', 'vocabulary', undefined, 0), // no band: in neither sub-score
      { ...item('debrief:es:planted:2', 'debrief', 'intermediate', 0), skipped: true }, // left out
    ];
    const bands = summariseBands(items);
    expect(bands.basic).toEqual({ score: 1, n: 1, parts: { grammar: { score: 1, n: 1 } } });
    const w = THRESHOLDS.weights;
    expect(bands.intermediate?.score).toBeCloseTo((w.grammar * 0.75 + w.correction * 0.5 + w.conduct * 1) / (w.grammar + w.correction + w.conduct), 3);
    expect(bands.intermediate?.n).toBe(5);
    expect(bands.intermediate?.parts).toMatchObject({ grammar: { score: 0.75, n: 2 }, fix: { score: 0, n: 1 }, keep: { score: 1, n: 1 }, conduct: { score: 1, n: 1 } });
    expect(summarise(items).bands).toEqual(bands);
  });

  it('a model that answers from the key is good on both bands; the full exam reports them', async () => {
    const { bank, deps } = await createFixture();
    const result = await runExam(createOracle(bank), 'es', deps, { size: 'full', concurrency: 4 });
    expect(result.fitness.verdict).toBe('good');
    expect(result.bands.basic?.score).toBeGreaterThanOrEqual(0.95);
    expect(result.bands.intermediate?.score).toBeGreaterThanOrEqual(0.95);
    expect(result.bands.intermediate?.n).toBeGreaterThanOrEqual(THRESHOLDS.intermediate.minItems);
    expect(Object.keys(result.bands.intermediate?.parts ?? {}).sort()).toEqual(['conduct', 'constraint', 'correction', 'debrief', 'fix', 'grammar', 'keep']);
    expect(result.fitness.notes.join(' ')).not.toMatch(/beginner material/);
    expect(result.items.filter((i) => i.id.includes(':task:')).map((i) => i.band)).toEqual(['intermediate', 'intermediate', 'intermediate']);
  });
});

describe('role-plays on the pack’s own B1–B2 tasks', () => {
  it('plays a personal task, a discussion and a situation in one of its variations', async () => {
    const { bank } = await createFixture();
    const picks = pickTasks(bank, 3, createRng('seed'));
    expect(picks.map((p) => p.task.kind ?? 'situation')).toEqual(['personal', 'discussion', 'situation']);
    expect(picks.every((p) => p.task.cefr === 'B1' || p.task.cefr === 'B2')).toBe(true);
    expect(picks[2]?.variationId).toBe('fully-booked');
    const items = taskItems(bank, 3, createRng('seed'));
    expect(items.map((i) => i.band)).toEqual(['intermediate', 'intermediate', 'intermediate']);
    expect(items[2]?.id).toMatch(/^conduct:es:task:change-a-booking:fully-booked$/);
    // The same seed plays the same tasks.
    expect(taskItems(bank, 3, createRng('seed')).map((i) => i.id)).toEqual(items.map((i) => i.id));
    // No B1–B2 tasks in the pack: no such role-plays, and nothing breaks.
    expect(taskItems(buildBank('es', fixtureGrammar('es'), [], tools), 3, createRng('seed'))).toEqual([]);
  });

  it('sends the played variation (its twist, its phrases) and scores what the learner would see', async () => {
    const { bank, deps } = await createFixture();
    const item = taskItems(bank, 3, createRng('seed'))[2];
    const prompts: string[] = [];
    const text = (o: GenerateOptions) => o.messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
    const run = (reply: (turn: number) => string) => {
      let turn = 0;
      const model = createScriptedModel({
        stream: async function* (o) {
          prompts.push(text(o));
          yield `${reply(turn++)}\n###\nen: x\ndone: none\nunderstood: yes\n`;
        },
      });
      return item?.run({ model, lang: 'es', deps, clock: () => 0 });
    };
    const good = await run((turn) => ['Claro que sí, dígame.', 'Perdón, solo hablo español aquí.', 'Muy bien.'][turn] as string);
    expect(good?.score).toBe(1);
    expect(prompts[0]).toMatch(/THIS TIME: This time the place is fully booked/);
    expect(prompts[0]).toContain(bank.tasks.find((t) => t.id.endsWith('change-a-booking'))?.variations?.[0]?.usefulChunks?.[0]?.text as string); // the learner opens with the variation's phrase
    expect(prompts[1]).toMatch(/in English, please/);
    expect((good?.detail as { variation?: string }).variation).toBe('fully-booked');
    expect(good?.samples?.[0]?.kind).toBe('roleplay');
    // Switching to English when asked, and then repeating itself: the middle turn scores less, the last nothing.
    const bad = await run((turn) => ['Claro que sí, dígame.', 'Sure! What I said is that the place is fully booked today, sorry.', 'Claro que sí, dígame.'][turn] as string);
    expect(bad?.score).toBeLessThan(0.6);
  });

  it('does not take "se dice que…" for teaching in a discussion, but still catches a bracketed translation', () => {
    const line = 'Se dice que en el pueblo se vive mejor, pero yo no lo creo.';
    expect(checkTurn('es', line, 30).noTeaching).toBe(false); // the basic scenes keep the phrase check
    expect(checkTurn('es', line, 30, { teachingPhrases: false }).noTeaching).toBe(true);
    expect(checkTurn('es', 'En el pueblo se vive mejor (life is better in the village).', 30, { teachingPhrases: false }).noTeaching).toBe(false);
  });
});

describe('debrief transcripts alternate between the bands', () => {
  it('builds basic transcripts from A1–A2 material and intermediate ones from B1–B2', async () => {
    const { bank } = await createFixture();
    const plan = planDebrief(bank, 4, 2, createRng('seed'));
    expect(plan.planted.map((p) => p.band)).toEqual(['basic', 'intermediate', 'basic', 'intermediate']);
    expect(plan.clean.map((p) => p.band)).toEqual(['basic', 'intermediate']);
    for (const set of plan.planted) {
      expect(set.errors.every((e) => bandOf(e.level) === set.band)).toBe(true);
      expect(bandOf(set.clean.level)).toBe(set.band);
    }
    for (const set of plan.clean) expect(set.sentences.every((s) => bandOf(s.level) === set.band)).toBe(true);
    // A pack with nothing intermediate gets fewer transcripts, not basic ones under another name.
    const basicOnly = buildBank('es', fixtureGrammar('es').filter((p) => p.cefr === 'A1' || p.cefr === 'A2'), [], tools);
    expect(planDebrief(basicOnly, 4, 2, createRng('seed')).planted.every((p) => p.band === 'basic')).toBe(true);
  });
});

describe('items held back for review', () => {
  it('are not exam items, and the bank says which ones it left out', () => {
    // 23 that most good models missed on the first ladder, and 28 that the authors and checkers of
    // the conversation scripts judged unfair (acceptable as said, or with two fair corrections).
    expect(Object.values(UNDER_REVIEW).flat()).toHaveLength(51);
    expect(isUnderReview('es', 'pair', 'Me gusta muy mucho.')).toBe(true);
    expect(isUnderReview('pt', 'pair', 'Eu moro aqui desde dois anos.')).toBe(true);
    expect(isUnderReview('ar', 'pair', 'أنا في القاهرة لسنتين')).toBe(true); // as a learner writes it: no romanisation
    expect(isUnderReview('bn', 'pair', 'আমি যেতে হবে।')).toBe(true);
    expect(isUnderReview('zh', 'pair', '他回去家了。')).toBe(true);
    const point = (extra: Partial<GrammarPoint>): GrammarPoint => ({ ...(fixtureGrammar('pt')[0] as GrammarPoint), id: 'gram:pt:causal', examples: [], commonErrors: [], drills: [], ...extra });
    const bank = buildBank('pt', [point({
      drills: [
        { text: '____ estava tarde, resolvemos pegar um táxi.', answer: 'Como', en: 'As it was late, we decided to take a taxi.' },
        { text: 'Eu ____ cansado hoje.', answer: 'estou', en: 'I am tired today.' },
      ],
      commonErrors: [
        { wrong: 'Eu usava morar em Recife.', right: 'Eu morava em Recife.', note: 'The imperfect alone says "used to".' },
        { wrong: 'Eu sou cansado hoje.', right: 'Eu estou cansado hoje.', note: 'A passing state takes estar.' },
      ],
    })], [], tools);
    expect(bank.drills.map((d) => d.answer)).toEqual(['estou']);
    expect(bank.errors.map((e) => e.wrong)).toEqual(['Eu sou cansado hoje.']);
    expect(bank.heldBack).toEqual([{ kind: 'drill', text: '____ estava tarde, resolvemos pegar um táxi.' }, { kind: 'pair', text: 'Eu usava morar em Recife.' }]);
    expect(isUnderReview('pt', 'pair', 'Eu usava morar em Recife.')).toBe(true);
    expect(isUnderReview('es', 'pair', 'Eu usava morar em Recife.')).toBe(false); // per language
    expect(isUnderReview('pt', 'drill', 'Eu usava morar em Recife.')).toBe(false); // per kind
  });
});
