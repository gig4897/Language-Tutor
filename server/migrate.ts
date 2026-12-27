/**
 * Database migrations: `pnpm db:migrate` (reads DATABASE_URL from the environment or .env.local).
 *
 *  1. Better Auth's own tables, through its migration API, from the same options the app runs with.
 *  2. The plain SQL files in ./migrations, in name order, each in its own transaction and
 *     recorded in `schema_migrations` so it runs exactly once.
 *
 * Safe to run repeatedly and from several processes at once (an advisory lock serialises them).
 */
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { getMigrations } from 'better-auth/db/migration';
import pg from 'pg';
import { authOptions } from './auth';
import { poolConfigFromUrl } from './db';
import { readConfig } from './env';
import { loadLocalEnv } from './node';

const MIGRATIONS_DIR = new URL('./migrations/', import.meta.url);
/** Arbitrary constant identifying "this app's migrations" for pg_advisory_xact_lock. */
const LOCK_KEY = 727_403_911;

export interface MigrateResult {
  /** Better Auth tables that were created or altered. */
  auth: string[];
  /** SQL files applied in this run. */
  applied: string[];
}

export async function migrate(
  databaseUrl: string,
  log: (line: string) => void = () => {},
): Promise<MigrateResult> {
  const pool = new pg.Pool(poolConfigFromUrl(databaseUrl, 3));
  const lock = await pool.connect();
  try {
    // Held by an open transaction so it also works through a transaction-mode pooler (Neon's
    // pooled endpoint); released by COMMIT or by the connection closing.
    await lock.query('BEGIN');
    await lock.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);

    const auth = await migrateAuthTables(pool, databaseUrl, log);
    const applied = await migrateSqlFiles(pool, log);

    await lock.query('COMMIT');
    return { auth, applied };
  } catch (err) {
    await lock.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    lock.release();
    await pool.end();
  }
}

async function migrateAuthTables(
  pool: pg.Pool,
  databaseUrl: string,
  log: (line: string) => void,
): Promise<string[]> {
  // Only the schema-shaping options matter here; the secret and origin are placeholders.
  const config = readConfig({
    DATABASE_URL: databaseUrl,
    BETTER_AUTH_SECRET: 'not-used-by-migrations-0123456789abcdef',
    APP_ORIGIN: 'http://localhost',
  });
  const plan = await getMigrations(authOptions(config, { pool, quiet: true }));
  const touched = [...plan.toBeCreated, ...plan.toBeAdded].map((t) => t.table);
  if (touched.length > 0 || plan.toBeAddedIndexes.length > 0) {
    await plan.runMigrations();
    log(`auth tables: ${touched.length > 0 ? touched.join(', ') : 'indexes updated'}`);
  } else {
    log('auth tables: up to date');
  }
  return touched;
}

async function migrateSqlFiles(pool: pg.Pool, log: (line: string) => void): Promise<string[]> {
  await pool.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       name text PRIMARY KEY,
       applied_at timestamptz NOT NULL DEFAULT now()
     )`,
  );
  const done = new Set(
    (await pool.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map(
      (r) => r.name,
    ),
  );
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => /^\d{4}_[\w-]+\.sql$/.test(f)).sort();

  const applied: string[] = [];
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = await readFile(new URL(file, MIGRATIONS_DIR), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw new Error(
        `Migration ${file} failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      client.release();
    }
    applied.push(file);
    log(`applied ${file}`);
  }
  if (applied.length === 0) log('sql migrations: up to date');
  return applied;
}

const isMain = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  loadLocalEnv();
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is not set.');
    process.exit(1);
  }
  migrate(url, (line) => console.log(`[migrate] ${line}`))
    .then(() => console.log('[migrate] done'))
    .catch((err: unknown) => {
      // Message only: a driver error object can carry connection details.
      console.error(`[migrate] failed: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    });
}
