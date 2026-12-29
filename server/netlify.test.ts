// @vitest-environment node
import { afterAll, describe, expect, it } from 'vitest';
import handler, { config } from '../netlify/functions/api';
import { HAS_DB, ORIGIN, TEST_DATABASE_URL, testEnv } from './test/helpers';

describe('serverless function', () => {
  const saved = { ...process.env };
  afterAll(() => {
    process.env = saved;
  });

  it('claims /api/*', () => {
    expect(config).toEqual({ path: '/api/*' });
  });

  it('answers the health check with "nothing here" when the site is deployed without a database', async () => {
    delete process.env.DATABASE_URL;
    const res = await handler(new Request('https://example.netlify.app/api/health'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(await res.json()).toEqual({
      ok: false,
      sync: false,
      model: false,
      speech: false,
      relays: ['cloudflare'],
    });
  });

  it('reports "no server" for everything else when the site is deployed without a database', async () => {
    delete process.env.DATABASE_URL;
    for (const [method, path] of [
      ['POST', '/api/health'],
      ['GET', '/api/auth/get-session'],
      ['POST', '/api/sync'],
      ['POST', '/api/auth/sign-up/email'],
      ['GET', '/api/model/v1/models'],
    ] as const) {
      const res = await handler(new Request(`https://example.netlify.app${path}`, { method }));
      expect(res.status, path).toBe(404);
      expect(res.headers.get('content-type')).toBe('application/json');
      expect(await res.json()).toEqual({
        error: { code: 'no_server', message: expect.any(String) },
      });
    }
  });

  it.skipIf(!HAS_DB)('is the full API for someone who deploys it with a database', async () => {
    Object.assign(process.env, testEnv(), { DATABASE_URL: TEST_DATABASE_URL });
    const res = await handler(new Request(`${ORIGIN}/api/health`));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, sync: true, model: false });
  });
});
