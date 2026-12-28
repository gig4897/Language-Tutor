import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FluencyContent, ItemState } from '@/contracts';
import { makePlan, makeSentence, makeState } from '../stream/testing';
import FluencyActivity from './FluencyActivity';
import { eventsOf, mount } from './testing';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const CHAT = 'lex:fr:chat|noun';
const s1 = makeSentence('The cat is sleeping.', [['Le', 'lex:fr:le|det'], ' ', ['chat', CHAT, 'cat'], ' ', ['dort', 'lex:fr:dormir|verb'], '.']);
const s2 = makeSentence('I am here.', [['Je', 'lex:fr:je|pron'], ' ', ['suis', 'lex:fr:être|verb'], ' ', ['là', 'lex:fr:là|adv'], '.']);
const tracked: ItemState = {
  itemId: CHAT,
  kind: 'lex',
  lang: 'fr',
  source: 'story',
  stage: 'learning',
  introducedAt: 0,
  encounters: 4,
  recalls: 1,
  lapses: 0,
  lookups: 0,
  lastSeenAt: 0,
  stability: 3,
  difficulty: 5,
  dueAt: 0,
  b: 1,
};
const state = () => {
  const value = makeState('fr');
  value.items.set(CHAT, tracked);
  return value;
};
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('shadowing', () => {
  const plan = makePlan('shadow');
  const content: FluencyContent = {
    kind: 'shadow',
    sentences: [s1, s2],
    rounds: [12],
    prompt: { text: 'Écoute et répète chaque phrase.', en: 'Listen, then say each sentence along with the speaker.' },
  };

  it('plays each sentence and says whether the recogniser understood — never an accent score', async () => {
    const h = mount(FluencyActivity, { plan, content, state: state(), speech: { canListen: true, sttProvider: 'test' } });
    await screen.findByText(/speech recogniser understood you/);
    press('Start');
    await waitFor(() => expect(h.speech.spoken[0]?.text).toBe(s1.text));

    h.speech.transcript = 'le chat dort';
    fireEvent.click(await screen.findByRole('button', { name: 'Start speaking' }));
    expect(await screen.findByText('The recogniser understood you.')).toBeInTheDocument();
    press('Next sentence');
    await waitFor(() => expect(h.speech.spoken.at(-1)?.text).toBe(s2.text));

    h.speech.transcript = 'je suis';
    fireEvent.click(await screen.findByRole('button', { name: 'Start speaking' }));
    expect(await screen.findByText('The recogniser did not catch all of it.')).toBeInTheDocument();
    expect(screen.getByText(/not how you sound to a person/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/accent score|\d+ ?%/i);
    expect(screen.getByRole('button', { name: 'Try it again' })).toBeInTheDocument();
    press('Continue');

    const outcome = h.outcome();
    expect(eventsOf(outcome, 'ability.evidence')).toHaveLength(0);
    expect(eventsOf(outcome, 'item.review')).toHaveLength(0);
    expect(eventsOf(outcome, 'item.encounter')).toContainEqual(expect.objectContaining({ itemId: CHAT, mode: 'listen', lookedUp: false }));
    expect(eventsOf(outcome, 'activity.completed')[0]).toMatchObject({ kind: 'shadow', strand: 'fluency', completed: true });
    expect(h.session.describe).toHaveBeenLastCalledWith('2 sentences said, 1 of 2 understood by the recogniser');
  });

  it('works without a microphone: say it and carry on, or type', async () => {
    const h = mount(FluencyActivity, { plan, content, state: state(), a11y: { noMic: true }, speech: { canListen: true } });
    await screen.findByText(/microphone is off/);
    press('Start');
    fireEvent.click(await screen.findByRole('button', { name: 'I said it' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Type instead' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Je suis la' } });
    press('Check');
    expect(await screen.findByText(/mind the accents/)).toBeInTheDocument();
    press('Continue');
    expect(h.outcome().completed).toBe(true);
    expect(h.speech.listens).toBe(0);
  });

  it('goes through twice, a little quicker the second time', async () => {
    const h = mount(FluencyActivity, { plan, content: { ...content, sentences: [s1], rounds: [6, 5] }, state: state(), a11y: { noMic: true } });
    await screen.findByText(/twice through/);
    press('Start');
    fireEvent.click(await screen.findByRole('button', { name: 'I said it' }));
    expect(await screen.findByText('Once more, a little quicker')).toBeInTheDocument();
    await waitFor(() => expect(h.speech.spoken.map((u) => u.rate)).toEqual([1, 1.1]));
    fireEvent.click(await screen.findByRole('button', { name: 'I said it' }));
    expect(h.onDone).toHaveBeenCalledTimes(1);
  });
});

describe('retelling', () => {
  const plan = makePlan('retell');
  const content: FluencyContent = {
    kind: 'retell',
    sentences: [s1, s2],
    rounds: [30, 20],
    prompt: { text: 'Raconte-le encore avec tes mots.', en: 'Retell it in your own words. Each round is a little shorter.' },
  };

  it('runs timed rounds that get shorter, with typing as an equal option', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const h = mount(FluencyActivity, { plan, content, state: state(), a11y: { noMic: true } });
    expect(screen.getByText('Retell it in your own words. Each round is a little shorter.')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'The text to retell' })).toBeInTheDocument();
    press('Type it');
    press('Start — 30 seconds');

    // The text is put away; the clock runs.
    expect(screen.queryByRole('list', { name: 'The text to retell' })).toBeNull();
    expect(screen.getByRole('progressbar', { name: '30 seconds left' })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Tell it back' }), { target: { value: 'Le chat dort. Je suis là.' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(31_000);
    });
    expect(screen.getByText(/That is round 1\. The next one is 20 seconds\./)).toBeInTheDocument();
    expect(screen.getByText('Le chat dort. Je suis là.')).toBeInTheDocument();
    expect(h.session.checkpoint).toHaveBeenCalled();

    press('Next round');
    press('Again — 20 seconds');
    press('I have finished'); // before the clock runs out
    expect(screen.getByText('That is the last round.')).toBeInTheDocument();
    press('Continue');

    const outcome = h.outcome();
    expect(eventsOf(outcome, 'ability.evidence')).toHaveLength(0);
    expect(eventsOf(outcome, 'production.scored')).toHaveLength(0);
    expect(eventsOf(outcome, 'activity.completed')[0]).toMatchObject({ kind: 'retell', strand: 'fluency', completed: true });
    expect(h.session.describe).toHaveBeenLastCalledWith('2 rounds: 30, 20 seconds');
  });

  it('shows what the recogniser heard, ungraded, when retold aloud', async () => {
    const h = mount(FluencyActivity, { plan, content: { ...content, rounds: [20] }, state: state(), speech: { canListen: true, sttProvider: 'test' } });
    h.speech.transcript = 'le chat dort je suis là';
    // Generous waits: this path chains several async steps and was seen to time out once at the
    // default one second when the whole suite ran under load.
    fireEvent.click(await screen.findByRole('button', { name: 'Start — 20 seconds' }, { timeout: 5000 }));
    expect(await screen.findByText('What the recogniser heard', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('le chat dort je suis là')).toBeInTheDocument();
    expect(h.speech.listens).toBe(1);
  });
});
