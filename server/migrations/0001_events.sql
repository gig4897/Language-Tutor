-- The learner's event log. The server stores events per account and never interprets them:
-- learner state is derived on the client by replaying events.
--
-- Better Auth's own tables ("user", "session", "account", "verification", "rateLimit") are
-- created by server/migrate.ts before this file runs.

CREATE TABLE events (
  user_id     text        NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  -- Generated on the device; the idempotency key for sync.
  id          uuid        NOT NULL,
  -- Server sequence: the pull cursor. Per account it increases in commit order (see sync.ts).
  seq         bigint      GENERATED ALWAYS AS IDENTITY,
  device      text        NOT NULL,
  -- NULL for account-level events.
  lang        text,
  type        text        NOT NULL,
  -- Client wall-clock time, ms since epoch.
  ts          bigint      NOT NULL,
  -- Payload schema version.
  v           smallint    NOT NULL DEFAULT 1,
  -- Everything in the event except the envelope columns above.
  payload     jsonb       NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);

CREATE UNIQUE INDEX events_user_seq_idx ON events (user_id, seq);

-- Per-account totals, kept in step with `events` inside the push transaction. Gives an O(1)
-- quota check, and its row lock serialises pushes for one account so `seq` never commits out of order.
CREATE TABLE sync_usage (
  user_id     text        PRIMARY KEY REFERENCES "user" (id) ON DELETE CASCADE,
  event_count bigint      NOT NULL DEFAULT 0,
  byte_count  bigint      NOT NULL DEFAULT 0,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
