/**
 * THE COMPOSITION ROOT — the one file to change when the real modules are wired in.
 *
 * Today it returns in-memory fakes with sample data, so the shell and the gallery run on their
 * own. To go live, build each service from its module and return them here, for example:
 *
 *   import { createEngine } from '@/engine';
 *   import { createEventStore, createSyncEngine, createAuthClient } from '@/data';
 *   …
 *   export async function createServices(): Promise<Services> {
 *     const events = await createEventStore();
 *     const models = createModelHub();
 *     …
 *     return { engine, tutor, content, tools, events, sync, auth, models, speech };
 *   }
 *
 * It may return the services directly or a promise of them (the app shows a quiet splash while
 * it waits). Nothing else in src/app or src/ui needs to change; the sample module is dropped
 * from the bundle once nothing imports it.
 */
import { createSampleServices } from './services';
import type { Services } from './services';

export function createServices(): Services | Promise<Services> {
  return createSampleServices();
}

/** True while the app runs on sample data — the shell shows a small notice so nobody is misled. */
export const USING_SAMPLE_SERVICES = true;
