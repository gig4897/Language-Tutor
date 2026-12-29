import { describe, expect, it } from 'vitest';
import { ModelError } from '@/contracts';
import type { ChatMessage, TaskContent, TutorModel } from '@/contracts';
import { TutorError } from './errors';
import { createTutor } from './index';
import {
  loose,
  parseTurn,
  quoted,
  ReplyStream,
  talkBudget,
  toTranscript,
  visibleReply,
} from './task-turn';
import {
  FakeModel,
  fakeContent,
  fakeEngine,
  fakeTools,
  lexEntry,
  makeContext,
  makePlan,
  makeState,
} from './testing/fakes';
import { ES_LEXICON, ES_PACKS, ES_TASK } from './testing/fixtures';

const state = makeState('es');
const A1 = makeContext('es', {
  level: 1.2,
  cefrLabel: 'A1',
  grammarSeen: ['gram:es:ser-vs-estar'],
});
const A2 = makeContext('es', {
  level: 2.4,
  cefrLabel: 'A2',
  grammarSeen: ['gram:es:ser-vs-estar'],
});

function setup(model: TutorModel | null) {
  return createTutor(
    {
      model,
      content: fakeContent(ES_PACKS),
      tools: fakeTools(ES_LEXICON),
      engine: fakeEngine({ knownB: 0.9 }),
    },
    { now: () => 0 },
  );
}
const OPENING = {
  text: 'Hola, buenos días. ¿Qué quiere tomar?',
  en: 'Hello, good morning. What would you like to drink?',
};
async function makeTask(model: FakeModel, context = A1): Promise<TaskContent> {
  model.object('task_opening', OPENING);
  const content = await setup(model).realise(
    makePlan('es', 'task', { seed: { taskId: ES_TASK.id }, skills: ['speaking', 'listening'] }),
    state,
    context,
  );
  if (content.kind !== 'task') throw new Error('not a task');
  return content;
}
const judge = (done: number[], understood = true) => ({
  checks: ES_TASK.successCriteria.map((_, i) => ({
    step: i + 1,
    evidence: done.includes(i + 1) ? 'Quiero un café con leche' : 'none',
    done: done.includes(i + 1),
  })),
  understood,
});
const history = (task: TaskContent): ChatMessage[] => [
  { role: 'assistant', content: task.opening.text },
];

describe('task realisation', () => {
  it('builds the scenario, a verified opening line and a system prompt that carries the rules', async () => {
    const model = new FakeModel();
    const task = await makeTask(model);
    expect(task.scenario).toBe(ES_TASK);
    expect(task.opening.text).toBe(OPENING.text);
    expect(task.opening.tokens.filter((t) => t.isWord).every((t) => t.known)).toBe(true);
    expect(task.image?.id).toBe('img:es:cafe-la-habana'); // same country as the scenario
    expect(task.maxTurns).toBeGreaterThanOrEqual(4);
    const sys = task.systemPrompt;
    expect(sys).toContain('the barista at the counter');
    expect(sys).toContain('A coffee with milk costs 45 pesos.');
    expect(sys).toContain('Never correct, praise, explain or comment on their language');
    expect(sys).toContain('Never tell them what to say');
    expect(sys).toContain('1. The learner ordered a coffee with milk');
    // In conversation the learner's words are what to build from, never a fence: held to "only
    // these", good models put a listed word in place of the right one.
    expect(sys).toContain('WORDS THEY KNOW: ');
    expect(sys).toContain('Being right comes first.');
    expect(sys).not.toMatch(/ONLY words from|ALLOWED WORDS/);
    expect(sys).toContain('when the learner says goodbye, let them go');
    expect(sys).toContain('Ser and estar'); // grammar seen is named by its pack title
  });

  it('repairs an opening the learner could not follow, then falls back to a vetted greeting', async () => {
    const hard = { text: 'Bienvenido, estimado cliente.', en: 'Welcome, dear customer.' };
    const model = new FakeModel().object('task_opening', hard).object('task_opening_repair', hard);
    const content = await setup(model).realise(
      makePlan('es', 'task', { seed: { taskId: ES_TASK.id } }),
      state,
      A1,
    );
    expect(model.count('task_opening_repair')).toBe(1);
    expect(model.last('task_opening_repair')!.prompt).toContain('Bienvenido');
    expect(content.kind === 'task' && content.opening.text).toBe('Buenos días.');
  });

  it('needs a model, and says so plainly', async () => {
    const error = await setup(null)
      .realise(makePlan('es', 'task', { seed: { taskId: ES_TASK.id } }), state, A1)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TutorError);
    expect(error).toMatchObject({ code: 'needs-model' });
    expect((error as TutorError).hint).toContain('Connect a model');
  });

  it('does not hide an unreachable model behind a fallback greeting', async () => {
    const model = new FakeModel().object('task_opening', new ModelError('network', 'offline'));
    await expect(
      setup(model).realise(makePlan('es', 'task', { seed: { taskId: ES_TASK.id } }), state, A1),
    ).rejects.toMatchObject({ code: 'network' });
  });

  it('Arabic tasks are held in Egyptian Arabic unless the scenario says otherwise', async () => {
    const arTask = { ...ES_TASK, id: 'task:ar:order-tea' };
    const model = new FakeModel().object('task_opening', {
      text: 'أهلا',
      rom: 'ahlan',
      en: 'Hello',
    });
    const lexicon = [lexEntry('ar', 1, 'أهلا', 'intj', 'hello')];
    const tutor = createTutor({
      model,
      content: fakeContent({ tasks: [arTask], lexicon }),
      tools: fakeTools(lexicon),
      engine: fakeEngine({ knownB: 9 }),
    });
    const content = await tutor.realise(
      makePlan('ar', 'task', {
        seed: { taskId: arTask.id },
        constraints: { vowelling: 'partial' },
      }),
      makeState('ar'),
      makeContext('ar'),
    );
    expect(content.kind === 'task' && content.systemPrompt).toContain('Egyptian Arabic');
    expect(model.last('task_opening')!.prompt).toContain('Add vowel marks only where');
  });
});

describe('turn protocol parsing', () => {
  it('splits the line from the state block', () => {
    const s = parseTurn(
      'Claro. Son 45 pesos.\n###\nen: Of course. It is 45 pesos.\ndone: 1, 2\nunderstood: yes\nmeant:',
    );
    expect(s).toEqual({
      reply: 'Claro. Son 45 pesos.',
      en: 'Of course. It is 45 pesos.',
      done: [1, 2],
      understood: true,
    });
  });

  it('is lenient: missing "###", decorated labels, quotes, "none", extra fields', () => {
    const s = parseTurn(
      'YOU: "¿Qué quiere?"\n**en:** “What would you like?”\nDone = none\nUnderstood: No.\nmeant: Quiero un café',
    );
    expect(s).toEqual({
      reply: '¿Qué quiere?',
      en: 'What would you like?',
      done: [],
      understood: false,
      meant: 'Quiero un café',
    });
  });

  it('accepts a JSON state block', () => {
    expect(parseTurn('Sí.\n### {"en":"Yes.","done":[1],"understood":true}')).toEqual({
      reply: 'Sí.',
      en: 'Yes.',
      done: [1],
      understood: true,
    });
  });

  it('reports `done` as unknown when the model gave no usable state', () => {
    expect(parseTurn('Claro, un café con leche.')).toEqual({ reply: 'Claro, un café con leche.' });
    expect(parseTurn('Claro.\n###\nen: Sure.').done).toBeUndefined();
    expect(parseTurn('Claro.\n###\ndone: all of them!').done).toBeUndefined();
  });

  it('strips reasoning blocks, stage directions and a continued learner line', () => {
    const s = parseTurn(
      '<think>The learner wants coffee. I should answer.</think>\n*smiles* Claro, un café.\nLEARNER: Gracias\n###\ndone: 1',
    );
    expect(s.reply).toBe('Claro, un café.');
    expect(s.done).toEqual([1]);
  });

  it('does not mistake a Spanish line beginning with "En" for the state block', () => {
    expect(parseTurn('En la mesa hay pan.\nEn casa no.').reply).toBe(
      'En la mesa hay pan. En casa no.',
    );
  });
});

describe('streaming', () => {
  const stream = (raw: string, budget = { tokens: 14, strict: false }, size = 2) => {
    const deltas: string[] = [];
    const s = new ReplyStream('es', budget, (d) => deltas.push(d));
    for (const chunk of raw.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g')) ?? []) s.push(chunk);
    const final = s.finish();
    return { deltas, final, shown: deltas.join('') };
  };

  it('streams the line and never leaks the state block, whatever the chunking', () => {
    const raw = 'Claro. Son 45 pesos.\n###\nen: Of course.\ndone: 1,2\nunderstood: yes';
    for (const size of [1, 2, 3, 5, 8, 200]) {
      const { shown, final, deltas } = stream(raw, undefined, size);
      expect(final).toBe('Claro. Son 45 pesos.');
      expect(shown.trim()).toBe(final);
      expect(shown).not.toMatch(/#|en:|done|understood/);
      if (size < 8) expect(deltas.length).toBeGreaterThan(1); // really incremental
    }
  });

  it('never leaks state lines when the model forgets the "###" mark', () => {
    const { shown, final } = stream(
      '¿Algo más?\nen: Anything else?\ndone: 1\nunderstood: yes',
      undefined,
      1,
    );
    expect(final).toBe('¿Algo más?');
    expect(shown).not.toMatch(/en:|Anything|done/);
  });

  it('is monotonic: what was shown is never taken back', () => {
    const raw = 'YOU: Hola. ¿Qué quiere?\n#\n##\n###\ndone: none';
    let prev = '';
    for (let i = 1; i <= raw.length; i++) {
      const now = visibleReply(raw.slice(0, i), false);
      expect(now.startsWith(prev)).toBe(true);
      prev = now;
    }
    expect(visibleReply(raw, true)).toBe('Hola. ¿Qué quiere?');
  });

  it('with a strict budget releases whole sentences only, and stops before the one that breaks it', () => {
    const { shown, final, deltas } = stream(
      'Sí, claro. ¿Quiere algo más con su café hoy? Tenemos pan muy bueno.\n###\ndone: 1',
      { tokens: 4, strict: true },
    );
    expect(final).toBe('Sí, claro.');
    expect(shown.trim()).toBe('Sí, claro.');
    expect(deltas.every((d) => !d.includes('Quiere'))).toBe(true);
  });

  it('shows nothing rather than half of a first sentence that is over a strict budget', () => {
    const { shown, final } = stream(
      'Tenemos un café con leche muy bueno y también pan para usted hoy.',
      { tokens: 4, strict: true },
    );
    expect(final).toBe('');
    expect(shown).toBe('');
  });
});

describe('talk budget (rule 6: from A2 the tutor speaks at most 2× the learner)', () => {
  const task = { opening: { text: 'Hola. ¿Qué quiere?' } } as TaskContent;
  it('is a soft cap below A2', () => {
    expect(talkBudget('es', 1.5, toTranscript(task, [], 'Café'))).toEqual({
      tokens: 14,
      strict: false,
    });
  });
  it('is cumulative over the task from A2', () => {
    // learner 8 tokens → allowance 16; tutor has used 3 (opening) → 13 left
    expect(
      talkBudget('es', 2.2, toTranscript(task, [], 'Hola, quiero un café con leche por favor')),
    ).toEqual({ tokens: 13, strict: true });
    // a one-word answer still leaves room for a minimal reply
    expect(talkBudget('es', 2.2, toTranscript(task, [], 'Sí')).tokens).toBe(4);
    // and a long learner turn does not license a monologue
    expect(
      talkBudget('es', 2.2, toTranscript(task, [], Array(40).fill('café').join(' '))).tokens,
    ).toBe(30);
  });
  it('puts the opening line at the head of the transcript when the UI history omits it', () => {
    expect(toTranscript(task, [{ role: 'user', content: 'Hola' }], 'Un café')).toEqual([
      { who: 'tutor', text: 'Hola. ¿Qué quiere?' },
      { who: 'learner', text: 'Hola' },
      { who: 'learner', text: 'Un café' },
    ]);
  });
});

describe('taskTurn', () => {
  it('streams an in-character reply and reads progress from the state block (one model call)', async () => {
    const model = new FakeModel();
    const task = await makeTask(model);
    model.stream(
      'Claro, un café con leche.\n###\nen: Sure, a coffee with milk.\ndone: 1\nunderstood: yes',
    );
    const deltas: string[] = [];
    const before = model.calls.length;
    const turn = await setup(model).taskTurn({
      task,
      history: history(task),
      learnerSaid: 'Quiero un café con leche.',
      state,
      context: A1,
      onDelta: (d) => deltas.push(d),
    });
    expect(turn.reply.text).toBe('Claro, un café con leche.');
    expect(turn.reply.en).toBe('Sure, a coffee with milk.');
    expect(turn.reply.tokens.find((t) => t.surface === 'café')).toMatchObject({
      known: true,
      gloss: 'coffee',
    });
    expect(deltas.join('')).toBe('Claro, un café con leche.');
    expect(turn.criteriaMet).toEqual([true, false]);
    expect(turn.goalMet).toBe(false);
    expect(turn.inflow).toBeUndefined();
    expect(model.calls.length - before).toBe(1);
  });

  it('sends the whole conversation in one user message that ends with the format instruction', async () => {
    const model = new FakeModel();
    const task = await makeTask(model);
    model.stream('Sí.\n###\ndone: none');
    await setup(model).taskTurn({
      task,
      history: [
        ...history(task),
        { role: 'user', content: 'Hola' },
        { role: 'assistant', content: '¿Qué quiere?' },
      ],
      learnerSaid: 'Un café',
      state,
      context: A1,
    });
    const call = model.calls.at(-1)!;
    expect(call.messages.map((m) => m.role)).toEqual(['system', 'user']);
    expect(call.messages[0]!.content).toBe(task.systemPrompt);
    const user = call.messages[1]!.content as string;
    expect(user).toContain(
      `YOU: ${task.opening.text}\nLEARNER: Hola\nYOU: ¿Qué quiere?\nLEARNER: Un café`,
    );
    expect(user.trimEnd().endsWith('in correct Spanish>')).toBe(true);
    expect(user).toContain('at most 14 words');
  });

  it('falls back to a judge call when the model leaves out the state block', async () => {
    const model = new FakeModel();
    const task = await makeTask(model);
    model.stream('Claro, un café con leche para usted.').object('task_judge', judge([1]));
    const turn = await setup(model).taskTurn({
      task,
      history: history(task),
      learnerSaid: 'Quiero un café con leche.',
      state,
      context: A1,
    });
    expect(model.count('task_judge')).toBe(1);
    expect(turn.reply.text).toBe('Claro, un café con leche para usted.');
    expect(turn.reply.en).toBe('');
    expect(turn.criteriaMet).toEqual([true, false]);
  });

  it('survives garbage: no state and a judge that fails → conservative progress, conversation continues', async () => {
    const model = new FakeModel();
    const task = await makeTask(model);
    model.stream('TUTOR: **Claro** ```').object('task_judge', { nonsense: true });
    const turn = await setup(model).taskTurn({
      task,
      history: history(task),
      learnerSaid: 'Quiero un café con leche.',
      state,
      context: A1,
    });
    expect(turn.reply.text).toContain('Claro');
    expect(turn.criteriaMet).toEqual([false, false]);
    expect(turn.goalMet).toBe(false);
  });

  it('confirms the finish line with the judge, and discounts evidence that is not in the conversation', async () => {
    const model = new FakeModel();
    const task = await makeTask(model);
    const said = 'Quiero un café con leche.';
    // The model over-reports: it claims both steps after the first learner line.
    model.stream('Claro.\n###\ndone: 1, 2\nunderstood: yes');
    model.object('task_judge', {
      checks: [
        { step: 1, evidence: 'LEARNER: Quiero un café con leche.', done: true },
        { step: 2, evidence: 'The learner asked how much it costs', done: true },
      ],
      understood: true,
    });
    const turn = await setup(model).taskTurn({
      task,
      history: history(task),
      learnerSaid: said,
      state,
      context: A1,
    });
    expect(model.count('task_judge')).toBe(1);
    expect(turn.criteriaMet).toEqual([true, false]); // step 2's "evidence" is not a line of the conversation
    expect(turn.goalMet).toBe(false);
  });

  it('declares the goal met only when the judge agrees', async () => {
    const model = new FakeModel();
    const task = await makeTask(model);
    model.stream('Son 45 pesos.\n###\ndone: 1,2\nunderstood: yes');
    model.object('task_judge', {
      checks: [
        { step: 1, evidence: 'Quiero un café con leche', done: true },
        { step: 2, evidence: 'Son 45 pesos.', done: true },
      ],
      understood: true,
    });
    const turn = await setup(model).taskTurn({
      task,
      history: [
        ...history(task),
        { role: 'user', content: 'Quiero un café con leche.' },
        { role: 'assistant', content: 'Claro.' },
      ],
      learnerSaid: '¿Cuánto cuesta?',
      state,
      context: A1,
    });
    expect(turn.criteriaMet).toEqual([true, true]);
    expect(turn.goalMet).toBe(true);
  });

  it('keeps progress across turns: a step that happened stays happened', async () => {
    const model = new FakeModel();
    const task = await makeTask(model);
    const tutor = setup(model);
    model.stream('Claro.\n###\ndone: 1', '¿Algo más?\n###\ndone: none');
    const first = await tutor.taskTurn({
      task,
      history: history(task),
      learnerSaid: 'Quiero un café con leche.',
      state,
      context: A1,
    });
    const second = await tutor.taskTurn({
      task,
      history: [
        ...history(task),
        { role: 'user', content: 'Quiero un café con leche.' },
        { role: 'assistant', content: 'Claro.' },
      ],
      learnerSaid: 'Gracias.',
      state,
      context: A1,
    });
    expect(first.criteriaMet).toEqual([true, false]);
    expect(second.criteriaMet).toEqual([true, false]);
  });

  it('from A2 holds the tutor to 2× the learner’s tokens and shows nothing it later cuts', async () => {
    const model = new FakeModel();
    const task = await makeTask(model, A2);
    model.stream(
      'Sí, claro. ¿Quiere algo más con su café hoy? Tenemos pan muy bueno y también agua.\n###\nen: Yes of course. Anything else?\ndone: 1',
    );
    const deltas: string[] = [];
    // learner total 5 tokens → allowance 10; opening used 6 → 4 left
    const turn = await setup(model).taskTurn({
      task,
      history: history(task),
      learnerSaid: 'Un café con leche, gracias',
      state,
      context: A2,
      onDelta: (d) => deltas.push(d),
    });
    expect(turn.reply.text).toBe('Sí, claro.');
    expect(deltas.join('').trim()).toBe('Sí, claro.');
    expect(turn.reply.en).toBe(''); // the translation covered more than the line we kept
    expect(model.calls.at(-1)!.prompt).toContain('at most 4 words');
  });

  it('asks for a shorter line when the first sentence alone breaks the budget', async () => {
    const model = new FakeModel();
    const task = await makeTask(model, A2);
    model
      .stream('Tenemos un café con leche muy bueno para usted hoy.\n###\ndone: 1')
      .text('Sí, claro.');
    const deltas: string[] = [];
    const turn = await setup(model).taskTurn({
      task,
      history: history(task),
      learnerSaid: 'Un café con leche, gracias',
      state,
      context: A2,
      onDelta: (d) => deltas.push(d),
    });
    expect(turn.reply.text).toBe('Sí, claro.');
    expect(deltas).toEqual(['Sí, claro.']);
    expect(model.calls.at(-1)!.prompt).toContain('That is too long');
    expect(turn.criteriaMet).toEqual([true, false]);
  });

  it('retries once for the line alone when the model returns only a state block', async () => {
    const model = new FakeModel();
    const task = await makeTask(model);
    model.stream('###\nen: Sure\ndone: 1').text('YOU: Claro, un café.');
    const turn = await setup(model).taskTurn({
      task,
      history: history(task),
      learnerSaid: 'Quiero un café.',
      state,
      context: A1,
    });
    expect(turn.reply.text).toBe('Claro, un café.');
    expect(turn.criteriaMet).toEqual([true, false]);
  });

  it('fails with a clear error when the model produces no line at all', async () => {
    const model = new FakeModel();
    const task = await makeTask(model);
    model.stream('').text('');
    await expect(
      setup(model).taskTurn({
        task,
        history: history(task),
        learnerSaid: 'Hola',
        state,
        context: A1,
      }),
    ).rejects.toMatchObject({ code: 'bad-output' });
  });

  it('passes on one in-flow recast only when meaning was blocked', async () => {
    const model = new FakeModel();
    const task = await makeTask(model);
    const tutor = setup(model);
    model.stream(
      '¿Cómo? ¿Qué quiere?\n###\nen: Sorry? What would you like?\ndone: none\nunderstood: no\nmeant: Quiero un café con leche.',
    );
    const blocked = await tutor.taskTurn({
      task,
      history: history(task),
      learnerSaid: 'Yo café leche querer',
      state,
      context: A1,
    });
    expect(blocked.inflow).toEqual({ recast: 'Quiero un café con leche.' });

    // Understood: the model's "meant" is ignored — errors wait for the feedback activity.
    model.stream(
      'Claro.\n###\ndone: 1\nunderstood: yes\nmeant: Quiero un café con leche, por favor.',
    );
    const fine = await tutor.taskTurn({
      task,
      history: history(task),
      learnerSaid: 'Yo querer un café con leche',
      state,
      context: A1,
    });
    expect(fine.inflow).toBeUndefined();

    // Blocked, but the "recast" is just what the learner said: nothing to show.
    model.stream('¿Cómo?\n###\ndone: none\nunderstood: no\nmeant: hola');
    const same = await tutor.taskTurn({
      task,
      history: history(task),
      learnerSaid: 'Hola',
      state,
      context: A1,
    });
    expect(same.inflow).toBeUndefined();
  });

  it('works with a model that cannot stream', async () => {
    const model = new FakeModel({ streaming: false });
    const task = await makeTask(model);
    model.text('Claro.\n###\nen: Sure.\ndone: 1');
    const deltas: string[] = [];
    const turn = await setup(model).taskTurn({
      task,
      history: history(task),
      learnerSaid: 'Un café',
      state,
      context: A1,
      onDelta: (d) => deltas.push(d),
    });
    expect(turn.reply.text).toBe('Claro.');
    expect(deltas.join('')).toBe('Claro.');
  });

  it('propagates an abort, and a stream failure that produced nothing', async () => {
    const model = new FakeModel();
    const task = await makeTask(model);
    const controller = new AbortController();
    controller.abort();
    model.stream('Claro.');
    await expect(
      setup(model).taskTurn({
        task,
        history: history(task),
        learnerSaid: 'Un café',
        state,
        context: A1,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: 'aborted' });

    const broken = new FakeModel();
    const task2 = await makeTask(broken);
    broken.stream(new ModelError('network', 'connection lost'));
    await expect(
      setup(broken).taskTurn({
        task: task2,
        history: history(task2),
        learnerSaid: 'Un café',
        state,
        context: A1,
      }),
    ).rejects.toMatchObject({ code: 'network' });
  });

  it('needs a model', async () => {
    const model = new FakeModel();
    const task = await makeTask(model);
    await expect(
      setup(null).taskTurn({ task, history: [], learnerSaid: 'Hola', state, context: A1 }),
    ).rejects.toMatchObject({ code: 'needs-model' });
  });
});

describe('quote checking', () => {
  it('ignores accents, case and punctuation but not content', () => {
    expect(loose('es', '¿Cuánto es costar?')).toBe('cuanto es costar');
    expect(quoted('es', ['Cuánto es costar?'], 'Cuanto es costar')).toBe(true);
    expect(quoted('es', ['Hola. Quiero un café.'], 'LEARNER: Quiero un café')).toBe(true);
    expect(quoted('es', ['Hola. Quiero un café.'], 'Quiero un té')).toBe(false);
    expect(quoted('es', ['Hola'], 'none')).toBe(false);
    // Devanagari vowel signs are combining marks and must survive.
    expect(quoted('hi', ['मैं चाय पीता हूँ'], 'चय')).toBe(false);
    expect(quoted('hi', ['मैं चाय पीता हूँ'], 'चाय')).toBe(true);
  });
});
