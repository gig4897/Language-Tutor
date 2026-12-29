/**
 * Test helpers shared by the onboarding, connect, progress, account and settings tests:
 * rendering a screen with fake services inside a router, and small fakes for the model hub
 * and the learner's state. Test material only — nothing in the app imports this.
 */
import { render } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { DEFAULT_A11Y } from '@/contracts/learner';
import type {
  ConnectionTest,
  Engine,
  LangCode,
  LearnerState,
  LexEntry,
  ModelCapabilities,
  ModelConnection,
  ModelHub,
  ProviderPreset,
  ServerInfo,
  TutorModel,
} from '@/contracts';
import { A11yProvider, ToastProvider, useA11yStore } from '@/ui';
import { useLangStore } from '../../hooks';
import { createSampleServices } from '../../sample/services';
import { ServicesProvider } from '../../services';
import type { Services } from '../../services';

export const OWN_SERVER: ServerInfo = { available: true, sync: true, model: false, speech: false, version: 'test' };
export const APP_ONLY: ServerInfo = { available: false, sync: false, model: false, speech: false };

export function makeServices(overrides: Partial<Services> = {}): Services {
  return { ...createSampleServices(), ...overrides };
}

/** Reset the device-level stores between tests. */
export function resetDevice(lang: LangCode | null = 'fr'): void {
  localStorage.clear();
  sessionStorage.clear();
  useA11yStore.setState({ prefs: { ...DEFAULT_A11Y } });
  useLangStore.setState({ chosen: lang });
}

/** Shows where navigation ended up, with any router state, so tests can assert on it. */
function Landing({ name }: { name: string }) {
  const location = useLocation();
  return (
    <p data-testid="landing" data-path={location.pathname} data-state={JSON.stringify(location.state ?? null)}>
      landed on {name}
    </p>
  );
}

export interface RenderOptions {
  services?: Services;
  /** Where the screen under test is mounted. */
  path?: string;
  /** Initial location, with optional router state. */
  at?: string | { pathname: string; state?: unknown };
  wrapper?: (children: ReactNode) => ReactNode;
}

export function renderScreen(ui: ReactElement, { services = makeServices(), path = '/', at = path }: RenderOptions = {}) {
  const others = ['/learn', '/connect', '/settings', '/welcome', '/lens', '/progress'].filter((other) => other !== path);
  const view = render(
    <A11yProvider>
      <ToastProvider>
        <ServicesProvider services={services}>
          <MemoryRouter initialEntries={[at]}>
            <Routes>
              <Route path={path} element={ui} />
              {others.map((other) => (
                <Route key={other} path={other} element={<Landing name={other} />} />
              ))}
            </Routes>
          </MemoryRouter>
        </ServicesProvider>
      </ToastProvider>
    </A11yProvider>,
  );
  return { ...view, services };
}

export const tick = (ms = 0) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/* ───────────────────────────── a frequency-ordered word list ───────────────────────────── */

export function fakeLexicon(lang: LangCode, size = 3000): LexEntry[] {
  const pos = ['noun', 'verb', 'adj', 'adv'] as const;
  return Array.from({ length: size }, (_, index) => {
    const rank = index + 1;
    return { id: `lex:${lang}:w${rank}|${pos[index % 4]}`, lemma: `w${rank}`, pos: pos[index % 4]!, rank, b: 0.2 + rank / 1000, glosses: [`meaning ${rank}`] } satisfies LexEntry;
  });
}

/* ───────────────────────────── a controllable model hub ───────────────────────────── */

export const CAPABLE: ModelCapabilities = { jsonSchema: true, jsonMode: true, vision: true, streaming: true, probedAt: 1 };

export const TEST_PRESETS: ProviderPreset[] = [
  { id: 'openrouter', name: 'OpenRouter', protocol: 'openai-compatible', baseUrl: 'https://openrouter.ai/api/v1', auth: 'oauth-pkce', models: ['big/model'], blurb: 'Sign in once.', selfHosted: false },
  { id: 'anthropic', name: 'Anthropic', protocol: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', auth: 'key', models: ['claude-test'], keyUrl: 'https://example.com/keys', blurb: 'Claude, straight from Anthropic.', selfHosted: false },
  { id: 'openai', name: 'OpenAI', protocol: 'openai-compatible', baseUrl: 'https://api.openai.com/v1', auth: 'key', models: ['gpt-test'], blurb: 'GPT models.', selfHosted: false },
  {
    id: 'cloudflare',
    name: 'Cloudflare Workers AI',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.cloudflare.com/client/v4/accounts/{account}/ai/v1',
    auth: 'key',
    account: { label: 'Cloudflare account ID', hint: '32 letters and digits.', pattern: '[0-9a-f]{32}' },
    needsRelay: true,
    models: ['@cf/test/model'],
    keyUrl: 'https://example.com/cf',
    blurb: 'Open models on your own account.',
    selfHosted: false,
    setup: ['Open Workers AI and choose “Use REST API”.', 'Create a token.', 'Copy both.'],
  },
  {
    id: 'ollama',
    name: 'Ollama (your own computer)',
    protocol: 'openai-compatible',
    baseUrl: 'http://localhost:11434/v1',
    auth: 'none',
    models: [],
    blurb: 'Run a model on your own computer.',
    selfHosted: true,
    setup: ['Install Ollama and download a model.', 'Set OLLAMA_ORIGINS to http://localhost:3000 and restart Ollama.', 'To use it from your phone too, run: tailscale serve --bg localhost:11434'],
  },
  { id: 'custom', name: 'Custom (OpenAI-compatible URL)', protocol: 'openai-compatible', baseUrl: '', auth: 'optional-key', models: [], blurb: 'Any OpenAI-compatible server.', selfHosted: true, setup: ['Paste the address of the server.'] },
];

export interface FakeHub extends ModelHub {
  /** What `test` and `probe` answer next. A function sees the draft's model. */
  answer: ConnectionTest | ((model: string) => ConnectionTest);
  tests: Array<{ draft: { preset: string; baseUrl: string; model: string; label: string }; secret?: string }>;
  removed: string[];
  oauthBegun: string[];
  /**
   * When set, `test` and `probe` report these steps through `onProgress` and then wait until the
   * returned promise settles or the run's signal aborts (which answers with an `aborted` error),
   * like the real hub's third / second argument.
   */
  slow: { steps: Array<'models' | 'reply' | 'json' | 'vision'>; until: Promise<void> } | null;
  /** The run options the last `test` or `probe` was given. */
  lastRun: { onProgress?: (step: 'models' | 'reply' | 'json' | 'vision') => void; signal?: AbortSignal } | undefined;
  seed(connection: Partial<ModelConnection> & { id: string }): ModelConnection;
}

type FakeRun = FakeHub['lastRun'];
const ABORTED: ConnectionTest = { ok: false, error: { code: 'aborted', message: 'The test was stopped.' } };

export function createFakeHub(): FakeHub {
  let connections: ModelConnection[] = [];
  let activeId: string | null = null;
  let counter = 0;
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());
  const modelFor = (connection: ModelConnection): TutorModel => ({
    connectionId: connection.id,
    label: connection.label,
    capabilities: connection.capabilities ?? CAPABLE,
    generateText: async () => 'ready',
    streamText: async function* () {
      return;
    },
    generateObject: async () => {
      throw new Error('not used');
    },
  });
  /** Report the scripted steps, then wait for the script or for a cancel. Resolves true when cancelled. */
  const waitOrAbort = async (run: FakeRun): Promise<boolean> => {
    hub.lastRun = run;
    const slow = hub.slow;
    if (!slow) return false;
    for (const step of slow.steps) run?.onProgress?.(step);
    const signal = run?.signal;
    if (signal?.aborted) return true;
    return Promise.race([slow.until.then(() => false), new Promise<boolean>((resolve) => signal?.addEventListener('abort', () => resolve(true), { once: true }))]);
  };
  const hub: FakeHub = {
    answer: { ok: true, latencyMs: 800, capabilities: CAPABLE },
    tests: [],
    removed: [],
    oauthBegun: [],
    slow: null,
    lastRun: undefined,
    seed(partial) {
      const connection: ModelConnection = {
        preset: 'ollama',
        protocol: 'openai-compatible',
        baseUrl: 'http://localhost:11434/v1',
        model: 'gemma3:4b',
        label: 'gemma3:4b on this computer',
        reach: 'loopback',
        hasKey: false,
        capabilities: CAPABLE,
        createdAt: ++counter,
        ...partial,
      };
      connections = [...connections.filter((existing) => existing.id !== connection.id), connection];
      activeId ??= connection.id;
      notify();
      return connection;
    },
    presets: () => TEST_PRESETS,
    list: async () => connections,
    active: async () => {
      const connection = connections.find((candidate) => candidate.id === activeId);
      return connection ? modelFor(connection) : null;
    },
    async test(draft, secret, ...extra: unknown[]) {
      hub.tests.push({ draft: { preset: draft.preset, baseUrl: draft.baseUrl, model: draft.model, label: draft.label }, secret });
      if (await waitOrAbort(extra[0] as FakeRun)) return ABORTED;
      return typeof hub.answer === 'function' ? hub.answer(draft.model) : hub.answer;
    },
    async save(draft, secret) {
      const id = `conn-${++counter}`;
      const { fitness, ...rest } = draft;
      const connection: ModelConnection = { ...rest, id, createdAt: counter, hasKey: Boolean(secret), label: draft.label || `${draft.model} via test`, ...(fitness ? { fitness } : {}) };
      connections = [...connections, connection];
      activeId ??= id;
      notify();
      return connection;
    },
    async update(id, patch, secret) {
      const current = connections.find((connection) => connection.id === id);
      if (!current) throw new Error('No such connection');
      const { fitness, ...rest } = patch;
      const next: ModelConnection = { ...current, ...rest, hasKey: secret ? true : current.hasKey, label: patch.label === '' ? `${patch.model ?? current.model} via test` : (patch.label ?? current.label) };
      // Like the real hub: results are merged per language, and go when the model or address changes.
      const unchanged = next.model === current.model && next.baseUrl === current.baseUrl;
      const merged = unchanged ? { ...current.fitness, ...fitness } : fitness;
      if (merged && Object.keys(merged).length > 0) next.fitness = merged;
      else delete next.fitness;
      connections = connections.map((connection) => (connection.id === id ? next : connection));
      notify();
      return next;
    },
    async probe(id, ...extra: unknown[]) {
      const current = connections.find((connection) => connection.id === id);
      if (await waitOrAbort(extra[0] as FakeRun)) return ABORTED;
      return typeof hub.answer === 'function' ? hub.answer(current?.model ?? '') : hub.answer;
    },
    async setActive(id) {
      activeId = id;
      notify();
    },
    async remove(id) {
      hub.removed.push(id);
      connections = connections.filter((connection) => connection.id !== id);
      if (activeId === id) activeId = connections[0]?.id ?? null;
      notify();
    },
    async beginOAuth(presetId) {
      hub.oauthBegun.push(presetId);
    },
    async completeOAuth() {
      return null;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async activeEndpoint() {
      return null;
    },
  };
  return hub;
}

/* ───────────────────────────── a controllable learner state ───────────────────────────── */

/** An engine that reports exactly the state it is given (the sample engine otherwise). */
export function engineReporting(state: (base: LearnerState) => LearnerState): Engine {
  const base = createSampleServices().engine;
  return { ...base, reduce: (lang, events, lexicon, now) => state(base.reduce(lang, events, lexicon, now)) };
}
