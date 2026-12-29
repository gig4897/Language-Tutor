// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SYNC_MAX_EVENT_BYTES, SYNC_MAX_PUSH, zSyncResponse } from '../src/contracts/sync-protocol';
import { ACCOUNT_HEADER, SYNC_MAX_BODY_BYTES } from '../src/data/wire';
import { SIGNUP_CLOSED } from './app';
import { passwordKey, signInKey } from './lockout';
import { migrate } from './migrator';
import {
  Client,
  HAS_DB,
  ORIGIN,
  PASSWORD,
  TEST_DATABASE_URL,
  createHarness,
  randomEmail,
  wireEvent,
} from './test/helpers';
import type { Harness } from './test/helpers';

interface ErrorBody {
  error: { code: string; message: string };
}

async function errorOf(res: Response): Promise<ErrorBody['error']> {
  const body = (await res.json()) as ErrorBody;
  expect(Object.keys(body)).toEqual(['error']);
  expect(typeof body.error.message).toBe('string');
  return body.error;
}

async function syncOk(res: Response) {
  expect(res.status).toBe(200);
  return zSyncResponse.parse(await res.json());
}

describe.skipIf(!HAS_DB)('API', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  const client = (origin: string | null = ORIGIN) => new Client(h.app, origin);

  it('passes a learner’s own Cloudflare requests on without an account here, for its own pages only', async () => {
    const path = `/api/cloudflare/${'0a'.repeat(16)}/ai/v1/chat/completions`;
    const sent: Request[] = [];
    const relaying = await createHarness(
      {},
      {
        fetch: (async (url: string, init: RequestInit) => {
          sent.push(new Request(url, init));
          return Response.json({ choices: [] });
        }) as unknown as typeof fetch,
      },
    );
    try {
      const ask = (origin: string) =>
        relaying.app.request(path, {
          method: 'POST',
          headers: { origin, authorization: 'Bearer mine', 'content-type': 'application/json' },
          body: '{}',
        });
      expect((await ask(ORIGIN)).status).toBe(200);
      expect(sent[0]!.headers.get('authorization')).toBe('Bearer mine');
      expect((await ask('https://elsewhere.test')).status).toBe(403);
      expect(sent).toHaveLength(1);
    } finally {
      await relaying.close();
    }
  });

  describe('basics', () => {
    it('says what this server offers', async () => {
      const res = await client().get('/api/health');
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        ok: true,
        sync: true,
        model: false,
        speech: false,
        relays: ['cloudflare'],
        signup: true,
        version: expect.stringMatching(/^\d+\.\d+\.\d+/),
      });

      const full = await createHarness({
        MODEL_UPSTREAM: 'http://127.0.0.1:9',
        SPEECH_UPSTREAM: 'http://127.0.0.1:9',
        ALLOW_SIGNUP: 'false',
      });
      try {
        const body = await (await new Client(full.app).get('/api/health')).json();
        expect(body).toMatchObject({
          ok: true,
          sync: true,
          model: true,
          speech: true,
          signup: false,
        });
        // The upstream addresses and keys are nobody's business.
        expect(JSON.stringify(body)).not.toContain('127.0.0.1');
      } finally {
        await full.close();
      }
    });

    it('sets security headers on every API response, including errors', async () => {
      for (const res of [
        await client().get('/api/health'),
        await client().get('/api/nope'),
        await client().sync([]),
      ]) {
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(res.headers.get('x-frame-options')).toBe('DENY');
        expect(res.headers.get('referrer-policy')).toBe('no-referrer');
        expect(res.headers.get('cache-control')).toBe('no-store');
        expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
        expect(res.headers.get('access-control-allow-origin')).toBeNull();
      }
    });

    it('uses one JSON error shape, with no stack traces', async () => {
      const res = await client().get('/api/nope');
      expect(res.status).toBe(404);
      expect(res.headers.get('content-type')).toContain('application/json');
      expect((await errorOf(res)).code).toBe('not_found');
    });

    it('hides internal error details in production', async () => {
      const prod = await createHarness({ NODE_ENV: 'production', APP_ORIGIN: 'https://app.test' });
      try {
        await prod.pool.end(); // every query now fails
        const c = new Client(prod.app, 'https://app.test');
        const res = await c.request('POST', '/api/sync', { push: [], cursor: null });
        expect(res.status).toBe(500);
        const text = await res.text();
        expect(JSON.parse(text)).toEqual({
          error: { code: 'internal', message: 'Something went wrong on this server.' },
        });
        expect(text).not.toMatch(/pool|at .*\.ts|node_modules/i);
      } finally {
        // pool already closed
      }
    });

    it('adds HSTS only when asked: a home server shares its hostname with other services', async () => {
      expect(
        (await client().get('/api/health')).headers.get('strict-transport-security'),
      ).toBeNull();
      const strict = await createHarness({ HSTS: '1', APP_ORIGIN: 'https://app.test' });
      try {
        const res = await new Client(strict.app, 'https://app.test').get('/api/health');
        expect(res.headers.get('strict-transport-security')).toBe('max-age=31536000');
      } finally {
        await strict.close();
      }
    });
  });

  describe('auth', () => {
    it('signs up, sets a first-party session cookie and keeps the token out of the body', async () => {
      const c = client();
      const email = randomEmail();
      const res = await c.post('/api/auth/sign-up/email', {
        name: 'Ada',
        email,
        password: PASSWORD,
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        user: { id: string; email: string; name: string };
        token?: string;
      };
      expect(body.user.email).toBe(email);
      expect(body.user.name).toBe('Ada');
      expect(body).not.toHaveProperty('token');

      const cookie = c.lastSetCookies.find((line) => line.startsWith('lt.session_token='));
      expect(cookie).toBeDefined();
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Lax/i);
      expect(cookie).toMatch(/Path=\//i);
      expect(cookie).not.toMatch(/Domain=/i);
      // Plain http origin in tests, so no Secure flag here (see the https test below).
      expect(cookie).not.toMatch(/Secure/i);

      const session = await c.get('/api/auth/get-session');
      expect(session.status).toBe(200);
      const who = (await session.json()) as {
        user: { id: string };
        session: Record<string, unknown>;
      };
      expect(who.user.id).toBe(body.user.id);
      expect(who.session).not.toHaveProperty('token');
    });

    it('marks cookies Secure when the app origin is https', async () => {
      const secure = await createHarness({ APP_ORIGIN: 'https://app.test' });
      try {
        const c = new Client(secure.app, 'https://app.test');
        const res = await c.post('/api/auth/sign-up/email', {
          name: '',
          email: randomEmail(),
          password: PASSWORD,
        });
        expect(res.status).toBe(200);
        const cookie = c.lastSetCookies.find((line) =>
          line.startsWith('__Secure-lt.session_token='),
        );
        expect(cookie).toMatch(/Secure/i);
        expect(cookie).toMatch(/HttpOnly/i);
        expect(cookie).toMatch(/SameSite=Lax/i);
      } finally {
        await secure.close();
      }
    });

    it('serves an https address and a plain-http one at once, each with cookies its browser will keep', async () => {
      const tailnet = 'https://box.tail1234.ts.net';
      const lan = 'http://192.168.1.20:8080';
      const home = await createHarness({ APP_ORIGIN: `${tailnet}, ${lan}, http://localhost:8080` });
      try {
        const email = randomEmail();
        const phone = new Client(home.app, tailnet);
        const user = await phone.signUp(email);
        expect([...phone.cookies.keys()]).toEqual(['__Secure-lt.session_token']);
        expect(phone.lastSetCookies[0]).toMatch(/; Secure/i);

        const laptop = new Client(home.app, lan);
        expect(
          (await laptop.post('/api/auth/sign-in/email', { email, password: PASSWORD })).status,
        ).toBe(200);
        expect([...laptop.cookies.keys()]).toEqual(['lt.session_token']);
        expect(laptop.lastSetCookies[0]).not.toMatch(/Secure/i);

        // Same account, same data, whichever way in. (A same-origin GET carries no Origin header.)
        for (const device of [phone, laptop]) {
          const session = (await (await device.get('/api/auth/get-session')).json()) as {
            user: { id: string };
          };
          expect(session.user.id).toBe(user.id);
        }
        const pushed = wireEvent();
        await syncOk(await phone.sync([pushed]));
        expect((await syncOk(await laptop.sync([]))).pull.map((e) => e.id)).toEqual([pushed.id]);

        // A session is bound to the scheme it was created on. The laptop's cookie crossed the
        // LAN in the clear; replayed against the https address it is worth nothing — under its
        // own name or dressed up as the secure one, on a write or on a plain read.
        const sniffed = laptop.cookies.get('lt.session_token')!;
        for (const name of ['lt.session_token', '__Secure-lt.session_token']) {
          const thief = new Client(home.app, tailnet);
          thief.cookies.set(name, sniffed);
          expect((await thief.sync([])).status, name).toBe(401);
          expect(await (await thief.get('/api/auth/get-session')).json(), name).toBeNull();
          const viaProxy = await thief.request('GET', '/api/auth/get-session', undefined, {
            host: 'localhost:8080',
            'x-forwarded-proto': 'https',
          });
          expect(await viaProxy.json(), name).toBeNull();
        }
        // …and the other way round: the https cookie does not work as an http one.
        const downgraded = new Client(home.app, lan);
        downgraded.cookies.set('lt.session_token', phone.cookies.get('__Secure-lt.session_token')!);
        expect((await downgraded.sync([])).status).toBe(401);
        const renamed = new Client(home.app, lan);
        renamed.cookies.set(
          '__Secure-lt.session_token',
          phone.cookies.get('__Secure-lt.session_token')!,
        );
        expect((await renamed.sync([])).status).toBe(401);
        // Both real devices are still signed in.
        expect((await phone.sync([])).status).toBe(200);
        expect((await laptop.sync([])).status).toBe(200);

        // An address that is not listed is refused, whatever its scheme.
        const stranger = new Client(home.app, 'https://box.tail9999.ts.net');
        expect(
          (await stranger.post('/api/auth/sign-in/email', { email, password: PASSWORD })).status,
        ).toBe(403);

        // Signing out on one device leaves the other signed in, and clears the right cookie.
        expect((await laptop.post('/api/auth/sign-out')).status).toBe(200);
        expect(laptop.cookies.size).toBe(0);
        expect((await phone.sync([])).status).toBe(200);
      } finally {
        await home.close();
      }
    });

    it('can be closed to new accounts, and says how to let someone in', async () => {
      const email = randomEmail();
      await client().signUp(email);
      const closed = await createHarness({ ALLOW_SIGNUP: 'false' });
      try {
        const res = await new Client(closed.app).post('/api/auth/sign-up/email', {
          name: '',
          email: randomEmail(),
          password: PASSWORD,
        });
        expect(res.status).toBe(403);
        const error = await errorOf(res);
        expect(error.code).toBe('signup_closed');
        expect(error.message).toBe(SIGNUP_CLOSED);
        expect(error.message).toMatch(
          /set ALLOW_SIGNUP=true, create the accounts, then set it back/,
        );
        expect(await (await new Client(closed.app).get('/api/health')).json()).toMatchObject({
          signup: false,
        });
        // Existing accounts carry on as before.
        expect(
          (
            await new Client(closed.app).post('/api/auth/sign-in/email', {
              email,
              password: PASSWORD,
            })
          ).status,
        ).toBe(200);
      } finally {
        await closed.close();
      }
    });

    it('takes passwords as JSON only, so there is one door to guard', async () => {
      const email = randomEmail();
      await client().signUp(email);
      const form = await client().request(
        'POST',
        '/api/auth/sign-in/email',
        `email=${encodeURIComponent(email)}&password=${encodeURIComponent(PASSWORD)}`,
        {
          'content-type': 'application/x-www-form-urlencoded',
        },
      );
      expect(form.status).toBe(415);
      for (const body of ['[]', '"x"', '{"password":"only"}', '{"email":"","password":"x"}', '{']) {
        const res = await client().request('POST', '/api/auth/sign-in/email', body, {
          'content-type': 'application/json',
        });
        expect(res.status, body).toBe(400);
        expect((await errorOf(res)).code).toBe('invalid_request');
      }
    });

    it('returns null for get-session without a cookie', async () => {
      const res = await client().get('/api/auth/get-session');
      expect(res.status).toBe(200);
      expect(await res.json()).toBeNull();
    });

    it('signs in with the right password and rejects the wrong one', async () => {
      const email = randomEmail();
      await client().signUp(email);

      const wrong = client();
      const bad = await wrong.post('/api/auth/sign-in/email', {
        email,
        password: 'not the password',
      });
      expect(bad.status).toBe(401);
      expect((await errorOf(bad)).code).toBe('invalid_email_or_password');
      expect(wrong.cookies.size).toBe(0);

      const unknown = await client().post('/api/auth/sign-in/email', {
        email: randomEmail(),
        password: PASSWORD,
      });
      expect(unknown.status).toBe(401);
      expect((await errorOf(unknown)).code).toBe('invalid_email_or_password');

      const right = client();
      const ok = await right.post('/api/auth/sign-in/email', { email, password: PASSWORD });
      expect(ok.status).toBe(200);
      expect(await ok.json()).not.toHaveProperty('token');
      expect(right.cookies.has('lt.session_token')).toBe(true);
      expect((await right.sync([])).status).toBe(200);
    });

    it('requires a password of at least 10 characters', async () => {
      const res = await client().post('/api/auth/sign-up/email', {
        name: '',
        email: randomEmail(),
        password: 'short1234',
      });
      expect(res.status).toBe(400);
      expect((await errorOf(res)).code).toBe('password_too_short');
    });

    it('refuses a second account for the same email', async () => {
      const email = randomEmail();
      await client().signUp(email);
      const res = await client().post('/api/auth/sign-up/email', {
        name: '',
        email,
        password: PASSWORD,
      });
      expect(res.status).toBe(422);
      expect((await errorOf(res)).code).toBe('user_already_exists_use_another_email');
    });

    it('locks an account after repeated wrong passwords, whatever address they come from', async () => {
      const email = randomEmail();
      await client().signUp(email);
      const bystanderEmail = randomEmail();
      await client().signUp(bystanderEmail);

      // Every guess from a new address (and one with different capitals): rotating does not help.
      const statuses: number[] = [];
      for (let i = 0; i < 10; i++) {
        const res = await client().post('/api/auth/sign-in/email', {
          email: i === 3 ? email.toUpperCase() : email,
          password: `wrong-password-${i}`,
        });
        statuses.push(res.status);
      }
      expect(statuses).toEqual([401, 401, 401, 401, 401, 401, 401, 401, 429, 429]);

      // Locked means locked: the right password, from yet another address, waits too.
      const right = await client().post('/api/auth/sign-in/email', { email, password: PASSWORD });
      expect(right.status).toBe(429);
      expect((await errorOf(right)).code).toBe('rate_limited');
      expect(Number(right.headers.get('retry-after'))).toBeGreaterThan(60);
      expect(right.headers.getSetCookie()).toEqual([]);

      // Only that account. The rest of the household signs in as usual.
      expect(
        (
          await client().post('/api/auth/sign-in/email', {
            email: bystanderEmail,
            password: PASSWORD,
          })
        ).status,
      ).toBe(200);

      // The state is in the database (it survives a restart), under a hash, not the email.
      const rows = await h.pool.query<{ key: string }>(
        'SELECT key FROM auth_attempts WHERE locked_until > now() AND key = $1',
        [signInKey(email)],
      );
      expect(rows.rows).toHaveLength(1);
      expect(rows.rows[0]!.key).not.toContain(email);
      expect(rows.rows[0]!.key).toMatch(/^signin:[0-9a-f]{64}$/);

      // When the lock runs out, the right password works and the count starts afresh.
      await h.pool.query(
        `UPDATE auth_attempts SET locked_until = now() - interval '1 second' WHERE key = $1`,
        [signInKey(email)],
      );
      expect(
        (await client().post('/api/auth/sign-in/email', { email, password: PASSWORD })).status,
      ).toBe(200);
      expect(
        (await h.pool.query('SELECT 1 FROM auth_attempts WHERE key = $1', [signInKey(email)])).rows,
      ).toHaveLength(0);
    });

    it('answers the same way for an email nobody has registered', async () => {
      const email = randomEmail();
      const statuses: number[] = [];
      for (let i = 0; i < 10; i++) {
        statuses.push(
          (
            await client().post('/api/auth/sign-in/email', {
              email,
              password: `wrong-password-${i}`,
            })
          ).status,
        );
      }
      expect(statuses).toEqual([401, 401, 401, 401, 401, 401, 401, 401, 429, 429]);
    });

    it('forgets earlier misses after a successful sign-in', async () => {
      const email = randomEmail();
      await client().signUp(email);
      for (let round = 0; round < 3; round++) {
        for (let i = 0; i < 6; i++) {
          expect(
            (
              await client().post('/api/auth/sign-in/email', {
                email,
                password: 'a wrong password',
              })
            ).status,
          ).toBe(401);
        }
        expect(
          (await client().post('/api/auth/sign-in/email', { email, password: PASSWORD })).status,
        ).toBe(200);
      }
    });

    it('cannot be raced: a burst of parallel guesses gets no more tries than a slow one', async () => {
      const email = randomEmail();
      await client().signUp(email);
      const burst = await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          client().post('/api/auth/sign-in/email', { email, password: `guess-number-${i}` }),
        ),
      );
      const statuses = burst.map((res) => res.status);
      expect(statuses.filter((status) => status === 401)).toHaveLength(8);
      expect(statuses.filter((status) => status === 429)).toHaveLength(12);
    });

    it('still limits floods per address, loosely enough that one device cannot lock a household out', async () => {
      const device = client();
      // A forgetful evening on one device: a dozen sign-in attempts across several accounts.
      for (let i = 0; i < 12; i++) {
        expect(
          (
            await device.post('/api/auth/sign-in/email', {
              email: randomEmail(),
              password: 'whatever it was',
            })
          ).status,
        ).toBe(401);
      }
      // Someone else behind the same address (Tailscale Serve, Docker NAT) still gets in.
      const email = randomEmail();
      await client().signUp(email);
      const housemate = client();
      housemate.ip = device.ip;
      expect(
        (await housemate.post('/api/auth/sign-in/email', { email, password: PASSWORD })).status,
      ).toBe(200);

      // A real flood from one address is still cut off.
      const flood = await Promise.all(
        Array.from({ length: 30 }, () =>
          device.post('/api/auth/sign-in/email', {
            email: randomEmail(),
            password: 'whatever it was',
          }),
        ),
      );
      expect(flood.some((res) => res.status === 429)).toBe(true);
      const rows = await h.pool.query('SELECT count FROM "rateLimit" WHERE key = $1', [
        `${device.ip}|/sign-in/email`,
      ]);
      expect(rows.rows).toHaveLength(1);
    });

    it('signs out: the cookie is cleared and the old session stops working', async () => {
      const c = client();
      await c.signUp();
      const stolen = new Map(c.cookies);

      const res = await c.post('/api/auth/sign-out');
      expect(res.status).toBe(200);
      expect(c.cookies.has('lt.session_token')).toBe(false);
      expect((await c.sync([])).status).toBe(401);

      const replay = client();
      for (const [k, v] of stolen) replay.cookies.set(k, v);
      expect((await replay.sync([])).status).toBe(401);
    });

    it('changes the password and can sign the other devices out', async () => {
      const email = randomEmail();
      const phone = client();
      await phone.signUp(email);
      const laptop = client();
      expect(
        (await laptop.post('/api/auth/sign-in/email', { email, password: PASSWORD })).status,
      ).toBe(200);

      const wrong = await phone.post('/api/auth/change-password', {
        currentPassword: 'not it at all',
        newPassword: 'a brand new password',
      });
      expect(wrong.status).toBe(400);

      const res = await phone.post('/api/auth/change-password', {
        currentPassword: PASSWORD,
        newPassword: 'a brand new password',
        revokeOtherSessions: true,
      });
      expect(res.status).toBe(200);
      expect(await res.json()).not.toHaveProperty('token');

      expect((await phone.sync([])).status).toBe(200);
      expect((await laptop.sync([])).status).toBe(401);
      expect(
        (await client().post('/api/auth/sign-in/email', { email, password: PASSWORD })).status,
      ).toBe(401);
      expect(
        (
          await client().post('/api/auth/sign-in/email', {
            email,
            password: 'a brand new password',
          })
        ).status,
      ).toBe(200);
    });

    it('keeps an active learner signed in: syncing renews a session that is a day old', async () => {
      const c = client();
      const user = await c.signUp();
      // Two days into its thirty.
      await h.pool.query(
        `UPDATE "session" SET "expiresAt" = now() + interval '28 days' WHERE "userId" = $1`,
        [user.id],
      );

      const res = await c.sync([]);
      expect(res.status).toBe(200);
      const renewed = c.lastSetCookies.find((line) => line.startsWith('lt.session_token='));
      expect(renewed).toMatch(/Max-Age=2592000/);
      expect(renewed).toMatch(/HttpOnly/i);
      const row = await h.pool.query(
        `SELECT "expiresAt" > now() + interval '29 days' AS extended FROM "session" WHERE "userId" = $1`,
        [user.id],
      );
      expect(row.rows[0].extended).toBe(true);

      // A fresh session is left alone.
      await c.sync([]);
      expect(c.lastSetCookies).toEqual([]);
      expect((await c.sync([])).status).toBe(200);
    });

    it('does not expose Better Auth routes the app does not use', async () => {
      const c = client();
      await c.signUp();
      for (const [method, path] of [
        ['POST', '/api/auth/delete-user'],
        ['POST', '/api/auth/sign-in/social'],
        ['POST', '/api/auth/update-user'],
        ['POST', '/api/auth/change-email'],
        ['POST', '/api/auth/request-password-reset'],
        ['GET', '/api/auth/list-accounts'],
        ['GET', '/api/auth/list-sessions'],
        ['POST', '/api/auth/revoke-sessions'],
        ['GET', '/api/auth/ok'],
      ] as const) {
        const res = await c.request(method, path, method === 'POST' ? {} : undefined);
        expect(res.status, path).toBe(404);
        expect((await errorOf(res)).code).toBe('not_found');
      }
    });

    it('sends reset mail through the mailer seam when one is configured', async () => {
      const sent: Array<{ to: string; subject: string; text: string }> = [];
      const mailed = await createHarness({}, { mailer: async (m) => void sent.push(m) });
      try {
        const email = randomEmail();
        const c = new Client(mailed.app);
        await c.post('/api/auth/sign-up/email', { name: '', email, password: PASSWORD });
        expect(sent.map((m) => m.subject)).toContain('Confirm your email address');

        const res = await new Client(mailed.app).post('/api/auth/request-password-reset', {
          email,
          redirectTo: '/reset',
        });
        expect(res.status).toBe(200);
        const reset = sent.find((m) => m.subject === 'Reset your password');
        expect(reset?.to).toBe(email);
        expect(reset?.text).toContain(`${ORIGIN}/api/auth/reset-password/`);
      } finally {
        await mailed.close();
      }
    });
  });

  describe('sync', () => {
    it('requires a session', async () => {
      const res = await client().sync([wireEvent()]);
      expect(res.status).toBe(401);
      expect((await errorOf(res)).code).toBe('unauthorized');
    });

    it('rejects a missing or foreign Origin', async () => {
      const c = client();
      await c.signUp();

      c.origin = 'https://evil.example';
      const foreign = await c.sync([wireEvent()]);
      expect(foreign.status).toBe(403);
      expect((await errorOf(foreign)).code).toBe('bad_origin');

      c.origin = null;
      expect((await c.sync([wireEvent()])).status).toBe(403);

      // A cross-site request is refused even if it names the right origin.
      c.origin = ORIGIN;
      expect(
        (await c.post('/api/sync', { push: [], cursor: null }, { 'sec-fetch-site': 'cross-site' }))
          .status,
      ).toBe(403);

      // Nothing got through.
      const page = await syncOk(await c.sync([]));
      expect(page.pull).toEqual([]);
    });

    it('also guards the auth routes by Origin', async () => {
      const res = await client('https://evil.example').post('/api/auth/sign-up/email', {
        name: '',
        email: randomEmail(),
        password: PASSWORD,
      });
      expect(res.status).toBe(403);
      expect((await errorOf(res)).code).toBe('bad_origin');
    });

    it('stores pushed events once and returns them on pull', async () => {
      const c = client();
      await c.signUp();
      const events = [wireEvent(), wireEvent(), wireEvent()];

      const first = await syncOk(await c.sync(events));
      expect(first.accepted).toBe(3);
      expect(first.pull.map((e) => e.id)).toEqual(events.map((e) => e.id));
      expect(first.more).toBe(false);

      // Same push again (a retry after a lost response): nothing new, no duplicates.
      const again = await syncOk(await c.sync(events));
      expect(again.accepted).toBe(0);
      expect(again.pull).toHaveLength(3);

      // The same id twice inside one request is stored once.
      const twin = wireEvent();
      const dup = await syncOk(await c.sync([twin, twin], first.cursor));
      expect(dup.accepted).toBe(1);
      expect(dup.pull.map((e) => e.id)).toEqual([twin.id]);

      // From the latest cursor there is nothing left.
      const rest = await syncOk(await c.sync([], dup.cursor));
      expect(rest.pull).toEqual([]);
      expect(rest.cursor).toBe(dup.cursor);
      expect(rest.more).toBe(false);
    });

    it('round-trips an event exactly, whatever is in the payload', async () => {
      const c = client();
      await c.signUp();
      const event = wireEvent({
        lang: null,
        type: 'profile.set',
        key: 'a11y',
        value: {
          textScale: 1.15,
          nested: { list: [1, 'two', null, { three: true }] },
          text: 'नमस्ते 你好 مرحبا \\u0000 "quoted" 😀',
        },
        itemId: undefined,
      });
      const page = await syncOk(await c.sync([event]));
      expect(page.pull).toEqual([JSON.parse(JSON.stringify(event))]);
    });

    it('pages through a pull by cursor and reports `more`', async () => {
      const c = client();
      await c.signUp();
      const events = Array.from({ length: 5 }, () => wireEvent());
      await syncOk(await c.sync(events));

      const seen: string[] = [];
      let cursor: string | null = null;
      const mores: boolean[] = [];
      for (let i = 0; i < 10; i++) {
        const page = await syncOk(await c.sync([], cursor, 2));
        expect(page.pull.length).toBeLessThanOrEqual(2);
        seen.push(...page.pull.map((e) => e.id));
        mores.push(page.more);
        cursor = page.cursor;
        if (!page.more) break;
      }
      expect(seen).toEqual(events.map((e) => e.id));
      expect(mores).toEqual([true, true, false]);

      // A second device joining later sees the same log from the start.
      const other = await syncOk(await c.sync([], null));
      expect(other.pull.map((e) => e.id)).toEqual(events.map((e) => e.id));
    });

    it('keeps accounts apart', async () => {
      const alice = client();
      const bob = client();
      await alice.signUp();
      await bob.signUp();

      const aliceEvents = [wireEvent(), wireEvent()];
      await syncOk(await alice.sync(aliceEvents));

      const bobView = await syncOk(await bob.sync([]));
      expect(bobView.pull).toEqual([]);

      // Bob pushing an id Alice already used neither fails nor touches her copy.
      const clash = { ...aliceEvents[0]!, itemId: 'es:lex:bob' };
      const pushed = await syncOk(await bob.sync([clash]));
      expect(pushed.accepted).toBe(1);
      expect(pushed.pull).toEqual([clash]);

      const aliceView = await syncOk(await alice.sync([]));
      expect(aliceView.pull).toEqual(aliceEvents);
    });

    it('refuses a sync that names a different account than the session', async () => {
      const alice = client();
      const bob = client();
      const a = await alice.signUp();
      const b = await bob.signUp();

      const res = await bob.post(
        '/api/sync',
        { push: [wireEvent()], cursor: null },
        { [ACCOUNT_HEADER]: a.id },
      );
      expect(res.status).toBe(409);
      expect((await errorOf(res)).code).toBe('account_mismatch');
      expect((await syncOk(await alice.sync([]))).pull).toEqual([]);

      const ok = await bob.post(
        '/api/sync',
        { push: [], cursor: null },
        { [ACCOUNT_HEADER]: b.id },
      );
      expect(ok.status).toBe(200);
    });

    it('rejects invalid requests and stores nothing from them', async () => {
      const c = client();
      await c.signUp();
      const good = wireEvent();

      const cases: Array<[string, unknown, string]> = [
        ['not an object', [], 'invalid_request'],
        ['missing cursor', { push: [] }, 'invalid_request'],
        ['bad id', { push: [good, wireEvent({ id: 'nope' })], cursor: null }, 'invalid_request'],
        [
          'upper-case id',
          { push: [good, wireEvent({ id: randomUUID().toUpperCase() })], cursor: null },
          'invalid_event',
        ],
        ['bad lang', { push: [good, wireEvent({ lang: 'xx' })], cursor: null }, 'invalid_request'],
        ['wrong version', { push: [good, wireEvent({ v: 2 })], cursor: null }, 'invalid_request'],
        ['negative ts', { push: [good, wireEvent({ ts: -1 })], cursor: null }, 'invalid_request'],
        [
          'short device',
          { push: [good, wireEvent({ device: 'x' })], cursor: null },
          'invalid_request',
        ],
        [
          'NUL in text',
          { push: [good, wireEvent({ note: 'a\u0000b' })], cursor: null },
          'invalid_event',
        ],
        [
          'oversize event',
          { push: [good, wireEvent({ note: 'x'.repeat(SYNC_MAX_EVENT_BYTES) })], cursor: null },
          'invalid_event',
        ],
        [
          'too many events',
          { push: Array.from({ length: SYNC_MAX_PUSH + 1 }, () => wireEvent()), cursor: null },
          'invalid_request',
        ],
        ['limit too high', { push: [], cursor: null, limit: 100_000 }, 'invalid_request'],
        ['bad cursor', { push: [good], cursor: 'abc' }, 'invalid_cursor'],
        ['cursor out of range', { push: [good], cursor: '99999999999999999999' }, 'invalid_cursor'],
        ['sql in cursor', { push: [good], cursor: '0; DROP TABLE events;--' }, 'invalid_cursor'],
      ];
      for (const [name, body, code] of cases) {
        const res = await c.post('/api/sync', body);
        expect(res.status, name).toBe(400);
        expect((await errorOf(res)).code, name).toBe(code);
      }

      const notJson = await c.request('POST', '/api/sync', '{"push": [', {
        'content-type': 'application/json',
      });
      expect(notJson.status).toBe(400);
      expect((await errorOf(notJson)).code).toBe('invalid_request');

      const huge = await c.request('POST', '/api/sync', 'x'.repeat(SYNC_MAX_BODY_BYTES + 1));
      expect(huge.status).toBe(413);
      expect((await errorOf(huge)).code).toBe('payload_too_large');

      expect((await syncOk(await c.sync([]))).pull).toEqual([]);
    });

    it('accepts an event right at the size limit and a full-size push', async () => {
      const c = client();
      await c.signUp();
      const base = wireEvent({ note: '' });
      const room = SYNC_MAX_EVENT_BYTES - Buffer.byteLength(JSON.stringify(base));
      const exact = { ...base, note: 'x'.repeat(room) };
      expect(Buffer.byteLength(JSON.stringify(exact))).toBe(SYNC_MAX_EVENT_BYTES);

      const batch = [exact, ...Array.from({ length: SYNC_MAX_PUSH - 1 }, () => wireEvent())];
      const page = await syncOk(await c.sync(batch));
      expect(page.accepted).toBe(SYNC_MAX_PUSH);
      expect(page.pull).toHaveLength(SYNC_MAX_PUSH);
    });

    it('enforces the per-account quota without losing what is already stored', async () => {
      const small = await createHarness({ SYNC_QUOTA_EVENTS: '3' });
      try {
        const c = new Client(small.app);
        await c.signUp();
        const kept = [wireEvent(), wireEvent()];
        expect((await syncOk(await c.sync(kept))).accepted).toBe(2);

        const over = await c.sync([wireEvent(), wireEvent()]);
        expect(over.status).toBe(507);
        expect((await errorOf(over)).code).toBe('quota_exceeded');

        // The rejected push left nothing behind; re-pushing known events and pulling still work.
        const page = await syncOk(await c.sync(kept));
        expect(page.accepted).toBe(0);
        expect(page.pull.map((e) => e.id)).toEqual(kept.map((e) => e.id));
        expect((await syncOk(await c.sync([wireEvent()], page.cursor))).accepted).toBe(1);
      } finally {
        await small.close();
      }
    });

    it('enforces the byte quota too', async () => {
      const small = await createHarness({ SYNC_QUOTA_BYTES: '10000' });
      try {
        const c = new Client(small.app);
        await c.signUp();
        expect((await c.sync([wireEvent({ note: 'x'.repeat(6000) })])).status).toBe(200);
        expect((await c.sync([wireEvent({ note: 'x'.repeat(6000) })])).status).toBe(507);
      } finally {
        await small.close();
      }
    });

    it('makes a push wait for an earlier, still uncommitted push of the same account', async () => {
      // Without this a later push could commit first and hand out a cursor beyond the earlier
      // push's sequence numbers — and that earlier event would never be pulled.
      const c = client();
      const user = await c.signUp();
      const slow = wireEvent();
      const mine = wireEvent();

      const tx = await h.pool.connect();
      let released = false;
      try {
        await tx.query('BEGIN');
        await tx.query(
          'INSERT INTO sync_usage (user_id) VALUES ($1) ON CONFLICT (user_id) DO UPDATE SET updated_at = now()',
          [user.id],
        );
        await tx.query(
          `INSERT INTO events (user_id, id, device, lang, type, ts, payload)
           VALUES ($1, $2, 'device-slow-0001', 'es', 'item.encounter', 1, '{}')`,
          [user.id, slow.id],
        );

        // A pull-only request is not held up, and its cursor stays behind the pending event.
        const early = await syncOk(await c.sync([]));
        expect(early.pull).toEqual([]);
        expect(early.cursor).toBe('0');

        let settled = false;
        const pending = c.sync([mine]).finally(() => {
          settled = true;
        });
        await new Promise((resolve) => setTimeout(resolve, 300));
        expect(settled).toBe(false);

        await tx.query('COMMIT');
        tx.release();
        released = true;

        const page = await syncOk(await pending);
        expect(page.pull.map((e) => e.id)).toEqual([slow.id, mine.id]);
        expect((await syncOk(await c.sync([], early.cursor))).pull.map((e) => e.id)).toEqual([
          slow.id,
          mine.id,
        ]);
      } finally {
        if (!released) {
          await tx.query('ROLLBACK').catch(() => {});
          tx.release();
        }
      }
    });

    it('loses nothing when two devices push at the same moment', async () => {
      const phone = client();
      const user = await phone.signUp();
      const laptop = client();
      for (const [k, v] of phone.cookies) laptop.cookies.set(k, v);

      const fromPhone = Array.from({ length: 40 }, () => wireEvent({ device: 'device-phone-01' }));
      const fromLaptop = Array.from({ length: 40 }, () => wireEvent({ device: 'device-laptop-1' }));
      const chunks = (list: unknown[]) => [
        list.slice(0, 10),
        list.slice(10, 20),
        list.slice(20, 30),
        list.slice(30),
      ];

      // Each device pages forward from its own cursor while the other is writing. If sequence
      // order could differ from commit order, a cursor would step over an event for good.
      const run = async (c: Client, mine: unknown[]) => {
        const seen = new Set<string>();
        let cursor: string | null = null;
        for (const chunk of chunks(mine)) {
          const page = await syncOk(await c.sync(chunk, cursor));
          page.pull.forEach((e) => seen.add(e.id));
          cursor = page.cursor;
        }
        return { seen, cursor };
      };
      const devices = await Promise.all([run(phone, fromPhone), run(laptop, fromLaptop)]);

      // Once both are done, one more pull from each device's own cursor must complete its view.
      const [seenByPhone, seenByLaptop] = await Promise.all(
        devices.map(async ({ seen, cursor }, i) => {
          const tail = await syncOk(await (i === 0 ? phone : laptop).sync([], cursor));
          tail.pull.forEach((e) => seen.add(e.id));
          return seen;
        }),
      );

      const all = new Set([...fromPhone, ...fromLaptop].map((e) => e.id));
      expect(seenByPhone).toEqual(all);
      expect(seenByLaptop).toEqual(all);

      const usage = await h.pool.query('SELECT event_count FROM sync_usage WHERE user_id = $1', [
        user.id,
      ]);
      expect(Number(usage.rows[0].event_count)).toBe(80);
    });
  });

  describe('account deletion', () => {
    async function counts(userId: string) {
      const q = async (sql: string) => Number((await h.pool.query(sql, [userId])).rows[0].n);
      return {
        user: await q('SELECT count(*) AS n FROM "user" WHERE id = $1'),
        session: await q('SELECT count(*) AS n FROM "session" WHERE "userId" = $1'),
        account: await q('SELECT count(*) AS n FROM "account" WHERE "userId" = $1'),
        events: await q('SELECT count(*) AS n FROM events WHERE user_id = $1'),
        usage: await q('SELECT count(*) AS n FROM sync_usage WHERE user_id = $1'),
      };
    }

    it('requires a session and an allowed Origin', async () => {
      expect((await client().request('DELETE', '/api/account')).status).toBe(401);
      const c = client();
      await c.signUp();
      c.origin = 'https://evil.example';
      expect((await c.request('DELETE', '/api/account')).status).toBe(403);
    });

    it('deletes the user with every session and event, and nobody else', async () => {
      const email = randomEmail();
      const phone = client();
      const user = await phone.signUp(email);
      const laptop = client();
      expect(
        (await laptop.post('/api/auth/sign-in/email', { email, password: PASSWORD })).status,
      ).toBe(200);
      await syncOk(await phone.sync([wireEvent(), wireEvent(), wireEvent()]));

      const bystander = client();
      const other = await bystander.signUp();
      await syncOk(await bystander.sync([wireEvent()]));

      expect(await counts(user.id)).toEqual({
        user: 1,
        session: 2,
        account: 1,
        events: 3,
        usage: 1,
      });

      const res = await phone.request('DELETE', '/api/account', { password: PASSWORD });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
      expect(phone.cookies.has('lt.session_token')).toBe(false);

      expect(await counts(user.id)).toEqual({
        user: 0,
        session: 0,
        account: 0,
        events: 0,
        usage: 0,
      });
      expect(await counts(other.id)).toEqual({
        user: 1,
        session: 1,
        account: 1,
        events: 1,
        usage: 1,
      });

      // The other device's session died with the account, and the login is gone.
      expect((await laptop.sync([])).status).toBe(401);
      expect(
        (await client().post('/api/auth/sign-in/email', { email, password: PASSWORD })).status,
      ).toBe(401);
    });

    it('always asks for the password, even seconds after signing in', async () => {
      const c = client();
      const user = await c.signUp();
      await syncOk(await c.sync([wireEvent()]));

      for (const body of [undefined, {}, { password: '' }, { password: 123 }]) {
        const res = await c.request('DELETE', '/api/account', body);
        expect(res.status).toBe(403);
        expect((await errorOf(res)).code).toBe('reauth_required');
      }
      const wrong = await c.request('DELETE', '/api/account', { password: 'not the password' });
      expect(wrong.status).toBe(400);
      expect((await errorOf(wrong)).code).toBe('invalid_password');
      expect(await counts(user.id)).toEqual({
        user: 1,
        session: 1,
        account: 1,
        events: 1,
        usage: 1,
      });

      const right = await c.request('DELETE', '/api/account', { password: PASSWORD });
      expect(right.status).toBe(200);
      expect(await counts(user.id)).toEqual({
        user: 0,
        session: 0,
        account: 0,
        events: 0,
        usage: 0,
      });
    });

    it('is not a way to guess the password: a few misses lock it, for that account only', async () => {
      const c = client();
      const user = await c.signUp();
      const other = client();
      const otherUser = await other.signUp();

      const statuses: number[] = [];
      for (let i = 0; i < 12; i++) {
        const res = await c.request('DELETE', '/api/account', { password: `wrong-guess-${i}` });
        statuses.push(res.status);
      }
      expect(statuses).toEqual([400, 400, 400, 400, 400, 429, 429, 429, 429, 429, 429, 429]);

      // While locked, even the right password is refused — and nothing was deleted.
      const right = await c.request('DELETE', '/api/account', { password: PASSWORD });
      expect(right.status).toBe(429);
      expect((await errorOf(right)).code).toBe('rate_limited');
      expect(Number(right.headers.get('retry-after'))).toBeGreaterThan(60);
      expect((await counts(user.id)).user).toBe(1);

      // The lock lives in the database, and covers the other password check too.
      const row = await h.pool.query(
        'SELECT 1 FROM auth_attempts WHERE key = $1 AND locked_until > now()',
        [passwordKey(user.id)],
      );
      expect(row.rows).toHaveLength(1);
      const change = await c.post('/api/auth/change-password', {
        currentPassword: PASSWORD,
        newPassword: 'a brand new password',
      });
      expect(change.status).toBe(429);

      // Another account is untouched, and signing in is not blocked by this lock.
      expect((await other.request('DELETE', '/api/account', { password: PASSWORD })).status).toBe(
        200,
      );
      expect((await counts(otherUser.id)).user).toBe(0);
      expect(
        (await client().post('/api/auth/sign-in/email', { email: user.email, password: PASSWORD }))
          .status,
      ).toBe(200);

      // Once the lock has run out the right password deletes the account.
      await h.pool.query(
        `UPDATE auth_attempts SET locked_until = now() - interval '1 second' WHERE key = $1`,
        [passwordKey(user.id)],
      );
      expect((await c.request('DELETE', '/api/account', { password: PASSWORD })).status).toBe(200);
      expect((await counts(user.id)).user).toBe(0);
    });

    it('cannot be raced either', async () => {
      const c = client();
      await c.signUp();
      const burst = await Promise.all(
        Array.from({ length: 12 }, (_, i) =>
          c.request('DELETE', '/api/account', { password: `parallel-guess-${i}` }),
        ),
      );
      const statuses = burst.map((res) => res.status);
      expect(statuses.filter((status) => status === 400)).toHaveLength(5);
      expect(statuses.filter((status) => status === 429)).toHaveLength(7);
    });

    it('locks the change-password check the same way', async () => {
      const c = client();
      await c.signUp();
      const statuses: number[] = [];
      for (let i = 0; i < 7; i++) {
        statuses.push(
          (
            await c.post('/api/auth/change-password', {
              currentPassword: `wrong-guess-${i}`,
              newPassword: 'a brand new password',
            })
          ).status,
        );
      }
      expect(statuses).toEqual([400, 400, 400, 400, 400, 429, 429]);
    });
  });

  describe('migrations', () => {
    it('are idempotent and create the expected schema', async () => {
      const again = await migrate(TEST_DATABASE_URL);
      expect(again).toEqual({ auth: [], applied: [] });

      const tables = await h.pool.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`,
      );
      expect(tables.rows.map((r) => r.table_name)).toEqual(
        expect.arrayContaining([
          'user',
          'session',
          'account',
          'verification',
          'rateLimit',
          'events',
          'sync_usage',
          'auth_attempts',
          'schema_migrations',
        ]),
      );

      const columns = await h.pool.query<{ column_name: string; data_type: string }>(
        `SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'events' ORDER BY ordinal_position`,
      );
      expect(Object.fromEntries(columns.rows.map((r) => [r.column_name, r.data_type]))).toEqual({
        user_id: 'text',
        id: 'uuid',
        seq: 'bigint',
        device: 'text',
        lang: 'text',
        type: 'text',
        ts: 'bigint',
        v: 'smallint',
        payload: 'jsonb',
        received_at: 'timestamp with time zone',
      });

      const indexes = await h.pool.query<{ indexdef: string }>(
        `SELECT indexdef FROM pg_indexes WHERE tablename = 'events'`,
      );
      const defs = indexes.rows.map((r) => r.indexdef).join('\n');
      expect(defs).toMatch(/UNIQUE INDEX events_pkey .*\(user_id, id\)/);
      expect(defs).toMatch(/UNIQUE INDEX events_user_seq_idx .*\(user_id, seq\)/);
    });
  });
});
