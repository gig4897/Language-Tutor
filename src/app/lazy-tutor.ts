/**
 * The tutor, loaded on demand.
 *
 * The tutor brain (prompts, schemas, text verification, the conversation and debrief logic) is
 * about a tenth of the app's own code, and nothing on the first screen needs it: it is asked for
 * when an activity is built. Every method of the `Tutor` contract is asynchronous, so the module
 * can arrive with the first call. `warm()` starts the download early, without waiting for it.
 */
import type { Tutor, TutorDeps } from '@/contracts';

export interface LazyTutor extends Tutor {
  /** Start loading the tutor now. Resolves when it is ready; never rejects. */
  warm(): Promise<void>;
}

export function createLazyTutor(deps: TutorDeps, load: () => Promise<(deps: TutorDeps) => Tutor> = loadTutor): LazyTutor {
  let ready: Promise<Tutor> | undefined;
  const tutor = (): Promise<Tutor> => {
    ready ??= load().then((create) => create(deps));
    // A failed download (offline before the chunk was cached) is not remembered: the next call tries again.
    ready.catch(() => {
      ready = undefined;
    });
    return ready;
  };
  return {
    realise: async (...args) => (await tutor()).realise(...args),
    taskTurn: async (...args) => (await tutor()).taskTurn(...args),
    debrief: async (...args) => (await tutor()).debrief(...args),
    lens: async (...args) => (await tutor()).lens(...args),
    gradeProduction: async (...args) => (await tutor()).gradeProduction(...args),
    annotate: async (...args) => (await tutor()).annotate(...args),
    explain: async (...args) => (await tutor()).explain(...args),
    warm: () =>
      tutor().then(
        () => undefined,
        () => undefined,
      ),
  };
}

async function loadTutor(): Promise<(deps: TutorDeps) => Tutor> {
  const { createTutor } = await import('@/tutor');
  return createTutor;
}
