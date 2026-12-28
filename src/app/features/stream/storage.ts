/**
 * What the stream keeps on this device between page loads, per language:
 *
 *  - `draft`: what the activity in front of the learner would record if they left right now.
 *    It is written synchronously after every step, so closing the tab or a reload loses nothing:
 *    the next visit appends it to the event log (`completed: false`) and moves on.
 *  - `summaries`: the specific one-line results of today's activities (the event log holds
 *    everything else).
 *  - the content of the last few activities (a separate key, written once per activity), so a
 *    retell, a shadowing round or a feedback activity planned after a reload still has the text
 *    or conversation it builds on.
 *
 * Nothing here is a setting, and nothing here is synced: the event log is the source of truth.
 */
import type { ActivityContent, ActivityPlan, LangCode, NewEvent } from '@/contracts';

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

/** The content of a recent activity, kept so a later retell, shadow or feedback can build on it after a reload. */
export interface StoredContent {
  /** The activity (plan) id. */
  id: string;
  content: ActivityContent;
}

export interface StreamStorage {
  load(lang: LangCode): StreamStored | null;
  save(lang: LangCode, value: StreamStored): void;
  /** The last few activities' content, oldest first. Optional: without it nothing survives a reload. */
  loadContents?(lang: LangCode): StoredContent[];
  saveContents?(lang: LangCode, contents: StoredContent[]): void;
}

const KEY = (lang: LangCode) => `continuo.stream.v1.${lang}`;
const CONTENTS_KEY = (lang: LangCode) => `continuo.stream.contents.v1.${lang}`;
/** Keep the remembered content small: it is a convenience, and localStorage is shared with the drafts. */
const CONTENTS_MAX_CHARS = 400_000;

function isStoredContent(value: unknown): value is StoredContent {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<StoredContent>;
  return typeof v.id === 'string' && !!v.content && typeof v.content === 'object' && typeof (v.content as { kind?: unknown }).kind === 'string';
}

/** Newest entries that fit the size limit, as JSON (oldest dropped first). */
function fitContents(contents: StoredContent[]): string {
  let kept = contents;
  let raw = JSON.stringify(kept);
  while (raw.length > CONTENTS_MAX_CHARS && kept.length > 0) {
    kept = kept.slice(1);
    raw = JSON.stringify(kept);
  }
  return raw;
}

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
    loadContents(lang) {
      try {
        const raw = storage?.getItem(CONTENTS_KEY(lang));
        const parsed: unknown = raw ? JSON.parse(raw) : null;
        return Array.isArray(parsed) ? parsed.filter(isStoredContent) : [];
      } catch {
        return [];
      }
    },
    saveContents(lang, contents) {
      try {
        storage?.setItem(CONTENTS_KEY(lang), fitContents(contents));
      } catch {
        // Too big for this device's storage: a retell after a reload falls back to the packs.
        try {
          storage?.removeItem(CONTENTS_KEY(lang));
        } catch {
          /* nothing to clear */
        }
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
  const contents = new Map<LangCode, string>();
  return {
    load,
    peek: load,
    save(lang, value) {
      data.set(lang, JSON.stringify(value));
    },
    loadContents(lang) {
      const raw = contents.get(lang);
      return raw ? (JSON.parse(raw) as StoredContent[]) : [];
    },
    saveContents(lang, value) {
      contents.set(lang, fitContents(value));
    },
  };
}
