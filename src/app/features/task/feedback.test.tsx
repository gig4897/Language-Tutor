import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FeedbackContent, GrammarPoint, LearnerError, NewEvent, Tutor } from '@/contracts';
import type { ActivityOutcome } from '../stream/types';
import FeedbackActivity from './feedback';
import { clueBody, twoSentences } from './FeedbackItem';
import { fakeSpeech, learnerOf, makePlan, makeServices, renderActivity, resetA11y, sentenceOf, sessionSpy } from './testing';

afterEach(() => {
  cleanup();
  resetA11y();
});

type Item = FeedbackContent['items'][number];

const ARTICLES: GrammarPoint = {
  id: 'gram:fr:indefinite-articles',
  title: 'A, an, some: un, une, des',
  cefr: 'A1',
  summary: 'Un and une mean "a / an"; des is their plural. French cannot leave the article out.',
  explanation: '',
  examples: [
    { text: "J'ai un frère et une sœur.", en: 'I have a brother and a sister.' },
    { text: 'Il y a des livres.', en: 'There are some books.' },
    { text: 'Une table.', en: 'A table.' },
  ],
  commonErrors: [],
  prerequisites: [],
  cues: [],
  drills: [],
};

const error = (id: string, said: string, corrected: string, note: string, extra: Partial<LearnerError> = {}): LearnerError => ({ id, ts: 1, said, corrected, note, category: 'grammar', repaired: 0, skill: 'writing', ...extra });

/** Seen before → a clue first, the answer only after an attempt. */
const PROMPT: Item = {
  error: error('e1', 'Vous avez croissants ?', 'Vous avez des croissants ?', 'The plural article des cannot be dropped. It is always there. A third sentence that must not be shown.', { itemId: ARTICLES.id }),
  move: 'prompt',
  clue: 'You said: “Vous avez croissants ?”. Think about a, an, some. Try it again.',
  grammar: ARTICLES,
  retry: { itemId: ARTICLES.id, prompt: 'produce', skill: 'writing', sentence: sentenceOf('Vous avez des croissants ?', 'Do you have any croissants?'), answers: ['Vous avez des croissants ?'], cue: 'Say it again, corrected', item: { itemId: ARTICLES.id, kind: 'gram', stage: 'learning' } },
};

/** New to the learner → the form is shown, then retried as a gap. */
const MODEL: Item = {
  error: error('e2', 'Je voudrais la facture.', 'Je voudrais l’addition.', 'In a café the bill is l’addition.', { category: 'vocabulary' }),
  move: 'model',
  clue: 'A natural way to say this: “Je voudrais l’addition.”. In a café the bill is l’addition.',
  retry: {
    itemId: 'chunk:fr:err-x',
    prompt: 'cloze',
    skill: 'writing',
    sentence: { text: 'Je voudrais l’addition.', en: '', tokens: [{ surface: 'Je', isWord: true, itemIds: [], known: true, isNew: false }, { surface: ' ', isWord: false, itemIds: [], known: true, isNew: false }, { surface: 'voudrais', isWord: true, itemIds: [], known: true, isNew: false }, { surface: ' ', isWord: false, itemIds: [], known: true, isNew: false }, { surface: 'l’addition', isWord: true, itemIds: [], known: false, isNew: false }, { surface: '.', isWord: false, itemIds: [], known: true, isNew: false }] },
    gapTokenIndex: 4,
    answers: ['l’addition'],
    item: { itemId: 'chunk:fr:err-x', kind: 'chunk', stage: 'introduced' },
  },
};

function mount(items: Item[], options: { model?: boolean; explain?: Awaited<ReturnType<Tutor['explain']>> } = {}) {
  const base = makeServices({ speech: fakeSpeech({ canListen: false }) }, { model: options.model ?? false });
  const explain = vi.fn<Tutor['explain']>(async () => options.explain ?? { answer: 'Croissants is plural and unspecified, so it takes des.', grammarIds: [ARTICLES.id], grounded: true });
  const services = { ...base, tutor: { ...base.tutor, explain } };
  const { state, context } = learnerOf(services);
  const onDone = vi.fn<(outcome: ActivityOutcome) => void>();
  const session = sessionSpy();
  renderActivity(<FeedbackActivity plan={makePlan('feedback')} content={{ kind: 'feedback', items }} state={state} context={context} onDone={onDone} />, services, session);
  return { onDone, session, explain, user: userEvent.setup() };
}

const reviews = (events: NewEvent[]) => events.flatMap((event) => (event.type === 'item.review' ? [{ itemId: event.itemId, rating: event.rating, assisted: event.assisted, prompt: event.prompt, skill: event.skill }] : []));
const item = () => screen.getByTestId('feedback-item');
const type = async (user: ReturnType<typeof userEvent.setup>, text: string) => user.type(await screen.findByRole('textbox'), `${text}{Enter}`);

describe('a prompt move (the form has been seen before)', () => {
  it('gives the clue first and never the answer before an attempt', async () => {
    mount([PROMPT]);
    expect(item()).toHaveAttribute('data-move', 'prompt');
    expect(screen.getByText('Vous avez croissants ?')).toBeInTheDocument();
    expect(screen.getByTestId('clue')).toHaveTextContent('Think about a, an, some. Try it again.');
    // The "You said" lead-in is shown once, in its own block.
    expect(screen.getByTestId('clue')).not.toHaveTextContent('You said');
    expect(screen.queryByTestId('model-answer')).not.toBeInTheDocument();
    expect(item()).not.toHaveTextContent('des croissants');
    // "Why?" could give the form away, so it waits for an attempt too.
    expect(screen.queryByRole('button', { name: 'Why?' })).not.toBeInTheDocument();
    expect(await screen.findByRole('textbox', { name: 'Your corrected sentence' })).toBeInTheDocument();
  });

  it('counts a self-repair as an unassisted success', async () => {
    const { user, onDone, session } = mount([PROMPT]);
    await type(user, 'vous avez des croissants');
    expect(await screen.findByTestId('verdict')).toHaveTextContent('You fixed it yourself.');
    expect(screen.getByTestId('model-answer')).toHaveTextContent('Vous avez des croissants ?');
    // The note is two sentences at most.
    expect(screen.getByText('The plural article des cannot be dropped. It is always there.')).toBeInTheDocument();
    expect(screen.queryByText(/A third sentence/)).not.toBeInTheDocument();
    expect(reviews(session.checkpoints.at(-1) ?? [])).toEqual([{ itemId: ARTICLES.id, rating: 3, assisted: false, prompt: 'produce', skill: 'writing' }]);

    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onDone).toHaveBeenCalledTimes(1);
    const outcome = onDone.mock.calls[0]?.[0] as ActivityOutcome;
    expect(outcome.completed).toBe(true);
    expect(outcome.events.map((event) => event.type)).toEqual(['item.introduced', 'item.review', 'activity.completed']);
    expect(outcome.events.at(-1)).toMatchObject({ kind: 'feedback', strand: 'language', completed: true });
    expect(session.summaries.at(-1)).toBe('1 fixed yourself');
  });

  it('shows the model answer only after a miss, then asks for one more try', async () => {
    const { user, onDone } = mount([PROMPT]);
    await type(user, 'Vous avez le croissant');
    const model = await screen.findByTestId('model-answer');
    expect(model).toHaveTextContent('Vous avez des croissants ?');
    expect(screen.getByTestId('your-version')).toHaveTextContent('Vous avez le croissant');
    expect(item()).toHaveAttribute('data-stage', 'shown');

    await user.click(screen.getByRole('button', { name: 'Now you try' }));
    // The answer is hidden again for the retry.
    expect(screen.queryByTestId('model-answer')).not.toBeInTheDocument();
    await type(user, 'Vous avez des croissants ?');
    expect(await screen.findByTestId('verdict')).toHaveTextContent('That is it.');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    const outcome = onDone.mock.calls[0]?.[0] as ActivityOutcome;
    // First attempt: an unassisted miss. Second: a success with the form just shown (assisted).
    expect(reviews(outcome.events)).toEqual([
      { itemId: ARTICLES.id, rating: 1, assisted: false, prompt: 'produce', skill: 'writing' },
      { itemId: ARTICLES.id, rating: 2, assisted: true, prompt: 'produce', skill: 'writing' },
    ]);
  });

  it('"Show me" gives up the self-repair and records it as a miss', async () => {
    const { user, session } = mount([PROMPT]);
    await user.click(screen.getByRole('button', { name: 'Show me' }));
    expect(await screen.findByTestId('model-answer')).toBeInTheDocument();
    expect(reviews(session.checkpoints.at(-1) ?? [])).toEqual([{ itemId: ARTICLES.id, rating: 1, assisted: false, prompt: 'produce', skill: 'writing' }]);
  });
});

describe('a model move (the form is new)', () => {
  it('shows the correct form with its note, then retries the changed part', async () => {
    const { user, onDone } = mount([MODEL]);
    expect(item()).toHaveAttribute('data-move', 'model');
    expect(screen.getByTestId('model-answer')).toHaveTextContent('Je voudrais l’addition.');
    expect(screen.getByText('In a café the bill is l’addition.')).toBeInTheDocument();
    // No vetted grammar point is attached, so no "Why?" is offered.
    expect(screen.queryByRole('button', { name: 'Why?' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Now you try' }));
    expect(screen.queryByTestId('model-answer')).not.toBeInTheDocument();
    expect(item()).toHaveTextContent('Je voudrais ＿＿＿.');
    await user.type(screen.getByRole('textbox', { name: 'The missing part' }), 'l’addition{Enter}');
    expect(await screen.findByTestId('verdict')).toHaveTextContent('That is it.');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    const outcome = onDone.mock.calls[0]?.[0] as ActivityOutcome;
    // After modelling, a success is assisted: it does not count as a recall or a repair.
    expect(reviews(outcome.events)).toEqual([{ itemId: expect.stringMatching(/^chunk:fr:err-/), rating: 2, assisted: true, prompt: 'produce', skill: 'writing' }]);
  });

  it('is informative, not punitive, when the retry misses', async () => {
    const { user } = mount([MODEL]);
    await user.click(screen.getByRole('button', { name: 'Now you try' }));
    await user.type(screen.getByRole('textbox', { name: 'The missing part' }), 'la note{Enter}');
    const verdict = await screen.findByTestId('verdict');
    expect(verdict).toHaveTextContent('It will come back in your reviews.');
    expect(verdict).not.toHaveTextContent(/wrong|incorrect|mistake/i);
    expect(screen.getByTestId('model-answer')).toHaveTextContent('Je voudrais l’addition.');
  });
});

describe('"Why?"', () => {
  it('shows the vetted grammar point, and applies it with the model only on request', async () => {
    const { user, explain } = mount([PROMPT], { model: true });
    await type(user, 'vous avez des croissants');
    await user.click(await screen.findByRole('button', { name: 'Why?' }));
    const why = screen.getByTestId('why');
    expect(why).toHaveTextContent('A, an, some: un, une, des');
    expect(why).toHaveTextContent(ARTICLES.summary);
    expect(why).toHaveTextContent('From the grammar notes that come with the app.');
    expect(explain).not.toHaveBeenCalled();

    await user.click(within(why).getByRole('button', { name: 'How does that apply here?' }));
    const applied = await screen.findByTestId('why-applied');
    expect(applied).toHaveTextContent('Croissants is plural and unspecified, so it takes des.');
    expect(applied).toHaveTextContent('Your AI model applied the note above');
    expect(explain.mock.calls[0]?.[0]).toMatchObject({ lang: 'fr', sentence: 'Vous avez des croissants ?' });
  });

  it('never presents an ungrounded explanation as fact', async () => {
    const { user } = mount([PROMPT], { model: true, explain: { answer: 'Because French likes articles, probably.', grammarIds: [], grounded: false } });
    await type(user, 'vous avez des croissants');
    await user.click(await screen.findByRole('button', { name: 'Why?' }));
    await user.click(screen.getByRole('button', { name: 'How does that apply here?' }));
    await waitFor(() => expect(screen.getByTestId('why')).toHaveTextContent('There is nothing more to add for this sentence.'));
    expect(screen.queryByText(/probably/)).not.toBeInTheDocument();
  });

  it('offers only the pack’s note when no model is connected', async () => {
    const { user } = mount([PROMPT]);
    await type(user, 'vous avez des croissants');
    await user.click(await screen.findByRole('button', { name: 'Why?' }));
    expect(screen.getByTestId('why')).toHaveTextContent(ARTICLES.summary);
    expect(screen.queryByRole('button', { name: 'How does that apply here?' })).not.toBeInTheDocument();
  });
});

describe('the activity as a whole', () => {
  it('works through at most three errors, folding each into a line', async () => {
    const extra = (n: number): Item => ({ ...MODEL, error: { ...MODEL.error, id: `x${n}`, said: `said ${n}`, corrected: `corrected ${n}` } });
    const { user, onDone, session } = mount([PROMPT, MODEL, extra(3), extra(4)]);
    expect(screen.getByText('Three things you said in the conversation.')).toBeInTheDocument();
    expect(screen.getByText('1 of 3')).toBeInTheDocument();
    await type(user, 'vous avez des croissants');
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    expect(screen.getByText('2 of 3')).toBeInTheDocument();
    expect(screen.getByTestId('folded-item')).toHaveTextContent('Vous avez des croissants ?');
    expect(screen.getByTestId('folded-item')).toHaveAttribute('data-result', 'repaired');

    await user.click(screen.getByRole('button', { name: 'Skip this one' }));
    expect(screen.getByText('3 of 3')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Skip this one' }));
    expect(onDone).toHaveBeenCalledTimes(1);
    const outcome = onDone.mock.calls[0]?.[0] as ActivityOutcome;
    expect(outcome.completed).toBe(true);
    expect(reviews(outcome.events)).toHaveLength(1);
    expect(session.setAsides).toBe(0);
  });

  it('is not completed when everything was skipped', async () => {
    const { user, onDone } = mount([PROMPT, MODEL]);
    await user.click(screen.getByRole('button', { name: 'Skip this one' }));
    await user.click(screen.getByRole('button', { name: 'Skip this one' }));
    const outcome = onDone.mock.calls[0]?.[0] as ActivityOutcome;
    expect(outcome.completed).toBe(false);
    expect(outcome.events.map((event) => event.type)).toEqual(['activity.completed']);
  });
});

describe('helpers', () => {
  it('keeps a note to two sentences', () => {
    expect(twoSentences('One. Two! Three?')).toBe('One. Two!');
    expect(twoSentences('Only one')).toBe('Only one');
    expect(twoSentences('')).toBe('');
  });
  it('strips the repeated lead-in from a clue', () => {
    expect(clueBody('You said: “abc”. Think. Try it again.', 'abc')).toBe('Think. Try it again.');
    expect(clueBody('Think again.', 'abc')).toBe('Think again.');
  });
});
