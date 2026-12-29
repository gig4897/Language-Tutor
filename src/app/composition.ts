/**
 * THE COMPOSITION ROOT — the only place where the app's modules are constructed and joined.
 * Screens never import another team's module; they get these through `useServices()`.
 *
 * Add `?sample=1` to the URL (or build with VITE_SAMPLE=1) to run on in-memory sample data,
 * which is what the component gallery and screenshots use. Add `&server=0` to see the sample as
 * the public app-only site (no accounts); the default stands for a learner's own server.
 */
import type { ServerInfo, TutorDeps } from '@/contracts';
import { createContentRepo } from '@/content';
import { createAuthClient, createDataPortability, createEventStore, createSyncEngine, requestPersistentStorage } from '@/data';
import { createEngine } from '@/engine';
import { createLanguageTools } from '@/lang';
import { createModelHub } from '@/llm';
import { createSpeechHub } from '@/speech';
import { migrateLegacyFitness } from './features/connect/fitness';
import { createLazyTutor } from './lazy-tutor';
import type { Services } from './services';

function wantsSample(): boolean {
  if (import.meta.env.VITE_SAMPLE === '1') return true;
  try {
    const params = new URLSearchParams(globalThis.location?.search ?? '');
    if (params.get('sample') === '1') {
      globalThis.sessionStorage?.setItem('continuo.sample', '1');
      return true;
    }
    return globalThis.sessionStorage?.getItem('continuo.sample') === '1';
  } catch {
    return false;
  }
}

/**
 * Which hosting the sample stands for. Default: a learner's own server (so account screens can
 * be seen). `?sample=1&server=0` previews app-only hosting — no accounts, everything on device.
 */
function sampleServerMode(): boolean {
  try {
    const param = new URLSearchParams(globalThis.location?.search ?? '').get('server');
    if (param === '0' || param === '1') globalThis.sessionStorage?.setItem('continuo.sample.server', param);
    return globalThis.sessionStorage?.getItem('continuo.sample.server') !== '0';
  } catch {
    return true;
  }
}

/** True while the app runs on sample data — the shell shows a small notice so nobody is misled. */
export const USING_SAMPLE_SERVICES = wantsSample();

const NO_SERVER: ServerInfo = { available: false, sync: false, model: false, speech: false };
const SERVER_CACHE_KEY = 'continuo.server.v1';

/**
 * Ask whatever served this app what it offers. A static host answers with a 404 (or the
 * single-page fallback), which means app-only mode. The last answer is cached so an offline
 * start still knows whether this device belongs to a server.
 */
async function probeServer(): Promise<ServerInfo> {
  const cached = (): ServerInfo => {
    try {
      const raw = globalThis.localStorage?.getItem(SERVER_CACHE_KEY);
      return raw ? { ...NO_SERVER, ...(JSON.parse(raw) as Partial<ServerInfo>) } : NO_SERVER;
    } catch {
      return NO_SERVER;
    }
  };
  try {
    const response = await fetch('/api/health', { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(2500) });
    if (!response.ok || !(response.headers.get('content-type') ?? '').includes('application/json')) {
      // A definite "no server here" (not a network failure): remember it.
      try {
        globalThis.localStorage?.setItem(SERVER_CACHE_KEY, JSON.stringify(NO_SERVER));
      } catch {
        /* not persisted */
      }
      return NO_SERVER;
    }
    const body = (await response.json()) as { ok?: boolean; sync?: boolean; model?: boolean; speech?: boolean; relays?: unknown; signup?: boolean; version?: string };
    const info: ServerInfo = {
      available: body.ok === true,
      // Older servers answer { ok: true } only: they have sync and nothing else.
      sync: body.ok === true && body.sync !== false,
      model: body.model === true,
      speech: body.speech === true,
      relays: Array.isArray(body.relays) ? body.relays.filter((id): id is string => typeof id === 'string') : [],
      signup: body.signup !== false,
      version: body.version,
    };
    try {
      globalThis.localStorage?.setItem(SERVER_CACHE_KEY, JSON.stringify(info));
    } catch {
      /* not persisted */
    }
    return info;
  } catch {
    return cached(); // offline or timed out: trust what we knew
  }
}

const withTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T | undefined> =>
  Promise.race([promise, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms))]);

export async function createServices(): Promise<Services> {
  if (USING_SAMPLE_SERVICES) {
    const { createSampleServices } = await import('./sample/services');
    // The preview runs on sample data, but the model results are the published ones: leaving
    // `modelBoard` out makes the app fetch them as it does everywhere else.
    return { ...createSampleServices({ ownServer: sampleServerMode() }), modelBoard: undefined };
  }

  const server = await probeServer();

  const engine = createEngine();
  const content = createContentRepo();
  const tools = createLanguageTools(content);

  const events = createEventStore();
  // With no server (app-only hosting) these never touch the network and report signed-out.
  const auth = createAuthClient({ enabled: server.sync });
  const sync = createSyncEngine({ events, auth, enabled: server.sync });
  const portability = createDataPortability({ events });

  const models = createModelHub();
  // Model-check results used to be copied to localStorage; they live on the connections now.
  void migrateLegacyFitness(models).catch(() => undefined);
  const speech = createSpeechHub({ modelHub: models });

  // The tutor reads `deps.model` lazily, so connecting or switching a model takes effect at once.
  // Its code is loaded on demand (it is not needed to paint the first screen); the download
  // starts here, alongside the session check and the model lookup, and nothing waits for it.
  const deps: TutorDeps = { model: null, content, tools, engine };
  const tutor = createLazyTutor(deps);
  void tutor.warm();
  const refreshModel = async () => {
    try {
      deps.model = await models.active();
    } catch {
      deps.model = null;
    }
  };
  models.subscribe(() => void refreshModel());

  // Do not hold the first paint hostage to the network: the session check and the model lookup
  // get a short head start, then the app opens with whatever is known and updates when they land.
  await Promise.all([server.sync ? withTimeout(sync.ready(), 2500) : undefined, withTimeout(refreshModel(), 1500)]);
  void requestPersistentStorage();

  return { engine, tutor, content, tools, events, sync, auth, models, speech, server, portability };
}
