/**
 * POST /api/sync — push this device's new events, pull everything after a cursor.
 *
 * The server stores opaque events and never interprets a payload. Two guarantees matter:
 *
 *  1. Idempotent push. Primary key (user_id, id); a repeated event is ignored.
 *  2. No missed pulls. The cursor is a server sequence, which is only safe if, per account,
 *     sequence order equals commit order. Each push therefore locks the account's `sync_usage`
 *     row before it inserts, so two devices pushing at once are serialised and a reader can
 *     never be handed a cursor that skips an event still waiting to commit.
 */
import type { Pool } from 'pg';
import { SYNC_MAX_PULL, zSyncRequest } from '../src/contracts/sync-protocol';
import type { SyncResponse, WireEvent } from '../src/contracts/sync-protocol';
import { SYNC_MAX_BATCH_BYTES, byteLength, checkWireEvent } from '../src/data/wire';
import { withTransaction } from './db';
import { ApiError } from './http';

export interface SyncLimits {
  quotaEvents: number;
  quotaBytes: number;
}

const ENVELOPE = new Set(['id', 'ts', 'device', 'lang', 'v', 'type']);
const CURSOR = /^(0|[1-9]\d{0,18})$/;
const MAX_BIGINT = 9223372036854775807n;

interface Row {
  id: string;
  device: string;
  lang: string | null;
  type: string;
  ts: number;
  v: number;
  payload: Record<string, unknown>;
}

interface Prepared {
  rows: Row[];
  /** Serialised size of each event, by id. */
  bytes: Map<string, number>;
}

/** Validate a raw request body and split each event into envelope columns + payload. */
export function parseSyncRequest(body: unknown): { push: Prepared; cursor: string; limit: number } {
  const parsed = zSyncRequest.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.join('.') || 'body';
    throw new ApiError(
      400,
      'invalid_request',
      `Invalid sync request (${where}: ${issue?.message ?? 'invalid'}).`,
    );
  }
  const { push, cursor, limit } = parsed.data;

  const after = cursor ?? '0';
  if (!CURSOR.test(after) || BigInt(after) > MAX_BIGINT) {
    throw new ApiError(400, 'invalid_cursor', 'Invalid sync cursor.');
  }

  const rows: Row[] = [];
  const bytes = new Map<string, number>();
  push.forEach((raw, index) => {
    const check = checkWireEvent(raw);
    if (!check.ok)
      throw new ApiError(400, 'invalid_event', `Event ${index} was rejected (${check.reason}).`);
    const event = check.event;
    if (bytes.has(event.id)) return; // the same event twice in one push
    bytes.set(event.id, check.bytes);
    const payload: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(event)) {
      if (!ENVELOPE.has(key)) payload[key] = value;
    }
    rows.push({
      id: event.id,
      device: event.device,
      lang: event.lang,
      type: event.type,
      ts: event.ts,
      v: event.v,
      payload,
    });
  });

  return { push: { rows, bytes }, cursor: after, limit: limit ?? SYNC_MAX_PULL };
}

/** Store new events for the account. Returns how many were not already there. */
async function pushEvents(
  pool: Pool,
  userId: string,
  push: Prepared,
  limits: SyncLimits,
): Promise<number> {
  if (push.rows.length === 0) return 0;
  return withTransaction(pool, async (client) => {
    // Takes the row lock that serialises pushes for this account (see the note at the top).
    // Locking the user row first keeps the lock order the same as account deletion (user, then
    // its dependants), so a push racing a deletion waits instead of deadlocking.
    const usage = await client.query<{ event_count: string; byte_count: string }>(
      `WITH u AS (SELECT id FROM "user" WHERE id = $1 FOR KEY SHARE)
       INSERT INTO sync_usage (user_id) SELECT id FROM u
       ON CONFLICT (user_id) DO UPDATE SET updated_at = now()
       RETURNING event_count, byte_count`,
      [userId],
    );
    if (usage.rows.length === 0) throw new ApiError(401, 'unauthorized', 'Sign in to sync.');

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO events (user_id, id, device, lang, type, ts, v, payload)
       SELECT $1, e.id, e.device, e.lang, e.type, e.ts, e.v, e.payload
       FROM jsonb_to_recordset($2::jsonb)
         AS e(id uuid, device text, lang text, type text, ts bigint, v smallint, payload jsonb)
       ON CONFLICT (user_id, id) DO NOTHING
       RETURNING id`,
      [userId, JSON.stringify(push.rows)],
    );
    if (inserted.rows.length === 0) return 0;

    let addedBytes = 0;
    for (const row of inserted.rows) addedBytes += push.bytes.get(row.id) ?? 0;
    const events = Number(usage.rows[0]!.event_count) + inserted.rows.length;
    const bytes = Number(usage.rows[0]!.byte_count) + addedBytes;
    if (events > limits.quotaEvents || bytes > limits.quotaBytes) {
      // Thrown inside the transaction: nothing from this push is kept.
      throw new ApiError(507, 'quota_exceeded', 'This account has reached its sync storage limit.');
    }
    await client.query(
      'UPDATE sync_usage SET event_count = $2, byte_count = $3, updated_at = now() WHERE user_id = $1',
      [userId, events, bytes],
    );
    return inserted.rows.length;
  });
}

interface StoredRow {
  seq: string;
  id: string;
  device: string;
  lang: string | null;
  type: string;
  ts: string;
  v: number;
  payload: Record<string, unknown>;
}

/** Events for the account with seq > cursor, oldest first, capped by count and by bytes. */
async function pullEvents(
  pool: Pool,
  userId: string,
  cursor: string,
  limit: number,
): Promise<{ pull: WireEvent[]; cursor: string; more: boolean }> {
  const result = await pool.query<StoredRow>(
    `SELECT seq, id, device, lang, type, ts, v, payload
     FROM events
     WHERE user_id = $1 AND seq > $2::bigint
     ORDER BY seq
     LIMIT $3`,
    [userId, cursor, limit + 1],
  );

  const pull: WireEvent[] = [];
  let next = cursor;
  let size = 0;
  let more = result.rows.length > limit;
  for (const row of result.rows.slice(0, limit)) {
    // Envelope columns win over anything of the same name inside the payload.
    const event = {
      ...row.payload,
      id: row.id,
      ts: Number(row.ts),
      device: row.device,
      lang: row.lang,
      v: row.v,
      type: row.type,
    } as WireEvent;
    const bytes = byteLength(JSON.stringify(event));
    if (pull.length > 0 && size + bytes > SYNC_MAX_BATCH_BYTES) {
      more = true;
      break;
    }
    size += bytes;
    pull.push(event);
    next = row.seq;
  }
  return { pull, cursor: next, more };
}

export async function sync(
  pool: Pool,
  userId: string,
  body: unknown,
  limits: SyncLimits,
): Promise<SyncResponse> {
  const request = parseSyncRequest(body);
  const accepted = await pushEvents(pool, userId, request.push, limits);
  const page = await pullEvents(pool, userId, request.cursor, request.limit);
  return { accepted, ...page };
}
