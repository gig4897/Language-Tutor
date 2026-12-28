/**
 * Recent lookups, kept on this device so a word that was opened but not added can be found
 * again. Words that were added also live in the learner model (and so on every device);
 * `useRecentLookups` merges the two.
 */
import { useCallback, useSyncExternalStore } from 'react';
import type { LangCode } from '@/contracts';

export interface RecentLookup {
  itemId: string;
  headword: string;
  rom?: string;
  gloss: string;
  at: number;
}

const KEY = 'continuo.dict.recent.v1';
export const MAX_RECENTS = 12;

type Store = Partial<Record<LangCode, RecentLookup[]>>;

let cache: Store | null = null;
const listeners = new Set<() => void>();
const EMPTY: RecentLookup[] = [];

function read(): Store {
  if (cache) return cache;
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    cache = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Store) : {};
  } catch {
    cache = {};
  }
  return cache;
}

function write(next: Store): void {
  cache = next;
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage is full or blocked: the list still works for this visit.
  }
  for (const listener of listeners) listener();
}

export function recentLookups(lang: LangCode): RecentLookup[] {
  const list = read()[lang];
  return Array.isArray(list) ? list : EMPTY;
}

export function rememberLookup(lang: LangCode, lookup: Omit<RecentLookup, 'at'>, now = Date.now()): void {
  const rest = recentLookups(lang).filter((item) => item.itemId !== lookup.itemId);
  write({ ...read(), [lang]: [{ ...lookup, at: now }, ...rest].slice(0, MAX_RECENTS) });
}

export function clearLookups(lang: LangCode): void {
  write({ ...read(), [lang]: [] });
}

/** For tests: drop the in-memory copy so the next read comes from storage. */
export function resetRecentsCache(): void {
  cache = null;
}

export function useLocalRecents(lang: LangCode): RecentLookup[] {
  const subscribe = useCallback((listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return useSyncExternalStore(
    subscribe,
    () => recentLookups(lang),
    () => EMPTY,
  );
}
