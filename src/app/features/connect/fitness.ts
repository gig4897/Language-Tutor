/**
 * Where the result of the per-language model check is kept, and how screens read it.
 *
 * The contract puts it on the connection (`ModelConnection.fitness[lang]`, written with
 * `models.update`). The model hub does not persist that field yet, so the result is also kept
 * in a small device-local store keyed by connection and model; reads prefer the connection and
 * fall back to the local copy. When the hub starts persisting the field, the fallback simply
 * stops being used. Like everything about a connection, none of this is synced.
 */
import { create } from 'zustand';
import type { LangCode, ModelConnection, ModelFitness, ModelHub } from '@/contracts';

const STORAGE_KEY = 'continuo.model-fitness.v1';

type Stored = Record<string, { model: string; byLang: Partial<Record<string, ModelFitness>> }>;

const isFitness = (value: unknown): value is ModelFitness =>
  !!value &&
  typeof value === 'object' &&
  ['good', 'marginal', 'poor'].includes((value as ModelFitness).verdict) &&
  typeof (value as ModelFitness).score === 'number' &&
  Array.isArray((value as ModelFitness).notes);

function load(): Stored {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Stored = {};
    for (const [id, entry] of Object.entries(parsed as Record<string, unknown>)) {
      const candidate = entry as { model?: unknown; byLang?: unknown } | null;
      if (!candidate || typeof candidate.model !== 'string' || !candidate.byLang || typeof candidate.byLang !== 'object') continue;
      const byLang: Partial<Record<string, ModelFitness>> = {};
      for (const [lang, fitness] of Object.entries(candidate.byLang as Record<string, unknown>)) if (isFitness(fitness)) byLang[lang] = fitness;
      out[id] = { model: candidate.model, byLang };
    }
    return out;
  } catch {
    return {};
  }
}

function save(stored: Stored): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // kept for this visit only
  }
}

interface FitnessStore {
  stored: Stored;
  put(connection: Pick<ModelConnection, 'id' | 'model'>, lang: LangCode, fitness: ModelFitness): void;
  forget(connectionId: string): void;
}

export const useFitnessStore = create<FitnessStore>((set, get) => ({
  stored: load(),
  put: (connection, lang, fitness) => {
    const current = get().stored[connection.id];
    const byLang = current && current.model === connection.model ? current.byLang : {};
    const stored = { ...get().stored, [connection.id]: { model: connection.model, byLang: { ...byLang, [lang]: fitness } } };
    save(stored);
    set({ stored });
  },
  forget: (connectionId) => {
    if (!(connectionId in get().stored)) return;
    const { [connectionId]: _gone, ...stored } = get().stored;
    void _gone;
    save(stored);
    set({ stored });
  },
}));

function localFitness(stored: Stored, connection: Pick<ModelConnection, 'id' | 'model'>, lang: LangCode): ModelFitness | null {
  const entry = stored[connection.id];
  return entry && entry.model === connection.model ? (entry.byLang[lang] ?? null) : null;
}

/** The check result for one connection and language, or null if it has not been checked. */
export function fitnessOf(connection: ModelConnection, lang: LangCode, stored: Stored = useFitnessStore.getState().stored): ModelFitness | null {
  const own = connection.fitness?.[lang];
  return isFitness(own) ? own : localFitness(stored, connection, lang);
}

/** Reactive read of `fitnessOf`. */
export function useFitness(connection: ModelConnection | null | undefined, lang: LangCode): ModelFitness | null {
  const stored = useFitnessStore((state) => state.stored);
  return connection ? fitnessOf(connection, lang, stored) : null;
}

/** Store a check result on the connection (and locally, in case the hub does not keep it). */
export async function storeFitness(models: ModelHub, connection: ModelConnection, lang: LangCode, fitness: ModelFitness): Promise<void> {
  useFitnessStore.getState().put(connection, lang, fitness);
  try {
    await models.update(connection.id, { fitness: { ...connection.fitness, [lang]: fitness } });
  } catch {
    // The connection may have been removed meanwhile; the local copy is harmless.
  }
}
