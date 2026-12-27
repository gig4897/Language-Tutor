/**
 * Netlify Functions v2 entry: every /api/* request goes to the Hono app.
 *
 * The app (and its small Postgres pool) is created once per function instance and reused while
 * the instance stays warm.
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

export default (req: Request) => getApp().fetch(req);

export const config = { path: '/api/*' };
