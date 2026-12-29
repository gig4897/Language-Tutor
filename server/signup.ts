/**
 * Who may create an account.
 *
 * A self-hosted server is for one household. Left open, anyone who can reach its address could
 * make an account and then use the household's model (its GPU, or a paid key) and its storage.
 * So the default is closed with one exception: while the server has no accounts at all, the
 * first one may be created — otherwise nobody could ever get in.
 *
 *   ALLOW_SIGNUP unset   first account only (default)
 *   ALLOW_SIGNUP=true    open, until it is set back
 *   ALLOW_SIGNUP=false   closed, even for the first account
 */
import type { Pool } from 'pg';
import type { SignupPolicy } from './env';

/** Arbitrary constant: the advisory lock that makes "first account" mean exactly one. */
const FIRST_ACCOUNT_LOCK = 727_403_912;
/** How long /api/health may repeat its last answer without asking the database again. */
const HEALTH_CACHE_MS = 3_000;

export interface SignupGate {
  /** Whether an account could be created right now (for /api/health; briefly cached). */
  isOpen(): Promise<boolean>;
  /**
   * Run a sign-up if the policy allows one. Under the first-account policy, concurrent
   * sign-ups are serialised so that only one can find the server empty.
   * Resolves to null when sign-up is closed.
   */
  run<T>(signUp: () => Promise<T>): Promise<T | null>;
  /** Accounts were created or deleted: forget the cached answer. */
  changed(): void;
}

export function createSignupGate(pool: Pool, policy: SignupPolicy): SignupGate {
  let cached: { open: boolean; at: number } | undefined;
  /** One first-account attempt at a time in this process (see `run`). */
  let queue: Promise<unknown> = Promise.resolve();

  const hasAccounts = async (): Promise<boolean> => {
    const result = await pool.query<{ taken: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM "user") AS taken',
    );
    return result.rows[0]?.taken === true;
  };

  /**
   * Run `task` while holding the first-account lock in the database, so another server
   * process cannot be creating a first account at the same moment. The lock is tied to an open
   * transaction on one connection (which also works through a transaction-mode pooler).
   */
  const withDatabaseLock = async <T>(task: () => Promise<T>): Promise<T> => {
    // The sign-up itself needs a connection of its own. With a pool of one, holding one for
    // the lock would starve it; the in-process queue is then the only guard.
    if ((pool.options.max ?? 10) < 2) return task();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [FIRST_ACCOUNT_LOCK]);
      return await task();
    } finally {
      await client.query('ROLLBACK').catch(() => {});
      client.release();
    }
  };

  return {
    async isOpen() {
      if (policy !== 'first') return policy === 'open';
      if (cached && Date.now() - cached.at < HEALTH_CACHE_MS) return cached.open;
      let open = false;
      try {
        open = !(await hasAccounts());
      } catch {
        open = false; // cannot tell: say closed
      }
      cached = { open, at: Date.now() };
      return open;
    },

    async run(signUp) {
      if (policy === 'closed') return null;
      if (policy === 'open') return signUp();
      // Cheap refusal first: once the server has an account, attempts queue for nothing.
      if (await hasAccounts()) return null;
      // Server empty. Attempts go through one at a time, each re-checking under the lock, so
      // exactly one can find it empty. (Queued in this process first: waiting on the database
      // lock would tie up a pooled connection per waiter and starve the sign-up itself.)
      const turn = queue.then(() =>
        withDatabaseLock(async () => {
          if (await hasAccounts()) return null;
          return signUp();
        }),
      );
      queue = turn.catch(() => undefined);
      try {
        return await turn;
      } finally {
        cached = undefined;
      }
    },

    changed() {
      cached = undefined;
    },
  };
}
