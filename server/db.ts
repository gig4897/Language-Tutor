/**
 * Postgres pool that suits both targets:
 *  - a serverless host + Neon: a small pool that is reused while the function instance is warm,
 *    against Neon's pooled (PgBouncer) endpoint, with verified TLS.
 *  - plain Node + plain Postgres: the same pool, no TLS for a local or private-network database.
 */
import pg from 'pg';
import type { PoolConfig } from 'pg';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/** Idle connections are closed after this long. */
export const IDLE_TIMEOUT_MS = 10_000;

/**
 * Decide TLS from the URL ourselves instead of leaving `sslmode` to the driver, whose reading of
 * it is changing between major versions.
 *
 *   sslmode=disable                         → no TLS
 *   sslmode=require | verify-ca | verify-full | prefer → TLS, certificate verified
 *   sslmode=no-verify                       → TLS without verification (self-signed; self-hosters only)
 *   (absent)                                → TLS for *.neon.tech, otherwise none
 */
export function poolConfigFromUrl(databaseUrl: string, max = 3): PoolConfig {
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    // Never echo the value: it holds the password.
    throw new Error('DATABASE_URL is not a valid connection URL');
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new Error('DATABASE_URL must start with postgres:// or postgresql://');
  }
  const sslmode = url.searchParams.get('sslmode');
  url.searchParams.delete('sslmode');
  const host = url.hostname.toLowerCase();

  let ssl: PoolConfig['ssl'];
  if (sslmode === 'disable') ssl = false;
  else if (sslmode === 'no-verify') ssl = { rejectUnauthorized: false };
  else if (sslmode) ssl = { rejectUnauthorized: true };
  else ssl = host.endsWith('.neon.tech') ? { rejectUnauthorized: true } : false;

  if (ssl === false && sslmode !== 'disable' && !LOCAL_HOSTS.has(host) && host !== '') {
    console.warn(
      '[db] connecting without TLS; add ?sslmode=require to DATABASE_URL if the database is not on a private network',
    );
  }

  return {
    connectionString: url.toString(),
    ssl,
    max,
    // Functions are frozen between invocations; do not hold idle sockets for long.
    idleTimeoutMillis: IDLE_TIMEOUT_MS,
    connectionTimeoutMillis: 10_000,
    keepAlive: true,
    allowExitOnIdle: true,
  };
}

export function createPool(databaseUrl: string, max = 3): pg.Pool {
  const pool = new pg.Pool(poolConfigFromUrl(databaseUrl, max));
  // An idle client dropped by the server (common after a function thaws) must not crash the process.
  pool.on('error', (err) => {
    console.error('[db] idle connection error:', err.message);
  });
  return pool;
}

/** Run `fn` inside a transaction on one pooled client. */
export async function withTransaction<T>(
  pool: pg.Pool,
  fn: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let failed: unknown;
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    failed = err;
    try {
      await client.query('ROLLBACK');
    } catch {
      // The connection is gone; release(err) below discards it.
    }
    throw err;
  } finally {
    client.release(failed instanceof Error && isConnectionError(failed) ? failed : undefined);
  }
}

function isConnectionError(err: Error): boolean {
  const code = (err as { code?: string }).code;
  return (
    code === 'ECONNRESET' ||
    code === 'EPIPE' ||
    code === '57P01' ||
    /Connection terminated/i.test(err.message)
  );
}

/**
 * Guard against reusing a connection that died while the process was frozen.
 *
 * A serverless function instance is suspended between invocations, so the pool's idle timers
 * cannot fire and a socket the database closed long ago still looks usable. When the instance
 * wakes for a request, that request would be handed the dead connection and fail. Calling the
 * returned function first lets any overdue idle timers run (they are older than the zero-delay
 * timer used here, so they fire before it), which evicts those connections. It costs nothing
 * while the app is busy: it only yields after a gap as long as the idle timeout.
 */
export function createIdleGuard(idleTimeoutMs = IDLE_TIMEOUT_MS, now: () => number = Date.now) {
  let lastActive = now();
  const guard = async (): Promise<void> => {
    const idleFor = now() - lastActive;
    lastActive = now();
    if (idleFor >= idleTimeoutMs) await new Promise<void>((resolve) => setTimeout(resolve, 0));
  };
  /** Call when a request finishes, so idleness is measured from the last use. */
  guard.touch = () => {
    lastActive = now();
  };
  return guard;
}
