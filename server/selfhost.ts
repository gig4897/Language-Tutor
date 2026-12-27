/**
 * Self-hosting entrypoint: the built app (dist/) and the API on one port.
 *
 *   pnpm build && pnpm db:migrate && pnpm exec tsx server/selfhost.ts
 *
 * See server/README.md.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { createApp } from './app';
import { envFromProcess } from './env';
import { loadLocalEnv, nodeFetch } from './node';

loadLocalEnv();

const dist = fileURLToPath(new URL('../dist', import.meta.url));
if (!existsSync(`${dist}/index.html`)) {
  console.error('dist/index.html not found. Run `pnpm build` first.');
  process.exit(1);
}

const env = envFromProcess(process.env);
const api = createApp(env);
const site = new Hono();

site.all('/api/*', (c) => api.fetch(c.req.raw, c.env));

site.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('X-Frame-Options', 'DENY');
});

site.use(
  '*',
  serveStatic({
    root: dist,
    onFound: (path, c) => {
      // Hashed build assets never change; everything else (index.html, the service worker,
      // the manifest) must be revalidated so updates reach installed apps.
      c.header(
        'Cache-Control',
        /[\\/]assets[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache',
      );
    },
  }),
);

// Single-page app fallback: any other GET is a client-side route.
site.get('*', async (c) => {
  if (/\.[a-z0-9]+$/i.test(new URL(c.req.url).pathname)) return c.notFound();
  return c.html(await readFile(`${dist}/index.html`, 'utf8'), 200, { 'Cache-Control': 'no-cache' });
});

const port = Number(process.env.PORT ?? 8080);
const hostname = process.env.HOST ?? '0.0.0.0';

serve({ fetch: nodeFetch(site.fetch, Boolean(env.CLIENT_IP_HEADER)), port, hostname }, (info) => {
  console.log(
    `[selfhost] app + API on http://${hostname}:${info.port} (public origin ${env.APP_ORIGIN})`,
  );
});
