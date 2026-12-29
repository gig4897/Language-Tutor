import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModelError } from '@/contracts/model';
import { SpeechError } from '@/contracts/speech';
import type { ActivityPlan, NewEvent, TaskContent, TaskDebrief, TaskTurnResult, Tutor } from '@/contracts';
import type { ActivityOutcome } from '../stream/types';
import { judgedSteps } from './conversation';
import TaskActivity from './task';
import { CAFE, deferred, fakeSpeech, learnerOf, makePlan, makeServices, renderActivity, resetA11y, sentenceOf, sessionSpy, setA11y, taskContent } from './testing';
import type { FakeSpeech, SessionSpy } from './testing';

afterEach(() => {
  cleanup();
  resetA11y();
});

type TurnInput = Parameters<Tutor['taskTurn']>[0];
type Turn = TaskTurnResult | Error | ((input: TurnInput) => Promise<TaskTurnResult>);

const reply = (text: string, stepsDone: number, extra: Partial<TaskTurnResult> = {}): TaskTurnResult => {
  const criteriaMet = CAFE.successCriteria.map((_, i) => i < stepsDone);
  return { reply: sentenceOf(text, `English of ${text}`), criteriaMet, goalMet: criteriaMet.every(Boolean), ...extra };
};

const DEBRIEF: TaskDebrief = {
  goalMet: true,
  level: 1.4,
  confidence: 0.7,
  wentWell: 'You asked for the bill in a full sentence.',
  errors: [
    { said: 'Vous avez croissants', corrected: 'Vous avez des croissants ?', note: 'The plural article des cannot be dropped.', category: 'grammar', itemId: 'gram:fr:indefinite-articles', skill: 'writing' },
    { said: 'Je veux un café', corrected: 'Je voudrais un café.', note: 'Je voudrais is more polite.', category: 'register', skill: 'writing' },
  ],
  measures: { tokens: 12, lexicalDiversity: 2.1, lexicalSophistication: 1, errorsPer100: 16 },
};

interface Mounted {
  onDone: ReturnType<typeof vi.fn<(outcome: ActivityOutcome) => void>>;
  session: SessionSpy;
  speech: FakeSpeech;
  taskTurn: ReturnType<typeof vi.fn<Tutor['taskTurn']>>;
  debrief: ReturnType<typeof vi.fn<Tutor['debrief']>>;
  user: ReturnType<typeof userEvent.setup>;
}

function mount(turns: Turn[], options: { debrief?: TaskDebrief | Error; speech?: FakeSpeech; maxTurns?: number; content?: Partial<TaskContent>; plan?: Partial<ActivityPlan> } = {}): Mounted {
  const speech = options.speech ?? fakeSpeech({ canListen: false });
  const queue = [...turns];
  const taskTurn = vi.fn<Tutor['taskTurn']>(async (input) => {
    const next = queue.shift();
    if (!next) throw new Error('no scripted turn left');
    if (next instanceof Error) throw next;
    if (typeof next === 'function') return next(input);
    for (const word of next.reply.text.split(' ')) input.onDelta?.(`${word} `);
    return next;
  });
  const debrief = vi.fn<Tutor['debrief']>(async () => {
    const result = options.debrief ?? DEBRIEF;
    if (result instanceof Error) throw result;
    return result;
  });
  const base = makeServices({ speech }, { model: true });
  const services = { ...base, tutor: { ...base.tutor, taskTurn, debrief } };
  const { state, context } = learnerOf(services);
  const onDone = vi.fn<(outcome: ActivityOutcome) => void>();
  const session = sessionSpy();
  renderActivity(
    <TaskActivity plan={makePlan('task', 'fr', options.plan)} content={taskContent({ ...(options.maxTurns ? { maxTurns: options.maxTurns } : {}), ...options.content })} state={state} context={context} onDone={onDone} />,
    services,
    session,
  );
  return { onDone, session, speech, taskTurn, debrief, user: userEvent.setup() };
}

const start = async (user: Mounted['user']) => {
  await user.click(await screen.findByRole('button', { name: 'Start' }));
  await screen.findByRole('list', { name: 'Conversation' });
};
const field = () => screen.findByRole('textbox');
const say = async (user: Mounted['user'], text: string) => {
  await user.type(await field(), `${text}{Enter}`);
};
const rows = (who: 'tutor' | 'learner') => Array.from(document.querySelectorAll(`[data-who="${who}"]`)).map((node) => node.textContent ?? '');
const types = (events: NewEvent[]) => events.map((event) => event.type);

describe('briefing', () => {
  it('sets the scene and the goal, keeps the phrases folded away, and can be set aside', async () => {
    const { user, session, onDone } = mount([]);
    expect(screen.getByRole('heading', { name: 'Order at a café' })).toBeInTheDocument();
    expect(screen.getByText('A café terrace on rue Montorgueil, Paris')).toBeInTheDocument();
    expect(screen.getByText('A customer who wants a hot drink')).toBeInTheDocument();
    expect(screen.getByText('A brisk but friendly Parisian waiter')).toBeInTheDocument();
    const goal = screen.getByRole('region', { name: 'Your goal' });
    expect(within(goal).getByText('Get a hot drink and something to eat, then pay.')).toBeInTheDocument();
    expect(within(goal).getAllByRole('listitem')).toHaveLength(3);
    // Rule 11: nothing is handed over before the learner has tried.
    expect(screen.queryByText("Je voudrais un café, s'il vous plaît.")).not.toBeInTheDocument();
    expect(screen.queryByText(/There are no croissants left/)).not.toBeInTheDocument();
    const phrases = screen.getByRole('button', { name: /Useful phrases/ });
    expect(phrases).toHaveAttribute('aria-expanded', 'false');
    await user.click(phrases);
    expect(screen.getByText("Je voudrais un café, s'il vous plaît.")).toBeInTheDocument();
    expect(screen.getByText("I'd like a coffee, please.")).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Not now' }));
    expect(session.setAsides).toBe(1);
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe('a task that comes round again', () => {
  const TWIST = 'Your train leaves in fifteen minutes. You need something quick, and the bill straight away.';
  const HURRY: Partial<TaskContent> = {
    // As the tutor returns it: the variation merged into the scenario, the twist closing the scene.
    scenario: {
      ...CAFE,
      setting: { ...CAFE.setting, scene: `${CAFE.setting.scene} ${TWIST}` },
      goal: 'Order something that can be served at once and pay.',
      successCriteria: ['Orders something quick', 'Pays'],
    },
    variationId: 'in-a-hurry',
    twist: TWIST,
  };

  it('says plainly what is different this time, once, in the briefing and during the conversation', async () => {
    const { user } = mount([reply('Tout de suite.', 1)], { content: HURRY, plan: { seed: { taskId: CAFE.id, variationId: 'in-a-hurry' } } });
    const twist = screen.getByTestId('task-twist');
    expect(twist).toHaveTextContent(`This time: ${TWIST}`);
    // The scene is shown without it: nothing is said twice.
    expect(screen.getByText('It is nine in the morning. The waiter comes over.')).toBeInTheDocument();
    expect(screen.getAllByText(new RegExp('Your train leaves in fifteen minutes'))).toHaveLength(1);
    // The goal and steps are the ones played this time.
    const goal = screen.getByRole('region', { name: 'Your goal' });
    expect(within(goal).getByText('Order something that can be served at once and pay.')).toBeInTheDocument();
    expect(within(goal).getAllByRole('listitem')).toHaveLength(2);

    await start(user);
    expect(screen.getByTestId('task-twist')).toHaveTextContent(`This time: ${TWIST}`);
  });

  it('a task played as written shows no twist', () => {
    mount([]);
    expect(screen.queryByTestId('task-twist')).not.toBeInTheDocument();
    expect(screen.queryByText(/This time/)).not.toBeInTheDocument();
  });

  it('records which variation was played, so that the next time is another', async () => {
    const { user, onDone } = mount([reply('Merci !', 2)], { content: HURRY, plan: { seed: { taskId: CAFE.id, variationId: 'in-a-hurry' } } });
    await start(user);
    await say(user, "Un café et l'addition, s'il vous plaît");
    await screen.findByTestId('went-well');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    const outcome = onDone.mock.calls[0]?.[0] as ActivityOutcome;
    expect(outcome.events.at(-1)).toMatchObject({ type: 'activity.completed', taskId: CAFE.id, variationId: 'in-a-hurry', goalMet: true });
  });

  it('records the task as written when that is what was played, whatever the plan asked for', async () => {
    // The pack no longer has the planned variation: the tutor returned the task as written.
    const { user, onDone } = mount([reply('Merci !', 3)], { plan: { seed: { taskId: CAFE.id, variationId: 'gone-from-the-pack' } } });
    await start(user);
    await say(user, "Bonjour, un café et l'addition");
    await screen.findByTestId('went-well');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    const completed = (onDone.mock.calls[0]?.[0] as ActivityOutcome).events.at(-1)!;
    expect(completed).toMatchObject({ type: 'activity.completed', taskId: CAFE.id });
    expect('variationId' in completed).toBe(false);
  });
});

describe('a goal that is one thing to do', () => {
  // As the tutor returns it when a goal does not come apart into steps: the goal is its own one step.
  const GOAL = 'Find terms for a six-month stay that you can afford — rent, deposit, advance payment — or decide to walk away.';
  const ONE: Partial<TaskContent> = { scenario: { ...CAFE, goal: GOAL, successCriteria: [GOAL.slice(0, -1)] } };
  const one = (text: string, done: boolean): TaskTurnResult => ({ reply: sentenceOf(text, `English of ${text}`), criteriaMet: [done], goalMet: done });

  it('is said once in the briefing: no list under it that repeats it, and nothing to count', () => {
    mount([], { content: ONE });
    const goal = screen.getByRole('region', { name: 'Your goal' });
    expect(within(goal).getAllByText(/Find terms for a six-month stay/)).toHaveLength(1);
    expect(within(goal).queryByRole('list')).not.toBeInTheDocument();
    expect(goal).not.toHaveTextContent(/\d of \d/);
    expect(goal).toHaveTextContent(`Your goal${GOAL} — not yet`);
    expect(goal.querySelectorAll('[data-met="false"]')).toHaveLength(1);
  });

  it('carries its own tick through the conversation, and the session line counts turns, not "0 of 1 steps"', async () => {
    const { user, session } = mount([one('Le loyer est de 900 euros.', false), one('D’accord, 850 avec deux mois de caution.', true)], { content: ONE });
    await start(user);
    await say(user, 'Bonjour, c’est combien par mois ?');
    await waitFor(() => expect(rows('tutor')).toHaveLength(2));
    const goal = screen.getByRole('region', { name: 'Your goal' });
    expect(goal).not.toHaveTextContent(/\d of \d/);
    expect(goal).not.toHaveTextContent('Done');
    expect(within(goal).getByRole('status')).toBeEmptyDOMElement();
    expect(session.summaries.at(-1)).toBe('Order at a café — 1 turn');

    await say(user, 'C’est trop. 850 ?');
    expect(await screen.findByRole('heading', { name: 'You got it done' })).toBeInTheDocument();
    expect(goal.querySelectorAll('[data-met="true"]')).toHaveLength(1);
    expect(goal).toHaveTextContent(`Your goalDone${GOAL} — done`);
    expect(within(goal).getByRole('status')).toHaveTextContent('Goal reached.');
    // In the transcript the tick is the goal's, not "a step".
    expect(screen.getByTestId('step-met')).toHaveTextContent(`Done: ${GOAL.slice(0, -1)}`);
    expect(screen.getByTestId('step-met')).not.toHaveTextContent('Step done');
    expect(session.summaries.at(-1)).toBe('Order at a café — goal reached');
  });

  it('when it was not reached, the debrief does not speak of steps or list the goal again', async () => {
    const { user } = mount([one('Le loyer est de 900 euros.', false), one('Non, désolé.', false)], { content: ONE, maxTurns: 2, debrief: { ...DEBRIEF, goalMet: false } });
    await start(user);
    await say(user, 'Bonjour');
    await waitFor(() => expect(rows('tutor')).toHaveLength(2));
    await say(user, '850 ?');
    expect(await screen.findByRole('heading', { name: 'Not all the way there this time' })).toBeInTheDocument();
    const review = screen.getByRole('region', { name: 'How it went' });
    expect(review).toHaveTextContent('What you managed to say still counts.');
    expect(review).not.toHaveTextContent('The steps you did');
    expect(review).not.toHaveTextContent('Find terms for a six-month stay');
    // The goal itself is still there, above, unticked.
    const goal = screen.getByRole('region', { name: 'Your goal' });
    expect(goal).toHaveTextContent(`${GOAL} — not yet`);
    expect(goal).not.toHaveTextContent(/\d of \d/);
  });

  it('when the look back finds it done after all, the note speaks of the goal, not of "every step"', async () => {
    const { user } = mount([one('Le loyer est de 900 euros.', false), one('Bon, 850.', false)], { content: ONE, maxTurns: 2 });
    await start(user);
    await say(user, 'Bonjour');
    await waitFor(() => expect(rows('tutor')).toHaveLength(2));
    await say(user, '850 ?');
    expect(await screen.findByRole('heading', { name: 'You got it done' })).toBeInTheDocument();
    expect(screen.getByTestId('judgement-note')).toHaveTextContent('Looking back over the whole conversation, the goal was reached. That look back is the one that counts.');
    expect(screen.getByRole('region', { name: 'Your goal' }).querySelectorAll('[data-met="true"]')).toHaveLength(1);
  });

  it('a single authored step that says more than the goal is still listed — without a count', async () => {
    const authored: Partial<TaskContent> = { scenario: { ...CAFE, goal: 'Come away with a room you can afford.', successCriteria: ['Agrees a rent, a deposit and a date with the landlord'] } };
    const { user } = mount([one('D’accord.', true)], { content: authored });
    const goal = screen.getByRole('region', { name: 'Your goal' });
    expect(within(goal).getByText('Come away with a room you can afford.')).toBeInTheDocument();
    expect(within(goal).getAllByRole('listitem')).toHaveLength(1);
    expect(within(goal).getByRole('listitem')).toHaveTextContent('Agrees a rent, a deposit and a date with the landlord — not yet');
    expect(goal).not.toHaveTextContent(/\d of \d/);
    await start(user);
    await say(user, '850 euros, deux mois de caution, le premier mars ?');
    await screen.findByRole('heading', { name: 'You got it done' });
    const during = screen.getByRole('region', { name: 'Your goal' });
    expect(during).toHaveTextContent('Your goalDoneCome away with a room you can afford.');
    expect(during.querySelectorAll('[data-met="true"]')).toHaveLength(1);
    expect(within(during).getByRole('status')).toHaveTextContent('Done: Agrees a rent, a deposit and a date with the landlord.');
  });
});

describe('where the goal stands is decided in one place', () => {
  const steps = CAFE.successCriteria;

  it('judgedSteps: live ticks during the conversation, the look back once it is in', () => {
    expect(judgedSteps(steps, [true, false], undefined)).toEqual({ met: [true, false, false], revised: 'none' });
    expect(judgedSteps(steps, [true, true, true], { goalMet: true })).toEqual({ met: [true, true, true], revised: 'none' });
    expect(judgedSteps(steps, [true, true, false], { goalMet: true })).toEqual({ met: [true, true, true], revised: 'completed' });
    expect(judgedSteps(steps, [true, false, false], { goalMet: false })).toEqual({ met: [true, false, false], revised: 'none' });
    expect(judgedSteps(steps, [true, true, true], { goalMet: false })).toEqual({ met: [], revised: 'withdrawn' });
    expect(judgedSteps([], [], { goalMet: true })).toEqual({ met: [], revised: 'none' });
  });

  it('when the look back finds the goal done, the tracker and the debrief both say so, and the difference is explained once', async () => {
    // Two of three steps were ticked along the way; the review of the whole conversation finds all done.
    const { user, session } = mount([reply('Très bien.', 2), reply('Voilà.', 2)], { maxTurns: 2 });
    await start(user);
    await say(user, 'Bonjour, je veux un café');
    await waitFor(() => expect(rows('tutor')).toHaveLength(2));
    await say(user, "L'addition");
    expect(await screen.findByRole('heading', { name: 'You got it done' })).toBeInTheDocument();
    const goal = screen.getByRole('region', { name: 'Your goal' });
    expect(within(goal).getByText('3 of 3')).toBeInTheDocument();
    expect(within(goal).queryByText('2 of 3')).not.toBeInTheDocument();
    expect(goal.querySelectorAll('[data-met="true"]')).toHaveLength(3);
    expect(screen.getAllByTestId('judgement-note')).toHaveLength(1);
    expect(screen.getByTestId('judgement-note')).toHaveTextContent('Looking back over the whole conversation, every step was done. That look back is the one that counts.');
    expect(session.summaries.at(-1)).toBe('Order at a café — goal reached');
  });

  it('when the look back finds the goal not reached, nothing on screen claims it was', async () => {
    const { user, session, onDone } = mount([reply('Merci !', 3)], { debrief: { ...DEBRIEF, goalMet: false } });
    await start(user);
    await say(user, "Bonjour, un café et l'addition");
    expect(await screen.findByRole('heading', { name: 'Not all the way there this time' })).toBeInTheDocument();
    const goal = screen.getByRole('region', { name: 'Your goal' });
    expect(within(goal).queryByText('3 of 3')).not.toBeInTheDocument();
    expect(goal.querySelectorAll('[data-met="true"]')).toHaveLength(0);
    expect(screen.queryByRole('heading', { name: 'You got it done' })).not.toBeInTheDocument();
    expect(screen.getByTestId('judgement-note')).toHaveTextContent('Looking back over the whole conversation, the goal was not fully reached.');
    expect(session.summaries.at(-1)).not.toMatch(/goal reached/);
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect((onDone.mock.calls[0]?.[0] as ActivityOutcome).events.at(-1)).toMatchObject({ type: 'activity.completed', goalMet: false });
  });

  it('when both agree there is nothing to explain', async () => {
    const { user } = mount([reply('Merci !', 3)]);
    await start(user);
    await say(user, "Bonjour, un café et l'addition");
    expect(await screen.findByRole('heading', { name: 'You got it done' })).toBeInTheDocument();
    expect(screen.queryByTestId('judgement-note')).not.toBeInTheDocument();
  });
});

describe('conversation', () => {
  it('opens with the tutor’s line, streams the reply and marks the step it confirmed', async () => {
    const held = deferred<TaskTurnResult>();
    const { user, speech, taskTurn, session } = mount([
      async (input) => {
        input.onDelta?.('Bonjour ! ');
        input.onDelta?.('Et avec');
        return held.promise;
      },
    ]);
    await start(user);
    expect(rows('tutor')).toHaveLength(1);
    expect(rows('tutor')[0]).toContain('Vous désirez');
    expect(speech.spoken).toEqual(['Bonjour ! Vous désirez ?']);

    await say(user, 'Bonjour, un café');
    expect(rows('learner')[0]).toContain('Bonjour, un café');
    // The reply shows as it arrives, and can be stopped.
    const arriving = await screen.findByTestId('reply-arriving');
    await waitFor(() => expect(arriving).toHaveTextContent('Bonjour ! Et avec'));
    expect(within(arriving).getByRole('button', { name: 'Stop' })).toBeInTheDocument();
    expect(taskTurn.mock.calls[0]?.[0]).toMatchObject({ learnerSaid: 'Bonjour, un café', history: [{ role: 'assistant', content: 'Bonjour ! Vous désirez ?' }] });

    await act(async () => held.resolve(reply('Bonjour ! Et avec ça ?', 1)));
    await waitFor(() => expect(rows('tutor')).toHaveLength(2));
    expect(screen.queryByTestId('reply-arriving')).not.toBeInTheDocument();
    expect(screen.getByTestId('step-met')).toHaveTextContent('Greets the waiter before ordering');
    const goal = screen.getByRole('region', { name: 'Your goal' });
    expect(within(goal).getByText('1 of 3')).toBeInTheDocument();
    expect(within(goal).getByRole('status')).toHaveTextContent('Step done: Greets the waiter before ordering');
    // Spoken aloud once it is whole, and the stream is told what to keep if the learner leaves now.
    expect(speech.spoken).toEqual(['Bonjour ! Vous désirez ?', 'Bonjour ! Et avec ça ?']);
    expect(session.checkpoints.at(-1)?.at(-1)).toMatchObject({ type: 'activity.completed', completed: false });
    expect(session.summaries.at(-1)).toBe('Order at a café — 1 of 3 steps');
  });

  it('keeps the message when a turn fails, and retries it without losing the transcript', async () => {
    const { user, taskTurn } = mount([new ModelError('network', 'Failed to fetch', 'Could not reach the model — check the address.'), reply('Très bien.', 2)]);
    await start(user);
    await say(user, 'Je voudrais un café');
    const alert = await screen.findByText('Your model could not be reached');
    expect(alert).toBeInTheDocument();
    expect(screen.getByText(/Could not reach the model — check the address\./)).toBeInTheDocument();
    expect(screen.getByText(/nothing has been lost/)).toBeInTheDocument();
    expect(rows('learner')).toEqual([expect.stringContaining('Je voudrais un café')]);
    expect(screen.getByText('Not answered yet')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(rows('tutor')).toHaveLength(2));
    expect(rows('learner')).toHaveLength(1);
    expect(screen.queryByText('Your model could not be reached')).not.toBeInTheDocument();
    expect(taskTurn).toHaveBeenCalledTimes(2);
    expect(taskTurn.mock.calls[1]?.[0]).toMatchObject({ learnerSaid: 'Je voudrais un café', history: [{ role: 'assistant' }] });
  });

  it('lets the learner change a message that was not answered', async () => {
    const { user } = mount([new ModelError('bad-output', 'no reply'), reply('Oui.', 1)]);
    await start(user);
    await say(user, 'Bonjur');
    await screen.findByText('The model did not give a usable reply');
    await user.click(screen.getByRole('button', { name: 'Change my message' }));
    expect(rows('learner')).toHaveLength(0);
    const box = await field();
    expect(box).toHaveValue('Bonjur');
    await user.clear(box);
    await say(user, 'Bonjour');
    await waitFor(() => expect(rows('tutor')).toHaveLength(2));
    expect(rows('learner')).toEqual([expect.stringContaining('Bonjour')]);
  });

  it('can stop waiting for a slow reply and get the message back', async () => {
    const never = deferred<TaskTurnResult>();
    const { user, taskTurn } = mount([() => never.promise]);
    await start(user);
    await say(user, 'Un café');
    await user.click(await screen.findByRole('button', { name: 'Stop' }));
    expect(screen.queryByTestId('reply-arriving')).not.toBeInTheDocument();
    expect(rows('learner')).toHaveLength(0);
    expect(await field()).toHaveValue('Un café');
    expect(taskTurn.mock.calls[0]?.[0].signal?.aborted).toBe(true);
  });

  it('says so, calmly, when the model is slow to start replying', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const never = deferred<TaskTurnResult>();
      const { user } = mount([() => never.promise]);
      await start(user);
      await say(user, 'Un café');
      const arriving = await screen.findByTestId('reply-arriving');
      expect(arriving).not.toHaveTextContent('taking its time');
      await act(async () => {
        vi.advanceTimersByTime(8500);
      });
      expect(arriving).toHaveTextContent('Your model is taking its time. You can wait, or stop and send it again.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('says what is happening when the line has arrived but the turn is not settled yet', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const held = deferred<TaskTurnResult>();
      const { user } = mount([
        async (input) => {
          input.onDelta?.('Très bien.');
          return held.promise; // the goal check is still running
        },
      ]);
      await start(user);
      await say(user, 'Un café');
      const arriving = await screen.findByTestId('reply-arriving');
      await waitFor(() => expect(arriving).toHaveTextContent('Très bien.'));
      expect(arriving).not.toHaveTextContent('Working out');
      await act(async () => {
        vi.advanceTimersByTime(5500);
      });
      expect(arriving).toHaveTextContent('Working out where that leaves the conversation. You can start writing your reply.');
      // Typing ahead is possible; sending waits for the turn to settle.
      await user.type(await field(), 'Et un croissant');
      expect(screen.getByRole('button', { name: 'Wait for the reply' })).toHaveAttribute('aria-disabled', 'true');
      await act(async () => held.resolve(reply('Très bien.', 1)));
      await waitFor(() => expect(rows('tutor')).toHaveLength(2));
      expect(await field()).toHaveValue('Et un croissant');
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens the learner’s turn as soon as the reply is complete, and sends a held message when the turn settles', async () => {
    const first = deferred<TaskTurnResult>();
    const { user, taskTurn } = mount([
      async (input) => {
        input.onDelta?.('Bonjour ! Et avec ça ?');
        // The line is on screen in full; the goal check is still running.
        (input as { onReplyEnd?: () => void }).onReplyEnd?.();
        return first.promise;
      },
      reply('Très bien.', 2),
    ]);
    await start(user);
    await say(user, 'Bonjour, un café');
    const arriving = await screen.findByTestId('reply-arriving');
    await waitFor(() => expect(arriving).toHaveTextContent('Bonjour ! Et avec ça ?'));
    // Nothing left to stop, and the send button is live again.
    expect(within(arriving).queryByRole('button', { name: 'Stop' })).toBeNull();
    await user.type(await field(), 'Un croissant');
    const send = screen.getByRole('button', { name: 'Send' });
    expect(send).not.toHaveAttribute('aria-disabled', 'true');
    await user.click(send);
    // Held, shown as theirs, not yet with the tutor — and only one message can be held.
    expect(document.querySelector('[data-status="queued"]')).toHaveTextContent('Un croissant');
    expect(taskTurn).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Wait for the reply' })).toHaveAttribute('aria-disabled', 'true');

    await act(async () => first.resolve(reply('Bonjour ! Et avec ça ?', 1)));
    await waitFor(() => expect(taskTurn).toHaveBeenCalledTimes(2));
    // The held message went out after the reply it answers, with the right history.
    expect(taskTurn.mock.calls[1]?.[0]).toMatchObject({ learnerSaid: 'Un croissant' });
    expect(taskTurn.mock.calls[1]?.[0].history.map((message) => message.content)).toEqual(['Bonjour ! Vous désirez ?', 'Bonjour, un café', 'Bonjour ! Et avec ça ?']);
    await waitFor(() => expect(rows('tutor')).toHaveLength(3));
    expect(rows('learner')).toHaveLength(2);
    expect(document.querySelector('[data-status="queued"]')).toBeNull();
  });

  it('a held message can be taken back, and is handed back if the turn before it fails', async () => {
    const first = deferred<TaskTurnResult>();
    const { user, taskTurn } = mount([
      async (input) => {
        input.onDelta?.('Bonjour !');
        (input as { onReplyEnd?: () => void }).onReplyEnd?.();
        return first.promise;
      },
    ]);
    await start(user);
    await say(user, 'Bonjour');
    await waitFor(() => expect(screen.getByTestId('reply-arriving')).toHaveTextContent('Bonjour !'));
    await say(user, 'Un café');
    expect(document.querySelector('[data-status="queued"]')).toHaveTextContent('Un café');
    await user.click(screen.getByRole('button', { name: 'Take it back' }));
    expect(document.querySelector('[data-status="queued"]')).toBeNull();
    expect(await field()).toHaveValue('Un café');

    // Sent again, and this time the turn it follows fails: the words come back to the field.
    await user.clear(await field());
    await say(user, 'Un thé');
    expect(document.querySelector('[data-status="queued"]')).toHaveTextContent('Un thé');
    await act(async () => first.reject(new Error('boom')));
    await screen.findByText('The reply did not arrive');
    expect(document.querySelector('[data-status="queued"]')).toBeNull();
    expect(taskTurn).toHaveBeenCalledTimes(1);
  });

  it('lets any word be tapped for its meaning, and records the lookup', async () => {
    const { user, onDone } = mount([reply('Merci !', 3)]);
    await start(user);
    await user.click(screen.getByRole('button', { name: 'désirez' }));
    expect(await screen.findByRole('dialog', { name: 'Meaning of désirez' })).toHaveTextContent('meaning of désirez');
    await user.keyboard('{Escape}');
    await say(user, 'Bonjour');
    await screen.findByTestId('went-well');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    const outcome = onDone.mock.calls[0]?.[0] as ActivityOutcome;
    expect(outcome.events.at(-1)).toMatchObject({ type: 'item.introduced', itemId: 'lex:fr:désirez|other', source: 'lookup' });
    // A gloss is help with a word, not with the task: the goal still counts.
    expect(types(outcome.events)).toContain('ability.evidence');
  });

  it('shows the one in-flow recast lightly, and nothing else is corrected', async () => {
    const { user } = mount([reply('Désolé, il n’y a plus de croissants.', 1, { inflow: { recast: 'Vous avez des croissants ?' } })]);
    await start(user);
    await say(user, 'Avez croissant vous');
    const recast = await screen.findByTestId('recast');
    expect(recast).toHaveTextContent('Vous avez des croissants ?');
    expect(recast).toHaveTextContent(/not sure what you meant/);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('gives a hint as a start first and the whole phrase only when asked', async () => {
    const { user } = mount([reply('Très bien.', 1)]);
    await start(user);
    await user.click(screen.getByRole('button', { name: 'Hint' }));
    const hint = screen.getByTestId('hint');
    // "Bonjour !" comes first in the scenario's list.
    expect(within(hint).getByTestId('hint-text')).toHaveTextContent('Bo…');
    expect(hint).toHaveTextContent('To say “Hello!”');
    await user.click(within(hint).getByRole('button', { name: 'Another one' }));
    expect(within(hint).getByTestId('hint-text')).toHaveTextContent('Je voudrais …');
    expect(hint).not.toHaveTextContent("s'il vous plaît");
    await user.click(within(hint).getByRole('button', { name: 'Whole phrase' }));
    expect(within(hint).getByTestId('hint-text')).toHaveTextContent("Je voudrais un café, s'il vous plaît.");
    // Sending closes the hint.
    await say(user, "Je voudrais un café, s'il vous plaît.");
    await waitFor(() => expect(rows('tutor')).toHaveLength(2));
    expect(screen.queryByTestId('hint')).not.toBeInTheDocument();
  });
});

describe('ending and debrief', () => {
  it('ends at the goal, looks back once, and reports through onDone exactly once', async () => {
    const { user, onDone, debrief, session } = mount([reply('Très bien.', 2), reply('Merci ! Bonne journée !', 3)]);
    await start(user);
    await say(user, 'Bonjour, je veux un café');
    await waitFor(() => expect(rows('tutor')).toHaveLength(2));
    await say(user, "L'addition, s'il vous plaît");

    expect(await screen.findByText('You asked for the bill in a full sentence.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'You got it done' })).toBeInTheDocument();
    expect(screen.getByText(CAFE.canDo)).toBeInTheDocument();
    expect(screen.getByTestId('corrections-next')).toHaveTextContent('Next, a closer look at two things you said.');
    expect(screen.getByText(/Looked over by Test model/)).toBeInTheDocument();
    // The conversation is over: no composer, no hint.
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hint' })).not.toBeInTheDocument();
    expect(debrief).toHaveBeenCalledTimes(1);
    expect(debrief.mock.calls[0]?.[0]).toMatchObject({ spoken: false, history: [{ role: 'assistant' }, { role: 'user', content: 'Bonjour, je veux un café' }, { role: 'assistant' }, { role: 'user' }, { role: 'assistant', content: 'Merci ! Bonne journée !' }] });
    // The full record is checkpointed as soon as it exists, in case the learner leaves here.
    expect(types(session.checkpoints.at(-1) ?? [])).toContain('production.scored');
    expect(session.summaries.at(-1)).toBe('Order at a café — goal reached');
    expect(onDone).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onDone).toHaveBeenCalledTimes(1);
    const outcome = onDone.mock.calls[0]?.[0] as ActivityOutcome;
    expect(outcome.completed).toBe(true);
    expect(types(outcome.events)).toEqual(['item.introduced', 'error.logged', 'item.introduced', 'error.logged', 'production.scored', 'ability.evidence', 'ability.evidence', 'activity.completed']);
    expect(outcome.events.at(-1)).toMatchObject({ kind: 'task', taskId: CAFE.id, goalMet: true, completed: true, learnerTokens: 9 });
    expect(outcome.events.find((event) => event.type === 'production.scored')).toMatchObject({ skill: 'writing', level: 1.4, confidence: 0.7 });
    expect(outcome.carry?.task?.content.scenario.id).toBe(CAFE.id);
    expect(outcome.carry?.task?.history).toHaveLength(5);
  });

  it('records help: a hint means the goal is not counted as unassisted evidence', async () => {
    const { user, onDone } = mount([reply('Merci !', 3)]);
    await start(user);
    await user.click(screen.getByRole('button', { name: 'Hint' }));
    await say(user, 'Bonjour');
    await screen.findByTestId('went-well');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    const outcome = onDone.mock.calls[0]?.[0] as ActivityOutcome;
    expect(types(outcome.events)).not.toContain('ability.evidence');
    expect(types(outcome.events)).toContain('production.scored');
    expect(outcome.events.at(-1)).toMatchObject({ type: 'activity.completed', goalMet: true });
  });

  it('ends when the turn budget is spent, and says what was and was not done', async () => {
    const { user, onDone } = mount([reply('Oui ?', 1), reply('Pardon ?', 1)], { maxTurns: 2, debrief: { ...DEBRIEF, goalMet: false, errors: [] } });
    await start(user);
    await say(user, 'Bonjour');
    await waitFor(() => expect(rows('tutor')).toHaveLength(2));
    expect(screen.getByText('1 turn left')).toBeInTheDocument();
    await say(user, 'Euh');
    expect(await screen.findByRole('heading', { name: 'Not all the way there this time' })).toBeInTheDocument();
    expect(screen.getByText('This conversation has run its length.')).toBeInTheDocument();
    expect(screen.getByTestId('corrections-next')).toHaveTextContent('Nothing to correct came up this time.');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    const outcome = onDone.mock.calls[0]?.[0] as ActivityOutcome;
    expect(outcome.completed).toBe(true);
    expect(outcome.events.at(-1)).toMatchObject({ goalMet: false, completed: true });
  });

  it('can be ended early: what was said is still looked at, and it counts as not completed', async () => {
    const { user, onDone, session } = mount([reply('Oui ?', 1)], { debrief: { ...DEBRIEF, goalMet: false } });
    await start(user);
    await say(user, 'Bonjour');
    await waitFor(() => expect(rows('tutor')).toHaveLength(2));
    await user.click(screen.getByRole('button', { name: 'End conversation' }));
    expect(screen.getByText('You ended the conversation here.')).toBeInTheDocument();
    await screen.findByTestId('went-well');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    const outcome = onDone.mock.calls[0]?.[0] as ActivityOutcome;
    expect(outcome.completed).toBe(false);
    expect(types(outcome.events)).not.toContain('ability.evidence');
    expect(types(outcome.events)).toContain('error.logged');
    expect(session.setAsides).toBe(0);
  });

  it('ending before a word is said simply sets the task aside', async () => {
    const { user, onDone, session, debrief } = mount([]);
    await start(user);
    await user.click(screen.getByRole('button', { name: 'End conversation' }));
    expect(session.setAsides).toBe(1);
    expect(onDone).not.toHaveBeenCalled();
    expect(debrief).not.toHaveBeenCalled();
  });

  it('does not credit the model with a review it did not make', async () => {
    // What the tutor returns when the model cannot be reached: no grade, no errors, a counted fact as praise.
    const { user } = mount([reply('Oui ?', 1), reply('Pardon ?', 1)], { maxTurns: 2, debrief: { ...DEBRIEF, goalMet: false, confidence: 0, errors: [], wentWell: 'You said “Bonjour” — 1 word of your own.' } });
    await start(user);
    await say(user, 'Bonjour');
    await waitFor(() => expect(rows('tutor')).toHaveLength(2));
    await say(user, 'Euh');
    await screen.findByTestId('went-well');
    expect(screen.getByTestId('corrections-next')).toHaveTextContent('Your model did not get to look this over, so there are no corrections this time.');
    expect(screen.queryByText(/Looked over by/)).not.toBeInTheDocument();
  });

  it('carries on without the review when it cannot be made', async () => {
    const { user, onDone, debrief } = mount([reply('Merci !', 3)], { debrief: new ModelError('unavailable', 'overloaded', 'The model service is down or overloaded right now — try again in a moment.') });
    await start(user);
    await say(user, 'Bonjour');
    expect(await screen.findByRole('heading', { name: 'The model service is busy' })).toBeInTheDocument();
    expect(screen.getByText(/What you said is saved either way/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(debrief).toHaveBeenCalledTimes(2));
    await user.click(await screen.findByRole('button', { name: 'Continue' }));
    const outcome = onDone.mock.calls[0]?.[0] as ActivityOutcome;
    expect(outcome.completed).toBe(true);
    expect(types(outcome.events)).toEqual(['activity.completed']);
  });
});

describe('speaking and typing', () => {
  it('records speech, shows what was heard for editing, and counts it as speaking', async () => {
    const speech = fakeSpeech({ transcripts: [{ text: 'bonjour je voudrais un cafe', durationMs: 3000, pauseRatio: 0.25 }] });
    const { user, onDone, debrief } = mount([reply('Merci !', 3)], { speech });
    await start(user);
    await user.click(await screen.findByRole('button', { name: 'Start speaking' }));
    await user.click(await screen.findByRole('button', { name: 'Stop' }));
    // Not sent yet: the learner sees the transcript and can fix it.
    const box = await field();
    expect(box).toHaveValue('bonjour je voudrais un cafe');
    expect(screen.getByText(/This is what was heard/)).toBeInTheDocument();
    expect(rows('learner')).toHaveLength(0);
    await user.type(box, '{Backspace}é{Enter}');
    await screen.findByTestId('went-well');
    expect(rows('learner')[0]).toContain('bonjour je voudrais un café');
    // The tutor is told the learner spoke, and for how long, so it can measure rate and pauses.
    expect(debrief.mock.calls[0]?.[0]).toMatchObject({ spoken: true, timing: { durationMs: 3000, pauseRatio: 0.25 } });
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    const outcome = onDone.mock.calls[0]?.[0] as ActivityOutcome;
    expect(outcome.events.find((event) => event.type === 'production.scored')).toMatchObject({ skill: 'speaking', measures: DEBRIEF.measures });
    expect(outcome.events.filter((event) => event.type === 'ability.evidence').map((event) => (event.type === 'ability.evidence' ? event.skill : ''))).toEqual(['speaking', 'listening']);
  });

  it('always offers typing, and falls back to it with the reason when the microphone fails', async () => {
    const speech = fakeSpeech({ listenError: new SpeechError('mic-denied', 'NotAllowedError', 'The microphone is turned off for this site. You can allow it in your browser settings, or type your answer.') });
    const { user } = mount([reply('Oui ?', 1)], { speech });
    await start(user);
    // Typing is one tap away from the start…
    expect(await screen.findByRole('button', { name: 'Type instead' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start speaking' }));
    // …and when the microphone turns out to be blocked, the field simply takes its place.
    expect(await screen.findByText('The microphone is blocked')).toBeInTheDocument();
    expect(screen.getAllByText(/You can allow it in your browser settings, or type your answer\./).length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Start speaking' })).not.toBeInTheDocument());
    await say(user, 'Bonjour');
    await waitFor(() => expect(rows('tutor')).toHaveLength(2));
  });

  it('honours "no microphone" and "no audio": typing only, and nothing is spoken', async () => {
    setA11y({ noMic: true, noAudio: true });
    const speech = fakeSpeech();
    const { user } = mount([reply('Oui ?', 1)], { speech });
    expect(await screen.findByText('You will type your side of the conversation.')).toBeInTheDocument();
    await start(user);
    expect(await field()).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start speaking' })).not.toBeInTheDocument();
    expect(screen.getByText('The microphone is off in your accessibility settings.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Play this line' })).not.toBeInTheDocument();
    await say(user, 'Bonjour');
    await waitFor(() => expect(rows('tutor')).toHaveLength(2));
    expect(speech.spoken).toEqual([]);
    expect(speech.listens).toBe(0);
  });

  it('speaks the opening line even when Start is pressed before the voices are known', async () => {
    const speech = fakeSpeech({ canListen: false });
    const known = deferred<void>();
    const status = speech.status.bind(speech);
    speech.status = async (lang) => (await known.promise, status(lang));
    const { user } = mount([reply('Oui ?', 1)], { speech });
    await start(user);
    expect(speech.spoken).toEqual([]);
    known.resolve();
    await waitFor(() => expect(speech.spoken).toEqual(['Bonjour ! Vous désirez ?']));
    await say(user, 'Bonjour');
    await waitFor(() => expect(speech.spoken).toEqual(['Bonjour ! Vous désirez ?', 'Oui ?']));
  });

  it('leaves the opening line unspoken when the conversation has moved on by then', async () => {
    setA11y({ noMic: true }); // typing is open at once, without waiting for the check
    const speech = fakeSpeech();
    const known = deferred<void>();
    const status = speech.status.bind(speech);
    speech.status = async (lang) => (await known.promise, status(lang));
    const { user } = mount([reply('Oui ?', 1)], { speech });
    await start(user);
    await say(user, 'Bonjour');
    await waitFor(() => expect(rows('tutor')).toHaveLength(2));
    known.resolve();
    expect(await screen.findByRole('button', { name: 'Turn the voice off' })).toBeInTheDocument();
    expect(speech.spoken).toEqual([]);
  });

  it('lets the learner turn the voice off for this conversation', async () => {
    const speech = fakeSpeech({ canListen: false });
    const { user } = mount([reply('Oui ?', 1)], { speech });
    await start(user);
    await user.click(screen.getByRole('button', { name: 'Turn the voice off' }));
    await say(user, 'Bonjour');
    await waitFor(() => expect(rows('tutor')).toHaveLength(2));
    expect(speech.spoken).toEqual(['Bonjour ! Vous désirez ?']);
    // Each line can still be played by hand.
    expect(screen.getAllByRole('button', { name: 'Play this line' })).toHaveLength(2);
  });
});
