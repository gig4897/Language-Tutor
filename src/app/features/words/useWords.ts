/**
 * The learner's side of a word: is it in their words, where does it stand, and the two things
 * a screen can do with it — add it, or note that a word they already have was looked up again.
 *
 * Both go through the engine's `record.dictionaryLookup`, so what counts as evidence is decided
 * in one place: a new word is introduced with source "lookup" (the selector weaves the learner's
 * own words into the next text first); a word already being tracked gets an encounter marked as
 * looked up, which the engine reads as "not known right now" and brings forward.
 */
import { useCallback, useMemo, useRef } from 'react';
import type { ItemState, LexEntry } from '@/contracts';
import { record } from '@/engine';
import { useServices } from '../../services';
import { useLearner } from '../../state/learner';
import { snapshotOf } from './model';
import type { WordView } from './model';
import { statusOf } from './status';
import type { WordStatus } from './status';

/** Re-opening the same word within this window is one lookup, not several. */
const SAME_LOOKUP_MS = 10 * 60_000;
const lastNoted = new Map<string, number>();

/** For tests: forget which words were looked up recently. */
export function resetLookupMemory(): void {
  lastNoted.clear();
}

export interface Words {
  ready: boolean;
  /** The lexicon by item id. */
  lexicon: ReadonlyMap<string, LexEntry>;
  itemOf(itemId: string): ItemState | undefined;
  isInWords(itemId: string): boolean;
  statusOf(view: Pick<WordView, 'itemId' | 'b'>): WordStatus;
  /** "Add to my words". Resolves true if an event was written. */
  add(view: WordView): Promise<boolean>;
  /** The learner opened a word they already have. Writes at most one lookup per word per ten minutes. */
  noteLookup(itemId: string): Promise<boolean>;
}

const lexiconMaps = new WeakMap<readonly LexEntry[], Map<string, LexEntry>>();

function lexiconMap(entries: readonly LexEntry[]): Map<string, LexEntry> {
  let map = lexiconMaps.get(entries);
  if (!map) {
    map = new Map(entries.map((entry) => [entry.id, entry]));
    lexiconMaps.set(entries, map);
  }
  return map;
}

export function useWords(): Words {
  const { engine } = useServices();
  const learner = useLearner();
  const { state, ready, lexicon, record: append } = learner;
  const stateRef = useRef(state);
  stateRef.current = state;
  const byId = useMemo(() => lexiconMap(lexicon), [lexicon]);

  const itemOf = useCallback((itemId: string) => state?.items.get(itemId), [state]);
  const isInWords = useCallback((itemId: string) => Boolean(state?.items.has(itemId)), [state]);

  const status = useCallback(
    (view: Pick<WordView, 'itemId' | 'b'>): WordStatus => {
      if (!state) return statusOf(undefined);
      const item = state.items.get(view.itemId);
      if (item) return statusOf(item);
      let estimated = false;
      try {
        estimated = engine.isKnown(state, view.itemId, view.b, Date.now());
      } catch {
        estimated = false;
      }
      return statusOf(undefined, estimated);
    },
    [engine, state],
  );

  const add = useCallback(
    async (view: WordView): Promise<boolean> => {
      const current = stateRef.current;
      if (!current || current.items.has(view.itemId)) return false;
      lastNoted.set(view.itemId, Date.now()); // adding is the lookup; do not also log an encounter
      await append(record.dictionaryLookup({ state: current, itemId: view.itemId, snapshot: snapshotOf(view), now: Date.now() }));
      return true;
    },
    [append],
  );

  const noteLookup = useCallback(
    async (itemId: string): Promise<boolean> => {
      const current = stateRef.current;
      if (!current || !current.items.has(itemId)) return false;
      const now = Date.now();
      const last = lastNoted.get(itemId);
      if (last !== undefined && now - last < SAME_LOOKUP_MS) return false;
      lastNoted.set(itemId, now);
      await append(record.dictionaryLookup({ state: current, itemId, now }));
      return true;
    },
    [append],
  );

  return { ready: ready && state !== null, lexicon: byId, itemOf, isInWords, statusOf: status, add, noteLookup };
}
