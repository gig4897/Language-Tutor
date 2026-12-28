import { describe, expect, it } from 'vitest';
import type { ChatMessage, TaskContent, TutorModel } from '@/contracts';
import {
  analyticLevel,
  evidenceCeiling,
  FULL_SAMPLE_TOKENS,
  holisticLevel,
  honestPraise,
  parseCefr,
  SINGLE_PASS_CONFIDENCE,
} from './debrief';
import { createTutor, MAX_DEBRIEF_ERRORS, measureProduction } from './index';
import {
  FakeModel,
  fakeContent,
  fakeEngine,
  fakeTools,
  makeContext,
  makePlan,
  makeState,
} from './testing/fakes';
import { ES_LEXICON, ES_PACKS, ES_TASK } from './testing/fixtures';

const state = makeState('es');
const context = makeContext('es', {
  level: 1.4,
  cefrLabel: 'A1',
  grammarSeen: ['gram:es:ser-vs-estar'],
});
const tools = fakeTools(ES_LEXICON);

function setup(model: TutorModel | null) {
  return createTutor(
    { model, content: fakeContent(ES_PACKS), tools, engine: fakeEngine({ knownB: 0.9 }) },
    { now: () => 0 },
  );
}
async function makeTask(): Promise<TaskContent> {
  const model = new FakeModel().object('task_opening', {
    text: 'Hola. ¿Qué quiere?',
    en: 'Hello. What would you like?',
  });
  const content = await setup(model).realise(
    makePlan('es', 'task', { seed: { taskId: ES_TASK.id } }),
    state,
    context,
  );
  if (content.kind !== 'task') throw new Error('not a task');
  return content;
}
const LEARNER = [
  'Hola. Yo quiero un café con leche, por favor.',
  'Yo soy cansado hoy porque trabajo mucho en la ciudad.',
  'Cuánto es costar el café? Mi amigo también quiere un café pequeño.',
];
function transcript(task: TaskContent, lines = LEARNER): ChatMessage[] {
  const out: ChatMessage[] = [{ role: 'assistant', content: task.opening.text }];
  for (const line of lines)
    out.push({ role: 'user', content: line }, { role: 'assistant', content: 'Claro.' });
  return out;
}
const JUDGE_DONE = {
  checks: [
    { step: 1, evidence: 'Yo quiero un café con leche', done: true },
    { step: 2, evidence: 'Cuánto es costar el café?', done: true },
  ],
  understood: true,
};
const ANALYSIS = {
  errors: [
    {
      said: 'Yo soy cansado',
      corrected: 'Yo estoy cansado',
      category: 'Grammar',
      note: 'Use estar. It is a state. It changes. Remember this always.',
    },
    {
      said: 'Cuanto es costar',
      corrected: 'Cuánto cuesta',
      category: 'verb conjugation',
      note: 'Conjugate the verb.',
    },
  ],
  went_well: 'The learner ordered politely with "por favor"!',
  quote: 'quiero un café con leche, por favor',
};
const script = (
  model: FakeModel,
  a: unknown,
  b: unknown,
  analysis: unknown = ANALYSIS,
  judged: unknown = JUDGE_DONE,
) =>
  model
    .object('debrief_analysis', analysis)
    .object('task_judge', judged)
    .object('debrief_grade_analytic', a)
    .object('debrief_grade_holistic', b);

describe('two-pass grading', () => {
  it('agreement → the mean level with high confidence', async () => {
    const task = await makeTask();
    const model = script(
      new FakeModel(),
      { range: 'A2', accuracy: 'A1', interaction: 'A2' },
      { level: 'A2', end: 'low' },
    );
    const d = await setup(model).debrief({ task, history: transcript(task), state, context });
    // analytic: mean band (2+1+2)/3 = 1.67 → 2.17; holistic: A2 low → 2.2
    expect(d.passes).toEqual([2.17, 2.2]);
    expect(d.level).toBe(2.2);
    expect(d.confidence).toBeGreaterThan(0.9);
    expect(model.count('debrief_grade_analytic')).toBe(1);
    expect(model.count('debrief_grade_holistic')).toBe(1);
  });

  it('the two passes are independent: different framings, neither sees the other', async () => {
    const task = await makeTask();
    const model = script(
      new FakeModel(),
      { range: 'A2', accuracy: 'A2', interaction: 'A2' },
      { level: 'A2', end: 'middle' },
    );
    await setup(model).debrief({ task, history: transcript(task), state, context });
    const a = model.last('debrief_grade_analytic')!;
    const b = model.last('debrief_grade_holistic')!;
    expect(a.messages).toHaveLength(2);
    expect(b.messages).toHaveLength(2);
    expect(a.prompt.indexOf('A1:')).toBeLessThan(a.prompt.indexOf('C2:')); // ascending
    expect(b.prompt.indexOf('C2 —')).toBeLessThan(b.prompt.indexOf('A1 —')); // descending
    expect(a.prompt).toContain('TUTOR:'); // sees the exchange
    expect(b.prompt).not.toContain('TUTOR:'); // sees only the learner's lines
    expect(b.prompt).not.toContain('"range"');
  });

  it('disagreement → low confidence, so the engine gives the grade little weight', async () => {
    const task = await makeTask();
    const model = script(
      new FakeModel(),
      { range: 'A1', accuracy: 'below A1', interaction: 'A1' },
      { level: 'B1', end: 'high' },
    );
    const d = await setup(model).debrief({ task, history: transcript(task), state, context });
    expect(d.passes).toEqual([1.17, 3.8]);
    expect(d.confidence).toBe(0); // more than two levels apart: no agreement at all
    expect(d.level).toBe(2.5);
  });

  it('caps each pass at what the sample can show before comparing them', async () => {
    const task = await makeTask();
    const model = script(
      new FakeModel(),
      { range: 'A2', accuracy: 'A1', interaction: 'A1' },
      { level: 'B1', end: 'high' },
    );
    const d = await setup(model).debrief({
      task,
      history: transcript(task, LEARNER.slice(0, 2)),
      state,
      context,
    });
    // 19 learner tokens cannot be evidence of B1: 3.8 is capped at 3.0 (the top of A2)
    expect(d.passes).toEqual([1.83, 3]);
    expect(d.confidence).toBeGreaterThan(0.1); // uncapped, the passes would be 1.97 apart: no agreement
    expect(d.confidence).toBeLessThan(0.25);
    expect(d.level).toBe(2.4);
  });

  it('one failed pass → the other stands, with reduced confidence; both failed → no evidence at all', async () => {
    const task = await makeTask();
    const one = script(
      new FakeModel(),
      { range: 'A2', accuracy: 'A2', interaction: 'A2' },
      { level: 'no idea', end: '' },
    );
    const d1 = await setup(one).debrief({ task, history: transcript(task), state, context });
    expect(d1.passes).toEqual([2.5, null]);
    expect(d1.level).toBe(2.5);
    expect(d1.confidence).toBeCloseTo(SINGLE_PASS_CONFIDENCE, 2);

    const none = script(new FakeModel(), { wrong: true }, { level: '?', end: '?' });
    const d0 = await setup(none).debrief({ task, history: transcript(task), state, context });
    expect(d0.passes).toEqual([null, null]);
    expect(d0.confidence).toBe(0);
    expect(d0.level).toBe(1.4); // falls back to the prior, with zero weight
  });

  it('a tiny sample can never carry full confidence or a high level', async () => {
    const task = await makeTask();
    const model = script(
      new FakeModel(),
      { range: 'C1', accuracy: 'C1', interaction: 'C1' },
      { level: 'C1', end: 'middle' },
      { errors: [], went_well: '', quote: '' },
    );
    const d = await setup(model).debrief({
      task,
      history: transcript(task, ['Un café, por favor.']),
      state,
      context,
    });
    expect(d.level).toBe(2); // 4 tokens cannot show more than A1
    expect(d.confidence).toBeLessThanOrEqual(4 / FULL_SAMPLE_TOKENS + 0.05);
  });

  it('parses the labels models actually write', () => {
    expect(
      ['below A1', 'pre-A1', 'A1', 'a2', 'B1+', 'B2 (upper)', 'C1.', 'c2', '3'].map(parseCefr),
    ).toEqual([0, 0, 1, 2, 3, 4, 5, 6, 3]);
    expect(parseCefr('unknown')).toBeNull();
    expect(parseCefr('')).toBeNull();
    expect(analyticLevel({ range: 'A2', accuracy: '??', interaction: '??' })).toBeNull();
    expect(holisticLevel({ level: 'C2', end: 'high' })).toBe(6);
    expect(holisticLevel({ level: 'below A1', end: 'low' })).toBeCloseTo(0.2);
    expect([5, 20, 60, 200].map(evidenceCeiling)).toEqual([2, 3, 4, 6]);
  });
});

describe('errors worth working on', () => {
  it('keeps only errors the learner really made, and quotes the vetted grammar note', async () => {
    const task = await makeTask();
    const analysis = {
      ...ANALYSIS,
      errors: [
        ...ANALYSIS.errors,
        {
          said: 'Yo gusto el café',
          corrected: 'Me gusta el café',
          category: 'grammar',
          note: 'Invented: the learner never said this.',
        },
        {
          said: 'por favor',
          corrected: 'Por favor',
          category: 'spelling',
          note: 'Capital letter.',
        }, // not an error
      ],
    };
    const model = script(
      new FakeModel(),
      { range: 'A1', accuracy: 'A1', interaction: 'A1' },
      { level: 'A1', end: 'middle' },
      analysis,
    );
    const d = await setup(model).debrief({ task, history: transcript(task), state, context });
    expect(d.errors.map((e) => e.said)).toEqual(['Yo soy cansado', 'Cuanto es costar']);
    expect(d.errorCount).toBe(2);
    const first = d.errors[0]!;
    expect(first).toMatchObject({
      corrected: 'Yo estoy cansado',
      category: 'grammar',
      itemId: 'gram:es:ser-vs-estar',
    });
    expect(first.note).toBe('Feelings and passing states take estar, so say "estoy cansado".'); // from the pack, not the model
    // No vetted point matches the second: no rule is claimed.
    expect(d.errors[1]).toMatchObject({
      category: 'grammar',
      note: 'Compare your version with the corrected one and notice what changed.',
    });
    expect(d.errors[1]!.itemId).toBeUndefined();
  });

  it('chooses at most three, the most useful first, without repeating one rule', async () => {
    const task = await makeTask();
    const lines = [
      'Yo soy cansado y mi amigo es cansado también.',
      'Quiero un ventana grande para mi casa nueva hoy.',
      'El libro bueno es en la mesa, y la casa pequeño.',
    ];
    const analysis = {
      errors: [
        {
          said: 'la casa pequeño',
          corrected: 'la casa pequeña',
          category: 'spelling',
          note: 'Small slip.',
        },
        { said: 'Yo soy cansado', corrected: 'Yo estoy cansado', category: 'grammar', note: 'x' },
        {
          said: 'mi amigo es cansado',
          corrected: 'mi amigo está cansado',
          category: 'grammar',
          note: 'x',
        },
        {
          said: 'un ventana',
          corrected: 'una jarra',
          category: 'vocabulary',
          note: 'A "ventana" is a window. You wanted "jarra".',
        },
        { said: 'es en la mesa', corrected: 'está en la mesa', category: 'grammar', note: 'x' },
      ],
      went_well: '',
      quote: '',
    };
    const model = script(
      new FakeModel(),
      { range: 'A1', accuracy: 'A1', interaction: 'A1' },
      { level: 'A1', end: 'middle' },
      analysis,
    );
    const d = await setup(model).debrief({
      task,
      history: transcript(task, lines),
      state,
      context,
    });
    expect(d.errors).toHaveLength(MAX_DEBRIEF_ERRORS);
    expect(d.errorCount).toBe(5);
    // The ser/estar error (a target of this task, already met, vetted) leads; the spelling slip does not make the cut.
    expect(d.errors[0]!.itemId).toBe('gram:es:ser-vs-estar');
    expect(d.errors.filter((e) => e.itemId === 'gram:es:ser-vs-estar')).toHaveLength(1);
    // All three ser/estar slips are recognised as one rule, so a different slip gets the last place.
    expect(d.errors.map((e) => e.category)).toEqual(['grammar', 'vocabulary', 'spelling']);
    const vocab = d.errors.find((e) => e.category === 'vocabulary')!;
    expect(vocab.itemId).toBe('lex:es:jarra|noun'); // mapped to the word they needed, so it can be scheduled
    expect(vocab.note).toBe('A "ventana" is a window. You wanted "jarra".');
    expect(d.measures.errorsPer100).toBeGreaterThan(0);
  });

  it('drops pronunciation "errors" for typed production', async () => {
    const task = await makeTask();
    const analysis = {
      errors: [
        {
          said: 'Yo soy cansado',
          corrected: 'Yo estoy cansadо',
          category: 'pronunciation',
          note: 'x',
        },
      ],
      went_well: '',
      quote: '',
    };
    const model = script(
      new FakeModel(),
      { range: 'A1', accuracy: 'A1', interaction: 'A1' },
      { level: 'A1', end: 'middle' },
      analysis,
    );
    expect(
      (await setup(model).debrief({ task, history: transcript(task), state, context })).errors,
    ).toEqual([]);
  });
});

describe('goal and "went well"', () => {
  it('uses the model’s praise only when its quote is really the learner’s — calmly, and in the second person', async () => {
    const task = await makeTask();
    const model = script(
      new FakeModel(),
      { range: 'A1', accuracy: 'A1', interaction: 'A1' },
      { level: 'A1', end: 'middle' },
    );
    const d = await setup(model).debrief({ task, history: transcript(task), state, context });
    expect(d.wentWell).toBe('You ordered politely with "por favor".');
    expect(d.goalMet).toBe(true);
  });

  it('replaces unsupported praise with a plain fact about what they did', async () => {
    const task = await makeTask();
    const flattery = {
      errors: [],
      went_well: 'Amazing fluency and perfect grammar!',
      quote: 'Me encanta este lugar maravilloso',
    };
    const model = script(
      new FakeModel(),
      { range: 'A1', accuracy: 'A1', interaction: 'A1' },
      { level: 'A1', end: 'middle' },
      flattery,
      { checks: [], understood: true },
    );
    const d = await setup(model).debrief({ task, history: transcript(task), state, context });
    expect(d.goalMet).toBe(false);
    expect(d.wentWell).toBe(
      'You kept the conversation going for 3 turns; your longest line was 12 words.',
    );
    expect(d.wentWell).not.toContain('!');
  });

  it('honestPraise rejects praise the transcript cannot support', () => {
    const lines = ['Hola. Quiero un café con leche, por favor.', 'Cuánto es costar?'];
    const ok = (text: string, quote: string, spoken = false) =>
      honestPraise('es', text, quote, lines, spoken);
    expect(
      ok('You asked for what you wanted in a full sentence.', 'Quiero un café con leche'),
    ).toBe(true);
    expect(ok('You used ‘por favor’ to be polite.', 'por favor')).toBe(true);
    // It cites words the learner never said…
    expect(ok('Your use of ‘cuánto cuesta’ was right.', 'Cuanto es costar?')).toBe(false);
    // …praises something that cannot be seen in typed text…
    expect(ok('Your pronunciation was very clear.', 'Cuánto es costar?')).toBe(false);
    expect(ok('Your pronunciation was very clear.', 'Cuánto es costar?', true)).toBe(true);
    // …gives no evidence, or only superlatives.
    expect(ok('You asked the price.', '')).toBe(false);
    expect(ok('You asked the price.', 'Me encanta')).toBe(false);
    expect(ok('Excellent work ordering the coffee.', 'Quiero un café')).toBe(false);
  });

  it('degrades without throwing when the model is gone or every call fails', async () => {
    const task = await makeTask();
    const offline = await setup(null).debrief({ task, history: transcript(task), state, context });
    expect(offline).toMatchObject({ goalMet: false, errors: [], confidence: 0, level: 1.4 });
    expect(offline.measures.tokens).toBe(31);
    const broken = await setup(new FakeModel()).debrief({
      task,
      history: transcript(task),
      state,
      context,
    });
    expect(broken).toMatchObject({ goalMet: false, errors: [], confidence: 0 });
    expect(broken.wentWell.length).toBeGreaterThan(10);
  });

  it('handles a task the learner never spoke in', async () => {
    const task = await makeTask();
    const d = await setup(new FakeModel()).debrief({
      task,
      history: [{ role: 'assistant', content: task.opening.text }],
      state,
      context,
    });
    expect(d).toMatchObject({ goalMet: false, errors: [], confidence: 0 });
    expect(d.measures.tokens).toBe(0);
  });
});

describe('measureProduction (deterministic)', () => {
  const deps = { tools, lexicon: ES_LEXICON };

  it('counts tokens and length-corrected lexical diversity over lemmas', async () => {
    const m = await measureProduction(
      { lang: 'es', texts: ['Yo quiero un café.', 'Quiero un café grande.'] },
      deps,
    );
    expect(m.tokens).toBe(8);
    // yo, querer, un, café, grande → 5 lemmas over 8 tokens; "Quiero"/"quiero" are one type
    expect(m.lexicalDiversity).toBeCloseTo(5 / Math.sqrt(8), 2);
    expect(m.errorsPer100).toBe(0);
    expect(m.wordsPerMinute).toBeUndefined();
    expect(m.pauseRatio).toBeUndefined();
  });

  it('diversity does not collapse just because the sample is longer', async () => {
    const short = await measureProduction(
      { lang: 'es', texts: ['Yo quiero un café con leche.'] },
      deps,
    );
    const long = await measureProduction(
      {
        lang: 'es',
        texts: [
          'Yo quiero un café con leche.',
          'Mi amigo come pan y bebe agua.',
          'La casa es grande y buena.',
          'Ella habla con mi madre hoy.',
        ],
      },
      deps,
    );
    expect(long.lexicalDiversity).toBeGreaterThan(short.lexicalDiversity);
  });

  it('lexical sophistication is the mean frequency band of content words that are in the lexicon', async () => {
    const common = await measureProduction({ lang: 'es', texts: ['Quiero café y pan.'] }, deps);
    expect(common.lexicalSophistication).toBe(1);
    // ventana is rank 3200 (band 4), jarra rank 4800 (band 5), quiero band 1; "zzyzx" is off-list and ignored
    const rarer = await measureProduction(
      { lang: 'es', texts: ['Quiero una ventana y una jarra zzyzx.'] },
      deps,
    );
    expect(rarer.lexicalSophistication).toBeCloseTo((1 + 4 + 5) / 3, 2);
    expect(rarer.tokens).toBe(7);
  });

  it('errors per 100 tokens, speech rate and pause ratio', async () => {
    const m = await measureProduction(
      {
        lang: 'es',
        texts: ['Yo quiero un café con leche por favor gracias amigo.'],
        errorCount: 2,
        timing: { durationMs: 6000, pausesMs: [100, 240, 300, 900] },
      },
      deps,
    );
    expect(m.tokens).toBe(10);
    expect(m.errorsPer100).toBe(20);
    expect(m.wordsPerMinute).toBe(100);
    expect(m.pauseRatio).toBe(0.2); // only the 300 ms and 900 ms silences count (> 250 ms)
    const given = await measureProduction(
      { lang: 'es', texts: ['Hola'], timing: { durationMs: 1000, pauseRatio: 0.4 } },
      deps,
    );
    expect(given.pauseRatio).toBe(0.4);
  });

  it('is safe on empty input and accepts a prebuilt lexicon map', async () => {
    const byId = new Map(ES_LEXICON.map((e) => [e.id, e]));
    expect(
      await measureProduction(
        { lang: 'es', texts: ['', '   '], errorCount: 3, timing: { durationMs: 0 } },
        { tools, lexicon: byId },
      ),
    ).toEqual({ tokens: 0, lexicalDiversity: 0, lexicalSophistication: 0, errorsPer100: 0 });
  });
});
