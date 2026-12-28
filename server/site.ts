/**
 * The self-hosted site: the built app (dist/) and the API from one origin.
 *
 * One origin is the point. The app's sign-in cookie, the sync API and the model pass-through
 * all work without CORS, and a phone only has to be able to reach one address.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { compress } from 'hono/compress';
import { headersFor, parseHeadersFile } from './static-headers';
import type { HeaderRule } from './static-headers';

export interface SiteOptions {
  /** The API app (see ./app.ts). */
  api: { fetch: (request: Request, env?: unknown) => Response | Promise<Response> };
  /** Directory with the built app. */
  dist: string;
}

/** Used when dist/_headers is missing, so a hand-built copy is never served without basics. */
const FALLBACK_RULES: HeaderRule[] = [
  {
    pattern: '/*',
    headers: [
      ['X-Content-Type-Options', 'nosniff'],
      ['Referrer-Policy', 'no-referrer'],
      [
        'Content-Security-Policy',
        "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
      ],
    ],
  },
  { pattern: '/assets/*', headers: [['Cache-Control', 'public, max-age=31536000, immutable']] },
];

export function createSite(options: SiteOptions) {
  const { api, dist } = options;
  const headersFile = join(dist, '_headers');
  const rules = existsSync(headersFile)
    ? parseHeadersFile(readFileSync(headersFile, 'utf8'))
    : FALLBACK_RULES;
  const index = join(dist, 'index.html');

  const site = new Hono();

  // The API answers for itself (its own headers, no compression in the way of streamed replies).
  site.all('/api/*', (c) => api.fetch(c.req.raw, c.env));

  site.use('*', compress());

  site.use('*', async (c, next) => {
    await next();
    // Anything not fingerprinted (index.html, the service worker, packs) is revalidated, so an
    // update reaches installed apps; `_headers` then says what may be cached for longer.
    if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-cache');
    const path = c.res.headers.get('x-served-path') ?? c.req.path;
    c.header('x-served-path', undefined);
    for (const [name, value] of headersFor(rules, path)) c.header(name, value);
  });

  // Deployment files and dotfiles in the build output are not content.
  site.use('*', async (c, next) => {
    if (/^\/_(headers|redirects)$|\/\.[^/]*/.test(c.req.path)) return c.notFound();
    await next();
  });

  site.use('*', serveStatic({ root: dist }));

  // Single-page app: any other GET without a file extension is a client-side route.
  site.get('*', (c) => {
    if (/\.[A-Za-z0-9]+$/.test(c.req.path)) return c.notFound();
    return c.html(readFileSync(index, 'utf8'), 200, { 'x-served-path': '/index.html' });
  });

  site.notFound((c) => c.text('Not found', 404));

  return site;
}
