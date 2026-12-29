// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { handle, type Env } from './worker';

const SITE = 'https://continuo.example';

function setup() {
  const page = vi.fn(async (_input: Request | URL | string) => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }));
  return { page, env: { ASSETS: { fetch: page } } satisfies Env };
}

describe('Cloudflare entry', () => {
  it('answers the health check with "nothing here"', async () => {
    const { env, page } = setup();
    const res = await handle(new Request(`${SITE}/api/health`), env);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(await res.json()).toEqual({ ok: false, sync: false, model: false, speech: false });
    expect(page).not.toHaveBeenCalled();
  });

  it('reports "no server" for every other API request', async () => {
    const { env } = setup();
    for (const [method, path] of [
      ['POST', '/api/health'],
      ['GET', '/api'],
      ['GET', '/api/auth/get-session'],
      ['POST', '/api/sync'],
      ['POST', '/api/auth/sign-up/email'],
      ['GET', '/api/model/v1/models'],
    ] as const) {
      const res = await handle(new Request(`${SITE}${path}`, { method }), env);
      expect(res.status, path).toBe(404);
      expect(await res.json()).toEqual({ error: { code: 'no_server', message: expect.any(String) } });
    }
  });

  it('answers a missing file with a real 404, not the app page', async () => {
    const { env, page } = setup();
    for (const path of ['/audio/es/none.mp3', '/packs/xx/lexicon.json', '/media/none.webp', '/assets/index-old.js']) {
      const res = await handle(new Request(`${SITE}${path}`), env);
      expect(res.status, path).toBe(404);
      expect(res.headers.get('content-type')).toMatch(/^text\/plain/);
    }
    expect(page).not.toHaveBeenCalled();
  });

  it('serves the app page for addresses inside the app', async () => {
    const { env, page } = setup();
    for (const path of ['/models', '/settings?tab=model', '/apiary']) {
      const res = await handle(new Request(`${SITE}${path}`), env);
      expect(res.status, path).toBe(200);
      const asked = page.mock.lastCall?.[0] as Request;
      expect(asked.url).toBe(`${SITE}/`);
    }
  });

  it('refuses to accept posts to app addresses', async () => {
    const { env } = setup();
    const res = await handle(new Request(`${SITE}/models`, { method: 'POST' }), env);
    expect(res.status).toBe(405);
  });
});
