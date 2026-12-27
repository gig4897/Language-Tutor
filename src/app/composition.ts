/**
 * THE COMPOSITION ROOT — the only place where the app's modules are constructed and joined.
 * Screens never import another team's module; they get these through `useServices()`.
 *
 * Add `?sample=1` to the URL (or build with VITE_SAMPLE=1) to run on in-memory sample data,
 * which is what the component gallery and screenshots use.
 */
import type { TutorDeps } from '@/contracts';
import { createContentRepo } from '@/content';
import { createAuthClient, createEventStore, createSyncEngine, requestPersistentStorage } from '@/data';
import { createEngine } from '@/engine';
import { createLanguageTools } from '@/lang';
import { createModelHub } from '@/llm';
import { createSpeechHub } from '@/speech';
import { createTutor } from '@/tutor';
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

/** True while the app runs on sample data — the shell shows a small notice so nobody is misled. */
export const USING_SAMPLE_SERVICES = wantsSample();

const withTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T | undefined> =>
  Promise.race([promise, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms))]);

export async function createServices(): Promise<Services> {
  if (USING_SAMPLE_SERVICES) {
    const { createSampleServices } = await import('./sample/services');
    return createSampleServices();
  }

  const engine = createEngine();
  const content = createContentRepo();
  const tools = createLanguageTools(content);

  const events = createEventStore();
  const auth = createAuthClient();
  const sync = createSyncEngine({ events, auth });

  const models = createModelHub();
  const speech = createSpeechHub({ modelHub: models });

  // The tutor reads `deps.model` lazily, so connecting or switching a model takes effect at once.
  const deps: TutorDeps = { model: null, content, tools, engine };
  const tutor = createTutor(deps);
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
  await Promise.all([withTimeout(sync.ready(), 2500), withTimeout(refreshModel(), 1500)]);
  void requestPersistentStorage();

  return { engine, tutor, content, tools, events, sync, auth, models, speech };
}
