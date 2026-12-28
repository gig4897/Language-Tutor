import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SpeechHub } from '@/contracts';
import { A11yProvider } from '@/ui';
import { ServicesProvider } from '../../services';
import type { Services } from '../../services';
import { Composer } from '../task/shared/Composer';
import type { ComposerMessage } from '../task/shared/Composer';
import { fakeSpeech, makeServices, resetA11y, setA11y } from '../task/testing';
import type { FakeSpeech } from '../task/testing';
import { VENDOR_SPEECH_COPY, VendorSpeechQuestion } from './VendorSpeechQuestion';
import { VendorSpeechSettings } from './VendorSpeechSettings';

afterEach(() => {
  cleanup();
  resetA11y();
});

const within = (services: Services, ui: React.ReactElement) =>
  render(
    <A11yProvider>
      <ServicesProvider services={services}>{ui}</ServicesProvider>
    </A11yProvider>,
  );

function composer(speech: FakeSpeech) {
  const onSend = vi.fn<(message: ComposerMessage) => void>();
  const view = within(makeServices({ speech }), <Composer lang="fr" prefer="speak" onSend={onSend} />);
  return { onSend, user: userEvent.setup(), ...view };
}

const question = () => screen.queryByTestId('vendor-speech-listen');

describe('the one-time question about the browser’s speech recognition', () => {
  it('is asked where the microphone is wanted, in plain words, with typing already possible', async () => {
    const speech = fakeSpeech({ vendorOnly: { listen: true } });
    const { user, onSend } = composer(speech);
    const asked = await screen.findByTestId('vendor-speech-listen');
    expect(asked).toHaveTextContent(
      'Your browser can turn speech into text, but it does that on its maker’s servers (Google for Chrome, Microsoft for Edge). Use it? You can type instead, or connect a provider that transcribes speech.',
    );
    expect(screen.getByRole('button', { name: 'Use the browser’s' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Type instead' })).toBeInTheDocument();
    // Nothing has been sent anywhere, and the learner does not have to answer to carry on: typing works.
    expect(speech.listens).toBe(0);
    expect(speech.consent.answers).toEqual([]);
    await user.type(screen.getByRole('textbox'), 'Bonjour{Enter}');
    expect(onSend).toHaveBeenCalledWith({ text: 'Bonjour', via: 'typed' });
  });

  it('“Use the browser’s”: records yes, brings the microphone, and never asks again', async () => {
    const speech = fakeSpeech({ vendorOnly: { listen: true }, transcripts: ['Bonjour'] });
    const { user, unmount } = composer(speech);
    await user.click(await screen.findByRole('button', { name: 'Use the browser’s' }));
    expect(speech.consent.answers).toEqual([['listen', true]]);
    expect(question()).toBeNull();
    // The microphone is now what is offered.
    expect(await screen.findByRole('button', { name: 'Start speaking' })).toBeInTheDocument();

    // Another screen, later: the answer stands.
    unmount();
    composer(speech);
    expect(await screen.findByRole('button', { name: 'Start speaking' })).toBeInTheDocument();
    expect(question()).toBeNull();
    expect(speech.consent.answers).toHaveLength(1);
  });

  it('“Type instead”: records no, keeps the keyboard, and never asks again', async () => {
    const speech = fakeSpeech({ vendorOnly: { listen: true } });
    const { user, onSend, unmount } = composer(speech);
    await user.click(await screen.findByRole('button', { name: 'Type instead' }));
    expect(speech.consent.answers).toEqual([['listen', false]]);
    expect(question()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Start speaking' })).toBeNull();
    await user.type(screen.getByRole('textbox'), 'Un café{Enter}');
    expect(onSend).toHaveBeenCalledWith({ text: 'Un café', via: 'typed' });
    expect(speech.listens).toBe(0);

    unmount();
    composer(speech);
    await screen.findByRole('textbox');
    await act(async () => {});
    expect(question()).toBeNull();
    expect(speech.consent.answers).toHaveLength(1);
  });

  it('is not asked when listening does not go through the browser’s service, or the microphone is switched off', async () => {
    composer(fakeSpeech({ canListen: true }));
    expect(await screen.findByRole('button', { name: 'Start speaking' })).toBeInTheDocument();
    expect(question()).toBeNull();
    cleanup();

    setA11y({ noMic: true });
    composer(fakeSpeech({ vendorOnly: { listen: true } }));
    await screen.findByRole('textbox');
    await act(async () => {});
    expect(question()).toBeNull();
  });

  it('is not asked by a hub that cannot record an answer', async () => {
    const speech = fakeSpeech({ vendorOnly: { listen: true } });
    const { setVendorConsent: _set, vendorConsent: _get, ...older } = speech;
    void _set;
    void _get;
    within(makeServices({ speech: older as SpeechHub }), <VendorSpeechQuestion lang="fr" kind="listen" />);
    await act(async () => {});
    expect(question()).toBeNull();
  });
});

describe('the same question for the tutor’s voice', () => {
  it('asks once, and either answer is recorded', async () => {
    const speech = fakeSpeech({ vendorOnly: { speak: true } });
    const user = userEvent.setup();
    const first = within(makeServices({ speech }), <VendorSpeechQuestion lang="hi" kind="speak" />);
    const asked = await screen.findByTestId('vendor-speech-speak');
    expect(asked).toHaveTextContent(VENDOR_SPEECH_COPY.speak.question);
    expect(asked).toHaveTextContent('the text is sent there');
    await user.click(screen.getByRole('button', { name: 'Read instead' }));
    expect(speech.consent.answers).toEqual([['speak', false]]);
    expect(screen.queryByTestId('vendor-speech-speak')).toBeNull();
    expect((await speech.status('hi')).canSpeak).toBe(false);

    first.unmount();
    within(makeServices({ speech }), <VendorSpeechQuestion lang="hi" kind="speak" />);
    await act(async () => {});
    expect(screen.queryByTestId('vendor-speech-speak')).toBeNull();
  });

  it('is not asked when audio is switched off', async () => {
    setA11y({ noAudio: true });
    within(makeServices({ speech: fakeSpeech({ vendorOnly: { speak: true } }) }), <VendorSpeechQuestion lang="hi" kind="speak" />);
    await act(async () => {});
    expect(screen.queryByTestId('vendor-speech-speak')).toBeNull();
  });
});

describe('the answers, in Settings › About and privacy', () => {
  it('shows both answers and lets either be changed', async () => {
    const speech = fakeSpeech({ vendorOnly: { listen: true, speak: true } });
    speech.setVendorConsent?.('listen', true);
    const user = userEvent.setup();
    within(makeServices({ speech }), <VendorSpeechSettings />);
    const listen = screen.getByRole('switch', { name: 'Use the browser’s speech recognition' });
    const speak = screen.getByRole('switch', { name: 'Use the browser’s online voices' });
    expect(listen).toBeChecked();
    expect(speak).not.toBeChecked();
    expect(screen.getByText(/You said yes\./)).toBeInTheDocument();
    expect(screen.getByText(/Not asked yet/)).toBeInTheDocument();

    await user.click(listen);
    await user.click(speak);
    expect(speech.vendorConsent?.('listen')).toBe('denied');
    expect(speech.vendorConsent?.('speak')).toBe('granted');
    await waitFor(() => expect(listen).not.toBeChecked());
    expect(speak).toBeChecked();
    // Changed here, so the question is not asked in an activity either.
    expect((await speech.status('fr')).listenNeedsConsent).toBe(false);
  });

  it('follows an answer given elsewhere, and is absent for a hub without the control', async () => {
    const speech = fakeSpeech({ vendorOnly: { listen: true } });
    const view = within(makeServices({ speech }), <VendorSpeechSettings />);
    expect(screen.getByRole('switch', { name: 'Use the browser’s speech recognition' })).not.toBeChecked();
    act(() => speech.setVendorConsent?.('listen', true));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Use the browser’s speech recognition' })).toBeChecked());
    view.unmount();

    const { setVendorConsent: _set, vendorConsent: _get, ...older } = speech;
    void _set;
    void _get;
    within(makeServices({ speech: older as SpeechHub }), <VendorSpeechSettings />);
    expect(screen.queryByTestId('vendor-speech-settings')).toBeNull();
  });
});
