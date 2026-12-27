/**
 * Checks shared by the sync client and the sync API, so both sides agree on exactly which events
 * can travel. Pure and dependency-light on purpose: the server imports this file too.
 * (Relative imports only — the server bundle does not resolve the `@/` alias.)
 */
import { SYNC_MAX_EVENT_BYTES, zWireEvent } from '../contracts/sync-protocol';
import type { WireEvent } from '../contracts/sync-protocol';

const encoder = new TextEncoder();

/** Canonical lower-case UUID. Postgres normalises ids to this form, so anything else would not round-trip. */
const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Text Postgres jsonb refuses: NUL, or a surrogate that is not part of a pair. */
const UNSTORABLE = /\u0000|\p{Surrogate}/u;

/** UTF-8 size of a string, in bytes. */
export function byteLength(text: string): number {
  return encoder.encode(text).length;
}

export type WireCheck =
  { ok: true; event: WireEvent; bytes: number } | { ok: false; reason: string };

/**
 * Validate one event for the wire: envelope shape, canonical id, size limit, and only text the
 * database can store.
 */
export function checkWireEvent(input: unknown): WireCheck {
  const parsed = zWireEvent.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      reason: issue ? `${issue.path.join('.') || 'event'}: ${issue.message}` : 'invalid event',
    };
  }
  const event = parsed.data;
  if (!CANONICAL_UUID.test(event.id)) return { ok: false, reason: 'id: must be a lower-case UUID' };
  let json: string;
  let unstorable = false;
  try {
    json = JSON.stringify(event, (key, value) => {
      if (UNSTORABLE.test(key) || (typeof value === 'string' && UNSTORABLE.test(value)))
        unstorable = true;
      return value;
    });
  } catch {
    return { ok: false, reason: 'event is not serialisable' };
  }
  if (unstorable)
    return {
      ok: false,
      reason: 'event contains text that cannot be stored (NUL or unpaired surrogate)',
    };
  const bytes = byteLength(json);
  if (bytes > SYNC_MAX_EVENT_BYTES)
    return { ok: false, reason: `event is larger than ${SYNC_MAX_EVENT_BYTES} bytes` };
  return { ok: true, event, bytes };
}

/** Header the client sends so the server can refuse a sync that reaches the wrong account's session. */
export const ACCOUNT_HEADER = 'x-sync-account';

/** Largest request body the sync API reads (a full push plus envelope slack). */
export const SYNC_MAX_BODY_BYTES = 4 * 1024 * 1024 + 64 * 1024;
/** A push batch stays under this many bytes; a pull page stops growing at it. */
export const SYNC_MAX_BATCH_BYTES = 3 * 1024 * 1024;
