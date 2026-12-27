import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createSpeechHub } from './hub';
import { SPEECH_LAB_SAMPLES, SpeechLab } from './SpeechLab';
import { fakeEnv, fakeModelHub, voice } from './testing/fakes';

afterEach(cleanup);

function mount() {
  const env = fakeEnv({ voices: [voice('Paulina', 'es-MX'), voice('Lekha', 'hi-IN')] });
  const modelHub = fakeModelHub();
  const hub = createSpeechHub({ modelHub, env });
  render(<SpeechLab modelHub={modelHub} hub={hub} />);
  return { env, modelHub, hub };
}

describe('SpeechLab', () => {
  it('shows what the hub decided for the chosen language', async () => {
    mount();
    const status = await screen.findByTestId('speech-status');
    await waitFor(() => expect(status.textContent).toContain('speak: yes via device (good)'));
    expect(status.textContent).toContain('listen: yes via transcribe');
    expect(status.textContent).toContain('device 1, provider 3');

    fireEvent.click(screen.getByRole('button', { name: 'Bengali' }));
    await waitFor(() => expect(status.textContent).toContain('speak: yes via provider (good)'));
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe(SPEECH_LAB_SAMPLES.bn);
    expect(screen.getByRole('textbox').getAttribute('lang')).toBe('bn-BD');
  });

  it('sets the text direction for Arabic', async () => {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Arabic' }));
    await waitFor(() => expect(screen.getByRole('textbox').getAttribute('dir')).toBe('rtl'));
  });

  it('speaks the sample and lists the device voices', async () => {
    const { env } = mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Speak (automatic)' }));
    await waitFor(() => expect(env.synthFake.texts).toEqual([SPEECH_LAB_SAMPLES.es]));
    await waitFor(() => expect(screen.getByText(/spoke via auto/)).toBeTruthy());
    expect(screen.getByText(/Paulina · es-MX · standard · on device/)).toBeTruthy();
  });

  it('records, transcribes and compares with the text', async () => {
    const { env } = mount();
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'Hola, mundo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Record' }));
    await waitFor(() => expect(env.recorders.instances).toHaveLength(1));
    env.graph.level = 0.2;
    await new Promise((resolve) => setTimeout(resolve, 300));
    fireEvent.click(screen.getByRole('button', { name: 'Stop and transcribe' }));

    const transcript = await screen.findByTestId('speech-transcript');
    expect(transcript.textContent).toContain('hola mundo');
    const verdict = await screen.findByTestId('speech-intelligibility');
    expect(verdict.textContent).toContain('The recogniser understood this.');
    expect(verdict.textContent).toContain('100%');
  });

  it('shows errors with their plain-language hint', async () => {
    const { env } = mount();
    env.micError = 'NotAllowedError';
    fireEvent.click(await screen.findByRole('button', { name: 'Record' }));
    await waitFor(() => expect(screen.getByText(/mic-denied/)).toBeTruthy());
    expect(screen.getByText(/type your answer/)).toBeTruthy();
  });

  it('makes and disposes its own hub when none is given', async () => {
    const modelHub = fakeModelHub(null);
    const { unmount } = render(<SpeechLab modelHub={modelHub} />);
    // happy-dom has no speech APIs, so the real browser environment reports "no" everywhere.
    const status = await screen.findByTestId('speech-status');
    await waitFor(() => expect(status.textContent).toContain('listen: no — typing only'));
    expect(status.textContent).toContain('speak: no');
    unmount();
  });
});
