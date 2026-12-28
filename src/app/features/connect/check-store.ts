/**
 * Runs the per-language model check and remembers how it is going. It lives outside any one
 * screen so a check keeps running — and its result is still stored — if the learner goes off
 * to study while it works.
 */
import { create } from 'zustand';
import { ModelError } from '@/contracts/model';
import type { ContentRepo, LangCode, LanguageTools, ModelConnection, ModelHub } from '@/contracts';
import { modelFailure } from '../account/format';
import { storeFitness } from './fitness';
import type { CheckState } from './FitnessPanel';
import { isCancelled } from './quick-check';
import type { ModelCheck } from './quick-check';

interface Running {
  lang: LangCode;
  state: CheckState;
}

interface CheckStore {
  /** By connection id. Absent = no check running and nothing to report. */
  checks: Record<string, Running>;
}

export const useCheckStore = create<CheckStore>(() => ({ checks: {} }));

const controllers = new Map<string, AbortController>();

function put(connectionId: string, value: Running | null): void {
  useCheckStore.setState((current) => {
    const { [connectionId]: _previous, ...rest } = current.checks;
    void _previous;
    return { checks: value ? { ...rest, [connectionId]: value } : rest };
  });
}

export interface StartCheck {
  models: ModelHub;
  content: ContentRepo;
  tools: LanguageTools;
  run: ModelCheck;
  connection: ModelConnection;
  lang: LangCode;
}

/** Start the check for the connection in use. Resolves when it has finished, failed or been stopped. */
export async function startCheck({ models, content, tools, run, connection, lang }: StartCheck): Promise<void> {
  controllers.get(connection.id)?.abort();
  const controller = new AbortController();
  controllers.set(connection.id, controller);
  const mine = () => controllers.get(connection.id) === controller;
  put(connection.id, { lang, state: { status: 'running', progress: null } });
  try {
    const model = await models.active();
    if (!model || model.connectionId !== connection.id) {
      throw new ModelError('unknown', 'The connection is not the one in use.', 'Choose “Use this model” first, then check it.');
    }
    const fitness = await run({
      model,
      lang,
      content,
      tools,
      signal: controller.signal,
      onProgress: (progress) => {
        if (mine() && !controller.signal.aborted) put(connection.id, { lang, state: { status: 'running', progress } });
      },
    });
    if (!mine()) return;
    if (controller.signal.aborted) {
      put(connection.id, { lang, state: { status: 'cancelled' } });
      return;
    }
    await storeFitness(models, connection, lang, fitness);
    put(connection.id, null);
  } catch (error) {
    if (!mine()) return;
    if (isCancelled(error, controller.signal)) put(connection.id, { lang, state: { status: 'cancelled' } });
    else put(connection.id, { lang, state: { status: 'failed', title: 'The check could not finish', hint: modelFailure(error).hint } });
  } finally {
    if (mine()) controllers.delete(connection.id);
  }
}

export function cancelCheck(connectionId: string): void {
  controllers.get(connectionId)?.abort();
}

/** Forget a finished, failed or stopped check (e.g. when its connection is removed). */
export function clearCheck(connectionId: string): void {
  cancelCheck(connectionId);
  controllers.delete(connectionId);
  put(connectionId, null);
}
