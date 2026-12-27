// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adaptAuthResponse } from './app';
import { isExposedAuthRoute } from './auth';
import { poolConfigFromUrl } from './db';
import { ConfigError, SOCKET_IP_HEADER, readConfig } from './env';
import type { AppEnv } from './env';
import { nodeFetch } from './node';

const base: AppEnv = {
  DATABASE_URL: 'postgres://u:p@localhost/db',
  BETTER_AUTH_SECRET: 'x'.repeat(40),
  APP_ORIGIN: 'https://app.example',
};

describe('readConfig', () => {
  it('reads origins, canonical first, and derives cookie security from the scheme', () => {
    const config = readConfig({
      ...base,
      APP_ORIGIN: 'https://app.example/, https://preview.example ,https://app.example',
    });
    expect(config.origins).toEqual(['https://app.example', 'https://preview.example']);
    expect(config.secure).toBe(true);
    expect(readConfig({ ...base, APP_ORIGIN: 'http://localhost:5173' }).secure).toBe(false);
  });

  it('refuses to start without the essentials', () => {
    expect(() => readConfig({ ...base, DATABASE_URL: '' })).toThrow(ConfigError);
    expect(() => readConfig({ ...base, BETTER_AUTH_SECRET: '' })).toThrow(ConfigError);
    expect(() => readConfig({ ...base, APP_ORIGIN: '' })).toThrow(ConfigError);
    expect(() => readConfig({ ...base, APP_ORIGIN: 'not a url' })).toThrow(ConfigError);
    expect(() => readConfig({ ...base, SYNC_QUOTA_EVENTS: 'lots' })).toThrow(ConfigError);
  });

  it('is strict in production', () => {
    expect(() =>
      readConfig({ ...base, NODE_ENV: 'production', BETTER_AUTH_SECRET: 'short' }),
    ).toThrow(/32 characters/);
    expect(() =>
      readConfig({ ...base, NODE_ENV: 'production', APP_ORIGIN: 'http://app.example' }),
    ).toThrow(/https/);
    // Rate limiting cannot be switched off in production.
    expect(readConfig({ ...base, NODE_ENV: 'production', DISABLE_RATE_LIMIT: '1' }).rateLimit).toBe(
      true,
    );
    expect(readConfig({ ...base, DISABLE_RATE_LIMIT: '1' }).rateLimit).toBe(false);
    expect(readConfig(base).rateLimit).toBe(true);
  });

  it('defaults the client IP header to the one the Node entrypoints stamp', () => {
    expect(readConfig(base).clientIpHeader).toBe(SOCKET_IP_HEADER);
    expect(readConfig({ ...base, CLIENT_IP_HEADER: 'X-Real-IP' }).clientIpHeader).toBe('x-real-ip');
  });
});

describe('poolConfigFromUrl', () => {
  afterEach(() => vi.restoreAllMocks());

  it('uses no TLS for a local database', () => {
    const config = poolConfigFromUrl('postgres://u:p@localhost:5432/db');
    expect(config.ssl).toBe(false);
    expect(config.max).toBe(3);
  });

  it('verifies certificates for Neon and for sslmode=require', () => {
    expect(poolConfigFromUrl('postgres://u:p@ep-x-pooler.eu-west-2.aws.neon.tech/db').ssl).toEqual({
      rejectUnauthorized: true,
    });
    const config = poolConfigFromUrl(
      'postgresql://u:p@db.example.com/db?sslmode=require&application_name=tutor',
    );
    expect(config.ssl).toEqual({ rejectUnauthorized: true });
    // sslmode is handled here, not left to the driver.
    expect(config.connectionString).not.toContain('sslmode');
    expect(config.connectionString).toContain('application_name=tutor');
  });

  it('honours sslmode=disable and sslmode=no-verify', () => {
    expect(poolConfigFromUrl('postgres://u:p@db.internal/db?sslmode=disable').ssl).toBe(false);
    expect(poolConfigFromUrl('postgres://u:p@db.internal/db?sslmode=no-verify').ssl).toEqual({
      rejectUnauthorized: false,
    });
  });

  it('warns about a remote database without TLS, and never echoes the URL in errors', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(poolConfigFromUrl('postgres://u:secret@db.example.com/db').ssl).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0])).not.toContain('secret');

    expect(() => poolConfigFromUrl('mysql://u:secret@host/db')).toThrow(/postgres/);
    try {
      poolConfigFromUrl('://u:secret@host');
      expect.unreachable();
    } catch (err) {
      expect(String(err)).not.toContain('secret');
    }
  });
});

describe('isExposedAuthRoute', () => {
  it('allows only the routes the app uses', () => {
    expect(isExposedAuthRoute('POST', '/sign-in/email', false)).toBe(true);
    expect(isExposedAuthRoute('GET', '/get-session', false)).toBe(true);
    expect(isExposedAuthRoute('GET', '/sign-in/email', false)).toBe(false);
    expect(isExposedAuthRoute('POST', '/delete-user', false)).toBe(false);
    expect(isExposedAuthRoute('POST', '/sign-in/social', true)).toBe(false);
  });

  it('adds the mail routes only with a mailer', () => {
    expect(isExposedAuthRoute('POST', '/request-password-reset', false)).toBe(false);
    expect(isExposedAuthRoute('POST', '/request-password-reset', true)).toBe(true);
    expect(isExposedAuthRoute('GET', '/reset-password/abc123', true)).toBe(true);
    expect(isExposedAuthRoute('GET', '/reset-password/abc/def', true)).toBe(false);
  });
});

describe('adaptAuthResponse', () => {
  const json = (body: unknown, init?: ResponseInit) =>
    new Response(JSON.stringify(body), {
      ...init,
      headers: { 'content-type': 'application/json', ...init?.headers },
    });

  it('rewrites errors into the API error shape', async () => {
    const res = await adaptAuthResponse(
      json(
        { code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' },
        { status: 401 },
      ),
      {
        production: true,
      },
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      error: { code: 'invalid_email_or_password', message: 'Invalid email or password' },
    });
  });

  it('gives rate limits a code and a standard Retry-After', async () => {
    const res = await adaptAuthResponse(
      json({ message: 'Too many requests.' }, { status: 429, headers: { 'x-retry-after': '7' } }),
      {
        production: true,
      },
    );
    expect(res.headers.get('retry-after')).toBe('7');
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('rate_limited');
  });

  it('hides server error messages in production only', async () => {
    const make = () =>
      json(
        { code: 'INTERNAL_SERVER_ERROR', message: 'relation "user" does not exist' },
        { status: 500 },
      );
    const prod = (await (await adaptAuthResponse(make(), { production: true })).json()) as {
      error: { message: string };
    };
    expect(prod.error.message).toBe('Something went wrong on our side.');
    const dev = (await (await adaptAuthResponse(make(), { production: false })).json()) as {
      error: { message: string };
    };
    expect(dev.error.message).toContain('relation');
  });

  it('removes session tokens from success bodies and keeps every cookie', async () => {
    const headers = new Headers({ 'content-type': 'application/json' });
    headers.append('set-cookie', 'a=1; Path=/; HttpOnly');
    headers.append('set-cookie', 'b=2; Path=/; HttpOnly');
    const res = await adaptAuthResponse(
      new Response(
        JSON.stringify({
          token: 'secret',
          user: { id: 'u1' },
          session: { id: 's1', token: 'secret' },
        }),
        { headers },
      ),
      { production: true },
    );
    expect(await res.json()).toEqual({ user: { id: 'u1' }, session: { id: 's1' } });
    expect(res.headers.getSetCookie()).toEqual(['a=1; Path=/; HttpOnly', 'b=2; Path=/; HttpOnly']);
  });

  it('passes null and non-JSON success responses through', async () => {
    expect(await (await adaptAuthResponse(json(null), { production: true })).json()).toBeNull();
    const redirect = new Response(null, { status: 302, headers: { location: '/' } });
    expect(await adaptAuthResponse(redirect, { production: true })).toBe(redirect);
    const text = await adaptAuthResponse(new Response('Not Found', { status: 404 }), {
      production: true,
    });
    expect(await text.json()).toEqual({
      error: { code: 'not_found', message: 'The request could not be handled.' },
    });
  });
});

describe('nodeFetch', () => {
  const socket = (remoteAddress: string | undefined) =>
    ({ incoming: { socket: { remoteAddress } } }) as never;

  it('stamps the socket address, replacing a forged header', async () => {
    let seen: string | null = 'unset';
    const fetch = nodeFetch((req) => {
      seen = req.headers.get(SOCKET_IP_HEADER);
      return new Response('ok');
    }, false);
    await fetch(
      new Request('http://x/api/health', { headers: { [SOCKET_IP_HEADER]: '1.2.3.4' } }),
      socket('203.0.113.9'),
    );
    expect(seen).toBe('203.0.113.9');
    await fetch(
      new Request('http://x/api/health', { headers: { [SOCKET_IP_HEADER]: '1.2.3.4' } }),
      socket(undefined),
    );
    expect(seen).toBeNull();
  });

  it('keeps the request body intact', async () => {
    let body = '';
    const fetch = nodeFetch(async (req) => {
      body = await req.text();
      return new Response('ok');
    }, false);
    await fetch(
      new Request('http://x/api/sync', { method: 'POST', body: '{"push":[]}' }),
      socket('203.0.113.9'),
    );
    expect(body).toBe('{"push":[]}');
  });

  it('leaves requests alone when a proxy header is configured', async () => {
    const request = new Request('http://x/api/health');
    let same = false;
    await nodeFetch((req) => {
      same = req === request;
      return new Response('ok');
    }, true)(request, socket('203.0.113.9'));
    expect(same).toBe(true);
  });
});
