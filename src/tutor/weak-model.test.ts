/** Hardening against small or slow models: reply clean-up, fixed facts, and time limits. */
import { describe, expect, it } from 'vitest';
import type { ChatMessage, GenerateOptions, TaskContent, TaskScenario } from '@/contracts';
import { ModelError } from '@/contracts';
import type { Limits } from './ctx';
import { within } from './ctx';
import { factCheckFor } from './facts';
import { createTutor } from './index';
import { learnerMarks, parseTurn, visibleReply } from './task-turn';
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
const context = makeContext('es', { level: 1.2, cefrLabel: 'A1' });
const NEVER = () => new Promise<never>(() => undefined);

function setup(model: FakeModel | null, limits: Partial<Limits> = {}) {
  return createTutor(
    {
      model,
      content: fakeContent(ES_PACKS),
      tools: fakeTools(ES_LEXICON),
      engine: fakeEngine({ knownB: 0.9 }),
    },
    { now: () => 0, limits },
  );
}
async function makeTask(): Promise<TaskContent> {
  const model = new FakeModel().object('task_opening', {
    text: 'Hola. ¿Qué quiere?',
    en: 'Hello.',
  });
  const content = await setup(model).realise(
    makePlan('es', 'task', { seed: { taskId: ES_TASK.id } }),
    state,
    context,
  );
  if (content.kind !== 'task') throw new Error('not a task');
  return content;
}
const turnInput = (task: TaskContent, learnerSaid: string, before: string[] = []) => ({
  task,
  history: [
    { role: 'assistant' as const, content: task.opening.text },
    ...before.map((content): ChatMessage => ({ role: 'user', content })),
  ],
  learnerSaid,
  state,
  context,
});
/** Every prefix of the raw text only ever extends what was shown, and ends at the final line. */
function streamed(raw: string, marks = learnerMarks()): string {
  let prev = '';
  for (let i = 1; i <= raw.length; i++) {
    const now = visibleReply(raw.slice(0, i), false, marks);
    expect(now.startsWith(prev)).toBe(true);
    prev = now;
  }
  const final = visibleReply(raw, true, marks);
  expect(final.startsWith(prev)).toBe(true);
  return final;
}

describe('reply clean-up', () => {
  it('drops everything from the learner’s label on, including the role’s own name', () => {
    expect(streamed('Claro, un café.\nLEARNER: ¿Cuánto cuesta?\nYOU: 45 pesos.')).toBe(
      'Claro, un café.',
    );
    expect(streamed('Claro, un café.\n**Learner:** Gracias')).toBe('Claro, un café.');
    expect(streamed('Claro, un café. LEARNER: Gracias')).toBe('Claro, un café.');
    const marks = learnerMarks('a hotel guest who has just arrived');
    expect(streamed('Buenas noches.\nHotel guest: Hola\n###\ndone: 1', marks)).toBe(
      'Buenas noches.',
    );
    expect(streamed('Buenas noches.\nGuest: Hola', marks)).toBe('Buenas noches.');
  });

  it('copes with punctuation in a role description', () => {
    for (const role of [
      'a film-club member',
      'a (new) tenant',
      "the host's friend",
      'you, a C++ student',
      '',
    ])
      expect(streamed('Hola.\nLEARNER: Hola', learnerMarks(role))).toBe('Hola.');
    expect(streamed('Hola.\nFilm-club member: Hola', learnerMarks('a film-club member'))).toBe(
      'Hola.',
    );
  });

  it('skips a learner line the model put first', () => {
    expect(streamed('LEARNER: Quiero un café.\nYOU: Claro. ¿Algo más?')).toBe('Claro. ¿Algo más?');
    expect(visibleReply('LEARNER: Quiero un café.', true)).toBe('');
  });

  it('strips "---" endings and leaked "--- YOU:" lines, keeping the state block', () => {
    expect(streamed('Claro, un café.\n---')).toBe('Claro, un café.');
    expect(streamed('Claro, un café. ---')).toBe('Claro, un café.');
    expect(streamed('Claro, un café. --- YOU: ¿Algo más?')).toBe('Claro, un café.');
    expect(streamed('---\nYOU: Claro, un café.\n---')).toBe('Claro, un café.');
    expect(parseTurn('Claro.\n---\nen: Sure.\ndone: 1')).toEqual({
      reply: 'Claro.',
      en: 'Sure.',
      done: [1],
    });
    expect(streamed('Es de Salónica-Norte, muy bueno.')).toBe('Es de Salónica-Norte, muy bueno.');
  });

  it('drops leading English commentary when the line itself follows', () => {
    const meta = 'The learner asked for a coffee. I should stay in character.';
    expect(streamed(`${meta}\nClaro, un café con leche.\n###\ndone: 1`)).toBe(
      'Claro, un café con leche.',
    );
    expect(streamed(`${meta} Claro, un café.`)).toBe('Claro, un café.');
    expect(streamed(`Okay. ${meta}\n\nYOU: Claro.`)).toBe('Claro.');
    expect(streamed('Here is my reply: Bien sûr. Ça va ?')).toBe('Bien sûr. Ça va ?');
    expect(streamed('The learner wants tea.\n好的，一杯茶。')).toBe('好的，一杯茶。');
    expect(streamed('I should reply in Hindi.\nजी, बीस रुपये।')).toBe('जी, बीस रुपये।');
    expect(parseTurn(`${meta}\nClaro.\n###\nen: Sure.\ndone: 1`)).toMatchObject({
      reply: 'Claro.',
      done: [1],
    });
  });

  it('leaves ordinary lines alone, and does not hide a reply that is English throughout', () => {
    for (const line of [
      'Ok. Son 45 pesos.',
      'No, no tengo. ¿Quiere pan?',
      'On a du thé et un café.',
      'Tem café, chá e pão. O que quer?',
      'Hola, Will. ¿Qué quiere?',
    ])
      expect(streamed(line)).toBe(line);
    expect(streamed('I would like to help you. What do you want?')).toBe(
      'I would like to help you. What do you want?',
    );
  });
});

describe('fixed facts', () => {
  const scene = (tutorFacts: string[], extra: Partial<TaskScenario> = {}) => ({
    ...ES_TASK,
    tutorFacts,
    ...extra,
  });
  const check = (facts: string[], line: string, said: string[] = []) =>
    factCheckFor(
      scene(facts),
      said.map((text) => ({ text })),
    )?.(line);

  it('has nothing to check when the facts state no price or time', () => {
    expect(
      factCheckFor(scene(['There is no oat milk today.', 'Take Line 2.']), []),
    ).toBeUndefined();
  });

  it('finds a wrong price in any currency format, and accepts the right one', () => {
    expect(check(['A coffee costs 45 pesos.'], 'Son 45 pesos.')).toBe(true);
    expect(check(['A coffee costs 45 pesos.'], 'Son 50 pesos.')).toBe(false);
    expect(check(['A coffee costs 45 pesos.'], 'Cuesta 50.')).toBe(false);
    expect(check(['A café con leche is 5,500 pesos.'], 'Son 5.500 pesos.')).toBe(true);
    expect(check(['Un café costs 2,50 €'], 'C’est 2,50 €.')).toBe(true);
    expect(check(['Un café costs 2,50 €'], 'Ça fait 3\u00A0€.')).toBe(false);
    expect(check(['A full glass costs ₹15'], '१५ रुपये।')).toBe(true);
    expect(check(['A full glass costs ₹15'], '२० रुपये।')).toBe(false);
    expect(check(['The fare is 3 yuan'], '五块？3块。')).toBe(true);
    expect(check(['The fare is 3 yuan'], '8块。')).toBe(false);
  });

  it('allows arithmetic, numbers already said, bargaining, and numbers that are not prices', () => {
    const coffee = ['A coffee costs 45 pesos.', 'A cake costs 30 pesos.'];
    expect(check(coffee, 'Son 90 pesos.')).toBe(true); // two coffees
    expect(check(coffee, 'Son 75 pesos.')).toBe(true); // coffee and cake
    expect(check(coffee, 'Son 55 pesos de cambio.', ['Tengo 100 pesos.'])).toBe(true);
    expect(check(coffee, 'Hay 7 mesas.')).toBe(true);
    expect(check(['Your first price is ₹250; you will not go below ₹120'], '200 रुपये।')).toBe(true);
    expect(check(['Your first price is ₹250; you will not go below ₹120'], '80 रुपये।')).toBe(false);
  });

  it('checks clock times, on a 12- or 24-hour face, and allows times inside a stated range', () => {
    const train = ['The next direct train leaves at 14 h 21 from voie 7'];
    expect(check(train, 'Le train part à 14 h 21.')).toBe(true);
    expect(check(train, 'Le train part à 2:21.')).toBe(true);
    expect(check(train, 'Le train part à 15 h 10.')).toBe(false);
    expect(check(train, 'Le trajet dure 2 h.')).toBe(true); // a duration, not a time
    const breakfast = ['Breakfast is from 7:00 to 9:30.'];
    expect(check(breakfast, 'El desayuno es a las 8.')).toBe(true);
    expect(check(breakfast, 'El desayuno es a las 11.')).toBe(false);
  });

  it('repairs a contradicting sentence once, and never shows the wrong one', async () => {
    const task = await makeTask();
    const model = new FakeModel()
      .stream('Claro. Son 50 pesos. ¿Algo más?\n###\nen: Sure. 50 pesos.\ndone: 1')
      .text('Son 45 pesos.');
    const deltas: string[] = [];
    const turn = await setup(model).taskTurn({
      ...turnInput(task, '¿Cuánto cuesta?'),
      onDelta: (d) => deltas.push(d),
    });
    expect(turn.reply.text).toBe('Claro. Son 45 pesos.');
    expect(deltas.join('')).toBe(turn.reply.text);
    expect(turn.reply.en).toBe('');
    expect(model.calls).toHaveLength(2);
    expect(model.calls[1]!.prompt).toContain('A coffee with milk costs 45 pesos.');
    expect(model.calls[1]!.prompt).toContain('"Son 50 pesos."');
  });

  it('drops the sentence when the repair is wrong again or too slow', async () => {
    const task = await makeTask();
    const wrongAgain = new FakeModel()
      .stream('Claro. Son 50 pesos.\n###\ndone: 1')
      .text('Son 60 pesos.');
    expect((await setup(wrongAgain).taskTurn(turnInput(task, 'Hola'))).reply.text).toBe('Claro.');
    const slow = new FakeModel().stream('Son 50 pesos.\n###\ndone: 1').text(NEVER);
    const turn = await setup(slow, { factRepairMs: 10 }).taskTurn(turnInput(task, 'Hola'));
    expect(turn.reply.text).toBe('Un momento, por favor.');
  });
});

describe('time limits', () => {
  /** Streams the given text, then hangs until aborted — or for good, if it ignores signals. */
  class HangingModel extends FakeModel {
    aborted = false;
    constructor(private readonly said: string) {
      super();
    }
    override async *streamText(options: GenerateOptions): AsyncIterable<string> {
      options.signal?.addEventListener('abort', () => (this.aborted = true));
      yield this.said;
      await NEVER();
    }
  }

  it('returns the reply when the judge is too slow, and judges on the next turn', async () => {
    const task = await makeTask();
    let judgeSignal: AbortSignal | undefined;
    const model = new FakeModel()
      .stream('Claro, un café con leche.', '¿Algo más?\n###\ndone: none')
      .object(
        'task_judge',
        (o: GenerateOptions) => {
          judgeSignal = o.signal;
          return NEVER();
        },
        {
          checks: [
            { step: 1, evidence: 'Quiero un café con leche.', done: true },
            { step: 2, evidence: 'none', done: false },
          ],
          understood: true,
        },
      );
    const tutor = setup(model, { judgeMs: 10 });
    const first = await tutor.taskTurn(turnInput(task, 'Quiero un café con leche.'));
    expect(first.reply.text).toBe('Claro, un café con leche.');
    expect(first.criteriaMet).toEqual([false, false]);
    expect(judgeSignal?.aborted).toBe(true); // the server is freed
    const second = await tutor.taskTurn(turnInput(task, 'Gracias.', ['Quiero un café con leche.']));
    expect(model.count('task_judge')).toBe(2); // owed from the turn before, though this one reported its state
    expect(second.criteriaMet).toEqual([true, false]);
  });

  it('says when the line is complete, before the goal check has answered', async () => {
    const task = await makeTask();
    const order: string[] = [];
    // No state block, so a judge call follows — and this judge never answers in time.
    const model = new FakeModel().stream('Claro, un café con leche.').object('task_judge', () => {
      order.push('judge asked');
      return NEVER();
    });
    const turn = await setup(model, { judgeMs: 10 }).taskTurn({
      ...turnInput(task, 'Quiero un café con leche.'),
      onDelta: () => order.push('delta'),
      onReplyEnd: () => order.push('reply end'),
    });
    order.push('resolved');
    expect(turn.reply.text).toBe('Claro, un café con leche.');
    expect(order).toEqual(['delta', 'reply end', 'judge asked', 'resolved']);
  });

  it('says the line is complete as soon as the state block starts, and only once', async () => {
    const task = await makeTask();
    let ends = 0;
    const model = new FakeModel().stream('Claro.', '\n###\n', 'done: none\nunderstood: yes');
    await setup(model).taskTurn({ ...turnInput(task, 'Hola'), onReplyEnd: () => ends++ });
    expect(ends).toBe(1);
  });

  it('does not announce an unconfirmed finish, stops asking after two time-outs, and lets the debrief judge', async () => {
    const task = await makeTask();
    const claim = 'Claro.\n###\ndone: 1, 2';
    const model = new FakeModel().stream(claim, claim, claim).object('task_judge', NEVER, NEVER);
    const tutor = setup(model, { judgeMs: 10, debriefMs: 10 });
    const one = await tutor.taskTurn(turnInput(task, 'Uno'));
    expect(one.goalMet).toBe(false);
    const two = await tutor.taskTurn(turnInput(task, 'Dos', ['Uno']));
    expect(two.goalMet).toBe(true); // claimed twice, and cannot be checked
    const judged = model.count('task_judge');
    await tutor.taskTurn(turnInput(task, 'Tres', ['Uno', 'Dos']));
    expect(model.count('task_judge')).toBe(judged);
    await tutor.debrief({
      task,
      history: turnInput(task, '', ['Uno', 'Dos']).history,
      state,
      context,
    });
    expect(model.count('task_judge')).toBe(judged + 1);
  });

  it('gives up on a state block that never ends once the line is complete', async () => {
    const task = await makeTask();
    const model = new HangingModel('Claro.\n###\nen: Of cou');
    const turn = await setup(model, { stateMs: 10 }).taskTurn(turnInput(task, 'Hola'));
    expect(turn.reply.text).toBe('Claro.');
    expect(turn.reply.en).toBe(''); // half a translation is not shown
    expect(model.aborted).toBe(true);
    expect(model.count('task_judge')).toBe(0);
  });

  it('cancelling during the judge rejects as aborted', async () => {
    const task = await makeTask();
    const controller = new AbortController();
    const model = new FakeModel().stream('Claro.').object('task_judge', () => {
      controller.abort();
      return NEVER();
    });
    await expect(
      setup(model).taskTurn({ ...turnInput(task, 'Hola'), signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'aborted' });
  });

  it('debrief: calls run together, and a stuck one costs only its own part', async () => {
    const task = await makeTask();
    let running = 0;
    let most = 0;
    const slowly =
      <T>(value: T) =>
      async () => {
        most = Math.max(most, ++running);
        await new Promise((r) => setTimeout(r, 5));
        running--;
        return value;
      };
    const model = new FakeModel()
      .object('debrief_analysis', NEVER)
      .object('debrief_grade_analytic', slowly({ range: 'A1', accuracy: 'A1', interaction: 'A1' }))
      .object('debrief_grade_holistic', slowly({ level: 'A1', end: 'middle' }))
      .object('task_judge', slowly({ checks: [], understood: true }));
    const d = await setup(model, { debriefMs: 60 }).debrief({
      task,
      history: turnInput(task, '', ['Quiero un café con leche, por favor.']).history,
      state,
      context,
    });
    expect(most).toBe(3);
    expect(d.passes).toEqual([1.5, 1.5]);
    expect(d.errors).toEqual([]);
    expect(d.measures.tokens).toBe(7);
    expect(d.wentWell).not.toBe('');
  });

  it('within settles on the caller’s abort even if the work ignores its signal', async () => {
    const controller = new AbortController();
    const waiting = within(60_000, NEVER, controller.signal);
    controller.abort();
    expect(await waiting).toBeUndefined();
    expect(await within(1000, async () => 7)).toBe(7);
    expect(await within(1000, async () => Promise.reject(new Error('x')))).toBeUndefined();
  });
});

describe('gradeProduction', () => {
  const text =
    'Yo quiero un café con leche. Mi amigo trabaja en la ciudad. La casa es grande y tengo un perro. Hoy como pan con mi madre en la mesa.';
  const input = {
    lang: 'es' as const,
    text,
    prompt: 'Talk about your day.',
    skill: 'speaking' as const,
    state,
    context,
  };

  it('grades with two independent passes and counts errors, in two calls', async () => {
    const model = new FakeModel()
      .object('grade_text_analytic', { range: 'A1', accuracy: 'A2', coherence: 'A1', errors: 2 })
      .object('debrief_grade_holistic', { level: 'A1', end: 'high' });
    const g = await setup(model).gradeProduction({ ...input, timing: { durationMs: 12000 } });
    expect(model.calls).toHaveLength(2);
    expect(g.level).toBeCloseTo(1.8, 1);
    expect(g.confidence).toBeGreaterThan(0.9);
    expect(g.measures.errorsPer100).toBeGreaterThan(0);
    expect(g.measures.wordsPerMinute).toBeGreaterThan(0);
    for (const call of model.calls) expect(call.prompt).toContain('Talk about your day.');
  });

  it('without a model, with a failing one, or on empty text: measures only, confidence 0', async () => {
    for (const model of [null, new FakeModel()]) {
      const g = await setup(model).gradeProduction(input);
      expect(g).toMatchObject({ level: 1.2, confidence: 0 });
      expect(g.measures.tokens).toBeGreaterThan(20);
    }
    const unused = new FakeModel();
    expect((await setup(unused).gradeProduction({ ...input, text: ' ' })).confidence).toBe(0);
    expect(unused.calls).toHaveLength(0);
  });

  it('one stuck pass lowers confidence; cancelling rejects', async () => {
    const model = new FakeModel()
      .object('grade_text_analytic', NEVER)
      .object('debrief_grade_holistic', { level: 'A1', end: 'middle' });
    const g = await setup(model, { gradeMs: 20 }).gradeProduction(input);
    expect(g.level).toBe(1.5);
    expect(g.confidence).toBeCloseTo(0.35, 2);
    const controller = new AbortController();
    const pending = setup(
      new FakeModel().object('grade_text_analytic', NEVER).object('debrief_grade_holistic', NEVER),
    ).gradeProduction({ ...input, signal: controller.signal });
    setTimeout(() => controller.abort(), 5);
    await expect(pending).rejects.toBeInstanceOf(ModelError);
  });
});
