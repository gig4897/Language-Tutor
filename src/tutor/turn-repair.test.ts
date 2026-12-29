/**
 * Two things a turn puts right without holding the learner up: a line that broke off
 * mid-sentence, and a word no pack knows (a model's typo). Scripted models; no network.
 */
import { describe, expect, it } from 'vitest';
import { ModelError } from '@/contracts';
import type { ChatMessage, GenerateOptions, TaskContent } from '@/contracts';
import type { Limits } from './ctx';
import { wholeSentences } from './util';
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
import { capFor } from './ctx';
import { ES_LEXICON, ES_PACKS, ES_TASK } from './testing/fixtures';
import { createTutor } from './tutor';

const state = makeState('es');
const context = makeContext('es', { level: 1.2, cefrLabel: 'A1' });
const BLOCK = '\n###\nen: Sure, a coffee with milk.\ndone: 1\nunderstood: yes';
const OPENING = { text: 'Hola, buenos días.', en: 'Hello, good morning.' };

/** A model whose stream can stop part-way: after `chunks`, it throws `error` (or just ends). */
class BreakingModel extends FakeModel {
  private breaks: Array<{ chunks: string[]; error?: Error }> = [];
  breakNext(chunks: string[], error?: Error): this {
    this.breaks.push({ chunks, error });
    return this;
  }
  override async *streamText(options: GenerateOptions): AsyncIterable<string> {
    const next = this.breaks.shift();
    if (!next) {
      yield* super.streamText(options);
      return;
    }
    for (const chunk of next.chunks) yield chunk;
    if (next.error) throw next.error;
  }
}

function setup(model: FakeModel, limits: Partial<Limits> = {}) {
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

async function begin(model: FakeModel, limits: Partial<Limits> = {}) {
  model.object('task_opening', OPENING);
  const tutor = setup(model, limits);
  const task = (await tutor.realise(
    makePlan('es', 'task', { seed: { taskId: ES_TASK.id }, skills: ['speaking', 'listening'] }),
    state,
    context,
  )) as TaskContent;
  const history: ChatMessage[] = [{ role: 'assistant', content: task.opening.text }];
  const turn = (learnerSaid: string, onDelta?: (text: string) => void) =>
    tutor.taskTurn({ task, history, learnerSaid, state, context, onDelta });
  return { tutor, task, turn };
}

const textCalls = (model: FakeModel) => model.calls.filter((c) => c.via === 'text');
const spellingCalls = (model: FakeModel) =>
  textCalls(model).filter((c) => c.prompt.includes('may be misspelled'));

describe('a word no pack knows gets one short spelling repair', () => {
  it('puts a typo right, and the corrected line is what the turn returns', async () => {
    const model = new FakeModel();
    const { turn } = await begin(model);
    model.stream(`Claro, un cafée con leche.${BLOCK}`).text('Claro, un café con leche.');
    const streamed: string[] = [];
    const result = await turn('Quiero un café con leche.', (d) => streamed.push(d));
    // The learner saw the line as the model wrote it; the turn settles on the corrected one.
    expect(streamed.join('')).toBe('Claro, un cafée con leche.');
    expect(result.reply.text).toBe('Claro, un café con leche.');
    expect(result.reply.tokens.find((t) => t.surface === 'café')).toMatchObject({ gloss: 'coffee' });
    expect(result.reply.en).toBe('Sure, a coffee with milk.'); // the meaning has not changed
    expect(result.criteriaMet[0]).toBe(true);
    const calls = spellingCalls(model);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.prompt).toContain('These words may be misspelled: cafée');
    expect(calls[0]!.prompt).toContain('Do not change, add, remove or reorder any other word');
  });

  it('keeps the line as it was when the "repair" changes anything else', async () => {
    const model = new FakeModel();
    const { turn } = await begin(model);
    // The model rewrites the sentence instead of fixing one word.
    model.stream(`Claro, un cafée con leche.${BLOCK}`).text('Por supuesto, aquí tiene su café.');
    const result = await turn('Quiero un café con leche.');
    expect(result.reply.text).toBe('Claro, un cafée con leche.');
    // Asked once; the same word in the next turn is not asked about again.
    model.stream(`Un cafée, sí.${BLOCK}`);
    const again = await turn('¿Un café?');
    expect(again.reply.text).toBe('Un cafée, sí.');
    expect(spellingCalls(model)).toHaveLength(1);
  });

  it('keeps the line when the repair swaps the word for one that is not close, or still unknown', async () => {
    const model = new FakeModel();
    const { turn } = await begin(model);
    model.stream(`Claro, un cafée con leche.${BLOCK}`).text('Claro, un agua con leche.');
    expect((await turn('Quiero un café con leche.')).reply.text).toBe('Claro, un cafée con leche.');
    model.stream(`Claro, un lechhe.${BLOCK}`).text('Claro, un lechhhe.');
    expect((await turn('Quiero leche.')).reply.text).toBe('Claro, un lechhe.');
  });

  it('never holds the reply up: a slow or failing repair leaves the line as written', async () => {
    const slow = new FakeModel();
    const a = await begin(slow, { spellMs: 30 });
    slow
      .stream(`Claro, un cafée con leche.${BLOCK}`)
      .text(() => new Promise<string>((resolve) => setTimeout(() => resolve('Claro, un café con leche.'), 2000)));
    const started = Date.now();
    const result = await a.turn('Quiero un café con leche.');
    expect(Date.now() - started).toBeLessThan(1000);
    expect(result.reply.text).toBe('Claro, un cafée con leche.');

    const failing = new FakeModel();
    const b = await begin(failing);
    failing.stream(`Claro, un cafée con leche.${BLOCK}`).text(new ModelError('network', 'down'));
    expect((await b.turn('Quiero un café con leche.')).reply.text).toBe('Claro, un cafée con leche.');
  });

  it('does not ask about names, numbers, words of the scenario, or what the learner said', async () => {
    const model = new FakeModel();
    const { turn } = await begin(model);
    // Habana: the café's name, from the scenario. Zacatlán: capitalised, a name. 45: a number.
    model.stream(`El café La Habana está en Zacatlán. Son 45 pesos.${BLOCK}`);
    const first = await turn('¿Dónde está el café?');
    expect(first.reply.text).toContain('Zacatlán');
    // "frappuchino" is the learner's own word: echoed back, not the model's typo.
    model.stream(`Un frappuchino, claro.${BLOCK}`);
    await turn('Quiero un frappuchino.');
    expect(spellingCalls(model)).toHaveLength(0);
  });

  it('a line with many unknown words is not treated as a line of typos', async () => {
    const model = new FakeModel();
    const { turn } = await begin(model);
    model.stream(`El café tiene chilaquiles, enfrijoladas y molletes con leche.${BLOCK}`);
    const result = await turn('¿Qué tiene?');
    expect(result.reply.text).toBe('El café tiene chilaquiles, enfrijoladas y molletes con leche.');
    expect(spellingCalls(model)).toHaveLength(0);
  });
});

describe('a line that is not in the language at all', () => {
  it('working notes that leaked into the answer: the line is asked for once more and used', async () => {
    const model = new FakeModel();
    const { turn } = await begin(model);
    // As seen from a real model: the tail of its reasoning, in place of the line.
    model.stream('er a Rennes !" (14 words). Fits < 30 words constraint. 3. Final check done.');
    model.text('Claro, un café con leche.');
    const result = await turn('Quiero un café con leche.');
    expect(result.reply.text).toBe('Claro, un café con leche.');
    expect(textCalls(model).filter((c) => c.prompt.includes('Write only what YOU say next'))).toHaveLength(1);
  });

  it('keeps the line when asking again does no better', async () => {
    const model = new FakeModel();
    const { turn } = await begin(model);
    model.stream('Sure thing, here is your coffee with milk, friend.');
    model.text('Of course, one coffee with milk coming right up.');
    const result = await turn('Quiero un café con leche.');
    expect(result.reply.text).toBe('Sure thing, here is your coffee with milk, friend.');
  });

  it('stops asking again once that has twice made no difference: the packs are then the limit', async () => {
    const model = new FakeModel();
    const { turn } = await begin(model);
    const reasks = () => textCalls(model).filter((c) => c.prompt.includes('Write only what YOU say next')).length;
    for (let i = 0; i < 4; i++) {
      model.stream(`Zub zubzub wex wexwex ${i}.${BLOCK}`);
      if (i < 2) model.text('Zub wexwex zubzub wex qux.');
      const result = await turn('Hola.');
      expect(result.reply.text).toBe(`Zub zubzub wex wexwex ${i}.`);
    }
    expect(reasks()).toBe(2);
  });

  it('a line with a few unknown words among known ones is left alone', async () => {
    const model = new FakeModel();
    const { turn } = await begin(model);
    model.stream(`Tenemos chilaquiles, enfrijoladas y molletes con café y leche.${BLOCK}`);
    const result = await turn('¿Qué tiene?');
    expect(result.reply.text).toBe('Tenemos chilaquiles, enfrijoladas y molletes con café y leche.');
    expect(textCalls(model).filter((c) => c.prompt.includes('Write only what YOU say next'))).toHaveLength(0);
  });
});

describe('a line that broke off is not passed off as the reply', () => {
  it('a stream that fails mid-word: the line is asked for once more, whole', async () => {
    const model = new BreakingModel();
    const { turn } = await begin(model);
    model.breakNext(['Claro, un ca'], new ModelError('network', 'The connection dropped.'));
    model.text('Claro, un café con leche.');
    const result = await turn('Quiero un café con leche.');
    expect(result.reply.text).toBe('Claro, un café con leche.');
    expect(textCalls(model).some((c) => c.prompt.includes('Write only what YOU say next'))).toBe(true);
  });

  it('keeps the sentences that were finished and drops the half one, with no extra call', async () => {
    const model = new BreakingModel();
    const { turn } = await begin(model);
    model.breakNext(['Claro. Un café con le'], new ModelError('network', 'The connection dropped.'));
    const before = textCalls(model).length;
    const result = await turn('Quiero un café con leche.');
    expect(result.reply.text).toBe('Claro.');
    expect(textCalls(model).filter((c) => c.prompt.includes('Write only what YOU say next'))).toHaveLength(0);
    expect(textCalls(model).length - before).toBeLessThanOrEqual(1); // at most the goal check's fallback
  });

  it('when the line cannot be had at all, the turn fails with the stream’s own error', async () => {
    const model = new BreakingModel();
    const { turn } = await begin(model);
    model.breakNext(['Claro, un ca'], new ModelError('network', 'The connection dropped.'));
    model.text(new ModelError('network', 'Still down.'));
    await expect(turn('Quiero un café con leche.')).rejects.toMatchObject({
      code: 'network',
      message: 'The connection dropped.',
    });
  });

  it('a stream that fails after the line was complete keeps the line', async () => {
    const model = new BreakingModel();
    const { turn } = await begin(model);
    model.breakNext(
      ['Claro, un café con leche.', '\n###\nen: Sure'],
      new ModelError('network', 'The connection dropped.'),
    );
    const result = await turn('Quiero un café con leche.');
    expect(result.reply.text).toBe('Claro, un café con leche.');
  });

  it('a model that has been sending its state block and then stops mid-word was cut off', async () => {
    const model = new BreakingModel();
    const { turn } = await begin(model);
    model.stream(`Sí, claro.${BLOCK}`);
    await turn('¿Tiene café?');
    // No error this time: the stream just ends, without the block and without ending the sentence.
    model.breakNext(['Un café con le']);
    model.text('Un café con leche, claro.');
    const result = await turn('Quiero un café con leche.');
    expect(result.reply.text).toBe('Un café con leche, claro.');
  });

  it('a model that never sends the block and does not punctuate is taken at its word', async () => {
    const model = new BreakingModel();
    const { turn } = await begin(model);
    model.breakNext(['Claro, un café con leche']);
    const result = await turn('Quiero un café con leche.');
    expect(result.reply.text).toBe('Claro, un café con leche');
    expect(textCalls(model).filter((c) => c.prompt.includes('Write only what YOU say next'))).toHaveLength(0);
  });
});

describe('a line cut off by the token limit is never the reply', () => {
  // The first turn: the model has no record of sending its state block, so only its own report
  // that it ran out of room says the line is not whole.
  const AR_LEXICON = 'أهلًا وسهلًا بالتأكيد يا سيدي قهوة بالحليب حالًا هل تريد السكر'
    .split(' ')
    .map((word, i) => lexEntry('ar', i + 1, word, 'noun', `word ${i + 1}`));
  async function arabic(model: FakeModel, level = 1.2) {
    const arState = makeState('ar');
    const arContext = makeContext('ar', { level });
    const arTask = { ...ES_TASK, id: 'task:ar:order-coffee', tutorFacts: [] };
    model.object('task_opening', { text: 'أهلًا وسهلًا.', en: 'Welcome.' });
    const tutor = createTutor(
      {
        model,
        content: fakeContent({ lexicon: AR_LEXICON, tasks: [arTask] }),
        tools: fakeTools(AR_LEXICON),
        engine: fakeEngine({ knownB: 0.9 }),
      },
      { now: () => 0 },
    );
    const task = (await tutor.realise(
      makePlan('ar', 'task', { seed: { taskId: arTask.id }, skills: ['speaking'] }),
      arState,
      arContext,
    )) as TaskContent;
    const deltas: string[] = [];
    const turn = () =>
      tutor.taskTurn({
        task,
        history: [{ role: 'assistant', content: task.opening.text }],
        learnerSaid: 'أريد قهوة بالحليب من فضلك يا صديقي العزيز اليوم',
        state: arState,
        context: arContext,
        onDelta: (d) => deltas.push(d),
      });
    return { turn, deltas };
  }
  const HALF = 'بالتأكيد يا سيدي قهوة بالحل';

  it.each([1.2, 3])('Arabic, level %s: half a line is asked for once more', async (level) => {
    const model = new FakeModel();
    const { turn } = await arabic(model, level);
    model.truncateNext().stream(HALF).text('قهوة بالحليب؟ حالًا.');
    const result = await turn();
    expect(result.reply.text).toBe('قهوة بالحليب؟ حالًا.');
    const again = textCalls(model).filter((c) => c.prompt.includes('Write only what YOU say next'));
    expect(again).toHaveLength(1);
  });

  it('Arabic: finished sentences are kept, the half one is dropped and never shown when held back', async () => {
    const model = new FakeModel();
    const { turn, deltas } = await arabic(model, 3); // from A2 only whole sentences are released
    model.truncateNext().stream(`هل تريد السكر؟ ${HALF}`);
    const result = await turn();
    expect(result.reply.text).toBe('هل تريد السكر؟');
    expect(deltas.join('').trim()).toBe('هل تريد السكر؟');
  });

  it.each([1.2, 3])('Arabic, level %s: with nothing whole to show, the turn fails', async (level) => {
    const model = new FakeModel();
    const { turn } = await arabic(model, level);
    model.truncateNext().stream(HALF).text(HALF);
    // The re-ask is cut off as well.
    const original = model.generateText.bind(model);
    model.generateText = async (options) => {
      const text = await original({ ...options, onFinish: undefined });
      options.onFinish?.({ truncated: true });
      return text;
    };
    await expect(turn()).rejects.toMatchObject({ code: 'bad-output' });
    expect(textCalls(model)).toHaveLength(1); // asked again once, not over and over
  });

  it('a model that does not stream is held to the same', async () => {
    const model = new FakeModel({ streaming: false });
    const { turn } = await arabic(model);
    const original = model.generateText.bind(model);
    let first = true;
    model.generateText = async (options) => {
      const text = await original({ ...options, onFinish: undefined });
      options.onFinish?.({ truncated: first });
      first = false;
      return text;
    };
    model.text(HALF, 'حالًا.');
    expect((await turn()).reply.text).toBe('حالًا.');
  });

  it('running out inside the state block leaves the line alone but drops the half translation', async () => {
    const model = new FakeModel();
    const { turn } = await begin(model);
    model.truncateNext().stream('Claro, un café con leche.\n###\nen: Sure, a cof');
    const result = await turn('Quiero un café con leche.');
    expect(result.reply.text).toBe('Claro, un café con leche.');
    expect(result.reply.en).toBeFalsy();
  });

  it('knows a finished sentence in every script', () => {
    for (const [text, whole] of [
      ['Hola. Un ca', 'Hola.'],
      ['ठीक है। दूध के सा', 'ठीक है।'],
      ['ঠিক আছে। দুধ দি', 'ঠিক আছে।'],
      ['好的。一杯咖', '好的。'],
      ['هل تريد السكر؟ قهو', 'هل تريد السكر؟'],
      ['Claro. Son 3.', 'Claro.'], // may have been going to be 3.50
      ['Un ca', ''],
    ] as const)
      expect(wholeSentences(text, true)).toBe(whole);
  });

  it('gives scripts that take more tokens a larger cap', () => {
    expect(capFor('es', 600)).toBe(600);
    for (const lang of ['zh', 'ar', 'hi', 'bn'] as const)
      expect(capFor(lang, 600)).toBeGreaterThan(600);
    expect(capFor('hi', 600)).toBeGreaterThan(capFor('ar', 600));
  });
});
