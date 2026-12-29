import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ScriptContent, ScriptUnit } from '@/contracts';
import { makePlan, makeState } from '../stream/testing';
import ScriptActivity, { buildScriptSteps, spokenForm } from './ScriptActivity';
import { eventsOf, mount } from './testing';

afterEach(cleanup);

const BA: ScriptUnit = {
  id: 'script:ar:ba',
  symbol: 'ب',
  kind: 'letter',
  rom: 'b',
  name: 'bāʾ',
  order: 2,
  group: 'Letters 1',
  forms: { isolated: 'ب', initial: 'بـ', medial: 'ـبـ', final: 'ـب' },
  examples: [{ text: 'بَيْت', rom: 'bayt', en: 'house' }],
  confusables: ['ت', 'ث'],
  note: 'One dot below.',
};
const TA: ScriptUnit = { id: 'script:ar:ta', symbol: 'ت', kind: 'letter', rom: 't', order: 3, group: 'Letters 1', examples: [{ text: 'تِين', rom: 'tīn', en: 'figs' }], confusables: ['ب'] };

const content: ScriptContent = {
  kind: 'script',
  units: [BA],
  prompts: [
    { unitId: BA.id, prompt: 'recognize', stimulus: { text: 'ب', rom: 'b', en: 'bāʾ' }, options: ['t', 'b', 'th'], answer: 'b' },
    { unitId: BA.id, prompt: 'listen', stimulus: { text: 'ب', rom: 'b', en: 'bāʾ' }, options: ['ت', 'ب'], answer: 'ب' },
    { unitId: BA.id, prompt: 'read-aloud', stimulus: { text: 'بَيْت', rom: 'bayt', en: 'house' }, answer: 'bayt' },
    { unitId: BA.id, prompt: 'trace', stimulus: { text: 'ب', rom: 'b', en: 'bāʾ' }, answer: 'ب' },
  ],
};
const plan = makePlan('script', { lang: 'ar', seed: { scriptIds: [BA.id] } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('script', () => {
  it('introduces new symbols first, and skips the introduction for ones already met', () => {
    expect(buildScriptSteps(content, makeState('ar')).map((s) => s.type)).toEqual(['meet', 'drill', 'drill', 'drill', 'drill']);
    const state = makeState('ar');
    state.items.set(BA.id, {} as never);
    expect(buildScriptSteps(content, state).map((s) => s.type)).toEqual(['drill', 'drill', 'drill', 'drill']);
    expect(buildScriptSteps({ ...content, units: [BA, TA] }, makeState('ar')).filter((s) => s.type === 'meet')).toHaveLength(2);
  });

  it('says the first spelling of a pattern', () => {
    expect(spokenForm('ai, ei')).toBe('ai');
    expect(spokenForm('j, g + e / i')).toBe('j');
    expect(spokenForm('ب')).toBe('ب');
  });

  it('shows a new symbol with its sound, its joined forms, example words and look-alikes — right to left', async () => {
    mount(ScriptActivity, { plan, content, state: makeState('ar') });
    const symbol = document.querySelector('.tl-xl');
    expect(symbol).toHaveTextContent('ب');
    expect(symbol).toHaveAttribute('dir', 'rtl');
    expect(symbol).toHaveAttribute('lang', 'ar-EG');
    expect(screen.getByText('One dot below.')).toBeInTheDocument();
    expect(screen.getByText('How it joins')).toBeInTheDocument();
    expect(screen.getByText('bayt')).toBeInTheDocument();
    expect(screen.getByText('house')).toBeInTheDocument();
    expect(screen.getByText(/Easy to mix up with/)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Hear it' })).toBeInTheDocument();
  });

  it('runs recognise, listen, read aloud and trace, and records each trial', async () => {
    const h = mount(ScriptActivity, { plan, content, state: makeState('ar') });
    await screen.findByRole('button', { name: 'Hear it' });
    press('Try them');

    // recognise: pick how it is read
    fireEvent.click(screen.getByRole('button', { name: 'b' }));
    press('Continue');

    // listen: the symbol is played; pick it (a wrong pick is recorded as wrong)
    await waitFor(() => expect(h.speech.spoken.at(-1)?.text).toBe('ب'));
    fireEvent.click(screen.getByRole('button', { name: 'ت' }));
    expect(screen.getByText('Not this one')).toBeInTheDocument();
    press('Continue');

    // read aloud, no microphone: say it, hear the model, judge honestly
    expect(screen.queryByText('bayt')).toBeNull();
    press('Hear it and compare');
    expect(screen.getByText('bayt')).toBeInTheDocument();
    await waitFor(() => expect(h.speech.spoken.at(-1)?.text).toBe('بَيْت'));
    press('Matched');

    // trace: a canvas over a faint guide, self-assessed
    expect(screen.getByRole('img', { name: /Writing area/ })).toBeInTheDocument();
    press('Not yet');

    const outcome = h.outcome();
    expect(eventsOf(outcome, 'item.introduced')).toEqual([expect.objectContaining({ itemId: BA.id, source: 'script' })]);
    expect(eventsOf(outcome, 'item.review').map((e) => [e.prompt, e.skill, e.rating])).toEqual([
      ['recognize', 'reading', 3],
      ['listen', 'listening', 1],
      ['read-aloud', 'speaking', 3],
      ['trace', 'writing', 1],
    ]);
    // Picking among options is checked; comparing with the recording or the guide is the learner's own verdict.
    expect(eventsOf(outcome, 'item.review').map((e) => e.selfChecked === true)).toEqual([false, false, true, true]);
    expect(eventsOf(outcome, 'activity.completed')[0]).toMatchObject({ kind: 'script', strand: 'language', completed: true });
  });

  it('checks reading aloud with the recogniser when there is a microphone, and accepts typing', async () => {
    const only: ScriptContent = { kind: 'script', units: [], prompts: [content.prompts[2]!] };
    const h = mount(ScriptActivity, { plan, content: only, state: makeState('ar'), speech: { canListen: true, sttProvider: 'test' } });
    h.speech.transcript = 'بيت';
    fireEvent.click(await screen.findByRole('button', { name: 'Start speaking' }));
    await waitFor(() => expect(h.onDone).toHaveBeenCalled());
    expect(eventsOf(h.outcome(), 'item.review')[0]).toMatchObject({ prompt: 'read-aloud', rating: 3 });
    expect('selfChecked' in eventsOf(h.outcome(), 'item.review')[0]!).toBe(false); // recognised: checked
    cleanup();

    const typed = mount(ScriptActivity, { plan, content: only, state: makeState('ar'), speech: { canListen: true, sttProvider: 'test' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Type instead' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'bayt' } });
    press('Check');
    expect(eventsOf(typed.outcome(), 'item.review')[0]).toMatchObject({ prompt: 'recognize', skill: 'reading', rating: 3 });
    expect('selfChecked' in eventsOf(typed.outcome(), 'item.review')[0]!).toBe(false); // typed and compared: checked
  });

  it('plays the sound to pick by ear once the voices are known, when they were not at first', async () => {
    const only: ScriptContent = { kind: 'script', units: [], prompts: [content.prompts[1]!] };
    let known!: () => void;
    const holdStatus = new Promise<void>((resolve) => {
      known = resolve;
    });
    const h = mount(ScriptActivity, { plan, content: only, state: makeState('ar'), holdStatus });
    expect(h.speech.spoken).toHaveLength(0);
    known();
    expect(await screen.findByText('Which one did you hear?')).toBeInTheDocument();
    await waitFor(() => expect(h.speech.spoken.map((said) => said.text)).toEqual(['ب']));
  });

  it('asks by sound description instead of audio when sound is off', async () => {
    const only: ScriptContent = { kind: 'script', units: [], prompts: [content.prompts[1]!] };
    const h = mount(ScriptActivity, { plan, content: only, state: makeState('ar'), a11y: { noAudio: true } });
    expect(await screen.findByText(/Which one is read/)).toBeInTheDocument();
    expect(h.speech.spoken).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'ب' }));
    press('Continue');
    expect(eventsOf(h.outcome(), 'item.review')[0]).toMatchObject({ prompt: 'recognize', skill: 'reading', rating: 3 });
  });

  it('keeps a checkpoint with the symbols met so far', async () => {
    const h = mount(ScriptActivity, { plan, content, state: makeState('ar') });
    press('Try them');
    const partial = h.session.checkpoint.mock.calls.at(-1)?.[0] as Array<{ type: string; completed?: boolean }>;
    expect(partial.map((e) => e.type)).toEqual(['item.introduced', 'activity.completed']);
    expect(partial.at(-1)).toMatchObject({ completed: false });
  });
});
