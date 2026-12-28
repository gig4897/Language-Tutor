/**
 * Serverless entry (Netlify Functions v2) for /api/*.
 *
 * The project's public site is the app only: no database, no accounts. Deployed that way
 * (DATABASE_URL unset) every /api request gets a plain JSON 404, which the app reads as "there
 * is no server here" and runs entirely on the device.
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

export default (req: Request): Response | Promise<Response> => {
  if (!process.env.DATABASE_URL) {
    return new Response(NO_SERVER, {
      status: 404,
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
