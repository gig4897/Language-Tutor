/**
 * Wire protocol between the app and the sync API (same-origin, cookie session).
 *
 *   POST /api/sync   { push: WireEvent[], cursor: string | null, limit?: number }
 *                 →  { accepted: number, pull: WireEvent[], cursor: string, more: boolean }
 *
 * Push is idempotent on event id (duplicates are ignored). Pull returns events from ANY of the
 * account's devices with a server sequence greater than `cursor`, in sequence order, including
 * the ones just pushed by this device (the client de-duplicates by id). The server never
 * interprets payloads beyond size limits: learner state is derived on the client.
 *
 * The client may send `X-Sync-Account: <account id>`; if it does not match the session's account
 * the server answers 409 `account_mismatch` (protects against a sign-in racing a sync). When an
 * account's quota is exhausted the server answers 507 `quota_exceeded`.
 *
 *   DELETE /api/account   { password? } → deletes the account and every event it owns.
 *   GET    /api/health    → { ok: true }
 *   /api/auth/*           → Better Auth (email + password sessions).
 */
import { z } from 'zod';
import { LANG_CODES } from './languages';

export const SYNC_MAX_PUSH = 500;
export const SYNC_MAX_PULL = 1000;
/** Upper bound on one serialised event, bytes. */
export const SYNC_MAX_EVENT_BYTES = 8 * 1024;

export const zWireEvent = z
  .object({
    id: z.string().uuid(),
    ts: z.number().int().nonnegative(),
    device: z.string().min(8).max(64),
    lang: z.enum(LANG_CODES).nullable(),
    v: z.literal(1),
    type: z.string().min(3).max(40),
  })
  .passthrough();
export type WireEvent = z.infer<typeof zWireEvent>;

export const zSyncRequest = z.object({
  push: z.array(zWireEvent).max(SYNC_MAX_PUSH),
  cursor: z.string().nullable(),
  limit: z.number().int().positive().max(SYNC_MAX_PULL).optional(),
});
export type SyncRequest = z.infer<typeof zSyncRequest>;

export const zSyncResponse = z.object({
  accepted: z.number().int().nonnegative(),
  pull: z.array(zWireEvent),
  cursor: z.string(),
  more: z.boolean(),
});
export type SyncResponse = z.infer<typeof zSyncResponse>;
