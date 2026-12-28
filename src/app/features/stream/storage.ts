/**
 * What the stream keeps on this device between page loads, per language:
 *
 *  - `draft`: what the activity in front of the learner would record if they left right now.
 *    It is written synchronously after every step, so closing the tab or a reload loses nothing:
 *    the next visit appends it to the event log (`completed: false`) and moves on.
 *  - `summaries`: the specific one-line results of today's activities (the event log holds
 *    everything else).
 *
 * Nothing here is a setting, and nothing here is synced: the event log is the source of truth.
 */
import type { ActivityPlan, LangCode, NewEvent } from '@/contracts';

export interface StreamDraft {
  plan: Pick<ActivityPlan, 'id' | 'kind' | 'strand' | 'lang'>;
  /** Events built with the engine's `record.*` helpers, `completed: false`. */
  events: NewEvent[];
  summary?: string;
  savedAt: number;
}

export interface StreamStored {
  /** Local day the summaries belong to, YYYY-MM-DD. */
  day: string;
  summaries: Record<string, string>;
  draft: StreamDraft | null;
}

export interface StreamStorage {
  load(lang: LangCode): StreamStored | null;
  save(lang: LangCode, value: StreamStored): void;
}

const KEY = (lang: LangCode) => `continuo.stream.v1.${lang}`;

function isStored(value: unknown): value is StreamStored {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<StreamStored>;
  if (typeof v.day !== 'string' || !v.summaries || typeof v.summaries !== 'object') return false;
  if (v.draft === null || v.draft === undefined) return true;
  return typeof v.draft === 'object' && Array.isArray(v.draft.events) && typeof v.draft.plan?.id === 'string';
}

/** localStorage-backed; every failure (private mode, quota) degrades to "not remembered". */
export function createLocalStreamStorage(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined = globalThis.localStorage): StreamStorage {
  return {
    load(lang) {
      try {
        const raw = storage?.getItem(KEY(lang));
        if (!raw) return null;
        const parsed: unknown = JSON.parse(raw);
        return isStored(parsed) ? { day: parsed.day, summaries: parsed.summaries, draft: parsed.draft ?? null } : null;
      } catch {
        return null;
      }
    },
    save(lang, value) {
      try {
        storage?.setItem(KEY(lang), JSON.stringify(value));
      } catch {
        // Not remembered across a reload; the session itself carries on.
      }
    },
  };
}

/** In-memory, for tests. */
export function createMemoryStreamStorage(initial: Partial<Record<LangCode, StreamStored>> = {}): StreamStorage & { peek(lang: LangCode): StreamStored | null } {
  const data = new Map<LangCode, string>();
  for (const [lang, value] of Object.entries(initial)) data.set(lang as LangCode, JSON.stringify(value));
  const load = (lang: LangCode): StreamStored | null => {
    const raw = data.get(lang);
    return raw ? (JSON.parse(raw) as StreamStored) : null;
  };
  return {
    load,
    peek: load,
    save(lang, value) {
      data.set(lang, JSON.stringify(value));
    },
  };
}
