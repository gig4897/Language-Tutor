// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handle, type Env } from './worker';

const SITE = 'https://continuo.example';

function setup() {
  const page = vi.fn(
    async (_input: Request | URL | string) =>
      new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }),
  );
  return { page, env: { ASSETS: { fetch: page } } satisfies Env };
}

describe('Cloudflare entry', () => {
  afterEach(() => vi.unstubAllGlobals());

  const CHAT = `${SITE}/api/cloudflare/${'0a'.repeat(16)}/ai/v1/chat/completions`;
  const chat = (headers: Record<string, string> = {}) =>
    new Request(CHAT, {
      method: 'POST',
      headers: { authorization: 'Bearer theirs', ...headers },
      body: '{}',
    });

  it("passes a learner's Workers AI request on with their own token", async () => {
    const { env, page } = setup();
    const upstream = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({ choices: [] }),
    );
    vi.stubGlobal('fetch', upstream);
    const res = await handle(chat({ cookie: 'a=b', 'cf-connecting-ip': '192.0.2.1' }), env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ choices: [] });
    const [url, init] = upstream.mock.calls[0]!;
    expect(url).toBe(
      `https://api.cloudflare.com/client/v4/accounts/${'0a'.repeat(16)}/ai/v1/chat/completions`,
    );
    expect([...new Headers(init?.headers).entries()].sort()).toEqual([
      ['authorization', 'Bearer theirs'],
      ['content-type', 'text/plain;charset=UTF-8'],
    ]);
    expect(page).not.toHaveBeenCalled();
  });

  it('refuses requests with no token, from other sites, or for anything else at Cloudflare', async () => {
    const { env } = setup();
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    expect((await handle(new Request(CHAT, { method: 'POST', body: '{}' }), env)).status).toBe(401);
    expect((await handle(chat({ 'sec-fetch-site': 'cross-site' }), env)).status).toBe(403);
    expect(
      (await handle(new Request(`${SITE}/api/cloudflare/${'0a'.repeat(16)}/workers/scripts`), env))
        .status,
    ).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('holds back an address that sends too many', async () => {
    const { env } = setup();
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    const limit = vi.fn(async (_options: { key: string }) => ({ success: false }));
    const res = await handle(chat({ 'cf-connecting-ip': '192.0.2.1' }), {
      ...env,
      RELAY_LIMIT: { limit },
    });
    expect(res.status).toBe(429);
    expect(limit).toHaveBeenCalledWith({ key: '192.0.2.1' });
    expect(upstream).not.toHaveBeenCalled();
  });

  it('answers the health check with "nothing here"', async () => {
    const { env, page } = setup();
    const res = await handle(new Request(`${SITE}/api/health`), env);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(await res.json()).toEqual({
      ok: false,
      sync: false,
      model: false,
      speech: false,
      relays: ['cloudflare'],
    });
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
      expect(await res.json()).toEqual({
        error: { code: 'no_server', message: expect.any(String) },
      });
    }
  });

  it('answers a missing file with a real 404, not the app page', async () => {
    const { env, page } = setup();
    for (const path of [
      '/audio/es/none.mp3',
      '/packs/xx/lexicon.json',
      '/media/none.webp',
      '/assets/index-old.js',
    ]) {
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
