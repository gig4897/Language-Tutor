import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CheckpointContent, LearnEvent, NewEvent, Tutor } from '@/contracts';
import type { Services } from '../../services';
import type { ActivityOutcome } from '../stream/types';
import { fakeSpeech, learnerOf, makePlan, makeServices, renderActivity, resetA11y, sessionSpy, setA11y } from '../task/testing';
import type { FakeSpeech } from '../task/testing';
import CheckpointActivity from './checkpoint';
import { Result } from './Result';

afterEach(() => {
  cleanup();
  resetA11y();
});

/** 12 real words and 4 invented ones, interleaved. */
const VOCAB: CheckpointContent['vocab'] = Array.from({ length: 16 }, (_, i) => (i % 4 === 3 ? { text: `tronde${i}`, real: false } : { text: `mot${i}`, real: true, rank: 100 + i * 150, itemId: `lex:fr:mot${i}|noun` }));

const CONTENT: CheckpointContent = {
  kind: 'checkpoint',
  vocab: VOCAB,
  imitation: [
    { text: 'Il fait très beau.', en: 'The weather is lovely.', b: 1 },
    { text: 'Où est la gare ?', en: 'Where is the station?', b: 1.2 },
  ],
  speakingPrompt: { text: 'Introduce yourself.', en: 'Introduce yourself.' },
};

type Grade = Awaited<ReturnType<Tutor['gradeProduction']>>;
const GRADE: Grade = { level: 1.5, confidence: 0.8, measures: { tokens: 8, lexicalDiversity: 2.5, lexicalSophistication: 1, errorsPer100: 0 } };

function mount(options: { speech?: FakeSpeech; model?: boolean; content?: CheckpointContent; sharper?: boolean; grade?: Grade | Error } = {}) {
  const speech = options.speech ?? fakeSpeech();
  const base = makeServices({ speech }, { model: options.model ?? false });
  const gradeProduction = vi.fn<Tutor['gradeProduction']>(async () => {
    const result = options.grade ?? GRADE;
    if (result instanceof Error) throw result;
    return result;
  });
  // The open answer must not go through the conversation debrief any more.
  const debrief = vi.fn<Tutor['debrief']>(async () => {
    throw new Error('the checkpoint must grade with gradeProduction, not debrief');
  });
  // The sample engine's score never moves; this one narrows the band once a checkpoint is in the log.
  const reduce: Services['engine']['reduce'] = (lang, events: LearnEvent[], lexicon, now) => {
    const state = base.engine.reduce(lang, events, lexicon, now);
    if (!options.sharper || !events.some((event) => event.type === 'checkpoint.completed')) return state;
    return { ...state, fluency: { ...state.fluency, score: state.fluency.score + 4, lo: state.fluency.lo + 12, hi: state.fluency.hi - 9 } };
  };
  const services: Services = { ...base, engine: { ...base.engine, reduce }, tutor: { ...base.tutor, debrief, gradeProduction } };
  const { state, context } = learnerOf(base);
  const onDone = vi.fn<(outcome: ActivityOutcome) => void>();
  const session = sessionSpy();
  renderActivity(<CheckpointActivity plan={makePlan('checkpoint', 'fr', { strand: null })} content={options.content ?? CONTENT} state={state} context={context} onDone={onDone} />, services, session);
  return { onDone, session, speech, debrief, gradeProduction, state, user: userEvent.setup() };
}

type User = ReturnType<typeof userEvent.setup>;
const begin = async (user: User) => {
  // Capabilities (voice, microphone, model) are read before the parts are fixed.
  await screen.findAllByText(/Hear a sentence once/);
  await user.click(screen.getByRole('button', { name: 'Begin' }));
  await screen.findByTestId('vocab-step');
};
const word = () => screen.getByTestId('vocab-word').textContent;
/** Yes to real words 0–7, no to the rest; no to every invented word. */
const answerVocab = async (user: User) => {
  for (let i = 0; i < VOCAB.length; i++) {
    const entry = VOCAB[i];
    await user.click(screen.getByRole('button', { name: entry?.real && i < 10 ? 'Yes' : 'No' }));
  }
};
const evidence = (events: NewEvent[], skill: string) => events.filter((event) => event.type === 'ability.evidence' && event.skill === skill);
const outcomeOf = (onDone: ReturnType<typeof mount>['onDone']) => onDone.mock.calls[0]?.[0] as ActivityOutcome;

describe('framing', () => {
  it('says plainly that it is a measurement, lists what is in it, and can be put off', async () => {
    const { user, session, onDone } = mount({ model: true });
    expect(screen.getByRole('heading', { name: 'A three-minute check' })).toBeInTheDocument();
    expect(screen.getByText(/This is a measurement, not a test to pass/)).toBeInTheDocument();
    expect(screen.getByText(/A few are invented, so only say yes when you are sure/)).toBeInTheDocument();
    expect(await screen.findByText('Hear a sentence once, then say it back.')).toBeInTheDocument();
    expect(await screen.findByText(/Your model reads it to place your speaking/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Not now' }));
    expect(session.setAsides).toBe(1);
    expect(onDone).not.toHaveBeenCalled();
  });

  it('says what a model would add, without nagging, when none is connected', async () => {
    mount({ model: false });
    expect(await screen.findByText(/With a model connected, the check also looks at one short answer/)).toBeInTheDocument();
    expect(screen.queryByText('One short answer')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});

describe('yes/no vocabulary', () => {
  it('shows one word at a time, by button or key, and never marks an invented word', async () => {
    const { user, session } = mount();
    await begin(user);
    expect(screen.getByText('Do you know what this word means?')).toBeInTheDocument();
    expect(word()).toBe('mot0');
    await user.click(screen.getByRole('button', { name: 'Yes' }));
    expect(word()).toBe('mot1');
    await user.keyboard('{ArrowRight}');
    expect(word()).toBe('mot2');
    await user.keyboard('n');
    // An invented word looks exactly like a real one: same markup, no hint in the DOM.
    expect(word()).toBe('tronde3');
    const shown = screen.getByTestId('vocab-word');
    expect(shown.outerHTML.replace('tronde3', 'X')).not.toMatch(/real|pseudo|fake|invent/i);
    await user.keyboard('y');
    expect(word()).toBe('mot4');
    expect(screen.getByText('5 of 16')).toBeInTheDocument();

    // A slip can be taken back.
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(word()).toBe('tronde3');
    await user.keyboard('{ArrowLeft}');
    expect(word()).toBe('mot4');
    // Nothing is marked right or wrong along the way.
    expect(screen.queryByText(/correct|wrong|right/i)).not.toBeInTheDocument();
    // After each answer the stream knows what to keep if the learner leaves.
    expect(session.checkpoints.length).toBeGreaterThanOrEqual(5);
  });

  it('can be stopped part-way: the answers given are kept, and it does not count as a checkpoint', async () => {
    const { user, onDone } = mount();
    await begin(user);
    for (let i = 0; i < 5; i++) await user.click(screen.getByRole('button', { name: 'Yes' }));
    await user.click(screen.getByRole('button', { name: 'Stop here' }));
    expect(onDone).toHaveBeenCalledTimes(1);
    const outcome = outcomeOf(onDone);
    expect(outcome.completed).toBe(false);
    expect(outcome.events.map((event) => event.type)).toEqual(['activity.completed']);
  });
});

describe('elicited imitation', () => {
  it('with a microphone: hear it once, say it back, scored from the transcript', async () => {
    const speech = fakeSpeech({ transcripts: ['il fait très beau', 'où est le gare'] });
    const { user, onDone } = mount({ speech });
    await begin(user);
    await answerVocab(user);

    const step = await screen.findByTestId('imitation-step');
    // No text of the sentence before (or while) it is being repeated.
    expect(step).not.toHaveTextContent('Il fait très beau');
    await user.click(screen.getByRole('button', { name: 'Play the sentence' }));
    await waitFor(() => expect(step).toHaveAttribute('data-phase', 'respond'));
    expect(speech.spoken).toEqual(['Il fait très beau.']);
    // Heard once: there is nothing to play it again with.
    expect(screen.queryByRole('button', { name: 'Play the sentence' })).not.toBeInTheDocument();
    expect(step).not.toHaveTextContent('Il fait très beau');
    await user.click(screen.getByRole('button', { name: 'Start speaking' }));
    await user.click(await screen.findByRole('button', { name: 'Stop' }));

    // Second sentence; the first is now shown as a caption (captions are on by default).
    await waitFor(() => expect(screen.getByText('2 of 2')).toBeInTheDocument());
    expect(screen.getByTestId('previous-sentence')).toHaveTextContent('Il fait très beau. — The weather is lovely.');
    await user.click(screen.getByRole('button', { name: 'Play the sentence' }));
    await waitFor(() => expect(screen.getByTestId('imitation-step')).toHaveAttribute('data-phase', 'respond'));
    await user.click(screen.getByRole('button', { name: 'Start speaking' }));
    await user.click(await screen.findByRole('button', { name: 'Stop' }));

    // No model connected: the check ends here.
    await screen.findByTestId('result');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    const { events, completed } = outcomeOf(onDone);
    expect(completed).toBe(true);
    expect(evidence(events, 'reading')).toHaveLength(12);
    // Real words go to the engine with their lexicon ids (invented words have none and are not evidence).
    expect(evidence(events, 'reading').map((event) => (event.type === 'ability.evidence' ? event.itemId : ''))).toEqual(VOCAB.filter((entry) => entry.real).map((entry) => entry.itemId));
    // Sentence 1 came back whole; sentence 2 lost one word in four.
    expect(evidence(events, 'listening').map((event) => (event.type === 'ability.evidence' ? event.score : -1))).toEqual([1, 0.75]);
    expect(evidence(events, 'speaking').map((event) => (event.type === 'ability.evidence' ? event.score : -1))).toEqual([1, 0.75]);
    expect(events.at(-1)).toMatchObject({ type: 'checkpoint.completed', imitation: 0.875, falseAlarmRate: 0 });
    expect(events.some((event) => event.type === 'production.scored')).toBe(false);
  });

  it('without a microphone: type what was heard, which counts for listening only', async () => {
    const speech = fakeSpeech({ canListen: false });
    const { user, onDone } = mount({ speech });
    expect(await screen.findByText('Hear a sentence once, then type what you heard.')).toBeInTheDocument();
    await begin(user);
    await answerVocab(user);
    await screen.findByTestId('imitation-step');
    expect(screen.getByText(/Then type what you heard/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Play the sentence' }));
    await user.type(await screen.findByRole('textbox', { name: 'What you heard' }), 'Il fait très beau{Enter}');
    await waitFor(() => expect(screen.getByText('2 of 2')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Play the sentence' }));
    await screen.findByRole('textbox', { name: 'What you heard' });
    await user.click(screen.getByRole('button', { name: 'I did not catch it' }));

    await screen.findByTestId('result');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    const { events } = outcomeOf(onDone);
    expect(evidence(events, 'listening').map((event) => (event.type === 'ability.evidence' ? event.score : -1))).toEqual([1, 0]);
    expect(evidence(events, 'speaking')).toHaveLength(0);
    expect(speech.listens).toBe(0);
  });

  it('with the microphone turned off in settings, typing is used without asking for it', async () => {
    setA11y({ noMic: true });
    const speech = fakeSpeech();
    const { user } = mount({ speech });
    await begin(user);
    await answerVocab(user);
    await screen.findByTestId('imitation-step');
    await user.click(screen.getByRole('button', { name: 'Play the sentence' }));
    expect(await screen.findByRole('textbox', { name: 'What you heard' })).toBeInTheDocument();
    expect(screen.getByText('The microphone is off in your accessibility settings.')).toBeInTheDocument();
    expect(speech.listens).toBe(0);
  });

  it('is left out, and says so, when audio is off', async () => {
    setA11y({ noAudio: true });
    const { user, onDone, speech } = mount();
    expect(await screen.findByText(/The listen-and-repeat part is left out/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Begin' }));
    await screen.findByTestId('vocab-step');
    await answerVocab(user);
    await screen.findByTestId('result');
    expect(screen.queryByTestId('imitation-step')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(evidence(outcomeOf(onDone).events, 'listening')).toHaveLength(0);
    expect(speech.spoken).toEqual([]);
  });
});

describe('the open answer', () => {
  it('is graded by the model when one is connected, and recorded as production', async () => {
    setA11y({ noAudio: true }); // keep this test to the words and the open answer
    const speech = fakeSpeech({ canListen: false });
    const { user, onDone, debrief, gradeProduction } = mount({ speech, model: true });
    expect(await screen.findByText(/Write a little about something in French/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Begin' }));
    await screen.findByTestId('vocab-step');
    await answerVocab(user);

    await screen.findByTestId('speaking-step');
    expect(screen.getByTestId('speaking-prompt')).toHaveTextContent('Introduce yourself.');
    expect(screen.getByTestId('clock')).toHaveTextContent('1:30');
    const box = screen.getByRole('textbox', { name: 'Your answer in French' });
    fireEvent.change(box, { target: { value: "Je m'appelle Sam. J'habite à Londres." } });
    await user.click(screen.getByRole('button', { name: 'Use this answer' }));

    await screen.findByTestId('result');
    expect(gradeProduction).toHaveBeenCalledTimes(1);
    expect(debrief).not.toHaveBeenCalled();
    expect(gradeProduction.mock.calls[0]?.[0]).toMatchObject({ lang: 'fr', skill: 'writing', prompt: 'Introduce yourself.', text: "Je m'appelle Sam. J'habite à Londres." });
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    const scored = outcomeOf(onDone).events.find((event) => event.type === 'production.scored');
    expect(scored).toMatchObject({ skill: 'writing', level: 1.5, confidence: 0.8 });
  });

  it('can be skipped, and a grading failure does not hold the check up', async () => {
    setA11y({ noAudio: true });
    const { user, onDone, gradeProduction } = mount({ speech: fakeSpeech({ canListen: false }), model: true, grade: new Error('model down') });
    await screen.findByText(/Write a little about something/);
    await user.click(screen.getByRole('button', { name: 'Begin' }));
    await screen.findByTestId('vocab-step');
    await answerVocab(user);
    await screen.findByTestId('speaking-step');
    fireEvent.change(screen.getByRole('textbox', { name: 'Your answer in French' }), { target: { value: 'Je suis Sam.' } });
    await user.click(screen.getByRole('button', { name: 'Use this answer' }));
    await screen.findByTestId('result');
    expect(gradeProduction).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    const { events, completed } = outcomeOf(onDone);
    expect(completed).toBe(true);
    expect(events.some((event) => event.type === 'production.scored')).toBe(false);
    expect(events.at(-1)).toMatchObject({ type: 'checkpoint.completed' });
  });
});

describe('the end', () => {
  it('says the score is more precise and shows the range before and after — no grades', async () => {
    setA11y({ noAudio: true });
    const { user, onDone, state, session } = mount({ sharper: true });
    await screen.findByText(/left out/);
    await user.click(screen.getByRole('button', { name: 'Begin' }));
    await screen.findByTestId('vocab-step');
    await answerVocab(user);

    const result = await screen.findByTestId('result');
    expect(result).toHaveAttribute('data-change', 'sharper');
    expect(screen.getByRole('heading', { name: 'Your score is now more precise' })).toBeInTheDocument();
    const { lo, hi } = state.fluency;
    const range = screen.getByTestId('range-compare');
    expect(range).toHaveTextContent(`Before${Math.round(lo)}–${Math.round(hi)}`);
    expect(range).toHaveTextContent(`Now${Math.round(lo + 12)}–${Math.round(hi - 9)}`);
    // A measurement, not a report card.
    expect(result).not.toHaveTextContent(/%|out of|correct|grade|pass|fail|well done/i);
    expect(session.summaries.at(-1)).toBe('Your score is more precise');
    expect(onDone).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(screen.queryByRole('button', { name: 'Continue' }) ?? document.body);
    expect(onDone).toHaveBeenCalledTimes(1);
    const { events, completed } = outcomeOf(onDone);
    expect(completed).toBe(true);
    expect(events.at(-1)).toMatchObject({ type: 'checkpoint.completed', falseAlarmRate: 0 });
    expect(events.at(-2)).toMatchObject({ type: 'activity.completed', kind: 'checkpoint', completed: true });
    // The events shown in the preview are the ones handed over.
    expect(session.checkpoints.at(-1)).toEqual(events);
  });

  it('does not claim precision it did not gain', async () => {
    setA11y({ noAudio: true });
    const { user, session } = mount({ sharper: false });
    await screen.findByText(/left out/);
    await user.click(screen.getByRole('button', { name: 'Begin' }));
    await screen.findByTestId('vocab-step');
    await answerVocab(user);
    const result = await screen.findByTestId('result');
    expect(result).toHaveAttribute('data-change', 'unchanged');
    expect(screen.queryByText('Your score is now more precise')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'That is recorded' })).toBeInTheDocument();
    expect(session.summaries.at(-1)).toBe('Answers recorded');
  });

  it('says a lower estimate plainly, as a correction and not a loss', () => {
    const before = { score: 180, lo: 150, hi: 210 };
    const view = render(<Result before={before} after={{ score: 160, lo: 138, hi: 182 }} change="sharper" grading={false} tooFew={false} onContinue={() => {}} />);
    expect(screen.getByTestId('moved-down')).toHaveTextContent('nothing you know has been lost');
    expect(screen.getByTestId('range-compare')).toHaveTextContent('Now138–182');
    view.rerender(<Result before={before} after={{ score: 184, lo: 160, hi: 206 }} change="sharper" grading={false} tooFew={false} onContinue={() => {}} />);
    expect(screen.queryByTestId('moved-down')).not.toBeInTheDocument();
    // While the model is still reading the open answer, the learner can carry on without it.
    const onContinue = vi.fn();
    view.rerender(<Result before={before} after={undefined} change="unchanged" grading tooFew={false} onContinue={onContinue} />);
    expect(screen.getByRole('status')).toHaveTextContent('Your model is reading your answer');
    fireEvent.click(screen.getByRole('button', { name: 'Carry on without waiting' }));
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it('says so when there were too few answers to count', async () => {
    setA11y({ noAudio: true });
    const { user, onDone } = mount({ content: { ...CONTENT, vocab: VOCAB.slice(0, 6) } });
    await screen.findByText(/left out/);
    await user.click(screen.getByRole('button', { name: 'Begin' }));
    await screen.findByTestId('vocab-step');
    for (let i = 0; i < 6; i++) await user.click(screen.getByRole('button', { name: 'Yes' }));
    expect(await screen.findByRole('heading', { name: 'Not enough answers this time' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(outcomeOf(onDone).events.map((event) => event.type)).toEqual(['activity.completed']);
  });
});
