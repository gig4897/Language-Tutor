/**
 * Test helpers for the task, feedback and checkpoint renderers: sample services with a
 * scriptable tutor and microphone, plus small builders for plans and content. Tests only.
 */
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { KIND_STRAND } from '@/contracts/activity';
import { DEFAULT_A11Y } from '@/contracts/learner';
import { SpeechError } from '@/contracts/speech';
import type { ActivityKind, ActivityPlan, LangCode, LearnerContext, LearnerState, ListeningSession, NewEvent, Sentence, SpeechHub, TaskContent, TaskScenario, Transcript, TutorModel, VendorSpeech } from '@/contracts';
import { useA11yStore } from '@/ui';
import { createSampleServices } from '../../sample/services';
import { ServicesProvider } from '../../services';
import type { Services } from '../../services';
import { ActivitySessionContext } from '../stream/session';
import { vendorConsentFake } from '../speech-consent/testing';
import type { VendorConsentFake } from '../speech-consent/testing';
import type { ActivitySession } from '../stream/session';

/** A sentence whose words are plain, known tokens with lexicon ids (enough for TargetText to render and be tapped). */
export function sentenceOf(text: string, en = ''): Sentence {
  const tokens = text
    .split(/(\s+|[!?.,]+)/)
    .filter(Boolean)
    .map((surface) => {
      const isWord = /\p{L}/u.test(surface);
      return { surface, isWord, itemIds: isWord ? [`lex:fr:${surface.toLowerCase()}|other`] : [], known: true, isNew: false, ...(isWord ? { gloss: `meaning of ${surface}` } : {}) };
    });
  return { text, en, tokens };
}

export const CAFE: TaskScenario = {
  id: 'task:fr:order-coffee-paris',
  title: 'Order at a café',
  cefr: 'A1',
  canDo: 'I can order a drink and something to eat in a café and pay for them.',
  setting: { country: 'FR', place: 'A café terrace on rue Montorgueil, Paris', scene: 'It is nine in the morning. The waiter comes over.' },
  learnerRole: 'A customer who wants a hot drink',
  tutorRole: 'A brisk but friendly Parisian waiter',
  goal: 'Get a hot drink and something to eat, then pay.',
  successCriteria: ['Greets the waiter before ordering', 'Orders a drink and a food item', 'Asks for the bill and pays'],
  tutorFacts: ['There are no croissants left'],
  usefulChunks: [
    { text: 'Bonjour !', en: 'Hello!' },
    { text: "Je voudrais un café, s'il vous plaît.", en: "I'd like a coffee, please." },
    { text: "L'addition, s'il vous plaît.", en: 'The bill, please.' },
  ],
  targetGrammar: [],
  register: 'neutral',
};

export function taskContent(overrides: Partial<TaskContent> = {}): TaskContent {
  return { kind: 'task', scenario: CAFE, opening: sentenceOf('Bonjour ! Vous désirez ?', 'Hello! What would you like?'), systemPrompt: 'test', maxTurns: 6, ...overrides };
}

export function makePlan(kind: ActivityKind, lang: LangCode = 'fr', overrides: Partial<ActivityPlan> = {}): ActivityPlan {
  return {
    id: `plan-${kind}`,
    kind,
    strand: KIND_STRAND[kind],
    lang,
    reason: 'Test',
    estMinutes: 5,
    level: 1.2,
    reviewItemIds: [],
    newItemIds: [],
    constraints: { coverage: [0.95, 0.98], maxNewItems: 0, lengthTokens: 60, romanization: 'off', metaLanguage: 'en' },
    seed: {},
    needsModel: kind === 'task',
    skills: ['speaking', 'writing'],
    ...overrides,
  };
}

export function learnerOf(services: Services, lang: LangCode = 'fr'): { state: LearnerState; context: LearnerContext } {
  const state = services.engine.reduce(lang, [], [], Date.UTC(2026, 11, 27));
  return { state, context: services.engine.learnerContext(state, services.engine.profile([]), []) };
}

export interface FakeSpeech extends SpeechHub {
  /** Everything passed to `speak`, in order. */
  spoken: string[];
  listens: number;
  /** The learner's answers about the browser's own speech service. */
  consent: VendorConsentFake;
}

/**
 * A speech hub for tests: says nothing aloud, and "hears" the queued transcripts. `vendorOnly`
 * marks a route (listening, speaking) as one only the browser's own speech service can serve —
 * unusable until the learner agrees, as the contract says.
 */
export function fakeSpeech(
  options: { canListen?: boolean; canSpeak?: boolean; transcripts?: Array<string | Partial<Transcript>>; listenError?: SpeechError; speakError?: SpeechError; vendorOnly?: Partial<Record<VendorSpeech, boolean>> } = {},
): FakeSpeech {
  const queue = [...(options.transcripts ?? [])];
  const consent = vendorConsentFake(options.vendorOnly);
  const hub: FakeSpeech = {
    spoken: [],
    listens: 0,
    consent,
    vendorConsent: consent.vendorConsent,
    setVendorConsent: consent.setVendorConsent,
    status: async () => consent.apply({ canSpeak: options.canSpeak ?? true, canListen: options.canListen ?? true, ttsProvider: 'fake', sttProvider: options.canListen === false ? null : 'fake', voiceCount: 1 }),
    subscribe: consent.subscribe,
    stop: () => {},
    async speak(text, { onBoundary }) {
      hub.spoken.push(text);
      if (options.speakError) throw options.speakError;
      onBoundary?.(0);
    },
    async listen(): Promise<ListeningSession> {
      hub.listens += 1;
      if (options.listenError) throw options.listenError;
      let settle: (transcript: Transcript) => void = () => {};
      const done = new Promise<Transcript>((resolve) => {
        settle = resolve;
      });
      const finish = () => {
        const next = queue.shift();
        const transcript: Transcript = { text: '', durationMs: 4000, ...(typeof next === 'string' ? { text: next } : next) };
        settle(transcript);
        return transcript;
      };
      return { stop: async () => finish(), cancel: () => {}, done };
    },
  };
  return hub;
}

/** Sample services with the given parts replaced. `model` makes a connection show as active. */
export function makeServices(overrides: Partial<Services> = {}, options: { model?: boolean } = {}): Services {
  const base = createSampleServices();
  const models = options.model ? { ...base.models, active: async () => ({ connectionId: 'test', label: 'Test model' }) as TutorModel } : base.models;
  return { ...base, speech: fakeSpeech(), models, ...overrides };
}

export interface SessionSpy extends ActivitySession {
  checkpoints: NewEvent[][];
  summaries: string[];
  setAsides: number;
}

export function sessionSpy(): SessionSpy {
  const spy: SessionSpy = {
    checkpoints: [],
    summaries: [],
    setAsides: 0,
    checkpoint: (events) => {
      spy.checkpoints.push(events);
    },
    describe: (summary) => {
      spy.summaries.push(summary);
    },
    setAside: () => {
      spy.setAsides += 1;
    },
  };
  return spy;
}

export function renderActivity(ui: ReactElement, services: Services, session: ActivitySession = sessionSpy()) {
  return render(
    <ServicesProvider services={services}>
      <ActivitySessionContext.Provider value={session}>{ui}</ActivitySessionContext.Provider>
    </ServicesProvider>,
  );
}

/** Set accessibility preferences for a test; call `resetA11y()` afterwards. */
export function setA11y(prefs: Partial<typeof DEFAULT_A11Y>): void {
  useA11yStore.setState({ prefs: { ...DEFAULT_A11Y, ...prefs } });
}
export function resetA11y(): void {
  useA11yStore.setState({ prefs: { ...DEFAULT_A11Y } });
}

/** A promise with its resolve/reject exposed, to hold a tutor call open in a test. */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
