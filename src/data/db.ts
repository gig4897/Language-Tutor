/** IndexedDB schema for the learner's device (Dexie). */
import Dexie from 'dexie';
import type { Table } from 'dexie';
import type { LearnEvent } from '@/contracts/learner';

/** Index value for "no account": IndexedDB cannot index null. */
export const GUEST = '';
/** Index value for account-level events (event.lang === null). */
export const NO_LANG = '';

/** 0 = not pushed yet · 1 = on the server · 2 = the server cannot accept it (kept on this device only). */
export type SyncedFlag = 0 | 1 | 2;

export interface EventRow {
  id: string;
  ts: number;
  /** event.lang, or NO_LANG. */
  lang: string;
  type: string;
  /** Account id, or GUEST. */
  owner: string;
  synced: SyncedFlag;
  /** How many times the server has refused this event. */
  rejections?: number;
  /** The event exactly as appended or received. */
  event: LearnEvent;
}

export interface MetaRow {
  key: string;
  value: unknown;
}

export const DEFAULT_DB_NAME = 'language-tutor';

export class LocalDb extends Dexie {
  events!: Table<EventRow, string>;
  meta!: Table<MetaRow, string>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      // [owner+lang+ts+id]   → replay order for one account and language
      // [owner+synced+ts+id] → the push queue, oldest first
      events: 'id, [owner+lang+ts+id], [owner+synced+ts+id]',
      meta: 'key',
    });
  }
}

/** Key range covering every entry of a compound index that starts with `prefix`. */
export function prefixRange(prefix: Array<string | number>): [Array<string | number>, unknown[]] {
  return [
    [...prefix, Dexie.minKey],
    [...prefix, Dexie.maxKey],
  ];
}
