/**
 * Cloudflare Workers entry for the public site.
 *
 * Cloudflare serves every file in dist/ by itself; this runs only for requests that match none.
 * The public site is the app only (no database, no accounts), so there are three cases:
 *
 *  - /api/*: there is no server here. The health check says so with a 200, which keeps the
 *    browser console clean at start-up; everything else is a plain JSON 404. The app reads
 *    either as "no server" and runs entirely on the device.
 *  - A missing file under a folder of files: a real 404, never the app's page pretending to be
 *    an audio clip, image or pack.
 *  - Anything else is an address inside the app: serve the app's page.
 *
 * To run the full server (accounts and sync), use the Docker setup in docs/SELF-HOSTING.md.
 */
export interface Env {
  ASSETS: { fetch(input: Request | URL | string, init?: RequestInit): Promise<Response> };
}

const NO_SERVER = JSON.stringify({
  error: { code: 'no_server', message: 'This site is the app only. It has no server.' },
});
const NO_SERVER_HEALTH = JSON.stringify({ ok: false, sync: false, model: false, speech: false });

/** Folders that hold files and never app pages. */
const FILE_FOLDERS = ['/audio/', '/packs/', '/media/', '/assets/'];

export async function handle(request: Request, env: Env): Promise<Response> {
  const { pathname, origin } = new URL(request.url);

  if (pathname === '/api' || pathname.startsWith('/api/')) {
    const isHealth = request.method === 'GET' && pathname === '/api/health';
    return new Response(isHealth ? NO_SERVER_HEALTH : NO_SERVER, {
      status: isHealth ? 200 : 404,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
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
  return env.ASSETS.fetch(new Request(`${origin}/`, { method: request.method, headers: request.headers }));
}

export default { fetch: handle };
