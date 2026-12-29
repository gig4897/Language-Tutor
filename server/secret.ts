/**
 * The cookie-signing secret for a self-hosted server.
 *
 * If BETTER_AUTH_SECRET is not set, one is generated on first start and kept in the data
 * directory, so "docker compose up" works without anyone inventing a secret — and restarts do
 * not sign the household out. It lives in a file rather than in the database on purpose: a
 * leaked database dump alone is then not enough to forge a session cookie.
 */
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const SECRET_FILE = 'auth-secret';

export function loadOrCreateSecret(dataDir: string): { secret: string; created: boolean } {
  const file = join(dataDir, SECRET_FILE);
  if (existsSync(file)) {
    const secret = readFileSync(file, 'utf8').trim();
    if (secret.length >= 32) return { secret, created: false };
    throw new Error(
      `${file} exists but does not hold a usable secret. Delete it to have a new one generated.`,
    );
  }
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const secret = randomBytes(48).toString('base64url');
  try {
    // 'wx': never overwrite. If two processes start at once, one wins and the other reads it.
    writeFileSync(file, `${secret}\n`, { mode: 0o600, flag: 'wx' });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') return loadOrCreateSecret(dataDir);
    throw err;
  }
  chmodSync(file, 0o600);
  return { secret, created: true };
}
