/**
 * A small harness for renderer tests: sample services with the real answer checker, a speech
 * hub the test controls, and the activity session the stream would provide.
 */
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import { createMemoryContentRepo } from '@/content';
import type { ActivityContent, ActivityPlan, LangCode, LearnerState, ListeningSession, SpeechHub, SpeechStatus, Transcript, VendorSpeech } from '@/contracts';
import { SpeechError } from '@/contracts/speech';
import { DEFAULT_A11Y } from '@/contracts/learner';
import { createLanguageTools } from '@/lang';
import { useA11yStore } from '@/ui';
import { useLangStore } from '../../hooks';
import { createSampleServices } from '../../sample/services';
import { ServicesProvider } from '../../services';
import type { Services } from '../../services';
import { vendorConsentFake } from '../speech-consent/testing';
import type { VendorConsentFake } from '../speech-consent/testing';
import { ActivitySessionContext } from '../stream/session';
import { makeContext, makeState } from '../stream/testing';
import type { ActivityOutcome, ActivityRenderer } from '../stream/types';

export interface FakeSpeech extends SpeechHub {
  spoken: Array<{ text: string; voice?: number; rate?: number; lang: LangCode }>;
  /** What the recogniser "hears" next. */
  transcript: string;
  listens: number;
  status_: SpeechStatus;
  /** Set to keep `status()` waiting, as a device does while its voices load. */
  holdStatus: Promise<unknown> | null;
  /** Make the next speak() fail with this error. */
  failNext: Error | null;
  /** The learner's answers about the browser's own speech service. */
  consent: VendorConsentFake;
}

/**
 * `vendorOnly` marks a route (listening, speaking) as one only the browser's own speech service
 * can serve: `status_` then says what it could do once the learner agrees.
 */
export function fakeSpeech(status: Partial<SpeechStatus> = {}, vendorOnly: Partial<Record<VendorSpeech, boolean>> = {}): FakeSpeech {
  const consent = vendorConsentFake(vendorOnly);
  const fake: FakeSpeech = {
    consent,
    vendorConsent: consent.vendorConsent,
    setVendorConsent: consent.setVendorConsent,
    spoken: [],
    transcript: '',
    listens: 0,
    failNext: null,
    holdStatus: null,
    status_: { canSpeak: true, canListen: false, ttsProvider: 'test', sttProvider: null, voiceCount: 2, ...status },
    async status() {
      if (fake.holdStatus) await fake.holdStatus;
      return consent.apply(fake.status_);
    },
    async speak(text, options) {
      if (fake.failNext) {
        const error = fake.failNext;
        fake.failNext = null;
        throw error;
      }
      fake.spoken.push({ text, lang: options.lang, ...(options.voice === undefined ? {} : { voice: options.voice }), ...(options.rate === undefined ? {} : { rate: options.rate }) });
      options.onBoundary?.(0);
      if (options.signal?.aborted) throw new SpeechError('aborted', 'stopped');
    },
    stop() {},
    async listen(): Promise<ListeningSession> {
      fake.listens += 1;
      const transcript: Transcript = { text: fake.transcript, durationMs: 1200 };
      let settle: (value: Transcript) => void = () => {};
      const done = new Promise<Transcript>((resolve) => {
        settle = resolve;
      });
      // Resolve on the next tick, as if the learner had spoken and paused.
      setTimeout(() => settle(transcript), 0);
      return { done, stop: async () => (settle(transcript), transcript), cancel() {} };
    },
    subscribe: consent.subscribe,
  };
  return fake;
}

export interface Harness {
  onDone: ReturnType<typeof vi.fn<(outcome: ActivityOutcome) => void>>;
  session: { checkpoint: ReturnType<typeof vi.fn>; describe: ReturnType<typeof vi.fn>; setAside: ReturnType<typeof vi.fn> };
  speech: FakeSpeech;
  services: Services;
  /** The outcome handed to `onDone`. */
  outcome(): ActivityOutcome;
  ui: ReturnType<typeof render>;
}

export function mount<C extends ActivityContent>(
  Renderer: ActivityRenderer<C>,
  input: { plan: ActivityPlan; content: C; state?: LearnerState; speech?: Partial<SpeechStatus>; a11y?: Partial<typeof DEFAULT_A11Y>; holdStatus?: Promise<unknown> },
): Harness {
  useA11yStore.setState({ prefs: { ...DEFAULT_A11Y, ...input.a11y } });
  useLangStore.setState({ chosen: input.plan.lang });
  const speech = fakeSpeech(input.speech);
  speech.holdStatus = input.holdStatus ?? null;
  const services: Services = { ...createSampleServices(), speech, tools: createLanguageTools(createMemoryContentRepo()) };
  const onDone = vi.fn<(outcome: ActivityOutcome) => void>();
  const session = { checkpoint: vi.fn(), describe: vi.fn(), setAside: vi.fn() };
  const element: ReactElement = (
    <ServicesProvider services={services}>
      <ActivitySessionContext.Provider value={session}>
        <Renderer plan={input.plan} content={input.content} state={input.state ?? makeState(input.plan.lang)} context={makeContext(input.plan.lang)} onDone={onDone} />
      </ActivitySessionContext.Provider>
    </ServicesProvider>
  );
  const ui = render(element);
  return {
    onDone,
    session,
    speech,
    services,
    ui,
    outcome() {
      const call = onDone.mock.calls[0];
      if (!call) throw new Error('onDone was not called');
      return call[0];
    },
  };
}

/** Events of one type from an outcome. */
export function eventsOf<T extends string>(outcome: ActivityOutcome, type: T) {
  return outcome.events.filter((event) => event.type === type) as Array<Extract<ActivityOutcome['events'][number], { type: T }>>;
}
