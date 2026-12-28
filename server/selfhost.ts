/**
 * Self-hosting entrypoint: the built app (dist/), the sync API and the model pass-through on
 * one port, with migrations applied on start.
 *
 *   docker compose up -d                       (see docs/SELF-HOSTING.md)
 *   pnpm build && pnpm exec tsx server/selfhost.ts
 */
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { createApp } from './app';
import { createPool } from './db';
import { ConfigError, envFromProcess, readConfig } from './env';
import { migrate } from './migrator';
import { loadLocalEnv, nodeFetch } from './node';
import { loadOrCreateSecret } from './secret';
import { createSite } from './site';
import { listenAddress, startupNotes } from './startup';

const log = (line: string) => console.log(`[selfhost] ${line}`);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Apply migrations, waiting for a database that is still starting (docker compose, a reboot). */
async function migrateWhenReady(databaseUrl: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  for (;;) {
    try {
      const result = await migrate(databaseUrl);
      const changes = [...result.auth, ...result.applied];
      log(
        changes.length > 0 ? `database updated: ${changes.join(', ')}` : 'database is up to date',
      );
      return;
    } catch (err) {
      const code = (err as { code?: string }).code ?? '';
      const starting = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', '57P03'].includes(
        code,
      );
      if (!starting || Date.now() > deadline) throw err;
      log('waiting for the database…');
      await sleep(2_000);
    }
  }
}

async function main(): Promise<void> {
  loadLocalEnv();

  const dist = fileURLToPath(new URL('../dist', import.meta.url));
  if (!existsSync(`${dist}/index.html`))
    throw new ConfigError('dist/index.html not found. Run `pnpm build` first.');

  const { port, hostname } = listenAddress(process.env);
  const env = envFromProcess(process.env);
  env.NODE_ENV ??= 'production';
  if (!env.APP_ORIGIN) {
    env.APP_ORIGIN = `http://localhost:${port}`;
    log(
      `APP_ORIGIN is not set: only ${env.APP_ORIGIN} may sign in. List every address people open the app at.`,
    );
  }
  if (!env.BETTER_AUTH_SECRET) {
    // Outside the source tree by default, so the secret can never be committed by accident.
    const dataDir = process.env.DATA_DIR ?? join(homedir(), '.continuo');
    const { secret, created } = loadOrCreateSecret(dataDir);
    env.BETTER_AUTH_SECRET = secret;
    if (created)
      log(
        `generated a sign-in secret in ${dataDir} (keep this directory; losing it signs everyone out)`,
      );
  }
  const config = readConfig(env); // fails fast, before anything listens

  await migrateWhenReady(config.databaseUrl);

  const pool = createPool(config.databaseUrl, config.poolMax);
  const api = createApp(env, { pool });
  const site = createSite({ api, dist });
  const server = serve(
    { fetch: nodeFetch(site.fetch, env.CLIENT_IP_HEADER), port, hostname },
    (info) => {
      log(`listening on http://${hostname}:${info.port}`);
      for (const note of startupNotes(config, hostname)) log(note);
    },
  );

  let stopping = false;
  const stop = (signal: string) => {
    if (stopping) return;
    stopping = true;
    log(`${signal}: shutting down`);
    // Streams (a model answering) would otherwise hold the server open.
    const force = setTimeout(() => process.exit(0), 5_000);
    force.unref();
    server.close(() => {
      void pool.end().finally(() => process.exit(0));
    });
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
}

main().catch((err: unknown) => {
  // Message only: a driver error object can carry connection details.
  console.error(`[selfhost] could not start: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
