/**
 * Task variations and kinds (rule 6): the scenario the tutor returns is the one played this
 * time, and the conversation is carried the way its kind needs. Scripted models; no network.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TaskContent, TaskScenario } from '@/contracts';
import { zTaskScenario } from '@/contracts';
import { judgePrompt, kindRules } from '../prompts/task';
import {
  FakeModel,
  fakeContent,
  fakeEngine,
  fakeTools,
  makeContext,
  makePlan,
  makeState,
} from '../testing/fakes';
import { ES_LEXICON, ES_PACKS, ES_TASK } from '../testing/fixtures';
import { createTutor } from '../tutor';
import { playScenario } from './variation';

const state = makeState('es');
const context = makeContext('es', { level: 1.4, cefrLabel: 'A1' });

const COFFEE: TaskScenario = {
  ...ES_TASK,
  variations: [
    {
      id: 'in-a-hurry',
      twist: 'Your bus leaves in ten minutes. You need something quick, and the bill straight away',
      tutorFacts: ['A coffee with milk costs 50 pesos before 9.', 'An espresso is ready in a minute.'],
      goal: 'Order something that can be served at once, pay, and be gone within five minutes.',
      usefulChunks: [{ text: 'Tengo prisa.', en: "I'm in a hurry." }],
    },
    {
      id: 'no-change',
      twist: 'You only have a 500-peso note.',
      successCriteria: ['The learner asked whether they can pay with a large note'],
    },
    { id: 'quiet-morning', twist: 'The café is empty this morning and the barista is chatty.' },
    {
      id: 'new-prices',
      twist: 'The prices went up this morning, and the oat milk has come in.',
      tutorFacts: ['A coffee with milk costs 60 pesos.', ' There is oat milk today, for 10 pesos more. ', 'a coffee with milk costs 60 pesos.'],
      factsReplace: true,
    },
    { id: 'knows-nothing', twist: 'A trainee is at the counter today and has to ask about everything.', factsReplace: true },
    {
      id: 'the-owner',
      twist: 'The owner is serving this morning and likes to talk about the café’s history.',
      tutorRole: '  Doña Carmen, the owner, who has   run the café for forty years ',
      tutorFacts: ['The café opened in 1952.'],
    },
    {
      id: 'two-people',
      twist: 'A new waiter cannot help you, and has to fetch the owner.',
      tutorRole: 'First a waiter who is new; then Doña Carmen, the owner.',
      learnerRole: ' A regular  who has come to complain ',
    },
  ],
};

const PARTY: TaskScenario = {
  ...ES_TASK,
  id: 'task:es:party',
  title: 'Make small talk at a party',
  kind: 'personal',
  learnerRole: 'a guest who knows only the host',
  tutorRole: "Julián, 34, the host's cousin, easy-going and curious",
  goal: 'Get to know another guest: find out three things about him and tell him about yourself.',
  successCriteria: ['Introduces themselves', 'Asks at least three questions'],
  tutorFacts: [
    'Julián is a nurse at the hospital',
    'He comes from Puebla and plays bass in a band',
    'People say tú from the start at a party like this',
  ],
  variations: [
    {
      id: 'shy-guest',
      twist: 'Tonight the guest next to you is Marta, who is shy and answers in three words.',
      tutorFacts: [
        'Marta, 29, is an architect from Mérida; she arrived two months ago',
        'She opens up if she is asked about surfing',
      ],
      goal: 'Keep the conversation going: find out three things about Marta.',
    },
    {
      // The variation says who the character is: that is used, not a name guessed from its facts.
      id: 'the-neighbour',
      twist: 'Tonight you end up next to the neighbour from upstairs, who came down to complain and stayed.',
      tutorRole: 'Rosa, 61, the neighbour from upstairs, dry and funny',
      tutorFacts: ['The music has been too loud twice this month', 'Rosa taught chemistry for thirty years'],
    },
    {
      // The same person in another mood: nothing about him is dropped.
      id: 'tired-host',
      twist: 'It is late and the cousin has been cooking all day.',
      tutorRole: 'Julián, 34, the host’s cousin, worn out and short of words tonight',
    },
    {
      // Another person, but the first is still spoken of: what is known about him stays.
      id: 'his-sister',
      twist: 'Julián has gone to fetch ice; his sister keeps you company.',
      tutorRole: 'Inés, Julián’s younger sister',
      tutorFacts: ['Inés studies law in Guadalajara'],
    },
    {
      // Both said: the role is the variation's, and so is every fact.
      id: 'a-stranger',
      twist: 'You have come to the wrong party. Nobody here knows the host.',
      tutorRole: 'Beto, a guest at the party next door',
      tutorFacts: ['Beto works in a bank', 'This is his sister’s birthday'],
      factsReplace: true,
    },
  ],
};

const DEBATE: TaskScenario = {
  ...ES_TASK,
  id: 'task:es:debate',
  title: 'Disagree about a film',
  kind: 'discussion',
  tutorRole: 'Elena, a friend who loved the film',
  goal: 'Say what you thought of the film, with reasons, and react to her view.',
  successCriteria: ['Gives an opinion with a reason', 'Responds to an objection'],
  tutorFacts: ['Elena loved the ending', 'She admits the middle drags'],
};

const PHARMACY: TaskScenario = { ...COFFEE, id: 'task:es:ask-a-pharmacist', title: 'Ask for something for a headache', tutorRole: 'The pharmacist, calm and exact', variations: [] };

function setup(model: FakeModel | null, tasks: TaskScenario[] = [COFFEE, PARTY, DEBATE, PHARMACY]) {
  return createTutor(
    {
      model,
      content: fakeContent({ ...ES_PACKS, tasks }),
      tools: fakeTools(ES_LEXICON),
      engine: fakeEngine({ knownB: 0.9 }),
    },
    { now: () => 0 },
  );
}

const OPENING = { text: 'Hola, buenos días.', en: 'Hello, good morning.' };

async function realise(taskId: string, variationId?: string) {
  const model = new FakeModel().object('task_opening', OPENING);
  const content = (await setup(model).realise(
    makePlan('es', 'task', { seed: { taskId, variationId }, skills: ['speaking', 'listening'] }),
    state,
    context,
  )) as TaskContent;
  expect(content.kind).toBe('task');
  return { content, model };
}

describe('a task played as written', () => {
  it('is the pack scenario itself, with no variation and no twist', async () => {
    const { content, model } = await realise(COFFEE.id);
    expect(content.scenario).toEqual(COFFEE);
    expect(content.variationId).toBeUndefined();
    expect(content.twist).toBeUndefined();
    expect('variationId' in content).toBe(false);
    expect(content.systemPrompt).not.toContain('THIS TIME');
    expect(model.last('task_opening')!.prompt).not.toContain('THIS TIME');
  });

  it('falls back to the task as written when the plan names a variation the pack does not have', async () => {
    const { content } = await realise(COFFEE.id, 'gone-from-the-pack');
    expect(content.scenario).toEqual(COFFEE);
    expect(content.variationId).toBeUndefined();
    expect(content.twist).toBeUndefined();
  });
});

describe('a variation is merged into the scenario that is played', () => {
  it('adds the twist to the scene, puts its facts first, and takes its goal and phrases', async () => {
    const { content, model } = await realise(COFFEE.id, 'in-a-hurry');
    expect(content.variationId).toBe('in-a-hurry');
    expect(content.twist).toBe(
      'Your bus leaves in ten minutes. You need something quick, and the bill straight away.',
    );
    const s = content.scenario;
    expect(s.id).toBe(COFFEE.id);
    expect(s.setting.scene).toBe(`${COFFEE.setting.scene} ${content.twist}`);
    // Its facts add to the task's own, and come first: where two disagree the first is right.
    expect(s.tutorFacts).toEqual([
      'A coffee with milk costs 50 pesos before 9.',
      'An espresso is ready in a minute.',
      'A coffee with milk costs 45 pesos.',
      'There is no oat milk today.',
    ]);
    expect(s.goal).toBe(
      'Order something that can be served at once, pay, and be gone within five minutes.',
    );
    // A new goal without checks of its own is checked against itself, never the old steps —
    // in clauses the learner does: "Pay" alone is not a step, and stays with its neighbour.
    expect(s.successCriteria).toEqual([
      'Order something that can be served at once, pay',
      'Be gone within five minutes',
    ]);
    expect(s.usefulChunks).toEqual([{ text: 'Tengo prisa.', en: "I'm in a hurry." }]);
    // The pack's own scenario is left as it was.
    expect(COFFEE.setting.scene).toBe(ES_TASK.setting.scene);

    // The character is told, in the opening and in the standing rules.
    expect(model.last('task_opening')!.prompt).toContain('THIS TIME: Your bus leaves in ten minutes.');
    expect(content.systemPrompt).toContain('THIS TIME: Your bus leaves in ten minutes.');
    expect(content.systemPrompt).toContain('the one listed first is right');
    expect(content.systemPrompt).toContain('50 pesos before 9');
    expect(content.systemPrompt).toContain(`THE LEARNER'S GOAL (never mention it): ${s.goal}`);
    expect(content.systemPrompt).toContain('1. Order something that can be served at once');
    expect(content.systemPrompt).not.toContain('The learner ordered a coffee with milk');
    // The turn budget follows the steps actually in play.
    expect(content.maxTurns).toBeGreaterThanOrEqual(4);
  });

  it('keeps what the variation does not change', async () => {
    const { content } = await realise(COFFEE.id, 'no-change');
    const s = content.scenario;
    expect(s.goal).toBe(COFFEE.goal);
    expect(s.successCriteria).toEqual(['The learner asked whether they can pay with a large note']);
    expect(s.tutorFacts).toEqual(COFFEE.tutorFacts);
    expect(s.usefulChunks).toEqual(COFFEE.usefulChunks);
    expect(s.setting.scene).toBe(`${COFFEE.setting.scene} You only have a 500-peso note.`);

    const quiet = (await realise(COFFEE.id, 'quiet-morning')).content;
    expect(quiet.scenario.successCriteria).toEqual(COFFEE.successCriteria);
    expect(quiet.scenario.goal).toBe(COFFEE.goal);
    expect(quiet.twist).toBe('The café is empty this morning and the barista is chatty.');
  });

  it('when the twist puts someone else in the character’s place, the first person’s facts go', async () => {
    const { content } = await realise(PARTY.id, 'shy-guest');
    const s = content.scenario;
    expect(s.tutorRole).toBe('Marta');
    expect(s.tutorFacts).toEqual([
      'Marta, 29, is an architect from Mérida; she arrived two months ago',
      'She opens up if she is asked about surfing',
      'People say tú from the start at a party like this',
    ]);
    expect(content.systemPrompt).toContain('YOUR CHARACTER: Marta');
    expect(content.systemPrompt).not.toContain('Julián');
    expect(content.systemPrompt).not.toContain('nurse');
    expect(s.successCriteria).toEqual([
      'Keep the conversation going',
      'Find out three things about Marta',
    ]);
  });

  it('factsReplace: the variation’s facts are the whole truth, and the task’s own are gone', async () => {
    const { content, model } = await realise(COFFEE.id, 'new-prices');
    // Trimmed, and said once.
    expect(content.scenario.tutorFacts).toEqual(['A coffee with milk costs 60 pesos.', 'There is oat milk today, for 10 pesos more.']);
    expect(content.systemPrompt).toContain('60 pesos');
    expect(content.systemPrompt).not.toContain('45 pesos');
    expect(content.systemPrompt).not.toContain('no oat milk');
    expect(model.last('task_opening')!.prompt).not.toContain('45 pesos');
    // Everything else about the task is as written.
    expect(content.scenario.goal).toBe(COFFEE.goal);
    expect(content.scenario.successCriteria).toEqual(COFFEE.successCriteria);
    expect(content.scenario.tutorRole).toBe(COFFEE.tutorRole);
    // The pack's own scenario is untouched.
    expect(COFFEE.tutorFacts).toEqual(ES_TASK.tutorFacts);

    // With no facts of its own, the character knows none: the task's are still dropped.
    const none = playScenario(COFFEE, 'knows-nothing').scenario;
    expect(none.tutorFacts).toEqual([]);
    expect(() => zTaskScenario.parse(none)).not.toThrow();
    // Without the flag, a variation's facts only lead the task's.
    expect(playScenario(COFFEE, 'in-a-hurry').scenario.tutorFacts).toHaveLength(4);
  });

  it('tutorRole: the variation says who the character is, and that is who the tutor plays', async () => {
    const { content, model } = await realise(COFFEE.id, 'the-owner');
    const role = 'Doña Carmen, the owner, who has run the café for forty years';
    expect(content.scenario.tutorRole).toBe(role);
    expect(content.systemPrompt).toContain(`YOUR CHARACTER: ${role}`);
    expect(model.last('task_opening')!.prompt).toContain(`You are ${role}. The person you are talking to is `);
    expect(content.systemPrompt).not.toContain('the barista at the counter');
    // The task's facts are about the café, not about a person who has gone: they stay.
    expect(content.scenario.tutorFacts).toEqual(['The café opened in 1952.', 'A coffee with milk costs 45 pesos.', 'There is no oat milk today.']);
  });

  it('the opening line is asked for by someone who knows who needs what', async () => {
    const { model } = await realise(COFFEE.id);
    const opening = model.last('task_opening')!.prompt;
    expect(opening).toContain(`You are ${COFFEE.tutorRole}. The person you are talking to is ${COFFEE.learnerRole}.`);
    expect(opening).toContain(`What they have come for (never mention it, and never say their part of the conversation): ${COFFEE.goal}`);
    expect(opening).toContain('Never ask them for the thing they have come to ask you for');
    // Between friends nobody has come for anything.
    const party = await realise(PARTY.id);
    expect(PARTY.kind).toBe('personal');
    expect(party.model.last('task_opening')!.prompt).not.toContain('They are the one who needs something');
  });

  it('a character who deals in medicines gives only the doses it was given', async () => {
    const { content } = await realise(PHARMACY.id);
    expect(content.systemPrompt).toContain('Never state a dose, a strength or how often to take a medicine unless it is in THINGS YOUR CHARACTER KNOWS');
    expect((await realise(COFFEE.id)).content.systemPrompt).not.toContain('Never state a dose');
  });

  it('a role that is two people is given as written, and they are played without name labels', async () => {
    const { content, model } = await realise(COFFEE.id, 'two-people');
    const opening = model.last('task_opening')!.prompt;
    expect(content.systemPrompt).toContain('YOUR CHARACTER: First a waiter who is new; then Doña Carmen, the owner.');
    // Who the learner is can change as well; the task's own description would then be untrue.
    expect(content.scenario.learnerRole).toBe('A regular who has come to complain');
    expect(content.systemPrompt).toContain('THE LEARNER PLAYS: A regular who has come to complain');
    expect(content.systemPrompt).not.toContain(COFFEE.learnerRole);
    expect(opening).toContain('The person you are talking to is A regular who has come to complain.');
    expect(opening).toContain('You play more than one person, one at a time: First a waiter who is new; then Doña Carmen, the owner. The person');
    for (const prompt of [content.systemPrompt, opening]) {
      expect(prompt).toContain('be only one of them in each turn');
      expect(prompt).toContain('Never write a name or a label in front of a line');
      expect(prompt).not.toMatch(/\bYou are (?:First|Two|Do)\b/);
    }
    // The task as written has one character, and is not told about a second.
    const plain = await realise(COFFEE.id);
    expect(plain.content.systemPrompt).not.toContain('more than one person');
  });

  it('tutorRole is used in preference to a name guessed from the wording, and the first person’s facts go with them', () => {
    const neighbour = playScenario(PARTY, 'the-neighbour').scenario;
    // Guessing from the first fact would have found no name at all ("The music …").
    expect(neighbour.tutorRole).toBe('Rosa, 61, the neighbour from upstairs, dry and funny');
    expect(neighbour.tutorFacts).toEqual([
      'The music has been too loud twice this month',
      'Rosa taught chemistry for thirty years',
      'People say tú from the start at a party like this',
    ]);

    // The same person in another mood keeps everything that is known about him.
    const tired = playScenario(PARTY, 'tired-host').scenario;
    expect(tired.tutorRole).toBe('Julián, 34, the host’s cousin, worn out and short of words tonight');
    expect(tired.tutorFacts).toEqual(PARTY.tutorFacts);

    // Another person, with the first still spoken of: his facts are still true and stay.
    const sister = playScenario(PARTY, 'his-sister').scenario;
    expect(sister.tutorRole).toBe('Inés, Julián’s younger sister');
    expect(sister.tutorFacts).toEqual(['Inés studies law in Guadalajara', ...PARTY.tutorFacts]);

    // Role and facts both stated: nothing is guessed and nothing of the task's is carried over.
    const stranger = playScenario(PARTY, 'a-stranger').scenario;
    expect(stranger.tutorRole).toBe('Beto, a guest at the party next door');
    expect(stranger.tutorFacts).toEqual(['Beto works in a bank', 'This is his sister’s birthday']);

    for (const played of [neighbour, tired, sister, stranger]) expect(() => zTaskScenario.parse(played)).not.toThrow();
  });

  it('with neither said, a plain swap of character is still recognised from the wording', () => {
    const played = playScenario(PARTY, 'shy-guest').scenario;
    expect(played.tutorRole).toBe('Marta');
    expect(played.tutorFacts.some((fact) => fact.includes('Julián'))).toBe(false);
  });

  it('the debrief and the goal check judge the goal that was played', async () => {
    const { content } = await realise(COFFEE.id, 'in-a-hurry');
    const prompt = judgePrompt
      .build(content.scenario, [{ who: 'learner', text: 'Un café, por favor. Tengo prisa.' }])
      .map((m) => m.content)
      .join('\n');
    expect(prompt).toContain('be gone within five minutes');
    expect(prompt).toContain('1. Order something that can be served at once, pay\n2. Be gone within five minutes');
    expect(prompt).not.toContain('find out what it costs');
  });

  it('every authored variation merges into a scenario that is still valid', () => {
    const root = resolve(__dirname, '../../..');
    let checked = 0;
    for (const lang of ['zh', 'hi', 'es', 'ar', 'fr', 'bn', 'pt']) {
      const tasks = zTaskScenario
        .array()
        .parse(JSON.parse(readFileSync(resolve(root, `content/${lang}/tasks.json`), 'utf8')));
      for (const task of tasks) {
        for (const variation of task.variations ?? []) {
          const played = playScenario(task, variation.id);
          const where = `${task.id}#${variation.id}`;
          expect(() => zTaskScenario.parse(played.scenario), where).not.toThrow();
          expect(played.variationId, where).toBe(variation.id);
          expect(played.scenario.setting.scene, where).toContain(played.twist!);
          expect(played.scenario.successCriteria.length, where).toBeGreaterThanOrEqual(1);
          expect(played.scenario.successCriteria.length, where).toBeLessThanOrEqual(4);
          // Its own facts are all there, ahead of the task's — and alone when it says so.
          const own = [...new Set((variation.tutorFacts ?? []).map((f) => f.trim()).filter(Boolean))];
          expect(played.scenario.tutorFacts.slice(0, own.length), where).toEqual(own);
          if (variation.factsReplace) expect(played.scenario.tutorFacts, where).toEqual(own);
          // The character it names is the character played.
          if (variation.tutorRole?.trim())
            expect(played.scenario.tutorRole, where).toBe(variation.tutorRole.replace(/\s+/g, ' ').trim());
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(1500);
  });
});

describe('the conversation is carried the way its kind needs', () => {
  it('a situation gets no extra rules', async () => {
    const { content } = await realise(COFFEE.id);
    expect(kindRules(COFFEE)).toBeNull();
    expect(content.systemPrompt).not.toContain('PERSONAL CONVERSATION');
    expect(content.systemPrompt).not.toContain('THIS IS A DISCUSSION');
  });

  it('personal: the character asks follow-up questions, shares a little, and leaves the talking to the learner', async () => {
    const { content } = await realise(PARTY.id);
    const prompt = content.systemPrompt;
    expect(prompt).toContain('THIS IS A PERSONAL CONVERSATION');
    expect(prompt).toMatch(/ask ONE follow-up question/);
    expect(prompt).toMatch(/share a little about yourself: one short sentence, taken from THINGS YOUR CHARACTER KNOWS/);
    expect(prompt).toMatch(/Leave most of the talking to the learner/);
    expect(prompt).not.toContain('THIS IS A DISCUSSION');
    // The facts it may share from are there, and the standing rules still hold.
    expect(prompt).toContain('Julián is a nurse at the hospital');
    expect(prompt).toContain('Never correct, praise, explain or comment on their language');
    expect(prompt.indexOf('THINGS YOUR CHARACTER KNOWS')).toBeLessThan(
      prompt.indexOf('THIS IS A PERSONAL CONVERSATION'),
    );
  });

  it('discussion: the character holds a view, concedes good points, and keeps turns short', async () => {
    const { content } = await realise(DEBATE.id);
    const prompt = content.systemPrompt;
    expect(prompt).toContain('THIS IS A DISCUSSION');
    expect(prompt).toMatch(/Give ONE reason at a time/);
    expect(prompt).toMatch(/concede it plainly and briefly/);
    expect(prompt).toMatch(/Do not give in at once/);
    expect(prompt).toMatch(/one or two short sentences/);
    expect(prompt).not.toContain('PERSONAL CONVERSATION');
    expect(prompt).toContain('Elena loved the ending');
  });

  it('the kind rules reach the model on every turn of the conversation', async () => {
    const model = new FakeModel().object('task_opening', OPENING);
    const tutor = setup(model);
    const task = (await tutor.realise(
      makePlan('es', 'task', { seed: { taskId: PARTY.id, variationId: 'shy-guest' } }),
      state,
      context,
    )) as TaskContent;
    model.stream('Soy Marta.\n###\nen: I am Marta.\ndone: none\nunderstood: yes');
    const turn = await tutor.taskTurn({
      task,
      history: [{ role: 'assistant', content: task.opening.text }],
      learnerSaid: 'Hola, soy Ana. ¿Y tú?',
      state,
      context,
    });
    expect(turn.reply.text).toBe('Soy Marta.');
    const sent = model.calls.find((c) => c.via === 'stream')!.prompt;
    expect(sent).toContain('THIS IS A PERSONAL CONVERSATION');
    expect(sent).toContain('THIS TIME: Tonight the guest next to you is Marta');
    expect(sent).toContain('YOUR CHARACTER: Marta');
  });
});
