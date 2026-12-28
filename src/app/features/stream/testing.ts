/**
 * Fakes for stream and renderer tests: plans, a learner state, and a scripted environment for
 * the controller (an engine that plans what the test says, a tutor whose realisations the test
 * resolves, an in-memory event log).
 */
import { KIND_STRAND } from '@/contracts/activity';
import { DEFAULT_A11Y } from '@/contracts/learner';
import type {
  ActivityContent,
  ActivityKind,
  ActivityPlan,
  ContentRepo,
  Engine,
  EventStore,
  LangCode,
  LearnEvent,
  LearnerContext,
  LearnerState,
  NewEvent,
  Profile,
  Sentence,
  TextToken,
  Tutor,
} from '@/contracts';
import { sampleFluency, SAMPLE_STRANDS, SAMPLE_WEEK } from '@/ui/sample/data';
import type { Capabilities, StreamEnv } from './controller';
import { createMemoryStreamStorage } from './storage';

let planCount = 0;

export function makePlan(kind: ActivityKind, overrides: Partial<ActivityPlan> = {}): ActivityPlan {
  planCount += 1;
  const fluency = kind === 'retell' || kind === 'shadow' || kind === 'speedread';
  return {
    id: `${kind}-${planCount}`,
    kind,
    strand: KIND_STRAND[kind],
    lang: 'fr',
    reason: `Because ${kind}`,
    estMinutes: 3,
    level: 0.5,
    reviewItemIds: [],
    newItemIds: [],
    constraints: { coverage: fluency ? [0.99, 1] : [0.95, 0.98], maxNewItems: 0, lengthTokens: 40, romanization: 'shown', metaLanguage: 'en' },
    seed: {},
    needsModel: kind === 'story' || kind === 'culture' || kind === 'task' || kind === 'retell' || kind === 'feedback',
    skills: ['reading'],
    ...overrides,
  };
}

export function makeState(lang: LangCode = 'fr', eventCount = 0): LearnerState {
  const fluency = sampleFluency();
  return {
    lang,
    items: new Map(),
    abilities: fluency.bySkill,
    fluency,
    strands: SAMPLE_STRANDS,
    week: SAMPLE_WEEK,
    errors: [],
    seenTasks: {},
    seenCulture: {},
    lastCheckpointAtStudyMs: 0,
    eventCount,
  };
}

export function makeContext(lang: LangCode = 'fr'): LearnerContext {
  return { lang, level: 0.5, cefrLabel: 'pre-A1', reason: '', interests: [], knownTopRank: 100, knownExtra: [], unknownInBand: [], grammarSeen: [], recentErrors: [] };
}

/** A tokenised sentence from "word|itemId|gloss" specs (a bare string is punctuation or space). */
export function makeSentence(en: string, specs: Array<string | [surface: string, itemId: string, gloss?: string, extra?: Partial<TextToken>]>, rom?: string): Sentence {
  const tokens: TextToken[] = specs.map((spec) =>
    typeof spec === 'string'
      ? { surface: spec, isWord: false, itemIds: [], known: true, isNew: false }
      : { surface: spec[0], isWord: true, itemIds: [spec[1]], known: true, isNew: false, ...(spec[2] ? { gloss: spec[2] } : {}), ...(spec[3] ?? {}) },
  );
  return { text: tokens.map((token) => token.surface).join(''), en, tokens, ...(rom ? { rom } : {}) };
}

export const PROFILE: Profile = { activeLang: 'fr', reason: '', interests: [], weeklyGoalDays: 5, startedLevel: {}, a11y: DEFAULT_A11Y };

export interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export function memoryEvents(initial: LearnEvent[] = [], now: () => number = Date.now): EventStore & { log: LearnEvent[] } {
  const log: LearnEvent[] = [...initial];
  const listeners = new Set<(added: LearnEvent[]) => void>();
  let n = 0;
  return {
    log,
    async append(events: NewEvent[]) {
      const added = events.map((event) => ({ ...event, id: `e${String(++n).padStart(5, '0')}`, ts: event.ts ?? now(), device: 'test', v: 1 }) as LearnEvent);
      log.push(...added);
      for (const listener of listeners) listener(added);
      return added;
    },
    async all(lang) {
      return log.filter((event) => event.lang === lang || (lang !== null && event.lang === null)).sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1));
    },
    async count() {
      return log.length;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async deviceId() {
      return 'test';
    },
  };
}

type PlanInput = Parameters<Engine['nextActivity']>[0];

export interface FakeStream {
  env: StreamEnv;
  events: ReturnType<typeof memoryEvents>;
  storage: ReturnType<typeof createMemoryStreamStorage>;
  /** Every call the controller made to the engine for a plan. */
  planCalls: PlanInput[];
  /** Every plan handed to the tutor, with the handle that settles it. */
  realiseCalls: Array<{ plan: ActivityPlan; settle: Deferred<ActivityContent>; previous?: ActivityContent }>;
  /** Decide what the engine plans. */
  setPlanner(planner: (input: PlanInput, call: number) => ActivityPlan): void;
  /** When true (default) the tutor resolves at once with `contentFor(plan)`. */
  autoRealise: boolean;
  /** Make the tutor fail for a kind. */
  failKinds: Map<ActivityKind, unknown>;
  clock: { now: number };
  renderers: Set<ActivityKind>;
}

export function contentFor(plan: ActivityPlan): ActivityContent {
  const sentences = [makeSentence('Hello.', [['Bonjour', 'lex:fr:bonjour|intj', 'hello'], '.'])];
  switch (plan.kind) {
    case 'review':
      return { kind: 'review', prompts: [] };
    case 'script':
      return { kind: 'script', units: [], prompts: [] };
    case 'perception':
      return { kind: 'perception', contrast: { id: 'sound:fr:u-ou', title: 'u / ou', tip: 'Round the lips.', order: 1, pairs: [] }, trials: [] };
    case 'retell':
    case 'shadow':
      return { kind: plan.kind, sentences, rounds: [30, 20], prompt: { text: 'Répète.', en: 'Repeat.' } };
    case 'checkpoint':
      return { kind: 'checkpoint', vocab: [], imitation: [], speakingPrompt: { text: 'Talk.', en: 'Talk.' } };
    case 'task':
    case 'feedback':
      return { kind: 'feedback', items: [] };
    default:
      return { kind: plan.kind, title: { text: 'Titre', en: 'Title' }, sentences, questions: [], coverage: 1, newItems: [] };
  }
}

export function fakeStream(options: { lang?: LangCode; caps?: Capabilities; events?: LearnEvent[] } = {}): FakeStream {
  const lang = options.lang ?? 'fr';
  const clock = { now: Date.UTC(2026, 11, 27, 12) };
  const events = memoryEvents(options.events, () => clock.now);
  const storage = createMemoryStreamStorage();
  const planCalls: PlanInput[] = [];
  const realiseCalls: FakeStream['realiseCalls'] = [];
  let planner: (input: PlanInput, call: number) => ActivityPlan = (input) => makePlan(input.hasModel ? 'story' : 'review', { lang });

  const engine: Engine = {
    reduce: (l, log) => makeState(l, log.length),
    profile: () => PROFILE,
    async nextActivity(input) {
      planCalls.push(input);
      return planner(input, planCalls.length);
    },
    learnerContext: (state) => makeContext(state.lang),
    pKnown: () => 1,
    isKnown: () => true,
    coverage: () => 1,
    placementEvents: () => [],
  };

  const fake: FakeStream = {
    events,
    storage,
    planCalls,
    realiseCalls,
    setPlanner: (next) => {
      planner = next;
    },
    autoRealise: true,
    failKinds: new Map(),
    clock,
    // As in the app: every kind but `checkpoint`, which has no screen (there are no set exams).
    renderers: new Set(['review', 'script', 'perception', 'story', 'culture', 'task', 'feedback', 'retell', 'shadow', 'speedread']),
    env: undefined as unknown as StreamEnv,
  };

  const tutor = {
    realise(plan: ActivityPlan, _state: LearnerState, _context: LearnerContext, previous?: ActivityContent) {
      const settle = deferred<ActivityContent>();
      realiseCalls.push({ plan, settle, ...(previous ? { previous } : {}) });
      if (fake.failKinds.has(plan.kind)) settle.reject(fake.failKinds.get(plan.kind));
      else if (fake.autoRealise) settle.resolve(contentFor(plan));
      return settle.promise;
    },
  } as unknown as Tutor;

  const content = { lexicon: async () => [] } as unknown as ContentRepo;

  fake.env = {
    engine,
    tutor,
    content,
    events,
    record: async (list) => {
      await events.append(list);
    },
    hasRenderer: (kind) => fake.renderers.has(kind),
    storage,
    now: () => clock.now,
    graceMs: 0,
  };
  return fake;
}

/** Let queued promise callbacks run. */
export async function settle(times = 12): Promise<void> {
  for (let i = 0; i < times; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  for (let i = 0; i < times; i++) await Promise.resolve();
}
