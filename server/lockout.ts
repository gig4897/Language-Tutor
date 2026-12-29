/**
 * Lockout after repeated wrong passwords, per account rather than per address.
 *
 * The address-based limit in Better Auth cannot carry this alone. Behind Tailscale Serve or
 * Docker's NAT every device arrives from one address (so a strict per-address limit lets one
 * device lock the household out), and where addresses do differ an attacker simply rotates
 * them. Counting per account closes both: N tries, then nobody — from any address, right
 * password or wrong — gets another until the lock runs out.
 *
 * An attempt is counted *before* the password is checked and cleared on success, in one atomic
 * statement, so a burst of parallel guesses cannot all slip past a not-yet-updated counter.
 */
import { createHash } from 'node:crypto';
import type { Pool } from 'pg';

export interface LockoutRule {
  /** Attempts allowed within the window before the lock. */
  max: number;
  windowSeconds: number;
  lockSeconds: number;
}

/** Signing in: generous enough for a forgetful evening, far too slow for guessing. */
export const SIGN_IN_RULE: LockoutRule = { max: 8, windowSeconds: 15 * 60, lockSeconds: 15 * 60 };
/** Re-entering the password to delete the account or change the password. */
export const PASSWORD_CHECK_RULE: LockoutRule = {
  max: 5,
  windowSeconds: 15 * 60,
  lockSeconds: 15 * 60,
};

export type Attempt = { allowed: true } | { allowed: false; retryAfter: number };

export interface Lockouts {
  /** Record one attempt. Refused while locked, and the attempt that exceeds the rule locks. */
  attempt(key: string, rule: LockoutRule): Promise<Attempt>;
  /** The password was right: forget earlier misses. */
  clear(key: string): Promise<void>;
  /** The attempt failed for a reason other than a wrong password: do not hold it against them. */
  refund(key: string): Promise<void>;
}

export const signInKey = (email: string) =>
  `signin:${createHash('sha256').update(email.trim().toLowerCase()).digest('hex')}`;
export const passwordKey = (userId: string) => `pw:${userId}`;

export function createLockouts(pool: Pool, enabled = true): Lockouts {
  if (!enabled) {
    return {
      attempt: async () => ({ allowed: true }),
      clear: async () => {},
      refund: async () => {},
    };
  }
  return {
    async attempt(key, rule) {
      const result = await pool.query<{ locked: boolean | null; retry: string | null }>(
        `INSERT INTO auth_attempts AS a (key, attempts, window_start) VALUES ($1, 1, now())
         ON CONFLICT (key) DO UPDATE SET
           attempts = CASE
             WHEN a.locked_until > now() THEN a.attempts
             WHEN a.window_start < now() - make_interval(secs => $2) THEN 1
             WHEN a.attempts >= $3 THEN 0
             ELSE a.attempts + 1 END,
           window_start = CASE
             WHEN a.locked_until > now() THEN a.window_start
             WHEN a.window_start < now() - make_interval(secs => $2) THEN now()
             WHEN a.attempts >= $3 THEN now()
             ELSE a.window_start END,
           locked_until = CASE
             WHEN a.locked_until > now() THEN a.locked_until
             WHEN a.window_start < now() - make_interval(secs => $2) THEN NULL
             WHEN a.attempts >= $3 THEN now() + make_interval(secs => $4)
             ELSE NULL END
         RETURNING locked_until > now() AS locked, ceil(extract(epoch FROM locked_until - now())) AS retry`,
        [key, rule.windowSeconds, rule.max, rule.lockSeconds],
      );
      // Now and then, drop rows nobody has touched for a day.
      if (Math.random() < 0.02) {
        void pool
          .query(
            `DELETE FROM auth_attempts WHERE window_start < now() - interval '1 day' AND (locked_until IS NULL OR locked_until < now())`,
          )
          .catch(() => {});
      }
      const row = result.rows[0];
      if (row?.locked)
        return { allowed: false, retryAfter: Math.max(1, Number(row.retry ?? rule.lockSeconds)) };
      return { allowed: true };
    },
    async clear(key) {
      await pool.query(
        'DELETE FROM auth_attempts WHERE key = $1 AND (locked_until IS NULL OR locked_until <= now())',
        [key],
      );
    },
    async refund(key) {
      await pool.query(
        'UPDATE auth_attempts SET attempts = greatest(attempts - 1, 0) WHERE key = $1 AND (locked_until IS NULL OR locked_until <= now())',
        [key],
      );
    },
  };
}
