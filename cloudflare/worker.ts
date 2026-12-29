/**
 * Cloudflare Workers entry for the public site.
 *
 * Cloudflare serves every file in dist/ by itself; this runs only for requests that match none.
 * The public site is the app only (no database, no accounts), so there are four cases:
 *
 *  - /api/cloudflare/*: a learner's own Workers AI requests, passed on with their own token,
 *    because Cloudflare's API refuses web pages. It holds no token, keeps nothing and logs
 *    nothing (see server/cloudflare.ts).
 *  - Any other /api/*: there is no server here. The health check says so with a 200, which keeps the
 *    browser console clean at start-up; everything else is a plain JSON 404. The app reads
 *    either as "no server" and runs entirely on the device.
 *  - A missing file under a folder of files: a real 404, never the app's page pretending to be
 *    an audio clip, image or pack.
 *  - Anything else is an address inside the app: serve the app's page.
 *
 * To run the full server (accounts and sync), use the Docker setup in docs/SELF-HOSTING.md.
 */
import { CLOUDFLARE_MOUNT, relayToCloudflare } from '../server/cloudflare';

export interface Env {
  ASSETS: { fetch(input: Request | URL | string, init?: RequestInit): Promise<Response> };
  /** Set in wrangler.jsonc. Stops one address from leaning on the site. */
  RELAY_LIMIT?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

const NO_SERVER = JSON.stringify({
  error: { code: 'no_server', message: 'This site is the app only. It has no server.' },
});
const NO_SERVER_HEALTH = JSON.stringify({
  ok: false,
  sync: false,
  model: false,
  speech: false,
  relays: ['cloudflare'],
});

const TOO_MANY = JSON.stringify({
  error: {
    code: 'too_many_requests',
    message: 'Too many requests from this address. Wait a minute, then try again.',
  },
});
const JSON_HEADERS = {
  'content-type': 'application/json',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

/** Folders that hold files and never app pages. */
const FILE_FOLDERS = ['/audio/', '/packs/', '/media/', '/assets/'];

export async function handle(request: Request, env: Env): Promise<Response> {
  const { pathname, origin } = new URL(request.url);

  if (pathname.startsWith(`${CLOUDFLARE_MOUNT}/`)) {
    const key = request.headers.get('cf-connecting-ip') ?? 'unknown';
    if (env.RELAY_LIMIT && !(await env.RELAY_LIMIT.limit({ key })).success)
      return new Response(TOO_MANY, {
        status: 429,
        headers: { ...JSON_HEADERS, 'retry-after': '60' },
      });
    return relayToCloudflare(request, pathname.slice(CLOUDFLARE_MOUNT.length));
  }

  if (pathname === '/api' || pathname.startsWith('/api/')) {
    const isHealth = request.method === 'GET' && pathname === '/api/health';
    return new Response(isHealth ? NO_SERVER_HEALTH : NO_SERVER, {
      status: isHealth ? 200 : 404,
      headers: JSON_HEADERS,
    });
  }

  if (FILE_FOLDERS.some((folder) => pathname.startsWith(folder))) {
    return new Response('Not found\n', {
      status: 404,
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
  }

  // The app's page lives at "/". Asking for it through the file store keeps the headers from
  // public/_headers (the security policy among them) on every address in the app.
  return env.ASSETS.fetch(
    new Request(`${origin}/`, { method: request.method, headers: request.headers }),
  );
}

export default { fetch: handle };
