import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PerceptionContent } from '@/contracts';
import { makePlan, makeState } from '../stream/testing';
import PerceptionActivity from './PerceptionActivity';
import { eventsOf, mount } from './testing';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const SOUND = 'sound:fr:u-ou';
const pairs = [
  { a: { text: 'tu', en: 'you' }, b: { text: 'tout', en: 'everything' } },
  { a: { text: 'rue', en: 'street' }, b: { text: 'roue', en: 'wheel' } },
];
// Five trials; the right answers are a, b, a, b, a.
const trials = [0, 1, 0, 1, 0].map((answerIndex, i) => {
  const pair = pairs[i % 2]!;
  return { play: answerIndex === 0 ? pair.a : pair.b, options: [pair.a, pair.b] as [typeof pair.a, typeof pair.b], answerIndex: answerIndex as 0 | 1, voice: i % 4 };
});
const content: PerceptionContent = { kind: 'perception', contrast: { id: SOUND, title: 'u (tu) vs ou (tout)', tip: 'For u, keep the tongue forward.', order: 1, pairs }, trials };
const plan = makePlan('perception', { seed: { soundId: SOUND }, estMinutes: 1 });

/** Tap the option that holds this word. */
const pick = (word: string) => fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${word}\\b`) }));

describe('perception', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));

  it('plays one word per trial in a changing voice and gives immediate feedback', async () => {
    const h = mount(PerceptionActivity, { plan, content, state: makeState('fr') });
    await screen.findByRole('button', { name: 'Start listening' });
    expect(screen.getByText('For u, keep the tongue forward.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Start listening' }));
    await waitFor(() => expect(h.speech.spoken).toEqual([expect.objectContaining({ text: 'tu', voice: 0 })]));

    pick('tu');
    expect(screen.getByText('Yes.')).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    await waitFor(() => expect(h.speech.spoken[1]).toMatchObject({ text: 'roue', voice: 1 }));

    pick('rue'); // wrong: it was roue
    expect(screen.getByText('It was roue.')).toBeInTheDocument();
    expect(screen.getByText('Not this one')).toBeInTheDocument();
  });

  it('records the whole block as one observation of the contrast', async () => {
    const h = mount(PerceptionActivity, { plan, content, state: makeState('fr') });
    fireEvent.click(await screen.findByRole('button', { name: 'Start listening' }));
    for (const word of ['tu', 'roue', 'tu', 'roue', 'tout']) {
      // four right, the last one wrong (it was tu)
      await waitFor(() => expect(screen.getByRole('button', { name: new RegExp(`^${word}\\b`) })).not.toHaveAttribute('aria-disabled'));
      pick(word);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
    }
    expect(await screen.findByText('4 of 5 heard right.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    const outcome = h.outcome();
    expect(eventsOf(outcome, 'item.introduced')).toEqual([expect.objectContaining({ itemId: SOUND })]);
    // 80 %: a "hard" pass. One review for the block, not five.
    expect(eventsOf(outcome, 'item.review')).toEqual([expect.objectContaining({ itemId: SOUND, prompt: 'listen', skill: 'listening', rating: 2 })]);
    expect(eventsOf(outcome, 'ability.evidence')).toHaveLength(0);
    expect(eventsOf(outcome, 'activity.completed')[0]).toMatchObject({ kind: 'perception', completed: true });
    expect(h.session.describe).toHaveBeenLastCalledWith('4 of 5 heard right');
  });

  it('says so when the device has a single voice, and still runs', async () => {
    const h = mount(PerceptionActivity, { plan, content, state: makeState('fr'), speech: { voiceCount: 1 } });
    expect(await screen.findByText(/has one French voice/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Start listening' }));
    await waitFor(() => expect(h.speech.spoken).toHaveLength(1));
  });

  it('keeps what was heard so far if the learner stops', async () => {
    const h = mount(PerceptionActivity, { plan, content, state: makeState('fr') });
    fireEvent.click(await screen.findByRole('button', { name: 'Start listening' }));
    for (const word of ['tu', 'roue', 'tu', 'roue']) {
      await waitFor(() => expect(screen.getByRole('button', { name: new RegExp(`^${word}\\b`) })).not.toHaveAttribute('aria-disabled'));
      pick(word);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
    }
    const partial = h.session.checkpoint.mock.calls.at(-1)?.[0] as Array<{ type: string; rating?: number; completed?: boolean }>;
    expect(partial.find((e) => e.type === 'item.review')).toMatchObject({ rating: 3 });
    expect(partial.at(-1)).toMatchObject({ type: 'activity.completed', completed: false });
    fireEvent.click(screen.getByRole('button', { name: 'Stop here' }));
    expect(h.session.setAside).toHaveBeenCalled();
  });

  it('does not pretend to run when there is no sound', async () => {
    const h = mount(PerceptionActivity, { plan, content, state: makeState('fr'), a11y: { noAudio: true } });
    expect(await screen.findByText(/done by ear/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Carry on' }));
    expect(h.session.setAside).toHaveBeenCalled();
  });
});
