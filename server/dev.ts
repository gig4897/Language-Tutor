/**
 * Local API server: `pnpm dev:api` → http://localhost:8787 (Vite proxies /api to it).
 * Reads .env.local. Run `pnpm db:migrate` once first.
 */
import { serve } from '@hono/node-server';
import { createApp } from './app';
import { envFromProcess } from './env';
import { loadLocalEnv, nodeFetch } from './node';

loadLocalEnv();

const env = envFromProcess(process.env);
const app = createApp(env);
const port = Number(process.env.API_PORT ?? 8787);

serve(
  { fetch: nodeFetch(app.fetch, Boolean(env.CLIENT_IP_HEADER)), port, hostname: 'localhost' },
  (info) => {
    console.log(`[api] listening on http://localhost:${info.port} (app origin ${env.APP_ORIGIN})`);
  },
);
