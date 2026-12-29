/**
 * Serverless entry (Netlify Functions v2) for /api/*.
 *
 * The project's public site is the app only: no database, no accounts. Deployed that way
 * (DATABASE_URL unset) the health check answers `{ ok: false }` and every other /api request
 * gets a plain JSON 404; the app reads either as "there is no server here" and runs entirely
 * on the device. (The one exception, a learner's own Cloudflare requests, has its own function in
 * netlify/edge-functions.)
 *
 * Someone who deploys their own copy with a Postgres database gets the full API: the app is
 * created once per function instance and reused while the instance stays warm.
 */
import { createApp } from '../../server/app';
import type { App } from '../../server/app';
import { envFromProcess } from '../../server/env';

let app: App | undefined;

function getApp(): App {
  if (!app) {
    const env = envFromProcess(process.env);
    // Netlify sets this header itself on every request, so a client cannot forge it.
    env.CLIENT_IP_HEADER ||= 'x-nf-client-connection-ip';
    // `URL` is the site's main address, provided by Netlify.
    env.APP_ORIGIN ||= process.env.URL ?? '';
    app = createApp(env);
  }
  return app;
}

const NO_SERVER = JSON.stringify({
  error: { code: 'no_server', message: 'This site is the app only. It has no server.' },
});

/** What the health check says here: reachable, and nothing behind it. */
const NO_SERVER_HEALTH = JSON.stringify({
  ok: false,
  sync: false,
  model: false,
  speech: false,
  // Handled before this function runs, by netlify/edge-functions/cloudflare.ts.
  relays: ['cloudflare'],
});

export default (req: Request): Response | Promise<Response> => {
  if (!process.env.DATABASE_URL) {
    // The app asks /api/health once at start-up. Answering 200 "no server" (rather than a 404)
    // keeps the browser console clean on the public site; everything else is a plain 404.
    const isHealth = req.method === 'GET' && new URL(req.url).pathname === '/api/health';
    return new Response(isHealth ? NO_SERVER_HEALTH : NO_SERVER, {
      status: isHealth ? 200 : 404,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  }
  return getApp().fetch(req);
};

export const config = { path: '/api/*' };
