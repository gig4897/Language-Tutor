/**
 * `pnpm db:migrate` — apply database migrations (see ./migrator.ts) to DATABASE_URL, read from
 * the environment or .env.local. The self-hosted server does this by itself on start.
 */
import { migrate } from './migrator';
import { loadLocalEnv } from './node';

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
