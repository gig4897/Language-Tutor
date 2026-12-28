/**
 * Where the result of the per-language model check is kept, and how screens read it.
 *
 * It lives on the connection (`ModelConnection.fitness[lang]`), written with `models.update`
 * and kept by the model hub with the rest of the connection — on this device only, never synced.
 * The hub merges results per language and drops them when the model or address changes, so a
 * verdict always describes the model that is actually connected.
 *
 * Earlier versions kept a copy in localStorage (`continuo.model-fitness.v1`) because the hub did
 * not persist the field yet. `migrateLegacyFitness` moves any such copy onto the connections
 * once and removes it.
 */
import type { LangCode, ModelConnection, ModelFitness, ModelHub } from '@/contracts';

const LEGACY_KEY = 'continuo.model-fitness.v1';

const isFitness = (value: unknown): value is ModelFitness =>
  !!value &&
  typeof value === 'object' &&
  ['good', 'marginal', 'poor'].includes((value as ModelFitness).verdict) &&
  typeof (value as ModelFitness).score === 'number' &&
  Array.isArray((value as ModelFitness).notes);

/** The check result for one connection and language, or null if it has not been checked. */
export function fitnessOf(connection: Pick<ModelConnection, 'fitness'> | null | undefined, lang: LangCode): ModelFitness | null {
  const own = connection?.fitness?.[lang];
  return isFitness(own) ? own : null;
}

/**
 * The same, for components. Connections come from `useModelConnections()`, which re-reads them
 * whenever the hub changes — so a result stored a moment ago shows up without further wiring.
 */
export function useFitness(connection: ModelConnection | null | undefined, lang: LangCode): ModelFitness | null {
  return fitnessOf(connection, lang);
}

/** Store a check result on the connection. The hub merges it with the other languages' results. */
export async function storeFitness(models: ModelHub, connection: Pick<ModelConnection, 'id'>, lang: LangCode, fitness: ModelFitness): Promise<void> {
  try {
    await models.update(connection.id, { fitness: { [lang]: fitness } });
  } catch {
    // The connection was removed while the check ran: there is nothing left to describe.
  }
}

type LegacyStore = Record<string, { model?: unknown; byLang?: unknown } | null>;

/**
 * One-time move of results kept by earlier versions in localStorage onto their connections
 * (only where the connection still exists, still uses the same model, and has no newer result
 * for that language). The old copy is removed whether or not anything could be moved; if the
 * connections cannot be read right now it is left for the next start.
 */
export async function migrateLegacyFitness(models: ModelHub, storage: Pick<Storage, 'getItem' | 'removeItem'> | undefined = globalThis.localStorage): Promise<number> {
  let raw: string | null | undefined;
  try {
    raw = storage?.getItem(LEGACY_KEY);
  } catch {
    return 0;
  }
  if (!raw) return 0;
  let moved = 0;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      const connections = await models.list();
      for (const connection of connections) {
        const entry = (parsed as LegacyStore)[connection.id];
        if (!entry || entry.model !== connection.model || !entry.byLang || typeof entry.byLang !== 'object') continue;
        const missing: Record<string, ModelFitness> = {};
        for (const [lang, fitness] of Object.entries(entry.byLang as Record<string, unknown>)) {
          if (isFitness(fitness) && !isFitness(connection.fitness?.[lang])) missing[lang] = fitness;
        }
        if (Object.keys(missing).length === 0) continue;
        await models.update(connection.id, { fitness: missing });
        moved += Object.keys(missing).length;
      }
    }
  } catch (error) {
    // Unreadable JSON is simply dropped below; a hub that cannot be read keeps the copy for next time.
    if (!(error instanceof SyntaxError)) return moved;
  }
  try {
    storage?.removeItem(LEGACY_KEY);
  } catch {
    /* left in place; harmless */
  }
  return moved;
}
