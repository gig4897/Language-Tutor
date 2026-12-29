import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FluencyContent, ItemState, ListeningSession, Transcript } from '@/contracts';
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
/** A promise settled by hand. */
function gate<T = void>() {
  let open!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}
/** Let everything already on its way arrive. */
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));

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

  it('plays the first sentence even when Start is pressed before the voices are known', async () => {
    const known = gate();
    const h = mount(FluencyActivity, { plan, content, state: state(), speech: { canListen: true, sttProvider: 'test' }, holdStatus: known.promise });
    // Nothing is claimed that is not known yet.
    expect(screen.queryByText(/There is no sound to play/)).toBeNull();
    press('Start');
    await settle();
    expect(h.speech.spoken).toHaveLength(0);
    expect(screen.queryByText(/microphone is not available/i)).toBeNull();
    known.open();
    await waitFor(() => expect(h.speech.spoken.map((said) => said.text)).toEqual([s1.text]));
    await settle();
    expect(h.speech.spoken).toHaveLength(1); // once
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
    expect(eventsOf(outcome, 'activity.completed')[0]).toMatchObject({ kind: 'retell', strand: 'fluency', completed: true });
    expect(h.session.describe).toHaveBeenLastCalledWith('2 rounds: 30, 20 seconds');
  });

  it('scores the first telling — typed: writing — and only that one', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const h = mount(FluencyActivity, { plan, content, state: state(), a11y: { noMic: true } });
    const telling = 'Le chat dort sur le lit et moi je suis là avec lui. Il est petit et il dort beaucoup.';
    const measures = { tokens: 21, lexicalDiversity: 0.7, lexicalSophistication: 1.1, errorsPer100: 4 };
    const gradeProduction = vi.spyOn(h.services.tutor, 'gradeProduction').mockResolvedValue({ level: 1.4, confidence: 0.8, measures });
    press('Type it');
    expect(screen.getByText(/This first telling counts towards your writing\./)).toBeInTheDocument();
    press('Start — 30 seconds');
    fireEvent.change(screen.getByRole('textbox', { name: 'Tell it back' }), { target: { value: telling } });
    press('I have finished');
    expect(await screen.findByText('This first telling counts towards your writing. The next rounds are for speed.')).toBeInTheDocument();
    expect(gradeProduction).toHaveBeenCalledTimes(1);
    expect(gradeProduction.mock.calls[0]![0]).toMatchObject({ lang: 'fr', text: telling, skill: 'writing', prompt: content.prompt.en });
    // The grade is saved with what has been done so far, in case the learner stops here.
    await waitFor(() => expect((h.session.checkpoint.mock.lastCall![0] as Array<{ type: string }>).some((event) => event.type === 'production.scored')).toBe(true));

    press('Next round');
    expect(screen.getByText(/This round is for speed and is not scored\./)).toBeInTheDocument();
    press('Again — 20 seconds');
    fireEvent.change(screen.getByRole('textbox', { name: 'Tell it back' }), { target: { value: 'Le chat dort.' } });
    press('I have finished');
    press('Continue');

    const scored = eventsOf(h.outcome(), 'production.scored');
    expect(scored).toHaveLength(1);
    expect(scored[0]).toMatchObject({ skill: 'writing', level: 1.4, confidence: 0.8, measures, activityId: plan.id });
    expect(gradeProduction).toHaveBeenCalledTimes(1); // the second round was not graded
  });

  it('scores the first telling said to the microphone as speaking', async () => {
    const h = mount(FluencyActivity, { plan, content: { ...content, rounds: [20] }, state: state(), speech: { canListen: true, sttProvider: 'test' } });
    h.speech.transcript = 'le chat dort sur le lit et moi je suis là avec lui il est petit et il dort beaucoup';
    const measures = { tokens: 19, lexicalDiversity: 0.7, lexicalSophistication: 1, errorsPer100: 5 };
    const gradeProduction = vi.spyOn(h.services.tutor, 'gradeProduction').mockResolvedValue({ level: 1.2, confidence: 0.6, measures });
    expect(await screen.findByText(/This first telling counts towards your speaking\./, {}, { timeout: 5000 })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Start — 20 seconds' }, { timeout: 5000 }));
    expect(await screen.findByText('What the recogniser heard', {}, { timeout: 5000 })).toBeInTheDocument();
    await waitFor(() => expect(gradeProduction).toHaveBeenCalledTimes(1));
    expect(gradeProduction.mock.calls[0]![0]).toMatchObject({ skill: 'speaking', text: h.speech.transcript, timing: { durationMs: 1200 } });
    press('Continue');
    await waitFor(() => expect(h.onDone).toHaveBeenCalled());
    expect(eventsOf(h.outcome(), 'production.scored')[0]).toMatchObject({ skill: 'speaking', level: 1.2, confidence: 0.6 });
  });

  it('does not score a telling made with the text in view, one said to nobody, or one the model could not grade', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // Peeked during the first round.
    const peeking = mount(FluencyActivity, { plan, content: { ...content, rounds: [30] }, state: state(), a11y: { noMic: true } });
    const grade = vi.spyOn(peeking.services.tutor, 'gradeProduction');
    press('Type it');
    press('Start — 30 seconds');
    press('Peek at the text');
    expect(screen.getByText('With the text in view, this round is practice and is not scored.')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Tell it back' }), { target: { value: 'Le chat dort sur le lit et moi je suis là avec lui tous les jours.' } });
    press('I have finished');
    press('Continue');
    expect(grade).not.toHaveBeenCalled();
    expect(eventsOf(peeking.outcome(), 'production.scored')).toHaveLength(0);
    cleanup();

    // Said aloud with no microphone: there is nothing to read.
    const aloud = mount(FluencyActivity, { plan, content: { ...content, rounds: [30] }, state: state(), a11y: { noMic: true } });
    const unheard = vi.spyOn(aloud.services.tutor, 'gradeProduction');
    expect(screen.getByText(/Said aloud to yourself, nothing is scored\./)).toBeInTheDocument();
    press('Start — 30 seconds');
    press('I have finished');
    press('Continue');
    expect(unheard).not.toHaveBeenCalled();
    expect(eventsOf(aloud.outcome(), 'production.scored')).toHaveLength(0);
    cleanup();

    // No model answered: measures only, confidence 0 — recorded as practice.
    const ungraded = mount(FluencyActivity, { plan, content: { ...content, rounds: [30] }, state: state(), a11y: { noMic: true } });
    vi.spyOn(ungraded.services.tutor, 'gradeProduction').mockResolvedValue({ level: 1, confidence: 0, measures: { tokens: 14, lexicalDiversity: 0.7, lexicalSophistication: 1, errorsPer100: 0 } });
    press('Type it');
    press('Start — 30 seconds');
    fireEvent.change(screen.getByRole('textbox', { name: 'Tell it back' }), { target: { value: 'Le chat dort sur le lit et moi je suis là avec lui tous les jours.' } });
    press('I have finished');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    press('Continue');
    expect(eventsOf(ungraded.outcome(), 'production.scored')).toHaveLength(0);
    expect(eventsOf(ungraded.outcome(), 'activity.completed')[0]).toMatchObject({ kind: 'retell', completed: true });
  });

  it('waits a moment for a grade that is still on its way, and goes on without it if it does not come', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const h = mount(FluencyActivity, { plan, content: { ...content, rounds: [30] }, state: state(), a11y: { noMic: true } });
    vi.spyOn(h.services.tutor, 'gradeProduction').mockReturnValue(new Promise(() => {})); // never answers
    press('Type it');
    press('Start — 30 seconds');
    fireEvent.change(screen.getByRole('textbox', { name: 'Tell it back' }), { target: { value: 'Le chat dort sur le lit et moi je suis là avec lui tous les jours.' } });
    press('I have finished');
    press('Continue');
    expect(h.onDone).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Continue/ })).toHaveAttribute('aria-busy', 'true');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8100);
    });
    expect(h.onDone).toHaveBeenCalledTimes(1);
    expect(eventsOf(h.outcome(), 'production.scored')).toHaveLength(0);
  });

  it('shows what the recogniser heard when retold aloud', async () => {
    const h = mount(FluencyActivity, { plan, content: { ...content, rounds: [20] }, state: state(), speech: { canListen: true, sttProvider: 'test' } });
    h.speech.transcript = 'le chat dort je suis là';
    // Generous waits: this path chains several async steps and was seen to time out once at the
    // default one second when the whole suite ran under load.
    fireEvent.click(await screen.findByRole('button', { name: 'Start — 20 seconds' }, { timeout: 5000 }));
    expect(await screen.findByText('What the recogniser heard', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('le chat dort je suis là')).toBeInTheDocument();
    expect(h.speech.listens).toBe(1);
    // The two waits above can add up to more than the default five-second test limit.
  }, 20_000);

  describe('started before the app knows whether there is a microphone', () => {
    const one: FluencyContent = { ...content, rounds: [20] };
    const withMic = { canListen: true, sttProvider: 'test' } as const;

    it('says nothing about the microphone until it knows', async () => {
      const known = gate();
      const h = mount(FluencyActivity, { plan, content: one, state: state(), speech: { canListen: false }, holdStatus: known.promise });
      await settle();
      expect(screen.queryByText(/microphone is not available|Speech input is not available|nothing is scored/i)).toBeNull();
      known.open();
      expect(await screen.findByText(/Speech input is not available on this device yet\./)).toBeInTheDocument();
      expect(screen.getByText(/Said aloud to yourself, nothing is scored\./)).toBeInTheDocument();
      expect(h.speech.listens).toBe(0);
    });

    it('listens as soon as the microphone turns out to be there, and scores the telling', async () => {
      const known = gate();
      const h = mount(FluencyActivity, { plan, content: one, state: state(), speech: withMic, holdStatus: known.promise });
      h.speech.transcript = 'le chat dort je suis là';
      const listen = vi.spyOn(h.speech, 'listen');
      const gradeProduction = vi.spyOn(h.services.tutor, 'gradeProduction');
      press('Start — 20 seconds');
      await settle();
      expect(screen.getByText('Tell it back aloud, in your own words.')).toBeInTheDocument();
      expect(h.speech.listens).toBe(0);
      known.open();
      expect(await screen.findByText('What the recogniser heard')).toBeInTheDocument();
      expect(screen.getByText('le chat dort je suis là')).toBeInTheDocument();
      expect(h.speech.listens).toBe(1);
      // Only for what is left of the round.
      expect(listen.mock.calls[0]![0].maxMs).toBeLessThan(20_500);
      expect(gradeProduction.mock.calls[0]![0]).toMatchObject({ skill: 'speaking', text: 'le chat dort je suis là' });
    });

    it('goes on without one: a check that finds nothing, or never answers, holds nobody up', async () => {
      const known = gate();
      const none = mount(FluencyActivity, { plan, content: one, state: state(), speech: { canListen: false }, holdStatus: known.promise });
      press('Start — 20 seconds');
      known.open();
      await settle();
      expect(none.speech.listens).toBe(0);
      expect(screen.getByRole('progressbar', { name: /seconds left/ })).toBeInTheDocument();
      press('I have finished');
      press('Continue');
      expect(none.outcome().completed).toBe(true);
      cleanup();

      const never = mount(FluencyActivity, { plan, content: one, state: state(), speech: withMic, holdStatus: new Promise(() => {}) });
      press('Start — 20 seconds');
      press('I have finished');
      press('Continue');
      expect(never.outcome().completed).toBe(true);
    });

    it('does not open the microphone once the round is over, or once the learner types', async () => {
      const over = gate();
      const late = mount(FluencyActivity, { plan, content: one, state: state(), speech: withMic, holdStatus: over.promise });
      press('Start — 20 seconds');
      press('I have finished');
      over.open();
      await settle();
      expect(late.speech.listens).toBe(0);
      cleanup();

      const typing = gate();
      const typed = mount(FluencyActivity, { plan, content: one, state: state(), speech: withMic, holdStatus: typing.promise });
      press('Type it');
      press('Start — 20 seconds');
      typing.open();
      await settle();
      expect(typed.speech.listens).toBe(0);
      expect(screen.getByRole('textbox', { name: 'Tell it back' })).toBeInTheDocument();
    });
  });

  it('a microphone that failed can be tapped to try again in the same round', async () => {
    const h = mount(FluencyActivity, { plan, content: { ...content, rounds: [20] }, state: state(), speech: { canListen: true, sttProvider: 'test' } });
    h.speech.transcript = 'le chat dort';
    vi.spyOn(h.speech, 'listen').mockRejectedValueOnce(new Error('busy'));
    await screen.findByText(/counts towards your speaking/);
    press('Start — 20 seconds');
    expect(await screen.findByText(/The microphone could not be used\./)).toBeInTheDocument();
    press('Start speaking');
    expect(await screen.findByText('What the recogniser heard')).toBeInTheDocument();
    expect(h.speech.listens).toBe(1);
  });

  it('a microphone that opens after the round has ended is closed again', async () => {
    const h = mount(FluencyActivity, { plan, content: { ...content, rounds: [20] }, state: state(), speech: { canListen: true, sttProvider: 'test' } });
    const opened = gate<ListeningSession>();
    vi.spyOn(h.speech, 'listen').mockReturnValue(opened.promise);
    await screen.findByText(/counts towards your speaking/);
    press('Start — 20 seconds');
    press('I have finished');
    const cancel = vi.fn();
    opened.open({ done: new Promise(() => {}), stop: () => new Promise(() => {}), cancel });
    await settle();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('a slow transcript of the first round is scored, and does not end the second', async () => {
    const h = mount(FluencyActivity, { plan, content, state: state(), speech: { canListen: true, sttProvider: 'test' } });
    const gradeProduction = vi.spyOn(h.services.tutor, 'gradeProduction');
    const first = gate<Transcript>();
    vi.spyOn(h.speech, 'listen')
      .mockResolvedValueOnce({ done: first.promise, stop: () => first.promise, cancel: () => {} })
      .mockResolvedValueOnce({ done: new Promise(() => {}), stop: () => new Promise(() => {}), cancel: () => {} });
    await screen.findByText(/counts towards your speaking/);
    press('Start — 30 seconds');
    await settle();
    press('I have finished');
    press('Next round');
    press('Again — 20 seconds');
    first.open({ text: 'le chat dort je suis là', durationMs: 9000 });
    await settle();
    expect(gradeProduction).toHaveBeenCalledTimes(1);
    expect(gradeProduction.mock.calls[0]![0]).toMatchObject({ skill: 'speaking', text: 'le chat dort je suis là' });
    expect(screen.getByText('Round 2')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: /seconds left/ })).toBeInTheDocument();
  });
});
