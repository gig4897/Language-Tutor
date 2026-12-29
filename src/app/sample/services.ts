/**
 * Lightweight in-memory implementations of every service contract, backed by sample data.
 * They exist so the shell, the gallery and component tests run before (and without) the real
 * modules. They are deliberately simple: no persistence, no network, canned content.
 */
import { DEFAULT_A11Y } from '@/contracts/learner';
import { ModelError } from '@/contracts/model';
import { SpeechError } from '@/contracts/speech';
import type {
  Account,
  ActivityContent,
  ActivityPlan,
  AuthClient,
  CheckpointPack,
  ConnectionTest,
  ContentRepo,
  DictEntry,
  Engine,
  EventStore,
  LangCode,
  LanguageTools,
  LearnEvent,
  LearnerState,
  LexEntry,
  ListeningSession,
  ModelConnection,
  ModelHub,
  NewEvent,
  Profile,
  ProviderPreset,
  RawToken,
  SpeechHub,
  SyncEngine,
  SyncStatus,
  Transcript,
  Tutor,
  TutorModel,
} from '@/contracts';
import { SAMPLE_DICT, SAMPLE_SENTENCES, SAMPLE_STRANDS, SAMPLE_WEEK, sampleFluency, sampleSentence } from '@/ui/sample/data';
import { createBoardLoader } from '../features/models/board';
import type { Services } from '../services';

const uuid = (): string =>
  globalThis.crypto?.randomUUID?.() ??
  'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

function emitter<T>() {
  const listeners = new Set<(value: T) => void>();
  return {
    emit: (value: T) => listeners.forEach((listener) => listener(value)),
    subscribe: (listener: (value: T) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/* ───────────────────────────── events, sync, auth ───────────────────────────── */

function createEventStore(): EventStore {
  const log: LearnEvent[] = [];
  const changes = emitter<LearnEvent[]>();
  const device = `sample-${uuid().slice(0, 8)}`;
  return {
    async append(events: NewEvent[]) {
      const added = events.map((event) => ({ ...event, id: uuid(), ts: event.ts ?? Date.now(), device, v: 1 }) as LearnEvent);
      log.push(...added);
      changes.emit(added);
      return added;
    },
    async all(lang) {
      return log.filter((event) => event.lang === lang || (lang !== null && event.lang === null)).sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id));
    },
    async count() {
      return log.length;
    },
    subscribe: changes.subscribe,
    async deviceId() {
      return device;
    },
  };
}

function createAuth(): AuthClient & { peek(): Account | null } {
  let account: Account | null = null;
  const changes = emitter<Account | null>();
  const set = (next: Account | null) => {
    account = next;
    changes.emit(account);
  };
  return {
    peek: () => account,
    async current() {
      return account;
    },
    async signUp(email, _password, name) {
      set({ id: 'sample-user', email, name });
      return account!;
    },
    async signIn(email) {
      set({ id: 'sample-user', email });
      return account!;
    },
    async signOut() {
      set(null);
    },
    async deleteAccount() {
      set(null);
    },
    subscribe: changes.subscribe,
  };
}

function createSync(auth: AuthClient & { peek(): Account | null }, events: EventStore): SyncEngine {
  const changes = emitter<SyncStatus>();
  let status: SyncStatus = { state: 'signed-out', pending: 0, lastSyncedAt: null };
  const update = (next: SyncStatus) => {
    status = next;
    changes.emit(status);
  };
  auth.subscribe((account) => update(account ? { state: 'idle', pending: 0, lastSyncedAt: Date.now() } : { state: 'signed-out', pending: status.pending, lastSyncedAt: null }));
  events.subscribe((added) => {
    if (status.state === 'signed-out') update({ ...status, pending: status.pending + added.length });
  });
  return {
    status: () => status,
    async syncNow() {
      if (!auth.peek()) return status;
      update({ ...status, state: 'syncing' });
      await new Promise((resolve) => setTimeout(resolve, 400));
      update({ state: 'idle', pending: 0, lastSyncedAt: Date.now() });
      return status;
    },
    subscribe: changes.subscribe,
  };
}

/* ───────────────────────────── content + language tools ───────────────────────────── */

function sampleLexicon(lang: LangCode): LexEntry[] {
  const seen = new Map<string, LexEntry>();
  let rank = 40;
  for (const sentence of SAMPLE_SENTENCES[lang]) {
    for (const token of sentence.tokens) {
      const id = token.itemIds[0];
      if (!token.isWord || !id || seen.has(id)) continue;
      rank += 37;
      seen.set(id, { id, lemma: token.surface, pos: 'other', rank, b: 1 + rank / 1000, glosses: [token.gloss ?? token.surface], rom: token.rom });
    }
  }
  return [...seen.values()];
}

const EMPTY_CHECKPOINT: CheckpointPack = { pseudowords: [], imitation: [], prompts: [] };

function createContent(): ContentRepo {
  const dictFor = (lang: LangCode): DictEntry[] =>
    lang === 'es' ? SAMPLE_DICT : sampleLexicon(lang).map((entry) => ({ headword: entry.lemma, pos: entry.pos, glosses: entry.glosses, rom: entry.rom, rank: entry.rank }));
  return {
    lexicon: async (lang) => sampleLexicon(lang),
    grammar: async () => [],
    script: async () => [],
    sounds: async () => [],
    chunks: async () => [],
    tasks: async () => [],
    culture: async () => [],
    slang: async () => [],
    checkpoint: async () => EMPTY_CHECKPOINT,
    images: async () => [],
    lookup: async (lang, form) => dictFor(lang).filter((entry) => entry.headword.toLocaleLowerCase() === form.trim().toLocaleLowerCase()),
    search: async (lang, query, limit = 20) => {
      const q = query.trim().toLocaleLowerCase();
      if (!q) return [];
      return dictFor(lang)
        .filter((entry) => entry.headword.toLocaleLowerCase().startsWith(q) || entry.glosses.some((gloss) => gloss.toLocaleLowerCase().includes(q)))
        .slice(0, limit);
    },
  };
}

function createTools(): LanguageTools {
  const normalize = (_lang: LangCode, text: string) =>
    text
      .normalize('NFC')
      .toLocaleLowerCase()
      .replace(/[\p{P}\p{S}]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  return {
    async tokenize(lang, text) {
      const Segmenter = (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
      if (!Segmenter) return text.split(/(\s+)/).filter(Boolean).map((surface): RawToken => ({ surface, isWord: /\S/.test(surface), itemIds: [] }));
      return Array.from(new Segmenter(lang, { granularity: 'word' }).segment(text), (part): RawToken => ({ surface: part.segment, isWord: Boolean(part.isWordLike), itemIds: [] }));
    },
    async romanize() {
      return undefined;
    },
    normalize,
    compare(lang, expected, given) {
      const g = normalize(lang, given);
      const correct = expected.some((answer) => normalize(lang, answer) === g);
      return { correct, close: correct, accentOnly: false };
    },
  };
}

/* ───────────────────────────── engine + tutor ───────────────────────────── */

const DEFAULT_PROFILE: Profile = { activeLang: null, reason: '', interests: [], weeklyGoalDays: 5, startedLevel: {}, a11y: DEFAULT_A11Y };

function createEngine(): Engine {
  let planCount = 0;
  const KINDS = ['story', 'review', 'task', 'shadow'] as const;
  const STRAND = { story: 'input', review: 'language', task: 'output', shadow: 'fluency' } as const;
  const REASON = { story: 'Balancing listening and reading', review: '12 words are due', task: 'Time to say something yourself', shadow: 'Speeding up what you know' } as const;
  return {
    reduce(lang, events, _lexicon, now): LearnerState {
      const fluency = sampleFluency();
      const items: LearnerState['items'] = new Map();
      for (const event of events) {
        if (event.type !== 'item.introduced') continue;
        items.set(event.itemId, {
          itemId: event.itemId,
          kind: 'lex',
          lang,
          source: event.source,
          stage: 'introduced',
          introducedAt: event.ts,
          encounters: 1,
          recalls: 0,
          lapses: 0,
          lookups: 0,
          lastSeenAt: event.ts,
          stability: 0,
          difficulty: 5,
          dueAt: now,
          b: 1.5,
          snapshot: event.snapshot,
        });
      }
      return {
        lang,
        items,
        abilities: fluency.bySkill,
        fluency,
        strands: SAMPLE_STRANDS,
        week: SAMPLE_WEEK,
        errors: [],
        seenTasks: {},
        seenCulture: {},
        lastCheckpointAtStudyMs: 0,
        eventCount: events.length,
      };
    },
    profile(events) {
      const profile: Profile = { ...DEFAULT_PROFILE, startedLevel: {} };
      for (const event of events) {
        if (event.type !== 'profile.set') continue;
        (profile as unknown as Record<string, unknown>)[event.key] = event.value;
      }
      return profile;
    },
    async nextActivity({ state, hasModel }) {
      const kind = KINDS[planCount++ % KINDS.length]!;
      const plan: ActivityPlan = {
        id: uuid(),
        kind,
        strand: STRAND[kind],
        lang: state.lang,
        reason: REASON[kind],
        estMinutes: kind === 'task' ? 6 : 4,
        level: state.fluency.score / 100,
        reviewItemIds: [],
        newItemIds: [],
        constraints: { coverage: kind === 'shadow' ? [0.99, 1] : [0.95, 0.98], maxNewItems: 3, lengthTokens: 60, romanization: 'shown', metaLanguage: 'en' },
        seed: {},
        needsModel: kind === 'task' && hasModel,
        skills: kind === 'task' ? ['speaking'] : kind === 'review' ? ['reading', 'writing'] : ['reading', 'listening'],
      };
      return plan;
    },
    learnerContext(state, profile) {
      return {
        lang: state.lang,
        level: state.fluency.score / 100,
        cefrLabel: state.fluency.cefr,
        reason: profile.reason,
        interests: profile.interests,
        knownTopRank: 400,
        knownExtra: [],
        unknownInBand: [],
        grammarSeen: [],
        recentErrors: state.errors,
      };
    },
    pKnown: () => 0.5,
    isKnown: () => false,
    coverage(tokens) {
      const words = tokens.filter((token) => token.isWord && !token.isNew);
      return words.length === 0 ? 1 : words.filter((token) => token.known).length / words.length;
    },
    placementEvents: () => [],
  };
}

function createTutor(tools: LanguageTools, engine: Engine): Tutor {
  return {
    async realise(plan): Promise<ActivityContent> {
      const sentences = SAMPLE_SENTENCES[plan.lang];
      if (plan.kind === 'review') {
        return {
          kind: 'review',
          prompts: sentences.map((s) => {
            const gap = s.tokens.findIndex((token) => token.isNew);
            const token = s.tokens[Math.max(0, gap)]!;
            return {
              itemId: token.itemIds[0] ?? 'lex:sample',
              prompt: 'cloze' as const,
              skill: 'writing' as const,
              sentence: s,
              gapTokenIndex: Math.max(0, gap),
              answers: [token.surface],
              item: { itemId: token.itemIds[0] ?? 'lex:sample', kind: 'lex' as const, stage: 'learning' as const },
            };
          }),
        };
      }
      return {
        kind: 'story',
        title: { text: sentences[0]!.text, en: 'A sample text', rom: sentences[0]!.rom },
        sentences,
        questions: [],
        coverage: engine.coverage(sentences.flatMap((s) => s.tokens)),
        newItems: [],
      };
    },
    async taskTurn({ task }) {
      return { reply: task.opening, goalMet: false, criteriaMet: task.scenario.successCriteria.map(() => false) };
    },
    async debrief() {
      return {
        goalMet: true,
        errors: [],
        level: 1.8,
        confidence: 0.7,
        wentWell: 'You asked for what you wanted in a full sentence.',
        measures: { tokens: 24, lexicalDiversity: 0.7, lexicalSophistication: 1, errorsPer100: 4 },
      };
    },
    async gradeProduction() {
      return { level: 1.8, confidence: 0.7, measures: { tokens: 18, lexicalDiversity: 0.7, lexicalSophistication: 1, errorsPer100: 5 } };
    },
    async lens({ mode, lang }) {
      const example = sampleSentence(lang);
      const word = example.tokens.find((token) => token.isNew) ?? example.tokens[0]!;
      return {
        mode,
        lines: mode === 'text' ? [example] : undefined,
        object: mode === 'object' ? { label: { text: word.surface, rom: word.rom, en: word.gloss ?? '' }, example, confidence: 0.82, alternatives: [] } : undefined,
        candidates: [{ itemId: word.itemIds[0] ?? 'lex:sample', text: { text: word.surface, rom: word.rom, en: word.gloss ?? '' }, entry: null, alreadyKnown: false }],
        via: 'vision-model',
      };
    },
    async annotate(lang, text, _state, en) {
      const raw = await tools.tokenize(lang, text);
      return { text, en: en ?? '', tokens: raw.map((token) => ({ ...token, known: false, isNew: false })) };
    },
    async explain() {
      return { answer: 'This is sample data — explanations come from the grammar pack once it is connected.', grammarIds: [], grounded: false };
    },
  };
}

/* ───────────────────────────── models ───────────────────────────── */

const SAMPLE_PRESETS: ProviderPreset[] = [
  { id: 'openrouter', name: 'OpenRouter', protocol: 'openai-compatible', baseUrl: 'https://openrouter.ai/api/v1', auth: 'oauth-pkce', models: ['sample-model'], blurb: 'One sign-in, hundreds of models. No key to paste.', selfHosted: false },
  { id: 'anthropic', name: 'Anthropic', protocol: 'anthropic', baseUrl: 'https://api.anthropic.com', auth: 'key', models: ['sample-model'], blurb: 'Use your own Claude API key.', selfHosted: false },
  { id: 'openai', name: 'OpenAI', protocol: 'openai-compatible', baseUrl: 'https://api.openai.com/v1', auth: 'key', models: ['sample-model'], blurb: 'Use your own OpenAI API key.', selfHosted: false },
  {
    id: 'ollama',
    name: 'Ollama',
    protocol: 'openai-compatible',
    baseUrl: 'http://localhost:11434/v1',
    auth: 'none',
    models: ['sample-model'],
    blurb: 'A model running on your own computer or server.',
    selfHosted: true,
    setup: ['Allow this site in the server’s allowed origins.', 'To use it from your phone, serve it over HTTPS (for example with Tailscale Serve) and paste that address.'],
  },
];

const SAMPLE_CAPABILITIES = { jsonSchema: true, jsonMode: true, vision: true, streaming: true };

/**
 * Stands in for the learner's model once a connection is saved, so screens that ask "is there
 * a model, and can it see?" (Lens, the stream) can be shown. It makes no requests; the sample
 * tutor supplies the results, and anything that needs a real answer is told so.
 */
function sampleModel(connection: ModelConnection): TutorModel {
  // 'network' stops the model check at once, instead of scoring a model that does not exist.
  const refuse = () => new ModelError('network', 'There is no real model behind the sample data', 'This is sample data, so there is no model to ask.');
  return {
    connectionId: connection.id,
    label: connection.label,
    capabilities: connection.capabilities ?? { ...SAMPLE_CAPABILITIES, probedAt: connection.createdAt },
    generateText: () => Promise.reject(refuse()),
    streamText: () => ({ [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(refuse()) }) }),
    generateObject: () => Promise.reject(refuse()),
  };
}

function createModels(): ModelHub {
  let connections: ModelConnection[] = [];
  let activeId: string | null = null;
  const changes = emitter<void>();
  return {
    presets: () => SAMPLE_PRESETS,
    async list() {
      return connections;
    },
    async active() {
      const connection = connections.find((candidate) => candidate.id === activeId);
      return connection ? sampleModel(connection) : null;
    },
    async test(): Promise<ConnectionTest> {
      await new Promise((resolve) => setTimeout(resolve, 600));
      return { ok: true, latencyMs: 420, capabilities: { ...SAMPLE_CAPABILITIES, probedAt: Date.now() } };
    },
    async save(draft, secret) {
      const connection: ModelConnection = { ...draft, label: draft.label?.trim() || draft.model, id: uuid(), createdAt: Date.now(), hasKey: Boolean(secret) };
      connections = [...connections, connection];
      activeId = connection.id;
      changes.emit();
      return connection;
    },
    async update(id, patch, secret) {
      const current = connections.find((connection) => connection.id === id);
      if (!current) throw new Error('No such connection');
      const next: ModelConnection = { ...current, ...patch, hasKey: secret ? true : current.hasKey };
      connections = connections.map((connection) => (connection.id === id ? next : connection));
      changes.emit();
      return next;
    },
    async probe() {
      return { ok: true, latencyMs: 420, capabilities: { ...SAMPLE_CAPABILITIES, probedAt: Date.now() } };
    },
    async setActive(id) {
      activeId = id;
      changes.emit();
    },
    async remove(id) {
      connections = connections.filter((connection) => connection.id !== id);
      if (activeId === id) activeId = connections[0]?.id ?? null;
      changes.emit();
    },
    async beginOAuth() {},
    async completeOAuth() {
      return null;
    },
    subscribe: (listener) => changes.subscribe(() => listener()),
    async activeEndpoint() {
      return null;
    },
  };
}

/* ───────────────────────────── speech ───────────────────────────── */

function createSpeech(): SpeechHub {
  let cancel: (() => void) | null = null;
  return {
    async status() {
      return { canSpeak: true, canListen: true, ttsProvider: 'sample', sttProvider: 'sample', voiceCount: 1 };
    },
    subscribe: () => () => {},
    vendorConsent: () => 'granted',
    setVendorConsent: () => {},
    speak(text, options) {
      cancel?.();
      return new Promise<void>((resolve, reject) => {
        // Pretend to speak: step through the text, reporting a boundary at each word start.
        const starts: number[] = [];
        const re = /\S+/g;
        for (let match = re.exec(text); match; match = re.exec(text)) starts.push(match.index);
        if (starts.length <= 1) {
          starts.length = 0;
          Array.from(text).reduce((offset, ch) => (starts.push(offset), offset + ch.length), 0);
        }
        const step = 380 / (options.rate ?? 1);
        let i = 0;
        const stop = (error?: Error) => {
          clearInterval(timer);
          options.signal?.removeEventListener('abort', onAbort);
          cancel = null;
          if (error) reject(error);
          else resolve();
        };
        const onAbort = () => stop(new SpeechError('aborted', 'Playback was stopped'));
        const tick = () => {
          if (i >= starts.length) return stop();
          options.onBoundary?.(starts[i++]!);
        };
        const timer = setInterval(tick, step);
        tick();
        options.signal?.addEventListener('abort', onAbort);
        cancel = onAbort;
      });
    },
    stop() {
      cancel?.();
    },
    async listen(options): Promise<ListeningSession> {
      const started = Date.now();
      let phase = 0;
      const levels = setInterval(() => {
        phase += 0.5;
        options.onLevel?.(Math.min(1, Math.abs(Math.sin(phase)) * 0.7 + Math.random() * 0.3));
      }, 90);
      let settle: (transcript: Transcript) => void = () => {};
      let fail: (error: Error) => void = () => {};
      const done = new Promise<Transcript>((resolve, reject) => {
        settle = resolve;
        fail = reject;
      });
      done.catch(() => {});
      const finish = () => {
        clearInterval(levels);
        clearTimeout(limit);
        const transcript: Transcript = { text: sampleSentence(options.lang).text, confidence: 0.9, durationMs: Date.now() - started };
        settle(transcript);
        return transcript;
      };
      const limit = setTimeout(finish, options.maxMs ?? 60_000);
      return {
        async stop() {
          return finish();
        },
        cancel() {
          clearInterval(levels);
          clearTimeout(limit);
          fail(new SpeechError('aborted', 'Listening was cancelled'));
        },
        done,
      };
    },
  };
}

export interface SampleOptions {
  /**
   * Which hosting to stand for: a learner's own server with household accounts and sync
   * (default), or the public app-only site, where everything stays on the device.
   */
  ownServer?: boolean;
}

export function createSampleServices({ ownServer = true }: SampleOptions = {}): Services {
  const events = createEventStore();
  const auth = createAuth();
  const tools = createTools();
  const engine = createEngine();
  return {
    engine,
    tutor: createTutor(tools, engine),
    content: createContent(),
    tools,
    events,
    sync: createSync(auth, events),
    auth,
    models: createModels(),
    speech: createSpeech(),
    server: ownServer
      ? { available: true, sync: true, model: false, speech: false, version: 'sample' }
      : { available: false, sync: false, model: false, speech: false },
    portability: {
      exportAll: async () => new Blob([JSON.stringify({ format: 'continuo-export', version: 1, events: await events.all(null) })], { type: 'application/json' }),
      importAll: async () => ({ added: 0, total: 0 }),
      eraseDevice: async () => {},
    },
    // No published results here, and no request for them: tests that want a board pass one.
    modelBoard: createBoardLoader(async () => ({ ok: false, json: async () => null })),
  };
}
